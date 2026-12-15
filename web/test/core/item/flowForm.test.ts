// The one write of a form's answers (C8.30; J221; the forms' design, 2 and
// A3 to A5): its body, to the letter of the gateway's vector file; the strip
// and the device's marks at the press; its Undo; what hera's refusals do;
// and that nothing of it waits in the outbox. hera is scripted, and what a
// sync would bring is handed to the session as hera serves it. Every
// character outside ASCII is written as its escape.
import { describe, expect, it } from "vitest";
import * as L from "../../../src/core/lines";
import type { Item } from "../../../src/core/wire/item";
import { formatWireTime, parseWireTime } from "../../../src/core/wire/time";
import { TestClock, settle } from "../../support/clock";
import { formItem, formVector } from "../../support/formVectors";
import type { VectorName } from "../../support/formVectors";
import { refusal } from "../../support/pages";
import type { Answer as Scripted } from "../../support/scriptedFetch";
import { CONNECTION, DEVICE, H, answerOf, bench, bodiesTo, change, deletes, holdOf, live, recordsOf, sentTo, show } from "../../support/session";
import type { Bench } from "../../support/session";

// The answers the vector file's writes carry.
const CLAUDE_ANSWERS = [{ choice: "2" }, { choices: ["1", "3"] }, { text: "The top one, by the window" }] as const;
const PI_ANSWERS = [{ choice: "1" }] as const;
const SUBMITTING = "Submitting answers \u00B7 shed-notes \u00B7 Undo";

// The moment the vector's writes were given at, which the clock stands at.
function givenAt(name: VectorName): number {
  const at = parseWireTime(String(formVector(name).write?.["given_at"]));
  if (at === null) throw new Error("the vector's write has no time");
  return at;
}

// A page that is visible, hera heard, at the moment of the vector's write, with the form `name` in its stream.
async function onTheForm(name: VectorName = "claude"): Promise<{ b: Bench; form: Item; path: string }> {
  const b = await bench({ clock: new TestClock(givenAt(name)) });
  await live(b);
  const form = formItem(name, "whole");
  await b.session.changed(change({ items: [form.id], snapshots: [formItem(name, "event")], serverTime: formatWireTime(b.clock.now()) }));
  await settle();
  return { b, form, path: answerOf(form.id) };
}

// hera's 202 for the write `answerId` to `form`, held 3 s from the clock's moment, under her own line for it.
function held(b: Bench, form: Item, answerId: string | null, text: string = SUBMITTING): Scripted {
  return { status: 202, json: { hold_id: H, due_at: formatWireTime(b.clock.now() + 3000), op: "answer", target: form.id, answer_id: answerId, message_id: null, replayed: false,
    receipt: { state: "held", code: "form", text, at: formatWireTime(b.clock.now()) } } };
}

// hera's refusal of `code` that names the question `question`, from 1, as C8.30 has it.
function refusesQuestion(status: number, code: string, reason: string, question: number): Scripted {
  return { status, json: { error: { code, reason, args: { question }, retry_after_s: null } } };
}

describe("the body of a form's one write (A3)", () => {
  it("isTheVectorFilesForBothFormsFromAnEventAndFromTheWholeRead", async () => {
    for (const [name, answers] of [["claude", CLAUDE_ANSWERS], ["pi", PI_ANSWERS]] as const) {
      const expected = formVector(name).write;
      if (expected === null) throw new Error("the vector has a write");
      for (const served of ["whole", "event"] as const) {
        const { b, form, path } = await onTheForm(name);
        b.f.on("POST", path, held(b, form, String(expected["answer_id"])));
        const result = await b.session.flow.answerForm(show(formItem(name, served)), answers, "screen", String(expected["answer_id"]));
        expect(result, name + " " + served).toEqual({ type: "held", holdId: H });
        expect(bodiesTo(b.f, path), name + " " + served).toEqual([expected]);
        // Exactly one of the three keys in each answer, and no `choices` beside the form.
        const sent = bodiesTo(b.f, path)[0] ?? {};
        expect(Object.keys(sent).sort()).toEqual(["answer_id", "choice", "condition", "display_digest", "form", "given_at", "hold_ms", "outbox", "path"]);
        await settle();
      }
    }
  });

  it("returnSubmitsByTheKeyboardsPathUnderAnIdOfItsOwn", async () => {
    const { b, form, path } = await onTheForm();
    b.f.on("POST", path, held(b, form, null));
    expect((await b.session.flow.answerForm(show(form), CLAUDE_ANSWERS, "keyboard")).type).toBe("held");
    const sent = bodiesTo(b.f, path)[0] ?? {};
    expect([sent["path"], sent["outbox"], sent["choice"], sent["condition"], /^[0-9a-f-]{36}$/.test(String(sent["answer_id"]))]).toEqual(["keyboard", false, null, null, true]);
    expect((sent["form"] as { from: number }).from).toBe(1);
    await settle();
  });
});

