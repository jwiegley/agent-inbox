// The undo strip (S6.5, S6.6; the design, section 8; the look-and-feel
// addendum, 4.11): the line about John's latest write, with Undo while hera
// holds it, then its outcome or why it was refused. What it says, and for how
// long, is the flow's (`AnswerFlow.strip`, core/item/strip.ts); this file
// draws it.
//
// The region is in the page from the start, on every paired screen, and
// holds nothing while there is no strip, so that it takes no room and a
// reader of the page hears each line as it comes into it: empty, the sheet
// gives it no box to speak of, and does not take it out of the page, since
// a region that was not there is not heard at its first line. With a strip: the
// line, without the ` \u00B7 Undo` a held write's template ends in (stripLine);
// while the write can be undone, the Undo button, whose press is the undo of
// the screen in front; and, under them, the bar of the hold, a native
// `progress` whose value is what is left of the hold. The bar is never the
// only sign of the hold, and the sheet does not draw it for a reader who
// asked for less motion.
//
// And the place stays the strip's for a settle time after its Undo went,
// whether the strip emptied or a line without one took its place
// (core/item/strip.ts, stripHolds): the region then says `data-holding`, by
// which the sheet gives it the strip's box at its tallest and the pointer,
// with a line in it or with nothing. So a press aimed at the Undo as the
// hold ends is the strip's still, and reaches no row of a list the strip is
// laid over.
//
// And a finger's tap on the region that is not on its Undo ends at the
// region (`tapTaken`): no click comes of it, for anything. WebKit gives a
// tap's click to a control near the finger where what the finger is on
// takes no click, and a control under that among them: a tap on the strip
// within a finger's reach of its edge, on its top edge over the line while
// the Undo stood, or on the top edge of the box the Undo had a moment
// before, while the place was held, opened the row under the strip
// (e2e/stream.spec.ts, aPressAsTheHoldEndsReachesNoRow). So a tap on the
// strip is the Undo's where it came down on the Undo, and nothing's
// otherwise; it is never a row's.
//
// The frame places it (Frame.tsx): under what is pinned in the one pane
// under 700 CSS pixels, which on an item is the top of the item, and at the
// top of the detail column from there. In the list's own pane the sheet lays
// it over the list's foot, where it takes no room from the rows: none of its
// steps moves a row.
import { useSignal } from "@preact/signals";
import type { VNode } from "preact";
import { useEffect, useRef } from "preact/hooks";
import type { InboxSession } from "../../core/app/session";
import { holdMs } from "../../core/item/hold";
import { FREE_PLACE, stripHeldMs, stripHolds, stripLine, stripPlace } from "../../core/item/strip";
import type { Strip as StripValue } from "../../core/item/strip";
import * as L from "../../core/lines";
import { signalOf } from "../cells";
import { Button } from "../look/Button";

// How often the bar of a hold is drawn again while the hold runs.
const BAR_TICK_MS = 100;

// The bar of a hold: what is left of the hold, of its whole length, both in milliseconds.
export interface HoldBar { left: number; whole: number }

// The bar of `strip` at `nowMs`, for a hold `wholeMs` long, the setting's
// length: what is left until the strip's time, never below nothing and never
// above the whole. Null where there is no hold of hera's to count: no strip,
// one that offers no Undo, one whose hold hera has not named yet, an answer
// queued while hera cannot be reached, whose strip offers its Undo for its
// own two seconds, and a hold of no length.
export function holdBar(strip: StripValue | null, wholeMs: number, nowMs: number): HoldBar | null {
  if (strip === null || !strip.undoable || strip.holdId === null || strip.untilMs === null || wholeMs <= 0) return null;
  return { left: Math.min(Math.max(strip.untilMs - nowMs, 0), wholeMs), whole: wholeMs };
}

