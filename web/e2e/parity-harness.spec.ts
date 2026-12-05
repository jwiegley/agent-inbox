// The proof of what the parity pass's cases need of a page beyond the earlier
// harness, in the four projects (support/parity.ts, and what support/fleet.ts
// and support/page.ts gained for it): a refusal of hera's own staged for a
// call and lifted; an answer held back on its way to hera and let go; a call
// answered by the test alone, of which hera hears nothing; dev-menu's form
// and its menu of seven opened and settled back to its own menu; thirty rows
// in the stream's list; a send lost at a proxy, which the page keeps to send
// again where a refusal would end it; a fault of the page's own raised while
// hera is heard; and the two surveys of a screen's controls, each held to a
// fault planted for it, so that a survey which finds nothing fails here, and
// the survey of the Tab stops held besides to a list longer than any number
// of presses, with one control in it that Tab cannot reach.
//
// A route of this file's helpers stands on the page's whole context, and the
// worker's profile outlives the test: each is ended in a `finally`. So is
// the hold of 0 under which two of the tests answer: the record of the
// worker's profile is written back as the test found it (underNoHold), and
// the file's last test holds the profile to that.
import type { Page, Request, Response } from "@playwright/test";
import { queued } from "../src/core/lines";
import { expect, LIVE_WAIT_MS, paced, pairIn, takeLines, test } from "./fixtures";
import { syncNow } from "./support/appPage";
import { readEnv } from "./support/env";
import { answerMenuInThePane, menuOf, openForm, paneHolds, settleMenu, STRICT_TAKEN } from "./support/fleet";
import { openFleet } from "./support/fleetPage";
import { uniqueName } from "./support/gateway";
import {
  keptHold, live, longStream, member, openItem, openStream, option, outbox, RECORDED_WAIT_MS, ROW_WAIT_MS, setHold, watch, WRITE_WAIT_MS, writeHold,
} from "./support/page";
import type { Watched } from "./support/page";
import { answerFrom, armFaults, holdBack, lose, provokeFault, refuse, tabStops, unnamedControls } from "./support/parity";

// The snapshot's path, and the header that every answer of the run's gateway carries and no answer of a test's route does.
const FLEET_PATH = "/v1/fleet";
const HERAS_HEADER = "content-security-policy";
// hera's line for a host it cannot reach (C11), with its code, as the staged refusal carries them.
const UNREACHABLE = { code: "host_unreachable", reason: "hera unreachable: answer when it is back." };
// The browser's own lines in the console for an answer of 503 and of 502.
const UNAVAILABLE_LINE = "Failed to load resource: the server responded with a status of 503 (Service Unavailable)";
const BAD_GATEWAY_LINE = "Failed to load resource: the server responded with a status of 502 (Bad Gateway)";
// hera's line for an answer that it recorded (C11).
const RECORDED = "\u2713 Recorded";
// For how long an answer is held back before the test looks at what the page shows of it.
const HELD_MS = 1_500;
// How long an answer that the outbox kept has to go again once hera can be reached.
const REPLAY_WAIT_MS = 30_000;
// What dev-menu's form asks first and what its menu of seven asks, and what its own menu asks, as far as its pane has it on one line.
const FORM_ASKS = "Which lanes should the evaluation cover?";
const SEVEN_ASKS = "Which lane should the evaluation run first?";
const MENU_ASKS = "Which policy should be used for this";
// The room of the test of the two forms: a dozen commands of the fleet's, and a second after each Return that settles one.
const FORMS_TEST_MS = 240_000;
// How many rows the long list is given, and how the id of each begins (support/page.ts, longStream).
const ROWS = 30;
const LONG_ROW_IDS = "page:0000000000000000";
// The line of a page that stopped on an error (C11.7), and the page's own report of the fault that the test raised.
const STOPPED = "This page stopped on an error. Reload it.";
const FAULT_REPORT = "page fault (internal): QuotaExceededError";
// What provokeFault says of a page that was loaded before armFaults.
const NOT_ARMED = "armFaults was not called before this page loaded";
// The two controls that the last test plants, by their test ids.
const UNNAMED = "planted-unnamed";
const SKIPPED = "planted-skipped";
// The list that the test of a long round plants: its own test id, how many buttons it holds, which is more than
// any number a round of the survey ever stopped at (400, until the whole run of 2026-11-27 met a list as long), and
// the test id of each.
const PLANTED_LIST = "planted-list";
const LIST_STOPS = 450;
const LIST_STOP = "planted-stop";

