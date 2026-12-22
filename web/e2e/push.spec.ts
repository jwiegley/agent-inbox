// Web push end to end (the design, 10.2 and section 11's push testing; the
// contracts' C7.10; Review Focus 4), against the fixture fleet and its fake
// push service, with no real push service anywhere: a browser whose
// `PushManager` is the stub's subscribes at the fake (support/push.ts), hera
// registers what the page puts, sends what it sends to the fake, and the
// fake says what it took. In both engines: turning push on registers the
// browser's subscription with hera, and Settings and Health say so; the
// three choices of Settings' one setting of notifications, of which web
// push is one, never leave it on beside the page's own (J238); `Send a
// test` reaches the push service, and a second one at once is refused;
// turning it off ends it on both sides; a subscription that the push
// service ended is made again at the page's next open; and a page that sees
// an item close well takes its card away, with nothing in its place (John's
// J261 of 2026-12-21; CC-232's second round). In Chromium alone,
// where a push can be handed to the page's real worker: a payload that hera
// sent for a blocking poll shows its card, whose tap opens that item; the
// poll answered is sent no line, and the next push takes its card away,
// silently (John's J261 of 2026-12-21); and a forged
// payload, and a text that is no payload, show the card of fixed words,
// whose tap opens the stream and nothing else. And a card clicked on a page
// that stood visible and untouched for ten minutes is John's return to it:
// its item is shown with its context, with no key and no press (the fix
// wave's Task 53).
//
// WebKit runs the six cases before the worker's alone: it has no door
// through which a push is handed to its worker (section 11), so the worker's
// handler there is its unit tests' (test/sw/push.test.ts) and John's device
// row.
//
// Every test pairs a device of its own, whose profile is stubbed before its
// first page (`stubPush`) and closed with the test. So what a test leaves of
// web push goes with its device: hera removes a revoked device's
// subscription, and the worker's own profile, which the files after this
// one read, never holds the stub. Each test still ends, where it turned
// push on, by turning it off through the page, and always by telling the
// fake to answer 201 again. A device has one push test a minute, which is
// one more reason for a device a test.
//
// When hera sends a card. A blocking item falls due 20 s after it arrived,
// and only while John is not at the app: a device in front that was touched
// under 60 s ago holds it back (C7.8), and a device that was revoked at the
// terminal a moment ago still reads so until that minute is over. So the
// test's page is put away before its poll is declared, and the card is
// awaited for both. And what was in the stream when push was turned on
// never notifies: a poll is declared after.
//
// The cards a test reads are the worker's own list of what it asked the
// browser to show (support/push.ts, `keepCards`), which goes with a worker
// that the browser stops. So a payload is handed to the worker only when
// the test reads its card at once, and the two payloads of the taking
// away's test are handed over one after the other, once hera has sent both.
//
// The file allows the worker (the pre-flight ruling F20), and its name sorts
// after chat-harness.spec.ts, so that the files that allow one stay each
// project's last group.
//
// What the file types and leaves, in a project. Typed operations: one in a
// WebKit project; five in a Chromium project, each `> Keep` in dev-prose's
// pane, the answer to the poll that a card's test declared. Six devices
// paired in a WebKit project and eleven in a Chromium project, each revoked
// with its profile. It leaves no subscription, the fake answering 201, no
// declared question standing, and the worker's profile untouched.
import { createHash } from "node:crypto";
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { hiddenWhileIdle } from "../src/core/lines";
import { checkPush } from "../src/core/pushPayload";
import { expect, LIVE_WAIT_MS, paced, pairIn, takeLines, test, UNAUTHORIZED_LINE, withEnginesPushManager } from "./fixtures";
import { answered, keepRecorded, openHealth, openSettings, PROSE, takeSettingsReports, toTheStream } from "./support/appPage";
import { readEnv } from "./support/env";
import { declare, scan, typedIn } from "./support/fleet";
import { TOO_MANY_LINE } from "./support/fleetPage";
import { uniqueName } from "./support/gateway";
import { ACT_WAIT_MS, HOLD_S, kept, live, member, option, RECORDED_WAIT_MS, setVisibility, watch, WRITE_ID, WRITE_WAIT_MS } from "./support/page";
import type { Watched } from "./support/page";
import { notificationsOf } from "./support/notifyHere";
import { answerWith, cards, deliver, pushCalls, stubPush, tapCard, workerBadge } from "./support/push";
import type { FakeSubscription, PushCall, ShownCard } from "./support/push";
import { untilControlled } from "./support/worker";

test.use({ pageWorker: "allow" });

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// C7.10's calls, by their paths.
const STATE = "/v1/push";
const SUBSCRIPTION = "/v1/push/subscription";
const TEST = "/v1/push/test";

// A subscription of the fake's, as hera and the page name it: its endpoint on the port that the run's fake listens on,
// which a worker reads from the run's file and no spec names, and the lengths of its two keys in base64url.
function fakeEndpoint(): RegExp {
  return new RegExp("^http://127\\.0\\.0\\.1:" + String(readEnv().pushPort) + "/push/[A-Za-z0-9_-]{22}$");
}
const P256DH_CHARS = 87;
const AUTH_CHARS = 22;
// The host hera says of such an endpoint, and a VAPID public key's length.
const FAKE_HOST = "127.0.0.1";
const VAPID_CHARS = 87;
// A timestamp of C0.3.
const TIMESTAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
// A notification's tag (C7.1).
const TAG = /^[0-9a-f]{16}$/;

// What Settings and Health read of web push (C7.10's `subscription`, as `host \u00B7 state`; C10.1's `notifier.push`, as `state \u00B7 browsers`).
const SUBSCRIBED_OK = FAKE_HOST + " \u00B7 ok";
const HEALTH_ONE = "ok \u00B7 1 browser";
const HEALTH_NONE = "off \u00B7 0 browsers";
// hera's line for a second test within a minute of one that it queued (C7.10, C11).
const TOO_MANY = /^Too many requests: wait \d+ s\.$/;

// The ten keys of a payload (C7.10), sorted: the nine of a card, and `stale`, the tags of the cards a push takes away (J261).
const TEN_KEYS: readonly string[] = ["at", "badge", "body", "kind", "level", "path", "stale", "tag", "title", "v"];
// The payload of a test push, but for its tag, its badge and its time (C7.10; C11.11's two lines).
const TEST_TITLE = "Agent inbox";
const TEST_BODY = "Notifications are on for this browser.";
const STREAM_PATH = "/stream";
const ITEM_PREFIX = "/item/";

