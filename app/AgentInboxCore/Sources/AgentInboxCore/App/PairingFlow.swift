import CryptoKit
import Foundation
import Observation

/// Where a pairing is (C6): waiting for a code; posting the device's keys; showing the comparison code; waiting for hera's
/// terminal, with the line that says so; paired; or failed, with the line that says why.
public enum PairingStep: Equatable, Sendable {
    case scan, posting, confirm(code: String), waiting(line: String), paired, failed(line: String)
}

/// Opens a connection to hera's LAN listener, in the foreground, which raises the Local Network prompt the first time
/// (§13.1, C6.2), and says whether it reached the listener. It answers in bounded time, so that a pairing always goes on.
public protocol LocalNetworkProbing: Sendable {
    func probe(_ endpoint: HostPort) async -> Bool
}

/// Pairs the device with the gateway whose QR code John scanned, or whose link was opened or pasted on a Mac (§13.1, §13.3;
/// C4.4, C4.6, C6; CC-29 to CC-32).
///
/// `handle(_:)` takes the code's link: it parses it for the build's gateway, probes the LAN listener, takes keys hera has
/// never enrolled, posts them, and checks hera's comparison code against its own. `awaitConfirmation()` then polls
/// `GET /v1/sync` every 2 s while John confirms the code at hera's terminal, which takes hera's factor there (`localauth`,
/// John's decision 18), and ends at `.paired` once hera takes the device, or at `.failed`.
///
/// The pairing's calls sign with the keys the attempt pairs with, under `pair:` and then the device id of hera's 202, so that
/// the polls are signed with keys hera holds; the key ring adopts a later pairing's staged keys only at `.paired`
/// (`KeyRing.commitPairing()`), and drops them on every way an attempt fails (`KeyRing.discardPairing()`): until then the
/// pairing in force, its keys and its stored record stay as they were (ruling 10b). Once hera has taken the device, the
/// pairing in force ends before the commit, and a revocation of it on its way, or one it meets as it ends, runs to its end,
/// so that nothing of it discards the keys hera took or wipes the pairing kept for them
/// (`InboxApp.endPairingInForce(before:)`). The staged keys live in memory, so a relaunch between the 202 and `.paired`
/// starts the pairing over, and hera drops the pending device 10 minutes on. Keys a revocation could not discard
/// (`MetaKey.keysToDiscard`) are discarded before any keys are taken, so that a pairing never takes revoked keys (ruling on
/// Task 31's keys, Task 35b).
///
/// When the stored pairing has the code's pin and Face ID's enrolment has changed since it (the `faceid` alarm was raised for
/// the enrolment saved then, acknowledged or not, or a change of a Mac's companions is kept past that alarm's pruning;
/// `InboxApp.guardChangedSincePairing`), the link is a rekey (C6.4): the same `sig`, a new `roster`, signed
/// `<device>.sig`. hera keeps the device active meanwhile, so the rekey ends when the device's own roster entry holds the new
/// `roster` key, which hera puts there at the terminal's confirmation (C6.5's `rekey_pending`). The device stays the same, so
/// its connection, and the flow with every write it tracks, stays too.
///
/// A link that comes while an attempt runs replaces it once it parses, unless it is the same link again, which is left alone,
/// or the attempt is past hera's confirmation and keeping its keys, which nothing stops; a link that does not parse leaves
/// the attempt as it is (ruling on Task 31's links, Task 35b).
@MainActor @Observable
public final class PairingFlow {
    public let app: InboxApp
    public private(set) var step: PairingStep = .scan
    /// The comparison code as the screen shows it, `239 620`, from the matching 202 until the attempt ends: it stays beside
    /// the waiting line, so that John can compare it with the terminal's until he confirms (C6.3).
    public private(set) var comparisonCode: String?
    /// Beside the code, from a rekey's matching 202 until the attempt ends: the line that says its new `roster` key is under
    /// a weaker guard than the one it replaces (`Lines.rosterGuardWeakened(_:was:)`), so that John sees it before he
    /// confirms at hera; `nil` otherwise (C4.4).
    public private(set) var guardNotice: String?
    /// On a Mac, beside the code, from the matching 202 until the attempt ends: the gateway the attempt's link names and its
    /// two listeners (`Lines.pairingLinkGateway(_:)`), so that John can compare them with hera's terminal, since any process
    /// on a Mac can open or paste a link; `nil` on an iPhone and an iPad.
    public private(set) var linkGateway: String?

