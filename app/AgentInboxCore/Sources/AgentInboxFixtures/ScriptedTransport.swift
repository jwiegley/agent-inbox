import AgentInboxCore
import Foundation
import Synchronization

/// An `HTTPTransport` for tests that answers each request from a script and records every attempt.
///
/// A request first meets the failures queued for its listener, then the responses queued for its method and path, and is
/// otherwise answered 404 `not_found`.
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

    /// Records the attempt, then throws the first failure queued for `listener`, or answers with the first response queued
    /// for the request after its delay, or with 404 `not_found`.
    private func answer(_ request: HTTPRequest, via listener: Listener) async throws -> (status: Int, body: Data) {
        let response = try script.withLock { script -> Response? in
            script.sent.append((request, listener))
            if let error = script.failures[listener]?.first {
                script.failures[listener]?.removeFirst()
                throw error
            }
            let matches = { (response: Response) in response.method == request.method && request.path.hasPrefix(response.path) }
            return script.responses.firstIndex(where: matches).map { script.responses.remove(at: $0) }
        }
        guard let response else { return (404, Self.notFound) }
        if response.delay > .zero {
            // A cancelled wait ends early; the answer still comes back, as hera's would.
            try? await Task.sleep(for: response.delay)
        }
        return (response.status, response.body)
    }

    private static let notFound =
        Data(#"{"error": {"code": "not_found", "reason": "Item not found.", "args": {}, "retry_after_s": null}}"#.utf8)
}