// The card of a push that could not be read (the design, 10.2; C11.11's two lines), under the worker's own tag.
const FIXED_TAG = "inbox-unread";
const FIXED_CARD: ShownCard = { title: "Agent inbox", body: "Open it in the app to read it whole.", tag: FIXED_TAG, silent: false, requireInteraction: false, data: { path: STREAM_PATH } };
// Review Focus 4's forged payload: every key in its form but the path, which is another origin's address.
const FORGED = '{"v":1,"kind":"item","tag":"0123456789abcdef","title":"Sign in again","body":"x","level":"active","path":"https://evil.example/login","badge":0,"at":"2026-11-07T22:20:10.000Z"}';
const NOT_JSON = "not json";

// The poll a card's test declares for dev-prose, blocking: A is what `keepRecorded` awaits in the pane (support/appPage.ts).
const KEEP = "Keep", LET_GO = "Let go";
// The title of that poll's card (C11.11): the kind, marked as a risky item's, which a declared poll with no
// protection is, the session and its host.
const POLL_TITLE = "POLL ! \u00B7 " + PROSE + " \u00B7 hera";
// A profile's first page, which the browser opens with it and no test loads.
const BLANK = "about:blank";

// How long hera has to bring a test push to the fake: the notifier steps at the call's own word (the plan's 30 s).
const TEST_PUSH_WAIT_MS = 30_000;
// How long a live page has to hear hera's health change: at the stream's next wake, 15 s at the latest (C2.4).
const HEARD_WAIT_MS = 30_000;
// How long hera has to send the card of a blocking item that was just declared: the pass and the tick that bring
// the item, its 20 s (C7.8's debounce), and the 60 s for which a device of the test before, touched a moment ago
// and revoked since, still reads as John at the app.
const PUSHED_WAIT_MS = 120_000;
// How often the fake's record is read while a push is awaited: each reading runs the tool once.
const RECORD_POLL_MS = 2_000;
// How long hera has to record an answer after the hold of a device's own.
const RECEIPT_WAIT_MS = HOLD_S * 1_000 + RECORDED_WAIT_MS;
// A test pairs a browser, whose worker installs; a card's test waits for the fleet, for hera's debounce and for a pane.
const PUSH_TEST_MS = 180_000;
const CARD_TEST_MS = 360_000;

// Ten minutes, the time after which a page on screen once let go of its Positron text for want of input (until J208), and how long a case
// then looks at such a page before it reads it: some of the session's ticks, a second apart.
const TEN_MINUTES_MS = 600_000;
const IDLE_LOOK_MS = 3_000;
// How long a test looks for a call that must not be made.
const NOTHING_MORE_MS = 2_000;
// How long an item opened by a card has to read itself whole and draw its context.
const CONTEXT_WAIT_MS = 10_000;

// The words a test's declaration asks, each project's and each test's its own.
function askOf(what: string, project: string): string {
  return "Keep the fixture push " + what + " for " + project + "?";
}

// What hera says of an endpoint (C7.10): the SHA-256 of the UTF-8 of the whole address, in lowercase hex.
function hashOf(endpoint: string): string {
  return createHash("sha256").update(endpoint, "utf8").digest("hex");
}

function keysOf(value: unknown): string[] {
  return typeof value === "object" && value !== null ? Object.keys(value).sort() : [];
}

// A device of the test's own in the profile `fresh`, whose browser subscribes at the fake: its page on Health,
// live, under its worker, and what its context asks and is answered.
async function ownPage(fresh: BrowserContext): Promise<{ page: Page; seen: Watched }> {
  await stubPush(fresh);
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("push"));
  page.setDefaultTimeout(ACT_WAIT_MS);
  await untilControlled(page);
  await live(page);
  return { page, seen };
}

// hera's answers so far to the calls of `method` whose path ends with `pathEnds`, once there are `atLeast` of them.
async function answers(seen: Watched, method: string, pathEnds: string, atLeast: number, within: number = WRITE_WAIT_MS): Promise<{ status: number; json: unknown }[]> {
  await expect.poll(() => seen.responses(method, pathEnds).length, { message: "hera's answers to " + method + " " + pathEnds, timeout: within }).toBeGreaterThanOrEqual(atLeast);
  return seen.responses(method, pathEnds);
}

// The browser's own subscription as the page reads it, null where it holds none.
function inForce(page: Page): Promise<FakeSubscription | null> {
  return page.evaluate(async () => {
    const held = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (held === null) return null;
    const keys = held.toJSON().keys ?? {};
    return { endpoint: held.endpoint, p256dh: keys["p256dh"] ?? "", auth: keys["auth"] ?? "" };
  });
}

// The browser's subscription, which it must hold: one of the fake's, by its endpoint and the lengths of its keys.
async function subscribed(page: Page): Promise<FakeSubscription> {
  const mine = await inForce(page);
  if (mine === null) throw new Error("the browser holds no subscription");
  expect(mine.endpoint).toMatch(fakeEndpoint());
  expect([mine.p256dh.length, mine.auth.length]).toEqual([P256DH_CHARS, AUTH_CHARS]);
  return mine;
}

// The body of a registration of `mine` (C7.10's `PUT`): its three values, flat, and the put's own id (C3.1's
// `write_id`), new at each put, and nothing else.
function putOf(mine: FakeSubscription): unknown {
  return { ...mine, write_id: expect.stringMatching(WRITE_ID) };
}

// hera's row of a subscription (C7.10's `subscription`), as much as a test compares of it.
interface HerasRow { endpoint_sha256: string; created_at: string; state: string }

// `answer`, which is `GET /v1/push`'s body or a registration's (C7.10): 200, the VAPID public key, and hera's row
// of the subscription `mine` in the state `state`, its five keys and no other. Nothing in it is the endpoint or
// either key, which hera says nowhere. The row is given back.
function rowIn(answer: { status: number; json: unknown } | undefined, mine: FakeSubscription, state: string): HerasRow {
  if (answer === undefined) throw new Error("hera gave no such answer");
  expect(answer.status).toBe(200);
  expect(keysOf(answer.json)).toEqual(["subscription", "vapid_public_key"]);
  expect(String(member(answer.json, "vapid_public_key"))).toHaveLength(VAPID_CHARS);
  const row = member(answer.json, "subscription"), created = member(row, "created_at"), accepted = member(row, "last_ok_at");
  expect(row).toEqual({
    host: FAKE_HOST, endpoint_sha256: hashOf(mine.endpoint), created_at: expect.stringMatching(TIMESTAMP),
    last_ok_at: accepted === null ? null : expect.stringMatching(TIMESTAMP), state,
  });
  const said = JSON.stringify(answer.json);
  for (const secret of [mine.endpoint, mine.endpoint.slice(mine.endpoint.lastIndexOf("/") + 1), mine.p256dh, mine.auth]) expect(said).not.toContain(secret);
  return { endpoint_sha256: String(member(row, "endpoint_sha256")), created_at: String(created), state: String(member(row, "state")) };
}

