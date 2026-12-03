// A menu's keys and its focus (the polish wave's audit 2, row 9; the menu
// guide's contract, as its scripted fallback has it, since neither Firefox
// nor Safari has `focusgroup`). A menu is the look's panel of row buttons
// (base.css, `.menu`): a row's in the list, an item's bar's and a chat's
// bar's. While one is open:
//
// - Down and Up move the focus to the next and the last item that can be
//   pressed, round the ends; Home and End go to the first and the last. An
//   item takes the focus by these keys and by the screen as the menu opens,
//   and by no Tab: an item of a menu says `tabindex="-1"` (Button's
//   `menu="item"`), so the menu is one stop, and Tab leaves it for what
//   follows it in the page.
// - The keys are the menu's only while the focus is inside it: the listener
//   is on the menu's own element. A key the menu moves by is kept from the
//   browser, which would scroll the list by it, and from the page's one key
//   listener (ui/App.tsx), which hears nothing of it.
// - When the focus comes to stand outside the menu, the menu shuts: by Tab,
//   by a key of the page's that gives another control the focus. The
//   control that opened it is no outside: a press on it shuts the menu by
//   its own click, and a shut at its focus would have that click open the
//   menu again.
//
// Escape, a press anywhere else and the choice of an item shut a menu as
// before, each screen's own; and each screen gives the focus back to the
// opener once the menu has gone, where the shutting left it nowhere.
//
// The move is plain code (menuMove); the rest is the listeners of one menu.

// The keys a menu moves by.
const MOVES: readonly string[] = ["ArrowDown", "ArrowUp", "Home", "End"];

// Where the key `key` moves the focus among a menu's `count` items that can
// be pressed, the focus standing on the item at `current`, or on none of
// them (-1): the item's place, or null for a key the menu does not move by
// and for a menu with no item to press. Down from the last is the first, and
// Up from the first the last; from none, Down is the first and Up the last.
export function menuMove(key: string, count: number, current: number): number | null {
  if (!MOVES.includes(key) || !(count > 0)) return null;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (current < 0 || current >= count) return key === "ArrowDown" ? 0 : count - 1;
  return (current + (key === "ArrowDown" ? 1 : -1) + count) % count;
}

// Whether a key held with `event`'s modifiers is the menu's: a bare key, and one that is no part of a text being composed.
function bare(event: KeyboardEvent): boolean {
  return !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.isComposing;
}

// The open menu `menu` moves by its keys and shuts, by `shut`, when the
// focus leaves it for anything but `opener()`, the control that opened it.
// The function given back takes both listeners off. A screen with no menu
// drawn (`menu` null) is given one that does nothing.
export function menuKeys(menu: HTMLElement | null, opener: () => HTMLElement | null, shut: () => void): () => void {
  if (menu === null) return () => undefined;
  const keyed = (event: KeyboardEvent): void => {
    if (!bare(event)) return;
    const items = [...menu.querySelectorAll<HTMLElement>("button:not(:disabled)")];
    const to = menuMove(event.key, items.length, items.findIndex((item) => item === document.activeElement));
    if (to === null) return;
    event.preventDefault();
    event.stopPropagation();
    items[to]?.focus({ preventScroll: true });
  };
  const focused = (event: FocusEvent): void => {
    const target = event.target;
    if (!(target instanceof Node) || menu.contains(target) || opener()?.contains(target) === true) return;
    shut();
  };
  menu.addEventListener("keydown", keyed);
  document.addEventListener("focusin", focused);
  return () => {
    menu.removeEventListener("keydown", keyed);
    document.removeEventListener("focusin", focused);
  };
}
