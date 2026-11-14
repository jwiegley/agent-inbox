import Foundation
import Synchronization

/// Who the device is to hera: the id the gateway gave it at pairing, and its keys (C4.4).
public protocol DeviceIdentity: Sendable {
    /// The device's id, 12 lowercase hex (C0.5); `nil` until a pairing has given it one.
    func deviceId() async -> String?

    /// The device's `sig` and `roster` keys, for the three roster calls: over a `KeyRing`, `KeyRing.current()`.
    func keys() async throws -> DeviceKeys

    /// The device's `sig` key alone, for every other call, a pairing's included: over a `KeyRing`, `KeyRing.signingKey()`,
    /// which never restores `roster`, so a `roster` key that cannot be restored after a change of Face ID's enrolment (§13.3)
    /// stops only the roster calls.
    func signingKey() async throws -> any SigningKey
}

/// Why a call to hera failed.
public enum GatewayError: Error, Equatable, Sendable {
    /// hera answered with a status outside 2xx, and `body` is its refusal (C0.6), whose `error.reason` is the line to show.
    /// When hera's body cannot be read as one, `body` holds the device's own line, `Not sent: hera refused ({status})`, as its
    /// reason, an empty code, and nothing else.
    case refused(status: Int, body: GatewayErrorBody)
    /// No listener answered. When both failed, this is the more telling failure: a certificate that is not hera's, then a
    /// request that may have reached hera, then one that never did.
    case transport(TransportError)
    /// hera's 2xx answer could not be read as the call's response: the response type, the kind of decoding error and where
    /// it arose, never the value (C1.6).
    case decoding(String)
    /// The call signs under the device's id, and the device has none: it has not paired. Or the pairing the client calls for
    /// has ended (`PairingToken.close()`): the call is refused before anything more of it is journaled, signed or sent, and
    /// whatever comes back for it is dropped.
    case notPaired
}

/// The token of one pairing (ruling on Task 30's revocation, Task 30b): open while the pairing lasts, and closed for good once
/// it ends, as when hera revokes the device (§13.7). Every call of the pairing carries it: `GatewayClient` refuses a call once
/// it has closed, and drops whatever comes back for a call on its way; and the pairing's identity asks for its keys only
/// through `whileOpen`, so that once `close()` returns no key is asked for, and none made again after the keys are discarded.
public final class PairingToken: Sendable {
    private let state = Mutex(true)

    public init() {}

    /// Whether the pairing lasts.
    public var isOpen: Bool {
        state.withLock { $0 }
    }

    /// Ends the pairing, for good. It waits for a `whileOpen` body on its way, so that none runs once it returns.
    public func close() {
        state.withLock { $0 = false }
    }

    /// What `body` returns, run while the pairing lasts and holding the token, so that `close()` waits for it; once the
    /// pairing has ended, it throws `GatewayError.notPaired` without running `body`.
    public func whileOpen<T: Sendable>(_ body: () throws -> T) throws -> T {
        try state.withLock { open in
            guard open else { throw GatewayError.notPaired }
            return try body()
        }
    }
}

