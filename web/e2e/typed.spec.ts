// Letters he is typing never become keys, in a browser (core/app/typing.ts;
// the lead's word of 2026-12-04), against the fixture fleet.
//
// A bare key acts on the screen in front whenever no field has the focus,
// and a field he is typing in can be taken from the page by no act of his.
// The case found by reading: a chat's composer gives way to the reason's
// panel when hera marks the chat as one that needs the pane, whatever the
// composer holds. The focus then falls to no field, and the next letters of
// his sentence were `j`, which goes on to the next item, `e`, Done for now,
// a write, `z`, an Undo, `p`, the pane, and on the item that followed `y`,
// `n` and the digits, which answer.
//
// Staged in dev-prose's chat, which the fleet's own prose question makes a
// row. The mark is hera's alone to make and the fleet makes none, so it is
// put on the chat's own item, as hera served it, in the answer of the page's
// own sync (the one seam the suite has for an item that changes while a
// screen shows it, as states.spec.ts marks its samples): the page is told
// that it was hidden and is shown, at which it syncs, and that sync's answer
// is kept back until the test has typed more into the composer, so that the
// composer is taken from under keys being typed. The page's clock is the
// test's own and stands from before those keys: the time between two of his
// keys is then what the test lets pass, whatever the machine's load.
//
// What is held, twice over, once for each way the keys become his again:
//
// - the composer gone, every letter typed on is taken for nothing: the chat
//   stands as it stood, its reason in the composer's place, at the same
//   address, with no pane over it, and nothing is written, though the
//   letters come far enough apart that Done for now's own wait is long over
//   and they go on for longer than the quiet time in all;
// - after TYPING_QUIET_MS with no key, `p` opens the pane; and, the second
//   time, after a pointer's press and no time at all;
// - when hera's mark is gone the composer is back, and holds what he typed
//   into it, to the letter, and none of the letters that were taken for
//   nothing.
//
// And the same where his last key before the composer went was a chord that
// edits its text, Cmd-Backspace the first time and Cmd-Z the second (Ctrl
// with each outside the Mac): such a chord is typing (CC-218; audit-57's
// I3), where until then it ended his typing as every chord did, and the
// letters that followed it were keys of the chat.
//
// A device of the test's own, which writes nothing: no message is sent and
// nothing is typed into a pane. It leaves the device's draft in dev-prose's
// chat, which goes with the device.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { TYPING_QUIET_MS } from "../src/core/app/typing";
import { SETTLE_MS } from "../src/core/settle";
import { expect, LIVE_WAIT_MS, test } from "./fixtures";
import { PROSE, SYNCS } from "./support/appPage";
import { openChat, ownDevice, served } from "./support/chat";
import { digestOf, objectOf } from "./support/digest";
import { readEnv } from "./support/env";
import { openForm } from "./support/fleet";
import { ACT_WAIT_MS, alter, question, ROW_WAIT_MS, setVisibility, stopClock } from "./support/page";
import type { Watched } from "./support/page";

// hera's line for a chat that only the terminal can take (the gateway's README: `Answer at the terminal: <session> on <host>`).
const NEEDS_PANE = "Answer at the terminal: " + PROSE + " on hera";
// What he types into the composer before the sync that brings the mark is asked, and while its answer is on its way.
const BEGUN = "The words he is in the middle of";
const MORE = " typ";
// The letters he types on once the composer is gone: the keys of a chat, the keys that answer the item `j` would
// have gone on to, and the two that press a control that has the focus.
const LETTERS = ["j", "e", "z", "p", "y", "n", "1", "2", "o", "Enter", " ", "j"];
// How far apart those letters are typed, by the page's clock: longer than the wait of the chat's own controls after
// the bottom changed, under which Done for now would have been refused anyway, and well inside the quiet time.
const PACE_MS = SETTLE_MS + 100;
// How long the test may take: the fleet's pass that makes the chat a row, and two syncs.
const TYPED_TEST_MS = 240_000;

// Every POST that `seen` noted but the page's word of whether it is in front, which is no write of John's.
function posts(seen: Watched): string[] {
  return seen.paths("POST").filter((path) => !path.endsWith("/presence"));
}

