import Foundation
import Security
import Synchronization
import Testing
@testable import AgentInboxCore

/// What the pinned transport decides without a network: the session it sends through, the URL it builds from the signed path
/// and query, the leaf it accepts, the delegate's answer to each challenge and to a redirect, a cancelled wait, and the lines
/// it cuts a stream into (F11, M28). A loopback TLS server checked the rest by hand (the task's report): the pin on the wire,
/// TLS 1.3 only and timeouts; Task 40's runbook checks the wire on a device.
@Suite struct PinnedTransportTests {
    // Test certificates made with openssl for this suite (public parts only): `ca`, a P-256 CA; `leaf`, a P-256 leaf for
    // `IP:127.0.0.1` that `ca` signed; `other`, a self-signed P-256 certificate; `rsa`, a self-signed RSA 2048 one. The pins
    // are openssl's SHA-256 of each certificate's DER SubjectPublicKeyInfo.
    static let ca = certificate("""
        MIIBjDCCATGgAwIBAgIUEKMb9bpMWRtkXR5opwYiiYGaYDcwCgYIKoZIzj0EAwIwEjEQMA4GA1UEAwwHdGVzdC1jYTAgFw0yNjExMDgxMjU4NTZaGA8y
        MTI2MTAxNTEyNTg1NlowEjEQMA4GA1UEAwwHdGVzdC1jYTBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABAvtUdIxIETWQVgWhZ2HQNVk5FHCNCiUkn3R
        7/QzTrQIZt176dgOvanlWA3Qor1yU0TPr335MiRuXLyT2BwyjEajYzBhMB0GA1UdDgQWBBSXTK3kDzDlhNJgkd0ZkRuF0L3VdjAfBgNVHSMEGDAWgBSX
        TK3kDzDlhNJgkd0ZkRuF0L3VdjASBgNVHRMBAf8ECDAGAQH/AgEAMAsGA1UdDwQEAwIBBjAKBggqhkjOPQQDAgNJADBGAiEAvWumkiemMlD64f3qhLy5
        0gZ3amWzft29YFRCqvB349wCIQCTfTqqebrW25w5mWX/Bg/MPJHMb/OsEKU3Eq+n8JSzvA==
        """)
    static let leaf = certificate("""
        MIIBmjCCAUCgAwIBAgIUVL7jyA/EGcrwUcQDV+Ni6g8iCBswCgYIKoZIzj0EAwIwEjEQMA4GA1UEAwwHdGVzdC1jYTAgFw0yNjExMDgxMjU4NTZaGA8y
        MTI2MTAxNTEyNTg1NlowDzENMAsGA1UEAwwEaGVyYTBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABBQI5QWulJ0dxW1HbS+jYw0CajTNQPYoyzklDDK5
        ERoFJiJZ42gV7l0DidAwV+LM44crRbjZkie9JnHZrumzoWGjdTBzMA8GA1UdEQQIMAaHBH8AAAEwCwYDVR0PBAQDAgeAMBMGA1UdJQQMMAoGCCsGAQUF
        BwMBMB0GA1UdDgQWBBTTCw0TDje0zwhaMTtir5pV1YTVzTAfBgNVHSMEGDAWgBSXTK3kDzDlhNJgkd0ZkRuF0L3VdjAKBggqhkjOPQQDAgNIADBFAiEA
        qPrQu553C/rRUfmheXBh8sZ0gh5+CzN+boTgzuHKTo8CIHoMZNoHdOWxfqBmRjrFrBmj4+vT8yFiCcJR5DwgMZxb
        """)
    static let other = certificate("""
        MIIBhjCCASygAwIBAgIUT8w4r5S+7TeOeXgHKlV9vprq1TswCgYIKoZIzj0EAwIwDzENMAsGA1UEAwwEaGVyYTAgFw0yNjExMDgxMjU4NTZaGA8yMTI2
        MTAxNTEyNTg1NlowDzENMAsGA1UEAwwEaGVyYTBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABDExxc0tnpM77NDPMQkpQ84GKu8KWpvCxgXWJOjiwnic
        tTKDycFXba+TjK8f7WJEPgRg/b8hkSMiNEeqF0gAQZOjZDBiMB0GA1UdDgQWBBTBcqg0e8V2ETWzW8iuBmIMm/dnsjAfBgNVHSMEGDAWgBTBcqg0e8V2
        ETWzW8iuBmIMm/dnsjAPBgNVHRMBAf8EBTADAQH/MA8GA1UdEQQIMAaHBH8AAAEwCgYIKoZIzj0EAwIDSAAwRQIhALbW3FeItVdiLh9hL6mW26jpTORL
        SvlD6fwal/Dsj0HTAiBrCvA+sKgIIYY8QGRMYTAzyWpMHdof9ScBOjpb0Qq10w==
        """)
    static let rsa = certificate("""
        MIIDEjCCAfqgAwIBAgIUJ/j5cMp1XZQSttnkotFO0i/r5bcwDQYJKoZIhvcNAQELBQAwDzENMAsGA1UEAwwEaGVyYTAgFw0yNjExMDgxMjU4NTZaGA8y
        MTI2MTAxNTEyNTg1NlowDzENMAsGA1UEAwwEaGVyYTCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBAJahov3FxVbgntEHafdq/18GCgGgbHy0
        Sdk4junipFOqqFkLUb5VRxom84Lnq7j2luoBvOkbQ6EZ8De6lLxMNnmyS9PKzpU5cGRw+Y1qlwG6AQHhW9k41fafWXPu4lsPGVoqhwigvRdVxbeGoo3i
        CKmKIK5CXv8l4HXPccbQa0QTn9guPGAsMxCQC8RA1zfpa9u94EMvDcp+j7yiaBCndHlF0SfnjnllrNAv4cvpWYpdPcw4pyTpU3cjgDq4NlE4e5cO6T2o
        QuvJILSfBRXYchJHhNDTrFFZCev1x1BcVCGMeuPQOxmjm9uZyL9x9idA4Pp2azon7/61vuyWtwKpTEECAwEAAaNkMGIwHQYDVR0OBBYEFFInltdFTJkp
        4Asuc36LbNf5XWipMB8GA1UdIwQYMBaAFFInltdFTJkp4Asuc36LbNf5XWipMA8GA1UdEwEB/wQFMAMBAf8wDwYDVR0RBAgwBocEfwAAATANBgkqhkiG
        9w0BAQsFAAOCAQEAjy3KcIvTPDhhPenbr2VzUaCMlaBfg1wyyaq9j3J/TjfDHgy8V8VEWPS+Z1LA4x7+/Um+umPZE1xXEUtGFkjBHRrI3NvkDIiuCKWd
        M7bzE6cnlNTFxwHdCSlYceXu+hAUSzQoNs9QpvCiSIaEwUsgySbKs2LqbL93iH8yhCOuSyqj5nN+1kWYucvQnPRIAR64BoU0wleRP2oeOFDLatYwdLcr
        EuybDa/56+mfd+t+FK6rjSx/IffvAdrHnwEQX5N9rQTK0DmvXJwTqtWTGbfn+SXPdCVdnXkvy9eQX1+47crJs2xe6OH0wSN073MGMZ3/OSyXTuJDQeTS
        sF+CASbmmA==
        """)
    static let caPin = "f8cdaebb1d23ae6d73dd5fb235de0ae01d1f262d32eca753aad0cc913786311a"
    static let leafPin = "48175c1d9f2f2987233995c3f9cb04230805311e28efce6fdea3be93223eeafd"
    static let otherPin = "8e903e9ce134e7046e0ea1f9ed7b02473e55842221eb69834f10ca91856e6b08"