    @ObservationIgnored private let probe: any LocalNetworkProbing
    /// The attempt in flight, from a link that parses to `.paired` or a failure.
    @ObservationIgnored private var attempt: Attempt?

    /// How often the confirmation is polled (C6.3).
    private static let pollInterval: Duration = .seconds(2)
    /// How long hera keeps a pending device after its POST (C6.3).
    private static let pendingLifetime: TimeInterval = 600
    /// The most events a poll's page asks for (C2.4, CC-24).
    private static let pageLimit = 500

    public init(app: InboxApp, probe: any LocalNetworkProbing) {
        self.app = app
        self.probe = probe
    }

    /// Starts pairing with the code `url` carries, through to the comparison code (`.confirm`), or to the line that stops it.
    ///
    /// The link is parsed for the build's gateway (C4.6): a Simulator build refuses a production code with
    /// `Lines.simulatorRefused`, a Mac's Debug build with `Lines.macDebugGivenProductionCode`, a device build and a Mac's
    /// Release build a development one with `Lines.codeForTheDevelopmentGateway`, and a malformed or expired code is
    /// `Lines.pairCodeInvalid`. Then the LAN listener is probed, which raises the Local Network prompt (§13.1); the keys are
    /// taken (fresh ones, staged, once any key may have been enrolled: a stored pairing's, or keys the keychain holds
    /// without one, as after a delete and reinstall; for a rekey the enrolled `sig` and a new `roster`); and `PairBody` goes
    /// (CC-31), declaring the guard the `roster` key was made under (`roster_guard`, C6.2). A 202 whose comparison code
    /// differs from the device's own is `Lines.pairingCodesDiffer`; a match stores that guard and its enrolment now
    /// (`Platform.enrolmentState(of:)`: Face ID's, a Mac's Touch ID's or Apple Watch's) and shows the code. A refusal shows
    /// hera's line; no listener answering shows `Lines.pairingCertificateMismatch` for a certificate the code does not pin,
    /// else `Lines.pairingHeraDidNotAnswer` when the probe reached the LAN listener and `Lines.allowLocalNetwork` when it
    /// did not.
    ///
    /// The link is parsed before an attempt in flight ends: one the build refuses, malformed or expired, leaves that attempt
    /// to go on, and shows its line only when no attempt runs (ruling on Task 31's links, Task 35b). Keys a revocation could
    /// not discard go before any keys are taken (`InboxApp.discardKeysLeftOver()`), and while they cannot go, the pairing
    /// takes fresh keys, never the keychain's.
    public func handle(_ url: URL) async {
        if let current = attempt, current.committing || current.link == url { return }
        let invite: PairingInvite
        do {
            invite = try PairingInvite.parse(url, now: app.now(), buildEnv: app.platform.env)
        } catch {
            if attempt == nil { fail(line(refusing: error)) }
            return
        }
        if let current = attempt { end(current) }
        let attempt = Attempt(link: url)
        self.attempt = attempt
        comparisonCode = nil
        guardNotice = nil
        linkGateway = nil
        show(.posting)
        attempt.probed = await probe.probe(invite.lan)
        guard self.attempt === attempt else { return }
        let leftOver = app.discardKeysLeftOver()
        let stored = try? app.store.meta(.pairing, as: Pairing.self)
        let rekeyOf = stored.flatMap { $0.pin == invite.pin && app.guardChangedSincePairing ? $0.deviceId : nil }
        let keys: DeviceKeys
        do {
            // On the main actor, so that no other attempt stages keys between this one's and its commit.
            if rekeyOf != nil {
                keys = try app.keys.keysForRekey()
            } else {
                let enrolledBefore = leftOver || stored?.keysEnrolled == true || keychainHoldsKeys()
                keys = try app.keys.keysForPairing(enrolledBefore: enrolledBefore)
            }
        } catch is TouchIDUnavailable {
            fail(Lines.touchIDUnavailable)
            return
        } catch {
            fail(Lines.pairingKeysUnusable)
            return
        }
        let body = PairBody(
            code: invite.code, name: app.platform.deviceName, platform: app.platform.platformName, model: app.platform.model,
            os: app.platform.os, keyStorage: keys.storage.rawValue, rosterGuard: keys.rosterGuard.rawValue,
            sigKey: RequestSigning.base64url(keys.sig.publicKeyX963),
            rosterKey: RequestSigning.base64url(keys.roster.publicKeyX963), build: app.build, rekey: rekeyOf)
        let transport = app.platform.transport(pairing(invite, deviceId: rekeyOf ?? ""))
        let client = GatewayClient(
            transport: transport, identity: PairingSession(id: rekeyOf, held: keys), journal: nil, now: app.now)
        let postedAt = app.now()
        let accepted: PairAccepted
        do {
            accepted = try await client.call(.pair(body))
        } catch {
            guard self.attempt === attempt else { return }
            fail(Self.line(for: error, probed: attempt.probed))
            return
        }
        guard self.attempt === attempt else { return }
        let expected = ComparisonCode.compute(code: invite.code, sigKey: body.sigKey, rosterKey: body.rosterKey, pin: invite.pin)
        guard accepted.comparisonCode == expected else {
            fail(Lines.pairingCodesDiffer)
            return
        }
        // The gateway that answered is the build's own (C4.6), whatever the link said: a Release build never pairs with the
        // development gateway, nor a Debug build of a Mac with production.
        guard accepted.env == app.platform.env.rawValue else {
            let other: GatewayEnv = app.platform.env == .prod ? .dev : .prod
            fail(line(refusing: PairingInviteError.wrongEnvironment(GatewayEnv(rawValue: accepted.env) ?? other)))
            return
        }
        let state = app.platform.enrolmentState(of: keys.rosterGuard)
        let stateBefore = try? app.store.meta(.faceIDState, as: Data.self)
        let rosterGuardBefore = try? app.store.meta(.rosterGuard, as: RosterGuard.self)
        try? app.store.setMeta(.faceIDState, state)
        try? app.store.setMeta(.rosterGuard, keys.rosterGuard)
        attempt.accepted = Accepted(
            pairing: pairing(invite, deviceId: accepted.deviceId), keys: keys, rekey: rekeyOf != nil, transport: transport,
            postedAt: postedAt, faceIDState: state, faceIDStateBefore: stateBefore, rosterGuard: keys.rosterGuard,
            rosterGuardBefore: rosterGuardBefore)
        let shown = ComparisonCode.display(expected)
        comparisonCode = shown
        if app.platform.isMac { linkGateway = Lines.pairingLinkGateway(invite) }
        let replaced = rosterGuardBefore ?? .biometry
        if rekeyOf != nil, RosterGuardChoice.isWeaker(keys.rosterGuard, than: replaced) {
            guardNotice = Lines.rosterGuardWeakened(keys.rosterGuard, was: replaced)
        }
        show(.confirm(code: shown))
    }

