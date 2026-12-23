// The open questions of a chat's session, or of its steward, each on the
// item screen's pinned panel over the chat's composer (the system design's
// S7.1, S7.2, S6.8, S7.8; the design's 7.6). Of the native OpenQuestionsView
// this carries what is no drawing: which questions are pinned, the whole
// copies and the version of each on screen, and what answers one. A screen
// draws `view` and calls the methods; it decides nothing.
//
// Which questions. Those the chat pins among the stream's items
// (`pinnedItems`), by its asker as the chat stands at each `refresh`, kept
// while the screen is open as `pinned` rules: one that resolves while John
// reads keeps its place under the line it resolved on, at most one of them.
// The stream's items are hera's, whatever the stream's list shows of them:
// a filter on the list unpins nothing, and a question whose answer is on
// its way, which the list leaves out meanwhile, stays pinned, its bar
// saying where the answer is.
//
// A caller that is no chat lists its own (`refreshFrom`): a session's and a
// steward's detail draw their open items as these same questions, in the
// page's flow (S10.5, S10.6; side/panels.ts). Which items are listed is all
// that differs. Everything after it is the one path below: the copies, the
// version on screen, what a write carries, and the stillness.
//
// What is shown. Each question is the newer of the session's snapshot and
// the whole copy read of it (`ItemCopies.shown`); the version of it the
// screen has shown is noted (`ItemCopies.show`), and while hera serves the
// item with another digest that version's text stays on screen under the
// bar that says it changed, until John takes the new one (S6.8). A copy read
// before the session last marked the item as superseded is let go
// (`#heedMarks`), so that the marked snapshot shows, which takes no answer.
// Each question is read whole while hera is heard, once for what it is asked
// under (`#draw`); a Positron question only while the page may hold Positron
// text, and its text goes at a purge (`forgetPositronText`; C1.6). A list
// whose panels
// draw nothing a snapshot lacks (`snapshotServes`: a detail's, which draws no
// context) asks for a personal question whole only where the snapshot
// cannot be drawn and answered as it stands: one marked as superseded, one
// whose copy hera's refusal marked stale, and one of Pi's question bridge
// (`readsBridgeFirst`; CC-236). hera gives a device 30 reads
// of an item a minute for everything, and a snapshot is the item whole but
// for its context, which no answer's digest covers (core/digest.ts), and
// for the bridge's block of such a question, which it does. Such a
// list's Positron question, whose text no snapshot holds, is given the copy
// the session holds of it in memory, where it holds one that serves, and is
// read whole only where it does not (`#takeHeldText`).
//
// What a write carries. An answer is given the version on screen and
// nothing else, so what hera is sent is the digest of the words John read
// (7.6 item 4), whose binding is the question's own, never the chat's: the
// chat's own item is no version shown here, and nothing here sends its
// digest. A tap on an option's labelled button answers at once, a risky or
// protected question's too, since the tap is the deliberate act (S6.7). A
// Reply's and a No, then chat's sheets take the same version (`version`),
// and Chat about this is a held Chat on it (`chatAbout`). A question whose
// version is withheld has none: there is nothing of it John read.
//
// What a pinned panel offers. The bar is the item's own screen's but for
// what a chat does not carry (`pinnedBar`): Chat stays only where it is
// held, Chat about this or No, then chat, since any other would open the
// chat John is in; and the phase that builds the chat leaves a steward's
// letter sheet, its More and the sheet of every option to the item's own
// screen, so the bar draws no control for them. A question that resolved
// offers Next, the chat's own way on, while its panel is whole
// (`offersNext`). What a press on Reply or on Chat opens is asked here at
// the press (`opens`).
//
// The stillness. The questions stand in the chat's bottom and share its one
// clock (still.ts). The list says that the bottom moved when a question
// comes or goes; when the version of one on screen is another, or its text
// comes or goes; when its bar becomes another; when what its bar draws
// beyond the version's digest changes (`barFace`): the offline line, which
// follows the connection alone, an option's or an escape's being enabled,
// and the reason under one; when a panel collapses or opens; and when a
// press opens the sheet of every option, which comes under the finger
// (`moreOptions`). Each question says that its controls wait (`waits`), a
// tap, on the bar or in the sheet of every option, a letter sheet's Send,
// Chat about this and the press that opens a sheet are refused here
// meanwhile, whatever a screen drew, and the list sets its view again once
// the wait has had its time.
//
// A notice among the questions, which a detail lists and no chat pins, is
// marked read on the version on screen (`markRead`), where a tap answers.
import type { InboxSession } from "../app/session";
import { sameServedDigest } from "../digest";
import type { AnswerBar, EscapeButton, OptionButton, TypeSize } from "../item/answerBar";
import type { FlowResult, HeldChat } from "../item/answerFlow";
import { ItemCopies } from "../item/copies";
import type { Shown } from "../item/copies";
import { chatAction, replyAction } from "../item/escapeAction";
import { collapsedPanel, shownScreen } from "../item/itemScreen";
import { readsBridgeFirst } from "../item/wholeForm";
import type { CollapsedPanel, ShownScreen } from "../item/itemScreen";
import { Cell } from "../observe";
import type { Item } from "../wire/item";
import { SETTLE_MS } from "../settle";
import { pinned, pinnedItems } from "./pinned";
import type { BottomStill } from "./still";

