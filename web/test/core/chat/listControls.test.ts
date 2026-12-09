// The write controls of a chat's list (the system design's S7.7 and S6.6):
// which of Undo and Send again stands under a message of John's, and that
// neither takes a tap for the settle time after the controls of the list
// changed, nor while a write of the list's is under way.
//
// `ChatView.undoable(_:)` of ChatView.swift is the first case's rule, which
// the native screen kept in its view; no Swift test names it. The wait and
// the one write at a time are this client's own (the pre-flight's rule of
// stillness), and no Swift test names them.
import { describe, expect, it } from "vitest";
import { chatEntries } from "../../../src/core/chat/entries";
import { ListControls, SAME_PLACE_PX, boxChanged, changed, placesMoved, rowControls } from "../../../src/core/chat/listControls";
import type { Places } from "../../../src/core/chat/listControls";
import { BottomStill } from "../../../src/core/chat/still";
import type { Strip } from "../../../src/core/item/strip";
import { SETTLE_MS } from "../../../src/core/settle";
import type { ChatMessage } from "../../../src/core/wire/events";
import { handover } from "../../support/chat";
import { TestClock, settle } from "../../support/clock";

const CHAT = "chat:e6f7a8b9-1794060000";
const HOLD = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b";

// John's message of the handover chat, hera's `Held: nothing sent` with Send again, and the agent's first.
const held = handover[2]!;
const agents = handover[0]!;

// That message while its hold runs, as the chat lists it from hera's 202 on.
function inHold(holdId: string | null = HOLD): ChatMessage {
  return { ...held, delivery: { ...held.delivery!, state: "in_hold", line: "Sending in 5 s", hold_id: holdId, resend: false } };
}

// The flow's strip for a message to the chat, in the hold `holdId`.
function strip(over: Partial<Strip> = {}): Strip {
  return { text: "Message to archive-migrate \u00B7 Undo", undoable: true, tone: "neutral", target: CHAT, untilMs: null, holdId: HOLD, ...over };
}

