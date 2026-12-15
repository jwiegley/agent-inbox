// A choice of several (CC-179; J202): which question takes several of its options, how an answer of several is said and sent, the boxes he
// has checked, and what of the page may not answer such a question with one option. The client's own; the gateway's side is CC-179's.
import { describe, expect, it } from "vitest";
import { answerBar, offlineLine, takesBoxes } from "../../../src/core/item/answerBar";
import { answerSaid } from "../../../src/core/history/days";
import { Checks } from "../../../src/core/item/checks";
import { notDelivered } from "../../../src/core/item/notDelivered";
import { answerKey, answerLabel, chosenOf, labelOfKey, severalKey, severalLabel, takesSeveral } from "../../../src/core/item/several";
import * as L from "../../../src/core/lines";
import { answerBody } from "../../../src/core/net/endpoints";
import type { AnswerParts } from "../../../src/core/net/endpoints";
import { NO_MARKS } from "../../../src/core/stream/local";
import { markText, presentRow } from "../../../src/core/stream/row";
import { rowActions, rowKeyAnswer } from "../../../src/core/stream/rowActions";
import { decodeItem, hasUnknownValues, withheldForm } from "../../../src/core/wire/item";
import type { Answer, Item, ItemOption } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { boxHasFocus, fieldHasFocus, keyStep, pressesControl } from "../../../src/ui/keys";
import { fixture } from "../../support/node";

const NOW = Date.parse("2026-11-07T22:19:55.000Z");

function poll(overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture("c17-poll"))), ...overrides };
}

// The poll as a question of which several of its three options may be chosen.
function several(overrides: Partial<Item> = {}): Item {
  return poll({ select: "many", ...overrides });
}

function option(key: string, label: string | null, enabled = true): ItemOption {
  return { key, label, description: null, recommended: false, enabled, disabled_reason: enabled ? null : "Not offered" };
}

function answer(change: Partial<Answer> = {}): Answer {
  return { answer_id: "6f1e2d3c-4b5a-4987-8a6b-5c4d3e2f1a0b", by: "app", device_id: "device-1", via: null, path: "screen", choice: null, choices: ["1", "3"], condition: null, text: null,
    given_at: "2026-11-07T22:18:00.000Z", hold_id: null, due_at: null, receipt: { state: "held", code: null, text: "Held", at: "2026-11-07T22:19:00.000Z" }, decision: null, ...change };
}

