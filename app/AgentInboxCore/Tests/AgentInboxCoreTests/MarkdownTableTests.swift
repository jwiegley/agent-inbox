import Foundation
import Testing
import AgentInboxCore

@Suite struct MarkdownTableTests {
    /// C3.7's example of a last response.
    @Test func aTableIsItsHeaderAndItsRows() {
        #expect(MarkdownBlocks.parse("a\n\n| File | Change | Lock |\n|---|---|---|\n| (1) | renames columns | short |\n| (2) | rewrites the index | about 4 min |\n\nb")
            == [.paragraph("a"),
                .table(header: ["File", "Change", "Lock"], rows: [["(1)", "renames columns", "short"], ["(2)", "rewrites the index", "about 4 min"]]),
                .paragraph("b")])
    }

    @Test func aPipeLineWithNoRuleUnderItStaysText() {
        #expect(MarkdownBlocks.parse("| a | b |\nno table") == [.paragraph("| a | b |\nno table")])
        #expect(MarkdownBlocks.parse("| a | b |") == [.paragraph("| a | b |")])
        #expect(MarkdownBlocks.parse("|---|---|") == [.paragraph("|---|---|")])
        #expect(MarkdownBlocks.parse("```\n| a |\n|---|\n```") == [.code("| a |\n|---|")])
    }

    @Test func aTableLeavesTheBlockAboveItAndARowIsPaddedOrCut() {
        #expect(MarkdownBlocks.parse("text\n| a | b |\n| :-- | --: |\n| 1 |\n| 1 | 2 | 3 |\nafter")
            == [.paragraph("text"), .table(header: ["a", "b"], rows: [["1", ""], ["1", "2"]]), .paragraph("after")])
        #expect(MarkdownBlocks.parse("- item\n| a |\n|---|") == [.bullet("item"), .table(header: ["a"], rows: [])])
        #expect(MarkdownBlocks.parse("| a | b\n|---|---|\n| 1 | 2") == [.table(header: ["a", "b"], rows: [["1", "2"]])])
    }

    @Test func aRuleOpensATableOnlyDirectlyUnderAPipeLineReadAsText() {
        // A blank line between them; a bullet's and a quote's own first line, whose mark comes before its `|`; a line that
        // begins with something else, a space included.
        #expect(MarkdownBlocks.parse("| a |\n\n|---|") == [.paragraph("| a |"), .paragraph("|---|")])
        #expect(MarkdownBlocks.parse("- | a |\n|---|") == [.bullet("| a |\n|---|")])
        #expect(MarkdownBlocks.parse("> | a |\n|---|") == [.quote("| a |\n|---|")])
        #expect(MarkdownBlocks.parse("a | b\n|---|") == [.paragraph("a | b\n|---|")])
        #expect(MarkdownBlocks.parse(" | a |\n|---|") == [.paragraph(" | a |\n|---|")])
        // A quote's later line is text, and so a header.
        #expect(MarkdownBlocks.parse("> q\n| a |\n|---|\n| 1 |") == [.quote("q"), .table(header: ["a"], rows: [["1"]])])
        // Under a row, a rule's line is another row.
        #expect(MarkdownBlocks.parse("| a |\n|---|\n| 1 |\n|---|") == [.table(header: ["a"], rows: [["1"], ["---"]])])
    }

    @Test func aTablesRuleIsOnlyPipesHyphensColonsAndSpacesWithAHyphen() {
        #expect(MarkdownBlocks.parse("| a | b |\n -- | :-: ") == [.table(header: ["a", "b"], rows: [])])
        #expect(MarkdownBlocks.parse("| a |\n| : |") == [.paragraph("| a |\n| : |")])
        #expect(MarkdownBlocks.parse("| a |\n|-x-|") == [.paragraph("| a |\n|-x-|")])
        // A tab is none of the four.
        #expect(MarkdownBlocks.parse("| a |\n|---|\t") == [.paragraph("| a |\n|---|\t")])
        // The rule and the bullet are tried first.
        #expect(MarkdownBlocks.parse("| a |\n---") == [.paragraph("| a |"), .rule])
        #expect(MarkdownBlocks.parse("| a |\n- |") == [.paragraph("| a |"), .bullet("|")])
    }

    @Test func aLineThatDoesNotBeginWithAPipeEndsTheTableAndIsReadByTheRules() {
        #expect(MarkdownBlocks.parse("| a |\n|---|\n| 1 |\n# h\n| b |\n|---|\n> q")
            == [.table(header: ["a"], rows: [["1"]]), .heading(level: 1, text: "h"), .table(header: ["b"], rows: []), .quote("q")])
        #expect(MarkdownBlocks.parse("| a |\n|---|\ntext\n| 1 |\n\n| b |\n|---|\n```\n| c |\n```")
            == [.table(header: ["a"], rows: []), .paragraph("text\n| 1 |"), .table(header: ["b"], rows: []), .code("| c |")])
        // A `|` further on in the line, after a space or a word, makes no row.
        #expect(MarkdownBlocks.parse("| a |\n|---|\n | 1 |") == [.table(header: ["a"], rows: []), .paragraph(" | 1 |")])
        #expect(MarkdownBlocks.parse("| a |\n|---|\n1 | 2") == [.table(header: ["a"], rows: []), .paragraph("1 | 2")])
    }

    @Test func aCellIsTheTextBetweenTwoPipesTrimmedOfSpacesAndTabs() {
        #expect(MarkdownBlocks.parse("|\t**a** \t|| b\\|c |  \n|-|-|-|-|\n|1|\t|") == [
            .table(header: ["**a**", "", "b\\", "c"], rows: [["1", "", "", ""]]),
        ])
    }

    @Test func aFoldedTableIsOneLineForEachRow() {
        #expect(String(MarkdownBlocks.folded("| a | **b** |\n|---|---|\n| 1 | 2 |").characters) == "a | b\n1 | 2")
    }
}
