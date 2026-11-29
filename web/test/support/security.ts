// Audit chains and audit pages for the tests of the device's checks (C2.4,
// C4.5), vector A1, and a device of the roster. A chain here is linked by
// Node's own SHA-256 and never by the code under test, so that a test which
// verifies one checks the code against the formula and not against itself.
import type { AuditCheckpoint } from "../../src/core/security/audit";
import type { Device } from "../../src/core/wire/device";
import type { AuditBase, AuditPage, AuditSummary } from "../../src/core/wire/sync";
import { sha256Hex } from "./node";

// C12's vector A1: `hash_0`, then the body hash and the hash of the records
// {"op":"pair","seq":1} and {"op":"answer","seq":2}.
export const A1 = {
  h0: "0000000000000000000000000000000000000000000000000000000000000000",
  b1: "2c8a995c328928f6b690413cb5e4c8070f65f275a7cc2aa573b9fd4fad0dae13",
  h1: "a082696710ffad16784689a16a63a57d0b5fd400908122bb52781d1861b8c862",
  b2: "b73f69eaf157bc399acb4b111cae77140471b00d64c716e47fc3cac75e4caff6",
  h2: "23e197243b359ee3b640f5427dd928177819ec4f6b49b0953c7f2d2f66b7008b",
} as const;

// The hashes of the one history that begins at genesis, by seq: at 0 `hash_0`,
// and each one after it made when a chain first reaches it.
const HISTORY: string[] = [A1.h0];

// A record's body hash here: the SHA-256 of the text `record <seq>`.
function bodyOf(seq: number): string {
  return sha256Hex("record " + String(seq));
}

// C4.5's link over the raw 32-byte values, as lowercase hex. Node reads hex
// up to the first character that is none, so what is not two hashes is thrown.
function linkOf(previousHex: string, bodyHex: string): string {
  const both = new Uint8Array(Buffer.from(previousHex + bodyHex, "hex"));
  if (both.length !== 64) throw new Error("no two hashes to link: " + previousHex + " and " + bodyHex);
  return sha256Hex(both);
}

// The hash of record `seq` of the history that begins at genesis.
function historyHash(seq: number): string {
  for (let next = HISTORY.length; next <= seq; next += 1) HISTORY.push(linkOf(HISTORY[next - 1]!, bodyOf(next)));
  return HISTORY[seq]!;
}

// The records `from` to `to` of a chain, each body hash the SHA-256 of the
// text `record <seq>`, each `op` "answer" and the four ids null. They are
// linked from `start` where one is given, and otherwise from the record before
// `from` of the history that begins at genesis. None for a `to` below `from`.
export async function chain(from: number, to: number, start?: AuditCheckpoint): Promise<AuditSummary[]> {
  const records: AuditSummary[] = [];
  let previous = start === undefined ? historyHash(from - 1) : start.hash;
  for (let seq = from; seq <= to; seq += 1) {
    const body = bodyOf(seq);
    previous = linkOf(previous, body);
    records.push({ seq, body_sha256: body, hash: previous, op: "answer", device_id: null, answer_id: null, message_id: null, write_id: null });
  }
  return records;
}

// A sync's audit page (C2.4) of these records. Unless given: `head` is the
// last record's seq (0 for no records), `more` false, and `base` seq 0 and 64
// zeros, as before any prune.
export function auditPage(records: AuditSummary[], p: { head?: number; more?: boolean; base?: AuditBase } = {}): AuditPage {
  return {
    records,
    head: p.head ?? records[records.length - 1]?.seq ?? 0,
    more: p.more ?? false,
    base: p.base ?? { seq: 0, hash: A1.h0 },
  };
}

// A device of the roster (C6.5) for the tests of the roster watch and of the
// alarm a new device raises: a web device named `Mac Chrome`, active, which
// the terminal approved and which was paired at 22:02Z on 7 November 2026,
// but for what `o` gives.
export const dev = (id: string, o: Partial<Device> = {}): Device => ({ device_id: id, name: "Mac Chrome", platform: "web", key_storage: "webcrypto", roster_guard: "none",
  state: "active", awaiting: [], paired_at: "2026-11-07T22:02:00.000Z", revoked_at: null, approved_by: "terminal", sig_key_sha256: "ab".repeat(32),
  roster_key_sha256: null, build: null, rekey_pending: false, ...o });
