import Foundation

/// The modifier keys held with a key (§11): ⇧, ⌘ and ⌥.
public struct KeyModifiers: OptionSet, Sendable {
    public let rawValue: Int

    public init(rawValue: Int) {
        self.rawValue = rawValue
    }

    public static let shift = KeyModifiers(rawValue: 1 << 0)
    public static let command = KeyModifiers(rawValue: 1 << 1)
    public static let option = KeyModifiers(rawValue: 1 << 2)
}

/// Where a key is pressed (§11): whether the stream's list or an item, a chat among them, has the keyboard's focus; whether a
/// text field is active, which then takes the bare keys as text; and whether an answer is armed on a risky or protected item,
/// waiting for Return (§6.7).
public struct KeyContext: Equatable, Sendable {
    public var listFocused: Bool
    public var itemFocused: Bool
    public var textFieldActive: Bool
    public var armed: Bool

    public init(listFocused: Bool, itemFocused: Bool, textFieldActive: Bool, armed: Bool) {
        self.listFocused = listFocused
        self.itemFocused = itemFocused
        self.textFieldActive = textFieldActive
        self.armed = armed
    }
}

/// What a key does (§11): each row of the key map, and each command of the menu bar.
public enum KeyAction: Equatable, Sendable {
    /// The next or previous item, marking nothing read.
    case next, previous
    /// Opens the selected row.
    case open
    /// The option at `index` in the producer's order, from 0: a router's number, a steward's letter.
    case choose(index: Int)
    /// A yes/no's affirming and refusing options.
    case yes, no
    /// Answers with the option armed on a risky or protected item (§6.7).
    case confirm
    case reply, chat, pane
    /// Mark read on a notice or a question, Done for now on a chat.
    case markReadOrDone
    /// Pages the context down or up.
    case pageDown, pageUp
    /// Undoes John's latest write within its hold (§6.6).
    case undo
    /// Sends what the composer holds, in a chat or a reply; then goes on to the next item.
    case send, sendAndNext
    /// The command palette.
    case palette
    case search
    /// The sidebar's entries: the stream, the read history and the Fleet, whose part in slice 1 is the conductors.
    case showInbox, showRead, showFleet
    /// Shows or hides the iPad's inspector.
    case inspector
    /// Closes a sheet, leaves the composer, or goes back.
    case escape
    /// Shows the key map.
    case keyMap
}

/// The key map (§11, d1 §11.3): what each key does where it is pressed, and the table the `?` sheet shows.
///
/// Keys are named by what they type, `a` to `z` and `0` to `9` in lower case, `/` and `?`, and by these names: `return`,
/// `space`, `escape`, `upArrow` and `downArrow`.
public enum KeyMap {
    /// What `key` does, held with `modifiers`, in `context`; `nil` for a key that does nothing there.
    ///
    /// Bare keys act only while the list or the item has the focus and no text field is active, which takes them as text:
    /// `j` or `downArrow` the next item and `k` or `upArrow` the previous one; `return` or `o` open the selected row, in the
    /// list; `1` to `9` choose an option, a steward's letters in order; `y` and `n`; `r`, `c` and `p` Reply, Chat and Pane;
    /// `e` Mark read or Done for now; `space` pages down, and with ⇧ up; `z` undoes; `/` searches; and `?` shows the key map,
    /// typed with ⇧ or without it. While an answer is armed, `return` confirms it (§6.7). Any other modifier, or ⇧ with any
    /// other key, is not one of these.
    ///
    /// The ⌘ keys act text field or not: ⌘Return sends and ⌘⇧Return sends and goes on; ⌘K opens the palette and ⌘F searches;
    /// ⌘1, ⌘2 and ⌘3 show the stream, the read history and the Fleet; and ⌥⌘I the inspector. ⌘Z undoes only outside a text
    /// field, in which it stays the text's undo. `escape` acts everywhere.
    public static func action(key: String, modifiers: KeyModifiers, context: KeyContext) -> KeyAction? {
        if key == "escape" { return .escape }
        if modifiers.contains(.command) { return commandAction(key: key, modifiers: modifiers, context: context) }
        guard context.listFocused || context.itemFocused, !context.textFieldActive else { return nil }
        return bareAction(key: key, modifiers: modifiers, context: context)
    }

    /// The ⌘ keys.
    private static func commandAction(key: String, modifiers: KeyModifiers, context: KeyContext) -> KeyAction? {
        switch modifiers {
        case [.command]:
            switch key {
            case "return": return .send
            case "k": return .palette
            case "f": return .search
            case "1": return .showInbox
            case "2": return .showRead
            case "3": return .showFleet
            case "z": return context.textFieldActive ? nil : .undo
            default: return nil
            }
        case [.command, .shift]:
            return key == "return" ? .sendAndNext : nil
        case [.command, .option]:
            return key == "i" ? .inspector : nil
        default:
            return nil
        }
    }

