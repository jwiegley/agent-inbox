// Health and the device's own alarms end to end (the design, 5.5 and section
// 8; C10.1, C10.2, C2.4, S12.9), against the fixture fleet, in both engines:
// the freshness line as the control that opens Health with no load of the
// page; the snapshot drawn as hera served it, with this device at its foot;
// the alarm of a device paired elsewhere, raised while the page is live and
// while it is hidden, kept through a reload until Acknowledge and never
// raised again (Review Focus 5); a double click on Acknowledge with two
// alarms standing, which acknowledges one; a second press, a click of its
// own, on the alarm that moved up under the first, which acknowledges
// nothing (W7's Task 40); Reload's coming, which moves no
// Acknowledge (W7's Task 17); the alarm of an answer that the
// audit records in this device's name and its journal lacks (Review Focus
// 3); the alarm of an audit record that does not link, past which
// nothing is verified; that alarm acknowledged, at which the broken record
// is adopted as the checkpoint, the alarm is listed under
// `Acknowledged in the last 30 days` and the next record that does not link
// is a break of its own (John's J50; W7's Task 47); and the alarm of an
// audit that ends before the
// device's checkpoint, which has no Acknowledge and offers the way to a new
// pairing, at which the browser starts clean (John's J51; W7's Task 46).
//
// The alarms of a pairing are raised on the worker's profile, by a second
// browser paired in the test's own (`secondProfile`), which the test's end
// revokes; the alarm that the second test leaves standing, the one that the
// double click's test leaves and the one that Reload's test leaves, is a new
// device's, which the fixtures acknowledge before the next test's page runs. The stranger's alarm, the
// two of the second press's test, the
// chain's, both times, and the rewound audit's are raised on a device of the
// test's own, so that none stands on the worker's profile for a later test,
// whatever became of this one. A new device's alarm that the fixtures
// acknowledged is listed in Health on the worker's profile from then on,
// under `Acknowledged in the last 30 days`, as the page's own
// acknowledgement would list it: no test here counts those rows on that
// profile.
//
// The test before the last is of the rows that come and go in Health's
// sections with hera's snapshot, which move no button of Health: staged on
// the answer of the page's own sync, as the last test's list is.
//
// The last test is of the sessions whose own questions hera cannot read
// (C10.1 `unread_sessions`, the lead's brief of 2026-12-04): the list is
// staged on the answer of the page's own sync, with the page kept from its
// stream, whose first
// `health` frame would be the fixture gateway's and without the list. So
// what is held here is the page from a snapshot that carries the list to
// what John sees; that a `health` frame of the stream is read by the same
// decoder is the unit cases' (test/core/net/sse.test.ts). The fleet's
// snapshot, which the screen has read while it names such a session, is
// hera's own, read in a document that never showed the Fleet; its second
// answer is kept back, and gives dev-prose a title longer than a line, so
// that the row is measured under the id and again under the title.
//
// What the file types and leaves, in a project. Typed operations: eight,
// each an answer to a poll declared for dev-prose, on five devices, with
// `> Keep` typed into dev-prose's pane eight times. It leaves no declared
// question standing, no device of its own active, and on the worker's
// profile no alarm but a new device's.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { notificationsDown } from "../src/core/lines";
import { expect, FORBIDDEN_LINE, LIVE_WAIT_MS, noteDevice, paced, pairCode, pairIn, shownDeviceId, takeLines, test } from "./fixtures";
import {
  alarmIds, answered, declaredPoll, HEX64, markWindow, openHealth, PROSE, sameWindow, secondProfile, STORAGE_LINES, syncNow, SYNCS, toTheStream,
} from "./support/appPage";
import { backToFirstBundle, secondBundle, serveBundle } from "./support/bundle";
import { objectOf } from "./support/digest";
import { readEnv } from "./support/env";
import { typedIn } from "./support/fleet";
import { lastFleet, noteFleet } from "./support/fleetPage";
import { startPair, uniqueName } from "./support/gateway";
import { fits } from "./support/look";
import { ACT_WAIT_MS, alter, FRAMES_MS, letPass, live, member, middleOf, openStream, putAway, SETTLE_MS, setVisibility, shownAtHisHand, stopClock, watch } from "./support/page";
import type { Watched } from "./support/page";
import { movedSince, SCANNER_SILENT, standsAtRest, STILL_PX, unheardFreshness } from "./support/parity";

// The router copy's capabilities as Health reads them (C11.7), for a copy that takes No, then chat and for one that does not (web/README.md, "The two router copies").
const CAPABILITIES = "R1 R2 R6 R8 Handover";
const CAPABILITIES_ANSWERS_ONLY = "R1 R2 R6 R8 (answers only) Handover";
// The capabilities that both copies carry, by their wire names.
const CARRIED_BY_BOTH: readonly string[] = ["r1", "r2", "r6", "r8", "handover"];

// The alarm of a device paired elsewhere (the design, 5.5): the second profile's name, its platform and the time of its pairing.
const NEW_DEVICE = /^New device paired: pw2-.+ \(web\), \d\d:\d\d$/;
const ONE_ALARM = "1 alarm";
// The id that the altered audit gives each answer recorded in the device's name: one that the device never signed.
const STRANGER = "5d1f0c9a-7b3e-4a86-9c12-0e4f6a8b2d70";
// The two ids that the second press's altered audit gives the device's two answers, one each.
const STRANGERS: readonly string[] = ["6e2a1d0b-8c4f-4b97-ad23-1f5a7b9c3e81", "7f3b2e1c-9d5a-4ca8-be34-2a6b8cad4f92"];
// The hash that the altered audit gives one record: 64 hex digits that link from nothing.
const NO_LINK = "a".repeat(64);

// A device with no hold: what it writes takes effect at hera's next tick.
const NO_HOLD = 0;
// How long a page has to say that a device was paired elsewhere (Review Focus 5). A page that syncs reads it in
// that sync's roster, at once. A live page hears it as the roster's event on its open stream, which hera sends
// when the stream next wakes: the terminal's pairing is another process's write, of which no stream is told, so
// that is by the stream's keepalive at the latest, 15 s (C2.4; `keepalive_s` of gateway/agent_inbox/context.py).
const HERAS_WAKE_MS = 15_000;
const ALARM_WAIT_MS = HERAS_WAKE_MS + 10_000;
// How long the test looks for a request that must not have gone.
const NOTHING_SENT_MS = 2_000;
// How long a hand holds each press of a double click, and waits between the two: long enough for the list of
// alarms to be drawn anew after the first click, so that the second comes down where the next alarm's
// Acknowledge now stands, and well inside the time a second click still counts as the same double click.
const DOUBLE_CLICK_MS = 150;
// How long after a press a second one of its own follows it, by the page's clock: inside the settle time of the
// list that the first press drew anew (SETTLE_MS), and no later click of a double click.
const SECOND_PRESS_MS = 150;
// A test that pairs a browser, waits for the fleet and ends once a pane holds its answer.
const HEALTH_TEST_MS = 300_000;
// Every Acknowledge that Health draws.
const ACKNOWLEDGES = '[data-testid="alarm-ack"]';

// The value of the row `row` of Health's section `section`, by the keys the screen gives them.
function valueOf(page: Page, section: string, row: string): Locator {
  return page.locator('[data-testid="health-section"][data-section="' + section + '"] [data-testid="health-row"][data-row="' + row + '"] [data-testid="health-value"]');
}

// The answer of the newest `GET /v1/sync` that the context was served; it throws while there is none.
function lastSync(seen: Watched): unknown {
  const answer = seen.responses("GET", "/v1/sync").at(-1);
  if (answer === undefined || answer.status !== 200) throw new Error("no sync of the context was answered 200 yet");
  return answer.json;
}

// The report of a touch (CC-16): a page in front says that a key or a pointer went down, whatever it went down on.
const PRESENCE = "POST /v1/presence";

// Every call of the context to hera so far, each as its method and its path, by method and in the order made,
// but the reports of presence: a press of any control is a touch, which the page may report, and says nothing of
// what was pressed.
function callsOf(seen: Watched): string[] {
  return ["GET", "POST", "PUT", "DELETE"].flatMap((method) => seen.paths(method).filter((path) => path.startsWith("/v1/")).map((path) => method + " " + path))
    .filter((call) => call !== PRESENCE);
}

// The words a test's declaration asks, each project's and each test's its own.
function askOf(what: string, project: string): string {
  return "Keep the fixture audit " + what + " for " + project + "?";
}

