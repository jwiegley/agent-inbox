import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The device's two keys stand apart (ruling 10b P3; §13.3, C4.4). `roster` is bound to the faces Face ID enrolled when it
/// was made, so CryptoKit may refuse to restore it once that enrolment changes; `sig` has no such condition. Every call but
/// the three roster calls therefore takes `sig` alone, through `KeyRing.signingKey()` and `DeviceIdentity.signingKey()`, and
/// a `roster` key that cannot be restored stops only the roster calls. A later pairing's commit never leaves the store
/// holding the staged `sig` beside the enrolled `roster`: when `roster`'s write fails, the enrolled `sig` record is written
/// back, and the pair stays staged for the commit to be retried.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@Suite struct SigningKeyAloneTests {
    static let device = "7c1e2b9a40d3"

    struct Refused: Error {}

    /// Restores `sig` and refuses to restore `roster`, as CryptoKit may refuse a biometry-bound key after Face ID's
    /// enrolment has changed.
    struct RosterRefused: KeyFactory {
        var storage: KeyStorageKind { .software }
        func make(_ slot: KeySlot) throws -> (key: any SigningKey, persisted: Data) { try SoftwareKeyFactory().make(slot) }
        func restore(_ slot: KeySlot, from persisted: Data) throws -> any SigningKey {
            guard slot == .sig else { throw Refused() }
            return try SoftwareKeyFactory().restore(slot, from: persisted)
        }
    }

    /// The device's identity over a key ring, as the app holds one: `sig` alone for every call but the roster calls, and both
    /// keys for those.
    struct RingIdentity: DeviceIdentity {
        let ring: KeyRing
        func deviceId() async -> String? { SigningKeyAloneTests.device }
        func keys() async throws -> DeviceKeys { try ring.current() }
        func signingKey() async throws -> any SigningKey { try ring.signingKey() }
    }

    func points(_ keys: DeviceKeys) -> [Data] {
        [keys.sig.publicKeyX963, keys.roster.publicKeyX963]
    }

    /// The records the store keeps for `sig` and `roster`, byte for byte.
    func records(_ store: any SecretStore) throws -> [Data?] {
        [try store.read("sig"), try store.read("roster")]
    }

    // MARK: The key ring

    @Test func theSigningKeyComesAloneWhenTheRosterKeyCannotBeRestored() throws {
        let store = MemorySecretStore()
        let enrolled = try KeyRing(store: store, factory: SoftwareKeyFactory()).current()
        let kept = try records(store)
        let ring = KeyRing(store: store, factory: RosterRefused())
        #expect(try ring.signingKey().publicKeyX963 == enrolled.sig.publicKeyX963)
        #expect(throws: Refused.self) { try ring.current() }
        // Neither call made a key: `roster`'s record waits for the rekey that replaces it (C6.4).
        #expect(try records(store) == kept)
    }

    @Test func theSigningKeyIsTheOneCurrentGivesUntilAPairingIsCommitted() throws {
        let ring = KeyRing(store: MemorySecretStore(), factory: SoftwareKeyFactory())
        // At first launch it is made and kept, as `current()` would make it.
        let first = try ring.signingKey()
        let enrolled = try ring.current()
        #expect(first.publicKeyX963 == enrolled.sig.publicKeyX963)
        let staged = try ring.keysForPairing(enrolledBefore: true)
        #expect(try ring.signingKey().publicKeyX963 == enrolled.sig.publicKeyX963)
        try ring.commitPairing()
        #expect(try ring.signingKey().publicKeyX963 == staged.sig.publicKeyX963)
    }

    @Test func aCommitWhoseRosterWriteFailsLeavesTheEnrolledPair() throws {
        let store = KeyRingStagingTests.FlakyStore()
        let ring = KeyRing(store: store, factory: SoftwareKeyFactory())
        let enrolled = try ring.current()
        let kept = try records(store)
        let staged = try ring.keysForPairing(enrolledBefore: true)
        store.failNextWriteOf.withLock { $0 = "roster" }
        #expect(throws: KeyRingStagingTests.Refused.self) { try ring.commitPairing() }
        // The enrolled `sig` was written back: no mixed pair, in this ring or after a relaunch.
        #expect(points(try ring.current()) == points(enrolled))
        #expect(try records(store) == kept)
        #expect(points(try KeyRing(store: store, factory: SoftwareKeyFactory()).current()) == points(enrolled))
        // The pair stays staged until both records are written, so the commit, retried, adopts it.
        try ring.commitPairing()
        #expect(points(try ring.current()) == points(staged))
        #expect(points(try KeyRing(store: store, factory: SoftwareKeyFactory()).current()) == points(staged))
    }

    @Test func aDiscardAfterAFailedCommitLeavesTheEnrolledPair() throws {
        let store = KeyRingStagingTests.FlakyStore()
        let ring = KeyRing(store: store, factory: SoftwareKeyFactory())
        let enrolled = try ring.current()
        _ = try ring.keysForPairing(enrolledBefore: true)
        store.failNextWriteOf.withLock { $0 = "roster" }
        #expect(throws: KeyRingStagingTests.Refused.self) { try ring.commitPairing() }
        ring.discardPairing()
        try ring.commitPairing()
        #expect(points(try ring.current()) == points(enrolled))
        #expect(points(try KeyRing(store: store, factory: SoftwareKeyFactory()).current()) == points(enrolled))
    }

    @Test func aFailedCommitAfterTheKeysWereDiscardedLeavesNoKey() throws {
        // A revocation discarded the enrolled keys while a pairing was in flight, so there is no `sig` record to write back.
        let store = KeyRingStagingTests.FlakyStore()
        let ring = KeyRing(store: store, factory: SoftwareKeyFactory())
        _ = try ring.current()
        let staged = try ring.keysForPairing(enrolledBefore: true)
        try ring.discard()
        store.failNextWriteOf.withLock { $0 = "roster" }
        #expect(throws: KeyRingStagingTests.Refused.self) { try ring.commitPairing() }
        #expect(try records(store) == [nil, nil])
        try ring.commitPairing()
        #expect(points(try ring.current()) == points(staged))
    }

    // MARK: The calls

    /// Whether `request`'s signature verifies under the public key `point`, over C4.2's base rebuilt from what was sent.
    func verifies(_ request: HTTPRequest, _ point: Data) -> Bool {
        guard let input = request.headers["Signature-Input"], input.hasPrefix("inbox="), let digest = request.headers["Content-Digest"],
              let signature = request.headers["Signature"]
        else { return false }
        let base = RequestSigning.signatureBase(method: request.method, path: request.path, query: request.query, contentDigest: digest,
                                                params: String(input.dropFirst("inbox=".count)))
        return RequestSigning.verify(base: base, signatureHeader: signature, publicKeyX963: point)
    }

    func keyId(_ request: HTTPRequest) -> String? {
        request.headers["Signature-Input"]?.firstMatch(of: /keyid="([^"]+)"/).map { String($0.1) }
    }

    func pairBody(_ keys: DeviceKeys, rekey: String?) -> PairBody {
        PairBody(code: "day6-mTEWr8OgGabwfPAjg", name: "iPhone", platform: "simulator", model: "iPhone17,1", os: "26.4",
                 keyStorage: "software", sigKey: RequestSigning.base64url(keys.sig.publicKeyX963),
                 rosterKey: RequestSigning.base64url(keys.roster.publicKeyX963),
                 build: BuildReport(commit: "dev", profileExpiresAt: nil), rekey: rekey)
    }

    @Test func aRosterKeyThatCannotBeRestoredStopsOnlyTheRosterCalls() async throws {
        let store = MemorySecretStore()
        let enrolled = try KeyRing(store: store, factory: SoftwareKeyFactory()).current()
        let t = ScriptedTransport()
        let identity = RingIdentity(ring: KeyRing(store: store, factory: RosterRefused()))
        let client = GatewayClient(transport: t, identity: identity, journal: nil, now: { Date(timeIntervalSince1970: 1_794_090_005) })
        // Every call but the roster calls goes, signed by the enrolled `sig`: a sync, a write, a pairing and a rekey.
        _ = try? await client.call(.sync(after: 0, limit: 500, auditAfter: 0, build: BuildReport(commit: "dev", profileExpiresAt: nil)))
        _ = try? await client.call(.more(itemId: "stq:ingest-steward:ingest-2", body: HoldBody(holdMs: 3000)))
        _ = try? await client.call(.pair(pairBody(enrolled, rekey: nil)))
        _ = try? await client.call(.pair(pairBody(enrolled, rekey: Self.device)))
        // The roster calls cannot be signed, and nothing of them is sent.
        await #expect(throws: Refused.self) { _ = try await client.call(.approveDevice(id: "111111111111")) }
        await #expect(throws: Refused.self) { _ = try await client.call(.revokeDevice(id: "111111111111")) }
        await #expect(throws: Refused.self) { _ = try await client.call(.resetBreaker()) }
        let sig = enrolled.sig.publicKeyX963, own = "\(Self.device).sig"
        #expect(t.sent.map(\.request.path) == ["/v1/sync", "/v1/items/stq:ingest-steward:ingest-2/more", "/v1/pair", "/v1/pair"])
        #expect(t.sent.map { keyId($0.request) } == [own, own, "pair:" + RequestSigning.base64url(sig), own])
        #expect(t.sent.allSatisfy { verifies($0.request, sig) })
    }
}
