// The item screen as one value, and what John does on it (S5.7, S6.2 to
// S6.10, C1.6; the design, 7.6 and section 8). Of the native ItemPagerView
// this carries what is no drawing: the pass and the item shown (ItemPager),
// the whole copies and the version on screen (ItemCopies), the answer a key
// armed (S6.7), the moves, the writes and the time log. A screen draws
// `view` and calls the methods; it decides nothing.
//
// What the screen shows. The pass walks the session's stream (`#walk`), and
// the model draws the item shown and those a move of his may come to, the
// list's top row and the row under the item shown (the pager's `slots`),
// which are read whole ahead of time so that each shows at once (S6.5). The
// item shown is the newer of the session's snapshot and the
// whole copy (`ItemCopies.shown`); the version of it the screen has shown is
// noted (`ItemCopies.show`), and while hera serves the item with another
// digest that version's text stays on screen under the bar that says it
// changed, until John takes the new one (S6.8).
//
// A snapshot the session marks as superseded is shown in place of the whole
// copy: hera sent a later version of the item that could not be read, so the
// copy, whose `rev` is the snapshot's, is no longer what hera holds, though
// no `rev` here says so. The item then takes no answer and is read whole
// once more; a copy above the marked snapshot, and the next snapshot that
// can be read, show it as hera holds it again (`#marked`). Such a copy is
// the item as hera holds it only while it was read after the latest mark:
// the session counts the marks of an item, and may mark one again that is
// marked already, so at each of them the copy the model holds of the item
// goes (`#heedMarks`), and the item is read whole again.
//
// What a write carries. An answer, and a Drop, is given `view.shown`, the
// version on screen, and nothing else: so what hera is sent is the digest of
// the words John read, whatever the session holds by then (7.6 item 4). A
// Reply's and a held Chat's sheets take the same value. `view.shown` is null
// while the item on screen is withheld: there is nothing of it John read.
// Mark read, Not a question and More bind nothing, and go on the version the
// screen shows, withheld or not. Chat about this is the bar's own held Chat
// (`chatAboutThis`): it carries no sheet's text, so the flow leaves it to
// this screen to say why one was not sent, on the session's passing line.
//
// The advance (J104, the owner's word of 2026-12-02: "when I answer a
// question by tapping on an option, I want it to instantly go to the next
// item for me to answer that one (rather than prompting me to click a Next
// button, which really has no purpose being there)"). An act of John's that
// closes the item shown takes its screen on at the press (`#made`): an
// answer, by a tap or a key, a Mark read, a Not a question and a confirmed
// Drop. The pass passes over the item from then on.
//
// Where it goes (J223, his word of 2026-12-14: "It should always instantly
// show me the next question. ... the top item in the inbox should always be
// made visible the moment a question is answered on the right side"). The
// screen shows the first row of the list, as the list shows it, that he has
// not set aside in this pass (the pager's `top`), and not the row under the
// one he acted on, which it showed from J104 until that day. Where every row
// left has been set aside, the pass starts again at his act and the top row
// shows: the pane is never clear while the Inbox has a row for it. Only with
// no such row has the pass ended, and the view says that it ended at his act
// (`closedOut`), by which a screen that is the page's one pane gives way to
// the list. What he did is the strip's to say, with its Undo, in the foot
// band. The item that comes takes no write for its settle time, as any item
// that comes to the screen (`waits`): so the second tap of a double tap
// answers nothing of it.
// An answer given through a sheet goes on once hera holds it, since a
// refused Send must find the sheet and its words where they were: a
// steward's letter with its condition (`answerWithCondition`), and a
// Reply's text (`sheetEnded`). The item stands meanwhile, the one he acted
// on (`#stood`), its bar kept in its place under the line of the Send
// (`view.kept`). A No, then chat's chat and a held Chat about this are
// pushed over the item, which stays beneath them: their Undo comes back to
// it. Nothing that leaves the item open takes the screen on: More, the
// pane, a copy.
//
// hera's refusal of a write he went on from brings the pass back to
// nothing: the strip says why, the item is in the stream again, a row of
// the list where it stood (J100), and the pass comes to it in its turn. His
// own Undo brings the pass back to the item, once the stream has it again
// (S6.6). After a pass has ended, the item he last wrote on here comes back
// to the pane where hera gives it back as he answered it (`#givenBack`).
//
// A write made elsewhere on the page on the item shown, as an answer from
// its row in the list beside it, takes the screen on in the same way
// (`#takenElsewhere`); a write to any other item changes nothing here.
//
// An item that closes by another hand while John reads it stays, its bar
// the line it closed on with Next, as a notice's bar has Next, which marks
// it read and goes on in the one press (S8.3; `next`). The chevrons and J
// go on without answering, to the row under (`skip`).
//
// A form's step (C1.2's Form, C8.18; John's word of 2026-11-30). An item
// that is a form asks one question of several at a time, and its last step
// is the review that submits them. A tap on a question's step is an answer
// as any other, under the hold with its Undo, and the screen goes on from it
// at the press as from any other (J223): hera serves the form's next
// question some seconds later, as the same item under another digest, and
// it is a row of the list then, which the pass comes to as to any row, and
// which shows as the question it is by then, not as the one he answered
// under a line that it changed (`refresh`). From
// his choice of 2026-12-03 ("Stay on the box") until J223 the step stood on
// screen for those seconds, and the pane stayed clear where the form's last
// question was answered and its review submitted by hera or by the session
// (stream/submits.ts); both rules went with his word of 2026-12-14, when a
// pane stood blank over four rows.
//
// A form answered whole (C8.30; J221, his choice of 2026-12-14: "The page
// gets all of a form's questions up front: you tap through them with no
// wait, and one Submit sends them all in the background while you go on to
// the next item, with one Undo for the whole form"). Where hera says every
// question of a form on its item (`form.questions`), and the screen would
// offer the step's answers (the bar's `whole`), the screen asks the
// questions itself (item/wholeForm.ts): it draws one question at a time,
// as a step is drawn, from the first he has not answered, and a tap, a
// digit, the boxes' Next or his typed words keep that question's answer in
// the session's memory and show the next at once. Nothing is sent, and no
// request is made. Under each question it lists what he has answered of the
// others, a press on an answer of his there going back to its question.
// There is no review (J255, John, 2026-12-21: "Click Send should send, never
// ask me whether I want to submit the questions I just selected"): his
// answer to the last question without one is the one write, of every answer
// (`#submitForm`), made at that press, a tap, the boxes' Submit or his typed
// words' Send; and the screen goes on from it as from any answer (`#made`).
// Its Undo brings the form back at its last question, his answers standing,
// where an answer sends it again; an answer he changes before it only keeps
// (J258). hera's refusal brings the item back as any
// refused answer's (J100); his answers stand unless she says the item
// changed, is gone, is answered or takes no such answer, and where she names
// a question the form opens there, where his answer sends it again (the
// session's `formWrite`; `FormAnswers.completes`). The question
// that comes waits its settle time as any item that comes (`waits`): the
// second tap of a double tap answers one question, and never the next, so
// that it never sends the form. A key chooses an answer whatever the
// question's risk, since nothing is sent; on the question whose answer sends
// the form a key sends it where every question it answers is routine, and
// does nothing on any other form, which is sent by his press on the screen
// alone (S6.7). Any other form is asked a step at a time by hera, as above.
//
// A lone form (the lead's ruling of 2026-12-14 on the review of that change,
// F2: a lone form must not cost a click a question). Where his answer to a
// form's question ended the pass at that press, no other row being left for
// the pane, that form's next question takes the pane when hera serves it
// (`#stepCleared`), its controls waiting the rest time, REST_MS, since they
// come by themselves where he last pressed. Only that item, and only while
// the pane still stands clear by that act: a move of his, or any item
// shown, ends it, and so does the form's end, its review submitted for him,
// or STEP_WAIT_MS with no next question. The view says meanwhile that the
// screen waits (`awaits`), by which the page keeps the item's route beside
// an empty list. In one pane the screen gave way to the list at his press,
// and its model went with it: the next question is a row there.
//
// A move the stream calls for is taken at each `refresh`: back to the item
// whose write he undid, once the stream has it again (S6.6), and, after the
// pass had ended, on to the item he last wrote on where hera gave it back
// (S5.7, J100). The page draws no slide between two items: every move is
// shown at once.
//
// The whole copies are memory's alone. Each item drawn that needs one is
// read while hera is heard, once: a read that brought nothing is not asked
// again until the item's `rev` moves, its snapshot is marked as superseded,
// now or once more, a purge has taken the copies, hera is heard anew, the
// page may hold Positron text again, or hera has said the item changed. No
// Positron item is asked for while the page may hold no Positron text. At a
// purge the copies go, and each Positron version kept becomes its withheld
// form (C1.6).
//
// No time without input keeps the model from reading (J208, John's choice of
// 2026-12-09, "Never drop it while visible"). What it hears is the page's
// coming to the front: at the session's own sign of it (`shows` turning
// true) it looks again at once, and waits for no drawing of its screen.
//
// A read hera refused for its rate. The session waits a short wait of hera's
// out and asks once more (app/itemReads.ts); where that is refused too, or
// the wait is a longer one, the read brought nothing and is owed (`#owes`):
// it is asked again when the pass comes to its item. And the item John is
// looking at is not left without its context for as long as he stays on it:
// it is asked once more by the model's own timer, after the wait hera named
// with that refusal, where it is one a read waits out, 5 s at the most
// (`#readLater`). Never a third time by itself, not for a longer wait or for
// none, when the item keeps hera's line and John's next move reads it, and
// not once the pass has left the item.
//
// The wait. A control that starts a write takes nothing for SETTLE_MS after
// what can be answered on the screen changed: another item, the screen's
// first among them, another version of the item, as when John takes the one
// it changed to, or another bar, as when a Positron item's text comes and its
// options with it. A second tap that was meant for what stood there a moment
// ago then never answers what took its place. The press that opens the
// sheet of every option begins it anew too
// (`moreOptions`): that sheet comes under the finger that pressed, and its
// options are the bar's. The wait is the model's own fact: `refresh` stamps
// the page's clock in the very change that makes the new view, so that no
// drawing has a live control over a new thing, the view says that its
// controls wait (`waits`), and a tap, a key, Mark read, Not a question, More
// and Chat about this are refused here, whatever a screen drew. The model's
// own timer makes the view anew once the wait has had its time.
//
// The cover. A screen pushed over the item, the pane of the session that asks
// it or that session itself, covers it (`setCovered`): none of the item's
// controls is drawn, and John sees another screen. The same writes are
// refused here for as long, a key's among them, and no key arms an answer:
// what he presses on the screen in front answers nothing behind it, whatever
// a screen hands the model (the screens' review, U18). An Undo stays his.
//
// The time log (S6.12) is the model's: an item is opened as it shows, its
// clock stops as John leaves it with a write or under a screen pushed over
// it (`setCovered`), and it is closed with what he did, `answered`, `read`,
// `skipped` or `left`, a refused write as `left`. An answer given through a
// sheet, and a held Chat about this, close it as answered once hera holds the
// write; where the item then stays on screen, under the chat that is pushed
// over it, it is not opened a second time. A chat is no item of this screen's
// and is not timed here.
import { armedKey, optionFor } from "../app/keyMap";
import type { Armed, KeyAction } from "../app/keyMap";
import type { InboxSession } from "../app/session";
import { sameServedDigest } from "../digest";
import { formChanged, notTaken, openAgain, pressSend, riskyOutbox, tryingAgain } from "../lines";
import type { AnswerPath } from "../net/endpoints";
import { REST_MS } from "../stream/stillness";
import { notDelivered } from "./notDelivered";
import { Cell } from "../observe";
import { SETTLE_MS } from "../settle";
import type { TimingOutcome } from "../store/timing";
import { offersFlag } from "../stream/local";
import { position } from "../stream/pass";
import type { Item } from "../wire/item";
import { chosenOn } from "./answerBar";
import type { AnswerBar, OptionButton, TypeSize } from "./answerBar";
import type { FlowResult, HeldChat, Redelivery, UndoOutcome } from "./answerFlow";
import { ItemCopies } from "./copies";
import type { Shown } from "./copies";
import { chatAction } from "./escapeAction";
import { itemScreen, shownScreen } from "./itemScreen";
import type { ShownScreen } from "./itemScreen";
import { ItemPager } from "./pager";
import { typedRefusal } from "./replyText";
import { severalKey } from "./several";
import type { Walk } from "./pager";
import { fitsDirect, formAnswerOf, riskOfAnswers, sendingItem, stepItem } from "./wholeForm";
import type { AnsweredRow, FormAnswer } from "./wholeForm";
import type { DirectAnswer } from "../wire/direct";

// How long a clear pane waits for the next question of the lone form he answered a question of (`#stepCleared`): hera
// serves one within 4 to 9 s where there is one.
const STEP_WAIT_MS = 15_000;

