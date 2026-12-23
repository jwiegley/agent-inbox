// The stream's screen as one value (S5.1 to S5.3, S5.7; J91; the design,
// 7.4 and section 8): what StreamScreen.tsx draws, row for row, in the words
// it shows. The model says which items are in the stream (model.ts), and
// the list as it stands while it is shown says which rows are drawn, where,
// and of what (stable.ts): each row at the place it was first drawn, for
// as long as its item is in the stream and not a moment longer (J100), and
// what came since after everything else. This file puts them together and
// composes nothing of its own but through lines.ts.
//
// A row presents the copy mergeDisplay picks of the stored snapshot and the
// copy in memory (C1.6), a choice the list makes once, as it draws the row
// (stable.ts's `shown`): an item's row carries the item it was drawn from,
// and the stream's screen makes a row's answer on that item and on no other
// (7.6 item 4), whatever the session holds by the press.
import type { Layout } from "../app/layout";
import { answerInThePaneHeading, changedInThePane, flaggedWord, hm, hms, inbox, newRows, notSentReview, rowChanged, rowGone, rowState, streamClear, unreachableSince } from "../lines";
import { mergeDisplay } from "../positron/merge";
import type { Item } from "../wire/item";
import { parseWireTime } from "../wire/time";
import { SECTIONS } from "./local";
import type { LocalState, Run, Section } from "./local";
import { rowId } from "./model";
import type { StreamView } from "./model";
import type { RowPresentation } from "./row";
import type { RowActions } from "./rowActions";
import type { ItemSlot, Slot, StableStream, Stale } from "./stable";

// A row as the screen draws it. `key` is its identity in the list (stable.ts).
//
// - item: an item's row. `state` is what a reader of the page hears after the
//   row's label, why it is dimmed and `unopened`, or null for neither. `item`
//   is the item the row was drawn from, the one its words are of, and
//   `grouped` says that the row stands in its unreachable host's group, whose
//   items no one can answer. `run` is the run hera puts the item in, by
//   which a blocking one is told from the others of its section. `actions`
//   are what the row offers, as the list drew them with the row (stable.ts).
// - group: an unreachable host's row at the end of its section. `rows` are
//   its items' rows while the group is open, and none while it is shut.
// - review: the outbox's answers too old to go by themselves, for as long as
//   there are any.
//
// No row is kept for an item John has dealt with (J100). A row that stood and
// whose item hera took, or that offers answers and whose item reads or
// offers otherwise now, stands on as a row of what was (`was`; stable.ts):
// drawn as it was last drawn, of the `row` and the `actions` it had, inert,
// with `line` saying what became of its item. It holds a place and is no
// item's: no write, no key and no selection is of it.
export type ItemRow = { type: "item"; key: string; itemId: string; row: RowPresentation; state: string | null; positron: boolean; item: Item; grouped: boolean; run: Run;
  actions: RowActions;
  // Whether the row is drawn of its item's text: false for a Positron row whose text is away, which the screen holds to the height it had (ui/look/keptBox.ts).
  // And whether it reads otherwise than when it came to stand (stable.ts, `held`), which the screen holds to that height too.
  whole: boolean; held: boolean };
export type WasRow = { type: "was"; key: string; itemId: string; stale: Stale; line: string; row: RowPresentation; item: Item; run: Run; actions: RowActions; whole: boolean;
  held: boolean };
// An unreachable host's group: its line, whether John has it open, and its rows while he has. `opens` is the key its
// opening is kept under. A group of what was (stable.ts: its host is reachable again, or hera took its items) is
// drawn as it was last drawn, with the line it had, under `stale`, the line that says what became of it, and with
// rows of what was inside it; `opens` is then the key it stood under, so that it stays as open or as shut as he had it.
export type GroupRow = { type: "group"; key: string; host: string; line: string; open: boolean; opens: string; stale: string | null; rows: (ItemRow | WasRow)[] };
export type ScreenRow = ItemRow | WasRow | GroupRow | { type: "review"; key: string; line: string };

