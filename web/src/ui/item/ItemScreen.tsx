// The item's screen (S6; the design, section 8; the look-and-feel addendum,
// 3.2 and 4.12): the detail's whole, a column of its own. Its bar; what the
// frame pins under the bar of the one pane under 700; the one scroller, with
// the header, the context and the Options block; and the pinned panel, with
// the question and the answer bar. What is drawn, and what every control
// does to the item, is core's (item/screenModel.ts); this file keeps what
// only a screen has, and tells the model what the screen sees:
//
// - the item the tag names that the page hands in (D14), which is the
//   route's when the pass begins: the session resolves it, and a tag that
//   names no item, one hera refuses for its rate, or none hera can be asked
//   for, goes back to the stream with its line (core's `linkLine`). Each
//   item is then one model on a new pass, which ends when the page hands in
//   another tag or another count of passes (`pass`), as it does when the
//   route comes to name another item by anything but this pass's own move,
//   or when the screen goes. The pass's own move changes neither: the page
//   has the history's entry follow it, and the route's tag with it (passOwed
//   and passAt of core/app/routes.ts);
// - the model's signals: each change of the stream, of the device's marks,
//   of the purges and of the connection, and once a minute for the ages;
// - which item is on screen, for the page's title and the list's selected
//   row, and that John has opened it, which its row then shows;
// - a screen pushed over the item: the pane of the session that asks it, a
//   session's detail, a steward's or a topic. The entry's own state names it
//   (sideScreenOf of core/side/screens.ts), and the item stays as it is
//   beneath it with its clock stopped. Each is the page's to draw, and
//   stands in this screen's place. Where the item is a chat, the session is
//   told that the chat is covered for as long as this screen has it in
//   front at all, under the chat's own screen as under a side screen
//   (useChatKept of ui/chat/ChatScreen.tsx; the session's coverChat): so the
//   chat's screen, which goes as a side screen comes and gives its model
//   back, is given that model again when the side screen has gone, with the
//   words John had half typed, and no word is said to the session at either
//   moment. The asker's title in the header leads where core says the
//   item's header leads (detailAskedBy): to its steward's detail, or to its
//   session's;
// - a chat, which is an item and opens at this route too: the chat's own
//   screen is drawn in this one's place (ui/chat/ChatScreen.tsx), under this
//   screen's model and in its pass;
// - how far the context was scrolled, for the time log. The context's
//   scroller is its item's own, a new element for each item by its key, so
//   that each opens at its own top and is told of no depth but its own;
// - the focus's way into the menu and back, and the control that opened
//   the menu or a sheet, which takes the focus back only where the shutting
//   left it nowhere (focusGoesBack of core/stream/over.ts, as on the
//   stream). Which sheet is open over the item, and whether the
//   menu is, is core's own record (item/over.ts), which the screen opens and
//   closes and reads in each drawing: a Reply's or a No, then chat's text, a
//   steward's letter and condition, every option of an item with more than
//   four, and the confirmation of a steward question's Drop. That record
//   lets go of a sheet when another item shows, when the root is covered,
//   since the browser draws a modal dialog above the cover, and of a
//   Positron item's at a purge, since a sheet's text is the page's own
//   memory. What a sheet holds and what its Send does is core's too
//   (item/sheets.ts); the screen opens the one that Reply and Chat name
//   (item/escapeAction.ts), closes it once its write is taken, and opens the
//   chat hera names for a No, then chat it holds. A chat asked for with
//   nothing typed, by Chat and by the menu's Chat with the session, is asked
//   by the one opener of every list (openChatFromList of
//   core/app/openChat.ts). Every chat this screen asks hera for, held or
//   not, is pushed over the item by one hand (pushChat), whose push is
//   core's to allow and to word (chatPush of item/escapeAction.ts): only
//   while this screen still shows the item the press was made on, with the
//   word that an item's screen lies beneath, and with the session told of
//   the held Chat whose Undo comes back here. What John typed is kept
//   past the sheet either way: a text sheet's as the flow's draft, and a
//   letter sheet's letter and condition in the session's store of them, on
//   which the next sheet of that item opens;
// - the Context button's state (S6.2): in large type, and in a window under
//   480 CSS pixels tall, the panel takes the pane and the context stands
//   behind that button, which brings it in front and puts it back;
// - that the controls which start a write wait, drawn so, for a moment after
//   what can be answered changed, the screen's first item among them: the
//   wait is the model's own fact (`view.waits`), set in the change that makes
//   the new view, and the model itself takes no write meanwhile, so that a
//   second tap that was meant for what stood there before never answers what
//   took its place;
// - the keys (section 8): the page's one key listener hands this screen the
//   key map's actions while it is in front, and each goes to the hand that
//   the control of the same name has (ui/keys.ts): a key that answers or
//   marks read is the model's to take or to refuse, and waits besides while
//   a write of this screen's is under way, Reply, Chat and Pane press
//   their own control, Escape closes the sheet or the menu that is open,
//   then lets an armed answer go, and only then goes back, and a sheet's
//   send key, Cmd-Return or Ctrl-Return, is the open sheet's Send wherever
//   in the sheet the focus is. Under a screen pushed over the item Escape
//   alone is taken, and goes back. A chat's keys are its own screen's: the
//   one taker this screen gives the listener hands them to the chat's
//   screen while that stands, which puts itself where this screen finds it
//   (detailTaker of ui/keys.ts);
// - the focus, once the pass has moved on (section 8): it goes to the new
//   item's question, unless John has put it somewhere outside this screen;
// - whether it is the page's one pane (`single`): a pass that ended at an
//   act of John's that closed its item then gives way to the list, where
//   beside a list the detail stands empty (J104, J126);
// - a form that the model asks itself, question after question, and sends
//   at his answer to the last without one, with no review (core's
//   item/wholeForm.ts; J221, J255; the model's `view.whole`). The model
//   draws each question as an item and takes every press; what the screen
//   keeps for it is the value of a typed answer's field and sheet, which
//   hands his words to the model and keeps no draft (core's `formWords`), a
//   scroller of its own for each question, and under the question the list
//   of what he has answered of the others (FormReview.tsx), a press on an
//   answer of which goes back to its question.
//
// The strip is the page's: the frame hands it in with what it pins, and its
// Undo comes back here as the key map's `undo`.
import { useSignal } from "@preact/signals";
import type { ComponentChildren, VNode } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef } from "preact/hooks";
import { copyId } from "../../core/app/copyId";
import type { InboxApp } from "../../core/app/inboxApp";
import type { KeyAction } from "../../core/app/keyMap";
import { openChatFromList } from "../../core/app/openChat";
import type { HistoryState, Route } from "../../core/app/routes";
import { linkLine } from "../../core/app/session";
import type { InboxSession, OpenResult } from "../../core/app/session";
import { offersContext, overTheHead, takesBoxes, takesField } from "../../core/item/answerBar";
import { customReply } from "../../core/item/suggested";
import type { TypeSize } from "../../core/item/answerBar";
import { paneSession } from "../../core/item/canAct";
import type { Shown } from "../../core/item/copies";
import { chatAction, chatPush, replyAction } from "../../core/item/escapeAction";
import { keepsScroll } from "../../core/item/layout";
import { ItemOver } from "../../core/item/over";
import type { OpenSheet as Open } from "../../core/item/over";
import { ItemScreenModel, formPlace } from "../../core/item/screenModel";
import { wordsLost } from "../../core/item/notDelivered";
import { typedState } from "../../core/item/replyText";
import { ConditionSheet as Condition, TextSheet, formWords } from "../../core/item/sheets";
import { fitsDirect, tapsDirect, wordsSent } from "../../core/item/wholeForm";
import * as L from "../../core/lines";
import { detailAskedBy } from "../../core/side/detailScreens";
import { screenOf, sideScreenOf, stateFor } from "../../core/side/screens";
import type { SideScreen } from "../../core/side/screens";
import { offersFlag } from "../../core/stream/local";
import { focusAtShut, focusGoesBack, openerComesIntoView } from "../../core/stream/over";
import type { Item } from "../../core/wire/item";
import type { JsonValue } from "../../core/wire/json";
import { copyText } from "../../ports";
import { signalOf } from "../cells";
import { ChatScreen, useChatKept } from "../chat/ChatScreen";
import { detailTaker, itemKeyState, itemScreenKey, takerOf, typedFieldKey, waitDrawn } from "../keys";
import type { ChatTaker, ItemKeyState, KeyTaker } from "../keys";
import { lastHand } from "../look/hand";
import { menuKeys } from "../look/menuKeys";
import { flag } from "../side/SessionRow";
import { mayFocus, showField, writesInPanel } from "../textFocus";
import { AnswerBar } from "./AnswerBar";
import type { BarActions, Boxes, TypedField } from "./AnswerBar";
import { ConditionSheet } from "./ConditionSheet";
import { Context } from "./Context";
import { DropConfirm } from "./DropConfirm";
import { FormReview } from "./FormReview";
import { DirectContext, DirectQuestions, DirectText } from "./DirectQuestions";
import { opensWithTheFocus } from "./focusHome";
import { ItemBar, itemMenu } from "./ItemBar";
import { flowsNow, watchFit } from "./itemFit";
import type { MenuAct } from "./ItemBar";
import { MoreOptionsSheet } from "./MoreOptionsSheet";
import { Panel } from "./Panel";
import { ReplySheet } from "./ReplySheet";

