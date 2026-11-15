import AgentInboxCore
import SwiftUI

/// A context whose `context_format` is `markdown` (§6.2, C1.1, C2.2), as `MarkdownBlocks` reads it: the blocks in order, each
/// one's inline Markdown as `MarkdownBlocks.inline` renders it, and a fenced block set in SF Mono as written, never read as
/// Markdown. A table is a grid that scrolls sideways, as a fenced block does: its header's cells in semibold over a divider,
/// then its rows, each cell a text of its own, so that VoiceOver reads the cells in order and a UI test finds one by its
/// words. A text whose inline Markdown cannot be read shows as written. Every bullet takes one glyph, the same dot, since a
/// block cannot tell `- 1. two` from `1. two`: both keep `1. two` as their text, so a numbered item reads with its own number
/// after the dot. Only this view reads Markdown; a `plain` or `pane` context, and every other string from the gateway, shows as
/// sent (C0.4).
///
/// The context is an agent's last response, so its links are the agent's: only an `https` link is a link, drawn in the accent
/// and underlined, since no colour carries a meaning alone (§15), and a tap on one goes to the system; any other URL a tap
/// could reach, the app's own `agentinbox:` links among them, is discarded, so that no text from the gateway can start a
/// pairing or act in another app (`MarkdownBlocks.opens`; review 1 of Task 33).
struct MarkdownView: View {
    let blocks: [MarkdownBlock]

    init(_ text: String) {
        blocks = MarkdownBlocks.parse(text)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(Array(blocks.enumerated()), id: \.offset) { _, block in
                view(of: block)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .environment(\.openURL, OpenURLAction { url in
            MarkdownBlocks.opens(url) ? .systemAction : .discarded
        })
    }

    @ViewBuilder
    private func view(of block: MarkdownBlock) -> some View {
        switch block {
        case .paragraph(let text):
            Self.inline(text)
                .font(.body)
        case .heading(let level, let text):
            Self.inline(text)
                .font(Self.font(ofHeading: level))
                .accessibilityAddTraits(.isHeader)
        case .code(let text):
            ScrollView(.horizontal) {
                Text(verbatim: text)
                    .font(Theme.mono)
                    .fixedSize(horizontal: true, vertical: true)
                    .padding(8)
            }
            .background(.fill.tertiary, in: .rect(cornerRadius: 8))
        case .bullet(let text):
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Image(systemName: "circle.fill")
                    .font(.caption2)
                    .imageScale(.small)
                    .accessibilityHidden(true)
                Self.inline(text)
                    .font(.body)
            }
        case .quote(let text):
            Self.inline(text)
                .font(.body)
                .foregroundStyle(Theme.secondary)
                .padding(.leading, 12)
                .overlay(alignment: .leading) {
                    Capsule()
                        .fill(.secondary)
                        .frame(width: 3)
                }
        case .rule:
            Divider()
        case .table(let header, let rows):
            ScrollView(.horizontal) {
                Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 8) {
                    GridRow {
                        ForEach(Array(header.enumerated()), id: \.offset) { _, cell in
                            Self.inline(cell)
                                .font(.body.weight(.semibold))
                        }
                    }
                    Divider()
                    ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                        GridRow {
                            ForEach(Array(row.enumerated()), id: \.offset) { _, cell in
                                Self.inline(cell)
                                    .font(.body)
                            }
                        }
                    }
                }
            }
        }
    }

    /// `text`'s inline Markdown: emphasis, inline code and its `https` links, its whitespace kept; the text as written when it
    /// cannot be read as Markdown.
    private static func inline(_ text: String) -> Text {
        guard let attributed = MarkdownBlocks.inline(text) else { return Text(verbatim: text) }
        return Text(attributed.underliningLinks())
    }

    /// A heading's text style by its level, 1 to 6, each a Dynamic Type style (§15).
    private static func font(ofHeading level: Int) -> Font {
        switch level {
        case 1: .title2.bold()
        case 2: .title3.bold()
        case 3: .headline
        default: .subheadline.bold()
        }
    }
}

/// A text from the gateway by its format (C2.2; C0.4: text is bytes): only `markdown` is read as Markdown, through
/// `MarkdownView`; any other shows as sent, `pane` in SF Mono, and `plain` or a format this build does not know in body type.
/// The item screen's context and an agent's chat message show this way.
///
/// With `lines`, as a folded chat message is, it draws at most that many lines: a Markdown text then runs its blocks
/// together in one text (`MarkdownBlocks.folded(_:)`), since the bound of a view of blocks would hold for each block alone
/// (ruling on Task 34's folded messages, Task 35b).
struct FormattedText: View {
    let text: String
    let format: ContextFormat?
    /// The most lines drawn, `nil` for every line.
    var lines: Int?

    var body: some View {
        switch format {
        case .some(.markdown):
            if let lines {
                Text(MarkdownBlocks.folded(text).underliningLinks())
                    .font(.body)
                    .lineLimit(lines)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .environment(\.openURL, OpenURLAction { url in
                        MarkdownBlocks.opens(url) ? .systemAction : .discarded
                    })
            } else {
                MarkdownView(text)
            }
        default:
            Text(verbatim: text)
                .font(Self.font(for: format))
                .lineLimit(lines)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    /// The type a text of `format` shows in as sent: SF Mono for `pane`, body type for any other.
    static func font(for format: ContextFormat?) -> Font {
        format == .pane ? Theme.mono : .body
    }
}

extension AttributedString {
    /// The text with each of its links underlined, so that a link is not marked by its colour alone (§15): the accent keeps
    /// only about 3.2:1 against the body's text.
    fileprivate func underliningLinks() -> AttributedString {
        var underlined = self
        for run in runs where run.link != nil {
            underlined[run.range].underlineStyle = .single
        }
        return underlined
    }
}
