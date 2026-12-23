// A chat's screen (the system design's S7.2 to S7.7; the design, 7.3, 7.7 and
// section 8; the look-and-feel addendum, 3.2 and 4.13), which the item's
// screen draws for an item of kind `chat`: the chat is an item, opens at the
// item's route by its tag, and stands in the pass that screen walks.
// ChatView.swift, carried; what differs is said here.
//
// The screen is its bar, what the frame pins under a bar, the list, and the
// pinned bottom, with the composer and what stands around it. What a chat
// is, which messages it lists and what a send does are core's
// (chat/model.ts); this file keeps what only a screen has:
//
// - the chat's one model in this tab, which the session keeps: taken when
//   the screen comes, given back once when it goes, and read when it is
//   taken. A side screen pushed over the chat, a pane, a detail or a topic,
//   stands in this screen's place, so this screen goes and gives the model
//   back; the screen that draws this one, the item's, has the chat covered
//   for as long as it has the chat in front, by the hook this file gives it
//   (useChatKept), and the session keeps the model as it is (coverChat of
//   app/session.ts). The screen that comes when the side screen has gone is
//   given that same model, with the messages it lists and what John had
//   typed, a Positron chat's half-typed words among them, which live in the
//   model alone; it reads the model as any screen does that takes one.
//   A personal chat is read again each time the page may show Positron
//   text again, as when it comes back to the front; a Positron chat that a
//   screen shows is read again then by the session itself (app/session.ts);
// - the record of what the list drew (chat/drawn.ts), which the list writes
//   after each render and a tap on a control that sends reads (tap.ts), so
//   that a message names what John had read and never what the model holds
//   by then (7.7). The record is made for this chat's id, which each tap
//   taken of it names, and the model sends under no tap of another chat's;
// - where the list stands (chat/scroll.ts): the record is made here, with
//   the page's clock. The list's own adapter (listScroll.ts), which the list
//   attaches to its element, tells the record of every scroll and makes the
//   moves it answers with; this screen moves nothing. It says nothing of
//   where the chat opens, which is its end (J226); asks the model for
//   earlier messages when John scrolls near the top; draws whether the list
//   stands at its end as the adapter last said of this record; and takes the
//   list to its end at John's own acts, his focus in the composer, a send, a
//   chip and Send again, through the adapter (S7.2). And it tells the record
//   what else is his own, which no mouse at rest on the list holds back
//   (CC-213; the record's `his`): each key he types in the composer, each
//   key the chat takes, and each drawing in which a write of the bottom's or
//   of the list's is on its way, and the first after it;
// - the list's write controls (chat/listControls.ts): which of Undo and Send
//   again stands under a message, and whether they wait, asked in each
//   drawing; every write the list starts is begun through that record, inside
//   the act, once the tap has been taken. A step of the list's scroll that
//   leaves its rows elsewhere on screen, or changes its box, leaves every
//   control elsewhere, and the record is told of it, so that the controls
//   wait anew; Send again's write is therefore begun before the list goes to
//   its end. The record also follows the clock of the chat's bottom, whose
//   moves change the list's box;
// - that he opened the chat is the item's screen's to note, as for any
//   item. That he has seen it is noted nowhere any more (J226): the mark of
//   the last message seen only said where the chat opened;
// - the bottom's own writes (chat/bottom.ts): Send, a chip, a quick reply of
//   John's own and a confirmation's Send are each begun through that record,
//   inside the act, once the tap has been taken, and held until the write
//   has its answer. Which of John's own replies stand, and whether they take
//   a tap, is core's (chat/replies.ts), asked in each drawing with his list
//   as the session's settings hold it, and with whether a pinned panel
//   offers options. A change of that list while the chat stands, as his
//   editor in another tab makes one, changes the strip's words where they
//   stood: core watches the settings for it, and the model is told that its
//   bottom moved;
// - where a chat that is not listed says so: under its composer, by the
//   model's one line, where every line of the model's stands (the design,
//   7.3). The list is handed none of it, so the line shows once;
// - the questions pinned over the composer (PinnedQuestions.tsx; core's
//   chat/questions.ts): the open questions of the chat's session, each on
//   the item screen's panel, collapsed while John writes. Their one list is
//   held for this screen by that file's hook; this screen wires their
//   presses to core. An option's tap, on its bar or in the sheet of every
//   option, and Chat about this are writes of the bottom's, begun through
//   its record as a chip's is, so that everything in the bottom waits while
//   one of them is out; a tap answers the version on screen, by the list.
//   Reply and No, then chat open the one-line text sheet, a steward's Reply
//   its letter sheet and More options the sheet of every option (John's
//   J60; QuestionSheet of PinnedQuestions.tsx), over the chat, where the
//   list says the press opens one, on the version the list gives at each
//   Send; after any of them the chat stays as it is. A question that left
//   the stream offers Next, which goes on from the chat, and Pane pushes the
//   pane of the session that asks, over the chat. No key answers a pinned
//   question;
// - the bottom under a resting pointer (chat/ground.ts, chat/held.ts): the
//   questions pinned over the composer, the chat's own chips, John's own
//   replies and the control under an empty composer come, go and change by
//   hera's word only where no mouse rests on the ground the change would
//   take, cover or move. Core's record says what is drawn of them in each
//   drawing; this screen tells it where the mouse stands, as its root hears
//   it, and how each drawing was laid out (bottomLaid.ts), before the page
//   is painted, and draws again at once where the record says so. A part
//   that is drawn as it stood takes no press. What his own answer brings,
//   by a pinned question or by a chip, is no such change, whenever hera
//   brings it: the screen tells the record of each answer at its press, and
//   in each drawing which of them is on its way still. What the model, the
//   pinned list and the sheets are asked is always of the chat as it is;
// - whether John writes (chat/writing.ts): core's record decides, one for a
//   session's chat, asked in each drawing with whether the chat takes text.
//   The screen tells it where the focus went and where a pointer came down,
//   each by the part of the chat it landed on (part.ts), when a pointer was
//   lifted, in the screen or anywhere else of the window, and what took the
//   focus the composer lost; it says of itself only what the record answers;
// - what stands over the chat (chat/over.ts): the confirmation hera asks
//   for, which the model opens and this screen draws while core's record
//   says so (never for a quick reply of John's own, which his press
//   confirmed: J253), and which is cancelled when the root is covered, and when hera
//   asks for it behind a pinned question's sheet. Its Send
//   waits with the bottom, as the model's view says in each drawing: hera's
//   answer brings the confirmation, and no press of John's. And a pinned
//   question's sheet, which that record opens, keeps to its question, and
//   closes under the cover; the Send of a text sheet and of a letter sheet,
//   the button's and the send key's, closes it once hera holds the write or
//   the device cannot tell, and a tap in the sheet of every option closes
//   that sheet and answers. And the bar's menu, More, which that record
//   opens and shuts: it takes the focus as it opens, is shut by a press
//   anywhere but in it and on its button, and by Escape, and gives the
//   focus back to its button where the shutting left the focus nowhere, as
//   an item's menu does; its Copy id copies the chat's id, and says what
//   became of the copy on the page's passing notice, as core has it (copyId
//   of core/app/copyId.ts; J62), and its Flag leaves the chat as the
//   bottom's does, whatever the bottom shows (J272);
// - where the chat goes on to (chat/goOn.ts): back, where it was pushed over
//   an item's screen, and else on through the pass the item's screen walks.
//   Leaving the chat writes through the model and goes on at once; a send
//   that goes on, and an Undo that goes back, do so only while this screen
//   still shows the chat the press was made on;
// - the keys (section 8's Chat row): the page's one key listener hands this
//   screen the key map's actions while it stands, through the detail's one
//   taker, which this screen gives its hands (ui/keys.ts): each key goes to
//   the hand of the control of the same name; under the confirmation and
//   under the bar's menu only Escape is the chat's, and under a pinned
//   question's sheet Escape and the sheet's send key.
//
// The strip is the page's: the frame hands it in with what it pins, inside
// the foot band, which the sheet puts at the screen's foot, under the
// bottom, so that none of its steps changes the list's box (chat.css; J95). Undo under a message is the
// session's Undo on a chat, which goes back to the item beneath where the
// write undone is the held Chat that pushed this chat over it.
//
// Every record here is a session's own chat's: a session that is replaced,
// and a pass that moves on to another chat, begin with new ones.
import { signal, useSignal } from "@preact/signals";
import type { ComponentChildren, VNode } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef } from "preact/hooks";
import { copyId } from "../../core/app/copyId";
import type { InboxApp } from "../../core/app/inboxApp";
import type { KeyAction } from "../../core/app/keyMap";
import type { HistoryState } from "../../core/app/routes";
import type { InboxSession } from "../../core/app/session";
import { BottomWrites } from "../../core/chat/bottom";
import { DrawnList } from "../../core/chat/drawn";
import type { ShownAtTap } from "../../core/chat/drawn";
import type { ChatEntry } from "../../core/chat/entries";
import { answerTaken, goesOn, leaveAndGoOn, repliesPark, thenIfStillShown } from "../../core/chat/goOn";
import { BottomHeld, LEAVE } from "../../core/chat/ground";
import type { At } from "../../core/chat/ground";
import { CHIPS, REPLIES, bottomDrawn, bottomParts, bottomPending, questionKey, sameBottomPart } from "../../core/chat/held";
import type { BottomValue } from "../../core/chat/held";
import { ListControls } from "../../core/chat/listControls";
import type { ChatModel } from "../../core/chat/model";
import { ChatOver } from "../../core/chat/over";
import type { OpenChatSheet } from "../../core/chat/over";
import { offersOptions } from "../../core/chat/questions";
import { chipsDrawn, ownReplies, watchOwnReplies } from "../../core/chat/replies";
import type { OwnReplies } from "../../core/chat/replies";
import { ChatList } from "../../core/chat/scroll";
import { Writing } from "../../core/chat/writing";
import type { ChatPart } from "../../core/chat/writing";
import type { TypeSize } from "../../core/item/answerBar";
import { ConditionSheet as Condition, TextSheet } from "../../core/item/sheets";
import { offersFlag } from "../../core/stream/local";
import { focusAtShut, focusGoesBack, openerComesIntoView } from "../../core/stream/over";
import { navigationTitle } from "../../core/stream/row";
import type { Item } from "../../core/wire/item";
import type { JsonValue } from "../../core/wire/json";
import { copyText, pointerCanRest } from "../../ports";
import { signalOf } from "../cells";
import { chatKey } from "../keys";
import type { ChatTaker } from "../keys";
import type { Busy } from "../look/Button";
import { lastHand } from "../look/hand";
import { menuKeys } from "../look/menuKeys";
import { flag } from "../side/SessionRow";
import { ChatBar } from "./ChatBar";
import { laidOf, pointerAt } from "./bottomLaid";
import { ChatBottom } from "./ChatBottom";
import { measuredRows, watchWidth } from "./composerFit";
import { ConfirmDialog } from "./ConfirmDialog";
import type { ListScroll } from "./listScroll";
import { MessageList } from "./MessageList";
import { partOf, takerOf } from "./part";
import { PinnedQuestions, QuestionSheet, usePinnedQuestions } from "./PinnedQuestions";
import type { PinnedHands } from "./PinnedQuestions";
import { atTap } from "./tap";

