// Request signatures (C4) and the query's encoding (C4.2): the three headers,
// the signature base, signing and verifying with WebCrypto, the nonce, and the
// bytes a query is written in. A test under a Swift test's name is that test
// translated, from the file its block names; the others are this client's own.
// Every expected value is C12's (vector S1, and P1's point of the scalar 2), the
// contracts' own grammar or the Swift test's, never made by the code under test.
import { describe, expect, it } from "vitest";
import { encodeQuery } from "../../../src/core/crypto/query";
import type { QueryItem } from "../../../src/core/crypto/query";
import { EMPTY_DIGEST, contentDigest, newNonce, sign, signatureBase, signatureParams, verify } from "../../../src/core/crypto/sign";
import type { SignedHeaders } from "../../../src/core/crypto/sign";
import { fromBase64, fromBase64Url, fromHex, toBase64, toBase64Url, utf8 } from "../../../src/core/wire/hex";
import { parseWireTime } from "../../../src/core/wire/time";
import { GENERATOR_B64URL, GENERATOR_FINGERPRINT, GENERATOR_HEX, T0, scalarOneKey } from "../../support/keys";
import { sha256Hex } from "../../support/node";

// Vector S1 (C12): a whole request, from its body to its signature.
const S1 = {
  path: "/v1/items/qna:2b3b5c56de32/answer",
  body: '{"answer_id":"0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10","choice":"1","condition":null,"display_digest":"3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a","given_at":"2026-11-07T22:20:05.123Z","hold_ms":3000,"outbox":false,"path":"screen"}',
  digest: "sha-256=:8SIc4BlJkgfErkN6UTkgVJMsYI0u2+41hA6+W+A/1zY=:",
  params: '("@method" "@path" "@query" "content-digest");created=1794090005;keyid="7c1e2b9a40d3.sig";nonce="NmkxjQ3gLBio8-S9irAVuQ"',
  signature: "inbox=:3EpWDarkw3uWk4rHluHZqR5CD/s49oF+em/UBgQDQew40tiAne2zwdooZkazK16UX8bqL1v3GxzdLiKnHznAAw==:",
};

// C4.1's grammar of the Signature-Input and Signature headers, as the gateway matches them.
const SIGNATURE_INPUT = /^inbox=\("@method" "@path" "@query" "content-digest"\);created=([0-9]{10});keyid="([A-Za-z0-9._:-]{1,120})";nonce="([A-Za-z0-9_-]{22})"$/;
const SIGNATURE = /^inbox=:([A-Za-z0-9+/]{86}==):$/;

// S1's public key, the generator, as the 65 bytes of its uncompressed point.
const generator = fromHex(GENERATOR_HEX)!;

// P1's roster_key (C12): the uncompressed point of the private scalar 2.
const scalarTwoPoint = fromBase64Url("BHzyexiNA09-ilI4AwS1GsPAiWnid_IbNaYLSPxHZpl4B3dVENuO0EApPZrGn3Qw27p9reY86YIpngS3nSJ4c9E")!;

// S1's signature base, the five lines of C12.
function baseOfS1(): Uint8Array<ArrayBuffer> {
  return signatureBase("POST", S1.path, "", S1.digest, S1.params);
}

// A new key, as a device makes one, with its public point's 65 bytes.
async function freshKey(): Promise<{ key: CryptoKey; point: Uint8Array<ArrayBuffer> }> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  return { key: pair.privateKey, point: new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)) };
}

