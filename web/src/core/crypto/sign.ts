// Request signatures (C4): RFC 9421 HTTP message signatures as the contracts
// profile them. One signature, labelled inbox, over @method, @path, @query and
// content-digest, with the parameters created, keyid and nonce in that order
// and no alg or expires. The algorithm is ecdsa-p256-sha256, the signature raw
// r || s, and base64 in a header is standard, with its padding.
//
// Each header is written in exactly the form the gateway's grammar matches
// (C4.1), so neither side needs a general structured-field parser.
import { fromBase64, toBase64, toBase64Url, utf8 } from "../wire/hex";

// The Content-Digest of a request with no body, every GET and every DELETE:
// the digest of zero bytes (C4.1).
export const EMPTY_DIGEST = "sha-256=:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=:";

// The three headers that sign a request (C4.1), each under its own name.
export interface SignedHeaders {
  // sha-256=:<base64>:, the SHA-256 of the body's bytes.
  "Content-Digest": string;
  // inbox= and then the signature parameters.
  "Signature-Input": string;
  // inbox=:<base64>:, the 64 bytes of the signature.
  Signature: string;
}

const ECDSA_P256 = { name: "ECDSA", namedCurve: "P-256" };
const ECDSA_SHA256 = { name: "ECDSA", hash: "SHA-256" };

// C4.1's grammar of the Signature header.
const SIGNATURE = /^inbox=:([A-Za-z0-9+/]{86}==):$/;

// The Content-Digest value of the body: "sha-256=:", the base64 of the body's
// SHA-256, and ":".
export async function contentDigest(body: Uint8Array<ArrayBuffer>): Promise<string> {
  return "sha-256=:" + toBase64(new Uint8Array(await crypto.subtle.digest("SHA-256", body))) + ":";
}

// The Signature-Input value after "inbox=", which the base's last line repeats
// byte for byte. created is Unix seconds. keyId is <device>.sig, or
// pair:<the new key's point> for a pairing (C4.4), and nonce is 22 base64url
// characters; both are written as given.
export function signatureParams(created: number, keyId: string, nonce: string): string {
  return '("@method" "@path" "@query" "content-digest");created=' + String(created) + ';keyid="' + keyId + '";nonce="' + nonce + '"';
}

// The signature base (C4.2): five lines joined by LF, with none after the
// last, as UTF-8. path is the raw path and query the raw query without its "?"
// ("" for none), each exactly as sent; the "@query" line is "?" and then query.
// contentDigest is the Content-Digest value, and params the Signature-Input
// value after "inbox=".
export function signatureBase(method: string, path: string, query: string, contentDigest: string, params: string): Uint8Array<ArrayBuffer> {
  const lines = [
    '"@method": ' + method,
    '"@path": ' + path,
    '"@query": ?' + query,
    '"content-digest": ' + contentDigest,
    '"@signature-params": ' + params,
  ];
  return utf8(lines.join("\n"));
}

// The headers that sign a request with key. The caller sends path, query and
// body exactly as given here, and signs every transmission afresh, a retry
// too, with the clock's created and a new nonce (C4.3).
export async function sign(request: {
  method: string;
  path: string;
  query: string;
  body: Uint8Array<ArrayBuffer>;
  keyId: string;
  created: number;
  nonce: string;
  key: CryptoKey;
}): Promise<SignedHeaders> {
  const digest = await contentDigest(request.body);
  const params = signatureParams(request.created, request.keyId, request.nonce);
  const base = signatureBase(request.method, request.path, request.query, digest, params);
  // WebCrypto's ECDSA signature is the 64 bytes of r || s as they stand, not DER.
  const signature = new Uint8Array(await crypto.subtle.sign(ECDSA_SHA256, request.key, base));
  return { "Content-Digest": digest, "Signature-Input": "inbox=" + params, Signature: "inbox=:" + toBase64(signature) + ":" };
}

// Whether signatureHeader is a Signature value in C4.1's form whose 64 bytes of
// r || s verify over base for the P-256 key whose uncompressed point is point.
// false for a header out of that form and for bytes that are no such point; it
// never throws.
export async function verify(base: Uint8Array<ArrayBuffer>, signatureHeader: string, point: Uint8Array<ArrayBuffer>): Promise<boolean> {
  const encoded = SIGNATURE.exec(signatureHeader)?.[1];
  if (encoded === undefined) return false;
  const signature = fromBase64(encoded);
  if (signature === null) return false;
  // 04, x and y. An engine may import a compressed point too, which is none of ours.
  if (point.length !== 65 || point[0] !== 0x04) return false;
  try {
    const key = await crypto.subtle.importKey("raw", point, ECDSA_P256, false, ["verify"]);
    return await crypto.subtle.verify(ECDSA_SHA256, key, signature, base);
  } catch {
    return false;
  }
}

// A new 128-bit nonce: 16 bytes of crypto.getRandomValues, as 22 base64url
// characters.
export function newNonce(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
}
