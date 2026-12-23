// A chat as its screen shows it (the system design's S7.2 to S7.7; the
// design's 7.3, 7.5 and 7.7; C1.6, C3.2, C3.4): its messages, the composer
// and what stands under it, and John's messages from the tap that sends
// them to their hold. `ChatModel` of ChatModel.swift, carried; what differs
// is said here.
//
// The messages. No store holds a chat's messages (the design, 7.3): they are
// read from hera into memory, `GET /v1/chats/{id}/messages`, at each `load`,
// after a resync, and whenever the stream brings one it does not show whole.
// A page that came is the chat from its oldest message on, with what the
// stream brought while the page was on its way, and the earlier pages John
// read back to stay under it wherever it does not contradict them
// (`earlierUnder`); the stream's own messages join a personal chat between
// pages, each by its id, the higher `rev` kept, and so does a page asked
// only to say what became of a message that left the outbox (`landed`).
// Until a page has come the chat is not listed: it shows no message, and
// takes no send (the design, 7.7 point 6). Older pages are read one at a
// time, from the oldest message placed (`loadEarlier`).
//
// Where the chat opens. At its end, whatever John has seen of it (J226 of
// 2026-12-16; chat/scroll.ts), so the model says nothing of it: until that
// day it read a mark of the last message he had seen, said the first agent
// message above it, where the chat then opened, and wrote the mark once the
// chat was drawn listed. It reads and writes no such mark any more.
//
// The chat itself. Whose turn it is, the live line, the chips, the marks,
// the route and the asker follow the session's newest snapshot of the chat
// (`stored`), chosen against the copy held as an item's are (`mergeDisplay`):
// a snapshot hera has replaced with one that could not be read is shown, and
// needs the pane, until a readable one comes, and a copy read before the
// session last marked the chat so is let go (`marksOf`).
//
// A Positron chat's text (C1.6). It is held only here, in memory, and only
// while the page may show Positron text: its messages, and the chat itself
// read whole when the copy held is withheld or behind the session's. No
// store is read or written for its composer. `forgetPositronText` drops what
// hera served of it at every purge, and whatever a read on its way then
// brings is dropped by an epoch read before the call; John's own words, the
// composer's text and what came back to it, stay in memory through a purge,
// and go when the chat's screen closes or the page is loaded anew. What
// comes back for the chat once no screen draws its model, an undone
// message's words (John's J47), is the flow's to keep for the composer the
// chat opens next, in memory, until a purge (`undrawn`, `undone`). A chat is
// the kind its newest snapshot says: one that turns Positron drops its
// messages and is listed again only from a fetch, its composer's text kept
// in memory alone; one that is Positron's no longer is a personal chat from
// then on, and its composer's text is stored.
//
// The composer. A personal chat's draft is kept in the store of drafts as it
// changes, and comes back from there when the chat loads. Whatever the
// composer takes before the chat's first load has read that store, a text
// handed back, an Undo's text or John's own first key, costs him nothing of
// it: no write is made until the read has ended, and the stored draft then
// stands after what the composer took, on a line of its own (`load`). Text
// that comes back to the composer (`takeBack`) stands before what it holds,
// on a line of its own; one that waited in the outbox comes with its message
// id, kept with the text until hera's list shows that message, which then
// takes the text out of the composer again where it still holds exactly
// that, or begins with it on a line of its own. A text whose message hera's
// list shows already does not come back at all: the words are in the chat.
//
// The lines. Under the composer stands the line about the last send, or the
// connection's, a read that failed: the newer of the two, and the other once
// the newer clears. hera heard clears the connection's.
//
// Sending (S7.4; C3.4, CC-20, CC-74; the design, 7.5 and 7.7 points 3 to 6).
// A message, a chip's word and a Send again each name the newest agent
// message the chat's list had drawn at the tap. The model never reads its
// own entries for that, and takes no id for it: each send is handed the tap,
// which only the record of what was drawn makes (drawn.ts), and that value
// stays with the message from then on: in the request, in a confirmation's
// second send, and in the outbox entry of a message that waits, whatever the
// chat lists by then. A text that came back to the composer and is sent from
// it again is a new tap, with what the list drew then. A tap that is none,
// of a chat that is not listed, sends nothing and keeps nothing; and neither
// does a tap of another chat's record, which names its chat: it is no press
// on this chat, and the model does nothing at all for it.
//
// Every call is the flow's (`call`), which alone reads what a failed call
// means. hera's 202 puts John's message into the list in its hold, until
// hera's own copy comes, and its hold is the flow's to track, whose Undo
// puts the text back before what the composer holds. A message hera did not
// answer for waits in the outbox, a personal chat's alone and one John
// confirmed nothing for; any other stays in the composer, kept with its id,
// so that the same text goes again under it and hera takes it once (C3.1).
//
// Two windows (the design, 7.8). A message this model put into the outbox
// may leave it by another window's doing, whose flow has no composer of the
// chat: its flush sent it, hera refused it there, or its 600 s ran out
// there, and the last two put its words into the stored draft, which this
// window's next key would write over. The model sees each such departure in
// its own flow's readings of the outbox, by the message's id, and brings
// the words back to the composer John looks at, with their id and `Not sent
// \u00B7 Send`: at once where the stored draft shows the other window's
// move, and otherwise once a page of hera's, asked after the departure was
// read, lists no such message (`departed`, `judgeAwaited`). A message hera
// lists was sent, and is never put back. hera's page is asked at every
// such departure: the stored draft also holds the words of a message the
// other window sent and John undid there, whose id hera has bound, and a
// text sent again under such an id would be answered as a replay and
// reach no session. Where hera lists the id the pair is let go, and words
// of an undone message stand in the composer as an Undo's do, with no id
// and no line. The departures one reading shows are judged together,
// against one read of the stored draft (`departed`): two messages the
// other window moved between two of this window's readings stand in that
// draft one after the other, and neither alone is what it holds.
//
// And where John undoes, in another window, a message of this chat, that
// window says so on the browser's channel, with the words where its flow
// wrote them to the stored draft, which only a personal chat's are, or where that
// window's model of the chat, kept with no screen drawing it, took them
// into its own composer and so into that draft (`undone`): the flow hands
// the telling to this model (`undoneElsewhere`), and the words stand in
// the composer John left open here at once, before what it holds, as an
// Undo's do; the model's own write of the joined text is the stored draft
// from then on. No key of his typed here before this window has read the
// departure can cost him the words then, as it could while the stored
// draft alone carried them. A window that the telling does not reach, or
// reaches late, is right by its readings as before, and takes no word
// twice.
//
// The stillness. The model owns the one clock of the chat's bottom
// (still.ts), and says that the bottom moved:
//
// - at its first drawing, and at the first drawing of each screen that takes
//   the model after that (`drawnAnew`);
// - when the chat becomes listed or stops being so;
// - when the chips' words come, go or change, and when the words of John's
//   own quick replies do, which whoever draws them says (`ownRepliesChanged`);
// - when the newest agent message it lists is another: a chip and a quick
//   reply answer that message's question, and their tap names it (the
//   design, 7.7), so they wait before they name one that has just joined;
// - when what stands under the composer becomes another control, when the
//   Pane button comes or goes under a chat that takes no text, and when
//   the composer's rows change, by which every panel pinned over it stands
//   higher or lower: each but for John's own typing, under which nothing is
//   held;
// - when a send was taken, by hera or by the outbox, whatever stands there
//   after it, so that the second tap of a hurried double tap sends nothing;
// - when the model joins a text to one the composer held, one that came
//   back before it or the stored draft after it, though the composer stands
//   at its six rows and no row is added;
// - when hera asks for a confirmation, which comes over the bottom by
//   hera's answer and no press of his.
//
// For how long the bottom waits after a move is the clock's to keep, by
// whose move it was (still.ts; J139, as the stream's list and the item's
// screen keep it): the settle time for a move that his own act made, the
// first drawing of a chat he opened and its listing, a send of his that was
// taken, hera's question about it, and a text of his that comes back; and
// the rest time for one that came by hera's word and no act of his, her
// chips, a message of the session's, the control under the composer made
// another by the stream, the Pane button, her reason against a send, and
// the words of his own replies changed on another screen (`#set`).
//
// `view.waits` says that the controls that start a write wait, the
// confirmation's Send among them, and the model sets the view again once
// they no longer do. A chip's word also takes no tap while the list shows a
// message of John's in its hold, and while a message of his to this chat
// waits in the outbox (`sendQuickReply`; `view.queued`), whoever put it
// there, this model, one an earlier screen of the chat had, or another
// window, by the flow's reading of the outbox (`messageWaitsFor`): hera
// keeps its chips until the session's next message, and would take the word
// a second time.
//
// Send is John's own text's, and none of these moves holds it. It waits a
// settle time of its own, on clocks of its own, in two cases, and
// `view.sendWaits` says so, `send` and `sendThenNext` sending nothing
// meanwhile:
//
// - after the model itself joined a text to one the composer held
//   (`joined`): the composer's one message would then be words he typed and
//   words he has not seen come back, under a new id. A text into an empty
//   composer of a screen that stands, where Send was disabled and the text
//   goes under its kept id, holds nothing of it;
// - at a screen's first drawing of the chat that arms Send by text John did
//   not type in that drawing (`armedUnread`): the stored draft and the texts
//   the flow kept that a load puts into an empty composer, a text the flow
//   hands into one within the settle time of that drawing (`takeBack`), and
//   whatever the composer of a kept model holds when another screen takes
//   it (`drawnAnew`). Send then stands where another screen stood a moment
//   ago, over words he has not read there, and the second tap of a double
//   tap on the chat's row would send them. His own next key ends that wait
//   at once: the words are his in this drawing from then on.
//
// The view is one value, set whole, once for each change.
import { bindsNothing, stripTitle, unsentLine } from "../item/answerFlow";
import type { AnswerFlow, CallResult } from "../item/answerFlow";
import { paneSession } from "../item/canAct";
import { looksLikeCommand } from "../item/replyText";
import { withoutLoneSurrogates } from "../item/sheets";
import * as L from "../lines";
import { chatMessages, postMessage, resendMessage } from "../net/endpoints";
import { Cell } from "../observe";
import { mergeDisplay } from "../positron/merge";
import type { DraftStore } from "../store/drafts";
import type { Outbox } from "../store/outbox";
import { navigationTitle } from "../stream/row";
import { rowVersion } from "../stream/rowWrites";
import type { MessagesPage } from "../wire/chat";
import type { ChatMessage } from "../wire/events";
import { newUuid } from "../wire/ids";
import { hasUnknownValues, isChatId, withheldForm } from "../wire/item";
import type { Item } from "../wire/item";
import type { JsonValue } from "../wire/json";
import { isHerasOwn } from "../wire/refusal";
import type { Refusal } from "../wire/refusal";
import { formatWireTime, parseWireTime } from "../wire/time";
import type { HoldAccepted } from "../wire/writes";
import { newestAgentFace } from "./drawn";
import type { ShownAtTap } from "./drawn";
import { chatEntries, ordered, placedBefore, showsAHold } from "./entries";
import type { ChatEntry } from "./entries";
import { composerRows } from "./bottom";
import { BottomStill } from "./still";

// What a chat's model is given.
// - flow: every call goes through it (`call`), so that what a failed call
//   means is read in one place; it tracks the hold of each message hera took
//   (`track`), hands the chat's composer the texts that come back
//   (`chatOpened`), and keeps those that came back while none was open
//   (`takeTextsBack`), a Positron chat's until a purge.
// - outbox: where a personal chat's message waits while hera cannot be
//   reached; offline: whether that is so now, read at each tap; newId: a
//   message's id and a Send again's, a new UUID unless given.
// - drafts: a personal chat's composer.
// - stored: the session's newest snapshot of the chat, null for none.
// - whole: `GET /v1/items/{id}`, as the session reads it: null for a
//   Positron item while the page may hold no Positron text, and for a read
//   that began before the session last marked the item as superseded.
// - marksOf: how often the session has marked the chat as superseded.
// - offlineLine: the connection's line (C11.7), composed by the session.
// - mayShowPositronText: whether the page may hold Positron text now.
// - now, setTimeout, clearTimeout: the page's clock and timers, by which the
//   view is set again once the bottom's controls have waited their time.
// - timeZone: the zone of the dividers' times.
// - inputNoted: told of each edit of the composer that is John's own.
export interface ChatDeps {
  flow: AnswerFlow; outbox: Outbox; drafts: DraftStore;
  stored: (id: string) => Item | null;
  whole: (id: string) => Promise<{ item: Item | null; live: boolean }>;
  marksOf: (id: string) => number;
  offline: () => boolean;
  offlineLine: () => string;
  mayShowPositronText: () => boolean;
  now: () => number; timeZone: string; newId?: () => string; inputNoted?: () => void;
  // A time of hera's on the device's clock, as the engine measured the two (net/herasClock.ts): a hold's `due_at` is read through it before it is
  // compared with `now` (`pendingHolds`). Left out, her times are taken as the device's own.
  onDevice?: (herasMs: number) => number;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
  // The session's record of the refusals that do not end by themselves
  // (chat/standing.ts): told of each refusal of a send of this chat's, and
  // asked, for each drawing, why a send would be refused now. A model given
  // none holds to no refusal past its line.
  standing?: { note: (refusal: Refusal, status: number, route: string | null) => void; reason: (route: string | null) => string | null };
}

// What stands under the composer (S7.2, S6.4).
// - doneForNow: the composer is empty.
// - send: the composer holds text.
// - next: the composer is empty straight after a send, or in a chat out of the stream, which waits on nothing.
// - needsPane: the chat takes no text from the device, for `reason`; it has no composer.
export type ChatBottom = { type: "doneForNow" } | { type: "send" } | { type: "next" } | { type: "needsPane"; reason: string };

// A confirmation hera asks for before it takes a message (S7.4, C3.4): that
// the text goes as a command, or a steward's control by its name, with what
// it does.
export type ChatPrompt = { type: "command" } | { type: "control"; name: string; effect: string };

// What the chat's screen draws, as one value.
export interface ChatView {
  id: string;
  // The chat's own title: the asker's, `Positron item` while a Positron chat's text is not in memory, the chat's id when hera gives none.
  title: string;
  // The screen's title (navigationTitle): `Positron item` for a Positron chat, whatever memory holds.
  navigationTitle: string;
  positron: boolean;
  // Whether a page of the chat's messages has come: a chat that is not listed shows none and takes no send.
  listed: boolean;
  // Whether hera holds messages placed before the oldest listed.
  more: boolean;
  // The entries, oldest first; none while the chat is not listed.
  entries: ChatEntry[];
  // The composer's text.
  draft: string;
  bottom: ChatBottom;
  // The chips, while the composer is empty and the chat takes text.
  quickReplies: string[];
  // The line about the agent's work, while the turn is the agent's.
  liveLine: string | null;
  prompt: ChatPrompt | null;
  // The line under the composer; null for none.
  line: string | null;
  // Why hera would refuse a send of this chat's now, by a switch that does
  // not end by itself (chat/standing.ts), or null: the composer says it
  // before John types, and Send takes nothing. Always null for a chat that
  // takes no text, whose bottom has its own reason.
  standing: string | null;
  // What leaving the chat is called: `Done for now` for a chat, `Mark read` for any other item.
  leaveTitle: string;
  // Whether a message of John's to this chat waits in the outbox, by the flow's last reading of it, whoever put it
  // there, or one this model put there has left it with no word yet of what became of it: the list shows nothing of
  // such a message, and no chip sends another meanwhile.
  queued: boolean;
  // Whether the bottom offers Pane: the chat takes no text from the device, and a session asks it, whose pane that opens.
  offersPane: boolean;
  // Whether the bottom's controls that start a write wait, the bottom having just moved.
  waits: boolean;
  // Whether Send waits: the model has just joined a text to one the composer held, or a screen's first drawing of
  // the chat armed Send by text John did not type in it.
  sendWaits: boolean;
}

