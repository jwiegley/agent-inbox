// What a row offers without being opened (S5.6): its swipes, its menu, and
// the key a digit, Y or N answers on the selected row (section 8). An item
// is the wire sample of that id, as the samples stream-basic and
// dialog-basic list them.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7", the star "\u2605", the dash of the second option "\u2014".
import { describe, expect, it } from "vitest";
import { deviceCanAct, paneSession } from "../../../src/core/item/canAct";
import { readsBridgeFirst } from "../../../src/core/item/wholeForm";
import { DEFAULT_SETTINGS } from "../../../src/core/store/settings";
import type { Settings } from "../../../src/core/store/settings";
import type { TimingRecord } from "../../../src/core/store/timing";
import { fullSwipeEnabled } from "../../../src/core/stream/fullSwipe";
import { NO_MARKS } from "../../../src/core/stream/local";
import type { LocalState } from "../../../src/core/stream/local";
import { offeredWrites, ROW_OPTIONS_MOST, rowActionName, rowActions, rowButtons, rowKeyAnswer, startsWrite, typesAnswer } from "../../../src/core/stream/rowActions";
import type { RowAction, RowActions, RowKey } from "../../../src/core/stream/rowActions";
import { KNOWN } from "../../../src/core/wire/enums";
import { decodeItem, hasUnknownValues, withheldForm } from "../../../src/core/wire/item";
import type { Escape, Item, ItemOption } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { webSample } from "../../support/node";
import { item } from "../../support/pages";
import { bridgeItem, bridgeQuestion, direct, GOAL_DRAFT, WARDEN } from "../../support/bridge";

// The routine poll with three enabled options, the first recommended, which most cases change one thing of.
function poll(overrides: Partial<Item> = {}): Item {
  return item("c17-poll", overrides);
}

const POLL_ID = "qna:2b3b5c56de32";
const NOTICE = "notice-stall", NOTICE_ID = "page:0123456789abcdef0123456789abcdef";
const CHAT = "chat-discussion", CHAT_ID = "chat:48d63b54-1793914207";
const YESNO = "prose-yesno";
const STEWARD = "steward-ready";
const POSITRON = "c17-positron";

// The sample at another level of risk, with its marks changed, without a session that asks it, or with its Chat replaced.
function atRisk(name: string, level: string, overrides: Partial<Item> = {}): Item {
  return item(name, { risk: { ...item(name).risk, level }, ...overrides });
}
function marked(name: string, change: Partial<Item["marks"]>, overrides: Partial<Item> = {}): Item {
  return item(name, { marks: { ...item(name).marks, ...change }, ...overrides });
}
function unasked(name: string, overrides: Partial<Item> = {}): Item {
  return item(name, { asker: { ...item(name).asker, session_id: null }, ...overrides });
}
function withChat(name: string, chat: Escape | null): Item {
  return item(name, { escapes: { ...item(name).escapes, chat } });
}

function option(key: string, label: string | null, extra: { recommended?: boolean; enabled?: boolean } = {}): ItemOption {
  return { key, label, description: null, recommended: extra.recommended ?? false, enabled: extra.enabled ?? true, disabled_reason: null };
}

// The options numbered 1 to `count`, `Option 1` and on, the one at `recommended` starred.
function numbered(count: number, recommended = 0): ItemOption[] {
  return Array.from({ length: count }, (_, n) => option(String(n + 1), "Option " + String(n + 1), { recommended: n + 1 === recommended }));
}

function answer(key: string, title: string, label: string, recommended = false): RowAction {
  return { type: "answer", key, title, label, recommended };
}

function actions(of: Item, local: LocalState = NO_MARKS, fullSwipe = true): RowActions {
  return rowActions(of, local, fullSwipe, false);
}

function queued(...ids: string[]): LocalState {
  return { ...NO_MARKS, queued: new Set(ids) };
}
function sending(...ids: string[]): LocalState {
  return { ...NO_MARKS, sending: new Set(ids) };
}

const OPEN: RowAction = { type: "open" };
const READ: RowAction = { type: "read" };
const MORE: RowAction = { type: "more" };
const DONE_FOR_NOW: RowAction = { type: "doneForNow" };
const CHAT_ACTION: RowAction = { type: "chat" };
const OPEN_PANE: RowAction = { type: "openPane" };
const NOT_A_QUESTION: RowAction = { type: "notAQuestion" };
const COPY_ID: RowAction = { type: "copyId" };

// The poll's three answers, the full swipe offered: the recommended first option titled with its label and the star.
const POLL_ANSWERS: RowAction[] = [
  answer("1", "1 \u00B7 File (2) only \u2605", "File (2) only", true), answer("2", "2", "Both files \u2014 one migration"),
  answer("3", "3", "Neither: leave caf\u00E9 as is"),
];

// A routine yes/no the device can act on, which no sample is: the poll, with its kind and its options replaced.
function yesno(options: ItemOption[] = [option("1", "Yes"), option("2", "No")]): Item {
  return poll({ kind: "yesno", options });
}

describe("RowTests.swift", () => {
  it("swipes", () => {
    const a = rowActions(item("c17-poll"), NO_MARKS, true, false);
    expect(a.leading).toEqual([
      { type: "answer", key: "1", title: "1 \u00B7 File (2) only \u2605", label: "File (2) only", recommended: true },
      { type: "answer", key: "2", title: "2", label: "Both files \u2014 one migration", recommended: false },
      { type: "answer", key: "3", title: "3", label: "Neither: leave caf\u00E9 as is", recommended: false }]);
    expect([a.leadingFullSwipe, a.trailing, a.trailingFullSwipe]).toEqual([true, [{ type: "read" }], false]);
    expect(a.menu.map((m) => m.type)).toEqual(["answer", "answer", "answer", "read", "openPane", "notAQuestion", "copyId"]);
    const off = rowActions(item("c17-poll"), NO_MARKS, false, false);
    expect([off.leadingFullSwipe, off.leading[0]]).toEqual([false, { type: "answer", key: "1", title: "1", label: "File (2) only", recommended: true }]);
    const notice = rowActions(item("notice-stall"), NO_MARKS, true, false);
    expect([notice.leading, notice.trailing, notice.trailingFullSwipe]).toEqual([[{ type: "open" }], [{ type: "read" }], true]);

    // The Swift's own lines beyond these.
    expect(a.leading.slice(0, 2).map(rowActionName)).toEqual(["Answer 1: File (2) only, recommended", "Answer 2: Both files \u2014 one migration"]);
    for (const name of [YESNO, "d3-permission", "c17-steward", POSITRON]) {
      const risky = actions(item(name));
      expect([risky.leading, risky.leadingFullSwipe], name).toEqual([[OPEN], false]);
    }
    const chat = actions(item(CHAT));
    expect([chat.trailing[0], chat.trailingFullSwipe]).toEqual([DONE_FOR_NOW, false]);
    for (const withheld of [withheldForm(item(NOTICE)), withheldForm(item(CHAT))]) {
      const none = actions(withheld);
      expect([none.leadingFullSwipe, none.trailingFullSwipe], withheld.id).toEqual([false, false]);
    }
    const many = actions(poll({ options: numbered(6, 5) }));
    expect(many.leading).toEqual([answer("5", "5 \u00B7 Option 5 \u2605", "Option 5", true), answer("1", "1", "Option 1"), answer("2", "2", "Option 2"), MORE]);
    expect(a.menu.slice(-3)).toEqual([OPEN_PANE, NOT_A_QUESTION, COPY_ID]);
  });
});

