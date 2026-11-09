import AgentInboxCore
import UserNotifications

/// The app's badge (§9.8): hera's `counts.badge`, which the sync engine sets at each sync, and nothing for 0. The app posts
/// no notification, so the one permission it asks for is the badge's, once pairing completes.
struct AppBadge: BadgeSetter {
    func set(_ count: Int) async {
        try? await UNUserNotificationCenter.current().setBadgeCount(count)
    }

    func requestAuthorization() async {
        _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.badge])
    }
}
