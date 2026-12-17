// What the History's screen draws and does, as plain values and records
// (S5.4; the design, section 8): one row's words and what it offers
// (historyRow); the screen as one value, in the order its parts stand in
// (historyScreen); the selected row, which the keys move (HistorySelection),
// and what a key comes to (historyKeyEffect); the writes its rows start,
// with their wait (HistoryWrites); the question asked before `D-n undo`
// goes (UndoAsked); and the chat a row opens (openHistoryChat). Of
// HistoryView.swift, carried: what its `results`, its `HistoryRow` and its
// `perform` decided. The components draw these and decide nothing.
//
// Nothing here is kept beyond the screen: the history is memory only (the
// design, 7.3). A row's view and the screen's value are made anew of the
// model's view at each drawing; the selection is an item's id; the rows'
// writes hold the items of the last drawing, which go with the next; and
// the question holds
// the item it asks about only until it is answered, the root is covered or
// the session purges.
import type { KeyAction } from "../app/keyMap";
import { Asked } from "../app/asked";
import { openChatFromList } from "../app/openChat";
import type { ChatAsker } from "../app/openChat";
import type { Route } from "../app/routes";
import type { InboxSession } from "../app/session";
import { walkEndedOf } from "../item/goalReview";
import * as L from "../lines";
import { Cell } from "../observe";
import { idleLine } from "../side/header";
import type { KeyHolder } from "../side/keys";
import { NO_MARKS } from "../stream/local";
import { presentRow } from "../stream/row";
import { RowStillness } from "../stream/stillness";
import type { RowPress } from "../stream/stillness";
import { mergeDisplay } from "../positron/merge";
import type { Item } from "../wire/item";
import type { JsonValue } from "../wire/json";
import { formatWireTime } from "../wire/time";
import { answerSaid, historyActions } from "./days";
import type { HistoryAction } from "./days";
import { historyPlaces } from "./model";
import type { HistoryView } from "./model";
import { hasNothing } from "./search";

// A row

// One thing a row offers: the client's own word for it, which the row's
// control carries (`unread`, `chat`, `undo`), the control's name, and the
// action itself.
export interface HistoryRowAction { code: "unread" | "chat" | "undo"; name: string; action: HistoryAction }

// One row of the history as it is drawn.
export interface HistoryRowView {
  // The item's id, its kind as hera sent it, and whether it is a Positron item.
  id: string;
  kind: string;
  positron: boolean;
  // The kind's tag: `POLL`, `YES/NO`, `CHAT`, `NOTICE`, and a kind this build does not know, uppercased; and `ASK` for a session's
  // question that lists no option, which is a poll by its kind and no poll to him (lines.ts, `askTag`; J236, CC-197).
  kindLabel: string;
  // The asker's title as hera sent it; `Positron item` for a withheld Positron snapshot; `gateway` for a notice of the gateway's own.
  title: string;
  // The host after its middle dot.
  host: string;
  // hera's `reason.text`, as it was sent, but that an approval of her own names the option it took by its label where
  // the page holds one (`reasonOf`); null for an item with none.
  reason: string | null;
  // What the row offers, in the history's order (historyActions).
  actions: HistoryRowAction[];
}

// `action` as a row offers it: Mark unread, Chat as an item's own Chat is named, and `Undo D-3`.
function rowAction(action: HistoryAction): HistoryRowAction {
  switch (action.type) {
    case "markUnread": return { code: "unread", name: L.markUnread, action };
    case "chat": return { code: "chat", name: L.chatAction, action };
    case "undoDecision": return { code: "undo", name: L.undoDecision(action.decision), action };
  }
}

// The one line of `item`'s row: hera's `reason.text`, in her words of now (`inTodaysWords`), and an answer of one
// option, his own from the app or an approval of hers, by the label of what it took where the page holds one
// (`answerSaid`, which says when it does); null for an item with none. A purge empties Read whole, rows and all, and what is read again afterwards is served as before:
// no row stands without its options for that.
//
// An item that hera closed as her walk of a task list's review stopped reads her line of that, the receipt of his
// Confirm, and not the reason, which says nothing of it (CC-176; `walkEndedOf`): as the bar of the item's own
// screen does, so that the screen a row opens says what the row said.
function reasonOf(item: Item): string | null {
  const stopped = walkEndedOf(item);
  if (stopped !== null) return stopped;
  return item.reason === null ? null : answerSaid(item, L.inTodaysWords(item.reason.text));
}

