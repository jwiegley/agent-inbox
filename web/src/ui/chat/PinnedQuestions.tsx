// The questions pinned over a chat's composer (the system design's S7.1,
// S7.2, S6.8 and S7.8; the design, 7.6 and section 8's Chat row): the open
// questions of the chat's session, or of its steward, each on the item
// screen's own panel (ui/item/Panel.tsx), in the chat's pinned bottom over
// the chips, so that a question is answered alike wherever it shows.
// OpenQuestionsView.swift, carried; what differs is said here.
//
// Which questions are pinned, the version of each on screen, what a tap
// answers and whether a control waits are core's (core/chat/questions.ts).
// This file is the two things only a screen has:
//
// - `usePinnedQuestions`, which holds the chat's one list of them for the
//   screen: made for the session's model of the chat, on the clock of that
//   chat's bottom, and closed with it. It brings the list into step with the
//   session after each change of the stream, of the device's marks and of
//   the connection, when John begins or ends writing, when the size of type
//   changes, when the page may show Positron text again, and once a minute
//   for the ages; and at a purge it has the list forget its Positron text
//   (C1.6);
// - `PinnedQuestions`, the drawing: each question's panel, with the bar as
//   core pins it (`pinnedBar`), collapsed while John writes as the list says,
//   and its controls waiting while the list says so or a write of the
//   bottom's is under way. It is a function of its props and keeps nothing;
//   every press is handed to the screen, which wires each to core.
//
// No key answers a pinned question, so no option is ever armed here, and the
// panel offers no Context button: a chat shows no context. A pinned panel
// does not offer what the item's own screen keeps for itself in this phase:
// Not a question, a steward's letter sheet and its More, the sheet of every
// option and Drop. The bar draws no control for any of them.
import type { VNode } from "preact";
import { useEffect, useMemo, useRef } from "preact/hooks";
import type { InboxApp } from "../../core/app/inboxApp";
import type { InboxSession } from "../../core/app/session";
import type { ChatModel } from "../../core/chat/model";
import { offersNext, OpenQuestions, pinnedBar } from "../../core/chat/questions";
import type { PinnedQuestion } from "../../core/chat/questions";
import type { TypeSize } from "../../core/item/answerBar";
import { paneSession } from "../../core/item/canAct";
import { signalOf } from "../cells";
import type { BarActions } from "../item/AnswerBar";
import { Panel } from "../item/Panel";

// How often the ages on the panels are read again: an age is in whole minutes at its finest.
const AGE_TICK_MS = 60_000;

// The view of a chat that has no list yet.
const NO_QUESTIONS: readonly PinnedQuestion[] = [];

// A press that does nothing: the hand of a control no pinned panel draws.
const NOTHING = (): void => undefined;

// A state's attribute: `true` while it holds, and no attribute otherwise.
function flag(on: boolean): "true" | undefined {
  return on ? "true" : undefined;
}

// What the list is made of, and what it follows.
export interface PinnedSource {
  // The app, of which the list reads the connection alone: whether hera is heard.
  app: InboxApp;
  // The session of the pairing in force.
  session: InboxSession;
  // The session's model of the chat, whose bottom the questions stand in; null before the screen has it.
  model: ChatModel | null;
  // Whether John writes: the composer has the focus.
  writing: boolean;
  // The page's clock, in milliseconds since 1970.
  now: () => number;
  // The zone the panels show their times in.
  timeZone: string;
  // The size of type the page is read at, which the panels are laid out for.
  size: TypeSize;
}

// The chat's list of pinned questions, null before the chat has its model, and what it shows in this drawing.
export interface Pinned { list: OpenQuestions | null; questions: readonly PinnedQuestion[] }