// From now on the page's syncs are in the test's hands, for the chat `id`: each is kept back until `give`, and is
// then answered with hera's own answer and, after hera's own events, the chat as `mark` leaves it, hera's item with
// her mark that it needs the pane or without it, under a seq above every one the page holds and a `rev` above the
// one it was last given, as a later version of the item has: a copy of the same `rev` is the one the page keeps
// (mergeDisplay of src/core/positron/merge.ts). `asked` says how many syncs were kept back so far.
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

// The stage of the cases: dev-prose's chat on a device of the test's own, under the test's own clock, with what the
// cases do there.
interface TypedChat {
  page: Page;
  seen: Watched;
  chat: Locator;
  composer: Locator;
  pane: Locator;
  // The chat's id.
  id: string;
  stage: Staged;
  // The composer is taken from under keys being typed, holding `typed`; with `last`, his last key before it goes is that step's, made once `typed` stands.
  taken(typed: string, last?: () => Promise<void>): Promise<void>;
  // He types LETTERS on: none is a key, and nothing was written since the first `written` writes.
  typedOn(written: number): Promise<void>;
  // hera's mark is gone, and the composer is back, holding `typed`.
  givenBack(typed: string): Promise<void>;
}

async function typedChat(fresh: BrowserContext): Promise<TypedChat> {
  test.setTimeout(TYPED_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  // A question stands in the Inbox beside the chat, dev-menu's, asked anew where its session has answered. hera's
  // mark takes the chat out of the Inbox's rows (J123: an item that only its terminal answers is no row), and a chat
  // that was the Inbox's one row is then a screen the Inbox emptied under: beside a list that shows nothing the page
  // leaves it for the stream a moment later (J126; ui/App.tsx, INBOX_ZERO_CLEAR_MS), since CC-214 only once his
  // typing is over (e2e/typed-pane.spec.ts holds that it stands while he types). That is the page's rule, and no part
  // of what this case holds, which is what his letters do while the chat stands; the second row keeps the case clear
  // of it. A fleet just started asks dev-menu's and dev-permission's questions, so the file run alone had the row;
  // behind the files that answer both it had none, and before CC-214 the chat was gone at the first reading after
  // the letters (seen 2026-12-18, in the three desktop projects, behind e2e/item.spec.ts, e2e/choice.spec.ts and the
  // typed answer's files).
  openForm("dev-menu");
  const { page, seen } = await ownDevice(fresh, 0);
  await expect(question(page, "dev-menu"), "dev-menu's question, a row of the Inbox beside the chat").toBeVisible({ timeout: ROW_WAIT_MS });
  await openChat(page, PROSE);
  const chat = page.getByTestId("chat"), composer = page.getByTestId("composer"), line = page.getByTestId("freshness"), pane = page.getByTestId("pane");
  const id = (await chat.getAttribute("data-item")) ?? "";
  expect(id, "the chat on screen").not.toBe("");
  const address = page.url();
  const stage = await staged(page, seen, id);
  // The page syncs, as one that was hidden and is shown does; the sync's answer is in the test's hands.
  const syncAsked = async (): Promise<void> => {
    const before = stage.asked();
    await setVisibility(page, "hidden");
    await expect(line).toHaveAttribute("data-state", "hidden");
    await setVisibility(page, "visible");
    await expect.poll(() => stage.asked(), { message: "the page asked for its sync", timeout: LIVE_WAIT_MS }).toBeGreaterThan(before);
  };
  // The composer is taken from under keys being typed: `typed` is what it holds as it goes. Its sync is asked and
  // kept back; he types `MORE` into the field, which has the focus, under a clock that stands; and the answer, with
  // hera's mark, arrives with no key and no time between. With `last`, that step is his last key: it is made after
  // `MORE`, under the same clock.
  const taken = async (typed: string, last?: () => Promise<void>): Promise<void> => {
    stage.mark(true);
    await syncAsked();
    if (!(await composer.evaluate((field) => document.activeElement === field))) {
      await composer.click();
      // Continue at the end of the restored draft. On a phone a click in the
      // middle of the field can put the caret in the middle of a wrapped line.
      await composer.evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(field.value.length, field.value.length));
    }
    await expect(composer).toBeFocused();
    await stopClock(page);
    await page.keyboard.type(MORE);
    await expect(composer).toHaveValue(typed);
    if (last !== undefined) await last();
    stage.give();
    await expect(chat, "hera's mark took the composer").toHaveAttribute("data-bottom", "needsPane", { timeout: ACT_WAIT_MS });
    await expect(composer).toHaveCount(0);
    await expect(page.getByTestId("chat-reason"), "what he sees in the composer's place").toHaveText(NEEDS_PANE);
    await expect(page.getByTestId("chat-bottom-pane"), "the pane is offered, so `p` is a key of this screen").toBeVisible();
    expect(await page.evaluate(() => document.activeElement === document.body || document.activeElement === null), "the focus fell to no field and no control").toBe(true);
  };
  // He types on, each letter PACE_MS after the one before: none is a key.
  const typedOn = async (written: number): Promise<void> => {
    for (const letter of LETTERS) {
      await page.clock.runFor(PACE_MS);
      await page.keyboard.press(letter);
    }
    expect(LETTERS.length * PACE_MS, "the letters go on for longer than the quiet time in all").toBeGreaterThan(TYPING_QUIET_MS);
    await page.clock.runFor(PACE_MS);
    await expect(chat, "the chat stands as it stood").toHaveAttribute("data-item", id);
    await expect(chat).toHaveAttribute("data-bottom", "needsPane");
    await expect(page.getByTestId("item"), "no other item's screen was reached").toHaveCount(0);
    await expect(pane, "no pane was opened").toHaveCount(0);
    await expect(page.locator("dialog[open]"), "no sheet was opened").toHaveCount(0);
    expect(page.url(), "the address").toBe(address);
    expect(posts(seen).slice(written), "what was written since the composer went").toEqual([]);
  };
  // hera's mark is gone: the composer is back, and holds `typed`.
  const givenBack = async (typed: string): Promise<void> => {
    stage.mark(false);
    await syncAsked();
    stage.give();
    await expect(chat, "the chat takes text again").toHaveAttribute("data-bottom", "send", { timeout: ACT_WAIT_MS });
    await expect(composer, "the composer holds what he typed into it, and no letter that was taken for nothing").toHaveValue(typed);
  };
  return { page, seen, chat, composer, pane, id, stage, taken, typedOn, givenBack };
}