// A chat as drawn, but for the two waits, which the clocks say.
type Drawn = Omit<ChatView, "waits" | "sendWaits">;

// The most a message's text holds, in code points, as hera counts them (CC-24).
export const LONGEST_TEXT = 4000;

// The entries of a chat that is not listed.
const NO_ENTRIES: ChatEntry[] = [];

// A character that is not white space, as Unicode's property White_Space has it: a text without one is nothing to send.
const NOT_WHITE_SPACE = /\P{White_Space}/u;

// A message of John's, from the tap that sends it.
// - id: its `message_id`, the device's own.
// - again: whether that id was kept from an earlier send of the same text, which may have reached hera; false for a new id.
// - tap: what the list had drawn at the tap, which every transmission of the message carries.
// - atMs: the page's clock at the tap.
// - fromComposer: whether the text is the composer's, which leaves the composer once hera or the outbox holds it; a chip's word is not.
// - asCommand, confirm: what John has confirmed for it (C3.4, C8.6).
interface Outgoing { id: string; again: boolean; text: string; tap: ShownAtTap; atMs: number; fromComposer: boolean; asCommand: boolean; confirm: string | null;
  // Whether the message parks its chat as hera takes it (C3.4, CC-180; J210): said at the tap, and kept through a confirmation of the same message.
  park: boolean;
  // Whether his press confirmed the message as a command, which then goes at once (J253): one of his own quick replies (`sendOwnReply`), and
  // the same text sent again from the composer under the id it was kept by (`#idFor`). It goes `asCommand` where it reads as a command, and a
  // command's confirmation that hera asks all the same is given at once and never asked (`confirmedCommand`). A steward's control's is asked of
  // him as before (SEC-1): it names an effect his press never saw.
  atOnce: boolean }

// Whether `text` has more than `most` code points; the count stops once it is past `most`.
function longerThan(text: string, most: number): boolean {
  if (text.length <= most) return false;
  let count = 0;
  for (const _ of text) {
    count += 1;
    if (count > most) return true;
  }
  return false;
}

// A composer's text once `text` comes back to it while it holds `kept`: `text`, then what it held, on a line of its own.
function putBefore(text: string, kept: string): string {
  return kept === "" ? text : text + "\n" + kept;
}

// A composer's text once `text`, sent from it, has left it while it holds
// `draft`: the sent text goes, and what came back or was typed while the
// message was on its way stays. The sent text is taken out where it stands
// as whole lines, with one line feed beside it, the first of these that
// holds: it is the whole draft; it stands at the head, before a line feed,
// as when John typed on under it; at the end, after a line feed, as when a
// text came back before it; or between two line feeds, as when both
// happened. Else, where the draft still begins with it on the same line, as
// when he typed on without a line feed, that head goes. Any other draft, as
// one John edited meanwhile, stays as it is.
function afterSending(text: string, draft: string): string {
  if (draft === text) return "";
  if (draft.startsWith(text + "\n")) return draft.slice(text.length + 1);
  if (draft.endsWith("\n" + text)) return draft.slice(0, draft.length - text.length - 1);
  const within = draft.indexOf("\n" + text + "\n");
  if (within !== -1) return draft.slice(0, within) + draft.slice(within + 1 + text.length);
  return draft.startsWith(text) ? draft.slice(text.length) : draft;
}

// Whether `text` stands at the head of the composer's `draft` as whole lines: it is the draft, or the draft begins with it and a line feed.
function standsAtHead(text: string, draft: string): boolean {
  return draft === text || draft.startsWith(text + "\n");
}

// Which of `texts` stand at the head of the composer's `draft` one after
// another, each as whole lines: their indexes, in the order they stand
// there. Of two that stand at the same place the longer is taken, so that
// a text which begins with another's lines is found whole.
function standingAtHead(texts: readonly string[], draft: string): number[] {
  const found: number[] = [];
  let rest: string | null = draft;
  while (rest !== null) {
    let next: number | null = null;
    for (const [index, text] of texts.entries()) {
      if (found.includes(index) || !standsAtHead(text, rest)) continue;
      if (next === null || text.length > (texts[next] ?? "").length) next = index;
    }
    const text = next === null ? undefined : texts[next];
    if (next === null || text === undefined) break;
    found.push(next);
    rest = rest === text ? null : rest.slice(text.length + 1);
  }
  return found;
}

// The stored draft `stored` without those of `told` that stand at its head
// one after another, each as whole lines (`standingAtHead`), and that the
// composer's `draft` holds on lines of its own: the words another window
// wrote before the stored draft and told this composer of, which it took
// from the telling. The empty text where nothing else is stored; `stored`
// itself where none of them stands at its head, or the composer holds the
// first that does no longer.
function withoutTold(stored: string, told: readonly string[], draft: string): string {
  let rest = stored;
  for (const index of standingAtHead(told, stored)) {
    const text = told[index];
    if (text === undefined || !("\n" + draft + "\n").includes("\n" + text + "\n")) break;
    rest = rest === text ? "" : rest.slice(text.length + 1);
  }
  return rest;
}

// Whether `whole` is exactly some of `texts`, those at the indexes `among`,
// each once at most and each on lines of its own, one after another, before
// `kept` (`putBefore`): their indexes in the order they stand, or null
// where it is not. It is what a stored draft holds once another window has
// put each of them before a composer's text `kept`, in whatever order.
function arrangedBefore(whole: string, kept: string, texts: readonly string[], among: readonly number[]): number[] | null {
  const tried = new Set<string>();
  for (const index of among) {
    const text = texts[index];
    // Two that read the same stand for each other: one of them is tried at each place.
    if (text === undefined || tried.has(text)) continue;
    tried.add(text);
    if (whole === putBefore(text, kept)) return [index];
    if (!whole.startsWith(text + "\n")) continue;
    const after = arrangedBefore(whole.slice(text.length + 1), kept, texts, among.filter((other) => other !== index));
    if (after !== null) return [index, ...after];
  }
  return null;
}

// The control hera asks John to confirm, as its refusal's `args` name it (C11.1's `confirm_control`), or null where they name none.
function controlOf(args: JsonValue | null): { name: string; effect: string } | null {
  if (typeof args !== "object" || args === null || Array.isArray(args)) return null;
  const name = args["control"], effect = args["effect"];
  return typeof name === "string" && typeof effect === "string" ? { name, effect } : null;
}

// `message` again as a command, as the confirmation's Send would send it (`confirmPrompt`), where it is one of his own quick
// replies (`atOnce`) that did not go as one and hera's `refusal` asks whether it goes as a command (J253): his press confirmed
// that. Null for every other refusal: a command he confirmed already, whose question is then her line, and a steward's
// control's confirmation, which is his to give, since it names an effect his press never saw (the design's SEC-1;
// `#refused` asks it).
function confirmedCommand(message: Outgoing, refusal: Refusal): Outgoing | null {
  const asked = isHerasOwn(refusal) && refusal.error.code === "confirm_command";
  return asked && message.atOnce && !message.asCommand ? { ...message, asCommand: true } : null;
}

// hera's refusals of a message, and of a Send again, for a chat that takes no text now (C11.1): `chat_under_question`,
// the chat's session stands in a question and the chat is marked so, in the mark's own words with a period (CC-170);
// and `needs_pane`, the terminal's mark on a chat with no text path. The page had not heard of the mark when it sent; once the mark has come the bottom says it, and the
// refusal's line beside it would say the same again, so it is said no more (`#paneRefused`).
const TAKES_NO_TEXT: ReadonlySet<string> = new Set(["chat_under_question", "needs_pane"]);

// Why `chat` takes no text from the device, or null when it takes text. A
// value this build does not know, a superseded snapshot among them, reads
// `Answer in the pane.`, checked first, so that nothing unknown is guessed
// at. An item that is no chat by its id, one without a chat part, a chat
// whose route is `pane`, and one hera marks as needing the pane read the
// mark's line, else `Answer in the pane.`
function paneLine(chat: Item): string | null {
  if (hasUnknownValues(chat)) return L.answerInThePane;
  if (!isChatId(chat.id) || chat.chat === null || chat.chat.route === "pane" || chat.marks.needs_pane !== null)
    return chat.marks.needs_pane ?? L.answerInThePane;
  return null;
}

// Keeps `message` in `into` unless `into` holds its message at the same `rev` or a higher one; says whether it was kept.
function keepNewer(into: Map<string, ChatMessage>, message: ChatMessage): boolean {
  const held = into.get(message.message_id);
  if (held !== undefined && held.rev >= message.rev) return false;
  into.set(message.message_id, message);
  return true;
}

function sameBottom(a: ChatBottom, b: ChatBottom): boolean {
  return a.type === b.type && (a.type !== "needsPane" || b.type !== "needsPane" || a.reason === b.reason);
}

function sameWords(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((word, index) => word === b[index]);
}

// Whether two views draw the same: the entries are one list until the messages change.
function sameView(a: ChatView, b: ChatView): boolean {
  return a.id === b.id && a.title === b.title && a.navigationTitle === b.navigationTitle && a.positron === b.positron && a.listed === b.listed
    && a.more === b.more && a.entries === b.entries && a.draft === b.draft && sameBottom(a.bottom, b.bottom)
    && sameWords(a.quickReplies, b.quickReplies) && a.liveLine === b.liveLine && a.prompt === b.prompt && a.line === b.line && a.standing === b.standing
    && a.leaveTitle === b.leaveTitle && a.queued === b.queued && a.offersPane === b.offersPane && a.waits === b.waits && a.sendWaits === b.sendWaits;
}

export class ChatModel {
  // What the screen draws. Set whole, once for each change.
  readonly view: Cell<ChatView>;
  // The clock of the chat's bottom, which the model owns and hands to what shares the bottom.
  readonly still: BottomStill;

  readonly #deps: ChatDeps;
  #chat: Item;
  // How often the session had marked the chat as superseded when the model last looked.
  #heeded: number;
  // hera's messages of the chat, by id, in memory only.
  #messages = new Map<string, ChatMessage>();
  // Their entries, one list until the messages change.
  #entries: ChatEntry[] = NO_ENTRIES;
  #listed = false;
  #more = false;
  // Set from a resync, at which events were missed, until a page asked
  // after it has come as the chat anew: the newest message the chat held
  // when the first such resync was told, null for none, and the number of
  // fetches begun when the last was (`since`). What joined the list since
  // may stand apart from it, with messages between that the chat never
  // took, so a page is judged to reach what the chat held by this message,
  // and not by the newest it holds by then (`earlierUnder`). A page asked
  // before the resync says nothing of what was missed, and leaves the note.
  #missed: { newest: ChatMessage | null; since: number } | null = null;
  // The `rev` the stream told of a message whose text it did not bring,
  // where that is above the copy held, by message id, with the number of
  // fetches begun when it was told: such a copy is hera's no longer, and
  // stays under no page that does not bring the newer one (`earlierUnder`).
  // A note goes when the messages go, and with a page asked after it that
  // came as the chat anew.
  readonly #outdated = new Map<string, { rev: number; since: number }>();
  #draft = "";
  // The first read of the stored draft, which the chat's first load makes:
  // not begun, under way, or over. While it is under way no draft is written
  // (`keepDraft`), and `#draftOwed` notes that a write was asked for.
  #firstRead: "none" | "reading" | "over" = "none";
  #draftOwed = false;
  // The words that another window's telling of an Undo brought back to the
  // composer while the first read was under way (`undoneElsewhere`), in the
  // order they came: the stored draft that read ends on holds them at its
  // head too, where that window's flow wrote them, and they are joined once
  // (`endFirstRead`). Empty once the read is over.
  #toldWhileReading: string[] = [];
  // The texts that are John's to send again under the id they went under, by
  // that id, until hera's list shows the message: each came back to the
  // composer out of the outbox, or stayed with him after a send that may
  // have reached hera.
  readonly #kept = new Map<string, string>();
  // The ids among them of his own quick replies, which go again as they
  // would have at his tap (`#keepText`, `#idFor`; J253), each until its
  // pair is let go; and those of his replies that the outbox took, which
  // come back out of it after its 600 s (`#keep`; CC-236).
  readonly #keptAtOnce = new Set<string>();
  // John's messages that hera holds and its list does not show yet, by id, each in its hold's state.
  readonly #echoes = new Map<string, ChatMessage>();
  // When the hold of each message this model sent is due, by message id, in
  // milliseconds: until its Undo ran, hera's list shows the message sent on
  // or refused, or that time is over (`pendingHolds`).
  readonly #holds = new Map<string, number>();
  // The messages this model put into the outbox, by id, each with its text,
  // until hera's list shows the message or its text comes back under its id.
  // A chat that turns Positron takes them back into its composer.
  readonly #queued = new Map<string, string>();
  // Those of them that a reading of the flow's has shown in the outbox: one
  // that a later reading shows no longer, while it is still queued here, has
  // departed by another's doing (`outboxRead`).
  readonly #shownWaiting = new Set<string>();
  // The departed messages that wait for a page of hera's to say whether one
  // was sent, by id, each with the number of fetches begun when its
  // departure was read: only a page asked after that judges it.
  readonly #awaited = new Map<string, number>();
  // The ids of the pairs kept at a departure because the composer or the
  // stored draft held the words (`departed`), each until hera's list shows
  // its message: where it shows one as undone, the line that said `Not
  // sent` of its words goes (`relist`).
  readonly #keptAtDeparture = new Set<string>();
  // The ids of the undone messages whose words this composer has taken
  // already: with a pair that was let go since, hera listing the message as
  // undone, or from the window that undid it (`undoneElsewhere`). A telling
  // of such an Undo that comes after puts nothing back a second time. An
  // id hera has bound to an undone message goes under no later send, so
  // none ever leaves; ids alone, in memory.
  readonly #undoneTaken = new Set<string>();
  // How many fetches of the chat's messages were begun.
  #fetchesBegun = 0;
  // A message went since the composer last changed: the bottom offers Next.
  #justSent = false;
  // A message is on its way, to hera or into the outbox: another Send waits, so that one tap sends one message.
  #posting = false;
  // How many moves of the bottom the model made that nothing else of its
  // face need show: each send that was taken, by hera or by the outbox,
  // whatever stands there after it, and each text the model joined to one
  // the composer held, though the composer stands at its six rows.
  #ownMoves = 0;
  // Whether the move that the next setting of the view finds is his own: a send of his that was taken (`#left`), or a text of his that came back to his composer
  // (`#comesBack`, `#joined`).
  #hisMove = false;
  // What of the bottom's face only hera's word changes (`#herasFaceOf`), as the view last set had it; and whether that view was of a listed chat.
  #herasFace: string;
  #wasListed: boolean;
  // The clock of Send's own wait: the bottom's rule (still.ts), kept for
  // Send, and moved only when the model itself joins a text to one the
  // composer held (`joined`).
  readonly #sendStill: BottomStill;
  // The clock of Send's wait at a first drawing: the same rule, moved when
  // a screen's first drawing of the chat arms Send by text John did not
  // type in it (`armedUnread`). His own next key ends that wait, by a clock
  // made anew that nothing has moved (`typed`).
  #firstStill: BottomStill;
  // The clock of the first drawings themselves: moved as the model is made
  // and as each later screen takes it (`drawnAnew`), and by nothing else.
  // While it waits, a tap meant for the screen that stood there before may
  // still be on its way (`takeBack`).
  readonly #firstDrawn: BottomStill;
  // The confirmation hera asks for, and the message that waits for it under its id, with its tap.
  #prompt: ChatPrompt | null = null;
  #pending: Outgoing | null = null;
  // The line about the last send, the connection's, and the one that shows.
  #sendLine: string | null = null;
  #connectionLine: string | null = null;
  #line: string | null = null;
  // Whether the send's line is hera's refusal of a send for a chat that takes no text (TAKES_NO_TEXT): it gives way to the chat's own mark.
  #paneRefused = false;
  // The message the send's line says waits in the outbox, and whether the flow's reading of the outbox has shown it there.
  #queuedId: string | null = null;
  #queuedSeen = false;
  // Whether a Positron chat's text may be held: from a load made while the page may show it, until it is forgotten.
  #holdsText = false;
  // Moved on whenever what a read on its way would bring may no longer be kept.
  #epoch = 0;
  // The fetch on its way; whether another was asked for meanwhile; whether the last one failed, so that hera heard again runs it again.
  #fetching: Promise<void> | null = null;
  #fetchAgain = false;
  #fetchFailed = false;
  // Whether a page that is the chat anew is owed: one was asked for, and no
  // fetch begun since has brought its page. A page that comes while none is
  // owed was asked only to judge a departure, and joins the list (`landed`).
  #anewOwed = false;
  // What the stream brought of a personal chat while a fetch is on its way; null while none is.
  #meanwhile: Map<string, ChatMessage> | null = null;
  // The read of an older page on its way.
  #earlier: Promise<void> | null = null;
  // What of the bottom a move is judged by, as last set.
  #face: string;
  // The timer by which the view is set again once the wait has had its time.
  #settling: { id: unknown } | null = null;
  #closed = false;
  // What ends the model's watch of the bottom's clock, and its watch of the outbox's messages.
  readonly #unwatch: () => void;
  readonly #unwatchOutbox: () => void;
  // What ends the model's place as the chat's composer with the flow; null
  // while it has none: once it is closed, and for a Positron chat's model
  // while no screen draws it (`undrawn`).
  #leaveComposer: (() => void) | null = null;
  // Whether no screen draws the model, which whoever keeps it kept for its pending holds alone (`undrawn`), until a screen takes it again (`drawnAnew`).
  #undrawn = false;

