// One entry of a chat (the system design's S7.2 and S7.5 to S7.7; C2.2,
// C11.4; the look-and-feel addendum, 4.13): rows, not bubbles.
// ChatMessageView.swift, carried.
//
// - The agent's message runs as wide as the list, under the session's name
//   and the time it was made, with `after other input` beside them where it
//   follows other input in the session. Its text is drawn by its `format`, as
//   sent (C0.4): Markdown for `markdown`, a `pre` for `pane`, and a paragraph
//   that keeps its line breaks for `plain` or a format this build does not
//   know. The question it ends with on a line of its own, its `ask`, stands
//   after the rest in bold, and is never read as Markdown. A folded message
//   that John has not opened draws its first lines, each as one line, and
//   Show more: a line of Markdown with its inline Markdown read, as the
//   whole message's is, but that a link in it is the words of its label and
//   no anchor, since the line is cut where its column ends and an anchor
//   whose host is cut off does not name what it opens (P3); and a fenced
//   block's line, like every line of another format, as it stands. The
//   message opened whole draws each link as its anchor, its host after it.
// - A message from a sender this build does not know runs the same way,
//   under its time alone.
// - John's is the tinted block at the end, his words as he wrote them, never
//   read as Markdown; under it the line hera gives about its delivery, as it
//   stands, in the tone of its state, then Undo and Send again where the
//   list's controls say they stand. Each of the two says that it is a write
//   control of the list (`data-part`, read by part.ts): a press on one
//   while John writes does not end his writing (core/chat/writing.ts).
// - A divider and a muted line are their words, centred.
// - Every entry's element says which message it stands for, a divider and a
//   muted line as a message does: the list's scroll finds an entry's row by
//   that id (listScroll.ts).
// - A message whose text is withheld draws its name and its time alone.
//
// Which form a text takes, what a folded message shows, where a question is
// set apart, the tone of a delivery line and which controls stand under a
// message are core's (chat/entries.ts, chat/listControls.ts); this file
// writes the elements. The blocks that Markdown draws are styled where the
// item's context is (item.css, `item-context`), and an agent's text carries
// that class beside its own, so that a message's Markdown reads as an item's
// context does. A folded line that is read as Markdown carries the class on
// its own paragraph: its code then reads as the context's does, and the
// lines keep their own spacing.
//
// It is a function of its props and keeps nothing.
import type { VNode } from "preact";
import { deliveryTone, foldedPreview, splitAsk } from "../../core/chat/entries";
import type { ChatEntry } from "../../core/chat/entries";
import type { RowControls } from "../../core/chat/listControls";
import * as L from "../../core/lines";
import type { ChatMessage } from "../../core/wire/events";
import { parseWireTime } from "../../core/wire/time";
import { Button } from "../look/Button";
import type { Busy } from "../look/Button";
import { Time } from "../look/Time";
import { Markdown } from "../markdown/Markdown";
import { flag } from "../side/SessionRow";

export interface MessageProps {
  entry: ChatEntry;
  // The session's title, over each message of the agent's.
  name: string;
  // The zone of the messages' times.
  timeZone: string;
  // The page's own origin, which no link of a message may go to.
  origin: string;
  // Whether John has opened the message whole, where it is folded.
  opened: boolean;
  // The controls that stand under the message, and whether they wait, and for what (Button.tsx, `Busy`).
  controls: RowControls;
  busy: Busy;
  // Show more's press.
  onShowMore: () => void;
  // The press of Undo under the message.
  onUndo: () => void;
  // The listener of Send again under the message, which takes what the list had drawn first (tap.ts).
  onSendAgain: () => void;
}

// The mark of a write control of the list, as the button's `data-part`.
const LIST_CONTROL = { part: "list-control" } as const;

// A text of the agent's by its `format` (C0.4).
function formatted(text: string, format: string, origin: string): VNode {
  if (format === "markdown") return <Markdown text={text} origin={origin} />;
  if (format === "pane") return <pre>{text}</pre>;
  return <p class="msg-plain">{text}</p>;
}

