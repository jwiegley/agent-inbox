import AgentInboxCore
import SwiftUI

// What a session's detail and a steward's are both made of (§10.5, §10.6), each written once so that the two screens, and
// the fleet views after them, draw and act alike: a section under its heading, the foot pinned under the screen with its
// Chat, the ages that follow the model's ticks, the open items read from the store, and a session's last response, which
// the iPad's inspector draws too. What Chat does is `FleetOpening.chat`.

/// A section's heading on a detail, which VoiceOver reads as a header.
struct DetailHeading: View {
    let title: String

    init(_ title: String) {
        self.title = title
    }

    var body: some View {
        Text(verbatim: title)
            .font(.headline)
            .accessibilityAddTraits(.isHeader)
    }
}

/// `content` under the heading `title`, as wide as its place.
struct DetailSection<Content: View>: View {
    let title: String
    let content: Content

    init(_ title: String, @ViewBuilder content: () -> Content) {
        self.title = title
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            DetailHeading(title)
            content
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// What is pinned at a detail's foot, on the panels' glass: the line `notice` shows for 2 s, why a chat could not be
/// opened, over `content`, the screen's buttons.
struct DetailFoot<Content: View>: View {
    let notice: TransientLine
    let content: Content

    init(notice: TransientLine, @ViewBuilder content: () -> Content) {
        self.notice = notice
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let line = notice.text {
                Text(verbatim: line)
                    .font(.footnote)
            }
            content
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .panelGlass(in: .rect(cornerRadius: 20))
        .padding(.horizontal, 8)
    }
}

/// Chat at a detail's foot, found by `identifier`: as wide as its place and at least 44 pt tall (§15). It does `chat`
/// (`FleetOpening.chat`), and nothing while there is none, as until the fleet has listed what the detail shows.
struct DetailChatButton: View {
    let identifier: String
    let chat: (@MainActor () -> Void)?

    var body: some View {
        Button {
            chat?()
        } label: {
            Text(verbatim: Lines.chatAction)
                .font(.body.weight(.semibold))
                .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.borderedProminent)
        .disabled(chat == nil)
        .accessibilityIdentifier(identifier)
    }
}

/// Draws `content` again at each tick of the fleet's model (`FleetModel.ticks`), so that the ages and the grey in it follow
/// the clock (C3.7) while the screen around it, a long last response or a DIGEST.md among it, is not drawn again each
/// second. A session's detail and a steward's draw their ages in it.
struct AtEachTick<Content: View>: View {
    let fleet: FleetModel
    @ViewBuilder let content: () -> Content

    var body: some View {
        let _ = fleet.ticks
        content()
    }
}

/// `Last response {time}` over a session's last response (§10.6), as its detail serves it, `detail`: through `MarkdownView`
/// when hera says it is Markdown, else as sent; `Last response cut at 64 KB` under a text hera cut; and, while the read
/// behind it is too old or the snapshot is, `as of {time}` from that read (`FleetModel.lastResponseAsOf`), with the text
/// in the secondary colour, which never says so alone (§15). A session that hera read and that has said nothing reads `No last response`; one whose last
/// response hera has not read yet shows nothing here (`SessionDetail.showsNoLastResponse`), and the model reads its
/// detail again soon. The session's detail draws it, and the iPad's inspector for the session of the selected item
/// (§11); the text is found by `identifier`, each screen's own.
///
/// The text's view is made here, once for each detail read, and only its colour follows the ticks, so that a long
/// response's Markdown is not read again each second.
struct LastResponseView: View {
    let app: InboxApp
    let fleet: FleetModel
    let sessionId: String
    let detail: SessionDetail
    let identifier: String

    var body: some View {
        if let response = detail.lastResponse {
            let text = Group {
                if response.isMarkdown {
                    MarkdownView(response.text)
                } else {
                    Text(verbatim: response.text)
                        .font(.body)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            // An element of its own that keeps its texts, a table's cells among them, as elements under it.
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier(identifier)
            AtEachTick(fleet: fleet) {
                let asOf = fleet.lastResponseAsOf(sessionId, now: app.now())
                let grey = asOf != nil
                DetailSection(Lines.lastResponse(at: response.at.map { Lines.hm($0.date, app.timeZone) })) {
                    if let asOf {
                        Text(verbatim: Lines.asOf(Lines.hm(asOf.date, app.timeZone)))
                            .font(Theme.meta)
                            .foregroundStyle(Theme.secondary)
                    }
                    text
                        .foregroundStyle(grey ? Theme.secondary : .primary)
                    if response.truncated {
                        Text(verbatim: Lines.lastResponseCut)
                            .font(.footnote)
                            .foregroundStyle(Theme.secondary)
                    }
                }
            }
        } else if detail.showsNoLastResponse {
            Text(verbatim: Lines.noLastResponse)
                .font(.body)
                .foregroundStyle(Theme.secondary)
        }
    }
}

extension View {
    /// Keeps `items` the open items a detail draws as panels (`DetailPanels`): those `listed` names, a session's open
    /// items or a steward's open questions as the fleet's model lists them (`FleetModel.openItems(of:)`), as the store
    /// holds them, a `chat:` item left out. They are read as the screen appears, when the list changes, and at each of
    /// the app's updates, each of which follows every change to the items; never again at each drawing.
    ///
    /// While the model cannot say what the detail lists, `listed` `nil`, as from each purge of Positron text until the
    /// fleet is read again, the detail keeps the ids it drew last, and still reads their items from the store. The ids
    /// are of stored items and carry nothing of the fleet's, whose own words all go blank at the purge (C1.6, §13.13).
    /// So the panels stay, and a sheet open on a personal question with them (F6 of the dashboard's whole-branch
    /// review); a list the model does give, an empty one too, replaces them.
    func readsOpenItems(_ listed: [String]?, of app: InboxApp, into items: Binding<[Item]>) -> some View {
        modifier(OpenItemsReading(listed: listed, app: app, items: items))
    }
}

/// `readsOpenItems(_:of:into:)`.
private struct OpenItemsReading: ViewModifier {
    let listed: [String]?
    let app: InboxApp
    @Binding var items: [Item]
    /// The ids the detail last knew it lists: ids of stored items alone, kept while the model cannot say.
    @State private var ids: [String] = []

    func body(content: Content) -> some View {
        content.onChange(of: OpenItemsSource(listed: listed, updates: app.updates), initial: true) { _, source in
            ids = DetailPanels.ids(held: ids, listed: source.listed)
            items = DetailPanels.drawn(app.items(ids: ids))
        }
    }
}

/// What a detail's open items are read again on: the ids the fleet lists, `nil` while it cannot say, and the app's
/// updates.
private struct OpenItemsSource: Equatable {
    let listed: [String]?
    let updates: Int
}
