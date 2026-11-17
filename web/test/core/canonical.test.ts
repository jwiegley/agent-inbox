// Canonical JSON (C5.2): the bytes the display digest hashes and a request's
// signature covers. A test under a Swift test's name is that test translated,
// from the file its block names; the others are this client's own. Every
// expected value is written out here or is C12's, never made by the code
// under test.
import { describe, expect, it } from "vitest";
import { CanonicalError, canonicalBytes } from "../../src/core/canonical";
import { DecodeError } from "../../src/core/wire/decode";
import { toHex } from "../../src/core/wire/hex";
import { parseJson } from "../../src/core/wire/json";
import type { JsonValue } from "../../src/core/wire/json";
import { readText, sha256Hex } from "../support/node";

const text = (v: JsonValue) => new TextDecoder().decode(canonicalBytes(v));
const bytes = (v: JsonValue) => Array.from(canonicalBytes(v));
// A value the types forbid, as code that went around them would hand it over.
const planted = (v: unknown) => v as JsonValue;

const D1 = { v: 1, id: "qna:2b3b5c56de32", kind: "poll", ask: "Write the migration for file (2) only, or both?",
  options: [{ key: "1", label: "File (2) only" }, { key: "2", label: "Both files \u2014 one migration" },
            { key: "3", label: "Neither: leave caf\u00e9 as is" }],
  command: null, asker: { session_id: "0a1b2c3d-1794000000", title: "ares-pipeline", host: "hera" },
  router: { row_id: "2b3b5c56de32", question_index: 0, fingerprint: "99d8d7b10cd725c95e3cd3f80421c948bb29418ccb9204daae140c10f1fc04c5" },
  binding: null };

const D2 = { v: 1, id: "stq:nix-steward:nix-4", kind: "poll", ask: "pin nixpkgs to 24.11",
  options: [{ key: "A", label: "pin" }, { key: "B", label: "follow unstable" }],
  command: null, asker: { session_id: "5e6f7a8b-1794003600", title: "nix-steward", host: "hera" },
  router: null, binding: null };

// C12's D3 but for its command, which each test gives in its own spelling.
const d3 = (command: JsonValue) => ({ v: 1, id: "qna:9f3c0d1e2a4b", kind: "yesno", ask: "Do you want to proceed?",
  options: [{ key: "1", label: "Yes" }, { key: "2", label: "No" }],
  command, asker: { session_id: "c3d4e5f6-1794010000", title: "ingest-worker-2", host: "andoria-08" },
  router: { row_id: "9f3c0d1e2a4b", question_index: 0, fingerprint: "f6fb826c934fd41a8584fd5af3cf4bfa7b8f0e50eef71814cf15390175ae0bd8" },
  binding: null });

// D3's canonical text. The line feed, the tab, the quotes and the backslash are
// the escapes of rule 4; U+00E9, U+2014, U+1D538 and U+2028 are the characters.
const D3_CANONICAL = '{"ask":"Do you want to proceed?","asker":{"host":"andoria-08","session_id":"c3d4e5f6-1794010000","title":"ingest-worker-2"},"binding":null,"command":{"text":"sudo systemctl restart ingest-worker && echo \\"done\\" > /tmp/\u00e9tat\\n\\tgrep -c \'\\\\d\' log \u2014 \u{1D538}\u2028end","warning":"Runs as root on andoria-08"},"id":"qna:9f3c0d1e2a4b","kind":"yesno","options":[{"key":"1","label":"Yes"},{"key":"2","label":"No"}],"router":{"fingerprint":"f6fb826c934fd41a8584fd5af3cf4bfa7b8f0e50eef71814cf15390175ae0bd8","question_index":0,"row_id":"9f3c0d1e2a4b"},"v":1}';