describe("RequestSigningTests.swift", () => {
  it("contentDigests", async () => {
    expect(await contentDigest(new Uint8Array())).toBe("sha-256=:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=:");
    expect(await contentDigest(utf8(S1.body))).toBe("sha-256=:8SIc4BlJkgfErkN6UTkgVJMsYI0u2+41hA6+W+A/1zY=:");
  });

  it("vectorS1", async () => {
    expect(utf8(S1.body).length).toBe(250);
    expect(await contentDigest(utf8(S1.body))).toBe(S1.digest);
    expect(await contentDigest(new Uint8Array())).toBe(EMPTY_DIGEST);
    expect(signatureParams(1794090005, "7c1e2b9a40d3.sig", "NmkxjQ3gLBio8-S9irAVuQ")).toBe(S1.params);
    const base = signatureBase("POST", S1.path, "", S1.digest, S1.params);
    expect(base.length).toBe(285);
    expect(sha256Hex(base)).toBe("4ccabcd09319bf1d7c909b039e424635a5f34fdc0186944d0e2ce8543d30bbfa");
    // WebCrypto verifies the contracts' signature.
    expect(await verify(base, S1.signature, fromHex(GENERATOR_HEX)!)).toBe(true);
  });

  // The Swift makes the key from its scalar and reads the point off it. A
  // private CryptoKey gives no point, so the key's point is shown by what it
  // signs: only the scalar 1 signs what verifies under the generator.
  it("scalarOneKey", async () => {
    expect(generator.length).toBe(65);
    expect(toBase64Url(generator)).toBe("BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU");
    expect(GENERATOR_B64URL).toBe("BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU");
    const key = await scalarOneKey();
    const message = utf8("x");
    const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, message));
    expect(raw.length).toBe(64);
    expect(await verify(message, "inbox=:" + toBase64(raw) + ":", generator)).toBe(true);
    expect(await verify(message, "inbox=:" + toBase64(raw) + ":", scalarTwoPoint)).toBe(false);
  });

  it("signsWhatItVerifies", async () => {
    const { key, point } = await freshKey();
    const nonce = newNonce();
    expect(nonce).toMatch(/^[A-Za-z0-9_-]{22}$/);
    const h = await sign({ method: "GET", path: "/v1/sync", query: "after=0&limit=500", body: new Uint8Array(),
                           keyId: "7c1e2b9a40d3.sig", created: 1794090005, nonce, key });
    expect(h["Signature-Input"]).toMatch(SIGNATURE_INPUT);
    expect(h.Signature).toMatch(SIGNATURE);
    const base = signatureBase("GET", "/v1/sync", "after=0&limit=500", h["Content-Digest"], h["Signature-Input"].slice(6));
    expect(await verify(base, h.Signature, point)).toBe(true);
  });

  it("queryEncoding", () => {
    expect(encodeQuery([["after", "1042"], ["ids", "qna:a,qna:b"], ["q", "caf\u00e9 x+y"]])).toBe("after=1042&ids=qna:a,qna:b&q=caf%C3%A9%20x%2By");
  });
});

