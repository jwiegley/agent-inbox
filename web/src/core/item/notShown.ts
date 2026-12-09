// What hera says is not shown of a Codex patch, for the item's head (J196,
// John's answer of 2026-12-08: a patch is shown whole up to 400 lines and
// 40,000 characters, and one that is larger is answered at its terminal).
//
// hera writes the context of a Codex approval of a patch in one order (the
// gateway's `shape.codexask.shape_codex_approval`): the files, the patch in
// a fence, and then, only where the fence is not the patch as its record
// holds it, one line that says so: `Shown: the first 400 of the patch's 401
// lines. Not shown: 1.` for a patch that is cut, and her line of a patch of
// which serving changes a character. The line stands under the fence, which
// is under 400 lines of a patch that is cut: he would read it after he had
// read what it is about. So the screen says it in the item's head too, over
// the answers' place and over what scrolls, where he reads it first and
// while he scrolls; under the fence it stands as she wrote it.
//
// The line is found by where it stands and not by its words, which are
// hers to change: the context's last block, a paragraph, directly under a
// fenced block. An approval of a command has no fence in its context, and a
// patch shown whole has nothing under its fence.
import { parseBlocks } from "../markdown/blocks";
import type { Item } from "../wire/item";

// The rule that the risk of a Codex approval stands on (C1.2's `risk.rule`; the gateway's `shape.codexask.APPROVAL_RULE`).
export const CODEX_APPROVAL = "codex-approval";

// The context's format that is read as Markdown (C1.1).
const MARKDOWN = "markdown";

// hera's line of what the patch of `item` does not show, as she wrote it, its inline Markdown unread; null for an item that is no Codex
// approval, for one whose text is withheld, and where nothing stands under the context's last fence.
export function notShownOfThePatch(item: Item): string | null {
  if (item.risk.rule !== CODEX_APPROVAL || item.context === null || item.context_format !== MARKDOWN) return null;
  const blocks = parseBlocks(item.context);
  const last = blocks[blocks.length - 1], fence = blocks[blocks.length - 2];
  return last !== undefined && fence !== undefined && last.type === "paragraph" && fence.type === "code" ? last.text : null;
}
