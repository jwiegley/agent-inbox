// Where a chat's list stands, and what brings its end into sight (the system
// design's S7.2; the design, section 8; the chat plan's Review Focus 4): the
// native rule, the browser's rule around it, and the place kept. Three
// groups, each named for where its tests come from.
//
// The first is ChatScrollTests.swift, its 21 tests on `ChatScroll`, each
// under its Swift name with the Swift's measures and values: a Swift
// `ChatScroll.Measure` is a `Measure` field for field, its `standsAtEnd` the
// function of that name, a `Move` an object with a `type` where the Swift has
// an enum's case, and the rule a class where the Swift has a struct, so the
// Swift's helper `atEnd` gives a new one each time.
//
// The second is the chat plan's own cases on `ChatList`, the browser's rule
// around that one, and on the place kept: a browser has no scroll phases, so
// every scroll event the screen cannot prove its own is John's, a move
// refused while he scrolls is never made later, and a list that does not
// stand at its end keeps what he reads where it was. No Swift test names
// them. The last is this client's own, what those leave open.
//
// Time is the test's clock, moved by hand; nothing here sleeps.
import { beforeEach, describe, expect, it } from "vitest";
import { ChatList, ChatScroll, EARLIER_AT_PX, SLACK_PX, USER_SCROLL_QUIET_MS, anchorOf, endOffset, keepPlace, standsAtEnd } from "../../../src/core/chat/scroll";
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
  list.open(null, at(0));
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

  // A list that holds no entry stands nowhere: the entries drawn into it,
  // before the opening has said where reading resumes, are left at their
  // top, never shown at their end first.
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

  it("aChatJohnHasSeenWholeOpensAtItsEnd", () => {
    const scroll = new ChatScroll();
    expect(scroll.standsAtEnd).toBe(false);
    expect(scroll.opened(null)).toEqual({ type: "end" });
    expect(scroll.standsAtEnd).toBe(true);
  });

  // The entries drawn after the opening, as a Positron chat's are, whose text
  // comes with it: the list is brought to its end again once they are
  // measured.
  it("aChatOpenedAtItsEndGoesThereOnceItsEntriesAreDrawn", () => {
    const scroll = new ChatScroll();
    scroll.opened(null);
    const empty = measure(0, 32, 500, 0);
    expect(scroll.measured(empty, measure(6, 900, 500, 0), false)).toEqual({ type: "end" });
    expect(scroll.standsAtEnd).toBe(true);
  });

  it("aChatWithAnUnreadMessageOpensAtItAndIsLeftThere", () => {
    const scroll = new ChatScroll();
    expect(scroll.opened("m-2001")).toEqual({ type: "message", id: "m-2001" });
    expect(scroll.standsAtEnd).toBe(false);
    // Its entries, drawn after the opening with the first unread message at the top, do not take the list to its end.
    const empty = measure(0, 32, 500, 0);
    const atUnread = measure(6, 900, 500, 150);
    expect(scroll.measured(empty, atUnread, false)).toBeNull();
    expect(scroll.standsAtEnd).toBe(false);
    // Nor does a message that joins while John reads from there.
    expect(scroll.measured(atUnread, measure(7, 980, 500, 150), false)).toBeNull();
    expect(scroll.standsAtEnd).toBe(false);
  });

  // The move to the first unread message, of a list already drawn, is the
  // screen's own: where it leaves the list at its end, the unread messages
  // all in sight, the list stands there.
  it("aChatOpenedAtAnUnreadMessageNearItsEndStandsAtItsEnd", () => {
    const scroll = new ChatScroll();
    scroll.opened("m-2004");
    const drawn = measure(6, 900, 500, 0);
    expect(scroll.measured(drawn, measure(6, 900, 500, 400), false)).toBeNull();
    expect(scroll.standsAtEnd).toBe(true);
    expect(scroll.measured(measure(6, 900, 500, 400), measure(7, 980, 500, 400), false)).toEqual({ type: "end" });
  });

  // A chat that shows whole opens at an unread message without moving, so
  // nothing is measured after the opening: the list stood at its end by its
  // last measure, and a message that no longer fits is followed.
  it("aChatThatShowedWholeFollowsAMessageThatNoLongerFits", () => {
    const scroll = new ChatScroll();
    const whole = measure(4, 463, 510, 0);
    scroll.measured(measure(0, 0, 510, 0), whole, false);
    scroll.opened("m-2001");
    expect(scroll.measured(whole, measure(5, 600, 510, 0), false)).toEqual({ type: "end" });
    expect(scroll.standsAtEnd).toBe(true);
  });

  // The screen shows again, as from under the pane, with messages that joined
  // meanwhile: the entries are drawn and the list moved to the first of them
  // in one measure, and it is left there, though it stood at its end before.
  it("aChatOpenedAgainAtAMessageThatJoinedMeanwhileIsLeftAtIt", () => {
    const scroll = new ChatScroll();
    const whole = measure(4, 463, 510, 0);
    scroll.measured(measure(0, 0, 510, 0), whole, false);
    expect(scroll.standsAtEnd).toBe(true);
    scroll.opened("m-2005");
    expect(scroll.measured(whole, measure(7, 1400, 510, 300), false)).toBeNull();
    expect(scroll.standsAtEnd).toBe(false);
  });

  // John's acts.

  // The composer focused, a message sent, a chip taken, Send again: the list
  // goes to its end from wherever John read.
  it("JohnsActBringsTheListToItsEndFromWhereverItStood", () => {
    const scroll = new ChatScroll();
    scroll.opened("m-2001");
    expect(scroll.johnActed()).toEqual({ type: "end" });
    expect(scroll.standsAtEnd).toBe(true);
  });

  // The case of the run: the composer takes the focus, then the keyboard
  // takes the list's lower part.
  it("theKeyboardComingUpLeavesTheListAtItsEnd", () => {
    const scroll = new ChatScroll();
    scroll.opened("m-2001");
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
    const scroll = new ChatScroll();
    scroll.opened("m-2001");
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
    scroll.opened(null);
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
    short.opened(null);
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
    expect(list.open(null, at(0))).toEqual({ type: "end" });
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

  it("aChatOpensAtItsFirstUnreadMessageOnceItsEntriesAreDrawn", () => {
    const list = new ChatList(clock.now);
    expect(list.open(null, at(0, 0, 600, 0))).toBeNull();           // nothing drawn yet
    expect(list.laidOut(at(0))).toEqual({ type: "end" });            // drawn: a chat John has seen whole goes to its end
    const unread = new ChatList(clock.now);
    expect(unread.open("m-2002", at(0))).toEqual({ type: "message", id: "m-2002" });
    unread.applied(700, at(700)); unread.scrolled(at(700));
    expect(unread.laidOut(at(700, 2100))).toBeNull();                // left at the unread message, whatever joins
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
    const kinds: ScrollInput[] = ["wheel", "touchstart", "touchmove", "touchend", "key", "pointer"];
    for (const kind of kinds) {
      const list = listAtEnd();
      expect(list.laidOut(at(1400, 2100)), kind).toEqual({ type: "end" });
      list.applied(1500, at(1500, 2100));
      list.input(kind);
      expect(list.johnScrolls, kind).toBe(true);
      if (kind === "touchstart") list.input("touchend");
      await clock.advance(10_000);
      expect(list.johnScrolls, kind).toBe(false);
      expect(list.scrolled(at(1500, 2100)), kind).toBe("johns");
    }
  });

  // John's own act is made while the list coasts from his scroll: the move's
  // scroll event then comes while he scrolls and is taken for his, which only
  // reads where the list stands, at its end.
  it("aMovesEchoThatComesWhileJohnScrollsIsJohnsAndTheListStandsWhereItIs", async () => {
    const list = listAtEnd();
    list.input("wheel");
    expect(list.scrolled(at(300))).toBe("johns");
    expect(list.act()).toEqual({ type: "end" });
    list.applied(1400, at(1400));
    expect(list.scrolled(at(1400))).toBe("johns");
    expect(list.standsAtEnd).toBe(true);
    await clock.advance(USER_SCROLL_QUIET_MS);
    expect(list.laidOut(at(1400, 2100))).toEqual({ type: "end" });   // his reply's hold is drawn: followed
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

  // Content shrank and the browser brought the offset back inside it: no
  // input told of it and no move of the screen's left that offset, so the
  // event is John's, and the list stands where its measure says.
  it("aClampAfterContentShrankIsJohnsAndTheListStillStandsAtItsEnd", async () => {
    const list = listAtEnd();
    expect(list.laidOut(at(1300, 1900, 600, 11))).toBeNull();        // a message goes; the list followed its end by itself
    expect(list.scrolled(at(1300, 1900, 600, 11))).toBe("johns");
    expect([list.standsAtEnd, list.johnScrolls]).toEqual([true, true]);
    await clock.advance(USER_SCROLL_QUIET_MS);
    expect(list.laidOut(at(1300, 2000))).toEqual({ type: "end" });   // the next message is followed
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
    expect(list.open(null, one)).toBeNull();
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
