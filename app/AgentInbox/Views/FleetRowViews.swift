import AgentInboxCore
import SwiftUI

// The Fleet's rows (§10.1 to §10.5, §15): a session's, a conductor's and a topic's. Each draws its presentation as Core
// made it (`FleetRow`, `ConductorRow`, `TopicRow`) and decides nothing: every text is the gateway's as it stands or a
// `Lines` member (C11.0). Each is one accessibility element that reads the presentation's label, at least 44 pt tall, and
// a button wherever a tap opens something. What is grey is in the secondary colour and also reads `as of {time}`, so that
// no colour says it alone: a row's values under them all, and a session's last line, where it is grey by its own read,
// directly under it.

/// A session's row (`fleet-session-{id}`): its word, none for a status this build does not know, its title, its host
/// where the row shows it, its role's mark, and its age at the trailing edge, on one line while they fit. Where they do
/// not, as a long title's on an iPhone, the head takes three lines (RR4 of the first runs on the development gateway):
/// the word with the age at the trailing edge, then the title, then the host and the mark together; and at the text
/// sizes where the word and the age, or the host and the mark, do not fit on a line either, those two stand one under
/// the other. Under the head the gateway's reason, then what the session does or last said, with that line's own `as of
/// {time}` under it while its read greys it (`FleetRow.lastAsOf`), then `as of {time}` while the row is grey. A tap
/// opens the session's detail (`open`).
struct FleetSessionRowView: View {
    let row: FleetRow
    /// Whether the host stands beside the title: under Needs you, whose sessions are of every host; a host's own section
    /// names it in its heading.
    let showsHost: Bool
    let open: @MainActor () -> Void

    var body: some View {
        FleetRowShell(identifier: "fleet-session-\(row.id)", label: row.accessibilityLabel, open: open) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    word
                    title
                    host
                    mark
                    Spacer(minLength: 8)
                    age
                }
                VStack(alignment: .leading, spacing: 2) {
                    if row.word != nil || row.age != nil {
                        ViewThatFits(in: .horizontal) {
                            HStack(alignment: .firstTextBaseline, spacing: 8) {
                                word
                                Spacer(minLength: 8)
                                age
                            }
                            VStack(alignment: .leading, spacing: 2) {
                                word
                                age
                            }
                        }
                    }
                    title
                    if showsHost || row.roleMark != nil {
                        ViewThatFits(in: .horizontal) {
                            HStack(alignment: .firstTextBaseline, spacing: 8) {
                                host
                                mark
                            }
                            VStack(alignment: .leading, spacing: 2) {
                                host
                                mark
                            }
                        }
                    }
                }
            }
            Text(verbatim: row.reason)
                .font(.subheadline)
                .foregroundStyle(row.grey ? Theme.secondary : .primary)
            if let last = row.last {
                Text(verbatim: last)
                    .font(.footnote)
                    .foregroundStyle(row.lastGrey ? Theme.secondary : .primary)
            }
            if let asOf = row.lastAsOf {
                FleetAsOf(asOf)
            }
            if let asOf = row.asOf {
                FleetAsOf(asOf)
            }
        }
    }

    /// The session's word (`fleet-word-{id}`); nothing for a status this build does not know.
    @ViewBuilder
    private var word: some View {
        if let word = row.word {
            Text(verbatim: word)
                .font(Theme.kind)
                .foregroundStyle(row.grey ? Theme.secondary : .primary)
                .accessibilityIdentifier("fleet-word-\(row.id)")
        }
    }

    /// The session's title (`fleet-title-{id}`).
    private var title: some View {
        Text(verbatim: row.title)
            .font(Theme.asker)
            .foregroundStyle(row.grey ? Theme.secondary : .primary)
            .accessibilityIdentifier("fleet-title-\(row.id)")
    }

    /// The host (`fleet-host-{id}`), where the row shows it.
    @ViewBuilder
    private var host: some View {
        if showsHost {
            Text(verbatim: row.host)
                .font(Theme.meta)
                .foregroundStyle(Theme.secondary)
                .accessibilityIdentifier("fleet-host-\(row.id)")
        }
    }

    /// The role's mark (`fleet-mark-{id}`); nothing for a session with no role.
    @ViewBuilder
    private var mark: some View {
        if let role = row.roleMark {
            Text(verbatim: role)
                .font(Theme.meta)
                .foregroundStyle(Theme.secondary)
                .accessibilityIdentifier("fleet-mark-\(row.id)")
        }
    }

    /// Since the session's last activity (`fleet-age-{id}`); nothing when its listing gives none.
    @ViewBuilder
    private var age: some View {
        if let age = row.age {
            Text(verbatim: age)
                .font(Theme.meta)
                .foregroundStyle(Theme.secondary)
                .accessibilityIdentifier("fleet-age-\(row.id)")
        }
    }
}

