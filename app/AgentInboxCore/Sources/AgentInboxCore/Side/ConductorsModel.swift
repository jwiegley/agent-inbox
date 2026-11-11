import Foundation
import Observation

/// The conductors John can chat with from the app: the director and the stewards (§7.8, CC-22). The fleet lists them, and a tap
/// on one opens its chat.
@MainActor @Observable
public final class ConductorsModel {
    /// The conductors as hera's fleet last listed them, in its order. A load that fails leaves the list as it was.
    public private(set) var conductors: [Conductor] = []
    /// Why the last load or the last chat that was opened failed: hera's `error.reason` as it stands for a refusal, or the
    /// offline line when no answer came that could be read. `nil` when the last call worked.
    public private(set) var line: String?

    private let client: GatewayClient
    /// The offline line, C11.7's `Offline · last synced {time}` from the connection, which a call that no answer that could be
    /// read came back from shows (M13; `InboxApp.offlineLine`); `Offline` by default, the line for a device that never synced.
    private let offlineLine: @MainActor () -> String

    /// A model over `client`. `offlineLine` gives the connection's offline line.
    public init(client: GatewayClient, offlineLine: @escaping @MainActor () -> String = { Lines.offline(lastSynced: nil) }) {
        self.client = client
        self.offlineLine = offlineLine
    }

    /// Reads the fleet (`GET /v1/fleet`, CC-22) and lists its conductors.
    public func load() async {
        do {
            conductors = try await client.call(.fleet()).conductors
            line = nil
        } catch let GatewayError.refused(_, refusal) {
            line = refusal.error.reason
        } catch {
            line = offlineLine()
        }
    }

    /// Opens the chat with `c` and returns its `chat_id`, or `nil` with the reason in `line` when it cannot be opened (§7.8).
    ///
    /// It always asks hera (`POST /v1/chats` with the session, C3.4), whatever `c.chatId` says. The call is not held, types
    /// nothing and answers `created: false` for a chat that exists, so that repeating it costs nothing, and it is what makes
    /// sure that hera holds the chat the app then opens. The fleet's `chat_id` stays information (CC-22). A conductor the fleet
    /// lists with no session has no chat to open: it gets `Lines.chatUnavailable` and sends nothing.
    public func openChat(_ c: Conductor) async -> String? {
        guard let session = c.sessionId else {
            line = Lines.chatUnavailable
            return nil
        }
        do {
            let opened = try await client.call(.openChat(session: session))
            line = nil
            return opened.chatId
        } catch let GatewayError.refused(_, refusal) {
            line = refusal.error.reason
        } catch {
            line = offlineLine()
        }
        return nil
    }
}
