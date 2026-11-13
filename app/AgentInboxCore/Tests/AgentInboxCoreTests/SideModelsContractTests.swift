import AgentInboxCore
import LocalAuthentication
import Security
import AgentInboxFixtures
import Foundation
import Observation
import Synchronization
import Testing

/// What `SideModelsTests` leaves open about the side models (§6.9, §7.8, §12.1, §14.3; C3.2 to C3.6, C11.1; ruling F1, M12, PP-18):
/// the attach command for every host and for a value the shells would read as syntax (on macOS, read by real shells); the pane's
/// pace, its 429s, its refusals and its failures, its text kept as sent, and `forgetText()` with a read on its way, a run that
/// is taken over and a task that is cancelled; the conductors' list and the chat that opens even when the fleet names one; the
/// router's and the builds' reviews and their approvals; the roster's three acts, the key each signs with, and Face ID stopping one.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20). An
/// `await` stands only at the left of an expectation: the right of `&&` is an autoclosure that cannot suspend.
@MainActor @Suite struct SideModelsContractTests {
    nonisolated static let now = Date(timeIntervalSince1970: 1_794_090_005)
    nonisolated static let session = "c3d4e5f6-1794010000"
    nonisolated static let director = "0d1e2c3f-1793990000"
    nonisolated static let panePath = "/v1/sessions/\(session)/pane"
    nonisolated static let newest = "2f9b1d6e4a8c0357e1b9d4f6a2c8e0b5d7f3a1c9"
    nonisolated static let older = "5c7dd70579944159c140abf02bf4e6a3dbaa33d7"
    nonisolated static let offline = "Offline"

    // MARK: Helpers

    func client(_ t: any HTTPTransport, identity: any DeviceIdentity = TestIdentity()) -> GatewayClient {
        GatewayClient(transport: t, identity: identity, journal: nil, now: { Self.now })
    }

