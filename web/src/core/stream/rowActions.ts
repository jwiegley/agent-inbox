// What a row offers without opening its item (S5.6): the swipe from each
// edge, whether that swipe may be taken to its end, the menu, the options a
// question's row shows as buttons (J82), and the option a digit, Y or N
// answers on the selected row (section 8). RowActions.swift, carried rule for
// rule; the keys and the option buttons are this client's own, under the
// row's rule.
//
// A full swipe commits the first action on its edge. It is never offered for
// an item that is risky or protected, that needs the pane, that holds a value
// this build does not know, or whose text the device cannot yet bind an
// answer to (a Positron item before its text is fetched), so that a swipe
// cannot answer, or close, what John has not read. Nor is it, or any answer,
// offered for an item whose answer is already on its way, sending or queued:
// a second answer for it is refused; nor for an item in an unreachable host's
// group, which hera would refuse with `host_unreachable`.
import { deviceCanAct, isRefusing, optionAtDigit, paneSession } from "../item/canAct";
import { takesWords } from "../item/replyText";
import { takesSeveral } from "../item/several";
import { answersWhole, readsBridgeFirst, riskOfAnswers, rowItem, rowStep } from "../item/wholeForm";
import { optionsReason } from "../item/itemScreen";
import { chatAction } from "../item/escapeAction";
import * as L from "../lines";
import { isChatId } from "../wire/item";
import type { Item, ItemOption } from "../wire/item";
import { isFlagged, offersFlag } from "./local";
import type { LocalState } from "./local";

// One thing a row offers: on a swipe, in the menu and to a screen reader.
//
// - answer: an option of the item, answered from the row. `title` is what
//   its button shows, on a swipe's edge the option's key and among the row's
//   option buttons its words, and `label` the option's own words. `submit`
//   is set, and only then present, on the row's button for the one option
//   of a form's review, which submits what its steps chose (C8.18): the row
//   draws it as the item's own screen does, filled. `question` is set, and
//   only then present, on the row's button for an option of a form answered
//   whole (J239): the number, from 1, of the form's question the option is
//   of. Such a button answers nothing and sends nothing: a press keeps the
//   option as that question's answer, as a press on the form's own screen
//   does, and opens the form, which then asks its next question; and the row
//   reads that next question too (J251). `whole` is set besides, and only
//   then present, on the buttons of the question whose answer leaves no
//   question of the form without one (J255): a press keeps the option and
//   sends every answer of the page's draft as the form's one write at once,
//   as that answer on the form's own screen does, and opens nothing.
// - more: more options than the row shows: opens the item.
// - open: opens the item. It is all the leading edge offers for a risky or
//   protected item, or one that a swipe cannot answer. It is no button at
//   the row's end (J253; rowButtons), where the row's own control opens it.
// - read: marks a notice or a question read.
// - doneForNow: a chat's Read: closes it until the agent writes again.
// - flag: flags the item's session as John's to deal with at the computer
//   (J272), after which nothing of that session is a row.
// - chat, openPane, notAQuestion, copyId.
// - reply: opens the item with the field of its typed answer ready, on a
//   question that only his words answer (`takesWords`; J189, CC-166). It
//   writes nothing: the words are typed and sent on the item's screen.
export type RowAction = { type: "answer"; key: string; title: string; label: string; recommended: boolean; submit?: true; danger?: true; question?: number; whole?: true } | { type: "more" }
  | { type: "open" }
  | { type: "read" } | { type: "doneForNow" } | { type: "chat" } | { type: "flag" } | { type: "openPane" } | { type: "notAQuestion" } | { type: "copyId" } | { type: "reply" };

// The action's accessible name (S5.6): `Answer 1: File (2) only, recommended`, `Mark read`, `Copy id`. And of a form's
// option, which answers nothing (J239): `Open the form with 1: Moss green chosen, recommended`; but an option of the
// question whose answer sends the form (J255; `whole`) answers, and is named as any answer is.
export function rowActionName(action: RowAction): string {
  switch (action.type) {
    case "answer": return action.question === undefined || action.whole === true ? L.answerAction(action.key, action.label, action.recommended)
      : L.chooseAction(action.key, action.label, action.recommended);
    case "more": return L.moreOptions;
    case "open": return L.openAction;
    case "read": return L.markReadAction;
    case "doneForNow": return L.doneForNowAction;
    case "chat": return L.chatAction;
    case "flag": return L.flagAction;
    case "openPane": return L.openPaneAction;
    case "notAQuestion": return L.notAQuestionAction;
    case "copyId": return L.copyIdAction;
    case "reply": return L.reply;
  }
}

