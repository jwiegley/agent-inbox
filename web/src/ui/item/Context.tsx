// What scrolls on the item screen (S6.2; the look-and-feel addendum, 4.4 and
// 5): the header's lines, then the context, then the Options block.
//
// - The header: the first line, the kind, the asker, the host, the age and
//   the short id, as core composes it (headerLine.ts), drawn in its parts so
//   that the asker's title is a control where a session asks, which opens
//   that session, and the age is a time; at the line's end Flag, where the
//   session can be flagged from the item (J272); under it the status line, the
//   word the context adds to the item's risk, and what hera says is not
//   shown of a Codex patch, each when the item has one.
// - The context, everything else the asker wrote: Markdown where its format
//   says so, and any other text in a `pre`, in the monospaced face, as the
//   pane has it.
// - The Options block: every option in the producer's order, each with its
//   whole description, which the panel's buttons cut to a line (C1.2).
//
// Every word is the gateway's or core's. It is a function of its props and
// keeps nothing.
import type { VNode } from "preact";
import type { AnswerBar } from "../../core/item/answerBar";
import { isWholeReview } from "../../core/item/goalReview";
import type { ShownScreen } from "../../core/item/itemScreen";
import { headerParts } from "../../core/item/screenModel";
import { earlierAnswerNotSent, flagAction, options, terminalCapture, wardenForm } from "../../core/lines";
import { Markdown } from "../markdown/Markdown";
import { Button } from "../look/Button";
import type { Busy } from "../look/Button";
import { Time } from "../look/Time";

export interface ContextProps {
  // The screen of the item shown: the version whose text shows, and what shows of it.
  screen: ShownScreen;
  // The zone the age's exact form is read in.
  timeZone: string;
  // The page's own origin, which no link of the context may go to.
  origin: string;
  // Opens the session that asks the item; null where no session asks it, and the title is then no control.
  onSession: (() => void) | null;
  // Flags the session that asks the item (J272); null or left out where the item offers none. And whether that control waits, as the screen's others that start a write do.
  onFlag?: (() => void) | null;
  flagBusy?: Busy;
  // Whether a terminal's capture is open, which the screen keeps for the item
  // shown, and its label's press. It is shut until John opens it, by a
  // button of the look's, as an unreachable host's group is.
  captureOpen?: boolean;
  onCapture?: () => void;
  // The bar John pressed on, while the screen keeps it in its place (`ItemView.kept`): the bar this context is laid out beside; null or left out, the item's own.
  keptBar?: AnswerBar | null;
  // Which part to draw (John's word of 2026-12-03, J124: "Title, Metadata, Buttons, Description"): `top`, the
  // question and under it the header's lines, which stand over the panel; `body`, what the asker wrote and the
  // rest, which stand under it. Left out, both, one after the other.
  part?: "top" | "body";
  // Whether the head says that an earlier answer of his to the item did not go (`ItemView.earlier`): null or left out, no line and no place
  // for one; true, the line; false, its place kept and the words unseen.
  earlier?: boolean | null;
  // Why the item is back, where it is a question whose answer was not delivered (`ItemView.notDelivered`): null or left out, no line and no
  // place for one; else its words, said or, once he has answered again on a screen that stays, unseen with their place kept.
  notDelivered?: { said: string; shown: boolean } | null;
}

// The context's format under which it is drawn as Markdown (C1.1); any other is pane text.
const MARKDOWN = "markdown";

