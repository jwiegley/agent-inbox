// The control that waits its settle time under an event's target, for the
// page's word on a press that such a control did not take
// (core/app/waitingPress.ts): the look's Button marks one `data-settling`
// while it is drawn as ready and takes no press (Button.tsx). Null for a
// target that is in none, for one that is no element, the document or a
// window, and for a control that has left the page, where nothing is left
// to press again.
//
// And the ground of a screen whose controls are away, which it marks
// `data-waits`: an item's screen whose options went with its Positron text
// and are being read back (ItemScreen.tsx; the model's `away`). No control
// stands there to wait, and a press where one stood lands on the ground:
// that ground is what waits, for a target that is in no control of its own.
// A press on a control that stands on it, its Back or its menu, is that
// control's, and no press of what is away.
export function waitingControl(target: EventTarget | null): object | null {
  const closest: unknown = target === null ? undefined : Reflect.get(target, "closest");
  if (typeof closest !== "function") return null;
  const within = (selector: string): object | null => {
    const found: unknown = closest.call(target, selector);
    return typeof found === "object" && found !== null && Reflect.get(found, "isConnected") !== false ? found : null;
  };
  const settling = within('button[data-settling="true"]');
  if (settling !== null) return settling;
  return closest.call(target, CONTROLS) === null ? within('[data-waits="true"]') : null;
}

// What is a control of its own, a press on which is no press on the ground under it.
const CONTROLS = "button, a, input, select, textarea, summary, [role=\"button\"], [contenteditable]";

// Whether a pointer that comes down presses a control at all: the primary pointer, by its main button; a second finger and a mouse's other buttons press none.
export function pressesAControl(pointer: { isPrimary: boolean; button: number }): boolean {
  return pointer.isPrimary && pointer.button === 0;
}
