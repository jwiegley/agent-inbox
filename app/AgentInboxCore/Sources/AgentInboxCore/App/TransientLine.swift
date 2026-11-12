import Foundation
import Observation

/// A line shown for 2 s on the screen that asked for it (§6.9): hera's refusal of a chat, as it stands, or the offline line. The
/// stream, the item screens and the history each show one under their strip, and each shows it as this does: a line replaces
/// the one on show, and when its 2 s are up it takes the line off if that is still the line it showed, so that an earlier
/// line's timer does not cut a later one short.
@MainActor @Observable
public final class TransientLine {
    /// The line on show, `nil` when there is none.
    public private(set) var text: String?

    /// How long a line stays.
    public static let shownFor: Duration = .seconds(2)

    public init() {}

    /// Shows `line` for 2 s, timed on `sleep` (`InboxApp.sleep`). The task that takes it off ends when its time is up; a screen
    /// has no use for it.
    @discardableResult
    public func show(_ line: String, sleep: @escaping @Sendable (Duration) async throws -> Void) -> Task<Void, Never> {
        text = line
        return Task {
            try? await sleep(Self.shownFor)
            if text == line { text = nil }
        }
    }
}
