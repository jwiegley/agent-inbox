// An item as the gateway serves it (C1.1, C1.2): a question, a chat or a
// notice, in any of its forms. The keys are the wire's own, in the tables'
// order. A key the gateway sends as null is `T | null` here, and a missing key
// reads as null too (C0.2), so every key is present after decoding. Every
// string is kept as it arrived, never normalized or trimmed (C0.4). An
// enumerated value outside the contracts' lists still decodes, as the string
// it is; hasUnknownValues says whether an item holds one.
import { DecodeError, asObject, bool, int, intOrNull, json, nat, part, partOrNull, partsOrNull, str, strArr, strOrNull, time, timeOrNull,
  under } from "./decode";
import type { Read } from "./decode";
import { KNOWN, isKnown } from "./enums";
import { isItemId, isTag } from "./ids";
import type { JsonObject, JsonValue } from "./json";

import { decodeDirect } from "./direct";
import type { Direct } from "./direct";

export interface Item {
  direct?: Direct;
  id: string;
  // The seq of the event that carries this snapshot, the item's last change.
  seq: number;
  // From 1, and plus 1 on every change to the item, its context included.
  rev: number;
  kind: string;
  source: string;
  // `derived` or `declared`.
  shape: string;
  positron: boolean;
  // True in every form from which C1.6's text set was removed; withheldForm makes that form.
  withheld: boolean;
  asker: Asker;
  // When the item last began waiting on John, and the sort key.
  since: string;
  // The question verbatim, or a notice's text. Null when withheld, and for a chat with no open question.
  ask: string | null;
  // Everything else the asker wrote, whole. Only a fetch of the one item has it; every other form has null.
  context: string | null;
  context_format: string | null;
  // In the producer's order: [] for a chat or a notice, null when withheld.
  options: ItemOption[] | null;
  // How many of the options an answer takes (CC-179; J202): `one`, or `many` for a question of which he may choose several, whose answer
  // names each of them (`choices`). Null from a gateway that sends none, which is `one`.
  select: string | null;
  // Only on an item whose options are not chosen in the session's box (CC-196; J237): `native-text` where that box stands at its editor of
  // a typed answer, empty, and hera types the label of the option he taps as his own words. No other item has the key.
  options_via?: string;
  escapes: Escapes;
  blocking: Blocking;
  time_sensitive: TimeSensitive;
  // When the asker acts alone.
  deadline: string | null;
  // What the asker does at the deadline. Null when withheld.
  default: ItemDefault | null;
  risk: Risk;
  // A permission dialog's command.
  command: Command | null;
  // The router's form fingerprint (64 hex), or the discussion id a chat is bound to. Kept as sent.
  fingerprint: string | null;
  // 64 lowercase hex over what the item shows, present even when withheld, and kept as sent (C5)
  display_digest: string;
  native: Native;
  // A multi-question form.
  form: Form | null;
  // Set when kind is `chat`.
  chat: ChatInfo | null;
  state: string;
  // The run of the unread stream the item is in, null when it is in none. The
  // gateway decides this, and membership is never derived from state (C1.1).
  stream: string | null;
  // Why the item left the unread stream (C1.5).
  reason: Reason | null;
  // The latest answer given, with its receipt.
  answer: Answer | null;
  marks: Marks;
  // `review-router` or `review-builds` on the notices that call for a review;
  // `undelivered` on the notice of an answer that was not delivered (C8.21).
  notice_action: string | null;
  // On the notice of an answer that was not delivered, the question it is
  // about and the answer's key (C1.1, C8.21); null on every other item, and
  // on a snapshot kept from a gateway before J90, which sent no such key.
  about: About | null;
  // The notification tag (C7.1): 16 lowercase hex.
  tag: string;
  // The item's notification through Home Assistant (C1.2), null until there is one. Kept as the JSON it arrived as.
  notified: JsonValue | null;
  // Not the wire's: the page's own mark. True on a kept snapshot that hera
  // has since replaced with one this build could not read, so that what the
  // page holds of the item is no longer what hera holds. Only the cache sets
  // it (store/cache.ts), and a snapshot that can be read takes its place;
  // the decoder gives false whatever the document says. Such an item is one
  // of hasUnknownValues'.
  superseded: boolean;
}

