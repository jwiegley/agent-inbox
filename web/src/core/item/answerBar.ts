// What the pinned panel offers under the question (S6.4, S6.8): the item's
// answers, or the line that stands in their place.
//
// Every string from the item is as the gateway sent it (C0.4): a key, a label
// and a reason are never trimmed, normalized or re-wrapped. Only a button of
// the bar or of its sheet cuts a description, to its first line (S6.3).
import { sameServedDigest } from "../digest";
import { answerSaid } from "../history/days";
import * as L from "../lines";
import { isFlagged } from "../stream/local";
import type { LocalState } from "../stream/local";
import { firstLine } from "../stream/row";
import { hasUnknownValues } from "../wire/item";
import type { Answer, Escape, Item, ItemOption } from "../wire/item";
import { deviceCanAct, isRefusing, paneSession } from "./canAct";
import { chatAction, replyAction } from "./escapeAction";
import { walkEndedOf } from "./goalReview";
import { isTypedAnswer, takesWords, tapsAreTyped } from "./replyText";
import { answerKey, takesSeveral } from "./several";
import { askedQuestion, beyondTaps } from "./bridgeAsks";
import { customReply } from "./suggested";
import { answersWhole, isBridged, readsBridgeFirst, tapsDirect } from "./wholeForm";
import type { FormAnswer } from "./wholeForm";

// One option as a button: on the answer bar, in its "More options" sheet, and
// in the scrolling Options block (S6.2 to S6.4).
export interface OptionButton {
  // The router's number or the steward's letter, which the answer carries wherever the button stands (S6.2).
  key: string;
  // The option's label, or its key when the item gives it none.
  label: string;
  // The option's description: its first line on the bar and in the sheet
  // (S6.3), the whole of it in the Options block (C1.2). Null when the option
  // has none.
  detail: string | null;
  // Filled, with a star, and read as "recommended" (S6.2).
  recommended: boolean;
  enabled: boolean;
  // The gateway's line under a disabled option (C11).
  disabledReason: string | null;
  // On a question of a form that the item's screen asks itself, which he answered with one of its options and has come back
  // to (item/wholeForm.ts; J255): true on that option, drawn as pressed, and false on every other (`chosenOn`). Absent on any
  // other bar.
  chosen?: boolean;
}

// Reply, Chat or More: a way out of a form other than an option (S6.4, S6.9).
export interface EscapeButton {
  title: string;
  enabled: boolean;
}

// How the bar lays out its option buttons (S6.2).
//
// - sideBySide: two buttons, side by side.
// - stacked: one, three or four buttons, stacked as two-line buttons.
// - fullWidth: at the large size, whatever the count: stacked at full width,
//   with the context behind a Context button.
export type PanelStyle = "sideBySide" | "stacked" | "fullWidth";

// The size of type the item screen lays out for (S6.2): `large` from 200%
// text (section 8), where the native rule begins at AX3.
export type TypeSize = "standard" | "large";

// The size for a root font of `rootFontPx` CSS pixels: 32 or more, twice the
// 16 a browser starts from, is `large`.
export function typeSizeFor(rootFontPx: number): TypeSize {
  return rootFontPx >= 32 ? "large" : "standard";
}

