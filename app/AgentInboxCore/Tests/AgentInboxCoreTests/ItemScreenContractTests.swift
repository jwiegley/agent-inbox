import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The item screen's rules beyond `ItemScreenTests`: what each field carries, every rule of the answer bar against each rule
/// after it, the escapes by their `via` and an escape whose `via` is outside its list, an answer on its way, the buttons past
/// four options and for a risky yes/no, the layout, the first line of a description, and text kept to the byte.
///
/// The app imports `AgentInboxCore` without `@testable` (PP-20), and so does this file: it compiles only while every type and
/// member it uses is `public`, the value types' initializers among them.
@Suite struct ItemScreenContractTests {
    /// 2026-11-07T22:20:05Z, the clock the fixtures are read at.
    let t0 = Date(timeIntervalSince1970: 1_794_090_005)
    let tz = TimeZone(identifier: "America/Los_Angeles")!
    let pollId = "qna:2b3b5c56de32", yesNoId = "qna:4a5b6c7d8e9f", permissionId = "qna:9f3c0d1e2a4b"
    let positronId = "qna:7d0e4b1c9a2f", readyId = "stq:ingest-steward:ingest-2", notReadyId = "stq:nix-steward:nix-4"
    let noticeId = "page:0123456789abcdef0123456789abcdef", answeredId = "qna:e1e2e3e4e5e6"
    /// The fixtures' line for a steward that has not read S2 and S3, on its options and its disabled escapes.
    let notReadyLine = "Answer in the pane or on Discord: the steward has not read the app's label yet"
    let paneLine = "Needs the pane until the router can answer this dialog"
    let zeros = String(repeating: "0", count: 64)

    // MARK: Helpers

    /// The fixture item `id` with `change` made to it. It traps on an id the fixture lacks, as the brief's own helper does.
    func item(_ id: String, _ change: (inout Item) -> Void = { _ in }) -> Item {
        var item = Fixtures.streamBasicItems().first { $0.id == id }!
        change(&item)
        return item
    }

    /// The routine poll with three enabled options, the first recommended, which most cases change one thing of.
    func poll(_ change: (inout Item) -> Void = { _ in }) -> Item {
        item(pollId, change)
    }

    func screen(_ item: Item, displayed: String? = nil, size: TypeSize = .standard, zone: TimeZone? = nil) -> ItemScreen {
        ItemScreen.make(item: item, displayedDigest: displayed, now: t0, timeZone: zone ?? tz, size: size)
    }

    func bar(_ item: Item, displayed: String? = nil, size: TypeSize = .standard) -> AnswerBar {
        screen(item, displayed: displayed, size: size).bar
    }

    /// The bar of `item` given the device's own marks in `local`.
    func bar(_ item: Item, displayed: String? = nil, local: LocalState) -> AnswerBar {
        ItemScreen.make(item: item, displayedDigest: displayed, now: t0, timeZone: tz, size: .standard, local: local).bar
    }

    /// The parts of an `.options` bar.
    struct Panel: Equatable {
        var buttons: [OptionButton]
        var moreSheet: [OptionButton]?
        var reply: EscapeButton?
        var chat: EscapeButton?
        var more: EscapeButton?
        var style: PanelStyle
        var armed: Bool
    }

    /// `bar`'s parts when it is `.options`, else `nil`.
    func panel(_ bar: AnswerBar) -> Panel? {
        guard case .options(let buttons, let moreSheet, let reply, let chat, let more, let style, let armed) = bar else {
            return nil
        }
        return Panel(buttons: buttons, moreSheet: moreSheet, reply: reply, chat: chat, more: more, style: style, armed: armed)
    }

    func option(
        _ key: String, _ label: String?, description: String? = nil, recommended: Bool = false, enabled: Bool = true,
        reason: String? = nil
    ) -> ItemOption {
        ItemOption(
            key: key, label: label, description: description, recommended: recommended, enabled: enabled,
            disabledReason: reason)
    }

    /// `n` enabled options keyed `1` to `n` and labelled `Option {n}`, those in `recommended` marked so.
    func options(_ n: Int, recommended: Set<Int> = []) -> [ItemOption] {
        (1...n).map { option("\($0)", "Option \($0)", recommended: recommended.contains($0)) }
    }

    func button(
        _ key: String, _ label: String, detail: String? = nil, recommended: Bool = false, enabled: Bool = true,
        reason: String? = nil
    ) -> OptionButton {
        OptionButton(
            key: key, label: label, detail: detail, recommended: recommended, enabled: enabled, disabledReason: reason)
    }

    func time(_ text: String) -> WireTime {
        WireTime(string: text)!
    }

    /// An answer of the app's whose receipt is `state`, with `text`.
    func answer(by: AnswerBy = .app, receipt state: ReceiptState, text: String?) -> Answer {
        Answer(
            answerId: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", by: by, deviceId: "7c1e2b9a40d3", via: nil, path: "screen",
            choice: "1", condition: nil, text: nil, givenAt: time("2026-11-07T22:19:00.000Z"), holdId: nil, dueAt: nil,
            receipt: Receipt(state: state, code: nil, text: text, at: time("2026-11-07T22:19:30.000Z")), decision: nil)
    }

    func chat(route: ChatRoute, turn: ChatTurn) -> ChatInfo {
        ChatInfo(
            sessionId: "0a1b2c3d-1794000000", route: route, binding: nil, turn: turn, parked: false, liveLine: nil,
            quickReplies: [], lastAgentAt: nil)
    }

    /// The bytes of `text`, which `==` on `String` does not compare: it equates canonically equivalent strings.
    func bytes(_ text: String?) -> [UInt8]? {
        text.map { Array($0.utf8) }
    }

    /// `items[place]`, or `nil` past the end, so that a count gone wrong fails an expectation instead of stopping the run.
    func element<T>(_ items: [T]?, _ place: Int) -> T? {
        guard let items, items.indices.contains(place) else { return nil }
        return items[place]
    }

    // MARK: The screen's fields

    @Test func theFixturePollsWholeScreen() {
        let options = [
            button("1", "File (2) only", detail: "Rewrites the index; leaves (1) for later", recommended: true),
            button("2", "Both files — one migration", detail: "One migration, a longer lock"),
            button("3", "Neither: leave café as is", detail: "Stop and report back"),
        ]
        let expected = ItemScreen(
            header: HeaderLine(
                first: "POLL · ares-pipeline · hera · 11m · q-2b3b5c",
                status: "Waiting at a menu for 11 min · Claude · my-sessions", contextMark: nil),
            question: "Write the migration for file (2) only, or both?", command: nil,
            defaultLine: "No deadline. The session waits.",
            bar: .options(
                buttons: options, moreSheet: nil,
                reply: EscapeButton(title: "Reply", enabled: false, reason: "Needs the pane for now"),
                chat: EscapeButton(title: "Chat", enabled: false, reason: "Needs the pane for now"), more: nil,
                style: .stacked, armed: false),
            optionsBlock: options, context: nil, contextFormat: .markdown, step: nil)
        #expect(screen(poll()) == expected)
    }

