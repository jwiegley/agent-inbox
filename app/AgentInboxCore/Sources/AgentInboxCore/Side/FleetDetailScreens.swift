import Foundation

// What a session's detail, a steward's and the iPad's inspector draw of the fleet's model (§10.5 to §10.7, §11; C3.7,
// C1.6): which copy of a session's row, what stands under Doing and whether it is grey, the navigation bar's title, the
// line of a read that failed, the open items a detail lists, and where the header of an item leads. Each is decided
// here, once, and the screens only draw it.

extension FleetModel {
    /// The session `id` as its detail and the inspector draw it: the snapshot's row, and only for a session the snapshot
    /// no longer lists, or while none is held, the copy its detail last served.
    ///
    /// The snapshot's row is the one every fleet view draws, and its `as_of` belongs to the `at` it is judged by
    /// (`FleetRow.make`, `FleetGrey`). The detail's copy is as of the detail's own read, which is made again only every
    /// 30 s, while the snapshot's `at` moves with every frame: judged against that clock, a fresh session of hera's read
    /// grey with `as of {time}` between two reads of its detail (F4 and F10 of the dashboard's whole-branch review). The
    /// copy stands in only where there is no row: an archived session's, beside `Session not listed.`, greys by its own
    /// listing's age, as it should.
    public func shownSession(_ id: String) -> FleetSession? {
        session(id) ?? sessionDetails[id]?.session
    }

    /// The row of the session `id` as its detail's head and the inspector draw it (`shownSession(_:)`, `FleetRow`), at
    /// `now` by the device's clock: its word, its reason, its age and its grey, without the on-screen read's line, since
    /// a detail shows what the session does under a heading of its own. `nil` for a session neither the snapshot nor a
    /// detail holds, and while no snapshot is held to count an age from.
    public func detailRow(of id: String, now: Date, timeZone: TimeZone) -> FleetRow? {
        guard let session = shownSession(id), let clock = clock(now: now) else { return nil }
        return FleetRow.make(
            session: session, host: host(session.host), read: nil, readAt: nil, clock: clock, timeZone: timeZone)
    }

    /// What the last response of the session `id` is as of, while it is grey at `now` by the device's clock
    /// (`lastResponseIsGrey(_:now:)`): the time of the read its text comes from, the detail's `as_of`, and where the
    /// reply gave none, that reply's own `at`. The detail and the inspector read `as of {time}` from it over the text,
    /// so that no colour says alone that the text is old (§15). `nil` while the last response is not grey, and for a
    /// session with no detail held.
    public func lastResponseAsOf(_ id: String, now: Date) -> WireTime? {
        guard let detail = sessionDetails[id], lastResponseIsGrey(id, now: now) else { return nil }
        return detail.asOf ?? detail.at
    }

    /// What the detail of the session `id` shows under Doing, at `now` by the device's clock: the doing line its own
    /// read served, whatever its kind (C3.7); `nil` for a session with no detail held, and while that names no work.
    ///
    /// The text is the detail's and its colour the row's, which is as of the host's listing (`detailRow`): grey as the
    /// row is, under the row's own `as of` in the head. And the model keeps a detail while its reads are refused or
    /// time out and after its view has gone, under a snapshot that is read on: once the detail's reply is more than
    /// 90 s behind the held snapshot's `at` (`FleetGrey.heldIsGrey`, the rule of a row's last line and of the last
    /// response), the text is grey too, with its own `as of {time}` from that reply's `at`, so that a doing line of
    /// any age is never drawn as what the session does now, and no colour says it alone (§15; G6 of the fix wave's
    /// re-review).
    public func detailDoing(of id: String, now: Date, timeZone: TimeZone) -> DetailDoing? {
        guard let detail = sessionDetails[id], let doing = detail.doing else { return nil }
        let rowGrey = detailRow(of: id, now: now, timeZone: timeZone)?.grey ?? false
        let held = snapshot.map { FleetGrey.heldIsGrey(readAt: detail.at, at: $0.at) } ?? false
        return DetailDoing(
            text: doing, grey: rowGrey || held, asOf: held ? Lines.asOf(Lines.hm(detail.at.date, timeZone)) : nil)
    }

