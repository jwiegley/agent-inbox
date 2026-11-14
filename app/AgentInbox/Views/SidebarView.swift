import AgentInboxCore
import SwiftUI

/// An entry of the iPad's sidebar, whose screen the content column shows (§11): the Inbox, Read, or a part of the Fleet.
enum SidebarSection: Hashable {
    case inbox, read
    case fleet(FleetPart)
}

/// The iPad's sidebar (§11): Inbox, with the gateway's count of the unread stream (C2.6), the stream; Read, the read history
/// (§5.4); and the Fleet's group, Needs you, Stewards and conductors, Topics and Hosts, each of which shows the Fleet in
/// the content column, scrolled to that part (§10.1). The entry picked stays highlighted while John works in the other
/// columns. Views call `Lines` members and compose no text (C11.0).
struct SidebarView: View {
    let app: InboxApp
    @Binding var section: SidebarSection?

    var body: some View {
        List(selection: $section) {
            // `Inbox 44`: the stream's title without its unreachable hosts, which the stream's own title names.
            entry(.inbox, Lines.inboxTitle(unread: app.counts?.unread, unreachable: [:]), symbol: "tray")
            entry(.read, Lines.read, symbol: "clock")
            Section {
                entry(.fleet(.needsYou), Lines.needsYouEntry, symbol: "exclamationmark.circle")
                entry(.fleet(.conductors), Lines.stewardsAndConductors, symbol: "person.2")
                entry(.fleet(.topics), Lines.topics, symbol: "number")
                entry(.fleet(.hosts), Lines.hosts, symbol: "server.rack")
            } header: {
                Text(verbatim: Lines.fleet)
            }
        }
    }

    /// The entry of `section`, `title` beside its symbol, which VoiceOver passes over, identified `sidebar-{section}`, a
    /// part of the Fleet by the part's own name, as `sidebar-needsYou`.
    private func entry(_ section: SidebarSection, _ title: String, symbol: String) -> some View {
        Label {
            Text(verbatim: title)
        } icon: {
            Image(systemName: symbol)
                .accessibilityHidden(true)
        }
        .tag(section)
        .accessibilityIdentifier(Self.identifier(of: section))
    }

    /// `sidebar-inbox`, `sidebar-read`, and for a part of the Fleet `sidebar-needsYou`, `sidebar-conductors`,
    /// `sidebar-topics` or `sidebar-hosts`.
    private static func identifier(of section: SidebarSection) -> String {
        switch section {
        case .inbox, .read: "sidebar-\(section)"
        case .fleet(let part): "sidebar-\(part)"
        }
    }
}
