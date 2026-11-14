#if targetEnvironment(macCatalyst)
import SwiftUI
import UIKit

/// The smallest a Mac window may be made, set on its scene's size restrictions (`UIWindowScene.sizeRestrictions`) as the
/// view joins the window (§11). The stream's window may go as narrow as a phone, so that it stands beside a terminal; a
/// chat's window as narrow, and shorter, since it shows the chat alone; and the Fleet's as the stream's, whose list it is
/// like.
struct WindowSizeLimits: UIViewRepresentable {
    /// The stream's window: a phone's width.
    static let stream = CGSize(width: 375, height: 500)
    /// A chat's window.
    static let chat = CGSize(width: 375, height: 400)
    /// The Fleet's window.
    static let fleet = CGSize(width: 375, height: 500)

    let minimum: CGSize

    func makeUIView(context: Context) -> LimitsView {
        let view = LimitsView()
        view.isUserInteractionEnabled = false
        view.minimum = minimum
        return view
    }

    func updateUIView(_ view: LimitsView, context: Context) {
        view.minimum = minimum
    }

    final class LimitsView: UIView {
        var minimum: CGSize = .zero {
            didSet { limit() }
        }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            limit()
        }

        /// Sets the window's minimum size once the view is in a window, whose scene holds the restrictions.
        private func limit() {
            window?.windowScene?.sizeRestrictions?.minimumSize = minimum
        }
    }
}
#endif
