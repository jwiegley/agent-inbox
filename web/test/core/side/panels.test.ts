// A detail's open items as panels, answered in place (S10.5, S10.6, C3.4;
// the design's 7.6): which items a session's and a steward's detail draw,
// the bar of each, what its Next does, and the one clock that holds every
// control of the detail that starts a write. Three groups of tests: the four
// cases of FleetDetailScreenTests.swift on `DetailPanels`, each under its
// Swift name; the plan's own; and the cases of the pre-flight's rulings. And
// after them the fix wave of W4's, and the answering controls of John's J60
// (the parity pass's Task 24).
//
// Where a web test differs from the Swift's, each for a rule of the web's:
// - The Swift's `DetailPanels.ids`, `drawn` and `next` are `panelIds`,
//   `panelsDrawn` and `panelNext`. `panelNext` is a detail's rule alone: it
//   takes the bar and nothing else, where the Swift's also says what a chat's
//   pinned panel does (`onDetail: false`, `leftTheStream`, `collapsed`). The
//   chat's rule is `offersNext` of chat/questions.ts here, which a chat's
//   screen asks, and its cases are that file's own.
// - A panel is a pinned question (`OpenQuestions`, the chat's) over a source
//   of ids, read off one cell, `view`: there is no host object for each.
// - hera's answers are scripted, and what a sync would bring is handed to the
//   session as a change. Each case stands on a real session over a scripted
//   hera (test/support/session.ts), its page visible, hera heard, and the
//   items the case names synced as a sync serves them, without context.
// - A personal item's panel is drawn of the session's snapshot and asks hera
//   for nothing (the fix wave's X5); the cases that script a whole read of
//   one hold that it is not asked for, or are of a snapshot that cannot
//   serve.
// - A panel's controls share the clock of their detail: a control that
//   starts a write takes nothing for SETTLE_MS after the panels, or what
//   stands over them, last moved, a panel's first drawing among the moves. A
//   case that writes moves the clock past that first.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7", the check mark "\u2713".
import { describe, expect, it } from "vitest";
import { BottomWrites } from "../../../src/core/chat/bottom";
import { offersNext, pinnedBar } from "../../../src/core/chat/questions";
import type { PinnedQuestion } from "../../../src/core/chat/questions";
import { digestOfItem } from "../../../src/core/digest";
import type { AnswerBar, EscapeButton, TypeSize } from "../../../src/core/item/answerBar";
import type { WriteOp } from "../../../src/core/item/answerFlow";
import { ConditionSheet } from "../../../src/core/item/sheets";
import { SETTLE_MS } from "../../../src/core/settle";
import { openItemsOf } from "../../../src/core/side/detailScreens";
import { DetailPanels, detailBar, panelIds, panelNext, panelsDrawn } from "../../../src/core/side/panels";
import type { DetailPanel } from "../../../src/core/side/panels";
import { STORES } from "../../../src/core/store/db";
import { decodeEvent } from "../../../src/core/wire/events";
import type { Item, ItemOption } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { formatWireTime } from "../../../src/core/wire/time";
import { settle } from "../../support/clock";
import { fleetFixture, scriptFleet } from "../../support/fleetFixture";
import { fixture } from "../../support/node";
import { itemEvent } from "../../support/pages";
import { A_WRITE_ID } from "../../support/scriptedFetch";
import type { Answer as Scripted } from "../../support/scriptedFetch";
import { CONNECTION, H, H2, SERVED, STREAM, accepted, answerOf, answerOfDevice, bench, bodiesTo, cancelled, change, deletes, hold, holdOf, item, live, page, readOf, recordsOf,
  sentTo, wholeOf } from "../../support/session";
import type { Bench } from "../../support/session";

// ares-pipeline's poll (c17-poll), the Positron poll (c17-positron), nix-steward's question (steward-nix-ready), the stall's notice (notice-stall).
const POLL = "qna:2b3b5c56de32", POSITRON = "qna:7d0e4b1c9a2f", QUESTION = "stq:nix-steward:nix-4", NOTICE = "page:0123456789abcdef0123456789abcdef";
const POLL_ASK = "Write the migration for file (2) only, or both?", POLL_DIGEST = "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a";
const NOBODYS = "qna:000000000001";

// The items of the sample `name` as a sync serves them, in the order of its
// events: each event's sample with the event's seq as its own and no context
// (Fixtures.manifestItems).
function manifest(name: string): Item[] {
  return (parseJson(fixture(name)) as { events: { seq: number; item: string }[] }).events.map((entry) => {
    const event = decodeEvent(parseJson(JSON.stringify(itemEvent(entry.seq, entry.item, { context: null }))));
    if (event.payload.type !== "item") throw new Error("the sample " + entry.item + " did not read as an item");
    return event.payload.item;
  });
}

// The sample `name` as a sync serves it: without its context.
const served = (name: string, over: Partial<Item> = {}): Item => item(name, { context: null, ...over });

// The sample `name` as `GET /v1/items/<id>` serves it whole, with `context`, and the keys of `over` in place of its own.
function whole(name: string, context: string, over: Record<string, unknown> = {}): Scripted {
  return { status: 200, json: { item: { ...(JSON.parse(fixture(name)) as Record<string, unknown>), context, ...over } } };
}

// A session whose page is visible, hera heard, and whose sync brought `items`.
async function synced(items: Item[]): Promise<Bench> {
  const b = await bench();
  await live(b);
  await b.session.changed(page(items));
  await settle();
  return b;
}

// What a case hands the panels beside its bench's session and clock.
interface With { size?: TypeSize; live?: () => boolean; faults?: unknown[] }

// The panels of a detail over `b`'s session, on its clock and its timers, in standard type and with hera heard unless `on` says otherwise.
function panelsOver(b: Bench, on: With = {}): DetailPanels {
  return new DetailPanels({ session: b.session, now: b.clock.now, timeZone: "UTC", size: () => on.size ?? "standard", live: on.live ?? (() => true),
    setTimeout: b.clock.setTimeout, clearTimeout: b.clock.clearTimeout, onFault: (error) => { (on.faults ?? b.faults).push(error); } });
}

// The one panel the view lists; and what a case reads of each panel listed: its id and the type of its bar.
function only(panels: DetailPanels): DetailPanel {
  const view = panels.view.get();
  if (view.length !== 1 || view[0] === undefined) throw new Error("the view lists " + String(view.length) + " panels");
  return view[0];
}
const bars = (panels: DetailPanels): [string, string][] => panels.view.get().map((panel) => [panel.id, panel.screen.bar.type]);

// The one question the panels' own list holds, as that list draws it: its bar is the item's own screen's.
function question(panels: DetailPanels): PinnedQuestion {
  const view = panels.questions.view.get();
  if (view.length !== 1 || view[0] === undefined) throw new Error("the list holds " + String(view.length) + " questions");
  return view[0];
}

// The panels of `ids` drawn, each read whole where it needs it, and the detail still for the settle time: their controls wait no more.
async function drawn(b: Bench, panels: DetailPanels, ids: readonly string[]): Promise<void> {
  panels.setListed(ids);
  await settle();
  await b.clock.advance(SETTLE_MS);
}

// How often the item `id` was read whole; and the POSTs hera was sent but the reports of presence.
const readsOf = (b: Bench, id: string): number => sentTo(b.f, "GET", wholeOf(id)).length;
const posts = (b: Bench): string[] => b.f.requests.filter((request) => request.method === "POST" && request.path !== "/v1/presence").map((request) => request.path);

// How often `panels` set its view since this was called.
function setsOf(panels: DetailPanels): { count: number } {
  const sets = { count: 0 };
  panels.view.subscribe(() => {
    sets.count += 1;
  });
  return sets;
}

