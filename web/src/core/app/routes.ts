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
// The item's screen moves on to other items as its pass goes, and tells the
// page which is in front (`front`: its tag, null once the pass has ended;
// and null for the whole while no item's screen has said). The entry follows
// the pass (passOwed, passStep), so an item's route names the item in front,
// but for three whiles in which it names the one the pass showed before: the
// drawing before the entry has followed; under a screen pushed over the
// item, whose entry is that screen's, while the pass moves beneath it; and
// once the pass has ended, which leaves the entry at its last item. So a
// push to the path already shown is one of four things:
//
// - a screen pushed over the item, where the state names one (pushedOver):
//   a new entry at the same path, as the item's own Pane button writes;
// - that very screen while it is already in front, as Open pane chosen from
//   the row's menu while the item's pane is pushed over it: no second entry,
//   or Back would have to be pressed twice. It is the very screen where the
//   entry in front names the same view of the same item and session; the
//   pane of another item of the pass, or of another session, is another
//   screen, and an entry;
// - the row of the item the route names, opened in one of those three
//   whiles, while the item's screen shows another item or none: no entry,
//   since the path is that item's already, and a new pass at it, or the row
//   would open nothing;
// - the item already in front: nothing.
//
// A push to any other path is a new entry, and the screen it names makes its
// own pass. The row of an item the pass has left behind is such a push, the
// item the pass began at among them: the path is the item's in front, so
// that row is a new entry, and Back from it returns to the item the pass had
// come to.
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

// What a press on a push's card comes to (the design, 10.2; John's decision
// J64 of 2026-11-24), on a page whose route is `shown` and whose entry in
// front holds `entry`: the worker told the page the route `told`, the stream
// or an item (routeToldByWorker), and the root opens it with a state that
// holds nothing. It is pushStep's answer for such a push, with one
// difference: where the path told is the one shown and a screen pushed over
// it is in front (pushedOver: a pane, a session's detail, a steward's or a
// topic), an entry is written. pushStep alone writes none there, the path
// being the one shown and the state naming no screen, and the card would
// leave the side screen in front.
//
// The new entry is at the same path and holds nothing, so it names no side
// screen: the item, or the stream, is in front, the item at the card's own
// where the pass had moved on beneath the side screen or ended (`newPass`,
// as pushStep says it), and its own way back is the stream, as from any
// card and any link (wayBack). The side screen's entry stays under the new
// one, one Back of the browser away. No history is walked back: the page
// keeps no count of the screens stacked over an item, and each entry walked
// through would mount its screen and read hera for it.
//
// The rule is the card's, and pushStep is unchanged: a push of a state that
// holds nothing to the path shown still writes nothing. The one other asker
// that writes an entry there is the list's row, pressed where the pass
// moved on beneath the side screen (listStep).
export function toldStep(shown: Route, told: Route, front: { tag: string | null } | null, entry: HistoryState): { entry: boolean; newPass: boolean } {
  const step = pushStep(shown, told, { v: 1 }, front, entry);
  return routePath(told) === routePath(shown) && pushedOver(entry) ? { entry: true, newPass: step.newPass } : step;
}

// What an open asked from the stream's list comes to, on a page whose route
// is `shown` and whose entry in front holds `entry`: the list asked for the
// screen `to` with `state`, as a row's open, its menu's Open pane and its
// Chat do. It is a push, by the step pushStep makes of it, but for one row,
// the one of the item that lies under a side screen:
//
// From 700 the list stands beside the detail, so the row of the item that
// lies under its own pane, or under a session's detail, a steward's or a
// topic, is a row John can press. Its open asks for the item's own screen,
// by a state that names no screen, at the path already shown, and a push of
// that writes no entry (pushStep): the row was dead, and the side screen
// stayed in front (the other half of the W2 review's N1, which the parity
// pass's case 29 found). What the press comes to there is told by what the
// item's screen under the side screen has in front (`front`: its tag, null
// once its pass has ended; and null while that screen has not said):
//
// - That very item, or nothing said yet: `back`, the way back, the page's
//   own. The item's own entry lies under the side screen's, so the open is
//   the way back to it, as a panel's title over its own item is
//   (openPanelItem of core/side/screens.ts; X10 of W4's fix wave). One Back
//   is taken, and no count of the screens stacked over an item is kept:
//   under a side screen that was itself pushed over another, the way back
//   is to that one.
// - Another item, or none: the pass moved on beneath the side screen, or
//   ended. An Undo pressed on the item's screen does it, where hera answers
//   it only once a side screen has been pushed over the item: the pass
//   beneath then goes back to the item of the write. Back would show
//   another item than the row's, or none, and a push would begin a new pass
//   beneath the side screen and leave that screen in front: the row dead on
//   its first press still (the whole-branch review's C12). So it is one
//   entry written over the side screen, in the shape of a card's (toldStep;
//   J64): at the same path, with the row's own state, which names the item
//   and no side screen, and on a new pass at the row's item. The side
//   screen's entry stays under the new one, one Back away, and no history is
//   walked back.
export function listStep(shown: Route, to: Route, state: JsonValue, front: { tag: string | null } | null, entry: HistoryState): "back" | { entry: boolean; newPass: boolean } {
  if (to.name !== "item" || routePath(to) !== routePath(shown) || !pushedOver(entry) || pushedOver(cleanHistoryState(state))) return pushStep(shown, to, state, front, entry);
  return front === null || front.tag === to.tag ? "back" : { entry: true, newPass: true };
}

