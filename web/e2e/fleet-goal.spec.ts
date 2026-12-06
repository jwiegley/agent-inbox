// A session's goal on the Fleet (John's word of 2026-12-06, a box: "Goal state on the Fleet screen: show a goal's
// Blocked or Paused state on the Fleet screen's rows too. Today only the summary under an empty Inbox shows it."), in
// a browser against the fixture fleet.
//
// No session of the fixture fleet has a goal, and hera serves `goal: null` for each, so the field is stood in on the
// answer of the page's own read of the fleet, in the wire's form, `goal: { state, since }` (C8.26), on sessions hera
// serves as they are, as e2e/glance.spec.ts stands it in for the summary: one that works whose goal reads blocked,
// one at rest whose goal is paused, one that works whose goal is out of its budget, one in error whose goal is
// paused, one whose goal is active, one whose goal is in a state this build does not know, and dev-menu, which asks
// a question, for the inspector; and, since CC-153, one whose goal is active with a wait scheduled two hours on, one
// whose wait ended 26 hours ago, one in error whose goal waits so, and one whose goal has failed. The test turns the standing-in on and off, so that
// the marks come and go by hera's own next answers.
//
// Where the goal decides how the session reads, by the rule the summary reads too (src/core/side/goal.ts), the row
// keeps its status's own word and bears a mark after its title that says whose word it is: `Goal blocked` in the
// danger's colour, `Goal paused` and `Goal over budget` in the attention's; `Goal failed` in the danger's for a goal
// that has failed, and `Goal waiting` in the attention's for an active goal with a wait scheduled (John's choice of
// 2026-12-06, "Scheduled wait shows yellow"), whose detail says until when it waits, or that the wait has ended. The mark is the row's words, inside the row's one control, which
// says it in its name; a press on it opens the session, as a press anywhere on the row does. Its presence moves
// nothing: with the mark taken out of the row for a moment, the row, its status's word, its control, its title, its
// host and its age each stand where they stood with it, and so does every row under it. And the session's detail
// says its goal on one line, whatever the state, with since when as the look's time; a session with no goal has no
// such line; and from 1,100 wide the inspector says it of the session that asks the selected item.
import type { Locator, Page } from "@playwright/test";
import * as L from "../src/core/lines";
import { INSPECTOR_REST_MS } from "../src/core/side/inspector";
import { expect, LIVE_WAIT_MS, pairIn, test } from "./fixtures";
import { toTheStream } from "./support/appPage";
import { objectOf } from "./support/digest";
import { openForm } from "./support/fleet";
import { openFleet, openSession, restoreFleet, sessionRow } from "./support/fleetPage";
import { uniqueName } from "./support/gateway";
import { alter, middleOf, question, ROW_WAIT_MS, waitedOut } from "./support/page";

// How long the whole case may take: three answers of hera's to the page's own reads of the fleet, 30 s apart at the most, and the screens between.
const GOAL_TEST_MS = 300_000;
// How long hera's next answer to the page's read of the fleet may take to come and be drawn: the read is made every 30 s, and at each frame of the stream.
const NEXT_READ_MS = 75_000;
// The sessions the fixture fleet keeps as they are, by what the test stands in as each one's goal; and when each goal last changed.
const IDLE = "dev-idle", MENU = "dev-menu";
// The sessions whose goal waits by its own schedule, has waited, and has failed: three more that hera lists under her own host.
const WAITS = "dev-stalled", WAITED = "dev-remote-shell", FAILED = "dev-limited";
// A session in error whose goal is active with a wait scheduled: the error is the worse news, and its row bears no mark.
const ERRED = "dev-exited";
const GOALS: Readonly<Record<string, string>> = { "dev-running": "blocked", [IDLE]: "paused", "dev-workflow": "budget_limited", "dev-auth": "paused", "dev-hooklag": "active",
  "dev-doorbell": "something-new", [MENU]: "paused", [WAITS]: "active", [WAITED]: "active", [FAILED]: "failed", [ERRED]: "active" };
