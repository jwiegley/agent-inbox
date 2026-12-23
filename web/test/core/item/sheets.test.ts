// The sheets of an item (S6.4, S6.9, C3.3; the design, 7.6 and section 8): a
// Reply's and a No, then chat's text, which no refusal loses; the version an
// answer is sent against, the one on screen at the tap; the question hera
// asks before a text goes as a command; and a steward's letter with its
// condition, which travel on the answer call. The plan's own cases first,
// each under the plan's name, then this client's own.
//
// The world is flowText.test.ts's, copied: a real client over a scripted
// hera, stores of its own, the clock at T0. A version is the first one a
// screen's copies keep of a decoded sample.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { digestOfItem } from "../../../src/core/digest";
import { AnswerFlow } from "../../../src/core/item/answerFlow";
import type { FlowDeps, FlowResult } from "../../../src/core/item/answerFlow";
import type { Shown } from "../../../src/core/item/copies";
import { ConditionSheet, KeptLetters, TextSheet, formWords, withoutLoneSurrogates } from "../../../src/core/item/sheets";
import { GatewayClient } from "../../../src/core/net/client";
import { STORES, openDb, requested } from "../../../src/core/store/db";
import { DraftStore, conditionKey } from "../../../src/core/store/drafts";
import { Outbox } from "../../../src/core/store/outbox";
import type { Item } from "../../../src/core/wire/item";
import { TestClock, settle } from "../../support/clock";
import { GENERATOR_B64URL, T0, scalarOneKey } from "../../support/keys";
import { TestLocks } from "../../support/locks";
import { item, refusal } from "../../support/pages";
import { ORIGIN, ScriptedFetch } from "../../support/scriptedFetch";
import type { Answer as Scripted, SentRequest } from "../../support/scriptedFetch";
import { DEVICE, show } from "../../support/session";

// The body of `request`, as the object its JSON spells.
const bodyOfRequest = (request: SentRequest): Record<string, unknown> => JSON.parse(new TextDecoder().decode(request.body)) as Record<string, unknown>;

const H = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b";
const A = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10";
const ACCEPTED = { hold_id: H, due_at: "2026-11-07T22:20:08.000Z", op: "answer", target: "qna:2b3b5c56de32", answer_id: A, message_id: null, replayed: false,
  receipt: { state: "held", code: null, text: "Answered 1 \u00B7 ares-pipeline \u00B7 Undo", at: "2026-11-07T22:20:05.000Z" } };

// hera's 202 for the Reply `request`: ACCEPTED as a Reply's, under the message id the request carried.
function replyAccepted(request: SentRequest): Record<string, unknown> {
  return { ...ACCEPTED, op: "reply", answer_id: null, message_id: bodyOfRequest(request).message_id,
    receipt: { state: "held", code: "reply", text: "Replied \u00B7 ares-pipeline \u00B7 Undo", at: "2026-11-07T22:20:05.000Z" } };
}

// The paths of the samples' calls: the poll's Reply, the permission dialog's Chat, the steward question's answer.
const REPLY = "/v1/items/qna:2b3b5c56de32/reply";
const CHAT = "/v1/items/qna:4e7a1c9b0d2f/chat";
const ANSWER = "/v1/items/stq:ingest-steward:ingest-2/answer";
// The chat hera names for a held Chat on the permission dialog: its session's.
const PERMISSION_CHAT = "chat:c3d4e5f6-1794010000";

const ONE_LINE = "One line only: no line break or tab.", NOT_SENT = "Not sent \u00B7 Send", ASKS_COMMAND = "Send as a command?";
const TOO_LONG = "Too long: at most 300 characters.";

// A flow over a scripted hera, with stores of its own on `db`, a fresh
// database unless one is given: a real client for the device 7c1e2b9a40d3, a
// hold of 3 s, and the clock at T0 in UTC. `over` stands in place of the
// flow's own dependencies.
async function world(over: Partial<FlowDeps> = {}, db?: IDBDatabase): Promise<{ f: ScriptedFetch; flow: AnswerFlow; db: IDBDatabase; drafts: DraftStore }> {
  const f = new ScriptedFetch(), clock = new TestClock(T0);
  const identity = { deviceId: DEVICE, privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
  const client = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout });
  const store = db ?? await openDb(new IDBFactory());
  const drafts = new DraftStore(store);
  const flow = new AnswerFlow({ client, outbox: new Outbox(store, DEVICE), drafts, locks: new TestLocks().port(), holdMs: () => 3000, offline: () => false,
    now: clock.now, timeZone: "UTC", deviceId: DEVICE, ...over });
  await flow.start();
  return { f, flow, db: store, drafts };
}

