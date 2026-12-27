// The phone keyboard rule (the look-and-feel addendum, 3.3), the offset of a
// swiped row (its section 14), the room held at the foot of the Inbox's list,
// and the height a row keeps while its text is away. This is the one file
// under src that writes a style from script, and it writes five custom
// properties and nothing else: on the document's root, --vvh and --vvt, the
// height and the top of what the keyboard leaves of the page; on the row
// being swiped, --swipe; on the room at the list's foot, --held; and on a
// row whose text is away, --kept. The sheets read them with their own
// fallbacks, so a browser where nothing is written keeps a whole page.
//
// While a text field has focus the root ends at the visual viewport's bottom,
// which is the keyboard's top, and the root says whether a keyboard is open by
// an attribute, on which the sheets stop drawing the bottom navigation. With
// no text field in focus the root is the window's whole height again, whatever
// the visual viewport says: iOS can leave it short after the keyboard closes
// and send no event.

// A keyboard has taken more than this many pixels of the page's height; a
// focused field that lost no more has a hardware keyboard, which hides nothing.
export const KEYBOARD_MIN_PX = 120;
// After an event the page is measured at once and again after each of these,
// in milliseconds: the browsers report a keyboard's final size late, and not
// always by an event.
export const REMEASURE_MS = [100, 350, 800] as const;

