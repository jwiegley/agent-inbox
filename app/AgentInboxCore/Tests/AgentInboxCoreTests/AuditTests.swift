import Foundation
import Testing
@testable import AgentInboxCore

@Suite struct AuditTests {
    static let b1 = "2c8a995c328928f6b690413cb5e4c8070f65f275a7cc2aa573b9fd4fad0dae13", h1 = "a082696710ffad16784689a16a63a57d0b5fd400908122bb52781d1861b8c862"
    static let b2 = "b73f69eaf157bc399acb4b111cae77140471b00d64c716e47fc3cac75e4caff6", h2 = "23e197243b359ee3b640f5427dd928177819ec4f6b49b0953c7f2d2f66b7008b"
    func rec(_ seq: Int, _ body: String, _ hash: String, device: String? = nil, answer: String? = nil) -> AuditSummary {
        AuditSummary(seq: seq, bodySha256: body, hash: hash, op: "answer", deviceId: device, answerId: answer, messageId: nil)
    }

    @Test func vectorA1() {
        #expect(AuditChain.link(previousHex: AuditChain.genesis, bodySha256Hex: Self.b1) == Self.h1)
        #expect(AuditChain.verify([rec(1, Self.b1, Self.h1), rec(2, Self.b2, Self.h2)], from: .start) == .ok(AuditCheckpoint(seq: 2, hash: Self.h2)))
    }
    @Test func rewritesAndGapsBreak() {
        #expect(AuditChain.verify([rec(1, Self.b1, Self.h1), rec(2, Self.b2, Self.h1)], from: .start) == .broken(atSeq: 2))
        #expect(AuditChain.verify([rec(3, Self.b1, Self.h1)], from: .start) == .broken(atSeq: 3))
    }
    @Test func strangers() throws {
        let journal = MemoryAnswerJournal()
        try journal.record("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", kind: .answer, at: WireTime(millis: 0))
        try journal.record("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", kind: .answer, at: WireTime(millis: 9))   // a second record keeps the first and does not throw
        let records = [rec(1, Self.b1, Self.h1, device: "7c1e2b9a40d3", answer: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"),
                       rec(2, Self.b2, Self.h2, device: "7c1e2b9a40d3", answer: "aaaaaaaa-3c1d-4b8e-9a77-5d2c8e1f6b10"),
                       rec(3, Self.b2, Self.h2, device: "0123456789ab", answer: "bbbbbbbb-3c1d-4b8e-9a77-5d2c8e1f6b10")]
        #expect(try Strangers.find(records, ownDeviceId: "7c1e2b9a40d3", journal: journal).map(\.seq) == [2])
    }
    @Test func unseenDevices() {
        func dev(_ id: String, _ state: DeviceState) -> Device {
            Device(deviceId: id, name: id, platform: "ios", keyStorage: "secure-enclave", state: state, awaiting: [],
                   pairedAt: nil, revokedAt: nil, approvedBy: "terminal", sigKeySha256: "", rosterKeySha256: "", build: nil)
        }
        let roster = [dev("7c1e2b9a40d3", .active), dev("111111111111", .active), dev("222222222222", .active),
                      dev("333333333333", .pending), dev("444444444444", .revoked)]
        #expect(RosterWatch.unseen(roster, known: ["111111111111"], ownDeviceId: "7c1e2b9a40d3").map(\.deviceId) == ["222222222222"])
    }
    @Test func alarmsByIdAndText() {
        let at = WireTime(millis: 0)
        let chain = DeviceAlarm.chainBroken(seq: 906, at: at)
        #expect(chain.id == "chain:906" && chain.text == "The audit chain broke at record 906.")
        let stranger = DeviceAlarm.stranger(id: "aaaaaaaa-3c1d-4b8e-9a77-5d2c8e1f6b10", deviceName: "iPhone", at: at)
        #expect(stranger.id == "stranger:aaaaaaaa-3c1d-4b8e-9a77-5d2c8e1f6b10" && stranger.text == "An answer was recorded in your iPhone's name that it did not send")
        let iPad = Device(deviceId: "222222222222", name: "iPad", platform: "ipados", keyStorage: "secure-enclave", state: .active, awaiting: [],
                          pairedAt: nil, revokedAt: nil, approvedBy: "terminal", sigKeySha256: "", rosterKeySha256: "", build: nil)
        let unseen = DeviceAlarm.unseen(iPad, at: at)
        #expect(unseen.id == "unseen:222222222222" && unseen.text == "A device you did not approve is enrolled: iPad")
        let faceID = DeviceAlarm.faceIDChanged(at: at)
        #expect(faceID.id == "faceid" && faceID.text == "Face ID changed: re-pair to approve or revoke devices")
    }
}
