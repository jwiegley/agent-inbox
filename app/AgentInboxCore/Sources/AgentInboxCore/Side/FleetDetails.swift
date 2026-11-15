import Foundation

// The fleet model's details (§10.5, §10.6; C3.7, C1.6): a session's (`GET /v1/sessions/{session_id}`: its row, its said
// and doing lines and its whole last response) and a steward's (`GET /v1/stewards/{name}`: its Conductor, its members
// and its newest decisions), and a steward's DIGEST.md, which is read only when John asks for it, and once more when
// hera refused that ask with a wait.
//
// A detail is read when its view opens, again every 30 s while it is shown, and when a read of the snapshot changes the
// session's row; and a session's that came back with nothing read of its last response, 5 s after that reply, three
// times in one showing. Like the fleet they are held in memory only, and `FleetModel.forget()` drops them at every purge.

extension SessionDetail {
    /// hera has not read the session's last response: `last_response` and `as_of` are both `null` (C3.7: `as_of` is
    /// `null` "when none has been" made). So it is while the read hera began for this call still waits its turn or
    /// runs after the call's 5 s, after a read that failed, and for a session never read, as on a host that was
    /// unreachable all along. It says nothing of what the session said (F11 of the dashboard's whole-branch review).
    public var lastResponseNotRead: Bool {
        lastResponse == nil && asOf == nil
    }

    /// The detail reads `No last response` (C11.10): hera read the session and it has none. A session not read yet
    /// (`lastResponseNotRead`) shows no such line, which would say of it what nobody has seen.
    public var showsNoLastResponse: Bool {
        lastResponse == nil && asOf != nil
    }

    /// This reply as the model keeps it over `held`, the detail it had of the session. A reply with nothing read
    /// never takes away a last response already held, as when hera's said read dropped its entry and has not read
    /// again yet: the held response stays, with its said line and the `as_of` of the read that brought them, so that
    /// it greys by that read's age (`FleetGrey.readIsGrey`) against this reply's `at`; the row, the doing line and
    /// `at` are this reply's. Any other reply is kept as it came.
    func keeping(_ held: SessionDetail?) -> SessionDetail {
        guard lastResponseNotRead, let held, held.lastResponse != nil else { return self }
        return SessionDetail(
            session: session, said: held.said, saidAt: held.saidAt, doing: doing, lastResponse: held.lastResponse,
            asOf: held.asOf, at: at)
    }
}

/// When each detail is read (C3.7): which reads are on their way, when each detail's last read began, how long a 429
/// asked it to wait, and which came back with nothing read.
///
/// It holds no session's or steward's words, only which details were asked for and when.
struct FleetDetailPace: Sendable {
    /// How long after a read's start the same detail is read again while it is shown, in seconds.
    private static let again: TimeInterval = 30
    /// How long after a reply with nothing read the same detail is read again, in seconds: hera's own call waits up to
    /// 5 s on the read it began, so by then that read has most often ended.
    private static let earlyAfter: TimeInterval = 5
    /// How many such early reads one showing of a detail makes. The details share a budget of 30 reads a minute with
    /// the inspector and the stewards' (C3.2), which a standing early read would spend.
    private static let earlyMost = 3

    /// The details whose reads are on their way. `reset()` keeps them: a read begun before a purge is still on its way.
    private var onTheirWay: Set<FleetShown> = []
    /// The device's clock when each detail's last read began; no entry before its first one and after `reset()`.
    private var began: [FleetShown: Date] = [:]
    /// When hera last refused a read of each detail with 429, and for how long it asked that detail to wait; `ownRead`
    /// when a refused read was the detail's own, and not only the ask for its DIGEST.md.
    private var limited: [FleetShown: (at: Date, for: TimeInterval, ownRead: Bool)] = [:]
    /// The sessions whose rows a snapshot read changed while their details' reads were on their way.
    private var rowsChanged: Set<FleetShown> = []
    /// The device's clock when each detail's last reply came with nothing read of the session's last response
    /// (`notRead(_:at:)`); no entry once another read of it has begun.
    private var notRead: [FleetShown: Date] = [:]
    /// How many reads of each detail began early after such a reply, in its showing (`hidden(_:)` ends one).
    private var earlyReads: [FleetShown: Int] = [:]
    /// The stewards whose DIGEST.md John asked for and hera refused with 429, by name: when it refused, and for how long
    /// it asked to wait. The ask is made again once, when that wait ends (`digestsDue(at:)`).
    private var digestWaits: [String: (at: Date, for: TimeInterval)] = [:]

