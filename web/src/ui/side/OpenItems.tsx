// A detail's open items, drawn as panels and answered in place (S10.5,
// S10.6; the design, 7.6 and section 8): a session's open items and a
// steward's open questions, each on the item screen's own panel
// (ui/item/Panel.tsx), in a card, in the page's flow. Of the native
// OpenQuestionsView what is a detail's; what differs is said here.
//
// Which items are panels, the version of each on screen, the bar each draws,
// what a tap answers and whether a control waits are core's
// (core/side/panels.ts, over the list a chat's pinned questions share,
// core/chat/questions.ts). This file is the two things only a screen has:
//
// - `useOpenItems`, which holds for one detail's screen its one list of
//   panels, the record of the sheet that stands over the detail, and the one
//   write of a panel's that is under way; each a session's own detail's, and
//   closed with the screen. It tells the list what the fleet's model lists
//   for the detail at each change of the model, and brings the list into
//   step with the session after each change of the stream, of the device's
//   marks and of the connection, when the size of type changes, when the page
//   may show Positron text again, and once a minute for the ages; and at a
//   purge it has the list forget its Positron text (C1.6). In each drawing it
//   tells the list what stands over the panels before it reads them, so that
//   a move above them holds their controls;
// - `OpenItems`, the drawing: under its heading, each panel in a card, the
//   item's title over it as a link to the item's own screen, which on a
//   detail that stands over that very item is the way back to it, and the
//   panel with the bar core made for a detail. It is a function of its props and
//   keeps nothing; every press is handed to the screen, which wires each to
//   core.
//
// What a panel offers here (John's J60, 2026-11-24: the answering controls):
// the options' labelled buttons, More options past four, Show new version, a
// notice's Next, which marks it read, Reply, the text sheet's or a steward's
// letter sheet's, and the Pane of the session that asks the item. No key
// answers a panel, so no option is ever armed, and no Context button is
// offered. A steward's More and Drop, Not a question and every Chat, a held
// one and No, then chat among them, are the item's own screen's, which the
// title opens: the bar draws no control for any of them. The sheet that
// stands over the detail is the one a chat draws over its pinned questions
// (QuestionSheet of ui/chat/PinnedQuestions.tsx).
import type { VNode } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef } from "preact/hooks";
import type { InboxApp } from "../../core/app/inboxApp";
import { routePath } from "../../core/app/routes";
import type { HistoryState, Route } from "../../core/app/routes";
import type { InboxSession } from "../../core/app/session";
import { BottomWrites } from "../../core/chat/bottom";
import { ChatOver } from "../../core/chat/over";
import type { OpenChatSheet } from "../../core/chat/over";
import type { TypeSize } from "../../core/item/answerBar";
import { paneSession } from "../../core/item/canAct";
import { ConditionSheet as Condition, TextSheet } from "../../core/item/sheets";
import { openItemsOf } from "../../core/side/detailScreens";
import { DetailPanels } from "../../core/side/panels";
import type { DetailPanel } from "../../core/side/panels";
import { openPanelItem, stateFor } from "../../core/side/screens";
import { shownKey } from "../../core/side/shown";
import type { FleetShown } from "../../core/side/shown";
import { navigationTitle } from "../../core/stream/row";
import type { JsonValue } from "../../core/wire/json";
import { signalOf } from "../cells";
import { QuestionSheet } from "../chat/PinnedQuestions";
import type { BarActions } from "../item/AnswerBar";
import { Panel } from "../item/Panel";
import { waitDrawn } from "../keys";
import { flag } from "./SessionRow";

// How often the ages on the panels are read again: an age is in whole minutes at its finest.
const AGE_TICK_MS = 60_000;

// A press that does nothing: the hand of a control no panel of a detail draws.
const NOTHING = (): void => undefined;

// The control a press was made on.
function pressed(event: MouseEvent): HTMLElement | null {
  return event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
}

// The sheet open over the detail as core's record holds it (chat/over.ts),
// whose opener is an element of the page; and of those the two that have a
// Send, a text sheet and a steward's letter sheet.
type OpenSheet = OpenChatSheet<HTMLElement>;
type OpenText = Extract<OpenSheet, { kind: "reply" | "no-then-chat" }>;
type OpenLetters = Extract<OpenSheet, { kind: "condition" }>;