describe("the strip, the marks and the Undo of a form's write", () => {
  it("theStripSaysSubmittingAnswersWithUndoThroughTheHoldAndTheBarSendingAnswers", async () => {
    const { b, form, path } = await onTheForm();
    let open: () => void = () => undefined;
    const opened = new Promise<void>((resolve) => { open = resolve; });
    b.f.on("POST", path, () => opened.then(() => held(b, form, null)));
    const submitting = b.session.flow.answerForm(show(form), CLAUDE_ANSWERS, "screen");
    // At the press, before hera has answered: the strip, with Undo, and the item on its way under `Sending answers`.
    expect(b.session.flow.strip.get()).toMatchObject({ text: SUBMITTING, undoable: true, target: form.id });
    const marks = b.session.flow.marks.get();
    expect([[...marks.sending], marks.sendingLines.get(form.id), marks.stepwise]).toEqual([[form.id], "Sending answers", undefined]);
    // A second Submit, and one option from elsewhere, are refused with the write's line, and nothing more is sent.
    expect(await b.session.flow.answerForm(show(form), CLAUDE_ANSWERS, "screen")).toEqual({ type: "refused", line: SUBMITTING });
    open();
    expect(await submitting).toEqual({ type: "held", holdId: H });
    expect(b.session.flow.strip.get()).toMatchObject({ text: SUBMITTING, undoable: true, holdId: H });
    expect(sentTo(b.f, "POST", path)).toHaveLength(1);
    await settle();
  });

  it("oneUndoTakesTheWholeWriteBack", async () => {
    const { b, form, path } = await onTheForm();
    b.f.on("POST", path, held(b, form, null));
    b.f.on("DELETE", holdOf(H), { status: 200, json: { hold_id: H, state: "cancelled", op: "answer", target: form.id } });
    await b.session.flow.answerForm(show(form), CLAUDE_ANSWERS, "screen");
    expect(await b.session.flow.undo()).toEqual({ type: "undone" });
    expect([deletes(b.f), [...b.session.flow.marks.get().sending], b.session.flow.strip.get()?.undoable ?? false]).toEqual([[holdOf(H)], [], false]);
    await settle();
  });

  it("herasWordOfEachQuestionEnteredIsTheItemsLineAndRecordedEndsIt", async () => {
    const { b, form, path } = await onTheForm();
    b.f.on("POST", path, held(b, form, null));
    await b.session.flow.answerForm(show(form), CLAUDE_ANSWERS, "screen");
    const answerId = String((bodiesTo(b.f, path)[0] ?? {})["answer_id"]);
    const answered = (state: string, code: string | null, text: string): Item => ({ ...formItem("claude", "event"), rev: 5, state: state === "recorded" ? "answered" : "sending",
      answer: { answer_id: answerId, by: "app", device_id: DEVICE, via: null, path: "screen", choice: null, choices: null, condition: null, text: null,
        given_at: formatWireTime(b.clock.now()), hold_id: null, due_at: null, receipt: { state, code, text, at: formatWireTime(b.clock.now()) }, decision: null } });
    await b.clock.advance(3000);
    for (const [code, text] of [["answers", "Sending answers"], ["entered", "Entered 1 of 3"], ["entered", "Entered 2 of 3"]] as const) {
      const now = answered("sending", code, text);
      await b.session.changed(change({ items: [form.id], snapshots: [now] }));
      expect([b.session.flow.marks.get().sendingLines.get(form.id), [...b.session.flow.marks.get().sending]], text).toEqual([text, [form.id]]);
    }
    await b.session.changed(change({ items: [form.id], snapshots: [{ ...answered("recorded", null, "\u2713 Recorded"), stream: null }] }));
    expect([[...b.session.flow.marks.get().sending], b.session.flow.strip.get()?.text, b.session.flow.strip.get()?.tone]).toEqual([[], "\u2713 Recorded", "success"]);
    await settle();
  });
});