// What the item screen draws, as one value.
export interface ItemView {
  // The item shown; null once the pass has ended.
  id: string | null;
  // `3 of 44`: the item's place in the stream, of the gateway's unread count; null for an item out of the stream, and before any counts.
  position: string | null;
  // Whether the up chevron has an item to show: one stands before the item shown in the pass's order, or the pass has ended on a list that holds
  // one. False on the list's first item and on an item that is no row of the list, where the chevron is drawn and takes no press.
  hasPrevious: boolean;
  // The screen of the item shown; null once the pass has ended, and while nothing is held of the item.
  screen: ShownScreen | null;
  // The version on screen, which an answer, a Reply, a held Chat and a Drop carry; null with no screen, and while the item on screen is withheld.
  shown: Shown<Item> | null;
  // The key of the answer a key has armed, while the screen still offers that option to be armed (S6.7).
  armedKey: string | null;
  // Whether the pass has ended (S5.7), and is known to have: not while the order is empty and no sync has ended on
  // what the stream shows, when the stream is not known to be clear, however lately hera was heard (the design, 7.4).
  ended: boolean;
  // Whether the item on screen is a Positron item, its text fetched or not.
  positron: boolean;
  // Whether the controls that start a write wait: what can be answered here changed less than SETTLE_MS ago, and the model takes no write meanwhile.
  waits: boolean;
  // Whether the item's options are away: this screen drew them for the item it shows, and they went with its Positron text, at a purge, which is
  // read back now (the bar reads `loading`, and hera has not refused the read). No control stands where they stood meanwhile, so a press there
  // gives no click and finds no control that waits: the screen marks its ground as waiting, and the page says that the press was not taken
  // (app/waitingPress.ts; the lead's ruling of 2026-12-05). False for an item whose options this screen has not drawn: a first opening has no
  // place he could have aimed at.
  away: boolean;
  // Whether an answer of his to the item shown did not go, as its head says (`earlierAnswerNotSent` of lines.ts; the lead's ruling of 2026-12-05):
  // null on any other item, where the head keeps no place for the line; true while it is said; false once he has written to the item again and
  // the item still shows, an answer whose screen stays, where the words go and their place stays, so that no control of
  // the screen moves at his press (J117). Read as the screen comes to the item, and held for as long as it shows it: an answer that is known
  // not to have gone while its item is on screen is the strip's to say, and no line comes into a head he is looking at.
  earlier: boolean | null;
  // Why the item shown is back, where it is a question whose answer was not delivered (item/notDelivered.ts; CC-167): hera's
  // line and what he had answered, as its head says them, and whether they are said now. Null on any other item. As
  // `earlier`, it is read as the screen comes to the item and held for as long as it shows it: no line comes into a
  // head he is looking at, and once he has answered again on a screen that stays, or hera says another thing of the
  // answer, the words go and their place stays (J117).
  notDelivered: { said: string; shown: boolean } | null;
  // Whether the pass ended at an act of John's that closed the item it showed (J104): a screen that is the page's one
  // pane then gives way to the list. False while an item shows, and for a pass that ended by a move of his or of the stream's.
  closedOut: boolean;
  // Whether the pass ended at his answer to a question of a lone form, and the pane, clear, still waits for that form's
  // next question, which takes it by itself (`#stepCleared`): the page keeps this screen's route meanwhile.
  awaits: boolean;
  // Whether such a pass ended by no press of his made on this screen at that moment: where hera's word on a write of
  // his took the screen on, a sheet's Send held, a
  // press the flow took late or a chat's Send and next, and where a write made elsewhere on the page took the item shown. The list that the
  // screen then gives way to came by itself, and holds its rows as such (stream/stillness.ts, `cameUnasked`). False
  // for a pass that his answer, his Mark read, his Drop or his Next ended at the press.
  unasked: boolean;
  // On an item John acted on here that stands for it, one a sheet's Send is out for, while its bar
  // offers no answer: the bar he pressed on, as it was last drawn with its controls, which the screen keeps in its
  // place, unseen and inert, so that every part of the screen stands where it stood at his press, the bar's line laid
  // over it. And on an item whose bar offered controls on this screen and offers none now by no press of his here,
  // answered at its terminal, read again or changed: the same bar, kept in its place and `seen`,
  // every control of it inert where it stood with the words it had (John's word of 2026-12-03: an option he sees is
  // never moved, relabelled or replaced under him), while what the item's bar says now is laid over the screen's
  // head and takes no room. Null on any other item, and for a Positron item from a purge on: the bar's words are
  // its text, which the page lets go of (C1.6).
  kept: KeptBar | null;
  // On a form that the screen asks itself (item/wholeForm.ts; J221): where it stands. Null on any other item, and on such a form while the
  // screen draws the item's own fields, as under hera's line that it needs the pane or that its host is out of reach.
  whole: WholeView | null;
  // What of the bridge's own the screen draws in the place of the item's answer bar, at his press on a control of that bar (CC-226): on
  // a question of Pi's question bridge that one tap answers, `custom`, the box of his typed words and its Send, at `Submit custom
  // response` (`openCustom`; John's word of 2026-12-21: "Only if I select the "Submit custom response" button should I then receive a
  // text box in which to give that response and submit it."), and `note`, the bridge's editor, at `Answer with a note` (`openEditor`),
  // each while the bar offers its control. Null on any other item, and on such a one until he presses it, each time the screen comes
  // to it.
  opened: "custom" | "note" | null;
}

// Where the screen of a form answered whole stands (`ItemView.whole`).
export interface WholeView {
  // The question the screen asks, from 1.
  question: number;
  // What the form holds answered of its other questions, in order, each answer of his a way back to its question
  // (`FormAnswers.answered`; J255, in the place of the review's list). Empty where none has an answer.
  answers: readonly AnsweredRow[];
  // Whether his answer to this question sends the form: every other question it answers has one (J255;
  // `FormAnswers.completes`).
  sends: boolean;
}

// Where the screen of `view` stands in a form it asks itself, as one word: the question's number, and null on any other screen.
// A sheet opened over a question is that question's (item/over.ts).
export function formPlace(view: ItemView | null): string | null {
  const whole = view?.whole ?? null;
  return whole === null ? null : String(whole.question);
}

// The bar an item's screen last drew with controls (`ItemView.kept`): the bar, the key that was armed and the offline
// line over it; and whether it is drawn, `seen`, as it is where the item ceased to offer it by no press of his on
// this screen, or kept unseen under the line of his own act.
export interface KeptBar { bar: AnswerBar; armedKey: string | null; offlineLine: string | null; seen: boolean }

// What the model is given beside its session: the page's clock; the zone its
// times are shown in; the size of type the screen lays out for, read at each
// drawing; whether hera is heard; when a sync last ended, which the line of a
// clear stream reads while the session says that one ended on what the
// stream shows; and the browser's timers, by which the model looks again
// once its controls have waited their time.
export interface ScreenDeps {
  now: () => number;
  timeZone: string;
  size: () => TypeSize;
  live: () => boolean;
  lastSyncedMs: () => number | null;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
}

const NOTHING_SHOWN: ItemView = { id: null, position: null, hasPrevious: false, screen: null, shown: null, armedKey: null,
  ended: false, positron: false, waits: false, away: false, earlier: null, notDelivered: null, closedOut: false, awaits: false, unasked: false, kept: null, whole: null,
  opened: null };

// What can be answered on a screen, as far as a change of it begins the wait:
// the item, the version of it on screen, and which bar stands under it.
interface Face { id: string | null; version: Item | null; bar: string | null }

// Whether `now` shows something else to answer than `before` did: another
// item, a version hera served under another digest, a version whose text has
// come or gone, or another bar. A newer snapshot under the same digest, and a
// drawing that only reads the ages again, are the same face.
function faceChanged(before: Face | null, now: Face): boolean {
  if (before === null || before.id !== now.id || before.bar !== now.bar) return true;
  if (before.version === null || now.version === null) return before.version !== now.version;
  return before.version.withheld !== now.version.withheld || !sameServedDigest(before.version, now.version);
}

// Whether the screen still offers the sheet that was opened over the item
// `itemId` (S6.4, S6.9), by the word of its kind: that very item is the one
// on screen, drawn, and no chat; nothing covers it (`covered`), neither a
// screen pushed over the item nor the cover of a hidden page, above which the
// browser would draw a sheet; and for the options past four the bar has them,
// for Drop's confirmation a version is shown. A sheet is its item's: the
// drawing that shows another item draws no sheet, so that no tap in it
// answers, or drops, an item other than the one John opened it on. A text
// sheet and a letter sheet stand with their item.
//
// And a sheet opened over a question of a form that the screen asks itself
// is that question's (`at`, the place it was opened at, `formPlace`): once
// the screen asks another question of the form, the sheet goes, as it goes
// with its item. A sheet that names no place was
// opened on a screen that asked no form itself, and stands while that is so.
export function sheetStands(open: { kind: "reply" | "no-then-chat" | "condition" | "more-options" | "drop"; itemId: string; at?: string }, view: ItemView | null,
  covered: boolean): boolean {
  const screen = view?.screen ?? null;
  if (covered || view === null || screen === null || view.id !== open.itemId || screen.item.kind === "chat") return false;
  if ((open.at ?? null) !== formPlace(view)) return false;
  switch (open.kind) {
    case "more-options": return screen.bar.type === "options" && screen.bar.moreSheet !== null;
    case "drop": return view.shown !== null;
    default: return true;
  }
}

// The header's first line in the parts a screen draws apart (S6.2): what
// stands before the asker's title, the title, which opens the session that
// asks, what stands between it and the age, the age, which is drawn as a
// time, and what follows. Together they are the line, to the letter.
export interface HeaderParts { lead: string; title: string; middle: string; age: string; tail: string }

// The middle dot between spaces that joins the header's segments (headerFirstLine).
const SEGMENT = " \u00B7 ";

// The parts of `first`, headerFirstLine's line: its segments are the kind's
// tag, the title, the host, the age and the short id, of which only the
// title may itself hold the joining dot, so the last three are counted from
// the end. Null for a line of fewer segments, which is drawn whole.
export function headerParts(first: string): HeaderParts | null {
  const segments = first.split(SEGMENT);
  const [kind, host, age, id] = [segments[0], segments.at(-3), segments.at(-2), segments.at(-1)];
  if (segments.length < 5 || kind === undefined || host === undefined || age === undefined || id === undefined) return null;
  return { lead: kind + SEGMENT, title: segments.slice(1, -3).join(SEGMENT), middle: SEGMENT + host + SEGMENT, age, tail: SEGMENT + id };
}

export class ItemScreenModel {
  readonly view = new Cell<ItemView>(NOTHING_SHOWN);

  readonly #session: InboxSession;
  readonly #deps: ScreenDeps;
  readonly #pager: ItemPager;
  readonly #copies = new ItemCopies();
  // The answer a key has armed on a risky or protected item; null while none is.
  #armed: Armed | null = null;
  // The id of the item shown whose options this screen has drawn; null for one it has drawn none of (`ItemView.away`).
  #offered: string | null = null;
  // The item shown whose head keeps the place of the line that an earlier answer of his to it did not go (`ItemView.earlier`); null for any other.
  #earlier: string | null = null;
  // The item shown whose head keeps the place of the line that says why it is back, with that line and the answer it is of (`ItemView.notDelivered`); null for any other.
  #notDelivered: { id: string; said: string; answerId: string | null } | null = null;
  // The item the last drawing showed, null for none; `undefined` before any drawing.
  #shownLast: string | null | undefined = undefined;
  // The count of purges the copies were last cleared at.
  #purges: number;
  // What each item drawn was last asked whole under (`#asking`), by id: it is not asked again under the same.
  readonly #asked = new Map<string, string>();
  // The session's count of the marks of each item the model has looked at, as it last read it, by id (`#heedMarks`).
  readonly #heeded = new Map<string, number>();
  // The items whose whole read is on its way.
  readonly #reading = new Set<string>();
  // The items drawn whose whole read last ended on hera's refusal for its rate: each is asked again when it becomes the one shown (`#owes`).
  readonly #owed = new Set<string>();
  // The item the pass stood on when the reads were last looked at; null before the first look and at the pass's end.
  #cameTo: string | null = null;
  // The timer by which the item shown is asked once more (`#readLater`), null while none waits; and whether one was set at this showing of the item, after which no other is.
  #later: { id: unknown } | null = null;
  #laterSet = false;
  // The items John left with a write the flow is still making: their copies and versions are kept meanwhile.
  readonly #writing = new Set<string>();
  // The item John last left with a write of this screen's, which an Undo with no strip to name its item goes back to.
  #written: string | null = null;
  // How often hera was heard anew, and the page allowed Positron text anew, as the drawings saw it.
  #heardAnew = 0;
  #wasLive = false;
  #wasHolding = false;
  // Whether a screen pushed over this one covers it: the item shown keeps its clock stopped.
  #covered = false;
  // The item on screen whose record is closed as answered while it stays there, a chat held on it: it is not opened again while it shows.
  #answered: string | null = null;
  // The item whose answers the screen drew by themselves, in the place hera's line for its host stood in or in a pane his answer
  // to a lone form's question had cleared, and when (`#waiting`); null before any.
  #cameBack: { id: string; at: number } | null = null;
  // The form whose question he answered on this screen, where that answer ended the pass at his press, no other row being
  // left; and when, by the screen's clock. Its next question takes the pane while it stands clear by that act (`refresh`).
  #stepCleared: { id: string; at: number } | null = null;
  // The timer that looks again once that wait has had its time; null while none is set. It is cleared as the wait ends and as the screen goes.
  #stepTimer: { id: unknown } | null = null;
  // The item that took a pane so cleared, for as long as it is the item shown: its answers come by themselves, at its
  // taking or, where its text had to be read first, when that has come (`refresh`).
  #tookCleared: string | null = null;
  // The item on screen that John made a write on and that stands for it: the item a sheet's Send is out for.
  #stood: string | null = null;
  // The item shown whose answer bar he put the box of his words or the bridge's editor in the place of (`openCustom`, `openEditor`), and
  // which, for as long as it is the item shown; null for any other.
  // Of a question of a form that the screen asks itself (CC-246), `at` is its number, and it goes with that question.
  #opened: { id: string; what: "custom" | "note"; at: number | null } | null = null;
  // The item a text sheet's Send is out for, from its press until the screen says what the Send came to (`sheetSending`).
  #sheetOut: string | null = null;
  // The item whose write he undid, while it still stands as the one he acted on: until it is his to answer again (`undo`).
  #undone: string | null = null;
  // The items he closed from their screens, each from his press until the stream is seen to have let go of it, hera
  // has refused the write, or he has undone it: the walk passes over them meanwhile (`#letGo`).
  readonly #left = new Set<string>();
  // The item shown, once it has been drawn with no write of this device's out to it: a write that then marks it was made
  // elsewhere on the page while he looked at it (`#takenElsewhere`). Null for an item that came to the screen under such a mark.
  #free: string | null = null;
  // The item a held Chat about this of this screen's is out for: the mark of that write is its own.
  #chatting: string | null = null;
  // Whether the pass ended at an act of his that closed the item it showed (`view.closedOut`).
  #closedOut = false;
  // Whether that end came in the turn of a press of his on this screen (`#onward`'s `pressed`): his answer, his Mark read, his Drop or his Next.
  #pressed = false;
  // Whether the model's own `undo` is asking the flow: the session's word of that Undo is then the model's own to take (`#undoneElsewhere`).
  #undoing = false;
  // The bar last drawn with controls, of the item it was drawn for: what the screen keeps in place once he has acted on that item (`view.kept`).
  #live: ({ id: string } & Omit<KeptBar, "seen">) | null = null;
  // What could be answered at the last drawing, and when that last changed, by the page's clock.
  #face: Face | null = null;
  #changedAt = 0;
  // The question of a form that the screen asks itself, by the item's id and its number, on which a later click of a double click
  // was refused (`#oneClick`): his next press on it is taken whatever its count. Let go at the next change of what can be answered.
  #again: string | null = null;
  // The timer that makes the view anew once the wait has had its time; null while none runs.
  #settling: { id: unknown } | null = null;
  // The question that the notice on screen, one of an answer that was not delivered, is about (C8.21; J90), read whole
  // where the session holds no copy of it with its text: asked once for a showing, `item` null until it comes and
  // where it could not be read. A purge lets go of it, as of every copy with text.
  #about: { id: string; item: Item | null } | null = null;
  // An act of such a notice is on its way to hera: a second press starts none.
  #redelivering = false;
  // The form the screen asked itself at its last drawing: the item, the question's item as drawn, and where it stood; null where
  // it drew none. By it a form that changes under him keeps the question he was reading on screen under the line that it changed (S6.8).
  #form: { id: string; drawn: Item; whole: WholeView } | null = null;
  // What ends the model's hearing of the session: of its changed items, and of the page being allowed Positron text again.
  readonly #unsubscribe: (() => void)[];
  #closed = false;