// The screen. The sections that had a row at the list's fresh open, in the
// page's order (J82): the questions, the chats, the notices, each with its
// header's line and its rows; and after them `new`, under its own head,
// the rows that came while the list was shown (J91), where there are any.
// `clear` is the line of an empty stream, or null; `gathering` says that
// the list has drawn nothing yet, while it waits for what its first
// drawing shows.
export interface StreamScreenModel { sections: { section: Section | "new"; header: string; rows: ScreenRow[] }[]; filterBar: string | null;
  clear: string | null; gathering: boolean }

// How long the row a link arrived at keeps its ring (the look-and-feel addendum, section 6).
export const ARRIVED_FOR_MS = 4_000;

// The arrival a link is owed (the look-and-feel addendum, section 6): the row
// of the item the page was opened at is centred in the list and ringed, once.
// It is the page's and no one screen's. The stream's screen is drawn anew at
// each return to the Inbox, and when a window of one column is widened, and
// none of those is the link's arrival: so the tag is owed until the arrival
// is made, or until what the page shows says that it will not be, and to no
// screen after.
export class LinkArrival {
  #tag: string | null;

  // `tag` is the tag of the item the page was opened at; null for a page opened at no item.
  constructor(tag: string | null) {
    this.#tag = tag;
  }

  // The tag whose row is still owed the arrival; null once it is made or has lapsed.
  get tag(): string | null {
    return this.#tag;
  }

  // What the page shows now: one column or a list beside its detail, and the
  // item of `shownTag` or none. Under 700 the item's own screen is the
  // arrival, and no row's; and a page that has gone on to another item, or to
  // none, has left the link. Either way the row is owed nothing from then on,
  // whatever the page shows later.
  shows(oneColumn: boolean, shownTag: string | null): void {
    if (oneColumn || shownTag !== this.#tag) this.#tag = null;
  }

  // The arrival is made: the row was centred and ringed.
  made(): void {
    this.#tag = null;
  }
}

// Whether what stands over the list, `what`, is a sheet in the layout
// `layout`: a modal dialog, which the browser draws in its top layer, above
// everything the page itself draws, the cover of a hidden page among it (the
// look-and-feel addendum, 4.15). The review of the answers not sent is one
// in every layout, and the filter is one in one column; beside a detail the
// filter is a panel of the list's own, which the cover is drawn over. So a
// sheet is closed when the root is covered, and a panel stays as it is.
export function standsAsSheet(what: "filter" | "review", layout: Layout): boolean {
  return what === "review" || layout === "one";
}

// Whether the page still stands where an act of the stream's began, one that
// ends by pushing a screen after it has waited for hera, as Chat from a row
// does: `began` is the tag of the item the detail showed at the press, null
// for none, and `now` is the same of the stream's screen as it was last
// drawn, null once that screen has gone. Where John has opened an item
// meanwhile, or another one, or left the list, nothing is pushed over what
// he is looking at.
export function stillWhere(began: string | null, now: { tag: string | null } | null): boolean {
  return now !== null && now.tag === began;
}

// The place John comes back to (the look-and-feel addendum, section 6: `Back
// goes to the stream with that row selected`). Under 700 the item's screen
// stands in the stream's place, so each open of a row takes the stream's
// screen off the page, and the way back draws a new one: at the top of the
// list, its groups shut, no row selected. So the page keeps, as a value of
// its own that the item's screen does not clear as it goes, the tag of the
// item last in front in one column; and the next screen of the stream takes
// it, once, opens the group that holds its row, marks the row selected and
// brings it into view (returnStep). It is owed to that one screen and to no
// later one. From 700 the list stands beside the item and never left the
// page: it is owed no place.
//
// And the page keeps with it how the item's screen left: whether it gave way
// to the list by itself, by no press of his on it at that moment (gaveWay;
// the item's `view.unasked`). The next screen of the stream takes that too,
// once (unasked), and holds its rows as a list that came unasked
// (stillness.ts). An item in front again owes it no more.
export class ReturnPlace {
  #tag: string | null = null;
  #unasked = false;

  // What the item's screen shows in front: one column or a list beside its
  // detail, and the item of `tag`, null once its pass has ended. In one
  // column the latest item in front is the place, and stays so through the
  // end of the pass; beside a list no place is owed.
  inFront(oneColumn: boolean, tag: string | null): void {
    if (!oneColumn) this.#tag = null;
    else if (tag !== null) this.#tag = tag;
    if (!oneColumn || tag !== null) this.#unasked = false;
  }

