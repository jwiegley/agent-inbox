// The display digest, judged by the gateway (the design, 7.6; C5.1), against
// the fixture fleet, in both engines. hera computes its own digest of an item
// as it stands and refuses an answer that carries another, so its 202 says
// that the page hashed what hera holds, and its 409 `item_changed` that the
// page hashed what it showed: an answer accepted for each kind of question
// the fleet can show; a tap on a version hera does not hold, refused, after
// which the bar says that the item changed; and an item served with a digest
// that is not its own, whose answer carries the page's digest and never the
// one served. And case 19 of the reviews' list (the design, 7.6 item 4), by
// the parity pass's Task 32: an answer that a row of the stream starts
// without being opened, by its own button, by a key or by a swipe, carries
// the digest of the row as it is drawn, which hera refuses where it holds a
// newer version.
//
// What a digest must be is said here by the client's own function, run in
// Node on the item as hera served it to the page (`watch`). A form's step has
// no fixture, and no test here answers one: what stands for it is
// `theQuestionIndexIsTheCurrentStepsAsItStands` of test/core/digest.test.ts
// (web/README.md, "The digest, judged by the gateway").
//
// The page shows the newer of the stream's snapshot and the item read whole,
// and keeps on screen the version John read while hera serves another digest
// (S6.8). So a read that a test changes arrives as a change of the item: the
// bar says so, and the test takes the new version, as John would, before it
// taps.
//
// The run has one fleet and one gateway, which the four projects use one
// after another: each test asks for its question first, and ends with its
// answer applied. And hera counts an answer refused for its digest toward its
// breaker, the third within 10 minutes tripping it for every write (the
// system's design, 13.9): the test that has one refused resets a tripped
// breaker at the terminal, as John would, before it writes again.
import type { Locator, Page } from "@playwright/test";
import { expect, LIVE_WAIT_MS, pairIn, takeLines, test } from "./fixtures";
import { SYNCS } from "./support/appPage";
import { CONFLICT_LINE, digestOf, HEX64, objectOf, withItem, ZEROS } from "./support/digest";
import { readEnv } from "./support/env";
import { declare, MENU_OPEN, openForm, paneText, scan, STRICT, typedIn } from "./support/fleet";
import { resetBreaker, uniqueName } from "./support/gateway";
import {
  alter, backToTheStream, itemWrites, LIST_SETTLE_MS, member, open, openItem, openStream, question, RECORDED_WAIT_MS, ROW_WAIT_MS, rowButton, rowOf, setVisibility, swipe,
  waitedOut, watch, WRITE_WAIT_MS,
} from "./support/page";
import type { Watched } from "./support/page";

// The title of dev-menu's asker in the version that hera does not hold.
const EARLIER = "dev-menu (earlier)";
// How long the bar has to say that the item changed, once hera has refused an answer to it.
const CHANGED_WAIT_MS = 10_000;
// Every read of a question that a session asks by its own call, whole: the path ends with the item's id, so no write to the item is named.
const CARD_READS = "**/v1/items/page:*";
// A test that pairs a device of its own, waits for the fleet's question and has answers refused in turn.
const ROWS_TEST_MS = 240_000;
// What a full swipe on the declared question's row names before the finger lifts: its recommended option.
const SWIPED = "A \u00B7 Keep \u2605";

// The header's first line for a poll that `title` asks on hera, as far as its host.
function headerOf(title: string): RegExp {
  return new RegExp("^POLL \u00B7 " + title.replace(/[()]/g, "\\$&") + " \u00B7 hera \u00B7 ");
}

// The answers of the page to the item `id`, each as its status and the
// digest its request carried: a test sends one answer at a time, so the
// requests and their answers stand in one order.
function answersTo(seen: Watched, id: string): { status: number; digest: unknown }[] {
  const path = "/v1/items/" + id + "/answer", bodies = seen.bodies("POST", path);
  return seen.responses("POST", path).map((answer, at) => ({ status: answer.status, digest: member(bodies[at], "display_digest") }));
}

