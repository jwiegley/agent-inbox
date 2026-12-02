// The list as it stands while it is shown (J91, the owner's ruling of
// 2026-12-01): what is on the screen for John to press never moves, never
// changes its size, never has anything put above it, and never changes what
// it means under his thumb. Whatever is new or changed goes to the end.
//
// The model says which items are in the stream, sorted into their sections
// (model.ts). This record takes that once, at a fresh open, and from then
// on keeps the rows it drew where it drew them:
//
// - A row is drawn once, whole. A Positron item's row is not drawn until
//   its text is in hand (`ready`), and the list's first drawing waits for
//   that, and for hera's first word since the page opened (`settled`), for
//   GATHER_MS at the most, so that the sections come out sorted and nothing
//   is added to them a moment later. A row that is still not whole
//   READY_WAIT_MS after it was first seen is drawn as it is, withheld.
// - An arrival, of any kind, is put after everything drawn, under one head
//   (`appended`), never into the section it would sort into.
// - A row whose item left the stream stays where it is, closed: drawn as it
//   was last drawn, inert, with one line that says what became of it. So
//   does a row whose item changed in anything the row shows (shapeOf: its
//   title, the words of its line, its marks' line and its options), and
//   the new version is put at the end as a row of its own. A
//   closed row never opens again. A version that differs in nothing the row
//   shows, as hera's second word on a question it has just read, is taken
//   where the row stands: the row reads to the letter what it read, and an
//   answer from it is made on the version hera holds.
// - A row whose item this device's own write took, on its way or queued, is
//   pending: drawn as it was, inert, under the write's line. It is live
//   again in place if the write is undone or refused and the item stands as
//   it was drawn, and closed once the item has left for good. So is a row
//   whose item hera reads again or an agent holds, which takes no answer
//   meanwhile and reads why (the row's `dimmed`): what becomes of it then
//   closes it, or leaves it as it was.
// - `reopen` is the fresh open: John's own Refresh, his own filter, the page
//   shown again after it was hidden, and the purge. The next taking sorts
//   the list anew, without the closed rows.
//
// The record presents each row too, since a row's box is what it keeps: a
// live row in the words of this drawing, and a row that is not live in the
// words and with the actions it was last drawn live with. Those are held in
// memory for as long as the row is drawn and no longer; `reopen` lets go of
// every one, a Positron row's text among them (C1.6).
import { sameServedDigest } from "../digest";
import * as L from "../lines";
import type { Item } from "../wire/item";
import { runOf, SECTIONS } from "./local";
import type { LocalState, Run, Section } from "./local";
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

// How a row stands: live, pending under a write of this device's, or closed for good, each of the last two under its one line.
export type SlotState = { type: "live" } | { type: "pending"; line: string } | { type: "closed"; line: string };

// An item's row as the list keeps it. `key` is its identity in the list,
// `{item id}#{n}`, the n-th row this record made for the item; `item` is the
// item it is drawn from, the one its words are of; `row` and `actions` are
// what it is drawn of, and `shape` what its box is made by (shapeOf).
export interface ItemSlot {
  type: "item"; key: string; id: string; nth: number; item: Item; grouped: boolean; run: Run; row: RowPresentation; actions: RowActions; shape: string;
  state: SlotState;
  // Whether the item's answer was queued on this device as the row was first drawn.
  queued: boolean;
}

// An unreachable host's group as it was drawn at the fresh open, with its items' rows.
export interface GroupSlot { type: "group"; key: string; section: Section; host: string; since: string | null; items: ItemSlot[] }

// The row of the answers not sent: `count` as it stands, and 0 once there are none, when the row stays as it was drawn, closed.
export interface ReviewSlot { type: "review"; key: string; count: number; drawn: number }

export type Slot = ItemSlot | GroupSlot | ReviewSlot;

// What the list draws: nothing while it gathers; then each section's rows as
// frozen at the fresh open, a section with none left out, and after them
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
// - stored: the store's snapshot of an item that has left the stream, which holds why.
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

// How long after a row closed its line still follows hera's newest word of its item, where that word is of no state that waits; and how often the
// list is taken again while a row follows so or waits for a hold's end.
export const REASON_WAIT_MS = 60_000;
export const LOOK_AGAIN_MS = 1_000;

const NOTHING: StableRows = { gathering: true, sections: [], appended: [] };

