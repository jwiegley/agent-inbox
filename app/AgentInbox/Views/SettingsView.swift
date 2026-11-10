import AgentInboxCore
import SwiftUI

/// John's settings (§5.6, §6.6), kept by `InboxApp.settings` in the store as they change: the hold every write waits on hera,
/// `Hold {n} s` from 0 to 5, doubled while VoiceOver runs; and the full swipe, On, Off or Automatic, listed here since the
/// setting's type lists no cases. While Automatic has turned the full swipe off, the screen says why, `Full swipe turned off:
/// {n} of {m} corrected`, until John changes the setting, which clears the trip (ruling on Task 27's verdict, Task 30b). Views
/// call `Lines` members and compose no text (C11.0).
struct SettingsView: View {
    let app: InboxApp

    /// Why the full swipe is off, read again at each change of the settings: the line reads the time log.
    @State private var tripLine: String?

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
                if let tripLine {
                    Text(verbatim: tripLine)
                }
            }
        }
        .navigationTitle(Text(verbatim: Lines.settings))
        .navigationBarTitleDisplayMode(.inline)
        .onChange(of: app.settings, initial: true) { tripLine = app.fullSwipeTripLine() }
    }

    private var holdSeconds: Binding<Int> {
        Binding(get: { app.settings.holdSeconds }, set: { app.settings.holdSeconds = $0 })
    }

    private var fullSwipe: Binding<FullSwipeSetting> {
        Binding(get: { app.settings.fullSwipe }, set: { app.settings.fullSwipe = $0 })
    }
}
