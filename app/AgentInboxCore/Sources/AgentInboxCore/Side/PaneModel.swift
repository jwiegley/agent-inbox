import Foundation
import Observation

/// The session whose pane an item opens (§6.9): the session that asks it, `asker.session_id`, on the asker's host, which
/// `AttachCommand` takes as the session's own; `nil` for an item no session asks, as the gateway's own notices, which have
/// no pane. The one rule for whether an item has a pane: the row's Open pane, the bars' Pane, the inspector's pane and P all
/// read it (ruling on Task 36's two rules, which paired a chat part's session with the asker's host).
public struct PaneSession: Hashable, Sendable {
    public let sessionId: String
    public let host: String

    public init(sessionId: String, host: String) {
        self.sessionId = sessionId
        self.host = host
    }

    public init?(of item: Item) {
        guard let sessionId = item.asker.sessionId else { return nil }
        self.init(sessionId: sessionId, host: item.asker.host)
    }
}

/// A session's pane as the pane view shows it: the text hera captured, read again every 2 s while the view is shown (§6.9,
/// C3.2). The pane is masked and read-only, and the model has no way to send anything to the session.
///
/// A pane is work content, a Positron session's included, so its text lives in this model, in memory, and nowhere else: it
/// reaches no store, outbox, log or export, and `forgetText()` drops it when the app leaves the foreground (C1.6, §13.13). The
/// text is what hera sent, never changed (C0.4): the view shows it with `Text(verbatim:)` and never parses it as Markdown.
@MainActor @Observable
public final class PaneModel {
    /// The pane as last read; `nil` before the first read and after `forgetText()`. A read that fails leaves it in place, and
    /// `capturedAt` says how old it is.
    public private(set) var text: String?
    /// When hera captured `text`, for the view's `as of {HH:mm:ss}`; `nil` when `text` is.
    public private(set) var capturedAt: WireTime?
    /// Why the pane could not be read: hera's `error.reason` as it stands for a refusal, such as `andoria-08 unreachable: answer
    /// when it is back.`, or the offline line when no answer came that could be read. It stays until a read succeeds, and a 429,
    /// which is only hera pacing the reads, leaves it as it was. `nil` before a first failure and after a read that works.
    public private(set) var line: String?

    /// How often the pane is read (§6.9).
    private static let every: Duration = .seconds(2)

    private let client: GatewayClient
    private let sessionId: String
    private let sleep: @Sendable (Duration) async throws -> Void
    /// Counts the calls of `run()` and of `forgetText()`. A run goes on only while its own number is the latest, so that a
    /// forgotten pane stays forgotten and two runs never read at once.
    private var epoch = 0
    /// The offline line, C11.7's `Offline · last synced {time}` from the connection, which a call that no answer that could be
    /// read came back from shows (M13; `InboxApp.offlineLine`); `Offline` by default, the line for a device that never synced.
    private let offlineLine: @MainActor () -> String

    /// A model for the pane of session `sessionId`. `sleep` waits out the 2 s between reads, and the pace a 429 asks for.
    /// `offlineLine` gives the connection's offline line.
    public init(
        client: GatewayClient, sessionId: String, sleep: @escaping @Sendable (Duration) async throws -> Void,
        offlineLine: @escaping @MainActor () -> String = { Lines.offline(lastSynced: nil) }
    ) {
        self.client = client
        self.sessionId = sessionId
        self.sleep = sleep
        self.offlineLine = offlineLine
    }

    /// Reads the pane, waits 2 s, and reads it again, until the task is cancelled or `sleep` throws. A read that hera paces
    /// with 429 waits `retry_after_s` instead, 1 s when it gives none, and changes nothing that is shown. Any other refusal
    /// shows its reason in `line`, and so does a read with no answer that could be read, with the offline line; each leaves
    /// the last text in place. The next read that succeeds takes the line away.
    ///
    /// `forgetText()` ends the run in progress, and a newer `run()` takes over from an older one. The view calls `run()` again
    /// when the app returns to the foreground (C1.6).
    public func run() async {
        epoch += 1
        let mine = epoch
        while epoch == mine, !Task.isCancelled {
            let wait = await read(during: mine)
            guard epoch == mine, !Task.isCancelled else { return }
            do {
                try await sleep(wait)
            } catch {
                return
            }
        }
    }

    /// Drops the text and its time from memory, and ends the run in progress: a read that is on its way when this is called
    /// is dropped when it arrives, so that no text comes back while the app is away (C1.6, §13.13). The view calls it when the
    /// app goes to the background.
    public func forgetText() {
        epoch += 1
        text = nil
        capturedAt = nil
    }

    /// One read for the run numbered `number`, and how long to wait before the next. What comes back once that run has ended,
    /// by `forgetText()`, a newer run or cancellation, is dropped.
    private func read(during number: Int) async -> Duration {
        let reply: Result<PaneResponse, any Error>
        do {
            reply = .success(try await client.call(.pane(sessionId: sessionId)))
        } catch {
            reply = .failure(error)
        }
        guard epoch == number, !Task.isCancelled else { return Self.every }
        switch reply {
        case .success(let pane):
            text = pane.text
            capturedAt = pane.capturedAt
            line = nil
        case .failure(GatewayError.refused(429, let refusal)):
            return .seconds(max(1, refusal.error.retryAfterS ?? 1))
        case .failure(GatewayError.refused(_, let refusal)):
            line = refusal.error.reason
        case .failure:
            line = offlineLine()
        }
        return Self.every
    }
}
