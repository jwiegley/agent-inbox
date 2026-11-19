// The calls of C3.1 that the client makes, one constructor for each: what goes
// to hera, which key id signs it, whether the journal records an id of its own
// first, and how its answer is read. The calls of the later plans join this
// file with those plans.
//
// An id goes into a path or a query as it is, every id alphabet of C0.5 being
// legal there, but only once it has passed the test of its form (ids.ts). An
// item's id, a hold's and a tag come from hera's answers, from a link and from
// the address bar, and nothing a session wrote may reach a request's target
// unchecked: one out of form is refused here with a RangeError, whose message
// holds nothing of it, before anything is built. The client proves each
// target again before it sends it (client.ts).
//
// The digest that a body carries is the one the page computed from what it
// showed (the design, 7.6). Its key on the wire is spelt in this file alone,
// by the types of the bodies and by the functions that build them from a
// digest handed in, so that no other file needs the name (the scan
// `digest-read`).
import type { QueryItem } from "../crypto/query";
import { isItemId, isTag, isUuid } from "../wire/ids";
import type { JsonValue } from "../wire/json";
import { decodeOpenItems, decodePairAccepted } from "../wire/responses";
import type { OpenItemsResponse, PairAccepted } from "../wire/responses";
import { decodeSyncResponse } from "../wire/sync";
import type { SyncResponse } from "../wire/sync";
import { decodeChatOpened, decodeHoldAccepted, decodeHoldCancelled, decodeItemResponse, decodeItemsResponse } from "../wire/writes";
import type { ChatOpened, HoldAccepted, HoldCancelled, ItemResponse, ItemsResponse } from "../wire/writes";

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
  // names (C0.5). The client records it in the journal before it signs, so
  // that the audit never shows one of the device's own answers as a
  // stranger's (the design, 5.5).
  journal: { id: string; kind: "answer" | "message" } | null;
  // Reads the answer's document; it is given null for an empty 2xx body. It
  // throws a DecodeError for a document that is not the call's answer.
  decode: (body: JsonValue | null) => R;
  // True for an answer that is read part by part, a page or a list: its
  // decoder checks each value where it takes it, so a value the wire does not
  // carry costs the part it sits in and never the answer (wire/json.ts). Left
  // out, the answer is one object of the client's own reading, and its whole
  // document is checked before the decoder sees it.
  byParts?: true;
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
  // An enabled option's key.
  choice: string;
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

// The body of `POST /v1/items/{item_id}/answer` (C3.3), every key present (C0.2).
export interface AnswerBody extends AnswerParts {
  display_digest: string;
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
    choice: parts.choice,
    condition: parts.condition,
    display_digest: digest,
    given_at: parts.given_at,
    hold_ms: parts.hold_ms,
    outbox: parts.outbox,
    path: parts.path,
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

// A held write of an item (C3.1): `POST /v1/items/{item_id}/<verb>` with
// `body`, whose 202 says where the hold ends. `journal` is the id of its own
// the call signs under, for the three writes that have one.
function heldWrite(itemId: string, verb: string, body: JsonValue, journal: Endpoint<HoldAccepted>["journal"] = null): Endpoint<HoldAccepted> {
  return {
    method: "POST",
    path: "/v1/items/" + itemIdOf(itemId) + "/" + verb,
    query: [],
    body,
    signWith: "sig",
    journal,
    decode: (answer) => decodeHoldAccepted(answer),
  };
}

// `POST /v1/items/{item_id}/answer` (C3.3). The body goes whole, as it was
// built, and `journalId` is its answer id, handed in beside it.
export function answer(itemId: string, body: AnswerBody, journalId: string): Endpoint<HoldAccepted> {
  return heldWrite(itemId, "answer", { ...body }, { id: journalId, kind: "answer" });
}

// `POST /v1/items/{item_id}/reply` (C3.3): John's own line in answer to a
// card. `journalId` is the body's message id.
export function reply(itemId: string, body: ReplyBody, journalId: string): Endpoint<HoldAccepted> {
  return heldWrite(itemId, "reply", { ...body }, { id: journalId, kind: "message" });
}

// `POST /v1/items/{item_id}/chat` where it types into the session's menu or
// dialog (C3.3), so a held write: Chat on a menu, and No, then chat.
// `journalId` is the body's message id.
export function heldChat(itemId: string, body: HeldChatBody, journalId: string): Endpoint<HoldAccepted> {
  return heldWrite(itemId, "chat", { ...body }, { id: journalId, kind: "message" });
}

// `POST /v1/items/{item_id}/chat` where it types nothing (C3.3): the empty
// body says which form of the call the page showed, and the answer is a 200
// that names the chat.
export function openChat(itemId: string): Endpoint<ChatOpened> {
  return {
    method: "POST",
    path: "/v1/items/" + itemIdOf(itemId) + "/chat",
    query: [],
    body: {},
    signWith: "sig",
    journal: null,
    decode: (answer) => decodeChatOpened(answer),
  };
}

// `POST /v1/items/{item_id}/more` (C3.3): a steward question's More.
export function more(itemId: string, holdMs: number): Endpoint<HoldAccepted> {
  return heldWrite(itemId, "more", { hold_ms: holdMs });
}

// `POST /v1/items/{item_id}/drop` (C3.3): a steward question's Drop, which
// John has confirmed. `digest` is the digest of the version he confirmed it on.
export function drop(itemId: string, digest: string, holdMs: number): Endpoint<HoldAccepted> {
  return heldWrite(itemId, "drop", { confirmed: true, display_digest: digest, hold_ms: holdMs });
}

// `POST /v1/items/{item_id}/read` (C3.3): Mark read, with `reason` `read` or
// `noise` (Not a question); or Mark unread, with `read` false and no reason.
export function markRead(itemId: string, read: boolean, reason: "read" | "noise" | null, holdMs: number): Endpoint<HoldAccepted> {
  return heldWrite(itemId, "read", { read, reason, hold_ms: holdMs });
}

// `POST /v1/items/read` (C3.3): at most 200 notices marked read under one hold, with one undo.
export function markReadBatch(ids: readonly string[], holdMs: number): Endpoint<HoldAccepted> {
  if (ids.length > BATCH_LIMIT) throw new RangeError("at most " + BATCH_LIMIT + " ids are marked read at once");
  return {
    method: "POST",
    path: "/v1/items/read",
    query: [],
    body: { ids: [...ids], hold_ms: holdMs },
    signWith: "sig",
    journal: null,
    decode: (answer) => decodeHoldAccepted(answer),
  };
}

// `DELETE /v1/holds/{hold_id}` (C3.3): Undo, within the hold. The id is the
// 202's, a lowercase UUID v4.
export function cancelHold(holdId: string): Endpoint<HoldCancelled> {
  if (!isUuid(holdId)) throw new RangeError("a hold id out of form");
  return {
    method: "DELETE",
    path: "/v1/holds/" + holdId,
    query: [],
    body: null,
    signWith: "sig",
    journal: null,
    decode: (answer) => decodeHoldCancelled(answer),
  };
}

// `POST /v1/presence` (CC-16), which hera answers with an empty 204.
export function presence(body: PresenceBody): Endpoint<null> {
  return { method: "POST", path: "/v1/presence", query: [], body: { ...body }, signWith: "sig", journal: null, decode: () => null };
}