// Who is asking (C1.2).
export interface Asker {
  // agent-deck's id; null for the gateway's own notices.
  session_id: string | null;
  // As shown: a steward under its own name (nix-steward), others by session title. Null when withheld.
  title: string | null;
  // `claude`, `codex` or `pi`.
  tool: string | null;
  // `hera` for the scanner's local/ locations, else the remote's name.
  host: string;
  // agent-deck's group.
  group: string | null;
  // The conductor's name when the asker is one.
  conductor: string | null;
  // The steward's name for a steward question.
  steward: string | null;
  // That steward's channel without its +.
  topic: string | null;
  // Set, and only then present: the item is in the stream and John has flagged its session as his to deal with at the computer (C8.31; J272,
  // CC-248), so that it is no row of the Inbox, no number counts it and nothing notifies of it.
  flagged?: true;
}

// One option of a poll or a yes/no item (C1.2). The escapes ("Type
// something.", "Chat about this") are never options; they are Escapes.
export interface ItemOption {
  // The router's number, or the steward's letter.
  key: string;
  // As shown. Null when withheld.
  label: string | null;
  // The whole description.
  description: string | null;
  // Marked with a star, and never moved.
  recommended: boolean;
  // False for an option the router cannot type, and for every option of a
  // steward question whose steward has not read S2 and S3.
  enabled: boolean;
  // The line shown for a disabled option, from C11.
  disabled_reason: string | null;
}

// One escape (C1.2).
export interface Escape {
  enabled: boolean;
  // How it is carried out, a value of that escape's own list, or null when no route carries it.
  via: string | null;
  // Why it is disabled, from C11 (`Answer at the terminal: <title> on <host>`).
  reason: string | null;
}

// The ways out of a form other than an option (C1.2). Each is null when the form does not offer it.
export interface Escapes {
  reply: Escape | null;
  chat: Escape | null;
  more: Escape | null;
  drop: Escape | null;
}

// Whether the item blocks its asker (C1.2).
export interface Blocking {
  value: boolean;
  // `modal`, `steward-items`, `steward-record`, `declared` or null.
  how: string | null;
  // The number of items it blocks, or null.
  blocks: number | null;
}

// Whether the item is time-sensitive (C1.2).
export interface TimeSensitive {
  value: boolean;
  // `declared`, `steward-record`, `health` or null.
  how: string | null;
}

// What the asker does at the item's deadline (C1.2). The whole object is null when withheld.
export interface ItemDefault {
  // The default's own words as written (hold).
  text: string;
  // The deadline cell as the asker wrote it (17:00Z), shown in place of a formatted deadline.
  by_text: string | null;
}

// How risky answering is (C1.2).
export interface Risk {
  level: string;
  // The rule that set the level (permission-dialog, prose-yesno, vocab:git push, ...), null when routine and when withheld.
  rule: string | null;
  // An action word found only in the context, shown as "Context mentions push". Null when withheld.
  context_word: string | null;
}

// A permission dialog's command (C1.2).
export interface Command {
  // The command verbatim, both ends intact.
  text: string;
  // The dialog's warning.
  warning: string | null;
  // Shown as "command clipped".
  clipped: boolean;
}

// The asker's own identifiers for the item (C1.2).
export interface Native {
  // questions.id in the router's store; for a form, the current step's tab.
  router_id: string | null;
  // The question's 0-based index in its AskUserQuestion questions; the review
  // step's index is the number of questions; 0 for a router card that is no form.
  question_index: number | null;
  // Claude's tool use id.
  tool_use_id: string | null;
  // A steward question's steward.
  steward: string | null;
  // A steward question's q-id (nix-4).
  q_id: string | null;
  // A chat's bindings, oldest first; [] otherwise.
  discussion_ids: string[];
  // The scanner's `where` (local/ares-pipeline). It holds the session's title, so it is null when withheld.
  location: string | null;
}