describe("RowContractTests.swift", () => {
  // The half of the Swift test on the row's menu, which offers Open pane only
  // for the session that asks the item; its half on the session itself is in
  // row.test.ts, under the same name.
  it("anItemHasAPaneOnlyThroughTheSessionThatAsksIt", () => {
    expect(actions(item(CHAT)).menu).toContainEqual(OPEN_PANE);
    const noAsker = unasked(CHAT);
    expect([noAsker.chat?.session_id, paneSession(noAsker)]).toEqual(["48d63b54-1793914207", null]);
    expect(actions(noAsker).menu).not.toContainEqual(OPEN_PANE);
  });

  it("everyActionHasItsVoiceOverName", () => {
    expect(rowActionName(answer("1", "1 \u00B7 File \u2605", "File (2) only", true))).toBe("Answer 1: File (2) only, recommended");
    expect(rowActionName(answer("B", "B", "wait"))).toBe("Answer B: wait");
    const names: [RowAction, string][] = [
      [MORE, "More options"], [OPEN, "Open"], [READ, "Mark read"], [DONE_FOR_NOW, "Done for now"], [CHAT_ACTION, "Chat"],
      [OPEN_PANE, "Open terminal view"], [NOT_A_QUESTION, "Not a question"], [COPY_ID, "Copy id"],
    ];
    for (const [action, name] of names) expect(rowActionName(action), name).toBe(name);
  });

  // Leading swipe

  it("withoutTheFullSwipeTheAnswersFollowTheProducersOrderTitledByKey", () => {
    const a = actions(poll(), NO_MARKS, false);
    expect(a.leading).toEqual([
      answer("1", "1", "File (2) only", true), answer("2", "2", "Both files \u2014 one migration"),
      answer("3", "3", "Neither: leave caf\u00E9 as is"),
    ]);
    expect(a.leadingFullSwipe).toBe(false);
  });

  it("theFullSwipeMovesTheRecommendedOptionFirstAndTitlesItWithItsLabel", () => {
    const third = poll({ options: [option("1", "One"), option("2", "Two"), option("3", "Three", { recommended: true })] });
    expect(actions(third).leading).toEqual([answer("3", "3 \u00B7 Three \u2605", "Three", true), answer("1", "1", "One"), answer("2", "2", "Two")]);
    expect(actions(third).leadingFullSwipe).toBe(true);
    expect(actions(third, NO_MARKS, false).leading, "the setting off: the producer's order, no star in a title").toEqual([
      answer("1", "1", "One"), answer("2", "2", "Two"), answer("3", "3", "Three", true),
    ]);
    const first = poll({ options: [option("1", "One", { recommended: true }), option("2", "Two"), option("3", "Three")] });
    expect(actions(first).leading).toEqual([answer("1", "1 \u00B7 One \u2605", "One", true), answer("2", "2", "Two"), answer("3", "3", "Three")]);
    const plain = poll({ options: [option("1", "One"), option("2", "Two")] });
    expect([actions(plain).leading, actions(plain).leadingFullSwipe]).toEqual([[answer("1", "1", "One"), answer("2", "2", "Two")], false]);
  });

  it("aYesNoIsAnsweredLikeAPoll", () => {
    expect(hasUnknownValues(yesno())).toBe(false);
    expect([actions(yesno()).leading, actions(yesno()).leadingFullSwipe]).toEqual([[answer("1", "1", "Yes"), answer("2", "2", "No")], false]);
    const steward = actions(item(STEWARD));
    expect(steward.leading).toEqual([answer("A", "A \u00B7 seed backlog \u2605", "seed backlog", true), answer("B", "B", "wait")]);
    expect(steward.leadingFullSwipe).toBe(true);
  });

  it("moreOpensTheItemOnlyWhenEnabledOptionsRunPastThree", () => {
    const four = poll({ options: numbered(4) });
    expect(actions(four).leading).toEqual([answer("1", "1", "Option 1"), answer("2", "2", "Option 2"), answer("3", "3", "Option 3"), MORE]);
    const fourthRecommended = poll({ options: numbered(4, 4) });
    expect(actions(fourthRecommended).leading).toEqual([
      answer("4", "4 \u00B7 Option 4 \u2605", "Option 4", true), answer("1", "1", "Option 1"), answer("2", "2", "Option 2"), MORE,
    ]);
    expect(actions(fourthRecommended, NO_MARKS, false).leading).toEqual([
      answer("1", "1", "Option 1"), answer("2", "2", "Option 2"), answer("3", "3", "Option 3"), MORE,
    ]);
    expect(actions(poll({ options: numbered(3) })).leading).not.toContainEqual(MORE);
  });

  // J82: a question is answered by a tap from the list. Its row shows its
  // options as buttons, each under the option's own words, and Yes and No
  // for a yes/no: the options that are enabled, in the producer's order,
  // which is the order the digits answer in, whatever the full swipe puts
  // first on its edge; the first four of them, and after those More options,
  // which opens the item, where every option is. The swipe's edge keeps its
  // own three and More: four are shown here because a row's buttons wrap
  // under its lines, where an edge has one line's room.
  it("aQuestionsRowShowsItsOptionsAsButtonsInTheProducersOrderUpToFour", () => {
    const shown = (key: string, label: string, recommended = false): RowAction => answer(key, label, label, recommended);
    const upTo = (count: number): RowAction[] => Array.from({ length: count }, (_, n) => shown(String(n + 1), "Option " + String(n + 1)));
    expect(ROW_OPTIONS_MOST).toBe(4);
    expect(actions(poll()).options).toEqual([shown("1", "File (2) only", true), shown("2", "Both files \u2014 one migration"), shown("3", "Neither: leave caf\u00E9 as is")]);
    for (const count of [1, 2, 3, 4]) expect(actions(poll({ options: numbered(count) })).options, String(count)).toEqual(upTo(count));
    for (const count of [5, 6, 9]) expect(actions(poll({ options: numbered(count) })).options, String(count)).toEqual([...upTo(4), MORE]);
    // The one option of a form's review submits what its steps chose (C8.18): its button says so, and the row draws it as the item's own
    // screen does. A review of several options, and a question's step, say no such thing; nor does the swipe's edge.
    const submit = option("1", "Submit answers");
    const review = actions(poll({ form: { step: 3, steps: 3, review: true, questions: null }, options: [submit] }));
    expect(review.options).toEqual([{ ...shown("1", "Submit answers"), submit: true }]);
    expect(review.leading.map((action) => "submit" in action)).toEqual([false]);
    expect(actions(poll({ form: { step: 3, steps: 3, review: true, questions: null }, options: [submit, option("2", "Cancel")] })).options).toEqual([shown("1", "Submit answers"), shown("2", "Cancel")]);
    expect(actions(poll({ form: { step: 1, steps: 3, review: false, questions: null }, options: [submit] })).options).toEqual([shown("1", "Submit answers")]);
    // Four options are four buttons, where the swipe's edge has three and More.
    expect(actions(poll({ options: numbered(4) })).leading.at(-1)).toEqual(MORE);
    // The producer's order, whatever is recommended and whether the full swipe is on: the recommended option keeps its place, and one past the fourth is in the item.
    for (const fullSwipe of [true, false]) {
      expect(actions(poll({ options: numbered(7, 4) }), NO_MARKS, fullSwipe).options, String(fullSwipe))
        .toEqual([shown("1", "Option 1"), shown("2", "Option 2"), shown("3", "Option 3"), shown("4", "Option 4", true), MORE]);
      expect(actions(poll({ options: numbered(7, 6) }), NO_MARKS, fullSwipe).options, String(fullSwipe)).toEqual([...upTo(4), MORE]);
    }
    // A yes/no's two, under the gateway's own words.
    expect(actions(yesno()).options).toEqual([shown("1", "Yes"), shown("2", "No")]);
    expect(actions(yesno([option("y", "Yes, allow once"), option("n", "No, and tell it what to do")])).options).toEqual([shown("y", "Yes, allow once"), shown("n", "No, and tell it what to do")]);
    // An option with no label reads as its key; a disabled one is no button and does not count toward the four.
    expect(actions(poll({ options: [option("A", null), option("B", "Beta")] })).options).toEqual([shown("A", "A"), shown("B", "Beta")]);
    const some = [option("1", "One"), option("2", "Two", { enabled: false }), option("3", "Three"), option("4", "Four"), option("5", "Five")];
    expect(actions(poll({ options: some })).options).toEqual([shown("1", "One"), shown("3", "Three"), shown("4", "Four"), shown("5", "Five")]);
    expect(actions(poll({ options: [...some, option("6", "Six")] })).options).toEqual([shown("1", "One"), shown("3", "Three"), shown("4", "Four"), shown("5", "Five"), MORE]);
  });

  // J82, and John's word of 2026-12-03 (a push approval's row listed its two options in plain words and gave no
  // button for either; J123: a row never shows what he cannot act on): a button answers where a swipe would, under
  // the very guards (mayAct, and an answerable question), and on a risky or protected item too, where a swipe and a
  // key still answer nothing. Its button is the deliberate tap that the item's own screen takes, and says `danger`,
  // by which it is drawn in the danger's outline. A row that no button may answer shows no option, and says why as
  // it always did: by its `needs the pane` mark, its `Positron item` title, its `queued` mark, its dimming, or the
  // unreachable host's group it stands in.
  it("theOptionButtonsAreWithheldByEveryGuardOfASwipesAnswerButItsRisk", () => {
    const loadedPositron = atRisk(POSITRON, "routine", { withheld: false, ask: "Push?", options: [option("1", "Push"), option("2", "Hold")] });
    expect(actions(loadedPositron).options).toEqual([answer("1", "Push", "Push"), answer("2", "Hold", "Hold")]);
    // The risky and the protected: each enabled option is a button that says `danger`, in the producer's order, the recommended one as it is
    // marked; the swipe's edge has Open alone, with the full swipe on and off; and the row's buttons are those.
    const danger = (key: string, label: string, recommended = false): RowAction => ({ type: "answer", key, title: label, label, recommended, danger: true });
    const ofItsOptions = (of: Item): RowAction[] => of.options!.filter((one) => one.enabled).map((one) => danger(one.key, one.label ?? one.key, one.recommended));
    const guarded: [string, Item, RowAction[]][] = [
      ["risky", item(YESNO), [danger("1", "Yes"), danger("2", "No")]],
      ["protected", atRisk("c17-poll", "protected"), ofItsOptions(poll())],
      ["a protected Positron item, its text fetched", item(POSITRON, { withheld: false, ask: "Push?", options: [option("1", "Push")] }), [danger("1", "Push")]],
    ];
    expect(ofItsOptions(poll()).map((action) => (action.type === "answer" ? action.title : action.type))).toEqual(["File (2) only", "Both files \u2014 one migration", "Neither: leave caf\u00E9 as is"]);
    for (const [name, one, buttons] of guarded) {
      expect(one.risk.level, name).not.toBe("routine");
      for (const fullSwipe of [true, false]) {
        const a = rowActions(one, NO_MARKS, fullSwipe, false);
        expect([a.options, a.leading, a.leadingFullSwipe, a.listed], name).toEqual([buttons, [OPEN], false, null]);
        expect(rowButtons(a).options, name).toEqual(buttons);
      }
      // No key answers it from the list, a digit or Return.
      expect(rowKeyAnswer(one, NO_MARKS, false, { type: "choose", index: 0 }), name).toBeNull();
      // Under the guards of the device its buttons go as a routine item's do: its answer on its way, and its host out of reach.
      for (const a of [rowActions(one, sending(one.id), true, false), rowActions(one, queued(one.id), true, false), rowActions(one, NO_MARKS, true, true)]) expect(a.options, name).toEqual([]);
    }
    const withheld: [string, Item, LocalState, boolean][] = [
      ["a level of risk this build does not know", atRisk("c17-poll", "critical"), NO_MARKS, false],
      ["answer at the terminal", marked("c17-poll", { needs_pane: "Needs the pane for now" }), NO_MARKS, false],
      ["a value this build does not know", poll({ source: "voice" }), NO_MARKS, false],
      ["a Positron item whose text is not fetched", atRisk(POSITRON, "routine"), NO_MARKS, false],
      ["the withheld form", withheldForm(poll()), NO_MARKS, false],
      ["on an unreachable host", poll(), NO_MARKS, true],
      ["its answer sending", poll(), sending(POLL_ID), false],
      ["its answer queued", poll(), queued(POLL_ID), false],
      ["being read again", marked("c17-poll", { rereading: true }), NO_MARKS, false],
      ["every option disabled", poll({ options: poll().options!.map((one) => option(one.key, one.label ?? "", { enabled: false })) }), NO_MARKS, false],
      ["a steward that has not read S2 and S3", item("c17-steward"), NO_MARKS, false],
      ["no options", poll({ options: [] }), NO_MARKS, false],
      ["answered", poll({ state: "answered", stream: null }), NO_MARKS, false],
      ["a notice", item(NOTICE), NO_MARKS, false],
      ["a chat", item(CHAT), NO_MARKS, false],
    ];
    for (const [name, one, local, unreachable] of withheld) {
      for (const fullSwipe of [true, false]) {
        const a = rowActions(one, local, fullSwipe, unreachable);
        expect([a.options, a.leading], name).toEqual([[], [OPEN]]);
        expect(rowButtons(a).options, name).toEqual([]);
      }
    }
    // On every other row a button is there exactly where the swipe's edge has an answer, and a key answers (rowKeyAnswer).
    for (const one of [poll(), yesno(), loadedPositron, item(STEWARD), ...withheld.map(([, of]) => of)]) {
      const a = actions(one);
      expect([a.options.some((action) => action.type === "answer"), rowKeyAnswer(one, NO_MARKS, false, { type: "choose", index: 0 }) !== null], one.id)
        .toEqual([a.leading.some((action) => action.type === "answer"), a.leading.some((action) => action.type === "answer")]);
    }
  });

  // The row's own buttons, by where they stand (J82; the ruling Q27 before
  // it). The options stand under the row's lines, shown always. The buttons
  // at the row's end, over the end of its first line, are no answers any
  // more, on any row: Open where the row answers nothing, then the other
  // edge's Mark read and Chat; the row's menu's button is the last of them,
  // on every row. So they never run back over the start of the first line,
  // where a press opens the row, and no answer is offered twice to Tab. A
  // chat's Done for now is no button of its row.
  // A question of Pi's question bridge that one tap answers (CC-222; John's J245 of 2026-12-20, of pi-warden's question,
  // Allow once and Deny: "It should only need a click of "Allow once", on a button within the inbox list or the
  // right-side entry."): hera gives it its options, and its row draws them as any question's, a protected one's in the
  // danger's outline, each a deliberate tap that answers by the screen's path (rowWrites.ts); a swipe and a key still
  // answer only what is routine. Since CC-226 (J252) that is a question of one choice whatever else it allows. A bridge
  // question of any other shape has no options, and its row opens it.
  it("aBridgeQuestionThatOneTapAnswersHasItsOptionsAsTheRowsButtons", () => {
    const danger = (key: string, label: string): RowAction => ({ type: "answer", key, title: label, label, recommended: false, danger: true });
    // The copy a row holds, as every event and list read serves it: without the bridge's block, which the digest covers, so that
    // the device cannot bind a tap to it by itself; the row has its buttons all the same, and a press reads the item whole first.
    const rowCopy = (of: Item): Item => {
      const copy: Item = { ...of, context: null };
      delete copy.direct;
      return copy;
    };
    const warden = rowCopy(bridgeItem(WARDEN, "protected"));
    expect([deviceCanAct(warden), readsBridgeFirst(warden), deviceCanAct(bridgeItem(WARDEN, "protected"))]).toEqual([false, true, true]);
    for (const fullSwipe of [true, false]) {
      const a = rowActions(warden, NO_MARKS, fullSwipe, false);
      expect([rowButtons(a).options, a.leading, a.leadingFullSwipe, a.listed]).toEqual([[danger("1", "Allow once"), danger("2", "Deny")], [OPEN], false, null]);
      expect(offeredWrites(a)).toEqual(expect.arrayContaining(["answer:1", "answer:2"]));
    }
    expect(rowKeyAnswer(warden, NO_MARKS, false, { type: "choose", index: 0 })).toBeNull();
    // A routine one: its buttons, and its swipe and its keys as any routine question's.
    const routine = rowCopy(bridgeItem(direct("ask_user", [bridgeQuestion("Pick a sample", ["Alpha", "Beta"])])));
    const a = actions(routine);
    expect(rowButtons(a).options).toEqual([answer("1", "Alpha", "Alpha"), answer("2", "Beta", "Beta")]);
    expect([a.leading.map((action) => action.type), rowKeyAnswer(routine, NO_MARKS, false, { type: "choose", index: 1 })]).toEqual([["answer", "answer"], "2"]);
    // Under the guards of the device its buttons go as any question's: its answer on its way, and its host out of reach.
    for (const guarded of [rowActions(warden, sending(warden.id), true, false), rowActions(warden, queued(warden.id), true, false), rowActions(warden, NO_MARKS, true, true)])
      expect(guarded.options).toEqual([]);
    // Since CC-226 (John's J252) a question of one choice that takes typed words too has its options from hera, and its row its buttons, its
    // swipe and its keys as any routine question's: its words are its screen's, behind one control of its own.
    const worded = rowCopy(bridgeItem(direct("ask_user", [bridgeQuestion("Pick a sample", ["Alpha", "Beta"], { allowFreeform: true })])));
    expect([readsBridgeFirst(worded), rowButtons(actions(worded)).options, actions(worded).leading.map((action) => action.type),
      rowKeyAnswer(worded, NO_MARKS, false, { type: "choose", index: 1 })]).toEqual([true, [answer("1", "Alpha", "Alpha"), answer("2", "Beta", "Beta")], ["answer", "answer"], "2"]);
    // pi-goal-x's goal draft, risky, whose Completion auditor hera answers herself (J254): the options of Review goal draft are its buttons,
    // each in the danger's outline, and only a deliberate tap answers it.
    const draft = rowCopy(bridgeItem(GOAL_DRAFT, "risky"));
    expect([readsBridgeFirst(draft), rowButtons(actions(draft)).options, actions(draft).leading, rowKeyAnswer(draft, NO_MARKS, false, { type: "choose", index: 0 })])
      .toEqual([true, [danger("1", "Confirm"), danger("2", "Continue chatting"), danger("3", "Discard draft")], [OPEN], null]);
    // A bridge question of any other shape: no options from hera, no button, and the row opens it.
    const editor = rowCopy(bridgeItem(direct("ask_user", [bridgeQuestion("Pick a sample", ["Alpha", "Beta"], { allowMultiple: true, allowFreeform: true })])));
    expect([editor.options, readsBridgeFirst(editor), rowButtons(actions(editor)).options, actions(editor).leading]).toEqual([[], false, [], [OPEN]]);
    // And every other guard of a device that may act stands for such a copy: a mark that sends it to the pane, a value this build does not
    // know, a withheld copy, and the copy of an item that is no bridge question's.
    const guarded: [string, Item][] = [
      ["needs the pane", { ...warden, marks: { ...warden.marks, needs_pane: "Needs the pane for now" } }],
      ["a level this build does not know", { ...warden, risk: { ...warden.risk, level: "critical" } }],
      ["withheld", withheldForm(warden)],
      ["no broker's", { ...warden, native: { ...warden.native, tool_use_id: "toolu_1" } }],
    ];
    for (const [name, one] of guarded) {
      expect(readsBridgeFirst(one), name).toBe(false);
      if (name !== "no broker's") expect(rowButtons(actions(one)).options, name).toEqual([]);
    }
  });

  it("theRowsOwnButtonsAreItsOptionsAndAtItsEndNoAnswer", () => {
    const three = rowButtons(actions(poll({ options: numbered(3) })));
    expect(three).toEqual({ options: actions(poll({ options: numbered(3) })).options, actions: [READ] });
    for (const count of [4, 6, 7]) expect(rowButtons(actions(poll({ options: numbered(count) }))).actions, String(count)).toEqual([READ]);
    expect(rowButtons(actions(poll({ options: numbered(7) }))).options.at(-1)).toEqual(MORE);
    const chatty = (count: number): Item => ({ ...withChat("c17-poll", { enabled: true, via: "conductor", reason: null }), options: numbered(count) });
    expect([rowButtons(actions(chatty(3))).actions, rowButtons(actions(chatty(7))).actions]).toEqual([[READ, CHAT_ACTION], [READ, CHAT_ACTION]]);
    // A row whose leading edge offers Open alone has no Open at its end since J253, where the row's own control opens it: its leave action, and
    // Chat where it offers one; with the menu's button, four at the most.
    expect(rowButtons(actions(item("d3-permission")))).toEqual({ options: [], actions: [READ] });
    expect(rowButtons(actions(item(CHAT)))).toEqual({ options: [], actions: [DONE_FOR_NOW, CHAT_ACTION] });
    for (const of of [poll(), poll({ options: numbered(7) }), chatty(3), chatty(7), item("d3-permission"), item(STEWARD), item(NOTICE), item(CHAT)]) {
      const own = rowButtons(actions(of));
      expect(own.actions.length + 1, of.id).toBeLessThanOrEqual(4);
      expect(own.actions.some((action) => action.type === "answer" || action.type === "more" || action.type === "open"), of.id).toBe(false);
      expect(own.actions[0], of.id).toEqual(of.kind === "chat" ? DONE_FOR_NOW : READ);
      expect(own.options.filter((action) => action.type === "answer").length, of.id).toBeLessThanOrEqual(ROW_OPTIONS_MOST);
    }
  });

  // A session's own question that takes only a typed answer, as hera shapes one (J189; `shape_native` of the
  // gateway with no option): no option, the mark that it is answered at its terminal, and neither a Reply nor a
  // Chat, each for hera's one line. It is a row of the Inbox since 2026-12-08, and its row offers nothing he cannot
  // use (J123): at its end Mark read, and Open too until J253, no option's button and none listed, since it has none;
  // in its menu Open and Mark read, the terminal's view, Not a question and Copy id, and no answer, no Chat and no
  // More options; no swipe and no key answers it; and the writes it offers are the two that hera takes of any
  // question, Mark read and Not a question.
  it("aTypedAnswerQuestionsRowOffersOpenAndMarkReadAndNothingItCannotDo", () => {
    const TYPED = "A typed answer: answer at the terminal", offEscape = { enabled: false, via: null, reason: TYPED };
    const base = marked("c17-poll", { needs_pane: TYPED }, { options: [] });
    const typed: Item = { ...base, escapes: { ...base.escapes, reply: offEscape, chat: offEscape } };
    const a = actions(typed);
    expect(rowButtons(a)).toEqual({ options: [], actions: [{ type: "read" }] });
    expect([a.leading, a.leadingFullSwipe, a.trailing, a.trailingFullSwipe, a.options, a.listed]).toEqual([[{ type: "open" }], false, [{ type: "read" }], false, [], null]);
    expect(a.menu.map((action) => action.type)).toEqual(["open", "read", "openPane", "notAQuestion", "copyId"]);
    expect(offeredWrites(a)).toEqual(["read", "notAQuestion"]);
    for (const key of [{ type: "choose", index: 0 }, { type: "yes" }, { type: "no" }] as const) expect(rowKeyAnswer(typed, NO_MARKS, false, key), key.type).toBeNull();
    // With the full swipe off, and with an answer of his on its way, the row is the same but for what an item on its way never offers.
    expect([rowButtons(actions(typed, NO_MARKS, false)), actions(typed, NO_MARKS, false).menu.map((action) => action.type)])
      .toEqual([{ options: [], actions: [{ type: "read" }] }, ["open", "read", "openPane", "notAQuestion", "copyId"]]);
  });

  // J189 and CC-166 (John, 2026-12-08, of the row above once it was served: "it's visible in the Inbox but I can't
  // actually answer"): hera types his answer into such a question herself, and serves it with no option, no mark for
  // its terminal and its Reply enabled via `native-text`. Its row offers the act: Reply first at its end, then Mark
  // read, which stays (and Open between them until J253); first on its leading edge, then Open, which stays there; in
  // its menu Reply first too. Reply opens the item with the field
  // ready and writes nothing, so no swipe is a full one for it; it is offered whatever the item's risk, as the tap on
  // an option's own button is; and digits, Y and N answer nothing there, as on any row with no option. Where the row's
  // buttons may not act, an answer of his on its way or queued, its host out of reach, the question being read again
  // or settled, the row offers no Reply (J123) and is the row it was. The question hera cannot type into keeps the
  // form of the case above, which is run again here beside it.
  it("aQuestionThatOnlyHisWordsAnswerOffersReplyFirstWhereverTheDeviceMayAct", () => {
    const TYPED = "A typed answer: answer at the terminal", offEscape = { enabled: false, via: null, reason: TYPED };
    const base = item("c17-poll", { options: [] });
    const words: Item = { ...base, escapes: { ...base.escapes, reply: { enabled: true, via: "native-text", reason: null }, chat: offEscape } };
    const a = actions(words);
    expect(rowButtons(a)).toEqual({ options: [], actions: [{ type: "reply" }, { type: "read" }] });
    expect([a.leading, a.leadingFullSwipe, a.trailing, a.trailingFullSwipe, a.options, a.listed]).toEqual([[{ type: "reply" }, { type: "open" }], false, [{ type: "read" }], false, [], null]);
    expect(a.menu.map((action) => action.type)).toEqual(["reply", "open", "read", "openPane", "notAQuestion", "copyId"]);
    expect([rowActionName({ type: "reply" }), startsWrite({ type: "reply" })]).toEqual(["Reply", false]);
    expect(offeredWrites(a)).toEqual(["read", "notAQuestion"]);
    for (const key of [{ type: "choose", index: 0 }, { type: "yes" }, { type: "no" }] as const) expect(rowKeyAnswer(words, NO_MARKS, false, key), key.type).toBeNull();
    expect(typesAnswer(words, NO_MARKS, false)).toBe(true);
    // Whatever its risk, and with the full swipe off.
    const risky: Item = { ...words, risk: { ...words.risk, level: "risky" } };
    expect([typesAnswer(risky, NO_MARKS, false), rowButtons(actions(risky)).actions[0], rowButtons(actions(words, NO_MARKS, false)).actions]).toEqual(
      [true, { type: "reply" }, [{ type: "reply" }, { type: "read" }]]);
    // Refused and in the stream still, it is asked again.
    expect(typesAnswer({ ...words, state: "refused" }, NO_MARKS, false)).toBe(true);
    // No Reply where the buttons may not act: the row is then Open's, as it was.
    const none: [string, Item, LocalState, boolean][] = [
      ["queued", words, queued(words.id), false], ["sending", words, sending(words.id), false], ["host out of reach", words, NO_MARKS, true],
      ["being read again", { ...words, marks: { ...words.marks, rereading: true } }, NO_MARKS, false], ["uncertain", { ...words, state: "uncertain" }, NO_MARKS, false],
      ["answered", { ...words, state: "answered", stream: null }, NO_MARKS, false], ["refused and out of the stream", { ...words, state: "refused", stream: null }, NO_MARKS, false],
    ];
    for (const [name, of, local, down] of none) {
      expect(typesAnswer(of, local, down), name).toBe(false);
      const offered = rowActions(of, local, true, down);
      expect([...offered.leading, ...offered.trailing, ...offered.menu].map((action) => action.type), name).not.toContain("reply");
      expect(offered.leading, name).toEqual([{ type: "open" }]);
    }
    // The question hera cannot type into (J189's first form) has no Reply, and one with options and a typed row keeps its option buttons.
    const terminal: Item = { ...marked("c17-poll", { needs_pane: TYPED }, { options: [] }), escapes: { ...base.escapes, reply: offEscape, chat: offEscape } };
    expect([typesAnswer(terminal, NO_MARKS, false), rowButtons(actions(terminal))]).toEqual([false, { options: [], actions: [{ type: "read" }] }]);
    const both: Item = { ...item("c17-poll"), escapes: words.escapes };
    expect([typesAnswer(both, NO_MARKS, false), rowButtons(actions(both)).options.length, actions(both).menu.map((action) => action.type).includes("reply")]).toEqual([false, 3, false]);
  });

  // CC-168: the box of a session's question, as hera's reader sees it, has three faces, and the same item changes
  // between them. At its list: the options enabled and the Reply on, the row its option buttons, as any question's.
  // At its editor of a typed answer, empty: every option disabled with her one reason and the Reply on. The row
  // lists the options, each label whole, under that reason said once, and Reply is its first act, as for a question
  // with no option; no option's button, no key and no swipe answers it. With words in the editor: every option and
  // the Reply disabled with her other reason. The row is the question, its options listed under that reason, and
  // Mark read at its end (and Open before it until J253); it is a row he can only open, by its own control, and its
  // line says that it is answered at the terminal (J189).
  it("theRowOfAQuestionWhoseBoxStandsAtItsTypedAnswerListsItsOptionsUnderOneReasonAndOffersReplyWhereHeraDoes", () => {
    const OPEN = "The box is at its typed answer: reply in words", HOLDS = "Something is typed in the question's box: answer at the terminal";
    const TYPED = "A typed answer: answer at the terminal", base = item("c17-poll");
    const faced = (reason: string | null, reply: boolean): Item => ({ ...base, options: base.options!.map((one) => ({ ...one, enabled: reason === null, disabled_reason: reason })),
      escapes: { ...base.escapes, reply: reply ? { enabled: true, via: "native-text", reason: null } : { enabled: false, via: null, reason: reason ?? TYPED },
        chat: { enabled: false, via: null, reason: TYPED } } });
    const labels = base.options!.map((one) => one.label ?? one.key);
    // At its list.
    const list = actions(faced(null, true));
    expect([rowButtons(list).options.length, list.listed, typesAnswer(faced(null, true), NO_MARKS, false), list.menu.map((action) => action.type).includes("reply")]).toEqual([3, null, false, false]);
    // At its editor, empty.
    const editor = faced(OPEN, true), e = actions(editor);
    expect(rowButtons(e)).toEqual({ options: [], actions: [{ type: "reply" }, { type: "read" }] });
    expect([e.listed, e.leading, e.leadingFullSwipe]).toEqual([{ labels, more: false, reason: OPEN }, [{ type: "reply" }, { type: "open" }], false]);
    expect(e.menu.map((action) => action.type).slice(0, 3)).toEqual(["reply", "open", "read"]);
    expect(typesAnswer(editor, NO_MARKS, false)).toBe(true);
    for (const key of [{ type: "choose", index: 0 }, { type: "yes" }, { type: "no" }] as const) expect(rowKeyAnswer(editor, NO_MARKS, false, key), key.type).toBeNull();
    // Its editor holding words.
    const words = faced(HOLDS, false), w = actions(words);
    expect(rowButtons(w)).toEqual({ options: [], actions: [{ type: "read" }] });
    expect([w.listed, typesAnswer(words, NO_MARKS, false), w.menu.map((action) => action.type).includes("reply")]).toEqual([{ labels, more: false, reason: HOLDS }, false, false]);
  });

  // The owner's ruling of 2026-11-30: an item's options are never hidden
  // because they cannot be pressed. A row lists, in plain words and with no
  // button, the options it offers none for: the disabled ones of a question
  // it answers, and every option of one it may not answer; four places in
  // all with its buttons, then More options; and under them one line of why,
  // the reason the disabled options share or the item's `needs_pane` mark.
  it("aRowListsTheOptionsItHasNoButtonForWithTheirOneReason", () => {
    const served = "Answer at the terminal: ares-pipeline on hera";
    const off = (key: string, label: string | null, reason: string | null = served): ItemOption => ({ ...option(key, label, { enabled: false }), disabled_reason: reason });
    // The owner's item: two options, each disabled, and the mark: both are listed, with hera's reason, and there is no button.
    const paused = actions(marked("c17-poll", { needs_pane: "Needs the pane for now" }, { options: [off("1", "Yes, finish the checkpoint"), off("2", "Keep paused")] }));
    expect([paused.options, paused.listed]).toEqual([[], { labels: ["Yes, finish the checkpoint", "Keep paused"], more: false, reason: served }]);
    // Where the options carry no reason of their own, the item's mark is the line.
    expect(actions(marked("c17-poll", { needs_pane: "Needs the pane for now" }, { options: [off("1", "A", null), off("2", null, null)] })).listed)
      .toEqual({ labels: ["A", "2"], more: false, reason: "Needs the pane for now" });
    // A risky row has a button for each of its options since 2026-12-03, and lists none; one whose answer is on its way lists them, as any row does.
    expect([actions(item(YESNO)).listed, actions(item(YESNO), queued(item(YESNO).id)).listed])
      .toEqual([null, { labels: item(YESNO).options!.map((one) => one.label ?? one.key), more: false, reason: null }]);
    // Mixed: the enabled as buttons, the disabled listed after them with their reason; four places in all, then More options, once.
    const mixed = actions(poll({ options: [option("1", "One"), off("2", "Two"), option("3", "Three"), off("4", "Four"), off("5", "Five")] }));
    expect([mixed.options.map((action) => (action.type === "answer" ? action.key : action.type)), mixed.listed]).toEqual([["1", "3"], { labels: ["Two", "Four"], more: true, reason: served }]);
    const full = actions(poll({ options: [...numbered(5), off("6", "Six")] }));
    expect([full.options.at(-1), full.listed]).toEqual([MORE, { labels: [], more: false, reason: served }]);
    expect(actions(poll({ options: [off("1", "A"), off("2", "B"), off("3", "C"), off("4", "D"), off("5", "E")] })).listed).toEqual({ labels: ["A", "B", "C", "D"], more: true, reason: served });
    // A row whose every option is a button lists none; nor does an item with no options, a notice, or a Positron item whose options are withheld.
    for (const one of [poll(), yesno(), item(NOTICE), item(CHAT), poll({ options: [] }), withheldForm(poll())]) expect(actions(one).listed, one.id + " " + one.kind).toBeNull();
    // A row that may not answer for a reason of the device's lists its options still: queued, sending, on an unreachable host.
    for (const a of [actions(poll(), queued(POLL_ID)), actions(poll(), sending(POLL_ID)), rowActions(poll(), NO_MARKS, true, true)])
      expect([a.options, a.listed]).toEqual([[], { labels: ["File (2) only", "Both files \u2014 one migration", "Neither: leave caf\u00E9 as is"], more: false, reason: null }]);
  });

  // The list's stillness reads the writes a row offers: a fourth option's
  // answer, which the row's button offers and its menu does not, is one.
  it("theWritesARowOffersAreItsMenusAndItsOptionButtons", () => {
    expect(offeredWrites(actions(poll({ options: numbered(3) })))).toEqual(["answer:1", "answer:2", "answer:3", "read", "notAQuestion"]);
    expect(offeredWrites(actions(poll({ options: numbered(6) })))).toEqual(["answer:1", "answer:2", "answer:3", "read", "notAQuestion", "answer:4"]);
    expect(offeredWrites(actions(poll({ options: numbered(6, 6) })))).toEqual(["answer:6", "answer:1", "answer:2", "read", "notAQuestion", "answer:3", "answer:4"]);
    expect(offeredWrites(actions(item("d3-permission")))).toEqual(["read", "notAQuestion"]);
  });

  // The chat plan's Task 17 (row X6; the pre-flight's D16): a chat's Done for
  // now is a write of its row's, as Mark read is, which the row's controls
  // wait for and the list's stillness counts among what the row offers; it
  // is in the row's menu and first on its trailing edge. Until J253 it was no
  // button of the row's own; it is now the first at the row's end, where
  // Open stood.
  it("aChatsDoneForNowIsAWriteOfItsRowAndTheFirstButtonAtItsEnd", () => {
    expect([DONE_FOR_NOW, READ, NOT_A_QUESTION, CHAT_ACTION, OPEN, MORE, OPEN_PANE, COPY_ID].map(startsWrite)).toEqual([true, true, true, true, false, false, false, false]);
    const chat = actions(item(CHAT));
    expect([chat.trailing, chat.menu]).toEqual([[DONE_FOR_NOW, CHAT_ACTION], [OPEN, DONE_FOR_NOW, CHAT_ACTION, OPEN_PANE, COPY_ID]]);
    expect(offeredWrites(chat)).toEqual(["doneForNow", "chat"]);
    expect(rowButtons(chat)).toEqual({ options: [], actions: [DONE_FOR_NOW, CHAT_ACTION] });
    // A question's row offers none.
    expect(offeredWrites(actions(poll()))).toEqual(["answer:1", "answer:2", "answer:3", "read", "notAQuestion"]);
  });

  // J253 (John, 2026-12-21: "I don't need open, because clicking on the item already opens it. So what I want you to
  // do is change open to read, and that will mark the item read or done"). The buttons at a row's end are the item's
  // own leave action, Mark read on a question or a notice and Done for now on a chat, then Chat where the row offers
  // it (and the row draws its menu's More after them, Row.tsx): on a question that the row answers, one that it may
  // not answer and whose leading edge offers Open alone, a notice and a chat, and in an unreachable host's group. No
  // Open stands there on any of them, and each keeps Open in its menu and on its leading edge. The leave action at the
  // end is the very action of the menu's entry and of the trailing swipe, which writes as Mark read does, and the
  // writes a row offers are as they were, so the list's stillness counts nothing new. A row with no leave action, which
  // no item's row is today, has Chat alone at its end.
  it("theRowsEndIsItsLeaveActionThenChatAndNeverOpen", () => {
    const chatty = withChat("c17-poll", { enabled: true, via: "conductor", reason: null });
    const rows: [string, RowActions, RowAction[]][] = [
      ["a question the row answers", actions(poll()), [READ]],
      ["a question with Chat", actions(chatty), [READ, CHAT_ACTION]],
      ["a risky question", actions(item("d3-permission")), [READ]],
      ["a question on an unreachable host", rowActions(poll(), NO_MARKS, true, true), [READ]],
      ["a notice", actions(item(NOTICE)), [READ]],
      ["a chat", actions(item(CHAT)), [DONE_FOR_NOW, CHAT_ACTION]],
    ];
    for (const [name, a, end] of rows) {
      expect(rowButtons(a).actions, name).toEqual(end);
      expect(rowButtons(a).actions.map((action) => action.type), name).not.toContain("open");
      // The leave action is the trailing edge's first and the menu's own entry, a write, as Mark read is.
      expect([rowButtons(a).actions[0], startsWrite(end[0]!)], name).toEqual([a.trailing[0], true]);
      expect(a.menu, name).toContainEqual(end[0]);
      // Open is the row's still where it was before J253: in its menu wherever its leading edge offers it, where the row answers nothing.
      expect(a.menu.some((action) => action.type === "open"), name).toBe(a.leading.some((action) => action.type === "open"));
    }
    expect([actions(item("d3-permission")).leading, actions(item(NOTICE)).leading, actions(item(CHAT)).leading]).toEqual([[OPEN], [OPEN], [OPEN]]);
    // What the stillness reads of a row is its writes, which the menu named whole before J253.
    expect([offeredWrites(actions(item(CHAT))), offeredWrites(actions(item(NOTICE)))]).toEqual([["doneForNow", "chat"], ["read"]]);
    // No leave action offered: Chat alone.
    expect(rowButtons({ ...actions(item(CHAT)), trailing: [CHAT_ACTION] }).actions).toEqual([CHAT_ACTION]);
  });

  it("aDisabledOptionIsNeverOfferedAndDoesNotCount", () => {
    const skipped = poll({
      options: [option("1", "One"), option("2", "Two", { enabled: false }), option("3", "Three"), option("4", "Four"), option("5", "Five")],
    });
    expect(actions(skipped).leading).toEqual([answer("1", "1", "One"), answer("3", "3", "Three"), answer("4", "4", "Four"), MORE]);
    const three = poll({ options: [option("1", "One", { enabled: false }), option("2", "Two"), option("3", "Three"), option("4", "Four")] });
    expect(actions(three).leading).toEqual([answer("2", "2", "Two"), answer("3", "3", "Three"), answer("4", "4", "Four")]);
  });

  it("aRecommendedOptionThatIsDisabledIsNeverCommittedByASwipe", () => {
    const disabledFirst = poll({ options: [option("1", "One", { recommended: true, enabled: false }), option("2", "Two"), option("3", "Three")] });
    const a = actions(disabledFirst);
    expect([a.leading, a.leadingFullSwipe]).toEqual([[answer("2", "2", "Two"), answer("3", "3", "Three")], false]);
  });

  it("onlyAnOpenQuestionOrOneRefusedWhileStillInTheStreamIsSwipeAnswerable", () => {
    const answers = actions(poll()).leading;
    expect(answers).toHaveLength(3);
    const states = [...KNOWN.itemState].sort();
    expect(states).toHaveLength(17);
    for (const state of states) {
      const a = actions(poll({ state }));
      const answerable = state === "open" || state === "refused";
      expect(a.leading, state).toEqual(answerable ? answers : [OPEN]);
      expect(a.leadingFullSwipe, state).toBe(answerable);
    }
    const gone = actions(poll({ state: "refused", stream: null }));
    expect([gone.leading, gone.leadingFullSwipe], "refused and out of the stream").toEqual([[OPEN], false]);
  });

  it("anItemThatIsNotAPollOrYesNoOffersOnlyOpen", () => {
    for (const kind of ["chat", "notice"]) {
      const a = actions(poll({ kind }));
      expect([a.leading, a.leadingFullSwipe], kind).toEqual([[OPEN], false]);
    }
  });

  // The Swift's last two cases, a router card with no row id and one with no
  // fingerprint, are items the native device cannot act on. The gateway's
  // document stands for both (S9: the router is there by its row id alone,
  // and a null fingerprint goes in as null), so the device can act on them
  // here, and their rows offer the poll's answers; the item with no document
  // is the one with no options at all, which takes their place among the
  // cases that offer Open alone.
  it("anItemTheDeviceCannotActOnOffersOnlyOpen", () => {
    const cannot: [string, Item][] = [
      ["re-reading", marked("c17-poll", { rereading: true })],
      ["answer at the terminal", marked("c17-poll", { needs_pane: "Needs the pane for now" })],
      ["unknown source", poll({ source: "voice" })],
      ["unknown context format", poll({ context_format: "html" })],
      ["every option disabled", poll({ options: poll().options!.map((one) => option(one.key, one.label ?? "", { enabled: false })) })],
      ["no options", poll({ options: [] })],
      ["withheld", withheldForm(poll())],
      ["no document: an item that is not withheld and has no options at all", poll({ options: null })],
    ];
    for (const [name, one] of cannot) {
      const a = actions(one);
      expect([a.leading, a.leadingFullSwipe], name).toEqual([[OPEN], false]);
    }
    const steward = actions(item("c17-steward"));
    expect([steward.leading, steward.leadingFullSwipe], "a steward that has not read S2 and S3").toEqual([[OPEN], false]);
    const can: [string, Item][] = [
      ["a router card with no row id", poll({ native: { ...poll().native, router_id: null } })],
      ["a router card with no fingerprint", poll({ fingerprint: null })],
    ];
    for (const [name, one] of can) {
      const a = actions(one);
      expect([a.leading, a.leadingFullSwipe], name).toEqual([POLL_ANSWERS, true]);
    }
  });

  it("aRiskyOrProtectedItemOffersOnlyOpenWhateverItsOptions", () => {
    const risky = item(YESNO);
    expect(risky.options?.every((one) => one.enabled)).toBe(true);
    const cases: [string, Item][] = [["risky", risky], ["protected", atRisk("c17-poll", "protected")], ["unknown level", atRisk("c17-poll", "critical")]];
    for (const [name, one] of cases) {
      const a = actions(one);
      expect([a.leading, a.leadingFullSwipe], name).toEqual([[OPEN], false]);
    }
  });

  it("aPositronItemIsSwipeAnsweredOnlyOnceItsTextIsLoaded", () => {
    const withheld = actions(atRisk(POSITRON, "routine"));
    expect([withheld.leading, withheld.leadingFullSwipe, withheld.trailingFullSwipe]).toEqual([[OPEN], false, false]);
    const loaded = atRisk(POSITRON, "routine", {
      withheld: false, asker: { ...item(POSITRON).asker, title: "positron-session" }, ask: "Push?",
      options: [option("1", "Push", { recommended: true }), option("2", "Hold")],
    });
    expect(actions(loaded).leading).toEqual([answer("1", "1 \u00B7 Push \u2605", "Push", true), answer("2", "2", "Hold")]);
    expect(actions(loaded).leadingFullSwipe).toBe(true);
    const guarded = actions(item(POSITRON, { withheld: false, ask: "Push?", options: [option("1", "Push")] }));
    expect([guarded.leading, guarded.leadingFullSwipe], "protected stays protected").toEqual([[OPEN], false]);
  });

  it("aSwipeKeepsTheGatewaysBytesAndNeedsNoLabelToOfferAnOption", () => {
    const label = " **Both** `files` [a](b)\u2028\u{1D538} ";
    const odd = actions(poll({ options: [option("1", label, { recommended: true }), option("2", "Two")] }));
    expect(odd.leading[0]).toEqual(answer("1", "1 \u00B7 " + label + " \u2605", label, true));
    expect(rowActionName(odd.leading[0]!)).toBe("Answer 1: " + label + ", recommended");
    const unlabelled = poll({ options: [option("7", null)] });
    expect(actions(unlabelled).leading).toEqual([answer("7", "7", "7")]);
  });

  // Trailing swipe

  it("theTrailingSwipeIsReadOrDoneForNowThenChatWhereItIsEnabled", () => {
    expect(actions(poll()).trailing).toEqual([READ]);
    const held = withChat("c17-poll", { enabled: true, via: "router-chat", reason: null });
    expect(actions(held).trailing, "a held Chat goes from the item screen").toEqual([READ]);
    const byConductor = withChat("c17-poll", { enabled: true, via: "conductor", reason: null });
    expect(actions(byConductor).trailing).toEqual([READ, CHAT_ACTION]);
    expect(actions(withChat("c17-poll", { enabled: false, via: null, reason: "Needs the pane for now" })).trailing).toEqual([READ]);
    expect(actions(item(STEWARD)).trailing).toEqual([READ, CHAT_ACTION]);
    expect(actions(item(NOTICE)).trailing).toEqual([READ]);
    expect(actions(item(CHAT)).trailing).toEqual([DONE_FOR_NOW, CHAT_ACTION]);
    expect(actions(item("prose-page")).trailing, "a prose page is a chat but no chat: item").toEqual([READ]);
  });

  it("theTrailingFullSwipeClosesOnlyANoticeOrAChatWithNoOpenQuestion", () => {
    expect(actions(item(NOTICE)).trailingFullSwipe).toBe(true);
    expect(actions(item("clio-notice")).trailingFullSwipe).toBe(true);
    expect(actions(item(NOTICE), NO_MARKS, false).trailingFullSwipe, "the setting is about answers").toBe(true);
    expect(actions(item(CHAT, { ask: null })).trailingFullSwipe).toBe(true);
    expect(actions(item(CHAT)).trailingFullSwipe, "a chat whose question John has not answered").toBe(false);
    const prosePage = marked("prose-page", { needs_pane: null }, { ask: null });
    expect([prosePage.kind, actions(prosePage).trailingFullSwipe], "a chat by kind, but no chat: item").toEqual(["chat", false]);
    for (const name of ["c17-poll", YESNO, STEWARD]) expect(actions(item(name)).trailingFullSwipe, name).toBe(false);
  });

  it("noFullSwipeEitherWayForWhatTheDeviceCannotActOn", () => {
    const chat = item(CHAT);
    const cases: [string, Item][] = [
      ["risky", atRisk(NOTICE, "risky")],
      ["protected", atRisk(NOTICE, "protected")],
      ["unknown risk level", atRisk(NOTICE, "critical")],
      ["answer at the terminal", marked(NOTICE, { needs_pane: "Needs the pane for now" })],
      ["unknown source", item(NOTICE, { source: "voice" })],
      ["withheld", withheldForm(item(NOTICE))],
      ["a withheld chat", withheldForm(chat)],
      ["a risky chat", atRisk(CHAT, "risky", { ask: null })],
      ["a chat that needs the pane", marked(CHAT, { needs_pane: "Answer in the pane" }, { ask: null })],
      ["a chat with an unknown route", item(CHAT, { ask: null, chat: { ...chat.chat!, route: "carrier" } })],
    ];
    for (const [name, one] of cases) {
      const a = actions(one);
      expect([a.leadingFullSwipe, a.trailingFullSwipe], name).toEqual([false, false]);
    }
  });

  // A row whose answer is on its way

  it("aRowWhoseItemIsSendingOrQueuedOffersNoAnswerAndNoFullSwipe", () => {
    const chatClosing = item(CHAT, { ask: null });
    expect([actions(poll()).leadingFullSwipe, actions(item(NOTICE)).trailingFullSwipe, actions(chatClosing).trailingFullSwipe]).toEqual([true, true, true]);
    const onItsWay: [string, LocalState][] = [["sending", sending(POLL_ID, NOTICE_ID, CHAT_ID)], ["queued", queued(POLL_ID, NOTICE_ID, CHAT_ID)]];
    for (const [name, local] of onItsWay) {
      for (const fullSwipe of [true, false]) {
        const a = actions(poll(), local, fullSwipe);
        expect([a.leading, a.leadingFullSwipe, a.trailing, a.trailingFullSwipe], name).toEqual([[OPEN], false, [READ], false]);
        expect(a.menu, name).toEqual([OPEN, READ, OPEN_PANE, NOT_A_QUESTION, COPY_ID]);
        expect(a.menu.some((one) => one.type === "answer"), name).toBe(false);
      }
      const notice = actions(item(NOTICE), local);
      expect([notice.trailing, notice.trailingFullSwipe], name).toEqual([[READ], false]);
      const chat = actions(chatClosing, local);
      expect([chat.trailing, chat.trailingFullSwipe], name).toEqual([[DONE_FOR_NOW, CHAT_ACTION], false]);
    }
    // The marks of other items change nothing.
    const others: LocalState = { ...NO_MARKS, sending: new Set([NOTICE_ID]), queued: new Set([CHAT_ID]), notSent: 2, opened: new Set([POLL_ID]) };
    expect(actions(poll(), others)).toEqual(actions(poll()));
  });

  it("aRowInAnUnreachableHostsGroupOffersOpenAndNoFullSwipe", () => {
    const chatClosing = item(CHAT, { ask: null });
    for (const fullSwipe of [true, false]) {
      const a = rowActions(poll(), NO_MARKS, fullSwipe, true);
      expect([a.leading, a.leadingFullSwipe, a.trailing, a.trailingFullSwipe]).toEqual([[OPEN], false, [READ], false]);
      expect(a.menu).toEqual([OPEN, READ, OPEN_PANE, NOT_A_QUESTION, COPY_ID]);
    }
    const notice = rowActions(item(NOTICE), NO_MARKS, true, true);
    expect([notice.trailing, notice.trailingFullSwipe]).toEqual([[READ], false]);
    const chat = rowActions(chatClosing, NO_MARKS, true, true);
    expect([chat.trailing, chat.trailingFullSwipe]).toEqual([[DONE_FOR_NOW, CHAT_ACTION], false]);
    expect(rowActions(poll(), NO_MARKS, true, false)).toEqual(actions(poll()));
  });

  // The menu

  it("theMenuIsBothSwipesThenOpenPaneNotAQuestionAndCopyId", () => {
    const swipes = actions(poll());
    expect(swipes.menu).toEqual([...swipes.leading, ...swipes.trailing, OPEN_PANE, NOT_A_QUESTION, COPY_ID]);
    expect(swipes.menu).toHaveLength(7);
    expect(actions(item(YESNO)).menu).toEqual([OPEN, READ, OPEN_PANE, NOT_A_QUESTION, COPY_ID]);
    expect(actions(item(NOTICE)).menu, "a notice is not a question to report").toEqual([OPEN, READ, OPEN_PANE, COPY_ID]);
    // The Swift offers a chat's row Not a question too. It is a Mark read with the reason `noise`, and hera refuses
    // every read of a `chat:` item (422 `use_done`: a chat leaves with Done for now), so here the row does not
    // offer what can only be refused (the fix wave's ruling R6, the review's M8).
    expect(actions(item(CHAT)).menu, "a chat leaves with Done for now").toEqual([OPEN, DONE_FOR_NOW, CHAT_ACTION, OPEN_PANE, COPY_ID]);
    // Every chat among the samples, and beside them a question whose Chat opens one: that one is no chat, and keeps it.
    for (const name of ["chat-discussion", "chat-dialogs", "chat-handover", "declared-chat", "prose-chat"])
      expect(actions(item(name)).menu.some((action) => action.type === "notAQuestion"), name).toBe(false);
    expect(actions(item("prose-yesno-chat")).menu.some((action) => action.type === "notAQuestion")).toBe(true);
    const gateway = item(NOTICE, { asker: { ...item(NOTICE).asker, session_id: null, title: null } });
    expect(actions(gateway).menu, "the gateway's own notice has no pane").toEqual([OPEN, READ, COPY_ID]);
    const sessionless = actions(unasked("c17-poll"));
    expect(sessionless.menu).toEqual([...sessionless.leading, READ, NOT_A_QUESTION, COPY_ID]);
    const many = actions(poll({ options: numbered(6, 5) }));
    expect(many.menu.slice(0, 4)).toEqual([answer("5", "5 \u00B7 Option 5 \u2605", "Option 5", true), answer("1", "1", "Option 1"), answer("2", "2", "Option 2"), MORE]);
  });
});

