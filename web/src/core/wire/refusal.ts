// The body of every refusal (C0.6): `error`. `error.reason` is the gateway's
// line and is shown as it stands (C11.0). What hera sends beside it, `winner`
// on a 409 `already_answered` (C3.1) and a `receipt`, the page passes over.
import { notSentHeraRefused } from "../lines";
import { asObject, intOrNull, json, part, str } from "./decode";
import type { Read } from "./decode";
import type { JsonValue } from "./json";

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
}

const decodeError: Read<Refusal["error"]> = (raw, at) => ({
  code: str(raw, "code", at),
  reason: str(raw, "reason", at),
  args: json(raw, "args", at),
  retry_after_s: intOrNull(raw, "retry_after_s", at),
});

// The refusal that `raw` spells. `error` is read as it must be: a body whose
// `error.code` or `error.reason` is no string is not a refusal this build can
// show, and throws.
export function decodeRefusal(raw: JsonValue): Refusal {
  const body = asObject(raw, "");
  return { error: part(body, "error", "", decodeError) };
}

// The refusal for an answer that hera gave with `status` and no body of
// C0.6's: no code, and this device's own line in the reason's place.
export function unreadableRefusal(status: number): Refusal {
  return { error: { code: "", reason: notSentHeraRefused(status), args: null, retry_after_s: null } };
}

// Whether `refusal` is hera's own word: it brought a body of C0.6's, and so
// a code. One that did not is the device's stand-in for an answer outside
// 2xx that something between the page and hera composed (`unreadableRefusal`;
// the design, section 4), and says nothing of what hera did with the call.
export function isHerasOwn(refusal: Refusal): boolean {
  return refusal.error.code !== "";
}