// - options: a poll's or a yes/no's options, then its escapes. `moreSheet`
//   lists every option when there are more than four and the bar shows four
//   of them; `more` is a steward's More. `armed` is set for a risky or
//   protected item, on which a key arms an answer and Return confirms it
//   (S6.7). `submit` is set, and only then present, for the review of a form
//   that has one option, which submits what the steps chose (C8.18): the
//   bar's one button is the step's one act, and is drawn as that. `several`
//   is set, and only then present, for a question that takes several of its
//   options (item/several.ts; CC-179, J202): `buttons` are then every
//   option, however many, with no sheet of the rest, and none of them is a
//   button that answers: the item's own screen draws a box for each and one
//   Submit, and a screen that keeps no boxes draws them as words.
//   `whole` is set, and only then present, for a form whose answers hera
//   takes whole and whose bar offers the step's answers (item/wholeForm.ts;
//   J221): the item's own screen asks the form's questions itself, one after
//   another, in this bar's place, and no button of this bar answers: a
//   screen that keeps no form draws its options as words, under the line
//   that says where the form is answered. `one` is set beside it for a form
//   of one question (CC-246), whose line does not say that it is of several.
//   `typedTaps` is set, and only then present, where a tap on an option is
//   sent as his typed answer, that option's label (item/replyText.ts,
//   `tapsAreTyped`; J237, CC-196): the buttons answer as ever, and the bar
//   says so in one line over them, in the room of the offline line.
//   `custom`, `note` and `skips` are set, each only where it is true, for a
//   question of Pi's question bridge that one tap answers (item/wholeForm.ts,
//   `tapsDirect`), or a question of a series of them that the item's screen
//   asks itself (`stepItem`; CC-246), and that allows more than a tap or a
//   box gives, by the question that
//   its screen asks (item/bridgeAsks.ts, `beyondTaps`; CC-226, John's J252
//   and his word of 2026-12-21 that a choice and typed words are each an
//   answer of their own): its buttons answer as ever, each with its choice
//   alone, and the bar offers after them `Submit custom response` for his
//   typed words (`custom`, allowFreeform), `Skip this question` (`skips`,
//   allowSkip) and `Answer with a note` (`note`, allowComment), the first
//   and the last of which put the box of his words or the bridge's editor in
//   the bar's place (the screen model's `openCustom` and `openEditor`).
//   `given` is set, and only then present, on a question of a series that he
//   answered by one of those three and has come back to: which, and that
//   control is drawn as pressed, as an option he chose is (`chosenOn`).
// - stewardNotReady: a steward question whose steward has not read S2 and S3:
//   its options disabled under `reason`, laid out in `style` as the options'
//   bar would lay them out, with More, which answers nothing (S6.4, C1.2).
// - needsPane: no answers: `Answer in the pane`, with `reason`, the Pane
//   button and Not a question (S6.4).
// - notice: Next, and Chat where the session can take one (S6.4). The notice
//   of an answer that was not delivered (C8.21; J90) has `undelivered` too,
//   and only it: the question's words and the answer, over its two acts.
// - settled: an item still in the stream whose answer has settled where John
//   must look, or that is being read again; or an item whose write is on its
//   way, or whose answer waits in the outbox, by the device's own marks: the
//   line stands in place of the answers. `toSession` is set, and only then
//   present, for an answer that settled `uncertain` or `not_applied` on an
//   item a session asks: the bar then offers that session's Terminal view
//   and Chat with the session under its line, the two things he can do
//   about it. Until 2026-12-04 the bar was the one line, with no control.
// - unreachable: an item whose host `health.hosts` marks unreachable, which
//   would otherwise offer its answers: hera refuses each of them with
//   `{host} unreachable: answer when it is back.`, so the bar says that
//   line in their place and offers none (John's rule, J123 and J141; the
//   row offers Open alone already, rowActions.ts). `answers` is the bar the
//   item offers once its host is back, by which the panel keeps the answers'
//   room while the line stands in it, so that their coming moves nothing;
//   null where only the line is drawn (`overTheHead`).
// - resolved: an item that left the stream while John read it: the line in
//   place of the answers, with Next as the primary button (S6.8).
// - changed: the item changed on screen: the panel reads changedShowNewVersion,
//   and the answers stay disabled until John takes the new version (S6.8).
// - loading: a Positron item whose text is not fetched yet (C1.6): nothing
//   can be answered from what the device holds. `refused` is set, and only
//   then present, where hera refused the last read of the item: her own
//   line for that, which the bar then says in place of the wait's, with the
//   session's Terminal view where the item has a session, since no text is
//   on its way and he would wait for nothing (the audit of 2026-12-04, 18).
export type AnswerBar =
  | { type: "options"; buttons: OptionButton[]; moreSheet: OptionButton[] | null; reply: EscapeButton | null; chat: EscapeButton | null;
      more: EscapeButton | null; style: PanelStyle; armed: boolean; submit?: true; words?: true; several?: true; whole?: true; one?: true; typedTaps?: true;
      custom?: true; note?: true; skips?: true; given?: "custom" | "note" | "skip" }
  | { type: "stewardNotReady"; reason: string; buttons: OptionButton[]; more: EscapeButton | null; style: PanelStyle }
  | { type: "needsPane"; reason: string } | { type: "notice"; chat: EscapeButton | null; undelivered?: Undelivered }
  | { type: "settled"; line: string; toSession?: true }
  | { type: "unreachable"; line: string; answers: OptionsBar | null }
  | { type: "resolved"; line: string } | { type: "changed" } | { type: "loading"; refused?: string };

