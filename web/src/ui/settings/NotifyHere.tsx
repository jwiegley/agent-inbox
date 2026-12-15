// The page's own notifications, in Settings (J224; core/notifyHere.ts): the
// checkbox `Notify here while this page is open`; under it the line that
// says what the switch does while it is on, that this tab stays connected
// in the background; or, where the browser refuses the permission, the
// line that says so in its place, since a tab that may notify of nothing
// does not stay connected. A browser with no
// notifications or no service worker has no block.
//
// Whether the switch is on and what a tap does are the session's model's
// (HereNotifier), and what the block draws of that model's view is core's,
// as one value (hereDrawn of core/settings/screen.ts). This file keeps what
// only a screen has: the model says again what it reads when the block
// mounts, since the permission may have been changed in the browser while
// Settings was away; and the checkbox's tap reaches the model with nothing
// awaited before it, so that the permission's prompt is the tap's own. The
// box then says again what the model says, and not what the tap left it at.
//
// The block is drawn by a function of its props that calls no hook
// (NotifyHereBlock), and the hooks are NotifyHereControl's alone.
import type { VNode } from "preact";
import { useEffect } from "preact/hooks";
import type { InboxSession } from "../../core/app/session";
import * as L from "../../core/lines";
import { hereDrawn } from "../../core/settings/screen";
import type { HereDrawn } from "../../core/settings/screen";
import { signalOf } from "../cells";

// The id by which the box names the line that says what it does.
const SAYS_ID = "settings-notify-here-says";

export interface NotifyHereBlockProps {
  // The block, as core drew it of the model.
  drawn: HereDrawn;
  // The checkbox was tapped.
  onToggle: () => void;
}

export function NotifyHereBlock({ drawn, onToggle }: NotifyHereBlockProps): VNode {
  return (
    <section class="setting" data-testid="notify-here" data-view={drawn.view}>
      <label class="settings-check">
        <input type="checkbox" class="check" data-testid="notify-here-toggle" checked={drawn.on} aria-describedby={drawn.says === null ? undefined : SAYS_ID}
          onChange={(event) => {
            onToggle();
            event.currentTarget.checked = drawn.on;
          }} />
        <span>{L.notifyHere}</span>
      </label>
      {drawn.says !== null && <p class="field-status" id={SAYS_ID} data-testid="notify-here-says">{drawn.says}</p>}
      <div role="status">
        {drawn.line !== null && <p class="quote" data-tone="attention" data-testid="notify-here-line">{drawn.line}</p>}
      </div>
    </section>
  );
}

export interface NotifyHereControlProps {
  // The session of the pairing in force, whose switch this is; null while none stands.
  session: InboxSession | null;
}

export function NotifyHereControl({ session }: NotifyHereControlProps): VNode | null {
  // The model of the session in force; null without one, and in a page that was handed no port for it.
  const model = session === null ? null : session.notify;
  useEffect(() => {
    model?.look();
  }, [model]);
  if (model === null) return null;
  const drawn = hereDrawn(signalOf(model.view).value);
  if (drawn === null) return null;
  return (
    <NotifyHereBlock drawn={drawn}
      onToggle={() => {
        void (drawn.on ? model.turnOff() : model.turnOn());
      }} />
  );
}
