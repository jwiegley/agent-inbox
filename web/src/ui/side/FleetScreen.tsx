// The Fleet's screen (S10.1, S11; the design, section 8): the dashboard's
// list, in the list's pane. Its own line under the frame's freshness line,
// the one line under that, the search, and the sections: Needs you, Stewards
// and conductors, Topics, and the sessions under their hosts as one table
// that sorts wherever a detail stands beside the list. What is drawn is
// core's, as one value (core/side/fleetScreen.ts); this file keeps what only
// a screen has, and tells the fleet's model what the screen sees:
//
// - that a view of the Fleet stands, for as long as it does: the model reads
//   the snapshot only while one is shown;
// - which sessions' rows are on screen, in the scroller's box, in the
//   table's order, and none while the list is not in front or the page may
//   not show text: the model asks hera for those rows' lines alone. Which
//   rows the observer watches, and which of them count, is core's record
//   (FleetRowsWatched), which this screen hands its rows and the observer's
//   word;
// - the selected row, which the keys act on (section 8): the page's one key
//   listener hands this screen the key map's actions while it is in front,
//   and what each comes to is core's to say (core/side/keys.ts). A row
//   whose control takes the focus takes the selection, so that the focus and
//   the selection are one cursor; and at each press the screen says whether
//   a row stands within the scroller's box, so that O, C and P, and Return
//   while no control has the focus, act on no row John cannot see (Return
//   on a focused control, a row's own among them, is that control's own
//   press, which nothing here judges), and how the search field stands, so
//   that Escape typed in it clears it, then leaves it, and never goes back;
// - where the page stands, so that a chat hera opens after a wait is pushed
//   only where John still is.
//
// The order, the words sought, the open stopped groups and the selection
// are the page's (FleetKept), handed in: this screen is drawn anew at each
// return to the Fleet, and they are there again. So is John's place: a list
// made anew, as at Back in one column, where a detail or a pane stood in the
// list's place, brings its selected row to the centre of the scroller, once,
// and a list that a purge emptied is put back where its scroller stood once
// the snapshot is read again, each as core says (FleetPlace). Every model
// and record here is keyed on the session's fleet, since another pairing's
// is another's.
//
// The list holds no control that starts a write, so its rows may move at
// every snapshot, sort and search: a row opens its screen by a push, the
// sort and the search change what is drawn, and a stopped group opens and
// closes. The list is drawn by a function of its props that calls no hook
// (FleetList), and the hooks are the screen's alone.
//
// The list stands inside its pane's one scroller, which is the frame's: the
// box rows are on screen in is that element's.
import type { RefObject, VNode } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef } from "preact/hooks";
import type { InboxApp } from "../../core/app/inboxApp";
import type { KeyAction } from "../../core/app/keyMap";
import { fullPane } from "../../core/app/layout";
import type { Layout } from "../../core/app/layout";
import { pushedOver } from "../../core/app/routes";
import type { HistoryState, Route } from "../../core/app/routes";
import type { InboxSession } from "../../core/app/session";
import { detailBeside, fleetScreen, keyChat, keyPane, ListTurn, rowToBringBack, sectionKey } from "../../core/side/fleetScreen";
import type { FleetKept, FleetScreenModel, FleetSection } from "../../core/side/fleetScreen";
import { detailTopOf, fleetKeyEffect, fleetSearch, keyHolder } from "../../core/side/keys";
import { openFleetChat, screenOf, sideScreenOf, stateFor } from "../../core/side/screens";
import { rowNamed, sameTarget } from "../../core/side/sections";
import type { FleetRowTarget, FleetSort } from "../../core/side/sections";
import { shownKey } from "../../core/side/shown";
import type { FleetShown } from "../../core/side/shown";
import { FleetRowsOnScreen, FleetRowsWatched } from "../../core/side/visible";
import { clearOfItsFoot, rowInView } from "../../core/stream/selection";
import type { JsonValue } from "../../core/wire/json";
import { signalOf } from "../cells";
import { fleetKey, takerOf } from "../keys";
import type { KeyTaker } from "../keys";
import { ConductorRow } from "./ConductorRow";
import { NOTHING_OVER, useShownNow } from "./DetailParts";
import { FleetHeader } from "./FleetHeader";
import type { FleetResume } from "./FleetHeader";
import { useSettled } from "../look/useSettled";
import { flag, SessionRow } from "./SessionRow";
import { SessionsTable } from "./SessionsTable";
import { TopicRow } from "./TopicRow";