// Whether the action starts a write to hera, whose control then waits while
// a write of the row's is under way; the others open something or copy. A
// form's option (J239) writes nothing to hera and is counted here all the
// same: it keeps a choice of his, so its button waits as an answer's does,
// and the list's stillness judges its press as it judges an answer's.
export function startsWrite(action: RowAction): boolean {
  return action.type === "answer" || action.type === "read" || action.type === "doneForNow" || action.type === "chat" || action.type === "flag" || action.type === "notAQuestion";
}

export interface RowActions {
  // The swipe from the leading edge: the item's answers, or only Open.
  leading: RowAction[];
  leadingFullSwipe: boolean;
  // The swipe from the trailing edge: Read (Done for now on a chat), then
  // Chat where it opens a chat without a hold (`openChat`, `ownChat`), and
  // last Flag, where the item's session can be flagged (`offersFlag`; J272).
  // The buttons at the row's end are these too (rowButtons; J253).
  trailing: RowAction[];
  trailingFullSwipe: boolean;
  // The menu: both swipes' actions, then Open pane, Not a question and Copy
  // id, where they apply: Not a question on anything but a notice and a chat.
  menu: RowAction[];
  // The options a question's row shows as buttons (J82): the enabled ones in
  // the producer's order, ROW_OPTIONS_MOST at the most, each titled by its
  // own words, and then More options where there are more. None where the
  // leading edge offers no answer, but for a form answered whole (J239),
  // whose leading edge only opens it: its buttons are the options of the
  // question its row reads, each of which opens the form with that option
  // chosen (`question`); or, on the question whose answer leaves none
  // without one, sends the form whole with it (`whole`; J255).
  options: RowAction[];
  // The step of a form answered whole that the row reads (J251; `rowStep` of item/wholeForm.ts): the number of its
  // question; left out of every other row. The list's stillness holds the row's presses where it moves (stillness.ts).
  step?: number;
  // The options the row lists and offers no button for (the owner's ruling
  // of 2026-11-30: an item's options are never hidden because they cannot
  // be pressed); null where the item has none to list.
  listed: ListedOptions | null;
}

// The options a row lists in plain words, with no button: the disabled ones
// of a question the row answers, after its buttons; and every option of an
// item the row may not answer, as a risky one, one that needs the pane or
// one on an unreachable host. `labels` are their own words, in the
// producer's order, as many as the row's four places leave after its
// buttons; `more` says that the item has options the row shows neither way,
// which its own screen has; and `reason` is the one line under them, why
// they cannot be pressed (optionsReason), null where neither the options nor
// the item says.
export interface ListedOptions { labels: string[]; more: boolean; reason: string | null }

// How many of its options a question's row shows as buttons, at the most
// (J82): a fifth and the ones after it are in the item, which More options
// opens.
export const ROW_OPTIONS_MOST = 4;

// Whether the row may answer the item, or close it by a full swipe (S5.6):
// the device holds all it needs to act, the gateway classes the item as
// routine, no answer to it is sending or queued, and its host is not
// unreachable. The check for values this build does not know comes first, in
// deviceCanAct, as on every path to an answer, so that a level of risk this
// build does not know is never read as routine. A risky or protected item is
// opened to be answered.
function mayAct(item: Item, local: LocalState, hostUnreachable: boolean): boolean {
  return buttonsMayAct(item, local, hostUnreachable) && item.risk.level === "routine";
}

// Whether the row's own buttons may answer the item: as mayAct, whatever the item's risk. A button is a deliberate
// tap on the option's own words, as on the item's screen. A question of Pi's question bridge that one tap answers is
// one the device may act on from its row though the row's copy lacks the bridge's block (`readsBridgeFirst`;
// CC-222): its answer reads the item whole first. None answers a question whose session he has flagged (`isFlagged`; J274).
function buttonsMayAct(item: Item, local: LocalState, hostUnreachable: boolean): boolean {
  const onItsWay = local.sending.has(item.id) || local.queued.has(item.id);
  return (deviceCanAct(item) || readsBridgeFirst(item)) && !isFlagged(item, local) && !onItsWay && !hostUnreachable;
}

