// The list as it stands while it is shown (J91, the owner's ruling of
// 2026-12-01, as J100 of 2026-12-02 turned it for the list: "If I have
// answered something or marked it with a checkmark, or in any other way
// processed that entry, then it should disappear from being shown in the
// inbox immediately. It should not be grayed out and kept there").
//
// The model says which items are in the stream, sorted into their sections
// (model.ts). This record takes that once, at a fresh open, and from then
// on keeps the order it drew, so that no row is sorted into the list while
// John looks at it:
//
// - A row stands at the place it was first drawn at for as long as its item
//   is in the stream. It is drawn of its item as that stands now: words
//   that change, change where the row stands.
// - A row whose item is in the stream no more is not drawn, at once:
//   answered here, where the device's own mark takes it at his press;
//   marked read, left for now or dropped; answered at the terminal,
//   superseded or withdrawn. So is one whose answer waits in the outbox.
//   Nothing closed is kept, and the rows under it come up. The list's
//   stillness holds a press on a row that has just come to its place
//   (stillness.ts).
// - Its place is kept while it may come back as it was: while a write of
//   this device's has it, on its way or queued, and while hera holds that
//   write, when an Undo gives the item back. Undone, or refused, the row
//   stands where it stood. Once the item has left for good its place is
//   forgotten, and should it come back it is an arrival.
// - An arrival, of any kind, is put after everything drawn, under one head
//   (`appended`), never into the section it would sort into: the notice of
//   an answer that was not delivered (J90), a question opened again, an
//   unreachable host's group, the row of the answers not sent.
// - A Positron item's row is not put on the list until its text is in hand
//   (`ready`), and the list's first drawing waits for that, and for hera's
//   first word since the page opened (`settled`), for GATHER_MS at the most,
//   so that the sections come out sorted. A row that is still not whole
//   READY_WAIT_MS after it was first seen is drawn as it is, withheld, and
//   its text comes into it where it stands. A row whose text is on its way
//   again, as after hera's next word of its item, is drawn as it was last
//   drawn meanwhile, so that it does not shrink and grow.
// - `reopen` is the fresh open: John's own Refresh, his own filter, the page
//   shown again after it was hidden, the purge, and the idle cover's lift.
//   The next taking sorts the list anew. A row is its item's, by the item's
//   id, at every open: one that still stands is the same row.
//
// The record presents each row too: in the words of this drawing, with the
// actions of this drawing. What it keeps of a row between drawings, for one
// whose text is on its way again, is held in memory for as long as the row
// is drawn and no longer; `reopen` lets go of every one, a Positron row's
// text among them (C1.6), and keeps of a row only how many shapes it has
// been drawn in.
//
// A fresh open of a list that stays drawn (`reopen(true)`; John's word of
// 2026-12-02 on what flickers, and the coordinator's with it: "keep the
// drawn rows through the reopen when a hidden page is shown again; no pass
// through Loading"). The page that is put away, and the one shown again,
// owe the list a fresh open, and the first drawing of a fresh open waits for
// hera's word and for its rows' text. A list that drew nothing meanwhile
// lost every row and made each anew a moment later. So such a list goes on
// drawing the rows it has, each at its place and of its item as that stands
// now, while it waits, for GATHER_MS at the most: a Positron row whose text
// went at the purge is drawn of its first line alone (C1.6), and nothing new
// is put at the end. Then the list is sorted anew in one drawing. A row that
// stood is placed there whether its text is in hand or not: it is on the
// list already, and its text comes into it where it stands.
import type { Item } from "../wire/item";
import { runOf, SECTIONS } from "./local";
import type { LocalState, Run, Section } from "./local";
import { rowId } from "./model";
import type { StreamKey, StreamRow } from "./model";
import { presentRow } from "./row";
import type { RowPresentation } from "./row";
import { rowActions, rowButtons } from "./rowActions";
import type { RowActions } from "./rowActions";

// How long the list's first drawing waits for hera's first word and for its
// rows' text before it draws what it has.
export const GATHER_MS = 1_500;

