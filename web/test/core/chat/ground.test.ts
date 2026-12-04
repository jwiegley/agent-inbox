// The chat's bottom under a resting pointer (core/chat/ground.ts; the lead's
// word of 2026-12-04, on John's own of the button under his cursor): which
// parts a drawing changes, the ground of a change, whether a pointer rests
// on it, a part of the changes taken by itself, and the record that says
// what is drawn, drawing by drawing. This client's own cases; the browser's
// are e2e/chat-rests.spec.ts.
//
// The layouts are made by hand, in CSS pixels: a pane from 100 to 500 wide,
// the composer's panel with its top at 600, and the parts stacked on it.
// The clock is the tests' own, moved by hand.
import { describe, expect, it } from "vitest";
import { BottomHeld, HIS_MS, LEAVE, accepted, changedParts, groundOf, restsOn } from "../../../src/core/chat/ground";
import type { At, Laid, Part, Rect } from "../../../src/core/chat/ground";
import { SETTLE_MS } from "../../../src/core/settle";

const part = (key: string, sig: string = key, value: string = sig): Part<string> => ({ key, sig, value });
const keys = (parts: readonly Part<string>[]): string[] => parts.map((one) => one.key);
const values = (parts: readonly Part<string>[]): string[] => parts.map((one) => one.value);

// A layout of the parts `stack`, each a key and a height, from the top down, standing on a panel whose top is `foot`; and the control under the composer where `leave`.
function laid(stack: readonly [string, number][], more: { foot?: number; leave?: Rect } = {}): Laid {
  const foot = more.foot ?? 600, parts = new Map<string, Rect>();
  let bottom = foot;
  for (const [key, height] of [...stack].reverse()) {
    parts.set(key, { left: 100, right: 500, top: bottom - height, bottom });
    bottom -= height;
  }
  if (more.leave !== undefined) parts.set(LEAVE, more.leave);
  return { left: 100, right: 500, top: bottom, foot, parts };
}
const LEAVE_BOX: Rect = { left: 120, right: 220, top: 660, bottom: 700 };

describe("which parts a drawing changes (changedParts)", () => {
  it("thoseThatWentThoseThatAreAnotherAndThoseThatComeInThatOrder", () => {
    expect(changedParts([part("a"), part("b"), part("c")], [part("a"), part("b"), part("c")])).toEqual([]);
    expect(changedParts([part("a"), part("b", "1"), part("c")], [part("b", "2"), part("c"), part("d")])).toEqual(["a", "b", "d"]);
    expect(changedParts([], [part("a")])).toEqual(["a"]);
    expect(changedParts([part("a")], [])).toEqual(["a"]);
  });

  it("partsThatBothHoldInAnotherOrderAreAllChanged", () => {
    expect(changedParts([part("a"), part("b"), part("c")], [part("b"), part("a"), part("c")])).toEqual(["a", "b", "c"]);
    // A part that comes between two changes no order.
    expect(changedParts([part("a"), part("c")], [part("a"), part("b"), part("c")])).toEqual(["b"]);
  });

  it("theSameIsTheSignaturesUnlessARuleIsHanded", () => {
    const byValue = (was: Part<string>, is: Part<string>): boolean => was.value === is.value;
    expect(changedParts([part("a", "1", "x")], [part("a", "1", "y")])).toEqual([]);
    expect(changedParts([part("a", "1", "x")], [part("a", "1", "y")], byValue)).toEqual(["a"]);
    expect(changedParts([part("a", "1", "x")], [part("a", "2", "x")], byValue)).toEqual([]);
  });
});

