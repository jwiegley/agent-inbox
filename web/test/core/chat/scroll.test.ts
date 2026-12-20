// Where a chat's list stands, and what brings its end into sight (the system
// design's S7.2; the design, section 8; the chat plan's Review Focus 4): the
// native rule, the browser's rule around it, and the place kept. Four
// groups, each named for where its tests come from.
//
// The first is ChatScrollTests.swift, its 21 tests on `ChatScroll`, those of
// the opening turned to this client's own rule since J226 (2026-12-16): every
// chat opens at its end, whatever John has seen of it, where the native rule
// opened a chat with an unread agent message at the first of them.
//
// The second is the chat plan's own cases on `ChatList`, the browser's rule
// around that one, and on the place kept: a browser has no scroll phases, so
// every scroll event the screen cannot prove its own is John's, a move
// refused while he scrolls is never made later, and a list that does not
// stand at its end keeps what he reads where it was. The last is this
// client's own, what those leave open, and the two places where the rule
// goes beyond the plan's words, each for what the end-to-end run found after
// Send again: John's own act ends his scroll, and the browser's bound of the
// offset, which a layout must prove, is no scroll of his.
//
// And a fourth, the pointer at rest (CC-213): while a mouse rests on the
// list, nothing that hera brings moves it, the end it is left short of is
// owed until the pointer has left, and what is John's own is never held.
//
// Time is the test's clock, moved by hand; nothing here sleeps.
import { beforeEach, describe, expect, it } from "vitest";
import { HIS_MS } from "../../../src/core/chat/ground";
import {
  BOUND_WITHIN_PX, ChatList, ChatScroll, EARLIER_AT_PX, ROOM_SLACK_PX, SLACK_PX, USER_SCROLL_QUIET_MS, anchorOf, boundBy, endOffset, keepPlace, roomFor, standsAtEnd,
} from "../../../src/core/chat/scroll";
import type { Measure, RowBox, ScrollInput } from "../../../src/core/chat/scroll";
import { TestClock } from "../../support/clock";

let clock: TestClock;

beforeEach(() => {
  clock = new TestClock();
});

// A list of twelve entries, 2,000 pixels tall, of which 600 show, scrolled
// `offset` from its top, unless said otherwise: its end is at 1,400.
const at = (offset: number, contentHeight = 2000, visibleHeight = 600, listed = 12): Measure => ({ listed, contentHeight, visibleHeight, offset });

// A list over the test's clock that opened at its end and whose move there
// came back as its own scroll event.
function listAtEnd(): ChatList {
  const list = new ChatList(clock.now);
  list.open(at(0));
  list.applied(1400, at(1400));
  list.scrolled(at(1400));
  return list;
}

