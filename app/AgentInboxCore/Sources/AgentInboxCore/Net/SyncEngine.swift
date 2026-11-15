import Foundation

/// Whether the app hears hera, which the freshness line shows (§5.3, C10.2).
public enum ConnectionState: Equatable, Sendable {
    /// The last sync succeeded, or the stream has carried a frame or a comment since; `lastHeard` is the latest of them.
    case live(lastHeard: Date)
    /// The last sync failed. `lastSynced` is when the device last heard hera, `nil` when it never has.
    case offline(lastSynced: Date?)
}

/// What a sync came to.
public enum SyncOutcome: Equatable, Sendable {
    /// The device caught up to `head`.
    case synced(head: Int)
    /// A `410 resync` replaced the cache (C2.5), and the device then caught up to `head`.
    case resynced(head: Int)
    /// The device waits to be confirmed at hera or approved (C6.3, C6.4); `line` is hera's `error.reason`.
    case pending(line: String)
    /// hera revoked the device, and its store is wiped (§13.7).
    case revoked
    /// hera refused the sync with C11.1's `code`; `line` is its `error.reason`, shown as it stands (C11.0).
    case refused(code: String, line: String)
    /// No listener answered, hera's answer could not be read, the device has not paired, or the store failed: a revoked
    /// device whose wipe failed is offline, and the next sync wipes again.
    case offline
}

/// What one sync page or one frame of the stream changed, for the screens to refresh: `SyncEngine` reports one for each page
/// it applies, a resync's and a revocation's included, and one for each frame of the stream.
public struct SyncChange: Equatable, Sendable {
    /// The ids of the items written.
    public var items: Set<String>
    /// The ids of the chats one of whose messages was written, new or changed (C2.2).
    public var messages: Set<String>
    /// The holds received, in their order (C2.3).
    public var holds: [Hold]
    /// Whether counts were stored (C2.6).
    public var counts: Bool
    /// Whether a health snapshot was stored (C10.1).
    public var health: Bool
    /// Whether the roster was stored (C6.5).
    public var roster: Bool
    /// The alarms raised, in order. An alarm already kept, acknowledged or not, is not raised again.
    public var alarms: [DeviceAlarm]
    /// Whether a `410 resync` replaced the cache (C2.5).
    public var resynced: Bool
    /// Whether hera revoked the device, whose store is now empty (§13.7).
    public var revoked: Bool
    /// hera's `server_time` on the sync page the change applied when that page reaches `head`, the last of a catch-up (C2.4):
    /// only then does the store hold everything hera held when it served the page. `nil` for an earlier page of a catch-up,
    /// which may not yet carry an answer a later page brings, and for a frame of the stream, a resync and a revocation, which
    /// carry none. The answer flow drops an answer whose Undo waits for a sync only by a page served long enough after its
    /// request (ruling on Task 25b's I-2, Task 30b; review 1 of Task 30b).
    public var serverTime: WireTime?
    /// The stream's `fleet` frame (C2.4, CC-52), for the fleet model to judge; `nil` for every other change. Nothing of it is
    /// stored, and it moves no cursor (C1.6).
    public var fleet: FleetFrame?

    public init(
        items: Set<String> = [], messages: Set<String> = [], holds: [Hold] = [], counts: Bool = false, health: Bool = false,
        roster: Bool = false, alarms: [DeviceAlarm] = [], resynced: Bool = false, revoked: Bool = false,
        serverTime: WireTime? = nil, fleet: FleetFrame? = nil
    ) {
        self.items = items
        self.messages = messages
        self.holds = holds
        self.counts = counts
        self.health = health
        self.roster = roster
        self.alarms = alarms
        self.resynced = resynced
        self.revoked = revoked
        self.serverTime = serverTime
        self.fleet = fleet
    }
}

/// Sets the app's badge to the count hera gives (§9.8, C2.6).
public protocol BadgeSetter: Sendable {
    /// Shows `count` on the app's icon, and nothing for 0.
    func set(_ count: Int) async

