import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The freshness line, the health footer, the build's commit and expiry and the refresh request, beyond `FreshnessAndBuildTests`:
/// each segment's own threshold, spelling and zone, what a missing section adds, the profile read out of an envelope shaped
/// like a real one, every way a profile or a commit can be refused, and the boundaries of the days and the two windows.
///
/// The app imports `AgentInboxCore` without `@testable` (PP-20), and so does this file: it compiles only while every type and
/// member it uses is `public`.
@Suite struct FreshnessAndBuildContractTests {
    /// 2026-11-07T22:20:05Z, 14:20:05 in Los Angeles, the clock the fixtures are read at.
    let t0 = Date(timeIntervalSince1970: 1_794_090_005)
    let tz = TimeZone(identifier: "America/Los_Angeles")!
    let utc = TimeZone(identifier: "UTC")!
    /// 2026-11-12T22:00:00Z, the expiry of the brief's profile.
    let expiry = Date(timeIntervalSince1970: 1_794_520_800)
    let hex = String(repeating: "0123456789abcdef", count: 2) + "01234567"

    // MARK: Helpers

    /// The segments with `t0` as the clock, a live connection by default and Los Angeles as the zone.
    func segments(
        _ connection: ConnectionState? = nil, refusal: String? = nil, alarms: Int = 0, health: Health? = nil,
        counts: Counts? = nil, days: Int? = nil, zone: TimeZone? = nil
    ) -> [String] {
        FreshnessLine.segments(
            connection: connection ?? .live(lastHeard: t0 - 4), refusal: refusal, alarms: alarms, health: health,
            counts: counts, buildDaysLeft: days, now: t0, timeZone: zone ?? tz)
    }

    /// The segments after the first, which is the connection's or the refusal's.
    func others(health: Health? = nil, counts: Counts? = nil, days: Int? = nil, zone: TimeZone? = nil) -> [String] {
        Array(segments(health: health, counts: counts, days: days, zone: zone).dropFirst())
    }

    /// A health snapshot holding only the sections given, each a `"key": value` fragment of C10.1's JSON.
    func health(_ sections: String...) throws -> Health {
        try WireCoding.decoder.decode(Health.self, from: Data("{\(sections.joined(separator: ", "))}".utf8))
    }

    /// `text` as a JSON string, or `null` for none.
    func quoted(_ text: String?) -> String {
        text.map { "\"\($0)\"" } ?? "null"
    }

    func scanner(silent: Int) -> String {
        #""scanner": {"last_pass_at": null, "last_pass_ok": true, "silent_s": \#(silent), "#
            + #""hosts_ok": [], "hosts_failed": []}"#
    }

    /// `hosts[]`, one entry for each `(name, reachable, since)`.
    func hosts(_ entries: (name: String, reachable: Bool, since: Date?)...) -> String {
        let objects = entries.map { entry -> String in
            let since = quoted(entry.since.map { WireTime(date: $0).string })
            return #"{"host": "\#(entry.name)", "reachable": \#(entry.reachable), "since": \#(since), "#
                + #""open_items": 1, "blocking_items": 0}"#
        }
        return #""hosts": [\#(objects.joined(separator: ", "))]"#
    }

    func writes(enabled: Bool, killSwitch: Bool = false) -> String {
        #""writes": {"enabled": \#(enabled), "kill_switch": \#(killSwitch), "#
            + #""breaker": {"tripped": \#(killSwitch), "since": null, "cause": null}, "#
            + #""paused": [{"path": "router", "cause": "router_drift", "since": null}]}"#
    }

    func notifier(_ state: String, since: String? = nil) -> String {
        #""notifier": {"state": "\#(state)", "since": \#(quoted(since)), "sent_today": 0, "limit": 500, "mode": "normal"}"#
    }

    /// A notifier in `mode`, with `sent` notifications of its day's `limit` sent.
    func limited(_ state: String, _ mode: String, sent: Int = 312, limit: Int = 500) -> String {
        #""notifier": {"state": "\#(state)", "since": null, "sent_today": \#(sent), "limit": \#(limit), "mode": "\#(mode)"}"#
    }

    func counts(check: Int, unreachable: [String: Int] = [:]) -> Counts {
        Counts(unread: 3, blocking: 1, rest: 2, badge: 1, check: check, unreachable: unreachable)
    }

    // MARK: The first segment

