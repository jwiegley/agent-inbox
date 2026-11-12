import AgentInboxCore
import Foundation
import Synchronization

/// An `HTTPTransport` for tests that answers each request from a script and records every attempt.
///
/// A request first meets the failures queued for its listener, then the responses queued for its method and path, and is
/// otherwise answered 404 `not_found`. A request a gate holds is recorded when it arrives and meets the script only once the
/// test opens the gate.
public final class ScriptedTransport: HTTPTransport, Sendable {
    private struct Response: Sendable {
        let method: String
        let path: String
        let status: Int
        let body: Data
        let delay: Duration
    }

    private struct Script: Sendable {
        var responses: [Response] = []
        var failures: [Listener: [TransportError]] = [:]
        var sent: [(request: HTTPRequest, listener: Listener)] = []
        var gates: [Gate] = []
    }

    /// Holds one request on its way until the test opens it, so that the test acts while the request is on its way however
    /// busy the main actor is, which a delay cannot promise. The test awaits `arrived()`, does what it means to do meanwhile,
    /// then calls `open()`, and the request then meets the script: its failure or its response.
    public final class Gate: Sendable {
        /// The request a test waited for never came, so that the test fails instead of waiting for ever.
        public struct NeverArrived: Error, CustomStringConvertible {
            public let description: String
        }

        private struct State {
            var arrived = false
            var open = false
            var awaitingOpening: [Int: CheckedContinuation<Void, Never>] = [:]
            var nextWaiter = 0
        }

        fileprivate let method: String
        fileprivate let path: String
        private let state = Mutex(State())

        fileprivate init(method: String, path: String) {
            self.method = method
            self.path = path
        }

        /// Returns once the request this gate holds has arrived, and at once when it already has. Throws `NeverArrived` when
        /// it has not within `limit`, which only bounds a test that would otherwise hang: 60 s, so that a machine under load
        /// never fails a test falsely (F27).
        public func arrived(within limit: Duration = .seconds(60)) async throws {
            let deadline = ContinuousClock.now + limit
            while !state.withLock({ $0.arrived }) {
                guard ContinuousClock.now < deadline else {
                    throw NeverArrived(description: "no \(method) \(path) within \(limit)")
                }
                try await Task.sleep(for: .milliseconds(1))
            }
        }

        /// Lets the request through.
        public func open() {
            let waiting = state.withLock { state in
                state.open = true
                defer { state.awaitingOpening = [:] }
                return state.awaitingOpening.values
            }
            for request in waiting {
                request.resume()
            }
        }

        fileprivate func holds(_ request: HTTPRequest) -> Bool {
            request.method == method && request.path.hasPrefix(path)
        }

        /// The request has arrived, which `arrived()` sees, and it waits until the gate is open. A request whose task is
        /// cancelled before then stops waiting and throws `CancellationError`, as a cancelled call on the network does, so
        /// that a test that ends before it opens the gate leaves no task waiting for ever (M27).
        fileprivate func pass() async throws {
            let waiter = state.withLock { state in
                state.arrived = true
                defer { state.nextWaiter += 1 }
                return state.nextWaiter
            }
            await withTaskCancellationHandler {
                await withCheckedContinuation { continuation in
                    let goOn = state.withLock { state in
                        if !state.open && !Task.isCancelled { state.awaitingOpening[waiter] = continuation }
                        return state.open || Task.isCancelled
                    }
                    if goOn { continuation.resume() }
                }
            } onCancel: {
                state.withLock { $0.awaitingOpening.removeValue(forKey: waiter) }?.resume()
            }
            guard state.withLock({ $0.open }) else { throw CancellationError() }
        }
    }

    private let script = Mutex(Script())

    public init() {}

    /// Every attempt in order, failed ones included, with the listener it went to.
    public var sent: [(request: HTTPRequest, listener: Listener)] {
        script.withLock { $0.sent }
    }

