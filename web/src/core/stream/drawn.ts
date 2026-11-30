// What the stream's screen draws of the model's rows, so that nothing moves
// under John's finger (S5.7). DrawnStream.swift, carried.
//
// Each item's row is drawn under an identity that a change of the item moves
// on, and a move of its place while a finger is down, so that the row is drawn
// anew and a swipe on it ends. Each row whose item left the stream while a
// finger was down is kept where it was for KEPT_FOR_MS, reading its stored
// item's `reason.text`, such as `Answered in the pane: B`, before it fades.
//
// The screen draws `rows` of each section, calls `update` after each change of
// the model's rows, which reads the model's departures since it last read
// them (departedSince) whether a finger is down or not, and calls `expire`
// with each ticket `update` gave, once that row has been kept for
// KEPT_FOR_MS. Only a row drawn at the top of its section is kept: one inside
// an unreachable host's group, which no one can answer, leaves at once, and
// so does every row that leaves while no finger is down. Each screen that
// draws the stream keeps its own, so that each reads every update's
// departures.
//
// A place is counted down the sections, one after another: each item's row,
// each item of a group in turn, and each other row, the outbox's and the kept
// ones among them, as one.
import { sameServedDigest } from "../digest";
import type { Item } from "../wire/item";
import { runOf, SECTIONS } from "./local";
import type { Run, Section } from "./local";
import { rowId } from "./model";
import type { StreamModel, StreamRow } from "./model";

// How long a row whose item left the stream while a finger was down stays where it was (S5.7).
export const KEPT_FOR_MS = 2_000;

// What a drawn row holds: one of the model's rows as it stands, or
// `departing`, a row kept where it was after its item left the stream while a
// finger was down: the stored item, which left with its `reason`, or the item
// as last drawn when the store has none; and the run its item was in as its
// row was last drawn, whose mark the kept row keeps, since an item that has
// left the stream is in no run.
export type DrawnContent = { type: "item"; item: Item } | { type: "unreachable"; section: Section; host: string; since: string | null; items: Item[] }
  | { type: "notSent"; count: number } | { type: "departing"; item: Item; run: Run };

// A row as the screen draws it. `id` is its identity in the list:
// `{item id}#{generation}` for an item's row, the model's row id for a group's
// and the outbox's, and `departing-{item id}` for a row kept.
export interface DrawnRow { id: string; content: DrawnContent }

// A row kept after its item left: the item, the section and the index among
// the section's rows it was drawn at, the run its item was in then, and the
// ticket that `expire` takes.
interface Kept { item: Item; section: Section; index: number; run: Run; ticket: number }

// An item as last noted: the snapshot drawn, its place, the generation its
// row's identity carries, and how many times its served digest has moved
// since its row was first drawn.
interface Noted { item: Item; place: number; generation: number; moves: number }

// The name of a row's place in its section: its item's id, or the row's own id.
function placeName(row: DrawnRow): string {
  return row.content.type === "item" ? row.content.item.id : row.id;
}

// The items of the stream a row draws: its item, a group's items, or none.
function itemsOf(row: DrawnRow): readonly Item[] {
  return row.content.type === "item" ? [row.content.item] : row.content.type === "unreachable" ? row.content.items : [];
}

export class DrawnStream {
  #kept: Kept[] = [];
  // The last ticket given.
  #lastTicket = 0;
  // The model's generation when its departures were last read; null before
  // the first update, before which nothing was drawn that could have left.
  #departuresRead: number | null = null;
  // The model's rows of each section as last noted, which a kept row's expiry notes again (expire).
  #notedRows: Record<Section, readonly StreamRow[]> = { questions: [], chats: [], notices: [] };
  // Each drawn item as last noted, by its id.
  #noted: ReadonlyMap<string, Noted> = new Map<string, Noted>();
  // Each section's rows as last noted, by the names of their places.
  #places: Record<Section, readonly string[]> = { questions: [], chats: [], notices: [] };

  // Whether a row is kept where it was, which keeps the stream from reading clear.
  get isKeeping(): boolean {
    return this.#kept.length > 0;
  }

