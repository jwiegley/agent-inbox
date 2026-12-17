// This browser's notifications, in Settings (J238; the design, 10.2 and
// 10.4; C7.10): one setting, `Notifications`, of three choices drawn as a
// group of radio options, `Off`, `While an Inbox tab is open` and `Always,
// by web push`, each of the two last over the line that says what it
// means; under the choice of web push, while it is on, this browser's
// subscription as hera served it and `Send a test`; and the block's one
// line. A choice is a button of the page, as every act is (the addendum,
// 4.1), which says that it is one radio of its group and whether it is the
// one chosen, with the look's round mark before its words: Tab reaches
// each (KM.5, D.13), where of a group of the browser's own radios it would
// reach one, and the mark follows the models and nothing a press left in
// the page. Only the choices this browser can be offered are drawn; in a tab on
// iOS the line that says the app must be installed first stands in web
// push's place, and where the browser can be offered neither, one line says
// so. Two checkboxes stood here before, which could both be on.
//
// Which choice holds, what is offered, what a press does and in what order
// are core's (core/settings/notify.ts), over the app's push model
// (core/push.ts) and the session's model of the page's own notifications
// (core/notifyHere.ts), and what the block draws of them is core's, as one
// value (notifyDrawn). This file keeps what only a screen has: the push
// model is opened when the block mounts, so that hera's row follows what
// the browser holds whenever Settings shows; the model of the page's own
// says again what it reads then, since the permission may have been
// changed in the browser while Settings was away; and a press on a choice
// reaches core with nothing awaited before it, so that the permission's
// prompt is the press's own. The group says what the models say: its mark
// moves when a model's view does, and not at the press.
//
// The block is drawn by a function of its props that calls no hook
// (NotificationsBlock), and the hooks are NotificationsControl's alone.
import type { VNode } from "preact";
import { useEffect, useMemo } from "preact/hooks";
import type { InboxApp } from "../../core/app/inboxApp";
import type { InboxSession } from "../../core/app/session";
import * as L from "../../core/lines";
import { NotifyChooser, notifyDrawn } from "../../core/settings/notify";
import type { NotifyChoice, NotifyDrawn } from "../../core/settings/notify";
import { signalOf } from "../cells";
import { Button } from "../look/Button";
import { flag } from "../side/SessionRow";

// The id of the setting's heading, which names the group; and the start of the id by which a choice names the line under it.
const LABEL_ID = "settings-notifications";
const SAYS_ID = "settings-notifications-says-";

export interface NotificationsBlockProps {
  // The block, as core drew it of the two models.
  drawn: NotifyDrawn;
  // A choice was pressed.
  onChoose: (choice: NotifyChoice) => void;
  // `Send a test` was pressed.
  onTest: () => void;
}

export function NotificationsBlock({ drawn, onChoose, onTest }: NotificationsBlockProps): VNode {
  return (
    <section class="setting" data-testid="notifications" data-choice={drawn.chosen ?? undefined} data-push={drawn.push ?? undefined} data-here={drawn.here ?? undefined}>
      <h2 class="label" id={LABEL_ID}>{L.notifications}</h2>
      {drawn.options.length > 0 && (
        <div class="settings-choices" role="radiogroup" aria-labelledby={LABEL_ID} aria-busy={flag(drawn.busy)}>
          {drawn.options.map((option) => [
            <button key={option.choice} type="button" class="btn btn--row" role="radio" aria-checked={option.chosen ? "true" : "false"} data-testid={"notify-" + option.choice}
              disabled={option.disabled ? true : undefined} aria-busy={flag(option.waits)} data-writing={flag(option.waits)}
              aria-describedby={option.says === null ? undefined : SAYS_ID + option.choice} onClick={() => onChoose(option.choice)}>
              <span class="radio" aria-hidden="true" />
              <span class="btn-label">{option.label}</span>
            </button>,
            option.says !== null && (
              <div class="settings-under" key={option.choice + "-under"}>
                <p class="field-status" id={SAYS_ID + option.choice} data-testid={"notify-" + option.choice + "-says"}>{option.says}</p>
                {option.choice === "always" && drawn.state !== null && <p class="row-mark" data-testid="push-state">{drawn.state}</p>}
                {option.choice === "always" && drawn.test !== null && <Button testid="push-test" busy={drawn.test.busy} onClick={onTest}>{L.sendATest}</Button>}
              </div>
            ),
          ])}
        </div>
      )}
      {drawn.install !== null && <p class="quote" data-testid="push-install">{drawn.install}</p>}
      {drawn.none !== null && <p class="quote" data-testid="notify-none">{drawn.none}</p>}
      <div role="status">
        {drawn.line !== null && <p class="quote" data-tone="attention" data-testid="notify-line">{drawn.line}</p>}
      </div>
    </section>
  );
}

export interface NotificationsControlProps {
  app: InboxApp;
  // The session of the pairing in force, whose model of the page's own notifications the second choice is; null while none stands.
  session: InboxSession | null;
}

export function NotificationsControl({ app, session }: NotificationsControlProps): VNode | null {
  // The push model of the pairing in force; null without one, and in a page that was handed no push port.
  const push = signalOf(app.push).value;
  // The model of the page's own, of the session in force; null without one, and in a page that was handed no port for it.
  const here = session === null ? null : session.notify;
  useEffect(() => {
    if (push !== null) void app.openPush();
  }, [push]);
  useEffect(() => {
    here?.look();
  }, [here]);
  // What carries a press out, over the two models: one for as long as they are the same two.
  const chooser = useMemo(() => new NotifyChooser({ push, here, onFault: (error) => session?.fault(error) }), [push, here, session]);
  const choosing = signalOf(chooser.busy).value;
  const drawn = notifyDrawn(push === null ? null : { view: signalOf(push.view).value, line: signalOf(push.line).value, busy: signalOf(push.busy).value, holding: signalOf(push.holding).value },
    here === null ? null : signalOf(here.view).value, choosing);
  if (drawn === null) return null;
  return <NotificationsBlock drawn={drawn} onChoose={(choice) => void chooser.choose(choice)} onTest={() => void push?.sendTest()} />;
}
