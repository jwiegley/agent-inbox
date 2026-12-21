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
//   drawn meanwhile, so that it does not shrink and grow. The list says
//   which items' rows it keeps off so (`keptOff`), and no number the page
//   shows counts one of them until its row is drawn (J126; model.ts).
// - An unreachable host's group that the model has no more stands as it
//   was, a group of what was (`GroupSlot.was`), where another hand took it:
//   its host is reachable again, and its items are rows of their own at the
//   end, or hera took the items it held. Only his own writes, which take its
//   last items, take it out at the press. Inside a group that he has open,
//   the row of an item another hand takes stands as a row of what was too.
// - `reopen` is the fresh open, and is made only where nothing of the list
//   is painted: at his own filter; his return to the list from another
//   screen makes this record anew. The next taking sorts the list, before
//   the first frame that shows a row of it. A row is its item's, by the item's id, at every open: one
//   that still stands is the same row.
//
// The record presents each row too: in the words of this drawing, with the
// actions of this drawing. What it keeps of a row between drawings, for one
// whose text is on its way again, is held in memory for as long as the row
// is drawn and no longer; `reopen` and `purged` let go of every one, a
// Positron row's text among them (C1.6), and keep of a row only how many
// shapes it has been drawn in.
//
// A list that is painted is never sorted anew (John's word of 2026-12-03,
// from his phone: "If I see an option presented to me on the screen, what I
// see should never ever change until I've answered or moved on. This means
// that any new or changed items should always be inserted at the end, never
// at the position I'm currently viewing"). So a page put away and shown
// again asks nothing of this record: the rows stand, in their order, and
// what came meanwhile is at the end, as an arrival is. The purge of a page
// that is put away takes the rows' text (`purged`) and nothing else: each
// row stands at its place, a Positron row of its first line alone, and its
// text comes into it there.
//
// Nor does a row that is painted go, or read another question, by anything
// but his own press (the same word of his; the coordinator's default of
// that day). A row whose item hera took, answered at its terminal or on
// another device, superseded or withdrawn, stands where it stood as it was
// last drawn, and so does a row that offers answers and whose item now
// reads or offers otherwise: each is `stale`, a row of what was, which the
// screen draws inert, its options where they were, with a line saying what
// became of it. The item's new form is put at the end, as an arrival is.
// What he answers of a form answered whole is his own press: its row reads
// the next question he has not answered in the page's draft (J251), and an
// answer of his own on this page moves it there where it stands; any other
// change of what it reads is under the rule above (`#hisAnswerMoved`). A
// row whose question hera reads again (the item's mark) is drawn as it was
// meanwhile, inert, and is the row it was once hera has read, where it then
// asks the same; where it asks otherwise it is a row of what was. A
// stale row is no row of the model's: no key moves through it, and the
// item's screen does not go on through it. It leaves at his next own
// action on the list, when the rows under it close up as they do after an
// answer: in the taking that takes out a row he has just dealt with, and
// at any fresh open. A row that offers no answer, a chat's or a notice's,
// reads its item's new words where it stands, as before: nothing of it is
// pressed for an answer, and a chat that says more would else leave a row
// of what it said at every line.
import { sameServedDigest } from "../digest";
import { withheldForm } from "../wire/item";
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
  // Whether the row is drawn of its item's text: false for a Positron item's whose text is away, or on its way.
  // And, for a row of what was, what became of its item:
  // `gone`, hera took it; `changed`, it reads or offers otherwise now, and its new form stands at the list's end.
  whole: boolean; stale: Stale | null;
  // Whether the row reads otherwise than when it came to stand, in another shape, and so keeps the box it had: one
  // that offers no answer, a chat's or a notice's, reads its item's new words where it stands, and the screen holds
  // it to the height it had (ui/look/keptBox.ts) until the list is opened anew, so that no row under it moves.
  held: boolean;
  // The shape the row is drawn in by its item alone, without the page's draft of a form (J251): its `shape` for every
  // row but a form answered whole's, which reads the next question he has not answered. By it the list knows a move of
  // such a row that an answer of his own made, and nothing else (`#hisAnswerMoved`).
  own: string;
}

// What became of the item of a row that is drawn as it was: `gone` and `changed` (above); and `reading`, hera reads
// its question again where it was asked (the item's mark), which is a row of the item still, at its place under its
// id, drawn as it was until hera has read: then it is the row it was, or it asks otherwise.
export type Stale = "gone" | "changed" | "reading";

// The key of a row of what was: no item's id, since an item whose row changed has its new row under its id.
const STALE = "was:";