// How often the ages on the screen are read again: an age is in whole minutes at its finest.
const AGE_TICK_MS = 60_000;

// The height of a window, in CSS pixels, under which the context stands behind the Context button (S6.2).
const SHORT_WINDOW = 480;

export interface ItemScreenProps {
  // The app, of which the screen reads the connection alone: whether hera is heard, and when it last was.
  app: InboxApp;
  // The session of the pairing in force.
  session: InboxSession;
  // The tag of the item the pass begins at: the route's when the page began the pass. The route's own tag then follows the pass, and this one stays while the pass is the
  // same one.
  tag: string;
  // Counts the passes the page has begun, at this tag or another: the screen makes a new model each time it moves.
  pass: number;
  // What the entry's state holds: the screen pushed over the item, if any, by its word.
  state: HistoryState;
  // Whether the page is hidden, and the root covered (the addendum, 4.15): no sheet is drawn over the item meanwhile.
  hidden: boolean;
  // The page's clock, in milliseconds since 1970.
  now: () => number;
  // The zone the screen shows its times in.
  timeZone: string;
  // Pushes another item's screen, a chat's that hera opened.
  push: (route: Route, state: JsonValue) => void;
  // Pushes a screen over this one, at this route's own path, whose state is what may be kept of `state`.
  over: (state: JsonValue) => void;
  // The side screen the entry's state names, the pane of a session, a session's detail, a steward's or a topic, which the page draws around what is pinned under its
  // bar; nothing while the state names none of the four.
  side?: ((pinned: ComponentChildren) => ComponentChildren) | false | null;
  // The way back to the list, the bar's Inbox, Escape and Review: the browser's own Back, or, where this entry is the page's first, the stream in its place.
  onBack: () => void;
  // The route's tag names no item this page can show: the stream is shown in its place.
  onGone: () => void;
  // This screen, the page's one pane, gives way to the list by itself: its pass ended by no press of his here at that moment (the model's `view.unasked`). Said before `onBack` is asked for.
  onGaveWay?: () => void;
  // Whether this screen, its pass ended at his answer to a lone form's question, waits for that form's next question (the model's `view.awaits`): the page
  // keeps its route beside an empty list meanwhile. Said as the drawing is committed, before the page is told what the screen shows, and false as the screen goes.
  onAwaits?: (awaits: boolean) => void;
  // Tells the page what the screen shows: the id and the tag of the item in front, each null once the pass has ended, and whether it is a Positron item; null once the
  // screen has gone. The page has the history's entry follow what is said here.
  onShows: (shown: { id: string | null; tag: string | null; positron: boolean } | null) => void;
  // What the frame pins under the bar: in the one pane under 700 the part that holds a failed pairing's line, and the foot band; and the band alone beside a list.
  pinned?: ComponentChildren;
  // The freshness line in its room, in the one pane under 700, for the side screen that stands over the item, which has the line under its own bar as it has on every
  // other route. The item's own page and a chat's draw no room (J116): each has the line's dot and word in its bar, `status`.
  room?: ComponentChildren;
  // The freshness line's dot and word, which the page draws in one column for the bar of the item or of the chat in its place (J116); nothing elsewhere.
  status?: ComponentChildren;
  // Where the page's key listener finds the screen that takes an item's
  // keys: this screen puts itself there while it stands.
  keys: { current: KeyTaker | null };
  // The size of type the page is read at, which the screen lays out for (S6.2).
  size: TypeSize;
  // The button that shows and hides the inspector, which the page draws where it offers the inspector, for the bar of the item or of the chat in its place; nothing elsewhere.
  inspector?: ComponentChildren;
  // Whether this screen is the page's one pane, with no list beside it: a pass that ended at John's own act then goes back to the list (J104).
  single?: boolean;
}

// Where the question of the item on screen stands, which takes the focus when a form the model asks itself goes on to its next question.
const ASKED = '[data-testid="panel-question"]';

// The controls R, C and P press, each by its test id: the bar's Reply, its Chat, and the Pane button of the screen's bar.
const PRESSED: Readonly<Record<"reply" | "chat" | "pane", string>> = { reply: "escape-reply", chat: "escape-chat", pane: "item-pane" };

// The sheet open over the item as core's record holds it (item/over.ts),
// whose opener, the control that takes the focus back, is an element of the
// page: a text sheet, a Reply's or a No, then chat's, and a steward's letter
// sheet, each with its value; every option; Drop's confirmation.
type OpenSheet = Open<HTMLElement>;
type OpenText = Extract<OpenSheet, { kind: "reply" | "no-then-chat" }>;
type OpenLetters = Extract<OpenSheet, { kind: "condition" }>;

// The control a press was made on.
function pressed(event: MouseEvent): HTMLElement | null {
  return event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
}

