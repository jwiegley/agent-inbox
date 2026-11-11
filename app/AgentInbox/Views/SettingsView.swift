import AgentInboxCore
import SwiftUI

/// John's settings (§5.6, §6.6), kept by `InboxApp.settings` in the store as they change: the hold every write waits on hera,
/// `Hold {n} s` from 0 to 5, doubled while VoiceOver runs; and `Full swipe to answer`, On, Off or Automatic, listed here
/// since the setting's type lists no cases, over the footer that says the swipe that marks read is not its own. While
/// Automatic has turned the full swipe off, the footer also says why, `Full swipe turned off: {n} of {m} corrected`, with the
/// counts kept with the trip (`InboxApp.fullSwipeTripLine()`), until John changes the setting, which clears the trip (ruling
/// on Task 27's verdict, Task 30b). Views call `Lines` members and compose no text (C11.0).
struct SettingsView: View {
    let app: InboxApp

    /// The full swipe's choices, in the order the picker shows them.
    private static let fullSwipeChoices: [FullSwipeSetting] = [.on, .off, .automatic]

    var body: some View {
        Form {
            Section {
                Stepper(value: holdSeconds, in: 0...5) {
                    Text(verbatim: Lines.hold(seconds: app.settings.holdSeconds))
                }
            }
            Section {
                Picker(selection: fullSwipe) {
                    ForEach(Self.fullSwipeChoices, id: \.self) { setting in
                        Text(verbatim: Lines.fullSwipeSetting(setting))
                            .tag(setting)
                    }
                } label: {
                    Text(verbatim: Lines.fullSwipe)
                }
            } footer: {
                VStack(alignment: .leading, spacing: 4) {
                    Text(verbatim: Lines.fullSwipeFooter)
                    if let tripLine = app.fullSwipeTripLine() {
                        Text(verbatim: tripLine)
                    }
                }
            }
        }
        .navigationTitle(Text(verbatim: Lines.settings))
        .navigationBarTitleDisplayMode(.inline)
    }

    private var holdSeconds: Binding<Int> {
        Binding(get: { app.settings.holdSeconds }, set: { app.settings.holdSeconds = $0 })
    }

    private var fullSwipe: Binding<FullSwipeSetting> {
        Binding(get: { app.settings.fullSwipe }, set: { app.settings.fullSwipe = $0 })
    }
}
