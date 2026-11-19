// A chat's screen (the system design's S7.2 to S7.7; the design, 7.3, 7.7 and
// section 8; the look-and-feel addendum, 3.2 and 4.13), which the item's
// screen draws for an item of kind `chat`: the chat is an item, opens at the
// item's route by its tag, and stands in the pass that screen walks.
// ChatView.swift, carried; what differs is said here.
//
// The screen is its bar, what the frame pins under a bar, and the list. What
// a chat is, which messages it lists and what a send does are core's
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
//   the page's clock, and says whether the list stands at its end. Nothing
//   tells it of a scroll yet, and nothing moves the list: that is the list's
//   adapter's, which this screen does not have yet;
// - the list's write controls (chat/listControls.ts): which of Undo and Send
//   again stands under a message, and whether they wait, asked in each
//   drawing; every write the list starts is begun through that record, inside
//   the act, once the tap has been taken;
// - that John has seen the chat, noted once it is first drawn listed. That
//   he opened it is the item's screen's to note, as for any item.
//
// The strip is the page's: the frame hands it in with what it pins, and it
// is laid over a room of its own between the bar and the list, so that none
// of its steps changes the list's box (chat.css). Undo under a message is the
// session's Undo on a chat, which goes back to the item beneath where the
// write undone is the held Chat that pushed this chat over it.
//
// Every record here is a session's own chat's: a session that is replaced,
// and a pass that moves on to another chat, begin with new ones.
import { useSignal } from "@preact/signals";
import type { ComponentChildren, VNode } from "preact";
import { useEffect, useMemo, useRef } from "preact/hooks";
import type { HistoryState, Route } from "../../core/app/routes";
import type { InboxSession } from "../../core/app/session";
import { DrawnList } from "../../core/chat/drawn";
import type { ShownAtTap } from "../../core/chat/drawn";
import type { ChatEntry } from "../../core/chat/entries";
import { ListControls } from "../../core/chat/listControls";
import type { ChatModel } from "../../core/chat/model";
import { ChatList } from "../../core/chat/scroll";
import { titleBeforeLoading } from "../../core/chat/sessionChat";
import type { Item } from "../../core/wire/item";
import type { JsonValue } from "../../core/wire/json";
import { signalOf } from "../cells";
import { ChatBar } from "./ChatBar";
import { MessageList } from "./MessageList";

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
}

// The entries of a chat that has no model yet.
const NO_ENTRIES: readonly ChatEntry[] = [];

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
  // The screen's title: a line of core's, or a title made by core.
  title: string;
  // The chat's own tag.
  tag: string;
  onBack: () => void;
  // Opens the pane of the chat's session; null for a chat with no pane session.
  onPane: (() => void) | null;
  // What the frame pins under the bar.
  pinned?: ComponentChildren;
  // The list.
  children?: ComponentChildren;
}

// The screen as it stands: what it says of the chat, its bar, what is pinned
// under the bar, and the list. It is a function of its props and keeps
// nothing.
export function ChatRegion(props: ChatRegionProps): VNode {
  return (
    <div class="chat" data-testid="chat" data-item={props.id} data-listed={flag(props.listed)} data-positron={flag(props.positron)} data-bottom={props.bottom}>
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
  const controls = useMemo(() => new ListControls({
    now,
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (timer) => {
      if (typeof timer === "number") window.clearTimeout(timer);
    },
  }), [session, id, now]);
  useEffect(() => () => controls.gone(), [controls]);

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

  // The list goes to its end at John's own act (S7.2). The move is the
  // list's adapter's, which this screen does not have yet: until it does,
  // nothing moves.
  const toEnd = (): void => undefined;
  // Send again under a message, with what the list had drawn at the tap.
  const sendAgain = (messageId: string, tap: ShownAtTap | null): void => {
    if (model === null) return;
    toEnd();
    void controls.run(() => model.resend(messageId, tap));
  };
  // Undo under a message: the session's Undo on a chat, after which the screen goes back where it says so.
  const beneath = props.state.from === "item";
  const undo = (): void => void controls.run(async () => {
    if (await session.undoInChat(id, beneath)) page.current.onBack();
  });

  // Before the chat has its model the screen says what the item says: its fixed title, and no message.
  const title = view?.navigationTitle ?? titleBeforeLoading(chat.positron);
  return (
    <ChatRegion id={id} listed={listed} positron={view?.positron ?? chat.positron} bottom={view?.bottom.type} title={title} tag={chat.tag}
      onBack={props.onBack} onPane={props.onPane} pinned={props.pinned}>
      <MessageList drawn={drawn} entries={entries} listed={listed} liveLine={view?.liveLine ?? null} unloaded={view !== null && !view.listed ? view.line : null}
        name={view?.title ?? title} timeZone={timeZone} origin={location.origin} atEnd={list.standsAtEnd} rows={offered.rows} waits={offered.waits}
        onUndo={undo} onSendAgain={sendAgain} />
    </ChatRegion>
  );
}
