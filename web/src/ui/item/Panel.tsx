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
//
// A chat pins the same panel over its composer, for each open question of
// its session (S7.1; ui/chat/PinnedQuestions.tsx), and collapses it while
// John writes, so that the bar stays in reach and the messages keep their
// room (S7.2). What a collapsed panel keeps is core's to say
// (`collapsedPanel` of item/itemScreen.ts): its question, cut to one line
// by the chat's sheet unless it is kept whole, as a risky or protected
// item's is; the command, whole with its clipped word and its warning,
// since that is the one guard beside a tap that answers (S6.7); and the bar.
// It draws no default line, no step and no slot for a proposal.
//
// On an item's own screen, while the item stands for a write of John's
// (`ItemView.kept`), a form's question he answered until its next step
// comes, and an item a sheet's Send is out for (since J104 any other item he
// acts on leaves the screen at his press): the bar he pressed on is kept in
// its place, drawn as it was and neither seen nor reachable, so that every
// part of the panel and of the screen over it stands where it stood at his
// press; and the bar the item has now, a line, is laid over that place and
// takes no room of its own. A line longer than the place scrolls in it.
//
// And while the item offers its controls no longer by no press of his on
// this screen (`kept.seen`; John's word of 2026-12-03: what he sees does not
// change under him), answered at its terminal, read again or changed: the
// bar he saw is kept in its place and drawn, every control
// of it disabled where it stood with the words it had. No option is taken
// from under his finger, moved or said otherwise. What the item's bar is
// now, its line and the one button it may have, is not drawn here: the
// screen lays it over its own head, where no option stands
// (ItemScreen.tsx, `item-was`).
import type { VNode } from "preact";
import type { CollapsedPanel, ShownScreen } from "../../core/item/itemScreen";
import { commandClipped } from "../../core/lines";
import { AnswerBar } from "./AnswerBar";
import type { BarActions, Boxes, TypedField } from "./AnswerBar";
import type { KeptBar } from "../../core/item/screenModel";
import type { Busy } from "../look/Button";

// The hands of a bar that is kept in its place and takes no press.
const NO_HANDS: BarActions = { answer: () => undefined, confirm: () => undefined, more: () => undefined, context: () => undefined, pane: () => undefined,
  notAQuestion: () => undefined, next: null, showNewVersion: () => undefined };

export interface PanelProps {
  // The screen of the item shown.
  screen: ShownScreen;
  // The key of the option a key has armed; null while none is.
  armedKey: string | null;
  // Whether the panel offers its Context button, and whether the context is in front now.
  contextOffered: boolean;
  contextFront: boolean;
  // A write the screen started is under way, or its controls only wait their settle time (Button.tsx, `Busy`).
  busy: Busy;
  // What the panel keeps while it is collapsed, as a chat's pinned panel is while John writes; null while it is whole, as an item's own screen's always is.
  collapsed: CollapsedPanel | null;
  actions: BarActions;
  // The question stands above the panel already, as the heading of what
  // scrolls on an item's own screen (the owner's ruling of 2026-11-30): the
  // panel then draws none. Every other panel, over a chat's composer and in
  // a session's card, has no such heading and says its question itself.
  headed?: boolean;
  // The panel is a part of one page that scrolls (ItemScreen.tsx, `paged`): the heading over it can be scrolled out of
  // sight while its buttons are on screen, which a pinned panel's heading, pinned over it, cannot (J124).
  flows?: boolean;
  // The bar John pressed on, kept in its place under the line the item's bar is now; null or left out where the bar is drawn as it stands.
  kept?: KeptBar | null;
  // The field of a typed answer, where the screen keeps one for the item (AnswerBar's `field`). The kept bar draws it as it stood, inert.
  field?: TypedField;
  // The boxes of a choice of several, where the screen keeps them for the item (AnswerBar's `boxes`). The kept bar draws them as they stood, inert.
  boxes?: Boxes;
}

export function Panel({ screen, armedKey, contextOffered, contextFront, busy, collapsed, actions, headed, flows, kept = null, field, boxes }: PanelProps): VNode {
  // The bar whose boxes the panel is laid out by: the one he pressed on while it is kept, else the item's own.
  const laid = kept === null ? screen.bar : kept.bar;
  // A form's step he answered, whose next step the screen waits for, offers no Next under its line (`KeptBar.step`).
  const own = <AnswerBar bar={screen.bar} itemId={screen.item.id} offlineLine={screen.offlineLine} armedKey={armedKey} contextOffered={contextOffered} contextFront={contextFront}
    busy={busy} actions={kept !== null && kept.step ? { ...actions, next: null } : actions} field={field} boxes={boxes} />;
  const content = screen.content, whole = collapsed === null;
  const command = collapsed === null ? content.command : collapsed.command;
  // A collapsed panel's question is cut to one line, unless it is kept whole.
  const cut = collapsed !== null && !collapsed.wholeQuestion ? "true" : undefined;
  return (
    <section class="panel" data-testid="panel">
      {/* An item's own screen heads what scrolls with the question (Context.tsx), and its panel does not say it again. */}
      {headed !== true && content.question !== null && <p class="panel-question" data-testid="panel-question" data-cut={cut} tabindex={-1}>{content.question}</p>}
      {command !== null && <pre class="panel-command" data-testid="panel-command">{command.text}</pre>}
      {command !== null && command.clipped && <p class="option-reason" data-testid="panel-clipped">{commandClipped}</p>}
      {command !== null && command.warning !== null && <p class="quote" data-tone="danger" data-testid="panel-warning">{command.warning}</p>}
      {whole && content.defaultLine !== null && (
        <p class="panel-default" data-tone={screen.item.deadline === null ? undefined : "attention"} data-testid="panel-default">{content.defaultLine}</p>
      )}
      {whole && content.step !== null && <p class="panel-step" data-testid="panel-step">{content.step}</p>}
      {whole && <div class="panel-proposal" data-testid="panel-proposal" />}
      {/* A risky or protected item's question once more, in short, directly above the buttons that answer or confirm: what is
          approved is on screen at the press, wherever the heading has scrolled to (S6.7). Only where it can scroll away from
          them, an item that is one page: since J124 the heading stands right over a pinned panel, pinned as it is, and said
          the question twice within a few lines (John's lead, 2026-12-03). An ordinary item's panel has none. */}
      {headed === true && flows === true && laid.type === "options" && laid.armed && content.question !== null && (
        <p class="panel-asked" data-testid="panel-asked">{content.question}</p>
      )}
      {kept === null ? own : (
        <div class="panel-kept" data-testid="panel-kept" data-seen={kept.seen ? "true" : undefined}>
          <div class="panel-kept-bar" aria-hidden="true" inert>
            <AnswerBar bar={kept.bar} itemId={screen.item.id} offlineLine={kept.offlineLine} armedKey={kept.armedKey} contextOffered={contextOffered} contextFront={contextFront}
              busy actions={NO_HANDS} field={field === undefined ? undefined : { ...field, room: true }} boxes={boxes === undefined ? undefined : { ...boxes, room: true }} />
          </div>
          {!kept.seen && <div class="panel-kept-line">{own}</div>}
        </div>
      )}
    </section>
  );
}