describe("FleetDetailScreenTests.swift", () => {
  it("aDetailKeepsTheIdsItDrewWhileTheModelCannotSay", () => {
    expect(panelIds(["qna:2b3b5c56de32"], null)).toEqual(["qna:2b3b5c56de32"]);
    expect(panelIds(["qna:2b3b5c56de32"], [])).toEqual([]);
    expect(panelIds([], ["stq:nix-steward:nix-4"])).toEqual(["stq:nix-steward:nix-4"]);
    // The Swift's own lines.
    expect(panelIds(["qna:1"], null)).toEqual(["qna:1"]);
    expect(panelIds(["qna:1"], [])).toEqual([]);
    expect(panelIds([], ["qna:2", "page:3"])).toEqual(["qna:2", "page:3"]);
    expect(panelIds([], null)).toEqual([]);
  });

  // Of a session's open items hera lists, a stall notice and an unread chat
  // here, a detail draws every one but the chat as a panel; the chat is the
  // foot's Chat's. The samples' items carry the digests the device computes.
  it("aDetailDrawsEveryOpenItemButAChatAsAPanel", async () => {
    expect(panelsDrawn([item("fleet-notice-stall"), item("fleet-chat"), item("c17-poll")]).map((i) => i.kind)).toEqual(["notice", "poll"]);
    // The Swift's own lines.
    const { f, model } = await fleetFixture();
    scriptFleet(f, "fleet-every-word");
    await model.refresh();
    const stale = "e0000005-1794100000", notice = "page:e0000005e0000005e0000005e0000005";
    const listed = openItemsOf(model, { type: "session", id: stale });
    expect(listed).toEqual(["chat:" + stale, notice]);                                    // hera's list turned round: the newest first (J94)
    const words = manifest("fleet-words");
    for (const one of words) expect(await digestOfItem(one), one.id).toBe(one.display_digest);
    const stored = words.filter((one) => listed?.includes(one.id) === true);
    expect(stored.map((one) => one.kind)).toEqual(["notice", "chat"]);
    expect(stored.every((one) => one.asker.session_id === stale && one.stream !== null)).toBe(true);
    expect(panelsDrawn(stored).map((one) => one.id)).toEqual([notice]);
    // Every other item is drawn: the polls, the yes/no items, a steward's
    // questions, the notices, and a page that reads as a chat, which is not
    // the session's own chat.
    const all = STREAM;
    for (const kind of ["poll", "yesno", "notice", "chat"]) expect(all.some((one) => one.kind === kind), kind).toBe(true);
    expect(panelsDrawn(all).map((one) => one.id)).toEqual(all.map((one) => one.id).filter((id) => id !== "chat:48d63b54-1793914207"));
    expect(panelsDrawn(all).some((one) => one.kind === "chat" && one.id.startsWith("page:"))).toBe(true);
    expect(panelsDrawn([])).toEqual([]);
  });

  // Next on a detail's bar: a notice's marks it read; a bar whose answer has
  // settled or whose item has left the stream offers none, since nothing
  // follows the panel there; and no other bar has a Next. The Swift's lines
  // above a chat (`onDetail: false`) are the chat's own rule here.
  it("nextOnADetailsBarMarksANoticeReadAndASettledBarOffersNone", () => {
    const chat: EscapeButton = { title: "Chat", enabled: true, reason: null };
    for (const notice of [{ type: "notice", chat: null }, { type: "notice", chat }] as AnswerBar[]) expect(panelNext(notice)).toBe("markRead");
    for (const bar of [{ type: "settled", line: "Sending 1" }, { type: "resolved", line: "Answered 1 \u00B7 ares-pipeline" }] as AnswerBar[]) expect(panelNext(bar), bar.type).toBeNull();
    const others: AnswerBar[] = [
      { type: "changed" }, { type: "loading" }, { type: "needsPane", reason: "Answer at the terminal." },
      { type: "stewardNotReady", reason: "not ready", buttons: [], more: null, style: "stacked" },
      { type: "options", buttons: [], moreSheet: null, reply: null, chat, more: null, style: "stacked", armed: false },
    ];
    for (const bar of others) expect(panelNext(bar), bar.type).toBeNull();
  });

  // While John writes above a chat, a question that has left the stream is
  // its line and its state alone, with no Next of its own, and has it again
  // once he stops writing; on a detail it has none either way, and a
  // notice's Next, which marks it read, is no chat's and stays. The Swift
  // asks one function for a detail's panel and a chat's: the detail's lines
  // are `panelNext`'s, and the chat's are `offersNext`'s, whose Next is a
  // question's that left the stream.
  it("whileJohnWritesAQuestionThatLeftTheStreamHasNoNextOfItsOwn", () => {
    const held: AnswerBar = { type: "settled", line: "Sending 1" }, closed: AnswerBar = { type: "resolved", line: "Answered 1 \u00B7 4 s" };
    for (const bar of [held, closed]) expect(panelNext(bar), bar.type).toBeNull();
    expect(panelNext({ type: "settled", line: "Check the pane: the answer may not have been applied" })).toBeNull();
    expect(panelNext({ type: "notice", chat: null })).toBe("markRead");
    expect(panelNext({ type: "changed" })).toBeNull();
    // Above a chat: collapsed while he writes, no Next of its own; whole, its Next again.
    expect(offersNext({ screen: { bar: closed }, collapsed: { command: null, wholeQuestion: false } })).toBe(false);
    expect(offersNext({ screen: { bar: closed }, collapsed: null })).toBe(true);
  });
});

describe("a detail's open items as panels: the plan's own cases", () => {
  it("aPanelIsItsItemsScreenAndStaysTheSameHostWhileItIsListed", async () => {
    const b = await synced([served("c17-poll"), served("fleet-chat")]);
    b.f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT"));
    const panels = panelsOver(b, { size: "large" });
    expect(panels.view.get()).toEqual([]);
    panels.setListed(["qna:2b3b5c56de32"]);
    await settle();
    const panel = only(panels);
    // A personal item's panel is drawn of the session's snapshot (the fix wave's X5): its words, no context, which a panel does not draw, and no read of the item.
    expect([panel.id, panel.screen.bar.type, panel.collapsed, panel.next, panel.shown!.item.ask, panel.screen.content.question, panel.screen.content.context]).toEqual(
      ["qna:2b3b5c56de32", "options", null, null, POLL_ASK, POLL_ASK, null]);
    expect(readsOf(b, POLL)).toBe(0);
    // In large type the item's own screen gives its options the full width; a panel's stand stacked.
    const own = question(panels).screen.bar, pinned = panel.screen.bar;
    expect([own.type === "options" && own.style, pinned.type === "options" && pinned.style]).toEqual(["fullWidth", "stacked"]);
    // Drawn again with nothing changed: the same panel, and nothing read again.
    const before = panels.view.get();
    panels.refresh();
    await settle();
    expect([panels.view.get(), readsOf(b, POLL)]).toEqual([before, 0]);
    // The list the model gives is the one held: telling it again draws nothing, so that a screen may tell it at every drawing.
    const told = panels.view.get();
    panels.setListed(["qna:2b3b5c56de32"]);
    expect(panels.view.get()).toBe(told);
    // The model cannot say: the panel drawn stays.
    panels.setListed(null);
    expect(bars(panels)).toEqual([[POLL, "options"]]);
    panels.setListed([]);
    expect(panels.view.get()).toEqual([]);
    // The model cannot say, and nothing was drawn: nothing is.
    panels.setListed(null);
    expect(panels.view.get()).toEqual([]);
    // An id the session holds no item for draws no panel, and neither does the session's chat.
    panels.setListed([NOBODYS, "chat:e0000005-1794100000", POLL]);
    expect(bars(panels)).toEqual([[POLL, "options"]]);
    expect(readsOf(b, "chat:e0000005-1794100000")).toBe(0);
    panels.close();
  });

  it("aTapOnAPanelAnswersTheVersionShownByThePathScreen", async () => {
    const b = await synced([served("c17-poll")]);
    b.f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT"));
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    b.f.on("DELETE", holdOf(H), cancelled(H, "answer", POLL));
    const panels = panelsOver(b);
    await drawn(b, panels, [POLL]);
    expect(await panels.questions.tapOption(POLL, "1")).toEqual({ type: "held", holdId: H });
    expect(bodiesTo(b.f, answerOf(POLL))).toMatchObject([{ path: "screen", choice: "1", display_digest: "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a" }]);
    expect(only(panels).shown!.item.display_digest).toBe(POLL_DIGEST);
    expect(b.session.flow.strip.get()).toMatchObject({ text: "Answered File (2) only \u00B7 ares-pipeline \u00B7 Undo", undoable: true });
    await b.session.flow.undo();
    expect(deletes(b.f)).toEqual([holdOf(H)]);
    panels.close();
  });

  // A detail's panel is its item's screen, bar and all, and so is its line over the options: while the engine is only
  // on its way to hera, as in a document's first moments, no panel says Offline (app/arrival.ts; the lead's ruling of
  // 2026-12-04), and once the engine has found hera out of reach each says it as it always did.
  it("noPanelSaysOfflineWhileTheEngineIsOnlyOnItsWayToHera", async () => {
    const b = await synced([served("c17-poll")]);
    b.f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT"));
    let heard = true;
    const panels = panelsOver(b, { live: () => heard });
    await drawn(b, panels, [POLL]);
    expect([bars(panels), only(panels).screen.offlineLine]).toEqual([[[POLL, "options"]], null]);
    heard = false;
    b.session.connectionChanged("hidden", CONNECTION);
    b.session.connectionChanged("syncing", CONNECTION);
    panels.refresh();
    expect([b.session.arriving, only(panels).screen.offlineLine]).toEqual([true, null]);
    b.session.connectionChanged("backoff", CONNECTION);
    panels.refresh();
    expect([b.session.arriving, only(panels).screen.offlineLine]).toEqual([false, "Offline: sends within 10 min of reconnecting"]);
    panels.close();
  });

  // A steward's question answered on its steward's detail: the strip shows
  // each receipt's line as hera sent it, `Sent` and then `Applied`, and the
  // panel's bar says where the answer is, with no Next of its own.
  it("anAnswerOnAStewardsDetailIsSentThenApplied", async () => {
    const SENT = "Sent to ingest-steward";
    const asked = served("steward-nix-ready");
    const b = await synced([asked]);
    b.f.on("GET", wholeOf(QUESTION), whole("steward-nix-ready", "THE QUESTION'S CONTEXT"));
    b.f.on("POST", answerOf(QUESTION), accepted(H, "answer", QUESTION));
    const panels = panelsOver(b);
    await drawn(b, panels, [QUESTION]);
    const bar = only(panels).screen.bar;
    if (bar.type !== "options") throw new Error("the question's panel offers no options");
    const letter = bar.buttons.find((button) => button.enabled)!.key;
    expect(letter).toBe("A");
    expect(await panels.questions.tapOption(QUESTION, letter)).toEqual({ type: "held", holdId: H });
    const answerId = String(bodiesTo(b.f, answerOf(QUESTION))[0]!.answer_id);
    panels.refresh();
    expect([only(panels).screen.bar, only(panels).next]).toEqual([{ type: "settled", line: "Sending A" }, null]);

    // The hold ends, the letter is typed, and the steward has yet to apply it.
    const given = { path: "screen", choice: letter, given_at: "2026-11-07T22:20:06.000Z" };
    const sent: Item = { ...asked, rev: 2, seq: 1050, state: "sending", stream: null, reason: null,
      answer: answerOfDevice(answerId, { state: "sent", code: null, text: SENT, at: "2026-11-07T22:20:09.000Z" }, given) };
    await b.clock.advance(3000);
    await b.session.changed(change({ items: [QUESTION], snapshots: [sent], holds: [hold(H, "answer", QUESTION, "applied")] }));
    expect(b.session.flow.strip.get()).toMatchObject({ text: SENT, undoable: false });
    panels.refresh();
    expect([only(panels).screen.bar, only(panels).next]).toEqual([{ type: "resolved", line: SENT }, null]);

    // The steward's turn: the receipt is `applied`.
    await b.clock.advance(5000);
    const applied: Item = { ...sent, rev: 3, seq: 1051, state: "answered", reason: { code: "answered", text: "Answered A \u00B7 8 s", at: "2026-11-07T22:20:15.000Z" },
      answer: answerOfDevice(answerId, { state: "applied", code: null, text: "\u2713 Applied", at: "2026-11-07T22:20:15.000Z" }, given) };
    await b.session.changed(change({ items: [QUESTION], snapshots: [applied] }));
    expect(b.session.flow.strip.get()).toMatchObject({ text: "\u2713 Applied", tone: "success", undoable: false });
    panels.refresh();
    const settled = only(panels);
    expect([settled.screen.bar, panelNext(settled.screen.bar), settled.next]).toEqual([{ type: "resolved", line: "Answered: pin \u00B7 8 s" }, null, null]);
    expect(await panels.questions.tapOption(QUESTION, letter)).toBeNull();
    expect(posts(b)).toEqual([answerOf(QUESTION)]);
    panels.close();
  });

  // The purge (C1.6): the screen that owns the panels tells their list that
  // the Positron text is forgotten, at each move of the session's `purges`.
  it("aPurgeDropsAPositronPanelsTextAndItComesBackWhenTextMayShow", async () => {
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
    const sample = JSON.parse(fixture("c17-positron")) as { asker: Record<string, unknown> };
    const b = await synced([served("c17-positron")]);
    b.f.on("GET", wholeOf(POSITRON), whole("c17-positron", "SHARD CONTEXT WORDS", { withheld: false, ask: text.ask, options: text.options,
      asker: { ...sample.asker, title: text.title } }));
    const panels = panelsOver(b);
    panels.setListed([POSITRON]);
    expect([only(panels).positron, only(panels).screen.bar.type, only(panels).shown]).toEqual([true, "loading", null]);
    await settle();
    expect([only(panels).screen.content.question, only(panels).positron, only(panels).screen.bar.type, readsOf(b, POSITRON)]).toEqual([text.ask, true, "options", 1]);

    // The page is hidden: the session purges, and the screen tells the list.
    const purges = b.session.purges.get();
    b.session.setVisible(false);
    expect(b.session.purges.get()).toBe(purges + 1);
    panels.questions.forgetPositronText();
    panels.refresh();
    expect([only(panels).id, only(panels).screen.bar.type, only(panels).shown, only(panels).screen.content.question, only(panels).screen.content.context]).toEqual(
      [POSITRON, "loading", null, null, null]);
    expect(JSON.stringify(panels.view.get())).not.toContain("gpu-7");
    await settle();
    for (const name of STORES) expect(JSON.stringify(await recordsOf(b.db, name)), name).not.toContain("gpu-7");
    expect(readsOf(b, POSITRON)).toBe(1);

    // Text may show again: the item is read whole once more, and the question is back.
    b.session.setVisible(true);
    panels.refresh();
    await settle();
    expect([readsOf(b, POSITRON), only(panels).screen.content.question, only(panels).screen.bar.type]).toEqual([2, text.ask, "options"]);
    panels.close();
  });
});

