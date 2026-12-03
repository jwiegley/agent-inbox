// Why a control cannot be pressed (the polish wave's audit 2, row 7; John's
// rule that he is never shown a control he cannot use without being told
// what to do instead): one line of core/lines.ts, or hera's own, in the
// look's reason style, which the control names in `aria-describedby`
// (Button's `describedBy`), as an option's and an escape's reason are drawn
// (ui/item/AnswerBar.tsx).
//
// Two forms. `Reason` is a line that is there with its reason and not
// without it, for a place where its coming moves nothing a press could be
// aimed at: the foot of a menu, a line a screen has already. `ReasonRoom`
// keeps its line's room while there is no reason, for a control that John's
// own press makes ready, as a letter chosen readies Send: the line under it
// empties and nothing under the line moves. An empty room holds one space
// that does not break, which gives it a line's height, and is hidden from a
// reader of the page.
//
// Each is a function of its props and keeps nothing.
import type { VNode } from "preact";

// The one character of an empty room: a space that does not break, so that the line keeps its height.
const NO_WORDS = "\u00A0";

export interface ReasonProps {
  // The id the control names in `aria-describedby`.
  id: string;
  // The reason: a line of core/lines.ts, or hera's as it stands; null for none.
  reason: string | null;
  testid?: string;
}

// The reason's line, drawn only while there is a reason.
export function Reason({ id, reason, testid }: ReasonProps): VNode | null {
  return reason === null ? null : <p class="option-reason" id={id} data-testid={testid}>{reason}</p>;
}

// The reason's line with its room kept: drawn always, and empty while there is no reason.
export function ReasonRoom({ id, reason, testid }: ReasonProps): VNode {
  return <p class="option-reason" id={id} data-testid={testid} aria-hidden={reason === null ? "true" : undefined}>{reason ?? NO_WORDS}</p>;
}

// What a control says in `aria-describedby`: the reason's id while it is disabled for that reason, and nothing otherwise.
export function describedBy(id: string, reason: string | null): string | undefined {
  return reason === null ? undefined : id;
}
