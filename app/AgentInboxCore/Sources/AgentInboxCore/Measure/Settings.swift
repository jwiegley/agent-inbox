import Foundation

/// Whether a full swipe from the list answers (§5.6).
public enum FullSwipeSetting: String, Codable, Sendable {
    /// The full swipe is offered wherever the row allows it, whatever the log shows.
    case on
    /// The full swipe is never offered.
    case off
    /// The full swipe is offered until the log shows too many full-swipe answers corrected (`FullSwipeRule`), and from then
    /// on it stays off, until John changes the setting (`Settings.fullSwipeTrippedAt`).
    case automatic
}

/// What John sets in the app (§6.6, §5.6), kept as one value in the store's meta key `settings` (`MetaKey.settings`). It holds
/// nothing secret: the device's keys live in the keychain (§13.3).
///
/// A value kept without one of its keys, as by a build before that field was added, reads with that field at its default, so
/// that John's settings survive a new field (ruling on Task 27's decoding, Task 30b).
public struct Settings: Codable, Equatable, Sendable {
    /// How long hera holds each write before it takes effect, in seconds, from 0 to 5 (§6.6). The write's `hold_ms` comes from
    /// it through `HoldPolicy`, which clamps it, doubles it while VoiceOver runs and keeps it to what the gateway takes.
    public var holdSeconds: Int = 3
    public var fullSwipe: FullSwipeSetting = .automatic
    /// When `.automatic` first turned the full swipe off, `nil` while it has not: the full swipe then stays off, whatever the
    /// log says since, until John changes `fullSwipe`, which clears it (ruling on Task 27's verdict, Task 30b;
    /// `InboxApp.fullSwipeEnabled`). It is kept to the millisecond, as a `WireTime`.
    public var fullSwipeTrippedAt: Date?
    /// The full-swipe answers John had corrected, and all of them, in the records the verdict that tripped read
    /// (`FullSwipeRule`): kept with the trip, so that the settings' line says why the full swipe turned off however those
    /// records age out of the window since (`InboxApp.fullSwipeTripLine()`; review 1 of Task 36). `nil` while no trip stands,
    /// and for a trip kept without them, as by a build before they were kept; John's change of `fullSwipe` clears them with it.
    public var fullSwipeTripCorrected: Int?
    public var fullSwipeTripAnswers: Int?

    /// The settings John has not changed: a hold of 3 s, the full swipe on automatic, and no trip.
    public init() {}

    public init(
        holdSeconds: Int, fullSwipe: FullSwipeSetting, fullSwipeTrippedAt: Date? = nil, fullSwipeTripCorrected: Int? = nil,
        fullSwipeTripAnswers: Int? = nil
    ) {
        self.holdSeconds = holdSeconds
        self.fullSwipe = fullSwipe
        self.fullSwipeTrippedAt = fullSwipeTrippedAt
        self.fullSwipeTripCorrected = fullSwipeTripCorrected
        self.fullSwipeTripAnswers = fullSwipeTripAnswers
    }

    private enum CodingKeys: String, CodingKey {
        case holdSeconds, fullSwipe, fullSwipeTrippedAt, fullSwipeTripCorrected, fullSwipeTripAnswers
    }

    /// Each field missing from the value kept takes its default; a field kept with a value it cannot read still throws.
    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let defaults = Settings()
        holdSeconds = try container.decodeIfPresent(Int.self, forKey: .holdSeconds) ?? defaults.holdSeconds
        fullSwipe = try container.decodeIfPresent(FullSwipeSetting.self, forKey: .fullSwipe) ?? defaults.fullSwipe
        fullSwipeTrippedAt = try container.decodeIfPresent(WireTime.self, forKey: .fullSwipeTrippedAt)?.date
        fullSwipeTripCorrected = try container.decodeIfPresent(Int.self, forKey: .fullSwipeTripCorrected)
        fullSwipeTripAnswers = try container.decodeIfPresent(Int.self, forKey: .fullSwipeTripAnswers)
    }

    /// These settings without the trip and its counts, as John's change of `fullSwipe` leaves them (`InboxApp.settings`).
    var withoutTrip: Settings {
        var cleared = self
        cleared.fullSwipeTrippedAt = nil
        cleared.fullSwipeTripCorrected = nil
        cleared.fullSwipeTripAnswers = nil
        return cleared
    }

    /// The trip and its counts are left out while there are none, and the trip is written as a `WireTime`, as every time the
    /// store keeps is (C0.3).
    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(holdSeconds, forKey: .holdSeconds)
        try container.encode(fullSwipe, forKey: .fullSwipe)
        try container.encodeIfPresent(fullSwipeTrippedAt.map(WireTime.init(date:)), forKey: .fullSwipeTrippedAt)
        try container.encodeIfPresent(fullSwipeTripCorrected, forKey: .fullSwipeTripCorrected)
        try container.encodeIfPresent(fullSwipeTripAnswers, forKey: .fullSwipeTripAnswers)
    }
}
