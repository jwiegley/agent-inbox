// The stream's screen (S5; J82; the design, section 8; the look-and-feel
// addendum, 4.3 and 6): the three sections under their headers, the
// questions, the chats and the notices, each row with its marks and a
// question's with its options, an unreachable host's group, the outbox's
// review row, what came while the list was shown under its own head at the
// end, and the line of a stream with nothing left. What is drawn is core's,
// as one value (stream/screen.ts); this file keeps what only a screen has,
// and tells the session what the screen sees:
//
// - one StableStream, the list as it stands while it is shown (J91, as J100
//   turned it; stream/stable.ts): no row is sorted into the list or put
//   above another while John looks at it; a row whose item he has dealt
//   with, or that closed by another hand, is gone at once, and what is new
//   comes at the end. The screen asks it for a fresh open at a change of
//   the filter alone, tells it of a purge, which takes the rows' text and
//   leaves each row at its place, and takes of it again once a wait of its
//   own has had its time. A page put away and shown again asks nothing of
//   it;
// - which unreachable hosts' groups John has opened, each shut at first;
// - which pointers are down on the list (stream/pointers.ts), for the swipe
//   and the list's stillness;
// - which rows are on screen, whose Positron text the session then fetches;
// - the row a link brought the page to, centred once and ringed for 4 s. The
//   once is the page's (LinkArrival), since this screen is drawn anew at each
//   return to the Inbox: the screen reads the page's value and says when the
//   arrival is made;
// - the place John comes back to from an item in one column, where the item
//   stood in this screen's place (ReturnPlace): the screen takes the page's
//   value as it is first drawn, opens the group that holds the row, selects
//   it and brings it to the centre, once and with no ring; the next press on
//   the list lets that mark of his place go (stream/selection.ts);
// - the stream's own controls (S5.5, S5.6, S9.5; C3.3): the filter, with its
//   bar while one is on; what each row offers without being opened, its own
//   buttons and its menu; the review of the answers not sent; and Select,
//   which marks the notices picked read together, and ends only once hera
//   holds that write (pickedBatch and picksAfter of ui/keys.ts); and, on
//   touch, the swipe on a row (SwipeRow.tsx), whose answer is the session's
//   swipe answer.
//   Which of them stands over the list, the filter, the review or a row's
//   menu, is core's own record (stream/over.ts), which the screen opens and
//   shuts and reads in each drawing. A sheet among them, the review and in
//   one column the filter, is let go of there when the root is covered: the
//   browser draws a modal dialog above the cover, and the picture the system
//   takes of a hidden page must hold nothing of an item;
// - the selected row, which the keys act on (section 8): the page's one key
//   listener hands this screen the key map's actions while it is in front.
//   A row that takes the focus takes the selection, and the screen reads off
//   the page, at each press, which row holds the focus and whether the
//   selected row is within the scroller's box: a key writes only there
//   (stream/selection.ts);
// - the pointers, the timer and the clock that the list's stillness needs
//   (stream/stillness.ts): where a pointer is seen over the list, and one
//   more drawing when a wait has had its time.
//
// A write a row starts without being opened, an answer by a button, the menu,
// a key or a swipe, Mark read, Not a question and a chat's Done for now, is
// core's to make
// (stream/rowWrites.ts): on the version of the row as it is drawn (7.6 item
// 4), which the screen's one value carries for each row, and only where the
// list's stillness takes the press. This screen tells those rows of each
// drawing, in the drawing itself, draws a row's controls waiting where they
// say so, and hands each press on with how it came. It keeps no version of
// any item, and derives none: what it asks of the session's store is a kept
// row's item, the tag a row opens at, and a row's kind and age.
//
// The list stands inside its pane's one scroller, which is the frame's: the
// scroll it listens to, and the box rows are on screen in, are that element's.
import { useSignal } from "@preact/signals";
import type { VNode } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef } from "preact/hooks";
import { copyId } from "../../core/app/copyId";
import type { InboxApp } from "../../core/app/inboxApp";
import type { KeyAction } from "../../core/app/keyMap";
import type { Layout } from "../../core/app/layout";
import { openChatFromList } from "../../core/app/openChat";
import type { Route } from "../../core/app/routes";
import type { InboxSession } from "../../core/app/session";
import { paneSession } from "../../core/item/canAct";
import * as L from "../../core/lines";
import { filterChoices } from "../../core/stream/choices";
import type { StreamFilter } from "../../core/stream/filter";
import { focusAtShut, focusGoesBack, openerComesIntoView, StreamOver } from "../../core/stream/over";
import { leftByHisHand, PointersDown } from "../../core/stream/pointers";
import type { Box } from "../../core/stream/pointers";
import type { RowAction } from "../../core/stream/rowActions";
import { RowWrites } from "../../core/stream/rowWrites";
import { ARRIVED_FOR_MS, headerParts, returnStep, rowOfTag, standsAsSheet, stillWhere, streamScreen } from "../../core/stream/screen";
import type { LinkArrival, ReturnPlace, ScreenRow } from "../../core/stream/screen";
import { clearOfItsFoot, rowInView, selectedRow, StreamSelection } from "../../core/stream/selection";
import { drawsANotice, drawsARow, filterParts, formHasPart, ToolsRest, ToolsShown, toolsWanted } from "../../core/stream/tools";
import type { ToolsPointer } from "../../core/stream/tools";
import { StableStream } from "../../core/stream/stable";
import type { RowPress } from "../../core/stream/stillness";
import type { JsonValue } from "../../core/wire/json";
import { copyText } from "../../ports";
import { signalOf } from "../cells";
import { Icon } from "../Icon";
import { escapeOrder, pickedBatch, picksAfter, takerOf } from "../keys";
import type { KeyTaker } from "../keys";
import { Button } from "../look/Button";
import { lastHand } from "../look/hand";
import { forget, keepBoxes, scrolledBefore } from "../look/keptBox";
import { menuKeys } from "../look/menuKeys";
import { afterDrawing, beforeHisRowLeaves, beforeRowsOfWhatWasLeave, letGoAsItScrolls, whenNoPointerRests } from "../look/extent";
import { beforeLeaving, closeUp } from "../look/slide";
import type { Before } from "../look/slide";
import { describedBy, ReasonRoom } from "../look/Reason";
import { settleIn } from "../look/useSettled";
import { EndLine } from "./EndLine";
import { FleetGlance } from "./FleetGlance";
import { FilterBar } from "./FilterBar";
import { FilterSheet } from "./FilterSheet";
import { Group } from "./Group";
import { ReviewRow } from "./ReviewRow";
import { ReviewSheet } from "./ReviewSheet";
import { rowControls, WasRow } from "./Row";
import { placeRowMenu } from "./RowMenu";
import { SwipeRow } from "./SwipeRow";
import type { SwipeSlot } from "./SwipeRow";

// How often the rows' ages are read again. An age is in whole minutes at its finest.
const AGE_TICK_MS = 10_000;

// How long a finger that tapped the list is taken to rest where it tapped, for the rows of what was that may leave
// by themselves (`sweep`): he works down the list with a still hand, a tap every 400 to 500 ms.
const AIM_MS = 3_000;

// The box the list `root` shows of itself in the window: its own box, within that of the scroller it stands in. Null
// where nothing of it shows. A mouse inside it is over the place of the list, whatever the page has drawn there.
// The tools' room is asked the same way, of its own box (`offTools`).
function shownOf(root: Element): Box | null {
  const own = root.getBoundingClientRect(), view = root.closest(".scroll")?.getBoundingClientRect() ?? own;
  const box = { left: Math.max(own.left, view.left), top: Math.max(own.top, view.top), right: Math.min(own.right, view.right), bottom: Math.min(own.bottom, view.bottom) };
  return box.right > box.left && box.bottom > box.top ? box : null;
}

// Whether two orders of the list name the same items in the same places.
function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, place) => id === b[place]);
}

