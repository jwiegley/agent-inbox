// The proof of what the parity pass's last specs stand on, in the last
// project alone (support/restart.ts, support/notifier.ts): the run's one
// gateway stopped and started again by a test, with the pairing kept and one
// `serve` left, whose process the run's file then names, and names from the
// moment it is spawned, before it serves anything; a gateway.toml that
// hera refuses put back, and the gateway started on it again; and the
// fixture fleet's fake Home Assistant started on a free port, read and
// stopped, with nothing of it written into gateway.toml.
//
// The file's name sorts after zzz-handover-rows.spec.ts on purpose, and it
// runs in `chromium-desktop` alone, which is the configuration's last
// project: a restart ends every stream that is open, drops what hera kept in
// memory, and leaves a `serve` that is no child of the setup's, so it stands
// behind every other file that blocks the service worker. The files that
// allow the worker run after it all the same, in a worker of their own, on
// the gateway as it leaves it: restarted, on the setup's own gateway.toml
// (web/README.md, "The specs that restart the gateway").
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import type { Server } from "node:net";
import { join } from "node:path";
import { expect, test } from "./fixtures";
import { openHealth } from "./support/appPage";
import { readEnv } from "./support/env";
import { startFakeHa } from "./support/notifier";
import type { FakeHa } from "./support/notifier";
import { openStream } from "./support/page";
import { restartGateway, runsCommand, startServing, stopServing, tomlNow } from "./support/restart";

test.describe.configure({ mode: "serial" });

test.beforeEach(() => {
  test.skip(test.info().project.name !== "chromium-desktop", "restarts the run's one gateway");
});

// A stop is given 60 s and a start 60 s (support/restart.ts): a test that restarts once, and one whose first start fails.
const RESTART_MS = 240_000;
const RESTART_TWICE_MS = 360_000;
// The five lines of the fake Home Assistant that gateway.toml takes as they stand, by their keys, in the order it prints them.
const HA_KEYS: readonly string[] = ["ha_host", "ha_secret_sha256", "ha_user_id", "ha_watch_id", "ha_webhook_http"];
// The file that the gateway reads the fake's address from at its start (gateway/README.md, "The fake Home Assistant").
const WEBHOOK_FILE = "ha-webhook-url";

// What `ps -p <pid>` shows of a process, its command line: nothing for a process that is gone.
function shown(pid: number): string {
  const done = spawnSync("ps", ["-ww", "-o", "command=", "-p", String(pid)], { encoding: "utf8", timeout: 30_000 });
  if (done.error !== undefined) throw done.error;
  return done.stdout.trim();
}

// The one line of the state directory's `ha-webhook-url`: the file is that line and a line feed.
function webhookAddress(): string {
  const text = readFileSync(join(readEnv().stateDir, WEBHOOK_FILE), "utf8");
  expect(text, WEBHOOK_FILE + " is one line").toMatch(/^[^\n]+\n$/);
  return text.trimEnd();
}

// The port `port` of 127.0.0.1 held by a listener of the test's own, so that no free port found meanwhile is that one.
function hold(port: number): Promise<Server> {
  return new Promise((held, failed) => {
    const server = createServer();
    server.once("error", failed);
    server.listen(port, "127.0.0.1", () => { held(server); });
  });
}

test("chromiumDesktopIsTheLastProject", () => {
  expect(test.info().config.projects.map((project) => project.name)).toEqual(["webkit-phone", "chromium-phone", "webkit-desktop", "chromium-desktop"]);
});

test("aRestartKeepsThePairingAndLeavesOneGateway", async ({ page, profile }) => {
  test.setTimeout(RESTART_MS);
  const old = readEnv().servePid;
  // The page stands at the build's list, where the fixture left it, with none of the client's code: nothing of it asks hera while hera is down.
  await restartGateway();
  const now = readEnv().servePid;
  expect(now, "the run's file names the new serve").not.toBe(old);
  await openStream(page);
  await openHealth(page);
  await expect(page.getByTestId("this-device").getByTestId("device-id")).toHaveText(profile.deviceId);
  expect(shown(old), "the serve that was stopped").toBe("");
  expect(shown(now), "the serve that the run's file names").toContain("--state-dir " + readEnv().stateDir + " serve");
});

