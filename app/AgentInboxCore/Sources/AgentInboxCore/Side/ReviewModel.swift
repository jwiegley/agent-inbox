import Foundation
import Observation

/// What changed since the last commit John approved, for him to read and approve: the commits and vendored files of the router
/// copy the gateway runs (§12.1), or the commits and diff of the app's repository, which hera's refresh installs (§14.3). John
/// approves from his unlocked phone, and the call is signed with `sig`, not `roster` (C3.5).
@MainActor @Observable
public final class ReviewModel {
    /// Which review the model makes.
    public enum Kind: Sendable {
        /// `GET /v1/router`: the director's six vendored modules (§12.1).
        case router
        /// `GET /v1/builds`: the app repository (§14.3).
        case builds
    }

    /// The commits since the approved one, as hera lists them (C3.2): newest first for the router. Empty before the first load.
    public private(set) var commits: [CommitInfo] = []
    /// The router copy's files that changed, each with its diff, its own `diffTruncated` and the hashes of its two versions.
    /// Always empty for the builds.
    public private(set) var files: [FileDiff] = []
    /// The builds' unified diff, as hera sent it; `nil` for the router, whose diffs are those of `files`, and before the first
    /// load.
    public private(set) var diff: String?
    /// Whether hera cut `diff` at 256 KiB. Always `false` for the router, whose files each carry their own flag.
    public private(set) var diffTruncated = false
    /// The repository's HEAD as the review gives it, the one commit the phone may approve (C3.5); `nil` before the first load.
    public private(set) var head: String?
    /// The commit approved last, `nil` before the first approval, which only the terminal makes, and before the first load.
    public private(set) var approved: String?
    /// Whether a diff of the review is altered (C3.2 `diff_altered`): the builds' diff, or any of the router's files'. Only the
    /// terminal approves such a review, and the view shows `Lines.reviewAltered` in place of Approve.
    public private(set) var diffAltered = false
    /// Why the last load or approval failed: hera's `error.reason` as it stands for a refusal, or the offline line when no
    /// answer came that could be read. `nil` when the last call worked.
    public private(set) var line: String?

    private let kind: Kind
    private let client: GatewayClient
    /// The offline line, C11.7's `Offline · last synced {time}` from the connection, which a call that no answer that could be
    /// read came back from shows (M13; `InboxApp.offlineLine`); `Offline` by default, the line for a device that never synced.
    private let offlineLine: @MainActor () -> String

    /// A model of the `kind` review. `offlineLine` gives the connection's offline line.
    public init(
        kind: Kind, client: GatewayClient, offlineLine: @escaping @MainActor () -> String = { Lines.offline(lastSynced: nil) }
    ) {
        self.kind = kind
        self.client = client
        self.offlineLine = offlineLine
    }

    /// The commit John may approve from the phone (C3.5; ruling on F5, F6, F15, F20): the review's `head`, while a commit was
    /// approved before, `head` is not that commit, and no diff of the review is altered; `nil` otherwise. `commits` lists only
    /// the commits that change the reviewed paths, so `head` need not be among them, and may be offered when `commits` is empty:
    /// hera approves `head` alone, and approving it is what clears the review.
    public var approvable: String? {
        guard let head, let approved, head != approved, !diffAltered else { return nil }
        return head
    }

    /// Reads what hera lists now. A load that fails leaves what was listed as it was.
    public func load() async {
        do {
            switch kind {
            case .router:
                let router = try await client.call(.router())
                commits = router.commits
                files = router.files
                head = router.head
                approved = router.approved?.commit
                diffAltered = router.files.contains(where: \.diffAltered)
            case .builds:
                let builds = try await client.call(.builds())
                commits = builds.commits
                diff = builds.diff
                diffTruncated = builds.diffTruncated
                head = builds.head
                approved = builds.approved?.commit
                diffAltered = builds.diffAltered
            }
            line = nil
        } catch let GatewayError.refused(_, refusal) {
            line = refusal.error.reason
        } catch {
            line = offlineLine()
        }
    }

    /// Approves `head`, the review's head John confirmed, and says whether hera took it. It goes only while `head` is still
    /// `approvable`, so that a review read again meanwhile never has John approve a commit he was not asked about; otherwise
    /// nothing is sent and it says no. A 2xx whose body cannot be read was taken all the same, since the reply is not read
    /// (ruling on Task 28's taken acts, Task 30b). Every attempt is followed at once by a load, so that the review shows what
    /// hera lists now: after an approval what is left, and after `review_stale` or `review_altered` the review as it stands,
    /// with its new head (ruling on F5). A refusal's reason, such as `The review changed: look again.` or `Already
    /// approved.`, or the offline line, stays as the line after that load.
    public func approve(_ head: String) async -> Bool {
        guard let commit = approvable, commit == head else { return false }
        let approval: Endpoint<ApprovedResponse> = switch kind {
        case .router: .approveRouter(commit: commit)
        case .builds: .approveBuild(commit: commit)
        }
        let failure: String?
        do {
            _ = try await client.call(approval)
            failure = nil
        } catch GatewayError.decoding {
            failure = nil
        } catch let GatewayError.refused(_, refusal) {
            failure = refusal.error.reason
        } catch {
            failure = offlineLine()
        }
        await load()
        if let failure { line = failure }
        return failure == nil
    }
}
