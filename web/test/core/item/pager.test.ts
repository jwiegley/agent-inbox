// The item screen's pager (S5.7, S6.5, S6.6, S6.10): the stream the pass
// walks, without what is sending, queued or just answered on its screen; the
// item that comes next, the one drawn ahead of time and the one before; the
// moves the stream calls for, back to an undone item and on from a pass that
// had ended when an item comes back or arrives; the moves asked for, at once
// or after one update; the line the pass ends on and when it shows; and the
// item kept open under a screen over the pager. Three groups of tests.
//
// The first is ItemPagerContractTests.swift translated, each test under its
// Swift name, but for the seven on what the pager keeps of the items it draws,
// which are ItemCopies' (copies.test.ts); of those, the two lines of one on
// the answer bar are here, under its name. The second is the one test of
// PassContractTests.swift that walks a pass through the stream model. The
// last is this client's own.
//
// The Swift's fixture stream is the sample stream-basic, each of its events
// read by decodeEvent as a sync serves it; a moment is a number of
// milliseconds where the Swift has a Date, and a zone its IANA name; the
// walk's items are a Map by id, the ids it passes over a Set and the
// gateway's count for each host a record; a Swift test changes an item in
// place where here the item is copied with the change. The Swift's pager is a
// value, compared whole and copied by assignment; here it is an object, and a
// test compares what it shows of itself (`stateOf`).
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { describe, expect, it } from "vitest";
import type { AnswerBar } from "../../../src/core/item/answerBar";
import { ItemCopies } from "../../../src/core/item/copies";
import { itemScreen } from "../../../src/core/item/itemScreen";
import { ItemPager, KeptOpen } from "../../../src/core/item/pager";
import type { PagerMove, Walk } from "../../../src/core/item/pager";
import { NO_MARKS } from "../../../src/core/stream/local";
import { StreamModel } from "../../../src/core/stream/model";
import { Pass, advanceNext, endLine, position, unreachableHosts } from "../../../src/core/stream/pass";
import { decodeEvent } from "../../../src/core/wire/events";
import { decodeHealth } from "../../../src/core/wire/health";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import type { JsonValue } from "../../../src/core/wire/json";
import { decodeCounts } from "../../../src/core/wire/sync";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";
import { itemEvent } from "../../support/pages";
import { listable } from "../../support/session";

// T0 is 2026-11-07T22:20:05Z, the clock the samples are read at; 14:20:05 in Los Angeles.
const LA = "America/Los_Angeles";

// The sample stream-basic: the log's events, each naming the sample of its
// item, and the counts and the health every sync serves beside them.
const BASIC = parseJson(fixture("stream-basic")) as { events: { seq: number; item: string }[]; counts: JsonValue; health: JsonValue };

// The sample's items as a sync serves them, in the order of its events, its
// answered poll out of the stream among them: each event's sample with the
// event's seq as its own and no context, read by decodeEvent
// (Fixtures.streamBasicItems). Each is taken as a row of the Inbox
// (support/session.ts's `listable`): three of the eleven are none as the
// sample serves them, since J123 and J125 (John's words of 2026-12-03), and
// the pass walks what the Inbox lists.
const ITEMS: readonly Item[] = BASIC.events.map((entry) => {
  const event = decodeEvent(parseJson(JSON.stringify(itemEvent(entry.seq, entry.item, { context: null }))));
  if (event.payload.type !== "item") throw new Error("the sample " + entry.item + " did not read as an item");
  return listable(event.payload.item);
});

// The sample's stream in its true order: the blocking run, clio's poll at its
// end, then the rest, clio's notice at its end
// (theOrderTheseTestsWalkIsTheStreamModelsTrueOrder).
const poll = "qna:2b3b5c56de32", positron = "qna:7d0e4b1c9a2f", yesno = "qna:4a5b6c7d8e9f", permission = "qna:9f3c0d1e2a4b";
const ingest = "stq:ingest-steward:ingest-2", nix = "stq:nix-steward:nix-4", clioPoll = "qna:c1c2c3c4c5c6";
const notice = "page:0123456789abcdef0123456789abcdef", chat = "chat:48d63b54-1793914207";
const pageChat = "page:fedcba9876543210fedcba9876543210", clioNotice = "page:00112233445566778899aabbccddeeff";
// The order these tests walk: the Swift's, its stream's true order, a blocking
// run and the rest, each oldest first. The pager walks the order it is
// handed, whatever that is, so its tests keep this one; the web's stream has
// handed it another since J82, which the first test below holds.
const ORDER: readonly string[] = [poll, positron, yesno, permission, ingest, nix, clioPoll, notice, chat, pageChat, clioNotice];
// The items John can act on, in order: all but clio's two.
const REACHABLE: readonly string[] = ORDER.filter((id) => id !== clioPoll && id !== clioNotice);
// The gateway's count of the sample's items on unreachable hosts.
const UNREACHABLE: Readonly<Record<string, number>> = { clio: 2 };

// The sample's item `id`, with the keys of `overrides` in place of its own.
function item(id: string, overrides: Partial<Item> = {}): Item {
  const found = ITEMS.find((one) => one.id === id);
  if (found === undefined) throw new Error("the sample stream-basic has no item " + id);
  return { ...structuredClone(found), ...overrides };
}

