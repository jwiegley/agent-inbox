import SwiftUI
import UIKit

/// The app's type, colours, material and motion (§15). Every font is a Dynamic Type text style, so all of it scales to AX5.
/// Red, orange and green are kept to the uses below, and none of them carries a meaning alone. The text colours below keep
/// 4.5:1 against the system backgrounds and the panel's glass in both appearances, which the system's own secondary label,
/// orange and green do not in light mode (3.4:1, 2.3:1 and 2.2:1 on white in iOS 26.4), so in light mode they take darker
/// values; in dark mode they are the system's, which Increase Contrast raises further.
///
/// The one accent, which marks the recommended option, the selection and links, is the asset catalog's `AccentColor`, the
/// app's global accent, which the system's controls and `Color.accentColor` take. In light mode it is (24, 88, 195), the
/// system's increased-contrast tint (30, 110, 244) at 80 % of each component, the same hue: its words keep 4.9:1 on the
/// darkest ground they stand on, a bordered button's fill on the pinned panel or a chat's panel under Reduce Transparency,
/// (222, 222, 228), 5.4:1 on one in a list, (233, 233, 235), and 6.5:1 under a filled button's white words; Increase
/// Contrast darkens it, to 7.2:1 or more. The system's tint keeps 3.4:1 to 3.6:1 even on white and the panel's glass, its
/// increased-contrast tint 4.4:1 on the glass and 3.8:1 on the fill in a list, and that tint at 85 %, (26, 94, 207), 4.4:1
/// on the fill under Reduce Transparency. In dark mode the accent is the system's blue, which misses 4.5:1 under white words
/// and on a bordered button's fill in a list, and under Reduce Transparency on a panel, until John says which way it gives
/// (README, "The dark-mode accent").
enum Theme {
    /// Kind labels, such as `POLL`, `YES/NO`, `CHAT` and `NOTICE`, in SF Mono so that they read as a column of tags.
    static let kind = Font.caption.monospaced().weight(.semibold)
    /// A row's asker.
    static let asker = Font.subheadline.weight(.semibold)
    /// A row's host and age, whose digits are monospaced so that ages line up.
    static let meta = Font.footnote.monospacedDigit()
    /// A row's ask.
    static let ask = Font.callout
    /// The item screen's question.
    static let question = Font.body.bold()
    /// Commands, ids and pane text, so that a command reads exactly as it will run.
    static let mono = Font.body.monospaced()
    /// Text that ranks below the rest, such as a row's host and age, the run headers, the freshness line and a disabled
    /// control's reason: the system's secondary label, in light mode at its increased-contrast variant, 6.0:1 on white and
    /// 5.6:1 on a grouped list's background; in dark mode as it is, 6.4:1 on black.
    static let secondary = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor.secondaryLabel.resolvedColor(with: traits)
            : UIColor.secondaryLabel.resolvedColor(with: traits.modifyingTraits { $0.accessibilityContrast = .high })
    })
    /// Only on risky items and destructive actions. It marks the row's `!`, a symbol, which needs 3:1 and has 3.6:1 on white.
    static let risk = Color.red
    /// Only on deadlines: in light mode #B54C00, 5.3:1 on white and 5.0:1 on the panel's glass; in dark mode the system's
    /// orange, 9.4:1 on black.
    static let deadline = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor.systemOrange.resolvedColor(with: traits)
            : UIColor(red: 0xB5 / 255, green: 0x4C / 255, blue: 0x00 / 255, alpha: 1)
    })
    /// Only beside a confirmed receipt's check mark: in light mode #007D2D, 5.3:1 on white and 5.1:1 on the strip's glass; in
    /// dark mode the system's green, 10.4:1 on black.
    static let confirmed = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor.systemGreen.resolvedColor(with: traits)
            : UIColor(red: 0x00 / 255, green: 0x7D / 255, blue: 0x2D / 255, alpha: 1)
    })
    /// The fill of the swipe buttons of the stream's and the history's rows, but for the recommended option's, under their
    /// white words: the system's gray at its increased-contrast value, (108, 108, 112), in both appearances, 5.2:1 under
    /// white, where the system's gray, (142, 142, 147), is 3.3:1, and a swipe's own fill, (199, 199, 204) in light mode, 1.7:1.
    static let swipe = Color(uiColor: UIColor { traits in
        UIColor.systemGray.resolvedColor(with: traits.modifyingTraits {
            $0.userInterfaceStyle = .light
            $0.accessibilityContrast = .high
        })
    })
    /// The faint tint under John's own messages in a chat, which sit right-aligned on it (§7.2).
    static let johnsMessage = Color.accentColor.opacity(0.12)
    /// The advance to the next item: 180 ms, with no bounce.
    static let advance = Animation.easeOut(duration: 0.18)
    /// A row leaving the stream.
    static let fade = Animation.easeOut(duration: 0.3)
}

extension View {
    /// The material of the pinned panel, a chat's panel and the strip (§15: Liquid Glass belongs to the bars and the pinned
    /// panel, and Reduce Transparency and Increase Contrast are honoured): Liquid Glass in `shape`, or under Reduce
    /// Transparency a solid background in its place; under Increase Contrast either is edged in the separator's colour, which
    /// iOS 26.4's glass does not draw of itself.
    func panelGlass(in shape: some Shape) -> some View {
        modifier(PanelGlass(shape: shape))
    }
}

/// `panelGlass(in:)`.
private struct PanelGlass<S: Shape>: ViewModifier {
    let shape: S
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.colorSchemeContrast) private var contrast

    /// One view whatever Reduce Transparency says, its background and its glass following the setting, so that a change of
    /// the setting while the app runs keeps the panel's content, and the composer's focus in it (ruling on Task 37's
    /// PanelGlass).
    func body(content: Content) -> some View {
        content
            .background(reduceTransparency ? Color(uiColor: .secondarySystemBackground) : Color.clear, in: shape)
            .glassEffect(reduceTransparency ? .identity : .regular, in: shape)
            .overlay {
                if contrast == .increased {
                    shape.stroke(.separator)
                }
            }
    }
}