export interface ChatScreenProps {
  // The app, of which the screen reads the connection alone: whether hera is heard, for the questions it pins.
  app: InboxApp;
  // The session of the pairing in force.
  session: InboxSession;
  // The chat, as the item's screen shows it.
  chat: Item;
  // What the entry's state holds: whether the chat was pushed over an item's screen.
  state: HistoryState;
  // Whether the page is hidden, and the root covered.
  hidden: boolean;
  // The page's clock, in milliseconds since 1970.
  now: () => number;
  // The zone the screen shows its times in.
  timeZone: string;
  // The size of type the page is read at, which the pinned questions' panels are laid out for.
  size: TypeSize;
  // Pushes a screen over this one, at this route's own path.
  over: (state: JsonValue) => void;
  // The way back: the browser's own Back, or the stream where this entry is the page's first.
  onBack: () => void;
  // Goes on from the chat, through the pass the item's screen walks; with `late`, once hera has answered a write of his and not in the turn of his press.
  onNext: (late?: boolean) => void;
  // Opens the pane of the chat's session, pushed over the chat; null for a chat with no pane session.
  onPane: (() => void) | null;
  // The button that shows and hides the inspector, which the page draws where it offers the inspector, for the chat's bar; nothing elsewhere.
  inspector?: ComponentChildren;
  // The freshness line's dot and word, which the page draws for the chat's bar in one column (J116); nothing elsewhere.
  status?: ComponentChildren;
  // What the frame pins under the bar: in the one pane under 700 the part that holds a failed pairing's line, and the foot band; and the band alone beside a list.
  pinned?: ComponentChildren;
  // Where the detail's one key taker finds the chat's screen: this screen puts itself there while it stands.
  keys: { current: ChatTaker | null };
}

