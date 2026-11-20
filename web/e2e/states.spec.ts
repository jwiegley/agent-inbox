// The states of the stream and of the item's screen that the fixture fleet
// cannot reach (the design's sections 8 and 11), in both engines: a form's
// step, a menu of more than four options, the row of a menu of seven, a
// steward that has not read the
// app's labels, an item that needs the pane, and the items of a host that
// cannot be reached. Each is drawn from a wire sample (test/fixtures/wire),
// joined to hera's own answer to the page's syncs on its way to the page
// (`alter`): the request is the page's own, signed, and hera's to judge, and
// the page reads the item as it reads any that a sync brings. hera holds no
// such item, so no test here sends a write for one: what hera would say to an
// answer to a form's step or to a fifth option is judged by no test of this
// run (web/README.md, "The digest, judged by the gateway"). And two states
// that the fleet does reach and no other spec holds: an item that is resolved
// while it is read, and the count of the questions marked read at the end of
// a pass.
//
// A sample is kept by the page that was given it, in its cache, so each test
// of a sample pairs a profile of its own, which is removed with the test. An
// item that a test changes is served under the digest that is that version's
// own, by the client's own function, so that the page's check of the served
// digest holds (C5.1). The samples are items of the host `hera`, which a
// gateway without the fixture fleet reports as out of reach, their rows then
// gathered under its group: so every test here needs the fleet, the tests of
// a sample too.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { fixture } from "../test/support/node";
import { expect, LIVE_WAIT_MS, paced, pairIn, test } from "./fixtures";
import { digestOf, objectOf } from "./support/digest";
import { readEnv } from "./support/env";
import { openForm, paneKeys, paneText, scan } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import {
  ACT_WAIT_MS, alter, answersOf, backToTheStream, HAND_MS, itemWrites, open, openItem, openStream, option, question, RECORDED_WAIT_MS, ROW_START, ROW_WAIT_MS, rowButton,
  rowOf, takeSelectReports, watch,
} from "./support/page";

// Every sync of the page, and every opening of its stream.
const SYNCS = "**/v1/sync*";
const STREAMS = "**/v1/stream*";
// Where an item is read whole: its id follows.
const ITEM_PATH = "/v1/items/";

// The sample `c17-poll`, a menu's routine poll of three options, by its id; and a second item made of it, under an id and a tag of its own.
const POLL = "qna:2b3b5c56de32";
const SECOND = { id: "qna:2b3b5c56de33", tag: "2805c8d5d9dfcc12", router: "2b3b5c56de33" };
// The sample `c17-steward`, whose steward has not read the app's labels, with the line hera gives for it.
const STEWARD = "stq:nix-steward:nix-4";
const NOT_READ = "Answer in the pane or on Discord: the steward has not read the app's label yet";
// The samples `clio-menu` and `clio-notice`, two items of one host.
const CLIO_MENU = "qna:c1c2c3c4c5c6";
const CLIO_NOTICE = "page:00112233445566778899aabbccddeeff";
// The mark hera gives an item that is answered in the pane alone.
const NEEDS_PANE = "Labels differ: answer in the pane.";
// For how long before now the host of the unreachable items has been out of reach.
const DOWN_FOR_MS = 3_600_000;

// What dev-menu's pane asks, and what dev-permission's pane shows while its dialog is open.
const MENU_QUESTION = "Which policy should be used for this evaluation?";
const DIALOG_OPEN = "Do you want to proceed?";
// The test of an item resolved while it is read waits for hera to find the pane answered.
const PANE_TEST_MS = 240_000;

// The wire sample `name` as the JSON object it is, with `over` in place of those members.
function sample(name: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  const read: unknown = JSON.parse(fixture(name));
  return { ...objectOf(read), ...over };
}

// `item` under the digest that is its own, by the client's own function (support/digest.ts).
async function digested(item: Record<string, unknown>): Promise<Record<string, unknown>> {
  return { ...item, display_digest: await digestOf({ item }) };
}

// Six options, keyed 1 to 6, the fifth recommended.
function sixOptions(): Record<string, unknown>[] {
  return ["1", "2", "3", "4", "5", "6"].map((key) => ({ key, label: "Lane " + key, description: null, recommended: key === "5", enabled: true, disabled_reason: null }));
}