// D3's input as C12 prints it, in ASCII with JSON's escapes: the text of a document, not a value.
const D3_ASCII = String.raw`
{"v": 1, "id": "qna:9f3c0d1e2a4b", "kind": "yesno",
 "ask": "Do you want to proceed?",
 "options": [{"key": "1", "label": "Yes"}, {"key": "2", "label": "No"}],
 "command": {"text": "sudo systemctl restart ingest-worker && echo \"done\" > /tmp/\u00e9tat\n\tgrep -c '\\d' log \u2014 \ud835\udd38\u2028end",
             "warning": "Runs as root on andoria-08"},
 "asker": {"session_id": "c3d4e5f6-1794010000", "title": "ingest-worker-2", "host": "andoria-08"},
 "router": {"row_id": "9f3c0d1e2a4b", "question_index": 0,
            "fingerprint": "f6fb826c934fd41a8584fd5af3cf4bfa7b8f0e50eef71814cf15390175ae0bd8"},
 "binding": null}
`;

describe("CanonicalJSONTests.swift", () => {
  it("vectorD1", () => {
    expect(text(D1)).toBe('{"ask":"Write the migration for file (2) only, or both?","asker":{"host":"hera","session_id":"0a1b2c3d-1794000000","title":"ares-pipeline"},"binding":null,"command":null,"id":"qna:2b3b5c56de32","kind":"poll","options":[{"key":"1","label":"File (2) only"},{"key":"2","label":"Both files \u2014 one migration"},{"key":"3","label":"Neither: leave caf\u00e9 as is"}],"router":{"fingerprint":"99d8d7b10cd725c95e3cd3f80421c948bb29418ccb9204daae140c10f1fc04c5","question_index":0,"row_id":"2b3b5c56de32"},"v":1}');
    expect(canonicalBytes(D1).length).toBe(497);
    expect(sha256Hex(canonicalBytes(D1))).toBe("3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a");
  });

  it("vectorD2", () => {
    expect(text(D2)).toBe('{"ask":"pin nixpkgs to 24.11","asker":{"host":"hera","session_id":"5e6f7a8b-1794003600","title":"nix-steward"},"binding":null,"command":null,"id":"stq:nix-steward:nix-4","kind":"poll","options":[{"key":"A","label":"pin"},{"key":"B","label":"follow unstable"}],"router":null,"v":1}');
    expect(canonicalBytes(D2).length).toBe(280);
    expect(sha256Hex(canonicalBytes(D2))).toBe("988654db8b6f322e746397d2c9e1001a01aa50e4f8c1f898de6e6171b0e3dd53");
  });

  it("vectorD3", () => {
    const command = { text: "sudo systemctl restart ingest-worker && echo \"done\" > /tmp/\u00e9tat\n\tgrep -c '\\d' log \u2014 \ud835\udd38\u2028end",
                      warning: "Runs as root on andoria-08" };
    const result = canonicalBytes(d3(command));
    expect(result.length).toBe(545);
    expect(text(d3(command))).toBe(D3_CANONICAL);
    // The bytes beyond ASCII, in their order: U+00E9, U+2014, U+1D538 and U+2028, each written as itself.
    expect(Array.from(result).filter((byte) => byte > 0x7f))
      .toEqual([0xc3, 0xa9, 0xe2, 0x80, 0x94, 0xf0, 0x9d, 0x94, 0xb8, 0xe2, 0x80, 0xa8]);
    // The line feed and the tab are the two characters of their escapes, and no byte of the output is either.
    expect(text(d3(command))).toContain("/tmp/\u00e9tat\\n\\tgrep");
    expect(result.includes(0x0a) || result.includes(0x09)).toBe(false);
    expect(sha256Hex(result)).toBe("c11494b3caf94189c5151f428d5d2b1efada0600d2cc48706d205b07e44bee53");
  });

  it("escapesAndIntegers", () => {
    const v = { b: "\u0000\u0008\u001f/\u007f", a: -5, B: 9007199254740991 };
    expect(text(v)).toBe('{"B":9007199254740991,"a":-5,"b":"\\u0000\\b\\u001f/\u007f"}');
  });

  it("rejectsFloats", () => {
    expect(() => parseJson("[1.5]")).toThrow(DecodeError);
    // One built in code is refused as well, and never written.
    expect(() => canonicalBytes([1.5])).toThrow(CanonicalError);
  });
});