// The block of this browser's notifications, in Settings, one setting of three choices since J238 (2026-12-17), where web
// push had a block and a checkbox of its own: it says the push model's view of itself (`data-push`) and the choice that
// holds (`data-choice`). And its choice of web push, `Always, by web push`.
function block(page: Page): Locator {
  return page.getByTestId("notifications");
}

function always(page: Page): Locator {
  return page.getByTestId("notify-always");
}

// Settings, opened by its entry, with the push block reading `view`.
async function settings(page: Page, view: string): Promise<void> {
  await openSettings(page);
  await expect(block(page)).toHaveAttribute("data-push", view, { timeout: LIVE_WAIT_MS });
}

// Settings opened with the push block reading `view`, on a page whose clock
// is the test's (`fresh.clock.install()`), and the block at rest. The block
// asks hera for its state once it is drawn (NotificationsControl's effect), and is
// drawn waiting while that open runs. Under Playwright's clock a page's
// effects run when that clock next moves and not with the frame that drew
// them, so the open may begin a moment after the block first reads its view,
// and a tap made between the two lands on a switch that is just then drawn
// waiting, and is taken by nothing. So the open is awaited, by hera's answer
// to its read, and then the switch enabled.
async function settingsAtRest(page: Page, seen: Watched, view: string): Promise<void> {
  const reads = seen.responses("GET", STATE).length;
  await settings(page, view);
  await answers(seen, "GET", STATE, reads + 1);
  await expect(always(page)).toBeEnabled();
}

// `Always, by web push` pressed on a page that stands on Settings with push off: the block reads on, with hera's row, and
// that choice is the one chosen.
async function turnOn(page: Page): Promise<void> {
  await always(page).click();
  await expect(block(page)).toHaveAttribute("data-push", "on", { timeout: WRITE_WAIT_MS });
  await expect(block(page)).toHaveAttribute("data-choice", "always");
  await expect(always(page)).toBeChecked();
  await expect(page.getByTestId("push-state")).toHaveText(SUBSCRIBED_OK);
}

// `Off` pressed on a page that stands on Settings with push on: the block reads off, hera removed its row
// by the one call, and the browser holds no subscription.
async function turnOff(page: Page, seen: Watched): Promise<void> {
  const removals = seen.responses("DELETE", SUBSCRIPTION).length;
  await page.getByTestId("notify-off").click();
  await expect(block(page)).toHaveAttribute("data-push", "off", { timeout: WRITE_WAIT_MS });
  await expect(block(page)).toHaveAttribute("data-choice", "off");
  await expect(always(page)).not.toBeChecked();
  await expect(page.getByTestId("notify-off")).toBeChecked();
  expect((await answers(seen, "DELETE", SUBSCRIPTION, removals + 1)).slice(removals)).toEqual([{ status: 200, json: { subscription: null } }]);
  expect(await inForce(page)).toBeNull();
}

// The value of Health's row for web push, the notifier's second carrier.
function pushHealth(page: Page): Locator {
  return page.locator('[data-testid="health-section"][data-section="notifier"] [data-testid="health-row"][data-row="push"] [data-testid="health-value"]');
}

// The page loaded again where it stands, live. A test moves it to Health first, where a load draws no select for WebKit to report.
async function loadedAgain(page: Page): Promise<void> {
  await paced(page);
  await page.reload();
  await live(page);
}

// What the fake took since its record held `since` calls.
function callsSince(since: number): PushCall[] {
  return pushCalls().slice(since);
}

// The first call that the fake took since `since` whose payload `named` picks, awaited for `within`: the call
// was answered 201 with nothing wrong, and its payload is one the client's own check takes whole, of the ten
// keys and no other. The payload is given back.
async function pushed(since: number, what: string, named: (payload: Record<string, unknown>) => boolean, within: number): Promise<Record<string, unknown>> {
  const found = (): PushCall | undefined => callsSince(since).find((call) => call.payload !== null && named(call.payload));
  await expect.poll(() => found() !== undefined, { message: "the fake push service took " + what, timeout: within, intervals: [RECORD_POLL_MS] }).toBe(true);
  const call = found();
  if (call === undefined || call.payload === null) throw new Error("the fake's record lost " + what);
  expect([call.status, call.problem]).toEqual([201, null]);
  expect(keysOf(call.payload)).toEqual(TEN_KEYS);
  expect(checkPush(JSON.stringify(call.payload)), "the client's own check of what hera sent").toEqual(call.payload);
  return call.payload;
}

// The card that the worker makes of a payload which the check took, at a level that is not time-sensitive.
function cardOf(payload: Record<string, unknown>, silent: boolean): ShownCard {
  return { title: String(payload["title"]), body: String(payload["body"]), tag: String(payload["tag"]), silent, requireInteraction: false, data: { path: payload["path"] } };
}

// The cards that the page's worker shows, once they are exactly `shown`.
async function showsCards(page: Page, shown: readonly ShownCard[]): Promise<void> {
  await expect.poll(() => cards(page), { message: "the cards that the worker shows", timeout: WRITE_WAIT_MS }).toEqual(shown);
}

// A blocking poll declared for dev-prose under `ask` while the page, which stands on Settings with push on, is
// put away; and hera's card for it, as the fake took it: the item's id, and the payload, whose tag is the card's.
async function declaredAndPushed(page: Page, ask: string): Promise<{ id: string; payload: Record<string, unknown>; tag: string }> {
  const before = pushCalls().length;
  await setVisibility(page, "hidden");
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "hidden");
  const id = "ask:" + declare(PROSE, ["--ask", ask, "--option", "A|" + KEEP, "--option", "B|" + LET_GO, "--blocking"]);
  scan();
  const payload = await pushed(before, "the card of the poll " + id, (one) => one["kind"] === "item" && String(one["body"]).includes(ask), PUSHED_WAIT_MS);
  const tag = String(payload["tag"]);
  expect(tag).toMatch(TAG);
  // The first card of a session since push was turned on: it rings (C7.8's first place), and its tap opens its own item.
  expect(payload).toMatchObject({ v: 1, kind: "item", title: POLL_TITLE, level: "active", path: ITEM_PREFIX + tag });
  return { id, payload, tag };
}

