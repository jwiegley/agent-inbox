// A row of the stream that a finger swipes (S5.6; the design, section 8):
// the answers from the leading edge, Read, or a chat's Done for now, and
// Chat from the trailing one. It
// is for pointers of the type `touch` alone: a mouse and a pen have the row's
// own buttons and its menu (Row.tsx). A question's option buttons are every
// pointer's, a finger's tap among them (J82): a touch that begins on one is
// the button's, and swipes nothing. Vertical panning stays the browser's,
// by the look's `touch-action` on a row, and when the browser takes a touch
// for a pan it says so by a cancel, which ends the swipe here.
//
// The four guards of S5.6, each where it is held:
//
// - routine rows only: what a swipe may do is the row's actions as core
//   gives them (stream/rowActions.ts), read when the finger comes down; a
//   row that is risky, protected, withheld, in need of the pane, sending,
//   queued or unreachable offers Open alone and no full swipe;
// - the label before the release: while lifting the finger would commit, the
//   row shows the name of what it would commit (`swipe-label`), from core's
//   session (stream/swipeSession.ts);
// - the hold: an answer by a swipe is the session's swipe answer, a held
//   write with its Undo, by the path `swipe`, which hera refuses for a risky
//   item besides; and a full swipe's Read, as its Done for now on a chat,
//   is the flow's held write;
// - the measurement: the session logs the answer, as full or not, and its
//   2% rule turns the full swipe off, which the row's actions then follow.
//
// And the list's stillness (the ruling Q26): whether the row's writes wait
// is read when the finger comes down, with what the row offers, and a swipe
// that began while they waited is offered no full swipe, so that it shows
// no label and takes nothing at its release, whenever it is lifted. The
// release is judged again as it comes, as a tap on a revealed button is.
//
// Two parts. `SwipeHolder` holds one row's touch: it is plain code over
// core's session, which a test drives by samples as a pointer gives them,
// and it asks its host for everything it does. A swipe is offered the row's
// actions as they are. `SwipeRow` hangs a holder on a row: it hands
// it the row's pointer events, draws what it says, and ends its touch when
// the row goes, as when the drawn stream gives the row a new identity
// because its item changed or moved.
//
// One row is swiped at a time, by one finger: the rows of a list share a
// slot that names the holder whose finger is down, and a second finger, on
// that row or on another, ends the swipe with nothing done and begins none,
// so that no one gesture answers two rows.
//
// No style is written here. The row's offset is its own `--swipe`, which
// the viewport's module alone writes, on the row the touch came down on;
// the row under the finger says so by its attribute, and the sheets move
// it, or under reduced motion leave it where it is, so that the buttons a
// release leaves appear in place. A release takes the mark from the row and
// leaves the offset on it: the row then goes back to its place by the
// sheets' own short transition, and what the release left at its edge
// starts from that offset, so that it holds still while the row moves.
import type { VNode } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { startsWrite } from "../../core/stream/rowActions";
import type { RowAction, RowActions } from "../../core/stream/rowActions";
import { SwipeSession } from "../../core/stream/swipeSession";
import { setSwipe } from "../viewport";
import { Row } from "./Row";
import type { RowControls, RowProps, RowSwipe } from "./Row";

// A sample of a pointer, as its event gives it: which pointer, of what type,
// and where it is in CSS pixels of the viewport.
export interface SwipePoint { pointerType: string; pointerId: number; clientX: number; clientY: number }

// What a row draws of a swipe: whether a finger is swiping it; the edge
// something stands at; and, while the swipe is full, the name of what
// lifting the finger does. An edge with no label is that edge's buttons,
// which a release left showing.
export interface SwipeDrawn { swiping: boolean; edge: "leading" | "trailing" | null; label: string | null }

export const NO_SWIPE: SwipeDrawn = { swiping: false, edge: null, label: null };

// The one swipe of a list: the holder whose finger is down; null while none
// is. The rows of one list are handed the same slot.
export interface SwipeSlot { held: SwipeHolder | null }

// What a holder asks of the row it holds a touch for.
export interface SwipeHost {
  // The row's actions as they are drawn now.
  actions: () => RowActions;
  // The row's writes wait (Row's `busy`), as the last drawing has it: a row
  // that came to its place was drawn so in the drawing that placed it.
  busy: () => boolean;
  // What the row is to draw of the swipe; called when that changes.
  draw: (drawn: SwipeDrawn) => void;
  // The row's offset under the finger, in pixels, a swipe from the trailing edge with a minus; null takes it back.
  setOffset: (px: number | null) => void;
  // An answer by a swipe: by a full one, or by a tap on a button a swipe
  // left, with the count of the tap's click; a release is no click, and its
  // count is 0.
  onAnswer: (key: string, full: boolean, clicks: number) => void;
  // Any other action of the row, with the same count.
  onAct: (action: RowAction, clicks: number) => void;
}

