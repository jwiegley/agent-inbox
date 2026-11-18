// The pinned answer panel (S6.2; the look-and-feel addendum, 4.12): the
// question and its answers, fixed at the foot of the item under 700 CSS
// pixels and at the foot of the detail column otherwise, which is the same
// place in its pane. In the one order: the question, whole up to six lines
// and scrolling in its own region beyond, by the look's sheet, which can be
// given the focus by script and is no stop of Tab's: the screen puts the
// focus there once its pass has moved on (section 8); a permission
// dialog's command, verbatim in a `pre`, with the word that says it was
// clipped and the gateway's warning where it has them; the default line, a
// deadline's in the attention's colour beside its words; the step of a
// question that is one of several; the slot reserved for a session's
// proposal, which holds nothing; and the answer bar.
//
// What shows is the version John read (ShownScreen.content), under the bar
// of the item as it now stands. Every word is the gateway's or core's; it is
// a function of its props and keeps nothing.
import type { VNode } from "preact";
import type { ShownScreen } from "../../core/item/itemScreen";
import { commandClipped } from "../../core/lines";
import { AnswerBar } from "./AnswerBar";
import type { BarActions } from "./AnswerBar";

export interface PanelProps {
  // The screen of the item shown.
  screen: ShownScreen;
  // The key of the option a key has armed; null while none is.
  armedKey: string | null;
  // Whether the panel offers its Context button, and whether the context is in front now.
  contextOffered: boolean;
  contextFront: boolean;
  // A write the screen started is under way.
  busy: boolean;
  actions: BarActions;
}

export function Panel({ screen, armedKey, contextOffered, contextFront, busy, actions }: PanelProps): VNode {
  const content = screen.content, command = content.command;
  return (
    <section class="panel" data-testid="panel">
      {content.question !== null && <p class="panel-question" data-testid="panel-question" tabindex={-1}>{content.question}</p>}
      {command !== null && <pre class="panel-command" data-testid="panel-command">{command.text}</pre>}
      {command !== null && command.clipped && <p class="option-reason" data-testid="panel-clipped">{commandClipped}</p>}
      {command !== null && command.warning !== null && <p class="quote" data-tone="danger" data-testid="panel-warning">{command.warning}</p>}
      {content.defaultLine !== null && (
        <p class="panel-default" data-tone={screen.item.deadline === null ? undefined : "attention"} data-testid="panel-default">{content.defaultLine}</p>
      )}
      {content.step !== null && <p class="panel-step" data-testid="panel-step">{content.step}</p>}
      <div class="panel-proposal" data-testid="panel-proposal" />
      <AnswerBar bar={screen.bar} itemId={screen.item.id} offlineLine={screen.offlineLine} armedKey={armedKey} contextOffered={contextOffered} contextFront={contextFront}
        busy={busy} actions={actions} />
    </section>
  );
}