    @Test func liveCountsWholeSecondsRoundedDownAndNeverNegative() {
        let cases: [(Date, String)] = [
            (t0, "Live · synced 0 s ago"), (t0 - 4, "Live · synced 4 s ago"), (t0 - 4.999, "Live · synced 4 s ago"),
            (t0 - 125, "Live · synced 125 s ago"),           // seconds, whatever the number
            (t0 + 30, "Live · synced 0 s ago"),              // the device's clock set back since it last heard hera
        ]
        for (heard, line) in cases {
            #expect(segments(.live(lastHeard: heard)) == [line], "\(line)")
        }
    }

    @Test func offlineNamesTheLastSyncOnA24HourClockInTheZone() throws {
        let kolkata = TimeZone(identifier: "Asia/Kolkata")!
        #expect(segments(.offline(lastSynced: t0 - 3600)) == ["Offline · last synced 13:20"])
        #expect(segments(.offline(lastSynced: t0 - 3600), zone: utc) == ["Offline · last synced 21:20"])
        #expect(segments(.offline(lastSynced: t0 - 3600), zone: kolkata) == ["Offline · last synced 02:50"])
        let justAfterMidnight = try #require(WireTime(string: "2026-11-08T08:05:00.000Z")).date
        #expect(segments(.offline(lastSynced: justAfterMidnight)) == ["Offline · last synced 00:05"])   // not 12:05 AM
        #expect(segments(.offline(lastSynced: nil)) == ["Offline"])
    }

