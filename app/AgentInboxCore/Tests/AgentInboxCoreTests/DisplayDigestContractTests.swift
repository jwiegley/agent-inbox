import CryptoKit
import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

/// What `DisplayDigestTests` leaves open: C5.1's object byte for byte, each row of its table on items the three vectors
/// do not reach, and the hex that `Wire/Hex.swift` reads and writes. The expected bytes and digests come from C12, from
/// C5.2's Python recipe run on documents written out by hand, or from published SHA values; none is computed by the code
/// under test.
@Suite struct DisplayDigestContractTests {
    static let d1 = "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a"
    static let d2 = "988654db8b6f322e746397d2c9e1001a01aa50e4f8c1f898de6e6171b0e3dd53"
    static let d3 = "c11494b3caf94189c5151f428d5d2b1efada0600d2cc48706d205b07e44bee53"

    func item(_ name: String) throws -> Item { try WireCoding.decoder.decode(Item.self, from: Fixtures.data(name)) }

    func document(_ item: Item) throws -> JSONValue { try #require(DisplayDigest.document(for: item)) }

    /// The bytes the item's digest hashes.
    func canonical(_ item: Item) throws -> Data { CanonicalJSON.encode(try document(item)) }

    /// The document's `options`, in its order.
    func options(_ item: Item) throws -> [JSONValue] {
        let value = try document(item)["options"]
        guard case .array(let options)? = value else {
            Issue.record("options is \(String(describing: value)), not an array")
            return []
        }
        return options
    }

    // MARK: The document, byte for byte

    @Test func theVectorsDocumentsAreC12sBytes() throws {
        // C12's canonical bytes, as `CanonicalJSONTests` holds them.
        let vectors = [
            ("c17-poll", CanonicalJSONTests.d1Canonical, 497), ("c17-steward", CanonicalJSONTests.d2Canonical, 280),
            ("d3-permission", CanonicalJSONTests.d3Canonical, 545),
        ]
        for (name, expected, count) in vectors {
            let bytes = try canonical(try item(name))
            #expect(bytes == Data(expected.utf8), "\(name)")
            #expect(bytes.count == count, "\(name)")
        }
    }

    @Test func computeHashesAnyDocument() throws {
        // C12's inputs, decoded from the contract's text, not built from an item.
        let inputs = [
            (CanonicalJSONTests.d1Input, Self.d1), (CanonicalJSONTests.d2Input, Self.d2), (CanonicalJSONTests.d3Input, Self.d3),
        ]
        for (input, digest) in inputs {
            #expect(DisplayDigest.compute(try JSONDecoder().decode(JSONValue.self, from: Data(input.utf8))) == digest)
        }
        // `{}`, as `shasum -a 256` hashes it.
        #expect(DisplayDigest.compute(.object([:])) == "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a")
    }

    // MARK: What cannot be answered

    @Test func theWithheldFlagAloneDecides() throws {
        // A withheld copy cannot be answered, even with its text still there.
        var withheld = try item("c17-poll")
        withheld.withheld = true
        #expect(DisplayDigest.document(for: withheld) == nil)
        #expect(DisplayDigest.compute(for: withheld) == nil)
        #expect(DisplayDigest.compute(for: try item("c17-positron")) == nil)
        // A Positron item with its text in hand is answered like any other; `positron` is not in the document.
        var positron = try item("c17-poll")
        positron.positron = true
        #expect(DisplayDigest.compute(for: positron) == Self.d1)
    }

    @Test func aFetchedPositronItemHasTheDigestOfItsText() throws {
        // The Positron snapshot once its text set is fetched (C1.6): the digest covers that text.
        var fetched = try item("c17-positron")
        fetched.withheld = false
        fetched.asker.title = "pos-train"
        fetched.ask = "Retry the shard on gpu-7?"
        fetched.options = [
            ItemOption(key: "1", label: "Retry", description: nil, recommended: true, enabled: true, disabledReason: nil),
            ItemOption(key: "2", label: "Skip", description: nil, recommended: false, enabled: true, disabledReason: nil),
        ]
        let expected = #"{"ask":"Retry the shard on gpu-7?","asker":{"host":"hera","session_id":"9b8a7c6d-1794005000","title":"pos-train"},"binding":null,"command":null,"id":"qna:7d0e4b1c9a2f","kind":"poll","options":[{"key":"1","label":"Retry"},{"key":"2","label":"Skip"}],"router":{"fingerprint":"5f0c9d2e7b4a1c3d8e6f0a2b4c6d8e0f1a3b5c7d9e1f3a5b7c9d1e3f5a7b9c1d","question_index":0,"row_id":"7d0e4b1c9a2f"},"v":1}"#
        #expect(try canonical(fetched) == Data(expected.utf8))
        #expect(DisplayDigest.compute(for: fetched) == "e3ec6e04df440eb6e363e644d3fb8717365b14a0cd4b360da8c6cebfd45931d7")
    }

    @Test func aRouterCardWithoutItsRowCannotBeAnswered() throws {
        var noRow = try item("c17-poll")
        noRow.native.routerId = nil
        var neither = noRow
        neither.fingerprint = nil
        for card in [noRow, neither] {
            #expect(DisplayDigest.document(for: card) == nil)
            #expect(DisplayDigest.compute(for: card) == nil)
        }
    }

    // MARK: C5.1's table, row by row

    @Test func onlyARouterCardHasARouter() throws {
        // `router` is `null` unless the item is a router card, whatever router ids it carries: this steward question
        // still digests to D2.
        var steward = try item("c17-steward")
        steward.native.routerId = "2b3b5c56de32"
        steward.native.questionIndex = 1
        steward.fingerprint = "99d8d7b10cd725c95e3cd3f80421c948bb29418ccb9204daae140c10f1fc04c5"
        #expect(DisplayDigest.compute(for: steward) == Self.d2)
        // A menu the scanner missed is no card either.
        var missedMenu = try item("c17-poll")
        missedMenu.id = "menu:0a1b2c3d-1794000000"
        #expect(try document(missedMenu)["router"] == .null)
    }

    @Test func theQuestionIndexIsTheCurrentStepsAndZeroWhenUnset() throws {
        // A form's third question.
        var step = try item("c17-poll")
        step.native.questionIndex = 2
        #expect(try document(step)["router"] == .object([
            "row_id": .string("2b3b5c56de32"), "question_index": .int(2),
            "fingerprint": .string("99d8d7b10cd725c95e3cd3f80421c948bb29418ccb9204daae140c10f1fc04c5"),
        ]))
        // An unset index is 0, as for a card that is no form (C1.2), so this is D1 again.
        var unset = try item("c17-poll")
        unset.native.questionIndex = nil
        #expect(DisplayDigest.compute(for: unset) == Self.d1)
    }

    @Test func theCommandIsItsTextAndWarningOnly() throws {
        let dialog = try item("d3-permission")
        let text = try #require(dialog.command).text
        // "command clipped" is shown, but C5.1 covers only the text and the warning.
        var clipped = dialog
        clipped.command?.clipped = true
        #expect(DisplayDigest.compute(for: clipped) == Self.d3)
        var noWarning = dialog
        noWarning.command?.warning = nil
        #expect(try document(noWarning)["command"] == .object(["text": .string(text), "warning": .null]))
        // A permission dialog without a command shows none.
        var noCommand = dialog
        noCommand.command = nil
        #expect(try document(noCommand)["command"] == .null)
    }

    @Test func optionsAreKeysAndLabelsInTheItemsOrder() throws {
        let poll = try item("c17-poll")
        // The description, the star and whether an option is enabled are shown, but C5.1 covers only keys and labels.
        var restyled = poll
        restyled.options = poll.options?.map { option in
            var option = option
            option.description = nil
            option.recommended.toggle()
            option.enabled = false
            option.disabledReason = "Needs the pane for now"
            return option
        }
        #expect(DisplayDigest.compute(for: restyled) == Self.d1)
        var reversed = poll
        reversed.options?.reverse()
        #expect(try options(reversed).compactMap { $0["key"]?.stringValue } == ["3", "2", "1"])
        // A label the item lacks is `null`, and an item without options has `[]`.
        var unlabeled = poll
        unlabeled.options?[0].label = nil
        #expect(try options(unlabeled).first == .object(["key": .string("1"), "label": .null]))
        var none = poll
        none.options = nil
        #expect(try document(none)["options"] == .array([]))
    }

    @Test func aGatewayNoticeHasNullForWhatItLacks() throws {
        // C11.8's scanner notice: the gateway's own, so it has no session and no title, and every key is still there.
        var notice = try item("c17-poll")
        notice.id = "pipe:scanner-silent:1"
        notice.kind = .notice
        notice.source = .pipeline
        notice.ask = "Scanner has not completed a pass for 5 min"
        notice.options = []
        notice.asker.sessionId = nil
        notice.asker.title = nil
        notice.native.routerId = nil
        notice.native.questionIndex = nil
        notice.fingerprint = nil
        let expected = #"{"ask":"Scanner has not completed a pass for 5 min","asker":{"host":"hera","session_id":null,"title":null},"binding":null,"command":null,"id":"pipe:scanner-silent:1","kind":"notice","options":[],"router":null,"v":1}"#
        #expect(try canonical(notice) == Data(expected.utf8))
        #expect(DisplayDigest.compute(for: notice) == "cc950f1252a1953da848c792995dd8b548ec90e5f0af91743826ca6bb4527e32")
    }

    @Test func aChatIsBoundByItsBindingAlone() throws {
        var chat = try item("c17-poll")
        chat.id = "chat:48d63b54-1793914207"
        chat.kind = .chat
        chat.source = .discussion
        chat.ask = "Shall I also migrate the 2025 archive now?"
        chat.options = []
        chat.asker.sessionId = "48d63b54-1793914207"
        chat.native.routerId = nil
        chat.native.questionIndex = nil
        // C1.1: a chat's fingerprint is the discussion it is bound to, but only `binding` is in the document.
        chat.fingerprint = "9a8b7c6d5e4f3a2b1c0d9e8f"
        chat.chat = ChatInfo(sessionId: "48d63b54-1793914207", route: .discussion, binding: "9a8b7c6d5e4f3a2b1c0d9e8f", turn: .john,
                             parked: false, liveLine: nil, quickReplies: [], lastAgentAt: nil)
        let bound = #"{"ask":"Shall I also migrate the 2025 archive now?","asker":{"host":"hera","session_id":"48d63b54-1793914207","title":"ares-pipeline"},"binding":"9a8b7c6d5e4f3a2b1c0d9e8f","command":null,"id":"chat:48d63b54-1793914207","kind":"chat","options":[],"router":null,"v":1}"#
        #expect(try canonical(chat) == Data(bound.utf8))
        #expect(DisplayDigest.compute(for: chat) == "b2ee7c169c1baacfe1a5bf205997e9effb8d338da496120a04d17dcc250e4ff4")
        // No open question and no binding.
        chat.ask = nil
        chat.chat?.binding = nil
        let unbound = #"{"ask":null,"asker":{"host":"hera","session_id":"48d63b54-1793914207","title":"ares-pipeline"},"binding":null,"command":null,"id":"chat:48d63b54-1793914207","kind":"chat","options":[],"router":null,"v":1}"#
        #expect(try canonical(chat) == Data(unbound.utf8))
        #expect(DisplayDigest.compute(for: chat) == "44b11a74fcaca87238ed9bfdbeed25e5d7e4b825421c72ae95cbed728c9e1981")
    }

    // MARK: Hex

    /// Every byte value, in order, as Foundation's `%02x` writes it.
    static let everyByteHex = (UInt32(0)...255).map { String(format: "%02x", $0) }.joined()

    @Test func hexIsTwoLowercaseDigitsPerByte() {
        #expect(Data(UInt8.min...UInt8.max).hex == Self.everyByteHex)
        #expect(Data().hex == "")
        // A slice keeps its parent's indices, and its hex is still only its own bytes.
        #expect(Data([0xde, 0xad, 0xbe, 0xef])[2...].hex == "beef")
    }

    @Test func hexReadsOnlyTheContractsSpelling() {
        #expect(Data(hex: "") == Data())
        #expect(Data(hex: "00ff7f80deadbeef") == Data([0x00, 0xff, 0x7f, 0x80, 0xde, 0xad, 0xbe, 0xef]))
        #expect(Data(hex: Self.everyByteHex) == Data(UInt8.min...UInt8.max))
        // An odd count, then even ones: uppercase, a prefix, good digits between spaces or line breaks, a sign, a letter
        // past f, and text outside ASCII: an accented e (two bytes), and the fullwidth 0 and 1, which
        // `Character.isHexDigit` accepts.
        let refused = ["0", "abc", "AB", "aB", "Ab", "0x00", " 00 ", "\n00\n", "-1", "+1", "0g", "g0", "\u{E9}", "\u{FF10}\u{FF11}"]
        for text in refused {
            #expect(Data(hex: text) == nil, "\(text.debugDescription)")
        }
    }

    @Test func digestHexMatchesPublishedValues() {
        // SHA-256 of nothing, and FIPS 180-2's SHA-256 and SHA-512 of "abc"; Python's hashlib gives the same. The
        // extension is on CryptoKit's `Digest`, so SHA-512's digest has it too.
        #expect(SHA256.hash(data: Data()).hex == "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
        #expect(SHA256.hash(data: Data("abc".utf8)).hex == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
        #expect(SHA512.hash(data: Data("abc".utf8)).hex == "ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f")
    }
}
