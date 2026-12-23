// The calls of C3.1 that the client makes, one constructor for each: what goes
// to hera, which key id signs it, whether the journal records an id of its own
// first, and how its answer is read.
//
// An id goes into a path or a query as it is, every id alphabet of C0.5 being
// legal there, but only once it has passed the test of its form (ids.ts). An
// item's id, a chat's, a message's, a hold's and a tag come from hera's
// answers, from a link and from the address bar, and nothing a session wrote
// may reach a request's target unchecked: one out of form is refused here
// with a RangeError, whose message holds nothing of it, before anything is
// built. So is a session's id, which goes in a body and names where hera
// opens a chat, and the id of the message shown, which a body carries (the
// chat calls, below); and so are a session's id and a steward's name in the
// path or the query of a call of the fleet (the fleet's calls), and a
// steward's name and a decision in the path of the decision's undo (the
// history's calls), and the commit that an approval names in its body (the
// router review's calls). The client proves each target again before it
// sends it (client.ts). Web push's four calls, last, name no id of hera's:
// each is of the signing device's own subscription.
//
// A write that is no answer and no message names an id of its own all the
// same, `write_id` (C3.1; John's decision J54): a lowercase UUID v4 that
// this file makes for each call it builds, in the body or, for a DELETE,
// in the query, and that the journal records before the call is signed, as
// it does an answer's and a message's id. hera keeps it in the audit, and
// the device holds every write recorded in its name to its journal (the
// design, 5.5; security/journal.ts). An id is spent by its first record:
// hera refuses a write under one that a record of this device's names
// already, a refusal's among them, since a sync serves those ids to whoever
// holds the device's key (C3.1). So a call built here is sent once, and a
// write tried again is built again, under a new id, which is what every
// caller's `() => Endpoint` does. There are sixteen: More, Drop, Mark
// read with Not a question and Mark unread, the batch, the Undo of a hold,
// Done for now, Digest, a decision's undo, the router's approval, web
// push's subscription put, its removal and its test, and a chat opened
// without a hold, from an item and by its session: it
// types nothing and is not held, but hera records it in the device's name,
// and a record that names no id is one the journal cannot be asked about.
//
// The digest that a body carries is the one the page computed from what it
// showed (the design, 7.6). Its key on the wire is spelt in this file alone,
// by the types of the bodies and by the functions that build them from a
// digest handed in, so that no other file needs the name (the scan
// `digest-read`).
import type { QueryItem } from "../crypto/query";
import { decodeMessagesPage } from "../wire/chat";
import type { MessagesPage } from "../wire/chat";
import { decodeFleetSnapshot, decodePane, decodeSessionDetail, decodeSessionFlag, decodeSessionsRead, decodeStewardDetail } from "../wire/fleet";
import type { FleetSnapshot, PaneResponse, SessionDetail, SessionFlag, SessionsRead, StewardDetail } from "../wire/fleet";
import { decodeHistory } from "../wire/history";
import type { HistoryResponse } from "../wire/history";
import { isAgentMessageId, isCommit, isDecision, isItemId, isSessionId, isStewardName, isTag, isUuid, newUuid } from "../wire/ids";
import { isChatId } from "../wire/item";
import type { JsonObject, JsonValue, ParseOptions } from "../wire/json";
import { decodePushState } from "../wire/push";
import type { PushState } from "../wire/push";
import { decodeGatewaySettings } from "../wire/settings";
import type { GatewaySettings } from "../wire/settings";
import { decodeOpenItems, decodePairAccepted } from "../wire/responses";
import type { OpenItemsResponse, PairAccepted } from "../wire/responses";
import { decodeRouterApproved, decodeRouterReview } from "../wire/review";
import type { RouterApproved, RouterReview } from "../wire/review";
import { decodeSyncResponse } from "../wire/sync";
import type { SyncResponse } from "../wire/sync";
import { decodeChatOpened, decodeHoldAccepted, decodeHoldCancelled, decodeItemResponse, decodeItemsResponse, decodeRedelivered } from "../wire/writes";
import type { ChatOpened, HoldAccepted, HoldCancelled, ItemResponse, ItemsResponse, Redelivered } from "../wire/writes";

// The key id a call signs under (C4.4). A web device has one key, so this
// names no key, only the id: `sig` is <device>.sig, every call but a pairing;
// `pairing` is pair:<the key's point>, which hera verifies before the device
// has an id.
export type SignWith = "sig" | "pairing";

// One call of C3: `R` is what its answer reads as.
export interface Endpoint<R> {
  method: "GET" | "POST" | "PUT" | "DELETE";
  // The path as sent and signed.
  path: string;
  // The query's items in order, which encodeQuery turns into the query that is sent and signed.
  query: readonly QueryItem[];
  // The body, sent as its canonical JSON (C5.2); null for a call that sends none.
  body: JsonValue | null;
  signWith: SignWith;
  // The id of its own under which the device signs this call, and what it
  // names (C0.5): an answer's, a message's, or that of a write which is
  // neither (C3.1's `write_id`). The client records it in the journal before
  // it signs, so that the audit never shows one of the device's own writes
  // as a stranger's (the design, 5.5).
  journal: { id: string; kind: "answer" | "message" | "write" } | null;
  // Reads the answer's document; it is given null for an empty 2xx body. It
  // throws a DecodeError for a document that is not the call's answer.
  decode: (body: JsonValue | null) => R;
  // True for an answer that is read part by part, a page or a list: its
  // decoder checks each value where it takes it, so a value the wire does not
  // carry costs the part it sits in and never the answer (wire/json.ts). Left
  // out, the answer is one object of the client's own reading, and its whole
  // document is checked before the decoder sees it.
  byParts?: true;
  // How an answer that is checked whole is read where it is not read as
  // every other (ParseOptions of wire/json.ts): the pane's alone names one.
  // Left out, the reader is the strict one.
  parse?: ParseOptions;
}