    func keyId(_ request: HTTPRequest) -> String? {
        request.headers["Signature-Input"]?.firstMatch(of: /keyid="([^"]+)"/).map { String($0.1) }
    }

    func body(_ request: HTTPRequest) -> String {
        String(decoding: request.body, as: UTF8.self)
    }

    /// A refusal as C0.6 writes it.
    func refusal(_ code: String, _ reason: String, retryAfter: Int? = nil) -> String {
        #"{"error": {"code": "\#(code)", "reason": "\#(reason)", "args": {}, "retry_after_s": \#(retryAfter.map(String.init) ?? "null")}}"#
    }

    func jsonString(_ text: String) -> String {
        String(decoding: try! JSONEncoder().encode(text), as: UTF8.self)
    }

    /// `GET /v1/sessions/{id}/pane`'s answer for `text`.
    func pane(_ text: String, at: String = "2026-11-07T22:20:05.000Z") -> String {
        let lines = text.split(separator: "\n", omittingEmptySubsequences: false).count
        return #"{"session_id": "\#(Self.session)", "text": \#(jsonString(text)), "captured_at": "\#(at)", "lines": \#(lines)}"#
    }

    /// What a pane run waited, in order, with the requests that had gone out each time.
    final class Waits: Sendable {
        struct Wait: Equatable, Sendable {
            let duration: Duration
            let requestsSent: Int
        }

        private let log = Mutex<[Wait]>([])
        var all: [Wait] { log.withLock { $0 } }
        var durations: [Duration] { all.map(\.duration) }

        /// Notes a wait, and returns how many there have been.
        func record(_ duration: Duration, requestsSent: Int) -> Int {
            log.withLock { log in
                log.append(Wait(duration: duration, requestsSent: requestsSent))
                return log.count
            }
        }
    }

    /// A `sleep` for a pane model that notes each wait, with the requests sent by then (`sent`), and ends the run in the
    /// `stopAfter`th by throwing, as a cancelled sleep does; `onWait` runs first. A run that goes on regardless is cancelled
    /// after twenty more waits, so that it fails the test that holds it and does not hang it.
    func sleeper(
        _ waits: Waits, sent: @escaping @Sendable () -> Int, stopAfter: Int = 1, onWait: @escaping @Sendable () async -> Void = {}
    ) -> @Sendable (Duration) async throws -> Void {
        { duration in
            let count = waits.record(duration, requestsSent: sent())
            await onWait()
            if count > stopAfter + 20 { withUnsafeCurrentTask { $0?.cancel() } }
            if count >= stopAfter { throw CancellationError() }
        }
    }

    /// A pane model over `t`, whose run ends in the `stopAfter`th wait, so that it makes that many reads.
    func paneModel(_ t: ScriptedTransport, stopAfter: Int = 1) -> (model: PaneModel, waits: Waits) {
        let waits = Waits()
        let model = PaneModel(client: client(t), sessionId: Self.session, sleep: sleeper(waits, sent: { t.sent.count }, stopAfter: stopAfter))
        return (model, waits)
    }

    /// Holds the pane model a test calls `forgetText()` on from inside its sleep, which is built before the model exists.
    @MainActor final class Holder {
        var model: PaneModel?
    }

    func conductor(_ name: String, role: String, session: String?, chat: String? = nil, topic: String? = nil) -> Conductor {
        Conductor(
            name: name, role: role, sessionId: session, title: name, host: "hera", topic: topic, textVersion: nil,
            answersEnabled: false, running: true, chatId: chat)
    }

    /// `GET /v1/fleet`'s answer for `conductors`, every key of C3.2 present.
    func fleet(_ conductors: [Conductor]) -> String {
        func orNull(_ text: String?) -> String { text.map(jsonString) ?? "null" }
        func json(_ c: Conductor) -> String {
            #"{"name": \#(jsonString(c.name)), "role": \#(jsonString(c.role)), "session_id": \#(orNull(c.sessionId)), "title": \#(orNull(c.title)), "host": \#(orNull(c.host)), "topic": \#(orNull(c.topic)), "text_version": null, "answers_enabled": false, "running": true, "chat_id": \#(orNull(c.chatId))}"#
        }
        return #"{"fleet_rev": 4, "at": "2026-11-07T22:20:00.000Z", "conductors": [\#(conductors.map(json).joined(separator: ", "))]}"#
    }

    func device(_ id: String, state: DeviceState = .pending) -> Device {
        Device(
            deviceId: id, name: "iPad", platform: "ipados", keyStorage: "secure-enclave", state: state, awaiting: ["device"],
            pairedAt: nil, revokedAt: nil, approvedBy: nil, sigKeySha256: "", rosterKeySha256: "", build: nil)
    }

    func deviceReply(_ id: String, state: String) -> String {
        #"{"device": {"device_id": "\#(id)", "name": "iPad", "platform": "ipados", "key_storage": "secure-enclave", "state": "\#(state)", "awaiting": [], "paired_at": null, "revoked_at": null, "approved_by": "device:7c1e2b9a40d3", "sig_key_sha256": "", "roster_key_sha256": "", "build": null}}"#
    }

    nonisolated static let breakerReply = #"{"breaker": {"tripped": false, "since": null, "cause": null}}"#

    func approvedReply(_ commit: String) -> String {
        #"{"commit": "\#(commit)", "approved_at": "2026-11-07T22:20:05.000Z", "audit_seq": 906}"#
    }

    /// The device `7c1e2b9a40d3`, whose keys log each signature they are asked for. The `roster` key stands for Face ID: it signs
    /// until a test makes it stop, as John does when he dismisses the prompt (LocalAuthentication's `userCancel`, or the
    /// keychain's `errSecUserCanceled`), or as a key that cannot sign does, one Face ID's change invalidated among them.
    struct FaceIDIdentity: DeviceIdentity {
        struct Unsigned: Error {}

        /// How the `roster` key stops.
        enum Stop: Sendable {
            case johnCancels, johnCancelsInTheKeychain, cannotSign
        }

        final class State: Sendable {
            private let entries = Mutex<[String]>([])
            private let stopping = Mutex<Stop?>(nil)
            func append(_ entry: String) { entries.withLock { $0.append(entry) } }
            var all: [String] { entries.withLock { $0 } }
            var stop: Stop? {
                get { stopping.withLock { $0 } }
                set { stopping.withLock { $0 = newValue } }
            }
            var cancelsFaceID: Bool {
                get { stop == .johnCancels }
                set { stop = newValue ? .johnCancels : nil }
            }
        }

        struct Key: SigningKey {
            let key: SoftwareSigningKey
            let name: String
            let state: State
            var publicKeyX963: Data { key.publicKeyX963 }
            func signature(for message: Data) async throws -> Data {
                state.append(name)
                if name == "roster" {
                    switch state.stop {
                    case .johnCancels: throw LAError(.userCancel)
                    case .johnCancelsInTheKeychain: throw NSError(domain: NSOSStatusErrorDomain, code: Int(errSecUserCanceled))
                    case .cannotSign: throw Unsigned()
                    case nil: break
                    }
                }
                return try await key.signature(for: message)
            }
        }

        let state = State()
        var log: [String] { state.all }

        func deviceId() async -> String? { "7c1e2b9a40d3" }
        func keys() async throws -> DeviceKeys {
            DeviceKeys(
                sig: Key(key: try SoftwareSigningKey(rawScalar: Data(repeating: 0, count: 31) + Data([1])), name: "sig", state: state),
                roster: Key(key: try SoftwareSigningKey(rawScalar: Data(repeating: 0, count: 31) + Data([2])), name: "roster", state: state),
                storage: .software)
        }
        func signingKey() async throws -> any SigningKey { try await keys().sig }
    }

    // MARK: The models as types (the brief's Interfaces)

    /// The models are main-actor classes, so a view reads them and its own task calls them: a main-actor class is `Sendable`,
    /// and none of these is otherwise. The review's `Kind` is `Sendable` by its declaration.
    @Test func theModelsBelongToTheMainActorAndTheKindIsSendable() {
        let t = ScriptedTransport()
        // Each is `Sendable`: this holds by compiling, without `@testable` (M52).
        let _: [any Sendable] = [
            paneModel(t).model, ConductorsModel(client: client(t)), ReviewModel(kind: .builds, client: client(t)),
            RosterModel(client: client(t), ownDeviceId: "7c1e2b9a40d3"), ReviewModel.Kind.router, ReviewModel.Kind.builds,
        ]
    }

    /// A view draws again when what it read from a model changes (`@Observable`): each model tells an observer of the property
    /// its view shows, the pane's text, the conductors, the review's commits and the roster's line.
    @Test func theModelsAreObservable() async {
        final class Changed: Sendable {
            private let flag = Mutex(false)
            var happened: Bool { flag.withLock { $0 } }
            func note() { flag.withLock { $0 = true } }
        }
        func observed(_ read: () -> Void, whenThis act: () async -> Void) async -> Bool {
            let changed = Changed()
            withObservationTracking(read, onChange: { changed.note() })
            await act()
            return changed.happened
        }
        let t = ScriptedTransport()
        t.on("GET", Self.panePath, status: 200, json: pane("A"))
        t.on("GET", "/v1/fleet", status: 200, json: fleet([conductor("director", role: "director", session: Self.director)]))
        t.on("GET", "/v1/router", status: 200, json: routerReply())
        let (thePane, _) = paneModel(t), theConductors = ConductorsModel(client: client(t))
        let theReview = ReviewModel(kind: .router, client: client(t)), theRoster = RosterModel(client: client(t), ownDeviceId: "7c1e2b9a40d3")
        #expect(await observed({ _ = thePane.text }, whenThis: { await thePane.run() }))
        #expect(await observed({ _ = theConductors.conductors }, whenThis: { await theConductors.load() }))
        #expect(await observed({ _ = theReview.commits }, whenThis: { await theReview.load() }))
        #expect(await observed({ _ = theRoster.line }, whenThis: { _ = await theRoster.revoke(device("7c1e2b9a40d3", state: .active)) }))
    }

    /// M13: the pane, the review, the roster and the conductors show the connection's offline line for a call that no answer
    /// that could be read came back from, `Offline · last synced {time}`, as the flow and the chats do; `Offline`, the line
    /// for a device that never synced, only by default.
    @Test func eachSideModelShowsTheConnectionsOfflineLine() async throws {
        let line = "Offline · last synced 14:20"
        let t = ScriptedTransport()
        t.fail(.lan, with: .lost, times: 20)
        t.fail(.wg, with: .lost, times: 20)
        let waits = Waits()
        let pane = PaneModel(
            client: client(t), sessionId: Self.session, sleep: sleeper(waits, sent: { t.sent.count }), offlineLine: { line })
        await pane.run()
        let review = ReviewModel(kind: .router, client: client(t), offlineLine: { line })
        await review.load()
        let conductors = ConductorsModel(client: client(t), offlineLine: { line })
        await conductors.load()
        let roster = RosterModel(client: client(t), ownDeviceId: "7c1e2b9a40d3", offlineLine: { line })
        _ = await roster.approve(device("111111111111"))
        #expect(pane.line == line && review.line == line && conductors.line == line && roster.line == line)
        _ = await conductors.openChat(conductor("director", role: "director", session: Self.director))
        #expect(conductors.line == line)
    }

    // MARK: The attach command (§6.9)

    /// A session on hera attaches with agent-deck alone; the id stands as it is.
    @Test func aSessionOnHeraAttachesWithoutSsh() {
        #expect(AttachCommand.make(host: "hera", sessionId: "48d63b54-1793914207") == "agent-deck session attach 48d63b54-1793914207")
        #expect(AttachCommand.make(host: "hera", sessionId: "0d1e2c3f-1793990000") == "agent-deck session attach 0d1e2c3f-1793990000")
    }

    /// A session on any other host is reached by ssh from the terminal, with a tty for agent-deck's screen.
    @Test func aSessionOnAnotherHostAttachesThroughSsh() {
        #expect(AttachCommand.make(host: "clio", sessionId: "48d63b54-1793914207") == "ssh -t clio agent-deck session attach 48d63b54-1793914207")
        #expect(AttachCommand.make(host: "andoria-08", sessionId: "c3d4e5f6-1794010000") == "ssh -t andoria-08 agent-deck session attach c3d4e5f6-1794010000")
        #expect(AttachCommand.make(host: "vulcan", sessionId: "0a1b2c3d-1794000000") == "ssh -t vulcan agent-deck session attach 0a1b2c3d-1794000000")
    }

    /// The host is hera when it is exactly `hera`: any other spelling is a host of its own, as it stands (C0.4).
    @Test func onlyTheHostHeraAttachesLocally() {
        for host in ["Hera", "hera.local", "hera2", "xhera"] {
            #expect(AttachCommand.make(host: host, sessionId: "48d63b54-1793914207") == "ssh -t \(host) agent-deck session attach 48d63b54-1793914207", "\(host)")
        }
        #expect(AttachCommand.make(host: " hera", sessionId: "48d63b54-1793914207") == "ssh -t ' hera' agent-deck session attach 48d63b54-1793914207")
        #expect(AttachCommand.make(host: "hera\n", sessionId: "48d63b54-1793914207") == "ssh -t 'hera\n' agent-deck session attach 48d63b54-1793914207")
    }

    /// A host or an id with anything but letters, digits, `.`, `_` and `-` comes out in single quotes, a `'` in it written as
    /// `'\''`, so that what John pastes into a terminal cannot be split into another command. A session on hera is read by one
    /// shell, John's, and its id is quoted once. A session on another host is read by two: John's shell hands ssh the words of the
    /// line, and ssh joins those after the host with spaces into a command that a shell on the host reads again (ssh(1)). The id
    /// is quoted for each, the quoting for the second inside that for the first, and the host once, since only John's shell reads it.
    @Test func aValueTheShellReadsAsSyntaxIsQuoted() {
        // On hera, once.
        #expect(AttachCommand.make(host: "hera", sessionId: "x; reboot") == "agent-deck session attach 'x; reboot'")
        #expect(AttachCommand.make(host: "hera", sessionId: "it's") == #"agent-deck session attach 'it'\''s'"#)
        #expect(AttachCommand.make(host: "hera", sessionId: "`id`") == "agent-deck session attach '`id`'")
        #expect(AttachCommand.make(host: "hera", sessionId: "a\nb") == "agent-deck session attach 'a\nb'")
        // On another host, the id twice.
        #expect(AttachCommand.make(host: "clio", sessionId: "x; reboot") == #"ssh -t clio agent-deck session attach ''\''x; reboot'\'''"#)
        #expect(AttachCommand.make(host: "clio", sessionId: "it's") == #"ssh -t clio agent-deck session attach ''\''it'\''\'\'''\''s'\'''"#)
        #expect(AttachCommand.make(host: "clio", sessionId: "`id`") == #"ssh -t clio agent-deck session attach ''\''`id`'\'''"#)
        #expect(AttachCommand.make(host: "clio", sessionId: "a\nb") == "ssh -t clio agent-deck session attach ''\\''a\nb'\\'''")
        #expect(AttachCommand.make(host: "clio", sessionId: "") == #"ssh -t clio agent-deck session attach ''\'''\'''"#)
        // The host once.
        #expect(AttachCommand.make(host: "my box; reboot", sessionId: "48d63b54-1793914207") == "ssh -t 'my box; reboot' agent-deck session attach 48d63b54-1793914207")
        #expect(AttachCommand.make(host: "$(id)", sessionId: "48d63b54-1793914207") == "ssh -t '$(id)' agent-deck session attach 48d63b54-1793914207")
        #expect(AttachCommand.make(host: "it's", sessionId: "48d63b54-1793914207") == #"ssh -t 'it'\''s' agent-deck session attach 48d63b54-1793914207"#)
        #expect(AttachCommand.make(host: "", sessionId: "48d63b54-1793914207") == "ssh -t '' agent-deck session attach 48d63b54-1793914207")
        // Characters that are plain stay bare, whatever their case, in an id as in a host.
        #expect(AttachCommand.make(host: "Andoria_08.lan", sessionId: "AB-12.3_4") == "ssh -t Andoria_08.lan agent-deck session attach AB-12.3_4")
        #expect(AttachCommand.make(host: "hera", sessionId: "AB-12.3_4") == "agent-deck session attach AB-12.3_4")
    }

    /// Every printable ASCII character but a letter, a digit, `.`, `_` and `-` takes the word it stands in into single quotes, alone
    /// in a host or in an id, and so does a character beyond ASCII; no character of the plain set does. An id on another host is
    /// quoted a second time, whole.
    @Test func everyOtherCharacterQuotesTheWordItStandsIn() {
        let plain = Set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-")
        let attach = "agent-deck session attach"
        /// `text` in single quotes, each `'` in it closed, written as `\'` and opened again.
        func quoted(_ text: String) -> String {
            "'" + text.unicodeScalars.map { $0 == "'" ? #"'\''"# : String($0) }.joined() + "'"
        }
        for code in 0x20...0x7E {
            let c = Character(Unicode.Scalar(UInt8(code)))
            let word = "a\(c)b"
            let once = plain.contains(c) ? word : quoted(word)
            let twice = plain.contains(c) ? word : quoted(quoted(word))
            #expect(AttachCommand.make(host: word, sessionId: "48d63b54-1793914207") == "ssh -t \(once) \(attach) 48d63b54-1793914207", "host \(word)")
            #expect(AttachCommand.make(host: "hera", sessionId: word) == "\(attach) \(once)", "id \(word) on hera")
            #expect(AttachCommand.make(host: "clio", sessionId: word) == "ssh -t clio \(attach) \(twice)", "id \(word) on another host")
        }
        #expect(AttachCommand.make(host: "café", sessionId: "日本") == "ssh -t 'café' agent-deck session attach ''\\''日本'\\'''")
    }

    /// A `'` followed by a combining mark is one Character to Swift, which a search by Character, or by `replacingOccurrences`,
    /// does not find. A quote left as it stands would end the quoting and let the rest of the value out, so each `'` is found by
    /// its scalar, in a host and in an id.
    @Test func aQuoteBeforeACombiningMarkIsQuotedToo() {
        let tricky = "a'\u{301}; injected; echo '"
        #expect(AttachCommand.make(host: "hera", sessionId: tricky) == "agent-deck session attach 'a'\\''\u{301}; injected; echo '\\'''")
        #expect(AttachCommand.make(host: "clio", sessionId: tricky) == "ssh -t clio agent-deck session attach ''\\''a'\\''\\'\\'''\\''\u{301}; injected; echo '\\''\\'\\'''\\'''\\'''")
        #expect(AttachCommand.make(host: tricky, sessionId: "48d63b54-1793914207") == "ssh -t 'a'\\''\u{301}; injected; echo '\\''' agent-deck session attach 48d63b54-1793914207")
    }

    /// ssh reads a word that begins with `-` before the destination as an option, quoted or not, since John's shell takes the quotes
    /// off first. A host that begins with one follows `--`, which ends ssh's options; a host with a `-` anywhere else does not.
    @Test func aHostThatBeginsWithADashFollowsTwoDashes() {
        let id = "48d63b54-1793914207"
        #expect(AttachCommand.make(host: "-v", sessionId: id) == "ssh -t -- -v agent-deck session attach \(id)")
        #expect(AttachCommand.make(host: "-oProxyCommand=id", sessionId: id) == "ssh -t -- '-oProxyCommand=id' agent-deck session attach \(id)")
        #expect(AttachCommand.make(host: "-", sessionId: id) == "ssh -t -- - agent-deck session attach \(id)")
        #expect(AttachCommand.make(host: "--", sessionId: id) == "ssh -t -- -- agent-deck session attach \(id)")
        // It is the first scalar that counts, not the first Character: a `-` and a combining mark make one Character that is not "-".
        #expect(AttachCommand.make(host: "-\u{301}x", sessionId: id) == "ssh -t -- '-\u{301}x' agent-deck session attach \(id)")
        // A host that begins with anything else, a space included, is no option, and nor is one with a `-` later on.
        #expect(AttachCommand.make(host: " -v", sessionId: id) == "ssh -t ' -v' agent-deck session attach \(id)")
        #expect(AttachCommand.make(host: "a-", sessionId: id) == "ssh -t a- agent-deck session attach \(id)")
        #expect(AttachCommand.make(host: "andoria-08", sessionId: id) == "ssh -t andoria-08 agent-deck session attach \(id)")
    }

    #if os(macOS)
    /// What the shells make of the quoting, which no expectation above can show: real shells read the lines (AttachTerminal). On
    /// hera John's shell is the only one, and agent-deck is started with the id as its one argument, whatever the id holds, and
    /// nothing else runs.
    @Test(arguments: AttachTerminal.shells)
    nonisolated func aSessionOnHeraHandsAgentDeckItsIdWhole(shell: AttachTerminal.Shell) async throws {
        let lines = AttachTerminal.ids.map { AttachCommand.make(host: "hera", sessionId: $0) }
        let outcomes = try await AttachTerminal.paste(lines, into: shell)
        for (id, (line, outcome)) in zip(AttachTerminal.ids, zip(lines, outcomes)) {
            #expect(outcome.arguments == ["session", "attach", id], "id \(id.debugDescription), line \(line.debugDescription): \(outcome)")
            #expect(!outcome.injectedRan, "id \(id.debugDescription), line \(line.debugDescription): \(outcome)")
        }
    }

    /// On another host John's shell reads the line, ssh passes the words after the host on to a second shell, joined with spaces,
    /// and that shell reads them again: the id still reaches agent-deck as one argument, as it was, nothing else runs, and ssh takes
    /// the host for its destination.
    @Test(arguments: AttachTerminal.shells)
    nonisolated func aSessionOnAnotherHostHandsAgentDeckItsIdWholeThroughTwoShells(shell: AttachTerminal.Shell) async throws {
        let lines = AttachTerminal.ids.map { AttachCommand.make(host: "clio", sessionId: $0) }
        let outcomes = try await AttachTerminal.paste(lines, into: shell)
        for (id, (line, outcome)) in zip(AttachTerminal.ids, zip(lines, outcomes)) {
            #expect(outcome.arguments == ["session", "attach", id], "id \(id.debugDescription), line \(line.debugDescription): \(outcome)")
            #expect(!outcome.injectedRan, "id \(id.debugDescription), line \(line.debugDescription): \(outcome)")
            #expect(outcome.destination == "clio", "id \(id.debugDescription), line \(line.debugDescription): \(outcome)")
        }
    }

    /// The host is what ssh takes for its destination, whatever it holds, a host that begins with `-` included, and the id
    /// still reaches agent-deck whole.
    @Test(arguments: AttachTerminal.shells)
    nonisolated func aHostReachesSshAsItsDestinationWhateverItHolds(shell: AttachTerminal.Shell) async throws {
        let id = "48d63b54-1793914207"
        let lines = AttachTerminal.hosts.map { AttachCommand.make(host: $0, sessionId: id) }
        let outcomes = try await AttachTerminal.paste(lines, into: shell)
        for (host, (line, outcome)) in zip(AttachTerminal.hosts, zip(lines, outcomes)) {
            #expect(outcome.destination == host, "host \(host.debugDescription), line \(line.debugDescription): \(outcome)")
            #expect(outcome.arguments == ["session", "attach", id], "host \(host.debugDescription), line \(line.debugDescription): \(outcome)")
            #expect(!outcome.injectedRan, "host \(host.debugDescription), line \(line.debugDescription): \(outcome)")
        }
    }
    #endif

    // MARK: The pane's pace (C3.2, §6.9)

    /// A new model has nothing. The pane is read at once and again after each 2 s, every read is a signed GET of the session's
    /// pane with no body, and the text and time shown are those of the last read.
    @Test func thePaneIsReadAtOnceAndThenEveryTwoSeconds() async {
        let t = ScriptedTransport()
        t.on("GET", Self.panePath, status: 200, json: pane("one", at: "2026-11-07T22:20:05.000Z"))
        t.on("GET", Self.panePath, status: 200, json: pane("two", at: "2026-11-07T22:20:07.000Z"))
        t.on("GET", Self.panePath, status: 200, json: pane("three", at: "2026-11-07T22:20:09.000Z"))
        let (m, waits) = paneModel(t, stopAfter: 3)
        #expect(m.text == nil && m.capturedAt == nil && m.line == nil)
        await m.run()
        #expect(m.text == "three" && m.capturedAt == WireTime(string: "2026-11-07T22:20:09.000Z") && m.line == nil)
        // The first read goes before the first wait, and each wait follows a read.
        #expect(waits.all == (1...3).map { Waits.Wait(duration: .seconds(2), requestsSent: $0) })
        #expect(t.sent.map(\.request.path) == Array(repeating: Self.panePath, count: 3))
        #expect(t.sent.allSatisfy { $0.request.method == "GET" && $0.request.query == "" && $0.request.body.isEmpty })
        #expect(t.sent.allSatisfy { keyId($0.request) == "7c1e2b9a40d3.sig" })
    }

    /// The pane's text is shown as hera sent it (C0.4): spaces, tabs, blank lines, a trailing LF and Markdown's own characters
    /// stay as they are.
    @Test func thePaneTextIsKeptAsSent() async {
        let text = "  $ make test\t(ok)\n\n*not bold* [a](b) `code` \\ \" é → 日本  \n"
        let t = ScriptedTransport()
        t.on("GET", Self.panePath, status: 200, json: pane(text))
        let (m, _) = paneModel(t)
        await m.run()
        #expect(m.text == text)
    }

    /// A refusal other than 429 shows hera's reason as it stands and leaves the last text and its time where they were; the
    /// next read that works takes the line away and replaces the text. Each wait stays 2 s.
    @Test func aRefusalKeepsTheLastTextAndShowsItsReasonUntilAReadWorks() async {
        let t = ScriptedTransport()
        t.on("GET", Self.panePath, status: 200, json: pane("A", at: "2026-11-07T22:20:05.000Z"))
        t.on("GET", Self.panePath, status: 503, json: refusal("host_unreachable", "andoria-08 unreachable: answer when it is back."))
        t.on("GET", Self.panePath, status: 404, json: refusal("not_found", "Item not found."))
        t.on("GET", Self.panePath, status: 200, json: pane("B", at: "2026-11-07T22:20:11.000Z"))
        let (m, waits) = paneModel(t)
        await m.run()
        #expect(m.text == "A" && m.line == nil)
        await m.run()
        #expect(m.text == "A" && m.line == "andoria-08 unreachable: answer when it is back.")
        #expect(m.capturedAt == WireTime(string: "2026-11-07T22:20:05.000Z"))
        await m.run()
        #expect(m.text == "A" && m.line == "Item not found.")
        await m.run()
        #expect(m.text == "B" && m.line == nil && m.capturedAt == WireTime(string: "2026-11-07T22:20:11.000Z"))
        #expect(waits.durations == Array(repeating: .seconds(2), count: 4))
    }

    /// A 429 is hera pacing the reads (C3.2): the next read waits `retry_after_s`, or 1 s without it, and never less than 1 s.
    /// It changes neither the text nor the line, the line of an earlier failure included.
    @Test func aRateLimitWaitsForRetryAfterAndChangesNothingShown() async {
        let t = ScriptedTransport()
        let limited = { (retryAfter: Int?) in refusal("rate_limited", "Too many requests: wait \(retryAfter ?? 1) s.", retryAfter: retryAfter) }
        t.on("GET", Self.panePath, status: 200, json: pane("A"))
        t.on("GET", Self.panePath, status: 429, json: limited(7))
        t.on("GET", Self.panePath, status: 429, json: limited(nil))
        t.on("GET", Self.panePath, status: 429, json: limited(0))
        t.on("GET", Self.panePath, status: 429, json: "slow down")
        t.on("GET", Self.panePath, status: 503, json: refusal("host_unreachable", "andoria-08 unreachable: answer when it is back."))
        t.on("GET", Self.panePath, status: 429, json: limited(3))
        let (m, waits) = paneModel(t)
        for _ in 0..<5 {
            await m.run()
            #expect(m.text == "A" && m.line == nil)
        }
        await m.run()
        let line = "andoria-08 unreachable: answer when it is back."
        #expect(m.text == "A" && m.line == line)
        await m.run()
        #expect(m.text == "A" && m.line == line)
        #expect(waits.durations == [.seconds(2), .seconds(7), .seconds(1), .seconds(1), .seconds(1), .seconds(2), .seconds(3)])
    }

    /// A read that no listener answers shows the offline line and keeps the text; the next read that works clears it. The line
    /// has no time, since the model does not know when the device last heard hera.
    @Test func aReadNoListenerAnswersShowsTheOfflineLine() async {
        let t = ScriptedTransport()
        t.on("GET", Self.panePath, status: 200, json: pane("A"))
        t.on("GET", Self.panePath, status: 200, json: pane("B"))
        let (m, _) = paneModel(t)
        await m.run()
        t.fail(.lan, with: .notConnected)
        t.fail(.wg, with: .notConnected)
        await m.run()
        #expect(m.text == "A" && m.line == Self.offline && m.line == Lines.offline(lastSynced: nil))
        await m.run()
        #expect(m.text == "B" && m.line == nil)
    }

    /// A 2xx that is not a pane is no answer that could be read: the offline line, and the text stays.
    @Test func aPaneThatCannotBeReadShowsTheOfflineLine() async {
        let t = ScriptedTransport()
        t.on("GET", Self.panePath, status: 200, json: pane("A"))
        t.on("GET", Self.panePath, status: 200, json: #"{"session_id": "x", "text": null}"#)
        let (m, _) = paneModel(t)
        await m.run()
        await m.run()
        #expect(m.text == "A" && m.line == Self.offline)
    }

    // MARK: Forgetting the pane (C1.6, §13.13, PP-18)

    /// `forgetText()` drops the text and its time. The line stays: it holds no text of the pane's.
    @Test func forgettingDropsTheTextAndItsTime() async {
        let t = ScriptedTransport()
        t.on("GET", Self.panePath, status: 200, json: pane("secret"))
        t.on("GET", Self.panePath, status: 503, json: refusal("host_unreachable", "andoria-08 unreachable: answer when it is back."))
        let (m, _) = paneModel(t)
        await m.run()
        await m.run()
        #expect(m.text == "secret" && m.capturedAt != nil)
        m.forgetText()
        #expect(m.text == nil && m.capturedAt == nil && m.line == "andoria-08 unreachable: answer when it is back.")
    }

    /// A run that is waiting when `forgetText()` comes ends there, with no read after it: nothing brings the text back while the
    /// app is away.
    @Test func forgettingWhileAWaitEndsTheRun() async {
        let t = ScriptedTransport()
        t.on("GET", Self.panePath, status: 200, json: pane("first"))
        t.on("GET", Self.panePath, status: 200, json: pane("never read"))
        let holder = Holder(), waits = Waits()
        let m = PaneModel(
            client: client(t), sessionId: Self.session,
            sleep: sleeper(waits, sent: { t.sent.count }, stopAfter: 5, onWait: { await holder.model?.forgetText() }))
        holder.model = m
        await m.run()
        #expect(m.text == nil && m.capturedAt == nil)
        #expect(waits.all == [Waits.Wait(duration: .seconds(2), requestsSent: 1)] && t.sent.count == 1)
    }

    /// The view runs the pane again when the app returns: a new run reads at once and fills the text again.
    @Test func aNewRunReadsAgainAfterForgetting() async {
        let t = ScriptedTransport()
        t.on("GET", Self.panePath, status: 200, json: pane("first"))
        t.on("GET", Self.panePath, status: 200, json: pane("again", at: "2026-11-07T22:20:09.000Z"))
        let (m, _) = paneModel(t)
        await m.run()
        m.forgetText()
        #expect(m.text == nil)
        await m.run()
        #expect(m.text == "again" && m.capturedAt == WireTime(string: "2026-11-07T22:20:09.000Z") && t.sent.count == 2)
    }

    /// A read that is on its way when `forgetText()` comes is dropped when it arrives, and the run ends without waiting.
    @Test func aReadOnItsWayWhenTheTextIsForgottenIsDropped() async throws {
        let t = ScriptedTransport()
        t.on("GET", Self.panePath, status: 200, json: pane("late"))
        let gate = t.gate("GET", Self.panePath)
        let (m, waits) = paneModel(t, stopAfter: 9)
        let run = Task { await m.run() }
        try await gate.arrived()
        m.forgetText()
        gate.open()
        await run.value
        #expect(m.text == nil && m.capturedAt == nil && m.line == nil)
        #expect(waits.all.isEmpty && t.sent.count == 1)
    }

    /// A newer run takes over from an older one: the older run's reply, which comes last, does not replace the newer's, and the
    /// older run ends without waiting, so that two runs never keep reading.
    @Test func aNewerRunTakesOverFromAnOlderOne() async throws {
        let t = ScriptedTransport()
        t.on("GET", Self.panePath, status: 200, json: pane("new", at: "2026-11-07T22:20:09.000Z"))
        t.on("GET", Self.panePath, status: 200, json: pane("old", at: "2026-11-07T22:20:05.000Z"))
        let gate = t.gate("GET", Self.panePath)
        let (m, waits) = paneModel(t)
        let older = Task { await m.run() }
        try await gate.arrived()
        await m.run()
        #expect(m.text == "new")
        gate.open()
        await older.value
        #expect(m.text == "new" && m.capturedAt == WireTime(string: "2026-11-07T22:20:09.000Z"))
        #expect(waits.all.count == 1 && t.sent.count == 2)
    }

    /// A run ends when its task is cancelled, as `SyncEngine.runLive` does: a reply that comes after changes nothing, and no
    /// wait or read follows.
    @Test func aCancelledRunChangesNothingAndReadsNoMore() async throws {
        let t = ScriptedTransport()
        t.on("GET", Self.panePath, status: 200, json: pane("late"))
        let gate = t.gate("GET", Self.panePath)
        let (m, waits) = paneModel(t, stopAfter: 9)
        let run = Task { await m.run() }
        try await gate.arrived()
        run.cancel()
        gate.open()
        await run.value
        #expect(m.text == nil && m.line == nil && waits.all.isEmpty && t.sent.count == 1)
    }

    /// A run whose task is cancelled before it starts reads nothing. The task waits for the main actor, which this test holds
    /// until it awaits the task, so that the cancellation comes first.
    @Test func aRunCancelledBeforeItStartsReadsNothing() async {
        let t = ScriptedTransport()
        t.on("GET", Self.panePath, status: 200, json: pane("never"))
        let (m, waits) = paneModel(t, stopAfter: 9)
        let run = Task { await m.run() }
        run.cancel()
        await run.value
        #expect(m.text == nil && m.line == nil && waits.all.isEmpty && t.sent.isEmpty)
    }

    // MARK: The pane through the fake gateway

    /// `pane.json` as `FakeGateway` captures it now: the fixture's text, as the session's pane, at the clock's time.
    @Test func theFakeGatewayServesItsPane() async {
        let fake = FakeGateway(now: { Self.now })
        let m = PaneModel(client: client(fake), sessionId: "48d63b54-1793914207", sleep: sleeper(Waits(), sent: { fake.requests.count }))
        await m.run()
        #expect(m.text == "$ make test\nok  42 tests" && m.capturedAt == WireTime(string: "2026-11-07T22:20:05.000Z") && m.line == nil)
        #expect(fake.requests.map(\.path) == ["/v1/sessions/48d63b54-1793914207/pane"])
    }

    // MARK: The conductors (§7.8, CC-22, C3.4)

    /// The fleet's conductors come in its order, each whole: each with a session names its chat, `chat:<session>`, as hera's
    /// `_conductor` does (M25).
    @Test func theFleetsConductorsAreListedWhole() async {
        let fake = FakeGateway(now: { Self.now })
        let m = ConductorsModel(client: client(fake))
        #expect(m.conductors.isEmpty && m.line == nil)
        await m.load()
        #expect(m.line == nil)
        #expect(m.conductors == [
            Conductor(name: "director", role: "director", sessionId: Self.director, title: "director", host: "hera", topic: nil,
                      textVersion: nil, answersEnabled: false, running: true, chatId: "chat:\(Self.director)"),
            Conductor(name: "nix-steward", role: "steward", sessionId: "5e6f7a8b-1794003600", title: "nix-steward", host: "hera",
                      topic: "nix-config", textVersion: nil, answersEnabled: false, running: true,
                      chatId: "chat:5e6f7a8b-1794003600"),
        ])
        #expect(fake.requests.map(\.path) == ["/v1/fleet"] && fake.requests.map(\.method) == ["GET"])
    }

    /// A load replaces the list rather than adding to it; one that fails leaves the list and shows its reason, or the offline
    /// line; the next one that works takes the line away.
    @Test func aFailedLoadLeavesTheListAndShowsWhy() async {
        let t = ScriptedTransport()
        let one = conductor("director", role: "director", session: Self.director)
        let two = conductor("nix-steward", role: "steward", session: "5e6f7a8b-1794003600", topic: "nix")
        t.on("GET", "/v1/fleet", status: 200, json: fleet([one, two]))
        t.on("GET", "/v1/fleet", status: 500, json: refusal("internal", "Gateway error: nothing sent."))
        t.on("GET", "/v1/fleet", status: 200, json: fleet([one]))
        let m = ConductorsModel(client: client(t))
        await m.load()
        #expect(m.conductors.map(\.name) == ["director", "nix-steward"] && m.line == nil)
        await m.load()
        #expect(m.conductors.map(\.name) == ["director", "nix-steward"] && m.line == "Gateway error: nothing sent.")
        t.fail(.lan, with: .notConnected)
        t.fail(.wg, with: .notConnected)
        await m.load()
        #expect(m.conductors.map(\.name) == ["director", "nix-steward"] && m.line == Self.offline)
        await m.load()
        #expect(m.conductors.map(\.name) == ["director"] && m.line == nil)
    }

    /// Opening a chat always asks hera (ruling F1): the fleet's `chat_id`, set or not, never skips the call. The call is
    /// `POST /v1/chats` with the session alone, signed with `sig` and not held (C3.4): no `hold_ms`. The id that comes back is
    /// the one hera answers with, as it stands, whether the chat was created or already there.
    @Test func openingAChatAlwaysAsksHera() async {
        let chat = "chat:\(Self.director)"
        let t = ScriptedTransport()
        t.on("POST", "/v1/chats", status: 200, json: #"{"chat_id": "\#(chat)", "created": false}"#)
        t.on("POST", "/v1/chats", status: 200, json: #"{"chat_id": "chat:ffffffff-1790000000", "created": true}"#)
        let m = ConductorsModel(client: client(t))
        let known = conductor("director", role: "director", session: Self.director, chat: chat)
        let unknown = conductor("director", role: "director", session: Self.director, chat: nil)
        #expect(await m.openChat(known) == chat)
        #expect(await m.openChat(unknown) == "chat:ffffffff-1790000000")
        #expect(t.sent.count == 2)
        #expect(t.sent.map(\.request.method) == ["POST", "POST"] && t.sent.map(\.request.path) == ["/v1/chats", "/v1/chats"])
        #expect(t.sent.map { body($0.request) } == Array(repeating: #"{"session":"\#(Self.director)"}"#, count: 2))
        #expect(t.sent.allSatisfy { keyId($0.request) == "7c1e2b9a40d3.sig" })
        #expect(m.line == nil)
    }

    /// The fake gateway opens the director's and a steward's chat, and the same chat again: the id is `chat:` and the session.
    @Test func theFakeGatewayOpensTheDirectorsAndAStewardsChat() async throws {
        let fake = FakeGateway(now: { Self.now })
        let m = ConductorsModel(client: client(fake))
        await m.load()
        let director = try #require(m.conductors.first { $0.name == "director" })
        let steward = try #require(m.conductors.first { $0.name == "nix-steward" })
        #expect(await m.openChat(director) == "chat:\(Self.director)")
        #expect(await m.openChat(director) == "chat:\(Self.director)")
        #expect(await m.openChat(steward) == "chat:5e6f7a8b-1794003600")
        let opens = fake.requests.filter { $0.method == "POST" && $0.path == "/v1/chats" }
        #expect(opens.count == 3 && m.line == nil)
    }

    /// A chat that cannot be opened gives `nil` and the reason hera gave, as it stands, or the offline line; a chat that opens
    /// takes the line away.
    @Test func aChatThatCannotBeOpenedShowsWhy() async {
        let t = ScriptedTransport()
        let chat = "chat:\(Self.director)"
        t.on("POST", "/v1/chats", status: 422, json: refusal("chat_unavailable", "Chat with this session in the pane for now."))
        t.on("POST", "/v1/chats", status: 200, json: #"{"chat_id": "\#(chat)", "created": false}"#)
        let m = ConductorsModel(client: client(t))
        let director = conductor("director", role: "director", session: Self.director)
        #expect(await m.openChat(director) == nil)
        #expect(m.line == "Chat with this session in the pane for now.")
        t.fail(.lan, with: .notConnected)
        t.fail(.wg, with: .notConnected)
        #expect(await m.openChat(director) == nil)
        #expect(m.line == Self.offline)
        #expect(await m.openChat(director) == chat)
        #expect(m.line == nil)
    }

    /// A conductor the fleet lists with no session has no chat to open: nothing is sent, and C11.1's `chat_unavailable` line
    /// says so.
    @Test func aConductorWithNoSessionHasNoChatToOpen() async {
        let t = ScriptedTransport()
        let m = ConductorsModel(client: client(t))
        #expect(await m.openChat(conductor("ghost-steward", role: "steward", session: nil, chat: "chat:0a1b2c3d-1794000000")) == nil)
        #expect(m.line == "Chat with this session in the pane for now." && m.line == Lines.chatUnavailable)
        #expect(t.sent.isEmpty)
    }

    // MARK: The reviews (§12.1, §14.3, C3.2, C3.5)

    /// A commit outside the reviewed paths, which the reviews list no commit for: the repository's HEAD as hera serves it.
    nonisolated static let outside = "9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d"

    func routerReply(
        truncated: Bool = false, head: String = SideModelsContractTests.newest, approved: String? = SideModelsContractTests.older,
        altered: Bool = false, commits: Bool = true
    ) -> String {
        let listed = commits ? #"""
            {"commit": "\#(Self.newest)", "subject": "fix(discord): route contextual prose questions into source discussions", "at": "2026-11-07T21:00:00.000Z"},
            {"commit": "4a5b6c7d8e9f0a1b2c3d4e5f60718293a4b5c6d7", "subject": "feat(router): add a second binding", "at": "2026-11-07T20:30:00.000Z"}
            """# : ""
        return #"""
        {"approved": \#(approved.map { #"{"commit": "\#($0)", "approved_at": "2026-11-07T20:00:00.000Z", "approved_by": "terminal"}"# } ?? "null"),
         "head": "\#(head)",
         "commits": [\#(listed)],
         "files": [
           {"path": "director/direct_threads.py", "approved_sha256": "\#(String(repeating: "a", count: 64))", "head_sha256": "\#(String(repeating: "b", count: 64))",
            "diff": "--- a/director/direct_threads.py\n+++ b/director/direct_threads.py\n@@ -1 +1 @@\n-x = 1\n+x = 2\n", "diff_truncated": false, "diff_altered": false},
           {"path": "director/discord_qna.py", "approved_sha256": "\#(String(repeating: "c", count: 64))", "head_sha256": "\#(String(repeating: "d", count: 64))",
            "diff": "  kept as sent\t \n", "diff_truncated": \#(truncated), "diff_altered": \#(altered)}],
         "drift": {"files": false, "stores": false}}
        """#
    }

    func buildsReply(diff: String?, truncated: Bool, head: String = SideModelsContractTests.newest, altered: Bool = false) -> String {
        #"{"approved": {"commit": "\#(Self.older)", "approved_at": "2026-11-07T19:00:00.000Z", "approved_by": "terminal"}, "head": "\#(head)", "commits": [{"commit": "\#(Self.newest)", "subject": "app: note how to regenerate the project", "at": "2026-11-07T21:30:00.000Z"}, {"commit": "4a5b6c7d8e9f0a1b2c3d4e5f60718293a4b5c6d7", "subject": "app: add the pane view", "at": "2026-11-07T20:30:00.000Z"}], "diff": \#(diff.map(jsonString) ?? "null"), "diff_truncated": \#(truncated), "diff_altered": \#(altered)}"#
    }

    /// Before the first load there is nothing: no commit, no file, no diff, nothing cut or altered, no head, nothing to
    /// approve, no line.
    @Test func aReviewStartsEmpty() {
        for kind in [ReviewModel.Kind.router, .builds] {
            let m = ReviewModel(kind: kind, client: client(ScriptedTransport()))
            #expect(m.commits.isEmpty && m.files.isEmpty && m.diff == nil && !m.diffTruncated && m.line == nil)
            #expect(m.head == nil && m.approved == nil && !m.diffAltered && m.approvable == nil)
        }
    }

    /// The router's review lists the commits as hera gave them and the files with their diffs, hashes and flags, all as sent. It
    /// has no diff of its own, and nothing is cut at the model: each file says whether its diff is.
    @Test func theRouterReviewListsCommitsAndFiles() async {
        let t = ScriptedTransport()
        t.on("GET", "/v1/router", status: 200, json: routerReply(truncated: true))
        let m = ReviewModel(kind: .router, client: client(t))
        await m.load()
        #expect(m.commits == [
            CommitInfo(commit: Self.newest, subject: "fix(discord): route contextual prose questions into source discussions", at: WireTime(string: "2026-11-07T21:00:00.000Z")!),
            CommitInfo(commit: "4a5b6c7d8e9f0a1b2c3d4e5f60718293a4b5c6d7", subject: "feat(router): add a second binding", at: WireTime(string: "2026-11-07T20:30:00.000Z")!),
        ])
        #expect(m.files == [
            FileDiff(path: "director/direct_threads.py", approvedSha256: String(repeating: "a", count: 64), headSha256: String(repeating: "b", count: 64),
                     diff: "--- a/director/direct_threads.py\n+++ b/director/direct_threads.py\n@@ -1 +1 @@\n-x = 1\n+x = 2\n", diffTruncated: false),
            FileDiff(path: "director/discord_qna.py", approvedSha256: String(repeating: "c", count: 64), headSha256: String(repeating: "d", count: 64),
                     diff: "  kept as sent\t \n", diffTruncated: true),
        ])
        #expect(m.diff == nil && !m.diffTruncated && m.line == nil)
        #expect(m.head == Self.newest && m.approved == Self.older && !m.diffAltered && m.approvable == Self.newest)
        #expect(t.sent.map(\.request.path) == ["/v1/router"] && t.sent.map(\.request.method) == ["GET"])
        #expect(t.sent.allSatisfy { keyId($0.request) == "7c1e2b9a40d3.sig" })
    }

    /// The builds' review lists the commits and the one diff, which it says hera cut when it did; it has no files.
    @Test func theBuildsReviewListsCommitsAndOneDiff() async {
        let diff = "diff --git a/app/README.md b/app/README.md\n+Run it.\n  \n"
        let t = ScriptedTransport()
        t.on("GET", "/v1/builds", status: 200, json: buildsReply(diff: diff, truncated: true))
        let m = ReviewModel(kind: .builds, client: client(t))
        await m.load()
        #expect(m.commits == [
            CommitInfo(commit: Self.newest, subject: "app: note how to regenerate the project", at: WireTime(string: "2026-11-07T21:30:00.000Z")!),
            CommitInfo(commit: "4a5b6c7d8e9f0a1b2c3d4e5f60718293a4b5c6d7", subject: "app: add the pane view", at: WireTime(string: "2026-11-07T20:30:00.000Z")!),
        ])
        #expect(m.diff == diff && m.diffTruncated && m.files.isEmpty && m.line == nil)
        #expect(m.head == Self.newest && m.approved == Self.older && !m.diffAltered && m.approvable == Self.newest)
        #expect(t.sent.map(\.request.path) == ["/v1/builds"])
        t.on("GET", "/v1/builds", status: 200, json: buildsReply(diff: nil, truncated: false))
        await m.load()
        #expect(m.diff == nil && !m.diffTruncated && m.commits.count == 2)
    }

    /// A load replaces what was listed; one that fails leaves it and shows the reason, or the offline line; one that works
    /// takes the line away.
    @Test func aFailedLoadLeavesTheReviewAndShowsWhy() async {
        let t = ScriptedTransport()
        t.on("GET", "/v1/router", status: 200, json: routerReply())
        t.on("GET", "/v1/router", status: 401, json: refusal("signature_stale", "Request refused: this device's clock is off by more than a minute."))
        t.on("GET", "/v1/router", status: 200, json: #"{"approved": null, "head": null, "commits": [], "files": [], "drift": {"files": false, "stores": false}}"#)
        let m = ReviewModel(kind: .router, client: client(t))
        await m.load()
        #expect(m.commits.count == 2 && m.files.count == 2 && m.line == nil)
        await m.load()
        #expect(m.commits.count == 2 && m.files.count == 2 && m.line == "Request refused: this device's clock is off by more than a minute.")
        #expect(m.approvable == Self.newest)
        t.fail(.lan, with: .notConnected)
        t.fail(.wg, with: .notConnected)
        await m.load()
        #expect(m.commits.count == 2 && m.line == Self.offline)
        await m.load()
        #expect(m.commits.isEmpty && m.files.isEmpty && m.diff == nil && !m.diffTruncated && m.line == nil)
        #expect(m.head == nil && m.approved == nil && m.approvable == nil)
    }

    /// The phone approves the review's head and nothing else (C3.5; F5, F6, F15, F20): a head outside the reviewed paths, which
    /// no listed commit is, is the one offered, and still is when the review lists no commit at all, since approving it is
    /// what clears the review. Nothing is offered before the first approval, which is the terminal's, nor once the head is the
    /// approved commit.
    @Test func theHeadIsWhatThePhoneApprovesNotTheNewestListedCommit() async {
        let t = ScriptedTransport()
        t.on("GET", "/v1/router", status: 200, json: routerReply(head: Self.outside))
        t.on("GET", "/v1/router", status: 200, json: routerReply(head: Self.outside, commits: false))
        t.on("GET", "/v1/router", status: 200, json: routerReply(head: Self.outside, approved: nil, commits: false))
        t.on("GET", "/v1/router", status: 200, json: routerReply(head: Self.older, commits: false))
        let m = ReviewModel(kind: .router, client: client(t))
        await m.load()
        #expect(m.commits.first?.commit == Self.newest && m.approvable == Self.outside)
        await m.load()
        #expect(m.commits.isEmpty && m.approvable == Self.outside)
        await m.load()
        #expect(m.approved == nil && m.approvable == nil)
        await m.load()
        #expect(m.head == m.approved && m.approvable == nil)
        // Nothing to approve: nothing is sent.
        #expect(await !m.approve(Self.older))
        #expect(t.sent.map(\.request.method) == ["GET", "GET", "GET", "GET"])
    }

    /// A router file one side lacks, an optional copy file HEAD adds or drops, comes with `null` for that side's hash
    /// (C3.2), and changes nothing of what the phone may approve: the review lists it with its diff as hera sent it, the
    /// head is offered and its approval goes, as with any file; and while such a file's diff is altered nothing is offered,
    /// as with any file.
    @Test func aFileOneSideLacksIsListedAndApprovedAsAnyOther() async {
        func reply(altered: Bool) -> String {
            #"""
            {"approved": {"commit": "\#(Self.older)", "approved_at": "2026-11-07T20:00:00.000Z", "approved_by": "terminal"},
             "head": "\#(Self.newest)", "commits": [],
             "files": [
               {"path": "director/command_judge.py", "approved_sha256": null, "head_sha256": "\#(String(repeating: "b", count: 64))",
                "diff": "--- /dev/null\n+++ b/director/command_judge.py\n@@ -0,0 +1 @@\n+x = 1\n", "diff_truncated": false, "diff_altered": \#(altered)},
               {"path": "director/turn_reader.py", "approved_sha256": "\#(String(repeating: "c", count: 64))", "head_sha256": null,
                "diff": "--- a/director/turn_reader.py\n+++ /dev/null\n@@ -1 +0,0 @@\n-x = 1\n", "diff_truncated": false, "diff_altered": false}],
             "drift": {"files": false, "stores": false}}
            """#
        }
        let t = ScriptedTransport()
        t.on("GET", "/v1/router", status: 200, json: reply(altered: false))
        t.on("POST", "/v1/router/approve", status: 200, json: approvedReply(Self.newest))
        t.on("GET", "/v1/router", status: 200, json: reply(altered: true))
        let m = ReviewModel(kind: .router, client: client(t))
        await m.load()
        #expect(m.files == [
            FileDiff(path: "director/command_judge.py", approvedSha256: nil, headSha256: String(repeating: "b", count: 64),
                     diff: "--- /dev/null\n+++ b/director/command_judge.py\n@@ -0,0 +1 @@\n+x = 1\n", diffTruncated: false),
            FileDiff(path: "director/turn_reader.py", approvedSha256: String(repeating: "c", count: 64), headSha256: nil,
                     diff: "--- a/director/turn_reader.py\n+++ /dev/null\n@@ -1 +0,0 @@\n-x = 1\n", diffTruncated: false),
        ])
        #expect(m.line == nil && !m.diffAltered && m.approvable == Self.newest)
        #expect(await m.approve(Self.newest))
        #expect(t.sent.map(\.request.path) == ["/v1/router", "/v1/router/approve", "/v1/router"])
        // Read again with the added file's diff altered: nothing is offered, and nothing more is sent.
        #expect(m.files.count == 2 && m.diffAltered && m.approvable == nil && m.line == nil)
        #expect(await !m.approve(Self.newest) && t.sent.count == 3)
    }

    /// While a diff of the review is altered, nothing is offered to approve: any one router file's, or the builds' diff. Only
    /// hera's terminal approves it, as `Lines.reviewAltered` says in Approve's place.
    @Test func anAlteredReviewOffersNothingToApprove() async {
        let t = ScriptedTransport()
        t.on("GET", "/v1/router", status: 200, json: routerReply(altered: true))
        t.on("GET", "/v1/builds", status: 200, json: buildsReply(diff: "+x", truncated: false, altered: true))
        let router = ReviewModel(kind: .router, client: client(t)), builds = ReviewModel(kind: .builds, client: client(t))
        await router.load()
        await builds.load()
        #expect(router.diffAltered && router.files.map(\.diffAltered) == [false, true] && router.approvable == nil)
        #expect(builds.diffAltered && builds.approvable == nil)
        #expect(await !router.approve(Self.newest))
        #expect(await !builds.approve(Self.newest))
        #expect(t.sent.count == 2)
        #expect(Lines.reviewAltered == "Masked or invisible content in the diff: approve it at hera's terminal.")
    }

    /// Each review goes to its own call and no other, and reads its review again after an approval.
    @Test func eachReviewReadsItsOwnCall() async {
        let t = ScriptedTransport()
        t.on("GET", "/v1/router", status: 200, json: routerReply())
        t.on("POST", "/v1/router/approve", status: 200, json: approvedReply(Self.newest))
        t.on("GET", "/v1/router", status: 200, json: routerReply(head: Self.newest, approved: Self.newest, commits: false))
        t.on("GET", "/v1/builds", status: 200, json: buildsReply(diff: "d", truncated: false))
        t.on("POST", "/v1/builds/approve", status: 200, json: approvedReply(Self.newest))
        let router = ReviewModel(kind: .router, client: client(t)), builds = ReviewModel(kind: .builds, client: client(t))
        await router.load()
        #expect(await router.approve(Self.newest))
        #expect(t.sent.map(\.request.path) == ["/v1/router", "/v1/router/approve", "/v1/router"])
        #expect(router.commits.isEmpty && router.approvable == nil && router.line == nil)
        await builds.load()
        #expect(await builds.approve(Self.newest))
        #expect(t.sent.map(\.request.path) == ["/v1/router", "/v1/router/approve", "/v1/router", "/v1/builds", "/v1/builds/approve", "/v1/builds"])
    }

    /// An approval is `POST` with the head alone, signed with `sig`, from John's unlocked phone (C3.5), and it asks no Face ID;
    /// the review is read again after it.
    @Test func approvingSendsTheHeadSignedWithSigAndReadsTheReviewAgain() async {
        let identity = FaceIDIdentity()
        let t = ScriptedTransport()
        t.on("GET", "/v1/router", status: 200, json: routerReply(head: Self.outside))
        t.on("POST", "/v1/router/approve", status: 200, json: approvedReply(Self.outside))
        t.on("GET", "/v1/router", status: 200, json: routerReply(head: Self.outside, approved: Self.outside, commits: false))
        let router = ReviewModel(kind: .router, client: client(t, identity: identity))
        await router.load()
        #expect(await router.approve(Self.outside))
        #expect(t.sent.map(\.request.method) == ["GET", "POST", "GET"])
        #expect(t.sent.map { body($0.request) } == ["", #"{"commit":"\#(Self.outside)"}"#, ""])
        #expect(t.sent.map { keyId($0.request) } == Array(repeating: "7c1e2b9a40d3.sig", count: 3))
        #expect(identity.log == ["sig", "sig", "sig"])
        #expect(router.commits.isEmpty && router.approved == Self.outside && router.approvable == nil && router.line == nil)
    }

    /// The head John confirmed goes only while it is still the one to approve: a review read again meanwhile with a new head
    /// sends nothing, so that John never approves a commit he was not asked about.
    @Test func onlyTheConfirmedHeadGoes() async {
        let t = ScriptedTransport()
        t.on("GET", "/v1/router", status: 200, json: routerReply(head: Self.outside))
        let m = ReviewModel(kind: .router, client: client(t))
        await m.load()
        #expect(await !m.approve(Self.newest))
        #expect(t.sent.count == 1 && m.approvable == Self.outside)
    }

    /// A refusal of an approval shows hera's reason as it stands and says no, and the review is read again at once, so that a
    /// stale review offers its new head (ruling on F5); an approval that works takes the line away.
    @Test func aRefusedApprovalShowsWhyAndReadsTheReviewAgain() async {
        let t = ScriptedTransport()
        t.on("GET", "/v1/router", status: 200, json: routerReply())
        t.on("POST", "/v1/router/approve", status: 409, json: refusal("review_stale", "The review changed: look again."))
        t.on("GET", "/v1/router", status: 200, json: routerReply(head: Self.outside))
        t.on("POST", "/v1/router/approve", status: 422, json: refusal("review_altered", "Masked or invisible content in the diff: approve it at hera's terminal."))
        t.on("GET", "/v1/router", status: 200, json: routerReply(head: Self.outside, altered: true))
        let m = ReviewModel(kind: .router, client: client(t))
        await m.load()
        #expect(await !m.approve(Self.newest) && m.line == "The review changed: look again.")
        #expect(m.approvable == Self.outside)
        #expect(await !m.approve(Self.outside) && m.line == "Masked or invisible content in the diff: approve it at hera's terminal.")
        #expect(m.diffAltered && m.approvable == nil)
        t.on("GET", "/v1/router", status: 200, json: routerReply())
        await m.load()
        t.on("POST", "/v1/router/approve", status: 409, json: refusal("already_approved", "Already approved."))
        t.on("GET", "/v1/router", status: 200, json: routerReply())
        #expect(await !m.approve(Self.newest) && m.line == "Already approved.")
        t.fail(.lan, with: .notConnected)
        t.fail(.wg, with: .notConnected)
        t.fail(.lan, with: .notConnected)
        t.fail(.wg, with: .notConnected)
        #expect(await !m.approve(Self.newest) && m.line == Self.offline && m.commits.count == 2)
        t.on("POST", "/v1/router/approve", status: 200, json: approvedReply(Self.newest))
        t.on("GET", "/v1/router", status: 200, json: routerReply(approved: Self.newest, commits: false))
        #expect(await m.approve(Self.newest) && m.line == nil && m.approvable == nil)
    }

    /// An approval hera took, whose 2xx body cannot be read, was taken all the same: it says yes and shows no line, the line
    /// of an approval before it gone (ruling on Task 28's taken acts, Task 30b; as the answer flow settles a 2xx it cannot
    /// read). Only a body that cannot be read after a 2xx counts so: a refusal still says no.
    @Test func anApprovalHeraTookWithABodyThatCannotBeReadSaysYes() async {
        let t = ScriptedTransport()
        t.on("GET", "/v1/router", status: 200, json: routerReply())
        t.on("POST", "/v1/router/approve", status: 409, json: refusal("already_approved", "Already approved."))
        t.on("GET", "/v1/router", status: 200, json: routerReply())
        t.on("POST", "/v1/router/approve", status: 200, json: "not json")
        t.on("GET", "/v1/router", status: 200, json: routerReply())
        t.on("GET", "/v1/builds", status: 200, json: buildsReply(diff: "+x", truncated: false))
        t.on("POST", "/v1/builds/approve", status: 200, json: #"{"commit": 7}"#)
        t.on("GET", "/v1/builds", status: 200, json: buildsReply(diff: "+x", truncated: false))
        let router = ReviewModel(kind: .router, client: client(t)), builds = ReviewModel(kind: .builds, client: client(t))
        await router.load()
        await builds.load()
        #expect(await !router.approve(Self.newest) && router.line == "Already approved.")
        #expect(await router.approve(Self.newest) && router.line == nil)
        #expect(await builds.approve(Self.newest) && builds.line == nil)
        #expect(t.sent.map(\.request.path).filter { $0.hasSuffix("approve") } == ["/v1/router/approve", "/v1/router/approve", "/v1/builds/approve"])
    }

    /// The fake gateway's two reviews: the router's head is a commit it does not list, which is what the phone approves, and
    /// the approval leaves nothing to review; the builds' diff is altered, so nothing is offered there (F22 point 1, M45).
    @Test func theFakeGatewayServesBothReviews() async throws {
        let fake = FakeGateway(now: { Self.now })
        let router = ReviewModel(kind: .router, client: client(fake)), builds = ReviewModel(kind: .builds, client: client(fake))
        await router.load()
        await builds.load()
        #expect(router.commits.map(\.subject) == ["fix(discord): route contextual prose questions into source discussions"])
        // Two optional copy files, each of which one side lacks (C3.2): HEAD adds one, and drops one the copy holds.
        #expect(router.files.map(\.path) == ["director/command_judge.py", "director/turn_reader.py"] && router.diff == nil)
        #expect(router.files.map(\.approvedSha256?.count) == [nil, 64] && router.files.map(\.headSha256?.count) == [64, nil])
        #expect(router.files.allSatisfy { !$0.diff.isEmpty && !$0.diffTruncated && !$0.diffAltered })
        let head = try #require(router.approvable)
        #expect(head == Self.outside && router.commits.first?.commit != head)
        #expect(builds.commits.map(\.subject) == ["app: note how to regenerate the project after editing project.yml"])
        #expect(builds.diff?.hasPrefix("diff --git a/app/README.md b/app/README.md\n") == true && !builds.diffTruncated && builds.files.isEmpty)
        #expect(builds.diffAltered && builds.approvable == nil)
        #expect(await router.approve(head))
        #expect(router.commits.isEmpty && router.approved == head && router.approvable == nil && router.line == nil)
        // The copy now holds what HEAD holds: the added file with no change left, and the dropped one listed no more.
        #expect(router.files.map(\.path) == ["director/command_judge.py"] && router.files[0].diff.isEmpty)
        #expect(router.files[0].approvedSha256 == router.files[0].headSha256 && router.files[0].headSha256 != nil)
        #expect(fake.requests.map(\.path) == ["/v1/router", "/v1/builds", "/v1/router/approve", "/v1/router"])
        #expect(String(decoding: fake.requests[2].body, as: UTF8.self) == #"{"commit":"\#(head)"}"#)
    }

    // MARK: The roster (C3.6, C4.4, §13.3)

    /// Each act is signed with the `roster` key and with it alone, which asks for Face ID once each: three acts, three
    /// signatures, and no `sig` signature. Approving and resetting the breaker send `{}`, and revoking sends `confirmed`.
    @Test func eachActIsSignedWithTheRosterKeyOnceEach() async {
        let identity = FaceIDIdentity()
        let t = ScriptedTransport()
        t.on("POST", "/v1/devices/111111111111/approve", status: 200, json: deviceReply("111111111111", state: "active"))
        t.on("POST", "/v1/devices/222222222222/revoke", status: 200, json: deviceReply("222222222222", state: "revoked"))
        t.on("POST", "/v1/breaker/reset", status: 200, json: Self.breakerReply)
        let m = RosterModel(client: client(t, identity: identity), ownDeviceId: "7c1e2b9a40d3")
        #expect(await m.approve(device("111111111111")))
        #expect(identity.log == ["roster"])
        #expect(await m.revoke(device("222222222222", state: .active)))
        #expect(await m.resetBreaker())
        #expect(identity.log == ["roster", "roster", "roster"])
        #expect(t.sent.map(\.request.path) == ["/v1/devices/111111111111/approve", "/v1/devices/222222222222/revoke", "/v1/breaker/reset"])
        #expect(t.sent.map(\.request.method) == ["POST", "POST", "POST"])
        #expect(t.sent.map { body($0.request) } == ["{}", #"{"confirmed":true}"#, "{}"])
        #expect(t.sent.map { keyId($0.request) } == Array(repeating: "7c1e2b9a40d3.roster", count: 3))
        #expect(m.line == nil)
    }

    /// A device revokes only another one (C3.6): its own id gets C11.1's `self_revoke` line, and nothing is sent, Face ID
    /// included. An id that differs by one character, or by case alone, is another device: ids are compared as they are (C0.4).
    @Test func aDeviceNeverRevokesItself() async {
        let identity = FaceIDIdentity()
        let t = ScriptedTransport()
        t.on("POST", "/v1/devices/7c1e2b9a40d4/revoke", status: 200, json: deviceReply("7c1e2b9a40d4", state: "revoked"))
        t.on("POST", "/v1/devices/7C1E2B9A40D3/revoke", status: 200, json: deviceReply("7C1E2B9A40D3", state: "revoked"))
        let m = RosterModel(client: client(t, identity: identity), ownDeviceId: "7c1e2b9a40d3")
        #expect(await !m.revoke(device("7c1e2b9a40d3", state: .active)))
        #expect(m.line == "Revoke this device from another one, or at hera." && m.line == Lines.selfRevoke)
        #expect(t.sent.isEmpty && identity.log.isEmpty)
        #expect(await m.revoke(device("7c1e2b9a40d4", state: .active)))
        #expect(await m.revoke(device("7C1E2B9A40D3", state: .active)))
        #expect(m.line == nil && t.sent.count == 2)
    }

    /// A refusal shows hera's reason as it stands, and the call says no, whichever of the three it was.
    @Test func aRefusalShowsHerasReason() async {
        let t = ScriptedTransport()
        t.on("POST", "/v1/devices/111111111111/approve", status: 409, json: refusal("not_pending", "That device is not waiting for approval."))
        t.on("POST", "/v1/devices/111111111111/revoke", status: 403, json: refusal("self_revoke", "Revoke this device from another one, or at hera."))
        t.on("POST", "/v1/breaker/reset", status: 409, json: refusal("breaker_not_tripped", "The breaker is not tripped."))
        t.on("POST", "/v1/breaker/reset", status: 403, json: refusal("roster_required", "This needs Face ID."))
        let m = RosterModel(client: client(t), ownDeviceId: "7c1e2b9a40d3")
        #expect(await !m.approve(device("111111111111")) && m.line == "That device is not waiting for approval.")
        #expect(await !m.revoke(device("111111111111", state: .active)) && m.line == "Revoke this device from another one, or at hera.")
        #expect(await !m.resetBreaker() && m.line == "The breaker is not tripped.")
        #expect(await !m.resetBreaker() && m.line == "This needs Face ID.")
    }

    /// A line lasts until the next act: one that works takes it away, and a refusal or the device's own replaces it.
    @Test func aLineLastsUntilTheNextAct() async {
        let t = ScriptedTransport()
        let notTripped = refusal("breaker_not_tripped", "The breaker is not tripped.")
        t.on("POST", "/v1/breaker/reset", status: 409, json: notTripped)
        t.on("POST", "/v1/breaker/reset", status: 200, json: Self.breakerReply)
        t.on("POST", "/v1/breaker/reset", status: 409, json: notTripped)
        t.on("POST", "/v1/breaker/reset", status: 409, json: notTripped)
        let m = RosterModel(client: client(t), ownDeviceId: "7c1e2b9a40d3")
        #expect(await !m.resetBreaker() && m.line == "The breaker is not tripped.")
        #expect(await m.resetBreaker() && m.line == nil)
        #expect(await !m.resetBreaker() && m.line == "The breaker is not tripped.")
        #expect(await !m.revoke(device("7c1e2b9a40d3", state: .active)) && m.line == Lines.selfRevoke)
        #expect(await !m.resetBreaker() && m.line == "The breaker is not tripped.")
    }

    /// A call that no listener answers shows the offline line and says no. A write that may have reached hera is not sent to
    /// the other listener, so a lost one is one request, not two.
    @Test func anActNoListenerAnswersShowsTheOfflineLine() async {
        let t = ScriptedTransport()
        t.fail(.lan, with: .notConnected)
        t.fail(.wg, with: .notConnected)
        let m = RosterModel(client: client(t), ownDeviceId: "7c1e2b9a40d3")
        #expect(await !m.approve(device("111111111111")) && m.line == Self.offline && m.line == Lines.offline(lastSynced: nil))
        #expect(t.sent.count == 2)
        t.fail(.lan, with: .lost)
        #expect(await !m.resetBreaker() && m.line == Self.offline)
        #expect(t.sent.count == 3)
    }

    /// A roster act hera took, whose 2xx body cannot be read, was taken all the same: each of the three says yes and shows
    /// no line, the line of an act before it gone (ruling on Task 28's taken acts, Task 30b). A 2xx is never `Offline`.
    @Test func anActHeraTookWithABodyThatCannotBeReadSaysYes() async {
        let t = ScriptedTransport(), notTripped = refusal("breaker_not_tripped", "The breaker is not tripped.")
        t.on("POST", "/v1/devices/111111111111/approve", status: 200, json: "not json")
        t.on("POST", "/v1/devices/222222222222/revoke", status: 200, json: #"{"device": 7}"#)
        for _ in 1...3 {
            t.on("POST", "/v1/breaker/reset", status: 409, json: notTripped)
        }
        t.on("POST", "/v1/breaker/reset", status: 200, json: "[]")
        let m = RosterModel(client: client(t), ownDeviceId: "7c1e2b9a40d3")
        #expect(await !m.resetBreaker() && m.line == "The breaker is not tripped.")
        #expect(await m.approve(device("111111111111")) && m.line == nil)
        #expect(await !m.resetBreaker() && m.line == "The breaker is not tripped.")
        #expect(await m.revoke(device("222222222222", state: .active)) && m.line == nil)
        #expect(await !m.resetBreaker() && m.line == "The breaker is not tripped.")
        #expect(await m.resetBreaker() && m.line == nil)
        #expect(t.sent.count == 6)
    }

    /// John's own cancel of Face ID stops an act: it sends nothing and says no, with no line of the model's own, since he
    /// knows why (F24). Each act still asked for it, and the next act that Face ID lets through goes to hera as any other.
    @Test func faceIDStoppingAnActSendsNothingAndShowsNoLine() async {
        let identity = FaceIDIdentity()
        let t = ScriptedTransport()
        t.on("POST", "/v1/breaker/reset", status: 409, json: refusal("breaker_not_tripped", "The breaker is not tripped."))
        t.on("POST", "/v1/devices/111111111111/approve", status: 200, json: deviceReply("111111111111", state: "active"))
        let m = RosterModel(client: client(t, identity: identity), ownDeviceId: "7c1e2b9a40d3")
        #expect(await !m.resetBreaker() && m.line == "The breaker is not tripped.")
        identity.state.cancelsFaceID = true
        #expect(await !m.approve(device("111111111111")) && m.line == nil)
        #expect(await !m.revoke(device("222222222222", state: .active)) && m.line == nil)
        #expect(await !m.resetBreaker() && m.line == nil)
        #expect(t.sent.count == 1 && identity.log == ["roster", "roster", "roster", "roster"])
        identity.state.cancelsFaceID = false
        #expect(await m.approve(device("111111111111")) && m.line == nil)
        #expect(t.sent.count == 2)
    }

    /// Approve is offered only for a pending device that awaits a device's approval alone (M53): hera's `approve_device`
    /// refuses one that still awaits the terminal with 409 `not_pending`, which would spend Face ID on a refusal (C6.4).
    @Test func approveIsOfferedOnlyForAPendingDeviceThatAwaitsADevicesApprovalAlone() {
        func device(_ state: DeviceState, _ awaiting: [String]) -> Device {
            var device = self.device("111111111111", state: state)
            device.awaiting = awaiting
            return device
        }
        #expect(device(.pending, ["device"]).awaitsADevicesApproval)
        #expect(!device(.pending, ["terminal", "device"]).awaitsADevicesApproval)
        #expect(!device(.pending, ["device", "terminal"]).awaitsADevicesApproval)
        #expect(!device(.pending, ["terminal"]).awaitsADevicesApproval)
        #expect(!device(.pending, []).awaitsADevicesApproval)
        #expect(!device(.pending, ["device", "device"]).awaitsADevicesApproval)
        #expect(!device(.pending, ["Device"]).awaitsADevicesApproval)
        #expect(!device(.active, ["device"]).awaitsADevicesApproval)
        #expect(!device(.revoked, ["device"]).awaitsADevicesApproval)
        #expect(!device(DeviceState(rawValue: "suspended"), ["device"]).awaitsADevicesApproval)
    }

    /// A `roster` key that cannot sign, as a keychain that cannot be read, Face ID locked out, or a key a change of the enrolled
    /// faces invalidated, sends nothing and says so (F24): `Not sent: this device could not sign the request.`, or, when Face
    /// ID's enrolment has changed since the pairing, `Lines.faceIDChanged`, the model's check of it raising the alarm. John's
    /// cancel, as LocalAuthentication or the keychain reports it, stays silent, and the enrolment is read only for a failure.
    @Test func aKeyThatCannotSignSaysSoAndAChangedFaceIDSaysWhy() async {
        final class Enrolment: Sendable {
            private let state = Mutex((changed: false, reads: 0))
            var changed: Bool {
                get { state.withLock { $0.changed } }
                set { state.withLock { $0.changed = newValue } }
            }
            var reads: Int { state.withLock { $0.reads } }
            func read() -> Bool { state.withLock { $0.reads += 1; return $0.changed } }
        }
        let identity = FaceIDIdentity(), enrolment = Enrolment()
        let t = ScriptedTransport()
        t.on("POST", "/v1/breaker/reset", status: 200, json: Self.breakerReply)
        let m = RosterModel(client: client(t, identity: identity), ownDeviceId: "7c1e2b9a40d3", faceIDChanged: { enrolment.read() })
        #expect(await m.resetBreaker() && m.line == nil && enrolment.reads == 0)
        identity.state.stop = .cannotSign
        #expect(await !m.approve(device("111111111111")))
        #expect(m.line == "Not sent: this device could not sign the request." && m.line == Lines.rosterCouldNotSign)
        #expect(await !m.revoke(device("222222222222", state: .active)) && m.line == Lines.rosterCouldNotSign)
        #expect(await !m.resetBreaker() && m.line == Lines.rosterCouldNotSign && enrolment.reads == 3)
        enrolment.changed = true
        #expect(await !m.approve(device("111111111111")) && m.line == Lines.faceIDChanged)
        #expect(await !m.resetBreaker() && m.line == Lines.faceIDChanged)
        enrolment.changed = false
        identity.state.stop = .johnCancels
        #expect(await !m.approve(device("111111111111")) && m.line == nil)
        identity.state.stop = .johnCancelsInTheKeychain
        #expect(await !m.resetBreaker() && m.line == nil)
        #expect(t.sent.count == 1)
    }

    /// The fake gateway takes the three acts.
    @Test func theFakeGatewayTakesTheThreeActs() async {
        let fake = FakeGateway(now: { Self.now })
        let m = RosterModel(client: client(fake), ownDeviceId: "7c1e2b9a40d3")
        #expect(await m.approve(device("111111111111")))
        #expect(await m.revoke(device("222222222222", state: .active)))
        #expect(await m.resetBreaker())
        #expect(fake.requests.map(\.path) == ["/v1/devices/111111111111/approve", "/v1/devices/222222222222/revoke", "/v1/breaker/reset"])
        #expect(m.line == nil)
    }
}
