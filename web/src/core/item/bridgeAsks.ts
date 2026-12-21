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
import type { Direct, DirectQuestion } from "../wire/direct";

// The one question that the screen of a question of the bridge whose specification is `spec` asks: its only one;
// null for a specification of several.
export function askedQuestion(spec: Direct["spec"]): DirectQuestion | null {
  return spec.questions.length === 1 ? spec.questions[0] ?? null : null;
}

// What the question that the screen asks allows beside a tap on one of its options, as above.
export interface BeyondTaps { custom: boolean; note: boolean; skip: boolean }

// What the screen of a question of the bridge whose specification is `spec` offers beside its taps (`BeyondTaps`), by
// the question it asks (`askedQuestion`); null for a specification of several.
export function beyondTaps(spec: Direct["spec"]): BeyondTaps | null {
  const asked = askedQuestion(spec);
  return asked === null ? null : { custom: asked.allowFreeform, note: asked.allowComment, skip: asked.allowSkip };
}
