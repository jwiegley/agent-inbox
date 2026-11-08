import Foundation

/// The lines the app composes itself. Lines the gateway composes (`error.reason`, `receipt.text`, `reason.text`,
/// `delivery.line`) are shown as they stand and never pass through here (C11.0). Views call these members and compose no text.
///
/// This holds C11.7's device-local lines, and the tasks that add more (appendix A) extend it. C11.7's `End of stream · …`
/// is made from the counts of a pass: its segments are under "The end of a pass", and `Advance.endLine` joins them.
public enum Lines {
    // MARK: C11.7

    public static let offlineSends = "Offline: sends within 10 min of reconnecting"
    public static let queued = "Queued: sends when hera answers"

    public static func notSentReview(_ n: Int) -> String {
        "Not sent (\(n)) · Review"
    }

    public static let notSentSend = "Not sent · Send"

    /// `lastSynced` is the `{time}` of C11.0, from `hm`; `nil` when the device has never synced.
    public static func offline(lastSynced: String?) -> String {
        guard let lastSynced else { return "Offline" }
        return "Offline · last synced \(lastSynced)"
    }

    public static func live(secondsAgo: Int) -> String {
        "Live · synced \(secondsAgo) s ago"
    }

    /// `timeS` is the `{time_s}` of C11.0, from `hms`.
    public static func streamClear(timeS: String) -> String {
        "Stream clear · synced \(timeS)"
    }

    public static let faceIDChanged = "Face ID changed: re-pair to approve or revoke devices"

    /// The health view's line. `days` is `BuildExpiry.daysLeft`, which rounds up, so the last day of a valid build is 1 and
    /// reads `This build expires in 1 day`, C11.7's singular.
    public static func buildExpires(days: Int) -> String {
        "This build expires in \(daysText(days))"
    }

    public static let pairingCodesDiffer = "Pairing failed: codes differ"

    /// `grouped` is the code as shown, `239 620`.
    public static func confirmOnHera(_ grouped: String) -> String {
        "Confirm on hera: \(grouped)"
    }

    public static func newBlocking(_ n: Int) -> String {
        "\(n) new blocking ↑"
    }

    // MARK: The stream (§5.1, §5.3, §5.5, §5.7; C2.6; appendix A)

    /// The stream's title, `Inbox 44 · 11 on clio`: `Inbox {unread}`, then ` · {n} on {host}` for each host in
    /// `unreachable`, by host name (C2.6). Both are the gateway's `counts`. Before the first sync there are none, `unread`
    /// is `nil`, and the title is `Inbox`, with no number of the device's own.
    public static func inboxTitle(unread: Int?, unreachable: [String: Int]) -> String {
        guard let unread else { return "Inbox" }
        return unreachable.sorted { $0.key < $1.key }.reduce("Inbox \(unread)") { title, entry in
            "\(title) · \(entry.value) on \(entry.key)"
        }
    }

    /// The blocking run's header, `BLOCKING 12`. `n` is the gateway's `counts.blocking`, and `nil` before the first sync
    /// leaves the number out.
    public static func blockingHeader(_ n: Int?) -> String {
        n.map { "BLOCKING \($0)" } ?? "BLOCKING"
    }

    /// The other run's header, `THE REST 32`. `n` is the gateway's `counts.rest`, and `nil` before the first sync leaves
    /// the number out.
    public static func restHeader(_ n: Int?) -> String {
        n.map { "THE REST \($0)" } ?? "THE REST"
    }

    /// The pill over held arrivals when none of them is blocking; `newBlocking(_:)` is the pill when any is.
    public static func newArrivals(_ n: Int) -> String {
        "\(n) new ↑"
    }

    /// The bar shown while a filter is on. `what` is the filter's `label`, `hidden` the number of rows it hides, and
    /// `blocking` how many of those are in the blocking run.
    public static func filtered(_ what: String, hidden: Int, blocking: Int) -> String {
        "Filtered: \(what) · \(hidden) hidden (\(blocking) blocking) · Clear"
    }

    // MARK: The end of a pass (§5.7, C11.7; appendix A)

    // The line is `endOfStream`, then each segment that applies, joined by ` · `. A stream with nothing left ends on
    // `streamClear(timeS:)` instead.

    /// The first words of the line that ends a pass, C11.7's `End of stream`.
    public static let endOfStream = "End of stream"

    /// The segment for the chats whose turn is the agent's: `3 chats waiting on agents`, and `1 chat waiting on an agent`.
    public static func chatsWaitingOnAgents(_ n: Int) -> String {
        n == 1 ? "1 chat waiting on an agent" : "\(n) chats waiting on agents"
    }

    /// The segment for the items on an unreachable host, `11 on clio`. `n` is the gateway's count for that host (C2.6).
    public static func itemsOnHost(_ n: Int, host: String) -> String {
        "\(n) on \(host)"
    }

    /// The segment for the items John skipped in the pass.
    public static func skipped(_ n: Int) -> String {
        "\(n) skipped"
    }

    /// The segment for the questions John marked read in the pass whose askers still wait (§4.7).
    public static func markedReadStillWaiting(_ n: Int) -> String {
        "\(n) marked read, still waiting"
    }

    // MARK: The item screen's bar (§6.1, §6.10)

    /// The item's place in the stream, `3 of 44`. `place` counts from 1, and `total` is the gateway's `counts.unread`.
    public static func position(_ place: Int, of total: Int) -> String {
        "\(place) of \(total)"
    }

