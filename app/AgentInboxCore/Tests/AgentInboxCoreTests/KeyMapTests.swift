import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

@Suite struct KeyMapTests {
    let list = KeyContext(listFocused: true, itemFocused: false, textFieldActive: false, armed: false)
    let item = KeyContext(listFocused: false, itemFocused: true, textFieldActive: false, armed: false)
    let typing = KeyContext(listFocused: false, itemFocused: true, textFieldActive: true, armed: false)
    let armed = KeyContext(listFocused: false, itemFocused: true, textFieldActive: false, armed: true)

    @Test func table() {
        #expect(KeyMap.action(key: "j", modifiers: [], context: list) == .next && KeyMap.action(key: "upArrow", modifiers: [], context: item) == .previous)
        #expect(KeyMap.action(key: "return", modifiers: [], context: list) == .open && KeyMap.action(key: "return", modifiers: [], context: armed) == .confirm)
        #expect(KeyMap.action(key: "3", modifiers: [], context: item) == .choose(index: 2) && KeyMap.action(key: "y", modifiers: [], context: item) == .yes)
        #expect(KeyMap.action(key: "e", modifiers: [], context: item) == .markReadOrDone && KeyMap.action(key: "space", modifiers: [.shift], context: item) == .pageUp)
        #expect(KeyMap.action(key: "j", modifiers: [], context: typing) == nil && KeyMap.action(key: "z", modifiers: [.command], context: typing) == nil)
        #expect(KeyMap.action(key: "return", modifiers: [.command], context: typing) == .send && KeyMap.action(key: "return", modifiers: [.command, .shift], context: typing) == .sendAndNext)
        #expect(KeyMap.action(key: "k", modifiers: [.command], context: typing) == .palette && KeyMap.action(key: "i", modifiers: [.command, .option], context: list) == .inspector)
        #expect(KeyMap.action(key: "1", modifiers: [.command], context: item) == .showInbox && KeyMap.action(key: "escape", modifiers: [], context: typing) == .escape)
        #expect(KeyMap.action(key: "?", modifiers: [.shift], context: list) == .keyMap && KeyMap.action(key: "/", modifiers: [], context: list) == .search)
    }

    // MARK: Beyond the brief: the option a key picks on the answer bar (§6.4, §6.7)

    let now = Date(timeIntervalSince1970: 1_794_090_005)
    let tz = TimeZone(identifier: "America/Los_Angeles")!

    func fixture(_ id: String) throws -> Item {
        try #require(Fixtures.streamBasicItems().first { $0.id == id })
    }

    /// The key of the option `action` picks on the screen of `item`, laid out as the item screen lays it out.
    func picked(_ action: KeyAction, _ item: Item, local: LocalState = LocalState()) -> String? {
        let screen = ShownScreen.make(item: item, version: nil, now: now, timeZone: tz, size: .standard, local: local)
        return KeyMap.option(for: action, on: screen)?.key
    }

    /// A digit picks the option at its place in the producer's order: a router's number, a steward's letter, and one past the
    /// four the bar shows, which the sheet of every option shows; never a disabled option, nor a place with none.
    @Test func digitsPickByPlace() throws {
        let poll = try fixture("qna:2b3b5c56de32"), steward = try fixture("stq:ingest-steward:ingest-2")
        #expect(picked(.choose(index: 0), poll) == "1" && picked(.choose(index: 2), poll) == "3")
        #expect(picked(.choose(index: 3), poll) == nil)
        #expect(picked(.choose(index: 0), steward) == "A" && picked(.choose(index: 1), steward) == "B")
        var many = poll
        many.options = (1...6).map {
            ItemOption(key: "\($0)", label: "Option \($0)", description: nil, recommended: false, enabled: $0 != 2, disabledReason: nil)
        }
        #expect(picked(.choose(index: 5), many) == "6" && picked(.choose(index: 1), many) == nil)
        let positron = try fixture("qna:7d0e4b1c9a2f").withText(from: "positron-text")
        #expect(picked(.choose(index: 1), positron) == "2")
    }

    /// Y and N pick a yes/no's affirming and refusing options wherever the bar puts them, a risky yes/no's No first among
    /// them; a poll has neither.
    @Test func yesAndNoPickByMeaning() throws {
        let risky = try fixture("qna:4a5b6c7d8e9f"), poll = try fixture("qna:2b3b5c56de32")
        #expect(picked(.yes, risky) == "1" && picked(.no, risky) == "2")
        var review = risky
        review.options = [
            ItemOption(key: "1", label: "Submit answers", description: nil, recommended: false, enabled: true, disabledReason: nil),
            ItemOption(key: "2", label: "Cancel", description: nil, recommended: false, enabled: true, disabledReason: nil),
        ]
        #expect(picked(.yes, review) == "1" && picked(.no, review) == "2")
        #expect(picked(.yes, poll) == nil && picked(.no, poll) == nil)
    }

