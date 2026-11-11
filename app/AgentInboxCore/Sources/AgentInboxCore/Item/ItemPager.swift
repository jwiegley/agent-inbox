import Foundation

/// Where the item screen's pager stands in a pass (§5.7, §6.5, §6.6, §6.10; review 1 of Task 33): the item it shows, `nil`
/// once the pass has ended; the pass itself, a new one each time John opens an item from the list; the items he answered or
/// marked read on their screens while the flow makes those writes; and the item whose write he undid from the strip, which
/// the pager goes back to.
///
/// The pager walks the stream as `walk(order:items:sending:queued:unreachable:)` gives it: the stream's true order
/// (`StreamModel.orderedIDs`, the held arrivals among them) without the items whose write is on its way or queued. After each
/// move John makes on through the stream it shows `next(in:)`, and it draws `ahead(in:)`, the item after the one shown, ahead
/// of time. A change of the stream can call for a move of the pager's own (`due(in:)`): back to the item whose write John
/// undid, once the stream has it again (§6.6), and, after the pass has ended, on to the item the pass comes to now, one that
/// arrived or that hera refused and returned to the stream among them (§4.7, §6.5). So the line the pass ends on shows only
/// while `Advance.next` has no item to give (`hasEnded(in:)`).
///
/// Each move, John's or the stream's, is asked for with `go(to:forward:byJohn:)`, which says whether it shows at once or
/// waits one update for its direction to be drawn, and never lets the stream's move take the place of John's.
public struct ItemPager: Equatable, Sendable {
    /// The stream as the pass walks it now (§5.7).
    public struct Walk: Equatable, Sendable {
        /// The stream's true order without the `excluded` ids.
        public let order: [String]
        /// The items of the unread stream, by id.
        public let items: [String: Item]
        /// The ids the pass passes over for now: those whose write is sending or queued, and those John has just answered or
        /// marked read on their screens (`leave(_:)`).
        public let excluded: Set<String>
        /// The gateway's count of the items on each unreachable host (`counts.unreachable`), which both `Advance.next` and
        /// `Advance.endLine` take, so that an item the one passes over is counted by the other (carried from Task 19's
        /// review).
        public let unreachable: [String: Int]

        /// The hosts the gateway counts items on as unreachable.
        var down: Set<String> {
            Set(unreachable.filter { $0.value > 0 }.keys)
        }
    }

    /// A move the pager makes on its own when the stream changes.
    public enum Move: Equatable, Sendable {
        /// Back to the item whose write John undid, now that the stream has it again (§6.6).
        case back(String)
        /// On to the item the pass comes to, after it had ended (§5.7).
        case on(String)
    }

    /// A move that waits one update for its direction to be drawn (`go(to:forward:byJohn:)`).
    public struct Waiting: Equatable, Sendable {
        /// Where it goes: an item, `nil` for the end of the pass.
        public let to: String?
        /// Whether John made it, which no move the stream calls for replaces.
        public let byJohn: Bool
    }

    /// What a move asked for comes to (`go(to:forward:byJohn:)`).
    public enum Step: Equatable, Sendable {
        /// The move goes at once, in the direction last drawn: the caller shows its item (`show(_:)`), `nil` for the end.
        case now(String?)
        /// The move waits one update for its direction to be drawn (`waiting`); the caller takes it then (`takeWaiting()`).
        case waits
        /// A move the stream called for while one of John's waits: passed over, so that his is the one shown.
        case passedOver
    }

    /// What John has set aside since he opened the first item (§5.7).
    public private(set) var pass = Pass()
    /// The item shown, `nil` once the pass has ended.
    public private(set) var current: String?
    /// The items John answered or marked read on their screens, out of the walk until the flow has made the write: the flow
    /// marks an item sending only once its call begins.
    private var leaving: Set<String> = []
    /// The item whose write John undid, which the pager goes back to once the stream has it again.
    private var returning: String?
    /// Whether the last move asked for goes on through the stream, rather than back: a screen pushes in from the edge it
    /// comes from.
    public private(set) var forward = true
    /// The move that waits for its direction to be drawn, `nil` while none waits.
    public private(set) var waiting: Waiting?