// The row of `item` at `nowMs`. Its kind, its title and its host read as
// they read in the stream (presentRow), whose rule for a withheld item and
// for a notice of the gateway's own is the one rule; its line is hera's
// reason (`reasonOf`). A row of Read draws no question: its head is who
// asked and where, and its line what became of the item. `timeZone` is the
// zone that rule reads its times in, of which a row of the history shows
// none.
export function historyRow(item: Item, nowMs: number, timeZone: string): HistoryRowView {
  const shown = presentRow(item, NO_MARKS, nowMs, timeZone);
  return {
    id: item.id, kind: item.kind, positron: item.positron, kindLabel: shown.kindLabel, title: shown.title, host: L.rowHost(shown.host),
    reason: reasonOf(item), actions: historyActions(item).map(rowAction),
  };
}

// The screen

// One day as it is drawn: its start, which tells two days apart, and the
// same moment as a wire time, for the title's exact form; its title; and its
// rows, newest first.
export interface HistoryDayView { startMs: number; at: string; title: string; rows: HistoryRowView[] }

// The History's screen as one value. Its parts stand in this order, which is
// the order the rows' places are counted in (historyPlaces of model.ts): the
// day's line; the model's line; what a search says before its rows, or that
// items of the pages could not be read; each day's title and rows; why a
// later page of a search did not come; the control for the page after; and
// the reconciliation's footer. A part that is null is not drawn.
export interface HistoryScreenModel {
  // A search is on: the field holds words to search for.
  searching: boolean;
  // The text in the search field, as John typed it: the model's, shown in the field and nowhere else.
  typed: string;
  // Recently Answered is on.
  recent: boolean;
  // The day so far.
  today: string | null;
  // Why the pages are not hera's newest; and, in its place, that the page is idle, while it is and no day is drawn.
  line: string | null;
  // A search that is being asked for: the words of what loads, in the rows' place.
  progress: string | null;
  // Why the first page of a search did not come.
  searchLine: string | null;
  // How many items could not be read: of a search's pages while a search has found any, else of the history's.
  unreadable: string | null;
  // hera has no hit for the words; or, with no search on, the history was read through and lists nothing.
  nothing: string | null;
  days: HistoryDayView[];
  // Why the page after a search's rows did not come.
  pageLine: string | null;
  // hera has a page after those shown.
  more: boolean;
  // A page is on its way.
  loading: boolean;
  // The day's reconciliation of Discord pages against the app's items.
  footer: string | null;
  // The ids of the items whose rows are drawn, in the order drawn: what the keys move over.
  ids: string[];
}

// The screen of `view`, the model's view, at `nowMs` in `timeZone`. Every
// end of a search is a part (search.ts): asked for, the first page that did
// not come, hits that could not be read, no hit at all, and a later page
// that did not come. Items of the history's own pages that could not be
// read are counted only while no search is on, as the places count them.
//
// `idle` says that the page may show no text now, as the screen reads it of
// the session; a caller that leaves it out says that it may. Every purge
// empties the history's model, and a page that may show no text reads
// nothing until John touches it: while no day is drawn on such a page the
// line is the idle line, in the model's line's place and whatever that line
// is, as on the Fleet's list (`idleLine` of side/header.ts; W7's Task 26).
// It stands only over a list with no row, so no row's place counts it.
//
// `copies` are the Positron copies with their text that the session holds in
// memory, by item id (the session's `rowCopies`): a row is drawn from the
// newer of the page's snapshot and its copy (mergeDisplay), as a row of the
// stream is, so that a work session's row says which session it was.
export function historyScreen(view: HistoryView, nowMs: number, timeZone: string, idle: boolean = false,
  copies: ReadonlyMap<string, Item> = new Map<string, Item>()): HistoryScreenModel {
  const search = view.search, results = search?.type === "found" ? search.results : null;
  const unreadable = search === null ? view.unreadable : results?.unreadable ?? 0;
  const days = view.days.map((day) => ({ startMs: day.startMs, at: formatWireTime(day.startMs), title: day.title, rows: day.items.map((item) => historyRow(mergeDisplay(item, copies.get(item.id) ?? null), nowMs, timeZone)) }));
  return {
    searching: search !== null, typed: view.typed, recent: view.recent, today: view.today, line: idleLine({ held: days.length > 0, idle }) ?? view.line,
    progress: search?.type === "asking" ? L.search : null,
    searchLine: search?.type === "failed" ? search.line : null,
    unreadable: unreadable > 0 ? L.itemsCouldNotBeRead(unreadable) : null,
    // With no search on: a history that was read back past today's start (`today`), that has no page after, that holds no item the page could not
    // read, that nothing stands against (`line`), and that lists no row, his own filter to what he answered among it. Then it says so, where the
    // screen stood with its field and no word. While a read is out, and before the first has ended, nothing is said.
    nothing: results !== null ? (hasNothing(results) ? L.searchFoundNothing : null)
      : search === null && days.length === 0 && view.today !== null && !view.loading && !view.hasMore && unreadable === 0 && view.line === null && !idle ? L.nothingAnsweredInThreeDays : null,
    // The footer stands under the rows: while the first read is out, no row held yet and the day's line not known, it is not drawn where the rows
    // will come, to be moved down by them. Once a read has ended it stands through every later one, with rows over it or with none.
    days, pageLine: results?.pageLine ?? null, more: view.hasMore, loading: view.loading,
    footer: view.loading && days.length === 0 && view.today === null ? null : view.footer,
    ids: days.flatMap((day) => day.rows.map((row) => row.id)),
  };
}

