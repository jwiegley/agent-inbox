// A press on a link of the fleet's summary (John, 2026-12-09, J198: "I just
// want to be able to very quickly just click on items and resume them or
// send that question"): what `InboxSession.quickSay` asks of hera, in what
// order, and what the list is told meanwhile, over a scripted hera. That a
// chat a press is writing into is no row is the list's rule
// (test/core/stream/model.test.ts); what it comes to in a browser is
// e2e/glance-links.spec.ts.
//
// The fault this holds was seen in a browser on 2026-12-09, on the first
// form: hera's taking of a message brought its chat into the stream, so one
// press made a chat row of the session, ended the empty Inbox, and took the
// summary away before he could press a second line. Since CC-180 the
// message says `park`, and hera puts the chat down as she takes it.
import { describe, expect, it } from "vitest";
import { settle } from "../../support/clock";
import { item, refusal } from "../../support/pages";
import { A_WRITE_ID } from "../../support/scriptedFetch";
import { accepted, bodiesTo, following, frame, gate, H, wholeOf } from "../../support/session";
import type { Bench } from "../../support/session";
import type { Item } from "../../../src/core/wire/item";

const SESSION = "e0000005-1794100000", CHAT = "chat:" + SESSION;
const MESSAGES = "/v1/chats/" + CHAT + "/messages";

// The session's chat as hera serves it: in the stream, or out of it, parked or not.
function chat(stream: string | null, parked: boolean = false): Item {
  const served = item("fleet-chat");
  if (served.chat === null) throw new Error("the fixture fleet-chat is no chat");
  return { ...served, id: CHAT, stream, state: stream === null ? "done_for_now" : "open", chat: { ...served.chat, session_id: SESSION, parked } };
}

// The requests hera was sent that a press could make, in order: each method and path.
const asked = (b: Bench): string[] => b.f.requests.filter((request) => request.path.startsWith("/v1/chats") || request.path === wholeOf(CHAT))
  .map((request) => request.method + " " + request.path);

// hera as a press finds her: the chat made or found, and a message taken.
function taking(b: Bench, created: boolean = true): void {
  b.f.on("POST", "/v1/chats", { status: 200, json: { chat_id: CHAT, created } });
  b.f.on("POST", MESSAGES, accepted(H, "message", CHAT));
}

