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

    @Test func aTableLeavesTheBlockAboveItAndARowIsPaddedOrKeepsItsExcessInItsLastCell() {
        #expect(MarkdownBlocks.parse("text\n| a | b |\n| :-- | --: |\n| 1 |\n| 1 | 2 | 3 |\nafter")
            == [.paragraph("text"), .table(header: ["a", "b"], rows: [["1", ""], ["1", "2 | 3"]]), .paragraph("after")])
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
            .table(header: ["**a**", "", "b|c"], rows: [["1", "", ""]]),
        ])
    }

    /// The ruling on Task 8b's parked finding (T2, T22): `\|` reads as a pipe inside its cell, as GFM has it, and divides
    /// nothing, in a header, in a row and in a code span.
    @Test func anEscapedPipeIsAPipeInsideItsCell() {
        #expect(MarkdownBlocks.parse(#"""
            | a \| b | c |
            |---|---|
            | `x\|y` | z |
            | \| | \|\| |
            """#) == [.table(header: ["a | b", "c"], rows: [["`x|y`", "z"], ["|", "||"]])])
        // A backslash escapes the character after it, whatever it is: of `\\|` the pipe divides, and `\\\|` is a backslash
        // and an escaped pipe. Any other escape stays as written, for the inline Markdown to read.
        #expect(MarkdownBlocks.parse(#"""
            | a | b |
            |---|---|
            | 1\\| 2 |
            | 1\\\| 2 |
            | \*x\* | y\
            """#) == [.table(header: ["a", "b"], rows: [[#"1\\"#, "2"], [#"1\\| 2"#, ""], [#"\*x\*"#, #"y\"#]])])
        // The rule's own line is read as before: an escaped pipe is none of its four characters.
        #expect(MarkdownBlocks.parse(#"""
            | a |
            |-\|-|
            """#) == [.paragraph("| a |\n|-\\|-|")])
        #expect(String(MarkdownBlocks.folded("| a \\| b |\n|---|\n| 1 |").characters) == "a | b\n1")
    }

    /// The same ruling: a row's cells past the header's count are kept in its last cell as written, never dropped, so no
    /// word of a last response is lost with no sign: a pipe in a code span that divided its cell, a column too many.
    @Test func aRowsExcessCellsAreKeptInItsLastCellAsWritten() {
        #expect(MarkdownBlocks.parse("| code | note |\n|---|---|\n| `x|y` | z |") == [.table(header: ["code", "note"], rows: [["`x", "y` | z"]])])
        #expect(MarkdownBlocks.parse("| a |\n|---|\n| 1 |  2\t|3\n|1|2|3| \t") == [.table(header: ["a"], rows: [["1 |  2\t|3"], ["1|2|3"]])])
        // As written: an escaped pipe in the excess keeps its backslash, and an empty cell among it its pipes.
        #expect(MarkdownBlocks.parse(#"""
            | a | b |
            |---|---|
            | 1 | 2 \| 3 | 4 |
            | 1 | | | 4 |
            | 1 | 2 |
            """#) == [.table(header: ["a", "b"], rows: [["1", #"2 \| 3 | 4"#], ["1", "| | 4"], ["1", "2"]])])
        // Every row still has as many cells as the header.
        guard case .table(let header, let rows)? = MarkdownBlocks.parse("| a | b | c |\n|-|-|-|\n| 1 |\n| 1 | 2 | 3 | 4 | 5 |").first else {
            Issue.record("no table"); return
        }
        #expect(rows == [["1", "", ""], ["1", "2", "3 | 4 | 5"]] && rows.allSatisfy { $0.count == header.count })
    }

    /// T3 and T9, ruled: a header line with no cell, a `|` alone, opens no table, in which every row would vanish; its
    /// lines read as a paragraph.
    @Test func aHeaderWithNoCellOpensNoTable() {
        #expect(MarkdownBlocks.parse("|\n|-|") == [.paragraph("|\n|-|")])
        #expect(MarkdownBlocks.parse("| \t \n|---|\n| 1 | 2 |\nafter") == [.paragraph("| \t \n|---|\n| 1 | 2 |\nafter")])
        #expect(MarkdownBlocks.parse("text\n|\n|---|---|") == [.paragraph("text\n|\n|---|---|")])
        // An empty cell is a cell: `||` heads a table of one column.
        #expect(MarkdownBlocks.parse("||\n|-|\n| 1 |") == [.table(header: [""], rows: [["1"]])])
        // The rule's line, read as text under a header with no cell, can head a table itself, as any pipe line can.
        #expect(MarkdownBlocks.parse("|\n|-|\n|-|\n| 1 |") == [.paragraph("|"), .table(header: ["-"], rows: [["1"]])])
    }

    @Test func aFoldedTableIsOneLineForEachRow() {
        #expect(String(MarkdownBlocks.folded("| a | **b** |\n|---|---|\n| 1 | 2 |").characters) == "a | b\n1 | 2")
    }
}
