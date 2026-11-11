import Foundation
import Security

/// The app's transport to hera (§13.1, C0.1): HTTPS with TLS 1.3 only, to the two listeners the pairing named, through one
/// ephemeral `URLSession` that keeps no cookies and no cache.
///
/// The session's delegate accepts a server's trust only when the leaf certificate, the first of the chain the server
/// presents, holds the key whose pin the pairing gave, and checks nothing else: no chain, name or date (CC-2). It follows no
/// redirect, so a request goes to no address but the listener it was sent to.
public final class PinnedTransport: HTTPTransport {
    private let lan: HostPort
    private let wg: HostPort
    /// The one session every request goes through; internal, so that a test can read its configuration.
    let session: URLSession

    /// How long a stream may go without a byte before it counts as lost: four of the gateway's 15-second keepalives (C2.4).
    static let streamIdleTimeout = Duration.seconds(60)

    /// `pin` is the leaf's pin from the pairing, 64 lowercase hex (`CertificatePin`).
    public init(lan: HostPort, wg: HostPort, pin: String) {
        self.lan = lan
        self.wg = wg
        let configuration = URLSessionConfiguration.ephemeral
        configuration.tlsMinimumSupportedProtocolVersion = .TLSv13
        configuration.httpCookieStorage = nil
        configuration.httpCookieAcceptPolicy = .never
        configuration.httpShouldSetCookies = false
        configuration.urlCache = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        session = URLSession(configuration: configuration, delegate: PinCheck(pin: pin), delegateQueue: nil)
    }

    deinit {
        session.finishTasksAndInvalidate()
    }

    public func send(_ request: HTTPRequest, via listener: Listener, timeout: Duration) async throws -> HTTPResponse {
        let urlRequest = try Self.urlRequest(for: request, to: address(of: listener), timeout: timeout)
        let (body, response) = try await Self.reportingTransportErrors { try await self.session.data(for: urlRequest) }
        return HTTPResponse(status: try Self.status(of: response), body: body, listener: listener)
    }

    public func lines(_ request: HTTPRequest, via listener: Listener) async throws
        -> (status: Int, body: Data?, lines: AsyncThrowingStream<String, any Error>)
    {
        let urlRequest = try Self.urlRequest(for: request, to: address(of: listener), timeout: Self.streamIdleTimeout)
        let (bytes, response) = try await Self.reportingTransportErrors { try await self.session.bytes(for: urlRequest) }
        let status = try Self.status(of: response)
        guard (200..<300).contains(status) else {
            let body = try await Self.reportingTransportErrors { try await bytes.reduce(into: Data()) { $0.append($1) } }
            return (status, body, AsyncThrowingStream { $0.finish() })
        }
        return (status, nil, Self.lines(of: bytes))
    }

    private func address(of listener: Listener) -> HostPort {
        switch listener {
        case .lan: lan
        case .wg: wg
        }
    }

    /// The `URLRequest` that sends `request` to `address`: `https://<host>:<port>`, then `request.path` as the URL's
    /// `percentEncodedPath` and `request.query` as its `percentEncodedQuery`, exactly as they were signed (C4.2), with
    /// `request`'s method, headers and body, waiting `timeout` for each byte.
    ///
    /// `URLComponents` traps on a path or query that is not already percent-encoded, so one that is not, an id with a space
    /// in it say, or a port outside 1 to 65535, throws instead: the error a session gives a bad URL (`TransportError.lost`).
    static func urlRequest(for request: HTTPRequest, to address: HostPort, timeout: Duration) throws -> URLRequest {
        guard request.path.hasPrefix("/"), isPercentEncoded(request.path, outsideEscapes: .urlPathAllowed),
              isPercentEncoded(request.query, outsideEscapes: .urlQueryAllowed), (1...65_535).contains(address.port)
        else { throw TransportError.from(URLError(.badURL)) }
        var components = URLComponents()
        components.scheme = "https"
        components.host = address.host
        components.port = address.port
        components.percentEncodedPath = request.path
        components.percentEncodedQuery = request.query.isEmpty ? nil : request.query
        guard let url = components.url else { throw TransportError.from(URLError(.badURL)) }
        let (seconds, attoseconds) = timeout.components
        var urlRequest = URLRequest(
            url: url, cachePolicy: .reloadIgnoringLocalCacheData,
            timeoutInterval: TimeInterval(seconds) + TimeInterval(attoseconds) / 1e18)
        urlRequest.httpMethod = request.method
        for (name, value) in request.headers {
            urlRequest.setValue(value, forHTTPHeaderField: name)
        }
        if !request.body.isEmpty {
            urlRequest.httpBody = request.body
        }
        return urlRequest
    }

    /// Whether every character of `text` is in `allowed` or is `%` and two hex digits: what `URLComponents` takes as a
    /// percent-encoded path or query without trapping.
    private static func isPercentEncoded(_ text: String, outsideEscapes allowed: CharacterSet) -> Bool {
        var scalars = text.unicodeScalars.makeIterator()
        while let scalar = scalars.next() {
            if scalar == "%" {
                guard let high = scalars.next(), let low = scalars.next(),
                      high.properties.isASCIIHexDigit, low.properties.isASCIIHexDigit
                else { return false }
            } else if !allowed.contains(scalar) {
                return false
            }
        }
        return true
    }

