import type { VNode } from "preact";
import { useEffect, useState } from "preact/hooks";
import { sameServedDigest } from "../../core/digest";
import type { Shown } from "../../core/item/copies";
import type { Item } from "../../core/wire/item";
import type { Direct, DirectAnswer } from "../../core/wire/direct";
import { DIRECT_BODY_MAX, directBytes, fitsDirect } from "../../core/item/wholeForm";
import { direct as L, reviewQuestion } from "../../core/lines";
import { Button } from "../look/Button";
import type { Busy } from "../look/Button";

// What the editor shows over a question's choices, read alone, for a question
// that one tap answers (CC-222; John's J245; core's item/wholeForm.ts,
// `tapsDirect`), whose screen is any question's, its answer bar of the
// question's own options and its context: the heading and the question's
// words, each where the item's ask is not it, and the review, which says
// what is decided (pi-warden's is the call itself, as JSON). Null where
// there is none of them. A function of its props that calls no hook.
export function DirectContext({ direct, ask }: { direct: Direct; ask: string | null }): VNode | null {
  const { heading, review, questions } = direct.spec;
  const words = questions[0]?.question;
  const head = heading !== undefined && heading !== ask, said = words !== undefined && words !== ask;
  if (!head && review === undefined && !said) return null;
  return <section class="item-context direct-questions" data-testid="direct-context">
    {head && <h3>{heading}</h3>}
    {review !== undefined && <p class="direct-description" dir="ltr" data-testid="direct-review">{review}</p>}
    {said && <p class="direct-question" data-testid="direct-question">{words}</p>}
  </section>;
}

// Never journal drafts. A review covers the version shown, not merely
// the opening: even a risk change requires a fresh review.
export function DirectQuestions({ direct, shown, busy, risk, submit, holdMs }: {
  direct: Direct; shown: Shown<Item>; holdMs: number; busy: Busy; risk: string;
  submit: (reviewed: Shown<Item>, answers: DirectAnswer[]) => void;
}): VNode {
  const { questions, heading } = direct.spec;
  const [answers, setAnswers] = useState<DirectAnswer[]>(() => questions.map(() => ({})));
  const [reviewed, setReview] = useState<Shown<Item> | null>(null);
  const review = reviewed !== null && sameServedDigest(reviewed.item, shown.item);
  useEffect(() => {
    if (reviewed && !review) setReview(null);
  }, [reviewed, review]);
  const bytes = directBytes({ v: 1, opening: direct.opening, answers }, holdMs);
  const valid = fitsDirect(direct, answers) && bytes <= DIRECT_BODY_MAX;
  const change = (i: number, answer: DirectAnswer): void => {
    setReview(null);
    setAnswers(old => old.map((a, n) => n === i ? answer : a));
  };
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
        {review ? <div class="direct-review">
          {answer.skip && <em>{L.skip}</em>}
          {q.options.map((o, n) => keys.includes(String(n + 1)) && <p key={n}><strong>{o.title}</strong>{o.description && L.detail(o.description)}</p>)}
          {answer.text && <p>{answer.text}</p>}
          {answer.comment && <p>{L.note(answer.comment)}</p>}
        </div> : <>
          {q.allowMultiple && q.options.length > 0 && <p>{L.many}</p>}
          {!answer.skip && q.options.map((o, n) => {
            const key = String(n + 1);
            return <Button key={key} busy={busy} pressed={keys.includes(key)} onClick={() => toggle(key)}>
              <strong>{o.title}</strong>{o.description && <span class="direct-description">{o.description}</span>}
            </Button>;
          })}
          {q.allowFreeform && !answer.skip && field("text")}
          {q.allowComment && keys.length > 0 && field("comment")}
          {q.allowSkip && <Button variants={["quiet"]} busy={busy} pressed={!!answer.skip}
            onClick={() => change(i, answer.skip ? {} : { skip: true })}>{answer.skip ? L.instead : L.skip}</Button>}
        </>}
      </fieldset>;
    })}
    <small>{L.size(bytes)}</small>
    {risk !== "routine" && <p role="alert"><strong>{L.risk(risk)}</strong></p>}
    <div class="direct-actions">
      <Button busy={busy} variants={["quiet"]} onClick={() => {
        if (review) setReview(null);
        else setAnswers(questions.map(() => ({})));
      }}>{review ? L.edit : L.clear}</Button>
      {review ? <Button key="send" busy={busy} variants={[risk === "routine" ? "primary" : "danger"]} disabled={!valid}
        testid="send-direct" onClick={() => submit(reviewed, answers)}>{L.send}</Button>
        : <Button key="review" busy={busy} variants={["primary"]} disabled={!valid} testid="review-direct" onClick={() => setReview(shown)}>{L.review}</Button>}
    </div>
  </section>;
}
