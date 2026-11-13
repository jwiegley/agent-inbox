import AgentInboxCore
import SwiftUI
import UIKit

/// Whether a finger is on the window, which the stream holds its arrivals for (§5.7): `TouchObserver` keeps it, and the
/// screens read it from the environment. Each window keeps its own, and holds the stream by its own names, so that the
/// stream holds while any window does (`StreamModel.setHolding(_:by:)`; the re-review of slice E).
@MainActor @Observable
final class Touches {
    fileprivate(set) var isDown = false
    /// The window's own, unique to it.
    @ObservationIgnored private let window = UUID().uuidString
    /// The holder a finger on the window holds the stream as.
    var fingerHolder: String { "finger \(window)" }
    /// The holder the window's stream list, scrolled away from its top, holds the stream as.
    var scrollHolder: String { "scroll \(window)" }
}

/// A gesture recognizer on the whole window that never claims a touch or a press: it reports when the first touch goes down
/// and when the last one lifts or is cancelled, and each key that goes down, and lets every touch and press through to the
/// views and their gestures as if it were not there.
final class TouchObserver: UIGestureRecognizer, UIGestureRecognizerDelegate {
    private let onChange: (_ isDown: Bool) -> Void
    private let onPress: () -> Void
    private var touchesDown = 0

    init(onChange: @escaping (_ isDown: Bool) -> Void, onPress: @escaping () -> Void) {
        self.onChange = onChange
        self.onPress = onPress
        super.init(target: nil, action: nil)
        cancelsTouchesInView = false
        delaysTouchesBegan = false
        delaysTouchesEnded = false
        delegate = self
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
        if touchesDown == 0 { onChange(true) }
        touchesDown += touches.count
    }

    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent) {
        onPress()
        super.pressesBegan(presses, with: event)
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
        lifted(touches.count)
    }

    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
        lifted(touches.count)
    }

    /// The recognizer never began, so failing it claims nothing; it only makes it ready for the next touch. A touch still
    /// down when it resets will report nothing more, so it counts as lifted.
    override func reset() {
        super.reset()
        if touchesDown > 0 { onChange(false) }
        touchesDown = 0
    }

    override func canPrevent(_ preventedGestureRecognizer: UIGestureRecognizer) -> Bool {
        false
    }

    override func canBePrevented(by preventingGestureRecognizer: UIGestureRecognizer) -> Bool {
        false
    }

    func gestureRecognizer(
        _ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
    ) -> Bool {
        true
    }

    private func lifted(_ count: Int) {
        touchesDown = max(0, touchesDown - count)
        guard touchesDown == 0 else { return }
        onChange(false)
        state = .failed
    }
}

extension Binding where Value == String {
    /// This text for a field to write through: each write that changes it is John's own edit of the field, a key typed
    /// into it, which reaches no responder of the window's, and so a key press in the app (`KeyActivity.wrote(_:over:)`,
    /// CC-16). Text the app itself puts there sets the state behind it and is no key press, and neither is the field's
    /// write of that same text back.
    @MainActor var notingKeys: Binding<String> {
        Binding(
            get: { wrappedValue },
            set: {
                let held = wrappedValue
                wrappedValue = $0
                KeyActivity.wrote($0, over: held)
            })
    }
}

extension View {
    /// Puts a `TouchObserver` on the window this view is in, once, keeping `touches` and calling `onDown` whenever a first
    /// touch goes down.
    func observingTouches(_ touches: Touches, onDown: @escaping () -> Void) -> some View {
        background(TouchObserverInstaller(touches: touches, onDown: onDown))
    }
}

/// An empty view that adds the window's `TouchObserver` when it joins a window.
private struct TouchObserverInstaller: UIViewRepresentable {
    let touches: Touches
    let onDown: () -> Void

    func makeUIView(context: Context) -> Installer {
        Installer(touches: touches, onDown: onDown)
    }

    func updateUIView(_ installer: Installer, context: Context) {}

    final class Installer: UIView {
        private let touches: Touches
        private let onDown: () -> Void

        init(touches: Touches, onDown: @escaping () -> Void) {
            self.touches = touches
            self.onDown = onDown
            super.init(frame: .zero)
            isUserInteractionEnabled = false
        }

        @available(*, unavailable)
        required init?(coder: NSCoder) {
            fatalError("TouchObserverInstaller.Installer is made in code only")
        }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            guard let window, !(window.gestureRecognizers ?? []).contains(where: { $0 is TouchObserver }) else { return }
            let touches = touches, onDown = onDown
            window.addGestureRecognizer(TouchObserver(
                onChange: { isDown in
                    touches.isDown = isDown
                    if isDown { onDown() }
                },
                onPress: { KeyActivity.noted() }))
        }
    }
}