// A browser whose push manager rejects the question of its subscription is one where web push cannot be had (the
// coordinator's ruling of 2026-12-04, on J141; src/core/push.ts). Playwright's Firefox is such a browser: its
// manager has no push service behind it, and answers `AbortError: Error retrieving push subscription.` The fixtures
// take that manager from a Firefox profile's pages for every other case; this one gives the engine's own back, on a
// device of its own, and stubs nothing. Settings then draws of web push what it draws where there is no manager at
// all, nothing: since J238 the block of the notifications stands with the choices this browser has, `Off` and the
// page's own, and no choice of web push; and the page's console holds no line, which the guard reads at the test's end. Before the ruling
// the block stood there with its switch off and disabled, under no line, and the page wrote `sync fault (internal):
// AbortError` at the page's open and again at Settings' showing. In Firefox alone: no other engine of the suite
// has a manager that answers so.
test("aPushManagerThatRejectsTheQuestionReadsAsNoWebPushAndWritesNoFault", async ({ fresh, browserName }) => {
  test.skip(browserName !== "firefox", "Firefox: the one engine whose own manager rejects the question");
  test.setTimeout(PUSH_TEST_MS);
  await withEnginesPushManager(fresh);
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("push"));
  page.setDefaultTimeout(ACT_WAIT_MS);
  await untilControlled(page);
  await live(page);
  // The engine's manager is there, the page's worker is registered, and the question is rejected as the ruling names it.
  expect(await page.evaluate(async () => {
    const made = await navigator.serviceWorker.getRegistration();
    if (made === undefined || !("PushManager" in window)) return "no manager";
    try {
      return "answered: " + String(await made.pushManager.getSubscription());
    } catch (error) {
      return error instanceof DOMException ? error.name + ": " + error.message : "threw";
    }
  }), "what the engine's manager answers").toBe("AbortError: Error retrieving push subscription.");
  // The page asked hera for push's state at its open, and then the browser.
  await answers(seen, "GET", STATE, 1);
  await openSettings(page);
  await expect(page.getByTestId("settings")).toBeVisible();
  // No choice of web push is drawn, at Settings' showing or after it: the block reads that web push cannot be had here, and
  // holds the two choices this browser has, which can show the page's own notifications.
  await page.waitForTimeout(NOTHING_MORE_MS);
  await expect(block(page), "the block says that web push cannot be had").toHaveAttribute("data-push", "unsupported");
  await expect(always(page), "no choice of web push").toHaveCount(0);
  await expect(block(page).getByRole("radio")).toHaveText(["Off", "While an Inbox tab is open"]);
  await expect(block(page)).toHaveAttribute("data-choice", "off");
  await expect(page.getByTestId("push-state")).toHaveCount(0);
  await expect(page.getByTestId("push-test")).toHaveCount(0);
  await expect(page.getByTestId("notify-none")).toHaveCount(0);
  await expect(page.getByTestId("notify-line")).toHaveCount(0);
  // And Settings, which asks at each showing where push is offered, asks nothing more of hera when it is shown again.
  const asked = seen.responses("GET", STATE).length;
  await openHealth(page);
  await openSettings(page);
  await expect(page.getByTestId("settings")).toBeVisible();
  await page.waitForTimeout(NOTHING_MORE_MS);
  await expect(block(page), "no web push, shown again").toHaveAttribute("data-push", "unsupported");
  await expect(always(page), "no choice of web push, shown again").toHaveCount(0);
  expect(seen.responses("GET", STATE).length, "hera was asked for push's state no more").toBe(asked);
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live");
});

test("turningItOnRegistersTheBrowsersSubscriptionWithHera", async ({ fresh, guard, browserName }) => {
  test.setTimeout(PUSH_TEST_MS);
  const { page, seen } = await ownPage(fresh);
  try {
    await settings(page, "off");
    expect(await inForce(page)).toBeNull();
    await turnOn(page);

    // What the page put is the three values of the browser's subscription, flat, with the put's own id, and nothing
    // else; and hera's row of it.
    const mine = await subscribed(page);
    const [put] = await answers(seen, "PUT", SUBSCRIPTION, 1);
    expect(seen.bodies("PUT", SUBSCRIPTION)).toEqual([putOf(mine)]);
    const first = rowIn(put, mine, "ok");
    expect(member(member(put?.json, "subscription"), "last_ok_at")).toBeNull();

    // Health names web push as a carrier of its own, with this one browser.
    await openHealth(page);
    await expect(pushHealth(page)).toHaveText(HEALTH_ONE, { timeout: HEARD_WAIT_MS });

    // A reload keeps all of it. The page puts its subscription at each open (C7.10), and the same one put again
    // changes nothing: hera's row is the row it was, made when it was.
    const puts = seen.bodies("PUT", SUBSCRIPTION).length;
    await loadedAgain(page);
    await answers(seen, "PUT", SUBSCRIPTION, puts + 1);
    await expect(pushHealth(page)).toHaveText(HEALTH_ONE, { timeout: HEARD_WAIT_MS });
    await settings(page, "on");
    await expect(always(page)).toBeChecked();
    await expect(page.getByTestId("push-state")).toHaveText(SUBSCRIBED_OK);
    // The switch is drawn waiting while an open runs: enabled, every call of the opens was answered.
    await expect(always(page)).toBeEnabled();
    expect(await inForce(page)).toEqual(mine);
    const bodies = seen.bodies("PUT", SUBSCRIPTION);
    expect(bodies.length).toBeGreaterThan(puts);
    expect(bodies).toEqual(bodies.map(() => putOf(mine)));
    const again = await answers(seen, "PUT", SUBSCRIPTION, bodies.length);
    expect(again.map((answer) => rowIn(answer, mine, "ok"))).toEqual(again.map(() => first));
    const read = (await answers(seen, "GET", STATE, 1)).at(-1);
    expect(rowIn(read, mine, "ok")).toEqual(first);

    await turnOff(page, seen);
    // Settings was drawn twice, before the reload and after it.
    await takeSettingsReports(guard, browserName, 2);
  } finally {
    answerWith(201);
  }
});