describe("CanonicalJSONContractTests.swift", () => {
  it("controlCharactersAreEscapedByRule4", () => {
    expect(text("\u0000\u0001\u0008\u0009\u000a\u000b\u000c\u000d\u001f")).toBe('"\\u0000\\u0001\\b\\t\\n\\u000b\\f\\r\\u001f"');
    expect(text('"\\/\u007f\u2028\u2029\u0085')).toBe('"\\"\\\\/\u007f\u2028\u2029\u0085"');
    // Five short escapes, and \u00xx in lowercase hex for the rest of U+0000 to U+001F.
    const short = new Map([[0x08, "\\b"], [0x09, "\\t"], [0x0a, "\\n"], [0x0c, "\\f"], [0x0d, "\\r"]]);
    for (let code = 0; code <= 0x1f; code += 1) {
      const expected = short.get(code) ?? "\\u" + code.toString(16).padStart(4, "0");
      expect(text(String.fromCharCode(code)), "U+" + code.toString(16)).toBe('"' + expected + '"');
    }
    expect(text('say "hi" \\ done')).toBe('"say \\"hi\\" \\\\ done"');
    // A carriage return and a line feed are two escapes, side by side.
    expect(text("a\r\nb")).toBe('"a\\r\\nb"');
    // A key is a string like any other.
    expect(text({ 'k"\\\n': null })).toBe('{"k\\"\\\\\\n":null}');
  });

  it("everythingElseIsWrittenLiterally", () => {
    // "/", U+007F, U+0080, the line and paragraph separators, a noncharacter and a four-byte scalar, each as its
    // own UTF-8 bytes.
    const expected = [0x22, 0x2f, 0x7f, 0xc2, 0x80, 0xe2, 0x80, 0xa8, 0xe2, 0x80, 0xa9, 0xef, 0xbf, 0xbf, 0xf0, 0x9f, 0x98, 0x80, 0x22];
    expect(bytes("/\u007f\u0080\u2028\u2029\uffff\u{1F600}")).toEqual(expected);
  });

  it("textIsNeverNormalized", () => {
    // U+00E9 and "e" with U+0301 are one text once normalized, and different bytes on the wire (rule 5).
    const composed = [0x22, 0xc3, 0xa9, 0x22];
    const decomposed = [0x22, 0x65, 0xcc, 0x81, 0x22];
    expect("e\u0301".normalize("NFC")).toBe("\u00e9");
    expect(bytes("\u00e9")).toEqual(composed);
    expect(bytes("e\u0301")).toEqual(decomposed);
    // The decoder keeps them apart as well, whether the input escapes the scalars or writes them out.
    for (const input of ['"\\u00e9"', '"\u00e9"']) expect(bytes(parseJson(input)), input).toEqual(composed);
    for (const input of ['"e\\u0301"', '"e\u0301"']) expect(bytes(parseJson(input)), input).toEqual(decomposed);
  });

  it("membersAreSortedByTheKeysUtf8Bytes", () => {
    // By bytes: "", "1", "10", "B", "a", "a" and U+0301, "b", "z", U+00E9. An object of JavaScript gives "1" and "10"
    // first, whatever the order they were written in, and a sort of normalized text would put "a" and U+0301 after "z".
    const members = { b: 7, "a\u0301": 6, B: 5, a: 4, "": 3, z: 2, "\u00e9": 1, "10": 8, "1": 9 };
    const expected = '{"":3,"1":9,"10":8,"B":5,"a":4,"a\u0301":6,"b":7,"z":2,"\u00e9":1}';
    expect(bytes(members)).toEqual(Array.from(new TextEncoder().encode(expected)));
  });

  it("containersAreCompactAndMayBeEmpty", () => {
    expect(text([])).toBe("[]");
    expect(text({})).toBe("{}");
    expect(text(null)).toBe("null");
    expect(text(true)).toBe("true");
    expect(text(false)).toBe("false");
    // An array keeps its order; only an object's members are sorted.
    const nested = { c: [3, 1, [null], { k: false }], a: [], b: {} };
    expect(text(nested)).toBe('{"a":[],"b":{},"c":[3,1,[null],{"k":false}]}');
    // Whitespace in the input never reaches the output.
    expect(text(parseJson('{ "b" : [ 1 ,\n 2 ] ,\t"a" : { } }'))).toBe('{"a":{},"b":[1,2]}');
  });

  it("integersAreShortestDecimal", () => {
    const numbers = [0, 1, -1, 10, -10, 100, 9007199254740991, -9007199254740991];
    expect(text(numbers)).toBe("[0,1,-1,10,-10,100,9007199254740991,-9007199254740991]");
    // "-0" decodes to the number -0 here, which is written as "0".
    expect(text(parseJson("[-0, 0]"))).toBe("[0,0]");
  });

  it("vectorD3InTheContractsAsciiForm", () => {
    // C12 prints D3's input in ASCII, with JSON escapes for the accented e, the em dash, a surrogate pair (the
    // mathematical A) and U+2028. vectorD3 writes the same value as an object; both give the same 545 bytes.
    const result = canonicalBytes(parseJson(D3_ASCII));
    expect(result.length).toBe(545);
    expect(Array.from(result)).toEqual(Array.from(new TextEncoder().encode(D3_CANONICAL)));
  });

  it("vectorsHashToTheContractsDigests", () => {
    // The digest is the SHA-256 of the canonical bytes (rule 7); the expected values are C12's.
    const digest = (input: JsonValue) => sha256Hex(canonicalBytes(input));
    expect(digest(D1)).toBe("3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a");
    expect(digest(D2)).toBe("988654db8b6f322e746397d2c9e1001a01aa50e4f8c1f898de6e6171b0e3dd53");
    expect(digest(parseJson(D3_ASCII))).toBe("c11494b3caf94189c5151f428d5d2b1efada0600d2cc48706d205b07e44bee53");
  });

  it("vectorS1Body", () => {
    // C12's S1: C3.3's answer body, 250 bytes. Its SHA-256 is the request's Content-Digest, which the signing's
    // own test holds.
    const body = { answer_id: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", choice: "1", condition: null,
      display_digest: "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a",
      given_at: "2026-11-07T22:20:05.123Z", hold_ms: 3000, outbox: false, path: "screen" };
    expect(canonicalBytes(body).length).toBe(250);
    expect(text(body)).toBe('{"answer_id":"0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10","choice":"1","condition":null,"display_digest":"3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a","given_at":"2026-11-07T22:20:05.123Z","hold_ms":3000,"outbox":false,"path":"screen"}');
  });

  it("aLoneSurrogateIsRefusedNotReplaced", () => {
    expect(() => canonicalBytes("a\ud800b")).toThrow(CanonicalError);
    expect(() => canonicalBytes({ "\udc00": 1 })).toThrow(CanonicalError);
    expect(Array.from(canonicalBytes("\ud83d\ude42"))).toEqual([0x22, 0xf0, 0x9f, 0x99, 0x82, 0x22]);
    // A decoded pair is one scalar, U+1D538.
    expect(bytes(parseJson('"\\ud835\\udd38"'))).toEqual([0x22, 0xf0, 0x9d, 0x94, 0xb8, 0x22]);
  });
});