// The most events one sync page carries, and the default the gateway applies (C2.4).
export const PAGE_LIMIT = 500;

// `GET /v1/sync` (C2.4): the events after the cursor `after`, at most `limit`,
// and the audit records after `auditAfter`. `build` is the bundle id, 64 hex
// (the design, 5.6 row 10); a web device has no profile, so no
// `profile_expires` goes.
export function sync(q: { after: number; auditAfter: number; build: string; limit?: number }): Endpoint<SyncResponse> {
  return {
    method: "GET",
    path: "/v1/sync",
    query: [["after", String(q.after)], ["limit", String(q.limit ?? PAGE_LIMIT)], ["audit_after", String(q.auditAfter)], ["build", q.build]],
    body: null,
    signWith: "sig",
    journal: null,
    decode: (answer) => decodeSyncResponse(answer),
    byParts: true,
  };
}

// `GET /v1/stream?after=` (C2.4): the live stream, which the client opens and
// does not read. The cursor travels in the query, so it is signed.
export function stream(after: number): Endpoint<null> {
  return { method: "GET", path: "/v1/stream", query: [["after", String(after)]], body: null, signWith: "sig", journal: null, decode: () => null };
}

// `GET /v1/items?state=open` (C3.2): the snapshots and the `head` to resume from after a resync (C2.5).
export function openItems(): Endpoint<OpenItemsResponse> {
  return {
    method: "GET",
    path: "/v1/items",
    query: [["state", "open"]],
    body: null,
    signWith: "sig",
    journal: null,
    decode: (answer) => decodeOpenItems(answer),
    byParts: true,
  };
}

// `POST /v1/pair` (C6.2; the design, 5.2 and 5.6 row 8), in the web body's
// form, every key present (C0.2). `code` is the one-time code of the pairing
// link, `sigKey` the new key's point in base64url, `origin` the page's own
// origin, which joins the comparison code, and `bundle` the bundle id. A web
// device declares its key as WebCrypto's and has no roster key, so no guard of
// one; its name is the terminal's to give. The design names no model and no
// system for a browser, and a web device has no rekey.
export function pair(body: { code: string; sigKey: string; origin: string; bundle: string }): Endpoint<PairAccepted> {
  return {
    method: "POST",
    path: "/v1/pair",
    query: [],
    body: {
      code: body.code,
      name: null,
      platform: "web",
      model: null,
      os: null,
      key_storage: "webcrypto",
      roster_guard: "none",
      sig_key: body.sigKey,
      roster_key: null,
      build: { commit: body.bundle, profile_expires_at: null },
      rekey: null,
      origin: body.origin,
    },
    signWith: "pairing",
    journal: null,
    decode: (answer) => decodePairAccepted(answer),
  };
}

// The most ids one read of the rows on screen names (C3.2).
export const IDS_LIMIT = 50;

// The most notices one batch marks read (C3.3).
const BATCH_LIMIT = 200;

// An item's id as it goes into a target: one of C0.5's families, or the call is refused.
function itemIdOf(id: string): string {
  if (!isItemId(id)) throw new RangeError("an item id out of form");
  return id;
}

// `GET /v1/items/{item_id}` (C3.2): the item whole, its context included.
export function readItem(itemId: string): Endpoint<ItemResponse> {
  return {
    method: "GET",
    path: "/v1/items/" + itemIdOf(itemId),
    query: [],
    body: null,
    signWith: "sig",
    journal: null,
    decode: (answer) => decodeItemResponse(answer),
  };
}

// `GET /v1/items?ids=` (C3.2): the rows on screen with their text set, 1 to
// IDS_LIMIT ids joined by commas. Its answer is read part by part, so that a
// row which cannot be read costs no other.
export function readItems(ids: readonly string[]): Endpoint<ItemsResponse> {
  if (ids.length < 1 || ids.length > IDS_LIMIT) throw new RangeError("1 to " + IDS_LIMIT + " ids are read at once");
  return {
    method: "GET",
    path: "/v1/items",
    query: [["ids", ids.map(itemIdOf).join(",")]],
    body: null,
    signWith: "sig",
    journal: null,
    decode: (answer) => decodeItemsResponse(answer),
    byParts: true,
  };
}

// `GET /v1/items?tag=` (C3.2; the design, 5.6 row 17): the snapshot of the
// item that a notification's tag names, 16 lowercase hex digits (C7.1).
export function readItemByTag(tag: string): Endpoint<ItemResponse> {
  if (!isTag(tag)) throw new RangeError("a tag out of form");
  return {
    method: "GET",
    path: "/v1/items",
    query: [["tag", tag]],
    body: null,
    signWith: "sig",
    journal: null,
    decode: (answer) => decodeItemResponse(answer),
  };
}

// How an answer was given (C3.3): on the item screen or an answer bar, by a swipe, or by a key.
export type AnswerPath = "screen" | "swipe" | "keyboard";

// What an answer says beside its digest (C3.3).
export interface AnswerParts {
  // A new lowercase UUID v4, under which the answer is bound and replayed (C3.1).
  answer_id: string;
  // An enabled option's key; for an answer of several options (`choices`), the key that the flow says and carries it by, their keys
  // joined (core/item/several.ts), which the body does not send.
  choice: string;
  // The keys of the options he checked, ascending in the options' order, at least one and none twice, for an answer to a question
  // that takes several (CC-179; J202). Left out of every other answer, whose body is then as it ever was.
  choices?: readonly string[];
  // A steward question's one line, which may only narrow the option; null anywhere else.
  condition: string | null;
  // When John gave it, a timestamp of C0.3.
  given_at: string;
  // The hold, 0 to 10,000 (C3.1).
  hold_ms: number;
  // True when the answer waited offline.
  outbox: boolean;
  path: AnswerPath;
}

