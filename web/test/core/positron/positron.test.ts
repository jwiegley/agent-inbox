// Positron text in memory only (C1.6, C3.2; the design's section 8): the
// copies the cache keeps and the epoch that drops a late reply, which rows
// fetch their text and when, and the purge after ten idle minutes. Four
// groups of tests.
//
// The first is the plan's own two cases. The second and the third are
// PositronTests.swift's two on the cache and the pace and the 18 of
// PositronContractTests.swift, translated, each under its Swift name: the
// Swift's fixture stream is the sample stream-basic, each of its events read
// by decodeEvent as a sync serves it; a moment is a number of milliseconds
// where the Swift has a Date, so its `t + 0.5` is `T0 + 500`; a dictionary is
// a Map and a Set a Set; the Swift's `PositronMerge.display` is
// `mergeDisplay`, its `RowPresentation.make` is `presentRow`, and its
// `failed(_:)` with no error is `failed` with a call that was lost, which
// holds nothing but the pace. Where the Swift's gateway is its fake, hera's
// two item reads are scripted with the copies. The last group is this
// client's own.
import { describe, expect, it } from "vitest";
import { digestDocument, digestOfItem } from "../../../src/core/digest";
import { GatewayClient, GatewayError } from "../../../src/core/net/client";
import { IDS_LIMIT, readItem, readItems } from "../../../src/core/net/endpoints";
import { mergeDisplay } from "../../../src/core/positron/merge";
import { IDLE_PURGE_MS, IdlePurge } from "../../../src/core/positron/purge";
import { PositronRowFetch, ROW_FETCH_LIMIT, ROW_FETCH_PACE_MS, VisibleFetch } from "../../../src/core/positron/rowFetch";
import type { FetchRequest } from "../../../src/core/positron/rowFetch";
import { PositronTextCache } from "../../../src/core/positron/textCache";
import { NO_MARKS } from "../../../src/core/stream/local";
import { presentRow } from "../../../src/core/stream/row";
import type { RowPresentation } from "../../../src/core/stream/row";
import { rowActions, rowKeyAnswer } from "../../../src/core/stream/rowActions";
import { decodeEvent } from "../../../src/core/wire/events";
import { decodeItem, withheldForm } from "../../../src/core/wire/item";
import type { Item, ItemOption } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { decodeRefusal } from "../../../src/core/wire/refusal";
import { TestClock } from "../../support/clock";
import { GENERATOR_B64URL, T0, scalarOneKey } from "../../support/keys";
import { fixture } from "../../support/node";
import { itemEvent } from "../../support/pages";
import { ScriptedFetch } from "../../support/scriptedFetch";

// T0 is 2026-11-07T22:20:05Z, the Swift tests' `t`.
const LA = "America/Los_Angeles";
const ORIGIN = "http://127.0.0.1:7444";

// A decoded sample, with the keys of `overrides` in place of its own.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture(name))), ...overrides };
}

// The sample stream-basic's items as a sync serves them, in the order of its
// events: each event's sample with the event's seq as its own and no context
// (Fixtures.streamBasicItems).
const FIXTURES: Item[] = (parseJson(fixture("stream-basic")) as { events: { seq: number; item: string }[] }).events.map((entry) => {
  const event = decodeEvent(parseJson(JSON.stringify(itemEvent(entry.seq, entry.item, { context: null }))));
  if (event.payload.type !== "item") throw new Error("the sample " + entry.item + " did not read as an item");
  return event.payload.item;
});

const POSITRON = "qna:7d0e4b1c9a2f", ANSWERED = "qna:e1e2e3e4e5e6";
const ASK = "Retry the shard on gpu-7?", CONTEXT = "Shard 12 failed twice.";

// The item `id` of stream-basic, with the keys of `overrides` in place of its own.
function sample(id: string, overrides: Partial<Item> = {}): Item {
  const found = FIXTURES.find((one) => one.id === id);
  if (found === undefined) throw new Error("stream-basic has no item " + id);
  return { ...structuredClone(found), ...overrides };
}

// The id the Swift's `String(format: "%012x", n)` gives an item: `n` in 12 hex digits.
const idOf = (n: number): string => "qna:" + n.toString(16).padStart(12, "0");

