#if targetEnvironment(macCatalyst)
import UIKit

/// Takes the Format and Help menus out of the main menu UIKit builds for the Mac (§11): nothing in the app formats text, and
/// it has no help. Format goes from the menu bar. Help does not: macOS puts a Help of its own there, with its search field
/// alone, which no public call takes away (hera, macOS 27.2, 2026-11-16), and §11 accepts it so long as it holds no entry of
/// the app's. So this and `CommandGroup(replacing: .help) {}` in `AgentInboxApp` keep the app's entries out of it.
final class MacMenus: UIResponder, UIApplicationDelegate {
    override func buildMenu(with builder: any UIMenuBuilder) {
        super.buildMenu(with: builder)
        guard builder.system == .main else { return }
        builder.remove(menu: .format)
        builder.remove(menu: .help)
    }
}
#endif