    /// Asks once for permission to show a badge, when pairing completes.
    func requestAuthorization() async
}

extension BadgeSetter {
    /// Asks for nothing, for a setter that needs no permission.
    public func requestAuthorization() async {}
}

/// Keeps the store in step with hera (§12.6): it catches up with `GET /v1/sync` (C2.4), replaces the cache when hera says it
/// is too far behind (C2.5), follows the stream while the app is in front, and checks the audit chain and the roster on
/// every page (§12.9, §13.3).
///
/// The gateway decides every state and every number (C1.1, C2.6): the engine stores what hera sends, as `InboxStore` keeps
/// it, and composes only the device's own alarms and its line for what it could not read. It sends nothing from the outbox,
/// and touches it only on revocation, whose wipe empties it with everything else the device stored (§9.5, §13.7).
public actor SyncEngine {
    /// The most events a page asks for (C2.4, CC-24).
    private static let pageLimit = 500
    /// How far back a resync reads the history, in days, and the most items a page of it holds (C2.5, C3.2).
    private static let historyDays = 30
    private static let historyPageLimit = 200

    private let client: GatewayClient
    private let store: InboxStore
    private let build: BuildReport
    private let deviceName: String
    private let badge: any BadgeSetter
    private let now: @Sendable () -> Date
    private let sleep: @Sendable (Duration) async throws -> Void
    private let onChange: @Sendable (SyncChange) -> Void

    /// Whether the app hears hera: offline until a sync succeeds.
    public private(set) var connection: ConnectionState
    /// hera's line for the last sync it refused, shown as it stands; `nil` again once a sync succeeds.
    public private(set) var lastRefusalLine: String?
    /// When the device last heard hera: a sync that succeeded, or a frame or comment of the stream. At first, the last sync
    /// of an earlier launch that verified the audit to its head.
    private var lastHeard: Date?
    /// The events and items skipped because they could not be read, since the engine was made or since the last resync,
    /// which replaced whatever they had left stale.
    private var unreadable = 0
    /// Whether `follow()` holds the stream open: a sync that fails meanwhile leaves the connection live while the stream was
    /// heard within its idle bound (M33).
    private var streamOpen = false

    /// `deviceName` names this device in its stranger alarms (§12.9). `now` stamps what the engine records, `sleep` waits out
    /// the reconnection delays, and `onChange` hears each change, on the engine's executor.
    public init(
        client: GatewayClient, store: InboxStore, build: BuildReport, deviceName: String, badge: any BadgeSetter,
        now: @escaping @Sendable () -> Date, sleep: @escaping @Sendable (Duration) async throws -> Void,
        onChange: @escaping @Sendable (SyncChange) -> Void
    ) {
        self.client = client
        self.store = store
        self.build = build
        self.deviceName = deviceName
        self.badge = badge
        self.now = now
        self.sleep = sleep
        self.onChange = onChange
        lastHeard = (try? store.meta(.lastSyncAt, as: WireTime.self))?.date
        connection = .offline(lastSynced: lastHeard)
    }

    /// `Lines.itemsCouldNotBeRead` for the events and items skipped because they could not be read; `nil` while there are
    /// none.
    public var unreadableLine: String? {
        unreadable > 0 ? Lines.itemsCouldNotBeRead(unreadable) : nil
    }

    // MARK: Catching up (C2.4, C2.5)

    /// Catches up: repeats `GET /v1/sync` from the cursor until `next` is `head`, applying each page as it comes, then sets
    /// the badge to the last page's `counts.badge` (§9.8).
    ///
    /// A `410 resync` replaces the cache and goes on from the open items' `head` (C2.5). A `403 device_pending` is `.pending`;
    /// a `403 device_revoked` wipes the store, clears the badge and reports a change with `revoked` (§13.7), and is `.offline`
    /// when the wipe fails. Any other refusal is `.refused`, and its line stays in `lastRefusalLine` until a sync succeeds;
    /// anything else that fails is `.offline`.
    public func syncNow() async -> SyncOutcome {
        do {
            let (head, resynced) = try await catchUp()
            heard()
            lastRefusalLine = nil
            return resynced ? .resynced(head: head) : .synced(head: head)
        } catch {
            return await failed(error)
        }
    }

    /// The pages from the cursor to `head`, applied, and whether a resync came first. One resync at most: a second `410` is a
    /// refusal like any other. Once the events reach `head`, the pages go on from the same cursor with each new checkpoint
    /// while `audit.more` is true, so that one sync verifies the audit to its head (M2); an audit with more whose checkpoint
    /// did not move would be asked again for ever, and stalls.
    private func catchUp() async throws -> (head: Int, resynced: Bool) {
        var resynced = false
        while true {
            let after = try store.cursor()
            let checkpoint = try store.meta(.audit, as: AuditCheckpoint.self) ?? .start
            let page: SyncResponse
            do {
                page = try await client.call(.sync(after: after, limit: Self.pageLimit, auditAfter: checkpoint.seq, build: build))
            } catch let GatewayError.refused(_, body) where body.error.code == "resync" && !resynced {
                try await resync()
                resynced = true
                continue
            }
            // A frame of the stream, or another sync, moved the cursor while the page was on its way: the page may be older
            // than what is stored, so it is read again from the new cursor rather than written over newer snapshots.
            guard try store.cursor() == after else { continue }
            let verified = try applyPage(page, from: checkpoint)
            if page.next == page.head {
                // The events are caught up; the audit goes on while it has more and the page verified some (M2). A page
                // that verified none, since the chain broke or ends before the checkpoint, ends the sync with its alarm.
                if page.audit.more, let verified {
                    guard verified.seq > checkpoint.seq else { throw SyncStalled() }
                    continue
                }
                await badge.set(page.counts.badge)
                return (page.head, resynced)
            }
            guard page.next > after else { throw SyncStalled() }
        }
    }

    /// Applies one page. First the alarms its audit records and its roster call for, so that a failure afterwards finds them
    /// again; then its events, roster, counts, health, cursor and audit checkpoint in one transaction; then, when the audit
    /// was verified to its head, `verifiedAuditAt`, the page's `server_time`, which the journal's retention waits for (§12.9,
    /// §13.7), and `lastSyncAt`. The change it reports carries the page's `server_time` only when the page reaches `head`
    /// (`SyncChange.serverTime`). Returns the checkpoint the page verified, `nil` when it verified none.
    ///
    /// An event of a type this build does not list is skipped, and one that cannot be read is skipped and counted once the
    /// page is written; either way the cursor becomes `next` (C2.4). Roster events are not read: the page's `roster` is the
    /// whole roster.
    @discardableResult
    private func applyPage(_ page: SyncResponse, from checkpoint: AuditCheckpoint) throws -> AuditCheckpoint? {
        var items: [Item] = [], messages: [ChatMessage] = [], holds: [Hold] = [], skipped = 0
        for event in page.events {
            switch event.value?.payload {
            case .item(let item): items.append(item)
            case .message(let message): messages.append(message)
            case .hold(let hold): holds.append(hold)
            case .roster, .unknown: break
            case .undecodable, nil: skipped += 1
            }
        }
        let at = WireTime(date: now())
        let audit = AuditChain.verify(page.audit.records, from: checkpoint, base: page.audit.base, head: page.audit.head)
        let (chainAlarms, verified) = Self.alarms(of: audit, at: at)
        let own = try store.meta(.pairing, as: Pairing.self)?.deviceId
        let alarms = try raise(
            chainAlarms + strangerAlarms(page.audit.records, own: own, at: at) + rosterAlarms(page.roster, own: own, at: at))
        try store.apply(SyncBatch(
            items: items, messages: messages, holds: holds, roster: page.roster, next: page.next, counts: page.counts,
            health: page.health, audit: verified))
        unreadable += skipped
        if let verified, verified.seq >= page.audit.head {
            try store.setMeta(.verifiedAuditAt, page.serverTime)
            try store.setMeta(.lastSyncAt, WireTime(date: now()))
        }
        checkDigests(items)
        onChange(SyncChange(
            items: Set(items.map(\.id)), messages: Set(messages.map(\.chatId)), holds: holds, counts: true,
            health: page.health != nil, roster: true, alarms: alarms,
            serverTime: page.next == page.head ? page.serverTime : nil))
        return verified
    }

    /// Replaces the cache after a `410 resync` (C2.5): the open items, every page of the last 30 days of history, and the
    /// open items' `head` as the cursor, which those items were read with.
    private func resync() async throws {
        var skipped = 0
        let open = try await client.call(.openItems())
        let current = Self.readable(open.items, skipped: &skipped)
        let since = WireTime(date: now().addingTimeInterval(-TimeInterval(Self.historyDays * 86_400)))
        var history: [Item] = []
        var pageCursor: String?
        repeat {
            let page = try await client.call(.history(since: since, limit: Self.historyPageLimit, cursor: pageCursor))
            history += Self.readable(page.items, skipped: &skipped)
            pageCursor = page.nextCursor
        } while pageCursor != nil
        try store.replaceAll(open: current, history: history, head: open.head)
        unreadable = skipped
        checkDigests(current + history)
        onChange(SyncChange(items: Set((current + history).map(\.id)), resynced: true))
    }

    /// The items that decoded, adding those that did not to `skipped`.
    private static func readable(_ items: [Lossy<Item>], skipped: inout Int) -> [Item] {
        let read = items.compactMap(\.value)
        skipped += items.count - read.count
        return read
    }

    /// The outcome of a sync that threw `error`, with the connection offline. A sync cancelled on its way, as the app's
    /// background cancels one, is no news of hera: `.offline` with the connection left as it was (M33).
    private func failed(_ error: any Error) async -> SyncOutcome {
        if error is CancellationError || Task.isCancelled { return .offline }
        guard case let GatewayError.refused(_, body) = error else {
            wentOffline(unlessTheStreamIsHeard: true)
            return .offline
        }
        switch body.error.code {
        case "device_pending":
            wentOffline()
            return .pending(line: body.error.reason)
        case "device_revoked":
            return await revoked()
        default:
            lastRefusalLine = body.error.reason
            wentOffline()
            return .refused(code: body.error.code, line: body.error.reason)
        }
    }

    /// hera revoked the device (C4.4): everything the device stored goes, its badge is cleared, and the change says so, so
    /// that the app discards the keys and shows pairing (§13.7). Only a wipe that worked is reported: one that failed is
    /// `.offline`, which leaves the device its keys, so that the next sync, which hera refuses in the same way, wipes again.
    private func revoked() async -> SyncOutcome {
        do {
            try store.wipe()
        } catch {
            wentOffline()
            return .offline
        }
        unreadable = 0
        lastHeard = nil
        connection = .offline(lastSynced: nil)
        await badge.set(0)
        onChange(SyncChange(revoked: true))
        return .revoked
    }

    // MARK: The live stream (C2.4)

    /// Follows hera until the task is cancelled or `sleep` throws: a sync; when it succeeds, the stream from the cursor,
    /// applied frame by frame until it ends or fails; then `ReconnectPolicy`'s delay, and round again, so that the stream
    /// always reopens after a sync. The delays start again after a stream that lived 60 s.
    public func runLive() async {
        var reconnect = ReconnectPolicy()
        while !Task.isCancelled {
            var lived: Duration?
            switch await syncNow() {
            case .synced, .resynced: lived = await follow()
            case .pending, .revoked, .refused, .offline: break
            }
            do {
                try await sleep(reconnect.delay(afterStreamLived: lived))
            } catch {
                return
            }
        }
    }

    /// Opens the stream after the cursor and applies each frame as it comes; every frame and every comment makes the
    /// connection live. Returns how long the stream was open, or `nil` when it did not open: a refusal of the stream is left
    /// to the next sync, which meets it too (C2.5).
    private func follow() async -> Duration? {
        let opened = now()
        let lines: AsyncThrowingStream<String, any Error>
        do {
            lines = try await client.lines(.stream(after: store.cursor()))
        } catch {
            return nil
        }
        var parser = SSEParser()
        streamOpen = true
        defer { streamOpen = false }
        do {
            for try await line in lines {
                guard let output = parser.feed(line: line) else { continue }
                heard()
                if case .message(let message) = output {
                    try await applyFrame(message)
                }
            }
        } catch {
            // The stream failed, or a frame could not be stored: the next sync reads on from the cursor.
        }
        return .seconds(now().timeIntervalSince(opened))
    }

    /// Applies one frame and reports what it changed: a log event as a page of one, `counts` to the store and the badge,
    /// `health` to the store, and `fleet` to the change alone, which writes nothing to the store and moves no cursor (C1.6,
    /// CC-52). A log event that cannot be read is counted as a sync's is, and its `id:` still moves the cursor, as an event
    /// of a type this build does not list does (CC-15); a `counts`, `health` or `fleet` frame that cannot be read changes
    /// nothing.
    private func applyFrame(_ message: SSEMessage) async throws {
        var change = SyncChange()
        switch try? StreamFrames.decode(message) {
        case .event(let event):
            change = try applyEvent(event)
        case .counts(let counts):
            try store.setMeta(.counts, counts)
            await badge.set(counts.badge)
            change.counts = true
        case .health(let health):
            try store.setMeta(.health, health)
            change.health = true
        case .fleet(let frame):
            change.fleet = frame
        case .other:
            try advanceCursor(to: message.id)
        case nil:
            try advanceCursor(to: message.id)
            if EventType(rawValue: message.event ?? "").isKnown {
                unreadable += 1
            }
        }
        onChange(change)
    }

    /// Applies one event of the stream as a page of one. An event the cursor has passed was applied by a sync, from a
    /// snapshot that may be newer, and is left alone. A roster event updates its device in the stored roster, which is then
    /// watched as a sync's roster is.
    private func applyEvent(_ event: Event) throws -> SyncChange {
        var change = SyncChange()
        guard try event.seq > store.cursor() else { return change }
        var batch = SyncBatch(items: [], messages: [], holds: [], roster: nil, next: event.seq, counts: nil, health: nil, audit: nil)
        switch event.payload {
        case .item(let item):
            batch.items = [item]
            change.items = [item.id]
        case .message(let message):
            batch.messages = [message]
            change.messages = [message.chatId]
        case .hold(let hold):
            batch.holds = [hold]
            change.holds = [hold]
        case .roster(let device):
            var roster = try store.meta(.roster, as: [Device].self) ?? []
            if let index = roster.firstIndex(where: { $0.deviceId == device.deviceId }) {
                roster[index] = device
            } else {
                roster.append(device)
            }
            let own = try store.meta(.pairing, as: Pairing.self)?.deviceId
            change.alarms = try raise(rosterAlarms(roster, own: own, at: WireTime(date: now())))
            batch.roster = roster
            change.roster = true
        case .unknown, .undecodable:
            break
        }
        try store.apply(batch)
        if case .undecodable = event.payload {
            unreadable += 1
        }
        checkDigests(batch.items)
        return change
    }

    /// Moves the cursor to `id`, a frame's `id:`, which is its event's seq (CC-15), when that is past it.
    private func advanceCursor(to id: String?) throws {
        guard let seq = id.flatMap({ Int($0) }), try seq > store.cursor() else { return }
        try store.setMeta(.cursor, seq)
    }

    // MARK: Alarms (§12.9, §13.3)

    /// The alarms of an audit verdict, and the checkpoint to keep: the last record verified, or `nil` after a break, which
    /// keeps the stored one so that the next sync checks the same records again.
    private static func alarms(of verdict: AuditVerdict, at: WireTime) -> (alarms: [DeviceAlarm], verified: AuditCheckpoint?) {
        switch verdict {
        case .ok(let checkpoint):
            return ([], checkpoint)
        case .broken(let seq):
            return ([.chainBroken(seq: seq, at: at)], nil)
        case .prunedPastCheckpoint(let seq, let then):
            let (alarms, verified) = Self.alarms(of: then, at: at)
            return ([.chainPruned(seq: seq, at: at)] + alarms, verified)
        case .endsBeforeCheckpoint(let seq):
            return ([.chainRewound(seq: seq, at: at)], nil)
        }
    }

    /// One alarm for each record attributed to this device whose answer or message id the journal lacks, by the first such
    /// id. Without a stored pairing the device has no id of its own, and nothing is attributed to it.
    private func strangerAlarms(_ records: [AuditSummary], own: String?, at: WireTime) throws -> [DeviceAlarm] {
        guard let own else { return [] }
        return try Strangers.find(records, ownDeviceId: own, journal: store).compactMap { record in
            try [record.answerId, record.messageId].compactMap { $0 }.first { try !store.contains($0) }
                .map { DeviceAlarm.stranger(id: $0, deviceName: deviceName, at: at) }
        }
    }

    /// While no devices are known, which is until the first successful sync after a pairing, `roster` is taken whole as the
    /// known devices and raises nothing; afterwards each active device that is neither known nor this one is unseen.
    private func rosterAlarms(_ roster: [Device], own: String?, at: WireTime) throws -> [DeviceAlarm] {
        guard let known = try store.meta(.knownDevices, as: Set<String>.self) else {
            try store.setMeta(.knownDevices, roster.map(\.deviceId).sorted())
            return []
        }
        return RosterWatch.unseen(roster, known: known, ownDeviceId: own ?? "").map { DeviceAlarm.unseen($0, at: at) }
    }

    /// Keeps each alarm whose id is not kept yet, and returns those in order: one finding raises one alarm, however many
    /// syncs find it again.
    private func raise(_ alarms: [DeviceAlarm]) throws -> [DeviceAlarm] {
        guard !alarms.isEmpty else { return [] }
        var kept = Set(try store.alarms().map(\.id))
        var raised: [DeviceAlarm] = []
        for alarm in alarms where kept.insert(alarm.id).inserted {
            try store.raise(alarm)
            raised.append(alarm)
        }
        return raised
    }

    // MARK: The connection

    /// hera was heard now: the connection is live.
    private func heard() {
        let at = now()
        lastHeard = at
        connection = .live(lastHeard: at)
    }

    /// The last sync failed: the connection is offline since the device last heard hera. A sync that no listener answered,
    /// `unlessTheStreamIsHeard`, leaves it live while this engine's stream is open and was heard within its idle bound, the
    /// time the transport gives it before it counts as lost: the stream is the better witness, and its end, or the sync
    /// after it, says when hera is gone (M33). A refusal is hera's answer, whose line shows, whatever the stream does.
    private func wentOffline(unlessTheStreamIsHeard: Bool = false) {
        if unlessTheStreamIsHeard, streamOpen, let lastHeard, now().timeIntervalSince(lastHeard) < Self.streamHeardWithin {
            return
        }
        connection = .offline(lastSynced: lastHeard)
    }

    /// How long an open stream counts as heard after its last frame or comment: `PinnedTransport.streamIdleTimeout`, four of
    /// the gateway's 15-second keepalives (C2.4).
    private static let streamHeardWithin = TimeInterval(PinnedTransport.streamIdleTimeout.components.seconds)

    /// C5.1's check, in a debug build: the digest the device computes for each item it stored is the `display_digest` hera
    /// served, or the build stops here. A withheld item, a Positron item among them, has no digest to compute.
    private func checkDigests(_ items: [Item]) {
        #if DEBUG
        for item in items {
            if let computed = DisplayDigest.compute(for: item), computed != item.displayDigest {
                assertionFailure("C5.1: the display_digest of \(item.id) is not the digest the device computes")
            }
        }
        #endif
    }
}

/// A sync page whose `next` neither reached `head` nor moved past the cursor: asking again from the same cursor would loop.
private struct SyncStalled: Error {}