// The body of `POST /v1/items/{item_id}/answer` (C3.3), every key present (C0.2). An answer of several options names them in
// `choices`, and its `choice` is null (CC-179); every other answer has its option's key in `choice` and no `choices` at all, as before
// hera took an answer of several.
export interface AnswerBody extends Omit<AnswerParts, "choice" | "choices"> {
  choice: string | null;
  choices?: string[];
  display_digest: string;
}

// What the one write of a form's answers says beside its digests (C3.3, C8.30; the forms' design, A3): an answer's id,
// time, hold and path, and the answers, one for each question from the form's step to its last, each an option's key
// (`choice`), the keys of the options checked (`choices`) or his words (`text`), and exactly one of them.
import type { DirectForm } from "../wire/direct";

export interface FormParts {
  direct?: DirectForm;
  answer_id: string;
  given_at: string;
  hold_ms: number;
  // How his answer that sends the form was given (J255): `screen` for a press, on the form's screen or on its row in the list;
  // `keyboard` for a key there, a digit, the boxes' send key or Return in the field of his words, and a key sends a routine
  // form alone (S6.7). No swipe sends a form.
  path: "screen" | "keyboard";
  // The question the answers begin at, from 1: the form's step.
  from: number;
  answers: readonly ({ choice: string } | { choices: readonly string[] } | { text: string })[];
}

// The body of `POST /v1/items/{item_id}/answer` for a form answered whole (C8.30): an answer's body with, in the place
// of its `choice` or `choices`, a `form`. `choice` and `condition` are null and `outbox` false, since such a write never
// waits offline, and there is no `choices` key at all.
export interface FormAnswerBody extends Omit<AnswerBody, "choice" | "choices" | "condition" | "outbox" | "path"> {
  choice: null;
  condition: null;
  outbox: false;
  path: "screen" | "keyboard";
  form: DirectForm | { from: number; digest: string; answers: ({ choice: string } | { choices: string[] } | { text: string })[] };
}

// What a Reply says beside its digest (C3.3).
export interface ReplyParts {
  // A new lowercase UUID v4, of the id space of the device's messages (C3.1).
  message_id: string;
  // John's one line, as he wrote it.
  text: string;
  hold_ms: number;
}

// The body of `POST /v1/items/{item_id}/reply` (C3.3).
export interface ReplyBody extends ReplyParts {
  display_digest: string;
}

// What a held Chat says beside its digest (C3.3).
export interface HeldChatParts {
  message_id: string;
  // Null for a Chat on a menu; for No, then chat, what the agent should do differently.
  text: string | null;
  // True for a text John confirmed as a command of the session's composer (C3.4); false with no text.
  as_command: boolean;
  hold_ms: number;
}

// The body of `POST /v1/items/{item_id}/chat` where it types into the session (C3.3).
export interface HeldChatBody extends HeldChatParts {
  display_digest: string;
}

// The body of `POST /v1/presence` (CC-16): a touch while in front, or the leaving of the foreground with no touch.
export interface PresenceBody {
  foreground: boolean;
  touched_at: string | null;
}

// An answer's body: `parts`, and `digest`, the digest of the version John
// answered. It holds the keys its call names and no other, whatever else the
// object handed in holds.
export function answerBody(parts: AnswerParts, digest: string): AnswerBody {
  return {
    answer_id: parts.answer_id,
    ...(parts.choices === undefined ? { choice: parts.choice } : { choice: null, choices: [...parts.choices] }),
    condition: parts.condition,
    display_digest: digest,
    given_at: parts.given_at,
    hold_ms: parts.hold_ms,
    outbox: parts.outbox,
    path: parts.path,
  };
}

// The body of a form's one write: `parts`, `digest`, the digest of the version he answered, as an answer's body has it,
// and `formDigest`, the digest of every question of the form as the page drew them (digest.ts, `formDigestDocument`).
// Each answer holds its one key and no other, whatever else the object handed in holds.
export function formAnswerBody(parts: FormParts, digest: string, formDigest: string): FormAnswerBody {
  const { answer_id, given_at, hold_ms, path } = parts;
  return {
    ...answerBody({ answer_id, given_at, hold_ms, path, choice: "", condition: null, outbox: false }, digest),
    choice: null,
    condition: null,
    outbox: false,
    path,
    form: parts.direct ?? { from: parts.from, digest: formDigest,
      answers: parts.answers.map((answer) => ("text" in answer ? { text: answer.text } : "choices" in answer ? { choices: [...answer.choices] } : { choice: answer.choice })) },
  };
}

// A Reply's body, likewise.
export function replyBody(parts: ReplyParts, digest: string): ReplyBody {
  return { message_id: parts.message_id, text: parts.text, display_digest: digest, hold_ms: parts.hold_ms };
}

// A held Chat's body, likewise.
export function heldChatBody(parts: HeldChatParts, digest: string): HeldChatBody {
  return { message_id: parts.message_id, display_digest: digest, text: parts.text, as_command: parts.as_command, hold_ms: parts.hold_ms };
}

