// A form answered whole on the item's screen (C8.30; J221, the owner's
// choice of 2026-12-14: "The page gets all of a form's questions up front:
// you tap through them with no wait, and one Submit sends them all in the
// background while you go on to the next item, with one Undo for the whole
// form"): the screen's model asks the questions itself, keeps each answer in
// the session's memory and shows the next at once, with no request, listing
// under each what he has answered of the others; and his answer to the last
// question without one is the one write, from which the screen goes on at
// the press. There is no review (J255, John, 2026-12-21: "I don't even want a
// "Review" button on any of these multi-question forms. Click Send should
// send, never ask me whether I want to submit the questions I just
// selected").
//
// The forms are the gateway's own, from its vector file. hera is scripted: a
// case's page is visible, she is heard, and the list holds the form over one
// other row, the router's poll, which a move of the screen comes to. Every
// character outside ASCII is written as its escape.
import { describe, expect, it } from "vitest";
import type { AnswerBar } from "../../../src/core/item/answerBar";
import { ItemOver } from "../../../src/core/item/over";
import { ItemScreenModel, formPlace, sheetStands } from "../../../src/core/item/screenModel";
import type { ItemView } from "../../../src/core/item/screenModel";
import { formWords } from "../../../src/core/item/sheets";
import { stepItem } from "../../../src/core/item/wholeForm";
import * as L from "../../../src/core/lines";
import { SETTLE_MS } from "../../../src/core/settle";
import { presentRow } from "../../../src/core/stream/row";
import { rowActions } from "../../../src/core/stream/rowActions";
import { rowVersion } from "../../../src/core/stream/rowWrites";
import { REST_MS } from "../../../src/core/stream/stillness";
import { decodeHealth } from "../../../src/core/wire/health";
import { parseJson } from "../../../src/core/wire/json";
import { STORES } from "../../../src/core/store/db";
import { decodeItem } from "../../../src/core/wire/item";
import type { Form, Item } from "../../../src/core/wire/item";
import type { JsonObject } from "../../../src/core/wire/json";
import { formatWireTime, parseWireTime } from "../../../src/core/wire/time";
import { TestClock, settle } from "../../support/clock";
import { formItem, formVector, fourQuestionDocument, fourQuestionForm, GATE_ASK, questionWords } from "../../support/formVectors";
import type { VectorName } from "../../support/formVectors";
import { refusal } from "../../support/pages";
import type { Answer as Scripted } from "../../support/scriptedFetch";
import { CONNECTION, COUNTS, DEVICE, H, HEALTH, POLL, answerOf, bench, bodiesTo, change, holdOf, live, logged, recordsOf, sample, sentTo, wholeOf } from "../../support/session";
import type { Bench } from "../../support/session";

const SUBMITTING = "Submitting answers \u00B7 shed-notes \u00B7 Undo";
const PAINT = "Which paint for the garden shed?", TOOLS = "Which tools go in the crate?", SHELF = "Which shelf takes the jars?";
const WORDS = "The top one, by the window";

// The moment the vector's writes were given at, which the clock stands at.
function givenAt(): number {
  const at = parseWireTime(String(formVector("claude").write?.["given_at"]));
  if (at === null) throw new Error("the vector's write has no time");
  return at;
}

// The item `of` as `GET /v1/items/<id>` serves it.
function served(of: Item | Record<string, unknown>): Scripted {
  return { status: 200, json: { item: JSON.parse(JSON.stringify(of)) as Record<string, unknown> } };
}

// What a case stands on: the page, the form as the stream holds it, and a model's own dependencies.
interface Stage { b: Bench; form: Item; path: string; deps: ConstructorParameters<typeof ItemScreenModel>[2] }

// A page that is visible, hera heard, whose list holds `given`, the form of the vector `name` as an event serves it unless another is handed
// in, over the router's poll; hera serves the form whole as `whole`, the vector's own unless given.
async function staged(name: VectorName = "claude", on: { given?: Item; whole?: Item | Record<string, unknown> } = {}): Promise<Stage> {
  const b = await bench({ clock: new TestClock(givenAt()) });
  await live(b);
  const form = on.given ?? formItem(name, "event");
  const poll = sample(POLL, { context: null });
  b.f.on("GET", wholeOf(form.id), served(on.whole ?? formVector(name).whole));
  b.f.on("GET", wholeOf(POLL), served({ ...poll, context: "THE POLL'S CONTEXT" }));
  // The form is the newer of the two, and so the list's top row.
  const items = [{ ...form, since: formatWireTime(b.clock.now() - 1000) }, { ...poll, since: formatWireTime(b.clock.now() - 60_000) }];
  await b.session.changed(change({ items: items.map((one) => one.id), snapshots: items, counts: COUNTS, health: HEALTH, roster: [], serverTime: formatWireTime(b.clock.now()) }));
  await settle();
  const deps = { now: b.clock.now, timeZone: "UTC", size: () => "standard" as const, live: () => state.live, lastSyncedMs: () => b.clock.now(),
    setTimeout: b.clock.setTimeout, clearTimeout: b.clock.clearTimeout };
  return { b, form: items[0] ?? form, path: answerOf(form.id), deps };
}

// Whether hera is heard, as a model's dependencies say it: a case that takes her away says so here and to the session.
const state = { live: true };

// A model on a new pass at the form, read whole, whose first question has stood for the settle time.
async function opened(s: Stage): Promise<ItemScreenModel> {
  state.live = true;
  const m = new ItemScreenModel(s.b.session, s.form.id, s.deps);
  m.refresh();
  await settle();
  await s.b.clock.advance(SETTLE_MS);
  return m;
}

// What the view shows of the form: the item, the step's line, the question, the bar's kind, and where the form stands.
function shows(m: ItemScreenModel): [string | null, string | null, string | null, string | undefined, string | null] {
  const view = m.view.get();
  return [view.id, view.screen?.content.step ?? null, view.screen?.content.question ?? null, view.screen?.bar.type, formPlace(view)];
}

// The labels of the bar's option buttons.
function labels(m: ItemScreenModel): string[] {
  const bar = m.view.get().screen?.bar;
  return bar !== undefined && bar.type === "options" ? bar.buttons.map((button) => button.label) : [];
}

// The options bar on screen.
function optionsBar(m: ItemScreenModel): Extract<AnswerBar, { type: "options" }> {
  const bar = m.view.get().screen?.bar;
  if (bar === undefined || bar.type !== "options") throw new Error("no options bar");
  return bar;
}

// The keys of the options drawn as his, on the bar and in the sheet of every option: his kept choice for the question on screen.
function chosen(m: ItemScreenModel): string[] {
  const bar = optionsBar(m);
  return [...new Set([...bar.buttons, ...(bar.moreSheet ?? [])].filter((button) => button.chosen === true).map((button) => button.key))];
}

// The claude form of the vector file as an event serves it (`event`) or as hera serves it whole (`whole`), its second question, the tools,
// risky: the shelf, the last, is routine itself, and the one write that answers them is risky (riskOfAnswers).
function riskyTools(served: "event" | "whole"): JsonObject {
  const document = structuredClone(formVector("claude")[served]);
  const form = document["form"] as { questions: JsonObject[] };
  form.questions[1] = { ...form.questions[1], risk: "risky" };
  return document;
}

// The answers of each write of the form hera was sent, in order.
function answersSent(s: Stage): unknown[] {
  return bodiesTo(s.b.f, s.path).map((body) => (body["form"] as { answers: unknown }).answers);
}

// He answers the claude form's first two questions on its screen, the second paint and the first and third tools, and the
// screen stands at the last, the shelf, whose answer sends the form (J255), its controls past their settle time.
async function answeredTwo(s: Stage, m: ItemScreenModel): Promise<void> {
  await m.tapOption("2");
  await s.b.clock.advance(SETTLE_MS);
  m.toggleOption("1");
  m.toggleOption("3");
  await m.submitChecked();
  await s.b.clock.advance(SETTLE_MS);
  expect([shows(m)[1], m.view.get().whole?.sends]).toEqual(["Question 3 of 3", true]);
}

// hera's 202 for the form's write, held 3 s.
function held(s: Stage): Scripted {
  return { status: 202, json: { hold_id: H, due_at: formatWireTime(s.b.clock.now() + 3000), op: "answer", target: s.form.id, answer_id: null, message_id: null, replayed: false,
    receipt: { state: "held", code: "form", text: SUBMITTING, at: formatWireTime(s.b.clock.now()) } } };
}

// The form as hera serves it at `stateNow` with the app's answer `answerId` at `receipt`, in the stream or out of it.
function withAnswer(s: Stage, rev: number, stateNow: string, stream: string | null, answerId: string, receipt: { state: string; code: string | null; text: string }): Item {
  return { ...s.form, rev, seq: s.form.seq + rev, state: stateNow, stream,
    answer: { answer_id: answerId, by: "app", device_id: DEVICE, via: null, path: "screen", choice: null, choices: null, condition: null, text: null,
      given_at: formatWireTime(s.b.clock.now()), hold_id: stateNow === "held" ? H : null, due_at: null, receipt: { ...receipt, at: formatWireTime(s.b.clock.now()) }, decision: null } };
}

