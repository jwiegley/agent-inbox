// A series of Pi's question bridge on the item's screen and on its row (CC-246; John's J270 of 2026-12-23: "Each question
// should be its own card, and if that question is a poll-type question, then the buttons for that card should also appear
// in the inbox pane. As soon as I select one answer, it should move the card to the next question and the inbox entry to
// the next set of buttons. [...] There should only be one approach here."). hera serves it as a form (CC-245), and the
// screen's model asks it as it asks any form answered whole (formScreen.test.ts holds that). Here is what the bridge adds
// to a question: `Submit custom response`, `Skip this question` and `Answer with a note`, each of which keeps its answer
// and goes on, and at the last question sends; a question that only his words answer, whose box stands there at once; and
// the one write, the bridge's own.
//
// hera is scripted: the page is visible, she is heard, and the list holds the series, its copy as an event serves it,
// over the router's poll. Every word is made up.
import { describe, expect, it } from "vitest";
import type { AnswerBar } from "../../../src/core/item/answerBar";
import { ItemScreenModel } from "../../../src/core/item/screenModel";
import { digestOfItem } from "../../../src/core/digest";
import * as L from "../../../src/core/lines";
import { SETTLE_MS } from "../../../src/core/settle";
import { presentRow } from "../../../src/core/stream/row";
import { rowActions } from "../../../src/core/stream/rowActions";
import { rowVersion } from "../../../src/core/stream/rowWrites";
import { REST_MS } from "../../../src/core/stream/stillness";
import type { Direct } from "../../../src/core/wire/direct";
import { decodeHealth } from "../../../src/core/wire/health";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { formatWireTime } from "../../../src/core/wire/time";
import { settle } from "../../support/clock";
import { BRIDGE_ID, bridgeItem, bridgeQuestion, direct, GOAL_DRAFT, listed, SERIES, seriesItem, WARDEN, WARDEN_ASK } from "../../support/bridge";
import { refusal } from "../../support/pages";
import type { Answer as Scripted } from "../../support/scriptedFetch";
import { answerOf, bench, bodiesTo, change, COUNTS, gate, H, HEALTH, holdOf, live, POLL, sample, sentTo, wholeOf } from "../../support/session";
import type { Bench } from "../../support/session";

const ANSWER = answerOf(BRIDGE_ID), SUBMITTING = "Submitting answers \u00B7 ares-pipeline \u00B7 Undo";
// One question that takes several, with his words or a note beside them; one that only his words answer; one of one choice with a note.
const MIXED = direct("ask_user", [bridgeQuestion("Which of these?", ["Hammer", "Level", "Tape"], { allowMultiple: true, allowComment: true, allowSkip: true }),
  bridgeQuestion("Anything else?", [], { allowFreeform: true, allowSkip: true }), bridgeQuestion("Go on?", ["Yes", "No"], { allowComment: true })]);

interface Stage { b: Bench; whole: Item; row: Item; deps: ConstructorParameters<typeof ItemScreenModel>[2] }

// A page that is visible, hera heard, whose list holds the series `of` over the router's poll; hera serves it whole with the bridge's block.
async function staged(of: Direct | Item = SERIES): Promise<Stage> {
  const b = await bench();
  await live(b);
  const whole = { ...("spec" in of ? seriesItem(of) : of), since: formatWireTime(b.clock.now() - 1000) };
  whole.display_digest = (await digestOfItem(whole))!;
  const row = listed(whole), poll = sample(POLL, { context: null });
  b.f.on("GET", wholeOf(BRIDGE_ID), { status: 200, json: { item: JSON.parse(JSON.stringify(whole)) as Record<string, unknown> } });
  b.f.on("GET", wholeOf(POLL), { status: 200, json: { item: { ...poll, context: "THE POLL'S CONTEXT" } } });
  const items = [row, { ...poll, since: formatWireTime(b.clock.now() - 60_000) }];
  await b.session.changed(change({ items: items.map((one) => one.id), snapshots: items, counts: COUNTS, health: HEALTH, roster: [], serverTime: formatWireTime(b.clock.now()) }));
  await settle();
  const deps = { now: b.clock.now, timeZone: "UTC", size: () => "standard" as const, live: () => true, lastSyncedMs: () => b.clock.now(),
    setTimeout: b.clock.setTimeout, clearTimeout: b.clock.clearTimeout };
  return { b, whole, row, deps };
}

// A model on a new pass at the series, read whole, its first question past its settle time.
async function opened(s: Stage): Promise<ItemScreenModel> {
  const m = new ItemScreenModel(s.b.session, BRIDGE_ID, s.deps);
  m.refresh();
  await settle();
  await s.b.clock.advance(SETTLE_MS);
  return m;
}

function held(s: Stage): Scripted {
  return { status: 202, json: { hold_id: H, due_at: formatWireTime(s.b.clock.now() + 3000), op: "answer", target: BRIDGE_ID, answer_id: null, message_id: null, replayed: false,
    receipt: { state: "held", code: "form", text: SUBMITTING, at: formatWireTime(s.b.clock.now()) } } };
}

