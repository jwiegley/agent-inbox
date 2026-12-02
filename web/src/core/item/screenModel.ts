// The item screen as one value, and what John does on it (S5.7, S6.2 to
// S6.10, C1.6; the design, 7.6 and section 8). Of the native ItemPagerView
// this carries what is no drawing: the pass and the item shown (ItemPager),
// the whole copies and the version on screen (ItemCopies), the answer a key
// armed (S6.7), the moves, the writes and the time log. A screen draws
// `view` and calls the methods; it decides nothing.
//
// What the screen shows. The pass walks the session's stream (`#walk`), and
// the model draws two of its items: the one shown and the one the pass comes
// to next, which is read whole ahead of time so that it shows at once
// (S6.5). The item shown is the newer of the session's snapshot and the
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
// The advance (J91, and the coordinator's ruling of 2026-12-01 on the pass:
// "after his own answer the item page stays as it is, inert, with the
// receipt, and goes on only at his own Next"). Nothing John does on an item
// takes its screen away. An answer, a Mark read and a Not a question are
// made while the item stays where it is (`#made`): its bar reads where the
// write is, `Sending 1` and then the line the item settled on, the strip
// offers its Undo in the foot band, and the item is `stood`, the one he
// acted on. The pass goes on at his own Next and at nothing else (`next`),
// a control that stands in the foot band, where no option of any item can
// be (`view.next`): so the second tap of a double tap never answers the
// question that follows. Next is offered on an item he acted on once its
// bar offers no answer, on one that left the stream while he read it, and
// on a notice, whose Next marks it read and goes on in one press (S8.3). A
// write he went on from while it was out is the pass's to pass over until
// the flow has made it, and hera's refusal of it brings the pass back to
// its item, where the strip says why; a refusal that finds him on the item
// still leaves it live again where it stands. An answer given through a
// sheet stays in the same way: a steward's letter with its condition
// (`answerWithCondition`), a Reply's text and a No, then chat's
// (`sheetEnded`).
//
// A form's step (C1.2's Form, C8.18; John's word of 2026-11-30, and the
// ruling above: "the same between a form's questions"). An item that is a
// form asks one question of several at a time, and its last step is the
// review that submits them. A tap on a question's step is an answer as any
// other, under the hold with its Undo, and the screen stays on the question
// he answered (`#stepped`): once hera serves the item in its run again under
// another digest, the next question, the review, or the step its dialog was
// found at where the tap was not sent, the screen still shows what he
// answered, under the line of his answer's receipt in the answers' place,
// where any other change of an item on screen reads `Changed, show new
// version` (S6.8). His Next takes that version (`#stepping`): at once where
// hera serves it already, else when it comes, since he asked for it. The new
// step's controls wait their settle time as a new item's do. His Undo, and
// his own move to another item, end it: a step that moves afterwards moved
// by no press of his. Where the item has left the stream for good instead,
// his answer kept or the question gone, Next goes on from it as from any
// item. The review's tap is an answer as any other.
//
// A move the stream calls for is taken at each `refresh`: back to the item
// whose write he undid, once the stream has it again (S6.6), and on to an
// item that comes after the pass had ended (S5.7). The page draws no slide
// between two items, so a move that turns the pager's direction is shown at
// once, where the native pager waits one drawing for it.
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
// An idle page reads no item whole. From the purge of ten idle minutes until
// John's next input or the page's next coming to the front (the session's
// `idled`) the model asks hera for none of the items it draws, a personal
// one no more than a Positron one, as the native pager loads nothing while
// the app has idled (`mayLoad` of ItemPagerView.swift): the item shown
// stands on its snapshot, without its context, and a Positron one without
// its text. The spell's end reads each again, at once: the model hears the
// session's own sign of it (`shows` turning true), wherever on the page his
// input fell, and waits for no drawing of its screen. A click on a push
// card and the browser's Back and Forward are his return too, though the
// document hears no input of them: the root tells the session of each
// before it takes the route (ui/App.tsx), so the model made for the item he
// asked to see finds no spell standing.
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
// ago then never answers what took its place, as the native screen's slide
// gave. The press that opens the sheet of every option begins it anew too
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
import { endOfStream, openAgain, tryingAgain } from "../lines";
import type { AnswerPath } from "../net/endpoints";
import { Cell } from "../observe";
import { SETTLE_MS } from "../settle";
import type { TimingOutcome } from "../store/timing";
import { position } from "../stream/pass";
import { navigationTitle } from "../stream/row";
import type { Item } from "../wire/item";
import type { AnswerBar, OptionButton, TypeSize } from "./answerBar";
import type { FlowResult, HeldChat, Redelivery, UndoOutcome } from "./answerFlow";
import { ItemCopies } from "./copies";
import type { Shown } from "./copies";
import { chatAction } from "./escapeAction";
import { shownScreen } from "./itemScreen";
import type { ShownScreen } from "./itemScreen";
import { ItemPager } from "./pager";
import type { Walk } from "./pager";

