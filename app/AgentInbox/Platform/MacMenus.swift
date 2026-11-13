#if targetEnvironment(macCatalyst)
import UIKit

/// Takes the Format and Help menus out of the Mac's menu bar (§11): nothing in the app formats text, and it has no help.
/// SwiftUI's `CommandGroup(replacing: .help) {}` empties Help's items, but the system keeps the menu and its search field, so
/// the app's delegate removes both menus as UIKit builds the main menu.
final class MacMenus: UIResponder, UIApplicationDelegate {
    override func buildMenu(with builder: any UIMenuBuilder) {
        super.buildMenu(with: builder)
        guard builder.system == .main else { return }
        builder.remove(menu: .format)
        builder.remove(menu: .help)
    }
}
#endif