// Where a multi-question form stands (C1.2). The item's ask, options and
// native.router_id describe the current step, and only it can be answered
// by an answer of one question.
export interface Form {
  // 1-based.
  step: number;
  // The questions plus the review.
  steps: number;
  review: boolean;
  // Every question of the form at once, in order, where hera takes the
  // form's answers whole, in one write (C8.30; J221, the owner's word of
  // 2026-12-14: "The page gets all of a form's questions up front"). Null
  // where the form is answered a step at a time: a router card's, any form
  // at its review, and from a gateway that sends no such key (C0.2). Null
  // too on every withheld item, where it means that the questions are not
  // known yet: they are words, and the fetch of the one item tells
  // (`withheldForm`).
  questions: FormQuestion[] | null;
}

// One question of a form that is answered whole (C1.2, C8.30), as the
// item's own fields would say it at that question's step.
export interface FormQuestion {
  // The question's words.
  ask: string;
  // The call's heading and the question's own context, without the list of the answers so far. Only a fetch of the one item has it, as an item's context.
  context: string | null;
  // The question's options as an item's, every one, a disabled one too.
  options: ItemOption[];
  // `many` for a question of which he may choose several; null for one that takes one option.
  select: string | null;
  // Whether the question takes his own words.
  typed: boolean;
  // The question's level of risk, one of an item's `risk.level` values.
  risk: string;
  // True exactly for a question before the form's step: the dialog holds an answer for it.
  done: boolean;
  // For a `done` question the answer hera keeps, an option's label, several labels joined or his words; null where she keeps none, and for every other question.
  answered: string | null;
}

// The chat part of a `chat` item (C1.2).
export interface ChatInfo {
  session_id: string;
  // Where the chat's messages go: `discussion`, `conductor`, or `pane` (no text path: "needs the pane").
  route: string;
  // The newest active discussion id, where John's message goes.
  binding: string | null;
  // Whose turn it is: `agent` (waiting on the agent) or `john`.
  turn: string;
  // Done for now with a turn of John's unfinished.
  parked: boolean;
  // agent-deck's substate_detail while the agent works. Null when withheld.
  live_line: string | null;
  // ["Yes", "No"] when the newest agent message's ask passes the loose rule, else []; [] when withheld.
  quick_replies: string[];
  last_agent_at: string | null;
}

// Where an answer stands (C1.2). code and text are the gateway's, from C11.2, and are shown as they stand.
export interface Receipt {
  state: string;
  code: string | null;
  text: string | null;
  at: string | null;
}

// The latest answer given to the item (C1.2).
export interface Answer {
  // The device's, or the gateway's for an answer from Home Assistant.
  answer_id: string | null;
  by: string;
  // For `app`.
  device_id: string | null;
  // `iphone` or `watch`, for `ha`.
  via: string | null;
  // `screen`, `swipe`, `keyboard`, `text`, `chat`, `notification` or `watch`.
  path: string | null;
  // An option key.
  choice: string | null;
  // The keys of the options chosen, for an answer to a question that takes several (CC-179; J202), `choice` then being null; null for
  // every other answer, and from a gateway that sends none.
  choices: string[] | null;
  // A steward's condition. Null when withheld.
  condition: string | null;
  // A reply's text. Null when withheld.
  text: string | null;
  // The tap, by the device's clock; for an answer from Home Assistant, its arrival at the gateway.
  given_at: string;
  // While held.
  hold_id: string | null;
  // While held.
  due_at: string | null;
  receipt: Receipt;
  // The steward's D-n, once known.
  decision: string | null;
}

// What the notice of an answer that was not delivered is about (C1.1, C8.21): the item that was answered, by whose id the
// page reads the question's own words and the chosen option's label under that item's own rules (C1.6), and the answer's
// key, `(text)` for John's own words.
export interface About {
  item_id: string;
  key: string;
}

