import Foundation

/// What the build says about itself: the commit it was made from and when its profile ends (C9.4). The app reports both
/// with every sync, and the gateway checks the commit against the commits John approved.
public enum BuildInfo {
    /// The key of `Info.plist` that holds the commit.
    private static let commitKey = "AIBuildCommit"

    /// The commit the build was made from: `AIBuildCommit` of `info` when it is 40 lowercase hex, else `dev`.
    ///
    /// A Simulator or development build says `dev`, and so does a build whose `Info.plist` still holds the unexpanded
    /// `$(AI_BUILD_COMMIT)`, a value of another type, or no key at all.
    public static func commit(from info: [String: Any]?) -> String {
        guard let commit = info?[commitKey] as? String, Ids.isCommit(commit) else { return "dev" }
        return commit
    }

    /// The build `bundle` holds: its commit, and the expiry of its `embedded.mobileprovision`.
    ///
    /// A bundle with no profile, such as every Simulator build, or one whose profile has no readable expiry reports
    /// `profileExpiresAt` as `nil`, and the sync then leaves `profile_expires` out (C2.4).
    public static func report(bundle: Bundle) -> BuildReport {
        let expires = bundle.url(forResource: "embedded", withExtension: "mobileprovision")
            .flatMap { try? Data(contentsOf: $0) }
            .flatMap { ProvisioningProfile.expirationDate(in: $0) }
        return BuildReport(commit: commit(from: bundle.infoDictionary), profileExpiresAt: expires.map { WireTime(date: $0) })
    }
}