describe("ChatScrollTests.swift", () => {
  // A list of `listed` entries, `content` pixels tall, of which `visible`
  // show over the pinned bottom, scrolled `offset` from its top.
  const measure = (listed: number, content: number, visible: number, offset: number): Measure => ({ listed, contentHeight: content, visibleHeight: visible, offset });

  // The measure.

  it("aListStandsAtItsEndWithinEightPointsOfIt", () => {
    expect(standsAtEnd(measure(6, 900, 500, 400))).toBe(true);
    expect(standsAtEnd(measure(6, 900, 500, 392))).toBe(true);
    expect(standsAtEnd(measure(6, 900, 500, 391))).toBe(false);
    expect(standsAtEnd(measure(6, 900, 500, 0))).toBe(false);
    // Pulled past its end, as a drag's bounce does, it stands there too.
    expect(standsAtEnd(measure(6, 900, 500, 430))).toBe(true);
  });

  it("aListThatShowsWholeStandsAtItsEnd", () => {
    expect(standsAtEnd(measure(2, 300, 500, 0))).toBe(true);
  });

  // A list that holds no entry stands nowhere: the entries drawn into it
  // before the chat's opening are left where they are drawn, and it is the
  // opening that takes them to their end.
  it("entriesDrawnBeforeTheOpeningAreNotTakenToTheirEnd", () => {
    const empty = measure(0, 0, 500, 0);
    expect([standsAtEnd(empty), standsAtEnd(measure(0, 32, 500, 0))]).toEqual([false, false]);
    const scroll = new ChatScroll();
    expect(scroll.measured(measure(0, 0, 874, 0), empty, false)).toBeNull();
    expect(scroll.standsAtEnd).toBe(false);
    expect(scroll.measured(empty, measure(6, 900, 500, 0), false)).toBeNull();
    expect(scroll.standsAtEnd).toBe(false);
  });

  // The opening.

  // J226: the opening asks nothing of what John has seen of the chat, and its one move is to the list's end.
  it("aChatOpensAtItsEndWhateverJohnHasSeenOfIt", () => {
    const scroll = new ChatScroll();
    expect(scroll.standsAtEnd).toBe(false);
    expect(scroll.opened()).toEqual({ type: "end" });
    expect(scroll.standsAtEnd).toBe(true);
    // A caller from before that day handed the opening the first message John had not seen, or none: whatever it is handed, the
    // move is to the end, and the list stands there (the audit of 2026-12-16, finding 7: until then held by the call's arity).
    for (const seen of ["m-2002", null, undefined, 0, { firstUnreadId: "m-2002" }]) {
      const other = new ChatScroll();
      expect([Reflect.apply(other.opened, other, [seen]), other.standsAtEnd], JSON.stringify(seen)).toEqual([{ type: "end" }, true]);
    }
  });

  // The entries drawn after the opening, as a Positron chat's are, whose text
  // comes with it: the list is brought to its end again once they are
  // measured.
  it("aChatOpenedAtItsEndGoesThereOnceItsEntriesAreDrawn", () => {
    const scroll = new ChatScroll();
    scroll.opened();
    const empty = measure(0, 32, 500, 0);
    expect(scroll.measured(empty, measure(6, 900, 500, 0), false)).toEqual({ type: "end" });
    expect(scroll.standsAtEnd).toBe(true);
  });

  // J226. A chat with messages John has not seen opens at its end as any
  // other does, and is kept there: its entries, drawn after the opening at
  // their top, are taken to their end, and so is what joins. Until that day
  // it opened at the first unread message and was left there whatever
  // joined, which in a chat he had never opened was its top.
  it("aChatWithUnreadMessagesOpensAtItsEndAndIsKeptThere", () => {
    const scroll = new ChatScroll();
    expect(scroll.opened()).toEqual({ type: "end" });
    expect(scroll.standsAtEnd).toBe(true);
    const empty = measure(0, 32, 500, 0);
    const atTop = measure(6, 900, 500, 0);
    expect(scroll.measured(empty, atTop, false)).toEqual({ type: "end" });
    expect(scroll.standsAtEnd).toBe(true);
    // The move itself, the offset alone changing, asks for nothing more; and a message that joins is followed.
    const there = measure(6, 900, 500, 400);
    expect(scroll.measured(atTop, there, false)).toBeNull();
    expect(scroll.measured(there, measure(7, 980, 500, 400), false)).toEqual({ type: "end" });
    expect(scroll.standsAtEnd).toBe(true);
  });

  // A list that John scrolled back comes to its end by no scroll of his and
  // no change of what it draws, the offset alone changing: it stands there,
  // and what joins is followed.
  it("aListThatSettlesAtItsEndByNoScrollOfJohnsStandsThere", () => {
    const [scroll, back] = scrolledBack();
    expect(scroll.measured(back, measure(6, 900, 500, 400), false)).toBeNull();
    expect(scroll.standsAtEnd).toBe(true);
    expect(scroll.measured(measure(6, 900, 500, 400), measure(7, 980, 500, 400), false)).toEqual({ type: "end" });
  });

  // A list that showed whole stood at its end by its last measure, though
  // the rule kept nothing of it: a message that no longer fits is followed.
  // One whose offset moved as what it draws changed was moved by something
  // else, and stands where its new measure says.
  it("aChatThatShowedWholeFollowsAMessageThatNoLongerFits", () => {
    const scroll = new ChatScroll();
    const whole = measure(4, 463, 510, 0);
    expect(scroll.standsAtEnd).toBe(false);
    expect(scroll.measured(whole, measure(5, 600, 510, 0), false)).toEqual({ type: "end" });
    expect(scroll.standsAtEnd).toBe(true);
    const moved = new ChatScroll();
    expect(moved.measured(whole, measure(7, 1400, 510, 300), false)).toBeNull();
    expect(moved.standsAtEnd).toBe(false);
  });

  // J226. The screen shows again, as from under the pane, with messages that
  // joined meanwhile: the chat opens again, and the list, which showed whole
  // before, is brought to its end, its newest message in sight. Until that
  // day it was moved to the first of those messages and left there.
  it("aChatOpenedAgainWithMessagesThatJoinedMeanwhileGoesToItsEnd", () => {
    const scroll = new ChatScroll();
    const whole = measure(4, 463, 510, 0);
    scroll.measured(measure(0, 0, 510, 0), whole, false);
    expect(scroll.standsAtEnd).toBe(true);
    expect(scroll.opened()).toEqual({ type: "end" });
    expect(scroll.measured(whole, measure(7, 1400, 510, 0), false)).toEqual({ type: "end" });
    expect(scroll.standsAtEnd).toBe(true);
  });

  // John's acts.

  // A rule whose chat opened and whose list John then scrolled back, and
  // the measure of that list: it stands at its end no longer.
  function scrolledBack(): [ChatScroll, Measure] {
    const scroll = new ChatScroll();
    scroll.opened();
    const back = measure(6, 900, 500, 100);
    scroll.measured(measure(6, 900, 500, 400), back, true);
    expect(scroll.standsAtEnd).toBe(false);
    return [scroll, back];
  }

  // The composer focused, a message sent, a chip taken, Send again: the list
  // goes to its end from wherever John read.
  it("JohnsActBringsTheListToItsEndFromWhereverItStood", () => {
    const [scroll] = scrolledBack();
    expect(scroll.johnActed()).toEqual({ type: "end" });
    expect(scroll.standsAtEnd).toBe(true);
  });

  // The case of the run: the composer takes the focus, then the keyboard
  // takes the list's lower part.
  it("theKeyboardComingUpLeavesTheListAtItsEnd", () => {
    const [scroll] = scrolledBack();
    scroll.johnActed();
    const before = measure(4, 463, 510, 0);
    const after = measure(4, 463, 209, 0);
    expect(scroll.measured(before, after, false)).toEqual({ type: "end" });
    expect(scroll.standsAtEnd).toBe(true);
    // The move itself, the offset alone changing, asks for nothing more.
    expect(scroll.measured(after, measure(4, 463, 209, 254), false)).toBeNull();
    expect(scroll.standsAtEnd).toBe(true);
  });

  // The move to the end is under way, the list not yet there, when the pinned
  // panels collapse: the list still stands at its end, as John's act left it,
  // and is brought there.
  it("aMoveStillUnderWayKeepsTheListStandingAtItsEnd", () => {
    const [scroll] = scrolledBack();
    scroll.johnActed();
    const far = measure(9, 2000, 300, 100);
    const nearer = measure(9, 2000, 300, 900);
    expect(scroll.measured(far, nearer, false)).toBeNull();
    expect(scroll.standsAtEnd).toBe(true);
    expect(scroll.measured(nearer, measure(9, 2000, 380, 900), false)).toEqual({ type: "end" });
  });

  // The list at its end.

  // A rule whose chat opened at its end, and the measure of a list that
  // stands there.
  function atEnd(): [ChatScroll, Measure] {
    const scroll = new ChatScroll();
    scroll.opened();
    return [scroll, measure(6, 900, 500, 400)];
  }

  it("aMessageThatJoinsIsFollowed", () => {
    const [scroll, stood] = atEnd();
    expect(scroll.measured(stood, measure(7, 980, 500, 400), false)).toEqual({ type: "end" });
    expect(scroll.standsAtEnd).toBe(true);
  });

  // A delivery line that changes, as to `Held: nothing sent` with Send again
  // under it, makes its message taller.
  it("aDeliveryLineThatGrowsIsFollowed", () => {
    const [scroll, stood] = atEnd();
    expect(scroll.measured(stood, measure(6, 958, 500, 400), false)).toEqual({ type: "end" });
  });

  // The pinned bottom grows: a question is pinned, the collapsed panels open
  // whole, the composer takes more lines.
  it("aPinnedBottomThatGrowsLeavesTheNewestMessageInSight", () => {
    const [scroll, stood] = atEnd();
    expect(scroll.measured(stood, measure(6, 900, 380, 400), false)).toEqual({ type: "end" });
    expect(scroll.standsAtEnd).toBe(true);
  });

  // The pinned bottom shrinks, or the keyboard goes: a list left past its end
  // is brought back to it.
  it("aPinnedBottomThatShrinksLeavesNoGapUnderTheNewestMessage", () => {
    const [scroll, stood] = atEnd();
    expect(scroll.measured(stood, measure(6, 900, 700, 400), false)).toEqual({ type: "end" });
    expect(scroll.standsAtEnd).toBe(true);
  });

  it("aListStillAtItsEndIsNotMoved", () => {
    const [scroll, stood] = atEnd();
    // A message goes, the list following its end by itself.
    expect(scroll.measured(stood, measure(5, 850, 500, 350), false)).toBeNull();
    // A list that shows whole has nowhere to go.
    const short = new ChatScroll();
    short.opened();
    const whole = measure(2, 300, 500, 0);
    expect(short.measured(whole, measure(3, 380, 500, 0), false)).toBeNull();
    expect(short.standsAtEnd).toBe(true);
  });

  // John reading back.

  it("aListJohnScrolledBackIsNotMoved", () => {
    const [scroll, stood] = atEnd();
    const back = measure(6, 900, 500, 120);
    expect(scroll.measured(stood, back, true)).toBeNull();
    expect(scroll.standsAtEnd).toBe(false);
    // A message joins, a delivery line changes, the keyboard comes up: the list stays where he reads.
    expect(scroll.measured(back, measure(7, 980, 500, 120), false)).toBeNull();
    expect(scroll.measured(measure(7, 980, 500, 120), measure(7, 980, 200, 120), false)).toBeNull();
    expect(scroll.standsAtEnd).toBe(false);
  });

  it("aListJohnScrolledBackToItsEndIsFollowedAgain", () => {
    const [scroll, stood] = atEnd();
    const back = measure(6, 900, 500, 120);
    scroll.measured(stood, back, true);
    expect(scroll.measured(back, stood, true)).toBeNull();
    expect(scroll.standsAtEnd).toBe(true);
    expect(scroll.measured(stood, measure(7, 980, 500, 400), false)).toEqual({ type: "end" });
  });

  // While John's finger moves the list, nothing else does: a message that
  // joins meanwhile leaves the list standing where its measure says.
  it("aListUnderJohnsFingerIsNotMoved", () => {
    const [scroll, stood] = atEnd();
    expect(scroll.measured(stood, measure(7, 980, 500, 400), true)).toBeNull();
    expect(scroll.standsAtEnd).toBe(false);
  });

  // A list brought near its end by anything but John, as a keyboard that goes
  // away brings it, stands there.
  it("aListThatComesToItsEndStandsThere", () => {
    const [scroll, stood] = atEnd();
    const back = measure(6, 900, 300, 320);
    scroll.measured(stood, back, true);
    expect(scroll.standsAtEnd).toBe(false);
    expect(scroll.measured(back, measure(6, 900, 580, 320), false)).toBeNull();
    expect(scroll.standsAtEnd).toBe(true);
  });
});