describe("RequestSigningContractTests.swift", () => {
  it("signReproducesVectorS1ButItsRandomizedSignature", async () => {
    const h = await sign({ method: "POST", path: S1.path, query: "", body: utf8(S1.body), keyId: "7c1e2b9a40d3.sig",
                           created: 1794090005, nonce: "NmkxjQ3gLBio8-S9irAVuQ", key: await scalarOneKey() });
    expect(h["Content-Digest"]).toBe(S1.digest);
    expect(h["Signature-Input"]).toBe("inbox=" + S1.params);
    expect(h.Signature).toMatch(/^inbox=:[A-Za-z0-9+/]{86}==:$/);
    expect(h.Signature).not.toBe(S1.signature);
    expect(await verify(signatureBase("POST", S1.path, "", S1.digest, S1.params), h.Signature, fromHex(GENERATOR_HEX)!)).toBe(true);
    // The Swift's fields: the three headers by name, and no fourth.
    const fields: SignedHeaders = { "Content-Digest": S1.digest, "Signature-Input": "inbox=" + S1.params, Signature: h.Signature };
    expect(h).toEqual(fields);
  });

  it("theQueryIsSigned", async () => {
    const params = signatureParams(1794090005, "7c1e2b9a40d3.sig", "NmkxjQ3gLBio8-S9irAVuQ");
    const base = signatureBase("GET", "/v1/sync", "after=0&limit=500", await contentDigest(new Uint8Array()), params);
    expect(base).toEqual(utf8([
      '"@method": GET',
      '"@path": /v1/sync',
      '"@query": ?after=0&limit=500',
      '"content-digest": sha-256=:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=:',
      '"@signature-params": ("@method" "@path" "@query" "content-digest");created=1794090005;keyid="7c1e2b9a40d3.sig";nonce="NmkxjQ3gLBio8-S9irAVuQ"',
    ].join("\n")));
    const { key, point } = await freshKey();
    const h = await sign({ method: "GET", path: "/v1/sync", query: "after=0&limit=500", body: new Uint8Array(), keyId: "7c1e2b9a40d3.sig",
                           created: 1794090005, nonce: "NmkxjQ3gLBio8-S9irAVuQ", key });
    expect(await verify(base, h.Signature, point)).toBe(true);
    const otherQuery = signatureBase("GET", "/v1/sync", "after=1&limit=500", h["Content-Digest"], params);
    expect(await verify(otherQuery, h.Signature, point)).toBe(false);
  });

  it("verifyRefusesAnotherKeyOrBase", async () => {
    const base = baseOfS1();
    expect(await verify(base, S1.signature, generator)).toBe(true);
    expect(scalarTwoPoint.length).toBe(65);
    expect(await verify(base, S1.signature, scalarTwoPoint)).toBe(false);
    const text = new TextDecoder().decode(base);
    expect(text).toContain("POST");
    for (const other of [utf8(text + "\n"), base.slice(0, -1), utf8(text.replace("POST", "PUT"))])
      expect(await verify(other, S1.signature, generator), new TextDecoder().decode(other)).toBe(false);
    // The generator's compressed point: 03, its y being odd, and then its x.
    const compressed = fromHex("03" + GENERATOR_HEX.slice(2, 66))!;
    const offTheCurve = new Uint8Array(65).fill(1);
    offTheCurve[0] = 4;
    for (const point of [new Uint8Array(), generator.slice(1), compressed, offTheCurve])
      expect(await verify(base, S1.signature, point), String(point.length)).toBe(false);
  });

  it("verifyTakesTheSignatureHeaderOnlyInItsOneForm", async () => {
    const b64 = S1.signature.slice("inbox=:".length, -1);
    const raw = fromBase64(b64)!;
    const sThenR = toBase64(new Uint8Array([...raw.slice(32), ...raw.slice(0, 32)]));
    const urlAlphabet = b64.replace(/\+/g, "-").replace(/\//g, "_");
    expect(b64.length).toBe(88);
    expect(raw.length).toBe(64);
    expect(urlAlphabet).not.toBe(b64);
    const headers = [
      ":" + b64 + ":", "sig1=:" + b64 + ":", "inbox=:" + b64, "inbox=" + b64, " inbox=:" + b64 + ":", "inbox=:" + b64 + ": ",
      "inbox=:" + b64.slice(0, -2) + ":",
      "inbox=:" + urlAlphabet + ":", "inbox=:" + toBase64(new Uint8Array(63)) + ":", "inbox=:" + toBase64(new Uint8Array(64)) + ":",
      "inbox=:" + sThenR + ":", "inbox=:" + b64 + ":, inbox=:" + b64 + ":",
      // A decoder that forgives padding reads a third = as the same 64 bytes; C4.1's grammar refuses it.
      "inbox=:" + b64 + "=:",
    ];
    expect(headers).toHaveLength(13);
    for (const header of headers) expect(await verify(baseOfS1(), header, generator), header).toBe(false);
  });

  it("everyNonceIsNewAndSpellsSixteenBytes", () => {
    const nonces = Array.from({ length: 64 }, () => newNonce());
    expect(new Set(nonces).size).toBe(nonces.length);
    for (const nonce of nonces) {
      const standard = nonce.replace(/-/g, "+").replace(/_/g, "/") + "==";
      expect(nonce, nonce).toMatch(/^[A-Za-z0-9_-]{22}$/);
      expect(fromBase64(standard)?.length, nonce).toBe(16);
    }
  });

  // Without the Swift's <device>.roster: a web device has no roster key (E3).
  it("everyKeyIdFormFitsTheGatewaysGrammar", () => {
    const pair = "pair:" + toBase64Url(generator);
    expect(pair.length).toBe(92);
    for (const keyId of ["7c1e2b9a40d3.sig", pair]) {
      const input = "inbox=" + signatureParams(1794090005, keyId, newNonce());
      expect(SIGNATURE_INPUT.exec(input)?.[2], keyId).toBe(keyId);
    }
  });

  it("queryEncodingOfEveryASCIIByte", () => {
    const kept = new Set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~:,");
    for (let b = 0; b < 128; b++) {
      const ch = String.fromCharCode(b), want = kept.has(ch) ? ch : "%" + b.toString(16).toUpperCase().padStart(2, "0");
      expect(encodeQuery([[ch, ch]]), String(b)).toBe(want + "=" + want);
    }
  });

  it("queryEncodingKeepsTheItemsTextAndOrder", () => {
    expect(encodeQuery([])).toBe("");
    expect(encodeQuery([["q", ""]])).toBe("q=");
    expect(encodeQuery([["q", "e\u0301 \u00e9 \u{1F642}"]])).toBe("q=e%CC%81%20%C3%A9%20%F0%9F%99%82");
    expect(encodeQuery([["b", "1"], ["a", "2"]])).toBe("b=1&a=2");
    expect(encodeQuery([["after", "0"], ["limit", "500"], ["audit_after", "0"], ["build", "dev"]])).toBe("after=0&limit=500&audit_after=0&build=dev");
    expect(encodeQuery([["since", "2026-10-08T22:20:05.123Z"]])).toBe("since=2026-10-08T22:20:05.123Z");
    expect(encodeQuery([["q", 'fix: 50% of "tests" & more']])).toBe("q=fix:%2050%25%20of%20%22tests%22%20%26%20more");
  });
});

describe("request signing, what the cases above leave open", () => {
  it("the test key's values are C12's: its point, the hash of its point and S1's moment", async () => {
    expect(GENERATOR_HEX).toHaveLength(130);
    expect(toBase64Url(generator)).toBe(GENERATOR_B64URL);
    expect(sha256Hex(generator)).toBe(GENERATOR_FINGERPRINT);
    expect(T0).toBe(1794090005 * 1000);
    expect(parseWireTime("2026-11-07T22:20:05.000Z")).toBe(T0);
    const key = await scalarOneKey();
    expect([key.type, key.extractable, key.usages]).toEqual(["private", false, ["sign"]]);
    expect(key.algorithm).toEqual({ name: "ECDSA", namedCurve: "P-256" });
  });

  it("the empty body's digest is C4.1's, and each digest has the gateway's form", async () => {
    expect(EMPTY_DIGEST).toBe("sha-256=:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=:");
    for (const body of [new Uint8Array(), utf8(S1.body), new Uint8Array(70000).fill(0xff)])
      expect(await contentDigest(body), String(body.length)).toMatch(/^sha-256=:([A-Za-z0-9+/]{43}=):$/);
  });

  it("the base's query line is ? and the query as given, and no line is added or encoded", () => {
    const lines = (query: string): string[] => new TextDecoder().decode(signatureBase("GET", "/v1/history", query, EMPTY_DIGEST, "p")).split("\n");
    expect(lines("")).toEqual(['"@method": GET', '"@path": /v1/history', '"@query": ?', '"content-digest": ' + EMPTY_DIGEST, '"@signature-params": p']);
    const query = encodeQuery([["q", 'fix: 50% of "tests" & more'], ["limit", "50"]]);
    expect(lines(query)[2]).toBe('"@query": ?q=fix:%2050%25%20of%20%22tests%22%20%26%20more&limit=50');
    expect(lines(query)).toHaveLength(5);
  });

  it("a signature is made anew each time, over the same request", async () => {
    const request = { method: "GET", path: "/v1/sync", query: "", body: new Uint8Array(), keyId: "7c1e2b9a40d3.sig",
                      created: 1794090005, nonce: "NmkxjQ3gLBio8-S9irAVuQ", key: await scalarOneKey() };
    const first = await sign(request), second = await sign(request);
    expect(first.Signature).not.toBe(second.Signature);
    const base = signatureBase("GET", "/v1/sync", "", EMPTY_DIGEST, S1.params);
    expect(first["Content-Digest"]).toBe(EMPTY_DIGEST);
    for (const h of [first, second]) expect(await verify(base, h.Signature, generator)).toBe(true);
  });

  it("verify refuses a header with a line break after it, and one whose last character spells stray bits", async () => {
    const b64 = S1.signature.slice("inbox=:".length, -1);
    expect(await verify(baseOfS1(), S1.signature + "\n", generator)).toBe(false);
    expect(await verify(baseOfS1(), "\n" + S1.signature, generator)).toBe(false);
    // The 86th character, w, carries four bits beyond the 64th byte, all zero; x sets the last of them.
    expect(b64.charAt(85)).toBe("w");
    expect(await verify(baseOfS1(), "inbox=:" + b64.slice(0, 85) + "x==:", generator)).toBe(false);
  });

  it("a query's name is encoded as its value is, and each scalar as its UTF-8 bytes", () => {
    const item: QueryItem = ["a b&c", "d=e"];
    expect(encodeQuery([item])).toBe("a%20b%26c=d%3De");
    expect(encodeQuery([["q", "\u007f\u0080\u07ff\u0800\uffff"]])).toBe("q=%7F%C2%80%DF%BF%E0%A0%80%EF%BF%BF");
    expect(encodeQuery([["q", "a"], ["q", "a"]])).toBe("q=a&q=a");
  });

  // The closing wave's S8 (the whole-branch review, bytes 7).
  it("aLoneSurrogateInAQueryIsRefusedNotEncodedAsUFFFD", () => {
    // Half of a pair, as a paste cut in the middle of an emoji leaves it: utf8 would write EF BF BD, another text than the one typed.
    for (const text of ["\uD83D", "a\uDE42", "\uDE42\uD83D", "ok \uD800 ok"]) {
      expect(() => encodeQuery([["q", text]]), "value").toThrow(RangeError);
      expect(() => encodeQuery([[text, "1"]]), "name").toThrow(RangeError);
    }
    // A whole pair is one character, and goes as its four bytes.
    expect(encodeQuery([["q", "\uD83D\uDE42"]])).toBe("q=%F0%9F%99%82");
  });
});