// The path of the answer call of the item `id`.
function answerPath(id: string): string {
  return "/v1/items/" + id + "/answer";
}

// The statuses of the answers to the answer call of the item `id`, in order.
function answerStatuses(seen: Watched, id: string): number[] {
  return seen.responses("POST", answerPath(id)).map((answer) => answer.status);
}

// In the page: every line the strip shows from now on, in order, with an
// empty text while it shows none, as outbox.spec.ts records them. The
// function given back reads them.
async function recordStrip(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const seen: string[] = [];
    Reflect.set(window, "e2eStripLines", seen);
    const note = (): void => {
      const line = document.querySelector('[data-testid="strip-line"]')?.textContent ?? "";
      if (seen.at(-1) !== line) seen.push(line);
    };
    new MutationObserver(note).observe(document.body, { subtree: true, childList: true, characterData: true });
    note();
  });
  return () => page.evaluate(() => {
    const seen: unknown = Reflect.get(window, "e2eStripLines");
    return Array.isArray(seen) ? seen.map(String) : [];
  });
}

// The hold that the record of the worker's profile named when the first test of this file that sets one found it:
// null for a record that names none. Nothing until a test of this worker has set a hold.
let found: { hold: number | null } | undefined;

// The worker's page at the stream, live, under no hold, as `openStream(page, 0)` brings it, and the function that
// puts the hold back: the record is written again with the hold it named before, or with none where it named none.
// The worker's profile outlives the test, and a hold of 0 left in its record would stand under every later spec
// that opens the stream with the hold as it finds it: no strip would offer an Undo there, and an answer would
// reach its pane at hera's next tick. Nothing is loaded for the putting back: the test's page is closed after it,
// and the next page of the profile reads the record as it loads. Where the page does not come live under the hold
// of 0, the hold is put back here, before the failure is thrown.
async function underNoHold(page: Page): Promise<() => Promise<void>> {
  await openStream(page);
  const hold = await keptHold(page);
  found ??= { hold };
  const putBack = (): Promise<void> => writeHold(page, hold);
  try {
    await setHold(page, 0);
    await live(page);
  } catch (error) {
    await putBack();
    throw error;
  }
  return putBack;
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("aRefusalIsStagedAndThenLifted", async ({ page, profile, guard }) => {
  const seen = watch(profile.context);
  await openStream(page);
  const refusals = (): unknown[] => seen.responses("GET", FLEET_PATH).filter((answer) => answer.status === 503);
  const lift = await refuse(page, "GET", FLEET_PATH, 503, UNREACHABLE.code, UNREACHABLE.reason);
  try {
    await page.getByTestId("nav-fleet").click();
    // The page received the refusal as hera words one (C0.6): its status, its code and its line.
    await expect.poll(() => refusals()[0], "the answer to the Fleet's read under the staged refusal").toEqual({
      status: 503, json: { error: { code: UNREACHABLE.code, reason: UNREACHABLE.reason, args: {}, retry_after_s: null } },
    });
  } finally {
    await lift();
  }
  // The route ended, the page loaded again reads hera's own snapshot and draws it.
  await paced(page);
  await page.reload();
  await expect(page.getByTestId("fleet-header"), "the Fleet's own line names hera's sessions").toContainText("hera ", { timeout: LIVE_WAIT_MS });
  await expect.poll(() => seen.responses("GET", FLEET_PATH).at(-1)?.status, "the Fleet's read once the refusal was lifted").toBe(200);
  // The browser wrote a line for each refusal that the test staged, and for nothing else.
  expect(takeLines(guard, UNAVAILABLE_LINE), "the browser's lines for the staged refusals").toBe(refusals().length);
});

test("anAnswerIsHeldBackAndThenLetGo", async ({ page, profile }) => {
  openForm("dev-menu");
  const seen = watch(profile.context);
  const putHoldBack = await underNoHold(page);
  try {
    const id = await openItem(page, "dev-menu");
    const held = await holdBack(page, "POST", "/answer");
    try {
      await option(page, "1").click();
      await held.asked;
      // While hera has not been asked, nothing is answered and the strip says nothing of a record.
      await page.waitForTimeout(HELD_MS);
      expect(answerStatuses(seen, id), "the answers to a request that is held back").toEqual([]);
      expect(await page.getByTestId("strip-line").allTextContents()).not.toContain(RECORDED);
    } finally {
      await held.release();
    }
    await expect.poll(() => answerStatuses(seen, id), { message: "hera's answer once the request was let go", timeout: WRITE_WAIT_MS }).toEqual([202]);
    await expect(page.getByTestId("strip-line")).toHaveText(RECORDED, { timeout: RECORDED_WAIT_MS });
    await paneHolds("dev-menu", STRICT_TAKEN);
  } finally {
    await putHoldBack();
  }
});

test("anAnswerIsServedByTheTest", async ({ page, profile }) => {
  const seen = watch(profile.context);
  await openFleet(page);
  const snapshots = (): unknown[] => seen.responses("GET", FLEET_PATH).filter((answer) => answer.status === 200).map((answer) => answer.json);
  await expect.poll(() => snapshots().length, "the snapshots that hera served the page").toBeGreaterThanOrEqual(1);
  const served = snapshots().at(-1);
  expect(member(served, "sessions"), "the snapshot that the test serves again holds hera's sessions").toEqual(expect.any(Array));

  // From here on the test answers the Fleet's read with that body. Of the reads begun under the route, each answer
  // is told by the header that every answer of hera's carries: the test's has none.
  const serve = await answerFrom(page, "GET", FLEET_PATH, served);
  const begun = new Set<Request>(), heras: number[] = [], tests: number[] = [];
  const noteBegun = (request: Request): void => {
    if (request.method() === "GET" && new URL(request.url()).pathname === FLEET_PATH) begun.add(request);
  };
  const noteAnswered = (response: Response): void => {
    if (begun.has(response.request())) (response.headers()[HERAS_HEADER] === undefined ? tests : heras).push(response.status());
  };
  profile.context.on("request", noteBegun);
  profile.context.on("response", noteAnswered);
  try {
    // The page is loaded anew, with no snapshot in its memory: what it draws of the Fleet is the test's body.
    await paced(page);
    await page.goto("/fleet");
    await expect(page.getByTestId("fleet-header"), "the Fleet's own line names hera's sessions").toContainText("hera ", { timeout: LIVE_WAIT_MS });
    await expect.poll(() => tests.length, "the reads of the Fleet that the test answered").toBeGreaterThanOrEqual(1);
    expect(new Set(tests), "what the test answered them").toEqual(new Set([200]));
    expect(heras, "the reads of the Fleet that hera answered under the route").toEqual([]);
  } finally {
    profile.context.off("request", noteBegun);
    profile.context.off("response", noteAnswered);
    await serve();
  }
});

test("theFormAndTheSevenOpenAndSettleBack", async () => {
  test.setTimeout(FORMS_TEST_MS);
  for (const [kind, asks] of [["form", FORM_ASKS], ["seven", SEVEN_ASKS]] as const) {
    // dev-menu's menu, where a test before left one open, is answered in its pane: a fresh one opens only then.
    await answerMenuInThePane();
    menuOf(kind);
    await paneHolds("dev-menu", asks);
    settleMenu();
    await paneHolds("dev-menu", MENU_ASKS);
  }
});

test("thirtyRowsStandInTheList", async ({ fresh }, info) => {
  const { page } = await pairIn(fresh, uniqueName("long"));
  const end = await longStream(page, ROWS);
  try {
    await openStream(page);
    const rows = page.getByTestId("row");
    await expect.poll(() => rows.count(), { message: "the rows of the stream's list", timeout: ROW_WAIT_MS }).toBeGreaterThanOrEqual(ROWS);
    // Thirty of them are the long list's own, by their ids, beside whatever the fleet asks.
    await expect(page.locator('[data-testid="row"][data-item^="' + LONG_ROW_IDS + '"]')).toHaveCount(ROWS);
    const thirtieth = await rows.nth(ROWS - 1).boundingBox(), height = info.project.use.viewport?.height ?? 0;
    expect(height, "the project's viewport has a height").toBeGreaterThan(0);
    expect(thirtieth?.y ?? -1, "where the thirtieth row begins, against the viewport's height").toBeGreaterThanOrEqual(height);
    await expect(rows.nth(ROWS - 1)).not.toBeInViewport();
  } finally {
    await end();
  }
});

test("aSendIsLostAtTheProxyAndNotRefused", async ({ page, profile, guard }) => {
  openForm("dev-menu");
  const seen = watch(profile.context);
  const putHoldBack = await underNoHold(page);
  try {
    const id = await openItem(page, "dev-menu");
    const strip = await recordStrip(page);
    const letThrough = await lose(page, "POST", "/answer");
    try {
      const answer = page.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname === answerPath(id));
      await option(page, "1").click();
      // What the page received is a proxy's word, and no answer of hera's: 502, and a body that is no JSON.
      const lost = await answer, body = await lost.text();
      expect(lost.status()).toBe(502);
      expect(() => { JSON.parse(body); }, "the body of the lost answer parses as JSON").toThrow();
      // The page reads it as a call that was lost: the answer waits in the outbox under the Queued strip, and is not refused.
      await expect.poll(strip, "the strip once the answer was lost").toContain(queued);
      await expect.poll(() => outbox(page), "the outbox keeps the answer").toEqual([expect.objectContaining({ kind: "answer", target: id, key: "1" })]);
    } finally {
      await letThrough();
    }
    // The route ended, the page's next sync has the answer go again, and hera takes it: dev-menu's pane is answered once.
    await syncNow(page);
    await expect.poll(() => answerStatuses(seen, id).at(-1), { message: "the answer goes again, and hera takes it", timeout: REPLAY_WAIT_MS }).toBe(202);
    await paneHolds("dev-menu", STRICT_TAKEN);
    await expect.poll(() => outbox(page), "the outbox once hera has taken the answer").toEqual([]);
    const lostTimes = answerStatuses(seen, id).filter((status) => status === 502).length;
    expect(lostTimes, "the answers that the test's route gave").toBeGreaterThanOrEqual(1);
    expect(takeLines(guard, BAD_GATEWAY_LINE), "the browser's lines for the answers lost at the proxy").toBe(lostTimes);
  } finally {
    await putHoldBack();
  }
});

