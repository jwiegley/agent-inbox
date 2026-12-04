// The chat's bottom under a resting pointer (the lead's word of 2026-12-04,
// on John's own: "If there is a button under my cursor, there should never,
// ever, be any way in which the content under that cursor can change without
// me explicitly changing it"). The bottom stood by the settle time alone
// (still.ts): what came there by hera's word came at once, under whatever
// rested there, and took no press for 300 ms. It now takes the Inbox's rule
// of the resting pointer besides (stream/stillness.ts; stream/tools.ts): a
// part of the bottom comes, goes or changes only where no pointer rests on
// the ground that it would take, cover or move.
//
// The parts are what hera's word alone can change there: each question
// pinned over the composer, the chat's own chips, John's own quick replies,
// which stand or not by those two, and the control under an empty composer,
// Next or Done for now. Each is a key and a signature of what it draws that
// can take a press; its value is its screen's to draw. The parts over the
// composer's panel are one stack that stands on that panel: when one of them
// comes, goes or changes, it and everything above it stands elsewhere, and
// the stack's top takes ground from the list or gives it back. So the ground
// of a change is the pane's whole width from the higher of the stack's two
// tops down to the foot of the lowest part that changed (`groundOf`); what
// stands under that part does not move, and a pointer there holds nothing
// back. The control under the composer changes in its own place, and its
// ground is its own box.
//
// How much ground a change takes is known only once the browser has laid it
// out. So a change that comes while a pointer rests in the pane is drawn,
// measured before the page is painted, and where the pointer rests on its
// ground the drawing is taken back in the same frame (`draw`, `committed`):
// the parts that changed are drawn as they stood, and are inert, a press on
// one doing nothing, since what they showed is no longer so; a part that
// would have come is not drawn. When the pointer leaves that ground, or the
// pane, the change is tried again (`moved`). A finger is no resting pointer:
// the screen hands none for a touch, and the settle time is the finger's
// guard as before.
//
// His own act is no such change. What a press of his on a part brings to
// that part at once, and what his typing does to the chips, the replies and
// the control under the composer, is drawn where it stands (`acted`): for
// HIS_MS after the act, the page's own work between a press and its drawing.
//
// Nor is what his own answer brings, whenever hera brings it (the lead's
// ruling of 2026-12-04 on J129 and J139): the line a pinned question
// resolves on, with its Next, after the hold of the answer he gave on it;
// what becomes of the chips at the session's next message after he sent a
// word by one. He answered, and waits for exactly that: it comes where it
// comes, under a mouse that rests where he pressed too, and is not held
// until the mouse has gone away and come back. His guard there is the
// bottom's wait, the rest time from its coming, as for a form's next step
// (still.ts). So a part he answered by is awaited (`answered`) for as long
// as the screen says that the answer is on its way still (`pending` of
// `draw`), and every change of it meanwhile is his own, the one that ends
// the waiting among them. An answer that set nothing on its way is awaited
// no longer than HIS_MS, and a part awaited no more is held as any other:
// only what comes by no act of his is held back by a resting pointer.
import { SETTLE_MS } from "../settle";

// A box of the page, in CSS pixels of the window.
export interface Rect { left: number; right: number; top: number; bottom: number }

// Where a pointer stands in the window; null for none at rest in the pane, a finger among them.
export type At = { x: number; y: number } | null;

// The bottom as the browser laid it out: the pane's two sides; the top of
// the stack of parts over the composer's panel, which is that panel's top
// where nothing is stacked; the panel's top, `foot`, on which the stack
// stands; and the box of each part drawn, by its key.
export interface Laid { left: number; right: number; top: number; foot: number; parts: ReadonlyMap<string, Rect> }

// A part of the bottom: its key, the signature of what it draws that takes a press, and what its screen draws of it.
export interface Part<T> { key: string; sig: string; value: T }

// Whether two drawings of one part are the same to a press. By the signature, where a record is given no other rule.
export type SamePart<T> = (was: Part<T>, is: Part<T>) => boolean;
function sameSig(was: { sig: string }, is: { sig: string }): boolean {
  return was.sig === is.sig;
}

