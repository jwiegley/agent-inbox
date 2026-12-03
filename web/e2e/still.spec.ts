// The rule that stands over every other rule of the Inbox's list (John's word of 2026-12-03, from his phone: "The
// agent-inbox app on my phone is still inserting items in the inbox "under me" which twice this almost caused me to
// tap on the wrong button. If I see an option presented to me on the screen, what I see should never ever change
// until I've answered or moved on. This means that any new or changed items should always be inserted at the end,
// never at the position I'm currently viewing"): while rows are on his screen, no row moves, grows, shrinks or reads
// otherwise but in answer to his own press or scroll on this device, and what is new goes to the list's end.
//
// Each case does to the page what the day does to it with nothing pressed, and reads the list at every animation
// frame meanwhile (support/still.ts): no row that stood has another box, other words or another label on a control
// in any frame, and what came stands after every row that stood.
import type { Page } from "@playwright/test";
import { expect, pairIn, test } from "./fixtures";
import { answerMenuInThePane, declare, openForm, scan } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import { goOffline, goOnline, LIST_SETTLE_MS, openStream, question, ROW_WAIT_MS, rowOf, sectionOf, setVisibility, takeCutLines, waitedOut } from "./support/page";
import { watchRows } from "./support/still";
import type { Watched } from "./support/still";

// A routine poll of the test's own.
const KEEP_OR_NOT: readonly string[] = ["--option", "A|Keep", "--option", "B|Let go", "--blocking"];
// How long hera has to say a question just asked a second time (stream.spec.ts, SECOND_WORD_MS).
const SECOND_WORD_MS = 12_000;
// How long the list is read after the page is shown again, or finds hera again: past the list's own waits (GATHER_MS, READY_WAIT_MS of src/core/stream/stable.ts).
const AFTER_MS = 5_000;

// What a watch saw is what the rule allows: nothing of a row that stood changed, and what came stands at the end.
function still(seen: Watched, what: string): void {
  expect(seen.frames, what + ": the frames read").toBeGreaterThan(10);
  expect(seen.changed, what + ": what changed of the rows that stood").toEqual([]);
  expect(seen.last.slice(0, seen.stood.length), what + ": the rows that stood, first in the list and in their order").toEqual(seen.stood);
  expect(seen.last.slice(seen.stood.length), what + ": what came, after them").toEqual(seen.came);
}

async function atTheList(page: Page): Promise<void> {
  await openStream(page);
  await expect(question(page, "dev-menu")).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(SECOND_WORD_MS);
  await waitedOut(page, LIST_SETTLE_MS);
}

// The page put away and shown again, as his phone's is many times a day: with nothing new, and with a question
// that came while it was away. Until 2026-12-03 the page shown again sorted the list anew: the question that came
// stood at the list's top a moment later, and every row under it a row's height lower.
test("aPagePutAwayAndShownAgainMovesNoRowAndWhatCameMeanwhileIsAtTheEnd", async ({ fresh }) => {
  test.setTimeout(240_000);
  openForm("dev-menu");
  const { page } = await pairIn(fresh, uniqueName("still"));
  await atTheList(page);
  try {
    // Nothing new: the list is what it was, in every frame.
    let end = await watchRows(page);
    await setVisibility(page, "hidden");
    await page.waitForTimeout(2_000);
    await setVisibility(page, "visible");
    await page.waitForTimeout(AFTER_MS);
    const same = await end();
    still(same, "shown again, nothing new");
    expect(same.came, "nothing came").toEqual([]);

    // A question comes while the page is put away. Shown again, every row stands, and the question is at the end, under NEW.
    await setVisibility(page, "hidden");
    const asked = "ask:" + declare("dev-prose", ["--ask", "Keep every row where it stands?", ...KEEP_OR_NOT]);
    scan();
    await page.waitForTimeout(SECOND_WORD_MS);
    end = await watchRows(page);
    await setVisibility(page, "visible");
    await expect(rowOf(page, asked)).toBeVisible({ timeout: ROW_WAIT_MS });
    await page.waitForTimeout(AFTER_MS);
    const back = await end();
    still(back, "shown again, a question having come meanwhile");
    expect(back.came, "the question that came").toEqual([asked]);
    expect(await sectionOf(rowOf(page, asked)), "the part of the list the question stands in").toBe("new");
  } finally {
    await answerMenuInThePane();
  }
});

// hera lost and found again, as on a network that drops and returns, with a question that came meanwhile, dev-menu's:
// the rows stand through both, and the question is at the end.
test("heraLostAndFoundAgainMovesNoRowAndWhatCameMeanwhileIsAtTheEnd", async ({ fresh, guard }) => {
  test.setTimeout(240_000);
  await answerMenuInThePane();
  const { page } = await pairIn(fresh, uniqueName("still"));
  await openStream(page);
  await expect(page.getByTestId("row").first()).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(SECOND_WORD_MS);
  await expect(question(page, "dev-menu"), "dev-menu asks nothing yet").toHaveCount(0);
  await waitedOut(page, LIST_SETTLE_MS);
  try {
    const end = await watchRows(page);
    await goOffline(page);
    openForm("dev-menu");
    await page.waitForTimeout(SECOND_WORD_MS);
    await goOnline(page);
    const menu = question(page, "dev-menu");
    await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
    await page.waitForTimeout(AFTER_MS);
    const seen = await end();
    still(seen, "hera lost and found again, a question having come meanwhile");
    expect(seen.came, "the question that came").toEqual([(await menu.getAttribute("data-item")) ?? ""]);
    expect(await sectionOf(menu), "the part of the list the question stands in").toBe("new");
    // The engine's own lines for the calls that were cut, where it writes any.
    takeCutLines(guard);
  } finally {
    await answerMenuInThePane();
  }
});