    @Test func theFixtureStewardsWholeBars() {
        let ready = screen(item(readyId))
        #expect(ready.question == "no backlog, 2 workers idle: seed a backlog or wait?")
        #expect(ready.defaultLine == "Default by 17:00Z: hold · in 18 h 39 min" && ready.header.status == "Q ingest-2 · blocks 1 item")
        #expect(
            ready.bar == .options(
                buttons: [button("A", "seed backlog", recommended: true), button("B", "wait")], moreSheet: nil,
                reply: EscapeButton(title: "Reply (letter, condition)", enabled: true, reason: nil),
                chat: EscapeButton(title: "Chat", enabled: true, reason: nil),
                more: EscapeButton(title: "More", enabled: true, reason: nil), style: .sideBySide, armed: false))

        let disabled = [
            button("A", "pin", enabled: false, reason: notReadyLine),
            button("B", "follow unstable", enabled: false, reason: notReadyLine),
        ]
        let notReady = screen(item(notReadyId))
        // The not-ready case carries the style its options take, as the options' bar does (ruling on Task 33's bar, Task 35b).
        #expect(
            notReady.bar == .stewardNotReady(
                reason: notReadyLine, buttons: disabled, more: EscapeButton(title: "More", enabled: true, reason: nil),
                style: .sideBySide))
        #expect(notReady.optionsBlock == disabled, "the Options block lists the disabled options with their reason")
    }

    @Test func theFixtureRiskyYesNosWholeBarAndThePermissionDialogsCommand() {
        #expect(
            bar(item(yesNoId)) == .options(
                buttons: [button("2", "No"), button("1", "Yes")], moreSheet: nil,
                reply: EscapeButton(title: "Reply", enabled: false, reason: "Needs the pane for now"),
                chat: EscapeButton(title: "Chat", enabled: false, reason: "Needs the pane for now"), more: nil,
                style: .sideBySide, armed: true))

        let dialog = item(permissionId)
        let shown = screen(dialog)
        #expect(shown.bar == .needsPane(reason: paneLine))
        #expect(shown.command == dialog.command && bytes(shown.command?.text) == bytes(dialog.command?.text))
        #expect(shown.question == "Do you want to proceed?" && shown.optionsBlock.map(\.key) == ["1", "2"])
    }

    @Test func aWithheldItemShowsNothingItsTextWouldSay() {
        let shown = screen(item(positronId))
        #expect(shown.bar == .loading && shown.question == nil && shown.command == nil && shown.optionsBlock.isEmpty)
        #expect(shown.header.first == "POLL ! · Positron item · hera · 10m · q-7d0e4b" && shown.step == nil)

        // Once fetched, the copy is answered like any other, deliberately, as protected.
        let fetched = item(positronId) {
            $0.withheld = false
            $0.ask = "Push the release tag now?"
            $0.options = [option("1", "Push now"), option("2", "Wait")]
        }
        let opened = screen(fetched)
        #expect(opened.question == "Push the release tag now?")
        #expect(panel(opened.bar)?.buttons.map(\.key) == ["1", "2"] && panel(opened.bar)?.armed == true)
    }

    @Test func theHeaderAndTheDefaultLineReadTheClockInTheZoneGiven() {
        let utc = TimeZone(identifier: "UTC")!
        #expect(screen(item(noticeId)).header.status == "since 11:20")
        #expect(screen(item(noticeId), zone: utc).header.status == "since 19:20")

        let due = poll { $0.deadline = time("2026-11-07T23:00:00.000Z") }
        #expect(screen(due).defaultLine == "Deadline 15:00 · in 39 min")
        #expect(screen(due, zone: utc).defaultLine == "Deadline 23:00 · in 39 min")
    }

    @Test func aFormShowsItsStep() {
        #expect(screen(poll { $0.form = Form(step: 2, steps: 3, review: false) }).step == "2 of 3")
        #expect(screen(poll { $0.form = Form(step: 4, steps: 4, review: true) }).step == "4 of 4")
        #expect(screen(poll()).step == nil)
        #expect(Lines.formStep(1, of: 3) == "1 of 3")
    }

    @Test func theContextAndItsFormatPassThroughWhateverTheBar() {
        let context = "**Bold** `code` [a](b)\n\n- e\u{301}\t\u{2028}end"
        let shown = screen(poll {
            $0.context = context
            $0.contextFormat = .pane
        })
        #expect(bytes(shown.context) == bytes(context) && shown.contextFormat == .pane)

        let unknown = screen(poll {
            $0.context = context
            $0.contextFormat = "rtf"
        })
        #expect(unknown.bar == .needsPane(reason: "Answer in the pane."))
        #expect(bytes(unknown.context) == bytes(context) && unknown.contextFormat == "rtf")
        #expect(screen(item(noticeId)).context == nil && screen(item(noticeId)).contextFormat == .pane)
    }

    @Test func theOptionsBlockKeepsTheProducersOrderAndEveryDescriptionWhole() {
        #expect(screen(item(yesNoId)).optionsBlock.map(\.label) == ["Yes", "No"], "the bar's reordering stays on the bar")
        #expect(panel(bar(item(yesNoId)))?.buttons.map(\.label) == ["No", "Yes"])

        let many = poll { $0.options = options(6, recommended: [5]) }
        #expect(screen(many).optionsBlock.map(\.key) == ["1", "2", "3", "4", "5", "6"])
        #expect(screen(many).optionsBlock.map(\.recommended) == [false, false, false, false, true, false])

        let mixed = poll {
            $0.options = [
                option("1", "One", description: "first\nsecond\nthird"),
                option("2", nil, description: nil),
                option("3", "Three", description: "x", enabled: false, reason: "This option needs the pane."),
            ]
        }
        #expect(
            screen(mixed).optionsBlock == [
                button("1", "One", detail: "first\nsecond\nthird"), button("2", "2"),
                button("3", "Three", detail: "x", enabled: false, reason: "This option needs the pane."),
            ])
        #expect(screen(item(noticeId)).optionsBlock.isEmpty && screen(item(positronId)).optionsBlock.isEmpty)
    }

    // MARK: The bar's rules, each against the rules after it

    @Test func eachRuleOfTheBarComesBeforeEveryRuleAfterIt() {
        typealias Rule = (name: String, change: (inout Item) -> Void, displayed: String?, bar: AnswerBar)
        let rules: [Rule] = [
            ("out of the stream", {
                $0.stream = nil
                $0.reason = Reason(code: "superseded", text: "Superseded", at: self.time("2026-11-07T22:19:00.000Z"))
            }, nil, .resolved(line: "Superseded")),
            ("a changed digest", { _ in }, zeros, .changed),
            ("an unknown value", { $0.kind = "survey" }, nil, .needsPane(reason: "Answer in the pane.")),
            ("the gateway's mark", { $0.marks.needsPane = self.paneLine }, nil, .needsPane(reason: paneLine)),
            ("withheld", { $0 = $0.withheldForm() }, nil, .loading),
            ("no fingerprint", { $0.fingerprint = nil }, nil, .needsPane(reason: "Answer in the pane.")),
            ("uncertain", {
                $0.state = .uncertain
                $0.answer = self.answer(receipt: .uncertain, text: "Uncertain: check the session")
            }, nil, .settled(line: "Uncertain: check the session")),
            ("re-reading", { $0.marks.rereading = true }, nil, .settled(line: "Changed in the pane: re-reading")),
        ]
        for (place, rule) in rules.enumerated() {
            var item = poll()
            var displayed: String?
            for later in rules[place...] {
                later.change(&item)
                displayed = displayed ?? later.displayed
            }
            #expect(bar(item, displayed: displayed) == rule.bar, "\(rule.name), with every later rule")
            #expect(bar(poll(rule.change), displayed: rule.displayed) == rule.bar, "\(rule.name), alone")
        }

        // A notice and a steward question that has not read its labels come after all of those.
        let rereading: (inout Item) -> Void = { $0.marks.rereading = true }
        #expect(bar(item(noticeId, rereading)) == .settled(line: "Changed in the pane: re-reading"))
        #expect(bar(item(notReadyId, rereading)) == .settled(line: "Changed in the pane: re-reading"))
        #expect(bar(item(notReadyId) { $0.marks.needsPane = self.paneLine }) == .needsPane(reason: paneLine))
        #expect(bar(item(notReadyId) { $0 = $0.withheldForm() }) == .loading)
        #expect(bar(item(notReadyId), displayed: zeros) == .changed)
    }

    @Test func outOfTheStreamTheBarResolvesOnTheReasonElseTheReceipt() {
        #expect(bar(item(answeredId)) == .resolved(line: "Answered 2 · 9 s"))
        let receiptOnly = poll {
            $0.stream = nil
            $0.state = .held
            $0.answer = self.answer(receipt: .held, text: "Answered 1 · ares-pipeline · Undo")
        }
        #expect(bar(receiptOnly) == .resolved(line: "Answered 1 · ares-pipeline · Undo"))
        #expect(bar(poll { $0.stream = nil }) == .resolved(line: ""), "neither a reason nor an answer")
        #expect(bar(poll {
            $0.stream = nil
            $0.answer = self.answer(receipt: .held, text: nil)
        }) == .resolved(line: ""))
    }

    @Test func aShownVersionChangesTheBarOnlyWhenItsDigestDiffers() {
        let own = poll().displayDigest
        #expect(panel(bar(poll(), displayed: own)) != nil, "the version shown is the item's")
        #expect(panel(bar(poll(), displayed: nil)) != nil, "nothing shown yet")
        #expect(bar(poll(), displayed: zeros) == .changed)
        #expect(bar(item(noticeId), displayed: zeros) == .changed && bar(item(noticeId), displayed: nil) == .notice(chat: nil))
        #expect(bar(item(positronId), displayed: zeros) == .changed, "a withheld item's digest is the gateway's too")
        #expect(bar(item(positronId), displayed: item(positronId).displayDigest) == .loading)
    }

    /// §6.8, UX-15: a screen that shows a version the item has changed from keeps that version's text still, the question and
    /// the default line John read, under the bar of the item as it now stands, `Changed · Show new version`, or the line it
    /// resolved on once it left the stream. Before a version is shown, and while the one shown has the item's display
    /// digest, the screen is the item's own, a newer copy's context included. The item screen and the chat's pinned questions
    /// show an item this way (review 1 of Task 34, I1).
    @Test func aScreenKeepsTheVersionJohnReadUnderTheBarOfTheItemAsItStands() {
        func shown(_ item: Item, version: Item?, size: TypeSize = .standard, local: LocalState = LocalState()) -> ShownScreen {
            ShownScreen.make(item: item, version: version, now: t0, timeZone: tz, size: size, local: local)
        }
        let read = poll()
        for version in [nil, read] {
            let own = shown(read, version: version)
            #expect(own.item == read && own.content == screen(read, displayed: version?.displayDigest))
            #expect(own.bar == own.content.bar && panel(own.bar) != nil)
        }
        // A newer copy with the same display digest, its context come, shows whole: nothing the digest covers changed.
        let whole = poll {
            $0.rev = 2
            $0.context = "Two files changed: (1) the schema, (2) the loader."
        }
        let newer = shown(whole, version: read)
        #expect(newer.item == whole && newer.content.context == whole.context && panel(newer.bar) != nil)

        // A version the item changed from stays, its text still, under `Changed · Show new version`.
        let changed = poll {
            $0.rev = 3
            $0.ask = "Write the migration for both files?"
            $0.displayDigest = self.zeros
        }
        let frozen = shown(changed, version: whole)
        #expect(frozen.item == whole && frozen.content == screen(whole) && frozen.bar == .changed)
        #expect(frozen.content.question == "Write the migration for file (2) only, or both?")
        // Once John takes the new version, it shows with its answers.
        let taken = shown(changed, version: changed)
        #expect(taken.item == changed && taken.content.question == "Write the migration for both files?")
        #expect(panel(taken.bar) != nil)

        // The bar is the item's as it stands: once it leaves the stream it resolves, over the text John read.
        let gone = poll {
            $0.rev = 4
            $0.stream = nil
            $0.reason = Reason(code: "answered_in_pane", text: "Answered in the pane: 2", at: self.time("2026-11-07T22:19:30.000Z"))
            $0.displayDigest = self.zeros
        }
        let resolved = shown(gone, version: whole)
        #expect(resolved.item == whole && resolved.content == screen(whole))
        #expect(resolved.bar == .resolved(line: "Answered in the pane: 2"))

        // The device's marks and the type size reach the bar as `ItemScreen.make` takes them: a changed version first, but
        // after the flow's sending mark (M11; the changed version came first before).
        let sending = LocalState(sending: [pollId], queued: [], notSent: [:], opened: [])
        let queued = LocalState(sending: [], queued: [pollId], notSent: [:], opened: [])
        #expect(shown(read, version: read, local: sending).bar == .settled(line: "Sending"))
        #expect(shown(changed, version: whole, local: sending).bar == .settled(line: "Sending"))
        #expect(shown(changed, version: whole, local: queued).bar == .changed)
        #expect(panel(shown(read, version: nil, size: .accessibility3OrLarger).bar)?.style == .fullWidth)
    }

    @Test func whatTheDeviceCannotActOnNeedsThePaneOrWaitsForItsText() {
        let unknowns: [(String, (inout Item) -> Void)] = [
            ("kind", { $0.kind = "survey" }),
            ("source", { $0.source = "telegram" }),
            ("state", { $0.state = "frozen" }),
            ("stream", { $0.stream = "archived" }),
            ("risk level", { $0.risk.level = "extreme" }),
            ("context format", { $0.contextFormat = "rtf" }),
            ("chat route", { $0.chat = self.chat(route: "pigeon", turn: .john) }),
            ("chat turn", { $0.chat = self.chat(route: .discussion, turn: "nobody") }),
            ("answer by", { $0.answer = self.answer(by: "robot", receipt: .held, text: nil) }),
            ("receipt state", { $0.answer = self.answer(receipt: "pending", text: nil) }),
        ]
        for (field, change) in unknowns {
            #expect(bar(poll(change)) == .needsPane(reason: "Answer in the pane."), "an unknown \(field)")
            #expect(
                bar(poll { change(&$0); $0.marks.needsPane = self.paneLine }) == .needsPane(reason: "Answer in the pane."),
                "an unknown \(field) comes before the gateway's mark")
        }

        #expect(bar(poll { $0.marks.needsPane = self.paneLine; $0 = $0.withheldForm() }) == .needsPane(reason: paneLine))
        #expect(bar(poll { $0.fingerprint = nil; $0 = $0.withheldForm() }) == .loading)
        #expect(bar(poll { $0.native.routerId = nil }) == .needsPane(reason: "Answer in the pane."))
        #expect(bar(poll { $0.fingerprint = nil }) == .needsPane(reason: "Answer in the pane."))
        #expect(item(readyId).fingerprint == nil && panel(bar(item(readyId))) != nil, "only a router card needs its fingerprint")
        #expect(bar(item("page:fedcba9876543210fedcba9876543210")) == .needsPane(reason: "Answer in the pane"))
    }

    @Test func settledLinesStandInForTheAnswers() {
        let uncertain = poll {
            $0.state = .uncertain
            $0.reason = Reason(code: "uncertain", text: "Uncertain: check the session", at: self.time("2026-11-07T22:19:40.000Z"))
            $0.answer = self.answer(receipt: .uncertain, text: "⚠ Unconfirmed: check the pane")
        }
        #expect(bar(uncertain) == .settled(line: "Uncertain: check the session"), "the reason before the receipt")
        #expect(bar(poll {
            $0.state = .uncertain
            $0.answer = self.answer(receipt: .uncertain, text: "Uncertain: check the session")
        }) == .settled(line: "Uncertain: check the session"))
        #expect(bar(poll { $0.state = .uncertain }) == .settled(line: ""))

        let notApplied = "Default applied 17:00Z: hold; your 1 was not applied"
        #expect(bar(poll {
            $0.state = .notApplied
            $0.reason = Reason(code: "not_applied", text: notApplied, at: self.time("2026-11-07T22:19:40.000Z"))
        }) == .settled(line: notApplied))
        #expect(bar(poll {
            $0.state = .notApplied
            $0.answer = self.answer(receipt: .notApplied, text: notApplied)
        }) == .settled(line: notApplied))

        #expect(bar(poll { $0.marks.rereading = true }) == .settled(line: Lines.changedInThePane))
        #expect(Lines.changedInThePane == "Changed in the pane: re-reading")
        for state: ItemState in [.open, .refused] {
            #expect(panel(bar(poll { $0.state = state })) != nil, "\(state.rawValue) in the stream is answered again")
        }
    }

    @Test func aNoticeOffersNextAndChatWhereTheSessionCanTakeOne() {
        let table: [(Escape?, EscapeButton?)] = [
            (nil, nil),
            (Escape(enabled: true, via: "conductor", reason: nil), EscapeButton(title: "Chat", enabled: true, reason: nil)),
            (Escape(enabled: true, via: "discussion", reason: nil), EscapeButton(title: "Chat", enabled: true, reason: nil)),
            (Escape(enabled: true, via: "router-chat", reason: nil), EscapeButton(title: "Chat", enabled: true, reason: nil)),
            (
                Escape(enabled: false, via: "conductor", reason: "Chat with this session in the pane for now."),
                EscapeButton(title: "Chat", enabled: false, reason: "Chat with this session in the pane for now.")
            ),
        ]
        for (escape, expected) in table {
            #expect(bar(item(noticeId) { $0.escapes.chat = escape }) == .notice(chat: expected), "\(String(describing: escape))")
        }
        #expect(screen(item(noticeId)).question == "ledger-semantics: no meaningful pane progress for 30 min")
    }

    @Test func aStewardThatHasNotReadItsLabelsOffersMoreAndThePane() {
        let noReason = item(notReadyId) { $0.options = $0.options?.map { var o = $0; o.disabledReason = nil; return o } }
        guard case .stewardNotReady(let reason, let buttons, _, _) = bar(noReason) else {
            Issue.record("not ready without a reason")
            return
        }
        #expect(reason == "Answer in the pane." && buttons.allSatisfy { !$0.enabled })
        #expect(Lines.answerInThePane == "Answer in the pane.")

        #expect(bar(item(notReadyId) { $0.escapes.more = nil }) == .stewardNotReady(
            reason: notReadyLine,
            buttons: [
                button("A", "pin", enabled: false, reason: notReadyLine),
                button("B", "follow unstable", enabled: false, reason: notReadyLine),
            ],
            more: nil, style: .sideBySide))

        // Six disabled letters: the bar keeps to four, as the options would.
        let six = item(notReadyId) {
            $0.options = (0..<6).map { place in
                let letter = String(UnicodeScalar(UInt8(65 + place)))
                return self.option(letter, "choice \(letter)", enabled: false, reason: self.notReadyLine)
            }
        }
        guard case .stewardNotReady(_, let shown, _, let style) = bar(six) else {
            Issue.record("six not ready")
            return
        }
        #expect(shown.map(\.key) == ["A", "B", "C", "D"] && style == .stacked)
        guard case .stewardNotReady(_, _, _, .fullWidth) = bar(item(notReadyId), size: .accessibility3OrLarger) else {
            Issue.record("from AX3 up, the not-ready options are stacked at full width")
            return
        }

        // One enabled letter is enough to answer; a poll that is no steward's keeps its disabled options on the bar.
        let oneEnabled = item(notReadyId) { $0.options?[1].enabled = true }
        #expect(panel(bar(oneEnabled))?.buttons.map(\.enabled) == [false, true])
        let routerDisabled = poll { $0.options = $0.options?.map { var o = $0; o.enabled = false; return o } }
        #expect(panel(bar(routerDisabled))?.buttons.map(\.enabled) == [false, false, false])
        // A steward question with no option at all is not one waiting on its labels.
        #expect(panel(bar(item(readyId) { $0.options = [] }))?.buttons == [])
    }

    // MARK: The options

    @Test func pastFourOptionsTheBarShowsThreeThenTheRecommendedElseTheFourth() {
        let table: [(n: Int, recommended: Set<Int>, shown: [String])] = [
            (1, [], ["1"]),
            (3, [], ["1", "2", "3"]),
            (4, [4], ["1", "2", "3", "4"]),
            (5, [], ["1", "2", "3", "4"]),
            (5, [1], ["1", "2", "3", "4"]),
            (5, [3], ["1", "2", "3", "4"]),
            (5, [4], ["1", "2", "3", "4"]),
            (5, [5], ["1", "2", "3", "5"]),
            (9, [7], ["1", "2", "3", "7"]),
            (9, [2, 7], ["1", "2", "3", "4"]),
            (9, [6, 8], ["1", "2", "3", "6"]),
        ]
        for row in table {
            let shown = panel(bar(poll { $0.options = self.options(row.n, recommended: row.recommended) }))
            #expect(shown?.buttons.map(\.key) == row.shown, "\(row.n) options, \(row.recommended) recommended")
            #expect(
                shown?.buttons.map(\.recommended) == row.shown.map { row.recommended.contains(Int($0)!) },
                "the star stays with its option")
            let sheet = row.n > 4 ? (1...row.n).map(String.init) : nil
            #expect(shown?.moreSheet?.map(\.key) == sheet, "\(row.n) options: the sheet lists all past four, else none")
        }

        let described = poll {
            $0.options = self.options(6)
            $0.options?[5].description = "first\nsecond"
        }
        #expect(element(panel(bar(described))?.moreSheet, 5)?.detail == "first", "the sheet's buttons are the bar's")
        #expect(element(screen(described).optionsBlock, 5)?.detail == "first\nsecond")
    }

    @Test func aRiskyOrProtectedYesNoPutsItsRefusingOptionFirst() {
        let table: [(labels: [String?], keys: [String])] = [
            (["Yes", "No"], ["2", "1"]),
            (["Yes, once", "No, then chat"], ["2", "1"]),
            (["Submit answers", "Cancel"], ["2", "1"]),
            (["Confirm", "cancel"], ["2", "1"]),
            (["Yes", "NO"], ["2", "1"]),
            (["Yes", "No."], ["2", "1"]),
            (["Yes", "Yes, and don't ask again", "No, and tell Claude what to do differently"], ["3", "1", "2"]),
            (["No", "Yes"], ["1", "2"]),
            (["No", "Cancel"], ["1", "2"]),
            (["Yes", "Nope"], ["1", "2"]),
            (["Yes", "Not now"], ["1", "2"]),
            (["Yes", "Cancelled"], ["1", "2"]),
            (["Yes", "I said no"], ["1", "2"]),
            (["Yes", " No"], ["1", "2"]),
            (["Yes", nil], ["1", "2"]),
        ]
        for row in table {
            let options = row.labels.enumerated().map { self.option("\($0.offset + 1)", $0.element) }
            let producers = options.map(\.key)
            for level: RiskLevel in [.risky, .protected] {
                let yesNo = item(yesNoId) {
                    $0.options = options
                    $0.risk.level = level
                }
                #expect(panel(bar(yesNo))?.buttons.map(\.key) == row.keys, "\(row.labels), \(level.rawValue)")
            }
            let routine = item(yesNoId) {
                $0.options = options
                $0.risk.level = .routine
            }
            #expect(panel(bar(routine))?.buttons.map(\.key) == producers, "\(row.labels), routine: the producer's order")
            let riskyPoll = poll {
                $0.options = options
                $0.risk.level = .risky
            }
            #expect(panel(bar(riskyPoll))?.buttons.map(\.key) == producers, "\(row.labels), a risky poll")
        }
    }

    @Test func theLayoutFollowsTheButtonsAndTheTypeSize() {
        let table: [(n: Int, style: PanelStyle)] = [(1, .stacked), (2, .sideBySide), (3, .stacked), (4, .stacked), (6, .stacked)]
        for row in table {
            let item = poll { $0.options = self.options(row.n) }
            #expect(panel(bar(item))?.style == row.style, "\(row.n) options")
            #expect(panel(bar(item, size: .accessibility3OrLarger))?.style == .fullWidth, "\(row.n) options at AX3")
        }
    }

    @Test func onlyARiskyOrProtectedItemIsArmed() {
        let table: [(RiskLevel, Bool)] = [(.routine, false), (.risky, true), (.protected, true)]
        for (level, armed) in table {
            #expect(panel(bar(poll { $0.risk.level = level }))?.armed == armed, "a \(level.rawValue) poll")
            #expect(panel(bar(item(yesNoId) { $0.risk.level = level }))?.armed == armed, "a \(level.rawValue) yes/no")
        }
    }

    // MARK: The escapes

    @Test func replyIsEnabledForAStewardsConditionOrTheRouterText() {
        let pane = "Needs the pane for now"
        let table: [(Escape?, EscapeButton?)] = [
            (nil, nil),
            (
                Escape(enabled: true, via: "steward-condition", reason: nil),
                EscapeButton(title: "Reply (letter, condition)", enabled: true, reason: nil)
            ),
            (
                Escape(enabled: true, via: "steward-condition", reason: "stale"),
                EscapeButton(title: "Reply (letter, condition)", enabled: true, reason: nil)
            ),
            (Escape(enabled: true, via: "router-text", reason: nil), EscapeButton(title: "Reply", enabled: true, reason: nil)),
            (Escape(enabled: true, via: "discussion", reason: nil), EscapeButton(title: "Reply", enabled: false, reason: pane)),
            (Escape(enabled: true, via: nil, reason: nil), EscapeButton(title: "Reply", enabled: false, reason: pane)),
            (
                Escape(enabled: false, via: "steward-condition", reason: notReadyLine),
                EscapeButton(title: "Reply (letter, condition)", enabled: false, reason: notReadyLine)
            ),
            (Escape(enabled: false, via: nil, reason: nil), EscapeButton(title: "Reply", enabled: false, reason: nil)),
        ]
        for (escape, expected) in table {
            #expect(panel(bar(poll { $0.escapes.reply = escape }))?.reply == expected, "\(String(describing: escape))")
            #expect(panel(bar(item(readyId) { $0.escapes.reply = escape }))?.reply == expected, "a steward's")
        }
        // Ruling on Task 21's `via` outside its list (Task 25b): a reply by the conductor, or by a way this build does not
        // know, is a value outside reply's list (C1.2), so the whole item needs the pane, where these two rows read Reply
        // disabled `Needs the pane for now` before.
        for via: EscapeVia in ["conductor", "telepathy"] {
            let escape = Escape(enabled: true, via: via, reason: nil)
            #expect(bar(poll { $0.escapes.reply = escape }) == .needsPane(reason: "Answer in the pane."), "\(via.rawValue)")
            #expect(bar(item(readyId) { $0.escapes.reply = escape }) == .needsPane(reason: "Answer in the pane."), "a steward's")
        }
        #expect(Lines.needsThePaneForNow == pane)
    }

    @Test func chatIsEnabledWhereTheAppCarriesIt() {
        let pane = "Needs the pane for now"
        let table: [(Escape?, EscapeButton?)] = [
            (nil, nil),
            (Escape(enabled: true, via: "conductor", reason: nil), EscapeButton(title: "Chat", enabled: true, reason: nil)),
            (Escape(enabled: true, via: "discussion", reason: nil), EscapeButton(title: "Chat", enabled: true, reason: nil)),
            (Escape(enabled: true, via: "router-chat", reason: nil), EscapeButton(title: "Chat", enabled: true, reason: nil)),
            (
                Escape(enabled: true, via: "no-then-chat", reason: nil),
                EscapeButton(title: "Chat (No, then chat)", enabled: true, reason: nil)
            ),
            (
                Escape(enabled: false, via: "no-then-chat", reason: pane),
                EscapeButton(title: "Chat (No, then chat)", enabled: false, reason: pane)
            ),
            (Escape(enabled: true, via: nil, reason: nil), EscapeButton(title: "Chat", enabled: false, reason: pane)),
            (Escape(enabled: false, via: "conductor", reason: nil), EscapeButton(title: "Chat", enabled: false, reason: nil)),
        ]
        for (escape, expected) in table {
            #expect(panel(bar(item(yesNoId) { $0.escapes.chat = escape }))?.chat == expected, "\(String(describing: escape))")
        }
        // Ruling on Task 21's `via` outside its list (Task 25b): a chat by a steward's condition, or by a way this build does
        // not know, is a value outside chat's list (C1.2), so the whole item needs the pane, where these two rows read Chat
        // disabled `Needs the pane for now` before.
        for via: EscapeVia in ["steward-condition", "smoke-signal"] {
            let escape = Escape(enabled: true, via: via, reason: nil)
            #expect(bar(item(yesNoId) { $0.escapes.chat = escape }) == .needsPane(reason: "Answer in the pane."), "\(via.rawValue)")
        }
    }

    @Test func moreIsAStewardQuestionsAndGoesByTheConductor() {
        let pane = "Needs the pane for now"
        let table: [(Escape?, EscapeButton?)] = [
            (nil, nil),
            (Escape(enabled: true, via: "conductor", reason: nil), EscapeButton(title: "More", enabled: true, reason: nil)),
            (Escape(enabled: true, via: nil, reason: nil), EscapeButton(title: "More", enabled: false, reason: pane)),
            (
                Escape(enabled: false, via: "conductor", reason: notReadyLine),
                EscapeButton(title: "More", enabled: false, reason: notReadyLine)
            ),
        ]
        for (escape, expected) in table {
            #expect(panel(bar(item(readyId) { $0.escapes.more = escape }))?.more == expected, "\(String(describing: escape))")
        }
        // Ruling on Task 21's `via` outside its list (Task 25b): More by a discussion, or by a way this build does not know,
        // is a value outside more's list (C1.2), so the whole item needs the pane, where these two rows read More disabled
        // `Needs the pane for now` before.
        for via: EscapeVia in ["discussion", "relay"] {
            let escape = Escape(enabled: true, via: via, reason: nil)
            #expect(bar(item(readyId) { $0.escapes.more = escape }) == .needsPane(reason: "Answer in the pane."), "\(via.rawValue)")
        }
        let notSteward = poll { $0.escapes.more = Escape(enabled: true, via: "conductor", reason: nil) }
        #expect(panel(bar(notSteward))?.more == nil, "More is a steward question's alone")
    }

    /// Ruling on Task 21's `via` outside its list (Task 25b): each escape's `via` is read against that escape's own list
    /// (C1.2), the drop's too, which the bar does not show. One outside it, a listed value on another escape or a value this
    /// build does not know, is a value the contracts do not list for it, so the item needs the pane, enabled or not. A `via`
    /// that is `nil` is no value, and leaves the item answerable.
    @Test func anEscapeByAViaOutsideItsListNeedsThePane() {
        // A newer gateway's way of carrying a chat.
        let routerForm = item(yesNoId) { $0.escapes.chat = Escape(enabled: true, via: "router-form", reason: nil) }
        #expect(routerForm.hasUnknownValues && bar(routerForm) == .needsPane(reason: "Answer in the pane."))
        let vias: [EscapeVia] = [.routerText, .discussion, .stewardCondition, .routerChat, .conductor, .noThenChat, "router-form"]
        let escapes: [(name: String, listed: Set<EscapeVia>, set: (inout Escapes, Escape) -> Void)] = [
            ("reply", [.routerText, .discussion, .stewardCondition], { $0.reply = $1 }),
            ("chat", [.routerChat, .discussion, .conductor, .noThenChat], { $0.chat = $1 }),
            ("more", [.conductor], { $0.more = $1 }),
            ("drop", [.conductor], { $0.drop = $1 }),
        ]
        // The steward question's own escapes are all listed: reply by its condition, the others by the conductor.
        #expect(!item(readyId).hasUnknownValues && item(readyId).escapes.drop?.via == .conductor)
        for escape in escapes {
            for via in vias {
                for enabled in [true, false] {
                    let changed = item(readyId) { escape.set(&$0.escapes, Escape(enabled: enabled, via: via, reason: nil)) }
                    #expect(changed.hasUnknownValues == !escape.listed.contains(via), "\(escape.name) via \(via.rawValue), \(enabled)")
                }
            }
            let none = item(readyId) { escape.set(&$0.escapes, Escape(enabled: true, via: nil, reason: nil)) }
            #expect(!none.hasUnknownValues, "\(escape.name) via nil")
        }
    }

    // MARK: An answer on its way (ruling on Task 21's screen and the device's marks, Task 25b)

    /// The device's own marks stand in place of the answers of an item that would otherwise offer them: an item in
    /// `local.sending` reads the line the flow carries for it, `Sending {key}` for an answer, or, with none, `Sending {key}`
    /// with the key of the app's answer the item names while that answer is on its way (C11.2), and `Sending` while it names
    /// none; an item in `local.queued` reads `Queued: sends when hera answers`, or its review line once its answer waits for
    /// review (M12); one in both is on its way. Neither offers an option or an escape, and the marks of other items change
    /// nothing.
    ///
    /// Ruling on F26 and M11, which reverses Task 25b's M-2 (Task 30b) for `sending` alone: an item the flow has a write on
    /// its way to reads where it is before every other rule, an item that left the stream or changed on screen among them, so
    /// that an item hera holds out of the stream reads `Sending 1`, never its receipt's `· Undo` with no control. A queued item
    /// that left the stream is still `.resolved`, with Next as the primary button (§6.8), one that changed on screen still
    /// `.changed`, and the queued mark still does not hide a bar that offers no answer.
    @Test func anItemOnItsWayShowsWhereItIsInPlaceOfItsAnswers() {
        func local(
            sending: Set<String> = [], queued: Set<String> = [], lines: [String: String] = [:], review: [String: String] = [:]
        ) -> LocalState {
            LocalState(sending: sending, queued: queued, notSent: [:], opened: [], sendingLines: lines, reviewLines: review)
        }
        let queuedLine = AnswerBar.settled(line: "Queued: sends when hera answers")
        #expect(bar(poll(), local: local(queued: [pollId])) == queuedLine)
        #expect(bar(poll(), local: local(sending: [pollId])) == .settled(line: "Sending"))
        #expect(bar(poll(), local: local(sending: [pollId], queued: [pollId])) == .settled(line: "Sending"))
        #expect(bar(poll(), local: local(sending: [yesNoId], queued: [readyId])) == bar(poll()))
        #expect(bar(item(readyId), local: local(queued: [readyId])) == queuedLine)
        #expect(ItemScreen.make(item: poll(), displayedDigest: nil, now: t0, timeZone: tz, size: .standard, local: LocalState())
            == screen(poll()))
        // A sync that shows the app's answer held, or on its way to the owner, has taken the item out of the stream: while the
        // flow has it on its way, it reads `Sending {key}` (M11; it read `.resolved` on the receipt's `· Undo` line before),
        // the key the flow carries first, else the answer's; once the flow settles it, it is resolved, on the receipt's line,
        // with Next as the primary button.
        let held = poll {
            $0.stream = nil
            $0.state = .held
            $0.answer = self.answer(receipt: .held, text: "Answered 1 · ares-pipeline · Undo")
        }
        #expect(bar(held, local: local(sending: [pollId])) == .settled(line: "Sending 1"))
        #expect(bar(held, local: local(sending: [pollId], lines: [pollId: "Sending 3"])) == .settled(line: "Sending 3"))
        #expect(bar(held) == .resolved(line: "Answered 1 · ares-pipeline · Undo"))
        let onItsWay = poll {
            $0.stream = nil
            $0.state = .sending
            $0.answer = self.answer(receipt: .sending, text: "Sending 1")
        }
        #expect(bar(onItsWay, local: local(sending: [pollId])) == .settled(line: "Sending 1"))
        // The ruling on F26: a held item with no answer, as a notice hera holds for a Mark read, reads the write's own line
        // while the flow has it on its way, never `.resolved("")`.
        let notice = item(noticeId) {
            $0.stream = nil
            $0.state = .held
            $0.reason = nil
        }
        #expect(bar(notice, local: local(sending: [noticeId], lines: [noticeId: "Marked read · director"]))
            == .settled(line: "Marked read · director"))
        #expect(bar(notice, local: local(sending: [noticeId])) == .settled(line: "Sending"))
        // A queued item that left the stream meanwhile, answered in the pane, keeps Next as the primary button.
        let gone = poll {
            $0.stream = nil
            $0.reason = Reason(code: "answered_in_pane", text: "Answered in the pane: 2", at: self.time("2026-11-07T22:19:30.000Z"))
        }
        #expect(bar(gone, local: local(queued: [pollId])) == .resolved(line: "Answered in the pane: 2"))
        #expect(bar(gone, local: local(sending: [pollId], queued: [pollId])) == .settled(line: "Sending"))
        // M12: an answer that waits for review reads its review line, and the item stays unanswerable.
        #expect(bar(poll(), local: local(queued: [pollId], review: [pollId: "Answer 1, given 14:02 offline"]))
            == .settled(line: "Answer 1, given 14:02 offline"))
        // An answer that has settled, or one not the app's, names no key: here a question refused while it stays in the
        // stream and answered again, and an answer from Home Assistant.
        let refused = poll {
            $0.state = .refused
            $0.answer = self.answer(receipt: .refused, text: "Not sent")
        }
        #expect(bar(refused, local: local(sending: [pollId])) == .settled(line: "Sending"))
        #expect(bar(poll { $0.answer = self.answer(by: .ha, receipt: .accepted, text: nil) }, local: local(sending: [pollId]))
            == .settled(line: "Sending"))
        // A bar that offers no answer stands under the queued mark: changed on screen, in need of the pane. Under the sending
        // mark every bar reads where the write is (M11; these kept their own bars before): changed on screen, settled
        // uncertain, being re-read, a notice being marked read, and a steward that has not read the app's label.
        #expect(bar(poll(), displayed: zeros, local: local(queued: [pollId])) == .changed)
        #expect(bar(poll(), displayed: zeros, local: local(sending: [pollId])) == .settled(line: "Sending"))
        #expect(bar(item(permissionId), local: local(queued: [permissionId])) == .needsPane(reason: paneLine))
        let uncertain = poll {
            $0.state = .uncertain
            $0.answer = self.answer(receipt: .uncertain, text: "Uncertain: check the session")
        }
        #expect(bar(uncertain, local: local(sending: [pollId])) == .settled(line: "Sending"))
        #expect(bar(poll { $0.marks.rereading = true }, local: local(sending: [pollId])) == .settled(line: "Sending"))
        #expect(bar(item(noticeId), local: local(sending: [noticeId], lines: [noticeId: "Marked read · director"]))
            == .settled(line: "Marked read · director"))
        #expect(bar(item(notReadyId), local: local(sending: [notReadyId])) == .settled(line: "Sending"))
        #expect(Lines.sending(key: "A") == "Sending A" && Lines.sending(key: nil) == "Sending")
        #expect(Lines.sendingOffline(key: "A", givenAt: "14:02") == "Sending A, given 14:02 offline")
    }

    /// M39: while hera cannot be reached, the line above the options says what an answer will do: C11.7's `Offline: sends
    /// within 10 min of reconnecting` for one that may wait in the outbox, routine and not a Positron item's, and C11.1's
    /// `risky_outbox` line for any other. No line shows while hera is heard, with no connection known, or on a bar that offers
    /// no options.
    @Test func theBarSaysWhatAnAnswerDoesWhileHeraCannotBeReached() {
        let offline = ConnectionState.offline(lastSynced: t0), live = ConnectionState.live(lastHeard: t0)
        func line(_ item: Item, _ connection: ConnectionState?, local: LocalState = LocalState()) -> String? {
            ShownScreen.make(item: item, version: nil, now: t0, timeZone: tz, size: .standard, local: local, connection: connection)
                .offlineLine
        }
        #expect(line(poll(), offline) == "Offline: sends within 10 min of reconnecting" && Lines.offlineSends == line(poll(), offline))
        #expect(line(item(readyId), offline) == Lines.offlineSends)
        #expect(line(item(yesNoId), offline) == "Offline: answer it when hera is reachable.")
        #expect(line(poll { $0.positron = true }, offline) == Lines.riskyOutbox)
        #expect(line(poll(), live) == nil && line(poll(), nil) == nil)
        #expect(line(item(noticeId), offline) == nil && line(item(permissionId), offline) == nil)
        #expect(line(poll(), offline, local: LocalState(sending: [pollId])) == nil, "an answer on its way offers no options")
    }

    // MARK: Text kept to the byte

    @Test func theBarCutsADescriptionAtItsFirstLineBreakOfAnyKind() {
        let table: [(description: String, firstLine: String)] = [
            ("one line", "one line"),
            ("a\nb", "a"),
            ("a\r\nb", "a"),
            ("a\rb", "a"),
            ("a\u{0B}b", "a"),
            ("a\u{0C}b", "a"),
            ("a\u{85}b", "a"),
            ("a\u{2028}b", "a"),
            ("a\u{2029}b", "a"),
            ("a  \n  b", "a  "),
            ("\nb", ""),
            ("", ""),
            ("tab\tstays\nx", "tab\tstays"),
            ("e\u{301} \u{1D538}\nz", "e\u{301} \u{1D538}"),
        ]
        for row in table {
            let shown = screen(poll { $0.options?[0].description = row.description })
            #expect(bytes(element(panel(shown.bar)?.buttons, 0)?.detail) == bytes(row.firstLine), "\(row.description.debugDescription)")
            #expect(bytes(element(shown.optionsBlock, 0)?.detail) == bytes(row.description), "\(row.description.debugDescription), whole")
        }
        #expect(panel(bar(item(yesNoId)))?.buttons.map(\.detail) == [nil, nil])
    }

    @Test func theQuestionLabelsAndReasonsKeepTheirBytes() throws {
        let decomposed = "Cafe\u{301}: ship *v2*?"
        let label = "e\u{301} \u{1D538} `x`"
        let reason = "Ne\u{301}eds the pane"
        let item = poll {
            $0.ask = decomposed
            $0.options = [
                self.option("1", label, description: "d\u{301}"), self.option("2", "Two", enabled: false, reason: reason),
            ]
        }
        let stored = try WireCoding.decoder.decode(Item.self, from: WireCoding.encoder.encode(item))
        let shown = screen(stored)
        #expect(bytes(shown.question) == bytes(decomposed) && bytes(shown.question) != bytes("Caf\u{E9}: ship *v2*?"))
        let buttons = panel(shown.bar)?.buttons
        #expect(bytes(element(buttons, 0)?.label) == bytes(label) && bytes(element(buttons, 0)?.detail) == bytes("d\u{301}"))
        #expect(bytes(element(buttons, 1)?.disabledReason) == bytes(reason))
        #expect(bytes(element(shown.optionsBlock, 1)?.disabledReason) == bytes(reason))
    }

    /// The lines the item screen composes itself (appendix A, C1.2, §6.4, §6.8), as the screen shows them.
    @Test func theScreensOwnLinesReadAsTheyAreGiven() {
        #expect(Lines.changedShowNewVersion == "Changed · Show new version")
        #expect(Lines.confirmDrop(qId: "nix-4") == "Confirm: drop nix-4.")
        #expect(Lines.commandClipped == "command clipped")
        #expect(Lines.answerInThePaneHeading == "Answer in the pane")
    }

    /// F4: a chat's pinned panel, collapsed while John writes, keeps a screen's command whole whenever it has one, and the
    /// question whole for a bar that arms, a risky or protected item's; a routine poll keeps its question's line alone.
    @Test func aCollapsedPanelKeepsTheCommandAndAnArmedQuestion() {
        let risky = item(yesNoId)
        let riskyScreen = screen(risky)
        guard case .options(_, _, _, _, _, _, true) = riskyScreen.bar else {
            Issue.record("the fixture's risky yes/no arms its bar")
            return
        }
        #expect(CollapsedPanel.of(riskyScreen, bar: riskyScreen.bar)
                == CollapsedPanel(command: riskyScreen.command, wholeQuestion: true))
        let dialog = item(yesNoId) {
            $0.command = Command(text: "rm -rf build/ && make install", warning: "Deletes build/", clipped: true)
        }
        let dialogScreen = screen(dialog)
        #expect(dialogScreen.command != nil)
        #expect(CollapsedPanel.of(dialogScreen, bar: dialogScreen.bar).command == dialogScreen.command)
        let routine = screen(poll())
        #expect(CollapsedPanel.of(routine, bar: routine.bar) == CollapsedPanel(command: nil, wholeQuestion: false))
        // A routine item whose screen has a command keeps it, though its bar does not arm.
        let commanded = screen(poll { $0.command = Command(text: "make test", warning: nil, clipped: false) })
        #expect(CollapsedPanel.of(commanded, bar: commanded.bar)
                == CollapsedPanel(command: commanded.command, wholeQuestion: false))
        // The bar the panel shows decides the question: a version John took on a changed item reads its own bar.
        #expect(CollapsedPanel.of(riskyScreen, bar: .changed).wholeQuestion == false)
    }

    /// Surprise 3 of the second run on the development gateway, ruling (a): a panel offered less height than it wants,
    /// as one of several over a chat's composer with the keyboard up, scrolls what does not fit, and a Next inside that
    /// region was cut at its edge. A bar that offers Next, one whose answer has settled, one whose question has left the
    /// stream and a notice's, stands under the panel's scrolling region, never in it, so that its Next is drawn whole;
    /// every other bar scrolls with the panel, as its options do from AX3 up (§6.2).
    @Test func aBarThatOffersNextStandsUnderThePanelsScrollingRegion() {
        let chat = EscapeButton(title: "Chat", enabled: true, reason: nil)
        let under: [AnswerBar] = [.settled(line: "Sending 1"), .resolved(line: "Answered 1 · 4 s"), .notice(chat: nil), .notice(chat: chat)]
        #expect(under.map(\.standsUnderTheScroll) == [true, true, true, true])
        let within: [AnswerBar] = [
            .changed, .loading, .needsPane(reason: "Answer in the pane."),
            .stewardNotReady(reason: "not ready", buttons: [], more: nil, style: .stacked),
            .options(buttons: [], moreSheet: nil, reply: nil, chat: chat, more: nil, style: .fullWidth, armed: false),
        ]
        #expect(within.map(\.standsUnderTheScroll) == [false, false, false, false, false])
        #expect(screen(poll()).bar.standsUnderTheScroll == false)
    }

    /// M58: the Context button is offered from AX3 up, and also whenever the window is short, as an iPhone's in landscape, on
    /// an options bar alone.
    @Test func theContextButtonIsOfferedAtAX3AndInAShortWindow() {
        let standard = bar(poll()), large = bar(poll(), size: .accessibility3OrLarger)
        #expect(!standard.offersContext(compactHeight: false) && standard.offersContext(compactHeight: true))
        #expect(large.offersContext(compactHeight: false) && large.offersContext(compactHeight: true))
        for other in [AnswerBar.needsPane(reason: paneLine), .changed, .loading, .notice(chat: nil)] {
            #expect(!other.offersContext(compactHeight: true), "\(other)")
        }
    }
}
