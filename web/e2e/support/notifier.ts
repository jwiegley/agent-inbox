// What a spec of the notifier asks of the fixture fleet's fake Home
// Assistant (gateway/README.md, "The fake Home Assistant" and, under
// "Notifications through Home Assistant", "In the web mode"): the fake
// started on a port of its own and stopped; the lines that gateway.toml takes
// for it, put into that file's text and taken out again; the phone, read and
// tapped through `dev-fleet tap`; the fake's record; and a browser paired
// under a name of its own, which `ha_iphone` then names.
//
// The fake is started here and the gateway is not: hera reads
// `ha-webhook-url` and its `ha_` keys at its own start alone, so a spec that
// needs hera to post to the fake starts the fake first, which writes that
// file, and then restarts the gateway with the lines
// (`restartGateway(withHa(fake.lines, phone.name))` of support/restart.ts),
// and puts the file back in an `afterAll` (`restartGateway(withoutHa)`).
// `dev-fleet tap` needs no running fake: it reads the fake's record and posts
// to the run's gateway itself, in plain HTTP to its one listener.
import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import type { Page } from "@playwright/test";
import { pairIn } from "../fixtures";
import { envPath, readEnv, writeEnv } from "./env";
import { freePort, inbox, repoRoot, revoke, uniqueName } from "./gateway";
import type { Done } from "./gateway";
import { endById, runsCommand } from "./restart";

const AGENT_INBOX = join(repoRoot, "gateway/bin/agent-inbox");
// The fake, as the tool is asked for it, and the file of the state directory that takes what it prints.
const HA: readonly string[] = ["dev-fleet", "ha"];
const HA_OUTPUT = "e2e-fleet-ha.out";
// How long the fake has to print its lines and to answer on its port, and how often it is looked at.
const HA_WAIT_MS = 30_000;
const POLL_MS = 100;
// The five of the six lines the fake prints that gateway.toml takes as they stand, by their keys, in its order. The
// sixth, `ha_iphone`, is printed as a placeholder that gateway.toml is refused with: withHa writes that key itself.
const HA_KEYS: readonly string[] = ["ha_host", "ha_secret_sha256", "ha_user_id", "ha_watch_id", "ha_webhook_http"];
const HA_IPHONE = "ha_iphone";
// The fake's record under the state directory, one line of JSON for each call, tap and report.
const HA_RECORD = "fleet/ha/calls.jsonl";

export interface FakeHa {
  lines: string[];        // the five lines, each as the fake printed it; none names the port
  port: number;           // the port of 127.0.0.1 it serves on
  stop(): Promise<void>;  // SIGINT to its process, awaited until it is gone; the run's file then names no fake
}

function sleep(ms: number): Promise<void> {
  return new Promise((wake) => setTimeout(wake, ms));
}

function said(done: Done): string {
  return done.stdout + done.stderr;
}

// The fake of the process id `pid` stopped as Ctrl-C stops it, where it is this run's still, and the run's file
// cleared of it where the file names that process.
async function stopFake(pid: number): Promise<void> {
  await endById(pid, HA, "SIGINT");
  const env = readEnv();
  if (env.haPid === pid) writeEnv(envPath(), { ...env, haPid: null, haPort: null });
}

// The fake Home Assistant that the run's file names stopped, where it names one: the teardown's, for a fake that a
// test left running.
export async function stopFakeHa(): Promise<void> {
  const pid = readEnv().haPid;
  if (pid !== null) await stopFake(pid);
}

