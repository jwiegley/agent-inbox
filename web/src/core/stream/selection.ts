// The selected row of the stream, and what a key does there (the design,
// section 8): J and K move the selection, Return and O open the selected
// row, a digit, Y and N answer it, E marks it read, or leaves a chat with
// Done for now, S flags its session (J272), and Z undoes. The selection is this client's own: the native
// stream opened a row at each J and K, and took no key for an answer.
//
// This file says what a key comes to and does none of it: the screen that
// takes the effect sets the selection, opens the item, and answers through
// the flow with the version of the row as it is drawn. A key answers only
// what the row's swipe could answer (rowKeyAnswer): on a risky or protected
// item, and on any other the row may not answer, the key opens the item,
// where an answer is armed first (S6.7).
//
// And a key that writes, an answer's, Mark read's, Done for now's or Flag's, writes
// only what John is looking at: while the focus is inside the selected row
// and that row is within the scroller's box. Tab moves the focus alone, and a wheel scrolls
// the selected row away under a pointer that rests on another; a row under
// the focus or the pointer shows its own `1 2 3`, and a digit pressed there
// would answer the selected row, unseen. Such a key selects the row instead,
// which brings it into view with the focus, and the next press writes. So
// that the two seldom part, a row that takes the focus takes the selection
// (focused); and one row reads as selected (selectedRow).
//
// The row John comes back to from an item, in one column, is selected too
// (returnedTo): it shows him his place in the list, and J, K and Return go
// on from it. It is a mark of the place, not of a choice of his, so the next
// press on the list lets it go (pressed), unless the selection has moved
// since. It takes the focus by no act of the page's, so a key that writes
// only selects it first, as above.
//
// Nor does a key write to words John has not read (the screens' review, U2
// and U17): when the selected row is drawn anew for a version with another
// digest, the selection is dropped (follow), so that a digit does nothing
// until J or K; and for the settle time after the change, which the list's
// stillness keeps (stillness.ts), a key that writes only selects, whatever
// selected the row again.
import type { KeyAction } from "../app/keyMap";
import { Cell } from "../observe";
import { isChatId } from "../wire/item";
import type { Item } from "../wire/item";
import { offersFlag } from "./local";
import type { LocalState } from "./local";
import type { StreamKey } from "./model";
import { rowKeyAnswer, rowKeyChoice, typesAnswer } from "./rowActions";

// What a key comes to on the stream; null for a key that does nothing there.
//
// - select: the row of the item `id` becomes the selected one, takes the
//   focus and is brought into view.
// - open: the item `id` is opened.
// - answer: the item `id` is answered with the option `key`, from the keyboard.
// - choose: the option `key` is kept as the answer of the question `question` of the form `id`, which is then
//   opened (J239). Nothing is sent; but where `sends` is set, that answer is the one that sends the form, and
//   the form is sent whole with it, by the keyboard's path, and not opened (J255).
// - read: the item `id` is marked read.
// - done: the chat `id` is left with Done for now.
// - flag: the session of the item `id` is flagged.
// - undo: John's latest write is undone within its hold.
// - reply: the item `id` is opened with the field of its typed answer ready.
export type StreamKeyEffect = { type: "select"; id: string | null } | { type: "open"; id: string } | { type: "answer"; id: string; key: string }
  | { type: "choose"; id: string; question: number; key: string; sends?: true } | { type: "read"; id: string } | { type: "done"; id: string } | { type: "flag"; id: string } | { type: "undo" }
  | { type: "reply"; id: string } | null;

// The rows the keys move through, in the order drawn: the list as it stands
// while it is shown (StableStream).
export interface KeyedRows {
  keyedIds: (openGroups: ReadonlySet<string>) => string[];
  keyTarget: (key: StreamKey, shown: string | null, openGroups: ReadonlySet<string>) => string | null;
}

// What an effect is judged on: the rows the keys move through (`model`);
// the unreachable hosts' groups that are open; the item of an id as its row
// is drawn, or null where the page holds none; the device's own marks;
// whether an item's row stands in its unreachable host's group; the id of
// whether an item's row was just drawn anew for a changed version, its
// settle time not yet passed (RowStillness's changed); the id of the item
// whose row holds the focus, null while no row of the list does; and whether
// the row of an item is within the scroller's box (rowInView), less the room
// the scroller keeps at its foot (clearOfItsFoot). The last two are the
// screen's to read off the page, at the press.
export interface StreamKeyParams { model: KeyedRows; openGroups: ReadonlySet<string>; item: (id: string) => Item | null; local: LocalState;
  unreachable: (id: string) => boolean; changed: (id: string) => boolean; focused: () => string | null; inView: (id: string) => boolean }

