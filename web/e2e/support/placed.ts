// Where a list stands in each frame the browser draws of it (the polish
// wave's audit 1, row 1: a list that is drawn anew stands at its row before
// its first paint, and no frame shows it at its top first).
//
// In the page, at every animation frame from the watch's start, the list is
// read, and a frame is kept only while the list is drawn with what `rows`
// names: whether a row `row` names is drawn and within the box of the list's
// scroller, and how far that scroller is scrolled. An animation frame's
// callback runs before the frame is painted, and the page's effects that
// follow a paint run after it: so what a callback reads is what that frame
// shows. A list that is put at its row in an effect after the paint has a
// frame here with rows and without the row in view; one that is put there
// before the paint has none.
import type { Page } from "@playwright/test";

// One frame of a list drawn with rows: whether the watched row was within the scroller's box, and the scroller's offset.
export interface PlaceFrame { seen: boolean; top: number }

// What a watch names: the list, by a selector; what counts as the list drawn with rows, a selector inside it; and the row, a selector inside it.
export interface Place { list: string; rows: string; row: string }

// The watch's place on the page's window.
const NAME = "__placeFrames";

// In the page: the watch itself. It runs until its frames are taken.
function watchInPage(p: { name: string; place: Place }): void {
  const frames: { seen: boolean; top: number }[] = [];
  Reflect.set(window, p.name, frames);
  const read = (): void => {
    if (Reflect.get(window, p.name) !== frames) return;
    const list = document.querySelector(p.place.list), scroller = list?.closest(".scroll") ?? null;
    if (list !== null && scroller !== null && list.querySelector(p.place.rows) !== null) {
      const box = scroller.getBoundingClientRect();
      const seen = [...list.querySelectorAll(p.place.row)].some((one) => {
        const row = one.getBoundingClientRect();
        return row.height > 0 && row.bottom > box.top && row.top < box.bottom;
      });
      frames.push({ seen, top: scroller.scrollTop });
    }
    requestAnimationFrame(read);
  };
  requestAnimationFrame(read);
}

// Watches `place` in the document `page` shows now, from its next frame on.
export async function watchPlace(page: Page, place: Place): Promise<void> {
  await page.evaluate(watchInPage, { name: NAME, place });
}

// Watches `place` in every document `page` loads from now on, from the document's first frame.
export async function watchPlaceFromLoad(page: Page, place: Place): Promise<void> {
  await page.addInitScript(watchInPage, { name: NAME, place });
}

// The frames the watch kept, which ends it.
export function placeFrames(page: Page): Promise<PlaceFrame[]> {
  return page.evaluate((name) => {
    const kept: unknown = Reflect.get(window, name);
    Reflect.set(window, name, null);
    return Array.isArray(kept) ? kept.map((one: { seen: boolean; top: number }) => ({ seen: one.seen, top: one.top })) : [];
  }, NAME);
}
