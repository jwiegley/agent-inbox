import AgentInboxCore
import SwiftUI

/// What changed since the commit John last approved, for him to read and approve (§12.1, §14.3): the router copy's commits and
/// its changed files, each with its diff, or the app repository's commits and its diff (`ReviewModel`). Each subject, path and
/// diff shows as hera sent it, a diff in SF Mono and scrolling sideways so that no line is wrapped, with `Diff truncated at 256
/// KiB` under one hera cut (C3.2).
///
/// Approve, under them, asks `Approve {first 7 of the commit}?` and then approves the newest commit listed, the first, which is
/// the one a refresh takes, signed with `sig` from John's unlocked phone; once hera has taken it the review is read again, so
/// that it lists what is left (C3.5; ruling on Task 28's approval, Task 30b). hera's refusal, such as `Already approved.`, or
/// the offline line shows as it stands (`ReviewModel.line`). Views call `Lines` members and compose no text (C11.0).
struct ReviewView: View {
    let app: InboxApp
    let kind: ReviewModel.Kind

    /// The review's model, made from the pairing's client (`InboxApp.client`); `nil` without a pairing, which lists nothing.
    @State private var model: ReviewModel?
    /// The commit John asked to approve and has not yet confirmed.
    @State private var approving: CommitInfo?
    /// Whether an approval is on its way, so that a second tap sends nothing more.
    @State private var sending = false

    init(app: InboxApp, kind: ReviewModel.Kind) {
        self.app = app
        self.kind = kind
        _model = State(initialValue: app.client.map { ReviewModel(kind: kind, client: $0) })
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
            Text(verbatim: approving.map { Lines.approveCommit(Lines.shortCommit($0.commit)) } ?? ""),
            isPresented: confirming, titleVisibility: .visible, presenting: approving
        ) { commit in
            Button {
                approve(commit)
            } label: {
                Text(verbatim: Lines.approve)
            }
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

    /// Approve, for the newest commit listed, while there is one.
    @ViewBuilder
    private var approveBar: some View {
        if let newest = model?.commits.first {
            Button {
                approving = newest
            } label: {
                Text(verbatim: Lines.approve)
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.glassProminent)
            .disabled(sending)
            .frame(maxWidth: 420)
            .padding(.horizontal)
        }
    }

    private var confirming: Binding<Bool> {
        Binding(get: { approving != nil }, set: { if !$0 { approving = nil } })
    }

    /// Approves `commit`, which John has confirmed, and reads the review again once hera has taken it.
    private func approve(_ commit: CommitInfo) {
        approving = nil
        guard let model, !sending else { return }
        sending = true
        Task {
            if await model.approve(commit: commit.commit) { await model.load() }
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