    static func certificate(_ base64: String) -> SecCertificate {
        SecCertificateCreateWithData(nil, Data(base64Encoded: base64, options: .ignoreUnknownCharacters)! as CFData)!
    }

    /// A server trust for `chain`, the leaf first, under the SSL policy for `127.0.0.1`.
    func trust(_ chain: [SecCertificate]) throws -> SecTrust {
        var trust: SecTrust?
        let status = SecTrustCreateWithCertificates(chain as CFArray, SecPolicyCreateSSL(true, "127.0.0.1" as CFString), &trust)
        #expect(status == errSecSuccess)
        return try #require(trust)
    }

    @Test func theSessionIsTLS13WithoutCookiesOrCache() {
        let transport = PinnedTransport(lan: HostPort(host: "192.168.1.10", port: 7443), wg: HostPort(host: "10.100.0.1", port: 7443),
                                        pin: Self.leafPin)
        let configuration = transport.session.configuration
        #expect(configuration.tlsMinimumSupportedProtocolVersion == .TLSv13)
        #expect(configuration.httpCookieStorage == nil && !configuration.httpShouldSetCookies)
        #expect(configuration.httpCookieAcceptPolicy == .never)
        #expect(configuration.urlCache == nil && configuration.requestCachePolicy == .reloadIgnoringLocalCacheData)
        // A task delegate, which redirects reach.
        #expect(transport.session.delegate is URLSessionTaskDelegate)
    }

