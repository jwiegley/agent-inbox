import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The handover of what the chat showed, on the wire and in the outbox (C3.4, CC-74; C8.9, C10.1, C11.7): a message's and a
/// Send again's body always carry `shown_message_id`, the id of an agent message or `null`; the outbox keeps the value with
/// its entry, in the entry's own JSON, so that a row written by a build that named no message still reads, as naming none;
/// and the health view names the router copy's sixth marker `Handover`, after the R names.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
/// What that API does not show, an outbox row's JSON, it reads and writes through SQLite's own C API
/// (`InboxStoreContractTests.sql`).
@Suite struct HandoverWireContractTests {
    let uuid = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
    let now = WireTime(string: "2026-11-07T22:20:05.000Z")!
    var chat: Item { Fixtures.streamBasicItems().first { $0.id == "chat:48d63b54-1793914207" }! }

    func canonical(_ body: some JSONBody) -> String {
        String(decoding: CanonicalJSON.encode(body.json), as: UTF8.self)
    }

    /// A new directory's URL under the temporary directory, and the path its store's database file will have. The caller
    /// removes the directory.
    func freshDirectory() -> (directory: URL, path: String) {
        let directory = FileManager.default.temporaryDirectory.appending(path: "HandoverWireContractTests-\(UUID().uuidString)")
        return (directory, directory.appending(path: "inbox.sqlite").path(percentEncoded: false))
    }