export class StableStream {
  // The rows as frozen; null from a reopen until the next taking that draws.
  #frozen: { sections: { section: Section; slots: Slot[] }[]; appended: Slot[] } | null = null;
  // When the fresh open under way was first asked for; null while none is.
  #askedAt: number | null = null;
  // When each item that is not whole was first seen, by its id.
  readonly #firstSeen = new Map<string, number>();
  // The rows closed because their item left the stream, whose one line
  // follows what hera says became of the item (J90): a row this device's own
  // answer closed is closed at hera's receipt, the reason follows in a later
  // version, and an answer that is kept and tried again reads so until it is
  // delivered or its tries end. Each with the time it was closed at: it
  // follows while hera's word is of a state that waits, and for
  // REASON_WAIT_MS besides.
  readonly #following = new Map<ItemSlot, number>();
  // The rows that are pending though their item has left the stream, since
  // hera holds the write that took it and an Undo can still bring it back:
  // looked at again until it cannot.
  readonly #held = new Set<ItemSlot>();
  // How many rows were made for each item, by its id.
  readonly #made = new Map<string, number>();
  // How many fresh opens there were: the review's row is drawn anew at each.
  #opens = 0;

  // The next taking is a fresh open: the list is sorted anew, without its
  // closed rows, and every row kept as it was drawn is let go of.
  reopen(): void {
    this.#frozen = null;
    this.#askedAt = null;
    this.#firstSeen.clear();
    this.#following.clear();
    this.#held.clear();
  }

  // Whether the list is frozen: false from a reopen until a taking has drawn it.
  get drawn(): boolean {
    return this.#frozen !== null;
  }

