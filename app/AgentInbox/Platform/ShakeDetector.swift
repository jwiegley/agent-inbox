import SwiftUI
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

/// Calls `onShake` for each shake of the device, John's Undo (§6.6), with the window it shook, for as long as it is kept.
@MainActor
final class ShakeDetector {
    private let observer: any NSObjectProtocol

    init(onShake: @escaping @MainActor (_ window: UIWindow?) -> Void) {
        observer = NotificationCenter.default.addObserver(forName: .windowShaken, object: nil, queue: .main) { note in
            let window = note.object as? UIWindow
            MainActor.assumeIsolated { onShake(window) }
        }
    }

    isolated deinit {
        NotificationCenter.default.removeObserver(observer)
    }
}

/// The screen that takes a shake in each window (§6.6, F1): the item screen's pager in front of its window, whose Undo goes
/// back to the item it undid, as its strip's Undo and Z do. A shake no screen takes is the app's plain Undo (`Lifecycle`).
@MainActor
enum ShakeTakers {
    private static let takers = NSMapTable<UIWindow, ShakeTaker.TakerView>.weakToWeakObjects()

    /// Gives a shake of `window` to the screen that takes it there, and says whether one did: whether its undo did
    /// anything.
    static func take(in window: UIWindow?) -> Bool {
        guard let window, let undo = takers.object(forKey: window)?.undo?() else { return false }
        undo()
        return true
    }

    fileprivate static func set(_ view: ShakeTaker.TakerView, for window: UIWindow) {
        takers.setObject(view, forKey: window)
    }

    fileprivate static func letGo(_ view: ShakeTaker.TakerView, of window: UIWindow) {
        if takers.object(forKey: window) === view { takers.removeObject(forKey: window) }
    }
}

/// A screen's hold on its window's shakes: while `active`, a shake of the window runs what `undo` gives, `nil` for nothing.
struct ShakeTaker: UIViewRepresentable {
    let active: Bool
    let undo: @MainActor () -> (@MainActor () -> Void)?

    func makeUIView(context: Context) -> TakerView {
        let view = TakerView()
        view.isUserInteractionEnabled = false
        return view
    }

    func updateUIView(_ view: TakerView, context: Context) {
        view.undo = undo
        view.active = active
    }

    final class TakerView: UIView {
        var undo: (@MainActor () -> (@MainActor () -> Void)?)?
        var active = false {
            didSet { claim() }
        }

        override func willMove(toWindow newWindow: UIWindow?) {
            super.willMove(toWindow: newWindow)
            if let window, newWindow !== window { ShakeTakers.letGo(self, of: window) }
        }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            claim()
        }

        private func claim() {
            guard let window else { return }
            if active { ShakeTakers.set(self, for: window) } else { ShakeTakers.letGo(self, of: window) }
        }
    }
}