// The Fleet itself, as the model is told a view of it stands.
const THE_FLEET: FleetShown = { type: "fleet" };

export interface FleetListProps {
  // The screen, as core made it.
  screen: FleetScreenModel;
  // Resume all, in the list's head.
  resume: FleetResume;
  // The words sought.
  query: string;
  // The selected row; null while none is.
  selected: FleetRowTarget | null;
  // The zone the ages' exact forms are read in.
  timeZone: string;
  // Where the screen finds the list's element once it is drawn.
  root?: RefObject<HTMLDivElement>;
  onQuery: (words: string) => void;
  onSort: (sort: FleetSort) => void;
  // Opens the stopped group of a host, or closes it.
  onToggleGroup: (host: string) => void;
  // Opens a row: its session's detail, its steward's or its topic.
  onOpen: (target: FleetRowTarget) => void;
  // The rows' open controls wait their settle time, the list's pane having
  // just turned between its two boxes (core's ListTurn): each but the
  // selected row's, which is the one his press opened or the one he stepped
  // back from, takes no press and says so (SessionRow's `settling`).
  settling?: boolean;
  // A control of the list took the focus: the screen's to read which row it stands in, if any.
  onFocusIn: (event: FocusEvent) => void;
}

// One of the list's sections that is no part of the sessions' table: its
// heading, which a script can give the focus, over a table of its rows.
function Section({ section, title, children }: { section: FleetSection; title: string; children: VNode[] }): VNode {
  return (
    <section data-testid="fleet-section" data-section={sectionKey(section)}>
      <h2 class="run-head label" data-testid="fleet-section-title" tabindex={-1}>{title}</h2>
      <table class="table fleet-table">
        <tbody>{children}</tbody>
      </table>
    </section>
  );
}

// The Fleet's list, drawn of core's one value: the head, then each section
// in core's order, the hosts' and the run as the one table of sessions after
// the others. Its root hears a focus that comes into the list, from any row's
// control. A function of its props, which calls no hook.
export function FleetList({ screen, resume, query, selected, timeZone, root, onQuery, onSort, onToggleGroup, onOpen, onFocusIn, settling = false }: FleetListProps): VNode {
  const hosts = screen.sections.flatMap((section) => (section.type === "host" || section.type === "run" ? [section] : []));
  return (
    <div class="fleet" data-testid="fleet" data-sort={screen.sort} data-old={flag(screen.old)} ref={root} onFocusIn={onFocusIn}>
      <FleetHeader header={screen.header} line={screen.line} resume={resume} query={query} onQuery={onQuery} />
      {screen.sections.map((section) => {
        switch (section.type) {
          case "needs":
            return (
              <Section key={section.type} section={section} title={section.title}>
                {section.rows.map((row) => (
                  <SessionRow key={row.id} row={row} selected={sameTarget({ type: "session", id: row.id }, selected)} timeZone={timeZone} onOpen={onOpen} settling={settling} />
                ))}
              </Section>
            );
          case "conductors":
            return (
              <Section key={section.type} section={section} title={section.title}>
                {section.rows.map(({ row, target }) => (
                  <ConductorRow key={row.id} row={row} target={target} selected={target !== null && sameTarget(target, selected)} onOpen={onOpen} settling={settling} />
                ))}
              </Section>
            );
          case "topics":
            return (
              <Section key={section.type} section={section} title={section.title}>
                {[
                  ...section.rows.map((row) => (
                    <TopicRow key={row.id} row={row} selected={sameTarget({ type: "topic", channel: row.id }, selected)} onOpen={onOpen} settling={settling} />
                  )),
                  ...(section.cut === null ? [] : [(
                    <tr key="cut">
                      <td>
                        <span class="row-mark" data-testid="topics-cut">{section.cut}</span>
                      </td>
                    </tr>
                  )]),
                ]}
              </Section>
            );
          // The hosts' sections and the run are the table's, below.
          case "host":
          case "run":
            return null;
        }
      })}
      {hosts.length > 0 && (
        <SessionsTable sections={hosts} sort={screen.sort} sortOffered={screen.sortOffered} selected={selected} timeZone={timeZone} onSort={onSort}
          onToggleGroup={onToggleGroup} onOpen={onOpen} settling={settling} />
      )}
    </div>
  );
}

