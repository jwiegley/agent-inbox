import Foundation

// The fleet model's details (§10.5, §10.6; C3.7, C1.6): a session's (`GET /v1/sessions/{session_id}`: its row, its said
// and doing lines and its whole last response) and a steward's (`GET /v1/stewards/{name}`: its Conductor, its members
// and its newest decisions), and a steward's DIGEST.md, which is read only when John asks for it.
//
// A detail is read when its view opens, again every 30 s while it is shown, and when a read of the snapshot changes the
// session's row. Like the fleet they are held in memory only, and `FleetModel.forget()` drops them at every purge.

/// When each detail is read (C3.7): which reads are on their way, when each detail's last read began, and how long a 429
/// asked it to wait.
///
/// It holds no session's or steward's words, only which details were asked for and when.
struct FleetDetailPace: Sendable {
    /// How long after a read's start the same detail is read again while it is shown, in seconds.
    private static let again: TimeInterval = 30

    /// The details whose reads are on their way. `reset()` keeps them: a read begun before a purge is still on its way.
    private var onTheirWay: Set<FleetShown> = []
    /// The device's clock when each detail's last read began; no entry before its first one and after `reset()`.
    private var began: [FleetShown: Date] = [:]
    /// When hera last refused each detail's read with 429, and for how long it asked that detail to wait.
    private var limited: [FleetShown: (at: Date, for: TimeInterval)] = [:]
    /// The sessions whose rows a snapshot read changed while their details' reads were on their way.
    private var rowsChanged: Set<FleetShown> = []

    /// A read of `what` is on its way.
    func isOnItsWay(_ what: FleetShown) -> Bool {
        onTheirWay.contains(what)
    }

    /// Whether a tick at `now` reads `what` again: it has not been read since the last `reset()`, or 30 s have passed since
    /// its last read began, or the device's clock was set back behind that; and while a 429 that named a wait holds it,
    /// whose read was not served: it is then read as soon as `begin(_:at:)` lets it, when that wait ends, and not 30 s
    /// after the refused read began.
    func isDue(_ what: FleetShown, at now: Date) -> Bool {
        guard let began = began[what], limited[what] == nil else { return true }
        let since = now.timeIntervalSince(began)
        return since < 0 || since >= Self.again
    }

    /// Whether a read of `what` may begin at `now`, which it then does: none while one of it is on its way, and none
    /// within the wait a 429 asked for (`rateLimited(_:for:at:)`).
    ///
    /// A device clock set back stops nothing: a wait holds only while `now` is at or after the 429's time and less than
    /// its seconds after it.
    mutating func begin(_ what: FleetShown, at now: Date) -> Bool {
        guard !onTheirWay.contains(what) else { return false }
        if let limited = limited[what] {
            let waited = now.timeIntervalSince(limited.at)
            if waited >= 0 && waited < limited.for { return false }
        }
        onTheirWay.insert(what)
        began[what] = now
        limited[what] = nil
        return true
    }

    /// The read of `what` that was on its way has ended. Returns whether its row was changed meanwhile
    /// (`rowChanged(_:)`), which it then no longer is.
    mutating func end(_ what: FleetShown) -> Bool {
        onTheirWay.remove(what)
        return rowsChanged.remove(what) != nil
    }

    /// The last read of `what` ended because its own task was cancelled, as the task of a view that has gone is, and not
    /// by hera or the network: it counts as not begun, so that a view that still shows the detail has it read at the
    /// next tick and not 30 s on.
    mutating func cancelled(_ what: FleetShown) {
        began[what] = nil
    }

    /// A snapshot read changed the row of `what` while its detail's read was on its way.
    mutating func rowChanged(_ what: FleetShown) {
        rowsChanged.insert(what)
    }

    /// hera refused a read of `what` at `now` with 429 and asked for `seconds` (its `retry_after_s`): no read of it begins
    /// before then.
    mutating func rateLimited(_ what: FleetShown, for seconds: TimeInterval, at now: Date) {
        limited[what] = (now, seconds)
    }

    /// Forgets every read's time, every wait and every changed row, so that each shown detail is read at the next tick.
    /// The reads on their way stay on their way.
    mutating func reset() {
        began = [:]
        limited = [:]
        rowsChanged = []
    }
}

