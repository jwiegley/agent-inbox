import Foundation

/// What the item screen's pager keeps of the items it draws (§6.8, §13.13, C1.6; rulings carried to Task 33, review 1 of Task
/// 33): the whole copy `InboxApp.whole` gave of each, in memory only, and the version of each that the screen has shown.
///
/// The pager loads whole each item it draws that `needsWhole(_:stored:)`, while the app is in front, hands what came to
/// `took(_:for:live:)`, then lets go of the copies of the items it no longer draws (`keep(only:)`). The screen shows
/// `shown(_:stored:)`, notes each version it shows (`show(_:)`) and keeps showing `version(of:)`: a later version whose
/// display digest differs leaves the screen on the one John read, the bar reading `Changed · Show new version`, until he takes
/// it (`takeNewVersion(_:)`). When the app leaves the front, the copies go, and with them every Positron text kept
/// (`leftFront()`).
public struct ItemCopies: Equatable, Sendable {
    /// The whole copies, by id.
    private var copies: [String: Item] = [:]
    /// The ids whose copy came while hera was not heard, fetched again once it is.
    private var stale: Set<String> = []
    /// The version of each item the screen has shown, by id.
    private var versions: [String: Item] = [:]

    public init() {}

    /// The item `id` as the screen shows it: the newer of `stored`, the store's snapshot, and the whole copy
    /// (`PositronMerge.display`), so that a copy older than the snapshot is never shown for it; the copy alone when the store
    /// holds none; `nil` when there is neither.
    public func shown(_ id: String, stored: Item?) -> Item? {
        guard let stored else { return copies[id] }
        return PositronMerge.display(stored, cached: copies[id])
    }

    /// Whether `id` is to be loaded whole: it has no copy, or its copy came while hera was not heard, or is still withheld,
    /// its Positron text not yet come, or is older than `stored`, the snapshot the store holds, since only a whole fetch brings
    /// the context and a Positron item's text for the snapshot's `rev` (rulings carried to Task 33).
    public func needsWhole(_ id: String, stored: Item?) -> Bool {
        guard let copy = copies[id] else { return true }
        if stale.contains(id) || copy.withheld { return true }
        guard let stored else { return false }
        return stored.rev > copy.rev
    }

    /// Takes what a whole fetch of `id` gave: `copy`, or `nil` when none came, which leaves the copy held as it is. `live` says
    /// whether hera was heard as it came; a copy that came while it was not is loaded again once it is.
    public mutating func took(_ copy: Item?, for id: String, live: Bool) {
        if let copy { copies[id] = copy }
        if live {
            stale.remove(id)
        } else {
            stale.insert(id)
        }
    }

    /// Lets go of the copy of each item but those of `ids`, the items drawn, and of the version of each shown, so that an
    /// item drawn again later, as a question pinned again, opens on the version it has then, never frozen on one John read
    /// before (ruling on Task 34's copies, Task 35b).
    public mutating func keep(only ids: [String]) {
        let kept = Set(ids)
        copies = copies.filter { kept.contains($0.key) }
        stale.formIntersection(kept)
        versions = versions.filter { kept.contains($0.key) }
    }

    /// The version of `id` the screen shows, `nil` before it has shown one.
    public func version(of id: String) -> Item? {
        versions[id]
    }

    /// Notes that the screen shows `item`: its first version, and each later one whose display digest is the same, so that a
    /// version whose digest differs leaves the screen on the one John read until he takes it (§6.8, CC-12).
    public mutating func show(_ item: Item) {
        if let shown = versions[item.id], shown.displayDigest != item.displayDigest { return }
        versions[item.id] = item
    }

    /// John took the version `item` changed to, under `Changed · Show new version` (§6.8).
    public mutating func takeNewVersion(_ item: Item) {
        versions[item.id] = item
    }

    /// The app left the front (C1.6, §13.13): every copy goes, and each Positron version kept becomes its withheld form, which
    /// keeps its display digest, so that a version shown stays frozen or not as it was.
    public mutating func leftFront() {
        copies = [:]
        stale = []
        versions = versions.mapValues { $0.positron ? $0.withheldForm() : $0 }
    }
}
