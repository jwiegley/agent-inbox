// Auto-approve, in Settings (John's word of 2026-12-03): the checkbox
// `Auto-approve`, what it does in one line, and one line more for why it
// cannot be pressed, or for what hera said to his last press. The setting is
// hera's, one for every device, and the box says what she has
// (core/settings/autoApprove.ts): a press asks her for the change, and the
// box turns when she has answered, or when her health says that another
// device turned it.
//
// The block is drawn once hera has said that she has the setting, and not
// before: a gateway that does not offer it leaves Settings with no
// Auto-approve at all, no box he could not use and no line (J99, J123).
// And it is drawn from a showing's first drawing or not at all in that
// showing: a Settings that is drawn never gains it, since it would move
// every setting under it by no press of his (J117); it is there the next
// time Settings is opened. Once drawn, its last line's room is always there
// (settings.css, .settings-said): nothing under it moves when a line is
// said and when it goes, when the box turns, and when hera is lost and
// heard again.
//
// This file keeps what only a screen has: whether hera had said when this
// showing of Settings opened, asked once for the pairing's model and kept
// while the screen is drawn; the model is told when the block mounts, and
// again whenever hera is heard anew, so that her settings are read when
// Settings shows; and the box says again what the model says, not what the
// press left it at.
//
// Under it, where hera has said that she has it, stands a second box,
// "Auto-allow even for risky operations" (John's J247 of 2026-12-20;
// CC-222), with which she approves a protected question too while
// Auto-approve is on: drawn by the same rules, from a showing's first
// drawing or not at all, with its own line's room, and disabled while she
// has Auto-approve off (core's `autoApproveProtectedDrawn`). It is read by
// Auto-approve's own read as Settings shows, which is asked once for both.
// Where it stands, Auto-approve's line says that a protected question comes
// to him unless it is checked.
//
// The block is drawn by a function of its props that calls no hook
// (AutoApproveBlock), and the hooks are AutoApproveControl's alone.
import type { VNode } from "preact";
import { useEffect, useMemo } from "preact/hooks";
import type { InboxApp } from "../../core/app/inboxApp";
import type { InboxSession } from "../../core/app/session";
import * as L from "../../core/lines";
import { autoApproveDrawn, autoApproveProtectedDrawn, saidAtOpening } from "../../core/settings/autoApprove";
import type { AutoApproveDrawn } from "../../core/settings/autoApprove";
import { signalOf } from "../cells";
import { flag } from "../side/SessionRow";

// The ids by which the box names the line that says what it does, and the line under it; and the second box's line.
const SAYS_ID = "settings-auto-approve-says";
const SAID_ID = "settings-auto-approve-said";
const BELOW_SAID_ID = "settings-auto-approve-protected-said";

export interface AutoApproveBlockProps {
  // The box, as core drew it of the model.
  drawn: AutoApproveDrawn;
  // The box was pressed: what it would then read.
  onSet: (enabled: boolean) => void;
  // The second box under it, as core drew it of its own model; null, or not given, where it is not drawn.
  below?: AutoApproveDrawn | null;
  // The second box was pressed: what it would then read.
  onSetBelow?: (enabled: boolean) => void;
}

export function AutoApproveBlock({ drawn, onSet, below = null, onSetBelow }: AutoApproveBlockProps): VNode {
  return (
    <section class="setting" data-testid="auto-approve">
      <label class="settings-check">
        <input type="checkbox" class="check" data-testid="auto-approve-toggle" checked={drawn.checked} disabled={drawn.disabled} aria-busy={flag(drawn.busy)}
          aria-describedby={SAYS_ID + " " + SAID_ID}
          onChange={(event) => {
            onSet(event.currentTarget.checked);
            event.currentTarget.checked = drawn.checked;
          }} />
        <span>{L.autoApprove}</span>
      </label>
      <p class="field-status" id={SAYS_ID} data-testid="auto-approve-says">{below === null ? L.autoApproveSays : L.autoApproveSaysBeside}</p>
      <div class="settings-said" id={SAID_ID} role="status">
        {drawn.line !== null && <p class="quote" data-tone={drawn.attention ? "attention" : undefined} data-testid="auto-approve-line">{drawn.line}</p>}
      </div>
      {below !== null && <label class="settings-check">
        <input type="checkbox" class="check" data-testid="auto-approve-protected-toggle" checked={below.checked} disabled={below.disabled} aria-busy={flag(below.busy)}
          aria-describedby={BELOW_SAID_ID}
          onChange={(event) => {
            onSetBelow?.(event.currentTarget.checked);
            event.currentTarget.checked = below.checked;
          }} />
        <span>{L.autoApproveProtected}</span>
      </label>}
      {below !== null && <div class="settings-said" id={BELOW_SAID_ID} role="status">
        {below.line !== null && <p class="quote" data-tone={below.attention ? "attention" : undefined} data-testid="auto-approve-protected-line">{below.line}</p>}
      </div>}
    </section>
  );
}

export interface AutoApproveControlProps {
  app: InboxApp;
  // The session of the pairing in force, whose connection's line the box says while hera is not heard.
  session: InboxSession;
}

export function AutoApproveControl({ app, session }: AutoApproveControlProps): VNode | null {
  const model = signalOf(app.autoApprove).value;
  const second = signalOf(app.autoApproveProtected).value;
  // Asked once as this showing of Settings opens, for each of the pairing's models, and never again while the screen is drawn (J117).
  const atOpening = useMemo(() => saidAtOpening(model), [model]);
  const secondAtOpening = useMemo(() => saidAtOpening(second), [second]);
  const heard = signalOf(app.syncState).value.name === "live";
  // The connection's line is read at each drawing, which every change of the connection makes.
  void signalOf(app.connection).value;
  // One read for both boxes: Auto-approve's model hands hera's answer on to the second box's (inboxApp).
  useEffect(() => {
    if (model !== null && heard) void model.open();
  }, [model, heard]);
  if (model === null) return null;
  const drawn = autoApproveDrawn({ known: signalOf(model.known).value, atOpening, busy: signalOf(model.busy).value, line: signalOf(model.line).value, heard,
    offlineLine: session.offlineLine() });
  if (drawn === null) return null;
  const below = second === null ? null : autoApproveProtectedDrawn({ known: signalOf(second.known).value, atOpening: secondAtOpening,
    busy: signalOf(second.busy).value, line: signalOf(second.line).value, heard, offlineLine: session.offlineLine(), first: drawn });
  return <AutoApproveBlock drawn={drawn} onSet={(enabled) => void model.set(enabled)} below={below} onSetBelow={(enabled) => void second?.set(enabled)} />;
}
