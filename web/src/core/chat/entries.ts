// A chat's entries as its screen lists them, oldest first (the system
// design's S7.2, S7.5, S7.7; C2.2): the order, the dividers, the lines of
// input from outside the chat, which message folds, and where reading
// resumes; and of one message, a folded one's first lines, the question it
// ends with, and the tone of its delivery line. `ChatEntry`,
// `ChatModel.entries(from:timeZone:)`, `ordered`, `lineCount` and
// `firstUnread` of ChatModel.swift, carried, with `firstLines` and `split` of
// ChatMessageView.swift, which decide and so belong here.
//
// Nothing here keeps a message: each function reads the list it is given and
// gives a new one.
import * as L from "../lines";
import { foldedLines } from "../markdown/blocks";
import type { FoldedLine } from "../markdown/blocks";
import type { ChatMessage } from "../wire/events";
import { parseWireTime } from "../wire/time";

// One entry of a chat.
export type ChatEntry =
  // A message of the agent's or of John's, or one from a sender this build
  // does not know. `folded` marks an older agent message of more than
  // UNFOLDED_LINES lines, which the screen shows by its first FOLDED_LINES;
  // the message itself stays whole.
  | { type: "message"; message: ChatMessage; folded: boolean }
  // A break in the conversation, a message's `divider` (S7.7).
  | { type: "divider"; id: string; text: string }
  // Input from outside the chat, a message `from` `other` (S7.5).
  | { type: "muted"; id: string; text: string };

// The `message_id` of the message the entry shows, whichever way it shows it.
export function entryId(entry: ChatEntry): string {
  return entry.type === "message" ? entry.message.message_id : entry.id;
}

// Above this many lines an older agent message is folded (S7.2).
export const UNFOLDED_LINES = 12;

// The lines a folded message shows (S7.2).
export const FOLDED_LINES = 3;

// A message with the moment it was made, by which it is placed: a time that
// cannot be read comes after every time that can. decodeChatMessage refuses
// one, so that this only keeps the order one order for a list made by hand.
interface Placed { message: ChatMessage; moment: number }

function placed(message: ChatMessage): Placed {
  return { message, moment: parseWireTime(message.at) ?? Infinity };
}

// The one order of a chat's messages, oldest first: by `at`, the time each
// was made, then by `seq`, then by `message_id`. A message that changed took
// a new seq and keeps its place, by its time.
function byPlace(a: Placed, b: Placed): number {
  if (a.moment !== b.moment) return a.moment < b.moment ? -1 : 1;
  if (a.message.seq !== b.message.seq) return a.message.seq - b.message.seq;
  if (a.message.message_id === b.message.message_id) return 0;
  return a.message.message_id < b.message.message_id ? -1 : 1;
}

// `messages` oldest first, in that order, in a new list.
export function ordered(messages: readonly ChatMessage[]): ChatMessage[] {
  return messages.map(placed).sort(byPlace).map((one) => one.message);
}

// Whether `a` stands before `b` in that order: the chat's model asks it of
// the messages it holds against the oldest of a page (model.ts), by the rule
// its list is ordered by. False of a message and itself, by its place and
// its id.
export function placedBefore(a: ChatMessage, b: ChatMessage): boolean {
  return byPlace(placed(a), placed(b)) < 0;
}

// The lines of `text`, counted at LF, the line ending of every text hera serves (C0.4); 0 for none.
function lineCount(text: string | null): number {
  if (text === null) return 0;
  let lines = 1;
  for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) lines += 1;
  return lines;
}

// A message that is the agent's own word: no divider, which stands for a break and says nothing.
function isAgentMessage(message: ChatMessage): boolean {
  return message.from === "agent" && message.divider === null;
}

// A divider's line: C11.0's {time} of the message's `at` in `timeZone`, and
// the time as served where it cannot be read. `fresh-context` is a session
// that began a new conversation; `restarted`, `binding-lost` and a value this
// build does not know read as a restart.
function dividerLine(message: ChatMessage, divider: string, timeZone: string): string {
  const moment = parseWireTime(message.at);
  const time = moment === null ? message.at : L.hm(moment, timeZone);
  return divider === "fresh-context" ? L.freshContext(time) : L.sessionRestarted(time);
}