// What the journal records for a write that signs under an id of its own:
// `journalId` as `kind`, where it is `bodyId`, the id the body carries. Any
// other is refused before the call is built, so that nothing is journalled
// and nothing sent: the journal's row must be the id hera records (the one
// door for a signed request, net/client.ts), or John's own answer would be
// held to a row that names another id and read as a stranger's.
function journalOf(journalId: string, bodyId: string, kind: "answer" | "message"): { id: string; kind: "answer" | "message" } {
  if (journalId !== bodyId) throw new RangeError("a journal id that is not the body's");
  return { id: journalId, kind };
}

// The id of a write that is no answer and no message (C3.1's `write_id`): a
// lowercase UUID v4, or the call is refused. Each constructor of such a call
// makes a new one unless it is handed one, and an id handed in is one call's
// alone: hera refuses the second write under it.
function writeIdOf(id: string): string {
  if (!isUuid(id)) throw new RangeError("a write id out of form");
  return id;
}

// What the journal records for such a write: its own id, as a write's.
function writeJournal(writeId: string): { id: string; kind: "write" } {
  return { id: writeIdOf(writeId), kind: "write" };
}

// The body of such a write: `body`, the keys its call names, and its id
// under `write_id`. The journal's entry is made from the same id
// (writeJournal), so the row the journal keeps is the id hera records.
function written(body: JsonObject, writeId: string): JsonObject {
  return { ...body, write_id: writeIdOf(writeId) };
}

// A held write (C3.1): `POST` to `path` with `body`, whose 202 says where
// the hold ends. `journal` is the id of its own the call signs under, which
// every held write has.
function held(path: string, body: JsonValue, journal: Endpoint<HoldAccepted>["journal"]): Endpoint<HoldAccepted> {
  return {
    method: "POST",
    path,
    query: [],
    body,
    signWith: "sig",
    journal,
    decode: (answer) => decodeHoldAccepted(answer),
  };
}

// A held write of an item (C3.1): `POST /v1/items/{item_id}/<verb>` with
// `body`.
function heldWrite(itemId: string, verb: string, body: JsonValue, journal: Endpoint<HoldAccepted>["journal"]): Endpoint<HoldAccepted> {
  return held("/v1/items/" + itemIdOf(itemId) + "/" + verb, body, journal);
}

// `POST /v1/items/{item_id}/answer` (C3.3). The body goes whole, as it was
// built, and `journalId` is its answer id, handed in beside it and refused
// where it differs. A form's one write goes by the same call (C8.30).
export function answer(itemId: string, body: AnswerBody | FormAnswerBody, journalId: string): Endpoint<HoldAccepted> {
  return heldWrite(itemId, "answer", { ...body }, journalOf(journalId, body.answer_id, "answer"));
}

// `POST /v1/items/{item_id}/reply` (C3.3): John's own line in answer to a
// card. `journalId` is the body's message id, handed in beside it and
// refused where it differs.
export function reply(itemId: string, body: ReplyBody, journalId: string): Endpoint<HoldAccepted> {
  return heldWrite(itemId, "reply", { ...body }, journalOf(journalId, body.message_id, "message"));
}

// `POST /v1/items/{item_id}/chat` where it types into the session's menu or
// dialog (C3.3), so a held write: Chat on a menu, and No, then chat.
// `journalId` is the body's message id, handed in beside it and refused
// where it differs.
export function heldChat(itemId: string, body: HeldChatBody, journalId: string): Endpoint<HoldAccepted> {
  return heldWrite(itemId, "chat", { ...body }, journalOf(journalId, body.message_id, "message"));
}

// `POST /v1/items/{item_id}/chat` where it types nothing (C3.3): the body
// that names no message says which form of the call the page showed, and the
// answer is a 200 that names the chat. Its one key is its own `writeId`
// (C3.1), under which hera records the opening.
export function openChat(itemId: string, writeId: string = newUuid()): Endpoint<ChatOpened> {
  return {
    method: "POST",
    path: "/v1/items/" + itemIdOf(itemId) + "/chat",
    query: [],
    body: written({}, writeId),
    signWith: "sig",
    journal: writeJournal(writeId),
    decode: (answer) => decodeChatOpened(answer),
  };
}

// `POST /v1/items/{notice_id}/redeliver` and `.../reanswer` (C8.21; J90):
// the two acts of the notice of an answer that was not delivered, each
// John's own. `redeliver` has hera keep the same answer and try it again;
// `reanswer` opens the question again, to be answered differently. Neither
// types anything by itself, so neither is held: the body is the write's own
// `writeId` and nothing else (C3.1), and the answer is a 200 that names the
// question and the state the act left it in.
export function redeliver(noticeId: string, act: "redeliver" | "reanswer", writeId: string = newUuid()): Endpoint<Redelivered> {
  return {
    method: "POST",
    path: "/v1/items/" + itemIdOf(noticeId) + "/" + act,
    query: [],
    body: written({}, writeId),
    signWith: "sig",
    journal: writeJournal(writeId),
    decode: (answer) => decodeRedelivered(answer),
  };
}

// `POST /v1/items/{item_id}/more` (C3.3): a steward question's More, under
// its own `writeId` (C3.1).
export function more(itemId: string, holdMs: number, writeId: string = newUuid()): Endpoint<HoldAccepted> {
  return heldWrite(itemId, "more", written({ hold_ms: holdMs }, writeId), writeJournal(writeId));
}

// `POST /v1/items/{item_id}/drop` (C3.3): a steward question's Drop, which
// John has confirmed, under its own `writeId` (C3.1). `digest` is the digest
// of the version he confirmed it on.
export function drop(itemId: string, digest: string, holdMs: number, writeId: string = newUuid()): Endpoint<HoldAccepted> {
  return heldWrite(itemId, "drop", written({ confirmed: true, display_digest: digest, hold_ms: holdMs }, writeId), writeJournal(writeId));
}

