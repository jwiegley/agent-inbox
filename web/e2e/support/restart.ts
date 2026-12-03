// The run's one gateway stopped and started again by a test, with its
// gateway.toml changed in between where the test says so: for the specs that
// sort last and run in `chromium-desktop` alone (web/README.md, "The specs
// that restart the gateway"). A restart ends every stream that is open and
// drops what hera held in memory, and the `serve` it leaves is a child of the
// worker that started it and no child of the setup's: its process id is
// written into the run's file, and the teardown, which reads that file
// again, stops it by that id (global-teardown.ts).
//
// A process is found by the process id that the run's file names and by
// nothing else, looked at with `ps -p <pid>`, and signalled by that id only
// while `ps` shows it to be this run's own: never by a name or a pattern.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { envPath, readEnv, writeEnv } from "./env";
import { startServe, stopGateway } from "./gateway";

const TOML = "gateway.toml";
const PS_WAIT_MS = 30_000;
// How long a process that was told to end has before SIGKILL: hera winds its loops down for 35 s at most and its
// listeners for 12 s (gateway/agent_inbox/server.py), and the fake Home Assistant waits 20 s for a report on its way.
const END_WAIT_MS = 60_000;
// How long a process has to be gone after SIGKILL, and how often it is looked for.
const KILLED_WAIT_MS = 10_000;
const GONE_POLL_MS = 100;

function sleep(ms: number): Promise<void> {
  return new Promise((wake) => setTimeout(wake, ms));
}

// What `ps -p <pid>` shows of the process `pid`, its command line; null where it shows no such process. A process
// that has ended and waits for its parent is shown still, by a line that holds none of its arguments.
function shown(pid: number): string | null {
  if (!Number.isSafeInteger(pid) || pid <= 0) return null;
  const done = spawnSync("ps", ["-ww", "-o", "command=", "-p", String(pid)], { encoding: "utf8", timeout: PS_WAIT_MS });
  if (done.error !== undefined) throw done.error;
  return done.status === 0 ? done.stdout.trim() : null;
}

// Whether the process `pid` runs the command `words` of the tool for this run's state directory, as `serve` or
// `dev-fleet ha`: `ps` shows its command line, which names the state directory and then the command. A process
// that has ended, and another that was since given the same id, are each no.
export function runsCommand(pid: number, words: readonly string[]): boolean {
  return (shown(pid) ?? "").includes(["--state-dir", readEnv().stateDir, ...words].join(" "));
}

// The signal `signal` sent to the process `pid`: whether the process was there to take it (gateway.ts has the same).
function signalled(pid: number, signal: NodeJS.Signals): boolean {
  try {
    process.kill(pid, signal);
    return true;
  } catch (error) {
    if (error instanceof Error && Reflect.get(error, "code") === "ESRCH") return false;
    throw error;
  }
}

// The process `pid` ended, where `ps` shows it to be the command `words` of this run's state directory: continued
// first, since a test may have left it stopped, then `signal`, and awaited until `ps -p` shows no such process any
// more, the one that has ended and waits for its parent included; after 60 s SIGKILL, to that id and only while it
// is that command still. A process that is not that command, one that is gone among them, is sent nothing. One
// that `ps` still shows 10 s after SIGKILL is thrown by its id and what `ps` shows of it.
export async function endById(pid: number, words: readonly string[], signal: NodeJS.Signals): Promise<void> {
  if (!runsCommand(pid, words)) return;
  if (!signalled(pid, "SIGCONT") || !signalled(pid, signal)) return;
  const killAt = Date.now() + END_WAIT_MS;
  let killed = false;
  for (let last = shown(pid); last !== null; last = shown(pid)) {
    if (!killed && Date.now() >= killAt) {
      if (runsCommand(pid, words)) signalled(pid, "SIGKILL");
      killed = true;
    }
    if (Date.now() >= killAt + KILLED_WAIT_MS)
      throw new Error("the process " + String(pid) + " (" + words.join(" ") + ") was told to end and `ps` still shows it: " + last);
    await sleep(GONE_POLL_MS);
  }
}

// The run's gateway stopped: SIGTERM to the `serve` that the run's file names, awaited until `ps -p` no longer
// shows it, at most 60 s, then SIGKILL to that id. The file names it still: startServing writes the next one.
export async function stopServing(): Promise<void> {
  await endById(readEnv().servePid, ["serve"], "SIGTERM");
}

// The run's gateway started, as the setup starts it (startServe, awaited until it serves the run's bundle), and its
// process id written into the run's file, in the place of the one that was stopped. The id is written as the
// process is spawned, before the wait for it to serve, as startLoop writes the loop's and startFakeHa the fake's:
// the wait is 60 s at the most, the serve is a child of this worker and outlives it, and a run that is cut inside
// the wait is ended by the ids of the run's file, which must name this serve by then and not the one that was
// stopped (the whole-branch review's E12; `theRunsFileNamesTheNewServeFromItsSpawn` of zzzz-harness.spec.ts). A
// start that fails throws startServe's own error, which holds the last 20 lines of gateway.log and of what serve
// printed, and leaves no serve of this worker's running: the one that did not come to serve is stopped, by this
// worker's own handle of it, which is all that the teardown's stop does in a worker that started no loop and no
// fake push service; the file then names a process that is gone, as it does after a stop.
//
// With `bundle`, the gateway is awaited until it serves that bundle and not the run's own: for a test that put
// another bundle into the served directory while no gateway ran (support/bundle.ts).
export async function startServing(bundle?: string): Promise<void> {
  const env = readEnv();
  try {
    await startServe(env.stateDir, env.origin, bundle ?? env.bundle, (pid) => { writeEnv(envPath(), { ...readEnv(), servePid: pid }); });
  } catch (error) {
    await stopGateway(env.stateDir, false);
    throw error;
  }
}

// The text of the run's gateway.toml as it stands.
export function tomlNow(): string {
  return readFileSync(join(readEnv().stateDir, TOML), "utf8");
}

// What production gives one address a minute, which is the gateway's where its gateway.toml names no number
// (gateway/README.md, "Limits").
const ADDRESS_PER_MINUTE = 300;

// How many requests a minute the run's gateway gives one address before any signature, as its gateway.toml stands:
// the `address_per_minute` that the setup wrote there (global-setup.ts), and production's number where the file
// names none. A spec that lets the address earn back what it spent counts its wait from this, so that the wait is
// the limit's own and follows it.
export function addressPerMinute(): number {
  const given = /^address_per_minute = (\d+)$/m.exec(tomlNow())?.[1];
  return given === undefined ? ADDRESS_PER_MINUTE : Number(given);
}

// The gateway stopped, its gateway.toml replaced by what `change` makes of it, and the gateway started again;
// with no `change`, stopped and started on the file as it stands. hera reads the file at its start alone. Where
// the start fails, as on a file that hera refuses, the earlier text is written back and the gateway started
// again on it, and the error of the start that failed is thrown, which holds the last 20 lines of gateway.log;
// where that second start fails too, its own error is thrown, and the run has no gateway. The new text is made
// before anything is stopped, so a `change` that throws leaves the gateway running. A test that changes the file
// puts it back in an `afterAll`, by a restart of its own.
export async function restartGateway(change?: (toml: string) => string): Promise<void> {
  const path = join(readEnv().stateDir, TOML), before = tomlNow();
  const after = change === undefined ? before : change(before);
  await stopServing();
  if (after !== before) writeFileSync(path, after);
  try {
    await startServing();
  } catch (error) {
    if (after !== before) writeFileSync(path, before);
    await startServing();
    throw error;
  }
}