// `of` with its chat's turn as `turn`.
function withTurn(of: Item, turn: string): Item {
  if (of.chat === null) throw new Error(of.id + " is no chat");
  return { ...of, chat: { ...of.chat, turn } };
}

interface Given { order?: readonly string[]; items?: readonly Item[]; sending?: string[]; queued?: string[]; unreachable?: Readonly<Record<string, number>> }

// The walk of `pager` over the sample, or over the order, the items and the counts given.
function walk(pager: ItemPager, given: Given = {}): Walk {
  return pager.walk(given.order ?? ORDER, given.items ?? ITEMS, new Set(given.sending ?? []), new Set(given.queued ?? []),
    given.unreachable ?? UNREACHABLE);
}

// The line `pager` ends its pass on over `w`, the stored items read from the
// sample; `syncedMs` is the time of the sync that ended on what the stream
// shows, null while none has.
function lineOf(pager: ItemPager, w: Walk, syncedMs: number | null): string | null {
  return pager.endLine(w, (id) => ITEMS.find((one) => one.id === id) ?? null, syncedMs, LA);
}

// A pager whose pass has ended with every item John can act on skipped, one after the other with the down chevron.
function skippedThrough(): ItemPager {
  const pager = new ItemPager(poll);
  for (const id of REACHABLE) {
    pager.show(id);
    pager.skip();
  }
  pager.show(null);
  return pager;
}

// A pass that skipped these ids.
function skipping(ids: readonly string[]): Pass {
  const pass = new Pass();
  for (const id of ids) pass.skip(id);
  return pass;
}

// What a pager shows of itself.
function stateOf(pager: ItemPager): { current: string | null; pass: Pass; forward: boolean; waiting: { to: string | null; byJohn: boolean } | null } {
  return { current: pager.current, pass: pager.pass, forward: pager.forward, waiting: pager.waiting };
}

const back = (id: string): PagerMove => ({ type: "back", id });
const on = (id: string): PagerMove => ({ type: "on", id });

