import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

private func time(_ string: String) -> WireTime { WireTime(string: string)! }

/// What `ItemTests` leaves open. Its fixtures are polls and a Positron snapshot, so most of C1.2 never reaches the decoder
/// there. `full` sets every field of every sub-object, and the tests below decode it, encode it and read it back; the rest
/// check the two fixtures that file only round-trips, `hasUnknownValues` field by field, `withheldForm()` against C1.6's
/// list in wire names, the id helpers, and what `WireCoding` does to keys and to text. The expected values are written out
/// here, never computed by the code under test.
@Suite struct ItemContractTests {
    /// Every key of C1.1 and C1.2 with a value, as the gateway would write it. It is no real item (a chat that also has
    /// options and a form), but it decodes all the same, and no value is `null`, so the encoder gives back every key. Each
    /// escape goes by a `via` of its own list: a drop by the conductor, the one way C1.2 lists for it (ruling on Task 21's
    /// `via` outside its list, Task 25b, under which a drop by `router-text` makes the item need the pane).
    static let fullJSON = #"""
    {
      "id": "chat:48d63b54-1793914207", "seq": 1050, "rev": 3,
      "kind": "chat", "source": "discussion", "shape": "declared",
      "positron": true, "withheld": false,
      "asker": {"session_id": "48d63b54-1793914207", "title": "ingest-worker-3", "tool": "pi", "host": "andoria-08",
                "group": "my-sessions", "conductor": "nix-steward", "steward": "nix-steward", "topic": "nix-config"},
      "since": "2026-11-07T21:32:00.000Z",
      "ask": "Shall I also migrate the 2025 archive now?",
      "context": "The whole context.", "context_format": "plain",
      "options": [
        {"key": "A", "label": "pin", "description": "Pins nixpkgs", "recommended": true, "enabled": false, "disabled_reason": "Not yet"},
        {"key": "B", "label": "follow unstable", "description": "Follows unstable", "recommended": false, "enabled": true, "disabled_reason": "Unused"}
      ],
      "escapes": {"reply": {"enabled": true, "via": "steward-condition", "reason": "Reply reason"},
                  "chat": {"enabled": false, "via": "no-then-chat", "reason": "Chat reason"},
                  "more": {"enabled": true, "via": "conductor", "reason": "More reason"},
                  "drop": {"enabled": false, "via": "conductor", "reason": "Drop reason"}},
      "blocking": {"value": true, "how": "steward-items", "blocks": 2},
      "time_sensitive": {"value": true, "how": "health"},
      "deadline": "2026-11-08T17:00:00.000Z", "default": {"text": "hold", "by_text": "17:00Z"},
      "risk": {"level": "risky", "rule": "vocab:git push", "context_word": "push"},
      "command": {"text": "git push origin main", "warning": "Pushes to the remote", "clipped": true},
      "fingerprint": "9a8b7c6d5e4f3a2b1c0d9e8f",
      "display_digest": "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a",
      "native": {"router_id": "2b3b5c56de32", "router_status": "pending", "question_index": 2,
                 "tool_use_id": "toolu_01HxQ3sV9cK2mN8bR4tY7wZp", "steward": "nix-steward", "q_id": "nix-4",
                 "discussion_ids": ["9a8b7c6d5e4f3a2b1c0d9e8f", "0f1e2d3c4b5a69788796a5b4"], "request_id": "req-7",
                 "dedupe_key": "4f1c0e9b8a7d6c5b4a3928170f6e5d4c3b2a19087f6e5d4c3b2a190807f6e5d4", "location": "local/ingest-worker-3"},
      "form": {"step": 2, "steps": 3, "review": true},
      "chat": {"session_id": "48d63b54-1793914207", "route": "conductor", "binding": "9a8b7c6d5e4f3a2b1c0d9e8f", "turn": "john",
               "parked": true, "live_line": "Reading the schema", "quick_replies": ["Yes", "No"],
               "last_agent_at": "2026-11-07T22:29:50.000Z"},
      "state": "answered", "stream": "rest",
      "reason": {"code": "answered", "text": "Answered 1 · 3 s", "at": "2026-11-07T22:30:00.000Z"},
      "answer": {"answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "by": "app", "device_id": "7c1e2b9a40d3", "via": "iphone",
                 "path": "swipe", "choice": "1", "condition": "only after 18:00", "text": "File (2) only",
                 "given_at": "2026-11-07T22:20:05.123Z", "hold_id": "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d",
                 "due_at": "2026-11-07T22:20:08.123Z",
                 "receipt": {"state": "recorded", "code": "recorded", "text": "✓ Recorded", "at": "2026-11-07T22:20:08.200Z"},
                 "decision": "D-12"},
      "marks": {"needs_pane": "Answer in the pane", "still_open": true, "reread_at": "2026-11-07T22:25:00.000Z",
                "rereading": true, "returned": true},
      "notice_action": "review-router", "tag": "9c2d4e6f8a0b1c3d",
      "notified": {"level": "passive", "buttons": ["A", "later"], "first_at": "2026-11-07T22:09:00.000Z",
                   "last_at": "2026-11-07T22:10:00.000Z", "count": 2, "result": "cleared", "cleared_at": "2026-11-07T22:11:00.000Z"}
    }
    """#

    /// What `fullJSON` must decode to, built with the public initializers in the order of C1.1 and C1.2.
    static let full = Item(
        id: "chat:48d63b54-1793914207", seq: 1050, rev: 3, kind: .chat, source: .discussion, shape: "declared", positron: true,
        withheld: false,
        asker: Asker(sessionId: "48d63b54-1793914207", title: "ingest-worker-3", tool: "pi", host: "andoria-08", group: "my-sessions",
                     conductor: "nix-steward", steward: "nix-steward", topic: "nix-config"),
        since: time("2026-11-07T21:32:00.000Z"),
        ask: "Shall I also migrate the 2025 archive now?", context: "The whole context.", contextFormat: .plain,
        options: [
            ItemOption(key: "A", label: "pin", description: "Pins nixpkgs", recommended: true, enabled: false, disabledReason: "Not yet"),
            ItemOption(key: "B", label: "follow unstable", description: "Follows unstable", recommended: false, enabled: true,
                       disabledReason: "Unused"),
        ],
        escapes: Escapes(reply: Escape(enabled: true, via: .stewardCondition, reason: "Reply reason"),
                         chat: Escape(enabled: false, via: .noThenChat, reason: "Chat reason"),
                         more: Escape(enabled: true, via: .conductor, reason: "More reason"),
                         drop: Escape(enabled: false, via: .conductor, reason: "Drop reason")),
        blocking: Blocking(value: true, how: "steward-items", blocks: 2),
        timeSensitive: TimeSensitive(value: true, how: "health"),
        deadline: time("2026-11-08T17:00:00.000Z"), defaultAction: ItemDefault(text: "hold", byText: "17:00Z"),
        risk: Risk(level: .risky, rule: "vocab:git push", contextWord: "push"),
        command: Command(text: "git push origin main", warning: "Pushes to the remote", clipped: true),
        fingerprint: "9a8b7c6d5e4f3a2b1c0d9e8f",
        displayDigest: "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a",
        native: Native(routerId: "2b3b5c56de32", routerStatus: "pending", questionIndex: 2, toolUseId: "toolu_01HxQ3sV9cK2mN8bR4tY7wZp",
                       steward: "nix-steward", qId: "nix-4", discussionIds: ["9a8b7c6d5e4f3a2b1c0d9e8f", "0f1e2d3c4b5a69788796a5b4"],
                       requestId: "req-7", dedupeKey: "4f1c0e9b8a7d6c5b4a3928170f6e5d4c3b2a19087f6e5d4c3b2a190807f6e5d4",
                       location: "local/ingest-worker-3"),
        form: Form(step: 2, steps: 3, review: true),
        chat: ChatInfo(sessionId: "48d63b54-1793914207", route: .conductor, binding: "9a8b7c6d5e4f3a2b1c0d9e8f", turn: .john, parked: true,
                       liveLine: "Reading the schema", quickReplies: ["Yes", "No"], lastAgentAt: time("2026-11-07T22:29:50.000Z")),
        state: .answered, stream: .rest,
        reason: Reason(code: "answered", text: "Answered 1 · 3 s", at: time("2026-11-07T22:30:00.000Z")),
        answer: Answer(answerId: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", by: .app, deviceId: "7c1e2b9a40d3", via: "iphone", path: "swipe",
                       choice: "1", condition: "only after 18:00", text: "File (2) only", givenAt: time("2026-11-07T22:20:05.123Z"),
                       holdId: "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", dueAt: time("2026-11-07T22:20:08.123Z"),
                       receipt: Receipt(state: .recorded, code: "recorded", text: "✓ Recorded", at: time("2026-11-07T22:20:08.200Z")),
                       decision: "D-12"),
        marks: Marks(needsPane: "Answer in the pane", stillOpen: true, rereadAt: time("2026-11-07T22:25:00.000Z"), rereading: true,
                     returned: true),
        noticeAction: "review-router", tag: "9c2d4e6f8a0b1c3d",
        notified: .object([
            "level": .string("passive"), "buttons": .array([.string("A"), .string("later")]),
            "first_at": .string("2026-11-07T22:09:00.000Z"), "last_at": .string("2026-11-07T22:10:00.000Z"),
            "count": .int(2), "result": .string("cleared"), "cleared_at": .string("2026-11-07T22:11:00.000Z"),
        ])
    )

    func decode(_ data: Data) throws -> Item { try WireCoding.decoder.decode(Item.self, from: data) }
    func item(_ name: String) throws -> Item { try decode(Fixtures.data(name)) }
    func json(_ data: Data) throws -> [String: Any] { try #require(JSONSerialization.jsonObject(with: data) as? [String: Any]) }

    /// The wire paths at which two items' JSON differ, to two levels: `risk.rule`, but `options` and `default` whole. A key
    /// in one and not the other differs.
    func changedPaths(_ before: [String: Any], _ after: [String: Any]) -> Set<String> {
        func differ(_ a: Any?, _ b: Any?) -> Bool {
            switch (a, b) {
            case (nil, nil): false
            case (let a?, let b?): !(a as AnyObject).isEqual(b)
            default: true
            }
        }
        var paths = Set<String>()
        for key in Set(before.keys).union(after.keys) {
            if let a = before[key] as? [String: Any], let b = after[key] as? [String: Any] {
                for member in Set(a.keys).union(b.keys) where differ(a[member], b[member]) { paths.insert("\(key).\(member)") }
            } else if differ(before[key], after[key]) {
                paths.insert(key)
            }
        }
        return paths
    }

    /// `value` without the members that are `null`, at any depth: what the encoder writes for it.
    func withoutNulls(_ value: Any) -> Any {
        switch value {
        case let object as [String: Any]: object.compactMapValues { $0 is NSNull ? nil : withoutNulls($0) }
        case let array as [Any]: array.map(withoutNulls)
        default: value
        }
    }

    // MARK: Decoding and encoding

    @Test func everyFieldDecodesFromItsWireKey() throws {
        #expect(try decode(Data(Self.fullJSON.utf8)) == Self.full)
    }

    @Test func everyFieldEncodesUnderItsWireKey() throws {
        // All 34 keys come back, snake_case, with the wire's `default` for `defaultAction` and the wire's timestamps.
        let written = try json(WireCoding.encoder.encode(Self.full))
        let expected = try json(Data(Self.fullJSON.utf8))
        #expect(written.count == 34 && Set(written.keys) == Set(expected.keys))
        #expect(changedPaths(expected, written) == [])
    }

    @Test func fixturesRoundTripKeyForKey() throws {
        // `nil` is left out and reads back as `null`, so what is written is the fixture without its nulls.
        for name in ["c17-poll", "c17-positron", "c17-steward", "d3-permission"] {
            let written = try json(WireCoding.encoder.encode(item(name)))
            let expected = try #require(withoutNulls(json(Fixtures.data(name))) as? [String: Any])
            #expect(changedPaths(expected, written) == [], "\(name)")
        }
    }

    @Test func theStewardFixtureIsC17sExample() throws {
        let i = try item("c17-steward")
        #expect(i.id == "stq:nix-steward:nix-4" && i.kind == .poll && i.source == .steward && i.state == .open && i.stream == .blocking)
        #expect(i.seq == 1044 && i.rev == 1 && i.since == time("2026-11-07T22:18:00.000Z") && i.tag == "9c2d4e6f8a0b1c3d")
        #expect(i.displayDigest == "988654db8b6f322e746397d2c9e1001a01aa50e4f8c1f898de6e6171b0e3dd53")
        #expect(i.options?.map(\.key) == ["A", "B"] && i.options?.map(\.label) == ["pin", "follow unstable"])
        let notReady = "Answer in the pane or on Discord: the steward has not read the app's label yet"
        #expect(i.options?.allSatisfy { !$0.enabled && $0.disabledReason == notReady } == true)
        #expect(i.escapes.reply == Escape(enabled: false, via: .stewardCondition, reason: notReady))
        #expect(i.escapes.chat == Escape(enabled: true, via: .conductor, reason: nil))
        #expect(i.escapes.more == Escape(enabled: true, via: .conductor, reason: nil))
        #expect(i.escapes.drop == Escape(enabled: false, via: .conductor, reason: notReady))
        #expect(i.blocking == Blocking(value: true, how: "steward-items", blocks: 2))
        #expect(i.deadline == time("2026-11-08T17:00:00.000Z") && i.defaultAction == ItemDefault(text: "hold", byText: "17:00Z"))
        #expect(i.asker.title == "nix-steward" && i.asker.steward == "nix-steward" && i.asker.topic == "nix-config")
        #expect(i.native.routerId == nil && i.native.questionIndex == nil && i.native.qId == "nix-4" && i.native.steward == "nix-steward")
        #expect(!i.isRouterCard && !i.isChatId && !i.hasUnknownValues)
    }

    @Test func thePermissionFixtureIsVectorD3() throws {
        let i = try item("d3-permission")
        #expect(i.id == "qna:9f3c0d1e2a4b" && i.kind == .yesno && i.source == .permission && i.isRouterCard && !i.isChatId)
        #expect(i.since == time("2026-11-07T22:14:00.000Z") && i.tag == "5b6c7d8e9fa0b1c2" && !i.hasUnknownValues)
        #expect(i.displayDigest == "c11494b3caf94189c5151f428d5d2b1efada0600d2cc48706d205b07e44bee53")
        #expect(i.ask == "Do you want to proceed?" && i.options?.map(\.key) == ["1", "2"] && i.options?.map(\.label) == ["Yes", "No"])
        #expect(i.options?.allSatisfy { $0.enabled && !$0.recommended } == true)
        #expect(i.asker.sessionId == "c3d4e5f6-1794010000" && i.asker.title == "ingest-worker-2" && i.asker.host == "andoria-08")
        #expect(i.risk == Risk(level: .risky, rule: "permission-dialog", contextWord: nil))
        #expect(i.native.routerId == "9f3c0d1e2a4b" && i.native.questionIndex == 0)
        #expect(i.fingerprint == "f6fb826c934fd41a8584fd5af3cf4bfa7b8f0e50eef71814cf15390175ae0bd8")
        #expect(i.marks.needsPane == "Needs the pane until the router can answer this dialog")
        // C12's command text scalar for scalar. The fixture writes the four non-ASCII scalars as JSON escapes, so this also
        // reads a surrogate pair and the line separator back.
        let command = try #require(i.command)
        #expect(command.warning == "Runs as root on andoria-08" && !command.clipped)
        let expected = "sudo systemctl restart ingest-worker && echo \"done\" > /tmp/\u{E9}tat\n\tgrep -c '\\d' log \u{2014} \u{1D538}\u{2028}end"
        #expect(Array(command.text.utf8) == Array(expected.utf8))
    }

    @Test func theOtherFixturesHoldOnlyListedValues() throws {
        for name in ["c17-poll", "c17-positron", "c17-steward", "d3-permission"] { #expect(try !item(name).hasUnknownValues, "\(name)") }
        #expect(!Self.full.hasUnknownValues)
    }

    // MARK: Open enums

    @Test func hasUnknownValuesReadsAllTenFields() {
        let mutations: [(String, (inout Item) -> Void)] = [
            ("kind", { $0.kind = "survey" }), ("source", { $0.source = "telepathy" }), ("state", { $0.state = "frozen" }),
            ("stream", { $0.stream = "later" }), ("risk.level", { $0.risk.level = "critical" }),
            ("context_format", { $0.contextFormat = "html" }), ("chat.route", { $0.chat?.route = "telegram" }),
            ("chat.turn", { $0.chat?.turn = "both" }), ("answer.by", { $0.answer?.by = "pigeon" }),
            ("answer.receipt.state", { $0.answer?.receipt.state = "teleported" }),
        ]
        for (name, mutate) in mutations {
            var i = Self.full
            mutate(&i)
            #expect(i.hasUnknownValues, "\(name)")
        }
    }

    @Test func aMissingValueIsNotAnUnknownOne() throws {
        // An item in the history has no `stream`, and a poll no `chat`, `answer` or `context_format`.
        var i = try item("c17-poll")
        i.stream = nil
        i.contextFormat = nil
        #expect(i.chat == nil && i.answer == nil && !i.hasUnknownValues)
    }

    @Test func anUnknownValueSurvivesTheStoreEncoding() throws {
        // The store keeps what arrived, so a build that lists the value can read it later.
        var i = Self.full
        i.kind = "survey"
        i.answer?.receipt.state = "teleported"
        let stored = try decode(WireCoding.encoder.encode(i))
        #expect(stored == i && stored.kind.rawValue == "survey" && stored.answer?.receipt.state.rawValue == "teleported")
    }

    // MARK: The Positron form

    @Test func withheldFormChangesExactlyC16sTextSet() throws {
        // C1.6's list in wire names, and `withheld`. A key left out of it that changes, or one in it that stays, fails.
        let textSet: Set = [
            "withheld", "asker.title", "ask", "context", "options", "default", "command", "risk.rule", "risk.context_word",
            "native.location", "answer.text", "answer.condition", "chat.live_line", "chat.quick_replies",
        ]
        let before = try json(WireCoding.encoder.encode(Self.full))
        let after = try json(WireCoding.encoder.encode(Self.full.withheldForm()))
        #expect(changedPaths(before, after) == textSet)
        #expect((after["chat"] as? [String: Any])?["quick_replies"] as? [String] == [])
        #expect(after["options"] == nil && after["withheld"] as? Bool == true)
    }

    @Test func withheldFormDoesNotConjureAnAnswerOrAChat() throws {
        // A poll has neither; the set it does have is the five that the poll fixture fills.
        let poll = try item("c17-poll")
        let w = poll.withheldForm()
        #expect(w.answer == nil && w.chat == nil)
        let changed = changedPaths(try json(WireCoding.encoder.encode(poll)), try json(WireCoding.encoder.encode(w)))
        #expect(changed == ["withheld", "asker.title", "ask", "context", "options", "native.location"])
    }

    @Test func theGatewaysWithheldSnapshotIsAFixedPoint() throws {
        // C1.7's Positron example is the gateway's own withheld form, so this form changes nothing in it.
        let positron = try item("c17-positron")
        #expect(positron.withheldForm() == positron)
        #expect(Self.full.withheldForm().withheldForm() == Self.full.withheldForm())
    }

    // MARK: Ids

    @Test func idFamiliesTellRouterCardsAndChatsApart() throws {
        var i = try item("c17-poll")
        let routerCards = ["qna:2b3b5c56de32"], chats = ["chat:48d63b54-1793914207"]
        let others = ["stq:nix-steward:nix-4", "page:4f1c0e9b8a7d6c5b4a3928170f6e5d4c", "menu:48d63b54-1793914207",
                      "ask:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "pipe:scanner-silent:1"]
        for id in routerCards + chats + others {
            i.id = id
            #expect(i.isRouterCard == routerCards.contains(id) && i.isChatId == chats.contains(id), "\(id)")
        }
    }

    // MARK: The public initializer of Marks

    @Test func eachMarksFlagIsItsOwn() {
        // Three flags cannot all differ in one item, so `full` cannot tell an initializer that swaps two of them.
        let marks = [
            Marks(needsPane: nil, stillOpen: true, rereadAt: nil, rereading: false, returned: false),
            Marks(needsPane: nil, stillOpen: false, rereadAt: nil, rereading: true, returned: false),
            Marks(needsPane: nil, stillOpen: false, rereadAt: nil, rereading: false, returned: true),
        ]
        #expect(marks.map { [$0.stillOpen, $0.rereading, $0.returned] } == [[true, false, false], [false, true, false], [false, false, true]])
    }

    // MARK: WireCoding

    @Test func notifiedKeepsItsKeysAsTheyArrived() throws {
        // Slice 2's object. The key strategies act on the keys of a type, never on a dictionary's, so these stay snake_case.
        var object = try json(Fixtures.data("c17-poll"))
        object["notified"] = [
            "level": "passive", "first_at": "2026-11-07T22:09:00.000Z", "nested_key": ["inner_key": 1], "cleared_at": NSNull(),
        ] as [String: Any]
        let i = try decode(JSONSerialization.data(withJSONObject: object))
        let notified = try #require(i.notified)
        #expect(notified["first_at"] == .string("2026-11-07T22:09:00.000Z") && notified["firstAt"] == nil)
        #expect(notified["nested_key"]?["inner_key"] == .int(1) && notified["cleared_at"] == .null)
        let written = try #require(json(WireCoding.encoder.encode(i))["notified"] as? [String: Any])
        #expect(Set(written.keys) == ["level", "first_at", "nested_key", "cleared_at"])
        #expect((written["nested_key"] as? [String: Any])?.keys.sorted() == ["inner_key"])
    }

    @Test func keysThatNoTypeNamesAreIgnored() throws {
        var object = try json(Fixtures.data("c17-poll"))
        object["future_field"] = ["a": 1]
        for key in ["asker", "native", "marks", "risk", "blocking"] {
            var inner = try #require(object[key] as? [String: Any])
            inner["future_inner"] = [1, 2, 3]
            object[key] = inner
        }
        #expect(try decode(JSONSerialization.data(withJSONObject: object)) == item("c17-poll"))
    }

    @Test func aRequiredKeyThatIsMissingOrNullDoesNotDecode() throws {
        // C1.1's "Null: no" fields. The model refuses such an item, and a model that invented a value would answer it.
        for key in ["id", "kind", "since", "asker", "display_digest", "tag"] {
            for value: Any? in [nil, NSNull()] {
                var object = try json(Fixtures.data("c17-poll"))
                object[key] = value
                #expect(throws: DecodingError.self, "\(key)") { try decode(JSONSerialization.data(withJSONObject: object)) }
            }
        }
    }

    @Test func textKeepsItsBytesThroughTheStoreEncoding() throws {
        // Markdown, a line separator, a decomposed letter beside a composed one, CR LF, a control character, DEL, a slash,
        // quotes, a backslash and two astral scalars. `String` calls the two e's equal, so the bytes are compared.
        let tricky = "**Ship** `v2` [now](x)?\u{2028}e\u{301} \u{E9}\r\nA\u{1}B\u{7F}C/D \"q\" \\ \u{1D538}\u{1F600}"
        var i = Self.full
        i.ask = tricky
        i.context = tricky
        i.asker.title = tricky
        i.options = [ItemOption(key: "1", label: tricky, description: tricky, recommended: false, enabled: true, disabledReason: tricky)]
        i.command = Command(text: tricky, warning: tricky, clipped: false)
        i.answer?.text = tricky
        i.answer?.condition = tricky
        i.answer?.receipt.text = tricky
        i.reason = Reason(code: "answered", text: tricky, at: time("2026-11-07T22:30:00.000Z"))
        i.marks.needsPane = tricky
        i.native.location = tricky
        func texts(_ i: Item) -> [[UInt8]?] {
            [i.ask, i.context, i.asker.title, i.options?[0].label, i.options?[0].description, i.options?[0].disabledReason,
             i.command?.text, i.command?.warning, i.answer?.text, i.answer?.condition, i.answer?.receipt.text, i.reason?.text,
             i.marks.needsPane, i.native.location].map { $0.map { Array($0.utf8) } }
        }
        let stored = try decode(WireCoding.encoder.encode(i))
        #expect(texts(i).allSatisfy { $0 == Array(tricky.utf8) })
        #expect(texts(stored) == texts(i))
    }

    @Test func eachAccessMakesANewCoder() {
        let decoder = WireCoding.decoder, encoder = WireCoding.encoder
        #expect(decoder !== WireCoding.decoder && encoder !== WireCoding.encoder)
        decoder.keyDecodingStrategy = .useDefaultKeys
        encoder.keyEncodingStrategy = .useDefaultKeys
        guard case .convertFromSnakeCase = WireCoding.decoder.keyDecodingStrategy else { Issue.record("decoder"); return }
        guard case .convertToSnakeCase = WireCoding.encoder.keyEncodingStrategy else { Issue.record("encoder"); return }
    }
}
