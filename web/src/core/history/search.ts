// The read history's search of hera (S5.4, C3.2) as its screen holds it:
// what hera has answered, so far, to one query. HistorySearch.swift, carried.
//
// A search is asked for the text in the field a moment after its last
// character, and an answer comes when it comes, to the query it was asked
// for. The state therefore belongs to that query. The screen reads it
// through `phaseFor`, which says `asking` of a text whose search this is
// not, so that what an earlier query found, or failed with, is never shown
// as the answer to the text in the field now: after a search that found
// nothing, a text one character longer is being asked for, not answered. And
// every change names the query it is of, which a state of another query
// ignores, so that a page that comes late changes nothing.
//
// Every end of a search is a phase the screen can draw. The first page gives
// the results, of which `hasNothing` says whether hera has no hit for the
// query; a first page that did not come gives the line to show
// (`searchLine`); and a later page that did not come leaves the pages before
// it and says so in the results' `pageLine`.
//
// Nothing here is kept, and nothing asks: the history is memory only (the
// design, 7.3), the words John typed live in the state and in the signed
// request's query alone, and the call is the model's to make. A call is
// given no signal, so a search John has typed past is let end, and its
// answer changes nothing, being another query's.
import type { CallResult } from "../item/answerFlow";
import type { HistoryResponse } from "../wire/history";
import type { Item } from "../wire/item";
import { isHerasOwn } from "../wire/refusal";

// How long the text in the field must stand before its search is asked for.
export const SEARCH_DEBOUNCE_MS = 400;

// How many items a page of a search asks hera for: the most a page carries (C3.2).
export const SEARCH_LIMIT = 200;

// What hera has given of one query, page by page. A change makes new results:
// those a reader holds are never changed under it.
export interface SearchResults {
  // The items of the pages so far that could be read, in the order hera gave them.
  items: Item[];
  // How many items of those pages could not be read: hits that are missing from `items`.
  unreadable: number;
  // The cursor of the next page, null on the last.
  next: string | null;
  // Whether the next page is on its way.
  paging: boolean;
  // Why the page after these did not come: the line the screen shows in its
  // place. No page is asked for after one that failed, until one comes.
  pageLine: string | null;
}

// How a search stands.
// - asking: the first page is still to be asked for, or on its way: nothing is known of the query yet.
// - found: hera gave the first page.
// - failed: hera did not give the first page, and `line` is what the screen shows (`searchLine`).
export type SearchPhase = { type: "asking" } | { type: "found"; results: SearchResults } | { type: "failed"; line: string };

// The state of the search of one query. Its phase changes through `took`,
// `missed` and `askForNextPage` alone.
export class HistorySearch {
  // The query the state is of, as `trimmedQuery` gives it.
  readonly query: string;
  #phase: SearchPhase = { type: "asking" };

  // The state of a search of `query`, whose first page is still to be asked for.
  constructor(query: string) {
    this.query = query;
  }

  // How the search of `query` stands.
  get phase(): SearchPhase {
    return this.#phase;
  }

  // hera's page of `query`, the one that follows `cursor`, null for the
  // first. The first page gives the results, whatever stood before it; a
  // later page follows the results when they end at `cursor`, and is dropped
  // when they do not, as is any page of another query. A later page that has
  // come also ends the line of one that did not: two requests for one cursor
  // can be out together, and the one that came is the answer, whichever of
  // the two was told first. The items of the page that cannot be read are
  // counted, not dropped unseen.
  took(page: HistoryResponse, query: string, cursor: string | null): void {
    if (query !== this.query) return;
    const items = page.items.filter((item): item is Item => item !== null);
    const unreadable = page.items.length - items.length;
    if (cursor === null) {
      this.#phase = { type: "found", results: { items, unreadable, next: page.next_cursor, paging: false, pageLine: null } };
      return;
    }
    const waiting = this.#waitingAt(cursor);
    if (waiting === null) return;
    this.#phase = { type: "found", results: { items: [...waiting.items, ...items], unreadable: waiting.unreadable + unreadable, next: page.next_cursor,
      paging: false, pageLine: null } };
  }

  // The page of `query` that follows `cursor`, null for the first, did not
  // come, and `line` is why (`searchLine`). A first page that did not come
  // ends the search with it; a later page leaves the results as they are, and
  // no page is asked for after it until one comes at that cursor. A page of
  // another query, or one the results no longer wait for, is ignored.
  missed(line: string, query: string, cursor: string | null): void {
    if (query !== this.query) return;
    if (cursor === null) {
      this.#phase = { type: "failed", line };
      return;
    }
    const waiting = this.#waitingAt(cursor);
    if (waiting !== null) this.#phase = { type: "found", results: { ...waiting, paging: false, pageLine: line } };
  }

  // The cursor of the page to ask for next, and the page is marked as on its
  // way; null when none is due: the first page has not come, the last page
  // has, one is on its way, or one did not come.
  askForNextPage(): string | null {
    const phase = this.#phase;
    if (phase.type !== "found") return null;
    const results = phase.results;
    if (results.paging || results.pageLine !== null || results.next === null) return null;
    this.#phase = { type: "found", results: { ...results, paging: true } };
    return results.next;
  }

  // The results while they end at `cursor`, the page after which they wait for; null otherwise.
  #waitingAt(cursor: string): SearchResults | null {
    const phase = this.#phase;
    return phase.type === "found" && phase.results.next === cursor ? phase.results : null;
  }
}

// What John typed without the blanks around it: what is searched for. Nothing is searched while it is empty.
export function trimmedQuery(typed: string): string {
  return typed.trim();
}

// The state to hold once the search of `query`, a text that is not empty, is
// to be asked: `held` when it is the state of this very text, which stands,
// with what it has, until the new answer replaces it, as when the screen
// comes back from a chat; any other state is another query's, and gives way
// to a new one, `asking`.
export function searchAsking(query: string, held: HistorySearch | null): HistorySearch {
  return held !== null && held.query === query ? held : new HistorySearch(query);
}

// How the search of the text in the field, `typed`, stands: null while the
// text holds nothing to search for; `search`'s own phase when `search` is of
// this text; and `asking` otherwise, including when `search` is null, since
// the state of another text says nothing of this one.
export function phaseFor(search: HistorySearch | null, typed: string): SearchPhase | null {
  const query = trimmedQuery(typed);
  if (query === "") return null;
  return search !== null && search.query === query ? search.phase : { type: "asking" };
}

// Whether hera has nothing for the query: no hit on any page, whether it could be read or not, and no page left.
export function hasNothing(results: SearchResults): boolean {
  return results.items.length === 0 && results.unreadable === 0 && results.next === null;
}

// The line that ends a search whose page did not come, `reply` being what
// the flow's `call` read of the request (answerFlow.ts), the one place a
// failed call is read:
// - hera's own refusal: its `error.reason`, as it stands (C0.6);
// - a refusal that is not hera's own, no answer at all, and an answer this
//   build cannot read: the connection's line, which `offlineLine` gives;
// - a call that was never sent, and one whose pairing has ended: null. They
//   end nothing and show nothing, and no further page is asked for.
export function searchLine(reply: Exclude<CallResult<unknown>, { type: "accepted" }>, offlineLine: () => string): string | null {
  if (reply.type === "unsent" || reply.type === "dropped") return null;
  return reply.type === "refused" && isHerasOwn(reply.refusal) ? reply.refusal.error.reason : offlineLine();
}
