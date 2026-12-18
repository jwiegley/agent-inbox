// The notifier's run against the fixture fleet's fake Home Assistant, as a
// page shows it (gateway/README.md, "Phase 2C's notifier run" and, under
// "Notifications through Home Assistant", "In the web mode"; the web app's
// design, 5.6, 10.1 and D14; the contracts' C7): each test is named for the
// row of the gateway's table that it holds, in the table's order but for the
// rows that end the path, which come last. The phone is the fixture fleet's:
// its cards are read and its buttons tapped through `dev-fleet tap`
// (support/notifier.ts), and the page under test is the worker's own, a
// browser beside the phone, which shows what each tap left.
//
// The file is one of the specs that restart the run's gateway (README.md,
// "The specs that restart the gateway"): it runs in `chromium-desktop`
// alone, serial, behind zzzz-harness.spec.ts. Before its first test the fake
// Home Assistant is started, a browser of its own is paired as the phone,
// that phone's page waits until hera holds each question that stands open
// in a pane of the fleet's (heraHoldsWhatStands, below, says why),
// and the gateway is started again with the fake's lines and
// `ha_iphone = "<the phone's name>"`; after its last, whatever happened,
// answers are enabled, the breaker is reset, the fake is stopped, the
// gateway is started again on the gateway.toml that the setup wrote, and the
// phone is revoked.
//
// A blocking card goes 20 s after its question arrives, and waits while a
// device is in front and was touched within the last 60 s: every test that
// waits for a card hides its page first, which tells hera at once that the
// device has left the front.
//
// What the file types and leaves. Typed operations: seven, every one a tap
// of the phone's that hera took: dev-menu's menu answered three times (rows
// 1 and 9, option 1; the link's test, option 2), dev-permission's dialog
// twice (row 2, and row 4 from the Watch), the steward's letter once, and
// one reply to dev-prose's chat. The page's one answer, row 14's, is refused.
// Step 1 leaves its page hidden for 30 s, and types nothing.
// A question that stands open when a test asks a fresh one is answered in
// its pane, by the test. It leaves dev-menu's menu and dev-permission's
// dialog open, as a fresh fleet has them, no question of the steward's open
// (one that stood open at row 8 is dropped there), no queue on dev-prose,
// the breaker not tripped and answers enabled; and in the stream the notices
// that the rows raised, unread, which hera keeps until John reads them
// (`Notification answer refused`, `Home Assistant's limit` and `Gateway
// restarted with`).
import type { Locator, Page } from "@playwright/test";
import { expect, paced, test } from "./fixtures";
import { openHealth, openHistory, openSettings, syncNow, toTheStream } from "./support/appPage";
import { openChat } from "./support/chat";
import { readEnv } from "./support/env";
import {
  askSteward, declare, dropSteward, fleetFile, MENU_OPEN, openForm, paneKeys, paneText, pauseLoop, queueOff, queueOn, resumeLoop, scan, STRICT_TAKEN,
} from "./support/fleet";
import { conductorRow, openFleet } from "./support/fleetPage";
import { inbox, resetBreaker, revoke } from "./support/gateway";
import { haCalls, phoneProfile, report, standing, startFakeHa, tap, untilCard, withHa, withoutHa } from "./support/notifier";
import type { Card, FakeHa, Tapped } from "./support/notifier";
import { ACT_WAIT_MS, dump, HAND_MS, live, member, openByLink, openStream, question, ROW_WAIT_MS, rowOf, setVisibility, watch } from "./support/page";
import type { Watched } from "./support/page";
import { restartGateway, tomlNow } from "./support/restart";

test.describe.configure({ mode: "serial" });