// A message's text whole: by its format, and the question it ends with set apart after it.
function whole(text: string, message: ChatMessage, origin: string): VNode {
  const split = splitAsk(text, message.ask);
  return (
    <div class="msg-text item-context" data-testid="message-text">
      {split === null ? formatted(text, message.format, origin) : (
        <>
          {split.before !== "" && formatted(split.before, message.format, origin)}
          <p class="msg-ask msg-plain" data-testid="message-ask">{split.ask}</p>
        </>
      )}
    </div>
  );
}

// A folded message's first lines: pane text in the pane's element, any other
// one paragraph a line. A line that core marks as code is drawn as it
// stands; every other is a line of Markdown, drawn with its inline Markdown
// read (core/chat/entries.ts, `foldedPreview`), a link in it as the words of
// its label (`inlineOnly` of ui/markdown/Markdown.tsx).
function preview(text: string, format: string, origin: string): VNode {
  const lines = foldedPreview(text, format);
  return (
    <div class="msg-text" data-testid="message-text">
      {format === "pane" ? <pre>{lines.map((line) => line.text).join("\n")}</pre> : lines.map((line, at) => (
        line.code ? <p key={at}>{line.text}</p> : <p key={at} class="item-context"><Markdown text={line.text} origin={origin} inlineOnly /></p>
      ))}
    </div>
  );
}

// John's own message.
function Johns({ message, controls, busy, onUndo, onSendAgain }: { message: ChatMessage } & Pick<MessageProps, "controls" | "busy" | "onUndo" | "onSendAgain">): VNode {
  const delivery = message.delivery;
  const line = delivery?.line ?? null;
  return (
    <article class="msg" data-testid="message" data-message-id={message.message_id} data-from="john">
      {message.text !== null && <div class="msg-text" data-testid="message-text">{message.text}</div>}
      {delivery !== null && (line !== null || controls.undo || controls.sendAgain) && (
        <div class="msg-delivery" data-tone={deliveryTone(delivery.state) ?? undefined}>
          {line !== null && <span data-testid="delivery-line">{line}</span>}
          {controls.undo && <Button icon="undo" testid="message-undo" data={LIST_CONTROL} busy={busy} onClick={onUndo}>{L.undo}</Button>}
          {controls.sendAgain && <Button icon="send" testid="send-again" data={LIST_CONTROL} busy={busy} onClick={onSendAgain}>{L.sendAgain}</Button>}
        </div>
      )}
    </article>
  );
}

export function Message(props: MessageProps): VNode {
  const { entry } = props;
  if (entry.type !== "message") return <p class="msg-divider" data-testid={entry.type} data-message-id={entry.id}>{entry.text}</p>;
  const message = entry.message;
  if (message.from === "john") return <Johns message={message} controls={props.controls} busy={props.busy} onUndo={props.onUndo} onSendAgain={props.onSendAgain} />;
  const agents = message.from === "agent";
  const text = message.text;
  const folded = entry.folded && !props.opened && text !== null;
  // The time as C11.0 writes one, in the screen's zone; a time that cannot be read is shown as served.
  const moment = parseWireTime(message.at);
  return (
    <article class="msg" data-testid="message" data-message-id={message.message_id} data-from={agents ? "agent" : "unknown"} data-folded={flag(folded)}>
      <p class="msg-head">
        {agents && <span class="msg-name" data-testid="message-name">{props.name}</span>}
        <span class="msg-time">
          <Time at={message.at} text={moment === null ? message.at : L.hm(moment, props.timeZone)} timeZone={props.timeZone} testid="message-time" />
        </span>
        {message.after_other_input && <span class="msg-time" data-testid="message-mark">{L.afterOtherInput}</span>}
      </p>
      {text !== null && (folded ? preview(text, message.format, props.origin) : whole(text, message, props.origin))}
      {folded && <Button variants={["quiet"]} icon="disclose" expanded={false} testid="show-more" onClick={props.onShowMore}>{L.showMore}</Button>}
    </article>
  );
}
