import Foundation

/// The session the iPad's inspector asks hera for (§11): the one its selection has rested on for 1 s. J and K over the
/// stream move the selection through one session after another, and a detail asked for at each would spend hera's
/// budget for the details on sessions John never stopped at, and its 429s would then hold the detail he does stop on.
///
/// The inspector runs `rest(on:sleep:)` in a task of the selected session's, which is cancelled as the selection moves
/// on: a session passed over within the second is never rested on, and so never asked for. It holds a session's id
/// alone.
@MainActor @Observable
public final class InspectorRest {
    /// How long the selection rests on a session before the inspector asks for its detail.
    public static let restsFor: Duration = .seconds(1)

    /// The session the selection has rested on, by its id; `nil` until it has rested on one, and from the moment it
    /// moves to another session or to none.
    public private(set) var rested: String?

    public init() {}

    /// The selection is on the session `id`, `nil` for an item no session asks and for no selection. A selection
    /// already rested on stays so, and waits for nothing. Else nothing is rested on until `sleep` has waited out
    /// `restsFor`; a task cancelled meanwhile, as the selection's is when it moves on, rests on nothing.
    public func rest(on id: String?, sleep: @Sendable (Duration) async throws -> Void) async {
        guard rested != id else { return }
        rested = nil
        guard let id else { return }
        do {
            try await sleep(Self.restsFor)
        } catch {
            return
        }
        guard !Task.isCancelled else { return }
        rested = id
    }

    /// The session whose detail the inspector shows and asks for: `selected`, the selected item's session, once the
    /// selection has rested on it; `nil` until then, and for none.
    public func detailed(selected: String?) -> String? {
        selected.flatMap { rested == $0 ? $0 : nil }
    }
}
