// Resume all as the session has it (John's J266 of 2026-12-22: "One press resumes every blocked or paused goal, on all hosts, except those with a
// question waiting for you."), over a scripted hera: which sessions a question of his keeps out (`InboxSession.asking`), which lines of the fleet it
// takes (`resumable`), and that one press is one message to each (`resumeAll`). The rule itself, what a second press does and what is said of a press
// are core/side/quickSays.ts's (test/core/side/quickSays.test.ts), and what a press of one line asks of hera is sessionQuickSay.test.ts's.
import { describe, expect, it } from "vitest";
import type { FleetShown } from "../../../src/core/side/shown";
import type { Item } from "../../../src/core/wire/item";
import type { JsonValue } from "../../../src/core/wire/json";
import { settle } from "../../support/clock";
import { scriptFleet } from "../../support/fleetFixture";
import { IDS, fleetBody } from "../../support/fleetSamples";
import { item, refusal } from "../../support/pages";
import { A_WRITE_ID } from "../../support/scriptedFetch";
import { H, MENU, NOTICE, PERMISSION, POLL, POSITRON, STEWARD, accepted, answerOf, bodiesTo, bodyOf, displayed, following, frame, gate, page, sample, sending, sentTo, show } from "../../support/session";
import type { Bench } from "../../support/session";

const THE_FLEET: FleetShown = { type: "fleet" };
const CHATS = "/v1/chats";
const messagesOf = (id: string): string => "/v1/chats/chat:" + id + "/messages";

// `of` as the session `session` asks it, or as nobody's where that is null.
const askedBy = (of: Item, session: string | null, over: Partial<Item> = {}): Item => ({ ...of, asker: { ...of.asker, session_id: session }, ...over });

// The sample fleet with every session a Pi's at rest whose goal stands stopped, but that those in `working` are at work: nobody else has a Resume.
function allStopped(raw: { [key: string]: JsonValue }, working: ReadonlySet<string>): void {
  for (const one of raw["sessions"] as { [key: string]: JsonValue }[])
    Object.assign(one, { tool: "pi", ...(one["status"] === "unreachable" ? {} : { status: working.has(String(one["id"])) ? "working" : "idle" }),
      goal: { state: one["id"] === IDS.ares ? "blocked" : "paused", since: "2026-11-07T22:00:00.000Z", wait: null } });
}

// hera as Resume all finds her: that fleet, as it stands at each read of it, a chat for each session that is asked for, and each message taken.
async function stoppedFleet(b: Bench, working: ReadonlySet<string> = new Set()): Promise<void> {
  scriptFleet(b.f);
  b.f.on("GET", "/v1/fleet", () => ({ status: 200, json: fleetBody("fleet-full", (raw) => allStopped(raw, working)) }));
  b.f.on("POST", CHATS, (request) => ({ status: 200, json: { chat_id: "chat:" + String(bodyOf(request)["session"]), created: true } }));
  for (const id of Object.values(IDS)) b.f.on("POST", messagesOf(id), accepted(H, "message", "chat:" + id));
  await b.session.fleet.show(THE_FLEET);
  await settle();
}

const resumable = (b: Bench): string[] => b.session.resumable().map((line) => line.id).sort();

