import AgentInboxCore
import Testing

/// The lines and words of the pane, the health view, the reviews, the conductors and the settings (§5.3, §5.6, §6.6, §6.9,
/// §7.8, §12.1, §13.1, §13.3, §14.3; C3.2, C3.6, C6.5, C10.1; appendix A; Task 36), which the views take from `Lines` and
/// compose nothing of (C11.0).
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@Suite struct SideScreenLinesTests {
    /// Appendix A's rows for the health and pane views, and the review's confirmation, which shows a commit's first 7 hex.
    @Test func appendixALinesOfTheSideScreens() {
        #expect(Lines.listener(.lan) == "Listener: LAN" && Lines.listener(.wg) == "Listener: WireGuard")
        #expect(Lines.asOf("14:20:05") == "as of 14:20:05")
        let commit = "2f9b1d6e4a8c0357e1b9d4f6a2c8e0b5d7f3a1c9"
        #expect(Lines.shortCommit(commit) == "2f9b1d6" && Lines.approveCommit(Lines.shortCommit(commit)) == "Approve 2f9b1d6?")
        #expect(Lines.shortCommit("dev") == "dev" && Lines.shortCommit("") == "")
    }

    /// Where the keys live, as "This device" says it (§13.3, Task 40's device tests).
    @Test func theKeysStorage() {
        #expect(Lines.keyStorage(.secureEnclave) == "Secure Enclave" && Lines.keyStorage(.software) == "software")
    }

    /// The health view's values: the gateway's words as it sent them, with the device's own between them.
    @Test func theHealthViewsValues() {
        #expect(Lines.hostHealth(reachable: true, since: nil, open: 0, blocking: 0) == "reachable · 0 open · 0 blocking")
        #expect(Lines.hostHealth(reachable: false, since: "13:02", open: 2, blocking: 1) == "unreachable since 13:02 · 2 open · 1 blocking")
        #expect(Lines.hostHealth(reachable: false, since: nil, open: 11, blocking: 9) == "unreachable · 11 open · 9 blocking")
        #expect(Lines.stateSince(Lines.notTripped, since: nil, cause: nil) == "not tripped")
        #expect(Lines.stateSince(Lines.tripped, since: "14:02", cause: "typed_rate") == "tripped since 14:02: typed_rate")
        #expect(Lines.stateSince(Lines.paused, since: nil, cause: "router_drift") == "paused: router_drift")
        #expect(Lines.stateSince("down", since: "14:02", cause: nil) == "down since 14:02")
        #expect(Lines.refreshOutcome(status: "ok", at: "03:12", cause: nil) == "ok at 03:12")
        #expect(Lines.refreshOutcome(status: "failed", at: "03:12", cause: "session_expired") == "failed at 03:12: session_expired")
        #expect(Lines.refreshOutcome(status: "partial", at: nil, cause: nil) == "partial")
        #expect(Lines.seconds(40) == "40 s" && Lines.days(1) == "1 day" && Lines.days(4) == "4 days" && Lines.days(0) == "0 days")
        #expect(Lines.list(["hera", "andoria-08"]) == "hera, andoria-08" && Lines.list([]) == "")
        #expect(Lines.yes == "Yes" && Lines.no == "No" && Lines.on == "On" && Lines.off == "Off")
    }

    /// A device on the roster, and the question a revocation asks (C3.6's `confirmed`).
    @Test func theRostersLines() {
        #expect(Lines.rosterDevice(platform: "ipados", state: "pending", keyStorage: "secure-enclave", isThisDevice: false)
            == "ipados · pending · secure-enclave")
        #expect(Lines.rosterDevice(platform: "ios", state: "active", keyStorage: "secure-enclave", isThisDevice: true)
            == "ios · active · secure-enclave · this device")
        #expect(Lines.confirmRevoke("iPad") == "Revoke iPad?")
    }

    /// A conductor's line under its name (§7.8): its role and host as the fleet gave them, then whether it runs.
    @Test func aConductorsLine() {
        #expect(Lines.conductor(role: "director", host: "hera", running: true) == "director · hera · running")
        #expect(Lines.conductor(role: "steward", host: nil, running: false) == "steward · not running")
    }

    /// The settings (§5.6, §6.6): the hold's stepper, and the full swipe's three choices, which the screen lists itself.
    @Test func theSettingsWords() {
        #expect((0...5).map(Lines.hold(seconds:)) == ["Hold 0 s", "Hold 1 s", "Hold 2 s", "Hold 3 s", "Hold 4 s", "Hold 5 s"])
        // Ruling on Task 36's words: the picker names what it governs, and its footer what it does not.
        #expect(Lines.fullSwipe == "Full swipe to answer")
        #expect(Lines.fullSwipeFooter == "A full swipe still marks a notice read or a chat done for now.")
        #expect([FullSwipeSetting.on, .off, .automatic].map(Lines.fullSwipeSetting) == ["On", "Off", "Automatic"])
    }

    /// The controls' words, as the UI tests find them.
    @Test func theControlsWords() {
        #expect(Lines.copy == "Copy" && Lines.approve == "Approve" && Lines.revoke == "Revoke" && Lines.acknowledge == "Acknowledge")
        #expect(Lines.clearTheBreaker == "Clear the breaker" && Lines.reviewRouter == "Review router" && Lines.reviewBuilds == "Review builds")
        #expect(Lines.exportTimeLog == "Export time log" && Lines.stewardDigest == "Digest")
        #expect(Lines.diffTruncated == "Diff truncated at 256 KiB")
        // M57: the pairing screen's line above Scan.
        #expect(Lines.scan == "Scan" && Lines.scanHint == "Run agent-inbox pair on hera, then scan its code.")
        // Ruling on Task 35b's claim: the line promises the next launch alone, which both of its screens try again at.
        #expect(Lines.storeCouldNotOpen == "Store could not open: tries again at the app's next launch")
    }

    /// M41, M55: the rows', the menus' and the bar's own words are `Lines` members, each spelled once, which the row, the
    /// filter bar, the header, the swipes, VoiceOver and the escapes read.
    @Test func theRowsMenusAndEscapesWordsAreLinesMembers() {
        #expect(Lines.deadlineMark("17:00Z") == "⏲ 17:00Z" && Lines.rereadMark("14:02") == "re-read 14:02")
        #expect([Lines.timeSensitiveMark, Lines.checkMark, Lines.notAppliedMark, Lines.stillOpenMark, Lines.queuedMark,
                  Lines.needsPaneMark]
                == ["time-sensitive", "Check", "Not applied", "still open 4h", "queued", "needs the pane"])
        #expect([ItemKind.poll, .yesno, .chat, .notice].map(Lines.kindTag) == ["POLL", "YES/NO", "CHAT", "NOTICE"])
        #expect([ItemKind.poll, .yesno, .chat, .notice].map(Lines.kindSpoken) == ["Poll", "Yes or no", "Chat", "Notice"])
        #expect(Lines.headerFirstLine(kindTag: "YES/NO", bang: true, title: "w", host: "h", age: "6m", shortId: "q-4a5b6c")
                == "YES/NO ! · w · h · 6m · q-4a5b6c")
        #expect(Lines.answerAction(key: "1", label: "File (2) only", recommended: true)
                == "Answer 1: File (2) only, recommended")
        #expect(Lines.answerAction(key: "2", label: "Both", recommended: false) == "Answer 2: Both")
        #expect(Lines.fullSwipeTitle(key: "1", label: "File (2) only") == "1 · File (2) only ★")
        #expect([Lines.openAction, Lines.markReadAction, Lines.doneForNowAction, Lines.chatAction, Lines.openPaneAction,
                  Lines.notAQuestionAction, Lines.copyIdAction]
                == ["Open", "Mark read", "Done for now", "Chat", "Open pane", "Not a question", "Copy id"])
        #expect(Lines.replyWithCondition == "Reply (letter, condition)" && Lines.chatAfterNo == "Chat (No, then chat)")
        #expect(Lines.riskyFilterWord == "risky" && Lines.topicFilterWord("nix-config") == "+nix-config")
    }

    /// The re-review of slice E: the gateway notice's title, the chat row's dimmed line and the words of a row's spoken label
    /// are `Lines` members too.
    @Test func theRowsTitleDimmedLineAndSpokenWordsAreLinesMembers() {
        #expect(Lines.gatewayTitle == "gateway" && Lines.waitingOnAgent == "waiting on agent")
        #expect([RiskLevel.routine, .risky, .protected].map(Lines.riskSpoken) == [nil, "risky", "protected"])
        #expect(Lines.rowSpoken(kind: "Poll", blocking: true, risk: "risky", title: "w", host: "hera", age: "6 minutes ago",
                                after: ["Ask?", "queued"])
                == "Poll, blocking, risky, w, on hera, 6 minutes ago. Ask?. queued")
        #expect(Lines.rowSpoken(kind: "Notice", blocking: false, risk: nil, title: "gateway", host: "hera", age: "now", after: [])
                == "Notice, gateway, on hera, now")
    }
}