// The selected row, and the keys

// The selected row of the History's list, which the keys act on: a screen's
// own, held in memory, and by its item's id alone.
//
// A screen that goes because it pushed the screen now in front hands that id
// to the model with its scroller's offset (HistoryPlace of model.ts; John's
// decision J53), and the screen made anew at John's return sets its
// selection from the place it takes (`select`). Such a row is selected on
// the same terms as any: where the list draws it no more, having gone back
// to its run or left a kept search meanwhile, the first `follow` lets it go.
export class HistorySelection {
  // The id of the item whose row is selected; null while none is.
  readonly selected = new Cell<string | null>(null);

  // Selects the row of the item `id`, or none. The row already selected stays as it is, and its listeners are told nothing.
  select(id: string | null): void {
    this.selected.set(id);
  }

  // The selection once the list draws the rows of `ids`: kept while its row
  // is drawn, and let go otherwise, as when its item was marked unread or a
  // search hid it, so that no key acts on a row John cannot see.
  follow(ids: readonly string[]): void {
    const selected = this.selected.get();
    if (selected !== null && !ids.includes(selected)) this.selected.set(null);
  }
}

// What a key comes to on the History; null for a key that does nothing there.
//
// - select: the row of the item `id` becomes the selected one, takes the focus and is brought into view.
// - open: the row of the item `id` is opened: its item's screen.
// - undo: John's latest write is undone within its hold.
// - cancel: the question asked before `D-n undo` is closed, and nothing is sent.
// - leaveSearch: the search field is emptied and left.
// - search: the focus goes to the search field.
//
// No effect is a way back: the History is a root of the navigation and has
// none of its own (W5's fix wave, X15).
export type HistoryKeyEffect = { type: "select"; id: string } | { type: "open"; id: string } | { type: "undo" } | { type: "cancel" } | { type: "leaveSearch" }
  | { type: "search" } | null;

// What `action` comes to, with `holder` holding the keys (keyHolder of
// side/keys.ts, for the list `history`), the list drawing the rows of
// `rows`, in their order, with the row of `selected` selected, `asked`
// saying whether the question before `D-n undo` stands over the list, and
// `searchFocused` whether the search field has the focus.
//
// - Under the question only Escape is the screen's, and cancels it: no key
//   confirms an undo, and none moves a row behind the dialog.
// - J and K (`next`, `previous`) select the row after and before the
//   selected one, and Return and O (`open`) open the selected row, each only
//   while the list holds the keys. With none selected, or one the list no
//   longer draws, each goes to the first row, so that Return opens no row
//   John has not seen selected. Past either end, and with no row drawn,
//   nothing.
// - Z is the strip's Undo, and `/` puts the focus in the search field.
// - Escape with the focus in the search field empties and leaves it. With
//   the focus elsewhere it comes to nothing: the key is not taken and stays
//   the browser's, as on the Fleet's list and on the stream's root, the
//   History being a root with nothing of its own to close. G then I,
//   Cmd-1 and the navigation leave the History.
//
// Every other action comes to nothing: a row of the History has no answer
// to give, and what it offers is its own buttons'.
export function historyKeyEffect(action: KeyAction, p: { holder: KeyHolder; rows: readonly string[]; selected: string | null; asked: boolean; searchFocused: boolean }): HistoryKeyEffect {
  if (p.asked) return action.type === "escape" ? { type: "cancel" } : null;
  switch (action.type) {
    case "next":
    case "previous":
    case "open": {
      const [first] = p.rows;
      if (!p.holder.listHolds || first === undefined) return null;
      const at = p.selected === null ? -1 : p.rows.indexOf(p.selected);
      if (p.selected === null || at === -1) return { type: "select", id: first };
      if (action.type === "open") return { type: "open", id: p.selected };
      const to = p.rows[action.type === "next" ? at + 1 : at - 1];
      return to === undefined ? null : { type: "select", id: to };
    }
    case "undo": return { type: "undo" };
    case "search": return { type: "search" };
    case "escape": return p.searchFocused ? { type: "leaveSearch" } : null;
    default: return null;
  }
}