// The entries of `messages`, in `ordered`'s order, the times of their lines in `timeZone`.
//
// - A message that was undone, whose `delivery.state` is `cancelled`, is not
//   listed: its text went back to the composer (C2.2).
// - A message with a `divider` is a divider, whoever it is from.
// - A message `from` `other` is a muted line: what John typed in the pane
//   when its `via` is `pane`, without its text when that is withheld, else
//   that another session sent a message (S7.5).
// - Every other message is a message. An agent's is folded when its text has
//   more than UNFOLDED_LINES lines, unless it is the newest agent message
//   listed, which is always open (S7.2). John's never folds, nor one from a
//   sender this build does not know.
export function chatEntries(messages: readonly ChatMessage[], timeZone: string): ChatEntry[] {
  const listed = ordered(messages).filter((message) => message.delivery?.state !== "cancelled");
  let newestAgent = -1;
  listed.forEach((message, index) => {
    if (isAgentMessage(message)) newestAgent = index;
  });
  return listed.map((message, index): ChatEntry => {
    if (message.divider !== null) return { type: "divider", id: message.message_id, text: dividerLine(message, message.divider, timeZone) };
    if (message.from === "other") {
      const text = message.via === "pane" ? L.youInThePane(message.withheld ? null : message.text) : L.anotherSessionSentAMessage;
      return { type: "muted", id: message.message_id, text };
    }
    return { type: "message", message, folded: message.from === "agent" && index !== newestAgent && lineCount(message.text) > UNFOLDED_LINES };
  });
}

// Whether `entries`, a chat's list, show a message of John's in its hold
// (`delivery.state` `in_hold`): his last send's outcome is not known yet.
// While they do, no chip sends another word: not one of John's own quick
// replies (replies.ts), and not one of the chat's own, hera's, which hera
// keeps offered until the session's next message (the look, 4.2 and section
// 8; `ChatModel.sendQuickReply`).
export function showsAHold(entries: readonly ChatEntry[]): boolean {
  return entries.some((entry) => entry.type === "message" && entry.message.from === "john" && entry.message.delivery?.state === "in_hold");
}

// Where reading resumes (S7.2): the `message_id` of the first agent message,
// in `ordered`'s order, whose `seq` is above `seenSeq`, the seq of the last
// message seen; with null, for a chat never seen, the first agent message.
// A divider, a message of John's and a line of other input are passed over.
// Null when nothing is unread.
export function firstUnread(messages: readonly ChatMessage[], seenSeq: number | null): string | null {
  const first = ordered(messages).find((message) => isAgentMessage(message) && (seenSeq === null || message.seq > seenSeq));
  return first === undefined ? null : first.message_id;
}

// What a folded message shows of `text`, at most FOLDED_LINES lines, none of
// which holds a line feed. For the format `markdown`, the first lines of its
// blocks run together (`foldedLines`): a line that is not `code` is drawn
// with its inline Markdown read, and a fenced block's line as it stands. For
// any other format, the text's first lines, cut at LF, their characters as
// sent: each is drawn as it stands, so each says `code`, and none of it is
// read as Markdown.
export function foldedPreview(text: string, format: string): FoldedLine[] {
  if (format === "markdown") return foldedLines(text).slice(0, FOLDED_LINES);
  return text.split("\n", FOLDED_LINES).map((line) => ({ text: line, code: true }));
}

// Where the question a message ends with, its `ask`, is set apart (C2.2):
// when `text` ends with a non-empty `ask` code unit for code unit, on a line
// of its own (the text is the ask alone, or a line feed stands before it),
// the text before that line feed, and the ask. Else null, and the text shows
// whole, as sent: nothing is moved onto a line of its own that was not on one.
export function splitAsk(text: string, ask: string | null): { before: string; ask: string } | null {
  if (ask === null || ask === "" || !text.endsWith(ask)) return null;
  const start = text.length - ask.length;
  if (start === 0) return { before: "", ask };
  if (text[start - 1] !== "\n") return null;
  return { before: text.slice(0, start - 1), ask };
}

// The tone of the line under a message of John's, by its `delivery.state`
// (the look, 4.13): null, the muted default, while the message travels and
// once it is delivered or undone; `attention` when hera holds it or could not
// confirm it, and for a state this build does not know, which asks to be
// looked at; `danger` when it was refused or its session has stopped. The
// words of the line are hera's either way (C11.4).
export function deliveryTone(state: string): "attention" | "danger" | null {
  switch (state) {
    case "in_hold":
    case "saved":
    case "waiting":
    case "sending":
    case "sent":
    case "replied":
    case "cancelled":
      return null;
    case "refused":
    case "session_stopped":
      return "danger";
    default:
      return "attention";
  }
}