// An unreachable host's group, with its items' rows. And a group of what was (`was`, the key it stood under; null
// for a group that is one): the group as it was last drawn, with the rows it had, each a row of what was, under a
// key of its own. Its host is reachable again, and its items are rows of their own at the list's end (`changed`), or
// hera took them all (`gone`). It stands where it stood until the screen lets it go (`swept`), as an item's row does, so
// that no row under it moves by no press of his; he may still open and shut it, which is his press.
//
// A group that still is one holds rows of what was too: the row of an item that another hand took while the group
// stood open, hera's word that it was answered at its terminal, stands inside it where it stood, inert, so that the
// rows under it, in the group and after it, do not come up by a row. `count` is how many items the group's line
// counts: those that wait in it, which a row of what was is not; a group of what was reads the count it had.
export interface GroupSlot {
  type: "group"; key: string; section: Section; host: string; since: string | null; items: ItemSlot[]; count: number; was: string | null; stale: "gone" | "changed" | null;
}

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
//   says whether hera still holds the write that took it;
// - openGroups: the keys of the unreachable hosts' groups John has open, whose rows are drawn; left out, none is.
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
  openGroups?: ReadonlySet<string>;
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
//
// A shape is kept for as long as its row stands, through a purge of the
// rows' text too, and a Positron row's is made of that text: so it is given
// as a mark of those words and never as the words (`markOf`), from which no
// word can be read back (C1.6).
export function shapeOf(row: RowPresentation, actions: RowActions): string {
  const own = rowButtons(actions);
  const listed = actions.listed === null ? null : [actions.listed.labels, actions.listed.more, actions.listed.reason];
  return markOf(JSON.stringify([row.title, row.line, row.marks.length > 0 || row.dimmed !== null,
    own.options.map((action) => (action.type === "answer" ? action.title : action.type)), listed]));
}

// A mark of `text`: sixteen hexadecimal digits that are the same for the
// same text and, for any two texts a row may read, other ones: two sums of
// its characters, each begun elsewhere (FNV-1a, 32 bits each). It says
// whether a row reads what it read, and nothing of what that is.
function markOf(text: string): string {
  let one = 0x811c9dc5, two = 0x01000193;
  for (let at = 0; at < text.length; at += 1) {
    const unit = text.charCodeAt(at);
    one = Math.imul(one ^ unit, 0x01000193);
    two = Math.imul(two ^ unit ^ (at & 0xff), 0x85ebca6b);
  }
  return (one >>> 0).toString(16).padStart(8, "0") + (two >>> 0).toString(16).padStart(8, "0");
}

// The rule that stands over every other rule of the list (John, 2026-12-03, a hard stop: "Don't EVER insert new items
// above existing items. ALWAYS place them at the end of the list. If there is a button under my cursor, there should
// never, ever, be any way in which the content under that cursor can change without me explicitly changing it"), as
// one function of two drawings, which every taking but a fresh open ends on, so that no step before it can get round
// it: `after`, the list as a taking made it, against `before`, the list as it was last drawn.
//
// A row of `after` stood where `before` drew a row under its key; and a row of what was that `before` did not draw
// stood where `before` drew its item's own row, whose place it takes, that item's own row in `after` being then a
// new one. What is given back draws every row that stood where it stood: in the part of the list it was in, a
// section or what came since, and in the order it had there among the rows that stood. Every other row of `after`
// is drawn after all of them, at the end of what came since, in the order `after` had them. A row of `before` that
// `after` has no more is not drawn: whether a row may leave is not this rule's to say (stable.ts, `#follow`), only
// that nothing comes before a row that stood, and that no two rows that stood change places. `refused` counts the
// rows `after` had elsewhere than that: none, where the steps that made `after` are right.
export function upheld(before: StableRows, after: StableRows): { rows: StableRows; refused: number } {
  if (before.gathering || after.gathering) return { rows: after, refused: 0 };
  const flat = (rows: StableRows): Slot[] => [...rows.sections.flatMap((one) => one.slots), ...rows.appended];
  const drawn = new Set(flat(before).map((slot) => slot.key));
  const made = flat(after);
  // The row of `after` that stands at each place of `before`, by that place's key: a new row of what was first, then a row under the key itself.
  const stands = new Map<string, Slot>();
  for (const slot of made) {
    // The key such a row stood under: its item's id, or its group's own key.
    const of = slot.type === "item" && slot.stale !== null ? slot.id : slot.type === "group" ? slot.was : null;
    if (of !== null && !drawn.has(slot.key) && drawn.has(of) && !stands.has(of)) stands.set(of, slot);
  }
  const taken = new Set<Slot>(stands.values());
  for (const slot of made) {
    if (taken.has(slot) || !drawn.has(slot.key) || stands.has(slot.key)) continue;
    stands.set(slot.key, slot);
    taken.add(slot);
  }
  const stood = (slots: readonly Slot[]): Slot[] => slots.flatMap((slot) => stands.get(slot.key) ?? []);
  const rows: StableRows = {
    gathering: false,
    sections: before.sections.map((one) => ({ section: one.section, slots: stood(one.slots) })).filter((one) => one.slots.length > 0),
    appended: [...stood(before.appended), ...made.filter((slot) => !taken.has(slot))],
  };
  const keys = (of: StableRows): string => JSON.stringify([of.sections.map((one) => [one.section, one.slots.map((slot) => slot.key)]), of.appended.map((slot) => slot.key)]);
  if (keys(rows) === keys(after)) return { rows: after, refused: 0 };
  const where = new Map(made.map((slot, at) => [slot, at]));
  return { rows, refused: flat(rows).filter((slot, at) => where.get(slot) !== at).length };
}