describe("the ground of a change (groundOf, restsOn)", () => {
  const two = laid([["q:1", 120], ["chips", 50]]);

  it("aPartThatComesOnTopTakesTheStripItCoversAndEverythingDownToItsOwnFoot", () => {
    const three = laid([["q:2", 100], ["q:1", 120], ["chips", 50]]);
    // The stack stood from 430; with the new panel on top it stands from 330. The new panel's foot is at 430: what stands under it does not move.
    expect(groundOf(two, three, ["q:2"])).toEqual([{ left: 100, right: 500, top: 330, bottom: 430 }]);
    // And the same ground as it goes.
    expect(groundOf(three, two, ["q:2"])).toEqual([{ left: 100, right: 500, top: 330, bottom: 430 }]);
  });

  it("aPartThatComesUnderTheOthersMovesThemAll", () => {
    const chipsCome = laid([["q:1", 120], ["chips", 50], ["replies", 40]]);
    // The replies come at the stack's foot: from the new top, 390, to their own foot, 600.
    expect(groundOf(two, chipsCome, ["replies"])).toEqual([{ left: 100, right: 500, top: 390, bottom: 600 }]);
  });

  it("aPartThatChangesWhereItStandsHasTheGroundFromTheHigherTopToItsFoot", () => {
    // The panel is shorter by 80: the stack's top goes from 430 to 510, and the panel's foot stays at 550, over the chips.
    const shorter = laid([["q:1", 40], ["chips", 50]]);
    expect(groundOf(two, shorter, ["q:1"])).toEqual([{ left: 100, right: 500, top: 430, bottom: 550 }]);
    // Taller by 60: from the new top, 370.
    expect(groundOf(two, laid([["q:1", 180], ["chips", 50]]), ["q:1"])).toEqual([{ left: 100, right: 500, top: 370, bottom: 550 }]);
    // Two parts changed: down to the foot of the lower.
    expect(groundOf(two, laid([["q:1", 40], ["chips", 70]]), ["q:1", "chips"])).toEqual([{ left: 100, right: 500, top: 430, bottom: 600 }]);
  });

  it("whereThePanelItselfStandsElsewhereTheWholeStackIsTheGround", () => {
    // The composer's panel grew by 30 at the same drawing: everything over it moved with it.
    const moved = laid([["q:2", 100], ["q:1", 120], ["chips", 50]], { foot: 570 });
    expect(groundOf(two, moved, ["q:2"])).toEqual([{ left: 100, right: 500, top: 300, bottom: 600 }]);
  });

  it("theControlUnderTheComposerHasItsOwnBoxAndNoOther", () => {
    const before = laid([["q:1", 120]], { leave: LEAVE_BOX }), wider: Rect = { ...LEAVE_BOX, right: 260 };
    expect(groundOf(before, laid([["q:1", 120]], { leave: wider }), [LEAVE])).toEqual([LEAVE_BOX, wider]);
    // With a change of the stack besides, each ground is its own box.
    expect(groundOf(before, laid([["q:1", 40]], { leave: wider }), ["q:1", LEAVE])).toEqual([{ left: 100, right: 500, top: 480, bottom: 600 }, LEAVE_BOX, wider]);
    expect(groundOf(before, before, [])).toEqual([]);
  });

  it("aPointerRestsOnAGroundInsideOneOfItsBoxesAnEdgeAmongIt", () => {
    const ground: Rect[] = [{ left: 100, right: 500, top: 330, bottom: 430 }, LEAVE_BOX];
    expect([restsOn({ x: 300, y: 400 }, ground), restsOn({ x: 100, y: 330 }, ground), restsOn({ x: 500, y: 430 }, ground), restsOn({ x: 150, y: 680 }, ground)]).toEqual([true, true, true, true]);
    expect([restsOn({ x: 300, y: 329 }, ground), restsOn({ x: 300, y: 431 }, ground), restsOn({ x: 99, y: 400 }, ground), restsOn({ x: 300, y: 680 }, ground)]).toEqual([false, false, false, false]);
    // No pointer rests anywhere, a finger among them; and nothing rests on no ground.
    expect([restsOn(null, ground), restsOn({ x: 300, y: 400 }, [])]).toEqual([false, false]);
  });
});

describe("a part of the changes taken by itself (accepted)", () => {
  it("whatWentIsGoneWhatChangedIsAsWantedAndWhatComesStandsAfterItsNeighbour", () => {
    const shown = [part("a", "1"), part("b", "1"), part("c", "1")], wanted = [part("x"), part("a", "2"), part("y"), part("c", "2"), part("z")];
    expect(accepted(shown, wanted, new Set()).map((one) => one.key + one.sig)).toEqual(["a1", "b1", "c1"]);
    expect(accepted(shown, wanted, new Set(["b"])).map((one) => one.key + one.sig)).toEqual(["a1", "c1"]);
    expect(accepted(shown, wanted, new Set(["a", "c"])).map((one) => one.key + one.sig)).toEqual(["a2", "b1", "c2"]);
    // A part that comes stands after the nearest part before it in what is wanted that is drawn; the first where none is.
    expect(keys(accepted(shown, wanted, new Set(["x"])))).toEqual(["x", "a", "b", "c"]);
    expect(keys(accepted(shown, wanted, new Set(["y"])))).toEqual(["a", "y", "b", "c"]);
    expect(keys(accepted(shown, wanted, new Set(["z"])))).toEqual(["a", "b", "c", "z"]);
    expect(keys(accepted(shown, wanted, new Set(["a", "b", "c", "x", "y", "z"])))).toEqual(keys(wanted));
  });
});