    @Test func bothBodiesNameTheMessageShownOrNull() {
        // C3.4's example, in canonical form.
        #expect(canonical(MessageBody(messageId: uuid, text: "Append speed most, size least. Keep it greppable.", asCommand: false,
                                      confirm: nil, holdMs: 3000, shownMessageId: "m-48213"))
            == #"{"as_command":false,"confirm":null,"hold_ms":3000,"message_id":"\#(uuid)","shown_message_id":"m-48213","text":"Append speed most, size least. Keep it greppable."}"#)
        #expect(canonical(MessageBody(messageId: uuid, text: "Yes", asCommand: false, confirm: nil, holdMs: 3000))
            == #"{"as_command":false,"confirm":null,"hold_ms":3000,"message_id":"\#(uuid)","shown_message_id":null,"text":"Yes"}"#)
        #expect(canonical(ResendBody(resendId: uuid, holdMs: 3000, shownMessageId: "m-48213"))
            == #"{"hold_ms":3000,"resend_id":"\#(uuid)","shown_message_id":"m-48213"}"#)
        #expect(canonical(ResendBody(resendId: uuid, holdMs: 3000)) == #"{"hold_ms":3000,"resend_id":"\#(uuid)","shown_message_id":null}"#)
    }

    @Test func anAgentMessagesIdIsMAndASeq() {
        for id in ["m-1", "m-48213", "m-9223372036854775807"] { #expect(Ids.isAgentMessageId(id), "\(id)") }
        for id in ["m-0", "m-01", "m-", "m-12345678901234567890", "M-1", "m-1\n", " m-1", "m-1 ", uuid, ""] {
            #expect(!Ids.isAgentMessageId(id), "\(id)")
        }
    }

    @Test func theOutboxKeepsTheMessageNamedAcrossAReopening() throws {
        let (directory, path) = freshDirectory()
        defer { try? FileManager.default.removeItem(at: directory) }
        do {
            let o = Outbox(store: try .open(at: directory, protector: NoProtection()))
            try o.enqueueMessage(chat: chat, messageId: uuid, text: "Keep it greppable.", givenAt: now, holdMs: 3000, shownMessageId: "m-999")
            // This one names none.
            try o.enqueueMessage(chat: chat, messageId: "7d3e9c1a-5b2f-4e8d-9a6c-1f2e3d4c5b6a", text: "And small.",
                                 givenAt: WireTime(millis: now.millis + 1), holdMs: 3000)
        }
        let reopened = Outbox(store: try .open(at: directory, protector: NoProtection()))
        #expect(try reopened.all().map(\.shownMessageId) == ["m-999", nil])
        #expect(try reopened.due(now: now).count == 2)
        // The rows themselves: a row that names none is the row the build before wrote.
        let rows = try InboxStoreContractTests.sql(path, "SELECT json FROM outbox ORDER BY givenAt").compactMap { $0.first ?? nil }
        try #require(rows.count == 2)
        #expect(rows[0].contains(#""shown_message_id":"m-999""#))
        #expect(!rows[1].contains("shown_message_id"))
    }

    /// Review Focus 5.
    @Test func anEntryKeptByABuildThatNamedNoneReadsAsNamingNone() throws {
        let id = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
        let row = #"{"id":"\#(id)","kind":"message","target":"chat:48d63b54-1793914207","text":"Keep it greppable.","title":"ingest-worker-3","run":"rest","given_at":"2026-11-07T22:20:05.000Z","hold_ms":3000}"#
        let (directory, path) = freshDirectory()
        defer { try? FileManager.default.removeItem(at: directory) }
        // A store opened and let go, so that the schema stands; then the row, through SQLite alone.
        do { _ = try InboxStore.open(at: directory, protector: NoProtection()) }
        _ = try InboxStoreContractTests.sql(
            path, "INSERT INTO outbox (id, kind, givenAt, state, json) VALUES ('\(id)', 'message', \(now.millis), 'queued', '\(row)')")
        let outbox = Outbox(store: try .open(at: directory, protector: NoProtection()))
        try outbox.enqueueMessage(chat: chat, messageId: uuid, text: "And small.", givenAt: WireTime(millis: now.millis + 1),
                                  holdMs: 3000, shownMessageId: "m-999")
        // One old row breaks no read.
        let all = try outbox.all()
        #expect(all.map(\.id) == [id, uuid])
        let old = try #require(all.first)
        #expect(old.shownMessageId == nil && old.text == "Keep it greppable." && old.holdMs == 3000 && old.givenAt == now)
        #expect(old.title == "ingest-worker-3" && old.run == .rest)
        #expect(all.last?.shownMessageId == "m-999")
        #expect(try outbox.due(now: now).map(\.id) == [id, uuid])
    }

    @Test func theCopysSixthMarkerReadsFalseWhenAbsentAndIsNamedLast() throws {
        func copy(_ capabilities: String) throws -> RouterCopy {
            try WireCoding.decoder.decode(RouterCopy.self, from: Data(
                #"{"commit":null,"approved_at":null,"commits_since":0,"files_changed":0,"drift":false,"capabilities":\#(capabilities)}"#.utf8))
        }
        let six = try copy(#"{"r1":true,"r2":true,"r6":true,"r8":true,"no_then_chat":true,"handover":true}"#)   // C10.1's example
        #expect(six.capabilities == RouterCapabilities(r1: true, r2: true, r6: true, r8: true, noThenChat: true, handover: true))
        #expect(Lines.capabilityNames(six.capabilities) == "R1 R2 R6 R8 Handover" && Lines.handover == "Handover")
        let five = try copy(#"{"r1":true,"r2":true,"r6":true,"r8":true,"no_then_chat":true}"#)
        #expect(five.capabilities?.handover == false && Lines.capabilityNames(five.capabilities) == "R1 R2 R6 R8")
        let seven = try copy(#"{"r1":true,"r2":true,"r6":true,"r8":true,"no_then_chat":true,"handover":true,"r9":true}"#)
        #expect(seven.capabilities == six.capabilities)                                    // a key this build does not know is read past
        #expect(Lines.capabilityNames(RouterCapabilities(r1: true, r2: true, r6: true, r8: true, handover: true))
            == "R1 R2 R6 R8 (answers only) Handover")
        #expect(Lines.capabilityNames(RouterCapabilities(r1: false, r2: false, r6: false, r8: false, handover: true)) == "Handover")
        #expect(Lines.capabilityNames(RouterCapabilities(r1: false, r2: false, r6: false, r8: false)) == Lines.noValue)
    }
}