describe("a detail's open items as panels: the pre-flight's rulings", () => {
  // A panel's first drawing puts its controls where nothing stood: a tap
  // inside the settle time sends nothing, the view says that its controls
  // wait, and it is set again by itself once the time is over (E13; the chat
  // plan's D4).
  it("aTapInsideTheWaitSendsNothing", async () => {
    const b = await synced([served("c17-poll")]);
    b.f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT"));
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    const panels = panelsOver(b);
    panels.setListed([POLL]);
    await settle();
    expect([only(panels).screen.bar.type, only(panels).waits, panels.still.waits()]).toEqual(["options", true, true]);
    expect(await panels.questions.tapOption(POLL, "1")).toBeNull();
    await b.clock.advance(SETTLE_MS - 1);
    expect([only(panels).waits, await panels.questions.tapOption(POLL, "1"), posts(b)]).toEqual([true, null, []]);
    const sets = setsOf(panels);
    await b.clock.advance(1);
    expect([only(panels).waits, panels.still.waits(), sets.count]).toEqual([false, false, 1]);
    expect((await panels.questions.tapOption(POLL, "1"))!.type).toBe("held");
    expect(posts(b)).toEqual([answerOf(POLL)]);
    panels.close();
  });

  // The item screen's C5 (R2's residue) for a panel: hera holds a version
  // the page could not read, so the session marks the item, and the copy
  // read before that is let go. The marked snapshot shows, which needs the
  // pane and offers no option, until a read made after the mark brings an
  // answerable version (E13).
  it("aSupersededItemsPanelOffersNoOption", async () => {
    const b = await synced([served("c17-poll")]);
    b.f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT"));
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    const panels = panelsOver(b);
    await drawn(b, panels, [POLL]);
    expect([only(panels).screen.bar.type, only(panels).waits]).toEqual(["options", false]);
    let open: () => void = () => {};
    const opened = new Promise<void>((resolve) => {
      open = resolve;
    });
    b.f.on("GET", wholeOf(POLL), () => opened.then(() => whole("c17-poll", "THE POLL'S LATER CONTEXT", { rev: 2 })));
    // No refresh is asked of the panels here: the session tells their list of the mark.
    await b.session.changed(change({ items: [POLL], unread: [POLL] }));
    const marked = only(panels);
    expect([marked.screen.bar, marked.shown!.item.superseded, marked.next]).toEqual([{ type: "needsPane", reason: "Answer at the terminal." }, true, null]);
    await b.clock.advance(SETTLE_MS);
    expect([only(panels).waits, await panels.questions.tapOption(POLL, "1"), posts(b)]).toEqual([false, null, []]);
    // The read made after the mark, the panel's first of this item (its snapshot served it until the mark): its copy is the item as hera holds it, and takes an
    // answer once it has stood.
    open();
    await settle();
    expect([readsOf(b, POLL), only(panels).screen.bar.type, only(panels).screen.content.context, only(panels).shown!.item.rev]).toEqual([1, "options", "THE POLL'S LATER CONTEXT", 2]);
    expect(await panels.questions.tapOption(POLL, "1")).toBeNull();
    await b.clock.advance(SETTLE_MS);
    expect(await panels.questions.tapOption(POLL, "1")).toEqual({ type: "held", holdId: H });
    panels.close();
  });

  // A panel that leaves lets the one under it rise to where it stood: the
  // rest is held for the settle time (E13; the chat plan's Q8b).
  it("aPanelThatLeavesHoldsTheRest", async () => {
    const b = await synced([served("notice-stall"), served("c17-poll")]);
    b.f.on("GET", wholeOf(NOTICE), whole("notice-stall", "THE NOTICE'S CONTEXT"));
    b.f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT"));
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    const panels = panelsOver(b);
    await drawn(b, panels, [NOTICE, POLL]);
    expect(panels.view.get().map((panel) => [panel.id, panel.screen.bar.type, panel.next, panel.waits])).toEqual(
      [[NOTICE, "notice", "markRead", false], [POLL, "options", null, false]]);
    // hera lists the notice no more.
    panels.setListed([POLL]);
    expect([bars(panels), only(panels).waits, panels.still.waits()]).toEqual([[[POLL, "options"]], true, true]);
    expect([await panels.questions.tapOption(POLL, "1"), posts(b)]).toEqual([null, []]);
    await b.clock.advance(SETTLE_MS);
    expect([only(panels).waits, (await panels.questions.tapOption(POLL, "1"))!.type]).toEqual([false, "held"]);
    panels.close();
  });

  // A notice's Next on a detail marks it read, a held write of the flow's on the version shown (E13, E14).
  it("aNoticesNextMarksItRead", async () => {
    const b = await synced([served("notice-stall")]);
    b.f.on("GET", wholeOf(NOTICE), whole("notice-stall", "THE NOTICE'S CONTEXT"));
    b.f.on("POST", readOf(NOTICE), accepted(H, "read", NOTICE));
    const panels = panelsOver(b);
    panels.setListed([NOTICE]);
    await settle();
    expect([only(panels).next, only(panels).waits, await panels.questions.markRead(NOTICE)]).toEqual(["markRead", true, null]);
    await b.clock.advance(SETTLE_MS);
    expect(await panels.questions.markRead(NOTICE)).toEqual({ type: "held", holdId: H });
    expect(bodiesTo(b.f, readOf(NOTICE))).toEqual([{ hold_ms: 3000, read: true, reason: "read", write_id: A_WRITE_ID }]);
    expect(b.session.flow.strip.get()).toMatchObject({ text: "Marked read \u00B7 director \u00B7 Undo", undoable: true });
    panels.close();
  });

  // A detail's bar is the chat's pinned bar with no Chat (E13, E14): a held
  // Chat has no screen to stay in on a detail, and the Chat at the detail's
  // foot is the way to the session's chat.
  it("aDetailsBarIsThePinnedBarWithNoChat", async () => {
    // ares-pipeline's router card: its Reply is a text sheet, its Chat is Chat about this, which a chat's pinned panel keeps.
    const b = await synced([served("c17-poll-r6")]);
    b.f.on("GET", wholeOf(POLL), whole("c17-poll-r6", "THE POLL'S CONTEXT"));
    const panels = panelsOver(b, { size: "large" });
    await drawn(b, panels, [POLL]);
    const asked = question(panels), own = asked.screen.bar, pinned = pinnedBar(asked), bar = only(panels).screen.bar;
    if (own.type !== "options" || pinned.type !== "options" || bar.type !== "options") throw new Error("no options bar");
    expect([own.chat?.enabled, pinned.chat?.enabled, own.reply?.enabled, own.style, pinned.style]).toEqual([true, true, true, "fullWidth", "stacked"]);
    expect(bar).toEqual({ ...pinned, chat: null });
    expect([bar.chat, bar.reply, bar.more, bar.moreSheet, bar.style]).toEqual([null, own.reply, null, null, "stacked"]);
    expect(detailBar(asked)).toEqual(bar);
    // A notice's bar loses its Chat too.
    const chat: EscapeButton = { title: "Chat", enabled: true, reason: null };
    expect(detailBar({ screen: { item: asked.screen.item, bar: { type: "notice", chat } } })).toEqual({ type: "notice", chat: null });
    expect(detailBar({ screen: { item: asked.screen.item, bar: { type: "notice", chat: null } } })).toEqual({ type: "notice", chat: null });
    // A steward that has not read its labels: no More, as on a chat's pinned panel. Every other bar is drawn as it is.
    const unread: AnswerBar = { type: "stewardNotReady", reason: "not ready", buttons: [], more: chat, style: "stacked" };
    expect(detailBar({ screen: { item: asked.screen.item, bar: unread } })).toEqual({ ...unread, more: null });
    for (const other of [{ type: "needsPane", reason: "Answer at the terminal." }, { type: "settled", line: "Sending 1" }, { type: "resolved", line: "Answered in the pane: 2" },
      { type: "changed" }, { type: "loading" }] as const) expect(detailBar({ screen: { item: asked.screen.item, bar: other } }), other.type).toBe(other);
    panels.close();
  });

  // One clock for a detail (E15). What stands over the panels moved: every
  // control of the detail that starts a write waits from now, Digest among
  // them, and the view is set anew once the wait has had its time, a panel
  // listed or not, so that the screen draws its controls free again.
  it("whatStandsOverThePanelsMovesTheirClockAndTheViewIsSetAgainOnce", async () => {
    const b = await synced([served("c17-poll")]);
    b.f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT"));
    const panels = panelsOver(b);
    panels.setListed([]);
    const sets = setsOf(panels), timers = b.clock.pending;
    expect(panels.still.waits()).toBe(false);
    // The first drawing tells the key of what stands over the panels: a move.
    panels.above("a1");
    expect([panels.still.waits(), b.clock.pending, sets.count]).toEqual([true, timers + 1, 0]);
    // The same key at the next drawing: nothing moved, and the wait is not begun anew.
    await b.clock.advance(SETTLE_MS - 1);
    panels.above("a1");
    expect([panels.still.waits(), sets.count]).toEqual([true, 0]);
    await b.clock.advance(1);
    expect([panels.still.waits(), b.clock.pending, sets.count, panels.view.get()]).toEqual([false, timers, 1, []]);
    await b.clock.advance(SETTLE_MS);
    expect(sets.count).toBe(1);
    // Another key: the wait anew; and a move inside the wait is waited out from the later one, by the one timer.
    panels.above("b2");
    await b.clock.advance(SETTLE_MS - 1);
    panels.above("c3");
    expect([panels.still.waits(), b.clock.pending]).toEqual([true, timers + 1]);
    await b.clock.advance(1);
    expect([panels.still.waits(), sets.count, b.clock.pending]).toEqual([true, 1, timers + 1]);
    await b.clock.advance(SETTLE_MS - 1);
    expect([panels.still.waits(), sets.count, b.clock.pending]).toEqual([false, 2, timers]);

    // With a panel listed: its controls wait at once, and are free again once, by one setting of the view.
    await drawn(b, panels, [POLL]);
    expect(only(panels).waits).toBe(false);
    const withPanel = setsOf(panels);
    panels.above("d4");
    expect([only(panels).waits, withPanel.count]).toEqual([true, 1]);
    await b.clock.advance(SETTLE_MS);
    expect([only(panels).waits, withPanel.count, b.clock.pending]).toEqual([false, 2, timers]);
    panels.close();
  });

  // The clock tells its watchers of a move and throws the first one's error
  // to whoever moved it; a listener of the view may throw as well. Neither
  // reaches the drawing that told of the move, nor ends the wait (E15; the
  // guarded sets of E4).
  it("aThrowAtAMoveGoesToTheFaultsAndTheWaitStands", async () => {
    const b = await synced([served("c17-poll")]);
    b.f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT"));
    const faults: unknown[] = [];
    const panels = panelsOver(b, { faults });
    const watcher = new Error("a watcher of the clock threw"), listener = new Error("a listener of the view threw");
    const unwatch = panels.still.watch(() => {
      throw watcher;
    });
    panels.above("a1");
    expect([faults, panels.still.waits()]).toEqual([[watcher], true]);
    unwatch();
    await b.clock.advance(SETTLE_MS);
    faults.length = 0;
    // A listener of the view that throws: the panels are listed all the same, and the timer's own setting is guarded too.
    panels.view.subscribe(() => {
      throw listener;
    });
    panels.setListed([POLL]);
    expect([faults.length > 0, faults.every((fault) => fault === listener), bars(panels)]).toEqual([true, true, [[POLL, "options"]]]);
    await settle();
    faults.length = 0;
    await b.clock.advance(SETTLE_MS);
    expect([faults.length > 0, faults.every((fault) => fault === listener), only(panels).waits, panels.still.waits()]).toEqual([true, true, false, false]);
    panels.close();
  });

  // A steward's Digest from its detail (S10.6, C3.4; E15, E16): a held write
  // of the flow's, which a tap inside the detail's wait does not start.
  it("aDigestInsideTheWaitSendsNothing", async () => {
    const DIGEST = "/v1/stewards/nix-steward/digest", NIX_CHAT = "chat:5e6f7a8b-1794003600";
    const b = await synced([]);
    b.f.on("POST", DIGEST, accepted(H, "digest", NIX_CHAT));
    b.f.on("DELETE", holdOf(H), cancelled(H, "digest", NIX_CHAT));
    const panels = panelsOver(b);
    panels.setListed([]);
    panels.above("a1");
    expect([await panels.digest("nix-steward", 1), posts(b)]).toEqual([null, []]);
    await b.clock.advance(SETTLE_MS - 1);
    expect([await panels.digest("nix-steward", 1), posts(b)]).toEqual([null, []]);
    await b.clock.advance(1);
    expect(await panels.digest("nix-steward", 1)).toEqual({ type: "held", holdId: H });
    expect(bodiesTo(b.f, DIGEST)).toEqual([{ hold_ms: 3000, write_id: A_WRITE_ID }]);
    expect(b.session.flow.strip.get()).toMatchObject({ text: "Digest \u00B7 nix-steward \u00B7 Undo", undoable: true, holdId: H });
    await b.session.flow.undo();
    expect(deletes(b.f)).toEqual([holdOf(H)]);
    // hera's refusal is the flow's to show: its line, as it stands. The detail waited the settle time from the first Digest's answer (the fix wave's X1).
    b.f.on("POST", DIGEST, { status: 404, json: { error: { code: "not_a_steward", reason: "No such steward.", args: {}, retry_after_s: null } } });
    await b.clock.advance(SETTLE_MS);
    expect(await panels.digest("nix-steward", 1)).toEqual({ type: "refused", line: "No such steward." });
    expect(b.session.flow.strip.get()).toMatchObject({ text: "No such steward.", undoable: false });
    panels.close();
  });

  // W7's Task 13 (W4's residue: a hold's frame adopting a Digest whose 202
  // was lost). The Digest a detail asks names its steward's session, the one
  // the conductor's row of the fleet's snapshot holds, so that the flow knows
  // the Digest by the chat hera's hold of it names (C3.4): one whose call got
  // no answer is then taken from its hold's frame, with its Undo. A steward
  // the snapshot does not list names no session, and its Digest is known by
  // its 202 alone, as every Digest was before.
  it("digestNamesItsStewardsSession", async () => {
    const DIGEST = "/v1/stewards/nix-steward/digest", NIX_SESSION = "5e6f7a8b-1794003600", NIX_CHAT = "chat:" + NIX_SESSION;
    const b = await synced([]);
    scriptFleet(b.f);
    await b.session.fleet.refresh();
    expect([b.session.fleet.conductor("nix-steward")?.session_id, b.session.fleet.conductor("mail-steward")]).toEqual([NIX_SESSION, null]);
    // Each write the panels ask of the flow, as they hand it over.
    const asked: WriteOp[] = [], flow = b.session.flow, write = flow.write.bind(flow);
    flow.write = (op, shown) => {
      asked.push(op);
      return write(op, shown);
    };
    b.f.on("POST", DIGEST, { fail: true });
    b.f.on("DELETE", holdOf(H), cancelled(H, "digest", NIX_CHAT));
    const panels = panelsOver(b);
    panels.setListed([]);
    await b.clock.advance(SETTLE_MS);
    expect(await panels.digest("nix-steward", 1)).toEqual({ type: "uncertain", line: "Offline" });
    expect(asked).toEqual([{ type: "digest", steward: "nix-steward", sessionId: NIX_SESSION }]);
    expect([flow.strip.get()?.undoable, [...flow.digests.get()]]).toEqual([false, ["nix-steward"]]);
    // hera holds it all the same, as a frame of the stream says: this device's hold on the chat of that session is the Digest's, with its Undo.
    await b.session.changed(change({ holds: [hold(H, "digest", NIX_CHAT, "held")] }));
    expect(flow.strip.get()).toMatchObject({ text: "Digest \u00B7 nix-steward \u00B7 Undo", undoable: true, target: NIX_CHAT, holdId: H });
    expect(await flow.undo()).toEqual({ type: "undone" });
    expect([deletes(b.f), [...flow.digests.get()]]).toEqual([[holdOf(H)], []]);
    // A steward the snapshot does not list: its Digest names no session, a lost one is over, and no hold a frame names is taken for it.
    b.f.on("POST", "/v1/stewards/mail-steward/digest", { fail: true });
    await b.clock.advance(SETTLE_MS);
    expect(await panels.digest("mail-steward", 1)).toEqual({ type: "refused", line: "Offline" });
    expect(asked.slice(1)).toEqual([{ type: "digest", steward: "mail-steward", sessionId: null }]);
    await b.session.changed(change({ holds: [hold(H2, "digest", "chat:6f7a8b9c-1794003700", "held")] }));
    expect([flow.strip.get()?.undoable, [...flow.digests.get()], deletes(b.f)]).toEqual([false, [], [holdOf(H)]]);
    panels.close();
  });

  // The detail's screen has gone: no timer is kept, nothing is drawn or set, and nothing is written.
  it("closedPanelsDoNothing", async () => {
    const b = await synced([served("c17-poll")]);
    b.f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT"));
    b.f.on("POST", "/v1/stewards/nix-steward/digest", accepted(H, "digest", "chat:5e6f7a8b-1794003600"));
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    const panels = panelsOver(b);
    const timers = b.clock.pending;
    panels.setListed([POLL]);
    await settle();
    panels.above("a1");
    expect([only(panels).waits, b.clock.pending > timers]).toEqual([true, true]);
    const before = panels.view.get(), sets = setsOf(panels);
    panels.close();
    expect(b.clock.pending).toBe(timers);
    await b.clock.advance(SETTLE_MS);
    panels.setListed([]);
    panels.refresh();
    panels.above("b2");
    panels.still.moved();
    await b.session.changed(change({ items: [POLL], unread: [POLL] }));
    await settle();
    expect([panels.view.get() === before, sets.count, b.clock.pending]).toEqual([true, 0, timers]);
    // The move told above has had its settle time, so the wait refuses nothing now: what refuses a Digest and the foot is that the screen has gone.
    await b.clock.advance(SETTLE_MS);
    expect(panels.still.waits()).toBe(false);
    expect([await panels.digest("nix-steward", 1), panels.mayOpen(1), await panels.questions.tapOption(POLL, "1"), await panels.questions.markRead(POLL), posts(b),
      b.faults]).toEqual([null, false, null, null, [], []]);
    panels.close();
  });
});

