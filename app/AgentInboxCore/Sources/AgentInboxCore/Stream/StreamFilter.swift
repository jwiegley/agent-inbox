/// A filter on the stream (§5.5): by kind, host, group, steward or topic, or to risky items. A part that is empty or `nil`
/// does not narrow, and an item must match every part that is set.
///
/// A filter changes which rows show and nothing that is counted: the title, the run headers and the badge come from the
/// gateway's `counts` whatever it hides, and `StreamModel.filterBar` says how many rows it hides.
public struct StreamFilter: Equatable, Sendable {
    /// The kinds to show; empty shows every kind.
    public var kinds: Set<ItemKind>
    /// The asker's host.
    public var host: String?
    /// The asker's agent-deck group.
    public var group: String?
    /// The asker's steward.
    public var steward: String?
    /// The asker's topic: the steward's channel, without its `+`.
    public var topic: String?
    /// Only the items the row marks `!`: those whose `risk.level` is not routine, a level this build does not know
    /// included.
    public var riskyOnly: Bool

    public init(kinds: Set<ItemKind>, host: String?, group: String?, steward: String?, topic: String?, riskyOnly: Bool) {
        self.kinds = kinds
        self.host = host
        self.group = group
        self.steward = steward
        self.topic = topic
        self.riskyOnly = riskyOnly
    }

    public func matches(_ item: Item) -> Bool {
        if !kinds.isEmpty && !kinds.contains(item.kind) { return false }
        if let host, item.asker.host != host { return false }
        if let group, item.asker.group != group { return false }
        if let steward, item.asker.steward != steward { return false }
        if let topic, item.asker.topic != topic { return false }
        if riskyOnly && item.risk.level == .routine { return false }
        return true
    }

    /// What the filter bar names: the parts that are set, joined with `, `. The kinds come first as their labels, `POLL`,
    /// `YES/NO`, `CHAT` and `NOTICE` in that order, then any kind this build does not know, uppercased; then the host, the
    /// group, the steward, `+<topic>` and `risky`.
    public var label: String {
        var parts = Self.knownKinds.filter(kinds.contains).map(Lines.kindTag)
        parts += kinds.filter { !$0.isKnown }.map(Lines.kindTag).sorted()
        parts += [host, group, steward, topic.map(Lines.topicFilterWord)].compactMap { $0 }
        if riskyOnly { parts.append(Lines.riskyFilterWord) }
        return parts.joined(separator: ", ")
    }

    /// The kinds this build knows, in the order the filter bar names them, each by its tag (`Lines.kindTag`).
    private static let knownKinds: [ItemKind] = [.poll, .yesno, .chat, .notice]
}
