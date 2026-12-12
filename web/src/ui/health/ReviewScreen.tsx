// The router review's screen (S12.1; C3.2, C3.5; the design, section 8):
// what changed in the conductor's repository since the copy of the router
// that John approved, for him to read, and Approve for its head. It is
// pushed over Health and is the detail's whole, as a screen pushed over the
// Fleet is: its bar, with the way back and its heading; what the frame pins;
// its one scroller, with the line of a read or an approval that failed, the
// commits and the files; and its foot.
//
// A diff is text (P1): it reaches the page as the one text node of a `pre`,
// the string hera's answer spelt, and through nothing that would read it as
// markup, as formatted text or as a link. So do a commit's subject and a
// file's path. The `pre` stands in the look's pane box (base.css), in the
// pane's colours and face, which scrolls sideways in itself: no line of a
// diff is folded.
//
// What is drawn is core's, as one value (core/health/reviewScreen.ts) of the
// model's view (core/side/review.ts); this file decides nothing. It keeps
// what only a screen has:
//
// - the reading: the review is read as the screen comes, and again each
//   time the page may show text again and at each purge, by core's one
//   function, which reads nothing for a hidden page;
// - the question asked before the approval, which is core's record
//   (ApproveAsked): the screen opens it at Approve, draws it while that
//   record says so, as the page's one confirmation
//   (ui/chat/ConfirmDialog.tsx) under the review's ids, and only its act
//   approves, through the record, once. It goes under the root's cover, at
//   every purge, and with the screen;
// - one more drawing when the wait of the question's act has had its time;
// - the focus, which goes to the heading as the screen opens and back to
//   the control that opened it when it goes.
//
// At the foot (C3.5): Approve, while the model offers the head, drawn
// waiting while an approval is out; else, while a diff of the review is
// altered, the line that says only hera's terminal approves it; else,
// where there is nothing he can approve from here, the line that says so:
// before a first approval, where it is made, and at the approved head, that
// nothing is to approve. After every approval the model has read the review
// again, and the screen draws what it then holds.
//
// The screen is drawn by a function of its props that calls no hook
// (ReviewDrawn), and so is the question (ApproveConfirm); the hooks are
// ReviewScreen's alone. The record is keyed on the session, whose review it
// asks about.
import type { ComponentChildren, RefObject, VNode } from "preact";
import { useEffect, useMemo, useRef } from "preact/hooks";
import type { InboxSession } from "../../core/app/session";
import { ApproveAsked, reviewScreen, showReview } from "../../core/health/reviewScreen";
import type { ApproveQuestion, ReviewScreenModel } from "../../core/health/reviewScreen";
import * as L from "../../core/lines";
import { signalOf } from "../cells";
import { Confirmation } from "../chat/ConfirmDialog";
import type { ConfirmationIds } from "../chat/ConfirmDialog";
import { Button } from "../look/Button";
import { Time } from "../look/Time";
import { useSettled } from "../look/useSettled";
import { useHeadingFocus } from "../side/DetailParts";

export interface ReviewDrawnProps {
  // The screen, as core made it.
  screen: ReviewScreenModel;
  // The zone a commit's exact time is read in.
  timeZone: string;
  // Where the screen finds its heading once it is drawn.
  heading?: RefObject<HTMLHeadingElement>;
  // What the frame pins under the bar.
  pinned?: ComponentChildren;
  // The question asked before the approval, which the screen draws and this places as its last; nothing while none is asked.
  question?: ComponentChildren;
  // The way back to Health.
  onBack: () => void;
  // Approve was pressed; it is handed the button itself, which takes the focus back from the question.
  onApprove: (opener: EventTarget | null) => void;
}