// The top and the bottom of a box, in CSS pixels down the window.
export interface Span { top: number; bottom: number }

// How far a row may stand past an edge of its scroller's box and still be
// within it: a pixel, since a box's edges fall between pixels.
const EDGE = 1;

// Whether the row whose box is `row` is within the scroller's box `box`, so
// that John sees what a key would write to: the whole of the row; and of a
// row taller than the box, as much as the box holds. False for a row or a
// box with no height, and for a measure that is no number: what cannot be
// shown to be on screen is not.
export function rowInView(row: Span, box: Span): boolean {
  const height = row.bottom - row.top, room = box.bottom - box.top;
  if (!(height > 0) || !(room > 0)) return false;
  const seen = Math.min(row.bottom, box.bottom) - Math.max(row.top, box.top);
  return seen >= Math.min(height, room) - EDGE;
}

// The scroller's box `box` less the room it keeps at its foot, `room` CSS
// pixels of its own padding: beside a detail that is the bottom inset
// (base.css, `.col--list`), which a row may stand in and is then not within
// what John sees of the list. A scroller that keeps no room is its whole
// box, as the list's is under 700 since J95, where it ends above the foot
// band; and so is one whose room is no measure.
export function clearOfItsFoot(box: Span, room: number): Span {
  return { top: box.top, bottom: box.bottom - (room > 0 ? room : 0) };
}

// Where a row's menu hangs, by its box as it hangs under its row's buttons,
// `below`, and the scroller's box less the room at its foot, `box`: under
// them while it has room there, within a pixel; above them where it has
// none under and its box as it would hang above, `above`, begins within the
// scroller's box; and under them where it is cut either way, since the list
// scrolls down to a menu that hangs under its row and never up past its own
// top. `above` is asked only where the menu is cut under, since the page
// lays itself out to answer. A measure that is no number moves nothing.
export function menuHangs(below: Span, above: () => Span, box: Span): "below" | "above" {
  if (!(below.bottom > box.bottom + EDGE)) return "below";
  return above().top >= box.top - EDGE ? "above" : "below";
}

// The id of the item whose row reads as selected, one row at most: the row
// of the item the detail shows, `shown`, while it shows one, since the keys
// are then that item's screen's; otherwise the keys' own row, `keyed`.
export function selectedRow(shown: string | null, keyed: string | null): string | null {
  return shown ?? keyed;
}

export class StreamSelection {
  // The id of the item whose row is selected; null while none is.
  readonly selected = new Cell<string | null>(null);
  // The selected row as it was last followed: its item's id, and how many times its version had moved by then.
  #followed: { id: string; moves: number } | null = null;
  // The id of the row John came back to, while the selection is still that mark of his place; null once the selection has moved, or a press let it go.
  #returned: string | null = null;

  constructor() {
    // A selection that moves, by a key or by the focus, is no mark of the place any more, wherever it comes to rest.
    this.selected.subscribe(() => {
      this.#returned = null;
    });
  }

  // Keeps the selection while its row takes keys and shows the version it
  // showed, and clears it otherwise: when its item has left the rows shown,
  // when its unreachable host's group is shut, and when the row was drawn
  // anew for a version with another digest since it was last followed.
  // `movesOf` gives how many times an item's version has moved, as the stable
  // list counts them (nthOf). The screen calls it after each drawing.
  follow(model: KeyedRows, openGroups: ReadonlySet<string>, movesOf: (id: string) => number): void {
    const selected = this.selected.get(), before = this.#followed;
    this.#followed = null;
    if (selected === null) return;
    const moves = movesOf(selected);
    if (!model.keyedIds(openGroups).includes(selected) || (before !== null && before.id === selected && before.moves !== moves)) return this.selected.set(null);
    this.#followed = { id: selected, moves };
  }

  // The row of the item `id` took the focus, by Tab or by a press: it is the
  // selected row from then on, where it takes keys, so that the focus and
  // the selection are one cursor however the focus moves. A row that takes
  // no key, as one kept after its item left, leaves the selection as it is.
  focused(id: string, model: KeyedRows, openGroups: ReadonlySet<string>): void {
    if (id !== this.selected.get() && model.keyedIds(openGroups).includes(id)) this.selected.set(id);
  }

  // John came back to the stream from the item `id` (the screens' review,
  // U6): its row is the selected one, where it takes keys, as a mark of his
  // place. It says whether the row was selected; a row that takes no key, as
  // one in a group that is shut, is not.
  returnedTo(id: string, model: KeyedRows, openGroups: ReadonlySet<string>): boolean {
    if (!model.keyedIds(openGroups).includes(id)) return false;
    this.selected.set(id);
    this.#returned = id;
    return true;
  }