// `ares-pipeline`'s routine poll, the first of stream-basic: a personal item, whose text hera never withholds (C1.6).
const personal = (): Item => {
  const first = FIXTURES[0];
  if (first === undefined) throw new Error("stream-basic has no item");
  return structuredClone(first);
};

// The row of `of` (presentRow), with no marks of the device's own.
const row = (of: Item): RowPresentation => presentRow(of, NO_MARKS, T0, LA);

// What a fetch gives `failed` when no reply came: a call that was lost.
const lost = (): GatewayError => new GatewayError("transport");

// The ids of a fetch, or null when none is due.
const idsOf = (request: FetchRequest | null): string[] | null => (request === null ? null : request.ids);

// The fetch that is due, which the test goes on with; a test that expects one and gets none fails here.
function begun(request: FetchRequest | null): FetchRequest {
  if (request === null) throw new Error("no fetch was due");
  return request;
}

// The item the test goes on with; a test that finds none fails here (the Swift's `try #require`).
function required(found: Item | undefined): Item {
  if (found === undefined) throw new Error("stream-basic has no such item");
  return found;
}

describe("Positron text in memory: the plan's own cases", () => {
  // The Positron poll once its text is fetched, as Task 18 has it: the sample
  // `c17-positron` with the text set of the sample `positron-text`.
  const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
  const withheld = item("c17-positron");
  const fetched: Item = { ...withheld, withheld: false, ask: text.ask, options: text.options, asker: { ...withheld.asker, title: text.title } };

  // Review Focus 4.
  it("aCopyFromAFetchBegunBeforeAPurgeIsDropped", () => {
    const cache = new PositronTextCache(), before = cache.epoch;
    cache.purge();
    cache.store([fetched], before);                                  // the reply came back after the page was hidden
    expect([cache.count, cache.item(fetched.id)]).toEqual([0, null]);
    cache.store([fetched, item("c17-poll"), item("c17-positron")], cache.epoch);
    expect([cache.count, cache.item(fetched.id)!.ask]).toEqual([1, "Retry the shard on gpu-7?"]);   // a personal item and a withheld snapshot are passed over
    cache.purge();
    expect(cache.count).toBe(0);
  });

  it("tenIdleMinutesPurgeOnce", () => {
    const idle = new IdlePurge(T0);
    expect([idle.due(T0 + IDLE_PURGE_MS - 1), idle.due(T0 + IDLE_PURGE_MS), idle.due(T0 + IDLE_PURGE_MS + 5_000)]).toEqual([false, true, false]);
    idle.noteInput(T0 + IDLE_PURGE_MS + 6_000);
    expect([idle.due(T0 + 2 * IDLE_PURGE_MS + 5_999), idle.due(T0 + 2 * IDLE_PURGE_MS + 6_000)]).toEqual([false, true]);
  });
});

describe("PositronTests.swift", () => {
  // stream-basic's Positron poll under the id that ends in `n`, withheld or, with its ask, not.
  function positron(n: number, withheld = true): Item {
    return sample(POSITRON, withheld ? { id: idOf(n) } : { id: idOf(n), withheld: false, ask: ASK });
  }

  it("keepsOnlyFetchedPositronCopies", () => {
    const cache = new PositronTextCache();
    cache.store([positron(1, false), positron(2), personal()], cache.epoch);
    expect(cache.count).toBe(1);
    expect(cache.item("qna:000000000001")?.ask).toBe("Retry the shard on gpu-7?");
    cache.purge();
    expect(cache.count).toBe(0);
  });

  it("fetchesVisibleRowsInPacedBatches", () => {
    const f = new VisibleFetch();
    const visible = [...Array.from({ length: 60 }, (_, i) => positron(i + 1)), personal()];
    const firstFifty = new Set(visible.slice(0, 50).map((one) => one.id));
    expect(f.due(visible, new Set(), T0)?.length).toBe(50);
    expect(f.due(visible, new Set(), T0 + 500)).toBeNull();
    // M9: the pace is 2 s (this was a second on).
    expect(f.due(visible, firstFifty, T0 + 1_000)).toBeNull();
    expect(f.due(visible, firstFifty, T0 + 2_000)?.length).toBe(10);
  });
});