describe("which sessions wait for an answer of his (J266)", () => {
  it("anOpenQuestionOfAnyKindKeepsItsSessionOutAndNoChatsRowAndNoNoticeDoes", async () => {
    const b = await following();
    const served = [
      askedBy(sample(POLL), "s-poll"),
      askedBy(sample(PERMISSION), "s-permission"),
      askedBy(sample(MENU), "s-menu"),
      askedBy(sample(POSITRON), "s-positron"),
      // One that he can answer at its terminal alone is no row of the list (J123), and its session waits for him all the same.
      askedBy(item("prose-yesno"), "s-terminal", { marks: { ...item("prose-yesno").marks, needs_pane: "dialog" } }),
      // Two of one session are one; one of nobody's is none; and what is no question asks him nothing.
      askedBy(sample(STEWARD), "s-poll"),
      askedBy(sample(NOTICE), "s-notice"),
      askedBy(item("fleet-chat"), "s-chat"),
      askedBy(item("chat-handover"), "s-handover"),
      askedBy(item("declared-poll"), null),
    ];
    expect(served.map((one) => one.kind)).toEqual(["poll", "yesno", "poll", "poll", "yesno", "poll", "notice", "chat", "chat", "poll"]);
    expect(b.session.asking.size, "the questions of the first sync").toBeGreaterThan(0);
    await b.session.changed(page(served, { resynced: true }));
    await settle();
    expect(displayed(b)).toEqual(expect.arrayContaining([POLL, NOTICE, item("fleet-chat").id]));
    expect(displayed(b)).not.toContain(item("prose-yesno").id);
    expect([...b.session.asking].sort()).toEqual(["s-menu", "s-permission", "s-poll", "s-positron", "s-terminal"]);
    // Answered, or gone, it asks him nothing.
    await b.session.changed(frame(askedBy(sample(PERMISSION), "s-permission", { stream: null, state: "answered", seq: 2_000 })));
    expect(b.session.asking.has("s-permission")).toBe(false);
  });

  it("aQuestionHeHasJustAnsweredKeepsItsSessionOutUntilHisAnswerIsWithIt", async () => {
    const b = await following(), poll = askedBy(sample(POLL), "s-poll", { seq: 2_001 });
    await b.session.changed(frame(poll));
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    expect((await b.session.flow.answer(show(poll), "1", null, "screen")).type).toBe("held");
    // hera takes the item out of her stream with the hold of his answer, which has not reached the session.
    await b.session.changed(frame({ ...poll, stream: null, state: "held", seq: 2_002 }));
    await settle();
    expect([sending(b), b.session.asking.has("s-poll")]).toEqual([[POLL], true]);
  });
});

