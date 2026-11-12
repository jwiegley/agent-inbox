import AgentInboxCore
import Foundation
import Network
import Synchronization

/// The probe pairing makes of hera's LAN listener before it posts its keys, in the foreground, so that iOS asks for the Local
/// Network permission then (§13.1, C6.2): a TCP connection to the listener, `true` once it is ready, and `false` once it fails
/// or is cancelled, or 10 s after it starts in any other state, as while the prompt waits or nothing answers on the LAN, so
/// that pairing always goes on. The connection is cancelled when the probe ends; it sends nothing.
struct LocalNetworkProbe: LocalNetworkProbing {
    /// How long the probe waits for the connection to be ready or to fail.
    private static let limit: DispatchTimeInterval = .seconds(10)

    func probe(_ endpoint: HostPort) async -> Bool {
        guard let port = UInt16(exactly: endpoint.port).flatMap(NWEndpoint.Port.init(rawValue:)) else { return false }
        let connection = NWConnection(host: NWEndpoint.Host(endpoint.host), port: port, using: .tcp)
        let queue = DispatchQueue(label: "com.newartisans.agentinbox.probe")
        let reached = await withCheckedContinuation { (continuation: CheckedContinuation<Bool, Never>) in
            let answer = Answer(continuation)
            connection.stateUpdateHandler = { state in
                switch state {
                case .ready: answer.give(true)
                case .failed, .cancelled: answer.give(false)
                default: break
                }
            }
            connection.start(queue: queue)
            queue.asyncAfter(deadline: .now() + Self.limit) { answer.give(false) }
        }
        connection.cancel()
        return reached
    }
}

/// The probe's answer, given once: the first of the connection's end states and the time limit.
private final class Answer: Sendable {
    private let continuation: Mutex<CheckedContinuation<Bool, Never>?>

    init(_ continuation: CheckedContinuation<Bool, Never>) {
        self.continuation = Mutex(continuation)
    }

    func give(_ reached: Bool) {
        continuation.withLock { $0.take() }?.resume(returning: reached)
    }
}