describe("the plan's own cases", () => {
  it("theScreensOwnMoveIsNotTakenForJohns", () => {
    const list = new ChatList(clock.now);
    expect(list.open(at(0))).toEqual({ type: "end" });
    list.applied(1400, at(1400));
    expect(list.scrolled(at(1400))).toBe("own");
    expect([list.standsAtEnd, list.johnScrolls]).toEqual([true, false]);
    expect(list.laidOut(at(1400, 2100))).toEqual({ type: "end" });   // a message joins: followed
  });

  it("aWheelScrollAwayFromTheEndIsJohnsThoughNothingSaysHisFingerIsDown", async () => {
    const list = listAtEnd();
    await clock.advance(1_000);
    list.input("wheel");
    expect(list.scrolled(at(900))).toBe("johns");                    // up to a held message and its Send again
    expect(list.standsAtEnd).toBe(false);
    await clock.advance(5_000);                                      // he reads; nothing scrolls
    expect(list.johnScrolls).toBe(false);
    expect(list.laidOut(at(900, 2040))).toBeNull();                  // a delivery line grows below: the native build moved the list here
    expect(list.laidOut(at(900, 2400))).toBeNull();                  // a message joins: still where he reads
    expect(list.standsAtEnd).toBe(false);
  });

  it("aMoveRefusedWhileJohnScrollsIsNeverMadeLater", async () => {
    const list = listAtEnd();
    list.input("touchstart");
    expect(list.laidOut(at(1400, 2100))).toBeNull();                 // a message joins under his finger
    list.input("touchend");
    await clock.advance(1_000);
    expect(list.johnScrolls).toBe(false);
    expect(list.laidOut(at(1400, 2100))).toBeNull();                 // the same measure again: nothing was kept to make now
    expect(list.laidOut(at(1400, 2200))).toBeNull();                 // nor does the next message bring the list back
    list.input("wheel");
    expect(list.scrolled(at(1600, 2200))).toBe("johns");             // he goes to the end himself
    await clock.advance(1_000);
    expect(list.laidOut(at(1600, 2300))).toEqual({ type: "end" });   // and is followed again
  });

  it("aScrollEventThatIsNotTheMovesOwnOffsetIsJohns", () => {
    const list = listAtEnd();
    expect(list.laidOut(at(1400, 2100))).toEqual({ type: "end" });
    list.applied(1500, at(1500, 2100));
    expect(list.scrolled(at(1480, 2100))).toBe("johns");             // not the offset the move left
    expect([list.johnScrolls, list.standsAtEnd]).toEqual([true, false]);
    expect(list.laidOut(at(1480, 2200))).toBeNull();
  });

  it("anInputBeforeAMovesEchoMakesTheEchoJohns", () => {
    const list = listAtEnd();
    expect(list.laidOut(at(1400, 2100))).toEqual({ type: "end" });
    list.applied(1500, at(1500, 2100));
    list.input("key");                                               // Page Up lands before the move's own scroll event
    expect(list.scrolled(at(1500, 2100))).toBe("johns");
  });

  it("johnsActGoesToTheEndFromWhereverHeReadsEvenWhileTheListCoasts", () => {
    const list = listAtEnd();
    list.input("wheel"); list.scrolled(at(300));
    expect(list.johnScrolls).toBe(true);
    expect(list.act()).toEqual({ type: "end" });                     // Send again, tapped: his own act
    expect(list.standsAtEnd).toBe(true);
  });

  // J226: until then a chat with an unread message opened at the first of
  // them, and was left there whatever joined.
  it("aChatOpensAtItsEndAndReachesItOnceItsEntriesAreDrawn", () => {
    const drawn = new ChatList(clock.now);
    expect(drawn.open(at(0))).toEqual({ type: "end" });              // drawn already: to its end at once, whatever John has seen of it
    expect(drawn.standsAtEnd).toBe(true);
    drawn.applied(1400, at(1400)); drawn.scrolled(at(1400));
    expect(drawn.laidOut(at(1400, 2100))).toEqual({ type: "end" });  // and what joins is followed
    // Entries that are drawn after the first frame, and in more than one step: the list reaches its end at each.
    const list = new ChatList(clock.now);
    expect(list.open(at(0, 0, 600, 0))).toBeNull();                  // nothing drawn yet: no move, and the list stands at its end all the same
    expect(list.standsAtEnd).toBe(true);
    expect(list.laidOut(at(0, 900, 600, 4))).toEqual({ type: "end" });
    list.applied(300, at(300, 900, 600, 4));                         // the move is made, and its scroll event has not come
    expect(list.laidOut(at(300))).toEqual({ type: "end" });          // the rest is drawn: to the end again
    list.applied(1400, at(1400)); list.scrolled(at(1400));
    expect([list.standsAtEnd, list.laidOut(at(1400))]).toEqual([true, null]);
  });

  it("thePlaceIsKeptWhenWhatLiesAboveChangesHeight", () => {
    const rows = [{ id: "a", top: 0, bottom: 300 }, { id: "b", top: 300, bottom: 700 }, { id: "c", top: 700, bottom: 1200 }];
    expect([anchorOf(rows, 350), anchorOf(rows, 0), anchorOf([], 0)]).toEqual([{ id: "b", delta: -50 }, { id: "a", delta: 0 }, null]);
    const moved = [{ id: "z", top: 0, bottom: 500 }, ...rows.map((r) => ({ ...r, top: r.top + 500, bottom: r.bottom + 500 }))];
    expect(keepPlace({ id: "b", delta: -50 }, moved, 350)).toBe(850);          // an earlier page came above: 500 further down
    expect(keepPlace({ id: "b", delta: -50 }, rows, 350)).toBeNull();          // nothing above changed: no assignment at all
    expect([keepPlace({ id: "gone", delta: 0 }, rows, 350), keepPlace(null, rows, 350)]).toEqual([null, null]);
  });
});

