// A JSON value as the wire carries it (C0.2, C0.3): null, a boolean, an
// integer within +-(2^53 - 1), a string, an array or an object. The wire has
// no other number, and no text that is not Unicode (C0.4).
import { DecodeError } from "./decode";

export type JsonObject = { [key: string]: JsonValue };
export type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject;

// False for text that holds half of a surrogate pair by itself. Under the u
// flag a pair is one character, which the class does not match.
export function isWellFormed(text: string): boolean {
  return !/[\uD800-\uDFFF]/u.test(text);
}

// Whether `value`, as JSON.parse gave it, holds only what the wire carries:
// no number that is not a safe integer, and no string or key with a lone
// surrogate. One walk over every value, by a list and not by recursion, so
// that a value nested deeper than the stack is read like any other.
export function isWire(value: unknown): boolean {
  const pending: unknown[] = [value];
  while (pending.length > 0) {
    const next = pending.pop();
    if (typeof next === "number") {
      if (!Number.isSafeInteger(next)) return false;
    } else if (typeof next === "string") {
      if (!isWellFormed(next)) return false;
    } else if (Array.isArray(next)) {
      for (const member of next) pending.push(member);
    } else if (typeof next === "object" && next !== null) {
      for (const [key, member] of Object.entries(next)) {
        if (!isWellFormed(key)) return false;
        pending.push(member);
      }
    }
  }
  return true;
}

// The document that `text` spells, checked whole. Whatever the wire does not
// carry is a DecodeError of kind dataCorrupted: text that is not JSON, a
// number that is not a safe integer, a string or a key with a lone surrogate.
// A string keeps the characters it came with: nothing here normalizes or
// trims it (C0.4). This is how a body that is one object of the client's own
// reading is read: a refusal, the pairing's answer.
//
// The error names no place. A key of the document is the gateway's text as a
// value is, and no error may hold either (C1.6).
export function parseJson(text: string): JsonValue {
  const parsed = parseJsonByParts(text);
  if (!isWire(parsed)) throw new DecodeError("dataCorrupted", "");
  return parsed;
}

// The document that `text` spells, for an answer that is read part by part: a
// sync page, the open items, a frame of the stream. Only text that is not
// JSON is refused here. A number that is not a safe integer and a string with
// a lone surrogate are refused by the reader that takes them (decode.ts), at
// their place, so that such a value costs the event, the item or the health
// it sits in, and under a key that no reader takes it costs nothing (C0.2):
// one stray value must never refuse a whole page, which the catch-up would
// then ask for again for ever.
//
// What it gives is typed as the wire's JSON although a number or a string of
// it may be none of the wire's: every reader of decode.ts checks what it
// takes, and `json`, which keeps a value as it came, checks it whole.
export function parseJsonByParts(text: string): JsonValue {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new DecodeError("dataCorrupted", "");
  }
  // JSON.parse makes nothing but the six kinds of a JsonValue.
  return parsed as JsonValue;
}