    /// A pager on a new pass, showing `first`, the item John opened.
    public init(first: String) {
        current = first
    }

    // MARK: The walk

    /// The stream as the pass walks it: `order`, the stream's true order, without the ids in `sending` or `queued` and those
    /// John has just answered or marked read here; `items`, the unread stream's items; and `unreachable`, the gateway's count
    /// of items on each unreachable host.
    public func walk(
        order: [String], items: [Item], sending: Set<String>, queued: Set<String>, unreachable: [String: Int]
    ) -> Walk {
        let excluded = sending.union(queued).union(leaving)
        return Walk(
            order: order.filter { !excluded.contains($0) },
            items: Dictionary(items.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first }),
            excluded: excluded, unreachable: unreachable)
    }

    /// The item the pass comes to now (`Advance.next` with the pass as it stands): once John has set the item shown aside,
    /// or after the pass has ended. `nil` when every item left is passed over.
    public func next(in walk: Walk) -> String? {
        Advance.next(order: walk.order, items: walk.items, pass: pass, unreachable: walk.down, excluded: walk.excluded)
    }

    /// The item drawn ahead of time: the one the pass comes to once the item shown is set aside, found on a copy of the pass
    /// that skips it, since `Advance.next` gives the item shown itself while no item before it is left (carried from Task
    /// 19's review). `nil` once the pass has ended, and when no other item is left.
    public func ahead(in walk: Walk) -> String? {
        guard let current else { return nil }
        var pass = pass
        pass.skip(current)
        return Advance.next(order: walk.order, items: walk.items, pass: pass, unreachable: walk.down, excluded: walk.excluded)
    }

    /// The items whose screens are drawn: the item shown, then the one ahead of it when there is one; none once the pass has
    /// ended.
    public func slots(in walk: Walk) -> [String] {
        guard let current else { return [] }
        guard let ahead = ahead(in: walk) else { return [current] }
        return [current, ahead]
    }

    /// The item ∧ shows: the one before the item shown in the walk's order, which takes no pass (`Advance.previous`); once
    /// the pass has ended, the order's last.
    public func previous(in walk: Walk) -> String? {
        guard let current else { return walk.order.last }
        return Advance.previous(of: current, order: walk.order)
    }

    /// The move the stream now calls for, `nil` for none: back to the item whose write John undid, once the walk has it again
    /// and the pager shows another; else, after the pass has ended, on to the item the pass comes to now.
    public func due(in walk: Walk) -> Move? {
        if let returning, returning != current, walk.order.contains(returning) { return .back(returning) }
        guard current == nil, let next = next(in: walk) else { return nil }
        return .on(next)
    }

    /// Whether the pass has ended and stays so: no item is shown and no move is due, so that the line it ends on can account
    /// for everything left (§5.7).
    public func hasEnded(in walk: Walk) -> Bool {
        current == nil && due(in: walk) == nil
    }

    /// The line the pass ends on while it has ended (`Advance.endLine` over the walk): the askers that still wait are the
    /// questions John marked read in the pass that are not notices and whose stored item (`stored`) is still `marked_read`,
    /// and a clear stream reads the time hera was last heard. `nil` while the pass goes on, and while the order is empty and
    /// hera has never been heard, since the stream is then not known to be clear.
    public func endLine(in walk: Walk, stored: (String) -> Item?, lastHeard: Date?, timeZone: TimeZone) -> String? {
        guard hasEnded(in: walk), !walk.order.isEmpty || lastHeard != nil else { return nil }
        let stillWaiting = pass.markedRead.count { id in
            guard let item = stored(id) else { return false }
            return item.kind != .notice && item.state == .markedRead
        }
        // The time is read only for an empty order, and hera has been heard then.
        return Advance.endLine(
            order: walk.order, items: walk.items, pass: pass, unreachable: walk.unreachable, stillWaiting: stillWaiting,
            syncedAt: lastHeard ?? .distantPast, timeZone: timeZone)
    }

    // MARK: What John does, and the moves

    /// Asks for a move to `id`, `nil` for the end of the pass, on through the stream when `forward`, else back: one John
    /// makes, or with `byJohn` false one the stream calls for (`due(in:)`).
    ///
    /// A move in the direction last drawn, while none waits, goes at once (`.now`). One that turns the direction waits one
    /// update (`.waits`), since a screen leaves the way its last drawing says, and a move asked for while one waits takes its
    /// place, so that the last one asked for is the one shown: a turn reversed within one update keeps the second move. A
    /// move the stream calls for never takes the place of John's (`.passedOver`), and John's ends the wait for an undone item
    /// when he asks for it, not when it is shown, so that the stream's move back to that item cannot follow his (re-review 1
    /// of Task 33; rulings on Task 33's moves, Task 35b).
    public mutating func go(to id: String?, forward: Bool, byJohn: Bool) -> Step {
        if byJohn { returning = nil }
        if !byJohn, waiting?.byJohn == true { return .passedOver }
        guard forward != self.forward || waiting != nil else { return .now(id) }
        waiting = Waiting(to: id, byJohn: byJohn)
        self.forward = forward
        return .waits
    }

    /// The move that waited, now that its direction has been drawn, which the caller shows (`show(_:)`); it waits no more.
    /// `nil` while none waits.
    public mutating func takeWaiting() -> Waiting? {
        defer { waiting = nil }
        return waiting
    }

    /// Shows `id`, `nil` for the end of the pass. Any move ends the wait for an undone item, so that one John moves away from
    /// before it comes back stays where the stream puts it.
    public mutating func show(_ id: String?) {
        current = id
        returning = nil
    }

    /// John answered the item `id`, or marked it read, on its screen: the walk passes over it until the flow has made the
    /// write (`settled(_:)`), since the flow marks it sending only once its call begins (§6.5).
    public mutating func leave(_ id: String) {
        leaving.insert(id)
    }

    /// The flow has made John's write to `id`: the walk takes the item again as the flow's marks and the stream give it, which
    /// bring an item hera refused back into the stream (§4.7).
    public mutating func settled(_ id: String) {
        leaving.remove(id)
    }

    /// ∨, J or a swipe along the panel: the item shown stays unread, skipped for the rest of the pass (§5.7).
    public mutating func skip() {
        guard let current else { return }
        pass.skip(current)
    }

    /// John marked `id` read in the pass: the line the pass ends on counts it while its asker still waits (§4.7, §5.7).
    public mutating func noteMarkedRead(_ id: String) {
        pass.noteMarkedRead(id)
    }

    /// Undo on the strip undid John's write to `id`: the pager goes back to it once the walk has it again (`due(in:)`),
    /// unless he moves first. An item already shown needs no move.
    public mutating func returnTo(_ id: String) {
        guard id != current else { return }
        returning = id
    }
}

