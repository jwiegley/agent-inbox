import Foundation

/// A request as it goes to hera: the method, the raw path and query that its signature covers (C4.2), its headers, and the
/// bytes of its body.
public struct HTTPRequest: Equatable, Sendable {
    /// `GET`, `POST` or `DELETE`.
    public let method: String
    /// The path, percent-encoded as sent, such as `/v1/items/qna:2b3b5c56de32/answer`.
    public let path: String
    /// The query as sent, without its `?`; `""` for none.
    public let query: String
    /// C4.1's `Content-Digest`, `Signature-Input` and `Signature`, and `Content-Type` beside a body (C0.2).
    public let headers: [String: String]
    /// The canonical JSON of the request's body (C5.2); empty for a GET or a DELETE.
    public let body: Data

    public init(method: String, path: String, query: String, headers: [String: String], body: Data) {
        self.method = method
        self.path = path
        self.query = query
        self.headers = headers
        self.body = body
    }
}

/// hera's answer to one request, whatever its status.
public struct HTTPResponse: Sendable {
    public let status: Int
    public let body: Data
    /// The listener that answered.
    public let listener: Listener

    public init(status: Int, body: Data, listener: Listener) {
        self.status = status
        self.body = body
        self.listener = listener
    }
}

/// One of hera's two listeners (C0.1, §13.1): `lan`, its address on the home LAN, and `wg`, its address on John's WireGuard
/// network. The pairing gives the address and port of each (C6.1).
public enum Listener: String, Codable, Sendable {
    case lan, wg
}

/// Why a request got no answer from a listener.
public enum TransportError: Error, Equatable, Sendable {
    /// The request never reached hera: no route, no connection, or no TLS session. It can go to the other listener.
    case notConnected
    /// The exchange failed after the request may have reached hera: a timeout or a dropped connection among others.
    case lost
    /// The listener's leaf certificate does not hold the pinned key, so whatever answered is not hera (§13.1).
    case pinMismatch

    /// The failure `error` reports. A connection that never opened, the four `serverCertificate…` codes and a TLS handshake
    /// that failed are `notConnected`; `cancelled`, which is how the session ends a request whose certificate its delegate
    /// refused, is `pinMismatch`. Everything else, `timedOut` and `networkConnectionLost` included, is `lost`, since the
    /// request may have been delivered.
    public static func from(_ error: URLError) -> TransportError {
        switch error.code {
        case .cannotConnectToHost, .cannotFindHost, .notConnectedToInternet, .dnsLookupFailed, .secureConnectionFailed,
             .serverCertificateHasBadDate, .serverCertificateUntrusted, .serverCertificateHasUnknownRoot,
             .serverCertificateNotYetValid:
            .notConnected
        case .cancelled:
            .pinMismatch
        default:
            .lost
        }
    }
}

/// Carries requests to hera's listeners: `PinnedTransport` in the app, a scripted or fake gateway in tests.
public protocol HTTPTransport: Sendable {
    /// Sends `request` to `via`, giving up after `timeout`, and returns hera's answer whatever its status. Throws a
    /// `TransportError` when the listener does not answer.
    func send(_ request: HTTPRequest, via: Listener, timeout: Duration) async throws -> HTTPResponse

    /// Opens `request` as a stream of lines, empty lines included (C2.4). For a 2xx status `body` is `nil` and `lines`
    /// carries the stream; for any other status `body` is the response and `lines` ends at once, empty. Throws a
    /// `TransportError` when the listener does not answer.
    func lines(_ request: HTTPRequest, via: Listener) async throws
        -> (status: Int, body: Data?, lines: AsyncThrowingStream<String, any Error>)
}
