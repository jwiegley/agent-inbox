// The boxes he has checked on a question that takes several of its options (item/several.ts; CC-179, J202), kept for
// the session by the question's id, so that they stand where the question's screen is drawn again: after a step to
// another item and back, after an Undo inside his answer's hold, which brings the question back as he had it, and
// for a question that comes back because its answer was not delivered.
//
// A box is its option's key. The boxes are of the question as it was when the first of them was checked: its
// words, its step where it is a form's, and its options' keys and labels. Where hera serves the question with
// other options under the same words, the boxes he checked are of options that are no more: they are cleared,
// and the question's screen says so until he checks a box again (`cleared`). Where the words or the step are
// others, it is another question under the same id, a form's next step: the boxes are cleared and nothing is
// said, since he checked none of this one's. An option that hera disables keeps its box and is not counted
// (`chosenOf`), and is counted again if she enables it.
//
// Nothing here is sent or stored: checking a box writes nothing, and a page that is loaded anew has no box checked.
//
// The boxes are kept by the question's words and its options' labels, which of a Positron item are Positron text
// (C1.6): at a purge the boxes of every Positron item go with them (`forgetPositron`), so that such a question has
// no box checked when he comes back to the page, and a personal question's boxes stay.
import { Cell } from "../observe";
import type { Item } from "../wire/item";
import { chosenOf } from "./several";

interface Boxes { question: string; options: string; keys: Set<string>; cleared: boolean; positron: boolean }

// What the boxes of a question are of: its words and its step, and its options by key and label.
function questionOf(item: Item): string {
  return JSON.stringify([item.ask, item.form === null ? null : item.form.step]);
}

function optionsOf(item: Item): string {
  return JSON.stringify((item.options ?? []).map((option) => [option.key, option.label]));
}

export class Checks {
  // Counts the changes of any box, for a screen that draws boxes to draw again.
  readonly changes = new Cell<number>(0);
  readonly #boxes = new Map<string, Boxes>();

  // The boxes of `item` as it stands now, those of options that are no more let go.
  #of(item: Item): Boxes | null {
    const boxes = this.#boxes.get(item.id);
    if (boxes === undefined) return null;
    const question = questionOf(item), options = optionsOf(item);
    if (boxes.question === question && boxes.options === options) return boxes;
    const same = boxes.question === question;
    const now: Boxes = { question, options, keys: new Set(), cleared: same && (boxes.cleared || boxes.keys.size > 0), positron: boxes.positron || item.positron };
    if (now.cleared) this.#boxes.set(item.id, now);
    else this.#boxes.delete(item.id);
    return now.cleared ? now : null;
  }

  // The options of `item` that are checked and can be chosen, by their keys, in the options' order: what a Submit sends.
  checked(item: Item): string[] {
    const boxes = this.#of(item);
    return boxes === null ? [] : chosenOf(item, boxes.keys);
  }

  // Whether the boxes he had checked on `item` were cleared because its options are others now, and he has checked none since.
  cleared(item: Item): boolean {
    return this.#of(item)?.cleared ?? false;
  }

  // The box of the option `key` of `item` is checked where it was not, and not where it was. Nothing for a key that is no option of
  // `item` that can be chosen. It says whether a box changed.
  toggle(item: Item, key: string): boolean {
    if (!(item.options ?? []).some((option) => option.key === key && option.enabled)) return false;
    const boxes = this.#of(item) ?? { question: questionOf(item), options: optionsOf(item), keys: new Set<string>(), cleared: false, positron: item.positron };
    if (!boxes.keys.delete(key)) boxes.keys.add(key);
    boxes.cleared = false;
    if (boxes.keys.size === 0) this.#boxes.delete(item.id);
    else this.#boxes.set(item.id, boxes);
    this.changes.set(this.changes.get() + 1);
    return true;
  }

  // The boxes of `item` are those of the options `keys`, as he had checked them: where he comes back to a question of a form that the
  // screen asks itself, which he answered on this page (item/wholeForm.ts). Keys that are no options of `item` are left out.
  put(item: Item, keys: readonly string[]): void {
    const own = new Set((item.options ?? []).map((option) => option.key));
    const kept = new Set(keys.filter((key) => own.has(key)));
    if (kept.size === 0) this.#boxes.delete(item.id);
    else this.#boxes.set(item.id, { question: questionOf(item), options: optionsOf(item), keys: kept, cleared: false, positron: item.positron });
    this.changes.set(this.changes.get() + 1);
  }

  // The boxes of the item `id` are let go: the pairing ended, or the question is gone for good.
  forget(id: string): void {
    if (this.#boxes.delete(id)) this.changes.set(this.changes.get() + 1);
  }

  // The purge of Positron text (C1.6): the boxes go, with the words and the labels they are kept by, of every item
  // that was a Positron one when a box of it was checked, that the session holds as one now (`held`, its newest
  // snapshot of the item), or that it holds no more, of which nothing says that it is none.
  forgetPositron(held: (id: string) => Item | null): void {
    let gone = false;
    for (const [id, boxes] of [...this.#boxes]) {
      if (!boxes.positron && held(id)?.positron === false) continue;
      this.#boxes.delete(id);
      gone = true;
    }
    if (gone) this.changes.set(this.changes.get() + 1);
  }
}