// The key of the control under the composer, the one part that is not of the stack over the panel.
export const LEAVE = "leave";

// For how long after an act of his a change of the part he acted on is his own.
export const HIS_MS = SETTLE_MS;

// How near two measures of one edge are that are the same edge, in CSS pixels.
const SAME_PX = 0.5;

// The keys of the parts that `wanted` draws otherwise than `shown`: those
// that went and those that are no longer the same (`same`, the signature's
// where none is given), in the order they stand, then those that come; and
// where the parts that both hold stand in another order, every one of those.
export function changedParts<T extends { key: string; sig: string }>(shown: readonly T[], wanted: readonly T[], same: (was: T, is: T) => boolean = sameSig): string[] {
  const now = new Map(wanted.map((part) => [part.key, part])), was = new Set(shown.map((part) => part.key));
  const both = shown.filter((part) => now.has(part.key)).map((part) => part.key), bothNow = wanted.filter((part) => was.has(part.key)).map((part) => part.key);
  const reordered = both.some((key, at) => bothNow[at] !== key);
  const changed = shown.filter((part) => {
    const is = now.get(part.key);
    return is === undefined || !same(part, is) || reordered;
  }).map((part) => part.key);
  return [...changed, ...wanted.filter((part) => !was.has(part.key)).map((part) => part.key)];
}

// The ground of a change of the parts `changed`, from the layout `before` to
// the layout `after`: the boxes in which a pointer at rest would have what is
// under it taken, covered or moved. For the stack over the panel, the pane's
// width from the higher of its two tops to the foot of the lowest part that
// changed, in whichever layout draws it, and to the lower of the panel's two
// tops where the panel itself stands elsewhere, the whole stack then moving
// with it. For the control under the composer, its own box in each layout.
export function groundOf(before: Laid, after: Laid, changed: readonly string[]): Rect[] {
  const ground: Rect[] = [];
  const stacked = changed.filter((key) => key !== LEAVE);
  if (stacked.length > 0) {
    const panelMoved = Math.abs(before.foot - after.foot) > SAME_PX;
    const feet = stacked.flatMap((key) => [before.parts.get(key), after.parts.get(key)]).flatMap((box) => (box === undefined ? [] : [box.bottom]));
    const bottom = panelMoved || feet.length === 0 ? Math.max(before.foot, after.foot) : Math.max(...feet);
    ground.push({ left: Math.min(before.left, after.left), right: Math.max(before.right, after.right), top: Math.min(before.top, after.top), bottom });
  }
  if (changed.includes(LEAVE)) for (const box of [before.parts.get(LEAVE), after.parts.get(LEAVE)]) if (box !== undefined) ground.push(box);
  return ground;
}

// Whether the pointer `at` rests on `ground`: inside one of its boxes, an edge among it.
export function restsOn(at: At, ground: readonly Rect[]): boolean {
  return at !== null && ground.some((box) => at.x >= box.left && at.x <= box.right && at.y >= box.top && at.y <= box.bottom);
}

// `shown` with the changes of `keys` that `wanted` makes, and no other: a
// part of them that went is gone, one that changed is as `wanted` has it,
// and one that comes stands after the nearest part before it in `wanted`
// that `shown` draws, the first where there is none.
export function accepted<T>(shown: readonly Part<T>[], wanted: readonly Part<T>[], keys: ReadonlySet<string>): Part<T>[] {
  const now = new Map(wanted.map((part) => [part.key, part]));
  const kept = shown.flatMap((part) => {
    if (!keys.has(part.key)) return [part];
    const is = now.get(part.key);
    return is === undefined ? [] : [is];
  });
  wanted.forEach((part, at) => {
    if (!keys.has(part.key) || kept.some((one) => one.key === part.key)) return;
    const before = wanted.slice(0, at).map((one) => one.key);
    let after = -1;
    kept.forEach((one, place) => {
      if (before.includes(one.key)) after = place;
    });
    kept.splice(after + 1, 0, part);
  });
  return kept;
}