    @Test func theLeafAloneIsPinned() throws {
        // Nothing but the key is checked: no root trusts `ca`, `other` is self-signed, and both leaves match their pins.
        #expect(PinnedTransport.leafMatches(try trust([Self.leaf, Self.ca]), pin: Self.leafPin))
        #expect(PinnedTransport.leafMatches(try trust([Self.leaf]), pin: Self.leafPin))
        #expect(PinnedTransport.leafMatches(try trust([Self.other]), pin: Self.otherPin))
        #expect(PinnedTransport.leafMatches(try trust([Self.ca]), pin: Self.caPin))
        // The CA's key is in the chain, but it is not the leaf's.
        #expect(!PinnedTransport.leafMatches(try trust([Self.leaf, Self.ca]), pin: Self.caPin))
        #expect(!PinnedTransport.leafMatches(try trust([Self.other]), pin: Self.leafPin))
        // The pin is compared as the pairing gave it, in lowercase hex.
        #expect(!PinnedTransport.leafMatches(try trust([Self.leaf]), pin: Self.leafPin.uppercased()))
        #expect(!PinnedTransport.leafMatches(try trust([Self.leaf]), pin: ""))
    }

    @Test func aKeyWithoutAPinIsAMismatch() throws {
        let key = try #require(SecCertificateCopyKey(Self.rsa))
        #expect(CertificatePin.pin(publicKey: key) == nil)
        #expect(!PinnedTransport.leafMatches(try trust([Self.rsa]), pin: Self.leafPin))
        #expect(!PinnedTransport.leafMatches(try trust([Self.rsa]), pin: ""))
    }

    // MARK: The delegate's decisions (F11, M28)

    /// A protection space whose method and server trust are the test's, as a TLS handshake would give them.
    final class Space: URLProtectionSpace, @unchecked Sendable {
        private let method: String
        private let trust: SecTrust?

        init(method: String, trust: SecTrust?) {
            self.method = method
            self.trust = trust
            super.init(host: "127.0.0.1", port: 7443, protocol: NSURLProtectionSpaceHTTPS, realm: nil, authenticationMethod: method)
        }

        required init?(coder: NSCoder) { nil }

        override var authenticationMethod: String { method }
        override var serverTrust: SecTrust? { trust }
    }

    /// A challenge's sender, which the delegate never calls: it answers through its completion handler.
    final class NoSender: NSObject, URLAuthenticationChallengeSender {
        func use(_ credential: URLCredential, for challenge: URLAuthenticationChallenge) {}
        func continueWithoutCredential(for challenge: URLAuthenticationChallenge) {}
        func cancel(_ challenge: URLAuthenticationChallenge) {}
    }

    /// What the session's delegate answers a challenge of `method` with `trust`, for `pin`: its disposition, and whether it
    /// gave a credential.
    func answer(_ method: String, _ trust: SecTrust?, pin: String) -> (URLSession.AuthChallengeDisposition, Bool)? {
        let challenge = URLAuthenticationChallenge(
            protectionSpace: Space(method: method, trust: trust), proposedCredential: nil, previousFailureCount: 0,
            failureResponse: nil, error: nil, sender: NoSender())
        let given = Mutex<(URLSession.AuthChallengeDisposition, Bool)?>(nil)
        PinCheck(pin: pin).urlSession(URLSession(configuration: .ephemeral), didReceive: challenge) { disposition, credential in
            let gave = credential != nil
            given.withLock { $0 = (disposition, gave) }
        }
        return given.withLock { $0 }
    }