// What the view shows of the series: the item, the step's line, the question, and what stands in its bar's place.
function shows(m: ItemScreenModel): [string | null, string | null, string | null, string | null] {
  const view = m.view.get();
  return [view.id, view.screen?.content.step ?? null, view.screen?.content.question ?? null, view.opened];
}
function optionsBar(m: ItemScreenModel): Extract<AnswerBar, { type: "options" }> {
  const bar = m.view.get().screen?.bar;
  if (bar === undefined || bar.type !== "options") throw new Error("no options bar");
  return bar;
}
// What the bar offers beside its options, and which of them holds his answer.
const beside = (m: ItemScreenModel): unknown[] => [optionsBar(m).custom, optionsBar(m).skips, optionsBar(m).note, optionsBar(m).given];
const labels = (m: ItemScreenModel): string[] => optionsBar(m).buttons.map((button) => button.label);
const said = (m: ItemScreenModel): (string | null)[] => m.view.get().whole?.answers.map((row) => row.said) ?? [];
const writes = (s: Stage): unknown[] => bodiesTo(s.b.f, ANSWER).map((body) => body["form"]);
const rest = (s: Stage): Promise<void> => s.b.clock.advance(SETTLE_MS);
// The item as hera gives it back once its hold is dropped.
async function givenBack(s: Stage, m: ItemScreenModel): Promise<void> {
  s.b.f.on("DELETE", holdOf(H), { status: 200, json: { hold_id: H, state: "cancelled", op: "answer", target: BRIDGE_ID } });
  await s.b.session.changed(change({ items: [BRIDGE_ID], snapshots: [{ ...s.row, rev: s.row.rev + 1, seq: s.row.seq + 100, stream: null, state: "held" }] }));
  expect(await m.undo()).toEqual({ type: "undone" });
  await s.b.session.changed(change({ items: [BRIDGE_ID], snapshots: [{ ...s.row, rev: s.row.rev + 2, seq: s.row.seq + 101 }] }));
  m.refresh();
  await settle();
  await s.b.clock.advance(REST_MS);
}