// A tap on the option `key` of the item `id`, which the screen shows: hera
// takes the answer (202), and the digest it carried is 64 hex and the
// client's digest of the item as hera last served it whole to the page.
async function tapIsAccepted(page: Page, seen: Watched, id: string, key: string): Promise<void> {
  const reads = (): { status: number; json: unknown }[] => seen.responses("GET", "/v1/items/" + id);
  await expect.poll(() => reads().length, "the item of " + id + " was read whole").toBeGreaterThan(0);
  const served = reads().at(-1)?.json;
  await page.getByTestId("option").and(page.locator('[data-key="' + key + '"]')).click();
  await expect.poll(() => answersTo(seen, id).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  const digest = answersTo(seen, id)[0]?.digest;
  expect(digest, "the digest of the answer to " + id).toEqual(expect.stringMatching(HEX64));
  expect(digest, "the digest of the item as hera served it").toBe(await digestOf(served));
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("anAnswerIsAcceptedForEachKindTheFleetCanShow", async ({ page, profile, guard }) => {
  const seen = watch(profile.context);
  const recorded = (): Promise<void> => expect(page.getByTestId("strip-line")).toHaveText("\u2713 Recorded", { timeout: RECORDED_WAIT_MS });
  // The row of a declared question, which carries its declaration's id.
  const declared = (id: string): Locator => page.locator('[data-testid="row"][data-item="ask:' + id + '"]');

  await test.step("the menu's poll", async () => {
    openForm("dev-menu");
    await openStream(page);
    await tapIsAccepted(page, seen, await openItem(page, "dev-menu"), "1");
    await recorded();
  });

  await test.step("the permission dialog, the fleet's one yes/no", async () => {
    openForm("dev-permission");
    await openStream(page);
    await tapIsAccepted(page, seen, await openItem(page, "dev-permission"), "1");
    await recorded();
  });

  await test.step("a declared poll, routine", async () => {
    const id = declare("dev-prose", ["--ask", "Ship the fixture build now?", "--option", "A|Ship", "--option", "B|Hold|nothing changes", "--recommended", "A", "--blocking"]);
    scan();
    await openStream(page);
    await tapIsAccepted(page, seen, await open(page, declared(id)), "B");
    await recorded();
  });

  await test.step("a declared poll on the Positron session", async () => {
    const id = declare("dev-positron", ["--ask", "Retry the fixture shard?", "--option", "A|Retry", "--option", "B|Skip"]);
    scan();
    await openStream(page);
    // The row is `Positron item` until its text has come.
    await expect(declared(id).getByTestId("row-title")).toHaveText("dev-positron", { timeout: ROW_WAIT_MS });
    await tapIsAccepted(page, seen, await open(page, declared(id)), "A");
    await recorded();
  });

  // The development assertion held for every version shown.
  expect(guard.violations).toEqual([]);
});

test("aTapOnAVersionHeraNoLongerHoldsIsRefusedAndTheBarThenReadsChanged", async ({ page, profile, guard }, info) => {
  openForm("dev-menu");
  const seen = watch(profile.context);
  await openStream(page);
  const menu = question(page, "dev-menu"), item = page.getByTestId("item"), header = page.getByTestId("item-header");
  const changed = page.getByTestId("bar-changed"), option = page.getByTestId("option").and(page.locator('[data-key="1"]'));
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await menu.getAttribute("data-item")) ?? "";

  // The item read whole is answered with hera's item under another title, and with the digest that is that version's own.
  let heras = "", shown = "";
  const end = await alter(page, CARD_READS, async (answer) => {
    if (member(member(answer, "item"), "id") !== id) return answer;
    heras = await digestOf(answer);
    const earlier = withItem(answer, { asker: { ...objectOf(objectOf(objectOf(answer)["item"])["asker"]), title: EARLIER } });
    shown = await digestOf(earlier);
    return withItem(earlier, { display_digest: shown });
  });
  // It comes as a change of the item on screen, which John takes: the page then shows a version that hera does not hold.
  await open(page, menu, "changed");
  await expect(header).toHaveText(headerOf("dev-menu"));
  await changed.click();
  await expect(item).toHaveAttribute("data-bar", "options");
  await expect(header).toHaveText(headerOf(EARLIER));
  await end();

  // A tap on it carries the digest of what was shown, and hera refuses it.
  await option.click();
  await expect.poll(() => seen.responses("POST", "/v1/items/" + id + "/answer"), { timeout: WRITE_WAIT_MS })
    .toEqual([{ status: 409, json: expect.objectContaining({ error: expect.objectContaining({ code: "item_changed" }) }) }]);
  // hera counts the refusal toward its breaker, and the run's third within 10 minutes trips it: it is reset before the next write.
  resetBreaker();
  expect(shown).toMatch(HEX64);
  expect(answersTo(seen, id)[0]?.digest, "the digest of the version shown").toBe(shown);
  expect(shown, "the digest of hera's own item").not.toBe(heras);
  // The strip says that it was not sent, of the answer and of the session as the version shown named it, with hera's line (John's word of 2026-12-05).
  await expect(page.getByTestId("strip-line")).toHaveText("Not sent \u00B7 " + STRICT + " \u00B7 " + EARLIER + " \u00B7 Item changed: look again.");
  // Since J104 the screen went on at the press, and hera's refusal brings nothing back: the strip says why, the
  // item is a row of the list again, and the screen is not taken back to it. In one column the list is one step
  // back from the item the pass went on to; where the pass ended at his press the list is in front already.
  await expect(page.locator('[data-testid="item"][data-item="' + id + '"]'), "the screen went on from the item at the press").toHaveCount(0);
  if (info.project.name.endsWith("-phone") && !(await page.getByTestId("stream").isVisible())) await backToTheStream(page);
  await expect(menu).toBeVisible({ timeout: CHANGED_WAIT_MS });
  await expect(page.locator('[data-testid="item"][data-item="' + id + '"]'), "the screen is not brought back to the refused item").toHaveCount(0);
  expect(paneText("dev-menu"), "nothing of the refused answer reached the pane, whose menu stands").toContain(MENU_OPEN);

  // He comes back to it by its row: the item is read anew, hera's own version under its options, and an answer to it is taken.
  await open(page, menu);
  await expect(header).toHaveText(headerOf("dev-menu"));
  await option.click();
  await expect.poll(() => answersTo(seen, id), { timeout: WRITE_WAIT_MS }).toEqual([{ status: 409, digest: shown }, { status: 202, digest: heras }]);
  await expect(page.getByTestId("strip-line")).toHaveText("\u2713 Recorded", { timeout: RECORDED_WAIT_MS });
  await expect.poll(() => paneText("dev-menu"), { message: "dev-menu's pane has moved on", timeout: RECORDED_WAIT_MS })
    .toContain("Using Strict (Recommended) for the evaluation.");
  // hera's 409 is the test's own doing.
  await expect.poll(() => guard.console, "the browser's line for hera's 409").toContain(CONFLICT_LINE);
  expect(takeLines(guard, CONFLICT_LINE)).toBe(1);
});

test("theDigestIsNeverTheServedValueSentBack", async ({ page, profile, guard }) => {
  openForm("dev-menu");
  const seen = watch(profile.context);
  await openStream(page);
  const menu = question(page, "dev-menu"), item = page.getByTestId("item");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await menu.getAttribute("data-item")) ?? "";
  const differs = "C5.1: display digest differs: " + id;

  // The item read whole is hera's own, served with a digest that is not its own.
  const end = await alter(page, CARD_READS, (answer) => (member(member(answer, "item"), "id") === id ? withItem(answer, { display_digest: ZEROS }) : answer));
  await open(page, menu, "changed");
  // The development assertion says so (C5.1).
  await expect.poll(() => guard.violations, "the page's line for a served digest that is not its own").toContain(differs);
  await page.getByTestId("bar-changed").click();
  await expect(item).toHaveAttribute("data-bar", "options");

  // An answer to it carries the digest the page computed, which hera takes, and never the one served.
  await tapIsAccepted(page, seen, id, "1");
  expect(answersTo(seen, id)[0]?.digest).not.toBe(ZEROS);
  await expect(page.getByTestId("strip-line")).toHaveText("\u2713 Recorded", { timeout: RECORDED_WAIT_MS });
  await end();
  // The line is the test's own doing, once for each read of the item that it changed.
  guard.violations.splice(0, guard.violations.length, ...guard.violations.filter((line) => line !== differs));
  expect(takeLines(guard, differs)).toBeGreaterThan(0);
});