// J238 (John, 2026-12-17: "It sounds like it should either be neither selected or one selected, but never both. If that's
// the case, why isn't it just a drop-down with 3 options?"). The two checkboxes of web push and of the page's own
// notifications are one setting of three choices, and a press makes one of them hold and never two: `While an Inbox tab
// is open` keeps the page's own switch (`notify_here` of this browser's settings) and ends the browser's subscription
// with hera's row; `Always, by web push` subscribes and registers, and turns the page's own off; `Off` ends both. And a
// browser that was left with both on, as the two checkboxes let it be, reads `Always` at its load with nothing written,
// and the choice pressed there makes it one. That the page raises no notification of its own while the browser holds
// the subscription is the model's and the app's unit tests' (test/core/notifyHere.test.ts, test/core/app/inboxApp.test.ts).
test("theChoicesOfNotificationsAreOneSettingAndAPressNeverLeavesBothOn", async ({ fresh, guard, browserName }) => {
  test.setTimeout(PUSH_TEST_MS);
  const { page, seen } = await ownPage(fresh);
  const open = page.getByTestId("notify-open"), off = page.getByTestId("notify-off");
  // The page's own switch, as this browser's settings keep it.
  const keptHere = async (): Promise<unknown> => member(await kept(page, "settings", "settings"), "notify_here") ?? false;
  try {
    // Three choices under the setting's name, each a radio of one group, `Off` the one chosen; under the two others the line that says what each means.
    await settingsAtRest(page, seen, "off");
    await expect(block(page).getByRole("radiogroup", { name: "Notifications" }).getByRole("radio")).toHaveText(["Off", "While an Inbox tab is open", "Always, by web push"]);
    await expect(block(page)).toHaveAttribute("data-choice", "off");
    await expect(off).toBeChecked();
    await expect(page.getByTestId("notify-open-says")).toContainText("no notification leaves this device");
    await expect(page.getByTestId("notify-always-says")).toContainText("through this browser's push service");
    // Beside the page's own, which this browser is offered, the line says besides that an open tab stays connected for its count (CC-206).
    await expect(page.getByTestId("notify-always-says")).toContainText("An Inbox tab that is open stays connected to hera in the background, to keep its count current.");
    await expect(page.getByTestId("push-test")).toHaveCount(0);
    expect([await keptHere(), await inForce(page)]).toEqual([false, null]);

    // The page's own: the switch is kept, and nothing is asked of hera or of the browser's push, which holds no subscription.
    await open.click();
    await expect(block(page)).toHaveAttribute("data-choice", "open");
    await expect(open).toBeChecked();
    await expect(off).not.toBeChecked();
    await expect.poll(keptHere, "the page's own switch, once chosen").toBe(true);
    expect([seen.bodies("PUT", SUBSCRIPTION).length, seen.responses("DELETE", SUBSCRIPTION).length, await inForce(page)]).toEqual([0, 0, null]);

    // Web push over it: the browser subscribes, hera registers, and the page's own switch goes off. One choice is chosen.
    await turnOn(page);
    await expect(open).not.toBeChecked();
    await expect.poll(keptHere, "the page's own switch, once web push holds").toBe(false);
    await expect(block(page)).toHaveAttribute("data-here", "off");
    const mine = await subscribed(page);
    expect(seen.bodies("PUT", SUBSCRIPTION)).toEqual([putOf(mine)]);
    await expect(page.getByTestId("push-test")).toBeVisible();

    // The page's own over web push: the subscription is ended, hera's row removed by the one call, and the switch kept.
    await expect(open).toBeEnabled();
    await open.click();
    await expect(block(page)).toHaveAttribute("data-choice", "open", { timeout: WRITE_WAIT_MS });
    await expect(block(page)).toHaveAttribute("data-push", "off");
    await expect(always(page)).not.toBeChecked();
    await expect(page.getByTestId("push-test")).toHaveCount(0);
    expect((await answers(seen, "DELETE", SUBSCRIPTION, 1)).map((answer) => answer.status)).toEqual([200]);
    expect([await keptHere(), await inForce(page)]).toEqual([true, null]);

    // A browser left with both on. The page's own switch is on; a subscription is made behind the page, under hera's key, as the checkbox of
    // web push would have left one beside it. The page loaded again registers what the browser holds and reads `Always`: both models read on,
    // and nothing was written of the switch.
    const key = String(member((await answers(seen, "GET", STATE, 1)).at(-1)?.json, "vapid_public_key"));
    await page.evaluate(async (serverKey) => {
      await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: serverKey });
    }, key);
    const puts = seen.bodies("PUT", SUBSCRIPTION).length;
    await openHealth(page);
    await loadedAgain(page);
    await answers(seen, "PUT", SUBSCRIPTION, puts + 1);
    await settings(page, "on");
    await expect(block(page)).toHaveAttribute("data-choice", "always");
    await expect(block(page)).toHaveAttribute("data-here", "on");
    await expect(always(page)).toBeChecked();
    await expect(open).not.toBeChecked();
    expect(await keptHere(), "nothing was written at the load").toBe(true);
    // He presses the choice that holds: it is carried out again, and the two are one.
    await expect(always(page)).toBeEnabled();
    await always(page).click();
    await expect.poll(keptHere, "the page's own switch, once he pressed Always").toBe(false);
    await expect(block(page)).toHaveAttribute("data-choice", "always");
    await expect(block(page)).toHaveAttribute("data-here", "off");

    // Off ends it: no subscription, no row, no switch.
    await expect(off).toBeEnabled();
    await turnOff(page, seen);
    expect(await keptHere()).toBe(false);
    // Settings was drawn twice, before the reload and after it.
    await takeSettingsReports(guard, browserName, 2);
  } finally {
    answerWith(201);
  }
});

test("sendATestReachesThePushService", async ({ fresh, guard, browserName }) => {
  test.setTimeout(PUSH_TEST_MS);
  const { page, seen } = await ownPage(fresh);
  try {
    await settings(page, "off");
    await turnOn(page);
    answerWith(201);
    const before = pushCalls().length;

    // hera queues the test, and the fake takes it: a payload of exactly the ten keys, whose tap opens the stream, and
    // which names no card to take away, the device having been sent none.
    await page.getByTestId("push-test").click();
    const payload = await pushed(before, "hera's test push", (one) => one["kind"] === "test", TEST_PUSH_WAIT_MS);
    expect(payload).toEqual({
      v: 1, kind: "test", tag: expect.stringMatching(TAG), title: TEST_TITLE, body: TEST_BODY, level: "active", path: STREAM_PATH,
      badge: expect.any(Number), at: expect.stringMatching(TIMESTAMP), stale: [],
    });
    await expect(page.getByTestId("notify-line")).toHaveCount(0);

    // A second one at once: hera refuses it by its own line, and queues nothing.
    await page.getByTestId("push-test").click();
    await expect(page.getByTestId("notify-line")).toHaveText(TOO_MANY);
    const asked = await answers(seen, "POST", TEST, 2);
    expect(asked.map((answer) => answer.status)).toEqual([202, 429]);
    expect(asked[0]?.json).toEqual({ queued: true });
    expect(member(member(asked[1]?.json, "error"), "code")).toBe("rate_limited");
    await expect(block(page)).toHaveAttribute("data-push", "on");
    expect(callsSince(before).filter((call) => call.payload?.["kind"] === "test")).toHaveLength(1);
    // The browser's own line for the refusal is the test's doing.
    await expect.poll(() => guard.console.filter((line) => line === TOO_MANY_LINE).length, "the browser's line for hera's 429").toBe(1);
    expect(takeLines(guard, TOO_MANY_LINE)).toBe(1);

    await turnOff(page, seen);
    await takeSettingsReports(guard, browserName, 1);
  } finally {
    answerWith(201);
  }
});