    /// The bare keys, which only ⇧ goes with, for Space and `?`.
    private static func bareAction(key: String, modifiers: KeyModifiers, context: KeyContext) -> KeyAction? {
        if modifiers == [.shift] {
            switch key {
            case "space": return .pageUp
            case "?": return .keyMap
            default: return nil
            }
        }
        guard modifiers.isEmpty else { return nil }
        if key == "return", context.armed { return .confirm }
        switch key {
        case "j", "downArrow": return .next
        case "k", "upArrow": return .previous
        case "return", "o": return context.listFocused ? .open : nil
        case "y": return .yes
        case "n": return .no
        case "r": return .reply
        case "c": return .chat
        case "p": return .pane
        case "e": return .markReadOrDone
        case "space": return .pageDown
        case "z": return .undo
        case "/": return .search
        case "?": return .keyMap
        default:
            guard key.count == 1, let digit = Int(key), (1...9).contains(digit) else { return nil }
            return .choose(index: digit - 1)
        }
    }

    /// §11's table as the `?` sheet shows it: each row's keys and what they do, in the design's order and words, without its
    /// citations; the Fleet's part in slice 1 is the conductors.
    public static let rows: [(keys: String, action: String)] = [
        ("J or ↓, K or ↑", "Next or previous item, without marking anything read"),
        ("Return or O", "Open the selected row"),
        ("1 to 9", "Choose option 1 to 9 (a steward's A to D, in order)"),
        ("Y, N", "Yes, No"),
        ("Return, after an answer key on a risky or protected item", "Confirm it"),
        ("R, C, P", "Reply, Chat, Pane"),
        ("E", "Mark read (a notice or a question), or Done for now (a chat)"),
        ("Space, ⇧Space", "Page the context down or up"),
        ("Z or ⌘Z", "Undo the last write within its hold"),
        ("⌘Return", "Send, in a chat or a reply"),
        ("⌘⇧Return", "Send, then go to the next item"),
        ("⌘K", "Command palette: any action, any session, any item by id"),
        ("/ or ⌘F", "Search"),
        ("⌘1, ⌘2, ⌘3", "Inbox, Read, Fleet"),
        ("⌥⌘I", "Inspector"),
        ("Esc", "Close a sheet, leave the composer, go back"),
        ("?", "Show the key map"),
    ]

    /// The option a digit, `y` or `n` picks on `screen`'s answer bar (§6.4, §6.7, §11): for `choose(index:)`, the option at
    /// that place in the producer's order, a router's number and a steward's letter alike, one only the sheet of every option
    /// shows among them; for `yes` a yes/no's affirming option and for `no` its refusing one, the option whose label begins
    /// with the word `no` or `cancel` (C1.3), wherever the bar puts them. `nil` for any other action, for an option that is
    /// disabled or not there, and wherever the bar offers no answers: an item the device cannot act on (`deviceCanAct`), a
    /// withheld Positron item, one whose answer is on its way or queued, one that left the stream or changed on screen, a
    /// steward's whose steward is not ready, a notice. Whether the option answers at once or is armed first is the bar's
    /// `armed` (§6.7); an armed option only the sheet lists then shows on the panel with the bar's
    /// (`AnswerBar.optionButtons(armedKey:)`), so that Return answers no option the panel does not show.
    public static func option(for action: KeyAction, on screen: ShownScreen) -> OptionButton? {
        guard case .options(let buttons, let sheet, _, _, _, _, _) = screen.bar else { return nil }
        let options = screen.item.options ?? []
        let key: String?
        switch action {
        case .choose(let index):
            key = options.indices.contains(index) ? options[index].key : nil
        case .yes, .no:
            let refusing = options.filter(AnswerBar.isRefusing)
            guard screen.item.kind == .yesno, options.count == 2, refusing.count == 1 else { return nil }
            key = action == .no ? refusing[0].key : options.first { !AnswerBar.isRefusing($0) }?.key
        default:
            return nil
        }
        return (sheet ?? buttons).first { $0.key == key && $0.enabled }
    }

    /// The key of the answer `armed` on a risky or protected item, the item's id and the option's key, while `screen`, the
    /// screen John sees, still offers that option to be armed (§6.7; M51): the same item, an armed options bar, and the option
    /// enabled on it or on the sheet of every option. The arming lapses, `nil`, once the screen shows another item, or the
    /// item resolves, changes on screen, has an answer on its way or queued, or its option is disabled or gone, since its bar
    /// then offers no such option; so that Return never answers what John did not arm on what he sees.
    public static func armedKey(_ armed: (itemId: String, key: String)?, on screen: ShownScreen?) -> String? {
        guard let armed, let screen, armed.itemId == screen.item.id,
              case .options(let buttons, let sheet, _, _, _, _, true) = screen.bar,
              (sheet ?? buttons).contains(where: { $0.key == armed.key && $0.enabled })
        else { return nil }
        return armed.key
    }
}
