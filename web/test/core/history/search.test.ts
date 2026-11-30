// The state of the read history's search (S5.4, C3.2): which query an answer
// belongs to, what each end of a search shows, the pages it asks for, and
// the line of a page that did not come. A test in the block named for a
// Swift file is that file's test translated; the others are this client's
// own.
//
// A search is an object here where the Swift's is a value, so two states are
// compared by what they hold, their query and their phase (`state`), and a
// state that must be the very one handed in by identity. Every character
// outside ASCII is written as its escape: the middle dot is "\u00B7".
import { describe, expect, it } from "vitest";
import { HistorySearch, SEARCH_DEBOUNCE_MS, SEARCH_LIMIT, hasNothing, phaseFor, searchAsking, searchLine, trimmedQuery } from "../../../src/core/history/search";
import { failedLine } from "../../../src/core/item/answerFlow";
import type { SearchPhase, SearchResults } from "../../../src/core/history/search";
import * as L from "../../../src/core/lines";
import type { HistoryResponse } from "../../../src/core/wire/history";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { decodeRefusal, unreadableRefusal } from "../../../src/core/wire/refusal";
import { STREAM } from "../../support/session";

// The first four items of the sample stream-basic (the Swift's `items`).
const items = STREAM.slice(0, 4);

// The item of `items` at `index`, or a failure of the test.
function one(index: number): Item {
  const found = items[index];
  if (found === undefined) throw new Error("the sample has no item " + index);
  return found;
}

// hera's page of the history: `read` that could be read, `unreadable` that could not, and the cursor of the next page.
function page(read: readonly Item[], unreadable: number = 0, next: string | null = null): HistoryResponse {
  return { items: [...read, ...Array.from({ length: unreadable }, () => null)], next_cursor: next, head: 1 };
}

// The results of `search` for its own query, or a failure of the test.
function results(search: HistorySearch): SearchResults {
  const phase = phaseFor(search, search.query);
  if (phase === null || phase.type !== "found") throw new Error("the search is not found: " + (phase === null ? "null" : phase.type));
  return phase.results;
}

// What a search holds: two searches are the same state when these are equal.
const state = (search: HistorySearch): { query: string; phase: SearchPhase } => ({ query: search.query, phase: search.phase });

const ids = (got: SearchResults): string[] => got.items.map((item) => item.id);
const ASKING: SearchPhase = { type: "asking" };
const failed = (line: string): SearchPhase => ({ type: "failed", line });