// Whether a finger lifted from the region ends there, so that the browser
// makes no click of it (above): where it came down on the region's own
// ground, its line or its bar, and not on its Undo (`onUndo`), and the touch
// can still be ended (`cancelable`). A touch on the Undo is left alone, and
// is the Undo's press; so is one that can no longer be ended, a scroll's.
export function tapEnds(cancelable: boolean, onUndo: boolean): boolean {
  return cancelable && !onUndo;
}

// A finger lifted from the region: the touch is ended here where the rule
// above says so. The Undo is the region's one button.
function tapTaken(event: TouchEvent): void {
  const on = event.target;
  if (tapEnds(event.cancelable, on instanceof Element && on.closest("button") !== null)) event.preventDefault();
}

export interface StripRegionProps {
  // The flow's strip; null while there is none.
  strip: StripValue | null;
  // The bar of the hold; null where none is drawn.
  bar: HoldBar | null;
  // The Undo button's press.
  onUndo: () => void;
  // Whether the place is held: the strip's Undo went less than a settle time ago, with the strip or without it.
  holding?: boolean;
}

// The region, and in it the strip as it stands. It is a function of its
// props and keeps nothing. With no strip it has no child at all, which is
// what the sheet's `:empty` asks, by which it has no height, but while the
// place is held, when it has the strip's box all the same.
export function StripRegion({ strip, bar, onUndo, holding }: StripRegionProps): VNode {
  return (
    <div class="strip" role="status" aria-live="polite" data-testid="strip" data-tone={strip?.tone} data-undoable={strip?.undoable === true ? "true" : undefined}
      data-holding={holding === true ? "true" : undefined} onTouchEnd={tapTaken}>
      {strip !== null && <p class="strip-line" data-testid="strip-line">{stripLine(strip)}</p>}
      {strip !== null && strip.undoable && <Button icon="undo" testid="strip-undo" onClick={onUndo}>{L.undo}</Button>}
      {bar !== null && <progress value={bar.left} max={bar.whole} />}
    </div>
  );
}

export interface StripProps {
  // The session of the pairing in force, whose flow's strip is drawn; null before one stands, when the region is there and empty.
  session: InboxSession | null;
  // The page's clock, in milliseconds since 1970.
  now: () => number;
  // The Undo button's press: the undo of the screen in front.
  onUndo: () => void;
}

// The strip of the session's flow, with the one thing the region does not
// have, a clock: while a hold runs, the bar is drawn again ten times a
// second, each time at what is then left of the hold. The hold's whole
// length is the setting's, as a write carries it (hold.ts). And the place
// is kept across drawings, with what it was last drawn with and when its
// Undo went: it is held from the very drawing at which the Undo goes, so
// that no frame shows the place free in between, and is drawn again once
// the settle time has passed.
export function Strip({ session, now, onUndo }: StripProps): VNode {
  const strip = session === null ? null : signalOf(session.flow.strip).value;
  const settings = session === null ? null : signalOf(session.settings).value;
  const whole = settings === null ? 0 : holdMs(settings.hold_seconds, settings.double_hold);
  const at = useSignal(now());
  const until = strip !== null && strip.undoable && strip.holdId !== null ? strip.untilMs : null;
  useEffect(() => {
    if (until === null) return undefined;
    at.value = now();
    const timer = window.setInterval(() => {
      at.value = now();
    }, BAR_TICK_MS);
    return () => window.clearInterval(timer);
  }, [until, now, at]);
  const place = useRef(FREE_PLACE);
  const read = now();
  place.current = stripPlace(place.current, strip, read);
  const heldMs = stripHeldMs(place.current, read);
  // It is drawn again once the place's settle time has passed: each drawing sets the timer anew.
  const settled = useSignal(0);
  void settled.value;
  useEffect(() => {
    if (heldMs <= 0) return undefined;
    const timer = window.setTimeout(() => {
      settled.value += 1;
    }, heldMs);
    return () => window.clearTimeout(timer);
  });
  return <StripRegion strip={strip} bar={holdBar(strip, whole, at.value)} onUndo={onUndo} holding={stripHolds(place.current, read)} />;
}
