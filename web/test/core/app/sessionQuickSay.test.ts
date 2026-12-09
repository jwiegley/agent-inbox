// A press on a link of the fleet's summary (John, 2026-12-09, J198: "I just
// want to be able to very quickly just click on items and resume them or
// send that question"): what `InboxSession.quickSay` asks of hera, in what
// order, and what the list is told meanwhile, over a scripted hera. That a
// chat so written into is no row is the list's rule
// (test/core/stream/model.test.ts); what it comes to in a browser is
// e2e/glance-links.spec.ts.
//
// The fault this holds was seen in a browser on 2026-12-09, on the first
// form: hera puts a chat that is opened into the stream at once, so one
// press made a chat row of the session, ended the empty Inbox, and took the
// summary away before he could press a second line.
import { describe, expect, it } from "vitest";
import { settle } from "../../support/clock";
import { refusal } from "../../support/pages";
import { A_WRITE_ID } from "../../support/scriptedFetch";
import { accepted, bodiesTo, following, frame, gate, H, H2, item, wholeOf } from "../../support/session";
import type { Bench } from "../../support/session";
import type { Item } from "../../../src/core/wire/item";

const SESSION = "e0000005-1794100000", CHAT = "chat:" + SESSION;
const MESSAGES = "/v1/chats/" + CHAT + "/messages", DONE = "/v1/chats/" + CHAT + "/done";
const SAID_AT = "2026-11-07T22:14:00.000Z";

// The session's chat as hera serves it whole: in the stream, or out of it, its agent's last word at `saidAt`, and parked or not.
function chat(stream: string | null, saidAt: string | null = SAID_AT, parked: boolean = false): Item {
  const served = item("fleet-chat");
  if (served.chat === null) throw new Error("the fixture fleet-chat is no chat");
  return { ...served, id: CHAT, stream, state: stream === null ? "done_for_now" : "open", chat: { ...served.chat, session_id: SESSION, last_agent_at: saidAt, parked } };
}

// The requests hera was sent that a press makes, in order: each method and path.
const asked = (b: Bench): string[] => b.f.requests.filter((request) => request.path.startsWith("/v1/chats") || request.path === wholeOf(CHAT))
  .map((request) => request.method + " " + request.path);

// hera as a press finds her: the chat made or found, served whole as `served`, and a message and a Done for now each taken.
function taking(b: Bench, served: Item, created: boolean): void {
  b.f.on("POST", "/v1/chats", { status: 200, json: { chat_id: CHAT, created } });
  b.f.on("GET", wholeOf(CHAT), { status: 200, json: { item: served } });
  b.f.on("POST", MESSAGES, accepted(H, "message", CHAT));
  b.f.on("POST", DONE, accepted(H2, "done", CHAT));
}