extension FleetModel {
    /// A steward's DIGEST.md as the model holds it, once John has asked for it.
    ///
    /// The steward that has no DIGEST.md is `absent`, never `none`: `digests[name] = .none` would read as `Optional.none`
    /// and remove the entry.
    public enum DigestState: Equatable, Sendable {
        /// Asked for, and on its way.
        case loading
        /// DIGEST.md's text, cut by hera at 32 KiB, and its time.
        case text(StewardDigest)
        /// The steward has no DIGEST.md, or hera could not read it.
        case absent
    }

    // MARK: The reads

    /// Reads the detail of the session `id` (`GET /v1/sessions/{session_id}`) and returns once it has been read.
    ///
    /// No read begins while `mayRead()` says no, while one of this detail is on its way, or within the wait a 429 asked
    /// this detail for. The reply is kept only in the epoch the read began in: after a `forget()` it changes nothing. One
    /// that fails keeps what is held and says why in `detailLines` (`failed(_:of:)`).
    ///
    /// When a read of the snapshot changed the session's row while this read was on its way, what it brought may be the
    /// row as it was: the detail is then read once more, if it is still not as its row is.
    public func loadSession(_ id: String) async {
        let rowChanged = await load(.session(id), .session(id: id)) { sessionDetails[id] = $0 }
        if rowChanged, rowDiffersFromDetail(id) {
            await loadSession(id)
        }
    }

    /// Reads the detail of the steward `name` (`GET /v1/stewards/{name}`, without its digest) and returns once it has been
    /// read, under `loadSession(_:)`'s rules.
    public func loadSteward(_ name: String) async {
        _ = await load(.steward(name), .steward(name: name)) { stewardDetails[name] = $0 }
    }

    /// Reads DIGEST.md of the steward `name` (`GET /v1/stewards/{name}?digest=1`), which only John's word asks for.
    ///
    /// The steward's entry in `digests` is `.loading` meanwhile, then `.text`, or `.absent` when the reply's `digest` is
    /// `null`. Of the reply only the digest is kept: the steward's detail stays as its own read left it. A read that
    /// fails removes the entry and says why on the steward's line, as a detail's does (`failed(_:of:)`).
    ///
    /// No read begins while `mayRead()` says no or while one for this steward is on its way. A wait that a 429 asked the
    /// steward's detail for does not hold it: it is John's own ask, and hera answers it.
    public func readDigest(_ name: String) async {
        guard mayRead(), digests[name] != .loading else { return }
        digests[name] = .loading
        let began = epoch
        let reply: Result<StewardDetail, any Error>
        do {
            reply = .success(try await client.call(.steward(name: name, digest: true)))
        } catch {
            reply = .failure(error)
        }
        guard epoch == began else { return }
        switch reply {
        case .success(let detail):
            let read: DigestState = detail.digest.map { .text($0) } ?? .absent
            digests[name] = read
            detailLines[.steward(name)] = nil
        case .failure(let error):
            digests[name] = nil
            await failed(error, of: .steward(name))
        }
    }

    /// One read of the detail `what` from `endpoint`, whose reply `keep` stores. Returns whether the reply was kept and a
    /// snapshot read changed the detail's row while it was on its way.
    private func load<Detail>(_ what: FleetShown, _ endpoint: Endpoint<Detail>, keep: (Detail) -> Void) async -> Bool {
        guard mayRead(), detailPace.begin(what, at: now()) else { return false }
        let began = epoch
        let reply: Result<Detail, any Error>
        do {
            reply = .success(try await client.call(endpoint))
        } catch {
            reply = .failure(error)
        }
        let rowChanged = detailPace.end(what)
        guard epoch == began else { return false }
        switch reply {
        case .success(let detail):
            keep(detail)
            detailLines[what] = nil
            return rowChanged
        case .failure(let error):
            if Task.isCancelled { detailPace.cancelled(what) }
            await failed(error, of: what)
            return false
        }
    }

