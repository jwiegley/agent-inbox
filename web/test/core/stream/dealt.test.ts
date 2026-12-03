// The numbers at John's own press (J100; src/core/stream/dealt.ts): hera's
// counts less the items he has dealt with on this device that those counts
// still count, each by what hera counts it as, from the press until hera's
// counts are without it by themselves, and back if the write is refused or
// undone.
import { describe, expect, it } from "vitest";
import { DealtCounts, including, without } from "../../../src/core/stream/dealt";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import type { Counts } from "../../../src/core/wire/sync";
import { fixture } from "../../support/node";

// A decoded sample, with the keys of `overrides` in place of its own.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture(name))), ...overrides };
}

const POLL = "qna:2b3b5c56de32";
const poll = item("c17-poll"), notice = item("notice-stall"), away = item("clio-menu");
const COUNTS: Counts = { unread: 11, blocking: 7, rest: 4, badge: 6, check: 1, unreachable: { clio: 2 }, questions: 7, chats: 2, notices: 2 };
const NONE = new Set<string>();
const stream = (...items: Item[]): Map<string, Item> => new Map(items.map((one) => [one.id, one]));

describe("hera's counts less one row (J100)", () => {
  it("anItemIsTakenOutOfExactlyWhatHeraCountsItAs", () => {
    // A blocking poll on a reachable host: of the unread, of its run, of the questions and of the badge.
    expect([poll.stream, poll.blocking.value, poll.asker.host]).toEqual(["blocking", true, "hera"]);
    expect(without(COUNTS, poll)).toEqual({ ...COUNTS, unread: 10, blocking: 6, questions: 6, badge: 5 });
    // A notice of the rest that is neither blocking nor time-sensitive: of the unread, of its run and of the notices, and of no badge.
    expect([notice.stream, notice.blocking.value, notice.time_sensitive.value]).toEqual(["rest", false, false]);
    expect(without(COUNTS, notice)).toEqual({ ...COUNTS, unread: 10, rest: 3, notices: 1 });
    // A time-sensitive one is of the badge too; and one to check, of the items to check.
    expect(without(COUNTS, { ...notice, time_sensitive: { value: true, how: "declared" }, state: "uncertain" })).toEqual({ ...COUNTS, unread: 10, rest: 3, notices: 1, badge: 5, check: 0 });
    // An item on an unreachable host is of its host's rows and of no badge; a host left with none is left out, as hera leaves it out.
    expect(away.asker.host).toBe("clio");
    const one = without(COUNTS, away);
    expect([one.unreachable, one.badge, one.unread]).toEqual([{ clio: 1 }, 6, 10]);
    expect(without(one, away).unreachable).toEqual({});
    // A kind this build does not know stands with the notices, and a run it does not know with the rest, as the page shows them.
    expect(without(COUNTS, { ...poll, kind: "later-kind", stream: "later-run" })).toMatchObject({ rest: 3, blocking: 7, notices: 1, questions: 7 });
  });

  it("noNumberGoesUnderNoughtAndASectionHeraSentNoNumberIsLeftOut", () => {
    const bare: Counts = { unread: 0, blocking: 0, rest: 0, badge: 0, check: 0, unreachable: {} };
    expect(without(bare, poll)).toEqual(bare);
    expect("questions" in without(bare, poll)).toBe(false);
  });
});

