// What stands over a chat's screen (the system design's S7.4, S6.4 and
// S6.9; the design, section 8): the confirmation hera asks for before a
// message goes, `Send as a command?` or a steward's control by what it does;
// and the one text sheet of a question pinned over the composer, a Reply's
// or a No, then chat's. A screen opens and closes them here, draws what
// `drawn` gives it, and keeps no such state of its own: what keeps a key
// from the chat under either, and a sheet from being drawn for a question
// other than the one it was opened on, is then plain code that a test runs,
// as for an item's screen (item/over.ts), whose rules these are.
//
// The confirmation is the chat's model's: the model opens it when hera
// asks, and closes it at John's answer and at the next send. This record
// reads it at each press and at each drawing, and never keeps it, so that
// it stands over the chat from the moment the model asks, drawn yet or not.
//
// One thing stands at a time. A sheet is opened over a pinned question only
// while no confirmation is asked; a confirmation hera asks for while John
// writes in a sheet is not drawn over it, and does not wait behind it
// either: the screen says so when hera asks (`behind`), and it is cancelled,
// as under the cover. Were it to wait, it would be drawn when the sheet
// goes, where the sheet stood, with its Send live: its wait is counted from
// the moment hera asked, which is long past by then.
//
// A sheet is its question's. It is let go of, for good, by the first
// drawing that pins that question no more, so that no drawing shows it over
// another question, no Send in it answers a question John did not open it
// on, and a sheet that went does not come back by itself.
//
// Under the root's cover, the cover of a hidden page, above which the
// browser would draw a modal dialog, nothing is drawn, and everything is
// closed (`covered`): the sheet, whose text stays where the session keeps
// it, and the confirmation, which is cancelled through the model, so that
// the composer keeps its text and John asks again.
//
// A sheet's text is the page's own memory. At a purge of Positron text
// (C1.6) the sheet of a Positron question goes, whatever is drawn; of any
// other it stays, as the confirmation does, which is about John's own
// words.
//
// Letting go in `drawn` changes no cell: the drawing that asked is the one
// that draws without the sheet. An open, a close and a purge move `changes`
// on, by which a screen that reads it is drawn again; the confirmation's
// coming and going is the model's view's to say.
import type { TextSheet } from "../item/sheets";
import * as L from "../lines";
import { Cell } from "../observe";
import type { ChatPrompt } from "./model";

// The confirmation's question (S7.4; C3.4, C11.1): `Send as a command?` for
// a text that would go as a command, and for a steward's control `Confirm:
// {effect}.`, with what the control does in hera's own words.
export function promptQuestion(prompt: ChatPrompt): string {
  return prompt.type === "command" ? L.sendAsCommand : L.confirmControl(prompt.effect);
}

// A sheet as it is opened over a pinned question: a text sheet with its value, a Reply's or a No, then chat's.
export interface ChatSheetOf { kind: "reply" | "no-then-chat"; text: TextSheet }

// The sheet that is open: with the id of the question it was opened on,
// whether that is a Positron item, and the control that opened it, which
// takes the focus back, as the screen names it (`O`, an element of the
// page).
export type OpenChatSheet<O> = ChatSheetOf & { itemId: string; positron: boolean; opener: O | null };

// What a drawing shows of what stands over the chat: the sheet, null for none, and the confirmation, null for none.
export interface ChatOverDrawn<O> { sheet: OpenChatSheet<O> | null; prompt: ChatPrompt | null }

// What the record reads of the chat's model: the confirmation it asks for
// now, null for none, and the cancelling of it, which sends nothing and
// leaves the composer its text.
export interface Confirming { prompt: () => ChatPrompt | null; cancel: () => void }

export class ChatOver<O> {
  // Counts the changes of what stands over the chat that no drawing made and the model's view does not say: a sheet's open and its close.
  readonly changes = new Cell(0);

  readonly #confirming: Confirming;
  // The sheet that is open; null for none.
  #sheet: OpenChatSheet<O> | null = null;
  // The sheet the last drawing drew; null for none.
  #drawn: OpenChatSheet<O> | null = null;
  readonly #unsubscribe: () => void;