// Why an item left the unread stream (C1.5). text is the gateway's and is shown as it stands.
export interface Reason {
  code: string;
  text: string;
  at: string;
}

// The marks an item carries beyond its own fields (C1.2).
export interface Marks {
  // The reason line when the item needs the pane, else null.
  needs_pane: string | null;
  // A steward's 4-hour re-page.
  still_open: boolean;
  reread_at: string | null;
  // "Changed in the pane: re-reading", after a refusal while the question is open.
  rereading: boolean;
  // Back after Mark read: 30 minutes on for a question (J241), 4 hours for a prose chat.
  returned: boolean;
}

const decodeAsker: Read<Asker> = (raw, at) => ({
  session_id: strOrNull(raw, "session_id", at),
  title: strOrNull(raw, "title", at),
  tool: strOrNull(raw, "tool", at),
  host: str(raw, "host", at),
  group: strOrNull(raw, "group", at),
  conductor: strOrNull(raw, "conductor", at),
  steward: strOrNull(raw, "steward", at),
  topic: strOrNull(raw, "topic", at),
  ...(raw["flagged"] === true ? { flagged: true as const } : {}),
});

const decodeOption: Read<ItemOption> = (raw, at) => ({
  key: str(raw, "key", at),
  label: strOrNull(raw, "label", at),
  description: strOrNull(raw, "description", at),
  recommended: bool(raw, "recommended", at),
  enabled: bool(raw, "enabled", at),
  disabled_reason: strOrNull(raw, "disabled_reason", at),
});

const decodeEscape: Read<Escape> = (raw, at) => ({
  enabled: bool(raw, "enabled", at),
  via: strOrNull(raw, "via", at),
  reason: strOrNull(raw, "reason", at),
});

const decodeEscapes: Read<Escapes> = (raw, at) => ({
  reply: partOrNull(raw, "reply", at, decodeEscape),
  chat: partOrNull(raw, "chat", at, decodeEscape),
  more: partOrNull(raw, "more", at, decodeEscape),
  drop: partOrNull(raw, "drop", at, decodeEscape),
});

const decodeBlocking: Read<Blocking> = (raw, at) => ({
  value: bool(raw, "value", at),
  how: strOrNull(raw, "how", at),
  blocks: intOrNull(raw, "blocks", at),
});

const decodeTimeSensitive: Read<TimeSensitive> = (raw, at) => ({
  value: bool(raw, "value", at),
  how: strOrNull(raw, "how", at),
});

const decodeDefault: Read<ItemDefault> = (raw, at) => ({
  text: str(raw, "text", at),
  by_text: strOrNull(raw, "by_text", at),
});

const decodeRisk: Read<Risk> = (raw, at) => ({
  level: str(raw, "level", at),
  rule: strOrNull(raw, "rule", at),
  context_word: strOrNull(raw, "context_word", at),
});

const decodeCommand: Read<Command> = (raw, at) => ({
  text: str(raw, "text", at),
  warning: strOrNull(raw, "warning", at),
  clipped: bool(raw, "clipped", at),
});

const decodeNative: Read<Native> = (raw, at) => ({
  router_id: strOrNull(raw, "router_id", at),
  question_index: intOrNull(raw, "question_index", at),
  tool_use_id: strOrNull(raw, "tool_use_id", at),
  steward: strOrNull(raw, "steward", at),
  q_id: strOrNull(raw, "q_id", at),
  discussion_ids: strArr(raw, "discussion_ids", at),
  location: strOrNull(raw, "location", at),
});

const decodeQuestion: Read<FormQuestion> = (raw, at) => ({
  ask: str(raw, "ask", at),
  context: strOrNull(raw, "context", at),
  options: partsOrNull(raw, "options", at, decodeOption) ?? [],
  select: strOrNull(raw, "select", at),
  typed: bool(raw, "typed", at),
  risk: str(raw, "risk", at),
  done: bool(raw, "done", at),
  answered: strOrNull(raw, "answered", at),
});

