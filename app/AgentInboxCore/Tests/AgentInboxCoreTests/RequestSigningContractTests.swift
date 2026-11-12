import CryptoKit
import Foundation
import Testing
import AgentInboxCore

/// What `RequestSigningTests` leaves open about C4: that the query is signed (CC-25), that `verify` refuses whatever is not a
/// good signature in C4.1's form, the header names, what a software key signs and gives back, fresh nonces, and C4.2's
/// encoding of every ASCII byte.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20): every
/// type and member the plan's interface for request signing lists is used here.
@Suite struct RequestSigningContractTests {
    // Vector S1 (C12), written out again so that this suite stands alone.
    static let path = "/v1/items/qna:2b3b5c56de32/answer"
    static let body = #"{"answer_id":"0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10","choice":"1","condition":null,"display_digest":"3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a","given_at":"2026-11-07T22:20:05.123Z","hold_ms":3000,"outbox":false,"path":"screen"}"#
    static let digest = "sha-256=:8SIc4BlJkgfErkN6UTkgVJMsYI0u2+41hA6+W+A/1zY=:"
    static let params = #"("@method" "@path" "@query" "content-digest");created=1794090005;keyid="7c1e2b9a40d3.sig";nonce="NmkxjQ3gLBio8-S9irAVuQ""#
    static let signature = "inbox=:3EpWDarkw3uWk4rHluHZqR5CD/s49oF+em/UBgQDQew40tiAne2zwdooZkazK16UX8bqL1v3GxzdLiKnHznAAw==:"
    static let base = RequestSigning.signatureBase(method: "POST", path: path, query: "", contentDigest: digest, params: params)
    static let generator = Data(hex: "046b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c2964fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5")!
    static let scalarOne = Data(repeating: 0, count: 31) + Data([1])
    static let scalarTwo = Data(repeating: 0, count: 31) + Data([2])

    @Test func signReproducesVectorS1ButItsRandomizedSignature() async throws {
        let h = try await RequestSigning.sign(method: "POST", path: Self.path, query: "", body: Data(Self.body.utf8), keyId: "7c1e2b9a40d3.sig",
                                              created: 1_794_090_005, nonce: "NmkxjQ3gLBio8-S9irAVuQ", key: try SoftwareSigningKey(rawScalar: Self.scalarOne))
        #expect(h.contentDigest == Self.digest && h.signatureInput == "inbox=" + Self.params)
        #expect(h.fields == ["Content-Digest": Self.digest, "Signature-Input": "inbox=" + Self.params, "Signature": h.signature])
        #expect(RequestSigning.verify(base: Self.base, signatureHeader: h.signature, publicKeyX963: Self.generator))
    }

