import AgentInboxCore
import SwiftUI
import UniformTypeIdentifiers

/// The health view (§5.3, C10.1, C10.2), which the freshness line opens: whether the stream can be trusted, and why not.
///
/// First the freshness line itself, a second at a time, over `as of {HH:mm:ss}`, the time of hera's snapshot; then the device's
/// alarms that stand, each with Acknowledge (§12.9), which the line's `{n} alarms` leads to (ruling on F2); then the whole
/// snapshot, in C10.1's order: the gateway, the scanner, the hosts, the sources, each of the fleet's three readers that reads
/// `unreadable` with its failure line under it (C10.2; `HealthLines.fleetSourceFailure`), the writes, with `Clear the breaker`
/// while it is tripped, the router copy, with `Review router`, the notifier, the executors, the builds, with `Review builds`,
/// and the day's reconciliation. A section the gateway left out of its snapshot shows nothing of itself, and before the first
/// sync none of them shows; the two reviews are offered all the same, since each reads hera for itself.
///
/// Then "This device" (§13.1, §13.3, §14.3): its name and id, `Secure Enclave` or `software`, the first 16 hex of the SHA-256
/// of its `sig` and `roster` points (`InboxApp.thisDevice()`), `Listener: LAN` or `Listener: WireGuard` for the listener that
/// answered last, read again at each update, its build's commit and `This build expires in {n} days`. Then the roster, with
/// Approve on a device that waits for it and Revoke, once John has confirmed `Revoke {name}?`, on any other but this one and
/// those revoked already, each signed with `roster`, so that Face ID asks each time (C3.6, C4.4; `RosterModel`); and Export
/// time log, which shares `agent-inbox-times.json` (§6.12). Each time carries its day and month when it is not today's
/// (`Lines.dated`; ruling on Task 36's health times).
///
/// Every word of the gateway's shows as it was sent (C0.4), and the device's own come from `Lines` (C11.0). A roster act hera
/// took is followed by a sync, which brings the roster and the breaker as hera now has them (C2.4).
struct HealthView: View {
    let app: InboxApp
    @Binding var path: [Destination]

    /// The roster's acts for the pairing in force (`InboxApp.rosterModel()`).
    @State private var roster: RosterModel?
    /// This device's keys and their fingerprints, read once the view appears.
    @State private var device: DeviceSummary?
    /// The listener that answered last, read again at each update.
    @State private var listener: Listener?
    /// The device John asked to revoke and has not yet confirmed.
    @State private var revoking: Device?
    /// The device John asked to approve whose roster key the login password alone guards, not yet confirmed (C11.7).
    @State private var approving: Device?
    /// Whether a roster act is on its way, so that a second tap sends nothing more.
    @State private var acting = false
    /// Where the roster's line goes: beside the breaker, or under the roster.
    @State private var lastAct: RosterAct?

    init(app: InboxApp, path: Binding<[Destination]>) {
        self.app = app
        _path = path
        _roster = State(initialValue: app.rosterModel())
    }

    var body: some View {
        Form {
            freshness
            // The alarms that stand come first, where the freshness line's `{n} alarms` leads (ruling on F2).
            alarms
            if let health = app.health {
                readsAndWrites(health)
            }
            routerCopy(app.health?.routerCopy)
            if let health = app.health {
                notifierAndExecutors(health)
            }
            builds(app.health?.builds ?? [])
            if let reconciliation = app.health?.reconciliation {
                reconciliationSection(reconciliation)
            }
            thisDevice
            rosterSection
            Section {
                ShareLink(item: TimeLogFile(timing: app.timing), preview: SharePreview(Lines.exportTimeLog)) {
                    Text(verbatim: Lines.exportTimeLog)
                }
            }
        }
        .navigationTitle(Text(verbatim: Lines.health))
        .navigationBarTitleDisplayMode(.inline)
        .confirmationDialog(
            Text(verbatim: revoking.map { Lines.confirmRevoke($0.name) } ?? ""), isPresented: revokeConfirming,
            titleVisibility: .visible, presenting: revoking
        ) { device in
            Button(role: .destructive) {
                revoke(device)
            } label: {
                Text(verbatim: Lines.revoke)
            }
            Button(role: .cancel) {
                revoking = nil
            } label: {
                Text(verbatim: Lines.cancel)
            }
        }
        .confirmationDialog(
            Text(verbatim: approving?.approvalConfirmation ?? ""), isPresented: approveConfirming, titleVisibility: .visible,
            presenting: approving
        ) { device in
            Button {
                approve(device)
            } label: {
                Text(verbatim: Lines.approve)
            }
            Button(role: .cancel) {
                approving = nil
            } label: {
                Text(verbatim: Lines.cancel)
            }
        }
        .task { device = await app.thisDevice() }
        .task(id: app.updates) { listener = await app.client?.listener }
    }