// One question as the chat's screen draws it.
export interface PinnedQuestion {
  id: string;
  // Whether it is a Positron question, its text fetched or not.
  positron: boolean;
  // Its screen, as the item's own screen lays it out: the version John read while the item has changed from it, under the bar of the item as it stands.
  screen: ShownScreen;
  // The version on screen, which an answer, a Reply and a held Chat carry; null while it is withheld.
  shown: Shown<Item> | null;
  // What its panel keeps while John writes and it is collapsed; null while it is whole.
  collapsed: CollapsedPanel | null;
  // Whether its controls that start a write wait: the chat's bottom moved less than the settle time ago.
  waits: boolean;
}

// What the list reads of the session: the stream's items and the device's
// marks of them, the flow, the newest snapshot of an item and how often it
// was marked as superseded, the read of an item whole, the copy with its
// text that the session holds of a Positron item, whether the page may hold
// Positron text, hera's word that an item changed, and the passing line.
export type QuestionsSession = Pick<InboxSession, "stream" | "flow" | "local" | "stored" | "whole" | "heldText" | "onItemChanged" | "marksOf" | "holdsText" | "line"
  | "arriving" | "hostDown" | "refusedRead">;

// What the list is given beside its session: the page's clock; the zone its
// times are shown in; the size of type the screen lays out for, read at each
// drawing; whether hera is heard; the clock of the chat's bottom, which the
// chat's model owns; the browser's timers, by which the list sets its
// view again once its controls have waited their time; and `snapshotServes`,
// true for a list whose panels draw nothing a snapshot lacks, which then
// asks for a personal item whole only where its snapshot cannot be drawn and
// answered as it stands (`#read`). A chat's list does not say so: its
// pinned panels are the item's own screen's.
export interface QuestionsDeps {
  now: () => number;
  timeZone: string;
  size: () => TypeSize;
  live: () => boolean;
  still: BottomStill;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
  snapshotServes?: boolean;
  // True for a chat's list (J139; the lead's word of 2026-12-04): a move of its questions that came by no act of
  // his waits the rest time on the bottom's clock, and one that his own act made, his answer, his taking of a new
  // version, his focus in the composer, the settle time (still.ts). A list that does not say so waits the settle
  // time for every move, as a detail's does.
  rests?: boolean;
}

// The bar a chat's pinned panel draws for `question` (S7.1;
// OpenQuestionsView.swift's `pinned(_:of:)`, carried): its screen's own,
// but that
//
// - Chat stays only where it is held, Chat about this or No, then chat
//   (chatAction): a Chat that opens the session's chat would open the chat
//   John is in, and one that is disabled is not drawn either;
// - a steward's More is not offered there: it is the item's own screen's,
//   as Drop and Not a question are (John's J60), and a Pi question's
//   Submit custom response, Answer with a note and Skip this question
//   (CC-236), which nothing on a pinned panel answers. Reply stays, a steward's
//   letter sheet's too, and past four options the bar shows the four that
//   screen's bar shows and keeps the sheet of them all (`moreSheet`);
// - in large type the options stand stacked, not at the full width that
//   screen gives them behind its Context button: a chat shows no context.
//
// Every other bar is drawn as it is.
export function pinnedBar(question: { screen: Pick<ShownScreen, "item" | "bar"> }): AnswerBar {
  const bar = question.screen.bar;
  if (bar.type === "stewardNotReady") return { ...bar, more: null };
  if (bar.type !== "options") return bar;
  const chat = chatAction(question.screen.item);
  // A Pi question's Submit custom response, Answer with a note and Skip this question are its own screen's, as More is (CC-236).
  const { custom: _custom, note: _note, skips: _skips, ...answering } = bar;
  return {
    ...answering, more: null,
    chat: chat === "heldChat" || chat === "noThenChatSheet" ? bar.chat : null,
    style: bar.style === "fullWidth" ? "stacked" : bar.style,
  };
}