// John's J60 (2026-11-24; the parity pass's Task 24): a detail's panel
// carries the answering controls, More options and a steward's letter sheet,
// as a question pinned over a chat does, by the same list (chat/questions.ts).
// Drop, Not a question, a steward's More and every Chat stay on the item's
// own screen, which the panel's title opens.
describe("a detail's open items as panels: the answering controls (J60)", () => {
  const CONDITION = "only on the fixture lock";
  const keys = (buttons: readonly { key: string }[] | null): string[] | null => (buttons === null ? null : buttons.map((button) => button.key));

  // A question of more than four options shows four and More options: the
  // sheet lists them all, and a tap in it answers the version shown, by the
  // path `screen`. The press that opens it, and a tap in it, wait with the
  // detail's one clock.
  it("aDetailsPanelPastFourOptionsOffersMoreOptions", async () => {
    const first = served("c17-poll").options![0]!;
    const options: ItemOption[] = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ ...first, key: String(n), label: "Option " + String(n), recommended: false }));
    const seven = served("c17-poll", { options });
    const b = await synced([seven]);
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    const panels = panelsOver(b);
    panels.setListed([POLL]);
    await settle();
    const panel = only(panels), bar = panel.screen.bar, own = question(panels).screen.bar;
    if (bar.type !== "options" || own.type !== "options") throw new Error("no options bar");
    expect([keys(bar.buttons), keys(bar.moreSheet), bar.moreSheet === own.moreSheet]).toEqual([["1", "2", "3", "4"], ["1", "2", "3", "4", "5", "6", "7"], true]);
    // The panel has just been drawn: the press on More options opens nothing, and a tap on the sixth sends nothing.
    expect([panel.waits, panels.questions.moreOptions(POLL), await panels.questions.tapOption(POLL, "6"), posts(b)]).toEqual([true, null, null, []]);
    await b.clock.advance(SETTLE_MS);
    expect([panels.questions.moreOptions(POLL), panels.questions.moreOptions(NOBODYS)]).toEqual([bar.moreSheet, null]);
    // What stands over the panels moved while the sheet stands: a tap in it waits anew, and so does the press that opens it.
    panels.above("a1");
    expect([only(panels).waits, await panels.questions.tapOption(POLL, "6"), panels.questions.moreOptions(POLL), posts(b)]).toEqual([true, null, null, []]);
    await b.clock.advance(SETTLE_MS);
    // The sixth, which only the sheet lists: one answer, with its key, on the digest of the version shown; and no read of the item was spent on it.
    expect(await panels.questions.tapOption(POLL, "6")).toEqual({ type: "held", holdId: H });
    expect(bodiesTo(b.f, answerOf(POLL))).toMatchObject([{ path: "screen", choice: "6", display_digest: await digestOfItem(seven) }]);
    expect([posts(b), readsOf(b, POLL)]).toEqual([[answerOf(POLL)], 0]);
    panels.close();
  });

  // A steward's Reply is its letter sheet's (S6.4, C3.3): the panel's bar
  // keeps it, the press opens the sheet, and the sheet's Send is the list's
  // answer with the letter and the condition, on the version shown.
  it("aDetailsStewardQuestionOffersItsLetterSheet", async () => {
    const asked = served("steward-nix-ready");
    const b = await synced([asked]);
    b.f.on("POST", answerOf(QUESTION), accepted(H, "answer", QUESTION));
    const panels = panelsOver(b), list = panels.questions;
    panels.setListed([QUESTION]);
    await settle();
    const bar = only(panels).screen.bar;
    if (bar.type !== "options") throw new Error("the question's panel offers no options");
    expect(bar.reply).toEqual({ title: "Reply (letter, condition)", enabled: true, reason: null });
    // Inside the wait the press opens nothing, and nothing is sent for a letter.
    const version = list.version(QUESTION)!;
    expect([only(panels).waits, list.opens(QUESTION, "reply"), await list.answerLetter(QUESTION, version, "A", CONDITION)]).toEqual([true, null, null]);
    await b.clock.advance(SETTLE_MS);
    expect(list.opens(QUESTION, "reply")).toBe("letterSheet");

    // The sheet as the detail's screen makes it: on the version the list gives at each press, its answer the list's, its words in the session's store of them.
    const sheet = new ConditionSheet({ answer: (shown, key, condition) => list.answerLetter(QUESTION, shown, key, condition) }, () => list.version(QUESTION), b.session.letters);
    sheet.choose("A");
    sheet.type(CONDITION);
    expect(b.session.letters.of(QUESTION)).toMatchObject({ letter: "A", text: CONDITION });
    // What stands over the panels moved under the sheet: its Send waits, and the sheet stays as it was.
    panels.above("a1");
    await sheet.send();
    expect([sheet.state.get(), posts(b)]).toEqual([{ letter: "A", text: CONDITION, line: null, sending: false, closed: false }, []]);
    await b.clock.advance(SETTLE_MS);
    // Send: one answer, with both, by the path `screen`, on the digest of the version shown; the sheet has ended and keeps nothing.
    await sheet.send();
    expect([sheet.state.get().closed, b.session.letters.of(QUESTION), posts(b)]).toEqual([true, null, [answerOf(QUESTION)]]);
    expect(bodiesTo(b.f, answerOf(QUESTION))).toMatchObject([{ choice: "A", condition: CONDITION, path: "screen", display_digest: await digestOfItem(asked) }]);
    expect(b.session.flow.strip.get()).toMatchObject({ undoable: true });
    panels.refresh();
    expect([only(panels).screen.bar, only(panels).next]).toEqual([{ type: "settled", line: "Sending A" }, null]);
    panels.close();
  });

  // What J60 leaves on the item's own screen, one tap away: Drop, Not a
  // question, a steward's More, and on a detail every Chat, a held one and
  // No, then chat among them. The panel's bar holds no control for any of
  // them, and the list has no press that writes one. (That the panel's
  // screen hands the bar no Not a question is the drawing's own case:
  // test/ui/side.test.ts.)
  it("aDetailsPanelStillOffersNoDropAndNoNotAQuestion", async () => {
    const b = await synced([served("steward-nix-ready"), served("c17-poll-r6"), served("permission-r8")]);
    const PERMISSION_R8 = served("permission-r8").id;
    const panels = panelsOver(b), list = panels.questions;
    await drawn(b, panels, [QUESTION, POLL, PERMISSION_R8]);
    const [steward, card, dialog] = panels.view.get();
    const own = list.view.get()[0]?.screen.bar;
    if (steward === undefined || card === undefined || dialog === undefined || own === undefined) throw new Error("the view lists " + String(panels.view.get().length) + " panels");
    if (steward.screen.bar.type !== "options" || card.screen.bar.type !== "options" || dialog.screen.bar.type !== "options" || own.type !== "options") throw new Error("no options bar");
    // hera enables the steward question's Drop, its More and its Chat, and the item's own screen offers all three.
    expect([steward.screen.item.escapes.drop?.enabled, own.more?.enabled, own.chat?.enabled]).toEqual([true, true, true]);
    // The panel's bar is the options, their sheet, the letter Reply and no other escape: no More, no Chat, and nothing that drops.
    expect([steward.screen.bar.more, steward.screen.bar.chat, steward.screen.bar.reply?.title, Object.keys(steward.screen.bar).sort()]).toEqual([null, null, "Reply (letter, condition)",
      ["armed", "buttons", "chat", "more", "moreSheet", "reply", "style", "type"]]);
    // A held Chat, Chat about this, and No, then chat, which a chat's pinned panel keeps, are not on a detail.
    expect([card.screen.bar.chat, card.screen.bar.reply?.title, dialog.screen.bar.chat]).toEqual([null, "Reply", null]);
    // No press on a panel sends anything by itself.
    expect([list.opens(QUESTION, "reply"), list.opens(POLL, "reply"), list.moreOptions(QUESTION), posts(b)]).toEqual(["letterSheet", "replySheet", null, []]);
    // A panel that needs the pane draws the bar of its own screen, which is its reason alone: Not a question is a hand of that screen's.
    const needs = served("d3-permission");
    await b.session.changed(change({ items: [needs.id], snapshots: [needs] }));
    panels.setListed([needs.id]);
    await settle();
    expect([only(panels).screen.bar, only(panels).next]).toEqual([{ type: "needsPane", reason: "Needs the pane until the router can answer this dialog" }, null]);
    expect([list.opens(needs.id, "reply"), list.moreOptions(needs.id), await list.tapOption(needs.id, "1"), posts(b)]).toEqual([null, null, null, []]);
    panels.close();
  });
});

