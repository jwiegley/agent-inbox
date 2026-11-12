import Foundation
import Testing
@testable import AgentInboxCore

@Suite struct FreshnessAndBuildTests {
    let now = Date(timeIntervalSince1970: 1_794_090_005)      // 14:20:05 PST
    let tz = TimeZone(identifier: "America/Los_Angeles")!
    func health(_ json: String) throws -> Health { try WireCoding.decoder.decode(Health.self, from: Data(json.utf8)) }

    @Test func everySegmentInOrder() throws {
        let h = try health(#"{"scanner": {"last_pass_at": null, "last_pass_ok": false, "silent_s": 720, "hosts_ok": [], "hosts_failed": ["clio"]}, "hosts": [{"host": "clio", "reachable": false, "since": "2026-11-07T20:20:05.000Z", "open_items": 2, "blocking_items": 1}], "writes": {"enabled": false, "kill_switch": true, "breaker": {"tripped": false, "since": null, "cause": null}, "paused": []}, "notifier": {"state": "down", "since": "2026-11-07T22:02:00.000Z", "sent_today": 0, "limit": 500, "mode": "normal"}}"#)
        let counts = Counts(unread: 3, blocking: 1, rest: 2, badge: 1, check: 1, unreachable: ["clio": 2])
        #expect(FreshnessLine.segments(connection: .live(lastHeard: now - 4), refusal: nil, health: h, counts: counts, buildDaysLeft: 2, now: now, timeZone: tz)
                == ["Live · synced 4 s ago", "Answers paused on hera", "Scanner silent 12 min: the stream may be incomplete",
                    "clio unreachable 2h", "Notifications down since 14:02", "Build expires in 2 days", "1 to check"])
    }
    @Test func offlineAndRefusal() {
        #expect(FreshnessLine.segments(connection: .offline(lastSynced: now - 3600), refusal: nil, health: nil, counts: nil, buildDaysLeft: 5, now: now, timeZone: tz) == ["Offline · last synced 13:20"])
        #expect(FreshnessLine.segments(connection: .offline(lastSynced: nil), refusal: nil, health: nil, counts: nil, buildDaysLeft: nil, now: now, timeZone: tz) == ["Offline"])
        #expect(FreshnessLine.segments(connection: .offline(lastSynced: now), refusal: "Request refused: this device's clock is off by more than a minute.", health: nil, counts: nil, buildDaysLeft: nil, now: now, timeZone: tz).first == "Request refused: this device's clock is off by more than a minute.")
    }
    @Test func reconciliation() throws {
        let r = try WireCoding.decoder.decode(Reconciliation.self, from: Data(#"{"date": "2026-11-07", "discord_pages": 142, "app_items": 142, "missing": 0, "app_only": 0, "missed_menus": 1}"#.utf8))
        #expect(HealthLines.reconciliation(r) == "Discord pages today: 142 · in the app: 142 · menus not read by the scanner: 1")
    }
    @Test func profileExpiry() {
        let plist = #"<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>ExpirationDate</key><date>2026-11-12T22:00:00Z</date></dict></plist>"#
        let data = Data([0x30, 0x82, 0x01]) + Data(plist.utf8) + Data([0xA0, 0x00])
        #expect(ProvisioningProfile.expirationDate(in: data) == Date(timeIntervalSince1970: 1_794_520_800))
        #expect(ProvisioningProfile.expirationDate(in: Data([1, 2, 3])) == nil)
    }
    @Test func buildCommit() {
        #expect(BuildInfo.commit(from: ["AIBuildCommit": String(repeating: "a", count: 40)]) == String(repeating: "a", count: 40))
        #expect(BuildInfo.commit(from: ["AIBuildCommit": "$(AI_BUILD_COMMIT)"]) == "dev" && BuildInfo.commit(from: nil) == "dev")
    }
    @Test func expiryAndRefresh() {
        #expect(BuildExpiry.daysLeft(expires: now + 2.1 * 86_400, now: now) == 3 && BuildExpiry.daysLeft(expires: now + 3.0001 * 86_400, now: now) == 4)
        let soon = now + 2 * 86_400
        #expect(RefreshPolicy.shouldRequest(expires: soon, now: now, isHome: true, lastRequestedAt: nil))
        #expect(!RefreshPolicy.shouldRequest(expires: soon, now: now, isHome: false, lastRequestedAt: nil))
        #expect(!RefreshPolicy.shouldRequest(expires: soon, now: now, isHome: true, lastRequestedAt: now - 5 * 3600))
        #expect(RefreshPolicy.shouldRequest(expires: soon, now: now, isHome: true, lastRequestedAt: now - 7 * 3600))
        #expect(!RefreshPolicy.shouldRequest(expires: now + 4 * 86_400, now: now, isHome: true, lastRequestedAt: nil))
        #expect(!RefreshPolicy.shouldRequest(expires: nil, now: now, isHome: true, lastRequestedAt: nil))
    }
}