/// The app's client for hera's API (C3, C4): it signs every request, tries the listeners in the policy's order, and reads
/// what hera answers.
public actor GatewayClient {
    private let transport: any HTTPTransport
    private let identity: any DeviceIdentity
    private let journal: (any AnswerJournal)?
    private let now: @Sendable () -> Date
    private let nonce: @Sendable () -> String
    private let sleep: @Sendable (Duration) async throws -> Void
    /// The token of the pairing the client calls for: once it has closed, no call goes and no reply is taken.
    private let token: PairingToken
    private var policy = ListenerPolicy()
    /// Counts each `networkChanged()`, so that a call that began before one does not record the listener that answered it
    /// after (ruling on Task 30's read across a network change, Task 30b).
    private var pathChanges = 0
    /// The reads of `call` on their way that began while no listener was known: the first to get an answer relearns the
    /// order (§13.1).
    private var relearningReads = 0
    /// The writes waiting for those reads to end, each under its own id (`untilRelearned()`).
    private var awaitingOrder: [UUID: AwaitingOrder] = [:]

    /// How long a write waits for the reads that relearn the order before it makes its own attempts (ruling on Task 30's
    /// relearn wait, Task 30b).
    private static let relearnWait: Duration = .seconds(3)

    /// `journal` records the ids the device signs under (§12.9); `nil` keeps no journal. `now` gives each signature its
    /// `created`, `nonce` a new nonce for each transmission (C4.3), and `sleep` times a write's wait for the reads that
    /// relearn the order. `token` is the pairing's, which ends the client's calls once it closes; a client for no pairing in
    /// particular, as pairing's own, keeps the open token it is given by default.
    public init(
        transport: any HTTPTransport, identity: any DeviceIdentity, journal: (any AnswerJournal)?,
        now: @escaping @Sendable () -> Date, nonce: @escaping @Sendable () -> String = RequestSigning.newNonce,
        sleep: @escaping @Sendable (Duration) async throws -> Void = { try await Task.sleep(for: $0) },
        token: PairingToken = PairingToken()
    ) {
        self.transport = transport
        self.identity = identity
        self.journal = journal
        self.now = now
        self.nonce = nonce
        self.sleep = sleep
        self.token = token
    }

    /// Whether the last answer came through the LAN listener (§13.1).
    public var isHome: Bool {
        policy.isHome
    }

    /// The listener that gave the last answer, `nil` until one has and again after `networkChanged()` (§13.1): what the health
    /// view names, `Listener: LAN` or `Listener: WireGuard` (Task 36).
    public var listener: Listener? {
        policy.preferred
    }

    /// Forgets which listener answered last, so that the next request tries the LAN first (§13.1), and a write made while a
    /// read relearns the order waits for that read (`call`). A call that began before it records no listener when it is
    /// answered after it, since it says nothing of where hera is now.
    public func networkChanged() {
        policy.networkChanged()
        pathChanges += 1
    }

    /// Makes the call and reads its answer: a 2xx as `R`, an empty body as `NoContent` when `R` is that; any other status
    /// throws `GatewayError.refused`.
    ///
    /// The journal records the endpoint's id before anything is signed. The listeners are tried in the policy's order, and
    /// every attempt is signed afresh, with the clock's `created` and a new nonce (C4.3). The first attempt of a GET, when it
    /// goes to the LAN, waits the endpoint's `firstLANWait`: 3 s, so that away from home a read soon moves on to WireGuard,
    /// and 8 s for the two reads hera may hold 5 s before it answers, the on-screen read and a session's detail (C3.7),
    /// which at home would else be given up, sent again over WireGuard and turn the order there. Every other attempt
    /// waits 15 s.
    /// After `notConnected` or `pinMismatch` the next listener is tried, and after `lost` only when the endpoint is
    /// idempotent, since the request may have reached hera. An answer of any status is the listener's success.
    ///
    /// A write (any method but GET) made while no listener is known waits, once journaled, for the reads of `call` on their
    /// way that began so, and then takes the order they leave: after `networkChanged()`, the read that relearns the order
    /// tries the LAN for 3 s, and a write made meanwhile goes where that read found hera instead of waiting 15 s on the LAN
    /// away from home (§13.1). The wait lasts no longer than those reads, whatever they come to, and 3 s at most, after which
    /// the write makes its own attempts in the order then known (ruling on Task 30's relearn wait, Task 30b). A write whose
    /// task is cancelled while it waits stops waiting and throws `CancellationError`, having sent nothing. A read never
    /// waits, and the stream's opening (`lines`), whose LAN attempt has no 3 s limit, holds back no write. A call answered
    /// after a `networkChanged()` that came after it began records no listener.
    ///
    /// Once the pairing's token has closed, the call throws `GatewayError.notPaired` before anything is journaled, any key
    /// asked for or anything sent; a call on its way when it closes throws it at its next step, sending nothing more, and
    /// whatever comes back for it, an answer or a listener's failure, is dropped, so that it teaches the policy nothing and
    /// no other listener is tried (ruling on Task 30's revocation, Task 30b).
    ///
    /// Throws `GatewayError` for hera's refusal, a transport failure, an answer that cannot be read or a device that has not
    /// paired. An error from the identity, a key or the journal is thrown as it stands, and nothing more is sent.
    public func call<R>(_ endpoint: Endpoint<R>) async throws -> R {
        let relearns = endpoint.method == "GET" && policy.preferred == nil
        if relearns { relearningReads += 1 }
        defer {
            if relearns {
                relearningReads -= 1
                resumeAwaitingOrder()
            }
        }
        let response = try await transmit(endpoint) { request, listener, timeout in
            try await transport.send(request, via: listener, timeout: timeout)
        }
        guard (200..<300).contains(response.status) else {
            throw GatewayError.refused(status: response.status, body: Self.refusal(response.body, status: response.status))
        }
        if response.body.isEmpty, let none = NoContent() as? R {
            return none
        }
        do {
            return try WireCoding.decoder.decode(R.self, from: response.body)
        } catch {
            throw GatewayError.decoding("\(R.self): \(WireCoding.undecodableDescription(error))")
        }
    }

    /// Opens the stream and returns its lines, empty ones included (C2.4). The stream is signed and its listeners tried as for
    /// `call`, and a status outside 2xx throws `GatewayError.refused` likewise. A failure once the lines flow ends the stream
    /// with the transport's error.
    public func lines(_ endpoint: Endpoint<NoContent>) async throws -> AsyncThrowingStream<String, any Error> {
        let opened = try await transmit(endpoint) { request, listener, _ in
            try await transport.lines(request, via: listener)
        }
        guard (200..<300).contains(opened.status) else {
            throw GatewayError.refused(status: opened.status, body: Self.refusal(opened.body ?? Data(), status: opened.status))
        }
        return opened.lines
    }

    /// Journals, signs and sends `endpoint` through `attempt`, one listener at a time by `call`'s rules, and returns what
    /// `attempt` returns for the first listener that answers. Each step that follows a wait looks at the pairing's token
    /// first (`stillPaired()`).
    private func transmit<R, Answer>(
        _ endpoint: Endpoint<R>, _ attempt: (HTTPRequest, Listener, Duration) async throws -> Answer
    ) async throws -> Answer {
        let began = pathChanges
        try stillPaired()
        let signer = try await signingKey(for: endpoint.signWith)
        try stillPaired()
        if let entry = endpoint.journal, let journal {
            try journal.record(entry.id, kind: entry.kind, at: WireTime(date: now()))
        }
        let query = QueryEncoding.encode(endpoint.query)
        let body = endpoint.body.map(CanonicalJSON.encode) ?? Data()
        if endpoint.method != "GET" {
            await untilRelearned()
            try Task.checkCancellation()
        }
        var failure = TransportError.notConnected
        for (index, listener) in policy.order().enumerated() {
            try stillPaired()
            let request = try await sign(endpoint.method, endpoint.path, query, body, with: signer)
            try stillPaired()
            let timeout: Duration =
                index == 0 && listener == .lan && endpoint.method == "GET" ? endpoint.firstLANWait : .seconds(15)
            do {
                let answer = try await attempt(request, listener, timeout)
                try stillPaired()
                if pathChanges == began { policy.succeeded(listener) }
                return answer
            } catch let error as TransportError {
                try stillPaired()
                if error.weight > failure.weight { failure = error }
                if error == .lost && !endpoint.idempotent { break }
            }
        }
        throw GatewayError.transport(failure)
    }

    /// Throws `GatewayError.notPaired` once the pairing's token has closed.
    private func stillPaired() throws {
        guard token.isOpen else { throw GatewayError.notPaired }
    }

    /// A write waiting for the order: its continuation while it is suspended, and whether its wait is over, its 3 s up or its
    /// task cancelled.
    private struct AwaitingOrder {
        var continuation: CheckedContinuation<Void, Never>?
        var over = false
    }

    /// Returns once a listener is known, or once no read that began while none was is on its way any more, at once when
    /// either holds already; else after 3 s on `sleep`, or once the caller's task is cancelled.
    private func untilRelearned() async {
        guard policy.preferred == nil, relearningReads > 0 else { return }
        let id = UUID()
        awaitingOrder[id] = AwaitingOrder()
        let bound = Task { [sleep] in
            do {
                try await sleep(Self.relearnWait)
            } catch {
                return
            }
            self.stopAwaitingOrder(id)
        }
        await withTaskCancellationHandler {
            while policy.preferred == nil, relearningReads > 0, awaitingOrder[id]?.over == false {
                await withCheckedContinuation { awaitingOrder[id]?.continuation = $0 }
            }
        } onCancel: {
            Task { await self.stopAwaitingOrder(id) }
        }
        awaitingOrder[id] = nil
        bound.cancel()
    }

    /// Ends the wait of the write `id`, if it still waits.
    private func stopAwaitingOrder(_ id: UUID) {
        guard var waiting = awaitingOrder[id] else { return }
        let continuation = waiting.continuation
        waiting.continuation = nil
        waiting.over = true
        awaitingOrder[id] = waiting
        continuation?.resume()
    }

    /// Lets the waiting writes look again at what is known of the order.
    private func resumeAwaitingOrder() {
        for (id, waiting) in awaitingOrder {
            guard let continuation = waiting.continuation else { continue }
            awaitingOrder[id]?.continuation = nil
            continuation.resume()
        }
    }

    /// The key that signs under `signWith`, and its key id (C4.4): the identity's `sig` alone for every call but the roster
    /// calls, which alone ask it for both keys. Throws `notPaired` for a key id that needs the device's id when it has none,
    /// before any key is asked for.
    private func signingKey(for signWith: SignWith) async throws -> (keyId: String, key: any SigningKey) {
        switch signWith {
        case .pairing:
            let sig = try await identity.signingKey()
            return ("pair:" + RequestSigning.base64url(sig.publicKeyX963), sig)
        case .sig, .rekey:
            let device = try await pairedDeviceId()
            return ("\(device).sig", try await identity.signingKey())
        case .roster:
            let device = try await pairedDeviceId()
            return ("\(device).roster", try await identity.keys().roster)
        }
    }

    private func pairedDeviceId() async throws -> String {
        guard let device = await identity.deviceId() else { throw GatewayError.notPaired }
        return device
    }

    /// The request that sends `body` to `path` and `query`, signed now by `signer`, with C0.2's `Content-Type` when there is
    /// a body.
    private func sign(
        _ method: String, _ path: String, _ query: String, _ body: Data, with signer: (keyId: String, key: any SigningKey)
    ) async throws -> HTTPRequest {
        let signed = try await RequestSigning.sign(
            method: method, path: path, query: query, body: body, keyId: signer.keyId,
            created: Int64(now().timeIntervalSince1970.rounded(.down)), nonce: nonce(), key: signer.key)
        var headers = signed.fields
        if !body.isEmpty {
            headers["Content-Type"] = "application/json"
        }
        return HTTPRequest(method: method, path: path, query: query, headers: headers, body: body)
    }

    /// hera's refusal in `body`, or, when `body` is not C0.6's, the device's own line for `status`.
    private static func refusal(_ body: Data, status: Int) -> GatewayErrorBody {
        (try? WireCoding.decoder.decode(GatewayErrorBody.self, from: body)) ?? GatewayErrorBody(unreadableRefusal: status)
    }
}

extension TransportError {
    /// How much a failure tells when every listener failed: a certificate that is not hera's most, then a request that may
    /// have reached hera, then one that never did.
    fileprivate var weight: Int {
        switch self {
        case .notConnected: 0
        case .lost: 1
        case .pinMismatch: 2
        }
    }
}

extension GatewayErrorBody {
    /// The refusal of a status whose body is not C0.6's: `Lines.notSentHeraRefused(status:)` as its reason, an empty code,
    /// and no `args`, `retry_after_s`, `winner` or `receipt`.
    init(unreadableRefusal status: Int) {
        error = ErrorDetail(code: "", reason: Lines.notSentHeraRefused(status: status))
        winner = nil
        receipt = nil
    }
}

extension ErrorDetail {
    /// A refusal's `error` with `code` and `reason` and nothing else.
    init(code: String, reason: String) {
        self.code = code
        self.reason = reason
        args = nil
        retryAfterS = nil
    }
}