// What the panels are made of, and what they follow.
export interface OpenItemsSource {
  // The app, of which the list reads the connection alone: whether hera is heard.
  app: InboxApp;
  // The session of the pairing in force.
  session: InboxSession;
  // The detail whose open items these are: a session's or a steward's.
  what: FleetShown;
  // The key of what stands over the panels in this drawing (aboveOpenItems of core/side/detailScreens.ts).
  above: string;
  // What the entry in front holds: this detail's own state.
  state: HistoryState;
  // Whether the page is hidden, and the root covered.
  hidden: boolean;
  // The page's clock, in milliseconds since 1970.
  now: () => number;
  // The zone the panels show their times in.
  timeZone: string;
  // The size of type the page is read at, which the panels are laid out for.
  size: TypeSize;
  // Where the page stands, by the name of what is on top; null once the screen has gone.
  shownNow: () => string | null;
  // Pushes the screen of another route: an item's own.
  push: (route: Route, state: JsonValue) => void;
  // Pushes a screen over the detail, at the path the page stands at.
  over: (state: JsonValue) => void;
  // The tag of the item the detail stands over; null where it stands over none (itemUnder of core/side/screens.ts).
  under: string | null;
  // The detail's own way back: what the title of the panel of that very item is.
  back: () => void;
}

// What the controls of a detail's panels do, each the screen's.
export interface PanelHands {
  // A tap on the option `key` of the item `id`.
  answer: (id: string, key: string) => void;
  // The one button of a bar that says the item `id` changed.
  showNewVersion: (id: string) => void;
  // Next on the notice `id`: it is marked read.
  markRead: (id: string) => void;
  // Reply on `panel`, given its press: it may open a sheet.
  reply: (panel: DetailPanel, event: MouseEvent) => void;
  // More options on `panel`, given its press: the sheet of every option.
  moreOptions: (panel: DetailPanel, event: MouseEvent) => void;
  // Opens the pane of the session `sessionId`, which asks an item, over the detail.
  pane: (sessionId: string) => void;
  // A press on the title of the item `id`, which opens the item's own screen.
  open: (id: string, event: MouseEvent) => void;
}

// What a detail's screen has of its open items in one drawing.
export interface OpenItemsHeld {
  // The list, whose clock every write control of the detail waits by, and by which a steward's Digest is written.
  panels: DetailPanels;
  // The panels, as the list shows them.
  shown: readonly DetailPanel[];
  // Whether the detail's controls that start a write wait: what they stand under moved a moment ago.
  waits: boolean;
  // A write of a panel's own, or one begun through `run`, is under way.
  busy: boolean;
  // Begins a write of the detail's own, unless another is under way.
  run: (write: () => Promise<unknown>) => void;
  hands: PanelHands;
  // The sheet that stands over the detail in this drawing, drawn; null for none.
  sheet: VNode | null;
  // What stands over the detail, as the page's key listener asks at a press.
  over: { covers: () => boolean };
  // Escape: closes the sheet that is open, and says whether one was.
  shut: () => boolean;
  // A sheet's send key: sends the sheet that is open and drawn, and says whether one with a Send stood.
  sendSheet: () => boolean;
}

