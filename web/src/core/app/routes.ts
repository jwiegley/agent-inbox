// Routes, and what a browser may keep (the design, section 8: E16, D17; P9).
// A browser's history is synced and logged, so a path names only a root or an
// opaque tag, the title is the client's own words and a count, and
// history.state holds the four identifiers of C0.5, the client's own word for
// which screen they are for and a screen's own number, never a word that a
// session or John wrote. Nothing here names the browser:
// the shell hands in the path and the state it read and writes the title
// these functions return, and an entry of the history is written here,
// through the history the shell hands in.
import { documentTitle, positronItem } from "../lines";
import { isChannel, isItemId, isSessionId, isStewardName, isTag } from "../wire/ids";
import type { JsonValue } from "../wire/json";

// A screen the path can name: a root, or an item by its notification tag (a
// chat is an item and opens by its tag).
export type Route = { name: "stream" } | { name: "item"; tag: string } | { name: "history" } | { name: "fleet" } | { name: "health" } | { name: "settings" } | { name: "pair" };

// The roots, each at the path of its own name.
const ROOTS: readonly Exclude<Route["name"], "item">[] = ["stream", "history", "fleet", "health", "settings", "pair"];

// What stands before an item's tag in its path.
const ITEM_PREFIX = "/item/";

// The route of `pathname`, the URL's path alone, with no query and no
// fragment: `/` is the stream, a root is `/` and its name, and an item is
// `/item/` and a tag of the tag's form. Anything else is null, a root with a
// slash after it and a path in other letters included.
export function parseRoute(pathname: string): Route | null {
  if (pathname === "/") return { name: "stream" };
  if (pathname.startsWith(ITEM_PREFIX)) {
    const tag = pathname.slice(ITEM_PREFIX.length);
    return isTag(tag) ? { name: "item", tag } : null;
  }
  const name = ROOTS.find((root) => pathname === "/" + root);
  return name === undefined ? null : { name };
}

// The path of `route`: the stream's own is `/stream`. An item's is made only
// of a tag of the tag's form: one out of form, words a session wrote among
// them, makes no path, and this throws, as the endpoint that reads an item
// by its tag does, so that no caller's slip writes one into a URL or an
// entry of the history (P9). Every tag core itself hands out has the form
// (parseRoute, the item's decoder), so nothing reaches here that throws.
export function routePath(route: Route): string {
  if (route.name !== "item") return "/" + route.name;
  if (!isTag(route.tag)) throw new RangeError("a tag out of form");
  return ITEM_PREFIX + route.tag;
}

// The route a message of the page's service worker tells the page to open
// (the design, 10.2), or null: the worker posts `{ t: "open", path }` to an
// open page when a card of a push is clicked. `data` is the message as it
// came, of any shape. It names a route only when it is an object whose own
// `t` is `open` and whose own `path` is a string that is, letter for letter,
// the path of the stream or of an item (routePath of what parseRoute read):
// so `/` is none, no other root is, and neither is an address, a query or
// anything out of form. The worker checked the path before it told it; this
// is the page's own check, by the page's own rule, of a message that it
// trusts for nothing. It writes nothing: the root pushes what this gives.
export function routeToldByWorker(data: unknown): Route | null {
  if (typeof data !== "object" || data === null || own(data, "t") !== "open") return null;
  const path = own(data, "path");
  if (typeof path !== "string") return null;
  const route = parseRoute(path);
  if (route === null || (route.name !== "stream" && route.name !== "item")) return null;
  return routePath(route) === path ? route : null;
}

// What history.state holds for an entry. Its only strings are the four
// identifiers of D17, an item's id, a session's id, a steward's name and a
// topic's name, and `view`: the client's own word for the screen that is
// pushed over another, the session's pane or the session itself, since D17
// has no word for which screen an identifier is for, and the router review,
// which is pushed over Health and names no identifier, the routes being
// fixed (E16). `from` is the client's
// own word too, and has the one value: a chat that was opened over an item's
// screen says so, so that Next and Done for now in it go back to that item
// and not on through the pass (S5.7). `scroll` is a screen's own number, its
// scroll offset.
export interface HistoryState {
  v: 1; item_id?: string; session_id?: string; steward?: string; topic?: string; view?: "pane" | "session" | "review"; from?: "item"; scroll?: number;
}