describe("a press on a link of the fleet's summary (J198)", () => {
  it("asksForTheChatAndSendsTheLineWithNoHoldAndAsksHeraToParkTheChat", async () => {
    const b = await following();
    taking(b);
    expect(await b.session.quickSay(SESSION, "/goal-resume", true)).toBeNull();
    await settle();
    // Two calls and no more: the chat is not read, and no Done for now follows, since hera parks it as she takes the message (CC-180).
    expect(asked(b)).toEqual(["POST /v1/chats", "POST " + MESSAGES]);
    expect(bodiesTo(b.f, "/v1/chats")).toEqual([{ session: SESSION, write_id: A_WRITE_ID }]);
    expect(bodiesTo(b.f, MESSAGES)).toEqual([{ message_id: A_WRITE_ID, text: "/goal-resume", as_command: true, confirm: null, hold_ms: 0, shown_message_id: null, park: true }]);
    // His question, as no command, parked alike.
    expect(await b.session.quickSay(SESSION, "Why?", false)).toBeNull();
    expect(bodiesTo(b.f, MESSAGES).at(-1)).toEqual({ message_id: A_WRITE_ID, text: "Why?", as_command: false, confirm: null, hold_ms: 0, shown_message_id: null, park: true });
    expect(b.session.local.get().quiet.size, "the list knows of no press once it is answered").toBe(0);
    expect(b.faults).toEqual([]);
  });

  it("whileThePresssCallsAreOutTheSessionsChatIsNoRowAndOnceTheyAreAnsweredItIsARowWhereHeraListsIt", async () => {
    const b = await following();
    taking(b);
    const opening = gate(b.f, "POST", "/v1/chats", { status: 200, json: { chat_id: CHAT, created: true } });
    const sending = gate(b.f, "POST", MESSAGES, accepted(H, "message", CHAT));
    const pressed = b.session.quickSay(SESSION, "Why?", false);
    await settle();
    // Before hera has answered anything: the list is told at the press itself.
    expect([...b.session.local.get().quiet]).toEqual([SESSION]);
    // A frame of the chat in her stream, as a gateway before CC-180 sent one when it took a message: no row of the Inbox.
    await b.session.changed(frame(chat("rest")));
    await settle();
    expect(b.session.stream.orderedIds).not.toContain(CHAT);
    opening.open();
    await settle();
    expect([...b.session.local.get().quiet], "through the message's call too").toEqual([SESSION]);
    expect(b.session.stream.orderedIds).not.toContain(CHAT);
    // Parked by hera as she takes the message: out of her stream.
    await b.session.changed(frame(chat(null, true)));
    sending.open();
    expect(await pressed).toBeNull();
    await settle();
    expect(b.session.local.get().quiet.size).toBe(0);
    expect(b.session.stream.orderedIds).not.toContain(CHAT);
    // hera brings it back, at its session's reply or at a delivery that did not reach the session: a row, whatever it says of its agent.
    await b.session.changed(frame(chat("rest")));
    await settle();
    expect(b.session.stream.orderedIds).toContain(CHAT);
  });

  // A reply to his Why that he has not read is such a row: a press that parked its chat would put it away as Done for now, and nothing would bring it
  // back. The press leaves the Inbox as it found it.
  it("whereTheSessionsChatStandsInTheInboxAPressLeavesItsRowThere", async () => {
    const b = await following();
    taking(b);
    const opening = gate(b.f, "POST", "/v1/chats", { status: 200, json: { chat_id: CHAT, created: false } });
    const sending = gate(b.f, "POST", MESSAGES, accepted(H, "message", CHAT));
    await b.session.changed(frame(chat("rest")));
    await settle();
    const stood = (): unknown[] => [b.session.stream.orderedIds.includes(CHAT), b.session.local.get().quiet.size];
    expect(stood()).toEqual([true, 0]);
    const pressed = b.session.quickSay(SESSION, "/goal-resume", true);
    const during = [stood()];
    opening.open();
    await settle();
    during.push(stood());
    sending.open();
    expect(await pressed).toBeNull();
    await settle();
    expect([...during, stood()], "at the press, while the message is out, and once hera took it").toEqual([[true, 0], [true, 0], [true, 0]]);
    expect(bodiesTo(b.f, MESSAGES)).toEqual([{ message_id: A_WRITE_ID, text: "/goal-resume", as_command: true, confirm: null, hold_ms: 0, shown_message_id: null, park: false }]);
    // Put away by him since, it is no row, and the next press leaves none.
    await b.session.changed(frame(chat(null)));
    expect(await b.session.quickSay(SESSION, "/goal-resume", true)).toBeNull();
    expect(bodiesTo(b.f, MESSAGES).map((body) => body["park"])).toEqual([false, true]);
  });

  // The last row he dealt with was that session's chat, and the summary comes in its place at once, before hera is heard to have taken his Done for now: her
  // stream has the chat still, and the Inbox lists it no more.
  it("aChatHeHasJustLeftIsNoRowAndAPressParksItAsBefore", async () => {
    const b = await following(), left = chat("rest");
    taking(b);
    b.f.on("POST", "/v1/chats/" + CHAT + "/done", accepted(H, "done", CHAT));
    await b.session.changed(frame(left));
    expect((await b.session.flow.write({ type: "done", chat: left }, null)).type).toBe("held");
    await settle();
    expect([b.session.stream.orderedIds.includes(CHAT), b.session.stored(CHAT)?.stream]).toEqual([false, "rest"]);
    const pressed = b.session.quickSay(SESSION, "/goal-resume", true);
    expect([...b.session.local.get().quiet]).toEqual([SESSION]);
    expect(await pressed).toBeNull();
    expect(bodiesTo(b.f, MESSAGES).map((body) => body["park"])).toEqual([true]);
  });

  // A filter hides a row, and its chat is unread all the same.
  it("aRowThatTheFiltersHideStaysToo", async () => {
    const b = await following();
    taking(b);
    await b.session.changed(frame(chat("rest")));
    b.session.stream.setFilter({ kinds: ["poll"], host: null, group: null, riskyOnly: false });
    expect(b.session.stream.orderedIds).not.toContain(CHAT);
    expect(await b.session.quickSay(SESSION, "/goal-resume", true)).toBeNull();
    expect(bodiesTo(b.f, MESSAGES).map((body) => body["park"])).toEqual([false]);
    b.session.stream.setFilter(null);
    expect(b.session.stream.orderedIds).toContain(CHAT);
  });

  it("aLineHeraRefusesComesBackAsHerReasonAndNothingOfThePressIsKept", async () => {
    const b = await following();
    taking(b);
    b.f.on("POST", MESSAGES, { status: 422, json: refusal("chat_under_question", "A question is open in the session: answer it first.") });
    expect(await b.session.quickSay(SESSION, "Why?", false)).toBe("A question is open in the session: answer it first.");
    await settle();
    expect(asked(b)).toEqual(["POST /v1/chats", "POST " + MESSAGES]);
    expect(b.session.local.get().quiet.size).toBe(0);
    // And a call that got no answer: the connection's line, and nothing kept.
    b.f.on("POST", MESSAGES, { fail: true });
    expect(typeof (await b.session.quickSay(SESSION, "Why?", false))).toBe("string");
    expect(b.session.local.get().quiet.size).toBe(0);
  });

  it("aChatHeraDoesNotGiveSendsNothingAndTheListForgetsThePress", async () => {
    const b = await following();
    b.f.on("POST", "/v1/chats", { status: 422, json: refusal("chat_unavailable", "Chat with this session at its terminal for now.") });
    expect(await b.session.quickSay(SESSION, "/goal-resume", true)).toBe("Chat with this session at its terminal for now.");
    await settle();
    expect(asked(b)).toEqual(["POST /v1/chats"]);
    expect(b.session.local.get().quiet.size).toBe(0);
  });

  it("twoPressesOnOneSessionAtOnceAreKeptUntilTheLastIsAnsweredAndAnotherSessionsBesideThem", async () => {
    const b = await following();
    const OTHER = "e0000006-1794100000";
    taking(b);
    b.f.on("POST", "/v1/chats/chat:" + OTHER + "/messages", accepted(H, "message", "chat:" + OTHER));
    const first = gate(b.f, "POST", MESSAGES, accepted(H, "message", CHAT));
    const one = b.session.quickSay(SESSION, "/goal-resume", true), two = b.session.quickSay(SESSION, "Why?", false);
    await settle();
    expect([...b.session.local.get().quiet]).toEqual([SESSION]);
    // A press on another session's line, answered at once: this session's two are still out.
    b.f.on("POST", "/v1/chats", { status: 200, json: { chat_id: "chat:" + OTHER, created: true } });
    expect(await b.session.quickSay(OTHER, "Why?", false)).toBeNull();
    expect([...b.session.local.get().quiet]).toEqual([SESSION]);
    first.open();
    expect(await Promise.all([one, two])).toEqual([null, null]);
    await settle();
    expect(b.session.local.get().quiet.size).toBe(0);
    expect(bodiesTo(b.f, MESSAGES).map((body) => body["park"])).toEqual([true, true]);
  });
});