// As many options as `count`, keyed from 1, none recommended.
function plainOptions(count: number): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, place) => ({ key: String(place + 1), label: "Lane " + String(place + 1), description: null, recommended: false, enabled: true, disabled_reason: null }));
}

// How far two measures of one length may differ, in CSS pixels.
const SAME_PX = 0.5;
// How long a test looks for a request that must not have gone.
const NOTHING_SENT_MS = 1_500;

// A member of hera's answer that must be a list, or a number.
function listOf(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error("hera's answer holds no list where a test reads one");
  const list: unknown[] = value;
  return list;
}
function numberOf(value: unknown): number {
  if (typeof value !== "number") throw new Error("hera's answer holds no number where a test reads one");
  return value;
}

// A host that cannot be reached, and since when, as a wire time.
interface Down { host: string; since: string }

// From now on `items` are joined to every sync of the page: each as an `item`
// event after hera's own, under a seq above the page's `next`, which is above
// the request's `after`, so that the page keeps it as it keeps any; in its
// snapshot form, without its context (C2.1); and counted in the page's
// `counts` in its run. With `down`, the items are those of a host that cannot
// be reached: the health names the host so, and the counts give it the items.
// And hera, which holds none of them, is not asked for one whole: the read of
// each is answered here, with the item and its context, as hera answers a
// read (C3.2).
async function join(page: Page, items: readonly Record<string, unknown>[], down?: Down): Promise<void> {
  const inRun = (run: string): number => items.filter((item) => item["stream"] === run).length;
  await alter(page, SYNCS, (answer) => {
    const sync = objectOf(answer), next = numberOf(sync["next"]), had = objectOf(sync["counts"]);
    const events = [
      ...listOf(sync["events"]),
      ...items.map((item, place) => ({ seq: next + 1 + place, at: sync["server_time"], type: "item", data: { ...item, seq: next + 1 + place, context: null } })),
    ];
    const counts = { ...had, unread: numberOf(had["unread"]) + items.length, blocking: numberOf(had["blocking"]) + inRun("blocking"), rest: numberOf(had["rest"]) + inRun("rest") };
    // The badge counts the blocking items of the hosts in reach alone (C2.6).
    if (down === undefined) return { ...sync, events, counts: { ...counts, badge: numberOf(had["badge"]) + inRun("blocking") } };
    const health = objectOf(sync["health"]);
    const host = { host: down.host, reachable: false, since: down.since, open_items: items.length, blocking_items: inRun("blocking") };
    return {
      ...sync, events, counts: { ...counts, unreachable: { ...objectOf(had["unreachable"]), [down.host]: items.length } },
      health: { ...health, hosts: [...listOf(health["hosts"]), host] },
    };
  });
  const byId = new Map(items.map((item) => [String(item["id"]), item]));
  const named = (url: URL): Record<string, unknown> | undefined => (url.pathname.startsWith(ITEM_PATH) ? byId.get(url.pathname.slice(ITEM_PATH.length)) : undefined);
  await page.route((url) => named(url) !== undefined, (route) => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ item: named(new URL(route.request().url())) }),
  }));
}

// A page of a profile of the test's own, paired; it stands on Settings.
async function paired(fresh: BrowserContext, name: string): Promise<Page> {
  return (await pairIn(fresh, uniqueName(name))).page;
}

// The keys of the options that `options` finds, in their order.
function keysOf(options: Locator): Promise<(string | null)[]> {
  return options.evaluateAll((all) => all.map((one) => one.getAttribute("data-key")));
}

// What a row's own buttons do, in their order, by what `data-action` says of each.
function actionsOf(row: Locator): Promise<(string | null)[]> {
  return row.getByTestId("row-action").evaluateAll((all) => all.map((one) => one.getAttribute("data-action")));
}