/// The director's or a steward's row (`conductor-{name}`, the identifier slice 1 gave it): its name and a steward's
/// `+{topic}`; the word and the reason of its session, where it has one; its line; and `as of {time}` while the row is
/// grey. A tap does `open`; a row with nothing to open, `nil`, is no button.
struct ConductorRowView: View {
    let row: ConductorRow
    let open: (@MainActor () -> Void)?

    var body: some View {
        FleetRowShell(identifier: "conductor-\(row.name)", label: row.accessibilityLabel, open: open) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline, spacing: 8) { name }
                VStack(alignment: .leading, spacing: 2) { name }
            }
            if row.word != nil || row.reason != nil {
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .firstTextBaseline, spacing: 8) { status }
                    VStack(alignment: .leading, spacing: 2) { status }
                }
                .foregroundStyle(row.grey ? Theme.secondary : .primary)
            }
            Text(verbatim: row.line)
                .font(.footnote)
                .foregroundStyle(row.grey ? Theme.secondary : .primary)
            if let asOf = row.asOf {
                FleetAsOf(asOf)
            }
        }
    }

    /// The name and, for a steward, its topic.
    @ViewBuilder
    private var name: some View {
        Text(verbatim: row.name)
            .font(Theme.asker)
            .foregroundStyle(row.grey ? Theme.secondary : .primary)
        if let topic = row.topic {
            Text(verbatim: topic)
                .font(Theme.meta)
                .foregroundStyle(Theme.secondary)
        }
    }

    /// The word of the conductor's session and its reason.
    @ViewBuilder
    private var status: some View {
        if let word = row.word {
            Text(verbatim: word)
                .font(Theme.kind)
        }
        if let reason = row.reason {
            Text(verbatim: reason)
                .font(.subheadline)
        }
    }
}

/// A topic's row (`fleet-topic-{channel}`): `+{channel}` over its posts, its newest post and its members, and `as of
/// {time}` while the row is grey. A tap opens the topic's screen (`open`).
struct TopicRowView: View {
    let row: TopicRow
    let open: @MainActor () -> Void

    var body: some View {
        FleetRowShell(identifier: "fleet-topic-\(row.id)", label: row.accessibilityLabel, open: open) {
            Text(verbatim: row.name)
                .font(Theme.asker)
                .foregroundStyle(row.grey ? Theme.secondary : .primary)
            Text(verbatim: row.line)
                .font(.footnote)
                .foregroundStyle(row.grey ? Theme.secondary : .primary)
            if let asOf = row.asOf {
                FleetAsOf(asOf)
            }
        }
    }
}

/// `as of {time}` under a grey row's values.
private struct FleetAsOf: View {
    let text: String

    init(_ text: String) {
        self.text = text
    }

    var body: some View {
        Text(verbatim: text)
            .font(Theme.meta)
            .foregroundStyle(Theme.secondary)
    }
}

/// What every row of the Fleet is: `content`, its lines one under the other, as wide as the list and at least 44 pt
/// tall, as one accessibility element found by `identifier` that reads `label`. With an `open` it is a plain-styled
/// button, the whole row its target, so that VoiceOver reads the row as one and Full Keyboard Access can reach it, as
/// slice 1's conductor rows were; without one it is an element with no action.
///
/// A Debug build launched under a fixture with `-AIFixtureRowParts YES` draws each row as a container of its own
/// texts, with no action, so that a UI test can read where each part of a row's head stands (`fleet-word-{id}` and
/// the rest); the layout is the one every launch draws. One element holds a row's texts otherwise, and XCTest sees
/// none of them apart.
private struct FleetRowShell<Content: View>: View {
    let identifier: String
    let label: String
    let open: (@MainActor () -> Void)?
    @ViewBuilder let content: () -> Content

    #if DEBUG
    private static var partsApart: Bool {
        UserDefaults.standard.string(forKey: "AIFixture") != nil && UserDefaults.standard.bool(forKey: "AIFixtureRowParts")
    }
    #else
    private static let partsApart = false
    #endif

    var body: some View {
        if Self.partsApart {
            lines
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier(identifier)
        } else if let open {
            Button(action: open) { lines }
                .buttonStyle(.plain)
                .accessibilityLabel(Text(verbatim: label))
                .accessibilityIdentifier(identifier)
        } else {
            lines
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text(verbatim: label))
                .accessibilityIdentifier(identifier)
        }
    }

    private var lines: some View {
        VStack(alignment: .leading, spacing: 2, content: content)
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .contentShape(Rectangle())
    }
}
