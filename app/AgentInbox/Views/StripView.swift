import AgentInboxCore
import SwiftUI

/// The strip at the top of the screen (§6.5, §6.6, C11.2): the line about John's latest write, as the flow's `Strip` holds
/// it, `Answered 1 · ares-pipeline · Undo` while the write is held, then its outcome or why it was refused, shown as it stands;
/// with `Undo` while the strip offers it, which undoes through `InboxApp.undo()`, so that the time log sees a correction
/// (§5.6). While the button shows, the line's own ` · Undo` is left off, since the button is that Undo (`Strip.line`; ruling
/// on Task 33's strip, Task 35b). A success taps and a warning buzzes as they come (§15); green stays beside a confirmed
/// receipt alone. Its caller gives it its margins from the screen's edges.
struct StripView: View {
    let app: InboxApp
    /// Told the strip's target once its Undo has been asked for, as the item screen's pager is, which goes back to an item
    /// whose write John undid (§6.6).
    var undone: (@MainActor (_ target: String) -> Void)?

    var body: some View {
        ZStack {
            if let strip = app.flow?.strip {
                line(strip)
                    .transition(.opacity)
            }
        }
        .animation(Theme.fade, value: app.flow?.strip)
        .sensoryFeedback(trigger: app.flow?.strip) { old, new in
            guard let new, old?.text != new.text || old?.tone != new.tone else { return nil }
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
        .glassEffect(.regular, in: .rect(cornerRadius: 16))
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
