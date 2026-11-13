/// What raised a device alarm.
public enum AlarmKind: String, Codable, Sendable {
    case chainBroken, strangerAnswer, unseenDevice, faceIDChanged
    /// The audit ends before this device's checkpoint (F14): John's acknowledgement resets the checkpoint
    /// (`InboxStore.acknowledge(alarmId:at:)`).
    case chainRewound
}

/// An alarm the device raises itself (§12.9, §13.3): the audit chain broke or was pruned past the device's checkpoint, an
/// answer was recorded in this device's name that it did not sign, a device it did not see approved is enrolled, or Face
/// ID's enrolment changed. The `id` names what the alarm is about, so one finding raises one alarm however many syncs find
/// it again.
public struct DeviceAlarm: Codable, Equatable, Identifiable, Sendable {
    /// `chain:<seq>`, `stranger:<id>`, `unseen:<device_id>`, or `faceid` (`faceid:<n>` after a rekey).
    public var id: String
    public var kind: AlarmKind
    /// The line shown, from `Lines`.
    public var text: String
    public var raisedAt: WireTime
    /// When John acknowledged it, or `nil` while it stands.
    public var acknowledgedAt: WireTime?

    public init(id: String, kind: AlarmKind, text: String, raisedAt: WireTime, acknowledgedAt: WireTime?) {
        self.id = id
        self.kind = kind
        self.text = text
        self.raisedAt = raisedAt
        self.acknowledgedAt = acknowledgedAt
    }

    /// The audit record at `seq` does not follow the last one verified, or does not link to it (C4.5).
    public static func chainBroken(seq: Int, at: WireTime) -> DeviceAlarm {
        DeviceAlarm(id: "chain:\(seq)", kind: .chainBroken, text: Lines.auditChainBroke(seq: seq), raisedAt: at, acknowledgedAt: nil)
    }

    /// The audit was pruned past `seq`, this device's checkpoint, so the records the prune removed after it were never
    /// checked here (C2.4, `AuditVerdict.prunedPastCheckpoint`). Its id and kind are the chain's, as a break's are.
    public static func chainPruned(seq: Int, at: WireTime) -> DeviceAlarm {
        DeviceAlarm(id: "chain:\(seq)", kind: .chainBroken, text: Lines.auditPrunedPastCheckpoint(seq: seq), raisedAt: at,
                    acknowledgedAt: nil)
    }

    /// The audit's head is below `seq`, this device's checkpoint, so the chain was rewound or replaced on hera
    /// (`AuditVerdict.endsBeforeCheckpoint`, F14). Its id is the chain's, `chain:<seq>`; its kind is its own, since John's
    /// acknowledgement of it, and of no other chain alarm, resets the checkpoint so that the next sync verifies from the base.
    public static func chainRewound(seq: Int, at: WireTime) -> DeviceAlarm {
        DeviceAlarm(id: "chain:\(seq)", kind: .chainRewound, text: Lines.auditEndsBeforeCheckpoint(seq: seq), raisedAt: at,
                    acknowledgedAt: nil)
    }

    /// The audit attributes `id`, an answer's or a message's, to this device, and its journal lacks it. `deviceName` is this
    /// device's name.
    public static func stranger(id: String, deviceName: String, at: WireTime) -> DeviceAlarm {
        DeviceAlarm(id: "stranger:\(id)", kind: .strangerAnswer, text: Lines.strangerAnswer(deviceName: deviceName), raisedAt: at,
                    acknowledgedAt: nil)
    }

    /// `device` is active on the roster, and this device did not see it approved.
    public static func unseen(_ device: Device, at: WireTime) -> DeviceAlarm {
        DeviceAlarm(id: "unseen:\(device.deviceId)", kind: .unseenDevice, text: Lines.unseenDevice(name: device.name), raisedAt: at,
                    acknowledgedAt: nil)
    }

    /// Face ID's enrolment changed since pairing, so the `roster` key signs nothing until a rekey. `epoch` is
    /// `MetaKey.faceIDEpoch`, which gives the id: `faceid` for the first enrolment that changed, and `faceid:<epoch>` for each
    /// one saved after a pairing or a rekey replaced it, so that one change raises one alarm, and a change after a rekey
    /// raises another (ruling carried to Task 31). `text` names the guard whose enrolment changed
    /// (`Lines.rosterGuardChanged(_:mac:)`): Face ID's by default, a Mac's Touch ID or Apple Watch.
    public static func faceIDChanged(at: WireTime, epoch: Int = 0, text: String = Lines.faceIDChanged) -> DeviceAlarm {
        DeviceAlarm(id: faceIDId(epoch: epoch), kind: .faceIDChanged, text: text, raisedAt: at, acknowledgedAt: nil)
    }

    /// The id of the `faceid` alarm of `epoch`.
    static func faceIDId(epoch: Int) -> String {
        epoch == 0 ? "faceid" : "faceid:\(epoch)"
    }
}