describe("ItemPagerContractTests.swift", () => {
  // The walk

  // The Swift's theOrderTheseTestsWalkIsTheStreamModelsTrueOrder, under J82's
  // rule. The stream's true order is now by section, each newest first, and
  // no longer the order these tests walk, which is the Swift's, of the same
  // items. The pager takes the stream's order as it is handed it and walks
  // it so, where no list has said its own: from the item shown on, the
  // question asked last and then the one before it.
  it("thePagerWalksTheStreamModelsTrueOrderAsItIsHanded", () => {
    const model = new StreamModel(() => T0);
    model.update([...ITEMS], decodeCounts(BASIC.counts), decodeHealth(BASIC.health), NO_MARKS);
    const trueOrder = [nix, ingest, permission, yesno, positron, poll, clioPoll, pageChat, chat, notice, clioNotice];
    expect(model.orderedIds).toEqual(trueOrder);
    expect([...trueOrder].sort()).toEqual([...ORDER].sort());
    const pager = new ItemPager(nix);
    const handed = walk(pager, { order: model.orderedIds });
    expect([handed.order, handed.places, pager.next(handed), pager.ahead(handed)]).toEqual([trueOrder, trueOrder, ingest, ingest]);
    expect(decodeCounts(BASIC.counts).unreachable).toEqual(UNREACHABLE);
  });

  // The Swift's last line, that the pager and the copies are Equatable and
  // Sendable, holds there by compiling and has no counterpart.
  it("aPagerOpensOnTheItemJohnOpenedOnANewPass", () => {
    const pager = new ItemPager(yesno);
    expect(pager.current).toBe(yesno);
    expect(pager.pass).toEqual(new Pass());
    expect(stateOf(pager)).toEqual(stateOf(new ItemPager(yesno)));
    expect(stateOf(pager)).not.toEqual(stateOf(new ItemPager(poll)));
  });

  it("theWalkIsTheOrderWithoutWhatIsSendingOrQueuedAndWhatJohnJustAnsweredHere", () => {
    const pager = new ItemPager(poll);
    const marked = walk(pager, { sending: [positron], queued: [permission] });
    expect(marked.order).toEqual(ORDER.filter((id) => id !== positron && id !== permission));
    expect(marked.excluded).toEqual(new Set([positron, permission]));
    expect(marked.items.size).toBe(ITEMS.length);
    expect(marked.items.get(poll)?.id).toBe(poll);
    expect(marked.unreachable).toEqual(UNREACHABLE);

    // An item John answers or marks read here stays out from the tap, before
    // the flow marks it sending, until the flow has made the write.
    pager.leave(yesno);
    const leaving = walk(pager, { sending: [positron] });
    expect(leaving.order).toEqual(ORDER.filter((id) => id !== positron && id !== yesno));
    expect(leaving.excluded).toEqual(new Set([positron, yesno]));
    pager.settled(yesno);
    expect(walk(pager).order).toEqual(ORDER);
    expect(walk(pager).excluded.size).toBe(0);
  });

  // The Swift's nextStartsFromTheTopAndTheItemAheadSkipsTheOneShownOnACopyOfThePass,
  // under J104's rule (the owner's word of 2026-12-02): the pass goes on to
  // the item that follows the one shown in the list as it is shown, and
  // after the last to the first that is left, where the Swift's started from
  // the top each time.
  it("nextIsTheItemAfterTheOneShownRoundToTheTopAndTheItemAheadIsThatItemOnACopyOfThePass", () => {
    const top = new ItemPager(poll);
    const w = walk(top);
    // The item the pass comes to is the one after the item shown, and the
    // one drawn ahead is that item: found with the item shown skipped on a
    // copy, and the pass keeps no skip of it.
    expect(top.next(w)).toBe(positron);
    expect(top.ahead(w)).toBe(positron);
    expect(top.slots(w)).toEqual([poll, positron]);
    expect(top.pass).toEqual(new Pass());

    // An item opened further down has the one under it ahead, not the top.
    const lower = new ItemPager(permission);
    expect(lower.next(walk(lower))).toBe(ingest);
    expect(lower.ahead(walk(lower))).toBe(ingest);
    expect(lower.slots(walk(lower))).toEqual([permission, ingest]);

    // From the last item John can act on the pass goes round to the top; and the item shown is the last it comes to.
    const last = new ItemPager(pageChat);
    expect(last.next(walk(last))).toBe(poll);
    const alone = new ItemPager(poll);
    expect([alone.next(walk(alone, { order: [poll] })), alone.ahead(walk(alone, { order: [poll] }))]).toEqual([poll, null]);

    // An item John has just answered here is out of the walk, and the pass goes on from where it stood.
    const answered = new ItemPager(yesno);
    answered.leave(yesno);
    expect([walk(answered).order.includes(yesno), answered.next(walk(answered))]).toEqual([false, permission]);
    // After the pass has ended there is no item to go on from: from the top.
    answered.show(null);
    expect(answered.next(walk(answered))).toBe(poll);
  });

  // J104: the walk is in the order the list shows, where its screen has said one.
  it("theWalkIsInTheListsOwnOrderAndWhatTheListHasNotDrawnComesAfterIt", () => {
    const pager = new ItemPager(permission);
    // The list as it was last drawn: three of the stream's items in an order of its own, and one the stream has no more.
    const listed = [permission, "qna:gone", poll, yesno];
    const w = pager.walk(ORDER, ITEMS, new Set(), new Set(), UNREACHABLE, listed);
    const rest = ORDER.filter((id) => !listed.includes(id));
    expect(w.places).toEqual([...listed, ...rest]);
    expect(w.order).toEqual([permission, poll, yesno, ...rest]);
    expect([pager.next(w), pager.ahead(w), pager.previous(w)]).toEqual([poll, poll, null]);
    // An item that has just left the stream keeps its place for the going on: what stood under it comes next.
    const left = new ItemPager("qna:gone");
    expect(left.next(left.walk(ORDER, ITEMS, new Set(), new Set(), UNREACHABLE, listed))).toBe(poll);
    // One the walk has no place for goes on from the top.
    const stranger = new ItemPager("qna:stranger");
    expect(stranger.next(stranger.walk(ORDER, ITEMS, new Set(), new Set(), UNREACHABLE, listed))).toBe(permission);
    // The item shown keeps the place a walk last had it at, though no order has it any more, as the stream's has an item no
    // longer once a write to it is on its way: the pass goes on to what stood under it, and from the last place round to the top.
    const sent = new ItemPager(yesno);
    walk(sent);
    const without = (id: string): Walk => sent.walk(ORDER.filter((one) => one !== id), ITEMS, new Set(), new Set(), UNREACHABLE);
    expect([without(yesno).places, sent.next(without(yesno))]).toEqual([ORDER, permission]);
    sent.show(pageChat);
    walk(sent);
    expect(sent.next(sent.walk(ORDER.filter((id) => id !== pageChat && id !== clioNotice), ITEMS, new Set(), new Set(), UNREACHABLE))).toBe(poll);
  });

  it("theLastItemLeftIsDrawnAloneAndAPassThatEndedDrawsNone", () => {
    const pager = new ItemPager(poll);
    for (const id of REACHABLE.slice(0, -1)) {
      pager.show(id);
      pager.skip();
    }
    pager.show(pageChat);
    expect(pager.ahead(walk(pager))).toBeNull();
    expect(pager.slots(walk(pager))).toEqual([pageChat]);
    pager.skip();
    expect(pager.next(walk(pager))).toBeNull();
    pager.show(null);
    expect(pager.ahead(walk(pager))).toBeNull();
    expect(pager.slots(walk(pager))).toEqual([]);
  });

  it("skippingThroughThePassVisitsEveryItemJohnCanActOnThenEndsOnTheLineThatAccountsForTheRest", () => {
    const pager = new ItemPager(poll);
    const visited: string[] = [];
    // At most one visit more than there are ids, so that a pass that never ends fails this test and does not hang it.
    for (let id = pager.current; id !== null && visited.length <= ORDER.length; id = pager.current) {
      visited.push(id);
      pager.skip();
      pager.show(pager.next(walk(pager)));
    }
    expect(visited).toEqual(REACHABLE);
    expect(pager.pass.skipped).toEqual(new Set(REACHABLE));
    const w = walk(pager);
    expect(pager.hasEnded(w)).toBe(true);
    expect(pager.due(w)).toBeNull();
    expect(lineOf(pager, w, T0)).toBe("End of stream \u00B7 2 on clio \u00B7 9 skipped");
  });

  it("theUnreachableHostsAreTheOnesTheGatewayCountsItemsOn", () => {
    const pager = skippedThrough();
    expect(pager.next(walk(pager))).toBeNull();
    // A host counted at 0, or not counted, is not passed over.
    const counted: Record<string, number>[] = [{ clio: 0 }, {}];
    for (const counts of counted) expect(pager.next(walk(pager, { unreachable: counts })), JSON.stringify(counts)).toBe(clioPoll);
  });

  it("anItemJohnAnsweredHereComesBackIntoTheWalkWhenHeraRefusesIt", () => {
    const pager = new ItemPager(poll);
    pager.leave(poll);
    expect(pager.next(walk(pager))).toBe(positron);
    pager.show(positron);
    // The flow has made the write: hera holds it, and the item is sending.
    pager.settled(poll);
    expect(walk(pager, { sending: [poll] }).order[0]).toBe(positron);
    // hera refused it, and it is in the stream again, first: the pass comes
    // to it in its turn, after the items under the one shown (J104), and the
    // pager does not move of itself while it shows an item.
    expect(walk(pager).order[0]).toBe(poll);
    expect(pager.next(walk(pager))).toBe(yesno);
    expect(pager.due(walk(pager))).toBeNull();
  });

  it("previousTakesNoPassAndAfterTheEndIsTheLastItem", () => {
    const pager = new ItemPager(yesno);
    expect(pager.previous(walk(pager))).toBe(positron);
    expect(pager.pass).toEqual(new Pass());
    const top = new ItemPager(poll);
    expect(top.previous(walk(top))).toBeNull();

    const ended = new ItemPager(poll);
    ended.show(null);
    expect(ended.previous(walk(ended))).toBe(clioNotice);
    expect(ended.previous(walk(ended, { sending: [clioNotice] }))).toBe(pageChat);
    expect(ended.previous(walk(ended, { order: [] }))).toBeNull();
  });

  // The moves the stream calls for

  // An answer to the last item ends the pass, and hera's refusal brings the
  // item back (S4.7, S6.5): the pager goes on to it, and no line claims the
  // stream is clear.
  it("aPassThatEndedGoesOnToAnItemHeraRefusedAndReturned", () => {
    const pager = new ItemPager(poll);
    pager.leave(poll);
    expect(pager.next(walk(pager, { order: [poll] }))).toBeNull();
    pager.show(null);
    const clear = walk(pager, { order: [poll] });
    expect(pager.hasEnded(clear)).toBe(true);
    expect(pager.due(clear)).toBeNull();
    expect(lineOf(pager, clear, T0)).toBe("Nothing waiting \u00B7 synced 14:20:05");

    // The flow has sent it, and it is sending: the pass stays ended.
    pager.settled(poll);
    expect(pager.hasEnded(walk(pager, { order: [poll], sending: [poll] }))).toBe(true);

    // hera refused it, and the stream has it again.
    const returned = walk(pager, { order: [poll] });
    expect(pager.due(returned)).toEqual(on(poll));
    expect(pager.hasEnded(returned)).toBe(false);
    expect(lineOf(pager, returned, T0)).toBeNull();
    pager.show(poll);
    expect(pager.due(walk(pager, { order: [poll] }))).toBeNull();
    expect(pager.slots(walk(pager, { order: [poll] }))).toEqual([poll]);
  });

  // A blocking item that arrives after the pass has ended comes next (S5.7);
  // one the pass would pass over leaves it ended, and its line accounts for
  // it.
  it("aPassThatEndedGoesOnToAnArrivalItCanActOnAndToNothingElse", () => {
    const pager = skippedThrough();
    expect(pager.hasEnded(walk(pager))).toBe(true);

    const arrival = item(poll, { id: "qna:0a0a0a0a0a0a" });
    const arrived = walk(pager, { order: [arrival.id, ...ORDER], items: [...ITEMS, arrival] });
    expect(pager.due(arrived)).toEqual(on(arrival.id));
    expect(pager.hasEnded(arrived)).toBe(false);
    expect(lineOf(pager, arrived, T0)).toBeNull();

    // On a host the gateway counts unreachable, or a chat whose turn is the agent's: the pass stays ended.
    const base = item(poll);
    const onClio = { ...base, id: "qna:0b0b0b0b0b0b", asker: { ...base.asker, host: "clio" } };
    const clio = walk(pager, { order: [onClio.id, ...ORDER], items: [...ITEMS, onClio], unreachable: { clio: 3 } });
    expect(pager.due(clio)).toBeNull();
    expect(pager.hasEnded(clio)).toBe(true);
    expect(lineOf(pager, clio, T0)).toBe("End of stream \u00B7 3 on clio \u00B7 9 skipped");
    const agents = withTurn(item(chat, { id: "chat:0c0c0c0c-0000000000" }), "agent");
    const held = walk(pager, { order: [...ORDER, agents.id], items: [...ITEMS, agents] });
    expect(pager.due(held)).toBeNull();
    expect(lineOf(pager, held, T0)).toBe("End of stream \u00B7 1 chat waiting on an agent \u00B7 2 on clio \u00B7 9 skipped");

    // The agent gives the turn back: John can act on the chat, and the pager goes on to it.
    const turned = withTurn(item(chat, { id: agents.id }), "john");
    expect(pager.due(walk(pager, { order: [...ORDER, turned.id], items: [...ITEMS, turned] }))).toEqual(on(turned.id));
  });

  it("anUndoneItemIsShownAgainOnceTheStreamHasIt", () => {
    const pager = new ItemPager(poll);
    pager.leave(poll);
    pager.show(pager.next(walk(pager)));
    pager.settled(poll);
    expect(pager.current).toBe(positron);

    // Undo is asked while hera holds the answer and the item is sending: nothing moves until the stream has it again.
    pager.returnTo(poll);
    expect(pager.due(walk(pager, { sending: [poll] }))).toBeNull();
    expect(pager.due(walk(pager))).toEqual(back(poll));
    pager.show(poll);
    expect(pager.due(walk(pager))).toBeNull();
  });

  // An item that waits in the stream and is no row of the Inbox, a steward's question since J125 (John's word of 2026-12-03: "Just omit all
  // conductor and steward messages altogether"), is no part of the pass's order: opened by its link or from the Fleet and answered, the screen
  // goes on to the list's first item. His Undo comes back to it all the same, once it waits again: the order is for rows, the return for the
  // item he took his answer back from. Until this was held the screen stayed where it had gone, and the question was nowhere on the page.
  it("anUndoneItemThatIsNoRowIsComeBackToThoughThePassNeverWalksIt", () => {
    const rows = ORDER.filter((id) => id !== ingest), theirs = ITEMS.filter((one) => one.id !== ingest);
    const of = (pager: ItemPager, sending: string[] = [], unlisted: string[] = [ingest]): Walk => pager.walk(rows, theirs, new Set(sending), new Set(), UNREACHABLE, [], unlisted);
    const pager = new ItemPager(ingest);
    expect([of(pager).order.includes(ingest), [...of(pager).offList]]).toEqual([false, [ingest]]);
    pager.leave(ingest);
    pager.show(pager.next(of(pager)));
    pager.settled(ingest);
    expect(pager.current).toBe(rows[0]);
    // Undo is asked while the answer is out: nothing moves until the item waits again.
    pager.returnTo(ingest);
    expect([of(pager, [ingest]).offList.size, pager.due(of(pager, [ingest]))]).toEqual([0, null]);
    expect(pager.due(of(pager))).toEqual(back(ingest));
    pager.show(ingest);
    expect(pager.due(of(pager))).toBeNull();
    // The pass walks none of it still: from the list's last row the next is its first, and never the question.
    const walking = new ItemPager(rows.at(-1) ?? "");
    walking.leave(rows.at(-1) ?? "");
    expect(walking.next(of(walking))).toBe(rows[0]);
    // And an item that neither is a row nor waits in the stream is not come back to.
    const taken = new ItemPager(rows[0] ?? "");
    taken.returnTo(ingest);
    expect(taken.due(of(taken, [], []))).toBeNull();
  });

  it("aMoveJohnMakesFirstEndsTheWaitForTheUndoneItem", () => {
    const pager = new ItemPager(positron);
    pager.returnTo(poll);
    pager.skip();
    pager.show(yesno);
    expect(pager.due(walk(pager))).toBeNull();

    // Undo of the item shown needs no move.
    const shown = new ItemPager(poll);
    shown.returnTo(poll);
    expect(shown.due(walk(shown))).toBeNull();
  });

  // The moves asked for

  // A move in the direction last drawn goes at once; one that turns it waits
  // one update for the screens to be drawn with it, and a turn reversed
  // within that update keeps the second move, the last John asked for.
  it("aTurnReversedWithinOneUpdateKeepsTheSecondMove", () => {
    const pager = new ItemPager(positron);
    expect(pager.go(yesno, true, true)).toEqual({ type: "now", id: yesno });
    expect(pager.forward).toBe(true);
    expect(pager.go(poll, false, true)).toEqual({ type: "waits" });
    expect(pager.forward).toBe(false);
    expect(pager.go(yesno, true, true)).toEqual({ type: "waits" });
    expect(pager.forward).toBe(true);
    const waited = pager.takeWaiting();
    expect(waited).toEqual({ to: yesno, byJohn: true });
    expect(pager.waiting).toBeNull();
    expect(pager.takeWaiting()).toBeNull();
  });

  // A move the stream calls for never takes the place of John's while his
  // waits for its direction, and his ends the wait for the undone item as he
  // asks for it, so that the stream's move back to it cannot follow his.
  it("aMoveTheStreamCallsForNeverTakesThePlaceOfOneJohnMade", () => {
    const last = REACHABLE.at(-1) ?? null;
    expect(last).toBe(pageChat);
    // The pass has ended; John goes back with the up chevron, which turns the
    // direction and waits, and an item arrives meanwhile.
    const ended = skippedThrough();
    expect(ended.go(last, false, true)).toEqual({ type: "waits" });
    const arrival = item(yesno, { id: "qna:0a0a0a0a0a0a" });
    expect(ended.due(walk(ended, { order: [arrival.id, ...ORDER], items: [...ITEMS, arrival] }))).toEqual(on(arrival.id));
    expect(ended.go(arrival.id, true, false)).toEqual({ type: "passedOver" });
    expect(ended.takeWaiting()?.to).toBe(last);

    // An undone item comes back while John's move waits: the stream no longer calls for the move back to it.
    const undone = new ItemPager(positron);
    undone.returnTo(poll);
    expect(undone.due(walk(undone))).toEqual(back(poll));
    expect(undone.go(yesno, false, true)).toEqual({ type: "waits" });
    expect(undone.due(walk(undone))).toBeNull();
    expect(undone.takeWaiting()?.to).toBe(yesno);

    // A move of the stream's that waits is one John's takes the place of.
    const stream = new ItemPager(positron);
    expect(stream.go(poll, false, false)).toEqual({ type: "waits" });
    expect(stream.go(yesno, true, true)).toEqual({ type: "waits" });
    expect(stream.takeWaiting()?.to).toBe(yesno);
  });

  it("afterThePassEndedTheUndoneItemComesBeforeAnyOther", () => {
    // John skipped the top item and answered the last, and the pass ended.
    const pager = new ItemPager(poll);
    pager.skip();
    pager.show(positron);
    pager.leave(positron);
    pager.show(pager.next(walk(pager, { order: [poll, positron] })));
    pager.settled(positron);
    expect(pager.current).toBeNull();

    // He undoes it, and an item arrives at the top as it comes back: the pager goes back to the undone item.
    pager.returnTo(positron);
    const arrival = item(yesno, { id: "qna:0a0a0a0a0a0a" });
    const both = walk(pager, { order: [arrival.id, poll, positron], items: [...ITEMS, arrival] });
    expect(pager.due(both)).toEqual(back(positron));
    pager.show(positron);
    expect(pager.due(walk(pager, { order: [arrival.id, poll, positron], items: [...ITEMS, arrival] }))).toBeNull();
  });

  // The line the pass ends on

  it("theLineCountsTheQuestionsMarkedReadWhoseAskersStillWait", () => {
    const pager = skippedThrough();
    for (const id of [poll, notice, yesno]) pager.noteMarkedRead(id);
    const stored = new Map<string, Item>([
      [poll, item(poll, { state: "marked_read" })],
      // A notice marked read has no asker that waits.
      [notice, item(notice, { state: "marked_read" })],
      // Answered in the pane since.
      [yesno, item(yesno, { state: "answered" })],
    ]);
    const left = walk(pager, { order: [clioPoll, clioNotice] });
    expect(pager.endLine(left, (id) => stored.get(id) ?? null, T0, LA)).toBe("End of stream \u00B7 2 on clio \u00B7 1 marked read, still waiting");
    // The pass notes what John marked read whatever the store says; the line reads the store.
    expect(pager.pass.markedRead).toEqual(new Set([poll, notice, yesno]));
    expect(pager.endLine(left, () => null, T0, LA)).toBe("End of stream \u00B7 2 on clio");
  });

  it("theLineWaitsForHeraToHaveBeenHeardAndShowsOnlyOnceThePassHasEnded", () => {
    const pager = new ItemPager(poll);
    expect(lineOf(pager, walk(pager), T0)).toBeNull();
    expect(pager.hasEnded(walk(pager))).toBe(false);
    pager.show(null);
    // Nothing in the stream and hera never heard: the stream is not known to be clear.
    const empty = walk(pager, { order: [] });
    expect(pager.hasEnded(empty)).toBe(true);
    expect(lineOf(pager, empty, null)).toBeNull();
    expect(lineOf(pager, empty, T0)).toBe("Nothing waiting \u00B7 synced 14:20:05");
    expect(pager.endLine(empty, () => null, T0, "Europe/Zurich")).toBe("Nothing waiting \u00B7 synced 23:20:05");
    // Something is left: the line needs no time.
    const left = walk(pager, { order: [clioPoll, clioNotice] });
    expect(lineOf(pager, left, null)).toBe("End of stream \u00B7 2 on clio");
  });

  // W7's Task 15 (M7): the pager is told of a sync that ended on what the
  // stream shows, and of nothing else. An ended pass over an empty order,
  // with no such sync, reads nothing, however lately hera was heard: its
  // caller hands null while the session's `synced` is false (screenModel.ts),
  // as after a resync that emptied the cache. With the time of the sync that
  // ended, the line, which reads that time.
  it("streamClearWaitsForASyncToHaveEnded", () => {
    const pager = new ItemPager(poll);
    pager.show(null);
    const empty = walk(pager, { order: [] });
    expect([pager.hasEnded(empty), lineOf(pager, empty, null)]).toEqual([true, null]);
    expect(lineOf(pager, empty, T0 + 4_000)).toBe("Nothing waiting \u00B7 synced 14:20:09");
    // While the pass goes on there is no line, whatever sync has ended.
    const going = new ItemPager(poll);
    expect(lineOf(going, walk(going, { order: [] }), T0)).toBeNull();
  });

  // W7's Task 15 (M9): the hosts the gateway counts items on as unreachable
  // are one rule, the pass's (unreachableHosts), which the pager's walk and
  // the line the pass ends on both take: a host whose count is zero is none,
  // and the hosts stand by name in code unit order.
  it("theHostsCountedUnreachableAreOneRuleForThePagerAndTheEndLine", () => {
    expect(unreachableHosts({ zeta: 1, clio: 2, hera: 0, Clio: 3 })).toEqual([["Clio", 3], ["clio", 2], ["zeta", 1]]);
    expect(unreachableHosts({})).toEqual([]);
    // The pager passes over an item on a host that is counted, and comes to one whose host's count is zero.
    const pager = new ItemPager(poll);
    const counted = walk(pager, { order: [clioPoll, notice], unreachable: { clio: 2 } });
    const cleared = walk(pager, { order: [clioPoll, notice], unreachable: { clio: 0 } });
    expect([pager.next(counted), pager.next(cleared)]).toEqual([notice, clioPoll]);
    // And the line counts by the same hosts: none for a count of zero.
    pager.show(null);
    pager.pass.skip(notice);
    pager.pass.skip(clioPoll);
    expect([lineOf(pager, counted, T0), lineOf(pager, cleared, T0)]).toEqual(["End of stream \u00B7 2 on clio \u00B7 1 skipped", "End of stream \u00B7 2 skipped"]);
  });

  // What the pager keeps of the items it draws

  // The Swift's two lines on the answer bar, which reads Changed while the
  // version kept is not the item's and offers its answers again once John
  // took the new one. The rest of the test is ItemCopies', in copies.test.ts
  // under this name, with the other six on what the pager keeps.
  it("theScreenKeepsTheVersionJohnReadUntilHeTakesTheNewOne", () => {
    const copies = new ItemCopies();
    copies.show(item(poll));
    copies.show(item(poll, { context: "Two files changed: (1) the schema, (2) the loader.", rev: 2 }));
    // A version whose digest differs leaves the screen on what John read, however often it is shown.
    const changed = item(poll, { rev: 3, ask: "Write the migration for both files?", display_digest: "0".repeat(64) });
    copies.show(changed);
    copies.show(changed);
    const bar = (): AnswerBar =>
      itemScreen({ item: changed, shownVersion: copies.versionOf(poll)?.item ?? null, nowMs: T0, timeZone: LA, size: "standard", local: NO_MARKS }).bar;
    expect(copies.versionOf(poll)?.item.rev).toBe(2);
    expect(bar()).toEqual({ type: "changed" });

    // Show new version takes it, and the answers come back.
    copies.takeNewVersion(changed);
    expect(copies.versionOf(poll)?.item.rev).toBe(3);
    expect(bar()).not.toEqual({ type: "changed" });
    expect(bar().type).toBe("options");
  });

  // The item kept open under a screen over the pager: kept while covered, its
  // own screen's again when the pager shows, and closed as left, once, when
  // the pager goes without showing again; a pager that stops showing
  // uncovered closes the item at once.
  it("anItemKeptOpenUnderAScreenIsClosedWhenItsPagerGoes", () => {
    const kept = new KeptOpen();
    expect(kept.pagerDisappeared("qna:2b3b5c56de32", true)).toBeNull();
    expect(kept.id).toBe("qna:2b3b5c56de32");
    kept.pagerAppeared();
    expect(kept.id).toBeNull();
    expect(kept.pagerWent()).toBeNull();
    expect(kept.pagerDisappeared("qna:2b3b5c56de32", true)).toBeNull();
    expect(kept.pagerWent()).toBe("qna:2b3b5c56de32");
    expect(kept.pagerWent()).toBeNull();
    expect(kept.pagerDisappeared("qna:2b3b5c56de32", false)).toBe("qna:2b3b5c56de32");
    expect(kept.pagerWent()).toBeNull();
    expect(kept.pagerDisappeared(null, true)).toBeNull();
    expect(kept.pagerWent()).toBeNull();
  });
});

