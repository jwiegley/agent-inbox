// Web push for this browser, in Settings (the design, 10.2; C7.10): the
// checkbox `Web push on this device`, this browser's subscription as hera
// served it, `Send a test`, and the block's one line; or, in a tab on iOS,
// the line that says the app must be installed first. A browser with no
// push at all has no block.
//
// Whether push is on, what a tap does and what hera said are the app's push
// model's (core/push.ts), and what the block draws of that model's view is
// core's, as one value (pushDrawn of core/settings/screen.ts). This file
// keeps what only a screen has: the model is opened when the block mounts,
// so that hera's row follows what the browser holds whenever Settings shows;
// and the checkbox's tap reaches the model with nothing awaited before it,
// so that the permission's prompt is the tap's own. The box then says again
// what the model says, and not what the tap left it at: it changes when the
// model's view does.
//
// The block is drawn by a function of its props that calls no hook
// (PushBlock), and the hooks are PushControl's alone.
import type { VNode } from "preact";
import { useEffect } from "preact/hooks";
import type { InboxApp } from "../../core/app/inboxApp";
import * as L from "../../core/lines";
import { pushDrawn, pushTurnsOff } from "../../core/settings/screen";
import type { PushDrawn } from "../../core/settings/screen";
import { signalOf } from "../cells";
import { Button } from "../look/Button";

export interface PushBlockProps {
  // The block, as core drew it of the model.
  drawn: PushDrawn;
  // The checkbox was tapped.
  onToggle: () => void;
  // `Send a test` was pressed.
  onTest: () => void;
}

// A state's attribute: `true` while it holds, and no attribute otherwise.
function flag(on: boolean): "true" | undefined {
  return on ? "true" : undefined;
}

export function PushBlock({ drawn, onToggle, onTest }: PushBlockProps): VNode {
  const { toggle } = drawn;
  return (
    <section class="setting" data-testid="push" data-view={drawn.view}>
      {drawn.install !== null && <p class="quote" data-testid="push-install">{drawn.install}</p>}
      {toggle !== null && (
        <label class="settings-check">
          <input type="checkbox" data-testid="push-toggle" checked={toggle.on} disabled={toggle.disabled} aria-busy={flag(toggle.busy)}
            onChange={(event) => {
              onToggle();
              event.currentTarget.checked = toggle.on;
            }} />
          <span>{L.webPushOnThisDevice}</span>
        </label>
      )}
      {drawn.state !== null && <p class="row-mark" data-testid="push-state">{drawn.state}</p>}
      {drawn.test !== null && <Button testid="push-test" busy={drawn.test.busy} onClick={onTest}>{L.sendATest}</Button>}
      <div role="status">
        {drawn.line !== null && <p class="quote" data-tone="attention" data-testid="push-line">{drawn.line}</p>}
      </div>
    </section>
  );
}

export interface PushControlProps {
  app: InboxApp;
}

export function PushControl({ app }: PushControlProps): VNode | null {
  // The model of the pairing in force; null without one, and in a page that was handed no push port.
  const model = signalOf(app.push).value;
  useEffect(() => {
    if (model !== null) void app.openPush();
  }, [model]);
  if (model === null) return null;
  const view = signalOf(model.view).value;
  const drawn = pushDrawn(view, signalOf(model.line).value, signalOf(model.busy).value);
  if (drawn === null) return null;
  const off = pushTurnsOff(view);
  return (
    <PushBlock drawn={drawn}
      onToggle={() => {
        void (off ? model.turnOff() : model.turnOn());
      }}
      onTest={() => void model.sendTest()} />
  );
}
