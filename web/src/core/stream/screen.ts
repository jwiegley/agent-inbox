// The stream's screen as one value (S5.1 to S5.3, S5.7; the design, 7.4 and
// section 8): what StreamScreen.tsx draws, row for row, in the words it
// shows. The model says which rows there are (model.ts), the drawn stream
// under which identity each is drawn and which are kept after their items
// left (drawn.ts), and the row what an item's row reads (row.ts); this file
// puts them together and composes nothing of its own but through lines.ts.
//
// A row presents the copy mergeDisplay picks of the stored snapshot and the
// copy in memory, so a Positron item's row reads `Positron item` until its
// copy comes, and again once the snapshot has moved past the copy (C1.6).
// That choice is made once, here: an item's row carries the item it was
// drawn from, and the stream's screen makes a row's answer on that item and
// on no other (7.6 item 4), whatever the session holds by the press.
import type { Layout } from "../app/layout";
import { hm, hms, inbox, notSentReview, rowState, streamClear, unreachableSince } from "../lines";
import { mergeDisplay } from "../positron/merge";
import type { Item } from "../wire/item";
import { parseWireTime } from "../wire/time";
import type { DrawnRow, DrawnStream } from "./drawn";
import { runOf, SECTIONS } from "./local";
import type { LocalState, Run, Section } from "./local";
import { rowId } from "./model";
import type { StreamView } from "./model";
import { presentRow } from "./row";
import type { RowPresentation } from "./row";

// A row as the screen draws it. `key` is its identity in the list (drawn.ts).
//
// - item: an item's row. `state` is what a reader of the page hears after the
//   row's label, why it is dimmed and `unopened`, or null for neither. `item`
//   is the item the row was drawn from, the one its words are of, and
//   `grouped` says that the row stands in its unreachable host's group, whose
//   items no one can answer. `run` is the run hera puts the item in, by
//   which a blocking one is told from the others of its section.
// - departing: a row kept where it was after its item left the stream while a
//   finger was down. `reason` is the item's `reason.text` as hera sent it,
//   and empty where the item left with none; `run` is the run its item was
//   in as its row was last drawn.
// - group: an unreachable host's row at the end of its section. `rows` are
//   its items' rows while the group is open, and none while it is shut.
// - review: the outbox's answers too old to go by themselves.
export type ScreenRow =
  | { type: "item"; key: string; itemId: string; row: RowPresentation; state: string | null; positron: boolean; item: Item; grouped: boolean; run: Run }
  | { type: "departing"; key: string; itemId: string; row: RowPresentation; reason: string; run: Run }
  | { type: "group"; key: string; host: string; line: string; open: boolean; rows: ScreenRow[] }
  | { type: "review"; key: string; line: string };

// The screen. The three sections are always there, in the page's order
// (J82): the questions, the chats, the notices, each with its header's line
// and its rows; the screen draws no header over a section with no row.
// `clear` is the line of an empty stream, or null.
export interface StreamScreenModel { title: string; sections: { section: Section; header: string; rows: ScreenRow[] }[]; pill: string | null; filterBar: string | null; clear: string | null }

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
export class ReturnPlace {
  #tag: string | null = null;

  // What the item's screen shows in front: one column or a list beside its
  // detail, and the item of `tag`, null once its pass has ended. In one
  // column the latest item in front is the place, and stays so through the
  // end of the pass; beside a list no place is owed.
  inFront(oneColumn: boolean, tag: string | null): void {
    if (!oneColumn) this.#tag = null;
    else if (tag !== null) this.#tag = tag;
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

// The screen of `view`, the model's, as `drawn` draws its rows, at `nowMs`
// with clock times in `timeZone`. `local` is the device's own marks,
// `rowCopies` the Positron copies with their text by item id, and
// `openGroups` the ids of the unreachable hosts' rows John has opened.
//
// `clear` is `Stream clear` with the second of the last sync, and only when
// nothing is left: a sync has ended on what the stream shows (`synced`), at a
// time the page knows; no section has a row, a kept one and the outbox's
// among them; no arrival waits behind the pill; and no filter is on, since a
// filter that hides every row hides rows. Before the first sync it is always
// null: a stream never synced is not known to be clear (7.4).
export function streamScreen(p: { view: StreamView; drawn: DrawnStream; local: LocalState; rowCopies: ReadonlyMap<string, Item>; openGroups: ReadonlySet<string>;
  synced: boolean; lastSyncedMs: number | null; nowMs: number; timeZone: string }): StreamScreenModel {
  // The item a row is drawn from: the newer of the snapshot and the copy with its text.
  const shown = (item: Item): Item => mergeDisplay(item, p.rowCopies.get(item.id) ?? null);
  const present = (item: Item): RowPresentation => presentRow(shown(item), p.local, p.nowMs, p.timeZone);
  const itemRow = (item: Item, grouped: boolean): ScreenRow => {
    const from = shown(item), row = presentRow(from, p.local, p.nowMs, p.timeZone);
    return { type: "item", key: p.drawn.keyOf(item.id), itemId: item.id, row, state: rowState(row.dimmed, row.unopened), positron: item.positron, item: from, grouped,
      run: runOf(item) };
  };
  const screenRow = ({ id, content }: DrawnRow): ScreenRow => {
    switch (content.type) {
      case "item": return itemRow(content.item, false);
      case "departing": return { type: "departing", key: id, itemId: content.item.id, row: present(content.item), reason: content.item.reason?.text ?? "", run: content.run };
      case "unreachable": {
        const since = content.since === null ? null : parseWireTime(content.since);
        const open = p.openGroups.has(id);
        return { type: "group", key: id, host: content.host, line: unreachableSince(content.host, since === null ? null : hm(since, p.timeZone), content.items.length),
          open, rows: open ? content.items.map((item) => itemRow(item, true)) : [] };
      }
      case "notSent": return { type: "review", key: id, line: notSentReview(content.count) };
    }
  };
  const sections = SECTIONS.map((section) => ({ section, header: p.view.headers[section], rows: p.drawn.rows(section, p.view.sections[section]).map(screenRow) }));
  const nothingLeft = sections.every((one) => one.rows.length === 0) && p.view.pill === null && p.view.filter === null && !p.drawn.isKeeping;
  return {
    title: p.view.title,
    sections,
    pill: p.view.pill,
    filterBar: p.view.filterBar,
    clear: p.synced && p.lastSyncedMs !== null && nothingLeft ? streamClear(hms(p.lastSyncedMs, p.timeZone)) : null,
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