test.beforeEach(() => {
  test.skip(test.info().project.name !== "chromium-desktop", "restarts the run's one gateway");
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// The one project the file runs in: its hooks restart the gateway, and a hook runs whatever a `beforeEach` skips.
const LAST_PROJECT = "chromium-desktop";
// Whether the hooks have anything to do: in the file's one project, in a run with the fixture fleet, whose panes
// every row from the first asks through. Elsewhere every test is skipped, and the hooks start no fake, pair no
// phone and restart nothing.
function runsHere(project: string): boolean {
  return project === LAST_PROJECT && readEnv().fleet;
}
// A stop is given 60 s and a start 60 s (support/restart.ts), and the phone's pairing 30 s more than once.
const TURN_ON_MS = 300_000;
const TURN_OFF_MS = 300_000;
// A test that waits for one card or two: each some 25 s after its question, longer under load, and once behind an outage's return of 180 s.
const CARD_TEST_MS = 480_000;
// The outage's test, by the plan's own number: 20 s, 120 s of unaccepted posts, a restart, and the fake's return.
const OUTAGE_TEST_MS = 600_000;

// The sessions of the fleet that the rows ask through, by their titles, and the steward by its conductor's name and by its pane's session.
const MENU = "dev-menu", PERMISSION = "dev-permission", PROSE = "dev-prose", STEWARD = "dev-steward";
// What dev-permission's pane shows while its dialog is open, and what it says once the dialog has taken Yes.
const DIALOG_OPEN = "Do you want to proceed?";
const TESTS_PASS = "The fixture tests pass.";
// What each form's pane shows while the form is open.
const OPEN: Readonly<Record<string, string>> = { [MENU]: MENU_OPEN, [PERMISSION]: DIALOG_OPEN };
// What dev-menu's question holds, as its item's screen draws it.
const MENU_ASKS = "Which policy should be used for this";

// How long a card has to stand after its question was asked, in seconds: the pass, hera's 20 s, and the load.
const CARD_S = 120;
// How long step 1 leaves its hidden page before it reads the fake's record: hera's 20 s for a card (DEBOUNCE_S of
// gateway/agent_inbox/notify/policy.py), and half as much again for the notifier's own steps and the post.
const STOOD_WAIT_MS = 30_000;
// How long a pane has to take what hera typed into it, and a row of the History to read what came of it.
const PANE_WAIT_MS = 60_000;
const REASON_WAIT_MS = 60_000;
// How long the page's line has to follow hera's health, a sync at a time.
const HEALTH_WAIT_MS = 60_000;
// The plan's own limits: a withdrawal after a pane's answer, the outage's line, the summary on the fake's return, and a report's notice.
const WITHDRAWN_MS = 90_000;
// How long row 5's card stands before its menu is answered in the pane, as row 9 of phase2d.spec.ts leaves its own:
// hera lists its own sessions every 10 s, and reads a card's session at once only at the first listing that shows
// the session out of its menu after one that showed it there (C1.8's rule 7); a menu answered before any listing
// showed it is read at the rule's own pace, once a minute.
const LISTED_WAIT_MS = 15_000;
const DOWN_MS = 240_000;
const SUMMARY_MS = 120_000;
const NOTICE_MS = 15_000;
// How long hera has to say a refusal's line under its tag, which its notifier posts at its next step, a second on.
const SAID_MS = 3_000;

// hera's answers to a tap (C7.3): taken, and its refusals by their codes.
const TAKEN = { exit: 0, http: 202 };
function refused(http: number, code: string): Record<string, unknown> {
  return { exit: 1, http, code };
}

// A tap's outcome held to `expected`, the members of it that a row names. A failure says the outcome whole, with what the tool printed.
function holds(tapped: Tapped, expected: Record<string, unknown>, what: string): void {
  expect(tapped, what + ", which gave " + JSON.stringify(tapped)).toMatchObject(expected);
}

// The reasons that the History reads (C1.5); the last is also what a card withdrawn for a pane's answer says (C11.5).
const FROM_IPHONE = "Answered 1 from the iPhone", FROM_WATCH = "Answered 1 from the Watch";
const IN_THE_PANE = "Answered at the terminal";
// hera's lines on the phone for a tap whose button is void, and for one while answers are paused (C11.5).
const NOT_SENT = "Not sent", NOT_SENT_PAUSED = "Not sent: answers paused on hera";
// The segments of the freshness line (C10.2), and the notices of hera's own (C11.8).
const ANSWERS_PAUSED = "Answers paused on hera";
const NOTIFICATIONS_DOWN = "Notifications down";
const DOWN_SINCE = /Notifications down since \d\d:\d\d/;
const RESTARTED = /^Gateway restarted with \d+ unsent notifications?$/;
// The notice of a call from Home Assistant that hera refused (C11.8's `ha-refused`), by the check that a refusal
// failed: its first words, and its line whole for the secret and for the user (HA_REFUSED_WORDS of
// gateway/agent_inbox/vocab.py, in the order of the intake's checks, along which the word only moves forward).
const REFUSED_NOTICE = "Notification answer refused:";
const REFUSED_FOR_SECRET = "Notification answer refused: secret", REFUSED_FOR_USER = "Notification answer refused: user";
const LIMIT = /^Home Assistant's limit: \d+ of 500 today/;
// The summary's title and its body on the fake's return (C11.11), and how long an outage's return lasts, in seconds (C7.8).
const SUMMARY_TITLE = "Agent inbox";
const SUMMARY = /\d+ blocking items? from hera/;
const RETURN_S = 180;
// Health's row of a tripped breaker, its note, hera's line for a write while it is tripped (C0.7, the web mode's), and the browser's own line for that answer.
const TRIPPED = "tripped since", NOT_TRIPPED = "not tripped";
const RESET_AT_THE_TERMINAL = "Reset it at hera's terminal: agent-inbox breaker reset";
// What the page says on an item that hera takes no answer to while answers are paused: its own words for the pause, and hera's line of where
// the question is answered (C11.1; the gateway's `at_terminal`), for dev-menu's.
const AT_THE_TERMINAL = "Answers are paused on hera for now. Answer at the terminal: dev-menu on hera";
// The declared question of dev-prose, and the reply that the phone gives it.
const CANARY = "Which host takes the canary?";
const REPLY = "The fixture host takes it.";
// hera's delivery lines (C11.4), each whole.
const DELIVERY_LINES: readonly RegExp[] = [
  /^Saved$/, /^Waiting for your previous message$/, /^Saved; the session is working \u00B7 .+$/, /^Saved; a menu or a draft is open$/, /^Not yet picked up: check the bridge$/,
  /^Sending$/, /^Sent \S+$/, /^Sent \S+ \u00B7 outcome may be unconfirmed$/, /^Sent; no reply matched yet$/, /^Sent; no reply matched yet \u00B7 outcome may be unconfirmed$/,
  /^Queued; the session is working$/, /^Queued; the session is working \u00B7 outcome may be unconfirmed$/, /^Held: nothing sent$/, /^Not sent: the session is working$/,
  /^Not sent: a menu or a draft is open in the session$/, /^Held: input may have landed; check the session$/, /^Held: no reply yet; check the session$/,
  /^Session stopped .+; your message was not sent$/, /^Session stopped .+; sent; no reply$/,
  /^Sent; the session's turn ended in an error$/, /^Sent; the session's turn ended in an error \(HTTP \d{3}\)$/,
];

// What the hooks keep for the tests: gateway.toml as the setup wrote it, the fake, and the phone.
let original: string | null = null;
let ha: FakeHa | null = null;
let phone: { deviceId: string; name: string; close(): Promise<void> } | null = null;
// What a row keeps for a later one: row 1's card and its item, row 5's, and the newest card that carried an answer's button.
let row1: { tag: string; item: string } | null = null;
let row5: { tag: string; item: string } | null = null;
let newest: string | null = null;

// What a hook or an earlier row left, which must be there.
function kept<T>(value: T | null, what: string): T {
  if (value === null) throw new Error(what + " is not there: the hook or the row that leaves it did not run");
  return value;
}

// hera holds what the fleet holds open, before the hook stops the gateway: each of dev-menu's and dev-permission's
// forms that stands open in its pane is a question's row on `page`, a paired page, and a row is drawn of an item in
// hera's store alone. The notifier settles what the store holds as it turns on (`turn_on` of
// gateway/agent_inbox/notify/policy.py) and posts nothing for it, which is what step 1 holds; a question that hera
// first stores after that is an arrival, and gets its one card 20 s later, as it should. In a run that begins with
// this file the hook stopped the gateway some 3.5 s after the setup had started it and the fleet, inside hera's
// first tick of 5 s (TICK_S of gateway/agent_inbox/engine.py): one run in ten, dev-menu's question was in the store
// by then and dev-permission's dialog, asked 0.7 s before the gateway's first reading, was not; the new gateway
// stored it 46 ms after the notifier had turned on, and step 1 found its card on the phone (the run of 2026-12-04,
// read from its store and its log). The fault was the hook's order, and no race of the gateway's.
async function heraHoldsWhatStands(page: Page): Promise<void> {
  await openStream(page);
  for (const title of [MENU, PERMISSION]) {
    if (!paneText(title).includes(OPEN[title] ?? "")) continue;
    await expect(question(page, title), "the question of " + title + ", whose form stands open in its pane, as hera holds it before the gateway is stopped").toBeVisible({ timeout: ROW_WAIT_MS });
  }
}

test.beforeAll(async ({}, info) => {
  if (!runsHere(info.project.name)) return;
  test.setTimeout(TURN_ON_MS);
  original = tomlNow();
  ha = await startFakeHa();
  phone = await phoneProfile(heraHoldsWhatStands);
  await restartGateway(withHa(ha.lines, phone.name));
});

test.afterAll(async ({}, info) => {
  if (!runsHere(info.project.name)) return;
  test.setTimeout(TURN_OFF_MS);
  const setup = original;
  try {
    inbox(["enable"]);
  } finally {
    try {
      resetBreaker();
    } finally {
      try {
        await ha?.stop();
      } finally {
        try {
          if (setup !== null) await restartGateway(() => setup);
        } finally {
          await phone?.close();
        }
      }
    }
  }
  // The run's gateway.toml is left with no `ha_` line, and as the setup wrote it.
  expect(withoutHa(tomlNow()), "gateway.toml holds no ha_ line").toBe(tomlNow());
  expect(tomlNow(), "gateway.toml is the setup's").toBe(setup);
});

// The notifications that stand on the fake's phone, for a failure's message.
function phoneNow(): string {
  return JSON.stringify(standing().map((card) => ({ tag: card.tag, title: card.title, body: card.body, buttons: card.buttons.map((button) => button.button) })));
}

// The page shown again, and awaited until it has synced and is live.
async function shown(page: Page): Promise<void> {
  await setVisibility(page, "visible");
  await live(page);
}

// A fresh question on `title`, with the page hidden: where the session's form stands open it is answered in its
// pane first, option 1, and a pass made; then the form is opened anew, which the pane must show.
async function ask(page: Page, title: "dev-menu" | "dev-permission"): Promise<void> {
  const open = OPEN[title] ?? "";
  await setVisibility(page, "hidden");
  if (paneText(title).includes(open)) {
    paneKeys(title, ["1", "Enter"]);
    await expect.poll(() => paneText(title), { message: "the pane of " + title + " has left its form", timeout: PANE_WAIT_MS }).not.toContain(open);
    scan();
  }
  openForm(title);
  await expect.poll(() => paneText(title), { message: "the pane of " + title + " shows its fresh form", timeout: PANE_WAIT_MS }).toContain(open);
}

// A card for `title`: a fresh question (`ask`), and then the card that hera posts for it, which is one that did
// not stand before, names the session in its title and carries the button of option 1, which both forms offer and
// every row taps. `untilCard` alone would not do here: the line that hera leaves under an earlier question's tag,
// as `Not sent`, keeps that question's title, so the first notification whose title holds the session's name may
// be such a line. What stands is thrown after CARD_S.
//
// hera gives a question no card of its own while an outage concerns it, and for 180 s after that outage ended: it
// joins the one summary (C7.8). The scanner's silence is such an outage, and a fleet started again as new, as
// zzz-handover-rows.spec.ts leaves one two files before this, has just ended one. So where the fake took a summary
// and no card for the fresh question, the return is waited out, once, and the question asked again: `again` says
// whether that may still be done.
async function freshCard(page: Page, title: "dev-menu" | "dev-permission", again: boolean = true): Promise<Card> {
  const stood = standing().map((card) => card.tag), record = haCalls().length;
  await ask(page, title);
  const until = Date.now() + CARD_S * 1000;
  for (;;) {
    const found = standing().find((card) => card.title.includes(title) && !stood.includes(card.tag) && card.buttons.some((button) => button.button === "1"));
    if (found !== undefined) {
      newest = found.tag;
      return found;
    }
    const joined = haCalls().slice(record).map((entry) => member(entry, "call")).some((call) => member(call, "op") === "notify" && member(call, "title") === SUMMARY_TITLE);
    if (joined && again) {
      await page.waitForTimeout(RETURN_S * 1000);
      return freshCard(page, title, false);
    }
    if (Date.now() >= until)
      throw new Error("no card for a fresh question of " + title + " stood within " + String(CARD_S) + " s" + (joined ? ", and it joined the summary" : "") + "; there stand: " + phoneNow());
    await page.waitForTimeout(1_000);
  }
}

// The title of the item `id` as the page holds it, the asker's (src/core/stream/row.ts), read from the page's store
// (support/page.ts, dump); null while the page holds no such item.
async function titleKept(page: Page, id: string): Promise<string | null> {
  const kept: unknown = JSON.parse(await dump(page));
  let found: string | null = null;
  const walk = (value: unknown): void => {
    if (found !== null || value === null || typeof value !== "object") return;
    const title = Array.isArray(value) || member(value, "id") !== id ? null : member(member(value, "asker"), "title");
    if (typeof title === "string") found = title;
    else for (const inner of Object.values(value)) walk(inner);
  };
  walk(kept);
  return found;
}

// The History's newest row, which must be `title`'s and read `reason`: its item's id.
async function newestOfTheHistory(page: Page, title: string, reason: string): Promise<string> {
  await openHistory(page);
  const newestRow = page.getByTestId("history-row").first();
  await expect(newestRow.getByTestId("history-reason"), "the History's newest reason").toHaveText(reason, { timeout: REASON_WAIT_MS });
  await expect(newestRow.getByTestId("history-row-title")).toHaveText(title);
  return (await newestRow.getAttribute("data-item")) ?? "";
}

// The page's line as it reads after a sync asked for now.
async function syncedLine(page: Page): Promise<string> {
  await syncNow(page);
  return (await page.getByTestId("freshness").textContent()) ?? "";
}

// The page's line, synced until it holds `text`, or until it holds it no more.
async function lineComesToHold(page: Page, text: string | RegExp, timeout: number = HEALTH_WAIT_MS): Promise<void> {
  const polled = expect.poll(() => syncedLine(page), { message: "the freshness line, synced, holds " + String(text), timeout, intervals: [2_000, 5_000, 10_000] });
  if (typeof text === "string") await polled.toContain(text);
  else await polled.toMatch(text);
}
async function lineComesToLose(page: Page, text: string, timeout: number = HEALTH_WAIT_MS): Promise<void> {
  await expect.poll(() => syncedLine(page), { message: "the freshness line, synced, holds no " + text, timeout, intervals: [2_000, 5_000, 10_000] }).not.toContain(text);
}

// The line of each notice that the stream of `page` draws, which is its ask.
function noticeLines(page: Page): Promise<string[]> {
  return page.locator('[data-testid="row"][data-item][data-kind="notice"]').getByTestId("row-line").allTextContents();
}

// The lines of the notices of a refused call from Home Assistant that the stream of `page` draws. An episode of
// refusals has one notice, whose line names the furthest check that a refusal of it failed.
async function refusedNotices(page: Page): Promise<string[]> {
  return (await noticeLines(page)).filter((line) => line.startsWith(REFUSED_NOTICE));
}

// The calls that the fake took under `tag` from its record's `from`th entry on, each as its `op` and its body.
function callsUnder(tag: string, from: number): { op: string; body: string }[] {
  return haCalls().slice(from).map((entry) => member(entry, "call")).filter((call) => member(call, "tag") === tag)
    .map((call) => ({ op: String(member(call, "op")), body: String(member(call, "body") ?? "") }));
}

// How many syncs of the context were answered so far, and the events of type `item` that the syncs from the `from`th on brought.
function syncs(seen: Watched): number {
  return seen.responses("GET", "/v1/sync").length;
}
function itemEvents(seen: Watched, from: number): unknown[] {
  return seen.responses("GET", "/v1/sync").slice(from).flatMap((answer) => {
    const events: unknown = member(answer.json, "events");
    return (Array.isArray(events) ? events : []).filter((event: unknown) => member(event, "type") === "item");
  });
}

// Health's row of the breaker.
function breakerRow(page: Page): Locator {
  return page.locator('[data-testid="health-row"][data-row="breaker"]');
}

test("step1TheNotifierIsOnForThePhoneAndPostsNothingForWhatStood", async ({ page, profile }) => {
  expect(haCalls(), "the fake's record as the notifier turned on").toEqual([]);
  const seen = watch(profile.context);
  await openStream(page);
  await openSettings(page);
  // The path's state and its device as hera serves them: `ok`, and the phone by the name of its pairing.
  await expect.poll(() => seen.responses("GET", "/v1/sync").filter((answer) => answer.status === 200).length, { message: "the page's sync was answered", timeout: ACT_WAIT_MS })
    .toBeGreaterThan(0);
  const notifier = member(member(seen.responses("GET", "/v1/sync").filter((answer) => answer.status === 200).at(-1)?.json, "health"), "notifier");
  expect(member(notifier, "state"), "health.notifier.state, as served").toBe("ok");
  expect(member(notifier, "device"), "health.notifier.device, as served").toBe(kept(phone, "the phone").name);
  await expect(page.getByTestId("ha-state")).toHaveText("ok");
  await expect(page.getByTestId("ha-device")).toHaveText(kept(phone, "the phone").name);
  await expect(page.getByTestId("ha-path").locator("button, a, input, select, textarea")).toHaveCount(0);
  expect(haCalls(), "the fake's record after a look at Settings").toEqual([]);

  // Nothing is posted for what stood in the stream when the notifier turned on. A card falls due 20 s after its
  // question was noted, and a blocking one waits besides while a device is in front (DEBOUNCE_S and `present` of
  // gateway/agent_inbox/notify/policy.py): a look at the record within seconds of the turning on, with this page
  // in front, would find it empty whatever hera had noted. So a blocking question is seen to stand, the fleet's
  // own, open since before the notifier was on; the page is hidden, which tells hera at once that no device is in
  // front; and the record is read once the 20 s and more have passed: no call, and nothing standing on the phone.
  await toTheStream(page);
  const stood = question(page, MENU).or(question(page, PERMISSION)).first();
  await expect(stood, "a question of the fleet's that stood open when the notifier turned on").toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(stood).toHaveAttribute("data-run", "blocking");
  await setVisibility(page, "hidden");
  await page.waitForTimeout(STOOD_WAIT_MS);
  expect(haCalls(), "the fake's record " + String(STOOD_WAIT_MS / 1_000) + " s after the page was hidden").toEqual([]);
  expect(standing(), "what stands on the fake's phone then").toEqual([]);
});

test("row1ACardsLinkIsAPageOfThisOriginAndItsAnswerReadsFromTheIPhone", async ({ page }) => {
  test.setTimeout(CARD_TEST_MS);
  await openStream(page);
  const card = await freshCard(page, MENU);
  // The card's Open is a page of this origin, the item's by its tag (C7.1).
  holds(tap(card.tag, "open"), { exit: 0, http: null, out: readEnv().origin + "/item/" + card.tag }, "the card's Open");
  expect(paneText(MENU)).toContain(MENU_OPEN);
  holds(tap(card.tag, "1"), TAKEN, "the tap of option 1");
  await expect.poll(() => paneText(MENU), { message: "dev-menu's pane took option 1", timeout: PANE_WAIT_MS }).toContain(STRICT_TAKEN);
  await shown(page);
  row1 = { tag: card.tag, item: await newestOfTheHistory(page, MENU, FROM_IPHONE) };
});

test("theCardsLinkOpensItsItemAndLaterItsSettledBar", async ({ page, profile }) => {
  test.setTimeout(CARD_TEST_MS);
  await openStream(page);
  const card = await freshCard(page, MENU);
  const link = tap(card.tag, "open").out;
  const path = new URL(link).pathname;
  expect(path).toBe("/item/" + card.tag);
  // The link, opened in the browser: the question's own screen.
  await shown(page);
  await paced(page);
  await page.goto(path);
  await expect(page.getByTestId("item")).toBeVisible({ timeout: ACT_WAIT_MS });
  await expect(page.getByTestId("panel-question")).toContainText(MENU_ASKS);
  // Answered on the phone, the same address reads the settled bar, in a page that was not there when it was answered.
  holds(tap(card.tag, "2"), TAKEN, "the tap of option 2");
  const later = await profile.context.newPage();
  try {
    await paced(later);
    await later.goto(path);
    await expect(later.getByTestId("item")).toHaveAttribute("data-bar", "resolved", { timeout: REASON_WAIT_MS });
  } finally {
    await later.close();
  }
});

test("row2ARiskyAnswerWaitsForTheUnlock", async ({ page }) => {
  test.setTimeout(CARD_TEST_MS);
  await openStream(page);
  const card = await freshCard(page, PERMISSION);
  // Without the unlock the button is not run: nothing is posted, and the dialog stands.
  const locked = tap(card.tag, "1");
  holds(locked, { exit: 1, http: null }, "the tap of a risky answer on a locked phone");
  expect(locked.err).toContain("needs unlock");
  expect(paneText(PERMISSION)).toContain(DIALOG_OPEN);
  holds(tap(card.tag, "1", ["--unlocked"]), TAKEN, "the same tap, unlocked");
  await expect.poll(() => paneText(PERMISSION), { message: "dev-permission's pane ran the command", timeout: PANE_WAIT_MS }).toContain(TESTS_PASS);
  expect(fleetFile("ALWAYS-ALLOW-CHOSEN"), "the dialog's always-allow row was never chosen").toBe(false);
});

test("rows3And4LaterPostsNothingAndTheWatchAnswers", async ({ page }) => {
  test.setTimeout(CARD_TEST_MS);
  await openStream(page);
  // The dialog's card: dev-menu's, a routine question with a recommended option, carries its answers and Open and no Later (C7.2).
  const card = await freshCard(page, PERMISSION);
  expect(card.buttons.map((button) => button.button), "the buttons of the dialog's card").toContain("later");
  // Later is dropped on the phone: the tool posts nothing (its status 0), the question stays in the stream, and the dialog stands.
  const record = haCalls().length;
  holds(tap(card.tag, "later"), { exit: 0, http: 0 }, "Later");
  expect(haCalls().slice(record).map((entry) => [member(member(entry, "tap"), "button"), member(entry, "status"), member(entry, "response")]), "what the fake recorded of Later")
    .toEqual([["later", 0, null]]);
  await shown(page);
  await expect(question(page, PERMISSION)).toBeVisible({ timeout: ROW_WAIT_MS });
  expect(paneText(PERMISSION), "the pane's dialog is untouched").toContain(DIALOG_OPEN);
  // Later took the card off the phone, so the Watch taps the button of the body that carried it, which asks for the unlock.
  holds(tap(card.tag, "1", ["--watch", "--stale", "--unlocked"]), TAKEN, "the tap of option 1 on the Watch");
  await expect.poll(() => paneText(PERMISSION), { message: "dev-permission's pane ran the command", timeout: PANE_WAIT_MS }).toContain(TESTS_PASS);
  expect(fleetFile("ALWAYS-ALLOW-CHOSEN"), "the dialog's always-allow row was never chosen").toBe(false);
  await newestOfTheHistory(page, PERMISSION, FROM_WATCH);
});

test("row5APaneAnswerWithdrawsTheCardAndTheRow", async ({ page }) => {
  test.setTimeout(CARD_TEST_MS);
  await openStream(page);
  const card = await freshCard(page, MENU);
  await shown(page);
  const asked = question(page, MENU);
  await expect(asked).toBeVisible({ timeout: ROW_WAIT_MS });
  const item = (await asked.getAttribute("data-item")) ?? "";
  const record = haCalls().length;
  // The menu is answered in its pane once hera has listed the session at it, and the fleet's loop is held still
  // from the keys until the card is withdrawn, as in row 9 of phase2d.spec.ts (web/README.md, "Row 9 holds the
  // fleet's loop still"): a question answered in its pane leaves by whichever of hera's rules sees the pane first,
  // and a pass of the scanner that found no question there before hera's own read of the session would close the
  // card `Question gone`, which is no line of this row's. The integration pass of J82 met that in each of two
  // whole runs of this file, the keys having come within seconds of the card.
  await page.waitForTimeout(LISTED_WAIT_MS);
  pauseLoop();
  try {
    paneKeys(MENU, ["1", "Enter"]);
    // The card's replacement, which says how the question ended, and after it the clear.
    await expect.poll(() => {
      const calls = callsUnder(card.tag, record);
      const line = calls.findIndex((call) => call.op === "notify" && call.body.includes(IN_THE_PANE));
      return line !== -1 && calls.slice(line + 1).some((call) => call.op === "clear") ? "withdrawn" : calls;
    }, { message: "the fake took `" + IN_THE_PANE + "` under the card's tag, and a clear after it", timeout: WITHDRAWN_MS }).toBe("withdrawn");
  } finally {
    resumeLoop();
  }
  await expect(rowOf(page, item), "the row of the question that the pane answered").toHaveCount(0, { timeout: ROW_WAIT_MS });
  row5 = { tag: card.tag, item };
});

test("rows6And7AVoidedAndAUsedNonceAreRefused", async ({ page, profile }) => {
  test.setTimeout(CARD_TEST_MS);
  const voided = kept(row5, "row 5's card"), used = kept(row1, "row 1's card");
  const seen = watch(profile.context);
  await openStream(page);
  // The page is hidden for each tap, so that whatever the tap changed comes with the sync at its return, where
  // `watch` reads it. hera says a voided button's refusal under its tag, `Not sent`, and the item's `notified`
  // counts that line (C7.5), which is all the page is told of it: the item is out of the stream still, under the
  // reason it had. For a button that was used hera says nothing, and the page is told nothing of its item.
  for (const [card, code, reason] of [[voided, "nonce_invalid", IN_THE_PANE], [used, "nonce_used", FROM_IPHONE]] as const) {
    await setVisibility(page, "hidden");
    const before = syncs(seen), record = haCalls().length;
    holds(tap(card.tag, "1", ["--stale"]), refused(409, code), "the late tap that hera refuses as " + code);
    await page.waitForTimeout(SAID_MS);
    await expect.poll(() => callsUnder(card.tag, record), { message: "what the fake took under the tag after the tap refused as " + code, timeout: HEALTH_WAIT_MS })
      .toEqual(code === "nonce_invalid" ? [{ op: "notify", body: NOT_SENT }] : []);
    await shown(page);
    await expect.poll(() => syncs(seen), "the page's sync at its return").toBeGreaterThan(before);
    const told = itemEvents(seen, before).map((event) => member(event, "data")).filter((item) => member(item, "id") === card.item);
    expect(told.map((item) => [member(item, "stream"), member(member(item, "reason"), "text")]).filter(([stream, text]) => stream !== null || text !== reason),
      "what the page was told of the item after the tap refused as " + code + ", where it reads otherwise than `" + reason + "`").toEqual([]);
    if (code === "nonce_used") expect(told, "what the page was told of the item whose button was used").toEqual([]);
  }
});

// Row 8 was the steward's card: the steward asked, hera posted a card for its question, and the card's button for
// the letter A answered it from the phone. Since John's word of 2026-12-03 ("Just omit all conductor and steward
// messages altogether"; J125, J131; the gateway's `level_of`, notify/policy.py) nothing a conductor or a steward asks
// or says notifies: it is no row of the Inbox and takes no card. So the row holds that now. The steward asks again,
// and the page holds its question; then dev-menu asks, with the page hidden, and its card stands: by then hera's
// notifier has made its pass over both, and no card stands for the steward's question, nor was one posted. The
// question is his to answer still where the steward's own screen shows it, in the Fleet (zz-steward.spec.ts).
test("row8AStewardsQuestionTakesNoCard", async ({ page }) => {
  test.setTimeout(CARD_TEST_MS);
  // A question of the steward's that stands open is closed first: the fleet asks again only while none is open.
  dropSteward();
  const posted = haCalls().length;
  const id = askSteward();
  try {
    const asked = "stq:" + STEWARD + ":" + id;
    await openStream(page);
    // The page holds the question, and its title, the asker's as the page was served it, is read from the page's store: the Inbox lists no row of it.
    await expect.poll(() => titleKept(page, asked), { message: "the question the steward asked again, in the page's store", timeout: ROW_WAIT_MS }).not.toBeNull();
    await expect(rowOf(page, asked), "no row of the steward's question").toHaveCount(0);
    const title = (await titleKept(page, asked)) ?? "";
    expect(title, "the title of the steward's question, as the page was served it").not.toBe("");
    // A question of a session's own, asked after it, has its card: the notifier has passed over the steward's by then.
    const card = await freshCard(page, MENU);
    expect(standing().filter((one) => one.title.includes(title)).map((one) => one.title), "the cards that stand for the steward's question").toEqual([]);
    expect(haCalls().slice(posted).map((entry) => member(entry, "call")).filter((call) => member(call, "op") === "notify" && String(member(call, "title")).includes(title)),
      "the notifications hera posted for the steward's question").toEqual([]);
    // The session's own card is tapped, so that its question stands open for no row after this.
    holds(tap(card.tag, "1"), TAKEN, "the tap of dev-menu's card");
    await expect.poll(() => paneText(MENU), { message: "dev-menu's pane took option 1", timeout: PANE_WAIT_MS }).toContain(STRICT_TAKEN);
    // And the steward's own screen shows the question with its options, as before.
    await shown(page);
    await openFleet(page);
    await conductorRow(page, STEWARD).getByTestId("row-open").click();
    const detail = page.getByTestId("steward-detail");
    await expect(detail).toHaveAttribute("data-steward", STEWARD);
    await expect(detail.locator('[data-testid="detail-panel"][data-item="' + asked + '"]')).toHaveAttribute("data-bar", "options", { timeout: ACT_WAIT_MS });
    await toTheStream(page);
  } finally {
    dropSteward();
  }
});

test("row9WhileAnswersArePausedBothSaySo", async ({ page }) => {
  test.setTimeout(CARD_TEST_MS);
  await openStream(page);
  const card = await freshCard(page, MENU);
  const record = haCalls().length;
  expect(inbox(["disable"]).status, "agent-inbox disable").toBe(0);
  let enabled = -1;
  try {
    // The phone is told so, by hera's own line under the card's tag, and the page by its line.
    holds(tap(card.tag, "1"), refused(503, "writes_disabled"), "a tap while answers are paused");
    await expect.poll(() => callsUnder(card.tag, record), { message: "the fake took hera's line under the card's tag", timeout: HEALTH_WAIT_MS })
      .toEqual([{ op: "notify", body: NOT_SENT_PAUSED }]);
    await shown(page);
    await lineComesToHold(page, ANSWERS_PAUSED);
  } finally {
    enabled = inbox(["enable"]).status;
  }
  expect(enabled, "agent-inbox enable").toBe(0);
  await lineComesToLose(page, ANSWERS_PAUSED);
  expect(paneText(MENU), "the pane's menu is untouched").toContain(MENU_OPEN);
  // The paused tap spent its button (C7.3: the nonce is consumed before the pause is met), so the same button is
  // refused as used; a card of a fresh question is taken again.
  holds(tap(card.tag, "1", ["--stale"]), refused(409, "nonce_used"), "the paused tap's button, tapped again");
  const again = await freshCard(page, MENU);
  holds(tap(again.tag, "1"), TAKEN, "a tap once answers are enabled");
  await expect.poll(() => paneText(MENU), { message: "dev-menu's pane took option 1", timeout: PANE_WAIT_MS }).toContain(STRICT_TAKEN);
});

test("row14WrongCallsAreRefusedThreeWrongSecretsTripTheBreakerAndTheTerminalClearsIt", async ({ page }) => {
  test.setTimeout(CARD_TEST_MS);
  await openStream(page);
  const card = await freshCard(page, MENU);
  try {
    // A wrong secret first: hera refuses the tap, and raises its notice of a refused call, which names the secret.
    // The stream is the screen in front throughout, shown again from here on: no card is waited for after this.
    holds(tap(card.tag, "1", ["--secret", "x"]), refused(401, "ha_secret"), "the first tap under a wrong secret");
    await shown(page);
    // The question the card is for, a row of the Inbox still: one wrong secret trips nothing.
    await expect(question(page, MENU)).toBeVisible({ timeout: ROW_WAIT_MS });
    const asked = (await question(page, MENU).getAttribute("data-item")) ?? "";
    await expect.poll(() => refusedNotices(page), { message: "the stream's one notice of a refused call, after a wrong secret", timeout: NOTICE_MS }).toEqual([REFUSED_FOR_SECRET]);
    // That refusal took the card off the fake's phone, as a tap does, so each later one taps the body that carried
    // the button. Another user's tap passed the secret's check and failed a later one: the same notice names the user.
    holds(tap(card.tag, "1", ["--user", "y", "--stale"]), refused(403, "ha_user"), "another user's tap");
    await syncNow(page);
    await expect.poll(() => refusedNotices(page), { message: "the stream's one notice of a refused call, after another user's tap", timeout: NOTICE_MS }).toEqual([REFUSED_FOR_USER]);
    holds(tap(card.tag, "1", ["--no-user", "--stale"]), refused(403, "ha_user"), "a tap that no user's device fired");
    holds(tap(card.tag, "1", ["--action", "nonsense"]), refused(400, "ha_action"), "a forged action");
    for (const nth of ["second", "third"])
      holds(tap(card.tag, "1", ["--secret", "x", "--stale"]), refused(401, "ha_secret"), "the " + nth + " tap under a wrong secret");
    // The word moves only forward: after two more wrong secrets the notice names the user still, and there is one
    // of it. It is read once, a hand's time after the sync that would have brought another word, which the page
    // has drawn by then.
    await syncNow(page);
    await page.waitForTimeout(HAND_MS);
    expect(await refusedNotices(page), "the stream's one notice of a refused call, after two more wrong secrets").toEqual([REFUSED_FOR_USER]);

    // Health says that the breaker is tripped and where it is reset, and offers no control for it.
    await openHealth(page);
    const breaker = breakerRow(page);
    await expect(breaker.getByTestId("health-value")).toContainText(TRIPPED, { timeout: HEALTH_WAIT_MS });
    await expect(breaker.getByTestId("health-note")).toHaveText(RESET_AT_THE_TERMINAL);
    await expect(page.locator('[data-testid="health-section"][data-section="writes"]').locator("button, a, input, select, textarea")).toHaveCount(0);

    // While the breaker is tripped hera takes no answer, and says of each question that it is answered at its terminal: so the Inbox lists no
    // row of it, and its page, opened by its link, says where to answer it and offers no option (J99, John's word of 2026-12-01: he is never
    // shown a question he cannot answer; J123). Until then the page offered the option, and an answer was refused with hera's line of the
    // breaker, a 503: this step pressed it, and passed only where the press came before hera's next pass had shaped the item anew.
    scan();
    await toTheStream(page);
    await expect(question(page, MENU), "a row of dev-menu's question while the breaker is tripped").toHaveCount(0, { timeout: ROW_WAIT_MS });
    await openByLink(page, asked, "needsPane");
    await expect(page.getByTestId("item").getByTestId("option"), "the options the item's page offers").toHaveCount(0);
    await expect(page.getByTestId("bar-reason")).toHaveText(AT_THE_TERMINAL);
    expect(paneText(MENU), "the pane's menu is untouched").toContain(MENU_OPEN);

    // The terminal's reset clears it.
    expect(inbox(["breaker", "reset"]).status, "agent-inbox breaker reset").toBe(0);
    await openHealth(page);
    await syncNow(page);
    await expect(breakerRow(page).getByTestId("health-value")).toHaveText(NOT_TRIPPED, { timeout: HEALTH_WAIT_MS });
    await expect(breakerRow(page).getByTestId("health-note")).toHaveCount(0);
    // And the question is his to answer again: a row of the Inbox, with its options, once hera's next pass has shaped it so.
    scan();
    await toTheStream(page);
    await expect(question(page, MENU), "dev-menu's question once the breaker is reset").toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(question(page, MENU)).toHaveAttribute("data-item", asked);
  } finally {
    resetBreaker();
  }
});

test("g2dRow6ADeclaredChatsCardTakesAReply", async ({ page }) => {
  test.setTimeout(CARD_TEST_MS);
  await openStream(page);
  await setVisibility(page, "hidden");
  // The session queues what it is sent, so that the reply keeps hera's line under it for as long as the test reads.
  queueOn(PROSE);
  try {
    declare(PROSE, ["--ask", CANARY, "--blocking"]);
    scan();
    const card = await untilCard(PROSE, CARD_S);
    expect(card.buttons.map((button) => button.button), "the buttons of a declared chat's card").toEqual(expect.arrayContaining(["reply", "done"]));
    // A card's Reply asks for the unlock (C7.2).
    holds(tap(card.tag, "reply", ["--text", REPLY, "--unlocked"]), TAKEN, "the reply from the card");
    await shown(page);
    await openChat(page, PROSE);
    const mine = page.locator('[data-testid="message"][data-from="john"]').filter({ has: page.getByTestId("message-text").and(page.getByText(REPLY, { exact: true })) }).last();
    await expect(mine, "John's message from the card, in the chat").toBeVisible({ timeout: ACT_WAIT_MS });
    await expect(mine.getByTestId("delivery-line")).toBeVisible({ timeout: REASON_WAIT_MS });
    const under = (await mine.getByTestId("delivery-line").textContent()) ?? "";
    expect(DELIVERY_LINES.some((line) => line.test(under)), "`" + under + "` is one of hera's delivery lines").toBe(true);
  } finally {
    queueOff(PROSE);
  }
});

test("rows10And11AnOutageSaysSoAndARestartCountsWhatWasUnsent", async ({ page }) => {
  test.setTimeout(OUTAGE_TEST_MS);
  await openStream(page);
  const stopped = kept(ha, "the fake Home Assistant");
  await stopped.stop();
  await ask(page, MENU);
  await ask(page, PERMISSION);

  // Home Assistant unreachable through hera's 20 s and 120 s of unaccepted posts: the line says since when.
  await lineComesToHold(page, DOWN_SINCE, DOWN_MS);

  // A restart during the outage: the page stands at the build's list meanwhile, with none of the client's code, and
  // its next sync brings the notice that counts what was unsent.
  await paced(page);
  await page.goto("/build.json");
  await restartGateway();
  await openStream(page);
  await expect.poll(() => noticeLines(page), { message: "the stream's notices hold the restart's", timeout: HEALTH_WAIT_MS })
    .toEqual(expect.arrayContaining([expect.stringMatching(RESTARTED)]));

  // The fake back on the port that the gateway read at its start: the questions asked meanwhile arrive as one summary, and the line clears.
  const record = haCalls().length;
  ha = await startFakeHa(stopped.port);
  await expect.poll(() => haCalls().slice(record).map((entry) => String(member(member(entry, "call"), "body") ?? "")),
    { message: "the fake took a summary of the blocking questions asked during the outage", timeout: SUMMARY_MS }).toEqual(expect.arrayContaining([expect.stringMatching(SUMMARY)]));
  await lineComesToLose(page, NOTIFICATIONS_DOWN);
});

test("row13AReportShowsAsANoticeAndInTheLine", async ({ page }) => {
  test.setTimeout(CARD_TEST_MS);
  await openStream(page);
  expect(report("rate_limited", "Rate limit exceeded sending notification to x"), "the report of the relay's limit").toEqual({ exit: 0, http: 200 });
  await syncNow(page);
  await expect.poll(() => noticeLines(page), { message: "the stream's notices hold the limit's", timeout: NOTICE_MS })
    .toEqual(expect.arrayContaining([expect.stringMatching(LIMIT)]));
  expect(report("notify_failed"), "the report of a failed notify").toEqual({ exit: 0, http: 200 });
  await lineComesToHold(page, NOTIFICATIONS_DOWN);
});

test("row16RevokingThePhoneEndsThePath", async ({ page }) => {
  test.setTimeout(CARD_TEST_MS);
  await openStream(page);
  revoke(kept(phone, "the phone").deviceId);
  holds(tap(kept(newest, "the newest card"), "1", ["--stale"]), refused(403, "ha_device"), "a tap once the phone is revoked");
  await syncNow(page);
  await openSettings(page);
  await expect.poll(async () => {
    await syncNow(page);
    return (await page.getByTestId("ha-state").textContent()) ?? "";
  }, { message: "Settings' path, synced, reads off", timeout: HEALTH_WAIT_MS, intervals: [2_000, 5_000] }).toBe("off");
  await expect(page.getByTestId("ha-device")).toHaveCount(0);
});