// The fixture fleet's fake Home Assistant, `dev-fleet ha --port <port>`, left running on `port` of 127.0.0.1, or
// with none on a port found free: its five lines and its port, once it has printed the lines and answers there.
// The fake itself writes its port into `<stateDir>/ha-webhook-url`, with the id that file held where it was there
// (gateway/README.md, "Its port"), so a spec gives `port` to start the fake again where a running gateway already
// posts. Its process id and its port are written into the run's file as soon as it is started, so that the
// teardown stops one that a test left running. It runs with TMUX removed and prints into a file of the state
// directory, since it may outlive the worker that started it. It restarts no gateway and writes nothing into
// gateway.toml. A run has one fake at a time: a second start while the one that the file names runs is refused.
// Where the fake ends, as on a port that is taken, or does not come to answer within 30 s, nothing of it is left
// running and what it printed is thrown.
export async function startFakeHa(port?: number): Promise<FakeHa> {
  const env = readEnv();
  if (env.haPid !== null && runsCommand(env.haPid, HA))
    throw new Error("a fake Home Assistant of this run runs already (process " + String(env.haPid) + ", port " + String(env.haPort) + "): stop it first");
  const listen = port ?? await freePort();
  const output = join(env.stateDir, HA_OUTPUT);
  const from = existsSync(output) ? statSync(output).size : 0;
  const childEnv = { ...process.env };
  delete childEnv.TMUX;
  const file = openSync(output, "a", 0o600);
  let fake;
  try {
    fake = spawn(AGENT_INBOX, ["--env", "dev", "--state-dir", env.stateDir, ...HA, "--port", String(listen)], { env: childEnv, stdio: ["ignore", file, file] });
  } finally {
    closeSync(file);
  }
  fake.on("error", () => undefined);  // a start that failed shows as no pid, below
  const pid = fake.pid;
  if (pid === undefined) throw new Error("could not start " + AGENT_INBOX + " " + HA.join(" "));
  fake.unref();
  writeEnv(envPath(), { ...readEnv(), haPid: pid, haPort: listen });

  const printed = (): string => readFileSync(output, "utf8").slice(from);
  const ended = (): boolean => fake.exitCode !== null || fake.signalCode !== null;
  const until = Date.now() + HA_WAIT_MS;
  let last = "it printed no lines";
  while (Date.now() < until && !ended()) {
    const whole = printed().split("\n").slice(0, -1);  // the lines that are whole
    const lines = HA_KEYS.map((key) => whole.find((line) => line.startsWith(key + " = ")));
    if (lines.every((line): line is string => line !== undefined) && whole.some((line) => line.startsWith(HA_IPHONE + " = "))) {
      try {
        // A GET, which the webhook's one route refuses and its record does not hold.
        const answer = await fetch("http://127.0.0.1:" + String(listen) + "/api/webhook/none", { signal: AbortSignal.timeout(5_000) });
        if (answer.status === 405 && !ended()) return { lines, port: listen, stop: () => stopFake(pid) };
        last = "GET /api/webhook/none answered " + String(answer.status);
      } catch (error) {
        last = String(error);
      }
    }
    await sleep(POLL_MS);
  }
  const why = ended() ? ": it ended" : " within 30 s";
  await stopFake(pid);
  throw new Error("the fake Home Assistant did not answer on port " + String(listen) + why + " (" + last + "); it printed:\n" + printed());
}

// gateway.toml's text without any `ha_` line: Home Assistant's path off at the gateway's next start.
export function withoutHa(toml: string): string {
  const kept = toml.split("\n").filter((line) => !line.startsWith("ha_")).join("\n");
  return kept === "" || kept.endsWith("\n") ? kept : kept + "\n";
}

// What makes gateway.toml's text name the fake and the phone: any earlier `ha_` line removed, then the five lines
// of the fake and `ha_iphone = "<phoneName>"`, the phone's pairing by its name ("In the web mode", 2).
export function withHa(lines: string[], phoneName: string): (toml: string) => string {
  return (toml) => withoutHa(toml) + [...lines, HA_IPHONE + " = " + JSON.stringify(phoneName)].join("\n") + "\n";
}

// A notification that stands on the fake's phone, each member as `dev-fleet tap` prints it: `button` is the word a tap takes.
export interface Card {
  tag: string;
  level: string;
  title: string;
  body: string;
  buttons: { button: string; title: string; auth: unknown }[];
}

function isCard(value: unknown): value is Card {
  if (typeof value !== "object" || value === null) return false;
  const buttons: unknown = Reflect.get(value, "buttons");
  return ["tag", "level", "title", "body"].every((key) => typeof Reflect.get(value, key) === "string")
    && Array.isArray(buttons)
    && buttons.every((button: unknown) => typeof button === "object" && button !== null
      && typeof Reflect.get(button, "button") === "string" && typeof Reflect.get(button, "title") === "string" && "auth" in button);
}

// `dev-fleet tap` and `args`, for the run's own gateway.
function devTap(args: readonly string[]): Done {
  return inbox(["dev-fleet", "tap", ...args]);
}

// The one line of JSON that a command printed, where it printed exactly that: an object's members; null otherwise.
function printedObject(stdout: string): Record<string, unknown> | null {
  let read: unknown;
  try {
    read = JSON.parse(stdout);
  } catch {
    return null;
  }
  return typeof read === "object" && read !== null && !Array.isArray(read) ? { ...read } : null;
}

// A member of what a command printed that must be a status: a number, or null for none.
function statusOf(printed: Record<string, unknown> | null): number | null {
  const status = printed?.status;
  return typeof status === "number" ? status : null;
}

// The notifications that stand on the fake's phone, as `dev-fleet tap` with no word lists them: one for each line.
export function standing(): Card[] {
  const done = devTap([]);
  if (done.status !== 0) throw new Error("dev-fleet tap could not list what stands; it printed:\n" + said(done));
  return done.stdout.split("\n").filter((line) => line !== "").map((line) => {
    const card: unknown = JSON.parse(line);
    if (!isCard(card)) throw new Error("dev-fleet tap listed a line that is no notification: " + line);
    return card;
  });
}