describe("canonical JSON, this client's own", () => {
  it("membersAreSortedByTheKeysUtf8BytesNotByCodeUnits", () => {
    // U+FB00 is ef ac 80 and U+1F600 is f0 9f 98 80: bytes put U+FB00 first, UTF-16 code units (d83d before fb00) the other way.
    expect(text({ "\u{1F600}": 1, "\uFB00": 2 })).toBe('{"\uFB00":2,"\u{1F600}":1}');
    expect(text({ b: 1, a: 2, B: 3, aa: 4, "": 5 })).toBe('{"":5,"B":3,"a":2,"aa":4,"b":1}');
  });

  it("integersAreShortestDecimalAndNothingElseIsANumber", () => {
    expect(text([0, -0, 7, -7, 9007199254740991, -9007199254740991])).toBe("[0,0,7,-7,9007199254740991,-9007199254740991]");
    for (const bad of [1.5, 9007199254740992, NaN, Infinity, -Infinity, 1e21]) expect(() => canonicalBytes(bad), String(bad)).toThrow(CanonicalError);
  });

  it("the gateway's three digest vectors", () => {
    const vectors = JSON.parse(readText("test/fixtures/digest/digest_vectors.json")) as { input: JsonValue; sha256: string }[];
    expect(vectors.length).toBe(3);
    for (const v of vectors) expect(sha256Hex(canonicalBytes(v.input))).toBe(v.sha256);
  });

  it("whatIsNoJsonValueIsRefusedWhereverItStands", () => {
    class Card { readonly ask = "x"; }
    const strangers: [string, unknown][] = [
      ["undefined", undefined], ["a function", () => 1], ["a bigint", 7n], ["a symbol", Symbol("s")],
      ["a Date", new Date(0)], ["a Map", new Map([["k", 1]])], ["bytes", new Uint8Array([1])], ["an instance", new Card()],
    ];
    for (const [label, stranger] of strangers) {
      // Alone, and inside an array and an object, which fail as a whole.
      for (const value of [stranger, [1, stranger], { k: stranger }])
        expect(() => canonicalBytes(planted(value)), label).toThrow(CanonicalError);
    }
    // An array's hole holds no value either.
    expect(() => canonicalBytes(planted([1, , 3]))).toThrow(CanonicalError);
    // An object made without a prototype is a plain one, and "__proto__" a key like any other.
    const bare: { [key: string]: JsonValue } = Object.create(null) as { [key: string]: JsonValue };
    bare.b = 1;
    bare.a = [true];
    expect(text(bare)).toBe('{"a":[true],"b":1}');
    expect(text(parseJson('{"__proto__": 1, "constructor": 2}'))).toBe('{"__proto__":1,"constructor":2}');
  });

  it("anErrorHoldsNothingOfTheValueItRefused", () => {
    // What is refused can be an item's text or a key of it, and no error may hold either (C1.6).
    const refusals: unknown[] = [];
    for (const value of ["the ask \ud800 itself", { "the key \udc00": 1 }, [123456.5], planted({ "the key": undefined })]) {
      try { canonicalBytes(value); } catch (e) { refusals.push(e); }
    }
    expect(refusals).toHaveLength(4);
    for (const refusal of refusals) {
      expect(refusal).toBeInstanceOf(CanonicalError);
      const error = refusal as CanonicalError;
      expect(error.name).toBe("CanonicalError");
      expect(/the ask|the key|123456/.test(error.message), error.message).toBe(false);
    }
  });
});

