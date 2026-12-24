// The flag on a session (John's J272 of 2026-12-23: "I don't want to see any
// notifications about it again in Agent Inbox until I have dealt with it at
// the computer"; CC-249): what a press of Flag on one item of a session does
// to every row, number and notification of that session, over a scripted
// hera, from the press to her word that the flag stands, and what brings
// them back. hera's own half, and what clears a flag, are the gateway's
// (gateway/tests/test_flagged.py); in a browser it is e2e/flag.spec.ts.
//
// While the hold waits hera sends nothing of any item, and each keeps its
// state on every other device. The frames of a hold that falls due come one
// by one, and the page draws after each: the hold's own first, `applied`,
// then the session's items, each with her stamp. No row of the session may
// stand in any drawing between them.
import { describe, expect, it } from "vitest";
import { ItemCopies } from "../../../src/core/item/copies";
import { detailRow } from "../../../src/core/side/detailScreens";
import { streamScreen } from "../../../src/core/stream/screen";
import { StableStream } from "../../../src/core/stream/stable";
import type { Item } from "../../../src/core/wire/item";
import { formatWireTime } from "../../../src/core/wire/time";
import { settle } from "../../support/clock";
import { scriptFleet } from "../../support/fleetFixture";
import { fleetBody, IDS } from "../../support/fleetSamples";
import { T0 } from "../../support/keys";
import { FakeBrowser } from "../../support/notifyFakes";
import { item } from "../../support/pages";
import { A_WRITE_ID } from "../../support/scriptedFetch";
import { accepted, bench, bodiesTo, cancelled, change, CONNECTION, COUNTS, deletes, frame, gate, H, H2, HEALTH, hold, holdOf, live, MENU, NOTICE, page, POLL, refuses, sample, sending, STREAM } from "../../support/session";
import type { Bench } from "../../support/session";

const ARES = "0a1b2c3d-1794000000", CHAT = "chat:" + ARES, LATE = "qna:00000000a7e5";
const H3 = "0d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6";
const FLAG = "/v1/items/" + POLL + "/flag", LINE = "Flagged \u00B7 ares-pipeline \u00B7 Undo";

// The session's question and its chat, and a question of it that comes later; `seq` is hera's place of the item's event.
const chat = (seq: number = 1_100): Item => ({ ...item("prose-chat"), seq });
const poll = (seq: number = 1_001): Item => ({ ...sample(POLL), seq });
const late = (seq: number): Item => ({ ...sample(POLL), id: LATE, tag: "00000000a7e5a7e5", seq });
// `one` as hera sends it once its session is flagged, and once the flag has gone; and closed, as by an answer at its terminal.
const stamped = (one: Item, seq: number): Item => ({ ...one, seq, rev: one.rev + 1, asker: { ...one.asker, flagged: true } });
const back = (one: Item, seq: number): Item => ({ ...one, seq, rev: one.rev + 2 });
const closed = (one: Item, seq: number): Item => ({ ...one, seq, rev: 9, stream: null, state: "resolved_elsewhere" });

// A page that follows stream-basic with the session's chat beside its question, from a hera that takes flags.
async function following(on: Parameters<typeof bench>[0] = {}): Promise<Bench> {
  const b = await bench(on);
  await live(b);
  await b.session.changed(page([...STREAM, chat()], { counts: { ...COUNTS, unread: COUNTS.unread + 1 }, health: { ...HEALTH, session_flags: true } }));
  await settle();
  return b;
}

const flag = (b: Bench, of: Item = poll()): Promise<unknown> => b.session.flow.write({ type: "flag", item: of }, null);
// The rows of the session that the Inbox lists, in the stream's order; every other row; and the numbers it reads: of its rows, and hera's.
const own = (b: Bench): string[] => b.session.stream.rows.filter((one) => one.asker.session_id === ARES).map((one) => one.id);
const others = (b: Bench): string[] => b.session.stream.rows.filter((one) => one.asker.session_id !== ARES).map((one) => one.id);
const numbers = (b: Bench): unknown[] => [b.session.stream.view.get().listed, b.session.counts?.unread];

