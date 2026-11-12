import AgentInboxCore
import SwiftUI

/// An entry of the iPad's sidebar, whose screen the content column shows (§11).
enum SidebarSection: Hashable {
    case inbox, read, conductors
}

/// The iPad's sidebar (§11): Inbox, with the gateway's count of the unread stream (C2.6), the stream; Read, the read history
/// (§5.4); and the Fleet, whose part in slice 1 is the conductors (§7.8). The entry picked stays highlighted while John works
/// in the other columns. Views call `Lines` members and compose no text (C11.0).
struct SidebarView: View {
    let app: InboxApp
    @Binding var section: SidebarSection?

    var body: some View {
        List(selection: $section) {
            // `Inbox 44`: the stream's title without its unreachable hosts, which the stream's own title names.
            entry(.inbox, Lines.inboxTitle(unread: app.counts?.unread, unreachable: [:]), symbol: "tray")
            entry(.read, Lines.read, symbol: "clock")
            Section {
                entry(.conductors, Lines.conductors, symbol: "person.2")
            } header: {
                Text(verbatim: Lines.fleet)
            }
        }
    }

    /// The entry of `section`, `title` beside its symbol, which VoiceOver passes over, identified `sidebar-{section}`.
    private func entry(_ section: SidebarSection, _ title: String, symbol: String) -> some View {
        Label {
            Text(verbatim: title)
        } icon: {
            Image(systemName: symbol)
                .accessibilityHidden(true)
        }
        .tag(section)
        .accessibilityIdentifier("sidebar-\(section)")
    }
}