// What leaves by itself, in the same terms: a row may go with no press of his where its going moves nothing that can
// be pressed, and only there. A row of what was takes no press; and the rows that would come up if it went are the
// rows after it. So the rows of what was that have no other row after them, the run of them at the list's end, and
// every row when all are such, are not drawn: `rows` without them, and `gone`, their keys. One with any other row
// after it, an item's, a group's or the row of the answers not sent, stands until the screen lets it go (`swept`). (John,
// 2026-12-03, of an Inbox he has answered all of: "the screen should be likewise clear"; and "I should never see entries in
// the inbox that I cannot interact with": a list whose last rows had all been taken read no `Nothing waiting`.)
// A row hera reads again is its item's row, drawn as it was for the moment, and is no row of what was here. A group
// of what was is one, with the rows inside it.
export function trailed(rows: StableRows): { rows: StableRows; gone: string[] } {
  if (rows.gathering) return { rows, gone: [] };
  const sections = rows.sections.map((one) => ({ section: one.section, slots: [...one.slots] })), appended = [...rows.appended];
  const gone: string[] = [];
  // From the list's end back: what came since first, then each section from the last.
  const parts = [appended, ...sections.map((one) => one.slots).reverse()];
  for (const part of parts) {
    while (isWas(part.at(-1))) gone.push(part.pop()?.key ?? "");
    if (part.length > 0) break;
  }
  return gone.length === 0 ? { rows, gone } : { rows: { gathering: false, sections: sections.filter((one) => one.slots.length > 0), appended }, gone };
}

// Whether a slot is a row of what was, or a group of what was: one that nothing can be pressed on.
function isWas(slot: Slot | undefined): boolean {
  return slot !== undefined && ((slot.type === "item" && slot.stale !== null && slot.stale !== "reading") || (slot.type === "group" && slot.was !== null));
}

// The rows of what was that the screen has let go (`StableStream.sweep`), taken out wherever they stand: `rows`
// without them, and `gone`, their keys. John, 2026-12-04: "I don't want to ever have to click the "Refresh" button.
// The contents of the Inbox pane should always be current and always be actionable." A row of what was stood until
// his Refresh so that no row under it moved by no press of his (J117). It leaves by itself now, and J117 is the
// screen's to keep: it names only the rows whose going moves nothing a pointer rests on (ui/stream/StreamScreen.tsx,
// `sweep`), and stream/stillness.ts holds a press on every row that came up.
//
// A group of what was is such a row, and leaves whole, with the rows inside it: it is one thing that became of one
// group, and a row inside it is named to no end. And a row of what was inside a group that still is one, the row of
// an item another hand took while the group stood open, is taken out of the group, which stands with the rows that
// wait in it: the rows under it, in the group and after it, come up.
export function swept(rows: StableRows, leaving: ReadonlySet<string>): { rows: StableRows; gone: string[] } {
  if (rows.gathering || leaving.size === 0) return { rows, gone: [] };
  const gone: string[] = [];
  const leaves = (slot: Slot): boolean => {
    if (!leaving.has(slot.key) || !isWas(slot)) return false;
    gone.push(slot.key);
    return true;
  };
  const kept = (slots: readonly Slot[]): Slot[] => slots.flatMap((slot): Slot[] => {
    if (leaves(slot)) return [];
    if (slot.type !== "group" || slot.was !== null) return [slot];
    const items = slot.items.filter((inner) => !leaves(inner));
    return [items.length === slot.items.length ? slot : { ...slot, items }];
  });
  const sections = rows.sections.map((one) => ({ section: one.section, slots: kept(one.slots) })), appended = kept(rows.appended);
  return gone.length === 0 ? { rows, gone } : { rows: { gathering: false, sections: sections.filter((one) => one.slots.length > 0), appended }, gone };
}

// The keys of the rows of what was that may be let go of in `rows` (`swept`): each at the list's own level, a group
// of what was among them, and each inside a group that still is one.
function standing(rows: StableRows): Set<string> {
  const own = [...rows.sections.flatMap((one) => one.slots), ...rows.appended];
  return new Set([...own, ...own.flatMap((slot) => (slot.type === "group" && slot.was === null ? slot.items : []))].filter(isWas).map((slot) => slot.key));
}

// The order the list keeps: each section's row keys as placed at the fresh open, and the keys of what came since.
interface Placed { sections: { section: Section; keys: string[] }[]; appended: string[] }

