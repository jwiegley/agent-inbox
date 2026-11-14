import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// What `FakeGatewayTests` leaves open about the fake gateway (the plan's Task 13 table, C1 to C3 and C6): the fixture's twelve
/// items, the log's pages, every read and every held write, the messages and the chats, pairing, the stream, and what a test
/// scripts or fails.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app's fixture mode does
/// (PP-20). Writes go through `GatewayClient` and its public endpoints, and what the client cannot make goes straight to
/// `FakeGateway.send`. An `await` stands only at the left of an expectation: the right of `&&` is an autoclosure that cannot
/// suspend.
@Suite struct FakeGatewayContractTests {
    let digest = "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a"
    let poll = "qna:2b3b5c56de32"
    let notice = "page:0123456789abcdef0123456789abcdef"
    let clioNotice = "page:00112233445566778899aabbccddeeff"
    let discussion = "chat:48d63b54-1793914207"
    let steward = "stq:ingest-steward:ingest-2"
    let johnsFixtureMessage = "7d3e9c1a-5b2f-4e8d-9a6c-1f2e3d4c5b6a"

    func setup() -> (FakeGateway, GatewayClient, TestClock) {
        let clock = TestClock(); let fake = FakeGateway(now: { clock.now })
        return (fake, GatewayClient(transport: fake, identity: TestIdentity(), journal: nil, now: { clock.now }), clock)
    }
    func sync(_ c: GatewayClient, after: Int = 0, limit: Int = 500) async throws -> SyncResponse {
        try await c.call(.sync(after: after, limit: limit, auditAfter: 0, build: BuildReport(commit: "dev", profileExpiresAt: nil)))
    }
    func events(_ c: GatewayClient, after: Int) async throws -> [Event] {
        try await sync(c, after: after).events.compactMap(\.value)
    }
    func latest(_ c: GatewayClient, _ id: String) async throws -> Item? {
        try await sync(c).events.compactMap(\.value).compactMap(\.item).last { $0.id == id }
    }
    func answer(_ clock: TestClock, key: String = "1", id: String = Ids.newUUID(), holdMs: Int = 3000) -> AnswerBody {
        AnswerBody(answerId: id, choice: key, condition: nil, displayDigest: digest, givenAt: WireTime(date: clock.now), holdMs: holdMs,
                   outbox: false, path: .screen)
    }
    func message(_ text: String, id: String = Ids.newUUID()) -> MessageBody {
        MessageBody(messageId: id, text: text, asCommand: false, confirm: nil, holdMs: 3000)
    }
    /// The refusal that `call` ends in, or `nil` (and a recorded issue) when it ends any other way.
    func refused<R>(_ call: () async throws -> R, line: UInt = #line) async -> (status: Int, body: GatewayErrorBody)? {
        do { _ = try await call(); Issue.record("expected a refusal (line \(line))"); return nil }
        catch let GatewayError.refused(status, body) { return (status, body) }
        catch { Issue.record("\(error) (line \(line))"); return nil }
    }
    func raw(_ fake: FakeGateway, _ method: String, _ path: String, query: String = "", body: String = "") async throws -> HTTPResponse {
        try await fake.send(HTTPRequest(method: method, path: path, query: query, headers: [:], body: Data(body.utf8)), via: .lan,
                            timeout: .seconds(1))
    }
    func advance(_ fake: FakeGateway, _ clock: TestClock, _ seconds: TimeInterval) {
        clock.advance(seconds); fake.advance(to: clock.now)
    }

    // MARK: The fixture