describe("Flag on an item of a session (J272)", () => {
  it("hisPressTakesEveryRowOfTheSessionOutAtOnceAndNoRowOfAnother", async () => {
    const b = await following();
    const call = gate(b.f, "POST", FLAG, accepted(H, "flag", POLL)), rest = others(b), listed = rest.length + 2;
    expect([own(b), numbers(b)]).toEqual([[POLL, CHAT], [listed, COUNTS.unread + 1]]);
    const at = b.session.stream.view.get().generation, going = flag(b);
    // Before hera has answered anything, and in the very turn of the press.
    expect([own(b), others(b), numbers(b)]).toEqual([[], rest, [listed - 2, COUNTS.unread - 1]]);
    // It is his own press that took them, and nothing of them was resolved elsewhere, which is what cancels a swipe on a row.
    expect([...b.session.stream.departedSince(at)]).toEqual([]);
    expect(b.session.flow.strip.get()).toEqual({ text: LINE, undoable: true, tone: "neutral", target: POLL, untilMs: null, holdId: null });
    call.open();
    expect(await going).toEqual({ type: "held", holdId: H });
    // Held as a Mark read is, and given at the press.
    expect(bodiesTo(b.f, FLAG)).toEqual([{ given_at: formatWireTime(T0), hold_ms: 3000, write_id: A_WRITE_ID }]);
    expect(b.session.flow.strip.get()).toEqual({ text: LINE, undoable: true, tone: "neutral", target: POLL, untilMs: T0 + 3000, holdId: H });
    expect(b.faults).toEqual([]);
  });

  // The list he looks at (stable.ts): a row that another hand takes stands on as a row of what was, and one that his own press takes does not (J100).
  it("theListDrawsNoneOfTheirRowsFromHisPressOnNorOneOfWhatWas", async () => {
    const b = await following(), list = new StableStream();
    b.f.on("POST", FLAG, accepted(H, "flag", POLL));
    const drawn = (): string[] => streamScreen({ view: b.session.stream.view.get(), list, local: b.session.local.get(), rowCopies: new Map(), openGroups: new Set(), synced: true,
      lastSyncedMs: T0, nowMs: b.clock.now(), timeZone: "UTC", stored: (id) => b.session.stored(id) }).sections.flatMap((one) => one.rows.map((row) => row.type + " " + ("itemId" in row ? row.itemId : row.key)));
    const before = drawn(), rest = before.filter((one) => one !== "item " + POLL && one !== "item " + CHAT);
    expect([before.length - rest.length, rest.length > 0]).toEqual([2, true]);
    const going = flag(b), seen = [drawn()];
    await going;
    const comes = async (part: Parameters<typeof change>[0]): Promise<void> => {
      await b.session.changed(change(part));
      seen.push(drawn());
    };
    await comes({ holds: [hold(H, "flag", POLL, "applied")] });
    await comes(frame(stamped(chat(), 1_202)));
    await comes(frame(stamped(poll(), 1_203)));
    expect(seen).toEqual(Array.from({ length: 4 }, () => rest));
  });

  it("whatTheSessionAsksMeanwhileIsNoRowAndNoDrawingBetweenHerFramesHasOne", async () => {
    const b = await following();
    b.f.on("POST", FLAG, accepted(H, "flag", POLL));
    await flag(b);
    const rest = others(b), seen: unknown[] = [];
    const comes = async (part: Parameters<typeof change>[0]): Promise<void> => {
      await b.session.changed(change(part));
      seen.push(own(b));
    };
    await comes(frame(late(1_202)));
    // The hold falls due: its own frame comes first, and only then the items, each in a frame of its own.
    await comes({ holds: [hold(H, "flag", POLL, "applied")] });
    expect(b.session.flow.strip.get(), "nothing is left to undo").toBeNull();
    await comes(frame(stamped(chat(), 1_204)));
    await comes(frame(stamped(late(0), 1_205)));
    await comes(frame(stamped(poll(), 1_206)));
    await comes({ counts: { ...COUNTS, unread: COUNTS.unread - 1 } });
    expect(seen).toEqual(Array.from({ length: 6 }, () => []));
    // Hera's word of them stands for the page's own mark from here: whatever comes under the flag is no row either.
    expect([sending(b), others(b)]).toEqual([[], rest]);
    await comes(frame(stamped({ ...late(0), id: "qna:00000000b0b0" }, 1_207)));
    expect(seen.at(-1)).toEqual([]);
  });

  // Another session's frame may come between the hold's and the item's, and a question asked under the flag before it.
  it("aSessionOfOneItemIsKeptOutUntilThatItemBearsHerStamp", async () => {
    const b = await following();
    await b.session.changed(frame(closed(chat(), 1_150)));
    b.f.on("POST", FLAG, accepted(H, "flag", POLL));
    await flag(b);
    const seen: unknown[] = [];
    for (const part of [{ holds: [hold(H, "flag", POLL, "applied")] }, frame({ ...sample(MENU), seq: 1_202 }), frame(stamped(late(0), 1_203)), frame(stamped(poll(), 1_204))]) {
      await b.session.changed(change(part));
      seen.push([own(b), sending(b)]);
    }
    expect(seen).toEqual([[[], [POLL]], [[], [POLL]], [[], [POLL]], [[], []]]);
  });

  // An answer of his to the session's one item is on its way as he flags it from there. The flag refused, the session is kept out no longer, though the
  // items on their way are the same with it and without; and the answer goes on.
  it("aFlagRefusedWhileAnAnswerIsOnItsWayLeavesNothingElseOfTheSessionHidden", async () => {
    const b = await following(), WHY = "Only a session's own items can be flagged.";
    await b.session.changed(frame(closed(chat(), 1_150)));
    b.f.on("POST", "/v1/items/" + POLL + "/answer", accepted(H2, "answer", POLL));
    await b.session.flow.answer(new ItemCopies().show(poll()), "1", null, "swipe");
    expect(sending(b)).toEqual([POLL]);
    const call = gate(b.f, "POST", FLAG, refuses(422, "not_flaggable", WHY)), going = flag(b);
    await b.session.changed(frame(late(1_201)));
    expect(own(b), "while the flag is on its way").toEqual([]);
    call.open();
    expect(await going).toEqual({ type: "refused", line: WHY });
    expect([own(b), sending(b)]).toEqual([[LATE], [POLL]]);
  });

  it("theNumbersStandAsHisPressLeftThemUntilHersFollow", async () => {
    const b = await following(), at = COUNTS.unread + 1;
    b.f.on("POST", FLAG, accepted(H, "flag", POLL));
    await flag(b);
    const read = [b.session.counts?.unread];
    const comes = async (part: Parameters<typeof change>[0]): Promise<void> => {
      await b.session.changed(change(part));
      read.push(b.session.counts?.unread);
    };
    // Hers inside the hold count both items still.
    await comes({ counts: { ...COUNTS, unread: at } });
    await comes({ holds: [hold(H, "flag", POLL, "applied")] });
    await comes(frame(stamped(chat(), 1_202)));
    await comes(frame(stamped(poll(), 1_203)));
    await comes({ counts: { ...COUNTS, unread: at - 2 } });
    expect(read).toEqual(Array.from({ length: 6 }, () => at - 2));
  });

  it("theFlagGoneEachItemThatStillWaitsIsARowAgain", async () => {
    const b = await following();
    await b.session.changed(frame(stamped(poll(), 1_201), stamped(chat(), 1_202)));
    expect(own(b)).toEqual([]);
    await b.session.changed(frame(back(poll(), 1_301), back(chat(), 1_302)));
    expect(own(b)).toEqual([POLL, CHAT]);
  });

  it("hisUndoBringsThemAllBackAndFlagsNothing", async () => {
    const b = await following();
    b.f.on("POST", FLAG, accepted(H, "flag", POLL));
    b.f.on("DELETE", holdOf(H), cancelled(H, "flag", POLL));
    await flag(b);
    expect(own(b)).toEqual([]);
    expect(await b.session.flow.undo()).toEqual({ type: "undone" });
    await b.session.changed(change({ holds: [hold(H, "flag", POLL, "cancelled")] }));
    expect([own(b), sending(b), deletes(b.f), b.session.flow.strip.get()]).toEqual([[POLL, CHAT], [], [holdOf(H)], null]);
    // What the session asks next is a row, as before the press.
    await b.session.changed(frame(late(1_203)));
    expect([...own(b)].sort()).toEqual([CHAT, LATE, POLL].sort());
  });

  it("aFlagHeraRefusesOrDropsGivesThemBackUnderHerLine", async () => {
    const b = await following(), WHY = "Only a session's own items can be flagged.";
    b.f.on("POST", FLAG, refuses(422, "not_flaggable", WHY));
    expect(await flag(b)).toEqual({ type: "refused", line: WHY });
    expect([own(b), b.session.flow.strip.get()?.text]).toEqual([[POLL, CHAT], WHY]);
    // A gateway started anew drops what it held.
    b.f.on("POST", FLAG, accepted(H, "flag", POLL));
    await flag(b);
    const reason = { code: "restart", text: "Not sent: gateway restarted", at: formatWireTime(T0) };
    await b.session.changed(change({ holds: [hold(H, "flag", POLL, "dropped", { reason })] }));
    expect([own(b), b.session.flow.strip.get()?.text]).toEqual([[POLL, CHAT], reason.text]);
  });

  it("offlineItIsRefusedAsAMarkReadIsAndNothingIsKeptForLater", async () => {
    const b = await following();
    b.session.connectionChanged("backoff", { lastHeardMs: T0, lastSyncedMs: T0, refusalLine: null, clockOff: false, fault: null });
    expect(await flag(b)).toEqual({ type: "refused", line: "Offline" });
    expect([own(b), bodiesTo(b.f, FLAG)]).toEqual([[POLL, CHAT], []]);
  });

  // The page's tick `ms` after his press, in the engine's state `state`, hera last heard `heard` after it; and what stands then.
  async function tickedAt(b: Bench, ms: number, heard: number = ms, state: "live" | "backoff" = "live"): Promise<unknown[]> {
    await b.clock.advance(T0 + ms - b.clock.now());
    b.session.connectionChanged(state, { ...CONNECTION, lastHeardMs: T0 + heard });
    b.session.tick(b.clock.now());
    return [own(b), sending(b)];
  }

  // A flag that hera applied and could not write, say: her items never come stamped. In doubt they show, since a question that stays hidden is hidden
  // in silence; but only once she was heard for long enough past the hold's end, for she may be slow, and say nothing of anything meanwhile.
  it("heardForAFewSecondsPastTheHoldWithNoStampTheRowsStandAgain", async () => {
    const b = await following();
    b.f.on("POST", FLAG, accepted(H, "flag", POLL));
    await flag(b);
    expect(await tickedAt(b, 3_100)).toEqual([[], [POLL, CHAT]]);
    expect(await tickedAt(b, 60_000), "the end of the hold is on its way still").toEqual([[], [POLL, CHAT]]);
    await b.session.changed(change({ holds: [hold(H, "flag", POLL, "applied")] }));
    expect(await tickedAt(b, 64_999)).toEqual([[], [POLL, CHAT]]);
    expect(await tickedAt(b, 80_000, 64_999), "nothing heard of her since").toEqual([[], [POLL, CHAT]]);
    expect(await tickedAt(b, 80_100, 65_000)).toEqual([[POLL, CHAT], []]);
  });

  // The connection goes inside the hold and comes back a minute on: nothing of the session stands in the list meanwhile, and her sync says at once how
  // it is, whether the hold's end was told before the connection went or by the sync. One served while the hold waits says nothing of it. His answer to
  // another session, whose hold ended with it, is on its way until its receipt, as ever.
  it("aConnectionLostInsideTheHoldKeepsThemOutUntilHerSyncSaysHowTheyStand", async () => {
    const back60 = [back(poll(), 1_301), back(chat(), 1_302)], stamped60 = [stamped(poll(), 1_301), stamped(chat(), 1_302)];
    const health = { ...HEALTH, session_flags: true }, ends = { holds: [hold(H, "flag", POLL, "applied"), hold(H2, "answer", MENU, "applied")] };
    for (const [items, stands, toldBefore] of [[stamped60, [], false], [back60, [POLL, CHAT], false], [back60, [POLL, CHAT], true]] as const) {
      const b = await following();
      b.f.on("POST", FLAG, accepted(H, "flag", POLL));
      b.f.on("POST", "/v1/items/" + MENU + "/answer", accepted(H2, "answer", MENU));
      await b.session.flow.answer(new ItemCopies().show(sample(MENU)), "1", null, "swipe");
      await flag(b);
      b.session.connectionChanged("syncing", CONNECTION);
      await b.session.changed(page([], { health, serverTime: formatWireTime(T0 + 1_000) }));
      expect(await tickedAt(b, 1_100)).toEqual([[], [MENU, POLL, CHAT]]);
      if (toldBefore) await b.session.changed(change(ends));
      expect(await tickedAt(b, 60_000, 1_000, "backoff")).toEqual([[], [MENU, POLL, CHAT]]);
      b.session.connectionChanged("syncing", CONNECTION);
      await b.session.changed(page([...items], { health, serverTime: formatWireTime(T0 + 60_000), ...(toldBefore ? {} : ends) }));
      expect([own(b), sending(b)]).toEqual([stands, [MENU]]);
    }
  });

  // A resync brings the open items anew and tells no hold's end. Served within the hold or at its end it says nothing of the flag yet: her stamps do,
  // and their going. Served later, as where a page comes back after a while, it says how the items stand.
  it("aResyncTellsNoEndOfTheHoldAndTheFlagLetsGoOfThemAllTheSame", async () => {
    const health = { ...HEALTH, session_flags: true };
    const resynced = async (b: Bench, ms: number): Promise<void> => {
      await b.clock.advance(T0 + ms - b.clock.now());
      b.session.connectionChanged("syncing", CONNECTION);
      await b.session.changed(page([...STREAM, chat()], { health, resynced: true, serverTime: formatWireTime(T0 + ms) }));
    };
    const [soon, late60] = [await following(), await following()];
    for (const b of [soon, late60]) {
      b.f.on("POST", FLAG, accepted(H, "flag", POLL));
      await flag(b);
    }
    for (const ms of [1_000, 3_500]) {
      await resynced(soon, ms);
      expect(await tickedAt(soon, ms + 100), String(ms)).toEqual([[], [POLL, CHAT]]);
    }
    await soon.session.changed(frame(stamped(poll(), 1_301), stamped(chat(), 1_302)));
    expect([own(soon), sending(soon), soon.session.flow.strip.get()]).toEqual([[], [], null]);
    await soon.session.changed(frame(back(poll(), 1_401), back(chat(), 1_402)));
    expect(own(soon)).toEqual([POLL, CHAT]);
    await resynced(late60, 60_000);
    expect([own(late60), sending(late60)]).toEqual([[POLL, CHAT], []]);
  });

  // He flagged the session on another device a moment before, and that flag comes and goes inside this one's hold: neither is the end of it.
  it("aFlagFromElsewhereThatComesAndGoesInsideTheHoldIsNotItsEnd", async () => {
    const b = await following();
    b.f.on("POST", FLAG, accepted(H, "flag", POLL));
    await flag(b);
    const seen: unknown[] = [];
    for (const part of [frame(stamped(poll(), 1_201), stamped(chat(), 1_202)), frame(back(poll(), 1_203)), frame(back(chat(), 1_204))]) {
      await b.session.changed(part);
      seen.push([own(b), b.session.flow.strip.get()?.undoable]);
    }
    expect(seen).toEqual(Array.from({ length: 3 }, () => [[], true]));
  });

  // The pressed item's own question may be answered at its terminal inside the hold: it closes, and the flag stands for the rest.
  it("anItemThatClosesInsideTheHoldLeavesTheRestToTheFlag", async () => {
    const b = await following();
    b.f.on("POST", FLAG, accepted(H, "flag", POLL));
    await flag(b);
    await b.session.changed(frame(closed(poll(), 1_201)));
    await b.session.changed(change({ holds: [hold(H, "flag", POLL, "applied")] }));
    expect(own(b)).toEqual([]);
    await b.session.changed(frame(stamped(chat(), 1_202)));
    expect([own(b), sending(b)]).toEqual([[], []]);
  });

  // The session asks nothing as the hold falls due: no stamp can say that the flag stands, and what it asks in the hold's last moment is no row.
  it("aSessionWhoseLastItemClosesInsideTheHoldIsKeptOutAllTheSame", async () => {
    const b = await following();
    b.f.on("POST", FLAG, accepted(H, "flag", POLL));
    await flag(b);
    await b.session.changed(frame(closed(poll(), 1_201), closed(chat(), 1_202)));
    await b.session.changed(frame(late(1_203)));
    expect(own(b)).toEqual([]);
    await b.session.changed(change({ holds: [hold(H, "flag", POLL, "applied")] }));
    await b.session.changed(frame(stamped(late(0), 1_204)));
    expect([own(b), sending(b)]).toEqual([[], []]);
  });

  // Flag is offered by hera's own word that she has it, which comes with every sync's health. An earlier gateway sends none, one gone back to among
  // them: it can clear no flag, and an item that still bears a stamp is a row again, hidden for good otherwise.
  it("whetherHeraHasTheFlagIsHerHealthsWordAndAStampSaysNothingUnderAGatewayWithout", async () => {
    const b = await following();
    await b.session.changed(frame(stamped(poll(), 1_201)));
    expect([b.session.local.get().flags, own(b), numbers(b)]).toEqual([true, [CHAT], [others(b).length + 1, COUNTS.unread + 1]]);
    await b.session.changed(change({ health: HEALTH }));
    expect([b.session.local.get().flags, own(b), numbers(b)]).toEqual([undefined, [POLL, CHAT], [others(b).length + 2, COUNTS.unread + 1]]);
    // Such a hera counts the item as any other, and so does the page: his Mark read there takes it out of the number at the press.
    b.f.on("POST", "/v1/items/" + POLL + "/read", accepted(H, "read", POLL));
    await b.session.flow.write({ type: "read" }, new ItemCopies().show(stamped(poll(), 1_201)));
    expect([own(b), b.session.counts?.unread]).toEqual([[CHAT], COUNTS.unread]);
    await b.session.changed(change({ health: { ...HEALTH, session_flags: true } }));
    expect([b.session.local.get().flags, own(b)]).toEqual([true, [CHAT]]);
  });

  it("aPositronItemsTitleIsWithheldInItsLineAtAPurge", async () => {
    const b = await following(), secret = { ...sample(MENU), positron: true };
    b.f.on("POST", "/v1/items/" + MENU + "/flag", accepted(H, "flag", MENU));
    await flag(b, secret);
    expect(b.session.flow.strip.get()?.text).toBe("Flagged \u00B7 clio-research \u00B7 Undo");
    b.session.flow.withholdPositronTitles();
    expect(b.session.flow.strip.get()?.text).toBe("Flagged \u00B7 Positron item \u00B7 Undo");
  });
});

