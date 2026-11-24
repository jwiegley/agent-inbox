// After the last test: SIGTERM to serve, to the fleet's fake push service and
// to the fleet's loop, SIGKILL after 10 s, the fleet's tmux server down, and
// the state directory removed, the served copy of the bundle with it. The
// directory is the run's own, so nothing is left for a `dev-fleet reset` to
// reset. A setup that failed has cleaned up after itself and named no file.
// The run's file is read here, again, and not kept from the setup: a test
// that started the fleet again wrote its new loop's process there, and that
// loop is the one to stop.
//
// Before anything is stopped, and only where INBOX_ACCEPTANCE_OUT names a
// directory, two files are left in it for the acceptance run, which reads
// these two and nothing else of a run (leaveForAcceptance, below).
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ENV_VARIABLE, readEnv, writeEnv } from "./support/env";
import { isLoop, stopGateway } from "./support/gateway";

// The variable that names the acceptance run's directory, which is there
// already: the teardown makes none.
const ACCEPTANCE_OUT = "INBOX_ACCEPTANCE_OUT";

// What the teardown leaves in `directory` for the acceptance run, written
// before it stops anything, so that the process ids are the ones it is about
// to stop: `run.json`, a copy of the run's file as readEnv() reads it at
// this moment, written as that file is written (writeEnv); and `loop`, one
// line and a line feed, exactly `alive <pid>` where `ps` shows the process
// that the run's file names to be this run's loop (isLoop), and exactly
// `gone <pid>` where it does not, which is `gone 0` for a run with no fleet.
// No other value is written. A write that fails is thrown, and the teardown
// tells it on stderr and goes on.
export function leaveForAcceptance(directory: string): void {
  const env = readEnv();
  writeEnv(join(directory, "run.json"), env);
  writeFileSync(join(directory, "loop"), (isLoop(env.loopPid, env.stateDir) ? "alive " : "gone ") + String(env.loopPid) + "\n");
}

export default async function globalTeardown(): Promise<void> {
  if ((process.env[ENV_VARIABLE] ?? "") === "") return;
  const out = process.env[ACCEPTANCE_OUT] ?? "";
  if (out !== "") {
    try {
      leaveForAcceptance(out);
    } catch (error) {
      process.stderr.write("the teardown could not leave the acceptance run's two files in " + out + ": " + String(error) + "\n");
    }
  }
  const env = readEnv();
  try {
    await stopGateway(env.stateDir, env.fleet, env.loopPid);
  } finally {
    rmSync(env.stateDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