  // The item's screen, the page's one pane, gives way to the list by itself: its pass ended by no press of his on it at that moment.
  gaveWay(): void {
    this.#unasked = true;
  }

  // Whether the screen of the stream that is drawn now came so, by no press of his. It is owed no more.
  unasked(): boolean {
    const unasked = this.#unasked;
    this.#unasked = false;
    return unasked;
  }

  // The tag of the place, for the screen of the stream that is drawn now, which is owed it; null where none is owed. It is owed no more.
  take(): string | null {
    const tag = this.#tag;
    this.#tag = null;
    return tag;
  }
}

// What the stream's screen does with the place it took, `tag`, on the rows
// `view` shows, the groups of `openGroups` open:
//
// - openGroup: the row stands in an unreachable host's group that is shut,
//   which is opened first; the screen is then drawn again and asks again.
// - arrive: the row of the item `itemId` is drawn: it is selected and brought
//   into view, and the place is spent.
// - none: no row shown is that item's, as when it was answered meanwhile or a
//   filter hides it: the place is spent, and the list stays at its top.
export type ReturnStep = { type: "openGroup"; group: string } | { type: "arrive"; itemId: string } | { type: "none" };

export function returnStep(view: StreamView, tag: string, openGroups: ReadonlySet<string>): ReturnStep {
  const found = rowOfTag(view, tag);
  if (found === null) return { type: "none" };
  if (found.group !== null && !openGroups.has(found.group)) return { type: "openGroup", group: found.group };
  return { type: "arrive", itemId: found.itemId };
}

// The screen of `view`, the model's, with the rows `list` draws of it, the
// list as it stands while it is shown, which is taken here (StableStream's
// take), at `nowMs` with clock times in `timeZone`. `local` is the device's
// own marks, `rowCopies` the Positron copies with their text by item id,
// and `openGroups` the keys of the unreachable hosts' rows John has opened.
// What the list is told besides, each with what it is where a caller says
// nothing: `fullSwipe`, the session's full-swipe rule, on; `settled`, that
// hera has been heard since the page opened or is not being asked, true;
// `ready`, whether an item's row is whole, every one; and `stored`, the
// store's snapshot of an item that has left the stream, none.
//
// `clear` is `Stream clear` with the second of the last sync, and only when
// nothing is left: a sync has ended on what the stream shows (`synced`), at a
// time the page knows; the list is drawn and has no row, the outbox's among
// them; and no filter is on, since a filter that hides every row hides rows. Before the first sync it is always null: a stream
// never synced is not known to be clear (7.4).
export function streamScreen(p: { view: StreamView; list: StableStream; local: LocalState; rowCopies: ReadonlyMap<string, Item>; openGroups: ReadonlySet<string>;
  synced: boolean; lastSyncedMs: number | null; nowMs: number; timeZone: string; fullSwipe?: boolean; settled?: boolean; ready?: (item: Item) => boolean;
  stored?: (id: string) => Item | null }): StreamScreenModel {
  const stable = p.list.take({
    sections: p.view.sections, local: p.local, fullSwipe: p.fullSwipe ?? true, nowMs: p.nowMs, timeZone: p.timeZone, settled: p.settled ?? true, openGroups: p.openGroups,
    // The item a row is drawn from: the newer of the snapshot and the copy with its text.
    shown: (item) => mergeDisplay(item, p.rowCopies.get(item.id) ?? null), ready: p.ready ?? ((): boolean => true), stored: p.stored ?? ((): null => null),
  });
  const itemRow = (slot: ItemSlot): ItemRow => ({ type: "item", key: slot.key, itemId: slot.id, row: slot.row, state: rowState(slot.row.dimmed, slot.row.unopened),
    positron: slot.item.positron, item: slot.item, grouped: slot.grouped, run: slot.run, actions: slot.actions, whole: slot.whole, held: slot.held });
  // What became of a row of what was whose item hera took (`gone`), as the store has the item now. An item that is in the stream still, and that hera
  // marks as answered at its terminal alone (C1.2's `marks.needs_pane`; her own switch sets it on every question), is no row of the Inbox (J123) and
  // has not stopped waiting: its row says where it is answered, in the page's words for such an item, and never `No longer waiting`. Nor has one whose
  // session he has flagged elsewhere, in another window or on another device (J272): its row says that.
  const tookIt = (id: string): string => {
    const now = p.stored?.(id) ?? null;
    if (now === null || now.stream === null) return rowGone;
    if (now.asker.flagged === true && p.local.flags === true) return flaggedWord;
    return now.marks.needs_pane !== null ? answerInThePaneHeading : rowGone;
  };
  const wasRow = (slot: ItemSlot, stale: Stale): WasRow => ({ type: "was", key: slot.key, itemId: slot.id, stale, line: stale === "gone" ? tookIt(slot.id) : stale === "changed" ? rowChanged : changedInThePane,
    row: slot.row, item: slot.item, run: slot.run, actions: slot.actions, whole: slot.whole, held: slot.held });
  const screenRow = (slot: Slot): ScreenRow => {
    switch (slot.type) {
      case "item":
        return slot.stale === null ? itemRow(slot) : wasRow(slot, slot.stale);
      case "group": {
        const since = slot.since === null ? null : parseWireTime(slot.since);
        const opens = slot.was ?? slot.key, open = p.openGroups.has(opens);
        return { type: "group", key: slot.key, host: slot.host, line: unreachableSince(slot.host, since === null ? null : hm(since, p.timeZone), slot.count),
          open, opens, stale: slot.stale === null ? null : slot.stale === "gone" ? rowGone : rowChanged,
          rows: !open ? [] : slot.items.map((inner) => (inner.stale === null ? itemRow(inner) : wasRow(inner, inner.stale))) };
      }
      case "review": return { type: "review", key: slot.key, line: notSentReview(slot.count) };
    }
  };
  const sections: StreamScreenModel["sections"] = stable.sections.map(({ section, slots }) => ({ section, header: p.view.headers[section], rows: slots.map(screenRow) }));
  if (stable.appended.length > 0) sections.push({ section: "new", header: newRows, rows: stable.appended.map(screenRow) });
  const nothingLeft = !stable.gathering && sections.length === 0 && p.view.filter === null;
  return {
    sections,
    filterBar: p.view.filterBar,
    clear: p.synced && p.lastSyncedMs !== null && nothingLeft ? streamClear(hms(p.lastSyncedMs, p.timeZone)) : null,
    gathering: stable.gathering,
  };
}

// What follows the heading's name in the stream's title, `44 \u00B7 11 on
// clio` of inboxTitle's line: the root heading draws the name in its own
// treatment and the rest after it (the look-and-feel addendum, section 11).
// null for a title that is the name alone, as before the first sync.
export function titleRest(title: string): string | null {
  const rest = title.startsWith(inbox) ? title.slice(inbox.length).trimStart() : title;
  return rest === "" ? null : rest;
}

// A section's header as its heading draws it (the look-and-feel addendum, 4.3):
// its words, and its count with the space before it, which stands in an
// element of its own; null for a header with no count, as before the first
// sync. The two read one after the other are the header as lines.ts gave it.
export function headerParts(header: string): { words: string; count: string | null } {
  const found = /^(.*)( \d+)$/.exec(header);
  return found === null ? { words: header, count: null } : { words: found[1] ?? "", count: found[2] ?? null };
}

// The row a link's tag names among the rows `view` shows (the look-and-feel
// addendum, section 6): its item's id, and the id of the unreachable host's
// group that holds it, which is opened first; null while no row shown is that
// item's.
export function rowOfTag(view: StreamView, tag: string): { itemId: string; group: string | null } | null {
  for (const row of SECTIONS.flatMap((section) => view.sections[section])) {
    if (row.type === "item" && row.item.tag === tag) return { itemId: row.item.id, group: null };
    if (row.type !== "unreachable") continue;
    const held = row.items.find((item) => item.tag === tag);
    if (held !== undefined) return { itemId: held.id, group: rowId(row) };
  }
  return null;
}