describe("a question that takes several of its options", () => {
  it("isOneThatHeraSaysTakesManyAndThatHoldsOptions", () => {
    expect([takesSeveral(several()), takesSeveral(poll()), takesSeveral(poll({ select: "one" })), takesSeveral(poll({ select: null }))]).toEqual([true, false, false, false]);
    // With no option to choose among, a chat's and a notice's, and a withheld item's, whose options are not held: none.
    expect([takesSeveral(several({ options: [] })), takesSeveral(several({ options: null, withheld: true }))]).toEqual([false, false]);
    // The wire: `select` as it is sent, null where it is not, and a value this build does not know is no question it answers.
    const raw = JSON.parse(fixture("c17-poll")) as Record<string, unknown>;
    expect([decodeItem(parseJson(JSON.stringify(raw))).select, decodeItem(parseJson(JSON.stringify({ ...raw, select: "many" }))).select]).toEqual([null, "many"]);
    expect([hasUnknownValues(several()), hasUnknownValues(poll({ select: "one" })), hasUnknownValues(poll({ select: "ranked" }))]).toEqual([false, false, true]);
    expect(answerBar(poll({ select: "ranked" }), null, "standard", NO_MARKS)).toEqual({ type: "needsPane", reason: L.answerInThePane });
    // An answer's `choices`, as sent, and null where it is not.
    const answered = (sent: Record<string, unknown>): Answer | null => decodeItem(parseJson(JSON.stringify({ ...raw, answer: { ...answer(), ...sent } }))).answer;
    expect([answered({})?.choices, answered({ choices: null })?.choices, answered({ choices: undefined })?.choices]).toEqual([["1", "3"], null, null]);
    expect(() => answered({ choices: ["1", 3] })).toThrow();
  });

  it("isAnsweredByTheKeysOfItsCheckedOptionsInTheirOrderAndSaidByThemJoined", () => {
    const item = several(), labels = item.options!.map((one) => String(one.label));
    // What an answer names: each checked option once, in the options' order; none that is no option of the item, or that cannot be chosen.
    expect([chosenOf(item, ["3", "1", "3"]), chosenOf(item, []), chosenOf(item, ["9", "2"])]).toEqual([["1", "3"], [], ["2"]]);
    expect(chosenOf(several({ options: [option("1", "a"), option("2", "b", false), option("3", "c")] }), ["1", "2", "3"])).toEqual(["1", "3"]);
    expect([severalKey(["1", "3"]), severalKey(["2"])]).toEqual(["1, 3", "2"]);
    expect([severalLabel(item, ["1", "3"]), severalLabel(item, ["2"])]).toEqual([labels[0] + ", " + labels[2], labels[1]]);
    // An option with no label is said by its key among the rest; an item that holds none of them says no label, and the answer is said by its key.
    expect(severalLabel(several({ options: [option("1", "a"), option("2", null)] }), ["1", "2"])).toBe("a, 2");
    expect([severalLabel(several({ options: null, withheld: true }), ["1", "3"]), severalLabel(item, ["1", "9"]), severalLabel(item, [])]).toEqual([null, null, null]);
    // The answer an item holds, of several and of one, by its key and by its label.
    expect([answerKey(answer()), answerLabel(item, answer())]).toEqual(["1, 3", labels[0] + ", " + labels[2]]);
    expect([answerKey(answer({ choice: "2", choices: null })), answerLabel(item, answer({ choice: "2", choices: null }))]).toEqual(["2", labels[1]]);
    expect([answerKey(answer({ choices: null })), answerKey(answer({ choices: [] })), answerLabel(item, answer({ choices: null }))]).toEqual([null, null, null]);
    expect([labelOfKey(item, "2", null), labelOfKey(item, "1, 3", ["1", "3"])]).toEqual([labels[1], labels[0] + ", " + labels[2]]);
    // Of a Positron item whose text the page does not hold, an answer of several is said by its keys alone, as hera's own lines say it.
    const withheld = withheldForm(several({ positron: true }));
    expect([labelOfKey(withheld, "1, 3", ["1", "3"]), L.optionSaid("1, 3", labelOfKey(withheld, "1, 3", ["1", "3"])), answerLabel(withheld, answer())]).toEqual([null, "1, 3", null]);
    // A question that came back says what he had answered by those.
    const back = notDelivered(several({ answer: answer({ receipt: { state: "undelivered", code: "at_terminal", text: "Not delivered: answer at the terminal", at: null } }) }));
    expect(back?.yours).toBe(L.yourAnswer("1, 3", labels[0] + ", " + labels[2]));
  });

  it("sendsItsKeysAsChoicesWithNoChoiceAndEveryOtherAnswerAsItEverWas", () => {
    const parts: AnswerParts = { answer_id: "6f1e2d3c-4b5a-4987-8a6b-5c4d3e2f1a0b", choice: "1", condition: null, given_at: "2026-11-07T22:18:00.000Z", hold_ms: 3000, outbox: false, path: "screen" };
    const one = answerBody(parts, "d".repeat(64));
    expect(Object.keys(one).sort()).toEqual(["answer_id", "choice", "condition", "display_digest", "given_at", "hold_ms", "outbox", "path"]);
    expect(one.choice).toBe("1");
    const many = answerBody({ ...parts, choice: "1, 3", choices: ["1", "3"] }, "d".repeat(64));
    expect(Object.keys(many).sort()).toEqual(["answer_id", "choice", "choices", "condition", "display_digest", "given_at", "hold_ms", "outbox", "path"]);
    expect([many.choice, many.choices, JSON.parse(JSON.stringify(many)).choice]).toEqual([null, ["1", "3"], null]);
  });

  it("hasEveryOptionOnItsBarAsABoxAndNoSheetOfTheRest", () => {
    const bar = answerBar(several(), null, "standard", NO_MARKS);
    expect(bar.type === "options" && [bar.several, bar.buttons.map((one) => one.key), bar.moreSheet]).toEqual([true, ["1", "2", "3"], null]);
    expect([takesBoxes(bar), takesBoxes(answerBar(poll(), null, "standard", NO_MARKS)), takesBoxes(answerBar(several(), null, "standard", NO_MARKS, null, true))]).toEqual([true, false, true]);
    // Six options: every one is a box, in the producer's order, where a question of one option shows four and lists the rest in a sheet.
    const six = Array.from({ length: 6 }, (_, at) => option(String(at + 1), "Option " + String(at + 1)));
    const many = answerBar(several({ options: six }), null, "standard", NO_MARKS), single = answerBar(poll({ options: six }), null, "standard", NO_MARKS);
    expect(many.type === "options" && [many.buttons.length, many.moreSheet]).toEqual([6, null]);
    expect(single.type === "options" && [single.buttons.length, single.moreSheet?.length, single.several]).toEqual([4, 6, undefined]);
    // While hera is out of reach the bar says that it is answered when she is heard, as of a risky question: such an answer waits in no outbox.
    const barOf = (of: Item) => answerBar(of, null, "standard", NO_MARKS);
    expect([offlineLine(barOf(several()), several(), true), offlineLine(barOf(poll()), poll(), true), offlineLine(barOf(several()), several(), false)])
      .toEqual([L.riskyOutbox, L.offlineSends, null]);
    // A question of one option has no such mark on its bar.
    expect(Object.keys(answerBar(poll(), null, "standard", NO_MARKS))).not.toContain("several");
  });

  it("isAnsweredByNothingOfItsRowWhichSaysThatSeveralMayBeChosen", () => {
    const item = several({ options: decodeItem(parseJson(fixture("c17-poll"))).options!.map((one, at) => ({ ...one, recommended: at === 0 })) });
    const actions = rowActions(item, NO_MARKS, true, false), ofOne = rowActions(poll({ options: item.options }), NO_MARKS, true, false);
    // A question of one option, for what the row of several lacks: its buttons, its leading answers and the full swipe of the recommended one.
    expect([ofOne.options.map((one) => one.type), ofOne.leading.map((one) => one.type), ofOne.leadingFullSwipe]).toEqual([["answer", "answer", "answer"], ["answer", "answer", "answer"], true]);
    expect([actions.options, actions.leading, actions.leadingFullSwipe, actions.menu.filter((one) => one.type === "answer")]).toEqual([[], [{ type: "open" }], false, []]);
    // Its options are listed in words, every one.
    expect(actions.listed?.labels).toEqual(item.options!.map((one) => one.label));
    // No digit answers it from the list.
    for (const index of [0, 1, 2]) expect(rowKeyAnswer(item, NO_MARKS, false, { type: "choose", index }), String(index)).toBeNull();
    expect(rowKeyAnswer(poll(), NO_MARKS, false, { type: "choose", index: 0 })).not.toBeNull();
    // The row's mark.
    expect(presentRow(item, NO_MARKS, NOW, "UTC").marks).toEqual([{ kind: "several" }]);
    expect([markText({ kind: "several" }), L.severalMark]).toEqual(["choose several", "choose several"]);
    expect(presentRow(several({ stream: null }), NO_MARKS, NOW, "UTC").marks).toEqual([]);
    expect(presentRow(poll(), NO_MARKS, NOW, "UTC").marks).toEqual([]);
  });

  // The lead's word of 2026-12-09: hera names an answer of several by its keys, joined, wherever a line of hers says the key, since those
  // lines travel on Positron items; and the page puts the labels, joined, in that place exactly where it puts one option's label today,
  // and never for an item whose options it does not hold.
  it("isNamedByItsLabelsInTheKeysPlaceOfHerasLinesWhereOneOptionsLabelIsPutToday", () => {
    const item = several({ stream: null, state: "answered", answer: answer({ receipt: { state: "recorded", code: null, text: "Recorded", at: null } }) });
    const labels = item.options!.map((one) => String(one.label)), both = labels[0] + ", " + labels[2];
    expect(answerSaid(item, "Answered 1, 3 \u00B7 9 s")).toBe("Answered: " + L.optionSaid("1, 3", both) + " \u00B7 9 s");
    // Her line as sent: for an item whose options the page does not hold, for a form, and where the line names other keys.
    expect(answerSaid({ ...item, options: null, withheld: true }, "Answered 1, 3 \u00B7 9 s")).toBe("Answered 1, 3 \u00B7 9 s");
    expect(answerSaid({ ...item, form: { step: 2, steps: 3, review: false, questions: null } }, "Answered 1, 3 \u00B7 9 s")).toBe("Answered 1, 3 \u00B7 9 s");
    expect(answerSaid(item, "Answered 1, 2 \u00B7 9 s")).toBe("Answered 1, 2 \u00B7 9 s");
    // An answer of one option, as before.
    expect(answerSaid({ ...item, answer: answer({ choice: "2", choices: null }) }, "Answered 2 \u00B7 9 s")).toBe("Answered: " + L.optionSaid("2", labels[1]!) + " \u00B7 9 s");
    // Her receipt of an answer that she keeps and tries again, by the same rule.
    expect(L.retryingSaid("Answered 1, 3, not delivered yet: boxes are already checked at the terminal; trying again", "1, 3", both))
      .toBe("Answered " + L.optionSaid("1, 3", both) + ", not delivered yet: boxes are already checked at the terminal; trying again");
  });

  // The lead's word of 2026-12-09: a question of several that stays its terminal's says `many` too, with its mark and its options disabled,
  // and is drawn as any item for the terminal; hera's context says that several may be chosen.
  it("isDrawnAsAnyItemForItsTerminalWhereHeraMarksItSo", () => {
    const line = "Answer at the terminal";
    const marked = several({ marks: { ...several().marks, needs_pane: line }, options: several().options!.map((one) => ({ ...one, enabled: false, disabled_reason: line })) });
    expect(answerBar(marked, null, "standard", NO_MARKS)).toEqual({ type: "needsPane", reason: line });
    expect(takesBoxes(answerBar(marked, null, "standard", NO_MARKS))).toBe(false);
    expect(presentRow(marked, NO_MARKS, NOW, "UTC").marks).toEqual([{ kind: "needsPane" }]);
    const actions = rowActions(marked, NO_MARKS, true, false);
    expect([actions.options, actions.leading, actions.leadingFullSwipe]).toEqual([[], [{ type: "open" }], false]);
  });

  it("saysItsSubmitByTheCountOfItsCheckedBoxes", () => {
    expect([0, 1, 2, 12].map((count) => L.submitSeveral(count, false))).toEqual(["Submit", "Submit 1", "Submit 2", "Submit 12"]);
    expect([0, 2].map((count) => L.submitSeveral(count, true))).toEqual(["Next", "Next 2"]);
    expect([0, 1, 2].map((count) => L.submitSeveralName(count, false))).toEqual(["Submit: no option chosen", "Submit: 1 option chosen", "Submit: 2 options chosen"]);
    expect(L.submitSeveralName(3, true)).toBe("Next: 3 options chosen");
  });
});

