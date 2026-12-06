// The History's screen (S5.4; the design, section 8): every item that left
// the stream, newest first and grouped by day, each with hera's reason; the
// search of hera; Recently Answered; the day's line; and the
// reconciliation's footer. It stands in the list's pane, under the root's
// heading, which is the frame's. What is drawn is core's, as one value
// (core/history/screen.ts) of the model's view (core/history/model.ts); this
// file keeps what only a screen has, and tells the model what the screen
// sees:
//
// - that the History is shown, for as long as it is: the model reads hera's
//   pages when a showing is due, and lets the search and its words go when
//   the screen does, unless the screen went because it pushed the screen now
//   in front itself, an item's or a chat's (John's decision J53): then the
//   model is told where this screen stood, the selected row's id and the
//   scroller's offset, and keeps the search, its results and its words
//   beside that place, in memory alone. The screen made anew at John's
//   return takes the place once: the row is selected again, and the
//   scroller put where it was once the rows are drawn. The words are the
//   model's the whole time, and the field shows them as it shows any;
// - the words John types into the search, which go to the model and nowhere
//   else: the field's value is the model's own text, and no path, title,
//   state of the browser's history or attribute ever takes it;
// - the page after those shown, asked for by its button and when that
//   button comes into view;
// - the selected row, which the keys act on (section 8): the page's one key
//   listener hands this screen the key map's actions while it is in front,
//   and what each comes to is core's to say (historyKeyEffect). A row whose
//   control takes the focus takes the selection, so that the focus and the
//   selection are one cursor;
// - the pointers, the timer and the clock that the rows' stillness needs
//   (HistoryWrites): where a pointer is seen over the list, and one more
//   drawing when a wait has had its time. The history's rows come and go at
//   every change, and each holds controls that start a write;
// - the question asked before `D-n undo`, which is core's record
//   (UndoAsked): the screen opens it, draws it while that record says so,
//   and makes the undo only on the item the record hands it. It goes under
//   the root's cover and at every purge.
//
// A write a row starts, Mark unread, Chat's opening of a chat and `D-n
// undo`, is made on the item as its row was drawn, and only where the
// list's stillness takes the press. Mark unread and the undo go through the
// model, held with their line and their Undo on the strip as every write
// is; Chat is core's one function (openHistoryChat). A row's own control
// opens its item by its tag, which the item's screen resolves and draws as
// the item stands: the screen reads no item itself.
//
// The list is drawn by a function of its props that calls no hook
// (HistoryList), and the hooks are the screen's alone. Every record here is
// keyed on the session, since another pairing's history is another's. The
// list stands inside its pane's one scroller, which is the frame's.
import type { ComponentChildren, RefObject, VNode } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { KeyAction } from "../../core/app/keyMap";
import type { Layout } from "../../core/app/layout";
import type { Route } from "../../core/app/routes";
import type { InboxSession } from "../../core/app/session";
import { decisionDays, quietLog } from "../../core/history/decisions";
import type { DecisionDay } from "../../core/history/decisions";
import { HistorySelection, HistoryWrites, UndoAsked, historyKeyEffect, historyScreen, openHistoryChat } from "../../core/history/screen";
import type { HistoryRowAction, HistoryScreenModel } from "../../core/history/screen";
import * as L from "../../core/lines";
import { detailTopOf, keyHolder } from "../../core/side/keys";
import type { RowPress } from "../../core/stream/stillness";
import type { JsonValue } from "../../core/wire/json";
import { signalOf } from "../cells";
import { historyKey, takerOf } from "../keys";
import type { KeyTaker } from "../keys";
import { Button } from "../look/Button";
import type { Busy } from "../look/Button";
import { Time } from "../look/Time";
import { useSettled } from "../look/useSettled";
import { flag } from "../side/SessionRow";
import { DecisionLog } from "./DecisionLog";
import { HistoryRow } from "./HistoryRow";
import { UndoConfirm } from "./UndoConfirm";

