// Reload (the design, 9.3): the button Health and Settings offer while hera
// serves another bundle than the page's own, and the question it asks first
// where what lives in memory alone would be dropped: a Positron draft, or
// the reply begun on a personal item's kept letter sheet, each in its own
// line, which core chooses (reloadQuestion of core/health/controls.ts).
//
// Whether an update is ready, whether to ask, and the reload itself are the
// app's watch of updates (core/app/update.ts), which this file reaches only
// through core's record of the question (ReloadAsked of
// core/health/controls.ts). The button is drawn waiting from John's tap, or
// his confirmation, until the page is told to reload. The question is the
// page's one confirmation (ui/chat/ConfirmDialog.tsx) under its own ids: it
// asks in the lines' words, offers the reload under its own name and Cancel,
// which has the focus as the sheet opens, so that Return never reloads by
// itself. It opens over the button that asked, so its act is drawn waiting
// for a settle time after the tap, and core takes no press made then.
// Cancel, Escape, the scrim and the close button reload nothing, and the
// button that asked has the focus again.
//
// A sheet is a modal dialog, which the browser draws above the cover of a
// hidden page: under the cover no question is drawn, and it is let go, as it
// is when the screen that holds the button goes.
//
// The button and the question are each a function of its props that calls no
// hook (Reload, ReloadConfirm); the hooks are useReload's, which ReloadButton
// and the freshness line's own control (ui/FreshnessLine.tsx) stand on. The
// record is keyed on the app, whose watch it is: one for the page, whatever
// pairing is in force.
import type { VNode } from "preact";
import { useEffect, useMemo, useRef } from "preact/hooks";
import type { InboxApp } from "../../core/app/inboxApp";
import { ReloadAsked, updateIsReady } from "../../core/health/controls";
import type { ReloadQuestion } from "../../core/health/controls";
import * as L from "../../core/lines";
import { signalOf } from "../cells";
import { Confirmation } from "../chat/ConfirmDialog";
import type { ConfirmationIds } from "../chat/ConfirmDialog";
import { Button } from "../look/Button";
import { useSettled } from "../look/useSettled";

export interface ReloadProps {
  // The button's test id: Health's, or Settings'.
  testid: string;
  // An update is ready, as core says: the button is drawn only then.
  offered: boolean;
  // A Reload is on its way: the button is drawn waiting, and takes no press.
  busy: boolean;
  // The button was pressed; it is handed itself, which takes the focus back from the question.
  onReload: (opener: EventTarget | null) => void;
}

export function Reload({ testid, offered, busy, onReload }: ReloadProps): VNode | null {
  if (!offered) return null;
  return <Button testid={testid} busy={busy} onClick={(event) => onReload(event.currentTarget)}>{L.reload}</Button>;
}

export interface ReloadConfirmProps {
  // The question, as core's record gave it in this drawing.
  asked: ReloadQuestion;
  // The button that asked, which takes the focus back; null where none is known.
  opener: HTMLElement | null;
  // John confirmed: core is asked, and reloads unless the act waits.
  onConfirm: () => void;
  // Cancel, Escape, the scrim and the close button: nothing reloads.
  onCancel: () => void;
}

// The question's own ids.
const IDS: ConfirmationIds = { root: "reload-ask", question: "reload-question", action: "reload-confirm", cancel: "reload-cancel" };

export function ReloadConfirm({ asked, opener, onConfirm, onCancel }: ReloadConfirmProps): VNode {
  return Confirmation({ question: asked.question, action: asked.action, ids: IDS, waits: asked.waits, opener, onConfirm, onCancel });
}

// John's Reload from one control of the page, over the app's watch of
// updates: the press, and the question to draw beside the control, null for
// none. Health's button, Settings' and the
// freshness line's `Update ready` are each one such control, and two of them
// stand on the page at once, the line's beside either of the others: the
// question is the watch's, one for the page, and is drawn by the control
// whose press asked it, and by no other, so that it stands once, over the
// button that asked, with that button's wait before its act.
export function useReload(app: InboxApp, hidden: boolean, now: () => number): { reload: (pressed: EventTarget | null) => void; question: VNode | null } {
  // John's Reload and its question, over the app's watch of updates.
  const asked = useMemo(() => new ReloadAsked(app.update, now), [app, now]);
  // The question goes with the screen that holds the button, and under the root's cover.
  useEffect(() => () => asked.letGo(), [asked]);
  useEffect(() => {
    if (hidden) asked.letGo();
  }, [asked, hidden]);
  // The button that asked last, for the question to give the focus back to.
  const opener = useRef<HTMLElement | null>(null);
  // Whether the question that stands is this control's own: its press asked it.
  const own = useRef(false);

  // An open and a close of the question draw the button's place again.
  if (!signalOf(app.update.asking).value) own.current = false;
  const standing = asked.drawn(hidden);
  const question = own.current ? standing : null;

  // It is drawn again once the wait of the question's act has had its time: each drawing sets the timer anew (the look's one hook).
  useSettled(() => asked.waitsFor());

  const reload = (pressed: EventTarget | null): void => {
    opener.current = pressed instanceof HTMLElement ? pressed : null;
    // Said before the watch is asked: the question opens in this press, and the drawing it begins reads whose it is.
    own.current = true;
    asked.ask();
  };
  return {
    reload,
    question: question === null ? null : <ReloadConfirm asked={question} opener={opener.current} onConfirm={() => void asked.confirm()} onCancel={() => asked.cancel()} />,
  };
}

export interface ReloadButtonProps {
  app: InboxApp;
  // Whether the page is hidden, and the root covered (the addendum, 4.15): no sheet stands over the screen meanwhile.
  hidden: boolean;
  // The page's clock, in milliseconds since 1970.
  now: () => number;
  // The button's test id: Health's, or Settings'.
  testid: string;
}

export function ReloadButton({ app, hidden, now, testid }: ReloadButtonProps): VNode {
  const { reload, question } = useReload(app, hidden, now);
  return (
    <>
      <Reload testid={testid} offered={updateIsReady(signalOf(app.update.state).value)} busy={signalOf(app.update.busy).value} onReload={reload} />
      {question}
    </>
  );
}