// `POST /v1/items/{item_id}/read` (C3.3): Mark read, with `reason` `read` or
// `noise` (Not a question); or Mark unread, with `read` false and no reason.
// Each goes under its own `writeId` (C3.1).
export function markRead(itemId: string, read: boolean, reason: "read" | "noise" | null, holdMs: number, writeId: string = newUuid()): Endpoint<HoldAccepted> {
  return heldWrite(itemId, "read", written({ read, reason, hold_ms: holdMs }, writeId), writeJournal(writeId));
}

// `POST /v1/items/{item_id}/flag` (C8.31; J272, CC-248): the flag on the
// session that asks the item, whatever the item is, held as Mark read is,
// under its own `writeId`. `givenAt` is when he pressed, by the device's
// clock: hera flags the session from then, so that an answer of his whose
// hold runs still at the press does not clear the flag.
export function flagItem(itemId: string, givenAt: string, holdMs: number, writeId: string = newUuid()): Endpoint<HoldAccepted> {
  return heldWrite(itemId, "flag", written({ given_at: givenAt, hold_ms: holdMs }, writeId), writeJournal(writeId));
}

// `POST /v1/items/read` (C3.3): at most 200 notices marked read under one
// hold, with one undo, and under one `writeId` (C3.1).
export function markReadBatch(ids: readonly string[], holdMs: number, writeId: string = newUuid()): Endpoint<HoldAccepted> {
  if (ids.length > BATCH_LIMIT) throw new RangeError("at most " + BATCH_LIMIT + " ids are marked read at once");
  return held("/v1/items/read", written({ ids: [...ids], hold_ms: holdMs }, writeId), writeJournal(writeId));
}

// `DELETE /v1/holds/{hold_id}?write_id=` (C3.3): Undo, within the hold. The
// hold's id is the 202's, a lowercase UUID v4. The call sends no body, so
// the Undo's own `writeId` (C3.1) goes in its query, and is signed there.
export function cancelHold(holdId: string, writeId: string = newUuid()): Endpoint<HoldCancelled> {
  if (!isUuid(holdId)) throw new RangeError("a hold id out of form");
  const journal = writeJournal(writeId);
  return {
    method: "DELETE",
    path: "/v1/holds/" + holdId,
    query: [["write_id", journal.id]],
    body: null,
    signWith: "sig",
    journal,
    decode: (answer) => decodeHoldCancelled(answer),
  };
}

// `POST /v1/presence` (CC-16), which hera answers with an empty 204.
export function presence(body: PresenceBody): Endpoint<null> {
  return { method: "POST", path: "/v1/presence", query: [], body: { ...body }, signWith: "sig", journal: null, decode: () => null };
}

// The chat calls (C3.2's page of messages, C3.4).

// The body of `POST /v1/chats/{chat_id}/messages` (C3.4), every key present
// (C0.2), and none of them optional: an object without `shown_message_id` is
// no body of a message (the design, 7.7 point 5).
export interface MessageBody {
  // A new lowercase UUID v4, or the id a message kept that may have reached hera (C3.1).
  message_id: string;
  // John's text, 1 to 4,000 characters, as he wrote it.
  text: string;
  // True for a text that starts with ! or / once John has confirmed it as a command (C3.4).
  as_command: boolean;
  // The control a message to a steward asks for, once John has confirmed its effect (C8.6); else null.
  confirm: string | null;
  hold_ms: number;
  // The id of the newest agent message the chat's list showed at the tap that
  // sends, m- and a seq; null when it listed none. It is taken at the tap and
  // kept with the message, and every transmission carries the tap's value
  // (the design, 7.7). Hera reads a missing key as an old build's and names
  // its own newest message, which may be one that came after the tap (C3.4),
  // so the key is always sent.
  shown_message_id: string | null;
  // True for a message that parks its chat as hera takes it (C3.4, CC-180):
  // the chat is put down as Done for now puts one down, in the accepting
  // transaction, so that no row of it stands in the stream on any device
  // while the session works; its reply brings it back once, and so does a
  // delivery that did not reach the session. A press on a link of the
  // fleet's summary sends it (`InboxSession.quickSay`, J198); a message
  // from a chat's own composer, and an outbox's, say false.
  park: boolean;
}

// The body of `POST /v1/chats/{chat_id}/messages/{message_id}/resend` (C3.4;
// CC-20, CC-74), likewise with no optional key.
export interface ResendBody {
  // A new lowercase UUID v4, which becomes the new message's id.
  resend_id: string;
  hold_ms: number;
  // The newest agent message the list showed at the tap of Send again, never what the original was sent under; null for none.
  shown_message_id: string | null;
}

// The most messages one page carries (C3.2), and what a page asks for unless its caller says otherwise.
export const MESSAGES_LIMIT = 200;

// A chat's id as it goes into a target: chat:<session> of C0.5, or the call
// is refused. An item of kind chat whose id is of another family has no chat
// call (C3.3).
function chatIdOf(id: string): string {
  if (!isItemId(id) || !isChatId(id)) throw new RangeError("a chat id out of form");
  return id;
}

// The message shown as a body carries it: null, or an agent message's id
// (C2.2). Anything else is refused, a value that is no string and a key that
// is not there among them: a body is never sent without the key, and never
// with a null that no tap gave it.
function shownOf(shown: string | null): string | null {
  if (shown !== null && (typeof shown !== "string" || !isAgentMessageId(shown))) throw new RangeError("a shown message id out of form");
  return shown;
}

// A session's id as it goes into a body, a path or a query: agent-deck's id
// of C0.5, or the call is refused.
function sessionIdOf(id: string): string {
  if (!isSessionId(id)) throw new RangeError("a session id out of form");
  return id;
}

