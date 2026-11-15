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

/// The fleet as the dashboard holds it (§10; C2.4, C3.7): the snapshot of `GET /v1/fleet`, and when it is read again; the
/// said and doing lines of the rows on screen, which `GET /v1/sessions?ids=` serves, and when they are asked for; and the
/// details of the sessions and the stewards whose views are shown, with a steward's DIGEST.md once John asks for it
/// (`FleetDetails.swift`).
///
/// The snapshot is read only while a fleet view is shown: when one opens, on a return to the foreground, on reconnection,
/// on a `fleet` frame whose revision is not the held snapshot's, and every 30 s counted from the last read, so that the
/// ages and the grey stay true on a quiet fleet. While none is shown nothing of a frame is kept.
///
/// The rows' lines are asked for only while the Fleet itself is shown and the snapshot serves the sessions: when the set
/// of rows on screen changes, or a snapshot read changes one of them, at most once every 2 s, and again 30 s after the
/// last ask, or 10 s after one that was not served failed (`FleetVisible`).
///
/// The fleet serves every title whole, a Positron session's included, the on-screen read every session's said line and
/// doing text, and the details a last response, the members, the decisions and a digest, so they live in this model, in
/// memory, and nowhere else: they reach no store, outbox or log, and `forget()` drops them at every purge of Positron
/// text (C1.6, §13.13).
@MainActor @Observable
public final class FleetModel {
    /// The snapshot as last read; `nil` before the first read and after `forget()`. A read that fails leaves it as it was.
    public private(set) var snapshot: FleetResponse?
    /// The device's clock when `snapshot` was read; `nil` when `snapshot` is.
    public private(set) var readAt: Date?
    /// Each session's said and doing lines as the on-screen read last served them (C3.7), by the session's id.
    public private(set) var reads: [String: SessionRead] = [:]
    /// The `at` of the on-screen read that served each of `reads`: a said line is grey by it (`FleetGrey.readIsGrey`).
    public private(set) var readsAt: [String: WireTime] = [:]
    /// Why the last read of the snapshot, or the last chat that was opened, failed: hera's `error.reason` as it stands for
    /// a refusal, or the offline line when no answer came that could be read. `nil` after one that worked. An ask for the
    /// rows' lines never sets it, nor does a detail's read, which has `detailLines`.
    public private(set) var line: String?
    /// Each session's detail as last read (`GET /v1/sessions/{session_id}`, C3.7), by the session's id. A read that fails
    /// leaves it as it was. Only this model writes it, in `FleetDetails.swift`, as it does the three below.
    public internal(set) var sessionDetails: [String: SessionDetail] = [:]
    /// Each steward's detail as last read (`GET /v1/stewards/{name}`, C3.7), by the steward's name. It is read without
    /// its digest: DIGEST.md's text is in `digests`.
    public internal(set) var stewardDetails: [String: StewardDetail] = [:]
    /// Each steward's DIGEST.md as John last asked for it (`readDigest(_:)`), by the steward's name; no entry until he asks.
    public internal(set) var digests: [String: DigestState] = [:]
    /// Why a detail's last read failed, its digest's included, by the detail's screen: hera's `error.reason` as it stands,
    /// or the offline line when no answer came that could be read. No entry after a read that worked, after a 429, and
    /// after an older gateway's 404 `not_found` (C3.7 "An older gateway").
    public internal(set) var detailLines: [FleetShown: String] = [:]
    /// Counts the calls of `forget()`. A read, of the snapshot, of the rows on screen, of a detail or of a digest, keeps
    /// its reply only while this is what it was when the read began.
    public private(set) var epoch = 0
    /// Counts the moves of the clock (`clockMoved()`), so that a view that reads it is drawn again as the clock moves.
    public private(set) var ticks = 0

    /// How long after the last read's start a tick reads the snapshot again, in seconds (C2.4).
    private static let readEvery: TimeInterval = 30

    // The four below are the details' reads' too (`FleetDetails.swift`), and nothing else's.
    let client: GatewayClient
    /// The device's clock.
    let now: @Sendable () -> Date
    /// The offline line, C11.7's `Offline · last synced {time}` from the connection (`InboxApp.offlineLine`).
    let offlineLine: @MainActor () -> String
    /// Whether the app may show Positron text now (`InboxApp.mayShowPositronText`). No read begins while it says no.
    let mayRead: @MainActor () -> Bool