// Whether the pinned panel of `question` offers Next (DetailPanels' `next`,
// carried): only on the bar of a question that left the stream, where it is
// the chat's own way on, and only while the panel is whole. Collapsed, while
// John writes, the panel is its line alone: the Next under the composer is
// the same one.
export function offersNext(question: { screen: { bar: Pick<AnswerBar, "type"> }; collapsed: CollapsedPanel | null }): boolean {
  return question.screen.bar.type === "resolved" && question.collapsed === null;
}

// Whether a panel among `questions` offers options, while which John's own
// quick replies are not drawn (replies.ts), so that no tap of one is taken
// for an answer to a question on screen.
export function offersOptions(questions: readonly { screen: { bar: Pick<AnswerBar, "type"> } }[]): boolean {
  return questions.some((question) => question.screen.bar.type === "options");
}

// What a pinned panel draws of `bar`, the bar as the panel pins it
// (`pinnedBar`), beyond what the item's digest binds, as one text to
// compare; `offlineLine` is its screen's line while hera is not heard, null
// for none. A move of the bottom is judged by it: each part is a line or a
// control that comes, goes, or takes a press or not, under the same version
// of the question, and shifts every panel pinned above it.
//
// - The bar's type.
// - The offline line, by its words: it is drawn in flow over the options,
//   and follows the connection alone.
// - Of an options bar, and of a steward's that is not ready: each button's
//   key, whether it is enabled, and the reason under a disabled one.
// - Each escape the bar holds, Reply, Chat and More: whether it is enabled.
// - The reason of a bar that has one of its own.
//
// Not in it: an option's label and its detail, which the digest binds; an
// escape's title and the options' layout, which follow what the digest
// binds and the size of type; and the lines of a settled and of a resolved
// bar, which stand in the answers' place and carry an age, so that a drawing
// that only reads the ages again moves nothing.
export function barFace(bar: AnswerBar, offlineLine: string | null): string {
  const escape = (button: EscapeButton | null): unknown => (button === null ? null : button.enabled);
  const buttons = (of: readonly OptionButton[]): unknown => of.map((button) => [button.key, button.enabled, button.disabledReason]);
  switch (bar.type) {
    case "options":
      return JSON.stringify([bar.type, offlineLine, buttons(bar.buttons), escape(bar.reply), escape(bar.chat), escape(bar.more)]);
    case "stewardNotReady":
      return JSON.stringify([bar.type, offlineLine, bar.reason, buttons(bar.buttons), escape(bar.more)]);
    case "needsPane":
      return JSON.stringify([bar.type, offlineLine, bar.reason]);
    case "notice":
      // With the words of the answer that was not delivered where the notice is of one: they come after the notice, by a read of their own.
      return JSON.stringify([bar.type, offlineLine, escape(bar.chat), bar.undelivered ?? null]);
    case "loading":
      // With hera's line where she refused the read: it comes after the wait's, with a control under it.
      return JSON.stringify([bar.type, offlineLine, bar.refused ?? null]);
    default:
      return JSON.stringify([bar.type, offlineLine]);
  }
}

// A question as drawn, but for the wait.
type Drawn = Omit<PinnedQuestion, "waits">;

// What of a question a move of the bottom is judged by: the version on
// screen; what its pinned bar draws beyond that version's digest, the
// screen's offline line with it (`barFace`); and what its panel keeps
// collapsed.
interface Face { id: string; version: Item; bar: string; collapsed: string | null }