describe("the page's own notifications of a flagged session (J272)", () => {
  // The page notifies, and he looks elsewhere.
  async function notifying(): Promise<{ b: Bench; browser: FakeBrowser; raised: () => string[] }> {
    const browser = new FakeBrowser();
    browser.permission = "granted";
    browser.atPage = false;
    const b = await following({ here: browser.here });
    await b.session.saveSettings({ ...b.session.settings.get(), notify_here: true });
    await settle();
    return { b, browser, raised: () => browser.calls.filter((call) => call.startsWith("here:show")) };
  }
  const later = (id: string, tag: string, seq: number): Item => ({ ...late(seq), id, tag });

  it("raisesNothingOfItWhileItStandsNorAtHisUndo", async () => {
    const { b, browser, raised } = await notifying();
    b.f.on("POST", FLAG, accepted(H, "flag", POLL));
    b.f.on("DELETE", holdOf(H), cancelled(H, "flag", POLL));
    await flag(b);
    await b.session.changed(frame(late(1_202)));
    await settle();
    expect(raised(), "what comes inside the hold").toEqual([]);
    await b.session.flow.undo();
    await b.session.changed(change({ holds: [hold(H, "flag", POLL, "cancelled")] }));
    await settle();
    // The two he saw are his own act's; the third is news to him, and a row now.
    expect(raised()).toEqual(["here:show " + late(0).tag]);
    // Another session's is raised as ever.
    await b.session.changed(frame({ ...later("qna:00000000c0c0", "c0c0c0c0c0c0c0c0", 1_204), asker: sample(MENU).asker }));
    await settle();
    expect(raised()).toHaveLength(2);
    expect(browser.calls.some((call) => call.includes("undefined"))).toBe(false);
  });

  it("onceTheFlagGoesWhatHeKnewOfRaisesNothingAndWhatCameUnderItDoes", async () => {
    const { b, raised } = await notifying();
    b.f.on("POST", FLAG, accepted(H, "flag", POLL));
    await flag(b);
    await b.session.changed(change({ holds: [hold(H, "flag", POLL, "applied")] }));
    await b.session.changed(frame(stamped(chat(), 1_202)));
    await b.session.changed(frame(stamped(poll(), 1_203)));
    await b.session.changed(frame(stamped(late(0), 1_204)));
    await b.clock.advance(60_000);
    expect(raised()).toEqual([]);
    await b.session.changed(frame(back(poll(), 1_301)));
    await b.session.changed(frame(back(chat(), 1_302)));
    await b.session.changed(frame(back(late(0), 1_303)));
    await settle();
    expect(raised()).toEqual(["here:show " + late(0).tag]);
    // Answered and asked again later, what he once knew of is news as ever.
    await b.session.changed(frame({ ...poll(1_401), rev: 9, stream: null, state: "resolved_elsewhere" }));
    await b.session.changed(frame({ ...poll(1_402), rev: 10 }));
    await settle();
    expect(raised()).toEqual(["here:show " + late(0).tag, "here:show " + poll().tag]);
  });

  // A page hidden inside the hold of a flag, and of a Mark read of another session's question; `listed` is what its list counts. `peeked` hands it what
  // its listener brings, `ms` after the press, and says the rows it counts, the notifications it has raised, and what of the session its own list has.
  async function hiddenInTheHold(): Promise<{ b: Bench; listed: number; peeked: (ms: number, ...items: Item[]) => Promise<unknown[]> }> {
    const { b, raised } = await notifying();
    b.f.on("POST", FLAG, accepted(H, "flag", POLL));
    await flag(b);
    b.f.on("POST", "/v1/items/" + MENU + "/read", accepted(H2, "read", MENU));
    await b.session.flow.write({ type: "read" }, new ItemCopies().show(sample(MENU)));
    const listed = b.session.stream.view.get().listed!;
    b.session.setVisible(false);
    b.session.connectionChanged("hidden", CONNECTION);
    b.session.peekBegan();
    b.session.peekHeard(true);
    return { b, listed, peeked: async (ms, ...items) => {
      await b.clock.advance(T0 + ms - b.clock.now());
      for (const one of items) b.session.peek(one);
      await settle();
      return [b.session.hiddenListed.get(), raised(), own(b)];
    } };
  }
  const another = { ...sample(NOTICE), seq: 1_250 };

  // A hidden page hears hera's items and no hold (net/listen.ts). Until the flag has gone the session is kept out, and from then on it is told and
  // counted as any other, be that a second after the hold or a minute, though the page has heard nothing of how the hold ended. What the page itself
  // lists stands as it was when the page was hidden, with none of the session's rows among it, until it is shown and her sync has come.
  it("aPageHiddenInsideTheHoldTellsAndCountsTheSessionAgainOnceTheFlagHasGone", async () => {
    for (const gone of [4_000, 120_000]) {
      const { b, listed, peeked } = await hiddenInTheHold();
      expect(await peeked(2_000, late(1_201)), "inside the hold").toEqual([listed, [], []]);
      expect(await peeked(3_100, stamped(chat(), 1_202)), "the first stamp").toEqual([listed, [], []]);
      expect(await peeked(3_200, stamped(late(0), 1_203), stamped(poll(), 1_204))).toEqual([listed, [], []]);
      // The flag goes. He knew of two of the three, and of the third nobody has told him.
      expect(await peeked(gone, back(poll(), 1_301), back(chat(), 1_302), back(late(0), 1_303)), String(gone)).toEqual([listed + 3, ["here:show " + late(0).tag], []]);
      b.session.setVisible(true);
      b.session.connectionChanged("syncing", CONNECTION);
      b.session.tick(b.clock.now());
      expect(own(b), "shown again, before her sync").toEqual([]);
      await b.session.changed(page([back(poll(), 1_301), back(chat(), 1_302), back(late(0), 1_303)], { health: { ...HEALTH, session_flags: true },
        holds: [hold(H, "flag", POLL, "applied")], serverTime: formatWireTime(T0 + gone) }));
      expect([...own(b)].sort()).toEqual([CHAT, LATE, POLL].sort());
    }
  });

  // Both its items close inside the hold, and the session asks again: a session that asks nothing bears no stamp, and the hold waits still.
  it("aHiddenPageTellsNothingOfASessionThatStoodEmptyInsideTheHold", async () => {
    const { listed, peeked } = await hiddenInTheHold();
    expect(await peeked(1_000, closed(poll(), 1_201), closed(chat(), 1_202))).toEqual([listed, [], []]);
    expect(await peeked(2_000, late(1_203))).toEqual([listed, [], []]);
    expect(await peeked(3_100, stamped(late(0), 1_204))).toEqual([listed, [], []]);
  });

  it("andWhereNoStampComesAHiddenPageCountsThemAgainAFewSecondsPastTheHold", async () => {
    const { listed, peeked } = await hiddenInTheHold();
    expect(await peeked(7_999, another)).toEqual([listed, [], []]);
    expect(await peeked(8_000, { ...another, seq: 1_251 })).toEqual([listed + 2, [], []]);
  });

  // A page loaded while the flag stands, as he comes to his desk: what it finds flagged it never had as a row, and the flag goes as he takes the
  // session up at its terminal. What a page finds at its load raises nothing, flagged or not; what comes under the flag from then on is news.
  it("whatThePageFindsFlaggedAtItsLoadIsNoNewsOnceTheFlagGoes", async () => {
    const browser = new FakeBrowser();
    browser.permission = "granted";
    browser.atPage = false;
    const b = await bench({ here: browser.here });
    await b.session.saveSettings({ ...b.session.settings.get(), notify_here: true });
    b.session.setVisible(true);
    b.session.connectionChanged("syncing", CONNECTION);
    await b.session.changed(page([...STREAM.filter((one) => one.id !== POLL), stamped(poll(), 1_001), stamped(chat(), 1_100)], { health: { ...HEALTH, session_flags: true } }));
    await settle();
    b.session.connectionChanged("live", CONNECTION);
    await b.session.changed(frame(stamped(late(0), 1_201)));
    // And one that comes in a gap of the connection, by the sync that follows it.
    const gap = later("qna:00000000c0c0", "c0c0c0c0c0c0c0c0", 0);
    for (const state of ["backoff", "syncing"] as const) b.session.connectionChanged(state, CONNECTION);
    await b.session.changed(page([stamped(gap, 1_250)], { health: { ...HEALTH, session_flags: true } }));
    b.session.connectionChanged("live", CONNECTION);
    await settle();
    expect(own(b)).toEqual([]);
    await b.session.changed(frame(back(poll(), 1_301), back(chat(), 1_302), back(late(0), 1_303), back(gap, 1_304)));
    await settle();
    expect([...own(b)].sort()).toEqual([CHAT, LATE, POLL, gap.id].sort());
    expect(browser.calls.filter((call) => call.startsWith("here:show")).sort()).toEqual(["here:show " + late(0).tag, "here:show " + gap.tag].sort());
  });

  // What he knew of and closed under the flag, answered at its terminal, is asked again once the flag has gone: that is news.
  it("whatClosedUnderTheFlagAndIsAskedAgainIsNews", async () => {
    const { b, raised } = await notifying();
    await b.session.changed(frame(stamped(poll(), 1_201), stamped(chat(), 1_202)));
    await b.session.changed(frame({ ...poll(1_203), rev: 9, stream: null, state: "resolved_elsewhere" }));
    await b.session.changed(frame(back(chat(), 1_301)));
    await settle();
    expect(raised()).toEqual([]);
    await b.session.changed(frame({ ...poll(1_302), rev: 10 }));
    await settle();
    expect(raised()).toEqual(["here:show " + poll().tag]);
  });

  it("takesTheCardOfAFlaggedItemAwayWhoeverRaisedIt", async () => {
    const { b, browser } = await notifying();
    // A push's card of an item that this page never had as a row: its first word of the item bears the stamp, and it has not closed.
    const card = { tag: late(0).tag, title: "ares-pipeline", body: "x" };
    browser.shown.set(card.tag, card as never);
    await b.session.changed(frame(stamped(late(0), 1_201)));
    await settle();
    expect(browser.calls.filter((call) => call.startsWith("here:close"))).toEqual(["here:closeTagged " + card.tag]);
  });
});