// The bar of an item that offers its answers.
export type OptionsBar = Extract<AnswerBar, { type: "options" }>;

// What the notice of an answer that was not delivered shows over its two
// acts, Try again and Answer differently (C8.21; J90). The notice itself
// holds no word of the question: it names the item it is about, and the
// words are that item's own, read under that item's own rules (C1.6).
export interface Undelivered {
  // The question's words; null where the device holds no copy of the question with its text, and the notice's own line is then all there is.
  question: string | null;
  // The key of the answer that was not delivered, `(text)` for John's own words and `answers` for the one write of a form's answers (C8.30); null for a notice that names none.
  key: string | null;
  // The label of the option of that key, where the question's copy has one.
  label: string | null;
}

// What `notice` shows of the answer it is about, with `about` the copy the
// device holds of the question, or null: nothing for any other notice. A
// copy of another item, and one whose text is withheld, give no words.
function undeliveredOf(notice: Item, about: Item | null): Undelivered | null {
  if (notice.notice_action !== "undelivered") return null;
  const named = notice.about;
  if (named === null) return { question: null, key: null, label: null };
  const question = about !== null && about.id === named.item_id && !about.withheld ? about : null;
  const option = question?.options?.find((candidate) => candidate.key === named.key);
  return { question: question?.ask ?? null, key: named.key, label: option?.label ?? null };
}

// `option` as a button that shows `detail`. An option without a label shows its key.
export function optionButton(option: ItemOption, detail: string | null): OptionButton {
  return { key: option.key, label: option.label ?? option.key, detail, recommended: option.recommended, enabled: option.enabled,
    disabledReason: option.disabled_reason };
}

// `option` as the bar and its sheet show it: its description cut to the first line (S6.3).
function barButton(option: ItemOption): OptionButton {
  return optionButton(option, option.description === null ? null : firstLine(option.description));
}

// The options the bar shows, in the producer's order (S6.2) but for two
// rules: past four, the first three, then the first recommended option when
// it is not among them, else the fourth (S6.4); and with `refusingFirst`,
// which a risky or protected yes/no sets, the refusing option goes first, its
// key unchanged (S6.4).
function barButtons(options: readonly ItemOption[], refusingFirst: boolean): OptionButton[] {
  let shown = [...options];
  const fourth = options[3];
  if (options.length > 4 && fourth !== undefined) {
    const recommended = options.findIndex((option) => option.recommended);
    shown = [...options.slice(0, 3), (recommended >= 3 ? options[recommended] : undefined) ?? fourth];
  }
  if (refusingFirst) {
    const refusing = shown.findIndex(isRefusing);
    if (refusing > 0) shown.unshift(...shown.splice(refusing, 1));
  }
  return shown.map(barButton);
}

// How `buttons` are laid out at the size `size` (S6.2): at the large size
// stacked at full width, else two side by side and any other number stacked.
function styleOf(buttons: readonly OptionButton[], size: TypeSize): PanelStyle {
  if (size === "large") return "fullWidth";
  return buttons.length === 2 ? "sideBySide" : "stacked";
}

