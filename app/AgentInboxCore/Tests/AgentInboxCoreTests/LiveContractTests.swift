import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// What `LiveTests` leaves open about the stream, the reconnection delays and the presence reports (C2.4, CC-16):
/// - each rule of the event-stream format the parser follows (WHATWG HTML, "Interpreting an event stream"): a message's own
///   id and name, a blank line with no data, one space and no more, a field with no colon, the colons after the first, the
///   fields it ignores, comments inside a message, and Unicode scalars kept as sent (C0.4);
/// - every frame the stream sends, read by its name, and a frame that cannot be read, which throws without its value (C1.6)
///   and fails alone; the fake gateway's stream read through the client, line by line, as the live loop will read it;
/// - the delays around the 60 s reset, and with no stream at all;
/// - the touch reports' bodies (CC-16), their 10 s measured from the last report, and what leaving the foreground and a clock
///   set back do to them.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@Suite struct LiveContractTests {
    /// What the parser makes of `lines`, in order.
    func parse(_ lines: [String]) -> [SSEOutput] {
        var parser = SSEParser()
        return lines.compactMap { parser.feed(line: $0) }
    }
    func message(_ id: String?, _ event: String?, _ data: String) -> SSEOutput {
        .message(SSEMessage(id: id, event: event, data: data))
    }
    /// The event a frame named `name` carries, or `nil` (and a recorded issue) when it is not one.
    func event(_ name: String, _ data: String, line: UInt = #line) throws -> Event? {
        guard case .event(let event) = try StreamFrames.decode(SSEMessage(id: nil, event: name, data: data)) else {
            Issue.record("not an event (line \(line))")
            return nil
        }
        return event
    }
    /// The text of the `GatewayError.decoding` that reading `message` throws, or `nil` (and a recorded issue) when it ends any
    /// other way.
    func failure(_ message: SSEMessage, line: UInt = #line) -> String? {
        do { _ = try StreamFrames.decode(message); Issue.record("read (line \(line))"); return nil }
        catch GatewayError.decoding(let text) { return text }
        catch { Issue.record("\(error) (line \(line))"); return nil }
    }

    // MARK: The parser

    @Test func eachMessageHasItsOwnIdAndName() {
        // C2.4's stream: the counts frame that follows an item carries no id, and a name is not carried over either.
        #expect(parse(["id: 1043", "event: item", "data: {}", "", "event: counts", "data: {}", "", "data: {}", ""]) ==
                [message("1043", "item", "{}"), message(nil, "counts", "{}"), message(nil, nil, "{}")])
    }
    @Test func aBlankLineWithoutDataDispatchesNothingAndForgetsTheFields() {
        #expect(parse(["id: 7", "event: item", "", "data: x", ""]) == [message(nil, nil, "x")])
        #expect(parse(["", "", "retry: 10", ""]).isEmpty)
    }
    @Test func theLastIdAndNameWin() {
        #expect(parse(["id: 1", "event: a", "id: 2", "event: b", "data: x", ""]) == [message("2", "b", "x")])
    }
    @Test func onlyOneSpaceAfterTheColonIsDropped() {
        #expect(parse(["data:  two", "data:\ttab", "data:", "data: ", "event:  item", ""]) ==
                [message(nil, " item", " two\n\ttab\n\n")])
    }
    @Test func aLineWithoutAColonIsAFieldWithAnEmptyValue() {
        #expect(parse(["data", ""]) == [message(nil, nil, "")])
        #expect(parse(["id", "event", "data", "data", ""]) == [message("", "", "\n")])
    }
    @Test func aValueKeepsTheColonsAfterTheFirst() {
        #expect(parse([#"data: {"a":"b: c"}"#, "event: a:b", "id: 1:2", ""]) == [message("1:2", "a:b", #"{"a":"b: c"}"#)])
    }
    @Test func otherFieldsAreIgnoredAndNamesAreCaseSensitive() {
        #expect(parse(["retry: 5000", "Data: x", "DATA: y", "ID: 3", "Event: e", "foo: bar", " data: z", ""]).isEmpty)
        #expect(parse(["retry: 5000", "data: x", "foo", "Event: e", ""]) == [message(nil, nil, "x")])
    }
    @Test func commentsKeepWhatFollowsTheColonAndLeaveTheMessageOpen() {
        #expect(parse([":", ": keepalive", "::x", "data: a", ": between", "data: b", ""]) ==
                [.comment(""), .comment(" keepalive"), .comment(":x"), .comment(" between"), message(nil, nil, "a\nb")])
    }
    @Test func theParserReadsScalarsAndKeepsThem() throws {
        // U+0301, a combining acute accent, joins the colon or the space before it into one Swift `Character`; the format
        // reads code points, so the colon still ends the name and the space is still dropped.
        #expect(parse([":\u{301}x"]) == [.comment("\u{301}x")])
        #expect(parse(["data:\u{301}a", "data: \u{301}b", "event:\u{301}", ""]) == [message(nil, "\u{301}", "\u{301}a\n\u{301}b")])
        // `==` on strings ignores the difference between composed and decomposed forms; the bytes do not.
        let out = parse(["data: e\u{301} \u{e9}", "event: e\u{301}", ""])
        guard case .message(let decomposed)? = out.first else { Issue.record("no message"); return }
        #expect(Array(decomposed.data.utf8) == [0x65, 0xCC, 0x81, 0x20, 0xC3, 0xA9])
        #expect(decomposed.event.map { Array($0.utf8) } == [0x65, 0xCC, 0x81])
    }

    // MARK: The frames

    @Test func everyListedLogEventIsAnEventWhoseOwnTypeDecidesItsPayload() throws {
        let poll = String(decoding: Fixtures.data("c17-poll"), as: UTF8.self)
        let item = try event("item", #"{"seq": 1043, "at": "2026-11-07T22:10:02.000Z", "type": "item", "data": "# + poll + "}")
        guard case .item(let snapshot)? = item?.payload else { Issue.record("no item"); return }
        #expect(item?.seq == 1043 && snapshot.id == "qna:2b3b5c56de32")

        let chat = try event("message", #"{"seq": 1044, "at": "2026-11-07T22:29:50.000Z", "type": "message", "data": {"chat_id": "chat:48d63b54-1793914207", "message_id": "m-1000", "seq": 1044, "rev": 1, "from": "agent", "via": null, "device_id": null, "at": "2026-11-07T22:29:50.000Z", "text": "Shall I?", "format": "markdown", "ask": "Shall I?", "binding": null, "divider": null, "after_other_input": false, "delivery": null, "withheld": false}}"#)
        guard case .message(let said)? = chat?.payload else { Issue.record("no message"); return }
        #expect(said.messageId == "m-1000" && said.text == "Shall I?")

        let hold = try event("hold", #"{"seq": 1045, "at": "2026-11-07T22:20:05.123Z", "type": "hold", "data": {"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "device_id": "7c1e2b9a40d3", "op": "answer", "target": "qna:2b3b5c56de32", "targets": null, "state": "held", "due_at": "2026-11-07T22:20:08.123Z", "reason": null}}"#)
        guard case .hold(let held)? = hold?.payload else { Issue.record("no hold"); return }
        #expect(held.holdId == "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b" && held.state == .held)

        let roster = try event("roster", #"{"seq": 1046, "at": "2026-11-07T22:21:00.000Z", "type": "roster", "data": {"device_id": "0123456789ab", "name": "iPad", "platform": "ipados", "key_storage": "secure-enclave", "state": "pending", "awaiting": ["terminal", "device"], "paired_at": null, "revoked_at": null, "approved_by": null, "sig_key_sha256": "a", "roster_key_sha256": "b", "build": null}}"#)
        guard case .roster(let device)? = roster?.payload else { Issue.record("no device"); return }
        #expect(device.deviceId == "0123456789ab" && device.state == .pending)

        // The name says it is a log event; the event's own type says what it carries, here a type this build does not list.
        let unlisted = try event("item", #"{"seq": 1047, "at": "2026-11-07T22:21:00.000Z", "type": "fleet2", "data": {"x": 1}}"#)
        guard case .unknown("fleet2")? = unlisted?.payload else { Issue.record("not unknown"); return }
    }
    @Test func countsAndHealthReadTheirOwn() throws {
        let counts = SSEMessage(id: nil, event: "counts", data: #"{"unread":45,"blocking":13,"rest":32,"badge":10,"check":1,"unreachable":{"clio":11,"andoria-08":2}}"#)
        guard case .counts(let read) = try StreamFrames.decode(counts) else { Issue.record("no counts"); return }
        #expect(read == Counts(unread: 45, blocking: 13, rest: 32, badge: 10, check: 1, unreachable: ["clio": 11, "andoria-08": 2]))

        guard case .health(let empty) = try StreamFrames.decode(SSEMessage(id: nil, event: "health", data: "{}")) else {
            Issue.record("no health")
            return
        }
        #expect(empty == Health(at: nil, gateway: nil, scanner: nil, hosts: nil, sources: nil, writes: nil, routerCopy: nil,
                                notifier: nil, executors: nil, builds: nil, reconciliation: nil))
        let health = SSEMessage(id: nil, event: "health", data: #"{"at": "2026-11-07T22:20:05.000Z", "scanner": {"last_pass_at": null, "last_pass_ok": true, "silent_s": 40, "hosts_ok": ["hera"], "hosts_failed": ["clio"]}, "sources": {"router_store": "ok"}}"#)
        guard case .health(let snapshot) = try StreamFrames.decode(health) else { Issue.record("no health"); return }
        #expect(snapshot.scanner?.silentS == 40 && snapshot.scanner?.hostsFailed == ["clio"] && snapshot.sources == ["router_store": "ok"])
    }
    @Test func anyOtherNameIsOtherAndItsDataIsNotRead() throws {
        for name in ["fleet", "notice", "Item", "counts ", "keepalive"] {
            guard case .other(let other) = try StreamFrames.decode(SSEMessage(id: "9", event: name, data: "not JSON")) else {
                Issue.record("\(name) was read")
                continue
            }
            #expect(other == name)
        }
        // No name, or an empty one: C2.4 names every frame, so neither is taken for the format's default, `message`.
        for name in [nil, ""] as [String?] {
            let unnamed = SSEMessage(id: "1048", event: name, data: #"{"seq": 1048, "at": "2026-11-07T22:21:00.000Z", "type": "message", "data": {}}"#)
            guard case .other("") = try StreamFrames.decode(unnamed) else { Issue.record("an unnamed frame was read"); continue }
        }
    }
    @Test func aFrameThatCannotBeReadThrowsWithoutItsValue() {
        let secret = "Positron text that no log may hold"
        #expect(failure(SSEMessage(id: "1044", event: "item", data: #"{"seq": 1044, "at": "\#(secret)", "type": "item", "data": {}}"#))
                == "Event: dataCorrupted at at")
        #expect(failure(SSEMessage(id: nil, event: "health", data: #"{"hosts": [{"host": "clio", "reachable": false, "since": "\#(secret)", "open_items": 1, "blocking_items": 1}]}"#))
                == "Health: dataCorrupted at hosts[0].since")
        // F19: a null `gateway.commit` is legal while git cannot read it; a null `env` is not.
        #expect(failure(SSEMessage(id: nil, event: "health", data: #"{"gateway": {"env": null, "commit": null, "started_at": null}}"#))
                == "Health: valueNotFound at gateway.env")
        #expect(failure(SSEMessage(id: nil, event: "counts", data: #"{"unread": 1, "blocking": 1, "rest": 0, "check": 0, "unreachable": {}}"#))
                == "Counts: keyNotFound at badge")
        #expect(failure(SSEMessage(id: nil, event: "health", data: "not JSON")) == "Health: dataCorrupted")
        #expect(failure(SSEMessage(id: "1049", event: "roster", data: "")) == "Event: dataCorrupted")
    }
    @Test func aFrameThatCannotBeReadFailsAlone() throws {
        // A health frame whose router copy has no commit (C10.1 has no Null column), between two frames that read.
        let lines = ["id: 1043", "event: item", #"data: {"seq":1043,"at":"2026-11-07T22:10:02.000Z","type":"item","data":{}}"#, "",
                     "event: health", #"data: {"router_copy":{"commit":null}}"#, "",
                     "event: counts", #"data: {"unread":0,"blocking":0,"rest":0,"badge":0,"check":0,"unreachable":{}}"#, ""]
        let frames = parse(lines).map { output -> StreamFrame? in
            guard case .message(let message) = output else { return nil }
            return try? StreamFrames.decode(message)
        }
        try #require(frames.count == 3)
        guard case .event(let event)? = frames[0], case .counts(let counts)? = frames[2] else { Issue.record("lost a frame"); return }
        #expect(event.seq == 1043 && frames[1] == nil && counts.badge == 0)
    }
    @Test(.timeLimit(.minutes(1))) func theFakeGatewaysStreamReadsAsItsFrames() async throws {
        let clock = TestClock(), fake = FakeGateway(now: { clock.now })
        let client = GatewayClient(transport: fake, identity: TestIdentity(), journal: nil, now: { clock.now })
        var lines = try await client.lines(.stream(after: 1010)).makeAsyncIterator()
        var parser = SSEParser(), out: [SSEOutput] = []
        func read(until count: Int) async throws {
            while out.count < count, let line = try await lines.next() {
                if let output = parser.feed(line: line) { out.append(output) }
            }
        }
        try await read(until: 2)
        try #require(out.count == 2)
        for (output, seq) in zip(out, [1011, 1012]) {
            guard case .message(let message) = output, case .event(let event) = try StreamFrames.decode(message),
                  case .item(let item) = event.payload
            else { Issue.record("no item at \(seq)"); continue }
            #expect(message.id == String(seq) && message.event == "item" && event.seq == seq && item.seq == seq)
        }
        // M23: the replay is followed by a `counts` frame and a `health` frame, with no `id:`, as hera's stream sends them.
        try await read(until: 4)
        try #require(out.count == 4)
        guard case .message(let tally) = out[2], case .counts(let counts) = try StreamFrames.decode(tally),
              case .message(let snapshot) = out[3], case .health(let health) = try StreamFrames.decode(snapshot)
        else { Issue.record("no counts and health after the replay"); return }
        #expect(tally.id == nil && snapshot.id == nil && counts == Fixtures.streamBasicCounts && health == Fixtures.streamBasicHealth)
        clock.advance(1)
        fake.advance(to: clock.now)
        try await read(until: 5)
        #expect(out.count == 5 && out.last == .comment(" keepalive 2026-11-07T22:20:06.000Z"))
    }

    // MARK: Reconnection (C2.4)

    @Test func sixtySecondsExactlyResetTheDelaysAndJustUnderDoesNot() {
        var r = ReconnectPolicy()
        #expect([r.delay(afterStreamLived: nil), r.delay(afterStreamLived: .seconds(5))] == [.seconds(1), .seconds(2)])
        #expect(r.delay(afterStreamLived: .seconds(60)) == .seconds(1))
        #expect(r.delay(afterStreamLived: .milliseconds(59_999)) == .seconds(2))
        #expect(r.delay(afterStreamLived: .seconds(3_600)) == .seconds(1))
    }
    @Test func withNoStreamAtAllTheDelaysClimbAndStayAt30() {
        var r = ReconnectPolicy()
        let delays = (0..<200).map { _ in r.delay(afterStreamLived: nil) }
        #expect(Array(delays.prefix(6)) == [1, 2, 4, 8, 16, 30].map { Duration.seconds($0) })
        #expect(delays.dropFirst(5).allSatisfy { $0 == .seconds(30) })
    }
    @Test func afterAResetTheDelaysClimbAgainFromTheFirst() {
        var r = ReconnectPolicy()
        _ = (0..<3).map { _ in r.delay(afterStreamLived: .seconds(1)) }
        let again = [r.delay(afterStreamLived: .seconds(90))] + (0..<6).map { _ in r.delay(afterStreamLived: .seconds(59)) }
        #expect(again == [1, 2, 4, 8, 16, 30, 30].map { Duration.seconds($0) })
    }

    // MARK: Presence (CC-16)

    @Test func theReportsAreCC16sBodies() throws {
        var p = PresenceThrottle()
        let report = p.touched(at: Date(timeIntervalSince1970: 1_794_090_005.123))
        let touch = try #require(report)
        #expect(touch == PresenceBody(foreground: true, touchedAt: WireTime(string: "2026-11-07T22:20:05.123Z")))
        #expect(String(decoding: CanonicalJSON.encode(touch.json), as: UTF8.self) == #"{"foreground":true,"touched_at":"2026-11-07T22:20:05.123Z"}"#)
        #expect(String(decoding: CanonicalJSON.encode(p.leftForeground().json), as: UTF8.self) == #"{"foreground":false,"touched_at":null}"#)
    }
    @Test func theTenSecondsRunFromTheLastReport() {
        var p = PresenceThrottle(); let t = Date(timeIntervalSince1970: 1_794_090_005)
        let reported = [0, 3, 6, 9.999, 10, 15, 19.999, 20].map { p.touched(at: t + $0)?.touchedAt }
        #expect(reported == [t, nil, nil, nil, t + 10, nil, nil, t + 20].map { $0.map(WireTime.init(date:)) })
        // A touch every 0.7 s for two minutes: each report comes with the first touch 10 s or more after the one before.
        var q = PresenceThrottle()
        let times = (0...171).compactMap { q.touched(at: t + Double($0) * 0.7)?.touchedAt?.millis }
        let gaps = zip(times.dropFirst(), times).map { $0 - $1 }
        #expect(times.count == 12 && gaps.allSatisfy { (10_000..<10_700).contains($0) })
    }
    @Test func leavingTheForegroundLetsTheNextTouchThroughAtOnce() {
        var p = PresenceThrottle(); let t = Date(timeIntervalSince1970: 1_794_090_005)
        #expect(p.touched(at: t) != nil)
        #expect(p.leftForeground() == PresenceBody(foreground: false, touchedAt: nil))
        #expect(p.touched(at: t + 2)?.touchedAt == WireTime(date: t + 2) && p.touched(at: t + 5) == nil)
    }
    @Test func aTouchDatedBeforeTheLastReportIsReported() {
        var p = PresenceThrottle(); let t = Date(timeIntervalSince1970: 1_794_090_005)
        #expect(p.touched(at: t) != nil)
        #expect(p.touched(at: t - 3_600)?.touchedAt == WireTime(date: t - 3_600))
        #expect(p.touched(at: t - 3_595) == nil && p.touched(at: t - 3_590) != nil)
    }
}