// The entries of a chat that has no model yet.
const NO_ENTRIES: readonly ChatEntry[] = [];

// John's own replies of a chat that has no model yet.
const NO_REPLIES: OwnReplies = { words: [], disabled: false, settling: false };

// The control a press was made on.
function pressed(event: MouseEvent): HTMLElement | null {
  return event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
}

// The sheet open over the chat as core's record holds it (chat/over.ts),
// whose opener is an element of the page; and of those the two that have a
// Send, a text sheet and a steward's letter sheet.
type OpenSheet = OpenChatSheet<HTMLElement>;
type OpenText = Extract<OpenSheet, { kind: "reply" | "no-then-chat" }>;
type OpenLetters = Extract<OpenSheet, { kind: "condition" }>;

export interface ChatRegionProps {
  // The chat's id.
  id: string;
  // Whether a page of the chat's messages has come.
  listed: boolean;
  // Whether the chat is a Positron chat.
  positron: boolean;
  // Which control stands under the composer, by its type; none before the chat has its model.
  bottom: string | undefined;
  // Whether John writes, as core's record says in this drawing.
  writing: boolean;
  // The screen's title: a line of core's, or a title made by core.
  title: string;
  // The chat's own tag.
  tag: string;
  onBack: () => void;
  // Opens the pane of the chat's session; null for a chat with no pane session.
  onPane: (() => void) | null;
  // The button that shows and hides the inspector, for the bar; nothing where the page offers no inspector.
  inspector?: ComponentChildren;
  // The freshness line's dot and word, for the bar; nothing but in one column.
  status?: ComponentChildren;
  // The bar's menu: whether it is open, the press on More, and its Copy id.
  menuOpen: boolean;
  onMenu: (event: MouseEvent) => void;
  onCopyId: () => void;
  onFlag?: (() => void) | null;
  flagBusy?: Busy;
  // The focus went to something in the screen, and a pointer came down on something in it: each with the part of the chat it landed on.
  onFocused: (part: ChatPart) => void;
  onPressed: (part: ChatPart) => void;
  // A pointer was lifted in the screen, or cancelled.
  onReleased: () => void;
  // What the frame pins under the bar.
  pinned?: ComponentChildren;
  // Where the screen finds its own root, for the focus its menu takes; none where nothing asks.
  rootRef?: { current: HTMLDivElement | null };
  // The list, the pinned bottom, and what stands over the chat.
  children?: ComponentChildren;
}

// The screen as it stands: what it says of the chat, its bar, what is pinned
// under the bar, then the list and the pinned bottom. Its root hears where
// the focus goes and where a pointer comes down in all of it, and hands on
// the part each landed on. It is a function of its props and keeps nothing.
export function ChatRegion(props: ChatRegionProps): VNode {
  return (
    <div class="chat" data-testid="chat" data-item={props.id} data-listed={flag(props.listed)} data-positron={flag(props.positron)} data-bottom={props.bottom}
      data-writing={flag(props.writing)} ref={props.rootRef} onFocusIn={(event) => props.onFocused(partOf(event.target))}
      onPointerDown={(event) => props.onPressed(partOf(event.target))} onPointerUp={() => props.onReleased()} onPointerCancel={() => props.onReleased()}>
      <ChatBar title={props.title} tag={props.tag} onBack={props.onBack} onPane={props.onPane} inspector={props.inspector} status={props.status} menuOpen={props.menuOpen}
        onMenu={props.onMenu} onCopyId={props.onCopyId} onFlag={props.onFlag} flagBusy={props.flagBusy} />
      {props.pinned}
      {props.children}
    </div>
  );
}