export function useOpenItems(source: OpenItemsSource): OpenItemsHeld {
  const { app, session, what, now, timeZone, size, hidden } = source;
  // The latest of what the screen gave, for the list's own reads and the listeners made once.
  const latest = useRef(source);
  latest.current = source;
  const key = shownKey(what);

  // One list of panels for a session's own detail, on a clock of its own;
  // closed when another takes its place and when the screen goes. What a
  // listener of its view or a watcher of its clock throws is handed to the
  // session's own fault path, outside the drawing that told the clock of a
  // move: the page reports it by the error's name alone, since a message may
  // hold what hera sent (C1.6).
  const panels = useMemo(() => new DetailPanels({
    session, now, timeZone,
    size: () => latest.current.size,
    live: () => app.syncState.get().name === "live",
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (timer) => {
      if (typeof timer === "number") window.clearTimeout(timer);
    },
    onFault: (error) => session.fault(error),
  }), [app, session, key, now, timeZone]);
  useEffect(() => () => panels.close(), [panels]);
  // The one write of a panel's that is under way, and what stands over the
  // detail: a session's own detail's too. A detail has no confirmation of
  // hera's to stand over it, so the record of its sheet reads none.
  const writes = useMemo(() => new BottomWrites(), [session, key]);
  useEffect(() => () => writes.gone(), [writes]);
  const over = useMemo(() => new ChatOver<HTMLElement>(session.purges, { prompt: () => null, cancel: () => undefined }), [session, key]);
  useEffect(() => () => over.gone(), [over]);

  // The signals. The fleet's model says which items the detail lists, at
  // each change of what it holds; the list draws again only for another
  // list. The session's signals bring the panels into step with it: the
  // stream, the device's marks, the connection, the page allowed Positron
  // text again, and once a minute. At a purge the panels' Positron text
  // goes.
  //
  // They are subscribed, and the list first told what the detail lists, in a
  // layout effect: the panels of a detail whose items the fleet's model
  // holds already are then in the detail's first painted frame. Told in an
  // effect after the paint they came one frame later, and moved everything
  // under them down by their height (John's word of 2026-12-02: things jump
  // around).
  useLayoutEffect(() => {
    const listed = (): void => panels.setListed(openItemsOf(session.fleet, latest.current.what));
    const refresh = (): void => panels.refresh();
    const ends = [
      session.fleet.state.subscribe(listed), session.stream.view.subscribe(refresh), session.local.subscribe(refresh), app.syncState.subscribe(refresh),
      // The session's own count, which moves when a press would wait for the engine no longer though no state of it changed (core/app/arrival.ts): a bar then says Offline.
      session.changes.subscribe(refresh),
      session.shows.subscribe((shows) => {
        if (shows) refresh();
      }),
      session.purges.subscribe(() => panels.questions.forgetPositronText()),
    ];
    const minute = window.setInterval(refresh, AGE_TICK_MS);
    listed();
    return () => {
      for (const end of ends) end();
      window.clearInterval(minute);
    };
  }, [panels, session, app]);
  // The size of type changed: the panels are laid out for the new one.
  useEffect(() => {
    panels.refresh();
  }, [panels, size]);

  // This drawing. What stands over the panels is told first: where it is
  // another than at the last drawing the detail's controls wait from now, and
  // the view read after it says so. Then the write under way, and what stands
  // over the detail: a sheet, while its panel is drawn still and nothing
  // covers the root. Under the cover of a hidden page none is drawn, and the
  // one open is closed.
  panels.above(source.above);
  const shown = signalOf(panels.view).value;
  const waits = panels.still.waits();
  void signalOf(writes.changes).value;
  void signalOf(over.changes).value;
  const stood = over.drawn(shown, hidden);
  useEffect(() => {
    if (hidden) over.covered();
  }, [hidden, over]);

  // The presses of the panels, each handed to core. An option's tap, on its
  // bar or in the sheet of every option, and a notice's Next are writes,
  // begun through the detail's one record of them inside the press; what a
  // press on Reply or on More options opens is the list's to say at the
  // press, and a sheet takes the version the list gives at each Send (7.6),
  // with the control pressed as its opener. A steward's letter sheet opens
  // on the letter and the condition the session keeps of its question, and
  // its Send is the list's answer with a condition.
  const questions = panels.questions;
  const run = (write: () => Promise<unknown>): void => void writes.run(write);
  const answer = (id: string, option: string): void => run(() => questions.tapOption(id, option));
  const hands: PanelHands = {
    answer,
    showNewVersion: (id) => questions.takeNewVersion(id),
    markRead: (id) => run(() => questions.markRead(id)),
    reply: (panel, event) => {
      const version = (): ReturnType<typeof questions.version> => questions.version(panel.id);
      switch (questions.opens(panel.id, "reply")) {
        case "replySheet":
          over.open(panel, { kind: "reply", text: new TextSheet(session.flow, "reply", version) }, pressed(event));
          return;
        case "letterSheet": {
          const condition = new Condition({ answer: (shown, key, letterCondition) => questions.answerLetter(panel.id, shown, key, letterCondition) }, version, session.letters);
          over.open(panel, { kind: "condition", condition }, pressed(event));
          return;
        }
        default:
          return;
      }
    },
    moreOptions: (panel, event) => {
      const options = questions.moreOptions(panel.id);
      if (options !== null) over.open(panel, { kind: "more-options", options }, pressed(event));
    },
    pane: (sessionId) => latest.current.over({ ...stateFor({ type: "pane", sessionId }, latest.current.state) }),
    open: (id, event) => {
      // Any other click is the browser's own: a new tab or a new window (7.8).
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      void openPanelItem(session, id, latest.current.shownNow, latest.current.push, latest.current.under, latest.current.back);
    },
  };

  // What a text sheet's Send, or its Yes to hera's question, came to: a sheet
  // that has ended, held or uncertain, closes, where it is still the one
  // open. A refused Send leaves the sheet open on its line.
  const afterText = async (open: OpenText, sent: Promise<void>): Promise<void> => {
    await sent;
    if (open.text.state.get().closed !== null && over.isOpen(open)) over.close();
  };
  // The letter sheet's Send, which is the list's answer on the version on
  // screen: once the flow has taken it the sheet closes, where it is still
  // the one open. A refused Send leaves the sheet open on its line, and one
  // the list did not make leaves it as it was.
  const sendLetter = async (open: OpenLetters): Promise<void> => {
    await open.condition.send();
    if (open.condition.state.get().closed && over.isOpen(open)) over.close();
  };
  // The Send of the sheet `open`, as its Send button's press, and it says
  // whether the sheet has one: a text sheet's and a steward's letter
  // sheet's; the sheet of every option has none.
  const send = (open: OpenSheet): boolean => {
    switch (open.kind) {
      case "reply":
      case "no-then-chat":
        void afterText(open, open.text.send());
        return true;
      case "condition":
        void sendLetter(open);
        return true;
      case "more-options":
        return false;
    }
  };
  const sendSheet = (): boolean => {
    const standing = over.standing;
    return standing !== null && send(standing);
  };
  // The sheet that stands over the detail in this drawing, drawn for the question it was opened on, as its panel shows it.
  const open = stood.sheet;
  const sheet = open === null ? null : (
    <QuestionSheet open={open} question={shown.find((panel) => panel.id === open.itemId) ?? null} busy={writes.busy} onSend={() => void send(open)}
      onCommand={(yes) => void (open.kind === "reply" || open.kind === "no-then-chat" ? afterText(open, open.text.answerCommand(yes)) : undefined)}
      onAnswer={(key) => answer(open.itemId, key)} onClose={() => over.close()} />
  );

  return { panels, shown, waits, busy: writes.busy, run, hands, sheet, over, shut: () => over.shut(), sendSheet };
}