test("lettersTypedOnAfterTheComposerWasTakenFromUnderThemAreNoKeys", async ({ fresh }) => {
  const { page, seen, chat, composer, pane, id, stage, taken, typedOn, givenBack } = await typedChat(fresh);
  try {
    await composer.click();
    await page.keyboard.type(BEGUN);
    await expect(composer).toHaveValue(BEGUN);
    await expect(chat).toHaveAttribute("data-bottom", "send");

    // The first time: the keys are his again after the quiet time with no key.
    await taken(BEGUN + MORE);
    const written = posts(seen).length;
    await typedOn(written);
    await page.clock.runFor(TYPING_QUIET_MS - PACE_MS - 1);
    await page.keyboard.press("p");
    await expect(pane, "a key a moment inside the quiet time is a letter still").toHaveCount(0);
    await page.clock.runFor(TYPING_QUIET_MS);
    await page.clock.resume();
    await page.keyboard.press("p");
    await expect(pane, "after the quiet time `p` opens the pane").toBeVisible({ timeout: ACT_WAIT_MS });
    expect(posts(seen).slice(written), "what was written meanwhile").toEqual([]);
    await page.keyboard.press("Escape");
    await expect(pane).toHaveCount(0);
    await expect(chat).toHaveAttribute("data-item", id);
    await givenBack(BEGUN + MORE);

    // The second time: the keys are his again at a pointer's press, with no time between.
    await taken(BEGUN + MORE + MORE);
    await typedOn(written);
    await page.getByTestId("chat-reason").click();
    await page.keyboard.press("p");
    await page.clock.resume();
    await expect(pane, "after a pointer's press `p` opens the pane at once").toBeVisible({ timeout: ACT_WAIT_MS });
    expect(posts(seen).slice(written), "what was written in all").toEqual([]);
    await page.keyboard.press("Escape");
    await expect(pane).toHaveCount(0);
    await givenBack(BEGUN + MORE + MORE);
  } finally {
    stage.give();
    await stage.end();
  }
});

