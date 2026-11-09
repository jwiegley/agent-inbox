import Foundation
import Observation

/// The three acts that change the roster: approving a device that waits for approval, revoking another device, and clearing
/// the breaker (C3.6). Each is signed with the `roster` key, so Face ID asks each time (§13.3, C4.4). The roster itself comes in
/// every sync, and the health view lists it; this model only acts on it.
@MainActor @Observable
public final class RosterModel {
    /// Why the last act did not happen: hera's `error.reason` as it stands for a refusal, `Lines.selfRevoke` for a revocation
    /// of this device, which the app refuses itself, or the offline line when no answer came. `nil` after an act that worked,
    /// a 2xx whose body cannot be read among them, and after one that Face ID stopped, since the prompt gives its own reason.
    public private(set) var line: String?

    private let client: GatewayClient
    private let ownDeviceId: String

    /// A model for the device `ownDeviceId`, the one the app runs on.
    public init(client: GatewayClient, ownDeviceId: String) {
        self.client = client
        self.ownDeviceId = ownDeviceId
    }

    /// Approves `device` (`POST /v1/devices/{id}/approve`), and says whether hera took it. hera refuses a device that is not
    /// waiting for approval.
    public func approve(_ device: Device) async -> Bool {
        await send(.approveDevice(id: device.deviceId))
    }

    /// Revokes `device` (`POST /v1/devices/{id}/revoke`), and says whether hera took it. A device revokes only another one
    /// (C3.6), so `ownDeviceId` gets `Lines.selfRevoke`, and nothing is sent.
    public func revoke(_ device: Device) async -> Bool {
        guard device.deviceId != ownDeviceId else {
            line = Lines.selfRevoke
            return false
        }
        return await send(.revokeDevice(id: device.deviceId))
    }

    /// Clears the breaker (`POST /v1/breaker/reset`), and says whether hera took it. hera refuses it while the breaker is not
    /// tripped, and the kill switch is never cleared from a device (§13.10).
    public func resetBreaker() async -> Bool {
        await send(.resetBreaker())
    }

    /// Makes the call, which is signed with `roster`, and says whether hera took it. A 2xx whose body cannot be read was taken
    /// all the same, since the reply is not read (ruling on Task 28's taken acts, Task 30b). A call that Face ID stopped,
    /// because it was cancelled or no longer matches the enrolled faces (§13.3), never reaches hera, and shows no line of its
    /// own.
    private func send<R: Decodable & Sendable>(_ call: Endpoint<R>) async -> Bool {
        line = nil
        do {
            _ = try await client.call(call)
            return true
        } catch GatewayError.decoding {
            return true
        } catch let GatewayError.refused(_, refusal) {
            line = refusal.error.reason
        } catch is GatewayError {
            line = Lines.offline(lastSynced: nil)
        } catch {
            // The key could not sign, so the request was never made: Face ID's own prompt, and the alarm for a changed
            // enrolment (§13.3), tell John why. Every other failure of the identity or its keys lands here too, a keychain
            // that cannot be read or Face ID locked out after too many tries, and shows no line, by design, until appendix A
            // has one for it (ruling on Task 28's catch-all, Task 30b).
        }
        return false
    }
}
