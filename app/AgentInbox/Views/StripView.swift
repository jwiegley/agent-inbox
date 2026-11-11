import AgentInboxCore
import SwiftUI

/// The strip at the top of the screen (§6.5, §6.6, C11.2): the line about John's latest write, as the flow's `Strip` holds it,
/// `Answered 1 · ares-pipeline · Undo` while the write is held, then its outcome or why it was refused, shown as it stands;
/// with `Undo` while the strip offers it, which undoes through `InboxApp.undo()`, so that the time log sees a correction
/// (§5.6). While the button shows, the line's own ` · Undo` is left off, since the button is that Undo (`Strip.line`; ruling on
/// Task 33's strip, Task 35b). A success taps and a warning buzzes as they come (§15), and VoiceOver hears each new line, its `
/// · Undo` with it, at a low priority, after what it is saying (M54); green stays beside a confirmed receipt alone. Its caller
/// gives it its margins from the screen's edges.
///
/// On the iPad a screen of the content column draws none while the detail column's screen draws its own beside it
/// (`stripShownBeside`), so that the line and its Undo show once, and the Undo is the one the pager takes back to the item.
struct StripView: View {
    let app: InboxApp
    /// Told the strip's target once its Undo has been asked for, as the item screen's pager is, which goes back to an item
    /// whose write John undid (§6.6).
    var undone: (@MainActor (_ target: String) -> Void)?
    @Environment(\.stripShownBeside) private var shownBeside

    var body: some View {
        ZStack {
            if !shownBeside, let strip = app.flow?.strip {
                line(strip)
                    .transition(.opacity)
            }
        }
        .animation(Theme.fade, value: app.flow?.strip)
        // Each new line is announced to VoiceOver, politely, after what it is saying, as the haptic marks it: the advance
        // moves VoiceOver's context to the next item, and the strip's line, its Undo and its outcome would go unheard (M54).
        .onChange(of: app.flow?.strip?.text) { _, text in
            guard !shownBeside, let text else { return }
            var announcement = AttributedString(text)
            announcement.accessibilitySpeechAnnouncementPriority = .low
            AccessibilityNotification.Announcement(announcement).post()
        }
        .sensoryFeedback(trigger: app.flow?.strip) { old, new in
            guard !shownBeside, let new, old?.text != new.text || old?.tone != new.tone else { return nil }
            switch new.tone {
            case .success: return .success
            case .warning: return .warning
            case .neutral: return nil
            }
        }
    }

    private func line(_ strip: Strip) -> some View {
        HStack(spacing: 12) {
            Text(verbatim: strip.line)
                .font(.subheadline)
                .foregroundStyle(strip.tone == .success ? Theme.confirmed : Color.primary)
                .frame(maxWidth: .infinity, alignment: .leading)
            if strip.undoable {
                Button {
                    undo(strip)
                } label: {
                    Text(verbatim: Lines.undo)
                        .font(.subheadline.weight(.semibold))
                        .frame(minWidth: 44, minHeight: 44)
                }
                .buttonStyle(.borderless)
            }
        }
        .padding(.horizontal, 16)
        .frame(minHeight: 44)
        .panelGlass(in: .rect(cornerRadius: 16))
        .padding(.bottom, 4)
    }

    private func undo(_ strip: Strip) {
        let target = strip.target
        Task {
            await app.undo()
            undone?(target)
        }
    }
}

extension EnvironmentValues {
    /// Whether a strip beside this screen shows John's latest write (§6.5, §11): on the iPad, the strip of the screen the
    /// detail column shows, an item's or a chat's, which leaves the content column's screen without its own.
    @Entry var stripShownBeside = false
}
