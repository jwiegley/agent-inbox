// More options (S6.4): every option of an item that has more than four, of
// which its bar shows four. Each is the option's button as the bar draws it,
// with its key, its whole label and the first line of its description, a
// disabled one with the gateway's reason under it. A tap on one is a
// deliberate tap on a labelled button, which answers the version on screen
// as the bar's own button does (S6.7); the sheet closes with it. So that it
// is a deliberate one, the sheet opens with the focus on its close button and
// never on an option, as Drop's confirmation opens on Cancel: Return or
// Space pressed for something else, or held a moment too long on the control
// that opened the sheet, then closes it and answers nothing. A question
// pinned over a chat and a detail's panel open the same sheet (John's J60;
// ui/chat/PinnedQuestions.tsx).
import type { VNode } from "preact";
import type { OptionButton } from "../../core/item/answerBar";
import * as L from "../../core/lines";
import type { Busy } from "../look/Button";
import { Option } from "./AnswerBar";
import { Sheet } from "./Sheet";

export interface MoreOptionsSheetProps {
  // What a tap answers through: the model of the item's screen, or, over a
  // chat's pinned question and a detail's panel, the screen's own hand, which
  // answers through the list of those questions (core/chat/questions.ts).
  // It is handed the click's count as the browser gives it (the event's
  // `detail`), which the item's screen reads on a form's question.
  model: { tapOption: (key: string, clicks: number) => unknown };
  // Every option, in the producer's order.
  options: readonly OptionButton[];
  // Whether the item is risky or protected: each option is then drawn in the danger's outline.
  risky: boolean;
  // A write the screen started is under way: the options wait.
  busy: Busy;
  // The control that opened the sheet.
  opener: HTMLElement | null;
  // The sheet closes: after a tap, and by Escape, the scrim and the close button.
  onClose: () => void;
}

// The id of the line that says why the option of `key` is disabled in the sheet.
function reasonId(key: string): string {
  return "sheet-option-reason-" + key;
}

export function MoreOptionsSheet({ model, options, risky, busy, opener, onClose }: MoreOptionsSheetProps): VNode {
  const answer = (key: string, clicks: number): void => {
    onClose();
    void model.tapOption(key, clicks);
  };
  return (
    <Sheet kind="more-options" title={L.moreOptions} opener={opener} focus="sheet-close" onClose={onClose}>
      <div class="item-sheet-options">
        {options.map((option) => [
          <Option key={option.key} option={option} testid="sheet-option" reason={option.disabledReason === null ? undefined : reasonId(option.key)} risky={risky} armed={false}
            disabled={false} busy={busy} onAnswer={answer} />,
          option.disabledReason !== null && <p key={"reason-" + option.key} class="option-reason" id={reasonId(option.key)}>{option.disabledReason}</p>,
        ])}
      </div>
    </Sheet>
  );
}
