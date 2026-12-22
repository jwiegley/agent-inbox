// What stands over a chat's screen (the system design's S7.4, S6.4 and
// S6.9; the design, section 8): the confirmation hera asks for before a
// message goes, `Send as a command?` or a steward's control by what it does,
// never for one of John's own quick replies, which his press confirmed (J253);
// the one sheet of a question pinned over the composer, a Reply's or a No,
// then chat's text, a steward's letter and condition, or every option of a
// question with more than four (John's J60); and the menu of the chat's bar.
// A screen opens and closes them here, draws what `drawn` gives it, and
// keeps no such state of its own: what keeps a key from the chat under any
// of them, and a sheet from being drawn for a question other than the one it
// was opened on, is then plain code that a test runs, as for an item's
// screen (item/over.ts), whose rules these are. A detail's panels have the
// same record for their sheets (ui/side/OpenItems.tsx), with no
// confirmation and no menu.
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
// the moment hera asked, which is long past by then. The menu opens beside
// nothing, and goes where a sheet opens and where a confirmation is drawn.
//
// A sheet is its question's. It is let go of, for good, by the first
// drawing that pins that question no more, so that no drawing shows it over
// another question, no Send in it answers a question John did not open it
// on, and a sheet that went does not come back by itself. The sheet of every
// option is its bar's besides: it goes with the first drawing whose question
// offers no such sheet, as when its answer settled elsewhere. It lists the
// options as the bar had them when it opened, so that none of them moves
// under a finger while it stands; what a tap in it answers is judged at the
// tap, by the list of the questions (chat/questions.ts), of the bar as it
// then stands. A text sheet and a letter sheet stand with their question
// whatever its bar reads, as on the item's own screen, where a Send finds
// hera's own line.
//
// Under the root's cover, the cover of a hidden page, above which the
// browser would draw a modal dialog, nothing is drawn, and everything is
// closed (`covered`): the sheet, whose words stay where the session keeps
// them, the menu, and the confirmation, which is cancelled through the
// model, so that the composer keeps its text and John asks again.
//
// A sheet's text is the page's own memory. At a purge of Positron text
// (C1.6) the sheet of a Positron question goes, whatever its kind and
// whatever is drawn; of any other it stays, as the confirmation does, which
// is about John's own words.
//
// Letting go in `drawn` changes no cell: the drawing that asked is the one
// that draws without the sheet or the menu. An open, a close and a purge
// move `changes` on, by which a screen that reads it is drawn again; the
// confirmation's coming and going is the model's view's to say.
import type { AnswerBar, OptionButton } from "../item/answerBar";
import type { ConditionSheet, TextSheet } from "../item/sheets";
import * as L from "../lines";
import { Cell } from "../observe";
import type { ChatPrompt } from "./model";

// The confirmation's question (S7.4; C3.4, C11.1): `Send as a command?` for
// a text that would go as a command, and for a steward's control `Confirm:
// {effect}.`, with what the control does in hera's own words.
export function promptQuestion(prompt: ChatPrompt): string {
  return prompt.type === "command" ? L.sendAsCommand : L.confirmControl(prompt.effect);
}

// A sheet as it is opened over a pinned question: a text sheet with its
// value, a Reply's or a No, then chat's; a steward's letter sheet with its
// value; every option, the buttons of the bar's `moreSheet` as they stood at
// the press.
export type ChatSheetOf = { kind: "reply" | "no-then-chat"; text: TextSheet } | { kind: "condition"; condition: ConditionSheet } | { kind: "more-options"; options: OptionButton[] };

// The sheet that is open: with the id of the question it was opened on,
// whether that is a Positron item, and the control that opened it, which
// takes the focus back, as the screen names it (`O`, an element of the
// page).
export type OpenChatSheet<O> = ChatSheetOf & { itemId: string; positron: boolean; opener: O | null };

// What a drawing shows of what stands over the chat: the sheet, null for none, the confirmation, null for none, and whether the bar's menu is open.
export interface ChatOverDrawn<O> { sheet: OpenChatSheet<O> | null; prompt: ChatPrompt | null; menu: boolean }

// What a drawing says of a question it pins: its id, and the bar its panel
// draws, by which the sheet of every option stands; a question told without
// its bar offers no such sheet.
export interface DrawnQuestion { id: string; screen?: { bar: AnswerBar } }

// Whether `question` still offers the sheet `open`, which was opened on it:
// the sheet of every option while its bar is an options' bar that has one;
// any other with the question itself.
function offered(open: ChatSheetOf, question: DrawnQuestion): boolean {
  if (open.kind !== "more-options") return true;
  const bar = question.screen?.bar;
  return bar !== undefined && bar.type === "options" && bar.moreSheet !== null;
}

// The sheet `sheet` is told that it has gone, where it awaits something: a text sheet, its draft.
function ended(sheet: ChatSheetOf): void {
  if (sheet.kind === "reply" || sheet.kind === "no-then-chat") sheet.text.end();
}

// What the record reads of the chat's model: the confirmation it asks for
// now, null for none, and the cancelling of it, which sends nothing and
// leaves the composer its text.
export interface Confirming { prompt: () => ChatPrompt | null; cancel: () => void }