export interface StreamScreenProps {
  // The app, of which the screen reads the connection alone: when a sync last ended.
  app: InboxApp;
  // The session of the pairing in force.
  session: InboxSession;
  // The tag of the item the detail shows, whose row is the selected one; null while it shows none.
  shownTag: string | null;
  // The arrival the link the page was opened at is owed (the addendum,
  // section 6), the page's own: the row of its tag is centred once and
  // ringed, by whichever screen of the stream first shows it, and that screen
  // says so.
  link: LinkArrival;
  // The place John comes back to from an item in one column (the addendum,
  // section 6), the page's own: the tag of the item last in front there,
  // owed once, to the screen of the stream that is drawn next.
  place: ReturnPlace;
  // The page's clock, in milliseconds since 1970.
  now: () => number;
  // The zone the screen shows its times in.
  timeZone: string;
  // Pushes a screen over the one shown: a new entry at the route's path, whose state is what may be kept of `state`.
  push: (route: Route, state: JsonValue) => void;
  // The layout: in one column the filter is a sheet, and beside a detail a panel under its button.
  layout: Layout;
  // Whether the page is hidden, and the root covered (the addendum, 4.15): no sheet stands over the list meanwhile.
  hidden: boolean;
  // Where the page's key listener finds the screen that takes the stream's
  // keys: this screen puts itself there while it stands.
  keys: { current: KeyTaker | null };
  // Tells the page which row the keys act on, by its item's id, at each
  // change of it: null while none is selected, and once the screen has gone.
  // The inspector follows it where the detail shows no item.
  onSelected?: (itemId: string | null) => void;
  // Tells the page whether the list reads clear, the line of an empty Inbox
  // standing under it, at each change of that: false once the screen has
  // gone. Beside a detail the page draws the fleet's summary in the pane
  // the Inbox cleared, and not here (FleetGlance.tsx).
  onClear?: (clear: boolean) => void;
}

