import Foundation
import Observation

/// A screen that shows the fleet (C2.4): the Fleet itself, a session's or a steward's detail, or a topic. The snapshot is
/// read while one of them is shown.
public enum FleetShown: Hashable, Sendable {
    case fleet
    /// A session's detail, by the session's id.
    case session(String)
    /// A steward's detail, by the steward's name.
    case steward(String)
    /// A topic, by its channel without the `+`.
    case topic(String)
}

/// The fleet as the dashboard holds it (§10; C2.4, C3.7): the snapshot of `GET /v1/fleet`, and when it is read again.
///
/// The snapshot is read only while a fleet view is shown: when one opens, on a return to the foreground, on reconnection,
/// on a `fleet` frame whose revision is not the held snapshot's, and every 30 s counted from the last read, so that the
/// ages and the grey stay true on a quiet fleet. While none is shown nothing of a frame is kept.
///
/// The fleet serves every title whole, a Positron session's included, so it lives in this model, in memory, and nowhere
/// else: it reaches no store, outbox or log, and `forget()` drops it at every purge of Positron text (C1.6, §13.13).
@MainActor @Observable
public final class FleetModel {
    /// The snapshot as last read; `nil` before the first read and after `forget()`. A read that fails leaves it as it was.
    public private(set) var snapshot: FleetResponse?
    /// The device's clock when `snapshot` was read; `nil` when `snapshot` is.
    public private(set) var readAt: Date?
    /// Why the last read, or the last chat that was opened, failed: hera's `error.reason` as it stands for a refusal, or the
    /// offline line when no answer came that could be read. `nil` after one that worked.
    public private(set) var line: String?
    /// Counts the calls of `forget()`. A read keeps its reply only while this is what it was when the read began.
    public private(set) var epoch = 0
    /// Counts the calls of `tick(now:)`, so that a view that reads it is drawn again as the clock moves.
    public private(set) var ticks = 0

    /// How long after the last read's start a tick reads the snapshot again, in seconds (C2.4).
    private static let readEvery: TimeInterval = 30

    private let client: GatewayClient
    /// The device's clock.
    private let now: @Sendable () -> Date
    /// The offline line, C11.7's `Offline · last synced {time}` from the connection (`InboxApp.offlineLine`).
    private let offlineLine: @MainActor () -> String
    /// Whether the app may show Positron text now (`InboxApp.mayShowPositronText`). No read begins while it says no.
    private let mayRead: @MainActor () -> Bool

    /// How many views show each screen: two windows may show the same one.
    private var shown: [FleetShown: Int] = [:]
    /// The read on its way, with the read `again` asks to follow it; `nil` when none is.
    @ObservationIgnored private var reading: Task<Void, Never>?
    /// A read was asked for while one was on its way: one more follows it.
    @ObservationIgnored private var again = false
    /// The device's clock when the last read began; `nil` before the first one and after `forget()`.
    @ObservationIgnored private var lastReadBegan: Date?

    /// A model over `client`. `now` is the device's clock, `offlineLine` gives the connection's offline line, and `mayRead`
    /// says whether a read may begin.
    public init(
        client: GatewayClient, now: @escaping @Sendable () -> Date, offlineLine: @escaping @MainActor () -> String,
        mayRead: @escaping @MainActor () -> Bool
    ) {
        self.client = client
        self.now = now
        self.offlineLine = offlineLine
        self.mayRead = mayRead
    }

    // MARK: What is held

    /// Nothing of the fleet is in memory.
    public var isEmpty: Bool {
        snapshot == nil
    }

    /// The snapshot serves the sessions. An older gateway's does not, and the Fleet is then slice 1's conductors list
    /// (C3.7 "An older gateway").
    public var servesSessions: Bool {
        snapshot?.sessions != nil
    }

    /// The session `id` as the snapshot lists it.
    public func session(_ id: String) -> FleetSession? {
        snapshot?.sessions?.first { $0.id == id }
    }

    /// The conductor named `name` as the snapshot lists it.
    public func conductor(_ name: String) -> Conductor? {
        snapshot?.conductors.first { $0.name == name }
    }

    /// The topic of `channel`, given without its `+`, as the snapshot lists it.
    public func topic(_ channel: String) -> FleetTopic? {
        snapshot?.topics?.first { $0.channel == channel }
    }

    /// The two clocks an age of the held snapshot is counted on, at `now` by the device's clock; `nil` without a snapshot.
    public func clock(now: Date) -> FleetClock? {
        guard let snapshot, let readAt else { return nil }
        return FleetClock(at: snapshot.at, readAt: readAt, now: now)
    }

    // MARK: What is shown

