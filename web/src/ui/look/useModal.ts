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
// - Escape, which the dialog hears as `cancel`, and a press on the scrim
//   both ask `onClose`, the one of the latest drawing. The dialog is not
//   left to close by itself: what a sheet holds is its caller's to keep.
// - The scrim's press is a click on the dialog outside its own box whose
//   press came down there too (scrimPress.ts; the polish wave's audit 2,
//   row 8), so that a text selection dragged out of a field and let go over
//   the scrim closes nothing. It is acted on at the click, the press's last
//   event, so that nothing of the press is left to land on the page the
//   sheet stood over.
// - The dialog does not say `closedby="any"`, by which a browser hears the
//   scrim itself. Such a browser asks the dialog to close as the pointer
//   lifts, before the press's click: seen on 2026-12-02 in Playwright's
//   WebKit with a finger, the sheet was gone by then and the click pressed
//   the control that stood behind the scrim (Chromium and Firefox gave that
//   click to nothing). No press on a scrim may reach the page behind it,
//   so the scrim is heard here, in every browser alike.
// - A browser that closes the dialog all the same, as one may at a second
//   Escape that no press came before, says `close`: `onClose` is asked then
//   too, so that no sheet stands in core's record with its dialog shut.
// - The dialog is closed when its component goes, its listeners first, so
//   that this closing asks nothing.
// - The hook counts the sheets that stand open (`sheetsOpen`), for the one
//   thing of the page that must know of every sheet whoever opened it: the
//   notice, which waits while any stands (the polish wave's audit 1, row 13;
//   ui/App.tsx). Every sheet of the app opens here, so the count is whole.
//
// A caller that does more as its sheet opens and goes, as an item's sheet
// does with the focus, does it in a layout effect of its own after this
// one: the effects of a component run, and are undone, in the order they
// are written.
import type { RefObject } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import { Cell } from "../../core/observe";
import { ScrimPress } from "./scrimPress";

// How many sheets stand open now: one more from the commit that opens a sheet, and one fewer from the one in which its component goes.
export const sheetsOpen = new Cell<number>(0);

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
    const closed = (): void => close.current();
    const press = new ScrimPress();
    const pressed = (event: PointerEvent): void => press.down(event.target === el, event, el.getBoundingClientRect());
    const clicked = (event: MouseEvent): void => {
      if (press.click(event.target === el, event, el.getBoundingClientRect())) close.current();
    };
    el.addEventListener("cancel", cancelled);
    el.addEventListener("close", closed);
    el.addEventListener("pointerdown", pressed);
    el.addEventListener("click", clicked);
    if (!el.open) el.showModal();
    sheetsOpen.set(sheetsOpen.get() + 1);
    return () => {
      sheetsOpen.set(Math.max(0, sheetsOpen.get() - 1));
      el.removeEventListener("cancel", cancelled);
      el.removeEventListener("close", closed);
      el.removeEventListener("pointerdown", pressed);
      el.removeEventListener("click", clicked);
      if (el.open) el.close();
    };
  }, [ref]);
}