export interface HistoryListProps {
  // The screen, as core made it.
  screen: HistoryScreenModel;
  // The id of the item whose row is selected; null while none is.
  selected: string | null;
  // The zone a day's exact form is read in.
  timeZone: string;
  // Whether the write controls of the row of an item wait, and for what, as core says (Button.tsx, `Busy`).
  waits: (itemId: string) => Busy;
  // Where the screen finds the list's element once it is drawn, and the place of the control for the page after.
  root?: RefObject<HTMLDivElement>;
  more?: RefObject<HTMLDivElement>;
  // The question asked before `D-n undo`, which the screen draws and the list places as its last; nothing while none is asked.
  question?: ComponentChildren;
  // The text in the search field changed.
  onTyped: (text: string) => void;
  // Recently Answered is turned on, or off.
  onRecent: (on: boolean) => void;
  // The decision log's days where the log is shown in the rows' place (J172); null while Read's own rows are.
  decisions?: DecisionDay[] | null;
  // The decision log is turned on, or off.
  onLog?: (on: boolean) => void;
  // The page after those shown is asked for.
  onMore: () => void;
  // A row's own control: its item's screen is opened.
  onOpen: (itemId: string) => void;
  // An action of a row, how the press came, and the button pressed.
  onAct: (itemId: string, action: HistoryRowAction, press: RowPress, opener: EventTarget | null) => void;
  // A pointer seen over the list, moving or coming down.
  onPointer: (event: PointerEvent) => void;
  // A control of the list took the focus: the screen's to read which row it stands in, if any.
  onFocusIn: (event: FocusEvent) => void;
}

// The History's list, drawn of core's one value, in the order the rows'
// places are counted in: the search and Recently Answered first, which never
// move; the day's line; the status, in the page from the start, with the
// model's line and what a search says before its rows; each day as a section
// under its heading, a date that stands alone and so the look's time; why a
// later page of a search did not come; the control for the page after; and
// the footer. Its root hears a pointer over the rows and a focus that comes
// into the list. A function of its props, which calls no hook.
//
// The search's field: The browser is told to keep, complete and check nothing of
// the words (W5's fix wave, X16): they are the model's and the signed
// request's query and nowhere else, and without `autocomplete="off"` an
// engine may save a field's value with the entry it keeps for a tab's
// restore, which no purge of the page reaches. This rests on the engines'
// rule that a control whose autocomplete is off is left out of the saved
// form state. It is measured for Playwright's headless Chromium alone (the
// parity pass's Task 37, `noFieldsWordsAreKeptByTheBrowser` of
// e2e/parity.spec.ts): a word typed into the field stood in no file of the
// browser's own. What a desktop Chrome or a phone's browser keeps for its
// tab restore is John's to see (his row JD.11 of README.md).
export function HistoryList({ screen, selected, timeZone, waits, root, more, question, decisions = null, onTyped, onRecent, onLog, onMore, onOpen, onAct, onPointer, onFocusIn }: HistoryListProps): VNode {
  return (
    <div class="history" data-testid="history" data-searching={flag(screen.searching)} ref={root} onPointerDown={onPointer} onPointerMove={onPointer} onFocusIn={onFocusIn}>
      <div class="history-tools">
        <input type="search" class="field" data-testid="history-search" aria-label={L.search} placeholder={L.search} autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck={false} value={screen.typed}
          onInput={(event) => onTyped(event.currentTarget.value)} />
        <div class="seg">
          <Button testid="history-recent" pressed={screen.recent} onClick={() => onRecent(!screen.recent)}>{L.recentlyAnswered}</Button>
          {onLog !== undefined && <Button testid="history-log" pressed={decisions !== null} onClick={() => onLog(decisions === null)}>{L.decisionLog}</Button>}
        </div>
      </div>
      {screen.today !== null && <p class="history-line row-mark" data-testid="history-today">{screen.today}</p>}
      <div class="history-status" role="status">
        {screen.line !== null && <p class="quote" data-tone="attention" data-testid="history-line">{screen.line}</p>}
        {screen.progress !== null && <p class="empty" aria-busy="true" data-testid="history-progress">{screen.progress}</p>}
        {screen.searchLine !== null && <p class="quote" data-tone="attention" data-testid="history-search-line">{screen.searchLine}</p>}
        {screen.unreadable !== null && <p class="history-line row-mark" data-testid="history-unreadable">{screen.unreadable}</p>}
        {screen.nothing !== null && <p class="empty" data-testid="history-nothing">{screen.nothing}</p>}
      </div>
      {decisions !== null && <DecisionLog days={decisions} timeZone={timeZone} quiet={quietLog(screen)} />}
      {decisions === null && screen.days.map((day) => (
        <section key={day.startMs} data-testid="history-day">
          <h2 class="run-head label" data-testid="history-day-title">
            <Time at={day.at} text={day.title} timeZone={timeZone} />
          </h2>
          <ul class="history-rows">
            {day.rows.map((row) => (
              <HistoryRow key={row.id} row={row} selected={row.id === selected} busy={waits(row.id)} onOpen={onOpen} onAct={onAct} />
            ))}
          </ul>
        </section>
      ))}
      {screen.pageLine !== null && <p class="quote" data-tone="attention" role="status" data-testid="history-page-line">{screen.pageLine}</p>}
      {screen.more && (
        <div class="history-more" ref={more}>
          <Button testid="history-more" busy={screen.loading} onClick={onMore}>{L.more}</Button>
        </div>
      )}
      {screen.footer !== null && <p class="history-line row-mark" data-testid="history-footer">{screen.footer}</p>}
      {question}
    </div>
  );
}