// A device of the test's own, paired under a name of its own, at the stream, live, with no hold: its page, what its context asks and is answered, its id and its name.
async function ownDevice(fresh: BrowserContext, prefix: string): Promise<{ page: Page; seen: Watched; deviceId: string; name: string }> {
  const seen = watch(fresh), name = uniqueName(prefix);
  const { page, deviceId } = await pairIn(fresh, name);
  await openStream(page, NO_HOLD);
  return { page, seen, deviceId, name };
}

// The audit records of `answer`, a sync's, as a list; none where it names none.
function recordsOf(answer: unknown): unknown[] {
  const records: unknown = member(member(answer, "audit"), "records");
  return Array.isArray(records) ? records : [];
}

// The ids of the answers that the syncs served so far record in the name of the device `deviceId`.
function answersInTheNameOf(seen: Watched, deviceId: string): unknown[] {
  return seen.responses("GET", "/v1/sync").flatMap((answer) => recordsOf(answer.json))
    .filter((record) => member(record, "device_id") === deviceId && member(record, "answer_id") !== null).map((record) => member(record, "answer_id"));
}

// The sync `answer` with `change` made to each of its audit records.
function withRecords(answer: unknown, change: (record: Record<string, unknown>) => Record<string, unknown>): Record<string, unknown> {
  const heras = objectOf(answer), audit = objectOf(heras["audit"]);
  return { ...heras, audit: { ...audit, records: recordsOf(answer).map((record) => change(objectOf(record))) } };
}

// The `audit_after` of every sync that `page` asks for from now on, in order, each as it was sent.
function auditAsks(page: Page): () => string[] {
  const asked: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (request.method() !== "GET" || !URL.canParse(url) || new URL(url).pathname !== "/v1/sync") return;
    asked.push(new URL(url).searchParams.get("audit_after") ?? "");
  });
  return () => [...asked];
}

// One sync that a page asked for: the device that signed it, how many events it asked for, and its `audit_after`.
interface SyncAsked { signer: string; limit: string; auditAfter: string }

// Every sync that `page` asks for from now on, in order. The signer is the device of the key id that the request's
// `Signature-Input` names (C4.2), "" where it names none. A pairing's own question while hera waits is a sync too,
// asked with `limit=1` under the device hera gave it.
function syncsAsked(page: Page): () => Promise<SyncAsked[]> {
  const asked: Promise<SyncAsked>[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (request.method() !== "GET" || !URL.canParse(url) || new URL(url).pathname !== "/v1/sync") return;
    const query = new URL(url).searchParams, limit = query.get("limit") ?? "", auditAfter = query.get("audit_after") ?? "";
    asked.push(request.allHeaders().then((headers) => /keyid="([^"]+)\.sig"/.exec(headers["signature-input"] ?? "")?.[1] ?? "", () => "")
      .then((signer) => ({ signer, limit, auditAfter })));
  });
  return () => Promise.all(asked);
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("aTapOnTheFreshnessLineOpensHealth", async ({ page }) => {
  await openStream(page);
  const line = page.getByTestId("freshness");
  // On a paired page the line is itself the anchor to Health's own path (C10.2).
  expect(await line.evaluate((element) => element.tagName)).toBe("A");
  await expect(line).toHaveAttribute("href", "/health");
  // What a load of the page would show: a request for a document, and a window without the mark set here.
  let loads = 0;
  page.on("request", (request) => {
    if (request.isNavigationRequest()) loads += 1;
  });
  await markWindow(page);

  await line.click();
  await expect(page.getByTestId("health")).toBeVisible();
  await expect(page).toHaveURL(readEnv().origin + "/health");
  expect(await sameWindow(page), "the window is the one that was clicked in").toBe(true);
  expect(loads, "the documents asked for by the click").toBe(0);
});

test("healthDrawsTheSnapshotAsHeraServedIt", async ({ page, profile }) => {
  const seen = watch(profile.context);
  await openStream(page);
  await openHealth(page);
  await expect.poll(() => seen.responses("GET", "/v1/sync").length, { message: "the page's sync was answered", timeout: ACT_WAIT_MS }).toBeGreaterThan(0);
  const health = member(lastSync(seen), "health");

  // The gateway, which is development's.
  expect(member(member(health, "gateway"), "env")).toBe("dev");
  await expect(valueOf(page, "gateway", "env")).toHaveText("dev");

  // The router copy: its commit by git's short form, and its capabilities by their names (phase 2A's row 1).
  const copy = member(health, "router_copy"), commit = member(copy, "commit"), carried = member(copy, "capabilities");
  expect(typeof commit === "string" && /^[0-9a-f]{40}$/.test(commit), "the served commit of the router copy").toBe(true);
  await expect(valueOf(page, "router", "commit")).toHaveText(String(commit).slice(0, 7));
  for (const name of CARRIED_BY_BOTH) expect(member(carried, name), "the copy's capability " + name).toBe(true);
  await expect(valueOf(page, "router", "capabilities")).toHaveText(member(carried, "no_then_chat") === true ? CAPABILITIES : CAPABILITIES_ANSWERS_ONLY);

  // Each source, under its own name, with the state hera served for it.
  const sources = Object.entries(objectOf(member(health, "sources")));
  expect(sources.length, "the sources that hera served").toBeGreaterThan(0);
  await expect(page.locator('[data-testid="health-section"][data-section="sources"] [data-testid="health-row"]')).toHaveCount(sources.length);
  for (const [source, state] of sources) await expect(valueOf(page, "sources", "source:" + source), "the source " + source).toHaveText(String(state));

  // The notifier's state, as served, with since when where hera says.
  const notifier = member(health, "notifier"), state = String(member(notifier, "state"));
  const shown = (await valueOf(page, "notifier", "state").textContent()) ?? "";
  if (member(notifier, "since") === null) expect(shown).toBe(state);
  else expect(shown.startsWith(state + " since "), "the notifier's state, " + shown + ", begins with the served " + state).toBe(true);

  // This device, at the foot: its id, its key's fingerprint, one of the two storage lines, and the bundle.
  const device = page.getByTestId("this-device");
  await expect(device.getByTestId("device-id")).toHaveText(profile.deviceId);
  await expect(device.getByTestId("device-fingerprint")).toHaveText(HEX64);
  await expect(device.getByTestId("device-storage")).toBeVisible();
  expect(STORAGE_LINES).toContain(await device.getByTestId("device-storage").textContent());
  await expect(device.getByTestId("device-bundle")).toHaveText(readEnv().bundle);
});

// The Agenda look's plan, stage 3: Health stands in the detail's pane, and
// its rows are laid out by that pane's own width, which is not the
// window's. Beside the list at a window of 700 the detail was 19rem,
// narrower than a phone, and while the window's width decided, a label's
// column of 8rem and more left the value some 36 px there. Now a label
// stands beside its value where the pane has 28rem, and over it where it
// has not, at every width of the window; and the value has room either way.
// Since 2026-12-06 Health's pane has the list's column too from 700 (the
// README's "One pane over both columns"), so in a desktop's window it has
// the 28rem at every width here, a window of 700 among them; the rule that
// puts a value under its label is told apart on a phone.
test("aRowsLabelStandsBesideItsValueOnlyWhereTheDetailHasTheWidth", async ({ page }, info) => {
  const whole = page.viewportSize();
  if (whole === null) throw new Error("the project gives no viewport");
  const phone = info.project.name.endsWith("-phone");
  await openStream(page);
  await openHealth(page);
  try {
    for (const width of phone ? [whole.width, 320] : [1440, 1100, 900, 700]) {
      const at = "at a window " + String(width) + " wide";
      await page.setViewportSize({ width, height: whole.height });
      await expect.poll(() => page.evaluate(() => window.innerWidth), at).toBe(width);
      await expect(page.getByTestId("health-row").first()).toBeVisible();
      const found = await page.evaluate(() => {
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
        const pane = document.querySelector('[data-testid="detail"]');
        const rows = [...document.querySelectorAll('[data-testid="health-row"]')].flatMap((row) => {
          const label = row.querySelector('[data-testid="health-label"]'), value = row.querySelector('[data-testid="health-value"]');
          if (label === null || value === null) return [];
          const l = label.getBoundingClientRect(), v = value.getBoundingClientRect();
          return [{ beside: v.left >= l.right - 1 && v.top < l.bottom, under: v.top >= l.bottom - 1, room: (row.getBoundingClientRect().right - v.left) / rem }];
        });
        return { paneRem: pane === null ? 0 : pane.getBoundingClientRect().width / rem, container: pane === null ? "" : getComputedStyle(pane).getPropertyValue("container-name"), rows };
      });
      expect(found.container, at).toBe("detail");
      expect(found.rows.length, at + ": the rows that have a label").toBeGreaterThan(3);
      const wide = found.paneRem >= 28;
      expect(found.rows.map((row) => row.beside), at + ", a detail of " + found.paneRem.toFixed(2) + "rem: each label beside its value").toEqual(found.rows.map(() => wide));
      expect(found.rows.map((row) => row.under), at + ": each value under its label").toEqual(found.rows.map(() => !wide));
      // Whichever way, a value has at least 9rem to stand in, which is what a detail of exactly 28rem leaves it beside the widest label's column.
      for (const row of found.rows) expect(row.room, at + ": the room a value has, in rem").toBeGreaterThanOrEqual(9);
      // The widths that tell the two rules apart: a phone's window has a pane under 28rem, and a desktop's one of 28rem and more at each of these,
      // the window of 700 among them, whose detail stood under 28rem while the list had a column beside it.
      expect(wide, at).toBe(!phone);
    }
  } finally {
    await page.setViewportSize(whole);
  }
});