// `POST /v1/chats` (C3.4): the chat of an agent-deck session, opened or made
// now. It types nothing, so it is not held, and the answer is a 200 that
// names the chat. It goes under its own `writeId` (C3.1), under which hera
// records the opening.
export function startChat(sessionId: string, writeId: string = newUuid()): Endpoint<ChatOpened> {
  return {
    method: "POST",
    path: "/v1/chats",
    query: [],
    body: written({ session: sessionIdOf(sessionId) }, writeId),
    signWith: "sig",
    journal: writeJournal(writeId),
    decode: (answer) => decodeChatOpened(answer),
  };
}

// `GET /v1/chats/{chat_id}/messages` (C3.2): a page of the chat's messages,
// newest first, at most `limit`; with `before`, the seq of one of the chat's
// messages as the page read it, those placed before that message. Its answer
// is read part by part, so that a message which cannot be read costs no
// other.
export function chatMessages(chatId: string, before: number | null, limit: number = MESSAGES_LIMIT): Endpoint<MessagesPage> {
  const query: QueryItem[] = before === null ? [] : [["before", String(before)]];
  query.push(["limit", String(limit)]);
  return {
    method: "GET",
    path: "/v1/chats/" + chatIdOf(chatId) + "/messages",
    query,
    body: null,
    signWith: "sig",
    journal: null,
    decode: (answer) => decodeMessagesPage(answer),
    byParts: true,
  };
}

// A held write of a chat (C3.1): `POST /v1/chats/{chat_id}/<rest>` with
// `body`.
function heldChatWrite(chatId: string, rest: string, body: JsonValue, journal: Endpoint<HoldAccepted>["journal"]): Endpoint<HoldAccepted> {
  return held("/v1/chats/" + chatIdOf(chatId) + "/" + rest, body, journal);
}

// `POST /v1/chats/{chat_id}/messages` (C3.4): John's message in a chat.
// `journalId` is the body's message id, handed in beside it and refused
// where it differs. What goes is the keys the call names and no other, the
// message shown always among them.
export function postMessage(chatId: string, body: MessageBody, journalId: string): Endpoint<HoldAccepted> {
  const sent: MessageBody = {
    message_id: body.message_id,
    text: body.text,
    as_command: body.as_command,
    confirm: body.confirm,
    hold_ms: body.hold_ms,
    shown_message_id: shownOf(body.shown_message_id),
    park: body.park,
  };
  return heldChatWrite(chatId, "messages", { ...sent }, journalOf(journalId, sent.message_id, "message"));
}

// `POST /v1/chats/{chat_id}/messages/{message_id}/resend` (C3.4): Send again,
// of a message of John's own, whose id is a lowercase UUID v4; an agent's
// message is never sent again. `journalId` is the body's resend id, handed
// in beside it and refused where it differs, which becomes the new message's
// id and is journalled as a message's.
export function resendMessage(chatId: string, messageId: string, body: ResendBody, journalId: string): Endpoint<HoldAccepted> {
  if (!isUuid(messageId)) throw new RangeError("a message id out of form");
  const sent: ResendBody = { resend_id: body.resend_id, hold_ms: body.hold_ms, shown_message_id: shownOf(body.shown_message_id) };
  return heldChatWrite(chatId, "messages/" + messageId + "/resend", { ...sent }, journalOf(journalId, sent.resend_id, "message"));
}

// `POST /v1/chats/{chat_id}/done` (C3.4): Done for now, which types nothing
// into the session, under its own `writeId` (C3.1).
export function chatDone(chatId: string, holdMs: number, writeId: string = newUuid()): Endpoint<HoldAccepted> {
  return heldChatWrite(chatId, "done", written({ hold_ms: holdMs }, writeId), writeJournal(writeId));
}

// The fleet's calls (C3.2's snapshot, on-screen read and pane; C3.4's Digest;
// C3.7's two details). The chat that the Fleet opens with a session is
// startChat, above.

// The most sessions one read of the rows on screen names (C3.7; CC-53).
export const SESSIONS_LIMIT = 50;

// A steward's name as it goes into a path: a steward conductor's of C0.5, or
// the call is refused.
function stewardNameOf(name: string): string {
  if (!isStewardName(name)) throw new RangeError("a steward name out of form");
  return name;
}

// `GET /v1/fleet` (C3.2, C3.7; CC-22): the dashboard's snapshot. Its answer
// is read part by part, so that a Host, a Session, a Conductor or a Topic
// which cannot be read costs no other.
export function fleet(): Endpoint<FleetSnapshot> {
  return {
    method: "GET",
    path: "/v1/fleet",
    query: [],
    body: null,
    signWith: "sig",
    journal: null,
    decode: (answer) => decodeFleetSnapshot(answer),
    byParts: true,
  };
}

// `GET /v1/sessions?ids=` (C3.7; CC-53): the said line and the doing line of
// the rows on screen, 1 to SESSIONS_LIMIT session ids joined by commas, in
// the order given. Its answer is read part by part, so that a row which
// cannot be read costs no other.
export function sessionsRead(ids: readonly string[]): Endpoint<SessionsRead> {
  if (ids.length < 1 || ids.length > SESSIONS_LIMIT) throw new RangeError("1 to " + SESSIONS_LIMIT + " sessions are read at once");
  return {
    method: "GET",
    path: "/v1/sessions",
    query: [["ids", ids.map(sessionIdOf).join(",")]],
    body: null,
    signWith: "sig",
    journal: null,
    decode: (answer) => decodeSessionsRead(answer),
    byParts: true,
  };
}