describe("the form's questions, asked by its screen (the brief's point 3; the design, 4)", () => {
  it("eachAnswerIsKeptAndTheNextQuestionShowsAtOnceWithNoRequest", async () => {
    const s = await staged(), m = await opened(s);
    // The first question, drawn as a step is: its line, its words, its options, and its own context, with no list of answers.
    expect(shows(m)).toEqual([s.form.id, "Question 1 of 3", PAINT, "options", "1"]);
    expect(labels(m)).toEqual(["Moss green", "Barn red", "Slate grey"]);
    const first = m.view.get();
    expect([first.screen?.content.context, first.screen?.content.context?.includes("All 3 questions"), first.whole, first.waits]).toEqual(
      [formItem("claude", "whole").form?.questions?.[0]?.context, false, { question: 1, answers: [], sends: false }, false]);
    // What a write would carry is the item's own version, at the step hera has it at: the question's item is drawn and never answered.
    expect([first.shown?.item.form?.step, first.shown?.item.form?.questions?.length, first.screen?.item.form?.questions]).toEqual([1, 3, null]);
    const before = s.b.f.requests.length;
    // A tap: no result, nothing sent, and the second question is on screen in the same turn, its controls waiting.
    expect(await m.tapOption("2")).toBeNull();
    expect(shows(m)).toEqual([s.form.id, "Question 2 of 3", TOOLS, "options", "2"]);
    expect([optionsBar(m).several, m.view.get().waits, s.b.f.requests.length - before, s.b.session.flow.strip.get(), [...s.b.session.local.get().sending]])
      .toEqual([true, true, 0, null, []]);
    // Under it, what he has answered of the others: his paint, a way back to its question.
    expect(m.view.get().whole).toEqual({ question: 2, answers: [{ number: 1, ask: PAINT, said: "Barn red", his: true }], sends: false });
    // The boxes of a question that takes several, and their Next.
    await s.b.clock.advance(SETTLE_MS);
    expect([m.toggleOption("1"), m.toggleOption("3"), s.b.session.checks.checked(m.view.get().screen!.item)]).toEqual([true, true, ["1", "3"]]);
    expect(await m.submitChecked()).toBeNull();
    expect(shows(m)).toEqual([s.form.id, "Question 3 of 3", SHELF, "options", "3"]);
    // The third takes one option or his words: its Reply is a typed answer's. It is the last, and his answer to it sends the form (J255):
    // there is no review, and no Submit answers; it is drawn as a question, with his two answers under it.
    expect([optionsBar(m).reply, optionsBar(m).moreSheet?.length, labels(m).includes("Submit answers"), "submit" in optionsBar(m), optionsBar(m).armed])
      .toEqual([{ title: L.reply, enabled: true }, 10, false, false, false]);
    expect(m.view.get().whole).toEqual({ question: 3, sends: true, answers: [{ number: 1, ask: PAINT, said: "Barn red", his: true },
      { number: 2, ask: TOOLS, said: "Hammer, Tape measure", his: true }] });
    // Through all of it nothing was sent, and nothing asked of hera.
    expect([s.b.f.requests.length - before, sentTo(s.b.f, "POST", s.path)]).toEqual([0, []]);
    m.close(); await settle();
  });

  // The design's review focus 5.
  it("aDoubleTapAnswersOneQuestionAndNeverTheOneThatComes", async () => {
    const s = await staged(), m = await opened(s);
    await m.tapOption("1");
    // The second tap lands where the first question's option stood, on the second question: a box there, and its Next. Neither is taken.
    expect([m.toggleOption("1"), await m.tapOption("1"), await m.submitChecked(), await m.key({ type: "choose", index: 0 }), m.answerWords("words")]).toEqual(
      [false, null, null, null, L.notTaken]);
    expect([shows(m)[1], s.b.session.checks.checked(m.view.get().screen!.item), s.b.session.forms.stand(s.form)?.answers.size]).toEqual(["Question 2 of 3", [], 1]);
    await s.b.clock.advance(SETTLE_MS - 1);
    expect([m.view.get().waits, m.toggleOption("1")]).toEqual([true, false]);
    await s.b.clock.advance(1);
    expect([m.view.get().waits, m.toggleOption("1")]).toEqual([false, true]);
    // And a double tap on the Next of the question before the last (J255): the last question comes at the first, and its answer would
    // send the form; the second tap, on its option, its typed answer, its key or an answer listed under it, sends nothing and keeps nothing.
    await m.submitChecked();
    expect([shows(m)[1], m.view.get().whole?.sends, m.view.get().waits]).toEqual(["Question 3 of 3", true, true]);
    expect([await m.tapOption("4"), await m.submitChecked(), m.changeAnswer(1), await m.key({ type: "choose", index: 3 }), m.answerWords("words")]).toEqual(
      [null, null, false, null, L.notTaken]);
    expect([shows(m)[1], sentTo(s.b.f, "POST", s.path), s.b.session.forms.stand(s.form)?.answers.size]).toEqual(["Question 3 of 3", [], 2]);
    // Once its settle time has passed, his press sends it: the one write.
    await s.b.clock.advance(SETTLE_MS);
    s.b.f.on("POST", s.path, held(s));
    expect(await m.tapOption("4")).toEqual({ type: "held", holdId: H });
    expect(bodiesTo(s.b.f, s.path).map((body) => (body["form"] as { answers: unknown }).answers)).toEqual([[{ choice: "1" }, { choices: ["1"] }, { choice: "4" }]]);
    m.close(); await settle();
  });

  it("hisWordsAreJudgedAsATypedAnswersAndAQuestionThatTakesNoneKeepsNone", async () => {
    const s = await staged(), m = await opened(s);
    // The first question takes his words: what cannot be sent is refused with the text's own line, and the question stays.
    expect([m.answerWords("   "), m.answerWords("two\nlines"), m.answerWords("x".repeat(501)), shows(m)[1]]).toEqual([L.nothingToSend, L.oneLine, L.typedTooLong, "Question 1 of 3"]);
    expect(m.answerWords("Ochre, two coats")).toBeNull();
    // The second takes none: its bar has no Reply, and words handed it are not kept.
    await s.b.clock.advance(SETTLE_MS);
    expect([shows(m)[1], optionsBar(m).reply?.enabled, m.answerWords("A mallet"), shows(m)[1]]).toEqual(["Question 2 of 3", false, L.notTaken, "Question 2 of 3"]);
    m.close(); await settle();
  });

  it("aFormAtALaterStepAsksFromThereAndListsWhatTheDialogHolds", async () => {
    const s = await staged("pi"), m = await opened(s);
    expect(shows(m)).toEqual([s.form.id, "Question 2 of 2", "Shall I drop the old list of guests?", "options", "2"]);
    // Its one question is its last, whose answer sends it; under it, the first question as the dialog holds it.
    expect(m.view.get().whole).toEqual({ question: 2, sends: true, answers: [{ number: 1, ask: "Which basket for the picnic?", said: "Wicker", his: false }] });
    // An answer the dialog holds is no way back.
    expect([m.changeAnswer(1), shows(m)[1], sentTo(s.b.f, "POST", s.path)]).toEqual([false, "Question 2 of 2", []]);
    m.close(); await settle();
  });
});

// J255: there is no review to go back from. Under each question the screen lists what he has answered of the others, and
// a press on an answer of his there goes back to its question; the form then goes on from it to the first without one.
describe("his answers, listed under each question (point 4; J255)", () => {
  it("aPressOnAnAnswerListedUnderAQuestionGoesBackToItAndTheFormGoesOnFromThere", async () => {
    const s = await staged(), m = await opened(s);
    // His words for the paint, and two boxes for the tools: the last question stands, his two answers under it.
    expect(m.answerWords(WORDS)).toBeNull();
    await s.b.clock.advance(SETTLE_MS);
    m.toggleOption("1");
    m.toggleOption("3");
    await m.submitChecked();
    await s.b.clock.advance(SETTLE_MS);
    expect([shows(m)[1], m.view.get().whole?.answers.map((row) => [row.number, row.said, row.his])]).toEqual(["Question 3 of 3", [[1, WORDS, true], [2, "Hammer, Tape measure", true]]]);
    // A typed answer's question comes back with his words for its field to open on; another answer takes their place, and the form goes on
    // to the first question without an answer, the last, sending nothing.
    expect([m.changeAnswer(1), m.keptWords()]).toEqual([true, WORDS]);
    expect([shows(m)[1], shows(m)[2], m.view.get().waits, m.view.get().whole?.sends]).toEqual(["Question 1 of 3", PAINT, true, false]);
    await s.b.clock.advance(SETTLE_MS);
    await m.tapOption("3");
    expect([shows(m)[1], m.view.get().whole?.answers.map((row) => row.said), m.keptWords()]).toEqual(["Question 3 of 3", ["Slate grey", "Hammer, Tape measure"], ""]);
    // A question of several comes back with the boxes he had checked; another choice of them goes on likewise.
    await s.b.clock.advance(SETTLE_MS);
    expect(m.changeAnswer(2)).toBe(true);
    expect([shows(m)[1], s.b.session.checks.checked(m.view.get().screen!.item)]).toEqual(["Question 2 of 3", ["1", "3"]]);
    await s.b.clock.advance(SETTLE_MS);
    m.toggleOption("1");
    await m.submitChecked();
    expect([shows(m)[1], m.view.get().whole?.answers.map((row) => row.said)]).toEqual(["Question 3 of 3", ["Slate grey", "Tape measure"]]);
    // No question that the list holds no answer of his for: the one on screen, and none of the form. Nothing was sent.
    await s.b.clock.advance(SETTLE_MS);
    expect([m.changeAnswer(3), m.changeAnswer(0), m.changeAnswer(4), shows(m)[1], sentTo(s.b.f, "POST", s.path)]).toEqual([false, false, false, "Question 3 of 3", []]);
    m.close(); await settle();
  });

  it("leavingAHalfAnsweredFormAndComingBackResumesAtTheFirstQuestionWithoutAnAnswer", async () => {
    const s = await staged(), m = await opened(s);
    await m.tapOption("2");
    await s.b.clock.advance(SETTLE_MS);
    m.skip();
    expect(m.view.get().id).toBe(POLL);
    await s.b.clock.advance(SETTLE_MS);
    m.previous();
    expect(shows(m)).toEqual([s.form.id, "Question 2 of 3", TOOLS, "options", "2"]);
    m.close();
    // And on another pass of the same session, as from its row.
    const again = await opened(s);
    expect([shows(again)[1], s.b.session.forms.stand(s.form)?.answers.get(1)]).toEqual(["Question 2 of 3", { choice: "2" }]);
    again.close(); await settle();
  });
});