    // MARK: The row (§5.2, §13.13; appendix A)

    /// The title of an item whose text set is withheld (C1.6, §13.13), on its row and on the item screen (appendix A) until
    /// the text is fetched.
    public static let positronItem = "Positron item"

    // MARK: The freshness line (§5.3, C10.2)

    // The first segment, `Live · synced {n} s ago` or `Offline · last synced {time}`, is `live(secondsAgo:)` or
    // `offline(lastSynced:)`, or the gateway's own refusal line. The others follow, each when it applies.

    /// The segment for `writes.enabled` false.
    public static let answersPaused = "Answers paused on hera"

    /// The segment for a scanner that has been silent 300 s or more. `minutes` is `scanner.silent_s / 60`.
    public static func scannerSilent(minutes: Int) -> String {
        "Scanner silent \(minutes) min: the stream may be incomplete"
    }

    /// The segment for a host with `reachable` false. `age` is `Ages.short` of its `since`, or `nil` when the snapshot gives
    /// none, which leaves the age out and still names the host.
    public static func hostUnreachable(_ host: String, age: String?) -> String {
        guard let age else { return "\(host) unreachable" }
        return "\(host) unreachable \(age)"
    }

    /// The segment for a notifier whose state is `down`. `since` is the `{time}` of C11.0, from `hm`, or `nil` when the
    /// snapshot gives none, which leaves the time out and still says the notifications are down.
    public static func notificationsDown(since: String?) -> String {
        guard let since else { return "Notifications down" }
        return "Notifications down since \(since)"
    }

    /// The segment for a build with 3 days or fewer left, `Build expires in 2 days` (C10.2), and `Build expires in 1 day` on
    /// the last day. The health view's `buildExpires(days:)` is the same fact in C11.7's words.
    public static func freshnessBuildExpires(days: Int) -> String {
        "Build expires in \(daysText(days))"
    }

    /// The segment for the gateway's `counts.check`.
    public static func toCheck(_ n: Int) -> String {
        "\(n) to check"
    }

    /// `1 day` or `{n} days`: the singular C10.2 and C11.7 give a build's last day, for both of its lines.
    private static func daysText(_ n: Int) -> String {
        n == 1 ? "1 day" : "\(n) days"
    }

    // MARK: The history's footer (§5.4, C10.1)

    /// The day's reconciliation of Discord pages against the app's items, from the three numbers of C10.1's
    /// `reconciliation` that it shows.
    public static func reconciliation(discordPages: Int, appItems: Int, missedMenus: Int) -> String {
        "Discord pages today: \(discordPages) · in the app: \(appItems) · menus not read by the scanner: \(missedMenus)"
    }

    // MARK: The device's alarms (§12.9, §13.3; appendix A)

    public static func auditChainBroke(seq: Int) -> String {
        "The audit chain broke at record \(seq)."
    }

    /// The line of C2.4's base rule: the gateway pruned the audit past `seq`, the checkpoint this device had verified, so the
    /// records it removed after that checkpoint were never checked here.
    public static func auditPrunedPastCheckpoint(seq: Int) -> String {
        "The audit was pruned past this device's checkpoint at record \(seq)."
    }

    /// C11.8's `answer-unsigned` line, which the device raises itself for an answer recorded in its name that its journal
    /// lacks. `deviceName` is shown as it stands.
    public static func strangerAnswer(deviceName: String) -> String {
        "An answer was recorded in your \(deviceName)'s name that it did not send"
    }

    /// C11.8's `roster-unseen` line, which the device raises itself for an active device it did not see approved. `name` is
    /// shown as it stands.
    public static func unseenDevice(name: String) -> String {
        "A device you did not approve is enrolled: \(name)"
    }

    // MARK: What a sync could not read (appendix A)

    /// The line for the `n` events and items a sync or the stream skipped because they could not be read (C0.2, C2.4), so
    /// that rows missing beside the gateway's counts are explained.
    public static func itemsCouldNotBeRead(_ n: Int) -> String {
        n == 1 ? "1 item could not be read" : "\(n) items could not be read"
    }

    // MARK: A refusal without hera's line (appendix A)

    /// The line for a refusal whose body is not C0.6's, so that it brought no `error.reason` to show. `status` is its HTTP
    /// status.
    public static func notSentHeraRefused(status: Int) -> String {
        "Not sent: hera refused (\(status))"
    }

    // MARK: The Face ID prompt (§13.3)

    /// The reason the Face ID prompt gives each time the `roster` key signs (C4.4).
    public static let approveRosterChange = "Approve this roster change"

    // MARK: Clock times (C11.0)

    /// `HH:mm`, 24-hour, in `timeZone`, whatever the device's locale and clock setting.
    public static func hm(_ date: Date, _ timeZone: TimeZone) -> String {
        clock(date, timeZone, "HH:mm")
    }

    /// `HH:mm:ss`, 24-hour, in `timeZone`, whatever the device's locale and clock setting.
    public static func hms(_ date: Date, _ timeZone: TimeZone) -> String {
        clock(date, timeZone, "HH:mm:ss")
    }

    /// A formatter per call: `DateFormatter` is not `Sendable`, and these run a few times a second at most.
    private static func clock(_ date: Date, _ timeZone: TimeZone, _ format: String) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = timeZone
        formatter.dateFormat = format
        return formatter.string(from: date)
    }
}
