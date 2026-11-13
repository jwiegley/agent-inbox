import Foundation
import Testing
@testable import AgentInboxCore

@Suite struct LiveTests {
    @Test func parsesTheC24Stream() throws {
        var p = SSEParser(); var out: [SSEOutput] = []
        for line in ["id: 1043", "event: item", #"data: {"seq":1043,"at":"2026-11-07T22:10:02.000Z","type":"item","data":{"id":"qna:7d0e4b1c9a2f"}}"#, "",
                     "event: counts", #"data: {"unread":45,"blocking":13,"rest":32,"badge":10,"check":1,"unreachable":{"clio":11}}"#, "",
                     ": keepalive 2026-11-07T22:10:17.000Z", ""] {
            if let o = p.feed(line: line) { out.append(o) }
        }
        #expect(out.count == 3 && out[2] == .comment(" keepalive 2026-11-07T22:10:17.000Z"))
        guard case .message(let m) = out[0], case .event(let e) = try StreamFrames.decode(m) else { Issue.record("no event"); return }
        #expect(m.id == "1043" && e.seq == 1043)
        guard case .undecodable = e.payload else { Issue.record("an abbreviated item must not decode"); return }
        guard case .message(let c) = out[1], case .counts(let counts) = try StreamFrames.decode(c) else { Issue.record("no counts"); return }
        #expect(counts.unread == 45 && counts.badge == 10)
        guard case .fleet(let frame) = try StreamFrames.decode(SSEMessage(id: nil, event: "fleet", data: #"{"fleet_rev":13,"at":"2026-11-07T22:10:10.000Z"}"#)), frame.fleetRev == 13 else { Issue.record("fleet"); return }
    }
    @Test func joinsDataLines() {
        var p = SSEParser(); _ = p.feed(line: "data: a"); _ = p.feed(line: "data:b")
        #expect(p.feed(line: "") == .message(SSEMessage(id: nil, event: nil, data: "a\nb")))
    }
    @Test func reconnectDelays() {
        var r = ReconnectPolicy()
        #expect((0..<7).map { _ in r.delay(afterStreamLived: .seconds(1)) } == [1, 2, 4, 8, 16, 30, 30].map { Duration.seconds($0) })
        #expect(r.delay(afterStreamLived: .seconds(61)) == .seconds(1))
    }
    @Test func presenceThrottle() {
        var p = PresenceThrottle(); let t = Date(timeIntervalSince1970: 1_794_090_005)
        #expect(p.touched(at: t) != nil && p.touched(at: t + 3) == nil && p.touched(at: t + 10) != nil)
        #expect(p.leftForeground() == PresenceBody(foreground: false, touchedAt: nil))
    }
}