    @Test func theQueryIsSigned() async throws {
        let params = RequestSigning.signatureParams(created: 1_794_090_005, keyId: "7c1e2b9a40d3.sig", nonce: "NmkxjQ3gLBio8-S9irAVuQ")
        let base = RequestSigning.signatureBase(method: "GET", path: "/v1/sync", query: "after=0&limit=500",
                                               contentDigest: RequestSigning.contentDigest(Data()), params: params)
        #expect(base == Data("""
            "@method": GET
            "@path": /v1/sync
            "@query": ?after=0&limit=500
            "content-digest": sha-256=:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=:
            "@signature-params": ("@method" "@path" "@query" "content-digest");created=1794090005;keyid="7c1e2b9a40d3.sig";nonce="NmkxjQ3gLBio8-S9irAVuQ"
            """.utf8))
        let key = SoftwareSigningKey()
        let h = try await RequestSigning.sign(method: "GET", path: "/v1/sync", query: "after=0&limit=500", body: Data(), keyId: "7c1e2b9a40d3.sig",
                                              created: 1_794_090_005, nonce: "NmkxjQ3gLBio8-S9irAVuQ", key: key)
        #expect(RequestSigning.verify(base: base, signatureHeader: h.signature, publicKeyX963: key.publicKeyX963))
        let otherQuery = RequestSigning.signatureBase(method: "GET", path: "/v1/sync", query: "after=1&limit=500",
                                                     contentDigest: h.contentDigest, params: params)
        #expect(!RequestSigning.verify(base: otherQuery, signatureHeader: h.signature, publicKeyX963: key.publicKeyX963))
    }

    @Test func verifyRefusesAnotherKeyOrBase() throws {
        #expect(RequestSigning.verify(base: Self.base, signatureHeader: Self.signature, publicKeyX963: Self.generator))
        let scalarTwo = try SoftwareSigningKey(rawScalar: Self.scalarTwo).publicKeyX963
        #expect(!RequestSigning.verify(base: Self.base, signatureHeader: Self.signature, publicKeyX963: scalarTwo))
        let text = String(decoding: Self.base, as: UTF8.self)
        for base in [Self.base + Data("\n".utf8), Data(Self.base.dropLast()), Data(text.replacingOccurrences(of: "POST", with: "PUT").utf8)] {
            #expect(!RequestSigning.verify(base: base, signatureHeader: Self.signature, publicKeyX963: Self.generator))
        }
        let compressed = try P256.Signing.PublicKey(x963Representation: Self.generator).compressedRepresentation
        for key in [Data(), Data(Self.generator.dropFirst()), compressed, Data([4]) + Data(repeating: 1, count: 64)] {
            #expect(!RequestSigning.verify(base: Self.base, signatureHeader: Self.signature, publicKeyX963: key))
        }
    }

    @Test func verifyTakesTheSignatureHeaderOnlyInItsOneForm() {
        let b64 = String(Self.signature.dropFirst("inbox=:".count).dropLast())
        let raw = Data(base64Encoded: b64)!
        let sThenR = (raw.suffix(32) + raw.prefix(32)).base64EncodedString()
        let urlAlphabet = b64.replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
        #expect(b64.count == 88 && raw.count == 64 && urlAlphabet != b64)
        let headers = [
            ":\(b64):", "sig1=:\(b64):", "inbox=:\(b64)", "inbox=\(b64)", " inbox=:\(b64):", "inbox=:\(b64): ", "inbox=:\(b64.dropLast(2)):",
            "inbox=:\(urlAlphabet):", "inbox=:\(Data(count: 63).base64EncodedString()):", "inbox=:\(Data(count: 64).base64EncodedString()):",
            "inbox=:\(sThenR):", "inbox=:\(b64):, inbox=:\(b64):",
            // Foundation decodes a third `=` to the same 64 bytes; C4.1's grammar refuses it.
            "inbox=:\(b64)=:",
        ]
        for header in headers {
            #expect(!RequestSigning.verify(base: Self.base, signatureHeader: header, publicKeyX963: Self.generator), "\(header)")
        }
    }

    @Test func aSoftwareKeySignsTheSHA256OfTheMessageAsRawRAndS() async throws {
        let key: any SigningKey = SoftwareSigningKey()
        let message = Data("x".utf8)
        let raw = try await key.signature(for: message)
        #expect(raw.count == 64 && key.publicKeyX963.count == 65 && key.publicKeyX963.first == 0x04)
        let publicKey = try P256.Signing.PublicKey(x963Representation: key.publicKeyX963)
        #expect(publicKey.isValidSignature(try P256.Signing.ECDSASignature(rawRepresentation: raw), for: SHA256.hash(data: message)))
        #expect(SoftwareSigningKey().publicKeyX963 != key.publicKeyX963)
    }

    @Test func aSoftwareKeyGivesBackItsScalarAndRefusesOneOutOfRange() throws {
        let key = SoftwareSigningKey()
        #expect(key.rawRepresentation.count == 32)
        #expect(try SoftwareSigningKey(rawScalar: key.rawRepresentation).publicKeyX963 == key.publicKeyX963)
        #expect(try SoftwareSigningKey(rawScalar: Self.scalarOne).rawRepresentation == Self.scalarOne)
        // P1's roster_key is the point of the scalar 2.
        #expect(RequestSigning.base64url(try SoftwareSigningKey(rawScalar: Self.scalarTwo).publicKeyX963)
                == "BHzyexiNA09-ilI4AwS1GsPAiWnid_IbNaYLSPxHZpl4B3dVENuO0EApPZrGn3Qw27p9reY86YIpngS3nSJ4c9E")
        let groupOrder = Data(hex: "ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551")!
        for scalar in [Data(count: 32), groupOrder, Data(repeating: 0xff, count: 32), Data(count: 30) + Data([1]), Data(count: 32) + Data([1])] {
            #expect(throws: (any Error).self, "\(scalar.hex)") { try SoftwareSigningKey(rawScalar: scalar) }
        }
    }

    @Test func everyNonceIsNewAndSpellsSixteenBytes() {
        let nonces = (0..<64).map { _ in RequestSigning.newNonce() }
        #expect(Set(nonces).count == nonces.count)
        for nonce in nonces {
            let standard = nonce.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/") + "=="
            #expect(nonce.wholeMatch(of: /[A-Za-z0-9_-]{22}/) != nil && Data(base64Encoded: standard)?.count == 16, "\(nonce)")
        }
    }

    @Test func base64urlHasTheURLAlphabetAndNoPadding() {
        #expect(RequestSigning.base64url(Data()) == "")
        #expect(RequestSigning.base64url(Data([0xfb])) == "-w")
        #expect(RequestSigning.base64url(Data([0xfb, 0xff])) == "-_8")
        #expect(RequestSigning.base64url(Data([0xfb, 0xff, 0xbf])) == "-_-_")
    }

    @Test func everyKeyIdFormFitsTheGatewaysGrammar() throws {
        let pair = "pair:" + RequestSigning.base64url(try SoftwareSigningKey(rawScalar: Self.scalarOne).publicKeyX963)
        #expect(pair.count == 92)
        for keyId in ["7c1e2b9a40d3.sig", "7c1e2b9a40d3.roster", pair] {
            let input = "inbox=" + RequestSigning.signatureParams(created: 1_794_090_005, keyId: keyId, nonce: RequestSigning.newNonce())
            let match = input.wholeMatch(of: /inbox=\("@method" "@path" "@query" "content-digest"\);created=([0-9]{10});keyid="([A-Za-z0-9._:-]{1,120})";nonce="([A-Za-z0-9_-]{22})"/)
            #expect(match.map { String($0.2) } == keyId)
        }
    }

    @Test func queryEncodingOfEveryASCIIByte() {
        let kept = Set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~:,".unicodeScalars)
        for byte in UInt8(0x00)...UInt8(0x7F) {
            let scalar = Unicode.Scalar(byte)
            let expected = kept.contains(scalar) ? String(scalar) : "%" + (byte < 0x10 ? "0" : "") + String(byte, radix: 16, uppercase: true)
            #expect(QueryEncoding.encode([QueryItem(String(scalar), String(scalar))]) == expected + "=" + expected, "\(byte)")
        }
    }

    @Test func queryEncodingKeepsTheItemsTextAndOrder() {
        #expect(QueryEncoding.encode([]) == "")
        #expect(QueryEncoding.encode([QueryItem("q", "")]) == "q=")
        #expect(QueryEncoding.encode([QueryItem("q", "e\u{301} \u{E9} \u{1F642}")]) == "q=e%CC%81%20%C3%A9%20%F0%9F%99%82")
        #expect(QueryEncoding.encode([QueryItem("b", "1"), QueryItem("a", "2")]) == "b=1&a=2")
        #expect(QueryEncoding.encode([QueryItem("after", "0"), QueryItem("limit", "500"), QueryItem("audit_after", "0"), QueryItem("build", "dev")])
                == "after=0&limit=500&audit_after=0&build=dev")
        #expect(QueryEncoding.encode([QueryItem("since", "2026-10-08T22:20:05.123Z")]) == "since=2026-10-08T22:20:05.123Z")
        #expect(QueryItem("q", "x") == QueryItem("q", "x") && QueryItem("q", "x") != QueryItem("x", "q"))
    }
}