describe("the items taken out of hera's counts (J100)", () => {
  it("theCountsChangeAtThePressAndStayChangedUntilHerasOwnAreWithoutTheItem", () => {
    const dealt = new DealtCounts();
    dealt.note(NONE, stream(poll, notice), false);
    expect(dealt.of(COUNTS), "with nothing dealt with, hera's own numbers, the very value").toBe(COUNTS);
    expect(dealt.of(null)).toBeNull();
    // His press: the write has the item, which is in the stream still.
    dealt.note(new Set([POLL]), stream(poll, notice), false);
    const atPress = dealt.of(COUNTS);
    expect(atPress).toEqual({ ...COUNTS, unread: 10, blocking: 6, questions: 6, badge: 5 });
    expect(dealt.of(COUNTS), "the same numbers under the same items read as the same value").toBe(atPress);
    // hera's event of the item comes first: it is out of the stream, under counts that still count it. The number does not go back up.
    dealt.note(new Set([POLL]), stream(notice), false);
    expect(dealt.of(COUNTS)).toEqual(atPress);
    // The mark lifts before hera's counts have come: still no going back.
    dealt.note(NONE, stream(notice), false);
    expect(dealt.of(COUNTS)).toEqual(atPress);
    // hera's counts come, without the item by themselves: they are shown as they are, and nothing is taken out twice.
    const heras: Counts = { ...COUNTS, unread: 10, blocking: 6, questions: 6, badge: 5 };
    dealt.note(NONE, stream(notice), true);
    expect(dealt.of(heras)).toBe(heras);
  });

  it("aRefusedOrUndoneWritePutsTheItemBack", () => {
    const dealt = new DealtCounts();
    dealt.note(NONE, stream(poll), false);
    dealt.note(new Set([POLL]), stream(poll), false);
    expect(dealt.of(COUNTS)?.unread).toBe(10);
    // hera's counts heard meanwhile, the item in the stream still: it stays out, for they still count it.
    dealt.note(new Set([POLL]), stream(poll), true);
    expect(dealt.of(COUNTS)?.unread).toBe(10);
    // hera refuses: the mark lifts with the item in the stream.
    dealt.note(NONE, stream(poll), false);
    expect(dealt.of(COUNTS)).toBe(COUNTS);
  });

  it("anItemThatComesBackUnderAWriteStillMarkedIsNotTakenOutAgain", () => {
    const dealt = new DealtCounts();
    dealt.note(NONE, stream(poll), false);
    // Answered, held by hera, and hera's counts are without it.
    dealt.note(new Set([POLL]), stream(poll), false);
    dealt.note(new Set([POLL]), stream(), true);
    const heras: Counts = { ...COUNTS, unread: 10, blocking: 6, questions: 6, badge: 5 };
    expect(dealt.of(heras)).toBe(heras);
    // His Undo: hera gives the item back, the write's mark still on it for a moment, under the counts that do not
    // count it yet. Nothing is taken out of them; the item is put into them, so that the numbers are with its row.
    dealt.note(new Set([POLL]), stream(poll), false);
    expect(dealt.of(heras), "the row is back, and the numbers with it").toEqual(COUNTS);
    // The mark lifts, and nothing changes; hera's counts come, with the item by themselves, and are shown as they are.
    dealt.note(NONE, stream(poll), false);
    expect(dealt.of(heras)).toEqual(COUNTS);
    dealt.note(NONE, stream(poll), true);
    expect(dealt.of(COUNTS)).toBe(COUNTS);
  });

  it("anItemHeraGivesBackIsInTheNumbersWithItsRowUntilHerasOwnAreHeard", () => {
    const heras: Counts = { ...COUNTS, unread: 10, blocking: 6, questions: 6, badge: 5 };
    const held = (): DealtCounts => {
      const dealt = new DealtCounts();
      dealt.note(NONE, stream(poll, notice), false);
      dealt.note(new Set([POLL]), stream(poll, notice), false);
      dealt.note(NONE, stream(notice), true);
      return dealt;
    };
    // The item's event comes first, as hera sends it: in the stream again, under numbers that are without it.
    const dealt = held();
    expect(dealt.of(heras)).toBe(heras);
    dealt.note(NONE, stream(poll, notice), false);
    const back = dealt.of(heras);
    expect(back).toEqual(COUNTS);
    expect(dealt.of(heras), "the same numbers under the same items read as the same value").toBe(back);
    // He answers it again before hera's numbers have come: out at his press, and hera's own once they come without it.
    dealt.note(new Set([POLL]), stream(poll, notice), false);
    expect(dealt.of(heras)).toEqual(heras);
    dealt.note(new Set([POLL]), stream(poll, notice), true);
    expect(dealt.of(COUNTS), "hera's numbers with the item, less the item he answered").toEqual(heras);
    // Or the item's event takes it out before any numbers have come: the numbers heard last are without it, and are shown as they are.
    const again = held();
    again.note(NONE, stream(poll, notice), false);
    again.note(new Set([POLL]), stream(poll, notice), false);
    again.note(new Set([POLL]), stream(notice), false);
    expect(again.of(heras)).toEqual(heras);
    again.note(NONE, stream(notice), true);
    expect(again.of(heras)).toBe(heras);
    // Given back and gone again before hera's numbers came: the numbers are as hera sent them, and a second return is put in again.
    const twice = held();
    twice.note(NONE, stream(poll, notice), false);
    twice.note(NONE, stream(notice), false);
    expect(twice.of(heras)).toBe(heras);
    twice.note(NONE, stream(poll, notice), false);
    expect(twice.of(heras)).toEqual(COUNTS);
    // An item that came with hera's own numbers is put into nothing: they count it already.
    const whole = held();
    whole.note(NONE, stream(poll, notice), true);
    expect(whole.of(COUNTS)).toBe(COUNTS);
    // And an item this device never took out is no part of this: an arrival's numbers are hera's alone.
    const fresh = new DealtCounts();
    fresh.note(NONE, stream(notice), true);
    fresh.note(NONE, stream(poll, notice), false);
    expect(fresh.of(heras)).toBe(heras);
  });

  it("anItemIsPutIntoExactlyWhatHeraCountsItAs", () => {
    expect(including(without(COUNTS, poll), poll)).toEqual(COUNTS);
    expect(including(without(COUNTS, notice), notice)).toEqual(COUNTS);
    const checked = { ...notice, time_sensitive: { value: true, how: "declared" }, state: "uncertain" };
    expect(including(without(COUNTS, checked), checked)).toEqual(COUNTS);
    // On a host hera lists as unreachable, of that host's rows and of no badge.
    const one = including(COUNTS, away);
    expect([one.unreachable, one.badge, one.unread]).toEqual([{ clio: 3 }, 6, 12]);
    // A section hera sent no number is left out.
    const bare: Counts = { unread: 0, blocking: 0, rest: 0, badge: 0, check: 0, unreachable: {} };
    expect(including(bare, poll)).toEqual({ ...bare, unread: 1, blocking: 1, badge: 1 });
  });

  it("anAnswerQueuedAtAnEarlierVisitIsOutOfTheCountsFromTheFirstNoting", () => {
    const dealt = new DealtCounts();
    dealt.note(new Set([POLL]), stream(poll, notice), false);
    expect(dealt.of(COUNTS)?.questions).toBe(6);
    // Two at once: each is taken out.
    dealt.note(new Set([POLL, notice.id]), stream(poll, notice), false);
    expect(dealt.of(COUNTS)).toEqual({ ...COUNTS, unread: 9, blocking: 6, rest: 3, questions: 6, notices: 1, badge: 5 });
  });
});
