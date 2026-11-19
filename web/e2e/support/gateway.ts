// Everything the end-to-end tests need of the gateway's processes: the command
// line tool run once, `serve` and the fixture fleet's loop started and stopped
// for a run, `pair` driven through its pipes, and the gateway's own check of a
// raw signature. Every child runs with TMUX removed, so that the fixture
// fleet's tmux is its own, under the run's state directory, and never the
// caller's. Nothing here names a port: the one port is the free one that the
// global setup found, and a spec reads it from readEnv().
import { spawn, spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { test } from "@playwright/test";
import { readEnv } from "./env";

// This file is web/e2e/support/gateway.ts.
export const webRoot: string = resolve(import.meta.dirname, "../..");
export const repoRoot: string = resolve(webRoot, "..");

const AGENT_INBOX = join(repoRoot, "gateway/bin/agent-inbox");
const GATEWAY_PYTHON = join(repoRoot, "gateway/.venv/bin/python");
const SERVE_OUTPUT = "e2e-serve.out";      // what serve prints, beside its gateway.log
const FLEET_OUTPUT = "e2e-fleet-run.out";  // what the fleet's loop prints
const COMMAND_WAIT_MS = 120_000;
const SERVE_WAIT_MS = 60_000;
const PAIR_WAIT_MS = 30_000;
const KILL_AFTER_MS = 10_000;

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
const running: { serve: ChildProcess | null; fleetLoop: ChildProcess | null } = { serve: null, fleetLoop: null };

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
export function startFleet(stateDir: string, commit: string): void {
  const approved = runInbox(stateDir, ["approve-router", commit], { input: "y\n" });
  if (approved.status !== 0 || !approved.stdout.trimEnd().endsWith("approved " + commit))
    throw new Error("approve-router did not end with `approved " + commit + "`; it printed:\n" + said(approved));
  const up = runInbox(stateDir, ["dev-fleet", "up"]);
  if (up.status !== 0) throw new Error("dev-fleet up failed; it printed:\n" + said(up));
  running.fleetLoop = leftRunning(stateDir, ["dev-fleet", "run"], FLEET_OUTPUT);
}

function sleep(ms: number): Promise<void> {
  return new Promise((wake) => setTimeout(wake, ms));
}

// `serve`, left running: its process id, once `GET <origin>/build.json` has
// answered 200 with `bundle`. After 60 s, or once serve has ended, it throws
// with the tail of the gateway's log.
export async function startServe(stateDir: string, origin: string, bundle: string): Promise<number> {
  const serve = leftRunning(stateDir, ["serve"], SERVE_OUTPUT);
  running.serve = serve;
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

// The run's processes stopped: serve and the fleet's loop, then the fleet's own tmux server.
export async function stopGateway(stateDir: string, fleet: boolean): Promise<void> {
  await Promise.all([stop(running.serve), stop(running.fleetLoop)]);
  running.serve = null;
  running.fleetLoop = null;
  if (!fleet) return;
  const down = runInbox(stateDir, ["dev-fleet", "down"]);
  if (down.status !== 0) throw new Error("dev-fleet down failed; it printed:\n" + said(down));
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
