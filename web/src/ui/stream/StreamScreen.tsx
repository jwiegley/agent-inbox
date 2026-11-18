// The stream's screen (S5; the design, section 8; the look-and-feel
// addendum, 4.3 and 6): the two runs under their headers, each row with its
// marks, an unreachable host's group, the outbox's review row, the arrivals'
// pill, and the line of a stream with nothing left. What is drawn is core's,
// as one value (stream/screen.ts); this file keeps what only a screen has,
// and tells the session what the screen sees:
//
// - one DrawnStream, so that nothing moves under a finger (stream/drawn.ts):
//   it is told of each change of the model's rows, and a row it keeps reads
//   its reason for 2 s, fades, and goes;
// - which unreachable hosts' groups John has opened, each shut at first;
// - the holding of arrivals (S5.7): while a pointer is down on the list, and
//   while the list is scrolled away from its top; the pill shows what waits,
//   and a press on it shows them at the top;
// - which rows are on screen, whose Positron text the session then fetches;
// - the row a link brought the page to, centred once and ringed for 4 s. The
//   once is the page's (LinkArrival), since this screen is drawn anew at each
//   return to the Inbox: the screen reads the page's value and says when the
//   arrival is made;
// - the stream's own controls (S5.5, S5.6, S9.5; C3.3): the filter, with its
//   bar while one is on; what each row offers without being opened, its own
//   buttons and its menu; the review of the answers not sent; and Select,
//   which marks the notices picked read together; and, on touch, the swipe
//   on a row (SwipeRow.tsx), whose answer is the session's swipe answer;
// - the selected row, which the keys act on (section 8): the page's one key
//   listener hands this screen the key map's actions while it is in front.
//   A row that takes the focus takes the selection, and the screen reads off
//   the page, at each press, which row holds the focus and whether the
//   selected row is within the scroller's box: a key writes only there
//   (stream/selection.ts);
// - the list's stillness (stream/stillness.ts): which place each row is
//   drawn at is noted in the drawing itself, and for a settle time after a
//   row came to its place its controls that start a write are drawn waiting
//   and a press on one starts none, so that a second press where a row stood
//   answers no other. The screen is drawn again when a wait has had its time.
//   It is told, too, where a pointer is seen over the list: one of a row's
//   own buttons takes a pointer's click only once the pointer has really
//   moved over that row at its place. And a row drawn anew for a version of
//   its item with another digest waits longer, for every way to a write, a
//   key among them: its open menu is shut in that same drawing, and the key
//   selection is dropped.
//
// An answer from a row is made on the version of the row as it is drawn (7.6
// item 4): the items the list's rows were last drawn from are kept, and the
// screen's own copies make the version from that item at the tap, so that
// what is sent is the digest of the words John saw in the row, whatever the
// session holds by then. The list draws each row from its newest version,
// anew when that changed (stream/drawn.ts), so no version is kept from one
// tap to the next.
//
// The list stands inside its pane's one scroller, which is the frame's: the
// scroll it listens to, and the box rows are on screen in, are that element's.
import { useSignal } from "@preact/signals";
import type { VNode } from "preact";
import { useEffect, useMemo, useRef } from "preact/hooks";
import type { InboxApp } from "../../core/app/inboxApp";
import type { KeyAction } from "../../core/app/keyMap";
import type { Layout } from "../../core/app/layout";
import type { Route } from "../../core/app/routes";
import type { InboxSession } from "../../core/app/session";
import type { WriteOp } from "../../core/item/answerFlow";
import { paneSession } from "../../core/item/canAct";
import { ItemCopies } from "../../core/item/copies";
import type { Shown } from "../../core/item/copies";
import * as L from "../../core/lines";
import type { AnswerPath } from "../../core/net/endpoints";
import { mergeDisplay } from "../../core/positron/merge";
import { filterChoices } from "../../core/stream/choices";
import { DrawnStream, KEPT_FOR_MS } from "../../core/stream/drawn";
import type { Run } from "../../core/stream/local";
import { rowId } from "../../core/stream/model";
import type { StreamView } from "../../core/stream/model";
import { rowActions } from "../../core/stream/rowActions";
import type { RowAction } from "../../core/stream/rowActions";
import { ARRIVED_FOR_MS, headerParts, rowOfTag, streamScreen } from "../../core/stream/screen";
import type { LinkArrival, ScreenRow } from "../../core/stream/screen";
import { rowInView, selectedRow, StreamSelection } from "../../core/stream/selection";
import { menuStands, placesOf, RowStillness } from "../../core/stream/stillness";
import type { OpenMenu, RowPress } from "../../core/stream/stillness";
import type { Item } from "../../core/wire/item";
import type { JsonValue } from "../../core/wire/json";
import { copyText } from "../../ports";
import { signalOf } from "../cells";
import type { KeyTaker } from "../keys";
import { Button } from "../look/Button";
import { EndLine } from "./EndLine";
import { FilterBar } from "./FilterBar";
import { FilterSheet } from "./FilterSheet";
import { Group } from "./Group";
import { Pill } from "./Pill";
import { ReviewRow } from "./ReviewRow";
import { ReviewSheet } from "./ReviewSheet";
import { Row } from "./Row";
import type { RowControls } from "./Row";
import { SwipeRow } from "./SwipeRow";
import type { SwipeSlot } from "./SwipeRow";