test("aFaultIsRaisedWhileHeraIsHeard", async ({ page, fresh, guard }) => {
  // The worker's page was loaded before any fault was armed: it is refused, by name.
  await expect(provokeFault(page)).rejects.toThrow(NOT_ARMED);

  await armFaults(fresh);
  const { page: own } = await pairIn(fresh, uniqueName("fault"));
  await openStream(own);
  await provokeFault(own);
  const line = own.getByTestId("freshness");
  await expect(line.locator(".freshness-seg").first()).toHaveText(STOPPED, { timeout: LIVE_WAIT_MS });
  await expect(line).toHaveAttribute("data-state", "live");
  // The guard holds the fault, as the page reported it, and nothing else: the test raised it, and takes it out.
  await expect.poll(() => guard.console, "the page's report of its fault").toEqual([FAULT_REPORT]);
  expect(guard.errors).toEqual([]);
  guard.console.length = 0;
});

test("aControlWithoutANameIsFound", async ({ fresh }, info) => {
  const keyboard = !info.project.name.endsWith("-phone");
  const page = await fresh.newPage();
  await paced(page);
  await page.goto("/");
  await expect(page.getByTestId("unpaired")).toBeVisible();
  // The unpaired screen as built: every control has a name, and Tab reaches each.
  expect(await unnamedControls(page)).toEqual([]);
  if (keyboard) expect((await tabStops(page)).missed).toEqual([]);

  try {
    // A button with no text and no label: the first survey names it, and nothing else.
    await page.evaluate((testid) => {
      const planted = document.createElement("button");
      planted.setAttribute("data-testid", testid);
      document.body.append(planted);
    }, UNNAMED);
    await expect(page.getByTestId(UNNAMED)).toBeVisible();
    const unnamed = await unnamedControls(page);
    expect(unnamed).toHaveLength(1);
    expect(unnamed[0]).toContain(UNNAMED);

    // It is given a name, and a second button stands in a part that is drawn and takes no focus: the second survey names that one, and nothing else.
    await page.evaluate(([named, testid]) => {
      document.querySelector('[data-testid="' + named + '"]')?.setAttribute("aria-label", "Planted");
      const part = document.createElement("div"), skipped = document.createElement("button");
      part.setAttribute("inert", "");
      skipped.setAttribute("data-testid", testid);
      skipped.textContent = "Skipped";
      part.append(skipped);
      document.body.append(part);
    }, [UNNAMED, SKIPPED] as const);
    await expect(page.getByTestId(SKIPPED)).toBeVisible();
    expect(await unnamedControls(page)).toEqual([]);
    if (keyboard) {
      const stops = await tabStops(page);
      expect(stops.missed).toHaveLength(1);
      expect(stops.missed[0]).toContain("Skipped");
      expect(stops.reached.filter((reached) => reached.includes(UNNAMED)), "the named button among the stops that Tab reached").toHaveLength(1);
    }
  } finally {
    await page.evaluate(([named, testid]) => {
      document.querySelector('[data-testid="' + named + '"]')?.remove();
      document.querySelector('[data-testid="' + testid + '"]')?.parentElement?.remove();
    }, [UNNAMED, SKIPPED] as const);
  }
});