describe("the boxes he has checked", () => {
  it("areKeptByTheQuestionAndGiveItsCheckedOptionsInTheirOrder", () => {
    const checks = new Checks(), item = several();
    expect([checks.checked(item), checks.cleared(item), checks.changes.get()]).toEqual([[], false, 0]);
    expect([checks.toggle(item, "3"), checks.toggle(item, "1"), checks.checked(item), checks.changes.get()]).toEqual([true, true, ["1", "3"], 2]);
    // A second press clears a box; a key that is no option of the question, or one that cannot be chosen, changes none.
    expect([checks.toggle(item, "3"), checks.checked(item)]).toEqual([true, ["1"]]);
    expect([checks.toggle(item, "9"), checks.checked(item), checks.changes.get()]).toEqual([false, ["1"], 3]);
    const off = several({ id: "qna:0000000000bb", options: [option("1", "a"), option("2", "b", false)] });
    expect([checks.toggle(off, "2"), checks.checked(off)]).toEqual([false, []]);
    // Another question's boxes are its own; and the same snapshot served again, its description or its marks other, keeps them.
    const other = several({ id: "qna:0000000000aa" });
    expect([checks.checked(other), checks.toggle(other, "2"), checks.checked(other), checks.checked(item)]).toEqual([[], true, ["2"], ["1"]]);
    expect(checks.checked({ ...item, rev: item.rev + 1, options: item.options!.map((one) => ({ ...one, description: "said otherwise" })) })).toEqual(["1"]);
    checks.forget(item.id);
    expect([checks.checked(item), checks.checked(other)]).toEqual([[], ["2"]]);
  });

  // The purge of Positron text (C1.6): the boxes are kept by the question's words and its options' labels, which of a Positron item are
  // Positron text, and a purge had never touched them, so that they stood checked again when he came back to the page.
  it("ofAPositronQuestionGoAtAPurgeWithItsWordsAndAPersonalQuestionsStay", () => {
    const checks = new Checks();
    const personal = several(), secret = several({ id: "qna:0000000000aa", positron: true });
    const turned = several({ id: "qna:0000000000bb" }), was = several({ id: "qna:0000000000cc", positron: true }), lost = several({ id: "qna:0000000000dd" });
    for (const one of [personal, secret, turned, was, lost]) checks.toggle(one, "2");
    const held = new Map<string, Item>([personal, secret, { ...turned, positron: true }, { ...was, positron: false }].map((one) => [one.id, one]));
    const before = checks.changes.get();
    checks.forgetPositron((id) => held.get(id) ?? null);
    // A Positron question's go; those of one the session holds as a Positron one now; those of one that was a Positron one when its box
    // was checked; and those of one the session holds no more. The personal question's stay. The screens that draw boxes are told once.
    expect([personal, secret, turned, was, lost].map((one) => checks.checked(one))).toEqual([["2"], [], [], [], []]);
    expect([secret, turned, was, lost].map((one) => checks.cleared(one))).toEqual([false, false, false, false]);
    expect(checks.changes.get()).toBe(before + 1);
    // With no Positron question's boxes kept, a purge changes nothing and tells no screen.
    checks.forgetPositron((id) => held.get(id) ?? null);
    expect([checks.checked(personal), checks.changes.get()]).toEqual([["2"], before + 1]);
    // Boxes that were cleared for a Positron question's other options are kept by its words too, and go likewise.
    const others = several({ id: secret.id, positron: true, options: [option("1", "Only the index"), option("2", "Both")] });
    checks.toggle(secret, "1");
    expect(checks.cleared(others)).toBe(true);
    checks.forgetPositron((id) => held.get(id) ?? null);
    expect([checks.cleared(others), checks.checked(others)]).toEqual([false, []]);
    // And so where the question whose boxes were cleared is held as a personal one by then: its box was checked on a Positron one.
    const since = { ...others, id: was.id, positron: false };
    checks.toggle(was, "1");
    expect(checks.cleared(since)).toBe(true);
    checks.forgetPositron((id) => held.get(id) ?? null);
    expect([checks.cleared(since), checks.checked(since), checks.checked(personal)]).toEqual([false, [], ["2"]]);
  });

  it("areClearedAndSaidSoWhereTheOptionsAreOthersAndClearedSilentlyForAnotherQuestionUnderTheId", () => {
    const checks = new Checks(), item = several();
    checks.toggle(item, "1");
    checks.toggle(item, "2");
    // hera serves the question with other options under the same words: his boxes are of options that are no more.
    const others = several({ options: [option("1", "Only the index"), option("2", "Both"), option("3", "Neither")] });
    expect([checks.checked(others), checks.cleared(others)]).toEqual([[], true]);
    // It is said until he checks a box again.
    expect([checks.cleared(others), checks.toggle(others, "3"), checks.cleared(others), checks.checked(others)]).toEqual([true, true, false, ["3"]]);
    // With no box checked, nothing was cleared, and nothing is said.
    const fresh = new Checks();
    expect([fresh.checked(others), fresh.cleared(others)]).toEqual([[], false]);
    // A form's next step is another question under the same id: the boxes of the step before are let go, and nothing is said of them.
    const step = (at: number, ask: string): Item => several({ ask, form: { step: at, steps: 3, review: false, questions: null } });
    const form = new Checks();
    form.toggle(step(1, "Which checks?"), "1");
    expect([form.checked(step(2, "Which hosts?")), form.cleared(step(2, "Which hosts?"))]).toEqual([[], false]);
    // An option that hera disables keeps its box and is not counted, and is counted again once she enables it.
    const kept = new Checks(), all = several({ options: [option("1", "a"), option("2", "b")] });
    kept.toggle(all, "1");
    kept.toggle(all, "2");
    expect(kept.checked(several({ options: [option("1", "a"), option("2", "b", false)] }))).toEqual(["1"]);
    expect([kept.checked(all), kept.cleared(all)]).toEqual([["1", "2"], false]);
  });
});

