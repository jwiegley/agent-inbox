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

// What a document is drawn as where a string of it holds half of a surrogate pair by itself: U+FFFD.
const MARK = "\uFFFD";

// How one answer is read where it is not read as every other (parseJson).
// - loneSurrogates "replace": each lone surrogate in a string VALUE of the
//   document is read as U+FFFD, and the document is then checked whole as
//   any other. A key with a lone surrogate is refused as ever.
export interface ParseOptions { loneSurrogates: "replace" }

// `value`, as JSON.parse gave it, with each lone surrogate of each of its
// string values written as U+FFFD: the strings of an array or an object are
// replaced in it where they stand, which is the reader's own value and
// nobody else's yet. One walk by a list, as isWire's; a string that is well
// formed is left as it is, and no key is touched.
function withoutLoneSurrogates(value: JsonValue): JsonValue {
  const whole = (text: string): string => (isWellFormed(text) ? text : text.replace(/[\uD800-\uDFFF]/gu, MARK));
  if (typeof value === "string") return whole(value);
  const pending: JsonValue[] = [value];
  while (pending.length > 0) {
    const next = pending.pop();
    if (Array.isArray(next)) {
      for (const [at, member] of next.entries()) {
        if (typeof member === "string") next[at] = whole(member);
        else pending.push(member);
      }
    } else if (typeof next === "object" && next !== null) {
      for (const [key, member] of Object.entries(next)) {
        if (typeof member === "string") next[key] = whole(member);
        else pending.push(member);
      }
    }
  }
  return value;
}

// The document that `text` spells, checked whole. Whatever the wire does not
// carry is a DecodeError of kind dataCorrupted: text that is not JSON, a
// number that is not a safe integer, a string or a key with a lone surrogate.
// A string keeps the characters it came with: nothing here normalizes or
// trims it (C0.4). This is how a body that is one object of the client's own
// reading is read: a refusal, the pairing's answer.
//
// One answer is read with `options` (W7's Task 26): a pane's, whose text is
// whatever a terminal held. hera's sanitizer serves no lone surrogate
// (C0.4); a pane that held one all the same was refused whole at every
// poll, and read as a hera that is not heard while hera was live. With
// `loneSurrogates: "replace"` each lone surrogate of a string value is read
// as U+FFFD, the mark a pane's drawing gives it anyway (paneDrawn of
// side/pane.ts), and nothing else of any string is changed. Every other
// call is read without options, and stays strict.
//
// The error names no place. A key of the document is the gateway's text as a
// value is, and no error may hold either (C1.6).
export function parseJson(text: string, options?: ParseOptions): JsonValue {
  const spelled = parseJsonByParts(text);
  const parsed = options?.loneSurrogates === "replace" ? withoutLoneSurrogates(spelled) : spelled;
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
