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

// The document that `text` spells. Whatever the wire does not carry is a
// DecodeError of kind dataCorrupted: text that is not JSON, a number that is
// not a safe integer, a string or a key with a lone surrogate. A string keeps
// the characters it came with: nothing here normalizes or trims it (C0.4).
//
// The error names no place. A key of the document is the gateway's text as a
// value is, and no error may hold either (C1.6).
export function parseJson(text: string): JsonValue {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new DecodeError("dataCorrupted", "");
  }
  // One walk over every value, by a list and not by recursion, so that a
  // document nested deeper than the stack is read like any other.
  const pending: unknown[] = [parsed];
  while (pending.length > 0) {
    const value = pending.pop();
    if (typeof value === "number") {
      if (!Number.isSafeInteger(value)) throw new DecodeError("dataCorrupted", "");
    } else if (typeof value === "string") {
      if (!isWellFormed(value)) throw new DecodeError("dataCorrupted", "");
    } else if (Array.isArray(value)) {
      for (const member of value) pending.push(member);
    } else if (typeof value === "object" && value !== null) {
      for (const [key, member] of Object.entries(value)) {
        if (!isWellFormed(key)) throw new DecodeError("dataCorrupted", "");
        pending.push(member);
      }
    }
  }
  // JSON.parse makes nothing but these six kinds, and the walk has seen each one.
  return parsed as JsonValue;
}