const SINCE = "2026-12-04T19:27:00.000Z";
// The waits the test stands in: one until two hours on, with its next look an hour on, and one that ended 26 hours ago, which hera serves
// still, since nothing in a session's record says that a wait's moment has passed (CC-152): the day before the device's own, so that its
// words name the day.
const HOUR_MS = 3_600_000;
const UNTIL = new Date(Math.floor(Date.now() / 60_000) * 60_000 + 2 * HOUR_MS).toISOString(), ENDED = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 26 * HOUR_MS).toISOString();
const WAITING: Readonly<Record<string, { until: string; next_check: string | null }>> = {
  [WAITS]: { until: UNTIL, next_check: new Date(Date.parse(UNTIL) - HOUR_MS).toISOString() }, [WAITED]: { until: ENDED, next_check: null },
  [ERRED]: { until: UNTIL, next_check: null } };
// What each row is to bear: its status's own word, and its goal's mark with its tone, null for none.
const ROWS: Readonly<Record<string, { word: string; mark: [string, string] | null }>> = {
  "dev-running": { word: "Working", mark: ["Goal blocked", "danger"] }, [IDLE]: { word: "Idle", mark: ["Goal paused", "attention"] },
  "dev-workflow": { word: "Working", mark: ["Goal over budget", "attention"] }, "dev-auth": { word: "Error", mark: null },
  "dev-hooklag": { word: "Working", mark: null }, "dev-doorbell": { word: "Idle", mark: null }, [ERRED]: { word: "Error", mark: null },
};
// And of the three whose status the test reads off the page as hera serves it: each one's mark.
const MORE: Readonly<Record<string, [string, string]>> = { [WAITS]: ["Goal waiting", "attention"], [WAITED]: ["Goal waiting", "attention"], [FAILED]: ["Goal failed", "danger"] };
// How far a box may stand from where it stood and still be the same box, in CSS pixels.
const SAME_PX = 0.5;

// In the page: the computed colour of the token `name`.
function tokenColour(name: string): string {
  const probe = document.createElement("span");
  probe.style.color = "var(" + name + ")";
  document.body.append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}

// In the page: where each part of every session's row of the Fleet's list stands, by the row's session and the part's name.
function placesInPage(): Record<string, number[]> {
  const places: Record<string, number[]> = {};
  for (const row of document.querySelectorAll('[data-testid="session-row"]')) {
    const session = row.getAttribute("data-session") ?? "";
    const note = (part: string, el: Element | null): void => {
      if (el === null) return;
      const box = el.getBoundingClientRect();
      places[session + " " + part] = [box.left, box.top, box.width, box.height];
    };
    note("row", row);
    for (const part of ["session-word", "row-open", "session-host", "session-age", "session-mark", "session-reason"]) note(part, row.querySelector('[data-testid="' + part + '"]'));
    // The title's place is where it begins and how tall it is: its width is what gives way to the mark.
    const title = row.querySelector('[data-testid="session-title"]')?.getBoundingClientRect();
    if (title !== undefined) places[session + " title"] = [title.left, title.top, 0, title.height];
  }
  return places;
}

// What of `before` stands elsewhere in `after`, or is gone, each said by its name.
function moved(before: Record<string, number[]>, after: Record<string, number[]>): string[] {
  return Object.entries(before).flatMap(([name, was]) => {
    const now = after[name];
    if (now === undefined) return [name + ": gone"];
    return was.every((value, at) => Math.abs(value - (now[at] ?? Number.NaN)) <= SAME_PX) ? [] : [name + ": " + JSON.stringify(was) + " -> " + JSON.stringify(now)];
  });
}

// The mark of the row of the session `title`.
const markOf = (page: Page, title: string): Locator => sessionRow(page, title).getByTestId("session-goal");