// Whether the item is a question a row could answer, apart from what the
// device holds and how risky it is: a poll or yes/no that is open, or refused
// while it is still in the stream; that is not being re-read; and that has an
// enabled option. A steward that has not read S2 and S3 disables every
// option, so a row never answers its items (S6.4, C1.7). Nor a question that
// takes several of its options, which no one option answers; nor a form
// that is answered whole on its own screen, by the device's marks `local`.
function hasAnswerableQuestion(item: Item, local: LocalState): boolean {
  // Nor a form whose answers hera takes whole (item/wholeForm.ts; J221): its own screen asks every question of it, and one write sends them
  // all. A row's button, its swipe and its key each answer one step, which such a form is not answered by: nothing of the row answers one
  // step of it. Its buttons and its keys choose for the question it reads and open it (`formQuestion`; J239), and on the question whose
  // answer sends the form they send it whole (J255).
  if (answersWhole(item, local.stepwise)) return false;
  return asksOneOption(item);
}

// Whether `item`, as it stands, asks for one of its options and has one to give: a poll or a yes/no that is open, or
// refused while it is still in the stream; that is not being re-read; that takes one option; and that has an enabled one.
function asksOneOption(item: Item): boolean {
  if (item.kind !== "poll" && item.kind !== "yesno") return false;
  // A question that takes several of its options is answered on its own screen, by its boxes and Submit (item/several.ts; CC-179,
  // J202): a row's button, its swipe and its key each name one option, and would send that one alone.
  if (takesSeveral(item)) return false;
  if (item.state !== "open" && !(item.state === "refused" && item.stream !== null)) return false;
  return !item.marks.rereading && (item.options ?? []).some((option) => option.enabled);
}

// The step of a form answered whole whose options its row offers as buttons (J239; John, 2026-12-17, of such a row,
// which listed its options in plain words and took no tap: "Why even show me the names of the options on the left in
// the inbox pane if they're not going to be clickable?"; and his choice: "The option names become buttons. A tap opens
// the form's screen with that option already chosen for its first question; you answer the rest and Submit there").
//
// It is the step the row reads (`rowStep` of item/wholeForm.ts; J251): the first question, from the form's step on,
// that has no answer of his in the page's draft, and once each has one the question whose answer sends the form again
// (`FormAnswers.next`), by its number from 1 and as the item of that question (`stepItem`),
// of which the form's own screen draws it too. So the options under a row's line are that line's own, and what a press
// keeps is an option the screen would have offered. The row follows the form a question at a time, from the one draft
// that the form's screen keeps (J251, John, 2026-12-21: "Once I click to select something for question one, the inbox
// item should actually update to show question two of four with the buttons for those questions. ... But this idea
// that you only ever show me the first question in the inbox, I don't like that and I would like that fixed"): a press
// on the row keeps its option and the row reads the next question, and an answer he gives on the form's screen beside
// the list moves the row the same way. The move is his own act, the row changes where it stands (stable.ts, `own`),
// and its new buttons take no press for the list's rest time (stillness.ts, `step`), so that the second click of a
// double click answers nothing of the question that came. A press keeps its option in place of any he had kept for
// that question, and the form's screen opens at the first question without an answer. The row changes no answer he
// gave but the one that hera's refusal of the form's write named, which it reads while the form stands there: he reads
// and changes his answers on the form's screen.
//
// And there is no review (J255, John, 2026-12-21: "I don't even want a "Review" button on any of these multi-question
// forms. Click Send should send"): where his answer to the question the row reads sends the form (`last`; J258,
// `FormAnswers.completes`), a press on its option sends it whole at once, as that answer on the form's screen does,
// under the hold and the strip's one Undo; the same rest time guards those buttons, so that a double click on the
// question before them never sends the form.
//
// Null for any item that is no such form (`answersWhole`), and where the step the row reads is a question that takes
// several of its options or only his words, or has no enabled option, and for a form that is being re-read or is not
// open: its row opens the item, as before, at the question it reads.
function formQuestion(item: Item, local: LocalState): { number: number; asked: Item; last: boolean } | null {
  const step = rowStep(item, local.stepwise, local.forms);
  return step !== null && asksOneOption(step.asked) ? step : null;
}