describe("this client's own", () => {
  // The numbers the list's adapter and the browser's tests read by name.
  it("theNumbersOfTheRuleAreTheseThree", () => {
    expect([SLACK_PX, USER_SCROLL_QUIET_MS, EARLIER_AT_PX]).toEqual([8, 200, 200]);
  });

  it("theEndIsWhatTheListDrawsLessWhatShowsAndNeverAboveItsTop", () => {
    expect([endOffset(at(0)), endOffset(at(1400)), endOffset(at(0, 300, 500, 2)), endOffset(at(0, 600, 600, 3)), endOffset(at(0, 0, 600, 0))]).toEqual([1400, 1400, 0, 0, 0]);
  });

  // The quiet time runs from John's last scroll, whichever told of it: an
  // input, or a scroll event taken for his.
  it("johnScrollsUntilTheQuietTimeHasPassedSinceHisLastScroll", async () => {
    const list = listAtEnd();
    expect(list.johnScrolls).toBe(false);
    list.input("wheel");
    expect(list.johnScrolls).toBe(true);
    await clock.advance(USER_SCROLL_QUIET_MS - 1);
    expect(list.johnScrolls).toBe(true);
    await clock.advance(1);
    expect(list.johnScrolls).toBe(false);
    expect(list.scrolled(at(1200))).toBe("johns");                   // a scroll nothing told of beforehand, as of a scrollbar dragged
    await clock.advance(USER_SCROLL_QUIET_MS - 1);
    expect(list.johnScrolls).toBe(true);
    list.input("wheel");                                             // and each scroll of his begins the time anew
    await clock.advance(USER_SCROLL_QUIET_MS - 1);
    expect(list.johnScrolls).toBe(true);
    await clock.advance(1);
    expect(list.johnScrolls).toBe(false);
  });

  it("johnScrollsWhileATouchIsDownHoweverLongItRests", async () => {
    const list = listAtEnd();
    list.input("touchstart");
    await clock.advance(60_000);
    expect(list.johnScrolls).toBe(true);
    expect(list.laidOut(at(1400, 2100))).toBeNull();                 // a message joins under a finger that rests
    list.input("touchmove");
    await clock.advance(60_000);
    expect(list.johnScrolls).toBe(true);
    list.input("touchend");
    expect(list.johnScrolls).toBe(true);                             // lifted: the list may still coast
    await clock.advance(USER_SCROLL_QUIET_MS - 1);
    expect(list.johnScrolls).toBe(true);
    await clock.advance(1);
    expect(list.johnScrolls).toBe(false);
  });

  // An input takes the move's offset away for good, not only for the quiet
  // time: a scroll event that comes long after it, at the offset the move
  // left, is still John's.
  it("everyKindOfInputMakesAMovesEchoJohnsHoweverLateTheEchoComes", async () => {
    const kinds: ScrollInput[] = ["wheel", "touchstart", "touchmove", "touchend", "key", "pointer", "pointerup"];
    for (const kind of kinds) {
      const list = listAtEnd();
      expect(list.laidOut(at(1400, 2100)), kind).toEqual({ type: "end" });
      list.applied(1500, at(1500, 2100));
      list.input(kind);
      expect(list.johnScrolls, kind).toBe(true);
      if (kind === "touchstart") list.input("touchend");
      if (kind === "pointer") list.input("pointerup");
      await clock.advance(10_000);
      expect(list.johnScrolls, kind).toBe(false);
      expect(list.scrolled(at(1500, 2100)), kind).toBe("johns");
    }
  });

  // John's own act ends his scroll: it is the newest thing he did, and it is
  // no scroll. Made while the list coasts from his scroll, it leaves the
  // move's scroll event the screen's own, and what his act brings, which
  // joins at once, is followed. A scroll of his after it is his again.
  it("johnsActEndsHisScrollAndWhatItBringsIsFollowedAtOnce", () => {
    const list = listAtEnd();
    list.input("wheel");
    expect(list.scrolled(at(300))).toBe("johns");
    expect(list.johnScrolls).toBe(true);
    expect(list.act()).toEqual({ type: "end" });
    expect(list.johnScrolls).toBe(false);
    list.applied(1400, at(1400));
    expect(list.scrolled(at(1400))).toBe("own");
    expect(list.standsAtEnd).toBe(true);
    expect(list.laidOut(at(1400, 2100))).toEqual({ type: "end" });   // his reply's hold is drawn, with no time passed: followed
    list.input("wheel");
    expect(list.johnScrolls).toBe(true);
  });

  // A tap on Send again is a touch on the list, which holds the control: it
  // began and was lifted a moment before his act. Seen in both engines'
  // phone projects before the act ended his scroll: the message sent again
  // joined within the quiet time of that touch, was not followed, and the
  // list stood short of its end from then on, the message out of sight.
  it("aTapOnAControlOfTheListIsNoScrollOnceItsActIsMade", async () => {
    const list = listAtEnd();
    list.input("wheel");
    expect(list.scrolled(at(900))).toBe("johns");                    // back to a held message and its Send again
    await clock.advance(5_000);
    list.input("touchstart");
    list.input("touchend");                                          // the tap
    expect(list.johnScrolls).toBe(true);
    expect(list.act()).toEqual({ type: "end" });
    expect(list.johnScrolls).toBe(false);
    list.applied(1400, at(1400));
    expect(list.scrolled(at(1400))).toBe("own");
    await clock.advance(40);
    expect(list.laidOut(at(1400, 2130, 600, 13))).toEqual({ type: "end" });   // the message sent again joins: followed
    expect(list.standsAtEnd).toBe(true);
  });

  // A finger that is still down when his act is made still holds the list.
  it("aFingerStillDownAtJohnsActKeepsHimScrolling", () => {
    const list = listAtEnd();
    list.input("touchstart");
    expect(list.act()).toEqual({ type: "end" });
    expect(list.johnScrolls).toBe(true);
    list.applied(1400, at(1400));
    expect(list.laidOut(at(1400, 2100))).toBeNull();
  });

  // W7's Task 23, for John's report that the list jumped to its end while he
  // dragged the scroll bar. A pointer that comes down on the list's own box,
  // outside what it draws, is on its scroll bar, and a browser tells of
  // nothing more until the drag's scroll events, which may begin long after
  // and each come a frame after the offset they tell of. So the pointer is
  // an input of John's for as long as it is down, however long it rests: a
  // commit that reads the drag's offset before its scroll event has come,
  // and draws a message that joined besides, is judged under his scroll,
  // and asks for no move. And a bar that is held and not dragged holds the
  // list as a finger does: what joins is not followed, and his own act goes
  // to the end and leaves him scrolling.
  //
  // With no pointer down, that same commit is answered with a move to the
  // end, by the native rule's own branch: nothing told of the scroll, and
  // the list is taken to stand at its end still. That is left as built for
  // a scroll that no input tells of at all, a screen reader's among them.
  it("aScrollUnderAPointerHeldOnTheScrollersOwnBarIsJohns", async () => {
    const dragged = at(900, 2100, 600, 13);
    const list = listAtEnd();
    list.input("pointer");
    await clock.advance(60_000);
    expect(list.johnScrolls).toBe(true);
    expect(list.laidOut(dragged)).toBeNull();                        // the commit reads the drag's offset first, a message having joined
    expect(list.standsAtEnd).toBe(false);
    expect(list.scrolled(dragged)).toBe("johns");
    expect(list.laidOut(at(900, 2200, 600, 14))).toBeNull();         // and the next message moves nothing either
    // A bar held and not dragged, at the list's end.
    const rests = listAtEnd();
    rests.input("pointer");
    await clock.advance(60_000);
    expect(rests.laidOut(at(1400, 2100, 600, 13))).toBeNull();
    expect([rests.standsAtEnd, rests.johnScrolls]).toEqual([false, true]);
    expect(rests.act()).toEqual({ type: "end" });
    expect(rests.johnScrolls).toBe(true);
    // No pointer, and no input at all: the commit that reads the offset first is answered with a move to the end.
    const untold = listAtEnd();
    await clock.advance(60_000);
    expect(untold.laidOut(dragged)).toEqual({ type: "end" });
  });

  // The lift is his last input: the list may still coast from it, and is
  // the screen's to move again once the quiet time has passed since.
  it("andIsTheListsOwnAgainTwoTenthsOfASecondAfterItLifted", async () => {
    const list = listAtEnd();
    list.input("pointer");
    await clock.advance(60_000);
    expect(list.johnScrolls).toBe(true);
    list.input("pointerup");
    expect(list.johnScrolls).toBe(true);
    await clock.advance(USER_SCROLL_QUIET_MS - 1);
    expect(list.johnScrolls).toBe(true);
    await clock.advance(1);
    expect(list.johnScrolls).toBe(false);
    expect(list.standsAtEnd).toBe(true);                             // nothing moved the list meanwhile
    expect(list.laidOut(at(1400, 2100, 600, 13))).toEqual({ type: "end" });   // a message joins: followed
    // A lift that nothing came down before is an input like any other, and holds nothing.
    const other = listAtEnd();
    other.input("pointerup");
    expect(other.johnScrolls).toBe(true);
    await clock.advance(USER_SCROLL_QUIET_MS);
    expect(other.johnScrolls).toBe(false);
  });

  it("aMovesOffsetIsItsOwnOnce", () => {
    const list = listAtEnd();
    expect(list.scrolled(at(1400))).toBe("johns");                   // a second event at the offset the move left
    expect(list.johnScrolls).toBe(true);
  });

  // The keyboard takes 200 pixels of the list between a move and its scroll
  // event, whose measure already shows it. The event says where the move left
  // the list and no more: the change of what shows is judged when it is laid
  // out, so that the move it is owed is not lost with the event's answer.
  it("aChangeOfLayoutThatAnOwnScrollEventsMeasureCarriesIsStillJudgedWhenLaidOut", () => {
    const list = listAtEnd();
    expect(list.laidOut(at(1400, 2100))).toEqual({ type: "end" });
    list.applied(1500, at(1500, 2100));
    expect(list.scrolled(at(1500, 2100, 400))).toBe("own");
    expect(list.standsAtEnd).toBe(true);
    expect(list.laidOut(at(1500, 2100, 400))).toEqual({ type: "end" });
    list.applied(1700, at(1700, 2100, 400));
    expect(list.scrolled(at(1700, 2100, 400))).toBe("own");
    expect(list.laidOut(at(1700, 2100, 400))).toBeNull();            // judged once
  });

  // Content shrank and the browser brought the offset back inside it. The
  // layout was told of the list as that left it, and judged it; the scroll
  // event that follows finds the list exactly so, and tells of no scroll
  // since: it is the browser's bound, and no scroll of John's. So what grows
  // next, with no time passed, is followed.
  it("aBoundAfterContentShrankIsNoScrollOfJohnsAndWhatGrowsNextIsFollowed", () => {
    const list = listAtEnd();
    expect(list.laidOut(at(1300, 1900, 600, 11))).toBeNull();        // a message goes; the list followed its end by itself
    expect(list.scrolled(at(1300, 1900, 600, 11))).toBe("bound");
    expect([list.standsAtEnd, list.johnScrolls]).toEqual([true, false]);
    expect(list.scrolled(at(1300, 1900, 600, 11))).toBe("bound");    // and a second event that finds it so
    expect(list.laidOut(at(1300, 2000))).toEqual({ type: "end" });   // the next message is followed
  });

  // Send again, as WebKit was seen to run it: the list goes to its end at
  // John's act; the message sent again joins and is followed; the message it
  // was sent from loses its line and its control, so the content shrinks and
  // the browser bounds the offset; and the new message's line comes a moment
  // later. Taken for John's, the bound's scroll event left that line
  // unfollowed, and the list short of its end from then on.
  it("theListKeepsItsEndThroughWhatSendAgainChanges", async () => {
    const list = listAtEnd();
    expect(list.act()).toEqual({ type: "end" });
    list.applied(1400, at(1400));
    expect(list.scrolled(at(1400))).toBe("own");
    await clock.advance(35);
    expect(list.laidOut(at(1400, 2109, 600, 13))).toEqual({ type: "end" });   // the new message joins
    list.applied(1509, at(1509, 2109, 600, 13));
    expect(list.scrolled(at(1509, 2109, 600, 13))).toBe("own");
    await clock.advance(10);
    expect(list.laidOut(at(1436, 2036, 600, 13))).toBeNull();        // the old message's line and control go: bound to the new end
    await clock.advance(3);
    expect(list.scrolled(at(1436, 2036, 600, 13))).toBe("bound");
    await clock.advance(9);
    expect(list.laidOut(at(1436, 2059, 600, 13))).toEqual({ type: "end" });   // the new message's line comes: followed
    expect(list.standsAtEnd).toBe(true);
  });

  // The move's own scroll event had not come when the content shrank: the
  // one event that then comes reads the bound, not the offset the move left.
  it("aBoundThatComesInPlaceOfAMovesOwnEventIsStillABound", () => {
    const list = listAtEnd();
    expect(list.laidOut(at(1400, 2109, 600, 13))).toEqual({ type: "end" });
    list.applied(1509, at(1509, 2109, 600, 13));
    expect(list.laidOut(at(1436, 2036, 600, 13))).toBeNull();
    expect(list.scrolled(at(1436, 2036, 600, 13))).toBe("bound");
    expect(list.laidOut(at(1436, 2059, 600, 13))).toEqual({ type: "end" });
  });

  // The bound's scroll event comes late: the composer took the focus, the
  // question pinned over it collapsed, the list grew by 27 pixels and the
  // browser bound the offset, which the layout was told; and before that
  // bound's event came, the on-screen keyboard took 420 pixels of the list,
  // which the event's measure already shows. Seen in both engines: taken for
  // John's, the event left the list where it stood, its end far out of sight
  // behind the keyboard. The event says only that the offset is the one the
  // layout left, and what its measure carries besides is judged when it is
  // laid out, as for the screen's own event.
  it("aChangeOfLayoutThatABoundsScrollEventCarriesIsStillJudgedWhenLaidOut", () => {
    const list = listAtEnd();
    expect(list.laidOut(at(1373, 2000, 627))).toBeNull();            // the pinned panel collapsed: the offset bound to the new end
    expect(list.scrolled(at(1373, 2000, 207))).toBe("bound");        // its event, after the keyboard came
    expect([list.standsAtEnd, list.johnScrolls]).toEqual([true, false]);
    expect(list.laidOut(at(1373, 2000, 207))).toEqual({ type: "end" });   // the keyboard's change, judged: the end is brought into sight
    list.applied(1793, at(1793, 2000, 207));
    expect(list.scrolled(at(1793, 2000, 207))).toBe("own");
    expect(list.laidOut(at(1793, 2000, 207))).toBeNull();            // judged once
  });

  // The fix wave's W17 (the parked finding F2, with the minor m3). The
  // bound's proof is a layout's (the pre-flight's D32), so the rule depends
  // on the order in which it is told, which the adapter gives
  // (ui/chat/listScroll.ts reads the layout before it hands on the event).
  // Here more of the list comes to show, 640 pixels for 600, and the browser
  // bounds the offset from 1,400 to the new end, 1,360. Both orders, and
  // what each gives:
  //
  // - The layout first, as the adapter tells it: the bound is proved, its
  //   scroll event is the bound's, and the message that joins 100 ms later
  //   is followed.
  // - The event first, before any layout has read the bound offset, as after
  //   a change of the content that no commit and no resize told of: nothing
  //   proves a bound, the event is John's, and the list is left where it
  //   stands: unfollowed 100 ms later, while he is taken to scroll, and 10 s
  //   later too, since it no longer stands at its end. That is the safe side
  //   as built: a list is never moved under a scroll that may be his.
  it("theBoundIsProvedByALayoutAndAnEventBeforeAnyLayoutIsJohns", async () => {
    const bound = at(1360, 2000, 640);
    const first = listAtEnd();
    expect(first.laidOut(bound)).toBeNull();
    expect(first.scrolled(bound)).toBe("bound");
    expect([first.standsAtEnd, first.johnScrolls]).toEqual([true, false]);
    await clock.advance(100);
    expect(first.laidOut(at(1360, 2100, 640, 13))).toEqual({ type: "end" });
    expect(first.standsAtEnd).toBe(true);

    const other = listAtEnd();
    expect(other.scrolled(bound)).toBe("johns");
    expect(other.johnScrolls).toBe(true);
    expect(other.laidOut(bound)).toBeNull();
    await clock.advance(100);
    expect(other.laidOut(at(1360, 2100, 640, 13))).toBeNull();
    expect([other.standsAtEnd, other.johnScrolls]).toEqual([false, true]);
    await clock.advance(10_000);
    expect(other.johnScrolls).toBe(false);
    expect(other.laidOut(at(1360, 2200, 640, 14))).toBeNull();
    expect(other.standsAtEnd).toBe(false);
  });

  // A bound is proved by the two measures of the layout that found it, and
  // by nothing else: the list draws or shows otherwise, the offset it had
  // lies beyond its new end, and the offset it has is that end.
  it("aBoundIsALayoutThatLeftTheOffsetBeyondTheNewEndAndFoundItAtThatEnd", () => {
    expect(BOUND_WITHIN_PX).toBe(1);
    expect(boundBy(at(1400), at(1300, 1900, 600, 11))).toBe(true);     // content shrank: from 1400 to the new end, 1300
    expect(boundBy(at(1400), at(1373, 2000, 627))).toBe(true);         // more of the list shows
    expect(boundBy(at(1400), at(0, 500, 600, 3))).toBe(true);          // what is left shows whole: its end is its top
    expect(boundBy(at(900), at(800, 1400, 600, 8))).toBe(true);        // a list read at 900 whose new end is 800
    expect(boundBy(at(1400, 2000, 600, 13), at(1300, 1900, 600, 13))).toBe(true);   // the height of what it draws alone
    expect(boundBy(at(1400), at(900))).toBe(false);                    // the offset moved and nothing else did: no layout's doing
    expect(boundBy(at(1400), at(1400))).toBe(false);
    expect(boundBy(at(1450), at(1400))).toBe(false);                   // pulled past its end and let go, as a phone's list springs back: nothing was laid out
    expect(boundBy(at(1400), at(1400, 2000, 600, 13))).toBe(false);    // drawn anew, the offset at its end as before
    expect(boundBy(at(1400), at(1400, 2100, 600, 13))).toBe(false);    // content grew
    expect(boundBy(at(1400), at(1400, 2000, 400))).toBe(false);        // less of the list shows
    expect(boundBy(at(1000), at(1000, 1600, 600, 9))).toBe(false);     // the offset it had is the new end, not beyond it
    expect(boundBy(at(900), at(900, 1600, 600, 9))).toBe(false);       // short of the new end
    expect(boundBy(at(1400), at(1250, 1900, 600, 11))).toBe(false);    // beyond the new end before, but not at it now: something else moved it
    expect(boundBy(at(900), at(700, 1400, 600, 8))).toBe(false);
    // The heights are whole pixels and the offset may hold a fraction: under a pixel from the end is at it, a pixel is not.
    expect(boundBy(at(1400), at(1299.5, 1900, 600, 11))).toBe(true);
    expect(boundBy(at(1400), at(1300.5, 1900, 600, 11))).toBe(true);
    expect(boundBy(at(1400), at(1299, 1900, 600, 11))).toBe(false);
    expect(boundBy(at(1400), at(1301, 1900, 600, 11))).toBe(false);
    expect(boundBy(at(1300.5, 1900, 600, 11), at(1300.5, 1900, 600, 12))).toBe(true);   // a fraction beyond the end as the heights give it
  });

  // Review Focus 4, the reviewer's probe of Task 21. John scrolls back with
  // no input the list hears: a match found in the page, the focus brought
  // into sight, a key pressed outside the list. A commit that changed
  // nothing reads his offset before its scroll event comes. That commit
  // proves no bound, the event is his, and the list stands where he reads:
  // the message that joins later moves nothing. Taken for the browser's
  // bound, the event left the rule believing the list at its end, and the
  // next message that joined, at any time, took the list from where he read.
  it("aScrollOfJohnsThatACommitReadBeforeItsEventIsStillJohns", async () => {
    const list = listAtEnd();
    expect(list.laidOut(at(900))).toBeNull();                        // a commit that changed nothing reads the new offset first
    expect(list.scrolled(at(900))).toBe("johns");
    expect([list.standsAtEnd, list.johnScrolls]).toEqual([false, true]);
    await clock.advance(5_000);
    expect(list.laidOut(at(900, 2100, 600, 13))).toBeNull();         // a message joins: he is left where he reads
    expect(list.standsAtEnd).toBe(false);
    // The same where an input was heard, and its scroll event comes after the quiet time, a commit before it.
    const late = listAtEnd();
    late.input("wheel");
    await clock.advance(USER_SCROLL_QUIET_MS + 50);
    expect(late.laidOut(at(900))).toBeNull();
    expect(late.scrolled(at(900))).toBe("johns");
    expect(late.standsAtEnd).toBe(false);
    await clock.advance(5_000);
    expect(late.laidOut(at(900, 2100, 600, 13))).toBeNull();
    // And where the commit that read it is the browser's word of a size, once and again.
    const twice = listAtEnd();
    expect(twice.laidOut(at(1400))).toBeNull();
    expect(twice.laidOut(at(900))).toBeNull();
    expect(twice.laidOut(at(900))).toBeNull();
    expect(twice.scrolled(at(900))).toBe("johns");
    expect(twice.standsAtEnd).toBe(false);
  });

  // The same scroll after a bound that was proved and whose event is still
  // owed: the commit that reads another offset takes the bound away, so the
  // event that comes is John's wherever it reads, at the bound's offset too.
  it("aLayoutThatReadsAnotherOffsetTakesTheBoundAway", async () => {
    const list = listAtEnd();
    expect(list.laidOut(at(1300, 1900, 600, 11))).toBeNull();        // a bound, its event owed
    expect(list.laidOut(at(900, 1900, 600, 11))).toBeNull();         // a commit that changed nothing reads another offset
    expect(list.scrolled(at(900, 1900, 600, 11))).toBe("johns");
    expect(list.standsAtEnd).toBe(false);
    await clock.advance(5_000);
    expect(list.laidOut(at(900, 2000))).toBeNull();
    const back = listAtEnd();
    expect(back.laidOut(at(1300, 1900, 600, 11))).toBeNull();
    expect(back.laidOut(at(900, 1900, 600, 11))).toBeNull();
    expect(back.scrolled(at(1300, 1900, 600, 11))).toBe("johns");    // back at the bound's offset: the bound is gone
    expect(back.johnScrolls).toBe(true);
  });

  // A commit that changed nothing, or the browser's word of a size, often
  // comes between a bound and its scroll event: it reads the same offset, and
  // the event is still the bound's.
  it("aLayoutThatReadsTheBoundsOffsetAgainLeavesItsEventOwed", () => {
    const list = listAtEnd();
    expect(list.laidOut(at(1300, 1900, 600, 11))).toBeNull();
    expect(list.laidOut(at(1300, 1900, 600, 11))).toBeNull();        // the same list, read again
    expect(list.laidOut(at(1300, 1900, 600, 11))).toBeNull();
    expect(list.scrolled(at(1300, 1900, 600, 11))).toBe("bound");
    expect([list.standsAtEnd, list.johnScrolls]).toEqual([true, false]);
    expect(list.laidOut(at(1300, 2000))).toEqual({ type: "end" });
  });

  // Only the offset at which a layout proved a bound is one. An event that
  // reads another offset is John's, and what comes after it too; so is one
  // that comes while he scrolls, after an input of his however late, after a
  // move, after the chat opened anew; so is one after a layout that drew the
  // list anew at the offset it had; and so is one that finds the list as a
  // move or an earlier scroll event left it.
  it("aScrollEventIsABoundOnlyAtTheOffsetAtWhichALayoutProvedOne", async () => {
    const other = listAtEnd();
    expect(other.laidOut(at(1300, 1900, 600, 11))).toBeNull();
    expect(other.scrolled(at(1250, 1900, 600, 11))).toBe("johns");   // another offset
    expect(other.scrolled(at(1250, 1900, 600, 11))).toBe("johns");   // and again: a scroll event's measure is no layout's
    await clock.advance(10_000);
    expect(other.scrolled(at(1300, 1900, 600, 11))).toBe("johns");   // and at the bound's offset after it: his scroll took the bound away
    const scrolling = listAtEnd();
    scrolling.input("wheel");
    expect(scrolling.laidOut(at(1300, 1900, 600, 11))).toBeNull();
    expect(scrolling.scrolled(at(1300, 1900, 600, 11))).toBe("johns");   // while he scrolls
    expect(scrolling.johnScrolls).toBe(true);
    const during = listAtEnd();
    during.input("wheel");
    expect(during.laidOut(at(1300, 1900, 600, 11))).toBeNull();      // laid out while he scrolls: no bound is proved then
    await clock.advance(10_000);
    expect(during.scrolled(at(1300, 1900, 600, 11))).toBe("johns");  // however late its event comes
    const after = listAtEnd();
    expect(after.laidOut(at(1300, 1900, 600, 11))).toBeNull();       // a bound, its event owed
    after.input("key");
    await clock.advance(10_000);
    expect(after.scrolled(at(1300, 1900, 600, 11))).toBe("johns");   // an input of his since, however long ago
    const anew = listAtEnd();
    expect(anew.laidOut(at(1400, 2000, 600, 13))).toBeNull();        // drawn anew at the offset it had: nothing bound it
    expect(anew.scrolled(at(1400, 2000, 600, 13))).toBe("johns");
    const opened = listAtEnd();
    expect(opened.laidOut(at(1300, 1900, 600, 11))).toBeNull();
    expect(opened.open(at(1300, 1900, 600, 11))).toEqual({ type: "end" });
    expect(opened.scrolled(at(1300, 1900, 600, 11))).toBe("johns");  // the chat opened anew since
    const put = listAtEnd();
    expect(put.laidOut(at(1300, 1900, 600, 11))).toBeNull();
    expect(put.laidOut(at(1300, 2000))).toEqual({ type: "end" });
    put.applied(1400, at(1400));
    expect(put.scrolled(at(1300, 2000))).toBe("johns");              // a move since, and not at the offset it left
    const moved = listAtEnd();
    expect(moved.laidOut(at(1400, 2100))).toEqual({ type: "end" });
    moved.applied(1500, at(1500, 2100));
    moved.input("key");
    await clock.advance(10_000);
    expect(moved.scrolled(at(1500, 2100))).toBe("johns");            // as a move left it, an input since
    expect(moved.scrolled(at(1500, 2100))).toBe("johns");            // as a scroll event of his left it
  });

  // The move's own scroll event takes a bound away with it: the two cannot
  // both be owed at two offsets, and what reads the bound's after is John's.
  it("aMovesOwnEventTakesTheBoundAway", () => {
    const list = listAtEnd();
    expect(list.laidOut(at(1400, 2109, 600, 13))).toEqual({ type: "end" });
    list.applied(1509, at(1509, 2109, 600, 13));
    expect(list.laidOut(at(1436, 2036, 600, 13))).toBeNull();        // a bound, while the move's event is owed
    expect(list.scrolled(at(1509, 2036, 600, 13))).toBe("own");
    expect(list.scrolled(at(1436, 2036, 600, 13))).toBe("johns");
  });

  // A bound's event that comes while John scrolls is his. With every input
  // of his taking the bound away, only a clock set back makes him scroll
  // with a bound still owed.
  it("aBoundsEventThatComesWhileJohnScrollsIsJohns", () => {
    let now = clock.now();
    const list = new ChatList(() => now);
    list.open(at(0));
    list.applied(1400, at(1400));
    expect(list.scrolled(at(1400))).toBe("own");
    list.input("wheel");
    now += 10_000;
    expect(list.laidOut(at(1300, 1900, 600, 11))).toBeNull();        // a bound, he long at rest
    now -= 60_000;
    expect(list.johnScrolls).toBe(true);
    expect(list.scrolled(at(1300, 1900, 600, 11))).toBe("johns");
  });

  it("theFirstMeasureIsJudgedAgainstItself", () => {
    const drawn = new ChatList(clock.now);
    expect(drawn.laidOut(at(0))).toBeNull();                         // drawn before the opening: left at its top
    expect(drawn.standsAtEnd).toBe(false);
    const scrolledFirst = new ChatList(clock.now);
    expect(scrolledFirst.scrolled(at(1400))).toBe("johns");
    expect(scrolledFirst.standsAtEnd).toBe(true);
    const whole = new ChatList(clock.now);
    expect(whole.laidOut(at(0, 300, 600, 2))).toBeNull();
    expect(whole.standsAtEnd).toBe(true);                            // a list that shows whole stands at its end
  });

  // The list keeps a copy of each measure it is given: an adapter that fills
  // one object again and again still has its changes seen.
  it("aMeasureChangedInPlaceAfterItWasGivenIsStillSeenToChange", async () => {
    const list = new ChatList(clock.now);
    const one = at(0, 0, 600, 0);
    expect(list.open(one)).toBeNull();
    one.listed = 12; one.contentHeight = 2000;
    expect(list.laidOut(one)).toEqual({ type: "end" });              // after the opening's measure
    one.offset = 1400;
    list.applied(1400, one);
    one.contentHeight = 2100;
    expect(list.laidOut(one)).toEqual({ type: "end" });              // after a move's
    one.contentHeight = 2200;
    expect(list.laidOut(one)).toEqual({ type: "end" });              // after a layout's
    one.offset = 1600;
    expect(list.scrolled(one)).toBe("johns");
    await clock.advance(USER_SCROLL_QUIET_MS);
    one.contentHeight = 2300;
    expect(list.laidOut(one)).toEqual({ type: "end" });              // after a scroll event's
  });

  // John's scroll event comes at the old end while its measure already shows
  // a message that joined: the list stands where that measure says, short of
  // its end, and the same measure laid out once he rests asks for no move.
  it("aChangeOfLayoutThatAScrollOfJohnsCarriesAsksForNoMoveLater", async () => {
    const list = listAtEnd();
    list.input("wheel");
    expect(list.scrolled(at(1400, 2100))).toBe("johns");
    expect(list.standsAtEnd).toBe(false);
    await clock.advance(1_000);
    expect(list.laidOut(at(1400, 2100))).toBeNull();
    expect(list.laidOut(at(1400, 2200))).toBeNull();
    expect(list.standsAtEnd).toBe(false);
  });

  // A clock that reads before John's last scroll was set back: the quiet
  // time begins anew from what it reads, and never lasts longer than itself.
  it("aClockSetBackBeginsTheQuietTimeAnew", () => {
    let now = clock.now();
    const list = new ChatList(() => now);
    list.input("wheel");
    now -= 60_000;
    expect(list.johnScrolls).toBe(true);
    now += USER_SCROLL_QUIET_MS - 1;
    expect(list.johnScrolls).toBe(true);
    now += 1;
    expect(list.johnScrolls).toBe(false);
  });

  it("theAnchorIsTheFirstRowWhoseBottomIsBelowTheOffset", () => {
    const rows: RowBox[] = [{ id: "a", top: 0, bottom: 300 }, { id: "b", top: 300, bottom: 700 }, { id: "c", top: 700, bottom: 1200 }];
    expect(anchorOf(rows, 299)).toEqual({ id: "a", delta: -299 });   // one pixel of it still shows
    expect(anchorOf(rows, 300)).toEqual({ id: "b", delta: 0 });      // a row that ends at the offset shows nothing
    expect(anchorOf(rows, 1199)).toEqual({ id: "c", delta: -499 });
    expect(anchorOf(rows, 1200)).toBeNull();                         // pulled past every row
  });

  it("thePlaceIsKeptWhicheverWayWhatLiesAboveChanged", () => {
    const rows: RowBox[] = [{ id: "a", top: 0, bottom: 300 }, { id: "b", top: 300, bottom: 700 }, { id: "c", top: 700, bottom: 1200 }];
    const anchor = anchorOf(rows, 750);
    expect(anchor).toEqual({ id: "c", delta: -50 });
    // A delivery line comes under the message above: 40 further down.
    const taller = [{ id: "a", top: 0, bottom: 300 }, { id: "b", top: 300, bottom: 740 }, { id: "c", top: 740, bottom: 1240 }];
    expect(keepPlace(anchor, taller, 750)).toBe(790);
    // A message above goes: 300 further up.
    const fewer = [{ id: "b", top: 0, bottom: 400 }, { id: "c", top: 400, bottom: 900 }];
    expect(keepPlace(anchor, fewer, 750)).toBe(450);
    // What changed lies below what he reads: nothing to assign.
    const below = [{ id: "a", top: 0, bottom: 300 }, { id: "b", top: 300, bottom: 700 }, { id: "c", top: 700, bottom: 1400 }, { id: "d", top: 1400, bottom: 1500 }];
    expect(keepPlace(anchor, below, 750)).toBeNull();
  });
});

