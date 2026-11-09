/// Whether a full swipe from the list answers (§5.6).
public enum FullSwipeSetting: String, Codable, Sendable {
    /// The full swipe is offered wherever the row allows it, whatever the log shows.
    case on
    /// The full swipe is never offered.
    case off
    /// The full swipe is offered until the log shows too many full-swipe answers corrected (`FullSwipeRule`).
    case automatic
}

/// What John sets in the app (§6.6, §5.6), kept as one value in the store's meta key `settings` (`MetaKey.settings`). It holds
/// nothing secret: the device's keys live in the keychain (§13.3).
public struct Settings: Codable, Equatable, Sendable {
    /// How long hera holds each write before it takes effect, in seconds, from 0 to 5 (§6.6). The write's `hold_ms` comes from
    /// it through `HoldPolicy`, which clamps it, doubles it while VoiceOver runs and keeps it to what the gateway takes.
    public var holdSeconds: Int = 3
    public var fullSwipe: FullSwipeSetting = .automatic

    /// The settings John has not changed: a hold of 3 s and the full swipe on automatic.
    public init() {}

    public init(holdSeconds: Int, fullSwipe: FullSwipeSetting) {
        self.holdSeconds = holdSeconds
        self.fullSwipe = fullSwipe
    }
}