test("pairingASecondBrowserRaisesTheAlarmHere", async ({ page, profile, fresh }) => {
  test.setTimeout(HEALTH_TEST_MS);
  const seen = watch(profile.context);
  await openStream(page);
  const line = page.getByTestId("freshness"), text = page.getByTestId("alarm-text");
  await expect(line).toHaveAttribute("data-alarms", "0");

  // A browser is paired elsewhere while this page is live: the page says so by itself, of what its open stream
  // brought it, with no sync made for it.
  const syncs = (): number => seen.paths("GET").filter((path) => path === "/v1/sync").length;
  const synced = syncs();
  const second = await secondProfile(fresh);
  await expect(line).toHaveAttribute("data-alarms", "1", { timeout: ALARM_WAIT_MS });
  await expect(line).toContainText(ONE_ALARM);
  await expect(line).toHaveAttribute("data-state", "live");
  expect(syncs(), "the syncs of the page, as before the pairing").toBe(synced);
  await openHealth(page);
  expect(await alarmIds(page)).toEqual(["device:" + second.deviceId]);
  await expect(text).toHaveText(NEW_DEVICE);
  const raised = (await text.textContent()) ?? "";

  // A reload keeps it, as it was raised.
  await paced(page);
  await page.reload();
  await expect(page.getByTestId("health")).toBeVisible({ timeout: LIVE_WAIT_MS });
  await live(page);
  await expect(text).toHaveText(raised);
  await expect(line).toHaveAttribute("data-alarms", "1");

  // Acknowledge: the section goes, the line counts none, and hera was asked nothing for it but to note the touch.
  await page.waitForTimeout(NOTHING_SENT_MS);
  const before = callsOf(seen);
  await page.getByTestId("alarm-ack").click();
  await expect(page.getByTestId("alarms")).toHaveCount(0);
  await expect(line).toHaveAttribute("data-alarms", "0");
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(callsOf(seen), "the calls to hera, as before the acknowledgement").toEqual(before);

  // Neither a reload nor a sync brings it back, the device still active.
  await paced(page);
  await page.reload();
  await expect(page.getByTestId("health")).toBeVisible({ timeout: LIVE_WAIT_MS });
  await syncNow(page);
  expect(await alarmIds(page)).toEqual([]);
  await expect(line).toHaveAttribute("data-alarms", "0");
});

test("aDevicePairedWhileThisPageWasHiddenAlarmsWhenItReturns", async ({ page, fresh }) => {
  test.setTimeout(HEALTH_TEST_MS);
  await openStream(page);
  const line = page.getByTestId("freshness");
  await expect(line).toHaveAttribute("data-alarms", "0");

  // The page is hidden, its stream ended, while the browser is paired elsewhere: it hears nothing of it.
  await setVisibility(page, "hidden");
  await expect(line).toHaveAttribute("data-state", "hidden");
  const second = await secondProfile(fresh);
  await expect(line).toHaveAttribute("data-state", "hidden");
  await expect(line).toHaveAttribute("data-alarms", "0");

  // Shown again, its sync's roster names the device, and the alarm stands.
  await setVisibility(page, "visible");
  await expect(line).toHaveAttribute("data-alarms", "1", { timeout: ALARM_WAIT_MS });
  await expect(line).toContainText(ONE_ALARM);
  await live(page);
  await openHealth(page);
  expect(await alarmIds(page)).toEqual(["device:" + second.deviceId]);
  await expect(page.getByTestId("alarm-text")).toHaveText(NEW_DEVICE);
});