  // A press on the list: the mark of the place John came back to has served,
  // and goes. A selection that a key or the focus has made since stays.
  pressed(): void {
    if (this.#returned !== null && this.#returned === this.selected.get()) this.selected.set(null);
    this.#returned = null;
  }

  // What `action` comes to. It changes nothing: the selection is set by the
  // screen that takes a `select`.
  //
  // - next, previous: select the row after, or before, the selected one, and
  //   the first row while none is selected (keyTarget); nothing past either
  //   end, where the selection stays.
  // - open: opens the selected row; while none is selected, or the selected
  //   one takes no key, selects the first.
  // - choose, yes, no: answer the selected row with the option the key names
  //   (rowKeyAnswer), and open it where the row may not answer or the key
  //   names no option of it. On the row of a form answered whole they choose
  //   the option that its button would (rowKeyChoice; J239): the option is
  //   kept for the form's question, and the form is opened; or, on the
  //   question whose answer sends the form, the form is sent with it
  //   (J255), where every question it answers is routine.
  // - markReadOrDone: marks the selected notice or question read; and
  //   leaves the selected chat, an item that is a chat by its id, with Done
  //   for now, since hera refuses every read of one (C3.3, `use_done`).
  // - flag: flags the session of the selected row, where the row offers it
  //   (`offersFlag`).
  // - undo: undoes, whatever is selected.
  //
  // An answer, a form's choice, a read, a Done for now and a flag are writes, or keep what he chose, and are given only
  // while the focus is inside the selected row and that row is within the
  // scroller's box (#seen); otherwise the key selects that row, and writes
  // nothing. And on a row just drawn anew for a changed version a digit, Y,
  // N, E and S only select, whatever the row may answer, until its settle time
  // has passed.
  //
  // A key that acts on the selected row does nothing while none is selected,
  // while the selected row takes no key, and for an item the page holds no
  // snapshot of. Every other action is none of the stream's.
  effect(action: KeyAction, p: StreamKeyParams): StreamKeyEffect {
    const selected = this.selected.get();
    switch (action.type) {
      case "next":
      case "previous": {
        const id = p.model.keyTarget(action.type, selected, p.openGroups);
        return id === null ? null : { type: "select", id };
      }
      case "open": {
        const id = p.model.keyTarget("open", selected, p.openGroups);
        if (id === null) return null;
        return id === selected ? { type: "open", id } : { type: "select", id };
      }
      case "choose":
      case "yes":
      case "no": {
        const item = this.#selectedItem(p);
        if (item === null) return null;
        if (p.changed(item.id)) return { type: "select", id: item.id };
        const key = rowKeyAnswer(item, p.local, p.unreachable(item.id), action);
        if (key !== null) return this.#seen(item.id, p) ? { type: "answer", id: item.id, key } : { type: "select", id: item.id };
        const choice = rowKeyChoice(item, p.local, p.unreachable(item.id), action);
        if (choice === null) return { type: "open", id: item.id };
        return this.#seen(item.id, p) ? { type: "choose", id: item.id, ...choice } : { type: "select", id: item.id };
      }
      case "markReadOrDone": {
        const item = this.#selectedItem(p);
        if (item === null) return null;
        if (p.changed(item.id) || !this.#seen(item.id, p)) return { type: "select", id: item.id };
        return { type: isChatId(item.id) ? "done" : "read", id: item.id };
      }
      case "flag": {
        const item = this.#selectedItem(p);
        if (item === null || !offersFlag(item, p.local)) return null;
        return { type: p.changed(item.id) || !this.#seen(item.id, p) ? "select" : "flag", id: item.id };
      }
      case "undo":
        return { type: "undo" };
      // R on the selected row does what the row's Reply does (rowActions' `typesAnswer`): it opens the item with the
      // field ready, where the row offers that; on any other row it is no key of the list's. It writes nothing, so
      // it waits for neither the row's settle time nor its being in view, as Return's opening does not.
      case "reply": {
        const item = this.#selectedItem(p);
        return item !== null && typesAnswer(item, p.local, p.unreachable(item.id)) ? { type: "reply", id: item.id } : null;
      }
      default:
        return null;
    }
  }

  // Whether a key may write to the selected row, of the item `id`: the focus
  // is inside that row, and the row is within the scroller's box.
  #seen(id: string, p: StreamKeyParams): boolean {
    return p.focused() === id && p.inView(id);
  }

  // The item of the selected row, as it is drawn; null while no row is
  // selected, while the selected one takes no key, and for an item the page
  // holds no snapshot of.
  #selectedItem(p: StreamKeyParams): Item | null {
    const selected = this.selected.get();
    if (selected === null || !p.model.keyedIds(p.openGroups).includes(selected)) return null;
    return p.item(selected);
  }
}