test("aGoalThatDecidesIsMarkedOnItsSessionsRowOfTheFleetBesideTheStatusAndSaidInItsDetail", async ({ fresh }, info) => {
  test.setTimeout(GOAL_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  openForm(MENU);
  const { page } = await pairIn(fresh, uniqueName("goal"));
  // Whether the goals stand in hera's answers; and whether the wait of WAITS does, which hera serves none of while its check runs (CC-152).
  const standing = { in: false, wait: true };
  const endFleet = await alter(page, "**/v1/fleet*", (json) => {
    const fleet = objectOf(json);
    if (!standing.in) return fleet;
    return { ...fleet, sessions: (Array.isArray(fleet["sessions"]) ? fleet["sessions"] as unknown[] : []).map((one) => {
      const state = GOALS[String(objectOf(one)["title"])];
      const title = String(objectOf(one)["title"]);
      return state === undefined ? one : { ...objectOf(one), goal: { state, since: SINCE, wait: title === WAITS && !standing.wait ? null : WAITING[title] ?? null } };
    }) };
  });
  try {
    restoreFleet();
    await openFleet(page);
    // As hera serves them: each row has its status's word, and no row a goal's mark.
    for (const [title, wanted] of Object.entries(ROWS)) await expect(sessionRow(page, title).getByTestId("session-word"), title).toHaveText(wanted.word, { timeout: NEXT_READ_MS });
    await expect(page.getByTestId("session-goal")).toHaveCount(0);
    // The three more: each has a row, whose status's word is read as hera serves it, and is held to it from here on.
    const rows: Record<string, { word: string; mark: [string, string] | null }> = { ...ROWS };
    for (const [title, mark] of Object.entries(MORE)) {
      await expect(sessionRow(page, title), "the row of " + title).toBeVisible({ timeout: NEXT_READ_MS });
      rows[title] = { word: (await sessionRow(page, title).getByTestId("session-word").textContent()) ?? "", mark };
      expect(rows[title]?.word, "the status's word of " + title).not.toBe("");
    }

    // The goals stand in from hera's next answer: the marks come, on the rows whose goal decides and on no other.
    standing.in = true;
    await expect(markOf(page, "dev-running"), "the mark comes with hera's next answer").toHaveText("Goal blocked", { timeout: NEXT_READ_MS });
    for (const [title, wanted] of Object.entries(rows)) {
      const row = sessionRow(page, title), mark = row.getByTestId("session-goal");
      await expect(row.getByTestId("session-word"), title + " keeps its status's own word").toHaveText(wanted.word);
      if (wanted.mark === null) {
        await expect(mark, title + " bears no mark").toHaveCount(0);
        continue;
      }
      const [word, tone] = wanted.mark;
      await expect(mark, title).toHaveText(word);
      await expect(mark).toHaveAttribute("data-tone", tone);
      await expect(mark).toBeVisible();
      expect(await mark.evaluate((el) => getComputedStyle(el).color), title + ": the mark's colour is its tone's").toBe(await page.evaluate(tokenColour, "--" + tone));
      // The row's one control holds it and says it; the mark is no control, and no stop of the keyboard.
      const control = row.getByTestId("row-open");
      expect(await mark.evaluate((el) => [el.closest('[data-testid="row-open"]') !== null, el.tagName, el.hasAttribute("tabindex"), el.hasAttribute("role"), el.querySelector("button, a") === null]))
        .toEqual([true, "SPAN", false, false, true]);
      expect((await control.getAttribute("aria-label")) ?? "", title + ": the control's name").toContain(", " + word + ", " + title + ",");
      expect(await row.locator("button").count(), title + ": the row's controls").toBe(1);
      // On the title's own line, after the title, whole and inside the window.
      const laid = await row.evaluate((el) => {
        const box = (id: string): DOMRect => (el.querySelector('[data-testid="' + id + '"]') ?? el).getBoundingClientRect();
        const goal = el.querySelector('[data-testid="session-goal"]');
        const mark = box("session-goal"), name = box("session-title");
        return { after: mark.left >= name.right - 0.5, oneLine: Math.max(mark.top, name.top) < Math.min(mark.bottom, name.bottom), inside: mark.right <= document.documentElement.clientWidth + 0.5,
          whole: goal !== null && goal.scrollWidth <= goal.clientWidth + 1, pageOver: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
      expect(laid, title + ": the mark stands after the title on its line, whole, inside the window").toEqual({ after: true, oneLine: true, inside: true, whole: true, pageOver: 0 });
    }

    // The mark's presence moves nothing: with each mark taken out of its row for a moment, every part of every row stands where it stood with it.
    await sessionRow(page, "dev-running").scrollIntoViewIfNeeded();
    const withMarks = await page.evaluate(placesInPage);
    expect(Object.keys(withMarks).filter((name) => name.endsWith(" row")).length, "the rows measured").toBeGreaterThanOrEqual(Object.keys(rows).length);
    const without = await page.evaluate((places) => {
      const marks = [...document.querySelectorAll<HTMLElement>('[data-testid="session-goal"]')];
      for (const mark of marks) mark.style.display = "none";
      // The measure is made inside the one call, before the page draws again.
      const measured = (new Function("return (" + places + ")()") as () => Record<string, number[]>)();
      for (const mark of marks) mark.style.display = "";
      return measured;
    }, placesInPage.toString());
    expect(moved(withMarks, without), "what stands elsewhere without the marks").toEqual([]);

    // A wait goes and comes by hera's own answers: she serves none while a wait's check runs, and the wait again once the agent declares
    // it (CC-152), so a row's mark may go and come back within minutes. With the pointer at rest on that row's control: the mark goes, the
    // row's status's word stands, the same control is under the pointer, and no row, control, word, title or host of the list stands
    // elsewhere; and so again when the mark comes back. (A row's age is left out: its words are the clock's and change by themselves.)
    const comesAndGoes = sessionRow(page, WAITS);
    await comesAndGoes.scrollIntoViewIfNeeded();
    const under = await middleOf(comesAndGoes.getByTestId("row-open"));
    if (!phone) await page.mouse.move(under.x, under.y);
    const pointed = (): Promise<string | null> => page.evaluate(({ x, y }) => {
      const control = document.elementFromPoint(x, y)?.closest('[data-testid="row-open"]') ?? null;
      return control === null ? null : control.closest('[data-testid="session-row"]')?.getAttribute("data-session") ?? null;
    }, under);
    const still = (places: Record<string, number[]>): Record<string, number[]> => Object.fromEntries(Object.entries(places).filter(([name]) => !name.endsWith(" session-age")));
    const waiting = still(await page.evaluate(placesInPage)), waiter = await comesAndGoes.getAttribute("data-session");
    expect(await pointed(), "the control under the pointer is the waiting row's").toBe(waiter);
    standing.wait = false;
    await expect(markOf(page, WAITS), "the mark goes with hera's next answer, which serves no wait").toHaveCount(0, { timeout: NEXT_READ_MS });
    await expect(comesAndGoes.getByTestId("session-word")).toHaveText(rows[WAITS]?.word ?? "");
    await expect(markOf(page, WAITED), "another row's mark stands").toHaveText("Goal waiting");
    expect(moved(waiting, still(await page.evaluate(placesInPage))), "what stands elsewhere once the wait's mark has gone").toEqual([]);
    expect(await pointed(), "the control under the pointer, the mark gone").toBe(waiter);
    standing.wait = true;
    await expect(markOf(page, WAITS), "the mark comes back with the wait").toHaveText("Goal waiting", { timeout: NEXT_READ_MS });
    expect(moved(waiting, still(await page.evaluate(placesInPage))), "what stands elsewhere once the wait's mark is back").toEqual([]);
    expect(await pointed(), "the control under the pointer, the mark back").toBe(waiter);

    // A press on the mark is a press on its row: the session's detail opens, and says the goal on one line.
    const zone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
    const since = " " + L.since(L.dated(Date.parse(SINCE), Date.now(), zone, false));
    const detail = page.getByTestId("session-detail"), goal = page.getByTestId("detail-goal");
    const id = (await sessionRow(page, "dev-running").getAttribute("data-session")) ?? "";
    await markOf(page, "dev-running").click();
    await expect(detail).toHaveAttribute("data-session", id);
    await expect(goal).toHaveText("Goal: Blocked" + since);
    await expect(goal.getByTestId("detail-goal-word")).toHaveAttribute("data-tone", "danger");
    await expect(goal.getByTestId("detail-goal-since")).toHaveAttribute("datetime", SINCE);
    expect(await goal.getByTestId("detail-goal-since").evaluate((el) => el.tagName)).toBe("TIME");
    expect(await goal.locator("button, a, input, [tabindex], [role]").count(), "the goal's line has no control").toBe(0);
    // Under the status's word and reason, which stand as they stood.
    await expect(page.getByTestId("detail-word")).toHaveText("Working");
    expect(await page.getByTestId("detail-head").evaluate((head) => [...head.children].map((child) => child.getAttribute("data-testid") ?? child.className).slice(0, 2)))
      .toEqual(["side-status", "detail-goal"]);
    if (phone) await page.getByTestId("detail-back").click();

    // Every state the wire may send is said by its word; a state this build does not know as sent; and a session with no goal has no such line.
    const said: [string, string, string | null][] = [[IDLE, "Paused", "attention"], ["dev-workflow", "Budget limited", "attention"], ["dev-auth", "Paused", "attention"],
      ["dev-hooklag", "Active", null], ["dev-doorbell", "something-new", null], [FAILED, "Failed", "danger"]];
    for (const [title, word, tone] of said) {
      await openSession(page, title);
      await expect(goal, title).toHaveText("Goal: " + word + since);
      await expect(page.getByTestId("detail-goal-wait"), title + " says no wait").toHaveCount(0);
      if (tone === null) await expect(goal.getByTestId("detail-goal-word"), title).not.toHaveAttribute("data-tone", /./);
      else await expect(goal.getByTestId("detail-goal-word"), title).toHaveAttribute("data-tone", tone);
      if (phone) await page.getByTestId("detail-back").click();
    }
    // An active goal with a wait scheduled says until when it waits, in since when's place, as the look's time of that moment; and one whose
    // wait is past, which hera serves still, that the wait has ended, with its day, which is not the device's own. Each in the attention's
    // tone, as its row's mark.
    const now = Date.now();
    for (const [title, until, words] of [[WAITS, UNTIL, L.goalWaitingUntil(L.dated(Date.parse(UNTIL), now, zone, false))], [WAITED, ENDED, L.goalWaitEnded(L.dated(Date.parse(ENDED), now, zone, false))],
      [ERRED, UNTIL, L.goalWaitingUntil(L.dated(Date.parse(UNTIL), now, zone, false))]] as const) {
      await openSession(page, title);
      await expect(goal, title).toHaveText("Goal: Active, " + words);
      if (title === WAITED) expect(words, "a wait that ended on another day names the day").toMatch(/^wait ended \d{1,2} [A-Z][a-z]{2} \d{2}:\d{2}$/);
      await expect(goal.getByTestId("detail-goal-word"), title).toHaveAttribute("data-tone", "attention");
      const wait = goal.getByTestId("detail-goal-wait");
      await expect(wait).toHaveAttribute("datetime", until);
      expect(await wait.evaluate((el) => el.tagName)).toBe("TIME");
      await expect(goal.getByTestId("detail-goal-since"), title + " says no since").toHaveCount(0);
      // The comma is the text's, and is not drawn beside the word's tag: it takes no room on the line.
      expect(await goal.locator(".vh").evaluate((el) => [el.textContent, el.getBoundingClientRect().width <= 1])).toEqual([",", true]);
      if (phone) await page.getByTestId("detail-back").click();
    }
    const plain = page.getByTestId("session-row").filter({ hasNot: page.getByTestId("session-goal") })
      .filter({ hasNot: page.getByTestId("session-title").and(page.getByText(new RegExp("^(" + Object.keys(GOALS).join("|") + ")$"))) }).first();
    const other = (await plain.getByTestId("session-title").textContent()) ?? "";
    expect(Object.keys(GOALS), "a session the test stood no goal in for").not.toContain(other);
    await openSession(page, other);
    await expect(page.getByTestId("detail-word").or(page.getByTestId("detail-reason")).first()).toBeVisible();
    await expect(goal, other + " has no goal, and its detail no line of one").toHaveCount(0);
    if (phone) await page.getByTestId("detail-back").click();

    // From 1,100 wide the inspector says it of the session that asks the selected item: dev-menu, whose question stands in the Inbox.
    if (!phone) {
      await toTheStream(page);
      await expect(question(page, MENU)).toBeVisible({ timeout: ROW_WAIT_MS });
      await question(page, MENU).getByTestId("row-open").click({ position: { x: 8, y: 8 } });
      await expect(page.getByTestId("item")).toBeVisible();
      if ((await page.getByTestId("inspector").count()) === 0) await page.getByTestId("inspector-toggle").click();
      await expect(page.getByTestId("inspector")).toBeVisible();
      await waitedOut(page, INSPECTOR_REST_MS);
      await expect(page.getByTestId("inspector-goal")).toHaveText("Goal: Paused" + since, { timeout: LIVE_WAIT_MS });
      await expect(page.getByTestId("inspector-goal-word")).toHaveAttribute("data-tone", "attention");
      await page.getByTestId("inspector-toggle").click();
      await expect(page.getByTestId("inspector")).toHaveCount(0);
      await page.getByTestId("nav-fleet").click();
    }

    // hera's answers carry no goal again: the marks go, and each row has its status's word still.
    await expect(markOf(page, "dev-running")).toHaveText("Goal blocked", { timeout: NEXT_READ_MS });
    standing.in = false;
    await expect(page.getByTestId("session-goal"), "the marks go with hera's next answer").toHaveCount(0, { timeout: NEXT_READ_MS });
    for (const [title, wanted] of Object.entries(rows)) await expect(sessionRow(page, title).getByTestId("session-word"), title).toHaveText(wanted.word);
  } finally {
    await endFleet();
  }
});
