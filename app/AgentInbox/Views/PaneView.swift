import AgentInboxCore
import SwiftUI
import UIKit

/// A session's pane (§6.9): the text hera captured, masked, in SF Mono and exactly as sent, scrolling both ways so that no
/// line is wrapped, with `as of {HH:mm:ss}` and the line that says why the last read failed, as it stands. While the view is
/// shown and the app is in front, `PaneModel.run` reads it every 2 s. It never takes input: the text is no field, and it cannot
/// be selected, so that a Positron session's text never reaches the pasteboard (C1.6, §13.13). Copy, its one control, puts the
/// command that attaches a terminal to the session there instead (`AttachCommand`).
///
/// The text is work content, a Positron session's included, so it lives in the model, in memory only: when the app goes to the
/// background, at each purge of Positron text (`InboxApp.positronPurges`, as the Mac's idle purge) and when the Mac's screen
/// locks, the model forgets it, and when the window may show it again (`InboxApp.showsPositronText(at:)`) the view runs the
/// model again, from a task tied to the view's life, since forgetting ends the run (C1.6, §13.13; ruling on Task 28's pane,
/// Task 30b). On a Mac it goes on reading while another app is in front, so that John answers and watches a pane together
/// (§11). While the front's rule covers the window, its cover hides it (`RootView`). Views call `Lines` members and compose no
/// text (C11.0).
struct PaneView: View {
    let app: InboxApp
    let session: PaneSession

    @Environment(\.scenePhase) private var scenePhase
    /// The pane's model, made from the pairing's client (`InboxApp.client`); `nil` without a pairing, which shows nothing.
    @State private var model: PaneModel?

    init(app: InboxApp, session: PaneSession) {
        self.app = app
        self.session = session
        _model = State(initialValue: app.client.map {
            PaneModel(client: $0, sessionId: session.sessionId, sleep: app.sleep, offlineLine: { app.offlineLine })
        })
    }

    var body: some View {
        ScrollView([.horizontal, .vertical]) {
            if let text = model?.text {
                Text(verbatim: text)
                    .font(Theme.mono)
                    .fixedSize()
                    .padding()
                    .accessibilityIdentifier("pane-text")
            }
        }
        // A pane is a terminal's screen, whose prompt is at its foot: the view opens there, and stays there as lines come.
        .defaultScrollAnchor(.bottomLeading, for: .initialOffset)
        .defaultScrollAnchor(.bottomLeading, for: .sizeChanges)
        .safeAreaBar(edge: .top) { header }
        .navigationTitle(Text(verbatim: Lines.pane))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button(action: copyAttachCommand) {
                    Text(verbatim: Lines.copy)
                }
            }
        }
        .task(id: Following(shows: app.showsPositronText(at: scenePhase), purges: app.positronPurges)) { await follow() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { model?.forgetText() }
        }
        .onChange(of: app.positronPurges) { model?.forgetText() }
        .onChange(of: ScreenLock.shared.locked) { _, locked in
            if locked { model?.forgetText() }
        }
    }

    /// `as of {HH:mm:ss}` of the text shown, and why the last read failed.
    private var header: some View {
        VStack(alignment: .leading, spacing: 2) {
            if let capturedAt = model?.capturedAt {
                Text(verbatim: Lines.asOf(Lines.hms(capturedAt.date, app.timeZone)))
                    .font(.footnote.monospacedDigit())
                    .foregroundStyle(Theme.secondary)
            }
            if let line = model?.line {
                Text(verbatim: line)
                    .font(.footnote)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal)
    }

    /// What the reading follows: whether the window shows Positron text, and the purges, after each of which a pane forgotten
    /// while the window still shows it is read again.
    private struct Following: Equatable {
        let shows: Bool
        let purges: Int
    }

    /// Reads the pane every 2 s while the window shows Positron text, until that changes, a purge comes or the view goes, which
    /// cancel it.
    private func follow() async {
        guard app.showsPositronText(at: scenePhase), let model else { return }
        await model.run()
    }

    private func copyAttachCommand() {
        UIPasteboard.general.string = AttachCommand.make(host: session.host, sessionId: session.sessionId)
    }
}