// For the screen that draws a chat's screen, and draws a side screen in its
// place: the chat it has in front, `chatId`, by the chat's own screen or
// under a side screen, null while it has none. The session is told that the
// chat is covered for as long as that holds, so that it keeps the model the
// chat's screen gives back when a side screen comes, and hands that screen
// the same model when the side screen has gone (the session's coverChat;
// John's J59). The cover is said and ended in a layout effect, which runs as
// its drawing reaches the page and not after the page is painted: it is said
// in the drawing that first has the chat in front, so before any later
// drawing can put a side screen in the chat's place; and it ends in the
// drawing that has the chat in front no longer, after the chat's screen went
// in that same drawing, or as the screen that calls this goes. It neither
// begins nor ends as a side screen comes or goes, so which of two screens'
// effects runs first at that moment changes nothing: a cover that ended
// there let the model go, with the half-typed words of a Positron chat,
// whenever its end came before the chat's screen had taken the model again.
export function useChatKept(session: InboxSession, chatId: string | null): void {
  useLayoutEffect(() => {
    if (chatId === null) return undefined;
    session.coverChat(chatId, true);
    return () => session.coverChat(chatId, false);
  }, [session, chatId]);
}

export function ChatScreen(props: ChatScreenProps): VNode {
  const { session, chat, now, timeZone } = props;
  const id = chat.id;
  // The latest of what the page gave, for the effects and the writes that outlive a drawing.
  const page = useRef(props);
  page.current = props;
  // Whether this screen still stands.
  const stands = useRef(true);
  useEffect(() => {
    stands.current = true;
    return () => {
      stands.current = false;
    };
  }, []);

  // The chat's one model in this tab, the session's: taken on the chat as the
  // screen has it, read at once, and given back once when the screen goes or
  // shows another chat. It is drawn only while it is this session's model of
  // this very chat. Under a side screen the session keeps the model this
  // screen gave back (useChatKept), and the screen that follows takes it
  // here, whenever this effect runs.
  const taken = useSignal<{ session: InboxSession; id: string; model: ChatModel } | null>(null);
  useEffect(() => {
    const made = session.openChat(page.current.chat);
    taken.value = { session, id, model: made };
    void made.load();
    return () => {
      taken.value = null;
      session.closeChat(id);
    };
  }, [session, id, taken]);
  const held = taken.value;
  const model = held !== null && held.session === session && held.id === id ? held.model : null;
  // The model drawn, for what is asked of it at a press and not in a drawing.
  const live = useRef<ChatModel | null>(null);
  live.current = model;

  // The page may show Positron text again, as when it comes back to the
  // front (no time without input takes that from a page on screen since
  // J208): a personal chat is read again, its list standing where it stood.
  // A Positron chat on a screen is read again by the session, which dropped
  // its text.
  useEffect(() => {
    if (model === null) return undefined;
    return session.shows.subscribe((shows) => {
      if (shows && !model.chat.positron) void model.load();
    });
  }, [session, model]);

  // The record of what the list drew, where the list stands, and the list's write controls: a session's own chat's, each.
  const drawn = useMemo(() => new DrawnList(id), [session, id]);
  const list = useMemo(() => new ChatList(now), [session, id, now]);
  // Whether the list stands at its end, as its scroll last said of that record; and the list's scroll, which the list puts here while its element stands.
  const standing = useMemo(() => signal(false), [list]);
  const scroll = useRef<ListScroll | null>(null);
  const controls = useMemo(() => new ListControls({
    now,
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (timer) => {
      if (typeof timer === "number") window.clearTimeout(timer);
    },
  }), [session, id, now]);
  useEffect(() => () => controls.gone(), [controls]);
  // The list's controls follow the clock of the bottom of the model drawn: a move of the bottom is a move of theirs.
  useEffect(() => (model === null ? undefined : controls.follow(model.still)), [controls, model]);
  // The bottom's own writes, and what stands over the chat: a session's own chat's too. The confirmation is the model's, read of the model drawn.
  const writes = useMemo(() => new BottomWrites(), [session, id]);
  useEffect(() => () => writes.gone(), [writes]);
  const over = useMemo(() => new ChatOver<HTMLElement>(session.purges, {
    prompt: () => live.current?.view.get().prompt ?? null,
    cancel: () => live.current?.cancelPrompt(),
  }), [session, id]);
  useEffect(() => () => over.gone(), [over]);

  const view = model === null ? null : signalOf(model.view).value;
  const listed = view?.listed === true;
  const entries = view?.entries ?? NO_ENTRIES;

  // What stands under each message of John's in this drawing, and whether
  // those controls wait: core's record says, of the entries drawn and the
  // flow's strip, and says when to draw again.
  const strip = signalOf(session.flow.strip).value;
  void signalOf(controls.changes).value;
  const offered = controls.drawn(entries, strip, id, view?.bottom.type === "needsPane");

  // Whether John writes, in this drawing: core's record says, of where the
  // focus and each press landed, by the page's clock, and of whether the chat
  // takes text. A chat that takes none has no composer, and he writes in none.
  const writing = useMemo(() => new Writing(now), [session, id, now]);
  const composer = useRef<HTMLTextAreaElement>(null);
  const takesText = view !== null && view.bottom.type !== "needsPane";
  // The rows the draft takes in the composer as it wraps (composerFit.ts):
  // measured before the drawing that holds the text is painted, for each
  // draft, and again when the field's width changes. The field's rows
  // follow it by core's rule, and a long line is cut in half no longer.
  const wrapped = useSignal(1);
  const draft = view?.draft ?? "";
  useLayoutEffect(() => {
    const field = composer.current;
    wrapped.value = field === null ? 1 : measuredRows(field);
  }, [wrapped, model, takesText, draft]);
  useEffect(() => {
    const field = composer.current;
    if (field === null) return undefined;
    return watchWidth(field, () => {
      wrapped.value = measuredRows(field);
    });
  }, [wrapped, model, takesText]);
  void signalOf(writing.changes).value;
  const johnWrites = writing.drawn(takesText);
  // A pointer lifted, or cancelled, outside the chat's root: the window
  // hears it for as long as this screen stands, and the record is told, as
  // the root tells it of a lift inside.
  useEffect(() => {
    const lifted = (): void => writing.released();
    window.addEventListener("pointerup", lifted);
    window.addEventListener("pointercancel", lifted);
    return () => {
      window.removeEventListener("pointerup", lifted);
      window.removeEventListener("pointercancel", lifted);
    };
  }, [writing]);

  // The questions pinned over the composer, as their list shows them in this drawing: the list is this screen's, for the model drawn.
  const pinned = usePinnedQuestions({ app: props.app, session, model, writing: johnWrites, now, timeZone, size: props.size });
  const questions = pinned.questions;

  // What stands over the chat in this drawing, as core's record says: a
  // pinned question's sheet, while its question is pinned still, and else
  // the confirmation the model asks for, each while nothing covers the root.
  // Under the cover of a hidden page none is drawn, since the browser draws
  // a modal dialog above the cover: the sheet is closed and the confirmation
  // cancelled, when the cover comes and when hera asks under it. And a
  // confirmation hera asks for while a pinned question's sheet stands is
  // cancelled as hera asks, by the same record: it does not wait behind the
  // sheet to be drawn, its Send live, where the sheet stood.
  void signalOf(over.changes).value;
  const stood = over.drawn(questions, props.hidden);
  const prompted = view?.prompt ?? null;
  const hidden = props.hidden;
  useEffect(() => {
    if (hidden) over.covered();
    else over.behind();
  }, [hidden, over, prompted]);

  // The bar's menu, as that record says in this drawing. It takes the focus
  // as it opens, on the entry its bar marks for it, which starts no write,
  // and is shut by a press anywhere but in it and on the control that
  // opened it; once it has shut, that control has the focus again, where
  // the shutting left the focus nowhere (stream/over.ts's focusGoesBack, as
  // an item's menu): this effect runs once the page is painted, a frame
  // after the shut, and a control that was pressed to shut the menu keeps
  // the focus.
  const root = useRef<HTMLDivElement>(null);
  const menuOpener = useRef<HTMLElement | null>(null);
  const menuShown = stood.menu;
  useEffect(() => {
    if (!menuShown) {
      // The control is brought into view only where a key shut the menu: after a pointer the focus moves nothing (over.ts's openerComesIntoView, of look/hand.ts's last hand).
      if (focusGoesBack(focusAtShut(document.activeElement, document.body))) menuOpener.current?.focus({ preventScroll: !openerComesIntoView(lastHand()) });
      menuOpener.current = null;
      return undefined;
    }
    root.current?.querySelector<HTMLElement>('.menu [data-focus="true"]')?.focus();
    const away = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Element) || target.closest(".menu") !== null || menuOpener.current?.contains(target) === true) return;
      over.shutMenu();
    };
    document.addEventListener("pointerdown", away, true);
    // The menu moves by its keys, and shuts when the focus leaves it (look/menuKeys.ts).
    const unkeyed = menuKeys(root.current?.querySelector<HTMLElement>(".bar > .menu") ?? null, () => menuOpener.current, () => over.shutMenu());
    return () => {
      document.removeEventListener("pointerdown", away, true);
      unkeyed();
    };
  }, [menuShown, over]);
  // More opens the menu, and shuts it; Copy id copies the chat's id, the menu shuts, and the page's notice says what became of the copy (J62).
  const toggleMenu = (event: MouseEvent): void => {
    if (!stood.menu) menuOpener.current = pressed(event);
    over.toggleMenu();
  };
  const copyChatId = (): void => {
    over.shutMenu();
    void copyId(id, copyText, session.line);
  };

  // John's own quick replies in this drawing, as core gives them of his list, and of whether a pinned panel offers options.
  void signalOf(writes.changes).value;
  const sending = writes.busy;
  // A write of his is on its way, the bottom's or the list's, or was at the drawing before: what this drawing brings to
  // the list is his own, the message he sent among it, and no mouse at rest on the list holds it back (scroll.ts, `his`).
  const writesOut = sending || (offered.waits && !offered.settles);
  const wroteOut = useRef(false);
  if (writesOut || wroteOut.current) list.his();
  wroteOut.current = writesOut;
  const ownList = signalOf(session.settings).value.quick_replies;
  const replies = view === null ? NO_REPLIES : ownReplies(view, offersOptions(questions), ownList, sending);
  // Another list of his, while the chat stands, is other words where the
  // strip's stood: the model is told that its bottom moved, as the settings
  // change and so before the drawing that shows the new words. The watch
  // begins in the layout effect of the drawing that first has the model,
  // before that drawing is painted.
  useLayoutEffect(() => (model === null ? undefined : watchOwnReplies(session.settings, () => model.ownRepliesChanged())), [session, model]);

  // The bottom under a resting pointer (core/chat/ground.ts): the questions
  // pinned over the composer, the chat's own chips, John's own replies and
  // the control under an empty composer come, go and change only where no
  // pointer rests on the ground that the change would take, cover or move.
  // Core's record says what is drawn of them in each drawing, of what the
  // chat wants and of where the mouse stands, as the root last heard it; it
  // is told how each drawing was laid out, before the page is painted, and
  // where it then says so, and when the pointer has left the ground of a
  // change it holds back, the screen is drawn again at once. A finger is no
  // resting pointer: the root keeps no place for one, nor any place at all
  // on a device that says nothing of it hovers. What his own typing
  // does to the chips, the replies and that control is his own, and so is
  // what a press of his brings at once to the part he pressed, and what his
  // answer by a question or by a chip brings, whenever hera brings it: that
  // comes where it comes, and waits the bottom's rest time from its coming.
  const rests = useMemo(() => new BottomHeld<BottomValue>(now, sameBottomPart), [session, id, now]);
  const pointer = useRef<At>(null);
  // On a device where nothing hovers and the one pointer is a finger, no pointer rests, whatever kind an event says it is of (ports.ts).
  const hovers = useMemo(() => pointerCanRest(), []);
  const again = useSignal(0);
  void again.value;
  const empty = draft === "";
  const wasEmpty = useRef(empty);
  if (wasEmpty.current !== empty) {
    wasEmpty.current = empty;
    for (const key of [CHIPS, REPLIES, LEAVE]) rests.acted(key);
  }
  const parts = bottomDrawn(rests.draw(view === null ? [] : bottomParts(questions, chipsDrawn(view), replies, view.bottom.type), pointer.current,
    bottomPending(questions, view)));
  useLayoutEffect(() => {
    const laid = root.current === null ? null : laidOf(root.current);
    if (laid !== null && rests.committed(laid, pointer.current)) again.value += 1;
  });
  useEffect(() => {
    const screen = root.current;
    if (screen === null) return undefined;
    const at = (place: At): void => {
      pointer.current = place;
      if (rests.moved(place)) again.value += 1;
    };
    const moved = (event: PointerEvent): void => at(hovers ? pointerAt(event) : null);
    const left = (): void => at(null);
    // Where it moves and comes down; where it comes to stand over the screen with no move of its own, as when what
    // covered the screen has gone, which an engine tells as the pointer being over an element anew; and its leaving,
    // which an engine tells too when something is laid over the screen under it.
    screen.addEventListener("pointermove", moved);
    screen.addEventListener("pointerdown", moved);
    screen.addEventListener("pointerover", moved);
    screen.addEventListener("pointerleave", left);
    return () => {
      screen.removeEventListener("pointermove", moved);
      screen.removeEventListener("pointerdown", moved);
      screen.removeEventListener("pointerover", moved);
      screen.removeEventListener("pointerleave", left);
    };
  }, [rests, again, hovers]);

  // The list goes to its end at John's own act (S7.2): the move is the list's adapter's.
  const toEnd = (): void => scroll.current?.acted();
  // Whether this screen still shows the chat a press was made on: asked once a write of that press has its answer.
  const shows = (): boolean => stands.current && page.current.session === session && page.current.chat.id === id;
  // Goes on from the chat (S5.7): back, where it was pushed over an item's screen, and else on through the pass.
  const goOn = (): void => {
    if (goesOn(page.current.state) === "back") page.current.onBack();
    else page.current.onNext();
  };
  // The same going on once hera has answered his Send and next, some time after his press: what comes then was brought
  // by her word and by no press of his at that moment. The pass is told so (`onNext`'s `late`), and where it ends
  // there, in one column, the list that comes holds its rows for the rest time, as one that came by itself
  // (stream/stillness.ts, `cameUnasked`; the lead's ruling of 2026-12-03). His Done for now, Not a question and
  // Next go on in the turn of his press (`goOn`), and a list that comes keeps its settle time. The way back, here and
  // after an Undo, leads to the item's page beneath this chat and to no list (`goesOn`; the session's `undoInChat`).
  const goOnLate = (): void => {
    if (goesOn(page.current.state) === "back") page.current.onBack();
    else page.current.onNext(true);
  };
  // Send, and send and next: what the list had drawn is taken first, and the
  // write is begun through the bottom's record, inside the act. After the
  // second the screen goes on where the model says so.
  //
  // In a chat that stands in the pass, opened from its row or come to by the pass, every reply parks the chat and the
  // screen goes on (J210; `repliesPark`): the message says `park`, hera puts the chat down as she takes it, and the
  // screen goes on once that very write was taken, by her 202 or by the outbox, while it still shows the chat. The
  // chat comes back as a row at the session's reply, and where the message did not reach its session. A chat pushed
  // over an item's screen is as it was: nothing parks, Send stays, and Send and next leads back to the item.
  const parks = (): boolean => repliesPark(page.current.state);
  const send = atTap(drawn, (tap) => {
    if (model === null) return;
    toEnd();
    if (parks()) void writes.run(() => thenIfStillShown(model.sendThenNext(tap, true), shows, goOnLate));
    else void writes.run(() => model.send(tap));
  });
  const sendAndNext = atTap(drawn, (tap) => {
    if (model === null) return;
    toEnd();
    void writes.run(() => thenIfStillShown(model.sendThenNext(tap, parks()), shows, goOnLate));
  });
  // A chip of the chat's own, and a quick reply of John's (`own`): the word goes as his message, with what the list had drawn at the tap. His
  // own goes at once, his press the confirmation of whatever hera would ask of it (J253; the model's `sendOwnReply`).
  const tapWord = (word: string, own: boolean = false): (() => void) => atTap(drawn, (tap) => {
    if (model === null) return;
    rests.acted(LEAVE);
    for (const key of [CHIPS, REPLIES]) rests.answered(key);
    toEnd();
    void writes.run(() => thenIfStillShown(own ? model.sendOwnReply(word, tap, parks()) : model.sendQuickReply(word, tap, parks()), shows, goOnLate));
  });
  // The leaving of the chat, and Not a question: the model's held write, and on at once.
  const leave = (): void => {
    if (model !== null) leaveAndGoOn(model, "leave", goOn);
  };
  const notAQuestion = (): void => {
    if (model !== null) leaveAndGoOn(model, "notAQuestion", goOn);
  };
  // Flag beside it and in the bar's menu (J272), where the chat offers it: the chat and everything else of its session leave the list at the press. The
  // words in the composer stay there, as at any leaving.
  const flags = offersFlag(chat, signalOf(session.local).value);
  const flagIt = (): void => {
    over.shutMenu();
    if (model !== null) leaveAndGoOn(model, "flag", goOn);
  };
  // Send again under a message, with what the list had drawn at the tap.
  // The write is begun first: the list's move to its end begins the
  // controls' wait anew, which would refuse the write of the very tap that
  // brought it.
  const sendAgain = (messageId: string, tap: ShownAtTap | null): void => {
    if (model === null) return;
    void controls.run(() => model.resend(messageId, tap));
    toEnd();
  };
  // Undo under a message: the session's Undo on a chat, begun through the list's controls; the screen goes back where the Undo says so, while it still shows this chat.
  const beneath = props.state.from === "item";
  const undo = (): void => void controls.run(() => thenIfStillShown(session.undoInChat(id, beneath), shows, () => page.current.onBack()));
  // The strip's Undo and Z: the same Undo, which the list's wait does not hold; the screen goes back where it says so, while it still shows this chat.
  const undoLatest = (): void => void thenIfStillShown(session.undoInChat(id, beneath), shows, () => page.current.onBack());

  // The presses of the pinned questions' panels, each handed to core. An
  // option's tap and Chat about this are writes of the bottom's, begun
  // through its record inside the press; what a press on Reply, on Chat or
  // on More options opens is the list's to say at the press, and a sheet is
  // opened on the version the list gives at each Send (7.6), with the
  // control pressed as its opener. A steward's letter sheet opens on the
  // letter and the condition the session keeps of its question, and its Send
  // is the list's answer with a condition. After a Chat about this the chat
  // stays as it is.
  const pins = pinned.list;
  // He answers by the question `questionId`: what hera brings of it, and of his own replies, which stand or not by the questions, is his own (ground.ts).
  const answeredBy = (questionId: string): void => {
    rests.answered(questionKey(questionId));
    rests.answered(REPLIES);
  };
  const answer = (questionId: string, key: string): void => {
    if (pins === null) return;
    answeredBy(questionId);
    // In a chat that stands in the pass the screen goes on once the flow has taken the answer (J210; `answerTaken`):
    // it is an answer to an item and parks nothing. Refused or uncertain, he stays in the chat with its line.
    if (parks()) void writes.run(() => thenIfStillShown(pins.tapOption(questionId, key).then(answerTaken), shows, goOnLate));
    else void writes.run(() => pins.tapOption(questionId, key));
  };
  const hands: PinnedHands = {
    answer,
    showNewVersion: (questionId) => {
      rests.acted(questionKey(questionId));
      pins?.takeNewVersion(questionId);
    },
    next: goOn,
    reply: (question, event) => {
      if (pins === null) return;
      const version = (): ReturnType<typeof pins.version> => pins.version(question.id);
      switch (pins.opens(question.id, "reply")) {
        case "replySheet":
          over.open(question, { kind: "reply", text: new TextSheet(session.flow, "reply", version) }, pressed(event));
          return;
        case "letterSheet": {
          const condition = new Condition({ answer: (shown, key, letterCondition) => pins.answerLetter(question.id, shown, key, letterCondition) }, version, session.letters);
          over.open(question, { kind: "condition", condition }, pressed(event));
          return;
        }
        default:
          return;
      }
    },
    moreOptions: (question, event) => {
      const options = pins?.moreOptions(question.id) ?? null;
      if (options !== null) over.open(question, { kind: "more-options", options }, pressed(event));
    },
    chat: (question, event) => {
      if (pins === null) return;
      switch (pins.opens(question.id, "chat")) {
        case "noThenChatSheet":
          over.open(question, { kind: "no-then-chat", text: new TextSheet(session.flow, "noThenChat", () => pins.version(question.id)) }, pressed(event));
          return;
        case "chatAbout":
          answeredBy(question.id);
          void writes.run(() => pins.chatAbout(question.id));
          return;
        default:
          return;
      }
    },
    pane: (sessionId) => page.current.over({ v: 1, item_id: id, session_id: sessionId, view: "pane" }),
  };
  // What a text sheet's Send, or its Yes to hera's question, came to: a
  // sheet that has ended, held or uncertain, closes, where it is still the
  // one open. The chat stays as it is: the chat hera names for a No, then
  // chat is this one. A refused Send leaves the sheet open on its line.
  const afterText = async (open: OpenText, sent: Promise<void>): Promise<void> => {
    await sent;
    if (open.text.state.get().closed !== null && over.isOpen(open)) over.close();
  };
  // The letter sheet's Send, which is the list's answer on the version on
  // screen: once the flow has taken it the sheet closes, where it is still
  // the one open. A refused Send leaves the sheet open on its line, and one
  // the list did not make leaves it as it was.
  const sendLetter = async (open: OpenLetters): Promise<void> => {
    await open.condition.send();
    if (open.condition.state.get().closed && over.isOpen(open)) over.close();
  };
  // The Send of the sheet `open`, as its Send button's press, and it says
  // whether the sheet has one: a text sheet's and a steward's letter
  // sheet's; the sheet of every option has none. And the sheet's send key
  // (section 8), which sends the sheet that is open and drawn, and says
  // whether one with a Send stood.
  const sendOpen = (open: OpenSheet): boolean => {
    answeredBy(open.itemId);
    switch (open.kind) {
      case "reply":
      case "no-then-chat":
        void afterText(open, open.text.send());
        return true;
      case "condition":
        void sendLetter(open);
        return true;
      case "more-options":
        return false;
    }
  };
  const sendSheet = (): boolean => {
    const standing = over.standing;
    return standing !== null && sendOpen(standing);
  };

  // The keys (section 8's Chat row). An action of the key map, while this
  // screen stands; it says whether the key was taken. What each comes to is
  // plain code's to say (chatKey of keys.ts), of what this drawing shows
  // under the composer and of what stands over the chat at the press.
  const listEl = useRef<HTMLDivElement>(null);
  const keyed = (action: KeyAction): boolean => chatKey(action, { bottom: view?.bottom.type ?? null, over: over.kind() }, {
    send,
    sendAndNext,
    next: goOn,
    compose: () => {
      const field = composer.current;
      if (field === null) return false;
      field.focus();
      return true;
    },
    pane: () => {
      const open = page.current.onPane;
      if (open === null) return false;
      open();
      return true;
    },
    leave,
    flag: () => {
      if (flags) flagIt();
      return flags;
    },
    undo: undoLatest,
    shut: () => over.shut(),
    sendSheet,
    blur: () => {
      const field = composer.current;
      if (field === null || document.activeElement !== field) return false;
      field.blur();
      return true;
    },
    back: () => page.current.onBack(),
  });
  // A key the chat took is his own, to the list (scroll.ts, `his`): what it changes is not held back by a mouse at rest there.
  const onKey = (action: KeyAction): boolean => {
    const took = keyed(action);
    if (took) list.his();
    return took;
  };
  // The detail's taker finds this screen for as long as it stands, and
  // always its latest drawing's hands. What stands over the chat it reads
  // off core's record at each press, and whether the list has the focus off
  // the document.
  const taking = useRef(onKey);
  taking.current = onKey;
  const keys = props.keys;
  useEffect(() => {
    const taker: ChatTaker = {
      covers: () => over.covers(),
      listFocused: () => listEl.current !== null && document.activeElement === listEl.current,
      act: (action) => taking.current(action),
    };
    keys.current = taker;
    return () => {
      if (keys.current === taker) keys.current = null;
    };
  }, [keys, over]);

  // Before the chat has its model the screen says what the item says: its title, by the rule the model's is made by, and no message.
  const title = view?.navigationTitle ?? navigationTitle(chat);
  // The sheet that stands over the chat in this drawing, and the question it was opened on, as its panel shows it.
  const sheet = stood.sheet;
  const asked = sheet === null ? null : questions.find((question) => question.id === sheet.itemId) ?? null;
  return (
    <ChatRegion id={id} listed={listed} positron={view?.positron ?? chat.positron} bottom={view?.bottom.type} writing={johnWrites} title={title} tag={chat.tag}
      onBack={props.onBack} onPane={props.onPane} inspector={props.inspector} status={props.status} pinned={props.pinned} menuOpen={menuShown} onMenu={toggleMenu} onCopyId={copyChatId}
      onFlag={flags ? flagIt : null} flagBusy={view?.waits === true && "settling"}
      rootRef={root} onFocused={(part) => writing.focused(part)} onPressed={(part) => writing.pressed(part)} onReleased={() => writing.released()}>
      <MessageList drawn={drawn} list={list} scroll={scroll} entries={entries} listed={listed}
        liveLine={view?.liveLine ?? null}
        name={view?.title ?? title} timeZone={timeZone} origin={location.origin} atEnd={standing.value} rows={offered.rows} waits={offered.settles ? "settling" : offered.waits}
        onUndo={undo} onSendAgain={sendAgain} listRef={listEl} onNearTop={() => void model?.loadEarlier()} onMoved={() => controls.moved()}
        onStanding={(atEnd) => {
          standing.value = atEnd;
        }} />
      {model !== null && view !== null && (
        <ChatBottom view={view} replies={parts.replies} sending={sending}
          pinned={<PinnedQuestions questions={parts.questions} sending={sending} hands={hands} inert={parts.inertQuestions} />}
          chips={parts.chips} leave={parts.leave} inert={parts.inert} composerRef={composer} composerWrapped={wrapped.value} tapWord={tapWord} onSend={send}
          onTyped={(text) => {
            list.his();
            model.typed(text);
            return model.view.get().draft;
          }}
          onFocus={toEnd} onBlur={(event) => writing.blurred(takerOf(event.relatedTarget))}
          onLeave={leave} onNext={goOn} onNotAQuestion={notAQuestion} onFlag={flags ? flagIt : null} onPane={props.onPane} />
      )}
      {model !== null && view !== null && stood.prompt !== null && (
        <ConfirmDialog prompt={stood.prompt} waits={view.waits} onSend={() => void writes.run(() => thenIfStillShown(model.confirmPrompt(), shows, goOnLate))}
          onCancel={() => model.cancelPrompt()} />
      )}
      {sheet !== null && (
        <QuestionSheet open={sheet} question={asked} busy={sending} onSend={() => void sendOpen(sheet)}
          onCommand={(yes) => void (sheet.kind === "reply" || sheet.kind === "no-then-chat" ? afterText(sheet, sheet.text.answerCommand(yes)) : undefined)}
          onAnswer={(key) => answer(sheet.itemId, key)} onClose={() => over.close()} />
      )}
    </ChatRegion>
  );
}