    /// The Conductor of the steward `name` as its detail draws it: the snapshot's, else the copy its detail last served.
    public func shownConductor(_ name: String) -> Conductor? {
        conductor(name) ?? stewardDetails[name]?.conductor
    }

    /// The navigation bar's title of the fleet's screen `what` in `fleet`, the app's model, `nil` without a pairing.
    ///
    /// iPadOS hands a scene's title to the system (C1.6), so a detail's is `Positron item` for a Positron session, and
    /// until the fleet has said which the session is: with no model, while no snapshot is held, as before the first
    /// read and after every purge, and for a session neither the snapshot nor a detail holds. Else it is the name: a
    /// session's title, or its id when it has none, as its row's is (`FleetRow`); and a steward's own name, unless the
    /// session its Conductor names is a Positron one. The Fleet's own and a topic's name no session.
    public static func detailTitle(of what: FleetShown, in fleet: FleetModel?) -> String {
        switch what {
        case .fleet:
            return Lines.fleet
        case .topic(let channel):
            return Lines.plus(channel)
        case .session(let id):
            guard let session = fleet?.shownSession(id), !session.positron else { return Lines.positronItem }
            return session.title ?? session.id
        case .steward(let name):
            guard let fleet, fleet.snapshot != nil else { return Lines.positronItem }
            let session = fleet.shownConductor(name)?.sessionId.flatMap { fleet.session($0) }
            return session?.positron == true ? Lines.positronItem : name
        }
    }

    /// The line the detail `what` shows over its sections: why its own last read failed (`detailLines`), hera's reason
    /// or the offline line as it stands; and, while no snapshot is held, as after a purge, why the snapshot's read
    /// failed (`line`), since no detail is read without one. With a snapshot held the Fleet's line is the Fleet's own:
    /// a chat that could not be opened from another screen is no detail's.
    public func shownLine(of what: FleetShown) -> String? {
        detailLines[what] ?? (snapshot == nil ? line : nil)
    }

    /// The ids of the open items the detail `what` lists (C3.7): a session's `open_items` and a steward's
    /// `open_questions`, as the held snapshot lists them.
    ///
    /// `nil` while the model cannot say: no snapshot is held, as from every purge until the fleet is read again. A
    /// detail then keeps the panels it drew (`DetailPanels.ids(held:listed:)`), so that a sheet open on one of them
    /// stays. With a snapshot held it is the list: an empty one for a row that lists none, and for a session or a
    /// steward the snapshot no longer lists, whose panels then go, though its detail's last copy may still be drawn
    /// beside `Session not listed.`; and for the Fleet and a topic, which have none.
    public func openItems(of what: FleetShown) -> [String]? {
        guard snapshot != nil else { return nil }
        switch what {
        case .session(let id): return session(id)?.openItems ?? []
        case .steward(let name): return conductor(name)?.steward?.openQuestions ?? []
        case .fleet, .topic: return []
        }
    }

    /// Where the header of `item` leads (§10.7): an item whose `asker.steward` names a Conductor of the fleet's leads to
    /// that steward's detail, whether or not the steward has a session, and any other item to the detail of its
    /// `asker.sessionId`'s session; `nil` for an item that names neither. And `nil` while the snapshot serves no
    /// sessions, an older gateway's and none held: only a fleet that serves them has a detail to show (C3.7).
    public func detail(askedBy item: Item) -> FleetShown? {
        guard servesSessions else { return nil }
        if let steward = item.asker.steward, conductor(steward) != nil {
            return .steward(steward)
        }
        return item.asker.sessionId.map(FleetShown.session)
    }
}

