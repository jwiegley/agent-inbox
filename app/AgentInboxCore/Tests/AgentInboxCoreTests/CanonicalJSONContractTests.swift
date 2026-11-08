import CryptoKit
import Foundation
import Testing
@testable import AgentInboxCore

/// What `CanonicalJSONTests` leaves open: each rule of C5.2 typed from the contract, what the decoder refuses (integers
/// out of range, text that is not Unicode) and the accessors. The expected bytes are written out here, never computed by
/// the code under test, and text that `String` would treat as equal after normalization is compared as bytes.
@Suite struct CanonicalJSONContractTests {
    func decode(_ text: String) throws -> JSONValue {
        try JSONDecoder().decode(JSONValue.self, from: Data(text.utf8))
    }

    func bytes(_ value: JSONValue) -> [UInt8] {
        [UInt8](CanonicalJSON.encode(value))
    }

    /// The canonical form as text, for the cases whose output is plain ASCII.
    func ascii(_ value: JSONValue) -> String {
        String(decoding: CanonicalJSON.encode(value), as: UTF8.self)
    }

    // MARK: Rules 4 and 5, strings

    @Test func controlCharactersAreEscapedByRule4() {
        // Five short escapes, and `\u00xx` in lowercase hex for the rest of U+0000 to U+001F.
        let short: [UInt32: String] = [0x08: "\\b", 0x09: "\\t", 0x0A: "\\n", 0x0C: "\\f", 0x0D: "\\r"]
        for code in UInt32(0)...0x1F {
            let expected = short[code] ?? String(format: "\\u%04x", code)
            #expect(ascii(.string(String(Unicode.Scalar(code)!))) == "\"\(expected)\"", "U+\(String(code, radix: 16))")
        }
        #expect(ascii(.string("say \"hi\" \\ done")) == #""say \"hi\" \\ done""#)
        // `"\r\n"` is one `Character` in Swift and two escapes in rule 4.
        #expect(ascii(.string("a\r\nb")) == #""a\r\nb""#)
        // A key is a string like any other.
        #expect(ascii(.object(["k\"\\\n": .null])) == #"{"k\"\\\n":null}"#)
    }

    @Test func everythingElseIsWrittenLiterally() {
        // `/`, U+007F, U+0080, the line and paragraph separators, a noncharacter and a four-byte scalar, each as its
        // own UTF-8 bytes.
        let expected: [UInt8] = [
            0x22, 0x2F, 0x7F, 0xC2, 0x80, 0xE2, 0x80, 0xA8, 0xE2, 0x80, 0xA9, 0xEF, 0xBF, 0xBF, 0xF0, 0x9F, 0x98, 0x80, 0x22,
        ]
        #expect(bytes(.string("/\u{7F}\u{80}\u{2028}\u{2029}\u{FFFF}\u{1F600}")) == expected)
    }