describe("a press on a link of the fleet's summary (J198)", () => {
  // As hera makes a chat (seen on the fixture fleet, 2026-12-09): out of the stream, closed, with nothing said; her taking of his line brings it in.
  it("asksForTheChatReadsWhatItsAgentLastSaidSendsTheLineWithNoHoldAndParksTheChat", async () => {
    const b = await following();
    taking(b, chat(null, null), true);
    expect(await b.session.quickSay(SESSION, "/goal-resume", true)).toBeNull();
    await settle();
    expect(asked(b)).toEqual(["POST /v1/chats", "GET " + wholeOf(CHAT), "POST " + MESSAGES, "POST " + DONE]);
    expect(bodiesTo(b.f, "/v1/chats")).toEqual([{ session: SESSION, write_id: A_WRITE_ID }]);
    expect(bodiesTo(b.f, MESSAGES)).toEqual([{ message_id: A_WRITE_ID, text: "/goal-resume", as_command: true, confirm: null, hold_ms: 0, shown_message_id: null }]);
    // Done for now, at once and with no hold: hera parks a chat whose turn of his is unfinished, and its reply brings it back.
    expect(bodiesTo(b.f, DONE)).toEqual([{ hold_ms: 0, write_id: A_WRITE_ID }]);
    // The list knows the session by what its agent had said when hera was asked.
    expect([...b.session.local.get().quiet]).toEqual([[SESSION, { heard: true, lastAgentAt: null }]]);
    expect(b.faults).toEqual([]);
    // And so for a chat that was there and stands in the stream, with what its agent last said.
    const other = await following();
    taking(other, chat("rest"), false);
    expect(await other.session.quickSay(SESSION, "/goal-resume", true)).toBeNull();
    await settle();
    expect(asked(other)).toEqual(["POST /v1/chats", "GET " + wholeOf(CHAT), "POST " + MESSAGES, "POST " + DONE]);
    expect([...other.session.local.get().quiet]).toEqual([[SESSION, { heard: true, lastAgentAt: SAID_AT }]]);
  });

  it("fromThePressOnTheSessionsChatIsNoRowWhateverHeraHasSaidOfItYet", async () => {
    const b = await following();
    taking(b, chat("rest", null), true);
    const opening = gate(b.f, "POST", "/v1/chats", { status: 200, json: { chat_id: CHAT, created: true } });
    const pressed = b.session.quickSay(SESSION, "Why?", false);
    await settle();
    // Before hera has answered anything: the list is told at the press itself.
    expect([...b.session.local.get().quiet]).toEqual([[SESSION, { heard: false }]]);
    // hera's frame of the chat she made, which may come before her answer to the call: no row of the Inbox.
    await b.session.changed(frame(chat("rest", null)));
    await settle();
    expect(b.session.stream.orderedIds).not.toContain(CHAT);
    opening.open();
    expect(await pressed).toBeNull();
    await settle();
    expect(b.session.stream.orderedIds).not.toContain(CHAT);
    expect(bodiesTo(b.f, MESSAGES)).toEqual([{ message_id: A_WRITE_ID, text: "Why?", as_command: false, confirm: null, hold_ms: 0, shown_message_id: null }]);
    // Its agent says more: the chat is the row any chat is, which is where the answer is read.
    await b.session.changed(frame(chat("rest", "2026-11-07T22:21:00.000Z")));
    await settle();
    expect(b.session.stream.orderedIds).toContain(CHAT);
  });

  // Seen on the fixture fleet, 2026-12-09: a second press a second after the first found the chat parked, hera took the message, the chat
  // stayed out of her stream until the session's reply, and she answered a Done for now with 409 `already_answered`.
  it("aChatThatWasThereAndIsOutOfTheStreamIsWrittenIntoAndNoDoneForNowIsAsked", async () => {
    // Parked on a turn of his, and left for now with none unfinished.
    for (const parked of [true, false]) {
      const b = await following();
      taking(b, chat(null, SAID_AT, parked), false);
      expect(await b.session.quickSay(SESSION, "/goal-resume", true)).toBeNull();
      await settle();
      expect(asked(b), String(parked)).toEqual(["POST /v1/chats", "GET " + wholeOf(CHAT), "POST " + MESSAGES]);
      expect([...b.session.local.get().quiet]).toEqual([[SESSION, { heard: true, lastAgentAt: SAID_AT }]]);
    }
  });

  it("aLineHeraRefusesComesBackAsHerReasonAndTheChatIsLeftAsItWas", async () => {
    // A chat she has just made, and one that was there: her refusal changed nothing of either, and no Done for now is asked.
    for (const [served, created] of [[chat(null, null), true], [chat("rest"), false]] as const) {
      const b = await following();
      taking(b, served, created);
      b.f.on("POST", MESSAGES, { status: 422, json: refusal("chat_under_question", "A question is open in the session: answer it first.") });
      expect(await b.session.quickSay(SESSION, "Why?", false)).toBe("A question is open in the session: answer it first.");
      await settle();
      expect(asked(b), String(created)).toEqual(["POST /v1/chats", "GET " + wholeOf(CHAT), "POST " + MESSAGES]);
    }
  });

  it("aChatHeraDoesNotGiveSendsNothingAndTheListForgetsThePress", async () => {
    const b = await following();
    b.f.on("POST", "/v1/chats", { status: 422, json: refusal("chat_unavailable", "Chat with this session at its terminal for now.") });
    expect(await b.session.quickSay(SESSION, "/goal-resume", true)).toBe("Chat with this session at its terminal for now.");
    await settle();
    expect(asked(b)).toEqual(["POST /v1/chats"]);
    expect(b.session.local.get().quiet.size).toBe(0);
  });

  it("whereTheChatCannotBeReadTheLineIsSentAllTheSameAndTheChatIsARowAsHeraHasIt", async () => {
    const b = await following();
    taking(b, chat(null, null), true);
    b.f.on("GET", wholeOf(CHAT), { fail: true });
    expect(await b.session.quickSay(SESSION, "/goal-resume", true)).toBeNull();
    await settle();
    // What its agent had said is not known, so nothing says when it has said more: the list forgets the press. A chat the press made comes into
    // the stream at this message, and is parked all the same; one that was there, of which nothing is known, is left to hera.
    expect(asked(b)).toEqual(["POST /v1/chats", "GET " + wholeOf(CHAT), "POST " + MESSAGES, "POST " + DONE]);
    expect(b.session.local.get().quiet.size).toBe(0);
    const other = await following();
    taking(other, chat(null), false);
    other.f.on("GET", wholeOf(CHAT), { fail: true });
    expect(await other.session.quickSay(SESSION, "/goal-resume", true)).toBeNull();
    await settle();
    expect(asked(other)).toEqual(["POST /v1/chats", "GET " + wholeOf(CHAT), "POST " + MESSAGES]);
  });

  // The answer to his first press may reach hera a moment before his second, and the page not have drawn it yet: were the second press to
  // take what the agent has said by then as said already, that answer would be no row, and he would never be shown it.
  it("aSecondPressOnTheSessionNeverMovesWhatTheFirstFoundSoAnAnswerToTheFirstIsStillARow", async () => {
    const b = await following();
    taking(b, chat("rest"), true);
    expect(await b.session.quickSay(SESSION, "Why?", false)).toBeNull();
    await settle();
    // Parked meanwhile, and its agent has answered, which this page has not been told yet.
    const answered = chat(null, "2026-11-07T22:21:00.000Z", true);
    taking(b, answered, false);
    const before = b.session.local.get();
    const second = b.session.quickSay(SESSION, "/goal-resume", true);
    expect(b.session.local.get(), "the second press tells the list nothing").toBe(before);
    expect(await second).toBeNull();
    await settle();
    expect([...b.session.local.get().quiet]).toEqual([[SESSION, { heard: true, lastAgentAt: SAID_AT }]]);
    expect(bodiesTo(b.f, MESSAGES).map((body) => [body["text"], body["as_command"]])).toEqual([["Why?", false], ["/goal-resume", true]]);
    // The chat was parked at the second press: no second Done for now.
    expect(bodiesTo(b.f, DONE)).toHaveLength(1);
    // hera brings the chat back with the answer: a row.
    await b.session.changed(frame({ ...answered, stream: "rest" }));
    await settle();
    expect(b.session.stream.orderedIds).toContain(CHAT);
  });
});