    /// The plan's table of twelve items, row by row: id, kind, source, run, host and `since`.
    @Test func theTwelveItemsAreTheTablesRows() async throws {
        let (_, c, _) = setup()
        let rows: [(String, ItemKind, ItemSource, StreamRun?, String, String)] = [
            (poll, .poll, .menu, .blocking, "hera", "22:08:10"),
            ("qna:7d0e4b1c9a2f", .poll, .menu, .blocking, "hera", "22:10:02"),
            ("qna:4a5b6c7d8e9f", .yesno, .proseYesno, .blocking, "andoria-08", "22:12:00"),
            ("qna:9f3c0d1e2a4b", .yesno, .permission, .blocking, "andoria-08", "22:14:00"),
            (steward, .poll, .steward, .blocking, "hera", "22:16:00"),
            ("stq:nix-steward:nix-4", .poll, .steward, .blocking, "hera", "22:18:00"),
            ("qna:c1c2c3c4c5c6", .poll, .menu, .blocking, "clio", "21:05:00"),
            (notice, .notice, .page, .rest, "hera", "19:20:00"),
            (discussion, .chat, .discussion, .rest, "hera", "21:32:00"),
            ("page:fedcba9876543210fedcba9876543210", .chat, .page, .rest, "hera", "21:49:00"),
            (clioNotice, .notice, .page, .rest, "clio", "21:10:00"),
            ("qna:e1e2e3e4e5e6", .poll, .menu, nil, "hera", "21:39:51"),
        ]
        let items = try await events(c, after: 0).compactMap(\.item)
        #expect(items.count == rows.count)
        for (item, row) in zip(items, rows) {
            #expect(item.id == row.0 && item.kind == row.1 && item.source == row.2 && item.stream == row.3 &&
                    item.asker.host == row.4, "\(row.0)")
            #expect(item.since == WireTime(string: "2026-11-07T\(row.5).000Z"), "\(row.0)")
        }
        #expect(items.map(\.positron) == [false, true] + Array(repeating: false, count: 10))
    }
    @Test func theItemsCarryWhatTheTableGivesThem() async throws {
        let (_, c, _) = setup(); let items = try await events(c, after: 0).compactMap(\.item)
        func item(_ id: String) throws -> Item { try #require(items.first { $0.id == id }) }
        let yesno = try item("qna:4a5b6c7d8e9f")
        #expect(yesno.ask == "Shall I restart ingest-worker on andoria-08 now?" && yesno.options?.map(\.label) == ["Yes", "No"])
        #expect(yesno.risk == Risk(level: .risky, rule: "prose-yesno", contextWord: nil) && yesno.asker.sessionId == "c3d4e5f6-1794010000")
        #expect(yesno.asker.title == "ingest-worker-2" && yesno.blocking.value && yesno.native.routerId == "4a5b6c7d8e9f")
        let ready = try item(steward)
        #expect(ready.options?.map(\.key) == ["A", "B"] && ready.options?.map(\.label) == ["seed backlog", "wait"] &&
                ready.options?.map(\.recommended) == [true, false])
        #expect(ready.options?.allSatisfy(\.enabled) == true && ready.risk.level == .routine && ready.blocking.how == "steward-items")
        #expect(ready.escapes.reply == Escape(enabled: true, via: .stewardCondition, reason: nil) &&
                ready.escapes.chat == Escape(enabled: true, via: .conductor, reason: nil))
        #expect(ready.escapes.more?.enabled == true && ready.escapes.drop?.enabled == true && ready.escapes.drop?.via == .conductor)
        #expect(ready.asker.title == "ingest-steward" && ready.asker.sessionId == "6f7a8b9c-1794003700" && ready.asker.topic == "ingest")
        #expect(ready.deadline == WireTime(string: "2026-11-08T17:00:00.000Z") &&
                ready.defaultAction == ItemDefault(text: "hold", byText: "17:00Z"))
        let stall = try item(notice)
        #expect(stall.ask == "ledger-semantics: no meaningful pane progress for 30 min" && stall.asker.title == "director" &&
                stall.contextFormat == .pane)
        #expect(stall.escapes == Escapes(reply: nil, chat: nil, more: nil, drop: nil) && stall.options == [])
        let chat = try item(discussion)
        #expect(chat.asker.title == "ingest-worker-3" && chat.chat?.binding == "9a8b7c6d5e4f3a2b1c0d9e8f" && chat.chat?.turn == .john)
        #expect(chat.chat?.quickReplies == ["Yes", "No"] && chat.chat?.route == .discussion &&
                chat.ask == "Shall I also migrate the 2025 archive now?")
        #expect(chat.native.discussionIds == ["9a8b7c6d5e4f3a2b1c0d9e8f"] && chat.fingerprint == "9a8b7c6d5e4f3a2b1c0d9e8f")
        let page = try item("page:fedcba9876543210fedcba9876543210")
        #expect(page.chat?.route == .pane && page.marks.needsPane == "Answer in the pane" && page.asker.title == "mail-dev")
        #expect(page.ask == "Should the send log keep subjects for 7 days?" && page.chat?.quickReplies == [])
        let clio = try item("qna:c1c2c3c4c5c6"), clioPage = try item(clioNotice)
        #expect(clio.asker.host == "clio" && clioPage.asker.host == "clio" &&
                clioPage.escapes == Escapes(reply: nil, chat: nil, more: nil, drop: nil))
        let done = try item("qna:e1e2e3e4e5e6")
        #expect(done.state == .answered && done.stream == nil &&
                done.reason == Reason(code: "answered", text: "Answered 2 · 9 s", at: WireTime(string: "2026-11-07T21:40:00.000Z")!))
        #expect(done.answer?.by == .app && done.answer?.path == "screen" && done.answer?.choice == "2" &&
                done.answer?.receipt.state == .recorded)
    }
    @Test func everyFixtureItemHasItsOwnTagIdAndDigest() async throws {
        let (_, c, _) = setup(); let items = try await events(c, after: 0).compactMap(\.item)
        #expect(Set(items.map(\.tag)).count == 12 && items.allSatisfy { Ids.isTag($0.tag) && Ids.isItemId($0.id) && !$0.hasUnknownValues })
        for item in items where item.id.hasPrefix("page:") {
            let key = try #require(item.native.dedupeKey)
            #expect(key.count == 64 && key.hasPrefix(item.id.dropFirst("page:".count)), "\(item.id)")
        }
        for item in items where !item.withheld { #expect(DisplayDigest.compute(for: item) == item.displayDigest, "\(item.id)") }
        let positron = try #require(items.first { $0.positron })
        #expect(positron.withheld && positron.risk.level == .protected && positron.options == nil && positron.ask == nil &&
                positron.native.location == nil)
        #expect(positron.displayDigest == "e3ec6e04df440eb6e363e644d3fb8717365b14a0cd4b360da8c6cebfd45931d7")
    }
    @Test func theRunsAddUpToTheCounts() async throws {
        let (_, c, _) = setup(); let items = try await events(c, after: 0).compactMap(\.item)
        let unread = items.filter { $0.stream != nil }
        #expect(unread.count == 11 && unread.filter { $0.stream == .blocking }.count == 7 &&
                unread.filter { $0.stream == .rest }.count == 4)
        #expect(items.filter { $0.asker.host == "clio" }.count == 2)
        #expect(unread.filter { $0.stream == .blocking && $0.asker.host != "clio" }.count == 6)
    }

    // MARK: Sync

    @Test func aPageFollowsAfterAndLimit() async throws {
        let (_, c, clock) = setup()
        let page = try await sync(c, after: 1004, limit: 3)
        #expect(page.events.compactMap(\.value).map(\.seq) == [1005, 1006, 1007] && page.next == 1007 && page.head == 1012 && page.more)
        let rest = try await sync(c, after: 1007)
        #expect(rest.events.count == 5 && rest.next == 1012 && !rest.more)
        let none = try await sync(c, after: 1012)
        #expect(none.events.isEmpty && none.next == 1012 && none.head == 1012 && !none.more)
        #expect(none.serverTime == WireTime(date: clock.now))
        let base = AuditBase(seq: 0, hash: String(repeating: "0", count: 64))
        #expect(none.audit == AuditPage(records: [], head: 0, more: false, base: base))
        #expect(none.roster.isEmpty)
    }
    @Test func theFixturesCountsAndHealthAreServedAsTheyStand() async throws {
        let (_, c, _) = setup(); let r = try await sync(c)
        #expect(r.counts == Counts(unread: 11, blocking: 7, rest: 4, badge: 6, check: 0, unreachable: ["clio": 2]))
        let health = try #require(r.health)
        #expect(health.scanner?.silentS == 40 && health.scanner?.lastPassOk == true && health.writes?.enabled == true)
        let since = WireTime(string: "2026-11-07T21:02:00.000Z")
        #expect(health.hosts == [HostHealth(host: "clio", reachable: false, since: since, openItems: 2, blockingItems: 1)])
        #expect(health.reconciliation == Reconciliation(
            date: "2026-11-07", discordPages: 142, appItems: 142, missing: 0, appOnly: 0, missedMenus: 1))
        #expect(health.routerCopy?.commitsSince == 1 && health.routerCopy?.drift == false && health.notifier?.state == "off")
    }
    /// The log is the fixture's: its three chat messages first (M46: an agent's markdown, John's plain message with the same
    /// metacharacters, and the agent's reply), each at its own `at`, then its twelve items.
    /// F22 (as amended): `health-nulls` is `stream-basic` with every null C10.1 allows in its health block (the scanner before
    /// a pass, the router copy before its first approval, a gateway's and a build's commit git could not read), for the UI
    /// test that shows them; the block reads whole.
    @Test func theHealthNullsFixtureServesTheLegalNulls() async throws {
        let clock = TestClock(), fake = FakeGateway(fixture: "health-nulls", now: { clock.now })
        let c = GatewayClient(transport: fake, identity: TestIdentity(), journal: nil, now: { clock.now })
        let health = try #require(try await sync(c).health)
        #expect(health.gateway?.commit == nil && health.gateway?.env == "dev")
        #expect(health.scanner?.lastPassAt == nil && health.scanner?.lastPassOk == nil && health.scanner?.silentS == nil)
        #expect(health.routerCopy?.commit == nil && health.routerCopy?.approvedAt == nil && health.builds?.first?.commit == nil)
        #expect(try await sync(c).events.count == 15)
    }
    @Test func everySnapshotCarriesItsEventsSeqAndNoContext() async throws {
        let (_, c, _) = setup(); let all = try await events(c, after: 0)
        #expect(all.map(\.seq) == [995, 997, 999] + Array(1001...1012))
        let messages = all.prefix(3).compactMap(\.message)
        #expect(messages.map(\.messageId) == ["m-995", johnsFixtureMessage, "m-999"] && messages.map(\.seq) == [995, 997, 999])
        #expect(messages.map(\.from) == [.agent, .john, .agent] && messages.map(\.format) == [.markdown, .plain, .plain])
        #expect(zip(all.prefix(3), messages).allSatisfy { $0.at == $1.at } && messages.allSatisfy { $0.chatId == discussion })
        #expect(messages[0].text?.contains("**day segments**") == true && messages[0].text?.contains("](https://") == true)
        #expect(messages[1].text == "Take **day segments**, as in [archive layouts](https://example.com/archive-layouts).")
        for event in all.dropFirst(3) {
            let item = try #require(event.item)
            #expect(item.seq == event.seq && item.context == nil && event.at == item.since, "\(item.id)")
        }
    }

    /// M23: a cursor above the head is 410 `resync`, from the sync and from the stream before it starts (C2.5); a query out
    /// of hera's form is 400 `malformed`; the stream is refused while a pairing waits, as the sync is.
    @Test func edgesOfTheSyncAndTheStreamAreHeras() async throws {
        let (fake, c, _) = setup()
        let ahead = await refused { try await sync(c, after: 1013) }
        #expect(ahead?.status == 410 && ahead?.body.error.code == "resync" && ahead?.body.error.reason == "Too far behind: reloading.")
        #expect(ahead?.body.error.args == .object(["oldest": .int(0), "head": .int(1012)]))
        let streamAhead = await refused { try await c.lines(.stream(after: 2000)) }
        #expect(streamAhead?.status == 410 && streamAhead?.body.error.code == "resync")
        let queries: [(String, String)] = [
            ("/v1/sync", "after=x&audit_after=0"), ("/v1/sync", "audit_after=0"), ("/v1/sync", "after=0"),
            ("/v1/sync", "after=0&audit_after=0&limit=501"), ("/v1/sync", "after=0&after=1&audit_after=0"),
            ("/v1/history", "limit=0"), ("/v1/history", "cursor=next"), ("/v1/history", "since=yesterday"),
            ("/v1/items", "state=closed"), ("/v1/items", "state=open&ids=\(poll)"), ("/v1/items", "ids=\(poll),,\(notice)"),
            ("/v1/items", "ids=" + Array(repeating: poll, count: 51).joined(separator: ",")), ("/v1/stream", "after=-1"),
        ]
        for (path, query) in queries {
            let response = path == "/v1/stream"
                ? try await fake.lines(HTTPRequest(method: "GET", path: path, query: query, headers: [:], body: Data()), via: .lan).status
                : try await raw(fake, "GET", path, query: query).status
            #expect(response == 400, "\(path)?\(query)")
        }
        let twice = try await c.call(.items(ids: [poll, notice, poll]))
        #expect(twice.items.compactMap(\.value).map(\.id) == [poll, notice], "each id once, in the order asked")
        let body = PairBody(code: "x", name: "iPad", platform: "ipados", model: "iPad16,1", os: "26.4", keyStorage: "secure-enclave",
                            sigKey: "a", rosterKey: "b", build: BuildReport(commit: "dev", profileExpiresAt: nil), rekey: nil)
        _ = try await c.call(.pair(body))
        let pending = await refused { try await c.lines(.stream(after: 0)) }
        #expect(pending?.status == 403 && pending?.body.error.code == "device_pending")
    }

    // MARK: Items and history

    @Test func theOpenItemsAreTheUnreadStream() async throws {
        let (_, c, _) = setup(); let open = try await c.call(.openItems())
        let items = open.items.compactMap(\.value)
        #expect(open.head == 1012 && items.count == 11 && open.items.count == 11)
        #expect(items.allSatisfy { $0.stream != nil && $0.context == nil } && items.first { $0.positron }?.withheld == true)
    }
    @Test func anItemStaysAmongTheOpenItemsWhileItsAnswerIsHeldAndLeavesWhenItIsRecorded() async throws {
        let (fake, c, clock) = setup()
        _ = try await c.call(.answer(itemId: poll, body: answer(clock)))
        let held = try await c.call(.openItems()).items.compactMap(\.value)
        let item = held.first { $0.id == poll }
        #expect(held.count == 11 && item?.state == .held && item?.stream == nil)
        advance(fake, clock, 3.1)
        let recorded = try await c.call(.openItems()).items.compactMap(\.value)
        #expect(recorded.count == 10 && !recorded.contains { $0.id == poll })
    }
    @Test func theHistoryHoldsWhatLeftTheStreamNewestFirstAndSearchesIt() async throws {
        let (fake, c, clock) = setup()
        let since = try #require(WireTime(string: "2026-11-07T00:00:00.000Z"))
        let history = try await c.call(.history(since: since))
        #expect(history.items.compactMap(\.value).map(\.id) == ["qna:e1e2e3e4e5e6"] && history.nextCursor == nil && history.head == 1012)
        _ = try await c.call(.answer(itemId: poll, body: answer(clock)))
        advance(fake, clock, 3.1)
        let first = try await c.call(.history(since: since, limit: 1))
        #expect(first.items.compactMap(\.value).map(\.id) == [poll] && first.nextCursor == "1")
        let second = try await c.call(.history(since: since, limit: 1, cursor: first.nextCursor))
        #expect(second.items.compactMap(\.value).map(\.id) == ["qna:e1e2e3e4e5e6"] && second.nextCursor == nil)
        let full = try await c.call(.history(since: since, q: "FULL TEST"))
        let pipeline = try await c.call(.history(since: since, q: "ares-pipeline"))
        #expect(full.items.compactMap(\.value).map(\.id) == ["qna:e1e2e3e4e5e6"] && pipeline.items.compactMap(\.value).map(\.id) == [poll])
        #expect(try await c.call(.history(since: since, q: "nothing like it")).items.isEmpty)
        let later = try #require(WireTime(string: "2026-11-07T22:00:00.000Z"))
        #expect(try await c.call(.history(since: later)).items.compactMap(\.value).map(\.id) == [poll])
    }
    @Test func theTextSetAndTheContextComeOnlyWithTheCallsThatCarryThem() async throws {
        let (_, c, _) = setup()
        let snapshot = try #require(try await latest(c, "qna:7d0e4b1c9a2f"))
        #expect(snapshot.withheld && snapshot.ask == nil && snapshot.asker.title == nil && snapshot.options == nil)
        let page = try await c.call(.items(ids: ["qna:7d0e4b1c9a2f", poll, "qna:ffffffffffff"]))
        let fetched = try #require(page.items.first?.value)
        #expect(page.items.count == 2 && !fetched.withheld && fetched.context == nil)
        #expect(fetched.asker.title == "pos-train" && fetched.ask == "Retry the shard on gpu-7?")
        #expect(fetched.options?.map(\.label) == ["Retry", "Skip"] && fetched.options?.map(\.recommended) == [true, false])
        #expect(page.items.last?.value?.id == poll && page.items.last?.value?.context == nil)
        let whole = try await c.call(.item(id: "qna:7d0e4b1c9a2f")).item
        #expect(!whole.withheld && whole.context == "Shard 12 failed twice." && whole.displayDigest == snapshot.displayDigest)
        let personal = try await c.call(.item(id: poll)).item
        #expect(personal.context?.hasPrefix("I compared the two migration files.") == true && personal.seq == 1001)
        #expect(try await c.call(.item(id: "stq:nix-steward:nix-4")).item.context == nil)
        let missing = await refused { try await c.call(.item(id: "qna:ffffffffffff")) }
        #expect(missing?.status == 404 && missing?.body.error.code == "not_found" && missing?.body.error.reason == "Item not found.")
    }

    // MARK: Answers and holds

    @Test func anAnswerIsHeldAndItsReplayAndRivalsAreTold() async throws {
        let (_, c, clock) = setup(); let body = answer(clock)
        let first = try await c.call(.answer(itemId: poll, body: body))
        #expect(first.op == .answer && first.target == poll && first.answerId == body.answerId && first.messageId == nil && !first.replayed)
        #expect(first.dueAt == WireTime(millis: WireTime(date: clock.now).millis + 3000) && Ids.isUUID(first.holdId))
        // F25: hera announces the hold, `held`, before the item that holds the answer.
        let placed = try await events(c, after: 1012)
        #expect(placed.map(\.type.rawValue) == ["hold", "item"] && placed.first?.hold?.holdId == first.holdId &&
                placed.first?.hold?.state == .held)
        let held = try #require(try await latest(c, poll))
        #expect(held.state == .held && held.stream == nil && held.rev == 2 && held.seq == 1014 && held.reason == nil)
        #expect(held.answer?.answerId == body.answerId && held.answer?.by == .app && held.answer?.deviceId == "7c1e2b9a40d3")
        #expect(held.answer?.holdId == first.holdId && held.answer?.dueAt == first.dueAt && held.answer?.choice == "1")
        // hera stamps every receipt, a held one with the time of its acceptance (M27).
        #expect(held.answer?.receipt == Receipt(state: .held, code: nil, text: "Answered 1 · ares-pipeline · Undo",
                                                at: WireTime(date: clock.now)))

        let again = try await c.call(.answer(itemId: poll, body: body))
        #expect(again.replayed && again.holdId == first.holdId && again.receipt?.state == .held && again.dueAt == first.dueAt)
        #expect(try await sync(c).head == 1014)

        let different = await refused { try await c.call(.answer(itemId: poll, body: answer(clock, key: "2", id: body.answerId))) }
        #expect(different?.status == 422 && different?.body.error.code == "idempotency_mismatch")
        #expect(different?.body.error.reason == "That answer was already sent with different content.")

        let rival = await refused { try await c.call(.answer(itemId: poll, body: answer(clock, key: "2"))) }
        #expect(rival?.status == 409 && rival?.body.error.code == "already_answered" &&
                rival?.body.error.reason == "Already answered on iPhone: 1.")
        #expect(rival?.body.winner?.by == .app && rival?.body.winner?.deviceId == "7c1e2b9a40d3" && rival?.body.winner?.choice == "1")
        #expect(rival?.body.winner?.at == body.givenAt)
        #expect(try await sync(c).head == 1014)
    }
    @Test func anAnswerToAnAnsweredOrUnknownItemOrWithABadHoldIsRefused() async throws {
        let (_, c, clock) = setup()
        let answered = await refused { try await c.call(.answer(itemId: "qna:e1e2e3e4e5e6", body: answer(clock))) }
        #expect(answered?.status == 409 && answered?.body.winner?.choice == "2" &&
                answered?.body.error.reason == "Already answered on iPhone: 2.")
        let unknown = await refused { try await c.call(.answer(itemId: "qna:ffffffffffff", body: answer(clock))) }
        #expect(unknown?.status == 404 && unknown?.body.error.code == "not_found")
        let long = await refused { try await c.call(.answer(itemId: poll, body: answer(clock, holdMs: 10_001))) }
        #expect(long?.status == 422 && long?.body.error.code == "invalid_hold" &&
                long?.body.error.reason == "The hold must be 0 to 10 seconds.")
        let negative = await refused { try await c.call(.answer(itemId: poll, body: answer(clock, holdMs: -1))) }
        #expect(negative?.body.error.code == "invalid_hold")
        #expect(try await latest(c, poll)?.state == .open)
    }
    /// F25: the events come in hera's order: the hold `held` before the item that holds the answer (`Holds.place` within
    /// `_accept`); at the due time the hold `applied` first (`Holds._begin`), then the item `sending` with C11.2's `Sending
    /// {key}` (`_apply_answer`), then `answered` with its receipt.
    @Test func theOutcomeArrivesAsEventsInOrder() async throws {
        let (fake, c, clock) = setup()
        let hold = try await c.call(.answer(itemId: poll, body: answer(clock)))
        advance(fake, clock, 3.1)
        let after = try await events(c, after: 1012)
        try #require(after.map(\.seq) == Array(1013...1017) &&
                     after.map(\.type.rawValue) == ["hold", "item", "hold", "item", "item"])
        let placed = Hold(holdId: hold.holdId, deviceId: "7c1e2b9a40d3", op: .answer, target: poll, targets: nil, state: .held,
                          dueAt: hold.dueAt!, reason: nil)
        #expect(after[0].hold == placed && after[1].item?.state == .held && after[1].item?.answer?.holdId == hold.holdId)
        var applied = placed
        applied.state = .applied
        #expect(after[2].hold == applied)
        let sending = try #require(after[3].item)
        #expect(sending.state == .sending && sending.stream == nil && sending.rev == 3 && sending.reason == nil)
        #expect(sending.answer?.receipt == Receipt(state: .sending, code: nil, text: "Sending 1", at: hold.dueAt))
        #expect(sending.answer?.holdId == nil && sending.answer?.dueAt == nil && sending.answer?.answerId == hold.answerId)
        let answered = try #require(after[4].item)
        #expect(answered.state == .answered && answered.stream == nil && answered.rev == 4 && answered.seq == 1017)
        #expect(answered.reason == Reason(code: "answered", text: "Answered 1 · 3 s", at: hold.dueAt!))
        #expect(answered.answer?.receipt == Receipt(state: .recorded, code: nil, text: "✓ Recorded", at: hold.dueAt))
        #expect(answered.answer?.holdId == nil && answered.answer?.dueAt == nil && answered.answer?.answerId == hold.answerId)
        let replay = try await c.call(.answer(itemId: poll, body: answer(clock, id: hold.answerId ?? "")))
        #expect(replay.replayed && replay.receipt?.state == .recorded && replay.receipt?.text == "✓ Recorded")
        let late = await refused { try await c.call(.answer(itemId: poll, body: answer(clock, key: "2"))) }
        #expect(late?.status == 409 && late?.body.winner?.choice == "1")
    }
    @Test func aHoldOfZeroTakesEffectAtOnce() async throws {
        let (_, c, clock) = setup()
        let hold = try await c.call(.answer(itemId: poll, body: answer(clock, holdMs: 0)))
        #expect(hold.receipt?.state == .recorded && hold.dueAt == WireTime(date: clock.now))
        #expect(try await events(c, after: 1012).map(\.type.rawValue) == ["hold", "item", "hold", "item", "item"])
        #expect(try await latest(c, poll)?.state == .answered)
        let undo = await refused { try await c.call(.cancelHold(id: hold.holdId)) }
        #expect(undo?.status == 409 && undo?.body.error.code == "hold_applied")
    }
    /// C1.6 withholds `asker.title` from every stored or pushed form, so the receipt of a Positron answer leaves the title out,
    /// in the 202 and in the stored `answer.receipt` alike (the gateway plan's `test_positron_receipt_leaves_out_the_title`).
    @Test func aPositronAnswerNeverQuotesTheAskersWords() async throws {
        let (fake, c, clock) = setup()
        let text = "Answered 1 · Undo"
        let hold = try await c.call(.answer(itemId: "qna:7d0e4b1c9a2f", body: answer(clock)))
        #expect(hold.receipt?.text == text)
        let held = try #require(try await latest(c, "qna:7d0e4b1c9a2f"))
        #expect(held.withheld && held.asker.title == nil && held.answer?.condition == nil && held.answer?.receipt.text == text)
        advance(fake, clock, 3.1)
        let done = try #require(try await latest(c, "qna:7d0e4b1c9a2f"))
        #expect(done.withheld && done.reason?.text == "Answered 1 · 3 s" && done.ask == nil)
    }
    @Test func undoPutsTheItemBackInItsRunAndIsIdempotent() async throws {
        let (_, c, clock) = setup()
        let hold = try await c.call(.answer(itemId: poll, body: answer(clock)))
        let cancelled = try await c.call(.cancelHold(id: hold.holdId))
        #expect(cancelled == HoldCancelled(holdId: hold.holdId, state: .cancelled, op: .answer, target: poll))
        let after = try await events(c, after: 1014)
        try #require(after.map(\.type.rawValue) == ["item", "hold"])
        let restored = try #require(after[0].item)
        #expect(restored.state == .open && restored.stream == .blocking && restored.answer == nil && restored.reason == nil)
        #expect(restored.rev == 3 && restored.seq == 1015 && restored.displayDigest == digest)
        guard case .hold(let event) = after[1].payload else { Issue.record("hold event"); return }
        #expect(event.state == .cancelled && event.holdId == hold.holdId)
        let twice = try await c.call(.cancelHold(id: hold.holdId)), head = try await sync(c).head
        #expect(twice == cancelled && head == 1016)
        let replay = try await c.call(.answer(itemId: poll, body: answer(clock, id: hold.answerId ?? "")))
        #expect(replay.replayed && replay.receipt?.state == .cancelled)
        let unknown = await refused { try await c.call(.cancelHold(id: Ids.newUUID())) }
        #expect(unknown?.status == 404 && unknown?.body.error.code == "hold_not_found" && unknown?.body.error.reason == "Nothing to undo.")
        let next = try await c.call(.answer(itemId: poll, body: answer(clock, key: "2")))
        #expect(!next.replayed && next.holdId != hold.holdId)
    }
    @Test func aHoldPastItsDueTimeIsTooLateToUndoWithoutAnAdvance() async throws {
        let (_, c, clock) = setup()
        let hold = try await c.call(.answer(itemId: poll, body: answer(clock)))
        clock.advance(3)
        let late = await refused { try await c.call(.cancelHold(id: hold.holdId)) }
        #expect(late?.status == 409 && late?.body.error.code == "hold_applied" &&
                late?.body.error.reason == "Too late to undo: already sent.")
        #expect(try await latest(c, poll)?.state == .answered)
    }
    @Test func holdsTakeEffectInTheOrderOfTheirDueTimes() async throws {
        let (fake, c, clock) = setup()
        let slow = try await c.call(.read(itemId: notice, body: ReadBody(read: true, reason: "read", holdMs: 5000)))
        let quick = try await c.call(.answer(itemId: poll, body: answer(clock, holdMs: 1000)))
        advance(fake, clock, 2)
        let answered = try await latest(c, poll), stillHeld = try await latest(c, notice)
        #expect(answered?.state == .answered && stillHeld?.state == .held)
        advance(fake, clock, 4)
        let holds = try await events(c, after: 1012).compactMap(\.hold).filter { $0.state == .applied }
        #expect(holds.map(\.holdId) == [quick.holdId, slow.holdId])
    }

    // MARK: The other held writes

    @Test func markReadAndNoiseGiveTheirReasonsAndUnreadReopens() async throws {
        let (fake, c, clock) = setup()
        let read = try await c.call(.read(itemId: notice, body: ReadBody(read: true, reason: "read", holdMs: 3000)))
        let noise = try await c.call(.read(itemId: clioNotice, body: ReadBody(read: true, reason: "noise", holdMs: 3000)))
        #expect(read.op == .read && read.target == notice && read.receipt == nil && noise.op == .read && noise.target == clioNotice)
        // F26 (this pinned the notice open in its run): hera takes it `held`, out of the stream, while the hold lasts.
        let before = try #require(try await latest(c, notice))
        #expect(before.state == .held && before.stream == nil && before.reason == nil)
        advance(fake, clock, 3.1)
        let a = try #require(try await latest(c, notice)), b = try #require(try await latest(c, clioNotice))
        #expect(a.state == .markedRead && a.stream == nil && a.reason == Reason(code: "marked_read", text: "Marked read", at: read.dueAt!))
        #expect(b.state == .markedRead && b.stream == nil && b.reason == Reason(code: "noise", text: "Noise", at: noise.dueAt!))
        let back = try await c.call(.read(itemId: notice, body: ReadBody(read: false, reason: nil, holdMs: 3000)))
        let stillRead = try await latest(c, notice)
        #expect(back.op == .unread && stillRead?.state == .markedRead)
        advance(fake, clock, 3.1)
        let reopened = try #require(try await latest(c, notice))
        #expect(reopened.state == .open && reopened.stream == .rest && reopened.reason == nil)
        let body = ReadBody(read: true, reason: "read", holdMs: 3000)
        let unknown = await refused { try await c.call(.read(itemId: "page:ffffffffffffffffffffffffffffffff", body: body)) }
        #expect(unknown?.status == 404)
    }
    /// F26: an undone Mark read gives its item back as it was, with an item event before the hold's, as hera's `_release` does;
    /// a Done for now holds its open chat the same way while it lasts.
    @Test func anUndoneMarkReadOrDoneGivesItsItemBack() async throws {
        let (_, c, _) = setup()
        let read = try await c.call(.read(itemId: notice, body: ReadBody(read: true, reason: "read", holdMs: 3000)))
        let placed = try await events(c, after: 1012)
        #expect(placed.map(\.type.rawValue) == ["hold", "item"] && placed[1].item?.state == .held)
        _ = try await c.call(.cancelHold(id: read.holdId))
        let undone = try await events(c, after: 1014)
        try #require(undone.map(\.type.rawValue) == ["item", "hold"])
        let restored = try #require(undone[0].item)
        #expect(restored.state == .open && restored.stream == .rest && restored.reason == nil && restored.rev == 3)
        #expect(undone[1].hold?.state == .cancelled && undone[1].hold?.holdId == read.holdId)

        let done = try await c.call(.done(chatId: discussion, body: HoldBody(holdMs: 3000)))
        let chat = try #require(try await latest(c, discussion))
        #expect(chat.state == .held && chat.stream == nil && chat.reason == nil)
        _ = try await c.call(.cancelHold(id: done.holdId))
        let back = try #require(try await latest(c, discussion))
        #expect(back.state == .open && back.stream == .rest && back.chat == chat.chat)
    }
    @Test func aBatchIsOneHoldOverEveryNotice() async throws {
        let (fake, c, clock) = setup()
        let hold = try await c.call(.readBatch(body: ReadBatchBody(ids: [notice, clioNotice], holdMs: 3000)))
        #expect(hold.op == .readBatch && hold.target == notice)
        // F26: the hold, then each notice `held` while it lasts.
        let placed = try await events(c, after: 1012)
        try #require(placed.map(\.type.rawValue) == ["hold", "item", "item"])
        #expect(placed.compactMap(\.item).allSatisfy { $0.state == .held && $0.stream == nil })
        advance(fake, clock, 3.1)
        let after = try await events(c, after: 1015)
        try #require(after.map(\.type.rawValue) == ["hold", "item", "item"])
        #expect(after.compactMap(\.item).map(\.id) == [notice, clioNotice])
        #expect(after.compactMap(\.item).allSatisfy { $0.state == .markedRead && $0.stream == nil })
        guard case .hold(let applied) = after[0].payload else { Issue.record("hold event"); return }
        #expect(applied.targets == [notice, clioNotice] && applied.op == .readBatch && applied.state == .applied)
        let none = await refused { try await c.call(.readBatch(body: ReadBatchBody(ids: [], holdMs: 3000))) }
        #expect(none?.status == 400 && none?.body.error.reason == "Malformed request.")
    }
    @Test func doneForNowClosesTheChatAtItsDueTimeInHerasZone() async throws {
        let (fake, c, clock) = setup()
        let hold = try await c.call(.done(chatId: discussion, body: HoldBody(holdMs: 3000)))
        #expect(hold.op == .done && hold.target == discussion)
        advance(fake, clock, 3.1)
        let done = try #require(try await latest(c, discussion))
        #expect(done.state == .doneForNow && done.stream == nil &&
                done.reason == Reason(code: "done_for_now", text: "Done for now 14:20", at: hold.dueAt!))
    }
    /// M20: a Digest's and a `D-n undo`'s holds name the steward's chat, `chat:<session>` of its conductor session, as hera's
    /// `place_typed` targets them; a name the fleet does not list as a steward is 404 `not_a_steward`, a decision not of
    /// C0.5's form 404 `unknown_decision`, and a `D-n undo` without `confirmed: true` 422 `needs_confirmation`.
    @Test func moreDropDigestAndUndoChangeNoItem() async throws {
        let (fake, c, clock) = setup()
        let holds = [
            try await c.call(.more(itemId: steward, body: HoldBody(holdMs: 3000))),
            try await c.call(.drop(itemId: steward, body: DropBody(displayDigest: digest, holdMs: 3000))),
            try await c.call(.digest(steward: "nix-steward", body: HoldBody(holdMs: 3000))),
            try await c.call(.undoDecision(steward: "nix-steward", decision: "D-3", body: UndoDecisionBody(holdMs: 3000))),
        ]
        #expect(holds.map(\.op) == [.more, .drop, .digest, .undoDecision] &&
                holds.map(\.target) == [steward, steward, "chat:5e6f7a8b-1794003600", "chat:5e6f7a8b-1794003600"])
        // F25: each hold is announced as it is placed, and none takes an item.
        #expect(try await sync(c).head == 1016)
        advance(fake, clock, 3.1)
        let after = try await events(c, after: 1012)
        #expect(after.map(\.type.rawValue) == Array(repeating: "hold", count: 8) && after.compactMap(\.item).isEmpty)
        let unknown = await refused { try await c.call(.more(itemId: "stq:ingest-steward:ingest-9", body: HoldBody(holdMs: 3000))) }
        #expect(unknown?.status == 404)
        let notListed = await refused { try await c.call(.digest(steward: "ingest-steward", body: HoldBody(holdMs: 3000))) }
        #expect(notListed?.status == 404 && notListed?.body.error.code == "not_a_steward" &&
                notListed?.body.error.reason == "No such steward.")
        let director = await refused {
            try await c.call(.undoDecision(steward: "director", decision: "D-3", body: UndoDecisionBody(holdMs: 3000)))
        }
        #expect(director?.status == 404 && director?.body.error.code == "not_a_steward")
        let badForm = try await raw(fake, "POST", "/v1/decisions/nix-steward/D-0/undo", body: #"{"hold_ms": 3000, "confirmed": true}"#)
        let unconfirmed = try await raw(fake, "POST", "/v1/decisions/nix-steward/D-3/undo", body: #"{"hold_ms": 3000}"#)
        #expect(badForm.status == 404 && String(decoding: badForm.body, as: UTF8.self).contains(#""unknown_decision""#))
        #expect(unconfirmed.status == 422 && String(decoding: unconfirmed.body, as: UTF8.self).contains(#""needs_confirmation""#))
    }

    /// The status, code and line of a refusal `raw` got, or `nil` for a reply that is none.
    func refusal(_ response: HTTPResponse) -> (Int, String, String)? {
        guard let body = try? WireCoding.decoder.decode(GatewayErrorBody.self, from: response.body) else { return nil }
        return (response.status, body.error.code, body.error.reason)
    }
    func answerJSON(_ key: String, path: String = "screen", condition: String? = nil, outbox: Bool = false) -> String {
        let condition = condition.map { #""\#($0)""# } ?? "null"
        return #"{"answer_id": "\#(Ids.newUUID())", "choice": "\#(key)", "condition": \#(condition), "display_digest": "\#(digest)", "given_at": "2026-11-07T22:20:05.000Z", "outbox": \#(outbox), "path": "\#(path)", "hold_ms": 3000}"#
    }

    /// M21: the fake refuses, with hera's codes and C11.1's lines, what hera refuses on the body's shape or the item's kind
    /// (`_given`, `_check_item`, `_markable`, `_mark_batch`, `_done`, `_check_chat`, `_steward_question`, `_reply`, `_resend`),
    /// and changes nothing for it.
    @Test func whatHeraRefusesOnTheShapeOrTheKindIsRefusedSo() async throws {
        let (fake, c, _) = setup()
        func post(_ path: String, _ body: String) async throws -> (Int, String, String)? {
            refusal(try await raw(fake, "POST", path, body: body))
        }
        let answers: [(String, String, (Int, String, String))] = [
            (notice, answerJSON("1"), (422, "not_answerable", "Needs the pane for now.")),
            ("qna:9f3c0d1e2a4b", answerJSON("1"), (422, "needs_pane", "Answer in the pane.")),
            (poll, answerJSON("9"), (422, "invalid_choice", "Not one of its options.")),
            (poll, answerJSON("1", condition: "if green"), (422, "condition_not_allowed", "A condition goes only with a steward's letter.")),
            ("qna:4a5b6c7d8e9f", answerJSON("1", path: "swipe"), (422, "risky_path", "Risky: answer it on the item screen.")),
            ("qna:4a5b6c7d8e9f", answerJSON("1", outbox: true), (422, "risky_outbox", "Offline: answer it when hera is reachable.")),
            (poll, answerJSON("1", path: "elsewhere"), (400, "malformed", "Malformed request.")),
            (poll, #"{"answer_id": "not-a-uuid", "choice": "1", "hold_ms": 3000}"#, (400, "malformed", "Malformed request.")),
        ]
        for (id, body, expected) in answers {
            let got = try await post("/v1/items/\(id)/answer", body)
            #expect(got?.0 == expected.0 && got?.1 == expected.1 && got?.2 == expected.2, "\(id) \(body)")
        }
        let reads: [(String, String, String)] = [
            ("/v1/items/\(discussion)/read", #"{"read": true, "reason": "read", "hold_ms": 3000}"#, "use_done"),
            ("/v1/items/\(poll)/read", #"{"read": false, "reason": null, "hold_ms": 3000}"#, "item_changed"),
            ("/v1/items/\(poll)/read", #"{"read": true, "reason": "later", "hold_ms": 3000}"#, "malformed"),
            ("/v1/items/read", #"{"ids": ["\#(notice)", "\#(poll)"], "hold_ms": 3000}"#, "notices_only"),
            ("/v1/items/read", #"{"ids": ["\#(notice)", "page:ffffffffffffffffffffffffffffffff"], "hold_ms": 3000}"#, "not_found"),
            ("/v1/chats/\(poll)/done", #"{"hold_ms": 3000}"#, "not_found"),
            // hera's `_chat` reads only a `chat:` id, so the prose page's chat is none to post to.
            ("/v1/chats/page:fedcba9876543210fedcba9876543210/messages",
             #"{"message_id": "\#(Ids.newUUID())", "text": "Yes.", "as_command": false, "confirm": null, "hold_ms": 3000}"#, "not_found"),
            ("/v1/chats/\(poll)/messages",
             #"{"message_id": "\#(Ids.newUUID())", "text": "Yes.", "as_command": false, "confirm": null, "hold_ms": 3000}"#, "not_found"),
            ("/v1/items/\(poll)/more", #"{"hold_ms": 3000}"#, "not_answerable"),
            ("/v1/items/\(steward)/drop", #"{"display_digest": "\#(digest)", "hold_ms": 3000}"#, "needs_confirmation"),
            // The item's Reply is disabled.
            ("/v1/items/\(poll)/reply",
             #"{"message_id": "\#(Ids.newUUID())", "text": "Ship it.", "display_digest": "\#(digest)", "hold_ms": 3000}"#, "not_answerable"),
            ("/v1/chats/\(discussion)/messages/m-1000/resend", #"{"resend_id": "\#(Ids.newUUID())", "hold_ms": 3000}"#,
             "resend_unavailable"),
        ]
        for (path, body, code) in reads {
            let got = try await post(path, body)
            #expect(got?.1 == code, "\(path): \(String(describing: got))")
        }
        #expect(try await sync(c).head == 1012, "nothing refused changes the log")

        // A chat whose route is the pane's has no text path: `needs_pane`.
        var paned = try await c.call(.item(id: discussion)).item
        paned.id = "chat:aaaaaaaa-1794000000"; paned.seq = 1013; paned.tag = "aaaaaaaaaaaaaaaa"; paned.context = nil
        paned.chat?.route = .pane
        fake.emit(#"{"seq": 1013, "at": "2026-11-07T22:20:05.000Z", "type": "item", "data": "# +
                  String(decoding: try WireCoding.encoder.encode(paned), as: UTF8.self) + "}")
        let toPane = try await post("/v1/chats/\(paned.id)/messages",
                                    #"{"message_id": "\#(Ids.newUUID())", "text": "Yes.", "as_command": false, "confirm": null, "hold_ms": 3000}"#)
        #expect(toPane?.0 == 422 && toPane?.1 == "needs_pane" && toPane?.2 == "Answer in the pane.")

        // A batch keeps each notice once; a second Mark read of a notice the first holds is the first's (`_write_holding`).
        let batch = try await c.call(.readBatch(body: ReadBatchBody(ids: [notice, clioNotice, notice], holdMs: 3000)))
        #expect(try await events(c, after: 1013).first?.hold?.targets == [notice, clioNotice] && batch.target == notice)
        let again = await refused { try await c.call(.read(itemId: notice, body: ReadBody(read: true, reason: "read", holdMs: 3000))) }
        #expect(again?.status == 409 && again?.body.error.code == "already_answered" &&
                again?.body.error.reason == "Already answered on iPhone.")
        #expect(again?.body.winner?.by == .app && again?.body.winner?.choice == nil && again?.body.winner?.deviceId == "7c1e2b9a40d3")
    }

    /// M22: the gateway's lines the fake composes are C11's: an item whose asker shows no title holds its answer as
    /// `Answered {key} · Undo` (HELD_UNTITLED); `Answered {key} · {secs} s` counts from the tap to the due time; and
    /// `already_answered` reads its winner's line, by its `by`, with the choice, the default and the Positron flag as args.
    @Test func theGatewaysLinesAreC11s() async throws {
        let (fake, c, clock) = setup()
        var untitled = try await c.call(.item(id: poll)).item
        untitled.id = "qna:aaaaaaaaaaaa"; untitled.seq = 1013; untitled.tag = "aaaaaaaaaaaaaaaa"; untitled.asker.title = nil
        untitled.context = nil
        fake.emit(#"{"seq": 1013, "at": "2026-11-07T22:20:05.000Z", "type": "item", "data": "# +
                  String(decoding: try WireCoding.encoder.encode(untitled), as: UTF8.self) + "}")
        var body = answer(clock)
        body.givenAt = WireTime(date: clock.now - 2)
        let held = try await c.call(.answer(itemId: untitled.id, body: body))
        #expect(held.receipt?.text == "Answered 1 · Undo")
        advance(fake, clock, 3.1)
        #expect(try await latest(c, untitled.id)?.reason?.text == "Answered 1 · 5 s")

        var discord = try await c.call(.item(id: "qna:e1e2e3e4e5e6")).item
        discord.id = "qna:bbbbbbbbbbbb"; discord.seq = 1019; discord.tag = "bbbbbbbbbbbbbbbb"; discord.context = nil
        discord.answer?.by = .discord
        discord.answer?.deviceId = nil
        discord.defaultAction = ItemDefault(text: "skip", byText: "17:00Z")
        let head = try await sync(c).head
        discord.seq = head + 1
        fake.emit(#"{"seq": \#(head + 1), "at": "2026-11-07T22:20:05.000Z", "type": "item", "data": "# +
                  String(decoding: try WireCoding.encoder.encode(discord), as: UTF8.self) + "}")
        let lost = await refused { try await c.call(.answer(itemId: discord.id, body: answer(clock))) }
        #expect(lost?.status == 409 && lost?.body.error.reason == "Already answered on Discord: 2.")
        #expect(lost?.body.error.args == .object(["key": .string("2"), "default": .string("skip"), "positron": .bool(false)]))
    }

    // MARK: Messages

    @Test func aMessageIsHeldThenSavedAndItsReplayIsTold() async throws {
        let (fake, c, clock) = setup(); let body = message("Yes, migrate it.")
        let hold = try await c.call(.postMessage(chatId: discussion, body: body))
        #expect(hold.op == .message && hold.target == discussion && hold.messageId == body.messageId && hold.answerId == nil &&
                !hold.replayed)
        // F25: the hold is announced before John's message is stored.
        let placed = try await events(c, after: 1012)
        try #require(placed.map(\.type.rawValue) == ["hold", "message"])
        let sent = try #require(placed[1].message)
        #expect(sent.chatId == discussion && sent.messageId == body.messageId && sent.seq == 1014 && sent.rev == 1 && sent.from == .john)
        #expect(sent.via == "app" && sent.deviceId == "7c1e2b9a40d3" && sent.text == "Yes, migrate it." && sent.format == .plain)
        #expect(sent.binding == "9a8b7c6d5e4f3a2b1c0d9e8f" && sent.ask == nil && !sent.withheld && !sent.afterOtherInput)
        #expect(sent.delivery == Delivery(state: .inHold, wait: nil, line: nil, holdId: hold.holdId, dueAt: hold.dueAt, savedAt: nil,
                                          sentAt: nil, repliedAt: nil, resend: false))
        let again = try await c.call(.postMessage(chatId: discussion, body: body)), head = try await sync(c).head
        #expect(again.replayed && again.holdId == hold.holdId && head == 1014)
        let different = await refused { try await c.call(.postMessage(chatId: discussion, body: message("No.", id: body.messageId))) }
        #expect(different?.status == 422 && different?.body.error.code == "idempotency_mismatch")
        advance(fake, clock, 3.1)
        // F25 and M24: the hold `applied` first, then the message `sending`, as hera's `_apply_message` sets it, then `saved`.
        let after = try await events(c, after: 1014)
        try #require(after.map(\.type.rawValue) == ["hold", "message", "message"])
        #expect(after[1].message?.delivery?.state == .sending && after[1].message?.delivery?.line == "Sending")
        let saved = try #require(after[2].message)
        #expect(saved.messageId == body.messageId && saved.rev == 3 && saved.seq == 1017 && saved.text == "Yes, migrate it.")
        #expect(saved.delivery == Delivery(state: .saved, wait: nil, line: "Saved", holdId: nil, dueAt: nil, savedAt: hold.dueAt,
                                           sentAt: nil, repliedAt: nil, resend: false))
    }
    @Test func undoingAMessageCancelsItsDelivery() async throws {
        let (_, c, _) = setup()
        let hold = try await c.call(.postMessage(chatId: discussion, body: message("Wait.")))
        _ = try await c.call(.cancelHold(id: hold.holdId))
        let after = try await events(c, after: 1012)
        try #require(after.map(\.type.rawValue) == ["hold", "message", "message", "hold"])
        let cancelled = try #require(after[2].message)
        #expect(cancelled.delivery?.state == .cancelled && cancelled.delivery?.line == nil && cancelled.rev == 2)
    }
    @Test func theMessagesOfAChatAreTheFixturesPlusThoseSentNewestFirst() async throws {
        let (fake, c, clock) = setup()
        let page = try await c.call(.messages(chatId: discussion))
        let fixture = page.messages.compactMap(\.value)
        // The three of `chat-messages.json` that only this call serves, then the three the log carries too (M46).
        #expect(!page.more && fixture.map(\.messageId) == [
            "m-1000", "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "m-996", "m-999", johnsFixtureMessage, "m-995",
        ])
        #expect(fixture.map(\.from) == [.agent, .john, .agent, .agent, .john, .agent] &&
                fixture.map(\.seq) == [1000, 998, 996, 999, 997, 995])
        #expect(fixture[1].delivery?.state == .sent && fixture[1].delivery?.line == "Sent 14:20:05")
        #expect(fixture[1].text == "Append speed most, size least. Keep it greppable.")
        #expect(fixture[0].at == WireTime(string: "2026-11-07T22:29:50.000Z") &&
                fixture[2].at == WireTime(string: "2026-11-07T22:02:00.000Z"))
        #expect(fixture[0].text?.hasSuffix("Shall I also migrate the 2025 archive now? It takes about forty minutes.") == true)
        #expect(fixture[0].ask == "Shall I also migrate the 2025 archive now?" &&
                fixture[2].ask == "Which constraints matter to you for the archive format?")
        #expect(fixture.allSatisfy { $0.chatId == discussion && !$0.withheld && $0.binding == "9a8b7c6d5e4f3a2b1c0d9e8f" })

        _ = try await c.call(.postMessage(chatId: discussion, body: message("Yes.")))
        advance(fake, clock, 3.1)
        let sent = try await c.call(.messages(chatId: discussion)).messages.compactMap(\.value)
        // M24 and F22 point 5: hera orders a chat's messages by their `at`, ties by seq, so John's message of 22:20:05, its
        // seq the newest, comes after the agent's of 22:29:50 (this ordered them by seq); `before` pages by the place of the
        // message it names.
        #expect(sent.map(\.seq) == [1000, 1017, 998, 996, 999, 997, 995] && sent[1].text == "Yes." &&
                sent[1].delivery?.state == .saved)
        let older = try await c.call(.messages(chatId: discussion, before: 998, limit: 1))
        #expect(older.messages.compactMap(\.value).map(\.seq) == [996] && older.more)
        let oldest = try await c.call(.messages(chatId: discussion, before: 997))
        #expect(oldest.messages.compactMap(\.value).map(\.seq) == [995] && !oldest.more)
        let newer = try await c.call(.messages(chatId: discussion, before: 1000, limit: 1))
        #expect(newer.messages.compactMap(\.value).map(\.seq) == [1017] && newer.more)
        let carried = try await c.call(.messages(chatId: discussion, before: 1014, limit: 5))
        #expect(carried.messages.compactMap(\.value).map(\.seq) == [998, 996, 999, 997, 995] && !carried.more,
                "an older seq of John's message, which its first event carried, still names its place")
        #expect(try await c.call(.messages(chatId: discussion, before: 1001)).messages.isEmpty, "a seq that names no message")
        let zero = try await raw(fake, "GET", "/v1/chats/\(discussion)/messages", query: "limit=0")
        let tooMany = try await raw(fake, "GET", "/v1/chats/\(discussion)/messages", query: "limit=201")
        #expect(zero.status == 400 && tooMany.status == 400)
        #expect(try await c.call(.messages(chatId: "chat:5e6f7a8b-1794003600")).messages.isEmpty)
        let unknown = await refused { try await c.call(.postMessage(chatId: "chat:ffffffff-1", body: message("x"))) }
        #expect(unknown?.status == 404 && unknown?.body.error.code == "not_found")
    }

    // MARK: Chats

    /// C3.4: the chat a steward question opens is logged once, `created` true then, and holds no message, so it is out of the
    /// stream (`done_for_now`, no reason, John's turn) until John sends in it or the agent writes.
    @Test func aStewardQuestionOpensItsStewardsChatAndLogsItOnce() async throws {
        let (_, c, _) = setup()
        let opened = try await c.call(.chatFromItem(itemId: "stq:nix-steward:nix-4"))
        #expect(opened == ChatOpened(chatId: "chat:5e6f7a8b-1794003600", created: true))
        let chat = try await c.call(.item(id: opened.chatId)).item
        // hera's `_open_chat` stores `new_chat` in its run, not made empty as `POST /v1/chats` makes it (M24).
        #expect(chat.kind == .chat && chat.source == .conductor && chat.stream == .rest && chat.state == .open &&
                chat.reason == nil && chat.seq == 1013 && chat.rev == 1)
        #expect(chat.chat == ChatInfo(sessionId: "5e6f7a8b-1794003600", route: .conductor, binding: nil, turn: .john, parked: false,
                                      liveLine: nil, quickReplies: [], lastAgentAt: nil))
        #expect(chat.asker.title == "nix-steward" && chat.asker.steward == "nix-steward" && chat.asker.conductor == "nix-steward" &&
                chat.asker.topic == "nix-config")
        #expect(chat.ask == nil && chat.options == [] && chat.escapes.chat == Escape(enabled: true, via: .conductor, reason: nil) &&
                chat.escapes.reply == nil)
        #expect(Ids.isItemId(chat.id) && Ids.isTag(chat.tag) && !chat.hasUnknownValues && !chat.withheld)
        #expect(DisplayDigest.compute(for: chat) == chat.displayDigest)
        let again = try await c.call(.chatFromItem(itemId: "stq:nix-steward:nix-4")), head = try await sync(c).head
        #expect(again == ChatOpened(chatId: opened.chatId, created: false) && head == 1013)
        let logged = try #require(try await latest(c, opened.chatId))
        #expect(logged == chat)
        let ingest = try await c.call(.chatFromItem(itemId: steward))
        #expect(ingest == ChatOpened(chatId: "chat:6f7a8b9c-1794003700", created: true))
        #expect(try await c.call(.item(id: ingest.chatId)).item.asker.topic == "ingest")
    }
    /// F22 point 4: an item that is no steward question opens the chat its session has stored, `chat:<session>`, when that
    /// chat's source is `discussion`, as hera's `_discussion_chat` finds it.
    @Test func aDiscussionItemOpensItsSessionsChatAndAPollHasNone() async throws {
        let (_, c, _) = setup()
        #expect(try await c.call(.chatFromItem(itemId: discussion)) == ChatOpened(chatId: discussion, created: false))
        #expect(try await sync(c).head == 1012)
        for id in [poll, "qna:4a5b6c7d8e9f", notice] {
            let none = await refused { try await c.call(.chatFromItem(itemId: id)) }
            #expect(none?.status == 422 && none?.body.error.code == "chat_unavailable", "\(id)")
            #expect(none?.body.error.reason == "Chat with this session in the pane for now.")
        }
        let unknown = await refused { try await c.call(.chatFromItem(itemId: "qna:ffffffffffff")) }
        #expect(unknown?.status == 404)
    }
    /// C3.4: a conductor's chat is made out of the stream (`done_for_now`, no reason, John's turn), and once stored is
    /// returned as it stands, `created` false; a stored chat whose session nothing but the chat names, one the catalog no
    /// longer lists (the ruling on Task 3's parked `resend_needs_pane`), is 422 `chat_unavailable`, as hera's
    /// `session_chat` asks its catalog first (R7); a session not of C0.5's form is 400 `malformed`.
    @Test func aConductorChatIsOpenedBySessionAndCreatedOnce() async throws {
        let (fake, c, _) = setup()
        let director = try await c.call(.openChat(session: "0d1e2c3f-1793990000"))
        #expect(director == ChatOpened(chatId: "chat:0d1e2c3f-1793990000", created: true))
        let chat = try await c.call(.item(id: director.chatId)).item
        #expect(chat.asker.title == "director" && chat.asker.conductor == "director" && chat.asker.steward == nil &&
                chat.asker.host == "hera")
        #expect(chat.chat?.route == .conductor && chat.chat?.turn == .john && chat.stream == nil && chat.state == .doneForNow &&
                chat.reason == nil && DisplayDigest.compute(for: chat) == chat.displayDigest)
        let again = try await c.call(.openChat(session: "0d1e2c3f-1793990000")), head = try await sync(c).head
        #expect(again == ChatOpened(chatId: director.chatId, created: false) && head == 1013)
        let nix = try await c.call(.openChat(session: "5e6f7a8b-1794003600"))
        let nixChat = try await c.call(.item(id: nix.chatId)).item
        #expect(nix.created && nixChat.asker.steward == "nix-steward" && nixChat.asker.topic == "nix-config")
        #expect(try await events(c, after: 1012).compactMap(\.item).map(\.id) == [director.chatId, nix.chatId])
        let worker = await refused { try await c.call(.openChat(session: "48d63b54-1793914207")) }
        #expect(worker?.status == 422 && worker?.body.error.code == "chat_unavailable")
        #expect(worker?.body.error.reason == "Chat with this session in the pane for now.")
        let garbled = try await raw(fake, "POST", "/v1/chats", body: #"{"session": "not a session"}"#)
        let headAfter = try await sync(c).head
        #expect(garbled.status == 400 && headAfter == 1014)
    }

    // MARK: The side views

    @Test func theSideFixturesAreServedAsTheyStandAndThePaneIsCapturedNow() async throws {
        let (_, c, clock) = setup()
        let pane = try await c.call(.pane(sessionId: "c3d4e5f6-1794010000"))
        #expect(pane == PaneResponse(sessionId: "c3d4e5f6-1794010000", text: "$ make test\nok  42 tests",
                                     capturedAt: WireTime(date: clock.now), lines: 2))
        clock.advance(2)
        #expect(try await c.call(.pane(sessionId: "c3d4e5f6-1794010000")).capturedAt == WireTime(date: clock.now))
        // A capture follows the last by a second at least, though the clock stands still, as fixture mode's frozen one does.
        #expect(try await c.call(.pane(sessionId: "c3d4e5f6-1794010000")).capturedAt == WireTime(date: clock.now + 1))
        let fleet = try await c.call(.fleet())
        #expect(fleet.fleetRev == 1 && fleet.at == WireTime(string: "2026-11-07T22:20:00.000Z"))
        #expect(fleet.conductors == [
            Conductor(name: "director", role: "director", sessionId: "0d1e2c3f-1793990000", title: "director", host: "hera", topic: nil,
                      textVersion: nil, answersEnabled: false, running: true, chatId: "chat:0d1e2c3f-1793990000"),
            Conductor(name: "nix-steward", role: "steward", sessionId: "5e6f7a8b-1794003600", title: "nix-steward", host: "hera",
                      topic: "nix-config", textVersion: nil, answersEnabled: false, running: true,
                      chatId: "chat:5e6f7a8b-1794003600"),
        ])
        // M25: hera gives `chat:<session>` for a conductor with a session, and `text_ok` beside `text_version`.
        let fleetFile = try JSONSerialization.jsonObject(with: Fixtures.data("fleet-slice1")) as? [String: Any]
        let listed = fleetFile?["conductors"] as? [[String: Any]] ?? []
        #expect(listed.count == 2 && listed.allSatisfy { $0.keys.contains("text_ok") })
        let router = try await c.call(.router())
        #expect(router.commits.map(\.subject) == ["fix(discord): route contextual prose questions into source discussions"])
        // The two optional copy files, each with `null` for the side that lacks it, and git's diff of a file added or
        // deleted (C3.2).
        #expect(router.files.map(\.path) == ["director/command_judge.py", "director/turn_reader.py"])
        let sha256 = { (hash: String?) in hash?.count == 64 && hash?.allSatisfy { $0.isHexDigit && !$0.isUppercase } == true }
        #expect(router.files[0].approvedSha256 == nil && sha256(router.files[0].headSha256) &&
                router.files[0].diff.contains("\nnew file mode 100644\n") && router.files[0].diff.contains("\n--- /dev/null\n"))
        #expect(router.files[1].headSha256 == nil && sha256(router.files[1].approvedSha256) &&
                router.files[1].diff.contains("\ndeleted file mode 100644\n") && router.files[1].diff.contains("\n+++ /dev/null\n"))
        #expect(router.commits.allSatisfy { Ids.isCommit($0.commit) } &&
                router.commits[0].at == WireTime(string: "2026-11-07T21:00:00.000Z"))
        let builds = try await c.call(.builds())
        #expect(builds.commits.count == 1 && Ids.isCommit(builds.commits[0].commit) && builds.diff?.hasPrefix("diff --git ") == true &&
                !builds.diffTruncated)
        let file = try JSONSerialization.jsonObject(with: Fixtures.data("router")) as? [String: Any]
        #expect(Set(file?.keys.map { $0 } ?? []) == ["approved", "head", "commits", "files", "drift"])
    }
    func refusalCode(_ call: () async throws -> some Sendable) async -> (Int, String)? {
        do {
            _ = try await call()
            return nil
        } catch let GatewayError.refused(status, body) {
            return (status, body.error.code)
        } catch {
            return (0, "\(error)")
        }
    }

    /// The fake judges a review's approval as hera judges the phone's (C3.5; F22 point 1): only the head, which the router's
    /// fixture lists no commit for; 409 `review_stale` for a commit it lists that is not the head, 422 `unknown_commit` for
    /// one it does not list, 400 `malformed` for no commit's form, 422 `review_altered` for the builds' head, whose diff is
    /// altered, and 409 `already_approved` for the head once approved.
    @Test func anApprovalIsJudgedAsHeraJudgesThePhones() async throws {
        let (_, c, _) = setup()
        let review = try await c.call(.router())
        let head = try #require(review.head), listed = try #require(review.commits.first?.commit)
        #expect(head != listed && !review.commits.contains { $0.commit == head })
        var code = await refusalCode { try await c.call(.approveRouter(commit: listed)) }
        #expect(code?.0 == 409 && code?.1 == "review_stale")
        code = await refusalCode { try await c.call(.approveRouter(commit: String(repeating: "0", count: 40))) }
        #expect(code?.0 == 422 && code?.1 == "unknown_commit")
        code = await refusalCode { try await c.call(.approveRouter(commit: "2f9b1d6")) }
        #expect(code?.0 == 400 && code?.1 == "malformed")
        let builds = try await c.call(.builds())
        #expect(builds.diffAltered)
        code = await refusalCode { try await c.call(.approveBuild(commit: try #require(builds.head))) }
        #expect(code?.0 == 422 && code?.1 == "review_altered")
        code = await refusalCode { try await c.call(.approveBuild(commit: String(repeating: "1", count: 40))) }
        #expect(code?.0 == 422 && code?.1 == "unknown_commit")
        #expect(try await c.call(.approveRouter(commit: head)).auditSeq == 1)
        code = await refusalCode { try await c.call(.approveRouter(commit: head)) }
        #expect(code?.0 == 409 && code?.1 == "already_approved")
    }

    /// An approval changes what the review lists, as hera's does (M45): the head is now the approved commit, by this device,
    /// and no commit or change is left, the files HEAD holds listed with nothing changed.
    @Test func anApprovalLeavesNothingToReview() async throws {
        let (_, c, _) = setup()
        let head = try #require(try await c.call(.router()).head)
        _ = try await c.call(.approveRouter(commit: head))
        let after = try await c.call(.router())
        #expect(after.approved?.commit == head && after.head == head && after.commits.isEmpty)
        // Each file HEAD holds is the copy's now, with no change left; the one HEAD lacks is no file of either (C3.2).
        #expect(after.files.map(\.path) == ["director/command_judge.py"] &&
                after.files.allSatisfy { $0.diff.isEmpty && $0.approvedSha256 == $0.headSha256 && $0.headSha256 != nil })
        let builds = try await c.call(.builds())
        #expect(builds.approved?.commit != builds.head && !builds.commits.isEmpty)
    }

    @Test func approvalsAndTheRosterCallsAnswer200() async throws {
        let (_, c, clock) = setup()
        // The router's head is taken; the builds' review is altered, which only the terminal approves (F22 point 1).
        let head = try await c.call(.router()).head ?? ""
        let router = try await c.call(.approveRouter(commit: head))
        #expect(router.commit == head && router.approvedAt == WireTime(date: clock.now) && router.auditSeq == 1)
        let approved = try await c.call(.approveDevice(id: "111111111111")).device
        #expect(approved.deviceId == "111111111111" && approved.state == .active && approved.awaiting.isEmpty &&
                approved.approvedBy == "device:7c1e2b9a40d3")
        #expect(approved.sigKeySha256.count == 64 && approved.rosterKeySha256.count == 64 &&
                approved.sigKeySha256 != approved.rosterKeySha256)
        let revoked = try await c.call(.revokeDevice(id: "111111111111")).device
        #expect(revoked.state == .revoked && revoked.revokedAt == WireTime(date: clock.now))
        #expect(try await c.call(.resetBreaker()).breaker == Breaker(tripped: false, since: nil, cause: nil))
        #expect(try await sync(c).roster.isEmpty)
    }
    @Test func presenceAnswers204AndRefreshAnswers202() async throws {
        let (fake, c, clock) = setup()
        _ = try await c.call(.presence(PresenceBody(foreground: true, touchedAt: WireTime(date: clock.now))))
        let presence = try await raw(fake, "POST", "/v1/presence", body: #"{"foreground":false,"touched_at":null}"#)
        #expect(presence.status == 204 && presence.body.isEmpty)
        let refresh = try await c.call(.refresh(RefreshBody(profileExpiresAt: WireTime(date: clock.now))))
        #expect(Ids.isUUID(refresh.requestId) && refresh.requestedAt == WireTime(date: clock.now))
        #expect(fake.requests.map(\.path) == ["/v1/presence", "/v1/presence", "/v1/refresh"])
    }

    // MARK: Pairing

    @Test func syncIsRefusedBetweenAPairingAndItsConfirmation() async throws {
        let (fake, c, _) = setup()
        _ = try await sync(c)
        let body = PairBody(code: "day6-mTEWr8OgGabwfPAjg", name: "iPhone", platform: "ios", model: "iPhone17,1", os: "26.2",
                            keyStorage: "secure-enclave",
                            sigKey: "BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU",
                            rosterKey: "BHzyexiNA09-ilI4AwS1GsPAiWnid_IbNaYLSPxHZpl4B3dVENuO0EApPZrGn3Qw27p9reY86YIpngS3nSJ4c9E",
                            build: BuildReport(commit: "dev", profileExpiresAt: nil), rekey: nil)
        let accepted = try await c.call(.pair(body))
        #expect(accepted == PairAccepted(deviceId: "7c1e2b9a40d3", state: .pending, awaiting: ["terminal"], comparisonCode: "239620",
                                         gateway: "hera", env: "dev"))
        for _ in 0..<2 {
            let pending = await refused { try await sync(c) }
            #expect(pending?.status == 403 && pending?.body.error.code == "device_pending" &&
                    pending?.body.error.reason == "Confirm the code on hera.")
            #expect(pending?.body.error.args == .object(["awaiting": .array([.string("terminal")])]))
        }
        fake.confirmPairing()
        #expect(try await sync(c).head == 1012)
    }
    @Test func theComparisonCodeCoversWhatTheBodySent() async throws {
        let (_, c, _) = setup()
        func pair(code: String) async throws -> String {
            let body = PairBody(code: code, name: "iPhone", platform: "simulator", model: "iPhone17,1", os: "26.4", keyStorage: "software",
                                sigKey: "a", rosterKey: "b", build: BuildReport(commit: "dev", profileExpiresAt: nil), rekey: nil)
            return try await c.call(.pair(body)).comparisonCode
        }
        let pin = "2b985badf1bac8293f6b92e8c0acc1139bc5a5ecbbf97a6271dcf0d4f6c68af6"
        let one = try await pair(code: "one"), two = try await pair(code: "two")
        #expect(one == ComparisonCode.compute(code: "one", sigKey: "a", rosterKey: "b", pin: pin))
        #expect(two == ComparisonCode.compute(code: "two", sigKey: "a", rosterKey: "b", pin: pin) && one != two)
    }

    // MARK: The stream

    @Test(.timeLimit(.minutes(1))) func theStreamReplaysThenPushesEveryEventAndAKeepalive() async throws {
        let (fake, c, clock) = setup()
        let stream = try await c.lines(.stream(after: 1010))
        var lines = stream.makeAsyncIterator()
        func take(_ n: Int) async throws -> [String] {
            var taken: [String] = []
            while taken.count < n, let line = try await lines.next() { taken.append(line) }
            return taken
        }
        // M23: after the replay, a `counts` frame and a `health` frame, with no `id:`, as hera's stream sends them.
        let replay = try await take(14)
        try #require(replay.count == 14)
        #expect(replay.filter { $0.hasPrefix("id: ") } == ["id: 1011", "id: 1012"] &&
                replay.filter { $0.hasPrefix("event: ") } == ["event: item", "event: item", "event: counts", "event: health"])
        #expect(replay[3] == "" && replay[7] == "" && replay[10] == "" && replay[13] == "")
        let counts = try WireCoding.decoder.decode(Counts.self, from: Data(replay[9].dropFirst("data: ".count).utf8))
        #expect(counts == Fixtures.streamBasicCounts)
        let event = try WireCoding.decoder.decode(Event.self, from: Data(replay[2].dropFirst("data: ".count).utf8))
        #expect(event.seq == 1011 && event.item?.id == clioNotice)

        _ = try await c.call(.answer(itemId: poll, body: answer(clock)))
        let held = try await take(8)
        try #require(held.count == 8)
        #expect(held.filter { $0.hasPrefix("id: ") } == ["id: 1013", "id: 1014"] &&
                held.filter { $0.hasPrefix("event: ") } == ["event: hold", "event: item"])
        advance(fake, clock, 3.1)
        let applied = try await take(14)
        try #require(applied.count == 14)
        #expect(applied.filter { $0.hasPrefix("id: ") } == ["id: 1015", "id: 1016", "id: 1017"] &&
                applied.filter { $0.hasPrefix("event: ") } == ["event: hold", "event: item", "event: item"])
        #expect(applied[12] == ": keepalive \(WireTime(date: clock.now).string)" && applied[13] == "")

        fake.emit(#"{"seq": 1018, "at": "2026-11-07T22:21:00.000Z", "type": "fleet2", "data": {"x": 1}}"#)
        let unknown = try await take(4)
        #expect(unknown == ["id: 1018", "event: fleet2", #"data: {"at":"2026-11-07T22:21:00.000Z","data":{"x":1},"seq":1018,"type":"fleet2"}"#, ""])
    }
    @Test(.timeLimit(.minutes(1))) func emittedEventsJoinTheLogAndTheItemsTheyCarry() async throws {
        let (fake, c, _) = setup()
        var copy = try await c.call(.item(id: notice)).item
        copy.id = "page:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"; copy.seq = 1013; copy.tag = "aaaaaaaaaaaaaaaa"
        let item = String(decoding: try WireCoding.encoder.encode(copy), as: UTF8.self)
        fake.emit(#"{"seq": 1013, "at": "2026-11-07T22:21:00.000Z", "type": "item", "data": "# + item + "}")
        let page = try await sync(c, after: 1012)
        #expect(page.head == 1013 && page.next == 1013 && page.events.compactMap(\.value).first?.item?.id == copy.id)
        #expect(try await c.call(.item(id: copy.id)).item.id == copy.id)
        #expect(try await c.call(.openItems()).items.compactMap(\.value).count == 12)
        let stream = try await c.lines(.stream(after: 1012))
        var lines = stream.makeAsyncIterator()
        let first = try await lines.next()
        #expect(first == "id: 1013")
    }
    @Test(.timeLimit(.minutes(1))) func aScriptedRefusalOfTheStreamEndsItBeforeItStarts() async throws {
        let (fake, c, _) = setup()
        fake.script("GET", "/v1/stream", status: 410, json: #"{"error": {"code": "resync", "reason": "Too far behind: reloading.", "args": {"oldest": 900, "head": 2000}, "retry_after_s": null}}"#)
        let gone = await refused { try await c.lines(.stream(after: 1)) }
        #expect(gone?.status == 410 && gone?.body.error.code == "resync")
        let stream = try await c.lines(.stream(after: 1012))
        var lines = stream.makeAsyncIterator()
        fake.advance(to: Date(timeIntervalSince1970: 1_794_090_100))
        var framed: [String] = []
        for _ in 0..<6 { if let line = try await lines.next() { framed.append(line) } }
        #expect(framed.filter { $0.hasPrefix("event: ") } == ["event: counts", "event: health"], "the counts and health first (M23)")
        let keepalive = try await lines.next()
        #expect(keepalive == ": keepalive 2026-11-07T22:21:40.000Z")
    }

    // MARK: Scripts, failures and what the gateway does not know

    @Test func aScriptedResponseWinsOnceInOrderForItsMethodAndPath() async throws {
        let (fake, c, clock) = setup()
        fake.script("GET", "/v1/sync", status: 503, json: #"{"error": {"code": "writes_disabled", "reason": "Answers paused on hera.", "args": {}, "retry_after_s": null}}"#)
        fake.script("GET", "/v1/sync", status: 429, json: #"{"error": {"code": "rate_limited", "reason": "Too many requests: wait 5 s.", "args": {}, "retry_after_s": 5}}"#)
        fake.script("POST", "/v1/items/", status: 202, json: #"{"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "due_at": "2026-11-07T22:20:08.123Z", "op": "answer", "target": "x", "answer_id": null, "message_id": null, "replayed": true}"#)
        let first = await refused { try await sync(c) }, second = await refused { try await sync(c) }
        #expect(first?.status == 503 && second?.status == 429 && second?.body.error.retryAfterS == 5)
        let third = try await sync(c), item = try await c.call(.item(id: poll)).item
        #expect(third.head == 1012 && item.id == poll)
        let scripted = try await c.call(.answer(itemId: poll, body: answer(clock)))
        let after = try await latest(c, poll)
        #expect(scripted.replayed && scripted.target == "x" && after?.state == .open)
        #expect(fake.requests.count == 6)
    }
    @Test func aFailureHappensBeforeTheGatewaySeesTheRequest() async throws {
        let (fake, _, _) = setup()
        fake.fail(.lan, with: .notConnected, times: 2)
        fake.fail(.wg, with: .pinMismatch, times: 1)
        func send(_ listener: Listener) async throws -> Int {
            let request = HTTPRequest(method: "GET", path: "/v1/fleet", query: "", headers: [:], body: Data())
            return try await fake.send(request, via: listener, timeout: .seconds(1)).status
        }
        for _ in 0..<2 { await #expect(throws: TransportError.notConnected) { _ = try await send(.lan) } }
        await #expect(throws: TransportError.pinMismatch) { _ = try await send(.wg) }
        #expect(fake.requests.isEmpty)
        let lan = try await send(.lan), wg = try await send(.wg)
        #expect(lan == 200 && wg == 200 && fake.requests.count == 2)
    }
    /// M27: a request a gate holds stops waiting when its task is cancelled, and throws as a cancelled call does, so that a
    /// test that ends before it opens the gate leaves no task waiting for ever; one the gate let through is answered.
    @Test(.timeLimit(.minutes(1))) func aGatedRequestWhoseTaskIsCancelledStopsWaiting() async throws {
        let t = ScriptedTransport()
        t.on("GET", "/v1/fleet", status: 200, json: "{}")
        let request = HTTPRequest(method: "GET", path: "/v1/fleet", query: "", headers: [:], body: Data())
        let held = t.gate("GET", "/v1/fleet")
        let call = Task { try await t.send(request, via: .lan, timeout: .seconds(1)).status }
        try await held.arrived()
        call.cancel()
        await #expect(throws: CancellationError.self) { _ = try await call.value }
        held.open()
        let opened = t.gate("GET", "/v1/fleet")
        let through = Task { try await t.send(request, via: .lan, timeout: .seconds(1)).status }
        try await opened.arrived()
        opened.open()
        #expect(try await through.value == 200)
    }
    @Test func aStreamAttemptThatFailsOrIsScriptedIsAnswered() async throws {
        let (fake, _, _) = setup()
        fake.fail(.wg, with: .lost, times: 1)
        let request = HTTPRequest(method: "GET", path: "/v1/stream", query: "after=1012", headers: [:], body: Data())
        await #expect(throws: TransportError.lost) { _ = try await fake.lines(request, via: .wg) }
        fake.script("GET", "/v1/stream", status: 200, json: "id: 1\nevent: item\ndata: {}\n\n")
        let (status, body, lines) = try await fake.lines(request, via: .lan)
        var got: [String] = []
        for try await line in lines { got.append(line) }
        #expect(status == 200 && body == nil && got == ["id: 1", "event: item", "data: {}", ""])
        let other = HTTPRequest(method: "GET", path: "/v1/fleet", query: "", headers: [:], body: Data())
        let (otherStatus, otherBody, otherLines) = try await fake.lines(other, via: .lan)
        var none: [String] = []
        for try await line in otherLines { none.append(line) }
        #expect(otherStatus == 404 && otherBody != nil && none.isEmpty)
    }
    @Test func whatTheGatewayDoesNotKnowIsRefusedAndEveryRequestIsRecorded() async throws {
        let (fake, _, _) = setup()
        let unknown = try await raw(fake, "GET", "/v1/nowhere")
        let refusal = try WireCoding.decoder.decode(GatewayErrorBody.self, from: unknown.body)
        #expect(unknown.status == 404 && refusal.error.code == "not_found" && refusal.error.args == .object([:]) &&
                refusal.error.retryAfterS == nil)
        let garbage = try await raw(fake, "POST", "/v1/items/\(poll)/answer", body: "not json")
        let malformed = try WireCoding.decoder.decode(GatewayErrorBody.self, from: garbage.body)
        #expect(garbage.status == 400 && malformed.error.code == "malformed" && malformed.error.reason == "Malformed request.")
        let noQuery = try await raw(fake, "GET", "/v1/items"), halfPair = try await raw(fake, "POST", "/v1/pair", body: #"{"code": "x"}"#)
        let resend = try await raw(fake, "POST", "/v1/items/\(poll)/resend", body: "{}")
        #expect(noQuery.status == 400 && halfPair.status == 400 && resend.status == 404)
        #expect(fake.requests.map(\.method) == ["GET", "POST", "GET", "POST", "POST"])
        #expect(fake.requests.map(\.path)
                == ["/v1/nowhere", "/v1/items/\(poll)/answer", "/v1/items", "/v1/pair", "/v1/items/\(poll)/resend"])
        let sent = try await fake.send(fake.requests[0], via: .wg, timeout: .seconds(1))
        #expect(sent.listener == .wg)
    }
}

private extension Event {
    var item: Item? { if case .item(let item) = payload { item } else { nil } }
    var message: ChatMessage? { if case .message(let message) = payload { message } else { nil } }
    var hold: Hold? { if case .hold(let hold) = payload { hold } else { nil } }
}
