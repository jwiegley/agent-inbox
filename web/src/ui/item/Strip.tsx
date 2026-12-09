// The undo strip (S6.5, S6.6; the design, section 8; the look-and-feel
// addendum, 4.11): the line about John's latest write, with Undo while hera
// holds it, then its outcome or why it was refused. What it says, and for how
// long, is the flow's (`AnswerFlow.strip`, core/item/strip.ts); this file
// draws it.
//
// The region is in the page from the start, on every paired screen, and
// holds nothing while there is no strip, so that it takes no room and a
// reader of the page hears each line as it comes into it (its role says
// that it is one, and that it speaks politely: it says no `aria-live`
// besides, which would say the same twice): empty, the sheet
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
// hold ends is the strip's still. Since J95 nothing stands under the strip
// that such a press could reach: the rule is kept as a second defence.
//
// And a finger's tap on the region that is not on its Undo ends at the
// region (look/tapEnds.ts, `tapTaken`, the notice's rule too): no click
// comes of it, for anything. WebKit gives a tap's click to a control near
// the finger where what the finger is on takes no click, and a control
// under that among them: a tap on the strip within a finger's reach of its
// edge, on its top edge over the line while the Undo stood, or on the top
// edge of the box the Undo had a moment before, while the place was held,
// opened the row under the strip (e2e/stream.spec.ts,
// aPressAsTheHoldEndsReachesNoRow). So a tap on the strip is the Undo's
// where it came down on the Undo, the region's one button, and nothing's
// otherwise; it is never a row's.
//
// And the line that says an answer did not go (core/item/strip.ts, `opens`;
// John's word of 2026-12-05): in the danger's tone, with one control where
// the Undo stood a moment before, which opens that answer's item again. The
// control takes no press while the line rests, having come by itself, and
// is drawn as ready meanwhile, as a row's is in its settle time. The line
// has no time: it stands until his next act, a click or a key that is not on
// the strip (`actedOffTheStrip`, which the page's root asks of each), or the
// control's own press. hera's line of a walk of a task list's review that
// stopped is such a line with no control (`shut`; CC-176): its item is
// closed, and her words, which say what he is to do, have the line's whole
// width, where they are two lines of a phone whole. It follows her word of
// the page she was at with no break, and stands in that word's place.
//
// The frame places it (Frame.tsx; J95): in the foot band, after the notice,
// at the foot of the one pane under 700 CSS pixels and of the detail from
// there. The band's room is there always, so none of the strip's steps
// moves a row or a control.
import { useSignal } from "@preact/signals";
import type { VNode } from "preact";
import { useEffect, useLayoutEffect, useRef } from "preact/hooks";
import type { InboxSession } from "../../core/app/session";
import { holdMs } from "../../core/item/hold";
import { FREE_PLACE, stripHeldMs, stripHolds, stripLine, stripPlace, stripRestMs, stripRests } from "../../core/item/strip";
import type { Strip as StripValue } from "../../core/item/strip";
import * as L from "../../core/lines";
import { focusAtShut } from "../../core/stream/over";
import { signalOf } from "../cells";
import { Button } from "../look/Button";
import { tapTaken } from "../look/tapEnds";
import { useSettled } from "../look/useSettled";
import { focusHome, undoHandsTheFocusOn } from "./focusHome";

// How often the bar of a hold is drawn again while the hold runs.
const BAR_TICK_MS = 100;

// The bar of a hold: what is left of the hold, of its whole length, both in milliseconds.
export interface HoldBar { left: number; whole: number }

// The bar of `strip` at `nowMs`, for a hold `wholeMs` long, the setting's
// length: what is left until the strip's time, never below nothing and never
// above the whole. From the tap until hera has named the hold, neither its id
// nor its end known, it stands whole, so that the strip is as tall at its
// first drawing as it is through the hold (John's word of 2026-12-02: it
// grew by the bar's height when hera's answer came). Null where there is no
// hold of hera's to count: no strip, one that offers no Undo, an answer
// queued while hera cannot be reached, whose strip offers its Undo for its
// own two seconds, and a hold of no length.
export function holdBar(strip: StripValue | null, wholeMs: number, nowMs: number): HoldBar | null {
  if (strip === null || !strip.undoable || wholeMs <= 0) return null;
  if (strip.holdId === null && strip.untilMs === null) return { left: wholeMs, whole: wholeMs };
  if (strip.holdId === null || strip.untilMs === null) return null;
  return { left: Math.min(Math.max(strip.untilMs - nowMs, 0), wholeMs), whole: wholeMs };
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
  // Whether the strip's line followed its Undo with no break (core's `StripPlace.followed`): it is drawn where it stood beside the Undo, in the box the strip had with it.
  kept?: boolean;
  // The press of the control beside a line that says an answer did not go, with the item it opens.
  onOpen?: (itemId: string) => void;
  // Whether that line still rests (core's `stripRests`): its control takes no press, and is drawn as ready.
  rests?: boolean;
}