// The item's answer when it is the app's and has not settled, held or on its
// way to the owner (C1.2): the answer the device's `sending` mark stands for
// once a sync shows it. An answer that has settled, or one from elsewhere, is
// not.
function appAnswerOnItsWay(item: Item): Answer | null {
  const answer = item.answer;
  if (answer === null || answer.by !== "app") return null;
  return answer.receipt.state === "held" || answer.receipt.state === "sending" ? answer : null;
}

// `escape` as a button titled `title`: enabled only when the gateway enables
// it and the app carries it out, `carried`.
function escapeButton(escape: Escape, title: string, carried: boolean): EscapeButton {
  return { title, enabled: escape.enabled && carried };
}

// `item`'s Reply: enabled exactly when replyAction gives it an action.
function replyButton(item: Item): EscapeButton | null {
  const escape = item.escapes.reply;
  if (escape === null) return null;
  return escapeButton(escape, escape.via === "steward-condition" ? L.replyWithCondition : L.reply, replyAction(item) !== "none");
}

// `item`'s Chat: enabled exactly when chatAction gives it an action.
function chatButton(item: Item): EscapeButton | null {
  const escape = item.escapes.chat;
  if (escape === null) return null;
  return escapeButton(escape, escape.via === "no-then-chat" ? L.chatAfterNo : L.chatAction, chatAction(item) !== "none");
}

// `item`'s More, which goes by the conductor.
function moreButton(item: Item): EscapeButton | null {
  const escape = item.escapes.more;
  return escape === null ? null : escapeButton(escape, L.more, escape.via === "conductor");
}

// True for a risky or a protected item, which is answered only by a deliberate tap on the item screen (S6.7).
function isRiskyOrProtected(item: Item): boolean {
  return item.risk.level === "risky" || item.risk.level === "protected";
}

// The line an item reads on once it has left the stream or settled: the gateway's reason, else its receipt's line.
// The reason of an item that an answer of one option closed, his own from the app or an approval of hera's, names
// what was answered by its label where the page holds it, in the same words as the item's row of Read
// (`answerSaid`), so that the screen a row opens says what the row said. A receipt's line is hera's as it stands.
// And an item that she closed as her walk of a task list's review stopped reads her line of that, the receipt's,
// whatever reason it closed under: `Superseded` says nothing of his Confirm, which confirmed nothing (CC-176;
// `walkEndedOf`).
function settledLine(item: Item): string {
  const stopped = walkEndedOf(item);
  if (stopped !== null) return stopped;
  return item.reason === null ? item.answer?.receipt.text ?? "" : answerSaid(item, item.reason.text);
}