describe("the sheets: the plan's own cases", () => {
  let f: ScriptedFetch;
  let flow: AnswerFlow;
  let offline: boolean;
  // c17-poll-r6 as shown: its Reply goes via `router-text`.
  const version = show(item("c17-poll-r6"));
  const sentBody = (i: number): Record<string, unknown> => bodyOfRequest(f.requests[i]!);

  beforeEach(async () => {
    offline = false;
    ({ f, flow } = await world({ offline: () => offline }));
  });

  it("theSheetKeepsTheTextThroughEveryRefusal", async () => {
    const sheet = new TextSheet(flow, "reply", () => version);
    sheet.type("first line\nsecond line");
    await sheet.send();
    expect(sheet.state.get()).toMatchObject({ text: "first line\nsecond line", line: "One line only: no line break or tab.", closed: null });
    expect(f.requests).toEqual([]);
    sheet.type("Rename the columns only.");
    expect(sheet.state.get().line).toBeNull();
    offline = true; await sheet.send();
    expect(sheet.state.get()).toMatchObject({ text: "Rename the columns only.", line: "Not sent \u00B7 Send", closed: null });
    offline = false; f.on("POST", REPLY, (request) => ({ status: 202, json: replyAccepted(request) }));
    await sheet.send();
    expect(sheet.state.get().closed).toBe("sent");
    expect(new TextSheet(flow, "reply", () => version).state.get().text).toBe("");       // the draft left the sheet at the 202
  });

  // His own words on a poll of suggested replies (`Submit custom response`; CC-234, CC-239) go into the session as a chat's message: the sheet takes
  // several lines and says its limit, and what he typed goes whole. On a held call, whose Reply goes the same way, it takes one line as before.
  it("theWordsOfASuggestedRepliesPollGoWholeOnSeveralLinesAndAHoldsStayOne", async () => {
    const words = "Approve it, but:\n- only the fixture store", via = { enabled: true, via: "native-text", reason: null }, base = item("c17-poll-r6");
    const asked = (call: string): Shown<Item> => show({ ...base, escapes: { ...base.escapes, reply: via }, native: { ...base.native, tool_use_id: call } });
    f.on("POST", REPLY, (request) => ({ status: 202, json: replyAccepted(request) }));
    const hold = new TextSheet(flow, "reply", () => asked("pi-warden-hold:c1"));
    hold.type(words);
    await hold.send();
    expect([hold.hint, hold.state.get().line, f.requests.length]).toEqual(["One line, at most 500 characters", ONE_LINE, 0]);
    hold.type("");
    const poll = asked("suggested-reply:m1"), sheet = new TextSheet(flow, "reply", () => poll);
    expect(sheet.hint).toBe("At most 4,000 characters");
    sheet.type("x".repeat(4001));
    await sheet.send();
    expect([sheet.state.get().line, f.requests.length]).toEqual(["Too long: at most 4000 characters.", 0]);
    // The line stands while what he types is still too long, and goes with the first text that can go, before any Send.
    sheet.type("x".repeat(4002));
    expect(sheet.state.get().line).toBe("Too long: at most 4000 characters.");
    sheet.type(words);
    expect(sheet.state.get().line).toBeNull();
    await sheet.send();
    expect([sheet.state.get().closed, f.requests.length, sentBody(0)["text"]]).toEqual(["sent", 1, words]);
  });

  // Review Focus 1.
  it("aSheetSendsAgainstTheVersionOnScreenAtTheTap", async () => {
    const v1 = version, v2 = show(item("c17-poll-r6", { ask: "Write the migration for both files?" }));
    expect(await digestOfItem(v2.item)).not.toBe(await digestOfItem(v1.item));
    let onScreen: Shown<Item> | null = v1;
    const sheet = new TextSheet(flow, "reply", () => onScreen);
    sheet.type("Both, one migration.");
    f.on("POST", REPLY, (request) => ({ status: 202, json: replyAccepted(request) }));
    onScreen = v2;
    await sheet.send();
    expect(f.requests.length).toBe(1);
    expect(sentBody(0)).toMatchObject({ text: "Both, one migration.", display_digest: await digestOfItem(v2.item) });
    expect(sheet.state.get().closed).toBe("sent");

    // With no version on screen, as after a purge took a Positron item's text, nothing is sent and the text stays.
    const other = await world();
    onScreen = v1;
    const purged = new TextSheet(other.flow, "reply", () => onScreen);
    purged.type("Both, one migration.");
    onScreen = null;
    await purged.send();
    expect(other.f.requests).toEqual([]);
    expect(purged.state.get()).toMatchObject({ text: "Both, one migration.", line: null, sending: false, closed: null });
  });

  it("aCommandLikeTextAsksFirst", async () => {
    const dialog = show(item("permission-r8"));
    // hera asks first about a text its composer would take as a command, and holds it once the body says John confirmed it.
    const asksFirst = (request: SentRequest): Scripted => {
      const body = bodyOfRequest(request);
      if (body.as_command !== true) return { status: 422, json: refusal("confirm_command", ASKS_COMMAND) };
      return { status: 202, json: { ...ACCEPTED, op: "chat", target: "qna:4e7a1c9b0d2f", answer_id: null, message_id: body.message_id, chat_id: PERMISSION_CHAT,
        receipt: { state: "held", code: null, text: "No, then chat \u00B7 ingest-worker-2 \u00B7 Undo", at: "2026-11-07T22:20:05.000Z" } } };
    };
    f.on("POST", CHAT, asksFirst);
    const sheet = new TextSheet(flow, "noThenChat", () => dialog);
    sheet.type("/compact");
    await sheet.send();
    expect(sheet.state.get()).toMatchObject({ text: "/compact", asksCommand: true, line: "Send as a command?", sending: false, closed: null });
    // The question is the sheet's own: the draft's line, which would repeat it under the field, is cleared, and the text is kept.
    expect(flow.sheetDrafts.get().get("qna:4e7a1c9b0d2f")).toMatchObject({ text: "/compact", line: null });
    await sheet.answerCommand(true);
    expect(f.requests.length).toBe(2);
    expect(sentBody(1)).toMatchObject({ message_id: sentBody(0).message_id, as_command: true, text: "/compact" });
    expect(sentBody(0).as_command).toBe(false);
    expect([sheet.state.get().closed, sheet.state.get().asksCommand, sheet.chatId]).toEqual(["sent", false, PERMISSION_CHAT]);

    // No: nothing more is sent, and the text stays in the sheet, with no line under it.
    const other = await world();
    other.f.on("POST", CHAT, asksFirst);
    const declined = new TextSheet(other.flow, "noThenChat", () => dialog);
    declined.type("/compact");
    await declined.send();
    expect(declined.state.get().asksCommand).toBe(true);
    await declined.answerCommand(false);
    expect(other.f.requests.length).toBe(1);
    expect(declined.state.get()).toEqual({ text: "/compact", line: null, sending: false, asksCommand: false, closed: null });
    // An answer to a question that is not asked does nothing.
    await declined.answerCommand(true);
    expect(other.f.requests.length).toBe(1);
  });

  it("aStewardsLetterAndConditionGoOnTheAnswerCall", async () => {
    const steward = show(item("steward-ready"));
    f.on("POST", ANSWER, { status: 202, json: { ...ACCEPTED, target: "stq:ingest-steward:ingest-2" } });
    const sheet = new ConditionSheet(flow, () => steward);
    await sheet.send();                                                                  // no letter: nothing
    expect([f.requests, sheet.state.get()]).toEqual([[], { letter: null, text: "", line: null, sending: false, closed: false }]);
    sheet.choose("A"); sheet.type("y".repeat(301));
    await sheet.send();
    expect(sheet.state.get()).toMatchObject({ letter: "A", text: "y".repeat(301), line: "Too long: at most 300 characters.", closed: false });
    expect(f.requests).toEqual([]);
    sheet.type("only on the staging lock");
    expect(sheet.state.get().line).toBeNull();
    await sheet.send();
    expect(f.requests.map((request) => [request.method, request.path])).toEqual([["POST", ANSWER]]);
    expect(sentBody(0)).toMatchObject({ choice: "A", condition: "only on the staging lock", path: "screen" });
    expect(sheet.state.get().closed).toBe(true);

    // With an empty text the condition is null: the letter goes alone.
    const other = await world();
    other.f.on("POST", ANSWER, { status: 202, json: { ...ACCEPTED, target: "stq:ingest-steward:ingest-2" } });
    const alone = new ConditionSheet(other.flow, () => steward);
    alone.choose("B");
    await alone.send();
    expect(bodyOfRequest(other.f.requests[0]!)).toMatchObject({ choice: "B", condition: null });
    expect(alone.state.get().closed).toBe(true);
  });
});