// What the watch needs of the browser, so that a test can stand in for it.
export interface ViewportEnv {
  // The visual viewport's height and top; null where the browser has none.
  visualViewport(): { height: number; offsetTop: number } | null;
  // The window's inner height.
  innerHeight(): number;
  // The element that has focus, as far as isTextField reads it.
  focused(): { tagName: string; type?: string; isContentEditable?: boolean } | null;
  // Listens for an event of one of the three targets; the function returned stops listening.
  listen(target: "window" | "document" | "visualViewport", type: string, listener: () => void): () => void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

// The types of an input that take typed text, and so raise a keyboard.
const TEXT_INPUT_TYPES: readonly string[] = ["text", "search", "url", "tel", "email", "password", "number"];

// Whether `el` is a field that text is typed into: a textarea, an input of a
// text type or of no stated type, or anything editable.
export function isTextField(el: { tagName: string; type?: string; isContentEditable?: boolean } | null): boolean {
  if (el === null) return false;
  if (el.isContentEditable === true || el.tagName === "TEXTAREA") return true;
  return el.tagName === "INPUT" && (el.type === undefined || TEXT_INPUT_TYPES.includes(el.type));
}

// Whether John is writing in `el`, the element that has the focus: a field that text is typed into (isTextField)
// and that holds something. A field the caret merely rests in, with nothing in it, is no writing: the composer of a
// chat keeps the caret after a message is sent, and on a tablet a tap on a button elsewhere leaves it there.
export function isWriting(el: { tagName: string; type?: string; isContentEditable?: boolean; value?: unknown; textContent?: string | null } | null): boolean {
  if (el === null || !isTextField(el)) return false;
  const words = typeof el.value === "string" ? el.value : el.isContentEditable === true ? el.textContent ?? "" : "";
  return words.trim() !== "";
}

// A length in whole pixels, as a sheet reads it.
function pixels(length: number): string {
  return String(Math.round(length)) + "px";
}

// One measurement: the two properties' values and whether a keyboard is open;
// null where the browser has no visual viewport, and nothing is to be set.
// `restHeight` is the window's inner height when no text field last had focus.
// A keyboard is open only with a text field in focus and more than
// KEYBOARD_MIN_PX lost by either sign: the visual viewport shorter than the
// window (iOS, where the window stays), or the window shorter than at rest
// (Android, where the window itself shrinks).
export function measure(p: { viewport: { height: number; offsetTop: number } | null; innerHeight: number; restHeight: number; textField: boolean }):
  { vvh: string; vvt: string; keyboard: boolean } | null {
  if (p.viewport === null) return null;
  if (!p.textField) return { vvh: pixels(p.innerHeight), vvt: pixels(0), keyboard: false };
  const keyboard = p.innerHeight - p.viewport.height > KEYBOARD_MIN_PX || p.restHeight - p.innerHeight > KEYBOARD_MIN_PX;
  return { vvh: pixels(p.viewport.height), vvt: pixels(p.viewport.offsetTop), keyboard };
}

// The browser's own page: its visual viewport, its window, the document's
// focused element, the three targets' listeners and the window's timers.
function browserEnv(): ViewportEnv {
  return {
    visualViewport: () => window.visualViewport ?? null,
    innerHeight: () => window.innerHeight,
    focused: () => {
      const el = document.activeElement;
      if (el === null) return null;
      return {
        tagName: el.tagName,
        type: el instanceof HTMLInputElement ? el.type : undefined,
        isContentEditable: el instanceof HTMLElement ? el.isContentEditable : undefined,
      };
    },
    listen: (target, type, listener) => {
      const on: EventTarget | null = target === "window" ? window : target === "document" ? document : window.visualViewport ?? null;
      if (on === null) return () => undefined;
      on.addEventListener(type, listener);
      return () => on.removeEventListener(type, listener);
    },
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (id) => {
      if (typeof id === "number") window.clearTimeout(id);
    },
  };
}

// The events after which the page is measured again.
const EVENTS: readonly (readonly ["window" | "document" | "visualViewport", string])[] = [
  ["window", "resize"], ["window", "pageshow"],
  ["document", "focusin"], ["document", "focusout"], ["document", "visibilitychange"],
  ["visualViewport", "resize"], ["visualViewport", "scroll"],
];

// Keeps `root`, the document's root element, at the height the keyboard
// leaves: it measures at once, and at once and after each of REMEASURE_MS
// following every event above, but not at once at a `focusout`. A measurement writes the two properties and
// sets or removes data-keyboard, and nothing else; without a visual viewport
// it writes nothing. A timer only measures. The function returned stops the
// watch: every listener and every timer goes, and the properties stay as they are.
export function watchViewport(root: HTMLElement, env: ViewportEnv = browserEnv()): () => void {
  // The window's inner height at the last measurement with no text field in focus; before any, as it is now.
  let restHeight = env.innerHeight();
  const measureNow = (): void => {
    const innerHeight = env.innerHeight();
    const textField = isTextField(env.focused());
    if (!textField) restHeight = innerHeight;
    const measured = measure({ viewport: env.visualViewport(), innerHeight, restHeight, textField });
    if (measured === null) return;
    root.style.setProperty("--vvh", measured.vvh);
    root.style.setProperty("--vvt", measured.vvt);
    if (measured.keyboard) root.setAttribute("data-keyboard", "open");
    else root.removeAttribute("data-keyboard");
  };

  // The timers of the newest event that have not run: three at most.
  let timers: unknown[] = [];
  const clearTimers = (): void => {
    for (const id of timers) env.clearTimeout(id);
    timers = [];
  };
  // An event: a measurement now, and three more, in place of an earlier event's that have not run.
  // But a field that loses the focus is measured by the timers alone: a finger's tap on Back or Send takes the focus from the field first, and
  // a page moved between that and the tap's click left the control before the click came, so that the tap only shut the keyboard (CC-278).
  const onEvent = (now = true): void => {
    clearTimers();
    if (now) measureNow();
    timers = REMEASURE_MS.map((ms) => {
      const id = env.setTimeout(() => {
        timers = timers.filter((other) => other !== id);
        measureNow();
      }, ms);
      return id;
    });
  };

  const unlisten = EVENTS.map(([target, type]) => env.listen(target, type, () => onEvent(type !== "focusout")));
  measureNow();
  return () => {
    for (const stop of unlisten) stop();
    clearTimers();
  };
}

// The offset of the row being swiped, in pixels, a negative one with its
// sign. One row swipes at a time, the one marked data-swiping, and the sheet
// moves it by this property, which that row carries, and what stands at its
// edge inherits. The row keeps its last offset when the swipe ends, the
// mark being what the sheets go by: the release's motion starts from it. It
// is written on the row and not on the root: a custom property is inherited,
// so one written on the root at each move of the finger would have the engine
// look at the style of every element of the page again, where one written on
// the row reaches the row alone. Nothing is kept here.
export function setSwipe(px: number, row: HTMLElement): void {
  row.style.setProperty("--swipe", pixels(px));
}

// The height of the room held at the foot of the Inbox's list, in pixels
// (look/extent.ts says when the list holds any). It is written on the room
// itself, `.stream-held`, whose height the sheet makes of it: so it reaches
// that one empty part, and no row of the list is styled again for it.
// And of the room at the foot of a chat's list, its end's own element
// (`.chat-end`), which is that much taller for it (chat/listScroll.ts says
// when, under a mouse at rest). Nothing is kept here.
export function setHeld(px: number, room: HTMLElement): void {
  room.style.setProperty("--held", pixels(px));
}

// The height a row of the Inbox's list keeps while its text is away, or
// while it reads otherwise than it stood, in pixels to a hundredth
// (look/keptBox.ts says when a row keeps one); 0 for a row that keeps none,
// from which the property is taken, so that the sheet's rules for such a
// row hold it to nothing. It is written on the row itself, whose least
// height, and for a held row its greatest, the sheet makes of it. Nothing
// is kept here.
export function setKept(px: number, row: HTMLElement): void {
  if (px > 0) row.style.setProperty("--kept", String(Math.round(px * 100) / 100) + "px");
  else row.style.removeProperty("--kept");
}
