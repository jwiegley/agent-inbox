// After the last test: SIGTERM to serve, to the fleet's fake push service and
// to the fleet's loop, SIGKILL after 10 s, the fleet's tmux server down, and
// the state directory removed, the served copy of the bundle with it. The
// directory is the run's own, so nothing is left for a `dev-fleet reset` to
// reset. A setup that failed has cleaned up after itself and named no file.
// The run's file is read here, again, and not kept from the setup: a test
// that started the fleet again wrote its new loop's process there, and that
// loop is the one to stop.
import { rmSync } from "node:fs";
import { ENV_VARIABLE, readEnv } from "./support/env";
import { stopGateway } from "./support/gateway";

export default async function globalTeardown(): Promise<void> {
  if ((process.env[ENV_VARIABLE] ?? "") === "") return;
  const env = readEnv();
  try {
    await stopGateway(env.stateDir, env.fleet, env.loopPid);
  } finally {
    rmSync(env.stateDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