// J239 (John, 2026-12-17: "A tap opens the form's screen with that option already chosen for its first question; you
// answer the rest and Submit there"): the press on the form's row keeps the option in the session's memory, by the
// form as the list drew it, and the form's screen is opened.
describe("a choice made on the form's row in the list (J239)", () => {
  it("theScreenOpensAtTheNextQuestionWithTheChoiceMadeAndTheLastAnswerSendsIt", async () => {
    const s = await staged();
    const before = s.b.f.requests.length;
    // The row is drawn of the stream's item, as an event serves it; the screen reads the item whole. The choice is of the form either way.
    expect(s.b.session.forms.choose(s.form, 1, "2")).toBe(true);
    expect([s.b.f.requests.length - before, s.b.session.flow.strip.get(), [...s.b.session.local.get().sending], sentTo(s.b.f, "POST", s.path)]).toEqual([0, null, [], []]);
    const m = await opened(s);
    expect(shows(m)).toEqual([s.form.id, "Question 2 of 3", TOOLS, "options", "2"]);
    expect(s.b.session.line.get()).not.toBe(L.formChanged);
    // He answers the rest there: the last question lists the row's choice as an answer of his, which a press goes back to.
    m.toggleOption("1");
    await m.submitChecked();
    await s.b.clock.advance(SETTLE_MS);
    expect(m.view.get().whole?.answers).toEqual([{ number: 1, ask: PAINT, said: "Barn red", his: true }, { number: 2, ask: TOOLS, said: "Hammer", his: true }]);
    // His answer to the last is the one write (J255), and carries the row's choice first.
    s.b.f.on("POST", s.path, held(s));
    expect(await m.tapOption("3")).toEqual({ type: "held", holdId: H });
    expect(bodiesTo(s.b.f, s.path).map((body) => (body["form"] as { answers: unknown }).answers)).toEqual([[{ choice: "2" }, { choices: ["1"] }, { choice: "3" }]]);
    m.close(); await settle();
  });

  it("aScreenOfTheFormThatStandsBesideTheListDrawsItAgainAtTheNextQuestionWhichWaitsItsSettleTime", async () => {
    const s = await staged(), m = await opened(s);
    expect(shows(m)[1]).toBe("Question 1 of 3");
    expect(s.b.session.forms.choose(s.form, 1, "3")).toBe(true);
    expect([shows(m), m.view.get().waits]).toEqual([[s.form.id, "Question 2 of 3", TOOLS, "options", "2"], true]);
    // A second press of his, on the question that came, checks no box of it.
    expect(m.toggleOption("1")).toBe(false);
    await s.b.clock.advance(SETTLE_MS);
    expect([m.view.get().waits, m.toggleOption("1")]).toEqual([false, true]);
    // A choice for a question that he had answered is kept in its place, and the form goes on from the first without an answer.
    await m.submitChecked();
    await s.b.clock.advance(SETTLE_MS);
    expect(shows(m)[1]).toBe("Question 3 of 3");
    expect(s.b.session.forms.choose(s.form, 1, "1")).toBe(true);
    expect([shows(m)[1], s.b.session.forms.stand(s.form)?.answers.get(1), s.b.session.forms.stand(s.form)?.answers.size]).toEqual(["Question 3 of 3", { choice: "1" }, 2]);
    m.close(); await settle();
  });

  it("anOptionThatTheQuestionDoesNotOfferKeepsNothingAndTellsNoScreen", async () => {
    const s = await staged(), told = s.b.session.forms.changes.get();
    // No such option; a question that takes several; one before the form's step; a form that is none.
    expect([s.b.session.forms.choose(s.form, 1, "9"), s.b.session.forms.choose(s.form, 2, "1"), s.b.session.forms.choose(s.form, 0, "1"),
      s.b.session.forms.choose(sample(POLL), 1, "1"), s.b.session.forms.changes.get() - told, s.b.session.forms.any()]).toEqual([false, false, false, false, 0, false]);
  });

  it("aPositronFormsChoiceIsInNoStoreAndGoesAtAPurge", async () => {
    const s = await staged("positron"), whole = formItem("positron", "whole"), words = questionWords(formVector("positron").whole);
    // Its row has no button until its text is read: the stream's item is withheld, and a choice of it keeps nothing.
    expect([s.b.session.stored(s.form.id)?.withheld, s.b.session.forms.choose(s.form, 1, "2")]).toEqual([true, false]);
    // Read whole, its row is drawn of the text in memory, and the choice is kept by that.
    const m = await opened(s);
    m.close();
    expect(s.b.session.forms.choose(whole, 1, "2")).toBe(true);
    await settle();
    for (const name of STORES) {
      const stored = JSON.stringify(await recordsOf(s.b.db, name));
      for (const word of words) expect(stored.includes(word), name + ": " + word).toBe(false);
      expect(stored.includes('"choice"'), name).toBe(false);
    }
    const again = await opened(s);
    expect([shows(again)[1], s.b.session.forms.stand(whole)?.answers.get(1)]).toEqual(["Question 2 of 3", { choice: "2" }]);
    // A purge of Positron text takes it with the form's text.
    s.b.session.purge();
    again.refresh();
    expect([again.view.get().whole, s.b.session.forms.stand(whole)?.answers.size, s.b.session.forms.any()]).toEqual([null, 0, false]);
    again.close(); await settle();
  });
});

