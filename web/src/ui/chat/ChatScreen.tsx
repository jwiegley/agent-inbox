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
//   taken. A personal chat is read again each time the page may show Positron
//   text again, as when it comes back to the front; a Positron chat that a
//   screen shows is read again then by the session itself (app/session.ts);
// - the record of what the list drew (chat/drawn.ts), which the list writes
//   after each render and a tap on a control that sends reads (tap.ts), so
//   that a message names what John had read and never what the model holds
//   by then (7.7);
// - where the list stands (chat/scroll.ts): the record is made here, with
//   the page's clock. The list's own adapter (listScroll.ts), which the list
//   attaches to its element, tells the record of every scroll and makes the
//   moves it answers with; this screen moves nothing. It hands the list
//   where reading resumes, as the model says; asks the model for earlier
//   messages when John scrolls near the top; draws whether the list stands
//   at its end as the adapter last said of this record; and takes the list
//   to its end at John's own acts, his focus in the composer, a send, a chip
//   and Send again, through the adapter (S7.2);
// - the list's write controls (chat/listControls.ts): which of Undo and Send
//   again stands under a message, and whether they wait, asked in each
//   drawing; every write the list starts is begun through that record, inside
//   the act, once the tap has been taken. A move of the list by its adapter
//   leaves every control elsewhere, and the record is told of it, so that
//   the controls wait anew; Send again's write is therefore begun before the
//   list goes to its end;
// - that John has seen the chat, noted once it is first drawn listed. That
//   he opened it is the item's screen's to note, as for any item;
// - the bottom's own writes (chat/bottom.ts): Send, a chip, a quick reply of
//   John's own and a confirmation's Send are each begun through that record,
//   inside the act, once the tap has been taken, and held until the write
//   has its answer. Which of John's own replies stand, and whether they take
//   a tap, is core's (chat/replies.ts), asked in each drawing with his list
//   as the session's settings hold it. No question is pinned over the
//   composer yet, so none offers options: the pinned questions are a later
//   part of this screen;
// - that John writes, while the composer has the focus, which the screen
//   says of itself;
// - what stands over the chat (chat/over.ts): the confirmation hera asks
//   for, which the model opens and this screen draws while core's record
//   says so, and which is cancelled when the root is covered. Its Send
//   waits with the bottom, as the model's view says in each drawing: hera's
//   answer brings the confirmation, and no press of John's;
// - where the chat goes on to (chat/goOn.ts): back, where it was pushed over
//   an item's screen, and else on through the pass the item's screen walks.
//   Leaving the chat writes through the model and goes on at once; a send
//   that goes on, and an Undo that goes back, do so only while this screen
//   still shows the chat the press was made on;
// - the keys (section 8's Chat row): the page's one key listener hands this
//   screen the key map's actions while it stands, through the detail's one
//   taker, which this screen gives its hands (ui/keys.ts): each key goes to
//   the hand of the control of the same name, and under the confirmation
//   only Escape is the chat's.
//
// The strip is the page's: the frame hands it in with what it pins, and it
// is laid over a room of its own between the bar and the list, so that none
// of its steps changes the list's box (chat.css). Undo under a message is the
// session's Undo on a chat, which goes back to the item beneath where the
// write undone is the held Chat that pushed this chat over it.
//
// Every record here is a session's own chat's: a session that is replaced,
// and a pass that moves on to another chat, begin with new ones.
import { signal, useSignal } from "@preact/signals";
import type { ComponentChildren, VNode } from "preact";
import { useEffect, useMemo, useRef } from "preact/hooks";
import type { KeyAction } from "../../core/app/keyMap";
import type { HistoryState, Route } from "../../core/app/routes";
import type { InboxSession } from "../../core/app/session";
import { BottomWrites } from "../../core/chat/bottom";
import { DrawnList } from "../../core/chat/drawn";
import type { ShownAtTap } from "../../core/chat/drawn";
import type { ChatEntry } from "../../core/chat/entries";
import { goesOn, leaveAndGoOn, thenIfStillShown } from "../../core/chat/goOn";
import { ListControls } from "../../core/chat/listControls";
import type { ChatModel } from "../../core/chat/model";
import { ChatOver } from "../../core/chat/over";
import { ownReplies } from "../../core/chat/replies";
import type { OwnReplies } from "../../core/chat/replies";
import { ChatList } from "../../core/chat/scroll";
import { titleBeforeLoading } from "../../core/chat/sessionChat";
import type { Item } from "../../core/wire/item";
import type { JsonValue } from "../../core/wire/json";
import { signalOf } from "../cells";
import { chatKey } from "../keys";
import type { ChatTaker } from "../keys";
import { ChatBar } from "./ChatBar";
import { ChatBottom } from "./ChatBottom";
import { ConfirmDialog } from "./ConfirmDialog";
import type { ListScroll } from "./listScroll";
import { MessageList } from "./MessageList";
import { atTap } from "./tap";