// Whether the two drawings show the same questions to answer, each in its
// place: the same ids, each with a version hera served under the same
// digest, its text there or withheld in both, the same bar with the same
// lines and the same controls enabled, and the same panel, whole or
// collapsed. A newer snapshot under the same digest that changes none of
// these, and a drawing that only reads the ages again, are the same faces.
function sameFaces(before: readonly Face[], now: readonly Face[]): boolean {
  return before.length === now.length && before.every((was, at) => {
    const is = now[at];
    return is !== undefined && was.id === is.id && was.bar === is.bar && was.collapsed === is.collapsed
      && was.version.withheld === is.version.withheld && sameServedDigest(was.version, is.version);
  });
}

// The view of a chat that pins nothing: one value, so that drawing it again sets nothing.
const NO_QUESTIONS: PinnedQuestion[] = [];

export class OpenQuestions {
  // What the screen draws: the pinned questions in their places. Set whole, once for each change.
  readonly view = new Cell<PinnedQuestion[]>(NO_QUESTIONS);

  readonly #session: QuestionsSession;
  readonly #deps: QuestionsDeps;
  readonly #copies = new ItemCopies();
  // Which items are listed, as `refresh` or `refreshFrom` last set it: handed
  // those listed last, it gives those to list now, each as the session holds
  // it. Null before the first of either: nothing is drawn. And whether John
  // was writing in the chat then, which no other caller's source says.
  #source: ((drawn: readonly Item[]) => Item[]) | null = null;
  #writing = false;
  // When he last acted on the list, by the page's clock: an answer, a new version taken, his writing begun or ended. Null before the first, and once forgotten.
  #hisAt: number | null = null;
  // The questions `pinned` gave last, each as the session held it then: what the next drawing reads as drawn.
  #listed: Item[] = [];
  // The questions as last drawn, but for the wait, and what a move of the bottom is judged by.
  #drawn: Drawn[] = [];
  #faces: Face[] = [];
  // The drawing and the wait the view was last set from.
  #lastSet: { drawn: Drawn[]; waits: boolean } | null = null;
  // What each question was last asked whole under (`#read`), by id: it is not asked again under the same.
  readonly #asked = new Map<string, string>();
  // The session's count of the marks of each question, as the list last read it, by id (`#heedMarks`).
  readonly #heeded = new Map<string, number>();
  // The questions whose whole read is on its way.
  readonly #reading = new Set<string>();
  // How often hera was heard anew, and the page allowed Positron text anew, as the drawings saw it; and how often the Positron text was forgotten.
  #heardAnew = 0;
  #wasLive = false;
  #wasHolding = false;
  #forgotten = 0;
  // The timer that sets the view again once the wait has had its time; null while none runs.
  #settling: { id: unknown } | null = null;
  #closed = false;
  // What ends the list's hearing of the session's changed items, and its watch of the bottom's clock.
  readonly #unsubscribe: () => void;
  readonly #unwatch: () => void;

