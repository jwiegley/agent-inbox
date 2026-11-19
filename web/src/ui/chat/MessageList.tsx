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
// The list keeps which folded messages John opened whole, for as long as its
// record stands, a session's own chat. Everything else it draws is handed to
// it: which controls stand under a message and whether they wait is core's
// (chat/listControls.ts), and where the list stands is the screen's to say.
import { signal } from "@preact/signals";
import type { Ref, VNode } from "preact";
import { useLayoutEffect, useMemo } from "preact/hooks";
import type { DrawnList, ShownAtTap } from "../../core/chat/drawn";
import { entryId } from "../../core/chat/entries";
import type { ChatEntry } from "../../core/chat/entries";
import type { RowControls } from "../../core/chat/listControls";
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
  // The one line of a chat that could not be opened, hera's reason or the offline line; null for a chat that is listed, and while nothing says why it is not.
  unloaded: string | null;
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
  waits: boolean;
  // Show more's press under the message of that id.
  onShowMore: (messageId: string) => void;
  // The press of Undo under a message.
  onUndo: () => void;
  // The listener of Send again under the message of that id.
  sendAgain: (messageId: string) => () => void;
  // The list's element, for the screen that asks whether the list has the focus.
  listRef?: Ref<HTMLDivElement>;
}

// A state's attribute: `true` while it holds, and no attribute otherwise.
function flag(on: boolean): "true" | undefined {
  return on ? "true" : undefined;
}

// The list as it stands. It is a function of its props and keeps nothing.
export function ListRegion(props: ListRegionProps): VNode {
  return (
    <div class="scroll chat-list" data-testid="chat-list" role="log" tabIndex={0} data-at-end={flag(props.atEnd)} ref={props.listRef}>
      {props.unloaded !== null && <p class="empty" data-testid="chat-unloaded">{props.unloaded}</p>}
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

export interface MessageListProps extends Omit<ListRegionProps, "opened" | "onShowMore" | "sendAgain"> {
  // The record of what the list drew, a session's own chat's.
  drawn: DrawnList;
  // Whether a page of the chat's messages has come.
  listed: boolean;
  // Send again under the message of that id, with what the list had drawn at the tap.
  onSendAgain: (messageId: string, tap: ShownAtTap | null) => void;
}

export function MessageList(props: MessageListProps): VNode {
  const { drawn, entries, listed } = props;
  // The folded messages John opened whole, kept for the record they were drawn into: another chat, or another session's, begins with none.
  const opened = useMemo(() => signal<ReadonlySet<string>>(NONE_OPENED), [drawn]);
  // The record of what the DOM holds: after every render, the values this render drew from.
  useLayoutEffect(() => { drawn.commit(entries, listed); });
  return (
    <ListRegion entries={entries} liveLine={props.liveLine} unloaded={props.unloaded} name={props.name} timeZone={props.timeZone} origin={props.origin} atEnd={props.atEnd}
      opened={opened.value} rows={props.rows} waits={props.waits} onUndo={props.onUndo} listRef={props.listRef}
      onShowMore={(messageId) => {
        opened.value = new Set([...opened.value, messageId]);
      }}
      sendAgain={(messageId) => atTap(drawn, (tap) => props.onSendAgain(messageId, tap))} />
  );
}