export interface ChatScreenProps {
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
  // Pushes another item's screen.
  push: (route: Route, state: JsonValue) => void;
  // Pushes a screen over this one, at this route's own path.
  over: (state: JsonValue) => void;
  // The way back: the browser's own Back, or the stream where this entry is the page's first.
  onBack: () => void;
  // Goes on from the chat, through the pass the item's screen walks.
  onNext: () => void;
  // Opens the pane of the chat's session, pushed over the chat; null for a chat with no pane session.
  onPane: (() => void) | null;
  // What the frame pins under the bar: the freshness line, the notice and the strip in the one pane under 700, and the strip alone beside a list.
  pinned?: ComponentChildren;
  // Where the detail's one key taker finds the chat's screen: this screen puts itself there while it stands.
  keys: { current: ChatTaker | null };
}

// The entries of a chat that has no model yet.
const NO_ENTRIES: readonly ChatEntry[] = [];

// The questions pinned over the composer: none yet.
const NO_QUESTIONS: readonly { id: string }[] = [];

// John's own replies of a chat that has no model yet.
const NO_REPLIES: OwnReplies = { words: [], disabled: false };

// A state's attribute: `true` while it holds, and no attribute otherwise.
function flag(on: boolean): "true" | undefined {
  return on ? "true" : undefined;
}

export interface ChatRegionProps {
  // The chat's id.
  id: string;
  // Whether a page of the chat's messages has come.
  listed: boolean;
  // Whether the chat is a Positron chat.
  positron: boolean;
  // Which control stands under the composer, by its type; none before the chat has its model.
  bottom: string | undefined;
  // Whether John writes: the composer has the focus.
  writing: boolean;
  // The screen's title: a line of core's, or a title made by core.
  title: string;
  // The chat's own tag.
  tag: string;
  onBack: () => void;
  // Opens the pane of the chat's session; null for a chat with no pane session.
  onPane: (() => void) | null;
  // What the frame pins under the bar.
  pinned?: ComponentChildren;
  // The list, the pinned bottom, and what stands over the chat.
  children?: ComponentChildren;
}

