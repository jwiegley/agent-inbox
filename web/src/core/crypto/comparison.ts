// The six-digit code that the page and hera's terminal both show while a
// browser is paired, which John compares before he confirms at hera (the
// design, 5.2; E3). Version 2 covers the one-time code, the new key and the
// page's origin: a web device has neither the roster key nor the certificate
// pin of version 1. Another key gives another code, and so does another origin.
import { utf8 } from "../wire/hex";

// The design's formula (5.2). The input is the four strings
// "agent-inbox pair v2", code, sigKey and origin joined by LF, with none after
// the last, as UTF-8; each is taken exactly as it stands, the key in base64url
// and the origin as the pairing body carries it. The first 8 bytes of the
// input's SHA-256, as a big-endian unsigned integer, modulo 1,000,000, give
// the code: six digits, with leading zeros.
export async function comparisonCode(code: string, sigKey: string, origin: string): Promise<string> {
  const input = utf8(["agent-inbox pair v2", code, sigKey, origin].join("\n"));
  const hash = await crypto.subtle.digest("SHA-256", input);
  // 64 bits: a BigInt, since a number is exact only up to 2^53 - 1.
  const leading = new DataView(hash).getBigUint64(0, false);
  return (leading % 1_000_000n).toString().padStart(6, "0");
}
