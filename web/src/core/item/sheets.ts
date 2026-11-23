// The sheets of an item as values (S6.4, S6.9, C3.3; the design, 7.6 and
// section 8): what a Reply's sheet, a No, then chat's and a steward's letter
// sheet hold while they are open, and what their Send does. A screen draws
// `state` and calls the methods; it decides nothing. Of the native
// ReplySheet and StewardReplySheet this carries what is no drawing.
//
// A text sheet's text is the flow's draft (`AnswerFlow.sheetDraft`,
// `keepTyping`): the sheet opens on it, so that a text left unsent, refused,
// or put back by an Undo, a dropped hold or a refused receipt is there again,
// and each change of the field is kept there at once. For an item the flow
// keeps no draft of, it looks in the store with a wait; what it finds comes
// into the sheet once it is there, unless John has typed meanwhile.
//
// A Send reads the version on screen at the tap, never one read when the
// sheet opened, so that what hera is sent is the digest of the words John
// read then (7.6 item 4). With no version on screen, as after a purge took a
// Positron item's text, and with the version of another item than the sheet
// opened on, it does nothing: the text stays, and goes nowhere.
//
// What became of a Send. Held: the sheet closes, and says it was sent.
// Uncertain: it closes without saying the text was placed, since the strip
// and the item say what is known. Refused: it stays open, the text in it and
// the line under the field, the device's own or hera's as it stands. hera's
// question before a text goes as a command (C11.1's `confirm_command`) is
// the sheet's to ask: Yes sends the text again under the same message id as
// a command, and No leaves the text where it is.
//
// The line under the field is about the text that was sent. A text John
// changes keeps the line only while the device's own judgement of the new
// text is that very line; any other goes with the text it was about.
//
// A steward's letter and its condition travel on the answer call, never on
// a Reply's (C3.3): the letter sheet answers the version on screen with the
// letter chosen and the condition, null for none. The condition is judged
// here as hera judges it, before anything is sent, with every character
// kept. Its letter and its text are the sheet's own; so that they survive
// the sheet going by any way, another item shown under it or the screen gone
// at the browser's Back, as a text sheet's draft does, each change of them is
// kept by item id in a store of the session's (KeptLetters), in memory alone,
// a new sheet opens on what is kept of its item, and what was sent is kept no
// more. A letter is kept with the version it was chosen on, and comes back
// only on a version hera served under the same digest: on any other the
// words it was chosen for may have changed under the same key, and the sheet
// opens with no letter. The same holds of a sheet that stays open while the
// version on screen changes: its Send drops a letter chosen on a version
// served under another digest, and sends nothing until one is chosen on the
// words shown. A Positron item's go at the purge (C1.6), and a
// sheet whose Send was out across a purge writes none back. On an item's
// screen the answer is the screen's model's to make (`answerWithCondition`),
// which goes on from the item once it is taken, and which sends nothing,
// null, where the version handed it is not the one on screen: the sheet then
// stays as it is.
import { sameServedDigest } from "../digest";
import { Cell } from "../observe";
import type { Item } from "../wire/item";
import type { AnswerFlow, FlowResult } from "./answerFlow";
import type { Shown } from "./copies";
import { conditionRefusal, replyRefusal } from "./replyText";
import type { SheetDraft, SheetForm } from "./sheetDraft";

// Half of a surrogate pair by itself. Under the u flag a pair is one character, which the class does not match.
const LONE_SURROGATE = /[\uD800-\uDFFF]/gu;

// `text` as a field's text is taken: without any half of a surrogate pair
// that stands by itself, as a paste cut inside an emoji leaves one. Such a
// text can be neither signed nor sent, and the half shows as nothing John
// typed; with it dropped here, what he sees is what is sent.
export function withoutLoneSurrogates(text: string): string {
  return text.replace(LONE_SURROGATE, "");
}

// What a text sheet shows.
// - text: the field's text, John's as he typed it.
// - line: why the text was not sent, under the field; while `asksCommand`, hera's question. Null for none.
// - sending: a Send is out; the field takes no typing meanwhile.
// - asksCommand: hera asks whether the text goes as a command.
// - closed: the sheet has ended: `sent` once hera holds the write, `uncertain` where the device cannot tell what hera holds.
export interface TextSheetState { text: string; line: string | null; sending: boolean; asksCommand: boolean; closed: "sent" | "uncertain" | null }

// What a text sheet asks of the flow.
type TextFlow = Pick<AnswerFlow, "sheetDraft" | "sheetDrafts" | "keepTyping" | "clearSheetLine" | "reply" | "heldChat">;