// The survey of the Tab stops goes once round whatever the round's length (support/parity.ts, tabStops): a list
// of 450 buttons is planted on the unpaired screen, more than the 400 presses that a round once stopped at, and
// beside it one button in a part that is drawn and takes no focus. The round reaches every button of the list,
// and the one control it names as missed is that button: a survey that stopped short would name the list's last
// buttons with it, and one that stopped for nothing would name none.
test("aRoundOfTabIsAsLongAsItsListAndStillNamesTheControlItCannotReach", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a survey for a project with a keyboard");
  const page = await fresh.newPage();
  await paced(page);
  await page.goto("/");
  await expect(page.getByTestId("unpaired")).toBeVisible();
  try {
    await page.evaluate(([list, stops, stop, skipped]) => {
      const planted = document.createElement("div"), part = document.createElement("div"), out = document.createElement("button");
      planted.setAttribute("data-testid", list);
      for (let number = 1; number <= stops; number += 1) {
        const one = document.createElement("button");
        one.setAttribute("data-testid", stop);
        one.textContent = "Stop " + String(number);
        planted.append(one);
      }
      part.setAttribute("inert", "");
      out.setAttribute("data-testid", skipped);
      out.textContent = "Skipped";
      part.append(out);
      planted.append(part);
      document.body.append(planted);
    }, [PLANTED_LIST, LIST_STOPS, LIST_STOP, SKIPPED] as const);
    await expect(page.getByTestId(LIST_STOP)).toHaveCount(LIST_STOPS);
    await expect(page.getByTestId(SKIPPED)).toBeVisible();
    const stops = await tabStops(page);
    expect(stops.reached.filter((reached) => reached.includes(LIST_STOP)), "the buttons of the list among the stops that Tab reached").toHaveLength(LIST_STOPS);
    expect(stops.missed.map((missed) => (missed.includes(SKIPPED) ? SKIPPED : missed)), "the controls that Tab never reached").toEqual([SKIPPED]);
  } finally {
    await page.evaluate((list) => { document.querySelector('[data-testid="' + list + '"]')?.remove(); }, PLANTED_LIST);
  }
});

// The worker's profile keeps the hold that this file's tests found in it: each test that answered under no hold
// wrote the record back (underNoHold), so the record names the hold it named before the first of them, or none
// where it named none, and a page loaded now reads it so. It stands last in the file, behind every test that sets
// a hold, and is skipped where none of them ran in this worker.
test("theWorkersProfileKeepsTheHoldTheseTestsFound", async ({ page }) => {
  test.skip(found === undefined, "no test of this file set a hold in this worker");
  await openStream(page);
  expect(await keptHold(page), "the hold that the record of the worker's profile names, in seconds").toBe(found?.hold ?? null);
});