    // MARK: The line and the snapshot (C10.1, C10.2)

    /// The freshness line, a second at a time, over the time of hera's snapshot.
    private var freshness: some View {
        Section {
            TimelineView(.periodic(from: .now, by: 1)) { _ in
                Text(verbatim: app.freshness)
                    .font(.subheadline)
            }
        } footer: {
            if let at = app.health?.at {
                Text(verbatim: Lines.asOf(hms(at)))
            }
        }
    }

    /// What hera reads and whether it writes: the gateway, the scanner, the hosts, the sources and the writes, each as the
    /// snapshot has it.
    @ViewBuilder
    private func readsAndWrites(_ health: Health) -> some View {
        if let gateway = health.gateway {
            Section {
                Field(Lines.environment, gateway.env)
                Field(Lines.commit, Lines.shortCommit(gateway.commit), mono: true)
                if let started = gateway.startedAt {
                    Field(Lines.started, hm(started))
                }
            } header: {
                Text(verbatim: Lines.gateway)
            }
        }
        if let scanner = health.scanner {
            Section {
                if let lastPass = scanner.lastPassAt {
                    Field(Lines.lastPass, hms(lastPass))
                }
                Field(Lines.lastPassSucceeded, yesOrNo(scanner.lastPassOk))
                Field(Lines.silentFor, Lines.seconds(scanner.silentS))
                if !scanner.hostsOk.isEmpty {
                    Field(Lines.hostsReached, Lines.list(scanner.hostsOk))
                }
                if !scanner.hostsFailed.isEmpty {
                    Field(Lines.hostsFailed, Lines.list(scanner.hostsFailed))
                }
            } header: {
                Text(verbatim: Lines.scanner)
            }
        }
        if let hosts = health.hosts, !hosts.isEmpty {
            Section {
                ForEach(Array(hosts.enumerated()), id: \.offset) { _, host in
                    Field(host.host, Lines.hostHealth(
                        reachable: host.reachable, since: host.since.map(hm), open: host.openItems,
                        blocking: host.blockingItems))
                }
            } header: {
                Text(verbatim: Lines.hosts)
            }
        }
        if let sources = health.sources, !sources.isEmpty {
            Section {
                ForEach(sources.sorted { $0.key < $1.key }, id: \.key) { source in
                    Field(source.key, source.value)
                    // One of the fleet's three readers that cannot be read says what that leaves out (C10.2).
                    if let failure = HealthLines.fleetSourceFailure(source.key, state: source.value) {
                        Text(verbatim: failure)
                            .font(.footnote)
                    }
                }
            } header: {
                Text(verbatim: Lines.sources)
            }
        }
        if let writes = health.writes {
            writesSection(writes)
        }
    }

    /// The notifier and the calls in flight on each path, as the snapshot has them.
    @ViewBuilder
    private func notifierAndExecutors(_ health: Health) -> some View {
        if let notifier = health.notifier {
            Section {
                Field(Lines.state, Lines.stateSince(notifier.state, since: notifier.since.map(hm), cause: nil))
                Field(Lines.sentToday, String(notifier.sentToday))
                Field(Lines.limit, String(notifier.limit))
                Field(Lines.mode, notifier.mode)
            } header: {
                Text(verbatim: Lines.notifier)
            }
        }
        if let executors = health.executors, !executors.isEmpty {
            Section {
                ForEach(executors.sorted { $0.key < $1.key }, id: \.key) { executor in
                    Field(executor.key, String(executor.value))
                }
            } header: {
                Text(verbatim: Lines.executors)
            }
        }
    }

    /// Whether answers can be carried out: `enabled`, the kill switch, the breaker with `Clear the breaker` while it is
    /// tripped, and each path paused for a cause of its own (C10.1, §13.9, §13.10).
    private func writesSection(_ writes: Writes) -> some View {
        Section {
            Field(Lines.writesEnabled, yesOrNo(writes.enabled))
            Field(Lines.killSwitch, writes.killSwitch ? Lines.on : Lines.off)
            Field(Lines.breaker, Lines.stateSince(
                writes.breaker.tripped ? Lines.tripped : Lines.notTripped, since: writes.breaker.since.map(hm),
                cause: writes.breaker.cause))
            ForEach(Array(writes.paused.enumerated()), id: \.offset) { _, paused in
                Field(paused.path, Lines.stateSince(Lines.paused, since: paused.since.map(hm), cause: paused.cause))
            }
            if writes.breaker.tripped {
                Button {
                    act(.breaker) { await $0.resetBreaker() }
                } label: {
                    Text(verbatim: Lines.clearTheBreaker)
                }
                .disabled(acting)
            }
            if lastAct == .breaker, let line = roster?.line {
                Text(verbatim: line)
                    .font(.footnote)
            }
        } header: {
            Text(verbatim: Lines.writes)
        }
    }