    /// The link of the attempt in flight, from a link that parses to `.paired` or a failure; `nil` while none runs.
    var linkInFlight: URL? {
        attempt?.link
    }

    /// Takes text pasted on a Mac's pairing screen (C6.1): a pairing link, its surrounding whitespace trimmed
    /// (`DeepLink.pastedPairingLink(_:)`), goes to `InboxApp.open(_:)` as an opened link does, so that the question about
    /// replacing a kept pairing applies to it too; any other text is `Lines.notAPairingLink` while no attempt runs, and leaves
    /// an attempt that runs as it is.
    public func pasted(_ text: String) async {
        guard let url = DeepLink.pastedPairingLink(text) else {
            if attempt == nil { fail(Lines.notAPairingLink) }
            return
        }
        await app.open(url)
    }

    /// Waits for hera's terminal after a matching 202: polls `GET /v1/sync` every 2 s, signed with the attempt's keys under
    /// the 202's device id, and shows hera's line (`.waiting`) while it answers `device_pending`, or, for a rekey, which hera
    /// answers while the device's roster entry still holds its old `roster` key, `Lines.confirmTheCodeOnHera`.
    ///
    /// Once hera takes the device, the pairing in force ends, unless it is the one kept next, as a rekey's is, a revocation
    /// of it on its way or met as it ends running to its end first (`InboxApp.endPairingInForce(before:)`); then the key
    /// ring commits the staged keys, retried every 2 s while it throws and never dropped then, since hera holds them (ruling
    /// 10b); the pairing is stored with the `roster` key's guard and its enrolment, a pairing's known devices become hera's
    /// whole roster as that answer gives it, the `faceid` alarm of the enrolment it replaced is acknowledged and the next is
    /// numbered on (`InboxApp.faceIDEnrolmentReplaced()`); then `.paired`, and the app takes the pairing
    /// (`InboxApp.completePairing()`).
    ///
    /// A refusal ends it with hera's line, and an answer that cannot be read as `handle(_:)` says. A poll no listener
    /// answers is polled again 2 s on, since hera keeps the pending device or rekey for 10 minutes, so that a blip of the
    /// network neither ends the wait nor drops keys hera may be taking (ruling on Task 31's polls, Task 35b). 10 minutes after
    /// the POST, by which time hera has dropped it, the wait ends with `Lines.pairCodeInvalid` (C6.3). Without an attempt at
    /// the code, or while one waits already, it returns at once; a wait the platform's sleep ends leaves the attempt to a
    /// later call.
    public func awaitConfirmation() async {
        guard let attempt, let accepted = attempt.accepted, !attempt.polling, !attempt.committing else { return }
        attempt.polling = true
        defer { attempt.polling = false }
        let client = GatewayClient(
            transport: accepted.transport, identity: PairingSession(id: accepted.pairing.deviceId, held: accepted.keys),
            journal: nil, now: app.now)
        while self.attempt === attempt {
            guard app.now().timeIntervalSince(accepted.postedAt) < Self.pendingLifetime else {
                fail(Lines.pairCodeInvalid)
                return
            }
            do {
                let page = try await client.call(.sync(
                    after: (try? app.store.cursor()) ?? 0, limit: Self.pageLimit,
                    auditAfter: (try? app.store.meta(.audit, as: AuditCheckpoint.self))?.seq ?? 0, build: app.build))
                guard self.attempt === attempt else { return }
                if accepted.confirmed(by: page.roster) {
                    await paired(attempt, accepted, roster: page.roster)
                    return
                }
                show(.waiting(line: Lines.confirmTheCodeOnHera))
            } catch GatewayError.refused(_, let body) where body.error.code == "device_pending" {
                guard self.attempt === attempt else { return }
                show(.waiting(line: body.error.reason))
            } catch GatewayError.transport {
                // No listener answered: the step stays, and the next poll asks again.
                guard self.attempt === attempt else { return }
            } catch {
                guard self.attempt === attempt else { return }
                fail(Self.line(for: error, probed: attempt.probed))
                return
            }
            do {
                try await app.sleep(Self.pollInterval)
            } catch {
                return
            }
        }
    }