// The closing wave's S9: the agreement with the gateway's own canonical_json,
// which the whole-branch review found on three thousand inputs, pinned on
// about three hundred of them. test/support/canonical_differential.py made
// the fixture with the gateway's Python (web/README.md says how).
describe("the gateway's own bytes (canonical_differential.json)", () => {
  interface Row { note: string; input: string; hex: string | null; refused: string | null; safe: boolean }

  it("canonicalBytesAreTheGatewaysOnEveryStressInput", () => {
    const rows = JSON.parse(readText("test/fixtures/canonical_differential.json")) as Row[];
    expect(rows.length).toBeGreaterThanOrEqual(290);
    let same = 0, bothRefuse = 0, clientAlone = 0;
    for (const [index, row] of rows.entries()) {
      const label = String(index) + ": " + row.note;
      // The value as JSON.parse gives it, a lone surrogate and a number the wire does not carry included.
      const value = planted(JSON.parse(row.input));
      if (row.hex !== null && row.safe) {
        expect(toHex(canonicalBytes(value)), label).toBe(row.hex);
        same += 1;
      } else {
        // What the gateway refuses, a float and a lone surrogate, the client refuses; and an integer beyond
        // 2^53 - 1, which the gateway's Python writes, is no number of the wire (C5.2's rule 1).
        expect(() => canonicalBytes(value), label).toThrow(CanonicalError);
        if (row.hex === null) bothRefuse += 1;
        else clientAlone += 1;
      }
    }
    expect([same, bothRefuse, clientAlone]).toEqual([284, 6, 6]);
    // The rows are what their notes say: both sides refuse the lone surrogates and the floats, by the gateway's own errors.
    expect(rows.filter((row) => row.hex === null).map((row) => row.refused).sort()).toEqual(
      ["TypeError", "TypeError", "UnicodeEncodeError", "UnicodeEncodeError", "UnicodeEncodeError", "UnicodeEncodeError"]);
    // And what parseJson takes, canonicalBytes writes: no row is read from the wire and then refused.
    for (const row of rows) {
      let read = true;
      try { parseJson(row.input); } catch { read = false; }
      expect(read, row.note).toBe(row.hex !== null && row.safe);
    }
  });
});
