// The answer of `GET /v1/sync` (C2.4), with the audit page, the roster, the
// counts (C2.6) and the health snapshot it carries. The keys are the wire's own.
import { DecodeError, arr, asObject, bool, dict, int, intOrNull, nat, part, partOrNull, parts, str, strOrNull, time, under } from "./decode";
import type { Read } from "./decode";
import { decodeDevice } from "./device";
import type { Device } from "./device";
import { decodeEvent, unreadItemEvent } from "./events";
import type { UnreadItemEvent, WireEvent } from "./events";
import { decodeHealth } from "./health";
import type { Health } from "./health";
import type { JsonObject, JsonValue } from "./json";

// The numbers the screen shows (C2.6): the title, the sections' headers and
// the badge. They come from the gateway, in every sync and in the stream's
// `counts` frames, and the client never derives them.
export interface Counts {
  // Every row in the unread stream, both runs, items on unreachable hosts included.
  unread: number;
  // The stream's items by the run the gateway puts each in, its `stream`.
  blocking: number;
  rest: number;
  // The stream's items by what each is (J82), which the Inbox page's three
  // sections are headed by: those of kind `poll` or `yesno`; those of kind
  // `chat`; and those of every other kind. Each is left out where the
  // gateway sent none, as one older than J82 does, and as the counts a
  // device kept from such a gateway are: the section's header then reads
  // without a number, and nothing is counted in its place.
  questions?: number;
  chats?: number;
  notices?: number;
  // Open blocking items and open time-sensitive items in the unread stream, on reachable hosts only.
  badge: number;
  // Items in state `uncertain`.
  check: number;
  // The rows of each unreachable host, by the host's name as sent.
  unreachable: { [host: string]: number };
}

// One audit record as the sync response summarizes it (C2.4).
export interface AuditSummary {
  seq: number;
  // 64 lowercase hex.
  body_sha256: string;
  // 64 lowercase hex.
  hash: string;
  op: string;
  device_id: string | null;
  answer_id: string | null;
  message_id: string | null;
  // The id of a signed write that is no answer and no message (C3.1); null
  // for a record that names none, and for one whose summary lacks the key.
  write_id: string | null;
}

// The last pruned audit record: seq 0 and 64 zeros before any prune (C2.4).
export interface AuditBase {
  seq: number;
  // 64 lowercase hex.
  hash: string;
}

// The audit chain's next records (C2.4): at most 1,000 summaries after the `audit_after` that was sent.
export interface AuditPage {
  records: AuditSummary[];
  // The highest audit seq at the time of the read.
  head: number;
  more: boolean;
  // The last pruned record.
  base: AuditBase;
}

// The answer of `GET /v1/sync` (C2.4). The call is repeated until `next` equals `head`.
export interface SyncResponse {
  // In the page's order. An event whose envelope could not be read costs the
  // page nothing else: it is what is left of it where it is an `item` event
  // that still names its item (events.ts), and null otherwise.
  events: (WireEvent | UnreadItemEvent | null)[];
  // The seq of the last event returned, or the request's `after` when there is none.
  next: number;
  // The highest seq at the time of the read.
  head: number;
  more: boolean;
  audit: AuditPage;
  // Every device.
  roster: Device[];
  counts: Counts;
  // C10.1's snapshot; null when the gateway sends null, leaves the key out, or sends one that cannot be read.
  health: Health | null;
  server_time: string;
}

// The keys of the sections' numbers, in the page's order.
const SECTION_COUNTS = ["questions", "chats", "notices"] as const;

// The counts that `raw` spells, `path` being the place of `raw` in its
// document: a sync page's `counts`, or a stream's `counts` frame by itself.
// The sections' three numbers are each read where the gateway sent one: a
// key left out, or sent as null, is left out of what is read (C0.2), and one
// that is no integer fails the counts as any other number does.
export function decodeCounts(raw: JsonValue, path: string = ""): Counts {
  const counts = asObject(raw, path);
  const read: Counts = {
    unread: int(counts, "unread", path),
    blocking: int(counts, "blocking", path),
    rest: int(counts, "rest", path),
    badge: int(counts, "badge", path),
    check: int(counts, "check", path),
    unreachable: part(counts, "unreachable", path, (hosts, at) => dict(hosts, at, int)),
  };
  for (const key of SECTION_COUNTS) {
    const n = intOrNull(counts, key, path);
    if (n !== null) read[key] = n;
  }
  return read;
}

const decodeAuditSummary: Read<AuditSummary> = (raw, at) => ({
  seq: nat(raw, "seq", at),
  body_sha256: str(raw, "body_sha256", at),
  hash: str(raw, "hash", at),
  op: str(raw, "op", at),
  device_id: strOrNull(raw, "device_id", at),
  answer_id: strOrNull(raw, "answer_id", at),
  message_id: strOrNull(raw, "message_id", at),
  write_id: strOrNull(raw, "write_id", at),
});

const decodeAuditBase: Read<AuditBase> = (raw, at) => ({
  seq: nat(raw, "seq", at),
  hash: str(raw, "hash", at),
});

const decodeAuditPage: Read<AuditPage> = (raw, at) => ({
  records: parts(raw, "records", at, decodeAuditSummary),
  head: nat(raw, "head", at),
  more: bool(raw, "more", at),
  base: part(raw, "base", at, decodeAuditBase),
});

// The events of a page, each read on its own under its place in `events`. One
// whose envelope cannot be read is not an event of the page: the others are
// kept, and the engine moves its cursor past it by the page's `next` (C2.4).
// In its place stands the item it still names, where it is an `item` event
// that names one, and null otherwise.
function decodeEvents(page: JsonObject, path: string): (WireEvent | UnreadItemEvent | null)[] {
  const at = under(path, "events");
  return arr(page, "events", path).map((member, index) => {
    try {
      return decodeEvent(member, at + "[" + index + "]");
    } catch (error) {
      if (error instanceof DecodeError) return unreadItemEvent(member);
      throw error;
    }
  });
}

// The page's health, which only feeds the freshness line and the health view.
// C10.1 does not say which of its keys can be null, and C0.2 sends a key with
// no value as null, so a snapshot that cannot be read costs the page its
// health and never its events, counts, audit or roster.
function decodePageHealth(page: JsonObject, path: string): Health | null {
  try {
    return partOrNull(page, "health", path, decodeHealth);
  } catch (error) {
    if (error instanceof DecodeError) return null;
    throw error;
  }
}

// The sync page that `raw` spells, `path` being the place of `raw` in its
// document. Every key is read as it must be but `events`, member by member,
// and `health`: any other key that cannot be read fails the page.
export function decodeSyncResponse(raw: JsonValue, path: string = ""): SyncResponse {
  const page = asObject(raw, path);
  return {
    events: decodeEvents(page, path),
    next: nat(page, "next", path),
    head: nat(page, "head", path),
    more: bool(page, "more", path),
    audit: part(page, "audit", path, decodeAuditPage),
    roster: parts(page, "roster", path, decodeDevice),
    counts: part(page, "counts", path, decodeCounts),
    health: decodePageHealth(page, path),
    server_time: time(page, "server_time", path),
  };
}