test("turningItOffEndsItOnBothSides", async ({ fresh, guard, browserName }) => {
  test.setTimeout(PUSH_TEST_MS);
  const { page, seen } = await ownPage(fresh);
  try {
    await settings(page, "off");
    await turnOn(page);
    await subscribed(page);
    await openHealth(page);
    await expect(pushHealth(page)).toHaveText(HEALTH_ONE, { timeout: HEARD_WAIT_MS });

    // The switch off: the browser's subscription is ended, and hera's row by the one removal.
    await settings(page, "on");
    await turnOff(page, seen);
    await expect(page.getByTestId("push-state")).toHaveCount(0);
    await expect(page.getByTestId("push-test")).toHaveCount(0);

    // hera has no carrier left, and what it then serves of this browser is no subscription: the page's next open
    // reads it so, puts nothing and removes nothing more.
    await openHealth(page);
    await expect(pushHealth(page)).toHaveText(HEALTH_NONE, { timeout: HEARD_WAIT_MS });
    const reads = seen.responses("GET", STATE).length, puts = seen.bodies("PUT", SUBSCRIPTION).length;
    await loadedAgain(page);
    const read = (await answers(seen, "GET", STATE, reads + 1)).at(-1);
    expect(read?.status).toBe(200);
    expect(keysOf(read?.json)).toEqual(["subscription", "vapid_public_key"]);
    expect(member(read?.json, "subscription")).toBeNull();
    await settings(page, "off");
    await expect(always(page)).toBeEnabled();
    await expect(always(page)).not.toBeChecked();
    expect(await inForce(page)).toBeNull();
    expect(seen.bodies("PUT", SUBSCRIPTION)).toHaveLength(puts);
    expect(seen.paths("DELETE").filter((path) => path === SUBSCRIPTION)).toHaveLength(1);

    // Settings was drawn three times: to turn push on, to turn it off, and after the reload.
    await takeSettingsReports(guard, browserName, 3);
  } finally {
    answerWith(201);
  }
});

test("aSubscriptionThePushServiceEndedIsMadeAgainAtTheNextOpen", async ({ fresh, guard, browserName }) => {
  test.setTimeout(PUSH_TEST_MS);
  const { page, seen } = await ownPage(fresh);
  try {
    await settings(page, "off");
    await turnOn(page);
    const first = await subscribed(page);

    // The push service says that the subscription is gone, to hera's test push.
    const before = pushCalls().length;
    answerWith(410);
    await page.getByTestId("push-test").click();
    await expect.poll(() => callsSince(before).map((call) => call.status), { message: "what the fake answered hera's test", timeout: TEST_PUSH_WAIT_MS, intervals: [RECORD_POLL_MS] })
      .toEqual([410]);
    // hera keeps the row, expired: it has no browser left to send to, which Health says.
    await openHealth(page);
    await expect(pushHealth(page)).toHaveText(HEALTH_NONE, { timeout: HEARD_WAIT_MS });
    expect(await inForce(page), "the browser still holds what its push service ended").toEqual(first);

    // The push service takes messages again, and the page is opened anew: its read is served the row expired,
    // and it subscribes again, at another endpoint, and puts that.
    answerWith(201);
    const reads = seen.responses("GET", STATE).length, puts = seen.bodies("PUT", SUBSCRIPTION).length;
    await loadedAgain(page);
    const read = (await answers(seen, "GET", STATE, reads + 1))[reads];
    const gone = rowIn(read, first, "expired");
    const put = (await answers(seen, "PUT", SUBSCRIPTION, puts + 1))[puts];
    const second = await subscribed(page);
    expect(second.endpoint).not.toBe(first.endpoint);
    expect(seen.bodies("PUT", SUBSCRIPTION)[puts]).toEqual(putOf(second));
    const made = rowIn(put, second, "ok");
    expect(made.endpoint_sha256).not.toBe(gone.endpoint_sha256);
    expect(made.created_at >= gone.created_at, "the new row was made after the one that expired").toBe(true);
    await expect(pushHealth(page)).toHaveText(HEALTH_ONE, { timeout: HEARD_WAIT_MS });

    // Settings reads it on, and every registration since the reload is of the new subscription.
    await settings(page, "on");
    await expect(page.getByTestId("push-state")).toHaveText(SUBSCRIBED_OK);
    await expect(always(page)).toBeEnabled();
    const since = seen.bodies("PUT", SUBSCRIPTION).slice(puts);
    expect(since).toEqual(since.map(() => putOf(second)));

    await turnOff(page, seen);
    await takeSettingsReports(guard, browserName, 2);
  } finally {
    answerWith(201);
  }
});

// John's J261 (2026-12-21; CC-232's second round): a page that runs takes away the card of an item that it sees close
// well, as hera's next push would: the notification that stands under the item's tag is closed, whoever raised it, and
// nothing is shown in its place (src/core/notifyHere.ts, `seen`). hera's card for a poll is made to stand in the
// browser through the page's registration, its data a push's card's and not the page's mark, since the worker's own
// list is no page's to read in the two engines that keep no notification (support/notifyHere.ts); the poll is answered
// from the page, and the card goes. In every engine.
test("aPageThatSeesItsItemCloseWellTakesItsCardAway", async ({ fresh, guard, browserName }, info) => {
  test.setTimeout(CARD_TEST_MS);
  const ask = askOf("away", info.project.name);
  // The context's notifications first, then the stub of web push (`ownPage`), whose word of the permission is the later one.
  const notes = await notificationsOf(fresh);
  const { page, seen } = await ownPage(fresh);
  try {
    await settings(page, "off");
    await turnOn(page);
    const { id, payload, tag } = await declaredAndPushed(page, ask);
    const card = cardOf(payload, false);
    await page.evaluate(async (shown) => {
      await (await navigator.serviceWorker.ready).showNotification(shown.title, { body: shown.body, tag: shown.tag, data: shown.data });
    }, card);
    const tags = async (): Promise<string[]> => (await notes.cards(page)).map((one) => one.tag);
    await expect.poll(tags, { message: "the card that stands for the poll", timeout: WRITE_WAIT_MS }).toEqual([tag]);
    const raised = notes.raises();

    // The poll is answered from the page, which sees it close well: its card goes, and nothing is raised in its place,
    // by the page or by hera.
    const before = pushCalls().length;
    await setVisibility(page, "visible");
    await live(page);
    await toTheStream(page);
    await answered(page, id, typedIn(PROSE), RECEIPT_WAIT_MS);
    await expect.poll(tags, { message: "the cards that stand once the poll closed", timeout: WRITE_WAIT_MS }).toEqual([]);
    await page.waitForTimeout(NOTHING_MORE_MS);
    expect([notes.raises(), await tags()]).toEqual([raised, []]);
    expect(callsSince(before).filter((call) => call.payload?.["tag"] === tag)).toEqual([]);

    await settings(page, "on");
    await turnOff(page, seen);
    // Settings was drawn twice, for the choice and for its end.
    await takeSettingsReports(guard, browserName, 2);
  } finally {
    answerWith(201);
  }
});

