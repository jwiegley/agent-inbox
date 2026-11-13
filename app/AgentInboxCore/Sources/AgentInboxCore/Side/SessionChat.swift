import Foundation

/// Opens the chat with any session of hera's catalog (§7.8, C3.4; ruling 1 of 2026-11-12): the conductors' list and an item's
/// ⋯ menu open it alike.
public enum SessionChat {
    /// Asks hera for the chat of `session` (`POST /v1/chats` with the session alone, not held, C3.4) and returns its `chat_id`
    /// with no line; or `nil` with hera's `error.reason` as it stands for a refusal, such as `chat_unavailable` for a session
    /// the catalog does not list; or `nil` with `offlineLine()` when no answer came that could be read (M13). The call types
    /// nothing and answers `created: false` for a chat that exists, so that repeating it costs nothing.
    @MainActor
    public static func open(
        session: String, client: GatewayClient, offlineLine: @MainActor () -> String
    ) async -> (chatId: String?, line: String?) {
        do {
            return (try await client.call(.openChat(session: session)).chatId, nil)
        } catch let GatewayError.refused(_, refusal) {
            return (nil, refusal.error.reason)
        } catch {
            return (nil, offlineLine())
        }
    }
}
