// The contracts' test key (C12, vectors S1 and P1): the P-256 key whose private
// scalar is 1, so that its public point is the curve's generator. C12: the
// keys are test keys and must never be used for anything else.

// S1's public key: the 65 bytes of the uncompressed point, 04 then x then y.
export const GENERATOR_HEX =
  "046b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c2964fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5";

// The same 65 bytes in base64url without padding: the sig_key of a pairing
// body, and what follows "pair:" in a key id (C4.4).
export const GENERATOR_B64URL = "BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU";

// The SHA-256 of the same 65 bytes, as lowercase hex.
export const GENERATOR_FINGERPRINT = "698bea63dc44a344663ff1429aea10842df27b6b991ef25866b2c6c02cdcc5be";

// S1's created, 2026-11-07T22:20:05Z, in milliseconds.
export const T0 = 1794090005000;

// The private key of scalar 1, as the page holds its own key: a CryptoKey that
// cannot be extracted and may only sign. d is 31 zero bytes and a 1; x and y
// are the two halves of the generator.
export function scalarOneKey(): Promise<CryptoKey> {
  const jwk = {
    kty: "EC",
    crv: "P-256",
    d: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAE",
    x: "axfR8uEsQkf4vOblY6RA8ncDfYEt6zOg9KE5RdiYwpY",
    y: "T-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU",
  };
  return crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
}