describe("HistorySearchTests.swift", () => {
  // Whose answer it is

  it("nothingIsSearchedForABlankTextAndAnUnaskedTextIsBeingAsked", () => {
    expect(phaseFor(null, "")).toBeNull();
    expect(phaseFor(null, " \n\t ")).toBeNull();
    expect(phaseFor(new HistorySearch("zeb"), "")).toBeNull();
    expect(phaseFor(null, "zeb")).toEqual(ASKING);
    expect(phaseFor(new HistorySearch("zeb"), "zeb")).toEqual(ASKING);
    expect(trimmedQuery("  zeb \n")).toBe("zeb");
    // The blanks around the text are not part of what it is asked for.
    expect(phaseFor(new HistorySearch("zeb"), " zeb ")).toEqual(ASKING);
  });

  // After `zeb` found nothing, `zebr` is being asked for, not answered: the
  // field's text is one character longer than the query the state answers,
  // whatever the state holds.
  it("whatOneQueryFoundIsNotTheAnswerToALongerText", () => {
    const search = new HistorySearch("zeb");
    search.took(page([]), "zeb", null);
    const none = results(search);
    expect(hasNothing(none)).toBe(true);
    expect(phaseFor(search, "zeb")).toEqual({ type: "found", results: none });
    expect(phaseFor(search, "zebr")).toEqual(ASKING);
    expect(phaseFor(search, "ze")).toEqual(ASKING);
    expect(phaseFor(search, "")).toBeNull();
  });

  it("whatOneQueryFailedWithIsNotTheAnswerToAnotherText", () => {
    const search = new HistorySearch("zeb");
    search.missed("Offline \u00B7 last synced 14:02", "zeb", null);
    expect(phaseFor(search, "zeb")).toEqual(failed("Offline \u00B7 last synced 14:02"));
    expect(phaseFor(search, "zebr")).toEqual(ASKING);
  });

  // The screen asks again for the text it came back with from a chat, and its
  // results stay where John left them until the new answer comes; the state
  // of any other text gives way to a new one, `asking`.
  it("aStateOfTheSameTextStandsWhileItIsAskedAgainAndAnotherTextsGivesWay", () => {
    const search = new HistorySearch("suite");
    search.took(page([one(0)], 0, "c1"), "suite", null);
    expect(searchAsking("suite", search)).toBe(search);
    expect(ids(results(searchAsking("suite", search)))).toEqual([one(0).id]);

    expect(state(searchAsking("suites", search))).toEqual(state(new HistorySearch("suites")));
    expect(state(searchAsking("suite", null))).toEqual(state(new HistorySearch("suite")));
    const gone = new HistorySearch("zeb");
    gone.missed("Offline", "zeb", null);
    expect(state(searchAsking("zebr", gone))).toEqual(state(new HistorySearch("zebr")));
    // Back at the text that failed, the failure stands until it is asked again: it is that text's own.
    expect(searchAsking("zeb", gone)).toBe(gone);
    expect(gone.phase).toEqual(failed("Offline"));
  });

  it("aPageOfAnotherQueryChangesNothing", () => {
    const search = new HistorySearch("zeb");
    search.took(page(items), "ze", null);
    search.missed("Offline", "zebr", null);
    expect(state(search)).toEqual(state(new HistorySearch("zeb")));
    search.took(page([one(0)], 0, "c1"), "zeb", null);
    const before = structuredClone(state(search));
    search.took(page([one(1)]), "zebr", "c1");
    search.missed("Offline", "zebr", "c1");
    expect(state(search)).toEqual(before);
  });

  // The pages

  it("theFirstPageGivesTheResultsAndEachLaterOneFollowsThem", () => {
    const search = new HistorySearch("suite");
    search.took(page([one(0), one(1)], 0, "c1"), "suite", null);
    let got = results(search);
    expect([ids(got), got.next, got.paging, hasNothing(got)]).toEqual([[one(0).id, one(1).id], "c1", false, false]);

    expect(search.askForNextPage()).toBe("c1");
    got = results(search);
    expect(got.paging).toBe(true);
    // The page on its way is asked for once.
    expect(search.askForNextPage()).toBeNull();

    search.took(page([one(2)], 0, "c2"), "suite", "c1");
    got = results(search);
    expect([ids(got), got.next, got.paging]).toEqual([[one(0).id, one(1).id, one(2).id], "c2", false]);

    expect(search.askForNextPage()).toBe("c2");
    search.took(page([one(3)]), "suite", "c2");
    got = results(search);
    expect([got.items.length, got.next, got.paging]).toEqual([4, null, false]);
    expect(search.askForNextPage()).toBeNull();
  });

  it("aPageTheResultsNoLongerWaitForIsDropped", () => {
    const search = new HistorySearch("suite");
    search.took(page([one(0)], 0, "c1"), "suite", null);
    expect(search.askForNextPage()).toBe("c1");
    // A page after a cursor the results do not end at, such as one asked for before a first page replaced them.
    search.took(page([one(1)]), "suite", "c0");
    search.missed("Offline", "suite", "c0");
    const got = results(search);
    expect([ids(got), got.next, got.paging, got.pageLine]).toEqual([[one(0).id], "c1", true, null]);
  });

  it("aFirstPageReplacesWhatStood", () => {
    const search = new HistorySearch("suite");
    search.took(page([one(0)], 0, "c1"), "suite", null);
    expect(search.askForNextPage()).toBe("c1");
    search.took(page([one(2), one(3)]), "suite", null);
    const got = results(search);
    expect([ids(got), got.next, got.paging]).toEqual([[one(2).id, one(3).id], null, false]);
    // A first page that did not come ends the search, whatever stood.
    search.missed("Search failed.", "suite", null);
    expect(search.phase).toEqual(failed("Search failed."));
    search.took(page([one(1)]), "suite", null);
    expect(ids(results(search))).toEqual([one(1).id]);
  });

  // The ends

  // hera has nothing for a query only when no page holds a hit, one that can
  // be read or one that cannot, and none is left.
  it("nothingIsFoundOnlyWhenHeraHasNoHitAndNoPageIsLeft", () => {
    const search = new HistorySearch("q");
    search.took(page([]), "q", null);
    expect(hasNothing(results(search))).toBe(true);

    search.took(page([], 2), "q", null);
    let got = results(search);
    expect([got.items.length, got.unreadable, hasNothing(got)]).toEqual([0, 2, false]);

    search.took(page([], 0, "c1"), "q", null);
    got = results(search);
    expect([got.items.length, got.unreadable, hasNothing(got)]).toEqual([0, 0, false]);

    // The later pages add the hits that could not be read to those of the first.
    expect(search.askForNextPage()).toBe("c1");
    search.took(page([one(0)], 1), "q", "c1");
    got = results(search);
    expect([ids(got), got.unreadable, hasNothing(got)]).toEqual([[one(0).id], 1, false]);
  });

  it("aFirstPageThatDidNotComeEndsTheSearchWithItsLine", () => {
    const search = new HistorySearch("q");
    search.missed("Chat with this session at the terminal for now.", "q", null);
    expect(search.phase).toEqual(failed("Chat with this session at the terminal for now."));
    // Nothing is asked for after it.
    expect(search.askForNextPage()).toBeNull();
  });

  it("aLaterPageThatDidNotComeKeepsTheEarlierPagesAndSaysSo", () => {
    const search = new HistorySearch("q");
    search.took(page([one(0)], 0, "c1"), "q", null);
    expect(search.askForNextPage()).toBe("c1");
    search.missed("Offline \u00B7 last synced 14:02", "q", "c1");
    const got = results(search);
    expect([ids(got), got.next]).toEqual([[one(0).id], "c1"]);
    expect([got.pageLine, got.paging]).toEqual(["Offline \u00B7 last synced 14:02", false]);
    expect(search.askForNextPage()).toBeNull();
  });

  // Two requests for one cursor can be out together: the screen asks its
  // first page again, as it does coming back from a chat, while a later page
  // is on its way, and the next page is asked for again at the new cursor.
  // If the first to be told is a failure and the other a page, the page that
  // came is the answer, and the failure's line goes.
  it("aLaterPageThatComesAfterAFailureAtItsCursorEndsTheLine", () => {
    const search = new HistorySearch("q");
    search.took(page([one(0)], 0, "c1"), "q", null);
    expect(search.askForNextPage()).toBe("c1");
    search.missed("Offline \u00B7 last synced 14:02", "q", "c1");
    expect(results(search).pageLine).toBe("Offline \u00B7 last synced 14:02");
    search.took(page([one(1)], 0, "c2"), "q", "c1");
    const got = results(search);
    expect([ids(got), got.next]).toEqual([[one(0).id, one(1).id], "c2"]);
    expect([got.pageLine, got.paging]).toEqual([null, false]);
    // The page after it is asked for again.
    expect(search.askForNextPage()).toBe("c2");
  });

  // Why a page did not come

  // The Swift reads the error its client threw. Here a failed call is read in
  // one place, the flow's `call`, and the line is of what that reading came
  // to, with the connection's line handed in where the Swift composes
  // `Offline` from the time hera last answered (the pre-flight's F3). So: a
  // refusal of hera's own is its line; the Swift's `transport` is `lost`, and
  // shows the connection's line; its `decoding` is `unreadable`, which shows
  // the connection's line too where the Swift shows `Search failed.`; its
  // `notPaired` is `dropped`, which shows nothing; and its cancelled call,
  // which ends nothing, is no reading of the flow's: since W7's Task 27 the
  // model aborts the ask of a search John has typed past and reads nothing
  // of it, before this function is asked
  // (`aSearchTypedPastIsAbortedOnTheWire` of model.test.ts). The flow reads
  // an aborted call as `lost`, which shown here would be the connection's
  // line.
  it("theLineOfAFailureIsHerasOwnOrTheDevicesOwn", () => {
    const body = decodeRefusal(parseJson('{"error":{"code":"unauthorized","reason":"Not allowed.","args":{}}}'));
    let asked = 0;
    const synced = (): string => {
      asked += 1;
      return L.offline("14:02");
    };
    expect(searchLine({ type: "refused", status: 403, refusal: body }, synced)).toBe("Not allowed.");
    // hera's own line is shown without the connection's being asked for.
    expect(asked).toBe(0);
    expect(searchLine({ type: "lost" }, synced)).toBe("Offline \u00B7 last synced 14:02");
    expect(searchLine({ type: "lost" }, () => L.offline(null))).toBe("Offline");
    // An answer that cannot be read, and a refusal that something between the page and hera composed, show the connection's line.
    expect(searchLine({ type: "unreadable" }, synced)).toBe("Offline \u00B7 last synced 14:02");
    expect(searchLine({ type: "refused", status: 502, refusal: unreadableRefusal(502) }, synced)).toBe("Offline \u00B7 last synced 14:02");
    expect(asked).toBe(3);
    // A pairing that has ended ends nothing: no line, and the connection's is not asked for.
    expect(searchLine({ type: "dropped" }, synced)).toBeNull();
    // A call that was never sent, as for a query the request's target refuses, ends the search with the search's own line
    // (the fix wave's X10: an exception to F3 for a search alone, which has no other end to draw; the Swift gives no line).
    expect(searchLine({ type: "unsent" }, synced)).toBe("Search failed.");
    expect(searchLine({ type: "unsent", cause: "journal" }, synced)).toBe(L.searchFailed);
    expect(asked).toBe(3);
  });

  // The fix wave's X10 (m5), the web's own beside the carried state: a
  // search's results follow what leaves or rejoins the stream while they
  // are shown, as the pages' items do.
  it("aResultFollowsWhatLeavesOrRejoinsTheStream", () => {
    const left = (item: Item, rev: number): Item => ({ ...structuredClone(item), rev, stream: null, state: "marked_read",
      reason: { code: "marked_read", text: "Marked read", at: "2026-11-07T22:20:06.000Z" } });
    const found = [left(one(0), 5), left(one(1), 5), left(one(2), 5)];
    const search = new HistorySearch("ares");
    // Asked for, or failed: there is nothing to follow.
    expect(search.departed([{ ...one(0), rev: 9 }])).toBe(false);
    search.missed("Not allowed.", "ares", null);
    expect([search.departed([{ ...one(0), rev: 9 }]), search.phase]).toEqual([false, failed("Not allowed.")]);
    search.took(page(found, 2, "c1"), "ares", null);
    const before = results(search), held = [...before.items];
    // An older snapshot, and one of an item no result carries, change nothing.
    expect(search.departed([{ ...one(0), rev: 4 }, { ...one(3), rev: 9 }])).toBe(false);
    expect(results(search)).toBe(before);
    // Back in the stream, at the result's own `rev` or a later one: the result leaves.
    expect(search.departed([{ ...one(0), rev: 5 }])).toBe(true);
    expect(ids(results(search))).toEqual([one(1).id, one(2).id]);
    // Out of the stream again with a reason: it takes the result's place, where the result stood.
    const newer = { ...left(one(2), 6), state: "answered", reason: { code: "answered", text: "Answered 1", at: "2026-11-07T22:20:09.000Z" } };
    expect(search.departed([newer])).toBe(true);
    expect(results(search).items.map((item) => [item.id, item.rev, item.reason?.code])).toEqual([[one(1).id, 5, "marked_read"], [one(2).id, 6, "answered"]]);
    // A Positron item that comes with its text is kept in its withheld form (C1.6).
    const positron = { ...left(one(1), 7), positron: true, withheld: false };
    expect(search.departed([positron])).toBe(true);
    const kept = results(search).items[0]!;
    expect([kept.id, kept.rev, kept.withheld, kept.asker.title, kept.ask]).toEqual([one(1).id, 7, true, null, null]);
    // The rest of the results stands as it stood, and the results a reader held were never changed.
    expect([results(search).unreadable, results(search).next, results(search).paging, results(search).pageLine]).toEqual([2, "c1", false, null]);
    expect([before.items, before.items.length, before.items[0]]).toEqual([held, 3, found[0]]);
    // A snapshot of another kind than these two, in the stream with no reason, of a result that stands: it leaves too.
    expect(search.departed([{ ...one(2), rev: 6 }])).toBe(true);
    expect(ids(results(search))).toEqual([one(1).id]);
  });

  // Its words

  it("theWordsOfTheSearchReadAsWritten", () => {
    expect(L.searchFoundNothing).toBe("Nothing found.");
    expect(L.searchFailed).toBe("Search failed.");
    // The line of the hits that cannot be read is the sync's.
    expect(L.itemsCouldNotBeRead(1)).toBe("1 item could not be read");
    expect(L.itemsCouldNotBeRead(2)).toBe("2 items could not be read");
  });
});