export class ChatOver<O> {
  // Counts the changes of what stands over the chat that no drawing made and the model's view does not say: a sheet's open and its close, and the menu's.
  readonly changes = new Cell(0);

  readonly #confirming: Confirming;
  // The sheet that is open; null for none.
  #sheet: OpenChatSheet<O> | null = null;
  // The sheet the last drawing drew; null for none.
  #drawn: OpenChatSheet<O> | null = null;
  // Whether the bar's menu is open.
  #menu = false;
  readonly #unsubscribe: () => void;

  // `purges` is the session's count of purges of Positron text; `confirming` is the chat's model, as far as this record reads it.
  constructor(purges: { subscribe: (listener: (count: number) => void) => () => void }, confirming: Confirming) {
    this.#confirming = confirming;
    this.#unsubscribe = purges.subscribe(() => {
      if (this.#sheet?.positron === true) this.close();
    });
  }

  // What stands over the chat now: the sheet that is open, else the confirmation the model asks for, else the bar's menu, else nothing.
  kind(): "none" | "confirm" | "sheet" | "menu" {
    if (this.#sheet !== null) return "sheet";
    if (this.#confirming.prompt() !== null) return "confirm";
    return this.#menu ? "menu" : "none";
  }

  // Whether anything stands over the chat: under it only Escape reaches the
  // chat, and a sheet's send key its sheet (section 8). It is asked at each
  // press, and says so from the open itself, drawn yet or not.
  covers(): boolean {
    return this.kind() !== "none";
  }

  // Opens `sheet` over the pinned question `question`, in place of any that
  // is open and of the menu, and says whether it did: not where there is no
  // question, and not while a confirmation is asked. A text sheet that is not
  // opened awaits no draft.
  open(question: { id: string; positron: boolean } | null, sheet: ChatSheetOf, opener: O | null): boolean {
    if (question === null || this.#confirming.prompt() !== null) {
      ended(sheet);
      return false;
    }
    this.#let();
    this.#menu = false;
    this.#sheet = { ...sheet, itemId: question.id, positron: question.positron, opener };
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
  isOpen(sheet: OpenChatSheet<O>): boolean {
    return this.#sheet === sheet;
  }

  // The button of the bar's menu: opens the menu, or shuts it, and says
  // whether it is open afterwards. It opens beside nothing: not over a sheet,
  // and not while a confirmation is asked.
  toggleMenu(): boolean {
    if (!this.#menu && (this.#sheet !== null || this.#confirming.prompt() !== null)) return false;
    this.#menu = !this.#menu;
    this.#moved();
    return this.#menu;
  }

  // Shuts the bar's menu.
  shutMenu(): void {
    if (!this.#menu) return;
    this.#menu = false;
    this.#moved();
  }

  // Escape: closes the sheet that is open; with none open, cancels the
  // confirmation the model asks for; with neither, shuts the bar's menu. It
  // says whether any of them stood.
  shut(): boolean {
    if (this.#sheet !== null) {
      this.close();
      return true;
    }
    if (this.#confirming.prompt() !== null) {
      this.#confirming.cancel();
      return true;
    }
    if (!this.#menu) return false;
    this.shutMenu();
    return true;
  }

  // The root was covered: the sheet is closed, the menu shut and the
  // confirmation cancelled, for good. Nothing changes where nothing stood.
  covered(): void {
    this.close();
    this.shutMenu();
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
  // whose question is pinned no more, the sheet of every option whose
  // question offers none any more (`offered`), and any sheet under the cover,
  // is let go of here, for good: the drawing draws without it, and so does
  // every later one. The confirmation is drawn while no sheet stands and
  // nothing covers the root; one asked behind a sheet is the screen's to
  // cancel (`behind`), and is not drawn meanwhile. The menu is drawn while
  // nothing else is and nothing covers the root, and is let go of otherwise.
  drawn(pinned: readonly DrawnQuestion[], covered: boolean): ChatOverDrawn<O> {
    const open = this.#sheet;
    if (open !== null && (covered || !pinned.some((question) => question.id === open.itemId && offered(open, question)))) this.#let();
    this.#drawn = this.#sheet;
    const prompt = covered || this.#sheet !== null ? null : this.#confirming.prompt();
    if (covered || this.#sheet !== null || prompt !== null) this.#menu = false;
    return { sheet: this.#sheet, prompt, menu: this.#menu };
  }

  // The sheet a send key sends (section 8): the one that is open and that
  // the last drawing drew. One opened since, which John has not seen yet,
  // is not it.
  get standing(): OpenChatSheet<O> | null {
    return this.#sheet !== null && this.#sheet === this.#drawn ? this.#sheet : null;
  }

  // The screen has gone: no sheet and no menu stands over it, and no purge
  // is heard. The confirmation is the model's, which outlives a screen while
  // a hold of its is pending, and is left as it is.
  gone(): void {
    this.#unsubscribe();
    this.#let();
    this.#menu = false;
  }

  // Lets go of the sheet that is open: a text sheet awaits no draft any more.
  #let(): void {
    if (this.#sheet !== null) ended(this.#sheet);
    this.#sheet = null;
    this.#drawn = null;
  }

  #moved(): void {
    this.changes.set(this.changes.get() + 1);
  }
}
