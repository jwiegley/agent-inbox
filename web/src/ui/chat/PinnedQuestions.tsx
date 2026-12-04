// The questions pinned over a chat's composer (the system design's S7.1,
// S7.2, S6.8 and S7.8; the design, 7.6 and section 8's Chat row): the open
// questions of the chat's session, or of its steward, each on the item
// screen's own panel (ui/item/Panel.tsx), in the chat's pinned bottom over
// the chips, so that a question is answered alike wherever it shows.
// OpenQuestionsView.swift, carried; what differs is said here.
//
// Which questions are pinned, the version of each on screen, what a tap
// answers and whether a control waits are core's (core/chat/questions.ts).
// This file is the three things only a screen has:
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
//   every press is handed to the screen, which wires each to core. The
//   questions it is handed are those the rule of the resting pointer gives
//   back (core/chat/ground.ts), and one that the rule draws as it stood is
//   inert: its controls stand where they stood and take nothing;
// - `QuestionSheet`, the one sheet that stands over the chat for a pinned
//   question, drawn by its kind as core's record holds it (chat/over.ts): a
//   Reply's or a No, then chat's text, a steward's letter and condition, or
//   every option of a question with more than four. Each is the item
//   screen's own sheet (ui/item), a `SheetShell`, used as it stands. A
//   detail draws the same sheet over its panels (ui/side/OpenItems.tsx).
//
// What a pinned panel carries is the answering controls (John's J60,
// 2026-11-24): the options, More options past four, Reply, a steward's
// letter sheet among it, and a Chat that is held. No key answers a pinned
// question, so no option is ever armed here, and the panel offers no Context
// button: a chat shows no context. A pinned panel does not offer what the
// item's own screen keeps for itself, one tap away: Not a question, a
// steward's More and Drop. The bar draws no control for any of them.
import type { VNode } from "preact";
import { useEffect, useMemo, useRef } from "preact/hooks";
import type { InboxApp } from "../../core/app/inboxApp";
import type { InboxSession } from "../../core/app/session";
import type { ChatModel } from "../../core/chat/model";
import { offersNext, OpenQuestions, pinnedBar } from "../../core/chat/questions";
import type { PinnedQuestion } from "../../core/chat/questions";
import type { OpenChatSheet } from "../../core/chat/over";
import type { TypeSize } from "../../core/item/answerBar";
import { paneSession } from "../../core/item/canAct";
import { signalOf } from "../cells";
import type { BarActions } from "../item/AnswerBar";
import { ConditionSheet } from "../item/ConditionSheet";
import { MoreOptionsSheet } from "../item/MoreOptionsSheet";
import { Panel } from "../item/Panel";
import { ReplySheet } from "../item/ReplySheet";
import { waitDrawn } from "../keys";
import { flag } from "../side/SessionRow";

// How often the ages on the panels are read again: an age is in whole minutes at its finest.
const AGE_TICK_MS = 60_000;

// The view of a chat that has no list yet.
const NO_QUESTIONS: readonly PinnedQuestion[] = [];

// A press that does nothing: the hand of a control no pinned panel draws.
const NOTHING = (): void => undefined;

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
    // A chat's list: what hera's word moves of its questions waits the rest time, and what his own act moves the settle time (J139).
    rests: true,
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
      // The session's own count, which moves when a press would wait for the engine no longer though no state of it changed (core/app/arrival.ts): a bar then says Offline.
      session.changes.subscribe(refresh),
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
  // More options on `question`, given its press: the sheet of every option.
  moreOptions: (question: PinnedQuestion, event: MouseEvent) => void;
  // Opens the pane of the session `sessionId`, which asks a question, over the chat.
  pane: (sessionId: string) => void;
}

export interface PinnedQuestionsProps {
  // The questions, as the list shows them.
  questions: readonly PinnedQuestion[];
  // A write of the bottom's own is under way: the controls that start one wait.
  sending: boolean;
  hands: PinnedHands;
  // The ids of the questions that are drawn as they stood, under a pointer that rests on their ground (core/chat/ground.ts): no control of theirs does anything.
  inert?: ReadonlySet<string>;
}