export interface OpenItemsProps {
  // The section's heading: a line of core's.
  title: string;
  // The panels, as the list shows them.
  panels: readonly DetailPanel[];
  // A write of the detail's own is under way: the controls that start one wait.
  busy: boolean;
  hands: PanelHands;
}

// The hands of one panel's bar. What a panel of a detail never draws has a
// hand that does nothing, or none: no option is armed, so nothing is
// confirmed; the bar as core makes it for a detail has no More, a
// steward's, and no Chat; no Context button is offered; and Not a question
// is not offered. Next is handed only where core says what it does there.
function actionsOf(panel: DetailPanel, hands: PanelHands): BarActions {
  const asking = paneSession(panel.screen.item);
  return {
    answer: (key) => hands.answer(panel.id, key),
    confirm: NOTHING,
    reply: (event) => hands.reply(panel, event),
    more: NOTHING,
    moreOptions: (event) => hands.moreOptions(panel, event),
    context: NOTHING,
    pane: asking === null ? null : () => hands.pane(asking),
    notAQuestion: null,
    next: panel.next === null ? null : () => hands.markRead(panel.id),
    showNewVersion: () => hands.showNewVersion(panel.id),
  };
}

export function OpenItems({ title, panels, busy, hands }: OpenItemsProps): VNode | null {
  if (panels.length === 0) return null;
  return (
    <section class="side-section" data-testid="detail-open-items">
      <h2 class="label">{title}</h2>
      {panels.map((panel) => (
        <div class="card" key={panel.id} data-testid="detail-panel" data-item={panel.id} data-bar={panel.screen.bar.type} data-positron={flag(panel.positron)}>
          <a class="btn btn--quiet" data-testid="detail-panel-open" href={routePath({ name: "item", tag: panel.screen.item.tag })}
            onClick={(event) => hands.open(panel.id, event)}>
            <span class="btn-label">{navigationTitle(panel.screen.item)}</span>
          </a>
          <Panel screen={panel.screen} armedKey={null} contextOffered={false} contextFront={false} busy={waitDrawn(busy, panel.waits)} collapsed={null}
            actions={actionsOf(panel, hands)} />
        </div>
      ))}
    </section>
  );
}