const decodeForm: Read<Form> = (raw, at) => ({
  step: int(raw, "step", at),
  steps: int(raw, "steps", at),
  review: bool(raw, "review", at),
  // Each question named by its index; null for a null and for no key, an older gateway's form and an older stored item's.
  questions: partsOrNull(raw, "questions", at, decodeQuestion),
});

const decodeChat: Read<ChatInfo> = (raw, at) => ({
  session_id: str(raw, "session_id", at),
  route: str(raw, "route", at),
  binding: strOrNull(raw, "binding", at),
  turn: str(raw, "turn", at),
  parked: bool(raw, "parked", at),
  live_line: strOrNull(raw, "live_line", at),
  quick_replies: strArr(raw, "quick_replies", at),
  last_agent_at: timeOrNull(raw, "last_agent_at", at),
});

// What a not-delivered notice is about (C1.1): the id of the item that was answered, and the answer's key, `(text)` for John's own words.
export const decodeAbout: Read<About> = (raw, at) => ({
  item_id: str(raw, "item_id", at),
  key: str(raw, "key", at),
});

// A reason: an item's, and a dropped hold's (C2.3).
export const decodeReason: Read<Reason> = (raw, at) => ({
  code: str(raw, "code", at),
  text: str(raw, "text", at),
  at: time(raw, "at", at),
});

// A receipt: an answer's, and the one a refusal may carry beside its line (C0.6).
export const decodeReceipt: Read<Receipt> = (raw, at) => ({
  state: str(raw, "state", at),
  code: strOrNull(raw, "code", at),
  text: strOrNull(raw, "text", at),
  at: timeOrNull(raw, "at", at),
});

const decodeAnswer: Read<Answer> = (raw, at) => ({
  answer_id: strOrNull(raw, "answer_id", at),
  by: str(raw, "by", at),
  device_id: strOrNull(raw, "device_id", at),
  via: strOrNull(raw, "via", at),
  path: strOrNull(raw, "path", at),
  choice: strOrNull(raw, "choice", at),
  choices: raw["choices"] === undefined || raw["choices"] === null ? null : strArr(raw, "choices", at),
  condition: strOrNull(raw, "condition", at),
  text: strOrNull(raw, "text", at),
  given_at: time(raw, "given_at", at),
  hold_id: strOrNull(raw, "hold_id", at),
  due_at: timeOrNull(raw, "due_at", at),
  receipt: part(raw, "receipt", at, decodeReceipt),
  decision: strOrNull(raw, "decision", at),
});

const decodeMarks: Read<Marks> = (raw, at) => ({
  needs_pane: strOrNull(raw, "needs_pane", at),
  still_open: bool(raw, "still_open", at),
  reread_at: timeOrNull(raw, "reread_at", at),
  rereading: bool(raw, "rereading", at),
  returned: bool(raw, "returned", at),
});

// The notification tag, which must have a tag's form (C7.1).
function decodeTag(parent: JsonObject, path: string): string {
  const tag = str(parent, "tag", path);
  if (!isTag(tag)) throw new DecodeError("dataCorrupted", under(path, "tag"));
  return tag;
}

// The item's id, which must be an id of one of C0.5's families: it goes into
// the path of every call about the item as it stands.
function decodeId(parent: JsonObject, path: string): string {
  const id = str(parent, "id", path);
  if (!isItemId(id)) throw new DecodeError("dataCorrupted", under(path, "id"));
  return id;
}