// What a screen draws of the bottom's parts now: the parts, in their order, and the keys of those drawn as they stood, which take no press.
export interface Drawn<T> { parts: readonly Part<T>[]; inert: ReadonlySet<string> }

const NONE: ReadonlySet<string> = new Set();

// The two grounds of the bottom, each held or let go by itself: the stack
// over the composer's panel, whose parts move one another, and the control
// under the composer, which changes in its own place. A pointer that rests
// on the one holds nothing of the other back.
const STACK = "stack";
function groundKey(key: string): string {
  return key === LEAVE ? LEAVE : STACK;
}

export class BottomHeld<T> {
  readonly #now: () => number;
  readonly #same: SamePart<T>;
  // The parts that stand drawn, each with the value last drawn of it.
  #shown: Part<T>[] = [];
  // The layout of the parts that stand drawn; null before the first.
  #laid: Laid | null = null;
  // The drawing that is being tried, until its layout is told: what it draws, and the parts it changes, by their ground.
  #trying: { drawing: Part<T>[]; changed: Map<string, string[]> } | null = null;
  // The ground of each change that is held back, by which of the two it is.
  readonly #held = new Map<string, Rect[]>();
  // When he last acted on each part.
  readonly #acts = new Map<string, number>();
  // The parts he answered by, whose answer may be on its way still, each with whether the screen has said so of it yet.
  readonly #awaited = new Map<string, boolean>();
  // The keys last drawn as they stood.
  #inert: ReadonlySet<string> = NONE;

  // `now` is the page's clock, in milliseconds; `same` says whether two drawings of one part are the same to a press, the signature's where none is given.
  constructor(now: () => number, same: SamePart<T> = sameSig) {
    this.#now = now;
    this.#same = same;
  }

  // He acted on the part `key`, by a press on it or by a key of his typing: what changes of it in the next HIS_MS is his own.
  acted(key: string): void {
    this.#acts.set(key, this.#now());
  }

  // He answered by the part `key`, or by a part whose answer changes it: an
  // act on it as any (`acted`), and what hera brings of it is his own for
  // as long as `draw` is told that the answer is on its way still.
  answered(key: string): void {
    this.acted(key);
    this.#awaited.set(key, false);
  }