describe("PositronContractTests.swift", () => {
  const OPTIONS: ItemOption[] = [
    { key: "1", label: "Retry", description: null, recommended: true, enabled: true, disabled_reason: null },
    { key: "2", label: "Skip", description: null, recommended: false, enabled: true, disabled_reason: null },
  ];

  // A Positron poll as a sync serves it, its text set withheld (C1.6):
  // stream-basic's, under an id of its own that ends in `n` (12 hex), at `rev`.
  function withheld(n: number, rev = 1): Item {
    return sample(POSITRON, { id: idOf(n), rev });
  }

  // The same poll as `GET /v1/items?ids=` returns it (C3.2): not withheld,
  // with positron-text's title and options, saying `ask`, and no context.
  function fetched(n: number, rev = 1, ask = ASK): Item {
    const from = withheld(n, rev);
    return { ...from, withheld: false, asker: { ...from.asker, title: "pos-train" }, ask, options: structuredClone(OPTIONS) };
  }

  // stream-basic's answered poll, out of the stream.
  const answered = (): Item => sample(ANSWERED);

  // The copies of a row fetch by id, as the screen holds them.
  const copiesOf = (...copies: Item[]): Map<string, Item> => new Map(copies.map((copy) => [copy.id, copy]));

  // The cache

  it("theCacheKeepsOnlyPositronCopiesThatCameWithTheirText", () => {
    const cache = new PositronTextCache();
    const whole: Item = { ...fetched(1), context: CONTEXT };
    const passedOver = [withheld(2), personal(), withheldForm(answered())];
    cache.store([...passedOver, whole], cache.epoch);
    expect(cache.count).toBe(1);
    expect(cache.item(whole.id)).toEqual(whole);
    for (const one of passedOver) expect(cache.item(one.id), one.id).toBeNull();
    expect(cache.item("qna:ffffffffffff")).toBeNull();
  });

  it("aCopyGivesWayOnlyToOneOfAtLeastItsRev", () => {
    const cache = new PositronTextCache();
    const id = "qna:000000000001";
    cache.store([fetched(1, 2, "second")], cache.epoch);
    cache.store([fetched(1, 1, "first")], cache.epoch);
    expect(cache.item(id)?.ask).toBe("second");
    cache.store([fetched(1, 3, "third")], cache.epoch);
    expect(cache.item(id)?.ask).toBe("third");
    const whole: Item = { ...fetched(1, 3, "third"), context: CONTEXT };
    cache.store([whole], cache.epoch);
    expect(cache.item(id)).toEqual(whole);
    cache.store([fetched(1, 3, "third")], cache.epoch);
    expect(cache.item(id)).toEqual(whole);
    cache.store([fetched(1, 5, "fifth"), fetched(1, 4, "fourth")], cache.epoch);
    expect(cache.item(id)?.ask).toBe("fifth");
    expect(cache.count).toBe(1);
  });

  it("aRowsCopyLeavesTheContextOfAWholeCopyOfTheSameRev", () => {
    const id = "qna:000000000001";
    const whole: Item = { ...fetched(1, 3), context: CONTEXT };
    const rowCopy = fetched(1, 3);
    const cache = new PositronTextCache();
    cache.store([whole], cache.epoch);
    cache.store([rowCopy], cache.epoch);
    expect(cache.item(id)).toEqual(whole);
    const held = cache.item(id);
    expect(mergeDisplay(withheld(1, 3), held).context).toBe("Shard 12 failed twice.");
    for (const order of [[whole, rowCopy], [rowCopy, whole]]) {
      const fresh = new PositronTextCache();
      fresh.store(order, fresh.epoch);
      expect(fresh.item(id), order.map((one) => one.context ?? "no context").join(", ")).toEqual(whole);
    }

    const changed = fetched(1, 4, "Retry the shard on gpu-8?");
    cache.store([changed], cache.epoch);
    expect(cache.item(id)).toEqual(changed);
    const changedWhole: Item = { ...changed, context: "Shard 12 failed three times." };
    cache.store([changedWhole, changed, whole], cache.epoch);
    expect(cache.item(id)).toEqual(changedWhole);
    expect(cache.count).toBe(1);
  });

  it("purgingDropsEveryCopyAndTheCacheFillsAgain", () => {
    const cache = new PositronTextCache();
    cache.purge();
    expect(cache.count).toBe(0);
    cache.store([1, 2, 3].map((n) => fetched(n)), cache.epoch);
    cache.store([], cache.epoch);
    expect(cache.count).toBe(3);
    cache.purge();
    expect(cache.count).toBe(0);
    for (const n of [1, 2, 3]) expect(cache.item(fetched(n).id), String(n)).toBeNull();
    cache.store([fetched(2)], cache.epoch);
    expect(cache.count).toBe(1);
    expect(cache.item("qna:000000000002")).toEqual(fetched(2));
  });

  it("aCopyFromAFetchBegunBeforeAPurgeIsDropped", () => {
    const cache = new PositronTextCache();
    const first = cache.epoch;
    cache.purge();
    const second = cache.epoch;
    expect(second).not.toBe(first);
    cache.store([fetched(1)], first);
    expect(cache.count).toBe(0);
    expect(cache.item(fetched(1).id)).toBeNull();
    cache.store([fetched(1)], second);
    expect(cache.count).toBe(1);
    const held = cache.epoch;
    cache.purge();
    cache.store([fetched(2)], held);
    expect(cache.count).toBe(0);
    cache.store([fetched(2)], cache.epoch);
    expect(cache.item(fetched(2).id)).toEqual(fetched(2));
  });

  // The fetch for the rows on screen

  it("aFetchNamesTheVisiblePositronItemsStillWithheld", () => {
    const f = new VisibleFetch();
    const visible = [personal(), withheld(4), fetched(1), withheldForm(answered()), withheld(3), withheld(2)];
    expect(f.due(visible, new Set(["qna:000000000003"]), T0)).toEqual(["qna:000000000004", "qna:000000000002"]);
  });

  it("theFirstFetchGoesAtOnce", () => {
    // The Swift's `t`, 1970, Date.distantPast (the year 1) and Date.distantFuture (the year 4001).
    for (const now of [T0, 0, -62_135_596_800_000, 64_092_211_200_000]) {
      const f = new VisibleFetch();
      expect(f.due([withheld(1)], new Set(), now), String(now)).toEqual(["qna:000000000001"]);
    }
  });

  it("aFetchNamesAtMostFiftyIds", () => {
    const rowsOf = (shown: number): Item[] => Array.from({ length: shown }, (_, i) => withheld(i + 1));
    for (const [shown, named] of [[1, 1], [49, 49], [50, 50], [51, 50], [120, 50]] as const) {
      const f = new VisibleFetch();
      const visible = rowsOf(shown);
      expect(f.due(visible, new Set(), T0), String(shown) + " rows").toEqual(visible.slice(0, named).map((one) => one.id));
    }
    const f = new VisibleFetch();
    const visible = rowsOf(51);
    expect(f.due(visible, new Set(), T0)?.length).toBe(50);
    expect(f.due(visible, new Set(visible.slice(0, 50).map((one) => one.id)), T0 + 2_000)).toEqual(["qna:000000000033"]);
  });

  it("theRowsFetchAtMostOnceEveryTwoSeconds", () => {
    const f = new VisibleFetch(), none = new Set<string>();
    expect(f.due([withheld(1)], none, T0)).toEqual(["qna:000000000001"]);
    expect(f.due([withheld(2)], none, T0 + 1_000)).toBeNull();
    expect(f.due([withheld(2)], none, T0 + 1_999)).toBeNull();
    expect(f.due([withheld(2)], none, T0 + 2_000)).toEqual(["qna:000000000002"]);
    expect(f.due([withheld(3)], none, T0 + 3_000)).toBeNull();
    expect(f.due([withheld(3)], none, T0 + 4_000)).toEqual(["qna:000000000003"]);
  });

  it("aRateLimitedFetchWaitsItsRetryAfter", () => {
    const refusal = (status: number, retryAfter: string): GatewayError => new GatewayError("refused", status, decodeRefusal(parseJson(
      '{"error": {"code": "rate_limited", "reason": "Too many requests: wait 7 s.", "args": {}, "retry_after_s": ' + retryAfter + "}}")));
    const f = new PositronRowFetch(), none = new Map<string, Item>();
    const first = begun(f.due([withheld(1)], none, T0));
    f.failed(first, refusal(429, "7"), T0 + 500);
    expect(f.due([withheld(1)], none, T0 + 2_000)).toBeNull();
    expect(f.due([withheld(1)], none, T0 + 7_400)).toBeNull();
    const second = begun(f.due([withheld(1)], none, T0 + 7_500));
    expect(second.ids).toEqual(["qna:000000000001"]);
    f.failed(second, new GatewayError("transport"), T0 + 8_000);
    expect(idsOf(f.due([withheld(1)], none, T0 + 9_500))).toEqual(["qna:000000000001"]);
  });

  it("nothingToFetchStartsNoSecond", () => {
    const f = new VisibleFetch();
    expect(f.due([personal(), fetched(1)], new Set(), T0)).toBeNull();
    expect(f.due([withheld(2)], new Set(["qna:000000000002"]), T0 + 100)).toBeNull();
    expect(f.due([], new Set(), T0 + 200)).toBeNull();
    expect(f.due([withheld(2)], new Set(), T0 + 300)).toEqual(["qna:000000000002"]);
  });

  it("aClockSetBackHoldsTheFetchesForUnderFourSeconds", () => {
    const f = new VisibleFetch(), none = new Set<string>();
    expect(f.due([withheld(1)], none, T0)).toEqual(["qna:000000000001"]);
    expect(f.due([withheld(2)], none, T0 - 1_000)).toBeNull();
    expect(f.due([withheld(2)], none, T0 + 1_900)).toBeNull();
    expect(f.due([withheld(2)], none, T0 - 2_000)).toEqual(["qna:000000000002"]);
    expect(f.due([withheld(3)], none, T0 - 3_600_000)).toEqual(["qna:000000000003"]);
    expect(f.due([withheld(4)], none, T0 - 3_599_000)).toBeNull();
    expect(f.due([withheld(4)], none, T0 - 3_598_000)).toEqual(["qna:000000000004"]);
  });

  // The stream rows' fetches

  it("anItemIsOnScreenUntilTheLastOfItsRowsHasGone", () => {
    const f = new PositronRowFetch();
    f.appeared("qna:000000000001");
    f.appeared("qna:000000000001");
    f.disappeared("qna:000000000001");
    expect(f.visible).toEqual(new Set(["qna:000000000001"]));
    f.disappeared("qna:000000000001");
    f.disappeared("qna:000000000001");
    expect(f.visible.size).toBe(0);
    f.disappeared("qna:000000000002");
    f.appeared("qna:000000000001");
    f.appeared("qna:000000000002");
    expect(f.visible).toEqual(new Set(["qna:000000000001", "qna:000000000002"]));
  });

  it("aFetchNamesTheRowsWithheldItemsTopFirstAndOnce", () => {
    const f = new PositronRowFetch(), none = new Map<string, Item>();
    const current = copiesOf(fetched(1));
    expect(f.due([personal(), withheld(1)], current, T0)).toBeNull();
    const request = begun(f.due([withheld(3), personal(), withheld(1), withheld(2)], current, T0));
    expect([request.ids, f.isCurrent(request)]).toEqual([["qna:000000000003", "qna:000000000002"], true]);
    expect(request.revs).toEqual(new Map([["qna:000000000003", 1], ["qna:000000000002", 1]]));
    // M9: the pace is 2 s (these steps were a second).
    expect(f.due([withheld(3), withheld(2)], none, T0 + 2_000)).toBeNull();
    expect(idsOf(f.due([withheld(3), withheld(2), withheld(4)], none, T0 + 2_000))).toEqual(["qna:000000000004"]);
    f.failed(request, lost(), T0 + 2_000);
    expect(f.due([withheld(3), withheld(2)], none, T0 + 3_000), "the pace").toBeNull();
    expect(idsOf(f.due([withheld(3), withheld(2), withheld(4)], none, T0 + 4_000))).toEqual(["qna:000000000003", "qna:000000000002"]);
  });

  it("whatAReplyLeavesOutIsSettledAtItsRev", () => {
    const f = new PositronRowFetch();
    const rows = [withheld(1), withheld(2, 3), withheld(3)];
    const request = begun(f.due(rows, new Map(), T0));
    const copies = f.received(request, copiesOf(fetched(1), fetched(2, 2)));
    expect(copies).toEqual(copiesOf(fetched(1)));
    expect(f.due(rows, copies, T0 + 1_000)).toBeNull();
    expect(f.due(rows, copies, T0 + 60_000)).toBeNull();
    const moved = begun(f.due([withheld(1, 2), withheld(2, 4), withheld(3)], copies, T0 + 60_000));
    expect(moved.ids).toEqual(["qna:000000000001", "qna:000000000002"]);
  });

  it("aFetchBegunBeforeTheAppLeftTheFrontShowsNothing", () => {
    const f = new PositronRowFetch(), none = new Map<string, Item>();
    f.appeared("qna:000000000001");
    const settling = begun(f.due([withheld(2)], none, T0));
    expect(f.received(settling, none).size).toBe(0);
    // M9: the pace is 2 s (these steps were a second).
    const request = begun(f.due([withheld(1), withheld(2)], none, T0 + 2_000));
    expect(request.ids).toEqual(["qna:000000000001"]);
    f.forget();
    expect([f.isCurrent(request), f.received(request, copiesOf(fetched(1))).size]).toEqual([false, 0]);
    expect(f.visible).toEqual(new Set(["qna:000000000001"]));
    const later = begun(f.due([withheld(1), withheld(2)], none, T0 + 4_000));
    expect(later.ids).toEqual(["qna:000000000001", "qna:000000000002"]);
    f.failed(request, lost(), T0 + 4_000);
    expect(f.due([withheld(1), withheld(2)], none, T0 + 6_000)).toBeNull();
    expect(f.received(later, copiesOf(fetched(1)))).toEqual(copiesOf(fetched(1)));
  });

  // The copy a row shows

  it("aRowShowsTheCopyInMemoryOnlyWhileItIsCurrent", () => {
    const stored = withheld(1, 3);
    expect(mergeDisplay(stored, null)).toEqual(stored);
    expect(mergeDisplay(stored, fetched(1, 2))).toEqual(stored);
    expect(mergeDisplay(stored, fetched(1, 3))).toEqual(fetched(1, 3));
    expect(mergeDisplay(stored, fetched(1, 4))).toEqual(fetched(1, 4));
    const changed = mergeDisplay(stored, fetched(1, 2));
    const current = mergeDisplay(stored, fetched(1, 3));
    expect([row(changed).title, row(changed).line]).toEqual(["Positron item", null]);
    expect(digestDocument(changed)).toBeNull();
    expect([row(current).title, row(current).line]).toEqual(["pos-train", "Retry the shard on gpu-7?"]);
    expect(digestDocument(current)).not.toBeNull();
  });

  // The fix wave's ruling R2 (the review's S5). A snapshot the session marked
  // as superseded keeps its `rev`, so the row's copy of that `rev` would hide
  // the mark, and the row would be answered as the version before: the row
  // shows the marked snapshot, which reads `Positron item` and takes no
  // answer, until a copy above it or a snapshot that can be read comes. The
  // copy held still counts as loaded, so the rows do not ask for it each
  // second. This client's own test, here for the block's helpers.
  it("aRowShowsASupersededSnapshotOverTheCopyOfItsRev", () => {
    const marked = { ...withheld(1, 3), superseded: true };
    expect(mergeDisplay(marked, fetched(1, 3))).toBe(marked);
    expect(mergeDisplay(marked, fetched(1, 2))).toBe(marked);
    expect(mergeDisplay(marked, fetched(1, 4))).toEqual(fetched(1, 4));
    const shown = mergeDisplay(marked, fetched(1, 3));
    expect([row(shown).title, row(shown).line, row(shown).marks.some((mark) => mark.kind === "needsPane")]).toEqual(["Positron item", null, true]);
    // A routine copy of that `rev` answers from its row while the snapshot is unmarked, and not under the mark.
    const routine: Item = { ...fetched(1, 3), risk: { ...fetched(1, 3).risk, level: "routine" } };
    const digit = { type: "choose", index: 0 } as const;
    expect(rowKeyAnswer(mergeDisplay(withheld(1, 3), routine), NO_MARKS, false, digit)).toBe("1");
    expect(rowActions(mergeDisplay(withheld(1, 3), routine), NO_MARKS, true, false).leading[0]?.type).toBe("answer");
    expect(rowKeyAnswer(mergeDisplay(marked, routine), NO_MARKS, false, digit)).toBeNull();
    expect(rowActions(mergeDisplay(marked, routine), NO_MARKS, true, false).leading).toEqual([{ type: "open" }]);
    const f = new PositronRowFetch();
    f.appeared(idOf(1));
    expect(f.due([marked], copiesOf(fetched(1, 3)), T0)).toBeNull();
    expect(idsOf(f.due([marked], copiesOf(fetched(1, 2)), T0))).toEqual([idOf(1)]);
  });

  // From hera to the row

  it("heraFillsTheCacheAndTheRowsReadTheirText", async () => {
    const clock = new TestClock(), f = new ScriptedFetch();
    const identity = { deviceId: "7c1e2b9a40d3", privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
    const client = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout });
    const cache = new PositronTextCache();
    const fetch = new VisibleFetch();
    const rows = FIXTURES.filter((one) => one.stream !== null);
    const stored = required(rows.find((one) => one.positron));
    const poll = personal();
    // hera's two item reads (C3.2): the rows' read answers each id it is asked
    // for with the item and its text set, and no context; the read of the one
    // item answers with its context too.
    const rowCopy: Item = { ...stored, withheld: false, asker: { ...stored.asker, title: "pos-train" }, ask: ASK, options: structuredClone(OPTIONS) };
    const served = new Map<string, Item>([[stored.id, rowCopy], [poll.id, poll]]);
    f.on("GET", "/v1/items", (request) => ({ status: 200, json: { items: request.query.slice("ids=".length).split(",").map((id) => served.get(id)) } }));
    f.on("GET", "/v1/items/" + stored.id, { status: 200, json: { item: { ...rowCopy, context: CONTEXT } } });
    const read = (items: readonly (Item | null)[]): Item[] => items.filter((one): one is Item => one !== null);

    const ids = fetch.due(rows, new Set(), clock.now());
    expect(ids).toEqual([stored.id]);
    // Each fetch carries the cache's epoch from when it begins.
    const rowsBegan = cache.epoch;
    const page = await client.call(readItems([...(ids ?? []), poll.id]));
    expect(f.requests[0]?.query).toBe("ids=" + stored.id + "," + poll.id);
    expect(page.items.length).toBe(2);
    cache.store(read(page.items), rowsBegan);
    expect(cache.count).toBe(1);
    const copy = cache.item(stored.id);
    const shown = mergeDisplay(stored, copy);
    expect([row(shown).title, row(shown).line]).toEqual(["pos-train", "Retry the shard on gpu-7?"]);
    expect(await digestOfItem(shown)).toBe(stored.display_digest);
    expect(fetch.due(rows.map((one) => (one.id === stored.id ? shown : one)), new Set(), clock.now() + 1_000)).toBeNull();

    const openingBegan = cache.epoch;
    const whole = (await client.call(readItem(stored.id))).item;
    cache.store([whole], openingBegan);
    expect(cache.item(stored.id)?.context).toBe("Shard 12 failed twice.");
    const lateBegan = cache.epoch;
    const late = await client.call(readItems(ids ?? []));
    expect(read(late.items).map((one) => one.rev)).toEqual([whole.rev]);
    cache.store(read(late.items), lateBegan);
    expect(cache.item(stored.id)).toEqual(whole);

    cache.purge();
    const purged = cache.item(stored.id);
    expect(row(mergeDisplay(stored, purged)).title).toBe("Positron item");
    await clock.advance(2_000);
    expect(fetch.due(rows, new Set(), clock.now())).toEqual([stored.id]);
  });
});

