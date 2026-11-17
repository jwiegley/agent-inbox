// The raw query of a request (C4.2). The signature base's "@query" line covers
// exactly these bytes, and the client sends the target with exactly them, so
// the query the gateway verifies is the one the device signed.
import { utf8 } from "../wire/hex";
import { isWellFormed } from "../wire/json";

// One name=value pair of a query, before it is encoded.
export type QueryItem = readonly [name: string, value: string];

const UPPERCASE_HEX_DIGITS = "0123456789ABCDEF";

// C4.2's set: RFC 3986's unreserved characters, and ":" and "," beside them, so
// that ids, lists of ids and timestamps go as they are.
const KEPT = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~:,";

// The text's UTF-8, byte by byte: a byte of C4.2's set as its character, any
// other as "%" and two uppercase hex digits.
function percentEncode(text: string): string {
  let encoded = "";
  for (const byte of utf8(text)) {
    const character = String.fromCharCode(byte);
    // No byte from 0x80 up is kept: its character is none of KEPT's.
    if (KEPT.includes(character)) encoded += character;
    else encoded += "%" + UPPERCASE_HEX_DIGITS.charAt(byte >> 4) + UPPERCASE_HEX_DIGITS.charAt(byte & 0x0f);
  }
  return encoded;
}

// name=value for each item, in the order given, joined by "&", with no "?"
// before it; "" for no items. A space is %20, never "+", and "+", "&", "=" and
// "%" are encoded too. Text is encoded as it stands, never normalized (C0.4).
//
// A name or a value that holds half of a surrogate pair by itself has no
// UTF-8, and utf8 would write U+FFFD in its place: another text than the one
// given would be signed and sent. It is refused with a RangeError, whose
// message holds nothing of the text.
export function encodeQuery(items: readonly QueryItem[]): string {
  for (const [name, value] of items) if (!isWellFormed(name) || !isWellFormed(value)) throw new RangeError("a query's text must be well formed");
  return items.map(([name, value]) => percentEncode(name) + "=" + percentEncode(value)).join("&");
}