    /// How many views show each screen: two windows may show the same one.
    private var shown: [FleetShown: Int] = [:]
    /// The read on its way, with the read `again` asks to follow it; `nil` when none is.
    @ObservationIgnored private var reading: Task<Void, Never>?
    /// A read was asked for while one was on its way: one more follows it.
    @ObservationIgnored private var again = false
    /// The device's clock when the last read began; `nil` before the first one and after `forget()`.
    @ObservationIgnored private var lastReadBegan: Date?
    /// The session rows each Fleet view has on screen, in screen order, the views in the order they first told theirs. A
    /// view that shows none is not listed.
    @ObservationIgnored private var rowsByView: [(view: UUID, ids: [String])] = []
    /// When the rows on screen are asked for, and which of them.
    @ObservationIgnored private var visible = FleetVisible()
    /// An ask for the rows on screen is on its way: none begins until it has ended.
    @ObservationIgnored private var asking = false
    /// When each detail is read, and which reads are on their way.
    @ObservationIgnored var detailPace = FleetDetailPace()
    /// A snapshot has been read that the shown sessions' details have not been held against yet
    /// (`loadDetailsOfChangedRows()`).
    @ObservationIgnored var rowsUnchecked = false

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

    /// Nothing of the fleet is in memory: no snapshot, no row's line, no detail, no digest and no detail's line.
    public var isEmpty: Bool {
        snapshot == nil && reads.isEmpty && readsAt.isEmpty && sessionDetails.isEmpty && stewardDetails.isEmpty
            && digests.isEmpty && detailLines.isEmpty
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

    /// The host named `name` as the snapshot lists it; `nil` for a host it does not list.
    public func host(_ name: String) -> FleetHost? {
        snapshot?.hosts?.first { $0.host == name }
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

    /// The row of `session`, one the snapshot lists, as the Fleet's list draws it (`FleetRow`), at `now` by the device's
    /// clock; `nil` while no snapshot is held to count its age from.
    ///
    /// Its last line is the on-screen read's alone, `reads` with `readsAt`: what that read named the session's own work,
    /// else what the session said. A session's detail that the model holds gives the row nothing: its `doing` is the
    /// doing line whatever its kind (C3.7), a watcher's, a monitor's or a background shell's among them, which the
    /// on-screen read leaves out so that such a row reads what the session said (C11.9), and it is as of another read.
    /// The detail shows it under its own heading (`detailDoing(of:now:timeZone:)`).
    public func fleetRow(of session: FleetSession, now: Date, timeZone: TimeZone) -> FleetRow? {
        guard let clock = clock(now: now) else { return nil }
        return FleetRow.make(
            session: session, host: host(session.host), read: reads[session.id], readAt: readsAt[session.id], clock: clock,
            timeZone: timeZone)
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

    /// The sessions and the stewards whose details are shown, the sessions first, each kind by its name.
    var shownDetails: [FleetShown] {
        var sessions: [String] = [], stewards: [String] = []
        for what in shown.keys {
            switch what {
            case .session(let id): sessions.append(id)
            case .steward(let name): stewards.append(name)
            case .fleet, .topic: break
            }
        }
        return sessions.sorted().map(FleetShown.session) + stewards.sorted().map(FleetShown.steward)
    }

    /// A view that shows `what` has opened: it is counted, and the snapshot is read (C2.4). A session's or a steward's view
    /// then has its detail read (C3.7), once the snapshot's read has ended, while the snapshot serves the sessions and
    /// the view is still shown; an older gateway's has none. Last, as after every read of the snapshot, the sessions
    /// whose rows it changed have theirs read again.
    ///
    /// A caller whose task was cancelled meanwhile, as the task of a view that has gone is, begins no detail's read:
    /// its request would end at once by the cancellation, and while it was on its way the read of a live view that
    /// shows the same screen, opened again within that moment, could not begin.
    public func show(_ what: FleetShown) async {
        shown[what, default: 0] += 1
        await readSnapshot()
        if servesSessions, isShown(what), !Task.isCancelled {
            await loadDetail(of: what)
        }
        await loadDetailsOfChangedRows()
    }

    /// A view that showed `what` has gone. What is held stays; it is read again only while another view is shown. With
    /// the last view of a detail its showing ends (`FleetDetailPace.hidden(_:)`).
    public func hide(_ what: FleetShown) {
        guard let count = shown[what] else { return }
        shown[what] = count > 1 ? count - 1 : nil
        if count == 1 { detailPace.hidden(what) }
    }

    /// The Fleet view `view` has the rows of the sessions `ids` on screen, in screen order; `[]` when it has none, which
    /// drops that view's rows alone. Two Fleet views can show at once (the iPad's content column and the Fleet's own
    /// window), so each view's rows are kept under its own name. The next `readDue(now:)` asks for what is due of them.
    public func rowsShown(_ ids: [String], by view: UUID) {
        let place = rowsByView.firstIndex { $0.view == view }
        switch (place, ids.isEmpty) {
        case (let place?, true): rowsByView.remove(at: place)
        case (let place?, false): rowsByView[place].ids = ids
        case (nil, true): break
        case (nil, false): rowsByView.append((view, ids))
        }
    }

    /// The sessions whose rows are on screen: the views' rows in the order the views first told theirs, each id once.
    private var rowsOnScreen: [String] {
        var seen: Set<String> = []
        return rowsByView.flatMap(\.ids).filter { seen.insert($0).inserted }
    }

    // MARK: When the snapshot is read

    /// Reads the snapshot (`GET /v1/fleet`) and returns once it has been read, and once the details of the shown sessions
    /// whose rows that read changed have been read again (`loadDetailsOfChangedRows()`). There are never two reads of the
    /// snapshot at once: a call while one is on its way waits for it and for one more after it, since what the first
    /// brings may be older than what the caller asked for. No read begins while `mayRead()` says no.
    public func refresh() async {
        await readSnapshot()
        await loadDetailsOfChangedRows()
    }

    /// The snapshot's read alone, as `refresh()` describes it, which reads no detail after it. A detail's read that an
    /// older gateway answers 404 `not_found` reads the snapshot this way, so that the read it brings asks for no detail
    /// again.
    func readSnapshot() async {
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

    /// The clock moved to `now`: `clockMoved()`, then `readDue(now:)`. The app calls the two apart, the first every second
    /// and the second only once the one before has ended, so that a read hera is slow to answer holds up no age and no
    /// grey (`InboxApp.tick()`).
    public func tick(now: Date) async {
        clockMoved()
        await readDue(now: now)
    }

    /// The clock moved: the views that read `ticks` are drawn again, with the ages and the grey the device's clock gives
    /// now (C3.7). It reads nothing and waits for nothing, so it is called every second whatever read is on its way: while
    /// hera does not answer, the ages go on and every value greys once the snapshot was read more than 90 s ago.
    public func clockMoved() {
        ticks += 1
    }

    /// What is due at `now` is read: while a fleet view is shown, the snapshot once 30 s have passed since the last read
    /// began, whatever the frames, so that a quiet fleet neither freezes nor greys (C3.7); then a DIGEST.md whose
    /// refused ask's wait has ended, and each shown detail again once 30 s have passed since its last read began
    /// (`loadDueDetails(now:)`); and then the rows on screen are asked for their lines when that is due
    /// (`askForRows(now:)`). It returns once those reads have ended.
    ///
    /// A `now` earlier than the last read's start means that the device's clock was set back; it counts as due, so that no
    /// read waits for the clock to catch up with where it was.
    public func readDue(now: Date) async {
        guard showing else { return }
        if snapshotIsDue(at: now) {
            await refresh()
        }
        await loadDueDetails(now: now)
        await askForRows(now: now)
    }

    /// Whether a tick at `now` reads the snapshot: none has been read since the last `forget()`, or 30 s have passed since
    /// the last read began, or the clock was set back behind it.
    private func snapshotIsDue(at now: Date) -> Bool {
        guard let lastReadBegan else { return true }
        let since = now.timeIntervalSince(lastReadBegan)
        return since < 0 || since >= Self.readEvery
    }

    /// Drops everything held: the snapshot, its time, the rows' lines, the details, the digests, the line and the details'
    /// lines, and resets the pace of the rows' asks and of the details' reads. The app calls it at every purge of Positron
    /// text (C1.6, §13.13). The views that are shown stay counted and their rows stay told, and a read that is on its
    /// way, of the snapshot, of the rows, of a detail or of a digest, keeps nothing when it arrives.
    public func forget() {
        epoch += 1
        snapshot = nil
        readAt = nil
        reads = [:]
        readsAt = [:]
        sessionDetails = [:]
        stewardDetails = [:]
        digests = [:]
        line = nil
        detailLines = [:]
        lastReadBegan = nil
        visible.reset()
        detailPace.reset()
        rowsUnchecked = false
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
    /// snapshot as it was. A snapshot that is kept is one the shown sessions' details are still to be held against, and
    /// one that changes a row on screen makes the rows' next ask due at its 2 s pace (`changesARowOnScreen(_:)`).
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
            if changesARowOnScreen(read) { visible.rowsChanged() }
            snapshot = read
            readAt = now()
            line = nil
            rowsUnchecked = true
        case .failure(GatewayError.refused(_, let refusal)):
            line = refusal.error.reason
        case .failure:
            line = offlineLine()
        }
    }

    // MARK: The on-screen read

    /// Whether `read`, a snapshot just read, lists a session whose row is on screen with another content than the held
    /// snapshot does, its ages apart (`FleetSession.sameContent(as:)`): the lines last served for that row are then of
    /// the row as it was, and are asked for again without waiting out the 30 s. A row that comes or goes changes the
    /// set the views tell, which is asked for by itself.
    private func changesARowOnScreen(_ read: FleetResponse) -> Bool {
        guard let held = snapshot?.sessions, let new = read.sessions else { return false }
        let onScreen = Set(rowsOnScreen)
        guard !onScreen.isEmpty else { return false }
        let before = Dictionary(held.filter { onScreen.contains($0.id) }.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        return new.contains { session in before[session.id].map { !$0.sameContent(as: session) } ?? false }
    }

    /// Asks for the lines of the rows on screen (`GET /v1/sessions?ids=`, C3.7) when `FleetVisible` says an ask is due at
    /// `now`: only while the Fleet itself is shown, the snapshot serves the sessions and `mayRead()` holds, and never while
    /// another ask is on its way. A tick that asks for none starts no pace.
    ///
    /// The reply is kept only in the epoch the ask began in. What it serves replaces those sessions' lines, with its `at`.
    /// A 429 waits its `retry_after_s` and changes nothing. A 404 `not_found` is an older gateway's answer (C3.7 "An older
    /// gateway"): the snapshot is read again, and no line is shown for it. Any other failure leaves the lines as they
    /// were, a 429 that names no wait included, and none of them touches `line`. An ask that got no answer, a 5xx or a
    /// 429 with no wait is made again 10 s after it failed, while the rows stay on screen
    /// (`FleetVisible.notServed(at:)`); after any other refusal, and a reply that cannot be read, the rows are asked
    /// for again at their 30 s.
    private func askForRows(now: Date) async {
        guard isShown(.fleet), servesSessions, !asking, mayRead() else { return }
        guard let ids = visible.due(visible: rowsOnScreen, now: now) else { return }
        asking = true
        let began = epoch
        let reply: Result<SessionsRead, any Error>
        do {
            reply = .success(try await client.call(.sessions(ids: ids)))
        } catch {
            reply = .failure(error)
        }
        asking = false
        guard epoch == began else { return }
        switch reply {
        case .success(let read):
            var lines = reads, times = readsAt
            for session in read.sessions {
                lines[session.id] = session
                times[session.id] = read.at
            }
            reads = lines
            readsAt = times
        case .failure(GatewayError.refused(429, let refusal)):
            if let wait = refusal.error.retryAfterS {
                visible.rateLimited(for: TimeInterval(wait), at: self.now())
            } else {
                visible.notServed(at: self.now())
            }
        case .failure(GatewayError.refused(404, let refusal)) where refusal.error.code == "not_found":
            await refresh()
        case .failure(GatewayError.refused(let status, _)) where (500...599).contains(status):
            visible.notServed(at: self.now())
        case .failure(GatewayError.transport):
            visible.notServed(at: self.now())
        case .failure:
            break
        }
    }
}
