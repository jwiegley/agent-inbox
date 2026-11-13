import Foundation

/// One thing a row offers: on a swipe, in the long-press menu and as a VoiceOver custom action (§5.6, §15).
public enum RowAction: Equatable, Sendable {
    /// An option of the item, answered from the row. `title` is what the swipe button shows and `label` the option's own
    /// words.
    case answer(key: String, title: String, label: String, recommended: Bool)
    /// More options than the swipe shows: opens the item.
    case more
    /// Opens the item. It is all the leading edge offers for a risky or protected item, or one that a swipe cannot answer.
    case open
    case read
    /// A chat's Read: closes it until the agent writes again.
    case doneForNow
    case chat
    case openPane
    case notAQuestion
    case copyId

    /// The action's name for VoiceOver (§15): `Answer 1: File (2) only, recommended`, `Mark read`, `Copy id`.
    public var accessibilityName: String {
        switch self {
        case .answer(let key, _, let label, let recommended):
            Lines.answerAction(key: key, label: label, recommended: recommended)
        case .more: Lines.moreOptions
        case .open: Lines.openAction
        case .read: Lines.markReadAction
        case .doneForNow: Lines.doneForNowAction
        case .chat: Lines.chatAction
        case .openPane: Lines.openPaneAction
        case .notAQuestion: Lines.notAQuestionAction
        case .copyId: Lines.copyIdAction
        }
    }
}

/// What a row offers without opening its item (§5.6): the swipe from each edge, whether that swipe may be taken to its end,
/// and the long-press menu.
///
/// A full swipe commits the first action on its edge. It is never offered for an item that is risky or protected, that needs
/// the pane, that holds a value this build does not know, or whose text the device cannot yet bind an answer to (a Positron
/// item before its text is fetched), so a swipe cannot answer, or close, what John has not read. Nor is it, or any answer,
/// offered for an item whose answer is already on its way, sending or queued: a second answer for it is refused; nor for an
/// item in an unreachable host's group, which hera would refuse with `host_unreachable` (UX-8; M7).
public struct RowActions: Equatable, Sendable {
    /// The swipe from the leading edge: the item's answers, or only `Open`.
    public let leading: [RowAction]
    public let leadingFullSwipe: Bool
    /// The swipe from the trailing edge: Read (Done for now on a chat), then Chat where it opens a chat without a hold
    /// (`EscapeAction.openChat`, `.ownChat`).
    public let trailing: [RowAction]
    public let trailingFullSwipe: Bool
    /// The long-press menu: both swipes' actions, then Open pane, Not a question and Copy id, where they apply.
    public let menu: [RowAction]

    public init(
        leading: [RowAction], leadingFullSwipe: Bool, trailing: [RowAction], trailingFullSwipe: Bool, menu: [RowAction]
    ) {
        self.leading = leading
        self.leadingFullSwipe = leadingFullSwipe
        self.trailing = trailing
        self.trailingFullSwipe = trailingFullSwipe
        self.menu = menu
    }

    /// The actions of `item`'s row, given the device's own marks in `local`. `fullSwipeEnabled` is the setting §5.6's 2% rule
    /// turns off: it governs the leading full swipe, which answers, and not the trailing one, which only marks a notice read or
    /// a chat done. `hostUnreachable` is set for a row drawn in its unreachable host's group (`StreamRow.unreachable`): its
    /// leading edge offers Open only, and neither edge a full swipe (M7).
    public static func make(
        item: Item, local: LocalState, fullSwipeEnabled: Bool, hostUnreachable: Bool = false
    ) -> RowActions {
        // Whether the row may answer the item, or close it by a full swipe (§5.6): the device holds all it needs to act, the
        // gateway classes the item as routine, no answer to it is sending or queued, and its host is not unreachable. The
        // check for values this build does not know comes first, as on every path to an answer. A risky or protected item is
        // opened to be answered.
        let onItsWay = local.sending.contains(item.id) || local.queued.contains(item.id)
        let mayAct = item.deviceCanAct && item.risk.level == .routine && !onItsWay && !hostUnreachable

        var leading: [RowAction] = [.open]
        var leadingFullSwipe = false
        if mayAct && item.hasAnswerableQuestion {
            var options = (item.options ?? []).filter(\.enabled)
            // Only the full swipe commits the recommended option, so only then does it go first; the producer's order is kept
            // for everything else.
            if fullSwipeEnabled, let recommended = options.firstIndex(where: \.recommended) {
                options.insert(options.remove(at: recommended), at: 0)
                leadingFullSwipe = true
            }
            leading = options.prefix(3).enumerated().map { place, option in
                let label = option.label ?? option.key
                let title = leadingFullSwipe && place == 0 ? Lines.fullSwipeTitle(key: option.key, label: label) : option.key
                return .answer(key: option.key, title: title, label: label, recommended: option.recommended)
            }
            if options.count > 3 { leading.append(.more) }
        }

        var trailing: [RowAction] = [item.isChatId ? .doneForNow : .read]
        // Chat only where it types nothing into the session's form: a held Chat types into a menu or a dialog, so it goes from
        // the item screen, where the form is shown whole (§6.7).
        let chat = EscapeAction.chat(for: item)
        if chat == .openChat || chat == .ownChat { trailing.append(.chat) }
        let closesOnFullSwipe = item.kind == .notice || (item.isChatId && item.ask == nil)
        let trailingFullSwipe = mayAct && closesOnFullSwipe

        var menu = leading + trailing
        if PaneSession(of: item) != nil { menu.append(.openPane) }
        if item.kind != .notice { menu.append(.notAQuestion) }
        menu.append(.copyId)

        return RowActions(
            leading: leading, leadingFullSwipe: leadingFullSwipe, trailing: trailing, trailingFullSwipe: trailingFullSwipe,
            menu: menu)
    }
}

extension Item {
    /// Whether the item is a question a swipe could answer, apart from what the device holds and how risky it is: a poll or
    /// yes/no that is open, or refused while it is still in the stream; that is not being re-read; and that has an enabled
    /// option. A steward that has not read S2 and S3 disables every option, so a swipe never answers its items (§6.4, C1.7).
    fileprivate var hasAnswerableQuestion: Bool {
        guard kind == .poll || kind == .yesno else { return false }
        guard state == .open || (state == .refused && stream != nil) else { return false }
        return !marks.rereading && (options ?? []).contains(where: \.enabled)
    }
}
