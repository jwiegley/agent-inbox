// Before the first test: a development gateway of the run's own, in the web
// mode on a free loopback port, over a new state directory, with the fixture
// fleet up behind it; and the look's gallery, built into that directory, where
// no gateway serves it. Nothing of it is production's or the day-to-day
// development gateway's: the state directory is /tmp/aiw-<random>, and the
// teardown removes it. Whatever fails here stops what was started and removes
// the directory before it throws.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ENV_VARIABLE, writeEnv } from "./support/env";
import type { E2eEnv } from "./support/env";
import { buildGallery } from "./support/gallery";
import { freePort, repoRoot, startFleet, startServe, stopGateway, webRoot } from "./support/gateway";

const DRIVER = "INBOX_PLAYWRIGHT_DRIVER";
const BROWSERS = "PLAYWRIGHT_BROWSERS_PATH";
const COMMIT = "AGENT_INBOX_DIALOG_COMMIT";
const NO_FLEET = "INBOX_E2E_NO_FLEET";

// A member of a JSON file that must be a string.
function member(path: string, key: string): string {
  const read: unknown = JSON.parse(readFileSync(path, "utf8"));
  const value: unknown = typeof read === "object" && read !== null ? Reflect.get(read, key) : undefined;
  if (typeof value !== "string") throw new Error(path + " holds no " + key);
  return value;
}

export default async function globalSetup(): Promise<void> {
  delete process.env[ENV_VARIABLE];  // the teardown reads only what this run wrote

  // 1. The browsers are nixpkgs', so its driver and the installed package are one version (12.4).
  const installed = member(join(webRoot, "node_modules/@playwright/test/package.json"), "version");
  const driver = process.env[DRIVER];
  if (driver !== installed)
    throw new Error("Playwright versions differ: @playwright/test " + installed + ", nixpkgs' playwright-driver "
      + (driver ?? "unknown (" + DRIVER + " is not set: run npm run e2e)"));
  if ((process.env[BROWSERS] ?? "") === "")
    throw new Error(BROWSERS + " is not set: npm run e2e sets it to nixpkgs' browsers");

  // 2. The bundle that the script built just now.
  const built = join(webRoot, "dist/build.json");
  if (!existsSync(built)) throw new Error(built + " is missing: npm run e2e builds the client first");
  const bundle = member(built, "bundle");

  const fleet = process.env[NO_FLEET] !== "1";
  const commit = process.env[COMMIT] ?? "";
  if (fleet && commit === "")
    throw new Error("the fixture fleet needs the director's commit: set " + COMMIT + " to its full id, or "
      + NO_FLEET + "=1 to run without the fleet");

  // 3. The state directory, short so that the fleet's tmux socket fits its path; mkdtemp makes it 0700.
  const stateDir = mkdtempSync("/tmp/aiw-");
  try {
    // The gallery, built now that the client's build is found: a build that fails stops the run here, with Vite's word for it.
    const galleryDir = join(stateDir, "gallery");
    buildGallery(galleryDir);

    const port = await freePort();
    const origin = "http://127.0.0.1:" + String(port);
    writeFileSync(join(stateDir, "gateway.toml"), 'listen = "loopback"\nport = ' + String(port) + "\n", { mode: 0o600 });

    // 4. The fixture fleet, and 5. the gateway, awaited until it serves the bundle.
    const loopPid = fleet ? startFleet(stateDir, commit) : 0;
    const servePid = await startServe(stateDir, origin, bundle);

    // 6. What the workers read. The loop's process is named so that a test can hold the loop still, and start the
    // fleet again with a loop of its own, whose process it then writes here in the first one's place.
    const env: E2eEnv = {
      origin, port, stateDir, repoRoot, bundle, galleryDir, servePid, fleet,
      // Where the development gateway keeps the fleet's files and its tmux server (gateway/README.md): made by `dev-fleet up`.
      fleetDir: join(stateDir, "fleet"), tmuxDir: join(stateDir, "tmux"), loopPid,
    };
    const file = join(stateDir, "e2e-env.json");
    writeEnv(file, env);
    process.env[ENV_VARIABLE] = file;
  } catch (error) {
    try {
      await stopGateway(stateDir, fleet);
    } finally {
      rmSync(stateDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
    throw error;
  }
}
