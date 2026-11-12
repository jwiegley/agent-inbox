/// The roster as the device watches it (§13.3). A second device must be approved on one already enrolled, so a device raises
/// an alarm for any device it did not see approved.
public enum RosterWatch {
    /// The devices of `roster` that are active and neither in `known`, the ids this device has seen, nor this device itself,
    /// in the roster's order. A pending device is not enrolled yet and a revoked one no longer is; a state this build does not
    /// know is not `active` either.
    public static func unseen(_ roster: [Device], known: Set<String>, ownDeviceId: String) -> [Device] {
        roster.filter { $0.state == .active && $0.deviceId != ownDeviceId && !known.contains($0.deviceId) }
    }
}
