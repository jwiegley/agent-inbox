import AgentInboxCore
import SwiftUI

/// What changed since the commit John last approved, for him to read and approve (§12.1, §14.3): the router copy's commits and
/// its changed files, each with its diff, or the app repository's commits and its diff (`ReviewModel`). Each subject, path and
/// diff shows as hera sent it, a diff in SF Mono and scrolling sideways so that no line is wrapped, with `Diff truncated at 256
/// KiB` under one hera cut (C3.2). A file the approved copy or HEAD lacks, whose hash for that side is `null`, shows as a
/// file added or deleted does, by its path and git's diff of it, which names `/dev/null` for the missing side; the hashes
/// themselves are not shown.
///
/// Approve, under them, is offered for the review's head (`ReviewModel.approvable`), the one commit hera takes from the phone,
/// even when no listed commit is the head; it asks `Approve {first 7 of the head}?` and then approves it, signed with `sig`
/// from John's unlocked phone, and the model reads the review again after every attempt (C3.5; ruling on F5, F6, F15, F20).
/// While a diff of the review is altered, `Lines.reviewAltered` stands in its place: only hera's terminal approves it. hera's
/// refusal, such as `The review changed: look again.`, or the offline line shows as it stands (`ReviewModel.line`). Views
/// call `Lines` members and compose no text (C11.0).
struct ReviewView: View {
    let app: InboxApp
    let kind: ReviewModel.Kind

    /// The review's model, made from the pairing's client (`InboxApp.client`); `nil` without a pairing, which lists nothing.
    @State private var model: ReviewModel?
    /// The head John asked to approve and has not yet confirmed.
    @State private var approving: String?
    /// Whether an approval is on its way, so that a second tap sends nothing more.
    @State private var sending = false

    init(app: InboxApp, kind: ReviewModel.Kind) {
        self.app = app
        self.kind = kind
        _model = State(initialValue: app.client.map { ReviewModel(kind: kind, client: $0, offlineLine: { app.offlineLine }) })
    }

    var body: some View {
        List {
            if let line = model?.line {
                Text(verbatim: line)
                    .font(.footnote)
            }
            if let commits = model?.commits, !commits.isEmpty {
                Section {
                    ForEach(commits, id: \.commit) { commit in
                        commitRow(commit)
                    }
                } header: {
                    Text(verbatim: Lines.commits)
                }
            }
            changes
        }
        .navigationTitle(Text(verbatim: kind == .router ? Lines.routerCopy : Lines.builds))
        .navigationBarTitleDisplayMode(.inline)
        .safeAreaBar(edge: .bottom) { approveBar }
        .confirmationDialog(
            Text(verbatim: approving.map { Lines.approveCommit(Lines.shortCommit($0)) } ?? ""),
            isPresented: confirming, titleVisibility: .visible, presenting: approving
        ) { head in
            Button {
                approve(head)
            } label: {
                Text(verbatim: Lines.approve)
            }
            .accessibilityIdentifier("confirm-approve")
            Button(role: .cancel) {
                approving = nil
            } label: {
                Text(verbatim: Lines.cancel)
            }
        }
        .task { await model?.load() }
    }

    /// A commit's subject, as hera sent it, over its short form and its age.
    private func commitRow(_ commit: CommitInfo) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(verbatim: commit.subject)
            HStack(spacing: 8) {
                Text(verbatim: Lines.shortCommit(commit.commit))
                    .font(.footnote.monospaced())
                Text(verbatim: Ages.short(since: commit.at, now: app.now()))
                    .font(Theme.meta)
            }
            .foregroundStyle(Theme.secondary)
        }
    }

    /// The router copy's changed files, each with its path and its diff, or the builds' one diff.
    @ViewBuilder
    private var changes: some View {
        switch kind {
        case .router:
            if let files = model?.files, !files.isEmpty {
                Section {
                    ForEach(files, id: \.path) { file in
                        VStack(alignment: .leading, spacing: 8) {
                            Text(verbatim: file.path)
                                .font(Theme.mono.weight(.semibold))
                            DiffText(diff: file.diff, truncated: file.diffTruncated)
                        }
                    }
                } header: {
                    Text(verbatim: Lines.files)
                }
            }
        case .builds:
            if let diff = model?.diff, !diff.isEmpty {
                Section {
                    DiffText(diff: diff, truncated: model?.diffTruncated == true)
                } header: {
                    Text(verbatim: Lines.diff)
                }
            }
        }
    }

    /// Approve, for the review's head while the phone may approve it; `Lines.reviewAltered` in its place while a diff is
    /// altered.
    @ViewBuilder
    private var approveBar: some View {
        if let head = model?.approvable {
            Button {
                approving = head
            } label: {
                Text(verbatim: Lines.approve)
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.glassProminent)
            .disabled(sending)
            .frame(maxWidth: 420)
            .padding(.horizontal)
        } else if model?.diffAltered == true {
            Text(verbatim: Lines.reviewAltered)
                .font(.footnote)
                .frame(maxWidth: 420, alignment: .leading)
                .padding()
                .accessibilityIdentifier("review-altered")
        }
    }

    private var confirming: Binding<Bool> {
        Binding(get: { approving != nil }, set: { if !$0 { approving = nil } })
    }

    /// Approves `head`, which John has confirmed; the model reads the review again whatever hera answers.
    private func approve(_ head: String) {
        approving = nil
        guard let model, !sending else { return }
        sending = true
        Task {
            _ = await model.approve(head)
            sending = false
        }
    }
}

/// A unified diff as hera sent it, in SF Mono, scrolling sideways so that no line is wrapped, and the line that says hera cut it.
private struct DiffText: View {
    let diff: String
    let truncated: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            ScrollView(.horizontal) {
                Text(verbatim: diff)
                    .font(Theme.mono)
                    .fixedSize()
            }
            if truncated {
                Text(verbatim: Lines.diffTruncated)
                    .font(.footnote)
                    .foregroundStyle(Theme.secondary)
            }
        }
    }
}