// The review as it stands, of core's one value: a function of its props,
// which calls no hook. The bar; what the frame pins; the scroller, which is
// the screen's last part where there is no foot; and the foot, pinned under
// it on the look's panel.
export function ReviewDrawn({ screen, timeZone, heading, pinned, question, onBack, onApprove }: ReviewDrawnProps): VNode {
  const foot = screen.foot;
  return (
    <div class="side" data-testid="review" data-approvable={screen.approvable ?? undefined}>
      <header class="bar">
        <Button variants={["icon", "quiet"]} icon="back" name={L.back} testid="review-back" onClick={onBack} />
        <h1 class="bar-title" data-testid="review-title" tabindex={-1} ref={heading}>{screen.title}</h1>
      </header>
      {pinned}
      <div class={foot === null ? "scroll scroll--last side-scroll" : "scroll side-scroll"}>
        {screen.line !== null && <p class="quote" data-tone="attention" role="status" data-testid="review-line">{screen.line}</p>}
        {screen.commits.length > 0 && (
          <section class="side-section">
            <h2 class="label">{L.commits}</h2>
            <ul class="side-list">
              {screen.commits.map((commit) => (
                <li class="review-commit" key={commit.commit} data-testid="review-commit" data-commit={commit.commit}>
                  <p data-testid="review-subject">{commit.subject}</p>
                  <p class="row-mark">
                    <span class="mono" data-testid="review-short">{commit.short}</span>
                    {commit.age !== null && <Time at={commit.at} text={commit.age} timeZone={timeZone} testid="review-age" />}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}
        {screen.files.length > 0 && (
          <section class="side-section">
            <h2 class="label">{L.files}</h2>
            <ul class="review-files">
              {screen.files.map((file) => (
                <li class="review-file" key={file.path} data-testid="review-file" data-path={file.path} data-altered={file.diff_altered ? "true" : undefined}>
                  <p class="mono" data-testid="review-path">{file.path}</p>
                  <div class="pane review-diff">
                    <pre data-testid="review-diff">{file.diff}</pre>
                  </div>
                  {file.diff_truncated && <p class="row-mark" data-testid="review-truncated">{L.diffTruncated}</p>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {foot !== null && (
        <footer class="panel">
          {foot.type === "approve" ? (
            <div class="side-foot">
              <Button variants={["primary"]} testid="review-approve" busy={foot.waits} onClick={(event) => onApprove(event.currentTarget)}>{L.approve}</Button>
            </div>
          ) : foot.type === "nothing"
            ? <p class="quote" data-testid="review-nothing">{foot.line}</p>
            : <p class="quote" data-tone="attention" data-testid={foot.type === "altered" ? "review-altered" : "review-first"}>{foot.line}</p>}
        </footer>
      )}
      {question}
    </div>
  );
}

export interface ApproveConfirmProps {
  // The question, as core's record gave it in this drawing.
  asked: ApproveQuestion<HTMLElement>;
  // John confirmed: core's record is asked, and approves unless the act waits.
  onApprove: () => void;
  // Cancel, Escape, the scrim and the close button: nothing is sent.
  onCancel: () => void;
}

// The review's own ids.
const IDS: ConfirmationIds = { root: "review-confirm", question: "review-confirm-question", action: "confirm-approve", cancel: "confirm-cancel" };

// The question before the approval, `Approve 9e8d7c6?`: the page's one
// confirmation, which offers the approval under its own name and Cancel,
// which has the focus as the sheet opens, so that Return approves nothing
// by itself. It opens over the button that asked, so its act is drawn
// waiting for a settle time after the tap, and core takes no press made
// then. Once it has closed, the button that asked has the focus again,
// where it still stands.
export function ApproveConfirm({ asked, onApprove, onCancel }: ApproveConfirmProps): VNode {
  return Confirmation({ question: asked.question, action: asked.action, ids: IDS, waits: asked.waits, opener: asked.opener, onConfirm: onApprove, onCancel });
}

export interface ReviewScreenProps {
  // The session of the pairing in force, whose review this shows.
  session: InboxSession;
  // Whether the page is hidden, and the root covered (the addendum, 4.15): no sheet stands over the screen meanwhile.
  hidden: boolean;
  // The page's clock, in milliseconds since 1970.
  now: () => number;
  // The zone the screen shows its times in.
  timeZone: string;
  // The way back to Health, the screen under this one.
  onBack: () => void;
  // What the frame pins under the bar: the freshness line, the notice and the strip in the one pane under 700, and the strip alone beside a list.
  pinned?: ComponentChildren;
}

export function ReviewScreen({ session, hidden, now, timeZone, onBack, pinned }: ReviewScreenProps): VNode {
  const review = session.review;

  // The review is read as the screen comes, and again each time the page may
  // show text again and at each purge, which forgets it.
  const shows = signalOf(session.shows).value, purges = signalOf(session.purges).value;
  useEffect(() => showReview(review, shows), [review, shows, purges]);

  // The question asked before the approval, which goes with the screen.
  const asked = useMemo(() => new ApproveAsked<HTMLElement>(review, now, (error) => session.fault(error)), [session, review, now]);
  useEffect(() => () => asked.gone(), [asked]);

  // Each change of the model's view draws the screen again, made anew of
  // that view and of no drawing between two of them; and so does an open or
  // a close of the question, which is asked of core's record in the drawing,
  // under the cover too, where it is let go of.
  const view = signalOf(review.view).value;
  const screen = useMemo(() => reviewScreen(view, now()), [view, now]);
  void signalOf(asked.changes).value;
  const question = asked.drawn(hidden);

  // The screen is drawn again once the wait of the question's act has had its time: each drawing sets the timer anew (the look's one hook).
  useSettled(() => asked.waitsFor());

  const heading = useRef<HTMLHeadingElement>(null);
  useHeadingFocus(heading);

  return (
    <ReviewDrawn screen={screen} timeZone={timeZone} heading={heading} pinned={pinned} onBack={onBack}
      onApprove={(opener) => void asked.ask(opener instanceof HTMLElement ? opener : null)}
      question={question !== null && <ApproveConfirm asked={question} onApprove={() => void asked.confirm()} onCancel={() => void asked.cancel()} />} />
  );
}