// J255: the answer to the last question without one sends the form, the one write, on its screen by a tap, the boxes'
// Submit, his words' Send or a key; there is no review and no Submit answers.
describe("the last answer sends the form, one write (points 5 and 10; J255)", () => {
  it("isOneWriteOfTheVectorsBodyAndTheScreenGoesOnAtThePress", async () => {
    const s = await staged(), m = await opened(s);
    await answeredTwo(s, m);
    let open: () => void = () => undefined;
    const answered = new Promise<void>((resolve) => { open = resolve; });
    s.b.f.on("POST", s.path, () => answered.then(() => held(s)));
    // His words for the last question, by its field's Send: they are kept, and the form goes at once.
    expect(m.answerWords(WORDS)).toBeNull();
    // At the press, hera not yet heard from: the list's top row that is left shows, and the strip says the write, with its Undo.
    expect([m.view.get().id, m.view.get().whole, m.view.get().closedOut]).toEqual([POLL, null, false]);
    expect(s.b.session.flow.strip.get()).toMatchObject({ text: SUBMITTING, undoable: true, target: s.form.id });
    expect(s.b.session.local.get().sendingLines.get(s.form.id)).toBe("Sending answers");
    open();
    await settle();
    expect([s.b.session.flow.strip.get()?.text, s.b.session.flow.strip.get()?.undoable, [...s.b.session.local.get().sending]]).toEqual([SUBMITTING, true, [s.form.id]]);
    // One write, and its body is the vector file's but for the id and the moment, which are the press's own.
    const sent = bodiesTo(s.b.f, s.path), expected = formVector("claude").write;
    expect(sent).toHaveLength(1);
    expect([/^[0-9a-f-]{36}$/.test(String(sent[0]?.["answer_id"])), sent[0]?.["given_at"]]).toEqual([true, formatWireTime(s.b.clock.now())]);
    expect({ ...sent[0], answer_id: expected?.["answer_id"], given_at: expected?.["given_at"] }).toEqual(expected);
    // One record of the time log for the form, as answered, with no option's key.
    await settle();
    expect((await logged(s.b)).filter((record) => record.item_id === s.form.id).map((record) => [record.outcome, record.key, record.path])).toEqual([["answered", null, "screen"]]);
    m.close(); await settle();
  });

  it("theLastAnswerOfALoneFormLeavesNoPaneWaitingForANextQuestion", async () => {
    const s = await staged(), m = await opened(s);
    await answeredTwo(s, m);
    // The form is the Inbox's one row: the poll under it is answered elsewhere.
    const gone = s.b.session.stream.rows.filter((row) => row.id !== s.form.id).map((row): Item => ({ ...row, rev: row.rev + 1, stream: null, state: "answered" }));
    await s.b.session.changed(change({ items: gone.map((one) => one.id), snapshots: gone }));
    await settle();
    m.refresh();
    expect([gone.length > 0, s.b.session.stream.orderedIds]).toEqual([true, [s.form.id]]);
    s.b.f.on("POST", s.path, held(s));
    await m.tapOption("4");
    // The pass ended at his last answer, and the pane waits for nothing: no next question of the form is to come, as one comes of a form's step (`awaits`).
    const view = m.view.get();
    expect([view.id, view.closedOut, view.awaits, view.unasked]).toEqual([null, true, false, false]);
    m.close(); await settle();
  });

  // The design's review focus 6. The Undo is the way back once the form is sent (J255): there is no review to return to.
  it("undoInsideTheHoldGivesTheFormBackAtItsLastQuestionWithHisAnswers", async () => {
    const s = await staged(), m = await opened(s);
    await answeredTwo(s, m);
    s.b.f.on("POST", s.path, held(s));
    await m.tapOption("4");
    const answerId = String(bodiesTo(s.b.f, s.path)[0]?.["answer_id"]);
    // hera holds it: the item is out of the stream meanwhile.
    await s.b.session.changed(change({ items: [s.form.id], snapshots: [withAnswer(s, 2, "held", null, answerId, { state: "held", code: "form", text: SUBMITTING })] }));
    expect(m.view.get().id).toBe(POLL);
    s.b.f.on("DELETE", holdOf(H), { status: 200, json: { hold_id: H, state: "cancelled", op: "answer", target: s.form.id } });
    expect(await m.undo()).toEqual({ type: "undone" });
    await s.b.session.changed(change({ items: [s.form.id], snapshots: [withAnswer(s, 3, "open", "blocking", answerId, { state: "cancelled", code: null, text: "Undone" })] }));
    m.refresh();
    await settle();
    // The pass is back on the form, at its last question, with what he chose of the others under it; nothing more was sent.
    expect(shows(m)).toEqual([s.form.id, "Question 3 of 3", SHELF, "options", "3"]);
    expect([m.view.get().whole?.answers.map((row) => row.said), m.view.get().whole?.sends, s.b.session.forms.stand(s.form)?.answers.get(3), sentTo(s.b.f, "POST", s.path).length])
      .toEqual([["Barn red", "Hammer, Tape measure"], true, { choice: "4" }, 1]);
    // And his answer there sends it again, under another id.
    await s.b.clock.advance(SETTLE_MS);
    await m.tapOption("4");
    const again = bodiesTo(s.b.f, s.path);
    expect([again.length, again[1]?.["answer_id"] !== answerId, again[1]?.["form"]]).toEqual([2, true, again[0]?.["form"]]);
    m.close(); await settle();
  });

  // J258 (John, 2026-12-21: "Answering the final question should automatically submit the answers to all of the questions"), as the
  // coordinator ruled on CC-228's review that day: once each question has an answer, as after the Undo, an answer he changes on the way
  // only keeps, and the form goes on to its last question, whose answer sends them all, once. His kept choice is drawn as his.
  it("afterTheUndoAnAnswerHeChangesOnlyKeepsAndHisAnswerToTheLastSendsThemAllOnce", async () => {
    const s = await staged(), m = await opened(s);
    await answeredTwo(s, m);
    s.b.f.on("POST", s.path, held(s));
    await m.tapOption("4");
    const answerId = String(bodiesTo(s.b.f, s.path)[0]?.["answer_id"]);
    await s.b.session.changed(change({ items: [s.form.id], snapshots: [withAnswer(s, 2, "held", null, answerId, { state: "held", code: "form", text: SUBMITTING })] }));
    s.b.f.on("DELETE", holdOf(H), { status: 200, json: { hold_id: H, state: "cancelled", op: "answer", target: s.form.id } });
    expect(await m.undo()).toEqual({ type: "undone" });
    await s.b.session.changed(change({ items: [s.form.id], snapshots: [withAnswer(s, 3, "open", "blocking", answerId, { state: "cancelled", code: null, text: "Undone" })] }));
    m.refresh();
    await settle();
    // Back at the last question, his answer to it drawn as his.
    expect([shows(m)[1], m.view.get().whole?.sends, chosen(m)]).toEqual(["Question 3 of 3", true, ["4"]]);
    // He goes back to the paint: his answer to it is drawn as his, and its answer sends nothing; a new one is kept, and the form goes on to
    // the last question, past the tools, which have theirs.
    await s.b.clock.advance(SETTLE_MS);
    expect(m.changeAnswer(1)).toBe(true);
    expect([shows(m)[1], m.view.get().whole?.sends, chosen(m)]).toEqual(["Question 1 of 3", false, ["2"]]);
    await s.b.clock.advance(SETTLE_MS);
    expect(await m.tapOption("3")).toBeNull();
    expect([shows(m)[1], m.view.get().whole?.answers.map((row) => row.said), sentTo(s.b.f, "POST", s.path).length]).toEqual(["Question 3 of 3", ["Slate grey", "Hammer, Tape measure"], 1]);
    // And to the tools: their Submit is their Next there, and keeps a third box.
    await s.b.clock.advance(SETTLE_MS);
    expect(m.changeAnswer(2)).toBe(true);
    expect([shows(m)[1], m.view.get().whole?.sends, labels(m)]).toEqual(["Question 2 of 3", false, ["Hammer", "Spirit level", "Tape measure"]]);
    await s.b.clock.advance(SETTLE_MS);
    m.toggleOption("2");
    expect(await m.submitChecked()).toBeNull();
    expect([shows(m)[1], sentTo(s.b.f, "POST", s.path).length]).toEqual(["Question 3 of 3", 1]);
    // His answer to the last sends the form, once, with both of the answers he changed.
    await s.b.clock.advance(SETTLE_MS);
    expect(await m.tapOption("4")).toEqual({ type: "held", holdId: H });
    expect(answersSent(s)).toEqual([[{ choice: "2" }, { choices: ["1", "3"] }, { choice: "4" }], [{ choice: "3" }, { choices: ["1", "2", "3"] }, { choice: "4" }]]);
    m.close(); await settle();
  });

  it("aRefusalThatNamesAQuestionOpensTheFormThereWithHisAnswersKept", async () => {
    const s = await staged(), m = await opened(s);
    await answeredTwo(s, m);
    s.b.f.on("POST", s.path, { status: 422, json: { error: { code: "invalid_choice", reason: "Not an option of this question.", args: { question: 2 }, retry_after_s: null } } });
    expect(await m.tapOption("4")).toEqual({ type: "refused", line: "Not an option of this question.", code: "invalid_choice", question: 2 });
    // The item is a row again, as after any refused answer (J100), and the strip says that the answers were not sent.
    expect([s.b.session.stream.orderedIds.includes(s.form.id), s.b.session.flow.strip.get()?.text]).toEqual([true, "Not sent \u00B7 answers \u00B7 shed-notes \u00B7 Not an option of this question."]);
    m.close();
    // Opened again, its screen asks the question hera named, the boxes as he had them, the other answers standing under it. Every other
    // question has one: his answer there sends the form again (J255), the one write, with the others as they stood.
    const again = await opened(s);
    expect([shows(again)[1], s.b.session.checks.checked(again.view.get().screen!.item), again.view.get().whole?.sends, again.view.get().whole?.answers.map((row) => row.said)])
      .toEqual(["Question 2 of 3", ["1", "3"], true, ["Barn red", "Shelf 4"]]);
    again.toggleOption("3");
    s.b.f.on("POST", s.path, held(s));
    expect(await again.submitChecked()).toEqual({ type: "held", holdId: H });
    expect(bodiesTo(s.b.f, s.path).map((body) => (body["form"] as { answers: unknown }).answers)).toEqual([[{ choice: "2" }, { choices: ["1", "3"] }, { choice: "4" }],
      [{ choice: "2" }, { choices: ["1"] }, { choice: "4" }]]);
    again.close(); await settle();
  });

  // The coordinator's ruling of 2026-12-21: the one exception to J258, where hera refused the write and named a question.
  it("aRefusalThatNamesAQuestionOfOneOptionIsAnsweredThereByOneTapThatSendsTheFormAgain", async () => {
    const s = await staged(), m = await opened(s);
    await answeredTwo(s, m);
    s.b.f.on("POST", s.path, { status: 422, json: { error: { code: "invalid_choice", reason: "Not an option of this question.", args: { question: 1 }, retry_after_s: null } } });
    expect(await m.tapOption("4")).toEqual({ type: "refused", line: "Not an option of this question.", code: "invalid_choice", question: 1 });
    m.close();
    // Opened again, it asks the paint, the answer she refused drawn as his, and every other question has one: the paint's answer sends.
    const again = await opened(s);
    expect([shows(again)[1], again.view.get().whole?.sends, chosen(again), again.view.get().whole?.answers.map((row) => row.said)])
      .toEqual(["Question 1 of 3", true, ["2"], ["Hammer, Tape measure", "Shelf 4"]]);
    // One tap there is the one write again, the paint changed and the others as they stood.
    s.b.f.on("POST", s.path, held(s));
    expect(await again.tapOption("3")).toEqual({ type: "held", holdId: H });
    expect(answersSent(s)).toEqual([[{ choice: "2" }, { choices: ["1", "3"] }, { choice: "4" }], [{ choice: "3" }, { choices: ["1", "3"] }, { choice: "4" }]]);
    again.close(); await settle();
  });

  it("hisAnswersAreLetGoWhereHeraSaysTheItemChangedIsGoneIsAnsweredOrTakesNoSuchAnswerAndKeptOtherwise", async () => {
    const outcomes: [number, string, boolean][] = [[409, "item_changed", false], [404, "not_found", false], [409, "already_answered", false], [409, "not_answerable", false],
      [503, "session_working", true], [429, "rate_limited", true], [422, "secret_text", true], [422, "needs_pane", true]];
    for (const [status, code, kept] of outcomes) {
      const s = await staged(), m = await opened(s);
      await answeredTwo(s, m);
      s.b.f.on("POST", s.path, { status, json: refusal(code, "hera's line for " + code) });
      const result = await m.tapOption("4");
      expect(result?.type, code).toBe("refused");
      expect(s.b.session.forms.stand(s.form)?.answers.size, code).toBe(kept ? 3 : 0);
      m.close(); await settle();
    }
    // `not_answerable` of one answer, with its question, lets them go too (A4).
    const s = await staged(), m = await opened(s);
    await answeredTwo(s, m);
    s.b.f.on("POST", s.path, { status: 409, json: { error: { code: "not_answerable", reason: "This question takes no typed answer.", args: { question: 3 }, retry_after_s: null } } });
    expect(m.answerWords(WORDS)).toBeNull();
    await settle();
    expect(s.b.session.forms.stand(s.form)).toEqual({ question: 1, answers: new Map() });
    m.close(); await settle();
  });

  it("atMalformedTheItemIsAnsweredAStepAtATimeForTheRestOfTheSession", async () => {
    const s = await staged(), m = await opened(s);
    await answeredTwo(s, m);
    s.b.f.on("POST", s.path, { status: 400, json: refusal("malformed", "Could not read the request.") });
    expect(await m.tapOption("4")).toEqual({ type: "refused", line: "Could not read the request.", code: "malformed" });
    m.close();
    // The screen draws the item's own step, as hera has it, and a tap is one answer of one step, as before.
    const again = await opened(s);
    expect([shows(again), again.view.get().whole, "whole" in optionsBar(again)]).toEqual([[s.form.id, "Question 1 of 3", PAINT, "options", null], null, false]);
    s.b.f.on("POST", s.path, held(s));
    expect((await again.tapOption("2"))?.type).toBe("held");
    const step = bodiesTo(s.b.f, s.path).at(-1) ?? {};
    expect([step["choice"], "form" in step, again.view.get().id]).toEqual(["2", false, POLL]);
    again.close(); await settle();
  });
});