// Whether the row of `item` offers Reply, the act of a question that only his words answer (`takesWords`): the
// question is open, or refused and in the stream still, and is not being read again, and its buttons may act
// (buttonsMayAct): the device holds what it needs, no answer of his is on its way or queued, and its host is not
// out of reach. A key and a button read this one rule (stream/selection.ts).
//
// Not a form whose answers hera takes whole (item/wholeForm.ts; J221): the question its screen asks next is the first he has
// not answered, which need not be the one whose words the item's own fields ask for, and its row opens the item alone.
export function typesAnswer(item: Item, local: LocalState, hostUnreachable: boolean): boolean {
  const waits = item.state === "open" || (item.state === "refused" && item.stream !== null);
  return takesWords(item) && !answersWhole(item, local.stepwise) && waits && !item.marks.rereading && buttonsMayAct(item, local, hostUnreachable);
}

// The actions of `item`'s row, given the device's own marks in `local`.
// `fullSwipeEnabled` is the setting S5.6's 2% rule turns off
// (fullSwipe.ts): it governs the leading full swipe, which answers, and not
// the trailing one, which only marks a notice read or a chat done.
// `hostUnreachable` is set for a row drawn in its unreachable host's group:
// its leading edge offers Open only, and neither edge a full swipe.
export function rowActions(item: Item, local: LocalState, fullSwipeEnabled: boolean, hostUnreachable: boolean): RowActions {
  const may = mayAct(item, local, hostUnreachable);

  let leading: RowAction[] = [{ type: "open" }];
  let leadingFullSwipe = false;
  let shown: RowAction[] = [];
  // The row's option buttons: on a risky or protected item too (John, 2026-12-03: a row never lists options it gives
  // no button for; J123). Its button is the deliberate tap that the item's own screen takes, by the path `screen`,
  // and is drawn in the danger's outline (`danger`); a swipe and a key still answer a routine item only.
  // A form answered whole has them too (J239), of the step its row reads (`formQuestion`; J251), under the same rule
  // of the device, the item's writes and its host: each option opens the form with its option chosen (`question`),
  // and none answers; but where his answer to that question sends the form, each sends it whole with
  // it (`whole`; J255), drawn at the level of risk of that write (`sendingItem`). `asked` is the item the buttons and
  // the listed options are of: the item itself, or that question's (`rowItem`).
  const form = formQuestion(item, local), asked = form?.asked ?? rowItem(item, local.stepwise, local.forms);
  if (buttonsMayAct(item, local, hostUnreachable) && (form !== null || hasAnswerableQuestion(item, local))) {
    const enabled = (asked.options ?? []).filter((option) => option.enabled);
    // The row's option buttons keep the producer's order, the order a digit
    // answers in, whatever the full swipe puts first on its edge.
    const submits = item.form !== null && item.form.review && (item.options ?? []).length === 1;
    const danger = asked.risk.level !== "routine";
    const of = form === null ? {} : { question: form.number, ...(form.last ? { whole: true as const } : {}) };
    shown = enabled.slice(0, ROW_OPTIONS_MOST).map((option): RowAction => {
      const label = option.label ?? option.key;
      return { type: "answer", key: option.key, title: label, label, recommended: option.recommended, ...(submits ? { submit: true as const } : {}),
        ...(danger ? { danger: true as const } : {}), ...of };
    });
    if (enabled.length > ROW_OPTIONS_MOST) shown.push({ type: "more" });
  }
  // A question that only his words answer (J189, CC-166; John, 2026-12-08, of its row before hera typed for him: "it's
  // visible in the Inbox but I can't actually answer"): Reply is the row's first action, at its end (`rowButtons`), and
  // on its leading edge and in its menu, before Open, wherever the device may act on the item, whatever its risk, as a
  // row's option buttons are. It opens the item with the field ready and writes nothing, so no swipe is a full one for it.
  if (typesAnswer(item, local, hostUnreachable)) leading = [{ type: "reply" }, { type: "open" }];
  if (may && hasAnswerableQuestion(item, local)) {
    const options = (item.options ?? []).filter((option) => option.enabled);
    // Only the full swipe commits the recommended option, so only then does
    // it go first; the producer's order is kept for everything else.
    const recommended = fullSwipeEnabled ? options.findIndex((option) => option.recommended) : -1;
    if (recommended >= 0) {
      options.unshift(...options.splice(recommended, 1));
      leadingFullSwipe = true;
    }
    leading = options.slice(0, 3).map((option, place): RowAction => {
      const label = option.label ?? option.key;
      const title = leadingFullSwipe && place === 0 ? L.fullSwipeTitle(option.key, label) : option.key;
      return { type: "answer", key: option.key, title, label, recommended: option.recommended };
    });
    if (options.length > 3) leading.push({ type: "more" });
  }

  const chatItem = isChatId(item.id);
  const trailing: RowAction[] = [chatItem ? { type: "doneForNow" } : { type: "read" }];
  // Chat only where it types nothing into the session's form: a held Chat
  // types into a menu or a dialog, so it goes from the item screen, where the
  // form is shown whole (S6.7).
  const chat = chatAction(item);
  if (chat === "openChat" || chat === "ownChat") trailing.push({ type: "chat" });
  // Flag, last of the three (J272): "Instead of just saying "done for now" or marking the entry as read, I want to be able to flag it".
  if (offersFlag(item, local)) trailing.push({ type: "flag" });
  const closesOnFullSwipe = item.kind === "notice" || (chatItem && item.ask === null);
  const trailingFullSwipe = may && closesOnFullSwipe;

  const menu = [...leading, ...trailing];
  if (paneSession(item) !== null) menu.push({ type: "openPane" });
  // Not a question is a Mark read with the reason `noise`: not for a notice,
  // which asks nothing, nor for a chat, of which hera refuses every read
  // (`use_done`: a chat leaves with Done for now).
  if (item.kind !== "notice" && !chatItem) menu.push({ type: "notAQuestion" });
  menu.push({ type: "copyId" });

  const step = rowStep(item, local.stepwise, local.forms);
  return { leading, leadingFullSwipe, trailing, trailingFullSwipe, menu, options: shown, listed: listedOptions(asked, shown),
    ...(step === null ? {} : { step: step.number }) };
}