    @Test func textIsNeverNormalized() throws {
        // U+00E9 and `e` with U+0301 are the same text to `String` and different bytes on the wire (rule 5).
        let composed: [UInt8] = [0x22, 0xC3, 0xA9, 0x22]
        let decomposed: [UInt8] = [0x22, 0x65, 0xCC, 0x81, 0x22]
        #expect(JSONValue.string("\u{E9}") == .string("e\u{301}"))
        #expect(bytes(.string("\u{E9}")) == composed)
        #expect(bytes(.string("e\u{301}")) == decomposed)
        // The decoder keeps them apart as well, whether the input escapes the scalars or writes them out.
        for text in [#""\u00e9""#, "\"\u{E9}\""] { #expect(bytes(try decode(text)) == composed, "\(text)") }
        for text in [#""e\u0301""#, "\"e\u{301}\""] { #expect(bytes(try decode(text)) == decomposed, "\(text)") }
    }

    // MARK: Rule 2, members

    @Test func membersAreSortedByTheKeysUtf8Bytes() {
        // By bytes: "", "1", "10", "B", "a", "a" and U+0301, "b", "z", U+00E9. `String`'s `<` compares normalized text, so
        // it would put "a" and U+0301, which normalizes to U+00E1, after "z".
        let members: [String: JSONValue] = [
            "b": .int(7), "a\u{301}": .int(6), "B": .int(5), "a": .int(4), "": .int(3), "z": .int(2), "\u{E9}": .int(1),
            "10": .int(8), "1": .int(9),
        ]
        let expected = "{\"\":3,\"1\":9,\"10\":8,\"B\":5,\"a\":4,\"a\u{301}\":6,\"b\":7,\"z\":2,\"\u{E9}\":1}"
        #expect(CanonicalJSON.encode(.object(members)) == Data(expected.utf8))
    }

    // MARK: Rules 3 and 6, whitespace and integers

    @Test func containersAreCompactAndMayBeEmpty() throws {
        #expect(ascii(.array([])) == "[]")
        #expect(ascii(.object([:])) == "{}")
        #expect(ascii(.null) == "null" && ascii(.bool(true)) == "true" && ascii(.bool(false)) == "false")
        // An array keeps its order; only an object's members are sorted.
        let nested: JSONValue = .object([
            "c": .array([.int(3), .int(1), .array([.null]), .object(["k": .bool(false)])]), "a": .array([]), "b": .object([:]),
        ])
        #expect(ascii(nested) == #"{"a":[],"b":{},"c":[3,1,[null],{"k":false}]}"#)
        // Whitespace in the input never reaches the output.
        #expect(ascii(try decode("{ \"b\" : [ 1 ,\n 2 ] ,\t\"a\" : { } }")) == #"{"a":{},"b":[1,2]}"#)
    }

    @Test func integersAreShortestDecimal() throws {
        let numbers: [Int64] = [0, 1, -1, 10, -10, 100, 9_007_199_254_740_991, -9_007_199_254_740_991]
        #expect(ascii(.array(numbers.map { .int($0) })) == "[0,1,-1,10,-10,100,9007199254740991,-9007199254740991]")
        // `-0` decodes to the integer 0, which is written as `0`.
        #expect(ascii(try decode("[-0, 0]")) == "[0,0]")
        // Beyond rule 1's range, so never decoded; one built in code is written in full, neither clamped nor trapped.
        #expect(ascii(.array([.int(.max), .int(.min)])) == "[9223372036854775807,-9223372036854775808]")
    }

    // MARK: Rule 7 and the contract's vectors

    @Test func vectorD3InTheContractsAsciiForm() throws {
        // C12 prints D3's input in ASCII, with JSON escapes for the accented e, the em dash, a surrogate pair (the
        // mathematical A) and U+2028. The brief's suite writes the characters themselves; both give the same 545 bytes.
        let input = #"""
        {"v": 1, "id": "qna:9f3c0d1e2a4b", "kind": "yesno",
         "ask": "Do you want to proceed?",
         "options": [{"key": "1", "label": "Yes"}, {"key": "2", "label": "No"}],
         "command": {"text": "sudo systemctl restart ingest-worker && echo \"done\" > /tmp/\u00e9tat\n\tgrep -c '\\d' log \u2014 \ud835\udd38\u2028end",
                     "warning": "Runs as root on andoria-08"},
         "asker": {"session_id": "c3d4e5f6-1794010000", "title": "ingest-worker-2", "host": "andoria-08"},
         "router": {"row_id": "9f3c0d1e2a4b", "question_index": 0,
                    "fingerprint": "f6fb826c934fd41a8584fd5af3cf4bfa7b8f0e50eef71814cf15390175ae0bd8"},
         "binding": null}
        """#
        let result = CanonicalJSON.encode(try decode(input))
        #expect(result.count == 545 && result == Data(CanonicalJSONTests.d3Canonical.utf8))
    }

    @Test func vectorsHashToTheContractsDigests() throws {
        // The digest is the SHA-256 of the canonical bytes (rule 7); the expected values are C12's.
        func digest(_ input: String) throws -> String {
            SHA256.hash(data: CanonicalJSON.encode(try decode(input))).map { String(format: "%02x", $0) }.joined()
        }
        #expect(try digest(CanonicalJSONTests.d1Input) == "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a")
        #expect(try digest(CanonicalJSONTests.d2Input) == "988654db8b6f322e746397d2c9e1001a01aa50e4f8c1f898de6e6171b0e3dd53")
        #expect(try digest(CanonicalJSONTests.d3Input) == "c11494b3caf94189c5151f428d5d2b1efada0600d2cc48706d205b07e44bee53")
    }

    @Test func vectorS1Body() {
        // C12's S1: C3.3's answer body, 250 bytes, whose SHA-256 is the request's Content-Digest.
        let body: JSONValue = .object([
            "answer_id": .string("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"), "choice": .string("1"), "condition": .null,
            "display_digest": .string("3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a"),
            "given_at": .string("2026-11-07T22:20:05.123Z"), "hold_ms": .int(3000), "outbox": .bool(false),
            "path": .string("screen"),
        ])
        let result = CanonicalJSON.encode(body)
        #expect(result.count == 250)
        #expect(String(decoding: result, as: UTF8.self) == #"{"answer_id":"0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10","choice":"1","condition":null,"display_digest":"3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a","given_at":"2026-11-07T22:20:05.123Z","hold_ms":3000,"outbox":false,"path":"screen"}"#)
        #expect(Data(SHA256.hash(data: result)).base64EncodedString() == "8SIc4BlJkgfErkN6UTkgVJMsYI0u2+41hA6+W+A/1zY=")
    }

    // MARK: JSONValue

    @Test func decodesEveryKindOfValue() throws {
        let value = try decode(#"{"n": null, "t": true, "f": false, "i": -7, "z": 0, "s": "x", "a": [1, "two", [], {}], "o": {"k": {}}}"#)
        #expect(value == .object([
            "n": .null, "t": .bool(true), "f": .bool(false), "i": .int(-7), "z": .int(0), "s": .string("x"),
            "a": .array([.int(1), .string("two"), .array([]), .object([:])]), "o": .object(["k": .object([:])]),
        ]))
        // A boolean is never read as an integer, nor an integer as a boolean.
        #expect(try decode("[true, 1, false, 0]") == .array([.bool(true), .int(1), .bool(false), .int(0)]))
        // A bare scalar is a value, too.
        #expect(try decode("null") == .null)
        #expect(try decode("7") == .int(7))
        #expect(try decode(#""s""#) == .string("s"))
    }

    @Test func integersOutsideC5Rule1AreRefused() throws {
        // The edges of ±(2^53 − 1) are in; the next integer on either side is out.
        #expect(try decode("[9007199254740991, -9007199254740991]") == .array([.int(9_007_199_254_740_991), .int(-9_007_199_254_740_991)]))
        let refused = [
            "9007199254740992", "-9007199254740992", "9223372036854775807", "-9223372036854775808",  // in Int64, out of range
            "9223372036854775808", "-9223372036854775809", "18446744073709551615", "1e30",  // too large for Int64
            "1.5", "-0.5", "1e-2",  // not integers
        ]
        for number in refused {
            // Alone, and inside an array and an object, which fail as a whole.
            for text in [number, "[\(number)]", #"{"k": \#(number)}"#] {
                #expect(throws: DecodingError.self, "\(text)") { try decode(text) }
            }
        }
    }

    @Test func aLoneSurrogateIsRefusedNotReplaced() throws {
        // A `String` cannot hold one, and U+FFFD in its place would change the text (C0.4), so decoding throws.
        for text in [#""\ud800""#, #""\udc00""#, #""\ud800x""#, #""x\udc00""#] {
            #expect(throws: DecodingError.self, "\(text)") { try decode(text) }
        }
        // A pair is one scalar, U+1D538.
        #expect(bytes(try decode(#""\ud835\udd38""#)) == [0x22, 0xF0, 0x9D, 0x94, 0xB8, 0x22])
    }

    @Test func subscriptAndStringValue() {
        let object: JSONValue = .object(["s": .string("x"), "n": .null, "e": .string("")])
        #expect(object["s"] == .string("x"))
        // A null member is there; a missing one is not.
        #expect(object["n"] == .null)
        #expect(object["missing"] == nil)
        // Only an object has members.
        for other: JSONValue in [.null, .bool(true), .int(1), .string("s"), .array([.string("s")])] {
            #expect(other["s"] == nil)
        }
        #expect(JSONValue.string("x").stringValue == "x")
        #expect(JSONValue.string("").stringValue == "")
        for other: JSONValue in [.null, .bool(true), .int(1), .array([]), object] {
            #expect(other.stringValue == nil)
        }
    }

    @Test func codableRoundTrips() throws {
        let value: JSONValue = .object([
            "a": .array([.null, .bool(true), .int(-9_007_199_254_740_991), .string("quote \" slash \\ newline \n"), .object([:])]),
            "b": .int(0),
        ])
        #expect(try JSONDecoder().decode(JSONValue.self, from: JSONEncoder().encode(value)) == value)
        // A scalar and an array come out as plain JSON.
        let array: JSONValue = .array([.null, .bool(true), .int(7), .string("s")])
        #expect(String(decoding: try JSONEncoder().encode(array), as: UTF8.self) == #"[null,true,7,"s"]"#)
    }
}