    /// The router copy the gateway runs (§12.1), and `Review router`.
    private func routerCopy(_ copy: RouterCopy?) -> some View {
        Section {
            if let copy {
                Field(Lines.commit, Lines.shortCommit(copy.commit), mono: true)
                if let approvedAt = copy.approvedAt {
                    Field(Lines.approved, hm(approvedAt))
                }
                Field(Lines.commitsSince, String(copy.commitsSince))
                Field(Lines.filesChanged, String(copy.filesChanged))
                Field(Lines.drift, yesOrNo(copy.drift))
                Field(Lines.capabilities, Lines.capabilityNames(copy.capabilities))
            }
            review(Lines.reviewRouter, .router)
        } header: {
            Text(verbatim: Lines.routerCopy)
        }
    }

    /// Each device's build and how its last refresh went (§14.3), and `Review builds`.
    private func builds(_ builds: [BuildHealth]) -> some View {
        Section {
            ForEach(Array(builds.enumerated()), id: \.offset) { _, build in
                Field(build.name, Lines.shortCommit(build.commit), mono: true)
                Field(Lines.approved, yesOrNo(build.approved))
                if let expires = build.profileExpiresAt {
                    Field(Lines.profileExpiresIn, Lines.days(BuildExpiry.daysLeft(expires: expires.date, now: app.now())))
                }
                if let refresh = build.lastRefresh {
                    Field(Lines.lastRefresh, Lines.refreshOutcome(
                        status: refresh.status, at: refresh.at.map(hm), cause: refresh.cause))
                }
            }
            review(Lines.reviewBuilds, .builds)
        } header: {
            Text(verbatim: Lines.builds)
        }
    }

    /// The day's reconciliation of Discord pages against the app's items (§5.4, §12.10): its line, then what else it counts.
    private func reconciliationSection(_ reconciliation: Reconciliation) -> some View {
        Section {
            if let line = HealthLines.reconciliation(reconciliation) {
                Text(verbatim: line)
            }
            Field(Lines.date, reconciliation.date)
            Field(Lines.missing, String(reconciliation.missing))
            Field(Lines.appOnly, String(reconciliation.appOnly))
        } header: {
            Text(verbatim: Lines.reconciliation)
        }
    }

    /// A review's button, which opens it over the health view.
    private func review(_ title: String, _ kind: ReviewModel.Kind) -> some View {
        Button {
            guard path.last == .health else { return }
            path.append(.review(kind))
        } label: {
            Text(verbatim: title)
        }
    }

    // MARK: This device, the roster and the alarms (§12.9, §13.1, §13.3, §14.3, C3.6, C6.5)

    /// This device as its pairing names it, its keys, the listener that answered last and its build.
    private var thisDevice: some View {
        Section {
            if let pairing = app.pairing {
                Field(Lines.name, pairing.name)
                Field(Lines.id, pairing.deviceId, mono: true)
            }
            if let device {
                Field(Lines.keys, Lines.keyStorage(device.keyStorage))
                Field(Lines.sigKey, device.sigFingerprint, mono: true)
                Field(Lines.rosterKey, device.rosterFingerprint, mono: true)
            }
            if let listener {
                Text(verbatim: Lines.listener(listener))
            }
            Field(Lines.build, Lines.shortCommit(app.build.commit), mono: true)
            if let expires = app.build.profileExpiresAt {
                let days = BuildExpiry.daysLeft(expires: expires.date, now: app.now())
                Text(verbatim: days == 0 ? Lines.buildHasExpired : Lines.buildExpires(days: days))
            }
        } header: {
            Text(verbatim: Lines.thisDevice)
        }
    }

    /// The roster as the last sync gave it, each device with the acts that apply to it, and why the last of them failed.
    @ViewBuilder
    private var rosterSection: some View {
        if !app.roster.isEmpty {
            Section {
                ForEach(app.roster, id: \.deviceId) { device in
                    rosterRow(device)
                }
                if lastAct == .roster, let line = roster?.line {
                    Text(verbatim: line)
                        .font(.footnote)
                }
            } header: {
                Text(verbatim: Lines.roster)
            }
        }
    }

