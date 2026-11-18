// The body of every refusal (C0.6): `error`, and beside it `winner` on a 409
// `already_answered` (C3.1) and, where the gateway sends one, a `receipt`.
// `error.reason` and `receipt.text` are the gateway's lines and are shown as
// they stand (C11.0).
import { notSentHeraRefused } from "../lines";
import { DecodeError, asObject, intOrNull, json, part, str, strOrNull, time } from "./decode";
import type { Read } from "./decode";
import { decodeReceipt } from "./item";
import type { Receipt } from "./item";
import type { JsonObject, JsonValue } from "./json";

// Who won an item already answered (C3.1 `winner`).
export interface Winner {
  // One of an answer's `by` values (C1.2), kept as sent.
  by: string;
  device_id: string | null;
  via: string | null;
  choice: string | null;
  // When the winner answered. The contracts always send it, and a winner
  // without it is one that cannot be read, so after decoding this is a time.
  at: string | null;
}

export interface Refusal {
  error: {
    // C11's code, such as `already_answered`; "" for a refusal that brought no body of C0.6's.
    code: string;
    // The line John reads, as it stands.
    reason: string;
    // The values substituted into `reason`, and for a 410 `resync` the
    // `oldest` and `head` seqs (C2.5). Null when the key is missing or null;
    // the contracts send an object, `{}` when there is nothing to name.
    args: JsonValue | null;
    retry_after_s: number | null;
  };
  // Null when the key is missing or null, or when it cannot be read.
  winner: Winner | null;
  // Null when the key is missing or null, or when it cannot be read.
  receipt: Receipt | null;
}

const decodeError: Read<Refusal["error"]> = (raw, at) => ({
  code: str(raw, "code", at),
  reason: str(raw, "reason", at),
  args: json(raw, "args", at),
  retry_after_s: intOrNull(raw, "retry_after_s", at),
});

const decodeWinner: Read<Winner> = (raw, at) => ({
  by: str(raw, "by", at),
  device_id: strOrNull(raw, "device_id", at),
  via: strOrNull(raw, "via", at),
  choice: strOrNull(raw, "choice", at),
  at: time(raw, "at", at),
});

// What stands beside the line, read leniently: a part that cannot be read, a
// winner whose `at` is null among them, is null and costs only itself.
function beside<T>(body: JsonObject, key: string, read: Read<T>): T | null {
  const raw = json(body, key, "");
  if (raw === null) return null;
  try {
    return read(asObject(raw, key), key);
  } catch (error) {
    if (error instanceof DecodeError) return null;
    throw error;
  }
}

// The refusal that `raw` spells. `error` is read as it must be: a body whose
// `error.code` or `error.reason` is no string is not a refusal this build can
// show, and throws. `winner` and `receipt` never fail it, so the line survives them.
export function decodeRefusal(raw: JsonValue): Refusal {
  const body = asObject(raw, "");
  return {
    error: part(body, "error", "", decodeError),
    winner: beside(body, "winner", decodeWinner),
    receipt: beside(body, "receipt", decodeReceipt),
  };
}

// The refusal for an answer that hera gave with `status` and no body of
// C0.6's: no code, and this device's own line in the reason's place.
export function unreadableRefusal(status: number): Refusal {
  return { error: { code: "", reason: notSentHeraRefused(status), args: null, retry_after_s: null }, winner: null, receipt: null };
}

// Whether `refusal` is hera's own word: it brought a body of C0.6's, and so
// a code. One that did not is the device's stand-in for an answer outside
// 2xx that something between the page and hera composed (`unreadableRefusal`;
// the design, section 4), and says nothing of what hera did with the call.
export function isHerasOwn(refusal: Refusal): boolean {
  return refusal.error.code !== "";
}