describe("one press for every goal (J266)", () => {
  it("takesEveryStoppedGoalsLineOnEveryHostButOneWithAQuestionAnOldListingsAndAConductors", async () => {
    const b = await following();
    expect(resumable(b), "no fleet has been read").toEqual([]);
    await b.session.changed(page([], { resynced: true }));
    await stoppedFleet(b);
    // clio cannot be reached, so its session's row is as of an old listing; the director and the steward have no line in the summary.
    expect(resumable(b)).toEqual([IDS.ares, IDS.positron, IDS.andoria].sort());
    await b.session.changed(frame(askedBy(sample(POLL), IDS.ares, { seq: 2_001 })));
    expect(resumable(b)).toEqual([IDS.positron, IDS.andoria].sort());
  });

  // He has answered the last questions of two sessions, and the summary comes: each is at work on his answer, its goal stopped still until hera resumes
  // it at that turn's end (CC-234).
  it("aSessionAtWorkOnTheAnswerHeHasJustGivenIsLeftOutUntilThatTurnHasEnded", async () => {
    const b = await following(), working = new Set([IDS.ares, IDS.andoria]);
    await b.session.changed(page([], { resynced: true }));
    await stoppedFleet(b, working);
    expect(resumable(b)).toEqual([IDS.positron]);
    b.session.resumeAll();
    await settle();
    expect(b.f.requests.filter((request) => request.method === "POST" && request.path.endsWith("/messages")).map((request) => request.path)).toEqual([messagesOf(IDS.positron)]);
    // Its turn over and its goal stopped still, a session is his to resume.
    working.delete(IDS.ares);
    await b.session.fleet.show(THE_FLEET);
    await b.clock.advance(30_000);
    await b.session.fleet.readDue(b.clock.now());
    await settle();
    expect(resumable(b)).toEqual([IDS.ares]);
  });

  // A chat's row is no question of his: its session is resumed like any other, and the row, which may be a reply that he has not read, stays.
  it("aChatsRowKeepsItsSessionInAndStaysWhereItStands", async () => {
    const b = await following(), chat = item("fleet-chat"), row = { ...chat, id: "chat:" + IDS.ares, chat: { ...chat.chat!, session_id: IDS.ares }, asker: { ...chat.asker, session_id: IDS.ares } };
    await b.session.changed(page([row], { resynced: true }));
    await stoppedFleet(b);
    expect([displayed(b), resumable(b)]).toEqual([[row.id], [IDS.ares, IDS.positron, IDS.andoria].sort()]);
    b.session.resumeAll();
    expect(displayed(b)).toEqual([row.id]);
    await settle();
    expect(displayed(b)).toEqual([row.id]);
    expect([IDS.ares, IDS.positron, IDS.andoria].map((id) => bodiesTo(b.f, messagesOf(id)).map((body) => body["park"]))).toEqual([[false], [true], [true]]);
  });

  it("isOneMessageToEachAsItsOwnLinkSendsItAndASecondPressSendsNone", async () => {
    const b = await following();
    await b.session.changed(page([askedBy(sample(POLL), IDS.ares, { seq: 2_001 })], { resynced: true }));
    await stoppedFleet(b);
    b.session.resumeAll();
    b.session.resumeAll();
    // On their way: the summary's lines say it, and the Fleet's head.
    expect([b.session.says.wordOf(IDS.positron, b.clock.now()), b.session.says.wordOf(IDS.ares, b.clock.now()), b.session.says.allWord(b.clock.now())])
      .toEqual(["Sending\u2026", null, "Resuming 2 goals\u2026"]);
    await settle();
    b.session.resumeAll();
    await settle();
    expect(sentTo(b.f, "POST", CHATS).map((request) => bodyOf(request)["session"]).sort()).toEqual([IDS.positron, IDS.andoria].sort());
    for (const id of [IDS.positron, IDS.andoria])
      expect(bodiesTo(b.f, messagesOf(id))).toEqual([{ message_id: A_WRITE_ID, text: "/goal-resume", as_command: true, confirm: null, hold_ms: 0, shown_message_id: null, park: true }]);
    expect(b.f.requests.filter((request) => request.method === "POST" && request.path.endsWith("/messages"))).toHaveLength(2);
    expect([b.session.says.allWord(b.clock.now()), b.session.flow.strip.get(), resumable(b), b.faults]).toEqual(["Resume sent to 2 goals", null, [], []]);
  });

  // Where a message of his that did not go is said today (`messageNotSent`).
  it("oneThatDidNotGoIsSaidOnTheStripByItsGoalsTitleAndAPositronSessionsGoesWithThePurge", async () => {
    const b = await following();
    await b.session.changed(page([], { resynced: true }));
    await stoppedFleet(b);
    b.f.on("POST", messagesOf(IDS.positron), { status: 422, json: refusal("chat_unavailable", "Chat with this session at its terminal for now.") });
    b.session.resumeAll();
    await settle();
    expect(b.session.says.allWord(b.clock.now())).toBe("Resume sent to 2 of 3 goals");
    expect(b.session.flow.strip.get()).toMatchObject({ text: "Not sent \u00B7 Resume \u00B7 positron-eval-harness \u00B7 Chat with this session at its terminal for now.", tone: "danger", shut: true });
    // What was refused may be pressed again at once, and it alone.
    expect(resumable(b)).toEqual([IDS.positron]);
    b.session.flow.withholdPositronTitles();
    expect(b.session.flow.strip.get()?.text).toBe("Not sent \u00B7 Resume \u00B7 Positron item \u00B7 Chat with this session at its terminal for now.");
  });

  // The page was hidden while the press was on its way, and with it every title of the fleet's was let go (C1.6): the line names no session.
  it("aFailureSaidOnceTheFleetIsForgottenNamesNoSession", async () => {
    const b = await following();
    await b.session.changed(page([], { resynced: true }));
    await stoppedFleet(b);
    const refused = gate(b.f, "POST", messagesOf(IDS.positron), { status: 422, json: refusal("chat_unavailable", "Chat with this session at its terminal for now.") });
    b.session.resumeAll();
    await settle();
    b.session.setVisible(false);
    refused.open();
    await settle();
    expect(b.session.flow.strip.get()?.text).toBe("Not sent \u00B7 Resume \u00B7 1 goal \u00B7 Chat with this session at its terminal for now.");
  });

  // With hera out of reach the whole press is one line, and not one a goal, each to be put away by an act of his.
  it("aPressThatNoneOfItReachedHeraIsOneLine", async () => {
    const b = await following();
    await b.session.changed(page([], { resynced: true }));
    await stoppedFleet(b);
    b.f.on("POST", CHATS, { fail: true });
    b.session.resumeAll();
    await settle();
    const line = b.session.flow.strip.get();
    expect([line?.text, b.session.says.allWord(b.clock.now())]).toEqual(["Not sent \u00B7 Resume \u00B7 3 goals \u00B7 " + b.session.offlineLine(), null]);
    await b.clock.advance(1_000);
    b.session.flow.acted(b.clock.now());
    expect(b.session.flow.strip.get()).toBeNull();
  });
});