  constructor(session: QuestionsSession, deps: QuestionsDeps) {
    this.#session = session;
    this.#deps = deps;
    // hera's word that a question changed, or the session's that its latest word could not be read: the copy held is not what hera holds, whatever its `rev`.
    this.#unsubscribe = session.onItemChanged((itemId) => {
      if (!this.#listed.some((item) => item.id === itemId)) return;
      this.#copies.markStale(itemId);
      this.#asked.delete(itemId);
      this.#draw();
    });
    // The bottom moved, by this list's own word or by whatever else shares it: the questions wait from now.
    this.#unwatch = deps.still.watch(() => this.#show());
  }

  // Brings the view into step with the session, for `chat` as it stands
  // now, `writing` while John writes in its composer: after each change of
  // the stream and of the flow's marks, and when John begins or ends
  // writing.
  refresh(chat: Item, writing: boolean): void {
    if (this.#closed) return;
    this.#source = (drawn) => this.#pinnedBy(chat, drawn);
    // That he begins or ends writing is his own act: the panels it collapses and opens out move by his hand.
    if (writing !== this.#writing) this.#acted();
    this.#writing = writing;
    this.#draw();
  }

  // He acted on the list now: a move of its questions within the settle time of this is his own.
  #acted(): void {
    this.#hisAt = this.#deps.now();
  }

  // Whether a move of the questions now is his own: he acted on the list less than SETTLE_MS ago. A clock that reads
  // before the act was set back, and the act is forgotten.
  #his(): boolean {
    if (this.#hisAt === null) return false;
    const passed = this.#deps.now() - this.#hisAt;
    if (passed >= 0 && passed < SETTLE_MS) return true;
    this.#hisAt = null;
    return false;
  }

  // Brings the view into step with the session for a caller that is no
  // chat, a detail's open items: `source` is handed the items listed last and
  // gives those to list now, in its order, each as the session holds it. It
  // is asked again at every drawing from now on, until another source is
  // set. No panel is collapsed: no composer stands under these.
  refreshFrom(source: (drawn: readonly Item[]) => Item[]): void {
    if (this.#closed) return;
    this.#source = source;
    this.#writing = false;
    this.#draw();
  }

  // A tap or a click on the labelled button of the option `key` of the
  // question `id` (S6.7), on its bar or in the sheet of every option: it
  // answers the version on screen, by the path `screen`, under the hold.
  // Null, with nothing sent, for a question the view does not list, when its
  // bar on screen offers no such option, enabled, among the four it shows or
  // in its sheet, while its version is withheld, and while the bottom's
  // controls wait.
  tapOption(id: string, key: string): Promise<FlowResult | null> {
    const question = this.#question(id), bar = question?.screen.bar;
    if (question === null || bar === undefined || bar.type !== "options" || !(bar.moreSheet ?? bar.buttons).some((button) => button.key === key && button.enabled))
      return Promise.resolve(null);
    if (question.shown === null || this.#deps.still.waits()) return Promise.resolve(null);
    this.#acted();
    return this.#session.flow.answer(question.shown, key, null, "screen");
  }

  // Next on the notice `id`, where a detail lists one (S8.3): it is marked
  // read on the version on screen, a held write of the flow's, with its line
  // and its Undo on the strip. Null, with nothing sent, exactly where a tap
  // answers nothing: for an item the view does not list, while its version
  // is withheld, and while the controls wait.
  markRead(id: string): Promise<FlowResult | null> {
    const question = this.#question(id);
    if (question === null || question.shown === null || this.#deps.still.waits()) return Promise.resolve(null);
    this.#acted();
    return this.#session.flow.write({ type: "read" }, question.shown);
  }

  // Chat about this on the question `id` (S6.9; chatAction's `heldChat`): a
  // held Chat on the version on screen, with nothing typed. In the chat of
  // the question's own session the chat hera names is the one John is in,
  // and nothing opens. Where the result is refused or uncertain, its line
  // shows on the session's passing line, since the flow leaves the line of a
  // write that carries no sheet's text to the screen that asked; unless the
  // flow's strip reads that line already, so that it shows once. Null, with
  // nothing sent, for a question the view does not list, while its version
  // is withheld, for a version whose Chat is not Chat about this, and while
  // the bottom's controls wait.
  async chatAbout(id: string): Promise<HeldChat | null> {
    const shown = this.#question(id)?.shown ?? null;
    if (shown === null || chatAction(shown.item) !== "heldChat" || this.#deps.still.waits()) return null;
    this.#acted();
    const held = await this.#session.flow.heldChat(shown, null, false);
    const result = held.result;
    if ((result.type === "refused" || result.type === "uncertain") && this.#session.flow.strip.get()?.text !== result.line) this.#session.line.set(result.line);
    return held;
  }

  // The Send of a steward's letter sheet on the question `id` (S6.4, C3.3):
  // the version `shown`, which the sheet read off this list at the tap
  // (`version`), is answered with the letter `key` and `condition`, null for
  // none, by the path `screen`, under the hold, as an option's button
  // answers. hera's refusal, and the device's own, are the sheet's to show.
  // Null, with nothing sent, and the sheet stays as it was: for a question
  // the view does not list, unless `shown` is the very version on screen,
  // and while the bottom's controls wait.
  answerLetter(id: string, shown: Shown<Item>, key: string, condition: string | null): Promise<FlowResult | null> {
    const question = this.#question(id);
    if (question === null || question.shown !== shown || shown.item.id !== id || this.#deps.still.waits()) return Promise.resolve(null);
    this.#acted();
    return this.#session.flow.answer(shown, key, condition, "screen");
  }

  // What a press on Reply (`reply`) or on Chat (`chat`) of the question `id`
  // opens over the chat (S6.4, S6.9; escapeAction.ts), on the version on
  // screen: of a Reply, `replySheet`, the one-line text sheet, or
  // `letterSheet`, a steward's letters and condition; of a Chat,
  // `noThenChatSheet`, the text sheet of a No, then chat, or `chatAbout`,
  // which opens nothing and is `chatAbout`'s to hold. Null, and nothing
  // opens, for a question the view does not list, while its version is
  // withheld, while the bottom's controls wait, and where the control is one
  // a pinned panel does not carry (pinnedBar): a Chat that is not held.
  opens(id: string, control: "reply" | "chat"): "replySheet" | "letterSheet" | "noThenChatSheet" | "chatAbout" | null {
    const shown = this.#question(id)?.shown ?? null;
    if (shown === null || this.#deps.still.waits()) return null;
    if (control === "reply") {
      switch (replyAction(shown.item)) {
        case "textSheet": return "replySheet";
        case "letterSheet": return "letterSheet";
        default: return null;
      }
    }
    switch (chatAction(shown.item)) {
      case "heldChat": return "chatAbout";
      case "noThenChatSheet": return "noThenChatSheet";
      default: return null;
    }
  }

  // What a press on More options of the question `id` opens (S6.4): the
  // sheet of every option, which lists the buttons given here, the bar's as
  // it stands at the press. Null, and nothing opens, for a question the view
  // does not list, where its bar offers no such sheet, having four options
  // or fewer or none to tap, while its version is withheld, and while the
  // bottom's controls wait. A tap in the sheet is `tapOption`'s to answer.
  //
  // The sheet comes under the finger that pressed: under 700 it stands at
  // the window's foot, over the button. So a press that opens it is a move
  // of the bottom, which the clock is told: every option waits for the
  // settle time from the sheet's opening, in the sheet and on the bar, and
  // the second tap of a double tap on More options answers nothing. A press
  // that opens nothing moves nothing.
  moreOptions(id: string): OptionButton[] | null {
    const question = this.#question(id), bar = question?.screen.bar;
    if (question === null || bar === undefined || bar.type !== "options" || question.shown === null || this.#deps.still.waits()) return null;
    if (bar.moreSheet !== null) this.#deps.still.moved();
    return bar.moreSheet;
  }

  // John took the version the question `id` changed to, under its bar's changed line (S6.8): it is the version on screen from now on.
  takeNewVersion(id: string): void {
    const listed = this.#listed.find((item) => item.id === id);
    if (this.#closed || listed === undefined) return;
    this.#acted();
    this.#copies.takeNewVersion(this.#itemOf(listed));
    this.#draw();
  }

  // The version of the question `id` on screen, which a Reply's sheet, a
  // No, then chat's and a steward's letter sheet take; null for a question
  // the view does not list, and while its version is withheld.
  version(id: string): Shown<Item> | null {
    return this.#question(id)?.shown ?? null;
  }

  // The page may hold no Positron text any more (C1.6): the whole copies
  // go, and each Positron version kept becomes its withheld form, in the
  // view too, so that nothing of it stays to be read or answered. Each
  // question is asked for whole again once the page may hold its text.
  forgetPositronText(): void {
    if (this.#closed) return;
    this.#copies.leftFront();
    this.#forgotten += 1;
    this.#draw();
  }

  // The chat's screen has gone: nothing draws, answers or reads afterwards.
  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#unsubscribe();
    this.#unwatch();
    if (this.#settling !== null) this.#deps.clearTimeout(this.#settling.id);
    this.#settling = null;
  }

  // The question `id` as the view shows it; null for one it does not list, and once the list is closed.
  #question(id: string): PinnedQuestion | null {
    return this.#closed ? null : this.view.get().find((question) => question.id === id) ?? null;
  }

  // The stream's items as hera gives them, whatever the stream's list shows
  // of them: its items under no filter; those the Inbox lists for no row by
  // John's rule (J123, J125), a steward's question and one that needs its
  // terminal, which a chat's own screen pins all the same; and those the
  // list leaves out while a write of this device's is on its way to them,
  // each as the session holds it, while that is in the stream still.
  #inStream(): Item[] {
    const listed = [...this.#session.stream.unfiltered, ...this.#session.stream.unlisted];
    const ids = new Set(listed.map((item) => item.id));
    const sending = [...this.#session.local.get().sending].flatMap((id) => {
      const stored = ids.has(id) ? null : this.#session.stored(id);
      return stored !== null && stored.stream !== null ? [stored] : [];
    });
    return [...listed, ...sending];
  }

  // The questions `chat` pins now, `drawn` being those listed last: the
  // chat's own source. Those its asker pins among the stream's items, and of
  // those listed last that have left it, the one `pinned` keeps in its place,
  // each as the session holds it now.
  #pinnedBy(chat: Item, drawn: readonly Item[]): Item[] {
    const open = pinnedItems(chat, this.#inStream());
    const openIds = new Set(open.map((item) => item.id));
    const left = drawn.flatMap((was) => {
      const stored = openIds.has(was.id) ? null : this.#session.stored(was.id);
      return stored === null ? [] : [stored];
    });
    return pinned(open, drawn, left);
  }

  // Draws the questions the source last set lists, as the session holds
  // them now: which are listed; the copies of those alone are kept; each is
  // read whole where it needs it, as the item's own screen reads its items
  // (item/screenModel.ts; no time without input keeps either from it, J208);
  // and each is shown on its version. A drawing that shows something else to
  // answer is a move of the bottom, which the clock is told, and the list's watch of the
  // clock then sets the view, as it does when whatever else shares the
  // bottom moved it.
  #draw(): void {
    const source = this.#source;
    if (this.#closed || source === null) return;
    const live = this.#deps.live(), holding = this.#session.holdsText;
    if ((live && !this.#wasLive) || (holding && !this.#wasHolding)) this.#heardAnew += 1;
    this.#wasLive = live;
    this.#wasHolding = holding;

    const listed = source(this.#listed);
    this.#listed = listed;
    const ids = new Set(listed.map((item) => item.id));
    this.#copies.keepOnly([...ids]);
    for (const id of [...this.#asked.keys()]) if (!ids.has(id)) this.#asked.delete(id);
    for (const id of [...this.#heeded.keys()]) if (!ids.has(id)) this.#heeded.delete(id);
    if (live) for (const stored of listed) this.#read(stored, holding);

    const local = this.#session.local.get(), nowMs = this.#deps.now(), size = this.#deps.size();
    const drawn: Drawn[] = [], faces: Face[] = [];
    for (const stored of listed) {
      const item = this.#itemOf(stored);
      const version = this.#copies.show(item);
      // No bar says that an answer made now is made offline while the engine is only on its way to hera, and a press made now waits for it (app/arrival.ts).
      const screen = shownScreen({ item, version: version.item, nowMs, timeZone: this.#deps.timeZone, size, local, offline: !live && !this.#session.arriving,
        hostDown: this.#session.hostDown(item.asker.host), refusedRead: this.#session.refusedRead(item.id) });
      const collapsed = this.#writing ? collapsedPanel(screen.content, screen.bar) : null;
      drawn.push({ id: item.id, positron: item.positron, screen, shown: version.item.withheld ? null : version, collapsed });
      faces.push({ id: item.id, version: version.item, bar: barFace(pinnedBar({ screen }), screen.offlineLine), collapsed: collapsed === null ? null : JSON.stringify(collapsed) });
    }
    const moved = !sameFaces(this.#faces, faces);
    this.#drawn = drawn;
    this.#faces = faces;
    if (moved) this.#deps.still.moved(this.#deps.rests === true && !this.#his());
    else this.#show();
  }

  // Sets the view to the questions as last drawn, each with the wait as the
  // bottom's clock reads it now, where either is another than the view was
  // last set from; and sets it again once the wait has had its time, by one
  // timer, which is set again while the wait still runs.
  #show(): void {
    if (this.#closed) return;
    const drawn = this.#drawn, waits = drawn.length > 0 && this.#deps.still.waits();
    if (this.#lastSet === null || this.#lastSet.drawn !== drawn || this.#lastSet.waits !== waits) {
      this.#lastSet = { drawn, waits };
      this.view.set(drawn.length === 0 ? NO_QUESTIONS : drawn.map((question) => ({ ...question, waits })));
    }
    if (!waits || this.#settling !== null) return;
    this.#settling = { id: this.#deps.setTimeout(() => {
      this.#settling = null;
      this.#show();
    }, Math.max(0, this.#deps.still.until - this.#deps.now())) };
  }

  // The question `stored`, the session's newest snapshot of it, as the
  // screen shows it: the newer of that snapshot and the whole copy; the
  // snapshot itself, which needs the pane and takes no answer, where it is
  // marked as superseded and no copy read since is above it.
  #itemOf(stored: Item): Item {
    this.#heedMarks(stored.id);
    return this.#copies.shown(stored.id, stored) ?? stored;
  }

  // Lets go of the whole copy of `id` where the session has marked the item
  // as superseded since the list last looked (`marksOf`): the copy was read
  // before hera's latest word of the item, which could not be read, so it is
  // not the item as hera holds it, though its `rev` may be above the marked
  // snapshot's. Every look at a copy comes after this.
  #heedMarks(id: string): void {
    const marks = this.#session.marksOf(id);
    if (marks === (this.#heeded.get(id) ?? 0)) return;
    this.#heeded.set(id, marks);
    this.#copies.outdated(id);
  }

  // Reads the question `stored` whole where the copies need it, once under
  // what it is asked under: its `rev` and its superseded mark, how often
  // the session has marked it, how often the Positron text was forgotten,
  // and how often hera was heard, or Positron text allowed, anew. A
  // Positron question is not asked for while the page may hold no Positron
  // text (`holding`). What comes is drawn at once.
  //
  // Where the list's snapshots serve (`snapshotServes`), a personal question
  // whose snapshot is not marked as superseded, and whose copy no refusal of
  // hera's marked stale, is not asked for at all: its panel is drawn and
  // answered of the snapshot, as a row of the stream is. A Positron
  // question, whose text only a whole read brings, a marked snapshot, above
  // which only a whole read may bring a version that can be read, and a
  // stale copy are read as on any list, as is a question of Pi's question
  // bridge whose snapshot lacks the bridge's block (`readsBridgeFirst`;
  // CC-236), which only its whole copy answers; but a Positron question is first
  // given the copy the session holds of it in memory, where that serves
  // (`#takeHeldText`), and is then not asked for.
  #read(stored: Item, holding: boolean): void {
    const id = stored.id;
    this.#heedMarks(id);
    if (this.#deps.snapshotServes === true && !stored.positron && !stored.superseded && !this.#copies.isStale(id) && !readsBridgeFirst(stored)) return;
    if (this.#deps.snapshotServes === true && holding) this.#takeHeldText(stored);
    if (this.#reading.has(id) || !this.#copies.needsWhole(id, stored) || (stored.positron && !holding)) return;
    const asking = String(stored.rev) + (stored.superseded ? "s" : "") + "|" + String(this.#session.marksOf(id)) + "|" + String(this.#forgotten) + "|" + String(this.#heardAnew);
    if (this.#asked.get(id) === asking) return;
    this.#asked.set(id, asking);
    this.#reading.add(id);
    void this.#session.whole(id).then((read) => {
      this.#reading.delete(id);
      if (this.#closed) return;
      this.#copies.took(read.item, id, read.live);
      // hera refused the read for its rate: every pinned question is before John, so hera's line is said. The
      // question is not asked again by itself: it is asked anew when it is pinned anew, or changes.
      if (read.refused !== undefined) this.#session.line.set(read.refused);
      this.#draw();
    });
  }

  // Takes, for the Positron question `stored` of a list whose snapshots
  // serve, the copy with its text that the session holds in memory, in place
  // of a whole read (the session's `heldText`): a panel of such a list draws
  // no context, which is all that copy may lack, and hera gives a device 30
  // reads of an item a minute, so a detail opened again spends none on what
  // the session still holds. Only while the page may hold Positron text, the
  // caller's to say, and only a copy that serves as a whole read's would:
  // where the question still needs one, none is on its way and hera's
  // refusal has not marked its copy stale, and the copy held is not behind
  // the snapshot, nor at the `rev` of one marked as superseded, nor a row's
  // copy of a question of Pi's question bridge, which lacks the bridge's
  // block (`readsBridgeFirst`; CC-236) and is read whole. Nothing is
  // stored, and the copy goes with the others at a purge
  // (`forgetPositronText`), as the session's own does.
  #takeHeldText(stored: Item): void {
    const id = stored.id;
    if (!stored.positron || this.#reading.has(id) || this.#copies.isStale(id) || !this.#copies.needsWhole(id, stored)) return;
    const held = this.#session.heldText(id);
    if (held === null || held.rev < stored.rev || (stored.superseded && held.rev === stored.rev) || readsBridgeFirst(held)) return;
    // Taken while hera is heard: `#read` is asked for nothing else.
    this.#copies.took(held, id, true);
  }
}