// One row's touch. A finger that comes down on the row begins a swipe's
// session; each of its samples moves the row and may show the label; its
// release commits, leaves the edge's buttons, or does nothing; and a cancel,
// a second finger, a change of what the row offers and the row's going all
// end it with nothing done. Only a pointer of the type `touch` begins one,
// and only the samples of the finger that began it are its own.
export class SwipeHolder {
  readonly #host: SwipeHost;
  readonly #slot: SwipeSlot;
  // The finger that is down, and its session; null while none is.
  #touch: { id: number; session: SwipeSession } | null = null;
  #drawn: SwipeDrawn = NO_SWIPE;
  // The row has gone: nothing more is drawn.
  #gone = false;

  // `slot` is the list's; a holder given none swipes alone.
  constructor(host: SwipeHost, slot: SwipeSlot = { held: null }) {
    this.#host = host;
    this.#slot = slot;
  }

  // What the row draws of the swipe now.
  get drawn(): SwipeDrawn {
    return this.#drawn;
  }

  // A pointer came down on the row, which is `rowWidth` wide. A finger
  // begins a swipe, from what the row offers one now and whether its writes
  // wait now, and shuts the buttons an earlier one left. A second finger,
  // while one is down on this row or on another of the list, ends that
  // one's swipe and begins none.
  down(point: SwipePoint, rowWidth: number): void {
    if (point.pointerType !== "touch") return;
    if (this.#slot.held !== null) return this.#slot.held.end();
    const session = new SwipeSession(this.#host.actions(), rowWidth, this.#host.busy());
    session.down(point.clientX, point.clientY);
    this.#touch = { id: point.pointerId, session };
    this.#slot.held = this;
    this.#draw(NO_SWIPE);
  }

  // The finger moved. Once it swipes, the row follows it, and the label
  // shows for as long as lifting the finger would commit.
  move(point: SwipePoint): void {
    const touch = this.#mine(point);
    if (touch === null) return;
    const phase = touch.session.move(point.clientX, point.clientY);
    if (phase.name !== "leading" && phase.name !== "trailing") return;
    const label = touch.session.label;
    this.#host.setOffset(phase.name === "leading" ? phase.offset : -phase.offset);
    this.#draw({ swiping: true, edge: label === null ? null : phase.name, label });
  }

  // The finger lifted: the row goes back, and the release is done. A full
  // swipe's answer, its Read, or its Done for now on a chat, is committed;
  // from one button's width on, the edge's buttons stay; else nothing.
  up(point: SwipePoint): void {
    const touch = this.#mine(point);
    if (touch === null) return;
    const outcome = touch.session.up();
    this.#finish(outcome.type === "revealed" ? { swiping: false, edge: outcome.edge, label: null } : NO_SWIPE);
    if (outcome.type === "committed") this.#act(outcome.action, true, 0);
  }

  // The browser took the finger's touch, as for a vertical pan.
  cancel(point: SwipePoint): void {
    if (this.#mine(point) !== null) this.end();
  }

  // The touch ends with nothing done, and the row goes back. With no touch down it does nothing.
  end(): void {
    if (this.#touch !== null) this.#finish(NO_SWIPE);
  }

  // A tap on one of the buttons a release left, with the count of its
  // click: they go, and the action is done, an answer as a swipe's that was
  // not full.
  tap(action: RowAction, clicks: number): void {
    this.shut();
    this.#act(action, false, clicks);
  }

  // Shuts the buttons a release left. A swipe under way is not touched.
  shut(): void {
    if (this.#touch === null) this.#draw(NO_SWIPE);
  }

  // The row went. Its touch ends with nothing done, the offset is taken back
  // if this row's finger held it, and nothing more is drawn.
  gone(): void {
    this.#gone = true;
    this.end();
  }

  // The touch, where `point` is a sample of the finger that began it.
  #mine(point: SwipePoint): { id: number; session: SwipeSession } | null {
    return this.#touch !== null && this.#touch.id === point.pointerId ? this.#touch : null;
  }

  // The touch is over: its session is let go, the offset taken back, and `drawn` drawn.
  #finish(drawn: SwipeDrawn): void {
    this.#touch?.session.cancel();
    this.#touch = null;
    if (this.#slot.held === this) this.#slot.held = null;
    this.#host.setOffset(null);
    this.#draw(drawn);
  }

  #draw(next: SwipeDrawn): void {
    const now = this.#drawn;
    if (now.swiping === next.swiping && now.edge === next.edge && now.label === next.label) return;
    this.#drawn = next;
    if (!this.#gone) this.#host.draw(next);
  }

  // Does `action`. One that starts a write waits while the row's writes
  // wait, as the row's own buttons do. A full swipe commits an answer, a
  // Read or a chat's Done for now, and nothing else: no other action stands
  // first on an edge that offers one.
  #act(action: RowAction, full: boolean, clicks: number): void {
    if (this.#host.busy() && startsWrite(action)) return;
    if (action.type === "answer") this.#host.onAnswer(action.key, full, clicks);
    else if (!full || action.type === "read" || action.type === "doneForNow") this.#host.onAct(action, clicks);
  }
}

// What stands over a row or beside its control: a touch that begins there is its own, and swipes nothing.
const OVER = ".menu, .stream-swipe, .row-actions, .row-options, .stream-pick";

export interface SwipeRowProps extends Omit<RowProps, "controls" | "swipe"> {
  // What the row offers without being opened: a swipe's actions are its actions.
  controls: RowControls;
  // The one swipe of the row's list.
  slot: SwipeSlot;
  // An answer of the row's item by a swipe: by a full one, or by a tap on a
  // button a swipe left, with the count of the tap's click, and 0 for a release.
  onSwipeAnswer: (itemId: string, key: string, full: boolean, clicks: number) => void;
}

export function SwipeRow(props: SwipeRowProps): VNode {
  const [drawn, setDrawn] = useState<SwipeDrawn>(NO_SWIPE);
  // The latest drawing's props, which the holder reads when it acts.
  const latest = useRef(props);
  latest.current = props;
  // The row's element, from the touch that last came down on it.
  const element = useRef<HTMLElement | null>(null);
  const holder = useMemo(() => new SwipeHolder({
    actions: () => latest.current.controls.actions,
    busy: () => latest.current.controls.busy !== false,
    draw: (next) => setDrawn(next),
    // The offset is written while the finger moves, and left as it is when the touch ends: the sheets read it only while
    // the row is marked as swiped, and the release's own motion starts from it (stream.css).
    setOffset: (px) => {
      if (px !== null && element.current !== null) setSwipe(px, element.current);
    },
    onAnswer: (key, full, clicks) => latest.current.onSwipeAnswer(latest.current.row.itemId, key, full, clicks),
    onAct: (action, clicks) => latest.current.controls.onAct(latest.current.row.itemId, action, { by: "swipe", clicks }),
  }, props.slot), [props.slot]);

  // The row goes: its touch ends with nothing done.
  useEffect(() => () => holder.gone(), [holder]);

  // What the row offers a swipe changed under the finger, as when its answer
  // went on its way by a key or the full swipe was turned off: the touch ends
  // with nothing done, so that no release commits what the row no longer offers.
  const offered = props.controls.actions;
  const offer = JSON.stringify([offered.leading, offered.leadingFullSwipe, offered.trailing, offered.trailingFullSwipe]);
  useEffect(() => holder.end(), [holder, offer]);

  // The buttons a release left are shut by a pointer that comes down anywhere but on them.
  const revealed = drawn.edge !== null && !drawn.swiping;
  useEffect(() => {
    if (!revealed) return undefined;
    const away = (event: PointerEvent): void => {
      const target = event.target;
      if (target instanceof Element && element.current?.contains(target) === true && target.closest(".stream-swipe") !== null) return;
      holder.shut();
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [holder, revealed]);

  const down = (event: PointerEvent): void => {
    const row = event.currentTarget, target = event.target;
    if (!(row instanceof HTMLElement) || !(target instanceof Element) || target.closest(OVER) !== null) return;
    element.current = row;
    holder.down(event, row.getBoundingClientRect().width);
  };
  const swipe: RowSwipe = {
    swiping: drawn.swiping, edge: drawn.edge, label: drawn.label, onPointerDown: down,
    onPointerMove: (event) => holder.move(event), onPointerUp: (event) => holder.up(event), onPointerCancel: (event) => holder.cancel(event),
    onAct: (action, clicks) => holder.tap(action, clicks),
  };
  return (
    <Row row={props.row} kind={props.kind} since={props.since} selected={props.selected} arrived={props.arrived}
      timeZone={props.timeZone} onOpen={props.onOpen} controls={props.controls} swipe={swipe} />
  );
}