    /// Queues a response with `status` and `json` as its body, for the first request after it whose method is `method` and
    /// whose path starts with `path`. Responses are used once each, in the order they were queued. The request is recorded
    /// when it arrives, and its answer comes back `delay` later, so that a test can act while it is on its way.
    public func on(_ method: String, _ path: String, status: Int, json: String, delay: Duration = .zero) {
        script.withLock {
            $0.responses.append(Response(method: method, path: path, status: status, body: Data(json.utf8), delay: delay))
        }
    }

    /// Makes the next `times` requests to `listener` fail with `error`, before any response is used.
    public func fail(_ listener: Listener, with error: TransportError, times: Int = 1) {
        script.withLock { $0.failures[listener, default: []] += Array(repeating: error, count: times) }
    }

    /// Holds the next request whose method is `method` and whose path starts with `path` when it arrives, until the test
    /// opens the gate this returns. Only then does the request meet a failure or a response, so either may be queued while
    /// it is held.
    public func gate(_ method: String, _ path: String) -> Gate {
        let gate = Gate(method: method, path: path)
        script.withLock { $0.gates.append(gate) }
        return gate
    }

    public func send(_ request: HTTPRequest, via listener: Listener, timeout: Duration) async throws -> HTTPResponse {
        let (status, body) = try await answer(request, via: listener)
        return HTTPResponse(status: status, body: body, listener: listener)
    }

    /// A 2xx response's body is the stream: its lines are the body's lines, each ended by LF. Any other status comes back with
    /// its body and no lines.
    public func lines(_ request: HTTPRequest, via listener: Listener) async throws
        -> (status: Int, body: Data?, lines: AsyncThrowingStream<String, any Error>)
    {
        let (status, body) = try await answer(request, via: listener)
        guard (200..<300).contains(status) else {
            return (status, body, AsyncThrowingStream { $0.finish() })
        }
        let lines = String(decoding: body, as: UTF8.self).split(separator: "\n", omittingEmptySubsequences: false).dropLast()
        return (status, nil, AsyncThrowingStream { continuation in
            for line in lines {
                continuation.yield(String(line))
            }
            continuation.finish()
        })
    }

    /// Records the attempt; waits at the gate that holds it, if one does; then throws the first failure queued for
    /// `listener`, or answers with the first response queued for the request after its delay, or with 404 `not_found`.
    private func answer(_ request: HTTPRequest, via listener: Listener) async throws -> (status: Int, body: Data) {
        let (gate, scripted) = try script.withLock { script -> (Gate?, Response?) in
            script.sent.append((request, listener))
            if let held = script.gates.firstIndex(where: { $0.holds(request) }) {
                return (script.gates.remove(at: held), nil)
            }
            return (nil, try Self.next(for: request, via: listener, in: &script))
        }
        var response = scripted
        if let gate {
            try await gate.pass()
            response = try script.withLock { script in try Self.next(for: request, via: listener, in: &script) }
        }
        guard let response else { return (404, Self.notFound) }
        if response.delay > .zero {
            // A cancelled wait ends early; the answer still comes back, as hera's would.
            try? await Task.sleep(for: response.delay)
        }
        return (response.status, response.body)
    }

    /// Takes what the script has for `request`: throws the first failure queued for `listener`, or returns the first response
    /// queued for its method and path, or `nil` when there is none.
    private static func next(for request: HTTPRequest, via listener: Listener, in script: inout Script) throws -> Response? {
        if let error = script.failures[listener]?.first {
            script.failures[listener]?.removeFirst()
            throw error
        }
        let matches = { (response: Response) in response.method == request.method && request.path.hasPrefix(response.path) }
        return script.responses.firstIndex(where: matches).map { script.responses.remove(at: $0) }
    }

    private static let notFound =
        Data(#"{"error": {"code": "not_found", "reason": "Item not found.", "args": {}, "retry_after_s": null}}"#.utf8)
}