// The value under the object's own `key`, or undefined for no such key: what
// an object inherits is no part of a state.
function own(raw: object, key: string): unknown {
  return Object.hasOwn(raw, key) ? Reflect.get(raw, key) : undefined;
}

// The value under `key` when it is a string that passes `test`; else undefined.
function identifier(raw: object, key: string, test: (text: string) => boolean): string | undefined {
  const value = own(raw, key);
  return typeof value === "string" && test(value) ? value : undefined;
}

// `raw` as a state that may be kept, and what a state read back is trusted
// for: each identifier only when it has its form in C0.5, `view` only when it
// is one of its three words, `from` only when it is its one word, `scroll` only
// when it is a safe integer of 0 or more. Every other key is dropped, and so
// is every value out of form, so that no word reaches history.state by any
// key. What is no object gives the state that holds nothing.
export function cleanHistoryState(raw: unknown): HistoryState {
  const state: HistoryState = { v: 1 };
  if (typeof raw !== "object" || raw === null) return state;
  const itemId = identifier(raw, "item_id", isItemId);
  if (itemId !== undefined) state.item_id = itemId;
  const sessionId = identifier(raw, "session_id", isSessionId);
  if (sessionId !== undefined) state.session_id = sessionId;
  const steward = identifier(raw, "steward", isStewardName);
  if (steward !== undefined) state.steward = steward;
  const topic = identifier(raw, "topic", isChannel);
  if (topic !== undefined) state.topic = topic;
  const view = own(raw, "view");
  if (view === "pane" || view === "session" || view === "review") state.view = view;
  if (own(raw, "from") === "item") state.from = "item";
  const scroll = own(raw, "scroll");
  if (typeof scroll === "number" && Number.isSafeInteger(scroll) && scroll >= 0) state.scroll = scroll;
  return state;
}

// The part of the browser's history that the page writes through. The shell
// hands in the browser's own, and the three functions below are the only
// callers of pushState and replaceState under src (the policy tests' scan),
// so that no state reaches an entry but through cleanHistoryState, and no URL
// but a path, which routePath makes of a root or of a tag in its form.
export interface HistoryPort {
  readonly state: unknown;
  pushState(state: HistoryState, unused: string, url: string): void;
  replaceState(state: HistoryState, unused: string, url: string): void;
}

// A new entry for `route`, at its path, whose state holds nothing yet.
export function pushRoute(history: HistoryPort, route: Route): void {
  history.pushState(cleanHistoryState(null), "", routePath(route));
}

// A new entry for a screen at `route`, at its path, whose state is what may
// be kept of `state`: the identifiers the screen is of and its view, and
// never a word, whatever was handed in.
export function pushScreen(history: HistoryPort, route: Route, state: JsonValue): void {
  history.pushState(cleanHistoryState(state), "", routePath(route));
}

// Whether `state` (as cleanHistoryState gave it) is one of a screen pushed
// over another: the pane or a session's detail, which the client's word
// names (`view`), a steward's detail (`steward`) or a topic (`topic`). The
// page writes such a state only by a push, over an item's screen or over the
// Fleet's list, so an entry that holds one has the page's own entry under it.
// An item's id is no such sign, being a row's own open; nor is a session's id
// with no word for its screen, where a chat was opened from, or a screen's
// own number.
export function pushedOver(state: HistoryState): boolean {
  return state.view !== undefined || state.steward !== undefined || state.topic !== undefined;
}