describe("a box that has the focus", () => {
  const among = (selector: string): unknown => (selector === ".item-checks" ? {} : null);
  const box = { tagName: "INPUT", type: "checkbox", closest: among };
  const elsewhere = { tagName: "INPUT", type: "checkbox", closest: (): unknown => null };
  const space = { key: " ", meta: false, ctrl: false, alt: false, shift: false, repeat: false, composing: false };

  it("leavesEveryKeyButSpaceToItsScreen", () => {
    expect([boxHasFocus(box), boxHasFocus(elsewhere), boxHasFocus({ tagName: "INPUT", type: "text", closest: among }), boxHasFocus({ tagName: "BUTTON", closest: among }), boxHasFocus(null)])
      .toEqual([true, false, false, false, false]);
    // No field of text: a digit is the screen's, and checks its option's box. A checkbox of another screen, and every other input, is a field as before.
    expect([fieldHasFocus(box), fieldHasFocus(elsewhere), fieldHasFocus({ tagName: "INPUT" }), fieldHasFocus({ tagName: "TEXTAREA" })]).toEqual([false, true, true, true]);
    // Space is the box's own, which checks it; Return is not, and nor is a digit.
    expect([pressesControl(box, space), pressesControl(box, { ...space, key: "Enter" }), pressesControl(box, { ...space, key: "2" }), pressesControl(elsewhere, space)]).toEqual([true, false, false, false]);
  });

  // The send key, Return with Cmd or with Ctrl, made while a box has the focus is read as one made in a field: the item's screen is
  // handed `send`, which is the Submit of its boxes. Nowhere else on an item's screen is it a key of the screen's.
  it("handsItsScreenTheSendKeyAsAFieldDoes", () => {
    const front = { screen: "item" as const, sheetOpen: false, armed: false };
    const enter = { ...space, key: "Enter" };
    expect(keyStep(box, { ...enter, meta: true }, front)).toEqual({ type: "hand", action: { type: "send" } });
    expect(keyStep(box, { ...enter, ctrl: true }, front)).toEqual({ type: "hand", action: { type: "send" } });
    // Not with both, with Shift or with Alt, nor on its repeat; and plain Return on a box is no key of the screen's.
    for (const held of [{ meta: true, ctrl: true }, { meta: true, shift: true }, { ctrl: true, alt: true }, { meta: true, repeat: true }, {}])
      expect(keyStep(box, { ...enter, ...held }, front), JSON.stringify(held)).toEqual({ type: "leave" });
    // With the focus on nothing, on a button or on a checkbox of another screen, the send key is not the item's screen's.
    for (const active of [null, { tagName: "BODY" }, { tagName: "BUTTON" }]) expect(keyStep(active, { ...enter, meta: true }, front), JSON.stringify(active)).toEqual({ type: "leave" });
    expect(keyStep(elsewhere, { ...enter, meta: true }, { ...front, screen: "settings" })).toEqual({ type: "hand", action: { type: "send" } });
    // A digit on a focused box is the screen's, which checks that option's box; Space is the box's own.
    expect(keyStep(box, { ...space, key: "2" }, front)).toEqual({ type: "hand", action: { type: "choose", index: 1 } });
    expect(keyStep(box, space, front)).toEqual({ type: "leave" });
  });
});
