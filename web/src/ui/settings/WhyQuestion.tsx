// The Why link's question, in Settings (John's word of 2026-12-09, J200:
// "This is the text for the "why" question, although it should be
// customizable in the Settings"): a field of several lines under its name,
// holding the question the Why link of a paused or blocked Pi session's
// line sends (ui/stream/FleetGlance.tsx); one line under it that says what
// the text is for, and that it is this device's; and `Use the default`,
// which gives the build's own question back.
//
// What is drawn is core's, as one value (the WhyEditor of
// core/settings/why.ts): the field's text is the editor's own, so that it
// stands through every drawing. The field tells the editor of each key and
// is kept at its `change`, when he leaves it, so that a half-typed question
// is never sent; Return in it is a line break, a question being of one line
// or of several. The browser holds the text to the question's most
// characters. The block's parts are there always, `Use the default`
// disabled while there is nothing to give back: nothing of it comes or
// goes, so nothing under it moves by no press of his. A function of its
// props, which calls no hook.
import type { VNode } from "preact";
import * as L from "../../core/lines";
import type { WhyDrawn } from "../../core/settings/why";
import { WHY_QUESTION_MAX_CHARS } from "../../core/store/settings";
import { Button } from "../look/Button";

export interface WhyQuestionProps {
  // The editor, as core drew it.
  drawn: WhyDrawn;
  // The field's text changed.
  onTyped: (text: string) => void;
  // The field was left, holding a text.
  onChanged: (text: string) => void;
  // `Use the default` was pressed.
  onDefault: () => void;
}

// The ids by which the label names the field, and the line under it says more of it.
const FIELD_ID = "settings-why";
const SAYS_ID = "settings-why-says";

export function WhyQuestion({ drawn, onTyped, onChanged, onDefault }: WhyQuestionProps): VNode {
  return (
    <section class="setting" data-testid="why-question">
      <label class="label" for={FIELD_ID}>{L.whyQuestion}</label>
      <textarea class="field" id={FIELD_ID} data-testid="why-text" autocomplete="off" rows={3} maxLength={WHY_QUESTION_MAX_CHARS} value={drawn.text} aria-describedby={SAYS_ID}
        onInput={(event) => onTyped(event.currentTarget.value)} onChange={(event) => onChanged(event.currentTarget.value)} />
      <p class="field-status" id={SAYS_ID} data-testid="why-says">{L.whyQuestionSays}</p>
      <Button testid="why-default" disabled={!drawn.own} onClick={onDefault}>{L.useTheDefault}</Button>
    </section>
  );
}