/// The item the pager keeps open while a screen opened from it, the pane or a chat, lies over it (§6.12), and what closes it
/// (review 1 of Task 36; ruling on its kept-open item). Under such a screen the item stays open with its clock stopped, so
/// that a look at the pane before an answer leaves one record; it is closed as `left` when the pager stops showing in any
/// other way, and also when the pager goes from the path without showing again, as when a link replaces the path or the
/// back button's menu pops past it, which tells the pager nothing more than its going.
public struct KeptOpen: Equatable, Sendable {
    /// The item kept open under a screen over the pager, `nil` while none is.
    public private(set) var id: String?

    public init() {}

    /// The pager stopped showing, `shown` on screen, under a screen opened from it when `covered`: the item to close as `left`
    /// now, or `nil` while it is kept open, until the pager shows again (`pagerAppeared()`) or goes (`pagerWent()`).
    public mutating func pagerDisappeared(shown: String?, covered: Bool) -> String? {
        if covered {
            id = shown
            return nil
        }
        id = nil
        return shown
    }

    /// The pager shows again: the item kept open is the screen's again, its clock running on.
    public mutating func pagerAppeared() {
        id = nil
    }

    /// The pager went without showing again: the item kept open, to close as `left`, once.
    public mutating func pagerWent() -> String? {
        defer { id = nil }
        return id
    }
}