    // MARK: The attempt's end

    /// hera took the device: the pairing in force ends first, unless it is the one kept next, as a rekey's is, and a
    /// revocation of it on its way or met as it ends runs to its end (`InboxApp.endPairingInForce(before:)`), so that nothing
    /// of it discards the keys hera now holds or wipes the pairing kept for them (ruling 10b); a pairing with another
    /// gateway, whose pin is not the kept one's, wipes the store first (`InboxApp.forgetAnotherGateway(before:)`, F7), and a
    /// wipe that fails ends the attempt unpaired with `Lines.storeCouldNotOpen`, keeping nothing (the re-review of slice B);
    /// then the staged keys are committed and the pairing kept, both retried every 2 s while either throws, and meanwhile
    /// neither is the attempt replaced nor a leftover key discarded (`InboxApp.committingPairing`); then `.paired`, and the app
    /// takes the pairing. A stored pairing the app cannot read back fails with `Lines.storeCouldNotOpen`, which the next launch
    /// reads again. A wait the platform's sleep ends leaves the attempt to a later `awaitConfirmation()`.
    private func paired(_ attempt: Attempt, _ accepted: Accepted, roster: [Device]) async {
        attempt.committing = true
        await app.endPairingInForce(before: accepted.pairing)
        do {
            try await app.forgetAnotherGateway(before: accepted.pairing)
        } catch {
            attempt.committing = false
            fail(Lines.storeCouldNotOpen)
            return
        }
        app.committingPairing = true
        while true {
            do {
                try app.keys.commitPairing()
                try keep(accepted, roster: roster)
                break
            } catch {
                do {
                    try await app.sleep(Self.pollInterval)
                } catch {
                    app.committingPairing = false
                    attempt.committing = false
                    return
                }
            }
        }
        app.committingPairing = false
        self.attempt = nil
        comparisonCode = nil
        guardNotice = nil
        linkGateway = nil
        show(.paired)
        if await !app.completePairing() { show(.failed(line: Lines.storeCouldNotOpen)) }
    }

