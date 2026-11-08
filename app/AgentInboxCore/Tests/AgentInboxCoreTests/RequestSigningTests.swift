import CryptoKit
import Foundation
import Testing
@testable import AgentInboxCore

@Suite struct RequestSigningTests {
    static let body = #"{"answer_id":"0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10","choice":"1","condition":null,"display_digest":"3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a","given_at":"2026-11-07T22:20:05.123Z","hold_ms":3000,"outbox":false,"path":"screen"}"#
    static let params = #"("@method" "@path" "@query" "content-digest");created=1794090005;keyid="7c1e2b9a40d3.sig";nonce="NmkxjQ3gLBio8-S9irAVuQ""#
    static let signature = "inbox=:3EpWDarkw3uWk4rHluHZqR5CD/s49oF+em/UBgQDQew40tiAne2zwdooZkazK16UX8bqL1v3GxzdLiKnHznAAw==:"
    static let generator = "046b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c2964fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5"

    @Test func contentDigests() {
        #expect(RequestSigning.contentDigest(Data()) == "sha-256=:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=:")
        #expect(RequestSigning.contentDigest(Data(Self.body.utf8)) == "sha-256=:8SIc4BlJkgfErkN6UTkgVJMsYI0u2+41hA6+W+A/1zY=:")
    }

    @Test func vectorS1() {
        #expect(RequestSigning.signatureParams(created: 1_794_090_005, keyId: "7c1e2b9a40d3.sig", nonce: "NmkxjQ3gLBio8-S9irAVuQ") == Self.params)
        let base = RequestSigning.signatureBase(method: "POST", path: "/v1/items/qna:2b3b5c56de32/answer", query: "",
                                               contentDigest: "sha-256=:8SIc4BlJkgfErkN6UTkgVJMsYI0u2+41hA6+W+A/1zY=:", params: Self.params)
        #expect(base.count == 285)
        #expect(SHA256.hash(data: base).hex == "4ccabcd09319bf1d7c909b039e424635a5f34fdc0186944d0e2ce8543d30bbfa")
        #expect(RequestSigning.verify(base: base, signatureHeader: Self.signature, publicKeyX963: Data(hex: Self.generator)!))
    }

    @Test func scalarOneKey() throws {
        let key = try SoftwareSigningKey(rawScalar: Data(repeating: 0, count: 31) + Data([1]))
        #expect(key.publicKeyX963.hex == Self.generator)
        #expect(RequestSigning.base64url(key.publicKeyX963) == "BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU")
    }

    @Test func signsWhatItVerifies() async throws {
        let key = SoftwareSigningKey()
        let nonce = RequestSigning.newNonce()
        #expect(nonce.wholeMatch(of: /[A-Za-z0-9_-]{22}/) != nil)
        let h = try await RequestSigning.sign(method: "GET", path: "/v1/sync", query: "after=0&limit=500", body: Data(),
                                              keyId: "7c1e2b9a40d3.sig", created: 1_794_090_005, nonce: nonce, key: key)
        #expect(h.signatureInput.wholeMatch(of: /inbox=\("@method" "@path" "@query" "content-digest"\);created=([0-9]{10});keyid="([A-Za-z0-9._:-]{1,120})";nonce="([A-Za-z0-9_-]{22})"/) != nil)
        #expect(h.signature.wholeMatch(of: /inbox=:([A-Za-z0-9+\/]{86}==):/) != nil)
        let base = RequestSigning.signatureBase(method: "GET", path: "/v1/sync", query: "after=0&limit=500",
                                               contentDigest: h.contentDigest, params: String(h.signatureInput.dropFirst(6)))
        #expect(RequestSigning.verify(base: base, signatureHeader: h.signature, publicKeyX963: key.publicKeyX963))
    }

    @Test func queryEncoding() {
        #expect(QueryEncoding.encode([QueryItem("after", "1042"), QueryItem("ids", "qna:a,qna:b"), QueryItem("q", "café x+y")])
                == "after=1042&ids=qna:a,qna:b&q=caf%C3%A9%20x%2By")
    }
}
