// Everything the end-to-end tests need of the gateway's processes: the command
// line tool run once, awaited or not, `serve` and the fixture fleet's loop
// started and stopped for a run, the fleet's fake push service beside them,
// the loop held still, stopped and started again by a test, `pair` driven
// through its pipes, and the gateway's own check of a raw signature. Every
// child runs with TMUX removed, so that the fixture fleet's tmux is its own,
// under the run's state directory, and never the caller's. No port is named
// here: the gateway's and the fake push service's are the free ones that the
// global setup found, and a spec reads each from readEnv().
//
// A process is signalled by its own id alone, never by a name: serve's, the
// loop's and the fake push service's, as the setup's own children or, the
// loop's, as the id that the run's file names, and that id only while `ps`
// shows it to be this run's loop.
import { spawn, spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { test } from "@playwright/test";
import { envPath, readEnv, writeEnv } from "./env";

// This file is web/e2e/support/gateway.ts.
export const webRoot: string = resolve(import.meta.dirname, "../..");
export const repoRoot: string = resolve(webRoot, "..");

const AGENT_INBOX = join(repoRoot, "gateway/bin/agent-inbox");
const GATEWAY_PYTHON = join(repoRoot, "gateway/.venv/bin/python");
const SERVE_OUTPUT = "e2e-serve.out";      // what serve prints, beside its gateway.log
const FLEET_OUTPUT = "e2e-fleet-run.out";  // what the fleet's loop prints
const PUSH_OUTPUT = "e2e-fleet-push.out";  // what the fake push service prints
const COMMAND_WAIT_MS = 120_000;
const SERVE_WAIT_MS = 60_000;
const PAIR_WAIT_MS = 30_000;
const KILL_AFTER_MS = 10_000;
// The fleet's loop, as the tool is asked for it; and how often a process that was told to end is looked for.
const LOOP: readonly string[] = ["dev-fleet", "run"];
const GONE_POLL_MS = 100;

export interface Done { status: number; stdout: string; stderr: string }

function childEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.TMUX;
  return env;
}

function said(done: Done): string {
  return done.stdout + done.stderr;
}

function inboxArgs(stateDir: string, args: readonly string[]): string[] {
  return ["--env", "dev", "--state-dir", stateDir, ...args];
}

// One command of the tool, awaited: its standard input is `input` and then the
// end, never the caller's terminal. A command that could not be run at all, or
// that a signal ended, has the status -1.
export function runInbox(stateDir: string, args: readonly string[], options: { input?: string } = {}): Done {
  const done = spawnSync(AGENT_INBOX, inboxArgs(stateDir, args), {
    env: childEnv(), input: options.input ?? "", encoding: "utf8", timeout: COMMAND_WAIT_MS,
  });
  if (done.error !== undefined) throw done.error;
  return { status: done.status ?? -1, stdout: done.stdout, stderr: done.stderr };
}

// `gateway/bin/agent-inbox --env dev --state-dir <stateDir>` and `args`, for the run's own gateway.
export function inbox(args: string[], options: { input?: string } = {}): Done {
  return runInbox(readEnv().stateDir, args, options);
}

// The same command, begun and not awaited: the caller's next line runs while
// it does, and the promise resolves once it has ended, with its status and
// what it printed. It has no standard input, and is ended after 120 s as an
// awaited one is; one that could not be run at all rejects.
export function inboxSoon(args: readonly string[]): Promise<Done> {
  return new Promise((ended, failed) => {
    const child = spawn(AGENT_INBOX, inboxArgs(readEnv().stateDir, args), { env: childEnv(), stdio: ["ignore", "pipe", "pipe"], timeout: COMMAND_WAIT_MS });
    let stdout = "", stderr = "";
    child.stdout.setEncoding("utf8").on("data", (text: string) => { stdout += text; });
    child.stderr.setEncoding("utf8").on("data", (text: string) => { stderr += text; });
    child.once("error", failed);
    child.once("close", (status) => { ended({ status: status ?? -1, stdout, stderr }); });
  });
}

// A port that was free a moment ago: bound at 0 on 127.0.0.1 and let go.
export function freePort(): Promise<number> {
  return new Promise((found, failed) => {
    const probe = createServer();
    probe.once("error", failed);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => {
        if (address !== null && typeof address === "object") found(address.port);
        else failed(new Error("no port was given on 127.0.0.1"));
      });
    });
  });
}