describe("the pointer at rest (CC-213)", () => {
  // A list at its end, opened longer ago than his own time lasts, on which a mouse has come to rest.
  async function restedAtEnd(): Promise<ChatList> {
    const list = listAtEnd();
    await clock.advance(HIS_MS);
    list.rests(true);
    return list;
  }

  it("hisOwnTimeIsTheBottomsAndAPointerHoldsOnlyOnceItHasPassed", async () => {
    expect(HIS_MS).toBe(300);
    const list = listAtEnd();
    expect(list.holds).toBe(false);                                  // no pointer rests on it
    list.rests(true);
    expect(list.holds).toBe(true);                                   // opening positions once; an unrelated layout is held
    list.his();
    expect(list.holds).toBe(false);                                  // his explicit act is fresh
    await clock.advance(HIS_MS - 1);
    expect(list.holds).toBe(false);
    await clock.advance(1);
    expect(list.holds).toBe(true);
    list.rests(false);
    expect(list.holds).toBe(false);
  });

  it("openingDoesNotCancelOrExtendAnEarlierExplicitAct", async () => {
    const list = new ChatList(clock.now);
    list.rests(true);
    list.his();
    await clock.advance(HIS_MS - 10);
    list.open(at(0));
    expect(list.holds).toBe(false);
    await clock.advance(9);
    expect(list.holds).toBe(false);
    await clock.advance(1);
    expect(list.holds).toBe(true);
  });

  it("anUnrelatedQuestionNeverMovesTheListUnderARestingPointerImmediatelyAfterOpening", () => {
    const list = listAtEnd();
    list.rests(true);
    expect(list.laidOut(at(1400, 2000, 460))).toBeNull();
    expect([list.standsAtEnd, list.owes]).toEqual([true, true]);
  });

  // The three things hera brings to a list at its end, each under a mouse at
  // rest: no move is answered, the list is kept as one that stands at its
  // end, and that end is owed.
  it("aMessageThatJoinsUnderAPointerAtRestLeavesTheListWhereItIs", async () => {
    const list = await restedAtEnd();
    expect(list.laidOut(at(1400, 2100, 600, 13))).toBeNull();
    expect([list.standsAtEnd, list.owes]).toEqual([true, true]);
    expect(list.laidOut(at(1400, 2230, 600, 14))).toBeNull();        // and a second one
    expect([list.standsAtEnd, list.owes]).toEqual([true, true]);
  });

  it("aQuestionPinnedUnderAPointerAtRestLeavesTheListWhereItIs", async () => {
    const list = await restedAtEnd();
    expect(list.laidOut(at(1400, 2000, 460))).toBeNull();            // the panel takes 140 of what showed
    expect([list.standsAtEnd, list.owes]).toEqual([true, true]);
  });

  it("aDeliveryLineThatChangesUnderAPointerAtRestLeavesTheListWhereItIs", async () => {
    const list = await restedAtEnd();
    expect(list.laidOut(at(1400, 2024))).toBeNull();                 // a line comes under his last message
    expect([list.standsAtEnd, list.owes]).toEqual([true, true]);
    // The line goes, and another with it: the adapter kept the offset, over the room at the list's foot, and the list stands past its end.
    expect(list.laidOut(at(1400, 1976))).toBeNull();
    expect([list.standsAtEnd, list.owes]).toEqual([true, true]);
    // What is within the slack of the end is at it, and owes nothing.
    expect(list.laidOut(at(1400, 2000 + SLACK_PX))).toBeNull();
    expect([list.standsAtEnd, list.owes]).toEqual([true, false]);
  });

  // The pointer leaves the list: the screen lays the list out again, with
  // nothing changed, and the end that is owed is answered, once.
  it("thePointersLeavingBringsTheListToItsEnd", async () => {
    const list = await restedAtEnd();
    expect(list.laidOut(at(1400, 2100, 600, 13))).toBeNull();
    await clock.advance(60_000);
    expect(list.laidOut(at(1400, 2100, 600, 13))).toBeNull();        // a drawing that changed nothing, the pointer still at rest
    list.rests(false);
    expect(list.laidOut(at(1400, 2100, 600, 13))).toEqual({ type: "end" });
    list.applied(1500, at(1500, 2100, 600, 13));
    expect([list.standsAtEnd, list.owes]).toEqual([true, false]);
    expect(list.scrolled(at(1500, 2100, 600, 13))).toBe("own");
    expect(list.laidOut(at(1500, 2100, 600, 13))).toBeNull();        // answered once
    expect(list.laidOut(at(1500, 2200, 600, 14))).toEqual({ type: "end" });   // and followed again, no pointer at rest
  });

  // Audit 56's F2. An end that was paid is owed no more: the screen's move ends what a layout under the pointer
  // began. A scroll that no input told of, as to a match found in the page, whose offset a drawing reads before its
  // event comes, is then left where it stands, by a list that is kept as one at its end until that event says
  // otherwise; owed still, the drawing would have pulled the list back to its end.
  it("anEndThatWasPaidIsOwedNoMoreAndAScrollThatADrawingReadsFirstIsNotPulledBack", async () => {
    const list = await restedAtEnd();
    expect(list.laidOut(at(1400, 2100, 600, 13))).toBeNull();
    list.rests(false);
    expect(list.laidOut(at(1400, 2100, 600, 13))).toEqual({ type: "end" });
    list.applied(1500, at(1500, 2100, 600, 13));
    expect(list.scrolled(at(1500, 2100, 600, 13))).toBe("own");
    expect(list.laidOut(at(900, 2100, 600, 13))).toBeNull();
    expect([list.standsAtEnd, list.owes]).toEqual([true, false]);
    expect(list.scrolled(at(900, 2100, 600, 13))).toBe("johns");
    expect([list.standsAtEnd, list.owes]).toEqual([false, false]);
  });

  // A list left past its end, over the room its adapter held, is brought back to it as the pointer leaves.
  it("thePointersLeavingBringsAListPastItsEndBackToIt", async () => {
    const list = await restedAtEnd();
    expect(list.laidOut(at(1400, 2000, 740))).toBeNull();            // a panel went: 140 more of the list shows
    expect(list.owes).toBe(true);
    list.rests(false);
    expect(list.laidOut(at(1400, 2000, 740))).toEqual({ type: "end" });
  });

  // A move of the pointer within the list is no leaving: the screen says again that it rests, and nothing is answered.
  it("aPointerThatRestsStillHoldsWhatIsOwed", async () => {
    const list = await restedAtEnd();
    expect(list.laidOut(at(1400, 2100, 600, 13))).toBeNull();
    list.rests(true);
    expect(list.laidOut(at(1400, 2100, 600, 13))).toBeNull();
    expect([list.holds, list.owes]).toEqual([true, true]);
  });

  // His own act: the list goes to its end at once, under the pointer at rest,
  // and what the act brings in his own time is followed; after it the
  // pointer holds again.
  it("hisOwnActBringsTheListToItsEndAtOnceAndWhatItBringsIsFollowed", async () => {
    const list = await restedAtEnd();
    expect(list.laidOut(at(1400, 2100, 600, 13))).toBeNull();
    expect(list.act()).toEqual({ type: "end" });
    expect(list.holds).toBe(false);
    list.applied(1500, at(1500, 2100, 600, 13));
    expect(list.owes).toBe(false);
    await clock.advance(HIS_MS - 1);
    expect(list.laidOut(at(1500, 2190, 600, 14))).toEqual({ type: "end" });   // the message he sent joins: followed
    list.applied(1590, at(1590, 2190, 600, 14));
    await clock.advance(1);
    expect(list.holds).toBe(true);
    expect(list.laidOut(at(1590, 2300, 600, 15))).toBeNull();        // the session's reply, by hera's word: held
    expect(list.owes).toBe(true);
  });

  // An empty opening positions its first entries once, but does not grant unrelated changes a grace window.
  it("anEmptyOpeningPositionsItsFirstEntriesButHoldsLaterChanges", async () => {
    const list = new ChatList(clock.now);
    list.rests(true);
    expect(list.open(at(0, 0, 600, 0))).toBeNull();
    await clock.advance(HIS_MS - 1);
    expect(list.laidOut(at(0))).toEqual({ type: "end" });            // its entries are drawn
    list.applied(1400, at(1400));
    expect(list.laidOut(at(1400, 2000, 460))).toBeNull();            // an unrelated question, still within opening's old window
    expect(list.owes).toBe(true);
  });

  // What the screen says is his own (`his`): a key he typed, a write of his
  // on its way. The end that is owed is answered by the next layout, though
  // it changes nothing, and what changes in his own time is followed.
  it("whatTheScreenSaysIsHisOwnIsNotHeldAndBringsTheEndThatIsOwed", async () => {
    const list = await restedAtEnd();
    expect(list.laidOut(at(1400, 2100, 600, 13))).toBeNull();
    list.his();
    expect(list.holds).toBe(false);
    expect(list.laidOut(at(1400, 2100, 600, 13))).toEqual({ type: "end" });
    list.applied(1500, at(1500, 2100, 600, 13));
    expect(list.laidOut(at(1500, 2100, 570, 13))).toEqual({ type: "end" });   // the composer grows a row under his typing
    list.applied(1530, at(1530, 2100, 570, 13));
    await clock.advance(HIS_MS);
    expect(list.holds).toBe(true);
    expect(list.laidOut(at(1530, 2200, 570, 14))).toBeNull();
  });

  // A list John scrolled back is left where he reads, as before, and owes nothing when the pointer leaves.
  it("aListScrolledBackUnderAPointerAtRestIsLeftWhereHeReadsAndOwesNothing", async () => {
    const list = await restedAtEnd();
    list.input("wheel");
    expect(list.scrolled(at(600))).toBe("johns");
    await clock.advance(USER_SCROLL_QUIET_MS);
    expect(list.laidOut(at(600, 2100, 600, 13))).toBeNull();
    expect(list.laidOut(at(600, 2100, 460, 13))).toBeNull();
    expect([list.standsAtEnd, list.owes]).toEqual([false, false]);
    list.rests(false);
    expect(list.laidOut(at(600, 2100, 460, 13))).toBeNull();
    expect([list.standsAtEnd, list.owes]).toEqual([false, false]);
  });

  // A scroll of his while the end is owed puts the list where he reads: nothing is owed any more. And one that ends at
  // the list's end is kept there, under the pointer that still rests, by nothing but his scroll.
  it("aScrollOfJohnsWhileTheEndIsOwedStandsWhereHePutIt", async () => {
    const list = await restedAtEnd();
    expect(list.laidOut(at(1400, 2100, 600, 13))).toBeNull();
    list.input("wheel");
    expect(list.scrolled(at(1450, 2100, 600, 13))).toBe("johns");
    expect([list.standsAtEnd, list.owes]).toEqual([false, false]);
    list.rests(false);
    await clock.advance(USER_SCROLL_QUIET_MS);
    expect(list.laidOut(at(1450, 2100, 600, 13))).toBeNull();
    list.rests(true);
    list.input("wheel");
    expect(list.scrolled(at(1500, 2100, 600, 13))).toBe("johns");
    expect([list.standsAtEnd, list.owes]).toEqual([true, false]);
    await clock.advance(USER_SCROLL_QUIET_MS);
    expect(list.laidOut(at(1500, 2200, 600, 14))).toBeNull();        // what joins next is held again
    expect(list.owes).toBe(true);
  });

  // The pointer leaves while he still scrolls: no move is answered then, and his scroll's own event says where the list stands.
  it("aPointerThatLeavesWhileHeScrollsBringsNoMove", async () => {
    const list = await restedAtEnd();
    expect(list.laidOut(at(1400, 2100, 600, 13))).toBeNull();
    list.input("wheel");
    list.rests(false);
    expect(list.laidOut(at(1400, 2100, 600, 13))).toBeNull();
    expect(list.scrolled(at(1380, 2100, 600, 13))).toBe("johns");
    await clock.advance(USER_SCROLL_QUIET_MS);
    expect(list.laidOut(at(1380, 2100, 600, 13))).toBeNull();
    expect([list.standsAtEnd, list.owes]).toEqual([false, false]);
  });

  // With no layout judged under a pointer at rest, nothing is owed, whatever the measures say: no move is kept for later but that one.
  it("nothingIsOwedThatNoPointerHeld", () => {
    const list = listAtEnd();
    expect(list.laidOut(at(1400, 2100, 600, 13))).toEqual({ type: "end" });
    expect(list.owes).toBe(false);
    expect(list.laidOut(at(1400, 2100, 600, 13))).toBeNull();        // the move was not made: it is not asked for again
  });

  // The number of the room that the list's adapter holds at its foot: what the list lacks under what shows of it at its
  // offset, in whole pixels, and a pixel over; nothing for a list that reaches the foot of what shows, and nothing at the
  // list's top, where no list is brought back.
  it("theRoomIsWhatTheListLacksAtItsOffsetAndAPixelOver", () => {
    expect(ROOM_SLACK_PX).toBe(1);
    expect([roomFor(at(1420, 2020, 700)), roomFor(at(1420, 2020, 600)), roomFor(at(1420, 2019.5, 600)), roomFor(at(1400, 2020, 600)), roomFor(at(0, 300, 600))])
      .toEqual([101, 0, 2, 0, 0]);
  });

  // A clock that was set back forgets his act: the pointer holds at once, and never longer than its time.
  it("aClockSetBackForgetsHisAct", () => {
    let now = clock.now();
    const list = new ChatList(() => now);
    list.open(at(0));
    list.applied(1400, at(1400));
    list.rests(true);
    list.his();
    expect(list.holds).toBe(false);
    now -= 60_000;
    expect(list.holds).toBe(true);
    now += 60_000;
    expect(list.holds).toBe(true);
  });
});