    /// A protected poll of six options (§6.4, §6.7, UX-17; review 1 of Task 39): its bar is armed and shows four of them, the
    /// sheet of every option all six. A digit arms an option only the sheet lists as it arms one the bar shows, and the panel
    /// then shows the armed option among the bar's, in its place in the producer's order, so that the option Return answers
    /// is on the panel; with nothing armed, or an option the bar shows armed, the panel shows the bar's four.
    @Test func anArmedOptionOnlyTheSheetListsShowsOnThePanel() throws {
        var protected = try fixture("qna:7d0e4b1c9a2f").withText(from: "positron-text")
        protected.options = (1...6).map {
            ItemOption(key: "\($0)", label: "Option \($0)", description: nil, recommended: $0 == 6, enabled: true, disabledReason: nil)
        }
        let bar = ShownScreen.make(item: protected, version: nil, now: now, timeZone: tz, size: .standard).bar
        guard case .options(let buttons, let sheet, _, _, _, _, let armed) = bar else {
            Issue.record("a protected poll of six options has an options bar")
            return
        }
        #expect(armed && buttons.map(\.key) == ["1", "2", "3", "6"] && sheet?.map(\.key) == ["1", "2", "3", "4", "5", "6"])
        #expect(picked(.choose(index: 4), protected) == "5" && picked(.choose(index: 3), protected) == "4")
        #expect(bar.optionButtons(armedKey: "5").map(\.key) == ["1", "2", "3", "5", "6"])
        #expect(bar.optionButtons(armedKey: "4").map(\.key) == ["1", "2", "3", "4", "6"])
        #expect(bar.optionButtons(armedKey: "2") == buttons && bar.optionButtons(armedKey: nil) == buttons)
        #expect(bar.optionButtons(armedKey: "5").first { $0.key == "5" } == sheet?[4], "the sheet's button, as the bar draws it")
        var unstarred = protected
        unstarred.options = protected.options?.map {
            ItemOption(key: $0.key, label: $0.label, description: nil, recommended: false, enabled: true, disabledReason: nil)
        }
        let plain = ShownScreen.make(item: unstarred, version: nil, now: now, timeZone: tz, size: .standard).bar
        #expect(plain.optionButtons(armedKey: "6").map(\.key) == ["1", "2", "3", "4", "6"])
        #expect(AnswerBar.notice(chat: nil).optionButtons(armedKey: "1").isEmpty)
    }

    /// M51: an answer armed on a risky item lapses once the screen John sees no longer offers that option to be armed: another
    /// item, the item resolved or changed on screen, an answer on its way or queued, the option disabled or gone, or a bar that
    /// arms nothing. While it stands, its key is the one Return answers.
    @Test func anArmedAnswerLapsesWhenTheScreenNoLongerOffersIt() throws {
        let risky = try fixture("qna:4a5b6c7d8e9f"), poll = try fixture("qna:2b3b5c56de32")
        func key(_ armed: (itemId: String, key: String)?, _ item: Item, version: Item? = nil, local: LocalState = LocalState())
            -> String?
        {
            KeyMap.armedKey(
                armed, on: ShownScreen.make(item: item, version: version, now: now, timeZone: tz, size: .standard, local: local))
        }
        let armed = (itemId: risky.id, key: "1")
        #expect(key(armed, risky) == "1")
        #expect(KeyMap.armedKey(armed, on: nil) == nil && key(nil, risky) == nil)
        #expect(key(armed, try fixture("qna:9f3c0d1e2a4b")) == nil, "another item")
        var resolved = risky
        resolved.stream = nil
        #expect(key(armed, resolved) == nil, "the item resolved")
        var changed = risky
        changed.displayDigest = String(repeating: "0", count: 64)
        #expect(key(armed, changed, version: risky) == nil, "the item changed on screen")
        #expect(key(armed, risky, local: LocalState(sending: [risky.id])) == nil, "an answer on its way")
        #expect(key(armed, risky, local: LocalState(queued: [risky.id])) == nil, "an answer queued")
        var disabled = risky
        disabled.options = risky.options?.map {
            ItemOption(key: $0.key, label: $0.label, description: $0.description, recommended: $0.recommended,
                       enabled: $0.key != "1", disabledReason: $0.key == "1" ? "Not now" : nil)
        }
        #expect(key(armed, disabled) == nil && key((risky.id, "2"), disabled) == "2", "the option disabled")
        #expect(key((risky.id, "7"), risky) == nil, "an option it does not have")
        #expect(key((poll.id, "1"), poll) == nil, "a routine bar arms nothing")
    }

    /// Nowhere the bar offers no answers does a key pick one: a withheld Positron item, an answer on its way or queued, a
    /// steward that is not ready, a dialog that needs the pane, a value this build does not know, a notice; nor does any key
    /// but a digit, Y and N.
    @Test func noAnswersNoPick() throws {
        let poll = try fixture("qna:2b3b5c56de32"), withheld = try fixture("qna:7d0e4b1c9a2f")
        let notReady = try fixture("stq:nix-steward:nix-4"), dialog = try fixture("qna:9f3c0d1e2a4b")
        let notice = try fixture("page:0123456789abcdef0123456789abcdef")
        #expect(picked(.choose(index: 0), withheld) == nil)
        #expect(picked(.choose(index: 0), poll, local: LocalState(sending: [poll.id])) == nil)
        #expect(picked(.choose(index: 0), poll, local: LocalState(queued: [poll.id])) == nil)
        #expect(picked(.choose(index: 0), notReady) == nil)
        #expect(picked(.yes, dialog) == nil && picked(.no, dialog) == nil)
        #expect(picked(.choose(index: 0), notice) == nil)
        var odd = poll
        odd.kind = "survey"
        #expect(picked(.choose(index: 0), odd) == nil)
        #expect(picked(.next, poll) == nil && picked(.confirm, poll) == nil)
    }
}
