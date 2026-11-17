// The selected row of the stream, and what a key does there (the design,
// section 8): J and K move the selection, Return and O open the selected
// row, a digit, Y and N answer it, E marks it read and Z undoes. The
// selection is this client's own: the native stream opened a row at each J
// and K, and took no key for an answer.
//
// This file says what a key comes to and does none of it: the screen that
// takes the effect sets the selection, opens the item, and answers through
// the flow with the version of the row as it is drawn. A key answers only
// what the row's swipe could answer (rowKeyAnswer): on a risky or protected
// item, and on any other the row may not answer, the key opens the item,
// where an answer is armed first (S6.7).
import type { KeyAction } from "../app/keyMap";
import { Cell } from "../observe";
import { isChatId } from "../wire/item";
import type { Item } from "../wire/item";
import type { LocalState } from "./local";
import type { StreamModel } from "./model";
import { rowKeyAnswer } from "./rowActions";

// What a key comes to on the stream; null for a key that does nothing there.
//
// - select: the row of the item `id` becomes the selected one.
// - open: the item `id` is opened.
// - answer: the item `id` is answered with the option `key`, from the keyboard.
// - read: the item `id` is marked read.
// - undo: John's latest write is undone within its hold.
export type StreamKeyEffect = { type: "select"; id: string | null } | { type: "open"; id: string } | { type: "answer"; id: string; key: string }
  | { type: "read"; id: string } | { type: "undo" } | null;

// What an effect is judged on: the model, whose rows the keys move through;
// the unreachable hosts' groups that are open; the item of an id as its row
// is drawn, or null where the page holds none; the device's own marks; and
// whether an item's row stands in its unreachable host's group.
export interface StreamKeyParams { model: StreamModel; openGroups: ReadonlySet<string>; item: (id: string) => Item | null; local: LocalState;
  unreachable: (id: string) => boolean }

export class StreamSelection {
  // The id of the item whose row is selected; null while none is.
  readonly selected = new Cell<string | null>(null);

  // Keeps the selection while its row takes keys, and clears it otherwise:
  // when its item has left the rows shown, and when its unreachable host's
  // group is shut. The screen calls it after each change of either.
  follow(model: StreamModel, openGroups: ReadonlySet<string>): void {
    const selected = this.selected.get();
    if (selected !== null && !model.keyedIds(openGroups).includes(selected)) this.selected.set(null);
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
  //   names no option of it.
  // - markReadOrDone: marks the selected notice or question read. On a chat
  //   it does nothing here: Done for now is the chat's own.
  // - undo: undoes, whatever is selected.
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
        const key = rowKeyAnswer(item, p.local, p.unreachable(item.id), action);
        return key === null ? { type: "open", id: item.id } : { type: "answer", id: item.id, key };
      }
      case "markReadOrDone": {
        const item = this.#selectedItem(p);
        return item === null || isChatId(item.id) ? null : { type: "read", id: item.id };
      }
      case "undo":
        return { type: "undo" };
      default:
        return null;
    }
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
