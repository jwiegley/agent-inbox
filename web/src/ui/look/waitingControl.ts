// The control that waits its settle time under an event's target, for the
// page's word on a press that such a control did not take
// (core/app/waitingPress.ts): the look's Button marks one `data-settling`
// while it is drawn as ready and takes no press (Button.tsx). Null for a
// target that is in none, for one that is no element, the document or a
// window, and for a control that has left the page, where nothing is left
// to press again.
export function waitingControl(target: EventTarget | null): object | null {
  const closest: unknown = target === null ? undefined : Reflect.get(target, "closest");
  if (typeof closest !== "function") return null;
  const control: unknown = closest.call(target, 'button[data-settling="true"]');
  if (typeof control !== "object" || control === null) return null;
  return Reflect.get(control, "isConnected") === false ? null : control;
}

// Whether a pointer that comes down presses a control at all: the primary pointer, by its main button; a second finger and a mouse's other buttons press none.
export function pressesAControl(pointer: { isPrimary: boolean; button: number }): boolean {
  return pointer.isPrimary && pointer.button === 0;
}