    /// Whether the leaf of `trust`, the first certificate of its chain, holds the key whose pin is `pin` (CC-2). A leaf whose
    /// key has no pin of `CertificatePin`'s form, any key but P-256 among them, does not.
    static func leafMatches(_ trust: SecTrust, pin: String) -> Bool {
        guard let chain = SecTrustCopyCertificateChain(trust) as? [SecCertificate], let leaf = chain.first,
              let key = SecCertificateCopyKey(leaf), let leafPin = CertificatePin.pin(publicKey: key)
        else { return false }
        return leafPin == pin
    }

    /// The lines of a stream's `bytes`, empty lines included, which `URLSession.AsyncBytes.lines` would drop although each
    /// one ends a message (C2.4). A failure ends the stream with the transport's error, and ending the stream stops the read.
    private static func lines(of bytes: URLSession.AsyncBytes) -> AsyncThrowingStream<String, any Error> {
        AsyncThrowingStream { continuation in
            let reading = Task {
                do {
                    var splitter = LineSplitter()
                    for try await byte in bytes {
                        if let line = splitter.feed(byte) {
                            continuation.yield(line)
                        }
                    }
                    continuation.finish()
                } catch {
                    continuation.finish(throwing: transportError(error))
                }
            }
            continuation.onTermination = { _ in reading.cancel() }
        }
    }

    private static func status(of response: URLResponse) throws -> Int {
        guard let response = response as? HTTPURLResponse else { throw TransportError.lost }
        return response.statusCode
    }

    /// Runs `exchange`, throwing a `URLError` as the `TransportError` it reports.
    private static func reportingTransportErrors<T>(_ exchange: () async throws -> T) async throws -> T {
        do {
            return try await exchange()
        } catch {
            throw transportError(error)
        }
    }

    /// `error` as the client reads it: a `URLError` as `TransportError.from` maps it, unless the task that waited was itself
    /// cancelled, which is `CancellationError` and no certificate's refusal. Any other error stands. Internal, so that a test
    /// reaches the cancelled branch (F11).
    static func transportError(_ error: any Error) -> any Error {
        guard let error = error as? URLError else { return error }
        return Task.isCancelled ? CancellationError() : TransportError.from(error)
    }
}

/// The session's delegate: the pin check, and no redirects. Internal, so that a test reaches its decisions, which no
/// connection is needed for (F11, M28).
final class PinCheck: NSObject, URLSessionTaskDelegate, Sendable {
    private let pin: String

    init(pin: String) {
        self.pin = pin
    }

    /// Answers a challenge as `disposition(method:trust:pin:)` decides.
    func urlSession(
        _ session: URLSession, didReceive challenge: URLAuthenticationChallenge,
        completionHandler: @escaping @Sendable (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
    ) {
        let space = challenge.protectionSpace
        let (disposition, credential) = Self.disposition(method: space.authenticationMethod, trust: space.serverTrust, pin: pin)
        completionHandler(disposition, credential)
    }

    /// The answer to a challenge of `method` whose server trust is `trust`, for the pairing's `pin`. A server's trust is
    /// taken, as the credential, only when its leaf holds the pinned key (`PinnedTransport.leafMatches`); any other, and a
    /// server-trust challenge that brings no trust, cancels the challenge, which ends the request with `URLError.cancelled`
    /// (fail closed, CC-2). A challenge of any other method gets the session's default handling.
    static func disposition(
        method: String, trust: SecTrust?, pin: String
    ) -> (URLSession.AuthChallengeDisposition, URLCredential?) {
        guard method == NSURLAuthenticationMethodServerTrust else { return (.performDefaultHandling, nil) }
        guard let trust, PinnedTransport.leafMatches(trust, pin: pin) else { return (.cancelAuthenticationChallenge, nil) }
        return (.useCredential, URLCredential(trust: trust))
    }

    /// Refuses every redirect, so that its status comes back as hera's answer.
    func urlSession(
        _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void
    ) {
        completionHandler(nil)
    }
}

/// Cuts a byte stream into lines as the event-stream format does: a line ends at LF, at CR LF, or at CR alone, and what
/// follows the last line's end is no line. Each line is read as UTF-8.
struct LineSplitter {
    private var line: [UInt8] = []
    private var afterCR = false

    /// The line `byte` ends, if it ends one.
    mutating func feed(_ byte: UInt8) -> String? {
        defer { afterCR = byte == UInt8(ascii: "\r") }
        switch byte {
        case UInt8(ascii: "\n") where afterCR:
            // The LF of a CR LF, whose CR ended the line.
            return nil
        case UInt8(ascii: "\n"), UInt8(ascii: "\r"):
            defer { line.removeAll(keepingCapacity: true) }
            return String(decoding: line, as: UTF8.self)
        default:
            line.append(byte)
            return nil
        }
    }
}