    /// A device on the roster: Approve while it is pending and awaits a device's approval alone (C6.5's `awaiting`;
    /// `Device.awaitsADevicesApproval`, M53), confirmed first with `Lines.loginPasswordOnly` for a device whose roster key the
    /// login password alone guards (C11.7), and Revoke unless it is this device or revoked already.
    private func rosterRow(_ device: Device) -> some View {
        let isThisDevice = device.deviceId == app.pairing?.deviceId
        return VStack(alignment: .leading, spacing: 8) {
            Text(verbatim: device.name)
            Text(verbatim: Lines.rosterDevice(
                platform: device.platform, state: device.state.rawValue, keyStorage: device.keyStorage,
                rosterGuard: device.rosterGuard, isThisDevice: isThisDevice))
                .font(.footnote)
                .foregroundStyle(Theme.secondary)
            HStack(spacing: 8) {
                if device.awaitsADevicesApproval {
                    Button {
                        if device.approvalConfirmation != nil { approving = device } else { approve(device) }
                    } label: {
                        Text(verbatim: Lines.approve)
                            .frame(minWidth: 44, minHeight: 44)
                    }
                    .buttonStyle(.bordered)
                }
                if !isThisDevice, device.state != .revoked {
                    Button(role: .destructive) {
                        revoking = device
                    } label: {
                        Text(verbatim: Lines.revoke)
                            .frame(minWidth: 44, minHeight: 44)
                    }
                    .buttonStyle(.bordered)
                }
            }
            .disabled(acting)
        }
    }

    /// The device's alarms that stand, each with Acknowledge, identified `alarm-<id>`.
    @ViewBuilder
    private var alarms: some View {
        if !app.alarms.isEmpty {
            Section {
                ForEach(app.alarms) { alarm in
                    VStack(alignment: .leading, spacing: 8) {
                        Text(verbatim: alarm.text)
                        Text(verbatim: Lines.since(hm(alarm.raisedAt)))
                            .font(.footnote)
                            .foregroundStyle(Theme.secondary)
                        Button {
                            app.acknowledge(alarm)
                        } label: {
                            Text(verbatim: Lines.acknowledge)
                                .frame(minWidth: 44, minHeight: 44)
                        }
                        .buttonStyle(.bordered)
                    }
                    .accessibilityElement(children: .contain)
                    .accessibilityIdentifier("alarm-\(alarm.id)")
                }
            } header: {
                Text(verbatim: Lines.alarms)
            }
        }
    }

    // MARK: Acts

    private var revokeConfirming: Binding<Bool> {
        Binding(get: { revoking != nil }, set: { if !$0 { revoking = nil } })
    }

    /// Revokes `device`, which John has confirmed.
    private func revoke(_ device: Device) {
        revoking = nil
        act(.roster) { await $0.revoke(device) }
    }

    private var approveConfirming: Binding<Bool> {
        Binding(get: { approving != nil }, set: { if !$0 { approving = nil } })
    }

    /// Approves `device`; one whose roster key the login password alone guards comes here once John has confirmed.
    private func approve(_ device: Device) {
        approving = nil
        act(.roster) { await $0.approve(device) }
    }

    /// Makes one roster act, which Face ID asks for, one at a time; once hera has taken it, a sync brings the roster and the
    /// breaker as hera now has them.
    private func act(_ place: RosterAct, _ call: @escaping @MainActor (RosterModel) async -> Bool) {
        guard let roster, !acting else { return }
        acting = true
        lastAct = place
        Task {
            if await call(roster) { await app.syncRequested() }
            acting = false
        }
    }

    // MARK: Values

    /// `HH:mm`, with its day and month before it when it is not today's.
    private func hm(_ time: WireTime) -> String {
        Lines.dated(time.date, now: app.now(), app.timeZone)
    }

    /// `HH:mm:ss`, with its day and month before it when it is not today's.
    private func hms(_ time: WireTime) -> String {
        Lines.dated(time.date, now: app.now(), app.timeZone, seconds: true)
    }

    /// `Yes`, `No`, or a dash for a field the snapshot gives as null (F19).
    private func yesOrNo(_ value: Bool?) -> String {
        Lines.yesOrNo(value)
    }
}

/// Where a roster act was made from, so that its line shows beside it.
private enum RosterAct {
    case breaker, roster
}

/// A name and its value, the value as the snapshot or the device gives it, in SF Mono for an id, a commit or a fingerprint.
private struct Field: View {
    let name: String
    let value: String
    let mono: Bool

    init(_ name: String, _ value: String, mono: Bool = false) {
        self.name = name
        self.value = value
        self.mono = mono
    }

    var body: some View {
        LabeledContent {
            Text(verbatim: value)
                .font(mono ? Theme.mono : .body)
        } label: {
            Text(verbatim: name)
        }
    }
}

/// The time log's records as the file that Export time log shares, `agent-inbox-times.json` (§6.12, `TimingLog.export()`),
/// read when John shares it. They hold ids, words of the contracts' lists and numbers, never an item's text (C1.6).
private struct TimeLogFile: Transferable {
    let timing: TimingLog

    static var transferRepresentation: some TransferRepresentation {
        DataRepresentation(exportedContentType: .json) { file in
            try file.timing.export()
        }
        .suggestedFileName("agent-inbox-times.json")
    }
}