describe("the toggle on the session's own screen (J272)", () => {
  const TOGGLE = "/v1/sessions/" + IDS.andoria + "/flag", AT = "2026-11-07T22:20:05.000Z";
  // The fleet as hera serves it once her answer to the toggle stands: `flagged` moves with it.
  function fleetOf(b: Bench): { flagged: string | null; reads: () => number } {
    const now = { flagged: null as string | null, reads: () => b.f.requests.filter((request) => request.path === "/v1/fleet").length };
    scriptFleet(b.f);
    b.f.on("GET", "/v1/fleet", () => ({ status: 200, json: fleetBody("fleet-full", (raw) => {
      for (const one of raw["sessions"] as { [key: string]: unknown }[]) one["flagged_at"] = one["id"] === IDS.andoria ? now.flagged : null;
    }) }));
    return now;
  }

  it("setsItAndTakesItOffWithNoHoldAndTheFleetIsReadAgainAtOnce", async () => {
    const b = await following(), fleet = fleetOf(b);
    await b.session.fleet.show({ type: "session", id: IDS.andoria });
    const row = (): unknown[] => {
      const listed = b.session.fleet.session(IDS.andoria)!, drawn = b.session.fleet.fleetRow(listed, b.clock.now(), "UTC")!;
      return [drawn.flagged, drawn.flaggedLine];
    };
    expect(row()).toEqual([false, null]);
    for (const [on, line] of [[true, "Flagged 22:20. Kept out of the Inbox until it goes on, or you write to it in its chat."], [false, null]] as const) {
      const at = on ? AT : null, before = fleet.reads();
      b.f.on("POST", TOGGLE, () => {
        fleet.flagged = at;
        return { status: 200, json: { session_id: IDS.andoria, flagged_at: at } };
      });
      await b.session.setFlag(IDS.andoria, on);
      expect(bodiesTo(b.f, TOGGLE).at(-1), String(on)).toEqual({ flagged: on, write_id: A_WRITE_ID });
      expect([fleet.reads() - before, row(), b.session.flow.strip.get(), b.session.line.get()], String(on)).toEqual([1, [on, line], null, null]);
    }
  });

  // He flags a session from its chat; the chat is `asks`, and hera holds the flag. `before` is what he did just before.
  async function flaggedFromItsChat(before: (b: Bench) => Promise<void> = async () => undefined): Promise<{ b: Bench; fleet: { flagged: string | null; reads: () => number }; asks: Item; row: () => unknown[] }> {
    const b = await following(), fleet = fleetOf(b), asks = { ...chat(1_200), id: "chat:" + IDS.andoria, asker: { ...chat().asker, session_id: IDS.andoria } };
    await b.session.fleet.show({ type: "session", id: IDS.andoria });
    await b.session.changed(frame(asks));
    b.f.on("POST", "/v1/items/" + asks.id + "/flag", accepted(H, "flag", asks.id));
    await before(b);
    await flag(b, asks);
    return { b, fleet, asks, row: () => {
      const drawn = detailRow(b.session.fleet, IDS.andoria, b.clock.now(), "UTC")!;
      return [drawn.flagged, drawn.flaggedLine];
    } };
  }

  // The Fleet's row bears the mark from his press on; the session's own screen offered `Flag` beside it for ten seconds more, and a press there set a
  // second flag, which the strip's Undo did not take back.
  it("theSessionsOwnScreenKnowsAFlagFromHisPressOn", async () => {
    const { b, row } = await flaggedFromItsChat();
    expect([b.session.fleet.fleetRow(b.session.fleet.session(IDS.andoria)!, b.clock.now(), "UTC")!.flagged, row()]).toEqual([true, [true, null]]);
  });

  // hera has no flag to take off until the hold ends, and would set it then.
  it("unflagInsideTheHoldTakesThatFlagBackAndNoOtherWrite", async () => {
    const { b, asks, row } = await flaggedFromItsChat(async (one) => {
      one.f.on("POST", FLAG, accepted(H3, "flag", POLL));
      await flag(one);
    });
    // Another session's flag waits in its hold before this one, and he has marked an item of a third read since: the strip offers that one's Undo.
    b.f.on("POST", "/v1/items/" + MENU + "/read", accepted(H2, "read", MENU));
    await b.session.flow.write({ type: "read" }, new ItemCopies().show(sample(MENU)));
    const strip = b.session.flow.strip.get();
    b.f.on("DELETE", holdOf(H), cancelled(H, "flag", asks.id));
    b.f.on("POST", TOGGLE, { status: 200, json: { session_id: IDS.andoria, flagged_at: null } });
    await b.session.setFlag(IDS.andoria, false);
    expect([deletes(b.f), bodiesTo(b.f, TOGGLE)]).toEqual([[holdOf(H)], [{ flagged: false, write_id: A_WRITE_ID }]]);
    expect([row(), sending(b), b.session.stream.rows.map((one) => one.id).includes(asks.id)]).toEqual([[false, null], [POLL, CHAT, MENU], true]);
    expect([strip?.target, b.session.flow.strip.get()]).toEqual([MENU, strip]);
  });

  it("aSecondUnflagTakesNothingBackAgainNorOnePastTheHoldAndNorDoesFlag", async () => {
    const { b, asks } = await flaggedFromItsChat();
    b.f.on("POST", TOGGLE, { status: 200, json: { session_id: IDS.andoria, flagged_at: null } });
    const call = gate(b.f, "DELETE", holdOf(H), cancelled(H, "flag", asks.id)), going = [b.session.setFlag(IDS.andoria, false), b.session.setFlag(IDS.andoria, false)];
    expect(b.session.flow.strip.get(), "the strip offers its Undo no more").toBeNull();
    call.open();
    await Promise.all(going);
    expect([deletes(b.f), bodiesTo(b.f, TOGGLE).length]).toEqual([[holdOf(H)], 2]);
    // Fallen due, and hera's word of that not here yet; and the toggle's other way.
    const later = await flaggedFromItsChat();
    later.b.f.on("POST", TOGGLE, { status: 200, json: { session_id: IDS.andoria, flagged_at: AT } });
    await later.b.session.setFlag(IDS.andoria, true);
    await later.b.clock.advance(3_000);
    await later.b.session.setFlag(IDS.andoria, false);
    expect([deletes(later.b.f), bodiesTo(later.b.f, TOGGLE).map((body) => body["flagged"])]).toEqual([[], [true, false]]);
  });

  it("whatHeraRefusesAndACallWithNoAnswerIsSaidAndTheRowStandsAsSheHasIt", async () => {
    const b = await following(), fleet = fleetOf(b);
    await b.session.fleet.show({ type: "session", id: IDS.andoria });
    const before = fleet.reads();
    b.f.on("POST", TOGGLE, refuses(404, "session_not_listed", "Session not listed."));
    await b.session.setFlag(IDS.andoria, true);
    expect(b.session.line.get()).toBe("Session not listed.");
    b.f.on("POST", TOGGLE, { fail: true });
    await b.session.setFlag(IDS.andoria, true);
    expect([b.session.line.get(), fleet.reads()]).toEqual([b.session.offlineLine(), before]);
    expect(b.session.fleet.fleetRow(b.session.fleet.session(IDS.andoria)!, b.clock.now(), "UTC")!.flagged).toBe(false);
    expect(b.faults).toEqual([]);
  });
});

