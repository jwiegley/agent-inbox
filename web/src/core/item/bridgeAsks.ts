// What the screen of a question of Pi's question bridge asks, where one tap answers it (CC-226), and what it offers
// beside its taps. The rule of which questions one tap answers is hera's (the gateway's questionbridge.one_tap), and
// the page reads it in item/wholeForm.ts (`oneTap`, `tapsDirect`); this file says which question that tap answers,
// and, from that question's own flags, what else his answer may be.
//
// John's word of 2026-12-21, of a question that allows his typed words (allowFreeform): "It doesn't ask for me to
// select an option *and* provide supplemental text. It asks for an option selection OR an explanatory text.
// Therefore, the options should appear as buttons as they normally do and selecting one should instantly submit the
// response. Only if I select the "Submit custom response" button should I then receive a text box in which to give
// that response and submit it." So beside the options a question offers on its item screen, and on no row:
// - `custom`: Submit custom response, a text box and its Send, whose answer is his words alone, `{text}`;
// - `note`: Answer with a note, the bridge's editor, where he picks an option and adds a note (allowComment);
// - `skip`: Skip this question, whose answer is `{skip: true}`, sent at once (allowSkip).
//
// pi-goal-x's goal-draft confirmation asks two questions, and hera answers the second, its Completion auditor, Enabled
// herself and never shows it (John's J254 of 2026-12-21: "I don't want to see the second "Completion auditor" question,
// since that should always be enabled"): its screen asks the first, which one tap answers, and hera sends both answers.
// It is hera's rule (the gateway's questionbridge.own_answers), by these exact titles, as it is written out here.
import type { Direct, DirectQuestion } from "../wire/direct";

// The owner of pi-goal-x's goal draft, the title of its second question, and that question's option that hera answers it with.
const GOAL_DRAFT = "propose_goal_draft", AUDITOR = "Completion auditor", ENABLED = "Enabled";

// Whether the second question of `spec` is hera's to answer and never shown (J254): a goal draft of two questions, the
// second titled exactly AUDITOR, of one choice and nothing more, with one option titled exactly ENABLED.
function auditorIsHeras(spec: Direct["spec"]): boolean {
  const auditor = spec.questions[1];
  return spec.owner === GOAL_DRAFT && spec.questions.length === 2 && auditor !== undefined && auditor.question === AUDITOR
    && auditor.options.filter((option) => option.title === ENABLED).length === 1
    && !auditor.allowMultiple && !auditor.allowFreeform && !auditor.allowComment && !auditor.allowSkip;
}

// The one question that the screen of a question of the bridge whose specification is `spec` asks: its only one, or of
// a goal-draft confirmation whose Completion auditor is hera's the first (J254); null for a specification of several.
export function askedQuestion(spec: Direct["spec"]): DirectQuestion | null {
  if (spec.questions.length === 1 || auditorIsHeras(spec)) return spec.questions[0] ?? null;
  return null;
}

// What the question that the screen asks allows beside a tap on one of its options, as above.
export interface BeyondTaps { custom: boolean; note: boolean; skip: boolean }

// What the screen of a question of the bridge whose specification is `spec` offers beside its taps (`BeyondTaps`), by
// the question it asks (`askedQuestion`); null for a specification of several.
export function beyondTaps(spec: Direct["spec"]): BeyondTaps | null {
  const asked = askedQuestion(spec);
  return asked === null ? null : { custom: asked.allowFreeform, note: asked.allowComment, skip: asked.allowSkip };
}