// The item the entry in front is owed, on a page whose route is `shown` and
// whose entry in front holds `entry` (as cleanHistoryState gave it): the
// entry follows the pass (the parity plan's decision 7; John's J56). `front`
// is what the item's screen says its pass shows, the item's id and its tag,
// each null once the pass has ended; null while that screen has said
// nothing. The item's tag and id where the pass shows another item than the
// path names; null where the entry is owed nothing:
//
// - on every route but an item's;
// - while the item's screen has not said, once its pass has ended, which
//   leaves the entry at the pass's last item, and for an item whose tag the
//   page does not know;
// - while the item in front is the one the path names;
// - while a screen pushed over the item is in front (pushedOver): that entry
//   is the screen's own, a pane's names the item it was pushed over, and the
//   item's entry lies beneath it, where the page cannot write. That entry is
//   owed the item the pass came to once it is in front again.
export function passOwed(shown: Route, entry: HistoryState, front: { id: string | null; tag: string | null } | null): { tag: string; itemId: string } | null {
  if (shown.name !== "item" || pushedOver(entry) || front === null || front.id === null || front.tag === null || front.tag === shown.tag) return null;
  return { tag: front.tag, itemId: front.id };
}

// What the entry in front, which holds `entry`, is replaced with as the pass
// moves to the item `to` (replaceWithPath): that item's path, and the state
// with that item's id in the place of the one it named, its other members
// kept. A move of the pass writes no new entry, so Back leaves the pass in
// one step from wherever it stands; a reload shows the item John was on; and
// a chat pushed from that item has that item's entry beneath it.
//
// An entry that names no item gains none: it is the page's first, an item
// opened by its link, whose way back is the stream in its place (wayBack),
// and it stays so while its pass moves. `entry` is left as it was. A tag out
// of form makes no path, and this throws (routePath).
export function passStep(entry: HistoryState, to: { tag: string; itemId: string }): { path: string; state: HistoryState } {
  const path = routePath({ name: "item", tag: to.tag });
  return { path, state: cleanHistoryState(entry.item_id === undefined ? entry : { ...entry, item_id: to.itemId }) };
}

// The pass that the item's screen walks, as the root keeps it: `tag`, the
// tag of the item the pass began at, null on a route that is no item's, and
// `count`, the passes begun so far. The item's screen makes its model anew,
// on a new pass, whenever either changes. The route's own tag cannot tell
// it: the entry follows the pass, and the path with it, while the pass is
// the same one.
export interface PassAt { tag: string | null; count: number }

