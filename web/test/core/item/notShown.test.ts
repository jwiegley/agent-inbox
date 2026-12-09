// What hera says is not shown of a Codex patch, for the item's head (J196): which item has such a line, and that it is hers as she wrote it. The
// client's own; the gateway's side is shape/codexask.py and its tests.
import { describe, expect, it } from "vitest";
import { itemScreen } from "../../../src/core/item/itemScreen";
import { CODEX_APPROVAL, notShownOfThePatch } from "../../../src/core/item/notShown";
import { NO_MARKS } from "../../../src/core/stream/local";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { fixture, readText, repoRoot } from "../../support/node";

const FILES = "Files:\n\n- `/home/dev/made-up/project/src/store.py`\n- `/home/dev/made-up/project/src/keep.py`";
const CUT = "Shown: the first 400 of the patch's 401 lines. Not shown: 1.";
const NOT_AS_IT_IS = "Not shown as it is: a value of this patch is masked, or a character of it is not served.";

// A patch's fence as hera writes it: `lines` of the patch, and the line that stands for what was cut where `cut`.
function fence(lines: readonly string[], cut = false, ticks = "```"): string {
  return ticks + "text\n" + [...lines, ...(cut ? ["..."] : [])].join("\n") + "\n" + ticks;
}

const PATCH = ["*** Begin Patch", "*** Update File: src/store.py", "@@", "+kept = True", "", "-kept = False", "*** End Patch"];

// A Codex approval of a patch whose context is `parts`, joined as hera joins them.
function approval(parts: readonly string[], change: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture("c17-poll"))), ask: "Would you like to make the following edits?", context: parts.join("\n\n"), context_format: "markdown",
    risk: { level: "risky", rule: CODEX_APPROVAL, context_word: null }, ...change };
}

describe("what hera says is not shown of a Codex patch", () => {
  it("isHerLineUnderThePatchsFenceAsSheWroteIt", () => {
    expect(notShownOfThePatch(approval([FILES, fence(PATCH, true), CUT]))).toBe(CUT);
    expect(notShownOfThePatch(approval([FILES, fence(PATCH), NOT_AS_IT_IS]))).toBe(NOT_AS_IT_IS);
    // A patch with no file that could be named, and one whose own lines hold a fence of three: hers is then one longer.
    expect(notShownOfThePatch(approval([fence(PATCH, true), CUT]))).toBe(CUT);
    expect(notShownOfThePatch(approval([FILES, fence([...PATCH.slice(0, 4), "+```text", "+inside", "+```", "", "Shown: not hers", "", ...PATCH.slice(4)], true, "````"), CUT]))).toBe(CUT);
    // Found by its place and not by its words, which are hers to change.
    expect(notShownOfThePatch(approval([FILES, fence(PATCH, true), "Cut after 400 lines; 1 more."]))).toBe("Cut after 400 lines; 1 more.");
    // The screen holds it for the head.
    const screen = (item: Item) => itemScreen({ item, shownVersion: null, nowMs: Date.parse("2026-11-07T22:19:55.000Z"), timeZone: "UTC", size: "standard", local: NO_MARKS });
    expect([screen(approval([FILES, fence(PATCH, true), CUT])).notShown, screen(approval([FILES, fence(PATCH)])).notShown]).toEqual([CUT, null]);
  });

  it("isNoLineOfAPatchShownWholeNorOfAnyOtherItem", () => {
    // Shown whole: nothing stands under its fence.
    expect(notShownOfThePatch(approval([FILES, fence(PATCH)]))).toBeNull();
    // A paragraph inside the patch is the patch's, under no fence's end.
    expect(notShownOfThePatch(approval([fence([...PATCH.slice(0, 4), "", "Shown: not hers"])]))).toBeNull();
    // An approval of a command has no fence, and its last line is where it runs.
    expect(notShownOfThePatch(approval(["Reason: the build needs the network", "Directory: `/home/dev/made-up/project`"]))).toBeNull();
    // Under a fence stands something that is no paragraph, or a paragraph stands under one that is under no fence.
    expect(notShownOfThePatch(approval([FILES, fence(PATCH), "- a file"]))).toBeNull();
    expect(notShownOfThePatch(approval([fence(PATCH), FILES, CUT]))).toBeNull();
    expect(notShownOfThePatch(approval([CUT]))).toBeNull();
    // The same context on an item that is no Codex approval, on one whose rule is withheld, in a format that is not read, and no context at all.
    const cut = [FILES, fence(PATCH, true), CUT];
    expect(notShownOfThePatch(approval(cut, { risk: { level: "risky", rule: "warden-hold", context_word: null } }))).toBeNull();
    expect(notShownOfThePatch(approval(cut, { risk: { level: "risky", rule: null, context_word: null } }))).toBeNull();
    expect(notShownOfThePatch(approval(cut, { context_format: "pane" }))).toBeNull();
    expect(notShownOfThePatch(approval(cut, { context: null }))).toBeNull();
  });

  // The gateway's own words for what the rule stands on: the approval's rule, the order of its context, the patch before what is said of it, and
  // the two lines she says there.
  it("standsOnTheGatewaysRuleAndOnTheOrderOfItsContext", () => {
    const shaper = readText(repoRoot + "/gateway/agent_inbox/shape/codexask.py");
    expect(shaper).toContain('\nAPPROVAL_RULE = "' + CODEX_APPROVAL + '"');
    expect(shaper).toContain("        patch, cut, whole = _patch(asked.cmd)\n");
    expect(shaper).toMatch(/context = "\\n\\n"\.join\(filter\(None, \("Files:\\n\\n" \+ [^\n]+\n\s+if files else None, patch, cut\)\)\) or None\n/);
    expect(shaper).toContain('\nNOT_AS_IT_IS = "' + NOT_AS_IT_IS + '"\n');
    expect(shaper).toContain('said = f"Shown: the first {whole} of the patch\'s {len(served)} lines. Not shown: {len(served) - whole}."');
  });
});