    /// Stores what a pairing keeps (C6.2, §13.3): the pairing; the `roster` key's guard and its enrolment, which the next
    /// launch compares, both written again since a pairing with another gateway wiped the store after the 202 saved them
    /// (`InboxApp.forgetAnotherGateway(before:)`); for a pairing, hera's whole roster as the devices this one knows, so that
    /// none of them raises `unseen` (§13.3); and the `faceid` alarm's epoch. Each write may be made again.
    private func keep(_ accepted: Accepted, roster: [Device]) throws {
        try app.store.setMeta(.pairing, accepted.pairing)
        try app.store.setMeta(.faceIDState, accepted.faceIDState)
        try app.store.setMeta(.rosterGuard, accepted.rosterGuard)
        if !accepted.rekey {
            try app.store.setMeta(.knownDevices, roster.map(\.deviceId).sorted())
        }
        try app.faceIDEnrolmentReplaced()
    }

    /// Ends the attempt in flight, if any, unpaired (`end(_:)`), and shows `line`. With no attempt, the key ring drops any
    /// pair staged all the same.
    private func fail(_ line: String) {
        if let attempt {
            end(attempt)
        } else {
            app.keys.discardPairing()
        }
        comparisonCode = nil
        guardNotice = nil
        linkGateway = nil
        show(.failed(line: line))
    }

    /// Ends `attempt` unpaired: the keys it staged go, and the enrolment and the guard it stored give way to the ones stored
    /// before, unless another enrolment has been stored since, as by a revocation's wipe.
    private func end(_ attempt: Attempt) {
        app.keys.discardPairing()
        if let accepted = attempt.accepted, (try? app.store.meta(.faceIDState, as: Data.self)) == accepted.faceIDState {
            try? app.store.setMeta(.faceIDState, accepted.faceIDStateBefore)
            try? app.store.setMeta(.rosterGuard, accepted.rosterGuardBefore)
        }
        if self.attempt === attempt { self.attempt = nil }
    }

    // MARK: Helpers

    private func show(_ next: PairingStep) {
        if step != next { step = next }
    }

    /// The pairing the code `invite` names, for the device id `deviceId`, with keys enrolled.
    private func pairing(_ invite: PairingInvite, deviceId: String) -> Pairing {
        Pairing(
            gateway: invite.gateway, env: invite.env, lan: invite.lan, wg: invite.wg, pin: invite.pin, deviceId: deviceId,
            name: app.platform.deviceName, keysEnrolled: true)
    }

    /// Whether the keychain holds a key of the ring's, as it does after a delete and reinstall, which keeps the keychain and
    /// loses the store: hera may have enrolled it, so the pairing makes fresh keys, never reusing unknown ones (CC-31). A
    /// keychain that cannot be read counts as holding one.
    private func keychainHoldsKeys() -> Bool {
        do {
            return try [KeySlot.sig, .roster].contains { try app.platform.secrets.read($0.rawValue) != nil }
        } catch {
            return true
        }
    }