// The first standing notification whose title holds `titleHolds`, looked for every second for `seconds` at most: a
// blocking card goes 20 s after its question arrives, and waits for as long as a page is in front and was touched
// within the last 60 s. After that, what stands is thrown.
export async function untilCard(titleHolds: string, seconds: number = 90): Promise<Card> {
  const until = Date.now() + seconds * 1000;
  for (;;) {
    const cards = standing(), found = cards.find((card) => card.title.includes(titleHolds));
    if (found !== undefined) return found;
    if (Date.now() >= until)
      throw new Error("no notification whose title holds `" + titleHolds + "` stood within " + String(seconds) + " s; there stand: " + JSON.stringify(cards.map((card) => card.title)));
    await sleep(1_000);
  }
}

// What a tap gave: `exit`, the command's status, 0 for a 202, for `open` and for `later`, and 1 otherwise; `http`,
// the `status` of the one line of JSON it printed, hera's answer to a tap that was posted, 0 for `later`, which
// posts nothing, and null where no such line was printed, as for `open` and for a tap that the fake refused, and
// where hera gave no answer; `code` and `reason`, that line's `response.error.code` and `response.error.reason`
// where the response is a refusal, and null otherwise; `out`, its stdout trimmed, the link for `open`; and `err`,
// its stderr trimmed, `needs unlock` for a button that asks for the unlock without `--unlocked`.
export interface Tapped { exit: number; http: number | null; code: string | null; reason: string | null; out: string; err: string }

// `dev-fleet tap <tag> <button>` with `flags`, as `--unlocked`, `--stale`, `--watch` or `--text <text>`.
export function tap(tag: string, button: string, flags: string[] = []): Tapped {
  const done = devTap([tag, button, ...flags]);
  const out = done.stdout.trim(), printed = printedObject(out);
  const response: unknown = printed?.response;
  const error: unknown = typeof response === "object" && response !== null ? Reflect.get(response, "error") : null;
  const member = (key: string): string | null => {
    const value: unknown = typeof error === "object" && error !== null ? Reflect.get(error, key) : null;
    return typeof value === "string" ? value : null;
  };
  return { exit: done.status, http: statusOf(printed), code: member("code"), reason: member("reason"), out, err: done.stderr.trim() };
}

// The package's failure report posted to hera, `dev-fleet tap --report <kind> [--detail <text>]`, which prints
// `{"status"}`: the command's status, 0 for a 200, and that status, null where hera gave no answer.
export function report(kind: string, detail?: string): { exit: number; http: number | null } {
  const done = devTap(["--report", kind, ...(detail === undefined ? [] : ["--detail", detail])]);
  return { exit: done.status, http: statusOf(printedObject(done.stdout.trim())) };
}

// The fake's record, `<stateDir>/fleet/ha/calls.jsonl`, the oldest line first: each call it took, each tap and
// each report. None where the file is absent, as before the fake's first call and after a `dev-fleet reset`.
export function haCalls(): Record<string, unknown>[] {
  const record = join(readEnv().stateDir, HA_RECORD);
  if (!existsSync(record)) return [];
  return readFileSync(record, "utf8").split("\n").filter((line) => line !== "").map((line) => {
    const entry: unknown = JSON.parse(line);
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) throw new Error(record + " holds a line that is no object: " + line);
    return { ...entry };
  });
}

// The phone: a Chromium profile of its own under the run's state directory, paired with no one at the terminal
// under a name that no other pairing of the run has (`uniqueName("phone")`), its page then closed, so that
// nothing of it is in front. `ha_iphone` names it by `name`. `close` closes the profile, removes its directory and
// revokes the device, as the fixtures' profiles do at their end; a device revoked already stays so. With `first`,
// the paired page is handed to it before it is closed: a look at what hera serves a paired device, for a caller
// that has no other page yet.
export async function phoneProfile(first?: (page: Page) => Promise<void>): Promise<{ deviceId: string; name: string; close(): Promise<void> }> {
  const env = readEnv();
  const profiles = join(env.stateDir, "e2e-browsers");
  mkdirSync(profiles, { recursive: true, mode: 0o700 });
  const directory = mkdtempSync(join(profiles, "phone-"));
  const remove = (): void => rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  try {
    const context = await chromium.launchPersistentContext(directory, { headless: true, baseURL: env.origin, serviceWorkers: "block" });
    try {
      const name = uniqueName("phone");
      const { page, deviceId } = await pairIn(context, name);
      if (first !== undefined) await first(page);
      await page.close();
      const close = async (): Promise<void> => {
        try {
          await context.close();
          remove();
        } finally {
          revoke(deviceId);
        }
      };
      return { deviceId, name, close };
    } catch (error) {
      await context.close();
      throw error;
    }
  } catch (error) {
    remove();
    throw error;
  }
}
