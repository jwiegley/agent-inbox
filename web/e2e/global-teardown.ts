// After the last test: SIGTERM to serve, to the fleet's fake push service and
// to the fleet's loop, SIGKILL after 10 s, the fleet's tmux server down, and
// the state directory removed, the served copy of the bundle with it. The
// directory is the run's own, so nothing is left for a `dev-fleet reset` to
// reset. A setup that failed has cleaned up after itself and named no file.
// The run's file is read here, again, before anything is stopped, and not
// kept from the setup: a test that started the fleet again wrote its new
// loop's process there, and that loop is the one to stop; a test that
// restarted the gateway wrote its new serve's (support/restart.ts), which is
// no child of this process; and a test that left the fleet's fake Home
// Assistant running left its process there (support/notifier.ts). The serve
// and the fake that the file names then are stopped first, each by its
// process id and only while `ps` shows it to be this run's own, the serve by
// SIGTERM and the fake by SIGINT, SIGKILL after 60 s; then what the setup
// started.
//
// Before anything is stopped, and only where INBOX_ACCEPTANCE_OUT names a
// directory, two files are left in it for the acceptance run, which reads
// these two and nothing else of a run (leaveForAcceptance, below), from the
// same reading of the run's file that says what is stopped.
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ENV_VARIABLE, readEnv, writeEnv } from "./support/env";
import type { RunEnv } from "./support/env";
import { isLoop, stopGateway } from "./support/gateway";
import { stopFakeHa } from "./support/notifier";
import { stopServing } from "./support/restart";

// The variable that names the acceptance run's directory, which is there
// already: the teardown makes none.
const ACCEPTANCE_OUT = "INBOX_ACCEPTANCE_OUT";

// What the teardown leaves in `directory` for the acceptance run, written
// before it stops anything, so that the process ids are the ones it is about
// to stop: `run.json`, a copy of the run's file as readEnv() reads it at
// this moment, written as that file is written (writeEnv), which names the
// serve that a test restarted and a fake Home Assistant that a test left
// running; and `loop`, one line and a line feed, exactly `alive <pid>` where
// `ps` shows the process that the run's file names to be this run's loop
// (isLoop), and exactly `gone <pid>` where it does not, which is `gone 0`
// for a run with no fleet. No other value is written. A write that fails is
// thrown, and the teardown tells it on stderr and goes on. The teardown
// gives it `env`, its own reading of the run's file; a test calls it with
// none.
export function leaveForAcceptance(directory: string, env: RunEnv = readEnv()): void {
  writeEnv(join(directory, "run.json"), env);
  writeFileSync(join(directory, "loop"), (isLoop(env.loopPid, env.stateDir) ? "alive " : "gone ") + String(env.loopPid) + "\n");
}

// The serve and the fake Home Assistant that the run's file names, each
// stopped by its process id. Each stop is awaited to its end whatever became
// of the other, and the first that failed is thrown then: what the setup
// started is stopped after it all the same, and the state directory removed.
async function stopNamed(): Promise<void> {
  const stops = await Promise.allSettled([stopServing(), stopFakeHa()]);
  for (const one of stops) if (one.status === "rejected") throw one.reason;
}

export default async function globalTeardown(): Promise<void> {
  if ((process.env[ENV_VARIABLE] ?? "") === "") return;
  const out = process.env[ACCEPTANCE_OUT] ?? "";
  const env = readEnv();
  if (out !== "") {
    try {
      leaveForAcceptance(out, env);
    } catch (error) {
      process.stderr.write("the teardown could not leave the acceptance run's two files in " + out + ": " + String(error) + "\n");
    }
  }
  try {
    await stopNamed();
  } finally {
    try {
      await stopGateway(env.stateDir, env.fleet, env.loopPid);
    } finally {
      rmSync(env.stateDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  }
}