describe("PassContractTests.swift", () => {
  it("aPassThroughTheFixtureStreamEndsOnTheLineThatAccountsForIt", () => {
    const model = new StreamModel(() => T0);
    const counts = decodeCounts(BASIC.counts), health = decodeHealth(BASIC.health);
    model.update([...ITEMS], counts, health, NO_MARKS);
    const order = model.orderedIds;
    const down = new Set((health.hosts ?? []).filter((host) => !host.reachable).map((host) => host.host));
    expect([order.length, counts.unread, [...down]]).toEqual([11, 11, ["clio"]]);

    const byId = (items: readonly Item[]): Map<string, Item> => new Map(items.map((one) => [one.id, one]));
    // Everything John can act on is shown once, in the stream's order, and the two clio items are passed over.
    const through = (items: ReadonlyMap<string, Item>): { visited: string[]; pass: Pass } => {
      const pass = new Pass();
      const visited: string[] = [];
      // At most one visit more than there are ids, so that a pass that never ends fails this test and does not hang it.
      while (visited.length <= order.length) {
        const id = advanceNext(order, items, pass, down, new Set());
        if (id === null) break;
        visited.push(id);
        pass.skip(id);
      }
      return { visited, pass };
    };
    const fixtureItems = byId(ITEMS);
    const plain = through(fixtureItems);
    expect(plain.visited).toEqual(order.filter((id) => id !== clioPoll && id !== clioNotice));
    // The position is the place in the order, the clio items included.
    expect(position(plain.visited[0] ?? "", order, counts.unread)).toBe("1 of 11");
    expect(position(plain.visited[6] ?? "", order, counts.unread)).toBe("8 of 11");
    expect(position(clioNotice, order, counts.unread)).toBe("11 of 11");
    expect(endLine({ order, items: fixtureItems, pass: plain.pass, unreachable: counts.unreachable, stillWaiting: 0, syncedAtMs: T0, timeZone: LA }))
      .toBe("End of stream \u00B7 2 on clio \u00B7 9 skipped");
    // The line accounts for the title's `Inbox 11 \u00B7 2 on clio`: the gateway's 2, and the 9 John skipped.
    const onDownHosts = Object.values(counts.unreachable).reduce((sum, n) => sum + n, 0);
    expect(plain.visited.length + onDownHosts).toBe(counts.unread);
    expect(plain.pass).toEqual(skipping(plain.visited));

    // With the agent holding a chat, John is not shown it and the line says so, without counting it as skipped.
    const agentHolds = byId(ITEMS.map((one) => (one.id === chat ? withTurn(one, "agent") : one)));
    const held = through(agentHolds);
    expect(held.visited).toEqual(plain.visited.filter((id) => id !== chat));
    expect(endLine({ order, items: agentHolds, pass: held.pass, unreachable: counts.unreachable, stillWaiting: 1, syncedAtMs: T0, timeZone: LA }))
      .toBe("End of stream \u00B7 1 chat waiting on an agent \u00B7 2 on clio \u00B7 8 skipped \u00B7 1 marked read, still waiting");
    expect(held.visited.length + 1 + onDownHosts).toBe(counts.unread);
  });
});

