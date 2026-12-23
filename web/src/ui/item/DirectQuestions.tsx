import type { VNode } from "preact";
import type { Shown } from "../../core/item/copies";
import type { Item } from "../../core/wire/item";
import type { Direct, DirectAnswer } from "../../core/wire/direct";
import { DIRECT_BODY_MAX, directBytes, fitsDirect, trimmedAnswers } from "../../core/item/wholeForm";
import { cancel, direct as L, next, reviewQuestion } from "../../core/lines";
import { Button } from "../look/Button";
import { returnStep } from "./returnSends";
import type { Busy } from "../look/Button";

// What the editor shows over a question's choices, read alone, for a question
// that one tap answers (CC-222; John's J245; core's item/wholeForm.ts,
// `tapsDirect`), whose screen is any question's, its answer bar of the
// question's own options and its context: the heading and the question's
// words, each where the item's ask is not it, and the review, which says
// what is decided (pi-warden's is the call itself, as JSON). On a question
// of a series that the screen asks itself (`step`; CC-246) the heading
// stands in the question's own context, and is not said again. Null where
// there is none of them. A function of its props that calls no hook.
export function DirectContext({ direct, ask, step = false }: { direct: Direct; ask: string | null; step?: boolean }): VNode | null {
  const { heading, review, questions } = direct.spec;
  const words = questions[0]?.question;
  const head = heading !== undefined && heading !== ask && !step, said = words !== undefined && words !== ask;
  if (!head && review === undefined && !said) return null;
  return <section class="item-context direct-questions" data-testid="direct-context">
    {head && <h3>{heading}</h3>}
    {review !== undefined && <p class="direct-description" dir="ltr" data-testid="direct-review">{review}</p>}
    {said && <p class="direct-question" data-testid="direct-question">{words}</p>}
  </section>;
}

// The box of his own words, for a question of the bridge that one tap
// answers and that allows them (CC-226; John's word of 2026-12-21: "Only if
// I select the "Submit custom response" button should I then receive a text
// box in which to give that response and submit it."), drawn in the answer
// bar's place once he has pressed that control: the field and its count,
// Cancel and Send, and nothing else, no option to tick and no Review. Send
// sends his words alone, at once, under the hold and its Undo (the screen
// model's `sendCustom`); Cancel brings the answer bar back and sends
// nothing (`cancelOpened`; the second round of CC-226). `text` is his words
// as he typed them, which the screen's model keeps and gives (`entered`;
// CC-236), and `valid` whether the question takes them. Return in the field
// sends, as in the Reply's sheet (returnSends.ts; John's J115), and
// Shift-Return makes a line break. It sends whatever the question's risk, as
// that sheet's does, whose words he has just written (John's choice of
// 2026-12-22, "Return sends everywhere"; CC-236): S6.7's rule that no key
// sends a risky answer is of the keys that choose an option.
//
// On a question of a series that the screen asks itself (CC-246) his words
// are that question's answer: where they only keep it, the next question
// showing (`step`), the button says Next, as under the boxes of any form's
// question. And a question that only his words answer has the box at once,
// with no bar to go back to: no Cancel, and in its place, where the question
// allows a skip, `Skip this question` (`onSkip`, given its click's count),
// pressed where he skipped it and has come back to it (`skipped`). The field
// takes his words while the screen's controls only wait their settle time,
// as when such a question has just come: typing sends nothing. Where he has
// checked boxes of a question of several, which this box now covers, his
// words go with them, and the field names them (`beside`, their labels).
// `onSend` is given its click's count, a key's 0. A function of its props
// that calls no hook.
export function DirectText({ text, limit, valid, busy, risk, step = false, skipped = false, beside = "", onInput, onSend, onCancel, onSkip }: {
  text: string; limit: number; valid: boolean; busy: Busy; risk: string; step?: boolean; skipped?: boolean; beside?: string;
  onInput: (text: string) => void; onSend: (clicks: number) => void; onCancel?: () => void; onSkip?: (clicks: number) => void;
}): VNode {
  const keyed = (event: KeyboardEvent): void => {
    const step = returnStep(event, valid && busy === false);
    if (step === "leave") return;
    event.preventDefault();
    if (step === "send") onSend(0);
  };
  return <section class="item-context direct-questions" data-testid="direct-text" data-alone={onCancel === undefined ? "true" : undefined}>
    <label class="direct-field">{beside === "" ? L.answer : L.additionTo(beside)}
      <textarea value={text} rows={4} autoComplete="off" spellcheck={false} disabled={busy === true} enterkeyhint="send" onKeyDown={keyed}
        onInput={event => onInput(event.currentTarget.value.replace(/\r\n?/g, "\n"))} />
      <small>{L.count(text, limit)}</small>
    </label>
    <div class="direct-actions">
      {onCancel !== undefined && <Button key="cancel" busy={busy} variants={["quiet"]} testid="cancel-direct" onClick={onCancel}>{cancel}</Button>}
      {onSkip !== undefined && <Button key="skip" busy={busy} variants={["quiet"]} testid="skip-answer" pressed={skipped ? true : undefined}
        onClick={(event) => onSkip(event.detail)}>{L.skip}</Button>}
      <Button key="send" busy={busy} variants={[risk === "routine" ? "primary" : "danger"]} disabled={!valid}
        testid="send-direct" onClick={(event) => onSend(event.detail)}>{step ? next : L.send}</Button>
    </div>
  </section>;
}

