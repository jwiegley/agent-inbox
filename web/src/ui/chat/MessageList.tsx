// The chat's list (the system design's S7.2; the design, 7.7 and section 8):
// the entries as the model lists them, oldest first, then the agent's live
// line, then the list's end. It is a log that takes the focus, so that the
// keyboard scrolls it.
//
// The record of what was drawn (7.7 point 2). After every render of the list
// that reached the DOM, the list hands the record (core/chat/drawn.ts) the
// two values that render drew from, the entries and whether the chat was
// listed, each captured in the render's own closure: so the record is what
// the DOM holds, a message drawn below the fold included, and a change of
// the model that no render has yet drawn is not in it. The effect that does
// so has no list of dependencies, and runs after each render; a tap on a
// control that sends reads the record through the tap's helper (tap.ts) and
// never the model.
//
// Where the list stands (S7.2; section 8). The list attaches its scroll's
// one adapter (listScroll.ts) to its element, for the record of where the
// list stands that the screen hands it (core/chat/scroll.ts), and lets it go
// with that record. After every render that reached the DOM, once the record
// of what was drawn is written, a later effect tells the scroll: first
// that the chat opens, in the first drawing of a listed chat, and of one
// listed anew, at which the list goes to its end (J226); then that the list
// was drawn anew, at which the adapter keeps the place John reads at and
// keeps a list at its end there. The rows the
// adapter measures are the list's children that carry an entry's id. The
// adapter is handed whether this device has a pointer that rests at all, and
// the room at the list's foot, the list's end, with the one write of its
// height (viewport.ts): under a mouse at rest it holds the list where it
// stands (CC-213). What
// the adapter says, that John scrolled near the top, whether the list stands
// at its end, and that a move left the rows elsewhere, goes to the screen as
// its latest drawing has it; nothing here moves the list.
//
// The list keeps which folded messages John opened whole, for as long as its
// record stands, a session's own chat. Everything else it draws is handed to
// it: which controls stand under a message and whether they wait is core's
// (chat/listControls.ts), and whether the list stands at its end is the
// screen's to say, as the adapter told it.
//
// What is drawn again. The screen is drawn at each key John types in the
// composer, and the list with it. The list's element is made anew only when
// one of the values it draws from is another, and an element that is the
// one drawn before is not drawn again, nor any message under it: so typing
// redraws the composer alone, while the entries are the model's one array
// and the controls core's one map. The presses that element hands on are
// read at the press, of the latest drawing's props. What the list records
// and tells its scroll after a render, it does after every render still.
import { signal } from "@preact/signals";
import type { Ref, RefObject, VNode } from "preact";
import { useLayoutEffect, useMemo, useRef } from "preact/hooks";
import type { DrawnList, ShownAtTap } from "../../core/chat/drawn";
import { entryId } from "../../core/chat/entries";
import type { ChatEntry } from "../../core/chat/entries";
import type { RowControls } from "../../core/chat/listControls";
import type { ChatList } from "../../core/chat/scroll";
import { pointerCanRest } from "../../ports";
import type { Busy } from "../look/Button";
import { flag } from "../side/SessionRow";
import { setHeld } from "../viewport";
import { FirstListed, attachListScroll, rowBoxes } from "./listScroll";
import type { ListScroll } from "./listScroll";
import { Message } from "./Message";
import { atTap } from "./tap";

// No control under a message.
const NO_CONTROLS: RowControls = { undo: false, sendAgain: false };

// No message opened.
const NONE_OPENED: ReadonlySet<string> = new Set();

export interface ListRegionProps {
  // The entries, oldest first; none while the chat is not listed.
  entries: readonly ChatEntry[];
  // The line about the agent's work, hera's own words; null while there is none.
  liveLine: string | null;
  // The session's title, over each message of the agent's.
  name: string;
  // The zone of the messages' times.
  timeZone: string;
  // The page's own origin, which no link of a message may go to.
  origin: string;
  // Whether the list stands at its end.
  atEnd: boolean;
  // The folded messages John opened whole, by `message_id`.
  opened: ReadonlySet<string>;
  // The controls under each message that has one, by `message_id`, and whether they wait.
  rows: ReadonlyMap<string, RowControls>;
  waits: Busy;
  // Show more's press under the message of that id.
  onShowMore: (messageId: string) => void;
  // The press of Undo under a message.
  onUndo: () => void;
  // The listener of Send again under the message of that id.
  sendAgain: (messageId: string) => () => void;
  // The list's element, for the screen that asks whether the list has the focus.
  listRef?: Ref<HTMLDivElement>;
}