    @Test func aRefusalReplacesTheFirstSegmentAndOnlyIt() throws {
        let line = "  Request refused: **this** device's clock\u{2028}is off [by](more) than a minute. "
        let paused = try health(writes(enabled: false))
        for connection in [ConnectionState.offline(lastSynced: t0), .offline(lastSynced: nil), .live(lastHeard: t0)] {
            #expect(segments(connection, refusal: line, health: paused, counts: counts(check: 2))
                    == [line, "Answers paused on hera", "2 to check"], "\(connection)")
        }
    }

    // MARK: The segments that follow

    @Test func answersPausedFollowsWritesEnabledAlone() throws {
        #expect(others(health: try health(writes(enabled: false))) == ["Answers paused on hera"])
        #expect(others(health: try health(writes(enabled: false, killSwitch: true))) == ["Answers paused on hera"])
        // A kill switch, a tripped breaker and a paused path say nothing here while `enabled` is true.
        #expect(others(health: try health(writes(enabled: true, killSwitch: true))) == [])
        #expect(others(health: try health(writes(enabled: true))) == [])
    }

    @Test func scannerSilentFromFiveMinutesInWholeMinutes() throws {
        for (seconds, minutes) in [(300, 5), (359, 5), (360, 6), (720, 12), (3_600, 60), (86_400, 1_440)] {
            let line = "Scanner silent \(minutes) min: the stream may be incomplete"
            #expect(others(health: try health(scanner(silent: seconds))) == [line], "\(seconds) s")
        }
        for seconds in [0, 40, 299] {
            #expect(others(health: try health(scanner(silent: seconds))) == [], "\(seconds) s")
        }
    }

    /// F19: before the scanner's first pass hera sends `silent_s` and `last_pass_ok` null; the snapshot is read, and the
    /// silence gives no segment, while the rest of the snapshot still speaks.
    @Test func aScannerBeforeItsFirstPassGivesNoSilenceSegment() throws {
        let before = #""scanner": {"last_pass_at": null, "last_pass_ok": null, "silent_s": null, "hosts_ok": [], "hosts_failed": []}"#
        #expect(others(health: try health(before)) == [])
        #expect(others(health: try health(before, writes(enabled: false))) == ["Answers paused on hera"])
    }

    /// F19: the health view shows a dash for each field the snapshot gives as null.
    @Test func theHealthViewsNullFieldsReadAsADash() {
        #expect(Lines.noValue == "\u{2014}")
        #expect(Lines.shortCommit(String?.none) == "\u{2014}" && Lines.shortCommit(String?.some("2f9b1d6aa")) == "2f9b1d6")
        #expect(Lines.seconds(Int?.none) == "\u{2014}" && Lines.seconds(Int?.some(40)) == "40 s")
        #expect(Lines.yesOrNo(nil) == "\u{2014}" && Lines.yesOrNo(true) == "Yes" && Lines.yesOrNo(false) == "No")
    }

    @Test func eachUnreachableHostNamesItsAgeInTheGatewaysOrder() throws {
        let snapshot = try health(hosts(
            (name: "hera", reachable: true, since: nil),
            (name: "clio", reachable: false, since: t0 - 2 * 3600 - 59),
            (name: "andoria-08", reachable: false, since: t0 - 11 * 60),
            (name: "vulcan", reachable: false, since: t0 - 3 * 86_400),
            (name: "nyx", reachable: true, since: t0 - 3600)))   // reachable: its `since` is not an outage
        #expect(others(health: snapshot) == ["clio unreachable 2h", "andoria-08 unreachable 11m", "vulcan unreachable 3d"])
    }

    @Test func anUnreachableHostsAgeReadsAsTheRowsDoes() throws {
        let ages: [(Date, String)] = [
            (t0 - 30, "now"), (t0 - 59.999, "now"), (t0 - 60, "1m"), (t0 - 3599, "59m"), (t0 - 3600, "1h"), (t0 - 86_400, "1d"),
            (t0 + 90, "now"),      // a `since` after the device's clock counts as no time
        ]
        for (since, age) in ages {
            let snapshot = try health(hosts((name: "clio", reachable: false, since: since)))
            #expect(others(health: snapshot) == ["clio unreachable \(age)"], "\(age)")
        }
        // A snapshot with no `since` for a host that is not reachable: the segment names no age, and the host still shows.
        #expect(others(health: try health(hosts((name: "clio", reachable: false, since: nil)))) == ["clio unreachable"])
    }

    @Test func notificationsDownOnlyWhileDownAndAtTheTimeInTheZone() throws {
        let since = "2026-11-07T22:02:00.000Z"
        #expect(others(health: try health(notifier("down", since: since))) == ["Notifications down since 14:02"])
        #expect(others(health: try health(notifier("down", since: since)), zone: utc) == ["Notifications down since 22:02"])
        for state in ["off", "ok", "Down", "down "] {
            #expect(others(health: try health(notifier(state, since: since))) == [], "\(state.debugDescription)")
        }
        // A notifier that is down with no time given: the segment shows, with no time.
        #expect(others(health: try health(notifier("down"))) == ["Notifications down"])
    }

    @Test func notificationsLimitedOnlyWhileOkAndInALimitedMode() throws {
        #expect(others(health: try health(limited("ok", "summaries"))) == ["Notifications limited to summaries: 312 of 500 today"])
        #expect(others(health: try health(limited("ok", "health_only", sent: 451)))
            == ["Notifications limited to health notices: 451 of 500 today"])
        #expect(others(health: try health(limited("ok", "summaries", sent: 300, limit: 480)))
            == ["Notifications limited to summaries: 300 of 480 today"])                    // {limit} is notifier.limit
        for (state, mode) in [("ok", "normal"), ("off", "summaries"), ("down", "health_only"), ("ok", "Summaries"), ("ok", "")] {
            let segments = others(health: try health(limited(state, mode)))
            #expect(!segments.contains { $0.hasPrefix("Notifications limited") }, "\(state) \(mode)")
        }
        #expect(Lines.notificationsLimited(mode: "summaries", sent: 312, limit: 500) == "Notifications limited to summaries: 312 of 500 today")
        #expect(Lines.notificationsLimited(mode: "normal", sent: 0, limit: 500) == nil)
        // Its place in C10.2's order: where the notifier's segment stands, after the hosts' and before `Build expires`
        // and `{n} to check`.
        let placed = try health(limited("ok", "health_only", sent: 451), hosts((name: "clio", reachable: false, since: t0 - 7_200)))
        #expect(others(health: placed, counts: counts(check: 2), days: 1)
            == ["clio unreachable 2h", "Notifications limited to health notices: 451 of 500 today", "Build expires in 1 day",
                "2 to check"])
    }

    @Test func theBuildSegmentFromThreeDaysDownWithASingularForOne() {
        for days in [4, 5, 7] {
            #expect(others(days: days) == [], "\(days)")
        }
        #expect(others(days: 3) == ["Build expires in 3 days"])
        #expect(others(days: 2) == ["Build expires in 2 days"])
        #expect(others(days: 1) == ["Build expires in 1 day"])
        #expect(others(days: nil) == [])
        // `BuildExpiry.daysLeft` reads 0 only for a profile that has ended; C10.2's template has no other word for it.
        #expect(others(days: 0) == ["Build expires in 0 days"])
    }

    @Test func toCheckIsTheGatewaysCount() {
        #expect(others(counts: counts(check: 1)) == ["1 to check"])
        #expect(others(counts: counts(check: 12)) == ["12 to check"])
        #expect(others(counts: counts(check: 0)) == [])
        // The rows on unreachable hosts are the title's, not the line's: the hosts come from the health snapshot.
        #expect(others(counts: counts(check: 0, unreachable: ["clio": 2])) == [])
        #expect(others(counts: nil) == [])
    }

    @Test func whatHeraHasNotSentAddsNothing() throws {
        #expect(segments() == ["Live · synced 4 s ago"])
        #expect(segments(health: try health(), counts: nil, days: nil) == ["Live · synced 4 s ago"])
        let quiet = try health(
            scanner(silent: 40), hosts((name: "clio", reachable: true, since: nil)), writes(enabled: true), notifier("ok"))
        #expect(segments(health: quiet, counts: counts(check: 0), days: 5) == ["Live · synced 4 s ago"])
    }

    @Test func everySegmentAfterARefusalInTheOrderOfTheDesign() throws {
        let snapshot = try health(
            notifier("down", since: "2026-11-07T22:02:00.000Z"), writes(enabled: false), scanner(silent: 720),
            hosts((name: "clio", reachable: false, since: t0 - 7_200)))   // the keys' order in the JSON does not matter
        let all = segments(
            .offline(lastSynced: t0), refusal: "Not sent: hera refused (500)", health: snapshot, counts: counts(check: 1), days: 1)
        #expect(all == ["Not sent: hera refused (500)", "Answers paused on hera",
                        "Scanner silent 12 min: the stream may be incomplete", "clio unreachable 2h",
                        "Notifications down since 14:02", "Build expires in 1 day", "1 to check"])
        #expect(FreshnessLine.text(all) == "Not sent: hera refused (500) · Answers paused on hera"
                + " · Scanner silent 12 min: the stream may be incomplete · clio unreachable 2h"
                + " · Notifications down since 14:02 · Build expires in 1 day · 1 to check")
    }

    /// F2: the device's standing alarms are the line's second segment, right after the connection or hera's refusal, so that
    /// a line cut short keeps them: `1 alarm`, `{n} alarms`, and nothing while none stands.
    @Test func theStandingAlarmsAreTheSecondSegment() throws {
        #expect(segments(alarms: 0) == ["Live · synced 4 s ago"])
        #expect(segments(alarms: 1) == ["Live · synced 4 s ago", "1 alarm"])
        #expect(segments(alarms: 3) == ["Live · synced 4 s ago", "3 alarms"])
        let paused = try health(writes(enabled: false))
        #expect(segments(.offline(lastSynced: nil), refusal: "Not sent: hera refused (500)", alarms: 2, health: paused,
                         counts: counts(check: 1))
                == ["Not sent: hera refused (500)", "2 alarms", "Answers paused on hera", "1 to check"])
        #expect(Lines.standingAlarms(1) == "1 alarm" && Lines.standingAlarms(2) == "2 alarms")
    }

    /// Ruling on Task 36's health times: a time of the health view carries its day and month when it is not today's in the
    /// zone, on a 24-hour clock whatever the locale.
    @Test func theHealthViewsTimesCarryADateWhenNotToday() throws {
        #expect(Lines.dated(t0 - 3600, now: t0, tz) == "13:20")
        #expect(Lines.dated(t0 - 3600, now: t0, tz, seconds: true) == "13:20:05")
        #expect(Lines.dated(t0 - 15 * 3600, now: t0, tz) == "6 Nov 23:20")
        #expect(Lines.dated(t0 - 7 * 86_400, now: t0, tz, seconds: true) == "31 Oct 15:20:05")   // summer time, a week before
        // The same instant is today's in UTC (22:20 on 7 Nov) and so reads without a date there.
        #expect(Lines.dated(t0 - 3600, now: t0, utc) == "21:20")
        let justAfterMidnight = try #require(WireTime(string: "2026-11-08T08:05:00.000Z")).date
        #expect(Lines.dated(justAfterMidnight, now: justAfterMidnight + 60, tz) == "00:05")
        #expect(Lines.dated(t0, now: justAfterMidnight, tz) == "7 Nov 14:20")
    }

    @Test func theLineJoinsWithAMiddleDotBetweenSpaces() {
        #expect(FreshnessLine.text(["a", "b", "c"]) == "a\u{20}\u{B7}\u{20}b\u{20}\u{B7}\u{20}c")
        #expect(FreshnessLine.text(["Offline"]) == "Offline")
        #expect(FreshnessLine.text([]) == "")
    }

    @Test func theFixtureReadsAsTheDesignShowsIt() {
        let line = FreshnessLine.text(segments(health: Fixtures.streamBasicHealth, counts: Fixtures.streamBasicCounts))
        #expect(line == "Live · synced 4 s ago · clio unreachable 1h")
        #expect(HealthLines.reconciliation(Fixtures.streamBasicHealth.reconciliation)
                == "Discord pages today: 142 · in the app: 142 · menus not read by the scanner: 1")
    }

    // MARK: The health footer

    @Test func reconciliationShowsTheThreeNumbersEachInItsSlot() {
        #expect(HealthLines.reconciliation(nil) == nil)
        let r = Reconciliation(date: "2026-11-07", discordPages: 142, appItems: 140, missing: 2, appOnly: 1, missedMenus: 7)
        #expect(HealthLines.reconciliation(r) == "Discord pages today: 142 · in the app: 140 · menus not read by the scanner: 7")
        let zero = Reconciliation(date: "2026-11-07", discordPages: 0, appItems: 0, missing: 0, appOnly: 0, missedMenus: 0)
        #expect(HealthLines.reconciliation(zero) == "Discord pages today: 0 · in the app: 0 · menus not read by the scanner: 0")
    }

    // MARK: The build's lines

    @Test func theBuildsTwoLinesHaveASingularForTheLastDay() {
        #expect(Lines.buildExpires(days: 1) == "This build expires in 1 day")
        #expect(Lines.buildExpires(days: 2) == "This build expires in 2 days")
        #expect(Lines.buildExpires(days: 7) == "This build expires in 7 days")
        #expect(Lines.buildExpires(days: 0) == "This build expires in 0 days")
        #expect(Lines.freshnessBuildExpires(days: 1) == "Build expires in 1 day")
        #expect(Lines.freshnessBuildExpires(days: 3) == "Build expires in 3 days")
    }

    // MARK: The provisioning profile

    /// The profile's plist as Apple writes it: the declaration, the DTD and a dictionary that holds more than the expiry.
    func plist(expiration: String = "2026-11-12T22:00:00Z", more: String = "") -> String {
        #"""
        <?xml version="1.0" encoding="UTF-8"?>
        <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
        <plist version="1.0">
        <dict>
            <key>AppIDName</key>
            <string>Agent Inbox</string>
            <key>CreationDate</key>
            <date>2026-11-05T22:00:00Z</date>
            \#(more)
            <key>ExpirationDate</key>
            <date>\#(expiration)</date>
            <key>ProvisionedDevices</key>
            <array>
                <string>00008150-000A1B2C3D4E5F60</string>
            </array>
            <key>TeamName</key>
            <string>John Wiegley (Personal Team)</string>
        </dict>
        </plist>
        """#
    }

    /// A small plist with `body` inside it, for the plists that are not a profile's.
    func bare(_ body: String) -> String {
        #"<?xml version="1.0"?><plist version="1.0">\#(body)</plist>"#
    }

    /// The CMS envelope around a plist: DER bytes before it, among them a near miss of the opening marker, and a signature
    /// after it, with bytes that look like markup.
    func envelope(_ plist: String) -> Data {
        let header: [UInt8] = [0x30, 0x82, 0x0F, 0xA3, 0x06, 0x09, 0x2A, 0x86, 0x48, 0x86, 0xF7, 0x0D, 0x01, 0x07, 0x02, 0xA0, 0x82,
                               0x3C, 0x3F, 0x78, 0x6D, 0x04, 0x82, 0x0B, 0x5C]   // `<?xm`, then not `l`
        let trailer: [UInt8] = [0xA0, 0x82, 0x03,
                                0x3C, 0x2F, 0x70, 0x6C, 0x69, 0x73, 0x74, 0x30, 0x82, 0x01, 0xFF, 0x00]   // `</plist`, no `>`
        return Data(header) + Data(plist.utf8) + Data(trailer)
    }

    @Test func theExpiryComesOutOfAnEnvelopeShapedLikeARealProfile() {
        #expect(ProvisioningProfile.expirationDate(in: envelope(plist())) == expiry)
        #expect(ProvisioningProfile.expirationDate(in: envelope(plist(expiration: "2027-01-02T03:04:05Z")))
                == Date(timeIntervalSince1970: 1_798_859_045))
        // The bare plist, with nothing around it, is read as well.
        #expect(ProvisioningProfile.expirationDate(in: Data(plist().utf8)) == expiry)
    }

    @Test func theExpiryIsTheTopLevelKeyAndNeverANestedOne() {
        let nested = """
            <key>Entitlements</key><dict><key>ExpirationDate</key><date>2030-01-01T00:00:00Z</date></dict>
            """
        #expect(ProvisioningProfile.expirationDate(in: envelope(plist(more: nested))) == expiry)
        let onlyNested = bare("""
            <dict><key>Entitlements</key><dict><key>ExpirationDate</key><date>2030-01-01T00:00:00Z</date></dict></dict>
            """)
        #expect(ProvisioningProfile.expirationDate(in: envelope(onlyNested)) == nil)
    }

    @Test func aClosingMarkerBeforeThePlistIsPassedOver() {
        let stray = Data("bytes </plist> more bytes".utf8) + envelope(plist())
        #expect(ProvisioningProfile.expirationDate(in: stray) == expiry)
    }

    @Test func aSliceOfDataIsReadAtItsOwnIndexes() {
        let padded = Data([9, 9, 9, 9, 9]) + envelope(plist()) + Data([8, 8])
        let slice = padded.dropFirst(5)
        #expect(slice.startIndex == 5)
        #expect(ProvisioningProfile.expirationDate(in: slice) == expiry)
        #expect(ProvisioningProfile.expirationDate(in: padded.dropLast(2).dropFirst(5)) == expiry)
    }

    @Test func whatIsNotAProfileHasNoExpiry() {
        let date = "<key>ExpirationDate</key><date>2026-11-12T22:00:00Z</date>"
        let unclosed = #"<?xml version="1.0"?><plist version="1.0"><dict>\#(date)</dict>"#
        let cases: [(String, Data)] = [
            ("empty", Data()),
            ("no markers", Data([1, 2, 3, 0x3C, 0x3F])),
            ("no closing marker", envelope(unclosed)),
            // A closing marker only before the opening one, with bytes between them: no range runs backwards.
            ("markers reversed", Data("</plist> and bytes".utf8) + Data(unclosed.utf8)),
            ("no opening marker", Data(#"<plist version="1.0"><dict>\#(date)</dict></plist>"#.utf8)),
            ("no expiry", envelope(bare("<dict><key>TeamName</key><string>x</string></dict>"))),
            ("expiry is a string",
             envelope(bare("<dict><key>ExpirationDate</key><string>2026-11-12T22:00:00Z</string></dict>"))),
            ("expiry is not a date", envelope(bare("<dict><key>ExpirationDate</key><date>soon</date></dict>"))),
            ("not a dictionary", envelope(bare("<array><date>2026-11-12T22:00:00Z</date></array>"))),
            ("not XML", envelope(bare("<dict><key>ExpirationDate</dict>"))),
        ]
        for (name, data) in cases {
            #expect(ProvisioningProfile.expirationDate(in: data) == nil, "\(name)")
        }
    }

    // MARK: The build's commit

    @Test func theCommitIsFortyLowercaseHexOrDev() {
        for commit in [hex, String(repeating: "f", count: 40), String(repeating: "0", count: 40)] {
            #expect(BuildInfo.commit(from: ["AIBuildCommit": commit]) == commit, "\(commit)")
        }
        let refused: [String] = [
            String(hex.dropLast()), hex + "0", hex.uppercased(), "g" + hex.dropFirst(), hex + "\n", " " + hex, hex + " ",
            "\n" + hex, "", "dev", "$(AI_BUILD_COMMIT)", String(hex.prefix(7)),
        ]
        for commit in refused {
            #expect(BuildInfo.commit(from: ["AIBuildCommit": commit]) == "dev", "\(commit.debugDescription)")
        }
    }

    @Test func aCommitThatIsNoStringOrHasNoKeyIsDev() {
        let notStrings: [Any] = [5, true, Data(hex.utf8), NSNull(), [hex], ["a": hex]]
        for value in notStrings {
            #expect(BuildInfo.commit(from: ["AIBuildCommit": value]) == "dev", "\(value)")
        }
        #expect(BuildInfo.commit(from: [:]) == "dev")
        #expect(BuildInfo.commit(from: nil) == "dev")
        #expect(BuildInfo.commit(from: ["Commit": hex, "aibuildcommit": hex]) == "dev")      // the key is exact
    }

    // MARK: What a bundle reports

    /// A bundle directory laid out as iOS lays one out, with `Info.plist` and the profile beside each other, removed after
    /// `body`. A `nil` leaves that file out.
    func withBundle(info: [String: Any]?, profile: Data?, _ body: (Bundle) throws -> Void) throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("freshness-\(UUID().uuidString).bundle")
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        if let info {
            let plist = try PropertyListSerialization.data(fromPropertyList: info, format: .xml, options: 0)
            try plist.write(to: directory.appendingPathComponent("Info.plist"))
        }
        if let profile {
            try profile.write(to: directory.appendingPathComponent("embedded.mobileprovision"))
        }
        try body(try #require(Bundle(path: directory.path)))
    }

    /// A bundle directory laid out as macOS lays out an app, `<name>.app/Contents/Info.plist` with the profile beside it as
    /// `Contents/embedded.provisionprofile`, removed after `body`. A `nil` leaves that file out.
    func withMacBundle(info: [String: Any]?, profile: Data?, _ body: (Bundle) throws -> Void) throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("freshness-\(UUID().uuidString).app")
        let contents = directory.appendingPathComponent("Contents")
        try FileManager.default.createDirectory(at: contents, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        if let info {
            let plist = try PropertyListSerialization.data(fromPropertyList: info, format: .xml, options: 0)
            try plist.write(to: contents.appendingPathComponent("Info.plist"))
        }
        if let profile {
            try profile.write(to: contents.appendingPathComponent("embedded.provisionprofile"))
        }
        try body(try #require(Bundle(path: directory.path)))
    }

    @Test func aMacBundleReportsTheExpiryOfItsContentsProfile() throws {
        try withMacBundle(info: ["AIBuildCommit": hex], profile: envelope(plist())) { bundle in
            #expect(BuildInfo.report(bundle: bundle) == BuildReport(commit: hex, profileExpiresAt: WireTime(millis: 1_794_520_800_000)))
        }
        try withMacBundle(info: ["AIBuildCommit": hex], profile: nil) { bundle in
            #expect(BuildInfo.report(bundle: bundle) == BuildReport(commit: hex, profileExpiresAt: nil))
        }
    }

    @Test func aBundleReportsItsCommitAndItsProfilesExpiry() throws {
        let info: [String: Any] = ["AIBuildCommit": hex, "CFBundleIdentifier": "com.newartisans.agentinbox"]
        try withBundle(info: info, profile: envelope(plist())) { bundle in
            #expect(BuildInfo.report(bundle: bundle) == BuildReport(commit: hex, profileExpiresAt: WireTime(millis: 1_794_520_800_000)))
        }
    }

    @Test func aBundleWithoutAProfileLeavesTheExpiryOut() throws {
        // The Simulator's case: no `embedded.mobileprovision`, and a commit of `dev` or the one the script passed.
        try withBundle(info: ["AIBuildCommit": hex], profile: nil) { bundle in
            #expect(BuildInfo.report(bundle: bundle) == BuildReport(commit: hex, profileExpiresAt: nil))
        }
        try withBundle(info: ["AIBuildCommit": "$(AI_BUILD_COMMIT)"], profile: nil) { bundle in
            #expect(BuildInfo.report(bundle: bundle) == BuildReport(commit: "dev", profileExpiresAt: nil))
        }
        try withBundle(info: nil, profile: nil) { bundle in
            #expect(BuildInfo.report(bundle: bundle) == BuildReport(commit: "dev", profileExpiresAt: nil))
        }
    }

    @Test func aProfileThatCannotBeReadLeavesTheExpiryOutAndKeepsTheCommit() throws {
        try withBundle(info: ["AIBuildCommit": hex], profile: Data([0x30, 0x82, 0x01, 0x02])) { bundle in
            #expect(BuildInfo.report(bundle: bundle) == BuildReport(commit: hex, profileExpiresAt: nil))
        }
        try withBundle(info: nil, profile: envelope(plist())) { bundle in
            let report = BuildInfo.report(bundle: bundle)
            #expect(report == BuildReport(commit: "dev", profileExpiresAt: WireTime(millis: 1_794_520_800_000)))
        }
    }

    // MARK: Days left

    @Test func daysLeftRoundUpSoAValidBuildNeverReadsZero() {
        func days(_ seconds: TimeInterval) -> Int { BuildExpiry.daysLeft(expires: t0 + seconds, now: t0) }
        let table: [(TimeInterval, Int)] = [
            (0.001, 1), (1, 1), (43_200, 1), (86_399, 1), (86_400, 1), (86_400.001, 2), (2.1 * 86_400, 3),
            (259_200 - 0.001, 3), (259_200, 3), (259_200.001, 4), (3.0001 * 86_400, 4), (7 * 86_400, 7), (7 * 86_400 + 1, 8),
        ]
        for (seconds, expected) in table {
            #expect(days(seconds) == expected, "\(seconds) s")
        }
    }

    @Test func daysLeftOfAnEndedProfileIsZeroAndNeverNegative() {
        for seconds: TimeInterval in [0, -0.001, -1, -86_400, -30 * 86_400, -100_000_000] {
            #expect(BuildExpiry.daysLeft(expires: t0 + seconds, now: t0) == 0, "\(seconds) s")
        }
        #expect(BuildExpiry.daysLeft(expires: .distantPast, now: t0) == 0)
        #expect(BuildExpiry.daysLeft(expires: .distantFuture, now: t0) > 365_000)
    }

    // MARK: The refresh request

    /// Whether the app asks, with `left` seconds to the profile's end, `last` seconds since its last request, at `t0`.
    func asks(left: TimeInterval?, home: Bool = true, last: TimeInterval? = nil) -> Bool {
        RefreshPolicy.shouldRequest(expires: left.map { t0 + $0 }, now: t0, isHome: home, lastRequestedAt: last.map { t0 - $0 })
    }

    @Test func theAppAsksWithinThreeDaysOfTheEndAndAfterIt() {
        #expect(asks(left: 259_200) && asks(left: 259_199.999) && asks(left: 172_800) && asks(left: 1) && asks(left: 0))
        #expect(!asks(left: 259_200.001) && !asks(left: 4 * 86_400) && !asks(left: 7 * 86_400))
        // The profile has ended while the app still runs, however long ago: asking is all the more needed.
        #expect(asks(left: -1) && asks(left: -86_400) && asks(left: -5 * 86_400) && asks(left: -400 * 86_400))
    }

    @Test func theAppWaitsSixHoursBetweenRequests() {
        #expect(!asks(left: 86_400, last: 0) && !asks(left: 86_400, last: 3_600) && !asks(left: 86_400, last: 21_599.999))
        #expect(asks(left: 86_400, last: 21_600) && asks(left: 86_400, last: 21_600.001))
        #expect(asks(left: 86_400, last: 7 * 3_600) && asks(left: 86_400, last: 30 * 86_400))
        // A request stamped after the device's own clock, which a clock set back leaves, still counts as a recent one while it
        // is no more than the 6 hours ahead; one stamped further ahead counts as no request at all, so that a clock that was
        // wrong when it stamped does not hold the refresh back until it catches up (M4).
        #expect(!asks(left: 86_400, last: -60) && !asks(left: 86_400, last: -21_600))
        #expect(asks(left: 86_400, last: -21_600.001) && asks(left: 86_400, last: -86_400) && asks(left: 86_400, last: -400 * 86_400))
        #expect(asks(left: 86_400, last: nil))
    }

    @Test func theAppAsksOnlyAtHomeAndOnlyWithAProfile() {
        for left: TimeInterval? in [259_200, 86_400, 0, -3_600] {
            #expect(!asks(left: left, home: false), "\(left!) s")
            #expect(!asks(left: left, home: false, last: 7 * 3_600), "\(left!) s")
        }
        #expect(!asks(left: nil) && !asks(left: nil, home: false) && !asks(left: nil, last: 30 * 86_400))
    }

    @Test func theWindowAndTheLinesThreeDaysAreTheSameThreeDays() {
        for seconds: TimeInterval in [-5, 0, 1, 86_399, 86_400, 86_401, 172_800, 259_199, 259_200, 259_201, 345_600] {
            let days = BuildExpiry.daysLeft(expires: t0 + seconds, now: t0)
            #expect((days <= 3) == asks(left: seconds), "\(seconds) s")
            #expect(others(days: days).isEmpty == (days > 3), "\(seconds) s")
        }
    }
}