export interface HistoryScreenProps {
  // The session of the pairing in force, whose history this shows.
  session: InboxSession;
  layout: Layout;
  // Whether the page is hidden, and the root covered (the addendum, 4.15): no sheet stands over the list meanwhile.
  hidden: boolean;
  // The page's clock, in milliseconds since 1970.
  now: () => number;
  // The zone the screen shows its days in.
  timeZone: string;
  // Pushes a screen over the one shown: a new entry at the route's path, whose state is what may be kept of `state`.
  push: (route: Route, state: JsonValue) => void;
  // Where the page's key listener finds the screen that takes the History's
  // keys: this screen puts itself there while it stands.
  keys: { current: KeyTaker | null };
}

// Whether the decision log was last shown in the rows' place: the page's own, for as long as it stands, so that Read is found as he left it.
const kept = { log: false };

export function HistoryScreen({ session, layout, hidden, now, timeZone, push: pushRoute, keys }: HistoryScreenProps): VNode {
  const history = session.history;
  const [log, setLog] = useState(kept.log);
  const list = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLDivElement>(null);

  // The rows' writes with their stillness, the selected row, and the
  // question asked before `D-n undo`. A session's own, as the history is.
  const writes = useMemo(() => new HistoryWrites(now, (error) => session.fault(error)), [session, now]);
  const selection = useMemo(() => new HistorySelection(), [session]);
  const undo = useMemo(() => new UndoAsked<HTMLElement>(session.purges, now, (error) => session.fault(error)), [session, now]);
  useEffect(() => () => undo.gone(), [undo]);

  // The one way this screen pushes a screen over itself, a row's item or the
  // chat a row opens: it notes first that this screen is the one pushing,
  // and then calls the router's function. The note is what tells a History
  // that goes under a screen of its own from one John left by the
  // navigation, a key or a link (J53). The note is never unmade: the screen
  // that pushed goes, and the one John returns to is made anew.
  const pushing = useRef(false);
  const push = (route: Route, state: JsonValue): void => { pushing.current = true; pushRoute(route, state); };

  // The History is shown while this screen stands: the model reads the pages
  // when a showing is due. When the screen goes, the model lets the search
  // and its words go with it, unless this screen pushed the one that came in
  // front: then it is told the place, the selected row's id and the offset
  // of the list's scroller, which is the frame's, and keeps the search
  // beside it. The scroller is read here, while the list still stands in it.
  //
  // The model is told as the screen's first drawing is committed, before the
  // browser paints it: the read it then begins says at once that pages are
  // on their way, and the first painted list is drawn knowing so, with no
  // footer where the rows will come to stand (core's historyScreen; John's
  // word of 2026-12-02: things jump around when an update comes).
  useLayoutEffect(() => {
    void history.show();
    return () => history.hide(pushing.current ? { selected: selection.selected.get(), offset: list.current?.closest(".scroll")?.scrollTop ?? 0 } : undefined);
  }, [history]);

  // Whether this screen still stands, which is whether the History is in
  // front: nothing lies over it on its own route. A chat that hera opens
  // after a wait is pushed only while it does.
  const stands = useRef(true);
  useEffect(() => {
    stands.current = true;
    return () => {
      stands.current = false;
    };
  }, []);
  const inFront = (): boolean => stands.current;

  // Each change of the model's view draws the screen again. The rows' writes
  // are told of the drawing in the drawing itself: the item each row is
  // drawn from, which a press is then made on, and where each row stands,
  // so that no drawing has a live control on a row that has just come to its
  // place. And the question is asked of core's record once the rows are
  // told, under the cover too, where it is let go of.
  const view = signalOf(history.view).value;
  // The screen is made anew of each view the model sets, and of no drawing between two of them; and when the page may show text no longer, or again:
  // emptied by the purge, the list says that the page is idle, on the model's line's place (core's historyScreen).
  const idle = !signalOf(session.shows).value;
  // The rows are drawn from the session's copies with their text, where it holds any: a work session's row then says its title.
  const copies = signalOf(session.rowCopies).value;
  const screen = useMemo(() => historyScreen(view, now(), timeZone, idle, copies), [view, now, timeZone, idle, copies]);
  // The decision log, in the rows' place while it is on (J172): of the same view, so of the same pages and the same search. Recently Answered
  // lists none of hera's approvals, so the two are never on together: each turns the other off.
  const decisions = useMemo(() => (log ? decisionDays(view, now(), timeZone, copies) : null), [log, view, now, timeZone, copies]);
  const showLog = (on: boolean): void => {
    kept.log = on;
    setLog(on);
    if (on && view.recent) history.setRecent(false);
  };
  writes.drew(view);
  // Under the decision log no row is drawn, whatever the view holds: the rows that come as he turns the log off wait their settle time from that
  // press (the rows' `drewNone`). Until 2026-12-06 they were told of as drawn all the while, and took a press in the drawing that brought them.
  if (log) writes.drewNone();
  // A row's write that begins or ends draws the screen again, as an open or a close of the question does.
  void signalOf(writes.busy).value;
  void signalOf(undo.changes).value;
  const asked = undo.drawn(hidden);
  const selected = signalOf(selection.selected).value;

  // The screen is drawn again once the first wait that runs has had its
  // time, a row's or the question's: each drawing sets the timer anew (the look's one hook).
  useSettled(() => {
    const lefts = [writes.waitsFor(), undo.waitsFor()].filter((left): left is number => left !== null);
    return lefts.length === 0 ? null : Math.min(...lefts);
  });

  // The place the model kept while a screen pushed from the History was in
  // front is taken once, as this screen is made: its row is the selected one
  // again, and its offset is owed to the scroller, which is put there after
  // the first drawing that holds rows and never again. Both are done before
  // the browser paints, so the list is not seen at its top first.
  const owed = useRef<number | null>(null);
  useLayoutEffect(() => {
    const place = history.takePlace();
    if (place === null) return;
    selection.select(place.selected);
    owed.current = place.offset;
  }, [history, selection]);
  useLayoutEffect(() => {
    if (owed.current === null || screen.ids.length === 0) return;
    const scroller = list.current?.closest(".scroll") ?? null;
    if (scroller !== null) scroller.scrollTop = owed.current;
    owed.current = null;
  });

  // The selection follows its row: let go once the list draws it no more, a
  // row that came with a place among them.
  useEffect(() => {
    selection.follow(screen.ids);
  });

  // The page after those shown is asked for when its control comes into
  // view, in the scroller's box. A browser without the observer leaves it
  // to the button.
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return undefined;
    const place = more.current;
    if (place === null) return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void history.more();
    }, { root: place.closest(".scroll") });
    observer.observe(place);
    return () => observer.disconnect();
  }, [history, screen.more]);

  // A pointer seen over the list, moving or coming down: the rows' writes
  // are told over which row, where, and what kind of pointer it is, by which
  // core knows that the pointer has really come to a row since the row came
  // to its place.
  const pointer = (event: PointerEvent): void => {
    const id = event.target instanceof Element ? event.target.closest("li[data-item]")?.getAttribute("data-item") ?? null : null;
    writes.pointer(id, { x: event.clientX, y: event.clientY, type: event.pointerType, down: event.type === "pointerdown" });
  };

  // A row that takes the focus takes the selection (section 8), by Tab or by
  // a press as by J and K. The search and Recently Answered stand in no row,
  // and select nothing.
  const focusTaken = (event: FocusEvent): void => {
    const id = event.target instanceof Element ? event.target.closest("li[data-item]")?.getAttribute("data-item") ?? null : null;
    if (id !== null) selection.select(id);
  };

  // A row's own control: the row is selected, and its item's screen is
  // pushed at its tag's path, with its id in the entry's state and nothing
  // else. The item is the one the row was drawn from.
  const open = (id: string): void => {
    selection.select(id);
    const item = writes.rows.item(id);
    if (item !== null) push({ name: "item", tag: item.tag }, { v: 1, item_id: item.id });
  };

  // An action of a row. Each starts a write, and is made only where core's
  // record takes the press, on the item as the row was drawn: Mark unread
  // through the model; Chat by core's one function, which pushes the chat
  // only while this screen still stands; and `D-n undo` asks first.
  const act = (id: string, action: HistoryRowAction, press: RowPress, opener: EventTarget | null): void => {
    switch (action.action.type) {
      case "markUnread":
        writes.run(id, press, (item) => history.markUnread(item));
        return;
      case "chat":
        writes.run(id, press, (item) => openHistoryChat(session, item, inFront, push));
        return;
      case "undoDecision": {
        const item = writes.taken(id, press);
        if (item !== null) undo.ask(item, opener instanceof HTMLElement ? opener : null);
        return;
      }
    }
  };

  // John confirmed the undo: it is made on the item core's record hands
  // over, which is none while the question's act waits, and the row's
  // controls wait until hera has answered.
  const confirmUndo = (): void => {
    const item = undo.confirm();
    if (item !== null) writes.during(item.id, () => history.undoDecision(item));
  };

  // The row of the item `id`, as it stands in the list.
  const rowOf = (id: string): Element | undefined => [...(list.current?.querySelectorAll("li[data-item]") ?? [])].find((one) => one.getAttribute("data-item") === id);

  // An action of the key map, while this screen is in front (section 8); it
  // says whether the key was taken. What the action comes to is core's to
  // say, with whether the question stands and whether the search field has
  // the focus, each read at the press; which hand each effect goes to is
  // plain code (historyKey of ui/keys.ts): a row selected, which then takes
  // the focus and is brought into view; a row opened, as its control opens
  // it; the strip's Undo; the question cancelled; the search emptied and
  // left; and the focus put in the search. Escape with nothing to close and
  // the focus outside the search comes to nothing and is not taken: the
  // History is a root, and has no way out of its own.
  const onKey = (action: KeyAction): boolean => {
    const field = list.current?.querySelector<HTMLInputElement>('input[type="search"]') ?? null;
    const effect = historyKeyEffect(action, { holder: keyHolder("history", detailTopOf("history", null, null), layout), rows: screen.ids,
      selected: selection.selected.get(), asked: undo.covers(), searchFocused: field !== null && document.activeElement === field });
    // While the decision log stands in the rows' place no row is drawn: a key that would select or open one is not taken.
    if (log && effect !== null && (effect.type === "select" || effect.type === "open")) return false;
    return historyKey(effect, {
      select: (id) => {
        selection.select(id);
        const row = rowOf(id);
        row?.querySelector("button")?.focus();
        row?.scrollIntoView({ block: "nearest" });
      },
      open,
      undo: () => void session.flow.undo(),
      cancel: () => void undo.cancel(),
      leaveSearch: () => {
        history.typed("");
        field?.blur();
      },
      search: () => {
        field?.focus();
        return field !== null;
      },
    });
  };
  // The page's key listener finds this screen for as long as it stands, and
  // always its latest drawing's handlers. Whether the question stands over
  // the list, under which only Escape reaches it, the taker reads off core's
  // record at each press (takerOf). No answer is armed on the History.
  const taking = useRef({ onKey });
  taking.current = { onKey };
  useEffect(() => {
    const taker = takerOf(undo, { armed: () => false, act: (action) => taking.current.onKey(action) });
    keys.current = taker;
    return () => {
      if (keys.current === taker) keys.current = null;
    };
  }, [keys, undo]);

  return (
    <HistoryList screen={screen} selected={selected} timeZone={timeZone} waits={(id) => (writes.settles(id) ? "settling" : writes.waits(id))} root={list} more={more}
      question={asked !== null && <UndoConfirm asked={asked} onUndo={confirmUndo} onCancel={() => void undo.cancel()} />}
      decisions={decisions} onLog={showLog}
      onTyped={(text) => history.typed(text)} onRecent={(on) => { if (on) showLog(false); history.setRecent(on); }} onMore={() => void history.more()} onOpen={open} onAct={act}
      onPointer={pointer} onFocusIn={focusTaken} />
  );
}
