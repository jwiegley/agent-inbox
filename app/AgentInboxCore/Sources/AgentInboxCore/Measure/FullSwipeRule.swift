/// When the full swipe is offered from the list (§5.6).
///
/// A full swipe commits the recommended option from a two-line row, which is the rubber stamp the design guards against. The
/// guard that rests on measurement is this one: the device logs the full-swipe answers John corrects afterwards, and when
/// too many were, the full swipe goes off by itself, and stays off, through the trip `InboxApp` records in the settings, until
/// John changes the setting (ruling on Task 27's verdict, Task 30b).
///
/// A tap on the starred first button of a row's leading edge is counted as a full swipe, since the row's swipe actions
/// cannot tell the two apart: both commit that button's answer (ruling on Task 32's full swipe, Task 35b).
public enum FullSwipeRule {
    /// The fewest full-swipe answers the log must hold before `.automatic` judges them: with fewer, a few corrections say
    /// too little.
    private static let judgedFrom = 50

    /// What `records` say of the full swipe under `setting`: `.on` always, `.off` never, and `.automatic` unless at least 50
    /// full-swipe answers are in `records` and more than 2% of them were corrected (`TimingLog.corrected(itemId:)`). Exactly 2%
    /// still offers it. This is the records' verdict alone: `enabled(records:settings:)` keeps the trip it leads to.
    ///
    /// Only records of a full-swipe answer count (`fullSwipe`); a corrected answer given any other way does not. The caller
    /// passes the log's records, `TimingLog.records(since:)`, which the store keeps for 30 days.
    public static func enabled(_ setting: FullSwipeSetting, records: [TimingRecord]) -> Bool {
        switch setting {
        case .on:
            return true
        case .off:
            return false
        case .automatic:
            let tally = tally(records)
            guard tally.answers >= judgedFrom else { return true }
            // More than 2% corrected, in whole numbers: corrected / answers > 2 / 100.
            return tally.corrected * 100 <= tally.answers * 2
        }
    }

    /// The full-swipe answers among `records` and how many of them John corrected: what `.automatic` judges, and, kept with
    /// the trip it leads to, what the settings say once it has turned the full swipe off (`Settings.fullSwipeTripCorrected`,
    /// `InboxApp.fullSwipeTripLine()`).
    static func tally(_ records: [TimingRecord]) -> (corrected: Int, answers: Int) {
        let answers = records.filter(\.fullSwipe)
        return (answers.filter(\.corrected).count, answers.count)
    }

    /// Whether the full swipe is offered under `settings`: `enabled(_:records:)` for `settings.fullSwipe`, except that
    /// `.automatic` stays off while a trip is recorded (`Settings.fullSwipeTrippedAt`), whatever the records say since, as
    /// they age out among them (ruling on Task 27's verdict, Task 30b).
    public static func enabled(records: [TimingRecord], settings: Settings) -> Bool {
        if settings.fullSwipe == .automatic, settings.fullSwipeTrippedAt != nil { return false }
        return enabled(settings.fullSwipe, records: records)
    }
}