// The bar of `item`, by the first rule that applies (S6.4, S6.8, C1.2, CC-12).
// `shownVersion` is the version the screen shows, null before it shows one,
// and `local` the device's own marks.
//
// 0. Rule 7's first half, before every other: an item the flow has a write on
//    its way to, in `local.sending`, is `settled` on the line the flow carries
//    for it, `local.sendingLines`: `Sending {key}` for an answer, and the
//    write's own line without its Undo for any other held write, whose Undo
//    is the strip's. Without a carried line, it reads `Sending {key}` with
//    the key of the app's answer the item names while that answer is held or
//    on its way, else `Sending`. hera takes an item whose write is held out
//    of the stream (C1.4), so this comes before rule 1, which would read it
//    resolved on a receipt's line whose Undo has no control.
// 1. Out of the stream: `resolved`, on the gateway's reason, else on its
//    receipt's line, with Next as the primary button (S6.8), the device's
//    marks or not.
// 2. A shown version that hera served with another digest than the item's:
//    `changed`, the device's marks or not, so that John sees the new version
//    (S6.8).
// 3. An item the device cannot act on (deviceCanAct, the one source of these
//    conditions for every path to an answer): a value this build does not
//    know needs the pane, with C11.1's `Answer in the pane.`; the gateway's
//    `needs_pane` mark needs it with the mark's line; a withheld item is
//    `loading`, with hera's line where she refused the last read of it,
//    `refusedRead`; and an item with no document to digest needs the pane
//    with `Answer in the pane.` again. But a question of Pi's question bridge,
//    as a row's copy holds it until the item is read whole, is asked at once
//    off that copy (`asksMeanwhile`; CC-246), and a press that sends reads the
//    item whole first.
// 4. `uncertain` or `not_applied`: `settled`, on the gateway's reason, else
//    on its receipt's line, and `toSession` where a session asks the item.
//    Being re-read: `settled`, on `Changed in the pane: re-reading`.
// 5. A notice: `notice`, with its Chat, enabled as rule 8 enables an options
//    bar's. The notice of an answer that was not delivered has what it is
//    about with it, from `about`, the copy the device holds of the question
//    it names, null where it holds none (C8.21; J90).
// 6. A steward question whose options are all disabled: `stewardNotReady`,
//    under its first option's reason, in the style its options would take.
// 7. Queued, in place of the answers the item would otherwise offer: one in
//    `local.queued` is `settled` on `Queued: sends when hera answers`, and
//    one whose answer waits under the review line on its line there,
//    `local.reviewLines`. The row offers no answer, and a second answer would
//    be refused. Then a question whose session he has flagged (`isFlagged`;
//    J274): it needs the pane, on the flag's own line, and none of its
//    answers is offered, whatever its host.
// 8. Otherwise `options`. Past four options the buttons are the first three,
//    then the first recommended option when it is not among them, else the
//    fourth, and the sheet lists them all. A risky or protected yes/no puts
//    its refusing option first, its key unchanged. Reply is `Reply (letter,
//    condition)` for a steward's condition, Chat is `Chat (No, then chat)`
//    for that `via`, and a steward question has More. Reply is enabled
//    exactly when replyAction gives it an action: a steward's condition or
//    the router's free text (C1.2). Chat is enabled exactly when chatAction
//    gives it one: the conductor or a discussion, Chat about this or No, then
//    chat (C1.2, C3.3). Beside a live Reply for a typed answer (C8.19) a
//    disabled Chat is left out, so that the one live control stands alone.
//    More is enabled only when the gateway enables it and its `via` is the
//    conductor. An enabled escape the app does not carry out, a `via` the
//    contracts list for it or none, is disabled. A `via` outside the
//    escape's own list is a value this build does not know, which rule 3 has
//    sent to the pane.
//
// And where `hostDown`, the item's host being one `health.hosts` marks
// unreachable: the bar that rule 8 would give is `unreachable` instead, on
// hera's own line for the refusal, with rule 8's bar as its `answers`. Every
// rule before it stands as it is: what they say of the item is true of it
// whatever its host, and none of them offers an answer hera would refuse for
// the host.
export function answerBar(item: Item, shownVersion: Item | null, size: TypeSize, local: LocalState, about: Item | null = null, hostDown: boolean = false,
  refusedRead: string | null = null): AnswerBar {
  if (local.sending.has(item.id))
    return { type: "settled", line: local.sendingLines.get(item.id) ?? L.sending(sendingKey(item)) };
  if (item.stream === null) return { type: "resolved", line: settledLine(item) };
  if (shownVersion !== null && !sameServedDigest(shownVersion, item)) return { type: "changed" };
  if (!deviceCanAct(item) && !asksMeanwhile(item)) {
    if (hasUnknownValues(item)) return { type: "needsPane", reason: L.answerInThePane };
    if (item.marks.needs_pane !== null) return { type: "needsPane", reason: item.marks.needs_pane };
    if (item.withheld) return refusedRead === null ? { type: "loading" } : { type: "loading", refused: refusedRead };
    return { type: "needsPane", reason: L.answerInThePane };
  }
  if (item.state === "uncertain" || item.state === "not_applied")
    return { type: "settled", line: settledLine(item), ...(paneSession(item) === null ? {} : { toSession: true as const }) };
  if (item.marks.rereading) return { type: "settled", line: L.changedInThePane };
  if (item.kind === "notice") {
    const undelivered = undeliveredOf(item, about);
    return { type: "notice", chat: chatButton(item), ...(undelivered === null ? {} : { undelivered }) };
  }
  // A series of Pi's question bridge that the page cannot ask a question at a time: one with no form, as a gateway before CC-245 serves it, or whose
  // form does not say the bridge's own block (`wholeQuestions`). He is told where to answer it, for no screen of the page asks it.
  if (item.direct !== undefined && askedQuestion(item.direct.spec) === null && !answersWhole(item, local.stepwise)) return { type: "needsPane", reason: L.answerInThePane };

  const options = item.options ?? [];
  const isSteward = item.source === "steward";
  const more = isSteward ? moreButton(item) : null;
  // A question that takes several lists every option, in the producer's order: each is a box to check, and none is left to a sheet.
  const several = takesSeveral(item);
  const buttons = several ? options.map(barButton) : barButtons(options, item.kind === "yesno" && isRiskyOrProtected(item));
  const first = options[0];
  if (isSteward && first !== undefined && options.every((option) => !option.enabled))
    return { type: "stewardNotReady", reason: first.disabled_reason ?? L.answerInThePane, buttons, more, style: styleOf(buttons, size) };
  if (local.queued.has(item.id)) return { type: "settled", line: local.reviewLines.get(item.id) ?? L.queued };
  if (isFlagged(item, local)) return { type: "needsPane", reason: L.flaggedNoAnswer };
  const submits = item.form !== null && item.form.review && options.length === 1;
  // Where a typed answer's Reply is live (C8.19), a Chat that is disabled is left out: the one live control stands alone.
  const reply = replyButton(item), chat = chatButton(item);
  const chatShown = reply !== null && reply.enabled && isTypedAnswer(item) && chat !== null && !chat.enabled ? null : chat;
  // A question that only his words answer (`takesWords`; J189, CC-166): the bar says so, `words`, and the item's own
  // screen then draws the field of his answer in the answers' place, with its Send, and no Reply under nothing
  // (ui/item/AnswerBar.tsx). A screen that hands the bar no field, a chat's pinned panel and a detail's, draws its
  // Reply as before, which opens the sheet there.
  const words = takesWords(item) && reply !== null && reply.enabled;
  // A form that hera takes whole, where this bar offers an answer of its step, an option to choose or his words to type: its own screen
  // asks its questions in this bar's place (`whole`). Not once hera has refused the form whole, after which its steps answer it. Of a series of
  // Pi's question bridge every question has an answer to offer (`wholeQuestions`), his own words in their box among them (CC-246).
  const typed = reply !== null && reply.enabled && isTypedAnswer(item);
  const whole = answersWhole(item, local.stepwise) && (buttons.some((button) => button.enabled) || typed || isBridged(item));
  // A poll of a message's suggested replies offers his own words as `Submit custom response`, in the place of its Reply (CC-234; J265).
  const custom = customReply(item);
  const answers: OptionsBar = { type: "options", buttons, moreSheet: options.length > 4 && !several ? options.map(barButton) : null, reply: custom ? null : reply, chat: chatShown,
    more, style: styleOf(buttons, size), armed: isRiskyOrProtected(item), ...(submits ? { submit: true as const } : {}), ...(words ? { words: true as const } : {}),
    ...(several ? { several: true as const } : {}), ...(whole ? { whole: true as const, ...(item.form?.steps === 2 ? { one: true as const } : {}) } : {}),
    // The box of the session's question stands at its empty editor: a tap is sent as the option's label, typed (J237, CC-196).
    ...(tapsAreTyped(item) && !several && !whole && !words ? { typedTaps: true as const } : {}),
    // A question of Pi's question bridge that one tap answers and that allows more than a tap gives: those, each behind a control (CC-226);
    // and a poll of suggested replies, his words behind `Submit custom response` (CC-234).
    ...(custom ? { custom: true as const } : beyondBar(item)) };
  return hostDown ? { type: "unreachable", line: L.unreachableAnswerWhenBack(item.asker.host), answers } : answers;
}