describe("a series of Pi's question bridge on its screen", () => {
  it("isAskedOneQuestionAtATimeAndTheLastAnswerIsTheOneWrite", async () => {
    const s = await staged(), m = await opened(s), before = s.b.f.requests.length;
    expect([shows(m), labels(m), beside(m), optionsBar(m).reply?.enabled]).toEqual([[BRIDGE_ID, "Question 1 of 3", "Which colour?", null], ["Red", "Blue"], [true, true, undefined, undefined], false]);
    expect([m.view.get().screen?.content.context, m.view.get().whole]).toEqual(["Three things to settle", { question: 1, answers: [], sends: false }]);
    // Each press keeps its answer and shows the next question at once, with no request; what he answered is listed, each a way back.
    expect(await m.tapOption("2")).toBeNull();
    expect([shows(m), labels(m), said(m), m.view.get().waits]).toEqual([[BRIDGE_ID, "Question 2 of 3", "Which size?", null], ["Small", "Large", "Any"], ["Blue"], true]);
    await rest(s);
    expect(await m.tapOption("3")).toBeNull();
    await rest(s);
    expect([shows(m)[1], said(m), m.view.get().whole?.sends, s.b.f.requests.length - before]).toEqual(["Question 3 of 3", ["Blue", "Any"], true, 0]);
    // The last sends: the bridge's one write, under the hold, the screen going on to the next item at the press.
    s.b.f.on("POST", ANSWER, held(s));
    expect(await m.tapOption("1")).toEqual({ type: "held", holdId: H });
    expect(writes(s)).toEqual([{ v: 1, opening: SERIES.opening, answers: [{ choices: ["2"] }, { choices: ["3"] }, { choices: ["1"] }] }]);
    expect([m.view.get().id, s.b.session.flow.strip.get()?.text]).toEqual([POLL, SUBMITTING]);
    // His Undo gives it back at its last question with every answer of his, the last one's option drawn as his; and that question's answer sends it again.
    await givenBack(s, m);
    expect([shows(m)[1], said(m), optionsBar(m).buttons.map((button) => button.chosen)]).toEqual(["Question 3 of 3", ["Blue", "Any"], [true, false]]);
    expect(await m.tapOption("2")).toEqual({ type: "held", holdId: H });
    expect(writes(s).at(-1)).toEqual({ v: 1, opening: SERIES.opening, answers: [{ choices: ["2"] }, { choices: ["3"] }, { choices: ["2"] }] });
    m.close(); await settle();
  });

  // Opened from its row, the screen has the row's copy, which says every question and its options and lacks the bridge's block, until the item is
  // read whole: a round trip, in which a bridged question said `Answer at the terminal`. A series asks its question at once, as any form does,
  // and takes a press on an option; what the question allows beside its options comes with the block, after them, and begins no wait anew.
  it("itsQuestionStandsAtOnceBeforeItIsReadWholeAndTakesAPress", async () => {
    const s = await staged(), reading = gate(s.b.f, "GET", wholeOf(BRIDGE_ID), { status: 200, json: { item: JSON.parse(JSON.stringify(s.whole)) as Record<string, unknown> } });
    const m = new ItemScreenModel(s.b.session, BRIDGE_ID, s.deps);
    m.refresh();
    expect([shows(m), labels(m), beside(m)]).toEqual([[BRIDGE_ID, "Question 1 of 3", "Which colour?", null], ["Red", "Blue"], [undefined, undefined, undefined, undefined]]);
    await rest(s);
    expect(await m.tapOption("2")).toBeNull();
    expect([shows(m), labels(m), said(m)]).toEqual([[BRIDGE_ID, "Question 2 of 3", "Which size?", null], ["Small", "Large", "Any"], ["Blue"]]);
    await rest(s);
    reading.open();
    await settle();
    expect([shows(m), labels(m), beside(m), said(m), m.view.get().waits]).toEqual([[BRIDGE_ID, "Question 2 of 3", "Which size?", null], ["Small", "Large", "Any"], [true, true, undefined, undefined], ["Blue"], false]);
    m.close(); await settle();
  });

  // And so a question of several, whose boxes stand, and one that only his words answer, whose box comes with the block that says how much it takes.
  it("beforeItIsReadWholeAQuestionOfSeveralHasItsBoxesAndOneOfHisWordsNothingToPress", async () => {
    const s = await staged(MIXED), reading = gate(s.b.f, "GET", wholeOf(BRIDGE_ID), { status: 200, json: { item: JSON.parse(JSON.stringify(s.whole)) as Record<string, unknown> } });
    const m = new ItemScreenModel(s.b.session, BRIDGE_ID, s.deps);
    m.refresh();
    await rest(s);
    expect([shows(m)[1], optionsBar(m).several, m.toggleOption("2")]).toEqual(["Question 1 of 3", true, true]);
    expect(await m.submitChecked()).toBeNull();
    expect([shows(m), labels(m), beside(m), said(m)]).toEqual([[BRIDGE_ID, "Question 2 of 3", "Anything else?", null], [], [undefined, undefined, undefined, undefined], ["Level"]]);
    await rest(s);
    reading.open();
    await settle();
    expect([shows(m), beside(m)]).toEqual([[BRIDGE_ID, "Question 2 of 3", "Anything else?", "custom"], [true, true, undefined, undefined]]);
    m.close(); await settle();
  });

  // A series that begins with a question that only his words answer, and that he left half answered, opens at the question he comes to, and not at
  // the item's own, its first.
  it("beforeItIsReadWholeItStandsAtTheQuestionHeCameToWhateverItsFirstOffers", async () => {
    const s = await staged(direct("ask_user", [bridgeQuestion("Say why", [], { allowFreeform: true }), bridgeQuestion("Go on?", ["Yes", "No"])]));
    gate(s.b.f, "GET", wholeOf(BRIDGE_ID), { status: 200, json: {} });
    expect(s.b.session.forms.answer(s.whole, 1, { text: "As I said" })).toBe(true);
    const m = new ItemScreenModel(s.b.session, BRIDGE_ID, s.deps);
    m.refresh();
    expect([shows(m), labels(m), said(m)]).toEqual([[BRIDGE_ID, "Question 2 of 2", "Go on?", null], ["Yes", "No"], ["As I said"]]);
    m.close(); await settle();
  });

  it("aCustomResponseIsKeptInTheMiddleAndSentAtTheEnd", async () => {
    const s = await staged(), m = await opened(s);
    await m.tapOption("1");
    await rest(s);
    expect([m.openCustom(), shows(m)]).toEqual([true, [BRIDGE_ID, "Question 2 of 3", "Which size?", "custom"]]);
    m.enter([{ text: "Whatever fits.\nAsk Ada. " }]);
    // No words that the question does not take are kept; his own are, trimmed, and the next question shows with its own bar.
    expect([await m.sendCustom(""), await m.sendCustom(" padded "), shows(m)[1]]).toEqual([null, null, "Question 2 of 3"]);
    expect(await m.sendCustom("Whatever fits.\nAsk Ada.")).toBeNull();
    expect([shows(m), said(m), sentTo(s.b.f, "POST", ANSWER)]).toEqual([[BRIDGE_ID, "Question 3 of 3", "Which day?", null], ["Red", "Whatever fits.\nAsk Ada."], []]);
    // The box of the last question opens empty: what he entered at another is that one's. Its Send sends the series.
    await rest(s);
    expect([m.openCustom(), m.entered()]).toEqual([true, null]);
    s.b.f.on("POST", ANSWER, held(s));
    expect(await m.sendCustom("Any day but Sunday")).toEqual({ type: "held", holdId: H });
    expect(writes(s)).toEqual([{ v: 1, opening: SERIES.opening, answers: [{ choices: ["1"] }, { text: "Whatever fits.\nAsk Ada." }, { text: "Any day but Sunday" }] }]);
    // Given back by his Undo, the control that holds his answer is drawn so, and its box opens on his words.
    await givenBack(s, m);
    expect([shows(m)[1], shows(m)[3], beside(m), said(m)]).toEqual(["Question 3 of 3", null, [true, true, undefined, "custom"], ["Red", "Whatever fits.\nAsk Ada."]]);
    // And so where he comes back to the one in the middle: his words as he typed them. Cancel lets them go, and they are his answer still.
    expect([m.changeAnswer(2), shows(m)[1], beside(m)]).toEqual([true, "Question 2 of 3", [true, true, undefined, "custom"]]);
    await rest(s);
    expect([m.openCustom(), m.entered()]).toEqual([true, [{ text: "Whatever fits.\nAsk Ada. " }]]);
    expect([m.cancelOpened(), m.entered(), beside(m)[3]]).toEqual([true, null, "custom"]);
    m.close(); await settle();
  });

  it("aSkipIsKeptAndGoesOnAndAtTheLastQuestionSends", async () => {
    const s = await staged(), m = await opened(s);
    expect(await m.skipQuestion()).toBeNull();
    expect([shows(m)[1], said(m)]).toEqual(["Question 2 of 3", ["Skipped"]]);
    // The second click of a double click on it answers nothing of the question that came: at once, by the settle time; and past it, by its count.
    expect([await m.skipQuestion(), shows(m)[1]]).toEqual([null, "Question 2 of 3"]);
    await rest(s);
    expect([await m.skipQuestion(2), shows(m)[1], s.b.session.line.get()]).toEqual([null, "Question 2 of 3", L.notTaken]);
    await m.tapOption("1");
    await rest(s);
    s.b.f.on("POST", ANSWER, held(s));
    expect(await m.skipQuestion()).toEqual({ type: "held", holdId: H });
    expect(writes(s)).toEqual([{ v: 1, opening: SERIES.opening, answers: [{ skip: true }, { choices: ["1"] }, { skip: true }] }]);
    await givenBack(s, m);
    expect([shows(m)[1], beside(m), said(m)]).toEqual(["Question 3 of 3", [true, true, undefined, "skip"], ["Skipped", "Small"]]);
    m.close(); await settle();
  });

  it("aQuestionOfSeveralHasItsBoxesAndWhatItAllowsBesideThemAndOneOfHisWordsHasItsBoxAtOnce", async () => {
    const s = await staged(MIXED), m = await opened(s);
    expect([shows(m), optionsBar(m).several, beside(m)]).toEqual([[BRIDGE_ID, "Question 1 of 3", "Which of these?", null], true, [undefined, true, true, undefined]]);
    // Its boxes and their Next, as any question's of several.
    expect([m.toggleOption("1"), m.toggleOption("3")]).toEqual([true, true]);
    expect(await m.submitChecked()).toBeNull();
    // The next has no option: the box of his words stands there at once, with nothing to go back to under it, and a skip where it allows one.
    expect([shows(m), said(m), labels(m), beside(m)]).toEqual([[BRIDGE_ID, "Question 2 of 3", "Anything else?", "custom"], ["Hammer, Tape"], [], [true, true, undefined, undefined]]);
    expect([m.cancelOpened(), m.shutOpened(), shows(m)[3]]).toEqual([false, false, "custom"]);
    // While it waits its settle time neither answers it.
    expect([await m.sendCustom("A lamp"), await m.skipQuestion(), shows(m)[1]]).toEqual([null, null, "Question 2 of 3"]);
    await rest(s);
    m.enter([{ text: "A lamp" }]);
    expect(await m.sendCustom("A lamp")).toBeNull();
    // The last takes a note beside a choice: the note's editor, whose Send sends the series here.
    await rest(s);
    expect([shows(m), beside(m), m.openEditor(), shows(m)[3]]).toEqual([[BRIDGE_ID, "Question 3 of 3", "Go on?", null], [undefined, undefined, true, undefined], true, "note"]);
    s.b.f.on("POST", ANSWER, held(s));
    expect(await m.submitDirect(m.view.get().shown!, [{ choices: ["2"], comment: "Not yet" }])).toEqual({ type: "held", holdId: H });
    expect(writes(s)).toEqual([{ v: 1, opening: MIXED.opening, answers: [{ choices: ["1", "3"] }, { text: "A lamp" }, { choices: ["2"], comment: "Not yet" }] }]);
    // Given back: his choice is drawn as his, and so is the control of its note, whose editor opens on both. At the box of his words his words stand.
    await givenBack(s, m);
    expect([optionsBar(m).buttons.map((button) => button.chosen), beside(m), said(m)]).toEqual([[false, true], [undefined, undefined, true, "note"], ["Hammer, Tape", "A lamp"]]);
    expect([m.changeAnswer(2), shows(m)[3], m.entered()]).toEqual([true, "custom", [{ text: "A lamp" }]]);
    await rest(s);
    expect(await m.skipQuestion()).toBeNull();
    expect(said(m)).toEqual(["Hammer, Tape", "Skipped"]);
    // And a question of several comes back with his boxes as he had them.
    await rest(s);
    expect([m.changeAnswer(1), s.b.session.checks.checked(m.view.get().screen!.item)]).toEqual([true, ["1", "3"]]);
    m.close(); await settle();
  });

  // What pi-ask-user asks by default where it takes several: his own words beside the boxes. They go together, as the bridge takes them.
  it("theBoxesHeCheckedGoAlongWithHisOwnWords", async () => {
    const tools = bridgeQuestion("Which of these?", ["Hammer", "Level", "Tape"], { allowMultiple: true, allowFreeform: true });
    const s = await staged(direct("ask_user", [tools, bridgeQuestion("Go on?", ["Yes", "No"])])), m = await opened(s);
    expect([m.toggleOption("1"), m.toggleOption("3"), m.openCustom()]).toEqual([true, true, true]);
    m.enter([{ text: "And nails." }]);
    expect(await m.sendCustom("And nails.")).toBeNull();
    expect([shows(m)[1], said(m)]).toEqual(["Question 2 of 2", ["Hammer, Tape \u00B7 And nails."]]);
    // He goes back to it: his boxes as he had them, the control of his words drawn as his, and his words in its box.
    await rest(s);
    expect([m.changeAnswer(1), s.b.session.checks.checked(m.view.get().screen!.item), beside(m)]).toEqual([true, ["1", "3"], [true, undefined, undefined, "custom"]]);
    await rest(s);
    expect([m.openCustom(), m.entered()?.[0]?.text]).toEqual([true, "And nails."]);
    // With no box checked his words are the whole answer, as on a question of one choice.
    expect(m.shutOpened()).toBe(true);
    await rest(s);
    expect([m.toggleOption("1"), m.toggleOption("3"), m.openCustom()]).toEqual([true, true, true]);
    await rest(s);
    expect([await m.sendCustom("None of them."), said(m)]).toEqual([null, ["None of them."]]);
    await rest(s);
    expect([m.changeAnswer(1), m.toggleOption("2")]).toEqual([true, false]);
    await rest(s);
    expect([m.toggleOption("2"), m.openCustom(), await m.sendCustom("And glue.")]).toEqual([true, true, null]);
    await rest(s);
    s.b.f.on("POST", ANSWER, held(s));
    expect(await m.tapOption("1")).toEqual({ type: "held", holdId: H });
    expect(writes(s)).toEqual([{ v: 1, opening: SERIES.opening, answers: [{ choices: ["2"], text: "And glue." }, { choices: ["1"] }] }]);
    m.close(); await settle();
  });

  // The box of the next question's words stands where this one's stood: the second click of a slow double click on Next would send what he had begun there.
  it("aLaterClickOnNextInTheBoxOfHisWordsAnswersNothingOfTheQuestionThatCame", async () => {
    const words = (ask: string) => bridgeQuestion(ask, [], { allowFreeform: true });
    const s = await staged(direct("ask_user", [words("Why?"), words("And then?")])), m = await opened(s);
    m.enter([{ text: "As before" }]);
    expect(await m.sendCustom("As before")).toBeNull();
    await rest(s);
    m.enter([{ text: "A draft he has not fin" }]);
    expect([m.changeAnswer(1), shows(m)[1]]).toEqual([true, "Question 1 of 2"]);
    await rest(s);
    expect([await m.sendCustom("As before"), shows(m)[1], m.entered()]).toEqual([null, "Question 2 of 2", [{ text: "A draft he has not fin" }]]);
    await rest(s);
    expect([await m.sendCustom("A draft he has not fin", 2), shows(m)[1], s.b.session.line.get(), sentTo(s.b.f, "POST", ANSWER)]).toEqual([null, "Question 2 of 2", L.notTaken, []]);
    // His next press is his answer to that line.
    s.b.f.on("POST", ANSWER, held(s));
    expect(await m.sendCustom("Then we go on", 2)).toEqual({ type: "held", holdId: H });
    m.close(); await settle();
  });

  it("aNoteBesideAChoiceIsKeptInTheMiddleAndTheNextQuestionHasItsOwnBar", async () => {
    const s = await staged(MIXED), m = await opened(s);
    expect([m.openEditor(), shows(m)[3]]).toEqual([true, "note"]);
    m.enter([{ choices: ["2", "3"], comment: "The old ones" }]);
    // While the editor stands no option of the bar answers, nor a box of it.
    expect([await m.submitDirect(m.view.get().shown!, [{ choices: [] }]), shows(m)[1]]).toEqual([null, "Question 1 of 3"]);
    expect(await m.submitDirect(m.view.get().shown!, [{ choices: ["2", "3"], comment: "The old ones" }])).toBeNull();
    expect([shows(m), said(m), sentTo(s.b.f, "POST", ANSWER)]).toEqual([[BRIDGE_ID, "Question 2 of 3", "Anything else?", "custom"], ["Level, Tape \u00B7 The old ones"], []]);
    m.close(); await settle();
  });

  it("whatHeTypedAndAnsweredStandsThroughAStepAwayAndALostHost", async () => {
    const s = await staged(), m = await opened(s);
    await m.tapOption("2");
    await rest(s);
    m.openCustom();
    m.enter([{ text: "Between the two" }]);
    m.skip();
    expect(m.view.get().id).toBe(POLL);
    await rest(s);
    m.previous();
    await rest(s);
    // At the question he left, its bar first, as at every coming of the screen to an item; the box opens on his words.
    expect([shows(m), said(m), m.openCustom(), m.entered()]).toEqual([[BRIDGE_ID, "Question 2 of 3", "Which size?", null], ["Blue"], true, [{ text: "Between the two" }]]);
    // A host lost for a moment closes no box.
    const hosts = (reachable: boolean) => change({ health: decodeHealth(parseJson(JSON.stringify({ hosts: [
      { host: s.whole.asker.host, reachable, since: "2026-11-07T22:10:00.000Z", open_items: 3, blocking_items: 2 }] }))) });
    await s.b.session.changed(hosts(false)); m.refresh();
    expect(m.view.get().screen?.bar.type).toBe("unreachable");
    await s.b.session.changed(hosts(true)); m.refresh();
    await s.b.clock.advance(REST_MS);
    expect([shows(m), m.entered()]).toEqual([[BRIDGE_ID, "Question 2 of 3", "Which size?", "custom"], [{ text: "Between the two" }]]);
    m.close(); await settle();
  });

  it("aRefusalThatNamesNoQuestionLeavesHisAnswersAndTheSeriesWhole", async () => {
    const s = await staged(), m = await opened(s);
    for (const key of ["1", "2"]) {
      await m.tapOption(key);
      await rest(s);
    }
    s.b.f.on("POST", ANSWER, { status: 400, json: refusal("malformed", "Could not read the request.") });
    expect((await m.tapOption("1"))?.type).toBe("refused");
    m.refresh();
    expect([s.b.session.forms.whole(s.row)?.length, s.b.session.local.get().stepwise]).toEqual([3, undefined]);
    m.close(); await settle();
  });

  it("aPositronSeriesIsAskedOnceItIsReadWholeAndAPurgeTakesHisAnswersAndHisWords", async () => {
    const s = await staged(seriesItem(SERIES, "routine", { positron: true })), m = await opened(s);
    await m.tapOption("2");
    await rest(s);
    m.openCustom();
    m.enter([{ text: "Between the two" }]);
    expect([shows(m)[1], s.b.session.forms.any()]).toEqual(["Question 2 of 3", true]);
    s.b.session.purge();
    m.refresh();
    expect([m.view.get().whole, s.b.session.forms.any(), s.b.session.forms.entered(s.whole)]).toEqual([null, false, null]);
    m.close(); await settle();
  });

  // hera serves a bridged question of one that takes several, or only his words, as a form of that one question (CC-245): it is asked the same
  // way, and says no `Question 1 of 1`.
  it("aFormOfOneQuestionIsAskedTheSameWayAndSaysNoStep", async () => {
    const one = await staged(direct("ask_user", [bridgeQuestion("Say why", [], { allowFreeform: true })])), words = await opened(one);
    expect([shows(words), words.view.get().whole]).toEqual([[BRIDGE_ID, null, "Say why", "custom"], { question: 1, answers: [], sends: true }]);
    one.b.f.on("POST", ANSWER, held(one));
    expect(await words.sendCustom("As I said")).toEqual({ type: "held", holdId: H });
    expect(writes(one)).toEqual([{ v: 1, opening: SERIES.opening, answers: [{ text: "As I said" }] }]);
    words.close(); await settle();
    const two = await staged(direct("ask_user", [bridgeQuestion("Which of these?", ["Hammer", "Level"], { allowMultiple: true, allowFreeform: true })])), boxes = await opened(two);
    expect([shows(boxes), optionsBar(boxes).several, beside(boxes)]).toEqual([[BRIDGE_ID, null, "Which of these?", null], true, [true, undefined, undefined, undefined]]);
    boxes.toggleOption("2");
    two.b.f.on("POST", ANSWER, held(two));
    expect(await boxes.submitChecked()).toEqual({ type: "held", holdId: H });
    expect(writes(two)).toEqual([{ v: 1, opening: SERIES.opening, answers: [{ choices: ["2"] }] }]);
    expect(presentRow(two.row, two.b.session.local.get(), two.b.clock.now(), "UTC").marks.map((mark) => mark.kind)).not.toContain("step");
    boxes.close(); await settle();
  });

  // hera makes a form of every series since CC-245, whose questions are the block's own. One with no form, or whose form says another question, is asked
  // by no screen of the page: it says where to answer it, and nothing can be sent. The row of one with no form has no button; the other's copy lacks the
  // block, and what is pressed there is judged once the item has been read whole (`answerForm`).
  it("aSeriesThatCannotBeAskedAQuestionAtATimeSaysWhereToAnswerIt", async () => {
    const form = seriesItem(SERIES).form!, other = { ...form, questions: form.questions!.map((one, at) => (at === 1 ? { ...one, ask: "Which other size?" } : one)) };
    for (const of of [bridgeItem(SERIES), seriesItem(SERIES, "routine", { form: other })]) {
      const s = await staged(of), m = await opened(s);
      expect(m.view.get().screen!.bar).toEqual({ type: "needsPane", reason: "Answer at the terminal." });
      if (s.whole.form === null) expect(rowActions(s.row, s.b.session.local.get(), true, false).options).toEqual([]);
      expect(await m.submitDirect(m.view.get().shown!, [{ choices: ["1"] }, { skip: true }, { text: "Friday" }])).toBeNull();
      expect(writes(s)).toEqual([]);
      m.close(); await settle();
    }
  });
});

