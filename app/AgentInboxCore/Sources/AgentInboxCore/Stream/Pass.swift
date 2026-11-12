import Foundation

/// What John has set aside since he opened an item from the list (§5.7). A pass starts then and ends when he returns to the
/// list, so each pass is a new `Pass()`.
public struct Pass: Equatable, Sendable {
    /// The items John skipped with the ∨ chevron, J or a swipe along the question panel. They stay unread, and `Advance.next`
    /// passes over them for the rest of the pass.
    public private(set) var skipped: Set<String> = []
    /// The items John marked read in the pass. A question marked read leaves the stream while its asker keeps waiting (§4.7),
    /// so the line that ends the pass counts the ones that still do: `Advance.endLine`'s `stillWaiting`, which is the items
    /// here that are not notices and are still `marked_read`.
    public private(set) var markedRead: Set<String> = []

    public init() {}

    /// Passes over `id` for the rest of the pass, and leaves it unread.
    public mutating func skip(_ id: String) {
        skipped.insert(id)
    }

    /// Notes that John marked `id` read in this pass.
    public mutating func noteMarkedRead(_ id: String) {
        markedRead.insert(id)
    }
}

/// Where the item screen goes from the item it shows (§5.7), and the line that ends a pass.
///
/// Membership and every number that comes from `counts` stay the gateway's (C1.1, C2.5): `order` is the stream as it is now,
/// and the functions only choose among its ids.
public enum Advance {
    /// The item the pass shows next: the first id in `order` that John has not skipped in this pass, that is not `excluded`
    /// (a write for it is sending or queued), whose host is not in `unreachable`, and that is not a chat whose turn is the
    /// agent's.
    ///
    /// It always starts from the top of `order`, so a blocking item that arrives during the pass comes next, ahead of the
    /// older items in the rest. An id that `items` lacks, or whose item holds a turn this build does not know, is not passed
    /// over: nothing known about it makes it unreachable or the agent's, and the item screen shows what it cannot answer as
    /// "needs the pane". `nil` when every id is passed over, which ends the pass.
    public static func next(
        order: [String], items: [String: Item], pass: Pass, unreachable: Set<String>, excluded: Set<String>
    ) -> String? {
        order.first { id in
            if pass.skipped.contains(id) || excluded.contains(id) { return false }
            guard let item = items[id] else { return true }
            return !unreachable.contains(item.asker.host) && item.chat?.turn != .agent
        }
    }

    /// The item just before `id` in `order`, which ∧ and K show. Going back takes no pass: it passes over no item, skipped or
    /// not, and changes nothing in the pass. `nil` for the first item, and for an `id` that is not in `order`.
    public static func previous(of id: String, order: [String]) -> String? {
        guard let index = order.firstIndex(of: id), index > 0 else { return nil }
        return order[index - 1]
    }

    /// `{index + 1} of {total}`, `3 of 11`, for the item screen's bar. `index` is the place of `id` in `order`, and `total` is
    /// the gateway's `counts.unread`, not the length of `order`. `nil` for an `id` that is not in `order`.
    public static func position(of id: String, order: [String], total: Int) -> String? {
        guard let index = order.firstIndex(of: id) else { return nil }
        return Lines.position(index + 1, of: total)
    }

    /// The line a pass ends on: `Stream clear · synced {HH:mm:ss}` when `order` is empty, else `End of stream` followed by the
    /// segments that apply, in this order (§5.7, C11.7), joined by ` · `.
    ///
    /// - `{n} chats waiting on agents`: the chats in `order` whose turn is the agent's, apart from those on a host in
    ///   `unreachable`.
    /// - `{n} on {host}`: each host in `unreachable` with items, by host name, with the gateway's count.
    /// - `{n} skipped`: the ids in `order` that John skipped, apart from those counted above. One that has since left the
    ///   stream, or that John went back to and answered, is no longer in `order`.
    /// - `{n} marked read, still waiting`: `stillWaiting`, which the caller counts (see `Pass.markedRead`). A question marked
    ///   read has left the stream, so it is no id of `order`.
    ///
    /// The line accounts for everything left (§5.7), so an id of `order` is counted in at most one of the first three
    /// segments: an item on an unreachable host is in the gateway's number for that host, and a chat the agent holds is not
    /// also skipped. John comes to either by going back with ∧, and skips it with ∨.
    ///
    /// The caller passes `order` without the ids it excludes from `next` (sending or queued), so the stream is clear when
    /// nothing else is left. `syncedAt` is shown as `HH:mm:ss` in `timeZone`. The view adds the Review button.
    public static func endLine(
        order: [String], items: [String: Item], pass: Pass, unreachable: [String: Int], stillWaiting: Int, syncedAt: Date,
        timeZone: TimeZone
    ) -> String {
        if order.isEmpty {
            return Lines.streamClear(timeS: Lines.hms(syncedAt, timeZone))
        }
        let down = Set(unreachable.filter { $0.value > 0 }.keys)
        var chats = 0
        var skipped = 0
        for id in order {
            let item = items[id]
            if let item, down.contains(item.asker.host) { continue }
            if item?.chat?.turn == .agent {
                chats += 1
            } else if pass.skipped.contains(id) {
                skipped += 1
            }
        }
        var segments = [Lines.endOfStream]
        if chats > 0 {
            segments.append(Lines.chatsWaitingOnAgents(chats))
        }
        for (host, count) in unreachable.sorted(by: { $0.key < $1.key }) where count > 0 {
            segments.append(Lines.itemsOnHost(count, host: host))
        }
        if skipped > 0 {
            segments.append(Lines.skipped(skipped))
        }
        if stillWaiting > 0 {
            segments.append(Lines.markedReadStillWaiting(stillWaiting))
        }
        return segments.joined(separator: " · ")
    }
}