// A Reply's sheet, or a No, then chat's.
export class TextSheet {
  readonly state: Cell<TextSheetState>;

  readonly #flow: TextFlow;
  readonly #form: SheetForm;
  readonly #version: () => Shown<Item> | null;
  // The item the sheet opened on; null when the screen showed no version then.
  readonly #itemId: string | null;
  // The chat hera's 202 named for a No, then chat.
  #chatId: string | null = null;
  // Ends the wait for a draft the flow looks for; null while none is awaited.
  #stopWaiting: (() => void) | null = null;

  // A sheet of `form` on the version `version` gives now, opened on the
  // draft the flow keeps for its item. `version` is asked again at each Send.
  constructor(flow: TextFlow, form: SheetForm, version: () => Shown<Item> | null) {
    this.#flow = flow;
    this.#form = form;
    this.#version = version;
    const item = version()?.item ?? null;
    this.#itemId = item?.id ?? null;
    const draft = item === null ? null : flow.sheetDraft(item, form);
    this.state = new Cell<TextSheetState>({ text: draft?.text ?? "", line: draft?.line ?? null, sending: false, asksCommand: false, closed: null });
    if (item !== null && draft === null) this.#stopWaiting = flow.sheetDrafts.subscribe((drafts) => this.#found(drafts.get(item.id) ?? null));
  }

  // The chat hera named for a No, then chat it holds, which the page opens; null for a Reply, and until a Send is held.
  get chatId(): string | null {
    return this.#chatId;
  }

  // The field's text is now `text`: it is kept as the item's draft, and a
  // line the text no longer earns goes, from the sheet and from the draft.
  // Nothing is taken while a Send is out, nor once the sheet has closed.
  type(text: string): void {
    const state = this.state.get();
    if (state.sending || state.closed !== null) return;
    const taken = withoutLoneSurrogates(text);
    if (taken === state.text) return;
    this.#stopWaitingForADraft();
    const line = state.line !== null && !state.asksCommand && replyRefusal(taken) === state.line ? state.line : null;
    const shown = this.#shown();
    if (shown !== null) {
      this.#flow.keepTyping(taken, shown.item, this.#form);
      if (line === null) this.#flow.clearSheetLine(shown.item.id);
    }
    this.state.set({ ...state, text: taken, line, asksCommand: false });
  }

  // Send: the text goes against the version on screen now, a Reply as a held
  // Reply and a No, then chat's as a held Chat.
  send(): Promise<void> {
    return this.#send(false);
  }

  // John's answer to `Send as a command?`: Yes sends the text again under
  // the same message id, as a command; No leaves the text in the sheet, and
  // the question goes.
  async answerCommand(yes: boolean): Promise<void> {
    const state = this.state.get();
    if (!state.asksCommand || state.sending || state.closed !== null) return;
    if (yes) return this.#send(true);
    this.state.set({ ...state, asksCommand: false, line: null });
  }

  // The sheet has gone from the screen: it awaits no draft any more.
  end(): void {
    this.#stopWaitingForADraft();
  }

  // The version on screen now, while it is of the item the sheet opened on; else null.
  #shown(): Shown<Item> | null {
    const shown = this.#version();
    return shown !== null && shown.item.id === this.#itemId ? shown : null;
  }

  #stopWaitingForADraft(): void {
    this.#stopWaiting?.();
    this.#stopWaiting = null;
  }

  // The flow keeps `draft` for the item now, while the sheet awaits one: a
  // draft of the sheet's form comes into the field with its line.
  #found(draft: SheetDraft | null): void {
    const state = this.state.get();
    if (draft === null || draft.form !== this.#form) return;
    this.#stopWaitingForADraft();
    if (state.text === "" && !state.sending && state.closed === null) this.state.set({ ...state, text: draft.text, line: draft.line });
  }

  // Sends the text, `asCommand` once John has said Yes to hera's question.
  // The sheet says it is sending before anything waits.
  async #send(asCommand: boolean): Promise<void> {
    const state = this.state.get(), shown = this.#shown();
    if (state.sending || state.closed !== null || shown === null || state.text === "") return;
    this.#stopWaitingForADraft();
    const sending: TextSheetState = { ...state, sending: true, asksCommand: false, line: null };
    this.state.set(sending);
    let result: FlowResult, asks = false;
    if (this.#form === "reply") {
      result = await this.#flow.reply(shown, state.text);
    } else {
      const held = await this.#flow.heldChat(shown, state.text, asCommand);
      result = held.result;
      asks = held.asksCommand;
      this.#chatId = held.chatId;
      // The question is asked by the sheet itself: the draft's line would repeat it under the field, and stay after it.
      if (asks) this.#flow.clearSheetLine(shown.item.id);
    }
    switch (result.type) {
      case "held":
        return this.state.set({ ...sending, sending: false, closed: "sent" });
      case "uncertain":
        return this.state.set({ ...sending, sending: false, closed: "uncertain" });
      case "refused":
        return this.state.set({ ...sending, sending: false, line: result.line, asksCommand: asks });
      case "queued":
        // Neither a Reply nor a held Chat ever waits in the outbox.
        return this.state.set({ ...sending, sending: false });
    }
  }
}

