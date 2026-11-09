import AgentInboxCore
import SwiftUI

/// The app's entry point. For now its one window shows the commit the build was made from (C9.4), until the composition
/// root replaces it.
@main
struct AgentInboxApp: App {
    var body: some Scene {
        WindowGroup {
            Text(verbatim: BuildInfo.commit(from: Bundle.main.infoDictionary))
                .accessibilityIdentifier("build-commit")
        }
    }
}