function controls(clock: TestClock): ListControls {
  return new ListControls({ now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
}

const entriesOf = (messages: readonly ChatMessage[]) => chatEntries(messages, "UTC");

describe("the write controls under John's messages", () => {
  it("undoStandsUnderAMessageInItsHoldWhileTheStripOffersThatHoldsUndo", () => {
    expect(rowControls(inHold(), strip(), CHAT)).toEqual({ undo: true, sendAgain: false });
    // No strip; a strip that offers no Undo, as an outcome's; one of another hold; one hera has not named a hold for; and one of another chat's write.
    for (const other of [null, strip({ undoable: false }), strip({ holdId: "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d" }), strip({ holdId: null }), strip({ target: "chat:48d63b54-1793914207" })])
      expect(rowControls(inHold(), other, CHAT), JSON.stringify(other)).toEqual({ undo: false, sendAgain: false });
    // A message that names no hold, and one that has left its hold though it still names one.
    expect(rowControls(inHold(null), strip({ holdId: null }), CHAT).undo).toBe(false);
    expect(rowControls({ ...inHold(), delivery: { ...inHold().delivery!, state: "sending" } }, strip(), CHAT).undo).toBe(false);
  });

  it("sendAgainStandsWhereHeraOffersIt", () => {
    expect([held.delivery?.state, held.delivery?.resend]).toEqual(["held_unsent", true]);
    expect(rowControls(held, null, CHAT)).toEqual({ undo: false, sendAgain: true });
    expect(rowControls({ ...held, delivery: { ...held.delivery!, resend: false } }, null, CHAT)).toEqual({ undo: false, sendAgain: false });
  });

  // CC-170: while hera marks a chat as one that takes no text, as while its session stands in a question, she refuses a Send again to it. It is
  // then not offered (J123: a control he cannot use is not drawn), and is offered again once the chat takes text; an Undo is the hold's still.
  it("sendAgainIsNotOfferedWhileTheChatTakesNoText", () => {
    expect([rowControls(held, null, CHAT, true), rowControls(held, null, CHAT, false)]).toEqual([{ undo: false, sendAgain: false }, { undo: false, sendAgain: true }]);
    expect(rowControls(inHold(), strip(), CHAT, true)).toEqual({ undo: true, sendAgain: false });
    const clock = new TestClock(), list = controls(clock), entries = entriesOf([held]);
    expect([list.drawn(entries, null, CHAT).rows.get(held.message_id), list.drawn(entries, null, CHAT, true).rows.size, list.drawn(entries, null, CHAT, false).rows.get(held.message_id)])
      .toEqual([{ undo: false, sendAgain: true }, 0, { undo: false, sendAgain: true }]);
  });

  it("onlyAMessageOfJohnsHasAControl", () => {
    expect(rowControls(agents, strip(), CHAT)).toEqual({ undo: false, sendAgain: false });
    // A sender this build does not know, though the message carries a delivery; and a message of John's that carries none.
    expect(rowControls({ ...inHold(), from: "robot" }, strip(), CHAT)).toEqual({ undo: false, sendAgain: false });
    expect(rowControls({ ...held, delivery: null }, strip(), CHAT)).toEqual({ undo: false, sendAgain: false });
  });
});

describe("the stillness of the list's write controls", () => {
  it("aListWithNoWriteControlWaitsForNothing", () => {
    const clock = new TestClock(), list = controls(clock);
    const drawn = list.drawn(entriesOf(handover.slice(0, 2)), null, CHAT);
    expect([drawn.waits, drawn.rows.size, clock.pending, list.changes.get()]).toEqual([false, 0, 0, 0]);
  });

  it("theControlsWaitASettleTimeFromTheirFirstDrawing", async () => {
    const clock = new TestClock(), list = controls(clock);
    const first = list.drawn(entriesOf(handover), null, CHAT);
    expect([...first.rows]).toEqual([[held.message_id, { undo: false, sendAgain: true }]]);
    // The wait is the settle time's alone, with no write of the list's under way: its controls are drawn as ready.
    expect([first.waits, first.settles, clock.pending]).toEqual([true, true, 1]);
    // Drawn again meanwhile, the same controls still wait, and to the same end.
    await clock.advance(SETTLE_MS - 1);
    expect([list.drawn(entriesOf(handover), null, CHAT).waits, list.changes.get(), clock.pending]).toEqual([true, 0, 1]);
    // Once the time is over the list is told to draw again, and nothing waits.
    await clock.advance(1);
    expect([list.changes.get(), clock.pending]).toEqual([1, 0]);
    expect([list.drawn(entriesOf(handover), null, CHAT).waits, list.drawn(entriesOf(handover), null, CHAT).settles]).toEqual([false, false]);
    expect(clock.pending).toBe(0);
    // A write of the list's under way is no settle time: its controls wait, and are drawn so.
    let end: () => void = () => undefined;
    const writing = list.run(() => new Promise<void>((resolve) => { end = resolve; }));
    expect([list.drawn(entriesOf(handover), null, CHAT).waits, list.drawn(entriesOf(handover), null, CHAT).settles]).toEqual([true, false]);
    end();
    await writing;
  });

  // The hold of a message ends and hera holds it unsent: Send again comes
  // where Undo stood a moment ago, and a tap that was meant for Undo sends
  // nothing again.
  it("sendAgainThatTakesUndosPlaceWaits", async () => {
    const clock = new TestClock(), list = controls(clock);
    const sent = [handover[0]!, handover[1]!, inHold()];
    expect([...list.drawn(entriesOf(sent), strip(), CHAT).rows]).toEqual([[held.message_id, { undo: true, sendAgain: false }]]);
    await clock.advance(SETTLE_MS);
    expect(list.drawn(entriesOf(sent), strip(), CHAT).waits).toBe(false);
    const after = list.drawn(entriesOf(handover.slice(0, 3)), null, CHAT);
    expect([...after.rows]).toEqual([[held.message_id, { undo: false, sendAgain: true }]]);
    expect(after.waits).toBe(true);
    let wrote = 0;
    await list.run(() => { wrote += 1; return Promise.resolve(); });
    expect(wrote).toBe(0);
    await clock.advance(SETTLE_MS);
    expect(list.drawn(entriesOf(handover.slice(0, 3)), null, CHAT).waits).toBe(false);
    await list.run(() => { wrote += 1; return Promise.resolve(); });
    expect(wrote).toBe(1);
  });

  // W7's Task 23 (by default, pending John's Q29): the list's element is made anew only when what it draws from is another
  // value (ui/chat/MessageList.tsx), and a drawing of the screen at each key asks here. So the controls are one map for as
  // long as the list offers the same ones, a list that offers none included, and another once it offers others.
  it("aDrawingThatOffersTheSameControlsGivesTheSameMapItself", async () => {
    const clock = new TestClock(), list = controls(clock);
    const none = list.drawn(entriesOf(handover.slice(0, 2)), null, CHAT).rows;
    expect([none.size, list.drawn(entriesOf(handover.slice(0, 2)), null, CHAT).rows === none, list.drawn([], null, CHAT).rows === none]).toEqual([0, true, true]);
    const first = list.drawn(entriesOf(handover), null, CHAT).rows;
    expect([first === none, [...first]]).toEqual([false, [[held.message_id, { undo: false, sendAgain: true }]]]);
    // The same controls of other entries, as after a message of the agent's joined, while they wait and once they do not.
    const more = [...handover, { ...agents, message_id: "m-9001", seq: held.seq + 20 }];
    expect([list.drawn(entriesOf(handover), null, CHAT).rows === first, list.drawn(entriesOf(more), strip(), CHAT).rows === first]).toEqual([true, true]);
    await clock.advance(SETTLE_MS);
    list.moved();
    expect(list.drawn(entriesOf(handover), null, CHAT).rows === first).toBe(true);
    // Other controls: Undo where Send again stood, and then none.
    const undo = list.drawn(entriesOf([handover[0]!, handover[1]!, inHold()]), strip(), CHAT).rows;
    expect([undo === first, [...undo]]).toEqual([false, [[held.message_id, { undo: true, sendAgain: false }]]]);
    const gone = list.drawn(entriesOf(handover.slice(0, 2)), null, CHAT).rows;
    expect([gone === undo, gone.size, list.drawn(entriesOf(handover.slice(0, 2)), null, CHAT).rows === gone]).toEqual([false, 0, true]);
  });

  it("aChangeInsideTheWaitBeginsItAnew", async () => {
    const clock = new TestClock(), list = controls(clock);
    list.drawn(entriesOf(handover), null, CHAT);
    await clock.advance(200);
    // A second message with a control joins the list.
    const second = { ...held, message_id: "9f0a1b2c-3d4e-4f5a-8b6c-7d8e9f0a1b2c", seq: held.seq + 10 };
    expect(list.drawn(entriesOf([...handover, second]), null, CHAT).waits).toBe(true);
    await clock.advance(SETTLE_MS - 200);
    expect(list.drawn(entriesOf([...handover, second]), null, CHAT).waits).toBe(true);
    await clock.advance(200);
    expect(list.drawn(entriesOf([...handover, second]), null, CHAT).waits).toBe(false);
    expect(clock.pending).toBe(0);
  });

  // The screen moved the list: a message joined a list that stands at its
  // end, or the list went to its end at an act of John's. The controls are
  // the same, and each stands elsewhere: the Send again of one message may
  // stand where another's stood a moment ago.
  it("aMoveOfTheListBeginsTheWaitAnewThoughItsControlsAreTheSame", async () => {
    const clock = new TestClock(), list = controls(clock);
    list.drawn(entriesOf(handover), null, CHAT);
    await clock.advance(SETTLE_MS);
    expect([list.drawn(entriesOf(handover), null, CHAT).waits, clock.pending]).toEqual([false, 0]);
    const told = list.changes.get();
    list.moved();
    expect(list.changes.get()).toBe(told + 1);                       // the list is drawn again, waiting
    // A tap takes nothing from the move on, before any drawing.
    let wrote = 0;
    await list.run(() => { wrote += 1; return Promise.resolve(); });
    expect(wrote).toBe(0);
    expect([list.drawn(entriesOf(handover), null, CHAT).waits, clock.pending]).toEqual([true, 1]);
    await clock.advance(SETTLE_MS - 1);
    expect(list.drawn(entriesOf(handover), null, CHAT).waits).toBe(true);
    await clock.advance(1);
    expect([list.changes.get(), list.drawn(entriesOf(handover), null, CHAT).waits, clock.pending]).toEqual([told + 2, false, 0]);
    await list.run(() => { wrote += 1; return Promise.resolve(); });
    expect(wrote).toBe(1);
  });

  it("aMoveInsideTheWaitBeginsItAnew", async () => {
    const clock = new TestClock(), list = controls(clock);
    list.drawn(entriesOf(handover), null, CHAT);
    await clock.advance(200);
    list.moved();
    await clock.advance(SETTLE_MS - 200);                            // the first wait's timer: the list is drawn again, and waits on
    expect(list.drawn(entriesOf(handover), null, CHAT).waits).toBe(true);
    await clock.advance(199);
    expect(list.drawn(entriesOf(handover), null, CHAT).waits).toBe(true);
    await clock.advance(1);
    expect([list.drawn(entriesOf(handover), null, CHAT).waits, clock.pending]).toEqual([false, 0]);
  });

  it("aMoveOfAListWithNoWriteControlHoldsNothingAndTellsNoOne", async () => {
    const clock = new TestClock(), list = controls(clock);
    list.moved();                                                    // before any drawing
    list.drawn(entriesOf(handover.slice(0, 2)), null, CHAT);
    list.moved();
    expect([list.changes.get(), clock.pending, list.drawn(entriesOf(handover.slice(0, 2)), null, CHAT).waits]).toEqual([0, 0, false]);
    // A control that comes later waits from its own first drawing, as ever, and a list that has gone is told of no move.
    list.drawn(entriesOf(handover), null, CHAT);
    await clock.advance(SETTLE_MS);
    const told = list.changes.get();
    list.gone();
    list.moved();
    expect([list.changes.get(), clock.pending]).toEqual([told, 0]);
  });

  it("controlsThatAllGoLeaveNothingToWait", async () => {
    const clock = new TestClock(), list = controls(clock);
    list.drawn(entriesOf(handover), null, CHAT);
    await clock.advance(SETTLE_MS);
    const gone = list.drawn(entriesOf(handover.slice(0, 2)), null, CHAT);
    expect([gone.waits, gone.rows.size, clock.pending]).toEqual([false, 0, 0]);
  });

  // The fix wave's W10, its second guard: the list's controls follow the
  // clock of the chat's bottom. When the bottom moves, its height may be
  // another, and with it the list's box and where every row stands: Send
  // again and Undo wait as everything in the bottom does.
  it("theListsControlsWaitWhenTheBottomMoves", async () => {
    const clock = new TestClock(), list = controls(clock), still = new BottomStill(clock.now);
    const unfollow = list.follow(still);
    list.drawn(entriesOf(handover), null, CHAT);
    await clock.advance(SETTLE_MS);
    expect(list.drawn(entriesOf(handover), null, CHAT).waits).toBe(false);
    const told = list.changes.get();
    let wrote = 0;
    const write = (): Promise<void> => { wrote += 1; return Promise.resolve(); };
    still.moved();
    expect([list.changes.get(), list.drawn(entriesOf(handover), null, CHAT).waits]).toEqual([told + 1, true]);
    await list.run(write);
    await clock.advance(SETTLE_MS - 1);
    await list.run(write);
    expect([wrote, list.drawn(entriesOf(handover), null, CHAT).waits]).toEqual([0, true]);
    await clock.advance(1);
    expect(list.drawn(entriesOf(handover), null, CHAT).waits).toBe(false);
    await list.run(write);
    expect(wrote).toBe(1);
    // Once it follows no longer, as when the screen takes another model, the bottom's moves are not its own.
    unfollow();
    still.moved();
    expect(list.drawn(entriesOf(handover), null, CHAT).waits).toBe(false);
  });
});

// The fix wave's W10, its first guard: whether a step of the list's scroll
// left its rows elsewhere on screen, or changed its box, is decided here, of
// two measures of where the rows stand. The list's adapter takes the
// measures and tells the controls (ui/chat/listScroll.ts).
describe("where the list's rows stand", () => {
  // What shows is `height` tall, of a list that draws 2,000 pixels unless said otherwise.
  const places = (height: number, rows: [string, number][], contentHeight: number = 2000): Places => ({ height, contentHeight, rows: new Map(rows) });
  const before = places(600, [["m-1", -120], ["m-2", 80], ["m-3", 380]]);

  it("theRowsMovedWhenTheBoxChangedOrARowDrawnInBothStandsElsewhere", () => {
    // 1. Nothing was measured before: there is nothing to have moved from.
    expect(placesMoved(null, before)).toBe(false);
    // 2. The same rows in the same places under the same height.
    expect(placesMoved(before, places(600, [["m-1", -120], ["m-2", 80], ["m-3", 380]]))).toBe(false);
    // 3. What shows of the list is another height, though no row moved: rows are uncovered, or covered, where the bottom's edge stood.
    expect([placesMoved(before, places(900, [["m-1", -120], ["m-2", 80], ["m-3", 380]])), placesMoved(before, places(300, [["m-1", -120], ["m-2", 80], ["m-3", 380]]))])
      .toEqual([true, true]);
    // 4. A row drawn in both stands elsewhere, one of them or all.
    expect(placesMoved(before, places(600, [["m-1", -120], ["m-2", 80], ["m-3", 420]]))).toBe(true);
    expect(placesMoved(before, places(600, [["m-1", 180], ["m-2", 380], ["m-3", 680]]))).toBe(true);
    // 5. Rows that came or went moved none of those that stayed.
    expect(placesMoved(before, places(600, [["m-0", -320], ["m-1", -120], ["m-2", 80], ["m-3", 380], ["m-4", 480]]))).toBe(false);
    expect(placesMoved(before, places(600, [["m-2", 80]]))).toBe(false);
    expect(placesMoved(places(600, []), before)).toBe(false);
  });

  it("aHairIsTheSamePlaceAndHalfAPixelIsAnother", () => {
    expect(SAME_PLACE_PX).toBe(0.5);
    expect(placesMoved(before, places(600, [["m-2", 80.3]]))).toBe(false);
    expect(placesMoved(before, places(600, [["m-2", 80.5]]))).toBe(true);
    expect(placesMoved(before, places(600, [["m-2", 79.5]]))).toBe(true);
    expect([placesMoved(before, places(600.3, [])), placesMoved(before, places(600.5, []))]).toEqual([false, true]);
  });

  // A scroll of John's puts the rows where he wants them, and cannot change what shows of the list: the box is asked of then.
  it("theBoxChangedWhenWhatShowsOfTheListIsAnotherHeight", () => {
    expect(boxChanged(null, before)).toBe(false);
    expect(boxChanged(before, places(600, [["m-1", 500]]))).toBe(false);
    expect([boxChanged(before, places(900, [["m-1", -120]])), boxChanged(before, places(599, []))]).toEqual([true, true]);
    // What the list draws is no part of its box.
    expect(boxChanged(before, places(600, [["m-1", -120]], 1900))).toBe(false);
  });

  // W7's Task 23 (the fix wave's parked B2). Nor can his scroll change the height of what the list draws: where that is
  // another under a scroll event taken for his, the browser may have bounded the offset for it, and the rows stand where no
  // scroll of his put them. So of a scroll of John's both sizes are asked, and never where a row stands.
  it("theSizesChangedWhenTheListShowsOrDrawsAnotherHeight", () => {
    expect(changed(null, before)).toBe(false);
    // His scroll alone: every row stands elsewhere, and neither size is another.
    expect(changed(before, places(600, [["m-1", 180], ["m-2", 380], ["m-3", 680]]))).toBe(false);
    // The content shrank, as when a message's line went; and grew, the safe side, though a list that grows at its end moves no row.
    expect([changed(before, places(600, [["m-1", -80], ["m-2", 120], ["m-3", 420]], 1960)), changed(before, places(600, [["m-1", -120]], 2100))]).toEqual([true, true]);
    // The box, as ever.
    expect([changed(before, places(900, [["m-1", -120]])), changed(before, places(599, []))]).toEqual([true, true]);
    // A hair is the same height, and half a pixel another.
    expect([changed(before, places(600, [], 2000.3)), changed(before, places(600, [], 2000.5)), changed(before, places(600, [], 1999.5))]).toEqual([false, true, true]);
  });
});

describe("a write of the list's", () => {
  it("holdsEveryControlUntilItHasItsAnswerAndASecondIsNotBegun", async () => {
    const clock = new TestClock(), list = controls(clock);
    list.drawn(entriesOf(handover), null, CHAT);
    await clock.advance(SETTLE_MS);
    const before = list.changes.get();
    let answer: () => void = () => undefined;
    const begun: string[] = [];
    const first = list.run(() => { begun.push("first"); return new Promise<void>((resolve) => { answer = resolve; }); });
    // Held from the tap itself, before anything is waited for, and the list is told to draw so.
    expect([begun, list.drawn(entriesOf(handover), null, CHAT).waits, list.changes.get()]).toEqual([["first"], true, before + 1]);
    await list.run(() => { begun.push("second"); return Promise.resolve(); });
    expect(begun).toEqual(["first"]);
    answer();
    await first;
    expect([list.drawn(entriesOf(handover), null, CHAT).waits, list.changes.get()]).toEqual([false, before + 2]);
  });

  it("thatFailsLetsTheControlsGoAllTheSame", async () => {
    const clock = new TestClock(), list = controls(clock);
    list.drawn(entriesOf(handover), null, CHAT);
    await clock.advance(SETTLE_MS);
    await expect(list.run(() => Promise.reject(new Error("no answer")))).rejects.toThrow("no answer");
    expect(list.drawn(entriesOf(handover), null, CHAT).waits).toBe(false);
  });

  it("aListThatHasGoneKeepsNoTimerBeginsNoWriteAndTellsNoOne", async () => {
    const clock = new TestClock(), list = controls(clock);
    list.drawn(entriesOf(handover), null, CHAT);
    expect(clock.pending).toBe(1);
    list.gone();
    expect(clock.pending).toBe(0);
    await clock.advance(SETTLE_MS);
    let wrote = 0;
    await list.run(() => { wrote += 1; return Promise.resolve(); });
    await settle();
    expect([wrote, list.changes.get()]).toEqual([0, 0]);
  });
});
