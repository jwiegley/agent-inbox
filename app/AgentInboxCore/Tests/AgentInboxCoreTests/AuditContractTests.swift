import CryptoKit
import Foundation
import Testing
import AgentInboxCore

/// What `AuditTests` leaves open about the audit chain, the answer journal, the roster watch and the device's alarms (§12.9,
/// §13.3, C2.4, C4.5, C11.8):
/// - A1's bodies are the canonical JSON of their records, and each link holds on its own;
/// - verification goes on from a stored checkpoint, and from `audit.base` exactly when the checkpoint lies below it (with
///   C2.4's alarm when that checkpoint is above 0, which AuditBaseTests covers);
/// - every way a page breaks the chain names its first bad record: a hash in another spelling or none at all, and a seq at
///   the edge of `Int`, which breaks without trapping;
/// - strangers come by either id, only from this device's records, in order, and a journal that cannot be read throws;
/// - the roster's states and order; each alarm field by field; names and numbers in the lines as they stand;
/// - and the raw values and round trips of what the store keeps.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@Suite struct AuditContractTests {
    // Vector A1 (C12), then two more links computed in Python (`python3 -I`) by C4.5's formula, over the SHA-256 of
    // {"op":"answer","seq":3} and of {"op":"message","seq":4}.
    static let b1 = "2c8a995c328928f6b690413cb5e4c8070f65f275a7cc2aa573b9fd4fad0dae13"
    static let h1 = "a082696710ffad16784689a16a63a57d0b5fd400908122bb52781d1861b8c862"
    static let b2 = "b73f69eaf157bc399acb4b111cae77140471b00d64c716e47fc3cac75e4caff6"
    static let h2 = "23e197243b359ee3b640f5427dd928177819ec4f6b49b0953c7f2d2f66b7008b"
    static let b3 = "a8b1180f545a3faadac1dcea7fd747c47df219bb5008b0700e4d9b68761ac11f"
    static let h3 = "23b1842e4f306ce1bb629f2de3f102f56f35d4f071bf0dc038b5c568079e3276"
    static let b4 = "ff8ceda1b50bddc5921e6c4b26c7513487cac705c69816f90f22fc39fa5f4860"
    static let h4 = "dbc9d78b131b41274fd322326cef371895a9c606948f8defd8ba42599fb524ec"

    static let own = "7c1e2b9a40d3", other = "0123456789ab"
    static let answered = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", sent = "1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d"
    static let resent = "9f8e7d6c-5b4a-4c3d-9e2f-1a0b9c8d7e6f", unknown = "aaaaaaaa-3c1d-4b8e-9a77-5d2c8e1f6b10"
    static let at = WireTime(string: "2026-11-07T22:20:05.311Z")!

    func rec(_ seq: Int, _ body: String, _ hash: String, op: String = "answer", device: String? = nil, answer: String? = nil,
             message: String? = nil) -> AuditSummary {
        AuditSummary(seq: seq, bodySha256: body, hash: hash, op: op, deviceId: device, answerId: answer, messageId: message)
    }

    var r1: AuditSummary { rec(1, Self.b1, Self.h1, op: "pair") }
    var r2: AuditSummary { rec(2, Self.b2, Self.h2) }
    var r3: AuditSummary { rec(3, Self.b3, Self.h3) }
    var r4: AuditSummary { rec(4, Self.b4, Self.h4, op: "message") }

    func device(_ id: String, _ state: DeviceState, name: String = "iPad") -> Device {
        Device(deviceId: id, name: name, platform: "ipados", keyStorage: "secure-enclave", state: state, awaiting: [],
               pairedAt: nil, revokedAt: nil, approvedBy: "device:\(Self.own)", sigKeySha256: "", rosterKeySha256: "", build: nil)
    }

    // MARK: The chain (C4.5, C2.4)

    @Test func vectorA1sBodiesAreCanonicalJSONAndEachLinkHoldsAlone() {
        let pair = CanonicalJSON.encode(.object(["seq": .int(1), "op": .string("pair")]))
        let answer = CanonicalJSON.encode(.object(["seq": .int(2), "op": .string("answer")]))
        #expect(String(decoding: pair, as: UTF8.self) == #"{"op":"pair","seq":1}"#)
        #expect(SHA256.hash(data: pair).hex == Self.b1 && SHA256.hash(data: answer).hex == Self.b2)
        #expect(AuditChain.genesis == String(repeating: "0", count: 64))
        #expect(AuditCheckpoint.start.seq == 0 && AuditCheckpoint.start.hash == AuditChain.genesis)
        #expect(AuditChain.link(previousHex: Self.h1, bodySha256Hex: Self.b2) == Self.h2)
        #expect(AuditChain.link(previousHex: Self.h2, bodySha256Hex: Self.b3) == Self.h3)
        #expect(AuditChain.link(previousHex: Self.h3, bodySha256Hex: Self.b4) == Self.h4)
    }

    @Test func verificationGoesOnFromAStoredCheckpoint() {
        #expect(AuditChain.verify([r1, r2, r3, r4], from: .start) == .ok(AuditCheckpoint(seq: 4, hash: Self.h4)))
        #expect(AuditChain.verify([r3, r4], from: AuditCheckpoint(seq: 2, hash: Self.h2)) == .ok(AuditCheckpoint(seq: 4, hash: Self.h4)))
        #expect(AuditChain.verify([r2], from: AuditCheckpoint(seq: 1, hash: Self.h1)) == .ok(AuditCheckpoint(seq: 2, hash: Self.h2)))
        // A page without records leaves the checkpoint where it was.
        #expect(AuditChain.verify([], from: AuditCheckpoint(seq: 2, hash: Self.h2)) == .ok(AuditCheckpoint(seq: 2, hash: Self.h2)))
        #expect(AuditChain.verify([], from: .start) == .ok(.start))
    }

    @Test func everyBreakNamesTheFirstRecordThatBreaks() {
        let afterTwo = AuditCheckpoint(seq: 2, hash: Self.h2)
        let elsewhere = AuditChain.link(previousHex: Self.h1, bodySha256Hex: Self.b3)
        let cases: [(String, [AuditSummary], AuditCheckpoint, Int)] = [
            ("the first record's hash", [rec(1, Self.b1, Self.h2)], .start, 1),
            ("a rewritten body", [r1, rec(2, Self.b1, Self.h2)], .start, 2),
            ("a record that extends another history", [r1, r2, rec(3, Self.b3, elsewhere)], .start, 3),
            // Gaps whose links hold, so that only the seq can break them.
            ("a gap in the middle", [r1, rec(3, Self.b3, elsewhere)], .start, 3),
            ("a gap after a checkpoint", [rec(4, Self.b3, Self.h3)], afterTwo, 4),
            ("a gap at the end", [r1, r2, r4], .start, 4),
            ("a repeat", [r1, r1], .start, 1),
            ("a record already verified", [r2, r3], afterTwo, 2),
            ("a step back", [r1], afterTwo, 1),
            ("a checkpoint off the chain", [r3], AuditCheckpoint(seq: 2, hash: Self.h1), 3),
            ("a break after a good record", [r3, rec(4, Self.b4, Self.h3)], afterTwo, 4),
        ]
        for (name, records, from, seq) in cases {
            #expect(AuditChain.verify(records, from: from) == .broken(atSeq: seq), "\(name)")
        }
    }

    @Test func aHashInAnyOtherSpellingBreaks() {
        let spellings = ["", Self.b1.uppercased(), String(Self.b1.dropLast(2)), Self.b1 + "00", "0x" + Self.b1.dropFirst(2),
                         " " + Self.b1.dropFirst()]
        for spelling in spellings {
            #expect(AuditChain.link(previousHex: spelling, bodySha256Hex: Self.b1) == "", "\(spelling)")
            #expect(AuditChain.link(previousHex: AuditChain.genesis, bodySha256Hex: spelling) == "", "\(spelling)")
            #expect(AuditChain.verify([rec(1, spelling, Self.h1)], from: .start) == .broken(atSeq: 1), "\(spelling)")
        }
        // The record's own hash in capitals, and hashes that cannot be computed: an empty link is never a match.
        #expect(AuditChain.verify([r1, rec(2, Self.b2, Self.h2.uppercased())], from: .start) == .broken(atSeq: 2))
        #expect(AuditChain.verify([rec(1, "", "")], from: .start) == .broken(atSeq: 1))
        #expect(AuditChain.verify([rec(1, Self.b1, "")], from: AuditCheckpoint(seq: 0, hash: "")) == .broken(atSeq: 1))
    }

    @Test func aSeqAtTheEdgeOfIntBreaksWithoutTrapping() {
        // Int.max + 1 wraps to Int.min, where a record from genesis would link if the next seq were computed with wrapping.
        let top = AuditCheckpoint(seq: Int.max, hash: AuditChain.genesis)
        #expect(AuditChain.verify([rec(Int.min, Self.b1, Self.h1)], from: top) == .broken(atSeq: Int.min))
        #expect(AuditChain.verify([rec(Int.min, Self.b1, Self.h1)], from: .start, base: AuditBase(seq: Int.max, hash: AuditChain.genesis))
                == .broken(atSeq: Int.min))
        #expect(AuditChain.verify([rec(-1, Self.b1, Self.h1)], from: .start) == .broken(atSeq: -1))
    }

    @Test func verificationStartsFromBaseWhenTheCheckpointIsBelowIt() {
        let base = AuditBase(seq: 2, hash: Self.h2)
        #expect(AuditChain.verify([r3, r4], from: .start, base: base) == .ok(AuditCheckpoint(seq: 4, hash: Self.h4)))
        // A checkpoint above 0 that the prune passed also goes on from the base, inside the alarm's verdict (C2.4).
        #expect(AuditChain.verify([r3], from: AuditCheckpoint(seq: 1, hash: Self.h1), base: base)
                == .prunedPastCheckpoint(seq: 1, then: .ok(AuditCheckpoint(seq: 3, hash: Self.h3))))
        // Without the base, the same page is a gap; with no records, the checkpoint moves up to the base.
        #expect(AuditChain.verify([r3, r4], from: .start) == .broken(atSeq: 3))
        #expect(AuditChain.verify([], from: .start, base: base) == .ok(AuditCheckpoint(seq: 2, hash: Self.h2)))
        // Pruned records cannot come back, and a base off the chain breaks at the first record after it.
        #expect(AuditChain.verify([r1, r2, r3], from: .start, base: base) == .broken(atSeq: 1))
        #expect(AuditChain.verify([r3], from: .start, base: AuditBase(seq: 2, hash: Self.h1)) == .broken(atSeq: 3))
        // The base before any prune is the start itself.
        #expect(AuditChain.verify([r1, r2], from: .start, base: AuditBase(seq: 0, hash: AuditChain.genesis))
                == .ok(AuditCheckpoint(seq: 2, hash: Self.h2)))
    }

    @Test func aBaseAtOrBelowTheCheckpointIsNotUsed() {
        // At the checkpoint's own seq, the checkpoint's hash is the one the next record must link to.
        #expect(AuditChain.verify([r3], from: AuditCheckpoint(seq: 2, hash: Self.h2), base: AuditBase(seq: 2, hash: Self.h1))
                == .ok(AuditCheckpoint(seq: 3, hash: Self.h3)))
        let afterThree = AuditCheckpoint(seq: 3, hash: Self.h3), below = AuditBase(seq: 2, hash: Self.h2)
        #expect(AuditChain.verify([r4], from: afterThree, base: below) == .ok(AuditCheckpoint(seq: 4, hash: Self.h4)))
        #expect(AuditChain.verify([r3], from: afterThree, base: below) == .broken(atSeq: 3))
        #expect(AuditChain.verify([], from: afterThree, base: below) == .ok(afterThree))
    }

    // MARK: The journal and strangers (§12.9)

    @Test func strangersComeByEitherIdFromThisDevicesRecordsOnly() throws {
        let journal = MemoryAnswerJournal()
        try journal.record(Self.answered, kind: .answer, at: Self.at)
        try journal.record(Self.sent, kind: .message, at: Self.at)
        try journal.record(Self.resent, kind: .resend, at: Self.at)
        let records = [
            rec(1, Self.b1, Self.h1, op: "pair", device: Self.own),                                   // names neither id
            rec(2, Self.b2, Self.h2, device: Self.own, answer: Self.answered),
            rec(3, Self.b3, Self.h3, op: "message", device: Self.own, message: Self.sent),
            rec(4, Self.b4, Self.h4, op: "resend", device: Self.own, message: Self.resent),            // Send again's id is the message id
            rec(5, Self.b1, Self.h1, device: Self.own, answer: Self.unknown),
            rec(6, Self.b2, Self.h2, op: "message", device: Self.own, message: Self.unknown),
            rec(7, Self.b3, Self.h3, device: Self.own, answer: Self.answered, message: Self.unknown),   // either id lacking
            rec(8, Self.b4, Self.h4, device: Self.own, answer: Self.unknown, message: Self.sent),
            rec(9, Self.b1, Self.h1, device: Self.own, answer: Self.answered.uppercased()),            // another case, another id
            rec(10, Self.b2, Self.h2, device: Self.other, answer: Self.unknown),
            rec(11, Self.b3, Self.h3, device: nil, answer: Self.unknown),
        ]
        #expect(try Strangers.find(records, ownDeviceId: Self.own, journal: journal).map(\.seq) == [5, 6, 7, 8, 9])
        #expect(try Strangers.find(records, ownDeviceId: Self.other, journal: journal).map(\.seq) == [10])
        #expect(try Strangers.find([], ownDeviceId: Self.own, journal: journal).isEmpty)
    }

    @Test func aJournalThatCannotBeReadThrows() {
        struct Locked: Error, Equatable {}
        struct Unreadable: AnswerJournal {
            func record(_ id: String, kind: JournalKind, at: WireTime) throws { throw Locked() }
            func contains(_ id: String) throws -> Bool { throw Locked() }
        }
        let signedHere = rec(2, Self.b2, Self.h2, device: Self.own, answer: Self.answered)
        #expect(throws: Locked()) { try Strangers.find([signedHere], ownDeviceId: Self.own, journal: Unreadable()) }
    }

    @Test func theMemoryJournalKeepsEachIdOnceAndOnlyItsOwn() throws {
        let journal = MemoryAnswerJournal(), another = MemoryAnswerJournal()
        #expect(try !journal.contains(Self.answered))
        try journal.record(Self.answered, kind: .answer, at: Self.at)
        try journal.record(Self.answered, kind: .resend, at: WireTime(millis: 0))   // again, under another kind and time
        try journal.record(Self.sent, kind: .message, at: Self.at)
        #expect(try journal.contains(Self.answered) && journal.contains(Self.sent))
        #expect(try !journal.contains(Self.unknown) && !journal.contains(Self.answered.uppercased()) && !journal.contains(""))
        #expect(try !another.contains(Self.answered))
    }

    // MARK: The roster (§13.3)

    @Test func unseenDevicesAreActiveOnesNeitherKnownNorThisOneInTheRostersOrder() {
        let roster = [device("bbbbbbbbbbbb", .active, name: "Desk iPad"), device(Self.own, .active, name: "iPhone"),
                      device("aaaaaaaaaaaa", .active, name: "iPad mini"), device("cccccccccccc", .pending),
                      device("dddddddddddd", .revoked), device("eeeeeeeeeeee", "suspended"), device("111111111111", .active)]
        #expect(RosterWatch.unseen(roster, known: ["111111111111", "999999999999"], ownDeviceId: Self.own) == [roster[0], roster[2]])
        // This device is never unseen, known or not; nothing is unseen in an empty roster, or once every device is known.
        #expect(RosterWatch.unseen([device(Self.own, .active)], known: [], ownDeviceId: Self.own).isEmpty)
        #expect(RosterWatch.unseen([], known: [], ownDeviceId: Self.own).isEmpty)
        #expect(RosterWatch.unseen(roster, known: Set(roster.map(\.deviceId)), ownDeviceId: Self.own).isEmpty)
    }

    // MARK: The alarms and their lines (§12.9, C11.8)

    @Test func eachAlarmFieldByField() {
        let iPad = device("222222222222", .active, name: "Desk iPad")
        let alarms: [(DeviceAlarm, String, AlarmKind, String)] = [
            (.chainBroken(seq: 905, at: Self.at), "chain:905", .chainBroken, "The audit chain broke at record 905."),
            (.stranger(id: Self.unknown, deviceName: "iPhone", at: Self.at), "stranger:\(Self.unknown)", .strangerAnswer,
             "An answer was recorded in your iPhone's name that it did not send"),
            (.unseen(iPad, at: Self.at), "unseen:222222222222", .unseenDevice, "A device you did not approve is enrolled: Desk iPad"),
            (.faceIDChanged(at: Self.at), "faceid", .faceIDChanged, "Face ID changed: re-pair to approve or revoke devices"),
        ]
        for (alarm, id, kind, text) in alarms {
            #expect(alarm.id == id && alarm.kind == kind && alarm.text == text, "\(id)")
            #expect(alarm.raisedAt == Self.at && alarm.acknowledgedAt == nil, "\(id)")
        }
        let acknowledged = DeviceAlarm(id: "chain:7", kind: .chainBroken, text: "line", raisedAt: Self.at,
                                       acknowledgedAt: WireTime(millis: 1))
        #expect(acknowledged.id == "chain:7" && acknowledged.kind == .chainBroken && acknowledged.text == "line")
        #expect(acknowledged.raisedAt == Self.at && acknowledged.acknowledgedAt == WireTime(millis: 1))
    }

    @Test func theLinesKeepNamesAndNumbersAsTheyStand() {
        // C0.4: a name is shown as received, never trimmed or normalized (here e and U+0301, which NFC would compose).
        let name = "Cafe\u{301} "
        #expect(Array(Lines.strangerAnswer(deviceName: name).utf8)
                == Array("An answer was recorded in your Cafe".utf8) + [0xCC, 0x81, 0x20] + Array("'s name that it did not send".utf8))
        #expect(Array(Lines.unseenDevice(name: name).utf8)
                == Array("A device you did not approve is enrolled: Cafe".utf8) + [0xCC, 0x81, 0x20])
        // A seq is plain digits, whatever the locale.
        #expect(Lines.auditChainBroke(seq: 1_000_000) == "The audit chain broke at record 1000000.")
        #expect(DeviceAlarm.chainBroken(seq: 1_000_000, at: Self.at).id == "chain:1000000")
    }

    // MARK: What the store keeps (Task 11)

    @Test func theStoredValuesKeepTheirRawValuesAndRoundTrip() throws {
        // The re-review of slice A: `.chainRewound`'s raw value is pinned too, so that a rename cannot leave a stored rewind
        // alarm, the record John acknowledged, unreadable.
        #expect([AlarmKind.chainBroken, .strangerAnswer, .unseenDevice, .faceIDChanged, .chainRewound].map(\.rawValue)
                == ["chainBroken", "strangerAnswer", "unseenDevice", "faceIDChanged", "chainRewound"])
        #expect([JournalKind.answer, .message, .resend].map(\.rawValue) == ["answer", "message", "resend"])
        let alarms = [DeviceAlarm.chainBroken(seq: 905, at: Self.at), DeviceAlarm.chainRewound(seq: 905, at: Self.at),
                      DeviceAlarm(id: "faceid", kind: .faceIDChanged, text: Lines.faceIDChanged, raisedAt: Self.at,
                                  acknowledgedAt: WireTime(millis: Self.at.millis + 1))]
        for alarm in alarms {
            #expect(try WireCoding.decoder.decode(DeviceAlarm.self, from: WireCoding.encoder.encode(alarm)) == alarm)
        }
        let checkpoint = AuditCheckpoint(seq: 905, hash: Self.h2)
        #expect(try WireCoding.decoder.decode(AuditCheckpoint.self, from: WireCoding.encoder.encode(checkpoint)) == checkpoint)
    }
}