// What a steward's letter sheet shows.
// - letter: the letter chosen; null until John chooses one.
// - text: the condition, John's as he typed it; empty for none.
// - line: why the answer was not sent, under the field. Null for none.
// - sending: the answer is out.
// - closed: the sheet has ended: the flow took the answer, held, queued or uncertain, and the strip says which.
export interface ConditionState { letter: string | null; text: string; line: string | null; sending: boolean; closed: boolean }

// A steward's Reply (S6.4, C3.3): one of the question's letters, and a condition that may only narrow it.
// What is kept of a letter sheet while it is away: the letter chosen, null
// for none, and with it the version it was chosen on, by which a later sheet
// tells whether the version on its screen is the same question as hera
// served it (digest.ts's sameServedDigest, which alone reads the served
// digest); the condition as typed; the line under the field, which is about
// those words; and whether its item is a Positron item, whose words go at the
// purge.
export interface KeptLetter { letter: string | null; chosenOn: Item | null; text: string; line: string | null; positron: boolean }

// The words of the letter sheets, by item id, in memory alone: the session's,
// for its life.
export class KeptLetters {
  readonly #kept = new Map<string, KeptLetter>();
  // Counts the purges of Positron text.
  #purges = 0;

  // What is kept of the sheet of the item `itemId`; null for nothing.
  of(itemId: string): KeptLetter | null {
    return this.#kept.get(itemId) ?? null;
  }

  // Keeps the letter, with the version it was chosen on, the condition and
  // the line of the sheet of `item`; with no letter and no text there is
  // nothing to keep.
  keep(item: Pick<Item, "id" | "positron">, letter: { key: string; chosenOn: Item } | null, text: string, line: string | null): void {
    if (letter === null && text === "") this.#kept.delete(item.id);
    else this.#kept.set(item.id, { letter: letter?.key ?? null, chosenOn: letter?.chosenOn ?? null, text, line, positron: item.positron });
  }

  // The sheet of the item `itemId` sent its answer: nothing of it is kept.
  forget(itemId: string): void {
    this.#kept.delete(itemId);
  }