describe("keys and risk (point 7; S6.7)", () => {
  it("aDigitChoosesALocalAnswerAndOnTheLastQuestionSendsARoutineForm", async () => {
    const s = await staged(), m = await opened(s);
    expect(await m.key({ type: "choose", index: 1 })).toBeNull();
    expect([shows(m)[1], s.b.session.forms.stand(s.form)?.answers.get(1)]).toEqual(["Question 2 of 3", { choice: "2" }]);
    await s.b.clock.advance(SETTLE_MS);
    // On the boxes a digit checks its box, and the keyboard's send key is their Next.
    await m.key({ type: "choose", index: 0 });
    await m.key({ type: "choose", index: 2 });
    await m.submitChecked("keyboard");
    await s.b.clock.advance(SETTLE_MS);
    // The last question, whose answer sends the form (J255): Return arms nothing and sends nothing, there being no review.
    expect([shows(m)[1], m.view.get().whole?.sends, m.view.get().armedKey, await m.key({ type: "confirm" }), sentTo(s.b.f, "POST", s.path).length])
      .toEqual(["Question 3 of 3", true, null, null, 0]);
    // Every question of the form is routine: a digit there answers it and sends the form at once, by the keyboard's path.
    s.b.f.on("POST", s.path, held(s));
    expect(await m.key({ type: "choose", index: 3 })).toEqual({ type: "held", holdId: H });
    const sent = bodiesTo(s.b.f, s.path)[0] ?? {};
    expect([sent["path"], (sent["form"] as { answers: unknown[] }).answers, m.view.get().id]).toEqual(["keyboard", [{ choice: "2" }, { choices: ["1", "3"] }, { choice: "4" }], POLL]);
    await settle();
    expect((await logged(s.b)).filter((record) => record.item_id === s.form.id).map((record) => [record.outcome, record.key, record.path])).toEqual([["answered", null, "keyboard"]]);
    m.close(); await settle();
  });

  it("aProtectedFormIsSentByHisPressAloneAndNoKeyAnswersTheQuestionThatWouldSendIt", async () => {
    const s = await staged("pi"), m = await opened(s);
    // The question is protected, and its answer sends the form (J255): its options are drawn so, and no key answers it, arms it or sends it.
    expect([optionsBar(m).armed, m.view.get().screen?.item.risk.level, m.view.get().whole?.sends]).toEqual([true, "protected", true]);
    for (const action of [{ type: "choose", index: 0 }, { type: "confirm" }, { type: "yes" }, { type: "no" }] as const) expect(await m.key(action), action.type).toBeNull();
    expect([shows(m)[1], m.view.get().armedKey, s.b.session.forms.stand(s.form)?.answers.size, sentTo(s.b.f, "POST", s.path).length]).toEqual(["Question 2 of 2", null, 0, 0]);
    // His press on the screen does, as the vector's write.
    s.b.f.on("POST", s.path, { status: 202, json: { hold_id: H, due_at: formatWireTime(s.b.clock.now() + 3000), op: "answer", target: s.form.id, answer_id: null, message_id: null,
      replayed: false, receipt: null } });
    expect((await m.tapOption("1"))?.type).toBe("held");
    const sent = bodiesTo(s.b.f, s.path)[0] ?? {}, expected = formVector("pi").write;
    expect({ ...sent, answer_id: expected?.["answer_id"], given_at: expected?.["given_at"] }).toEqual(expected);
    m.close(); await settle();
  });
});

describe("a risky form's keys (the coordinator's ruling of 2026-12-21 on CC-228's review; S6.7)", () => {
  it("isSentByHisPressAloneWhicheverQuestionsAnswerSendsIt", async () => {
    const s = await staged("claude", { given: decodeItem(riskyTools("event")), whole: riskyTools("whole") }), m = await opened(s);
    await answeredTwo(s, m);
    // The shelf is routine itself, but its answer sends a risky write: it is drawn so, armed, and no key answers it, arms it or sends it.
    expect([optionsBar(m).armed, m.view.get().screen?.item.risk.level, m.view.get().whole?.sends]).toEqual([true, "risky", true]);
    for (const action of [{ type: "choose", index: 3 }, { type: "confirm" }] as const) expect(await m.key(action), action.type).toBeNull();
    expect([shows(m)[1], m.view.get().armedKey, s.b.session.forms.stand(s.form)?.answers.size, sentTo(s.b.f, "POST", s.path).length]).toEqual(["Question 3 of 3", null, 2, 0]);
    m.close(); await settle();
    // On another page the paint and the shelf were answered first: the tools' boxes are the question whose answer sends the form. Their
    // send key sends nothing; his press on their Submit does.
    const t = await staged("claude", { given: decodeItem(riskyTools("event")), whole: riskyTools("whole") });
    t.b.session.forms.answer(t.form, 1, { choice: "2" });
    t.b.session.forms.answer(t.form, 3, { choice: "4" });
    const n = await opened(t);
    expect([shows(n)[1], n.view.get().whole?.sends, n.view.get().screen?.item.risk.level]).toEqual(["Question 2 of 3", true, "risky"]);
    n.toggleOption("1");
    expect([await n.submitChecked("keyboard"), shows(n)[1], t.b.session.forms.stand(t.form)?.answers.size, sentTo(t.b.f, "POST", t.path).length]).toEqual([null, "Question 2 of 3", 2, 0]);
    t.b.f.on("POST", t.path, held(t));
    expect(await n.submitChecked()).toEqual({ type: "held", holdId: H });
    expect(answersSent(t)).toEqual([[{ choice: "2" }, { choices: ["1"] }, { choice: "4" }]]);
    n.close(); await settle();
  });

  it("returnInTheFieldOfHisWordsSendsNoRiskyFormAndARoutineOneByTheKeyboardsPath", async () => {
    const s = await staged("claude", { given: decodeItem(riskyTools("event")), whole: riskyTools("whole") }), m = await opened(s);
    // On a question whose answer only keeps, Return keeps his words, whatever the form's risk.
    expect(m.answerWords(WORDS, "keyboard")).toBeNull();
    expect([shows(m)[1], s.b.session.forms.stand(s.form)?.answers.get(1)]).toEqual(["Question 2 of 3", { text: WORDS }]);
    await s.b.clock.advance(SETTLE_MS);
    m.toggleOption("1");
    await m.submitChecked();
    await s.b.clock.advance(SETTLE_MS);
    // The shelf's answer sends the risky write: Return there keeps nothing and sends nothing, and the field says that Send is to be pressed.
    expect([shows(m)[1], m.view.get().whole?.sends, m.answerWords(WORDS, "keyboard"), s.b.session.forms.stand(s.form)?.answers.size, sentTo(s.b.f, "POST", s.path).length])
      .toEqual(["Question 3 of 3", true, L.pressSend, 2, 0]);
    // His press on Send sends it, by the screen's path.
    s.b.f.on("POST", s.path, held(s));
    expect(m.answerWords(WORDS)).toBeNull();
    await settle();
    expect([bodiesTo(s.b.f, s.path).map((body) => body["path"]), answersSent(s)]).toEqual([["screen"], [[{ text: WORDS }, { choices: ["1"] }, { text: WORDS }]]]);
    m.close(); await settle();
    // On a routine form Return sends it, by the keyboard's path.
    const r = await staged(), n = await opened(r);
    await answeredTwo(r, n);
    r.b.f.on("POST", r.path, held(r));
    expect(n.answerWords(WORDS, "keyboard")).toBeNull();
    await settle();
    expect(bodiesTo(r.b.f, r.path).map((body) => body["path"])).toEqual(["keyboard"]);
    n.close(); await settle();
  });
});

// The coordinator's ruling of 2026-12-21 on CC-228's review: with the review gone, a mouse's slower double click, its second click past
// the settle time of the question that its first brought (350 ms), would answer that question, and on the last send the form.
describe("a double click on a form's question", () => {
  it("itsLaterClickAnswersNothingThePageSaysSoAndHisNextPressIsTaken", async () => {
    const s = await staged(), m = await opened(s);
    expect(await m.tapOption("2", 1)).toBeNull();
    await s.b.clock.advance(SETTLE_MS);
    m.toggleOption("1");
    // The tools' Submit, by the first click of a double click: the shelf comes, whose answer sends the form.
    expect(await m.submitChecked("screen", 1)).toBeNull();
    expect([shows(m)[1], m.view.get().whole?.sends]).toEqual(["Question 3 of 3", true]);
    // The second click, 350 ms on, past the settle time, at the same place: nothing is kept or sent, and the page's line says it was not taken.
    await s.b.clock.advance(SETTLE_MS + 50);
    s.b.f.on("POST", s.path, held(s));
    expect(await m.tapOption("4", 2)).toBeNull();
    expect([shows(m)[1], s.b.session.forms.stand(s.form)?.answers.size, sentTo(s.b.f, "POST", s.path).length, s.b.session.line.get()]).toEqual(["Question 3 of 3", 2, 0, L.notTaken]);
    // His next press there is his answer to that line, whatever its count: it sends the form.
    expect(await m.tapOption("4", 3)).toEqual({ type: "held", holdId: H });
    m.close(); await settle();
    // The boxes' Submit likewise: a later click submits nothing, and the next press, a pointer's, goes on. A key's press counts 0.
    const t = await staged(), n = await opened(t);
    expect([await n.tapOption("2", 0), shows(n)[1]]).toEqual([null, "Question 2 of 3"]);
    await t.b.clock.advance(SETTLE_MS);
    n.toggleOption("1");
    expect([await n.submitChecked("screen", 2), shows(n)[1], t.b.session.forms.stand(t.form)?.answers.size, t.b.session.line.get()]).toEqual([null, "Question 2 of 3", 1, L.notTaken]);
    expect([await n.submitChecked("screen", 1), shows(n)[1]]).toEqual([null, "Question 3 of 3"]);
    expect(sentTo(t.b.f, "POST", t.path)).toEqual([]);
    n.close(); await settle();
  });
});