export function Context({ screen, timeZone, origin, onSession, onFlag = null, flagBusy = false, captureOpen, onCapture, keptBar = null, part, earlier = null, notDelivered = null }: ContextProps): VNode {
  const content = screen.content, header = content.header;
  const parts = headerParts(header.first);
  const context = content.context;
  // The options are listed here only where the panel draws no button for
  // them (the owner's word of 2026-11-30: an item the inbox can answer
  // showed each option twice). Where the panel's bar holds the options'
  // buttons, live or a steward's waiting ones, those say each option with
  // its description's first line, and this block is left out. It stays out
  // once he has answered there and the bar he pressed on is kept in its
  // place: a block that came then would move what stands under it. And it
  // is out while the item's host is out of hera's reach and the panel keeps
  // the answers' room under her line: the block would go again when the
  // host is back, and move what stands under it then.
  const laid = keptBar === null ? screen.bar : keptBar;
  const inThePanel = laid.type === "options" || laid.type === "stewardNotReady" || (laid.type === "unreachable" && laid.answers !== null);
  // The order of an item's screen (the owner's ruling of 2026-11-30): the
  // question first, as the screen's heading; then what the asker wrote
  // beside it; then its options, every one, with why where some cannot be
  // pressed; and a terminal's raw capture last, shut until it is opened,
  // since it repeats the question and the options as the terminal drew them.
  const top = (
    <div class="item-top" data-testid="item-top">
        {content.question !== null && <h1 class="panel-question item-ask" data-testid="panel-question" tabindex={-1}>{content.question}</h1>}
        <header class="item-head">
          {parts === null ? <p class="item-head-first" data-testid="item-header">{header.first}</p> : (
            <p class="item-head-first" data-testid="item-header">
              <span>{parts.lead}</span>
              {onSession === null
                ? <span class="item-head-title" data-testid="item-asker">{parts.title}</span>
                : <Button variants={["quiet"]} testid="item-asker" onClick={onSession}>{parts.title}</Button>}
              <span>{parts.middle}</span>
              <Time at={screen.item.since} text={parts.age} timeZone={timeZone} />
              {onFlag === null ? <span>{parts.tail}</span> : (
                <span class="item-head-end">
                  {parts.tail}
                  <Button variants={["icon", "quiet"]} icon="flag" name={flagAction} testid="item-flag" busy={flagBusy} onClick={onFlag} />
                </span>
              )}
            </p>
          )}
          {header.status !== "" && <p data-testid="item-status">{header.status}</p>}
          {header.contextMark !== null && <p class="item-head-mark" data-testid="item-context-mark">{header.contextMark}</p>}
          {/* What hera says is not shown of a Codex patch (`ItemScreen.notShown`; J196): her line from under the patch, said here too, where he
              reads it before the patch and while he scrolls it. */}
          {content.notShown !== null && <p class="item-head-mark" data-testid="item-not-shown"><Markdown text={content.notShown} origin={origin} inlineOnly /></p>}
          {/* An earlier answer of his to this item did not go (`ItemView.earlier`): the head's last line, over the answers. Once he has answered
              again on a screen that stays, the words are unseen and unsaid and their line keeps its room: nothing under it moves at his press. */}
          {earlier !== null && <p class="item-head-unsent" data-testid="item-not-sent" data-said={earlier ? "true" : "false"} aria-hidden={earlier ? undefined : "true"}>{earlierAnswerNotSent}</p>}
          {/* The question is back, its answer not delivered (`ItemView.notDelivered`; CC-167): hera's line and what he had answered, under the same rule. */}
          {notDelivered !== null && <p class="item-head-unsent" data-testid="item-not-delivered" data-said={notDelivered.shown ? "true" : "false"} aria-hidden={notDelivered.shown ? undefined : "true"}>{notDelivered.said}</p>}
        </header>
    </div>
  );
  if (part === "top") return top;
  // The blocks of a hold's context are the commands that pi-warden held, which he reads to approve them: they
  // wrap inside their box, as the command's own block does, where any other context's block, a drawing in
  // characters among them, keeps its lines and scrolls sideways in itself (item.css).
  const commands = wardenForm(screen.item.risk.rule) === "hold";
  // And the block of a task list's whole review, which he reads to confirm it, up to 240 lines of tasks and subtasks: it wraps inside its box
  // too, and each line under its own indent, so that the second half of a subtask's line does not read as a task (CC-176; Markdown's `hang`).
  // On a phone its lines of 64 characters and more were cut at the box's edge, to be dragged into view a line at a time.
  const review = isWholeReview(screen.item);
  const body = (
    <>
      {context !== null && !content.contextIsCapture && (
        <div class="item-context" data-testid="item-context" data-format={content.contextFormat ?? undefined} data-commands={commands ? "true" : undefined}
          data-review={review ? "true" : undefined}>
          {content.contextFormat === MARKDOWN ? <Markdown text={context} origin={origin} hang={review} /> : <pre class="mono">{context}</pre>}
        </div>
      )}
      {content.optionsBlock.length > 0 && !inThePanel && (
        <section class="item-options" data-testid="item-options">
          <h2 class="label">{options}</h2>
          <ul class="item-option-list">
            {content.optionsBlock.map((option) => (
              <li key={option.key} data-key={option.key} data-enabled={option.enabled ? "true" : "false"}>
                <p class="item-option-head">
                  <span class="item-option-key">{option.key}</span>
                  <span class="item-option-label">{option.label}</span>
                  {option.recommended && <span class="item-option-mark" aria-hidden="true">&#9733;</span>}
                </p>
                {option.detail !== null && <p class="item-option-detail">{option.detail}</p>}
              </li>
            ))}
          </ul>
          {content.optionsReason !== null && <p class="option-reason" data-testid="item-options-reason">{content.optionsReason}</p>}
        </section>
      )}
      {context !== null && content.contextIsCapture && (
        <section class="item-capture" data-testid="item-capture">
          <Button variants={["row"]} icon="disclose" expanded={captureOpen === true} testid="item-capture-toggle" onClick={onCapture}>{terminalCapture}</Button>
          {captureOpen === true && (
            <div class="item-context" data-testid="item-context" data-format={content.contextFormat ?? undefined}>
              <pre class="mono">{context}</pre>
            </div>
          )}
        </section>
      )}
    </>
  );
  if (part === "body") return body;
  return (
    <>
      {top}
      {body}
    </>
  );
}