// The fix wave of W4. X1: a steward's Digest is sent once. hera places a hold
// at every POST and types `digest` for each, and a Digest marks no item and
// moves nothing on the detail, so three things hold its button, each of which
// leaves a hole alone: the hold's life, which the flow keeps (`digests`); a
// move of the detail's clock at the Digest's answer, whatever it was; and the
// click's count, as a row of the stream refuses the later clicks of a double
// click. X2: the detail's foot opens nothing inside the detail's wait.
describe("a detail's open items as panels: the fix wave of W4", () => {
  const NIX = "nix-steward", DIGEST = "/v1/stewards/nix-steward/digest", NIX_CHAT = "chat:5e6f7a8b-1794003600";
  const MAIL = "mail-steward", MAIL_DIGEST = "/v1/stewards/mail-steward/digest", MAIL_CHAT = "chat:6f7a8b9c-1794003700";
  const LINE = "Digest \u00B7 nix-steward \u00B7 Undo";

  // hera's 202 for a Digest: the hold `holdId` on `chat`, due `holdMs` from `b`'s now.
  const takes = (b: Bench, holdId: string, chat: string = NIX_CHAT, holdMs: number = 3000): Scripted =>
    accepted(holdId, "digest", chat, { due_at: formatWireTime(b.clock.now() + holdMs) });

  // The panels of a steward's detail that lists no question, its first drawing behind it and its controls free; and what
  // a press of its Digest came to, each begun through the detail's one record of its writes, as the screen begins it.
  async function detail(): Promise<{ b: Bench; panels: DetailPanels; writes: BottomWrites; results: unknown[]; press: (steward?: string, clicks?: number) => Promise<void> }> {
    const b = await synced([]);
    const panels = panelsOver(b), writes = new BottomWrites(), results: unknown[] = [];
    panels.setListed([]);
    panels.above("a1");
    await b.clock.advance(SETTLE_MS);
    const press = (steward: string = NIX, clicks: number = 1): Promise<void> => writes.run(async () => {
      results.push(await panels.digest(steward, clicks));
    });
    return { b, panels, writes, results, press };
  }

  // The reviewers' probe: two presses through a real BottomWrites, the first
  // one's 202 in and the clock past the settle time from it.
  it("twoDigestsInARowSendOne", async () => {
    const { b, panels, writes, results, press } = await detail();
    b.f.on("POST", DIGEST, takes(b, H));
    expect([panels.digestWaits(NIX), panels.digestSettles(NIX)]).toEqual([false, false]);
    await press();
    expect([results, writes.busy, panels.digestWaits(NIX), [...b.session.flow.digests.get()]]).toEqual([[{ type: "held", holdId: H }], false, true, [NIX]]);
    // A Digest is out for the steward: the button's wait is no settle time, in the detail's own wait from the answer or after it. Another steward's
    // Digest waits that moment only, and is drawn as ready.
    expect([panels.still.waits(), panels.digestSettles(NIX), panels.digestWaits("ares-steward"), panels.digestSettles("ares-steward")]).toEqual([true, false, true, true]);
    // The detail's own wait from the answer is over; the hold is not, and the button waits by it.
    await b.clock.advance(SETTLE_MS);
    expect([panels.still.waits(), panels.digestWaits(NIX), panels.digestSettles(NIX), panels.digestSettles("ares-steward")]).toEqual([false, true, false, false]);
    b.f.on("POST", DIGEST, takes(b, H2));
    await press();
    expect([results, posts(b)]).toEqual([[{ type: "held", holdId: H }, null], [DIGEST]]);
    expect(b.session.flow.strip.get()).toMatchObject({ text: LINE, undoable: true, holdId: H });
    panels.close();
  });

  it("oneUndoIsTheWholeOfADigest", async () => {
    const { b, panels, results, press } = await detail();
    b.f.on("POST", DIGEST, takes(b, H));
    b.f.on("DELETE", holdOf(H), cancelled(H, "digest", NIX_CHAT));
    b.f.on("DELETE", holdOf(H2), cancelled(H2, "digest", NIX_CHAT));
    await press();
    await b.clock.advance(SETTLE_MS);
    b.f.on("POST", DIGEST, takes(b, H2));
    await press();
    expect([results, posts(b)]).toEqual([[{ type: "held", holdId: H }, null], [DIGEST]]);
    expect(await b.session.flow.undo()).toEqual({ type: "undone" });
    expect([deletes(b.f), b.session.flow.strip.get(), panels.digestWaits(NIX)]).toEqual([[holdOf(H)], null, false]);
    expect([await b.session.flow.undo(), deletes(b.f)]).toEqual([{ type: "nothing" }, [holdOf(H)]]);
    panels.close();
  });

  // Three ends of a hold, each of which frees the steward: John's Undo; the
  // hold applied, as the stream tells it; and its `due_at` passed with no
  // frame, at the session's next tick.
  it("aDigestGoesAgainOnceItsHoldHasEnded", async () => {
    const { b, panels, results, press } = await detail();
    const A = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", B = "5d3e0b2f-9c4e-4a7b-8d2f-3e4a5b6c7d8e";
    b.f.on("DELETE", holdOf(H), cancelled(H, "digest", NIX_CHAT));
    // Undone.
    b.f.on("POST", DIGEST, takes(b, H));
    await press();
    expect(await b.session.flow.undo()).toEqual({ type: "undone" });
    await b.clock.advance(SETTLE_MS);
    expect(panels.digestWaits(NIX)).toBe(false);
    // Applied: the hold's frame comes through the session.
    b.f.on("POST", DIGEST, takes(b, H2));
    await press();
    await b.clock.advance(SETTLE_MS);
    expect([posts(b).length, panels.digestWaits(NIX)]).toEqual([2, true]);
    await b.session.changed(change({ holds: [hold(H2, "digest", NIX_CHAT, "applied")] }));
    expect(panels.digestWaits(NIX)).toBe(false);
    // Due, and the stream tells nothing: free at the tick at its `due_at`, and not a tick before.
    b.f.on("POST", DIGEST, takes(b, A));
    await press();
    await b.clock.advance(2999);
    b.session.tick(b.clock.now());
    expect([posts(b).length, panels.digestWaits(NIX)]).toEqual([3, true]);
    await b.clock.advance(1);
    b.session.tick(b.clock.now());
    expect(panels.digestWaits(NIX)).toBe(false);
    b.f.on("POST", DIGEST, takes(b, B));
    await press();
    expect([results, posts(b)]).toEqual([[H, H2, A, B].map((holdId) => ({ type: "held", holdId })), [DIGEST, DIGEST, DIGEST, DIGEST]]);
    panels.close();
  });

  it("aDigestForAnotherStewardIsNotHeld", async () => {
    const { b, panels, results, press } = await detail();
    b.f.on("POST", DIGEST, takes(b, H));
    b.f.on("POST", MAIL_DIGEST, takes(b, H2, MAIL_CHAT));
    await press();
    await b.clock.advance(SETTLE_MS);
    expect([panels.digestWaits(NIX), panels.digestWaits(MAIL)]).toEqual([true, false]);
    await press(MAIL);
    expect([results, posts(b)]).toEqual([[{ type: "held", holdId: H }, { type: "held", holdId: H2 }], [DIGEST, MAIL_DIGEST]]);
    panels.close();
  });

  // A Digest's answer moves the detail's clock, whatever the answer was: a
  // refusal leaves no hold to wait by, and the second tap of a hurried double
  // tap comes right behind it.
  it("aDigestsAnswerHoldsTheDetailForTheSettleTime", async () => {
    for (const [status, code, reason] of [[429, "rate_limited", "Too many requests: wait 2 s."], [503, "restarting", "hera is restarting."]] as const) {
      const { b, panels, results, press } = await detail();
      b.f.on("POST", DIGEST, { status, json: { error: { code, reason, args: {}, retry_after_s: null } } });
      const sets = setsOf(panels);
      await press();
      expect([results, panels.still.waits(), panels.digestWaits(NIX), [...b.session.flow.digests.get()]], code).toEqual([[{ type: "refused", line: reason }], true, true, []]);
      b.f.on("POST", DIGEST, takes(b, H));
      await press();
      await b.clock.advance(SETTLE_MS - 1);
      await press();
      expect([results.slice(1), posts(b)], code).toEqual([[null, null], [DIGEST]]);
      // The wait is waited out by the detail's one timer, which sets the view anew so that the screen draws the button free.
      await b.clock.advance(1);
      expect([panels.still.waits(), panels.digestWaits(NIX), sets.count], code).toEqual([false, false, 1]);
      await press();
      expect([results.slice(3), posts(b)], code).toEqual([[{ type: "held", holdId: H }], [DIGEST, DIGEST]]);
      panels.close();
    }
  });

  // The count of a click (`event.detail`): the later clicks of a double
  // click start nothing, as on a row of the stream; a key's press of the
  // button has the count 0.
  it("theLaterClickOfADoubleClickSendsNoDigest", async () => {
    const { b, panels, results, press } = await detail();
    b.f.on("POST", DIGEST, takes(b, H, NIX_CHAT, 0));
    for (const clicks of [2, 3, Number.NaN]) await press(NIX, clicks);
    expect([results, posts(b), panels.still.waits()]).toEqual([[null, null, null], [], false]);
    // A hold of 0 has no life to wait by: the first click's own answer holds the detail, and the count the click after it.
    await press(NIX, 1);
    expect([results.slice(3), posts(b), panels.digestWaits(NIX), [...b.session.flow.digests.get()]]).toEqual([[{ type: "held", holdId: H }], [DIGEST], true, []]);
    await b.clock.advance(SETTLE_MS);
    await press(NIX, 2);
    expect([results.slice(4), posts(b)]).toEqual([[null], [DIGEST]]);
    b.f.on("POST", DIGEST, takes(b, H2, NIX_CHAT, 0));
    await press(NIX, 0);
    expect([results.slice(5), posts(b)]).toEqual([[{ type: "held", holdId: H2 }], [DIGEST, DIGEST]]);
    panels.close();
  });

  // X2. The foot of a detail stands where the Fleet's lowest rows stood a
  // frame before: its Chat and its Pane open nothing inside the detail's
  // wait, its first drawing among it, nor for the later clicks of a double
  // click, nor once the screen has gone.
  it("theFootOpensNothingInsideTheWait", async () => {
    const b = await synced([]);
    const panels = panelsOver(b);
    panels.setListed([]);
    expect(panels.mayOpen(1)).toBe(true);
    panels.above("a1");
    expect([panels.still.waits(), panels.mayOpen(1), panels.mayOpen(0)]).toEqual([true, false, false]);
    await b.clock.advance(SETTLE_MS - 1);
    expect(panels.mayOpen(1)).toBe(false);
    await b.clock.advance(1);
    expect([panels.mayOpen(1), panels.mayOpen(0)]).toEqual([true, true]);
    for (const clicks of [2, 3, Number.NaN]) expect(panels.mayOpen(clicks), String(clicks)).toBe(false);
    // What stands over the panels moved again: the foot waits with every other control.
    panels.above("b2");
    expect([panels.mayOpen(1), panels.mayOpen(2)]).toEqual([false, false]);
    await b.clock.advance(SETTLE_MS);
    expect(panels.mayOpen(1)).toBe(true);
    panels.close();
    expect([panels.mayOpen(1), panels.mayOpen(0)]).toEqual([false, false]);
  });
});

