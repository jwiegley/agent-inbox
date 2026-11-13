import Foundation
import Testing
import AgentInboxCore

/// The app imports `AgentInboxCore` without `@testable` (PP-20), so whatever it builds or reads must be `public`. Every other
/// test file imports the package with `@testable` and cannot tell. This file does not, so it compiles only against the public
/// API: an internal initializer or property on a type below stops the test target from building.
@Suite struct WireModelsPublicAPITests {
    func again<T: Codable & Hashable>(_ value: T) throws -> Bool {
        try WireCoding.decoder.decode(T.self, from: WireCoding.encoder.encode(value)) == value
    }

    @Test func theCodableTypesAreBuiltFromEveryFieldAndReadBack() throws {
        let t = WireTime(millis: 1_794_090_005_311)
        let receipt = Receipt(state: .held, code: nil, text: "Held", at: t)
        let delivery = Delivery(state: .sent, wait: "w", line: "l", holdId: "h", dueAt: t, savedAt: t, sentAt: t, repliedAt: t, resend: true)
        let device = Device(
            deviceId: "7c1e2b9a40d3", name: "iPhone", platform: "ios", keyStorage: "secure-enclave", state: .active, awaiting: ["terminal"],
            pairedAt: t, revokedAt: nil, approvedBy: "terminal", sigKeySha256: "a", rosterKeySha256: "b",
            build: BuildReport(commit: "dev", profileExpiresAt: t))
        let breaker = Breaker(tripped: true, since: t, cause: "c")
        let commit = CommitInfo(commit: "c", subject: "s", at: t)
        let conductor = Conductor(
            name: "director", role: "director", sessionId: "s", title: "t", host: "hera", topic: nil, textVersion: 1, answersEnabled: true,
            running: true, chatId: nil)
        let health = Health(
            at: t, gateway: GatewayInfo(env: "prod", commit: "c", startedAt: t),
            scanner: ScannerInfo(lastPassAt: t, lastPassOk: true, silentS: 40, hostsOk: ["hera"], hostsFailed: []),
            hosts: [HostHealth(host: "clio", reachable: false, since: t, openItems: 2, blockingItems: 1)], sources: ["router_store": "ok"],
            writes: Writes(enabled: true, killSwitch: false, breaker: breaker, paused: [PausedPath(path: "router", cause: "c", since: t)]),
            routerCopy: RouterCopy(commit: "c", approvedAt: t, commitsSince: 3, filesChanged: 2, drift: false),
            notifier: NotifierInfo(state: "off", since: nil, sentToday: 0, limit: 500, mode: "normal"), executors: ["router": 0],
            builds: [BuildHealth(deviceId: "d", name: "n", commit: "c", profileExpiresAt: t, approved: true,
                                 lastRefresh: LastRefresh(at: t, status: "ok", cause: nil))],
            reconciliation: Reconciliation(date: "2026-11-07", discordPages: 1, appItems: 1, missing: 0, appOnly: 0, missedMenus: 0))
        let message = ChatMessage(
            chatId: "chat:1-1", messageId: "m", seq: 1, rev: 1, from: .agent, via: nil, deviceId: nil, at: t, text: "x", format: .markdown,
            ask: nil, binding: nil, divider: nil, afterOtherInput: false, delivery: delivery, withheld: false)
        #expect(try again(message))
        #expect(try again(MessagesPage(messages: [Lossy(value: message), Lossy(value: nil)], more: true)))
        #expect(try again(Hold(holdId: "h", deviceId: "d", op: .answer, target: "t", targets: ["t"], state: .held, dueAt: t, reason: nil)))
        #expect(try again(AuditPage(
            records: [AuditSummary(seq: 1, bodySha256: "b", hash: "h", op: "answer", deviceId: nil, answerId: nil, messageId: nil)],
            head: 1, more: false, base: AuditBase(seq: 0, hash: "0"))))
        #expect(try again(Counts(unread: 1, blocking: 1, rest: 0, badge: 1, check: 0, unreachable: ["clio": 1])))
        #expect(try again(health))
        #expect(try again(device))
        #expect(try again(BuildReport(commit: "dev", profileExpiresAt: nil)))
        #expect(try again(HoldAccepted(
            holdId: "h", dueAt: t, op: .answer, target: "t", answerId: nil, messageId: nil, replayed: false, receipt: receipt)))
        #expect(try again(HoldCancelled(holdId: "h", state: .cancelled, op: .answer, target: "t")))
        #expect(try again(ChatOpened(chatId: "chat:1-1", created: true)))
        #expect(try again(PaneResponse(sessionId: "s", text: "t", capturedAt: t, lines: 1)))
        #expect(try again(conductor))
        #expect(try again(OpenItemsResponse(items: [Lossy(value: nil)], head: 1)))
        #expect(try again(ItemsResponse(items: [])))
        #expect(try again(HistoryResponse(items: [], nextCursor: "c", head: 5)))
        #expect(try again(FleetResponse(fleetRev: nil, at: t, conductors: [conductor])))
        let file = FileDiff(path: "p", approvedSha256: "a", headSha256: "h", diff: "d", diffTruncated: true, diffAltered: true)
        let added = FileDiff(path: "q", approvedSha256: nil, headSha256: "h", diff: "d", diffTruncated: false)
        #expect(try again(RouterResponse(approved: ReviewApproval(commit: "a"), head: "h", commits: [commit], files: [file, added])))
        #expect(try again(BuildsResponse(approved: nil, head: nil, commits: [commit], diff: nil, diffTruncated: false, diffAltered: false)))
        #expect(try again(ApprovedResponse(commit: "c", approvedAt: t, auditSeq: 1)))
        #expect(try again(RefreshAccepted(requestId: "r", requestedAt: t)))
        #expect(try again(PairAccepted(
            deviceId: "d", state: .pending, awaiting: ["terminal"], comparisonCode: "239620", gateway: "hera", env: "dev")))
        #expect(try again(DeviceResponse(device: device)))
        #expect(try again(BreakerResponse(breaker: breaker)))
    }

    @Test func theDecodeOnlyTypesAreReadFromOutsideTheModule() throws {
        let refusal = try WireCoding.decoder.decode(GatewayErrorBody.self, from: Data(#"""
            {"error": {"code": "already_answered", "reason": "Already answered on Discord: 2.", "args": {"key": "2"}, "retry_after_s": 3},
             "winner": {"by": "discord", "device_id": null, "via": null, "choice": "2", "at": "2026-11-07T22:19:58.000Z"},
             "receipt": {"state": "held", "code": null, "text": null, "at": null}}
            """#.utf8))
        #expect(refusal.error.code == "already_answered" && refusal.error.reason.hasPrefix("Already") && refusal.error.retryAfterS == 3)
        #expect(refusal.error.args?["key"]?.stringValue == "2" && refusal.winner?.by == .discord && refusal.winner?.choice == "2")
        #expect(refusal.winner?.deviceId == nil && refusal.winner?.via == nil && refusal.receipt?.state == .held)
        #expect(refusal.winner?.at.millis == 1_794_089_998_000)

        let sync = try WireCoding.decoder.decode(SyncResponse.self, from: Data(#"""
            {"events": [{"seq": 7, "at": "2026-11-07T22:19:58.000Z", "type": "fleet2", "data": {}}], "next": 7, "head": 9, "more": true,
             "audit": {"records": [], "head": 0, "more": false, "base": {"seq": 0, "hash": "0"}}, "roster": [],
             "counts": {"unread": 0, "blocking": 0, "rest": 0, "badge": 0, "check": 0, "unreachable": {}}, "health": {},
             "server_time": "2026-11-07T22:20:05.311Z"}
            """#.utf8))
        #expect(sync.next == 7 && sync.head == 9 && sync.more && sync.roster.isEmpty && sync.health?.at == nil && sync.counts.unread == 0)
        #expect(sync.audit.base.seq == 0 && sync.serverTime.millis == 1_794_090_005_311)
        let event = try #require(sync.events.first?.value)
        #expect(event.seq == 7 && event.type == .init(rawValue: "fleet2") && event.at.millis == 1_794_089_998_000)
        guard case .unknown("fleet2") = event.payload else { Issue.record("not unknown"); return }

        let open = try WireCoding.decoder.decode(OpenItemsResponse.self, from: Data(#"{"items": [{"id": 7}], "head": 4}"#.utf8))
        let history = try WireCoding.decoder.decode(HistoryResponse.self, from: Data(#"{"items": [], "next_cursor": "c", "head": 5}"#.utf8))
        let plain = try WireCoding.decoder.decode(ItemsResponse.self, from: Data(#"{"items": []}"#.utf8))
        let page = try WireCoding.decoder.decode(MessagesPage.self, from: Data(#"{"messages": [], "more": true}"#.utf8))
        #expect(open.items.count == 1 && open.items[0].value == nil && open.head == 4 && plain.items.isEmpty)
        #expect(history.nextCursor == "c" && history.head == 5 && page.messages.isEmpty && page.more)
        _ = try WireCoding.decoder.decode(NoContent.self, from: Data("{}".utf8))
    }

    @Test func everyBodyIsBuiltFromOutsideTheModule() {
        let t = WireTime(millis: 0)
        let bodies: [any JSONBody] = [
            AnswerBody(answerId: "a", choice: "1", condition: nil, displayDigest: "d", givenAt: t, holdMs: 0, outbox: false, path: .screen),
            HoldBody(holdMs: 0), DropBody(displayDigest: "d", holdMs: 0), ReadBody(read: true, reason: "read", holdMs: 0),
            ReadBatchBody(ids: ["i"], holdMs: 0), MessageBody(messageId: "m", text: "t", asCommand: false, confirm: nil, holdMs: 0),
            ResendBody(resendId: "r", holdMs: 0), UndoDecisionBody(holdMs: 0), OpenChatBody(session: "s"), EmptyBody(),
            CommitBody(commit: "c"), RefreshBody(profileExpiresAt: t), PresenceBody(foreground: true, touchedAt: nil), RevokeBody(),
        ]
        #expect(bodies.count == 14 && bodies.allSatisfy { if case .object = $0.json { true } else { false } })
        #expect(PresenceBody(foreground: true, touchedAt: nil) == PresenceBody(foreground: true, touchedAt: nil))
    }
}