const NOTHING: StableRows = { gathering: true, sections: [], appended: [] };
const NO_IDS: ReadonlySet<string> = new Set<string>();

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
  // The rows of what was, by their keys, each as it was last drawn; and how many have been made, by which each key is its own.
  readonly #stale = new Map<string, ItemSlot>();
  #staled = 0;
  // The keys of the rows the last taking drew at the list's own level, each of an item.
  #stood: ReadonlySet<string> = new Set<string>();
  // The unreachable hosts' groups the last taking drew, by their keys; and the groups of what was, by theirs.
  #groups: ReadonlyMap<string, GroupSlot> = new Map<string, GroupSlot>();
  readonly #gone = new Map<string, GroupSlot>();
  // What the last taking read a row's words by: the device's marks, the clock, the zone and the full-swipe rule. A row of what was is made anew of it at a purge.
  #read: Pick<StableInput, "local" | "nowMs" | "timeZone" | "fullSwipe"> | null = null;
  // The keys of the rows a write of this device took, each for as long as it may come back (mayReturn): only such a row leaves the list (J100). A row
  // that a write from elsewhere holds, his own from another device among them, is a row hera took, and stands as it was.
  readonly #mine = new Set<string>();
  // How many rows the last taking had to put at the list's end because they stood before a row that was drawn before them (`upheld`): none, where
  // the steps before it are right.
  #refused = 0;
  // Whether the last taking removed a trailing row of what was, including one made and removed in that taking.
  #trailed = false;
  // The shape each row took its box in, by its item's id: the one it was first drawn whole in since the list was
  // last opened anew. A row drawn in another is `held` to that box.
  readonly #boxes = new Map<string, string>();

  // The rows of what was that the screen has let go, by their keys, until the next taking takes them out (`swept`).
  readonly #leaving = new Set<string>();
  // The ids of the items the model lists that the last taking drew no row of (`keptOff`).
  #keptOff: ReadonlySet<string> = NO_IDS;

  // The screen lets go of rows of what was, by their keys: the next taking takes them out, and the rows under them
  // come up. True where one of them is such a row of the list as last drawn; of any other key nothing is kept, so
  // that the screen asks for no drawing that would change nothing.
  sweep(keys: readonly string[]): boolean {
    const stand = standing(this.#drawn);
    let any = false;
    for (const key of keys) {
      if (!stand.has(key)) continue;
      this.#leaving.add(key);
      any = true;
    }
    return any;
  }

  // The next taking is a fresh open: the list is sorted anew, and every row
  // kept as it was drawn is let go of. It is the screen's to ask only where
  // no row of the list is painted (the head of this file).
  reopen(): void {
    this.#leaving.clear();
    this.#placed = null;
    this.#drawn = NOTHING;
    this.#keptOff = NO_IDS;
    this.#trailed = false;
    this.#askedAt = null;
    this.#stale.clear();
    this.#gone.clear();
    this.#stood = new Set<string>();
    this.#groups = new Map<string, GroupSlot>();
    this.#boxes.clear();
    this.#mine.clear();
    this.purged();
    for (const counted of this.#shapes.values()) counted.shape = null;
  }

  // The rows' text was purged: every row kept as it was drawn is let go of,
  // and the waits for a row's text begin anew. The list's order stands, and
  // so does each row at its place. What a row was last drawn in is kept: a
  // row that reads otherwise in the next drawing, its text gone or its
  // question another, is in its next shape, and what was opened, selected
  // or pressed on it as it read goes with the shape it was of.
  purged(): void {
    this.#firstSeen.clear();
    this.#last.clear();
    // A row of what was is kept, since it stands; of a Positron item it is kept as the row of that item without its text, and no word of it (C1.6).
    const read = this.#read;
    for (const [key, slot] of this.#stale) if (slot.item.positron && read !== null) this.#stale.set(key, withheldSlot(slot, read));
    // So are the rows inside a group of what was, and the rows of what was inside a group that still is one.
    const without = (group: GroupSlot): GroupSlot => (read === null || !group.items.some((slot) => slot.stale !== null && slot.item.positron) ? group
      : { ...group, items: group.items.map((slot) => (slot.stale !== null && slot.item.positron ? withheldSlot(slot, read) : slot)) });
    for (const [key, group] of this.#gone) this.#gone.set(key, without(group));
    this.#groups = new Map([...this.#groups].map(([key, group]) => [key, without(group)]));
  }

  // How many rows the last taking found before a row that was drawn before them, and put at the end (`upheld`).
  get refused(): number {
    return this.#refused;
  }

  // Whether the last taking removed a trailing row of what was.
  get trailed(): boolean {
    return this.#trailed;
  }

  // Whether the list has an order: false from a reopen until a taking has drawn it.
  get drawn(): boolean {
    return this.#placed !== null;
  }

  // The ids of the items the model lists whose rows the last taking kept off the list: each waits for its text
  // (`ready`), for READY_WAIT_MS at the most, and has no row in what was drawn. A row whose text is on its way again
  // is drawn as it was and is none of them, and a list that gathers draws no row and keeps none off. It is what the
  // numbers of the page are counted without (audit-53, Q4(a); `StreamModel.keepsOff`): until 2026-12-18 the title,
  // the badge and the section's header counted such an item from hera's word of it, 1.5 to 3 s before its row came.
  get keptOff(): ReadonlySet<string> {
    return this.#keptOff;
  }

  // What the list draws, given what the model holds now. At a fresh open it
  // gathers, and then places the model's rows as they stand; after that it
  // draws those of them that the model still has, each at its place, and
  // puts what is new at the end.
  take(input: StableInput): StableRows {
    this.#trailed = false;
    this.#keptOff = NO_IDS;
    const now = current(input);
    this.#read = { local: input.local, nowMs: input.nowMs, timeZone: input.timeZone, fullSwipe: input.fullSwipe };
    const fresh = this.#placed === null;
    if (this.#placed === null) {
      this.#askedAt ??= input.nowMs;
      const waited = !(input.nowMs - this.#askedAt < GATHER_MS) || input.nowMs < this.#askedAt;
      const whole = input.settled && [...now.rows.values()].every((row) => row.type !== "item" || input.ready(row.item));
      if (!whole && !waited) return NOTHING;
      this.#placed = this.#place(now, input);
      this.#askedAt = null;
    } else {
      const before = new Set(this.#all().map((slot) => slot.key));
      this.#follow(this.#placed, now, input);
      this.#lateAtTheEnd(this.#placed, now, before);
    }
    const placed = this.#placed;
    const draw = (keys: readonly string[]): Slot[] => keys.flatMap((key) => {
      const was = this.#stale.get(key) ?? this.#gone.get(key);
      if (was !== undefined) return [was];
      const row = now.rows.get(key);
      if (row === undefined) return [];
      // A row whose question hera reads again is drawn as it was, meanwhile.
      const read = row.type === "item" ? this.#readAgain(key, row.item, input) : null;
      return [read ?? this.#slotOf(key, row, input)];
    });
    const sections = placed.sections.map(({ section, keys }) => ({ section, slots: draw(keys) })).filter((one) => one.slots.length > 0);
    const made: StableRows = { gathering: false, sections, appended: draw(placed.appended) };
    // The rule itself, last, over whatever the steps above made (`upheld`): against the list as it was last drawn, where there is one.
    const held = fresh ? { rows: made, refused: 0 } : upheld(this.#drawn, made);
    this.#refused = held.refused;
    // And the rows of what was at the list's end leave by themselves: nothing that can be pressed stands after them (`trailed`).
    const trailing = trailed(held.rows), letGo = swept(trailing.rows, this.#leaving);
    this.#trailed = trailing.gone.length > 0;
    this.#leaving.clear();
    const left = { rows: letGo.rows, gone: [...trailing.gone, ...letGo.gone] };
    if (left.gone.length > 0) {
      const gone = new Set(left.gone);
      for (const one of placed.sections) one.keys = one.keys.filter((key) => !gone.has(key));
      placed.appended = placed.appended.filter((key) => !gone.has(key));
      for (const key of gone) {
        this.#stale.delete(key);
        this.#gone.delete(key);
      }
    }
    this.#drawn = left.rows;
    // The model's items that this drawing has no row of: each is kept off until its text is in hand (`#place`, `#follow`).
    const rowed = new Set(this.#all().map((slot) => slot.key));
    const off = [...now.rows].flatMap(([key, row]) => (row.type === "item" && !rowed.has(key) ? [key] : []));
    if (off.length > 0) this.#keptOff = new Set(off);
    this.#places = [...placed.sections.flatMap((one) => one.keys), ...placed.appended].flatMap((key) => {
      if (this.#stale.has(key) || this.#gone.has(key)) return [];
      const row = now.rows.get(key);
      return row === undefined ? [key] : row.type === "item" ? [row.item.id] : row.type === "unreachable" ? row.items.map((item) => item.id) : [];
    });
    this.#stood = new Set(this.#all().flatMap((slot) => (slot.type === "item" && (slot.stale === null || slot.stale === "reading") ? [slot.key] : [])));
    this.#groups = new Map(this.#all().flatMap((slot) => (slot.type === "group" && slot.was === null ? [[slot.key, slot] as const] : [])));
    // A row that is drawn no more is kept in no form.
    const standing = new Set(this.#items().map((slot) => slot.id));
    for (const id of [...this.#last.keys()]) if (!standing.has(id)) this.#last.delete(id);
    for (const id of [...this.#shapes.keys()]) if (!standing.has(id)) this.#shapes.delete(id);
    for (const id of [...this.#boxes.keys()]) if (!standing.has(id)) this.#boxes.delete(id);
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
    if (this.#placed === null && this.#askedAt !== null) waits.push(this.#askedAt + GATHER_MS - nowMs);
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
      if (slot.type === "item") {
        if (slot.stale === null) ids.push(slot.id);
      } else if (slot.type === "group" && slot.was === null && openGroups.has(slot.key)) for (const inner of slot.items) if (inner.stale === null) ids.push(inner.id);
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

  // Every item's row, those inside a group among them, in the order drawn; no row of what was, which is no item's, inside a group or not.
  #items(): ItemSlot[] {
    const own = (slot: ItemSlot): boolean => slot.stale === null || slot.stale === "reading";
    return this.#all().flatMap((slot) => (slot.type === "item" ? (own(slot) ? [slot] : []) : slot.type === "group" && slot.was === null ? slot.items.filter(own) : []));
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
    const own = actions.step === undefined ? shape : this.#own(from, input, grouped);
    const whole = !from.withheld && input.ready(item);
    // The box is of the shape the row was first drawn whole in; in any other the row is held to it. But a row that an answer of his own moved
    // to a later step of its form (J251) takes the box of what it reads now: his act changed it where it stands.
    const moved = whole && before !== undefined && before.whole && before.grouped === grouped && this.#hisAnswerMoved(before, from, actions, input, own);
    let box = whole ? this.#boxes.get(item.id) : undefined;
    if (whole && (box === undefined || moved)) {
      box = shape;
      this.#boxes.set(item.id, box);
    }
    const slot: ItemSlot = { type: "item", key: item.id, id: item.id, nth, item: from, grouped, run: runOf(item), row, actions, shape, whole, stale: null,
      held: box !== undefined && box !== shape, own };
    this.#last.set(item.id, slot);
    return slot;
  }

  // The row of the key `key`, which the model has as `row`.
  #slotOf(key: string, row: StreamRow, input: StableInput): Slot {
    switch (row.type) {
      case "item": return this.#item(row.item, false, input);
      case "unreachable": {
        const items = this.#inside(key, row.items, input);
        return { type: "group", key, section: row.section, host: row.host, since: row.since, items, count: row.items.length, was: null, stale: null };
      }
      case "notSent": return { type: "review", key, count: row.count };
    }
  }

  // The rows inside the unreachable host's group of the key `key`, which holds `items` now: each item's row, in the
  // order the group was last drawn in and then the model's for what is new to it. While John has the group open, the
  // row of an item that it holds no more by another hand, hera's word that the item was answered elsewhere, stands
  // where it stood as a row of what was, as a row of the list does (`#follow`), and so do those that stood so
  // already: no row under it, in the group or after it, comes up by no press of his. An item his own write took, on
  // its way or waiting in the outbox, leaves at his press (J100). A group that is shut draws no row, and keeps none
  // of what was: opened again, by his press, it holds its items' rows.
  #inside(key: string, items: readonly Item[], input: StableInput): ItemSlot[] {
    const open = input.openGroups?.has(key) === true, holds = new Map(items.map((item) => [item.id, item]));
    const rows: ItemSlot[] = [], drawn = new Set<string>();
    for (const slot of open ? this.#groups.get(key)?.items ?? [] : []) {
      const item = holds.get(slot.id);
      if (slot.stale !== null && slot.stale !== "reading") rows.push(slot);
      else if (item !== undefined) {
        rows.push(this.#item(item, true, input));
        drawn.add(item.id);
      } else if (!input.local.sending.has(slot.id) && !input.local.queued.has(slot.id)) {
        this.#staled += 1;
        rows.push({ ...slot, key: STALE + String(this.#staled) + ":" + slot.id, stale: "gone" });
        this.#boxes.delete(slot.id);
      }
    }
    for (const item of items) if (!drawn.has(item.id)) rows.push(this.#item(item, true, input));
    return rows;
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
  // once it is (#follow).
  #place(now: Current, input: StableInput): Placed {
    const sections: { section: Section; keys: string[] }[] = [];
    for (const section of SECTIONS) {
      const keys = now.order[section].filter((key) => {
        const row = now.rows.get(key);
        return row !== undefined && (row.type !== "item" || this.#mayDraw(row.item, input));
      });
      if (keys.length > 0) sections.push({ section, keys });
    }
    return { sections, appended: [] };
  }

  // What became of each place, and what there is to put at the end.
  #follow(placed: Placed, now: Current, input: StableInput): void {
    const every = (): string[] => [...placed.sections.flatMap((one) => one.keys), ...placed.appended];
    // A row of what was stands until a fresh open (John's word of 2026-12-03, the second of that day: "If there is a
    // button under my cursor, there should never, ever, be any way in which the content under that cursor can change
    // without me explicitly changing it"). It left at his next answer until then, and so the rows closed up by more
    // than the one row he had dealt with, and what came under his pointer was not the row he was reaching for.
    // A row that reads otherwise than it stood keeps its box as long (`held`): nothing lets go of it but a fresh open.
    // Each place: kept for a row that is drawn, for a row of what was, and for a row that may come back as it was. A
    // row that stood and whose item hera took stands on as it was; so does one that offers answers and now reads or
    // offers otherwise, and its item's new form is put at the end.
    const anew: string[] = [];
    const grouped = new Set([...now.rows.values()].flatMap((row) => (row.type === "unreachable" ? row.items.map((item) => item.id) : [])));
    // The rows his own write took: one that this device's marks name as it goes, for as long as it may come back.
    for (const key of every()) {
      if (now.rows.has(key) || !mayReturn(key, input)) this.#mine.delete(key);
      else if (input.local.sending.has(key) || input.local.queued.has(key)) this.#mine.add(key);
    }
    const follow = (keys: readonly string[]): string[] => keys.flatMap((key) => {
      if (this.#stale.has(key) || this.#gone.has(key)) return [key];
      const row = now.rows.get(key), last = this.#stood.has(key) ? this.#last.get(key) : undefined;
      // An unreachable host's group that is away. His own write took its last items, each on its way or waiting in the outbox, and it leaves at
      // his press, as a row he answers does (J100). Any other end is another hand's, its host reachable again or its items taken by hera: it
      // stands as it was, and the items it held are rows of their own at the list's end, where they still wait.
      const group = row === undefined ? this.#groups.get(key) : undefined;
      // The items it held are those that waited in it: a row of what was inside it was no one's to answer.
      if (group !== undefined)
        return group.items.filter((slot) => slot.stale === null).every((slot) => input.local.sending.has(slot.id) || input.local.queued.has(slot.id)) ? [] : [this.#wasGroup(group, now)];
      // A row that is away: his own write has it, and its place is kept for the item's screen to go on by; or hera took it, by an answer at its
      // terminal or by a write from elsewhere that she holds, and it stands as it was. An item that an unreachable host's group holds now is at
      // the list's end with that group: its row asks otherwise.
      if (row === undefined) return this.#mine.has(key) ? [key] : last === undefined ? [] : [this.#was(last, grouped.has(key) ? "changed" : "gone")];
      if (row.type !== "item" || last === undefined || row.item.marks.rereading || !this.#asksOtherwise(last, row.item, input)) return [key];
      anew.push(key);
      return [this.#was(last, "changed")];
    });
    for (const one of placed.sections) one.keys = follow(one.keys);
    placed.appended = [...follow(placed.appended), ...anew];
    const has = new Set(every());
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

  // The hard rule (John, 2026-12-03: "Don't EVER insert new items above existing items. ALWAYS place them at the end
  // of the list."): a row that the last drawing did not show is drawn after every row that it did show, whatever
  // brought it: an arrival, an answer hera refused or could not deliver, a question's next step under its item's id,
  // an Undo. A place that is kept for a row that is away (mayReturn) is kept for the item's screen to go on by; the
  // row itself, when it comes, comes at the end. Only a fresh open sorts.
  #lateAtTheEnd(placed: Placed, now: Current, before: ReadonlySet<string>): void {
    // A row of what was is the row that stood, under a key of its own: it stands where its row stood.
    const stood = (key: string): boolean => before.has(key) || before.has(this.#stale.get(key)?.id ?? this.#gone.get(key)?.was ?? key);
    const comes = (key: string): boolean => !stood(key) && (this.#stale.has(key) || this.#gone.has(key) || now.rows.has(key));
    const late: string[] = [];
    for (const one of placed.sections) {
      late.push(...one.keys.filter(comes));
      one.keys = one.keys.filter((key) => !comes(key));
    }
    late.push(...placed.appended.filter(comes));
    placed.appended = [...placed.appended.filter((key) => !comes(key)), ...late];
  }

  // The row of the key `key` as it was last drawn, while hera reads the question of `item` again: of a row that
  // stood whole and offers answers; null for any other, which says so in its own words where it stands.
  #readAgain(key: string, item: Item, input: StableInput): ItemSlot | null {
    const last = this.#stood.has(key) ? this.#last.get(key) : undefined;
    if (!item.marks.rereading || last === undefined || !last.whole || !input.ready(item) || !offersAnswers(last.actions)) return null;
    return { ...last, stale: "reading" };
  }

  // The row `last` as a row of what was: kept as it was last drawn, under a key of its own, which is given back.
  #was(last: ItemSlot, stale: Stale): string {
    this.#staled += 1;
    const key = STALE + String(this.#staled) + ":" + last.id;
    this.#stale.set(key, { ...last, key, stale });
    // The item's own row, where it has one again, is another row, at the list's end: it takes its own box.
    this.#boxes.delete(last.id);
    return key;
  }

  // The group `last` as a group of what was: kept as it was last drawn, under a key of its own, which is given back.
  // Each row inside it is a row of what was too, of an item that is a row of its own now (`changed`) or that hera
  // took (`gone`); and the group says the first where any of its items still waits.
  #wasGroup(last: GroupSlot, now: Current): string {
    this.#staled += 1;
    const key = STALE + String(this.#staled) + ":" + last.key;
    const waits = (id: string): boolean => now.rows.get(id)?.type === "item";
    // A row of what was that stood inside it already stands on as it was.
    const items = last.items.map((slot): ItemSlot => (slot.stale !== null && slot.stale !== "reading" ? slot : { ...slot, key: key + ":" + slot.id, stale: waits(slot.id) ? "changed" : "gone" }));
    this.#gone.set(key, { ...last, key, items, was: last.key, stale: items.some((slot) => slot.stale === "changed") ? "changed" : "gone" });
    for (const slot of last.items) this.#boxes.delete(slot.id);
    return key;
  }

  // Whether the row `last`, drawn whole, would be drawn of `item` in another shape now, with another title or other
  // words, other options, or its marks' line come or gone, and offers answers, as it stood or as it would be drawn:
  // a row that comes to offer answers is a new row as much as one that offers others. A row whose text is on its
  // way is the same row meanwhile, and one whose text comes back into the box it had; one that was never drawn
  // whole is a new row once it is. A row that offers no answer, before and now, reads its new words where it
  // stands, in the box it had (`held`).
  //
  // But not the row of a form answered whole that an answer of his own on this page moved to a later step of its
  // form, on the row or on the form's screen beside the list (J251; `#hisAnswerMoved`): it is the same row, which
  // reads its next question, or its review, where it stands. Any other change of what such a row reads is under the
  // rule above, as before J251: hera's change of the item, a draft that the page let go of with the form it was of,
  // the device's marks (the coordinator's ruling of 2026-12-21 on the review of CC-225, P1).
  #asksOtherwise(last: ItemSlot, item: Item, input: StableInput): boolean {
    if (!input.ready(item)) return false;
    const from = input.shown(item);
    // A Positron item whose text is away is drawn of its first line alone: the same row, without its text.
    if (from.withheld) return false;
    // A row that stands without its text, and whose text has come. Where it was drawn whole before, as before a purge, the screen kept its box
    // (`#boxes`; keptBox.ts) and the text comes into it. Where it never was, drawn of its first line alone once its text had been waited for
    // (READY_WAIT_MS), it has no box to keep: whole, it would be taller where it stands by its line and its answers, and every row under it
    // would move. It stands as it was, and its whole row is at the end.
    if (!last.whole) return !this.#boxes.has(item.id);
    const actions = rowActions(from, input.local, input.fullSwipe, last.grouped);
    if (!offersAnswers(last.actions) && !offersAnswers(actions)) return false;
    return shapeOf(presentRow(from, input.local, input.nowMs, input.timeZone), actions) !== last.shape && !this.#hisAnswerMoved(last, from, actions, input);
  }

  // Whether the row `last`, a form answered whole's, reads a later step of its form now by an answer of his own on this
  // page and by nothing else (J251), `actions` being what it offers now of `from`, the item it is drawn from now, and
  // `own` what its item alone draws, where the caller has it. hera serves the item as she served it then, at the same
  // revision under the same digest; drawn by its item alone the row is as it was (`own`), so that the device's marks
  // are as they were for it; and it reads a later question, or the review. Nothing but an answer of his moves the
  // page's draft on: a draft that is let go, hera's refusal, a purge, and an answer of his that no longer fits a
  // question that hera changed each take it back, and hera's own change is another revision.
  #hisAnswerMoved(last: ItemSlot, from: Item, actions: RowActions, input: StableInput, own?: string): boolean {
    const was = last.actions.step, now = actions.step;
    if (was === undefined || now === undefined || was === "review" || (now !== "review" && now <= was)) return false;
    return from.rev === last.item.rev && sameServedDigest(from, last.item) && (own ?? this.#own(from, input, last.grouped)) === last.own;
  }

  // The shape of the row of `from` as its item alone draws it, with the device's marks but without the page's draft of
  // a form (`ItemSlot.own`; J251).
  #own(from: Item, input: StableInput, grouped: boolean): string {
    const local = input.local.forms === undefined ? input.local : { ...input.local, forms: undefined };
    return shapeOf(presentRow(from, local, input.nowMs, input.timeZone), rowActions(from, local, input.fullSwipe, grouped));
  }
}

// Whether a row's actions offer an answer: an option's button under its lines, or options listed in words.
function offersAnswers(actions: RowActions): boolean {
  return actions.listed !== null || rowButtons(actions).options.some((action) => action.type === "answer");
}

// A row of what was, of a Positron item, once the rows' text is purged: the row of that item in its withheld form, made anew of it as `read`
// reads a row, so that nothing of the text is kept, drawn or named: its title is the Positron item's, it has no line, and it offers nothing (C1.6).
function withheldSlot(slot: ItemSlot, read: Pick<StableInput, "local" | "nowMs" | "timeZone" | "fullSwipe">): ItemSlot {
  const item = slot.item.withheld ? slot.item : withheldForm(slot.item);
  const row = presentRow(item, read.local, read.nowMs, read.timeZone), actions = rowActions(item, read.local, read.fullSwipe, slot.grouped);
  const shape = shapeOf(row, actions);
  return { ...slot, item, whole: false, row, actions, shape, own: shape };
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
