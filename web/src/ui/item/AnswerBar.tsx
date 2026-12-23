// The answer bar (S6.4, S6.7, S6.8; the look-and-feel addendum, 4.1 and
// 4.12): what the pinned panel offers under the question, one drawing for
// each bar core gives (item/answerBar.ts).
//
// - options: the offline line over them while hera cannot be reached, in
//   room that is there always (OfflineRoom); the
//   option buttons in the bar's layout, each with its key, its whole label
//   and the first line of its description, the recommended one filled and
//   marked, every one in the danger's outline on a risky or protected item,
//   a disabled one with the gateway's reason under it; `More options` past
//   four, which waits as the options do, since its press is refused for as
//   long and its sheet's options are theirs; on a question of Pi's question
//   bridge that allows more than its one tap gives (CC-226), `Submit custom
//   response`, `Skip this question` and `Answer with a note`, each where the
//   bar says the question allows it (`custom`, `skips`, `note`), each waiting
//   as the options do, and so after the boxes of one that takes several
//   (CC-246); Reply, Chat and More, each
//   only where it is enabled; and, where the panel offers it,
//   the Context button. While a key has armed an option (S6.7) that option
//   is drawn armed, the confirming control stands beside the options, and a
//   reader of the page is told at once which option Return would send.
// - stewardNotReady: the reason, the options disabled under it, and More.
// - needsPane: `Answer in the pane`, the reason, the Pane button, and Not a
//   question one tap away, where the screen offers it.
// - notice: Next, and Chat where the session can take one. The notice of an
//   answer that was not delivered (C8.21; J90) has, over them, the question's
//   words where the device holds them, the answer that was not delivered,
//   and its two acts: Try again, the filled one, and Answer differently;
//   its Next is then a plain button beside them.
// - settled, resolved: the line in the answers' place, and Next for an item
//   that left the stream, where the screen offers it. Under the line of an
//   answer that settled uncertain or not applied on an item a session asks
//   (`toSession`): that session's Terminal view and Chat with the session,
//   each where the screen hands its press.
// - unreachable: hera's line for an answer to an item on a host she cannot
//   reach, in the answers' place, and no answer. The answers' room is kept
//   under it, the bar the item offers once its host is back laid out there
//   and neither seen nor reachable (AnswersRoom), so that their coming moves
//   nothing of the panel or of what stands under it; the Context button,
//   where the panel offers it, is live in that room, where it will stand.
// - changed: the one button, `Changed \u00B7 Show new version`.
// - loading: `Positron item`, where the text will be. Where hera refused
//   the read of that text (`refused`): her line in its place, in the same
//   box, and the session's Terminal view under it, where the screen hands
//   its press. The room of that button is kept under the wait's line too,
//   so that the refusal's coming moves nothing.
//
// An option's press is a deliberate tap on a labelled button, which answers
// (S6.7): the armed look is the keyboard's alone. A control whose press
// opens a sheet does nothing where its opener is not handed in, and hands
// its opener the press, whose control takes the focus back when the sheet
// closes. Every word is the gateway's or a line of core's; it is a function
// of its props and keeps nothing.
//
// The bar is drawn from what it is handed, so that a chat's pinned panel
// draws it for a question no pass walks (ui/chat/PinnedQuestions.tsx): that
// screen hands it the bar as core pins it, and no hand for what it does not
// offer there.
import { h } from "preact";
import type { ComponentChildren, JSX, VNode } from "preact";
import { oneReason, optionButtons } from "../../core/item/answerBar";
import type { TypedState } from "../../core/item/replyText";
import type { AnswerBar as Bar, EscapeButton, OptionButton, OptionsBar, PanelStyle, Undelivered } from "../../core/item/answerBar";
import * as L from "../../core/lines";
import { Button } from "../look/Button";
import type { Busy, ButtonVariant } from "../look/Button";
import { returnStep } from "./returnSends";