    /// A read of the detail `what`, or of its digest, failed with `error`. What is held of the detail stays, and its line
    /// says why the read failed.
    ///
    /// A 429 has no line, and holds that detail's reads for its `retry_after_s`, after which the detail is read at the
    /// next tick; one that names no wait holds nothing, and the detail is read again at its 30 s.
    /// A 404 `not_found` is an older gateway's answer (C3.7 "An older gateway"): it has no line either, and the snapshot
    /// is read again, alone, so that the Fleet shows what that gateway serves. Any other refusal shows hera's reason as
    /// it stands, `Session not listed.` and `No such steward.` among them, and a call with no answer that could be read
    /// shows the offline line. None of them is written to the Fleet's own `line`, which only the snapshot's read after a
    /// `not_found` sets, as every read of the snapshot does.
    ///
    /// A read that ended because its own task was cancelled, as the task of a view that has gone is, did not fail by hera
    /// or by the network: it leaves the line as it was and holds nothing, and a detail's counts as not begun
    /// (`FleetDetailPace.cancelled(_:)`).
    private func failed(_ error: any Error, of what: FleetShown) async {
        guard !Task.isCancelled else { return }
        switch error {
        case GatewayError.refused(429, let refusal):
            detailLines[what] = nil
            if let wait = refusal.error.retryAfterS {
                detailPace.rateLimited(what, for: TimeInterval(wait), at: now())
            }
        case GatewayError.refused(404, let refusal) where refusal.error.code == "not_found":
            detailLines[what] = nil
            await readSnapshot()
        case GatewayError.refused(_, let refusal):
            detailLines[what] = refusal.error.reason
        default:
            detailLines[what] = offlineLine()
        }
    }

    // MARK: When a detail is read

    /// Reads the detail that the screen `what` shows; the Fleet and a topic have none.
    func loadDetail(of what: FleetShown) async {
        switch what {
        case .session(let id): await loadSession(id)
        case .steward(let name): await loadSteward(name)
        case .fleet, .topic: break
        }
    }

    /// The clock moved to `now`: each detail that is shown is read again once 30 s have passed since its last read began,
    /// and at once when it has not been read since the last `forget()`; only while the snapshot serves the sessions, since
    /// an older gateway has no details (C3.7).
    func loadDueDetails(now: Date) async {
        guard servesSessions else { return }
        for what in shownDetails where isShown(what) && detailPace.isDue(what, at: now) {
            await loadDetail(of: what)
        }
    }

    /// After a read of the snapshot: each shown session whose row is no longer its detail's `session` in anything but its
    /// ages has its detail read again (C3.7). A snapshot is held against the details once, whoever waited for its read.
    ///
    /// A detail whose read is on its way is not read beside it: the row's change is noted, and that read looks again when
    /// it ends (`loadSession(_:)`).
    func loadDetailsOfChangedRows() async {
        guard rowsUnchecked else { return }
        rowsUnchecked = false
        for case .session(let id) in shownDetails where rowDiffersFromDetail(id) {
            if detailPace.isOnItsWay(.session(id)) {
                detailPace.rowChanged(.session(id))
            } else {
                await loadSession(id)
            }
        }
    }

    /// Whether the session `id` is shown, listed and held, and its row differs from its detail's `session` in more than
    /// its ages (`FleetSession.sameContent(as:)`). A session the snapshot no longer lists has no row to differ: its
    /// detail's next read, at the 30 s, says so.
    private func rowDiffersFromDetail(_ id: String) -> Bool {
        guard isShown(.session(id)), let row = session(id), let detail = sessionDetails[id] else { return false }
        return !row.sameContent(as: detail.session)
    }

    // MARK: What a detail shows

    /// Whether the last response of the session `id` is grey at `now` by the device's clock (C3.7): the snapshot was read
    /// more than 90 s ago, which greys every value; or the detail's read is more than 180 s older than the reply that
    /// served it (`FleetGrey.readIsGrey`), as for a session whose host is unreachable; or that reply is more than 90 s
    /// behind the held snapshot (`FleetGrey.heldIsGrey`), as a row's last line is: a detail is kept after its view has
    /// gone and while its reads fail, and what it holds is then not the session's last response now. A session with no
    /// detail held has no last response to grey by its read.
    public func lastResponseIsGrey(_ id: String, now: Date) -> Bool {
        if clock(now: now)?.old == true { return true }
        guard let detail = sessionDetails[id] else { return false }
        if FleetGrey.readIsGrey(asOf: detail.asOf, at: detail.at) { return true }
        return snapshot.map { FleetGrey.heldIsGrey(readAt: detail.at, at: $0.at) } ?? false
    }
}
