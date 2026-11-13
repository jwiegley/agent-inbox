import Foundation

/// Where a key press in the app goes (CC-16, §5.5, §11): to `InboxApp.keyed()` of the app last made, which each `InboxApp`
/// makes itself as it is made, so that no wire of the app target's can leave a Mac used from the keyboard alone absent. The
/// app target calls `noted()` from every place a key reaches: the window's touch observer, the key catcher's and the window's
/// own presses, each command of the menu bar, and each edit of a text field's text, whose presses reach none of these.
@MainActor
public enum KeyActivity {
    /// The app the keys reach: the one last made, while it lives.
    public internal(set) static weak var app: InboxApp?

    /// A key went down in the app: `InboxApp.keyed()`, which takes as many calls for one press as reach it.
    public static func noted() {
        app?.keyed()
    }
}