describe("the sheets: this client's own cases", () => {
  const version = show(item("c17-poll-r6"));
  const POLL = "qna:2b3b5c56de32";

  // The pre-flight ruling on John's own text: half of a surrogate pair by
  // itself, as a paste cut inside an emoji leaves, is dropped as the text is
  // taken from the field, so that what he sees is what is sent. A whole pair
  // stays.
  it("aLoneSurrogateIsDroppedAsTheTextIsTaken", async () => {
    expect(withoutLoneSurrogates("a\uD83D\uDE00b")).toBe("a\uD83D\uDE00b");
    expect(withoutLoneSurrogates("a\uD83Db\uDE00c\uD83D\uDE00\uDE00")).toBe("abc\uD83D\uDE00");
    const { f, flow } = await world();
    const sheet = new TextSheet(flow, "reply", () => version);
    sheet.type("Rename \uD83D\uDE00 only\uD83D");
    expect(sheet.state.get().text).toBe("Rename \uD83D\uDE00 only");
    expect(flow.sheetDrafts.get().get(POLL)?.text).toBe("Rename \uD83D\uDE00 only");
    f.on("POST", REPLY, (request) => ({ status: 202, json: replyAccepted(request) }));
    await sheet.send();
    expect(bodyOfRequest(f.requests[0]!).text).toBe("Rename \uD83D\uDE00 only");
    const steward = new ConditionSheet(flow, () => show(item("steward-ready")));
    steward.type("only on staging\uDE00");
    expect(steward.state.get().text).toBe("only on staging");
  });

  // A sheet opens on the draft the flow keeps, with its line: the text a
  // refusal left; and the text an earlier visit left in the store, which the
  // flow finds with a wait, comes into a sheet John has not typed in.
  it("aSheetOpensOnTheDraftTheFlowKeepsAndTakesTheStoresTextOnceItIsFound", async () => {
    const first = await world({ offline: () => true });
    const sheet = new TextSheet(first.flow, "reply", () => version);
    sheet.type("Rename the columns only.");
    await sheet.send();
    expect(new TextSheet(first.flow, "reply", () => version).state.get()).toEqual({ text: "Rename the columns only.", line: NOT_SENT, sending: false, asksCommand: false,
      closed: null });
    // A sheet of the other form opens empty: the text is a Reply's.
    expect(new TextSheet(first.flow, "noThenChat", () => version).state.get().text).toBe("");
    await settle();
    expect(await first.drafts.get(POLL)).toBe("Rename the columns only.");

    // The page loaded again: another flow over the same database.
    const again = await world({}, first.db);
    const reopened = new TextSheet(again.flow, "reply", () => version);
    expect(reopened.state.get().text).toBe("");
    await settle();
    expect(reopened.state.get()).toMatchObject({ text: "Rename the columns only.", line: null });

    // What John typed meanwhile is not replaced by what the store held.
    const third = await world({}, first.db);
    const typing = new TextSheet(third.flow, "reply", () => version);
    typing.type("Both.");
    await settle();
    expect(typing.state.get().text).toBe("Both.");
    // A sheet that has ended takes nothing more.
    const fourth = await world({}, first.db);
    const ended = new TextSheet(fourth.flow, "reply", () => version);
    ended.end();
    await settle();
    expect(ended.state.get().text).toBe("");
  });

  // The line under the field stays only while the text still earns it: the
  // device's own judgement of the text as it now reads.
  // C8.19: a typed answer's sheet, a Reply via `native-text`. It says its own limit under the field, judges the text
  // against it at Send, and a line stays only while the text still earns it by that limit.
  it("aTypedAnswersSheetHoldsToFiveHundredAndSaysSo", async () => {
    const { flow } = await world();
    const of = item("c17-poll-r6");
    const typed = show({ ...of, escapes: { ...of.escapes, reply: { enabled: true, via: "native-text", reason: null } } });
    const sheet = new TextSheet(flow, "reply", () => typed);
    expect([sheet.hint, new TextSheet(flow, "reply", () => version).hint, new TextSheet(flow, "noThenChat", () => typed).hint])
      .toEqual(["One line, at most 500 characters", "One line, at most 2,000 characters", "One line, at most 2,000 characters"]);
    sheet.type("x".repeat(501));
    await sheet.send();
    expect(sheet.state.get().line).toBe("Too long: at most 500 characters.");
    sheet.type("x".repeat(502));
    expect(sheet.state.get().line).toBe("Too long: at most 500 characters.");
    sheet.type("x".repeat(500));
    expect(sheet.state.get().line).toBeNull();
    sheet.type("first\nsecond");
    await sheet.send();
    expect([sheet.state.get().line, sheet.state.get().text]).toEqual([ONE_LINE, "first\nsecond"]);
    // So is the field of a form's question that the screen asks itself (`formWords`), whatever the Reply of the version is.
    const forms = formWords(() => version, "", () => "Too long: at most 500 characters.");
    forms.type("x".repeat(501));
    await forms.send();
    forms.type("x".repeat(502));
    expect([forms.hint, forms.state.get().line]).toEqual(["One line, at most 500 characters", "Too long: at most 500 characters."]);
  });

  it("aLineStaysOnlyWhileTheTextStillEarnsIt", async () => {
    const { flow } = await world();
    const sheet = new TextSheet(flow, "reply", () => version);
    sheet.type("a\nb");
    await sheet.send();
    expect(sheet.state.get().line).toBe(ONE_LINE);
    sheet.type("a\nb and more");
    expect([sheet.state.get().line, flow.sheetDrafts.get().get(POLL)?.line]).toEqual([ONE_LINE, ONE_LINE]);
    sheet.type("a b and more");
    expect([sheet.state.get().line, flow.sheetDrafts.get().get(POLL)]).toMatchObject([null, { text: "a b and more", line: null }]);
    // An empty text sends nothing and says nothing.
    sheet.type("");
    await sheet.send();
    expect(sheet.state.get()).toEqual({ text: "", line: null, sending: false, asksCommand: false, closed: null });
    const steward = new ConditionSheet(flow, () => show(item("steward-ready")));
    steward.choose("A"); steward.type("y".repeat(301));
    await steward.send();
    steward.type("y".repeat(302));
    expect(steward.state.get().line).toBe(TOO_LONG);
    steward.type("y".repeat(300));
    expect(steward.state.get().line).toBeNull();
  });

  // While the send is out the text on screen is the one on its way: the
  // sheet says it is sending from the tap, takes no typing and no second
  // send, and an outcome the device cannot tell closes it without saying the
  // text was placed.
  it("aSendUnderWayTakesNoTypingAndAnUncertainOutcomeClosesTheSheetUnsaid", async () => {
    const { f, flow } = await world();
    let open: () => void = () => {};
    const opened = new Promise<void>((resolve) => {
      open = resolve;
    });
    // A 2xx that cannot be read.
    f.on("POST", REPLY, () => opened.then(() => ({ status: 202, text: "not json" })));
    const sheet = new TextSheet(flow, "reply", () => version);
    sheet.type("Both.");
    const sending = sheet.send();
    expect(sheet.state.get()).toMatchObject({ sending: true, line: null });
    sheet.type("Both, and more.");
    await sheet.send();
    expect(sheet.state.get().text).toBe("Both.");
    open();
    await sending;
    expect(f.requests.length).toBe(1);
    expect(sheet.state.get()).toEqual({ text: "Both.", line: null, sending: false, asksCommand: false, closed: "uncertain" });
    expect(sheet.chatId).toBeNull();
    // A closed sheet does nothing more.
    sheet.type("Again.");
    await sheet.send();
    expect([f.requests.length, sheet.state.get().text]).toEqual([1, "Both."]);
  });

  // The sheet is its item's: should the screen behind it come to show
  // another item, John's text is not sent to that one.
  it("aSheetSendsNothingToAnItemItDidNotOpenOn", async () => {
    const { f, flow } = await world();
    let onScreen: Shown<Item> = version;
    const sheet = new TextSheet(flow, "reply", () => onScreen);
    sheet.type("Both.");
    onScreen = show(item("c17-poll-r6", { id: "qna:0123456789ab" }));
    await sheet.send();
    expect([f.requests, sheet.state.get().closed]).toEqual([[], null]);
    let steward: Shown<Item> = show(item("steward-ready"));
    const letters = new ConditionSheet(flow, () => steward);
    letters.choose("Z");                                                                 // no letter of the question's
    expect(letters.state.get().letter).toBeNull();
    letters.choose("A");
    steward = show(item("steward-nix-ready"));
    await letters.send();
    expect([f.requests, letters.state.get().closed]).toEqual([[], false]);
  });

  // hera's refusal of a steward's answer keeps the sheet open on its line, the letter and the text in it.
  it("aRefusedConditionKeepsTheSheetOpenOnHerasLine", async () => {
    const { f, flow } = await world();
    f.on("POST", ANSWER, { status: 409, json: refusal("item_changed", "Item changed: look again.") });
    f.on("GET", "/v1/items/stq:ingest-steward:ingest-2", { status: 404, json: refusal("unknown_item", "No such item.") });
    const sheet = new ConditionSheet(flow, () => show(item("steward-ready")));
    sheet.choose("A"); sheet.type("only on the staging lock");
    await sheet.send();
    expect(sheet.state.get()).toEqual({ letter: "A", text: "only on the staging lock", line: "Item changed: look again.", sending: false, closed: false });
  });
});