// `GET /v1/sessions/{session_id}` (C3.7; CC-54): a session's detail, its row
// with its said line, its doing line and its whole last response. It is
// about one session, so its whole document is checked.
export function sessionDetail(sessionId: string): Endpoint<SessionDetail> {
  return {
    method: "GET",
    path: "/v1/sessions/" + sessionIdOf(sessionId),
    query: [],
    body: null,
    signWith: "sig",
    journal: null,
    decode: (answer) => decodeSessionDetail(answer),
  };
}

// `POST /v1/sessions/{session_id}/flag` (C8.31; J272, CC-248): the toggle of
// the session's own screen, which sets its flag or takes it off. It is not
// held, and the toggle itself takes it back; hera answers 200 with since when
// the session is flagged, null once it is not. It goes under its own
// `writeId` (C3.1).
export function flagSession(sessionId: string, flagged: boolean, writeId: string = newUuid()): Endpoint<SessionFlag> {
  return {
    method: "POST",
    path: "/v1/sessions/" + sessionIdOf(sessionId) + "/flag",
    query: [],
    body: written({ flagged }, writeId),
    signWith: "sig",
    journal: writeJournal(writeId),
    decode: (answer) => decodeSessionFlag(answer),
  };
}

// `GET /v1/stewards/{name}` (C3.7; CC-55): a steward's detail, its Conductor,
// its members and its newest decisions; with `digest`, the query `digest=1`,
// which alone has hera read DIGEST.md, and no query otherwise, hera taking
// no other. Its answer is read part by part, so that a member or a decision
// which cannot be read costs no other.
export function stewardDetail(name: string, digest: boolean): Endpoint<StewardDetail> {
  return {
    method: "GET",
    path: "/v1/stewards/" + stewardNameOf(name),
    query: digest ? [["digest", "1"]] : [],
    body: null,
    signWith: "sig",
    journal: null,
    decode: (answer) => decodeStewardDetail(answer),
    byParts: true,
  };
}

// `GET /v1/sessions/{session_id}/pane` (C3.2): the session's pane as hera
// captured it, masked and read-only. Its text is one value, so its whole
// document is checked; and it is whatever a terminal held, so this one
// answer is read with each lone surrogate of a string as U+FFFD (W7's Task
// 26): a pane that holds one is drawn with the mark, where the strict
// reader refused it at every poll.
export function pane(sessionId: string): Endpoint<PaneResponse> {
  return {
    method: "GET",
    path: "/v1/sessions/" + sessionIdOf(sessionId) + "/pane",
    query: [],
    body: null,
    signWith: "sig",
    journal: null,
    decode: (answer) => decodePane(answer),
    parse: { loneSurrogates: "replace" },
  };
}

// `POST /v1/stewards/{name}/digest` (C3.4): Digest, which has hera type
// `digest` into the steward's session once the hold ends. A held write, whose
// 202 says where the hold ends; it names no answer and no message, so it
// signs under its own `writeId` (C3.1).
export function typeDigest(name: string, holdMs: number, writeId: string = newUuid()): Endpoint<HoldAccepted> {
  return held("/v1/stewards/" + stewardNameOf(name) + "/digest", written({ hold_ms: holdMs }, writeId), writeJournal(writeId));
}

// The history's calls (C3.2's page of the history and its search; C3.4's
// undo of a steward's decision).

// The most items one page of the history carries (C3.2).
const HISTORY_LIMIT = 200;

// `GET /v1/history` (C3.2): a page of the items out of the stream, newest
// first, and with `q` those that hera finds for it. The query names `since`,
// `q`, `limit` and `cursor` in that order, each only when it is given: with
// no `since` the page reaches back to the oldest item hera keeps, with no
// `limit` hera gives its own, and `cursor` is the `next_cursor` of the page
// before. `q` is what John typed, which goes nowhere but into this query,
// encoded there byte by byte (crypto/query.ts). Its answer is read part by
// part, so that an item which cannot be read costs no other.
export function history(q: { since?: string; q?: string; limit?: number; cursor?: string }): Endpoint<HistoryResponse> {
  if (q.limit !== undefined && !(Number.isInteger(q.limit) && q.limit >= 1 && q.limit <= HISTORY_LIMIT))
    throw new RangeError("1 to " + HISTORY_LIMIT + " items are read at once");
  const query: QueryItem[] = [];
  if (q.since !== undefined) query.push(["since", q.since]);
  if (q.q !== undefined) query.push(["q", q.q]);
  if (q.limit !== undefined) query.push(["limit", String(q.limit)]);
  if (q.cursor !== undefined) query.push(["cursor", q.cursor]);
  return {
    method: "GET",
    path: "/v1/history",
    query,
    body: null,
    signWith: "sig",
    journal: null,
    decode: (answer) => decodeHistory(answer),
    byParts: true,
  };
}

// `POST /v1/decisions/{steward}/{decision}/undo` (C3.4): the undo of a
// steward's decision, which John has confirmed, and which has hera type
// `D-n undo` into the steward's session once the hold ends. A held write,
// whose 202 says where the hold ends; it names no answer and no message, so
// it signs under its own `writeId` (C3.1). The decision is C0.5's, D- and
// its number, or the call is refused.
export function undoDecision(steward: string, decision: string, holdMs: number, writeId: string = newUuid()): Endpoint<HoldAccepted> {
  if (!isDecision(decision)) throw new RangeError("a decision out of form");
  return held("/v1/decisions/" + stewardNameOf(steward) + "/" + decision + "/undo", written({ confirmed: true, hold_ms: holdMs }, writeId), writeJournal(writeId));
}

