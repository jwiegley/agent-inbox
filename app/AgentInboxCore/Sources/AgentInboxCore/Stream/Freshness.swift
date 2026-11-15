import Foundation

/// The line under the stream's title that says whether the stream can be trusted (§5.3, C10.2): what the device hears of hera,
/// then what the gateway's health and counts report amiss, then the device's own build. A tap on it opens the health view.
///
/// Every word is a `Lines` member and every number comes from the gateway's `health` and `counts` or from the device's own
/// connection and profile; nothing here is counted from rows (C1.1).
public enum FreshnessLine {
    /// `scanner.silent_s` from which the line says the scanner is silent: 5 min (C10.2).
    private static let scannerSilentSeconds = 300
    /// The most days a build may have left for the line to show its expiry (C10.2). It is also the window in which
    /// `RefreshPolicy` asks for a refresh (§14.3).
    private static let buildExpiryDays = 3

    /// The segments that apply, in C10.2's order.
    ///
    /// The first is always there: `Live · synced {n} s ago` or `Offline · last synced {HH:mm}`, which is `Offline` alone when
    /// the device has never synced, replaced by `refusal` (hera's own line, as it stands) when the last request was refused.
    /// Then `1 alarm` or `{n} alarms` while `alarms`, the device's own alarms John has not acknowledged, stand (§12.9, §13.3),
    /// second so that a line cut short keeps it (ruling on F2: the app posts no notification, and an alarm nobody sees is no
    /// alarm). Then: `Answers paused on hera` when `writes.enabled` is false; `Scanner silent {n} min: the stream may be
    /// incomplete` from `scanner.silent_s` of 300; `{host} unreachable {age}` for each `hosts[]` entry that is not reachable,
    /// in the gateway's order; `Notifications down since {HH:mm}` when `notifier.state` is `down`; `Notifications limited to
    /// summaries: {n} of {limit} today`, or `to health notices`, when `notifier.state` is `ok` and `notifier.mode` is
    /// `summaries` or `health_only` (CC-66); `Build expires in {n} days` when `buildDaysLeft` is 3 or fewer; and `{n} to check`
    /// when `counts.check` is above 0.
    ///
    /// A `health` or `counts` the device has not received yet adds nothing: a section the gateway left out says nothing about
    /// itself. Times are `HH:mm` in `timeZone`.
    public static func segments(
        connection: ConnectionState, refusal: String?, alarms: Int = 0, health: Health?, counts: Counts?, buildDaysLeft: Int?,
        now: Date, timeZone: TimeZone
    ) -> [String] {
        kindedSegments(
            connection: connection, refusal: refusal, alarms: alarms, health: health, counts: counts,
            buildDaysLeft: buildDaysLeft, now: now, timeZone: timeZone
        ).map(\.text)
    }

    /// What a segment says, so that a caller finds a segment by what it is, never by its text (ruling on Task 30's freshness
    /// line, Task 30b).
    enum SegmentKind: Equatable {
        case connection, alarms, answersPaused, scannerSilent, hostUnreachable, notificationsDown, notificationsLimited,
             buildExpires, toCheck
    }

    /// A segment of the line and what it says.
    struct Segment: Equatable {
        let kind: SegmentKind
        var text: String
    }

    /// `segments(connection:refusal:alarms:health:counts:buildDaysLeft:now:timeZone:)`, each with its kind; the first, the
    /// connection or hera's refusal, is `.connection`.
    static func kindedSegments(
        connection: ConnectionState, refusal: String?, alarms: Int = 0, health: Health?, counts: Counts?, buildDaysLeft: Int?,
        now: Date, timeZone: TimeZone
    ) -> [Segment] {
        var segments = [
            Segment(kind: .connection, text: refusal ?? connectionSegment(connection, now: now, timeZone: timeZone)),
        ]
        if alarms > 0 {
            segments.append(Segment(kind: .alarms, text: Lines.standingAlarms(alarms)))
        }
        if health?.writes?.enabled == false {
            segments.append(Segment(kind: .answersPaused, text: Lines.answersPaused))
        }
        if let silent = health?.scanner?.silentS, silent >= scannerSilentSeconds {
            segments.append(Segment(kind: .scannerSilent, text: Lines.scannerSilent(minutes: silent / 60)))
        }
        for host in health?.hosts ?? [] where !host.reachable {
            let age = host.since.map { Ages.short(since: $0, now: now) }
            segments.append(Segment(kind: .hostUnreachable, text: Lines.hostUnreachable(host.host, age: age)))
        }
        if let notifier = health?.notifier, notifier.state == "down" {
            let since = notifier.since.map { Lines.hm($0.date, timeZone) }
            segments.append(Segment(kind: .notificationsDown, text: Lines.notificationsDown(since: since)))
        }
        if let notifier = health?.notifier, notifier.state == "ok",
           let text = Lines.notificationsLimited(mode: notifier.mode, sent: notifier.sentToday, limit: notifier.limit) {
            segments.append(Segment(kind: .notificationsLimited, text: text))
        }
        if let days = buildDaysLeft, days <= buildExpiryDays {
            segments.append(Segment(kind: .buildExpires, text: Lines.freshnessBuildExpires(days: days)))
        }
        if let check = counts?.check, check > 0 {
            segments.append(Segment(kind: .toCheck, text: Lines.toCheck(check)))
        }
        return segments
    }

    /// The segments as one line, joined by ` · ` (C10.2).
    public static func text(_ segments: [String]) -> String {
        segments.joined(separator: " · ")
    }

    /// `Live · synced {n} s ago`, the seconds read in whole units rounded down and never negative, as `Ages` reads a span,
    /// or `Offline · last synced {HH:mm}`.
    private static func connectionSegment(_ connection: ConnectionState, now: Date, timeZone: TimeZone) -> String {
        switch connection {
        case .live(let lastHeard):
            return Lines.live(secondsAgo: Int(max(0, now.timeIntervalSince(lastHeard))))
        case .offline(let lastSynced):
            return Lines.offline(lastSynced: lastSynced.map { Lines.hm($0, timeZone) })
        }
    }
}

/// The lines of the health snapshot that other screens show, besides the freshness line.
public enum HealthLines {
    /// The day's reconciliation, `Discord pages today: 142 · in the app: 142 · menus not read by the scanner: 1` (§5.4), for
    /// the history's footer and the health view. `nil` when the gateway has sent none, so a screen shows no footer.
    public static func reconciliation(_ r: Reconciliation?) -> String? {
        r.map { Lines.reconciliation(discordPages: $0.discordPages, appItems: $0.appItems, missedMenus: $0.missedMenus) }
    }

    /// A source's state in the snapshot's `sources` from which its failure line shows (C10.1).
    private static let unreadable = "unreadable"

    /// The failure line of `source`, by its name in the snapshot's `sources`, while it reads `state` (C10.1, C10.2), for
    /// the Fleet's header and the health view: `Lines.fleetSourceFailed(_:)`'s line for one of the fleet's three readers
    /// that reads `unreadable`. `nil` for any other state, for a source the snapshot does not name, whose `state` is
    /// `nil`, and for every other source, which has no line here.
    public static func fleetSourceFailure(_ source: String, state: String?) -> String? {
        state == unreadable ? Lines.fleetSourceFailed(source) : nil
    }
}