// John's J272 of 2026-12-23: "I want to be able to flag it or star it, or whatever you want to call this feature." The act on a row, where hera has the
// flag (`LocalState.flags`): last at its end, which is the phone's swipe too, and in its menu after them.
describe("Flag on a row (J272)", () => {
  const FLAGS: LocalState = { ...NO_MARKS, flags: true }, FLAG: RowAction = { type: "flag" };
  const of = (one: Item, local: LocalState = FLAGS, down = false): RowActions => rowActions(one, local, true, down);

  it("standsLastAtTheRowsEndAndInItsMenuAfterTheOtherTwoOnEveryKindOfItem", () => {
    for (const [name, trailing] of [["c17-poll", [READ, CHAT_ACTION, FLAG]], [CHAT, [DONE_FOR_NOW, CHAT_ACTION, FLAG]], ["clio-notice", [READ, FLAG]]] as [string, RowAction[]][]) {
      const one = item(name), before = of(one, NO_MARKS), now = of(one);
      expect(before.trailing, name).toEqual(trailing.filter((action) => action.type !== "flag" && before.trailing.some((had) => had.type === action.type)));
      expect(now.trailing, name).toEqual([...before.trailing, FLAG]);
      expect(rowButtons(now).actions.at(-1), name).toEqual(FLAG);
      // The menu: the two swipes' acts, Flag the last of them, and then what the menu had after them.
      const at = before.leading.length + before.trailing.length;
      expect(now.menu, name).toEqual([...before.menu.slice(0, at), FLAG, ...before.menu.slice(at)]);
      // Nothing else of the row is another, the full swipe that marks a notice read or leaves a chat among it.
      expect({ ...now, trailing: [], menu: [] }, name).toEqual({ ...before, trailing: [], menu: [] });
    }
    // Whatever keeps an answer from the row: a session he cannot answer from here is the first he will want to flag.
    for (const one of [item("d3-permission"), atRisk("c17-poll", "protected"), item(POSITRON), marked("c17-poll", { needs_pane: "x" })]) expect(of(one).trailing.at(-1), one.id).toEqual(FLAG);
    expect(of(item("clio-menu"), FLAGS, true).trailing.at(-1), "on a host out of reach").toEqual(FLAG);
  });

  // J274: a row he sees still, as one a flag set in another window took, answers nothing by a button, a swipe or a key; hers of a question of Pi's
  // bridge among them, which is read whole at the press. What sends the session nothing stays.
  it("onceItsSessionIsFlaggedARowAnswersNothing", () => {
    const flagged = (one: Item): Item => ({ ...one, asker: { ...one.asker, flagged: true } }), YES: RowKey = { type: "yes" }, ONE: RowKey = { type: "choose", index: 0 };
    const bridged = { ...bridgeItem(direct("ask_user", [bridgeQuestion("Pick a sample", ["Alpha", "Beta"])])) };
    delete (bridged as { direct?: unknown }).direct;
    expect([deviceCanAct(bridged), readsBridgeFirst(bridged)]).toEqual([false, true]);
    for (const [one, key] of [[poll(), ONE], [item(YESNO), YES], [bridged, ONE]] as const) {
      const before = of(one), now = of(flagged(one));
      expect([before.options.length > 0, now.options, now.leading, now.leadingFullSwipe], one.id).toEqual([true, [], [OPEN], false]);
      expect(rowKeyAnswer(flagged(one), FLAGS, false, key), one.id).toBeNull();
      expect(now.trailing, one.id).toEqual(before.trailing.filter((action) => action.type !== "flag"));
      // A stamp that an earlier gateway left behind hides nothing.
      expect(of(flagged(one), NO_MARKS), one.id).toEqual(of(one, NO_MARKS));
    }
    expect(rowKeyAnswer(poll(), FLAGS, false, ONE)).toBe("1");
  });

  it("isAWriteUnderItsOwnNameThatTheRowsRulesHoldAsAnyOther", () => {
    expect([rowActionName(FLAG), startsWrite(FLAG)]).toEqual(["Flag", true]);
    expect(offeredWrites(of(poll()))).toContain("flag");
  });

  it("isOfferedOnlyForASessionsOwnItemInTheStreamThatIsNotFlaggedYetAndByAHeraThatHasIt", () => {
    const asker = poll().asker;
    const none: [string, Item, LocalState][] = [["an earlier gateway", poll(), NO_MARKS], ["no session", unasked("c17-poll"), FLAGS],
      ["a steward's", poll({ asker: { ...asker, steward: "nix-steward" } }), FLAGS], ["a conductor's", poll({ asker: { ...asker, conductor: "director" } }), FLAGS],
      ["flagged already", poll({ asker: { ...asker, flagged: true } }), FLAGS], ["out of the stream", poll({ stream: null, state: "answered" }), FLAGS]];
    for (const [label, one, local] of none) {
      const acts = of(one, local);
      expect([...acts.trailing, ...acts.menu].some((action) => action.type === "flag"), label).toBe(false);
    }
  });
});