// What the item screen draws, as one value.
export interface ItemView {
  // The item shown; null once the pass has ended.
  id: string | null;
  // The screen's own title (navigationTitle): `Positron item` for any Positron item. Empty while nothing is held of the item.
  title: string;
  // `3 of 44`: the item's place in the stream, of the gateway's unread count; null for an item out of the stream, and before any counts.
  position: string | null;
  // Whether the item shown is being read whole.
  loading: boolean;
  // The screen of the item shown; null once the pass has ended, and while nothing is held of the item.
  screen: ShownScreen | null;
  // The version on screen, which an answer, a Reply, a held Chat and a Drop carry; null with no screen, and while the item on screen is withheld.
  shown: Shown<Item> | null;
  // The key of the answer a key has armed, while the screen still offers that option to be armed (S6.7).
  armedKey: string | null;
  // The item the pass comes to next, which is read ahead of time; null when there is none.
  ahead: string | null;
  // The line the pass ended on, once it has ended (S5.7).
  endLine: string | null;
  // Whether the item on screen is a Positron item, its text fetched or not.
  positron: boolean;
  // Whether the controls that start a write wait: what can be answered here changed less than SETTLE_MS ago, and the model takes no write meanwhile.
  waits: boolean;
  // Whether the screen offers Next, in the foot band (`next`): on an item John acted on here once its bar offers no answer,
  // on one that left the stream while he read it, and on a notice. No write of his takes the screen on by itself.
  next: boolean;
  // On an item John acted on here, while its bar offers no answer: the bar he pressed on, as it was last drawn with its
  // controls, which the screen keeps in its place, unseen and inert, so that every part of the screen stands where it
  // stood at his press, the bar's line laid over it. Null on any other item.
  kept: KeptBar | null;
}

// The bar an item's screen last drew with controls (`ItemView.kept`): the bar, the key that was armed and the offline line over it.
export interface KeptBar { bar: AnswerBar; armedKey: string | null; offlineLine: string | null }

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

const NOTHING_SHOWN: ItemView = { id: null, title: "", position: null, loading: false, screen: null, shown: null, armedKey: null, ahead: null,
  endLine: null, positron: false, waits: false, next: false, kept: null };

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
export function sheetStands(open: { kind: "reply" | "no-then-chat" | "condition" | "more-options" | "drop"; itemId: string }, view: ItemView | null, covered: boolean): boolean {
  const screen = view?.screen ?? null;
  if (covered || view === null || screen === null || view.id !== open.itemId || screen.item.kind === "chat") return false;
  switch (open.kind) {
    case "more-options": return screen.bar.type === "options" && screen.bar.moreSheet !== null;
    case "drop": return view.shown !== null;
    default: return true;
  }
}

