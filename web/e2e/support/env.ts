// What a run of the end-to-end tests stands on: the development gateway that
// the global setup started, read from the JSON file the setup wrote and named
// in INBOX_E2E_ENV. A worker is another process than the setup's, so this file
// is the one way a spec learns the gateway's port.
import { readFileSync, renameSync, writeFileSync } from "node:fs";

export interface E2eEnv {
  origin: string;     // http://127.0.0.1:<port>, the only origin a test opens
  port: number;
  stateDir: string;   // the gateway's state directory, the run's own
  repoRoot: string;
  bundle: string;     // the id of dist/build.json as the run began
  webRoot: string;    // the run's own copy of the bundle, `<stateDir>/web`, which the gateway serves (`web_root`) and a test may replace (support/bundle.ts)
  galleryDir: string; // the gallery, built by the setup into the state directory (support/gallery.ts)
  servePid: number;
  fleet: boolean;     // whether the fixture fleet is up
  fleetDir: string;   // the state directory's `fleet`, where the fixture fleet keeps its files; there while the fleet is up
  tmuxDir: string;    // the state directory's `tmux`, the directory of the fleet's own tmux server; there while the fleet is up
  loopPid: number;    // the process of the fleet's loop, `dev-fleet run`, as it runs now: the setup's, or the one a test started the fleet again with; 0 without a fleet
  push: boolean;      // whether web push is set up on the run's gateway, with the fleet's fake push service behind it: true in every run the setup starts
  pushPid: number;    // the process of the fake push service, `dev-fleet push`; 0 for none
  pushPort: number;   // the port of 127.0.0.1 that the fake push service listens on, a free one that the setup found: every subscription of the run names it
}

export const ENV_VARIABLE = "INBOX_E2E_ENV";

export function readEnv(): E2eEnv {
  const path = envPath();
  const read: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isEnv(read)) throw new Error(path + " is not the file the global setup writes");
  return read;
}

// The file that readEnv() reads, written whole: beside itself first and then
// moved into its place, so that a reader finds the file as it was or as it
// is, and never a part of it. The setup writes it once; a test that starts
// the fleet again writes it anew, with the new loop's process.
export function writeEnv(path: string, env: E2eEnv): void {
  const beside = path + ".new";
  writeFileSync(beside, JSON.stringify(env) + "\n", { mode: 0o600 });
  renameSync(beside, path);
}

// The file of this run, as INBOX_E2E_ENV names it.
export function envPath(): string {
  const path = process.env[ENV_VARIABLE];
  if (path === undefined || path === "")
    throw new Error(ENV_VARIABLE + " names no file: the global setup has not run");
  return path;
}

function isEnv(value: unknown): value is E2eEnv {
  if (typeof value !== "object" || value === null) return false;
  const kinds: Record<keyof E2eEnv, string> = {
    origin: "string", port: "number", stateDir: "string", repoRoot: "string", bundle: "string", webRoot: "string", galleryDir: "string", servePid: "number",
    fleet: "boolean", fleetDir: "string", tmuxDir: "string", loopPid: "number", push: "boolean", pushPid: "number", pushPort: "number",
  };
  return Object.entries(kinds).every(([key, kind]) => typeof Reflect.get(value, key) === kind);
}