// The hands of one panel's bar. What a pinned panel never draws has a hand
// that does nothing, or none: no option is armed, so nothing is confirmed;
// the bar as core pins it has no More, a steward's; no Context button is
// offered; and Not a question is not offered. Next is handed only where
// core offers it.
function actionsOf(question: PinnedQuestion, hands: PinnedHands, inert: boolean): BarActions {
  const asking = paneSession(question.screen.item);
  // A panel drawn as it stood shows what is no longer so: every control keeps its place and its look, and takes nothing.
  if (inert) {
    return {
      answer: NOTHING, confirm: NOTHING, reply: NOTHING, chat: NOTHING, more: NOTHING, moreOptions: NOTHING, context: NOTHING, pane: asking === null ? null : NOTHING, notAQuestion: null,
      next: offersNext(question) ? NOTHING : null, showNewVersion: NOTHING,
    };
  }
  return {
    answer: (key) => hands.answer(question.id, key),
    confirm: NOTHING,
    reply: (event) => hands.reply(question, event),
    chat: (event) => hands.chat(question, event),
    more: NOTHING,
    moreOptions: (event) => hands.moreOptions(question, event),
    context: NOTHING,
    pane: asking === null ? null : () => hands.pane(asking),
    notAQuestion: null,
    next: offersNext(question) ? hands.next : null,
    showNewVersion: () => hands.showNewVersion(question.id),
  };
}

export function PinnedQuestions({ questions, sending, hands, inert }: PinnedQuestionsProps): VNode | null {
  if (questions.length === 0) return null;
  return (
    <>
      {questions.map((question) => {
        const bar = pinnedBar(question);
        return (
          <div class="pinned" key={question.id} data-testid="pinned" data-item={question.id} data-bar={bar.type} data-collapsed={flag(question.collapsed !== null)}
            data-positron={flag(question.positron)}>
            <Panel screen={{ ...question.screen, bar }} armedKey={null} contextOffered={false} contextFront={false} busy={waitDrawn(sending, question.waits)}
              collapsed={question.collapsed} actions={actionsOf(question, hands, inert?.has(question.id) === true)} />
          </div>
        );
      })}
    </>
  );
}

export interface QuestionSheetProps {
  // The sheet that stands in this drawing, as core's record gave it.
  open: OpenChatSheet<HTMLElement>;
  // The question it was opened on, as its panel shows it in this drawing; null where no panel shows it.
  question: Pick<PinnedQuestion, "screen" | "shown" | "waits"> | null;
  // A write of the screen's own is under way: the sheet's controls that start one wait, as they do while the question's own wait.
  busy: boolean;
  // The Send of a text sheet and of a letter sheet; and John's answer to hera's question whether a text goes as a command.
  onSend: () => void;
  onCommand: (yes: boolean) => void;
  // A tap on the option `key` in the sheet of every option, which has closed by then.
  onAnswer: (key: string) => void;
  // Cancel, Escape, the scrim and the close button.
  onClose: () => void;
}

// The sheet over a chat, or over a detail, for one of its questions. A text
// sheet and a letter sheet show the question as its panel shows it; a letter
// sheet's letters are the options of the version on screen; the sheet of
// every option lists the options it was opened on (chat/over.ts), in the
// danger's outline where the question is risky or protected. What a Send and
// a tap come to is the screen's, which hands them to core; while the
// question's controls wait, or a write of the screen's is under way, a tap
// and a letter's Send are drawn waiting, as core refuses them.
export function QuestionSheet({ open, question, busy, onSend, onCommand, onAnswer, onClose }: QuestionSheetProps): VNode {
  const asked = question?.screen.content.question ?? null;
  const waits = waitDrawn(busy, question?.waits === true);
  switch (open.kind) {
    case "reply":
    case "no-then-chat":
      return <ReplySheet kind={open.kind} sheet={open.text} question={asked} opener={open.opener} onSend={onSend} onCommand={onCommand} onCancel={onClose} />;
    case "condition":
      return <ConditionSheet sheet={open.condition} question={asked} options={question?.shown?.item.options ?? []} opener={open.opener} waits={waits} onSend={onSend}
        onCancel={onClose} />;
    case "more-options": {
      const bar = question?.screen.bar;
      return <MoreOptionsSheet model={{ tapOption: onAnswer }} options={open.options} risky={bar !== undefined && bar.type === "options" && bar.armed} busy={waits}
        opener={open.opener} onClose={onClose} />;
    }
  }
}