describe("memory only (point 6; A7)", () => {
  it("nothingOfHisAnswersReachesAStoreAndAPurgeLeavesAPersonalFormsAnswers", async () => {
    const s = await staged(), m = await opened(s);
    // His words for the paint, and two boxes for the tools: the last question, which would send the form, is not answered.
    expect(m.answerWords(WORDS)).toBeNull();
    await s.b.clock.advance(SETTLE_MS);
    m.toggleOption("1");
    m.toggleOption("3");
    await m.submitChecked();
    await settle();
    // His typed words are in no store of the device, the drafts' among them, and no draft of the item is kept by the flow.
    for (const name of STORES) expect(JSON.stringify(await recordsOf(s.b.db, name)).includes("by the window"), name).toBe(false);
    expect([await recordsOf(s.b.db, "drafts"), s.b.session.flow.sheetDrafts.get().size]).toEqual([[], 0]);
    // The field of a typed answer to a local question is a value of its own that keeps nothing with the flow.
    const words = formWords(() => m.view.get().shown, "", () => null);
    words.type("half a thought");
    expect([words.state.get().text, s.b.session.flow.sheetDrafts.get().size, await recordsOf(s.b.db, "drafts"), words.hint]).toEqual(["half a thought", 0, [], L.oneLineHintTyped]);
    // A purge of Positron text, as at every hide of the page, leaves a personal form's answers: the form stands at its last question, as he
    // left it, his answers under it (the coordinator's ruling of 2026-12-14: a phone's page is hidden at each switch of apps).
    s.b.session.setVisible(false);
    s.b.session.setVisible(true);
    m.refresh();
    await settle();
    expect([shows(m)[1], s.b.session.forms.stand(s.form)?.answers.size, m.view.get().whole?.answers.map((row) => row.said)]).toEqual(["Question 3 of 3", 2, [WORDS, "Hammer, Tape measure"]]);
    // And still nothing of them is in a store.
    for (const name of STORES) expect(JSON.stringify(await recordsOf(s.b.db, name)).includes("by the window"), name).toBe(false);
    m.close(); await settle();
  });

  it("theTabDoesNotReloadByItselfOverAnswersHeHasNotSubmitted", async () => {
    const s = await staged(), m = await opened(s);
    const screen = { route: "item", overRoot: false, sheetOpen: false } as const;
    expect((await s.b.session.loses(screen)).composerHasText).toBe(false);
    await m.tapOption("2");
    // One answer kept, which no store holds: a reload would lose it, as it would a text he began.
    expect([s.b.session.forms.any(), (await s.b.session.loses(screen)).composerHasText]).toEqual([true, true]);
    s.b.session.forms.forget(s.form.id);
    expect([s.b.session.forms.any(), (await s.b.session.loses(screen)).composerHasText]).toEqual([false, false]);
    m.close(); await settle();
  });

  it("theAnswersOfAFormThatHasLeftTheStreamForGoodAreLetGoAndNotWhileHisOwnWriteHasItOut", async () => {
    const s = await staged(), m = await opened(s);
    await answeredTwo(s, m);
    m.close();
    const kept = (): number | undefined => s.b.session.forms.stand(s.form)?.answers.size;
    const A = "3f2b8c1d-6a4e-4f7b-9c0d-5e1a2b3c4d5e";
    // Held, on its way, kept to be tried again, and not delivered when the tries ended (the second review, finding D): hera has the item out
    // of the stream, and his answers stand for its coming back.
    for (const [rev, now] of [[2, "held"], [3, "sending"], [4, "delivering"], [5, "undelivered"]] as const) {
      await s.b.session.changed(change({ items: [s.form.id], snapshots: [withAnswer(s, rev, now, null, A, { state: now === "delivering" ? "retrying" : now, code: null, text: "On its way" })] }));
      expect(kept(), now).toBe(2);
    }
    // The question comes back because his answers were not delivered, as hera gives it back: open, in its run, under the digest it had, the
    // answer that was not delivered on it. Its screen stands where he left it, with what he answered under it.
    const back = { ...withAnswer(s, 6, "open", s.form.stream, A, { state: "undelivered", code: "at_terminal", text: "Not delivered: answer at the terminal" }) };
    await s.b.session.changed(change({ items: [s.form.id], snapshots: [back] }));
    await settle();
    const again = await opened(s);
    expect([kept(), shows(again)[1], again.view.get().whole?.answers.map((row) => row.said)]).toEqual([2, "Question 3 of 3", ["Barn red", "Hammer, Tape measure"]]);
    again.close();
    // Recorded: the item is closed, at its review, and nothing of what he answered lingers.
    const closed = { ...withAnswer(s, 7, "answered", null, A, { state: "recorded", code: null, text: "Recorded" }), form: { step: 4, steps: 4, review: true, questions: null } };
    await s.b.session.changed(change({ items: [s.form.id], snapshots: [closed] }));
    expect([kept(), s.b.session.forms.any()]).toEqual([0, false]);
    // And so for a form that left by another hand while he had answered some of it: answered at its terminal.
    // And for one that he marked read, once its hold is over: he put the question away, and it is asked from its first question when it comes back.
    for (const left of ["resolved_elsewhere", "marked_read"] as const) {
      const half = await staged(), other = await opened(half);
      await other.tapOption("2");
      other.close();
      await half.b.session.changed(change({ items: [half.form.id], snapshots: [{ ...half.form, rev: 2, seq: half.form.seq + 2, state: left, stream: null }] }));
      expect([half.b.session.forms.stand(half.form)?.answers.size, half.b.session.forms.any()], left).toEqual([0, false]);
    }
    await settle();
  });

  // The second review, finding B: a resync that does not bring the form let the words of its letter sheet go and kept his answers, so that
  // the tab held itself back from every reload until the page closed.
  it("theAnswersOfAFormThatAResyncDoesNotBringAreLetGo", async () => {
    const s = await staged(), m = await opened(s);
    const screen = { route: "item", overRoot: false, sheetOpen: false } as const;
    await m.tapOption("2");
    m.close();
    expect([s.b.session.forms.any(), (await s.b.session.loses(screen)).composerHasText]).toEqual([true, true]);
    // The form was answered at its terminal while the page heard nothing; the page's cursor is too old, and hera's list is read anew, the poll alone.
    const poll = s.b.session.stored(POLL)!;
    await s.b.session.changed(change({ resynced: true, items: [POLL], snapshots: [poll] }));
    await settle();
    expect([s.b.session.stream.orderedIds, s.b.session.forms.stand(s.form)?.answers.size, s.b.session.forms.any(), (await s.b.session.loses(screen)).composerHasText]).toEqual(
      [[POLL], 0, false, false]);
    // A resync that brings the form leaves what he answered of it.
    const again = await staged(), other = await opened(again);
    await other.tapOption("2");
    other.close();
    await again.b.session.changed(change({ resynced: true, items: [again.form.id, POLL], snapshots: [again.b.session.stored(again.form.id)!, again.b.session.stored(POLL)!] }));
    await settle();
    expect([again.b.session.stream.orderedIds.length, again.b.session.forms.stand(again.form)?.answers.size, again.b.session.forms.any()]).toEqual([2, 1, true]);
  });

  it("aSessionAnewHoldsNoneOfThem", async () => {
    const s = await staged(), m = await opened(s);
    await m.tapOption("2");
    m.close();
    await s.b.session.close();
    // The pairing's end takes them, a personal form's too, which a purge leaves; and a page loaded anew has a session of its own, with nothing kept.
    expect(s.b.session.forms.stand(s.form)).toEqual({ question: 1, answers: new Map() });
    const fresh = await staged();
    expect(fresh.b.session.forms.stand(fresh.form)).toEqual({ question: 1, answers: new Map() });
    await settle();
  });
});

describe("offline (point 9)", () => {
  it("theLastAnswerIsRefusedWithTheOfflineLineAndNothingWaitsInTheOutbox", async () => {
    const s = await staged(), m = await opened(s);
    state.live = false;
    s.b.session.connectionChanged("backoff", CONNECTION);
    m.refresh();
    await s.b.clock.advance(SETTLE_MS);
    // A question whose answer only keeps it says nothing of the outbox, since nothing of it is sent; he answers it all the same.
    expect([shows(m)[1], m.view.get().screen?.offlineLine]).toEqual(["Question 1 of 3", null]);
    await answeredTwo(s, m);
    // The last question, whose answer sends the form (J255), says that the write waits in no outbox.
    expect(m.view.get().screen?.offlineLine).toBe("Offline: answer it when hera is reachable.");
    expect(await m.tapOption("4")).toEqual({ type: "refused", line: "Offline: answer it when hera is reachable." });
    expect([shows(m)[1], sentTo(s.b.f, "POST", s.path), await recordsOf(s.b.db, "outbox"), [...s.b.session.local.get().queued], s.b.session.forms.stand(s.form)?.answers.size])
      .toEqual(["Question 3 of 3", [], [], [], 3]);
    // Every question has its answer now: only the last's sends the form (J258). The paint, gone back to, says nothing of the outbox; its
    // answer only keeps, and the form goes on to the last, which says it again.
    await s.b.clock.advance(SETTLE_MS);
    expect(m.changeAnswer(1)).toBe(true);
    expect([shows(m)[1], m.view.get().whole?.sends, m.view.get().screen?.offlineLine]).toEqual(["Question 1 of 3", false, null]);
    await s.b.clock.advance(SETTLE_MS);
    expect(await m.tapOption("3")).toBeNull();
    expect([shows(m)[1], m.view.get().whole?.sends, m.view.get().screen?.offlineLine, sentTo(s.b.f, "POST", s.path)])
      .toEqual(["Question 3 of 3", true, "Offline: answer it when hera is reachable.", []]);
    m.close(); await settle();
  });
});

describe("where the screen draws the item's own fields (point 11; A1's last)", () => {
  // The design's review focus 8.
  it("aFormWithoutQuestionsIsAnsweredAStepAtATimeAsBefore", async () => {
    const stepwise = (of: Item): Item => ({ ...of, form: { ...(of.form as Form), questions: null } });
    const s = await staged("claude", { given: stepwise(formItem("claude", "event")), whole: stepwise(formItem("claude", "whole")) });
    const m = await opened(s);
    expect([shows(m), m.view.get().whole, "whole" in optionsBar(m)]).toEqual([[s.form.id, "Question 1 of 3", PAINT, "options", null], null, false]);
    // Its context is the step's own, with the list of the answers so far.
    expect(m.view.get().screen?.content.context?.includes("All 3 questions")).toBe(true);
    s.b.f.on("POST", s.path, held(s));
    expect(await m.tapOption("2")).toEqual({ type: "held", holdId: H });
    const sent = bodiesTo(s.b.f, s.path);
    expect([sent.length, sent[0]?.["choice"], "form" in (sent[0] ?? {}), m.view.get().id, s.b.session.flow.strip.get()?.text])
      .toEqual([1, "2", false, POLL, "Chosen Barn red \u00B7 question 1 of 3 \u00B7 shed-notes \u00B7 Undo"]);
    m.close(); await settle();
  });

  it("underTheLineThatItNeedsThePaneOrWithNoAnswerToOfferItDrawsWhatItDrewBefore", async () => {
    // hera's mark: the item needs the pane, and its questions' options are all disabled.
    const marked = (of: Item): Item => ({ ...of, marks: { ...of.marks, needs_pane: "Answer at the terminal: shed-notes on hera" } });
    let s = await staged("claude", { given: marked(formItem("claude", "event")), whole: marked(formItem("claude", "whole")) });
    let m = await opened(s);
    expect([shows(m), m.view.get().whole]).toEqual([[s.form.id, "Question 1 of 3", PAINT, "needsPane", null], null]);
    m.close();
    // A closed route: the item's own options are disabled and it takes no words; nothing is offered, and the screen asks nothing itself.
    const closed = (of: Item): Item => ({ ...of, options: (of.options ?? []).map((option) => ({ ...option, enabled: false, disabled_reason: "The session's dialog is closed" })),
      escapes: { ...of.escapes, reply: { enabled: false, via: null, reason: "The session's dialog is closed" } } });
    s = await staged("claude", { given: closed(formItem("claude", "event")), whole: closed(formItem("claude", "whole")) });
    m = await opened(s);
    expect([shows(m), m.view.get().whole, "whole" in optionsBar(m), await m.tapOption("2"), s.b.session.forms.stand(s.form)?.answers.size])
      .toEqual([[s.form.id, "Question 1 of 3", PAINT, "options", null], null, false, null, 0]);
    m.close(); await settle();
  });

  it("aFormThatChangesUnderHimKeepsTheQuestionHeWasReadingUnderTheLineThatItChangedAndThenBeginsAgain", async () => {
    const s = await staged(), m = await opened(s);
    await m.tapOption("2");
    await s.b.clock.advance(SETTLE_MS);
    expect(shows(m)[1]).toBe("Question 2 of 3");
    // The dialog went on at the terminal: hera serves the form at its second step, the first question answered there, under another digest.
    const moved = (of: Item): Item => {
      const form = of.form as Form, questions = form.questions ?? [];
      return { ...of, rev: 4, seq: of.seq + 4, ask: TOOLS, options: questions[1]?.options ?? [], select: "many", display_digest: "4".repeat(64),
        form: { ...form, step: 2, questions: questions.map((question, at) => (at === 0 ? { ...question, done: true, answered: "Slate grey" } : question)) } };
    };
    s.b.f.on("GET", wholeOf(s.form.id), served(moved(formItem("claude", "whole"))));
    await s.b.session.changed(change({ items: [s.form.id], snapshots: [moved(s.form)] }));
    m.refresh();
    await settle();
    // The question he was reading stays, under the bar that says the item changed, its options kept inert; no press is taken as an answer.
    const view = m.view.get();
    expect([view.screen?.bar.type, view.screen?.content.question, view.screen?.content.step, view.kept?.seen, view.kept?.bar.type]).toEqual(["changed", TOOLS, "Question 2 of 3", true, "options"]);
    expect([m.toggleOption("1"), await m.submitChecked(), m.answerWords("words")]).toEqual([false, null, L.notTaken]);
    // He takes the new version: his answer was of the form as it stood, and is let go; the passing line says so, and the form asks from its step.
    m.takeNewVersion();
    await settle();
    expect([shows(m), s.b.session.line.get(), s.b.session.forms.stand(moved(s.form))?.answers.size]).toEqual([[s.form.id, "Question 2 of 3", TOOLS, "options", "2"], "The form changed: answer it again.", 0]);
    expect(m.view.get().whole).toEqual({ question: 2, answers: [{ number: 1, ask: PAINT, said: "Slate grey", his: false }], sends: false });
    m.close(); await settle();
  });
});