  // `purges` is the session's count of purges of Positron text; `confirming` is the chat's model, as far as this record reads it.
  constructor(purges: { subscribe: (listener: (count: number) => void) => () => void }, confirming: Confirming) {
    this.#confirming = confirming;
    this.#unsubscribe = purges.subscribe(() => {
      if (this.#sheet?.positron === true) this.close();
    });
  }

  // What stands over the chat now: the sheet that is open, else the confirmation the model asks for, else nothing.
  kind(): "none" | "confirm" | "sheet" {
    if (this.#sheet !== null) return "sheet";
    return this.#confirming.prompt() === null ? "none" : "confirm";
  }

  // Whether anything stands over the chat: under it only Escape reaches the
  // chat, and a sheet's send key its sheet (section 8). It is asked at each
  // press, and says so from the open itself, drawn yet or not.
  covers(): boolean {
    return this.kind() !== "none";
  }

  // Opens `sheet` over the pinned question `question`, in place of any that
  // is open, and says whether it did: not where there is no question, and
  // not while a confirmation is asked. A sheet that is not opened awaits no
  // draft.
  open(question: { id: string; positron: boolean } | null, sheet: ChatSheetOf, opener: O | null): boolean {
    if (question === null || this.#confirming.prompt() !== null) {
      sheet.text.end();
      return false;
    }
    this.#let();
    this.#sheet = { ...sheet, itemId: question.id, positron: question.positron, opener };
    this.#moved();
    return true;
  }

  // Closes the sheet that is open, if any. What John typed in it stays where the session keeps it, as the flow's draft.
  close(): void {
    if (this.#sheet === null) return;
    this.#let();
    this.#moved();
  }

  // Whether `sheet` is the one open now.
  isOpen(sheet: OpenChatSheet<O>): boolean {
    return this.#sheet === sheet;
  }

  // Escape: closes the sheet that is open; with none open, cancels the
  // confirmation the model asks for. It says whether either stood.
  shut(): boolean {
    if (this.#sheet !== null) {
      this.close();
      return true;
    }
    if (this.#confirming.prompt() === null) return false;
    this.#confirming.cancel();
    return true;
  }

  // The root was covered: the sheet is closed and the confirmation
  // cancelled, for good. Nothing changes where nothing stood.
  covered(): void {
    this.close();
    if (this.#confirming.prompt() !== null) this.#confirming.cancel();
  }

  // hera asked for a confirmation, or may have: one that stands behind a
  // sheet is cancelled, for good, through the model, so that the composer
  // keeps its text and John sends again once the sheet has gone. The sheet
  // stays as it is. Nothing changes where no sheet stands, and where none is
  // asked: a confirmation with nothing over it is the one John reads.
  behind(): void {
    if (this.#sheet !== null && this.#confirming.prompt() !== null) this.#confirming.cancel();
  }

  // What stands over the chat in a drawing that pins the questions `pinned`,
  // `covered` while the cover of a hidden page lies over the root. A sheet
  // whose question is pinned no more, and any sheet under the cover, is let
  // go of here, for good: the drawing draws without it, and so does every
  // later one. The confirmation is drawn while no sheet stands and nothing
  // covers the root; one asked behind a sheet is the screen's to cancel
  // (`behind`), and is not drawn meanwhile.
  drawn(pinned: readonly { id: string }[], covered: boolean): ChatOverDrawn<O> {
    const open = this.#sheet;
    if (open !== null && (covered || !pinned.some((question) => question.id === open.itemId))) this.#let();
    this.#drawn = this.#sheet;
    return { sheet: this.#sheet, prompt: covered || this.#sheet !== null ? null : this.#confirming.prompt() };
  }

  // The sheet a send key sends (section 8): the one that is open and that
  // the last drawing drew. One opened since, which John has not seen yet,
  // is not it.
  get standing(): OpenChatSheet<O> | null {
    return this.#sheet !== null && this.#sheet === this.#drawn ? this.#sheet : null;
  }

  // The screen has gone: no sheet stands over it, and no purge is heard.
  // The confirmation is the model's, which outlives a screen while a hold of
  // its is pending, and is left as it is.
  gone(): void {
    this.#unsubscribe();
    this.#let();
  }

  // Lets go of the sheet that is open: it awaits no draft any more.
  #let(): void {
    this.#sheet?.text.end();
    this.#sheet = null;
    this.#drawn = null;
  }

  #moved(): void {
    this.changes.set(this.changes.get() + 1);
  }
}