export function StreamScreen({ app, session, shownTag, link, place, now, timeZone, push, layout, hidden, keys, onSelected, onClear }: StreamScreenProps): VNode {
  const stream = session.stream;
  // The list as it stands while this screen shows it (J91). A session's own: another pairing's stream is another's.
  const stable = useMemo(() => new StableStream(), [session]);
  const list = useRef<HTMLDivElement>(null);
  // The pointers that are down on the list.
  const fingers = useRef(new PointersDown());
  // The timers that run: the ring's, and the one that draws the screen again when a wait has had its time.
  const timers = useRef(new Set<number>());
  // What the list was last opened under: the filter, and the count of the
  // session's purges. Another filter is a fresh open (J91); a purge takes
  // the rows' text and leaves each row at its place.
  const openedUnder = useRef<{ stable: StableStream; filter: StreamFilter | null; purges: number } | null>(null);
  // The rows on screen: the observer, and the item each watched element is a row of.
  const watching = useRef<{ observer: IntersectionObserver; ids: Map<Element, string> } | null>(null);
  const openGroups = useSignal<ReadonlySet<string>>(new Set<string>());
  // Moves on at a sweep of the rows of what was, which draws the screen again.
  const refreshed = useSignal(0);
  const arrived = useSignal<string | null>(null);
  const at = useSignal(now());
  // The row the keys act on. A session's own, as the rows are.
  const selection = useMemo(() => new StreamSelection(), [session]);
  // The tag of the place John comes back to, taken of the page as this
  // screen is first drawn, and null once it is spent.
  const owed = useRef<{ tag: string | null } | null>(null);
  owed.current ??= { tag: place.take() };
  // The writes the rows start without being opened, each made on the row as
  // it was last drawn, and the list's stillness with them. A session's own, as the rows are.
  const writes = useMemo(() => new RowWrites({
    answer: (shown, key, path) => session.flow.answer(shown, key, null, path),
    choose: (item, question, key) => session.forms.choose(item, question, key),
    submit: (shown, path) => session.submitForm(shown, path),
    swipeAnswer: (shown, key, full) => session.swipeAnswer(shown, key, full),
    write: (op, shown) => session.flow.write(op, shown),
  }, now), [session, now]);
  // A list that the item's screen gave way to by itself, in one column, with no press of his at that moment (the
  // page's ReturnPlace says so, once): its rows hold for the stillness's REST_MS from their first drawing, a tap among
  // them (`cameUnasked`). Said as this screen is first drawn, before any drawing of it is noted.
  const cameUnasked = useRef<boolean | null>(null);
  if (cameUnasked.current === null) {
    cameUnasked.current = place.unasked();
    if (cameUnasked.current) writes.still.cameUnasked(now());
  }
  // A press on a row's own button that the list's stillness refused though
  // the row had stood its settle time, under a pointer at rest or as a later
  // click of a double click, is never silent (John's word of 2026-12-02): the
  // page's passing notice says that the list moved, for its 2 s, anew at each
  // such press, and nothing else on the screen changes. The row takes the
  // next press on it (stream/stillness.ts, `refused`).
  useEffect(() => writes.still.refused.subscribe(() => {
    session.line.set(null);
    session.line.set(L.listMoved);
  }), [writes, session]);
  // What stands over the list: the filter, the review, and the menu of a
  // row, which is the menu of the version of the row it was opened on.
  // Core's record, which judges a menu by the rows as they were last drawn.
  const over = useMemo(() => new StreamOver((id) => writes.still.movesOf(id)), [writes]);
  // The notices picked to be marked read together; null while Select is off.
  const picking = useSignal<ReadonlySet<string> | null>(null);
  // The tools over the list as they are drawn (core/stream/tools.ts): which follow what the list wants only where no pointer rests on what would
  // change; and where a pointer that rests stands by them, as the tools' room hears it. A finger rests nowhere.
  // What an engine tells the room of a pointer's leaving is core's to judge (`ToolsRest`; audit-60c, finding 5): a leaving for something the
  // page draws over the room, a sheet or the cover of a page that is put away, is none of his, and the pointer rests where it did. From then
  // on the pointer is followed over the whole page, as the list's own is (`covered`, further down): the room hears nothing of it meanwhile.
  // A finger's leaving is always a leaving.
  const toolsShown = useMemo(() => new ToolsShown(), [session]);
  const toolsRest = useMemo(() => new ToolsRest(), []);
  const toolsRoom = useRef<HTMLDivElement>(null);
  const toolsPointer = useSignal<ToolsPointer>("away");
  const restsBy = (on: ToolsPointer): void => {
    if (toolsPointer.value !== on) toolsPointer.value = on;
  };
  const overTools = (event: PointerEvent): void => {
    if (event.pointerType === "touch") return;
    restsBy(toolsRest.seen(event.target instanceof Element && event.target.closest('[data-testid="filter-open"]') !== null ? "filter" : "room"));
  };
  const offTools = (event: PointerEvent): void => {
    const room = toolsRoom.current;
    restsBy(toolsRest.left({ x: event.clientX, y: event.clientY, onThePage: event.pointerType !== "touch" && event.relatedTarget !== null }, room === null ? null : shownOf(room)));
  };
  useEffect(() => {
    const movedElsewhere = (event: PointerEvent): void => {
      const room = toolsRoom.current;
      if (!toolsRest.covered || event.pointerType === "touch" || room === null || (event.target instanceof Node && room.contains(event.target))) return;
      restsBy(toolsRest.moved({ x: event.clientX, y: event.clientY }, shownOf(room)));
    };
    const goneOff = (event: PointerEvent): void => {
      if (event.pointerType !== "touch" && event.relatedTarget === null) restsBy(toolsRest.wentOff());
    };
    window.addEventListener("pointermove", movedElsewhere, true);
    window.addEventListener("pointerout", goneOff, true);
    return () => {
      window.removeEventListener("pointermove", movedElsewhere, true);
      window.removeEventListener("pointerout", goneOff, true);
    };
  }, [toolsRest]);
  // The write of a batch of them is out: Mark read waits, drawn so, until it has its answer.
  const reading = useSignal(false);
  // Moves on each time a wait may have had its time, which draws the screen again; and the timer that moves it, with when it is due.
  const settled = useSignal(0);
  const settling = useRef<{ timer: number; due: number } | null>(null);
  // The control that opened what stands over the list, which takes the focus back when that closes.
  const opener = useRef<HTMLElement | null>(null);
  // The one swipe of the list: its rows share it, so that one finger swipes one row at a time.
  const swipes = useMemo<SwipeSlot>(() => ({ held: null }), [session]);

  // Where the page stands, as this screen was last drawn: the tag of the
  // item the detail shows, null for none; and null once the screen has gone.
  // An act that ends after a wait reads it, and ends only where the page
  // still stands where it began (core's stillWhere).
  const standing = useRef<{ tag: string | null } | null>(null);
  standing.current = { tag: shownTag };
  useEffect(() => () => {
    standing.current = null;
  }, []);

  // Runs `fn` once `ms` have passed, unless the screen has gone by then.
  const later = (fn: () => void, ms: number): void => {
    const id = window.setTimeout(() => {
      timers.current.delete(id);
      fn();
    }, ms);
    timers.current.add(id);
  };
  useEffect(() => {
    const running = timers.current;
    return () => {
      for (const id of running) window.clearTimeout(id);
      running.clear();
    };
  }, []);

  // The model's rows as they stand. What the list draws of them is the
  // stable list's to say, in the drawing itself, further down: here the
  // screen only asks it for a fresh open where one is owed (J91), and tells
  // it of a purge, which takes every Positron text the rows were drawn of.
  //
  // No cover is laid over the list, and no time without input takes anything from a list on screen (J207 and J208,
  // John's words of 2026-12-09: "It should *always* show me anything actionable, always", and "Never drop it while
  // visible"). The list's stillness holds a row that has just come to its place (stream/stillness.ts).
  const view = signalOf(stream.view).value;
  const purges = signalOf(session.purges).value;
  const under = openedUnder.current;
  if (under === null || under.stable !== stable) openedUnder.current = { stable, filter: view.filter, purges };
  else if (under.filter !== view.filter || under.purges !== purges) {
    // A fresh open is made only where nothing of the list is painted (John's word of 2026-12-03; stable.ts): at a
    // filter that changed. A page that is put away and shown again asks nothing of the list: its rows stand in their
    // order, and what came meanwhile is at its end. A purge, as of a page that is put away, takes the rows' text: each
    // row stands at its place, a Positron row without its text until the page may hold it again, when it is shown, and
    // what comes meanwhile is drawn at the list's end, as an arrival is.
    if (under.filter !== view.filter) stable.reopen();
    else stable.purged();
    openedUnder.current = { stable, filter: view.filter, purges };
  }

  // The id of the item whose row a pointer's event is over; null where it is over no row.
  const rowUnder = (event: PointerEvent): string | null =>
    event.target instanceof Element ? event.target.closest("li[data-item]")?.getAttribute("data-item") ?? null : null;

  // A pointer seen over the list, moving or coming down: the list's
  // stillness is told over which row and where, by which it knows that the
  // pointer has really moved over a row since the row came to its place.
  const seen = (event: PointerEvent): void => {
    aimed(event);
    writes.still.pointer(rowUnder(event), event.clientX, event.clientY);
  };

  // A pointer down on the list is a touch of the list, by which the
  // filter's idle time is counted, and at which the mark of the place John
  // came back to goes.
  const pressed = (event: PointerEvent): void => {
    selection.pressed();
    fingers.current.down(event.pointerId, event.pointerType, event.isPrimary);
    stream.touched(now());
    // A mouse that comes down is a pointer seen where it is. A finger, or a
    // pen, that comes down on a row has moved onto it, wherever a pointer was
    // last seen: its tap on one of the row's option buttons is held by the
    // row's wait alone (stream/stillness.ts's touched).
    if (event.pointerType === "mouse") seen(event);
    else {
      aimed(event);
      writes.still.touched(rowUnder(event), event.clientX, event.clientY, now());
    }
  };
  // The browser's own menu, asked for on the list, swallows a mouse's lift: the mouse is let go (stream/pointers.ts).
  const menuAsked = (): void => fingers.current.menuAsked();
  // A lift the page never hears must leave no pointer counted as down:
  // besides a lift and a cancel, a capture that is lost, a window that
  // loses the focus and a page that is hidden let every pointer go.
  useEffect(() => {
    const down = fingers.current;
    const lifted = (event: PointerEvent): void => void down.up(event.pointerId);
    // A capture lost at its element is its pointer's lift. One lost at the
    // document is that of an element taken out of the page: the finger may
    // be down still.
    const uncaptured = (event: PointerEvent): void => {
      if (event.target instanceof Element) lifted(event);
    };
    const lost = (): void => down.lost();
    const hidden = (): void => {
      if (document.visibilityState === "hidden") lost();
    };
    window.addEventListener("pointerup", lifted);
    window.addEventListener("pointercancel", lifted);
    window.addEventListener("lostpointercapture", uncaptured);
    window.addEventListener("blur", lost);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pointerup", lifted);
      window.removeEventListener("pointercancel", lifted);
      window.removeEventListener("lostpointercapture", uncaptured);
      window.removeEventListener("blur", lost);
      document.removeEventListener("visibilitychange", hidden);
      down.lost();
    };
  }, [stream]);

  // The list keeps itself (John, 2026-12-04: "I don't want to ever have to click the "Refresh" button. The contents
  // of the Inbox pane should always be current and always be actionable. Pressing Refresh should matter so little
  // that you should be able to remove the button entirely"). There is no Refresh. What it was pressed for was the
  // rows of what was: a row whose item another hand took, hera's word that it was answered at its terminal or by
  // her own policy, stood inert until a fresh open so that no row under it moved by no press of his (J117). Such a
  // row leaves by itself now, and J117 is kept by which rows are let go, and when:
  // - none while a finger or a button is down on the page;
  // - where a pointer rests on the list (`aim`, the height it was last seen at: a mouse over the list, or a finger
  //   that tapped it within AIM_MS, who works down the list with a still hand), only the rows wholly under it: the
  //   rows that come up are under the pointer too, and the row it rests on stays where it is;
  // - where a mouse is over the list and was never seen to move there, none: where it rests is not known;
  // - every one, where no pointer rests on the list: a mouse that left it, a finger that scrolled it or has been
  //   away for AIM_MS, a finger's page that was put away.
  // The cover of a hidden page lies over the list, and an engine may tell the list that the mouse left it for the
  // cover: that is no leaving of his (`unaimedByLeaving`; and the hiding itself, at `hidden`, below).
  // Nor is its leaving for anything else the page draws over the list (audit-60b, finding 1): a sheet, the key map's,
  // the palette's, and those of an item's screen or a side screen that stands beside the list, each a dialog over the
  // whole page (audit-60c, finding 4); a line laid over the scroller. (The filter's sheet and the review's are parts
  // of the list's own element, as a row's menu is: an engine tells no leaving for them.) The mouse has not moved: it is over the place the list shows, under what was drawn there, and
  // rests at the height the engine gave with that leaving (`leftByHisHand` of core/stream/pointers.ts, by where the
  // mouse is and not by what was drawn, so that no such thing needs naming here). From then on (`covered`) the mouse
  // is followed over the whole page, since the list hears nothing of it while it is covered: a move inside the
  // place the list shows is where it rests now, and a move out of that place, or off the page, is his leaving.
  // Nothing is read off `:hover` meanwhile, which an engine sets right at a time of its own once the thing has gone.
  // Until 2026-12-19 every such leaving was his: with the key map or the palette opened and shut over a mouse at
  // rest, the rows of what was over the mouse went, or the room the list held under it, and a live row stood under
  // the mouse that had not moved (read in three engines; a press at rest then answered that row, or opened it).
  // And a finger has scrolled the list only where the engine took its touch for a pan (the touch's cancel, `panned`),
  // and the list then scrolls. The list scrolls by other hands too: a row that leaves a scrolled list at his own
  // tap lets the engine bring the scroller back, and the screen gives it the place it had (look/keptBox.ts). Such a
  // scroll, read as his, let every row of what was go a moment after his tap, a row another hand then took over his
  // finger among them (measured in the browser, 2026-12-04: gone 0.6 s after his tap, for a scroll he never made).
  // And a mouse is seen on the list only where it is one: an engine that gives a tap the mouse events of old tells
  // the page of a mouse at the very point the finger touched, at the tap or when the layout next changes under it
  // (WebKit, measured the same day, 0.7 s after the tap, as the row of what was came). Read as a mouse at rest, it
  // ended the finger's three seconds and held every row of what was above the tap for good. A mouse's move at the
  // point a finger last touched is no mouse's (`tapped`), and a mouse that leaves while the last pointer seen was
  // a finger never rested there.
  // And a press on a row that has just come up is held by the list's stillness, as it was (stream/stillness.ts).
  const aim = useRef<{ y: number | null; touch: boolean; panned: boolean; tapped: { x: number; y: number } | null; timer: ReturnType<typeof setTimeout> | null }>(
    { y: null, touch: false, panned: false, tapped: null, timer: null });
  // Whether the mouse was last told to have left the list for something drawn over it, and is followed over the page (above).
  const covered = useRef(false);
  // What the sweep last found of a pointer on the list: whether one rests there, by the rule just given, a pointer
  // that is down among them; true until the first sweep. And whether a drawing is on its way into the page, from the
  // drawing itself until its last layout effect. The list's kept extent reads both (look/extent.ts): a room that is
  // all the scroller shows is let go only where no pointer rests on the list.
  const resting = useRef(true);
  const drawing = useRef(false);
  drawing.current = true;
  const sweep = (): void => {
    const root = list.current;
    resting.current = true;
    if (root === null || fingers.current.any) return;
    const y = aim.current.y;
    if (y === null && !aim.current.touch && root.matches(":hover")) return;
    const keys: string[] = [];
    for (const row of root.querySelectorAll<HTMLElement>("li[data-was-key]")) {
      if (y === null || row.getBoundingClientRect().top > y) keys.push(row.getAttribute("data-was-key") ?? "");
    }
    // The list's stillness is told that the drawing asked for is this sweep: a row that keeps its place in it has not
    // moved, and keeps its time, so that a press on the row the pointer rests on is not lost to the sweep his own
    // move began (stream/stillness.ts, `swept`).
    if (keys.length > 0 && stable.sweep(keys)) {
      writes.still.swept();
      refreshed.value += 1;
    }
    // A sweep that comes this far and knows no height of a pointer found none at rest on the list: none down, none
    // seen there, and no mouse over it that was never seen to move. The drawing's own settling of the room is told so
    // (`afterDrawing`, below). And where this is no drawing, but the moment a pointer stopped resting on the list,
    // a room that is all the scroller shows is let go now (audit-60, F1; look/extent.ts): it was kept under that
    // pointer, so that the rows over it did not come down under a mouse at rest, and it keeps nothing once the
    // pointer has gone. The rows that the scroller then brings into view came by no press of his and in no drawing:
    // the list's stillness holds every row for its rest time, as a list that came unasked, and the screen is drawn
    // again so that their controls are drawn waiting.
    resting.current = y !== null;
    if (y === null && !drawing.current && whenNoPointerRests(root)) {
      writes.still.cameUnasked(now());
      refreshed.value += 1;
    }
  };
  const sweeping = useRef(sweep);
  sweeping.current = sweep;
  // After every drawing (below, once the rows' boxes are kept), and whenever a pointer stops resting on the list.
  useEffect(() => {
    const at = aim.current;
    const unaimed = (): void => {
      at.y = null;
      sweeping.current();
    };
    const lifted = (event: PointerEvent): void => {
      if (at.timer !== null) clearTimeout(at.timer);
      at.timer = event.pointerType === "mouse" ? null : setTimeout(unaimed, AIM_MS);
      at.panned = event.pointerType !== "mouse" && event.type === "pointercancel";
      setTimeout(() => sweeping.current(), 0);
    };
    const scrolled = (): void => {
      if (at.touch && at.panned) unaimed();
    };
    // A page that is put away takes a finger off the list, and not a mouse: a mouse rests where it was last seen
    // through the page's hiding and its showing again, and what is under it then must be what was (J117; found in
    // a browser by current-integration, 2026-12-04: the first form of this let every row go at the hiding, and
    // another question's answer stood under a mouse at rest when the page was shown again).
    const hidden = (): void => {
      if (document.visibilityState === "hidden" && at.touch) unaimed();
    };
    // A mouse under something drawn over the list (`covered`) is heard here, wherever on the page it moves, the list
    // itself hearing nothing of it: inside the place the list shows it rests at its new height, and nothing is let go
    // for that; out of that place, or off the page, it has left the list by his hand. A move that the list itself
    // hears is the list's own to take (`aimed`).
    const leftIt = (): void => {
      covered.current = false;
      at.y = null;
      at.touch = false;
      sweeping.current();
    };
    const movedUnder = (event: PointerEvent): void => {
      const root = list.current;
      if (!covered.current || event.pointerType !== "mouse" || root === null || (event.target instanceof Node && root.contains(event.target))) return;
      if (leftByHisHand({ x: event.clientX, y: event.clientY, onThePage: true }, shownOf(root))) leftIt();
      else at.y = event.clientY;
    };
    const wentOff = (event: PointerEvent): void => {
      if (covered.current && event.pointerType === "mouse" && event.relatedTarget === null) leftIt();
    };
    const scroller = list.current?.closest(".scroll") ?? null;
    window.addEventListener("pointerup", lifted);
    window.addEventListener("pointercancel", lifted);
    scroller?.addEventListener("scroll", scrolled, { passive: true });
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pointermove", movedUnder, true);
    window.addEventListener("pointerout", wentOff, true);
    return () => {
      window.removeEventListener("pointerup", lifted);
      window.removeEventListener("pointercancel", lifted);
      scroller?.removeEventListener("scroll", scrolled);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pointermove", movedUnder, true);
      window.removeEventListener("pointerout", wentOff, true);
      if (at.timer !== null) clearTimeout(at.timer);
    };
  }, [stream]);
  // A pointer seen on the list rests where it was seen; a mouse that leaves the list rests on it no more.
  const aimed = (event: PointerEvent): void => {
    const at = aim.current;
    const mouse = event.pointerType === "mouse";
    if (mouse && at.tapped !== null && Math.abs(event.clientX - at.tapped.x) < 1 && Math.abs(event.clientY - at.tapped.y) < 1) return;
    at.y = event.clientY;
    at.touch = !mouse;
    at.tapped = mouse ? null : { x: event.clientX, y: event.clientY };
    at.panned = false;
    covered.current = false;
    if (at.timer !== null) clearTimeout(at.timer);
    at.timer = null;
    if (!at.touch) sweeping.current();
  };
  const unaimedByLeaving = (event: PointerEvent): void => {
    if (event.pointerType !== "mouse" || aim.current.touch || document.visibilityState === "hidden") return;
    // Told to have left for something of the page, at a point inside the place the list shows: something was drawn
    // over the list there, and the mouse rests where the engine says it is, under it (the rule above). Nothing is
    // let go, and nothing is asked of the sweep.
    const root = list.current;
    if (root !== null && !leftByHisHand({ x: event.clientX, y: event.clientY, onThePage: event.relatedTarget !== null }, shownOf(root))) {
      aim.current.y = event.clientY;
      covered.current = true;
      return;
    }
    covered.current = false;
    aim.current.y = null;
    aim.current.touch = false;
    sweeping.current();
  };

  // The rows on screen, in the scroller's box: the session is told of each
  // that comes into it and each that leaves it, and of none once the screen
  // has gone. A browser without the observer tells it of none.
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return undefined;
    const ids = new Map<Element, string>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const id = ids.get(entry.target);
        if (id === undefined) continue;
        if (entry.isIntersecting) session.rowAppeared(id);
        else session.rowDisappeared(id);
      }
    }, { root: list.current?.closest(".scroll") ?? null });
    watching.current = { observer, ids };
    return () => {
      observer.disconnect();
      watching.current = null;
      for (const id of new Set(ids.values())) session.rowDisappeared(id);
    };
  }, [session]);
  // After each drawing the rows now in the list are watched, and a row that
  // went is not; its item is off screen unless another row of it was drawn,
  // as when a row is drawn anew under a new identity.
  useEffect(() => {
    const watch = watching.current;
    if (watch === null || list.current === null) return;
    const rows = new Set<Element>(list.current.querySelectorAll("li[data-item]"));
    for (const row of rows) {
      const id = row.getAttribute("data-item");
      if (id === null || watch.ids.has(row)) continue;
      watch.ids.set(row, id);
      watch.observer.observe(row);
    }
    for (const [row, id] of [...watch.ids]) {
      if (rows.has(row)) continue;
      watch.observer.unobserve(row);
      watch.ids.delete(row);
      if (![...watch.ids.values()].includes(id)) session.rowDisappeared(id);
    }
  });

  // The rows' ages are read again as the clock moves.
  useEffect(() => {
    const tick = window.setInterval(() => {
      at.value = now();
    }, AGE_TICK_MS);
    return () => window.clearInterval(tick);
  }, [at, now]);

  // A row keeps its box while its text is away or it reads otherwise than it stood (look/keptBox.ts): held before the
  // list's own extent is settled and before the rows close up, since it says how tall a row is; and a scroller that the
  // drawing brought back meanwhile is given the place it had, read here, in the drawing. These are the first of the
  // screen's steps once a drawing is in the page: what the screen itself scrolls to, below, it scrolls to after them.
  // A height is of one width of the list.
  const boxes = useRef(new Map<string, number>());
  const scrolledWas = useRef<number | null>(null);
  scrolledWas.current = scrolledBefore(list.current);
  useLayoutEffect(() => forget(boxes.current), [layout]);
  useLayoutEffect(() => keepBoxes(list.current, boxes.current, scrolledWas.current));
  // The rows of what was that may go (`sweep`) are let go here, in the drawing that made them, before it is painted:
  // a row that another hand takes where no pointer rests under it is then never shown as a row of what was. Let go
  // once the drawing was painted, as it first was, the row stood dimmed for a frame, under its line, and then went:
  // a flash (measured in the browser, 2026-12-04: one frame). After the boxes are kept, which say where a row stands.
  useLayoutEffect(() => sweeping.current());

  // The row a link brought the page to (the addendum, section 6), once its
  // item's row is among those shown: the group that holds it is opened first,
  // which draws the screen again; then the row is scrolled to the centre,
  // once, and ringed for 4 s. The tag is read off the page's value at each
  // drawing, and the arrival is said to be made before the row moves, so that
  // no drawing after this one, and no screen drawn after this one has gone,
  // centres or rings it again. All of it before the browser paints the
  // drawing, as the History puts its list in place: no frame shows the list
  // at its top first.
  useLayoutEffect(() => {
    const tag = link.tag;
    // A list that has drawn nothing yet has no row to arrive at: the arrival is owed until it has (J91).
    if (tag === null || list.current === null || !stable.drawn) return;
    const found = rowOfTag(view, tag);
    if (found === null) return;
    if (found.group !== null && !openGroups.value.has(found.group)) {
      openGroups.value = new Set([...openGroups.value, found.group]);
      return;
    }
    const row = rowOf(found.itemId);
    if (row === undefined) return;
    link.made();
    row.scrollIntoView({ block: "center" });
    arrived.value = found.itemId;
    later(() => {
      arrived.value = null;
    }, ARRIVED_FOR_MS);
  });

  // The place John comes back to (the addendum, section 6), which this
  // screen took as it was first drawn. What becomes of it is core's to say
  // (returnStep): the group that holds the row is opened first, which draws
  // the screen again; then the row is selected, as the mark of his place,
  // and brought to the centre, once, with no ring. The place is spent before
  // the row moves, and where no row shown is that item's. All of it before
  // the browser paints, the drawing that opens the group as well: the list
  // drawn anew is first seen at his row, and never at its top.
  useLayoutEffect(() => {
    const tag = owed.current?.tag ?? null;
    // A list that has drawn nothing yet has no row to come back to: the place is owed until it has (J91).
    if (tag === null || owed.current === null || list.current === null || !stable.drawn) return;
    const step = returnStep(view, tag, openGroups.value);
    if (step.type === "openGroup") {
      openGroups.value = new Set([...openGroups.value, step.group]);
      return;
    }
    owed.current.tag = null;
    if (step.type === "arrive" && selection.returnedTo(step.itemId, stable, openGroups.value)) rowOf(step.itemId)?.scrollIntoView({ block: "center" });
  });

  // A row's open control: the item is marked opened, on this device alone,
  // and its screen is pushed, at its tag's path, with its id in the entry's state.
  const open = (itemId: string): void => {
    void session.markOpened(itemId);
    const tag = session.stored(itemId)?.tag;
    if (tag !== undefined) push({ name: "item", tag }, { v: 1, item_id: itemId });
  };

  // Shuts what stands over the list. The control that opened it takes the focus back once it has gone.
  const shut = (): void => over.shut();

  // A group's line, pressed: his own press, and so is his filter, below. The list's stillness is told of both, which
  // no write of his marks: the rows they bring up keep the settle time for his tap (stream/stillness.ts, `pressed`).
  const toggle = (key: string): void => {
    writes.still.pressed(now());
    const next = new Set(openGroups.value);
    if (!next.delete(key)) next.add(key);
    openGroups.value = next;
  };

  // His filter, set in its sheet or cleared at its bar.
  const filterTo = (filter: StreamFilter | null): void => {
    writes.still.pressed(now());
    stream.setFilter(filter);
  };

  // The filter's button opens it, and shuts it.
  const toggleFilter = (event: MouseEvent): void => {
    if (over.toggleFilter()) opener.current = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
  };

  // A row's More, or the context menu on it, opens the row's menu, and shuts the one that is open. A menu the context menu opened has the row's More
  // as its opener, where the row has one: that is where the focus goes back to when it shuts.
  const toggleMenu = (itemId: string, by: EventTarget | null): void => {
    if (over.toggleMenu(itemId, stable.nthOf(itemId))) opener.current = by instanceof HTMLElement ? by : rowOf(itemId)?.querySelector<HTMLElement>('[data-testid="row-more"]') ?? null;
  };

  const review = (): void => {
    // The sheet is a modal dialog, which gives the focus back by itself.
    opener.current = null;
    over.review();
  };

  // Chat, where it types nothing (S6.9): hera opens the chat, and the chat's
  // item is pushed. hera is asked by the one opener of a chat asked from a
  // list (openChatFromList of core/app/openChat.ts), as the stream's: a
  // refusal's line is the session's passing line, shown for 2 s, and so is
  // the line of a chat whose path cannot be had while hera is not heard.
  // Each of its two waits may last seconds: the chat's screen is pushed only
  // where the page still stands where the press was made, and never over an
  // item John has opened meanwhile or a root he has gone to.
  const chat = async (itemId: string): Promise<void> => {
    const item = writes.item(itemId), began = shownTag;
    if (item === null) return;
    const opened = await openChatFromList(session, { item, sessionId: null });
    if (opened.chatId !== null && stillWhere(began, standing.current)) push({ name: "item", tag: opened.tag }, { v: 1, item_id: opened.chatId });
  };

  // Open pane: the pane of the session that asks the item, pushed over it.
  const openPane = (itemId: string): void => {
    const item = writes.item(itemId);
    const sessionId = item === null ? null : paneSession(item);
    if (item !== null && sessionId !== null) push({ name: "item", tag: item.tag }, { v: 1, item_id: itemId, session_id: sessionId, view: "pane" });
  };

  // Reply, on the row of a question that only his words answer (J189, CC-166): the item's screen is opened as Open opens
  // it, and is told that the field of his answer was asked for, which it then gives the focus (core's FieldAsked).
  const reply = (itemId: string): void => {
    session.fieldAsked.ask(itemId);
    open(itemId);
  };

  // An action of a row, by one of its buttons, by its menu, which then
  // shuts, or by a button a swipe left. One that starts a write is the rows'
  // to judge and to make, by how the press came (stream/rowWrites.ts);
  // opening the row, its pane and Copy id start none, and are never held.
  // Copy id says what became of the copy on the page's passing notice, as
  // core has it (copyId of core/app/copyId.ts; J62).
  // An option of a form answered whole (J239) answers nothing: where the
  // rows take its press, they keep the option as the answer of the form's
  // question, in the session's memory alone, and the form is opened as Open
  // opens it; its screen then asks the next question, and so does the row
  // (J251). An option of the question whose answer sends the form sends it
  // whole (J255, J258): that is the form's one write, which the rows make
  // (`writes.act`), and nothing is opened.
  const act = (itemId: string, action: RowAction, press: RowPress): void => {
    shut();
    if (writes.act(itemId, action, press)) return;
    switch (action.type) {
      case "answer":
        if (action.question !== undefined && writes.choose(itemId, action.question, action.key, press)) open(itemId);
        return;
      case "more":
      case "open": return open(itemId);
      case "chat": return writes.run(itemId, press, () => chat(itemId));
      case "openPane": return openPane(itemId);
      case "copyId": return void copyId(itemId, copyText, session.line);
      case "reply": return reply(itemId);
      // Every other action starts a write, which the rows have made or refused already.
      default: return;
    }
  };

  // An answer by a swipe on the row (S5.6): by a full swipe, or by a tap on a
  // button a swipe left, whose click's count is `clicks`. It is the session's
  // swipe answer, a held write by the path `swipe`, which the session logs,
  // as full or not, for the rule that turns the full swipe off; the rows
  // make it, on the version drawn.
  const swipeAnswer = (itemId: string, key: string, full: boolean, clicks: number): void => writes.swipeAnswer(itemId, key, full, clicks);

  // Select: notices are picked, each by its row's checkbox, and marked read
  // together under one hold and one Undo (C3.3). The picks go, and Select
  // with them, only once hera holds the write.
  const toggleSelect = (): void => {
    picking.value = picking.value === null ? new Set<string>() : null;
  };
  const pick = (itemId: string, on: boolean): void => {
    const next = new Set(picking.value ?? []);
    if (on) next.add(itemId);
    else next.delete(itemId);
    picking.value = next;
  };
  // Mark read: the batch the picks make is plain code's to say, for the
  // button and for the write (pickedBatch of ui/keys.ts: the notices picked
  // that the stream still holds, in its order, a batch's most at the most),
  // and so is what stays picked once the write has its answer (picksAfter):
  // nothing, and Select ends, once hera holds it, but for the picks past a
  // batch's most, which stay picked for the next press; and every pick as it
  // was where hera refused the batch or was not reached, under the line the
  // flow shows for that. The button waits from the press until the answer,
  // so that one batch is sent once.
  const readPicked = async (): Promise<void> => {
    const picked = picking.value;
    const ids = picked === null ? null : pickedBatch(picked, stream.rows);
    if (ids === null || reading.value) return;
    reading.value = true;
    try {
      const result = await session.flow.write({ type: "readBatch", ids }, null);
      picking.value = picksAfter(picking.value, stream.rows, ids, result.type === "held");
    } finally {
      reading.value = false;
    }
  };

  // The row of the item `itemId`, as it stands in the list.
  const rowOf = (itemId: string): Element | undefined => [...(list.current?.querySelectorAll("li[data-item]") ?? [])].find((one) => one.getAttribute("data-item") === itemId);

  // The selected row's control takes the focus, which shows the row's own
  // buttons, and the row is brought into view: a row that had the focus
  // already is not scrolled to by being given it again.
  const focusRow = (itemId: string): void => {
    const row = rowOf(itemId);
    row?.querySelector("button")?.focus();
    row?.scrollIntoView({ block: "nearest" });
  };

  // The id of the item whose row holds the focus; null while the focus is in no row of the list.
  const focusedRow = (): string | null => {
    const active = document.activeElement;
    if (active === null || list.current?.contains(active) !== true) return null;
    return active.closest("li[data-item]")?.getAttribute("data-item") ?? null;
  };
  // Whether the row of the item `itemId` is within the scroller's box, as the
  // two stand now: the box less the room the scroller keeps at its foot,
  // which is its padding there and under 700 the place the undo strip is laid
  // over, so that a row which may stand under the strip is not counted as
  // seen. A row that is not drawn, or one with no scroller to stand in, is not.
  const inView = (itemId: string): boolean => {
    const row = rowOf(itemId)?.getBoundingClientRect(), scroller = list.current?.closest(".scroll") ?? null;
    return row !== undefined && scroller !== null && rowInView(row, clearOfItsFoot(scroller.getBoundingClientRect(), parseFloat(getComputedStyle(scroller).paddingBottom)));
  };
  // A row that takes the focus takes the selection (section 8), by Tab or by
  // a press as by J and K, so that the focus and the selection are one
  // cursor: a key acts on the row John is on.
  const focusTaken = (event: FocusEvent): void => {
    const id = event.target instanceof Element ? event.target.closest("li[data-item]")?.getAttribute("data-item") ?? null : null;
    if (id !== null) selection.focused(id, stable, openGroups.value);
  };

  // An action of the key map, while this screen is in front (section 8); it
  // says whether the key was taken. Escape shuts what stands over the list,
  // and then ends Select: the order is plain code's (escapeOrder of
  // ui/keys.ts), of what core's record says stands there at the press, by
  // its kind. Every other is the selection's to judge, on the
  // rows as they were last drawn, which the rows' writes hand it
  // (stream/rowWrites.ts's key); an answer, a Mark read and a chat's Done
  // for now are made there, an answer by the keyboard's path, on the row as
  // it is drawn, and the rest of what a key comes to is done here. A key that writes is given
  // only while the focus is inside the selected row and that row is within
  // the scroller's box, each read off the page at the press; otherwise the
  // selection makes it a `select`, which gives that row the focus and brings
  // it into view.
  const onKey = (action: KeyAction): boolean => {
    stream.touched(now());
    if (action.type === "escape") {
      const kind = over.kind(layout);
      switch (escapeOrder({ sheet: kind === "sheet", menu: kind === "menu", panel: kind === "panel", select: picking.value !== null })) {
        case "sheet":
        case "menu":
        case "panel":
          shut();
          return true;
        case "select":
          picking.value = null;
          return true;
        case "back":
          return false;
      }
    }
    const effect = writes.key(action, selection, { model: stable, openGroups: openGroups.value, local: session.local.get(), focused: focusedRow, inView });
    if (effect === null) return false;
    switch (effect.type) {
      case "select":
        selection.selected.set(effect.id);
        if (effect.id !== null) focusRow(effect.id);
        return true;
      case "open":
        open(effect.id);
        return true;
      case "reply":
        reply(effect.id);
        return true;
      // A form's option, which the rows have kept (J239): the form is opened.
      case "choose":
        open(effect.id);
        return true;
      // An answer, a Mark read, a chat's Done for now and a Flag are made already, by the rows.
      case "answer":
      case "read":
      case "done":
      case "flag":
        return true;
      case "undo":
        void session.flow.undo();
        return true;
    }
  };
  // The page's key listener finds this screen for as long as it stands, and
  // always its latest drawing's handlers. Whether anything stands over the
  // list, under which only Escape reaches it, the taker reads off core's
  // record at each press (takerOf), and this screen says nothing of it. No
  // answer is armed on the stream.
  const taking = useRef({ onKey });
  taking.current = { onKey };
  useEffect(() => {
    const taker = takerOf(over, { armed: () => false, act: (action) => taking.current.onKey(action) });
    keys.current = taker;
    return () => {
      if (keys.current === taker) keys.current = null;
    };
  }, [keys, over]);

  const local = signalOf(session.local).value;
  // The rows close up after a row John dealt with has left (J114; look/slide.ts): the list is measured here, in the drawing, while the page still holds a row
  // of an item a write of this device has, which this drawing takes out; and the rows under it are drawn from where they stood once the drawing is in the page.
  const closing = useRef<Before | null>(null);
  closing.current = beforeLeaving(list.current, (id) => local.sending.has(id) || local.queued.has(id));
  // And the list is not made shorter than what is shown of it by such a row's leaving (look/extent.ts): the room at its foot is made to hold the list's
  // length here, in the drawing, after the list is measured and before the page changes; and what the scroller needs of it is settled once the drawing
  // is in the page, before the rows close up, which they do only in a scroller that stood still. The room is let go as he scrolls.
  // And a room that is all the scroller shows is let go in the drawing only where the sweep, which runs just before, found no pointer at rest on the
  // list (`resting`; audit-60, F1): under one, the rows that are left would come down under it.
  const keeping = useRef(false);
  const empty = useRef(false);
  keeping.current = beforeHisRowLeaves(list.current, (id) => local.sending.has(id) || local.queued.has(id));
  useLayoutEffect(() => afterDrawing(list.current, keeping.current, empty.current, resting.current));
  useLayoutEffect(() => closeUp(list.current, closing.current));
  useLayoutEffect(() => {
    drawing.current = false;
  });
  useEffect(() => letGoAsItScrolls(() => list.current), []);
  const rowCopies = signalOf(session.rowCopies).value;
  const fullSwipe = signalOf(session.fullSwipe).value;
  // What the list draws in this drawing (J91): at a fresh open the model's
  // rows, once hera has been heard since the page opened, or is not being
  // asked, and every row is whole; from then on the rows it drew, each where
  // it stood, and what came since at the end.
  void refreshed.value;
  void at.value;
  // Each change the session takes draws the list again, though it moved no
  // row of the model's: the place kept for a row John has dealt with is let
  // go of the moment hera's hold on its write is over (stable.ts), and not
  // at whatever drawing comes next.
  void signalOf(session.changes).value;
  // And each change of what he has answered of a form: the row of a form answered whole reads the next question he has
  // not answered from the page's draft (J251; the device's marks' `forms`), whether he answered on the row or on the
  // form's screen beside the list.
  void signalOf(session.forms.draft).value;
  const reach = signalOf(app.syncState).value.name;
  const screen = streamScreen({
    view, list: stable, local, rowCopies, openGroups: openGroups.value, synced: signalOf(session.synced).value, lastSyncedMs: signalOf(app.connection).value.lastSyncedMs,
    nowMs: now(), timeZone, fullSwipe, settled: reach === "live" || reach === "backoff" || reach === "unpaired", ready: (item) => !session.rowTextComing(item),
    stored: (id) => session.stored(id),
  });
  // The list keeps its extent where this drawing takes out trailing rows of what was (stable.ts, `trailed`; look/extent.ts).
  // A tail can leave before it is drawn as data-was. Do not replace a hold already made for John's own row; if no row
  // remains, release the room after drawing once the tools and any open filter panel's foot are out of view, so its
  // empty state is visible.
  const remaining = screen.sections.reduce((count, one) => count + one.rows.length, 0);
  empty.current = remaining === 0;
  if (!keeping.current && beforeRowsOfWhatWasLeave(list.current, screen.sections.reduce((count, one) => count + one.rows.filter((row) => row.type === "was").length, 0), stable.trailed, remaining)) keeping.current = true;
  // The rows' writes are told of the drawing in the drawing itself: the item
  // each row is drawn from, which a press is then made on, and, for the
  // list's stillness, which place each row stands at and which version it
  // shows, so that no drawing has a live control on a row that has just come
  // to its place or to a newer version. And the screen is drawn again once
  // the first wait that runs has had its time, by a timer that an earlier
  // end brings forward.
  //
  // The stillness is first told which items a write of John's own holds, on
  // its way or in the outbox: a drawing whose rows left for those alone is
  // his own doing, and the rows that close up under his pointer wait their
  // settle time and no longer (stream/stillness.ts, `marked`).
  writes.still.marked(new Set([...local.sending, ...local.queued]));
  writes.drew(screen, (id) => stable.nthOf(id));
  // And the session is told the order of what the list draws, which the pass
  // of an item's screen goes on through (J104; the session's `listed`): of a
  // list that has drawn, and as it was last drawn while the list gathers. It
  // is told as the drawing is committed, never in the drawing itself, and
  // only where the order is another than the one it holds (the
  // coordinator's rule of 2026-12-02: a drawing writes to nothing that a
  // drawing reads). `listed` is a plain member that no drawing reads: only
  // the model of an item's screen does, when it goes on.
  const places = stable.drawn ? stable.places : null;
  useLayoutEffect(() => {
    if (places !== null && !sameOrder(session.listed, places)) session.listed = places;
  });
  // And the stream's model is told which items' rows this drawing keeps off the list, a Positron row that waits for
  // its text (stable.ts, `keptOff`): the title, the badge and the sections' headers are counted without them, so that
  // each says what the list shows (J126; audit-53, Q4(a)). It is told as the drawing is committed, before the browser
  // paints it, by the same rule: the model sets its view only where the ids are others than it held, and the drawing
  // that follows is made before any paint, so that no frame shows a number that leads its row or lags it. A screen
  // that goes keeps nothing off: the numbers are the model's own again.
  const keptOff = stable.keptOff;
  useLayoutEffect(() => stream.keepsOff(keptOff));
  useLayoutEffect(() => () => stream.keepsOff(new Set<string>()), [stream]);
  // A row's write that begins or ends draws the screen again, as a wait that has had its time does.
  void signalOf(writes.busy).value;
  void settled.value;
  // Whether core says in the drawing that something waits. A drawing made in a wait's last moments draws its row
  // waiting, and by its effect, a frame later, nothing waits: it is drawn again at once (the look's settleIn), or the
  // row stood with its buttons held until something else drew the screen, seconds later (2026-12-04: a row that came
  // up as a row of what was left, whose time the sweep's drawing began anew after the timer of the drawing before was
  // set, so that the timer's own drawing came a few milliseconds early).
  const drawnWaiting = writes.still.waitsFor(now()) !== null || stable.waitsFor(now()) !== null;
  useEffect(() => {
    const waits = [writes.still.waitsFor(now()), stable.waitsFor(now())].filter((one): one is number => one !== null);
    const left = settleIn(drawnWaiting, waits.length === 0 ? null : Math.min(...waits));
    if (left === null) return;
    const due = now() + left, pending = settling.current;
    if (pending !== null && pending.due <= due) return;
    if (pending !== null) {
      window.clearTimeout(pending.timer);
      timers.current.delete(pending.timer);
    }
    const timer = window.setTimeout(() => {
      timers.current.delete(timer);
      settling.current = null;
      settled.value += 1;
    }, left);
    timers.current.add(timer);
    settling.current = { timer, due };
  });

  // The row of the item the detail shows, among the stream's rows.
  const shownId = shownTag === null ? null : stream.rows.find((item) => item.tag === shownTag)?.id ?? null;
  const selectedId = signalOf(selection.selected).value;
  // The one row that reads as selected.
  const marked = selectedRow(shownId, selectedId);
  // The page is told which row the keys act on, and that it is none once the screen has gone.
  const telling = useRef(onSelected);
  telling.current = onSelected;
  useEffect(() => {
    telling.current?.(selectedId);
  }, [selectedId]);
  useEffect(() => () => telling.current?.(null), []);
  // And whether the list reads clear, likewise: its line drawn.
  const clear = screen.clear !== null;
  const tellingClear = useRef(onClear);
  tellingClear.current = onClear;
  useEffect(() => {
    tellingClear.current?.(clear);
  }, [clear]);
  useEffect(() => () => tellingClear.current?.(false), []);
  const picked = picking.value;
  // Why Mark read cannot be pressed while Select is on: nothing is picked that the list still holds (the polish wave's audit 2, row 7).
  const unpicked = picked !== null && pickedBatch(picked, stream.rows) === null ? L.pickNotices : null;
  // What stands over the list in this drawing, as core's record says, asked
  // once the rows' writes are told of the drawing: a row's menu while its
  // row is drawn for the version it was opened on, and the filter and the
  // review, but a sheet while the root is covered. The record lets go here
  // of what stands no more, so that the drawing that covers the root draws
  // no sheet, which closes its dialog, and neither a sheet nor a menu opens
  // again by itself. An open and a shut draw the screen again.
  void signalOf(over.changes).value;
  const stood = over.drawn(hidden, layout);
  const menuId = stood.menu, filtering = stood.filter, reviewing = stood.review;

  // The selection follows its row: it is cleared once that row takes no
  // key, and when the row was drawn anew for another version.
  useEffect(() => {
    selection.follow(stable, openGroups.value, (id) => stable.nthOf(id));
  });

  // What stands over the list, by name. A panel of the list's own, the
  // filter's beside a detail or a row's menu, takes the focus as it opens,
  // the filter's on its first control and a row's menu on the item it marks
  // for it, the first that starts no write (RowMenu's menuFocus), and
  // is shut by a press anywhere but in it and on the control that opened it,
  // whose own press shuts it; a sheet is a modal dialog, which keeps the
  // focus and hears its scrim itself. Once nothing stands there, the control
  // that opened it has the focus again, where the shutting left the focus
  // nowhere (over.ts's focusGoesBack, of where the focus stands as this
  // reads it off the page, focusAtShut): this effect runs once the page is
  // painted, a frame after the shut, and a row that a key gave the focus in
  // that frame keeps it, as does a control that was pressed to shut a panel.
  const what = menuId !== null ? "menu:" + menuId : filtering ? (standsAsSheet("filter", layout) ? "sheet" : "panel") : reviewing ? "sheet" : null;
  // A row's menu is hung where it has room, before it is painted (RowMenu.tsx's placeRowMenu).
  useLayoutEffect(() => placeRowMenu(list.current), [what]);
  useEffect(() => {
    if (what === null) {
      // The control is brought into view only where a key shut the menu: after a pointer the focus moves nothing (over.ts's openerComesIntoView, of look/hand.ts's last hand).
      if (focusGoesBack(focusAtShut(document.activeElement, document.body))) opener.current?.focus({ preventScroll: !openerComesIntoView(lastHand()) });
      opener.current = null;
      return undefined;
    }
    if (what === "sheet") return undefined;
    list.current?.querySelector<HTMLElement>(what === "panel" ? ".menu button, .menu input, .menu select" : '.menu [data-focus="true"]')?.focus();
    const away = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Element) || target.closest(".menu") !== null || opener.current?.contains(target) === true) return;
      shut();
    };
    document.addEventListener("pointerdown", away, true);
    // A row's menu moves by its keys, and shuts when the focus leaves it (look/menuKeys.ts); the filter's panel is a form, and no menu.
    const unkeyed = menuKeys(what === "panel" ? null : list.current?.querySelector<HTMLElement>(".row > .menu") ?? null, () => opener.current, shut);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      unkeyed();
    };
  }, [what]);

  const draw = (row: ScreenRow): VNode => {
    switch (row.type) {
      case "item": {
        const stored = session.stored(row.itemId);
        // What the row offers without being opened, of the item it is drawn
        // from. What an item's row is handed is made in plain code
        // (Row.tsx's rowControls), its writes waiting where core's rows say so.
        const controls = rowControls(row, { writes, menuId, picked }, { onAct: act, onMenu: toggleMenu, onPick: pick });
        // A finger swipes it; a mouse and a pen have its buttons and its menu.
        return (
          <SwipeRow key={row.key} row={row} kind={stored?.kind ?? row.item.kind} since={stored?.since ?? row.item.since} selected={row.itemId === marked}
            arrived={row.itemId === arrived.value} timeZone={timeZone} onOpen={open} controls={controls} slot={swipes} onSwipeAnswer={swipeAnswer} />
        );
      }
      case "was": {
        // A row of what was: as it was last drawn, inert (Row.tsx's WasRow).
        const stored = session.stored(row.itemId);
        return <WasRow key={row.key} row={row} kind={stored?.kind ?? row.item.kind} since={stored?.since ?? row.item.since} timeZone={timeZone} picking={picked !== null} />;
      }
      case "group":
        return <Group key={row.key} group={row} onToggle={toggle}>{row.rows.map((inner) => draw(inner))}</Group>;
      case "review":
        return <ReviewRow key={row.key} row={row} onReview={review} />;
    }
  };

  // The tools of this drawing (core/stream/tools.ts): Filter while a filter is set, its form is open, or the list draws a row that the form has a
  // part for; Select while the list draws a notice's row, and for as long as he is in its mode. Their room is drawn always, so that no row moves
  // as one comes or goes, and none comes or goes under a pointer that rests on its place.
  const parts = filterParts(filterChoices(stream.unfiltered, stream.whole), view.filter);
  const tools = toolsShown.take(toolsWanted({ rows: drawsARow(screen.sections), notice: drawsANotice(screen.sections), filterSet: view.filter !== null,
    formOpen: filtering, formHasPart: formHasPart(parts), picking: picked !== null }), toolsPointer.value);

  return (
    <div class="stream" data-testid="stream" data-gathering={screen.gathering ? "true" : undefined} ref={list} onPointerDown={pressed} onPointerMove={seen} onPointerLeave={unaimedByLeaving} onContextMenu={menuAsked} onFocusIn={focusTaken}>
      <div class="stream-tools" data-testid="stream-tools" ref={toolsRoom} onPointerEnter={overTools} onPointerMove={overTools} onPointerLeave={offTools}>
        {tools.filter && <Button variants={["quiet"]} icon="filter" testid="filter-open" expanded={filtering} onClick={toggleFilter}>{L.filter}</Button>}
        {/* Filter's place, kept unseen before a Select that stands without it, so that Select stands where it stood. */}
        {tools.room && (
          <span class="btn btn--quiet stream-tool-room" aria-hidden="true" data-testid="filter-room">
            <Icon name="filter" />
            <span class="btn-label">{L.filter}</span>
          </span>
        )}
        {tools.select && <Button variants={["quiet"]} testid="stream-select" onClick={toggleSelect}>{picked === null ? L.select : L.done}</Button>}
        {picked !== null && (
          <Button variants={["primary"]} testid="select-read" describedBy={describedBy("select-read-reason", unpicked)}
            disabled={pickedBatch(picked, stream.rows) === null} busy={reading.value} onClick={() => void readPicked()}>
            {L.markReadAction}
          </Button>
        )}
        {/* Why Mark read cannot be pressed, on a line of the tools that is kept for as long as Select is on: a pick empties it and moves no row. */}
        {picked !== null && <ReasonRoom id="select-read-reason" reason={unpicked} testid="select-read-reason" />}
        {filtering && <FilterSheet layout={layout} parts={parts} filter={view.filter} onChange={filterTo} onDone={shut} />}
      </div>
      {screen.filterBar !== null && <FilterBar line={screen.filterBar} onClear={() => filterTo(null)} />}
      {/* One list for every section, each section's head a row of it over its rows: a row that a fresh open
          sorts into another section, as one under NEW into its own, is then moved, where under a list of its
          section's own it was taken away and made anew (the flicker probe of 2026-12-02). */}
      <ul class="stream-rows stream-list">
        {screen.sections.flatMap(({ section, header, rows }) => {
          // A section with no row has no header.
          if (rows.length === 0) return [];
          const parts = headerParts(header);
          return [
            <li class="run-head label" key={"head:" + section} data-section={section} data-testid={"section-" + section}>
              <h2>
                {parts.words}
                {parts.count !== null && <span class="run-head-count">{parts.count}</span>}
              </h2>
            </li>,
            ...rows.map((row) => draw(row)),
          ];
        })}
      </ul>
      {screen.gathering && <p class="empty" data-testid="stream-gathering">{L.gatheringList}</p>}
      {screen.clear !== null && <EndLine line={screen.clear} />}
      {/* The fleet at a glance, under that line, in one column: beside a detail it stands in the pane the Inbox cleared (App.tsx). */}
      {screen.clear !== null && layout === "one" && <FleetGlance session={session} now={now} timeZone={timeZone} />}
      {/* The room the list holds at its foot, of no height until a row he dealt with leaves a scrolled list (look/extent.ts). It has a key: a
          `div` without one takes the place of any other such among its siblings, and the room made anew would hold nothing. */}
      <div key="held" class="stream-held" />
      {reviewing && <ReviewSheet flow={session.flow} lines={local.reviewLines} onClose={shut} onLateClose={() => writes.still.cameUnasked(now())} />}
    </div>
  );
}