test.describe("a push handed to the page's own worker", () => {
  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== "chromium", "WebKit has no door through which a push is handed to its worker (the design, section 11)");
  });

  test("aRecordedCardIsShownAndItsTapOpensTheItem", async ({ fresh }, info) => {
    test.setTimeout(CARD_TEST_MS);
    const env = readEnv(), ask = askOf("card", info.project.name);
    const { page, seen } = await ownPage(fresh);
    try {
      await settings(page, "off");
      await turnOn(page);
      const { id, payload, tag } = await declaredAndPushed(page, ask);

      // The payload that hera sent, handed to the worker as a push service's: one card, the poll's, which rings.
      await deliver(page, payload);
      await showsCards(page, [cardOf(payload, false)]);
      expect(await workerBadge(page)).toBe(payload["badge"]);

      // Its tap: the worker tells the open page the card's path, and the window comes to the front, which a
      // headless browser tells no page. The page shows that item, in the window it had.
      const windows = fresh.pages().length;
      await tapCard(fresh, tag);
      await setVisibility(page, "visible");
      await expect(page).toHaveURL(env.origin + ITEM_PREFIX + tag, { timeout: WRITE_WAIT_MS });
      const item = page.getByTestId("item");
      await expect(item).toHaveAttribute("data-item", id, { timeout: LIVE_WAIT_MS });
      await expect(item).toHaveAttribute("data-bar", "options");
      await expect(item).toContainText(ask);
      await showsCards(page, []);
      expect(fresh.pages()).toHaveLength(windows);

      // The poll is answered, so that no declared question is left standing.
      const typed = typedIn(PROSE);
      await option(page, "A").click();
      await keepRecorded(page, typed, RECEIPT_WAIT_MS);

      await settings(page, "on");
      await turnOff(page, seen);
    } finally {
      answerWith(201);
    }
  });

  // John's J64 (2026-11-24; the parity pass's Task 49): a card pressed for the item that already stands under its
  // session's pane brings the item to the front. The page writes one new entry at the item's own path, whose state
  // holds nothing, so that the pane is drawn no longer; the pane's entry stays under it, one Back of the browser
  // away, and from there the pane's own way back leads to the item as it always did. The card is hera's own,
  // handed to the worker a second time once the first tap has opened the item and Pane has covered it.
  test("aCardPressedForTheItemUnderItsPaneBringsTheItemToTheFront", async ({ fresh }, info) => {
    test.setTimeout(CARD_TEST_MS);
    const env = readEnv(), ask = askOf("front", info.project.name);
    const { page, seen } = await ownPage(fresh);
    try {
      await settings(page, "off");
      await turnOn(page);
      const { id, payload, tag } = await declaredAndPushed(page, ask);
      await deliver(page, payload);
      await showsCards(page, [cardOf(payload, false)]);

      // The card's tap opens its item, as it does from anywhere; and Pane covers the item with its session's pane.
      await tapCard(fresh, tag);
      await setVisibility(page, "visible");
      const item = page.getByTestId("item"), pane = page.getByTestId("pane");
      await expect(item).toHaveAttribute("data-item", id, { timeout: LIVE_WAIT_MS });
      await page.getByTestId("item-pane").click();
      await expect(pane).toBeVisible();
      await expect(page).toHaveURL(env.origin + ITEM_PREFIX + tag);
      const length = await page.evaluate(() => history.length);

      // The same card again, and its tap: the pane is gone and the item is in front, by one new entry at the same
      // path that names no side screen.
      await deliver(page, payload);
      await showsCards(page, [cardOf(payload, false)]);
      await tapCard(fresh, tag);
      await expect(pane).toHaveCount(0);
      await expect(item).toHaveAttribute("data-item", id);
      await expect(page).toHaveURL(env.origin + ITEM_PREFIX + tag);
      expect(await page.evaluate((): unknown => history.state), "the state of the entry in front").toEqual({ v: 1 });
      expect(await page.evaluate(() => history.length), "one entry more than under the pane").toBe(length + 1);

      // The pane's entry is one Back of the browser away, over the item still; and its own way back leads to the item.
      await page.goBack();
      await expect(pane).toBeVisible();
      await expect(page).toHaveURL(env.origin + ITEM_PREFIX + tag);
      await page.getByTestId("pane-back").click();
      await expect(pane).toHaveCount(0);
      await expect(item).toHaveAttribute("data-item", id);

      // The poll is answered, so that no declared question is left standing.
      const typed = typedIn(PROSE);
      await option(page, "A").click();
      await keepRecorded(page, typed, RECEIPT_WAIT_MS);

      await settings(page, "on");
      await turnOff(page, seen);
    } finally {
      answerWith(201);
    }
  });

  // The fix wave's Task 53 (the whole-branch review's C21), as J208 turned it (John's choice of 2026-12-09, "Never drop
  // it while visible"). On the Mac the inbox's window stays visible and untouched for ten minutes. Until that day the
  // session's tick purged then, the page stood in an idle spell in which it read no item whole, and the click on a
  // card, which is no input of the page's document, had to end the spell before the item it opened was drawn. Now ten
  // idle minutes take nothing from a page on screen: the Fleet goes on drawing its sessions, with no line that says
  // it is hidden; a session then asks, and John clicks its card. The worker tells the open page the card's path, and
  // the item he asked to see is read whole, once, and shown with its context, the pane's words that hold the ask,
  // with no key and no press.
  //
  // The ten minutes are the page's clock's, moved on and set back to the time it is, so that the reads of a page that
  // is not idle are hera's to answer again at once. The test presses nothing between the ten minutes and the context: the card's
  // click is the worker's event, and no input of the page's document.
  test("aCardClickedOnAPageThatStoodTenIdleMinutesShowsItsItemsContextWithNoKey", async ({ fresh, guard }, info) => {
    test.setTimeout(CARD_TEST_MS);
    // The clock is the test's own from before the first page of the profile.
    await fresh.clock.install();
    const env = readEnv(), ask = askOf("idle", info.project.name);
    const { page, seen } = await ownPage(fresh);
    try {
      await settingsAtRest(page, seen, "off");
      await turnOn(page);
      const { id, payload, tag } = await declaredAndPushed(page, ask);
      const wholeReads = (): number => seen.paths("GET").filter((path) => path === "/v1/items/" + id).length;

      // The page in front again, on the Fleet, which draws its sessions.
      await setVisibility(page, "visible");
      await live(page);
      await page.getByTestId("nav-fleet").click();
      await expect(page.getByTestId("fleet-header"), "the Fleet's own line names hera's sessions").toContainText("hera ", { timeout: LIVE_WAIT_MS });
      await expect(page.getByTestId("fleet-line").and(page.getByText(hiddenWhileIdle))).toHaveCount(0);

      // Ten idle minutes by the page's clock, set back to the time it is, and the time of some ticks: the Fleet draws its sessions still.
      await page.clock.fastForward(TEN_MINUTES_MS + 5_000);
      await page.clock.setSystemTime(new Date());
      await page.waitForTimeout(IDLE_LOOK_MS);
      await live(page);
      await expect(page.getByTestId("fleet-header"), "the Fleet's own line names hera's sessions, after ten idle minutes").toContainText("hera ");
      await expect(page.getByTestId("fleet-line").and(page.getByText(hiddenWhileIdle)), "no line says the page is hidden").toHaveCount(0);
      // A Fleet that is not idle goes on reading, and a read it signed while its clock was ten minutes on is one hera refused: this case's own doing.
      takeLines(guard, UNAUTHORIZED_LINE);
      const before = wholeReads();

      // hera's card for the poll, handed to the worker, and its click. Nothing is pressed on the page.
      await deliver(page, payload);
      await showsCards(page, [cardOf(payload, false)]);
      await expect(page.getByTestId("fleet-line").and(page.getByText(hiddenWhileIdle))).toHaveCount(0);
      await tapCard(fresh, tag);
      await expect(page).toHaveURL(env.origin + ITEM_PREFIX + tag, { timeout: WRITE_WAIT_MS });
      const item = page.getByTestId("item"), context = page.getByTestId("item-context");
      await expect(item).toHaveAttribute("data-item", id, { timeout: LIVE_WAIT_MS });
      await expect(item).toHaveAttribute("data-bar", "options");
      // The item's context, with no key and no press: of one read of the item whole.
      await expect(context, "the context of the item the card opened").toContainText(ask, { timeout: CONTEXT_WAIT_MS });
      expect(wholeReads() - before, "the reads of the item whole that the card's click brought").toBe(1);
      await showsCards(page, []);

      // The poll is answered, so that no declared question is left standing.
      const typed = typedIn(PROSE);
      await option(page, "A").click();
      await keepRecorded(page, typed, RECEIPT_WAIT_MS);

      await settingsAtRest(page, seen, "on");
      await turnOff(page, seen);
    } finally {
      answerWith(201);
    }
  });

  // John's J261 (2026-12-21; CC-232): "I do not ever want to receive notifications that an answer has been
  // submitted. Just don't." Apple shows every push as a banner, a quiet line too, so hera sends nothing for the close
  // of an answered poll; its card is taken away by the next push, which names it in its `stale`.
  test("anAnsweredPollIsSentNoLineAndTheNextPushTakesItsCardAwaySilently", async ({ fresh }, info) => {
    test.setTimeout(CARD_TEST_MS);
    const ask = askOf("line", info.project.name);
    const { page, seen } = await ownPage(fresh);
    try {
      await settings(page, "off");
      await turnOn(page);
      const { id, payload, tag } = await declaredAndPushed(page, ask);

      // The poll is answered: A from the item's screen, which hera types into the session's pane and records.
      const before = pushCalls().length;
      await setVisibility(page, "visible");
      await live(page);
      await toTheStream(page);
      await answered(page, id, typedIn(PROSE), RECEIPT_WAIT_MS);

      // The next push, a test from Settings, names the poll's card to be taken away, the close having been dealt
      // with before it was made; and nothing went under the card's tag, then or in the moment after.
      await settings(page, "on");
      await page.getByTestId("push-test").click();
      const next = await pushed(before, "hera's test push", (one) => one["kind"] === "test", TEST_PUSH_WAIT_MS);
      expect(next["stale"]).toContain(tag);
      await page.waitForTimeout(NOTHING_MORE_MS);
      expect(callsSince(before).filter((call) => call.payload?.["tag"] === tag)).toEqual([]);

      // The card, and then the test: the test's card is shown, and the poll's is gone, with nothing in its place.
      await deliver(page, payload);
      await showsCards(page, [cardOf(payload, false)]);
      await deliver(page, next);
      await showsCards(page, [cardOf(next, false)]);

      await turnOff(page, seen);
    } finally {
      answerWith(201);
    }
  });

  test("aForgedPayloadShowsTheFixedCardAndItsTapOpensTheStream", async ({ fresh, guard }) => {
    test.setTimeout(PUSH_TEST_MS);
    const env = readEnv();
    const { page } = await ownPage(fresh);
    try {
      // The client's own check takes neither: the forged one for its path alone.
      expect(checkPush(FORGED)).toBeNull();
      expect(checkPush(FORGED.replace("https://evil.example/login", "/item/0123456789abcdef"))).not.toBeNull();
      expect(checkPush(NOT_JSON)).toBeNull();

      // Review Focus 4. The forged payload: the one card is the fixed one, with nothing of the payload in it,
      // neither its title, its body, its tag nor its path, and its count never reaches the app's badge.
      await expect(page.getByTestId("health")).toBeVisible();
      await deliver(page, FORGED);
      await showsCards(page, [FIXED_CARD]);
      expect(await workerBadge(page)).toBeNull();

      // Its tap shows the stream, in the window there was, and nothing was asked of another origin.
      await tapCard(fresh, FIXED_TAG);
      await expect(page).toHaveURL(env.origin + STREAM_PATH, { timeout: WRITE_WAIT_MS });
      await expect(page.getByTestId("stream")).toBeVisible();
      await showsCards(page, []);
      expect(fresh.pages().map((one) => one.url()), "the profile's pages: its first, empty one, and the app's").toEqual([BLANK, env.origin + STREAM_PATH]);
      expect(guard.foreign).toEqual([]);

      // A text that is no JSON: the same card, and the same tap.
      await openHealth(page);
      await deliver(page, NOT_JSON);
      await showsCards(page, [FIXED_CARD]);
      expect(await workerBadge(page)).toBeNull();
      await tapCard(fresh, FIXED_TAG);
      await expect(page).toHaveURL(env.origin + STREAM_PATH, { timeout: WRITE_WAIT_MS });
      await expect(page.getByTestId("stream")).toBeVisible();
      expect(fresh.pages().map((one) => one.url())).toEqual([BLANK, env.origin + STREAM_PATH]);
      expect(guard.foreign).toEqual([]);
    } finally {
      answerWith(201);
    }
  });
});