    /// A fleet view is shown.
    public var showing: Bool {
        !shown.isEmpty
    }

    /// Whether a view shows `what`.
    public func isShown(_ what: FleetShown) -> Bool {
        shown[what] != nil
    }

    /// A view that shows `what` has opened: it is counted, and the snapshot is read (C2.4).
    public func show(_ what: FleetShown) async {
        shown[what, default: 0] += 1
        await refresh()
    }

    /// A view that showed `what` has gone. What is held stays; it is read again only while another view is shown.
    public func hide(_ what: FleetShown) {
        guard let count = shown[what] else { return }
        shown[what] = count > 1 ? count - 1 : nil
    }

    // MARK: When the snapshot is read

    /// Reads the snapshot (`GET /v1/fleet`) and returns once it has been read. There are never two reads at once: a call
    /// while one is on its way waits for it and for one more after it, since what the first brings may be older than what
    /// the caller asked for. No read begins while `mayRead()` says no.
    public func refresh() async {
        if let reading {
            again = true
            await reading.value
            return
        }
        guard mayRead() else { return }
        let task = Task { await readUntilNoneIsAsked() }
        reading = task
        await task.value
    }

    /// The stream brought a `fleet` frame: while a fleet view is shown, the snapshot is read when the frame's revision is
    /// not the held snapshot's. A lower one counts too, since a restart of the gateway begins the count again (C2.4).
    /// Nothing of the frame is kept.
    public func frame(_ frame: FleetFrame) async {
        guard showing, frame.fleetRev != snapshot?.fleetRev else { return }
        await refresh()
    }

    /// The app returned to the foreground: the snapshot is read while a fleet view is shown.
    public func cameToFront() async {
        guard showing else { return }
        await refresh()
    }

    /// The connection came back: the snapshot is read while a fleet view is shown.
    public func reconnected() async {
        guard showing else { return }
        await refresh()
    }

    /// The clock moved to `now`: while a fleet view is shown, the snapshot is read once 30 s have passed since the last read
    /// began, whatever the frames, so that a quiet fleet neither freezes nor greys (C3.7).
    ///
    /// A `now` earlier than the last read's start means that the device's clock was set back; it counts as due, so that no
    /// read waits for the clock to catch up with where it was.
    public func tick(now: Date) async {
        ticks += 1
        guard showing else { return }
        if let lastReadBegan {
            let since = now.timeIntervalSince(lastReadBegan)
            guard since < 0 || since >= Self.readEvery else { return }
        }
        await refresh()
    }

    /// Drops everything held: the snapshot, its time and the line. The app calls it at every purge of Positron text
    /// (C1.6, §13.13). The views that are shown stay counted, and a read that is on its way keeps nothing when it arrives.
    public func forget() {
        epoch += 1
        snapshot = nil
        readAt = nil
        line = nil
        lastReadBegan = nil
    }

    // MARK: A chat

    /// Opens the chat with `session` and returns its `chat_id`, or `nil` with the reason in `line` when it cannot be opened
    /// (§7.8).
    ///
    /// It always asks hera (`SessionChat.open`, `POST /v1/chats` with the session, C3.4), whatever a `chat_id` of the
    /// snapshot says: that is what makes sure that hera holds the chat the app then opens. A conductor that the fleet lists
    /// with no session has no chat to open: `nil` gets `Lines.chatUnavailable` and sends nothing.
    public func openChat(session: String?) async -> String? {
        guard let session else {
            line = Lines.chatUnavailable
            return nil
        }
        let opened = await SessionChat.open(session: session, client: client, offlineLine: offlineLine)
        line = opened.line
        return opened.chatId
    }

    // MARK: The read

    /// Reads the snapshot, and again for as long as a read was asked for while one was on its way and `mayRead()` allows.
    private func readUntilNoneIsAsked() async {
        repeat {
            again = false
            await read()
        } while again && mayRead()
        again = false
        reading = nil
    }

    /// One `GET /v1/fleet`. Its reply is kept only in the epoch the read began in: after a `forget()` it changes nothing.
    /// A refusal shows hera's reason and a call with no answer that could be read the offline line, and each leaves the
    /// snapshot as it was.
    private func read() async {
        let began = epoch
        lastReadBegan = now()
        let reply: Result<FleetResponse, any Error>
        do {
            reply = .success(try await client.call(.fleet()))
        } catch {
            reply = .failure(error)
        }
        guard epoch == began else { return }
        switch reply {
        case .success(let read):
            snapshot = read
            readAt = now()
            line = nil
        case .failure(GatewayError.refused(_, let refusal)):
            line = refusal.error.reason
        case .failure:
            line = offlineLine()
        }
    }
}