describe("what the device refuses of a form's write", () => {
  it("answersThatAreNotOneForEachQuestionFromTheStepEachFittingItsOwn", async () => {
    const { b, form, path } = await onTheForm();
    const flow = b.session.flow, changed = { type: "refused", line: "The form changed: answer it again." };
    expect(await flow.answerForm(show(form), [{ choice: "2" }, { choices: ["1", "3"] }], "screen")).toEqual(changed);
    expect(await flow.answerForm(show(form), [...CLAUDE_ANSWERS, { choice: "1" }], "screen")).toEqual(changed);
    expect(await flow.answerForm(show(form), [{ choice: "2" }, { choice: "1" }, { choice: "1" }], "screen")).toEqual(changed);
    expect(await flow.answerForm(show(form), [{ choice: "2" }, { choices: ["3", "1"] }, { choice: "1" }], "screen")).toEqual(changed);
    // A form that says no questions, and an item that is no form, take no such write.
    const stepwise = { ...form, form: { step: 1, steps: 4, review: false, questions: null } };
    expect(await flow.answerForm(show(stepwise), CLAUDE_ANSWERS, "screen")).toEqual(changed);
    // A withheld item is not the device's to act on.
    expect(await flow.answerForm(show(formItem("positron", "event")), CLAUDE_ANSWERS, "screen")).toEqual({ type: "refused", line: L.answerInThePane });
    expect([sentTo(b.f, "POST", path), [...flow.marks.get().sending]]).toEqual([[], []]);
    // The pi form stands at its second step: one answer, and not two.
    const pi = formItem("pi", "whole");
    expect(await flow.answerForm(show(pi), [{ choice: "1" }, { choice: "1" }], "screen")).toEqual(changed);
    await settle();
  });

  it("offlineItIsRefusedWithTheOfflineLineAndNothingWaitsInTheOutbox", async () => {
    const { b, form, path } = await onTheForm();
    b.session.connectionChanged("backoff", CONNECTION);
    await settle();
    expect(await b.session.flow.answerForm(show(form), CLAUDE_ANSWERS, "screen")).toEqual({ type: "refused", line: "Offline: answer it when hera is reachable." });
    expect([sentTo(b.f, "POST", path), [...b.session.flow.marks.get().sending], [...b.session.flow.marks.get().queued], await recordsOf(b.db, "outbox")]).toEqual([[], [], [], []]);
    expect(b.session.flow.strip.get()).toMatchObject({ text: "Offline: answer it when hera is reachable.", undoable: false });
    await settle();
  });

  it("aCallThatGotNoReplyIsTriedOnceMoreUnderItsIdAndIsThenUncertainNeverQueued", async () => {
    const { b, form, path } = await onTheForm();
    b.f.on("POST", path, { fail: true });
    const result = await b.session.flow.answerForm(show(form), CLAUDE_ANSWERS, "screen");
    expect(result.type).toBe("uncertain");
    const sent = bodiesTo(b.f, path);
    expect([sent.length, sent[0]?.["answer_id"] === sent[1]?.["answer_id"], sent[1]?.["outbox"]]).toEqual([2, true, false]);
    expect([await recordsOf(b.db, "outbox"), [...b.session.flow.marks.get().queued]]).toEqual([[], []]);
    expect(b.session.flow.strip.get()?.text).toBe("No reply from hera \u00B7 answers \u00B7 shed-notes \u00B7 it may not have been sent");
    await settle();
  });
});