export function ItemScreen(props: ItemScreenProps): VNode {
  const { app, session, tag, pass, now, timeZone } = props;
  const model = useSignal<ItemScreenModel | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // The control that opened the menu, which takes the focus back when the menu shuts.
  const opener = useRef<HTMLElement | null>(null);
  // What stands over the item, its one sheet and its menu: core's record, a
  // session's own, which hears the session's purges until the screen goes.
  const over = useMemo(() => new ItemOver<HTMLElement>(session.purges), [session]);
  useEffect(() => () => over.gone(), [over]);
  const contextFront = useSignal(false);
  // The item whose terminal capture John has opened; null while none is. Another item's is shut, as this one's is at first.
  const captureOf = useSignal<string | null>(null);
  const short = useSignal(window.innerHeight < SHORT_WINDOW);
  // A write of this screen's that leaves its item on screen is under way.
  const busy = useSignal(false);
  // Where a chat's screen, drawn in this one's place, puts what takes its keys while it stands.
  const chatKeys = useRef<ChatTaker | null>(null);
  // The latest of what the page gave, for the effects that outlive a drawing.
  const page = useRef(props);
  page.current = props;

  // The item the route's tag names, and its model, on a new pass. A model that is replaced, or whose screen goes, is closed.
  //
  // The model of an item the session holds, as that of a row John pressed
  // is, is made as this drawing is committed and before the browser paints
  // it (John's word of 2026-12-02: the page flickers as he presses its
  // buttons). Made in an effect after the paint, it left one painted frame
  // and more of the screen with no item: an empty pane under a bar whose
  // Next and More were out of reach, and whose other buttons moved when the
  // item came. A tag the session does not hold is asked of the cache and of
  // hera, as before, and its screen stands empty until they answer.
  useLayoutEffect(() => {
    let gone = false;
    let made: ItemScreenModel | null = null;
    const opens = (result: OpenResult): void => {
      if (gone) return;
      if (result.type !== "item") {
        session.line.set(linkLine(result));
        page.current.onGone();
        return;
      }
      made = new ItemScreenModel(session, result.id, {
        now, timeZone,
        size: () => page.current.size,
        live: () => app.syncState.get().name === "live",
        lastSyncedMs: () => app.connection.get().lastSyncedMs,
        setTimeout: (fn, ms) => window.setTimeout(fn, ms),
        clearTimeout: (id) => {
          if (typeof id === "number") window.clearTimeout(id);
        },
      });
      model.value = made;
      made.refresh();
    };
    const held = session.heldTag(tag);
    if (held !== null) opens(held);
    else void session.resolveTag(tag).then(opens);
    return () => {
      gone = true;
      made?.close();
      model.value = null;
    };
  }, [app, session, tag, pass, now, timeZone, model]);

  // The model's signals. Whether a sync has ended on what the stream shows is
  // one of them: the line of a clear stream stands and goes with it.
  const current = model.value;
  useEffect(() => {
    if (current === null) return undefined;
    const refresh = (): void => current.refresh();
    // Every change the session takes among them (`changes`): hera's later word of an item that is out of the stream, the one he answered here or one
    // he marked read in this pass, moves neither the stream's rows nor the marks, and the screen reads it all the same.
    const ends = [session.stream.view.subscribe(refresh), session.local.subscribe(refresh), session.purges.subscribe(refresh), app.syncState.subscribe(refresh),
      session.synced.subscribe(refresh), session.changes.subscribe(refresh)];
    const minute = window.setInterval(refresh, AGE_TICK_MS);
    return () => {
      for (const end of ends) end();
      window.clearInterval(minute);
    };
  }, [current, session, app]);

  // The size of type changed: the screen is laid out for the new one.
  const size = props.size;
  useEffect(() => {
    current?.refresh();
  }, [current, size]);

  // A window that is short, as a phone's on its side.
  useEffect(() => {
    const resized = (): void => {
      short.value = window.innerHeight < SHORT_WINDOW;
    };
    window.addEventListener("resize", resized);
    resized();
    return () => window.removeEventListener("resize", resized);
  }, [short]);

  const view = current === null ? null : signalOf(current.view).value;
  const shownId = view?.id ?? null;
  const positron = view?.positron === true;
  // The screen pushed over the item, as the entry's state names it, null
  // while none is; and whether one covers the item, the one judgement every
  // reader of it here takes.
  const covering = sideScreenOf(props.state);
  const covered = covering !== null;
  // Whether the item is laid out as one page, the panel in what scrolls: it
  // does not fit its pane (core/item/layout.ts). Read of the screen's own
  // parts after each drawing, before it is painted, and whenever the pane's
  // height or the type changes with no drawing (itemFit.ts).
  //
  // But not while he writes in the panel's field (the caret in it, on the
  // item it was laid out for): a phone's keyboard takes half the pane, and
  // the panel that then moved into what scrolls, or out of it, was drawn
  // anew, its field with it, so that the keyboard went as it came (CC-278).
  // The item is read of the pane, which names it: the watch keeps the `fit`
  // of the drawing that began it, and the pass may have moved on since.
  const flow = useSignal(false), flows = flow.value, fitted = useRef<string | undefined>(undefined);
  const fit = (): void => {
    const pane = root.current, box = scroller.current, laid = pane?.dataset["item"];
    if (pane !== null && fitted.current === laid && writesInPanel(pane)) return;
    fitted.current = laid;
    flow.value = pane !== null && box !== null && flowsNow(pane, box, flow.peek());
  };
  useLayoutEffect(fit);
  useEffect(() => {
    const pane = root.current;
    if (pane === null) return undefined;
    return watchFit(pane, () => {
      fit();
      showField(pane);
    });
  }, [current, covered]);
  // What he reads stays where he scrolled it while the bar he saw is put in its place, kept (`view.kept`, below):
  // the panel's bar is taken out and the kept one put in, and WebKit, as its numbers say, lays the screen out
  // between the two, the panel its padding tall and what scrolls as much taller (a review 804 px long in a
  // scroller of 540, scrolled 150, came to stand at 128, which is 804 less 676); a context scrolled further than
  // that leaves room for was brought back by it, 22 px of that review on a second device as hera began to turn its
  // pages (CC-176; e2e/goal-review.spec.ts, webkit-desktop). So where the scroller heard its last scroll, by his hand or
  // by nothing of this screen's, is where it stands once the kept bar is drawn, before anything is painted.
  // Nothing is written where the bar did not change hands, nor where the context is that short no longer.
  const scrolledTo = useRef<{ id: string | null; top: number }>({ id: null, top: 0 });
  const keptNow = view?.kept ?? null, keptBefore = useRef(keptNow);
  useLayoutEffect(() => {
    const box = scroller.current, before = scrolledTo.current;
    if (keptBefore.current !== keptNow && box !== null && before.id === shownId && keepsScroll({ at: box.scrollTop, heard: before.top, most: box.scrollHeight - box.clientHeight }))
      box.scrollTop = before.top;
    keptBefore.current = keptNow;
  });

  // The page is told what is in front, and that it is none once the screen
  // has gone: what no drawing of the page can know, the item this screen's
  // pass has come to, by its id and its tag, each null once the pass has
  // ended, and whether it is a Positron item. Until this has said, the page
  // takes the item its own entry names as the one the inspector follows
  // (inFrontOf of ui/keys.ts), which so waits on no effect of this screen's
  // to know which item opened.
  //
  // It is said as the drawing that shows the item is committed, before the
  // browser paints it, and not in an effect after the paint: a move of the
  // pass draws this screen alone, and the page, told here, draws again in
  // the same turn. So no drawing that John sees has the item the pass came
  // to under what the page knew of the one before: the title that names a
  // count beside a Positron item (P9; C11.7's title rule; the whole-branch
  // review's C11), the list's selected row, the inspector's item.
  const awaits = view?.awaits === true;
  useLayoutEffect(() => {
    page.current.onAwaits?.(awaits);
    return () => page.current.onAwaits?.(false);
  }, [awaits]);
  useLayoutEffect(() => {
    page.current.onShows(current === null ? null : { id: shownId, tag: shownId === null ? null : session.stored(shownId)?.tag ?? null, positron });
  }, [current, shownId, positron, session]);
  useEffect(() => () => page.current.onShows(null), []);

  // A screen pushed over the item covers it, and uncovers it when it is popped.
  useEffect(() => {
    current?.setCovered(covered);
  }, [current, covered]);

  // What stands over the item in this drawing, as core's record says of the
  // view drawn: the sheet, while this very item offers it and nothing covers
  // it, neither a screen pushed over the item nor the cover of a hidden page;
  // and the menu, while the item it was opened on shows. The record lets go
  // here of what stands no more, so that the drawing that shows another item
  // or covers the root draws no sheet, and none opens again by itself. An
  // open, a close and a purge draw the screen again.
  void signalOf(over.changes).value;
  const stood = over.drawn(view, covered || props.hidden);

  // The field of a typed answer (J189, CC-166): where the item in front is a question that only John's words answer
  // (the bar's `words`), the screen keeps the value of its field for as long as it shows that item. It is the
  // Reply's own sheet value (core's TextSheet, of the form `reply`), so the field opens on the draft the flow keeps
  // for the item, what he types is kept as that draft at each key, across a step away and back as across a load,
  // and its Send is the held Reply that the sheet's Send is. A value whose Send has ended is replaced by a new one
  // (`fieldSends`), which opens on whatever the flow kept or puts back, as after an Undo. The version a Send goes
  // against is asked at the press, of the model this drawing has. The value is kept too while the bar he typed
  // on is kept in its place (`view.kept`) and while the item's host is out of reach, where the bar's room is the
  // field's: the field is then drawn as it stands, inert (AnswerBar's `room`), and nothing under it moves. And a
  // Positron item's value goes at a purge of Positron text (C1.6), as its sheet goes (core/item/over.ts): what he
  // typed is not left standing in a field, and the new value opens on what the flow keeps, which is nothing.
  const fieldBar = view !== null && view.screen !== null && (takesField(view.screen.bar) || (view.kept !== null && takesField(view.kept.bar)));
  // Where the screen stands in a form that its model asks itself (`view.whole`; J221): the question's number, null on any other item. And
  // whether it asks a question of such a form now, whose field and sheet are the form's own (core's `formWords`): what he types there is that
  // question's answer, kept by the model in the session's memory and kept as no draft (the forms' design, A7), sent only in the form's one
  // write, which his answer that sends the form makes (J255, J258). The Reply's own value, below, is then none.
  const place = formPlace(view), asksItself = view?.whole != null;
  const wordsBar = fieldBar && !asksItself;
  const fieldSends = useSignal(0);
  // How the Send of such a question's words was given, by his press on it or by a key, for the model to read as it takes them (its
  // `answerWords`): a key sends no risky or protected form. It is set at each Send, just before the words go, and read while they go.
  const wordsPath = useRef<"screen" | "keyboard">("screen");
  const formAnswer = (model: ItemScreenModel) => (text: string): string | null => model.answerWords(text, wordsPath.current);
  const sendWords = (sheet: TextSheet, path: "screen" | "keyboard"): Promise<void> => {
    wordsPath.current = path;
    try {
      return sheet.send();
    } finally {
      wordsPath.current = "screen";
    }
  };
  const versionOf = useRef<() => Shown<Item> | null>(() => null);
  versionOf.current = () => current?.view.get().shown ?? null;
  const purged = signalOf(session.purges).value;
  const itemsWords = useMemo(() => {
    if (!wordsBar || shownId === null) return null;
    // His words follow a question that its session asks again (core/item/carried.ts): they are this item's before its draft is read.
    const asked = versionOf.current()?.item ?? null;
    if (asked !== null) session.carryWords(asked);
    return new TextSheet(session.flow, "reply", () => versionOf.current());
  }, [session, shownId, wordsBar, fieldSends.value, view?.positron === true ? purged : 0]);
  // The value of the field of a question that the model asks itself: a new one for each question, opened on the words he had answered it with.
  const formsWords = useMemo(() => {
    if (!fieldBar || !asksItself || shownId === null || current === null) return null;
    return formWords(() => versionOf.current(), current.keptWords(), formAnswer(current));
  }, [current, shownId, fieldBar, asksItself, place, fieldSends.value, view?.positron === true ? purged : 0]);
  const typed = asksItself ? formsWords : itemsWords;
  useEffect(() => () => typed?.end(), [typed]);
  const typedNow = typed === null ? null : signalOf(typed.state).value;
  // The list asked for this item's field, by its row's Reply or by R (core's FieldAsked): the field takes the focus,
  // once, in the drawing that has it. An asking for the item already in front draws the screen again, and is taken so.
  void signalOf(session.fieldAsked.asked).value;
  // And the field of the box that stands at once on a question of a series that only his words answer (CC-246) is found as it is, for R and for
  // Escape, which leaves it.
  const fieldOf = (): HTMLTextAreaElement | null => root.current?.querySelector<HTMLTextAreaElement>('textarea[data-testid="bar-text"], [data-testid="direct-text"][data-alone] textarea') ?? null;
  // It takes it in the commit that draws it, inside his press, so that a phone raises its keyboard for it, and only so on a touch screen
  // (textFocus.ts; CC-278); and not in a drawing whose panel is about to move, whose field goes with it (`flow`): the next one has it.
  useLayoutEffect(() => {
    if (typed === null || shownId === null || covered || fieldOf() === null || flows !== flow.peek() || !session.fieldAsked.take(shownId)) return;
    if (mayFocus()) fieldOf()?.focus();
  });
  // A word that the screen never took while it showed the item is let go when it shows that item no longer, so that a later opening gives no focus unasked.
  useEffect(() => () => {
    if (shownId !== null) session.fieldAsked.forget(shownId);
  }, [session, shownId]);

  // Each item that shows: it is opened, on this device alone, and the
  // context's button is as at first. Its context opens at its own top by
  // being a new element (the scroller's key, below), and no scroller is
  // moved here: moved in an effect, a new item was first drawn at the offset
  // of the one before, and was told of that depth as its own. That its
  // controls wait a moment is the model's, in the view itself, and that the
  // menu is shut is the record's.
  useEffect(() => {
    if (shownId === null) return;
    void session.markOpened(shownId);
    contextFront.value = false;
  }, [shownId, session, contextFront]);
  // And each question of a form that the model asks itself: its context is behind its button as at first.
  useEffect(() => {
    contextFront.value = false;
  }, [place, contextFront]);

  // The menu takes the focus as it opens, on the entry its bar marks for it,
  // one that starts no write (ItemBar's menuFocus), and is shut by a press
  // anywhere but in it and on the control that opened it; once it has shut,
  // that control has the focus again, where the shutting left the focus
  // nowhere (over.ts's focusGoesBack, as the stream's menus): this effect
  // runs once the page is painted, a frame after the shut, and a control
  // that was pressed to shut the menu keeps the focus, as does the
  // confirmation that the menu's Drop opened in the drawing that shut it.
  const menuShown = stood.menu;
  useEffect(() => {
    if (!menuShown) {
      // The control is brought into view only where a key shut the menu: after a pointer the focus moves nothing (over.ts's openerComesIntoView, of look/hand.ts's last hand).
      if (focusGoesBack(focusAtShut(document.activeElement, document.body))) opener.current?.focus({ preventScroll: !openerComesIntoView(lastHand()) });
      opener.current = null;
      return undefined;
    }
    root.current?.querySelector<HTMLElement>('.menu [data-focus="true"]')?.focus();
    const away = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Element) || target.closest(".menu") !== null || opener.current?.contains(target) === true) return;
      over.shutMenu();
    };
    document.addEventListener("pointerdown", away, true);
    // The menu moves by its keys, and shuts when the focus leaves it (look/menuKeys.ts).
    const unkeyed = menuKeys(root.current?.querySelector<HTMLElement>(".bar > .menu") ?? null, () => opener.current, () => over.shutMenu());
    return () => {
      document.removeEventListener("pointerdown", away, true);
      unkeyed();
    };
  }, [menuShown, over]);

  // The way back is the page's to say: the browser's own Back where the page
  // pushed this entry, and the stream in its place where the item was opened
  // by its link, with no entry of the page before it. A move of the pass
  // wrote no entry, so the way back leaves the pass in one step from
  // wherever it stands.
  const back = (): void => page.current.onBack();

  // After the pass has moved on, to the next item or back to one, the focus
  // goes to the new item's question, without scrolling: the control that had
  // it went with the item before. It is left alone where John has put it
  // outside this screen, as on a row of the list beside it, and where the
  // page began a new pass, whose screen is a new model.
  //
  // And where this screen is the page's one pane, an item that is first
  // shown takes the focus on its question too, where the focus stands
  // nowhere (the polish wave's audit 1, row 15): the row that opened it went
  // with the list, which this screen stands in the place of, and a reader
  // of the page and a keyboard would begin at the top of the document.
  const passed = useRef<{ model: ItemScreenModel | null; id: string | null }>({ model: null, id: null });
  useEffect(() => {
    const before = passed.current;
    passed.current = { model: current, id: shownId };
    const opens = opensWithTheFocus({ single: props.single === true, shownBefore: before.id !== null, shown: shownId !== null, focusNowhere: focusAtShut(document.activeElement, document.body) === "nowhere" });
    if (!opens) {
      if (current === null || before.model !== current || before.id === null || shownId === null || before.id === shownId) return;
      const active = document.activeElement;
      if (active !== null && active !== document.body && root.current?.contains(active) !== true) return;
    }
    root.current?.querySelector<HTMLElement>('[data-testid="panel-question"]')?.focus({ preventScroll: true });
  }, [current, shownId]);
  // And so once a form that the model asks itself has gone on to another of
  // its questions (J221): the question that comes takes the
  // focus as the question of an item that comes does, the control that had
  // it having gone with the question before, and under the same rule: not
  // where he has put the focus outside this screen.
  const placed = useRef<{ id: string | null; place: string | null }>({ id: null, place: null });
  useEffect(() => {
    const before = placed.current;
    placed.current = { id: shownId, place };
    if (shownId === null || before.id !== shownId || before.place === null || place === null || before.place === place) return;
    const active = document.activeElement;
    if (active !== null && active !== document.body && root.current?.contains(active) !== true) return;
    root.current?.querySelector<HTMLElement>(ASKED)?.focus({ preventScroll: true });
  }, [shownId, place]);
  // And so once the box of his words or the bridge's editor has come in the bar's place at his press on `Submit custom
  // response` or `Answer with a note` (CC-226; `view.opened`): the control he pressed went with the bar, and what came
  // takes the focus at its field, or at its first control where it has no field yet, under the same rule. But not the box
  // of a question of a series that only his words answer (CC-246), which stands there at once by no press of his on it, and
  // has no bar to go back to (`wordsAlone`, that question's bar): its question has the focus, and R gives it to the field.
  // It is given in the commit that draws the box, inside his press, so that a phone raises its keyboard; and on a touch screen a field
  // takes it only so (textFocus.ts; CC-278): the box is drawn anew each time the page is hidden, by no press of his.
  const opened = view?.opened ?? null, offers = view?.screen?.bar.type === "options" ? view.screen.bar : null;
  const wordsAlone = opened === "custom" && offers?.buttons.length === 0 ? offers : null;
  useLayoutEffect(() => {
    if (opened === null || wordsAlone !== null) return;
    const active = document.activeElement;
    if (active !== null && active !== document.body && root.current?.contains(active) !== true) return;
    const came = root.current?.querySelector<HTMLElement>('[data-testid="direct-text"], [data-testid="direct-questions"]') ?? null;
    const field = came?.querySelector<HTMLElement>("textarea") ?? null;
    if (field === null || mayFocus()) (field ?? came?.querySelector<HTMLElement>("button") ?? null)?.focus({ preventScroll: true });
  }, [shownId, opened]);
  // What he has entered of a question of the bridge, in that box or in its editor, is the session's to keep (core/item/wholeForm.ts, `entered`; CC-236), and
  // the screen has no copy of it: each change of it draws the screen again, as a purge of Positron text does, and the words in the box are its first answer's.
  // They stand as he typed them, and are judged and sent as the bridge takes them (`wordsSent`): an iPhone's keyboard puts a space after a word by itself,
  // under which Send took no press and Return did nothing.
  void signalOf(session.forms.entries).value;
  const entered = current?.entered() ?? null, words = entered?.[0]?.text ?? "", trimmed = wordsSent(words);

  // A pass that ended at an act of John's that closed the item it showed
  // (J104; the model's `closedOut`): beside a list the detail stands empty,
  // and in one pane the screen gives way to the list, by the way back, asked
  // for as that drawing is committed.
  // Where that pass ended by no press of his on this screen at that moment (`view.unasked`: hera's word came some
  // time after his press, or a write made elsewhere on the page took the item), the page is told first, in the effect before the one that asks for
  // the way back, so that the list which comes holds its rows as one that came by itself (stream/stillness.ts).
  const givesWay = props.single === true && view?.closedOut === true && view.unasked;
  useLayoutEffect(() => {
    if (givesWay) page.current.onGaveWay?.();
  }, [givesWay]);
  const leaves = props.single === true && view?.closedOut === true;
  useLayoutEffect(() => {
    if (leaves) page.current.onBack();
  }, [leaves]);

  // The item this screen shows now, for the session the press was made in;
  // null once its pass has ended, the screen has gone, or another pairing's
  // session has taken its place.
  const showing = (): string | null => (page.current.session === session ? model.value?.view.get().id ?? null : null);
  // The chat `chatId`, which hera opened or holds for the item `itemId`, by
  // a held Chat (`held`) or not, is pushed at its own tag's path, `chatTag`,
  // over the item. The entry beneath it is this item's own, which follows
  // the pass: so the chat's Back, its Next, its Done for now and a held
  // Chat's Undo come back to the item the chat was opened from, and not to
  // the one the pass began at. hera has been waited for by then: whether
  // the chat is still pushed, with what state, and what the session keeps of
  // a held Chat, is core's to say (chatPush).
  const pushChat = (itemId: string, chatId: string, chatTag: string, held: boolean): void => {
    const push = chatPush({ itemId, chatId, held, shownId: showing(), covered: sideScreenOf(page.current.state) !== null, shows: session.shows.get() });
    if (push === null) return;
    session.heldChatPushed.set(push.pushed);
    page.current.push({ name: "item", tag: chatTag }, push.state);
  };
  // The chat `chatId` that a held Chat on the item `itemId` named, Chat
  // about this or a No, then chat that hera holds: Chat was opened on the
  // item, which the session is told (S5.6), and the chat is pushed at its
  // tag. A chat whose path cannot be had while hera is not heard says so, on
  // the session's line, as a refusal does. A chat asked for with nothing
  // typed does not come here: the one opener of every list has told the
  // session and has the tag (openChat below).
  const showHeldChat = async (itemId: string, chatId: string): Promise<void> => {
    void session.chatOpenedOn(itemId);
    const found = await session.tagOf(chatId);
    if (found.tag === null) return session.line.set(found.line);
    pushChat(itemId, chatId, found.tag, true);
  };
  // What a text sheet's Send, or its Yes to hera's question, came to: a
  // sheet that has ended closes, where it is still the one open; the model is
  // told how it ended, with the item it was opened on, and closes that item
  // as answered and goes on from it where hera holds the write (S6.5, S6.9);
  // and the chat hera named for a No, then chat it holds is pushed. A sheet
  // John closed meanwhile pushes nothing, and is left to the strip.
  //
  // And the model is told of the Send before the sheet makes it, where the
  // sheet will send by its own rule (sheets.ts, `#send`): the item is then
  // the one he acted on in the drawing the flow's mark brings, and the panel
  // keeps its bar while hera is asked (the model's `sheetSending`). A Send
  // that came to nothing held takes that back (`sheetUnsent`).
  const textOut = (open: OpenText): boolean => {
    const state = open.text.state.get();
    const sends = !state.sending && state.closed === null && state.text !== "";
    if (sends) current?.sheetSending(open.itemId);
    return sends;
  };
  const afterText = async (open: OpenText, told: boolean, sent: Promise<void>): Promise<void> => {
    await sent;
    const ended = open.text.state.get().closed;
    if (ended === null) {
      if (told) current?.sheetUnsent(open.itemId);
      return;
    }
    const stillOpen = over.isOpen(open);
    if (stillOpen) over.close();
    current?.sheetEnded(open.itemId, ended, open.text.chatId);
    if (stillOpen && ended === "sent" && open.text.chatId !== null) await showHeldChat(open.itemId, open.text.chatId);
  };
  // The letter sheet's Send, which is the model's answer on the version on
  // screen: once the flow has taken it the sheet closes, and the model goes
  // on from the item. A refused Send leaves the sheet open on its line.
  const sendLetter = async (open: OpenLetters): Promise<void> => {
    await open.condition.send();
    if (open.condition.state.get().closed && over.isOpen(open)) over.close();
  };

  // The Send of the sheet `which` (S6.4, S6.9), as its Send button's press and
  // as the sheet's send key, Cmd-Return or Ctrl-Return (section 8); it says
  // whether the sheet has one: a text sheet's and a steward's letter sheet's.
  // More options and Drop's confirmation have none.
  // The Send of the sheet of a typed answer to a question of a form that the model asks itself (`local`): the words go to the model, which
  // keeps them as that question's answer and shows the next, and the sheet closes where they were kept. Nothing was sent: the model is told
  // of no Send, and does not go on from the item.
  const sendLocal = async (open: OpenText, path: "screen" | "keyboard"): Promise<void> => {
    await sendWords(open.text, path);
    if (open.text.state.get().closed !== null && over.isOpen(open)) over.close();
  };
  const send = (which: OpenSheet, path: "screen" | "keyboard" = "screen"): boolean => {
    switch (which.kind) {
      case "reply":
      case "no-then-chat":
        if (which.kind === "reply" && which.local === true) void sendLocal(which, path);
        else void afterText(which, textOut(which), which.text.send());
        return true;
      case "condition":
        void sendLetter(which);
        return true;
      default:
        return false;
    }
  };

  // The keys (section 8). An action of the key map, while this screen is in
  // front; it says whether the key was taken. What the screen takes is plain
  // code's to say (itemScreenKey of keys.ts), of what this drawing knows:
  // under a screen pushed over the item, on a chat whose own screen has not
  // yet said that it stands, and before the item is known, only Escape is
  // taken, and goes back; and while a write of this screen's is under way no
  // key answers or marks read. A key that answers or marks read is the
  // model's, which takes none while its controls wait; Reply, Chat and Pane
  // press the control itself, so that the key opens what the press opens,
  // with that control as the opener, and nothing where the control is absent
  // or disabled. Escape shuts what the record says stands over the item, and
  // a sheet's send key sends the sheet that is open and drawn (the record's
  // `standing`), wherever in it the focus is, and is not taken where none
  // with a Send is.
  //
  // The controls that start a write are drawn waiting while such a write is
  // under way, and while the model says they wait (waitDrawn of keys.ts).
  // And what the screen hands its keys of this drawing is plain code's too
  // (itemKeyState): the write under way, and whether an answer is armed.
  const holds = waitDrawn(busy.value, view?.waits === true);
  // The field's Send, as the sheet's: the model is told before the value sends, and of what the Send came to; a
  // value whose Send has ended gives way to a new one. `path` says how it was given: by his press on Send, or by a key.
  const sendField = (path: "screen" | "keyboard"): boolean => {
    const item = view?.screen?.item ?? null;
    if (typed === null || item === null || shownId === null) return false;
    // The field of a question that the model asks itself: its Send keeps his words as that question's answer, and nothing is sent but the
    // form's one write where they are its answer that sends it (J255, J258), which the model makes, by his press alone on a risky form.
    if (asksItself) {
      void sendWords(typed, path).then(() => {
        if (typed.state.get().closed !== null) fieldSends.value += 1;
      });
      return true;
    }
    const open: OpenText = { kind: "reply", text: typed, itemId: shownId, positron: item.positron, opener: null };
    void afterText(open, textOut(open), typed.send()).then(() => {
      if (typed.state.get().closed !== null) fieldSends.value += 1;
    });
    return true;
  };
  // Under the empty field of a question that came back whose words hera serves none of, a Positron item's: that the reply is to be typed again.
  const backWithoutWords = view?.screen?.item !== undefined && wordsLost(view.screen.item);
  const typedAgainLine = typedNow !== null && typedNow.text === "" && backWithoutWords ? L.typedAgain : null;
  const field: TypedField | undefined = typed === null || typedNow === null ? undefined : {
    text: typedNow.text, sending: typedNow.sending, state: typedState(typedNow.text, typedNow.asksCommand ? null : typedNow.line ?? typedAgainLine, typedNow.sending),
    command: typedNow.asksCommand ? typedNow.line ?? L.sendAsCommand : null,
    onType: (text) => {
      typed.type(text);
      return typed.state.get().text;
    },
    onSend: (path) => void sendField(path),
    onCommand: (yes) => {
      const item = view?.screen?.item ?? null;
      if (item === null || shownId === null) return;
      const open: OpenText = { kind: "reply", text: typed, itemId: shownId, positron: item.positron, opener: null };
      void afterText(open, yes && textOut(open), typed.answerCommand(yes)).then(() => {
        if (typed.state.get().closed !== null) fieldSends.value += 1;
      });
    },
  };
  // The boxes of a choice of several (CC-179, J202): where the item in front is a question that takes several of its options
  // (the bar's `several`), the screen hands its bar the boxes he has checked, which the session keeps by the item (core's
  // Checks), so that they stand after a step away and back and after an Undo of his answer. A press on a box is the model's,
  // which sends nothing; Submit is the model's too, and sends what is checked. On a step of a form it is the step's Next;
  // but on the question of a form that the model asks itself whose answer sends the form (J255; `view.whole.sends`) it
  // is Submit, which sends the form. While the bar he pressed on is kept in its place, the boxes are drawn as they last
  // stood on that bar, inert: the item may be another question by then, a form's next step, whose own boxes are none of
  // these.
  const livesBoxes = view !== null && view.screen !== null && takesBoxes(view.screen.bar);
  const boxesBar = livesBoxes || (view !== null && view.kept !== null && takesBoxes(view.kept.bar));
  void signalOf(session.checks.changes).value;
  const stoodBoxes = useRef<{ id: string; checked: string[] } | null>(null);
  const boxesOf = (): Boxes | undefined => {
    const item = view?.screen?.item ?? null;
    if (!boxesBar || item === null || shownId === null) return undefined;
    const checked = livesBoxes ? session.checks.checked(item) : stoodBoxes.current?.id === shownId ? stoodBoxes.current.checked : [];
    if (livesBoxes) stoodBoxes.current = { id: shownId, checked };
    return { question: item.ask, checked, cleared: livesBoxes && session.checks.cleared(item), step: item.form !== null && !item.form.review && view?.whole?.sends !== true,
      onToggle: (key) => {
        current?.toggleOption(key);
        return session.checks.checked(item).includes(key);
      },
      onSubmit: (clicks) => void current?.submitChecked("screen", clicks) };
  };
  const boxes = boxesOf();
  const press = (which: "reply" | "chat" | "pane"): boolean => {
    // R on a question that only his words answer: the field of his answer takes the focus, which is what its row's Reply comes to.
    if (which === "reply" && fieldOf() !== null) {
      fieldOf()?.focus();
      return true;
    }
    const control = root.current?.querySelector<HTMLButtonElement>('button[data-testid="' + PRESSED[which] + '"]') ?? null;
    if (control === null || control.disabled) return false;
    control.click();
    return true;
  };
  const stands = (): ItemKeyState => itemKeyState({ model: current !== null, covered, chat: view?.screen?.item.kind === "chat", busy: busy.value,
    armedKey: view?.armedKey ?? null });
  // The field of a typed answer has two keys of its own while it holds the focus and nothing stands over the item, which
  // plain code says (typedFieldKey of keys.ts): its send key sends it, where its Send takes a press, and Escape leaves it,
  // the text kept. Every other key, and both where the field has no focus, is the screen's as ever.
  const fieldKey = (action: KeyAction): boolean => {
    const box = fieldOf();
    switch (typedFieldKey(action, { focused: box !== null && document.activeElement === box, over: over.standing !== null || stood.menu,
      canSend: field !== undefined && field.state.canSend && holds === false })) {
      case "send": return sendField("keyboard");
      case "leave":
        box?.blur();
        return true;
      default: return false;
    }
  };
  const onKey = (action: KeyAction): boolean => itemScreenKey(action, stands(), {
    input: () => current?.touched(),
    answer: (key) => void current?.key(key),
    skip: () => current?.skip(),
    previous: () => current?.previous(),
    press,
    markRead: () => void current?.markRead(false),
    flag: () => {
      const shown = view?.screen?.item;
      if (shown === undefined || !offersFlag(shown, session.local.get())) return false;
      void current?.flag();
      return true;
    },
    page: (pages) => {
      const box = scroller.current;
      box?.scrollBy({ top: pages * box.clientHeight });
    },
    undo: () => void current?.undo(),
    shut: () => over.shut(),
    // Escape lets the box of his words or the note's editor go first, what he entered there kept, and only then an armed answer (CC-236): a second Escape goes back.
    disarm: () => current?.shutOpened() === true || current?.disarm() === true,
    back,
    send: () => {
      const standing = over.standing;
      if (standing !== null) return send(standing, "keyboard");
      // The send key sends the box of his words, as Return in it does (CC-236, John's J115), whatever the question's risk.
      if (opened === "custom") {
        if (holds !== false) return false;
        void current?.sendCustom(trimmed);
        return true;
      }
      // With no sheet over the item, the send key made on a box of a question that takes several (keyStep of keys.ts) submits its checked
      // boxes, where Submit takes a press.
      if (!livesBoxes || boxes === undefined || boxes.checked.length === 0 || holds !== false || stood.menu) return false;
      void current?.submitChecked("keyboard");
      return true;
    },
    field: fieldKey,
  });
  // The page's key listener finds this screen for as long as it stands, and
  // always its latest drawing's handlers. A sheet or the menu, open over the
  // item, lets only Escape and a sheet's send key through: the taker reads
  // that off core's record at each press (takerOf), and this screen says
  // nothing of it. An answer is armed while the screen says which, and none
  // while it takes no key of its row. While a chat's screen stands in this
  // one's place the taker is that screen's (detailTaker): the keys are a
  // chat's, and what lies over the screen is what stands over the chat.
  // (Until J255 a bare Return here submitted the review of a form that the
  // model asks itself; there is no review, and his answer to the form's last
  // question sends it, by a key too where the form is routine.)
  const taking = useRef({ onKey, armed: false });
  taking.current = { onKey, armed: stands().armed };
  const keys = props.keys;
  useEffect(() => {
    const taker = detailTaker(takerOf(over, { armed: () => taking.current.armed, act: (action) => taking.current.onKey(action) }), () => chatKeys.current);
    keys.current = taker;
    return () => {
      if (keys.current === taker) keys.current = null;
    };
  }, [keys, over]);

  // The chat this screen has in front in this drawing, under the chat's own
  // screen or under a side screen that stands in its place; null where the
  // item in front is no chat, and before the item is known. The session
  // keeps that chat's model for as long as this says the chat, whether a
  // screen holds the model or not (useChatKept): from the drawing that
  // first has the chat, which is before a side screen can come over it,
  // until the pass has left the chat or this screen has gone. Nothing is
  // said as a side screen comes or goes, so the chat's screen that is drawn
  // again when one has gone takes the model it gave back at whatever moment
  // its own effect runs, before or after any of this screen's.
  const chatInFront = view?.screen?.item.kind === "chat" ? view.screen.item.id : null;
  useChatKept(session, chatInFront);

  // A screen pushed over the item stands in the item's place, over a chat
  // as over any other item: the pane of a session, a session's detail, a
  // steward's or a topic, each the page's to draw, around what is pinned
  // here. Nothing of the item is drawn under it. Its entry is its own and
  // follows no pass: the item's entry beneath it takes the item the pass
  // came to once that screen has gone.
  if (covering !== null) return <>{typeof props.side === "function" && props.side(<>{props.room}{props.pinned}</>)}</>;
  const screen = view?.screen ?? null;

  // The pane of the session that asks the item, pushed over the item by its
  // word; and where the item's header leads (S10.7), which is core's to say
  // of the item and the fleet as they stand at the press (detailAskedBy): its
  // steward's detail or its session's, pushed over the item by the state
  // that names it.
  const asking = screen === null ? null : paneSession(screen.item);
  const pane = asking === null || shownId === null ? null : (): void => props.over({ v: 1, item_id: shownId, session_id: asking, view: "pane" });
  const leads = (item: Item): SideScreen | null => {
    const asked = detailAskedBy(item, session.fleet);
    return asked === null ? null : screenOf(asked);
  };
  // Flag, where the item offers it (J272): the head's control and More's entry are S's one act, the model's, which goes on as Mark read does.
  const flagIt = screen === null || !offersFlag(screen.item, signalOf(session.local).value) ? null : (): void => void current?.flag();
  const asker = screen === null || leads(screen.item) === null ? null : (): void => {
    const opens = leads(screen.item);
    if (opens !== null) props.over({ ...stateFor(opens) });
  };

  // A chat is an item, and opens here by its tag: its own screen is drawn in
  // this one's place (ui/chat/ChatScreen.tsx), for the chat as this screen's
  // model shows it, in the pass this screen walks.
  if (screen !== null && screen.item.kind === "chat") {
    return <ChatScreen app={app} session={session} chat={screen.item} state={props.state} hidden={props.hidden} now={now} timeZone={timeZone} size={props.size}
      over={props.over} inspector={props.inspector} status={props.status}
      onBack={back} onNext={(late) => current?.goOnFrom(screen.item.id, late === true)} onPane={pane} pinned={props.pinned} keys={chatKeys} />;
  }

  // A write that leaves its item on screen: the controls that start one wait from the press until it has its answer.
  const during = async (write: () => Promise<unknown>): Promise<void> => {
    busy.value = true;
    try {
      await write();
    } finally {
      busy.value = false;
    }
  };

  // Chat where it types nothing (S6.9): hera opens the chat, and it is
  // pushed. hera is asked by the one opener of a chat asked from a list
  // (openChatFromList of core/app/openChat.ts), as the item's: the item's
  // own chat with no session named (C3.3), and the chat of the session
  // `sessionId` where one is (C3.4). No chat comes with the line said on the
  // session's line; the chat that comes was opened on the item, which that
  // opener has told the session, and is pushed unheld.
  const openChat = async (item: Item, sessionId: string | null): Promise<void> => {
    const opened = await openChatFromList(session, { item, sessionId });
    if (opened.chatId !== null) pushChat(item.id, opened.chatId, opened.tag, false);
  };
  // The menu's Chat with the session (S7.8; C3.4): hera opens the chat of
  // the session that asks the item, or makes it, with nothing typed and
  // nothing held, and it is pushed.
  const chatWithSession = async (item: Item): Promise<void> => {
    const asking = paneSession(item);
    if (asking !== null) await openChat(item, asking);
  };
  // The bar's Chat, as escapeAction decides it: the session's chat, opened
  // with nothing typed; or Chat about this, the model's held Chat on the
  // version on screen, whose chat is pushed once hera has taken it, and
  // whose refusal the model shows on the session's line. No, then chat asks
  // for its text first, in its sheet.
  const chat = (event: MouseEvent): void => {
    if (screen === null || current === null) return;
    switch (chatAction(screen.item)) {
      case "noThenChatSheet":
        if (versionNow() !== null) over.open(view, { kind: "no-then-chat", text: new TextSheet(session.flow, "noThenChat", versionNow) }, pressed(event));
        return;
      case "openChat":
      case "ownChat":
        void during(() => openChat(screen.item, null));
        return;
      case "heldChat":
        void during(async () => {
          const held = await current.chatAboutThis();
          if (held !== null && held.chatId !== null) await showHeldChat(screen.item.id, held.chatId);
        });
        return;
      default:
        return;
    }
  };

  // The version on screen at the moment it is asked for: what a sheet's Send
  // goes against is read at the tap, never when the sheet opened (7.6).
  const versionNow = (): Shown<Item> | null => current?.view.get().shown ?? null;

  // The bar's Reply, as escapeAction decides it: a steward's letter sheet,
  // which opens on the letter and the condition the session keeps of its
  // item and whose Send is the model's answer with a condition, or the text
  // sheet.
  const reply = (event: MouseEvent): void => {
    const shown = versionNow();
    if (shown === null || current === null) return;
    // On a question of a form that the model asks itself, the Reply's sheet takes his words as that question's answer (core's `formWords`).
    if (asksItself) {
      over.open(view, { kind: "reply", text: formWords(versionNow, current.keptWords(), formAnswer(current)), local: true }, pressed(event));
      return;
    }
    switch (replyAction(shown.item)) {
      case "letterSheet": {
        const condition = new Condition({ answer: (version, key, letterCondition) => current.answerWithCondition(version, key, letterCondition) }, versionNow, session.letters);
        over.open(view, { kind: "condition", condition }, pressed(event));
        return;
      }
      case "textSheet":
        over.open(view, { kind: "reply", text: new TextSheet(session.flow, "reply", versionNow) }, pressed(event));
        return;
      default:
        return;
    }
  };
  // More opens the menu, and shuts it.
  const toggleMenu = (event: MouseEvent): void => {
    if (!stood.menu) opener.current = pressed(event);
    over.toggleMenu(view);
  };
  // An entry of the menu, which then shuts. Drop is sent only once John has
  // confirmed it: the entry opens its confirmation, whose way back is the
  // control that opened the menu. Copy id says what became of the copy on the
  // page's passing notice, as core has it (copyId of core/app/copyId.ts; J62).
  const act = (which: MenuAct): void => {
    const from = opener.current;
    over.shutMenu();
    switch (which) {
      case "read": return void current?.markRead(false);
      case "flag": return void current?.flag();
      case "noise": return void current?.markRead(true);
      case "copy": return void (shownId === null ? undefined : copyId(shownId, copyText, session.line));
      case "chat": return void (screen === null ? undefined : during(() => chatWithSession(screen.item)));
      case "drop": return void over.open(view, { kind: "drop" }, from);
    }
  };

  const actions: BarActions = {
    answer: (key, clicks) => void current?.tapOption(key, clicks),
    confirm: () => void current?.key({ type: "confirm" }),
    reply,
    chat,
    more: () => void during(async () => current?.more()),
    // The sheet of every option opens where the model says it does, which begins the wait of every option anew (U1).
    moreOptions: (event) => {
      if (current?.moreOptions() != null) over.open(view, { kind: "more-options" }, pressed(event));
    },
    // Of a question of Pi's question bridge that one tap answers (CC-226): `Submit custom response` and `Answer with a note` put the box of
    // his words or the editor in the bar's place, where the model says it stands (`view.opened`), and `Skip this question` answers it.
    // On a poll of suggested replies (CC-234; J265) the sheet of his words, the item's Reply, as Reply would open it.
    custom: (event) => {
      const shown = versionNow();
      if (shown !== null && customReply(shown.item)) reply(event);
      else void current?.openCustom();
    },
    note: () => void current?.openEditor(),
    skipAnswer: (clicks) => void current?.skipQuestion(clicks),
    context: () => {
      contextFront.value = !contextFront.value;
    },
    pane,
    notAQuestion: () => void current?.markRead(true),
    // Next, which the bar draws for a notice and for an item that closed while John read it, and for no other (J104).
    next: () => current?.next(),
    showNewVersion: () => current?.takeNewVersion(),
    // Try again and Answer differently, of the notice of an answer that was not delivered (C8.21; J90): the bar waits while hera is asked.
    redeliver: (act) => void during(async () => current?.redeliver(act)),
    // Chat with the session, under the line of an answer that settled uncertain or not applied: the menu's own act, for an item a session asks.
    ...(screen === null || paneSession(screen.item) === null ? {} : { sessionChat: () => void during(() => chatWithSession(screen.item)) }),
  };

  // How far the context was scrolled, of its whole length.
  const scrolled = (event: Event): void => {
    const box = event.currentTarget;
    if (!(box instanceof HTMLElement)) return;
    // Where it stands now, for the drawing that puts a kept bar in the panel (above).
    scrolledTo.current = { id: shownId, top: box.scrollTop };
    if (box.scrollHeight > 0) current?.scrolled(((box.scrollTop + box.clientHeight) / box.scrollHeight) * 100);
  };
  // A press on the screen is John's input, as a key is (itemKey's `input`):
  // the model looks once more where a Positron item's text is not there.
  const touched = (): void => current?.touched();

  // The sheet that stands over the item in this drawing, drawn.
  const closeSheet = (): void => over.close();
  const drawSheet = (): VNode | null => {
    const open = stood.sheet;
    if (open === null || current === null || screen === null) return null;
    const question = screen.content.question;
    switch (open.kind) {
      case "reply":
      case "no-then-chat":
        return <ReplySheet kind={open.kind} sheet={open.text} question={question} opener={open.opener} onSend={(path) => void send(open, path)}
          onCommand={(yes) => void afterText(open, yes && textOut(open), open.text.answerCommand(yes))} onCancel={closeSheet} />;
      case "condition":
        return <ConditionSheet sheet={open.condition} question={question} options={view?.shown?.item.options ?? []} opener={open.opener}
          onSend={() => void send(open)} onCancel={closeSheet} />;
      case "more-options":
        if (screen.bar.type !== "options" || screen.bar.moreSheet === null) return null;
        return <MoreOptionsSheet model={current} options={screen.bar.moreSheet} risky={screen.bar.armed} busy={holds} opener={open.opener}
          onClose={closeSheet} />;
      case "drop":
        return <DropConfirm model={current} item={screen.item} opener={open.opener} onCancel={closeSheet} onConfirm={(write) => {
          closeSheet();
          void write();
        }} />;
    }
  };

  // The bar he pressed on, while the screen keeps it in place (`ItemView.kept`): the panel's layout is that bar's still, its Context button with it.
  const kept = view?.kept ?? null;
  const offered = screen !== null && offersContext(kept === null ? screen.bar : kept.bar, short.value);
  const front = offered && contextFront.value;
  // The pass has ended beside the list (the model says so, `view.ended`): the pane
  // is empty then, and its bar holds what an empty detail's holds, the inspector's button alone. John's word of
  // 2026-12-03 (J126): "If the inbox is empty, there should be no content on the right." Until then the line stood
  // there with a Review; and after it, for some hours, a Back, a position, two chevrons and a More over nothing, the
  // down chevron and More not to be pressed and saying no reason. In one pane the bar stays: its Back is the way out.
  const ended = screen === null && view?.ended === true && !leaves && props.single !== true;
  // The panel, pinned under what scrolls or, where the item is one page, the last part of it. The context behind or in
  // front of its button has the pane's own layout, and no page.
  const paged = flows && !offered;
  // A question of Pi's question bridge that one tap answers (`tapsDirect`; CC-222, John's J245) has the screen of any
  // question, its answer bar of the question's own options and its context, with what the editor shows over its
  // choices read alone (DirectContext). Since CC-226 (J252) that is a question of one choice whatever else it allows.
  // Where it allows his typed words, the bar's `Submit custom response` puts the box of them in the bar's place, under
  // the same context (`view.opened`, `custom`); where it allows a note, `Answer with a note` puts the editor there.
  const bridged = screen?.bar.type === "options" ? screen.item.direct : undefined;
  // A series of them that hera serves as a form (CC-246; John's J270) the model asks itself, and each of its questions is drawn so, whatever it
  // takes: its boxes where it takes several, and the box of his words at once where only they answer it.
  const tapped = screen !== null && bridged !== undefined && (tapsDirect(screen.item) || asksItself) && opened === null;
  const custom = screen !== null && bridged !== undefined && opened === "custom" ? bridged : undefined;
  const direct = tapped || custom !== undefined ? undefined : bridged;
  // Whether his answer to a question of a form that the model asks itself only keeps it, the next question showing.
  const keeps = view?.whole != null && !view.whole.sends;
  const panel = screen === null || direct || custom ? null
    : <Panel screen={screen} armedKey={view?.armedKey ?? null} contextOffered={offered} contextFront={front} busy={holds} collapsed={null} actions={actions} headed flows={paged} kept={kept} field={field} boxes={boxes} />;
  return (
    <div class="item" data-testid="item" data-item={shownId ?? undefined} data-bar={screen?.bar.type} data-positron={flag(positron)}
      data-context-behind={flag(offered && !front)} data-context-front={flag(front)} data-flow={flag(paged)} data-waits={flag(view?.away === true)} ref={root} onPointerDown={touched}>
      <ItemBar position={view?.position ?? null} onBack={back} onPane={pane} onPrevious={view?.hasPrevious === true ? () => current?.previous() : null} onNext={shownId === null ? null : () => current?.skip()}
        ended={ended}
        menu={screen === null ? [] : itemMenu(screen.item, flagIt !== null)} menuOpen={menuShown} onMenu={toggleMenu} busy={holds} onAct={act} inspector={props.inspector} status={props.status} />
      {/* What the item's bar says now, while the bar he saw is kept in its place, seen and inert (`kept.seen`): laid over
          the screen's head, a part of no height, where no option of the panel stands. */}
      {screen !== null && kept !== null && kept.seen && (
        <div key="was" class="item-was" data-testid="item-was">
          <AnswerBar bar={overTheHead(screen.bar)} itemId={screen.item.id} offlineLine={screen.offlineLine} armedKey={null} contextOffered={false} contextFront={false} busy={holds}
            actions={actions} />
        </div>
      )}
      {props.pinned}
      {/* John's words of 2026-12-03 (J121, J124): the title, its metadata, the answers, and then what the question says. */}
      {screen !== null && !paged && <Context part="top" screen={screen} earlier={view?.earlier ?? null} notDelivered={view?.notDelivered ?? null} keptBar={kept?.bar ?? null} timeZone={timeZone} origin={location.origin} onSession={asker} onFlag={flagIt} flagBusy={holds} captureOpen={false} onCapture={() => undefined} />}
      {screen !== null && !paged && panel}
      {/* A scroller of its own for each item, and for each question of a form that the model asks itself, so that each opens at its own top. */}
      <div key={(shownId ?? "none") + (place === null ? "" : " " + place)} class={screen === null ? "scroll scroll--last item-scroll" : "scroll item-scroll"} ref={scroller} onScroll={scrolled}>
        {/* One page: the title and its metadata, then the panel, in what scrolls. */}
        {screen !== null && paged && <Context part="top" screen={screen} earlier={view?.earlier ?? null} notDelivered={view?.notDelivered ?? null} keptBar={kept?.bar ?? null} timeZone={timeZone} origin={location.origin} onSession={asker} onFlag={flagIt} flagBusy={holds} captureOpen={false} onCapture={() => undefined} />}
        {screen !== null && paged && panel}
        {/* The step of a form, over the box or the editor that stands in its panel's place, as the panel says it. */}
        {screen !== null && panel === null && screen.content.step !== null && <p class="panel-step" data-testid="panel-step">{screen.content.step}</p>}
        {screen !== null && direct && view?.shown && <DirectQuestions key={direct.opening} direct={direct} shown={view.shown}
          answers={entered} onAnswers={(answers) => current?.enter(answers)}
          busy={holds} holdMs={current?.directHoldMs() ?? 3000} risk={screen.item.risk.level} step={keeps}
          submit={(version, answers, clicks) => void current?.submitDirect(version, answers, clicks)}
          onCancel={opened === "note" ? () => void current?.cancelOpened() : undefined} />}
        {screen !== null && (tapped || custom !== undefined) && bridged !== undefined && <DirectContext direct={bridged} ask={screen.item.ask} step={asksItself} />}
        {screen !== null && custom !== undefined && view?.shown && <DirectText text={words} limit={custom.textLimit}
          valid={fitsDirect(custom, [{ text: trimmed }])} busy={holds} risk={screen.item.risk.level} step={keeps} skipped={wordsAlone?.given === "skip"}
          beside={boxes === undefined ? "" : screen.bar.type === "options" ? screen.bar.buttons.filter((one) => boxes.checked.includes(one.key)).map((one) => one.label).join(", ") : ""}
          onInput={(typed) => current?.enter([{ text: typed }])} onSend={(clicks) => void current?.sendCustom(trimmed, clicks)}
          onCancel={wordsAlone === null ? () => void current?.cancelOpened() : undefined}
          onSkip={wordsAlone?.skips === true ? (clicks) => void current?.skipQuestion(clicks) : undefined} />}
        {/* What a form that the model asks itself holds answered of its other questions, under the question it asks (J255): each answer of his a way back to its question. */}
        {screen !== null && view?.whole != null && view.whole.answers.length > 0 && <FormReview rows={view.whole.answers} busy={holds} onChange={(question) => void current?.changeAnswer(question)} />}
        {screen !== null && !direct && <Context part="body" screen={screen} keptBar={kept?.bar ?? null} timeZone={timeZone} origin={location.origin} onSession={asker} captureOpen={shownId !== null && captureOf.value === shownId}
          onCapture={() => { captureOf.value = captureOf.value === shownId ? null : shownId; }} />}
      </div>
      {drawSheet()}
    </div>
  );
}
