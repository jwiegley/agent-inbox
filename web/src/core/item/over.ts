// What stands over an item's screen (S6.4, S6.9, S6.10; the design, section
// 8): the one sheet that is open over the item, a Reply's or a No, then
// chat's text, a steward's letter and condition, every option of an item with
// more than four, or the confirmation of a steward question's Drop; and the
// screen's menu. A screen opens and closes them here, draws what `drawn`
// gives it, and keeps no such state of its own: what keeps a key from the
// item under a sheet, and a sheet from being drawn over an item other than
// the one it was opened on, is then plain code that a test runs (the
// screens' review, U12 and U18).
//
// A sheet is its item's. It is opened on the item a view shows, where that
// view offers it (sheetStands), and it is let go of, for good, by the first
// drawing that no longer offers it: another item on screen, or none; a
// screen pushed over the item; the cover of a hidden page, above which the
// browser would draw a modal dialog; a bar that has its options no more. So
// no drawing shows a sheet over another item, no tap in one answers or drops
// an item John did not open it on, and a sheet that went does not come back
// by itself when its item does. The menu is its item's in the same way, and
// goes under a cover as a sheet does.
//
// A sheet's text is the page's own memory. At a purge of Positron text
// (C1.6) the sheet of a Positron item goes, whatever is drawn: what John
// typed in it is not left standing in a field. What the session keeps of it,
// the flow's draft and the kept letter, went at the purge itself; of any
// other item it stays for the next sheet, as at every close.
//
// Letting go in `drawn` changes no cell: the drawing that asked is the one
// that draws without the sheet. Every other change moves `changes` on, by
// which a screen that reads it is drawn again.
import { Cell } from "../observe";
import { formPlace, sheetStands } from "./screenModel";
import type { ItemView } from "./screenModel";
import type { ConditionSheet, TextSheet } from "./sheets";

// A sheet as it is opened: a text sheet with its value, a Reply's or a No,
// then chat's; a steward's letter sheet with its value; every option; Drop's
// confirmation.
// `local` is set, and only then present, on the sheet of a typed answer to a question of a form that the screen asks itself
// (item/wholeForm.ts; J221): its Send keeps his words as that question's answer and sends nothing, so the screen neither tells its
// model of a Send nor goes on from the item when the sheet has ended.
export type SheetOf = { kind: "reply" | "no-then-chat"; text: TextSheet; local?: true } | { kind: "condition"; condition: ConditionSheet } | { kind: "more-options" | "drop" };

// The sheet that is open: with the id of the item it was opened on, whether
// that is a Positron item, and the control that opened it, which takes the
// focus back, as the screen names it (`O`, an element of the page).
// And where the item's screen asked a question of a form by itself as the sheet opened, or showed that form's review, the place it
// stood at (`at`; screenModel's `formPlace`), left out on any other screen: the sheet is that question's, and goes when the screen asks another.
export type OpenSheet<O> = SheetOf & { itemId: string; positron: boolean; opener: O | null; at?: string };

// What a drawing shows of what stands over the item: the sheet, null for none, and whether the menu is open.
export interface OverDrawn<O> { sheet: OpenSheet<O> | null; menu: boolean }

export class ItemOver<O> {
  // Counts the changes of what stands over the item that no drawing made: an open, a close, a purge.
  readonly changes = new Cell(0);

  // The sheet that is open; null for none.
  #sheet: OpenSheet<O> | null = null;
  // The sheet the last drawing drew; null for none.
  #drawn: OpenSheet<O> | null = null;
  // The id of the item the menu was opened on; null while the menu is shut.
  #menu: string | null = null;
  readonly #unsubscribe: () => void;

  // `purges` is the session's count of purges of Positron text.
  constructor(purges: { subscribe: (listener: (count: number) => void) => () => void }) {
    this.#unsubscribe = purges.subscribe(() => {
      if (this.#sheet?.positron === true) this.close();
    });
  }

  // Opens `sheet` over the item `view` shows, in place of any that is open,
  // and says whether it did: not where the view shows no item, or does not
  // offer the sheet. A text sheet that is not opened awaits no draft.
  open(view: ItemView | null, sheet: SheetOf, opener: O | null): boolean {
    const itemId = view?.id ?? null, at = formPlace(view);
    if (view === null || itemId === null || !sheetStands({ kind: sheet.kind, itemId, ...(at === null ? {} : { at }) }, view, false)) {
      if (sheet.kind === "reply" || sheet.kind === "no-then-chat") sheet.text.end();
      return false;
    }
    this.#let();
    this.#sheet = { ...sheet, itemId, positron: view.positron, opener, ...(at === null ? {} : { at }) };
    this.#moved();
    return true;
  }

  // Closes the sheet that is open, if any. What John typed in it stays where
  // the session keeps it: a text sheet's as the flow's draft, a letter
  // sheet's letter and condition in the session's store of them.
  close(): void {
    if (this.#sheet === null) return;
    this.#let();
    this.#moved();
  }

  // Whether `sheet` is the one open now.
  isOpen(sheet: OpenSheet<O>): boolean {
    return this.#sheet === sheet;
  }

  // The menu's button: opens the menu on the item `view` shows, or shuts it. It says whether the menu is open afterwards.
  toggleMenu(view: ItemView | null): boolean {
    this.#menu = this.#menu !== null ? null : view?.id ?? null;
    this.#moved();
    return this.#menu !== null;
  }

  // Shuts the menu.
  shutMenu(): void {
    if (this.#menu === null) return;
    this.#menu = null;
    this.#moved();
  }

  // Escape: closes the sheet and the menu, whichever is open, and says whether one was.
  shut(): boolean {
    if (!this.covers()) return false;
    this.#let();
    this.#menu = null;
    this.#moved();
    return true;
  }

  // Whether a sheet or the menu is open over the item: under either, only
  // Escape and a sheet's send key reach the screen (section 8). It is asked
  // at each press, and says so from the open itself, drawn yet or not.
  covers(): boolean {
    return this.#sheet !== null || this.#menu !== null;
  }

  // What stands over the item in the drawing of `view`, `covered` while a
  // screen pushed over the item or the cover of a hidden page lies over it.
  // A sheet the drawing no longer offers (sheetStands), and a menu of
  // another item than the one shown or under a cover, is let go of here, for
  // good: the drawing draws without it, and so does every later one.
  drawn(view: ItemView | null, covered: boolean): OverDrawn<O> {
    if (this.#sheet !== null && !sheetStands(this.#sheet, view, covered)) this.#let();
    if (this.#menu !== null && (covered || view?.id !== this.#menu)) this.#menu = null;
    this.#drawn = this.#sheet;
    return { sheet: this.#sheet, menu: this.#menu !== null };
  }

  // The sheet a send key sends (section 8): the one that is open and that
  // the last drawing drew. One opened since, which John has not seen yet, is
  // not it.
  get standing(): OpenSheet<O> | null {
    return this.#sheet !== null && this.#sheet === this.#drawn ? this.#sheet : null;
  }

  // The screen has gone: nothing stands over it, and no purge is heard.
  gone(): void {
    this.#unsubscribe();
    this.#let();
    this.#menu = null;
  }

  // Lets go of the sheet that is open: a text sheet awaits no draft any more.
  #let(): void {
    const sheet = this.#sheet;
    if (sheet !== null && (sheet.kind === "reply" || sheet.kind === "no-then-chat")) sheet.text.end();
    this.#sheet = null;
    this.#drawn = null;
  }

  #moved(): void {
    this.changes.set(this.changes.get() + 1);
  }
}