    /// A server's trust is taken only when its leaf holds the pinned key; any other server trust, one whose leaf has no pin
    /// (an RSA key) and one that comes with no trust at all among them, cancels the challenge, which ends the request. A
    /// challenge of another method gets the session's default handling. A mutant that turns the cancel into default handling,
    /// or takes every trust, fails here.
    @Test func theDelegateTakesOnlyTheTrustOfThePinnedLeafAndCancelsEveryOther() throws {
        let serverTrust = NSURLAuthenticationMethodServerTrust
        #expect(PinCheck.disposition(method: serverTrust, trust: try trust([Self.leaf, Self.ca]), pin: Self.leafPin).0 == .useCredential)
        #expect(PinCheck.disposition(method: serverTrust, trust: try trust([Self.leaf, Self.ca]), pin: Self.leafPin).1 != nil)
        for (chain, pin) in [([Self.other], Self.leafPin), ([Self.leaf, Self.ca], Self.caPin), ([Self.rsa], Self.leafPin),
                             ([Self.rsa], "")] {
            let (disposition, credential) = PinCheck.disposition(method: serverTrust, trust: try trust(chain), pin: pin)
            #expect(disposition == .cancelAuthenticationChallenge && credential == nil)
        }
        let (none, noCredential) = PinCheck.disposition(method: serverTrust, trust: nil, pin: Self.leafPin)
        #expect(none == .cancelAuthenticationChallenge && noCredential == nil)
        for method in [NSURLAuthenticationMethodClientCertificate, NSURLAuthenticationMethodHTTPBasic, NSURLAuthenticationMethodDefault] {
            let (disposition, credential) = PinCheck.disposition(method: method, trust: try trust([Self.leaf]), pin: Self.leafPin)
            #expect(disposition == .performDefaultHandling && credential == nil, "\(method)")
        }
        // The delegate answers each challenge so, once, through its completion handler.
        #expect(answer(serverTrust, try trust([Self.leaf]), pin: Self.leafPin).map { $0.0 == .useCredential && $0.1 } == true)
        #expect(answer(serverTrust, try trust([Self.other]), pin: Self.leafPin).map { $0.0 == .cancelAuthenticationChallenge && !$0.1 } == true)
        #expect(answer(serverTrust, try trust([Self.rsa]), pin: Self.leafPin).map { $0.0 == .cancelAuthenticationChallenge && !$0.1 } == true)
        #expect(answer(serverTrust, nil, pin: Self.leafPin).map { $0.0 == .cancelAuthenticationChallenge && !$0.1 } == true)
        #expect(answer(NSURLAuthenticationMethodHTTPBasic, nil, pin: Self.leafPin).map { $0.0 == .performDefaultHandling && !$0.1 } == true)
    }

    /// A redirect is refused: the delegate completes it with no request, so that its status comes back as hera's answer and
    /// nothing goes to the address it names.
    @Test func theDelegateFollowsNoRedirect() throws {
        let session = URLSession(configuration: .ephemeral)
        defer { session.invalidateAndCancel() }
        let from = try #require(URL(string: "https://192.168.1.10:7443/v1/sync"))
        let to = try #require(URL(string: "https://203.0.113.9:7443/v1/sync"))
        // Never resumed: the delegate is called directly.
        let task = session.dataTask(with: from)
        let response = try #require(HTTPURLResponse(url: from, statusCode: 302, httpVersion: "HTTP/1.1", headerFields: ["Location": to.absoluteString]))
        let followed = Mutex<Bool?>(nil)
        PinCheck(pin: Self.leafPin).urlSession(session, task: task, willPerformHTTPRedirection: response, newRequest: URLRequest(url: to)) { request in
            let next = request != nil
            followed.withLock { $0 = next }
        }
        #expect(followed.withLock { $0 } == false)
    }

    /// A `URLError` reads as `TransportError.from` maps it, `cancelled` as the certificate's refusal, unless the task that
    /// waited was itself cancelled, which is `CancellationError`; any other error stands.
    @Test func aCancelledWaitIsNoCertificatesRefusal() async throws {
        #expect(PinnedTransport.transportError(URLError(.cancelled)) as? TransportError == .pinMismatch)
        #expect(PinnedTransport.transportError(URLError(.timedOut)) as? TransportError == .lost)
        #expect(PinnedTransport.transportError(URLError(.cannotConnectToHost)) as? TransportError == .notConnected)
        struct Other: Error {}
        #expect(PinnedTransport.transportError(Other()) is Other)
        let waiting = Task {
            try? await Task.sleep(for: .seconds(60))
            return (PinnedTransport.transportError(URLError(.cancelled)) is CancellationError,
                    PinnedTransport.transportError(URLError(.timedOut)) is CancellationError,
                    PinnedTransport.transportError(Other()) is Other)
        }
        waiting.cancel()
        let (cancelled, timedOut, other) = await waiting.value
        #expect(cancelled && timedOut && other)
    }

    static let lan = HostPort(host: "192.168.1.10", port: 7443)

    func request(_ method: String = "GET", path: String, query: String = "", body: Data = Data()) -> HTTPRequest {
        let headers = ["Content-Digest": "sha-256=:x:", "Signature": "inbox=:y:"]
        return HTTPRequest(method: method, path: path, query: query, headers: headers, body: body)
    }

