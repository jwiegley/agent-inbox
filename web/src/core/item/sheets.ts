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
// kept by item id in a store of the session's (KeptLetters), in memory,
// a new sheet opens on what is kept of its item, and what was sent is kept no
// more. A personal item's condition is written to the store of drafts as
// well, as it is typed (the parity pass's Task 30), so that a reload of the
// page loses none of it: a sheet that opens with nothing kept of its item in
// memory looks there, and what it finds comes into the field once it is
// there, unless something was kept or dropped for the item meanwhile. The
// letter is never stored, and of a Positron item nothing is (C1.6). A letter
// is kept with the version it was chosen on, and comes back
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
import { messageHint, oneLineHint, oneLineHintTyped } from "../lines";
import { Cell } from "../observe";
import type { DraftStore } from "../store/drafts";
import type { Item } from "../wire/item";
import type { AnswerFlow, FlowResult } from "./answerFlow";
import type { Shown } from "./copies";
import { conditionRefusal, isTypedAnswer, replyRefusal, replyRefusalOn, typedRefusal } from "./replyText";
import type { SheetDraft, SheetForm } from "./sheetDraft";
import { isSuggestedPoll } from "./suggested";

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
  // Whether the text is a typed answer's whatever the version's Reply says: the words of a question of a form that the screen asks itself (`formWords`).
  readonly #alwaysTyped: boolean;

  // A sheet of `form` on the version `version` gives now, opened on the
  // draft the flow keeps for its item. `version` is asked again at each Send.
  // With `typed`, its text is judged and hinted as a typed answer's, 500
  // characters on one line, whatever the Reply of that version is.
  constructor(flow: TextFlow, form: SheetForm, version: () => Shown<Item> | null, typed: boolean = false) {
    this.#flow = flow;
    this.#form = form;
    this.#version = version;
    this.#alwaysTyped = typed;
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
    const line = state.line !== null && !state.asksCommand && this.#refusal(taken) === state.line ? state.line : null;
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

  // The item whose Reply the text is, by the version on screen now, which says the text's rule; null for a No, then chat's text and with no version.
  #replied(): Item | null {
    return this.#form === "reply" ? this.#version()?.item ?? null : null;
  }

  // The line under the field, which says the text's limit (C11.7): a typed answer's 500 on one line, a Reply's 2,000 on one line, and a chat's
  // message's 4,000 on as many lines as he likes for his own words on a poll of suggested replies.
  get hint(): string {
    const item = this.#replied();
    if (this.#alwaysTyped) return oneLineHintTyped;
    if (item === null) return oneLineHint;
    return isSuggestedPoll(item) ? messageHint : isTypedAnswer(item) ? oneLineHintTyped : oneLineHint;
  }

  // Why the device would refuse `text` at Send, as the flow judges it, or null.
  #refusal(text: string): string | null {
    const item = this.#replied();
    if (this.#alwaysTyped) return typedRefusal(text);
    return item === null ? replyRefusal(text) : replyRefusalOn(item, text);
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

// The value of the field, and of the Reply's sheet, of a typed answer to a
// question of a form that the item's screen asks itself (item/wholeForm.ts;
// J221): a text sheet whose Send hands the words to `answer`, which keeps
// them as that question's answer in the session's memory and sends nothing,
// and gives the line that says why where it kept none. It opens on `kept`,
// the words he had answered that question with where he has come back to
// it, empty for none. It keeps no draft (the forms' design, A7): nothing he
// types here reaches the flow's drafts or the store, whatever the item, and
// what is typed and not sent goes with the sheet. A Send that kept the
// words closes the sheet as one that was sent.
export function formWords(version: () => Shown<Item> | null, kept: string, answer: (text: string) => string | null): TextSheet {
  const none = new Cell<ReadonlyMap<string, SheetDraft>>(new Map());
  const flow: TextFlow = {
    sheetDrafts: none,
    sheetDraft: () => (kept === "" ? null : { form: "reply", text: kept, messageId: "", digest: "", line: null, positron: false }),
    keepTyping: () => undefined,
    clearSheetLine: () => undefined,
    reply: (_shown, text) => {
      const line = answer(text);
      // Kept, with nothing held on hera: the sheet reads it as a Send that hera took, and closes.
      return Promise.resolve<FlowResult>(line === null ? { type: "held", holdId: "" } : { type: "refused", line });
    },
    heldChat: () => Promise.resolve({ result: { type: "refused", line: "" }, chatId: null, asksCommand: false }),
  };
  return new TextSheet(flow, "reply", version, true);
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

// What the kept letters of a session stand on: the store of drafts, which
// keeps a personal item's condition, and whether the session holds an item
// as a Positron item now, by the newest snapshot it has of it, which may be
// newer than the version a sheet opened on.
export interface LettersDeps { drafts: Pick<DraftStore, "condition" | "setCondition">; heldAsPositron: (itemId: string) => boolean }

// The words of the letter sheets, by item id: the session's, for its life.
// They are in memory; and with `deps`, as the session makes them, a personal
// item's condition is in the store of drafts too, under `condition:<item
// id>`, written at each change of it, read back by the sheet that opens
// with nothing kept of its item (`stored`), and deleted once the sheet has
// sent its answer, or its item has left the stream with the sheet never
// sent (`left`). The letter is in memory alone, whatever the item. Of a
// Positron item nothing is written, and what the store held under its id
// goes at the next change of its words: an item is one where the sheet says
// so, where it was kept as one before, and where the session holds it as
// one. Without `deps` everything is in memory alone.
export class KeptLetters {
  readonly #kept = new Map<string, KeptLetter>();
  readonly #deps: LettersDeps | null;
  // The looks into the store that are out, by item id: one for an item, the latest asked.
  readonly #looks = new Map<string, object>();
  // Counts the purges of Positron text.
  #purges = 0;

  constructor(deps: LettersDeps | null = null) {
    this.#deps = deps;
  }

  // What is kept of the sheet of the item `itemId`; null for nothing. Its
  // `positron` is as it was when the words were last kept.
  of(itemId: string): KeptLetter | null {
    return this.#kept.get(itemId) ?? null;
  }

  // The condition the store keeps of the item `itemId`, which an earlier
  // visit left, for a sheet that opens with nothing kept of the item in
  // memory; null for none, and where there is nothing to look in or for:
  // memory holds words of the item, the session holds it as a Positron item,
  // then or once the store has answered, or the store cannot be read. It is
  // null as well where the item's condition was kept or dropped while the
  // store was read, since what the store held is older than that, and where
  // a later look for the same item was begun, so that of two sheets only
  // the later takes what is found.
  async stored(itemId: string): Promise<string | null> {
    const deps = this.#deps;
    if (deps === null || this.#kept.has(itemId) || deps.heldAsPositron(itemId)) return null;
    const look = {};
    this.#looks.set(itemId, look);
    let text: string | null = null;
    try {
      text = await deps.drafts.condition(itemId);
    } catch {
      // A store that cannot be read holds no condition the sheet can show.
    }
    if (this.#looks.get(itemId) !== look) return null;
    this.#looks.delete(itemId);
    return deps.heldAsPositron(itemId) ? null : text;
  }

  // Keeps the letter, with the version it was chosen on, the condition and
  // the line of the sheet of `item`; with no letter and no text there is
  // nothing to keep. Where the condition is another than the one kept
  // before, the store's record becomes it, or goes with an empty one; for a
  // Positron item the store keeps nothing, and lets go of what it held, as
  // it does at the first keeping after the item was found to be one.
  keep(item: Pick<Item, "id" | "positron">, letter: { key: string; chosenOn: Item } | null, text: string, line: string | null): void {
    const was = this.#kept.get(item.id);
    const positron = item.positron || was?.positron === true || this.#deps?.heldAsPositron(item.id) === true;
    if (letter === null && text === "") this.#kept.delete(item.id);
    else this.#kept.set(item.id, { letter: letter?.key ?? null, chosenOn: letter?.chosenOn ?? null, text, line, positron });
    const turned = positron && was !== undefined && !was.positron;
    if ((was?.text ?? "") !== text || turned) this.#store(item.id, text, positron);
  }

  // The sheet of the item `itemId` sent its answer: nothing of it is kept, in memory or in the store.
  forget(itemId: string): void {
    this.#kept.delete(itemId);
    this.#store(itemId, "", false);
  }

  // The item `itemId` has left the stream, and the cache with it
  // (store/cache.ts): answered by an option's button or in the pane, or
  // gone. The condition the store of drafts keeps of its letter sheet, whose
  // sheet was never sent, goes with it, so that the store holds no words for
  // an item the page can no longer open a sheet on, for as long as the
  // pairing lasts. What memory keeps of the sheet stays, for the session's
  // life: should the item come back, at an Undo of the answer that took it,
  // its sheet opens on those words again, and the store has them again at
  // the next change of them.
  left(itemId: string): void {
    this.#store(itemId, "", false);
  }

  // What a reload of the page would lose here (the design, 9.3):
  // - any: whether anything is kept, a letter John chose or a condition he
  //   typed, which a tab's own reload does not go over;
  // - positron: whether anything of a Positron item is, of which no store
  //   keeps a word;
  // - letter: whether a letter is, which no store keeps of any item.
  // A personal item's condition by itself is in the store of drafts, and a
  // reload loses nothing of it: it is `any`, and neither of the other two.
  // That is said too of an item that has left the stream, whose record the
  // store has let go (`left`): no sheet opens on such an item, and its words
  // matter again only should an Undo bring it back before a reload.
  held(): { any: boolean; positron: boolean; letter: boolean } {
    const kept = [...this.#kept];
    return { any: kept.length > 0, positron: kept.some(([itemId, one]) => this.#positron(itemId, one)), letter: kept.some(([, one]) => one.letter !== null) };
  }

  // The purge of Positron text (C1.6): what a Positron item's sheet held
  // goes, and the store's epoch moves on, so that a sheet of a Positron item
  // whose Send was out meanwhile writes nothing back (`purges`).
  forgetPositron(): void {
    this.#purges += 1;
    for (const [itemId, kept] of [...this.#kept]) if (this.#positron(itemId, kept)) this.#kept.delete(itemId);
  }

  // The store's epoch: how many purges of Positron text it has been told of.
  get purges(): number {
    return this.#purges;
  }

  // Whether what is kept of the item `itemId` is a Positron item's: it was kept as one, or the session holds the item as one now.
  #positron(itemId: string, kept: KeptLetter): boolean {
    return kept.positron || this.#deps?.heldAsPositron(itemId) === true;
  }

  // Writes `text` as the condition of the item `itemId` in the store of
  // drafts, the empty text for none; for a Positron item the store keeps
  // nothing, and lets go of what it held under the id. What a look into the
  // store would bring for the item is older than this from now on, so its
  // look ends. A write the store refuses, as every write is once the pairing
  // has ended, leaves the words in memory, where they are kept anyway.
  #store(itemId: string, text: string, positron: boolean): void {
    this.#looks.delete(itemId);
    void this.#deps?.drafts.setCondition(itemId, text, { positron }).catch(() => undefined);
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
  // it, enabled; and each change of them is kept there. Where nothing is
  // kept of a personal item, it asks `kept` for the condition the store of
  // drafts holds of it, which comes into the field once it is found.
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
    // A personal item of which memory keeps nothing: an earlier visit may have left its condition in the store.
    if (kept !== null && item !== null && !item.positron && was === null) void kept.stored(item.id).then((text) => this.#found(text));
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

  // The store keeps `text` as the condition an earlier visit left of the
  // sheet's item, and nothing was kept or dropped of that condition while
  // the store was read: it comes into the field, beside a letter chosen
  // meanwhile, and is kept from then on as any condition. Null, nothing was
  // found. A sheet whose Send is out, or that has ended, takes nothing.
  #found(text: string | null): void {
    const state = this.state.get();
    if (text === null || state.text !== "" || state.sending || state.closed) return;
    this.#set({ ...state, text });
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
