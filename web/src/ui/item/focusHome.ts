// Where the focus goes when what had it has gone (the polish wave's audit
// 1, row 15): a keyboard, and a reader of the page, begin again at the top
// of the document whenever the focus is left on nothing, and two things of
// the page left it there.
//
// - An item opened in the page's one pane. The row that opened it went with
//   the list, in whose place the item's screen stands: the item's question
//   takes the focus, without scrolling, as it does after each move of the
//   pass (ui/item/ItemScreen.tsx).
// - The strip's Undo, gone while it had the focus: pressed, or its hold
//   over. The focus is handed to the question of the item on screen, and
//   with no item on screen to the control of the list's selected row. Where
//   neither stands there is nothing of John's to hand it to, and it is
//   left where the browser put it.
//
// In both the focus is moved only where it stands nowhere: one that John
// has put on a control is his. The rules are plain code; the one function
// that reads the page finds the element.

// Whether an item's screen gives its question the focus as it first shows
// an item: where the screen is the page's one pane (`single`), it showed no
// item before (`shownBefore`) and shows one now (`shown`), and the focus
// stands nowhere.
export function opensWithTheFocus(p: { single: boolean; shownBefore: boolean; shown: boolean; focusNowhere: boolean }): boolean {
  return p.single && !p.shownBefore && p.shown && p.focusNowhere;
}

// Whether the focus is handed on as the strip is drawn: the Undo had it as
// the drawing began (`hadFocus`), the drawing offers no Undo (`offered`),
// and the focus stands nowhere after it.
export function undoHandsTheFocusOn(p: { hadFocus: boolean; offered: boolean; focusNowhere: boolean }): boolean {
  return p.hadFocus && !p.offered && p.focusNowhere;
}

// What the focus is handed to, in `page`: the question of the item on screen; with none, the control of the list's selected row; null where neither stands.
export function focusHome(page: ParentNode): HTMLElement | null {
  return page.querySelector<HTMLElement>('[data-testid="panel-question"]') ?? page.querySelector<HTMLElement>('[data-testid="row"][data-selected="true"] [data-testid="row-open"]');
}