describe("EscapeActionContractTests.swift", () => {
  // A row offers Chat only where Chat types nothing into the session's form,
  // an unheld Chat or a chat's own: a held Chat types into a menu or a dialog,
  // so it goes from the item screen, where the form is shown whole (S6.7).
  it("aRowOffersChatOnlyWhereItTypesNothing", () => {
    const trailing = (name: string): RowAction[] => actions(item(name)).trailing;
    expect(trailing("c17-poll-r6"), "the poll's Chat about this is held").toEqual([READ]);
    expect(trailing("permission-r8"), "the permission dialog's No, then chat is held").toEqual([READ]);
    expect(trailing("prose-yesno-chat"), "the prose yes/no's Chat goes by the conductor").toEqual([READ, CHAT_ACTION]);
    expect(trailing("prose-chat"), "the prose chat's own").toEqual([DONE_FOR_NOW, CHAT_ACTION]);
  });
});

describe("MeasureContractTests.swift", () => {
  // 50 records of full-swipe answers, the first `corrected` of them corrected, as timing.test.ts makes them.
  function answers(corrected: number): TimingRecord[] {
    return Array.from({ length: 50 }, (_, n) => ({
      item_id: "qna:" + n.toString(16).padStart(12, "0"), kind: "poll", source: "menu", risk: "routine", opened_at: "1970-01-01T00:00:00.000Z",
      active_ms: 0, max_scroll_percent: 0, outcome: "answered", key: "1", path: "swipe", full_swipe: true, corrected: n < corrected,
    }));
  }

  // The rule's answer is what a row takes as `fullSwipeEnabled`: at exactly
  // 2% the routine poll's leading swipe still commits its recommended option,
  // with one correction more it does not, `on` and `off` decide it alone, and
  // an answer already on its way keeps the swipe off whatever the rule says.
  it("theRulesAnswerGovernsARowsLeadingFullSwipe", () => {
    const leadingFullSwipe = (setting: Settings["full_swipe"], corrected: number, local: LocalState = NO_MARKS): boolean =>
      rowActions(poll(), local, fullSwipeEnabled({ ...DEFAULT_SETTINGS, full_swipe: setting }, answers(corrected)), false).leadingFullSwipe;
    expect([leadingFullSwipe("automatic", 1), leadingFullSwipe("automatic", 2)]).toEqual([true, false]);
    expect([leadingFullSwipe("on", 50), leadingFullSwipe("off", 0)]).toEqual([true, false]);
    expect(leadingFullSwipe("on", 0, sending(POLL_ID))).toBe(false);
    expect(leadingFullSwipe("on", 0, queued(POLL_ID))).toBe(false);
  });
});