  // A chat for `chat`, the item as its row or the session's read of it
  // whole gave it. From now until it is closed the model is the chat's
  // composer to the flow: every text of the chat that comes back is handed
  // to `takeBack`. A Positron chat's model is none while no screen draws it
  // (`undrawn`).
  constructor(chat: Item, deps: ChatDeps) {
    this.#chat = chat;
    this.#deps = deps;
    this.#heeded = deps.marksOf(chat.id);
    this.still = new BottomStill(deps.now);
    this.#sendStill = new BottomStill(deps.now);
    this.#firstStill = new BottomStill(deps.now);
    this.#firstDrawn = new BottomStill(deps.now);
    // The first drawing puts the bottom's controls where another screen's stood.
    this.#firstDrawn.moved();
    this.still.moved();
    const first = this.#drawn();
    this.#face = this.#faceOf(first);
    this.#herasFace = this.#herasFaceOf(first);
    this.#wasListed = first.listed;
    this.view = new Cell<ChatView>({ ...first, waits: this.still.waits(), sendWaits: this.#sendWaits() });
    this.#unwatch = this.still.watch(() => this.#set());
    this.#placeAsComposer();
    this.#unwatchOutbox = deps.flow.waitingMessages.subscribe(() => this.#outboxRead());
    this.#set();
  }

  // The chat as the model holds it now.
  get chat(): Item {
    return this.#chat;
  }

  // How many of John's messages this model sent are on their way or still in
  // their hold, as far as the model knows: from the tap that sends one until
  // its Undo ran, hera's list shows it sent on or refused, or its hold's
  // `due_at` has passed, as the page's clock reads hera's (`onDevice`). Whoever keeps the model keeps
  // it while this is above 0, so that an Undo still reaches its composer.
  get pendingHolds(): number {
    const now = this.#deps.now();
    let pending = this.#posting ? 1 : 0;
    for (const due of this.#holds.values()) if (due > now) pending += 1;
    return pending;
  }

  // Another screen draws this model's bottom from now on, where that
  // screen's controls stood a moment ago: the bottom moved, and its controls
  // that start a write wait their time from here, in that screen's first
  // drawing too. Whoever hands a kept model to a screen says so before it
  // does (the session's `openChat`); a new model's own first drawing is the
  // constructor's. A model that no screen drew (`undrawn`) is the chat's
  // composer to the flow again, and what the flow kept for the chat
  // meanwhile is the model's at the load its screen makes.
  //
  // A composer that holds text arms Send in that first drawing by words
  // John did not type in it: he typed them in an earlier drawing, or they
  // came back while no screen drew the model. Send waits its settle time
  // from here too (`armedUnread`).
  drawnAnew(): void {
    if (this.#closed) return;
    this.#undrawn = false;
    this.#placeAsComposer();
    this.#firstDrawn.moved();
    if (this.#draft !== "") this.#armedUnread();
    this.still.moved();
  }

  // The words of John's own quick replies, the strip over the composer that
  // his settings keep one list of for every chat, are another list: whoever
  // draws the strip says so, as the change reaches a chat that stands
  // (replies.ts, `watchOwnReplies`). The words changed where they stood, and
  // the bottom moved: its controls that start a write wait their time from
  // here, a reply of the new words among them.
  //
  // His editor stands in Settings, on another screen or in another tab: the
  // words changed here by no act of his on this screen, and the wait is the
  // longer one (still.ts).
  ownRepliesChanged(): void {
    if (this.#closed) return;
    this.still.moved(true);
  }

  // No screen draws the model from now on: whoever keeps it kept it for the
  // holds of the messages it sent alone (the session's `closeChat`), and
  // says so, as often as it likes, until a screen takes the model again
  // (`drawnAnew`). A personal chat's model stays the chat's composer, and
  // what comes back goes into it and so into the store of drafts. A
  // Positron chat's model is no composer meanwhile: its composer's text
  // goes when the model does, so what comes back for the chat, the words of
  // an undone message among them, is the flow's to keep, in memory, for the
  // composer the chat opens next (John's J47; `undone`).
  undrawn(): void {
    if (this.#closed) return;
    this.#undrawn = true;
    this.#placeAsComposer();
  }

  // Reading

  // Reads the chat as it stands. The chat is first the kind its newest
  // snapshot says. A personal chat's composer
  // takes the stored draft when it is empty, then the texts the flow kept
  // for it, each before what it holds, with `Not sent \u00B7 Send`; then
  // the messages are fetched. A Positron chat reads no store for its
  // composer, and takes the flow's texts, the chat itself and its messages
  // only while the page may show Positron text: while it may not, nothing is
  // taken and nothing is asked, and the chat keeps its withheld form until a
  // load once it may. Among the flow's texts are the words of a message
  // John undid once no screen drew the chat (J47), which the flow kept in
  // memory: they come back here as every text the flow kept does, once, and
  // none is there after a purge. An item that is no chat by its id asks
  // hera nothing: hera serves messages of `chat:` ids alone.
  //
  // The first load of a chat makes the first read of its stored draft, and
  // nothing the composer takes before that read has ended costs John the
  // draft: from before the load's first wait until then no draft is written,
  // only noted as owed, whatever fills the composer, a text handed back, an
  // Undo's text or his own first key (`endFirstRead`). A later load, as the
  // screen's when the page may show text again, holds no write back: the
  // stored draft goes into an empty composer alone.
  //
  // A load is a screen's first reading of the chat, or its reading again as
  // the page comes back to the front. Where it puts text into a composer
  // that was empty, the stored draft or a text the flow kept for the chat,
  // Send is armed by words John did not type in this drawing, and waits its
  // settle time from that moment (`armedUnread`), however long the read
  // took. A text the flow hands the composer as it takes its place, a
  // message that waited in the outbox for it, comes by `takeBack`, and arms
  // Send so within the settle time of the first drawing.
  //
  // A fetch hera refuses shows its `error.reason`; one that gets no answer
  // shows `Offline: opens when hera answers` while the chat is not listed,
  // and the connection's line once it is. Each store that cannot be read is
  // read as empty. After each wait the model looks again at what it is by
  // then, and a closed one goes no further.
  async load(): Promise<void> {
    if (this.#closed) return;
    this.#takeSnapshot();
    this.#set();
    const id = this.#chat.id;
    if (!isChatId(id)) return;
    // The first read begins before the load's first wait, and nothing between here and its end can throw: it always ends.
    const first = this.#firstRead === "none";
    if (first) this.#firstRead = "reading";
    // The load's first wait, which ends once the task that began the load has: the screen may close in that task, and
    // John's first key may come in it, and what is read next is decided by what the model is by then. Until J226 the
    // read of the seen mark was this wait; a model closed in that task still reads no store but for a write it owes.
    await Promise.resolve();
    if (first) {
      // A model closed meanwhile reads the store only for a write it owes, of what John typed in that moment.
      const reads = !this.#chat.positron && (!this.#closed || this.#draftOwed);
      this.#endFirstRead(reads ? await this.#deps.drafts.get(id).catch(() => null) : null);
    } else if (!this.#closed && !this.#chat.positron && this.#draft === "") {
      const kept = await this.#deps.drafts.get(id).catch(() => null);
      // What the store keeps is the composer's: nothing is written for it.
      if (kept !== null && !this.#closed && !this.#chat.positron && this.#draft === "") this.#fromStore(kept);
    }
    if (this.#closed) return;
    if (this.#chat.positron) {
      if (!this.#deps.mayShowPositronText()) {
        this.#set();
        return;
      }
      this.#holdsText = true;
    }
    // Each before what the composer holds, so the newest goes first and they read oldest first.
    const empty = this.#draft === "";
    for (const back of this.#deps.flow.takeTextsBack(id).reverse()) this.#putBack(back.text, L.notSentSend, back.id);
    if (empty && this.#draft !== "") this.#armedUnread();
    this.#set();
    await this.#fetch();
    if (this.#closed) return;
    this.#set();
  }

  // Reads the page of messages placed before the oldest the chat holds
  // (C3.2), while the chat is listed and hera holds more, one page at a
  // time: a call made while a page is on its way gives that same read. The
  // page's messages join the chat's; `more` is the page's, and false for a
  // page that brought no message the chat lacked, so that no page is asked
  // for again for ever. A page that did not come says why as a fetch does,
  // and leaves the chat as it was.
  loadEarlier(): Promise<void> {
    if (this.#earlier !== null) return this.#earlier;
    if (!this.#listed || !this.#more || !this.#mayFetch()) return Promise.resolve();
    const oldest = ordered([...this.#messages.values()])[0];
    if (oldest === undefined) return Promise.resolve();
    const reading = this.#readEarlier(oldest.seq).finally(() => {
      this.#earlier = null;
    });
    this.#earlier = reading;
    return reading;
  }

  // A change of the stream that names the chat, by a snapshot, by a message
  // or as one whose latest word could not be read (`unread`), and every
  // resync. hera was heard (`heardHera`); then the chat is the kind its
  // newest snapshot says, which is also where an unread word shows: the
  // session marked the chat's snapshot, and the model looks at its marks.
  //
  // Of the change's messages of this chat, a personal chat keeps each by its
  // id, the higher `rev` standing; one that is withheld is never kept, and
  // is a cause to fetch. A Positron chat's come withheld: one that shows
  // what the text in memory lacks, a message it does not hold that is newer
  // than the oldest it does, or a newer `rev` of one it holds, is a cause to
  // fetch, while the chat may hold its text. After a resync events were
  // missed, and the chat is fetched (the design, 7.3). A fetch that failed
  // runs again, as what it was asked for, where nothing else asks for one.
  //
  // Two things are noted for the page that then comes as the chat anew
  // (`earlierUnder`), each with the number of fetches begun, so that only a
  // page asked after it settles it. At a resync, before anything of the
  // change joins the list: the newest message the chat holds, up to which
  // its list is whole; an earlier resync's message stands while its note
  // does. And of each message the stream brings without its text under a
  // `rev` above the copy held, that `rev`: the copy is hera's no longer.
  changed(change: { messages: readonly ChatMessage[]; resynced: boolean }): void {
    if (this.#closed) return;
    const again = this.#heard();
    let fetch = this.#takeSnapshot();
    let joined = false;
    if (change.resynced && this.#listed) {
      const newest = this.#missed === null ? ordered([...this.#messages.values()]).at(-1) ?? null : this.#missed.newest;
      this.#missed = { newest, since: this.#fetchesBegun };
    }
    for (const message of change.messages) {
      if (message.chat_id !== this.#chat.id) continue;
      if (!this.#chat.positron && !message.withheld) {
        if (keepNewer(this.#messages, message)) {
          if (this.#meanwhile !== null) keepNewer(this.#meanwhile, message);
          joined = true;
        }
        continue;
      }
      if (!this.#chat.positron || this.#isNews(message)) fetch = true;
      const held = this.#messages.get(message.message_id);
      if (held !== undefined && message.rev > held.rev) {
        const rev = Math.max(message.rev, this.#outdated.get(message.message_id)?.rev ?? 0);
        this.#outdated.set(message.message_id, { rev, since: this.#fetchesBegun });
      }
    }
    if (joined) this.#relist();
    if (change.resynced) fetch = true;
    if (fetch) void this.#fetch();
    else if (again) void this.#fetch(false);
    this.#set();
  }

  // hera was heard: a change came from a sync or the stream, whether or not
  // it named this chat. The connection's line goes, and a fetch that failed
  // runs again, as what it was asked for.
  heardHera(): void {
    if (this.#closed) return;
    if (this.#heard()) void this.#fetch(false);
    this.#set();
  }

  // The composer

  // John's own edit of the composer, which its field writes through: the
  // draft becomes `text`, without any half of a surrogate pair that stands
  // by itself, and the edit is noted as an input of his. A write of the text
  // the composer holds changes nothing, and is no input: a field may write
  // back what the model put there. A personal chat's draft is kept in the
  // store as it changes, the empty text deleting it; for a Positron chat the
  // store is told so and keeps nothing (C1.6).
  //
  // His key ends Send's wait at a first drawing, where one runs: the words
  // in the composer are his in this drawing from here (`armedUnread`).
  // Send's wait after a join stands: it is of words that came back, and no
  // key of his makes those read.
  typed(text: string): void {
    if (this.#closed || !this.#setDraft(withoutLoneSurrogates(text))) return;
    if (this.#firstStill.waits()) this.#firstStill = new BottomStill(this.#deps.now);
    this.#deps.inputNoted?.();
    this.#set(true);
  }

  // Puts `text` back in the composer, before what it holds, on a line of its
  // own, and shows `line` as the line about the last send, null clearing it.
  // `id` is the message id the text waited in the outbox under, null for a
  // text that came back from a hold undone: the pair is kept until hera's
  // list shows a message of that id, and a text whose message the list shows
  // already is not put back, the composer and its line staying as they were.
  // The chat is first the kind its newest snapshot says, so that text that
  // comes back as the chat turns Positron, before the model was handed the
  // change, is not stored.
  //
  // A text the model keeps under that id already is not taken again: a chat
  // that turned Positron took its queued messages back itself, and what the
  // flow then hands it of them is the same words.
  //
  // The flow hands a composer what waited for it as the composer takes its
  // place, a message whose send was tried and that stayed in the outbox for
  // its chat: a moment after the chat's screen was first drawn. A text
  // handed into an empty composer within the settle time of a screen's
  // first drawing arms Send there by words John did not type in that
  // drawing, and Send waits for it (`armedUnread`). On a screen that has
  // stood its time such a text holds nothing of Send, which was disabled
  // until it came; and one that joins text the composer held holds Send as
  // every join does (`joined`).
  takeBack(text: string, line: string | null, id: string | null = null): void {
    if (this.#closed) return;
    const fetch = this.#takeSnapshot();
    const empty = this.#draft === "";
    this.#putBack(text, line, id);
    if (empty && this.#draft !== "" && this.#firstDrawn.waits()) this.#armedUnread();
    if (fetch) void this.#fetch();
    this.#set();
  }

  // Another window of the browser says that John undid there the message
  // `id` of this chat, which the flow hands to the chat's composer; `text`
  // is its words where that window's flow wrote them to the chat's stored
  // draft, and null where the telling is the two ids alone (the flow's
  // `putTextBack`). hera has bound the id either way. The chat is first the
  // kind its newest snapshot says, as for any text that comes back.
  //
  // - A pair this composer keeps under the id is let go
  //   (`letGoOfUndone`): its words came back here already, from the stored
  //   draft at their departure, and stay, their Send a new message.
  // - Else the words, where they are given, come back before what the
  //   composer holds, on a line of its own, with no id, as an Undo's do;
  //   and the composer's own write makes the joined text the stored draft,
  //   whatever a key of John's had written there since the other window's
  //   write. They are not put back where the composer holds them at its
  //   head already, as after a load that read the stored draft, nor where
  //   it took this message's words before (`#undoneTaken`). Words that come
  //   back while the first read of the stored draft is under way are noted
  //   (`#toldWhileReading`): that read ends on a stored draft which holds
  //   them too, and joins them no second time (`endFirstRead`).
  // - A message told with its words is this model's to follow no longer:
  //   it is neither queued nor awaited from here, so no reading of the
  //   outbox judges its departure and puts the words back again, and the
  //   line that says it waits goes. One told by its ids alone is left to
  //   the readings: its words, if a stored draft has them, are theirs to
  //   find.
  undoneElsewhere(id: string, text: string | null): void {
    if (this.#closed) return;
    const fetch = this.#takeSnapshot();
    if (this.#kept.has(id)) {
      this.#letGoOfUndone(id);
    } else if (text !== null && !this.#undoneTaken.has(id)) {
      this.#undoneTaken.add(id);
      if (!standsAtHead(text, this.#draft)) {
        this.#comesBack(text);
        if (this.#firstRead === "reading") this.#toldWhileReading.push(text);
      }
    }
    if (text !== null) {
      this.#queued.delete(id);
      this.#shownWaiting.delete(id);
      this.#awaited.delete(id);
      if (this.#queuedId === id) this.#setSendLine(null);
    }
    if (fetch) void this.#fetch();
    this.#set();
  }

  // The purge of Positron text (C1.6), for a Positron chat alone: what
  // hera served of it goes, its messages, John's own among them, and the
  // chat's text set, the live line and the chips included; the chat is not
  // listed until a load once the page may show its text again; and a read
  // on its way is dropped when it comes back. John's own words stay, in
  // memory, as no store keeps them: the composer's text, every text kept
  // under a message id, and the line about the last send. Any other chat is
  // left as it is.
  //
  // The chat is first the kind its newest snapshot says, so that a model
  // that has not been handed its chat's turn is purged as the Positron chat
  // it is; a purge asks hera nothing for it. One that is a personal chat by
  // that snapshot is left as a change would leave it.
  forgetPositronText(): void {
    if (this.#closed) return;
    const fetch = this.#takeSnapshot();
    if (this.#chat.positron) {
      this.#holdsText = false;
      this.#fetchAgain = false;
      this.#fetchFailed = false;
      this.#dropMessages();
      if (!this.#chat.withheld) this.#chat = withheldForm(this.#chat);
    } else if (fetch) {
      void this.#fetch();
    }
    this.#set();
  }

  // Sending (S7.4; C3.4)

  // Sends the composer's text as John's message, naming what `tap` took of
  // the list as drawn. In this order:
  //
  // 1. While a message is on its way, nothing: one tap sends one message.
  // 2. A tap of another chat, by the chat its record names (drawn.ts):
  //    nothing at all. It is no press on this chat: nothing is sent or
  //    kept, no line is said, and a confirmation that is open stays open.
  // 3. A confirmation still open is closed, and its message dropped.
  // 4. A chat that takes no text: `Answer in the pane.` And one against
  //    which a switch of hera's stands (`standing`): nothing, since the
  //    composer says the reason already.
  // 5. No tap, the chat not listed: `Offline: opens when hera answers`, as
  //    the connection's line. Nothing is sent and nothing is kept, whatever
  //    the connection (the design, 7.7 point 6).
  // 6. Nothing but white space: `Nothing to send.` More than LONGEST_TEXT
  //    code points of the text as it stands, never fewer than hera counts
  //    once it has sanitized it: `Too long: at most 4000 characters.`
  // 7. The message goes under the id kept with exactly this text, where one
  //    is (`kept`), which is then kept no longer, else under a new one; with
  //    this tap's value either way, since a text sent again from the
  //    composer is a new tap (CC-74).
  //
  // The device's refusals send nothing, and the composer keeps its text.
  // What became of a message that went is `submit`'s to say.
  //
  // Send is John's own text's, and no move of the bottom holds it. But for
  // a settle time after the model itself joined a text to one the composer
  // held (`joined`), nothing is sent at all: a press, or a chord, that was
  // on its way when the text came back would send words he has not seen
  // there, joined to his own, as one message under a new id. And so for a
  // settle time after a screen's first drawing of the chat armed Send by
  // text he did not type in it (`armedUnread`), until his own next key.
  async send(tap: ShownAtTap | null): Promise<void> {
    if (this.#sendWaits()) return;
    await this.#post(this.#draft, true, tap, false);
  }

  // Send and next (section 8's Chat row): sends the composer's text as
  // `send` does, naming what `tap` took, and says whether the screen is to
  // go on from the chat: only where that very send was taken, by hera's 202
  // or by the outbox, and the bottom then offers Next. A send that went
  // nowhere, one hera asks about or refuses, one hera took by a 2xx the
  // device could not read, a composer that holds text typed meanwhile, and
  // a model whose screen has gone all leave John in the chat, and so does
  // a press inside Send's own wait, which sends nothing.
  //
  // With `park` the message parks its chat as hera takes it (C3.4, CC-180):
  // John's choice of 2026-12-09 (J210), "Everything moves on, Send too", for
  // a chat that stands in the pass. "I never want to be held waiting while
  // transmission is going on, especially when that transmission work almost
  // always succeeds. If it doesn't succeed, then it can return back to the
  // inbox as something I need to review" (J206): hera puts the chat down in
  // the accepting transaction, and brings it back as a row at the session's
  // reply, or where the message did not reach its session.
  async sendThenNext(tap: ShownAtTap | null, park: boolean = false): Promise<boolean> {
    if (this.#sendWaits()) return false;
    return this.#goesOn(await this.#post(this.#draft, true, tap, park));
  }

  // Whether the screen is to go on from the chat after a send that was
  // `taken`, by hera's 202 or by the outbox: while the model's screen
  // stands and the bottom offers Next, which it does not over a composer
  // that holds text.
  #goesOn(taken: boolean): boolean {
    return taken && !this.#closed && this.#drawn().bottom.type === "next";
  }

  // Sends `text`, a chip's word, as John's own message, by `send`'s rules,
  // unless the bottom's controls wait (still.ts), the chat's list shows a
  // message of John's in its hold, or a message of his to this chat waits
  // in the outbox, this model's or any other's (`queuedStill`): from a tap
  // until that send's outcome is known, its hold included, a chip sends
  // nothing more, hera's as his own (the look, 4.2 read as its section 8),
  // and none sends a second word behind one that a model now gone, or
  // another window, left to wait. A word kept as `Not sent
  // \u00B7 Send`, and one whose hold John undoes, goes before what the
  // composer holds.
  //
  // With `park` the word parks its chat, as a typed message does
  // (`sendThenNext`), and it says whether the screen is to go on from the
  // chat, by that send's own rule; without it, never.
  async sendQuickReply(text: string, tap: ShownAtTap | null, park: boolean = false): Promise<boolean> {
    return this.#sendWord(text, tap, park, false);
  }

  // One of John's own quick replies (the look's section 8; C11.12's `Quick
  // replies`), sent as a chip's word is, by `sendQuickReply`'s rules and
  // waits, and at once (J253; John, 2026-12-21: "I want pressing the button
  // to immediately send that text"): his press is his confirmation that it
  // goes as a command where it reads as one. The text goes as written,
  // `as_command` where it reads as a command by hera's own rule
  // (`looksLikeCommand`: its first character that is no white space is `!`
  // or `/`), and where her rule reads a command that the page's does not,
  // her question is answered at once, as the confirmation's Send would
  // answer it (`confirmPrompt`), and is never drawn (`confirmedCommand`),
  // whether or not its screen still stands. A steward's control's
  // confirmation is asked of him as before (the coordinator's ruling on the
  // review of CC-227; the design's SEC-1): his list serves every chat, and
  // `Close it out` in a steward's chat is her control `close`, whose effect
  // his press never saw. The hold and its Undo stay, being no question. One
  // that goes as a command, given while hera cannot be reached or with no
  // answer, waits in the outbox marked so, and goes by itself as one
  // (CC-236), as a reply that is no command does. A reply that comes back to
  // the composer, a Positron chat's or one the outbox does not take, is
  // kept with its id as his own (`#keepText`), and goes as it would have at
  // his tap when Send sends exactly that text again under that id. A text
  // typed in the composer keeps its confirmation (`send`).
  async sendOwnReply(text: string, tap: ShownAtTap | null, park: boolean = false): Promise<boolean> {
    return this.#sendWord(text, tap, park, true);
  }

  // A chip's word, or with `atOnce` one of his own quick replies: `sendQuickReply` says when it goes, and `sendOwnReply` what `atOnce` changes.
  async #sendWord(text: string, tap: ShownAtTap | null, park: boolean, atOnce: boolean): Promise<boolean> {
    if (this.still.waits() || showsAHold(this.#listed ? this.#entries : NO_ENTRIES) || this.#queuedStill()) return false;
    const taken = await this.#post(text, false, tap, park, atOnce);
    return park && this.#goesOn(taken);
  }

  // John confirmed what `view.prompt` asks: the message it asks about goes
  // again, under its id, with `as_command` true or `confirm` the control's
  // name, beside whatever he confirmed for it before, and with the tap it
  // was first sent with, whatever the list has drawn since (the design, 7.7
  // point 4). Nothing while no confirmation is open, while a message is on
  // its way, and while the bottom's controls wait (still.ts): the question
  // came by hera's answer, a moment after John's tap on Send or on a chip,
  // and a tap that was already on its way confirms nothing he has not read.
  // The message parks its chat where its first send said so (J210), and it
  // then says whether the screen is to go on, as that send would have.
  async confirmPrompt(): Promise<boolean> {
    const asked = this.#prompt, pending = this.#pending;
    if (this.#closed || asked === null || pending === null || this.#posting || this.still.waits()) return false;
    this.#prompt = null;
    this.#pending = null;
    const taken = await this.#submit(asked.type === "command" ? { ...pending, asCommand: true } : { ...pending, confirm: asked.name });
    return pending.park && this.#goesOn(taken);
  }

  // Sends nothing: the confirmation is closed, and the text stays in the composer.
  cancelPrompt(): void {
    if (this.#closed) return;
    this.#prompt = null;
    this.#pending = null;
    this.#set();
  }

  // Send again, under John's held message `messageId` (S7.7; C3.4, CC-20):
  // asks hera to send it again, under a new id, with the flow's hold and
  // with what `tap` took of the list at this tap, never what the message was
  // written under. hera decides whether it may go.
  //
  // A tap of another chat, by the chat its record names: nothing at all,
  // as for a send. No tap, the chat not listed: `Offline: opens when hera
  // answers`, and nothing is asked. A closed flow: `This device was
  // revoked.` While hera cannot be reached, the connection's line, and
  // nothing is asked. hera's 202 is a hold the flow tracks as a message's,
  // whose Undo puts nothing in the composer: the text never left the chat.
  // A refusal shows its `error.reason`, as the send's line; a call that got
  // no answer shows the connection's line, and nothing is sent again by
  // itself. One whose new id the journal could not keep was never signed:
  // `Store could not be read.`, as the send's line, and the message stands
  // in the list as it did.
  async resend(messageId: string, tap: ShownAtTap | null): Promise<void> {
    if (this.#closed || this.#ofAnotherChat(tap)) return;
    const flow = this.#deps.flow;
    if (tap === null) {
      this.#setConnectionLine(L.offlineOpens);
    } else if (flow.closed) {
      this.#clearLines();
      this.#setSendLine(L.deviceRevoked);
    } else if (this.#deps.offline()) {
      this.#clearLines();
      this.#setConnectionLine(this.#deps.offlineLine());
    } else {
      this.#clearLines();
      this.#set();
      const chatId = this.#chat.id, resendId = this.#newId(), holdMs = flow.holdMs();
      const body = { resend_id: resendId, hold_ms: holdMs, shown_message_id: tap.shown_message_id };
      const reply = await flow.call(() => resendMessage(chatId, messageId, body, resendId));
      // The hold is hera's whether or not the screen is still there: its Undo is the flow's.
      if (reply.type === "accepted") flow.track(reply.value, this.#chat, () => undefined);
      if (this.#closed) return;
      if (reply.type === "refused") {
        this.#deps.standing?.note(reply.refusal, reply.status, this.#chat.chat?.route ?? null);
        this.#setSendLine(reply.refusal.error.reason);
        // A Send again that hera refuses for a chat that takes no text now, as a message is refused for it (`#refused`).
        this.#paneRefused = isHerasOwn(reply.refusal) && TAKES_NO_TEXT.has(reply.refusal.error.code);
      } else if (reply.type !== "accepted") {
        this.#noAnswer(reply);
      }
    }
    this.#set();
  }

  // Leaves the chat through the flow's held write: Done for now for a chat,
  // and Mark read for an item that is no chat by its id, on a version made
  // at this tap. A chat out of the stream is left with no write at all: it
  // waits on nothing, and hera would refuse its Done for now (C3.4). Nothing
  // while the bottom's controls wait.
  async leave(): Promise<void> {
    if (this.#closed || this.still.waits()) return;
    const chat = this.#chat;
    if (chat.stream === null) return;
    if (isChatId(chat.id)) await this.#deps.flow.write({ type: "done", chat }, null);
    else await this.#deps.flow.write({ type: "read" }, rowVersion(chat));
  }

  // Marks an item that is no chat by its id as no question, through the
  // flow's held write, on a version made at this tap. Nothing for a chat,
  // which hera takes no such mark for (C3.3), and while the bottom's
  // controls wait.
  async notAQuestion(): Promise<void> {
    if (this.#closed || this.still.waits() || isChatId(this.#chat.id)) return;
    await this.#deps.flow.write({ type: "noise" }, rowVersion(this.#chat));
  }

  // `text` as a new message, unless the device refuses it first: `send`
  // says in which order. It says whether the message was taken, by hera's
  // 202 or by the outbox (`submit`). With `atOnce`, one of his own quick
  // replies, it goes as `sendOwnReply` says; and so does exactly the text of
  // one that was kept with its id, going again under that id (`#idFor`).
  async #post(text: string, fromComposer: boolean, tap: ShownAtTap | null, park: boolean, atOnce: boolean = false): Promise<boolean> {
    if (this.#closed || this.#posting || this.#ofAnotherChat(tap)) return false;
    this.#prompt = null;
    this.#pending = null;
    const marked = paneLine(this.#chat);
    if (marked !== null) {
      // The line is the chat's own for why it takes no text: its mark's, where hera marks it, as for a Send that raced a chat just marked (CC-170).
      this.#setSendLine(marked);
    } else if (this.#standing() !== null) {
      // A switch of hera's stands against the send, and the composer says so already: nothing goes.
    } else if (tap === null) {
      this.#setConnectionLine(L.offlineOpens);
    } else if (!NOT_WHITE_SPACE.test(text)) {
      this.#setSendLine(L.nothingToSend);
    } else if (longerThan(text, LONGEST_TEXT)) {
      this.#setSendLine(L.textTooLong);
    } else {
      const { id, again, pressed } = this.#idFor(text), own = atOnce || pressed;
      return this.#submit({ id, again, text, tap, atMs: this.#deps.now(), fromComposer, asCommand: own && looksLikeCommand(text), confirm: null, park, atOnce: own });
    }
    this.#set();
    return false;
  }

  // Whether `tap` was taken of another chat's record than this chat's: the
  // record names its chat (drawn.ts), and a tap of another's is no press on
  // this chat. No tap is none of another's: a chat that is not listed gives
  // it, and says so.
  #ofAnotherChat(tap: ShownAtTap | null): boolean {
    return tap !== null && tap.chat !== this.#chat.id;
  }

  // Whether a message of John's to this chat waits in the outbox still, as
  // far as the model knows. The list shows nothing of such a message, so
  // the view says it (`queued`).
  //
  // - One this model put there: from the outbox's keeping of it until
  //   hera's list shows the message or its words are back in the composer.
  //   One that left the outbox unseen is among them until hera's page has
  //   said what became of it (`judgeAwaited`).
  // - One anyone put there, by the flow's last reading of the outbox
  //   (`messageWaitsFor`): the model an earlier screen of the chat had,
  //   which whoever kept it let go once its screen closed, a queued word
  //   having no hold; an earlier load of the page; or another window of the
  //   browser, whose word this window's flow reads at its next tick. The
  //   model sets its view again at each such reading that changed
  //   (`outboxRead`). Never of a Positron chat, whose messages wait in no
  //   outbox (C1.6, C3.4): what a reading older than the chat's turn still
  //   shows is the composer's again by that turn.
  #queuedStill(): boolean {
    return this.#queued.size > 0 || (!this.#chat.positron && this.#deps.flow.messageWaitsFor(this.#chat.id));
  }

  // The id `text` goes under: the one kept with exactly this text, which is
  // kept no longer, else a new one; `again`, whether it was a kept one,
  // under which an earlier send may have reached hera; and `pressed`,
  // whether the kept one was one of his own quick replies (`#keepText`),
  // which goes again as it would have at his tap (J253).
  #idFor(text: string): { id: string; again: boolean; pressed: boolean } {
    for (const [id, kept] of this.#kept) {
      if (kept !== text) continue;
      this.#kept.delete(id);
      return { id, again: true, pressed: this.#keptAtOnce.delete(id) };
    }
    return { id: this.#newId(), again: false, pressed: false };
  }

  // Keeps the text of `message` under its id, to go again under it
  // (`#idFor`), and with it, for one of his own quick replies, that his
  // press confirmed it (`atOnce`; J253): a reply that comes back to the
  // composer goes as it would have at his tap when Send sends exactly its
  // text again, with no question of a command.
  #keepText(message: Outgoing): void {
    this.#kept.set(message.id, message.text);
    if (message.atOnce) this.#keptAtOnce.add(message.id);
  }

  // A new id of the device's own, for a message or a Send again.
  #newId(): string {
    return (this.#deps.newId ?? newUuid)();
  }

  // Sends `message`, or keeps it while hera cannot be reached, and settles
  // what came of it. A send starts afresh: neither the last send's line nor
  // the connection's stands. A closed flow refuses with `This device was
  // revoked.`, and nothing of the message is kept.
  //
  // What the call came to, as the flow read it:
  // - hera's 202: the message is in its hold (`accepted`).
  // - hera's own refusal of the message itself, a status of the flow's
  //   ITEM_REFUSALS, under which hera holds no message. Since W7's Task 50
  //   the refusal's record binds the id to what was refused (C3.1, "The
  //   first record binds"): the same text goes again under the id, and
  //   another under it is `idempotency_mismatch`. `confirm_command` asks
  //   whether the text goes as a command, and `confirm_control` that names
  //   its control and its effect asks for that control, the message waiting
  //   for the answer under its id, with its tap; any other shows its
  //   `error.reason`. The composer keeps its text. One of his own quick
  //   replies is asked nothing of a command (J253): his press confirmed
  //   that, and it goes again at once under its id, as a command, as the
  //   confirmation's Send would send it (`confirmedCommand`). A steward's
  //   control's confirmation is asked of it as of any message (SEC-1).
  // - hera's own refusal raised before it looks the id up, its switches'
  //   503, the signature's 401 and the rate's 429: its line shows, and it
  //   is no word on the message itself, under whose id an earlier send may
  //   be bound: the text is kept with its id, so that the same text goes
  //   again under it, as a replay where hera holds the earlier send. One
  //   of these that hera records, a switch's 503 among them, binds the id
  //   to what was refused, as the bullet above says.
  // - A refusal that is not hera's own, a proxy's that did not pass the
  //   request on: its line shows, nothing is asked and nothing queued, and
  //   nothing is concluded: the text is kept with its id.
  // - No answer: hera may hold it, so it is kept (`keep`).
  // - A 2xx that could not be read: hera took it, under a hold the device
  //   does not know. The text leaves the composer, as on a 202, and the line
  //   reads `Uncertain: check the session`; hera's list will show it.
  // - Never sent: `Answer in the pane.`, the text kept with its id.
  // - Never signed, the journal not having kept its id (the design, 5.5):
  //   `Store could not be read.`, the text in the composer, kept with its
  //   id, a chip's word too (`stays`).
  // - The pairing ended meanwhile: `This device was revoked.`, nothing kept.
  //
  // A model closed while the call was out shows nothing more; a hold hera
  // placed is handed to the flow all the same, so that its Undo is offered;
  // and his own quick reply that hera asks to send as a command goes again
  // at once, as it would have on the screen (`confirmedCommand`). A model
  // that he left with the call out is not closed: the session keeps it for
  // that call (`pendingHolds`), and no screen draws it (`undrawn`).
  //
  // It says whether the message was taken on this model's screen: hera's
  // 202, or the outbox's keeping of it.
  async #submit(message: Outgoing): Promise<boolean> {
    this.#clearLines();
    const flow = this.#deps.flow;
    if (flow.closed) {
      this.#setSendLine(L.deviceRevoked);
      if (!this.#closed) this.#set();
      return false;
    }
    this.#posting = true;
    try {
      const chatId = this.#chat.id, holdMs = flow.holdMs();
      // Nothing is sent: only an id that went out before may be with hera.
      if (this.#deps.offline()) return await this.#keep(message, holdMs, message.again);
      if (!this.#closed) this.#set();
      const body = { message_id: message.id, text: message.text, as_command: message.asCommand, confirm: message.confirm, hold_ms: holdMs,
        shown_message_id: message.tap.shown_message_id, park: message.park };
      const reply = await flow.call(() => postMessage(chatId, body, message.id));
      if (this.#closed) {
        if (reply.type === "accepted") flow.track(reply.value, this.#chat, () => this.#undone(message));
        // His own quick reply that hera asks to send as a command goes again at once though its screen has gone (J253), as it
        // would have on the screen: else it would be lost. A hold hera places is the flow's, as above.
        const again = reply.type === "refused" ? confirmedCommand(message, reply.refusal) : null;
        return again !== null && (await this.#submit(again));
      }
      switch (reply.type) {
        case "accepted":
          this.#accepted(message, reply.value);
          return true;
        case "refused": {
          const again = this.#refused(message, reply.refusal, reply.status);
          if (again !== null) return await this.#submit(again);
          break;
        }
        case "lost":
          // The POST was made, and hera may hold the message.
          return await this.#keep(message, holdMs, true);
        case "unreadable":
          this.#left(message);
          this.#setSendLine(L.uncertain);
          break;
        case "unsent":
          if (reply.cause === "journal") {
            this.#stays(message, L.storeCouldNotBeRead);
          } else {
            this.#keepText(message);
            this.#noAnswer(reply);
          }
          break;
        case "dropped":
          this.#noAnswer(reply);
          break;
      }
      return false;
    } finally {
      this.#posting = false;
      if (!this.#closed) this.#set();
    }
  }

  // The line of a call that brought neither hera's 202 nor a refusal: of
  // one that was never sent, `Answer in the pane.`, or `Store could not be
  // read.` where the journal could not keep its id (`unsentLine`); once the
  // pairing has ended, `This device was revoked.`; of a Send again hera took
  // by a 2xx that could not be read, `Uncertain: check the session`; and of
  // one that got no answer, the connection's line.
  #noAnswer(reply: Exclude<CallResult<unknown>, { type: "accepted" | "refused" }>): void {
    if (reply.type === "unsent") this.#setSendLine(unsentLine(reply, L.answerInThePane));
    else if (reply.type === "dropped") this.#setSendLine(L.deviceRevoked);
    else if (reply.type === "unreadable") this.#setSendLine(L.uncertain);
    else this.#setConnectionLine(this.#deps.offlineLine());
  }

  // hera holds `message` (C3.1): it joins the list in its hold, until
  // hera's list shows a message of its id, which may be so already
  // (`relist`); the composer loses it, and the bottom offers Next; and the
  // flow tracks its hold, with `Message to {title} \u00B7 Undo` on the
  // strip, whose Undo puts the text back (`undone`). A replay whose hold
  // hera keeps no longer is not pending.
  #accepted(message: Outgoing, hold: HoldAccepted): void {
    this.#echoes.set(message.id, this.#echoOf(message, hold));
    // The hold's end by the device's clock, with which `pendingHolds` compares it.
    const due = hold.due_at === null ? null : parseWireTime(hold.due_at), onDevice = this.#deps.onDevice;
    if (due !== null) this.#holds.set(message.id, onDevice === undefined ? due : onDevice(due));
    this.#left(message);
    this.#relist();
    this.#deps.flow.track(hold, this.#chat, () => this.#undone(message));
  }

  // John's message as the list shows it while hera holds it and has not
  // listed it: his, from the app, at the tap's time, in its hold, a whole
  // message as hera will list it. Its `seq` is one above the highest the
  // chat lists and its `rev` 0, so that it comes after every message of its
  // moment and any copy of hera's replaces it.
  #echoOf(message: Outgoing, hold: HoldAccepted): ChatMessage {
    let highest = 0;
    for (const one of this.#messages.values()) highest = Math.max(highest, one.seq);
    for (const one of this.#echoes.values()) highest = Math.max(highest, one.seq);
    return {
      chat_id: this.#chat.id, message_id: message.id, seq: highest + 1, rev: 0, from: "john", via: "app", device_id: null,
      at: formatWireTime(message.atMs), text: message.text, format: "plain", ask: null, binding: this.#chat.chat?.binding ?? null, divider: null,
      after_other_input: false, delivery: { state: "in_hold", wait: null, line: null, hold_id: hold.hold_id, due_at: hold.due_at, saved_at: null,
        sent_at: null, replied_at: null, resend: false }, withheld: false,
    };
  }

  // `message` left the composer, for hera or for the outbox: the composer
  // loses the sent text, keeping what was typed meanwhile, and the bottom
  // offers Next until the composer changes. A send that was taken is a move
  // of the bottom (`faceOf`), though it already offered Next and nothing of
  // it changes: the next setting of the view begins the wait, once, with
  // the view whole.
  //
  // That move is his own: his send made it, and what it guards is the second
  // tap of his own double tap. The next setting of the view is told so
  // (`#hisMove`), and begins the shorter wait.
  #left(message: Outgoing): void {
    if (message.fromComposer) this.#setDraft(afterSending(message.text, this.#draft));
    this.#justSent = true;
    this.#ownMoves += 1;
    this.#hisMove = true;
  }

  // hera dropped the hold of `message` on John's Undo: it leaves the list,
  // and its text goes back into the composer, before what was typed since,
  // the chat being first the kind its newest snapshot says, as for any text
  // that comes back. Once the model is closed the flow puts the text back:
  // into the chat's open composer, else a personal chat's stored draft, else,
  // a Positron chat's, into its own memory, for the composer the chat opens
  // next (J47). So it does for a Positron chat's model that no screen draws
  // (`undrawn`), which is no composer: the message leaves its list, and the
  // words are the flow's to keep, since this model's composer goes with it
  // when its last hold has settled. Where the flow puts the text back it is
  // given the message's id, by which it tells the browser's other windows
  // of the Undo.
  //
  // A personal chat's model that no screen draws is the chat's composer
  // still, and takes the words itself, into the stored draft: John left the
  // chat inside the hold and pressed Undo on the stream's strip. Another
  // window that has the chat open would write that draft over at its next
  // key, so this Undo is told to the other windows too, as the flow tells
  // the ones it puts back (the flow's `tellUndone`; W7's decision 9): by the
  // two ids, and by the words, which a personal chat's alone are told by.
  // So the model's place as the composer is asked anew first, with the
  // chat's newest snapshot in hand: a chat that turned Positron since the
  // model was last told that no screen draws it is no composer here, its
  // words are the flow's to keep, and no word of it is told. An Undo into
  // the composer of a model that a screen draws tells nothing: the words
  // are in the composer John looks at.
  #undone(message: Outgoing): void {
    this.#holds.delete(message.id);
    if (this.#closed) {
      void this.#deps.flow.putTextBack(message.text, this.#chat.id, null, !this.#chat.positron, message.id).catch(() => undefined);
      return;
    }
    this.#echoes.delete(message.id);
    const fetch = this.#takeSnapshot();
    this.#placeAsComposer();
    if (this.#leaveComposer === null) {
      void this.#deps.flow.putTextBack(message.text, this.#chat.id, null, false, message.id).catch(() => undefined);
    } else {
      this.#comesBack(message.text);
      if (this.#undrawn) this.#deps.flow.tellUndone(this.#chat.id, message.id, message.text);
    }
    this.#relist();
    if (fetch) void this.#fetch();
    this.#set();
  }

  // `message` was refused with `status`: `submit` says what each refusal
  // comes to. The text stays kept with its id through every refusal that is
  // not hera's word on the message itself (`bindsNothing`), a fresh id's
  // too: an id hera has not bound, sent again with the same text, is a new
  // message to it.
  //
  // It gives back the message to send again at once, else null: one of his
  // own quick replies (`atOnce`) that hera asks to send as a command, his
  // press being that confirmation (J253; `confirmedCommand`). Nothing is
  // asked or drawn for it, and no line stands meanwhile; a command's
  // question of one that went as a command is her line, and is asked of no
  // one. A steward's control's confirmation is asked of his own reply as of
  // any message (the design's SEC-1; the coordinator's ruling on the review
  // of CC-227): it names an effect that his press never saw.
  //
  // Where he has left the chat meanwhile and the words would be lost with the
  // model (`goesUnseen`), nothing is asked, and no line set, that he would
  // never see: they stay with him as `stays` says. A text of a personal
  // chat's composer is taken as ever: it stands in the stored draft still.
  #refused(message: Outgoing, refusal: Refusal, status: number): Outgoing | null {
    this.#deps.standing?.note(refusal, status, this.#chat.chat?.route ?? null);
    if (!bindsNothing(refusal, status)) this.#keepText(message);
    const error = refusal.error;
    const again = confirmedCommand(message, refusal);
    if (again !== null) return again;
    if (this.#goesUnseen(message)) {
      this.#stays(message, L.notSentSend, error.reason);
      return null;
    }
    if (!isHerasOwn(refusal)) {
      this.#setSendLine(error.reason);
      return null;
    }
    const control = error.code === "confirm_control" ? controlOf(error.args) : null;
    if (error.code === "confirm_command" && !message.atOnce) this.#ask({ type: "command" }, message);
    else if (control !== null) this.#ask({ type: "control", name: control.name, effect: control.effect }, message);
    else this.#setSendLine(error.reason);
    // hera refused the send because the chat takes no text now, which the page had not heard: her line stands until
    // the chat's own mark comes, and gives way to it then (`#drawn`).
    this.#paneRefused = TAKES_NO_TEXT.has(error.code);
    return null;
  }

  // Asks `question` about `message`, which waits for the answer. The
  // question comes over the bottom's controls, with a Send of its own where
  // theirs stood: that is a move of the bottom, from which everything that
  // starts a write there waits its time, the question's own Send first
  // (`confirmPrompt`). The clock's watchers are told, the model among them,
  // which sets the view with the question and its wait at once.
  //
  // It is hera's answer to his own Send, a round trip after his press, as a
  // list that his press opens is his: the wait is the settle time (still.ts).
  #ask(question: ChatPrompt, message: Outgoing): void {
    this.#pending = message;
    this.#prompt = question;
    this.still.moved();
  }

  // Keeps a message hera did not take. A personal chat's waits in the
  // outbox under its id, with its tap's value and the hold its send read,
  // given at its tap, and goes by itself once hera answers (the design,
  // 7.5): `Queued: sends when hera answers` shows until hera's list shows
  // the message or the outbox no longer holds it. A Positron chat's (C1.6),
  // one John confirmed something for, since the outbox keeps no
  // confirmation but his own quick reply's as a command (`as_command`; his
  // press is that confirmation: J253, CC-236), and one the outbox does not
  // take stay in the composer with `Not sent \u00B7 Send`, kept with their
  // id, so that the same text goes again under it: a chip's word, which the
  // composer never held, is put before what the composer holds, on a line of
  // its own, so that the line speaks of words John sees.
  //
  // `tried` says whether a send of the message may have reached hera: its
  // POST was made and got no answer, or it goes under an id kept from an
  // earlier send. The outbox enters such a message with its mark, in the
  // one write, so that it never moves to a stored draft, which keeps no id
  // (the pre-flight's D3 (3)): it waits there for its chat's composer. Only
  // a new id that was refused at the tap for being offline is entered
  // without the mark. A kept id is marked whether or not its earlier send
  // was made: the model cannot tell, and the mark only makes it wait.
  //
  // The chat is first the kind its newest snapshot says; and a chat the
  // session holds as Positron queues nothing, whatever copy the model
  // holds: that closes the race of a model that has not been handed the
  // chat's turn. The outbox refuses such a chat by the cache's record too,
  // inside its own transaction, which orders it against the sweep.
  //
  // It says whether the outbox took the message while this model's screen
  // still stood.
  async #keep(message: Outgoing, holdMs: number, tried: boolean): Promise<boolean> {
    if (this.#takeSnapshot()) void this.#fetch();
    const chat = this.#chat;
    const personal = !this.#isPositrons();
    // A confirmation of his waits in no outbox, but for his own quick reply's as a command, his press being it (J253; CC-236).
    const confirmed = (message.asCommand && !message.atOnce) || message.confirm !== null;
    if (personal && !confirmed && (await this.#enqueue(chat, message, holdMs, tried))) {
      if (this.#closed) return false;
      this.#left(message);
      this.#queued.set(message.id, message.text);
      // One that comes back out of the outbox is his own reply still, and goes as it would have at his tap (`#idFor`).
      if (message.atOnce) this.#keptAtOnce.add(message.id);
      // It waits anew, and is awaited no longer, whatever was noted of an earlier departure under its id. Where the
      // flow's newest reading shows the id in the outbox, an older reading that still tells of its earlier wait, the
      // message is followed from here: the next reading may be no news, and tell the model nothing. A reading that
      // shows no such id has left no mark of it to take away: each reading that changed took every mark it did not show.
      this.#awaited.delete(message.id);
      if (this.#deps.flow.waitingMessages.get().has(message.id)) this.#shownWaiting.add(message.id);
      this.#setSendLine(L.queued, message.id);
      this.#set();
      // The flow reads the outbox again, so that its count of what waits holds the message.
      await this.#deps.flow.refreshQueued().catch(() => undefined);
      return true;
    }
    if (this.#closed) return false;
    this.#stays(message, L.notSentSend, this.#deps.offlineLine());
    return false;
  }

  // `message` stays with John, under `line`: its text is in the composer,
  // kept with its id, so that the same text goes again under it. A word that
  // did not come from the composer comes back as any text does, before what
  // the composer holds; the composer's own text is in it still, and is put
  // back only into a composer John emptied meanwhile.
  //
  // John may have left the chat with the call out, and no screen draws the
  // model (`goesUnseen`; CC-236). Neither the composer nor `line` is before
  // him then, and the model goes at the next change: the strip says that the
  // message did not go, and `why`. A personal chat's words are its stored
  // draft from here. A Positron chat's model is no composer meanwhile, and no
  // store takes its words, a typed text's neither: the flow keeps them for
  // the composer the chat opens next, as it does an undone message's, and the
  // model none of them, so that a screen that takes it again before it goes
  // is handed them once (`load`).
  #stays(message: Outgoing, line: string, why: string = line): void {
    if (this.#goesUnseen(message)) {
      this.#placeAsComposer();
      const kept = this.#leaveComposer !== null;
      this.#deps.flow.messageNotSent(this.#chat, why, kept ? null : { text: message.text, id: message.id });
      if (!kept) {
        this.#kept.delete(message.id);
        if (message.fromComposer) this.#setDraft(afterSending(message.text, this.#draft));
        return;
      }
    }
    this.#keepText(message);
    if (!message.fromComposer) this.#comesBack(message.text);
    else if (this.#draft === "") this.#setDraft(message.text);
    this.#setSendLine(line);
  }

  // Whether what comes of `message` would be told to no one, and its words lost (CC-236): John has left the chat, no screen draws the model
  // (`undrawn`), which goes at the next change, and no stored draft holds the words: a word the composer never held, his own quick reply or a
  // chip's, and any text of a Positron chat, whose composer no store keeps.
  #goesUnseen(message: Outgoing): boolean {
    return this.#undrawn && (!message.fromComposer || this.#isPositrons());
  }

  // Puts `message` into the outbox as a message to `chat`, marked as tried where `tried`, and says whether the outbox took it.
  async #enqueue(chat: Item, message: Outgoing, holdMs: number, tried: boolean): Promise<boolean> {
    try {
      await this.#deps.outbox.enqueueMessage(chat, { messageId: message.id, text: message.text, givenAt: formatWireTime(message.atMs), holdMs,
        tap: message.tap, tried, asCommand: message.asCommand && message.atOnce });
      return true;
    } catch {
      return false;
    }
  }

  // The flow read the outbox: the line that says a message waits there goes
  // once a reading that had shown the message there shows it no longer, sent
  // or moved back to its composer. A reading that has not shown it yet
  // leaves the line: the message was put there a moment ago.
  //
  // And each message this model queued is followed by its id: one that a
  // reading had shown in the outbox, and that a later reading shows no
  // longer while it is still queued here, having neither come back through
  // `takeBack` nor been listed by hera, has departed, by this window's flush
  // or by another window's flush or move. Those one reading shows as
  // departed are judged together, oldest first (`departed`).
  //
  // And the view is set again: whether a message to this chat waits in the
  // outbox is the reading's to say, of one this model never sent too
  // (`queuedStill`), and the chips wait or take a tap by it.
  #outboxRead(): void {
    if (this.#closed) return;
    const waiting = this.#deps.flow.waitingMessages.get();
    const id = this.#queuedId;
    if (id !== null && waiting.has(id)) this.#queuedSeen = true;
    else if (id !== null && this.#queuedSeen) this.#setSendLine(null);
    this.#set();
    for (const shown of [...this.#shownWaiting]) if (!this.#queued.has(shown)) this.#shownWaiting.delete(shown);
    const departed: string[] = [];
    for (const queued of [...this.#queued.keys()]) {
      if (waiting.has(queued)) this.#shownWaiting.add(queued);
      else if (this.#shownWaiting.delete(queued)) departed.push(queued);
    }
    if (departed.length > 0) void this.#departed(departed);
  }

  // Whether the chat is Positron's, by the model's own copy or by the session's snapshot of it.
  #isPositrons(): boolean {
    return this.#chat.positron || this.#deps.stored(this.#chat.id)?.positron === true;
  }

  // Takes the model's place as the chat's composer with the flow, or leaves
  // it, as the model stands now, for the texts that come back and for what
  // another window tells of an Undo (`undoneElsewhere`): it is the composer
  // until it is closed, but for a Positron chat's model while no screen
  // draws it (`undrawn`), the chat being Positron's by the model's own copy
  // or by the session's snapshot. It is asked wherever one of those is
  // said, and changes nothing where none has changed: whoever keeps a model
  // that no screen draws says so again after each change (`undrawn`), so a
  // chat that turned Positron meanwhile is taken as that.
  #placeAsComposer(): void {
    const composes = !this.#closed && !(this.#undrawn && this.#isPositrons());
    if (composes === (this.#leaveComposer !== null)) return;
    if (composes) {
      this.#leaveComposer = this.#deps.flow.chatOpened(this.#chat.id, (text, line, id) => this.takeBack(text, line, id),
        (id, text) => this.undoneElsewhere(id, text));
    } else {
      this.#leaveComposer?.();
      this.#leaveComposer = null;
    }
  }

  // The messages `ids`, which this model queued, have left the outbox, as
  // one reading showed, oldest first, and neither did this window's flow
  // hand them back nor does hera's list show them. Another window's flow,
  // with no composer of the chat, may have moved their words into the
  // stored draft, at their 600 s or on hera's refusal, where this
  // composer's next write would destroy them; or a flush, this window's or
  // another's, sent them. The stored draft is read once for all of them,
  // and then the model looks again: a closed model and a chat that is
  // Positron's end it, the last being the turn's own to mend
  // (`takeSnapshot`), and a pair that came back or was listed meanwhile is
  // judged no more. The others are judged together, since two that the
  // other window moved between two of this window's readings stand in the
  // stored draft one after the other, and neither alone is what it holds
  // (W3's A3). In this order:
  //
  // - Those the composer already holds at its head, one after another
  //   (`standingAtHead`), as after a load that read the stored draft: each
  //   pair is kept, `Not sent \u00B7 Send` shows, and nothing is written.
  // - The stored draft is exactly some of the rest, each on lines of its
  //   own, before what this composer holds (`arrangedBefore`): the other
  //   window put them there. They come back (`putBack`) as the stored
  //   draft has them, before what the composer holds, each kept with its
  //   id, and the composer's own write leaves them in the store once.
  // - Of the others the store says nothing, each may have been sent, and
  //   only hera can tell: they are awaited (`judgeAwaited`).
  //
  // In each case the chat is fetched, and a fetch on its way runs again,
  // since its page was asked before this. That page is asked only to judge
  // the departure, and joins the chat's list: it costs John no earlier page
  // he had read back to (`landed`). The stored draft shows the words
  // of a message the other window sent and John undid there too, whose id
  // hera has bound: a pair kept by the first two is noted as kept at a
  // departure, and hera's list of its message lets it go (`relist`), as
  // that window's own telling does where it comes first
  // (`undoneElsewhere`). Where hera lists no such message the pair stays,
  // and the text goes again under its own id.
  async #departed(ids: readonly string[]): Promise<void> {
    if (this.#closed || this.#isPositrons()) return;
    const stored = await this.#deps.drafts.get(this.#chat.id).catch(() => null);
    if (this.#closed || this.#isPositrons()) return;
    const left: { id: string; text: string }[] = [];
    for (const id of ids) {
      const text = this.#queued.get(id);
      if (text !== undefined) left.push({ id, text });
    }
    if (left.length === 0) return;
    const texts = left.map((one) => one.text);
    const atHead = new Set(standingAtHead(texts, this.#draft));
    const rest = left.map((_, index) => index).filter((index) => !atHead.has(index));
    const moved = stored === null ? [] : arrangedBefore(stored, this.#draft, texts, rest) ?? [];
    for (const [index, { id, text }] of left.entries()) {
      if (atHead.has(index)) {
        this.#keepAtHead(id, text);
        this.#keptAtDeparture.add(id);
      } else if (!moved.includes(index)) {
        this.#awaited.set(id, this.#fetchesBegun);
      }
    }
    // Each before what the composer holds, so the last of them goes first and the composer reads as the stored draft does.
    for (const index of [...moved].reverse()) {
      const one = left[index];
      if (one === undefined) continue;
      this.#putBack(one.text, L.notSentSend, one.id);
      if (this.#kept.has(one.id)) this.#keptAtDeparture.add(one.id);
    }
    void this.#fetch(false);
    this.#set();
  }

  // The composer holds `text`, a message this model queued under `id`, at
  // its head already: the pair is kept, so that the same text goes again
  // under its id, it is queued no longer, and `Not sent \u00B7 Send` shows.
  // Nothing is written.
  #keepAtHead(id: string, text: string): void {
    this.#kept.set(id, text);
    this.#queued.delete(id);
    this.#setSendLine(L.notSentSend);
  }

  // A page of hera's landed, the `asked`-th fetch begun, and the messages
  // are listed anew: each awaited message is judged. One queued no longer
  // is forgotten: hera lists it, since a window sent it, or it came back
  // meanwhile. One still queued is judged only by a page asked after its
  // departure was read, which lists no such message: no window sent it, and
  // its words come back to the composer with their id and `Not sent \u00B7
  // Send`, before what the composer holds, unless they stand at its head
  // already. A fetch that failed lands no page, and the message stays
  // awaited for the next; so it does while the chat is Positron's, whose
  // turn takes its queued messages back itself.
  //
  // Those the page judges are judged together, as the departed are
  // (`departed`): which of them stand at the composer's head, one after
  // another, is read once, of the composer as the page found it
  // (`standingAtHead`), and each of those is kept where it stands. Judged
  // one by one, the second of two that stand there is not at the head, and
  // one put back before the composer moves the next off it: its words
  // would come back a second time.
  #judgeAwaited(asked: number): void {
    const judged: { id: string; text: string }[] = [];
    for (const [id, since] of [...this.#awaited]) {
      const text = this.#queued.get(id);
      if (text === undefined) {
        this.#awaited.delete(id);
        continue;
      }
      if (asked <= since || this.#isPositrons()) continue;
      this.#awaited.delete(id);
      judged.push({ id, text });
    }
    const atHead = new Set(standingAtHead(judged.map((one) => one.text), this.#draft));
    for (const [index, { id, text }] of judged.entries()) {
      if (atHead.has(index)) this.#keepAtHead(id, text);
      else this.#putBack(text, L.notSentSend, id);
    }
  }

  // The chat's screen closed: the model takes nothing from now on, writes
  // nothing, and keeps no timer; what a read on its way brings is dropped,
  // and the flow hands its texts to no composer of this model's. The hold
  // of a message it sent is the flow's still, and its Undo puts the text
  // back where the flow can (`undone`): for a Positron chat into the flow's
  // own memory, for the composer the chat opens next (J47).
  //
  // A personal chat's view stays as it was. A Positron chat's model, by its
  // own copy or by the session's snapshot, lets go of everything (C1.6):
  // the flow keeps the model, through that Undo, for as long as it tracks
  // the hold, which may be long after whoever kept the model let it go, and
  // no purge reaches a model nobody keeps. What hera served goes, its
  // messages and the chat's text set, and John's own words with it, which
  // go when the chat's screen closes: the composer's text, set here and
  // written to no store, every text kept under a message id, a message
  // that waited for a confirmation, and the lines. A write the first read
  // of the stored draft owes stays owed: for a Positron chat it only takes
  // out of the store what the chat left there before it turned
  // (`keepDraft`). What a move of the bottom is judged by is set again
  // from the emptied drawing, since it held hera's chips' words and the
  // newest agent message's id, and nothing sets it once the model is
  // closed. The view is then set once, to that drawing, with no wait; that
  // is the last thing done, so a listener of the view that throws leaves
  // the model closed and empty.
  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#epoch += 1;
    this.#unwatch();
    this.#placeAsComposer();
    this.#unwatchOutbox();
    if (this.#settling !== null) this.#deps.clearTimeout(this.#settling.id);
    this.#settling = null;
    if (!this.#isPositrons()) return;
    this.#dropMessages();
    // The session's snapshot, where the model was not handed the chat's turn: the Positron chat it is, as the session keeps it.
    const chat = this.#chat.positron ? this.#chat : this.#deps.stored(this.#chat.id) ?? this.#chat;
    this.#chat = chat.withheld ? chat : withheldForm(chat);
    this.#holdsText = false;
    this.#draft = "";
    this.#kept.clear();
    this.#keptAtOnce.clear();
    this.#queued.clear();
    this.#shownWaiting.clear();
    this.#awaited.clear();
    this.#keptAtDeparture.clear();
    this.#undoneTaken.clear();
    this.#prompt = null;
    this.#pending = null;
    this.#sendLine = null;
    this.#connectionLine = null;
    this.#line = null;
    this.#queuedId = null;
    this.#queuedSeen = false;
    const drawn = this.#drawn();
    this.#face = this.#faceOf(drawn);
    this.#herasFace = this.#herasFaceOf(drawn);
    this.#wasListed = drawn.listed;
    const view: ChatView = { ...drawn, waits: false, sendWaits: false };
    if (!sameView(view, this.view.get())) this.view.set(view);
  }

  // The chat's snapshot

  // Takes the session's snapshot of the chat where it stands against the
  // copy held (`mergeDisplay`), and says whether the chat is to be fetched
  // for it. A copy read before the session last marked the chat as
  // superseded is let go for the snapshot, whatever their `rev`s.
  //
  // - A Positron chat that holds its text keeps its whole copy against a
  //   withheld snapshot that is only newer, and reads the item again by a
  //   fetch; one whose snapshot is superseded, and one held withheld, takes
  //   the snapshot, and reads the item again where it may.
  // - A chat whose snapshot says it is Positron's no longer is a personal
  //   chat from then on: its composer's text is stored, and it is fetched
  //   where it was not listed.
  // - A personal chat whose snapshot says it is Positron's now drops its
  //   messages, and what a read on its way would bring; its composer's text
  //   stays, in memory, and no store keeps it: the model takes the draft
  //   out of the store itself (`keepDraft`), whatever the cache's own write
  //   or the session's did. The messages it had put into the outbox are the
  //   composer's again, oldest first, each with its id and `Not sent \u00B7
  //   Send`: nothing goes to a Positron chat from the outbox (C3.4), and the
  //   window whose own write did not take them out is handed none of them.
  //   Its text is fetched while the page may show it.
  // - Any other chat takes the snapshot.
  #takeSnapshot(): boolean {
    const was = this.#chat;
    const marks = this.#deps.marksOf(was.id), marked = marks !== this.#heeded;
    this.#heeded = marks;
    const stored = this.#deps.stored(was.id);
    if (stored === null || (marked ? stored : mergeDisplay(stored, was)) === was) return false;
    if (was.positron && stored.positron) {
      if (was.withheld || !stored.withheld || stored.superseded || marked) this.#chat = stored;
      return this.#holdsText;
    }
    this.#chat = stored;
    // hera's refusal of a send for a chat that takes no text is said no more once the chat's own mark has come: the bottom says the mark's line
    // from now on, and when the mark is off again her line is not said of a chat that takes text.
    if (this.#paneRefused && paneLine(stored) !== null) this.#setSendLine(null);
    if (was.positron) {
      this.#holdsText = false;
      this.#keepDraft();
      return !this.#listed;
    }
    if (!stored.positron) return false;
    this.#dropMessages();
    // The chat is Positron's from here: the store's draft of it goes.
    this.#keepDraft();
    // Each before what the composer holds, so the newest goes first and they read oldest first.
    for (const [id, text] of [...this.#queued].reverse()) this.#putBack(text, L.notSentSend, id);
    this.#holdsText = this.#deps.mayShowPositronText();
    return this.#holdsText;
  }

  // Fetching

  // Whether the chat's messages may be asked of hera now: of a chat by its
  // id, and of a Positron chat only while it may hold its text and the page
  // may show it.
  #mayFetch(): boolean {
    if (this.#closed || !isChatId(this.#chat.id)) return false;
    return !this.#chat.positron || (this.#holdsText && this.#deps.mayShowPositronText());
  }

  // Fetches the chat, one fetch at a time: one asked for while another is on
  // its way runs once that one ends, so that it reads what hera has by then.
  // Gives the fetch on its way; one that may not be made is over at once.
  //
  // `anew` says that the page asked for is the chat anew, which is its
  // list from the page's oldest message on (`landed`), as every fetch is
  // but two: the one a departure asks for only to judge it (`departed`),
  // and a fetch that failed, run again, which is what it was. A page is
  // owed anew from such a call until a fetch begun after it has brought
  // one.
  #fetch(anew: boolean = true): Promise<void> {
    if (!this.#mayFetch()) return Promise.resolve();
    if (anew) this.#anewOwed = true;
    if (this.#fetching !== null) {
      this.#fetchAgain = true;
      return this.#fetching;
    }
    const fetching = this.#fetchInTurn().finally(() => {
      this.#fetching = null;
    });
    this.#fetching = fetching;
    return fetching;
  }

  // Fetch after fetch, for as long as another was asked for while one was on its way and the chat may still be fetched.
  async #fetchInTurn(): Promise<void> {
    do {
      this.#fetchAgain = false;
      await this.#fetchOnce();
    } while (this.#fetchAgain && this.#mayFetch());
  }

  // One fetch: for a Positron chat, the chat itself when the copy held is
  // withheld or behind the session's snapshot, taken when it is this
  // Positron chat with its text, and stands against both; then the newest
  // page of the messages, which is the chat anew where such a page is owed
  // as the fetch begins. What comes back once the epoch has moved is
  // dropped.
  async #fetchOnce(): Promise<void> {
    const id = this.#chat.id, epoch = this.#epoch;
    const meanwhile = new Map<string, ChatMessage>();
    this.#fetchesBegun += 1;
    const asked = this.#fetchesBegun;
    const anew = this.#anewOwed;
    this.#anewOwed = false;
    this.#fetchFailed = false;
    this.#meanwhile = meanwhile;
    try {
      if (this.#chat.positron && this.#lacksWhole()) {
        const read = await this.#deps.whole(id).then((answer) => answer.item, () => null);
        if (this.#epoch !== epoch) return;
        if (read !== null && this.#takesWhole(read)) this.#chat = read;
      }
      const reply = await this.#deps.flow.call(() => chatMessages(id, null));
      if (this.#epoch !== epoch) return;
      if (reply.type === "accepted") this.#landed(reply.value, meanwhile, asked, anew);
      else {
        // The page that did not come is owed still, as what it was asked for.
        if (anew) this.#anewOwed = true;
        this.#fetchFailed = reply.type !== "dropped";
        this.#setConnectionLine(this.#lineOf(reply));
      }
      this.#set();
    } finally {
      this.#meanwhile = null;
    }
  }

  // Whether a Positron chat's own copy is to be read again: it is withheld, or the session's snapshot stands against it.
  #lacksWhole(): boolean {
    const stored = this.#deps.stored(this.#chat.id);
    return this.#chat.withheld || (stored !== null && mergeDisplay(stored, this.#chat) !== this.#chat);
  }

  // Whether `read`, the chat read whole, is taken: a Positron chat's copy
  // with its text, which stands against the copy held and against the
  // session's snapshot, so that the version before a superseded one is
  // never shown in its place.
  #takesWhole(read: Item): boolean {
    if (read.id !== this.#chat.id || !read.positron || read.withheld || !this.#chat.positron) return false;
    const stored = this.#deps.stored(read.id);
    return mergeDisplay(this.#chat, read) === read && (stored === null || mergeDisplay(stored, read) === read);
  }

  // A page came. One asked as the chat anew (`anew`), and any page of a
  // chat that is not listed, is the chat from its oldest message on: its
  // readable messages are the chat's, with what the stream brought while it
  // was on its way, the higher `rev` of each standing, and whatever the
  // chat held from that message's place on that the page does not list
  // goes. The messages the chat held before that place, the earlier pages
  // John read back to, stay under it where the page does not contradict
  // them (`earlierUnder`), and `more` is then as it was; where none stays,
  // `more` is the page's. A page asked only to judge a departure joins the
  // list of a listed chat, as a message of the stream does: each of its
  // readable messages is kept by its id, the higher `rev` standing, the
  // messages of earlier pages stay, and `more` is as it was. Either way the
  // chat is listed, and the connection's line goes. `asked` is the fetch's
  // number, by which the messages that left the outbox unseen are judged
  // (`judgeAwaited`), and what was noted for a page asked anew is settled.
  #landed(page: MessagesPage, meanwhile: ReadonlyMap<string, ChatMessage>, asked: number, anew: boolean): void {
    if (anew || !this.#listed) {
      const messages = new Map<string, ChatMessage>();
      for (const message of page.messages) if (message !== null) keepNewer(messages, message);
      const earlier = this.#earlierUnder(messages, page.more);
      // None of them is the page's: each stands before the page's oldest.
      for (const message of earlier) messages.set(message.message_id, message);
      for (const message of meanwhile.values()) keepNewer(messages, message);
      this.#messages = messages;
      if (earlier.length === 0) this.#more = page.more;
      // What was noted before this page was asked is settled by it: the page was read after it.
      if (this.#missed !== null && asked > this.#missed.since) this.#missed = null;
      for (const [id, told] of [...this.#outdated]) if (asked > told.since) this.#outdated.delete(id);
    } else {
      // What the stream brought meanwhile is the chat's already.
      for (const message of page.messages) if (message !== null) keepNewer(this.#messages, message);
    }
    this.#listed = true;
    this.#setConnectionLine(null);
    this.#relist();
    this.#judgeAwaited(asked);
  }

  // The messages the chat holds that stay under `page`, the readable
  // messages of a page asked as the chat anew, which says by `more` whether
  // hera holds older ones: those placed before the page's oldest message,
  // oldest first, the pages John read back to. None stays where the page
  // contradicts them, and the page is then the chat by itself, as it is for
  // a chat that is not listed:
  //
  // - The page says no older message remains: it is the whole chat, and
  //   whatever was held before its oldest is hera's no longer.
  // - The page does not reach what the chat held: its oldest message stands
  //   after the newest the chat held, so messages between them may be in no
  //   page the chat has, and John would read a list with a hole that no
  //   earlier page fills. After a resync, at which events were missed, the
  //   newest it held is the one noted then (`changed`): what joined since,
  //   the resync's own messages among them, proves nothing of that. The
  //   note stands for every page until one asked after the resync has come,
  //   a page that was on its way at the resync included.
  // - The stream has told a newer `rev` of one of them, without its text
  //   (`changed`): the copy held is not what hera holds, and the page, of
  //   newer messages, does not bring it. This is where a Positron chat's
  //   earlier pages go, whose messages the stream never brings whole, and a
  //   personal chat's under a withheld message.
  //
  // A Positron chat's earlier pages are in memory only while the model
  // holds their text (C1.6): a purge takes every message, the chat is not
  // listed, and the page that lists it again is the chat by itself.
  #earlierUnder(page: ReadonlyMap<string, ChatMessage>, more: boolean): ChatMessage[] {
    if (!this.#listed || !more) return [];
    const oldest = ordered([...page.values()])[0];
    const held = ordered([...this.#messages.values()]);
    const reach = this.#missed === null ? held.at(-1) ?? null : this.#missed.newest;
    if (oldest === undefined || reach === null || placedBefore(reach, oldest)) return [];
    const earlier = held.filter((message) => placedBefore(message, oldest));
    return earlier.some((message) => (this.#outdated.get(message.message_id)?.rev ?? message.rev) > message.rev) ? [] : earlier;
  }

  // One read of the page placed before the message whose seq is `before`.
  async #readEarlier(before: number): Promise<void> {
    const id = this.#chat.id, epoch = this.#epoch;
    const reply = await this.#deps.flow.call(() => chatMessages(id, before));
    if (this.#epoch !== epoch) return;
    if (reply.type === "accepted") {
      let brought = false;
      for (const message of reply.value.messages) {
        if (message === null) continue;
        if (!this.#messages.has(message.message_id)) brought = true;
        keepNewer(this.#messages, message);
      }
      this.#more = reply.value.more && brought;
      this.#relist();
    } else {
      this.#setConnectionLine(this.#lineOf(reply));
    }
    this.#set();
  }

  // The line of a read that did not come, as the flow read its call: hera's
  // `error.reason` as it stands, or the device's own line where the refusal
  // brought none; `This device was revoked.` once the pairing has ended;
  // and for a call that got no answer that could be read, or was never
  // sent, `Offline: opens when hera answers` while the chat is not listed
  // and the connection's line once it is.
  #lineOf(reply: Exclude<CallResult<MessagesPage>, { type: "accepted" }>): string {
    if (reply.type === "refused") return reply.refusal.error.reason;
    if (reply.type === "dropped") return L.deviceRevoked;
    return this.#listed ? this.#deps.offlineLine() : L.offlineOpens;
  }

  // hera was heard: the connection's line goes. Says whether a fetch that failed is to run again.
  #heard(): boolean {
    if (this.#connectionLine !== null) this.#setConnectionLine(null);
    return this.#fetchFailed;
  }

  // Whether `message`, as the stream brought it, shows what a Positron
  // chat's text in memory lacks: a newer `rev` of a message held, or a
  // message not held that is newer than the oldest held.
  #isNews(message: ChatMessage): boolean {
    const held = this.#messages.get(message.message_id);
    if (held !== undefined) return message.rev > held.rev;
    let oldest: number | null = null;
    for (const one of this.#messages.values()) if (oldest === null || one.seq < oldest) oldest = one.seq;
    return oldest === null || message.seq > oldest;
  }

  // The model's own state

  // The messages changed: their entries are made anew. A text kept under
  // the id of a message hera now holds is kept no longer; where hera lists
  // that message and the composer still holds exactly its text, or begins
  // with it on a line of its own, as it does once a stored draft or what
  // John typed since stands after it, that text and its line feed leave
  // the composer and its line is cleared, since the words are in the chat.
  // A message that was undone is not listed, and its words stay, with no id
  // from then on: their Send is a new message. Where the pair was kept at a
  // departure (`departed`), the line that says `Not sent` goes too, unless
  // another text is kept under an id still, of which it is as true: the
  // words are an Undo's, which no line speaks of (`letGoOfUndone`).
  //
  // John's own messages in their hold are listed with hera's, each until
  // hera's list shows a message of its id. A hold is over once hera lists
  // its message out of it; one hera lists as undone stays until the Undo's
  // cancel has run, which puts its text back (`undone`). And of what the
  // model put into the outbox: a message hera lists is queued no longer, and
  // the line that says it waits goes.
  #relist(): void {
    for (const id of [...this.#echoes.keys()]) if (this.#messages.has(id)) this.#echoes.delete(id);
    for (const id of [...this.#holds.keys()]) {
      const state = this.#messages.get(id)?.delivery?.state;
      if (state !== undefined && state !== "in_hold" && state !== "cancelled") this.#holds.delete(id);
    }
    for (const id of [...this.#queued.keys()]) if (this.#messages.has(id)) this.#queued.delete(id);
    if (this.#queuedId !== null && this.#messages.has(this.#queuedId)) this.#setSendLine(null);
    this.#entries = chatEntries([...this.#messages.values(), ...this.#echoes.values()], this.#deps.timeZone);
    for (const [id, text] of [...this.#kept]) {
      const held = this.#messages.get(id);
      if (held === undefined) continue;
      if (held.delivery?.state === "cancelled") {
        this.#letGoOfUndone(id);
        continue;
      }
      this.#kept.delete(id);
      this.#keptAtOnce.delete(id);
      this.#keptAtDeparture.delete(id);
      if (!standsAtHead(text, this.#draft)) continue;
      this.#setDraft(this.#draft === text ? "" : this.#draft.slice(text.length + 1));
      this.#setSendLine(null);
    }
  }

  // The pair kept under `id` is let go, hera having bound the id to a
  // message John undid: hera's list shows it so (`relist`), or the window
  // he undid it in says so (`undoneElsewhere`). Its words stay in the
  // composer, with no id from then on, and are noted as taken
  // (`#undoneTaken`). Where the pair was kept at a departure, the line that
  // says `Not sent` with its Send goes with it, but only where no other
  // text is kept under an id: of such a text the line is still true, and
  // it stands.
  #letGoOfUndone(id: string): void {
    this.#kept.delete(id);
    this.#keptAtOnce.delete(id);
    const departed = this.#keptAtDeparture.delete(id);
    this.#undoneTaken.add(id);
    if (departed && this.#kept.size === 0 && this.#sendLine === L.notSentSend) this.#setSendLine(null);
  }

  // The chat lists nothing from now on, until a fetch: its messages go, John's own in their hold among them, and what a
  // read on its way would bring.
  #dropMessages(): void {
    this.#epoch += 1;
    this.#messages = new Map();
    this.#echoes.clear();
    this.#meanwhile?.clear();
    this.#missed = null;
    this.#outdated.clear();
    this.#entries = NO_ENTRIES;
    this.#listed = false;
    this.#more = false;
  }

  // Makes `text` the composer's, and keeps it as the chat's draft; says
  // whether that changed the composer. A composer that changed is no longer
  // the one a message just left: the bottom offers Next no more.
  #setDraft(text: string): boolean {
    if (text === this.#draft) return false;
    this.#draft = text;
    this.#justSent = false;
    this.#keepDraft();
    return true;
  }

  // Keeps the composer's text as the chat's draft: a personal chat's in the
  // store, the empty text deleting it; a Positron chat's nowhere, the store
  // being told so, which deletes what it held under the chat's id. A chat
  // is Positron's here by the model's own copy or by the session's snapshot
  // (`isPositrons`), as for the queue (`keep`): a model that has not been
  // handed its chat's turn stores none of what John types meanwhile (C1.6).
  // A store that takes no write, as once the pairing has ended, keeps
  // nothing. While the first read of the stored draft is under way nothing
  // is written, and the write is owed (`endFirstRead`): the store still
  // holds what John had typed before, which no load has read.
  #keepDraft(): void {
    if (this.#firstRead === "reading") {
      this.#draftOwed = true;
      return;
    }
    void this.#deps.drafts.set(this.#chat.id, this.#draft, { positron: this.#isPositrons() }).catch(() => undefined);
  }

  // The first read of the stored draft has ended, with `kept`, what the
  // store held for a personal chat, null for none, and for a Positron chat,
  // which reads no store. An empty composer takes it, and nothing is
  // written for that: what the store keeps is the composer's. A composer
  // that took something meanwhile keeps that first, and the stored draft
  // stands after it, on a line of its own; one that holds exactly the
  // stored text is left as it is. Then the write that was owed is made,
  // once, of the composer as it now stands, by `keepDraft`, which says
  // what kind of chat it is by then. A model closed meanwhile is given its
  // draft and its owed write all the same, and shows nothing of it: the
  // words John typed in that moment are his.
  //
  // Words that another window's telling brought back during the read
  // (`#toldWhileReading`) stand at the stored draft's head too, where that
  // window's flow wrote them before it told of them. Those of them the
  // stored draft holds there, one after another, and the composer still
  // holds on lines of their own, are the same words: the stored draft is
  // joined without them, and where nothing of it is left the composer
  // stands as it is.
  //
  // Send waits either way: after a join as after any (`joined`), and where
  // the stored draft filled an empty composer because it arms Send at the
  // chat's first drawing by words John did not type in it (`fromStore`).
  #endFirstRead(kept: string | null): void {
    this.#firstRead = "over";
    let owed = this.#draftOwed;
    this.#draftOwed = false;
    const told = this.#toldWhileReading;
    this.#toldWhileReading = [];
    const rest = kept === null ? null : withoutTold(kept, told, this.#draft);
    if (rest !== null && rest !== "" && !this.#chat.positron && this.#draft !== rest) {
      if (this.#draft === "") {
        this.#fromStore(rest);
      } else {
        owed = true;
        this.#joined();
        this.#draft = this.#draft + "\n" + rest;
      }
    }
    if (owed) this.#keepDraft();
  }

  // The stored draft `kept` is the composer's, which was empty: nothing is
  // written for it, since what the store keeps is the composer's. It arms
  // Send by no key of John's, as a load reads the chat (`armedUnread`).
  #fromStore(kept: string): void {
    this.#draft = kept;
    if (kept !== "") this.#armedUnread();
  }

  // Send is armed, at a screen's first drawing of the chat, by text John
  // did not type in that drawing: a stored draft or a text the flow kept
  // that a load put into an empty composer, a text the flow handed into one
  // within the first drawing's settle time (`takeBack`), or what the
  // composer of a kept model holds as another screen takes it
  // (`drawnAnew`). The screen that drew the chat stood where another did a
  // moment ago, and Send takes no press for a settle time from here, so
  // that the second tap of a double tap on the chat's row sends no words he
  // has not read there. His own next key ends the wait (`typed`); the next
  // setting of the view says it, and the view is set again once it has had
  // its time.
  #armedUnread(): void {
    this.#firstStill.moved();
  }

  // Whether Send waits: after a join (`joined`), or at a first drawing that armed it (`armedUnread`).
  #sendWaits(): boolean {
    return this.#sendStill.waits() || this.#firstStill.waits();
  }

  // `text` comes back to the composer: it goes before what the composer
  // holds, on a line of its own. Every text the model puts back goes through
  // here, one handed back or taken back out of the outbox (`putBack`), an
  // Undo's (`undone`) and a chip's word that stays with John (`keep`); and
  // one that joins text the composer held is said so (`joined`).
  //
  // A text comes back in answer to a send or an Undo of his own, a round
  // trip after his press, or as his own words from another window: what it
  // moves of the bottom is his move, and waits the settle time (`#hisMove`).
  #comesBack(text: string): void {
    const held = this.#draft !== "";
    this.#hisMove = true;
    if (this.#setDraft(putBefore(text, this.#draft)) && held) this.#joined();
  }

  // The model joined a text to one the composer held, by no key of John's:
  // one that came back before it (`comesBack`), or the stored draft after
  // what the composer took before the store was read (`endFirstRead`). The
  // composer's Send would now send the two as one message, so Send waits a
  // settle time of its own from here; and it is a move of the bottom, at the
  // composer's six rows too, where no row is added: the next setting of the
  // view begins the bottom's wait, and the view is set again once both have
  // had their time. A text into an empty composer is no such join: Send was
  // disabled there, and the text goes under the id it was kept with.
  //
  // The bottom's wait for it is the settle time, as for a send that was
  // taken: the text is his own, come back or kept (`#hisMove`).
  #joined(): void {
    this.#sendStill.moved();
    this.#ownMoves += 1;
    this.#hisMove = true;
  }

  // Puts `text` before what the composer holds, on a line of its own, with
  // `line` as the line about the last send; and keeps the text under `id`,
  // the message id it waited in the outbox under, where it has one.
  //
  // Where the chat already holds hera's message of that id, no pair is kept,
  // as none is once the messages change (`#relist`): hera has bound the id.
  // A message hera lists has the words in the chat, so nothing is put back
  // and the composer and its line stay as they were: `Not sent` is never
  // said of a message the list shows. One that was undone is not listed,
  // and its words go back to the composer.
  //
  // A text kept under `id` already came back before, and is not put back
  // again. One that comes back under its id is in the outbox no longer.
  #putBack(text: string, line: string | null, id: string | null): void {
    const held = id === null ? undefined : this.#messages.get(id);
    if (held !== undefined && held.delivery?.state !== "cancelled") return;
    if (id !== null && this.#kept.get(id) === text) return;
    if (id !== null) this.#queued.delete(id);
    this.#comesBack(text);
    if (id !== null && held === undefined) this.#kept.set(id, text);
    this.#setSendLine(line);
  }

  // Shows `text` as the line about the last send, or clears it; `queuedId`
  // is the message it says waits in the outbox, where it says that. The
  // connection's line shows while there is none.
  #setSendLine(text: string | null, queuedId: string | null = null): void {
    this.#paneRefused = false;
    this.#sendLine = text;
    this.#queuedId = text === null ? null : queuedId;
    this.#queuedSeen = this.#queuedId !== null && this.#deps.flow.waitingMessages.get().has(this.#queuedId);
    this.#line = text ?? this.#connectionLine;
  }

  // A send starts afresh: neither the last send's line nor the connection's stands.
  #clearLines(): void {
    this.#connectionLine = null;
    this.#setSendLine(null);
  }

  // Shows `text` as the line about the connection, or clears it; the send's line shows while there is none.
  #setConnectionLine(text: string | null): void {
    this.#connectionLine = text;
    this.#line = text ?? this.#sendLine;
  }

  // Why hera would refuse a send of this chat's now, by a switch that does
  // not end by itself, as far as the session's record says; null where it
  // says nothing, where the model was given no record, and once the model
  // is closed.
  #standing(): string | null {
    return this.#closed ? null : this.#deps.standing?.reason(this.#chat.chat?.route ?? null) ?? null;
  }

  // The view

  // What the screen draws now, but for the wait.
  #drawn(): Drawn {
    const chat = this.#chat, reason = paneLine(chat), empty = this.#draft === "";
    const standing = reason === null ? this.#standing() : null;
    const bottom: ChatBottom = reason !== null ? { type: "needsPane", reason }
      : !empty ? { type: "send" }
        : chat.stream === null || this.#justSent ? { type: "next" } : { type: "doneForNow" };
    return {
      id: chat.id, title: stripTitle(chat), navigationTitle: navigationTitle(chat), positron: chat.positron, listed: this.#listed, more: this.#more,
      entries: this.#listed ? this.#entries : NO_ENTRIES, draft: this.#draft, bottom,
      quickReplies: empty && reason === null ? chat.chat?.quick_replies ?? [] : [],
      liveLine: chat.chat?.turn === "agent" ? chat.chat.live_line : null, prompt: this.#prompt,
      // A reason that stands is said once, in its own place by the field. And hera's refusal of a send for a chat that takes no text
      // (TAKES_NO_TEXT) gives way to the chat's own mark once that has come: the bottom says the mark's line, and hers is said no more.
      line: (standing !== null && this.#line === standing) || (reason !== null && this.#paneRefused && this.#line === this.#sendLine) ? null : this.#line,
      standing,
      leaveTitle: isChatId(chat.id) ? L.doneForNowAction : L.markReadAction, queued: this.#queuedStill(),
      // The pane is the one of the session that asks the item (`paneSession`), as the item's own screen has it.
      offersPane: reason !== null && paneSession(chat) !== null,
    };
  }

  // Sets the view to what the model holds now, where that draws another
  // view. A change of the bottom is a move of it, but for `typing`, John's
  // own edit of the composer, under which nothing is held: his hands are on
  // the keys. The clock is told of the model's own move as of anyone's, and
  // the model's watch of the clock then sets the view, as it does when
  // whatever else shares the bottom moved it. Nothing calls this once the
  // model is closed.
  //
  // Whose move it was decides the wait (still.ts; J139). Two moves are his
  // own, and wait the settle time. The chat he opened is listed, or listed
  // no more: its messages come as the answer to his opening, as a list he
  // opens does (stream/stillness.ts), whatever comes with them in that
  // setting. And a send of his was taken (`#left`), or a text came back
  // into his composer in answer to a send or an Undo of his (`#comesBack`),
  // unless what only hera's word changes is another in the same setting
  // (`#herasFaceOf`). Every other move came by no act of his at that
  // moment, hera's chips, a message of the session's, the control under the
  // composer made another by the stream, the Pane button, and her reason
  // against a send: it waits the rest time.
  #set(typing: boolean = false): void {
    const drawn = this.#drawn(), face = this.#faceOf(drawn), heras = this.#herasFaceOf(drawn);
    const moved = face !== this.#face && !typing;
    const his = drawn.listed !== this.#wasListed || (this.#hisMove && heras === this.#herasFace);
    this.#face = face;
    this.#herasFace = heras;
    this.#wasListed = drawn.listed;
    if (!typing) this.#hisMove = false;
    if (moved) {
      this.still.moved(!his);
      return;
    }
    const view: ChatView = { ...drawn, waits: this.still.waits(), sendWaits: this.#sendWaits() };
    if (!sameView(view, this.view.get())) this.view.set(view);
    // The view is set again once a wait has had its time, the bottom's or either of Send's, whichever ends first: by one
    // timer, which is set again while any still runs.
    if (this.#settling !== null || (!view.waits && !view.sendWaits)) return;
    const ends = Math.min(view.waits ? this.still.until : Infinity, this.#sendStill.waits() ? this.#sendStill.until : Infinity,
      this.#firstStill.waits() ? this.#firstStill.until : Infinity);
    this.#settling = { id: this.#deps.setTimeout(() => {
      this.#settling = null;
      this.#set();
    }, Math.max(0, ends - this.#deps.now())) };
  }

  // What a move of the bottom is judged by, of `view`:
  //
  // - whether the chat is listed, which control stands under the composer,
  //   and the chips' words;
  // - whether the bottom offers Pane, under a chat that takes no text: the
  //   button comes and goes with the item's asker, and the writes that
  //   stand beside it, Not a question and the leaving, stand further along
  //   or back for it;
  // - the newest agent message it lists, as drawn.ts says it of what a tap
  //   would name (`newestAgentFace`), none while the chat is not listed: a
  //   chip and a quick reply answer that message's question, so one that
  //   joins is a move, while a newer `rev` of the same one and a message of
  //   John's are none;
  // - the composer's rows (bottom.ts), by which every panel pinned over it
  //   stands a line higher or lower;
  // - how many moves the model made that none of these need show
  //   (`#ownMoves`), each a move by itself;
  // - the reason that stands against a send, which has a place of its own
  //   by the field and takes Send with it as it comes and goes.
  //
  // John's own typing changes the control and the rows, and is no move
  // (`set`).
  #faceOf(view: Drawn): string {
    return JSON.stringify([view.listed, view.bottom.type, view.offersPane, view.quickReplies, newestAgentFace(view.entries), composerRows(view.draft), this.#ownMoves,
      view.standing]);
  }

  // What of that face no act of his changes in a chat that stays listed:
  // whether the bottom offers Pane, the newest agent message, and the reason
  // that stands against a send. A send of his changes none of them; where
  // one is another in the setting that follows his send, hera's word came
  // with it.
  #herasFaceOf(view: Drawn): string {
    return JSON.stringify([view.offersPane, newestAgentFace(view.entries), view.standing]);
  }
}