    /// A read of `what` is on its way.
    func isOnItsWay(_ what: FleetShown) -> Bool {
        onTheirWay.contains(what)
    }

    /// Whether a tick at `now` reads `what` again: it has not been read since the last `reset()`, or 30 s have passed since
    /// its last read began, or the device's clock was set back behind that; and while a 429 that named a wait holds it
    /// whose own read was not served: it is then read as soon as `begin(_:at:)` lets it, when that wait ends, and not
    /// 30 s after the refused read began. A wait that only its digest's ask was given holds the detail too, but its own
    /// read was served, so it keeps its 30 s: read at that wait's end, it would take the one token hera has earned by
    /// then from under the digest's retry (G1 and G5 of the fix wave's re-review).
    ///
    /// And early, while `mayBeEarly`: 5 s after a reply that came with nothing read (`notRead(_:at:)`), or with the
    /// clock set back behind that reply, until three reads of this showing have begun early; after them the detail
    /// keeps its 30 s. `mayBeEarly` is the caller's word that hera can read the session now
    /// (`FleetModel.mayBeReadEarly`).
    func isDue(_ what: FleetShown, at now: Date, mayBeEarly: Bool = false) -> Bool {
        guard let began = began[what], limited[what]?.ownRead != true else { return true }
        let since = now.timeIntervalSince(began)
        if since < 0 || since >= Self.again { return true }
        guard mayBeEarly, let replied = notRead[what], earlyReads[what, default: 0] < Self.earlyMost else { return false }
        let waited = now.timeIntervalSince(replied)
        return waited < 0 || waited >= Self.earlyAfter
    }

