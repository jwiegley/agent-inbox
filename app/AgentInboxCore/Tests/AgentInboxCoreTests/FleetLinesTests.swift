import Foundation
import Testing
import AgentInboxCore

/// The lines the dashboard adds (the dashboard plan's Appendix A; C11.10), and the ages they hold.
@Suite struct FleetLinesTests {
    @Test func theNineWordsAreC38s() {
        #expect(FleetStatus.precedence.map(Lines.fleetWord) == ["Unreachable", "Needs you", "Error", "Limited", "Paused", "Stale", "Working", "Idle", "Stopped"])
        #expect(Lines.fleetWord("napping") == nil)
    }
    @Test func agesAreC1110s() {
        #expect([0, 59, 60, 3599, 3600, 86_399, 86_400].map(Ages.short(seconds:)) == ["now", "now", "1m", "59m", "1h", "23h", "1d"])
        #expect([0, 40, 59, 60, 7200].map(Ages.within(seconds:)) == ["0 s", "40 s", "59 s", "1m", "2h"])
        #expect(Ages.spoken(seconds: 715) == "11 minutes ago" && Ages.spoken(seconds: 30) == "now")
    }
    @Test func theHeadersAndTheSectionsLines() {
        #expect(Lines.fleetHostCount("hera", 43) == "hera 43" && Lines.fleetRemotes(13) == "remotes 13")
        #expect(Lines.mailPaused(on: "hera") == "mail paused on hera")
        #expect(Lines.mailPaused(on: "hera", asOf: "14:05") == "mail paused on hera as of 14:05")
        #expect(Lines.fleetSourceFailed("channels") == "Topics unreadable: agent-mail channels failed")
        #expect(Lines.fleetSourceFailed("mail_doctor") == "Mail pause unknown: agent-mail doctor failed")
        #expect(Lines.fleetSourceFailed("session_output") == "Last responses unreadable: agent-deck session output failed")
        #expect(Lines.fleetSourceFailed("catalog") == nil)
        #expect(Lines.needsYou(3) == "Needs you 3" && Lines.stewardsAndConductors == "Stewards and conductors" && Lines.topics == "Topics")
        #expect(Lines.sessionsOn("hera") == "Sessions · hera" && Lines.archived(2) == "2 archived")
        #expect(Lines.hostUnreachableSince("12:14") == "unreachable since 12:14" && Lines.stoppedGroup(21) == "Stopped 21 ›")
        #expect([Lines.needsYouEntry, Lines.hosts, Lines.status, Lines.sortHost, Lines.sortLastActivity] == ["Needs you", "Hosts", "Status", "Host", "Last activity"])
    }
    @Test func theRowsLines() {
        #expect(Lines.doing("workflow: ledger-check · 3/5 · 6m12s") == "doing: workflow: ledger-check · 3/5 · 6m12s")
        #expect(Lines.said("Pushed a59751f", at: "14:02") == #"said 14:02 "Pushed a59751f""# && Lines.said("Pushed a59751f", at: nil) == #"said "Pushed a59751f""#)
        #expect([FleetRole.director, .steward, .conductor].map(Lines.roleMark) == ["director", "steward", "conductor"])
        #expect(Lines.plus("nix-config") == "+nix-config")
        #expect(Lines.stewardLine(tick: 15, open: 6, active: 2, lastPost: "20m") == "tick 15 · open 6 · active 2 · last post 20m ago")
        #expect(Lines.stewardLine(tick: 15, open: 6, active: 2, lastPost: nil) == "tick 15 · open 6 · active 2 · last post none")
        #expect([Lines.doorbellMissing, Lines.noStatus, Lines.notRunning] == ["doorbell missing", "no STATUS", "not running"])
        #expect(Lines.directorLine(running: true, lastScan: "40 s") == "running · last scan 40 s ago")
        #expect(Lines.directorLine(running: true, lastScan: nil) == "running" && Lines.directorLine(running: false, lastScan: "40 s") == "not running")
        #expect(Lines.posts(12) == "12 posts in 7 days" && Lines.posts(1) == "1 post in 7 days")
        #expect(Lines.lastPost("18:48Z") == "last 18:48Z" && Lines.lastPost(nil) == "last post none")
        #expect(Lines.members(3) == "3 members" && Lines.members(1) == "1 member" && Lines.topicsCut == "Topics cut at 8 KB")
        #expect(Lines.hiddenWhileIdle == "Hidden while this Mac is idle")
        #expect(Lines.nothingToShowWhileUnreachable == "Nothing to show while hera is unreachable")
        #expect(Lines.hmZ(WireTime(string: "2026-11-07T18:48:03.000Z")!.date) == "18:48Z")
    }
    @Test func theDetailsLines() {
        #expect([Lines.purpose, Lines.subscribersListed, Lines.noSteward] == ["Purpose", "Subscribers listed", "No steward"])
        #expect(Lines.stewardNamed("nix-steward") == "Steward nix-steward")
        #expect(Lines.lastResponse(at: "14:08") == "Last response 14:08" && Lines.lastResponse(at: nil) == "Last response")
        #expect([Lines.noLastResponse, Lines.lastResponseCut, Lines.doingHeading, Lines.openItems, Lines.chatAction]
            == ["No last response", "Last response cut at 64 KB", "Doing", "Open items", "Chat"])
        #expect([Lines.membersHeading, Lines.openQuestions, Lines.decisions, Lines.readDigest, Lines.noDigest, Lines.digestCut]
            == ["Members", "Open questions", "Decisions", "Read DIGEST.md", "No DIGEST.md", "DIGEST.md cut at 32 KB"])
        #expect(Lines.member(name: "nix-1", host: "hera", harness: "claude") == "nix-1 · hera · claude")
        func line(_ by: DecisionBy, q: String? = "nix-4", letter: String? = "A") -> String {
            Lines.decision("D-7", at: "21:40Z", qId: q, letter: letter, by: by, who: "ares-1, by mail")
        }
        #expect(line(.john) == "D-7 21:40Z · nix-4 A · by John" && line(.steward) == "D-7 21:40Z · nix-4 A · by steward default")
        #expect(line(.worker) == "D-7 21:40Z · nix-4 A · by a worker" && line(.other) == "D-7 21:40Z · nix-4 A · by ares-1, by mail")
        #expect(line("committee") == line(.other) && line(.john, q: nil, letter: nil) == "D-7 21:40Z · by John")
        #expect(line(.john, letter: nil) == "D-7 21:40Z · nix-4 · by John" && Lines.sessions == "Sessions")
    }

    // MARK: Beyond the plan's own cases

    /// A span that reads negative, as when a stamp is ahead of the clock it is read against, is no time.
    @Test func anAgeIsNeverNegative() {
        #expect(Ages.short(seconds: -5) == "now" && Ages.within(seconds: -5) == "0 s" && Ages.spoken(seconds: -5) == "now")
        #expect(Ages.spoken(seconds: 60) == "1 minute ago" && Ages.spoken(seconds: 7200) == "2 hours ago" && Ages.spoken(seconds: 86_400) == "1 day ago")
        #expect(Ages.within(seconds: 3599) == "59m" && Ages.within(seconds: 172_800) == "2d")
    }

    /// The spellings from two moments are the spellings from their seconds: nothing of slice 1's ages moved.
    @Test func theAgesFromTwoMomentsReadAsBefore() {
        let now = Date(timeIntervalSince1970: 1_794_090_005), at = WireTime(date: now)
        for (elapsed, short, long, spoken) in [
            (0, "now", "0 min", "now"), (59_999, "now", "0 min", "now"), (60_000, "1m", "1 min", "1 minute ago"),
            (715_000, "11m", "11 min", "11 minutes ago"), (3_600_000, "1h", "1 h", "1 hour ago"),
            (86_400_000, "1d", "1 d", "1 day ago"), (-90_000, "now", "0 min", "now"),
        ] {
            let since = WireTime(millis: at.millis - Int64(elapsed))
            #expect(Ages.short(since: since, now: now) == short, "\(elapsed)")
            #expect(Ages.long(since: since, now: now) == long, "\(elapsed)")
            #expect(Ages.spoken(since: since, now: now) == spoken, "\(elapsed)")
        }
    }

    /// A status or a role this build does not know has no word and no mark: the wire's own value is never shown.
    @Test func aValueThisBuildDoesNotKnowHasNoWordAndNoMark() {
        #expect(Lines.roleMark("auditor") == nil && Lines.fleetWord("") == nil)
    }

    @Test func aDecisionWithALetterAndNoQuestionNamesNeither() {
        #expect(Lines.decision("D-7", at: "21:40Z", qId: nil, letter: "A", by: .worker, who: "nix-1") == "D-7 21:40Z · by a worker")
    }

    @Test func theSpokenRows() {
        #expect(Lines.fleetRowSpoken(word: "Idle", title: "conductor-director", host: "hera", reason: "at its prompt", role: "director",
                                     age: "41 minutes ago", after: [])
            == "Idle, conductor-director, on hera, at its prompt, director, 41 minutes ago")
        #expect(Lines.fleetRowSpoken(word: nil, title: "t", host: "hera", reason: "r", role: nil, age: nil, after: ["doing: x", "as of 12:13"])
            == "t, on hera, r. doing: x. as of 12:13")
        #expect(Lines.conductorRowSpoken(name: "director", topic: nil, word: "Idle", reason: "at its prompt", line: "running")
            == "director, Idle, at its prompt. running")
        #expect(Lines.conductorRowSpoken(name: "nix-steward", topic: "+nix-config", word: nil, reason: nil, line: "no STATUS", asOf: "as of 14:19")
            == "nix-steward, +nix-config. no STATUS. as of 14:19")
        #expect(Lines.topicRowSpoken(name: "+fleet", line: "1 post in 7 days", asOf: "as of 14:15") == "+fleet. 1 post in 7 days. as of 14:15")
    }
}