// The options of `item` that its row lists in plain words, given the buttons
// the row shows, `shown` (rowActions). A withheld item's options are not
// held, and none is listed. For a form answered whole, `item` is the item of
// the question its row reads (`formQuestion`, `rowItem`).
function listedOptions(item: Item, shown: readonly RowAction[]): ListedOptions | null {
  const all = item.options ?? [];
  const buttons = shown.filter((action) => action.type === "answer").length;
  // A row that answers lists the options it has no button for because they are disabled; a row that answers nothing lists them all.
  const plain = buttons > 0 ? all.filter((option) => !option.enabled) : all;
  if (plain.length === 0) return null;
  const labels = plain.slice(0, Math.max(ROW_OPTIONS_MOST - buttons, 0)).map((option) => option.label ?? option.key);
  const more = plain.length > labels.length && !shown.some((action) => action.type === "more");
  return { labels, more, reason: optionsReason(all, item.marks.needs_pane) };
}

// The row's own buttons, in their two places (S5.6; J82; the look's 4.3).
//
// - options: a question's options, which stand under the row's lines and
//   are shown always, so that a tap answers from the list, on a phone as
//   under a mouse: `actions.options`, each under its option's words, and
//   More options after them where the item has more.
// - actions: the buttons at the row's end, over the end of its first line,
//   shown under a pointer that hovers and to the keyboard: the trailing
//   edge whole, which is the item's own leave action, Mark read on a
//   question or a notice and Done for now on a chat, and then Chat where
//   the row offers it; and before them Reply, on the row of a question that
//   only his words answer (`typesAnswer`). The button of the row's menu
//   follows them, on every row.
//
// No answer stands at the row's end any more, on any row: an answer is
// offered there exactly where an option button is (rowActions), and it
// would be offered twice, to a pointer and to Tab. What is left of the
// row's first line before those buttons is the row's own control, which
// opens it, so their number is bounded and is the same whatever the number
// of options (the coordinator's ruling Q27, which this keeps: its More
// options in the menu's place is the option buttons' last now, in its
// words).
//
// Nor does Open stand there, on any row (John's J253 of 2026-12-21: "I
// don't need open, because clicking on the item already opens it"): a
// press on the row's own control opens the item, and Open stays in the
// row's menu, on its leading swipe and at its keys. Until J253 the leading
// edge's Open stood first where the row answers nothing, and a chat's Done
// for now was no button here; its button is now the action of its menu and
// of its trailing swipe, the same write (rowWrites.ts), which waits as Mark
// read's does while a write of the row's runs, and whose press the list's
// stillness judges as it judges Mark read's.
export interface RowButtons { options: RowAction[]; actions: RowAction[] }

