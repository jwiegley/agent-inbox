import Foundation

/// Where a key press in the app goes (CC-16, §5.5, §11): to `InboxApp.keyed()` of the app last made, which each `InboxApp`
/// makes itself as it is made, so that no wire of the app target's can leave a Mac used from the keyboard alone absent. The
/// app target calls `noted()` from every place a key reaches: the window's touch observer, the key catcher's and the window's
/// own presses, each command of the menu bar, and each write a text field makes of John's own edit, whose presses reach none
/// of these (`wrote(_:over:)`; a chat's composer through `ChatModel.typed(_:)`). Text the app itself puts into a field is no
/// key press, and neither is a field's write that leaves its text as it was.
@MainActor
public enum KeyActivity {
    /// The app the keys reach: the one last made, while it lives.
    public internal(set) static weak var app: InboxApp?

    /// A key went down in the app: `InboxApp.keyed()`, which takes as many calls for one press as reach it.
    public static func noted() {
        app?.keyed()
    }

    /// A text field wrote `text` over `held`, the text it held: John's own edit, a key press, when the two differ, and
    /// nothing when they are the same, as when a field writes back what the app itself put there, which nobody need be
    /// there for.
    public static func wrote(_ text: String, over held: String) {
        if text != held { noted() }
    }
}
