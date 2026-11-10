import SwiftUI

/// The app's type, colours and motion (§15). Every font is a Dynamic Type text style, so all of it scales to AX5. Red,
/// orange and green are kept to the uses below, and none of them carries a meaning alone.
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
    /// Only on risky items and destructive actions.
    static let risk = Color.red
    /// Only on deadlines.
    static let deadline = Color.orange
    /// Only beside a confirmed receipt's check mark.
    static let confirmed = Color.green
    /// The faint tint under John's own messages in a chat, which sit right-aligned on it (§7.2).
    static let johnsMessage = Color.accentColor.opacity(0.12)
    /// The advance to the next item: 180 ms, with no bounce.
    static let advance = Animation.easeOut(duration: 0.18)
    /// A row leaving the stream.
    static let fade = Animation.easeOut(duration: 0.3)
}