// What the bar's controls do. Each is the screen's; one that is not given leaves its control with nothing to do.
export interface BarActions {
  // A tap on the option of this key, `clicks` the click's count as the browser gives it (the event's `detail`).
  answer: (key: string, clicks: number) => void;
  // The confirming control beside an armed option.
  confirm: () => void;
  // Reply and Chat, each given its press: either may open a sheet.
  reply?: (event: MouseEvent) => void;
  chat?: (event: MouseEvent) => void;
  // A steward question's More.
  more: () => void;
  // The sheet of every option, past four, given its press.
  moreOptions?: (event: MouseEvent) => void;
  // On the bar of a question of Pi's question bridge that allows more than its options give (CC-226, CC-246): `Submit custom response`, the box
  // of his words in the bar's place (the bar's `custom`); `Skip this question`, which answers it skipped at once (`skips`), given its click's
  // count; and `Answer with a note`, the bridge's editor in the bar's place (`note`). On a poll of suggested replies (CC-234) `Submit custom
  // response` opens the sheet of his words, and is given its press.
  custom?: (event: MouseEvent) => void;
  skipAnswer?: (clicks: number) => void;
  note?: () => void;
  // The Context button: the context comes in front of the panel, or goes back behind it.
  context: () => void;
  // The pane of the session that asks the item; null for an item no session asks.
  pane: (() => void) | null;
  // Not a question, on an item that needs the pane; null where the screen offers none, and the bar then draws none.
  notAQuestion: (() => void) | null;
  // Next, on a bar that offers it; null where the screen offers none, and the bar then draws none.
  next: (() => void) | null;
  // The one button of a bar that says the item changed.
  showNewVersion: () => void;
  // The two acts of the notice of an answer that was not delivered (C8.21; J90); where the screen gives none, the bar draws neither.
  redeliver?: (act: "redeliver" | "reanswer") => void;
  // Chat with the session that asks the item, under the line of an answer that settled uncertain or not applied; where the screen gives none, the bar draws none.
  sessionChat?: () => void;
}

// The field of a typed answer, on the bar of a question that only John's words answer (the bar's `words`; J189,
// CC-166), as the item's own screen hands it: the text and what core says of it (`typedState`), whether a Send is
// out, hera's question whether the text goes as a command, and the hands. `room` is set on the bar he pressed on
// while it is kept in its place, inert: the field is drawn as it stood, under no name a test or a key could find.
export interface TypedField {
  text: string;
  sending: boolean;
  state: TypedState;
  // hera's question whether the text goes as a command, in her words or the page's; null while she asks none.
  command: string | null;
  room?: boolean;
  // The field's text is now this; what the screen kept of it is given back, and is what the field then shows.
  onType: (text: string) => string;
  // Send, by his press on it (`screen`) or by Return in the field (`keyboard`).
  onSend: (path: "screen" | "keyboard") => void;
  onCommand: (yes: boolean) => void;
}

// The boxes of a choice of several, on the bar of a question that takes several of its options (the bar's `several`;
// CC-179, J202), as the item's own screen hands them: the question, which names the group for a reader of the page; the
// keys of the options checked; whether his boxes were cleared because the options are others now; whether the question
// is a step of a form, whose one button is then its Next; and the hands. `room` is set on the bar he pressed on while it
// is kept in its place, inert: the boxes are drawn as they stood, under no name a test or a key could find.
export interface Boxes {
  question: string | null;
  checked: readonly string[];
  cleared: boolean;
  step: boolean;
  room?: boolean;
  // The box of the option of this key was pressed: whether it is checked now.
  onToggle: (key: string) => boolean;
  // Submit, `clicks` the click's count as the browser gives it (the event's `detail`).
  onSubmit: (clicks: number) => void;
}

export interface AnswerBarProps {
  bar: Bar;
  // The item the bar is of, by id: the ids of its reasons are made of it.
  itemId: string;
  // The line over the options while hera cannot be reached; null otherwise.
  offlineLine: string | null;
  // The key of the option a key has armed; null while none is.
  armedKey: string | null;
  // Whether the panel offers its Context button, and whether the context is in front now.
  contextOffered: boolean;
  contextFront: boolean;
  // A write the screen started is under way, or the controls only wait their settle time (Button.tsx, `Busy`): the controls that start one wait.
  busy: Busy;
  actions: BarActions;
  // The field of a typed answer, where the screen keeps one for the bar's item; a screen that keeps none draws the bar's Reply instead.
  field?: TypedField;
  // The boxes of a choice of several, where the screen keeps them for the bar's item; a screen that keeps none draws the options as words.
  boxes?: Boxes;
}

// The options' box. Its layout is the attribute `data-style`, which the
// look's sheet selects on; the element is made by `h`, since that attribute's
// name written in a tag reads to the policy's scan as the style attribute.
function OptionsBox({ layout, room, children }: { layout: PanelStyle; room?: boolean; children: ComponentChildren }): VNode {
  const named: Record<string, string> = room === true ? { "data-style": layout } : { "data-style": layout, "data-testid": "bar-options" };
  const attributes: JSX.HTMLAttributes<HTMLDivElement> = { ...named, "class": "panel-options" };
  return h("div", attributes, children);
}

// The id of the line that says why the option of `key` is disabled, which its button names as its description.
function reasonId(itemId: string, key: string): string {
  return "option-reason-" + itemId + "-" + key;
}