// The list as it stands. It is a function of its props and keeps nothing.
export function ListRegion(props: ListRegionProps): VNode {
  return (
    <div class="scroll chat-list" data-testid="chat-list" role="log" tabIndex={0} data-at-end={flag(props.atEnd)} ref={props.listRef}>
      {props.entries.map((entry) => {
        const id = entryId(entry);
        return (
          <Message key={id} entry={entry} name={props.name} timeZone={props.timeZone} origin={props.origin} opened={props.opened.has(id)}
            controls={props.rows.get(id) ?? NO_CONTROLS} busy={props.waits} onShowMore={() => props.onShowMore(id)} onUndo={props.onUndo}
            onSendAgain={props.sendAgain(id)} />
        );
      })}
      {props.liveLine !== null && (
        <p class="msg-live" data-testid="live-line">
          <span class="working-dot" aria-hidden="true" />
          {props.liveLine}
        </p>
      )}
      <div class="chat-end" data-testid="chat-end" aria-hidden="true" />
    </div>
  );
}

export interface MessageListProps extends Omit<ListRegionProps, "opened" | "onShowMore" | "sendAgain" | "listRef"> {
  // The record of what the list drew, a session's own chat's.
  drawn: DrawnList;
  // Whether a page of the chat's messages has come.
  listed: boolean;
  // Send again under the message of that id, with what the list had drawn at the tap.
  onSendAgain: (messageId: string, tap: ShownAtTap | null) => void;
  // The record of where the list stands, a session's own chat's, which the list's scroll tells and obeys.
  list: ChatList;
  // John scrolled near the list's top: earlier messages are asked for.
  onNearTop: () => void;
  // Whether the list stands at its end, as its scroll says after each step.
  onStanding: (atEnd: boolean) => void;
  // A move of the list's scroll left the rows elsewhere than they stood.
  onMoved: () => void;
  // The list's element, for the list's scroll and for the screen that asks whether the list has the focus.
  listRef: RefObject<HTMLDivElement>;
  // Where the screen finds the list's scroll, for John's acts: the list puts it there while its element stands.
  scroll: { current: ListScroll | null };
}

export function MessageList(props: MessageListProps): VNode {
  const { drawn, entries, listed, list, listRef, scroll: held, liveLine, name, timeZone, origin, atEnd, rows, waits } = props;
  // The folded messages John opened whole, kept for the record they were drawn into: another chat, or another session's, begins with none.
  const opened = useMemo(() => signal<ReadonlySet<string>>(NONE_OPENED), [drawn]);
  const shown = opened.value;
  // The latest of what the screen gave, for what the list's scroll tells between drawings, and for the presses of an element drawn before.
  const latest = useRef(props);
  latest.current = props;
  // The record of what the DOM holds: after every render, the values this render drew from.
  useLayoutEffect(() => { drawn.commit(entries, listed); });
  // The list's scroll: one adapter for the record of where the list stands, on the list's element, let go with either.
  const first = useMemo(() => new FirstListed(), [list]);
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el === null) return undefined;
    const made = attachListScroll(el, list, {
      rows: () => rowBoxes(el.querySelectorAll<HTMLElement>(":scope > *")),
      onNearTop: () => latest.current.onNearTop(),
      onStanding: (atEnd) => latest.current.onStanding(atEnd),
      onMoved: () => latest.current.onMoved(),
      canRest: pointerCanRest(),
      hold: (px) => {
        const room = el.querySelector<HTMLElement>(":scope > .chat-end");
        if (room !== null) setHeld(px, room);
      },
      isRoom: (part) => part.classList.contains("chat-end"),
    });
    held.current = made;
    return () => {
      made.dispose();
      if (held.current === made) held.current = null;
    };
  }, [list, listRef, held]);
  // What the scroll is told, after every render and after the record: that a chat first drawn listed opens, at its end, then that the list was drawn anew.
  useLayoutEffect(() => {
    const scroll = held.current;
    if (scroll === null) return;
    if (first.drawn(listed)) scroll.opened();
    scroll.committed();
  });
  // The list's element: the one drawn before, until a value it draws from is another.
  const region = useMemo(() => (
    <ListRegion entries={entries} liveLine={liveLine} name={name} timeZone={timeZone} origin={origin} atEnd={atEnd}
      opened={shown} rows={rows} waits={waits} onUndo={() => latest.current.onUndo()} listRef={listRef}
      onShowMore={(messageId) => {
        opened.value = new Set([...opened.value, messageId]);
      }}
      sendAgain={(messageId) => atTap(drawn, (tap) => latest.current.onSendAgain(messageId, tap))} />
  ), [entries, liveLine, name, timeZone, origin, atEnd, shown, rows, waits, listRef, drawn, opened]);
  return region;
}
