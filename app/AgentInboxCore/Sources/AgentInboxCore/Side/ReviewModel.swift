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
    /// Why the last load or approval failed: hera's `error.reason` as it stands for a refusal, or the offline line when no
    /// answer came that could be read. `nil` when the last call worked.
    public private(set) var line: String?

    private let kind: Kind
    private let client: GatewayClient

    public init(kind: Kind, client: GatewayClient) {
        self.kind = kind
        self.client = client
    }

    /// Reads what hera lists now. A load that fails leaves what was listed as it was.
    public func load() async {
        do {
            switch kind {
            case .router:
                let router = try await client.call(.router())
                commits = router.commits
                files = router.files
            case .builds:
                let builds = try await client.call(.builds())
                commits = builds.commits
                diff = builds.diff
                diffTruncated = builds.diffTruncated
            }
            line = nil
        } catch let GatewayError.refused(_, refusal) {
            line = refusal.error.reason
        } catch {
            line = Lines.offline(lastSynced: nil)
        }
    }

    /// Approves `commit`, one that the last load listed (C3.5), and says whether hera took it. A refusal shows its reason as it
    /// stands, such as `Unknown commit.` and `Already approved.`; a 2xx whose body cannot be read was taken all the same, since
    /// the reply is not read (ruling on Task 28's taken acts, Task 30b). The model lists what it last read: the caller loads
    /// again to see what hera lists once the approval is in.
    public func approve(commit: String) async -> Bool {
        let approval: Endpoint<ApprovedResponse> = switch kind {
        case .router: .approveRouter(commit: commit)
        case .builds: .approveBuild(commit: commit)
        }
        do {
            _ = try await client.call(approval)
            line = nil
            return true
        } catch GatewayError.decoding {
            line = nil
            return true
        } catch let GatewayError.refused(_, refusal) {
            line = refusal.error.reason
        } catch {
            line = Lines.offline(lastSynced: nil)
        }
        return false
    }
}
