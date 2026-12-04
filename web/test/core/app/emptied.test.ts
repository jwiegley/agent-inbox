// The screen beside a list that shows nothing (J126; the lead's rulings of 2026-12-03): what the page keeps to know
// that the list emptied under the screen in front, and that a chat he opened from an item is his until he has sent
// in it. The record is core's own (src/core/app/emptied.ts); ui/App.tsx reads it in each drawing and times the clearing.
import { describe, expect, it } from "vitest";
import { EmptiedUnder } from "../../../src/core/app/emptied";
import type { FrontNow } from "../../../src/core/app/emptied";

const ITEM = "qna:2b3b5c56de32", OTHER = "qna:4a5b6c7d8e9f", CHAT = "chat:de0e0001-1794100000";
const at = (over: Partial<FrontNow>): FrontNow => ({ onItemRoute: true, id: ITEM, showing: 1, pushedOverAnItem: false, strip: null, messageWaits: false, ...over });

describe("the screen beside a list that shows nothing", () => {
  it("theMarkIsSetWhileTheListShowsSomethingAndPassesToTheScreenThatTakesTheFrontsPlace", () => {
    const seen = new EmptiedUnder();
    // A screen opened at a list that shows nothing, from Read, the Fleet or a link: it never had the mark.
    expect(seen.drawn(at({ showing: 0 }))).toEqual({ had: false, unsent: false });
    expect(seen.drawn(at({ showing: null }))).toEqual({ had: false, unsent: false });
    // The list shows something while it stands: the list can empty under it from now on.
    expect(seen.drawn(at({ showing: 2 }))).toEqual({ had: true, unsent: false });
    expect(seen.drawn(at({ showing: 0 }))).toEqual({ had: true, unsent: false });
    // The pass goes on to another item, and then no screen is in front for a moment: the mark is the route's, and stays.
    expect(seen.drawn(at({ id: OTHER, showing: 0 }))).toEqual({ had: true, unsent: false });
    expect(seen.drawn(at({ id: null, showing: 0 }))).toEqual({ had: true, unsent: false });
    expect(seen.drawn(at({ id: ITEM, showing: 0 }))).toEqual({ had: true, unsent: false });
    // Any other route lets it go: the next screen of an item's route begins without it.
    expect(seen.drawn(at({ onItemRoute: false, id: null }))).toEqual({ had: false, unsent: false });
    expect(seen.drawn(at({ id: OTHER, showing: 0 }))).toEqual({ had: false, unsent: false });
  });

  // Chat about this on the Inbox's last item: its row leaves at that press, and the session's chat is pushed over it, in front in that very drawing.
  it("aChatHeOpenedFromTheLastItemHasTheMarkAndStandsUntilHeHasSentInIt", () => {
    const seen = new EmptiedUnder();
    expect(seen.drawn(at({ showing: 1 })).had).toBe(true);
    // The held Chat's own strip stands as the chat comes: it is of the item, and is no send in the chat.
    const held = { target: ITEM, undoable: true };
    const opened = at({ id: CHAT, showing: 0, pushedOverAnItem: true, strip: held });
    expect(seen.drawn(opened)).toEqual({ had: true, unsent: true });
    // However long he thinks, with the strip gone and whatever he has written and not sent: it is his to keep.
    for (const strip of [held, { target: ITEM, undoable: false }, null]) expect(seen.drawn({ ...opened, strip })).toEqual({ had: true, unsent: true });
    // He sends: the message is in its hold, its Undo offered. Not yet through.
    const sending = { target: CHAT, undoable: true };
    expect(seen.drawn({ ...opened, strip: sending })).toEqual({ had: true, unsent: true });
    // hera has it: the strip reads the outcome, without Undo, and then goes. The chat is cleared as any screen is.
    expect(seen.drawn({ ...opened, strip: { target: CHAT, undoable: false } })).toEqual({ had: true, unsent: false });
    expect(seen.drawn({ ...opened, strip: null })).toEqual({ had: true, unsent: false });
  });

  it("aMessageThatWaitsInTheOutboxIsSentAndNotThrough", () => {
    const seen = new EmptiedUnder();
    seen.drawn(at({ showing: 1 }));
    const opened = at({ id: CHAT, showing: 0, pushedOverAnItem: true });
    expect(seen.drawn(opened).unsent).toBe(true);
    // hera is out of reach: his message waits in the outbox, and the chat stands with it.
    expect(seen.drawn({ ...opened, messageWaits: true })).toEqual({ had: true, unsent: true });
    // It has gone: sent, and through.
    expect(seen.drawn(opened)).toEqual({ had: true, unsent: false });
  });

  it("onlyAChatPushedOverAnItemIsHeldSoAndAnotherScreenInFrontLetsGoOfIt", () => {
    const seen = new EmptiedUnder();
    seen.drawn(at({ showing: 1 }));
    // A chat the pass came to, or one opened from its own row, is no screen he opened from an item: the list empties under it as under an item.
    expect(seen.drawn(at({ id: CHAT, showing: 0 }))).toEqual({ had: true, unsent: false });
    // A strip that stood for the chat as it came to the front, of a write before this visit, is no send of this one.
    const before = new EmptiedUnder(), old = { target: CHAT, undoable: false };
    before.drawn(at({ showing: 1 }));
    expect(before.drawn(at({ id: CHAT, showing: 0, pushedOverAnItem: true, strip: old }))).toEqual({ had: true, unsent: true });
    expect(before.drawn(at({ id: CHAT, showing: 0, pushedOverAnItem: true, strip: old }))).toEqual({ had: true, unsent: true });
    // He goes back to the item under it: the chat is let go, and opened again it is held anew.
    expect(before.drawn(at({ id: ITEM, showing: 0 }))).toEqual({ had: true, unsent: false });
    expect(before.drawn(at({ id: CHAT, showing: 0, pushedOverAnItem: true }))).toEqual({ had: true, unsent: true });
  });
});