// Case 19 of the reviews' list (the design, 7.6 item 4; src/core/stream/rowWrites.ts): an answer that a row starts
// without being opened is made on the version of the row as it is drawn, and carries the digest that the page
// computes of that version. dev-menu's item is altered on its way to the page, so that hera's copy is the newer:
// the page is given it one revision back, under the title of that revision, and with the digest that hera serves
// of its own item, as an item that hera changed before the page drew it would stand there. The row reads the
// earlier title. An answer from it, by a digit on the selected row and by the row's own button in the desktop
// projects and by a full swipe in the phone projects, carries the digest of the row as drawn, which is the
// client's own function's of the item as the page was given it (`digestOf`) and neither hera's nor the one that
// was served; hera refuses each, 409 `item_changed`, and nothing reaches the pane. An answer that sent the served
// digest back would be taken. The device is the test's own, since the page keeps what it was given.
test("aRowsButtonKeyAndSwipeCarryTheDigestOfTheRowAsDrawn", async ({ fresh, guard }, info) => {
  test.setTimeout(ROWS_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  // A full swipe commits the recommended option, and a session's own call marks none: dev-prose declares a question that does.
  const id = "ask:" + declare("dev-prose", ["--ask", "Keep the row as it is drawn?", "--option", "A|Keep", "--option", "B|Let go", "--recommended", "A", "--blocking"]);
  scan();
  const typed = typedIn("dev-prose");
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("drawn"));
  await openStream(page);
  await expect(rowOf(page, id)).toBeVisible({ timeout: ROW_WAIT_MS });
  const row = rowOf(page, id), title = row.getByTestId("row-title"), path = "/v1/items/" + id + "/answer";
  // hera's own item, as it serves it whole to the item's screen, which is then left.
  await open(page, row);
  await expect.poll(() => seen.responses("GET", "/v1/items/" + id).length, "the item was read whole").toBeGreaterThan(0);
  const heras = seen.responses("GET", "/v1/items/" + id).at(-1)?.json;
  await backToTheStream(page);
  // The item as the page is given it from here on: hera's own but for its revision, one back, and its asker's
  // title. Its served digest is left as hera sent it, which is the digest of hera's own item and not of this one.
  const own = objectOf(objectOf(heras)["item"]);
  const earlier = { ...own, rev: Math.max(Number(own["rev"]) - 1, 0), asker: { ...objectOf(own["asker"]), title: EARLIER } };
  const held = await digestOf(heras), shown = await digestOf({ item: earlier });
  expect(own["display_digest"], "hera serves its item with the digest that is its own").toBe(held);
  expect(shown, "the digest of the row as drawn is another than hera's").not.toBe(held);
  // The page's line for an item served with a digest that is not its own (C5.1), which the altered item is.
  const differs = "C5.1: display digest differs: " + id;
  // It comes with the page's next sync, as an event that the sync brings beside hera's own.
  const end = await alter(page, SYNCS, (answer) => {
    const sync = objectOf(answer);
    const events: unknown = sync["events"];
    return { ...sync, events: [...(Array.isArray(events) ? events : []), { seq: sync["next"], at: sync["server_time"], type: "item", data: earlier }] };
  });
  await setVisibility(page, "hidden");
  await setVisibility(page, "visible");
  await expect(title, "the row is drawn from the item as the page was given it").toHaveText(EARLIER, { timeout: LIVE_WAIT_MS });
  await expect.poll(() => guard.violations, "the page's line for a served digest that is not the item's own").toContain(differs);

  // Each way to an answer from the row, in turn: hera refuses it, and its request carried the digest of the row as drawn.
  const ways: string[] = [];
  const refusedBy = async (way: string): Promise<void> => {
    ways.push(way);
    await expect.poll(() => seen.responses("POST", path), { message: "hera's answers to the row's answers, the last by the path " + way, timeout: WRITE_WAIT_MS })
      .toEqual(ways.map(() => ({ status: 409, json: expect.objectContaining({ error: expect.objectContaining({ code: "item_changed" }) }) })));
    // hera counts the refusal toward its breaker, and the run's third within 10 minutes trips it: it is reset before the next write.
    resetBreaker();
    expect(seen.bodies("POST", path), "the answers of the row, each with the digest of the row as drawn")
      .toEqual(ways.map((one) => expect.objectContaining({ choice: "A", path: one, display_digest: shown })));
    // The refused row is back in the list, as it read.
    await expect(title).toHaveText(EARLIER);
  };
  // The list was drawn anew as the item's screen went: its rows have stood for the list's settle time before a press.
  await waitedOut(page, LIST_SETTLE_MS);
  if (phone) {
    // A full swipe, which names the option it commits before the finger lifts.
    const lift = await swipe(row, 40, Math.ceil(((await row.boundingBox())?.width ?? 0) * 0.6) + 8);
    await expect(row.getByTestId("swipe-label")).toHaveText(SWIPED);
    await lift();
    await refusedBy("swipe");
  } else {
    // A digit on the selected row, which has the focus and stands in view: the row's own control takes the focus,
    // as by Tab, and the row with it the key selection.
    await row.getByTestId("row-open").focus();
    await expect(row).toHaveAttribute("data-selected", "true");
    await expect(row.getByTestId("row-open")).toBeFocused();
    await page.keyboard.press("1");
    await refusedBy("keyboard");
    // The row's own button, under a pointer that has moved over the row since it came back to its place.
    await waitedOut(page, LIST_SETTLE_MS);
    await row.hover();
    await rowButton(row, "answer:A").click();
    await refusedBy("screen");
  }
  await end();
  expect(itemWrites(seen), "one write for each way, and no other").toEqual(ways.map(() => path));
  expect(typedIn("dev-prose"), "nothing of a refused answer reached the pane").toEqual(typed);
  // hera's 409s are the test's own doing, and so is the page's line for the item that the test altered, once for each sync that brought it.
  await expect.poll(() => guard.console.filter((line) => line === CONFLICT_LINE), "the browser's line for each of hera's 409s").toHaveLength(ways.length);
  expect(takeLines(guard, CONFLICT_LINE)).toBe(ways.length);
  guard.violations.splice(0, guard.violations.length, ...guard.violations.filter((line) => line !== differs));
  expect(takeLines(guard, differs)).toBeGreaterThan(0);
});