// How long a row that is not whole is kept off the list from when it was first seen, before it is drawn as it is.
export const READY_WAIT_MS = 3_000;

// An item's row as the list draws it. `key` is its identity in the list, its
// item's id: an item has one row at the most; `nth` counts the shapes the
// row has been drawn in, 1 for the first, by which a row's menu, the key
// selection and the list's stillness know that the row is drawn for other
// words than they were opened, made or pressed on; `item` is the item it is
// drawn from, the one its words are of; `row` and `actions` are what it is
// drawn of, and `shape` what its box is made by (shapeOf).
export interface ItemSlot {
  type: "item"; key: string; id: string; nth: number; item: Item; grouped: boolean; run: Run; row: RowPresentation; actions: RowActions; shape: string;
}

// An unreachable host's group, with its items' rows.
export interface GroupSlot { type: "group"; key: string; section: Section; host: string; since: string | null; items: ItemSlot[] }

// The row of the answers not sent, and how many there are.
export interface ReviewSlot { type: "review"; key: string; count: number }

export type Slot = ItemSlot | GroupSlot | ReviewSlot;

// What the list draws: nothing while it gathers; then each section's rows in
// the order of the fresh open, a section with none left out, and after them
// the rows that came since.
export interface StableRows { gathering: boolean; sections: { section: Section; slots: Slot[] }[]; appended: Slot[] }

// What a taking is given: the model's rows of each section under the filter
// (`view.sections`), the device's marks, the clock and the zone a row's
// words are read by, the session's full-swipe rule, and:
//
// - settled: hera has been heard since the page opened, or is not being
//   asked now, so that what the store holds is what there is to draw;
// - shown: the copy of an item its row is drawn from (mergeDisplay);
// - ready: whether an item's row is whole, false while its text is on its way;
// - stored: the store's snapshot of an item that has left the stream, which
//   says whether hera still holds the write that took it.
export interface StableInput {
  sections: Record<Section, readonly StreamRow[]>;
  local: LocalState;
  fullSwipe: boolean;
  nowMs: number;
  timeZone: string;
  settled: boolean;
  shown: (item: Item) => Item;
  ready: (item: Item) => boolean;
  stored: (id: string) => Item | null;
}

// What an item's row shows that John reads and presses, and so what its box
// is made by: its title, the words of its line, whether it has the line of
// its marks, its option buttons each by what it shows, and the options it
// lists in words. Two drawings of a row under one shape are of one height
// and offer the same things in the same places; under two, the row would be
// taller or shorter, or read or offer otherwise. The buttons at a row's end
// are no part of it: they take no room, are unseen until a pointer hovers,
// and take no touch (base.css, `.row-actions`), and one that comes there, as
// Chat does once hera has read what a session can do, is held by the list's
// stillness as a write that grew where the row stands (stillness.ts).
export function shapeOf(row: RowPresentation, actions: RowActions): string {
  const own = rowButtons(actions);
  const listed = actions.listed === null ? null : [actions.listed.labels, actions.listed.more, actions.listed.reason];
  return JSON.stringify([row.title, row.line, row.marks.length > 0 || row.dimmed !== null,
    own.options.map((action) => (action.type === "answer" ? action.title : action.type)), listed]);
}

// The order the list keeps: each section's row keys as placed at the fresh open, and the keys of what came since.
interface Placed { sections: { section: Section; keys: string[] }[]; appended: string[] }

const NOTHING: StableRows = { gathering: true, sections: [], appended: [] };