// The design's review focus 7.
describe("a Positron form (A7)", () => {
  it("isAskedOnceItIsReadWholeAndNothingOfItIsStored", async () => {
    const s = await staged("positron");
    const words = questionWords(formVector("positron").whole);
    // As the stream holds it: withheld, no questions. Its screen waits for its text, and the session's snapshot stays without a question.
    expect([s.b.session.stored(s.form.id)?.withheld, s.b.session.stored(s.form.id)?.form?.questions]).toEqual([true, null]);
    const m = await opened(s);
    // Read whole, in memory, it is asked as any form: his words for its paint, two boxes for its tools, and the last question stands.
    expect(shows(m)).toEqual([s.form.id, "Question 1 of 3", PAINT, "options", "1"]);
    expect(m.answerWords(WORDS)).toBeNull();
    await s.b.clock.advance(SETTLE_MS);
    m.toggleOption("1");
    m.toggleOption("3");
    await m.submitChecked();
    expect(shows(m)[1]).toBe("Question 3 of 3");
    await settle();
    // No store of the device holds a word of its questions or of his answer, and the session's snapshot none.
    for (const name of STORES) {
      const stored = JSON.stringify(await recordsOf(s.b.db, name));
      for (const word of [...words, "by the window"]) expect(stored.includes(word), name + ": " + word).toBe(false);
    }
    expect(JSON.stringify(s.b.session.stored(s.form.id)).includes("garden shed")).toBe(false);
    // At a purge its text goes, and what he answered with it: the screen waits for the text again.
    s.b.session.purge();
    m.refresh();
    expect([m.view.get().screen?.bar.type, m.view.get().whole, m.view.get().shown, s.b.session.forms.stand(formItem("positron", "whole"))?.answers.size]).toEqual(["loading", null, null, 0]);
    m.close(); await settle();
  });

  // The second review, finding A: the boxes of a question that takes several are kept by its words and its options' labels
  // (item/checks.ts), which no purge touched. In a Positron form they go with what he answered; in a personal form they stand.
  it("theBoxesOfItsQuestionOfSeveralGoAtAPurgeAndAPersonalFormsStand", async () => {
    for (const name of ["positron", "claude"] as const) {
      const s = await staged(name), m = await opened(s);
      const boxes = (): string[] => s.b.session.checks.checked(m.view.get().screen!.item);
      await m.tapOption("2");
      await s.b.clock.advance(SETTLE_MS);
      const asked = m.view.get().screen!.item;
      expect([shows(m)[2], m.toggleOption("1"), m.toggleOption("3"), boxes()], name).toEqual([TOOLS, true, true, ["1", "3"]]);
      // The page is hidden, with two boxes checked and no Next pressed, and shown again.
      s.b.session.setVisible(false);
      m.refresh();
      const hidden = s.b.session.checks.checked(asked);
      s.b.session.setVisible(true);
      m.refresh();
      await settle();
      await s.b.clock.advance(SETTLE_MS);
      if (name === "claude") {
        // A personal form: the question he was at, his boxes as he left them.
        expect([hidden, shows(m)[2], boxes()], name).toEqual([["1", "3"], TOOLS, ["1", "3"]]);
      } else {
        // A Positron form: nothing was kept of the boxes while the page was hidden; it begins again, and its question of several has no box checked.
        expect([hidden, shows(m)[2], s.b.session.forms.any()], name).toEqual([[], PAINT, false]);
        await m.tapOption("2");
        await s.b.clock.advance(SETTLE_MS);
        expect([shows(m)[2], boxes(), s.b.session.checks.cleared(m.view.get().screen!.item), await m.submitChecked(), shows(m)[2]], name).toEqual([TOOLS, [], false, null, TOOLS]);
      }
      m.close(); await settle();
    }
  });

  // The second review, finding C: hera's refusal that names a question opens the form there, by the form as he pressed on it, with its
  // text. Where the page was hidden since his press, that kept a Positron form's questions in memory again, after the purge.
  it("aRefusalThatComesAfterAPurgeKeepsNothingOfItAgain", async () => {
    for (const [name, hides] of [["positron", true], ["positron", false], ["claude", true]] as const) {
      const s = await staged(name), m = await opened(s), said = name + (hides ? ", hidden" : "");
      await answeredTwo(s, m);
      let reply: (answer: Scripted) => void = () => undefined;
      s.b.f.on("POST", s.path, () => new Promise<Scripted>((resolve) => {
        reply = resolve;
      }));
      const pressed = m.tapOption("4");
      await settle();
      // The write is out. The page is hidden, and hera's refusal comes then.
      if (hides) s.b.session.setVisible(false);
      reply({ status: 422, json: { error: { code: "invalid_choice", reason: "Not an option of this question.", args: { question: 2 }, retry_after_s: null } } });
      expect(await pressed, said).toEqual({ type: "refused", line: "Not an option of this question.", code: "invalid_choice", question: 2 });
      await settle();
      // What the session keeps of the form, asked by the form with its text: of a Positron form hidden meanwhile nothing, neither an answer nor
      // the question to open at; of any other his three answers, and the question hera named.
      const stand = s.b.session.forms.stand(formItem(name, "whole"));
      expect([stand?.question, stand?.answers.size], said).toEqual(name === "positron" && hides ? [1, 0] : [2, 3]);
      m.close(); await settle();
    }
  });

  // The review of this work, finding 1: under the line that the item changed the screen keeps the question it asked, and drew it again
  // after a purge, with its words.
  it("underTheLineThatItChangedNothingOfItStandsOnScreenAfterAPurge", async () => {
    for (const at of ["a question", "the last question"] as const) {
      const s = await staged("positron"), m = await opened(s);
      const words = [...questionWords(formVector("positron").whole), "by the window"];
      if (at === "the last question") {
        expect(m.answerWords(WORDS)).toBeNull();
        await s.b.clock.advance(SETTLE_MS);
        m.toggleOption("1");
        await m.submitChecked();
      } else await m.tapOption("2");
      expect(shows(m)[1], at).toBe(at === "the last question" ? "Question 3 of 3" : "Question 2 of 3");
      // Its digest changes under him, as at a step taken at the terminal: the question he was reading stays, under the bar that says so.
      await s.b.session.changed(change({ items: [s.form.id], snapshots: [{ ...s.form, rev: 7, seq: s.form.seq + 7, display_digest: "7".repeat(64) }] }));
      m.refresh();
      const changed = m.view.get();
      expect([changed.screen?.bar.type, changed.screen?.content.question, changed.whole !== null], at).toEqual(["changed", at === "the last question" ? SHELF : TOOLS, true]);
      expect(words.some((word) => JSON.stringify(changed).includes(word)), at).toBe(true);
      // The page is hidden: the purge takes the question, its options, its context and his answers from the view, and they do not come back with the page.
      s.b.session.setVisible(false);
      m.refresh();
      s.b.session.setVisible(true);
      m.refresh();
      await settle();
      const purged = m.view.get(), drawn = JSON.stringify(purged);
      expect([purged.screen?.content.question ?? null, purged.whole, purged.kept, purged.shown], at).toEqual([null, null, null, null]);
      for (const word of words) expect(drawn.includes(word), at + ": " + word).toBe(false);
      expect(s.b.session.forms.any(), at).toBe(false);
      m.close(); await settle();
    }
  });
});

