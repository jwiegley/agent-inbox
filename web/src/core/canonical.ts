// The canonical JSON of C5.2: RFC 8785 restricted to the values the wire
// carries. Its bytes are what the display digest hashes (C5.1) and what a
// request's body is, whose SHA-256 the signature covers (C4). One byte that
// differs from the gateway's refuses every answer to the item, so the text is
// written here by hand, rule by rule, and by no serializer of the platform,
// whose key order is not rule 2's.
import { isWellFormed } from "./wire/json";
import type { JsonValue } from "./wire/json";

// Why a value has no canonical form: a number that is not a safe integer,
// text with a lone surrogate, or something that is no JSON value at all. The
// message names the kind and never the value or its key, which can be an
// item's text, and no log and no store may hold that (C1.6).
export class CanonicalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CanonicalError";
  }
}

const HEX_DIGITS = "0123456789abcdef";

// Rule 4's seven escapes with a spelling of their own, by code point.
const SHORT_ESCAPES: ReadonlyMap<number, string> = new Map([
  [0x22, '\\"'], [0x5c, "\\\\"], [0x08, "\\b"], [0x09, "\\t"], [0x0a, "\\n"], [0x0c, "\\f"], [0x0d, "\\r"],
]);

// A string or a key, quoted (rules 4 and 5). The text is walked by code point
// and never normalized: what rule 4 does not name is written as it stands,
// "/", U+007F and U+2028 among it.
function quoted(text: string): string {
  // The encoder would write U+FFFD in a lone surrogate's place, and other bytes than the gateway hashes.
  if (!isWellFormed(text)) throw new CanonicalError("text with a lone surrogate");
  let out = '"';
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    const short = SHORT_ESCAPES.get(code);
    if (short !== undefined) out += short;
    else if (code <= 0x1f) out += "\\u00" + HEX_DIGITS.charAt(code >> 4) + HEX_DIGITS.charAt(code & 0x0f);
    else out += character;
  }
  return out + '"';
}

// The order of two keys by their UTF-8 bytes (rule 2): the first byte that
// differs decides, and a key that begins another comes before it.
function compareBytes(a: Uint8Array, b: Uint8Array): number {
  const shared = Math.min(a.length, b.length);
  for (let i = 0; i < shared; i += 1) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return a.length - b.length;
}

// Whether an object is one a document is made of: a literal's or a parser's,
// or one made without a prototype. A Date, a Map or an instance of a class is
// no JSON value, and its own keys would not say what it holds.
function isPlain(value: object): boolean {
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

// The canonical text of a value (rules 1 to 6). `undefined` is what an array's
// hole reads as, and what went around the types can be anything: each is
// refused, with the function, the bigint and the symbol, at the end.
function written(value: JsonValue | undefined): string {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new CanonicalError("a number that is not a safe integer");
    // The shortest decimal (rule 6): a safe integer is written in full, with no exponent, and -0 as "0".
    return String(value);
  }
  if (typeof value === "string") return quoted(value);
  if (Array.isArray(value)) {
    const elements: string[] = [];
    for (let i = 0; i < value.length; i += 1) elements.push(written(value[i]));
    return "[" + elements.join(",") + "]";
  }
  if (typeof value === "object" && isPlain(value)) {
    const encoder = new TextEncoder();
    // Each member with its key quoted, which refuses a lone surrogate before the key's bytes are taken.
    const members = Object.keys(value).map((key) => ({ name: quoted(key), order: encoder.encode(key), member: value[key] }));
    members.sort((a, b) => compareBytes(a.order, b.order));
    return "{" + members.map(({ name, member }) => name + ":" + written(member)).join(",") + "}";
  }
  throw new CanonicalError("not a JSON value");
}

// The canonical bytes of a value: its canonical text in UTF-8 (rule 7),
// encoded once. Throws a CanonicalError for what C5.2's rule 1 leaves out.
export function canonicalBytes(value: JsonValue): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(written(value));
}