// The region, and in it the strip as it stands. It is a function of its
// props and keeps nothing. With no strip it has no child at all, which is
// what the sheet's `:empty` asks, by which it has no height, but while the
// place is held, when it has the strip's box all the same.
//
// A line that followed the strip's Undo with no break, `kept`, the write's
// own once its hold has ended and the outcome after it, is drawn where it
// stood beside the Undo: the region says `data-kept`, by which the sheet
// gives it the strip's box at its tallest, and in the Undo's place stands
// its room, as tall as the button and as wide as nothing. So the words do
// not move as the Undo and the bar go (John's word of 2026-12-02).
export function StripRegion({ strip, bar, onUndo, holding, kept, onOpen, rests }: StripRegionProps): VNode {
  // The item that the control beside a line that says an answer did not go opens; none for a line that has no control, hera's of a walk that
  // stopped among them, whose item is closed (`shut`).
  const opens = strip?.shut === true ? undefined : strip?.opens;
  // The control stands where the Undo stood: with it there, the Undo's room is the control's own.
  const follows = kept === true && strip !== null && !strip.undoable && opens === undefined;
  return (
    <div class="strip" role="status" data-testid="strip" data-tone={strip?.tone} data-undoable={strip?.undoable === true ? "true" : undefined}
      data-holding={holding === true ? "true" : undefined} data-kept={follows ? "true" : undefined} onTouchEnd={tapTaken}>
      {strip !== null && <p class="strip-line" data-testid="strip-line">{stripLine(strip)}</p>}
      {strip !== null && strip.undoable && <Button icon="undo" testid="strip-undo" onClick={onUndo}>{L.undo}</Button>}
      {opens !== undefined && <Button testid="strip-open" busy={rests === true && "settling"} onClick={() => onOpen?.(opens)}>{L.openItsItem}</Button>}
      {follows && <span class="strip-undo-place" aria-hidden="true" />}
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
  // The press of the control beside a line that says an answer did not go: the page opens the item.
  onOpen: (itemId: string) => void;
}

// Whether a click or a key whose target is `target` is an act of John's off
// the strip, which ends the line that says an answer did not go (the flow's
// `acted`): anything but what is in the strip's own region, whose control
// has its own press. A key that only moves the focus or holds a chord, Tab
// and the four modifiers, is no act: he may be on his way to the control.
export function actedOffTheStrip(target: EventTarget | null, key: string | null): boolean {
  if (key !== null && ["Tab", "Shift", "Control", "Alt", "Meta"].includes(key)) return false;
  // An element says what it stands in; a target that is none, the document or a window, stands in nothing.
  const closest: unknown = target === null ? undefined : Reflect.get(target, "closest");
  return !(typeof closest === "function" && closest.call(target, ".strip") !== null);
}

// The strip of the session's flow, with the one thing the region does not
// have, a clock: while a hold runs, the bar is drawn again ten times a
// second, each time at what is then left of the hold. The hold's whole
// length is the setting's, as a write carries it (hold.ts). And the place
// is kept across drawings, with what it was last drawn with and when its
// Undo went: it is held from the very drawing at which the Undo goes, so
// that no frame shows the place free in between, and is drawn again once
// the settle time has passed.
export function Strip({ session, now, onUndo, onOpen }: StripProps): VNode {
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
  const restMs = stripRestMs(strip, read);
  // It is drawn again once the place's settle time has passed, and once a line that says an answer did not go has had its rest: each drawing sets
  // the timer anew, for the nearer of the two (the look's one hook).
  const waitMs = heldMs > 0 && restMs > 0 ? Math.min(heldMs, restMs) : Math.max(heldMs, restMs);
  useSettled(() => (waitMs > 0 ? waitMs : null));
  // An Undo that goes while it has the focus leaves the focus on nothing:
  // it is handed to the question on screen, or to the selected row
  // (focusHome.ts; the polish wave's audit 1, row 15). Whether the Undo has
  // it is read here, as the drawing begins, while the button it is about to
  // take out of the page is still there; the focus is handed on once the
  // drawing is in the page, before the browser paints it.
  const undoFocused = document.activeElement?.getAttribute("data-testid") === "strip-undo";
  const offered = strip !== null && strip.undoable;
  useLayoutEffect(() => {
    if (undoHandsTheFocusOn({ hadFocus: undoFocused, offered, focusNowhere: focusAtShut(document.activeElement, document.body) === "nowhere" })) focusHome(document)?.focus({ preventScroll: true });
  });
  return <StripRegion strip={strip} bar={holdBar(strip, whole, at.value)} onUndo={onUndo} onOpen={onOpen} rests={stripRests(strip, read)}
    holding={stripHolds(place.current, read)} kept={place.current.followed} />;
}
