import UIKit

extension Notification.Name {
    /// A shake of the device, which every window posts.
    fileprivate static let windowShaken = Notification.Name("com.newartisans.agentinbox.windowShaken")
}

extension UIWindow {
    /// Posts `windowShaken` for a shake, which reaches the window when no responder before it takes the motion, then
    /// passes the motion on along the responder chain.
    override open func motionEnded(_ motion: UIEvent.EventSubtype, with event: UIEvent?) {
        if motion == .motionShake { NotificationCenter.default.post(name: .windowShaken, object: self) }
        super.motionEnded(motion, with: event)
    }
}

/// Calls `onShake` for each shake of the device, John's Undo (§6.6), for as long as it is kept.
@MainActor
final class ShakeDetector {
    private let observer: any NSObjectProtocol

    init(onShake: @escaping @MainActor () -> Void) {
        observer = NotificationCenter.default.addObserver(forName: .windowShaken, object: nil, queue: .main) { _ in
            MainActor.assumeIsolated { onShake() }
        }
    }

    isolated deinit {
        NotificationCenter.default.removeObserver(observer)
    }
}
