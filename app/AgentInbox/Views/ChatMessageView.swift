import AgentInboxCore
import SwiftUI

/// One entry of a chat (§7.2, §7.5 to §7.7; C2.2, C11.4), a plain block with no bubble's tail and no avatar.
///
/// - The agent's message runs full width under the session's name and the time it was made, with `after other input` under
///   them when it follows other input in the session (§7.5). Its text shows by its `format`, as sent (C0.4): through
///   `MarkdownView` only for `markdown`, in `Theme.mono` for `pane`, and in body type for `plain` or a format this build does
///   not know. The question it ends with on a line of its own, its `ask`, shows bold (C2.2). A folded message shows its first
///   three lines, and Show more opens it whole.
/// - A message from a sender this build does not know runs the same way, under its time alone.
/// - John's sits right-aligned on a faint tint, with `delivery.line` beneath as hera gave it (C11.0, C11.4), Undo while the
///   strip's Undo is its hold's (§6.6), and Send again where hera offers it (§7.7).
/// - A divider and a muted line are centred in caption type (§7.5, §7.7).
struct ChatMessageView: View {
    let entry: ChatEntry
    /// The session's name, over each agent message.
    let sessionName: String
    /// The zone of the messages' times.
    let timeZone: TimeZone
    /// Whether John has opened a folded message whole.
    let unfolded: Bool
    /// Whether Undo under John's message undoes its hold.
    let undoable: Bool
    let showMore: @MainActor () -> Void
    let undo: @MainActor () -> Void
    let sendAgain: @MainActor () -> Void

    var body: some View {
        switch entry {
        case .message(let message, _) where message.from == .john:
            JohnsMessage(message: message, undoable: undoable, undo: undo, sendAgain: sendAgain)
        case .message(let message, let folded):
            AgentMessage(
                message: message, name: message.from == .agent ? sessionName : nil, time: Lines.hm(message.at.date, timeZone),
                folded: folded && !unfolded, showMore: showMore)
        case .divider(_, let text), .muted(_, let text):
            Text(verbatim: text)
                .font(.caption)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity)
        }
    }
}

/// An agent's message, or one from a sender this build does not know, which has no `name` over it.
private struct AgentMessage: View {
    let message: ChatMessage
    let name: String?
    let time: String
    let folded: Bool
    let showMore: @MainActor () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                if let name {
                    Text(verbatim: name)
                        .font(Theme.asker)
                }
                Spacer(minLength: 0)
                Text(verbatim: time)
                    .font(Theme.meta)
                    .foregroundStyle(.secondary)
            }
            if message.afterOtherInput {
                Text(verbatim: Lines.afterOtherInput)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            if let text = message.text {
                if folded {
                    MessageText(text: Self.firstLines(text), format: message.format)
                        .lineLimit(3)
                    Button(action: showMore) {
                        Text(verbatim: Lines.showMore)
                            .frame(minHeight: 44)
                    }
                    .buttonStyle(.borderless)
                } else if let split = Self.split(text, ask: message.ask) {
                    if !split.before.isEmpty {
                        MessageText(text: split.before, format: message.format)
                    }
                    Text(verbatim: split.ask)
                        .font(message.format == .pane ? Theme.mono.bold() : .body.bold())
                        .frame(maxWidth: .infinity, alignment: .leading)
                } else {
                    MessageText(text: text, format: message.format)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// A folded message's first three lines, cut at LF, the line ending of every text hera serves (C0.4), their bytes as sent.
    private static func firstLines(_ text: String) -> String {
        let scalars = text.unicodeScalars
        var breaks = 0
        for index in scalars.indices where scalars[index] == "\n" {
            breaks += 1
            if breaks == 3 { return String(scalars[..<index]) }
        }
        return text
    }

    /// Where the question a message ends with, its `ask`, shows bold (C2.2): when the text ends with it byte for byte, on a
    /// line of its own, the text before it, without the line break that sets the question apart, and the question; else
    /// `nil`, and the text shows whole, as sent, so that nothing is moved onto a line of its own that was not on one.
    private static func split(_ text: String, ask: String?) -> (before: String, ask: String)? {
        guard let ask, !ask.isEmpty else { return nil }
        let scalars = text.unicodeScalars, asked = ask.unicodeScalars
        guard scalars.count >= asked.count else { return nil }
        let start = scalars.index(scalars.endIndex, offsetBy: -asked.count)
        guard scalars[start...].elementsEqual(asked) else { return nil }
        var before = scalars[..<start]
        if let last = before.last {
            guard last == "\n" else { return nil }
            before = before.dropLast()
        }
        return (String(before), ask)
    }
}

/// A message's text by its `format`, as sent (C2.2; C0.4: text is bytes): only `markdown` is read as Markdown, and
/// `MarkdownView` lets only an `https` link be a link; `pane` shows in SF Mono; `plain` and a format this build does not know
/// show in body type.
private struct MessageText: View {
    let text: String
    let format: ContextFormat

    var body: some View {
        switch format {
        case .markdown:
            MarkdownView(text)
        case .pane:
            Text(verbatim: text)
                .font(Theme.mono)
                .frame(maxWidth: .infinity, alignment: .leading)
        default:
            Text(verbatim: text)
                .font(.body)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// John's own message: right-aligned on a faint tint, with the line hera gives about where it stands beneath, then Undo while
/// it is the hold the strip offers to undo, and Send again where hera offers that.
private struct JohnsMessage: View {
    let message: ChatMessage
    let undoable: Bool
    let undo: @MainActor () -> Void
    let sendAgain: @MainActor () -> Void

    var body: some View {
        VStack(alignment: .trailing, spacing: 4) {
            if let text = message.text {
                Text(verbatim: text)
                    .font(message.format == .pane ? Theme.mono : .body)
                    .multilineTextAlignment(.leading)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .background(Theme.johnsMessage, in: .rect(cornerRadius: 12))
            }
            if let line = message.delivery?.line {
                Text(verbatim: line)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            if undoable {
                Button(action: undo) {
                    Text(verbatim: Lines.undo)
                        .font(.subheadline.weight(.semibold))
                        .frame(minWidth: 44, minHeight: 44)
                }
                .buttonStyle(.borderless)
            }
            if message.delivery?.resend == true {
                Button(action: sendAgain) {
                    Text(verbatim: Lines.sendAgain)
                        .frame(minHeight: 44)
                }
                .buttonStyle(.bordered)
            }
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
        .padding(.leading, 48)
    }
}
