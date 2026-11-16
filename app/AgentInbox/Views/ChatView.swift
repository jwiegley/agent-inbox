import AgentInboxCore
import Combine
import SwiftUI
import UIKit
import os

/// A chat's screen (§7.2 to §7.7), opened by a chat's row or by Chat on an item.
///
/// Under the strip (§6.5, §6.6) run the chat's entries as its model lists them (`ChatModel.entries`): oldest first, by the
/// time each was made, then by `seq`; then the agent's live line while it works. Pinned at the bottom are the open questions
/// of the chat's session, or of its steward, each on the item screen's pinned panel, answered with path `screen`, and kept
/// at the version John read when it changes, under `Changed · Show new version`, until he takes the new one (§6.8), and kept
/// in place once it resolves, with Next, until the screen closes, or until a later one resolves or a new one is pinned: at
/// most one resolved question keeps its place, the newest (`ChatModel.pinned(open:drawn:stored:)`). While John writes,
/// each collapses to its question's line and its bar, so that the messages keep their room, and a resolved one to its line
/// and its state, with no Next of its own, the chat's Next under the composer being the same one. A pinned question's
/// Chat is offered only where it is held: Chat about this, after which the chat stays as it is, or No, then chat's sheet
/// over it (§6.9, C3.3); a held Chat's Undo on a chat it opened over the item's screen goes back to that screen. Then
/// come the chips, the composer, the line about the last send, and,
/// while the composer is empty, Next for a chat out of the stream (just made, done for now, or held), on which hera would
/// refuse Done for now (C3.4), and for any other chat Next straight after a send and Done for now otherwise
/// (`ChatModel.bottom`). A chat that takes no text from the device, such as a page's, has the item
/// screen's needs-the-pane bar in their place, Pane and Not a question (`AnswerBarView`), then Mark read, or Done for now for
/// a `chat:` id. A confirmation hera asks for shows as a dialog, `Send as a command?` or `Confirm: {effect}.` (C3.4).
///
/// The pinned questions are `OpenQuestionsView`'s, which a session's and a steward's detail draw too (§10.5, §10.6): their
/// panels, their answers, their Reply, Chat and Pane, and the Positron questions' whole copies. The screen reads which
/// questions are pinned (`refreshPinned()`) and says what their Next does.
///
/// The model is `InboxApp`'s (`chatModel(for:)`), so that text the flow puts back reaches the chat on screen (§9.5). The
/// screen reports its closing (`chatClosed(_:)`) once for each time it took the model, and the model goes once no screen that
/// took it is open and no hold of its is pending: two windows of an iPad can show one chat (§11). The chat opens at the
/// first agent message John has not seen, else at its end. It then notes that he has seen them, and its row loses its
/// unopened dot (§5.2, UX-9). A chat the store holds no snapshot of, which hera does not give, shows why, hera's refusal or
/// the offline line, and is tried again as the screen appears and as the app comes back to the front.
///
/// The list runs under the pinned bottom and ends above it. Where it stands, and what brings its end into sight, is
/// `ChatScroll`'s to say: the list goes to its end when the composer takes the focus and when John sends a message, takes
/// a chip or taps Send again, and a list that stands at its end is kept there as a message joins, a delivery line
/// changes, the keyboard comes or goes and the pinned panels grow or collapse, so that its newest message stays in sight
/// over the pinned bottom; a list John has scrolled back to read is left where he reads. The screen measures the list,
/// tells `ChatScroll` and makes the moves it answers with.
///
/// When the app leaves the front, idles or the Mac's screen locks, a Positron chat's text goes from its model, and the pinned
/// Positron questions' text from memory, which `OpenQuestionsView` holds (C1.6, §13.13). The model loads again once the
/// window shows Positron text again, and the questions are fetched again. The screen keeps of a Positron chat only its
/// withheld form, so that no text of it stays in the screen's own state.
///
/// Next, Done for now, Mark read and Not a question go on (§5.7). From a chat opened over another screen, as the item screen
/// Chat was tapped on, they go back to it. From the stream they go to the item screen of the first item a pass would come
/// to, the chat passed over, or back to the stream when none is left. Views call `Lines` members and compose no text (C11.0).
///
/// Where the device opens windows, an iPad's, the ⋯ menu offers `Open in New Window`, which shows the chat in a window of its
/// own, its value the chat's id (§11).
struct ChatView: View {
    let app: InboxApp
    let chatId: String
    @Binding var path: [Destination]

    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.supportsMultipleWindows) private var supportsMultipleWindows
    @Environment(\.openWindow) private var openWindow
    /// Pops the chat off the stack it was pushed on (`returnAfterUndo(_:)`).
    @Environment(\.dismiss) private var dismiss
    /// Whether going on from the chat, opened alone on its stack, goes to the pass's next item: from the stream, yes; on the
    /// iPad, from the conductors or the history beside it, no, it goes back to them.
    @Environment(\.chatGoesOnToThePass) private var goesOnToThePass
    /// Who holds the keys in the window (`SplitColumns.keys`; §11).
    @Environment(\.columnKeys) private var keys

    /// The chat as the screen opened it: its stored snapshot, or hera's copy while the store has none; of a Positron chat, the
    /// withheld form, whose text set only the model holds (C1.6). Its id, session and steward are what the screen reads.
    @State private var chat: Item?
    @State private var model: ChatModel?
    /// Whether the screen holds the model it took from `InboxApp.chatModel(for:)` since it last appeared, which its
    /// disappearance gives back with `chatClosed(_:)`.
    @State private var holdsModel = false
    /// The folded messages John has opened whole.
    @State private var unfolded: Set<String> = []
    /// Counts the screen's openings, after each of which it scrolls to where reading resumes.
    @State private var openings = 0
    /// Counts John's acts that take the list to its end (`toEnd()`): the composer taking the focus, a message sent, a
    /// chip taken, Send again.
    @State private var acts = 0
    /// Where the list stands (`ChatScroll`), noted as the list is measured and moved, never drawn from.
    @State private var list = ChatListStanding()
    /// Counts the app's returns to the front while the screen is shown, each of which loads the chat again, in a task tied to
    /// the screen's life (M34).
    @State private var returns = 0
    /// Whether the screen holds Positron text, from its opening or its last return (`cameBack()`) to the app's leaving the
    /// front, an idle purge or a screen lock (`forgetPositronText()`).
    @State private var inFront = true
    /// The confirmation hera asked for, as the dialog shows it.
    @State private var asked: ChatPrompt?
    /// The held Chat that opened this chat's screen over the item screen it was asked on, as the screen took it when it first
    /// appeared (`InboxApp.heldChatPushed`); `nil` for a chat opened any other way. Its Undo takes the screen back to the item
    /// (`returnAfterUndo(_:)`).
    @State private var openedBy: HeldChatReturn?
    /// The questions pinned above the composer, as the store held them at the stream's last update (`refreshPinned()`), never
    /// read again at each drawing, as each keystroke makes (ruling on Task 34's pinned questions, Task 35b).
    @State private var pinned: [Item] = []
    /// Whether the composer is focused, as SwiftUI's focus says; John writing is this or `editing` (`writing`).
    @FocusState private var composing: Bool
    /// Whether a text field or text view in the chat's window is being typed in, as UIKit tells each one that begins and ends
    /// editing: the composer, or a field of a sheet over the chat. In the iPad's detail column, with a hardware keyboard,
    /// SwiftUI's focus state did not follow the composer a tap put John in, though UIKit's editing began (iOS 26.4.1 Simulator;
    /// ChatUITests at :43), so the screen reads UIKit's too.
    @State private var editing = false
    /// The window the screen is in, which tells its composer's editing from another window's.
    @State private var place = WindowPlace()
    /// The chat's commands, which its keys and the menu bar read as they act (§11).
    @State private var commands = ScreenCommands()
    /// Why the chat could not be opened, while it cannot: hera's refusal, or the offline line.
    @State private var unloaded: String?

    /// Where the screen notes what failed, which names no text of the chat.
    private static let log = Logger(subsystem: "com.newartisans.agentinbox", category: "chat")

    /// The id of the end of the entries, where a chat whose messages John has all seen opens.
    private static let end = "end"
    /// The margin around the entries, in points; the end is the lower one.
    private static let margin: CGFloat = 16

    var body: some View {
        // How many entries the list holds as this drawing lays it out, which its measure carries (`ChatScroll.Measure`).
        let listed = model?.entries.count ?? 0
        return ScrollViewReader { proxy in
            ScrollView {
                if let model {
                    entries(model)
                } else if let unloaded {
                    Text(verbatim: unloaded)
                        .font(.footnote)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding()
                }
            }
            // The composer's Return starts a new line, so a drag down the messages is what puts the keyboard away.
            .scrollDismissesKeyboard(.interactively)
            // The list runs under the pinned bottom and ends above it, and nothing but a move keeps its end in sight as
            // the keyboard, the pinned panels and the messages change what shows: `ChatScroll` says which moves, from the
            // opening, John's acts and each measure of the list.
            .onChange(of: openings) { move(list.scroll.opened(firstUnread: model?.firstUnreadID), proxy) }
            .onChange(of: acts) { move(list.scroll.johnActed(), proxy) }
            .onChange(of: writing) { _, writes in
                if writes { toEnd() }
            }
            .onScrollPhaseChange { _, phase in
                let scrolled = list.johnScrolls
                list.johnScrolls = Self.isJohns(phase)
                // A finger went down on the list: a wheel's scroll, the Mac's, begins with none.
                if phase == .tracking { list.byTouch = true }
                guard scrolled, !list.johnScrolls else { return }
                // John's scroll at rest: the list is held where he left it (`ChatScroll.johnStopped`).
                let whole = model?.entries.map(\.id).filter(list.whollyInSight.contains) ?? []
                if let measure = list.measure {
                    move(list.scroll.johnStopped(byTouch: list.byTouch, at: measure, whollyInSight: whole), proxy)
                }
                list.byTouch = false
            }
            .onScrollGeometryChange(for: ChatScroll.Measure.self) { geometry in
                Self.measure(geometry, listed: listed)
            } action: { old, new in
                list.measure = new
                move(list.scroll.measured(from: old, to: new, johnScrolls: list.johnScrolls), proxy)
            }
        }
        .safeAreaBar(edge: .top) {
            StripView(app: app, undone: returnAfterUndo)
                .padding(.horizontal)
        }
        .safeAreaBar(edge: .bottom) {
            if let model {
                bottom(model)
            }
        }
        .navigationTitle(Text(verbatim: title))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { menu }
        .confirmationDialog(
            Text(verbatim: asked.map(Self.question) ?? ""), isPresented: confirming, titleVisibility: .visible
        ) {
            Button(action: confirm) {
                Text(verbatim: Lines.send)
            }
            Button(role: .cancel) {
                model?.cancelPrompt()
            } label: {
                Text(verbatim: Lines.cancel)
            }
        }
        .task { await open() }
        // Back in front: the model loads again, or a chat that could not be opened is tried again. SwiftUI cancels the task
        // with the screen, so that a screen gone meanwhile takes no model (M34).
        .task(id: returns) {
            guard returns > 0 else { return }
            if let model {
                await model.load()
            } else {
                await open()
            }
        }
        // The pinned questions follow the stream's updates, each of which follows every change to the items.
        .onChange(of: PinnedSource(chat: chat?.id, generation: app.stream.generation), initial: true) { refreshPinned() }
        // A model InboxApp kept while a hold was pending comes back holding the prompt it asked (ruling on Task 34's dialog,
        // Task 35b).
        .onChange(of: model?.prompt, initial: true) { _, prompt in asked = prompt }
        // Back in front, or past an idle purge or a screen lock, the chat loads again.
        .onChange(of: app.showsPositronText(at: scenePhase)) { _, shows in
            if shows { cameBack() }
        }
        // A purge that comes while the window shows Positron text, as when the app was back in front before it ended, loads
        // the chat again at once.
        .forgetsPositronText(app, forgetPositronText) {
            if app.showsPositronText(at: scenePhase) { cameBack() }
        }
        .takesKeys(
            in: KeyContext(listFocused: false, itemFocused: true, textFieldActive: writing, armed: false),
            front: holdsKeys, active: holdsKeys, screen: KeyResponder(commands, keyCommand))
        .onAppear(perform: takeHeldChat)
        .onDisappear(perform: disappeared)
        .background(WindowReader(place: place))
        .onReceive(Self.editingBegan) { note in
            if let field = note.object as? UIView, field.window != nil, field.window === place.window { editing = true }
        }
        .onReceive(Self.editingEnded) { note in
            guard let field = note.object as? UIView, field.window == nil || field.window === place.window else { return }
            editing = false
        }
    }

    /// Each text field or text view that begins editing, and each that ends it, as UIKit tells them (`Typing` hears the same).
    private static let editingBegan = NotificationCenter.default.publisher(for: UITextView.textDidBeginEditingNotification)
        .merge(with: NotificationCenter.default.publisher(for: UITextField.textDidBeginEditingNotification))
    private static let editingEnded = NotificationCenter.default.publisher(for: UITextView.textDidEndEditingNotification)
        .merge(with: NotificationCenter.default.publisher(for: UITextField.textDidEndEditingNotification))

    /// Whether John is writing, the composer focused by SwiftUI's account or by UIKit's: the pinned questions then collapse
    /// to their lines and bars, and the composer's keys are its own.
    private var writing: Bool {
        composing || editing
    }

    /// The ⋯ menu, where the device opens windows: `Open in New Window`, the chat in a window of its own (§11).
    @ToolbarContentBuilder
    private var menu: some ToolbarContent {
        if supportsMultipleWindows {
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Button {
                        openWindow(value: chatId)
                    } label: {
                        Text(verbatim: Lines.openInNewWindow)
                    }
                } label: {
                    Label { Text(verbatim: Lines.more) } icon: { Image(systemName: "ellipsis") }
                }
                .accessibilityIdentifier("chat-menu")
            }
        }
    }

    // MARK: What the screen draws

    /// The entries, the live line while the agent works, and the end, which a chat John has seen whole opens at and a list
    /// that stands at its end is kept at. The end is the list's own lower margin, so that a move to it shows the list to
    /// the last point it draws.
    private func entries(_ model: ChatModel) -> some View {
        LazyVStack(alignment: .leading, spacing: 20) {
            ForEach(model.entries) { entry in
                ChatMessageView(
                    entry: entry, sessionName: model.title, timeZone: app.timeZone, unfolded: unfolded.contains(entry.id),
                    undoable: undoable(entry), showMore: { unfolded.insert(entry.id) }, undo: undo,
                    sendAgain: {
                        toEnd()
                        Task { await model.resend(entry.id) }
                    })
                    // Which messages show whole, by one of which a list John left by the wheel is held. Whole is
                    // within what shows, between the bars and the pinned bottom: a message partly under either does
                    // not count (measured on hera, macOS 27.2).
                    .onScrollVisibilityChange(threshold: 1) { whole in
                        if whole { list.whollyInSight.insert(entry.id) } else { list.whollyInSight.remove(entry.id) }
                    }
                    .onDisappear { list.whollyInSight.remove(entry.id) }
            }
            if let live = model.liveLine {
                Text(verbatim: live)
                    .font(.footnote)
                    .foregroundStyle(Theme.secondary)
            }
            Color.clear
                .frame(height: Self.margin)
                .accessibilityHidden(true)
                .id(Self.end)
        }
        .padding([.horizontal, .top], Self.margin)
    }

    /// The pinned bottom: each open question of the session on a panel of its own (§7.1, §7.8; `OpenQuestionsView`), then
    /// the chat's own panel, the panels 8 pt apart. A pinned question's Next goes on, as the chat's own does (both are
    /// `goOn()`), and while John writes each collapses to its line and its bar, a resolved one without that Next. With no
    /// question pinned the chat's panel stands alone, nothing over it.
    private func bottom(_ model: ChatModel) -> some View {
        VStack(spacing: pinned.isEmpty ? 0 : 8) {
            OpenQuestionsView(
                app: app, items: pinned, host: .chat(chatId), path: $path, ownChat: chatId, collapsed: writing,
                next: { goOn() })
            chatPanel(model)
        }
    }

    /// The chat's own panel. A chat that takes text has the chips while the composer is empty, the composer, the line about
    /// the last send or the connection, then Done for now or Next. One that takes none has that line, the item screen's
    /// needs-the-pane bar for the reason the model gives, and the leaving of the chat under it.
    private func chatPanel(_ model: ChatModel) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            switch model.bottom {
            case .needsPane(let reason):
                composerLine(model.line)
                // The needs-the-pane bar offers no sheet of every option.
                AnswerBarView(
                    bar: .needsPane(reason: reason),
                    actions: AnswerBarActions(pane: openPane(of: chat), notAQuestion: notAQuestion),
                    showingAllOptions: .constant(false))
                leaveButton
            case let bottom:
                chips(model)
                // The field writes John's own edits, each a key press (`ChatModel.typed(_:)`, CC-16).
                ComposerView(draft: Binding(get: { model.draft }, set: { model.typed($0) }), composing: $composing) {
                    toEnd()
                    Task { await model.send() }
                }
                composerLine(model.line)
                control(bottom)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .panelGlass(in: .rect(cornerRadius: 20))
        .padding(.horizontal, 8)
        // The panel is a container a test finds, to see that what it draws lies within it: its frame is the panel's
        // own, as a pinned question's is (`pinnedPanel(swiped:)`), not the reach of what it holds.
        .contentShape(.accessibility, .rect)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("chat-panel")
    }

    /// The chips (§7.2): the quick replies hera found for the newest agent message's ask, each sent as John's own message.
    @ViewBuilder
    private func chips(_ model: ChatModel) -> some View {
        if !model.quickReplies.isEmpty {
            HStack(spacing: 8) {
                ForEach(Array(model.quickReplies.enumerated()), id: \.offset) { _, word in
                    Button {
                        toEnd()
                        Task { await model.sendQuickReply(word) }
                    } label: {
                        Text(verbatim: word)
                            .frame(minWidth: 44, minHeight: 44)
                    }
                    .buttonStyle(.bordered)
                    .buttonBorderShape(.capsule)
                    .accessibilityIdentifier("chip-\(word)")
                }
            }
        }
    }

    /// The model's line under the composer (`ChatModel.line`), as it stands.
    @ViewBuilder
    private func composerLine(_ line: String?) -> some View {
        if let line {
            Text(verbatim: line)
                .font(.footnote)
        }
    }

    /// What sits under the empty composer, as the model decides it (`ChatModel.bottom`; §7.2, C3.4): Next for a chat out of
    /// the stream, whatever was sent, and for any other chat Next straight after a send and Done for now otherwise. While the
    /// composer holds text, Send is the primary control and nothing sits under it.
    @ViewBuilder
    private func control(_ bottom: ChatBottom) -> some View {
        switch bottom {
        case .doneForNow:
            leaveButton
        case .next:
            Button(action: goOn) {
                Text(verbatim: Lines.next)
                    .font(.body.weight(.semibold))
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.borderedProminent)
        case .send, .needsPane:
            EmptyView()
        }
    }

    /// The leaving of the chat (§7.2, §7.3), named by what it does (`leaveTitle`): under the composer while it is empty, and
    /// under the needs-the-pane bar of a chat that takes no text.
    private var leaveButton: some View {
        Button(action: leave) {
            Text(verbatim: leaveTitle)
                .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.bordered)
        .accessibilityIdentifier("done-for-now")
    }

    /// The bar's title: the model's (`ChatModel.navigationTitle`); until the model is made, the stored chat's
    /// (`RowPresentation.navigationTitle(of:)`); else, before anything of the chat is loaded, `Positron item` for a chat asked
    /// for a Positron item and `Chat` for any other (`RowPresentation.navigationTitleBeforeLoading(positron:)`), never the
    /// chat's id (M23). A Positron chat's is `Positron item` whatever memory holds, since iPadOS hands it to the system, which
    /// shows it in App Exposé, the window switcher and the Window menu (F3); its asker shows over each agent message, in the
    /// content.
    private var title: String {
        if let model { return model.navigationTitle }
        return app.items(ids: [chatId]).first.map(RowPresentation.navigationTitle(of:))
            ?? RowPresentation.navigationTitleBeforeLoading(positron: ChatOpening.askedByPositron(chatId))
    }

    /// What leaving the chat is called: Done for now for a `chat:` id, and Mark read for a page's chat (§7.3).
    private var leaveTitle: String {
        chat?.isChatId == true ? RowAction.doneForNow.accessibilityName : RowAction.read.accessibilityName
    }

    /// Whether Undo under `entry`, a message of John's, undoes its hold. The message must be in its hold, and the strip must
    /// offer the Undo of that hold, found by its id (ruling on Task 34's Undo, Task 35b). `InboxApp.undo()` undoes John's
    /// newest write, so only then does it undo this message (§6.6).
    private func undoable(_ entry: ChatEntry) -> Bool {
        guard case .message(let message, _) = entry, message.from == .john, let delivery = message.delivery,
              delivery.state == .inHold, let strip = app.flow?.strip
        else { return false }
        return strip.target == chatId && strip.offersUndo(ofHold: delivery.holdId)
    }

    // MARK: The chat's life

    /// Opens the chat. It takes the stored snapshot, else the copy hera gives (`InboxApp.wholeOrLine`), as for a chat hera has
    /// just opened for an item, whose snapshot the store then keeps; when hera gives none, the screen shows why until a later
    /// try opens it (ruling on Task 34's chat that cannot be loaded, Task 35b). It loads the chat's model, scrolls to where
    /// reading resumes, and notes that John opened the chat and has seen its messages; a failure to note it is logged. A
    /// screen that closed meanwhile opens nothing, so that no model is kept for a screen that has gone.
    ///
    /// The model takes the chat as found. Of a Positron chat, whose copy from hera holds its text, the screen keeps the
    /// withheld form, which pins the same questions: the text stays with the model, which drops it when the app leaves the
    /// front, as `InboxApp` does every model's (C1.6, §13.13). The screen takes the model once for each time it appears, as
    /// `InboxApp` counts the screens that show a chat (`holdsModel`).
    private func open() async {
        let found: Item?
        if let stored = app.items(ids: [chatId]).first {
            found = stored
        } else {
            let whole = await app.wholeOrLine(chatId)
            guard !Task.isCancelled else { return }
            if whole.item == nil { unloaded = whole.line }
            found = whole.item
        }
        guard let found, !Task.isCancelled, let model = holdsModel ? self.model : app.chatModel(for: found) else { return }
        holdsModel = true
        unloaded = nil
        chat = found.positron ? found.withheldForm() : found
        self.model = model
        app.markOpened(chatId)
        // A chat opened while the window may show no Positron text, as by a link once the app has idled, holds none until it
        // may (`cameBack()`).
        inFront = app.showsPositronText(at: scenePhase)
        await model.load()
        guard !Task.isCancelled else { return }
        openings += 1
        do {
            try model.markSeen()
        } catch {
            Self.log.error("The chat's messages could not be noted as seen: \(String(describing: error))")
        }
    }

    /// The screen is no longer shown, closed or under a screen opened over it: it gives back the model it took, which goes once
    /// no screen that took it is open and no hold of its is pending (`InboxApp.chatClosed(_:)`), and takes it again when it
    /// shows again.
    private func disappeared() {
        guard holdsModel else { return }
        holdsModel = false
        app.chatClosed(chatId)
    }

    /// Makes the move `ChatScroll` answered with, none for `nil`: to a message, its top at the top of what shows, as the
    /// first agent message John has not seen when the chat opens (§7.2, UX-9); to the list's end, its lower margin at
    /// the lower edge of what shows, over the pinned bottom; or to keep a message in sight, which scrolls nothing while
    /// it shows whole and takes the stead of the move before it.
    private func move(_ move: ChatScroll.Move?, _ proxy: ScrollViewProxy) {
        switch move {
        case .message(let id): proxy.scrollTo(id, anchor: .top)
        case .end: proxy.scrollTo(Self.end, anchor: .bottom)
        case .inSight(let id): proxy.scrollTo(id)
        case nil: break
        }
    }

    /// John's act takes the list to its end (`ChatScroll.johnActed()`): the composer taking the focus, Send, a chip, Send
    /// again.
    private func toEnd() {
        acts += 1
    }

    /// The list's measure (`ChatScroll.Measure`), from the scroll view's: what shows is its container, which is what its
    /// insets leave, the bars' over it and the pinned bottom's and the keyboard's under it, and the offset counts from the
    /// top of what the list draws, where the scroll view's own counts from under its upper inset.
    private static func measure(_ geometry: ScrollGeometry, listed: Int) -> ChatScroll.Measure {
        ChatScroll.Measure(
            listed: listed, contentHeight: geometry.contentSize.height, visibleHeight: geometry.containerSize.height,
            offset: geometry.contentOffset.y + geometry.contentInsets.top)
    }

    /// Whether a scroll in `phase` is John's: his finger on the list or moving it, or the list coasting from it.
    private static func isJohns(_ phase: ScrollPhase) -> Bool {
        switch phase {
        case .tracking, .interacting, .decelerating: true
        case .idle, .animating: false
        @unknown default: false
        }
    }

    /// The app left the front, idled, or the Mac's screen locked: a Positron chat's text goes from its model (C1.6, §13.13).
    /// The pinned Positron questions' text goes from memory, and a reply sheet on one closes, by `OpenQuestionsView`'s own
    /// forgetting.
    private func forgetPositronText() {
        inFront = false
        model?.forgetPositronText()
    }

    /// The window shows Positron text again (`InboxApp.showsPositronText(at:)`) after the app left the front, idled or the
    /// screen locked: the model loads again (`returns`). The pinned questions are fetched again by `OpenQuestionsView`, which
    /// hears the same.
    private func cameBack() {
        guard !inFront else { return }
        inFront = true
        returns += 1
    }

    // MARK: What John does

    /// Sends the message the confirmation asks about again, confirmed (`ChatModel.confirmPrompt()`). The model keeps what it
    /// asked about until then, whichever the dialog does first, close or call this.
    private func confirm() {
        guard let model else { return }
        Task { await model.confirmPrompt() }
    }

    private var confirming: Binding<Bool> {
        Binding(get: { asked != nil }, set: { if !$0 { asked = nil } })
    }

    private func undo() {
        Task { await app.undo() }
    }

    /// Done for now on a `chat:` id, Mark read on a page's chat (`ChatModel.leave()`), held as every write is; then on.
    private func leave() {
        if let model { Task { await model.leave() } }
        goOn()
    }

    /// Not a question on the chat (§6.10), then on.
    private func notAQuestion() {
        if let item = app.items(ids: [chatId]).first ?? chat { write(.noise, on: item) }
        goOn()
    }

    /// The held Chat that pushed this chat over an item screen, taken once, as the screen first appears over that item screen
    /// (`ChatOpening.push`); a screen that shows again, after the pane over it, keeps what it took.
    private func takeHeldChat() {
        guard openedBy == nil, let pushed = app.heldChatPushed, pushed.chatId == chatId, path.last == .chat(chatId),
              itemScreenBeneath
        else { return }
        openedBy = pushed
        app.heldChatPushed = nil
    }

    /// Whether an item screen, the pager, lies beneath the chat on its stack.
    private var itemScreenBeneath: Bool {
        if case .item = path.dropLast().last { true } else { false }
    }

    /// Undo on the strip, or Z, asked to undo the write to `target`, with `outcome`: the Undo of the held Chat that opened this
    /// chat over the item screen beneath it takes the screen back to that item, which the pager still shows, whichever item of
    /// the pass it is, once the Undo took effect or waits for its 202 or a sync (`HeldChatReturn`; M8). Any other Undo leaves
    /// the screen as it is: one hera refused, as `Too late to undo: already sent.`, whose held Chat goes ahead here; one of
    /// another write, as a Reply held on an earlier item under a chat opened unheld; and one of a pinned question's Chat
    /// about this in its own session's chat. The chat is
    /// popped by `dismiss`, not by a write to `path`: in the iPad's detail column, whose stack follows `path` only while the
    /// column's own screen is the one on top (`SplitColumns`), a write that keeps the first screen left the chat on screen
    /// (iOS 26.4.1 Simulator), and the pop writes `path` back through the stack's binding, or the binding of the screen
    /// that presented the chat.
    private func returnAfterUndo(_ target: String, _ outcome: UndoOutcome) {
        guard path.last == .chat(chatId),
              HeldChatReturn.returns(
                openedBy, afterUndoOf: target, on: chatId, itemScreenBeneath: itemScreenBeneath, outcome: outcome)
        else { return }
        openedBy = nil
        dismiss()
    }

    /// What Pane does on the chat's needs-the-pane bar, and P (§6.9): it opens the pane of the chat's session, over the chat,
    /// while the chat is the screen shown; `nil`, which leaves Pane disabled, for a chat no session asks. A pinned question's
    /// Pane is `OpenQuestionsView`'s.
    private func openPane(of item: Item?) -> (@MainActor () -> Void)? {
        guard let session = item.flatMap(PaneSession.init(of:)) else { return nil }
        return {
            guard path.last == .chat(chatId) else { return }
            path.append(.pane(session))
        }
    }

    private func write(_ op: WriteOp, on item: Item) {
        guard let flow = app.flow else { return }
        Task { _ = await flow.write(op, item: item) }
    }

    /// Goes on from the chat (§5.7). Opened over another screen, as the item screen Chat was tapped on, it goes back to that
    /// screen, and so it does on the iPad from the conductors or the history beside it, whose detail it leaves empty
    /// (`chatGoesOnToThePass`). Opened from the stream, it goes to the item screen of the first item a pass would come to, the
    /// chat passed over (`ItemPager`), or back to the stream when none is left. A screen John has already left does nothing.
    /// The chat goes back by `goBack()`.
    private func goOn() {
        guard path.last == .chat(chatId) else { return }
        guard path.count == 1, goesOnToThePass else { return goBack() }
        var pager = ItemPager(first: chatId)
        pager.skip()
        // The stream's rows, as the pager walks them, never a read of the store whose failure left the walk empty (M18).
        path = pager.next(in: app.walk(of: pager)).map { [.item($0)] } ?? []
    }

    /// Goes back from the chat to the screen under it. A chat pushed over another screen, as over the item screen, is popped
    /// by `dismiss`, as `returnAfterUndo(_:_:)` pops it, never by a write to `path` that keeps the first screen, which in the
    /// iPad's detail column left the chat on screen (S2); a chat that is the first screen of the iPad's detail column, beside
    /// the conductors or the history, leaves it by a write that empties it.
    private func goBack() {
        if path.count > 1 {
            dismiss()
        } else {
            path.removeLast()
        }
    }

    // MARK: The keys (§11)

    /// Whether the keys act on the chat: while it is the screen on top, where the columns' one decision leaves them to
    /// it (`SplitColumns.keys`), as it does whenever a chat is on top, over a session's detail or a steward's too.
    private var holdsKeys: Bool {
        path.last == .chat(chatId) && !keys.listHolds
    }

    /// What the keys do in the chat. ⌘Return sends what the composer holds, and ⌘⇧Return sends it and goes on once hera has
    /// taken it, both while John writes too; J goes on, as Next does, marking nothing; C puts John in the composer, where the
    /// chat takes text; P opens the pane; E is Done for now, or Mark read on a page's chat, where the screen offers it; Z
    /// undoes John's latest write; and Escape leaves the composer, or else goes back. Everything else is the window's.
    private func keyCommand(_ action: KeyAction) -> (@MainActor () -> Void)? {
        guard let model else { return nil }
        let takesText = if case .needsPane = model.bottom { false } else { true }
        switch action {
        case .send:
            guard model.bottom == .send else { return nil }
            return {
                toEnd()
                Task { await model.send() }
            }
        case .sendAndNext:
            guard model.bottom == .send else { return nil }
            return {
                toEnd()
                Task {
                    await model.send()
                    if model.bottom == .next { goOn() }
                }
            }
        case .next:
            return path.last == .chat(chatId) ? goOn : nil
        case .chat:
            guard takesText else { return nil }
            return { composing = true }
        case .pane:
            return openPane(of: chat)
        case .markReadOrDone:
            switch model.bottom {
            case .doneForNow, .needsPane: return leave
            case .send, .next: return nil
            }
        case .undo:
            return app.undoCommand(then: returnAfterUndo)
        case .escape:
            if writing {
                return {
                    composing = false
                    UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
                }
            }
            guard path.last == .chat(chatId) else { return nil }
            return goBack
        default:
            return nil
        }
    }

    // MARK: Values

    /// Reads the questions pinned above the composer again (§6.8, §7.1, §7.8), at each update of the stream: those the
    /// model pins among the unread stream's items, by the chat's asker as it stands now (`ChatModel.pinnedItems(in:)`), not
    /// by the snapshot the screen opened with, as the store holds them, with the newest one drawn that has resolved
    /// since, which keeps its place with Next until the screen closes, or until a later one resolves or a new one is
    /// pinned (`ChatModel.pinned(open:drawn:stored:)`).
    private func refreshPinned() {
        guard let model else { return }
        let open = model.pinnedItems(in: (try? app.store.unreadItems()) ?? [])
        let openIds = Set(open.map(\.id))
        let left = pinned.map(\.id).filter { !openIds.contains($0) }
        pinned = ChatModel.pinned(open: open, drawn: pinned, stored: app.items(ids: left))
    }

    /// What the pinned questions are read again on: the chat, once opened, and the stream's update.
    private struct PinnedSource: Equatable {
        let chat: String?
        let generation: Int
    }

    /// The dialog's question for the confirmation hera asked for (C3.4, C11.1).
    private static func question(_ prompt: ChatPrompt) -> String {
        switch prompt {
        case .command: Lines.sendAsCommand
        case .control(_, let effect): Lines.confirmControl(effect)
        }
    }
}

/// Where a chat's screen notes how its list stands, read and written as the list is measured and moved, never drawn from.
@MainActor
private final class ChatListStanding {
    var scroll = ChatScroll()
    /// Whether John's finger moves the list, or it coasts from it.
    var johnScrolls = false
    /// Whether a finger went down on the list in John's scroll now under way: a wheel's or a key's scroll has none.
    var byTouch = false
    /// The messages that show whole.
    var whollyInSight: Set<String> = []
    /// The list's last measure, `nil` before the first.
    var measure: ChatScroll.Measure?
}

extension EnvironmentValues {
    /// Whether a chat opened alone on its stack goes on to the pass's next item at Done for now or Next (`ChatView.goOn()`):
    /// on the iPhone's stack and beside the iPad's stream; not beside the iPad's conductors or history, where it goes back.
    @Entry var chatGoesOnToThePass = true
}
