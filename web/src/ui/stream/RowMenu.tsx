// A row's menu (S5.6; the look-and-feel addendum, 4.7): what the native long
// press gave, both swipes' actions and then Open pane, Not a question and
// Copy id, each a row button under its own words. The actions are core's
// (stream/rowActions.ts), and so is each one's name; what an action does is
// the screen's, which is handed each press with its click's own count. It is the look's panel, and where it stands is its row's to
// say (stream.css). It is a function of its props and keeps nothing. Which
// of its items takes the focus as it opens is said here (menuFocus): the
// first that starts no write. It is a menu to a reader of the page, and its
// items a menu's: it moves by the arrows, Home and End, and Tab leaves it
// (look/menuKeys.ts; the polish wave's audit 2, row 9).
//
// A chat's Done for now is an item of its row's menu, a write as Mark read
// is (S5.6; C3.4): it waits with the row's writes, and never takes the focus
// as the menu opens.
//
// Where the menu hangs is said here too (placeRowMenu; the polish wave's
// audit 2, row 1): under its row's buttons, and above them where the list's
// scroller would cut it at its foot and has room for it above. The rule is
// core's (stream/selection.ts's menuHangs); this file reads the boxes and
// says the outcome on the menu itself, `data-place="above"`, which the
// sheet reads (stream.css). It writes no style.
import type { VNode } from "preact";
import { more } from "../../core/lines";
import { rowActionName, startsWrite } from "../../core/stream/rowActions";
import type { RowAction } from "../../core/stream/rowActions";
import { clearOfItsFoot, menuHangs } from "../../core/stream/selection";
import type { IconName } from "../icons";
import { Button } from "../look/Button";
import type { Busy } from "../look/Button";

// What `data-action` says of an action, on a row's button and on a menu's
// item: `answer:<key>` for an answer, and one word for any other.
export function actionCode(action: RowAction): string {
  switch (action.type) {
    case "answer": return "answer:" + action.key;
    case "more": return "more";
    case "open": return "open";
    case "read": return "read";
    case "chat": return "chat";
    case "flag": return "flag";
    case "openPane": return "pane";
    case "notAQuestion": return "noise";
    case "copyId": return "copy";
    case "doneForNow": return "done";
    case "reply": return "reply";
  }
}

// The item of the menu of `actions` that takes the focus as the menu opens,
// by its code: the first that starts no write, so that a key which reaches
// the menu before John has looked at it, as a Return held on More would,
// presses no answer, no Mark read, no Done for now, no Chat and no Not a
// question. Every menu
// of a row ends with Copy id, so there is one; null for a menu of writes
// alone, which then takes no focus.
export function menuFocus(actions: readonly RowAction[]): string | null {
  const first = actions.find((action) => !startsWrite(action));
  return first === undefined ? null : actionCode(first);
}

// The look's icon for an action that has one (the addendum, section 9).
export function actionIcon(action: RowAction): IconName | undefined {
  switch (action.type) {
    case "read": return "check";
    // A chat's Done for now is its Read, and draws the same check; its name stays its own (J253's review: in its words it
    // widened a chat row's end over its title).
    case "doneForNow": return "check";
    case "chat": return "chat";
    case "flag": return "flag";
    case "openPane": return "pane";
    case "copyId": return "copy";
    default: return undefined;
  }
}

// The open menu of a row of the list `list` is hung where it has room: read
// once the menu is in the page and before the browser paints it, so that it
// is first seen where it stays. The scroller's box is the one a row is seen
// in (clearOfItsFoot). A list with no open menu, or one in no scroller, is
// left as it is.
export function placeRowMenu(list: Element | null): void {
  const menu = list?.querySelector(".row > .menu") ?? null, scroller = list?.closest(".scroll") ?? null;
  if (menu === null || scroller === null) return;
  const box = clearOfItsFoot(scroller.getBoundingClientRect(), parseFloat(getComputedStyle(scroller).paddingBottom));
  const above = (): DOMRect => {
    menu.setAttribute("data-place", "above");
    return menu.getBoundingClientRect();
  };
  menu.removeAttribute("data-place");
  if (menuHangs(menu.getBoundingClientRect(), above, box) === "below") menu.removeAttribute("data-place");
}

export interface RowMenuProps {
  // The row's menu, as rowActions gives it.
  actions: readonly RowAction[];
  // The row's writes wait (Row's `busy`): the items that start one wait.
  busy: Busy;
  // A press on an item, with the count of its click (the event's `detail`).
  onAct: (action: RowAction, clicks: number) => void;
}

export function RowMenu({ actions, busy, onAct }: RowMenuProps): VNode {
  const focus = menuFocus(actions);
  return (
    <div class="menu" role="menu" aria-label={more} data-testid="row-menu">
      {actions.map((action) => {
        const code = actionCode(action);
        // The item that takes the focus as the menu opens says so, for the screen that puts the focus there.
        const data: Readonly<Record<string, string>> = code === focus ? { action: code, focus: "true" } : { action: code };
        return (
          <Button key={code} variants={["row"]} menu="item" icon={actionIcon(action)} testid="menu-item" data={data} busy={startsWrite(action) && busy} onClick={(event) => onAct(action, event.detail)}>
            {rowActionName(action)}
          </Button>
        );
      })}
    </div>
  );
}
