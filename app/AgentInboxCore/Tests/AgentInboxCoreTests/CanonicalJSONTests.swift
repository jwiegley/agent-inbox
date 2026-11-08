import Foundation
import Testing
@testable import AgentInboxCore

@Suite struct CanonicalJSONTests {
    static let d1Input = #"{"v": 1, "id": "qna:2b3b5c56de32", "kind": "poll", "ask": "Write the migration for file (2) only, or both?", "options": [{"key": "1", "label": "File (2) only"}, {"key": "2", "label": "Both files — one migration"}, {"key": "3", "label": "Neither: leave café as is"}], "command": null, "asker": {"session_id": "0a1b2c3d-1794000000", "title": "ares-pipeline", "host": "hera"}, "router": {"row_id": "2b3b5c56de32", "question_index": 0, "fingerprint": "99d8d7b10cd725c95e3cd3f80421c948bb29418ccb9204daae140c10f1fc04c5"}, "binding": null}"#
    static let d1Canonical = #"{"ask":"Write the migration for file (2) only, or both?","asker":{"host":"hera","session_id":"0a1b2c3d-1794000000","title":"ares-pipeline"},"binding":null,"command":null,"id":"qna:2b3b5c56de32","kind":"poll","options":[{"key":"1","label":"File (2) only"},{"key":"2","label":"Both files — one migration"},{"key":"3","label":"Neither: leave café as is"}],"router":{"fingerprint":"99d8d7b10cd725c95e3cd3f80421c948bb29418ccb9204daae140c10f1fc04c5","question_index":0,"row_id":"2b3b5c56de32"},"v":1}"#
    static let d2Input = #"{"v": 1, "id": "stq:nix-steward:nix-4", "kind": "poll", "ask": "pin nixpkgs to 24.11", "options": [{"key": "A", "label": "pin"}, {"key": "B", "label": "follow unstable"}], "command": null, "asker": {"session_id": "5e6f7a8b-1794003600", "title": "nix-steward", "host": "hera"}, "router": null, "binding": null}"#
    static let d2Canonical = #"{"ask":"pin nixpkgs to 24.11","asker":{"host":"hera","session_id":"5e6f7a8b-1794003600","title":"nix-steward"},"binding":null,"command":null,"id":"stq:nix-steward:nix-4","kind":"poll","options":[{"key":"A","label":"pin"},{"key":"B","label":"follow unstable"}],"router":null,"v":1}"#
    static let d3Input = #"{"v": 1, "id": "qna:9f3c0d1e2a4b", "kind": "yesno", "ask": "Do you want to proceed?", "options": [{"key": "1", "label": "Yes"}, {"key": "2", "label": "No"}], "command": {"text": "sudo systemctl restart ingest-worker && echo \"done\" > /tmp/état\n\tgrep -c '\\d' log — 𝔸 end", "warning": "Runs as root on andoria-08"}, "asker": {"session_id": "c3d4e5f6-1794010000", "title": "ingest-worker-2", "host": "andoria-08"}, "router": {"row_id": "9f3c0d1e2a4b", "question_index": 0, "fingerprint": "f6fb826c934fd41a8584fd5af3cf4bfa7b8f0e50eef71814cf15390175ae0bd8"}, "binding": null}"#
    static let d3Canonical = #"{"ask":"Do you want to proceed?","asker":{"host":"andoria-08","session_id":"c3d4e5f6-1794010000","title":"ingest-worker-2"},"binding":null,"command":{"text":"sudo systemctl restart ingest-worker && echo \"done\" > /tmp/état\n\tgrep -c '\\d' log — 𝔸\#u{2028}end","warning":"Runs as root on andoria-08"},"id":"qna:9f3c0d1e2a4b","kind":"yesno","options":[{"key":"1","label":"Yes"},{"key":"2","label":"No"}],"router":{"fingerprint":"f6fb826c934fd41a8584fd5af3cf4bfa7b8f0e50eef71814cf15390175ae0bd8","question_index":0,"row_id":"9f3c0d1e2a4b"},"v":1}"#

    func canonical(_ text: String) throws -> Data {
        CanonicalJSON.encode(try JSONDecoder().decode(JSONValue.self, from: Data(text.utf8)))
    }

    @Test func vectorD1() throws {
        let bytes = try canonical(Self.d1Input)
        #expect(bytes.count == 497 && bytes == Data(Self.d1Canonical.utf8))
    }
    @Test func vectorD2() throws {
        let bytes = try canonical(Self.d2Input)
        #expect(bytes.count == 280 && bytes == Data(Self.d2Canonical.utf8))
    }
    @Test func vectorD3() throws {
        let bytes = try canonical(Self.d3Input)
        #expect(bytes.count == 545 && bytes == Data(Self.d3Canonical.utf8))
    }
    @Test func escapesAndIntegers() {
        let v: JSONValue = .object(["b": .string("\u{0}\u{8}\u{1F}/\u{7F}"), "a": .int(-5), "B": .int(9_007_199_254_740_991)])
        #expect(String(decoding: CanonicalJSON.encode(v), as: UTF8.self) == "{\"B\":9007199254740991,\"a\":-5,\"b\":\"\\u0000\\b\\u001f/\u{7F}\"}")
    }
    @Test func rejectsFloats() {
        #expect(throws: (any Error).self) { try JSONDecoder().decode(JSONValue.self, from: Data("[1.5]".utf8)) }
    }
}