    /// Whether a read of `what` may begin at `now`, which it then does: none while one of it is on its way, and none
    /// within the wait a 429 asked for (`rateLimited(_:for:at:)`).
    ///
    /// A device clock set back stops nothing: a wait holds only while `now` is at or after the 429's time and less than
    /// its seconds after it.
    ///
    /// A read that begins after a reply with nothing read, and before the 30 s since the read that brought it, is one
    /// of its showing's early reads, whoever asked for it: the tick, a view that opened or a row that changed.
    mutating func begin(_ what: FleetShown, at now: Date) -> Bool {
        guard !onTheirWay.contains(what) else { return false }
        if let limited = limited[what] {
            let waited = now.timeIntervalSince(limited.at)
            if waited >= 0 && waited < limited.for { return false }
        }
        if notRead[what] != nil, let before = began[what], now.timeIntervalSince(before) < Self.again {
            earlyReads[what, default: 0] += 1
        }
        notRead[what] = nil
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
    /// before then. `ownRead` says that the refused read was the detail's own, which is then due when the wait ends
    /// (`isDue(_:at:mayBeEarly:)`); a digest's ask says no, and leaves a detail whose own read is still unserved as
    /// due as it was, by hera's newer wait.
    mutating func rateLimited(_ what: FleetShown, for seconds: TimeInterval, at now: Date, ownRead: Bool) {
        limited[what] = (now, seconds, ownRead || limited[what]?.ownRead == true)
    }

    /// The reply to the read of `what` came at `now` with nothing read of the session's last response
    /// (`SessionDetail.lastResponseNotRead`): the detail is due again early (`isDue(_:at:mayBeEarly:)`).
    mutating func notRead(_ what: FleetShown, at now: Date) {
        notRead[what] = now
    }

    /// The last view that showed `what` has gone: its showing has ended, and the next one has its own early reads.
    mutating func hidden(_ what: FleetShown) {
        notRead[what] = nil
        earlyReads[what] = nil
    }

    /// hera refused the ask for the DIGEST.md of the steward `name` at `now` with 429: it is made again `seconds` later.
    mutating func digestWaits(_ name: String, for seconds: TimeInterval, at now: Date) {
        digestWaits[name] = (now, seconds)
    }

    /// The stewards whose refused ask for DIGEST.md is due again at `now`, by name, each given once: its wait has ended,
    /// or the device's clock was set back behind the refusal.
    mutating func digestsDue(at now: Date) -> [String] {
        let due = digestWaits.filter { _, wait in
            let waited = now.timeIntervalSince(wait.at)
            return waited < 0 || waited >= wait.for
        }.keys.sorted()
        for name in due { digestWaits[name] = nil }
        return due
    }

    /// Forgets every read's time, every wait, a digest's too, every changed row and every reply with nothing read, so
    /// that each shown detail is read at the next tick. The reads on their way stay on their way, and the early reads
    /// each showing has made stay counted: a purge begins no new showing.
    mutating func reset() {
        began = [:]
        limited = [:]
        rowsChanged = []
        notRead = [:]
        digestWaits = [:]
    }
}

extension FleetModel {
    /// A steward's DIGEST.md as the model holds it, once John has asked for it.
    ///
    /// The steward that has no DIGEST.md is `absent`, never `none`: `digests[name] = .none` would read as `Optional.none`
    /// and remove the entry.
    public enum DigestState: Equatable, Sendable {
        /// Asked for, and on its way; or refused with 429, and asked for again when that wait ends.
        case loading
        /// DIGEST.md's text, cut by hera at 32 KiB, and its time.
        case text(StewardDigest)
        /// The steward has no DIGEST.md, or hera could not read it.
        case absent
        /// The ask failed, and why: hera's `error.reason` as it stands, or the offline line when no answer came that
        /// could be read. The detail's Digest section shows it, beside the button John asked by.
        case failed(String)
    }

    /// How long a digest's ask that hera refused with 429 waits before it is made again when the refusal names no
    /// wait, in seconds: a detail's own pace.
    private static let digestAgain: TimeInterval = 30

    // MARK: The reads

