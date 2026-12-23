// The chat's bottom as the browser laid it out, read off the page for the
// rule of the resting pointer (core/chat/ground.ts): the pane's two sides,
// the top of what is stacked over the composer's panel, that panel's top,
// and the box of each part that is drawn, by the key core gives it
// (core/chat/held.ts). Read in the layout effect of each drawing of the
// chat's screen, before the page is painted. And where the pointer stands,
// as core takes it: a mouse's place in the window, and nothing for a finger
// or a pen, which is no pointer at rest.
import type { At, Laid, Rect } from "../../core/chat/ground";
import { LEAVE } from "../../core/chat/ground";
import { CHIPS, REPLIES, questionKey } from "../../core/chat/held";

function boxOf(element: Element): Rect {
  const at = element.getBoundingClientRect();
  return { left: at.left, right: at.right, top: at.top, bottom: at.bottom };
}

// The layout of the bottom that `root`, the chat's screen, draws; null where it draws none.
export function laidOf(root: Element): Laid | null {
  const bottom = root.querySelector('[data-part="bottom"]');
  if (bottom === null) return null;
  const whole = boxOf(bottom), panel = bottom.querySelector(":scope > .panel");
  const parts = new Map<string, Rect>();
  for (const pinned of bottom.querySelectorAll('[data-testid="chat-pins"] > [data-item]')) parts.set(questionKey(pinned.getAttribute("data-item") ?? ""), boxOf(pinned));
  const chips = bottom.querySelector(":scope > .chips"), replies = bottom.querySelector(":scope > .replies");
  if (chips !== null) parts.set(CHIPS, boxOf(chips));
  if (replies !== null && replies.childElementCount > 0) parts.set(REPLIES, boxOf(replies));
  // The leaving is Done for now with Flag beside it (J272), one box over the two, or Next.
  const leaves = [...bottom.querySelectorAll('[data-testid="done-for-now"], [data-testid="chat-next"], [data-testid="chat-flag"]')].map(boxOf);
  const first = leaves[0];
  if (first !== undefined) parts.set(LEAVE, leaves.reduce((whole, one) => ({ left: Math.min(whole.left, one.left), right: Math.max(whole.right, one.right), top: Math.min(whole.top, one.top),
    bottom: Math.max(whole.bottom, one.bottom) }), first));
  return { left: whole.left, right: whole.right, top: whole.top, foot: panel === null ? whole.bottom : boxOf(panel).top, parts };
}

// Where the pointer of `event` stands, for the rule: a mouse's place, and null for any other pointer.
export function pointerAt(event: { pointerType: string; clientX: number; clientY: number }): At {
  return event.pointerType === "mouse" ? { x: event.clientX, y: event.clientY } : null;
}