// The screen as it stands: what it says of the chat, its bar, what is pinned
// under the bar, then the list and the pinned bottom. It is a function of
// its props and keeps nothing.
export function ChatRegion(props: ChatRegionProps): VNode {
  return (
    <div class="chat" data-testid="chat" data-item={props.id} data-listed={flag(props.listed)} data-positron={flag(props.positron)} data-bottom={props.bottom}
      data-writing={flag(props.writing)}>
      <ChatBar title={props.title} tag={props.tag} onBack={props.onBack} onPane={props.onPane} />
      {props.pinned}
      {props.children}
    </div>
  );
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
  // this very chat.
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
  // front or John's input ends an idle spell: a personal chat is read again,
  // and resumes where John's reading stopped. A Positron chat on a screen is
  // read again by the session, which dropped its text.
  useEffect(() => {
    if (model === null) return undefined;
    return session.shows.subscribe((shows) => {
      if (shows && !model.chat.positron) void model.load();
    });
  }, [session, model]);

  // The record of what the list drew, where the list stands, and the list's write controls: a session's own chat's, each.
  const drawn = useMemo(() => new DrawnList(), [session, id]);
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

  // John has seen the chat, once it is first drawn listed.
  const seen = useRef<ChatModel | null>(null);
  useEffect(() => {
    if (model === null || !listed || seen.current === model) return;
    seen.current = model;
    void model.markSeen();
  }, [model, listed]);

  // What stands under each message of John's in this drawing, and whether
  // those controls wait: core's record says, of the entries drawn and the
  // flow's strip, and says when to draw again.
  const strip = signalOf(session.flow.strip).value;
  void signalOf(controls.changes).value;
  const offered = controls.drawn(entries, strip, id);

  // What stands over the chat in this drawing, as core's record says: the
  // confirmation the model asks for, while nothing covers the root. Under
  // the cover of a hidden page none is drawn, since the browser draws a
  // modal dialog above the cover, and the confirmation is cancelled, when
  // the cover comes and when hera asks under it.
  void signalOf(over.changes).value;
  const stood = over.drawn(NO_QUESTIONS, props.hidden);
  const prompted = view?.prompt ?? null;
  const hidden = props.hidden;
  useEffect(() => {
    if (hidden) over.covered();
  }, [hidden, over, prompted]);

  // John writes while the composer has the focus. A chat that takes no text has no composer, and he writes in none.
  const writing = useSignal(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const takesText = view !== null && view.bottom.type !== "needsPane";
  useEffect(() => {
    if (!takesText) writing.value = false;
  }, [takesText, writing]);

  // John's own quick replies in this drawing, as core gives them of his list. No question is pinned yet, so none offers options.
  void signalOf(writes.changes).value;
  const sending = writes.busy;
  const ownList = signalOf(session.settings).value.quick_replies;
  const replies = view === null ? NO_REPLIES : ownReplies(view, false, ownList, sending);

  // The list goes to its end at John's own act (S7.2): the move is the list's adapter's.
  const toEnd = (): void => scroll.current?.acted();
  // Whether this screen still shows the chat a press was made on: asked once a write of that press has its answer.
  const shows = (): boolean => stands.current && page.current.session === session && page.current.chat.id === id;
  // Goes on from the chat (S5.7): back, where it was pushed over an item's screen, and else on through the pass.
  const goOn = (): void => {
    if (goesOn(page.current.state) === "back") page.current.onBack();
    else page.current.onNext();
  };
  // Send, and send and next: what the list had drawn is taken first, and the
  // write is begun through the bottom's record, inside the act. After the
  // second the screen goes on where the model says so.
  const send = atTap(drawn, (tap) => {
    if (model === null) return;
    toEnd();
    void writes.run(() => model.send(tap));
  });
  const sendAndNext = atTap(drawn, (tap) => {
    if (model === null) return;
    toEnd();
    void writes.run(() => thenIfStillShown(model.sendThenNext(tap), shows, goOn));
  });
  // A chip of the chat's own, and a quick reply of John's: the word goes as his message, with what the list had drawn at the tap.
  const tapWord = (word: string): (() => void) => atTap(drawn, (tap) => {
    if (model === null) return;
    toEnd();
    void writes.run(() => model.sendQuickReply(word, tap));
  });
  // The leaving of the chat, and Not a question: the model's held write, and on at once.
  const leave = (): void => {
    if (model !== null) leaveAndGoOn(model, "leave", goOn);
  };
  const notAQuestion = (): void => {
    if (model !== null) leaveAndGoOn(model, "notAQuestion", goOn);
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
  // Undo under a message: the session's Undo on a chat, after which the screen goes back where it says so.
  const beneath = props.state.from === "item";
  const undo = (): void => void controls.run(async () => {
    if (await session.undoInChat(id, beneath)) page.current.onBack();
  });
  // The strip's Undo and Z: the same Undo, which the list's wait does not hold; the screen goes back where it says so, while it still shows this chat.
  const undoLatest = (): void => void thenIfStillShown(session.undoInChat(id, beneath), shows, () => page.current.onBack());

  // The keys (section 8's Chat row). An action of the key map, while this
  // screen stands; it says whether the key was taken. What each comes to is
  // plain code's to say (chatKey of keys.ts), of what this drawing shows
  // under the composer and of what stands over the chat at the press.
  const listEl = useRef<HTMLDivElement>(null);
  const onKey = (action: KeyAction): boolean => chatKey(action, { bottom: view?.bottom.type ?? null, over: over.kind() }, {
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
    undo: undoLatest,
    shut: () => over.shut(),
    // No sheet is opened over a chat yet: the pinned questions' are a later part of this screen.
    sendSheet: () => false,
    blur: () => {
      const field = composer.current;
      if (field === null || document.activeElement !== field) return false;
      field.blur();
      return true;
    },
    back: () => page.current.onBack(),
  });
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

  // Before the chat has its model the screen says what the item says: its fixed title, and no message.
  const title = view?.navigationTitle ?? titleBeforeLoading(chat.positron);
  return (
    <ChatRegion id={id} listed={listed} positron={view?.positron ?? chat.positron} bottom={view?.bottom.type} writing={writing.value} title={title} tag={chat.tag}
      onBack={props.onBack} onPane={props.onPane} pinned={props.pinned}>
      <MessageList drawn={drawn} list={list} scroll={scroll} entries={entries} listed={listed} firstUnread={view?.firstUnreadId ?? null}
        liveLine={view?.liveLine ?? null} unloaded={view !== null && !view.listed ? view.line : null}
        name={view?.title ?? title} timeZone={timeZone} origin={location.origin} atEnd={standing.value} rows={offered.rows} waits={offered.waits}
        onUndo={undo} onSendAgain={sendAgain} listRef={listEl} onNearTop={() => void model?.loadEarlier()} onMoved={() => controls.moved()}
        onStanding={(atEnd) => {
          standing.value = atEnd;
        }} />
      {model !== null && view !== null && (
        <ChatBottom view={view} replies={replies} sending={sending} composerRef={composer} tapWord={tapWord} onSend={send}
          onTyped={(text) => {
            model.typed(text);
            return model.view.get().draft;
          }}
          onFocus={() => {
            toEnd();
            writing.value = true;
          }}
          onBlur={() => {
            writing.value = false;
          }}
          onLeave={leave} onNext={goOn} onNotAQuestion={notAQuestion} onPane={props.onPane} />
      )}
      {model !== null && view !== null && stood.prompt !== null && (
        <ConfirmDialog prompt={stood.prompt} waits={view.waits} onSend={() => void writes.run(() => model.confirmPrompt())}
          onCancel={() => model.cancelPrompt()} />
      )}
    </ChatRegion>
  );
}
