import Foundation
import LocalAuthentication
import Observation
import Security

/// The three acts that change the roster: approving a device that waits for approval, revoking another device, and clearing
/// the breaker (C3.6). Each is signed with the `roster` key, so Face ID asks each time (§13.3, C4.4). The roster itself comes in
/// every sync, and the health view lists it; this model only acts on it.
@MainActor @Observable
public final class RosterModel {
    /// Why the last act did not happen: hera's `error.reason` as it stands for a refusal, `Lines.selfRevoke` for a revocation
    /// of this device, which the app refuses itself, the offline line when no answer came, and, when the `roster` key could
    /// not sign, `changedLine` after a change of its guard's enrolment, else `Lines.rosterCouldNotSign` (F24). `nil`
    /// after an act that worked, a 2xx whose body cannot be read among them, and after John cancelled Face ID's prompt, which
    /// he knows of.
    public private(set) var line: String?

    private let client: GatewayClient
    private let ownDeviceId: String
    private let knownDevices: InboxStore?
    private let faceIDChanged: @MainActor () -> Bool
    /// Whether the `roster` key may not sign though it can: its guard's enrolment changed in a way no key notices, as a Mac's
    /// companions under Apple Watch approval (`InboxApp.rosterModel()`).
    private let refuseBeforeSigning: @MainActor () -> Bool
    /// The line for a change of the `roster` key's guard's enrolment: `Lines.faceIDChanged`, or a Mac's Touch ID or Apple
    /// Watch line (`Lines.rosterGuardChanged(_:mac:)`).
    private let changedLine: String
    /// The offline line, C11.7's `Offline · last synced {time}` from the connection, which a call that no answer that could be
    /// read came back from shows (M13; `InboxApp.offlineLine`); `Offline` by default, the line for a device that never synced.
    private let offlineLine: @MainActor () -> String

    /// A model for the device `ownDeviceId`, the one the app runs on. `knownDevices` is the store whose known devices an
    /// approval records (`approve(_:)`, F13), `nil` to record none. `faceIDChanged` says whether Face ID's enrolment has
    /// changed since the pairing saved it, raising the `faceid` alarm when it has: the model asks it only when the `roster`
    /// key could not sign (`InboxApp.rosterModel()` gives both; F24), and then shows `changedLine`, the line for that guard.
    /// `refuseBeforeSigning` says, before each act signs, whether the guard's enrolment has changed where the key itself
    /// would still sign, and then the act shows `changedLine` and sends nothing. `offlineLine` gives the connection's offline
    /// line.
    public init(
        client: GatewayClient, ownDeviceId: String, knownDevices: InboxStore? = nil,
        faceIDChanged: @escaping @MainActor () -> Bool = { false },
        refuseBeforeSigning: @escaping @MainActor () -> Bool = { false }, changedLine: String = Lines.faceIDChanged,
        offlineLine: @escaping @MainActor () -> String = { Lines.offline(lastSynced: nil) }
    ) {
        self.client = client
        self.ownDeviceId = ownDeviceId
        self.knownDevices = knownDevices
        self.faceIDChanged = faceIDChanged
        self.refuseBeforeSigning = refuseBeforeSigning
        self.changedLine = changedLine
        self.offlineLine = offlineLine
    }

    /// Approves `device` (`POST /v1/devices/{id}/approve`), and says whether hera took it. hera refuses a device that is not
    /// waiting for approval.
    ///
    /// Before the signed call goes, the device's id is recorded among the known devices (`InboxStore.recordKnownDevice(_:)`),
    /// so that the sync after the approval raises no `unseen` for the device John just approved (§13.3), whatever becomes of
    /// the reply; the id is taken out again only when the call definitely never went: hera refused it, the key never signed
    /// it, John's cancel included, no listener was reached, or the pairing had ended (the re-review of slice B). A reply that
    /// was lost, which may follow a request hera took, keeps it. The roster's `approved_by` is never read for this: hera
    /// writes it (F13, F16).
    public func approve(_ device: Device) async -> Bool {
        let recorded = (try? knownDevices?.recordKnownDevice(device.deviceId)) ?? false
        let sent = await send(.approveDevice(id: device.deviceId))
        if sent == .notSent, recorded { try? knownDevices?.forgetKnownDevice(device.deviceId) }
        return sent == .taken
    }