describe("Resume all and a flagged session (J272)", () => {
  const THE_FLEET = { type: "fleet" } as const;
  // Every session a Pi's at rest with its goal paused, but those in `flagged`, which stand flagged besides.
  async function paused(b: Bench, flagged: readonly string[]): Promise<string[]> {
    scriptFleet(b.f);
    b.f.on("GET", "/v1/fleet", () => ({ status: 200, json: fleetBody("fleet-full", (raw) => {
      for (const one of raw["sessions"] as { [key: string]: unknown }[])
        Object.assign(one, { tool: "pi", ...(one["status"] === "unreachable" ? {} : { status: "idle" }), goal: { state: "paused", since: "2026-11-07T22:00:00.000Z", wait: null },
          flagged_at: flagged.includes(String(one["id"])) ? "2026-11-07T22:02:00.000Z" : null });
    }) }));
    await b.session.fleet.show(THE_FLEET);
    await settle();
    return b.session.resumable().map((line) => line.id).sort();
  }

  it("leavesAFlaggedSessionOut", async () => {
    expect(await paused(await following(), [])).toContain(IDS.andoria);
    expect(await paused(await following(), [IDS.andoria])).not.toContain(IDS.andoria);
  });

  // The fleet's snapshot is read up to 10 s after the flag: a press of Resume all meanwhile sends the session he has just flagged nothing.
  it("leavesOneOutFromThePressOnBeforeTheFleetSaysSo", async () => {
    const b = await following(), all = await paused(b, []);
    const asker = { ...chat().asker, session_id: IDS.andoria }, asks = { ...chat(1_200), id: "chat:" + IDS.andoria, asker };
    expect(all).toContain(IDS.andoria);
    await b.session.changed(frame(asks));
    b.f.on("POST", "/v1/items/" + asks.id + "/flag", accepted(H, "flag", asks.id));
    await flag(b, asks);
    expect(b.session.resumable().map((line) => line.id)).not.toContain(IDS.andoria);
    // And under her stamp, the hold being over.
    await b.session.changed(change({ holds: [hold(H, "flag", asks.id, "applied")] }));
    await b.session.changed(frame(stamped(asks, 1_201)));
    expect([sending(b), b.session.resumable().map((line) => line.id).includes(IDS.andoria)]).toEqual([[], false]);
  });
});
