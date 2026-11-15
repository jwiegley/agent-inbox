import AgentInboxCore
import AgentInboxFixtures
import Foundation
import Synchronization
import Testing

/// What `GatewayClientTests` leaves open about the client: every call of C3.1 as the endpoints build it, vector S1 through
/// the client, the key that signs each kind of call, a device not yet paired, the journal before the first signature, the
/// timeouts, every failover rule and the failure reported when both listeners fail, what the policy learns, a write's wait
/// for the relearning reads, the pairing's end, refusals with and without C0.6's body, the answers it reads, the stream, the
/// scripted transport's rules, and C0.1's error mapping.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@Suite struct GatewayClientContractTests {
    static let sigKey = try! SoftwareSigningKey(rawScalar: Data(repeating: 0, count: 31) + Data([1]))
    static let rosterKey = try! SoftwareSigningKey(rawScalar: Data(repeating: 0, count: 31) + Data([2]))
    static let accepted = #"{"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "due_at": "2026-11-07T22:20:08.123Z", "op": "more", "target": "stq:ingest-steward:ingest-2", "answer_id": null, "message_id": null, "replayed": false}"#
    static let itemChanged = #"{"error": {"code": "item_changed", "reason": "Item changed: look again.", "args": {}, "retry_after_s": null}}"#
    static let resync = #"{"error": {"code": "resync", "reason": "Too far behind: reloading.", "args": {"oldest": 900, "head": 2000}, "retry_after_s": null}}"#
    static let commit = "4f1d2c3b4a5968778695a4b3c2d1e0f9a8b7c6d5"
    static let answerId = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
    static let messageId = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
    static let resendId = "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a"
    static let chat = "chat:48d63b54-1793914207"

    /// What happened, in order: each journal record and each signature.
    final class Log: Sendable {
        private let entries = Mutex<[String]>([])
        func append(_ entry: String) { entries.withLock { $0.append(entry) } }
        var all: [String] { entries.withLock { $0 } }
    }

    /// A key that logs each signature it makes.
    struct LoggedKey: SigningKey {
        let key: SoftwareSigningKey
        let name: String
        let log: Log
        var publicKeyX963: Data { key.publicKeyX963 }
        func signature(for message: Data) async throws -> Data {
            log.append("sign \(name)")
            return try await key.signature(for: message)
        }
    }

    struct Broken: Error, Equatable {}

    /// The device `7c1e2b9a40d3`, or a device not paired yet when `device` is `nil`, with the scalar-1 `sig` and scalar-2
    /// `roster` keys, which log each signature; each handing out of both keys (`keys`) or of `sig` alone (`sig key`) is
    /// logged too, and `broken` keys cannot be had.
    struct Identity: DeviceIdentity {
        var device: String? = "7c1e2b9a40d3"
        var log = Log()
        var broken = false
        func deviceId() async -> String? { device }
        func keys() async throws -> DeviceKeys {
            if broken { throw Broken() }
            log.append("keys")
            return DeviceKeys(sig: LoggedKey(key: GatewayClientContractTests.sigKey, name: "sig", log: log),
                              roster: LoggedKey(key: GatewayClientContractTests.rosterKey, name: "roster", log: log), storage: .software)
        }
        func signingKey() async throws -> any SigningKey {
            if broken { throw Broken() }
            log.append("sig key")
            return LoggedKey(key: GatewayClientContractTests.sigKey, name: "sig", log: log)
        }
    }

    /// A journal that logs each record, or throws when `broken`.
    final class Journal: AnswerJournal {
        let log: Log
        let broken: Bool
        init(_ log: Log, broken: Bool = false) {
            self.log = log
            self.broken = broken
        }
        func record(_ id: String, kind: JournalKind, at: WireTime) throws {
            if broken { throw Broken() }
            log.append("record \(kind.rawValue) \(id)")
        }
        func contains(_ id: String) throws -> Bool { false }
    }

    func client(_ t: any HTTPTransport, _ identity: Identity = Identity(), journal: (any AnswerJournal)? = nil) -> GatewayClient {
        GatewayClient(transport: t, identity: identity, journal: journal, now: { Date(timeIntervalSince1970: 1_794_090_005) })
    }

    /// Whether `request`'s signature verifies under `key` over C4.2's base, rebuilt from what was sent.
    func verifies(_ request: HTTPRequest, _ key: SoftwareSigningKey) -> Bool {
        guard let input = request.headers["Signature-Input"], input.hasPrefix("inbox="), let digest = request.headers["Content-Digest"],
              let signature = request.headers["Signature"], digest == RequestSigning.contentDigest(request.body)
        else { return false }
        let base = RequestSigning.signatureBase(method: request.method, path: request.path, query: request.query, contentDigest: digest,
                                                params: String(input.dropFirst("inbox=".count)))
        return RequestSigning.verify(base: base, signatureHeader: signature, publicKeyX963: key.publicKeyX963)
    }

    func keyId(_ request: HTTPRequest) -> String? {
        request.headers["Signature-Input"]?.firstMatch(of: /keyid="([^"]+)"/).map { String($0.1) }
    }

    /// Waits, 1 ms at a time and for at most 60 s, until `ready` holds, for a call on its way in a task of its own. The bound
    /// only ends a test that would hang (F27).
    func until(_ ready: () -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(60)
        while !ready() {
            try #require(ContinuousClock.now < deadline, "waited 60 s")
            try await Task.sleep(for: .milliseconds(1))
        }
    }

    /// Each attempt as `{method} {listener}`, in order.
    func attempts(_ t: ScriptedTransport) -> [String] {
        t.sent.map { "\($0.request.method) \($0.listener)" }
    }

    func answer(givenAt: WireTime = WireTime(millis: 0)) -> AnswerBody {
        AnswerBody(answerId: Self.answerId, choice: "1", condition: nil,
                   displayDigest: "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a", givenAt: givenAt, holdMs: 3000,
                   outbox: false, path: .screen)
    }

    func pairBody(rekey: String?) -> PairBody {
        PairBody(code: "day6-mTEWr8OgGabwfPAjg", name: "iPhone", platform: "simulator", model: "iPhone17,1", os: "26.4",
                 keyStorage: "software", sigKey: RequestSigning.base64url(Self.sigKey.publicKeyX963),
                 rosterKey: RequestSigning.base64url(Self.rosterKey.publicKeyX963),
                 build: BuildReport(commit: "dev", profileExpiresAt: nil), rekey: rekey)
    }

    // MARK: The calls

    /// An endpoint on one line: method, path and query as sent, the body's canonical JSON, the key, whether it may go again,
    /// and its journal entry.
    func shape<R>(_ e: Endpoint<R>) -> String {
        let query = QueryEncoding.encode(e.query)
        let body = e.body.map { " " + String(decoding: CanonicalJSON.encode($0), as: UTF8.self) } ?? ""
        let journal = e.journal.map { " journal \($0.kind.rawValue) \($0.id)" } ?? ""
        return "\(e.method) \(e.path)\(query.isEmpty ? "" : "?" + query)\(body) \(e.signWith) \(e.idempotent ? "again" : "once")\(journal)"
    }

    func json(_ body: some JSONBody) -> String {
        String(decoding: CanonicalJSON.encode(body.json), as: UTF8.self)
    }

    @Test func everyCallOfC31() throws {
        let t = try #require(WireTime(string: "2026-11-07T22:20:05.123Z"))
        let month = try #require(WireTime(string: "2026-10-08T22:20:05.123Z"))
        let expires = try #require(WireTime(string: "2026-12-01T00:00:00.000Z"))
        let stq = "stq:ingest-steward:ingest-2", chat = Self.chat, digest = String(repeating: "a", count: 64)
        let message = MessageBody(messageId: Self.messageId, text: "Append speed most, size least. Keep it greppable.", asCommand: false,
                                  confirm: nil, holdMs: 3000)
        let resend = ResendBody(resendId: Self.resendId, holdMs: 3000)
        let pairing = pairBody(rekey: nil), rekey = pairBody(rekey: "7c1e2b9a40d3")
        let calls: [(String, String)] = [
            (shape(.sync(after: 1012, limit: 500, auditAfter: 905, build: BuildReport(commit: Self.commit, profileExpiresAt: expires))),
             "GET /v1/sync?after=1012&limit=500&audit_after=905&build=\(Self.commit)&profile_expires=2026-12-01T00:00:00.000Z sig again"),
            (shape(.sync(after: 0, limit: 500, auditAfter: 0, build: BuildReport(commit: "dev", profileExpiresAt: nil))),
             "GET /v1/sync?after=0&limit=500&audit_after=0&build=dev sig again"),
            (shape(.stream(after: 1043)), "GET /v1/stream?after=1043 sig again"),
            (shape(.presence(PresenceBody(foreground: true, touchedAt: t))),
             #"POST /v1/presence {"foreground":true,"touched_at":"2026-11-07T22:20:05.123Z"} sig again"#),
            (shape(.presence(PresenceBody(foreground: false, touchedAt: nil))),
             #"POST /v1/presence {"foreground":false,"touched_at":null} sig again"#),
            (shape(.openItems()), "GET /v1/items?state=open sig again"),
            (shape(.items(ids: ["qna:7d0e4b1c9a2f", chat])), "GET /v1/items?ids=qna:7d0e4b1c9a2f,chat:48d63b54-1793914207 sig again"),
            (shape(.item(id: stq)), "GET /v1/items/stq:ingest-steward:ingest-2 sig again"),
            (shape(.history(since: month, q: "retry gpu-7", limit: 200, cursor: "c/1")),
             "GET /v1/history?since=2026-10-08T22:20:05.123Z&q=retry%20gpu-7&limit=200&cursor=c%2F1 sig again"),
            (shape(.history(since: month)), "GET /v1/history?since=2026-10-08T22:20:05.123Z sig again"),
            (shape(.answer(itemId: "qna:2b3b5c56de32", body: answer(givenAt: t))),
             "POST /v1/items/qna:2b3b5c56de32/answer \(RequestSigningContractTests.body) sig again journal answer \(Self.answerId)"),
            (shape(.cancelHold(id: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b")),
             "DELETE /v1/holds/6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b sig again"),
            (shape(.more(itemId: stq, body: HoldBody(holdMs: 3000))),
             #"POST /v1/items/stq:ingest-steward:ingest-2/more {"hold_ms":3000} sig once"#),
            (shape(.drop(itemId: stq, body: DropBody(displayDigest: digest, holdMs: 3000))),
             #"POST /v1/items/stq:ingest-steward:ingest-2/drop {"confirmed":true,"display_digest":"\#(digest)","hold_ms":3000} sig once"#),
            (shape(.read(itemId: "qna:2b3b5c56de32", body: ReadBody(read: true, reason: "noise", holdMs: 3000))),
             #"POST /v1/items/qna:2b3b5c56de32/read {"hold_ms":3000,"read":true,"reason":"noise"} sig once"#),
            (shape(.readBatch(body: ReadBatchBody(ids: ["page:0123456789abcdef0123456789abcdef"], holdMs: 0))),
             #"POST /v1/items/read {"hold_ms":0,"ids":["page:0123456789abcdef0123456789abcdef"]} sig once"#),
            (shape(.done(chatId: chat, body: HoldBody(holdMs: 3000))),
             #"POST /v1/chats/chat:48d63b54-1793914207/done {"hold_ms":3000} sig once"#),
            (shape(.digest(steward: "nix-steward", body: HoldBody(holdMs: 3000))),
             #"POST /v1/stewards/nix-steward/digest {"hold_ms":3000} sig once"#),
            (shape(.undoDecision(steward: "nix-steward", decision: "D-3", body: UndoDecisionBody(holdMs: 3000))),
             #"POST /v1/decisions/nix-steward/D-3/undo {"confirmed":true,"hold_ms":3000} sig once"#),
            (shape(.chatFromItem(itemId: stq)), "POST /v1/items/stq:ingest-steward:ingest-2/chat {} sig again"),
            (shape(.openChat(session: "6f7a8b9c-1794003700")), #"POST /v1/chats {"session":"6f7a8b9c-1794003700"} sig again"#),
            (shape(.messages(chatId: chat, before: 1043, limit: 200)),
             "GET /v1/chats/chat:48d63b54-1793914207/messages?before=1043&limit=200 sig again"),
            (shape(.messages(chatId: chat)), "GET /v1/chats/chat:48d63b54-1793914207/messages sig again"),
            (shape(.postMessage(chatId: chat, body: message)),
             "POST /v1/chats/chat:48d63b54-1793914207/messages \(json(message)) sig again journal message \(Self.messageId)"),
            (shape(.resend(chatId: chat, messageId: Self.messageId, body: resend)),
             "POST /v1/chats/chat:48d63b54-1793914207/messages/\(Self.messageId)/resend \(json(resend)) sig again"
                + " journal resend \(Self.resendId)"),
            (shape(.router()), "GET /v1/router sig again"),
            (shape(.builds()), "GET /v1/builds sig again"),
            (shape(.fleet()), "GET /v1/fleet sig again"),
            (shape(.pane(sessionId: "48d63b54-1793914207")), "GET /v1/sessions/48d63b54-1793914207/pane sig again"),
            (shape(.approveRouter(commit: Self.commit)), #"POST /v1/router/approve {"commit":"\#(Self.commit)"} sig once"#),
            (shape(.approveBuild(commit: Self.commit)), #"POST /v1/builds/approve {"commit":"\#(Self.commit)"} sig once"#),
            (shape(.refresh(RefreshBody(profileExpiresAt: expires))),
             #"POST /v1/refresh {"profile_expires_at":"2026-12-01T00:00:00.000Z"} sig once"#),
            (shape(.pair(pairing)), "POST /v1/pair \(json(pairing)) pairing once"),
            (shape(.pair(rekey)), "POST /v1/pair \(json(rekey)) rekey once"),
            (shape(.approveDevice(id: "111111111111")), "POST /v1/devices/111111111111/approve {} roster once"),
            (shape(.revokeDevice(id: "111111111111")), #"POST /v1/devices/111111111111/revoke {"confirmed":true} roster once"#),
            (shape(.resetBreaker()), "POST /v1/breaker/reset {} roster once"),
        ]
        for (made, expected) in calls {
            #expect(made == expected)
        }
        #expect(json(rekey).contains(#""rekey":"7c1e2b9a40d3""#) && json(pairing).contains(#""rekey":null"#))
    }

    @Test func vectorS1GoesOutAsSigned() async throws {
        let t = ScriptedTransport()
        t.on("POST", "/v1/items/qna:2b3b5c56de32/answer", status: 202, json: Self.accepted)
        // A clock 0.9 s past the vector's second: `created` is whole seconds, not rounded up.
        let client = GatewayClient(transport: t, identity: Identity(), journal: nil, now: { Date(timeIntervalSince1970: 1_794_090_005.9) },
                                   nonce: { "NmkxjQ3gLBio8-S9irAVuQ" })
        let given = try #require(WireTime(string: "2026-11-07T22:20:05.123Z"))
        let accepted = try await client.call(.answer(itemId: "qna:2b3b5c56de32", body: answer(givenAt: given)))
        #expect(accepted.holdId == "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b" && accepted.op == .more)
        let r = try #require(t.sent.first?.request)
        #expect(t.sent.count == 1 && r.method == "POST" && r.path == RequestSigningContractTests.path && r.query == "")
        #expect(r.body == Data(RequestSigningContractTests.body.utf8) && r.body.count == 250)
        let signature = try #require(r.headers["Signature"])
        let headers = ["Content-Digest": RequestSigningContractTests.digest,
                       "Signature-Input": "inbox=" + RequestSigningContractTests.params,
                       "Signature": signature, "Content-Type": "application/json"]
        #expect(r.headers == headers)
        #expect(RequestSigning.verify(base: RequestSigningContractTests.base, signatureHeader: signature,
                                      publicKeyX963: RequestSigningContractTests.generator))
    }

    @Test func aReadSendsNoBodyAndNoContentType() async throws {
        let t = ScriptedTransport()
        _ = try? await client(t).call(.router())
        let r = try #require(t.sent.first?.request)
        #expect(r.body.isEmpty && Set(r.headers.keys) == ["Content-Digest", "Signature-Input", "Signature"])
        #expect(r.headers["Content-Digest"] == "sha-256=:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=:" && verifies(r, Self.sigKey))
    }

    // MARK: Keys and the journal

    @Test func eachCallSignsWithItsKey() async throws {
        let t = ScriptedTransport(), identity = Identity(), c = client(t, identity)
        _ = try? await c.call(.approveDevice(id: "111111111111"))
        _ = try? await c.call(.revokeDevice(id: "111111111111"))
        _ = try? await c.call(.resetBreaker())
        _ = try? await c.call(.pair(pairBody(rekey: nil)))
        _ = try? await c.call(.pair(pairBody(rekey: "7c1e2b9a40d3")))
        _ = try? await c.call(.cancelHold(id: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"))
        let requests = t.sent.map(\.request)
        let pair = "pair:" + RequestSigning.base64url(Self.sigKey.publicKeyX963)
        #expect(pair.count == 92)
        let roster = "7c1e2b9a40d3.roster", sig = "7c1e2b9a40d3.sig"
        #expect(requests.map(keyId) == [roster, roster, roster, pair, sig, sig])
        #expect(requests.map { verifies($0, Self.rosterKey) } == [true, true, true, false, false, false])
        #expect(requests.map { verifies($0, Self.sigKey) } == [false, false, false, true, true, true])
        // Only the roster calls ask for both keys; every other call takes `sig` alone (ruling 10b P3).
        #expect(identity.log.all.filter { !$0.hasPrefix("sign ") } == ["keys", "keys", "keys", "sig key", "sig key", "sig key"])
    }

    @Test func aDeviceNotPairedSignsOnlyItsPairing() async throws {
        let t = ScriptedTransport(), identity = Identity(device: nil), c = client(t, identity)
        await #expect(throws: GatewayError.notPaired) { _ = try await c.call(.router()) }
        await #expect(throws: GatewayError.notPaired) { _ = try await c.call(.approveDevice(id: "111111111111")) }
        await #expect(throws: GatewayError.notPaired) { _ = try await c.lines(.stream(after: 0)) }
        await #expect(throws: GatewayError.notPaired) { _ = try await c.call(.pair(pairBody(rekey: "7c1e2b9a40d3"))) }
        // Nothing was sent, and no key was even asked for.
        #expect(t.sent.isEmpty && identity.log.all.isEmpty)
        _ = try? await c.call(.pair(pairBody(rekey: nil)))
        #expect(t.sent.map { keyId($0.request) } == ["pair:" + RequestSigning.base64url(Self.sigKey.publicKeyX963)])
    }

    @Test func theJournalComesBeforeTheFirstSignature() async throws {
        let t = ScriptedTransport(), log = Log(), identity = Identity(log: log), c = client(t, identity, journal: Journal(log))
        t.fail(.lan, with: .lost)
        t.on("POST", "/v1/items/qna:2b3b5c56de32/answer", status: 202, json: Self.accepted)
        _ = try await c.call(.answer(itemId: "qna:2b3b5c56de32", body: answer()))
        #expect(log.all == ["sig key", "record answer \(Self.answerId)", "sign sig", "sign sig"])
        let message = MessageBody(messageId: Self.messageId, text: "Yes", asCommand: false, confirm: nil, holdMs: 3000)
        _ = try? await c.call(.postMessage(chatId: Self.chat, body: message))
        let resend = ResendBody(resendId: Self.resendId, holdMs: 3000)
        _ = try? await c.call(.resend(chatId: Self.chat, messageId: Self.messageId, body: resend))
        _ = try? await c.call(.more(itemId: "stq:ingest-steward:ingest-2", body: HoldBody(holdMs: 3000)))
        _ = try? await c.call(.router())
        #expect(log.all.dropFirst(4) == ["sig key", "record message \(Self.messageId)", "sign sig",
                                         "sig key", "record resend \(Self.resendId)", "sign sig",
                                         "sig key", "sign sig", "sig key", "sign sig"])
        // Without a journal the same answer goes as well.
        t.on("POST", "/v1/items/qna:2b3b5c56de32/answer", status: 202, json: Self.accepted)
        _ = try await client(t, identity, journal: nil).call(.answer(itemId: "qna:2b3b5c56de32", body: answer()))
    }

    @Test func aJournalOrIdentityThatFailsSendsNothing() async throws {
        let t = ScriptedTransport(), log = Log()
        let c = client(t, Identity(log: log), journal: Journal(log, broken: true))
        await #expect(throws: Broken()) { _ = try await c.call(.answer(itemId: "qna:2b3b5c56de32", body: answer())) }
        await #expect(throws: Broken()) { _ = try await client(t, Identity(broken: true)).call(.router()) }
        #expect(t.sent.isEmpty && !log.all.contains("sign sig"))
    }

    // MARK: Listeners

    /// A transport that gives each listener its outcomes in turn, then answers 204 with no body, and records each attempt.
    final class Listeners: HTTPTransport {
        enum Outcome: Sendable {
            case answer
            case fail(any Error & Sendable)
        }
        struct Attempt: Equatable, Sendable {
            let method: String
            let listener: Listener
            let timeout: Duration
        }
        private struct State {
            var outcomes: [Listener: [Outcome]]
            var attempts: [Attempt] = []
        }
        private let state: Mutex<State>
        init(_ outcomes: [Listener: [Outcome]] = [:]) { state = Mutex(State(outcomes: outcomes)) }
        var attempts: [Attempt] { state.withLock { $0.attempts } }
        func send(_ request: HTTPRequest, via listener: Listener, timeout: Duration) async throws -> HTTPResponse {
            let outcome = state.withLock { state -> Outcome in
                state.attempts.append(Attempt(method: request.method, listener: listener, timeout: timeout))
                return state.outcomes[listener]?.isEmpty == false ? state.outcomes[listener]?.removeFirst() ?? .answer : .answer
            }
            if case .fail(let error) = outcome { throw error }
            return HTTPResponse(status: 204, body: Data(), listener: listener)
        }
        func lines(_ request: HTTPRequest, via listener: Listener) async throws
            -> (status: Int, body: Data?, lines: AsyncThrowingStream<String, any Error>)
        {
            (204, nil, AsyncThrowingStream { $0.finish() })
        }
    }

    static func endpoint(_ method: String, idempotent: Bool) -> Endpoint<NoContent> {
        Endpoint(method: method, path: "/v1/x", query: [], body: method == "GET" ? nil : .object([:]), signWith: .sig,
                 idempotent: idempotent, journal: nil)
    }

    @Test func aReadWaits3sOnTheLANOnlyWhenItGoesThereFirst() async throws {
        typealias A = Listeners.Attempt
        let first = Listeners([.lan: [.fail(TransportError.notConnected)]]), c = client(first)
        _ = try await c.call(Self.endpoint("GET", idempotent: true))
        _ = try await c.call(Self.endpoint("POST", idempotent: false))
        #expect(first.attempts == [A(method: "GET", listener: .lan, timeout: .seconds(3)),
                                   A(method: "GET", listener: .wg, timeout: .seconds(15)),
                                   A(method: "POST", listener: .wg, timeout: .seconds(15))])
        // WireGuard answered last, so a read starts there; the LAN then comes second, with the full 15 s.
        let second = Listeners([.lan: [.fail(TransportError.notConnected), .fail(TransportError.notConnected)],
                                .wg: [.answer, .fail(TransportError.notConnected)]])
        let d = client(second)
        _ = try await d.call(Self.endpoint("POST", idempotent: false))
        await #expect(throws: GatewayError.transport(.notConnected)) { try await d.call(Self.endpoint("GET", idempotent: true)) }
        #expect(second.attempts == [A(method: "POST", listener: .lan, timeout: .seconds(15)),
                                    A(method: "POST", listener: .wg, timeout: .seconds(15)),
                                    A(method: "GET", listener: .wg, timeout: .seconds(15)),
                                    A(method: "GET", listener: .lan, timeout: .seconds(15))])
        // A DELETE is no read: 15 s on the LAN too (its empty 204 is no `HoldCancelled`, which does not matter here).
        let deleting = Listeners()
        _ = try? await client(deleting).call(.cancelHold(id: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"))
        #expect(deleting.attempts == [A(method: "DELETE", listener: .lan, timeout: .seconds(15))])
        // The two reads hera may hold 5 s (C3.7) wait 8 s there, and 15 s like any other once WireGuard comes first.
        let held = Listeners([.lan: [.answer, .answer, .fail(TransportError.notConnected)]]), e = client(held)
        _ = try? await e.call(.sessions(ids: [Self.session]))
        _ = try? await e.call(.session(id: Self.session))
        _ = try? await e.call(.session(id: Self.session))
        _ = try? await e.call(.sessions(ids: [Self.session]))
        #expect(held.attempts == [A(method: "GET", listener: .lan, timeout: .seconds(8)),
                                  A(method: "GET", listener: .lan, timeout: .seconds(8)),
                                  A(method: "GET", listener: .lan, timeout: .seconds(8)),
                                  A(method: "GET", listener: .wg, timeout: .seconds(15)),
                                  A(method: "GET", listener: .wg, timeout: .seconds(15))])
        #expect(Endpoint.sessions(ids: []).firstLANWait == .seconds(8) && Endpoint.session(id: Self.session).firstLANWait == .seconds(8))
        #expect(Endpoint.fleet().firstLANWait == .seconds(3) && Endpoint.pane(sessionId: Self.session).firstLANWait == .seconds(3))
        #expect(Endpoint.steward(name: "nix-steward").firstLANWait == .seconds(3) && Self.endpoint("GET", idempotent: true).firstLANWait == .seconds(3))
    }

    static let session = "0a1b2c3d-1794000000"

    /// A transport whose LAN listener answers a request to `/v1/sessions` and under it only after `hold`, as hera holds the
    /// on-screen read and a session's detail for the reads they wait on (C3.7): an attempt that waits no longer than that
    /// is lost, as a request that timed out is. Everything else, and WireGuard, answers at once with 204.
    final class HoldingLAN: HTTPTransport {
        private let hold: Duration
        private let state = Mutex([Listeners.Attempt]())
        init(hold: Duration) { self.hold = hold }
        var attempts: [Listeners.Attempt] { state.withLock { $0 } }
        func send(_ request: HTTPRequest, via listener: Listener, timeout: Duration) async throws -> HTTPResponse {
            state.withLock { $0.append(Listeners.Attempt(method: request.method, listener: listener, timeout: timeout)) }
            if listener == .lan, request.path.hasPrefix("/v1/sessions"), timeout <= hold { throw TransportError.lost }
            return HTTPResponse(status: 204, body: Data(), listener: listener)
        }
        func lines(_ request: HTTPRequest, via listener: Listener) async throws
            -> (status: Int, body: Data?, lines: AsyncThrowingStream<String, any Error>)
        {
            (204, nil, AsyncThrowingStream { $0.finish() })
        }
    }

    /// F1 and F9 of the dashboard's whole-branch review, G-W6: hera answers the on-screen read and a session's detail
    /// only once it has waited, at most 5 s, for the reads of their sessions. At home that answer is taken on the LAN, in
    /// one attempt, and the LAN stays the listener: with the LAN known and with none known, as after a network change.
    @Test func aSessionReadHeraHoldsFiveSecondsIsAnsweredOnTheLAN() async throws {
        typealias A = Listeners.Attempt
        for known in [true, false] {
            let t = HoldingLAN(hold: .seconds(5)), c = client(t)
            if known {
                _ = try await c.call(Self.endpoint("GET", idempotent: true))
                #expect(await c.listener == .lan)
            }
            _ = try? await c.call(.sessions(ids: [Self.session]))
            var (listener, home) = (await c.listener, await c.isHome)
            #expect(listener == .lan && home, "known \(known)")
            _ = try? await c.call(.session(id: Self.session))
            let reads = Array(t.attempts.dropFirst(known ? 1 : 0))
            #expect(reads == [A(method: "GET", listener: .lan, timeout: .seconds(8)), A(method: "GET", listener: .lan, timeout: .seconds(8))],
                    "known \(known)")
            (listener, home) = (await c.listener, await c.isHome)
            #expect(listener == .lan && home, "known \(known)")
        }
        // The transport does lose a read that gives up sooner: one with the plain 3 s goes on to WireGuard, which then
        // comes first.
        let t = HoldingLAN(hold: .seconds(5)), c = client(t)
        let plain = Endpoint<NoContent>(method: "GET", path: "/v1/sessions", query: [], body: nil, signWith: .sig, idempotent: true, journal: nil)
        _ = try await c.call(plain)
        #expect(t.attempts == [A(method: "GET", listener: .lan, timeout: .seconds(3)), A(method: "GET", listener: .wg, timeout: .seconds(15))])
        #expect(await c.listener == .wg)
    }

    @Test func failoverByC01() async throws {
        for first: TransportError in [.notConnected, .lost, .pinMismatch] {
            for idempotent in [true, false] {
                let t = Listeners([.lan: [.fail(first)]])
                let movesOn = first != .lost || idempotent
                if movesOn {
                    _ = try await client(t).call(Self.endpoint("POST", idempotent: idempotent))
                } else {
                    await #expect(throws: GatewayError.transport(.lost)) {
                        try await client(t).call(Self.endpoint("POST", idempotent: idempotent))
                    }
                }
                #expect(t.attempts.map(\.listener) == (movesOn ? [.lan, .wg] : [.lan]), "\(first) idempotent \(idempotent)")
            }
        }
    }

    @Test func whenBothFailTheMoreTellingFailureIsReported() async throws {
        // (lan, wg, what is reported): a key that is not hera's, then a request that may have reached it, then one that did not.
        let cases: [(TransportError, TransportError, TransportError)] = [
            (.notConnected, .notConnected, .notConnected), (.notConnected, .lost, .lost), (.notConnected, .pinMismatch, .pinMismatch),
            (.lost, .notConnected, .lost), (.lost, .lost, .lost), (.lost, .pinMismatch, .pinMismatch),
            (.pinMismatch, .notConnected, .pinMismatch), (.pinMismatch, .lost, .pinMismatch), (.pinMismatch, .pinMismatch, .pinMismatch),
        ]
        for (lan, wg, reported) in cases {
            for idempotent in [true, false] where idempotent || lan != .lost {
                let t = Listeners([.lan: [.fail(lan)], .wg: [.fail(wg)]])
                await #expect(throws: GatewayError.transport(reported), "\(lan), \(wg)") {
                    try await client(t).call(Self.endpoint("POST", idempotent: idempotent))
                }
                #expect(t.attempts.count == 2)
            }
        }
    }

    @Test func onlyATransportErrorMovesOn() async throws {
        let cancelled = Listeners([.lan: [.fail(CancellationError())]])
        await #expect(throws: CancellationError.self) { try await client(cancelled).call(Self.endpoint("GET", idempotent: true)) }
        let raw = Listeners([.lan: [.fail(URLError(.timedOut))]])
        await #expect(throws: URLError(.timedOut)) { try await client(raw).call(Self.endpoint("GET", idempotent: true)) }
        #expect(cancelled.attempts.count == 1 && raw.attempts.count == 1)
    }

    @Test func anyAnswerTeachesThePolicy() async throws {
        let t = ScriptedTransport(), c = client(t)
        t.fail(.lan, with: .notConnected)
        t.on("POST", "/v1/items/qna:2b3b5c56de32/read", status: 409, json: Self.itemChanged)
        await #expect(throws: GatewayError.self) {
            _ = try await c.call(.read(itemId: "qna:2b3b5c56de32", body: ReadBody(read: true, reason: "read", holdMs: 3000)))
        }
        var home = await c.isHome
        #expect(t.sent.map(\.listener) == [.lan, .wg] && !home)
        _ = try? await c.call(.fleet())
        #expect(t.sent.map(\.listener).last == .wg)
        await c.networkChanged()
        _ = try? await c.call(.fleet())
        home = await c.isHome
        #expect(t.sent.map(\.listener).suffix(2) == [.wg, .lan] && home)
        // Both failing teaches nothing.
        t.fail(.lan, with: .notConnected)
        t.fail(.wg, with: .notConnected)
        _ = try? await c.call(.fleet())
        _ = try? await c.call(.fleet())
        home = await c.isHome
        #expect(t.sent.map(\.listener).suffix(3) == [.lan, .wg, .lan] && home)
    }

    /// After `networkChanged()` the read that relearns the order tries the LAN for 3 s. A write made while that read is on its
    /// way waits for it, then goes where it found hera: away from home WireGuard, not 15 s on the LAN first (§13.1).
    @Test func aWriteMadeWhileAReadRelearnsTheOrderGoesWhereTheReadFoundHera() async throws {
        let t = ScriptedTransport(), log = Log(), c = client(t, journal: Journal(log)), body = answer()
        t.fail(.lan, with: .notConnected)
        _ = try? await c.call(.fleet())
        await c.networkChanged()
        let relearning = t.gate("GET", "/v1/fleet")
        t.fail(.lan, with: .notConnected)
        let read = Task { _ = try? await c.call(.fleet()) }
        try await relearning.arrived()
        t.on("POST", "/v1/items/qna:2b3b5c56de32/answer", status: 202, json: Self.accepted)
        let write = Task { try await c.call(.answer(itemId: "qna:2b3b5c56de32", body: body)) }
        // The journal takes the answer's id before its listener is chosen.
        try await until { log.all.contains("record answer \(Self.answerId)") }
        relearning.open()
        await read.value
        _ = try await write.value
        #expect(attempts(t) == ["GET lan", "GET wg", "GET lan", "GET wg", "POST wg"])
        #expect(await c.isHome == false)
    }

    /// A write waits no longer than the read: one that no listener answers learns nothing, and the write then goes as it
    /// would have, the LAN first.
    @Test func aWriteWaitsNoLongerThanTheReadItWaitsFor() async throws {
        let t = ScriptedTransport(), log = Log(), c = client(t, journal: Journal(log)), body = answer()
        let relearning = t.gate("GET", "/v1/fleet")
        t.fail(.lan, with: .notConnected)
        t.fail(.wg, with: .notConnected)
        let read = Task { _ = try? await c.call(.fleet()) }
        try await relearning.arrived()
        t.on("POST", "/v1/items/qna:2b3b5c56de32/answer", status: 202, json: Self.accepted)
        let write = Task { try await c.call(.answer(itemId: "qna:2b3b5c56de32", body: body)) }
        try await until { log.all.contains("record answer \(Self.answerId)") }
        relearning.open()
        await read.value
        try await until { t.sent.count == 3 }
        _ = try await write.value
        #expect(attempts(t) == ["GET lan", "GET wg", "POST lan"])
    }

    /// A write waits while any read that may still learn the order is on its way: one that learns nothing does not let it go
    /// while another is out, and the other's answer then sends it where it found hera.
    @Test func aWriteWaitsWhileAnyReadOnItsWayMayStillLearnTheOrder() async throws {
        let t = ScriptedTransport(), log = Log(), c = client(t, journal: Journal(log)), body = answer()
        let first = t.gate("GET", "/v1/fleet"), second = t.gate("GET", "/v1/router")
        let reads = [Task { _ = try? await c.call(.fleet()) }, Task { _ = try? await c.call(.router()) }]
        try await first.arrived()
        try await second.arrived()
        t.on("POST", "/v1/items/qna:2b3b5c56de32/answer", status: 202, json: Self.accepted)
        let write = Task { try await c.call(.answer(itemId: "qna:2b3b5c56de32", body: body)) }
        try await until { log.all.contains("record answer \(Self.answerId)") }
        t.fail(.lan, with: .notConnected)
        t.fail(.wg, with: .notConnected)
        first.open()
        await reads[0].value
        t.fail(.lan, with: .notConnected)
        second.open()
        await reads[1].value
        _ = try await write.value
        #expect(attempts(t) == ["GET lan", "GET lan", "GET wg", "GET wg", "POST wg"])
    }

    /// Only a read that began while no listener was known holds a write back: one that began before `networkChanged()` tries
    /// the old order, whose first attempt may wait the full 15 s on WireGuard, and does not say where hera is now.
    @Test func aReadThatBeganBeforeTheNetworkChangedHoldsBackNoWrite() async throws {
        let t = ScriptedTransport(), c = client(t), body = answer()
        t.fail(.lan, with: .notConnected)
        _ = try? await c.call(.fleet())
        let straddling = t.gate("GET", "/v1/router")
        let read = Task { _ = try? await c.call(.router()) }
        try await straddling.arrived()
        await c.networkChanged()
        t.on("POST", "/v1/items/qna:2b3b5c56de32/answer", status: 202, json: Self.accepted)
        let write = Task { try await c.call(.answer(itemId: "qna:2b3b5c56de32", body: body)) }
        try await until { t.sent.count == 4 }
        straddling.open()
        await read.value
        _ = try await write.value
        #expect(attempts(t) == ["GET lan", "GET wg", "GET wg", "POST lan"])
    }

    /// The stream's opening holds back no write: its LAN attempt has no 3 s limit, so a write waiting for it could wait as
    /// long as the stream's idle timeout.
    @Test func theStreamOpeningHoldsBackNoWrite() async throws {
        let t = ScriptedTransport(), c = client(t)
        let opening = t.gate("GET", "/v1/stream")
        let stream = Task { _ = try? await c.lines(.stream(after: 1042)) }
        try await opening.arrived()
        t.on("POST", "/v1/items/stq:ingest-steward:ingest-2/more", status: 202, json: Self.accepted)
        let write = Task { try await c.call(.more(itemId: "stq:ingest-steward:ingest-2", body: HoldBody(holdMs: 3000))) }
        try await until { t.sent.count == 2 }
        opening.open()
        await stream.value
        _ = try await write.value
        #expect(attempts(t) == ["GET lan", "POST lan"])
    }

    /// A sleep the test ends: it notes each duration asked for, and lasts until `wake()` or until its task is cancelled.
    final class HeldSleep: Sendable {
        private struct State {
            var asked: [Duration] = []
            var waiting: [UUID: CheckedContinuation<Void, any Error>] = [:]
            var cancelled: Set<UUID> = []
        }

        private let state = Mutex(State())

        var asked: [Duration] {
            state.withLock { $0.asked }
        }

        func sleep(_ duration: Duration) async throws {
            let id = UUID()
            try await withTaskCancellationHandler {
                try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, any Error>) in
                    let cancelled = state.withLock { state -> Bool in
                        state.asked.append(duration)
                        guard state.cancelled.remove(id) == nil else { return true }
                        state.waiting[id] = continuation
                        return false
                    }
                    if cancelled { continuation.resume(throwing: CancellationError()) }
                }
            } onCancel: {
                let continuation = state.withLock { state -> CheckedContinuation<Void, any Error>? in
                    guard let continuation = state.waiting.removeValue(forKey: id) else {
                        state.cancelled.insert(id)
                        return nil
                    }
                    return continuation
                }
                continuation?.resume(throwing: CancellationError())
            }
        }

        /// Ends every sleep under way.
        func wake() {
            let waiting = state.withLock { state in
                defer { state.waiting = [:] }
                return Array(state.waiting.values)
            }
            for continuation in waiting {
                continuation.resume()
            }
        }
    }

    /// A client whose waits are `sleeps`'.
    func client(_ t: any HTTPTransport, sleeps: HeldSleep) -> GatewayClient {
        GatewayClient(
            transport: t, identity: Identity(), journal: nil, now: { Date(timeIntervalSince1970: 1_794_090_005) },
            sleep: { try await sleeps.sleep($0) })
    }

    /// A write waits for the reads that relearn the order for 3 s at most, then makes its own attempts, the LAN first while no
    /// listener is known, so that a read that never ends holds no answer back for longer (ruling on Task 30's relearn wait,
    /// Task 30b).
    @Test func aWriteWaitsForTheRelearningReadsThreeSecondsAtMost() async throws {
        let t = ScriptedTransport(), sleeps = HeldSleep(), c = client(t, sleeps: sleeps)
        let relearning = t.gate("GET", "/v1/fleet")
        let read = Task { _ = try? await c.call(.fleet()) }
        try await relearning.arrived()
        t.on("POST", "/v1/items/qna:2b3b5c56de32/answer", status: 202, json: Self.accepted)
        let write = Task { try await c.call(.answer(itemId: "qna:2b3b5c56de32", body: answer())) }
        try await until { sleeps.asked == [.seconds(3)] }
        #expect(attempts(t) == ["GET lan"], "the write waits")
        sleeps.wake()
        _ = try await write.value
        #expect(attempts(t) == ["GET lan", "POST lan"])
        relearning.open()
        await read.value
        #expect(sleeps.asked == [.seconds(3)])
    }

    /// A write that waits for the relearning reads stops waiting when its task is cancelled, and sends nothing: a stop that
    /// cancels it, as the app's at the background and at a revocation, does not wait for reads it does not own (ruling on
    /// Task 30's relearn wait, Task 30b). A write whose read ends first stops its 3 s wait.
    @Test func aCancelledWriteStopsWaitingForTheRelearningReads() async throws {
        let t = ScriptedTransport(), sleeps = HeldSleep(), c = client(t, sleeps: sleeps)
        let relearning = t.gate("GET", "/v1/fleet")
        let read = Task { _ = try? await c.call(.fleet()) }
        try await relearning.arrived()
        let write = Task { try await c.call(.answer(itemId: "qna:2b3b5c56de32", body: answer())) }
        try await until { sleeps.asked == [.seconds(3)] }
        write.cancel()
        await #expect(throws: CancellationError.self) { _ = try await write.value }
        #expect(attempts(t) == ["GET lan"], "nothing was sent")
        relearning.open()
        await read.value

        // A read that ends first lets the write go, and its 3 s wait ends with it.
        let held = t.gate("GET", "/v1/router")
        await c.networkChanged()
        let second = Task { _ = try? await c.call(.router()) }
        try await held.arrived()
        t.on("POST", "/v1/items/qna:2b3b5c56de32/answer", status: 202, json: Self.accepted)
        let next = Task { try await c.call(.answer(itemId: "qna:2b3b5c56de32", body: answer())) }
        try await until { sleeps.asked.count == 2 }
        held.open()
        await second.value
        _ = try await next.value
        #expect(attempts(t).suffix(2) == ["GET lan", "POST lan"])
    }

    /// A read that began before `networkChanged()` and answers after it says nothing of where hera is now, so it records no
    /// listener: a LAN attempt that ended just as John left home does not turn `isHome` true, and the next read relearns the
    /// order (ruling on Task 30's read across a network change, Task 30b).
    @Test func aReadThatBeganBeforeTheNetworkChangedRecordsNoListener() async throws {
        let t = ScriptedTransport(), c = client(t)
        _ = try? await c.call(.fleet())
        #expect(await c.isHome)
        let straddling = t.gate("GET", "/v1/router")
        let read = Task { _ = try? await c.call(.router()) }
        try await straddling.arrived()
        await c.networkChanged()
        #expect(await !c.isHome)
        straddling.open()
        await read.value
        #expect(await !c.isHome, "the read's LAN answer is not learned")
        t.fail(.lan, with: .notConnected)
        _ = try? await c.call(.fleet())
        #expect(attempts(t) == ["GET lan", "GET lan", "GET lan", "GET wg"])
        #expect(await !c.isHome)
    }

    /// The listener that answered last, which the health view names, `Listener: LAN` or `Listener: WireGuard` (§13.1, Task
    /// 36): none before any answer and again after a network change, else the latest answer's, a refusal's among them, and
    /// unchanged by a call that no listener answered.
    @Test func theListenerThatAnsweredLastIsKnownUntilTheNetworkChanges() async throws {
        let t = ScriptedTransport(), c = client(t)
        #expect(await c.listener == nil)
        _ = try? await c.call(.fleet())
        #expect(await c.listener == .lan)
        await c.networkChanged()
        #expect(await c.listener == nil)
        t.fail(.lan, with: .notConnected)
        _ = try? await c.call(.fleet())
        #expect(await c.listener == .wg && t.sent.map(\.listener).suffix(2) == [.lan, .wg])
        t.fail(.lan, with: .notConnected)
        t.fail(.wg, with: .notConnected)
        _ = try? await c.call(.fleet())
        #expect(await c.listener == .wg)
    }

    // MARK: The pairing's end (ruling on Task 30's revocation, Task 30b)

    /// Once its pairing has ended (`PairingToken.close()`), the client refuses every call with `notPaired` before anything is
    /// journaled, any key asked for or anything sent; a call on its way when the pairing ends sends nothing more, and its
    /// reply is dropped, so that nothing of it reaches the caller or teaches the policy.
    @Test func aCallOfAPairingThatHasEndedIsRefusedAndItsReplyDropped() async throws {
        let t = ScriptedTransport(), log = Log(), token = PairingToken()
        let c = GatewayClient(
            transport: t, identity: Identity(log: log), journal: Journal(log),
            now: { Date(timeIntervalSince1970: 1_794_090_005) }, token: token)
        t.on("POST", "/v1/items/qna:2b3b5c56de32/answer", status: 202, json: Self.accepted)
        let held = t.gate("POST", "/v1/items/qna:2b3b5c56de32/answer")
        let write = Task { try await c.call(.answer(itemId: "qna:2b3b5c56de32", body: answer())) }
        try await held.arrived()
        token.close()
        held.open()
        await #expect(throws: GatewayError.notPaired) { _ = try await write.value }
        #expect(log.all == ["sig key", "record answer \(Self.answerId)", "sign sig"])
        #expect(await !c.isHome, "the dropped reply teaches the policy nothing")

        await #expect(throws: GatewayError.notPaired) { _ = try await c.call(.router()) }
        await #expect(throws: GatewayError.notPaired) {
            _ = try await c.call(.answer(itemId: "qna:2b3b5c56de32", body: answer()))
        }
        await #expect(throws: GatewayError.notPaired) { _ = try await c.lines(.stream(after: 0)) }
        #expect(log.all.count == 3 && t.sent.count == 1, "nothing journaled, no key asked for, nothing sent")
    }

    /// A failure that comes back once the pairing has ended is dropped as an answer is: the call throws `notPaired`, not the
    /// transport's error, and tries no other listener, whether or not it may go again.
    @Test(arguments: [true, false]) func aFailureThatComesBackOnceThePairingEndedIsDroppedToo(idempotent: Bool) async throws {
        let t = ScriptedTransport(), token = PairingToken()
        let c = GatewayClient(
            transport: t, identity: Identity(), journal: nil, now: { Date(timeIntervalSince1970: 1_794_090_005) },
            token: token)
        t.fail(.lan, with: .lost)
        let held = t.gate("POST", "/v1/items/qna:2b3b5c56de32/" + (idempotent ? "answer" : "more"))
        let write = Task {
            if idempotent {
                _ = try await c.call(.answer(itemId: "qna:2b3b5c56de32", body: answer()))
            } else {
                _ = try await c.call(.more(itemId: "qna:2b3b5c56de32", body: HoldBody(holdMs: 3000)))
            }
        }
        try await held.arrived()
        token.close()
        held.open()
        await #expect(throws: GatewayError.notPaired) { try await write.value }
        #expect(attempts(t) == ["POST lan"])
    }

    /// The token runs what asks for a key only while its pairing lasts, and once it has closed it runs nothing, so that no
    /// key is asked for, and none made, after the keys are discarded (ruling on Task 30's revocation, Task 30b).
    @Test func aPairingsTokenRunsKeyWorkOnlyWhileItIsOpen() throws {
        let token = PairingToken()
        #expect(token.isOpen)
        #expect(try token.whileOpen { 7 } == 7)
        token.close()
        #expect(!token.isOpen)
        #expect(throws: GatewayError.notPaired) { try token.whileOpen { Issue.record("ran once the pairing ended") } }
    }

    @Test func theListenerPolicy() throws {
        var p = ListenerPolicy()
        #expect(p.preferred == nil && !p.isHome && p.order() == [.lan, .wg])
        p.succeeded(.lan)
        #expect(p.preferred == .lan && p.isHome && p.order() == [.lan, .wg])
        p.succeeded(.wg)
        #expect(p.preferred == .wg && !p.isHome && p.order() == [.wg, .lan])
        p.networkChanged()
        #expect(p.preferred == nil && !p.isHome && p.order() == [.lan, .wg])
        let encoded = String(decoding: try JSONEncoder().encode([Listener.lan, .wg]), as: UTF8.self)
        #expect(Listener(rawValue: "wg") == .wg && encoded == #"["lan","wg"]"#)
    }

    @Test func everyURLErrorMapsByC01() {
        let neverConnected: [URLError.Code] = [
            .cannotConnectToHost, .cannotFindHost, .notConnectedToInternet, .dnsLookupFailed, .secureConnectionFailed,
            .serverCertificateHasBadDate, .serverCertificateUntrusted, .serverCertificateHasUnknownRoot, .serverCertificateNotYetValid,
        ]
        for code in neverConnected {
            #expect(TransportError.from(URLError(code)) == .notConnected, "\(code)")
        }
        #expect(TransportError.from(URLError(.cancelled)) == .pinMismatch)
        let mayHaveArrived: [URLError.Code] = [
            .timedOut, .networkConnectionLost, .badServerResponse, .cannotParseResponse, .zeroByteResource, .badURL, .unknown,
            .clientCertificateRejected, .clientCertificateRequired, .httpTooManyRedirects, .dataNotAllowed, .resourceUnavailable,
        ]
        for code in mayHaveArrived {
            #expect(TransportError.from(URLError(code)) == .lost, "\(code)")
        }
    }

    // MARK: Answers

    func refusal<R>(_ endpoint: Endpoint<R>, status: Int, json: String) async -> (status: Int, body: GatewayErrorBody)? {
        let t = ScriptedTransport()
        t.on(endpoint.method, endpoint.path, status: status, json: json)
        do {
            _ = try await client(t).call(endpoint)
        } catch let GatewayError.refused(status, body) {
            return (status, body)
        } catch {}
        return nil
    }

    @Test func refusalsShowHerasLineOrTheDevicesOwn() async throws {
        let winner = #"{"error": {"code": "already_answered", "reason": "Already answered on Discord: 2.", "args": {"key": "2"}, "retry_after_s": null}, "winner": {"by": "discord", "device_id": null, "via": null, "choice": "2", "at": "2026-11-07T22:19:58.000Z"}}"#
        let won = try #require(await refusal(.router(), status: 409, json: winner))
        #expect(won.status == 409 && won.body.error.reason == "Already answered on Discord: 2." && won.body.winner?.choice == "2")
        let wait = #"{"error": {"code": "rate_limited", "reason": "Too many requests: wait 5 s.", "args": {"n": 5}, "retry_after_s": 5}}"#
        let limited = try #require(await refusal(.fleet(), status: 429, json: wait))
        #expect(limited.body.error.code == "rate_limited" && limited.body.error.retryAfterS == 5)
        let unreadable = [
            (503, "<html>Service Unavailable</html>"), (500, ""), (401, #"{"error": {"code": "signature_stale"}}"#), (302, "{}"),
        ]
        for (status, json) in unreadable {
            let refused = try #require(await refusal(.router(), status: status, json: json))
            #expect(refused.status == status && refused.body.error.reason == "Not sent: hera refused (\(status))", "\(status)")
            #expect(refused.body.error.code == "" && refused.body.error.args == nil && refused.body.error.retryAfterS == nil)
            #expect(refused.body.winner == nil && refused.body.receipt == nil)
        }
        #expect(Lines.notSentHeraRefused(status: 503) == "Not sent: hera refused (503)")
    }

    @Test func answersAreReadAsTheirResponse() async throws {
        let t = ScriptedTransport(), c = client(t)
        let cancelled = #"{"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "state": "cancelled", "op": "answer", "target": "qna:2b3b5c56de32", "new_key": 1}"#
        t.on("DELETE", "/v1/holds/", status: 200, json: cancelled)
        let hold = try await c.call(.cancelHold(id: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"))
        #expect(hold.state == .cancelled && hold.target == "qna:2b3b5c56de32")
        t.on("POST", "/v1/presence", status: 204, json: "")
        t.on("POST", "/v1/presence", status: 200, json: "{}")
        _ = try await c.call(.presence(PresenceBody(foreground: false, touchedAt: nil)))
        _ = try await c.call(.presence(PresenceBody(foreground: false, touchedAt: nil)))
        // A 2xx that is not the response: where and how it failed, never the value, which may be a Positron item's text.
        t.on("POST", "/v1/devices/", status: 200, json: #"{"device": null}"#)
        await #expect(throws: GatewayError.decoding("DeviceResponse: valueNotFound at device")) {
            _ = try await c.call(.approveDevice(id: "111111111111"))
        }
        let positron = Self.accepted.replacingOccurrences(of: "2026-11-07T22:20:08.123Z", with: "Retry gpu-7?")
        t.on("POST", "/v1/items/", status: 202, json: positron)
        t.on("POST", "/v1/items/", status: 202, json: "")
        let more = Endpoint<HoldAccepted>.more(itemId: "stq:ingest-steward:ingest-2", body: HoldBody(holdMs: 3000))
        await #expect(throws: GatewayError.decoding("HoldAccepted: dataCorrupted at dueAt")) { _ = try await c.call(more) }
        await #expect(throws: GatewayError.decoding("HoldAccepted: dataCorrupted")) { _ = try await c.call(more) }
    }

    // MARK: The stream

    @Test func theStreamIsSignedAndKeepsItsEmptyLines() async throws {
        let t = ScriptedTransport(), c = client(t)
        t.fail(.lan, with: .lost)
        t.on("GET", "/v1/stream", status: 200, json: "id: 1043\nevent: item\ndata: {}\n\n: keepalive 2026-11-07T22:10:17.000Z\n\n")
        var lines: [String] = []
        for try await line in try await c.lines(.stream(after: 1042)) {
            lines.append(line)
        }
        #expect(lines == ["id: 1043", "event: item", "data: {}", "", ": keepalive 2026-11-07T22:10:17.000Z", ""])
        #expect(t.sent.map(\.listener) == [.lan, .wg])
        #expect(t.sent.allSatisfy { $0.request.query == "after=1042" && verifies($0.request, Self.sigKey) })
        #expect(t.sent[0].request.headers["Signature-Input"] != t.sent[1].request.headers["Signature-Input"])
        t.on("GET", "/v1/stream", status: 410, json: Self.resync)
        do {
            _ = try await c.lines(.stream(after: 1))
            Issue.record("no refusal")
        } catch let GatewayError.refused(status, body) {
            #expect(status == 410 && body.error.code == "resync" && body.error.args?["head"] == .int(2000))
        }
    }

    // MARK: The scripted transport

    @Test func theScriptedTransportFollowsItsScript() async throws {
        let t = ScriptedTransport()
        t.on("GET", "/v1/items", status: 200, json: "first")
        t.on("GET", "/v1/items", status: 201, json: "second")
        t.on("POST", "/v1/items", status: 202, json: "post")
        t.fail(.wg, with: .pinMismatch, times: 2)
        func request(_ method: String, _ path: String) -> HTTPRequest {
            HTTPRequest(method: method, path: path, query: "", headers: [:], body: Data())
        }
        func send(_ method: String, _ path: String, _ listener: Listener) async -> String {
            do {
                let r = try await t.send(request(method, path), via: listener, timeout: .seconds(15))
                return "\(r.status) \(r.listener) \(String(decoding: r.body, as: UTF8.self))"
            } catch {
                return "\(error)"
            }
        }
        #expect(await send("GET", "/v1/items/qna:2b3b5c56de32", .lan) == "200 lan first")
        #expect(await send("POST", "/v1/items/qna:2b3b5c56de32/read", .lan) == "202 lan post")
        #expect(await send("GET", "/v1/items", .wg) == "pinMismatch")
        #expect(await send("GET", "/v1/items", .wg) == "pinMismatch")
        #expect(await send("GET", "/v1/items", .wg) == "201 wg second")
        let notFound = try await t.send(request("GET", "/v1/items"), via: .lan, timeout: .seconds(15))
        let body = try WireCoding.decoder.decode(GatewayErrorBody.self, from: notFound.body)
        #expect(notFound.status == 404 && body.error.code == "not_found" && body.error.reason == "Item not found.")
        #expect(t.sent.map(\.listener) == [.lan, .lan, .wg, .wg, .wg, .lan] && t.sent.map(\.request.path).last == "/v1/items")

        t.on("GET", "/v1/stream", status: 200, json: "a\n\nb\nunended")
        t.on("GET", "/v1/stream", status: 410, json: Self.resync)
        let open = try await t.lines(request("GET", "/v1/stream"), via: .lan)
        var lines: [String] = []
        for try await line in open.lines {
            lines.append(line)
        }
        #expect(open.status == 200 && open.body == nil && lines == ["a", "", "b"])
        let refused = try await t.lines(request("GET", "/v1/stream"), via: .lan)
        var none: [String] = []
        for try await line in refused.lines {
            none.append(line)
        }
        #expect(refused.status == 410 && refused.body == Data(Self.resync.utf8) && none.isEmpty)
    }
}