describe("the pager, on what no Swift test holds", () => {
  it("a new pager goes forward with no move waiting, and its pass is its own", () => {
    const pager = new ItemPager(poll), other = new ItemPager(poll);
    expect(stateOf(pager)).toEqual({ current: poll, pass: new Pass(), forward: true, waiting: null });
    pager.skip();
    pager.noteMarkedRead(yesno);
    expect([pager.pass.skipped, pager.pass.markedRead]).toEqual([new Set([poll]), new Set([yesno])]);
    expect(other.pass).toEqual(new Pass());
    // Once the pass has ended there is no item to skip.
    other.show(null);
    other.skip();
    expect(other.pass.skipped.size).toBe(0);
  });

  it("the walk keeps the first of two items of one id, and changes nothing it is given", () => {
    const pager = new ItemPager(poll);
    const first = item(poll), second = item(poll, { rev: 9 });
    const order = [poll, positron], sending = new Set([positron]), queued = new Set<string>();
    const w = pager.walk(order, [first, second], sending, queued, UNREACHABLE);
    expect(w.items.get(poll)).toBe(first);
    expect(w.items.size).toBe(1);
    expect(w.order).toEqual([poll]);
    expect([order, [...sending], [...queued]]).toEqual([[poll, positron], [positron], []]);
    // An id of the order that no item has is walked like any other (advanceNext).
    expect(pager.next(pager.walk(["qna:0a0a0a0a0a0a", poll], [first], queued, queued, {}))).toBe("qna:0a0a0a0a0a0a");
  });

  it("a move asked for while one waits takes its place, whatever its direction", () => {
    const pager = new ItemPager(positron);
    expect(pager.go(poll, false, true)).toEqual({ type: "waits" });
    // The same direction as the one that waits: it waits too, in its place.
    expect(pager.go(yesno, false, true)).toEqual({ type: "waits" });
    expect(pager.waiting).toEqual({ to: yesno, byJohn: true });
    expect(pager.forward).toBe(false);
    expect(pager.takeWaiting()).toEqual({ to: yesno, byJohn: true });
    // Nothing waits now, and the direction is the one drawn: the next move back goes at once, the end of the pass among them.
    expect(pager.go(poll, false, true)).toEqual({ type: "now", id: poll });
    expect(pager.go(null, false, false)).toEqual({ type: "now", id: null });
    expect(pager.waiting).toBeNull();
    // A move asked for changes nothing shown: only show does.
    expect(pager.current).toBe(positron);
  });

  it("an item kept open under one screen is let go when the pager stops showing uncovered", () => {
    const kept = new KeptOpen();
    expect(kept.pagerDisappeared(poll, true)).toBeNull();
    expect(kept.pagerDisappeared(yesno, false)).toBe(yesno);
    expect(kept.id).toBeNull();
    expect(kept.pagerWent()).toBeNull();
    // Covered again with another item shown, the newer one is the one kept.
    expect(kept.pagerDisappeared(poll, true)).toBeNull();
    expect(kept.pagerDisappeared(positron, true)).toBeNull();
    expect(kept.pagerWent()).toBe(positron);
  });
});