  // Whether he acted on `key` less than HIS_MS ago. A clock that reads
  // before the act was set back, and the act is then forgotten, so that it
  // never lasts longer than its time.
  #fresh(key: string): boolean {
    const at = this.#acts.get(key);
    if (at === undefined) return false;
    const passed = this.#now() - at;
    if (passed >= 0 && passed < HIS_MS) return true;
    this.#acts.delete(key);
    return false;
  }

  // Whether a change of `key` now is his own: he acted on it less than
  // HIS_MS ago; or he answered by it, and the screen has said since that the
  // answer is on its way, or says so now, with the keys of `pending`.
  #his(key: string, pending: ReadonlySet<string>): boolean {
    return this.#fresh(key) || this.#awaited.get(key) === true || (this.#awaited.has(key) && pending.has(key));
  }

  // Whether the part `key` was last drawn as it stood, and so takes no press.
  holds(key: string): boolean {
    return this.#inert.has(key);
  }

  // What to draw of `wanted`, the parts as the chat has them now, with the
  // pointer at `pointer`; `pending` holds the keys of the parts of which the
  // screen says that an answer of his is on its way still.
  //
  // His own changes are taken first, each where it stands. With nothing else
  // changed, before the bottom was first laid out, and with no pointer at
  // rest in the pane, `wanted` is drawn. Else each ground is judged by
  // itself. Where a change of it is held back and the pointer rests on its
  // ground still, its parts are drawn as they stand: a part that changed as
  // it stood, inert, and no part that would come. Where none is held, or the
  // pointer has left, its parts are drawn as `wanted` has them, to be
  // measured, and `committed` says whether that stays.
  //
  // A part is awaited no more once this drawing is judged, where nothing of
  // it is on its way: one whose answer was on its way, from this drawing,
  // the change that ended the waiting having been his, and so being what the
  // page draws of that end in the HIS_MS after it, the mark of the answer
  // and hera's word of the question reaching a screen in two drawings, in
  // either order; one of which the screen never said so, once his act on it
  // is older than HIS_MS, with no time after.
  draw(wanted: readonly Part<T>[], pointer: At, pending: ReadonlySet<string> = NONE): Drawn<T> {
    const drawn = this.#draw(wanted, pointer, pending);
    for (const [key, wasPending] of [...this.#awaited]) {
      if (pending.has(key)) this.#awaited.set(key, true);
      else if (wasPending) {
        this.#awaited.delete(key);
        this.acted(key);
      } else if (!this.#fresh(key)) this.#awaited.delete(key);
    }
    return drawn;
  }

  #draw(wanted: readonly Part<T>[], pointer: At, pending: ReadonlySet<string>): Drawn<T> {
    let changed = changedParts(this.#shown, wanted, this.#same);
    const his = new Set(changed.filter((key) => this.#his(key, pending)));
    if (his.size > 0) {
      this.#shown = accepted(this.#shown, wanted, his);
      changed = changedParts(this.#shown, wanted, this.#same);
    }
    if (changed.length === 0 || this.#laid === null || pointer === null) {
      this.#shown = [...wanted];
      this.#held.clear();
      this.#trying = null;
      this.#inert = NONE;
      return { parts: this.#shown, inert: NONE };
    }
    // What stands unchanged is drawn of its newest value.
    const now = new Map(wanted.map((part) => [part.key, part])), stale = new Set(changed);
    this.#shown = this.#shown.map((part) => (stale.has(part.key) ? part : now.get(part.key) ?? part));
    const byGround = new Map<string, string[]>();
    for (const key of changed) byGround.set(groundKey(key), [...(byGround.get(groundKey(key)) ?? []), key]);
    for (const ground of [...this.#held.keys()]) if (!byGround.has(ground)) this.#held.delete(ground);
    const tried = new Map<string, string[]>();
    for (const [ground, keys] of byGround) {
      const held = this.#held.get(ground);
      if (held !== undefined && restsOn(pointer, held)) continue;
      this.#held.delete(ground);
      tried.set(ground, keys);
    }
    const trying = new Set([...tried.values()].flat());
    const drawing = trying.size === 0 ? this.#shown : accepted(this.#shown, wanted, trying);
    this.#trying = trying.size === 0 ? null : { drawing, changed: tried };
    this.#inert = new Set(drawing.filter((part) => stale.has(part.key) && !trying.has(part.key)).map((part) => part.key));
    return { parts: drawing, inert: this.#inert };
  }

  // The drawing reached the page and was laid out as `laid`, before it is
  // painted, with the pointer at `pointer`. It says whether the screen is to
  // draw again at once: where the pointer rests on the ground of a change
  // that was tried, that change is taken back, and held until the pointer
  // has left. A change whose ground is free stays. The layout of what stands
  // drawn is kept, which the next change is measured against.
  committed(laid: Laid, pointer: At): boolean {
    const tried = this.#trying;
    this.#trying = null;
    if (tried === null) {
      this.#laid = laid;
      return false;
    }
    const before = this.#laid ?? laid, stays: string[] = [];
    let again = false;
    for (const [ground, keys] of tried.changed) {
      const taken = groundOf(before, laid, keys);
      if (restsOn(pointer, taken)) {
        this.#held.set(ground, taken);
        again = true;
      } else stays.push(...keys);
    }
    this.#shown = accepted(this.#shown, tried.drawing, new Set(stays));
    if (!again) this.#laid = laid;
    return again;
  }

  // The pointer stands at `pointer` now. It says whether the screen is to
  // draw again: a change is held back, and the pointer has left its ground.
  moved(pointer: At): boolean {
    return [...this.#held.values()].some((ground) => !restsOn(pointer, ground));
  }
}