// Whether the line a pass ended on leaves anything to review (S5.7): every
// line but a clear stream's, which alone does not begin `End of stream`
// (endLine of stream/pass.ts). The screen then offers Review, the way back to
// the stream.
export function leavesSomethingToReview(endLine: string | null): boolean {
  return endLine !== null && endLine.startsWith(endOfStream);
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
  // Whether the last drawing found the page in an idle spell, and so read nothing: John's next input then looks again (`touched`).
  #wasIdle = false;
  // Whether a screen pushed over this one covers it: the item shown keeps its clock stopped.
  #covered = false;
  // The item on screen whose record is closed as answered while it stays there, a chat held on it: it is not opened again while it shows.
  #answered: string | null = null;
  // The form whose next step John asked for by Next, after he answered a question of it on this screen, until that step
  // shows, he takes the answer back, or he goes to another item: the item's next version is taken by the model meanwhile.
  #stepping: string | null = null;
  // The form whose question John answered on this screen and has not gone on from: its next step, where hera serves one,
  // waits for his Next under the line of his answer, and is no change he is asked to take.
  #stepped: string | null = null;
  // The item on screen that John made a write on, which stays there for it: Next is offered on it once its bar offers no answer.
  #stood: string | null = null;
  // The item a text sheet's Send is out for, from its press until the screen says what the Send came to (`sheetSending`).
  #sheetOut: string | null = null;
  // The item whose write he undid, while it still stands as the one he acted on: until it is his to answer again (`undo`).
  #undone: string | null = null;
  // The items he went on from by Next while his write to each was still out: the walk passes over them until the flow has made it.
  readonly #left = new Set<string>();
  // The bar last drawn with controls, of the item it was drawn for: what the screen keeps in place once he has acted on that item (`view.kept`).
  #live: ({ id: string } & KeptBar) | null = null;
  // What could be answered at the last drawing, and when that last changed, by the page's clock.
  #face: Face | null = null;
  #changedAt = 0;
  // The timer that makes the view anew once the wait has had its time; null while none runs.
  #settling: { id: unknown } | null = null;
  // The question that the notice on screen, one of an answer that was not delivered, is about (C8.21; J90), read whole
  // where the session holds no copy of it with its text: asked once for a showing, `item` null until it comes and
  // where it could not be read. A purge lets go of it, as of every copy with text.
  #about: { id: string; item: Item | null } | null = null;
  // An act of such a notice is on its way to hera: a second press starts none.
  #redelivering = false;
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
      // The page may show Positron text again: an idle spell ended, by John's input anywhere on the page, or the page came to the front. The model looks again at once.
      session.shows.subscribe((shows) => {
        if (shows) this.refresh();
      }),
    ];
  }

  // Brings the view into step with the session: after each change of the
  // stream, of the flow's marks and of the connection, after a purge, when
  // the page may show Positron text again (the model's own hearing of the
  // session's `shows`), and once a minute for the ages. A purge takes the
  // copies first; a move the pager says is due is taken; the items drawn
  // are read whole where they need it, none of them while the page stands
  // in an idle spell (the session's `idled`); and the view is made anew. An
  // arming whose screen no longer offers its option is let go for good, so
  // that the option coming back never finds it armed.
  refresh(): void {
    if (this.#closed) return;
    const purges = this.#session.purges.get();
    if (purges !== this.#purges) {
      this.#purges = purges;
      this.#copies.leftFront();
      this.#about = null;
    }
    const live = this.#deps.live(), holding = this.#session.holdsText, idle = this.#session.idled;
    if ((live && !this.#wasLive) || (holding && !this.#wasHolding)) this.#heardAnew += 1;
    this.#wasLive = live;
    this.#wasHolding = holding;
    this.#wasIdle = idle;

    const walk = this.#walk();
    const move = this.#pager.due(walk);
    if (move !== null) {
      const left = this.#pager.current;
      this.#go(move.id, move.type === "on", false);
      if (move.type === "back") this.#close(left, "left");
    }
    const slots = this.#pager.slots(walk);
    this.#copies.keepOnly([...slots, ...this.#writing]);
    for (const id of [...this.#asked.keys()]) if (!slots.includes(id)) this.#asked.delete(id);
    this.#owes(slots);
    if (live && !idle) for (const id of slots) this.#read(id, holding);

    const id = this.#pager.current;
    const held = id === null ? null : this.#itemOf(id);
    const item = id === null || held === null ? null : this.#withItsContext(id, held);
    let screen: ShownScreen | null = null, shown: Shown<Item> | null = null;
    let face: Face = { id, version: null, bar: null };
    // John is on another item than the form whose step he answered: its next step is his to take. And no other item is the one he acted on.
    if (this.#stepping !== id) this.#stepping = null;
    if (this.#stepped !== id) this.#stepped = null;
    if (this.#stood !== id) this.#stood = null;
    if (item !== null) {
      let version = this.#copies.show(item);
      if (this.#steppedOn(item, version.item)) {
        // The form's next step, which his own Next asked for: it is the version on screen from now on, and is timed as a question of its own.
        version = this.#copies.takeNewVersion(item);
        this.#stepping = null;
        this.#stepped = null;
        this.#stood = null;
        this.#armed = null;
        if (this.#answered === id) this.#answered = null;
      }
      screen = shownScreen({ item, version: version.item, nowMs: this.#deps.now(), timeZone: this.#deps.timeZone, size: this.#deps.size(),
        local: this.#session.local.get(), offline: !live, about: this.#aboutOf(item, live && !idle) });
      // The form's next step is served, and he has not asked for it: what he answered stays, under the line of his answer in the answers' place.
      if (this.#stepped === id && screen.bar.type === "changed") screen = { ...screen, bar: { type: "settled", line: item.answer?.receipt.text ?? "" } };
      shown = version.item.withheld ? null : version;
      // The words of a question that was not delivered come after their notice, and move its acts: the controls wait anew then.
      const words = screen.bar.type === "notice" && typeof screen.bar.undelivered?.question === "string";
      face = { id, version: version.item, bar: screen.bar.type + (words ? " with the question" : "") };
      if (!this.#covered && item.kind !== "chat" && id !== this.#answered) this.#session.timing.opened(item);
    }
    if (id !== this.#answered) this.#answered = null;
    // What can be answered changed with this drawing: its controls wait from now.
    if (faceChanged(this.#face, face)) this.#changedAt = this.#deps.now();
    this.#face = face;
    const waits = this.#waiting();
    const armed = armedKey(this.#armed, screen);
    if (armed === null) this.#armed = null;
    const counts = this.#session.counts;
    const bar = screen?.bar.type;
    // The item whose write he undid is the one he acted on no longer once its bar is no line: once hera's word that it is his to answer again has come.
    if (this.#undone !== null && (this.#undone !== id || (bar !== "settled" && bar !== "resolved"))) {
      if (this.#stood === this.#undone) this.#stood = null;
      this.#undone = null;
    }
    // A bar with controls is noted as it is drawn; the item he acted on keeps it in place while its own bar is a line.
    if (id === null || this.#live?.id !== id) this.#live = null;
    if (id !== null && screen !== null && (bar === "options" || bar === "stewardNotReady" || bar === "needsPane"))
      this.#live = { id, bar: screen.bar, armedKey: armed, offlineLine: screen.offlineLine };
    const kept = id !== null && this.#stood === id && this.#live !== null && (bar === "settled" || bar === "resolved")
      ? { bar: this.#live.bar, armedKey: this.#live.armedKey, offlineLine: this.#live.offlineLine } : null;
    this.view.set({
      id, title: item === null ? "" : navigationTitle(item),
      position: id === null || counts === null ? null : position(id, walk.order, counts.unread),
      loading: id !== null && this.#reading.has(id), screen, shown, armedKey: armed, ahead: this.#pager.ahead(walk),
      endLine: this.#pager.endLine(walk, (of) => this.#session.stored(of), this.#syncedMs(), this.#deps.timeZone),
      positron: item?.positron === true, waits,
      next: bar === "notice" || bar === "resolved" || (id !== null && this.#stood === id && bar === "settled"),
      kept,
    });
    // The view is made anew once the wait has had its time: by one timer, which is set again while the wait still runs.
    if (waits && this.#settling === null) {
      const left = Math.max(0, this.#changedAt + SETTLE_MS - this.#deps.now());
      this.#settling = { id: this.#deps.setTimeout(() => {
        this.#settling = null;
        this.refresh();
      }, left) };
    }
  }

  // Whether `item`, the form whose step John answered on this screen, is
  // served at another step than `shown`, the version on screen, and takes
  // an answer there: it is in its run again, no write of the device's is on
  // its way to it, and its digest is another.
  #steppedOn(item: Item, shown: Item): boolean {
    return this.#stepping === item.id && item.form !== null && item.stream !== null && !this.#writing.has(item.id)
      && !this.#session.local.get().sending.has(item.id) && !sameServedDigest(shown, item);
  }

  // The copy the device holds of the question that `notice` is about, where
  // it is the notice of an answer that was not delivered (C8.21; J90): the
  // session's own snapshot where it has the text, else the question read
  // whole, once for a showing of the notice and only while hera is heard and
  // the page is not idle (`mayRead`). Null for any other item, until the read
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
  // the screen stays on it, its bar the line it closed on with Next, as after
  // any answer of John's own; the passing line says what became of the
  // question, which is an arrival in the list where it is open again (J91)
  // and never a screen that comes by itself under his next tap. A refusal's
  // line, hera's own or the device's, is the passing line too. Null, with
  // nothing sent, where no such notice is on screen, while the screen's
  // controls wait or a screen covers it, and while an act is on its way.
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
    this.#session.line.set(result.type === "refused" ? result.line : act === "reanswer" ? openAgain : tryingAgain);
    return result;
  }

  // Whether the model takes no write John starts on the item's own screen, by
  // a tap, a key or a control of the bar's: while a screen pushed over the
  // item covers it, and while its controls wait.
  #holds(): boolean {
    return this.#covered || this.#waiting();
  }

  // The time of the sync that ended on what the stream shows, which the line
  // of a clear stream reads (ItemPager.endLine); null while none has: while
  // the session's `synced` is false, as from a resync that replaced or
  // emptied the cache until the next sync reaches hera's head, and while no
  // sync's time is known. The stream's own screen takes the two for the same
  // line (streamScreen of stream/screen.ts).
  #syncedMs(): number | null {
    return this.#session.synced.get() ? this.#deps.lastSyncedMs() : null;
  }

  // Whether the controls that start a write wait now: what can be answered
  // changed less than SETTLE_MS ago by the page's clock. A clock that reads
  // before the change was set back: the wait begins anew from what it reads
  // now, so that it never lasts longer than its time.
  #waiting(): boolean {
    const now = this.#deps.now();
    if (now < this.#changedAt) this.#changedAt = now;
    return now - this.#changedAt < SETTLE_MS;
  }

  // A tap or a click on the labelled button of the option `key` (S6.7): it
  // answers the version on screen, by the path `screen`, a risky or protected
  // item's too, under the hold. Null, with nothing sent, when the bar on
  // screen offers no such option, enabled, while the screen's controls
  // wait, and while a screen pushed over the item covers it.
  tapOption(key: string): Promise<FlowResult | null> {
    const bar = this.view.get().screen?.bar;
    if (this.#holds() || bar === undefined || bar.type !== "options" || !(bar.moreSheet ?? bar.buttons).some((button) => button.key === key && button.enabled))
      return Promise.resolve(null);
    return this.#answer(key, "screen");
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

  // A digit, Y or N, or Return (section 8; S6.7), on the screen as it is
  // drawn. The option the key picks (optionFor) is answered at once on a
  // routine item, by the path `keyboard`; on a risky or protected one it is
  // armed, in place of any armed before, and nothing is sent. `confirm`
  // answers the option armed, while the screen still offers it. Null for a
  // key that arms, and for one that does nothing here: while the screen's
  // controls wait, and while a screen pushed over the item covers it, no key
  // does anything, and none arms.
  key(action: KeyAction): Promise<FlowResult | null> {
    const view = this.view.get(), screen = view.screen;
    if (screen === null || this.#holds()) return Promise.resolve(null);
    if (action.type === "confirm") return view.armedKey === null ? Promise.resolve(null) : this.#answer(view.armedKey, "keyboard");
    const option = optionFor(action, screen);
    if (option === null) return Promise.resolve(null);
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

  // Next, the foot band's (S6.8; the ruling on the pass, above), by the
  // first that applies:
  //
  // - on a form whose question he answered here, while the item is in its
  //   run or his answer is still on its way: the next step is taken, now
  //   where hera serves it, else when it comes (`#stepping`);
  // - from an item he has a write out to, on its way or queued, and from
  //   one that left the stream: the pass goes on (`#goOn`);
  // - on a notice: it is marked read, and the pass goes on at that press
  //   (`markRead`), unless the screen's controls wait;
  // - from any other item, still in the stream with nothing of his out: a
  //   skip.
  next(): void {
    const id = this.#pager.current;
    if (id === null) return;
    const acted = this.#acted(id);
    if (this.#stepped === id && (acted === "out" || acted === null)) {
      this.#stepping = id;
      this.refresh();
    } else if (acted !== null) this.#goOn(id);
    else if (this.view.get().screen?.bar.type === "notice") void this.markRead(false, true);
    else this.#skip(id);
  }

  // The down chevron, or J: the item stays unread, skipped for the rest of
  // the pass (S5.7). From an item he has a write out to, and from one that
  // left the stream, there is nothing to skip: the pass goes on, a form's
  // question he answered among them, whose next step is then his to come
  // back to.
  skip(): void {
    const id = this.#pager.current;
    if (id === null) return;
    if (this.#acted(id) !== null) this.#goOn(id);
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

  // The pass goes on from `id`, the item shown, which takes no answer now:
  // to the item it comes to next. A write of his that is still being made
  // has the walk pass over its item until the flow has made it (`#made`).
  // An item whose record his write closed as answered leaves no second one.
  #goOn(id: string): void {
    if (this.#writing.has(id)) {
      this.#pager.leave(id);
      this.#left.add(id);
    }
    if (this.#answered !== id) this.#close(id, "left");
    this.#go(this.#pager.next(this.#walk()), true, true);
    this.refresh();
  }

  // The item `id`, the one shown, is skipped for the rest of the pass.
  #skip(id: string): void {
    this.#close(id, "skipped");
    this.#pager.skip();
    this.#go(this.#pager.next(this.#walk()), true, true);
    this.refresh();
  }

  // The up chevron, or K: the item before this one, which takes no pass; after the pass has ended, the stream's last (S6.10).
  previous(): void {
    const target = this.#pager.previous(this.#walk());
    if (target === null) return;
    this.#close(this.#pager.current, "left");
    this.#go(target, false, true);
    this.refresh();
  }

  // Mark read, or Not a question with `noise` (S6.10), on the item shown
  // while it is in the stream: the item stays on screen as after an answer,
  // and a question marked read is noted in the pass, whose line counts the
  // askers that still wait (S4.7). With `goOn`, a notice's Next, the pass
  // goes on at the press. Null when there is no such item on screen, while
  // the screen's controls wait, and while a screen pushed over the item covers
  // it.
  markRead(noise: boolean, goOn: boolean = false): Promise<FlowResult | null> {
    const id = this.#pager.current;
    const version = id === null ? null : this.#copies.versionOf(id);
    const stored = id === null ? null : this.#session.stored(id);
    if (this.#holds() || id === null || version === null || stored === null || stored.stream === null) return Promise.resolve(null);
    if (!noise) this.#pager.noteMarkedRead(id);
    return this.#made(id, () => this.#session.flow.write(noise ? { type: "noise" } : { type: "read" }, version), "read", null, null, !goOn);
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
  // the version on screen, as an answer is, and leaving the item where it
  // is. Null when the item on screen offers none. A second Drop confirmed
  // while the first is on its way or in its hold is the flow's to refuse, as
  // a second More is.
  drop(): Promise<FlowResult | null> {
    const shown = this.view.get().shown;
    if (shown === null || shown.item.source !== "steward" || shown.item.escapes.drop?.enabled !== true) return Promise.resolve(null);
    return this.#session.flow.write({ type: "drop" }, shown);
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
    const held = await this.#session.flow.heldChat(shown, null, false);
    const result = held.result;
    if ((result.type === "refused" || result.type === "uncertain") && this.#session.flow.strip.get()?.text !== result.line) this.#session.line.set(result.line);
    if (result.type === "held" && !this.#closed) await this.#closeAnswered(shown.item.id, null, null);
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
  // the item stays, with Next. Where John moved on, or the screen went, while the Send
  // was out, the item's record waited for it (`#close`): it is closed then
  // with what the Send came to, as answered, or as left for a refusal, and
  // nothing moves. Null, with nothing sent, unless `shown` is the very
  // version on screen.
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
    // The flow marks the item as its call begins: the drawing made here reads that mark already.
    const answering = this.#session.flow.answer(shown, key, condition, "screen");
    this.refresh();
    const result = await answering;
    // Where he went on while the Send was out, the walk takes the item again as the flow's marks and the stream give it.
    if (this.#left.delete(id)) this.#pager.settled(id);
    this.#writing.delete(id);
    const refused = result.type === "refused", stayed = !this.#closed && this.#pager.current === id;
    // A refused Send that finds the item still on screen leaves its record open, and its clock runs on with the next drawing.
    if (!refused || !stayed) await this.#session.timing.closed(id, "answered", key, "screen", refused).catch(() => undefined);
    if (!refused) {
      this.#written = id;
      // The item stays, the one he acted on, and is not opened a second time while it shows.
      if (stayed) {
        this.#answered = id;
        this.#stood = id;
      }
    } else if (this.#stood === id) this.#stood = null;
    this.refresh();
    return result;
  }

  // A text sheet opened on the item `itemId` has ended (S6.9): `sent` once
  // hera holds its Reply or its No, then chat, whose chat is `chatId`, null
  // for a Reply; `uncertain` where the device cannot tell what hera holds.
  // A held write on the item shown closes it in the time log as answered,
  // with neither key nor path, and the item stays, the one he acted on, as
  // after any answer; a No, then chat's chat is the screen's to push over
  // it. An uncertain end is no answer the log can count; nothing is done for
  // it, nor for an item that is no longer the one shown. (`chatId` says
  // which of the two sheets ended, and moves nothing any more.)
  sheetEnded(itemId: string, ended: "sent" | "uncertain", _chatId: string | null): void {
    if (ended !== "sent") return this.sheetUnsent(itemId);
    if (this.#sheetOut === itemId) this.#sheetOut = null;
    if (this.#closed || itemId !== this.#pager.current) return;
    this.#written = itemId;
    this.#stood = itemId;
    void this.#closeAnswered(itemId, null, null);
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
  // while it offers Undo, else the one he last left with a write here. A
  // chat's write is another screen's to come back from.
  async undo(): Promise<UndoOutcome> {
    const strip = this.#session.flow.strip.get();
    const target = strip !== null && strip.undoable ? strip.target : this.#written;
    const outcome = await this.#session.flow.undo();
    if (this.#closed || target === null || (outcome.type !== "undone" && outcome.type !== "waiting")) return outcome;
    // The item whose held chat is undone is on screen to be answered again: it is timed again.
    if (target === this.#answered) this.#answered = null;
    // A form's step he took back is answered no longer: what its item changes to next is his to take.
    if (target === this.#stepping) this.#stepping = null;
    if (target === this.#stepped) this.#stepped = null;
    // And the item he acted on is his to answer again where it stands: from the drawing in which it is, and not from this one. hera's cancelling of the hold
    // is heard here before the item comes back to the stream, a moment apart, and a drawing between the two would lay the panel out without the bar it
    // kept, on the line of the answer that is no more, and the next would lay it out again (`refresh` lets go of it).
    if (target === this.#stood) this.#undone = target;
    const item = this.#session.stored(target);
    if (item !== null && item.kind !== "chat") this.#pager.returnTo(target);
    this.refresh();
    return outcome;
  }

  // John's input on the screen, a press or a key. After an idle purge the
  // page may hold Positron text again from his next input (section 8), which
  // the session hears by itself, first, and the model hears the session
  // (`shows`): an input that ended an idle spell has brought the look
  // already. The screen's own word looks again where that sign did not:
  // where the screen shows a Positron item whose text is not there, or the
  // last drawing still found the page idle. What the items drawn need is
  // then asked for. On any other screen nothing is drawn anew.
  touched(): void {
    if (this.#wasIdle || this.view.get().screen?.bar.type === "loading") this.refresh();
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
    this.#closed = true;
    for (const end of this.#unsubscribe) end();
    if (this.#settling !== null) this.#deps.clearTimeout(this.#settling.id);
    this.#settling = null;
    this.#dropLater();
  }

  // The stream as the pass walks it now: its true order without what the
  // flow is sending or holds queued and what John has just left with a
  // write, the items of its rows, and the gateway's count of items on each
  // unreachable host.
  #walk(): Walk {
    const stream = this.#session.stream, marks = this.#session.flow.marks.get();
    return this.#pager.walk(stream.orderedIds, stream.rows, marks.sending, marks.queued, this.#session.counts?.unreachable ?? {});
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
  #withItsContext(id: string, item: Item): Item {
    if (item.context !== null || item.superseded || item.withheld || item !== this.#session.stored(id)) return item;
    const copy = this.#copies.shown(id, null);
    if (copy === null || copy.context === null || !sameServedDigest(copy, item)) return item;
    return { ...item, context: copy.context, context_format: copy.context_format };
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

  // Shows `to`, null for the end of the pass, by a move on through the
  // stream or back, John's or the stream's. A move that turns the direction
  // is shown at once too: no slide is drawn for it to wait on.
  #go(to: string | null, forward: boolean, byJohn: boolean): void {
    const step = this.#pager.go(to, forward, byJohn);
    if (step.type === "now") this.#pager.show(step.id);
    else if (step.type === "waits") this.#pager.show(this.#pager.takeWaiting()?.to ?? null);
  }

  // Ends the timing of `id` with what John did. A log that cannot be
  // written, as once the pairing has ended, leaves no record. An item he
  // leaves while a write he made on it without leaving it is still out, a
  // letter sheet's Send, is not closed here: its record waits for what that
  // write comes to (`answerWithCondition`).
  #close(id: string | null, outcome: TimingOutcome): void {
    if (id !== null && !this.#writing.has(id)) void this.#session.timing.closed(id, outcome, null, null).catch(() => undefined);
  }

  // Ends the timing of `id` as answered, with `key` and `path` where an
  // option was chosen, once hera holds a write John made on it without
  // leaving it. While the item stays on screen it is not opened again, so
  // that it leaves one record.
  async #closeAnswered(id: string, key: string | null, path: AnswerPath | null): Promise<void> {
    if (id === this.#pager.current) this.#answered = id;
    await this.#session.timing.closed(id, "answered", key, path).catch(() => undefined);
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

  // Answers the version on screen with `key`, by `path`. Null while the
  // screen shows no version to answer. The item stays on screen (`#made`);
  // a form's question is noted as the step he answered, whose next step
  // waits for his Next.
  #answer(key: string, path: AnswerPath): Promise<FlowResult | null> {
    const shown = this.view.get().shown;
    if (shown === null) return Promise.resolve(null);
    this.#armed = null;
    const id = shown.item.id, form = shown.item.form;
    if (form !== null && !form.review) this.#stepped = id;
    return this.#made(id, () => this.#session.flow.answer(shown, key, null, path), "answered", key, path, true);
  }

  // John's write `write` on the item `id`, the one shown (the ruling on the
  // pass, above). Its clock stops at the press.
  //
  // With `stays`, an answer, a Mark read and a Not a question: the item
  // stays on screen while the flow makes the write and afterwards, the one
  // he acted on, and is not opened a second time while it shows, so that it
  // leaves one record: the time log closes it with `outcome` once the flow
  // has answered. A refusal that finds the item still on screen leaves its
  // record open, and its clock runs on with the next drawing; the item is
  // then no longer one he acted on.
  //
  // Without, a notice's Next: the item leaves the screen at the press, the
  // pass passes over it while the flow makes the write, and the next item
  // shows at once (S6.5, S8.3).
  //
  // Either way, once the flow has answered, the walk takes an item he went
  // on from again as the flow's marks and the stream give it, and a refusal
  // brings the pass back to it, where the strip says why.
  async #made(id: string, write: () => Promise<FlowResult>, outcome: TimingOutcome, key: string | null, path: AnswerPath | null, stays: boolean): Promise<FlowResult> {
    this.#session.timing.leftScreen(id);
    this.#writing.add(id);
    this.#written = id;
    if (stays) {
      this.#answered = id;
      this.#stood = id;
    } else {
      this.#pager.leave(id);
      this.#left.add(id);
      if (this.#pager.current === id) this.#go(this.#pager.next(this.#walk()), true, true);
    }
    // The flow marks the item as its call begins: the drawing made here reads that mark already, and the bar offers no second answer.
    const making = write();
    this.refresh();
    const result = await making;
    if (this.#left.delete(id)) this.#pager.settled(id);
    this.#writing.delete(id);
    const refused = result.type === "refused", stayed = !this.#closed && this.#pager.current === id;
    if (!refused || !stayed) await this.#session.timing.closed(id, outcome, key, path, refused).catch(() => undefined);
    if (refused) {
      if (this.#answered === id) this.#answered = null;
      if (this.#stood === id) this.#stood = null;
      if (this.#stepped === id) this.#stepped = null;
      this.#pager.returnTo(id);
    }
    this.refresh();
    return result;
  }
}