// The bridge's editor, of the questions of `direct`: `answers` is what he has
// entered of them, null for nothing yet, which the screen's model keeps and
// gives (`entered`), and each change of his is handed to `onAnswers` whole,
// his Clear as null. It holds nothing itself, so that it stands as he left it
// when the screen draws it again, after an Undo, a step to another item or a
// host lost for a moment; and what Send judges and sends is what he entered
// with his words trimmed (`trimmedAnswers`; CC-236). A function of its props
// that calls no hook.
// Never journal drafts. Send binds the answers to the version shown at
// the press (`shown`), and sends them at once, under the hold and its Undo:
// there is no review step (CC-226; John's J255 of 2026-12-21: "I don't
// even want a "Review" button on any of these multi-question forms. Click
// Send should send, never ask me whether I want to submit the questions I
// just selected."). A version that hera serves under another digest is the
// bar's `changed`, under which the editor is not drawn; and what he had
// entered is his again on the new one under the same opening at the same
// level of risk alone (`entered`). Where the editor stands in the answer
// bar's place for a choice and its note (`Answer with a note`), `onCancel`
// is given, and its Cancel brings the bar back and sends nothing; on a
// question of a series that the screen asks itself (CC-246) it is that
// question's alone, its skip is the bar's, and its button says Next where it
// only keeps his answer (`step`).
//
// The editor of several questions at once is what a series had until CC-245
// (John's J270), and is drawn only for the item of a gateway before it,
// which says no `form` for one.
export function DirectQuestions({ direct, shown, answers: entered, busy, risk, step = false, submit, holdMs, onAnswers, onCancel }: {
  direct: Direct; shown: Shown<Item>; answers: readonly DirectAnswer[] | null; holdMs: number; busy: Busy; risk: string; step?: boolean;
  submit: (shown: Shown<Item>, answers: DirectAnswer[], clicks: number) => void; onAnswers: (answers: DirectAnswer[] | null) => void; onCancel?: () => void;
}): VNode {
  const { questions, heading } = direct.spec;
  const answers = questions.map((_, i): DirectAnswer => entered?.[i] ?? {}), sent = trimmedAnswers(answers);
  const bytes = directBytes({ v: 1, opening: direct.opening, answers: sent }, holdMs);
  const valid = fitsDirect(direct, sent) && bytes <= DIRECT_BODY_MAX;
  const change = (i: number, answer: DirectAnswer): void => onAnswers(answers.map((a, n) => n === i ? answer : a));
  return <section class="item-context direct-questions" data-testid="direct-questions">
    {heading && <h3>{heading}</h3>}
    {direct.spec.review && <p class="direct-description" dir="ltr">{direct.spec.review}</p>}
    {questions.map((q, i) => {
      const answer = answers[i] ?? {};
      const keys = answer.choices ?? [];
      const toggle = (key: string): void => {
        if (!q.allowMultiple) {
          change(i, keys.includes(key) ? {} : { choices: [key] });
          return;
        }
        const picks = new Set(keys);
        if (!picks.delete(key)) picks.add(key);
        const selections = q.options.map((_, n) => String(n + 1)).filter(k => picks.has(k));
        change(i, { ...(selections.length ? { choices: selections } : {}),
          ...(answer.text ? { text: answer.text } : {}), ...(selections.length && answer.comment ? { comment: answer.comment } : {}) });
      };
      const field = (kind: "text" | "comment"): VNode => {
        const value = answer[kind] ?? "", limit = kind === "text" ? direct.textLimit : direct.commentLimit;
        const label = kind === "comment" ? L.comment : keys.length && q.allowMultiple ? L.additional : L.answer;
        return <label class="direct-field">{label}
          <textarea value={value} rows={kind === "comment" ? 2 : 4} autoComplete="off" spellcheck={false}
            onInput={event => {
              const text = event.currentTarget.value.replace(/\r\n?/g, "\n");
              const updated = kind === "text" && !q.allowMultiple ? {} as DirectAnswer : { ...answer };
              if (text) updated[kind] = text;
              else delete updated[kind];
              change(i, updated);
            }} />
          <small>{L.count(value, limit)}</small>
        </label>;
      };
      return <fieldset key={i} disabled={busy !== false}>
        <legend data-testid={i === 0 ? "panel-question" : undefined}>{questions.length > 1 ? reviewQuestion(i + 1, q.question) : q.question}</legend>
        {q.context && <p>{q.context}</p>}
        {q.allowMultiple && q.options.length > 0 && <p>{L.many}</p>}
        {!answer.skip && q.options.map((o, n) => {
          const key = String(n + 1);
          return <Button key={key} busy={busy} pressed={keys.includes(key)} onClick={() => toggle(key)}>
            <strong>{o.title}</strong>{o.description && <span class="direct-description">{o.description}</span>}
          </Button>;
        })}
        {q.allowFreeform && !answer.skip && field("text")}
        {q.allowComment && keys.length > 0 && field("comment")}
        {q.allowSkip && questions.length > 1 && <Button variants={["quiet"]} busy={busy} pressed={!!answer.skip}
          onClick={() => change(i, answer.skip ? {} : { skip: true })}>{answer.skip ? L.instead : L.skip}</Button>}
      </fieldset>;
    })}
    <small>{L.size(bytes)}</small>
    {risk !== "routine" && <p role="alert"><strong>{L.risk(risk)}</strong></p>}
    <div class="direct-actions">
      {onCancel !== undefined && <Button key="cancel" busy={busy} variants={["quiet"]} testid="cancel-direct" onClick={onCancel}>{cancel}</Button>}
      <Button busy={busy} variants={["quiet"]} onClick={() => onAnswers(null)}>{L.clear}</Button>
      <Button key="send" busy={busy} variants={[risk === "routine" ? "primary" : "danger"]} disabled={!valid}
        testid="send-direct" onClick={(event) => submit(shown, sent, event.detail)}>{step ? next : L.send}</Button>
    </div>
  </section>;
}
