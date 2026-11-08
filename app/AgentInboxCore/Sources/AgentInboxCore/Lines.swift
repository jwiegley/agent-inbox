import Foundation

/// The lines the app composes itself. Lines the gateway composes (`error.reason`, `receipt.text`, `reason.text`,
/// `delivery.line`) are shown as they stand and never pass through here (C11.0). Views call these members and compose no text.
///
/// This holds C11.7's device-local lines, and the tasks that add more (appendix A) extend it. C11.7's `End of stream · …`
/// is not here yet: it is made from the counts of a pass, and arrives with the code that has them.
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

    public static func buildExpires(days: Int) -> String {
        "This build expires in \(days) days"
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

    // MARK: The row (§5.2, §13.13; appendix A)

    /// The title of an item whose text set is withheld (C1.6, §13.13), on its row and on the item screen (appendix A) until
    /// the text is fetched.
    public static let positronItem = "Positron item"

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
