// A sheet's dialog, opened as a modal one for as long as its component
// stands (the look-and-feel addendum, 4.6): the one block of listeners that
// every sheet of the app uses, the filter's, the review's of the answers not
// sent, and an item's own (ui/item/Sheet.tsx), under which the chat's
// confirmation, the key map and the palette stand too. The anatomy is the
// look's shell (SheetShell), which opens nothing; this is what opens it.
//
// - The dialog `ref` holds is opened with showModal(): the browser then
//   gives it the dialog's role, keeps the focus in it, draws the scrim
//   behind it, keeps everything behind it out of reach, and gives the focus
//   back to what had it when the dialog closes.
// - It is opened in the commit that draws it, before the browser paints and
//   inside the press that asked for it, so that a phone raises its keyboard
//   for a field in it and no frame shows the page without its sheet.
// - Escape, which the dialog hears as `cancel`, and a press on the scrim,
//   which is a click on the dialog outside its own box, both ask `onClose`,
//   the one of the latest drawing. The dialog never closes by itself: what a
//   sheet holds is its caller's to keep.
// - The dialog is closed when its component goes.
//
// A caller that does more as its sheet opens and goes, as an item's sheet
// does with the focus, does it in a layout effect of its own after this
// one: the effects of a component run, and are undone, in the order they
// are written.
import type { RefObject } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";

export function useModal(ref: RefObject<HTMLDialogElement>, onClose: () => void): void {
  // The newest `onClose`, so that the listeners made once call the one of the latest drawing.
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return undefined;
    const cancelled = (event: Event): void => {
      event.preventDefault();
      close.current();
    };
    const clicked = (event: MouseEvent): void => {
      const box = el.getBoundingClientRect();
      const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
      if (event.target === el && !inside) close.current();
    };
    el.addEventListener("cancel", cancelled);
    el.addEventListener("click", clicked);
    if (!el.open) el.showModal();
    return () => {
      el.removeEventListener("cancel", cancelled);
      el.removeEventListener("click", clicked);
      if (el.open) el.close();
    };
  }, [ref]);
}
