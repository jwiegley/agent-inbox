// Nothing is cleared from under what he is typing, in a browser (core/app/typing.ts, `typingStill`; audit-53,
// Q4(b), fixed 2026-12-18), against the fixture fleet.
//
// Beside the list, a screen the list emptied under gives way to the empty pane after a wait (J126; ui/App.tsx). The
// wait asked only whether a field with words in it had the focus. A chat's composer gives way to the reason's panel
// when hera marks the chat as one that needs the pane, whatever the composer holds; such a chat is no row (J123), so
// where it was the last row the list showed, the list emptied in the same drawing, the focus fell to no field, and
// the reason's panel was replaced by the empty pane 1.5 s after it came, while he typed on. His letters were safe by
// then (e2e/typed.spec.ts), and the draft kept; the screen went all the same.
//
// Staged as typed.spec.ts stages its case, in dev-prose's chat, with hera's mark put on the chat's own item in the
// answer of the page's own sync, which is kept back until he has typed more (`staged` there; the copy here is that
// one, which this file keeps so that the two files change apart). Two things more are needed here:
//
// - the list beside the chat, which a phone's window has not: in the two phone projects the window is a tablet's,
//   834 by 1112, under the phone's engine and its touch, where the list and the detail stand side by side;
// - the chat as the last row the list shows: the list is filtered to its chats, of which the fixture fleet's own
//   list holds dev-prose's alone (held here, before anything is typed). It is the list as it shows that the
//   clearing reads, under his filter (the lead's ruling of 2026-12-03), so the chat's leaving empties it as the
//   last row's leaving empties an Inbox.
//
// What is held:
//
// - the composer gone, he types on, a key every PACE_MS for more than four clearing times: after every key the
//   chat stands at its address with its reason where the composer was, the panel where it stood to the pixel, and
//   nothing is written (on the source before the fix it fails at the first key after the clearing's time: no chat
//   is on screen);
// - a millisecond short of the quiet time after his last key, it stands still;
// - one clearing time on, his typing over, the pane is the stream's: no chat beside the list, the address the
//   stream's. That the clearing comes then also says that the list had emptied under the chat all along, so that
//   what held the pane meanwhile was his typing and nothing else.
//
// The page's clock is the test's own and stands from before the mark arrives: the time between two of his keys is
// what the test lets pass, whatever the machine's load.
//
// A device of the test's own, which writes nothing: no message is sent and nothing is typed into a pane. It leaves
// the device's draft in dev-prose's chat, which goes with the device.
import type { Page } from "@playwright/test";
import { TYPING_QUIET_MS } from "../src/core/app/typing";
import { expect, isPhone, LIVE_WAIT_MS, test } from "./fixtures";
import { PROSE, SYNCS } from "./support/appPage";
import { chatRow, openChat, ownDevice, served } from "./support/chat";
import { digestOf, objectOf } from "./support/digest";
import { readEnv } from "./support/env";
import { ACT_WAIT_MS, alter, ROW_WAIT_MS, setVisibility, stopClock, takeSelectReports } from "./support/page";
import type { Watched } from "./support/page";

// hera's line for a chat that only the terminal can take (the gateway's README: `Answer at the terminal: <session> on <host>`).
const NEEDS_PANE = "Answer at the terminal: " + PROSE + " on hera";
// What he types into the composer before the sync that brings the mark is asked, and while its answer is on its way.
const BEGUN = "The words he is in the middle of";
const MORE = " typ";
// What he types on once the composer is gone, letter by letter: the rest of his sentence.
const TYPED_ON = "ing, and goes on to its end";
// How far apart those letters are typed, by the page's clock: well inside the quiet time.
const PACE_MS = 250;
// How long the page lets a screen stand beside a list that shows nothing before it clears the pane (INBOX_ZERO_CLEAR_MS of src/ui/App.tsx).
const ZERO_CLEAR_MS = 1_500;
// A tablet's window, for the two phone projects: the list and the detail side by side (from 700 CSS pixels).
const TABLET = { width: 834, height: 1112 };
// How long the test may take: the fleet's pass that makes the chat a row, and two syncs.
const TYPED_TEST_MS = 240_000;
const STREAM_URL = /\/stream$/;