describe("Positron text in memory: this client's own", () => {
  const withheld = (n: number): Item => sample(POSITRON, { id: idOf(n) });

  // The residual round's C5: hera holds a later version of one item, which
  // could not be read. The cache lets go of that item's copy alone, in the
  // epoch it is in, and the rows may ask for the item again though a reply
  // had settled it at its `rev`.
  it("oneItemsCopyIsDroppedAndItsRowAskedForAgain", () => {
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
    const copy = (n: number): Item => ({ ...withheld(n), withheld: false, ask: text.ask, options: text.options });
    const cache = new PositronTextCache(), epoch = cache.epoch;
    cache.store([copy(1), copy(2)], epoch);
    cache.drop(idOf(1));
    cache.drop(idOf(9));
    expect([cache.item(idOf(1)), cache.item(idOf(2)), cache.count, cache.epoch]).toEqual([null, copy(2), 1, epoch]);
    cache.store([copy(1)], epoch);
    expect(cache.count).toBe(2);

    const f = new PositronRowFetch(), none = new Map<string, Item>();
    const rows = [withheld(1), withheld(2)];
    expect(f.received(begun(f.due(rows, none, T0)), none).size).toBe(0);
    expect(f.due(rows, none, T0 + 60_000), "both are settled at their rev").toBeNull();
    f.unsettle(idOf(1));
    expect(begun(f.due(rows, none, T0 + 60_000)).ids).toEqual([idOf(1)]);
  });
  const refused = (status: number, retryAfter: number | null): GatewayError =>
    new GatewayError("refused", status, { error: { code: "rate_limited", reason: "Too many requests: wait 7 s.", args: {}, retry_after_s: retryAfter }, winner: null, receipt: null });

  // At one `rev` the copy that came last stands, a whole copy over a whole
  // one and a row's over a row's: only a row's copy over a whole one is
  // passed over.
  it("atOneRevTheLaterCopyStandsButForARowsOverAWholeOne", () => {
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
    const rowCopy = (): Item => ({ ...withheld(1), withheld: false, ask: text.ask, options: text.options });
    const cache = new PositronTextCache();
    const first = rowCopy(), second = rowCopy();
    cache.store([first], cache.epoch);
    cache.store([second], cache.epoch);
    expect(cache.item(first.id)).toBe(second);
    const whole: Item = { ...rowCopy(), context: CONTEXT }, again: Item = { ...rowCopy(), context: CONTEXT };
    cache.store([whole], cache.epoch);
    cache.store([again], cache.epoch);
    expect(cache.item(first.id)).toBe(again);
    cache.store([rowCopy()], cache.epoch);
    expect(cache.item(first.id)).toBe(again);
  });

  // One read of the rows names at most the ids hera takes in one call (C3.2, CC-24), and the pace is 2 s (M9).
  it("aFetchNamesNoMoreIdsThanOneReadTakes", () => {
    expect([ROW_FETCH_LIMIT, ROW_FETCH_PACE_MS]).toEqual([50, 2_000]);
    expect(ROW_FETCH_LIMIT).toBe(IDS_LIMIT);
    const request = begun(new PositronRowFetch().due(Array.from({ length: 51 }, (_, i) => withheld(i + 1)), new Map(), T0));
    expect(readItems(request.ids).query).toEqual([["ids", request.ids.join(",")]]);
    expect([request.ids.length, request.revs.size]).toEqual([50, 50]);
  });

  // Only hera's 429 holds the rows beyond the pace, and only for the wait it
  // names: a 429 that names none, another refusal that names one, and an
  // error that is no answer of hera's leave the pace alone. The wait holds
  // whatever fetch the refusal ended, one begun before the page left the
  // front among them.
  it("onlyA429ThatNamesItsWaitHoldsTheRows", () => {
    const none = new Map<string, Item>();
    for (const error of [refused(429, null), refused(503, 7), new GatewayError("decoding"), new TypeError("fetch failed"), null]) {
      const f = new PositronRowFetch();
      f.failed(begun(f.due([withheld(1)], none, T0)), error, T0 + 500);
      expect(idsOf(f.due([withheld(1)], none, T0 + 2_000)), String(error)).toEqual(["qna:000000000001"]);
    }
    const f = new PositronRowFetch();
    const stale = begun(f.due([withheld(1)], none, T0));
    f.forget();
    f.failed(stale, refused(429, 7), T0 + 500);
    expect(f.due([withheld(1)], none, T0 + 7_499)).toBeNull();
    expect(idsOf(f.due([withheld(1)], none, T0 + 7_500))).toEqual(["qna:000000000001"]);
  });

  // The ten minutes are measured either way, as the rows' pace is: a clock
  // set back holds the purge for less than twice the ten minutes, never for
  // as long as it went back, and one set back ten minutes or more purges at
  // once.
  it("aClockSetBackNeverKeepsTheTextLonger", () => {
    const near = new IdlePurge(T0);
    expect([near.due(T0 - IDLE_PURGE_MS + 1), near.due(T0 + IDLE_PURGE_MS - 1), near.due(T0 + IDLE_PURGE_MS)]).toEqual([false, false, true]);
    const far = new IdlePurge(T0);
    expect([far.due(T0 - 3_600_000), far.due(T0 - 3_600_000 + 1)]).toEqual([true, false]);
    far.noteInput(T0 - 3_600_000 + 2);
    expect([far.due(T0 - 3_000_000 + 1), far.due(T0 - 3_000_000 + 2)]).toEqual([false, true]);
  });
});