// The pass after the page, whose route was `shown` and whose pass was `at`,
// came to stand at the route `to` by anything but the pass's own move: a
// push, an entry of the navigation, the browser's Back or Forward, the
// stream put in an item's place. `newPass` is pushStep's, for a push.
//
// - A route that is no item's has no pass; the count is kept, so that the
//   next pass at the same item is another.
// - The path already shown, with no new pass asked: the pass as it stands,
//   the very record. A screen pushed over the item and the way back from it
//   are that, and so the item under a pane keeps its pass.
// - Anything else is a new pass at the item `to` names: another item's path,
//   the item the pass before began at among them, and the path shown where
//   pushStep asks for a new pass.
//
// The entry's own following of the pass (passStep) changes the route's tag
// and not the pass: the root asks nothing here for it.
export function passAt(at: PassAt, shown: Route, to: Route, newPass: boolean): PassAt {
  if (to.name !== "item") return { tag: null, count: at.count };
  if (!newPass && at.tag !== null && shown.name === "item" && shown.tag === to.tag) return at;
  return { tag: to.tag, count: at.count + 1 };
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
// it had; or, where `state` is handed in, as for an entry that follows the
// pass (passStep), what may be kept of that.
export function replaceWithPath(history: HistoryPort, pathname: string, state?: HistoryState): void {
  const end = pathname.search(/[?#]/);
  history.replaceState(cleanHistoryState(state ?? history.state), "", end === -1 ? pathname : pathname.slice(0, end));
}

// What a pairing's completion comes to (the design, 5.2), on a page whose
// route is `shown`, at the moment hera has taken the device and its key is
// the page's own: the route the page stands at from now on, or null where it
// stays as it is and nothing is written.
//
// hera's link opens the page at `/pair`, which is no root's: the frame of a
// paired page draws no list at it and no detail, so a page that stayed there
// stood under the navigation with its list empty, though the Inbox's entry
// counted its items, until John pressed Inbox. So on that route the stream
// is put in the entry's place (replaceWithPath), and the page shows the
// inbox. The entry is replaced and none is written: Back does not return to
// a link that is spent, and the history is no longer by one. The fragment
// that held the code left the URL at the page's start, so no entry holds the
// code afterwards. The stream's entry is a root's own, with a state that
// holds nothing, whatever the pairing's entry held: it names no item and no
// screen pushed over the stream, and its way back is the stream's (wayBack).
//
// The rule is the route's alone, whichever pairing completed there: a
// browser's first, one that replaces a pairing, and one that a rewound
// audit's alarm asked for (J51). On every other route the page draws that
// route's own screen once it is paired, and stays: a link pasted into the
// unpaired screen's field, at the stream's path or a root's, and one pasted
// over Health. Nor is a paired page moved that merely stands at `/pair`
// with no pairing made there: the root asks this at a completion and at no
// other time.
export function replaceWhenPaired(history: HistoryPort, shown: Route): Route | null {
  if (shown.name !== "pair") return null;
  const stream: Route = { name: "stream" };
  replaceWithPath(history, routePath(stream), cleanHistoryState(null));
  return stream;
}

// Whether the item on screen is a Positron item, for the title (P9; C11.7),
// on a page whose route is `shown`. `said` is what the item's screen has
// said of the pass in front, null while it has said nothing of it; `rows`
// are the stream's rows as the session holds them; `stands` is what that
// screen last said it shows, under whatever pass it said so, null while it
// has said nothing or has gone.
//
// The item's screen says what it shows once it has a model of the item,
// which it makes after the root has drawn, so the drawing that opens an item
// has no word of it yet: the caller hands in as `said` only what was said
// under the pass in front (saidUnder of ui/keys.ts), and never what the
// screen of an earlier pass said, which is of an item that is in front no
// more. Until that screen has said, the rows answer for the item the path
// names, so that a Positron item opened over a personal one is known in the
// drawing that opens it, and the title reads `Positron item` in that drawing
// (its count before the words since J224; until then it carried none there).
// From then the screen's word is the judgement, whatever the rows say of the
// path's item: the pass moves on from it, and the entry's path follows a
// drawing later. A move of the pass begins no new pass, so the rows are not
// asked there: the screen says the item it came to as its own drawing is
// committed, and the caller draws again before the browser paints
// (ItemScreen.tsx and App.tsx), so that this judgement is of the item John
// sees. An item the rows do not hold, as one opened by its link before the
// stream has it, is known for no Positron item until its screen says.
//
// The item's screen is one screen through every pass, and it lets go of the
// item of the pass before only after the drawing that begins the next has
// been painted. So while what it stands at is a Positron item, the judgement
// holds, whatever the rows say of the item the new pass begins at: a
// personal item opened over a Positron one, from its row, by a card or by
// the browser's Back, is titled `Positron item` still for the drawing in
// which the Positron item's screen still stands. That screen says what it shows as each drawing
// of its own is committed, so the hold ends in the drawing that lets the
// Positron item go. The hold is to `Positron item` alone: a personal item
// that still stands hides nothing of what the rows say of a Positron item
// opened over it.
//
// On every other route no item's screen is shown.
export function positronInFront(shown: Route, said: { positron: boolean } | null, rows: readonly { tag: string; positron: boolean }[],
  stands: { positron: boolean } | null): boolean {
  if (shown.name !== "item") return false;
  if (stands !== null && stands.positron) return true;
  return said === null ? rows.some((item) => item.tag === shown.tag && item.positron) : said.positron;
}

// The page's title: `Positron item` while a Positron item's screen is shown,
// whose title would be agent text; else `Inbox`. Before either stands the
// count, once there is one above 0 (J224): `(9) Inbox`, `(9) Positron item`.
// The count is a number of rows and no word of any session.
export function pageTitle(unread: number | null, positronOnScreen: boolean): string {
  return documentTitle(unread, positronOnScreen ? positronItem : undefined);
}