// Whether `item`, a question of Pi's question bridge as a row's copy holds it, without the bridge's block (`readsBridgeFirst`), is asked by its
// screen off that copy, before it has been read whole (CC-246; until then its screen said `Answer at the terminal` for the time of that read): a
// series of several questions, as any form is, whose presses keep until the last; and a question of one, a form of one question among them, whose
// first press sends, where it is routine. What a risky or protected one decides, as the call that pi-warden asks about, comes with the read, and
// no button of it is live before.
function asksMeanwhile(item: Item): boolean {
  return readsBridgeFirst(item) && ((item.form !== null && item.form.steps > 2) || item.risk.level === "routine");
}

// What the bar of `item` offers beside its taps, where it is a question of Pi's question bridge that one tap answers (`tapsDirect`), or one of a
// series of them, whatever it takes (`stepItem`; CC-246): the controls that the question its screen asks allows (`beyondTaps`), each flag
// present only where it is set; nothing for any other item.
function beyondBar(item: Item): Pick<OptionsBar, "custom" | "note" | "skips"> {
  const beyond = item.direct !== undefined && (tapsDirect(item) || item.form !== null) ? beyondTaps(item.direct.spec) : null;
  if (beyond === null) return {};
  return { ...(beyond.custom ? { custom: true as const } : {}), ...(beyond.note ? { note: true as const } : {}), ...(beyond.skip ? { skips: true as const } : {}) };
}