// The router review's calls (C3.2's review, C3.5's approval; S12.1).

// `GET /v1/router` (C3.2): what changed in the conductor's repository since
// the copy of the router that John approved, the commits and the copy's
// files with their diffs. A review decides what may be approved, so it is
// one answer, and its whole document is checked.
export function routerReview(): Endpoint<RouterReview> {
  return {
    method: "GET",
    path: "/v1/router",
    query: [],
    body: null,
    signWith: "sig",
    journal: null,
    decode: (answer) => decodeRouterReview(answer),
  };
}

// `POST /v1/router/approve` (C3.5): the approval of `commit`, the head of
// the review that hera served, which John has confirmed. It is not held:
// hera answers 200 once the copy is taken. It names no answer and no
// message, so it signs under its own `writeId` (C3.1): an approval made in
// this device's name that it did not sign is how a copied key would show
// (the design, 5.5). The commit is C0.5's, 40 lowercase hex digits, or the
// call is refused.
export function approveRouter(commit: string, writeId: string = newUuid()): Endpoint<RouterApproved> {
  if (!isCommit(commit)) throw new RangeError("a commit out of form");
  return {
    method: "POST",
    path: "/v1/router/approve",
    query: [],
    body: written({ commit }, writeId),
    signWith: "sig",
    journal: writeJournal(writeId),
    decode: (answer) => decodeRouterApproved(answer),
  };
}

// Web push's calls (C7.10; the design, 10.2), each of the signing device's
// own subscription and of no other's. None names an answer or a message: the
// read signs under no id of its own, and each of the three writes under its
// own `writeId` (C3.1).

// `GET /v1/push`: the key a browser subscribes under, and what hera holds
// of this device's subscription. One answer, whose whole document is
// checked. While web push is not configured hera refuses it, 409 `push_off`.
export function pushState(): Endpoint<PushState> {
  return { method: "GET", path: "/v1/push", query: [], body: null, signWith: "sig", journal: null, decode: (answer) => decodePushState(answer) };
}

// `PUT /v1/push/subscription`: makes the device's subscription, or replaces
// it, and answers with the read's body. The body is flat, the three values
// the browser's subscription gives, each as the browser spelt it: the
// endpoint, and its two keys in base64url. Nothing else the caller holds
// beside them goes. The same subscription put again changes nothing at
// hera, so a page puts its own at each open, each time under a `writeId` of
// its own, which hera records only where the put changed something.
export function putPushSubscription(body: { endpoint: string; p256dh: string; auth: string }, writeId: string = newUuid()): Endpoint<PushState> {
  return {
    method: "PUT",
    path: "/v1/push/subscription",
    query: [],
    body: written({ endpoint: body.endpoint, p256dh: body.p256dh, auth: body.auth }, writeId),
    signWith: "sig",
    journal: writeJournal(writeId),
    decode: (answer) => decodePushState(answer),
  };
}

// `DELETE /v1/push/subscription?write_id=`: removes the device's
// subscription. It sends no body, so its `writeId` goes in its query. hera
// answers 200 whether or not it held one, and its body says nothing the
// status does not, so it is not read.
export function deletePushSubscription(writeId: string = newUuid()): Endpoint<null> {
  const journal = writeJournal(writeId);
  return { method: "DELETE", path: "/v1/push/subscription", query: [["write_id", journal.id]], body: null, signWith: "sig", journal, decode: () => null };
}

// `POST /v1/push/test`: queues the one notification by which the browser
// shows that web push reaches it, at most one a minute. Its body holds its
// `writeId` and nothing else, and its 202's body is not read.
export function pushTest(writeId: string = newUuid()): Endpoint<null> {
  return { method: "POST", path: "/v1/push/test", query: [], body: written({}, writeId), signWith: "sig", journal: writeJournal(writeId), decode: () => null };
}

// The gateway's own settings (wire/settings.ts), which hold for every
// device. Neither call names an answer or a message.

// `GET /v1/settings`: what hera holds of them, for any active device. One
// answer, whose whole document is checked.
export function gatewaySettings(): Endpoint<GatewaySettings> {
  return { method: "GET", path: "/v1/settings", query: [], body: null, signWith: "sig", journal: null, decode: (answer) => decodeGatewaySettings(answer) };
}

// `POST /v1/settings/auto-approve`: turns hera's own approving on or off,
// and answers 200 with the settings as they then stand. It is not held, and
// has no Undo: the switch itself takes it back. It signs under a `writeId`
// of its own, new for each call (C3.1); hera answers 400 `malformed` to a
// body out of form and to an id that was spent.
export function setAutoApprove(enabled: boolean, writeId: string = newUuid()): Endpoint<GatewaySettings> {
  return {
    method: "POST",
    path: "/v1/settings/auto-approve",
    query: [],
    body: written({ enabled }, writeId),
    signWith: "sig",
    journal: writeJournal(writeId),
    decode: (answer) => decodeGatewaySettings(answer),
  };
}

// `POST /v1/settings/auto-approve-protected`: turns Auto-approve's second
// box on or off ("Auto-allow even for risky operations", John's J247 of
// 2026-12-20; CC-222), as `setAutoApprove` turns Auto-approve, with the same
// answer: hera then takes a protected question too, while Auto-approve is on.
export function setAutoApproveProtected(enabled: boolean, writeId: string = newUuid()): Endpoint<GatewaySettings> {
  return {
    method: "POST",
    path: "/v1/settings/auto-approve-protected",
    query: [],
    body: written({ enabled }, writeId),
    signWith: "sig",
    journal: writeJournal(writeId),
    decode: (answer) => decodeGatewaySettings(answer),
  };
}