// CC-218; audit-57's I3. His last key before the composer goes is a chord that edits its text. Until CC-218 every
// chord ended his typing (core/app/typing.ts), so the letters he typed on after such a chord were keys of the chat:
// `j` went on to the next item and `e` was Done for now, a write. The chord is the platform's own, Cmd with the key
// on the Mac and Ctrl elsewhere, pressed as a keyboard sends it, the modifier first; what it does to the text is the
// engine's, and the case reads what the composer holds after it, which is what the composer holds again once hera's
// mark is gone. The first time the chord takes text out, the line to the caret or the word before it, and the keys
// are his again after the quiet time; the second it is an undo, and they are his again at a pointer's press. What he
// typed before stands on a line of its own, which neither chord takes, so that the composer holds text throughout
// and the chat's bottom is the same under both.
test("lettersTypedOnAfterAChordThatEditsTheComposersTextAreNoKeys", async ({ fresh }) => {
  const { page, seen, chat, composer, pane, id, stage, taken, typedOn, givenBack } = await typedChat(fresh);
  // The chord `key` with the platform's modifier is his last key, and `held` then says what the composer holds.
  let held = "";
  const chord = (key: string) => async (): Promise<void> => {
    await page.keyboard.press("ControlOrMeta+" + key);
    await expect(composer, "the chord left the focus in the composer").toBeFocused();
    held = await composer.inputValue();
  };
  try {
    await composer.click();
    await page.keyboard.type(BEGUN);
    await page.keyboard.press("Enter");
    const begun = BEGUN + "\n";
    await expect(composer).toHaveValue(begun);
    await expect(chat).toHaveAttribute("data-bottom", "send");

    // The first time: text taken out by the chord, and the keys his again after the quiet time with no key.
    await taken(begun + MORE, chord("Backspace"));
    expect([held.startsWith(BEGUN), held.length < (begun + MORE).length], "the chord took text out of the composer, and left his first line: " + JSON.stringify(held)).toEqual([true, true]);
    const written = posts(seen).length;
    await typedOn(written);
    await page.clock.runFor(TYPING_QUIET_MS - PACE_MS - 1);
    await page.keyboard.press("p");
    await expect(pane, "a key a moment inside the quiet time is a letter still").toHaveCount(0);
    await page.clock.runFor(TYPING_QUIET_MS);
    await page.clock.resume();
    await page.keyboard.press("p");
    await expect(pane, "after the quiet time `p` opens the pane").toBeVisible({ timeout: ACT_WAIT_MS });
    expect(posts(seen).slice(written), "what was written meanwhile").toEqual([]);
    await page.keyboard.press("Escape");
    await expect(pane).toHaveCount(0);
    await expect(chat).toHaveAttribute("data-item", id);
    const first = held;
    await givenBack(first);

    // The second time: an undo, and the keys his again at a pointer's press, with no time between.
    await taken(first + MORE, chord("z"));
    await typedOn(written);
    await page.getByTestId("chat-reason").click();
    await page.keyboard.press("p");
    await page.clock.resume();
    await expect(pane, "after a pointer's press `p` opens the pane at once").toBeVisible({ timeout: ACT_WAIT_MS });
    expect(posts(seen).slice(written), "what was written in all").toEqual([]);
    await page.keyboard.press("Escape");
    await expect(pane).toHaveCount(0);
    expect([held.startsWith(BEGUN), held.length < (first + MORE).length], "the undo took back some of what he typed last, and left his first line: " + JSON.stringify(held)).toEqual([true, true]);
    await givenBack(held);
  } finally {
    stage.give();
    await stage.end();
  }
});
