// Bytes as the contracts spell them: lowercase hex for a hash (C0.1, C0.5,
// C5.1), standard base64 with its padding (C4.1), base64url without padding
// for a nonce, a key and a pairing code (C0.5), and UTF-8 for text.
//
// Each reader takes only the spelling its writer gives, so a string that
// reads is exactly the spelling of the bytes it gives back.

const HEX_DIGITS = "0123456789abcdef";

// Two lowercase hex digits for each byte, in order.
export function toHex(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) text += HEX_DIGITS.charAt(byte >> 4) + HEX_DIGITS.charAt(byte & 0x0f);
  return text;
}

// The bytes that `text` spells, two lowercase hex digits to a byte; "" gives
// no bytes. null for anything else: an odd number of digits, an uppercase
// digit, a 0x prefix, a space.
export function fromHex(text: string): Uint8Array<ArrayBuffer> | null {
  if (text.length % 2 !== 0) return null;
  const bytes = new Uint8Array(text.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    const high = HEX_DIGITS.indexOf(text.charAt(2 * i));
    const low = HEX_DIGITS.indexOf(text.charAt(2 * i + 1));
    if (high === -1 || low === -1) return null;
    bytes[i] = (high << 4) | low;
  }
  return bytes;
}

// Standard base64 with its padding (RFC 4648, section 4).
export function toBase64(bytes: Uint8Array): string {
  // btoa reads a string of characters below U+0100 as that many bytes.
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

// The bytes that `text` spells in standard base64; null for anything toBase64
// would not have written: no padding or too much, a character of another
// alphabet, a space, a line break, or bits set past the last byte.
export function fromBase64(text: string): Uint8Array<ArrayBuffer> | null {
  if (!BASE64.test(text)) return null;
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return toBase64(bytes) === text ? bytes : null;
}

// base64url without padding (RFC 4648, section 5).
export function toBase64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// The bytes that `text` spells in base64url without padding; null for
// anything toBase64Url would not have written.
export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  const over = text.length % 4;
  if (over === 1) return null;
  return fromBase64(text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - over) % 4));
}

// The text's UTF-8 bytes. The text must be well formed (isWellFormed of
// json.ts): the encoder writes U+FFFD in a lone surrogate's place.
export function utf8(text: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(text);
}