/// What a session's detail shows under Doing (§10.6; `FleetModel.detailDoing(of:now:timeZone:)`).
public struct DetailDoing: Equatable, Sendable {
    /// The doing line as the detail's read served it.
    public let text: String
    /// The text is grey: as the session's row is, or because the detail's reply is more than 90 s behind the snapshot.
    public let grey: Bool
    /// `as of {time}`, from the detail's reply, while that reply's age greys the text; `nil` while the text is not
    /// grey, and while it is grey only as its row is, whose own `as of` stands in the detail's head.
    public let asOf: String?

    public init(text: String, grey: Bool, asOf: String?) {
        self.text = text
        self.grey = grey
        self.asOf = asOf
    }
}

/// The open items a session's detail and a steward's draw as panels (§10.5, §10.6), each on the item screen's pinned
/// panel with its answer bar (the rulings on F5 and F6 of the dashboard's whole-branch review).
public enum DetailPanels {
    /// The ids a detail reads its panels' items by: `listed`, what the fleet's model says the detail lists
    /// (`FleetModel.openItems(of:)`), and while the model cannot say, `nil`, the ids `held` that the detail drew last.
    ///
    /// Every purge of Positron text empties the model, and the detail under it goes blank until it is read again
    /// (C1.6, §13.13). The ids are of stored items and carry no word of the fleet's, so the detail keeps them across
    /// that moment: its panels stay, and with them a Reply sheet open on a personal item, with what John had typed
    /// (`InboxApp.sheetClosesAtPurge(on:)` closes a Positron item's alone). A list the model does give, an empty one
    /// too, replaces them.
    public static func ids(held: [String], listed: [String]?) -> [String] {
        listed ?? held
    }

    /// Which of the stored `items` a detail's open items name are drawn as panels: every one but a `chat:` item.
    ///
    /// hera lists every open item of a session (C3.7 `open_items`), a notice and an unread chat among them. The
    /// session's chat, `chat:{session_id}`, is no question to answer on a bar: it is the chat the Chat at the detail's
    /// foot opens, and is left to it, as a chat's own screen pins none (`ChatModel.pinnedItems`). A notice is drawn,
    /// since its detail is where its header leads (§10.7), and so is a page that reads as a chat, whose panel's Chat
    /// opens it.
    public static func drawn(_ items: [Item]) -> [Item] {
        items.filter { !$0.id.hasPrefix("chat:") }
    }

    /// What Next does on a pinned panel's bar.
    public enum Next: Equatable, Sendable {
        /// A notice's Next marks it read (§8.3), a write through the flow like any other, with its line and Undo on
        /// the strip.
        case markRead
        /// The host's own Next: a chat's goes on (§6.8).
        case hosts
    }

    /// What Next does on `bar`, pinned on a detail, `onDetail`, or above a chat's composer; `nil` for a bar that
    /// offers no Next there.
    ///
    /// A notice's Next marks it read wherever it is drawn. A bar whose answer has settled, or whose item has left the
    /// stream, offers Next as the way on in a pass (§6.8): a chat has one, its own; a detail has none, since nothing
    /// follows the panel there, so its bar shows the line alone and no button that would do nothing. Above a chat's
    /// composer while John writes, the panels `collapsed`, a question that has left the stream, `leftTheStream`, has no
    /// Next of its own either: it is its line and its state alone, and the Next under the composer is the same one
    /// (the ruling on surprise 3 of the second run on the development gateway); it has its Next again once he stops
    /// writing. A bar that has settled on a question still in the stream keeps its Next. Every other bar has no Next.
    public static func next(on bar: AnswerBar, onDetail: Bool, leftTheStream: Bool = false, collapsed: Bool = false) -> Next? {
        switch bar {
        case .notice: .markRead
        case .settled, .resolved: onDetail || (collapsed && leftTheStream) ? nil : .hosts
        default: nil
        }
    }
}
