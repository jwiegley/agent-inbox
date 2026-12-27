// The focus of a text box on a touch screen, for every text box of the page
// (CC-278; John's J282: a tap on the box showed no keyboard). What took the
// keyboard away as it rose was the item's panel, which the screen drew anew
// for the height that the keyboard left (`writesInPanel`, below). The rest
// of this file is for a box that has the focus and no keyboard.
//
// iOS raises its keyboard for a focus that a tap gives and for no other. A
// box that the page focused by itself looks ready and has no keyboard, and
// WebKit then keeps an account of its own of whether that box's keyboard
// stands: where the account says that it does, a tap on the box, which has
// the focus already, asks for none. By WebKit's source the account is made
// anew only once the box has lost the focus for a turn; to blur it and focus
// it again in one turn changes nothing. So, on a touch screen:
//
// - the page gives a text box the focus only inside a gesture of John's
//   (`mayFocus`, which the two effects of the item's screen ask that focus
//   one), and never while it is hidden;
// - as the page is hidden, a text box that has the focus lets it go, so that
//   on his return his first tap is a tap on a box without it;
// - and a finger that comes down on a box that has had the focus a while,
//   with no keyboard, takes the focus from it, and the browser gives it back
//   by the same tap, as it does for any box he taps. It is only taken away
//   here: the browser puts the caret where he tapped.
//
// A box that takes keys while no keyboard is on the screen has a hardware
// keyboard, and is left alone. So is every box but an item's and a chat's
// (`WATCHED`): a blur fires a field's `change`, by which Settings keeps what
// its fields hold, and a quick reply he had emptied to type it anew went as
// he turned to another app. An item's box and a chat's composer keep their
// words as he types them and hear no `change`. Where the device has a mouse
// or a trackpad, as a Mac, nothing here does anything.
import { hasKeys } from "../ports";
import { isTextField } from "./viewport";

// How long a box has the focus before a tap on it is read as one that found no keyboard: a keyboard takes up to 0.6 s to come.
export const RAISE_MS = 1_000;

// Where the boxes stand from which the watch takes the focus: an item's screen, its sheets with it, and a chat's.
const WATCHED = ".item, .chat";

// Whether the page may give a text box the focus now. `active` is whether the browser counts a gesture of his as under way, undefined where it does not say.
export function mayFocus(p: { touch: boolean; hidden: boolean; active: boolean | undefined } = {
  touch: !hasKeys(), hidden: document.visibilityState === "hidden", active: navigator.userActivation?.isActive,
}): boolean {
  return !p.touch || (!p.hidden && p.active !== false);
}

// Whether a text field of the panel of `pane`, an item's screen, has the focus: the panel is then not moved, since its field would be drawn anew
// and the keyboard go with the old one (ItemScreen.tsx, `fit`).
export function writesInPanel(pane: { contains(el: Element): boolean }, focused: Element | null = document.activeElement): boolean {
  return focused !== null && isTextField(focused) && pane.contains(focused) && focused.closest(".panel") !== null;
}

// The field that he writes in, in the panel of `pane`, brought into sight with its Send over the keyboard, as far as it is out of it: called as
// the height that the keyboard leaves changes, and at no drawing, so that a place he scrolled to stays (styles/item.css lets the item scroll then).
export function showField(pane: HTMLElement): void {
  const field = document.activeElement;
  if (!browserPage.keyboard() || field === null || !writesInPanel(pane, field)) return;
  (field.closest(".item-typed") ?? field).scrollIntoView({ block: "nearest" });
}

// An event, as much of it as the watch reads.
export interface FocusEventSeen { readonly type: string; readonly timeStamp: number; readonly target: unknown; readonly pointerType?: string }

// What the watch needs of the page, so that a test can stand in for it.
export interface FocusPage {
  // The element that has the focus, where it stands in a screen that the watch is for (`WATCHED`); else null.
  focused(): { tagName: string; type?: string; isContentEditable?: boolean; blur(): void } | null;
  // Whether a keyboard stands on the screen, as the root says of itself (viewport.ts).
  keyboard(): boolean;
  hidden(): boolean;
  listen(type: string, heard: (event: FocusEventSeen) => void): () => void;
}

const browserPage: FocusPage = {
  focused: () => (document.activeElement instanceof HTMLElement && document.activeElement.closest(WATCHED) !== null ? document.activeElement : null),
  keyboard: () => document.documentElement.getAttribute("data-keyboard") === "open",
  hidden: () => document.visibilityState === "hidden",
  // Not in the capture phase: a chat's screen hears the press first, by which it knows that John writes on (core/chat/writing.ts).
  listen: (type, heard) => {
    document.addEventListener(type, heard, { passive: true });
    return () => document.removeEventListener(type, heard);
  },
};

// Keeps the last two of the rules above from now until the function given back is called.
export function watchTextFocus(touch: boolean = !hasKeys(), page: FocusPage = browserPage): () => void {
  if (!touch) return () => undefined;
  // When the box that has the focus took it, and whether it took a key with no keyboard on the screen.
  let since = 0, keys = false;
  const letGo = (): void => {
    const box = page.focused();
    if (box !== null && isTextField(box) && (page.keyboard() || !keys)) box.blur();
  };
  const typed = (): void => {
    if (!page.keyboard()) keys = true;
  };
  const ends = [
    page.listen("focusin", (event) => {
      since = event.timeStamp;
      keys = false;
    }),
    page.listen("keydown", typed),
    page.listen("input", typed),
    page.listen("visibilitychange", () => {
      if (page.hidden()) letGo();
    }),
    page.listen("pointerdown", (event) => {
      if (event.pointerType === "touch" && event.target === page.focused() && !page.keyboard() && event.timeStamp - since >= RAISE_MS) letGo();
    }),
  ];
  return () => {
    for (const end of ends) end();
  };
}
