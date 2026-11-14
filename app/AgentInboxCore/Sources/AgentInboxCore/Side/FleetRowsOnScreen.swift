import Foundation

/// Which of a Fleet view's session rows are on screen, and what the view tells the model of them (C3.7's on-screen
/// read; `FleetModel.rowsShown(_:by:)`): the rows on screen, in the table's order, and none while the screen itself is
/// not shown or its window may not show Positron text.
///
/// A session's row is another view when it moves between the table's sections, from its host's to Needs you as it
/// comes to need John, or into the sorted run: the new row can come on screen before the old one goes, or after. So
/// each row on screen is counted, and a session is on screen until the last of its rows has gone, as the stream's rows
/// are counted (`PositronRowFetch`). The table's order is kept here too, so that whichever of a row's coming, a row's
/// going and the table's new order is heard last, what is told is the current order of the current rows.
///
/// It holds ids alone, never a session's words.
public struct FleetRowsOnScreen: Equatable, Sendable {
    /// How many rows on screen draw each session.
    private var appearances: [String: Int] = [:]
    /// The sessions the table draws a row of its own for, in the table's order, as last drawn
    /// (`FleetSections.sessionsDrawn(_:)`).
    public var order: [String] = []
    /// Whether the Fleet's screen itself is shown: not under a screen pushed over it, and not once it has gone.
    public var shown = false
    /// Whether the screen's window may show Positron text (`InboxApp.showsPositronText(at:)`): a Fleet in a window
    /// that is covered, in the background or idle, is on nobody's screen (§10.7).
    public var windowShowsText = true

    public init() {}

    /// A row of the session `id` came on screen.
    public mutating func appeared(_ id: String) {
        appearances[id, default: 0] += 1
    }

    /// A row of the session `id` went off screen. One of a session with no row on screen changes nothing.
    public mutating func disappeared(_ id: String) {
        guard let count = appearances[id] else { return }
        appearances[id] = count > 1 ? count - 1 : nil
    }

    /// The sessions to tell the model: those with a row on screen, in the table's order; none while the screen is not
    /// shown or its window may not show Positron text.
    public var told: [String] {
        guard shown, windowShowsText else { return [] }
        return order.filter { appearances[$0] != nil }
    }
}
