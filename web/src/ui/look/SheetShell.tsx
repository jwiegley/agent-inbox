// A sheet's anatomy (the look-and-feel addendum, 4.6): a native `dialog`
// named by its title, with a head of the title and the button that closes
// it, a body, and a foot of actions when there are any. Under 700 the sheet
// stands at the foot of what the keyboard leaves, and from 700 it is a
// centred dialog: that is base.css's.
//
// It is the anatomy alone. A caller opens the dialog with showModal(), by the
// element its ref is given, so that the browser gives it the dialog's role,
// makes it modal and draws its backdrop, which is the scrim: none of the
// three is written here. Opening, the focus's return to the opener, Escape,
// the scrim's click and the draft are the caller's.
import { toChildArray } from "preact";
import type { ComponentChildren, Ref, VNode } from "preact";
import { close } from "../../core/lines";
import { Button } from "./Button";

export interface SheetShellProps {
  // Which sheet it is, in the client's own words: the attribute `data-sheet`, and the end of the title's id.
  kind: string;
  // The title, by which the dialog is named: a line of core/lines.ts.
  title: string;
  // The close button's click.
  onClose: () => void;
  // The dialog's element, for the caller that opens it.
  dialogRef?: Ref<HTMLDialogElement>;
  // The dialog's own attribute. A caller that opens the dialog with showModal() gives none.
  open?: boolean;
  // The body.
  children?: ComponentChildren;
  // The actions at the foot; with none there is no foot.
  actions?: ComponentChildren;
}

export function SheetShell(props: SheetShellProps): VNode {
  const titleId = "sheet-title-" + props.kind;
  return (
    <dialog class="sheet" data-testid="sheet" data-sheet={props.kind} aria-labelledby={titleId} ref={props.dialogRef} open={props.open}>
      <header class="sheet-head">
        <h2 class="sheet-title" id={titleId}>
          {props.title}
        </h2>
        <Button variants={["icon", "quiet"]} icon="close" name={close} testid="sheet-close" onClick={props.onClose} />
      </header>
      <div class="sheet-body">{props.children}</div>
      {toChildArray(props.actions).length > 0 && <footer class="sheet-actions">{props.actions}</footer>}
    </dialog>
  );
}