export function rowButtons(actions: RowActions): RowButtons {
  const reply = actions.leading.filter((action) => action.type === "reply");
  return { options: actions.options, actions: [...reply, ...actions.trailing] };
}

// The writes a row offers, by its buttons, its menu, a swipe or a key, each
// by a word of its own: `answer:<key>` for an answer, for a form's option
// that opens the form with it chosen (J239), and for one that sends the
// form whole with it (J255); and the action's type
// for Mark read, Done for now, Chat and Not a question. The menu holds both
// swipes' actions, and the option buttons may hold one answer more, the
// fourth option's, so the two name them all. The list's stillness reads them
// at each drawing, to hold a row whose writes have grown where it stands
// (stillness.ts).
export function offeredWrites(actions: RowActions): string[] {
  const offered = [...actions.menu, ...actions.options].filter(startsWrite).map((action) => (action.type === "answer" ? "answer:" + action.key : action.type));
  return [...new Set(offered)];
}

// A key pressed on the selected row of the stream (section 8): a digit, as
// its number less one (the key map's `choose`); Y; or N.
export type RowKey = { type: "choose"; index: number } | { type: "yes" } | { type: "no" };

// The key of the option that `key` answers on `item`'s row, or null, where
// the key opens the item instead. A key answers only where the row's leading
// swipe would offer an answer (mayAct, and an answerable question): never a
// risky or protected item, one the device cannot act on, one whose answer is
// on its way or queued, or one in an unreachable host's group.
//
// A digit is the option that carries its number, and none where the item
// numbers no option so; among a steward's or a declared poll's letters, the
// option at that place in the producer's order (optionAtDigit, the screen's
// rule too): wherever the swipe put it and whether or not the swipe shows
// it. Y is a yes/no's affirming option and N its refusing one, the option
// whose label begins with one of the gateway's four refusing words
// (isRefusing), wherever they stand; and neither answers unless the item is
// a yes/no of two options of which exactly one refuses, as the native key
// map reads one (KeyMap.option). null for an option that is disabled or not
// there.
export function rowKeyAnswer(item: Item, local: LocalState, hostUnreachable: boolean, key: RowKey): string | null {
  if (!mayAct(item, local, hostUnreachable) || !hasAnswerableQuestion(item, local)) return null;
  return keyOption(item, key);
}

// The key of the enabled option of `item` that `key` names, by the rule above; null where it names none.
function keyOption(item: Item, key: RowKey): string | null {
  const options = item.options ?? [];
  let option: ItemOption | null | undefined;
  if (key.type === "choose") {
    option = optionAtDigit(options, key.index);
  } else {
    const refusing = options.filter(isRefusing);
    if (item.kind !== "yesno" || options.length !== 2 || refusing.length !== 1) return null;
    option = key.type === "no" ? refusing[0] : options.find((one) => !isRefusing(one));
  }
  return option !== undefined && option !== null && option.enabled ? option.key : null;
}

// The option that `key` chooses on the row of a form answered whole (J239), and the form's question it is of, by its
// number; null where the key chooses none, and it opens the item as before. A key chooses exactly where the row has
// its buttons for the form's question (`formQuestion`, and the buttons' own rule, `buttonsMayAct`), whatever the
// question's risk, as a digit does on the form's own screen: nothing is sent. It is the question the row reads (J251):
// the first he has not answered in the page's draft. A digit, Y and N name the option they would answer on the row of
// that question asked alone (`keyOption`); and one the row has no button for, a fifth or a later one, is chosen as its
// button on the form's screen would choose it. On the question whose answer sends the form (J255) the key's
// choice sends it whole (`sends`), as any answer by a key is sent, only where every question the form answers is
// routine (`riskOfAnswers`; S6.7): on any other form such a key opens the item, whose screen sends it by his press.
export function rowKeyChoice(item: Item, local: LocalState, hostUnreachable: boolean, key: RowKey): { question: number; key: string; sends?: true } | null {
  const form = formQuestion(item, local);
  if (form === null || !buttonsMayAct(item, local, hostUnreachable) || (form.last && riskOfAnswers(item) !== "routine")) return null;
  const option = keyOption(form.asked, key);
  return option === null ? null : { question: form.number, key: option, ...(form.last ? { sends: true as const } : {}) };
}