describe("the key a digit, Y or N answers on the selected row (section 8)", () => {
  const choose = (index: number): RowKey => ({ type: "choose", index });
  const YES: RowKey = { type: "yes" };
  const NO: RowKey = { type: "no" };
  const keyOf = (of: Item, key: RowKey): string | null => rowKeyAnswer(of, NO_MARKS, false, key);

  it("aRiskyRowOffersOnlyOpenToEverySwipeAndKey", () => {
    for (const name of ["d3-permission", "permission-r8", "prose-yesno", "declared-poll", "c17-positron"]) {
      const a = rowActions(item(name), NO_MARKS, true, false);
      expect([a.leading, a.leadingFullSwipe, a.trailingFullSwipe], name).toEqual([[{ type: "open" }], false, false]);
      for (const key of [{ type: "choose", index: 0 }, { type: "yes" }, { type: "no" }] as const) expect(rowKeyAnswer(item(name), NO_MARKS, false, key), name).toBeNull();
    }
    // And a routine item is refused the same way while its answer is on its way, queued, or its host is unreachable:
    const poll = item("c17-poll"), id = poll.id;
    for (const [local, down] of [[{ ...NO_MARKS, sending: new Set([id]) }, false], [{ ...NO_MARKS, queued: new Set([id]) }, false], [NO_MARKS, true]] as const) {
      expect(rowActions(poll, local, true, down).leading).toEqual([{ type: "open" }]);
      expect(rowKeyAnswer(poll, local, down, { type: "choose", index: 0 })).toBeNull();
    }
    expect(rowKeyAnswer(poll, NO_MARKS, false, { type: "choose", index: 1 })).toBe("2");
    expect(rowKeyAnswer(poll, NO_MARKS, false, { type: "choose", index: 3 })).toBeNull();
    expect(rowKeyAnswer(poll, NO_MARKS, false, { type: "yes" })).toBeNull();           // a poll has no yes
  });

  // Each way a row comes to offer Open alone, made of the routine poll and of
  // the routine yes/no, which answer every key below as they stand. A level of
  // risk, or any other value, that this build does not know is never read as
  // routine.
  it("aRowThatOffersOnlyOpenAnswersNoKey", () => {
    const closed: [string, (base: Item) => Item][] = [
      ["an unknown level of risk", (base) => ({ ...base, risk: { ...base.risk, level: "critical" } })],
      ["risky", (base) => ({ ...base, risk: { ...base.risk, level: "risky" } })],
      ["protected", (base) => ({ ...base, risk: { ...base.risk, level: "protected" } })],
      ["an unknown source", (base) => ({ ...base, source: "voice" })],
      ["a superseded snapshot", (base) => ({ ...base, superseded: true })],
      ["answer at the terminal", (base) => ({ ...base, marks: { ...base.marks, needs_pane: "Answer in the pane" } })],
      ["re-reading", (base) => ({ ...base, marks: { ...base.marks, rereading: true } })],
      ["withheld", withheldForm],
      ["no document", (base) => ({ ...base, options: null })],
      ["answered", (base) => ({ ...base, state: "answered" })],
      ["refused and out of the stream", (base) => ({ ...base, state: "refused", stream: null })],
    ];
    for (const base of [poll(), yesno()]) {
      expect([keyOf(base, choose(0)), keyOf(base, choose(1))], base.kind).toEqual(["1", "2"]);
      for (const [name, close] of closed) {
        const one = close(base);
        expect(actions(one).leading, name).toEqual([OPEN]);
        for (const key of [choose(0), choose(1), YES, NO]) expect(keyOf(one, key), name).toBeNull();
      }
    }
    expect([keyOf(yesno(), YES), keyOf(yesno(), NO)]).toEqual(["1", "2"]);
    expect(keyOf(poll({ kind: "hold" }), choose(0)), "a kind this build does not know").toBeNull();
    expect(keyOf(poll({ state: "refused" }), choose(0)), "refused while still in the stream").toBe("1");
  });

  // The digit is the number the option carries, whatever the swipe moved
  // first and however many options the swipe shows; among a steward's
  // letters it is the option's place in the producer's order.
  it("aDigitIsTheOptionsOwnNumberWhateverTheSwipeShows", () => {
    const six = poll({ options: numbered(6, 5) });
    expect(actions(six).leading[0]).toEqual(answer("5", "5 \u00B7 Option 5 \u2605", "Option 5", true));
    expect([0, 1, 2, 3, 4, 5, 6, -1].map((index) => keyOf(six, choose(index)))).toEqual(["1", "2", "3", "4", "5", "6", null, null]);
    expect(keyOf(six, choose(0.5)), "no place").toBeNull();
    const steward = item(STEWARD);
    expect([keyOf(steward, choose(0)), keyOf(steward, choose(1)), keyOf(steward, choose(2))], "a steward's letters, by place").toEqual(["A", "B", null]);
    // The setting of the full swipe is about the swipe: a key answers the same with it off.
    expect(rowActions(six, NO_MARKS, false, false).leadingFullSwipe).toBe(false);
    expect(keyOf(six, choose(4))).toBe("5");
  });

  // The fix wave's ruling R1 (the review's S2). Pi's goal draft is served as
  // a routine yes/no keyed 1 and 3: the pane's row 2, `Continue chatting`, is
  // an escape and no option. On the selected row, where no label is on
  // screen, 2 answers nothing and 3 answers the option the pane numbers 3.
  it("aDigitAnswersTheOptionThatCarriesItsNumberAndNothingAtAGap", () => {
    const draft = decodeItem(parseJson(webSample("pi-goal-draft")));
    expect(actions(draft).leading).toEqual([answer("1", "1", "Confirm \u2014 create this goal now \u2605"), answer("3", "3", "Cancel \u2014 discard this draft")]);
    expect([0, 1, 2, 3].map((index) => keyOf(draft, choose(index)))).toEqual(["1", null, "3", null]);
    expect([keyOf(draft, YES), keyOf(draft, NO)]).toEqual(["1", "3"]);
    // Numbers out of order, and a number among letters: by number, never by place.
    const swapped = poll({ options: [option("2", "Second"), option("1", "First")] });
    expect([0, 1, 2].map((index) => keyOf(swapped, choose(index)))).toEqual(["1", "2", null]);
    const mixed = poll({ options: [option("A", "A letter"), option("3", "Three"), option("02", "Two, padded")] });
    expect([0, 1, 2, 3].map((index) => keyOf(mixed, choose(index)))).toEqual([null, null, "3", null]);
    // A disabled option's own number answers nothing, and no other option takes it.
    const off = poll({ options: [option("1", "One"), option("3", "Three", { enabled: false })] });
    expect([0, 1, 2].map((index) => keyOf(off, choose(index)))).toEqual(["1", null, null]);
  });

  it("aDisabledOptionAnswersNoKeyAndKeepsItsPlace", () => {
    const skipped = poll({ options: [option("1", "One"), option("2", "Two", { enabled: false }), option("3", "Three")] });
    expect([keyOf(skipped, choose(0)), keyOf(skipped, choose(1)), keyOf(skipped, choose(2))]).toEqual(["1", null, "3"]);
    const notReady = item("c17-steward");
    expect([keyOf(notReady, choose(0)), keyOf(notReady, choose(1))], "a steward that has not read S2 and S3").toEqual([null, null]);
  });

  it("yAndNAnswerAYesNoByMeaningWhereverItsOptionsStand", () => {
    expect([keyOf(yesno(), YES), keyOf(yesno(), NO)]).toEqual(["1", "2"]);
    const noFirst = yesno([option("1", "No, keep it"), option("2", "Yes")]);
    expect([keyOf(noFirst, YES), keyOf(noFirst, NO)]).toEqual(["2", "1"]);
    const cancel = yesno([option("1", "Proceed"), option("3", "cancel")]);
    expect([keyOf(cancel, YES), keyOf(cancel, NO)]).toEqual(["1", "3"]);
    // A digit answers a yes/no by place too.
    expect([keyOf(noFirst, choose(0)), keyOf(noFirst, choose(1))]).toEqual(["1", "2"]);
  });

  // The fix wave's ruling R5 (the review's M6): what refuses is read by the gateway's four words, Deny and Reject among them.
  it("yAndNReadDenyAndRejectAsRefusing", () => {
    const allow = yesno([option("1", "Allow once"), option("2", "Deny")]);
    expect([keyOf(allow, YES), keyOf(allow, NO)]).toEqual(["1", "2"]);
    const rejectFirst = yesno([option("1", "Reject"), option("3", "Approve")]);
    expect([keyOf(rejectFirst, YES), keyOf(rejectFirst, NO)]).toEqual(["3", "1"]);
    // Two refusing words are no plain yes/no.
    const both = yesno([option("1", "Deny"), option("2", "Cancel")]);
    expect([keyOf(both, YES), keyOf(both, NO)]).toEqual([null, null]);
  });

  it("yAndNAnswerNothingWhereTheMeaningIsNotPlain", () => {
    const unplain: [string, Item][] = [
      ["a poll", poll({ options: [option("1", "Yes"), option("2", "No")] })],
      ["no option refuses", yesno([option("1", "Yes"), option("2", "Nope")])],
      ["both refuse", yesno([option("1", "No"), option("2", "Cancel")])],
      ["three options", yesno([option("1", "Yes"), option("2", "No"), option("3", "Later")])],
      ["one option", yesno([option("1", "No")])],
    ];
    for (const [name, one] of unplain) expect([keyOf(one, YES), keyOf(one, NO)], name).toEqual([null, null]);
    const noDisabled = yesno([option("1", "Yes"), option("2", "No", { enabled: false })]);
    expect([keyOf(noDisabled, YES), keyOf(noDisabled, NO)], "a disabled No").toEqual(["1", null]);
    for (const [local, down] of [[sending(POLL_ID), false], [queued(POLL_ID), false], [NO_MARKS, true]] as const)
      expect([rowKeyAnswer(yesno(), local, down, YES), rowKeyAnswer(yesno(), local, down, NO)]).toEqual([null, null]);
  });

  // Every key the row answers is an answer of the item's own, enabled, on a row whose leading edge offers answers.
  it("aKeyAnswersOnlyWhereTheRowsSwipeOffersAnAnswer", () => {
    for (const name of ["c17-poll", "c17-poll-r6", "c17-positron", "c17-positron-r6", "c17-steward", "steward-ready", "steward-nix-ready", "clio-menu",
      "d3-permission", "permission-r8", "prose-yesno", "prose-yesno-chat", "declared-poll", "declared-poll-routine", "declared-menu", "notice-stall",
      "clio-notice", "page-held", "chat-discussion", "prose-chat", "prose-page", "answered", "withdrawn-pane", "history-decision"]) {
      const one = item(name);
      const offersAnswers = actions(one).leading.some((action) => action.type === "answer");
      const keys = [0, 1, 2, 3].map((index) => keyOf(one, choose(index))).concat([keyOf(one, YES), keyOf(one, NO)]).filter((key) => key !== null);
      if (!offersAnswers) expect(keys, name).toEqual([]);
      for (const key of keys) expect(one.options?.find((o) => o.key === key)?.enabled, name).toBe(true);
    }
    expect([0, 1, 2].map((index) => keyOf(item("declared-poll-routine"), choose(index)))).toEqual(["A", "B", "C"]);
  });
});
