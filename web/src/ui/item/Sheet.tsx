// A sheet over the item (S6.4, S6.9; the look-and-feel addendum, 4.6): the
// one dialog a Reply, a No, then chat, a steward's condition, More options
// and Drop's confirmation are drawn in. Its anatomy, and that it rises from
// the foot under 700 CSS pixels and stands at the centre from there, are the
// look's (SheetShell, base.css); this file is what a sheet does:
//
// - it is opened as a modal dialog for as long as its component stands, so
//   that the browser gives it the dialog's role, draws the scrim behind it
//   and keeps everything behind it out of reach: under an open sheet no
//   control and no key of the page behind takes anything;
// - as it opens, the focus goes to the control `focus` names, the field of a
//   sheet that has one; without one, where the browser puts it;
// - Escape, which the dialog hears as `cancel`, a press on the scrim, which
//   is a click outside the dialog's own box, and the shell's close button
//   all ask `onClose`: the dialog is closed when its component goes, and
//   never by itself, so that what the sheet holds is its caller's to keep;
// - once it has closed, the control that opened it has the focus again,
//   where that control still stands.
//
// It opens in the commit that draws it, before the browser paints and inside
// the press that asked for it, so that a phone raises its keyboard for the
// field.
import type { ComponentChildren, VNode } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import { keyAction } from "../../core/app/keyMap";
import type { KeyContext } from "../../core/app/keyMap";
import { pressOf } from "../keys";
import { SheetShell } from "../look/SheetShell";

// The sheets of an item, each by the word the shell's `data-sheet` carries.
export type SheetKind = "reply" | "no-then-chat" | "condition" | "more-options" | "drop";

export interface SheetProps {
  kind: SheetKind;
  // The title, by which the dialog is named: a line of core/lines.ts.
  title: string;
  // Escape, the scrim and the close button: the sheet is to be closed, what it holds kept.
  onClose: () => void;
  // The control that opened the sheet, which takes the focus back; null where none is known, and the browser's own return stands.
  opener: HTMLElement | null;
  // The test id of the control in the sheet that takes the focus as it opens: the first of that id that is not disabled.
  focus?: string;
  // The body.
  children?: ComponentChildren;
  // The actions at the foot.
  actions?: ComponentChildren;
}

// The place a key of a sheet's field is pressed in, as the key map names it:
// over an item, under an open sheet, the field focused.
const IN_FIELD: KeyContext = { screen: "item", fieldFocused: true, sheetOpen: true, armed: false };

// Whether `event` is the key that sends from a sheet's field (the design,
// section 8). The rule is the key map's and is asked of it, never written
// again here: the press that is `send` there, Return with Cmd or with Ctrl
// and nothing else held, pressed once, and no part of a text being composed.
// Return alone is the field's own, and Return with anything else held sends
// nothing.
export function sendsFromField(event: Parameters<typeof pressOf>[0]): boolean {
  return keyAction(pressOf(event), IN_FIELD)?.type === "send";
}

export function Sheet(props: SheetProps): VNode {
  const dialog = useRef<HTMLDialogElement>(null);
  // The latest of what the caller gave, for the listeners made once.
  const latest = useRef(props);
  latest.current = props;
  useLayoutEffect(() => {
    const el = dialog.current;
    if (el === null) return undefined;
    const cancelled = (event: Event): void => {
      event.preventDefault();
      latest.current.onClose();
    };
    const clicked = (event: MouseEvent): void => {
      const box = el.getBoundingClientRect();
      const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
      if (event.target === el && !inside) latest.current.onClose();
    };
    el.addEventListener("cancel", cancelled);
    el.addEventListener("click", clicked);
    if (!el.open) el.showModal();
    const first = latest.current.focus;
    if (first !== undefined) el.querySelector<HTMLElement>('[data-testid="' + first + '"]:not(:disabled)')?.focus();
    return () => {
      el.removeEventListener("cancel", cancelled);
      el.removeEventListener("click", clicked);
      if (el.open) el.close();
      const opener = latest.current.opener;
      if (opener !== null && opener.isConnected) opener.focus();
    };
  }, []);
  return (
    <SheetShell kind={props.kind} title={props.title} onClose={props.onClose} dialogRef={dialog} actions={props.actions}>
      {props.children}
    </SheetShell>
  );
}