// And a question of ONE (the coordinator's word of 2026-12-23, on what CC-246 measured: `Answer at the terminal`, with `Terminal view` and `Not a
// question`, stood on every bridged question he opened from its row until it was read whole): it is asked at once off the row's copy too. But a
// routine one alone: what a risky or protected one decides, pi-warden's command above all, comes with the read, and no button of it is live before.
describe("a question of one of Pi's question bridge, opened from its row before it is read whole", () => {
  // The model on the item, its read held back until `open`.
  async function opening(of: Item): Promise<{ s: Stage; m: ItemScreenModel; open: () => Promise<void> }> {
    const s = await staged(of), reading = gate(s.b.f, "GET", wholeOf(BRIDGE_ID), { status: 200, json: { item: JSON.parse(JSON.stringify(s.whole)) as Record<string, unknown> } });
    const m = new ItemScreenModel(s.b.session, BRIDGE_ID, s.deps);
    m.refresh();
    return { s, m, open: async () => { reading.open(); await settle(); } };
  }
  const PICK = direct("ask_user", [bridgeQuestion("Pick a sample", ["Alpha", "Beta"], { allowFreeform: true, allowComment: true })]);

  it("aRoutineOneIsAskedAtOnceAndWhatItAllowsBesideItsOptionsComesWithTheReadBeginningNoWait", async () => {
    const { s, m, open } = await opening(bridgeItem(PICK));
    expect([shows(m), labels(m), beside(m)]).toEqual([[BRIDGE_ID, null, "Pick a sample", null], ["Alpha", "Beta"], [undefined, undefined, undefined, undefined]]);
    await rest(s);
    await open();
    expect([shows(m), labels(m), beside(m), m.view.get().waits]).toEqual([[BRIDGE_ID, null, "Pick a sample", null], ["Alpha", "Beta"], [true, undefined, true, undefined], false]);
    m.close(); await settle();
  });

  it("aPressBeforeTheReadIsHisAnswerOfTheCopyReadWholeAndTheScreenGoesOnAtIt", async () => {
    const { s, m, open } = await opening(bridgeItem(PICK));
    await rest(s);
    s.b.f.on("POST", ANSWER, held(s));
    const answering = m.tapOption("2");
    await settle();
    expect(sentTo(s.b.f, "POST", ANSWER)).toEqual([]);
    await open();
    expect(await answering).toEqual({ type: "held", holdId: H });
    expect(bodiesTo(s.b.f, ANSWER)).toMatchObject([{ choice: "2", path: "screen", display_digest: s.whole.display_digest }]);
    expect(m.view.get().id).toBe(POLL);
    m.close(); await settle();
  });

  it("aRiskyOrProtectedOneWaitsForItsReadWithNoButtonOfItLive", async () => {
    for (const [name, of, ask] of [["pi-warden's", bridgeItem(WARDEN, "protected"), WARDEN_ASK], ["a goal draft", bridgeItem(GOAL_DRAFT, "risky"), "Review goal draft"], ["a protected question", bridgeItem(PICK, "protected"), "Pick a sample"],
      ["one of several choices", seriesItem(direct("ask_user", [bridgeQuestion("Which may go?", ["This", "That"], { allowMultiple: true })]), "protected"), "Which may go?"]] as const) {
      const { s, m, open } = await opening(of);
      await rest(s);
      expect([m.view.get().screen?.bar, m.view.get().whole, m.view.get().screen?.content.question], name).toEqual([{ type: "needsPane", reason: L.answerInThePane }, null, ask]);
      expect([await m.tapOption("1"), m.toggleOption("1"), await m.key({ type: "choose", index: 0 }), m.view.get().armedKey], name).toEqual([null, false, null, null]);
      await open();
      // Its options come with what they decide, and wait their settle time from their coming.
      expect([optionsBar(m).armed, m.view.get().waits, sentTo(s.b.f, "POST", ANSWER)], name).toEqual([true, true, []]);
      m.close(); await settle();
    }
  });

  // A question of one that takes several choices, or his words alone, is a form of that one (CC-245), whose first press sends: by the same rule.
  it("aRoutineFormOfOneQuestionIsAskedAtOnceToo", async () => {
    const { s, m, open } = await opening(seriesItem(direct("ask_user", [bridgeQuestion("Which of these?", ["Hammer", "Level"], { allowMultiple: true, allowFreeform: true })])));
    await rest(s);
    expect([shows(m), optionsBar(m).several, m.toggleOption("2"), m.view.get().whole?.sends]).toEqual([[BRIDGE_ID, null, "Which of these?", null], true, true, true]);
    await open();
    expect([beside(m), s.b.session.checks.checked(m.view.get().screen!.item)]).toEqual([[true, undefined, undefined, undefined], ["2"]]);
    m.close(); await settle();
  });
});