// X5 of the fix wave: W4's reads of an item. hera gives a device 30 reads of
// an item a minute for everything (limits.py READS_PER_MINUTE), and a
// snapshot is the item whole but for its `context`, which a detail's panel
// does not draw and no answer's digest covers. So a detail's panel asks for
// its item whole only where its snapshot cannot be drawn and answered as it
// stands: a Positron item's, one marked as superseded, and one whose copy
// hera's 409 marked stale; and then through the session's one reader.
describe("a detail's open items as panels: the reads of an item (the fix wave of W4, X5)", () => {
  // Five personal items of the sample stream, a risky one and a steward's among them.
  const FIVE = [POLL, "qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b", "stq:ingest-steward:ingest-2", "qna:c1c2c3c4c5c6"];
  // Every whole read of an item hera was sent, by its path, sorted: the reads of one drawing are signed side by side and arrive in no promised order.
  const wholeReads = (b: Bench): string[] => b.f.requests.filter((request) => request.method === "GET" && request.path.startsWith("/v1/items/")).map((request) => request.path).sort();
  // hera's refusal of an answer to an item that changed.
  const CHANGED: Scripted = { status: 409, json: { error: { code: "item_changed", reason: "Item changed: look again.", args: {}, retry_after_s: null } } };

  it("aDetailsPersonalPanelsAskHeraForNothing", async () => {
    // The sample as hera serves it: its permission dialog is marked `needs_pane`, which the Inbox lists no more (J123) and a detail's panel still draws, under that bar.
    const b = await synced(SERVED);
    for (const id of FIVE) b.f.on("GET", wholeOf(id), { fail: true });
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    const panels = panelsOver(b);
    panels.setListed(FIVE);
    await settle();
    expect(wholeReads(b)).toEqual([]);
    // Each panel has its version, the snapshot's own: its words, its digest, and no context, which a panel does not draw.
    expect(panels.view.get().map((panel) => [panel.id, panel.shown?.item.display_digest, panel.shown?.item.withheld, panel.screen.content.context]))
      .toEqual(FIVE.map((id) => [id, b.session.stored(id)!.display_digest, false, null]));
    // Each bar is the snapshot's own, the permission dialog's among them, which is answered in the pane (S6.7): none waits for a read. The last is
    // an item on a host the sample's health marks unreachable: its panel offers no answer, under hera's line for it (answerBar's `unreachable`).
    expect(panels.view.get().map((panel) => panel.screen.bar.type)).toEqual(["options", "options", "needsPane", "options", "unreachable"]);
    const away = panels.view.get().at(-1)!;
    expect([b.session.hostDown(away.screen.item.asker.host), away.screen.bar.type === "unreachable" && away.screen.bar.line])
      .toEqual([true, away.screen.item.asker.host + " unreachable: answer when it is back."]);
    // Drawn again, at a purge and a return, and when hera is heard anew: still nothing is asked.
    panels.refresh();
    b.session.setVisible(false);
    panels.questions.forgetPositronText();
    panels.refresh();
    b.session.setVisible(true);
    panels.refresh();
    await settle();
    expect(wholeReads(b)).toEqual([]);
    // A tap answers the snapshot's version, by its digest, once the detail has stood.
    await b.clock.advance(SETTLE_MS);
    expect(await panels.questions.tapOption(POLL, "1")).toEqual({ type: "held", holdId: H });
    expect(bodiesTo(b.f, answerOf(POLL))).toMatchObject([{ path: "screen", choice: "1", display_digest: POLL_DIGEST }]);
    expect(await digestOfItem(b.session.stored(POLL)!)).toBe(POLL_DIGEST);
    await settle();
    expect([wholeReads(b), posts(b)]).toEqual([[], [answerOf(POLL)]]);
    panels.close();
  });

  // m8, m28: a pass over details. Five details of one session's five open
  // items, each opened and closed in turn, the first opened again, and one
  // of them through a hide and a return: none of the device's reads of an
  // item is spent.
  it("fiveDetailsOpenedInAMinuteSpendNoReadOfAPersonalItem", async () => {
    const b = await synced(STREAM);
    for (const id of FIVE) b.f.on("GET", wholeOf(id), { fail: true });
    for (let pass = 0; pass < 6; pass += 1) {
      const panels = panelsOver(b);
      panels.setListed(FIVE);
      await settle();
      expect(panels.view.get().map((panel) => [panel.id, panel.shown === null]), String(pass)).toEqual(FIVE.map((id) => [id, false]));
      if (pass === 3) {
        b.session.setVisible(false);
        panels.questions.forgetPositronText();
        panels.refresh();
        b.session.setVisible(true);
        panels.refresh();
        await settle();
      }
      await b.clock.advance(5_000);
      panels.close();
    }
    expect(wholeReads(b)).toEqual([]);
  });

  // A snapshot marked as superseded cannot be drawn and answered as it
  // stands (hera holds a later version than any the page could read): its
  // panel is read whole, once, through the session's reader, so that the
  // session's copy then serves whoever asks next, and offers its options
  // once the copy above the mark has come.
  it("aSupersededPanelIsReadWholeThroughTheSessionsReader", async () => {
    const b = await synced([served("c17-poll")]);
    await b.session.changed(change({ items: [POLL], unread: [POLL] }));
    b.f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S LATER CONTEXT", { rev: 2 }));
    const panels = panelsOver(b);
    panels.setListed([POLL]);
    expect([only(panels).screen.bar, only(panels).shown!.item.superseded]).toEqual([{ type: "needsPane", reason: "Answer at the terminal." }, true]);
    await settle();
    expect([readsOf(b, POLL), only(panels).screen.bar.type, only(panels).shown!.item.rev, only(panels).shown!.item.superseded]).toEqual([1, "options", 2, false]);
    // The read was the session's own: its copy serves the next asker, the item's screen among them, with no second read.
    expect([(await b.session.whole(POLL)).item?.rev, readsOf(b, POLL)]).toEqual([2, 1]);
    // And a second detail of the same item asks hera for nothing.
    const again = panelsOver(b);
    again.setListed([POLL]);
    await settle();
    expect([only(again).shown!.item.rev, readsOf(b, POLL)]).toEqual([2, 1]);
    panels.close();
    again.close();
  });

  // hera refused an answer because the item changed (409 `item_changed`):
  // the copy the panel shows is not what hera holds, whatever its `rev`, so
  // the panel is read whole, once, and its bar then says that it changed
  // over the words John read.
  it("aPanelHerasRefusalMarkedStaleIsReadWhole", async () => {
    const b = await synced([served("c17-poll")]);
    b.f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S LATER CONTEXT", { rev: 2, ask: "Write both migrations now?", display_digest: "1".repeat(64) }));
    b.f.on("POST", answerOf(POLL), CHANGED);
    const panels = panelsOver(b);
    await drawn(b, panels, [POLL]);
    expect(readsOf(b, POLL)).toBe(0);
    expect(await panels.questions.tapOption(POLL, "1")).toEqual({ type: "refused", line: "Item changed: look again." });
    await settle();
    // No refresh was asked of the panels: the session told their list that the item changed.
    expect([readsOf(b, POLL), only(panels).screen.bar.type, only(panels).shown!.item.ask]).toEqual([1, "changed", POLL_ASK]);
    // Read while hera was heard, the copy is stale no longer: drawing again asks nothing more.
    panels.refresh();
    await settle();
    expect(readsOf(b, POLL)).toBe(1);
    panels.close();
  });

  // m28, and the main line's own rule (C1.6: no Positron copy is kept): a
  // Positron panel's text comes only with a whole read, so each is read at
  // its mount, not while the page may hold no text, and again after a purge.
  it("aPositronPanelIsReadAtItsMountAndAgainAfterAPurge", async () => {
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
    const sample = JSON.parse(fixture("c17-positron")) as { asker: Record<string, unknown> };
    const ids = [1, 2, 3, 4, 5].map((n) => "qna:7d0e4b1c9a" + String(n) + "0");
    const b = await synced(ids.map((id) => served("c17-positron", { id })));
    for (const id of ids)
      b.f.on("GET", wholeOf(id), whole("c17-positron", "SHARD CONTEXT WORDS", { id, withheld: false, ask: text.ask, options: text.options, asker: { ...sample.asker, title: text.title } }));
    const panels = panelsOver(b);
    panels.setListed(ids);
    await settle();
    expect([wholeReads(b), panels.view.get().map((panel) => panel.screen.bar.type)]).toEqual([ids.map(wholeOf), ids.map(() => "options")]);
    // Hidden: the text goes, and nothing is asked.
    b.session.setVisible(false);
    panels.questions.forgetPositronText();
    panels.refresh();
    await settle();
    expect([wholeReads(b).length, panels.view.get().map((panel) => panel.shown)]).toEqual([5, ids.map(() => null)]);
    // The return: five more, one for each panel.
    b.session.setVisible(true);
    panels.refresh();
    await settle();
    expect([wholeReads(b), panels.view.get().map((panel) => panel.screen.content.question)]).toEqual([[...ids, ...ids].map(wholeOf).sort(), ids.map(() => text.ask)]);
    panels.close();
  });

  // W7's Task 14 (Q9: what a detail's Positron panels cost of the device's
  // 30 reads of an item a minute). The text a whole read brought is held by
  // the session, in memory only and until the next purge (C1.6;
  // positron/textCache.ts), and a panel draws nothing that text lacks: so a
  // detail opened while the session holds its item's text is served from
  // there, and hera is asked once for each Positron item of a pass over
  // details, however often a detail is opened again.
  it("detailsOpenedInTurnSpendOneReadForEachPositronItem", async () => {
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
    const sample = JSON.parse(fixture("c17-positron")) as { asker: Record<string, unknown> };
    const ids = [1, 2, 3].map((n) => "qna:7d0e4b1c9a" + String(n) + "0");
    const b = await synced(ids.map((id) => served("c17-positron", { id })));
    for (const id of ids)
      b.f.on("GET", wholeOf(id), whole("c17-positron", "SHARD CONTEXT WORDS", { id, withheld: false, ask: text.ask, options: text.options, asker: { ...sample.asker, title: text.title } }));
    // Three details, each of one Positron item, opened and closed in turn, and the first opened again.
    for (const id of [...ids, ids[0]!]) {
      const panels = panelsOver(b);
      panels.setListed([id]);
      await settle();
      expect([only(panels).id, only(panels).screen.content.question, only(panels).screen.bar.type, only(panels).shown?.item.withheld]).toEqual([id, text.ask, "options", false]);
      await b.clock.advance(5_000);
      panels.close();
    }
    expect(wholeReads(b), "three whole reads, and no fourth for the detail opened again").toEqual(ids.map(wholeOf));
    // The panel served from memory answers the version it shows: the digest sent is of the words John read, the item's text among them.
    b.f.on("POST", answerOf(ids[0]!), accepted(H, "answer", ids[0]!));
    const again = panelsOver(b);
    await drawn(b, again, [ids[0]!]);
    const read = only(again).shown!.item;
    expect([read.ask, read.withheld]).toEqual([text.ask, false]);
    expect(await again.questions.tapOption(ids[0]!, "1")).toEqual({ type: "held", holdId: H });
    expect(bodiesTo(b.f, answerOf(ids[0]!))).toMatchObject([{ path: "screen", choice: "1", display_digest: await digestOfItem(read) }]);
    again.close();
    await settle();
    // Nothing of it was stored: the text is memory's alone.
    for (const name of STORES) expect(JSON.stringify(await recordsOf(b.db, name)), name).not.toContain("gpu-7");

    // What memory holds serves only while it is the item as hera holds it: a later version the stream brings is read whole.
    const later = served("c17-positron", { id: ids[1]!, rev: b.session.stored(ids[1]!)!.rev + 1, seq: 4001 });
    await b.session.changed(change({ items: [later.id], snapshots: [later] }));
    const newer = panelsOver(b);
    newer.setListed([ids[1]!]);
    await settle();
    expect(readsOf(b, ids[1]!), "the text held is of the version before").toBe(2);
    newer.close();
    // And so is an item whose latest word could not be read: the session let its text go at the mark.
    await b.session.changed(change({ items: [ids[2]!], unread: [ids[2]!] }));
    const marked = panelsOver(b);
    marked.setListed([ids[2]!]);
    await settle();
    expect(readsOf(b, ids[2]!)).toBe(2);
    marked.close();
  });

  // The purge empties the session's text (C1.6), and with it what a panel
  // was served from: a detail opened after it is read whole again, once the
  // page may show Positron text, and nothing is served meanwhile.
  it("aPurgeEmptiesWhatAPanelWasServedFrom", async () => {
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
    const sample = JSON.parse(fixture("c17-positron")) as { asker: Record<string, unknown> };
    const b = await synced([served("c17-positron")]);
    b.f.on("GET", wholeOf(POSITRON), whole("c17-positron", "SHARD CONTEXT WORDS", { withheld: false, ask: text.ask, options: text.options,
      asker: { ...sample.asker, title: text.title } }));
    const first = panelsOver(b);
    first.setListed([POSITRON]);
    await settle();
    first.close();
    const second = panelsOver(b);
    second.setListed([POSITRON]);
    await settle();
    expect([readsOf(b, POSITRON), only(second).screen.content.question], "the second detail is served from memory").toEqual([1, text.ask]);
    second.close();

    // The page is hidden: the session purges. A detail drawn meanwhile has no text, and asks for none.
    b.session.setVisible(false);
    const hidden = panelsOver(b);
    hidden.setListed([POSITRON]);
    await settle();
    expect([readsOf(b, POSITRON), only(hidden).shown, only(hidden).screen.bar.type, only(hidden).screen.content.question]).toEqual([1, null, "loading", null]);
    expect(JSON.stringify(hidden.view.get())).not.toContain("gpu-7");
    hidden.close();

    // The return: memory holds nothing of the item, so hera is asked again, once, and that read serves the detail after it.
    b.session.setVisible(true);
    const back = panelsOver(b);
    back.setListed([POSITRON]);
    await settle();
    expect([readsOf(b, POSITRON), only(back).screen.content.question]).toEqual([2, text.ask]);
    back.close();
    const after = panelsOver(b);
    after.setListed([POSITRON]);
    await settle();
    expect([readsOf(b, POSITRON), only(after).screen.content.question]).toEqual([2, text.ask]);
    after.close();

    // A purge by itself, the page in front (the ten idle minutes): the same.
    b.session.purge();
    const purged = panelsOver(b);
    purged.setListed([POSITRON]);
    await settle();
    expect(readsOf(b, POSITRON)).toBe(3);
    purged.close();
  });
});