describe("what is drawn of the bottom, drawing by drawing (BottomHeld)", () => {
  // A record on a clock the test moves, and the pointer the test puts.
  function record(): { held: BottomHeld<string>; pass: (ms: number) => void } {
    let now = 1_000_000;
    return { held: new BottomHeld<string>(() => now), pass: (ms) => { now += ms; } };
  }
  const ON_THE_LIST: At = { x: 300, y: 200 }, ON_THE_STRIP: At = { x: 300, y: 400 }, ON_THE_PANEL: At = { x: 300, y: 500 }, ON_THE_CHIPS: At = { x: 300, y: 580 };
  const ON_LEAVE: At = { x: 150, y: 680 };
  const one = [part("q:1"), part("chips")], oneLaid = laid([["q:1", 120], ["chips", 50]], { leave: LEAVE_BOX });
  const two = [part("q:2"), part("q:1"), part("chips")], twoLaid = laid([["q:2", 100], ["q:1", 120], ["chips", 50]], { leave: LEAVE_BOX });

  // A record that draws `one`, laid out, with nothing held.
  function standing(pointer: At = null): ReturnType<typeof record> {
    const made = record();
    expect(keys(made.held.draw(one, pointer).parts)).toEqual(["q:1", "chips"]);
    expect(made.held.committed(oneLaid, pointer)).toBe(false);
    return made;
  }

  it("theFirstDrawingIsDrawnWhateverRestsWhere", () => {
    const { held } = record();
    const drawn = held.draw(one, ON_THE_PANEL);
    expect([keys(drawn.parts), [...drawn.inert]]).toEqual([["q:1", "chips"], []]);
    expect(held.committed(oneLaid, ON_THE_PANEL)).toBe(false);
  });

  it("withNoPointerAtRestEveryChangeIsDrawnAtOnce", () => {
    const { held } = standing();
    const drawn = held.draw(two, null);
    expect([keys(drawn.parts), [...drawn.inert]]).toEqual([["q:2", "q:1", "chips"], []]);
    expect(held.committed(twoLaid, null)).toBe(false);
    expect(held.moved(null)).toBe(false);
  });

  it("aPartThatComesIsTakenBackWhereThePointerRestsOnTheStripItCoversAndComesWhenThePointerHasLeft", () => {
    const { held } = standing(ON_THE_STRIP);
    // Drawn to be measured: the strip from 330 to 430 is its ground, and the pointer rests at 400.
    expect(keys(held.draw(two, ON_THE_STRIP).parts)).toEqual(["q:2", "q:1", "chips"]);
    expect(held.committed(twoLaid, ON_THE_STRIP)).toBe(true);
    // Drawn again, as it stood: the part that would come is not drawn, and nothing that stands is inert.
    const back = held.draw(two, ON_THE_STRIP);
    expect([keys(back.parts), [...back.inert]]).toEqual([["q:1", "chips"], []]);
    expect(held.committed(oneLaid, ON_THE_STRIP)).toBe(false);
    // And so in every drawing while the pointer rests there, and moves there.
    expect(keys(held.draw(two, { x: 320, y: 410 }).parts)).toEqual(["q:1", "chips"]);
    expect(held.committed(oneLaid, { x: 320, y: 410 })).toBe(false);
    expect([held.moved({ x: 320, y: 410 }), held.moved({ x: 300, y: 330 })]).toEqual([false, false]);
    // The pointer leaves the ground, for the list above it: the screen draws again, and the part comes and stays.
    expect(held.moved(ON_THE_LIST)).toBe(true);
    expect(keys(held.draw(two, ON_THE_LIST).parts)).toEqual(["q:2", "q:1", "chips"]);
    expect(held.committed(twoLaid, ON_THE_LIST)).toBe(false);
    expect(held.moved(ON_THE_LIST)).toBe(false);
    const stays = held.draw(two, ON_THE_LIST);
    expect([keys(stays.parts), [...stays.inert]]).toEqual([["q:2", "q:1", "chips"], []]);
  });

  it("aPointerThatRestsUnderTheLowestChangedPartHoldsNothingBack", () => {
    const { held } = standing(ON_THE_CHIPS);
    // The new panel's foot is at 430; the chips, at 550 to 600, do not move.
    expect(keys(held.draw(two, ON_THE_CHIPS).parts)).toEqual(["q:2", "q:1", "chips"]);
    expect(held.committed(twoLaid, ON_THE_CHIPS)).toBe(false);
    expect(keys(held.draw(two, ON_THE_CHIPS).parts)).toEqual(["q:2", "q:1", "chips"]);
    // And one that rests on the list over the strip.
    const far = standing(ON_THE_LIST);
    far.held.draw(two, ON_THE_LIST);
    expect(far.held.committed(twoLaid, ON_THE_LIST)).toBe(false);
  });

  it("aPartThatChangedIsDrawnAsItStoodAndIsInertUntilThePointerHasLeft", () => {
    const { held } = standing(ON_THE_PANEL);
    const resolved = [part("q:1", "resolved", "its resolved line"), part("chips", "chips", "the chips anew")];
    held.draw(resolved, ON_THE_PANEL);
    expect(held.committed(laid([["q:1", 40], ["chips", 50]], { leave: LEAVE_BOX }), ON_THE_PANEL)).toBe(true);
    const back = held.draw(resolved, ON_THE_PANEL);
    // The panel as it stood, inert; the chips, which did not change, of their newest value.
    expect([values(back.parts), [...back.inert], held.holds("q:1"), held.holds("chips")]).toEqual([["q:1", "the chips anew"], ["q:1"], true, false]);
    expect(held.committed(oneLaid, ON_THE_PANEL)).toBe(false);
    // It has gone altogether meanwhile: as it stood still, and inert.
    const gone = held.draw([part("chips")], ON_THE_PANEL);
    expect([keys(gone.parts), [...gone.inert]]).toEqual([["q:1", "chips"], ["q:1"]]);
    // The pointer leaves the pane: no pointer rests, and what the chat wants is drawn.
    expect(held.moved(null)).toBe(true);
    const free = held.draw([part("chips")], null);
    expect([keys(free.parts), [...free.inert], held.holds("q:1")]).toEqual([["chips"], [], false]);
  });

  it("aChangeThatIsUndoneWhileItIsHeldLeavesNothingHeld", () => {
    const { held } = standing(ON_THE_STRIP);
    held.draw(two, ON_THE_STRIP);
    expect(held.committed(twoLaid, ON_THE_STRIP)).toBe(true);
    held.draw(two, ON_THE_STRIP);
    held.committed(oneLaid, ON_THE_STRIP);
    // The question that would have come has gone again: the chat wants what stands.
    const same = held.draw(one, ON_THE_STRIP);
    expect([keys(same.parts), [...same.inert], held.moved(ON_THE_LIST)]).toEqual([["q:1", "chips"], [], false]);
  });

  it("theTwoGroundsAreHeldEachByItself", () => {
    const next = [part("q:1"), part("chips", "other words"), part(LEAVE, "next")], done = [part("q:1"), part("chips"), part(LEAVE, "doneForNow")];
    const start = (pointer: At): BottomHeld<string> => {
      const { held } = record();
      held.draw(done, pointer);
      held.committed(oneLaid, pointer);
      return held;
    };
    // The pointer rests on a chip: the chips stand as they stood, inert, and Next takes Done for now's place, on its own ground.
    const onChips = start(ON_THE_CHIPS);
    onChips.draw(next, ON_THE_CHIPS);
    expect(onChips.committed(oneLaid, ON_THE_CHIPS)).toBe(true);
    const chipsHeld = onChips.draw(next, ON_THE_CHIPS);
    expect([chipsHeld.parts.map((one) => one.key + ":" + one.sig), [...chipsHeld.inert]]).toEqual([["q:1:q:1", "chips:chips", LEAVE + ":next"], ["chips"]]);
    expect(onChips.committed(oneLaid, ON_THE_CHIPS)).toBe(false);
    // From the chips he goes to that control: he has left the chips' ground, and the control's ground holds nothing, since it changed before he came.
    expect(onChips.moved(ON_LEAVE)).toBe(true);
    onChips.draw(next, ON_LEAVE);
    expect(onChips.committed(oneLaid, ON_LEAVE)).toBe(false);
    const all = onChips.draw(next, ON_LEAVE);
    expect([all.parts.map((one) => one.sig), [...all.inert]]).toEqual([["q:1", "other words", "next"], []]);

    // The pointer rests on Done for now: it stands, inert, and the chips change, on their own ground.
    const onLeave = start(ON_LEAVE);
    onLeave.draw(next, ON_LEAVE);
    expect(onLeave.committed(oneLaid, ON_LEAVE)).toBe(true);
    const leaveHeld = onLeave.draw(next, ON_LEAVE);
    expect([leaveHeld.parts.map((one) => one.sig), [...leaveHeld.inert], onLeave.holds(LEAVE)]).toEqual([["q:1", "other words", "doneForNow"], [LEAVE], true]);
    expect(onLeave.committed(oneLaid, ON_LEAVE)).toBe(false);
    expect([onLeave.moved(ON_LEAVE), onLeave.moved(ON_THE_CHIPS)]).toEqual([false, true]);
  });

  it("whatHisOwnActBringsToThePartHeActedOnIsDrawnWhereItStandsForTheSettleTimeAndNoLonger", () => {
    expect(HIS_MS).toBe(SETTLE_MS);
    const resolved = [part("q:1", "answered"), part("chips")];
    // Low on the panel, where its shorter forms stand too.
    const LOW_ON_THE_PANEL: At = { x: 300, y: 540 };
    const { held, pass } = standing(LOW_ON_THE_PANEL);
    held.acted("q:1");
    pass(HIS_MS - 1);
    const drawn = held.draw(resolved, LOW_ON_THE_PANEL);
    expect([drawn.parts.map((one) => one.sig), [...drawn.inert]]).toEqual([["answered", "chips"], []]);
    // Nothing was tried: the drawing stays whatever its layout.
    expect(held.committed(laid([["q:1", 40], ["chips", 50]], { leave: LEAVE_BOX }), LOW_ON_THE_PANEL)).toBe(false);
    // What hera says of it later came by her word: held, under the pointer that still rests there.
    pass(1);
    const later = [part("q:1", "resolved"), part("chips")];
    held.draw(later, LOW_ON_THE_PANEL);
    expect(held.committed(laid([["q:1", 30], ["chips", 50]], { leave: LEAVE_BOX }), LOW_ON_THE_PANEL)).toBe(true);
    expect(held.draw(later, LOW_ON_THE_PANEL).parts.map((one) => one.sig)).toEqual(["answered", "chips"]);

    // His act on one part is no leave for another: the chips he typed away go, and the panel that hera changed in the same drawing is held.
    const typed = standing(ON_THE_PANEL);
    typed.held.acted("chips");
    const both = [part("q:1", "resolved")];
    expect(keys(typed.held.draw(both, ON_THE_PANEL).parts)).toEqual(["q:1"]);
    expect(typed.held.committed(laid([["q:1", 40]], { leave: LEAVE_BOX }), ON_THE_PANEL)).toBe(true);
    const mixed = typed.held.draw(both, ON_THE_PANEL);
    expect([mixed.parts.map((one) => one.sig), [...mixed.inert]]).toEqual([["q:1"], ["q:1"]]);
  });

  // The lead's ruling of 2026-12-04: what his own answer brings comes where it comes, whenever hera brings it.
  it("whatHisAnswerBringsIsDrawnWhereItComesWheneverHeraBringsItAndWhatComesAfterIsHeld", () => {
    const LOW_ON_THE_PANEL: At = { x: 300, y: 540 };
    const on = new Set(["q:1"]), off = new Set<string>();
    const sigs = (drawn: { parts: readonly Part<string>[]; inert: ReadonlySet<string> }): unknown => [drawn.parts.map((one) => one.sig), [...drawn.inert]];
    const { held, pass } = standing(LOW_ON_THE_PANEL);
    // He answers by the question: the line of his answer on its way stands in the options' place at once.
    held.answered("q:1");
    expect(sigs(held.draw([part("q:1", "sending"), part("chips")], LOW_ON_THE_PANEL, on))).toEqual([["sending", "chips"], []]);
    expect(held.committed(laid([["q:1", 40], ["chips", 50]], { leave: LEAVE_BOX }), LOW_ON_THE_PANEL)).toBe(false);
    // A minute on, far past the settle time, hera serves another version of it, the answer on its way still: his own.
    pass(60_000);
    expect(sigs(held.draw([part("q:1", "sending", "held by hera"), part("chips")], LOW_ON_THE_PANEL, on))).toEqual([["sending", "chips"], []]);
    expect(held.committed(laid([["q:1", 40], ["chips", 50]], { leave: LEAVE_BOX }), LOW_ON_THE_PANEL)).toBe(false);
    // And a minute after that the line it resolved on, with its Next: under the mouse that rests where he pressed, drawn, and live.
    pass(60_000);
    const resolved = [part("q:1", "resolved"), part("chips")];
    expect(sigs(held.draw(resolved, LOW_ON_THE_PANEL, off))).toEqual([["resolved", "chips"], []]);
    expect([held.committed(laid([["q:1", 30], ["chips", 50]], { leave: LEAVE_BOX }), LOW_ON_THE_PANEL), held.holds("q:1")]).toEqual([false, false]);
    // What the page draws of that end within the settle time is his still: the mark and the word come in two drawings.
    pass(HIS_MS - 1);
    expect(sigs(held.draw([part("q:1", "resolved again"), part("chips")], LOW_ON_THE_PANEL, off))).toEqual([["resolved again", "chips"], []]);
    expect(held.committed(laid([["q:1", 30], ["chips", 50]], { leave: LEAVE_BOX }), LOW_ON_THE_PANEL)).toBe(false);
    // From then on the question is awaited no more: what hera changes of it is held under the mouse.
    pass(1);
    const gone = [part("chips")];
    held.draw(gone, LOW_ON_THE_PANEL, off);
    expect(held.committed(laid([["chips", 50]], { leave: LEAVE_BOX }), LOW_ON_THE_PANEL)).toBe(true);
    expect(sigs(held.draw(gone, LOW_ON_THE_PANEL, off))).toEqual([["resolved again", "chips"], ["q:1"]]);
  });

  it("anAnswerThatSetNothingOnItsWayIsAwaitedNoLongerThanTheSettleTime", () => {
    const LOW_ON_THE_PANEL: At = { x: 300, y: 540 };
    const resolved = [part("q:1", "resolved"), part("chips")], short = laid([["q:1", 30], ["chips", 50]], { leave: LEAVE_BOX });
    // A press that hera refused, or that the bottom's wait did not take: a millisecond short of the settle time a change of the part is his.
    const within = standing(LOW_ON_THE_PANEL);
    within.held.answered("q:1");
    within.pass(HIS_MS - 1);
    expect(within.held.draw(resolved, LOW_ON_THE_PANEL).parts.map((one) => one.sig)).toEqual(["resolved", "chips"]);
    expect(within.held.committed(short, LOW_ON_THE_PANEL)).toBe(false);
    // At the settle time's end it is not, and it gets no time more: a drawing that changes nothing lets the waiting go.
    const after = standing(LOW_ON_THE_PANEL);
    after.held.answered("q:1");
    after.pass(HIS_MS);
    after.held.draw(one, LOW_ON_THE_PANEL);
    after.held.draw(resolved, LOW_ON_THE_PANEL);
    expect(after.held.committed(short, LOW_ON_THE_PANEL)).toBe(true);
    // And so where the change itself is the first drawing after it.
    const first = standing(LOW_ON_THE_PANEL);
    first.held.answered("q:1");
    first.pass(HIS_MS);
    first.held.draw(resolved, LOW_ON_THE_PANEL);
    expect(first.held.committed(short, LOW_ON_THE_PANEL)).toBe(true);
    // But a first drawing that comes as late and says that his answer is on its way is his: the page was slow, and no word of hera's came between.
    const late = standing(LOW_ON_THE_PANEL);
    late.held.answered("q:1");
    late.pass(HIS_MS);
    expect(late.held.draw([part("q:1", "sending"), part("chips")], LOW_ON_THE_PANEL, new Set(["q:1"])).parts.map((one) => one.sig)).toEqual(["sending", "chips"]);
    expect(late.held.committed(laid([["q:1", 40], ["chips", 50]], { leave: LEAVE_BOX }), LOW_ON_THE_PANEL)).toBe(false);
  });

  it("anAnswerThatHeraRefusedAtOnceIsAwaitedNoLongerThanTheSettleTimeAfterItsLineWent", () => {
    const LOW_ON_THE_PANEL: At = { x: 300, y: 540 };
    const { held, pass } = standing(LOW_ON_THE_PANEL);
    // The line of his answer on its way stood for 100 ms, and the options stand again: hera refused it.
    held.answered("q:1");
    held.draw([part("q:1", "sending"), part("chips")], LOW_ON_THE_PANEL, new Set(["q:1"]));
    held.committed(laid([["q:1", 40], ["chips", 50]], { leave: LEAVE_BOX }), LOW_ON_THE_PANEL);
    pass(100);
    expect(held.draw(one, LOW_ON_THE_PANEL, new Set()).parts.map((part) => part.sig)).toEqual(["q:1", "chips"]);
    expect(held.committed(oneLaid, LOW_ON_THE_PANEL)).toBe(false);
    // The settle time after that drawing, with no drawing between, a word of hera's on the question is no answer to him: held.
    pass(HIS_MS);
    held.draw([part("q:1", "resolved"), part("chips")], LOW_ON_THE_PANEL, new Set());
    expect(held.committed(laid([["q:1", 30], ["chips", 50]], { leave: LEAVE_BOX }), LOW_ON_THE_PANEL)).toBe(true);
  });

  it("onlyAPartHeAnsweredByIsAwaitedWhateverIsSaidToBeOnItsWay", () => {
    const LOW_ON_THE_PANEL: At = { x: 300, y: 540 };
    // The screen says the question's answer is on its way, as for one given on another screen of this device; he pressed nothing here: held.
    const elsewhere = standing(LOW_ON_THE_PANEL);
    elsewhere.held.draw(one, LOW_ON_THE_PANEL, new Set(["q:1"]));
    elsewhere.pass(1_000);
    elsewhere.held.draw([part("q:1", "resolved"), part("chips")], LOW_ON_THE_PANEL, new Set());
    expect(elsewhere.held.committed(laid([["q:1", 30], ["chips", 50]], { leave: LEAVE_BOX }), LOW_ON_THE_PANEL)).toBe(true);
    // He answered by the question, and hera changed the chips with the same word, on which the mouse rests: the question is drawn, the chips are held.
    const both = standing(ON_THE_CHIPS);
    both.held.answered("q:1");
    both.held.draw([part("q:1", "sending"), part("chips")], ON_THE_CHIPS, new Set(["q:1"]));
    both.held.committed(laid([["q:1", 40], ["chips", 50]], { leave: LEAVE_BOX }), ON_THE_CHIPS);
    both.pass(5_000);
    const wanted = [part("q:1", "resolved"), part("chips", "other words")];
    both.held.draw(wanted, ON_THE_CHIPS, new Set());
    expect(both.held.committed(laid([["q:1", 30], ["chips", 50]], { leave: LEAVE_BOX }), ON_THE_CHIPS)).toBe(true);
    const drawn = both.held.draw(wanted, ON_THE_CHIPS, new Set());
    expect([drawn.parts.map((part) => part.sig), [...drawn.inert]]).toEqual([["resolved", "chips"], ["chips"]]);
  });

  it("aClockSetBackForgetsHisAct", () => {
    const { held, pass } = standing(ON_THE_PANEL);
    held.acted("q:1");
    pass(-60_000);
    held.draw([part("q:1", "resolved"), part("chips")], ON_THE_PANEL);
    expect(held.committed(laid([["q:1", 40], ["chips", 50]], { leave: LEAVE_BOX }), ON_THE_PANEL)).toBe(true);
  });

  it("theLayoutThatAChangeIsMeasuredAgainstIsTheOneThatStandsDrawn", () => {
    // His own typing took the chips away meanwhile: the stack stands from 480, and a panel that comes covers 380 to 480.
    const { held } = standing(ON_THE_STRIP);
    held.acted("chips");
    held.draw([part("q:1")], ON_THE_STRIP);
    expect(held.committed(laid([["q:1", 120]], { leave: LEAVE_BOX }), ON_THE_STRIP)).toBe(false);
    held.draw([part("q:2"), part("q:1")], ON_THE_STRIP);
    expect(held.committed(laid([["q:2", 100], ["q:1", 120]], { leave: LEAVE_BOX }), ON_THE_STRIP)).toBe(true);
    // Against the layout before his typing the strip would have been 330 to 430, and a pointer at 460 outside it.
    expect([held.moved({ x: 300, y: 460 }), held.moved({ x: 300, y: 370 })]).toEqual([false, true]);
  });
});