// The key that the app's answer to `item` is said by while it is held or on its way, of an answer of several its keys joined; null with none.
function sendingKey(item: Item): string | null {
  const answer = appAnswerOnItsWay(item);
  return answer === null ? null : answerKey(answer);
}

// Whether `bar` takes the boxes of a choice of several where a screen keeps them (`several`): the bar itself, or the one an
// unreachable host's bar keeps the room of.
export function takesBoxes(bar: AnswerBar): boolean {
  const answers = bar.type === "unreachable" ? bar.answers : bar;
  return answers !== null && answers.type === "options" && answers.several === true;
}

// Whether `bar` has the field of a typed answer in its answers' place where a screen keeps one (`words`): the bar
// itself, or the one an unreachable host's bar keeps the room of.
export function takesField(bar: AnswerBar): boolean {
  const answers = bar.type === "unreachable" ? bar.answers : bar;
  return answers !== null && answers.type === "options" && answers.words === true;
}

// The one reason that `buttons` share for standing disabled: where there are some, every one is disabled, each has a
// reason and all have the same; else null. A box at its editor of a typed answer, none of whose options hera types
// (`tapsAreTyped` otherwise; CC-196), gives every option her one line for it (CC-168), which the bar then says once
// under the options and not under each.
export function oneReason(buttons: readonly OptionButton[]): string | null {
  const first = buttons[0];
  if (first === undefined || first.disabledReason === null) return null;
  return buttons.every((button) => !button.enabled && button.disabledReason === first.disabledReason) ? first.disabledReason : null;
}

// `bar` as the screen lays it over its own head, a part of no height, while
// the bar John saw is kept in its place (`KeptBar.seen` of screenModel.ts):
// an unreachable host's bar is its line alone there, with no room for
// answers, which stand kept where he saw them. Every other bar is itself.
export function overTheHead(bar: AnswerBar): AnswerBar {
  return bar.type === "unreachable" ? { ...bar, answers: null } : bar;
}