    func build(_ request: HTTPRequest, to address: HostPort = lan, timeout: Duration = .seconds(15)) throws -> URLRequest {
        try PinnedTransport.urlRequest(for: request, to: address, timeout: timeout)
    }

    @Test func theURLCarriesExactlyTheSignedPathAndQuery() throws {
        let query = QueryEncoding.encode([QueryItem("ids", "qna:7d0e4b1c9a2f,chat:48d63b54-1793914207"), QueryItem("q", "a b+&=%é")])
        let get = try build(request(path: "/v1/items", query: query), timeout: .seconds(3))
        let url = try #require(get.url)
        #expect(url.absoluteString == "https://192.168.1.10:7443/v1/items?" + query)
        #expect(url.path(percentEncoded: true) == "/v1/items" && url.query(percentEncoded: true) == query)
        #expect(get.httpMethod == "GET" && get.httpBody == nil && get.timeoutInterval == 3)
        #expect(get.value(forHTTPHeaderField: "Content-Digest") == "sha-256=:x:")
        #expect(get.value(forHTTPHeaderField: "Signature") == "inbox=:y:")
        #expect(get.cachePolicy == .reloadIgnoringLocalCacheData)

        let body = Data(#"{"hold_ms":3000}"#.utf8)
        let post = try build(request("POST", path: "/v1/items/stq:ingest-steward:ingest-2/more", body: body),
                             to: HostPort(host: "10.100.0.1", port: 7444), timeout: .milliseconds(15_250))
        // No query: no `?` at all, which is what C4.2's `"@query": ?` covers.
        #expect(post.url?.absoluteString == "https://10.100.0.1:7444/v1/items/stq:ingest-steward:ingest-2/more")
        #expect(post.httpMethod == "POST" && post.httpBody == body && post.timeoutInterval == 15.25)
    }

    @Test func whatURLComponentsWouldTrapOnIsALostRequest() throws {
        for path in ["/v1/items/a b", "/v1/items/a#b", "/v1/items/a?b", "/v1/items/a%zz", "/v1/items/a%2", "/v1/items/é", "v1/items", ""] {
            #expect(throws: TransportError.lost, "\(path)") { _ = try build(request(path: path)) }
        }
        for query in ["q=a b", "q=a#b", "q=%2", "q=%G0", "q=é"] {
            #expect(throws: TransportError.lost, "\(query)") { _ = try build(request(path: "/v1/history", query: query)) }
        }
        for port in [0, -1, 65_536] {
            let address = HostPort(host: "192.168.1.10", port: port)
            #expect(throws: TransportError.lost, "\(port)") { _ = try build(request(path: "/v1/sync"), to: address) }
        }
        #expect(throws: TransportError.lost) { _ = try build(request(path: "/v1/sync"), to: HostPort(host: "hera lan", port: 7443)) }
        // Everything RFC 3986 allows in a path segment and a query goes as it is.
        let path = "/!$&'()*+,-./0123456789:;=@ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz~%41%7a"
        let query = "!$&'()*+,-./0123456789:;=?@ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz~%41%7a"
        let url = try #require(try build(request(path: path, query: query)).url)
        #expect(url.path(percentEncoded: true) == path && url.query(percentEncoded: true) == query)
        #expect(try build(request(path: "/v1/sync"), to: HostPort(host: "192.168.1.10", port: 65_535)).url?.port == 65_535)
    }

    func lines(_ bytes: [UInt8]) -> [String] {
        var splitter = LineSplitter()
        return bytes.compactMap { splitter.feed($0) }
    }

    @Test func aStreamKeepsItsEmptyLines() {
        let stream = "id: 1043\nevent: item\ndata: {}\n\n: keepalive 2026-11-07T22:10:17.000Z\n\n"
        #expect(lines(Array(stream.utf8)) == ["id: 1043", "event: item", "data: {}", "", ": keepalive 2026-11-07T22:10:17.000Z", ""])
    }

    @Test func aLineEndsAtLFAtCRLFOrAtCR() {
        #expect(lines(Array("a\r\nb\rc\n\r\n\r\rd\n\ntail".utf8)) == ["a", "b", "c", "", "", "", "d", ""])
        #expect(lines(Array("no end".utf8)).isEmpty)
        #expect(lines(Array("\n".utf8)) == [""])
    }

    @Test func eachLineIsReadAsUTF8() {
        #expect(lines(Array("data: é ✓ 𝄞\n".utf8)) == ["data: é ✓ 𝄞"])
        #expect(lines([0x61, 0xFF, 0x62, 0x0A]) == ["a\u{FFFD}b"])
    }
}
