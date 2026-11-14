import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// A declared poll, `ask:<uuid>` (C8.12, C3.3, C5.1, §6.2, §7.1), on the manifest `declared-basic`: its header's status
/// line, a prose card's; the screen, the row and the keys of any poll with letters; a protected one answered only on its
/// screen; where it is pinned; what a message of John's leaves of it there; a deadline that passes; each outcome of the
/// label's send; and its queued answer, which waits with the conductor path.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@MainActor @Suite struct DeclaredPollContractTests {
    let clock = TestClock()
    let zone = losAngeles

    // MARK: Helpers

    /// `item`'s screen as John sees it at `now` while it shows `version`.
    func screen(_ item: Item, at now: Date = fleetT0, version: Item? = nil) -> ShownScreen {
        ShownScreen.make(item: item, version: version, now: now, timeZone: losAngeles, size: .standard)
    }

    /// `AnswerFlowContractTests.make`, copied.
    func make(
        _ t: any HTTPTransport, store: InboxStore? = nil, knobs: AnswerFlowContractTests.Knobs? = nil
    ) throws -> (AnswerFlow, Outbox, AnswerFlowContractTests.Knobs) {
        let clock = self.clock, knobs = knobs ?? AnswerFlowContractTests.Knobs(.live(lastHeard: clock.now))
        let store = try store ?? InboxStore.inMemory(), outbox = Outbox(store: store)
        let client = GatewayClient(transport: t, identity: TestIdentity(), journal: store, now: { clock.now })
        let flow = AnswerFlow(
            client: client, outbox: outbox, holdMs: { HoldPolicy.holdMs(seconds: knobs.seconds, voiceOver: knobs.voiceOver) },
            connection: { knobs.connection }, now: { clock.now }, timeZone: zone, deviceId: "7c1e2b9a40d3")
        return (flow, outbox, knobs)
    }

    func body(_ r: HTTPRequest) -> [String: Any] { (try? JSONSerialization.jsonObject(with: r.body) as? [String: Any]) ?? [:] }

    func posts(_ t: ScriptedTransport) -> [HTTPRequest] { t.sent.map(\.request).filter { $0.method == "POST" } }

    /// The answers the fake was sent for the item `id`, oldest first.
    func answers(_ fake: FakeGateway, to id: String) -> [HTTPRequest] {
        fake.requests.filter { $0.method == "POST" && $0.path == "/v1/items/\(id)/answer" }
    }

    /// A 202 for `op` on `target`, due at `due`, with `receipt` as the JSON of its receipt.
    func accepted(_ hold: String, op: String = "answer", target: String = "qna:2b3b5c56de32",
                  due: String = "2026-11-07T22:20:08.000Z", receipt: String = "null") -> String {
        #"{"hold_id": "\#(hold)", "due_at": "\#(due)", "op": "\#(op)", "target": "\#(target)", "answer_id": null, "message_id": null, "replayed": false, "receipt": \#(receipt)}"#
    }

    func paused(_ code: String, _ reason: String, args: String) -> String {
        #"{"error": {"code": "\#(code)", "reason": "\#(reason)", "args": \#(args), "retry_after_s": null}}"#
    }

    /// A health that reports `down` unreachable and `paused` paused, every other host reachable.
    func health(down: [String] = [], up: [String] = [], paused: [String] = []) -> Health {
        let hosts = down.map { HostHealth(host: $0, reachable: false, since: nil, openItems: 0, blockingItems: 0) }
            + up.map { HostHealth(host: $0, reachable: true, since: nil, openItems: 0, blockingItems: 0) }
        let writes = Writes(
            enabled: true, killSwitch: false, breaker: Breaker(tripped: false, since: nil, cause: nil),
            paused: paused.map { PausedPath(path: $0, cause: "router_drift", since: nil) })
        return Health(at: nil, gateway: nil, scanner: nil, hosts: hosts, sources: nil, writes: writes, routerCopy: nil,
                      notifier: nil, executors: nil, builds: nil, reconciliation: nil)
    }

    func isHeld(_ result: FlowResult) -> Bool {
        if case .held = result { true } else { false }
    }

    /// A fake over `declared-basic`, an app over it, synced, with its flow, and the clock they share.
    struct World {
        let fake: FakeGateway
        let clock: TestClock
        let app: InboxApp
        let flow: AnswerFlow
    }

    /// A world of its own, whose clock starts at `start`.
    func world(at start: Date = fleetT0) async throws -> World {
        let clock = TestClock()
        clock.now = start
        let fake = FakeGateway(fixture: "declared-basic", now: { clock.now })
        let app = try await declaredApp(fake, clock)
        await app.networkChanged()
        return World(fake: fake, clock: clock, app: app, flow: try #require(app.flow))
    }

    func advance(_ w: World, _ seconds: TimeInterval) {
        w.clock.advance(seconds); w.fake.advance(to: w.clock.now)
    }

    /// The item `id` as `w`'s store holds it.
    func stored(_ w: World, _ id: String) throws -> Item {
        try #require(try w.app.store.item(id: id))
    }

    /// The bar of two options that the declared poll's screen shows while it is open.
    let pollsBar = AnswerBar.options(
        buttons: [OptionButton(key: "A", label: "Push now", detail: "CI starts", recommended: true, enabled: true, disabledReason: nil),
                  OptionButton(key: "B", label: "Hold", detail: "nothing changes", recommended: false, enabled: true, disabledReason: nil)],
        moreSheet: nil, reply: nil, chat: EscapeButton(title: "Chat", enabled: true, reason: nil), more: nil,
        style: .sideBySide, armed: true)

    // MARK: Tests

    @Test func theHeaderOfADeclaredPollIsAProseCards() {
        let h = HeaderLines.make(item: declaredItem(DeclaredIDs.poll), now: fleetT0, timeZone: losAngeles)
        #expect(h.first == "POLL ! · ares-pipeline · hera · 11m · a-3f2b8c")
        #expect(h.status == "Waiting at a prompt for 11 min · Claude · my-sessions")
        let r = HeaderLines.make(item: declaredItem(DeclaredIDs.routine), now: fleetT0, timeZone: losAngeles)
        #expect(r.first == "POLL · ledger-export · hera · 5m · a-7a1c5e" && r.status == "Waiting at a prompt for 5 min · Codex · my-sessions")
        let bare = declaredItem(DeclaredIDs.poll) { $0.asker.tool = nil; $0.asker.group = nil }
        #expect(HeaderLines.make(item: bare, now: fleetT0, timeZone: losAngeles).status == "Waiting at a prompt for 11 min")
        // C1.6: the withheld form of the poll made Positron's.
        let withheld = declaredItem(DeclaredIDs.poll) { $0.positron = true; $0.asker.group = "Positron" }.withheldForm()
        let w = HeaderLines.make(item: withheld, now: fleetT0, timeZone: losAngeles)
        #expect(w.first == "POLL ! · Positron item · hera · 11m · a-3f2b8c")
        #expect(w.status == "Waiting at a prompt for 11 min · Claude · Positron")
        // The default is withheld.
        #expect(screen(withheld).content.defaultLine == "Deadline 16:08 · in 1 h 48 min")
        #expect(screen(withheld).bar == .loading)
    }

    @Test func itIsDrawnAsAnyPollWithLetters() {
        let poll = declaredItem(DeclaredIDs.poll), s = screen(poll)
        #expect(s.content.question == "Push the ingest fix to origin/main now?")
        #expect(s.content.defaultLine == "Default by 16:08: Hold · in 1 h 48 min")
        #expect(s.bar == .options(
            buttons: [OptionButton(key: "A", label: "Push now", detail: "CI starts", recommended: true, enabled: true, disabledReason: nil),
                      OptionButton(key: "B", label: "Hold", detail: "nothing changes", recommended: false, enabled: true, disabledReason: nil)],
            moreSheet: nil, reply: nil, chat: EscapeButton(title: "Chat", enabled: true, reason: nil), more: nil,
            style: .sideBySide, armed: true))
        #expect(EscapeAction.chat(for: poll) == .openChat && EscapeAction.reply(for: poll) == .none)
        #expect(KeyMap.option(for: .choose(index: 0), on: s)?.key == "A" && KeyMap.option(for: .choose(index: 1), on: s)?.key == "B")
        #expect(KeyMap.option(for: .choose(index: 2), on: s) == nil && KeyMap.option(for: .yes, on: s) == nil)
        let row = RowPresentation.make(item: poll, local: LocalState(), now: fleetT0, timeZone: losAngeles)
        #expect(row.kindLabel == "POLL" && row.bang && row.marks == [.deadline("16:08")])
        #expect(row.accessibilityLabel == "Poll, blocking, protected, ares-pipeline, on hera, 11 minutes ago. Push the ingest fix to origin/main now?. ⏲ 16:08")
        let routine = declaredItem(DeclaredIDs.routine)
        #expect(screen(routine).content.defaultLine == "No deadline. The session waits.")
        let alone = declaredItem(DeclaredIDs.routine) { $0.deadline = WireTime(string: "2026-11-07T23:00:00.000Z") }
        #expect(screen(alone).content.defaultLine == "Deadline 15:00 · in 39 min")
        // C5.1: the digest moves with a label, and with nothing else a declaration states.
        let relabelled = declaredItem(DeclaredIDs.poll) { $0.options?[0].label = "Push" }
        #expect(DisplayDigest.compute(for: relabelled) != poll.displayDigest)
        let restated = declaredItem(DeclaredIDs.poll) {
            $0.options?[0].description = "x"
            $0.options?[0].recommended = false
            $0.deadline = nil
            $0.defaultAction = nil
        }
        #expect(DisplayDigest.compute(for: restated) == poll.displayDigest)
    }

    /// Review Focus 2.
    @Test func aProtectedDeclaredPollIsAnsweredOnlyOnItsScreen() async throws {
        let actions = RowActions.make(item: declaredItem(DeclaredIDs.poll), local: LocalState(), fullSwipeEnabled: true)
        #expect(actions.leading == [.open] && !actions.leadingFullSwipe && actions.trailing == [.read, .chat])
        let routine = RowActions.make(item: declaredItem(DeclaredIDs.routine), local: LocalState(), fullSwipeEnabled: true)
        #expect(routine.leading.first == .answer(key: "B", title: "B · Parquet ★", label: "Parquet", recommended: true) && routine.leadingFullSwipe)

        let poll = declaredItem(DeclaredIDs.poll)
        // A swipe's answer is refused on the device, before anything is sent.
        let swiped = FakeGateway(fixture: "declared-basic", now: { [clock] in clock.now })
        let (bySwipe, _, _) = try make(swiped)
        #expect(await bySwipe.answer(poll, key: "A", condition: nil, path: .swipe) == .refused(line: "Risky: answer it on the item screen."))
        #expect(swiped.requests.isEmpty)
        // Offline it is refused, and never queued.
        let unreached = FakeGateway(fixture: "declared-basic", now: { [clock] in clock.now })
        let (offline, kept, _) = try make(unreached, knobs: AnswerFlowContractTests.Knobs(.offline(lastSynced: clock.now)))
        #expect(await offline.answer(poll, key: "A", condition: nil, path: .screen) == .refused(line: "Offline: answer it when hera is reachable."))
        #expect(try kept.all().isEmpty && unreached.requests.isEmpty)
        // On its screen the tap goes under its hold, with Undo.
        let fake = FakeGateway(fixture: "declared-basic", now: { [clock] in clock.now })
        let (flow, _, _) = try make(fake)
        #expect(isHeld(await flow.answer(poll, key: "A", condition: nil, path: .screen)))
        let sent = fake.requests.filter { $0.method == "POST" }
        #expect(sent.map(\.path) == ["/v1/items/ask:3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a14/answer"])
        let answer = try #require(sent.first.map(body))
        #expect(answer["choice"] as? String == "A" && answer["condition"] is NSNull && answer["path"] as? String == "screen")
        #expect(answer["outbox"] as? Bool == false)
        #expect(answer["display_digest"] as? String == "f78048fae7442542339c3bcb8dc2509d1183336c165bce741dbea0aa0f380ff8")
        #expect(flow.strip?.text == "Answered A · ares-pipeline · Undo")
    }

    @Test func itIsPinnedInItsSessionsChatAsAMenuIs() {
        let items = Fixtures.manifestItems("declared-basic")
        let ares = declaredItem(DeclaredIDs.chat) { $0.asker.sessionId = DeclaredIDs.aresSession }
        #expect(ChatModel.pinnedItems(for: ares, in: items).map(\.id) == [DeclaredIDs.poll])   // not the withdrawn card of that session
        let ledger = declaredItem(DeclaredIDs.chat) { $0.asker.sessionId = "b2c3d4e5-1794030000" }
        #expect(ChatModel.pinnedItems(for: ledger, in: items).map(\.id) == [DeclaredIDs.routine])
        #expect(ChatModel.pinnedItems(for: declaredItem(DeclaredIDs.chat), in: items).isEmpty)
    }

    /// Review Focus 1.
    @Test func aPollAnsweredInJohnsOwnWordsResolvesWhereItIsPinned() async throws {
        let poll = DeclaredIDs.poll
        func says(_ w: World) async throws {
            let c = declaredClient(w.fake, w.clock)
            let opened = try await c.call(.chatFromItem(itemId: poll))
            _ = try await c.call(.postMessage(chatId: opened.chatId, body: MessageBody(
                messageId: Ids.newUUID(), text: "Hold it until the release is tagged.", asCommand: false, confirm: nil, holdMs: 3000)))
        }
        do {
            let w = try await world()
            let read = try stored(w, poll)   // the version the chat's bar shows
            try await says(w)
            advance(w, 3)
            await w.app.networkChanged()
            let closed = try stored(w, poll)
            #expect(closed.state == .answered && closed.stream == nil)
            #expect(screen(closed, version: read).bar == .resolved(line: "Answered (text)"))
            // Its place kept, with Next.
            #expect(ChatModel.pinned(open: [], drawn: [read], stored: [closed]).map(\.id) == [poll])
            #expect(await w.flow.answer(read, key: "A", condition: nil, path: .screen) == .refused(line: "Already answered on iPhone."))
            // No letter followed John's words.
            #expect(try stored(w, poll).answer == nil)
        }
        do {
            // A tap in its hold when the message is sent.
            let w = try await world()
            let read = try stored(w, poll)
            try await says(w)
            advance(w, 1)
            #expect(isHeld(await w.flow.answer(read, key: "A", condition: nil, path: .screen)))
            advance(w, 2)
            await w.app.networkChanged()
            try await declaredUntil { w.flow.sending.isEmpty }
            #expect(w.flow.strip?.text == "Not sent: already answered on iPhone" && w.flow.strip?.undoable == false)
            let closed = try stored(w, poll)
            #expect(closed.state == .answered && closed.stream == nil)
            #expect(closed.reason?.code == "answered_text" && closed.reason?.text == "Answered (text)")
            #expect(screen(closed, version: read).bar == .resolved(line: "Answered (text)"))
            // The hold's own time brings nothing more.
            advance(w, 3)
            await w.app.networkChanged()
            let later = try stored(w, poll)
            #expect(later == closed)
            #expect(later.answer?.receipt.state == .dropped && later.answer?.receipt.code == "resolved")
            #expect(later.answer?.receipt.text == "Not sent: already answered on iPhone")
        }
    }

    /// Review Focus 3.
    @Test func aDeadlinePassedLeavesTheAnswersUntilTheSessionActs() async throws {
        let poll = DeclaredIDs.poll, then = try #require(WireTime(string: "2026-11-08T00:08:05.412Z")).date
        // At the deadline itself.
        #expect(screen(declaredItem(poll), at: then).content.defaultLine == "Default by 16:08: Hold · due now")
        #expect(screen(declaredItem(poll), at: then).bar == pollsBar)
        do {
            // An app whose clock stands there: the app applies no default and refuses nothing.
            let w = try await world(at: then)
            #expect(isHeld(await w.flow.answer(try stored(w, poll), key: "B", condition: nil, path: .screen)))
        }
        do {
            // The session acted.
            let w = try await world(at: then)
            let read = try stored(w, poll)
            w.fake.withdraws(poll, .resolvedInSession)
            await w.app.networkChanged()
            #expect(screen(try stored(w, poll), at: then, version: read).bar == .resolved(line: "Resolved in the session"))
            #expect(await w.flow.answer(read, key: "B", condition: nil, path: .screen) == .refused(line: "Already answered in the pane."))
        }
    }

    /// Review Focus 4.
    @Test func aLabelNotSentComesBackOpenAndAnUncertainOneOffersNoAnswer() async throws {
        let routine = DeclaredIDs.routine
        /// An app whose answer `B` to the routine poll ended as `outcome`, after the sync that brings it, with the
        /// version the screen showed at the tap.
        func ended(_ outcome: DeclaredAnswerOutcome) async throws -> (World, read: Item) {
            let w = try await world()
            let read = try stored(w, routine)
            w.fake.nextDeclaredAnswerOutcome(outcome)
            #expect(isHeld(await w.flow.answer(read, key: "B", condition: nil, path: .screen)))
            advance(w, 3)
            await w.app.networkChanged()
            try await declaredUntil { w.flow.sending.isEmpty }
            return (w, read)
        }
        do {
            let (w, read) = try await ended(.notSent)
            #expect(w.flow.strip?.text == "Not sent" && w.flow.strip?.tone == .neutral && w.flow.strip?.undoable == false)
            let back = try stored(w, routine)
            #expect(back.state == .open && back.stream == .rest)
            if case .options(let buttons, _, _, _, _, _, _) = screen(back, version: read).bar {
                #expect(buttons.map(\.key) == ["A", "B", "C"] && buttons.allSatisfy(\.enabled))
            } else {
                Issue.record("the poll that came back offers no options: \(screen(back, version: read).bar)")
            }
            // The app sent nothing by itself.
            #expect(answers(w.fake, to: routine).count == 1)
            #expect(isHeld(await w.flow.answer(back, key: "B", condition: nil, path: .screen)))
            let ids = answers(w.fake, to: routine).map { body($0)["answer_id"] as? String }
            #expect(ids.count == 2 && ids[0] != nil && ids[1] != nil && ids[0] != ids[1])
        }
        do {
            let (w, read) = try await ended(.uncertain)
            #expect(w.flow.strip?.text == "Uncertain: check the session" && w.flow.strip?.tone == .warning)
            let unsure = try stored(w, routine)
            #expect(unsure.state == .uncertain && unsure.stream == .rest)
            #expect(screen(unsure, version: read).bar == .settled(line: "Uncertain: check the session"))
            let row = RowPresentation.make(item: unsure, local: LocalState(), now: w.clock.now, timeZone: losAngeles)
            #expect(row.marks.contains(.check))
            #expect(KeyMap.option(for: .choose(index: 0), on: screen(unsure, version: read)) == nil)
        }
        do {
            let (w, read) = try await ended(.changed)
            #expect(w.flow.strip?.text == "That question changed or was answered locally. No input sent.")
            #expect(screen(try stored(w, routine), version: read).bar == .resolved(line: "Changed or answered in the pane; nothing sent"))
        }
    }

    /// As `AnswerFlowContractTests.aRefusalForItsTargetPassesOverItsScopeAndTheFlushGoesOn`: a queued answer to a declared
    /// poll is in the scope of the conductor path's pause (C3.3, C10.1), named by the refusal or not.
    @Test func aQueuedDeclaredAnswerWaitsWithItsPath() async throws {
        let stq = "stq:ingest-steward:ingest-2", routine = DeclaredIDs.routine, hold = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"
        let stqPath = "/v1/items/\(stq)/answer", askPath = "/v1/items/\(routine)/answer"
        let steward = try #require(Fixtures.streamBasicItems().first { $0.id == stq })
        let pausedLine = "Answers paused on conductor until you approve the refresh."
        do {
            let store = try InboxStore.inMemory()
            try store.upsert(items: [steward, declaredItem(routine)])
            let t = ScriptedTransport(), knobs = AnswerFlowContractTests.Knobs(.offline(lastSynced: clock.now))
            let (f, outbox, _) = try make(t, store: store, knobs: knobs)
            // The outbox sends by `given_at` and breaks a tie by a random id, so the second is given a second later.
            #expect(await f.answer(steward, key: "A", condition: nil, path: .screen) == .queued)
            clock.advance(1)
            #expect(await f.answer(declaredItem(routine), key: "B", condition: nil, path: .screen) == .queued)
            clock.advance(1)
            knobs.connection = .live(lastHeard: clock.now)
            func posted(_ path: String) -> Int { posts(t).filter { $0.path == path }.count }

            // The steward's answer names the path paused: the poll's, on the same path, is not sent.
            t.on("POST", stqPath, status: 503, json: paused("router_drift", pausedLine, args: #"{"path": "conductor"}"#))
            await f.flush()
            #expect(posted(stqPath) == 1 && posted(askPath) == 0)
            f.healthChanged(health(paused: ["conductor"]))
            f.healthChanged(health())
            t.on("POST", stqPath, status: 202, json: accepted("4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", target: stq))
            t.on("POST", askPath, status: 202, json: accepted(hold, target: routine))
            await f.flush()
            #expect(posts(t).map(\.path) == [stqPath, stqPath, askPath])
            #expect(try outbox.all().isEmpty)
        }
        do {
            // A refusal of the poll's own answer that names no path: its scope was the path all the same.
            let store = try InboxStore.inMemory()
            try store.upsert(items: [declaredItem(routine)])
            let t = ScriptedTransport(), knobs = AnswerFlowContractTests.Knobs(.offline(lastSynced: clock.now))
            let (f, outbox, _) = try make(t, store: store, knobs: knobs)
            #expect(await f.answer(declaredItem(routine), key: "B", condition: nil, path: .screen) == .queued)
            clock.advance(1)
            knobs.connection = .live(lastHeard: clock.now)
            func posted(_ path: String) -> Int { posts(t).filter { $0.path == path }.count }

            t.on("POST", askPath, status: 503, json: paused("router_drift", pausedLine, args: "{}"))
            await f.flush()
            #expect(posted(askPath) == 1)
            #expect(try outbox.all().map(\.target) == [routine])
            f.healthChanged(health(paused: ["conductor"]))
            f.healthChanged(health())
            t.on("POST", askPath, status: 202, json: accepted(hold, target: routine))
            await f.flush()
            #expect(posted(askPath) == 2)
            #expect(try outbox.all().isEmpty)
        }
    }
}