// The line above `bar`'s options for `item` while hera cannot be reached,
// `offline`: C11.7's `Offline: sends within 10 min of reconnecting` for an
// answer that may wait in the outbox, routine and not a Positron item's, and
// C11.1's `risky_outbox` line for any other, which the flow refuses offline
// (S9.5). Null for a bar that offers no options, and while hera is heard.
export function offlineLine(bar: AnswerBar, item: Item, offline: boolean): string | null {
  // A question that only his words answer offers no option: its typed answer is a Reply, which waits in no outbox and is kept as his draft instead.
  if (!offline || bar.type !== "options" || bar.words === true) return null;
  // An answer of several options waits in no outbox either (CC-179), and is refused offline as a risky one is.
  return item.risk.level === "routine" && !item.positron && !takesSeveral(item) ? L.offlineSends : L.riskyOutbox;
}

// The option buttons the panel shows on an options bar (S6.2, S6.4, S6.7):
// the bar's, and with them the option a key has armed, `armedKey`, when only
// the sheet of every option lists it, in its place in the producer's order. A
// digit arms an option past the four the bar shows as it arms one of them,
// and the panel shows the option Return would answer. Every other bar has
// none.
export function optionButtons(bar: AnswerBar, armedKey: string | null): OptionButton[] {
  if (bar.type !== "options") return [];
  const sheet = bar.moreSheet;
  if (armedKey === null || sheet === null || bar.buttons.some((button) => button.key === armedKey)) return bar.buttons;
  const place = sheet.findIndex((button) => button.key === armedKey);
  const armed = sheet[place];
  if (armed === undefined) return bar.buttons;
  // The bar's buttons stand in the sheet's order, the producer's: the armed option goes after those before it there.
  const before = bar.buttons.filter((shown) => {
    const at = sheet.findIndex((button) => button.key === shown.key);
    return at !== -1 && at < place;
  }).length;
  return [...bar.buttons.slice(0, before), armed, ...bar.buttons.slice(before)];
}

// The bar `bar` of a question of a form that the screen asks itself, where he has come back to it, with his kept answer to it,
// `kept`, drawn as his (J255): the option he chose (`OptionButton.chosen`), on the bar and in the sheet of every option; and, of
// a series of Pi's question bridge, the control he answered it by beside its options (`given`; CC-246). A question of several
// shows his choice by its boxes. The bar as it is where he has not answered it, and for a bar that offers no options.
export function chosenOn(bar: AnswerBar, kept: FormAnswer | undefined): AnswerBar {
  if (kept === undefined || bar.type !== "options") return bar;
  const given = "skip" in kept ? "skip" : "choices" in kept && kept.comment !== undefined ? "note" : "text" in kept && bar.custom === true ? "custom" : undefined;
  const chosen = "choice" in kept ? kept.choice : "choices" in kept && bar.several !== true ? kept.choices[0] : undefined;
  const mark = (buttons: readonly OptionButton[]): OptionButton[] => (chosen === undefined ? [...buttons] : buttons.map((button) => ({ ...button, chosen: button.key === chosen })));
  return { ...bar, buttons: mark(bar.buttons), moreSheet: bar.moreSheet === null ? null : mark(bar.moreSheet), ...(given === undefined ? {} : { given }) };
}

// Whether the panel offers its Context button, which opens the context in a
// sheet (S6.2): at the large size, where the bar is laid out at full width
// and the panel may cover the context; and whenever the window is short,
// `compactHeight`, as a phone's is in landscape, where a panel of a few
// options leaves the context almost no room. Only an options bar offers it.
//
// And an unreachable host's bar that keeps its answers' room, by those
// answers: the panel is laid out as it will be once the host is back, the
// button stands where it will stand, and is live meanwhile.
export function offersContext(bar: AnswerBar, compactHeight: boolean): boolean {
  const laid = bar.type === "unreachable" ? bar.answers : bar;
  return laid !== null && laid.type === "options" && (laid.style === "fullWidth" || compactHeight);
}
