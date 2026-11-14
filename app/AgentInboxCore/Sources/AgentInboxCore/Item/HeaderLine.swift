import Foundation

/// The lines that head the item screen's scrolling text (§6.2): who asks and how long ago, what the item waits for, and the
/// word its context adds to its risk.
public struct HeaderLine: Equatable, Sendable {
    /// The kind, with a `!` when the item's risk is not routine, then the asker, the host, the age and the short id:
    /// `POLL · ares-pipeline · hera · 11m · q-2b3b5c`, and `YES/NO ! · ingest-worker-2 · andoria-08 · 6m · q-4a5b6c`.
    public let first: String
    /// What the item is waiting for, from the dashboard's vocabulary (§6.2): `Waiting at a menu for 11 min · Claude ·
    /// my-sessions`. Empty for a source that has no such line.
    public let status: String
    /// `Context mentions push` when the item's action word was found only in its context (§4.6), else `nil`.
    public let contextMark: String?

    public init(first: String, status: String, contextMark: String?) {
        self.first = first
        self.status = status
        self.contextMark = contextMark
    }
}

public enum HeaderLines {
    /// The header of `item` as of `now`. `timeZone` is the zone of the clock time `since {HH:mm}` shows.
    ///
    /// `first` takes the kind's tag, the `!` and the title from the item's row (`RowPresentation.make`, with none of the
    /// device's marks), so a kind this build does not know, a Positron item whose text is withheld (`Positron item`) and a
    /// notice of the gateway's own, which has no title (`gateway`), read here as they read there. Every string is as the
    /// gateway sent it (C0.4).
    ///
    /// `status` is by `source`, its segments joined by ` · `. At a dialog of the session's, a `menu`, `review`, `goal-draft`,
    /// `prose-yesno` or `permission` item reads `Waiting at a {menu | review | goal draft | prompt | permission dialog} for
    /// {age}`, and a `declared` item, a poll its session asked in prose, reads as a `prose-yesno` one does, `Waiting at a
    /// prompt for {age}` (C8.12); then come the tool (`Claude`, `Codex` or `Pi`) and the group, each when the asker has one.
    /// A `steward` item reads `Q {q-id}`, then `blocks {n} items` when it blocks any. A `discussion` or `conductor` item,
    /// and a `page` that is a chat, reads `Waiting for you for {age}`; a `page` that is a notice, and a `pipeline` item,
    /// `since {HH:mm}`. Every other source has no status line.
    public static func make(item: Item, now: Date, timeZone: TimeZone) -> HeaderLine {
        let row = RowPresentation.make(item: item, local: noMarks, now: now, timeZone: timeZone)
        let first = Lines.headerFirstLine(
            kindTag: row.kindLabel, bang: row.bang, title: row.title, host: item.asker.host,
            age: Ages.short(since: item.since, now: now), shortId: Ids.shortId(item.id))
        return HeaderLine(
            first: first, status: status(of: item, now: now, timeZone: timeZone).joined(separator: " · "),
            contextMark: nonEmpty(item.risk.contextWord).map(Lines.contextMentions))
    }

    /// The device marks `RowPresentation` takes, none of which the header shows.
    private static let noMarks = LocalState(sending: [], queued: [], notSent: [:], opened: [])

    private static func status(of item: Item, now: Date, timeZone: TimeZone) -> [String] {
        let age = Ages.long(since: item.since, now: now)
        func atDialog(_ place: String) -> [String] {
            var segments = [Lines.waitingAt(place, for: age)]
            if let tool = nonEmpty(item.asker.tool) { segments.append(Lines.toolName(tool)) }
            if let group = nonEmpty(item.asker.group) { segments.append(group) }
            return segments
        }
        func since() -> [String] {
            [Lines.since(Lines.hm(item.since.date, timeZone))]
        }

        switch item.source {
        case .menu: return atDialog("menu")
        case .review: return atDialog("review")
        case .goalDraft: return atDialog("goal draft")
        case .proseYesno: return atDialog("prompt")
        case .declared: return atDialog("prompt")
        case .permission: return atDialog("permission dialog")
        case .steward:
            // The q-id is in the id too (`stq:<steward>:<q-id>`), for an item whose `native` lacks it.
            var segments = [Lines.stewardQuestion(item.native.qId ?? Ids.shortId(item.id))]
            if let blocks = item.blocking.blocks, blocks > 0 { segments.append(Lines.blocksItems(blocks)) }
            return segments
        case .discussion, .conductor: return [Lines.waitingForYou(for: age)]
        case .page:
            if item.kind == .chat { return [Lines.waitingForYou(for: age)] }
            return item.kind == .notice ? since() : []
        case .pipeline: return since()
        default: return []
        }
    }

    /// `value` unless it is `nil` or empty: an asker with no group sends `null`, and an empty one would leave a bare ` · `.
    private static func nonEmpty(_ value: String?) -> String? {
        value.flatMap { $0.isEmpty ? nil : $0 }
    }
}