// The item that `raw` spells, `path` being the place of `raw` in its document.
// A required key that is missing or null, a value of another type, a timestamp
// that is none, an id or a tag out of form and a seq or a rev below 0 each
// throw a DecodeError that names the place and never the value. The digest and the fingerprint are kept as sent:
// the page computes its own digest and compares (C5.1). A key that no type
// here names is passed over (C0.2).
export function decodeItem(raw: JsonValue, path: string = ""): Item {
  const item = asObject(raw, path);
  return {
    id: decodeId(item, path),
    seq: nat(item, "seq", path),
    rev: nat(item, "rev", path),
    kind: str(item, "kind", path),
    source: str(item, "source", path),
    shape: str(item, "shape", path),
    positron: bool(item, "positron", path),
    withheld: bool(item, "withheld", path),
    asker: part(item, "asker", path, decodeAsker),
    since: time(item, "since", path),
    ask: strOrNull(item, "ask", path),
    context: strOrNull(item, "context", path),
    context_format: strOrNull(item, "context_format", path),
    // Each named by its index; null for a null and for no key.
    options: partsOrNull(item, "options", path, decodeOption),
    select: strOrNull(item, "select", path),
    ...(item.options_via == null ? {} : { options_via: str(item, "options_via", path) }),
    escapes: part(item, "escapes", path, decodeEscapes),
    blocking: part(item, "blocking", path, decodeBlocking),
    time_sensitive: part(item, "time_sensitive", path, decodeTimeSensitive),
    deadline: timeOrNull(item, "deadline", path),
    default: partOrNull(item, "default", path, decodeDefault),
    risk: part(item, "risk", path, decodeRisk),
    command: partOrNull(item, "command", path, decodeCommand),
    fingerprint: strOrNull(item, "fingerprint", path),
    display_digest: str(item, "display_digest", path),
    native: part(item, "native", path, decodeNative),
    ...(item.direct == null ? {} : { direct: part(item, "direct", path, decodeDirect) }),
    form: partOrNull(item, "form", path, decodeForm),
    chat: partOrNull(item, "chat", path, decodeChat),
    state: str(item, "state", path),
    stream: strOrNull(item, "stream", path),
    reason: partOrNull(item, "reason", path, decodeReason),
    answer: partOrNull(item, "answer", path, decodeAnswer),
    marks: part(item, "marks", path, decodeMarks),
    notice_action: strOrNull(item, "notice_action", path),
    about: partOrNull(item, "about", path, decodeAbout),
    tag: decodeTag(item, path),
    notified: json(item, "notified", path),
    superseded: false,
  };
}

// The via values the contracts list for each escape (C1.2).
const REPLY_VIAS: ReadonlySet<string> = new Set(["router-text", "discussion", "steward-condition", "native-text"]);
const CHAT_VIAS: ReadonlySet<string> = new Set(["router-chat", "discussion", "conductor", "no-then-chat"]);
const MORE_AND_DROP_VIAS: ReadonlySet<string> = new Set(["conductor"]);

// Whether `escape` names a via that `listed` does not hold. An escape that is absent, or names none, does not.
function goesOutside(escape: Escape | null, listed: ReadonlySet<string>): boolean {
  return escape !== null && escape.via !== null && !listed.has(escape.via);
}

// Whether `value` is there and is none of `list`'s. A null is no value, and so not an unknown one.
function outside(list: ReadonlySet<string>, value: string | null): boolean {
  return value !== null && !isKnown(list, value);
}