    /// Revokes `device` (`POST /v1/devices/{id}/revoke`), and says whether hera took it. A device revokes only another one
    /// (C3.6), so `ownDeviceId` gets `Lines.selfRevoke`, and nothing is sent.
    public func revoke(_ device: Device) async -> Bool {
        guard device.deviceId != ownDeviceId else {
            line = Lines.selfRevoke
            return false
        }
        return await send(.revokeDevice(id: device.deviceId)) == .taken
    }

    /// Clears the breaker (`POST /v1/breaker/reset`), and says whether hera took it. hera refuses it while the breaker is not
    /// tripped, and the kill switch is never cleared from a device (§13.10).
    public func resetBreaker() async -> Bool {
        await send(.resetBreaker()) == .taken
    }

    /// What became of an act's call.
    private enum Sent {
        /// hera took it.
        case taken
        /// It definitely did not go through: hera refused it, the key never signed it, no listener was reached, or the
        /// pairing had ended.
        case notSent
        /// No answer came that says: it may have reached hera.
        case unknown
    }

    /// Makes the call, which is signed with `roster`. A 2xx whose body cannot be read was taken all the same, since the reply
    /// is not read (ruling on Task 28's taken acts, Task 30b). A call whose key could not sign never reached hera: John's own
    /// cancel of Face ID shows no line, a changed enrolment `changedLine` with its alarm, and any other failure, as a
    /// keychain that cannot be read or Face ID locked out, `Lines.rosterCouldNotSign` (ruling on F24, which replaces Task 28's
    /// silent catch-all). A cancelled task shows nothing. A key whose guard's change it does not notice signs nothing: the act
    /// shows `changedLine` and never goes (`refuseBeforeSigning`).
    private func send<R: Decodable & Sendable>(_ call: Endpoint<R>) async -> Sent {
        line = nil
        if refuseBeforeSigning() {
            line = changedLine
            return .notSent
        }
        do {
            _ = try await client.call(call)
            return .taken
        } catch GatewayError.decoding {
            return .taken
        } catch let GatewayError.refused(_, refusal) {
            line = refusal.error.reason
            return .notSent
        } catch GatewayError.notPaired, GatewayError.transport(.notConnected) {
            // No listener reached, or the pairing ended: read as a call that never went, so the id goes. A pairing that
            // ends while the call is out can give `notPaired` after hera took it; the device then alarms for a device John
            // did approve, which errs toward the alarm (the re-review of the residual round).
            line = offlineLine()
            return .notSent
        } catch is GatewayError {
            line = offlineLine()
            return .unknown
        } catch is CancellationError {
            return .unknown
        } catch {
            if faceIDChanged() {
                line = changedLine
            } else if !Self.isJohnsCancel(error) {
                line = Lines.rosterCouldNotSign
            }
            return .notSent
        }
    }

    /// Whether `error`, thrown as the `roster` key signed, is John's own cancel of Face ID's prompt: LocalAuthentication's
    /// `userCancel`, or the keychain's `errSecUserCanceled`, looked for in its underlying errors too.
    static func isJohnsCancel(_ error: any Error) -> Bool {
        var next: NSError? = error as NSError
        while let error = next {
            if error.domain == LAErrorDomain, error.code == LAError.Code.userCancel.rawValue { return true }
            if error.domain == NSOSStatusErrorDomain, error.code == Int(errSecUserCanceled) { return true }
            next = error.userInfo[NSUnderlyingErrorKey] as? NSError
        }
        return false
    }
}
