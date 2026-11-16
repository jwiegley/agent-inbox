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
    /// `faceIDChanged` on a Mac whose `roster` key Touch ID guards (C4.4, C11.7).
    public static let touchIDChanged = "Touch ID changed: re-pair to approve or revoke devices"
    /// `faceIDChanged` on a Mac whose `roster` key Apple Watch approval guards (C4.4, C11.7).
    public static let appleWatchChanged = "Apple Watch changed: re-pair to approve or revoke devices"

    /// A Mac's pairing stopped because its Touch ID, enrolled, could not be used to make the `roster` key now (C4.4, C11.7).
    public static let touchIDUnavailable = "Touch ID is unavailable: open the lid or wake the keyboard, then pair again."

    /// Beside the code of a rekey whose new `roster` key is under a weaker guard than the one it replaces (C4.4, C11.7): `The
    /// new roster key is guarded by the login password, no longer by Apple Watch approval.`
    public static func rosterGuardWeakened(_ rosterGuard: RosterGuard, was before: RosterGuard) -> String {
        func name(_ rosterGuard: RosterGuard) -> String {
            switch rosterGuard {
            case .biometry: "Touch ID"
            case .companion: "Apple Watch approval"
            case .userPresence: "the login password"
            }
        }
        return "The new roster key is guarded by \(name(rosterGuard)), no longer by \(name(before))."
    }

    /// The line for a change of the enrolment that guards the `roster` key, for the alarm and the roster's line: Face ID's,
    /// on a Mac Touch ID's, Apple Watch's; none for the login password, whose change invalidates no key (C4.4, C11.7).
    public static func rosterGuardChanged(_ rosterGuard: RosterGuard, mac: Bool) -> String? {
        switch rosterGuard {
        case .biometry: mac ? touchIDChanged : faceIDChanged
        case .companion: appleWatchChanged
        case .userPresence: nil
        }
    }

    /// A roster act whose `roster` key could not sign, so that nothing went: a keychain that cannot be read, Face ID locked
    /// out, or any other failure but John's own cancel of the prompt, which shows nothing, and a changed enrolment, which shows
    /// its guard's line, `rosterGuardChanged(_:mac:)` (ruling on F24, an appendix A row).
    public static let rosterCouldNotSign = "Not sent: this device could not sign the request."

    /// The health view's line. `days` is `BuildExpiry.daysLeft`, which rounds up, so the last day of a valid build is 1 and
    /// reads `This build expires in 1 day`, C11.7's singular.
    public static func buildExpires(days: Int) -> String {
        "This build expires in \(self.days(days))"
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

    /// An unreachable host's row at the end of its run (§5.1, appendix A): `clio unreachable since 13:02 · 9 items`, and
    /// `· 1 item`. `since` is the `{time}` of C11.0, from `hm`, of the host's `since`, or `nil` when the snapshot gives none,
    /// which leaves `since …` out and still names the host. `n` is the number of the run's items the row gathers.
    public static func unreachableSince(_ host: String, since: String?, items n: Int) -> String {
        let items = n == 1 ? "1 item" : "\(n) items"
        guard let since else { return "\(host) unreachable · \(items)" }
        return "\(host) unreachable since \(since) · \(items)"
    }

    /// What follows a row's title (§5.2): `· hera`, the asker's host as the gateway sent it.
    public static func rowHost(_ host: String) -> String {
        "· \(host)"
    }

    /// What VoiceOver reads after a row's label (§5.2, §15): why the row is dimmed, as `RowPresentation.dimmed` words it,
    /// then `unopened` while John has never opened the item, joined by `, `; `nil` when neither applies.
    public static func rowState(dimmed: String?, unopened: Bool) -> String? {
        let parts = [dimmed, unopened ? "unopened" : nil].compactMap { $0 }
        return parts.isEmpty ? nil : parts.joined(separator: ", ")
    }

    /// An answer waiting under `Not sent ({n}) · Review` (§9.5): `Answer 1, given 14:02 offline`. `givenAt` is the `{time}` of
    /// C11.0, from `hm`, of the tap.
    public static func notSentAnswer(key: String, givenAt: String) -> String {
        "Answer \(key), given \(givenAt) offline"
    }

    // MARK: The stream screen's controls (§5, §5.4, §5.5, §9.5)

    // The words of the stream screen's buttons, menus and sheets, which appendix A lists among the controls' words.

    /// ⌕, which opens the history with its search field (§5.4).
    public static let search = "Search"
    /// ⏲, which opens the read history (§5.4).
    public static let history = "History"
    /// ⋯, the menu of Filter, Conductors, Health and Settings.
    public static let more = "More"
    public static let filter = "Filter"
    public static let conductors = "Conductors"
    public static let health = "Health"
    public static let settings = "Settings"
    /// Closes a sheet.
    public static let done = "Done"
    /// The filter sheet's sections and its last switch (§5.5).
    public static let kind = "Kind"
    public static let host = "Host"
    public static let group = "Group"
    public static let steward = "Steward"
    public static let topic = "Topic"
    public static let riskyOnly = "Risky only"
    /// The sheet `Not sent ({n}) · Review` opens, and what it offers each answer (§9.5).
    public static let notSent = "Not sent"
    public static let send = "Send"
    public static let discard = "Discard"
    /// Starts the choice of notices to mark read together (§8.3); `done` ends it.
    public static let select = "Select"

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

    // The words of the item screen's controls (§5.7, §6.1, §6.6, §6.9, §6.10), which appendix A lists among the controls'
    // words. Mark read, Not a question and Copy id are `RowAction`'s names, as on the row's menu.

    /// The Pane button, in the navigation bar and on the needs-the-pane bar (§6.1, §6.4, §6.9).
    public static let pane = "Pane"
    /// ∧, which shows the item before this one, and ∨, which skips this one for the rest of the pass (§5.7, §6.10).
    public static let previousItem = "Previous item"
    public static let nextItem = "Next item"
    /// A steward question's Drop, in the ⋯ menu and on its confirmation (§6.4, §6.9).
    public static let dropQuestion = "Drop"
    /// The button under the line a pass ends on, which goes back to the stream to review what is left (§5.7).
    public static let review = "Review"
    /// The strip's button (§6.5, §6.6).
    public static let undo = "Undo"
    /// Closes a sheet without sending.
    public static let cancel = "Cancel"

    /// The confirmation asked before a steward question's Drop goes (§6.4; appendix A): C11.1's `confirm_control` form,
    /// `Confirm: drop nix-4.` `qId` is the question's q-id.
    public static func confirmDrop(qId: String) -> String {
        confirmControl("drop \(qId)")
    }

    // MARK: The item screen's header (§4.6, §6.2; appendix A)

    // The status line is the segments of one source's rule, joined by ` · `: `HeaderLines` picks them by the item's `source`.

    /// The segment for an item waiting at a dialog of its session's: `Waiting at a menu for 11 min`. `place` is the dialog's
    /// name, `menu`, `review`, `goal draft`, `prompt` or `permission dialog`, and `age` is `Ages.long`.
    public static func waitingAt(_ place: String, for age: String) -> String {
        "Waiting at a \(place) for \(age)"
    }

    /// The segment for a chat or a page's question, whose asker waits on John: `Waiting for you for 48 min`. `age` is
    /// `Ages.long`.
    public static func waitingForYou(for age: String) -> String {
        "Waiting for you for \(age)"
    }

    /// The tool a session runs, as the status line names it: `Claude`, `Codex` or `Pi` for `claude`, `codex` and `pi`. A tool
    /// this build does not know is shown as the gateway wrote it, and not guessed at.
    public static func toolName(_ tool: String) -> String {
        switch tool {
        case "claude": "Claude"
        case "codex": "Codex"
        case "pi": "Pi"
        default: tool
        }
    }

    /// The segment for a steward question: `Q nix-4`.
    public static func stewardQuestion(_ qId: String) -> String {
        "Q \(qId)"
    }

    /// The segment for the items a steward question blocks, `blocks 2 items`, and `blocks 1 item`. `n` is the item's
    /// `blocking.blocks`.
    public static func blocksItems(_ n: Int) -> String {
        n == 1 ? "blocks 1 item" : "blocks \(n) items"
    }

    /// The segment for a notice, and for the gateway's own: `since 11:20`. `time` is the `{time}` of C11.0, from `hm`.
    public static func since(_ time: String) -> String {
        "since \(time)"
    }

    /// The mark under the header for an action word found only in the context (§4.6): `Context mentions push`. `word` is
    /// `risk.contextWord`, as it stands.
    public static func contextMentions(_ word: String) -> String {
        "Context mentions \(word)"
    }

    // MARK: The default line (§4.6, §6.1; appendix A)

    // The line is `defaultBy(_:text:)`, `defaultWithoutTime(_:)` or `deadline(_:)`, then `dueIn(_:)` or `dueNow` when the item
    // has a deadline, joined by ` · `. `noDeadline` stands alone.

    /// The line for a default with a time: `Default by 17:00Z: hold`. `by` is the asker's own cell (`17:00Z`), else the
    /// deadline as `{time}` from `hm`, and `text` is the default's words as written.
    public static func defaultBy(_ by: String, text: String) -> String {
        "Default by \(by): \(text)"
    }

    /// The line for a default that gives neither its own cell nor a deadline, so that it has no time to name: `Default: hold`.
    public static func defaultWithoutTime(_ text: String) -> String {
        "Default: \(text)"
    }

    /// The line for a deadline without a default: `Deadline 17:00`. `time` is the `{time}` of C11.0, from `hm`.
    public static func deadline(_ time: String) -> String {
        "Deadline \(time)"
    }

    /// The line for an item with neither a default nor a deadline, which is what interactive Claude does (§4.6).
    public static let noDeadline = "No deadline. The session waits."

    /// The tail while the deadline is ahead: `in 18 h 39 min`. `rel` is `{m} min`, `{h} h` or `{h} h {m} min`.
    public static func dueIn(_ rel: String) -> String {
        "in \(rel)"
    }

    /// The tail once the deadline has passed.
    public static let dueNow = "due now"

    // MARK: The answer bar (§6.4, §6.8, §6.11; C1.2, C11.1; appendix A)

    /// C11.1's `needs_pane` line, shown verbatim where the device refuses locally what the gateway would refuse with it: the
    /// bar of an item that holds a value this build does not know, or whose digest the device cannot compute (§6.4).
    public static let answerInThePane = "Answer in the pane."

    /// Why an escape the gateway enables still shows disabled, when it goes by a `via` that slice 1 has no path for: the
    /// words the gateway gives the escapes it disables itself (C1.2, §6.4).
    public static let needsThePaneForNow = "Needs the pane for now"

    /// The line of an item refused while its question is open, until the pane is read again (C1.2's `marks.rereading`):
    /// the row's dimmed line, and the answer bar's in place of the answers.
    public static let changedInThePane = "Changed in the pane: re-reading"

    /// A multi-question form's step in the pinned panel, `1 of 3` (§6.11). `step` counts from 1, and `steps` counts the
    /// questions and the review.
    public static func formStep(_ step: Int, of steps: Int) -> String {
        "\(step) of \(steps)"
    }

    /// What the pinned panel reads in place of the answers once the item's display digest changes on screen, until John
    /// takes the new version (§6.8, CC-12; appendix A).
    public static let changedShowNewVersion = "Changed · Show new version"

    /// The needs-the-pane bar's heading, above the reason (§6.4).
    public static let answerInThePaneHeading = "Answer in the pane"

    /// Under a permission dialog's command that the producer clipped (C1.2's `command.clipped`, §4.3 row 8).
    public static let commandClipped = "command clipped"

    // The words of the answer bar's and the item screen's controls (§6.2 to §6.4, §6.8, §8.3), which appendix A lists
    // among the controls' words. A notice's Next, `NoticeActions.next`, and a row's More options, `RowAction.more`, read
    // these (ruling on Task 33's words, Task 35b).

    /// Opens the sheet of every option, when the item has more than the four the bar shows (§6.4, UX-17).
    public static let moreOptions = "More options"
    /// Opens the context from AX3 up, where the pinned panel may fill the screen (§6.2, r2 F10).
    public static let context = "Context"
    /// The heading of the scrolling block that gives each option its whole description (§6.2).
    public static let options = "Options"
    /// The primary button of a bar whose answers have settled or whose item has left the stream (§6.8).
    public static let next = "Next"
    /// The steward reply sheet's field, one line of at most 300 characters that may only narrow the letter (§6.4, C3.3).
    public static let condition = "Condition"

    // MARK: Local refusals (C11.1; appendix A)

    // C11.1's lines, shown verbatim where the device refuses locally what the gateway would refuse with them. Its `needs_pane`
    // line is `answerInThePane`.

    /// C11.1's `risky_path` line: a risky or protected item answered by a swipe, which only the item screen may answer (§6.7).
    public static let riskyPath = "Risky: answer it on the item screen."

    /// C11.1's `risky_outbox` line: an answer that may not wait in the outbox, a risky, protected or Positron one, while hera
    /// cannot be reached (§9.5, §13.13).
    public static let riskyOutbox = "Offline: answer it when hera is reachable."

    /// C11.1's `empty_text` line, for a send with nothing to send: a chat's empty composer, or an outbox entry that is no
    /// longer there to send.
    public static let nothingToSend = "Nothing to send."

    /// C11.1's `text_too_long` line: a chat message of more than 4,000 characters (CC-24).
    public static let textTooLong = "Too long: at most 4000 characters."

    /// C11.1's `self_revoke` line: the device asked to revoke itself, which hera refuses with 403 (C3.6). The roster's revoke
    /// shows it and sends nothing.
    public static let selfRevoke = "Revoke this device from another one, or at hera."

    /// C11.1's `device_revoked` line: a write, or a chat message, made through a pairing hera has revoked, which the device
    /// refuses before anything is signed, and one whose reply it drops once the pairing has ended (§13.7; ruling on Task 30's
    /// revocation, Task 30b).
    public static let deviceRevoked = "This device was revoked."

    /// C11.1's `chat_unavailable` line, for a conductor the fleet lists with no session, which has no chat to open (§7.8,
    /// C3.4): the refusal hera gives a session it does not carry a chat with.
    public static let chatUnavailable = "Chat with this session in the pane for now."

    // MARK: Pairing (§13.1, §13.3; C4.6, C6, C11.1; appendix A)

    // Beside these and C11.7's `pairingCodesDiffer` and `confirmOnHera(_:)`, the lines a pairing shows are hera's
    // `error.reason` as it stands: the waiting line while hera answers `device_pending`, and any refusal.

    /// C11.1's `simulator_refused` line: a Simulator build given a production gateway's code, which only the development
    /// gateway pairs with (C4.6).
    public static let simulatorRefused = "Pair the Simulator with the development gateway."

    /// A device build given the development gateway's code (C4.6).
    public static let codeForTheDevelopmentGateway = "This code is for the development gateway."

    /// C11.1's `pair_code_invalid` line: a pairing link that is malformed or whose code has expired (C6.1), and a pairing hera
    /// has not confirmed 10 minutes after its POST, by which time hera has dropped it (C6.3).
    public static let pairCodeInvalid = "Pairing code invalid or expired: run agent-inbox pair again."

    /// A pairing that no listener answered, after the probe of the LAN listener found nothing there: the Local Network
    /// permission, when it is off, is why (§13.1).
    public static let allowLocalNetwork = "Allow Local Network for Agent Inbox in Settings to reach hera at home."

    /// A pairing that no listener answered, or whose answer could not be read, though the probe reached the LAN listener.
    public static let pairingHeraDidNotAnswer = "Pairing failed: hera did not answer"

    /// A pairing that a listener answered with a certificate other than the one the code pins (§13.1).
    public static let pairingCertificateMismatch = "Pairing failed: certificate does not match the code"

    /// C11.1's `device_pending` line, which the device shows itself while a rekey waits for hera's terminal: the device stays
    /// active then, so that hera refuses nothing to say it (C6.4, C6.5).
    public static let confirmTheCodeOnHera = "Confirm the code on hera."

    /// A pairing whose keys could not be made or could not sign, as in a Secure Enclave that refuses them (§13.3).
    public static let pairingKeysUnusable = "Pairing failed: this device's keys could not be used"

    /// What the pairing screen shows in place of the scanner when the camera may not be used, its permission denied or
    /// restricted: the Camera app still opens the code's link (C6.1; ruling on Task 31's scanner, Task 35b, an appendix A row).
    public static let cameraDenied = "Allow Camera for Agent Inbox in Settings to scan the pairing code."

    /// The question a pairing link asks while the device keeps a pairing, before anything of it changes: a link can come from
    /// anywhere, as an `https` link that redirects to `agentinbox://pair` (ruling on Task 31's links, Task 35b, an appendix A
    /// row).
    public static let confirmReplacePairing = "Replace this device's pairing?"
    /// Under the question, when the link's pin is not the kept pairing's: the link is for another gateway (ruling on F7, an
    /// appendix A row). `pairingLinkGateway(_:)` follows it.
    public static let differentGateway =
        "This code is for a different gateway. Replace the pairing only if you just ran agent-inbox pair on hera."

    /// The gateway a pairing link names, as data under `differentGateway`: its `gw`, as sent, and its two listeners, the LAN's
    /// first, `hera · 192.168.1.10:7443 · 10.100.0.1:7443` (ruling on F7, an appendix A row).
    public static func pairingLinkGateway(_ invite: PairingInvite) -> String {
        "\(invite.gateway) · \(invite.lan.host):\(invite.lan.port) · \(invite.wg.host):\(invite.wg.port)"
    }

    /// The question's button that goes on with the pairing link, a control's word that appendix A lists as such.
    public static let replace = "Replace"
    /// The pairing screen's button that opens the camera's scanner of the pairing code, a control's word that appendix A lists
    /// as such.
    public static let scan = "Scan"

    /// The pairing screen's line above Scan, which says what to scan and where it comes from (M57; an appendix A
    /// row).
    public static let scanHint = "Run agent-inbox pair on hera, then scan its code."

    /// A Mac's pairing screen, which has no scanner: the line above Paste (C6.1, C11.7).
    public static let pasteHint = "Paste the pairing link from agent-inbox pair on hera."
    /// The Mac's paste control, the system's `PasteButton`, which draws this word itself (C11.7).
    public static let paste = "Paste"
    /// Pasted text that is no pairing link (C6.1, C11.7).
    public static let notAPairingLink = "Not a pairing link."
    /// A Mac's Debug build, the development gateway's, given a production gateway's code (C4.6, C11.7). A Mac's Release build
    /// given a development code reads `codeForTheDevelopmentGateway`.
    public static let macDebugGivenProductionCode = "This code is for production: pair the Mac's Release build."

    // MARK: The strip (§6.5, §6.6, §9.5; C11.2; appendix A)

    // The device's line for each held write, shown from the tap until the gateway's `receipt.text` replaces it. `title` is the
    // asker's title as the gateway sent it, `qId` a steward question's q-id, and `steward` a steward's name.

    /// An answer in its hold, C11.2's `held` template: `Answered 1 · ares-pipeline · Undo`.
    public static func answered(key: String, title: String) -> String {
        "Answered \(key) · \(title) · Undo"
    }

    /// An answer on its way, C11.2's `sending` template: `Sending A`, and `Sending` while the device knows no key for it, as
    /// for a write other than an answer. The item screen's bar shows it in place of the answers of an item in
    /// `LocalState.sending` (ruling on Task 21's screen and the device's marks, Task 25b).
    public static func sending(key: String?) -> String {
        key.map { "Sending \($0)" } ?? "Sending"
    }

    /// An answer from the outbox on its way, C11.2's template: `Sending A, given 14:02 offline`. `givenAt` is the `{time}` of
    /// C11.0, from `hm`, of the tap.
    public static func sendingOffline(key: String, givenAt: String) -> String {
        "\(sending(key: key)), given \(givenAt) offline"
    }

    /// C11.2's line for a receipt whose state is `uncertain`, which the device shows itself when hera's answer to a write
    /// came back 2xx and could not be read, so that no receipt says it (ruling on Task 23's unreadable 2xx, Task 25b).
    public static let uncertain = "Uncertain: check the session"

    /// C11.1's `hold_applied` line, which the device shows itself when an answer whose Undo waited for a sync, its request
    /// lost or its 2xx unread, turns out past its hold, so that no DELETE was refused to say it (ruling on Task 25b's I-2, Task
    /// 30b).
    public static let tooLateToUndo = "Too late to undo: already sent."

    public static func markedRead(_ title: String) -> String {
        "Marked read · \(title) · Undo"
    }

    /// Not a question (§6.10).
    public static func noise(_ title: String) -> String {
        "Noise · \(title) · Undo"
    }

    /// Mark unread, from the history.
    public static func markedUnread(_ title: String) -> String {
        "Marked unread · \(title) · Undo"
    }

    /// A steward question's More.
    public static func more(qId: String) -> String {
        "More · \(qId) · Undo"
    }

    /// A steward question's Drop.
    public static func drop(qId: String) -> String {
        "Drop · \(qId) · Undo"
    }

    /// A steward's Digest.
    public static func digest(steward: String) -> String {
        "Digest · \(steward) · Undo"
    }

    /// The undo of a steward's decision: `D-3 undo · nix-steward · Undo`. `decision` is the steward's `D-n`.
    public static func decisionUndo(_ decision: String, steward: String) -> String {
        "\(decision) undo · \(steward) · Undo"
    }

    /// A chat's Done for now.
    public static func doneForNow(_ title: String) -> String {
        "Done for now · \(title) · Undo"
    }

    /// A batch of notices marked read under one hold: `Marked read: 3 notices · Undo`, and `Marked read: 1 notice · Undo`.
    public static func markedReadNotices(_ n: Int) -> String {
        n == 1 ? "Marked read: 1 notice · Undo" : "Marked read: \(n) notices · Undo"
    }

    /// A message to a chat in its hold.
    public static func messageTo(_ title: String) -> String {
        "Message to \(title) · Undo"
    }

    // MARK: The chat (§7.4, §7.5, §7.7; C2.2, C11.1, C11.4, C11.6; appendix A)

    /// C11.4's mark on an agent message that follows other input in the session, a message whose `after_other_input` is true
    /// (§7.5): the device words it, since the gateway sends only the flag (appendix A).
    public static let afterOtherInput = "after other input"

    /// The divider of a message that marks a restart, C2.2's `restarted` and `binding-lost`: `Session restarted 14:40: new
    /// conversation`. `time` is the `{time}` of C11.0, from `hm`, of the message's `at`.
    public static func sessionRestarted(_ time: String) -> String {
        "Session restarted \(time): new conversation"
    }

    /// The divider of a steward's or a conductor's chat whose session began a new conversation, C2.2's `fresh-context`:
    /// `Fresh context 14:40`. `time` is the `{time}` of C11.0, from `hm`, of the message's `at`.
    public static func freshContext(_ time: String) -> String {
        "Fresh context \(time)"
    }

    /// The muted line for what John typed in the session's pane (§7.5): `You, in the pane: {text}`, the text as it stands, or
    /// `You, in the pane` when the message is withheld and its text is `nil`.
    public static func youInThePane(_ text: String?) -> String {
        guard let text else { return "You, in the pane" }
        return "You, in the pane: \(text)"
    }

    /// The muted line for a message another session sent into the chat's session (§7.5).
    public static let anotherSessionSentAMessage = "Another session sent a message"

    /// C11.1's `confirm_command` line: the question asked before text that starts with `!` or `/` goes to a session as a
    /// command (§7.4).
    public static let sendAsCommand = "Send as a command?"

    /// C11.1's `confirm_control` line: the question asked before a steward's control goes, with C11.6's `{effect}` as the
    /// gateway gave it, `pause ingest-steward: it stops nudging and offering`.
    public static func confirmControl(_ effect: String) -> String {
        "Confirm: \(effect)."
    }

    // The words of the chat screen's controls (§7.2, §7.7), which appendix A lists among the controls' words. Done for
    // now, Mark read and Not a question are `RowAction`'s names, as on the row's menu; Send, Next, Pane, Undo and Cancel are the
    // stream's and the item screen's.

    /// The composer's field (§7.2).
    public static let message = "Message"
    /// Under an older agent message folded to its first three lines, which opens it whole (§7.2).
    public static let showMore = "Show more"
    /// Under a message of John's that hera held before its send and offers to send again (§7.7, C2.2's `delivery.resend`).
    public static let sendAgain = "Send again"

    // MARK: The row (§5.2, §13.13; appendix A)

    /// The title of an item whose text set is withheld (C1.6, §13.13), on its row and on the item screen (appendix A) until
    /// the text is fetched.
    public static let positronItem = "Positron item"

    /// The title of a notice of the gateway's own, which has no asker's title, on its row, its header and its screen's
    /// navigation bar (appendix A).
    public static let gatewayTitle = "gateway"

    /// The dimmed line of a chat's row while the turn is the agent's (§5.2, appendix A).
    public static let waitingOnAgent = "waiting on agent"

    /// A row as VoiceOver reads it (§5.2, §15; appendix A): `{kind}, {blocking, }{risky, |protected, }{title}, on {host},
    /// {age}`, then each of `after`, the row's line and its marks' words, after `. `, as in `Poll, blocking, ares-pipeline, on
    /// hera, 11 minutes ago. Write the migration for file (2) only, or both?`. `risk` is `risky`, `protected` or `nil`.
    public static func rowSpoken(
        kind: String, blocking: Bool, risk: String?, title: String, host: String, age: String, after: [String]
    ) -> String {
        var spoken = "\(kind), "
        if blocking { spoken += "blocking, " }
        if let risk { spoken += "\(risk), " }
        spoken += "\(title), on \(host), \(age)"
        for words in after { spoken += ". \(words)" }
        return spoken
    }

    /// The risk VoiceOver reads in a row (`rowSpoken`): `risky`, `protected`, and nothing for a routine item.
    public static func riskSpoken(_ level: RiskLevel) -> String? {
        switch level {
        case .risky: "risky"
        case .protected: "protected"
        default: nil
        }
    }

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

    /// The segment for a notifier that is `ok` and that the day's count has put in a limited mode (C10.2; CC-66; the modes
    /// are C7.8's): `Notifications limited to summaries: {n} of {limit} today` for the mode `summaries`, `Notifications
    /// limited to health notices: {n} of {limit} today` for `health_only`. `sent` is `notifier.sent_today` and `limit`
    /// `notifier.limit`. `nil` for any other mode, `normal` among them, which has no segment.
    public static func notificationsLimited(mode: String, sent: Int, limit: Int) -> String? {
        switch mode {
        case "summaries": "Notifications limited to summaries: \(sent) of \(limit) today"
        case "health_only": "Notifications limited to health notices: \(sent) of \(limit) today"
        default: nil
        }
    }

    /// The segment for a build with 3 days or fewer left, `Build expires in 2 days` (C10.2), and `Build expires in 1 day` on
    /// the last day. The health view's `buildExpires(days:)` is the same fact in C11.7's words.
    public static func freshnessBuildExpires(days: Int) -> String {
        "Build expires in \(self.days(days))"
    }

    /// The freshness line's build segment once the profile has ended, in place of `Build expires in 0 days` (appendix A;
    /// ruling on an ended profile, Task 18). `InboxApp.freshness` composes it where the expiry segment stands.
    public static let buildExpired = "Build expired"

    /// The health view's line once the profile has ended, in place of `This build expires in 0 days` (appendix A; ruling
    /// on an ended profile, Task 18).
    public static let buildHasExpired = "This build has expired"

    /// The segment for the device's own alarms John has not acknowledged, second in the line: `1 alarm` or `{n} alarms`
    /// (C10.2; ruling on F2; an appendix A row).
    public static func standingAlarms(_ n: Int) -> String {
        n == 1 ? "1 alarm" : "\(n) alarms"
    }

    /// The segment for the gateway's `counts.check`.
    public static func toCheck(_ n: Int) -> String {
        "\(n) to check"
    }

    /// `1 day` or `{n} days`: the singular C10.2 and C11.7 give a build's last day, for both of its lines, and the days the
    /// health view gives each device's profile.
    public static func days(_ n: Int) -> String {
        n == 1 ? "1 day" : "\(n) days"
    }

    // MARK: The history's first line and its confirmation (§5.4, C11.6; appendix A)

    /// The history's first line, the day so far: `Today: 63 handled · 41 answered (median 9.8 s) · 15 elsewhere · 7 read`.
    /// `medianSeconds` is the `{s}` of the median, with one decimal as `History.todayLine` makes it, and `nil` when the
    /// device's log holds no answer's duration, which leaves ` (median … s)` out.
    public static func today(handled: Int, answered: Int, medianSeconds: String?, elsewhere: Int, read: Int) -> String {
        let median = medianSeconds.map { " (median \($0) s)" } ?? ""
        return "Today: \(handled) handled · \(answered) answered\(median) · \(elsewhere) elsewhere · \(read) read"
    }

    /// The question asked before `D-n undo` of a steward's decision goes (§5.4, §6.4): C11.1's `confirm_control` form with
    /// C11.6's effect for that control, `Confirm: undo decision D-3.` `decision` is the steward's `D-n`.
    public static func confirmUndoDecision(_ decision: String) -> String {
        confirmControl("undo decision \(decision)")
    }

    // The words of the history screen's controls (§5.4), which appendix A lists among the controls' words. Chat is
    // `RowAction`'s name, as on the row's menu, and Cancel is the item screen's.

    /// The history's filter to the items John answered himself, the untimed alternative to the undo strip (§5.4).
    public static let recentlyAnswered = "Recently Answered"
    /// Puts an item the history lists back in the unread stream (§5.4).
    public static let markUnread = "Mark unread"

    /// The history's button for `D-n undo` of a steward's decision (§5.4): `Undo D-3`. It goes once John has confirmed it
    /// (`confirmUndoDecision(_:)`). `decision` is the steward's `D-n`.
    public static func undoDecision(_ decision: String) -> String {
        "Undo \(decision)"
    }

    // The history's search shows a line at each of two ends that hera's own words do not cover.

    /// What the search shows when hera has no hit for what John typed, in place of the system's `No Results for “…”`: the answer
    /// to "did I miss one" that is no (§5.4; review 1 of Task 35; an appendix A row).
    public static let searchFoundNothing = "Nothing found."

    /// What the search shows when it could not be done and hera gave no line of its own: its answer could not be read, the
    /// pairing has ended, or a key could not be used. A refusal shows hera's reason as it stands (C0.6), and no listener
    /// answering shows `offline(lastSynced:)` (review 1 of Task 35; an appendix A row).
    public static let searchFailed = "Search failed."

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

    /// C11.7's line for an audit whose `head` is below `seq`, the checkpoint this device had verified (F14): the chain was
    /// rewound or replaced on hera.
    public static func auditEndsBeforeCheckpoint(seq: Int) -> String {
        "The audit ends before this device's checkpoint at record \(seq)."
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

    // MARK: The pane (§6.9; appendix A)

    /// Puts the command that attaches a terminal to the session on the pasteboard (`AttachCommand`): the pane's one control, a
    /// word that appendix A lists among the controls' words.
    public static let copy = "Copy"

    /// When hera captured the pane, `as of 14:20:05`, and when it took the health snapshot: `timeS` is then the `{time_s}` of
    /// C11.0, from `hms`. The dashboard's grey values and its header read `as of 14:20` (C11.10), given the `{time}` of `hm`.
    public static func asOf(_ timeS: String) -> String {
        "as of \(timeS)"
    }

    // MARK: The health view (§5.3, §13.1, §13.3, C6.5, C10.1; appendix A)

    /// Which of hera's listeners answered last (§13.1): `Listener: LAN` at home, `Listener: WireGuard` through the tunnel.
    public static func listener(_ listener: Listener) -> String {
        switch listener {
        case .lan: "Listener: LAN"
        case .wg: "Listener: WireGuard"
        }
    }

    /// Where this device's keys live (§13.3): `Secure Enclave` on a device, `software` in the Simulator.
    public static func keyStorage(_ storage: KeyStorageKind) -> String {
        switch storage {
        case .secureEnclave: "Secure Enclave"
        case .software: "software"
        }
    }

    // The health view's sections, the names of what each shows and the words of its values and controls, which appendix A
    // lists among the controls' words. The snapshot's own words, as a source's state or a cause, show as they were sent.

    public static let gateway = "Gateway"
    public static let scanner = "Scanner"
    public static let hosts = "Hosts"
    public static let sources = "Sources"
    public static let writes = "Writes"
    public static let routerCopy = "Router copy"
    public static let notifier = "Notifier"
    public static let executors = "Executors"
    public static let builds = "Builds"
    public static let reconciliation = "Reconciliation"
    public static let thisDevice = "This device"
    public static let roster = "Roster"
    public static let alarms = "Alarms"

    /// The gateway's `env`, `commit` and `started_at`.
    public static let environment = "Environment"
    public static let commit = "Commit"
    public static let started = "Started"
    /// The scanner's `last_pass_at`, `last_pass_ok`, `silent_s`, `hosts_ok` and `hosts_failed`.
    public static let lastPass = "Last pass"
    public static let lastPassSucceeded = "Last pass succeeded"
    public static let silentFor = "Silent for"
    public static let hostsReached = "Hosts reached"
    public static let hostsFailed = "Hosts failed"
    /// The writes' `enabled`, `kill_switch` and `breaker`.
    public static let writesEnabled = "Enabled"
    public static let killSwitch = "Kill switch"
    public static let breaker = "Breaker"
    /// The router copy's `approved_at`, `commits_since`, `files_changed` and `drift`; a build's `approved`.
    public static let approved = "Approved"
    public static let commitsSince = "Commits since"
    public static let filesChanged = "Files changed"
    public static let drift = "Drift"
    /// The notifier's `state`, `sent_today`, `limit` and `mode`.
    public static let state = "State"
    public static let sentToday = "Sent today"
    public static let limit = "Limit"
    public static let mode = "Mode"
    /// A build's `profile_expires_at`, in days, and its `last_refresh`.
    public static let profileExpiresIn = "Profile expires in"
    public static let lastRefresh = "Last refresh"
    /// The reconciliation's `date`, `missing` and `app_only`; its other numbers are its line, `reconciliation(...)`.
    public static let date = "Date"
    public static let missing = "Missing"
    public static let appOnly = "Only in the app"
    /// This device's name, id, keys and build (§13.3, C6.5).
    public static let name = "Name"
    public static let id = "Id"
    public static let keys = "Keys"
    public static let sigKey = "sig"
    public static let rosterKey = "roster"
    public static let build = "Build"

    public static let yes = "Yes"
    public static let no = "No"
    /// The kill switch's state, and two of the full swipe's choices.
    public static let on = "On"
    public static let off = "Off"
    /// The breaker's state and a paused path's, the first words of `stateSince(_:since:cause:)`.
    public static let tripped = "tripped"
    public static let notTripped = "not tripped"
    public static let paused = "paused"

    /// Clears the breaker while it is tripped, signed with `roster` (C3.6); the kill switch is never cleared from a device.
    public static let clearTheBreaker = "Clear the breaker"
    /// Open the router copy's review (§12.1) and the builds' (§14.3).
    public static let reviewRouter = "Review router"
    public static let reviewBuilds = "Review builds"
    /// Approve a device waiting for it, and a review's commit; revoke another device (C3.5, C3.6).
    public static let approve = "Approve"
    public static let revoke = "Revoke"
    /// Acknowledge one of the device's alarms (§12.9, §13.3).
    public static let acknowledge = "Acknowledge"
    /// Shares the time log's records (§6.12, `TimingLog.export()`).
    public static let exportTimeLog = "Export time log"

    // The health view's values that the device composes around the snapshot's words, from `hostHealth` to `rosterDevice`
    // below, are appendix A's lines.

    /// A host the scanner watches (C10.1 `hosts[]`): `reachable · 0 open · 0 blocking`, or `unreachable since 13:02 · 2 open · 1
    /// blocking`. `since` is the `{time}` of C11.0, from `hm`, of the host's `since`, or `nil` when the snapshot gives none,
    /// which leaves `since …` out.
    public static func hostHealth(reachable: Bool, since: String?, open: Int, blocking: Int) -> String {
        let state = reachable ? "reachable" : since.map { "unreachable since \($0)" } ?? "unreachable"
        return "\(state) · \(open) open · \(blocking) blocking"
    }

    /// A state, since when and why: the breaker's, `tripped since 14:02: typed_rate`, a paused path's, `paused: router_drift`,
    /// and the notifier's, `down since 14:02`. `state` is one of the words above or the gateway's as it stands, `since` the
    /// `{time}` of C11.0, from `hm`, and `cause` the gateway's as it stands; each of the last two is left out when the snapshot
    /// gives none.
    public static func stateSince(_ state: String, since: String?, cause: String?) -> String {
        var line = state
        if let since { line += " since \(since)" }
        if let cause { line += ": \(cause)" }
        return line
    }

    /// How a device's last refresh ended (C10.1 `builds[].last_refresh`, §14.3): `ok at 03:12`, `failed at 03:12:
    /// session_expired`, the status and the cause as the gateway sent them. `at` is the `{time}` of C11.0, from `hm`; it and
    /// the cause are left out when the snapshot gives none.
    public static func refreshOutcome(status: String, at: String?, cause: String?) -> String {
        var line = status
        if let at { line += " at \(at)" }
        if let cause { line += ": \(cause)" }
        return line
    }

    /// A number of seconds, `40 s`: the scanner's silence.
    public static func seconds(_ n: Int) -> String {
        "\(n) s"
    }

    /// The health view's value for a field the snapshot gives as null, as the scanner's before any pass or the router copy's
    /// commit before the first approval (C10.1, CC-3; F19): `—` (an appendix A row).
    public static let noValue = "\u{2014}"

    /// `seconds(_:)`, or `noValue` for `nil`.
    public static func seconds(_ n: Int?) -> String {
        n.map { seconds($0) } ?? noValue
    }

    /// `yes` or `no`, or `noValue` for `nil`: a health field that is a yes or no.
    public static func yesOrNo(_ value: Bool?) -> String {
        value.map { $0 ? yes : no } ?? noValue
    }

    /// Names as the gateway sent them, joined by `, `: the hosts the scanner reached and those it failed.
    public static func list(_ names: [String]) -> String {
        names.joined(separator: ", ")
    }

    /// A device on the roster (C6.5): `ipados · pending · secure-enclave`, its platform, state and key storage as the gateway
    /// sent them, then its roster guard when it is not `biometry` (`Apple Watch` for `companion`, `login password` for
    /// `user-presence`; C11.7), then `this device` for the one the app runs on.
    public static func rosterDevice(
        platform: String, state: String, keyStorage: String, rosterGuard: String? = nil, isThisDevice: Bool
    ) -> String {
        let guardName: [String] = switch rosterGuard.flatMap(RosterGuard.init(rawValue:)) {
        case .companion: ["Apple Watch"]
        case .userPresence: ["login password"]
        case .biometry, nil: []
        }
        let parts = [platform, state, keyStorage] + guardName + (isThisDevice ? ["this device"] : [])
        return parts.joined(separator: " · ")
    }

    /// The title of Approve's confirmation for a device whose roster key the login password alone guards (C6.5's
    /// `user-presence`, C11.7).
    public static let loginPasswordOnly = "Its roster key is guarded by the login password only."

    /// The question asked before a revocation goes, which C3.6's `confirmed` stands for: `Revoke iPad?`, the device's name as it
    /// stands (an appendix A row).
    public static func confirmRevoke(_ name: String) -> String {
        "Revoke \(name)?"
    }

    // MARK: The reviews (§12.1, §14.3, C3.2, C3.5; appendix A)

    /// In place of a review's Approve while a diff of it is altered: C11.1's `review_altered` line, which hera would answer an
    /// approval with, shown by the device before any is sent (C3.2, C3.5; ruling on F5, an appendix A row).
    public static let reviewAltered = "Masked or invisible content in the diff: approve it at hera's terminal."

    /// The confirmation asked before a review's commit is approved (§12.1; appendix A): `Approve 2f9b1d6?`. `commit` is the
    /// commit as the review shows it, `shortCommit(_:)`.
    public static func approveCommit(_ commit: String) -> String {
        "Approve \(commit)?"
    }

    /// A commit as the reviews and the health view show it: its first 7 hex digits, git's short form. A value of 7 characters
    /// or fewer, as a build's `dev`, stands whole.
    public static func shortCommit(_ commit: String) -> String {
        String(commit.prefix(7))
    }

    /// `shortCommit(_:)`, or `noValue` for a commit the health snapshot gives as null (C10.1; F19).
    public static func shortCommit(_ commit: String?) -> String {
        commit.map { shortCommit($0) } ?? noValue
    }

    /// Under a diff that hera cut, `diff_truncated` (C3.2: each diff is capped at 256 KiB; an appendix A row).
    public static let diffTruncated = "Diff truncated at 256 KiB"

    // The review's sections, words that appendix A lists among the controls' words.

    public static let commits = "Commits"
    public static let files = "Files"
    public static let diff = "Diff"

    // MARK: The conductors (§7.8, CC-22)

    /// A conductor's line under its name: `director · hera · running`, its role and host as the fleet gave them, then whether it
    /// runs, `running` or `not running`; the host is left out when the fleet gives none (an appendix A row).
    public static func conductor(role: String, host: String?, running: Bool) -> String {
        ([role] + (host.map { [$0] } ?? []) + [running ? "running" : "not running"]).joined(separator: " · ")
    }

    /// A steward's Digest, the control on its row, whose write the strip shows as `digest(steward:)` (C3.4).
    public static let stewardDigest = "Digest"

    // MARK: The iPad's columns and windows (§11)

    // The words of the iPad's sidebar, inspector and windows, which appendix A lists among the controls' words. The
    // sidebar's first entry is `inboxTitle(unread:unreachable:)` without the unreachable hosts, `Inbox 44`, and its Fleet
    // group holds `conductors`.

    /// The sidebar's entry for the read history (§5.4), which `history` heads.
    public static let read = "Read"
    /// The sidebar's group of the sessions and their hosts; slice 1's holds the conductors.
    public static let fleet = "Fleet"
    /// The detail column's control that shows and hides the inspector: the selected item's status line and its pane.
    public static let inspector = "Inspector"
    /// A chat's ⋯ menu item that opens the chat in a window of its own.
    public static let openInNewWindow = "Open in New Window"

    // MARK: The key map (§11)

    /// The line under a risky or protected item's options once a digit, `y` or `n` has armed one of them, which Return then
    /// answers (§6.7, §11; an appendix A row).
    public static let returnToConfirm = "Return to confirm"

    // The words of the key map's sheet, the command palette and the menu bar's commands, which appendix A lists among the
    // controls' words. The commands are otherwise named as the screens name their controls: `nextItem`, `previousItem`,
    // `pane`, `undo`, `send`, `search`, `read`, `conductors`, `inspector`, `yes`, `no`, and `RowAction`'s Open and Chat.

    /// The sheet `?` opens, which shows the key map's table (`KeyMap.rows`).
    public static let keyMap = "Key map"
    /// The sheet ⌘K opens, which finds any action, conductor, session or item, and its sections.
    public static let commandPalette = "Command palette"
    public static let actions = "Actions"
    public static let items = "Items"
    /// The menu bar's menus: the moves and the window's screens, and what is done to the item shown.
    public static let goMenu = "Go"
    public static let itemMenu = "Item"
    /// The Item menu's choice of an option, each `Option 1` to `Option 9`.
    public static let chooseOption = "Choose option"

    public static func option(_ n: Int) -> String {
        "Option \(n)"
    }

    /// The menu bar's commands that no control on screen names.
    public static let confirm = "Confirm"
    public static let reply = "Reply"
    public static let markReadOrDone = "Mark read or Done for now"
    public static let pageDown = "Page down"
    public static let pageUp = "Page up"
    public static let sendAndNext = "Send and next"
    public static let back = "Back"

    // MARK: The settings (§5.6, §6.6; appendix A)

    /// The settings screen's line once `.automatic` has turned the full swipe off (`Settings.fullSwipeTrippedAt`): `Full swipe
    /// turned off: 2 of 60 corrected`. `n` is the full-swipe answers corrected, and `m` all of them, in the log's records that
    /// the verdict which tripped read, as kept with the trip (ruling on Task 27's verdict, Task 30b; review 1 of Task 36).
    public static func fullSwipeTripped(n: Int, m: Int) -> String {
        "Full swipe turned off: \(n) of \(m) corrected"
    }

    /// The hold's stepper, from 0 to 5 s (§6.6): `Hold 3 s` (an appendix A row).
    public static func hold(seconds: Int) -> String {
        "Hold \(seconds) s"
    }

    /// The full swipe's picker (§5.6): it governs only the swipe that answers, so it says so (ruling on Task 36's words; an
    /// appendix A row).
    public static let fullSwipe = "Full swipe to answer"

    /// The full swipe's footer, under its picker: the swipe that marks a notice read or a chat done for now is not the
    /// setting's (ruling on Task 36's words; an appendix A row).
    public static let fullSwipeFooter = "A full swipe still marks a notice read or a chat done for now."

    /// Each choice of the full swipe's picker: `On`, `Off` and `Automatic`.
    public static func fullSwipeSetting(_ setting: FullSwipeSetting) -> String {
        switch setting {
        case .on: on
        case .off: off
        case .automatic: "Automatic"
        }
    }

    // MARK: The rows' words (§5.2, §5.6, §15; M41, M55)

    /// A row's mark for when the asker acts alone: `⏲ 17:00Z`, its own cell, or `⏲ 14:02`.
    public static func deadlineMark(_ when: String) -> String {
        "⏲ \(when)"
    }

    /// A row's mark for a time-sensitive item.
    public static let timeSensitiveMark = "time-sensitive"
    /// A row's mark for an answer that may not have landed (receipt state `uncertain`).
    public static let checkMark = "Check"
    /// A row's mark for a default that won before John's answer (receipt state `not_applied`).
    public static let notAppliedMark = "Not applied"
    /// A row's mark for a steward's 4-hour re-page.
    public static let stillOpenMark = "still open 4h"

    /// A row's mark for a question read again at `time` (UX-15): `re-read 14:02`.
    public static func rereadMark(_ time: String) -> String {
        "re-read \(time)"
    }

    /// A row's mark for an answer waiting in the outbox (§9.5).
    public static let queuedMark = "queued"
    /// A row's mark for an item that cannot be answered here.
    public static let needsPaneMark = "needs the pane"

    /// A kind's tag on its row, its header and the filter bar: `POLL`, `YES/NO`, `CHAT`, `NOTICE`, and a kind this build does
    /// not know, uppercased.
    public static func kindTag(_ kind: ItemKind) -> String {
        switch kind {
        case .poll: "POLL"
        case .yesno: "YES/NO"
        case .chat: "CHAT"
        case .notice: "NOTICE"
        default: kind.rawValue.uppercased()
        }
    }

    /// A kind as VoiceOver says it on a row: `Poll`, `Yes or no`, `Chat`, `Notice`, and a kind this build does not know, as
    /// the gateway wrote it.
    public static func kindSpoken(_ kind: ItemKind) -> String {
        switch kind {
        case .poll: "Poll"
        case .yesno: "Yes or no"
        case .chat: "Chat"
        case .notice: "Notice"
        default: kind.rawValue
        }
    }

    /// The item screen's header line: the kind's tag, with ` !` when its risk is not routine, then the title, the host, the
    /// age and the short id, joined by ` · `: `POLL · ares-pipeline · hera · 11m · q-2b3b5c`.
    public static func headerFirstLine(kindTag: String, bang: Bool, title: String, host: String, age: String, shortId: String)
        -> String
    {
        [bang ? "\(kindTag) !" : kindTag, title, host, age, shortId].joined(separator: " · ")
    }

    /// A row's answer as VoiceOver and the menus name it: `Answer 1: File (2) only, recommended`.
    public static func answerAction(key: String, label: String, recommended: Bool) -> String {
        "Answer \(key): \(label)" + (recommended ? ", recommended" : "")
    }

    /// The full swipe's answer on its button, the recommended option's: `1 · File (2) only ★`.
    public static func fullSwipeTitle(key: String, label: String) -> String {
        "\(key) · \(label) ★"
    }

    /// A row's action that opens the item.
    public static let openAction = "Open"
    /// A row's action that marks a notice or a question read.
    public static let markReadAction = "Mark read"
    /// A row's action that closes a chat until the agent writes again.
    public static let doneForNowAction = "Done for now"
    /// A row's and a bar's action that opens the item's chat.
    public static let chatAction = "Chat"
    /// A row's action that opens the asking session's pane.
    public static let openPaneAction = "Open pane"
    /// A row's and a screen's action that marks an item noise (§6.10).
    public static let notAQuestionAction = "Not a question"
    /// A row's and a screen's action that copies the item's id.
    public static let copyIdAction = "Copy id"

    /// A steward question's Reply, which takes a letter and a condition (§6.4).
    public static let replyWithCondition = "Reply (letter, condition)"
    /// A yes/no's Chat whose session takes No, then a message (§6.4).
    public static let chatAfterNo = "Chat (No, then chat)"

    /// The filter bar's word for a filter on risky items.
    public static let riskyFilterWord = "risky"

    /// The filter bar's word for a filter on `topic`: `+nix-config`.
    public static func topicFilterWord(_ topic: String) -> String {
        "+\(topic)"
    }

    // MARK: A store that cannot open (§13.7)

    /// The window's line while the app's model cannot be made because its store does not open: a protection that cannot be
    /// set, a migration that fails on a full disk, or a damaged store that cannot be moved aside; and the pairing screen's
    /// once a pairing hera took cannot be read back from the store. The next launch tries again in both; the window also
    /// tries at each return to the front and at each link, the pairing screen not, so the line claims the launch alone
    /// (ruling on Task 35b's claim). The error itself goes to the unified log, never to the screen (review 1 of Task 30b; an
    /// appendix A row).
    public static let storeCouldNotOpen = "Store could not open: tries again at the app's next launch"

    /// The 2 s line of a sheet whose read of the store failed, as while the device locks (§13.7): `Not sent ({n}) · Review`'s
    /// answers, or the filter's choices, which then show as they were (ruling on Task 32's reads, Task 35b; an appendix A
    /// row).
    public static let storeCouldNotBeRead = "Store could not be read."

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

    /// A time of the health view's (C10.1, §12.9): `HH:mm`, or `HH:mm:ss` with `seconds`, when `date` falls on `now`'s day in
    /// `timeZone`, and with its day and month before it otherwise, `3 Nov 14:02`, so that a router copy approved last week
    /// does not read as today's (ruling on Task 36's health times).
    public static func dated(_ date: Date, now: Date, _ timeZone: TimeZone, seconds: Bool = false) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        let time = seconds ? "HH:mm:ss" : "HH:mm"
        return clock(date, timeZone, calendar.isDate(date, inSameDayAs: now) ? time : "d MMM " + time)
    }

    /// A formatter per call: `DateFormatter` is not `Sendable`, and these run a few times a second at most.
    private static func clock(_ date: Date, _ timeZone: TimeZone, _ format: String) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = timeZone
        formatter.dateFormat = format
        return formatter.string(from: date)
    }

    // MARK: Phase 2A: dialog

    // The dialog plan's Appendix A, which extends the slice-1 plan's appendix A.

    /// A Reply in its hold, C11.2's `held`/`reply` template: `Replied · ares-pipeline · Undo`, and `Replied · Undo` when no title
    /// shows, as for a Positron item or an asker without one. The strip shows it from the tap until the 202's receipt text.
    public static func replied(_ title: String?) -> String {
        held("Replied", title)
    }

    /// A Chat about this in its hold, C11.2's `held`/`chat` template: `Chat · ares-pipeline · Undo`, or `Chat · Undo`.
    public static func chatHeld(_ title: String?) -> String {
        held("Chat", title)
    }

    /// A No, then chat in its hold, C11.2's `held`/`no_then_chat` template: `No, then chat · ingest-worker-2 · Undo`, or
    /// `No, then chat · Undo`.
    public static func noThenChatHeld(_ title: String?) -> String {
        held("No, then chat", title)
    }

    /// `{word} · {title} · Undo`, or `{word} · Undo` with no title: a dialog write's held line (C11.0, C11.2).
    private static func held(_ word: String, _ title: String?) -> String {
        [word, title, undo].compactMap { $0 }.joined(separator: " · ")
    }

    /// C11.1's `one_line` line, which the device shows itself in the Reply and No, then chat sheet (CC-50).
    public static let oneLine = "One line only: no line break or tab."

    /// C11.1's `text_too_long` with `{n}` 2000, the limit of a Reply's and a No, then chat's text, shown by the device in the
    /// sheet (CC-50).
    public static let replyTooLong = "Too long: at most 2000 characters."

    /// The No, then chat sheet's prompt (C11.7).
    public static let noThenChatPrompt = "What should the agent do instead?"

    /// Under the field of the Reply sheet and of the No, then chat sheet (C11.7).
    public static let oneLineHint = "One line, at most 2,000 characters"

    /// The health view's label for the router copy's capabilities (C11.7, C10.1).
    public static let capabilities = "Capabilities"

    /// The router copy's capabilities as the health view shows them: the names of those that are true, `R1 R2 R6 R8`, R8
    /// named only when No, then chat comes with it and `R8 (answers only)` when the copy carries the one-time answers
    /// without it (S7), and `Handover` after the R names while the copy carries the handover, as `R1 R2 R6 R8 Handover`;
    /// and `noValue` when none is, or when the gateway reports none (C11.7, C10.1). A copy with no R name and the
    /// handover would read `Handover`; hera serves none such, since a copy carries `handover` only with `r2` (C8.9).
    public static func capabilityNames(_ c: RouterCapabilities?) -> String {
        guard let c else { return noValue }
        let r8 = c.noThenChat ? "R8" : r8AnswersOnly
        let names = [(c.r1, "R1"), (c.r2, "R2"), (c.r6, "R6"), (c.r8, r8), (c.handover, handover)].filter(\.0).map(\.1)
        return names.isEmpty ? noValue : names.joined(separator: " ")
    }

    /// The health view's name for R8 when the router copy carries its one-time answers without No, then chat (`r8` true,
    /// `no_then_chat` false; S7, C10.1).
    public static let r8AnswersOnly = "R8 (answers only)"

    /// The health view's name for the handover of what the chat showed, after the R names, while the router copy carries
    /// it (`handover` true; C11.7, C10.1, C8.9).
    public static let handover = "Handover"

    /// The item screen's ⋯ menu entry that opens a chat with the item's session (§7.8; this plan's entry point until the
    /// dashboard).
    public static let chatWithSession = "Chat with the session"

    // MARK: Phase 2B: the dashboard

    // The dashboard plan's Appendix A, which extends the slice-1 and the dialog plans' appendices: C11.10's device lines. A
    // session's `reason.text` and `doing` are the gateway's (C3.8, C11.9) and pass through no member. Lines the dashboard
    // shows that are declared above: `fleet`, `asOf(_:)`, `hostUnreachable(_:age:)`, `scannerSilent(minutes:)`,
    // `conductor(role:host:running:)`, `hosts`, `chatAction`, `positronItem`, `stewardDigest`.

    /// A session's word (C3.8's Word column), and `nil` for a status outside the nine, which shows its reason alone (C3.7).
    public static func fleetWord(_ status: FleetStatus) -> String? {
        switch status {
        case .unreachable: "Unreachable"
        case .needsYou: "Needs you"
        case .error: "Error"
        case .limited: "Limited"
        case .paused: "Paused"
        case .stale: "Stale"
        case .working: "Working"
        case .idle: "Idle"
        case .stopped: "Stopped"
        default: nil
        }
    }

    /// The Fleet's header: hera and the sessions it lists, `hera 43` (C10.2).
    public static func fleetHostCount(_ host: String, _ n: Int) -> String {
        "\(host) \(n)"
    }

    /// The Fleet's header: the sessions the remotes list, summed, `remotes 13` (C10.2).
    public static func fleetRemotes(_ n: Int) -> String {
        "remotes \(n)"
    }

    /// The Fleet's header while agent-mail is paused on `host` (C10.2).
    public static func mailPaused(on host: String) -> String {
        "mail paused on \(host)"
    }

    /// The same segment while the read behind it is old (C3.7's grey for a Host's `mail_paused`): `mail paused on hera as
    /// of 14:05`. `time` is the `{time}` of C11.0, from `hm`, of `sources.mail_doctor`'s `as_of`.
    public static func mailPaused(on host: String, asOf time: String) -> String {
        "mail paused on \(host) as of \(time)"
    }

    /// The failure line of one of the fleet's three readers, by its name in the health snapshot's `sources` (C10.1, C10.2):
    /// `channels`, `mail_doctor` or `session_output`. `nil` for any other source, which has no line here.
    public static func fleetSourceFailed(_ source: String) -> String? {
        switch source {
        case "channels": "Topics unreadable: agent-mail channels failed"
        case "mail_doctor": "Mail pause unknown: agent-mail doctor failed"
        case "session_output": "Last responses unreadable: agent-deck session output failed"
        default: nil
        }
    }

    /// The first section's heading: the sessions whose word is Needs you, and how many (§10.1).
    public static func needsYou(_ n: Int) -> String {
        "Needs you \(n)"
    }

    /// A section's heading, and the iPad sidebar's entry (§10.1, §11).
    public static let stewardsAndConductors = "Stewards and conductors"
    /// A section's heading, and the iPad sidebar's entry (§10.1, §11).
    public static let topics = "Topics"

    /// A host's section's heading, `Sessions · hera` (§10.1).
    public static func sessionsOn(_ host: String) -> String {
        "Sessions · \(host)"
    }

    /// A host's line: its archived sessions, which the snapshot leaves out and counts (§10.1).
    public static func archived(_ n: Int) -> String {
        "\(n) archived"
    }

    /// A host's line while its listing fails. `time` is the `{time}` of C11.0, from `hm`, of the host's `since`.
    public static func hostUnreachableSince(_ time: String) -> String {
        "unreachable since \(time)"
    }

    /// A host's collapsed group of stopped sessions, `Stopped 21 ›` (§10.1).
    public static func stoppedGroup(_ n: Int) -> String {
        "Stopped \(n) ›"
    }

    /// The iPad sidebar's entry for the first section, whose heading carries a count (§11).
    public static let needsYouEntry = "Needs you"

    /// One of the Fleet table's sort orders (§11), and the heading of a steward's detail over its word and its line (§10.5).
    public static let status = "Status"
    /// One of the Fleet table's sort orders (§11).
    public static let sortHost = "Host"
    /// One of the Fleet table's sort orders (§11).
    public static let sortLastActivity = "Last activity"

    /// A session row's last line while the session does something its doing line names (§10.3). `doing` is the gateway's
    /// (C11.9), as it stands.
    public static func doing(_ doing: String) -> String {
        "doing: \(doing)"
    }

    /// A session row's last line otherwise (§10.3): the first line of its last response, `said 14:02 "Pushed a59751f"`.
    /// `time` is the `{time}` of C11.0, from `hm`, of `said_at`, and `nil` when the read gives none, which leaves it out.
    public static func said(_ said: String, at time: String?) -> String {
        guard let time else { return "said \"\(said)\"" }
        return "said \(time) \"\(said)\""
    }

    /// A session's role mark (C3.7), and `nil` for a role outside the three.
    public static func roleMark(_ role: FleetRole) -> String? {
        switch role {
        case .director: "director"
        case .steward: "steward"
        case .conductor: "conductor"
        default: nil
        }
    }

    /// A topic or a channel as agent-mail writes it, `+nix-config`.
    public static func plus(_ name: String) -> String {
        "+\(name)"
    }

    /// A steward's line, from its STATUS (§10.5): `tick 15 · open 6 · active 2 · last post 20m ago`, ending `last post none`
    /// when STATUS gives no stamp. `lastPost` is `Ages.within`.
    public static func stewardLine(tick: Int, open: Int, active: Int, lastPost: String?) -> String {
        "tick \(tick) · open \(open) · active \(active) · " + (lastPost.map { "last post \($0) ago" } ?? "last post none")
    }

    /// After a steward's line while its STATUS reports its doorbell `missing`.
    public static let doorbellMissing = "doorbell missing"
    /// A steward's line while its STATUS is missing or out of its form.
    public static let noStatus = "no STATUS"
    /// The line of a conductor that has no session, and of the director while it does not run.
    public static let notRunning = "not running"

    /// The director's line: `running · last scan 40 s ago`, `running` alone while the health snapshot gives no last pass, and
    /// `not running`. `lastScan` is `Ages.within` of the scanner's last pass.
    public static func directorLine(running: Bool, lastScan: String?) -> String {
        guard running else { return notRunning }
        guard let lastScan else { return "running" }
        return "running · last scan \(lastScan) ago"
    }

    /// A topic's posts in the last 7 days.
    public static func posts(_ n: Int) -> String {
        n == 1 ? "1 post in 7 days" : "\(n) posts in 7 days"
    }

    /// A topic's newest post, `last 18:48Z`, and `last post none` without one. `time` is `hmZ`.
    public static func lastPost(_ time: String?) -> String {
        guard let time else { return "last post none" }
        return "last \(time)"
    }

    /// A topic's listed subscribers, counted.
    public static func members(_ n: Int) -> String {
        n == 1 ? "1 member" : "\(n) members"
    }

    /// Under the topics while agent-mail cut its text, so that topics past the cut are missing (C3.7 `sources.channels`).
    public static let topicsCut = "Topics cut at 8 KB"

    /// In the Fleet's list while the Mac has idled in front (`InboxApp.idledInFront`; §13.13, C1.6): after ten minutes
    /// with no click or key press the fleet is dropped with the Positron text, and the list, left with its header, says
    /// why it is empty. A click or a key brings the fleet back. The device's own line.
    public static let hiddenWhileIdle = "Hidden while this Mac is idle"

    /// In the Fleet's list, under its header, where there is no snapshot to draw and hera cannot be reached
    /// (`FleetHeader.listLine`): the fleet is held in memory only and goes when the app leaves the front (C1.6), so a
    /// Fleet opened again while offline has its header's `Offline · last synced {time}` and no row, and says so rather
    /// than stand blank. The device's own line.
    public static let nothingToShowWhileUnreachable = "Nothing to show while hera is unreachable"

    /// A heading of a topic's screen and of a steward's detail.
    public static let purpose = "Purpose"
    /// A topic's screen: the heading over the names agent-mail lists.
    public static let subscribersListed = "Subscribers listed"

    /// A topic's screen: the steward whose topic it is.
    public static func stewardNamed(_ name: String) -> String {
        "Steward \(name)"
    }

    /// A topic's screen, for a topic that no steward keeps.
    public static let noSteward = "No steward"

    /// A session's detail: the heading over its last response, `Last response 14:08`. `time` is the `{time}` of C11.0, from
    /// `hm`, and `nil` when the response carries none, which leaves it out.
    public static func lastResponse(at time: String?) -> String {
        guard let time else { return "Last response" }
        return "Last response \(time)"
    }

    /// A session's detail, for a session that has said nothing yet.
    public static let noLastResponse = "No last response"
    /// A session's detail, under a last response that hera cut.
    public static let lastResponseCut = "Last response cut at 64 KB"
    /// A session's detail: the heading over its doing line.
    public static let doingHeading = "Doing"
    /// A session's detail: the heading over its open items.
    public static let openItems = "Open items"

    /// A steward's detail: the heading over TOPIC.md's members.
    public static let membersHeading = "Members"
    /// A steward's detail: the heading over its open questions.
    public static let openQuestions = "Open questions"
    /// A steward's detail: the heading over its newest decisions.
    public static let decisions = "Decisions"
    /// A steward's detail: the control that reads DIGEST.md's text (§10.5), beside the typed `stewardDigest`.
    public static let readDigest = "Read DIGEST.md"
    /// A steward's detail, for a steward that has no DIGEST.md.
    public static let noDigest = "No DIGEST.md"
    /// A steward's detail, under a DIGEST.md that hera cut.
    public static let digestCut = "DIGEST.md cut at 32 KB"

    /// A member's row, each cell as TOPIC.md writes it: `nix-1 · hera · claude`.
    public static func member(name: String, host: String, harness: String) -> String {
        "\(name) · \(host) · \(harness)"
    }

    /// A decision's line: `D-7 21:40Z · nix-4 A · by John`. `time` is `hmZ` of its stamp. A decision with no q-id leaves the
    /// question and its letter out, and one with no letter names the question alone. The last part says who decided, by
    /// `by`'s form: John, the steward's default, a worker, or, for `other` and for a value this build does not know, `who`,
    /// the `by:` field as the steward wrote it (C3.7).
    public static func decision(
        _ decision: String, at time: String, qId: String?, letter: String?, by: DecisionBy, who: String
    ) -> String {
        let question = qId.map { qId in letter.map { "\(qId) \($0)" } ?? qId }
        let decider = switch by {
        case .john: "by John"
        case .steward: "by steward default"
        case .worker: "by a worker"
        default: "by \(who)"
        }
        return ["\(decision) \(time)", question, decider].compactMap { $0 }.joined(separator: " · ")
    }

    /// A steward's and a topic's time, which keeps its own UTC form (C11.0): `18:48Z`, whatever the device's zone.
    public static func hmZ(_ date: Date) -> String {
        clock(date, TimeZone(secondsFromGMT: 0)!, "HH:mm") + "Z"
    }

    /// A session's row as VoiceOver reads it (§15), as `rowSpoken` reads an item's: `{word}, {title}, on {host}, {reason},
    /// {role}, {age}`, a part the row lacks left out, then each of `after`, the row's last line, that line's own
    /// `as of {time}` while its read greys it, and the row's `as of {time}`, after `. `, as in `Needs you, ares-pipeline,
    /// on hera, 1 waiting on you, 11 minutes ago. said 14:08 "…"`. `age` is `Ages.spoken`.
    public static func fleetRowSpoken(
        word: String?, title: String, host: String, reason: String, role: String?, age: String?, after: [String]
    ) -> String {
        spoken([word, title, "on \(host)", reason, role, age], after: after)
    }

    /// A conductor's row as VoiceOver reads it (§15): `{name}, +{topic}, {word}, {reason}. {line}`, a part the row lacks left
    /// out, then `. as of {time}` while the row is grey. `topic` is `plus` of the steward's topic, and `asOf` is `asOf(_:)`.
    public static func conductorRowSpoken(
        name: String, topic: String?, word: String?, reason: String?, line: String, asOf: String? = nil
    ) -> String {
        spoken([name, topic, word, reason], after: [line, asOf])
    }

    /// A topic's row as VoiceOver reads it (§15): `+{channel}. {line}`, then `. as of {time}` while the row is grey. `name`
    /// is `plus` of the channel, and `asOf` is `asOf(_:)`.
    public static func topicRowSpoken(name: String, line: String, asOf: String? = nil) -> String {
        spoken([name], after: [line, asOf])
    }

    /// A row's parts joined by `, `, then each of `after` after `. `; a `nil` of either is left out.
    private static func spoken(_ parts: [String?], after: [String?]) -> String {
        ([parts.compactMap { $0 }.joined(separator: ", ")] + after.compactMap { $0 }).joined(separator: ". ")
    }

    /// The command palette's section of sessions (§11's ⌘K row).
    public static let sessions = "Sessions"
}