  // A model on a new pass, showing `first`, the item John opened.
  constructor(session: InboxSession, first: string, deps: ScreenDeps) {
    this.#session = session;
    this.#deps = deps;
    this.#pager = new ItemPager(first);
    this.#purges = session.purges.get();
    this.#unsubscribe = [
      // hera's word that an item changed, or the session's that its latest word could not be read: the copy held is not what hera holds, whatever its `rev`.
      session.onItemChanged((itemId) => {
        this.#copies.markStale(itemId);
        this.#asked.delete(itemId);
        this.refresh();
      }),
      // The page may show Positron text again: it came to the front. The model looks again at once.
      session.shows.subscribe((shows) => {
        if (shows) this.refresh();
      }),
      // An Undo took a write, wherever on the page it was pressed: where this screen went on from that item, it comes back to it.
      session.onUndone((target) => this.#undoneElsewhere(target)),
      // The answers he has given a form were let go, or the question its screen opens at was set: hera's refusal of the form's write.
      session.forms.changes.subscribe(() => this.refresh()),
    ];
  }

  // Brings the view into step with the session: after each change of the
  // stream, of the flow's marks and of the connection, after a purge, when
  // the page may show Positron text again (the model's own hearing of the
  // session's `shows`), and once a minute for the ages. A purge takes the
  // copies first; a move the pager says is due is taken; the items drawn
  // are read whole where they need it; and the view is made anew. An
  // arming whose screen no longer offers its option is let go for good, so
  // that the option coming back never finds it armed.
  refresh(): void {
    if (this.#closed) return;
    const purges = this.#session.purges.get();
    if (purges !== this.#purges) {
      this.#purges = purges;
      this.#copies.leftFront();
      this.#about = null;
      // The bar kept of a Positron item holds its options' words, which a purge takes (C1.6): it is kept no longer, whatever the screen then lays out anew.
      if (this.#live !== null && this.#session.stored(this.#live.id)?.positron !== false) this.#live = null;
      // And so the question of a Positron form that the screen asked itself at its last drawing, which holds the question's words, its
      // options and its context, and his answers to the others: under the line that the item changed the screen would draw it again as it
      // stood (`#formScreen`), and keep it again, at every drawing. It is kept no longer; the screen draws the withheld version.
      if (this.#form !== null && this.#session.stored(this.#form.id)?.positron !== false) this.#form = null;
    }
    const live = this.#deps.live(), holding = this.#session.holdsText;
    if ((live && !this.#wasLive) || (holding && !this.#wasHolding)) this.#heardAnew += 1;
    this.#wasLive = live;
    this.#wasHolding = holding;

    this.#letGo();
    let walk = this.#walk();
    const move = this.#pager.due(walk);
    // The stream's own move on, after a pass has ended, is taken only to the item he last wrote on here, where hera
    // refused the write and gave the item back as he answered it (S5.7, J100; `#givenBack`). It is not taken to
    // any other item: a question that arrives while the pane stands clear is a row of the list, and its buttons do not
    // come by themselves where he last pressed (John, 2026-12-03: nothing under his cursor changes but by his own
    // act), and that holds for the next question of a form he answered a step of, which is the item he last wrote on
    // under another digest, seconds after his press (J223). Until 2026-12-03's browser run the pane of an ended pass
    // took whatever arrived next; beside a list at inbox
    // zero the page left the item's route first, which hid it, until that was narrowed to a screen the Inbox emptied
    // under (App.tsx), and an ended pass is no such screen.
    //
    // And the move back to an item whose write he undid is taken only to the question he answered: one the screen
    // holds no shown version of, or one hera serves under the digest of that version. An Undo that did not take leaves
    // its return owed until his next move, one pressed too late, or one told at its tap, before hera's word on it, as
    // a chat's is (`#undoneElsewhere`); and a form comes back all the same, as its next question, some seconds later.
    // That is an arrival, and no return: taken, it took the pane from the item he was reading, or the chat he was
    // typing in, for options he had not seen (the review of J223's change, F1). The return is owed no more then.
    // (Where no version is held the return is taken under any digest still: left so, the review of the delta, 7.)
    const returns = move !== null && move.type === "back";
    if (move !== null && returns && this.#copies.versionOf(move.id) !== null && !this.#givenBack(move.id)) this.#pager.noReturn();
    else if (move !== null && (returns || (move.id === this.#written && this.#givenBack(move.id)))) {
      const left = this.#pager.current;
      this.#pager.show(move.id);
      if (returns) this.#close(left, "left");
    }
    // The next question of the lone form whose question he answered takes the pane that answer cleared, while it stands
    // clear by that act (the lead's ruling on the review's F2): the form is a row again, at another step. Its buttons
    // come by themselves where he last pressed, seconds after his press, and wait the rest time. The wait for it is
    // over with any item shown, with his own move among them, and once no next question is to come (`#stepOver`).
    //
    // Whether the wait is over is asked first, its time among it: a page that was frozen and is heard again, the stream
    // before the timer, takes no pane long after his press. And a review whose text has not come is not taken: whether
    // it has Submit answers alone, which the session then submits for him and no screen draws (stream/submits.ts), is
    // known only once it is read, and until then it is a row like any; taken, it stood in the pane for the moment
    // before the session submitted it (John, 2026-12-03: "I never want to see an Inbox entry whose only button is
    // "Submit answers""). The wait goes on for it, and ends as the session takes it or with its time.
    const step = this.#stepCleared;
    if (step !== null && (this.#pager.current !== null || !this.#closedOut)) this.#endStepWait();
    else if (step !== null) {
      const held = this.#session.stored(step.id);
      if (this.#stepOver(step, held)) this.#endStepWait();
      else if (held !== null && held.form !== null && !(held.withheld && held.form.review) && walk.order.includes(step.id)) {
        this.#endStepWait();
        this.#pager.show(step.id);
        this.#cameBack = { id: step.id, at: this.#deps.now() };
        this.#tookCleared = step.id;
      }
    }
    // A write made elsewhere on the page has the item shown: the screen goes on from it, as from one he closed here.
    const taken = this.#pager.current;
    if (taken !== null && this.#takenElsewhere(taken)) {
      this.#close(taken, "left");
      this.#written = taken;
      this.#onward(walk);
      walk = this.#walk();
    }
    const slots = this.#pager.slots(walk);
    // The copies of the items drawn are kept, of those a write of his is being made on, and of the one he last went on from: its Undo brings it back whole.
    this.#copies.keepOnly([...slots, ...this.#writing, ...(this.#written === null ? [] : [this.#written])]);
    for (const id of [...this.#asked.keys()]) if (!slots.includes(id)) this.#asked.delete(id);
    this.#owes(slots);
    if (live) for (const id of slots) this.#read(id, holding);

    const id = this.#pager.current;
    const held = id === null ? null : this.#itemOf(id);
    const item = id === null || held === null ? null : this.#withItsContext(id, held);
    let screen: ShownScreen | null = null, shown: Shown<Item> | null = null;
    let face: Face = { id, version: null, bar: null };
    // No other item is the one he acted on.
    if (this.#stood !== id) this.#stood = null;
    // Nor the one whose box or editor he opened: the screen that comes to an item, that one again among them, draws its answer bar first.
    if (this.#opened?.id !== id) this.#opened = null;
    if (id !== null) {
      this.#closedOut = false;
      this.#pressed = false;
    }
    // The screen comes to a form: it shows the question the form asks now. A form asks each of its questions under
    // the one id (C8.18), so another digest of it is another question, and no change of one he is reading: the version
    // the screen showed of it at an earlier showing, kept while it is the item he last wrote on or one drawn ahead
    // (`keepOnly` below), is let go, where it would else stand as the question he answered, under the line that it
    // changed (J223). Any other item that comes again keeps what he read of it, under that line (S6.8).
    if (item !== null && item.form !== null && id !== this.#shownLast) this.#copies.cameAgain(item.id);
    let whole: WholeView | null = null;
    if (item !== null) {
      const version = this.#copies.show(item);
      const laid = { nowMs: this.#deps.now(), timeZone: this.#deps.timeZone, size: this.#deps.size(), local: this.#session.local.get(),
        offline: !live && !this.#session.arriving };
      screen = shownScreen({ item, version: version.item, ...laid, about: this.#aboutOf(item, live),
        hostDown: this.#session.hostDown(item.asker.host), refusedRead: this.#session.refusedRead(item.id) });
      shown = version.item.withheld ? null : version;
      // A form that the screen asks itself: the question it stands at, drawn in the item's place.
      const asked = this.#formScreen(item, screen, laid);
      if (asked !== null) {
        screen = asked.screen;
        whole = asked.whole;
      }
      this.#form = asked === null ? null : { id: item.id, drawn: asked.screen.item, whole: asked.whole };
      if (whole !== null && this.#opened !== null && this.#opened.at !== whole.question) this.#opened = null;
      // The words of a question that was not delivered come after their notice, and move its acts: the controls wait anew then.
      const words = screen.bar.type === "notice" && typeof screen.bar.undelivered?.question === "string";
      // And hera's line for a read she refused comes after the wait's, with the Terminal view under it: that control waits from its coming.
      const refused = screen.bar.type === "loading" && screen.bar.refused !== undefined;
      // Another question of a form that the screen asks itself is another thing to answer: its controls wait from its coming.
      const place = whole === null ? "" : " at question " + String(whole.question);
      face = { id, version: version.item, bar: screen.bar.type + (words ? " with the question" : "") + (refused ? " refused" : "") + place };
      if (!this.#covered && item.kind !== "chat" && id !== this.#answered) this.#session.timing.opened(item);
    }
    if (item === null) this.#form = null;
    if (id !== this.#answered) this.#answered = null;
    // What can be answered changed with this drawing: its controls wait from now.
    if (faceChanged(this.#face, face)) {
      this.#changedAt = this.#deps.now();
      this.#again = null;
    }
    // The answers of an item whose host is back, drawn in the place hera's line stood in (answerBar's `unreachable`): they come by themselves, by no
    // press of his, where a pointer may rest, and wait the rest time, as the list holds a row another hand brought.
    // The bar's own kind is asked, and not the face's word for it, which says more of an options bar than that: the question a form stands at.
    // And those of a form's next question that took a pane his answer had cleared, where they come after it: a Positron
    // question takes the pane withheld, under the line of its read, and its answers come with its text, which may be
    // more than the rest time after the taking. They wait it from their own coming.
    if (this.#tookCleared !== id) this.#tookCleared = null;
    const before = this.#face !== null && this.#face.id === id ? this.#face.bar : null;
    if (id !== null && screen?.bar.type === "options" && (before === "unreachable" || (this.#tookCleared === id && before !== null && before.startsWith("loading"))))
      this.#cameBack = { id, at: this.#deps.now() };
    this.#face = face;
    const waits = this.#waiting();
    const armed = armedKey(this.#armed, screen);
    if (armed === null) this.#armed = null;
    const counts = this.#session.counts;
    const bar = screen?.bar.type;
    // The item whose options this screen has drawn, by its id alone, for as long as it is the item shown (`ItemView.away`).
    if (this.#offered !== id) this.#offered = null;
    if (id !== null && bar === "options") this.#offered = id;
    const away = id !== null && this.#offered === id && screen?.bar.type === "loading" && screen.bar.refused === undefined;
    // The screen comes to another item, or to none: the one whose head said that an earlier answer did not go has been read and left, and whether
    // the head of the one it comes to says so is read now, once (`ItemView.earlier`).
    if (this.#shownLast !== id) {
      this.#leftEarlier();
      if (id !== null && this.#session.flow.earlierNotSent(id)) this.#earlier = id;
      // And whether the item it comes to is a question that came back, its answer not delivered: read now, once, as that is.
      const back = id === null || item === null ? null : notDelivered(item);
      this.#notDelivered = id === null || back === null ? null : { id, said: back.said, answerId: back.answerId };
      this.#shownLast = id;
    }
    const earlier = id !== null && this.#earlier === id ? this.#session.flow.earlierNotSent(id) : null;
    const backNow = item === null ? null : notDelivered(item), marked = this.#session.local.get();
    const back = id === null || this.#notDelivered === null || this.#notDelivered.id !== id ? null
      : { said: this.#notDelivered.said, shown: backNow !== null && backNow.answerId === this.#notDelivered.answerId && !marked.sending.has(id) && !marked.queued.has(id) };
    // The item whose write he undid is the one he acted on no longer once its bar is no line: once hera's word that it is his to answer again has come.
    if (this.#undone !== null && (this.#undone !== id || (bar !== "settled" && bar !== "resolved"))) {
      if (this.#stood === this.#undone) this.#stood = null;
      this.#undone = null;
    }
    // A bar with controls is noted as it is drawn; the item he acted on keeps it in place while its own bar is a line.
    if (id === null || this.#live?.id !== id) this.#live = null;
    const his = this.#stood === id;
    // The options he saw, on an item whose bar is another bar with controls now by no press of his here: hera's word
    // that it is answered at its terminal alone, an update of it that could not be read among them, or that its
    // steward has not read its labels. That bar's own buttons, Pane and Not a question, would stand where the options
    // stood: on a phone a tap where the first option had been marked the item `Not a question` (the browser run of
    // 2026-12-03, states.spec's item whose update cannot be read twice). The options are kept as he saw them, as
    // below, and the bar the item has now is the screen's to lay over its head. And so where its host has gone out of
    // hera's reach under him: the answers he saw stand, inert, and her line for it is laid over the screen's head.
    const replaced = !his && this.#live !== null && this.#live.bar.type === "options" && (bar === "needsPane" || bar === "stewardNotReady" || bar === "unreachable");
    if (id !== null && screen !== null && !replaced && (bar === "options" || bar === "stewardNotReady" || bar === "needsPane"))
      this.#live = { id, bar: screen.bar, armedKey: armed, offlineLine: screen.offlineLine };
    // And an item that offers its controls no longer by no press of his here keeps that bar too, seen and inert:
    // nothing of what he saw is taken from under him, moved or said otherwise.
    const lined = bar === "settled" || bar === "resolved" || (!his && bar === "changed") || replaced;
    const kept = id !== null && this.#live !== null && lined
      ? { bar: this.#live.bar, armedKey: this.#live.armedKey, offlineLine: this.#live.offlineLine, seen: !his } : null;
    // The box of his words or the bridge's editor in the bar's place, where he opened it on this item and its bar offers it still; and on a
    // question of a series that has no option, which only his words answer, the box at once (CC-246).
    const what = this.#opened?.id === id ? this.#opened.what : whole !== null && screen?.bar.type === "options" && screen.bar.buttons.length === 0 ? "custom" : null;
    const opened = id === null || what === null || screen?.bar.type !== "options" || screen.bar[what] !== true ? null : what;
    this.view.set({
      id,
      position: id === null || counts === null ? null : position(id, walk.order, counts.unread), hasPrevious: this.#pager.previous(walk) !== null,
      screen, shown, armedKey: armed,
      ended: this.#pager.hasEnded(walk) && !(walk.order.length === 0 && this.#syncedMs() === null),
      positron: item?.positron === true, waits, away, earlier, notDelivered: back, closedOut: id === null && this.#closedOut,
      awaits: id === null && this.#stepCleared !== null,
      unasked: id === null && this.#closedOut && !this.#pressed, kept, whole, opened,
    });
    // The item shown is free once it is drawn with no write of this device's out to it, and for as long.
    const marks = this.#session.flow.marks.get();
    this.#free = id !== null && !marks.sending.has(id) && !marks.queued.has(id) ? id : null;
    // The view is made anew once the wait has had its time: by one timer, which is set again while the wait still runs.
    if (waits && this.#settling === null) {
      const cameBack = this.#cameBack !== null && this.#cameBack.id === id ? this.#cameBack.at + REST_MS : 0;
      const left = Math.max(0, Math.max(this.#changedAt + SETTLE_MS, cameBack) - this.#deps.now());
      this.#settling = { id: this.#deps.setTimeout(() => {
        this.#settling = null;
        this.refresh();
      }, left) };
    }
  }

  // The screen of `item` where it is a form that the screen asks itself
  // (item/wholeForm.ts; J221), with `real` the screen of the item's own
  // fields, laid out as `laid` says: the item of the question the form
  // stands at, drawn as an item is, and where it stands. Null for any other
  // item, and wherever `real` does not offer the step's answers as a form's
  // that hera takes whole (the bar's `whole`): under her line that the item
  // needs the pane or that its host is out of reach, with its route closed,
  // while a write of his is out to it, once it has left the stream. The
  // screen then draws the item's own fields, as it ever did.
  //
  // What he has answered is the session's (`forms`), by the item's id, so
  // that a form he left half answered stands at the first question he has
  // not answered when its screen is drawn again, with what he answered of
  // the others listed under it. Where those answers were let go because
  // hera serves another form under the id, the passing line says so, once.
  // A question whose answer only keeps it says no offline line, since
  // nothing of it waits for hera; the question whose answer sends the form
  // (J255) says that the write waits in no outbox.
  //
  // And while hera serves the item under another digest than the version on
  // screen, the bar reading that it changed (S6.8): the question he was
  // reading stays on screen under that bar, and not the question that the
  // version asks by its own fields, until he takes the new version.
  #formScreen(item: Item, real: ShownScreen, laid: { nowMs: number; timeZone: string; size: TypeSize; local: ReturnType<InboxSession["local"]["get"]>; offline: boolean }):
    { screen: ShownScreen; whole: WholeView } | null {
    const stood = this.#form;
    if (real.bar.type === "changed" && stood !== null && stood.id === item.id)
      return { screen: { item: stood.drawn, content: itemScreen({ item: stood.drawn, shownVersion: null, ...laid }), bar: real.bar, offlineLine: null }, whole: stood.whole };
    if (real.item !== item || real.bar.type !== "options" || real.bar.whole !== true) return null;
    const forms = this.#session.forms, stand = forms.stand(item);
    if (stand === null) return null;
    if (forms.changed(item)) this.#session.line.set(formChanged);
    // The question whose answer sends the form is drawn at the level of risk of that write (J255; `sendingItem`).
    const sends = forms.completes(item, stand.question), drawn = sends ? sendingItem(item, stand.question) : stepItem(item, stand.question);
    if (drawn === null) return null;
    const screen = shownScreen({ item: drawn, version: null, ...laid });
    // Where he has come back to a question he answered with one of its options, that option is drawn as his (`chosenOn`): the list
    // under the question holds his answers to the others alone. His boxes stand checked (`checks`), and his words open in the field.
    return { screen: { ...screen, bar: chosenOn(screen.bar, stand.answers.get(stand.question)), offlineLine: sends && laid.offline ? riskyOutbox : null },
      whole: { question: stand.question, answers: forms.answered(item, stand.question), sends } };
  }

  // The form that the screen asks itself and that takes a press now: the
  // version on screen, which a write of it carries and his answers are kept
  // by, the question asked, and whether his answer to it sends the form
  // (J255). Null on any other screen, and while the form's bar offers no
  // answer, as under the line that the item changed.
  #formNow(): { shown: Shown<Item>; question: number; sends: boolean } | null {
    const view = this.view.get();
    if (this.#closed || view.whole === null || view.shown === null || view.screen?.bar.type !== "options") return null;
    return { shown: view.shown, question: view.whole.question, sends: view.whole.sends };
  }

  // He answered the question `form.question` of the form `form.shown` with
  // `answer`, by `path`: it is kept. Where his answer to that question sends
  // the form (`FormAnswers.completes`: the last without an answer; once
  // each has one, the form's last question, or the one hera's refusal
  // named; J255, J258), as the screen drew it (`sends`) and as the session
  // holds it at the press, before the answer is kept, the form is sent
  // whole at once, his answer among them (`#submitForm`), and what that
  // write came to is given back; else the screen shows the form's next
  // question at once, the first without an answer, the last once each has
  // one, and nothing is sent. Null, with nothing kept, where the answer does
  // not fit the question.
  #keep(form: { shown: Shown<Item>; question: number; sends: boolean }, answer: FormAnswer, path: "screen" | "keyboard"): Promise<FlowResult | null> | null {
    const forms = this.#session.forms, sends = form.sends && forms.completes(form.shown.item, form.question);
    if (!forms.answer(form.shown.item, form.question, answer)) return null;
    if (sends) return this.#submitForm(form.shown, path);
    this.refresh();
    return Promise.resolve(null);
  }

  // Whether a press of `clicks` on a control of a question of a form that the screen asks itself is taken: never a later click of a
  // double click (the click's count, the event's `detail`, above 1). A mouse's second click may come past the settle time of the
  // question that its first brought (the reviewer's measure: 350 ms), at the same place, and answer it unread; where it was the
  // question whose answer sends the form, it would send it (J255). So the list's rows refuse one (stream/stillness.ts, `takes`), and so
  // does this screen: the page's notice line says that the press was not taken, and his next press on the question is taken whatever
  // its count, being his answer to that line (`#again`). A key's press on the focused button counts 0, and a pointer's 1.
  #oneClick(form: { shown: Shown<Item>; question: number }, clicks: number): boolean {
    const here = form.shown.item.id + " " + String(form.question);
    if (!(clicks > 1) || this.#again === here) {
      this.#again = null;
      return true;
    }
    this.#again = here;
    this.#session.line.set(notTaken);
    return false;
  }

  // His typed words as the answer of the question that the screen asks of a
  // form it asks itself, by the Send of that question's field or of its
  // Reply's sheet, `path` saying whether by his press on Send (`screen`) or
  // by a key (`keyboard`: Return, or the sheet's send key). Null where they
  // were kept, the next question showing, or the form sent where they were
  // its answer that sends it (J255, J258); else the line that says why not,
  // which the field shows under itself: the text's own (`typedRefusal`);
  // where a key sent them as the answer that sends a form of which a
  // question is risky or protected, that Send is to be pressed (S6.7: a
  // key sends no such form, as a digit does not); or that the press was
  // not taken, while the screen's controls wait or a screen covers it, and
  // where the screen asks no such question.
  answerWords(text: string, path: "screen" | "keyboard" = "screen"): string | null {
    const form = this.#formNow();
    if (form === null || this.#holds()) return notTaken;
    const unfit = typedRefusal(text);
    if (unfit !== null) return unfit;
    if (path === "keyboard" && form.sends && riskOfAnswers(form.shown.item) !== "routine") return pressSend;
    // The form's write, where his words sent it, goes on by itself: the screen has gone on from it at the press.
    return this.#keep(form, { text }, path) === null ? notTaken : null;
  }

  // The words he answered the question on screen with, where he has come back to it from the list of his answers, or after
  // the Undo of the form's write: its field opens on them. Empty for none.
  keptWords(): string {
    const form = this.#formNow();
    const answer = form === null ? undefined : this.#session.forms.stand(form.shown.item)?.answers.get(form.question);
    return answer !== undefined && "text" in answer && !("choices" in answer) ? answer.text : "";
  }

  // A press on an answer of his in the list of what he has answered, under
  // the question on screen (J255): the screen goes back to its question,
  // `question`, which he then answers again, and the form goes on from
  // there to the first question without an answer, the form's last once
  // each has one, where his answer sends it (J258). Where the question takes
  // several, its boxes stand as he had checked them. False, and nothing
  // moves, where the list holds no answer of his to that question, while
  // the screen's controls wait, and while a screen covers it.
  changeAnswer(question: number): boolean {
    const form = this.#formNow(), rows = this.view.get().whole?.answers ?? [];
    if (form === null || this.#holds() || !rows.some((row) => row.number === question && row.his)) return false;
    return this.#session.openFormQuestion(form.shown.item, question);
  }

  directHoldMs(): number { return Math.max(3000, this.#session.flow.holdMs()); }

  // The Send of the bridge's own controls, the box of his words, the skip and the editor: `answers` answer the version `shown`, which is the one
  // on screen, whole, by the one write of the bridge, under the hold and its Undo. But on a question of a series that the screen asks itself
  // (CC-246) they are the answer of that question alone, which is kept, the next question showing, and at the last sends, as an option pressed
  // there is (`#keep`). Null, with nothing sent or kept, where `shown` is not what is on screen, where the question takes no such answer, and
  // while the screen's controls wait. `clicks` is the press's count, as `tapOption` takes it: a later click of a double click answers no question
  // of a series, which may be the one that came, its box or its skip where this one's stood (`#oneClick`).
  submitDirect(shown: Shown<Item>, answers: DirectAnswer[], clicks: number = 1): Promise<FlowResult | null> {
    const view = this.view.get(), opening = shown.item.direct?.opening;
    if (this.#closed || !opening || !view.shown || view.screen?.bar.type !== "options" ||
        !sameServedDigest(shown.item, view.shown.item) || !sameServedDigest(shown.item, view.screen.item) ||
        view.screen.item.direct?.opening !== opening || this.#waiting()) return Promise.resolve(null);
    const form = this.#formNow(), given = formAnswerOf(answers[0]);
    if (form !== null && !this.#oneClick(form, clicks)) return Promise.resolve(null);
    if (form !== null) return (given === null ? null : this.#keep(form, given, "screen")) ?? Promise.resolve(null);
    const direct = { v: 1 as const, opening, answers };
    return this.#made(shown.item.id, () => this.#session.flow.answerForm(shown, { direct }, "screen"), "answered", null, "screen");
  }

  // The one write of a form that the screen asks itself, made at his answer that sends it (J255, J258;
  // `#keep`): every answer goes in one write, by `path`, bound to the version on screen (the session's `formWrite`,
  // which the last answer on the form's row in the list makes too; J251), and the screen goes on at the press as from
  // any answer (`#made`). The time log closes the item as answered, with no option's key. Null, with nothing sent,
  // while a question has no answer.
  #submitForm(shown: Shown<Item>, path: "screen" | "keyboard"): Promise<FlowResult | null> {
    const answers = this.#session.forms.whole(shown.item);
    if (answers === null) return Promise.resolve(null);
    return this.#made(shown.item.id, () => this.#session.formWrite(shown, answers, path), "answered", null, path);
  }

  // Whether no next question is to come of the form `step`, whose question
  // he answered as the Inbox's one row, `held` being what the session holds
  // of it: the session submits its review for him, or has (stream/submits.ts),
  // hera submitted it herself as she took his answer (an answer by `policy`,
  // executors/ownsubmit.py), or STEP_WAIT_MS have passed since his press.
  // The pane's wait for it ends then, and the page has the pane again.
  #stepOver(step: { id: string; at: number }, held: Item | null): boolean {
    if (this.#deps.now() - step.at >= STEP_WAIT_MS) return true;
    if (this.#session.autoSubmits(step.id) || this.#session.stream.submits.some((item) => item.id === step.id)) return true;
    return held !== null && held.stream === null && held.answer?.by === "policy";
  }

  // The pane's wait for a lone form's next question is over (`#stepCleared`),
  // and its timer with it.
  #endStepWait(): void {
    this.#stepCleared = null;
    if (this.#stepTimer !== null) this.#deps.clearTimeout(this.#stepTimer.id);
    this.#stepTimer = null;
  }

  // Whether the item `id`, the one he last wrote on here, stands in the
  // stream as he answered it: hera serves it under the digest of the version
  // this screen showed of it, which is kept for as long as it is the item he
  // last wrote on (`keepOnly`). So it is the question he answered, given
  // back, a write hera refused or let go of; under another digest it is
  // another question, a form's next step among them, and an arrival like any
  // (`refresh`).
  #givenBack(id: string): boolean {
    const answered = this.#copies.versionOf(id), held = this.#session.stored(id);
    return answered !== null && held !== null && sameServedDigest(answered.item, held);
  }

  // The copy the device holds of the question that `notice` is about, where
  // it is the notice of an answer that was not delivered (C8.21; J90): the
  // session's own snapshot where it has the text, else the question read
  // whole, once for a showing of the notice and only while hera is heard
  // (`mayRead`). Null for any other item, until the read
  // comes, and where it brought nothing: the notice's own line is then all
  // the bar has, and it names the answer by its key.
  #aboutOf(notice: Item, mayRead: boolean): Item | null {
    const named = notice.kind === "notice" && notice.notice_action === "undelivered" ? notice.about : null;
    if (named === null) return null;
    const stored = this.#session.stored(named.item_id);
    if (stored !== null && !stored.withheld) return stored;
    if (this.#about?.id === named.item_id) return this.#about.item;
    if (!mayRead) return null;
    const asked: { id: string; item: Item | null } = { id: named.item_id, item: null };
    this.#about = asked;
    void this.#session.whole(named.item_id).then((read) => {
      if (this.#closed || this.#about !== asked || read.item === null) return;
      this.#about = { id: asked.id, item: read.item };
      this.refresh();
    });
    return null;
  }

  // An act of the notice on screen, one of an answer that was not delivered
  // (C8.21; J90): `redeliver`, Try again, or `reanswer`, Answer differently.
  // Nothing is held and nothing is undone: hera's 200 closes the notice, and
  // the screen goes on from it then, as after any act of John's that closes
  // an item (J104), where the notice is still the item shown; the passing
  // line says what became of the question, which is an arrival in the list
  // where it is open again (J91) and never a screen that comes by itself
  // under his next tap. A refusal's line, hera's own or the device's, is the
  // passing line too, and the notice stays. Null, with nothing sent, where
  // no such notice is on screen, while the screen's controls wait or a
  // screen covers it, and while an act is on its way.
  async redeliver(act: "redeliver" | "reanswer"): Promise<Redelivery | null> {
    const view = this.view.get(), id = view.id;
    const notice = id === null ? null : this.#session.stored(id);
    if (this.#holds() || this.#redelivering || notice === null || view.screen?.bar.type !== "notice" || view.screen.bar.undelivered === undefined) return null;
    this.#redelivering = true;
    let result: Redelivery;
    try {
      result = await this.#session.flow.redeliver(notice, act);
    } finally {
      this.#redelivering = false;
    }
    if (this.#closed) return result;
    // A session's own question comes back by itself once the tries have ended (CC-167), and its notice then goes; an
    // act of the notice made before it went is refused, the question being undelivered no more. Where the question
    // stands open in the list again, its answer still the one that was not delivered, the line says where it is,
    // as after Answer differently, in place of the refusal's: the question came back, and nothing went wrong.
    const aboutId = notice.about?.item_id ?? null, about = aboutId === null ? null : this.#session.stored(aboutId);
    const cameBack = result.type === "refused" && about !== null && notDelivered(about) !== null;
    this.#session.line.set(cameBack ? openAgain : result.type === "refused" ? result.line : act === "reanswer" ? openAgain : tryingAgain);
    if (result.type === "done" && id !== null) {
      this.#passOn(id);
      this.refresh();
    }
    return result;
  }

  // Whether the model takes no write John starts on the item's own screen, by
  // a tap, a key or a control of the bar's: while a screen pushed over the
  // item covers it, and while its controls wait.
  #holds(): boolean {
    return this.#covered || this.#waiting();
  }

  // The time of the sync that ended on what the stream shows, without which
  // an empty stream is not known to be clear (`ItemView.ended`); null while
  // none has: while the session's `synced` is false, as from a resync that
  // replaced or emptied the cache until the next sync reaches hera's head,
  // and while no sync's time is known. The stream's own screen takes the two
  // for its line of a clear stream (streamScreen of stream/screen.ts).
  #syncedMs(): number | null {
    return this.#session.synced.get() ? this.#deps.lastSyncedMs() : null;
  }

  // Whether the controls that start a write wait now: what can be answered
  // changed less than SETTLE_MS ago by the page's clock. A clock that reads
  // before the change was set back: the wait begins anew from what it reads
  // now, so that it never lasts longer than its time.
  //
  // And the answers of an item whose host is back, drawn by themselves in
  // the place hera's line stood in (`refresh`), wait REST_MS from their
  // drawing, the list's time for a row that came under a pointer at rest by
  // another hand (stream/stillness.ts): a press 300 ms later was aimed
  // before he could have read them (the browser run of 2026-12-03: a press
  // at rest 292 ms after buttons were drawn by themselves answered; the
  // lead's ruling of that day).
  #waiting(): boolean {
    const now = this.#deps.now();
    if (now < this.#changedAt) this.#changedAt = now;
    const cameBack = this.#cameBack;
    if (cameBack !== null && (cameBack.id !== this.#pager.current || now - cameBack.at >= REST_MS)) this.#cameBack = null;
    else if (cameBack !== null && now < cameBack.at) cameBack.at = now;
    return now - this.#changedAt < SETTLE_MS || this.#cameBack !== null;
  }

  // A tap or a click on the labelled button of the option `key` (S6.7): it
  // answers the version on screen, by the path `screen`, a risky or protected
  // item's too, under the hold. Null, with nothing sent, when the bar on
  // screen offers no such option, enabled, while the screen's controls
  // wait, while a screen pushed over the item covers it, and while the
  // box of his words or the bridge's editor stands in the bar's place
  // (`openCustom`, `openEditor`). `clicks` is the click's count as the
  // browser gives it (the event's `detail`): a later click of a double click
  // answers no question of a form that the screen asks itself (`#oneClick`).
  tapOption(key: string, clicks: number = 1): Promise<FlowResult | null> {
    const bar = this.view.get().screen?.bar;
    if (this.#holds() || this.view.get().opened !== null || bar === undefined || bar.type !== "options" || bar.several === true
      || !(bar.moreSheet ?? bar.buttons).some((button) => button.key === key && button.enabled))
      return Promise.resolve(null);
    // On a form that the screen asks itself: the question's answer is kept and the next shows, with nothing sent; the answer to the last
    // question without one sends the form whole (J255).
    const form = this.#formNow();
    if (form === null) return this.#answer(key, "screen");
    if (!this.#oneClick(form, clicks)) return Promise.resolve(null);
    return this.#keep(form, { choice: key }, "screen") ?? Promise.resolve(null);
  }

  // A press on the box of the option `key` of a question that takes several (item/several.ts; CC-179, J202): the box is
  // checked where it was not, and not where it was, and nothing is sent. False, with no box changed, where the bar on screen
  // takes no boxes or offers no such option, enabled, and while a screen pushed over the item covers it. A box takes a press
  // while the screen's other controls wait their settle time: it writes nothing, and what it changed stands to be read
  // before Submit, which waits as every control that sends does.
  toggleOption(key: string): boolean {
    const screen = this.view.get().screen;
    if (this.#closed || this.#covered || screen === null || screen.bar.type !== "options" || screen.bar.several !== true) return false;
    if (!screen.bar.buttons.some((button) => button.key === key && button.enabled)) return false;
    // But on a question of a form that the screen asks itself, which comes at his own tap where the question before it stood, a box waits its
    // settle time as every control does: the second tap of a double tap checks nothing of the question that came.
    if (this.view.get().whole !== null && this.#waiting()) return false;
    return this.#session.checks.toggle(screen.item, key);
  }

  // Submit, on a question that takes several: the options checked are sent as one answer, by `path`, against the version on
  // screen, under the hold; the screen then goes on as from any answer. Null, with nothing sent, where the bar on screen
  // takes no boxes, with no box checked, while the screen's controls wait, and while a screen pushed over the item covers it.
  // `clicks` is the press's count, as `tapOption` takes it: a later click of a double click submits no question of a form that
  // the screen asks itself (`#oneClick`).
  submitChecked(path: AnswerPath = "screen", clicks: number = 1): Promise<FlowResult | null> {
    const screen = this.view.get().screen;
    if (this.#holds() || screen === null || screen.bar.type !== "options" || screen.bar.several !== true) return Promise.resolve(null);
    const form = this.#formNow();
    // By the keyboard's send key a risky or protected question is not sent: its Submit is his deliberate press on the screen (S6.7). A question
    // of a form that the screen asks itself is another matter: its Next sends nothing, whatever its risk. But the question whose answer sends
    // the form (J255) is sent by that key only where every question the form answers is routine, as any answer by a key is.
    if (path === "keyboard" && (form === null ? screen.bar.armed : form.sends && riskOfAnswers(form.shown.item) !== "routine")) return Promise.resolve(null);
    const keys = this.#session.checks.checked(screen.item);
    if (keys.length === 0) return Promise.resolve(null);
    if (form === null) return this.#answer(severalKey(keys), path, keys);
    if (!this.#oneClick(form, clicks)) return Promise.resolve(null);
    return this.#keep(form, { choices: keys }, path === "keyboard" ? "keyboard" : "screen") ?? Promise.resolve(null);
  }

  // What a press on More options opens (S6.4): the sheet of every option,
  // which lists the buttons given here, the bar's as it stands at the press.
  // Null, and nothing opens, where the bar on screen offers no such sheet,
  // having four options or fewer or none to tap, while the screen's controls
  // wait, and while a screen pushed over the item covers it. The sheet comes
  // under the finger that pressed: under 700 it stands at the window's foot,
  // over the button. So a press that opens it begins the wait anew, as a
  // change of what can be answered does: every option waits for the settle
  // time from the sheet's opening, in the sheet and on the bar, and the
  // second tap of a double tap on More options answers nothing. A tap in the
  // sheet is `tapOption`'s to answer.
  moreOptions(): OptionButton[] | null {
    const bar = this.view.get().screen?.bar;
    if (this.#closed || this.#holds() || bar === undefined || bar.type !== "options" || bar.moreSheet === null) return null;
    this.#changedAt = this.#deps.now();
    this.refresh();
    return bar.moreSheet;
  }

  // A press on `Submit custom response` (CC-226; John's word of 2026-12-21:
  // "Only if I select the "Submit custom response" button should I then
  // receive a text box in which to give that response and submit it."), a
  // control of the bar of a question of Pi's question bridge that one tap
  // answers and that allows his typed words (the bar's `custom`;
  // item/bridgeAsks.ts): the screen draws the box of his words and its Send
  // in the bar's place (`ItemView.opened`, `custom`) for as long as it
  // shows the item, and nothing is sent. Send is `sendCustom`. And a press
  // on `Answer with a note` (the bar's `note`), on one that allows a note
  // beside its choice: the bridge's editor in the bar's place (`note`),
  // whose Send is `submitDirect`. While either stands, no option of the
  // bar, which is not drawn, answers by a tap or a key, nor stays armed.
  // Unlike the press that opens the sheet of every option (`moreOptions`),
  // neither begins a wait: nothing in either answers at a press, so the
  // second tap of a double tap sends nothing, and a field takes his words
  // at once. False, and nothing changes, where the bar on screen offers no
  // such control, while the screen's controls wait, while a screen pushed
  // over the item covers it, and where one stands already.
  openCustom(): boolean {
    return this.#open("custom");
  }

  openEditor(): boolean {
    return this.#open("note");
  }

  #open(what: "custom" | "note"): boolean {
    const view = this.view.get(), bar = view.screen?.bar;
    if (this.#closed || this.#holds() || view.id === null || view.opened !== null || bar === undefined || bar.type !== "options" || bar[what] !== true) return false;
    this.#opened = { id: view.id, what, at: view.whole?.question ?? null };
    this.#armed = null;
    this.refresh();
    return true;
  }

  // What he has entered of the question of Pi's question bridge on screen and not sent, in the box of his words or in the bridge's editor, in the
  // shape it is sent in: the session keeps it (`FormAnswers.entered`), so that it outlives the drawing that he entered it in, and both draw it from
  // here (CC-236). Of a series, which the screen asks a question at a time, what he has entered of the question on screen (CC-246). Null for
  // nothing entered, and on any other item.
  entered(): readonly DirectAnswer[] | null {
    const { shown, whole } = this.view.get();
    return shown === null ? null : this.#session.forms.entered(shown.item, whole?.question);
  }

  // He changed it to `answers`; null, his Clear in the editor, lets go of it.
  enter(answers: readonly DirectAnswer[] | null): void {
    const { shown, whole } = this.view.get();
    if (!this.#closed && shown !== null) this.#session.forms.enter(shown.item, answers, whole?.question);
  }

  // Cancel, under the box of his words or the note's editor (CC-226, its second round): the answer bar comes back in
  // their place, its options and every control after them, and nothing is sent; what he had entered goes with it. The bar
  // comes under the finger that pressed, as the sheet of every option does (`moreOptions`), so the wait begins anew:
  // the second tap of a double tap on Cancel answers nothing (its third round). False, and nothing changes, where
  // neither stands.
  cancelOpened(): boolean {
    if (!this.shutOpened()) return false;
    this.enter(null);
    return true;
  }

  // Escape, under either (CC-236): the bar comes back as at Cancel, but what he had entered is kept, for the next time he opens it on this item. Until
  // then Escape there was the screen's Back, and took his words with it. False, and nothing changes, where neither stands, and for the box of a
  // question that only his words answer, which he did not open and under which there is no bar.
  shutOpened(): boolean {
    if (this.#closed || this.#opened === null || this.view.get().opened === null) return false;
    this.#opened = null;
    this.#changedAt = this.#deps.now();
    this.refresh();
    return true;
  }

  // Send, under the box of his words (`openCustom`): his words alone, `{text}`, the answer of a question of the bridge that allows them
  // (its `allowFreeform`; `_resolved` takes either a choice or words), as the editor's whole answer of the version on screen, sent at
  // once under the hold and its Undo, the screen going on as from any answer (`submitDirect`; J255). Null, with nothing sent, where no
  // such box stands, and where the words are none the question takes (`fitsDirect`: empty, padded, too long, or holding a control).
  // On a question of a series that the screen asks itself they are that question's answer, as the item it draws says it, and the series
  // goes on (`submitDirect`; CC-246). And on a question that takes several, the boxes he had checked before he opened the box go with his
  // words, as the bridge takes them: nothing he checked is dropped unsaid. `clicks` is the press's count, as `submitDirect` takes it.
  sendCustom(text: string, clicks: number = 1): Promise<FlowResult | null> {
    const view = this.view.get(), screen = view.screen, direct = screen?.item.direct;
    const boxes = screen?.bar.type === "options" && screen.bar.several === true ? this.#session.checks.checked(screen.item) : [];
    const answer: DirectAnswer = boxes.length === 0 ? { text } : { choices: [...boxes], text };
    if (view.opened !== "custom" || view.shown === null || direct === undefined || !fitsDirect(direct, [answer])) return Promise.resolve(null);
    return this.submitDirect(view.shown, [answer], clicks);
  }

  // A press on `Skip this question` (the bar's `skips`; CC-226), on a question of the bridge that allows a skip: it is answered skipped,
  // `{skip: true}`, at once, as the editor's whole answer of the version on screen under the hold and its Undo, or as that question's answer
  // of a series (`submitDirect`). Null, with nothing sent, where the bar on screen offers no such control, while the box of his words or the
  // editor that he opened stands in its place, and while the screen's controls wait or a screen covers it. `clicks` is the press's count, as
  // `submitDirect` takes it.
  skipQuestion(clicks: number = 1): Promise<FlowResult | null> {
    const view = this.view.get(), bar = view.screen?.bar;
    if (this.#holds() || view.shown === null || this.#opened !== null || bar === undefined || bar.type !== "options" || bar.skips !== true) return Promise.resolve(null);
    return this.submitDirect(view.shown, [{ skip: true }], clicks);
  }

  // A digit, Y or N, or Return (section 8; S6.7), on the screen as it is
  // drawn. The option the key picks (optionFor) is answered at once on a
  // routine item, by the path `keyboard`; on a risky or protected one it is
  // armed, in place of any armed before, and nothing is sent. `confirm`
  // answers the option armed, while the screen still offers it. Null for a
  // key that arms, and for one that does nothing here: while the screen's
  // controls wait, while a screen pushed over the item covers it, and while
  // the box of his words or the bridge's editor stands in the bar's place
  // (`openCustom`, `openEditor`), whose own controls take his presses, no
  // key does anything, and none arms.
  key(action: KeyAction): Promise<FlowResult | null> {
    const view = this.view.get(), screen = view.screen;
    if (screen === null || this.#holds() || view.opened !== null) return Promise.resolve(null);
    if (action.type === "confirm") return view.armedKey === null ? Promise.resolve(null) : this.#answer(view.armedKey, "keyboard");
    const option = optionFor(action, screen);
    if (option === null) return Promise.resolve(null);
    // On a question that takes several, an option's digit checks its box, or clears it, and sends nothing, whatever the item's risk.
    if (screen.bar.type === "options" && screen.bar.several === true) {
      this.toggleOption(option.key);
      return Promise.resolve(null);
    }
    // On a question of a form that the screen asks itself a key chooses its answer whatever the question's risk: nothing is sent, and nothing
    // is armed. But on the question whose answer sends the form (J255) the key sends it, by the keyboard's path, only where every question the
    // form answers is routine; on any other form it does nothing, and the form is sent by his press on the screen alone (S6.7).
    const form = this.#formNow();
    if (form !== null) {
      if (form.sends && riskOfAnswers(form.shown.item) !== "routine") return Promise.resolve(null);
      return this.#keep(form, { choice: option.key }, "keyboard") ?? Promise.resolve(null);
    }
    if (screen.bar.type === "options" && screen.bar.armed) {
      this.#armed = { itemId: screen.item.id, key: option.key };
      this.refresh();
      return Promise.resolve(null);
    }
    return this.#answer(option.key, "keyboard");
  }

  // Lets the armed answer go (S6.7), as Escape does before it leaves the
  // item: the screen then shows no option armed, nothing was sent, and
  // Return confirms nothing. It says whether an answer was armed on the
  // screen as drawn; false for a model whose screen has gone.
  disarm(): boolean {
    if (this.#closed || this.view.get().armedKey === null) return false;
    this.#armed = null;
    this.refresh();
    return true;
  }

  // John took the version the item changed to, under the bar's changed line
  // (S6.8): it is the version on screen from now on. An answer armed on the
  // one before it is let go.
  takeNewVersion(): void {
    const id = this.#pager.current;
    const item = id === null ? null : this.#itemOf(id);
    if (item === null) return;
    this.#copies.takeNewVersion(item);
    this.#armed = null;
    this.refresh();
  }

  // Next, of the bar of a notice and of an item that closed while John read
  // it (S6.8, S8.3), and what a chat goes on by (`goOnFrom`), by the first
  // that applies:
  //
  // - from an item he has a write out to, on its way or queued, and from
  //   one that left the stream: the pass goes on (`#goOn`);
  // - on a notice: it is marked read, which takes the screen on at that
  //   press (`markRead`), unless the screen's controls wait;
  // - from any other item, still in the stream with nothing of his out: a
  //   skip.
  next(): void {
    this.#next(true);
  }

  // `next`, in the turn of a press of his (`pressed`) or by hera's word some time after it (`goOnFrom`).
  #next(pressed: boolean): void {
    const id = this.#pager.current;
    if (id === null) return;
    if (this.#acted(id) !== null) this.#goOn(id, true, pressed);
    else if (this.view.get().screen?.bar.type === "notice") void this.markRead(false);
    else this.#skip(id);
  }

  // Goes on from the item `id`, as `next` does, where it is still the one
  // shown: what the screen of a chat asks once John has left the chat, by
  // which time the model may have gone on from it already (`#takenElsewhere`).
  // With `late`, the chat's screen asks it once hera has answered a write of
  // his, its Send and next, and not in the turn of his press: a pass that
  // ends there ended by no press of his at that moment (`view.unasked`).
  goOnFrom(id: string, late: boolean = false): void {
    if (this.#pager.current === id) this.#next(!late);
  }

  // The down chevron, or J: the item stays unread, skipped for the rest of
  // the pass (S5.7). From an item he has a write out to, and from one that
  // left the stream, there is nothing to skip: the pass goes on.
  skip(): void {
    const id = this.#pager.current;
    if (id === null) return;
    if (this.#acted(id) !== null) this.#goOn(id, false);
    else this.#skip(id);
  }

  // What stands between the item `id` and an answer of John's: `out` while a
  // write of his to it is on its way or queued, `gone` for one that is out
  // of the stream otherwise or that the session does not hold, and null for
  // an item in the stream with nothing of his out.
  #acted(id: string): "out" | "gone" | null {
    const local = this.#session.local.get();
    if (this.#writing.has(id) || local.sending.has(id) || local.queued.has(id)) return "out";
    const stored = this.#session.stored(id);
    return stored === null || stored.stream === null ? "gone" : null;
  }

  // The pass goes on from `id`, the item shown, which takes no answer now.
  // A write of his that is still being made
  // has the walk pass over its item until the stream has let go of it
  // (`#letGo`). An item whose record his write closed as answered leaves no
  // second one. With `closing`, by a Next of his and not by a chevron, the
  // screen goes to the list's top as after any act that closes an item
  // (`#onward`), and a
  // pass that ends here ended at his act (`view.closedOut`), in the turn of
  // his press unless `pressed` says otherwise (`view.unasked`). By a
  // chevron or J it goes to the row under (the pager's `under`).
  #goOn(id: string, closing: boolean, pressed: boolean = true): void {
    if (this.#writing.has(id)) {
      this.#pager.leave(id);
      this.#left.add(id);
    }
    if (this.#answered !== id) this.#close(id, "left");
    if (closing) this.#onward(this.#walk(), pressed);
    else this.#pager.under(this.#walk());
    this.refresh();
  }

  // The screen goes on from the item shown, which an act of John's has
  // closed (J104): to the first row of the list, as the walk `walk` has it,
  // that he has not set aside in this pass, the pass starting again where
  // every row left is set aside (J223; the pager's `onward`); and where no
  // row is left the pass ends, at his act. `pressed` says that this is the
  // turn of his press on this screen, and not hera's word on it some time
  // after, nor a write made elsewhere on the page (`view.unasked`).
  #onward(walk: Walk, pressed: boolean = false): void {
    this.#pager.onward(walk);
    if (this.#pager.current === null) {
      this.#closedOut = true;
      this.#pressed = pressed;
    }
  }

  // Whether a write made elsewhere on the page has the item `id`, the one
  // shown (J104: "an answer from a row of the list changes nothing in the
  // pane unless the pane shows that very item; then the pane advances the
  // same way"): the device's own mark is on it, on its way or queued, since
  // it was drawn free of one, and no write of this screen's that keeps the
  // item where it is made that mark, a sheet's Send or a held
  // Chat about this. A write of this screen's that closes its item has gone
  // on from it at the press, and finds another item shown.
  #takenElsewhere(id: string): boolean {
    if (this.#free !== id || this.#writing.has(id) || this.#stood === id || this.#chatting === id || this.#answered === id) return false;
    const marks = this.#session.flow.marks.get();
    return marks.sending.has(id) || marks.queued.has(id);
  }

  // Lets go of each item he closed here that the walk needs to pass over no
  // more (`#left`): the flow has made the write, and the stream no longer
  // has the item or the device's own mark is on it, either of which keeps
  // it out of the walk. Until then the walk passes over it by the pager's
  // own word, so that no drawing between the flow's answer and hera's next
  // word of the item finds it in the stream.
  #letGo(): void {
    if (this.#left.size === 0) return;
    const marks = this.#session.flow.marks.get();
    for (const id of [...this.#left]) {
      if (this.#writing.has(id)) continue;
      const stored = this.#session.stored(id);
      if (stored !== null && stored.stream !== null && !marks.sending.has(id) && !marks.queued.has(id)) continue;
      this.#left.delete(id);
      this.#pager.settled(id);
    }
  }

  // The item `id`, the one shown, is skipped for the rest of the pass, and
  // the row under it shows. Where it was the last row not set aside, the
  // pass starts again and goes on down the list (J223; the pager's `under`),
  // which comes to that item itself where it is the one row left: so an
  // answer a key armed on it is let go here, as it went with the item when
  // the screen showed another, and Return sends nothing of an item he set
  // aside. Such a press moved nothing: the item stays open in the time log,
  // and no record says that he skipped it.
  #skip(id: string): void {
    this.#armed = null;
    this.#pager.skip();
    this.#pager.under(this.#walk());
    if (this.#pager.current !== id) this.#close(id, "skipped");
    this.refresh();
  }

  // The up chevron, or K: the item before this one, which takes no pass; after the pass has ended, the stream's last (S6.10).
  previous(): void {
    const target = this.#pager.previous(this.#walk());
    if (target === null) return;
    this.#close(this.#pager.current, "left");
    this.#pager.show(target);
    this.refresh();
  }

  // Mark read, or Not a question with `noise` (S6.10), on the item shown
  // while it is in the stream: the pass goes on as after an answer, and a
  // question marked read is noted in the pass, whose line counts the askers
  // that still wait (S4.7). Null when there is no such item on screen, while
  // the screen's controls wait, and while a screen pushed over the item covers
  // it.
  markRead(noise: boolean): Promise<FlowResult | null> {
    const id = this.#pager.current;
    const version = id === null ? null : this.#copies.versionOf(id);
    const stored = id === null ? null : this.#session.stored(id);
    if (this.#holds() || id === null || version === null || stored === null || stored.stream === null) return Promise.resolve(null);
    return this.#made(id, () => this.#session.flow.write(noise ? { type: "noise" } : { type: "read" }, version), "read", null, null);
  }

  // Flag (J272), on the item shown where its session can be flagged from it
  // (`offersFlag`): that session is John's to deal with at the computer, and
  // the pass goes on as after a Mark read, to the list's top row, which is
  // none of that session's, since every one of them leaves the list at the
  // press. Null where the item offers none, while the screen's controls wait,
  // and while a screen pushed over the item covers it.
  flag(): Promise<FlowResult | null> {
    const id = this.#pager.current;
    const version = id === null ? null : this.#copies.versionOf(id);
    const stored = id === null ? null : this.#session.stored(id);
    if (this.#holds() || id === null || version === null || stored === null || !offersFlag(stored, this.#session.local.get())) return Promise.resolve(null);
    return this.#made(id, () => this.#session.flow.write({ type: "flag", item: version.item }, null), "left", null, null);
  }

  // A steward question's More (S6.4), where the bar on screen enables it,
  // the screen's controls do not wait and nothing covers the item. It answers
  // nothing, and leaves the item where it is, its control live: so a second
  // press while the first More of the item is on its way or in its hold is
  // the flow's to refuse, with the first one's line and nothing sent
  // (`AnswerFlow.write`), and one Undo is the whole of a More.
  more(): Promise<FlowResult | null> {
    const view = this.view.get(), bar = view.screen?.bar;
    const version = view.id === null ? null : this.#copies.versionOf(view.id);
    if (this.#holds() || bar === undefined || version === null || (bar.type !== "options" && bar.type !== "stewardNotReady") || bar.more?.enabled !== true)
      return Promise.resolve(null);
    return this.#session.flow.write({ type: "more" }, version);
  }

  // A steward question's Drop, once John has confirmed it (S6.9): bound to
  // the version on screen, as an answer is, and the pass goes on at the
  // press, as after an answer (J104). The flow marks the question from the
  // press, so that its row leaves the list too, while hera keeps it in the
  // stream through the Drop's hold: the pass passes over it meanwhile, and
  // the time log closes it as left. Null when the item on screen offers
  // none.
  drop(): Promise<FlowResult | null> {
    const shown = this.view.get().shown;
    if (shown === null || shown.item.source !== "steward" || shown.item.escapes.drop?.enabled !== true) return Promise.resolve(null);
    return this.#made(shown.item.id, () => this.#session.flow.write({ type: "drop" }, shown), "left", null, null);
  }

  // Chat about this (S6.9; chatAction's `heldChat`): a held Chat on the
  // version on screen, with nothing typed, which leaves the item where it
  // is. hera's 202 names the session's chat (`chatId`), which the screen
  // pushes. Where the result is refused or uncertain, its line shows on the
  // session's passing line, since the flow leaves the line of a write that
  // carries no sheet's text to the screen that asked; unless the flow's strip
  // reads that line already, so that it shows once. Null, with nothing sent,
  // while the screen shows no version, for a version whose Chat is not Chat
  // about this, while the screen's controls wait, and while a screen pushed
  // over the item covers it.
  async chatAboutThis(): Promise<HeldChat | null> {
    const shown = this.view.get().shown;
    if (this.#holds() || shown === null || chatAction(shown.item) !== "heldChat") return null;
    // The mark the flow puts on the item for this write is the screen's own: the item stays where it is, under its chat.
    this.#chatting = shown.item.id;
    this.#free = null;
    let held: HeldChat;
    try {
      held = await this.#session.flow.heldChat(shown, null, false);
      if (held.result.type === "held" && !this.#closed && this.#pager.current === shown.item.id) this.#answered = shown.item.id;
    } finally {
      this.#chatting = null;
    }
    const result = held.result;
    if ((result.type === "refused" || result.type === "uncertain") && this.#session.flow.strip.get()?.text !== result.line) this.#session.line.set(result.line);
    if (result.type === "held" && !this.#closed) await this.#closeAnswered(shown.item.id);
    return held;
  }

  // The Send of a steward's letter sheet (S6.4, C3.3): `shown`, the version
  // the sheet read at the tap, is answered with the letter `key` and
  // `condition`, null for none, by the path `screen`, as an option's button
  // answers. Unlike that button's answer it is made while the item stays on
  // screen, its clock stopped: hera's refusal, and the device's own, leave
  // the item, the sheet over it and its record as they are, for the sheet to
  // show the line. Once the flow has taken the answer, held, queued or
  // uncertain, the time log closes the item as answered with the letter, and
  // the pass goes on (`#passOn`). Where John moved on, or the screen went,
  // while the Send was out, the item's record waited for it (`#close`): it is
  // closed then with what the Send came to, as answered, or as left for a
  // refusal, and nothing moves. Null, with nothing sent, unless `shown` is
  // the very version on screen.
  //
  // The item is the one he acted on from the press, as an option's tap makes
  // it (`#made`) and a text sheet's Send (`sheetSending`): the flow marks the
  // item as its call begins, and the drawing that mark brings keeps the bar
  // he pressed on in its place, under the line of the Send. Left until the
  // flow had answered, that drawing laid the panel out without its bar, its
  // options listed above it, for as long as hera took. A refusal takes it
  // back, and the item is his to answer as before, under the sheet.
  async answerWithCondition(shown: Shown<Item>, key: string, condition: string | null): Promise<FlowResult | null> {
    const id = this.#pager.current;
    if (this.#closed || id === null || this.view.get().shown !== shown || shown.item.id !== id) return null;
    this.#armed = null;
    this.#session.timing.leftScreen(id);
    this.#writing.add(id);
    this.#stood = id;
    this.#free = null;
    // The flow marks the item as its call begins: the drawing made here reads that mark already.
    const answering = this.#session.flow.answer(shown, key, condition, "screen");
    this.refresh();
    const result = await answering;
    this.#writing.delete(id);
    const refused = result.type === "refused", stayed = !this.#closed && this.#pager.current === id;
    // A refusal lets the walk take an item he went on from again at once; any other end leaves that to the stream (`#letGo`).
    if (refused && this.#left.delete(id)) this.#pager.settled(id);
    // A refused Send that finds the item still on screen leaves its record open, and its clock runs on with the next drawing.
    if (!refused || !stayed) await this.#session.timing.closed(id, "answered", key, "screen", refused).catch(() => undefined);
    if (!refused) {
      this.#written = id;
      if (!this.#closed) this.#passOn(id);
    } else if (this.#stood === id) this.#stood = null;
    this.refresh();
    return result;
  }

  // A text sheet opened on the item `itemId` has ended (S6.9): `sent` once
  // hera holds its Reply or its No, then chat, whose chat is `chatId`, null
  // for a Reply; `uncertain` where the device cannot tell what hera holds.
  // A held write on the item shown closes it in the time log as answered,
  // with neither key nor path. A Reply, with no chat to open, goes on from
  // the item, as after an answer (`#passOn`); a No, then chat's chat is the
  // screen's to push over the item, which stays beneath it, the one he acted
  // on. An uncertain end is no answer the log can count; nothing is done for
  // it, nor for an item that is no longer the one shown.
  sheetEnded(itemId: string, ended: "sent" | "uncertain", chatId: string | null): void {
    if (ended !== "sent") return this.sheetUnsent(itemId);
    if (this.#sheetOut === itemId) this.#sheetOut = null;
    if (this.#closed || itemId !== this.#pager.current) return;
    this.#written = itemId;
    void this.#closeAnswered(itemId);
    if (chatId === null) this.#passOn(itemId);
    else this.#stood = itemId;
    this.refresh();
  }

  // A text sheet's Send was pressed on the item `itemId`, and the sheet sends
  // (John's word of 2026-12-02: the page flickers as he presses its
  // buttons). The item is the one he acted on from the press, as an option's
  // tap makes it (`#made`), and not only once hera has answered: the flow
  // marks the item as its call begins, and the drawing that mark brings
  // then keeps the bar he pressed on in its place, under the line of the
  // Send. Left until hera's answer, that drawing laid the panel out without
  // its bar, its options listed above it and all under them moved, for as
  // long as hera took, and the answer laid it out again. The screen says so
  // before the sheet sends, and says what the Send came to (`sheetEnded`,
  // `sheetUnsent`). Nothing for an item that is not the one shown.
  sheetSending(itemId: string): void {
    if (this.#closed || itemId !== this.#pager.current) return;
    this.#sheetOut = itemId;
    this.#stood = itemId;
    this.#free = null;
  }

  // The Send that `sheetSending` told of came to nothing hera holds: refused,
  // with the sheet open on its line, never sent, or ended with the device
  // unable to tell. The item is no longer the one he acted on by that Send,
  // and the screen is drawn as it stands.
  sheetUnsent(itemId: string): void {
    if (this.#sheetOut !== itemId) return;
    this.#sheetOut = null;
    if (this.#closed || this.#stood !== itemId) return;
    this.#stood = null;
    this.refresh();
  }

  // Undo, the strip's or Z (S6.6). An Undo that took effect, or that waits
  // for hera's word, brings the pass back to the item of the write once the
  // stream has it again, unless John moves first: the item the strip names
  // while it offers Undo, else the one he last left with a write here. Only
  // to an item this screen went on from (J104 and J91, the coordinator's
  // ruling of 2026-12-02: "the pane he is reading must not be taken from him
  // by an Undo pressed for a different item"): the Undo of a write made
  // elsewhere on the page, as from a row of the list beside it, on an item
  // this screen did not show, puts that item back in the list where it
  // stood and moves nothing here. A chat's write is another screen's to
  // come back from.
  async undo(): Promise<UndoOutcome> {
    const strip = this.#session.flow.strip.get();
    const target = strip !== null && strip.undoable ? strip.target : this.#written;
    let outcome: UndoOutcome;
    this.#undoing = true;
    try {
      outcome = await this.#session.flow.undo();
    } finally {
      this.#undoing = false;
    }
    if (this.#closed || target === null || (outcome.type !== "undone" && outcome.type !== "waiting")) return outcome;
    // The item whose held chat is undone is on screen to be answered again: it is timed again.
    if (target === this.#answered) this.#answered = null;
    // Whether this screen went on from the item of the write: the pass comes back to no other. Nor to a form whose
    // review the session submitted by itself (`#submittedForHim`): the write undone is then that submit, of a review
    // he never saw on this screen, and the review is a row of the list from now, with its button. Until
    // 2026-12-03's browser run the pane came back to the form's last question, long answered, under `Changed`.
    const mine = (target === this.#written || this.#left.has(target)) && !this.#submittedForHim(target);
    // The walk takes an item he went on from again as the stream gives it.
    if (this.#left.delete(target)) this.#pager.settled(target);
    // And the item he acted on is his to answer again where it stands: from the drawing in which it is, and not from this one. hera's cancelling of the hold
    // is heard here before the item comes back to the stream, a moment apart, and a drawing between the two would lay the panel out without the bar it
    // kept, on the line of the answer that is no more, and the next would lay it out again (`refresh` lets go of it).
    if (target === this.#stood) this.#undone = target;
    const item = this.#session.stored(target);
    if (mine && item !== null && item.kind !== "chat") this.#pager.returnTo(target);
    this.refresh();
    return outcome;
  }

  // Whether the write of the form `id` that an Undo takes is the submit the
  // session made of its review by itself (stream/submits.ts), and not a write
  // of his on this screen. The session says that it submitted the review of
  // that form lately, and remembers so for a minute; within that time he may
  // open the review, which came back as a row, and submit it himself, and
  // the Undo of that is his own write's, which brings him back to it (S6.6;
  // the review of J223's change, F4). The two are told apart by what this
  // screen last showed of the form: the session submits a review this
  // screen never showed, so the version kept is a question of the form's, or
  // none; where it is the review itself, he pressed its button here.
  #submittedForHim(id: string): boolean {
    return this.#session.autoSubmits(id) && this.#copies.versionOf(id)?.item.form?.review !== true;
  }

  // An Undo took a write to `target`, pressed where the model's own `undo`
  // was not asked: on the screen of a chat this pass had come to, whose Undo
  // is the session's (`undoInChat`). Where this screen went on from that
  // item, the pass comes back to it once the stream has it again, as after
  // the model's own Undo (J104: "Undo brings him back to that item with its
  // options live"), whatever kind of item took its place. An Undo of any
  // other write is that screen's own to follow.
  #undoneElsewhere(target: string): void {
    if (this.#closed || this.#undoing || (target !== this.#written && !this.#left.has(target))) return;
    if (this.#left.delete(target)) this.#pager.settled(target);
    const item = this.#session.stored(target);
    if (item !== null && item.kind !== "chat" && !this.#submittedForHim(target)) this.#pager.returnTo(target);
    this.refresh();
  }

  // John's input on the screen, a press or a key: the model looks again
  // where the screen shows a Positron item whose text is not there, and what
  // the items drawn need is then asked for. On any other screen nothing is
  // drawn anew.
  touched(): void {
    if (this.view.get().screen?.bar.type === "loading") this.refresh();
  }

  // John scrolled the context of the item shown to `percent` of its length (S6.12).
  scrolled(percent: number): void {
    const id = this.#pager.current;
    if (id !== null) this.#session.timing.scrolled(id, percent);
  }

  // A screen pushed over this one covers it, the pane or a session's, or
  // covers it no more: under it the item shown stays open with its clock
  // stopped, so that a look at the pane before an answer leaves one record,
  // and takes no write of its own screen's (`#holds`).
  setCovered(covered: boolean): void {
    if (covered === this.#covered) return;
    this.#covered = covered;
    const id = this.#pager.current;
    if (covered && id !== null) this.#session.timing.leftScreen(id);
    if (!covered) this.refresh();
  }

  // The screen has gone, back to the list or elsewhere: the item shown is closed as left, and nothing moves the model afterwards.
  close(): void {
    if (this.#closed) return;
    this.#close(this.#pager.current, "left");
    this.#leftEarlier();
    this.#closed = true;
    for (const end of this.#unsubscribe) end();
    if (this.#settling !== null) this.#deps.clearTimeout(this.#settling.id);
    this.#settling = null;
    this.#dropLater();
    // No timer of the pane's wait keeps a screen that has gone, and nothing it held of an item outlives it: the copies
    // and the versions go, a Positron question's text among them, which no purge reaches here once the model hears none.
    this.#endStepWait();
    this.#copies.keepOnly([]);
  }

  // The item whose head said that an earlier answer of his did not go is on screen no more: the flow is told, and its next screen says nothing of it.
  #leftEarlier(): void {
    if (this.#earlier !== null) this.#session.flow.leftNotSent(this.#earlier);
    this.#earlier = null;
  }

  // The stream as the pass walks it now: its items in the order the list
  // last drew them (the session's `listed`), without what the flow is
  // sending or holds queued and what John has just left with a write, the
  // items of its rows, and the gateway's count of items on each unreachable
  // host.
  #walk(): Walk {
    const stream = this.#session.stream, marks = this.#session.flow.marks.get();
    return this.#pager.walk(stream.orderedIds, stream.rows, marks.sending, marks.queued, this.#session.counts?.unreachable ?? {}, this.#session.listed,
      stream.unlisted.map((item) => item.id));
  }

  // The snapshot the session holds of `id` where it is marked as superseded
  // and the whole copy is not above it; null otherwise. hera then holds a
  // later version of the item than anything here, one that could not be
  // read: the mark is the session's, set on the snapshot at its own `rev`, so
  // a copy of that `rev` would hide it (mergeDisplay), and the item would be
  // answered as the version before. A copy whose `rev` is above the
  // snapshot's was read after it, and is the item as hera holds it.
  #marked(id: string): Item | null {
    const stored = this.#session.stored(id);
    if (stored === null || !stored.superseded) return null;
    const copy = this.#copies.shown(id, null);
    return copy !== null && copy.rev > stored.rev ? null : stored;
  }

  // The item `id` as the screen shows it: the snapshot marked as superseded
  // while nothing newer is held, which needs the pane and takes no answer;
  // else the newer of the session's snapshot and the whole copy.
  #itemOf(id: string): Item | null {
    this.#heedMarks(id);
    return this.#marked(id) ?? this.#copies.shown(id, this.#session.stored(id));
  }

  // `item`, the item `id` as the screen is to show it, with the context of
  // the whole copy the model holds of it where `item` is a newer snapshot
  // (J91: nothing on screen goes and comes back by itself). A snapshot
  // carries no context, and each word hera says of an item, its hold, its
  // sending, its record, is a newer snapshot than the copy the screen read:
  // until the copy is read again, the screen would draw the item without its
  // context, and then with it again, and everything under the context would
  // move twice. So while the snapshot is shown over a copy hera served under
  // the same digest, the copy's context stays, and the copy read next
  // replaces it, with a context or with none. Where the model holds no copy,
  // as after a purge, the snapshot stands without one, as it did. Never for a
  // snapshot marked as superseded, which is not the item as hera holds it,
  // nor for a withheld one, whose text is the text cache's to give.
  //
  // And so the context of each question of a form that says all its
  // questions (C8.30): a snapshot serves none, and the copy's stays for a
  // question of the same words.
  #withItsContext(id: string, item: Item): Item {
    if (item.superseded || item.withheld || item !== this.#session.stored(id)) return item;
    const copy = this.#copies.shown(id, null);
    if (copy === null || !sameServedDigest(copy, item)) return item;
    let shown = item;
    if (copy.direct && !item.direct) shown = { ...shown, direct: copy.direct };
    if (item.context === null && copy.context !== null) shown = { ...shown, context: copy.context, context_format: copy.context_format };
    const form = item.form, questions = form?.questions ?? null, read = copy.form?.questions ?? null;
    const readOf = (at: number): string | null => {
      const one = read?.[at], asked = questions?.[at];
      return one !== undefined && asked !== undefined && one.ask === asked.ask ? one.context : null;
    };
    if (form !== null && questions !== null && questions.some((question, at) => question.context === null && readOf(at) !== null)) {
      shown = { ...shown, form: { ...form, questions: questions.map((question, at) => (question.context === null ? { ...question, context: readOf(at) } : question)) } };
      if (shown.context_format === null) shown = { ...shown, context_format: copy.context_format };
    }
    return shown;
  }

  // Lets go of the whole copy of `id` where the session has marked the item
  // as superseded since the model last looked (`marksOf`): the copy was read
  // before hera's latest word of the item, which could not be read, so it is
  // not the item as hera holds it, though its `rev` may be above the marked
  // snapshot's. Every look at a copy comes after this.
  #heedMarks(id: string): void {
    const marks = this.#session.marksOf(id);
    if (marks === (this.#heeded.get(id) ?? 0)) return;
    this.#heeded.set(id, marks);
    this.#copies.outdated(id);
  }

  // Ends the timing of `id` with what John did. A log that cannot be
  // written, as once the pairing has ended, leaves no record. An item he
  // leaves while a write he made on it without leaving it is still out, a
  // letter sheet's Send, is not closed here: its record waits for what that
  // write comes to (`answerWithCondition`).
  #close(id: string | null, outcome: TimingOutcome): void {
    if (id !== null && !this.#writing.has(id)) void this.#session.timing.closed(id, outcome, null, null).catch(() => undefined);
  }

  // Ends the timing of `id` as answered, with no option's key, once hera
  // holds a write John made on it without leaving it. While the item stays
  // on screen it is not opened again, so that it leaves one record.
  async #closeAnswered(id: string): Promise<void> {
    if (id === this.#pager.current) this.#answered = id;
    await this.#session.timing.closed(id, "answered", null, null).catch(() => undefined);
  }

  // Reads the item `id` whole where the copies need it, or its snapshot is
  // marked as superseded with no copy above it, once under what it is asked
  // under: its stored `rev` and that mark, how often the session has marked
  // it, the purges, and how often hera was heard, or Positron text allowed,
  // anew. A Positron item is not asked for while the page may hold no
  // Positron text (`holding`). A read that began before a mark of the item
  // brings nothing (the session's `whole`), and the item is asked again.
  #read(id: string, holding: boolean): void {
    this.#heedMarks(id);
    const stored = this.#session.stored(id);
    const needed = this.#copies.needsWhole(id, stored) || this.#marked(id) !== null;
    if (this.#reading.has(id) || !needed || (stored?.positron === true && !holding)) return;
    const asking = String(stored?.rev ?? "") + (stored?.superseded === true ? "s" : "") + "|" + String(this.#session.marksOf(id)) + "|" + String(this.#purges) + "|" + String(this.#heardAnew);
    if (this.#asked.get(id) === asking) return;
    this.#asked.set(id, asking);
    this.#reading.add(id);
    void this.#session.whole(id).then((read) => {
      this.#reading.delete(id);
      if (this.#closed) return;
      this.#copies.took(read.item, id, read.live);
      if (read.refused === undefined) this.#owed.delete(id);
      else {
        // hera refused the read for its rate: it is owed, and hera's line is said only for the item John is looking at, which is asked once more after hera's wait.
        this.#owed.add(id);
        if (id === this.#pager.current) {
          this.#session.line.set(read.refused);
          this.#readLater(id, read.waitS ?? null);
        }
      }
      this.refresh();
    });
  }

  // The item `id`, the one shown, whose whole read hera refused for its
  // rate, is asked once more once `waitS` seconds have passed, the wait hera
  // named with that refusal where it is one a read waits out (the session's
  // `whole`); for null, a longer wait or none, nothing is set, and the item
  // is John's next move's to read (`#owes`). By one timer of the model's,
  // and once for a showing of the item: the read it asks for may be refused
  // in its turn, and no timer follows that. When it runs, the item is asked
  // under whatever it would be asked under then, where it still needs a
  // whole read; the pass leaving the item, and the screen's going, drop it
  // (`#owes`, `close`).
  #readLater(id: string, waitS: number | null): void {
    if (waitS === null || this.#laterSet) return;
    this.#laterSet = true;
    const later: { id: unknown } = { id: null };
    later.id = this.#deps.setTimeout(() => {
      // A timer that was dropped asks nothing, whether or not the page's own could be cleared.
      if (this.#later !== later) return;
      this.#later = null;
      if (this.#pager.current !== id) return;
      this.#asked.delete(id);
      this.refresh();
    }, waitS * 1_000);
    this.#later = later;
  }

  // The item shown is asked once more by no timer set before now: the pass
  // has left it, or the screen has gone. The item the pass comes to has a
  // later read of its own to be owed.
  #dropLater(): void {
    if (this.#later !== null) this.#deps.clearTimeout(this.#later.id);
    this.#later = null;
    this.#laterSet = false;
  }

  // A whole read that hera refused for its rate does not spend the asking
  // of its item for good (the review of the item-read mend, F1): when the
  // pass comes to an item whose read is owed, among `slots`, the items
  // drawn, that item is asked once more, under whatever it would be asked
  // under now. The coming asks, and for the item that stays the one shown
  // one read more after hera's wait (`#readLater`), which the pass's leaving
  // the item drops: the item read ahead is asked by no timer, and no item a
  // third time by itself, so that a device past its rate is not asked the
  // more for it.
  #owes(slots: readonly string[]): void {
    for (const id of [...this.#owed]) if (!slots.includes(id)) this.#owed.delete(id);
    const current = this.#pager.current;
    if (current === this.#cameTo) return;
    this.#cameTo = current;
    this.#dropLater();
    if (current !== null && this.#owed.delete(current)) this.#asked.delete(current);
  }

  // Answers the version on screen with `key`, by `path`; with `several`, the keys of an answer of several, which `key` then joins. Null while the
  // screen shows no version to answer. The screen goes on at the press
  // (`#made`), from a form's question as from any other (J223, the owner's
  // word of 2026-12-14: "it holds me while it sends the answer until it
  // shows me the next question. It should always instantly show me the next
  // question"): the form's next question is a row of the list when hera
  // serves it. From 2026-12-03 ("Stay on the box") until that word a form's
  // step stood on screen until then, 4 to 6 s.
  #answer(key: string, path: AnswerPath, several?: readonly string[]): Promise<FlowResult | null> {
    const shown = this.view.get().shown;
    if (shown === null) return Promise.resolve(null);
    this.#armed = null;
    // The pane waits for a form's next question only where one is to come: after its last question comes the review,
    // which the session submits for him where it has Submit answers alone, so that the wait would keep the pane blank
    // and the fleet's summary late for nothing (the lead's decision of 2026-12-14). A review that is a row costs him
    // one press on it. `steps` counts the questions and the review (C1.2's Form).
    const form = shown.item.form;
    return this.#made(shown.item.id, () => this.#session.flow.answer(shown, key, null, path, undefined, several), "answered", key, path,
      form !== null && !form.review && form.step < form.steps - 1);
  }

  // The screen goes on from `id` where it is still the item shown, once hera
  // holds a write John made on it without leaving it, a sheet's Send or an
  // act of a notice: the walk passes over the item from now until the stream
  // has let go of it (`#letGo`), and the list's top row shows (`#onward`).
  #passOn(id: string): void {
    if (this.#pager.current !== id) return;
    this.#pager.leave(id);
    this.#left.add(id);
    this.#onward(this.#walk());
  }

  // John's write `write` on the item `id`, the one shown (J104, above): an
  // answer, a form's step among them (J223), a Mark read, a Not a question
  // and a Drop. Its clock stops at the press.
  //
  // The item leaves the screen at the press, where the flow took the press
  // (below), the pass passes over it, and the list's top row shows at once
  // (S6.5, J223). The time log closes it with
  // `outcome` once the flow has answered, or as left where hera refused.
  // hera's refusal, and an end the device cannot tell, let the walk take the
  // item again as the stream gives it, and bring the screen back to nothing:
  // the strip says why, and the item is a row of the list again (J100). A
  // refusal that finds the item still on screen leaves its record open, and
  // its clock runs on with the next drawing.
  //
  // With `step`, the answer to a form's question that is not its last: where
  // it ends the pass at this press, the pane waits for that form's next
  // question (`#stepCleared`).
  async #made(id: string, write: () => Promise<FlowResult>, outcome: TimingOutcome, key: string | null, path: AnswerPath | null, step: boolean = false): Promise<FlowResult> {
    this.#session.timing.leftScreen(id);
    this.#writing.add(id);
    this.#written = id;
    this.#free = null;
    // The flow marks the item as its call begins: the drawing made here reads that mark already.
    const making = write();
    // The screen goes on at the press where the flow took the item, a write
    // of it on its way or entering the outbox. A press that the flow refuses
    // at the tap makes no write, a risky answer while hera is not reachable
    // among them: the item is in the list still, and the screen stays on it
    // under the strip's line, the answer his to give again.
    const marks = this.#session.flow.marks.get(), taken = marks.sending.has(id) || marks.queued.has(id);
    if (taken) {
      this.#pager.leave(id);
      this.#left.add(id);
      if (this.#pager.current === id) this.#onward(this.#walk(), true);
      if (step && this.#pager.current === null) {
        this.#endStepWait();
        this.#stepCleared = { id, at: this.#deps.now() };
        const timer: { id: unknown } = { id: null };
        timer.id = this.#deps.setTimeout(() => {
          if (this.#stepTimer === timer) this.#stepTimer = null;
          this.refresh();
        }, STEP_WAIT_MS + 100);
        this.#stepTimer = timer;
      }
    }
    this.refresh();
    const result = await making;
    this.#writing.delete(id);
    const refused = result.type === "refused";
    // A write that the flow took only after the press: the screen goes on now, where the item is the one shown still.
    if (!taken && !refused && result.type !== "uncertain") this.#passOn(id);
    const stayed = !this.#closed && this.#pager.current === id;
    if ((refused || result.type === "uncertain") && this.#left.delete(id)) this.#pager.settled(id);
    if (!refused || !stayed) await this.#session.timing.closed(id, outcome, key, path, refused).catch(() => undefined);
    if (refused) {
      if (this.#answered === id) this.#answered = null;
      if (this.#stood === id) this.#stood = null;
    }
    this.refresh();
    return result;
  }
}
