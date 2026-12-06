// A press on a control that waits its settle time (core/app/waitingPress.ts;
// the lead's ruling of 2026-12-05): which pointers pressed one, since such a
// control is disabled and gives no click, and which did not; and how the
// page's root finds the control and tells its notice line
// (ui/look/waitingControl.ts, ui/App.tsx).
import { describe, expect, it } from "vitest";
import { PRESS_SLOP_PX, WaitingPress } from "../../../src/core/app/waitingPress";
import { pressesAControl, waitingControl } from "../../../src/ui/look/waitingControl";
import { readText } from "../../support/node";

describe("a press on a control that waits its settle time", () => {
  const CONFIRM = { name: "confirm" }, CANCEL = { name: "cancel" };

  it("aPointerThatCameDownAndWentUpOnTheSameWaitingControlPressedIt", () => {
    expect(PRESS_SLOP_PX).toBe(10);
    const press = new WaitingPress();
    press.down(1, CONFIRM, 100, 200, true);
    expect(press.up(1, CONFIRM, 100, 200)).toBe(true);
    // Once: the same pointer going up again, with nothing come down since, pressed nothing.
    expect(press.up(1, CONFIRM, 100, 200)).toBe(false);
    // A hand's tremor is a press; a drag is none.
    for (const [dx, dy, pressed] of [[6, 8, true], [10, 0, true], [0, -10, true], [8, 7, false], [11, 0, false], [0, 40, false]] as const) {
      press.down(2, CONFIRM, 100, 200, true);
      expect(press.up(2, CONFIRM, 100 + dx, 200 + dy), String([dx, dy])).toBe(pressed);
    }
  });

  // What is no press of a waiting control, and is told nothing.
  it("aScrollADragOffAnotherControlAndAControlThatWaitsNoLongerAreNoPress", () => {
    const press = new WaitingPress();
    // A finger that comes down on it and begins a scroll: the engine cancels the pointer, and whatever goes up after pressed nothing.
    press.down(1, CONFIRM, 100, 200, true);
    press.cancelled(1);
    expect(press.up(1, CONFIRM, 100, 200)).toBe(false);
    // It came down on no waiting control: on the page's ground, or on a control that took the press as a click, whatever waits under it when it goes up.
    press.down(1, null, 100, 200, true);
    expect(press.up(1, CONFIRM, 100, 200)).toBe(false);
    // It went up on another waiting control, or on none: dragged off, the control gone from the page, or its wait over, when its click is the engine's to give.
    press.down(1, CONFIRM, 100, 200, true);
    expect(press.up(1, CANCEL, 100, 200)).toBe(false);
    press.down(1, CONFIRM, 100, 200, true);
    expect(press.up(1, null, 100, 200)).toBe(false);
    // A pointer that presses nothing: a second finger, a mouse's other button. And one that never came down.
    press.down(1, CONFIRM, 100, 200, false);
    expect([press.up(1, CONFIRM, 100, 200), press.up(7, CONFIRM, 100, 200)]).toEqual([false, false]);
    // Each pointer is its own: two fingers, one of which scrolls.
    press.down(1, CONFIRM, 100, 200, true);
    press.down(2, CANCEL, 300, 200, true);
    press.cancelled(2);
    expect([press.up(2, CANCEL, 300, 200), press.up(1, CONFIRM, 101, 200)]).toEqual([false, true]);
    // A pointer that comes down anew where it presses nothing forgets what it came down on before.
    press.down(1, CONFIRM, 100, 200, true);
    press.down(1, null, 100, 200, true);
    expect(press.up(1, CONFIRM, 100, 200)).toBe(false);
  });

  it("theWaitingControlIsTheButtonTheLookMarksSettlingAndStillInThePage", () => {
    const button = { isConnected: true }, gone = { isConnected: false };
    const inside = (found: unknown): EventTarget => ({ closest: (selector: string): unknown => (selector === 'button[data-settling="true"]' ? found : null) }) as unknown as EventTarget;
    expect([waitingControl(inside(button)), waitingControl(inside(null)), waitingControl(inside(gone)), waitingControl(null), waitingControl({} as unknown as EventTarget)])
      .toEqual([button, null, null, null, null]);
    expect([pressesAControl({ isPrimary: true, button: 0 }), pressesAControl({ isPrimary: false, button: 0 }), pressesAControl({ isPrimary: true, button: 1 }),
      pressesAControl({ isPrimary: true, button: 2 })]).toEqual([true, false, false, false]);
    // The mark is the one the look's Button draws on a control that waits and is drawn as ready, and on no other.
    expect(readText("src/ui/look/Button.tsx")).toContain('attributes["data-settling"] = props.busy === "settling" && props.disabled !== true ? "true" : undefined;');
  });

  // The ground of a screen whose controls are away (ItemScreen.tsx, `data-waits`; the model's `away`): what waits is the ground, for a press that
  // lands on no control of its own; a control that stands on it, the screen's Back, takes its own press and is no press of what is away.
  it("theGroundOfAScreenWhoseControlsAreAwayWaitsForAPressThatIsOnNoControl", () => {
    const ground = { isConnected: true }, gone = { isConnected: false }, back = { isConnected: true };
    const CONTROLS = 'button, a, input, select, textarea, summary, [role="button"], [contenteditable]';
    const target = (found: Record<string, unknown>): EventTarget => ({ closest: (selector: string): unknown => found[selector] ?? null }) as unknown as EventTarget;
    expect(waitingControl(target({ '[data-waits="true"]': ground })), "a press on the ground").toBe(ground);
    expect(waitingControl(target({ '[data-waits="true"]': ground, [CONTROLS]: back })), "a press on a control that stands on it").toBeNull();
    expect(waitingControl(target({ '[data-waits="true"]': gone })), "a ground that has left the page").toBeNull();
    // A control that waits is found before the ground it stands on.
    const settling = { isConnected: true };
    expect(waitingControl(target({ 'button[data-settling="true"]': settling, '[data-waits="true"]': ground, [CONTROLS]: settling }))).toBe(settling);
    // The item's screen marks its ground by what its model says, and by nothing else.
    expect(readText("src/ui/item/ItemScreen.tsx")).toContain("data-waits={flag(view?.away === true)}");
  });

  // The root hears each pointer on the document, before any control, and says the line anew at each such press, as the list's rest rule says its own.
  it("theRootHandsEachPointerOnAndSaysTheLineInTheNoticesPlace", () => {
    const shell = readText("src/ui/App.tsx");
    expect(shell).toContain("const down = (event: PointerEvent): void => press.down(event.pointerId, waitingControl(event.target), event.clientX, event.clientY, pressesAControl(event));");
    expect(shell).toContain("const cancelled = (event: PointerEvent): void => press.cancelled(event.pointerId);");
    expect(shell).toContain("if (!press.up(event.pointerId, waitingControl(event.target), event.clientX, event.clientY) || session === null) return;\n      session.line.set(null);\n      session.line.set(notTaken);");
    for (const kind of ["pointerdown", "pointercancel", "pointerup"]) expect(shell.match(new RegExp('document\\.addEventListener\\("' + kind + '", (?:down|cancelled|up), true\\);', "g")), kind).toHaveLength(1);
    // No mouse event is asked: the ones an engine makes up after a finger's tap press nothing here.
    expect(shell).not.toMatch(/addEventListener\("mouse(?:down|up)"/);
  });
});