// The screens' review, N12 (ruling Q20): a steward's letter and condition
// survive the sheet going by any way, as a text sheet's draft does: another
// item shown under it, the screen gone at the browser's Back, Escape. They
// are kept by item id, in memory alone, for as long as whoever holds the
// store does, the session of the pairing in force; a sheet opens on what is
// kept of its item, and what it sent is kept no more.
describe("a letter sheet's words are kept while the sheet is away", () => {
  const STEWARD = "stq:ingest-steward:ingest-2";
  const steward = show(item("steward-ready"));

  it("aLetterAndAConditionSurviveTheSheetGoingByAnyWay", async () => {
    const { f, flow } = await world();
    const kept = new KeptLetters();
    expect(new ConditionSheet(flow, () => steward, kept).state.get()).toEqual({ letter: null, text: "", line: null, sending: false, closed: false });
    const sheet = new ConditionSheet(flow, () => steward, kept);
    sheet.choose("B"); sheet.type("only on the staging lock");
    // The sheet is gone, however it went; another one, made for the same item, opens on the letter and the condition.
    const again = new ConditionSheet(flow, () => steward, kept);
    expect(again.state.get()).toEqual({ letter: "B", text: "only on the staging lock", line: null, sending: false, closed: false });
    // The line a refused Send left is kept with the words it is about, and goes with them.
    again.type("y".repeat(301));
    await again.send();
    expect(new ConditionSheet(flow, () => steward, kept).state.get()).toMatchObject({ letter: "B", text: "y".repeat(301), line: TOO_LONG });
    again.type("only on the staging lock");
    expect(new ConditionSheet(flow, () => steward, kept).state.get()).toMatchObject({ letter: "B", text: "only on the staging lock", line: null });
    // Another item's sheet opens on nothing of it.
    expect(new ConditionSheet(flow, () => show(item("steward-nix-ready")), kept).state.get()).toMatchObject({ letter: null, text: "" });
    // Sent, the words are kept no more.
    f.on("POST", ANSWER, { status: 202, json: { ...ACCEPTED, target: STEWARD } });
    await again.send();
    expect([again.state.get().closed, kept.of(STEWARD)]).toEqual([true, null]);
    expect(new ConditionSheet(flow, () => steward, kept).state.get()).toMatchObject({ letter: null, text: "" });
  });

  // A letter is kept only as one of the question's own, and comes back only while the version on screen still offers it; the condition comes back all the same.
  it("aKeptLetterTheQuestionNoLongerOffersIsNotChosenAgain", async () => {
    const { flow } = await world();
    const kept = new KeptLetters();
    const sheet = new ConditionSheet(flow, () => steward, kept);
    sheet.choose("A"); sheet.type("only on the staging lock");
    const ready = item("steward-ready");
    const narrowed = show({ ...ready, options: ready.options!.map((option) => (option.key === "A" ? { ...option, enabled: false, disabled_reason: "Not now" } : option)) });
    expect(new ConditionSheet(flow, () => narrowed, kept).state.get()).toMatchObject({ letter: null, text: "only on the staging lock" });
    // Emptied again, nothing is kept.
    sheet.type("");
    expect(kept.of(STEWARD)).toEqual({ letter: "A", chosenOn: steward.item, text: "", line: null, positron: false });
    const bare = new KeptLetters(), empty = new ConditionSheet(flow, () => steward, bare);
    empty.type("x"); empty.type("");
    expect(bare.of(STEWARD)).toBeNull();
  });

  // The second review of slice I: a kept letter is a letter chosen for the
  // words of one version. John chose B and typed a condition, left, and came
  // back after the steward's question changed under the same letters: the
  // sheet opens with no letter, so that Send, and its key, wait for a choice
  // made on the words now shown; the condition is his own text and comes
  // back. A version served under the same digest is the same question.
  it("aKeptLetterIsNotChosenAgainOnAVersionServedUnderAnotherDigest", async () => {
    const { f, flow } = await world();
    const kept = new KeptLetters();
    const sheet = new ConditionSheet(flow, () => steward, kept);
    sheet.choose("B"); sheet.type("only on the staging lock");
    const ready = item("steward-ready");
    const changed = show({ ...ready, rev: ready.rev + 1, ask: "drop the idle workers or keep them?", display_digest: "0".repeat(64),
      options: ready.options!.map((option) => ({ ...option, label: option.key === "A" ? "keep" : "drop both" })) });
    const again = new ConditionSheet(flow, () => changed, kept);
    expect(again.state.get()).toEqual({ letter: null, text: "only on the staging lock", line: null, sending: false, closed: false });
    await again.send();
    expect([f.requests, again.state.get().closed]).toEqual([[], false]);
    // The letter is kept with the version it was chosen on; a condition with no letter is kept with none.
    expect(kept.of(STEWARD)).toEqual({ letter: "B", chosenOn: steward.item, text: "only on the staging lock", line: null, positron: false });
    const bare = new KeptLetters();
    new ConditionSheet(flow, () => steward, bare).type("x");
    expect(bare.of(STEWARD)).toEqual({ letter: null, chosenOn: null, text: "x", line: null, positron: false });
    // The version it was chosen on, served again under the same digest at a later rev: the letter is there.
    expect(new ConditionSheet(flow, () => show({ ...ready, rev: ready.rev + 1 }), kept).state.get()).toMatchObject({ letter: "B", text: "only on the staging lock" });
    // Chosen anew on the words now shown, it is kept as a letter of that version, and of no other.
    again.choose("B");
    expect(new ConditionSheet(flow, () => changed, kept).state.get()).toMatchObject({ letter: "B", text: "only on the staging lock" });
    expect(new ConditionSheet(flow, () => steward, kept).state.get()).toMatchObject({ letter: null, text: "only on the staging lock" });
    // A letter chosen anew in the same sheet takes the stamp of the version it is chosen on, each time: the sheet's
    // version moves and B is chosen, it moves again and A is chosen, and A is kept as a letter of the last version.
    const stamped = new KeptLetters();
    let onScreen = steward;
    const open = new ConditionSheet(flow, () => onScreen, stamped);
    onScreen = changed;
    open.choose("B");
    expect(stamped.of(STEWARD)).toEqual({ letter: "B", chosenOn: changed.item, text: "", line: null, positron: false });
    const last = show({ ...changed.item, rev: changed.item.rev + 1, ask: "drop the idle workers, keep them, or wait?", display_digest: "1".repeat(64) });
    onScreen = last;
    open.choose("A");
    expect(stamped.of(STEWARD)).toEqual({ letter: "A", chosenOn: last.item, text: "", line: null, positron: false });
    expect(new ConditionSheet(flow, () => last, stamped).state.get().letter).toBe("A");
    expect(new ConditionSheet(flow, () => changed, stamped).state.get().letter).toBeNull();
  });

  // The second residual round's note on E4: a letter sheet that stays open
  // while the version on screen changes, as when John takes `Changed, show
  // new version` under it, sends no letter chosen on other words. At Send,
  // where the version on screen was served under another digest than the one
  // the letter was chosen on, the letter is dropped and nothing is sent: the
  // sheet shows no letter chosen, with the condition as he typed it, and
  // waits for a choice made on the words now shown. No line says so: the
  // letter reads as unchosen. A version served under the same digest is the
  // same question, and its Send goes.
  it("aLetterChosenOnOtherWordsIsNotSentByASheetThatStayedOpen", async () => {
    const { f, flow } = await world();
    const kept = new KeptLetters();
    const ready = item("steward-ready");
    const changed = show({ ...ready, rev: ready.rev + 1, ask: "drop the idle workers or keep them?", display_digest: "0".repeat(64),
      options: ready.options!.map((option) => ({ ...option, label: option.key === "A" ? "keep" : "drop both" })) });
    let onScreen = steward;
    const sheet = new ConditionSheet(flow, () => onScreen, kept);
    sheet.choose("B"); sheet.type("only on the staging lock");
    // The question changes under the same letters, and the sheet stays open over the new words, which still offer B.
    onScreen = changed;
    f.on("POST", ANSWER, { status: 202, json: { ...ACCEPTED, target: STEWARD } });
    await sheet.send();
    expect(f.requests).toEqual([]);
    expect(sheet.state.get()).toEqual({ letter: null, text: "only on the staging lock", line: null, sending: false, closed: false });
    expect(kept.of(STEWARD)).toEqual({ letter: null, chosenOn: null, text: "only on the staging lock", line: null, positron: false });
    // Send waits for a letter, and a second Send is none.
    await sheet.send();
    expect(f.requests).toEqual([]);
    // Chosen again on the words now shown, the letter goes, with the condition, as an answer to that version.
    sheet.choose("B");
    await sheet.send();
    expect(f.requests.map((request) => [request.method, request.path])).toEqual([["POST", ANSWER]]);
    expect(bodyOfRequest(f.requests[0]!)).toMatchObject({ choice: "B", condition: "only on the staging lock", display_digest: await digestOfItem(changed.item) });
    expect([sheet.state.get().closed, kept.of(STEWARD)]).toEqual([true, null]);

    // A sheet that keeps its words in itself alone drops the letter the same way.
    const alone = await world();
    alone.f.on("POST", ANSWER, { status: 202, json: { ...ACCEPTED, target: STEWARD } });
    let shown = steward;
    const own = new ConditionSheet(alone.flow, () => shown);
    own.choose("A");
    shown = changed;
    await own.send();
    expect([alone.f.requests, own.state.get().letter, own.state.get().closed]).toEqual([[], null, false]);
    // The version the letter was chosen on, served again under the same digest at a later rev, is the same question: Send goes.
    own.choose("A");
    shown = show({ ...changed.item, rev: changed.item.rev + 1 });
    await own.send();
    expect(alone.f.requests.map((request) => bodyOfRequest(request).choice)).toEqual(["A"]);
    expect(own.state.get().closed).toBe(true);
  });

  // The second review of slice I: the letters' store knows the purge. A
  // Positron item's Send was out when the purge ran (the page hidden, the
  // idle purge), and came back refused, or having sent nothing: the sheet's
  // words are not written back into the store the purge emptied (C1.6), then
  // or by anything that sheet does later. An item that is not Positron's
  // keeps its words through the same, and so does a Positron item's Send
  // that no purge crossed.
  it("aPositronItemsWordsAreNotKeptAgainByASendThatWasOutDuringAPurge", async () => {
    const kept = new KeptLetters();
    const work = show(item("steward-nix-ready", { positron: true }));
    const WORK = work.item.id;
    // An answer that waits until the test says what it came to.
    let come: (result: FlowResult | null) => void = () => undefined;
    const out = { answer: (): Promise<FlowResult | null> => new Promise((resolve) => { come = resolve; }) };
    const outcomes: (FlowResult | null)[] = [{ type: "refused", line: "Item changed: look again." }, null];
    for (const outcome of outcomes) {
      const sheet = new ConditionSheet(out, () => work, kept);
      sheet.choose("A"); sheet.type("after the cache is warm");
      const sent = sheet.send();
      expect(kept.of(WORK)).toMatchObject({ letter: "A", text: "after the cache is warm", positron: true });
      kept.forgetPositron();
      expect(kept.of(WORK)).toBeNull();
      come(outcome);
      await sent;
      expect([kept.of(WORK), sheet.state.get().sending, sheet.state.get().closed]).toEqual([null, false, false]);
      // Nothing that sheet does afterwards is kept either.
      sheet.type("after the cache is warm, and the lock is free");
      sheet.choose("B");
      expect(kept.of(WORK)).toBeNull();
    }
    // A sheet made after the purge keeps its words as before, through a refusal that no purge crossed.
    const later = new ConditionSheet(out, () => work, kept);
    later.choose("A"); later.type("after the cache is warm");
    const again = later.send();
    come({ type: "refused", line: "Item changed: look again." });
    await again;
    expect(kept.of(WORK)).toMatchObject({ letter: "A", text: "after the cache is warm", line: "Item changed: look again.", positron: true });
    // An item that is not Positron's keeps its words through a purge that crossed its Send.
    const mine = new ConditionSheet(out, () => steward, kept);
    mine.choose("B"); mine.type("only on the staging lock");
    const own = mine.send();
    kept.forgetPositron();
    come({ type: "refused", line: "Item changed: look again." });
    await own;
    expect([kept.of(STEWARD), kept.of(WORK)]).toMatchObject([{ letter: "B", text: "only on the staging lock", line: "Item changed: look again.", positron: false }, null]);
  });

  // A Positron item's words are the page's memory of Positron text, and go at the purge (C1.6); the others stay.
  it("aPositronItemsKeptWordsGoAtThePurge", async () => {
    const { flow } = await world();
    const kept = new KeptLetters();
    const work = show(item("steward-nix-ready", { positron: true }));
    const mine = new ConditionSheet(flow, () => steward, kept), works = new ConditionSheet(flow, () => work, kept);
    mine.choose("A"); mine.type("only on the staging lock");
    works.type("after the cache is warm");
    expect([kept.of(STEWARD)?.positron, kept.of(work.item.id)?.positron]).toEqual([false, true]);
    kept.forgetPositron();
    expect([kept.of(STEWARD)?.text, kept.of(work.item.id)]).toEqual(["only on the staging lock", null]);
    // A sheet with no store keeps its words in itself alone, as before.
    const alone = new ConditionSheet(flow, () => steward);
    alone.choose("A");
    expect(alone.state.get().letter).toBe("A");
  });

  // What a reload would lose of the letter sheets (the mid-stream ruling M5;
  // the parity pass's Task 30): whether anything is kept, a chosen letter or
  // a typed condition; whether anything of a Positron item is; and whether a
  // letter is, which no store keeps of any item.
  it("theStoreSaysWhetherAnythingIsKeptAndWhetherAnythingOfAPositronItemIs", async () => {
    const { f, flow } = await world();
    const kept = new KeptLetters();
    expect(kept.held()).toEqual({ any: false, positron: false, letter: false });
    const work = show(item("steward-nix-ready", { positron: true }));
    const mine = new ConditionSheet(flow, () => steward, kept), works = new ConditionSheet(flow, () => work, kept);
    // A condition alone is kept, and is no letter; a letter alone is kept too.
    mine.type("only on the staging lock");
    expect(kept.held()).toEqual({ any: true, positron: false, letter: false });
    mine.type("");
    expect(kept.held()).toEqual({ any: false, positron: false, letter: false });
    mine.choose("A");
    expect(kept.held()).toEqual({ any: true, positron: false, letter: true });
    works.type("after the cache is warm");
    expect(kept.held()).toEqual({ any: true, positron: true, letter: true });
    // The purge takes the Positron item's, and the personal item's stays.
    kept.forgetPositron();
    expect(kept.held()).toEqual({ any: true, positron: false, letter: true });
    works.type("after the cache is warm");
    works.type("");
    expect(kept.held()).toEqual({ any: true, positron: false, letter: true });
    // Sent, nothing of the sheet is kept.
    f.on("POST", ANSWER, { status: 202, json: { ...ACCEPTED, target: STEWARD } });
    await mine.send();
    expect([mine.state.get().closed, kept.held()]).toEqual([true, { any: false, positron: false, letter: false }]);
  });
});