export function usePinnedQuestions(source: PinnedSource): Pinned {
  const { app, session, model, writing, now, timeZone, size } = source;
  // The latest of what the screen gave, for the list's own reads and the listeners made once.
  const latest = useRef(source);
  latest.current = source;
  // One list for a session's model of a chat, on the clock of that chat's bottom; closed when another takes its place and when the screen goes.
  const list = useMemo(() => (model === null ? null : new OpenQuestions(session, {
    now, timeZone,
    size: () => latest.current.size,
    live: () => app.syncState.get().name === "live",
    still: model.still,
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (timer) => {
      if (typeof timer === "number") window.clearTimeout(timer);
    },
  })), [app, session, model, now, timeZone]);
  useEffect(() => () => list?.close(), [list]);

  // The session's signals: the list is brought into step at each, for the
  // chat as its model holds it then; when the page may show Positron text
  // again; and once a minute. At a purge its Positron text goes.
  useEffect(() => {
    if (list === null || model === null) return undefined;
    const refresh = (): void => list.refresh(model.chat, latest.current.writing);
    const ends = [
      session.stream.view.subscribe(refresh), session.local.subscribe(refresh), app.syncState.subscribe(refresh),
      session.shows.subscribe((shows) => {
        if (shows) refresh();
      }),
      session.purges.subscribe(() => list.forgetPositronText()),
    ];
    const minute = window.setInterval(refresh, AGE_TICK_MS);
    return () => {
      for (const end of ends) end();
      window.clearInterval(minute);
    };
  }, [list, model, session, app]);

  // The list's first drawing; and John began or ended writing, or the size of type changed.
  useEffect(() => {
    if (list !== null && model !== null) list.refresh(model.chat, writing);
  }, [list, model, writing, size]);

  return { list, questions: list === null ? NO_QUESTIONS : signalOf(list.view).value };
}

// What the controls of the pinned panels do, each the screen's.
export interface PinnedHands {
  // A tap on the option `key` of the question `id`.
  answer: (id: string, key: string) => void;
  // The one button of a bar that says the question `id` changed.
  showNewVersion: (id: string) => void;
  // Next, on the bar of a question that left the stream: the chat's own way on.
  next: () => void;
  // Reply and Chat on `question`, each given its press: either may open a sheet.
  reply: (question: PinnedQuestion, event: MouseEvent) => void;
  chat: (question: PinnedQuestion, event: MouseEvent) => void;
  // Opens the pane of the session `sessionId`, which asks a question, over the chat.
  pane: (sessionId: string) => void;
}

export interface PinnedQuestionsProps {
  // The questions, as the list shows them.
  questions: readonly PinnedQuestion[];
  // A write of the bottom's own is under way: the controls that start one wait.
  sending: boolean;
  hands: PinnedHands;
}

// The hands of one panel's bar. What a pinned panel never draws has a hand
// that does nothing, or none: no option is armed, so nothing is confirmed;
// the bar as core pins it has no More; no Context button is offered; and
// Not a question is not offered. Next is handed only where core offers it.
function actionsOf(question: PinnedQuestion, hands: PinnedHands): BarActions {
  const asking = paneSession(question.screen.item);
  return {
    answer: (key) => hands.answer(question.id, key),
    confirm: NOTHING,
    reply: (event) => hands.reply(question, event),
    chat: (event) => hands.chat(question, event),
    more: NOTHING,
    context: NOTHING,
    pane: asking === null ? null : () => hands.pane(asking),
    notAQuestion: null,
    next: offersNext(question) ? hands.next : null,
    showNewVersion: () => hands.showNewVersion(question.id),
  };
}

export function PinnedQuestions({ questions, sending, hands }: PinnedQuestionsProps): VNode | null {
  if (questions.length === 0) return null;
  return (
    <>
      {questions.map((question) => {
        const bar = pinnedBar(question);
        return (
          <div class="pinned" key={question.id} data-testid="pinned" data-item={question.id} data-bar={bar.type} data-collapsed={flag(question.collapsed !== null)}
            data-positron={flag(question.positron)}>
            <Panel screen={{ ...question.screen, bar }} armedKey={null} contextOffered={false} contextFront={false} busy={question.waits || sending}
              collapsed={question.collapsed} actions={actionsOf(question, hands)} />
          </div>
        );
      })}
    </>
  );
}