// What a push of the screen `to` with `state` comes to, on a page whose route
// is `shown` and whose entry in front holds `entry` (as cleanHistoryState
// gave it): whether a new entry is written, and whether the item's screen
// begins a new pass at the route's item.
//
// An item's route keeps the tag of the item its pass began at, while the pass
// moves the screen on to other items and tells the page which is in front
// (`front`: its tag, null once the pass has ended; and null for the whole
// while no item's screen has said). So a push to the path already shown is
// one of four things:
//
// - a screen pushed over the item, where the state names one (pushedOver):
//   a new entry at the same path, as the item's own Pane button writes;
// - that very screen while it is already in front, as Open pane chosen from
//   the row's menu while the item's pane is pushed over it: no second entry,
//   or Back would have to be pressed twice. It is the very screen where the
//   entry in front names the same view of the same item and session; the
//   pane of another item of the pass, or of another session, is another
//   screen, and an entry;
// - the row of the item the route names, opened while the pass shows another
//   item or has ended: no entry, since the path is that item's already, and a
//   new pass at it, or the row would open nothing;
// - the item already in front: nothing.
//
// A push to any other path is a new entry, and the screen it names makes its
// own pass.
//
// The same holds at every path, the Fleet's among them: a row of the Fleet's
// list pushes its session's detail, its steward's or its topic at the
// Fleet's own path, each a state of a pushed screen (pushedOver) and so an
// entry, and the same row opened twice is one. A steward's detail and a topic
// are named by the steward's name and the topic's with no word beside them,
// so the very screen is the one whose entry names the same view, item,
// session, steward and topic.
export function pushStep(shown: Route, to: Route, state: JsonValue, front: { tag: string | null } | null, entry: HistoryState): { entry: boolean; newPass: boolean } {
  if (routePath(to) !== routePath(shown)) return { entry: true, newPass: false };
  const movedOn = to.name === "item" && front !== null && front.tag !== to.tag;
  const over = cleanHistoryState(state);
  const inFront = over.view === entry.view && over.item_id === entry.item_id && over.session_id === entry.session_id
    && over.steward === entry.steward && over.topic === entry.topic;
  return { entry: pushedOver(over) && !inFront, newPass: movedOn };
}

// The way back from an item's screen, by what its entry's state holds
// (`state`, as cleanHistoryState gave it).
//
// - back: the page pushed the entry, so the list's entry, or the item's own
//   under a screen pushed over it, lies before it, and the browser's own Back
//   is the way.
// - stream: the entry is the page's first. An item opened by its link, a
//   second tab's, a pasted address or a notification's (D14), has nothing of
//   the page before it: the browser's Back would do nothing, or leave the
//   inbox. The way back is the stream, put in the entry's place by the
//   writer a link that names no item already uses (replaceWithPath).
//
// The two are told apart by the state alone, with no count kept beside the
// history, which a reload would lose: every push of a screen on an item's
// route writes the id of its item or what names the screen pushed over it
// (`item_id`; pushedOver), and an entry the browser made by loading the
// address holds neither. A pushed entry keeps its state through a reload,
// and its entries before it, so it still goes back. A screen pushed over the
// Fleet's list goes back the same way, by the same sign.
export function wayBack(state: HistoryState): "back" | "stream" {
  return state.item_id !== undefined || pushedOver(state) ? "back" : "stream";
}

// The entry in place at `pathname` alone: a query or a fragment, the page's
// own or one given with the path, is gone from the URL and so from the
// browser's history, and the entry's state is what may be kept of the state
// it had.
export function replaceWithPath(history: HistoryPort, pathname: string): void {
  const end = pathname.search(/[?#]/);
  history.replaceState(cleanHistoryState(history.state), "", end === -1 ? pathname : pathname.slice(0, end));
}

// The page's title: `Positron item` while a Positron item's screen is shown,
// whose title would be agent text; else `Inbox`, with the unread count once
// hera has sent one above 0.
export function pageTitle(unread: number | null, positronOnScreen: boolean): string {
  return positronOnScreen ? positronItem : documentTitle(unread);
}
