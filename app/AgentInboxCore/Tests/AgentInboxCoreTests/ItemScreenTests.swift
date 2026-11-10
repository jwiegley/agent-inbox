import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

@Suite struct ItemScreenTests {
    let now = Date(timeIntervalSince1970: 1_794_090_005)
    let tz = TimeZone(identifier: "America/Los_Angeles")!
    func item(_ id: String) -> Item { Fixtures.streamBasicItems().first { $0.id == id }! }
    func bar(_ i: Item, displayed: String? = nil, size: TypeSize = .standard) -> AnswerBar {
        ItemScreen.make(item: i, displayedDigest: displayed, now: now, timeZone: tz, size: size).bar
    }

    @Test func pollBar() {
        guard case .options(let b, let more, let reply, let chat, _, let style, let armed) = bar(item("qna:2b3b5c56de32")) else { Issue.record("bar"); return }
        #expect(b.map(\.key) == ["1", "2", "3"] && b[0].recommended && more == nil && style == .stacked && !armed)
        #expect(reply == EscapeButton(title: "Reply", enabled: false, reason: "Needs the pane for now") && chat?.enabled == false)
        guard case .options(_, _, _, _, _, .fullWidth, _) = bar(item("qna:2b3b5c56de32"), size: .accessibility3OrLarger) else { Issue.record("AX3"); return }
    }
    @Test func riskyYesNoPutsNoFirstAndArms() {
        guard case .options(let b, _, _, _, _, let style, let armed) = bar(item("qna:4a5b6c7d8e9f")) else { Issue.record("bar"); return }
        #expect(b.map(\.label) == ["No", "Yes"] && b.map(\.key) == ["2", "1"] && style == .sideBySide && armed)
    }
    @Test func stewards() {
        guard case .options(_, _, let reply, let chat, let more, _, _) = bar(item("stq:ingest-steward:ingest-2")) else { Issue.record("ready"); return }
        #expect(reply == EscapeButton(title: "Reply (letter, condition)", enabled: true, reason: nil) && chat?.enabled == true && more?.title == "More")
        // The not-ready case carries its style too (ruling on Task 33's bar, Task 35b).
        guard case .stewardNotReady(let reason, _, let m, _) = bar(item("stq:nix-steward:nix-4")) else { Issue.record("not ready"); return }
        #expect(reason == "Answer in the pane or on Discord: the steward has not read the app's label yet" && m?.enabled == true)
    }
    @Test func theOtherBars() {
        #expect(bar(item("qna:9f3c0d1e2a4b")) == .needsPane(reason: "Needs the pane until the router can answer this dialog"))
        #expect(bar(item("qna:7d0e4b1c9a2f")) == .loading)
        #expect(bar(item("page:0123456789abcdef0123456789abcdef")) == .notice(chat: nil))
        #expect(bar(item("qna:2b3b5c56de32"), displayed: String(repeating: "0", count: 64)) == .changed)
        var gone = item("qna:2b3b5c56de32"); gone.stream = nil; gone.reason = Reason(code: "answered_in_pane", text: "Answered in the pane: 2", at: WireTime(date: now))
        #expect(bar(gone) == .resolved(line: "Answered in the pane: 2"))
        var odd = item("qna:2b3b5c56de32"); odd.kind = "survey"
        #expect(bar(odd) == .needsPane(reason: "Answer in the pane."))
        var unbound = item("qna:2b3b5c56de32"); unbound.fingerprint = nil
        #expect(bar(unbound) == .needsPane(reason: "Answer in the pane."))
    }
    /// Ruling on Task 21's screen and an id already sending or queued (Task 25b): the screen agrees with the row.
    @Test func anAnswerOnItsWayTakesTheAnswersAway() {
        let poll = item("qna:2b3b5c56de32")
        func bar(_ local: LocalState) -> AnswerBar {
            ItemScreen.make(item: poll, displayedDigest: nil, now: now, timeZone: tz, size: .standard, local: local).bar
        }
        #expect(bar(LocalState(queued: [poll.id])) == .settled(line: Lines.queued))
        #expect(bar(LocalState(sending: [poll.id])) == .settled(line: Lines.sending(key: nil)))
        #expect(bar(LocalState()) == self.bar(poll))
    }
    @Test func manyOptions() {
        var i = item("qna:2b3b5c56de32")
        i.options = (1...6).map { ItemOption(key: "\($0)", label: "Option \($0)", description: nil, recommended: $0 == 5, enabled: true, disabledReason: nil) }
        guard case .options(let b, let more, _, _, _, _, _) = bar(i) else { Issue.record("bar"); return }
        #expect(b.map(\.key) == ["1", "2", "3", "5"] && more?.count == 6)
    }
    @Test func panelKeepsTextVerbatim() throws {
        var i = item("qna:2b3b5c56de32")
        i.ask = "**Ship** `v2` [now](x)?\u{2028}e\u{301}"
        i.options = [ItemOption(key: "1", label: "_one_", description: "a\nb", recommended: false, enabled: true, disabledReason: nil),
                     ItemOption(key: "2", label: "𝔸 two", description: nil, recommended: false, enabled: true, disabledReason: nil)]
        let stored = try WireCoding.decoder.decode(Item.self, from: WireCoding.encoder.encode(i))
        let screen = ItemScreen.make(item: stored, displayedDigest: nil, now: now, timeZone: tz, size: .standard)
        #expect(Array(screen.question!.utf8) == Array(i.ask!.utf8))
        guard case .options(let b, _, _, _, _, _, _) = screen.bar else { Issue.record("bar"); return }
        #expect(b.map { Array($0.label.utf8) } == [Array("_one_".utf8), Array("𝔸 two".utf8)] && b[0].detail == "a")
        #expect(screen.optionsBlock[0].detail == "a\nb")
        #expect(DisplayDigest.compute(for: stored) == DisplayDigest.compute(for: i))
    }
}