// The review of this work, finding 2: the rest time of answers that come back by themselves held on a whole form too.
describe("a form whose host comes back", () => {
  it("itsFirstQuestionWaitsTheRestTimeAsAnyAnswersThatComeByThemselves", async () => {
    const s = await staged(), hosts = (reachable: boolean) => change({ health: decodeHealth(parseJson(JSON.stringify({ hosts: [
      { host: "hera", reachable, since: "2026-11-07T22:10:00.000Z", open_items: 2, blocking_items: 2 }] }))) });
    await s.b.session.changed(hosts(false));
    const m = await opened(s);
    expect([m.view.get().screen?.bar.type, m.view.get().whole]).toEqual(["unreachable", null]);
    // The host is back, by hera's word: the form's first question is drawn where her line stood, by no press of his.
    await s.b.session.changed(hosts(true));
    m.refresh();
    expect([shows(m)[1], m.view.get().waits]).toEqual(["Question 1 of 3", true]);
    expect(SETTLE_MS < REST_MS).toBe(true);
    await s.b.clock.advance(SETTLE_MS);
    expect([m.view.get().waits, await m.tapOption("2"), shows(m)[1]]).toEqual([true, null, "Question 1 of 3"]);
    await s.b.clock.advance(REST_MS - SETTLE_MS);
    expect(m.view.get().waits).toBe(false);
    await m.tapOption("2");
    expect(shows(m)[1]).toBe("Question 2 of 3");
    m.close(); await settle();
  });
});

describe("a sheet over a question is that question's", () => {
  it("itGoesWhenTheScreenAsksAnotherQuestionOfTheForm", async () => {
    const s = await staged(), m = await opened(s);
    const over = new ItemOver<string>(s.b.session.purges);
    const sheet = formWords(() => m.view.get().shown, "", (text) => m.answerWords(text));
    expect(over.open(m.view.get(), { kind: "reply", text: sheet, local: true }, "the Reply")).toBe(true);
    expect([over.drawn(m.view.get(), false).sheet?.at, formPlace(m.view.get())]).toEqual(["1", "1"]);
    sheet.type("Ochre");
    await sheet.send();
    // His words are the question's answer, the sheet has ended, and the second question's screen draws none.
    expect([sheet.state.get().closed, shows(m)[1], s.b.session.forms.stand(s.form)?.answers.get(1), over.drawn(m.view.get(), false).sheet]).toEqual(["sent", "Question 2 of 3", { text: "Ochre" }, null]);
    // By the rule itself: a sheet opened at one place of the form stands at no other, one that names a place no question has (the review's,
    // until J255) at none, and one that names no place on no form's own screen.
    const at = (question: number): ItemView => ({ ...m.view.get(), whole: { question, answers: [], sends: false } });
    const open = { kind: "reply" as const, itemId: s.form.id };
    expect([sheetStands({ ...open, at: "2" }, at(2), false), sheetStands({ ...open, at: "2" }, at(3), false), sheetStands({ ...open, at: "review" }, at(3), false),
      sheetStands(open, at(2), false), formPlace(at(3))]).toEqual([true, false, false, false, "3"]);
    expect([formPlace(null), formPlace({ ...m.view.get(), whole: null }), stepItem(s.form, 2)?.ask]).toEqual([null, null, TOOLS]);
    over.gone();
    m.close(); await settle();
  });
});

// J251 (John, 2026-12-21: "Once I click to select something for question one, the inbox item should actually update to
// show question two of four with the buttons for those questions. And I can still, as always, select that item and read
// the full context for answering those questions on the right-hand side"): the form's row reads the session's own draft,
// the answers that the form's screen keeps and draws, through the device's marks the session hands the list; and its
// press on the last question without an answer is the one write that that answer on the form's screen makes (J255).
describe("the form's row in the list follows the form, a question at a time (J251)", () => {
  // The four-question form on the page, its screen reading it whole.
  const fourStaged = (): Promise<Stage> => staged("claude", { given: fourQuestionForm("event"), whole: fourQuestionDocument("whole") });
  // The form's row as the list draws it, of the session's own marks: its step's mark, its line, and its buttons.
  const row = (s: Stage): unknown[] => {
    const local = s.b.session.local.get(), shown = presentRow(s.form, local, s.b.clock.now(), "UTC");
    return [shown.marks.find((mark) => mark.kind === "step"), shown.line, rowActions(s.form, local, true, false).options.map((action) => (action.type === "answer" ? action.title : action.type))];
  };

  it("followsAPressOnTheRowAndAnAnswerOnTheFormsScreenToItsLastQuestion", async () => {
    const s = await fourStaged();
    expect(row(s)).toEqual([{ kind: "step", text: "Question 1 of 4" }, PAINT, ["Moss green", "Barn red", "Slate grey"]]);
    // A press on its row: the rows hand the choice to the session's answers of its forms (the stream's screen, `choose`).
    expect(s.b.session.forms.choose(s.form, 1, "2")).toBe(true);
    expect(row(s)).toEqual([{ kind: "step", text: "Question 2 of 4" }, SHELF, ["Shelf 1", "Shelf 2", "Shelf 3", "Shelf 4", "more"]]);
    // The form's screen beside the list asks that question, and an answer there moves the row to the third, which takes several.
    const m = await opened(s);
    expect(shows(m)[1]).toBe("Question 2 of 4");
    await m.tapOption("3");
    expect([shows(m)[1], row(s)]).toEqual(["Question 3 of 4", [{ kind: "step", text: "Question 3 of 4" }, TOOLS, []]]);
    await s.b.clock.advance(SETTLE_MS);
    m.toggleOption("2");
    await m.submitChecked();
    expect([shows(m)[1], row(s)]).toEqual(["Question 4 of 4", [{ kind: "step", text: "Question 4 of 4" }, GATE_ASK, ["Moss green", "Barn red", "Slate grey"]]]);
    // The last: the screen beside the list asks it, his three answers under it, and its answer sends the form, on the screen or on the row
    // (J255): no review and no Submit answers come after it.
    expect([m.view.get().whole?.sends, m.view.get().whole?.answers.map((one) => one.said), rowActions(s.form, s.b.session.local.get(), true, false).options[0]]).toEqual([true,
      ["Barn red", "Shelf 3", "Spirit level"], { type: "answer", key: "1", title: "Moss green", label: "Moss green", recommended: false, question: 4, whole: true }]);
    // Nothing was sent, and nothing asked of hera for it.
    expect(sentTo(s.b.f, "POST", s.path)).toEqual([]);
    m.close(); await settle();
  });

  it("theLastAnswerOnTheRowSendsTheWriteThatTheLastAnswerOnTheScreenSendsUnderTheSameStrip", async () => {
    // Two pages with the same answers: one answers the last question on the form's screen, the other on the form's row in the list.
    const onScreen = await staged(), screen = await opened(onScreen);
    await answeredTwo(onScreen, screen);
    onScreen.b.f.on("POST", onScreen.path, held(onScreen));
    expect(await screen.tapOption("4")).toEqual({ type: "held", holdId: H });
    const strip = onScreen.b.session.flow.strip.get();
    screen.close();
    const list = await staged(), beside = await opened(list);
    await answeredTwo(list, beside);
    beside.close();
    // The row's button for the fourth shelf is an answer, of the last question, that sends the form whole.
    const [, , , fourth] = rowActions(list.form, list.b.session.local.get(), true, false).options;
    expect(fourth).toEqual({ type: "answer", key: "4", title: "Shelf 4", label: "Shelf 4", recommended: false, question: 3, whole: true });
    // Its press, as the rows make it (stream/rowWrites.ts, `send`): the choice is kept, and the form's write made at once.
    list.b.f.on("POST", list.path, held(list));
    expect(list.b.session.forms.choose(list.form, 3, "4")).toBe(true);
    expect(await list.b.session.submitForm(rowVersion(list.form), "screen")).toEqual({ type: "held", holdId: H });
    // The same body, but for the write's own id; the same strip, its Undo and the hold it undoes; the item sending, as it is after the screen's.
    const own = (body: Record<string, unknown>): Record<string, unknown> => ({ ...body, answer_id: "" });
    expect([bodiesTo(list.b.f, list.path).map(own), bodiesTo(list.b.f, list.path).length]).toEqual([bodiesTo(onScreen.b.f, onScreen.path).map(own), 1]);
    expect([list.b.session.flow.strip.get(), strip?.text, strip?.undoable]).toEqual([strip, SUBMITTING, true]);
    expect([[...list.b.session.local.get().sending], [...onScreen.b.session.local.get().sending]]).toEqual([[list.form.id], [onScreen.form.id]]);
    await settle();
  });

  it("aRefusalOfTheRowsWriteDoesToHisAnswersWhatARefusalOfTheScreensDoes", async () => {
    // hera names the first question: his answers stand, the form's screen opens there, and its row reads it, each of its buttons sending the
    // form again (the coordinator's ruling of 2026-12-21); she says that the item changed: they are let go.
    const s = await staged(), m = await opened(s);
    await answeredTwo(s, m);
    m.close();
    s.b.session.forms.choose(s.form, 3, "4");
    s.b.f.on("POST", s.path, { status: 422, json: { error: { code: "invalid_choice", reason: "Not an option of this question.", args: { question: 1 }, retry_after_s: null } } });
    expect(await s.b.session.submitForm(rowVersion(s.form))).toEqual({ type: "refused", line: "Not an option of this question.", code: "invalid_choice", question: 1 });
    expect([s.b.session.forms.stand(s.form)?.question, s.b.session.forms.stand(s.form)?.answers.size, s.b.session.forms.next(s.form)]).toEqual([1, 3, 1]);
    expect(rowActions(s.form, s.b.session.local.get(), true, false).options.map((action) => (action.type === "answer" ? [action.key, action.question, action.whole] : action.type)))
      .toEqual([["1", 1, true], ["2", 1, true], ["3", 1, true]]);
    // The row's press on another paint is the form's write again, with the other answers as they stood.
    s.b.f.on("POST", s.path, { status: 409, json: { error: { code: "item_changed", reason: "This question changed.", args: {}, retry_after_s: null } } });
    expect(s.b.session.forms.choose(s.form, 1, "1")).toBe(true);
    expect(await s.b.session.submitForm(rowVersion(s.form))).toMatchObject({ type: "refused", code: "item_changed" });
    expect(answersSent(s)[1]).toEqual([{ choice: "1" }, { choices: ["1", "3"] }, { choice: "4" }]);
    expect([s.b.session.forms.stand(s.form), s.b.session.forms.next(s.form)]).toEqual([{ question: 1, answers: new Map() }, 1]);
    // With no answer to a question, nothing is sent.
    const before = sentTo(s.b.f, "POST", s.path).length;
    expect([await s.b.session.submitForm(rowVersion(s.form)), sentTo(s.b.f, "POST", s.path).length - before]).toEqual([null, 0]);
    await settle();
  });
});
