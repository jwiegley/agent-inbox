// The chat's pinned bottom (the system design's S7.1, S7.2 and S7.4; the
// look-and-feel addendum, 3.2, 4.2, 4.5 and section 8), under the list:
// the open questions of the chat's session, each on its panel
// (PinnedQuestions.tsx), which the screen hands in; the chat's own chips;
// John's own quick replies; and the look's panel with the composer and what
// stands under it. `chatPanel` of ChatView.swift, carried as a drawing.
//
// The pinned questions stand in a region of their own, the bottom's first
// part, and nothing else stands in it: where the pane has not the room for
// all of the bottom, that region alone scrolls in itself (chat.css), and
// the chips, the replies and the panel with the composer stay in the pane.
//
// What the panel holds is the model's to say, by the view's bottom:
//
// - send: the composer and Send, the line, and nothing under them.
// - doneForNow: the same, and under them the leaving of the chat, named by
//   the view (`Done for now`, or `Mark read` for an item that is no chat by
//   its id).
// - next: the same, and under them Next.
// - needsPane: the chat takes no text. In the composer's place stand the
//   line, the reason under `Answer in the pane`, the Pane button where the
//   view says the bottom offers it (`offersPane`: a session asks the chat)
//   and the screen has the way to open it, Not a question where hera takes
//   that mark (core/chat/bottom.ts), and the leaving. The button's coming
//   and going is the view's word, so that it is a move of the bottom, which
//   the model judges by that same word.
//
// The line under the composer is the model's own, about the last send or
// the connection. It is always there, in the room of one line (chat.css),
// so that neither the composer nor Send moves when it comes or goes, and a
// reader's software hears what comes. It is also where a chat that is not
// listed says so (the design, 7.3): the one place, since the list above
// repeats no line of the model's.
//
// The controls that start a write wait where core says so, and are drawn
// waiting: the leaving, Not a question and Next while the bottom's controls
// wait (`view.waits`); the chat's own chips where core says they do
// (`chipsWait` of core/chat/replies.ts: then too, while a send of the
// bottom's is under way, through the hold of John's message, and while one
// waits in the outbox); Send only while such a send is, and while the view
// says that Send itself waits (`view.sendWaits`: the model has just joined
// a text to one the composer held, or this screen's first drawing of the
// chat armed Send by text John did not type in it). John's own replies take
// no tap where core's own rule says so (the same file). A control that waits
// only because the bottom moved a moment ago, with no write behind the wait,
// is drawn as ready meanwhile (Button.tsx, `settling`): what comes to the
// chat by itself dims nothing under it.
//
// The rule of the resting pointer (core/chat/ground.ts): the screen may hand
// the chips' words, which control stands under an empty composer, and the
// parts that are drawn as they stood, where what the rule draws differs from
// the view's own. A part drawn as it stood keeps its place and its look, and
// its presses go nowhere; the questions it hands in `pinned` are drawn by
// the same rule (PinnedQuestions.tsx).
//
// The bottom's root says that it is the chat's bottom (`data-part`, read by
// part.ts): a press or the focus on anything in it, while John writes, does
// not end his writing (core/chat/writing.ts).
//
// Every press is handed in: the screen wires each to core. It is a function
// of its props and keeps nothing.
import type { ComponentChildren, Ref, VNode } from "preact";
import { leaveWord, offersNotAQuestion } from "../../core/chat/bottom";
import { LEAVE } from "../../core/chat/ground";
import { CHIPS, REPLIES } from "../../core/chat/held";
import type { Leave as LeaveShown } from "../../core/chat/held";
import type { ChatView } from "../../core/chat/model";
import { chipsDrawn, chipsSettle, chipsWait } from "../../core/chat/replies";
import type { OwnReplies } from "../../core/chat/replies";
import { CHAT_UNDER_QUESTION } from "../../core/chat/underQuestion";
import * as L from "../../core/lines";
import { Button } from "../look/Button";
import { Chips, Replies } from "./Chips";
import { Composer, STANDING_ID } from "./Composer";

export interface ChatBottomProps {
  // What the chat's model shows.
  view: ChatView;
  // John's own quick replies in this drawing, as core gives them.
  replies: OwnReplies;
  // A write of the bottom's own is under way.
  sending: boolean;
  // The questions pinned over the composer, drawn: they stand first, over the chips, in the region that scrolls in itself.
  pinned?: ComponentChildren;
  // What the rule of the resting pointer draws of the bottom's parts where it differs from the view's own
  // (core/chat/ground.ts, core/chat/held.ts): the chips' words; which control stands under an empty composer; and
  // the keys of the parts drawn as they stood, whose controls take nothing. With none handed, the view's own.
  chips?: readonly string[];
  leave?: LeaveShown | null;
  inert?: ReadonlySet<string>;
  // The composer's field, for the screen that puts the focus in it and takes it out.
  composerRef?: Ref<HTMLTextAreaElement>;
  // The rows the draft takes in that field as it wraps, as the screen measured them.
  composerWrapped?: number;
  // The listener of a tap on a chip or a quick reply of that word, `own` for one of John's own quick replies (J253).
  tapWord: (word: string, own?: boolean) => () => void;
  // Send's press: the tap's own listener.
  onSend: () => void;
  // John's edit of the composer: hands the model the field's text, and gives back what the model kept of it.
  onTyped: (text: string) => string;
  // The composer took the focus; and lost it, with the blur's event.
  onFocus: () => void;
  onBlur: (event: FocusEvent) => void;
  // The leaving of the chat, Next, and Not a question.
  onLeave: () => void;
  onNext: () => void;
  onNotAQuestion: () => void;
  // Flags the chat's session (J272); null or left out where the chat offers none. It stands beside the leaving, and is drawn, waits and is inert with it.
  onFlag?: (() => void) | null;
  // Opens the pane of the chat's session; null for a chat with no pane session. Whether the bottom offers it is the view's.
  onPane: (() => void) | null;
}