// One option, on the bar and in the sheet of every option: its key, its
// label whole, the first line of its description, and the mark of the
// recommended one. It is named as a row's answer is, `Answer 1: File (2)
// only, recommended`. On a risky or protected item it has the danger's
// outline, and never the fill of the recommended one. `testid` says where it
// stands, and `reason` is the id of the line that says why it is disabled,
// where it has one. The one option of a form's review, which submits what
// its steps chose (`submit`), has the fill too: it is the step's one act.
// On a question of a form that the screen asks itself, which he answered
// with one of its options and has come back to, that option is pressed and
// every other is not (`chosen`; J255): what he chose shows where he would
// choose again. Its press hands on the click's count (the event's `detail`).
export function Option(props: { option: OptionButton; testid: string | undefined; reason: string | undefined; risky: boolean; armed: boolean; disabled: boolean; busy: Busy;
  submit?: boolean; onAnswer: (key: string, clicks: number) => void }): VNode {
  const { option } = props;
  const variants: readonly ButtonVariant[] = props.risky ? ["danger"] : option.recommended || props.submit === true ? ["primary"] : [];
  const stopped = props.disabled || !option.enabled;
  return (
    <Button variants={variants} testid={props.testid} data={{ key: option.key, recommended: option.recommended ? "true" : "false" }} armed={props.armed}
      name={L.answerAction(option.key, option.label, option.recommended)} disabled={stopped} busy={props.busy} describedBy={props.reason} pressed={option.chosen}
      onClick={(event) => props.onAnswer(option.key, event.detail)}>
      <span class="item-option-key">{option.key}</span>
      <span class="item-option-text">
        <span class="item-option-label">{option.label}</span>
        {option.detail !== null && <span class="item-option-detail">{option.detail}</span>}
      </span>
      {option.recommended && <span class="item-option-mark" aria-hidden="true">&#9733;</span>}
    </Button>
  );
}

// The options in their box, each disabled one's reason directly under it. As
// a room (`room`), the box and its parts are laid out the same and carry no
// name a test or a key's press could find them by, nor an id.
// Where the options share one reason that the bar says once under their box (`shared`, the id of that line), each
// option is described by it and none has a line of its own.
function Options(props: { buttons: readonly OptionButton[]; layout: PanelStyle; itemId: string; risky: boolean; armedKey: string | null; disabled: boolean; busy: Busy;
  submit?: boolean; room?: boolean; shared?: string | null; onAnswer: (key: string, clicks: number) => void }): VNode {
  const room = props.room === true, once = props.shared !== undefined;
  return (
    <OptionsBox layout={props.layout} room={room}>
      {props.buttons.map((option) => [
        <Option key={option.key} option={option} testid={room ? undefined : "option"}
          reason={once ? props.shared ?? undefined : room || option.disabledReason === null ? undefined : reasonId(props.itemId, option.key)} risky={props.risky}
          armed={props.armedKey === option.key} disabled={props.disabled} busy={props.busy} submit={props.submit} onAnswer={props.onAnswer} />,
        !once && option.disabledReason !== null && (
          <p key={"reason-" + option.key} class="option-reason" id={room ? undefined : reasonId(props.itemId, option.key)} data-testid={room ? undefined : "option-reason"}>{option.disabledReason}</p>
        ),
      ])}
    </OptionsBox>
  );
}

// Reply, Chat or More: a quiet button, drawn only where the escape can be used. John, 2026-12-03, of a
// several-questions box whose Reply and Chat hera had disabled ("A typed answer: answer at the terminal"): "The
// "Reply" and "Chat" buttons under the green numbered buttons are not doing anything." A control he cannot use is not
// drawn (J123's rule, for a control as for a row): no button, and no line under it.
function Escape(props: { which: "reply" | "chat" | "more"; button: EscapeButton | null; busy: Busy; onPress: ((event: MouseEvent) => void) | undefined }): VNode | null {
  const { which, button } = props;
  if (button === null || !button.enabled) return null;
  return (
    <div class="item-escape">
      <Button variants={["quiet"]} testid={"escape-" + which} busy={props.busy} onClick={props.onPress}>
        {button.title}
      </Button>
    </div>
  );
}

// What a question of Pi's question bridge offers beside its options or its boxes, each where the bar says that the question allows it (CC-226,
// CC-246), after them and in this order; and the one he answered it by drawn as pressed, where he has come back to it (`given`). With no
// `actions` they are a room: each in its place, disabled and under no name.
function Beside({ bar, busy, actions }: { bar: OptionsBar; busy: Busy; actions: BarActions | null }): (VNode | false)[] {
  const control = (which: "custom" | "skip" | "note", offered: boolean, testid: string, words: string, onPress: ((event: MouseEvent) => void) | undefined): VNode | false => offered && (
    <Button key={testid} variants={["quiet"]} testid={actions === null ? undefined : testid} busy={busy} disabled={actions === null} pressed={bar.given === which ? true : undefined}
      onClick={actions === null ? undefined : onPress}>{words}</Button>
  );
  return [
    control("custom", bar.custom === true, "custom-response", L.submitCustomResponse, actions?.custom),
    control("skip", bar.skips === true, "skip-answer", L.direct.skip, (event) => actions?.skipAnswer?.(event.detail)),
    control("note", bar.note === true, "answer-with-note", L.answerWithANote, () => actions?.note?.()),
  ];
}

// A bar's line in the answers' place: a quote, which a reader of the page hears as it comes.
function Line({ line }: { line: string }): VNode {
  return <p class="quote" role="status" data-testid="bar-line">{line}</p>;
}

// Next: the filled button of its bar, but beside the acts of a notice that has its own (`plain`).
function Next({ onNext, busy, plain }: { onNext: () => void; busy: Busy; plain?: boolean }): VNode {
  return <Button variants={plain === true ? ["quiet"] : ["primary"]} testid="bar-next" busy={busy} onClick={onNext}>{L.next}</Button>;
}

// What the notice of an answer that was not delivered is about: the
// question's words, where the device holds them, and the answer.
function NotDelivered({ about }: { about: Undelivered }): VNode | null {
  if (about.question === null && about.key === null) return null;
  return (
    <div class="quote" data-testid="bar-undelivered">
      {about.question !== null && <p data-testid="bar-undelivered-question">{about.question}</p>}
      {about.key !== null && <p class="label" data-testid="bar-undelivered-answer">{about.key === L.formAnswers ? L.yourAnswers : L.yourAnswer(about.key, about.label)}</p>}
    </div>
  );
}

// The room of the line that says what an answer does while hera cannot be reached, over the options, with the line
// in it while she cannot. The room is there always, as tall as the taller of the two lines it may hold, each laid
// out in it unseen: on a phone whose network drops and returns the line came and went in room of its own, and every
// option stood a line lower while hera was lost, the first where the second had stood (read in webkit-phone,
// 2026-12-03, under John's hard stop of that day: nothing under his pointer changes but by his own act).
//
// The same room holds, while hera is heard, the one line that says what a tap does where it is not what a tap does
// elsewhere (`typed`, the bar's `typedTaps`; J237, CC-196): the box of the session's question stands at its editor
// of a typed answer, and a tap is sent as the option's label, typed. That box goes to its editor and back to its
// list at the terminal, under him, so the line comes and goes in room that is there already and no option moves.
// It is shorter than either line that sizes the room. The offline line takes the room while hera cannot be
// reached: what an answer given then does is that line's to say.
function OfflineRoom({ line, room, typed }: { line: string | null; room?: boolean; typed?: boolean }): VNode {
  return (
    <div class="item-bar-offline" data-testid={room === true ? undefined : "bar-offline-room"}>
      <p class="quote" aria-hidden="true">{L.offlineSends}</p>
      <p class="quote" aria-hidden="true">{L.riskyOutbox}</p>
      {line !== null && <p class="quote" data-tone="attention" data-testid="bar-offline">{line}</p>}
      {line === null && typed === true && <p class="quote" data-testid="bar-typed-taps">{L.tapIsTyped}</p>}
    </div>
  );
}

// The answers' room of an unreachable host's bar: the parts of the bar the
// item offers once its host is back, `answers`, in that bar's own order and
// layout, so that each box is where it will be. The look's sheet shows none
// of them (`.item-bar[data-away]` of item.css): what is not seen is neither
// reached by a pointer nor given the focus nor read out. Each control is
// disabled besides, takes no press, and has no name by which a key's press
// or a test could find it. Not so the Context button, where the panel
// offers it: it is the bar's own, seen and live, and stands where the
// answers' bar will have it, so that the context can be read while the host
// is away and the button does not move when it is back.
function AnswersRoom(props: { answers: OptionsBar; itemId: string; contextOffered: boolean; contextFront: boolean; onContext: () => void; field?: TypedField;
  boxes?: Boxes }): VNode[] {
  const { answers } = props;
  const nothing = (): void => undefined;
  // The room of a question that only his words answer is the field's, as it stands, where the screen keeps one.
  if (answers.words === true && props.field !== undefined) {
    return [
      ...Words({ bar: answers, itemId: props.itemId, field: { ...props.field, room: true }, busy: false }),
      <div key="escapes" class="item-escapes">
        {props.contextOffered && <Button variants={["quiet"]} testid="context-button" pressed={props.contextFront} onClick={props.onContext}>{L.context}</Button>}
      </div>,
    ];
  }
  const kept = (button: EscapeButton | null): VNode | null => (button === null || !button.enabled ? null : (
    <div class="item-escape"><Button variants={["quiet"]} disabled>{button.title}</Button></div>
  ));
  // The room of a question that takes several is its boxes' and its Submit's, as they stand, where the screen keeps them.
  if (answers.several === true && props.boxes !== undefined) {
    return [
      <OfflineRoom key="offline" line={null} room />,
      ...Several({ bar: answers, itemId: props.itemId, boxes: { ...props.boxes, room: true }, busy: false }),
      <div key="escapes" class="item-escapes">
        {Beside({ bar: answers, busy: false, actions: null })}
        {kept(answers.more)}
        {kept(answers.reply)}
        {kept(answers.chat)}
        {props.contextOffered && <Button variants={["quiet"]} testid="context-button" pressed={props.contextFront} onClick={props.onContext}>{L.context}</Button>}
      </div>,
    ];
  }
  return [
    <OfflineRoom key="offline" line={null} room />,
    <Options key="options" buttons={answers.buttons} layout={answers.style} itemId={props.itemId} risky={answers.armed} armedKey={null} disabled busy={false}
      submit={answers.submit} room onAnswer={nothing} />,
    <p key="armed" class="vh" />,
    <div key="escapes" class="item-escapes">
      {answers.moreSheet !== null && <Button variants={["quiet"]} disabled>{L.moreOptions}</Button>}
      {Beside({ bar: answers, busy: false, actions: null })}
      {kept(answers.more)}
      {kept(answers.reply)}
      {kept(answers.chat)}
      {props.contextOffered && <Button variants={["quiet"]} testid="context-button" pressed={props.contextFront} onClick={props.onContext}>{L.context}</Button>}
    </div>,
  ];
}

// The answers' place of a question that only John's words answer (J189, CC-166; John, 2026-12-08: "it's visible in
// the Inbox but I can't actually answer"): one line that says what the session waits for, the field, and its Send,
// the filled button, where an options bar has its options; no empty box of options and no Reply under nothing.
// Under the field a room of two lines, always there, so that what comes into it moves neither the Send beside it
// nor anything under the bar (J117): the text's count once it is near its limit, and why a Send was refused or
// this text cannot be sent, in the danger's tone, which a reader of the page hears as it comes. Send is disabled
// with no text, and with a text that cannot be sent, whose reason then stands in that room. Return in the field
// sends, as in the Reply's sheet (returnSends.ts); the field takes no typing while a Send is out; and it says
// `autocomplete="off"`, as the sheet's does, since it may hold a Positron item's words. hera's question whether
// the text goes as a command stands under it, with its Yes and its No, as in the sheet. Send says how it was
// given: by the key or by his press (a key sends no risky form; item/screenModel.ts, `answerWords`).
function Typed({ field, busy }: { field: TypedField; busy: Busy }): VNode {
  const room = field.room === true, { state } = field;
  const refused = state.line !== null && field.command === null;
  const keyed = (event: KeyboardEvent): void => {
    const step = returnStep(event, state.canSend && busy === false);
    if (step === "leave") return;
    event.preventDefault();
    if (step === "send") field.onSend("keyboard");
  };
  const typed = (event: Event): void => {
    const box = event.currentTarget;
    if (!(box instanceof HTMLTextAreaElement)) return;
    const kept = field.onType(box.value);
    if (box.value !== kept) box.value = kept;
  };
  return (
    <div class="item-typed" data-testid={room ? undefined : "bar-typed"}>
      <p class="quote" data-testid={room ? undefined : "bar-words"}>{L.typedWaits}</p>
      <textarea class="field" data-testid={room ? undefined : "bar-text"} autocomplete="off" rows={3} value={field.text} readOnly={field.sending || room} aria-label={L.typedAnswer}
        aria-describedby={room ? undefined : "bar-text-note"} aria-invalid={refused ? "true" : undefined} aria-busy={field.sending ? "true" : undefined} enterkeyhint="send"
        onKeyDown={room ? undefined : keyed} onInput={room ? undefined : typed} />
      <div class="item-typed-foot">
        <div class="item-typed-note" id={room ? undefined : "bar-text-note"} role="status">
          {state.count !== null && <p class="field-label" data-tone={refused ? "danger" : undefined} data-testid={room ? undefined : "bar-count"}>{state.count}</p>}
          {refused && <p class="field-status" data-tone="danger" data-testid={room ? undefined : "bar-text-line"}>{state.line}</p>}
        </div>
        <Button variants={["primary"]} testid={room ? undefined : "bar-send"} disabled={!state.canSend && !field.sending} busy={field.sending ? true : busy}
          onClick={room ? undefined : () => field.onSend("screen")}>{L.send}</Button>
      </div>
      <div role="status">
        {field.command !== null && (
          <div class="quote" data-tone="attention">
            <p data-testid={room ? undefined : "bar-command"}>{field.command}</p>
            <div class="item-sheet-acts">
              <Button testid={room ? undefined : "bar-command-yes"} disabled={room} onClick={() => field.onCommand(true)}>{L.yes}</Button>
              <Button testid={room ? undefined : "bar-command-no"} disabled={room} onClick={() => field.onCommand(false)}>{L.no}</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// The answers' place of a question that only his words answer, whole: the field, and over it, where the question
// has options, none of which can be chosen (the box of a session's question at its editor of a typed answer, where
// hera types the label of none of them; CC-168, the lead's ruling of 2026-12-08), those options, readable and where an options bar has them, each
// disabled; the one reason they share, hera's line, said once under them and not under each; and then the field
// with its line and its Send, the one control that answers. The room of the offline line stands over the options
// as on an options bar, so that they stand where that bar had them when the box went from its list to its editor
// under him. Options that share no one reason keep each its own under it. As a room (the field's `room`) every
// part is laid out the same and carries no name.
function Words({ bar, itemId, field, busy }: { bar: OptionsBar; itemId: string; field: TypedField; busy: Busy }): VNode[] {
  const room = field.room === true, reason = oneReason(bar.buttons), nothing = (): void => undefined;
  const reasonAt = "options-reason-" + itemId;
  return [
    ...(bar.buttons.length === 0 ? [] : [
      <OfflineRoom key="offline" line={null} room />,
      <Options key="options" buttons={bar.buttons} layout={bar.style} itemId={itemId} risky={bar.armed} armedKey={null} disabled busy={false} room={room}
        {...(reason === null ? {} : { shared: room ? null : reasonAt })} onAnswer={nothing} />,
    ]),
    ...(reason === null ? [] : [<p key="reason" class="option-reason" id={room ? undefined : reasonAt} data-testid={room ? undefined : "bar-options-reason"}>{reason}</p>]),
    <Typed key="typed" field={field} busy={busy} />,
  ];
}

// The answers' place of a question that takes several of its options (CC-179; J202, John's word of 2026-12-09: "a set
// of checkboxes where I check all of the items that I want ... and then a submit button that submits the items that
// I've checked"). Each option is a line of the options' own kind, with a box before its key: a press anywhere on the
// line checks its box, or clears it, and sends nothing. The boxes are a group that the question names, each a
// checkbox of the browser's own, so that Tab goes from box to box and then to Submit, and Space checks the one that
// has the focus. An option that cannot be chosen has its box disabled and hera's reason under it. Under the group,
// Submit, the filled button, which says how many are checked and is disabled with none; beside it the room of one
// line, always there, which says that his boxes were cleared where the options are others now. Checking a box changes
// that box's mark and Submit's words, and moves nothing: Submit has the width of its longest words from the start.
// On the bar of a screen that keeps no boxes (a chat's pinned panel), the options are words under one line that says
// where the question is answered: no button of one option answers a question that takes several.
function Several({ bar, itemId, boxes, busy }: { bar: OptionsBar; itemId: string; boxes: Boxes; busy: Busy }): VNode[] {
  const room = boxes.room === true;
  const count = bar.buttons.filter((option) => option.enabled && boxes.checked.includes(option.key)).length;
  // The box shows what the screen keeps, whatever the press made of it: a press that changed nothing leaves it as it was.
  const pressed = (key: string) => (event: Event): void => {
    const box: unknown = event.currentTarget, now = boxes.onToggle(key);
    if (typeof box === "object" && box !== null && "checked" in box) Reflect.set(box, "checked", now);
  };
  return [
    <fieldset key="boxes" class="item-checks" data-testid={room ? undefined : "bar-checks"} aria-label={boxes.question ?? undefined}>
      {bar.buttons.map((option) => {
        const checked = boxes.checked.includes(option.key);
        const reason = room || option.disabledReason === null ? undefined : reasonId(itemId, option.key);
        return [
          <label key={option.key} class="item-check" data-key={option.key} data-checked={checked ? "true" : "false"} data-enabled={option.enabled ? "true" : "false"}
            data-testid={room ? undefined : "check-row"}>
            <input type="checkbox" class="check" data-testid={room ? undefined : "check"} data-key={option.key} checked={checked} disabled={!option.enabled || room}
              aria-describedby={reason} onChange={room ? undefined : pressed(option.key)} />
            <span class="item-option-key">{option.key}</span>
            <span class="item-option-text">
              <span class="item-option-label">{option.label}</span>
              {option.detail !== null && <span class="item-option-detail">{option.detail}</span>}
            </span>
            {option.recommended && <span class="item-option-mark" aria-hidden="true">&#9733;</span>}
          </label>,
          option.disabledReason !== null && <p key={"reason-" + option.key} class="option-reason" id={reason} data-testid={room ? undefined : "option-reason"}>{option.disabledReason}</p>,
        ];
      })}
    </fieldset>,
    <div key="foot" class="item-several-foot">
      <Button variants={["primary"]} testid={room ? undefined : "bar-submit"} name={L.submitSeveralName(count, boxes.step)} disabled={count === 0 || room} busy={room ? false : busy}
        data={{ count: String(count) }} onClick={room ? undefined : (event) => boxes.onSubmit(event.detail)}>{L.submitSeveral(count, boxes.step)}</Button>
      <p class="option-reason item-several-note" role="status" data-testid={room ? undefined : "bar-cleared"}>{boxes.cleared ? L.severalChanged : null}</p>
    </div>,
  ];
}

export function AnswerBar({ bar, itemId, offlineLine, armedKey, contextOffered, contextFront, busy, actions, field, boxes }: AnswerBarProps): VNode {
  switch (bar.type) {
    case "options": {
      // A form whose answers hera takes whole (the bar's `whole`; J221): its own screen asks its questions itself, in this bar's place, and
      // never draws this bar. On a screen that keeps no form, a chat's pinned panel, the step's options are words that no press answers,
      // under the line that says where the form is answered, and it has no Reply: one answer of one step is not how such a form is answered.
      if (bar.whole === true) {
        return (
          <div class="item-bar" data-testid="bar" data-whole="true">
            <OfflineRoom line={null} />
            <p class="quote" data-testid="bar-reason">{bar.one === true ? L.questionOnItsScreen : L.formOnItsScreen}</p>
            <Options buttons={bar.buttons} layout={bar.style} itemId={itemId} risky={false} armedKey={null} disabled busy={false} onAnswer={() => undefined} />
            <div class="item-escapes">
              {contextOffered && <Button variants={["quiet"]} testid="context-button" pressed={contextFront} onClick={actions.context}>{L.context}</Button>}
            </div>
          </div>
        );
      }
      // A question that takes several of its options: its boxes and Submit, on the screen that keeps them; on any other, its
      // options as words that no press answers, under the line that says where it is answered.
      if (bar.several === true) {
        return (
          <div class="item-bar" data-testid="bar" data-several="true">
            <OfflineRoom line={offlineLine} />
            {boxes !== undefined ? Several({ bar, itemId, boxes, busy }) : [
              <p key="where" class="quote" data-testid="bar-reason">{L.severalOnItsScreen}</p>,
              <Options key="options" buttons={bar.buttons} layout={bar.style} itemId={itemId} risky={false} armedKey={null} disabled busy={false} onAnswer={() => undefined} />,
            ]}
            <div class="item-escapes">
              {Beside({ bar, busy, actions })}
              <Escape which="more" button={bar.more} busy={busy} onPress={actions.more} />
              <Escape which="reply" button={bar.reply} busy={busy} onPress={actions.reply} />
              <Escape which="chat" button={bar.chat} busy={busy} onPress={actions.chat} />
              {contextOffered && <Button variants={["quiet"]} testid="context-button" pressed={contextFront} onClick={actions.context}>{L.context}</Button>}
            </div>
          </div>
        );
      }
      // A question that only his words answer, on the screen that keeps its field: the field in the answers' place.
      if (bar.words === true && field !== undefined) {
        return (
          <div class="item-bar" data-testid="bar" data-words="true">
            {Words({ bar, itemId, field, busy })}
            {contextOffered && (
              <div class="item-escapes">
                <Button variants={["quiet"]} testid="context-button" pressed={contextFront} onClick={actions.context}>{L.context}</Button>
              </div>
            )}
          </div>
        );
      }
      const buttons = optionButtons(bar, armedKey);
      const armed = armedKey === null ? null : buttons.find((button) => button.key === armedKey) ?? null;
      return (
        <div class="item-bar" data-testid="bar">
          <OfflineRoom line={offlineLine} typed={bar.typedTaps === true} />
          <Options buttons={buttons} layout={bar.style} itemId={itemId} risky={bar.armed} armedKey={armedKey} disabled={false} busy={busy} submit={bar.submit}
            onAnswer={actions.answer} />
          <p class="vh" aria-live="assertive">{armed === null ? null : L.armed(armed.label)}</p>
          {armed !== null && <Button variants={["danger"]} testid="bar-confirm" name={L.confirm} busy={busy} onClick={actions.confirm}>{L.returnToConfirm}</Button>}
          <div class="item-escapes">
            {bar.moreSheet !== null && <Button variants={["quiet"]} testid="more-options" busy={busy} onClick={actions.moreOptions}>{L.moreOptions}</Button>}
            {Beside({ bar, busy, actions })}
            <Escape which="more" button={bar.more} busy={busy} onPress={actions.more} />
            <Escape which="reply" button={bar.reply} busy={busy} onPress={actions.reply} />
            <Escape which="chat" button={bar.chat} busy={busy} onPress={actions.chat} />
            {contextOffered && <Button variants={["quiet"]} testid="context-button" pressed={contextFront} onClick={actions.context}>{L.context}</Button>}
          </div>
        </div>
      );
    }
    case "stewardNotReady":
      return (
        <div class="item-bar" data-testid="bar">
          <p class="quote" data-tone="attention" data-testid="bar-reason">{bar.reason}</p>
          <Options buttons={bar.buttons} layout={bar.style} itemId={itemId} risky={false} armedKey={null} disabled busy={busy} onAnswer={actions.answer} />
          <div class="item-escapes">
            <Escape which="more" button={bar.more} busy={busy} onPress={actions.more} />
            {actions.pane !== null && <Button variants={["quiet"]} icon="pane" testid="bar-pane" onClick={actions.pane}>{L.pane}</Button>}
          </div>
        </div>
      );
    case "needsPane":
      return (
        <div class="item-bar" data-testid="bar">
          <div class="quote" data-tone="attention">
            <p class="label">{L.answerInThePaneHeading}</p>
            <p data-testid="bar-reason">{bar.reason}</p>
          </div>
          <div class="item-escapes">
            {actions.pane !== null && <Button variants={["primary"]} icon="pane" testid="bar-pane" onClick={actions.pane}>{L.pane}</Button>}
            {actions.notAQuestion !== null && <Button variants={["quiet"]} testid="bar-noise" busy={busy} onClick={actions.notAQuestion}>{L.notAQuestionAction}</Button>}
          </div>
        </div>
      );
    case "notice": {
      const acts = bar.undelivered === undefined ? undefined : actions.redeliver;
      return (
        <div class="item-bar" data-testid="bar">
          {bar.undelivered !== undefined && <NotDelivered about={bar.undelivered} />}
          <div class="item-escapes">
            {acts !== undefined && <Button variants={["primary"]} testid="bar-redeliver" busy={busy} onClick={() => acts("redeliver")}>{L.tryAgain}</Button>}
            {acts !== undefined && <Button variants={["quiet"]} testid="bar-reanswer" busy={busy} onClick={() => acts("reanswer")}>{L.answerDifferently}</Button>}
            {actions.next !== null && <Next onNext={actions.next} busy={busy} plain={acts !== undefined} />}
            <Escape which="chat" button={bar.chat} busy={busy} onPress={actions.chat} />
          </div>
        </div>
      );
    }
    case "settled": {
      // What he can do about an answer that settled uncertain or not applied (the audit of 2026-12-04: the bar was one line with no control): look at
      // the session's terminal, and chat with the session. Each is drawn where the screen hands its press, and the item has a session (`toSession`).
      const pane = bar.toSession === true ? actions.pane : null, sessionChat = bar.toSession === true ? actions.sessionChat : undefined;
      return (
        <div class="item-bar" data-testid="bar">
          <Line line={bar.line} />
          {(pane !== null || sessionChat !== undefined) && (
            <div class="item-escapes">
              {pane !== null && <Button variants={["quiet"]} icon="pane" testid="bar-pane" onClick={pane}>{L.pane}</Button>}
              {sessionChat !== undefined && <Button variants={["quiet"]} icon="chat" testid="bar-session-chat" busy={busy} onClick={sessionChat}>{L.chatWithSession}</Button>}
            </div>
          )}
        </div>
      );
    }
    case "unreachable":
      return (
        <div class="item-bar" data-testid="bar" data-away={bar.answers === null ? undefined : "true"}>
          {bar.answers !== null && <AnswersRoom answers={bar.answers} itemId={itemId} contextOffered={contextOffered} contextFront={contextFront} onContext={actions.context} field={field} boxes={boxes} />}
          <p class="quote item-bar-away" data-tone="attention" role="status" data-testid="bar-line">{bar.line}</p>
        </div>
      );
    case "resolved":
      return (
        <div class="item-bar" data-testid="bar">
          <Line line={bar.line} />
          {actions.next !== null && (
            <div class="item-escapes">
              <Next onNext={actions.next} busy={busy} />
            </div>
          )}
        </div>
      );
    case "changed":
      return (
        <div class="item-bar" data-testid="bar">
          <Button variants={["primary"]} testid="bar-changed" onClick={actions.showNewVersion}>{L.changedShowNewVersion}</Button>
        </div>
      );
    case "loading": {
      // A read hera refused brings no text (the audit of 2026-12-04, 18): the bar says her line, where it said only that the item is a Positron one,
      // and offers what he can do about it, the session's Terminal view. Its room stands under the wait's line already, not shown.
      const refused = bar.refused ?? null, pane = actions.pane;
      return (
        <div class="item-bar" data-testid="bar">
          {refused === null ? <p class="quote" role="status" data-testid="bar-loading">{L.positronItem}</p>
            : <p class="quote" data-tone="attention" role="status" data-testid="bar-refused">{refused}</p>}
          {pane !== null && (
            <div class="item-escapes">
              {refused === null ? <span class="kept-room" aria-hidden="true" inert><Button variants={["quiet"]} icon="pane" disabled>{L.pane}</Button></span>
                : <Button variants={["quiet"]} icon="pane" testid="bar-pane" busy={busy} onClick={pane}>{L.pane}</Button>}
            </div>
          )}
        </div>
      );
    }
  }
}