// How often the rows' ages are read again. An age is in whole minutes at its finest.
const AGE_TICK_MS = 10_000;

// How long a kept row is given to fade once it has read its reason for its
// time, before it goes: S5.7's 300 ms, within which the sheet's own
// transition ends.
const FADE_MS = 300;

const RUNS: readonly Run[] = ["blocking", "rest"];

// The most notices one batch marks read (C3.3).
const BATCH_MOST = 200;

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
  // The page's clock, in milliseconds since 1970.
  now: () => number;
  // The zone the screen shows its times in.
  timeZone: string;
  // Pushes a screen over the one shown: a new entry at the route's path, whose state is what may be kept of `state`.
  push: (route: Route, state: JsonValue) => void;
  // The layout: in one column the filter is a sheet, and beside a detail a panel under its button.
  layout: Layout;
  // Where the page's key listener finds the screen that takes the stream's
  // keys: this screen puts itself there while it stands.
  keys: { current: KeyTaker | null };
}

export function StreamScreen({ app, session, shownTag, link, now, timeZone, push, layout, keys }: StreamScreenProps): VNode {
  const stream = session.stream;
  // What this screen draws of the model's rows. A session's own: another pairing's stream is another's.
  const drawn = useMemo(() => new DrawnStream(), [session]);
  const list = useRef<HTMLDivElement>(null);
  // The pointers that are down on the list.
  const fingers = useRef(new Set<number>());
  // The timers that run: a kept row's two, and the ring's.
  const timers = useRef(new Set<number>());
  // The view the drawn stream was last told of, and which drawn stream that was.
  const taken = useRef<{ drawn: DrawnStream; view: StreamView } | null>(null);
  // The rows on screen: the observer, and the item each watched element is a row of.
  const watching = useRef<{ observer: IntersectionObserver; ids: Map<Element, string> } | null>(null);
  const openGroups = useSignal<ReadonlySet<string>>(new Set<string>());
  const holding = useSignal(false);
  // The kept rows that fade, by item id: only a kept row reads it, so that an
  // item that came back meanwhile is drawn whole. Each change of it draws the
  // screen again, a kept row's going among them.
  const fading = useSignal<ReadonlySet<string>>(new Set<string>());
  const arrived = useSignal<string | null>(null);
  const at = useSignal(now());
  // The row the keys act on. A session's own, as the rows are.
  const selection = useMemo(() => new StreamSelection(), [session]);
  // What makes the version an answer from a row is made on.
  const copies = useMemo(() => new ItemCopies(), [session]);
  // The items the list's rows were last drawn from, by id, and those of them
  // whose rows stand in an unreachable host's group.
  const asDrawn = useRef<{ items: ReadonlyMap<string, Item>; grouped: ReadonlySet<string> }>({ items: new Map(), grouped: new Set() });
  // What stands over the list: the filter, the review, and the menu of a
  // row, which is the menu of the version of the row it was opened on.
  const filterOpen = useSignal(false);
  const reviewOpen = useSignal(false);
  const menuOf = useSignal<OpenMenu | null>(null);
  // The notices picked to be marked read together; null while Select is off.
  const picking = useSignal<ReadonlySet<string> | null>(null);
  // The items a write of whose row is under way, whose controls wait.
  const busy = useSignal<ReadonlySet<string>>(new Set<string>());
  // Since when each row has stood at its place, by which its controls that start a write wait. A session's own, as the rows are.
  const still = useMemo(() => new RowStillness(), [session]);
  // Moves on each time a wait may have had its time, which draws the screen again; and the timer that moves it, with when it is due.
  const settled = useSignal(0);
  const settling = useRef<{ timer: number; due: number } | null>(null);
  // The control that opened what stands over the list, which takes the focus back when that closes.
  const opener = useRef<HTMLElement | null>(null);
  // The one swipe of the list: its rows share it, so that one finger swipes one row at a time.
  const swipes = useMemo<SwipeSlot>(() => ({ held: null }), [session]);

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

  // The ids of the items whose rows are kept now.
  const keptIds = (): string[] => RUNS.flatMap((run) => drawn.rows(run, [])).flatMap((row) => (row.content.type === "departing" ? [row.content.item.id] : []));

  // Each change of the model's rows is told to the drawn stream once, before
  // the rows are drawn from it, so that the two are in step. The rows it
  // begins to keep read their reasons for KEPT_FOR_MS, then fade, and their
  // tickets expire once the fade has had its time.
  const view = signalOf(stream.view).value;
  if (taken.current?.drawn !== drawn || taken.current.view !== view) {
    taken.current = { drawn, view };
    const before = keptIds();
    const tickets = drawn.update(stream, fingers.current.size > 0, (id) => session.stored(id));
    if (tickets.length > 0) {
      const fresh = keptIds().filter((id) => !before.includes(id));
      later(() => {
        fading.value = new Set([...fading.value, ...fresh]);
      }, KEPT_FOR_MS);
      later(() => {
        for (const ticket of tickets) drawn.expire(ticket, fingers.current.size > 0);
        fading.value = new Set([...fading.value].filter((id) => !fresh.includes(id)));
      }, KEPT_FOR_MS + FADE_MS);
    }
  }

  // The list holds its arrivals for `holder` or lets them go, and says whether it holds any.
  const hold = (on: boolean, holder: "touch" | "scroll"): void => {
    stream.setHolding(on, holder);
    holding.value = stream.isHolding;
  };

  // A pointer seen over the list, moving or coming down: the list's
  // stillness is told over which row and where, by which it knows that the
  // pointer has really moved over a row since the row came to its place.
  const seen = (event: PointerEvent): void => {
    const id = event.target instanceof Element ? event.target.closest("li[data-item]")?.getAttribute("data-item") ?? null : null;
    still.pointer(id, event.clientX, event.clientY);
  };

  // A pointer down on the list holds the arrivals until it is lifted or
  // cancelled, wherever that happens; and a screen that goes holds nothing.
  // It is a touch of the list, by which the filter's idle time is counted.
  const pressed = (event: PointerEvent): void => {
    fingers.current.add(event.pointerId);
    stream.touched(now());
    hold(true, "touch");
    seen(event);
  };
  useEffect(() => {
    const down = fingers.current;
    const lifted = (event: PointerEvent): void => {
      if (!down.delete(event.pointerId) || down.size > 0) return;
      hold(false, "touch");
    };
    window.addEventListener("pointerup", lifted);
    window.addEventListener("pointercancel", lifted);
    return () => {
      window.removeEventListener("pointerup", lifted);
      window.removeEventListener("pointercancel", lifted);
      down.clear();
      stream.setHolding(false, "touch");
      stream.setHolding(false, "scroll");
    };
  }, [stream]);

  // The list holds its arrivals while its scroller is away from its top.
  useEffect(() => {
    const scroller = list.current?.closest(".scroll") ?? null;
    if (scroller === null) return undefined;
    const scrolled = (): void => hold(scroller.scrollTop > 0, "scroll");
    scroller.addEventListener("scroll", scrolled, { passive: true });
    scrolled();
    return () => scroller.removeEventListener("scroll", scrolled);
  }, [stream]);

  // The pill: the held arrivals show, and the list goes to its top, where they are.
  const showHeld = (): void => {
    stream.releaseHeld();
    list.current?.closest(".scroll")?.scrollTo({ top: 0 });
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

  // The row a link brought the page to (the addendum, section 6), once its
  // item's row is among those shown: the group that holds it is opened first,
  // which draws the screen again; then the row is scrolled to the centre,
  // once, and ringed for 4 s. The tag is read off the page's value at each
  // drawing, and the arrival is said to be made before the row moves, so that
  // no drawing after this one, and no screen drawn after this one has gone,
  // centres or rings it again.
  useEffect(() => {
    const tag = link.tag;
    if (tag === null || list.current === null) return;
    const found = rowOfTag(view, tag);
    if (found === null) return;
    if (found.group !== null && !openGroups.value.has(found.group)) {
      openGroups.value = new Set([...openGroups.value, found.group]);
      return;
    }
    const row = [...list.current.querySelectorAll("li[data-item]")].find((one) => one.getAttribute("data-item") === found.itemId);
    if (row === undefined) return;
    link.made();
    row.scrollIntoView({ block: "center" });
    arrived.value = found.itemId;
    later(() => {
      arrived.value = null;
    }, ARRIVED_FOR_MS);
  });

  // A row's open control: the item is marked opened, on this device alone,
  // and its screen is pushed, at its tag's path, with its id in the entry's state.
  const open = (itemId: string): void => {
    void session.markOpened(itemId);
    const tag = session.stored(itemId)?.tag;
    if (tag !== undefined) push({ name: "item", tag }, { v: 1, item_id: itemId });
  };

  // The menu that is open is its row's: one whose row is not drawn is none,
  // and neither is one whose row has been drawn anew for another version
  // since it was opened (stream/stillness.ts), which the drawing itself says.
  const menuNow = (): string | null => {
    const menu = menuOf.value;
    return menu !== null && asDrawn.current.items.has(menu.id) && menuStands(menu, still.movesOf(menu.id)) ? menu.id : null;
  };
  // Whether anything stands over the list.
  const covered = (): boolean => filterOpen.value || reviewOpen.value || menuNow() !== null;
  // Shuts what stands over the list. The control that opened it takes the focus back once it has gone.
  const shut = (): void => {
    filterOpen.value = false;
    reviewOpen.value = false;
    menuOf.value = null;
  };

  const toggle = (key: string): void => {
    const next = new Set(openGroups.value);
    if (!next.delete(key)) next.add(key);
    openGroups.value = next;
  };

  // The filter's button opens it, and shuts it.
  const toggleFilter = (event: MouseEvent): void => {
    if (filterOpen.value) return shut();
    shut();
    opener.current = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    filterOpen.value = true;
  };

  // A row's More, or the context menu on it, opens the row's menu, and shuts the one that is open.
  const toggleMenu = (itemId: string, by: EventTarget | null): void => {
    if (menuNow() === itemId) return shut();
    shut();
    opener.current = by instanceof HTMLElement ? by : null;
    menuOf.value = { id: itemId, moves: drawn.digestMovesOf(itemId) };
  };

  const review = (): void => {
    shut();
    // The sheet is a modal dialog, which gives the focus back by itself.
    opener.current = null;
    reviewOpen.value = true;
  };

  // The version of the row of the item `id`, as the row is drawn (7.6 item
  // 4): the item its row was last drawn from, shown by the screen's own
  // copies. The list draws each row from its newest version, so a version
  // kept at an earlier tap is let go first, and never stands for the row.
  const shownOf = (id: string): Shown<Item> | null => {
    const item = asDrawn.current.items.get(id);
    if (item === undefined) return null;
    copies.keepOnly([]);
    return copies.show(item);
  };

  // A write the row of `itemId` starts: the row's controls wait from the
  // press, before anything is asked of the flow, until the write has its answer.
  const during = async (itemId: string, write: () => Promise<unknown>): Promise<void> => {
    busy.value = new Set([...busy.value, itemId]);
    try {
      await write();
    } finally {
      busy.value = new Set([...busy.value].filter((id) => id !== itemId));
    }
  };

  // Whether `press` on the row of the item `itemId` may start a write now:
  // the list's stillness says (stream/stillness.ts). Every write a row
  // starts asks it first, at the press, whatever the drawing shows.
  const takes = (itemId: string, press: RowPress): boolean => still.takes(itemId, press, now());

  // An answer from the row, by its button, its menu or a key, on the version drawn.
  const answer = (itemId: string, key: string, press: RowPress): void => {
    if (!takes(itemId, press)) return;
    const shown = shownOf(itemId);
    const path: AnswerPath = press.by === "key" ? "keyboard" : "screen";
    if (shown !== null) void during(itemId, () => session.flow.answer(shown, key, null, path));
  };

  // An answer by a swipe on the row (S5.6), on the version drawn: by a full
  // swipe, or by a tap on a button a swipe left, whose click's count is
  // `clicks`. It is the session's swipe answer: a held write by the path
  // `swipe`, which the session logs, as full or not, for the rule that turns
  // the full swipe off.
  const swipeAnswer = (itemId: string, key: string, full: boolean, clicks: number): void => {
    if (!takes(itemId, { by: "swipe", clicks })) return;
    const shown = shownOf(itemId);
    if (shown !== null) void during(itemId, () => session.swipeAnswer(shown, key, full));
  };

  // Mark read, and Not a question, on the version drawn.
  const write = (itemId: string, op: WriteOp, press: RowPress): void => {
    if (!takes(itemId, press)) return;
    const shown = shownOf(itemId);
    if (shown !== null) void during(itemId, () => session.flow.write(op, shown));
  };

  // Chat, where it types nothing (S6.9): hera opens the chat, and the chat's
  // item is pushed. A refusal's line is this screen's to show, for 2 s, and
  // so is the line of a chat whose path cannot be had while hera is not heard.
  const chat = async (itemId: string): Promise<void> => {
    const item = asDrawn.current.items.get(itemId);
    if (item === undefined) return;
    const opened = await session.flow.openChat(item);
    if (opened.type === "refused") return session.line.set(opened.line);
    const tag = await session.tagOf(opened.chatId);
    if (tag === null) return session.line.set(L.offlineThatItemOpens);
    push({ name: "item", tag }, { v: 1, item_id: opened.chatId });
  };

  // Open pane: the pane of the session that asks the item, pushed over it.
  const openPane = (itemId: string): void => {
    const item = asDrawn.current.items.get(itemId);
    const sessionId = item === undefined ? null : paneSession(item);
    if (item !== undefined && sessionId !== null) push({ name: "item", tag: item.tag }, { v: 1, item_id: itemId, session_id: sessionId, view: "pane" });
  };

  // An action of a row, by one of its buttons, by its menu, which then
  // shuts, or by a button a swipe left. One that starts a write is taken only
  // where the list's stillness takes `press`; opening the row, its pane and
  // Copy id start none, and are never held.
  const act = (itemId: string, action: RowAction, press: RowPress): void => {
    shut();
    switch (action.type) {
      case "answer": return answer(itemId, action.key, press);
      case "more":
      case "open": return open(itemId);
      case "read": return write(itemId, { type: "read" }, press);
      case "notAQuestion": return write(itemId, { type: "noise" }, press);
      case "chat": return takes(itemId, press) ? void during(itemId, () => chat(itemId)) : undefined;
      case "openPane": return openPane(itemId);
      case "copyId": return void copyText(itemId);
      // A chat's Done for now is the chat's own screen's, and no control here offers it.
      case "doneForNow": return;
    }
  };

  // Select: notices are picked, each by its row's checkbox, and marked read
  // together under one hold and one Undo (C3.3). The pick goes with the
  // write, and so does Select.
  const toggleSelect = (): void => {
    picking.value = picking.value === null ? new Set<string>() : null;
  };
  const pick = (itemId: string, on: boolean): void => {
    const next = new Set(picking.value ?? []);
    if (on) next.add(itemId);
    else next.delete(itemId);
    picking.value = next;
  };
  // The notices picked that the stream still holds, in its order: a batch's 200 at most.
  const pickedIds = (): string[] => {
    const picked = picking.value;
    if (picked === null) return [];
    return stream.rows.filter((item) => item.kind === "notice" && picked.has(item.id)).map((item) => item.id).slice(0, BATCH_MOST);
  };
  const readPicked = (): void => {
    const ids = pickedIds();
    if (ids.length === 0) return;
    picking.value = null;
    void session.flow.write({ type: "readBatch", ids }, null);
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
  // Whether the row of the item `itemId` is within the scroller's box, as the two stand now. A row that is not drawn, or one with no scroller to stand in, is not.
  const inView = (itemId: string): boolean => {
    const row = rowOf(itemId)?.getBoundingClientRect(), box = list.current?.closest(".scroll")?.getBoundingClientRect();
    return row !== undefined && box !== undefined && rowInView(row, box);
  };
  // A row that takes the focus takes the selection (section 8), by Tab or by
  // a press as by J and K, so that the focus and the selection are one
  // cursor: a key acts on the row John is on.
  const focusTaken = (event: FocusEvent): void => {
    const id = event.target instanceof Element ? event.target.closest("li[data-item]")?.getAttribute("data-item") ?? null : null;
    if (id !== null) selection.focused(id, stream, openGroups.value);
  };

  // An action of the key map, while this screen is in front (section 8); it
  // says whether the key was taken. Escape shuts what stands over the list,
  // and then ends Select. Every other is the selection's to judge: an answer
  // goes by the keyboard's path, on the version of the row as it is drawn. A
  // key that writes is given only while the focus is inside the selected row
  // and that row is within the scroller's box; otherwise the selection makes
  // it a `select`, which gives that row the focus and brings it into view.
  const onKey = (action: KeyAction): boolean => {
    stream.touched(now());
    if (action.type === "escape") {
      if (!covered() && picking.value === null) return false;
      if (covered()) shut();
      else picking.value = null;
      return true;
    }
    const effect = selection.effect(action, {
      model: stream, openGroups: openGroups.value, item: (id) => asDrawn.current.items.get(id) ?? null, local: session.local.get(),
      unreachable: (id) => asDrawn.current.grouped.has(id), changed: (id) => still.changed(id, now()), focused: focusedRow, inView,
    });
    if (effect === null) return false;
    switch (effect.type) {
      case "select":
        selection.selected.set(effect.id);
        if (effect.id !== null) focusRow(effect.id);
        return true;
      case "open":
        open(effect.id);
        return true;
      case "answer":
        answer(effect.id, effect.key, { by: "key" });
        return true;
      case "read":
        write(effect.id, { type: "read" }, { by: "key" });
        return true;
      case "undo":
        void session.flow.undo();
        return true;
    }
  };
  // The page's key listener finds this screen for as long as it stands, and
  // always its latest drawing's handlers.
  const taking = useRef({ covered, onKey });
  taking.current = { covered, onKey };
  useEffect(() => {
    const taker: KeyTaker = { sheetOpen: () => taking.current.covered(), armed: () => false, act: (action) => taking.current.onKey(action) };
    keys.current = taker;
    return () => {
      if (keys.current === taker) keys.current = null;
    };
  }, [keys]);

  const local = signalOf(session.local).value;
  const rowCopies = signalOf(session.rowCopies).value;
  const fullSwipe = signalOf(session.fullSwipe).value;
  const screen = streamScreen({
    view, drawn, local, rowCopies, openGroups: openGroups.value,
    synced: signalOf(session.synced).value, lastSyncedMs: signalOf(app.connection).value.lastSyncedMs, nowMs: at.value, timeZone,
  });
  // The items this drawing's rows are drawn from, as streamScreen presents
  // them: each of the view's, with its Positron copy where that is the
  // newer. A group that is shut draws no row of its items.
  const items = new Map<string, Item>(), grouped = new Set<string>();
  for (const row of [...view.blocking, ...view.rest]) {
    if (row.type === "notSent" || (row.type === "unreachable" && !openGroups.value.has(rowId(row)))) continue;
    for (const item of row.type === "item" ? [row.item] : row.items) {
      items.set(item.id, mergeDisplay(item, rowCopies.get(item.id) ?? null));
      if (row.type === "unreachable") grouped.add(item.id);
    }
  }
  asDrawn.current = { items, grouped };
  // The list's stillness is told in the drawing itself which place each row
  // stands at, so that no drawing has a live control on a row that has just
  // come to its place; and the screen is drawn again once the first wait
  // that runs has had its time, by a timer that an earlier end brings forward.
  const drawnAt = now();
  still.note(placesOf(screen, (id) => drawn.digestMovesOf(id)), drawnAt);
  void settled.value;
  useEffect(() => {
    const left = still.waitsFor(now());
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
  const menuId = menuNow();
  const picked = picking.value;
  const filtering = filterOpen.value;
  const reviewing = reviewOpen.value;

  // The selection follows its row: it is cleared once that row takes no
  // key, and when the row was drawn anew for another version. And a menu
  // that stands no more, its row drawn for another version than it was
  // opened on, is shut for good.
  useEffect(() => {
    selection.follow(stream, openGroups.value, (id) => drawn.digestMovesOf(id));
    const menu = menuOf.value;
    if (menu !== null && !menuStands(menu, still.movesOf(menu.id))) menuOf.value = null;
  });

  // What stands over the list, by name. A panel of the list's own, the
  // filter's beside a detail or a row's menu, takes the focus as it opens,
  // the filter's on its first control and a row's menu on the item it marks
  // for it, the first that starts no write (RowMenu's menuFocus), and
  // is shut by a press anywhere but in it and on the control that opened it,
  // whose own press shuts it; a sheet is a modal dialog, which keeps the
  // focus and hears its scrim itself. Once nothing stands there, the control
  // that opened it has the focus again.
  const over = menuId !== null ? "menu:" + menuId : filtering ? (layout === "one" ? "sheet" : "panel") : reviewing ? "sheet" : null;
  useEffect(() => {
    if (over === null) {
      opener.current?.focus();
      opener.current = null;
      return undefined;
    }
    if (over === "sheet") return undefined;
    list.current?.querySelector<HTMLElement>(over === "panel" ? ".menu button, .menu input, .menu select" : '.menu [data-focus="true"]')?.focus();
    const away = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Element) || target.closest(".menu") !== null || opener.current?.contains(target) === true) return;
      shut();
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [over]);

  const draw = (row: ScreenRow, run: Run, inGroup: boolean): VNode => {
    switch (row.type) {
      case "item":
      case "departing": {
        const stored = session.stored(row.itemId);
        // What the row offers without being opened: of a row kept after its item left, nothing.
        const item = row.type === "item" ? items.get(row.itemId) : undefined;
        const controls: RowControls | undefined = item === undefined ? undefined : {
          actions: rowActions(item, local, fullSwipe, inGroup), menuOpen: row.itemId === menuId, busy: busy.value.has(row.itemId) || still.waiting(row.itemId, drawnAt),
          picked: picked !== null && item.kind === "notice" ? picked.has(row.itemId) : null, onAct: act, onMenu: toggleMenu, onPick: pick,
        };
        const isFading = row.type === "departing" && fading.value.has(row.itemId);
        // A row that offers nothing, as one kept after its item left, is a plain row: nothing swipes it.
        if (controls === undefined) return <Row key={row.key} row={row} run={run} kind={stored?.kind ?? null} since={stored?.since ?? null}
          selected={row.itemId === marked} arrived={row.itemId === arrived.value} fading={isFading} timeZone={timeZone} onOpen={open} />;
        // Any other is one a finger swipes; a mouse and a pen have its buttons and its menu.
        return (
          <SwipeRow key={row.key} row={row} run={run} kind={stored?.kind ?? null} since={stored?.since ?? null} selected={row.itemId === marked}
            arrived={row.itemId === arrived.value} fading={isFading} timeZone={timeZone} onOpen={open} controls={controls} slot={swipes} onSwipeAnswer={swipeAnswer} />
        );
      }
      case "group":
        return <Group key={row.key} group={row} onToggle={toggle}>{row.rows.map((inner) => draw(inner, run, true))}</Group>;
      case "review":
        return <ReviewRow key={row.key} row={row} onReview={review} />;
    }
  };

  return (
    <div class="stream" data-testid="stream" data-holding={holding.value ? "true" : undefined} ref={list} onPointerDown={pressed} onPointerMove={seen} onFocusIn={focusTaken}>
      <Pill line={screen.pill} onShow={showHeld} />
      <div class="stream-tools">
        <Button variants={["quiet"]} icon="filter" testid="filter-open" expanded={filtering} onClick={toggleFilter}>{L.filter}</Button>
        <Button variants={["quiet"]} testid="stream-select" onClick={toggleSelect}>{picked === null ? L.select : L.done}</Button>
        {picked !== null && <Button variants={["primary"]} testid="select-read" disabled={pickedIds().length === 0} onClick={readPicked}>{L.markReadAction}</Button>}
        {filtering && <FilterSheet layout={layout} choices={filterChoices(stream.unfiltered)} filter={view.filter} onChange={(filter) => stream.setFilter(filter)} onDone={shut} />}
      </div>
      {screen.filterBar !== null && <FilterBar line={screen.filterBar} onClear={() => stream.setFilter(null)} />}
      {screen.runs.map(({ run, header, rows }) => {
        // A run with no row has no header.
        if (rows.length === 0) return null;
        const parts = headerParts(header);
        return (
          <section class="stream-run" key={run}>
            <h2 class="run-head label" data-run={run} data-testid={"run-" + run}>
              {parts.words}
              {parts.count !== null && <span class="run-head-count">{parts.count}</span>}
            </h2>
            <ul class="stream-rows">{rows.map((row) => draw(row, run, false))}</ul>
          </section>
        );
      })}
      {screen.clear !== null && <EndLine line={screen.clear} />}
      {reviewing && <ReviewSheet flow={session.flow} lines={local.reviewLines} onClose={shut} />}
    </div>
  );
}