test("aDoubleClickOnAcknowledgeLeavesTheNextAlarmStanding", async ({ page, fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse, whose double click it is");
  test.setTimeout(HEALTH_TEST_MS);
  await openStream(page);
  const line = page.getByTestId("freshness"), alarms = page.getByTestId("alarm");
  await expect(line).toHaveAttribute("data-alarms", "0");

  // Two browsers are paired elsewhere while this page is live, one after the other in the test's own profile, the
  // second in the first one's place there: each is a device of its own, active until the test's end revokes it,
  // and each raises its alarm here.
  const first = await secondProfile(fresh);
  await first.page.close();
  const second = await secondProfile(fresh);
  await expect(line).toHaveAttribute("data-alarms", "2", { timeout: 2 * ALARM_WAIT_MS });
  await openHealth(page);
  await expect(alarms).toHaveCount(2);
  const [upper = "", lower = ""] = await alarmIds(page);
  expect([upper, lower].sort(), "the two alarms that stand").toEqual(["device:" + first.deviceId, "device:" + second.deviceId].sort());

  // A double click on the upper alarm's Acknowledge, once it takes a press. The first click acknowledges that
  // alarm, and the list is drawn anew with the lower alarm in its place, its Acknowledge under the pointer: the
  // second click acknowledges nothing (the design, section 8; AlarmAcks of src/core/health/controls.ts).
  const acknowledge = alarms.first().getByTestId("alarm-ack");
  await expect(acknowledge).toBeEnabled();
  await acknowledge.dblclick({ delay: DOUBLE_CLICK_MS });
  await expect(alarms).toHaveCount(1);
  expect(await alarmIds(page), "the alarm that stands after the double click").toEqual([lower]);
  await expect(line).toHaveAttribute("data-alarms", "1");
  // And it goes on standing: nothing that the second click began is still on its way.
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(await alarmIds(page), "the alarm that stands a while after the double click").toEqual([lower]);
  await expect(line).toHaveAttribute("data-alarms", "1");
});

// A second press on the alarm that moved up (W7's Task 40; what W5's fix wave parked for a browser: the settle time
// of the list of alarms, AlarmAcks of src/core/health/controls.ts). The double click's case above stays green with
// that wait taken out, the click's own count refusing its second click alone (web/README.md, "A double click
// acknowledges one alarm, by two rules"): here each press is a click of its own, the first of its count, which the
// wait alone refuses. The two alarms are a stranger's, raised on a device of the test's own, whose clock is the
// test's: each of its two answers is served under an id that it never signed (`alter`). Under the page's stopped
// clock the upper alarm's Acknowledge is pressed at its middle: that alarm is acknowledged, and the list is drawn
// anew with the lower one in its place, its Acknowledge under the point, drawn waiting. 150 ms of the page's clock
// later the same point is pressed again: nothing is acknowledged, and so too a millisecond short of the wait's
// end. Once the wait has had its time the button takes a press again, and the lower alarm stands. A finger's tap
// in the phone projects and a mouse's click in the desktop ones.
test("aSecondPressOnAnAlarmThatMovedUpAcknowledgesNothing", async ({ fresh }, info) => {
  test.setTimeout(HEALTH_TEST_MS);
  const touch = info.project.name.endsWith("-phone");
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const one = declaredPoll(askOf("upper alarm", info.project.name));
  const { page, deviceId } = await ownDevice(fresh, "press");
  const line = page.getByTestId("freshness"), alarms = page.getByTestId("alarm");
  // From now on each answer that the audit records in the device's name is served under an id of its own that the
  // device never signed: one for each id that the device did sign, in every record that names it.
  const given = new Map<unknown, string>();
  await alter(page, SYNCS, (answer) => withRecords(answer, (record) => {
    if (record["device_id"] !== deviceId || record["answer_id"] === null) return record;
    if (!given.has(record["answer_id"])) given.set(record["answer_id"], STRANGERS[given.size] ?? STRANGER);
    return { ...record, answer_id: given.get(record["answer_id"]) };
  }));
  await answered(page, one, typedIn(PROSE));
  const other = declaredPoll(askOf("lower alarm", info.project.name));
  await toTheStream(page);
  await answered(page, other, typedIn(PROSE));
  await syncNow(page);
  await openHealth(page);
  await expect.poll(() => alarmIds(page), { message: "the two alarms, one for each answer", timeout: ACT_WAIT_MS }).toHaveLength(2);
  const [upper = "", lower = ""] = await alarmIds(page);
  expect([upper, lower].sort(), "the two alarms that stand").toEqual(STRANGERS.map((id) => "stranger:" + id).sort());
  await expect(line).toHaveAttribute("data-alarms", "2");

  // The point of both presses: the middle of the upper alarm's Acknowledge, once it takes a press.
  const acknowledge = alarms.first().getByTestId("alarm-ack");
  await acknowledge.scrollIntoViewIfNeeded();
  await expect(acknowledge).toBeEnabled();
  const point = await middleOf(acknowledge);
  const press = async (): Promise<void> => {
    if (touch) await page.touchscreen.tap(point.x, point.y);
    else await page.mouse.click(point.x, point.y);
  };
  // What stands at that point: the Acknowledge of which alarm, whether it is disabled, and what `aria-busy` says; null for none.
  const under = (): Promise<{ alarm: string | null; disabled: boolean; busy: string | null } | null> => page.evaluate((at) => {
    const button = document.elementFromPoint(at.x, at.y)?.closest('[data-testid="alarm-ack"]') ?? null;
    if (button === null) return null;
    return { alarm: button.closest('[data-testid="alarm"]')?.getAttribute("data-alarm") ?? null, disabled: button instanceof HTMLButtonElement && button.disabled, busy: button.getAttribute("aria-busy") };
  }, point);
  expect(await under(), "the upper alarm's Acknowledge stands under the first press").toEqual(expect.objectContaining({ alarm: upper, disabled: false }));

  // The page's clock stands from here on. The first press acknowledges the upper alarm, and the list is drawn anew
  // with the lower one in its place: its wait begins with that drawing, and none of it passes unasked.
  await stopClock(page);
  await press();
  await expect(alarms).toHaveCount(1);
  expect(await alarmIds(page), "the alarm that stands after the first press").toEqual([lower]);
  await letPass(page, SECOND_PRESS_MS);
  expect(await under(), "the lower alarm's Acknowledge stands under the second press, drawn waiting").toEqual({ alarm: lower, disabled: true, busy: "true" });
  // The second press, a click of its own, at the same point: nothing is acknowledged.
  await press();
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(await alarmIds(page), "the alarm that stands after the second press").toEqual([lower]);
  await expect(line).toHaveAttribute("data-alarms", "1");
  // And a millisecond short of the wait's end.
  await letPass(page, SETTLE_MS - SECOND_PRESS_MS - 1);
  expect(await under(), "the lower alarm's Acknowledge, a millisecond short of its wait's end").toEqual({ alarm: lower, disabled: true, busy: "true" });
  await press();
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(await alarmIds(page), "the alarm that stands after a press a millisecond short of the wait's end").toEqual([lower]);

  // Once the wait has had its time the button takes a press again; none is made, and the lower alarm stands.
  await letPass(page, 1 + FRAMES_MS);
  await expect(alarms.first().getByTestId("alarm-ack")).toBeEnabled();
  await page.clock.resume();
  expect(await alarmIds(page)).toEqual([lower]);
  await expect(line).toHaveAttribute("data-alarms", "1");
});

// Reload's coming moves no Acknowledge (W7's Task 17; the design, section 8: no control moves under a finger but by
// a drawing of its own list). Health draws Reload in its head, over the alarms, only while an update is ready: its
// coming put a row into the head and moved every alarm, with its Acknowledge, down by a control's height, with no
// change of the list of alarms and so no wait of its buttons. The head keeps Reload's row always now, a control
// tall, with the button or without. An alarm stands, a browser's paired elsewhere; the run's second bundle is
// served while the page is put away, so that the page's next sync and every frame of its stream name it, and
// Health, which a page reloads for nothing by itself, offers Reload: Acknowledge is where it stood. And once
// the first bundle is served again and the page has been loaded on it, with no Reload, it is there still.
test("reloadsComingMovesNoAcknowledge", async ({ page, fresh }) => {
  test.setTimeout(HEALTH_TEST_MS);
  const second = secondBundle();
  await openStream(page);
  const line = page.getByTestId("freshness"), reload = page.getByTestId("health-reload"), acknowledge = page.getByTestId("alarm-ack");
  await expect(line).toHaveAttribute("data-alarms", "0");
  // A browser paired elsewhere raises the one alarm; its own page is closed, so that it does nothing about the bundle it would hear of.
  const paired = await secondProfile(fresh);
  await paired.page.close();
  await expect(line).toHaveAttribute("data-alarms", "1", { timeout: ALARM_WAIT_MS });
  await openHealth(page);
  expect(await alarmIds(page)).toEqual(["device:" + paired.deviceId]);
  await expect(acknowledge).toBeEnabled();
  await expect(line).toHaveAttribute("data-update", "current");
  await expect(reload).toHaveCount(0);
  const before = await standsAtRest(page, ACKNOWLEDGES);
  expect(Object.keys(before.boxes), "the one Acknowledge, of " + JSON.stringify(before)).toEqual(["alarm-ack"]);
  try {
    // The second bundle is served while the page is away, and its sync names it: Health offers Reload, and the alarm stands as it stood.
    await putAway(page);
    await serveBundle(second.dir);
    // Shown under his pointer: with no input of his the page would be loaded again for the bundle in the moment after the showing (2026-12-03).
    await shownAtHisHand(page);
    await live(page);
    await expect(line).toHaveAttribute("data-update", "ready", { timeout: ACT_WAIT_MS });
    await expect(reload).toBeVisible();
    await expect(acknowledge).toBeEnabled();
    expect(await alarmIds(page)).toEqual(["device:" + paired.deviceId]);
    const offered = await standsAtRest(page, ACKNOWLEDGES);
    expect(movedSince(before, offered), "the Acknowledge that moved as Reload came, from " + JSON.stringify(before)).toEqual([]);
  } finally {
    await backToFirstBundle(page);
  }
  // The page was loaded again on the first bundle: Health stands with the alarm and no Reload, and Acknowledge is where it stood.
  await expect(page.getByTestId("health")).toBeVisible({ timeout: LIVE_WAIT_MS });
  await live(page);
  await expect(line).toHaveAttribute("data-update", "current");
  await expect(reload).toHaveCount(0);
  await expect(acknowledge).toBeEnabled();
  expect(movedSince(before, await standsAtRest(page, ACKNOWLEDGES)), "the Acknowledge that moved as Reload went, from " + JSON.stringify(before)).toEqual([]);
});

// A longer line on Health moves no Acknowledge (the ruling on W7's Task 17's finding, built by the fix wave's Task
// 55; Review Focus 4). Health draws its own freshness line whole, over the alarms, and under 700 its segments wrap as
// they come: a second line's coming moved every alarm, with its Acknowledge, down by a line, with no change of the
// list of alarms and so no wait of its buttons. The line's part keeps the room of two lines now, whatever it holds.
// An alarm stands, a browser's paired elsewhere; the page then syncs without hearing its stream
// (`unheardFreshness`), and its line stands on one line. hera's health is then served with the notifications down,
// one segment more: Health's line is drawn on two lines, and Acknowledge is where it stood. The room is two lines
// and no more, which is the limit this case states as it measures it: with the scanner silent too, two segments
// more (the stage's `longer`), the line takes as many lines as its words need, three at a phone's 390, and
// Acknowledge stands lower by the lines beyond the second, each a line of the line's own type, and by nothing
// else. With the segments gone it is where it stood, and takes its press there.
test("aLongerLineOnHealthMovesNoAcknowledge", async ({ page, fresh }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: under 700, where the line wraps over the alarms, under a finger");
  test.setTimeout(HEALTH_TEST_MS);
  await openStream(page);
  const line = page.getByTestId("freshness"), own = page.getByTestId("health-freshness"), acknowledge = page.getByTestId("alarm-ack");
  await expect(line).toHaveAttribute("data-alarms", "0");
  // A browser paired elsewhere raises the one alarm; its own page is closed.
  const paired = await secondProfile(fresh);
  await paired.page.close();
  await expect(line).toHaveAttribute("data-alarms", "1", { timeout: ALARM_WAIT_MS });
  await openHealth(page);
  expect(await alarmIds(page)).toEqual(["device:" + paired.deviceId]);
  await expect(acknowledge).toBeEnabled();
  // The height of a line of Health's line, in CSS pixels; how many such lines the line is drawn on, and how many its part has the room of.
  const drawn = (): Promise<{ height: number; lines: number; room: number }> => own.evaluate((element) => {
    const height = Number.parseFloat(getComputedStyle(element).lineHeight), part = element.parentElement;
    return { height, lines: Math.round(element.getBoundingClientRect().height / height), room: Math.round((part?.getBoundingClientRect().height ?? 0) / height) };
  });
  // Where the one Acknowledge stands in `stands`: its left, top, width and height.
  const placeOf = (stands: Awaited<ReturnType<typeof standsAtRest>>): number[] => stands.boxes["alarm-ack"] ?? [];
  // The page syncs anew, as the stage has it sync: put away and shown again, and not hearing its stream.
  const syncedAnew = async (): Promise<void> => {
    await setVisibility(page, "hidden");
    await expect(line).toHaveAttribute("data-state", "hidden");
    await setVisibility(page, "visible");
    await expect(line, "the page syncs, and does not hear its stream").toHaveText(/^Offline \u00B7 last synced /, { timeout: LIVE_WAIT_MS });
  };
  const stage = await unheardFreshness(page);
  try {
    await expect(own).toHaveText(/^Offline \u00B7 last synced /);
    const short = await standsAtRest(page, ACKNOWLEDGES);
    expect(Object.keys(short.boxes), "the one Acknowledge, of " + JSON.stringify(short)).toEqual(["alarm-ack"]);
    const { height, ...one } = await drawn();
    expect(one, "the line as it stands, on one line in the room of two").toEqual({ lines: 1, room: 2 });

    // One segment more: the line is drawn on two lines, in the room it had, and Acknowledge is where it stood.
    const endDown = await alter(page, SYNCS, (answer) => {
      const sync = objectOf(answer);
      return { ...sync, health: { ...objectOf(sync["health"]), notifier: { state: "down", since: sync["server_time"], sent_today: 0, limit: 0, mode: "normal" } } };
    });
    try {
      await syncedAnew();
      await expect(own).toContainText(notificationsDown(null), { timeout: LIVE_WAIT_MS });
      const two = await standsAtRest(page, ACKNOWLEDGES);
      expect(await drawn(), "the line's words wrap: it is drawn on two lines, in the room of two").toEqual({ height, lines: 2, room: 2 });
      expect(movedSince(short, two), "the Acknowledge that moved as the line grew to two lines, from " + JSON.stringify(short)).toEqual([]);
    } finally {
      await endDown();
    }

    // Two segments more: the limit. The line takes the lines its words need, and Acknowledge stands lower by those beyond the second alone.
    await stage.longer();
    await expect(own).toContainText(SCANNER_SILENT);
    const long = await standsAtRest(page, ACKNOWLEDGES), longer = await drawn();
    expect(longer.lines, "the longer line is drawn on two lines or more").toBeGreaterThanOrEqual(2);
    const [left = 0, top = 0, width = 0, tall = 0] = placeOf(short), [leftNow = 0, topNow = 0, widthNow = 0, tallNow = 0] = placeOf(long);
    expect([leftNow, widthNow, tallNow], "Acknowledge under the longer line: its left, width and height").toEqual([left, width, tall]);
    expect(Math.abs(topNow - top - (longer.lines - 2) * height), "how far Acknowledge stands from where the lines beyond the second put it, of "
      + JSON.stringify({ short: placeOf(short), long: placeOf(long), longer })).toBeLessThanOrEqual(STILL_PX);

    await stage.shorter();
    await expect(own).not.toContainText(SCANNER_SILENT);
    expect(movedSince(short, await standsAtRest(page, ACKNOWLEDGES)), "the Acknowledge that moved as the line shrank, from " + JSON.stringify(short)).toEqual([]);
  } finally {
    await stage.end();
  }
  // Acknowledge takes its press where it stood, and the worker's profile is left with no alarm.
  await expect(acknowledge).toBeEnabled();
  await acknowledge.click();
  await expect(line).toHaveAttribute("data-alarms", "0");
  expect(await alarmIds(page)).toEqual([]);
});

test("aStrangersAnswerRaisesTheAlarmInHealth", async ({ fresh }, info) => {
  test.setTimeout(HEALTH_TEST_MS);
  const own = declaredPoll(askOf("journal", info.project.name));
  const { page, seen, deviceId, name } = await ownDevice(fresh, "journal");
  const answers = (id: string): string => "/v1/items/" + id + "/answer";

  // The audit as hera keeps it: the device's answer is recorded in its name under the id it signed, which its
  // journal holds, and nothing is raised.
  await answered(page, own, typedIn(PROSE));
  await syncNow(page);
  await openHealth(page);
  const signed = member(seen.bodies("POST", answers(own))[0], "answer_id");
  expect(typeof signed, "the id the device signed its answer under").toBe("string");
  await expect.poll(() => answersInTheNameOf(seen, deviceId), { message: "a sync served the record of the device's own answer", timeout: ACT_WAIT_MS }).toContain(signed);
  expect(await alarmIds(page)).toEqual([]);
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-alarms", "0");

  // The same flow under an audit that names another id for each answer recorded in the device's name, as one
  // signed with a copy of its key would be recorded: the journal lacks that id.
  await alter(page, SYNCS, (answer) => withRecords(answer, (record) =>
    (record["device_id"] === deviceId && record["answer_id"] !== null ? { ...record, answer_id: STRANGER } : record)));
  const other = declaredPoll(askOf("stranger", info.project.name));
  await toTheStream(page);
  await answered(page, other, typedIn(PROSE));
  await syncNow(page);
  await openHealth(page);
  await expect.poll(() => alarmIds(page), { timeout: ACT_WAIT_MS }).toEqual(["stranger:" + STRANGER]);
  await expect(page.getByTestId("alarm-text")).toHaveText("An action was recorded in your " + name + "'s name that it did not take.");
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-alarms", "1");
  expect(answersInTheNameOf(seen, deviceId), "the altered audit named the stranger's id to the page").toContain(STRANGER);
});

test("aLinkThatDoesNotVerifyRaisesItsAlarmAndIsNotVerifiedPast", async ({ fresh }, info) => {
  test.setTimeout(HEALTH_TEST_MS);
  const poll = declaredPoll(askOf("chain", info.project.name));
  const { page } = await ownDevice(fresh, "chain");
  const asks = auditAsks(page);

  // From now on the first audit record that a sync brings the page, and that record whenever it is served again,
  // carries a hash that links from nothing.
  const broken: { seq: number | null } = { seq: null };
  await alter(page, SYNCS, (answer) => {
    const [first] = recordsOf(answer);
    const served = member(first, "seq");
    if (broken.seq === null && typeof served === "number") broken.seq = served;
    return withRecords(answer, (record) => (record["seq"] === broken.seq ? { ...record, hash: NO_LINK } : record));
  });

  // An answer of the device's own is a record for the audit, which its next sync asks for.
  await answered(page, poll, typedIn(PROSE));
  await syncNow(page);
  await openHealth(page);
  await expect.poll(() => broken.seq, { message: "a sync brought the page an audit record", timeout: ACT_WAIT_MS }).not.toBeNull();
  const seq = broken.seq ?? 0;
  await expect.poll(() => alarmIds(page), { timeout: ACT_WAIT_MS }).toEqual(["chain:" + String(seq)]);
  await expect(page.getByTestId("alarm-text")).toHaveText("The audit chain broke at record " + String(seq) + ".");
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-alarms", "1");

  // The sync that was served the break asked for the records after the one before it, and so does the next: the
  // checkpoint did not move past a record that does not verify.
  const before = asks();
  expect(before.at(-1), "the audit_after of the sync that was served the break").toBe(String(seq - 1));
  await syncNow(page);
  const after = asks().slice(before.length);
  expect(after.length, "the syncs asked for since").toBeGreaterThan(0);
  expect([...new Set(after)], "the audit_after of each sync after the break").toEqual([String(seq - 1)]);
  expect(await alarmIds(page)).toEqual(["chain:" + String(seq)]);
});

// An acknowledged break is adopted, and listed (John's J50; W7's Task 47; C2.4). The staging is that of the test
// above, to its alarm `chain:<seq>`: the record carries a hash that links from nothing. A second answer of the
// device's own gives hera's audit a record after it. Acknowledge: the alarm leaves those that stand for the list
// under them, and the broken record, its seq and the hash that was served, is the device's checkpoint, so the next
// sync asks the audit from it. The record after it links from the true hash and not from the one served, so it is
// a second break, an alarm of its own, counted in the line. Its Acknowledge adopts that record, whose hash is
// hera's own: the next sync asks from it, the chain holds, and no alarm stands, with both acknowledgements listed,
// the later first.
test("anAcknowledgedBreakIsAdoptedAndListedAndTheNextIsItsOwn", async ({ fresh }, info) => {
  test.setTimeout(HEALTH_TEST_MS);
  const poll = declaredPoll(askOf("adopted chain", info.project.name));
  const { page } = await ownDevice(fresh, "adopt");
  const asks = auditAsks(page);
  const line = page.getByTestId("freshness"), acknowledge = page.getByTestId("alarm-ack");
  const list = page.getByTestId("acknowledged-alarms"), rows = page.getByTestId("acknowledged-alarm");

  // From now on the first audit record that a sync brings the page, and that record whenever it is served again,
  // carries a hash that links from nothing.
  const broken: { seq: number | null } = { seq: null };
  await alter(page, SYNCS, (answer) => {
    const [first] = recordsOf(answer);
    const served = member(first, "seq");
    if (broken.seq === null && typeof served === "number") broken.seq = served;
    return withRecords(answer, (record) => (record["seq"] === broken.seq ? { ...record, hash: NO_LINK } : record));
  });
  await answered(page, poll, typedIn(PROSE));
  await syncNow(page);
  await openHealth(page);
  await expect.poll(() => broken.seq, { message: "a sync brought the page an audit record", timeout: ACT_WAIT_MS }).not.toBeNull();
  const seq = broken.seq ?? 0, first = "chain:" + String(seq), second = "chain:" + String(seq + 1);
  await expect.poll(() => alarmIds(page), { timeout: ACT_WAIT_MS }).toEqual([first]);
  await expect(list).toHaveCount(0);

  // A second answer of the device's own: hera's audit holds a record after the broken one. Under the break that
  // stands nothing past it is verified, and the one alarm stands as it stood.
  const other = declaredPoll(askOf("adopted chain's next", info.project.name));
  await toTheStream(page);
  await answered(page, other, typedIn(PROSE));
  await syncNow(page);
  await openHealth(page);
  expect(await alarmIds(page)).toEqual([first]);
  expect(asks().at(-1), "the audit_after of the last sync under the break").toBe(String(seq - 1));

  // Acknowledge, once it takes a press: the alarm stands no more, and is listed under those that would.
  await expect(acknowledge).toBeEnabled();
  await acknowledge.click();
  await expect.poll(() => alarmIds(page), { timeout: ACT_WAIT_MS }).not.toContain(first);
  await expect(list.getByRole("heading")).toHaveText("Acknowledged in the last 30 days");
  await expect(rows).toHaveCount(1);
  await expect(rows.getByTestId("acknowledged-text")).toHaveText("The audit chain broke at record " + String(seq) + ".");
  await expect(list.getByRole("button")).toHaveCount(0);

  // The next sync asks from the adopted record. The record after it links from the true hash, not from the one
  // that was served: a second break, an alarm of its own.
  await syncNow(page);
  expect(asks().at(-1), "the audit_after of the sync after the acknowledgement").toBe(String(seq));
  await expect.poll(() => alarmIds(page), { timeout: ACT_WAIT_MS }).toEqual([second]);
  await expect(page.getByTestId("alarm-text")).toHaveText("The audit chain broke at record " + String(seq + 1) + ".");
  await expect(line).toHaveAttribute("data-alarms", "1");
  await expect(rows).toHaveCount(1);

  // Its Acknowledge, once it takes a press, adopts that record, whose hash is hera's own: the next sync asks from
  // it and the chain holds.
  await expect(acknowledge).toBeEnabled();
  await acknowledge.click();
  await expect.poll(() => alarmIds(page), { timeout: ACT_WAIT_MS }).toEqual([]);
  await syncNow(page);
  expect(await alarmIds(page)).toEqual([]);
  await expect(line).toHaveAttribute("data-alarms", "0");
  expect(asks().at(-1), "the audit_after of the sync after the second acknowledgement").toBe(String(seq + 1));
  // Both are listed, the later acknowledged first, and Health fits its window with the list drawn.
  await expect(rows).toHaveCount(2);
  expect(await rows.evaluateAll((drawn) => drawn.map((row) => row.getAttribute("data-alarm")))).toEqual([second, first]);
  await expect(rows.getByTestId("acknowledged-text")).toHaveText(["The audit chain broke at record " + String(seq + 1) + ".", "The audit chain broke at record " + String(seq) + "."]);
  await fits(page);

  // And one sync more: the audit is verified on from there, and no alarm stands.
  await syncNow(page);
  expect(await alarmIds(page)).toEqual([]);
  await expect(line).toHaveAttribute("data-alarms", "0");
  expect(Number(asks().at(-1)), "the audit_after of the last sync").toBeGreaterThan(seq);
});

// A rewound audit asks for a new pairing (John's J51; W7's Task 46). The device has verified hera's audit past its
// start; from then on every sync is served an audit of no record whose head is 0, as after a restore of hera's
// store from a backup older than the device's checkpoint. The alarm's line carries the instruction, and it has no
// Acknowledge: in its place `Pair this browser` opens the pairing screen over the paired page, with the paste field
// under its hint, no line that the browser is not paired, and a Cancel that returns to Health with the alarm
// standing. A link pasted there asks before it replaces the pairing, as any link does; and the new pairing's
// commit empties the browser's stores, so the page is the new device with no alarm, and its first sync asks hera's
// audit, served as it stands again, from record 0.
test("aRewoundAuditOffersANewPairingAndNoAcknowledge", async ({ fresh, guard }, info) => {
  test.setTimeout(HEALTH_TEST_MS);
  const poll = declaredPoll(askOf("rewind", info.project.name));
  const { page, deviceId } = await ownDevice(fresh, "rewind");
  const asks = auditAsks(page), syncs = syncsAsked(page);
  const line = page.getByTestId("freshness"), alarm = page.getByTestId("alarm"), pair = page.getByTestId("alarm-pair");

  // An answer of the device's own is a record for the audit, and the sync after it asks from the device's
  // checkpoint, which is past the audit's start.
  await answered(page, poll, typedIn(PROSE));
  await syncNow(page);
  await expect.poll(() => Number(asks().at(-1) ?? "0"), { message: "the audit_after of the device's last sync", timeout: ACT_WAIT_MS }).toBeGreaterThan(0);
  await openHealth(page);
  expect(await alarmIds(page)).toEqual([]);

  // hera's audit, as every sync serves it from now on: no record, no more, and a head of 0.
  const serveHerasOwn = await alter(page, SYNCS, (answer) => {
    const heras = objectOf(answer);
    return { ...heras, audit: { ...objectOf(heras["audit"]), records: [], more: false, head: 0 } };
  });
  const before = asks().length;
  await syncNow(page);
  await expect.poll(() => alarmIds(page), { timeout: ACT_WAIT_MS }).toHaveLength(1);
  const [id = ""] = await alarmIds(page);
  expect(id).toMatch(/^rewind:\d+$/);
  const n = id.slice("rewind:".length);
  // Its number is the checkpoint's: what the sync that was served the rewound audit asked from, and every sync since.
  expect([...new Set(asks().slice(before))], "the audit_after of each sync under the rewound audit").toEqual([n]);
  await expect(page.getByTestId("alarm-text")).toHaveText("The audit ends before this device's checkpoint at record " + n + ". Pair this browser again.");
  await expect(alarm.getByTestId("alarm-ack")).toHaveCount(0);
  await expect(pair).toHaveCount(1);
  await expect(pair).toHaveText("Pair this browser");
  await expect(line).toHaveAttribute("data-alarms", "1");
  await expect(line).toHaveAttribute("data-state", "live");

  // Its one control, once it takes a press: the pairing screen, over the paired page.
  await expect(pair).toBeEnabled();
  await pair.click();
  const field = page.getByTestId("pair-paste"), cancel = page.getByTestId("pair-again-cancel");
  await expect(field).toBeVisible();
  await expect(page.locator('label[for="pair-paste"]')).toHaveText("Paste the pairing link from agent-inbox pair on hera.");
  await expect(page.getByTestId("unpaired")).toHaveCount(0);
  await expect(cancel).toHaveText("Cancel");
  await expect(page.getByTestId("health")).toHaveCount(0);
  await fits(page);

  // Cancel: Health again, the alarm standing.
  await cancel.click();
  await expect(page.getByTestId("health")).toBeVisible();
  expect(await alarmIds(page)).toEqual([id]);
  await expect(line).toHaveAttribute("data-alarms", "1");

  // The control again, and a link pasted there: the question, Replace, the code, and hera's audit served as it stands.
  await expect(pair).toBeEnabled();
  await pair.click();
  await expect(field).toBeVisible();
  await serveHerasOwn();
  const pairing = startPair(uniqueName("again"));
  try {
    await field.fill(await pairing.link());
    await field.press("Enter");
    await expect(page.getByTestId("pair-question")).toHaveText("Replace this browser's pairing?");
    await page.getByTestId("pair-replace").click();
    const code = await pairCode(page);
    expect(await pairing.shown(), "the terminal's comparison code is the page's").toBe(code);
    const paired = await pairing.confirm();
    noteDevice(fresh, paired);
    expect(paired).not.toBe(deviceId);

    // The page is the new device, live, with no alarm: the browser's stores were emptied at the pairing's commit.
    await page.getByTestId("nav-health").click({ timeout: LIVE_WAIT_MS });
    await expect.poll(() => shownDeviceId(page), { message: "the page runs as the device that the terminal printed", timeout: LIVE_WAIT_MS }).toBe(paired);
    await expect(line).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
    expect(await alarmIds(page)).toEqual([]);
    await expect(line).toHaveAttribute("data-alarms", "0");
    // And it starts clean: the first sync that the new device's engine made asked hera's audit from record 0.
    const [first] = (await syncs()).filter((sync) => sync.signer === paired && sync.limit !== "1");
    expect(first?.auditAfter, "the audit_after of the new device's first sync").toBe("0");
  } finally {
    pairing.kill();
  }
  // The refusals of the questions asked while hera waited; once the page is live it is refused nothing.
  takeLines(guard, FORBIDDEN_LINE);
});

// The fixture's scanner has made a pass, as Health says: the row of its last pass holds a time. A case that compares
// two readings of what hera serves begins after it. Run first on a new gateway, it would else take its first reading
// of a fleet half read, and take what the scanner's first pass brings, the fleet's items in the navigation's count
// and in the hosts' rows, for a change of its own making (seen 2026-12-04 on webkit-phone, one run in six of the last
// case alone on a new gateway). The page is live here, and Health draws the pass as its frame arrives.
async function scannerHasPassed(page: Page): Promise<void> {
  await expect(page.locator('[data-testid="health-section"][data-section="scanner"] [data-row="last_pass"] [data-testid="health-value"]'), "the time of the scanner's last pass")
    .toHaveText(/^[0-9]{1,2}:[0-9]{2}:[0-9]{2}$/, { timeout: ALARM_WAIT_MS });
}

// No row of Health moves a button of Health (John's rule of the button under his cursor; the design, section 8: no
// control moves under a finger but by a drawing of its own list). Health's sections are hera's snapshot as it is
// now, and their rows come and go with it: the scanner's `Hosts reached` and `Hosts failed` each stand only while
// the list names a host, a path stands only while it is paused, a host and a source only while hera lists it, and a
// value takes the lines its words need. `Review router` stood at the foot of the router copy's section, the sixth,
// under all of them: a host that did not answer one pass moved it down by a row, and the host's answer moved it up
// again, under a finger that had come to it. It was seen first as one run in seven of the next case on webkit-phone,
// where the fixture gateway's scanner ended its first pass between two readings and `Hosts reached` came. It stands
// in the head now, in the row of Health's own controls, over the alarms and every section, where Reload comes
// beside it. Held here with the scanner's two lists staged on the answer of the page's own sync, the page kept from
// its stream: with both empty, with a host in each, and with both empty again, the sections under the scanner's
// stand lower and higher by the two rows, and no button of Health is anywhere but where it stood.
test("theRowsThatComeAndGoInHealthMoveNoButtonOfIt", async ({ page }) => {
  test.setTimeout(HEALTH_TEST_MS);
  await openStream(page);
  await openHealth(page);
  await scannerHasPassed(page);
  const line = page.getByTestId("freshness"), sections = page.locator('[data-testid="health-section"]');
  const BUTTONS = '[data-testid="health"] button';
  // The rows of the scanner's section, by their keys; and where the top of each section stands, by its key.
  const scannerRows = (): Promise<string[]> => page.locator('[data-testid="health-section"][data-section="scanner"] [data-testid="health-row"]')
    .evaluateAll((rows) => rows.map((row) => row.getAttribute("data-row") ?? ""));
  const tops = async (): Promise<Record<string, number>> => Object.fromEntries(await sections.evaluateAll((found) => found.map((one) => [one.getAttribute("data-section") ?? "", one.getBoundingClientRect().top])));
  const syncedAnew = async (): Promise<void> => {
    await setVisibility(page, "hidden");
    await expect(line).toHaveAttribute("data-state", "hidden");
    await setVisibility(page, "visible");
    await expect(line, "the page syncs, and does not hear its stream").toHaveText(/^Offline \u00B7 last synced /, { timeout: LIVE_WAIT_MS });
  };
  await expect(sections.first()).toBeVisible();
  const stage = await unheardFreshness(page);
  // The hosts the scanner is said to have reached and to have failed, from the next sync on.
  let hosts: { hosts_ok: string[]; hosts_failed: string[] } = { hosts_ok: [], hosts_failed: [] };
  const endHosts = await alter(page, SYNCS, (answer) => {
    const sync = objectOf(answer), health = objectOf(sync["health"]);
    return { ...sync, health: { ...health, scanner: { ...objectOf(health["scanner"]), ...hosts } } };
  });
  try {
    // A scanner that names no host: its section has neither row.
    await syncedAnew();
    await expect.poll(scannerRows, { timeout: LIVE_WAIT_MS }).toEqual(["last_pass", "ok", "silent", "missed_menus"]);
    const bare = await standsAtRest(page, BUTTONS), bareTops = await tops();
    expect(Object.keys(bare.boxes), "Review router is one of Health's buttons, of " + JSON.stringify(bare.boxes)).toContain("review-open");

    // A host in each list: both rows come, every section under the scanner's stands lower by them, and no button moved.
    hosts = { hosts_ok: ["hera"], hosts_failed: ["dev-remote"] };
    await syncedAnew();
    await expect.poll(scannerRows, { timeout: LIVE_WAIT_MS }).toEqual(["last_pass", "ok", "silent", "reached", "failed", "missed_menus"]);
    const full = await standsAtRest(page, BUTTONS), fullTops = await tops();
    expect((fullTops["router"] ?? Number.NaN) - (bareTops["router"] ?? Number.NaN), "how much lower the router copy's section stands under the two rows, from " + JSON.stringify(bareTops)).toBeGreaterThan(40);
    expect(movedSince(bare, full), "the buttons that moved as the scanner's rows came, from " + JSON.stringify(bare.boxes)).toEqual([]);

    // Both lists empty again: the rows go, the sections are where they stood, and no button moved.
    hosts = { hosts_ok: [], hosts_failed: [] };
    await syncedAnew();
    await expect.poll(scannerRows, { timeout: LIVE_WAIT_MS }).toEqual(["last_pass", "ok", "silent", "missed_menus"]);
    expect(movedSince(full, await standsAtRest(page, BUTTONS)), "the buttons that moved as the scanner's rows went, from " + JSON.stringify(full.boxes)).toEqual([]);
    expect(await tops(), "the sections, with the rows gone").toEqual(bareTops);
    // Every button of Health stands over every section: nothing of hera's snapshot is drawn above one.
    const [, reviewTop = Number.NaN, , reviewTall = Number.NaN] = bare.boxes["review-open"] ?? [];
    expect(Math.min(...Object.values(bareTops)), "the top of the first section, under Review router at " + JSON.stringify(bare.boxes["review-open"])).toBeGreaterThanOrEqual(reviewTop + reviewTall);
  } finally {
    await endHosts();
    await stage.end();
  }
});

// C10.1 `unread_sessions`: the sessions whose own questions hera cannot read now, which only Health says. The block
// stands while the list names one and not otherwise; it is the last section, so that its coming and its going move
// no button of Health; and nothing of it reaches the navigation's counts or the alarms. While it stands the screen
// is a view of the fleet: in an opening that never showed the Fleet, a session that the fleet lists comes to stand
// under its title, and one that it does not list stays under its id. The title comes in the id's place while John
// reads, so the label is one line, cut with an ellipsis, and its row is where it was and as tall: held here with
// the fleet's answer kept back until the row has been measured under the id, and with a title far longer than a
// line, which the test gives dev-prose in that answer.
test("theSessionsHeraCannotReadStandLastUnderTheirTitlesAndMoveNoButton", async ({ page, profile }) => {
  test.setTimeout(HEALTH_TEST_MS);
  const seen = watch(profile.context);
  noteFleet(page);
  // A new document, which has shown no Fleet; and Health with no such session reads none.
  await openStream(page);
  await openHealth(page);
  const fleetAsked = (): number => seen.paths("GET").filter((path) => path === "/v1/fleet").length;
  const UNLISTED = "0f0f0f0f-1790000000", LATER = "1e1e1e1e-1790000001", DRAFTING = "2d2d2d2d-1790000002", LONG = PROSE + " and the rest of a title that is far longer than any line of a row ".repeat(3).trimEnd();
  const line = page.getByTestId("freshness"), sections = page.locator('[data-testid="health-section"]');
  const block = page.locator('[data-testid="health-section"][data-section="unread_sessions"]'), rows = block.getByTestId("health-row");
  const BUTTONS = '[data-testid="health"] button';
  // What the navigation counts and how many alarms the line names.
  const counted = async (): Promise<unknown> => [await page.locator('[data-testid^="nav-badge-"]').allTextContents(), await line.getAttribute("data-alarms")];
  // Where each row of the block stands and how tall it and its label are drawn.
  const rowsStand = (): Promise<number[][]> => rows.evaluateAll((found) => found.map((row) => {
    const at = row.getBoundingClientRect();
    return [at.left, at.top, at.width, at.height, row.querySelector('[data-testid="health-label"]')?.getBoundingClientRect().height ?? 0];
  }));
  // The page syncs anew, put away and shown again, and does not hear its stream.
  const syncedAnew = async (): Promise<void> => {
    await setVisibility(page, "hidden");
    await expect(line).toHaveAttribute("data-state", "hidden");
    await setVisibility(page, "visible");
    await expect(line, "the page syncs, and does not hear its stream").toHaveText(/^Offline \u00B7 last synced /, { timeout: LIVE_WAIT_MS });
  };
  // The gateway of this tree serves no list: no block.
  await expect(sections.first()).toBeVisible();
  await expect(block).toHaveCount(0);
  // The fleet has been read: what the navigation counts from here on is hera's count of a fleet at rest.
  await scannerHasPassed(page);

  const stage = await unheardFreshness(page);
  // The sessions that the staged list names, by the time of the sync that carries it.
  let listed: (at: unknown) => unknown[] = () => [];
  let endList: (() => Promise<void>) | null = null, endFleet: (() => Promise<void>) | null = null;
  let giveFleet: () => void = () => undefined;
  const fleetGiven = new Promise<void>((go) => {
    giveFleet = go;
  });
  try {
    // Every sync from here on carries the counts of the first: a chat that comes back with its reply meanwhile, that of
    // an earlier case's answer say, is not this block's doing.
    let counts: unknown = null;
    endList = await alter(page, SYNCS, (answer) => {
      const sync = objectOf(answer);
      counts ??= sync["counts"];
      return { ...sync, counts, health: { ...objectOf(sync["health"]), unread_sessions: listed(sync["server_time"]) } };
    });
    await syncedAnew();
    const without = await standsAtRest(page, BUTTONS), countedWithout = await counted();
    expect(Object.keys(without.boxes), "Review router is one of Health's buttons, of " + JSON.stringify(without.boxes)).toContain("review-open");
    await expect(block).toHaveCount(0);
    expect(fleetAsked(), "the reads of the fleet by a Health that names no session").toBe(0);

    // One that the fleet does not list, with no record: the block comes, the screen is a view of the fleet, and the snapshot is read.
    listed = (at) => [{ session_id: UNLISTED, host: "hera", cause: "no_record", since: at }];
    await syncedAnew();
    await expect(block).toHaveCount(1, { timeout: LIVE_WAIT_MS });
    await expect(sections.last(), "the block is the last section").toHaveAttribute("data-section", "unread_sessions");
    await expect(block.getByTestId("health-section-title")).toHaveText("Sessions whose questions hera cannot read");
    await expect.poll(() => seen.responses("GET", "/v1/fleet").length, { message: "Health, naming a session, has the fleet read", timeout: LIVE_WAIT_MS }).toBeGreaterThan(0);
    const prose = (await lastFleet(page)).sessions.find((one) => one.title === PROSE);
    if (prose === undefined) throw new Error("the fleet lists no " + PROSE);
    // The fleet does not list it: it stays under its id.
    await expect(rows.getByTestId("health-label")).toHaveText([UNLISTED]);

    // From now on the fleet's answer is kept back until `giveFleet`, and gives dev-prose the long title.
    endFleet = await alter(page, "**/v1/fleet", async (answer) => {
      await fleetGiven;
      const fleet = objectOf(answer), sessions = fleet["sessions"];
      return { ...fleet, sessions: Array.isArray(sessions) ? sessions.map((one: unknown) => (objectOf(one)["id"] === prose.id ? { ...objectOf(one), title: LONG } : one)) : sessions };
    });
    // Four that hera cannot read: dev-prose, whose host did not answer; the one with no record; one whose cause this
    // page does not know, with no time; and one whose record she read, whose goal draft's dialog she cannot read on its
    // screen (C8.23's `dialog_unread`). The page was put away, so it holds no fleet: each is under its id.
    listed = (at) => [
      { session_id: prose.id, host: prose.host, cause: "host_unread", since: at },
      { session_id: UNLISTED, host: "hera", cause: "no_record", since: at },
      { session_id: LATER, host: "hera", cause: "a-cause-of-later", since: null },
      { session_id: DRAFTING, host: "hera", cause: "dialog_unread", since: at },
    ];
    await syncedAnew();
    await expect(rows).toHaveCount(4, { timeout: LIVE_WAIT_MS });
    await expect(rows.getByTestId("health-label")).toHaveText([prose.id, UNLISTED, LATER, DRAFTING]);
    await expect(rows.nth(0).getByTestId("health-value")).toHaveText(new RegExp("^" + prose.host + " \u00B7 its host did not answer: look at its terminal \u00B7 since [0-9]{1,2}:[0-9]{2}$"));
    await expect(rows.nth(1).getByTestId("health-value")).toHaveText(/^hera \u00B7 hera finds no record of its conversation: look at its terminal \u00B7 since [0-9]{1,2}:[0-9]{2}$/);
    await expect(rows.nth(2).getByTestId("health-value")).toHaveText("hera \u00B7 its record could not be read: look at its terminal");
    // The draft's line says that it is the dialog that could not be read, never the record, and where the draft is answered; and it is whole on
    // the screen, on as many lines as it needs, cut nowhere.
    const drafting = rows.nth(3).getByTestId("health-value");
    await expect(drafting).toHaveText(/^hera \u00B7 its dialog could not be read: answer at the terminal \u00B7 since [0-9]{1,2}:[0-9]{2}$/);
    expect(await drafting.evaluate((value) => [value.scrollWidth <= value.clientWidth, getComputedStyle(value).textOverflow]), "the draft's line is not cut")
      .toEqual([true, "clip"]);
    // Nothing in it takes a press; its coming moved no button of Health; and it counts nowhere.
    await expect(block.locator("button, a, input, [role='button']")).toHaveCount(0);
    const underIds = await standsAtRest(page, BUTTONS), rowsUnderIds = await rowsStand();
    expect(movedSince(without, underIds), "the buttons that moved as the block came, from " + JSON.stringify(without.boxes)).toEqual([]);
    expect(await counted(), "the navigation's counts and the alarms, with the block").toEqual(countedWithout);

    // The fleet's answer arrives: dev-prose is under its title, whole in the document and cut on the screen, on the
    // one line its id had; every row is where it was and as tall, and no button moved.
    giveFleet();
    const name = rows.nth(0).getByTestId("health-label");
    await expect(rows.getByTestId("health-label")).toHaveText([LONG, UNLISTED, LATER, DRAFTING], { timeout: LIVE_WAIT_MS });
    expect(await name.evaluate((label) => [label.scrollWidth > label.clientWidth, getComputedStyle(label).textOverflow, getComputedStyle(label).whiteSpace]),
      "the title is longer than its line, and is cut with an ellipsis on one line").toEqual([true, "ellipsis", "nowrap"]);
    const underTitles = await standsAtRest(page, BUTTONS);
    expect(await rowsStand(), "the rows under the title, which stood so under the ids: " + JSON.stringify(rowsUnderIds)).toEqual(rowsUnderIds);
    expect(movedSince(underIds, underTitles), "the buttons that moved as the title came, from " + JSON.stringify(underIds.boxes)).toEqual([]);

    // The list empty again: the block goes, and no button moves.
    await endList();
    endList = null;
    await syncedAnew();
    await expect(block).toHaveCount(0, { timeout: LIVE_WAIT_MS });
    expect(movedSince(underTitles, await standsAtRest(page, BUTTONS)), "the buttons that moved as the block went, from " + JSON.stringify(underTitles.boxes)).toEqual([]);
  } finally {
    giveFleet();
    if (endFleet !== null) await endFleet();
    if (endList !== null) await endList();
    await stage.end();
  }
});