export interface FleetScreenProps {
  // The app, of which the screen reads the sync's state, the connection and the gateway's health.
  app: InboxApp;
  // The session of the pairing in force, whose fleet this shows.
  session: InboxSession;
  // What the screen keeps between two drawings, the page's own for this pairing.
  kept: FleetKept;
  // What the entry in front holds, as it may be trusted: which side screen is on top.
  state: HistoryState;
  // Whether the list itself is in front: not under a side screen in the one column.
  front: boolean;
  layout: Layout;
  // The page's clock, in milliseconds since 1970.
  now: () => number;
  // The zone the screen shows its times in.
  timeZone: string;
  // Pushes a screen over the one shown: a new entry at the route's path, whose state is what may be kept of `state`.
  push: (route: Route, state: JsonValue) => void;
  // The way back from the screen on top.
  onBack: () => void;
  // Where the page's key listener finds the screen that takes the Fleet's
  // keys: this screen puts itself there while it stands.
  keys: { current: KeyTaker | null };
}

export function FleetScreen({ app, session, kept, state, front, layout, now, timeZone, push, onBack, keys }: FleetScreenProps): VNode {
  const fleet = session.fleet;
  const list = useRef<HTMLDivElement>(null);

  // A view of the Fleet stands while this screen does (C2.4).
  useEffect(() => {
    void fleet.show(THE_FLEET);
    return () => fleet.hide(THE_FLEET);
  }, [fleet]);

  // Each change of what the model holds draws the screen again, the clock's
  // move among them: the ages and the grey go on by the device's clock.
  void signalOf(fleet.state).value;
  const shows = signalOf(session.shows).value;
  const selected = signalOf(kept.selection.selected).value;
  const query = signalOf(kept.query).value;
  const screen = fleetScreen({
    fleet, state: signalOf(app.syncState).value.name, connection: signalOf(app.connection).value, health: signalOf(app.health).value,
    sort: signalOf(kept.sort).value, query, openGroups: signalOf(kept.openGroups).value, layout, nowMs: now(), timeZone,
    idle: !shows,
  });

  // The session rows on screen (C3.7's on-screen read): which rows stand in
  // the scroller's box, counted by row, since a session's row is another row
  // when it moves between sections; told in the table's order, and none
  // while the list is not in front or the page may not show text.
  const rows = useMemo(() => new FleetRowsOnScreen(), [fleet]);
  rows.order = screen.drawn;
  rows.shown = front;
  rows.windowShowsText = shows;
  const tell = (): void => {
    fleet.rowsShown(rows.told);
  };
  // The observer's callback tells with the latest drawing's values.
  const telling = useRef(tell);
  telling.current = tell;
  // The observer, and core's record of the rows it watches and of which it counts as on screen (FleetRowsWatched).
  const watching = useRef<{ observer: IntersectionObserver; rows: FleetRowsWatched<Element> } | null>(null);
  // A browser without the observer tells the model of no row.
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return undefined;
    const watched = new FleetRowsWatched<Element>(rows);
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) watched.crossed(entry.target, entry.isIntersecting);
      telling.current();
    }, { root: list.current?.closest(".scroll") ?? null });
    watching.current = { observer, rows: watched };
    return () => {
      observer.disconnect();
      watching.current = null;
    };
  }, [rows]);
  // A screen that goes has no row on screen.
  useEffect(() => () => {
    fleet.rowsShown([]);
  }, [fleet, kept]);
  // After each drawing core is handed the session rows now in the list, and
  // says which the observer is to watch from now and which no longer; a row
  // that went is on screen no longer. Then the model is told what stands, in
  // this drawing's order.
  useEffect(() => {
    const watch = watching.current;
    if (watch !== null && list.current !== null) {
      const drawn = new Map<Element, string>();
      for (const row of list.current.querySelectorAll("tr[data-session]")) {
        const id = row.getAttribute("data-session");
        if (id !== null) drawn.set(row, id);
      }
      const { watch: began, unwatch: ended } = watch.rows.drew(drawn);
      for (const row of began) watch.observer.observe(row);
      for (const row of ended) watch.observer.unobserve(row);
    }
    tell();
  });

  // The side screen the entry in front names, on top of the list or beside it.
  const side = sideScreenOf(state);
  // The selection follows its row: kept while the list draws it, while the
  // detail beside the list still shows what it selected, and while the list
  // is drawn of no snapshot, as after a purge; let go otherwise, so that no
  // key acts on a row John cannot see.
  useEffect(() => {
    kept.selection.follow(screen.keyRows, detailBeside(layout, side), screen.held);
  });

  // Where the page stands, as this screen was last drawn: what the entry in
  // front holds; and null once the screen has gone. A chat that hera opens
  // after a wait is pushed only where the page still stands where it was
  // asked for.
  const shownNow = useShownNow(state);

  // A row's open control: the row is selected, and its screen is pushed at
  // the Fleet's own path, the entry's state naming it by its identifier.
  const open = (target: FleetRowTarget): void => {
    kept.selection.select(target);
    const opened = screenOf(target);
    if (opened !== null) push({ name: "fleet" }, { ...stateFor(opened) });
  };

  // The rows of `target`, as they stand in the list: one, and two where the
  // list draws a session under two headings.
  const rowsOf = (target: FleetRowTarget): Element[] => {
    const key = shownKey(target);
    return [...(list.current?.querySelectorAll("tr[data-row]") ?? [])].filter((row) => row.getAttribute("data-row") === key);
  };
  // Whether a row of `target` is within the scroller's box, as the two stand
  // now, by the stream's own rule for a row John sees (rowInView): the box
  // less the room the scroller keeps at its foot, which under 700 is where
  // the undo strip is laid. A row that is not drawn, or one with no scroller
  // to stand in, is not seen.
  const seen = (target: FleetRowTarget): boolean => {
    const scroller = list.current?.closest(".scroll") ?? null;
    if (scroller === null) return false;
    const box = clearOfItsFoot(scroller.getBoundingClientRect(), parseFloat(getComputedStyle(scroller).paddingBottom));
    return rowsOf(target).some((row) => rowInView(row.getBoundingClientRect(), box));
  };
  // The list's pane changes its box when a screen comes beside it or goes
  // (core/app/layout.ts, `fullPane`), by John's own act alone. Core says
  // which row is then brought back into the scroller's box, the selected
  // one where it is no longer seen (rowToBringBack), and here it is brought
  // by the least scroll, before the browser paints.
  // And from that drawing the rows' open controls wait their settle time,
  // by the page's clock, which core keeps (ListTurn); the screen is drawn
  // once more when it is over.
  const alone = fullPane(layout, "fleet", side !== null) === "list";
  const turn = useMemo(() => new ListTurn(), []);
  const turned = turn.drew(alone, now());
  const settling = turn.left(now()) !== null;
  useSettled(() => turn.left(now()));
  // Resume all, in the list's head (J266): offered while there is one goal
  // to resume, since no row of the Fleet has a Resume of its own. A press
  // made as the pane turned was for what stood there before, as a row's is.
  void signalOf(session.says.said).value;
  void signalOf(session.says.all).value;
  const resume: FleetResume = {
    offered: session.resumable().length > 0, said: session.says.allWord(now()),
    onPress: () => {
      if (turn.left(now()) === null) session.resumeAll();
    },
  };
  useLayoutEffect(() => {
    const back = rowToBringBack(turned, kept.selection.selected.get(), seen);
    if (back !== null) rowsOf(back)[0]?.scrollIntoView({ block: "nearest" });
  });
  // The place John comes back to (section 8). This list was made anew, and
  // its scroller stands at its top: core is told so, and after each drawing
  // it says what becomes of the place the selected row is owed
  // (FleetPlace.step). The row is brought to the centre once, as the
  // stream's is, and its control takes the focus, without scrolling, only
  // where nothing on the page has it: the place is spent in core before the
  // row moves, so no later drawing pulls the scroller back.
  //
  // And the place a purge takes (W7's Task 26): the list, emptied of its
  // snapshot, falls to its scroller's top. The scroller tells core where it
  // stands at each scroll, with whether the latest drawing was of a
  // snapshot, which is noted in the drawing itself, before the emptied list
  // reaches the page: the scroll that the emptying causes is then told as
  // one of a list drawn of none, and core keeps the place from before it.
  // The drawing in which the snapshot is back puts the scroller there, once.
  //
  // The three are done before the browser paints, in this order: core is
  // told that the list was made, the scroller is listened to, and then the
  // place is taken. So the list drawn anew is first seen at his row, and no
  // frame shows it at its top; and the scroll that puts it there is heard,
  // as every later one is.
  useLayoutEffect(() => kept.place.made(), [kept]);
  const heldNow = useRef(screen.held);
  heldNow.current = screen.held;
  useLayoutEffect(() => {
    const scroller = list.current?.closest(".scroll") ?? null;
    if (scroller === null) return undefined;
    const scrolled = (): void => kept.place.scrolled(scroller.scrollTop, heldNow.current);
    scroller.addEventListener("scroll", scrolled, { passive: true });
    return () => scroller.removeEventListener("scroll", scrolled);
  }, [kept]);
  useLayoutEffect(() => {
    const active = document.activeElement;
    const step = kept.place.step({ selected: kept.selection.selected.get(), rows: screen.keyRows, held: screen.held, focusNowhere: active === null || active === document.body });
    if (step.type === "restore") {
      const scroller = list.current?.closest(".scroll") ?? null;
      if (scroller !== null) scroller.scrollTop = step.offset;
      return;
    }
    if (step.type !== "arrive") return;
    const [row] = rowsOf(step.target);
    if (step.focus) row?.querySelector("button")?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "center" });
  });

  // A row that takes the focus takes the selection (section 8), by Tab, by a
  // script or by a press as by J and K, so that the focus and the selection
  // are one cursor and a key acts from the row John is on. The search and
  // the sort heads stand in no row, and select nothing.
  const focusTaken = (event: FocusEvent): void => {
    const row = rowNamed(screen.keyRows, event.target instanceof Element ? event.target.closest("tr[data-row]")?.getAttribute("data-row") ?? null : null);
    if (row !== null) kept.selection.select(row);
  };

  // An action of the key map, while this screen is in front (section 8); it
  // says whether the key was taken. What the action comes to is core's to
  // say, by who holds the keys beside what is on top (fleetKeyEffect), and
  // which hand each effect goes to is plain code (fleetKey of ui/keys.ts): a
  // row selected, which then takes the focus and is brought into view, as
  // the selected row is first where a key would act on it out of John's
  // sight; a row opened, as its control opens it; the chat or the pane of
  // the session John reads, each only where core says there is one to open
  // (keyChat, keyPane); the way back; the strip's Undo. And Escape in the
  // search field, which is the field's: core is told whether the list's
  // search has the focus and whether it holds words, each read at the press,
  // and the hand clears the words the list keeps, or takes the focus out of
  // the field.
  const onKey = (action: KeyAction): boolean => {
    const top = detailTopOf(side);
    const field = list.current?.querySelector<HTMLInputElement>('input[type="search"]') ?? null;
    const effect = fleetKeyEffect(action, {
      holder: keyHolder("fleet", top, layout), top, rows: screen.keyRows, selected: kept.selection.selected.get(), pushed: pushedOver(state), seen,
      search: fleetSearch(field !== null && document.activeElement === field, kept.query.get()),
    });
    return fleetKey(effect, {
      select: (row) => {
        kept.selection.select(row);
        const [drawn] = rowsOf(row);
        drawn?.querySelector("button")?.focus();
        drawn?.scrollIntoView({ block: "nearest" });
      },
      open,
      chat: (of) => {
        const target = keyChat(fleet, of);
        if (target !== null) void openFleetChat(session, target, shownNow, push);
        return target !== null;
      },
      pane: (of) => {
        const pane = keyPane(fleet, of);
        if (pane !== null) push({ name: "fleet" }, { ...stateFor({ type: "pane", sessionId: pane.sessionId }) });
        return pane !== null;
      },
      back: onBack,
      search: (clear) => {
        if (clear) kept.query.set("");
        else field?.blur();
      },
      undo: () => void session.flow.undo(),
    });
  };
  // The page's key listener finds this screen for as long as it stands, and
  // always its latest drawing's handlers. No answer is armed on the Fleet.
  const taking = useRef({ onKey });
  taking.current = { onKey };
  useEffect(() => {
    const taker = takerOf(NOTHING_OVER, { armed: () => false, act: (action) => taking.current.onKey(action) });
    keys.current = taker;
    return () => {
      if (keys.current === taker) keys.current = null;
    };
  }, [keys]);

  return (
    <FleetList screen={screen} resume={resume} query={query} selected={selected} timeZone={timeZone} root={list}
      onQuery={(words) => kept.query.set(words)} onSort={(sort) => kept.sort.set(sort)} onToggleGroup={(host) => kept.toggleGroup(host)} settling={settling} onOpen={open} onFocusIn={focusTaken} />
  );
}