// Every POST that `seen` noted but the page's word of whether it is in front, which is no write of John's.
function posts(seen: Watched): string[] {
  return seen.paths("POST").filter((path) => !path.endsWith("/presence"));
}

// typed.spec.ts's `staged`, to the letter. From now on the page's syncs are in the test's hands, for the chat `id`:
// each is kept back until `give`, and is then answered with hera's own answer and, after hera's own events, the chat
// as `mark` leaves it, hera's item with her mark that it needs the pane or without it, under a seq above every one
// the page holds and a `rev` above the one it was last given. `asked` says how many syncs were kept back so far.
interface Staged { mark(needsPane: boolean): void; asked(): number; give(): void; end(): Promise<void> }
async function staged(page: Page, seen: Watched, id: string): Promise<Staged> {
  const heras = served(seen, id), rev = Number(heras["rev"]);
  if (!Number.isInteger(rev)) throw new Error("the chat hera served has no rev: " + String(heras["rev"]));
  let needs = false, turn = 0, asked = 0, above = 0;
  let give: () => void = () => undefined;
  let given = new Promise<void>((go) => {
    give = go;
  });
  const end = await alter(page, SYNCS, async (answer) => {
    asked += 1;
    await given;
    const sync = objectOf(answer), events = sync["events"], next = Number(sync["next"]);
    above = Math.max(above, next) + 1;
    const item = { ...heras, rev: rev + turn, marks: { ...objectOf(heras["marks"]), needs_pane: needs ? NEEDS_PANE : null } };
    const data = { ...item, display_digest: await digestOf({ item }), seq: above, context: null };
    return { ...sync, events: [...(Array.isArray(events) ? events : []), { seq: above, at: sync["server_time"], type: "item", data }] };
  });
  return {
    mark: (needsPane) => {
      needs = needsPane;
      turn += 1;
      given = new Promise<void>((go) => {
        give = go;
      });
    },
    asked: () => asked,
    give: () => give(),
    end,
  };
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("thePaneOfTheListsLastChatStandsWhileHeTypesOnAndIsClearedOnceHisTypingIsOver", async ({ fresh, guard, browserName }, info) => {
  test.setTimeout(TYPED_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const { page, seen } = await ownDevice(fresh, 0);
  // The list beside the chat: a phone's window has one column, where no pane stands beside a list.
  if (isPhone(info)) await page.setViewportSize(TABLET);
  await expect(page.getByTestId("app"), "the list and the detail stand side by side").toHaveAttribute("data-layout", /^(two|three)$/);

  // The list filtered to its chats: dev-prose's is the one row it shows.
  await expect(chatRow(page, PROSE)).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await chatRow(page, PROSE).getAttribute("data-item")) ?? "";
  expect(id, "the chat's row").not.toBe("");
  await page.getByTestId("filter-open").click();
  await page.locator('[data-testid="filter-kind"][data-kind="chat"]').check();
  await page.getByTestId("filter-done").click();
  await expect(page.getByTestId("filter-bar")).toBeVisible();
  expect(await page.getByTestId("row").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-item"))), "the rows the list shows under the filter").toEqual([id]);

  await openChat(page, PROSE);
  const chat = page.getByTestId("chat"), composer = page.getByTestId("composer"), line = page.getByTestId("freshness"), reason = page.getByTestId("chat-reason");
  await expect(chat).toHaveAttribute("data-item", id);
  await expect(page.getByTestId("stream"), "the list stands beside the chat").toBeVisible();
  const address = page.url();
  expect(address, "the chat's own address").not.toMatch(STREAM_URL);
  const stage = await staged(page, seen, id);
  // The chat as it must stand while he types: on screen at its address, its reason in the composer's place.
  const stands = async (when: string): Promise<void> => {
    await expect(page.getByTestId("chat"), "a chat is on screen, " + when).toHaveCount(1, { timeout: 2_000 });
    await expect(chat, "the chat stands, " + when).toHaveAttribute("data-item", id);
    await expect(chat, "its bottom, " + when).toHaveAttribute("data-bottom", "needsPane");
    await expect(reason, "its reason, " + when).toHaveText(NEEDS_PANE);
    expect(page.url(), "the address, " + when).toBe(address);
  };

  try {
    await composer.click();
    await page.keyboard.type(BEGUN);
    await expect(composer).toHaveValue(BEGUN);
    await expect(chat).toHaveAttribute("data-bottom", "send");

    // The page syncs, as one that was hidden and is shown does; the sync's answer is in the test's hands.
    stage.mark(true);
    const before = stage.asked();
    await setVisibility(page, "hidden");
    await expect(line).toHaveAttribute("data-state", "hidden");
    await setVisibility(page, "visible");
    await expect.poll(() => stage.asked(), { message: "the page asked for its sync", timeout: LIVE_WAIT_MS }).toBeGreaterThan(before);
    if (!(await composer.evaluate((field) => document.activeElement === field))) {
      await composer.click();
      // He goes on at the end of what he wrote: on a touch window a click in the field can put the caret in its middle.
      await composer.evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(field.value.length, field.value.length));
    }
    await expect(composer).toBeFocused();

    // The composer is taken from under keys being typed, under a clock that stands: hera's mark arrives with no key and no time between.
    await stopClock(page);
    await page.keyboard.type(MORE);
    await expect(composer).toHaveValue(BEGUN + MORE);
    stage.give();
    await expect(chat, "hera's mark took the composer").toHaveAttribute("data-bottom", "needsPane", { timeout: ACT_WAIT_MS });
    await expect(composer).toHaveCount(0);
    await expect(reason, "what he sees in the composer's place").toHaveText(NEEDS_PANE);
    expect(await page.evaluate(() => document.activeElement === document.body || document.activeElement === null), "the focus fell to no field and no control").toBe(true);
    const written = posts(seen).length;
    const stood = await reason.boundingBox();
    expect(stood, "the reason's panel is drawn").not.toBeNull();

    // He types on, a key every PACE_MS, for more than four clearing times: the chat stands after every key.
    const letters = Array.from(TYPED_ON);
    expect(letters.length * PACE_MS, "he types on for longer than four clearing times").toBeGreaterThan(4 * ZERO_CLEAR_MS);
    expect(PACE_MS, "each key is well inside the quiet time after the one before").toBeLessThan(TYPING_QUIET_MS / 2);
    for (const [at, letter] of letters.entries()) {
      await page.clock.runFor(PACE_MS);
      await page.keyboard.press(letter === " " ? "Space" : letter);
      await stands("after key " + String(at + 1) + " of " + String(letters.length) + ", " + String((at + 1) * PACE_MS) + " ms after the mark");
    }
    expect(await reason.boundingBox(), "the reason's panel stands where it stood").toEqual(stood);
    await expect(page.getByTestId("pane"), "no pane was opened").toHaveCount(0);
    await expect(page.locator("dialog[open]"), "no sheet was opened").toHaveCount(0);
    expect(posts(seen).slice(written), "what was written since the composer went").toEqual([]);

    // A millisecond short of the quiet time after his last key he types still, and the pane stands.
    await page.clock.runFor(TYPING_QUIET_MS - 1);
    await stands("a millisecond short of the quiet time after his last key");
    expect(await reason.boundingBox(), "the reason's panel, still where it stood").toEqual(stood);

    // His typing is over: within one clearing time the pane is the stream's, as beside any list that shows nothing (J126).
    await page.clock.runFor(1 + ZERO_CLEAR_MS);
    await expect(page, "the address is the stream's once his typing is over").toHaveURL(STREAM_URL, { timeout: ACT_WAIT_MS });
    await expect(page.getByTestId("chat"), "no chat stands beside the list").toHaveCount(0);
    await expect(page.getByTestId("row"), "the list shows no row").toHaveCount(0);
    expect(posts(seen).slice(written), "what was written in all").toEqual([]);
  } finally {
    stage.give();
    await stage.end();
    await page.clock.resume();
  }
  // The filter's form was drawn once: WebKit's own reports of its selects are taken out of the guard (support/page.ts).
  await takeSelectReports(guard, browserName, 1);
});
