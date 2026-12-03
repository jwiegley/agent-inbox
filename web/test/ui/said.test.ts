// A line that comes while a sheet stands is heard by a reader of the page
// only where the region it comes into was in the page before it (the polish
// wave's audit 2, row 12). The two sheets that say why a Send was refused,
// the Reply's and the letter sheet's, keep that region from the start and
// put the line into it; the field names the line as what says more of it;
// and the Reply's region for hera's question takes no room while it is
// empty. The sheets are drawn under a dialog's hooks, which no test here can
// run: each is read off its file's text.
import { describe, expect, it } from "vitest";
import { decl } from "../support/css";
import { readText } from "../support/node";

describe("a sheet's lines come into regions that stand from the start", () => {
  it("theReplysRefusalAndHerasQuestionEachComeIntoAStandingRegion", () => {
    const reply = readText("src/ui/item/ReplySheet.tsx");
    // The refusal: a region with no condition of its own, and the line inside it under the condition, which carries no role of its own.
    expect(reply).toContain('          <div role="status">\n            {refused && <p class="field-status" id={lineId} data-tone="danger" data-testid="sheet-line">{state.line}</p>}\n          </div>');
    // hera's question, its two answers with it.
    expect(reply).toContain('        <div role="status">\n          {state.asksCommand && (\n            <div class="quote" data-tone="attention">\n              <p data-testid="sheet-command">{state.line ?? L.sendAsCommand}</p>');
    expect(reply.match(/role="status"/g)).toHaveLength(2);
    expect(reply).not.toMatch(/&& <[a-z]+ [^>]*role="status"/);
    // The field names its hint always, and the refusal's line while there is one.
    expect(reply).toContain('const fieldId = "sheet-text-" + kind, hintId = "sheet-hint-" + kind, lineId = "sheet-line-" + kind;');
    expect(reply).toContain('aria-describedby={refused ? hintId + " " + lineId : hintId}');
    // Empty, the question's region gives up the space the sheet puts over each of its parts: nothing in the sheet stands lower for it.
    expect(decl(readText("src/styles/item.css"), '.item-sheet > [role="status"]:empty', "margin-top")).toBe("0");
  });

  it("theLetterSheetsRefusalComesIntoAStandingRegionThatItsFieldNames", () => {
    const letters = readText("src/ui/item/ConditionSheet.tsx");
    expect(letters).toContain('          <div role="status">\n            {state.line !== null && <p class="field-status" id={LINE_ID} data-tone="danger" data-testid="sheet-line">{state.line}</p>}\n          </div>');
    expect(letters.match(/role="status"/g)).toHaveLength(1);
    expect(letters).toContain("aria-describedby={state.line !== null ? LINE_ID : undefined}");
    expect(letters).toContain('const LINE_ID = "sheet-line-condition";');
  });
});