describe("a series of Pi's question bridge on its row", () => {
  // The row as the list draws it: its line, its step's mark and its buttons, by the session's own answers.
  function row(s: Stage): [string | null, string[], [string, number | undefined, boolean][]] {
    const local = s.b.session.local.get(), drawn = presentRow(s.row, local, s.b.clock.now(), "UTC");
    return [drawn.line, drawn.marks.flatMap((mark) => (mark.kind === "step" ? [mark.text] : [])),
      rowActions(s.row, local, true, false).options.flatMap((action) => (action.type === "answer" ? [[action.label, action.question, action.whole === true] as [string, number | undefined, boolean]] : []))];
  }

  it("asksItsQuestionsOneAfterAnotherAndTheLastPressReadsItWholeAndSends", async () => {
    const s = await staged(), forms = s.b.session.forms, before = s.b.f.requests.length;
    expect(row(s)).toEqual(["Which colour?", ["Question 1 of 3"], [["Red", 1, false], ["Blue", 1, false]]]);
    forms.choose(s.row, 1, "2");
    expect(row(s)).toEqual(["Which size?", ["Question 2 of 3"], [["Small", 2, false], ["Large", 2, false], ["Any", 2, false]]]);
    forms.choose(s.row, 2, "3");
    expect(row(s)).toEqual(["Which day?", ["Question 3 of 3"], [["Monday", 3, true], ["Friday", 3, true]]]);
    expect(s.b.f.requests.length - before).toBe(0);
    forms.choose(s.row, 3, "1");
    s.b.f.on("POST", ANSWER, held(s));
    expect(await s.b.session.submitForm(rowVersion(s.row))).toEqual({ type: "held", holdId: H });
    expect(s.b.f.requests.slice(before).map((one) => one.method + " " + one.path)).toEqual(["GET " + wholeOf(BRIDGE_ID), "POST " + ANSWER]);
    expect(writes(s)).toEqual([{ v: 1, opening: SERIES.opening, answers: [{ choices: ["2"] }, { choices: ["3"] }, { choices: ["1"] }] }]);
    await settle();
  });

  it("followsHisAnswersOnTheScreenAndTheScreenHisPressesOnTheRow", async () => {
    const s = await staged(), m = await opened(s);
    m.openCustom();
    await m.sendCustom("Teal, or\ngreen");
    expect(row(s)[0]).toBe("Which size?");
    await rest(s);
    s.b.session.forms.choose(s.row, 2, "1");
    expect([shows(m)[1], said(m), row(s)[2]]).toEqual(["Question 3 of 3", ["Teal, or\ngreen", "Small"], [["Monday", 3, true], ["Friday", 3, true]]]);
    s.b.session.forms.choose(s.row, 3, "2");
    s.b.f.on("POST", ANSWER, held(s));
    expect(await s.b.session.submitForm(rowVersion(s.row))).toEqual({ type: "held", holdId: H });
    expect(writes(s)).toEqual([{ v: 1, opening: SERIES.opening, answers: [{ text: "Teal, or\ngreen" }, { choices: ["1"] }, { choices: ["2"] }] }]);
    m.close(); await settle();
  });

  it("atAQuestionThatNoTapAnswersItHasNoButtonAndOpensThere", async () => {
    const s = await staged(MIXED);
    expect(row(s)).toEqual(["Which of these?", ["Question 1 of 3"], []]);
    s.b.session.forms.answer(s.whole, 1, { skip: true });
    expect(row(s)).toEqual(["Anything else?", ["Question 2 of 3"], []]);
    s.b.session.forms.answer(s.whole, 2, { text: "A lamp" });
    expect(row(s)).toEqual(["Go on?", ["Question 3 of 3"], [["Yes", 3, true], ["No", 3, true]]]);
    await settle();
  });
});