// The line under the composer: always there, with the model's line or nothing in it.
function Line({ line }: { line: string | null }): VNode {
  return <p class="field-status chat-line" role="status" data-testid="chat-line">{line}</p>;
}

// Why hera would refuse a send now, by a switch that does not end by itself (core/chat/standing.ts): drawn by the
// field only while one stands, whole, in the tone of what needs John.
function Standing({ reason }: { reason: string | null }): VNode | null {
  if (reason === null) return null;
  return <p class="field-status chat-standing" role="status" id={STANDING_ID} data-tone="attention" data-testid="chat-standing">{reason}</p>;
}

// The leaving of the chat, named by the view, which says what it writes; and beside it Flag, where the chat offers it (J272).
function Leave({ view, onLeave, onFlag }: { view: ChatView; onLeave: () => void; onFlag: (() => void) | null }): VNode {
  return (
    <>
      <Button testid="done-for-now" data={{ leave: leaveWord(view.id) }} busy={view.waits && "settling"} onClick={onLeave}>{view.leaveTitle}</Button>
      {onFlag !== null && <Button variants={["quiet"]} icon="flag" testid="chat-flag" busy={view.waits && "settling"} onClick={onFlag}>{L.flagAction}</Button>}
    </>
  );
}

// A press that does nothing: the hand of a control that is drawn as it stood.
const NOTHING = (): void => undefined;
const NO_WORD = (): (() => void) => NOTHING;

export function ChatBottom(props: ChatBottomProps): VNode {
  const { view } = props;
  const bottom = view.bottom;
  const inert = (key: string): boolean => props.inert?.has(key) === true;
  const flag = props.onFlag ?? null;
  // The control under an empty composer, as handed, while the view has one of the two there; else the view's own.
  const under = (bottom.type === "next" || bottom.type === "doneForNow") && props.leave !== undefined && props.leave !== null ? props.leave : bottom.type;
  return (
    <div class="chat-bottom" data-testid="chat-bottom" data-part="bottom">
      <div class="chat-pins" data-testid="chat-pins">{props.pinned}</div>
      <Chips words={props.chips ?? chipsDrawn(view)} busy={chipsSettle(view, props.sending) ? "settling" : chipsWait(view, props.sending)} tap={inert(CHIPS) ? NO_WORD : props.tapWord} />
      <Replies words={props.replies.words} disabled={props.replies.disabled} settling={props.replies.settling} tap={inert(REPLIES) ? NO_WORD : (word) => props.tapWord(word, true)} />
      {bottom.type === "needsPane" ? (
        <section class="panel">
          <Line line={view.line} />
          <div class="quote" data-tone="attention">
            {/* A chat marked while its session stands in a question is answered at no terminal: the mark's line says what to do, under no such head (CC-170). */}
            {bottom.reason !== CHAT_UNDER_QUESTION && <p class="label">{L.answerInThePaneHeading}</p>}
            <p data-testid="chat-reason">{bottom.reason}</p>
          </div>
          <div class="chat-acts">
            {view.offersPane && props.onPane !== null && <Button variants={["primary"]} icon="pane" testid="chat-bottom-pane" onClick={props.onPane}>{L.pane}</Button>}
            {offersNotAQuestion(view) && <Button variants={["quiet"]} testid="chat-noise" busy={view.waits && "settling"} onClick={props.onNotAQuestion}>{L.notAQuestionAction}</Button>}
            <Leave view={view} onLeave={props.onLeave} onFlag={flag} />
          </div>
        </section>
      ) : (
        <section class="panel">
          <Composer draft={view.draft} sendable={bottom.type === "send"} sending={props.sending} sendWaits={view.sendWaits} standing={view.standing !== null}
            wrapped={props.composerWrapped} fieldRef={props.composerRef} onTyped={props.onTyped} onFocus={props.onFocus} onBlur={props.onBlur} onSend={props.onSend} />
          <Standing reason={view.standing} />
          <Line line={view.line} />
          <div class="chat-acts">
            {under === "doneForNow" && <Leave view={view} onLeave={inert(LEAVE) ? NOTHING : props.onLeave} onFlag={flag !== null && inert(LEAVE) ? NOTHING : flag} />}
            {under === "next" && <Button variants={["primary"]} testid="chat-next" busy={view.waits && "settling"} onClick={inert(LEAVE) ? NOTHING : props.onNext}>{L.next}</Button>}
          </div>
        </section>
      )}
    </div>
  );
}
