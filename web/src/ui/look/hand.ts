// By which hand John last did something on the page: a key, or a pointer, a
// press of the mouse or a finger and a turn of the wheel alike (John's word
// through the coordinator, 2026-12-03, on the focus a shut menu gives back).
//
// A screen that gives the focus back to the control that opened a menu asks
// here by what the menu was shut, since the two want different things of
// that focus (core/stream/over.ts's openerComesIntoView): after a key the
// keyboard's place must be seen, and the control is brought into view; after
// a pointer nothing moves, and a list that he scrolled away from the row
// while its menu stood open stays where he scrolled it. Nothing of an event
// is kept but its kind, and the page's keys and presses are heard here by
// no other hand than this: the listeners stop nothing and take nothing.
import type { Hand } from "../../core/stream/over";

// The hand an event of the type `type` is of; null for one that is neither's.
export function handOf(type: string): Hand | null {
  if (type === "keydown") return "key";
  return type === "pointerdown" || type === "touchstart" || type === "wheel" ? "pointer" : null;
}

// The events that are heard, of either hand.
export const HAND_EVENTS = ["keydown", "pointerdown", "touchstart", "wheel"] as const;

// Until something is heard it is a pointer: the one of the two after which nothing is moved.
let last: Hand = "pointer";

// The hand of the last event heard since the watch began.
export function lastHand(): Hand {
  return last;
}

// What the watch needs of the page, so that a test can stand in for it.
export interface HandTarget {
  addEventListener(type: string, listener: (event: { type: string }) => void, options: { capture: boolean; passive: boolean }): void;
  removeEventListener(type: string, listener: (event: { type: string }) => void, options: { capture: boolean }): void;
}

// Hears the hands on `target`, the page's document, from now until the
// function given back is called: before any control hears the event, and
// without keeping the browser from anything it would do by it.
export function watchHand(target: HandTarget = document): () => void {
  const heard = (event: { type: string }): void => {
    last = handOf(event.type) ?? last;
  };
  for (const type of HAND_EVENTS) target.addEventListener(type, heard, { capture: true, passive: true });
  return () => {
    for (const type of HAND_EVENTS) target.removeEventListener(type, heard, { capture: true });
  };
}
