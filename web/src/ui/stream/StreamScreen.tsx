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
//   arrival is made.
//
// The list stands inside its pane's one scroller, which is the frame's: the
// scroll it listens to, and the box rows are on screen in, are that element's.
import { useSignal } from "@preact/signals";
import type { VNode } from "preact";
import { useEffect, useMemo, useRef } from "preact/hooks";
import type { InboxApp } from "../../core/app/inboxApp";
import type { Route } from "../../core/app/routes";
import type { InboxSession } from "../../core/app/session";
import { DrawnStream, KEPT_FOR_MS } from "../../core/stream/drawn";
import type { Run } from "../../core/stream/local";
import type { StreamView } from "../../core/stream/model";
import { ARRIVED_FOR_MS, headerParts, rowOfTag, streamScreen } from "../../core/stream/screen";
import type { LinkArrival, ScreenRow } from "../../core/stream/screen";
import type { JsonValue } from "../../core/wire/json";
import { signalOf } from "../cells";
import { EndLine } from "./EndLine";
import { Group } from "./Group";
import { Pill } from "./Pill";
import { ReviewRow } from "./ReviewRow";
import { Row } from "./Row";

// How often the rows' ages are read again. An age is in whole minutes at its finest.
const AGE_TICK_MS = 10_000;

// How long a kept row is given to fade once it has read its reason for its
// time, before it goes: S5.7's 300 ms, within which the sheet's own
// transition ends.
const FADE_MS = 300;

const RUNS: readonly Run[] = ["blocking", "rest"];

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
}

export function StreamScreen({ app, session, shownTag, link, now, timeZone, push }: StreamScreenProps): VNode {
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

  // A pointer down on the list holds the arrivals until it is lifted or
  // cancelled, wherever that happens; and a screen that goes holds nothing.
  const pressed = (event: PointerEvent): void => {
    fingers.current.add(event.pointerId);
    hold(true, "touch");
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

  const toggle = (key: string): void => {
    const next = new Set(openGroups.value);
    if (!next.delete(key)) next.add(key);
    openGroups.value = next;
  };

  const screen = streamScreen({
    view, drawn, local: signalOf(session.local).value, rowCopies: signalOf(session.rowCopies).value, openGroups: openGroups.value,
    synced: signalOf(session.synced).value, lastSyncedMs: signalOf(app.connection).value.lastSyncedMs, nowMs: at.value, timeZone,
  });
  // The row of the item the detail shows, among the stream's rows.
  const shownId = shownTag === null ? null : stream.rows.find((item) => item.tag === shownTag)?.id ?? null;

  const draw = (row: ScreenRow, run: Run): VNode => {
    switch (row.type) {
      case "item":
      case "departing": {
        const stored = session.stored(row.itemId);
        return (
          <Row key={row.key} row={row} run={run} kind={stored?.kind ?? null} since={stored?.since ?? null} selected={row.itemId === shownId}
            arrived={row.itemId === arrived.value} fading={row.type === "departing" && fading.value.has(row.itemId)} timeZone={timeZone} onOpen={open} />
        );
      }
      case "group":
        return <Group key={row.key} group={row} onToggle={toggle}>{row.rows.map((inner) => draw(inner, run))}</Group>;
      case "review":
        return <ReviewRow key={row.key} row={row} />;
    }
  };

  return (
    <div class="stream" data-testid="stream" data-holding={holding.value ? "true" : undefined} ref={list} onPointerDown={pressed}>
      <Pill line={screen.pill} onShow={showHeld} />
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
            <ul class="stream-rows">{rows.map((row) => draw(row, run))}</ul>
          </section>
        );
      })}
      {screen.clear !== null && <EndLine line={screen.clear} />}
    </div>
  );
}
