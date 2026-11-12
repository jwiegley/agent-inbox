import AgentInboxCore
import SwiftUI

/// The answers that wait under one run's `Not sent ({n}) · Review` (§9.5): each with its asker's title and when it was given,
/// with Send, which sends it as an outbox answer goes (`AnswerFlow.sendFromReview`), and Discard, which takes it out unsent
/// (`AnswerFlow.discardFromReview`). An answer to an item that was in no run waits under the rest, as `Outbox.notSentCounts`
/// counts it. What a Send comes to that is not hera's taking it shows under the list, as it stands; the sheet closes once
/// nothing is left in it. A read of the outbox that fails shows `Lines.storeCouldNotBeRead` for 2 s, and the answers as they
/// were (ruling on Task 32's reads, Task 35b).
struct NotSentSheet: View {
    let app: InboxApp
    let run: StreamRun
    @Environment(\.dismiss) private var dismiss
    @State private var entries: [OutboxEntry] = []
    /// The answers whose Send or Discard is under way, whose buttons wait.
    @State private var acting: Set<String> = []
    @State private var line: String?
    /// The line shown for 2 s when the outbox cannot be read.
    @State private var notice = TransientLine()

    var body: some View {
        NavigationStack {
            List {
                ForEach(entries) { entry in
                    VStack(alignment: .leading, spacing: 6) {
                        Text(verbatim: entry.title)
                            .font(Theme.asker)
                        if let key = entry.key {
                            Text(verbatim: Lines.notSentAnswer(key: key, givenAt: Lines.hm(entry.givenAt.date, app.timeZone)))
                                .font(Theme.meta)
                                .foregroundStyle(Theme.secondary)
                        }
                        HStack(spacing: 12) {
                            Button { send(entry) } label: { Text(verbatim: Lines.send) }
                                .buttonStyle(.borderedProminent)
                            Button(role: .destructive) { discard(entry) } label: { Text(verbatim: Lines.discard) }
                                .buttonStyle(.bordered)
                        }
                        .controlSize(.large)
                        .disabled(acting.contains(entry.id) || app.flow == nil)
                    }
                    .padding(.vertical, 4)
                }
                if let line {
                    Text(verbatim: line)
                        .font(.footnote)
                }
                if let line = notice.text {
                    Text(verbatim: line)
                        .font(.footnote)
                }
            }
            .navigationTitle(Text(verbatim: Lines.notSent))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button { dismiss() } label: { Text(verbatim: Lines.done) }
                }
            }
        }
        .onAppear { reload() }
    }

    /// The outbox's answers for review in this run, as of now; returns whether they could be read, else shows the 2 s line
    /// and leaves them as they were.
    @discardableResult
    private func reload() -> Bool {
        do {
            entries = try app.outbox.review(now: WireTime(date: app.now())).filter { ($0.run ?? .rest) == run }
            return true
        } catch {
            notice.show(Lines.storeCouldNotBeRead, sleep: app.sleep)
            return false
        }
    }

    private func send(_ entry: OutboxEntry) {
        guard let flow = app.flow else { return }
        acting.insert(entry.id)
        Task {
            let result = await flow.sendFromReview(entry.id)
            acting.remove(entry.id)
            switch result {
            case .held: line = nil
            case .queued: line = Lines.queued
            case .refused(let refusal), .uncertain(let refusal): line = refusal
            }
            settle()
        }
    }

    private func discard(_ entry: OutboxEntry) {
        guard let flow = app.flow else { return }
        flow.discardFromReview(entry.id)
        settle()
    }

    /// Reads the answers again after a Send or a Discard, and closes the sheet once none is left.
    private func settle() {
        if reload(), entries.isEmpty { dismiss() }
    }
}