  // What a reload of the page would lose here (the design, 9.3), these words
  // being in memory alone: whether anything is kept, a letter John chose or
  // a condition he typed, and whether anything of a Positron item is.
  held(): { any: boolean; positron: boolean } {
    const kept = [...this.#kept.values()];
    return { any: kept.length > 0, positron: kept.some((one) => one.positron) };
  }

  // The purge of Positron text (C1.6): what a Positron item's sheet held
  // goes, and the store's epoch moves on, so that a sheet of a Positron item
  // whose Send was out meanwhile writes nothing back (`purges`).
  forgetPositron(): void {
    this.#purges += 1;
    for (const [itemId, kept] of [...this.#kept]) if (kept.positron) this.#kept.delete(itemId);
  }

  // The store's epoch: how many purges of Positron text it has been told of.
  get purges(): number {
    return this.#purges;
  }
}

// What a letter sheet asks of whoever makes its answer: the flow's own
// `answer`, or the item screen's model's, which may send nothing (null).
export interface LetterAnswer { answer: (shown: Shown<Item>, key: string, condition: string | null, path: "screen") => Promise<FlowResult | null> }

export class ConditionSheet {
  readonly state: Cell<ConditionState>;

  readonly #flow: LetterAnswer;
  readonly #version: () => Shown<Item> | null;
  // The item the sheet opened on; null when the screen showed no version then.
  readonly #itemId: string | null;
  // Whether that item is a Positron item, whose words go at the purge.
  readonly #positron: boolean;
  // Where the sheet's words are kept while it is away; null for a sheet that keeps them in itself alone.
  readonly #kept: KeptLetters | null;
  // The version the letter was chosen on; null while none is chosen.
  #chosenOn: Item | null = null;
  // A purge of Positron text came while a Send of this sheet, a Positron
  // item's, was out: the store was emptied of its words, and the sheet keeps
  // none there again.
  #purged = false;

  // A sheet on the version `version` gives now. `version` is asked again at
  // each choice and at each Send. With `kept`, it opens on what is kept of
  // its item: the condition and its line, and the letter while the version
  // is served under the digest of the one it was chosen on and still offers
  // it, enabled; and each change of them is kept there.
  constructor(flow: LetterAnswer, version: () => Shown<Item> | null, kept: KeptLetters | null = null) {
    this.#flow = flow;
    this.#version = version;
    this.#kept = kept;
    const item = version()?.item ?? null;
    this.#itemId = item?.id ?? null;
    this.#positron = item?.positron === true;
    const was = item === null ? null : kept?.of(item.id) ?? null;
    const same = item !== null && was !== null && was.letter !== null && was.chosenOn !== null && sameServedDigest(was.chosenOn, item) && offers(item, was.letter);
    const letter = same ? was.letter : null;
    if (same) this.#chosenOn = was.chosenOn;
    this.state = new Cell<ConditionState>({ letter, text: was?.text ?? "", line: was?.line ?? null, sending: false, closed: false });
  }

  // John chose `letter`, one the version on screen offers, enabled; any other is not taken.
  choose(letter: string): void {
    const state = this.state.get(), shown = this.#shown();
    if (state.sending || state.closed || shown === null || !offers(shown.item, letter)) return;
    this.#chosenOn = shown.item;
    this.#set({ ...state, letter });
  }

  // The field's text is now `text`. A line the text no longer earns goes.
  type(text: string): void {
    const state = this.state.get();
    if (state.sending || state.closed) return;
    const taken = withoutLoneSurrogates(text);
    if (taken === state.text) return;
    this.#set({ ...state, text: taken, line: state.line !== null && conditionRefusal(taken) === state.line ? state.line : null });
  }

  // Send: the version on screen now is answered with the letter and the
  // condition, null when the field is empty, as an option's button answers
  // it. It waits for a letter. A letter the version on screen no longer
  // offers, and one chosen on a version served under another digest than the
  // one on screen now, as when the sheet stayed open while the question
  // changed under it, is dropped: nothing is sent, the sheet shows no letter
  // chosen, with the condition as it is, and waits for a choice made on the
  // words now shown. A condition hera would refuse is refused here, with the
  // line that says why, and nothing is sent. Where the answer is not made at
  // all, the sheet stays open as it was.
  async send(): Promise<void> {
    const state = this.state.get(), shown = this.#shown();
    if (state.letter === null || state.sending || state.closed || shown === null) return;
    const chosenOn = this.#chosenOn;
    if (!offers(shown.item, state.letter) || chosenOn === null || !sameServedDigest(chosenOn, shown.item)) return this.#set({ ...state, letter: null });
    const condition = state.text === "" ? null : state.text;
    const unfit = condition === null ? null : conditionRefusal(condition);
    if (unfit !== null) return this.#set({ ...state, line: unfit });
    const sending: ConditionState = { ...state, sending: true, line: null };
    this.#set(sending);
    const purges = this.#kept?.purges ?? 0;
    const result = await this.#flow.answer(shown, state.letter, condition, "screen");
    if (this.#positron && this.#kept !== null && this.#kept.purges !== purges) this.#purged = true;
    if (result === null) return this.#set({ ...sending, sending: false });
    if (result.type === "refused") return this.#set({ ...sending, sending: false, line: result.line });
    this.#set({ ...sending, sending: false, closed: true });
  }

  // The sheet shows `next`, and its words are kept as they now stand: none
  // of a sheet that has sent its answer, and none of a Positron item's sheet
  // whose Send was out across a purge (C1.6).
  #set(next: ConditionState): void {
    this.state.set(next);
    if (this.#kept === null || this.#itemId === null) return;
    if (next.closed) return this.#kept.forget(this.#itemId);
    if (this.#purged) return;
    const letter = next.letter === null || this.#chosenOn === null ? null : { key: next.letter, chosenOn: this.#chosenOn };
    this.#kept.keep({ id: this.#itemId, positron: this.#positron }, letter, next.text, next.line);
  }

  // The version on screen now, while it is of the item the sheet opened on; else null.
  #shown(): Shown<Item> | null {
    const shown = this.#version();
    return shown !== null && shown.item.id === this.#itemId ? shown : null;
  }
}

// Whether `item` offers the option of the key `letter`, enabled.
function offers(item: Item, letter: string): boolean {
  return (item.options ?? []).some((option) => option.key === letter && option.enabled);
}