  // What the list draws, given what the model holds now. At a fresh open it
  // gathers, and then freezes the model's rows as they stand; after that it
  // only closes rows in place and puts rows at the end.
  take(input: StableInput): StableRows {
    if (this.#frozen === null) {
      this.#askedAt ??= input.nowMs;
      const waited = !(input.nowMs - this.#askedAt < GATHER_MS) || input.nowMs < this.#askedAt;
      const whole = input.settled && plainItems(input.sections).every((item) => input.ready(item));
      if (!whole && !waited) return NOTHING;
      this.#frozen = this.#freeze(input);
      this.#askedAt = null;
    } else this.#follow(this.#frozen, input);
    // What is handed out is a copy of each row as it stands now: a later taking changes none of it.
    const frozen = this.#frozen;
    const copy = (slot: Slot): Slot => (slot.type === "group" ? { ...slot, items: slot.items.map((inner) => ({ ...inner })) } : { ...slot });
    return { gathering: false, sections: frozen.sections.map((one) => ({ section: one.section, slots: one.slots.map(copy) })), appended: frozen.appended.map(copy) };
  }

  // How long from `nowMs` until a wait of this record has had its time, when
  // the screen is to take again: the gathering's, and that of a row kept off
  // the list until it is whole. null while nothing waits.
  waitsFor(nowMs: number): number | null {
    const waits: number[] = [];
    if (this.#frozen === null && this.#askedAt !== null) waits.push(this.#askedAt + GATHER_MS - nowMs);
    for (const seen of this.#firstSeen.values()) waits.push(seen + READY_WAIT_MS - nowMs);
    // A hold's end and a reason's coming move nothing of the model's that the screen draws by: the list is taken again to see them.
    if (this.#held.size > 0 || this.#following.size > 0) waits.push(LOOK_AGAIN_MS);
    if (waits.length === 0) return null;
    return Math.max(1, Math.min(...waits));
  }

  // Which row of its item the live or pending row of the item `id` is, 1 for
  // the first this record made; 0 for an item with no such row. A row's
  // menu and the key selection are of one row, and go when another stands
  // for the item (over.ts, selection.ts).
  nthOf(id: string): number {
    return this.#standing(id)?.nth ?? 0;
  }

  // The ids of the items whose rows the keys move through (section 8), in
  // the order drawn: the live rows, but those of an unreachable host's group
  // that is drawn closed; a group is open when `openGroups` holds its key.
  keyedIds(openGroups: ReadonlySet<string>): string[] {
    const ids: string[] = [];
    for (const slot of this.#all()) {
      if (slot.type === "item" && slot.state.type === "live") ids.push(slot.id);
      else if (slot.type === "group" && openGroups.has(slot.key)) for (const inner of slot.items) if (inner.state.type === "live") ids.push(inner.id);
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
    const frozen = this.#frozen;
    return frozen === null ? [] : [...frozen.sections.flatMap((one) => one.slots), ...frozen.appended];
  }

  // Every item's row, those inside a group among them, in the order drawn.
  #items(): ItemSlot[] {
    return this.#all().flatMap((slot) => (slot.type === "item" ? [slot] : slot.type === "group" ? slot.items : []));
  }

  // The row of the item `id` that is not closed, if any: an item has one at the most.
  #standing(id: string): ItemSlot | undefined {
    return this.#items().find((slot) => slot.id === id && slot.state.type !== "closed");
  }

  // A new row for `item`, drawn from the copy shown of it.
  #slot(item: Item, grouped: boolean, input: StableInput): ItemSlot {
    const from = input.shown(item), nth = (this.#made.get(item.id) ?? 0) + 1;
    this.#made.set(item.id, nth);
    this.#firstSeen.delete(item.id);
    const row = presentRow(from, input.local, input.nowMs, input.timeZone), actions = rowActions(from, input.local, input.fullSwipe, grouped);
    return { type: "item", key: item.id + "#" + String(nth), id: item.id, nth, item: from, grouped, run: runOf(item), row, actions, shape: shapeOf(row, actions),
      state: { type: "live" }, queued: input.local.queued.has(item.id) };
  }

  // Whether the row of `item` may be drawn at `input.nowMs`: it is whole, or it has been waited for long enough.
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
  // once it is (#follow).
  #freeze(input: StableInput): { sections: { section: Section; slots: Slot[] }[]; appended: Slot[] } {
    this.#opens += 1;
    const sections: { section: Section; slots: Slot[] }[] = [];
    for (const section of SECTIONS) {
      const slots: Slot[] = [];
      for (const row of input.sections[section]) {
        if (row.type === "notSent") slots.push({ type: "review", key: "not-sent#" + String(this.#opens), count: row.count, drawn: row.count });
        else if (row.type === "item") {
          if (this.#mayDraw(row.item, input)) slots.push(this.#slot(row.item, false, input));
        } else {
          slots.push({ type: "group", key: "unreachable-" + row.section + "-" + row.host, section: row.section, host: row.host, since: row.since,
            items: row.items.map((item) => this.#slot(item, true, input)) });
        }
      }
      if (slots.length > 0) sections.push({ section, slots });
    }
    return { sections, appended: [] };
  }

  // What became of each row drawn, and what there is to put at the end.
  #follow(frozen: { sections: { section: Section; slots: Slot[] }[]; appended: Slot[] }, input: StableInput): void {
    const plain = new Map<string, Item>(), grouped = new Map<string, { item: Item; host: string }>();
    let notSent = 0;
    for (const section of SECTIONS) {
      for (const row of input.sections[section]) {
        if (row.type === "item") plain.set(row.item.id, row.item);
        else if (row.type === "unreachable") for (const item of row.items) grouped.set(item.id, { item, host: row.host });
        else notSent = row.count;
      }
    }
    const groupOf = new Map<ItemSlot, GroupSlot>();
    for (const slot of this.#all()) if (slot.type === "group") for (const inner of slot.items) groupOf.set(inner, slot);

    for (const slot of this.#items()) {
      const id = slot.id, sending = input.local.sending.has(id), within = groupOf.get(slot);
      const here = plain.get(id), away = grouped.get(id);
      if (slot.state.type === "closed") {
        // Its one line follows what hera says became of its item: other words in the same place. An item that is back in the stream has another
        // row, and what closes that one is not this row's word.
        const closedAt = this.#following.get(slot);
        if (closedAt === undefined) continue;
        if (here !== undefined || away !== undefined) {
          this.#following.delete(slot);
          continue;
        }
        const left = input.stored(id), said = saidOf(left);
        if (said !== null) slot.state = { type: "closed", line: said };
        if (!waitsOn(left) && input.nowMs - closedAt >= REASON_WAIT_MS) this.#following.delete(slot);
        continue;
      }
      if (within !== undefined) {
        // A row inside its unreachable host's group stands while its item is on that host, unreachable still.
        if (away !== undefined && away.host === within.host) this.#redraw(slot, away.item, input);
        else if (here === undefined && away === undefined) slot.state = { type: "closed", line: this.#gone(slot, sending, input) };
        else slot.state = { type: "closed", line: L.rowChanged };
        continue;
      }
      if (here === undefined) {
        if (away !== undefined) slot.state = { type: "closed", line: L.rowUnreachable(away.host) };
        else if (sending) slot.state = { type: "pending", line: input.local.sendingLines.get(id) ?? L.sending(null) };
        else if (heldOut(input.stored(id))) {
          // hera has the write and holds it, the item out of the stream: the row waits on under the write's own line, and is live again where it
          // stands if the write is undone.
          slot.state = { type: "pending", line: slot.state.type === "pending" ? slot.state.line : L.rowHeld };
          this.#held.add(slot);
        } else slot.state = { type: "closed", line: this.#gone(slot, false, input) };
        if (slot.state.type !== "pending") this.#held.delete(slot);
        continue;
      }
      this.#held.delete(slot);
      const from = input.shown(here);
      // The item's text is on its way again, as after each revision of a Positron item: the row stands as it was drawn until the text is in hand,
      // and what it then shows says whether it changed.
      if (!input.ready(here)) continue;
      const row = presentRow(from, input.local, input.nowMs, input.timeZone), actions = rowActions(from, input.local, input.fullSwipe, false);
      if (shapeOf(row, actions) === slot.shape) {
        slot.item = from;
        slot.row = row;
        slot.actions = actions;
        // The run is a mark of the row's, which takes no room (base.css): it follows hera's word where the row stands.
        slot.run = runOf(here);
        slot.state = { type: "live" };
      } else if (input.local.queued.has(id) && !slot.queued && sameServedDigest(from, slot.item)) {
        slot.state = { type: "pending", line: input.local.reviewLines.get(id) ?? L.queued };
      } else if (row.dimmed !== null && slot.row.dimmed === null) {
        // The item is in a state that takes no answer and that hera will end, as one being read again after its
        // terminal changed: the row waits where it stands, under that state's own words, for what becomes of it.
        slot.state = { type: "pending", line: row.dimmed };
      } else {
        slot.state = { type: "closed", line: sameServedDigest(from, slot.item) && slot.item.withheld && !from.withheld ? L.rowTextAtEnd : L.rowChanged };
      }
    }

    // An item of the stream with no row that stands for it comes at the end, once its row is whole. One on an unreachable host has nothing to offer, and none.
    for (const [id, item] of plain) {
      if (this.#standing(id) !== undefined) continue;
      if (this.#mayDraw(item, input)) frozen.appended.push(this.#slot(item, false, input));
    }
    for (const id of [...this.#firstSeen.keys()]) if (!plain.has(id)) this.#firstSeen.delete(id);

    // The answers not sent: their row's count follows, a row comes at the end where none stands, and a row with none left stays as it was drawn.
    const review = this.#all().find((slot): slot is ReviewSlot => slot.type === "review" && slot.count > 0);
    if (review !== undefined) {
      review.count = notSent;
      if (notSent > 0) review.drawn = notSent;
    } else if (notSent > 0) frozen.appended.push({ type: "review", key: "not-sent#" + String(this.#opens) + "+" + String(frozen.appended.length), count: notSent, drawn: notSent });
  }

  // A row inside a group, drawn again in the words of this drawing where that leaves its box as it is.
  #redraw(slot: ItemSlot, item: Item, input: StableInput): void {
    const from = input.shown(item);
    const row = presentRow(from, input.local, input.nowMs, input.timeZone), actions = rowActions(from, input.local, input.fullSwipe, true);
    if (shapeOf(row, actions) !== slot.shape) {
      slot.state = { type: "closed", line: L.rowChanged };
      return;
    }
    slot.item = from;
    slot.row = row;
    slot.actions = actions;
    slot.run = runOf(item);
  }

  // The line of a row whose item has left the stream: why, as hera wrote it;
  // else the line of this device's own write that took it; else that it is closed.
  #gone(slot: ItemSlot, sending: boolean, input: StableInput): string {
    if (sending) return input.local.sendingLines.get(slot.id) ?? L.sending(null);
    this.#following.set(slot, input.nowMs);
    const said = saidOf(input.stored(slot.id));
    if (said !== null) return said;
    // The line of the write that took it says what became of it; the line of a hold that waits says so no more.
    return slot.state.type === "pending" && slot.state.line !== L.rowHeld ? slot.state.line : L.rowClosed;
  }
}

// Whether `left`, the newest snapshot of an item that is out of the stream, says that hera holds the write which took it: the write is not applied
// yet, and an Undo brings the item back as it was (the model's `awaitingReturn` reads the same two states).
function heldOut(left: Item | null): boolean {
  return left !== null && left.stream === null && (left.state === "held" || left.state === "sending");
}

// What hera's newest snapshot of an item that is out of the stream says became of it, in hera's own words: its reason's (C1.5), else its
// answer's receipt's (C11.2), which for an answer that is kept reads `Answered 1, not delivered yet: ...; trying again` (J90). A held answer's
// receipt names an Undo that a closed row has not, and is not read. Null where the snapshot says neither.
function saidOf(left: Item | null): string | null {
  if (left === null) return null;
  const reason = left.reason?.text ?? "";
  if (reason !== "") return reason;
  const receipt = left.state === "held" ? "" : left.answer?.receipt.text ?? "";
  return receipt === "" ? null : receipt;
}

// Whether the snapshot is of a state that is not the item's last out of the stream: hera holds the write, is sending it, keeps the answer to
// try it again (`delivering`, J90), or waits for its confirmation. Its word may change without anything the screen is drawn by moving.
function waitsOn(left: Item | null): boolean {
  return left !== null && left.stream === null && ["held", "sending", "delivering", "awaiting_confirmation"].includes(left.state);
}

// The items the model's rows give a row of their own at the list's level, in order: those in no unreachable host's group.
function plainItems(sections: Record<Section, readonly StreamRow[]>): Item[] {
  return SECTIONS.flatMap((section) => sections[section]).flatMap((row) => (row.type === "item" ? [row.item] : []));
}