// The rows' writes

// What the screen reads of a pointer's event over its list: the point of the
// window it is at, what kind of pointer it is, as the browser names it
// (`mouse`, `pen`, `touch`), and whether it is coming down.
export interface PointerSeen { x: number; y: number; type: string; down: boolean }

// The writes the rows of one History screen start: Mark unread, Chat's
// opening of a chat, and `D-n undo`, whose press asks first (UndoAsked). A
// press is taken only where the list's stillness takes it, on the item as
// its row was last drawn, and never on a row a write of which is under way;
// a row's write controls are drawn waiting while either holds them
// (`waits`). The screen tells this record of each drawing (`drew`) and of
// the pointer over its list (`pointer`), and draws again when `busy`
// changes and once the first wait that runs has had its time (`waitsFor`).
// The items of the last drawing are held, as the drawing itself is, until
// the next: after a purge the screen draws the model's empty view, and they
// go. A write that rejects and a listener of `busy` that
// throws stop nothing, as with the alarms' acknowledgements (AlarmAcks of
// health/controls.ts): each is handed to `onFault`, the row's wait ends, and
// no id is left in `busy` with no write begun.
export class HistoryWrites {
  // The list's stillness, which the screen feeds the pointer's moves.
  readonly still = new RowStillness();
  // The ids of the items a write of whose row is under way.
  readonly busy = new Cell<ReadonlySet<string>>(new Set<string>());

  readonly #now: () => number;
  readonly #onFault: ((error: unknown) => void) | undefined;
  // Each item of the last drawing, by id.
  #items: ReadonlyMap<string, Item> = new Map<string, Item>();

  // `now` is the page's clock, in milliseconds since the epoch; `onFault` is
  // handed what a row's write rejects with, or throws, and what a listener
  // of `busy` throws.
  constructor(now: () => number, onFault?: (error: unknown) => void) {
    this.#now = now;
    this.#onFault = onFault;
  }