// The parity pass's Task 30 (the design, 7.3; C1.6; the fix wave's parked `a
// personal letter sheet's condition kept in the store drafts`): the kept
// letters of a session stand over the store of drafts. A personal item's
// condition is written there as it is typed, under `condition:<item id>`, so
// that the browser's own reload loses none of it; the letter is in memory
// alone, since it stands for the words it was chosen on; and of a Positron
// item nothing is written, whoever says that the item is one: the version
// the sheet opened on, or the session, which may have heard of the item's
// turn while the sheet stood open.
describe("a personal item's condition is kept in the store of drafts, and no letter is", () => {
  const STEWARD = "stq:ingest-steward:ingest-2", WORK = "stq:nix-steward:nix-4";
  const steward = show(item("steward-ready"));
  const CONDITION = "only on the staging lock";
  // Every key of the store of drafts, in the keys' order, and every record of it.
  const keysOf = (db: IDBDatabase): Promise<IDBValidKey[]> => requested(db.transaction("drafts").objectStore("drafts").getAllKeys());
  const recordsOf = (db: IDBDatabase): Promise<unknown[]> => requested(db.transaction("drafts").objectStore("drafts").getAll());
  // The kept letters of a session over `drafts`, which holds the items `positron` as Positron items.
  const lettersOver = (drafts: DraftStore, positron: string[] = []): KeptLetters => new KeptLetters({ drafts, heldAsPositron: (itemId) => positron.includes(itemId) });

  it("aPersonalConditionIsStoredAndAPositronOneNever", async () => {
    const { flow, db, drafts } = await world();
    const turned: string[] = [];
    const kept = lettersOver(drafts, turned);
    const mine = new ConditionSheet(flow, () => steward, kept);
    // As it is typed: each change of the field is the store's record at once.
    mine.type("only on the");
    await settle();
    expect([await keysOf(db), await recordsOf(db)]).toEqual([[conditionKey(STEWARD)], ["only on the"]]);
    mine.type(CONDITION);
    await settle();
    expect(await recordsOf(db)).toEqual([CONDITION]);
    // A Positron item's is kept in memory, and the store is written nothing of it.
    const works = new ConditionSheet(flow, () => show(item("steward-nix-ready", { positron: true })), kept);
    works.choose("A"); works.type("after the cache is warm");
    await settle();
    expect([kept.of(WORK)?.text, await keysOf(db), await recordsOf(db)]).toEqual(["after the cache is warm", [conditionKey(STEWARD)], [CONDITION]]);
    // The field emptied, the record goes.
    mine.type("");
    await settle();
    expect(await keysOf(db)).toEqual([]);

    // The session holds the item as a Positron item now, though the sheet opened on its personal version and stands
    // open: the next word typed is stored nowhere, the record the store held goes, and the words are a Positron
    // item's from then on, which the purge takes.
    kept.forgetPositron();
    mine.type(CONDITION);
    await settle();
    expect([await recordsOf(db), kept.of(WORK), kept.held()]).toEqual([[CONDITION], null, { any: true, positron: false, letter: false }]);
    turned.push(STEWARD);
    expect(kept.held()).toEqual({ any: true, positron: true, letter: false });
    mine.type(CONDITION + " at night");
    await settle();
    expect([kept.of(STEWARD)?.text, kept.of(STEWARD)?.positron, await keysOf(db)]).toEqual([CONDITION + " at night", true, []]);
    kept.forgetPositron();
    expect([kept.of(STEWARD), kept.held()]).toEqual([null, { any: false, positron: false, letter: false }]);
    for (const name of STORES) expect(JSON.stringify(await requested(db.transaction(name).objectStore(name).getAll())), name).not.toContain("cache is warm");
  });

  it("theLetterIsNeverStored", async () => {
    const { f, flow, db, drafts } = await world();
    const kept = lettersOver(drafts);
    const sheet = new ConditionSheet(flow, () => steward, kept);
    // A letter alone writes nothing.
    sheet.choose("B");
    await settle();
    expect([kept.of(STEWARD)?.letter, await keysOf(db)]).toEqual(["B", []]);
    // With a condition, the record is the condition's text and nothing else, whatever the letter becomes.
    sheet.type(CONDITION);
    sheet.choose("A");
    await settle();
    expect([kept.of(STEWARD)?.letter, await keysOf(db), await recordsOf(db)]).toEqual(["A", [conditionKey(STEWARD)], [CONDITION]]);
    // The line a refused Send left is the sheet's, in memory: the record is the text still.
    sheet.type("y".repeat(301));
    await sheet.send();
    await settle();
    expect([kept.of(STEWARD)?.line, await recordsOf(db)]).toEqual([TOO_LONG, ["y".repeat(301)]]);
    // Sent, the record is deleted with what memory kept.
    sheet.type(CONDITION);
    f.on("POST", ANSWER, { status: 202, json: { ...ACCEPTED, target: STEWARD } });
    await sheet.send();
    await settle();
    expect([sheet.state.get().closed, kept.of(STEWARD), await keysOf(db)]).toEqual([true, null, []]);
    expect(bodyOfRequest(f.requests[0]!)).toMatchObject({ choice: "A", condition: CONDITION, path: "screen" });
  });

  // After a reload the session's memory is new and the store is as it was:
  // the sheet opens with nothing, looks in the store, and takes the
  // condition once it is found, with no letter.
  it("aSheetOpensOnTheConditionTheStoreKeepsAndOnNoLetter", async () => {
    const { flow, db, drafts } = await world();
    const before = new ConditionSheet(flow, () => steward, lettersOver(drafts));
    before.choose("B"); before.type(CONDITION);
    await settle();

    // The reload: new kept letters over the same store.
    let kept = lettersOver(drafts);
    const again = new ConditionSheet(flow, () => steward, kept);
    expect(again.state.get()).toEqual({ letter: null, text: "", line: null, sending: false, closed: false });
    await settle();
    expect(again.state.get()).toEqual({ letter: null, text: CONDITION, line: null, sending: false, closed: false });
    expect([kept.of(STEWARD), kept.held()]).toEqual([{ letter: null, chosenOn: null, text: CONDITION, line: null, positron: false }, { any: true, positron: false, letter: false }]);
    // A sheet made once memory holds the words opens on them at once, as before.
    expect(new ConditionSheet(flow, () => steward, kept).state.get().text).toBe(CONDITION);

    // A letter chosen while the store is read stays beside the condition found.
    kept = lettersOver(drafts);
    const choosing = new ConditionSheet(flow, () => steward, kept);
    choosing.choose("A");
    await settle();
    expect([choosing.state.get().letter, choosing.state.get().text, kept.of(STEWARD)?.letter, await recordsOf(db)]).toEqual(["A", CONDITION, "A", [CONDITION]]);

    // What John typed while the store was read is his latest: the stored text does not replace it, nor come back once he emptied the field.
    kept = lettersOver(drafts);
    const typing = new ConditionSheet(flow, () => steward, kept);
    typing.type("only at night");
    await settle();
    expect([typing.state.get().text, await recordsOf(db)]).toEqual(["only at night", ["only at night"]]);
    kept = lettersOver(drafts);
    const emptied = new ConditionSheet(flow, () => steward, kept);
    emptied.type("x"); emptied.type("");
    await settle();
    expect([emptied.state.get().text, kept.of(STEWARD), await keysOf(db)]).toEqual(["", null, []]);

    // Of two sheets that look for the same item, only the later takes what is found: the earlier one has gone from
    // the screen, and writes nothing over what the later one holds.
    await drafts.setCondition(STEWARD, CONDITION, { positron: false });
    kept = lettersOver(drafts);
    const gone = new ConditionSheet(flow, () => steward, kept), shown = new ConditionSheet(flow, () => steward, kept);
    await settle();
    expect([gone.state.get().text, shown.state.get().text]).toEqual(["", CONDITION]);

    // No look is made for a Positron item, by the version the sheet opened on or by what the session holds; and a
    // record left under its id is never shown.
    await drafts.setCondition(STEWARD, CONDITION, { positron: false });
    const asked: string[] = [];
    const watched = { condition: (id: string): Promise<string | null> => { asked.push(id); return drafts.condition(id); },
      setCondition: (id: string, text: string | null, of: { positron: boolean }): Promise<void> => drafts.setCondition(id, text, of) };
    kept = new KeptLetters({ drafts: watched, heldAsPositron: (itemId) => itemId === STEWARD });
    const positron = new ConditionSheet(flow, () => show({ ...steward.item, positron: true }), kept), held = new ConditionSheet(flow, () => steward, kept);
    await settle();
    expect([positron.state.get().text, held.state.get().text, asked]).toEqual(["", "", []]);
    // A store that cannot be read holds nothing the sheet can show, and the sheet works as before.
    kept = new KeptLetters({ drafts: { condition: () => Promise.reject(new Error("the store cannot be read")), setCondition: () => Promise.reject(new Error("nor written")) },
      heldAsPositron: () => false });
    const unread = new ConditionSheet(flow, () => steward, kept);
    await settle();
    unread.choose("B"); unread.type("only at night");
    await settle();
    expect([unread.state.get().text, kept.of(STEWARD)?.letter]).toEqual(["only at night", "B"]);
  });
});