// dev-permission's dialog answered, in its pane, where it still stands; and the pass that takes its card away.
async function answerDialogInThePane(): Promise<void> {
  if (paneText("dev-permission").includes(DIALOG_OPEN)) paneKeys("dev-permission", ["Enter"]);
  await expect.poll(() => paneText("dev-permission"), "dev-permission's pane has left its dialog").not.toContain(DIALOG_OPEN);
  scan();
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("aFormShowsItsStep", async ({ fresh }) => {
  const page = await paired(fresh, "step");
  await join(page, [await digested(sample("c17-poll", { form: { step: 1, steps: 3, review: false } }))]);
  await openStream(page);
  await open(page, rowOf(page, POLL));
  await expect(page.getByTestId("panel-step")).toHaveText("1 of 3");
  await expect(page.getByTestId("option")).toHaveCount(3);
});

test("pastFourOptionsTheBarShowsFourAndTheSheetAll", async ({ fresh }, info) => {
  const seen = watch(fresh);
  const page = await paired(fresh, "six");
  // The poll with six options; and the same poll again as a protected one, on which a key arms and sends nothing.
  const protectedPoll = sample("c17-poll", {
    id: SECOND.id, tag: SECOND.tag, options: sixOptions(), risk: { level: "protected", rule: null, context_word: null },
    native: { ...objectOf(sample("c17-poll")["native"]), router_id: SECOND.router },
  });
  await join(page, [await digested(sample("c17-poll", { options: sixOptions() })), await digested(protectedPoll)]);
  await openStream(page);
  const options = page.getByTestId("option"), sheet = page.getByTestId("sheet"), item = page.getByTestId("item");

  // The bar shows four: the first three, and the recommended one in the fourth's place.
  await open(page, rowOf(page, POLL));
  await expect(options).toHaveCount(4);
  expect(await keysOf(options)).toEqual(["1", "2", "3", "5"]);
  await expect(option(page, "5")).toHaveAttribute("data-recommended", "true");
  // More options opens the sheet of all six, in the producer's order.
  await page.getByTestId("more-options").click();
  await expect(sheet).toBeVisible();
  await expect(sheet).toHaveAttribute("data-sheet", "more-options");
  await expect(sheet.getByTestId("sheet-option")).toHaveCount(6);
  expect(await keysOf(sheet.getByTestId("sheet-option"))).toEqual(["1", "2", "3", "4", "5", "6"]);
  await sheet.getByTestId("sheet-close").click();
  await expect(sheet).toHaveCount(0);
  await expect(options).toHaveCount(4);

  // With a keyboard: on the item that arms, 6 shows the option it armed beside the bar's four, in its place, and
  // Escape lets it go. A routine item arms nothing, so its bar never shows a fifth: a key there answers, and no
  // answer to an item that hera does not hold is sent here.
  if (!info.project.name.endsWith("-phone")) {
    await open(page, rowOf(page, SECOND.id));
    await expect(options).toHaveCount(4);
    await page.waitForTimeout(HAND_MS);
    await page.keyboard.press("6");
    await expect(option(page, "6")).toHaveAttribute("data-armed", "true");
    await expect(options).toHaveCount(5);
    expect(await keysOf(options)).toEqual(["1", "2", "3", "5", "6"]);
    await expect(page.getByTestId("bar-confirm")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(options).toHaveCount(4);
    await expect(item.locator("[data-armed]")).toHaveCount(0);
    await expect(item).toHaveAttribute("data-item", SECOND.id);
  }
  expect(itemWrites(seen), "nothing was written to an item that hera does not hold").toEqual([]);
});

// More options opens with the focus on its close control, never on an option (S6.4; case 14 of the reviews' list,
// its focus half): the sheet is opened by Return on its button, and a Return that follows it, as one held a moment
// too long would, lands on what has the focus in the sheet. It closes the sheet, and answers nothing. The poll is a
// routine one, on which a press of an option would answer at once.
test("moreOptionsOpensOnItsCloseControlAndReturnThereSendsNothing", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  const seen = watch(fresh);
  const page = await paired(fresh, "more");
  await join(page, [await digested(sample("c17-poll", { options: sixOptions() }))]);
  await openStream(page);
  const sheet = page.getByTestId("sheet");
  await open(page, rowOf(page, POLL));
  await page.waitForTimeout(HAND_MS);
  await page.getByTestId("more-options").focus();
  await page.keyboard.press("Enter");
  await expect(sheet).toHaveAttribute("data-sheet", "more-options");
  await expect(sheet.getByTestId("sheet-option")).toHaveCount(6);
  for (const one of await sheet.getByTestId("sheet-option").all()) await expect(one).toBeEnabled();
  await expect(sheet.getByTestId("sheet-close")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(sheet).toHaveCount(0);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "Return on the sheet as it opened answered nothing").toEqual([]);
  await expect(page.getByTestId("item")).toHaveAttribute("data-item", POLL);
  await expect(page.getByTestId("item")).toHaveAttribute("data-bar", "options");
});

// The coordinator's ruling Q27. A row of more than three options drew its buttons across its whole first line,
// More options in its words among them: at 390 they began 18 CSS pixels from the row's edge and at 1,440 43 from
// it, a press meant to open the row landed on an answer under a pointer that hovers, and in Chromium with touch the
// row's start opened nothing. Such a row has the buttons of a row of three now: its first three answers, Mark read,
// and More options as the look's icon in the place of the menu's More.
test("aRowOfSevenOptionsHasTheButtonsOfARowOfThreeAndOpensAtItsStart", async ({ fresh }, info) => {
  const seen = watch(fresh);
  const page = await paired(fresh, "seven");
  // The poll with seven options; and the same poll again with three, under an id of its own.
  const three = sample("c17-poll", { id: SECOND.id, tag: SECOND.tag, options: plainOptions(3), native: { ...objectOf(sample("c17-poll")["native"]), router_id: SECOND.router } });
  await join(page, [await digested(sample("c17-poll", { options: plainOptions(7) })), await digested(three)]);
  await openStream(page);
  const wide = rowOf(page, POLL), narrow = rowOf(page, SECOND.id), item = page.getByTestId("item");
  await expect(wide).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(narrow).toBeVisible({ timeout: ROW_WAIT_MS });

  // The seven options' row: three answers by their keys, Mark read, and More options last, an icon with its name and no words; and no More of the menu's.
  expect(await actionsOf(wide)).toEqual(["answer:1", "answer:2", "answer:3", "read", "more"]);
  expect(await actionsOf(narrow)).toEqual(["answer:1", "answer:2", "answer:3", "read"]);
  const more = rowButton(wide, "more");
  await expect(more).toHaveAccessibleName("More options");
  await expect(more).toHaveText("");
  await expect(wide.getByTestId("row-more")).toHaveCount(0);
  await expect(narrow.getByTestId("row-more")).toHaveCount(1);
  // Its buttons stand where the three options' row has its own: they begin no nearer the row's start, end at the
  // row's end, and stand on one line.
  const box = async (row: Locator): Promise<{ row: { x: number; y: number; width: number }; buttons: { x: number; y: number; width: number; height: number } }> => {
    const whole = await row.boundingBox(), buttons = await row.locator(".row-actions").boundingBox();
    if (whole === null || buttons === null) throw new Error("the row is not drawn");
    return { row: whole, buttons };
  };
  const seven = await box(wide), plain = await box(narrow);
  expect(seven.buttons.x - seven.row.x, "where the seven options' buttons begin, against the three options'").toBeGreaterThanOrEqual(plain.buttons.x - plain.row.x - SAME_PX);
  expect(Math.abs(seven.buttons.x + seven.buttons.width - (plain.buttons.x + plain.buttons.width)), "where the two rows' buttons end").toBeLessThanOrEqual(SAME_PX);
  expect(Math.abs(seven.buttons.height - plain.buttons.height), "the height of the two rows' buttons").toBeLessThanOrEqual(SAME_PX);
  // Under a pointer that hovers the row's buttons take the pointer, and what is left of the first line before them
  // is the row's own control: at the row's start and just before the buttons it is the row's control that a press
  // meets, and inside the buttons it is one of them. Without a pointer over the row the buttons take none, and a
  // press anywhere on the row is the row's: that is the press at the row's start, below.
  if (!info.project.name.endsWith("-phone")) {
    await wide.hover();
    const inside = seven.buttons.x - seven.row.x + 8;
    for (const [x, met] of [[ROW_START.x, "row-open"], [inside - 16, "row-open"], [inside, "row-action"]] as const) {
      const hit = await wide.evaluate((row, at) => {
        const frame = row.getBoundingClientRect(), found = document.elementFromPoint(frame.left + at.x, frame.top + at.y);
        const control = found?.closest("button") ?? null;
        return control !== null && row.contains(control) ? control.getAttribute("data-testid") : null;
      }, { x, y: ROW_START.y });
      expect(hit, "the control on the hovered row's first line, " + String(x) + " px from its start").toBe(met);
    }
  }

  // A press at the row's start opens it, in every project; and under a pointer that hovers, so does More options.
  await open(page, wide);
  if (!info.project.name.endsWith("-phone")) {
    await open(page, narrow);
    await wide.hover();
    await more.click();
    await expect(item).toHaveAttribute("data-item", POLL);
  } else {
    await backToTheStream(page);
  }
  expect(itemWrites(seen), "nothing was written to an item that hera does not hold").toEqual([]);
});

test("aStewardThatHasNotReadItsLabelsOffersMoreAndThePane", async ({ fresh }) => {
  const page = await paired(fresh, "steward");
  await join(page, [await digested(sample("c17-steward"))]);
  await openStream(page);
  const options = page.getByTestId("option");
  await open(page, rowOf(page, STEWARD), "stewardNotReady");
  await expect(page.getByTestId("bar-reason")).toHaveText(NOT_READ);
  // Both options stand under the reason, and neither takes a tap.
  await expect(options).toHaveCount(2);
  expect(await keysOf(options)).toEqual(["A", "B"]);
  for (const one of await options.all()) await expect(one).toBeDisabled();
  // More, which answers nothing, and the pane are the ways on.
  await expect(page.getByTestId("escape-more")).toBeEnabled();
  await expect(page.getByTestId("bar-pane")).toBeEnabled();
});

test("anItemThatNeedsThePaneOffersNoAnswer", async ({ fresh }) => {
  const page = await paired(fresh, "pane");
  const poll = sample("c17-poll");
  await join(page, [await digested({ ...poll, marks: { ...objectOf(poll["marks"]), needs_pane: NEEDS_PANE } })]);
  await openStream(page);
  const row = rowOf(page, POLL);
  // The row says so, and offers no answer.
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(row.getByTestId("row-mark")).toHaveText(["needs the pane"]);
  await expect(answersOf(row)).toHaveCount(0);
  // And the item's screen reads hera's line in the answers' place.
  await open(page, row, "needsPane");
  await expect(page.getByTestId("bar-reason")).toHaveText(NEEDS_PANE);
  await expect(page.getByTestId("option")).toHaveCount(0);
});

test("anUnreachableHostsItemsGatherAndTakeNoAnswer", async ({ fresh }) => {
  const page = await paired(fresh, "clio");
  const down = { host: "clio", since: new Date(Date.now() - DOWN_FOR_MS).toISOString() };
  await join(page, [await digested(sample("clio-menu")), await digested(sample("clio-notice"))], down);
  // The stream's first frames are hera's own counts and health, which would take the place of the sync's: its
  // opening waits, unanswered, and the page stands on what its sync brought.
  await page.route(STREAMS, () => undefined);
  page.setDefaultTimeout(ACT_WAIT_MS);
  await paced(page);
  await page.goto("/stream");
  const groups = page.locator('[data-testid="group"][data-host="clio"]'), menu = rowOf(page, CLIO_MENU);

  // One group in each run, shut, each naming the host, since when, and its one item; and the heading counts both.
  await expect(groups).toHaveCount(2, { timeout: LIVE_WAIT_MS });
  for (const group of await groups.all()) {
    await expect(group).toHaveText(/^clio unreachable since \d\d:\d\d \u00B7 1 item$/);
    await expect(group).toHaveAttribute("aria-expanded", "false");
  }
  await expect(page.getByTestId("stream-title")).toHaveText(/ \u00B7 2 on clio$/);
  await expect(menu).toHaveCount(0);
  await expect(rowOf(page, CLIO_NOTICE)).toHaveCount(0);

  // Opened, the blocking run's group shows its row, whose answering edge offers Open alone: no answer, though the
  // question is a routine poll of two options. Mark read is the other edge's, and answers nothing.
  await groups.first().click();
  await expect(groups.first()).toHaveAttribute("aria-expanded", "true");
  await expect(menu).toBeVisible();
  await expect(menu.getByTestId("row-title")).toHaveText("clio-research");
  await expect(answersOf(menu)).toHaveCount(0);
  expect((await actionsOf(menu)).filter((action) => action !== "read")).toEqual(["open"]);
});

test("anItemResolvedWhileReadKeepsItsTextUnderItsReason", async ({ page, profile }) => {
  test.setTimeout(PANE_TEST_MS);
  openForm("dev-menu");
  const seen = watch(profile.context);
  await openStream(page);
  const item = page.getByTestId("item"), asked = page.getByTestId("panel-question");
  const id = await openItem(page, "dev-menu");
  await expect(asked).toHaveText(MENU_QUESTION);

  // The question is answered in its pane while its item is on screen: hera finds it so by itself, by its read of
  // the session or by the loop's next pass, and gives the reason of whichever saw the pane first.
  paneKeys("dev-menu", ["2", "Enter"]);
  await expect(item).toHaveAttribute("data-bar", "resolved", { timeout: ROW_WAIT_MS });
  await expect(item).toHaveAttribute("data-item", id);
  await expect(page.getByTestId("bar-line")).toHaveText(/^(?:Answered in the pane|Question gone)/);
  // The question still shows, with no answer to tap, and Next goes on.
  await expect(asked).toHaveText(MENU_QUESTION);
  await expect(page.getByTestId("option")).toHaveCount(0);
  await page.getByTestId("bar-next").click();
  await expect(item).not.toHaveAttribute("data-item", id);
  expect(itemWrites(seen), "nothing was written from the page").toEqual([]);
});

test("aQuestionMarkedReadIsCountedAtTheEndOfThePass", async ({ page, guard, browserName }) => {
  openForm("dev-permission");
  openForm("dev-menu");
  try {
    await openStream(page);
    const dialog = question(page, "dev-permission"), item = page.getByTestId("item"), end = page.getByTestId("end-line");
    await expect(dialog).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(question(page, "dev-menu")).toBeVisible({ timeout: ROW_WAIT_MS });
    // The pass walks the stream under its filter, here its questions: unfiltered it would come to a session's chat
    // that waits on John. A chat in a pass is drawn by its own screen (ChatScreen: `chat`, `chat-back`), with Next
    // and Done for now, so the pass goes on through it; but this walk goes on by the item's own chevron and reads
    // the item's screen, neither of which a chat's screen draws.
    await page.getByTestId("filter-open").click();
    await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
    await page.locator('[data-testid="filter-kind"][data-kind="yesno"]').check();
    await page.getByTestId("filter-done").click();
    await expect(page.getByTestId("filter-bar")).toBeVisible();

    // The dialog's question is marked read: it leaves the stream, and its session waits on.
    const id = await open(page, dialog);
    await page.getByTestId("item-menu").click();
    await page.getByTestId("menu-read").click();
    await expect(page.getByTestId("strip-line")).toHaveText("Marked read \u00B7 dev-permission");
    await expect(item).not.toHaveAttribute("data-item", id);
    // The down chevron skips each question that is left, to the end of the pass.
    for (let skips = 0; skips < 40 && (await end.count()) === 0; skips += 1) {
      const shown = await item.getAttribute("data-item");
      if (shown === null) break;
      await page.getByTestId("item-next").click();
      await expect(item).not.toHaveAttribute("data-item", shown);
    }
    // The line the pass ends on counts it, once hera holds the mark.
    await expect(end).toHaveText(/^End of stream \u00B7 .*1 marked read, still waiting$/, { timeout: RECORDED_WAIT_MS });
    await takeSelectReports(guard, browserName, 1);
  } finally {
    // A question marked read is out of the stream for every test after this one: its dialog is answered in its pane.
    await answerDialogInThePane();
  }
});