describe("a search's state, what the cases above leave open", () => {
  // W7's Task 27: the one reader of a failed call's line (`failedLine` of
  // item/answerFlow.ts, beside the flow's `call`, the one place a failed call
  // is read), which the search, the history's pages, the Fleet and the
  // router review each wrote out word for word. It gives hera's own reason
  // as it stands, and null for every other failure, whose line is the
  // caller's to choose: the connection's, for all four.
  it("theOneReaderOfAFailedCallGivesHerasOwnReasonOrNone", () => {
    const body = decodeRefusal(parseJson('{"error":{"code":"unauthorized","reason":"Not allowed.","args":{}}}'));
    expect(failedLine({ type: "refused", status: 403, refusal: body })).toBe("Not allowed.");
    // hera's own 500 carries her code, and is her refusal.
    expect(failedLine({ type: "refused", status: 500, refusal: body })).toBe("Not allowed.");
    // A refusal that something between the page and hera composed is no word of hera's; nor is any other end of a call.
    expect(failedLine({ type: "refused", status: 403, refusal: unreadableRefusal(403) })).toBeNull();
    expect([failedLine({ type: "lost" }), failedLine({ type: "unreadable" }), failedLine({ type: "unsent" }), failedLine({ type: "unsent", cause: "journal" }),
      failedLine({ type: "dropped" }), failedLine({ type: "accepted", value: null })]).toEqual([null, null, null, null, null, null]);
    // The search's line is that reader's, and the connection's where it gives none.
    expect(searchLine({ type: "refused", status: 403, refusal: body }, () => "the connection's")).toBe(failedLine({ type: "refused", status: 403, refusal: body }));
    expect(searchLine({ type: "refused", status: 403, refusal: unreadableRefusal(403) }, () => "the connection's")).toBe("the connection's");
  });

  it("a search waits 400 ms after the last character and asks for 200 items a page", () => {
    expect([SEARCH_DEBOUNCE_MS, SEARCH_LIMIT]).toEqual([400, 200]);
  });

  it("a new search is asking, holds its query as given, and has no page to ask for", () => {
    const search = new HistorySearch("zeb");
    expect(state(search)).toEqual({ query: "zeb", phase: ASKING });
    expect(search.askForNextPage()).toBeNull();
    // A later page of a search whose first has not come is dropped, and so is its failure.
    search.took(page([one(0)]), "zeb", "c1");
    search.missed("Offline", "zeb", "c1");
    expect(search.phase).toEqual(ASKING);
  });

  // The screen draws what `phase` gave it: a page that comes later makes new
  // results and leaves those the screen holds as they were.
  it("the results a reader holds are never changed under it", () => {
    const search = new HistorySearch("q");
    search.took(page([one(0)], 1, "c1"), "q", null);
    const first = results(search), kept = structuredClone(first);
    expect(search.askForNextPage()).toBe("c1");
    expect(first).toEqual(kept);
    search.missed("Offline", "q", "c1");
    expect(first).toEqual(kept);
    search.took(page([one(1)], 2, "c2"), "q", "c1");
    expect(first).toEqual(kept);
    expect([ids(results(search)), results(search).unreadable]).toEqual([[one(0).id, one(1).id], 3]);
    // Nor does the page handed in change: its items are read, never kept as its own list.
    const handed = page([one(2)], 0, null);
    search.took(handed, "q", null);
    search.took(page([one(3)]), "q", null);
    expect(handed.items.map((item) => item?.id ?? null)).toEqual([one(2).id]);
  });

  it("a page's cursor is compared whole, and an empty one is a cursor", () => {
    const search = new HistorySearch("q");
    search.took(page([one(0)], 0, ""), "q", null);
    expect(hasNothing(results(search))).toBe(false);
    expect(search.askForNextPage()).toBe("");
    // The page after the empty cursor follows the first; it is no first page.
    search.took(page([one(1)]), "q", "");
    expect(ids(results(search))).toEqual([one(0).id, one(1).id]);
    expect(search.askForNextPage()).toBeNull();
  });

  it("a query is compared as given, letter for letter", () => {
    const search = new HistorySearch("Zeb");
    search.took(page([one(0)]), "zeb", null);
    expect(search.phase).toEqual(ASKING);
    expect(phaseFor(search, "zeb")).toEqual(ASKING);
    expect(state(searchAsking("zeb", search))).toEqual(state(new HistorySearch("zeb")));
    expect(trimmedQuery("\t two  words \n")).toBe("two  words");
    expect(trimmedQuery(" \n ")).toBe("");
  });

  it("nothing is found only of results with no item, none unreadable and no page left", () => {
    const base: SearchResults = { items: [], unreadable: 0, next: null, paging: false, pageLine: null };
    expect(hasNothing(base)).toBe(true);
    expect([hasNothing({ ...base, items: [one(0)] }), hasNothing({ ...base, unreadable: 1 }), hasNothing({ ...base, next: "c1" })]).toEqual([false, false, false]);
  });
});