describe("hera's refusals of a form's write (A4)", () => {
  it("aRefusalOfOneAnswerSaysItsCodeAndItsQuestionAndTheStripThatTheAnswersWereNotSent", async () => {
    const { b, form, path } = await onTheForm();
    b.f.on("POST", path, refusesQuestion(422, "invalid_choice", "Not an option of this question.", 2));
    expect(await b.session.flow.answerForm(show(form), CLAUDE_ANSWERS, "screen")).toEqual({ type: "refused", line: "Not an option of this question.", code: "invalid_choice", question: 2 });
    const marks = b.session.flow.marks.get();
    expect([[...marks.sending], [...marks.returned], marks.stepwise]).toEqual([[], [form.id], undefined]);
    expect(b.session.flow.strip.get()).toMatchObject({ text: "Not sent \u00B7 answers \u00B7 shed-notes \u00B7 Not an option of this question.", undoable: false });
    await settle();
  });

  it("thatTheItemChangedIsToldToWhoeverShowsItAndNamesNoQuestion", async () => {
    const { b, form, path } = await onTheForm();
    const told: string[] = [];
    b.session.onItemChanged((id) => told.push(id));
    b.f.on("POST", path, { status: 409, json: refusal("item_changed", "Item changed: look again.") });
    expect(await b.session.flow.answerForm(show(form), CLAUDE_ANSWERS, "screen")).toEqual({ type: "refused", line: "Item changed: look again.", code: "item_changed" });
    expect([told, b.session.flow.marks.get().stepwise]).toEqual([[form.id], undefined]);
    await settle();
  });

  it("aGatewayThatDoesNotTakeTheWriteLeavesTheFormToItsStepsForTheSession", async () => {
    const { b, form, path } = await onTheForm();
    const flow = b.session.flow;
    // Until then one option from elsewhere answers nothing of the form: the flow says where it is answered, and sends nothing.
    for (const by of ["screen", "keyboard", "swipe"] as const)
      expect(await flow.answer(show(form), "2", null, by), by).toEqual({ type: "refused", line: "A form of several questions: open it to answer." });
    expect(sentTo(b.f, "POST", path)).toEqual([]);
    // hera refuses the body as one she cannot read, and names no question: a gateway that does not know `form`, after a rollback.
    b.f.on("POST", path, { status: 400, json: refusal("malformed", "Could not read the request.") });
    expect(await flow.answerForm(show(form), CLAUDE_ANSWERS, "screen")).toEqual({ type: "refused", line: "Could not read the request.", code: "malformed" });
    expect([...(flow.marks.get().stepwise ?? [])]).toEqual([form.id]);
    expect([...(b.session.local.get().stepwise ?? [])]).toEqual([form.id]);
    // From then on the step's one option is an answer as it ever was, by the answer's own body.
    b.f.on("POST", path, held(b, form, null, "Chosen"));
    expect((await flow.answer(show(form), "2", null, "screen")).type).toBe("held");
    const step = bodiesTo(b.f, path).at(-1) ?? {};
    expect([step["choice"], "form" in step]).toEqual(["2", false]);
    await settle();
  });

  it("aMalformedAnswerOfOneQuestionAndAProxysRefusalLeaveTheFormWhole", async () => {
    const { b, form, path } = await onTheForm();
    b.f.on("POST", path, refusesQuestion(400, "malformed", "Could not read the request.", 2));
    expect(await b.session.flow.answerForm(show(form), CLAUDE_ANSWERS, "screen")).toEqual({ type: "refused", line: "Could not read the request.", code: "malformed", question: 2 });
    expect(b.session.flow.marks.get().stepwise).toBeUndefined();
    // What a proxy answers under 500 is no word of hera's: no code, and nothing concluded of the form.
    b.f.on("POST", path, { status: 400, text: "<html>Bad Request</html>" });
    const proxied = await b.session.flow.answerForm(show(form), CLAUDE_ANSWERS, "screen");
    expect([proxied.type, "code" in proxied, b.session.flow.marks.get().stepwise]).toEqual(["refused", false, undefined]);
    await settle();
  });
});
