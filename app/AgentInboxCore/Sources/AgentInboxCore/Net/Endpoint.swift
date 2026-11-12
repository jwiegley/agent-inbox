/// The key that signs a call, and the key id it signs under (C4.4, CC-26).
public enum SignWith: Sendable {
    /// `sig`, under `<device>.sig`: every call but the ones below.
    case sig
    /// `roster`, under `<device>.roster`: approving a device, revoking one, and resetting the breaker.
    case roster
    /// `sig`, under `pair:` and the key's point in base64url: a pairing, which the gateway verifies before the device has an id.
    case pairing
    /// `sig`, under `<device>.sig`: a rekey after a Face ID change, which posts to the pairing call (C6.4).
    case rekey
}

/// One call of C3: what goes to hera, which key signs it, whether it may be sent again, and what it answers with, as
/// `Response`. `Endpoints.swift` makes one for each call.
public struct Endpoint<Response: Decodable & Sendable>: Sendable {
    /// `GET`, `POST` or `DELETE`.
    public let method: String
    /// The path as sent and signed. Ids go in as they are: every id alphabet of C0.5 is legal in a path segment.
    public let path: String
    /// The query's items in order, which `QueryEncoding` turns into the query that is sent and signed.
    public let query: [QueryItem]
    /// The body, sent as its canonical JSON (C5.2); `nil` for a call that sends none, every GET and DELETE.
    public let body: JSONValue?
    public let signWith: SignWith
    /// Whether the call may go to the other listener after an attempt that may have reached hera (`TransportError.lost`):
    /// true for the reads, and for the writes whose repeat changes nothing, an answer, a message or a resend among them,
    /// which hera binds to their ids and replays (CC-18).
    public let idempotent: Bool
    /// The id of its own under which the device signs this call, and what it names (C0.5). The client records it in the
    /// journal before it signs, so the audit never shows one of the device's own answers as a stranger (§12.9).
    public let journal: (id: String, kind: JournalKind)?

    public init(
        method: String, path: String, query: [QueryItem], body: JSONValue?, signWith: SignWith, idempotent: Bool,
        journal: (id: String, kind: JournalKind)?
    ) {
        self.method = method
        self.path = path
        self.query = query
        self.body = body
        self.signWith = signWith
        self.idempotent = idempotent
        self.journal = journal
    }
}