    /// Reads the detail of the session `id` (`GET /v1/sessions/{session_id}`) and returns once it has been read.
    ///
    /// No read begins while `mayRead()` says no, while one of this detail is on its way, or within the wait a 429 asked
    /// this detail for. The reply is kept only in the epoch the read began in: after a `forget()` it changes nothing. One
    /// that fails keeps what is held and says why in `detailLines` (`failed(_:of:)`).
    ///
    /// When a read of the snapshot changed the session's row while this read was on its way, what it brought may be the
    /// row as it was: the detail is then read once more, if it is still not as its row is.
    ///
    /// A reply with nothing read of the session's last response (`SessionDetail.lastResponseNotRead`) takes away no
    /// last response already held (`SessionDetail.keeping(_:)`), and makes the detail due again 5 s on, three times in
    /// one showing (`FleetDetailPace`), while hera can read the session (`mayBeReadEarly(_:)`).
    public func loadSession(_ id: String) async {
        let rowChanged = await load(.session(id), .session(id: id)) { reply in
            sessionDetails[id] = reply.keeping(sessionDetails[id])
            if reply.lastResponseNotRead { detailPace.notRead(.session(id), at: now()) }
        }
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
    /// `null`. Of the reply only the digest is kept: the steward's detail stays as its own read left it, and so does
    /// its line, which is of the detail's read alone.
    ///
    /// hera counts the ask against the details' budget like any detail's read (C3.2), so it may refuse John's own ask
    /// with 429. His tap must not vanish: the entry then stays `.loading`, and the ask is made again once, when the wait
    /// the refusal names has ended, or 30 s on when it names none (`loadDueDetails(now:)`). Any other failure, and a
    /// second 429, is a state of its own, `.failed`, with hera's reason or the offline line, which the Digest section
    /// shows beside the button (M6 and G-M28 of the dashboard's whole-branch review). An older gateway's 404
    /// `not_found` removes the entry and reads the snapshot again, alone, as a detail's does.
    ///
    /// No ask begins while `mayRead()` says no, or while one for this steward is on its way or waits to be made again.
    public func readDigest(_ name: String) async {
        guard mayRead(), digests[name] != .loading else { return }
        await askForDigest(name, again: false)
    }

    /// One ask for the DIGEST.md of the steward `name`: John's own, or, `again`, the one made after a 429's wait, which
    /// is not made a third time. The reply is kept only in the epoch the ask began in.
    private func askForDigest(_ name: String, again: Bool) async {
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
            digests[name] = detail.digest.map { .text($0) } ?? .absent
        case .failure where Task.isCancelled:
            // The asking task was cancelled: neither hera nor the network refused, and nothing is said.
            digests[name] = nil
        case .failure(GatewayError.refused(429, let refusal)) where !again:
            // A wait hera names is the steward's detail's too, whose reads it holds as a refused read of its own would;
            // but that wait's end makes the detail due no sooner, since its own read was not the one refused.
            if let wait = refusal.error.retryAfterS {
                detailPace.rateLimited(.steward(name), for: TimeInterval(wait), at: now(), ownRead: false)
            }
            let wait = refusal.error.retryAfterS.map(TimeInterval.init) ?? Self.digestAgain
            detailPace.digestWaits(name, for: wait, at: now())
        case .failure(GatewayError.refused(404, let refusal)) where refusal.error.code == "not_found":
            digests[name] = nil
            await readSnapshot()
        case .failure(GatewayError.refused(_, let refusal)):
            digests[name] = .failed(refusal.error.reason)
        case .failure:
            digests[name] = .failed(offlineLine())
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

    /// A read of the detail `what` failed with `error`. What is held of the detail stays, and its line says why the read
    /// failed.
    ///
    /// A 429 has no line, and holds that detail's reads for its `retry_after_s`, after which the detail, whose own
    /// read it was, is read at the next tick; one that names no wait holds nothing, and the detail is read again at
    /// its 30 s.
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
                detailPace.rateLimited(what, for: TimeInterval(wait), at: now(), ownRead: true)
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

    /// The clock moved to `now`, while the snapshot serves the sessions, since an older gateway has no details (C3.7).
    ///
    /// First each DIGEST.md whose ask hera refused with 429 is asked for again, once, when its wait has ended
    /// (`readDigest(_:)`), while `mayRead()` holds. John's own ask goes before the details: hera counts both against
    /// one budget, which has earned one token by the end of the wait it named, and a detail's read made first would
    /// take it, so that the retry met a second 429 and his tap ended as a failure (G5 of the fix wave's re-review).
    ///
    /// Then each detail that is shown is read again once 30 s have passed since its last read began, at once when it
    /// has not been read since the last `forget()`, when the wait of its own refused read has ended, and 5 s after a
    /// reply that came with nothing read while hera can read the session (`FleetDetailPace.isDue`). One that hera
    /// refuses in its turn is read when its own wait ends.
    func loadDueDetails(now: Date) async {
        guard servesSessions else { return }
        if mayRead() {
            for name in detailPace.digestsDue(at: now) where digests[name] == .loading {
                await askForDigest(name, again: true)
            }
        }
        for what in shownDetails where isShown(what) && detailPace.isDue(what, at: now, mayBeEarly: mayBeReadEarly(what)) {
            await loadDetail(of: what)
        }
    }

    /// Whether hera can read now what the detail `what` came back without: a session's, while its row, the snapshot's
    /// or else the detail's own, is not `unreachable`. hera reads no session of an unreachable host (C3.7), so asking
    /// early for one would spend the details' budget on the same answer.
    private func mayBeReadEarly(_ what: FleetShown) -> Bool {
        guard case .session(let id) = what, let row = session(id) ?? sessionDetails[id]?.session else { return false }
        return row.status != .unreachable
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
