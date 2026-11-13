import AgentInboxCore
import SwiftUI

/// A topic's screen (§10.5; C3.7), which its row in the Fleet opens: under the title `+{channel}`, the topic's purpose as
/// agent-mail lists it; its row's line, its posts in 7 days, its newest post and its members; the subscribers agent-mail
/// lists, by name; and the steward whose topic it is, a button that opens that steward's detail, or `No steward`.
///
/// The screen is a fleet view (`showsFleet`), and it draws the fleet's model and holds nothing of the fleet itself: the
/// topic as the snapshot lists it. What is as of a read of the channels too old is grey and says `as of {time}` (C3.7),
/// and the grey follows the model's ticks. The model is emptied at every purge of Positron text (C1.6, §13.13), which
/// leaves the screen with nothing until the snapshot is read again. Every text of agent-mail's shows as it stands, and
/// every other is a `Lines` member (C11.0).
struct TopicView: View {
    let app: InboxApp
    let channel: String
    @Binding var path: [Destination]

    var body: some View {
        let fleet = app.fleet
        let topic = fleet?.topic(channel)
        return ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let fleet, let topic {
                    AtEachTick(fleet: fleet) {
                        if let row = row(of: topic, in: fleet) {
                            about(topic, row)
                        }
                    }
                    DetailSection(Lines.subscribersListed) {
                        ForEach(topic.subscribers, id: \.self) { name in
                            Text(verbatim: name)
                                .font(.body)
                        }
                    }
                    steward(of: topic)
                } else if let fleet, fleet.snapshot == nil, let line = fleet.line {
                    // No snapshot is held, as after a purge, and its read failed: hera's reason or the offline line.
                    Text(verbatim: line)
                        .font(.footnote)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding()
        }
        .navigationTitle(Text(verbatim: Lines.plus(channel)))
        .navigationBarTitleDisplayMode(.inline)
        .showsFleet(app, .topic(channel))
    }

    /// The topic's row as the Fleet shows it (`TopicRow`); `nil` while no snapshot is held to judge its grey by.
    private func row(of topic: FleetTopic, in fleet: FleetModel) -> TopicRow? {
        guard let clock = fleet.clock(now: app.now()) else { return nil }
        return TopicRow.make(topic: topic, sources: fleet.snapshot?.sources, clock: clock, timeZone: app.timeZone)
    }

    /// `Purpose` over the topic's purpose, then its row's line, and `as of {time}` while the row is grey, with the purpose
    /// and the line in the secondary colour, which never says so alone (§15).
    @ViewBuilder
    private func about(_ topic: FleetTopic, _ row: TopicRow) -> some View {
        DetailSection(Lines.purpose) {
            Text(verbatim: topic.purpose)
                .font(.body)
                .foregroundStyle(row.grey ? Theme.secondary : .primary)
        }
        VStack(alignment: .leading, spacing: 4) {
            Text(verbatim: row.line)
                .font(.callout)
                .foregroundStyle(row.grey ? Theme.secondary : .primary)
            if let asOf = row.asOf {
                Text(verbatim: asOf)
                    .font(Theme.meta)
                    .foregroundStyle(Theme.secondary)
            }
        }
    }

    /// `Steward {name}`, at least 44 pt tall (§15), which opens the steward's detail over the topic while the topic is the
    /// screen shown; `No steward` for a topic that none keeps.
    @ViewBuilder
    private func steward(of topic: FleetTopic) -> some View {
        if let name = topic.steward {
            Button {
                guard path.last == .topic(channel) else { return }
                path.append(.steward(name))
            } label: {
                Text(verbatim: Lines.stewardNamed(name))
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.bordered)
        } else {
            Text(verbatim: Lines.noSteward)
                .font(.body)
                .foregroundStyle(Theme.secondary)
        }
    }
}