// The processes that the setup starts and the teardown stops. Playwright loads
// both in its one runner process, so this is the same object to each.
const running: { serve: ChildProcess | null; fleetLoop: ChildProcess | null; push: ChildProcess | null } = { serve: null, fleetLoop: null, push: null };

// A command left running, with no standard input and its output in a file of the state directory.
function leftRunning(stateDir: string, args: readonly string[], output: string): ChildProcess {
  const file = openSync(join(stateDir, output), "a", 0o600);
  try {
    const child = spawn(AGENT_INBOX, inboxArgs(stateDir, args), { env: childEnv(), stdio: ["ignore", file, file] });
    child.on("error", () => undefined);  // a start that failed shows as no pid, below
    if (child.pid === undefined) throw new Error("could not start " + AGENT_INBOX + " " + args.join(" "));
    return child;
  } finally {
    closeSync(file);
  }
}

function ended(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

function tail(stateDir: string, name: string, lines: number): string {
  const path = join(stateDir, name);
  if (!existsSync(path)) return name + ": no such file\n";
  return name + ":\n" + readFileSync(path, "utf8").trimEnd().split("\n").slice(-lines).join("\n") + "\n";
}

// The fixture fleet on the director's commit, as the gateway's own hera-marked
// tests bring it up: the commit approved as the router copy at the terminal,
// which reads the conductor repository's git objects and writes nothing there,
// then the fleet's panes and stores, then its loop, left running.
// The process id of the loop is given back, for the run's file.
export function startFleet(stateDir: string, commit: string): number {
  const approved = runInbox(stateDir, ["approve-router", commit], { input: "y\n" });
  if (approved.status !== 0 || !approved.stdout.trimEnd().endsWith("approved " + commit))
    throw new Error("approve-router did not end with `approved " + commit + "`; it printed:\n" + said(approved));
  const up = runInbox(stateDir, ["dev-fleet", "up"]);
  if (up.status !== 0) throw new Error("dev-fleet up failed; it printed:\n" + said(up));
  const loop = leftRunning(stateDir, LOOP, FLEET_OUTPUT);
  running.fleetLoop = loop;
  return loop.pid ?? 0;
}

function sleep(ms: number): Promise<void> {
  return new Promise((wake) => setTimeout(wake, ms));
}

// `serve`, left running: its process id, once `GET <origin>/build.json` has
// answered 200 with `bundle`. After 60 s, or once serve has ended, it throws
// with the tail of the gateway's log. `spawned`, where it is given, is told
// the process id as the process is spawned, before anything is asked of it
// and before this function first waits: a caller whose serve must be found
// again by a file writes the id there then (startServing of restart.ts), as
// startLoop does the loop's, since the wait that follows may be cut.
export async function startServe(stateDir: string, origin: string, bundle: string, spawned?: (pid: number) => void): Promise<number> {
  const serve = leftRunning(stateDir, ["serve"], SERVE_OUTPUT);
  running.serve = serve;
  if (serve.pid !== undefined) spawned?.(serve.pid);
  const until = Date.now() + SERVE_WAIT_MS;
  let last = "it never answered";
  while (Date.now() < until && !ended(serve)) {
    try {
      const answer = await fetch(origin + "/build.json", { signal: AbortSignal.timeout(5_000) });
      const body: unknown = answer.status === 200 ? await answer.json() : null;
      const served: unknown = typeof body === "object" && body !== null ? Reflect.get(body, "bundle") : null;
      if (served === bundle && serve.pid !== undefined) return serve.pid;
      last = "GET /build.json answered " + answer.status + (served === null ? "" : " with the bundle " + String(served));
    } catch (error) {
      last = String(error);
    }
    await sleep(100);
  }
  throw new Error("the gateway did not serve the bundle " + bundle + " at " + origin
    + (ended(serve) ? ": serve ended" : " within 60 s") + " (" + last + ")\n"
    + tail(stateDir, "gateway.log", 20) + tail(stateDir, SERVE_OUTPUT, 20));
}

// How long the fleet's fake push service has to answer on the port it was
// given. The port is the run's own (`dev-fleet push --port`, startPush below):
// a free one of hera's loopback that the setup found, which every
// subscription of the run then names (support/push.ts), so that a run holds
// no port that another run needs.
const PUSH_WAIT_MS = 30_000;
// The file of the run's VAPID key, and the address that a push service is
// told (C7.10): the development gateway reads the first from its state
// directory, one line, mode 0600, and the second from gateway.toml.
const VAPID_FILE = "vapid-key";
export const PUSH_CONTACT = "mailto:inbox-e2e@example.invalid";

// Whether the port can be bound on 127.0.0.1 now: bound and let go at once.
function portIsFree(port: number): Promise<boolean> {
  return new Promise((found, failed) => {
    const probe = createServer();
    probe.once("error", (error) => {
      if (Reflect.get(error, "code") === "EADDRINUSE") found(false);
      else failed(error);
    });
    probe.listen(port, "127.0.0.1", () => { probe.close(() => { found(true); }); });
  });
}

// A new VAPID key for the run's gateway, as `vapid new` prints one, written
// as the development gateway reads it: the one line of standard output in
// `<stateDir>/vapid-key`, mode 0600. A command that fails, or that prints no
// one line, is thrown with what it printed on standard error, which names no key.
export function writeVapidKey(stateDir: string): void {
  const made = runInbox(stateDir, ["vapid", "new"]);
  const lines = made.stdout.split("\n");
  if (made.status !== 0 || lines.length !== 2 || lines[0] === "" || lines[1] !== "")
    throw new Error("vapid new did not print one key (status " + String(made.status) + "); it said:\n" + made.stderr);
  writeFileSync(join(stateDir, VAPID_FILE), made.stdout, { mode: 0o600 });
}

// The fleet's fake push service, `dev-fleet push --port <port>`, left
// running on `port` of 127.0.0.1: its process id, once it answers there. It
// fails aloud, and nothing of it is left running: where the port was taken
// since it was found free, by anything at all, which this run then neither
// uses nor stops; where the process ends; and where it does not answer
// within 30 s. What is asked of it to see that it answers is a GET, which
// its one route refuses and its record does not hold.
export async function startPush(stateDir: string, port: number): Promise<number> {
  if (!(await portIsFree(port)))
    throw new Error("the fake push service was to take port " + String(port) + " of 127.0.0.1, which was free a moment ago and is taken now: another process holds it. Nothing was stopped.");
  const push = leftRunning(stateDir, ["dev-fleet", "push", "--port", String(port)], PUSH_OUTPUT);
  running.push = push;
  const until = Date.now() + PUSH_WAIT_MS;
  let last = "it never answered";
  while (Date.now() < until && !ended(push)) {
    try {
      const answer = await fetch("http://127.0.0.1:" + String(port) + "/push/none", { signal: AbortSignal.timeout(5_000) });
      if (answer.status === 405 && !ended(push) && push.pid !== undefined) return push.pid;
      last = "GET /push/none answered " + String(answer.status);
    } catch (error) {
      last = String(error);
    }
    await sleep(100);
  }
  const why = ended(push) ? ": it ended" : " within 30 s";
  await stopPush();
  throw new Error("the fake push service did not answer on port " + String(port) + why + " (" + last + ")\n" + tail(stateDir, PUSH_OUTPUT, 20));
}

// The fake push service stopped, where this process started one.
export async function stopPush(): Promise<void> {
  const push = running.push;
  running.push = null;
  await stop(push);
}

// SIGTERM, then SIGKILL after 10 s. A process that a test left stopped takes
// no signal until it continues, so it is continued first.
async function stop(child: ChildProcess | null): Promise<void> {
  if (child === null || ended(child)) return;
  const gone = new Promise<void>((left) => child.once("exit", () => left()));
  child.kill("SIGCONT");
  child.kill("SIGTERM");
  const last = setTimeout(() => child.kill("SIGKILL"), KILL_AFTER_MS);
  await gone;
  clearTimeout(last);
}

// Whether the process `pid` is the loop of the fleet under `stateDir`, running
// or stopped by a signal: `ps` shows its command line, which names the state
// directory and then the loop. A loop that has ended, a process that has
// ended and waits for its parent, and another process that was since given
// the same id are each no. It is read by `ps -p <pid>`'s exit status and the
// line it prints, never by the letter of a state: for a process that sleeps
// one build of `ps` prints no letter at all (loopState, below). The
// fixtures' watch of the loop before each test and the teardown's line for
// the acceptance run ask it too (fixtures.ts, global-teardown.ts). A loop
// whose scans fail while its ticks are made is the loop still by this
// reading, and pages nothing: its one count of failed passes never reaches
// five. That case is closed unmended, and web/README.md says why ("The
// fleet's loop is watched": the count is the gateway's, and a spec's own
// `scan()` fails by the same cause, by name).
export function isLoop(pid: number, stateDir: string): boolean {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  const shown = spawnSync("ps", ["-ww", "-o", "command=", "-p", String(pid)], { encoding: "utf8", timeout: COMMAND_WAIT_MS });
  if (shown.error !== undefined) throw shown.error;
  return shown.status === 0 && shown.stdout.includes(inboxArgs(stateDir, LOOP).join(" "));
}

// The signal `signal` sent to the process `pid`: whether the process was
// there to take it. A process that ended between the look at `ps` and the
// signal is gone (ESRCH), which is what its stopping wanted of it; any other
// refusal is thrown.
function signalled(pid: number, signal: NodeJS.Signals): boolean {
  try {
    process.kill(pid, signal);
    return true;
  } catch (error) {
    if (error instanceof Error && Reflect.get(error, "code") === "ESRCH") return false;
    throw error;
  }
}

// The loop of the process id `pid` ended, where it is the fleet's under
// `stateDir` still: continued first, since a test may have left it stopped,
// then SIGTERM, and SIGKILL after 10 s. The loop need be no child of this
// process: a test's worker starts one, and the teardown ends it. A loop ends
// by itself at its fifth failed pass in a row, so one that is gone by the
// time a signal is sent has ended, and nothing is thrown for it.
async function stopLoop(pid: number, stateDir: string): Promise<void> {
  if (!isLoop(pid, stateDir)) return;
  if (!signalled(pid, "SIGCONT") || !signalled(pid, "SIGTERM")) return;
  const killAt = Date.now() + KILL_AFTER_MS;
  let killed = false;
  while (isLoop(pid, stateDir)) {
    if (!killed && Date.now() >= killAt) {
      if (!signalled(pid, "SIGKILL")) return;
      killed = true;
    }
    await sleep(GONE_POLL_MS);
  }
}

// The run's processes stopped: serve, the fake push service and the fleet's
// loop, then the fleet's own tmux server. The loop is the setup's own child and, where a test
// started the fleet again, the one that the run's file names since
// (`loopPid`, which the teardown reads from the file as it stands then).
// The fleet is brought down whatever became of the stops before it, each of
// which is awaited to its end: the teardown removes the state directory
// next, and a tmux server left running would stand over a directory that is
// gone. The first stop that failed is thrown once the fleet is down; a
// `dev-fleet down` that failed after it is thrown in its place, with the
// stop's own words in what it says.
export async function stopGateway(stateDir: string, fleet: boolean, loopPid: number = 0): Promise<void> {
  const own = running.fleetLoop;
  let stopFailed = "";
  try {
    const stops = await Promise.allSettled([stop(running.serve), stopPush(), stop(own), own?.pid === loopPid ? undefined : stopLoop(loopPid, stateDir)]);
    for (const one of stops) {
      if (one.status !== "rejected") continue;
      stopFailed = "\nand, before it, a process of the run could not be stopped: " + String(one.reason);
      throw one.reason;
    }
  } finally {
    running.serve = null;
    running.fleetLoop = null;
    if (fleet) {
      const down = runInbox(stateDir, ["dev-fleet", "down"]);
      if (down.status !== 0) throw new Error("dev-fleet down failed; it printed:\n" + said(down) + stopFailed);
    }
  }
}

// The process id of the fleet's loop as the run's file names it, where that
// process is the loop still. A loop says a pass that fails and goes on, and
// ends by itself at the fifth in a row (gateway/README.md, "The development
// gateway", step 3); then nothing is signalled: the tail of what it printed
// is thrown.
function runningLoop(): number {
  const env = readEnv();
  if (!isLoop(env.loopPid, env.stateDir))
    throw new Error("the fleet's loop does not run (process " + String(env.loopPid) + ")\n" + tail(env.stateDir, FLEET_OUTPUT, 20));
  return env.loopPid;
}

// The fleet's loop stopped where it stands, beginning no pass and no tick,
// and let go on again: the scanner's stand-in and the discussion worker's
// are begun by nothing for as long. The signal stops the loop's own process:
// a pass or a tick that it had begun as a child runs on to its end. A loop
// that is stopped in the middle of a pass may hold what another command of
// the fleet waits for, so a test holds it briefly, and lets it go on in a
// `finally` (loopState reads what the signal did).
export function pauseLoop(): void {
  process.kill(runningLoop(), "SIGSTOP");
}

export function resumeLoop(): void {
  process.kill(runningLoop(), "SIGCONT");
}

// The state of the loop's process as `ps` gives it (`ps -o stat= -p <pid>`),
// by the process id of the run's file and by nothing else: its first letter
// is `T` while a signal holds the process stopped. It says so of the loop's
// own process alone: a pass or a tick that the loop had begun as a child
// (the launcher's `dev-scan`, `dev-tick`) before it was stopped is another
// process, and runs on to its end. A caller asks only whether the state
// begins with `T`: for a process that sleeps one build of `ps` prints `S`
// and another no letter at all (seen: the system's, and nixpkgs').
export function loopState(): string {
  const shown = spawnSync("ps", ["-o", "stat=", "-p", String(runningLoop())], { encoding: "utf8", timeout: COMMAND_WAIT_MS });
  if (shown.error !== undefined) throw shown.error;
  if (shown.status !== 0) throw new Error("ps gave no state for the fleet's loop; it printed:\n" + shown.stdout + shown.stderr);
  return shown.stdout.trim();
}

// The fleet's loop ended, by its process id as the run's file names it and by
// nothing else, and awaited until it is gone: before a `dev-fleet reset`,
// which a loop must not run beside (gateway/README.md, step 8).
export async function endLoop(): Promise<void> {
  const env = readEnv();
  await stopLoop(env.loopPid, env.stateDir);
}

// The fleet's loop started again, as the setup starts it, and its process id
// written into the run's file, so that the teardown and every later
// pauseLoop find this loop. It is a child of the worker that calls this, and
// outlives it: the worker waits for no word of it.
export function startLoop(): void {
  const env = readEnv();
  const loop = leftRunning(env.stateDir, LOOP, FLEET_OUTPUT);
  loop.unref();
  writeEnv(envPath(), { ...env, loopPid: loop.pid ?? 0 });
}

// A running `pair --name <name>`, with pipes. Each wait is at most 30 s and
// rejects with what the process printed.
export interface PairProcess {
  link(): Promise<string>;     // the line that starts with the origin and holds /pair#
  shown(): Promise<string>;    // the six digits of the terminal's prompt, as `239 620`
  confirm(): Promise<string>;  // writes y and a line feed; the device id of `paired <id>`
  kill(): void;
}

// The pair processes of this worker that have not ended: one that its test did
// not end goes with the worker, since otherwise it waits out its code.
const pairing = new Set<ChildProcess>();
process.on("exit", () => {
  for (const child of pairing) child.kill("SIGKILL");
});

function literally(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function startPair(name: string): PairProcess {
  const env = readEnv();
  const child = spawn(AGENT_INBOX, inboxArgs(env.stateDir, ["pair", "--name", name]), { env: childEnv(), stdio: ["pipe", "pipe", "pipe"] });
  let out = "", err = "", closed = false;
  const looking = new Set<() => void>();
  const look = (): void => {
    for (const each of [...looking]) each();
  };
  pairing.add(child);
  child.stdout.setEncoding("utf8").on("data", (text: string) => { out += text; look(); });
  child.stderr.setEncoding("utf8").on("data", (text: string) => { err += text; look(); });
  child.stdin.on("error", () => undefined);  // a write after the process ended shows as a wait that fails
  child.on("error", (error) => { err += String(error) + "\n"; closed = true; look(); });
  child.on("close", () => { pairing.delete(child); closed = true; look(); });
  const prompt = new RegExp("Confirm on " + literally(name) + " \\(web, no roster key\\): (\\d{3} \\d{3}) matches\\? \\[y/N\\] ");

  // What `find` reads in the standard output, as soon as it is there.
  function awaited(what: string, find: (printed: string) => string | null): Promise<string> {
    return new Promise((found, failed) => {
      const fail = (why: string): void => {
        settle();
        failed(new Error("pair --name " + name + ": " + why + "; it printed:\n" + out + err));
      };
      const each = (): void => {
        const read = find(out);
        if (read !== null) {
          settle();
          found(read);
        } else if (closed) fail("it ended before " + what);
      };
      const late = setTimeout(() => fail("no " + what + " within 30 s"), PAIR_WAIT_MS);
      const settle = (): void => {
        clearTimeout(late);
        looking.delete(each);
      };
      looking.add(each);
      each();
    });
  }

  const lines = (printed: string): string[] => printed.split("\n").slice(0, -1);  // the lines that are whole
  return {
    link: () => awaited("its link", (printed) =>
      lines(printed).find((line) => line.startsWith(env.origin) && line.includes("/pair#")) ?? null),
    shown: () => awaited("its prompt", (printed) => prompt.exec(printed)?.[1] ?? null),
    confirm: () => {
      child.stdin.end("y\n");  // and the end of its input, which answers no to anything it asks after
      // The prompt ends with no line feed, so `paired <id>` stands on the prompt's own line.
      return awaited("`paired <device id>`", (printed) => /(?:^|\[y\/N\] )paired (\S+)\n/m.exec(printed)?.[1] ?? null);
    },
    kill: () => { child.kill("SIGKILL"); },
  };
}

// The terminal's revocation, which takes no factor.
export function revoke(deviceId: string): void {
  const done = inbox(["revoke", deviceId]);
  if (done.status !== 0 || done.stdout !== "revoked " + deviceId + "\n")
    throw new Error("revoke " + deviceId + " failed; it printed:\n" + said(done));
}

// The terminal's reset of the breaker, which takes no factor in development:
// whether the breaker was tripped. hera counts each answer that it refuses
// for its display digest toward the breaker, and the third within 10 minutes
// trips it, for every write of every device, until it is reset (the system's
// design, 13.9; CC-83). A run's projects share one gateway, so a test that
// has hera refuse an answer for its digest calls this before its next write.
// A breaker that is not tripped stays as it is, and what it has counted too.
export function resetBreaker(): boolean {
  const done = inbox(["breaker", "reset"]);
  if (done.status === 0) return true;
  if (done.stderr !== "The breaker is not tripped.\n") throw new Error("breaker reset failed; it printed:\n" + said(done));
  return false;
}

// The gateway stopped where it stands, answering nothing, and let go on again.
export function pauseGateway(): void {
  process.kill(readEnv().servePid, "SIGSTOP");
}

export function resumeGateway(): void {
  process.kill(readEnv().servePid, "SIGCONT");
}

const VERIFY_RAW = [
  "import json, sys",
  "from agent_inbox.sigs import verify_raw",
  "point, signature, base = json.loads(sys.stdin.readline())",
  "print(verify_raw(bytes.fromhex(point), bytes.fromhex(signature), base.encode('utf-8')))",
].join("\n");

// The gateway's own `agent_inbox.sigs.verify_raw`: whether the raw signature
// `signatureHex` is the key `pointHex`'s over `base`, by hera's code and not
// by the client's.
export function verifyRaw(pointHex: string, signatureHex: string, base: string): boolean {
  const done = spawnSync(GATEWAY_PYTHON, ["-P", "-c", VERIFY_RAW], {
    env: { ...childEnv(), PYTHONPATH: join(repoRoot, "gateway") },
    input: JSON.stringify([pointHex, signatureHex, base]) + "\n", encoding: "utf8", timeout: COMMAND_WAIT_MS,
  });
  if (done.error !== undefined) throw done.error;
  if (done.status !== 0) throw new Error("verify_raw could not be run; it printed:\n" + done.stdout + done.stderr);
  return done.stdout === "True\n";
}

// A device's name that no other pairing of the run has: the prefix, the
// project's name and a count. `pair` offers to revoke an active web device of
// the same name (E8), so a name is never used twice. The count is kept in the
// state directory, since a run has more worker processes than one, one after
// another, and a directory is made by one caller alone.
export function uniqueName(prefix: string): string {
  const taken = join(readEnv().stateDir, "e2e-names");
  mkdirSync(taken, { recursive: true });
  const stem = prefix + "-" + test.info().project.name + "-";
  for (let count = 1; ; count += 1) {
    try {
      mkdirSync(join(taken, stem + String(count)));
      return stem + String(count);
    } catch (error) {
      if (!(error instanceof Error) || Reflect.get(error, "code") !== "EEXIST") throw error;
    }
  }
}