export class StableStream {
  // The order as placed; null from a reopen that keeps no row until the next taking that draws.
  #placed: Placed | null = null;
  // What the last taking drew, by which the keys walk the list.
  #drawn: StableRows = NOTHING;
  // When the fresh open under way was first asked for; null while none is.
  #askedAt: number | null = null;
  // When each item that is not whole was first seen, by its id.
  readonly #firstSeen = new Map<string, number>();
  // Each item's row as last drawn whole, by its id: what a row whose text is on its way again is drawn of meanwhile.
  readonly #last = new Map<string, ItemSlot>();
  // How many shapes each drawn item's row has been drawn in, and the last of
  // them, by the item's id; the shape is null from a reopen until the row is
  // drawn again, when it is the same row still, whatever it then reads.
  readonly #shapes = new Map<string, { nth: number; shape: string | null }>();
  // The list's order by its items, as the last taking that drew had it (`places`).
  #places: readonly string[] = [];
  // A fresh open is owed to a list that goes on drawing its rows until it is made (`reopen(true)`).
  #owed = false;

  // The next taking is a fresh open: the list is sorted anew, and every row
  // kept as it was drawn is let go of. With `keep`, a list that has an order
  // goes on drawing its rows where they stand until the fresh open can be
  // made, and is sorted anew then (the head of this file); one that has none
  // gathers, as without it.
  reopen(keep = false): void {
    if (keep && this.#placed !== null) this.#owed = true;
    else {
      this.#placed = null;
      this.#drawn = NOTHING;
      this.#owed = false;
    }
    this.#askedAt = null;
    this.#firstSeen.clear();
    this.#last.clear();
    for (const counted of this.#shapes.values()) counted.shape = null;
  }

  // Whether the list has an order: false from a reopen until a taking has drawn it, and true through one that keeps its rows.
  get drawn(): boolean {
    return this.#placed !== null;
  }

  // What the list draws, given what the model holds now. At a fresh open it
  // gathers, and then places the model's rows as they stand; after that it
  // draws those of them that the model still has, each at its place, and
  // puts what is new at the end.
  take(input: StableInput): StableRows {
    const now = current(input);
    if (this.#placed === null || this.#owed) {
      this.#askedAt ??= input.nowMs;
      const waited = !(input.nowMs - this.#askedAt < GATHER_MS) || input.nowMs < this.#askedAt;
      const whole = input.settled && [...now.rows.values()].every((row) => row.type !== "item" || input.ready(row.item));
      if (whole || waited) {
        // The rows that stand, of a list that stayed drawn, keep a place whether they are whole or not.
        const stood = this.#placed === null ? [] : [...this.#placed.sections.flatMap((one) => one.keys), ...this.#placed.appended];
        this.#placed = this.#place(now, input, new Set(stood));
        this.#askedAt = null;
        this.#owed = false;
      } else if (this.#placed === null) return NOTHING;
      // Else the list as it stood, meanwhile: its rows where they are, and nothing new at its end.
    } else this.#follow(this.#placed, now, input);
    const placed = this.#placed;
    const draw = (keys: readonly string[]): Slot[] => keys.flatMap((key) => {
      const row = now.rows.get(key);
      return row === undefined ? [] : [this.#slotOf(key, row, input)];
    });
    const sections = placed.sections.map(({ section, keys }) => ({ section, slots: draw(keys) })).filter((one) => one.slots.length > 0);
    this.#drawn = { gathering: false, sections, appended: draw(placed.appended) };
    this.#places = [...placed.sections.flatMap((one) => one.keys), ...placed.appended].flatMap((key) => {
      const row = now.rows.get(key);
      return row === undefined ? [key] : row.type === "item" ? [row.item.id] : row.type === "unreachable" ? row.items.map((item) => item.id) : [];
    });
    // A row that is drawn no more is kept in no form.
    const standing = new Set(this.#items().map((slot) => slot.id));
    for (const id of [...this.#last.keys()]) if (!standing.has(id)) this.#last.delete(id);
    for (const id of [...this.#shapes.keys()]) if (!standing.has(id)) this.#shapes.delete(id);
    return this.#drawn;
  }

  // The list's order by its items (J104): the id of every item that has a
  // row, top to bottom, those of an unreachable host's group in the group's
  // place, and with them the id of each item whose place is kept while it may
  // come back, as one John has just answered. The item's screen goes on
  // through the stream in this order (core/item/pager.ts). It is the order of
  // the last taking that drew: a reopen leaves it as it was until the list is
  // sorted anew.
  get places(): readonly string[] {
    return this.#places;
  }

  // How long from `nowMs` until a wait of this record has had its time, when
  // the screen is to take again: the gathering's, and that of a row kept off
  // the list until it is whole. null while nothing waits.
  waitsFor(nowMs: number): number | null {
    const waits: number[] = [];
    if ((this.#placed === null || this.#owed) && this.#askedAt !== null) waits.push(this.#askedAt + GATHER_MS - nowMs);
    for (const seen of this.#firstSeen.values()) waits.push(seen + READY_WAIT_MS - nowMs);
    if (waits.length === 0) return null;
    return Math.max(1, Math.min(...waits));
  }

  // How many shapes the row of the item `id` has been drawn in, 1 for a row
  // in its first; 0 for an item with no row in the last drawing. A row's
  // menu and the key selection are of the row as it read when they were
  // opened and made, and go when it reads otherwise (over.ts, selection.ts).
  nthOf(id: string): number {
    return this.#items().find((slot) => slot.id === id)?.nth ?? 0;
  }

  // The ids of the items whose rows the keys move through (section 8), in
  // the order drawn: every item's row, but those of an unreachable host's
  // group that is drawn closed; a group is open when `openGroups` holds its
  // key.
  keyedIds(openGroups: ReadonlySet<string>): string[] {
    const ids: string[] = [];
    for (const slot of this.#all()) {
      if (slot.type === "item") ids.push(slot.id);
      else if (slot.type === "group" && openGroups.has(slot.key)) for (const inner of slot.items) ids.push(inner.id);
    }
    return ids;
  }

  // The item a key opens from the stream (section 8), among keyedIds: for
  // `open` the one `shown`; for `next` the one after it and for `previous`
  // the one before it; the first while none is shown, or the one shown is
  // not among them; null past either end.
  keyTarget(key: StreamKey, shown: string | null, openGroups: ReadonlySet<string>): string | null {
    const ids = this.keyedIds(openGroups);
    const place = shown === null ? -1 : ids.indexOf(shown);
    if (place < 0) return ids[0] ?? null;
    const step = key === "next" ? 1 : key === "previous" ? -1 : 0;
    return ids[place + step] ?? null;
  }

  // Every row at the list's own level, in the order drawn.
  #all(): Slot[] {
    return [...this.#drawn.sections.flatMap((one) => one.slots), ...this.#drawn.appended];
  }

  // Every item's row, those inside a group among them, in the order drawn.
  #items(): ItemSlot[] {
    return this.#all().flatMap((slot) => (slot.type === "item" ? [slot] : slot.type === "group" ? slot.items : []));
  }

  // The row of `item` as this drawing draws it: of the copy shown of it; or,
  // while that copy is not whole and the row was drawn whole before, as it
  // was last drawn, for as long as a row is waited for.
  #item(item: Item, grouped: boolean, input: StableInput): ItemSlot {
    const before = this.#last.get(item.id);
    if (before !== undefined && before.grouped === grouped && !this.#mayDraw(item, input)) return before;
    this.#firstSeen.delete(item.id);
    const from = input.shown(item);
    const row = presentRow(from, input.local, input.nowMs, input.timeZone), actions = rowActions(from, input.local, input.fullSwipe, grouped);
    const shape = shapeOf(row, actions), counted = this.#shapes.get(item.id);
    const nth = counted === undefined ? 1 : counted.shape === null || counted.shape === shape ? counted.nth : counted.nth + 1;
    this.#shapes.set(item.id, { nth, shape });
    const slot: ItemSlot = { type: "item", key: item.id, id: item.id, nth, item: from, grouped, run: runOf(item), row, actions, shape };
    this.#last.set(item.id, slot);
    return slot;
  }

  // The row of the key `key`, which the model has as `row`.
  #slotOf(key: string, row: StreamRow, input: StableInput): Slot {
    switch (row.type) {
      case "item": return this.#item(row.item, false, input);
      case "unreachable":
        return { type: "group", key, section: row.section, host: row.host, since: row.since, items: row.items.map((item) => this.#item(item, true, input)) };
      case "notSent": return { type: "review", key, count: row.count };
    }
  }

  // Whether the row of `item` may be drawn of its item at `input.nowMs`: it is whole, or it has been waited for long enough.
  #mayDraw(item: Item, input: StableInput): boolean {
    if (input.ready(item)) return true;
    const seen = this.#firstSeen.get(item.id);
    if (seen === undefined || input.nowMs < seen) {
      this.#firstSeen.set(item.id, input.nowMs);
      return false;
    }
    return !(input.nowMs - seen < READY_WAIT_MS);
  }

  // The model's rows as they stand, each section's in its order: the fresh
  // open. A row that is not whole yet is left out, and comes at the end
  // once it is (#follow); but one of `stood`, the rows of a list that stayed
  // drawn, is placed as it is, since it is drawn already.
  #place(now: Current, input: StableInput, stood: ReadonlySet<string>): Placed {
    const sections: { section: Section; keys: string[] }[] = [];
    for (const section of SECTIONS) {
      const keys = now.order[section].filter((key) => {
        const row = now.rows.get(key);
        return row !== undefined && (row.type !== "item" || stood.has(key) || this.#mayDraw(row.item, input));
      });
      if (keys.length > 0) sections.push({ section, keys });
    }
    return { sections, appended: [] };
  }

  // What became of each place, and what there is to put at the end.
  #follow(placed: Placed, now: Current, input: StableInput): void {
    // A place is kept for a row that is drawn, and for one that may come back as it was; any other is forgotten.
    const kept = (key: string): boolean => now.rows.has(key) || mayReturn(key, input);
    for (const one of placed.sections) one.keys = one.keys.filter(kept);
    placed.appended = placed.appended.filter(kept);
    const has = new Set([...placed.sections.flatMap((one) => one.keys), ...placed.appended]);
    for (const section of SECTIONS) {
      for (const key of now.order[section]) {
        if (has.has(key)) continue;
        const row = now.rows.get(key);
        if (row === undefined || (row.type === "item" && !this.#mayDraw(row.item, input))) continue;
        placed.appended.push(key);
      }
    }
    // An item that has a row no more is waited for no more.
    for (const id of [...this.#firstSeen.keys()]) if (now.rows.get(id)?.type !== "item") this.#firstSeen.delete(id);
  }
}

// The model's rows that the list may draw now: each by its key, and each section's keys in the model's order.
interface Current { rows: Map<string, StreamRow>; order: Record<Section, string[]> }

// What the model has to draw: its rows by their keys (rowId), but an item
// whose answer waits in the outbox, which John has dealt with as he has
// with one on its way (J100), and a group that is left with no item so.
function current(input: StableInput): Current {
  const rows = new Map<string, StreamRow>(), order: Record<Section, string[]> = { questions: [], chats: [], notices: [] };
  const waits = (item: Item): boolean => input.local.queued.has(item.id);
  for (const section of SECTIONS) {
    for (const row of input.sections[section]) {
      let drawn: StreamRow = row;
      if (row.type === "item" && waits(row.item)) continue;
      if (row.type === "unreachable") {
        const items = row.items.filter((item) => !waits(item));
        if (items.length === 0) continue;
        drawn = { ...row, items };
      }
      const key = rowId(drawn);
      rows.set(key, drawn);
      order[section].push(key);
    }
  }
  return { rows, order };
}

// Whether the row of the key `key`, which the model has no more, may come
// back as it was: a write of this device's has its item, on its way or
// queued, or hera holds that write still, out of the stream, when an Undo
// gives the item back (C1.4). Its place is kept meanwhile.
function mayReturn(key: string, input: StableInput): boolean {
  if (input.local.sending.has(key) || input.local.queued.has(key)) return true;
  const left = input.stored(key);
  return left !== null && left.stream === null && (left.state === "held" || left.state === "sending");
}