  // The identity of the row of the item `id`, at the top of its section or inside a group: `{id}#{generation}`.
  keyOf(id: string): string {
    return id + "#" + (this.#noted.get(id)?.generation ?? 0);
  }

  // How many times the served digest of the item `id` has moved since its
  // row was first drawn: what tells a screen that the row now shows a newer
  // version than John can have read (stillness.ts), which a move of the
  // row's place under a finger, though it moves the row's identity on, is
  // not. 0 for an item not drawn, and again for one that left and came back.
  digestMovesOf(id: string): number {
    return this.#noted.get(id)?.moves ?? 0;
  }

  // The place of the item `id` among the rows last noted, counted down the sections; null for an item not drawn.
  placeOf(id: string): number | null {
    return this.#noted.get(id)?.place ?? null;
  }

  // The items of `ids` as last noted, top first: the rows on screen, whose
  // Positron text is fetched top first. An id not drawn, a kept row's among
  // them, is passed over.
  onScreen(ids: ReadonlySet<string>): Item[] {
    const found: Noted[] = [];
    for (const id of ids) {
      const noted = this.#noted.get(id);
      if (noted !== undefined) found.push(noted);
    }
    return found.sort((a, b) => a.place - b.place).map((noted) => noted.item);
  }

  // The rows to draw of `section`, given the model's rows of it: each of
  // them, an item's under its identity, and the rows kept in the section,
  // each at the index it was drawn at, or last when the section has fewer
  // rows now.
  rows(section: Section, modelRows: readonly StreamRow[]): DrawnRow[] {
    const drawn = modelRows.map((row): DrawnRow => ({ id: row.type === "item" ? this.keyOf(row.item.id) : rowId(row), content: row }));
    const kept = this.#kept.filter((one) => one.section === section).sort((a, b) => a.index - b.index || a.ticket - b.ticket);
    for (const one of kept)
      drawn.splice(Math.min(one.index, drawn.length), 0, { id: "departing-" + one.item.id, content: { type: "departing", item: one.item, run: one.run } });
    return drawn;
  }

  // Takes a change of `stream`'s rows: the model's departures since the
  // screen last read them, each of whose rows is kept where it was drawn
  // while `fingerDown`, with the item `stored` gives for its id, or as last
  // drawn; a kept row whose item is shown again goes at once. Then notes what
  // the screen now draws, moving on the generation of each item whose served
  // digest changed since it was last noted, or, while `fingerDown`, whose
  // place did. Returns the tickets of the rows it began keeping, each for
  // `expire` once its row has been kept for KEPT_FOR_MS.
  update(stream: StreamModel, fingerDown: boolean, stored: (id: string) => Item | null): number[] {
    const view = stream.view.get();
    const departed = this.#departuresRead === null ? [] : [...stream.departedSince(this.#departuresRead)].sort();
    this.#departuresRead = view.generation;
    const shown = new Set(stream.displayedIds);
    this.#kept = this.#kept.filter((one) => !shown.has(one.item.id));
    const tickets: number[] = [];
    if (fingerDown) {
      for (const id of departed) {
        const ticket = this.#keep(id, stored);
        if (ticket !== null) tickets.push(ticket);
      }
    }
    this.#note(view.sections, fingerDown);
    return tickets;
  }

  // Lets the row kept under `ticket` go, and notes again what the screen
  // draws of the model's rows as last noted, never as the model holds them
  // now: an update the screen has yet to take may have taken a row away,
  // whose place `update` then needs to keep it reading its reason. A ticket
  // whose row has gone, because its item came back or it expired, changes
  // nothing.
  expire(ticket: number, fingerDown: boolean): void {
    const index = this.#kept.findIndex((one) => one.ticket === ticket);
    if (index < 0) return;
    this.#kept.splice(index, 1);
    this.#note(this.#notedRows, fingerDown);
  }

  // Keeps the row of the item `id` where it was drawn, at the top of its
  // section, unless it is kept already; returns its ticket, or null when it
  // keeps none.
  #keep(id: string, stored: (id: string) => Item | null): number | null {
    if (this.#kept.some((one) => one.item.id === id)) return null;
    const place = this.#topLevelPlace(id);
    if (place === null) return null;
    const last = this.#noted.get(id)?.item;
    const item = stored(id) ?? last;
    if (item === undefined) return null;
    this.#lastTicket += 1;
    this.#kept.push({ item, section: place.section, index: place.index, run: runOf(last ?? item), ticket: this.#lastTicket });
    return this.#lastTicket;
  }

  // The section and the index among its rows of the row last noted for the
  // item `id`; null for an item drawn inside a group or not drawn.
  #topLevelPlace(id: string): { section: Section; index: number } | null {
    for (const section of SECTIONS) {
      const index = this.#places[section].indexOf(id);
      if (index >= 0) return { section, index };
    }
    return null;
  }

  // Notes what the screen draws of the model's rows of each section, and moves on
  // the generation of each item whose served digest changed since it was last
  // noted, or, while `fingerDown`, whose place did. An item not drawn before
  // starts at the generation 0, one that left and came back among them.
  #note(modelRows: Record<Section, readonly StreamRow[]>, fingerDown: boolean): void {
    const noted = new Map<string, Noted>();
    const places: Record<Section, string[]> = { questions: [], chats: [], notices: [] };
    let place = 0;
    for (const section of SECTIONS) {
      for (const row of this.rows(section, modelRows[section])) {
        places[section].push(placeName(row));
        const items = itemsOf(row);
        if (items.length === 0) place += 1;
        for (const item of items) {
          const before = this.#noted.get(item.id);
          const changed = before !== undefined && !sameServedDigest(before.item, item);
          const moved = fingerDown && before !== undefined && before.place !== place;
          noted.set(item.id, { item, place, generation: (before?.generation ?? 0) + (changed || moved ? 1 : 0), moves: (before?.moves ?? 0) + (changed ? 1 : 0) });
          place += 1;
        }
      }
    }
    this.#noted = noted;
    this.#places = places;
    this.#notedRows = modelRows;
  }
}