// The whole-branch review's E12. A start waits up to 60 s for the new serve to serve the bundle, and a run that is
// cut inside that wait leaves the serve alive, a child of a worker that is gone: only the run's file can say which
// process it is, for the teardown and for whoever ends a cut run by the ids of that file. So the file names the new
// serve as it is spawned. startServing runs as far as its first wait before it hands its promise back, the spawn
// behind it and nothing asked of the serve yet: read at that moment, the file names another process than the one
// that was stopped, the one that then comes to serve, and that process is this run's `serve`.
test("theRunsFileNamesTheNewServeFromItsSpawn", async () => {
  test.setTimeout(RESTART_MS);
  const old = readEnv().servePid;
  await stopServing();
  // Nothing is expected between the stop and the start's end: a failure there would leave the run with no gateway.
  const starting = startServing();
  let atTheSpawn: number;
  try {
    atTheSpawn = readEnv().servePid;
  } finally {
    await starting;
  }
  expect(shown(old), "the serve that was stopped").toBe("");
  expect(atTheSpawn, "the serve that the run's file named while its start was still awaited").not.toBe(old);
  expect(readEnv().servePid, "the serve that the run's file names once the start has ended").toBe(atTheSpawn);
  expect(runsCommand(atTheSpawn, ["serve"]), "that process is this run's serve").toBe(true);
  const answer = await fetch(readEnv().origin + "/build.json", { signal: AbortSignal.timeout(5_000) });
  expect(answer.status).toBe(200);
});

test("aFileThatHeraRefusesIsPutBack", async () => {
  test.setTimeout(RESTART_TWICE_MS);
  const before = tomlNow();
  // hera refuses a key that is not listed by its name, on stderr, and the start's error holds the gateway's log beside it.
  const refused = await restartGateway((toml) => toml + "\nnot_a_key = 1\n").then(() => null, (error: unknown) => String(error));
  expect(refused, "the restart on a file that hera refuses").toContain("gateway.log:\n");
  expect(refused).toContain("key not listed: not_a_key");
  expect(tomlNow()).toBe(before);
  const answer = await fetch(readEnv().origin + "/build.json", { signal: AbortSignal.timeout(5_000) });
  expect(answer.status).toBe(200);
});

test("theFakeHomeAssistantPrintsItsLinesAndStops", async () => {
  test.setTimeout(RESTART_MS);
  const toml = tomlNow();
  const prefix = (port: number): string => "http://127.0.0.1:" + String(port) + "/api/webhook/";

  const first = await startFakeHa();
  let firstPid: number | null = null, firstAddress = "";
  try {
    expect(first.lines).toHaveLength(HA_KEYS.length);
    HA_KEYS.forEach((key, at) => { expect(first.lines[at]?.startsWith(key + " = "), "line " + String(at + 1) + " begins " + key).toBe(true); });
    firstPid = readEnv().haPid;
    expect(typeof firstPid, "the run's file names the fake's process").toBe("number");
    expect(readEnv().haPort).toBe(first.port);
    firstAddress = webhookAddress();
    expect(firstAddress.startsWith(prefix(first.port)), firstAddress + " names the port that startFakeHa gave").toBe(true);
    expect(tomlNow()).toBe(toml);
  } finally {
    await first.stop();
  }
  expect(readEnv().haPid).toBeNull();
  expect(readEnv().haPort).toBeNull();
  expect(shown(firstPid ?? 0), "the fake that was stopped").toBe("");

  // A second start, on another free port: the first one's is held meanwhile, so that the port found is another for certain.
  const held = await hold(first.port);
  let second: FakeHa;
  try {
    second = await startFakeHa();
  } finally {
    await new Promise<void>((closed) => { held.close(() => { closed(); }); });
  }
  try {
    expect(second.port).not.toBe(first.port);
    const secondAddress = webhookAddress();
    expect(secondAddress.startsWith(prefix(second.port)), secondAddress + " names the second port").toBe(true);
    expect(secondAddress.slice(prefix(second.port).length), "the id after /api/webhook/ is the one the file held").toBe(firstAddress.slice(prefix(first.port).length));
    expect(tomlNow()).toBe(toml);
  } finally {
    await second.stop();
  }
  expect(readEnv().haPid).toBeNull();
  expect(tomlNow()).toBe(toml);
});