// True when a field that C1.1 or C1.2 gives a list of values holds one the
// list does not have (C0.2): kind, source, shape, state, select, options_via, stream, risk.level,
// context_format, notice_action, asker.tool, blocking.how,
// time_sensitive.how, chat.route, chat.turn, answer.by, answer.via,
// answer.path or answer.receipt.state. Or when an escape, enabled or not,
// goes by a via outside that escape's own list: a value this build does not
// know, or one listed for another escape, such as a reply by the conductor. A
// build that does not understand how an escape is carried does not understand
// the item. The item is then shown as "needs the pane" and never guessed at.
// A field that is null is not unknown: an item in the history has no stream,
// and an escape may name no via.
//
// Two fields are open text and are not judged here, whatever they hold:
// reason.code and answer.receipt.code. The contracts give no closed list for
// either: each carries a value of the gateway's own (C1.5, C11.2), which a
// later gateway may add to, and the words John reads beside it are served
// with it (reason.text, receipt.text). So each is kept as the string it came
// as and shown as served, a value this build has never met is no unknown
// value, and no list of them is kept in enums.ts.
//
// True also for a kept snapshot that is `superseded`: hera holds a later
// snapshot of the item, which this build could not read, so the one the page
// holds is not understood to be the item as it stands, and must not be
// answered from.
export function hasUnknownValues(item: Item): boolean {
  if (item.superseded) return true;
  if (!isKnown(KNOWN.itemKind, item.kind) || !isKnown(KNOWN.itemSource, item.source) || !isKnown(KNOWN.itemState, item.state)
    || !isKnown(KNOWN.riskLevel, item.risk.level) || !isKnown(KNOWN.itemShape, item.shape)) return true;
  if (outside(KNOWN.select, item.select) || outside(KNOWN.optionsVia, item.options_via ?? null)) return true;
  if (outside(KNOWN.streamRun, item.stream) || outside(KNOWN.contextFormat, item.context_format) || outside(KNOWN.noticeAction, item.notice_action)
    || outside(KNOWN.askerTool, item.asker.tool) || outside(KNOWN.blockingHow, item.blocking.how)
    || outside(KNOWN.timeSensitiveHow, item.time_sensitive.how)) return true;
  if (item.chat !== null && (!isKnown(KNOWN.chatRoute, item.chat.route) || !isKnown(KNOWN.chatTurn, item.chat.turn))) return true;
  if (item.answer !== null && (!isKnown(KNOWN.answerBy, item.answer.by) || !isKnown(KNOWN.receiptState, item.answer.receipt.state)
    || outside(KNOWN.answerVia, item.answer.via) || outside(KNOWN.answerPath, item.answer.path))) return true;
  const escapes = item.escapes;
  return goesOutside(escapes.reply, REPLY_VIAS) || goesOutside(escapes.chat, CHAT_VIAS)
    || goesOutside(escapes.more, MORE_AND_DROP_VIAS) || goesOutside(escapes.drop, MORE_AND_DROP_VIAS);
}

// The form a stored or pushed copy of a Positron item takes (C1.6): withheld
// is true and the text set is gone. That set is asker.title, ask, context,
// options (null, not []), default, command, risk.rule, risk.context_word,
// native.location, answer.text, answer.condition, chat.live_line,
// chat.quick_replies ([]) and form.questions (null: every question's words,
// its options, its context and the answer kept for it; A7 of the forms'
// design). The ids, the hashes and every field that is not
// words stay, among them risk.level, state, stream, the marks, the
// fingerprint, the digest and the tag. The result is a copy that shares
// nothing with `item`, which is left as it was.
export function withheldForm(item: Item): Item {
  const copy = structuredClone(item);
  copy.withheld = true;
  copy.asker.title = null;
  copy.ask = null;
  copy.context = null;
  copy.options = null;
  delete copy.options_via;
  delete copy.direct;
  copy.default = null;
  copy.command = null;
  copy.risk.rule = null;
  copy.risk.context_word = null;
  copy.native.location = null;
  if (copy.answer !== null) {
    copy.answer.text = null;
    copy.answer.condition = null;
  }
  if (copy.chat !== null) {
    copy.chat.live_line = null;
    copy.chat.quick_replies = [];
  }
  if (copy.form !== null) copy.form.questions = null;
  return copy;
}

// The form in which a list keeps an item it was handed and did not fetch
// whole for John to read: a Positron item that came with its text, in its
// withheld form, as a copy; any other, as it is. hera serves a Positron
// item withheld wherever it serves a list, so this changes nothing of what
// she sends today: it is the client's own side of C1.6, failing closed.
export function keptForm(item: Item): Item {
  return item.positron && !item.withheld ? withheldForm(item) : item;
}

// True when the id is a chat's, chat:<session> (C0.5).
export function isChatId(id: string): boolean {
  return id.startsWith("chat:");
}