    /// The line for a link `PairingInvite.parse` refuses (C4.6, C11.1, C11.7): the other gateway's, which `wrongEnvironment`
    /// names by the invite's `env`, a production code given to a Mac's Debug build saying which build to pair, and
    /// `pair_code_invalid`'s for a code that is malformed or has expired.
    private func line(refusing error: any Error) -> String {
        switch error as? PairingInviteError {
        case .wrongEnvironment(.prod):
            app.platform.isMac ? Lines.macDebugGivenProductionCode : Lines.simulatorRefused
        case .wrongEnvironment(.dev): Lines.codeForTheDevelopmentGateway
        case .malformed, .expired, nil: Lines.pairCodeInvalid
        }
    }

    /// The line for a pairing call that failed (§13.1, C11.0): hera's refusal as it stands; a certificate the code does not
    /// pin; no listener answering, after a probe that reached the LAN listener or one that did not; an answer that cannot be
    /// read, as no answer; and anything else, which the keys threw.
    private static func line(for error: any Error, probed: Bool) -> String {
        switch error {
        case GatewayError.refused(_, let body): body.error.reason
        case GatewayError.transport(.pinMismatch): Lines.pairingCertificateMismatch
        case GatewayError.transport: probed ? Lines.pairingHeraDidNotAnswer : Lines.allowLocalNetwork
        case GatewayError.decoding, GatewayError.notPaired: Lines.pairingHeraDidNotAnswer
        default: Lines.pairingKeysUnusable
        }
    }
}

/// One link's way through pairing, from a parse that succeeds to `.paired` or a failure.
private final class Attempt {
    /// The link, so that the same link opened again while the attempt runs is left alone.
    let link: URL
    /// Whether the probe reached the LAN listener, which says what no listener answering means.
    var probed = false
    /// What a matching 202 gave, which `awaitConfirmation()` waits on.
    var accepted: Accepted?
    /// Whether `awaitConfirmation()` polls for it now.
    var polling = false
    /// Whether hera took the device and its keys are being committed: nothing replaces the attempt then.
    var committing = false

    init(link: URL) {
        self.link = link
    }
}

/// What a matching 202 gave an attempt: the pairing to keep, the keys hera now holds, and how to reach hera.
private struct Accepted {
    let pairing: Pairing
    let keys: DeviceKeys
    let rekey: Bool
    let transport: any HTTPTransport
    /// When the pairing call went, from which hera keeps the pending device 10 minutes (C6.3).
    let postedAt: Date
    /// The enrolment of the `roster` key's guard at the 202 (`MetaKey.faceIDState`), and the one the store held before it.
    let faceIDState: Data?
    let faceIDStateBefore: Data?
    /// The guard the `roster` key was made under, saved at the 202, and the one the store held before it.
    let rosterGuard: RosterGuard
    let rosterGuardBefore: RosterGuard?

    /// Whether a sync hera answered shows the device taken: any answer for a pairing, since hera answers a pending device
    /// `device_pending`; for a rekey, during which hera keeps the device active, a roster whose entry for the device holds
    /// the new `roster` key (C6.5).
    func confirmed(by roster: [Device]) -> Bool {
        guard rekey else { return true }
        let rosterKey = SHA256.hash(data: keys.roster.publicKeyX963).hex
        return roster.contains { $0.deviceId == pairing.deviceId && $0.rosterKeySha256 == rosterKey }
    }
}

/// The device as a pairing attempt names it (ruling 10b): the keys the attempt pairs with, staged or rekeyed, and its id, a
/// pairing's from the 202 on and a rekey's from the start. Its `sig` signs every call of the attempt, under `pair:` or
/// `<device>.sig`, so that hera knows the key that signs the polls.
private struct PairingSession: DeviceIdentity {
    let id: String?
    let held: DeviceKeys

    func deviceId() async -> String? {
        id
    }

    func keys() async throws -> DeviceKeys {
        held
    }

    func signingKey() async throws -> any SigningKey {
        held.sig
    }
}