  // The screen drew `view`, now.
  drew(view: HistoryView): void {
    const { rows, places } = historyPlaces(view);
    this.#items = new Map(view.days.flatMap((day) => day.items).map((item) => [item.id, item]));
    this.still.note(rows, this.#now(), places);
  }

  // The screen drew no row, now: the decision log stands in the rows' place
  // (history/decisions.ts). No row has an item for a press, and the list's
  // stillness holds none at any place: the rows he turns the log off to
  // come to their places then, by his own press, and wait their settle
  // time from it (J139), as the rows that Recently Answered brings back do.
  drewNone(): void {
    this.#items = new Map<string, Item>();
    this.still.note([], this.#now(), 0);
  }

  // The item `id` as its row was last drawn; null for one that is not drawn.
  item(id: string): Item | null {
    return this.#items.get(id) ?? null;
  }

  // A pointer was seen over the list, moving or coming down, over the row
  // of the item `id` or over none. The list's stillness is told, by which a
  // click on a row's button acts at once only if the pointer has really
  // moved over that row since the row came to its place: a row that slid
  // under a pointer at rest takes no click for its rest time
  // (stream/stillness.ts, REST_MS).
  //
  // The History's buttons are always shown, since a phone has no pointer
  // that hovers, so a finger presses them too. A finger that comes down was
  // nowhere over the list before: it has come to the row it is on, though
  // it is the first pointer the list sees and though it comes down at the
  // point the last one was seen at. The stillness is told so by a sight of
  // the pointer at no point of the window, over no row, before the press
  // itself. The settle time and the click's own count hold a hurried second
  // tap as they hold a second click.
  pointer(id: string | null, seen: PointerSeen): void {
    if (seen.down && seen.type === "touch") this.still.pointer(null, Number.NaN, Number.NaN);
    this.still.pointer(id, seen.x, seen.y);
  }

  // Whether the write controls of the row of the item `id` wait now, and are
  // drawn so: a write of the row is under way, or the row has just come to
  // its place or to another version of its item.
  waits(id: string): boolean {
    return this.busy.get().has(id) || this.still.waiting(id, this.#now());
  }

  // Whether those controls wait for the list's settle time alone, with no
  // write of the row under way: they take no press, and are drawn as ready
  // (ui/look/Button.tsx).
  settles(id: string): boolean {
    return !this.busy.get().has(id) && this.still.waiting(id, this.#now());
  }

  // The item to act on for `press` on a write control of the row of the
  // item `id`: the item as the row was drawn, where no write of the row is
  // under way and the list's stillness takes the press; null otherwise.
  taken(id: string, press: RowPress): Item | null {
    if (this.busy.get().has(id)) return null;
    const item = this.#items.get(id);
    return item !== undefined && this.still.takes(id, press, this.#now()) ? item : null;
  }

  // A write the row of the item `id` starts by `press`: where the press is
  // taken, `write` is run on the item as the row was drawn, and the row's
  // controls wait until it has ended. It says whether the press was taken.
  run(id: string, press: RowPress, write: (item: Item) => Promise<unknown>): boolean {
    const item = this.taken(id, press);
    return item !== null && this.during(id, () => write(item));
  }

  // A write of the row of the item `id` whose press was taken before, as a
  // `D-n undo` once John has confirmed it: `write` is run, unless a write of
  // the row is under way, and the row's controls wait from here, before
  // anything is waited for, until it has ended. It says whether it was run.
  // What the write rejects with, or throws, is handed on, and the row's wait
  // ends all the same.
  during(id: string, write: () => Promise<unknown>): boolean {
    if (this.busy.get().has(id)) return false;
    this.#setBusy(new Set([...this.busy.get(), id]));
    void (async () => {
      try {
        await write();
      } catch (error) {
        this.#fault(error);
      } finally {
        this.#setBusy(new Set([...this.busy.get()].filter((one) => one !== id)));
      }
    })();
    return true;
  }

  // How long from now until the first of the rows' waits that run has had its time; null while no row waits.
  waitsFor(): number | null {
    return this.still.waitsFor(this.#now());
  }

  // Sets `busy`. What a listener throws is handed on, and the press goes on:
  // the id is never left in `busy` with no write begun to end it.
  #setBusy(next: ReadonlySet<string>): void {
    try {
      this.busy.set(next);
    } catch (error) {
      this.#fault(error);
    }
  }

  // Hands `error` on. What `onFault` throws in turn has nowhere further to go.
  #fault(error: unknown): void {
    try {
      this.#onFault?.(error);
    } catch {
      // Nothing is left to tell.
    }
  }
}

// The question before `D-n undo`

// The question as a drawing shows it: the item it asks about, by its id;
// the question, `Confirm: undo decision D-3.`; the name of its act, `Undo
// D-3`; whether that act waits; and the control that asked, which takes the
// focus back, as the screen names it.
export interface UndoQuestion<O> { itemId: string; question: string; action: string; waits: boolean; opener: O | null }

// The `D-n undo` John has asked for and not yet confirmed (S5.4, C11.6): a
// steward's decision is undone only once he has confirmed it. The screen
// opens the question here (`ask`), draws what `drawn` gives it as the look's
// one sheet, and makes the undo only on the item `confirm` hands it.
//
// The question's wait and its cover are the one record's of a question
// asked before an act (Asked of app/asked.ts), which this is a record over:
// its act takes nothing for SETTLE_MS after it opens, where the row's own
// button stood, and is drawn waiting meanwhile; the drawing that covers the
// root draws none, and lets go of the question for good; and an open and a
// close move `changes` on. What is this record's own: only an item that
// offers the undo is asked about; the question's words; and the purge. The
// question holds an item, with hera's words in it: a purge of the session
// takes it away, as it takes everything hera served.
export class UndoAsked<O> {
  // Counts the opens and the closes.
  readonly changes: Cell<number>;

  // What is asked: the item, its decision's `D-n`, and the control that asked.
  readonly #asked: Asked<{ item: Item; decision: string; opener: O | null }>;
  readonly #unsubscribe: () => void;

  // `purges` is the session's count of purges; `now` the page's clock, in
  // milliseconds since the epoch; `onFault` is handed what a listener of
  // `changes` throws.
  constructor(purges: { subscribe: (listener: (count: number) => void) => () => void }, now: () => number, onFault?: (error: unknown) => void) {
    this.#asked = new Asked(now, onFault);
    this.changes = this.#asked.changes;
    this.#unsubscribe = purges.subscribe(() => void this.#asked.cancel());
  }

  // Asks before the `D-n undo` that `item` offers, `opener` being the
  // control that asked, in place of any question that stands; the act's
  // wait begins now. It says whether it asked: not for an item that offers
  // no undo, and not once the screen has gone.
  ask(item: Item, opener: O | null): boolean {
    const undo = historyActions(item).find((action) => action.type === "undoDecision");
    if (undo === undefined || undo.type !== "undoDecision") return false;
    return this.#asked.ask({ item, decision: undo.decision, opener });
  }

  // Whether the question stands over the list: under it only Escape reaches
  // the list (section 8). It is asked at each press, and says so from the
  // open itself, drawn yet or not.
  covers(): boolean {
    return this.#asked.covers();
  }

  // How long from now until the act's wait has had its time, when the screen is to be drawn again; null while it does not wait.
  waitsFor(): number | null {
    return this.#asked.waitsFor();
  }

  // What stands in a drawing, `hidden` while the page is hidden and the
  // root covered: the question, or null for none. Under the cover the
  // question is let go of here, for good.
  drawn(hidden: boolean): UndoQuestion<O> | null {
    const drawn = this.#asked.drawn(hidden);
    if (drawn === null) return null;
    const { item, decision, opener } = drawn.what;
    return { itemId: item.id, question: L.confirmUndoDecision(decision), action: L.undoDecision(decision), waits: drawn.waits, opener };
  }

  // John confirmed: the item whose decision is to be undone, as its row was
  // drawn when he asked, and the question closes; null, with the question
  // left standing, while its act waits, and null with none asked.
  confirm(): Item | null {
    return this.#asked.confirm()?.item ?? null;
  }

  // Cancel, Escape, the scrim and the close button: the question closes and nothing is sent. It says whether one stood.
  cancel(): boolean {
    return this.#asked.cancel();
  }

  // The screen has gone: the question goes with it, no purge is heard and nothing is asked again.
  gone(): void {
    this.#asked.gone();
    this.#unsubscribe();
  }
}

// The chat a row opens

// Opens the chat that `item`'s Chat opens, from its row in the history, and
// pushes the chat's screen (S5.4, S6.9; C3.3): an answered question cannot
// be unanswered, so the history offers Chat, to send a correction.
//
// hera is asked by the one opener of a chat asked from a list
// (openChatFromList of app/openChat.ts), as the History's: it asks through
// the flow, says a refusal's line and the line of a chat whose path cannot
// be had on the session's passing line, the page's notice, and tells the
// session that Chat opened on the item is a correction of John's answer to
// it (S5.6).
//
// Each of its two waits may last seconds. Only with both behind it is it
// judged whether the chat is still pushed: while the History is still in
// front (`inFront`, the screen's to say, false once it has gone), so that a
// chat asked on the History never comes over a root or an item John has
// gone to meanwhile; and while the page may show text (`shows`), so that a
// call that comes back once the page is hidden pushes no chat that would
// read Positron text after the purge. The chat is then pushed at its own
// tag's path with its id and nothing else, as a chat that was not held: no
// held Chat's return stands over it.
//
// `push` is called here only, with every check behind it. The History's
// screen hands its own, which notes that the screen is the one pushing
// before it pushes (J53): so the History keeps its search, its selected row
// and its place under a chat it did open, and under none that was refused,
// had no path, or came back after John had gone elsewhere.
export async function openHistoryChat(session: ChatAsker & Pick<InboxSession, "shows" | "heldChatPushed">, item: Item, inFront: () => boolean,
  push: (to: Route, state: JsonValue) => void): Promise<void> {
  const opened = await openChatFromList(session, { item, sessionId: null });
  if (opened.chatId === null || !inFront() || !session.shows.get()) return;
  session.heldChatPushed.set(null);
  push({ name: "item", tag: opened.tag }, { v: 1, item_id: opened.chatId });
}
