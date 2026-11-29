// The gateway's audit chain as the device checks it at every sync (S12.9,
// C4.5; the design's 5.5). Each record's hash covers the hash before it, so a
// record rewritten on hera shows as a break and not as an extension; a prune
// past what the device verified, and an audit that ends before it, each show
// as a verdict of their own (C2.4). A page that says no record follows its
// own and yet stops short of the audit's head is told apart here too
// (`stopsShort`): the device's watch reads it as a break. The check gives,
// beside its verdict, the record it broke at (`verified`): that record is
// what John's acknowledgement of the break adopts as the checkpoint (J50).
import { fromHex, toHex } from "../wire/hex";
import type { AuditBase, AuditSummary } from "../wire/sync";

// A hash is 32 bytes, written as 64 lowercase hex digits (C4.5).
const HASH_BYTES = 32;

// `hash_0`: 32 zero bytes, as 64 zeros.
export const GENESIS: string = "0".repeat(2 * HASH_BYTES);

// The last audit record the device verified (C2.4, C4.5). The next sync asks
// for the records after `seq` (`audit_after`), and the first of them must link
// to `hash`.
export interface AuditCheckpoint {
  seq: number;
  // The record's hash, 64 lowercase hex.
  hash: string;
}

// Before the first record: seq 0 and `hash_0`.
export const START: AuditCheckpoint = Object.freeze({ seq: 0, hash: GENESIS });

// What one sync's audit records came to.
// - `ok`: the checkpoint after the last of them.
// - `broken`: the seq of the first record that breaks the chain.
// - `prunedPastCheckpoint`: the audit was pruned past the checkpoint at `seq`,
//   so the records the prune removed after it were never checked here; `then`
//   is the verdict of the check that went on from the base, `ok` or `broken`
//   and never another of this kind.
// - `endsBeforeCheckpoint`: the audit's head is below `seq`, the checkpoint
//   the device verified, which never happens in a chain that only grows: the
//   chain was rewound or replaced on hera, and nothing was verified.
export type AuditVerdict =
  | { type: "ok"; checkpoint: AuditCheckpoint }
  | { type: "broken"; atSeq: number }
  | { type: "prunedPastCheckpoint"; seq: number; then: AuditVerdict }
  | { type: "endsBeforeCheckpoint"; seq: number };

// `hash_n = SHA-256(hash_(n-1) || body_sha256_n)` over the raw 32-byte values,
// as lowercase hex (C4.5).
//
// "" unless both arguments are exactly 64 lowercase hex digits, the one
// spelling C4.5 gives a hash: there is then no link to compute, and `verify`
// takes the record for a break.
export async function link(previousHex: string, bodySha256Hex: string): Promise<string> {
  return (await linked(previousHex, bodySha256Hex)) ?? "";
}

// Checks `records`, one sync's `audit.records`, link by link from the last
// record the device verified.
//
// The records must run on from the start's seq + 1 with no gap, repeat or
// step back, and each one's `hash` must be the link from the hash before it
// to its own `body_sha256`. The start is `from`, the checkpoint; `base`, the
// sync's `audit.base` (the last pruned record), never skips a record the
// device could check (C2.4):
// - a checkpoint at or above `base.seq` is the start;
// - a checkpoint of 0 has verified nothing, so the start is `base`, and the
//   verdict says nothing of a prune;
// - a checkpoint above 0 and below `base.seq` was pruned past: the start is
//   `base`, and the verdict of that check comes inside `prunedPastCheckpoint`
//   with the checkpoint's seq.
//
// The verdict is the checkpoint of the last record (the start, if there are
// none), or the seq of the first record that breaks the chain. When `head`,
// the sync's `audit.head`, is below the checkpoint's seq, the verdict is
// `endsBeforeCheckpoint` whatever the records: no head that low can extend
// what the device verified.
export async function verify(
  records: readonly AuditSummary[],
  from: AuditCheckpoint,
  base: AuditBase | null,
  head: number | null,
): Promise<AuditVerdict> {
  return (await verified(records, from, base, head)).verdict;
}

// What a check of one sync's audit records came to: its verdict, and the
// record of `records` at which the chain broke, itself and as hera served
// it; null for a verdict that holds no break. For a prune past the
// checkpoint whose remainder breaks, it is the remainder's record.
export interface AuditChecked { verdict: AuditVerdict; broken: AuditSummary | null }

// `verify`'s check, with the record it broke at: the verdict names that
// record's seq alone, and what an acknowledged break adopts as the
// checkpoint is the record's seq and its hash together (C2.4; John's J50).
export async function verified(
  records: readonly AuditSummary[],
  from: AuditCheckpoint,
  base: AuditBase | null,
  head: number | null,
): Promise<AuditChecked> {
  if (head !== null && head < from.seq) return { verdict: { type: "endsBeforeCheckpoint", seq: from.seq }, broken: null };
  if (base !== null && from.seq < base.seq) {
    const then = await check(records, { seq: base.seq, hash: base.hash });
    return from.seq > 0 ? { verdict: { type: "prunedPastCheckpoint", seq: from.seq, then: then.verdict }, broken: then.broken } : then;
  }
  return check(records, from);
}

// Whether `text` is a hash in the one spelling C4.5 gives one: 64 lowercase hex digits.
export function isHash(text: string): boolean {
  return fromHex(text)?.length === HASH_BYTES;
}

// Whether a page whose check came to `checkpoint` stops short of the audit:
// the page says no record follows its own (`more`, the sync's `audit.more`,
// is false), and the last record verified lies below `head`, the sync's
// `audit.head`. hera reads a page's records and its head together and serves
// every record up to the head unless it says more follow (C2.4), so no page
// of a whole audit reads so: the records from `checkpoint.seq + 1` to `head`
// are ones hera says it holds and did not serve. The checkpoint is the one
// the page's check came to, whichever records it began from: where another
// window has verified to the head meanwhile, nothing was left out for this
// browser, and the page does not stop short.
export function stopsShort(checkpoint: AuditCheckpoint, head: number, more: boolean): boolean {
  return !more && checkpoint.seq < head;
}

// Checks `records` link by link from `start`: `ok` with no record broken, or `broken` with the first record that breaks the chain.
async function check(records: readonly AuditSummary[], start: AuditCheckpoint): Promise<AuditChecked> {
  let last = start;
  for (const record of records) {
    // A seq the gateway sends can be any number, so the next one is taken
    // only between safe integers: past them a number equals its own successor.
    const next = Number.isSafeInteger(last.seq) && Number.isSafeInteger(record.seq) && record.seq === last.seq + 1;
    const hash = next ? await linked(last.hash, record.body_sha256) : null;
    if (hash === null || record.hash !== hash) return { verdict: { type: "broken", atSeq: record.seq }, broken: record };
    last = { seq: record.seq, hash };
  }
  return { verdict: { type: "ok", checkpoint: last }, broken: null };
}

// The link from `previousHex` to `bodySha256Hex`, or null unless both are 64 lowercase hex digits.
async function linked(previousHex: string, bodySha256Hex: string): Promise<string | null> {
  const previous = fromHex(previousHex);
  const body = fromHex(bodySha256Hex);
  if (previous === null || body === null || previous.length !== HASH_BYTES || body.length !== HASH_BYTES) return null;
  const both = new Uint8Array(2 * HASH_BYTES);
  both.set(previous, 0);
  both.set(body, HASH_BYTES);
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", both)));
}
