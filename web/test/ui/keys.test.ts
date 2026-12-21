// What the page's one key listener reads of the browser (the design, section
// 8; the look-and-feel addendum, 12.1 row 12): a key event as the key map's
// press, whether a field has the focus, and whether a press is the focused
// control's own; and which hand of an item's screen each action of the key
// map goes to. And what the stream's items offer a filter (S5.5), over the
// five samples of the stream screen's test.
import { describe, expect, it } from "vitest";
import { G_PREFIX_MS, KeyReader, SCROLL_REGION, keyAction } from "../../src/core/app/keyMap";
import { AppOver } from "../../src/core/app/over";
import { Cell } from "../../src/core/observe";
import { filterChoices } from "../../src/core/stream/choices";
import type { Item } from "../../src/core/wire/item";
import type { KeyAction } from "../../src/core/app/keyMap";
import { fleetKeyEffect, fleetSearch, keyHolder } from "../../src/core/side/keys";
import type { DetailTop, FleetKeyEffect } from "../../src/core/side/keys";
import { historyKeyEffect } from "../../src/core/history/screen";
import type { HistoryKeyEffect } from "../../src/core/history/screen";
import type { SideScreen } from "../../src/core/side/screens";
import { positronInFront } from "../../src/core/app/routes";
import type { HistoryState, Route } from "../../src/core/app/routes";
import { FLEET_SEARCH, HISTORY_SEARCH, actOn, appKey, backGoes, chatKey, detailTaker, escapeOrder, fieldHasFocus, fleetKey, frontOf, historyKey, inFrontOf, inspectorKey, itemKey, itemKeyState,
  itemScreenKey, keyDown, keyEvent, keyStep, paletteArrow, passCounted, pickedIds, pressOf, pressesControl, reviewTaker, rootTaker, saidUnder, scrollHasFocus, sheetStands, sideKey,
  takerOf, takesItsKeys, typedFieldKey, undoTaker, waitDrawn } from "../../src/ui/keys";
import type { AppHands, ChatHands, ChatScreenState, ChatTaker, FleetHands, HistoryHands, InspectorSwitch, ItemHands, ItemScreenState, KeyFront, KeyFronted, KeyTaker, PageKeys, SideHands,
  SideTakers } from "../../src/ui/keys";
import { rootStep } from "../../src/core/app/nav";
import { sideScreenOf } from "../../src/core/side/screens";
import { readText } from "../support/node";
import { item } from "../support/pages";
import { drawnInOrder } from "../support/parsed";

// A key event's fields, as the browser gives them: every flag off but those given.
function event(key: string, more: Partial<Parameters<typeof pressOf>[0]> = {}): Parameters<typeof pressOf>[0] {
  return { key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, isComposing: false, ...more };
}

describe("a key event as the key map reads it (section 8)", () => {
  it("pressOfCopiesTheEventsFieldsUnderTheirPressNames", () => {
    expect(pressOf(event("j"))).toEqual({ key: "j", meta: false, ctrl: false, alt: false, shift: false, repeat: false, composing: false });
    expect(pressOf({ key: "Enter", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, isComposing: false }))
      .toEqual({ key: "Enter", meta: true, ctrl: false, alt: false, shift: false, repeat: false, composing: false });
    // Each flag goes to its own name and to no other.
    const names = [["metaKey", "meta"], ["ctrlKey", "ctrl"], ["altKey", "alt"], ["shiftKey", "shift"], ["repeat", "repeat"], ["isComposing", "composing"]] as const;
    for (const [from, to] of names) {
      const press = pressOf(event("3", { [from]: true }));
      expect(press.key, from).toBe("3");
      expect(names.filter(([, name]) => press[name]).map(([, name]) => name), from).toEqual([to]);
    }
    // It keeps nothing else of the event: what is given beside the seven is not carried.
    const more = { ...event(" "), code: "Space", location: 0, timeStamp: 12 };
    expect(Object.keys(pressOf(more)).sort()).toEqual(["alt", "composing", "ctrl", "key", "meta", "repeat", "shift"]);
  });

  // The four guards (the addendum, 12.1 row 12), on a press as the listener makes it.
  it("aPressMadeOfAnEventPassesTheFourGuards", () => {
    const stream = { screen: "stream", fieldFocused: false, sheetOpen: false, armed: false } as const;
    expect(keyAction(pressOf(event("j")), stream)).toEqual({ type: "next" });
    for (const held of ["metaKey", "ctrlKey", "altKey", "repeat", "isComposing"] as const) expect(keyAction(pressOf(event("j", { [held]: true })), stream), held).toBeNull();
    expect(keyAction(pressOf(event("j")), { ...stream, sheetOpen: true })).toBeNull();
    expect(keyAction(pressOf(event("Escape")), { ...stream, sheetOpen: true })).toEqual({ type: "escape" });
  });

  // A sheet's send key (section 8; the screens' review, U11) is the page's
  // listener's, wherever in the sheet the focus is: on its field, on a letter
  // or on Cancel, or on nothing, where a browser that does not focus a
  // clicked button leaves it. It is the press the key map gives `send` for
  // under an open sheet, and no other: Return with Cmd or with Ctrl, not
  // both, nothing else held, pressed once, and no part of a text being
  // composed. Cmd-Shift-Return is a chat's, in W3, and does nothing here.
  it("aSheetsSendKeyIsTheListenersWhereverInTheSheetTheFocusIs", () => {
    const sheet: KeyFront = { screen: "item", sheetOpen: true, armed: false };
    const places = [{ tagName: "TEXTAREA" }, { tagName: "BUTTON" }, { tagName: "BODY" }, { tagName: "DIALOG" }, null];
    for (const active of places)
      for (const held of [{ metaKey: true }, { ctrlKey: true }])
        expect(keyStep(active, pressOf(event("Enter", held)), sheet), (active?.tagName ?? "null") + JSON.stringify(held)).toEqual({ type: "hand", action: { type: "send" } });
    const others: Partial<Parameters<typeof pressOf>[0]>[] = [{}, { shiftKey: true }, { altKey: true }, { metaKey: true, ctrlKey: true }, { metaKey: true, shiftKey: true },
      { ctrlKey: true, shiftKey: true }, { metaKey: true, altKey: true }, { ctrlKey: true, altKey: true }, { metaKey: true, repeat: true }, { ctrlKey: true, repeat: true },
      { metaKey: true, isComposing: true }, { ctrlKey: true, isComposing: true }];
    for (const active of places)
      for (const held of others) expect(keyStep(active, pressOf(event("Enter", held)), sheet).type, (active?.tagName ?? "null") + JSON.stringify(held)).not.toBe("hand");
    for (const key of ["j", " ", "Tab", "a"]) expect(keyStep({ tagName: "TEXTAREA" }, pressOf(event(key, { metaKey: true })), sheet), key).toEqual({ type: "leave" });
    // Over every press of the six flags, in the field and on a button: the listener hands `send` on exactly where the key map says it.
    const flags = ["metaKey", "ctrlKey", "altKey", "shiftKey", "repeat", "isComposing"] as const;
    let sent = 0;
    for (const active of [{ tagName: "TEXTAREA" }, { tagName: "BUTTON" }])
      for (const key of ["Enter", "Escape", "j"])
        for (let bits = 0; bits < 64; bits += 1) {
          const press = pressOf(event(key, Object.fromEntries(flags.map((flag, at) => [flag, (bits & (1 << at)) !== 0]))));
          const sends = keyAction(press, { screen: "item", fieldFocused: fieldHasFocus(active), sheetOpen: true, armed: false })?.type === "send";
          const step = keyStep(active, press, sheet);
          expect(step.type === "hand" && step.action.type === "send", active.tagName + key + " " + String(bits)).toBe(sends);
          if (sends) sent += 1;
        }
    expect(sent).toBe(4);
    // With no sheet open and no field focused, Return with Cmd or Ctrl is no key of a screen's: it is the browser's, on a control and off one.
    for (const front of [{ screen: "item", sheetOpen: false, armed: true }, { screen: "stream", sheetOpen: false, armed: false }] as const)
      for (const active of [{ tagName: "BUTTON" }, { tagName: "A" }, { tagName: "BODY" }])
        expect(keyStep(active, pressOf(event("Enter", { metaKey: true })), front), front.screen + active.tagName).toEqual({ type: "leave" });
  });

  it("aFieldHasTheFocusWhenAnInputATextAreaASelectOrEditableContentDoes", () => {
    for (const active of [{ tagName: "INPUT" }, { tagName: "TEXTAREA" }, { tagName: "SELECT" }, { tagName: "DIV", isContentEditable: true }])
      expect(fieldHasFocus(active), active.tagName).toBe(true);
    for (const active of [{ tagName: "BUTTON" }, { tagName: "BODY" }, { tagName: "DIV", isContentEditable: false }, null])
      expect(fieldHasFocus(active), active?.tagName ?? "null").toBe(false);
  });

  // Return and Space on a button, a link or a summary press that control, and
  // are not the screen's: without this, Return on the Filter button would
  // open the selected row and never the filter.
  it("returnAndSpaceOnAButtonOrALinkAreTheControlsOwn", () => {
    const bare = pressOf(event("Enter"));
    for (const tagName of ["BUTTON", "A", "SUMMARY"]) {
      expect(pressesControl({ tagName }, bare), tagName).toBe(true);
      expect(pressesControl({ tagName }, pressOf(event(" "))), tagName).toBe(true);
      // Any other key is the screen's, the focus on a control or not.
      for (const key of ["j", "1", "y", "e", "z", "Escape", "o"]) expect(pressesControl({ tagName }, pressOf(event(key))), tagName + key).toBe(false);
    }
    for (const active of [{ tagName: "BODY" }, { tagName: "LI" }, { tagName: "DIV" }, null]) {
      expect(pressesControl(active, bare), active?.tagName ?? "null").toBe(false);
      expect(pressesControl(active, pressOf(event(" "))), active?.tagName ?? "null").toBe(false);
    }
    // Return with Cmd or with Ctrl is no press of the control's own: it is a sheet's send key, which the key map judges. Space with either stays the control's.
    for (const tagName of ["BUTTON", "A", "SUMMARY"])
      for (const held of [{ metaKey: true }, { ctrlKey: true }, { metaKey: true, ctrlKey: true }, { metaKey: true, shiftKey: true }]) {
        expect(pressesControl({ tagName }, pressOf(event("Enter", held))), tagName + JSON.stringify(held)).toBe(false);
        expect(pressesControl({ tagName }, pressOf(event(" ", held))), tagName + JSON.stringify(held)).toBe(true);
      }
    for (const held of [{ shiftKey: true }, { altKey: true }]) expect(pressesControl({ tagName: "BUTTON" }, pressOf(event("Enter", held))), JSON.stringify(held)).toBe(true);
  });
});

// What the page's one listener does with a press (section 8; S6.7): the
// decision is plain code, since no test here can press a key on a page.
describe("what the page's listener does with a press (section 8)", () => {
  const ITEM: KeyFront = { screen: "item", sheetOpen: false, armed: false };
  const ARMED: KeyFront = { ...ITEM, armed: true };
  const STREAM: KeyFront = { screen: "stream", sheetOpen: false, armed: false };
  const CONTROLS = [{ tagName: "BUTTON" }, { tagName: "A" }, { tagName: "SUMMARY" }];
  const enter = pressOf(event("Enter"));

  // With an answer armed, Return confirms the armed option whatever has the
  // focus (S6.7): the row's control of the list beside the item, another
  // option's button, a link. Without this the press was left to the focused
  // control, which on another option's button answers that option while the
  // screen says Return sends the armed one.
  it("withAnAnswerArmedReturnConfirmsItWhateverHasTheFocus", () => {
    for (const active of [...CONTROLS, { tagName: "BODY" }, { tagName: "P" }, null])
      expect(keyStep(active, enter, ARMED), active?.tagName ?? "null").toEqual({ type: "hand", action: { type: "confirm" } });
    // The item's screen takes the confirmation, as the model's key, and says so: the listener then keeps the press from the focused button.
    const done: string[] = [];
    const none = (): void => undefined;
    const step = keyStep({ tagName: "BUTTON" }, enter, ARMED);
    const taken = step.type === "hand" && itemKey(step.action, { answer: (action) => done.push(JSON.stringify(action)), skip: none, previous: none, press: () => false,
      markRead: none, page: none, undo: none, shut: () => false, disarm: () => false, back: none, send: () => false, input: none });
    expect([taken, done]).toEqual([true, ['{"type":"confirm"}']]);
  });

  // With nothing armed Return on a control is that control's own, on an item and on the stream; off a control it is the key map's.
  it("withNothingArmedReturnIsTheFocusedControlsOwn", () => {
    for (const active of CONTROLS) {
      expect(keyStep(active, enter, ITEM), active.tagName).toEqual({ type: "leave" });
      expect(keyStep(active, enter, STREAM), active.tagName).toEqual({ type: "leave" });
    }
    expect(keyStep({ tagName: "BODY" }, enter, ITEM)).toEqual({ type: "leave" });
    expect(keyStep({ tagName: "BODY" }, enter, STREAM)).toEqual({ type: "hand", action: { type: "open" } });
  });

  // Space stays the control's, armed or not: it presses the focused button, and pages the context only off a control.
  it("spaceStaysTheFocusedControlsOwnWhileAnAnswerIsArmed", () => {
    const space = pressOf(event(" "));
    for (const active of CONTROLS) for (const front of [ITEM, ARMED]) expect(keyStep(active, space, front), active.tagName).toEqual({ type: "leave" });
    expect(keyStep({ tagName: "BODY" }, space, ARMED)).toEqual({ type: "hand", action: { type: "pageDown" } });
  });

  // The key map's guards stand before the confirmation: a repeat, a text being
  // composed, a modifier, an open sheet and a focused field each keep Return
  // from confirming, on a control and off one.
  it("theKeyMapsGuardsStandBeforeTheConfirmation", () => {
    for (const held of ["repeat", "isComposing", "metaKey", "ctrlKey", "altKey", "shiftKey"] as const)
      for (const active of [{ tagName: "BUTTON" }, { tagName: "BODY" }])
        expect(keyStep(active, pressOf(event("Enter", { [held]: true })), ARMED).type, held + " " + active.tagName).not.toBe("hand");
    for (const active of [{ tagName: "BUTTON" }, { tagName: "BODY" }]) expect(keyStep(active, enter, { ...ARMED, sheetOpen: true }).type, active.tagName).toBe("leave");
    for (const active of [{ tagName: "INPUT" }, { tagName: "TEXTAREA" }, { tagName: "SELECT" }, { tagName: "DIV", isContentEditable: true }])
      expect(keyStep(active, enter, ARMED), active.tagName).toEqual({ type: "leave" });
  });

  // A key never acts on an automatic repeat, and that holds for the browser's
  // own press of a focused control too: a repeated Return or Space on a
  // button, a link or a summary is stopped, on every route, whatever stands in
  // front and whatever is held with it. Without this a Return held on a row's
  // More opened the menu and then pressed the item the focus had gone to.
  it("aRepeatedReturnOrSpaceOnAControlPressesNothingOnAnyRoute", () => {
    const fronts: (KeyFront | null)[] = [null, STREAM, ITEM, ARMED, { ...STREAM, sheetOpen: true }, { ...ITEM, sheetOpen: true }];
    for (const active of CONTROLS)
      for (const key of ["Enter", " "])
        for (const held of [{}, { metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }])
          for (const front of fronts)
            expect(keyStep(active, pressOf(event(key, { ...held, repeat: true })), front), active.tagName + key + JSON.stringify(held) + JSON.stringify(front)).toEqual({ type: "stop" });
    // The first press of the key is still the control's own.
    for (const active of CONTROLS) for (const key of ["Enter", " "]) expect(keyStep(active, pressOf(event(key)), STREAM), active.tagName + key).toEqual({ type: "leave" });
    // A repeat off a control, and a repeat of any other key on one, is no press of a control: the key map lets it do nothing, and it is the browser's.
    for (const front of fronts) {
      expect(keyStep({ tagName: "BODY" }, pressOf(event("Enter", { repeat: true })), front)).toEqual({ type: "leave" });
      expect(keyStep({ tagName: "TEXTAREA" }, pressOf(event(" ", { repeat: true })), front)).toEqual({ type: "leave" });
      expect(keyStep({ tagName: "BUTTON" }, pressOf(event("j", { repeat: true })), front)).toEqual({ type: "leave" });
    }
  });

  // Any other key is the screen's wherever the focus is, and where no screen takes keys every press is the browser's.
  it("anyOtherKeyIsTheScreensAndNoScreenTakesNone", () => {
    expect(keyStep({ tagName: "BUTTON" }, pressOf(event("j")), STREAM)).toEqual({ type: "hand", action: { type: "next" } });
    expect(keyStep({ tagName: "BUTTON" }, pressOf(event("2")), ITEM)).toEqual({ type: "hand", action: { type: "choose", index: 1 } });
    expect(keyStep({ tagName: "A" }, pressOf(event("Escape")), ARMED)).toEqual({ type: "hand", action: { type: "escape" } });
    expect(keyStep({ tagName: "BODY" }, pressOf(event("q")), ITEM)).toEqual({ type: "leave" });
    for (const key of ["j", "1", "Enter", "Escape", "z"]) expect(keyStep({ tagName: "BODY" }, pressOf(event(key)), null), key).toEqual({ type: "leave" });
  });
});

describe("the item's keys (section 8)", () => {
  // The hands of an item's screen, each noting what it was asked; `over` says
  // which control can be pressed, and whether a sheet or a menu is open.
  function hands(over: { controls?: readonly string[]; open?: boolean; sheet?: boolean; armed?: boolean } = {}): { done: string[]; inputs: string[][]; hands: ItemHands } {
    const done: string[] = [];
    // What had been done at each word of John's input.
    const inputs: string[][] = [];
    const note = (word: string) => (): void => {
      done.push(word);
    };
    return { done, inputs, hands: {
      input: () => void inputs.push([...done]),
      answer: (action) => done.push("answer:" + JSON.stringify(action)), skip: note("skip"), previous: note("previous"), markRead: note("markRead"), undo: note("undo"),
      press: (control) => {
        done.push("press:" + control);
        return (over.controls ?? ["reply", "chat", "pane"]).includes(control);
      },
      page: (pages) => done.push("page:" + String(pages)),
      shut: () => {
        done.push("shut");
        return over.open === true;
      },
      disarm: () => {
        done.push("disarm");
        return over.armed === true;
      },
      back: note("back"),
      send: () => {
        done.push("send");
        return over.sheet === true;
      },
    } };
  }

  it("eachActionOfTheKeyMapGoesToItsHandOfTheItemsScreen", () => {
    const { done, hands: given } = hands();
    const actions: KeyAction[] = [{ type: "choose", index: 2 }, { type: "yes" }, { type: "no" }, { type: "confirm" }, { type: "next" }, { type: "previous" },
      { type: "reply" }, { type: "chat" }, { type: "pane" }, { type: "markReadOrDone" }, { type: "pageDown" }, { type: "pageUp" }, { type: "undo" }];
    expect(actions.map((action) => itemKey(action, given))).toEqual(actions.map(() => true));
    expect(done).toEqual(['answer:{"type":"choose","index":2}', 'answer:{"type":"yes"}', 'answer:{"type":"no"}', 'answer:{"type":"confirm"}', "skip", "previous",
      "press:reply", "press:chat", "press:pane", "markRead", "page:0.9", "page:-0.9", "undo"]);
  });

  // The screens' review, N16 (ruling Q23): a key is John's input as a press
  // is. The screen is told of it before the key's own hand acts, whatever the
  // key and whether or not it is then taken, so that after an idle purge a
  // key brings a Positron item's text back as a pointer does.
  it("everyKeyIsJohnsInputBeforeItsHandActs", () => {
    const { done, inputs, hands: given } = hands({ controls: [] });
    const actions: KeyAction[] = [{ type: "choose", index: 0 }, { type: "yes" }, { type: "no" }, { type: "confirm" }, { type: "next" }, { type: "previous" }, { type: "reply" },
      { type: "chat" }, { type: "pane" }, { type: "markReadOrDone" }, { type: "pageDown" }, { type: "pageUp" }, { type: "undo" }, { type: "escape" }, { type: "send" }, { type: "open" }];
    for (const action of actions) {
      const before = [...done];
      itemKey(action, given);
      expect(inputs.at(-1), action.type).toEqual(before);
    }
    expect(inputs).toHaveLength(actions.length);
  });

  // Reply, Chat and Pane do nothing where their control is absent or disabled, and the key is then not taken.
  it("replyChatAndPaneAreTakenOnlyWhereTheirControlCanBePressed", () => {
    const { done, hands: given } = hands({ controls: ["chat"] });
    expect([itemKey({ type: "reply" }, given), itemKey({ type: "chat" }, given), itemKey({ type: "pane" }, given)]).toEqual([false, true, false]);
    expect(done).toEqual(["press:reply", "press:chat", "press:pane"]);
  });

  // Escape closes the open sheet or menu; with none open it lets an armed
  // answer go (S6.7; the screens' review, N13); and it goes back only where
  // nothing was open and nothing armed. One press does one of the three.
  it("escapeClosesWhatIsOpenThenLetsAnArmedAnswerGoAndElseGoesBack", () => {
    const open = hands({ open: true, armed: true });
    expect(itemKey({ type: "escape" }, open.hands)).toBe(true);
    expect(open.done).toEqual(["shut"]);
    const armed = hands({ armed: true });
    expect(itemKey({ type: "escape" }, armed.hands)).toBe(true);
    expect(armed.done).toEqual(["shut", "disarm"]);
    const none = hands();
    expect(itemKey({ type: "escape" }, none.hands)).toBe(true);
    expect(none.done).toEqual(["shut", "disarm", "back"]);
  });

  // Send goes to the screen's hand for the open sheet's Send, and is taken
  // where that hand says a sheet with a Send is open: the listener then keeps
  // the press from the focused letter or Cancel. With none open it is not
  // taken, and is the browser's. The item's screen has no row to open.
  it("sendGoesToTheOpenSheetsSendAndOpenIsNotTheItemsScreensToTake", () => {
    const open = hands({ sheet: true });
    expect(itemKey({ type: "send" }, open.hands)).toBe(true);
    expect(open.done).toEqual(["send"]);
    const none = hands();
    expect([itemKey({ type: "send" }, none.hands), itemKey({ type: "open" }, none.hands)]).toEqual([false, false]);
    expect(none.done).toEqual(["send"]);
    // The reviewer's probe, turned: Cmd-Return and Ctrl-Return with a letter's button focused reach the sheet's Send, once each.
    const letter = hands({ sheet: true });
    for (const held of [{ metaKey: true }, { ctrlKey: true }]) {
      const step = keyStep({ tagName: "BUTTON" }, pressOf(event("Enter", held)), { screen: "item", sheetOpen: true, armed: false });
      expect(step.type === "hand" && itemKey(step.action, letter.hands), JSON.stringify(held)).toBe(true);
    }
    expect(letter.done).toEqual(["send", "send"]);
  });

  // Send, then the next item, is a chat's chord (section 8's Chat row): an
  // item's screen does not take it, and no hand of it acts on it. Like every
  // key it is John's input first.
  it("sendAndNextIsAChatsAndNoHandOfAnItemsScreenActsOnIt", () => {
    const { done, inputs, hands: given } = hands({ sheet: true, open: true, armed: true });
    expect(itemKey({ type: "sendAndNext" }, given)).toBe(false);
    expect([done, inputs]).toEqual([[], [[]]]);
  });

  // The inspector's key (section 8; the fleet plan's row N5) is no hand of an
  // item's screen: the screen does not take it, and no hand of it acts on it.
  // Like every key it is John's input first.
  it("theInspectorsKeyIsNotTheItemsScreensToTake", () => {
    const { done, inputs, hands: given } = hands({ sheet: true, open: true, armed: true });
    expect(itemKey({ type: "inspector" }, given)).toBe(false);
    expect([done, inputs]).toEqual([[], [[]]]);
  });

  // The palette's key, search's, the key map's and the three lists' (section
  // 8; W5's row N10) are the page's and no screen's: an item's screen takes
  // none of them, and no hand of it acts on one. Like every key each is
  // John's input first.
  it("thePagesOwnActionsAreNotTheItemsScreensToTake", () => {
    const pages: KeyAction[] = [{ type: "palette" }, { type: "search" }, { type: "keyMap" }, { type: "showInbox" }, { type: "showRead" }, { type: "showFleet" }];
    for (const action of pages) {
      const { done, inputs, hands: given } = hands({ sheet: true, open: true, armed: true });
      expect(itemKey(action, given), action.type).toBe(false);
      expect([done, inputs], action.type).toEqual([[], [[]]]);
    }
  });

  // Every key of an item's row of section 8's table, from the press to the hand: 1 to 9, Y, N, Return while an answer is armed, R, C, P, E, J, K, Space, Shift-Space, Z, Escape.
  it("everyKeyOfTheItemsRowReachesItsHand", () => {
    const on = { screen: "item", fieldFocused: false, sheetOpen: false, armed: true } as const;
    const { done, hands: given } = hands();
    const presses: [string, Partial<Parameters<typeof pressOf>[0]>][] = [["1", {}], ["9", {}], ["y", {}], ["N", {}], ["Enter", {}], ["r", {}], ["c", {}], ["p", {}], ["e", {}],
      ["j", {}], ["ArrowDown", {}], ["k", {}], ["ArrowUp", {}], [" ", {}], [" ", { shiftKey: true }], ["z", {}], ["Escape", {}]];
    for (const [key, held] of presses) {
      const action = keyAction(pressOf(event(key, held)), on);
      expect(action, key).not.toBeNull();
      if (action !== null) expect(itemKey(action, given), key).toBe(true);
    }
    expect(done).toEqual(['answer:{"type":"choose","index":0}', 'answer:{"type":"choose","index":8}', 'answer:{"type":"yes"}', 'answer:{"type":"no"}', 'answer:{"type":"confirm"}',
      "press:reply", "press:chat", "press:pane", "markRead", "skip", "skip", "previous", "previous", "page:0.9", "page:-0.9", "undo", "shut", "disarm", "back"]);
    // With nothing armed Return is no key of the item's, and under an open sheet only Escape and the sending Return are.
    expect(keyAction(pressOf(event("Enter")), { ...on, armed: false })).toBeNull();
    expect(["1", "y", "r", "j", " ", "z", "e"].map((key) => keyAction(pressOf(event(key)), { ...on, sheetOpen: true }))).toEqual([null, null, null, null, null, null, null]);
  });
});

// What stands between a key and an item's screen (section 8; the second
// review of slice V): under a screen pushed over the item, on a chat, whose
// screen draws no control of the item's, and before the item is known, the
// screen takes Escape alone, which goes back; and while a write of the
// screen's own is under way, no key answers or marks read. A chat's keys are
// its own screen's (chatKey, below), which the detail's one taker hands them
// to while that screen stands; until it does, the item's model would take E,
// J and K (it refuses none of a chat's writes), so on a chat this is all
// that keeps a key from a write and from a pass John does not see. It is
// plain code, which these cases run; the screen calls it.
describe("what an item's screen takes of its keys (section 8)", () => {
  // The hands of an item's screen, each noting what it was asked.
  function noted(): { done: string[]; hands: ItemHands } {
    const done: string[] = [];
    const note = (word: string) => (): void => {
      done.push(word);
    };
    return { done, hands: { input: note("input"), answer: (action) => done.push("answer:" + action.type), skip: note("skip"), previous: note("previous"), markRead: note("markRead"),
      undo: note("undo"), page: (pages) => done.push("page:" + String(pages)), back: note("back"),
      press: (control) => {
        done.push("press:" + control);
        return true;
      },
      shut: () => {
        done.push("shut");
        return false;
      },
      disarm: () => {
        done.push("disarm");
        return false;
      },
      send: () => {
        done.push("send");
        return true;
      } } };
  }
  const ACTIONS: KeyAction[] = [{ type: "choose", index: 0 }, { type: "yes" }, { type: "no" }, { type: "confirm" }, { type: "next" }, { type: "previous" }, { type: "reply" },
    { type: "chat" }, { type: "pane" }, { type: "markReadOrDone" }, { type: "pageDown" }, { type: "pageUp" }, { type: "undo" }, { type: "send" }, { type: "open" },
    { type: "inspector" }];
  const STANDS: ItemScreenState = { model: true, covered: false, chat: false, busy: false };
  const BENEATH: [string, ItemScreenState][] = [["no model", { ...STANDS, model: false }], ["covered", { ...STANDS, covered: true }], ["chat", { ...STANDS, chat: true }],
    ["chat, busy", { ...STANDS, chat: true, busy: true }], ["all", { model: false, covered: true, chat: true, busy: true }]];

  it("underAPushedScreenOnAChatAndWithNoModelOnlyEscapeIsTakenAndGoesBack", () => {
    for (const [name, state] of BENEATH) {
      const { done, hands } = noted();
      // No key answers, marks read, moves the pass, opens a sheet, undoes or sends; none is taken, and none is John's input to a model.
      expect(ACTIONS.map((action) => itemScreenKey(action, state, hands)), name).toEqual(ACTIONS.map(() => false));
      expect(done, name).toEqual([]);
      // Escape goes back, and does nothing else: no sheet is shut and no answer let go, of a screen that shows none.
      expect([itemScreenKey({ type: "escape" }, state, hands), done], name).toEqual([true, ["back"]]);
      expect(takesItsKeys(state), name).toBe(false);
    }
  });

  it("whileAWriteOfTheScreensOwnIsUnderWayNoKeyAnswersOrMarksRead", () => {
    const busy = { ...STANDS, busy: true };
    const { done, hands } = noted();
    // The key is taken, so that the browser does nothing with it, and is John's input; no hand answers or marks read.
    const writes: KeyAction[] = [{ type: "choose", index: 0 }, { type: "choose", index: 8 }, { type: "yes" }, { type: "no" }, { type: "confirm" }, { type: "markReadOrDone" }];
    expect(writes.map((action) => itemScreenKey(action, busy, hands))).toEqual(writes.map(() => true));
    expect(done).toEqual(writes.map(() => "input"));
    // Every other key is the screen's as ever: the pass, the controls pressed, the context, Undo, Escape and a sheet's send key.
    done.length = 0;
    const others: KeyAction[] = [{ type: "next" }, { type: "previous" }, { type: "reply" }, { type: "chat" }, { type: "pane" }, { type: "pageDown" }, { type: "undo" }, { type: "escape" },
      { type: "send" }];
    expect(others.map((action) => itemScreenKey(action, busy, hands))).toEqual(others.map(() => true));
    expect(done.filter((word) => word !== "input")).toEqual(["skip", "previous", "press:reply", "press:chat", "press:pane", "page:0.9", "undo", "shut", "disarm", "back", "send"]);
    expect(takesItsKeys(busy)).toBe(true);
  });

  // J189, CC-166: the field of a typed answer, in the answers' place of a question that only John's words answer, has
  // two keys of its own while it holds the focus and nothing stands over the item: its send key, Cmd-Return or
  // Ctrl-Return, sends it where its Send takes a press, and Escape leaves it with its text kept, so that the next
  // Escape goes back. Every other key is the screen's, and both are where the field has no focus or a sheet or the
  // menu stands over the item: Escape then shuts what is open, and the send key is the sheet's.
  it("theFieldOfATypedAnswerTakesItsSendKeyAndEscapeWhileItHoldsTheFocus", () => {
    const IN = { focused: true, over: false, canSend: true };
    expect(typedFieldKey({ type: "send" }, IN)).toBe("send");
    expect(typedFieldKey({ type: "escape" }, IN)).toBe("leave");
    // A text that cannot be sent, none or one too long, sends nothing; Escape still leaves the field.
    expect([typedFieldKey({ type: "send" }, { ...IN, canSend: false }), typedFieldKey({ type: "escape" }, { ...IN, canSend: false })]).toEqual([null, "leave"]);
    for (const state of [{ ...IN, focused: false }, { ...IN, over: true }, { focused: false, over: true, canSend: true }])
      expect(ACTIONS.concat([{ type: "escape" }]).map((action) => typedFieldKey(action, state)), JSON.stringify(state)).toEqual(ACTIONS.concat([{ type: "escape" }]).map(() => null));
    for (const action of ACTIONS.filter((one) => one.type !== "send")) expect(typedFieldKey(action, IN), action.type).toBeNull();
  });

  // The screen asks the field first, where it hands one, and only while the screen takes its keys at all: a key the
  // field takes reaches no other hand; one it leaves goes to its hand as ever.
  it("anItemsScreenAsksTheFieldOfATypedAnswerBeforeItsOwnHands", () => {
    const asked: string[] = [];
    const withField = (takes: (action: KeyAction) => boolean): { done: string[]; hands: ItemHands } => {
      const { done, hands } = noted();
      return { done, hands: { ...hands, field: (action) => {
        asked.push(action.type);
        return takes(action);
      } } };
    };
    const taking = withField((action) => action.type === "send" || action.type === "escape");
    expect([itemScreenKey({ type: "send" }, STANDS, taking.hands), itemScreenKey({ type: "escape" }, STANDS, taking.hands), taking.done]).toEqual([true, true, []]);
    expect([itemScreenKey({ type: "next" }, STANDS, taking.hands), taking.done.filter((word) => word !== "input")]).toEqual([true, ["skip"]]);
    // A field that takes none changes nothing of what the screen does with any key.
    const leaving = withField(() => false);
    const all: KeyAction[] = [...ACTIONS, { type: "escape" }];
    expect(all.map((action) => itemScreenKey(action, STANDS, leaving.hands))).toEqual(all.map((action) => itemKey(action, noted().hands)));
    // Under a pushed screen, on a chat and with no model, the field is not asked, and Escape goes back.
    asked.length = 0;
    for (const [name, state] of BENEATH) {
      const beneath = withField(() => true);
      expect([all.map((action) => itemScreenKey(action, state, beneath.hands)), beneath.done], name).toEqual([all.map((action) => action.type === "escape"), ["back"]]);
    }
    expect(asked).toEqual([]);
  });

  it("anItemsScreenThatStandsTakesEveryKeyOfItsRowByItsHands", () => {
    const { done, hands } = noted();
    const all: KeyAction[] = [...ACTIONS, { type: "escape" }];
    expect(all.map((action) => itemScreenKey(action, STANDS, hands))).toEqual(all.map((action) => itemKey(action, noted().hands)));
    expect(done.filter((word) => word !== "input")).toEqual(["answer:choose", "answer:yes", "answer:no", "answer:confirm", "skip", "previous", "press:reply", "press:chat", "press:pane",
      "markRead", "page:0.9", "page:-0.9", "undo", "send", "shut", "disarm", "back"]);
    expect(done.filter((word) => word === "input")).toHaveLength(all.length);
    expect(takesItsKeys(STANDS)).toBe(true);
  });
});

// What a chat's screen does with its keys (section 8's Chat row; the chat
// plan's Task 15 and the pre-flight's D21): each action of the key map goes
// to the hand the control of the same name has, and what stands over the
// chat, the confirmation hera asks for or a pinned question's sheet, keeps
// every key from the chat but Escape, and the send key from the composer.
describe("what a chat's screen takes of its keys (section 8)", () => {
  // The hands of a chat's screen, each noting what it was asked; `can` says what the screen has: a composer, a pane, a focused composer, a sheet with a Send.
  function noted(can: { compose?: boolean; pane?: boolean; blur?: boolean; sheet?: boolean } = {}): { done: string[]; hands: ChatHands } {
    const done: string[] = [];
    const note = (word: string) => (): void => {
      done.push(word);
    };
    const asked = (word: string, answer: boolean) => (): boolean => {
      done.push(word);
      return answer;
    };
    return { done, hands: { send: note("send"), sendAndNext: note("sendAndNext"), next: note("next"), leave: note("leave"), undo: note("undo"), back: note("back"),
      compose: asked("compose", can.compose !== false), pane: asked("pane", can.pane !== false), blur: asked("blur", can.blur === true),
      shut: asked("shut", true), sendSheet: asked("sendSheet", can.sheet !== false) } };
  }
  const EVERY: KeyAction[] = [{ type: "choose", index: 0 }, { type: "yes" }, { type: "no" }, { type: "confirm" }, { type: "next" }, { type: "previous" }, { type: "reply" },
    { type: "chat" }, { type: "pane" }, { type: "markReadOrDone" }, { type: "pageDown" }, { type: "pageUp" }, { type: "undo" }, { type: "send" }, { type: "sendAndNext" },
    { type: "open" }, { type: "inspector" }, { type: "escape" }];
  const SENDS: ChatScreenState = { bottom: "send", over: "none" };
  // What each action comes to on a chat in `state`: whether it was taken, and what the hands were asked.
  function taken(state: ChatScreenState, can: Parameters<typeof noted>[0] = {}): Record<string, [boolean, string[]]> {
    const each: Record<string, [boolean, string[]]> = {};
    for (const action of EVERY) {
      const { done, hands } = noted(can);
      each[action.type] = [chatKey(action, state, hands), done];
    }
    return each;
  }
  const NOT_TAKEN: [boolean, string[]] = [false, []];

  it("eachKeyOfAChatGoesToTheHandOfItsControl", () => {
    // The composer holds text: the two chords send, J goes on, C puts John in the composer, P opens the pane, Z undoes, and E does nothing, since the screen shows no Done for now.
    expect(taken(SENDS)).toEqual({
      send: [true, ["send"]], sendAndNext: [true, ["sendAndNext"]], next: [true, ["next"]], chat: [true, ["compose"]], pane: [true, ["pane"]], undo: [true, ["undo"]],
      markReadOrDone: NOT_TAKEN, escape: [true, ["blur", "back"]],
      // No key answers a question pinned over the composer, and a chat has no previous item, no row to open, no Reply and no context to page.
      choose: NOT_TAKEN, yes: NOT_TAKEN, no: NOT_TAKEN, confirm: NOT_TAKEN, previous: NOT_TAKEN, reply: NOT_TAKEN, pageDown: NOT_TAKEN, pageUp: NOT_TAKEN, open: NOT_TAKEN,
      // Nor is the inspector's key a chat's.
      inspector: NOT_TAKEN,
    });
  });

  it("theChordsSendOnlyWhileTheBottomOffersSendAndELeavesOnlyWhereTheScreenShowsIt", () => {
    for (const bottom of ["doneForNow", "next", "needsPane"] as const) {
      const each = taken({ bottom, over: "none" });
      expect([each.send, each.sendAndNext], bottom).toEqual([NOT_TAKEN, NOT_TAKEN]);
      expect(each.next, bottom).toEqual([true, ["next"]]);
    }
    // E is what Done for now does, where the screen shows it: under an empty composer, and under a bar that needs the pane.
    expect(taken({ bottom: "doneForNow", over: "none" }).markReadOrDone).toEqual([true, ["leave"]]);
    expect(taken({ bottom: "needsPane", over: "none" }).markReadOrDone).toEqual([true, ["leave"]]);
    expect(taken({ bottom: "next", over: "none" }).markReadOrDone).toEqual(NOT_TAKEN);
    // C is the composer's, where the chat takes text: one that needs the pane has none, and the screen is not asked.
    expect(taken({ bottom: "needsPane", over: "none" }).chat).toEqual(NOT_TAKEN);
    expect(taken({ bottom: "doneForNow", over: "none" }, { compose: false }).chat).toEqual([false, ["compose"]]);
    // P where the chat has no pane session is not taken.
    expect(taken(SENDS, { pane: false }).pane).toEqual([false, ["pane"]]);
  });

  it("escapeLeavesTheComposerWhenItHasTheFocusAndElseGoesBack", () => {
    expect(taken(SENDS, { blur: true }).escape).toEqual([true, ["blur"]]);
    expect(taken(SENDS, { blur: false }).escape).toEqual([true, ["blur", "back"]]);
  });

  // The pre-flight's D21: while the confirmation is open the send key is nothing, and never the composer's, and Escape cancels; under a pinned question's sheet the send key is that sheet's.
  it("underWhatStandsOverTheChatOnlyEscapeIsTheChatsAndTheSendKeyIsNeverTheComposers", () => {
    const confirming = taken({ bottom: "send", over: "confirm" });
    expect(confirming.escape).toEqual([true, ["shut"]]);
    for (const action of EVERY.filter((one) => one.type !== "escape")) expect(confirming[action.type], action.type).toEqual(NOT_TAKEN);
    const sheet = taken({ bottom: "send", over: "sheet" });
    expect([sheet.escape, sheet.send]).toEqual([[true, ["shut"]], [true, ["sendSheet"]]]);
    for (const action of EVERY.filter((one) => one.type !== "escape" && one.type !== "send")) expect(sheet[action.type], action.type).toEqual(NOT_TAKEN);
    // A sheet with no Send takes no send key.
    expect(taken({ bottom: "send", over: "sheet" }, { sheet: false }).send).toEqual([false, ["sendSheet"]]);
    // The parity pass's Task 24: under the bar's menu, as under the confirmation, Escape shuts it and no other key is the chat's; the send key is nothing, and asks no sheet.
    const menu = taken({ bottom: "send", over: "menu" });
    expect(menu.escape).toEqual([true, ["shut"]]);
    for (const action of EVERY.filter((one) => one.type !== "escape")) expect(menu[action.type], action.type).toEqual(NOT_TAKEN);
  });

  it("beforeTheChatHasItsModelOnlyEscapeIsTakenAndGoesBack", () => {
    for (const over of ["none", "confirm", "sheet", "menu"] as const) {
      const each = taken({ bottom: null, over });
      expect(each.escape, over).toEqual([true, ["back"]]);
      for (const action of EVERY.filter((one) => one.type !== "escape")) expect(each[action.type], over + " " + action.type).toEqual(NOT_TAKEN);
    }
  });
});

// The detail's one taker (the pre-flight's ruling on the chat plan's Task
// 15): the item's screen's own, but while a chat's screen stands in its
// place, that screen's. The page's listener is then told that a chat is in
// front, reads what stands over the chat off the chat's own record, and
// whether the chat's list has the focus (D15), and no answer is armed.
describe("the detail's taker while a chat's screen stands (section 8)", () => {
  // The item's taker and a chat's, each noting what it is handed.
  function both(state: { itemOpen?: boolean; itemArmed?: boolean; chatOpen?: boolean; listFocused?: boolean } = {}): { done: string[]; item: KeyTaker; chat: ChatTaker } {
    const done: string[] = [];
    const item = takerOf({ covers: () => state.itemOpen === true }, { armed: () => state.itemArmed === true, act: (action) => {
      done.push("item:" + action.type);
      return true;
    } });
    const chat: ChatTaker = { covers: () => state.chatOpen === true, listFocused: () => state.listFocused === true, act: (action) => {
      done.push("chat:" + action.type);
      return action.type !== "pane";
    } };
    return { done, item, chat };
  }
  const BODY = { tagName: "BODY" }, FIELD = { tagName: "TEXTAREA" }, LIST = { tagName: "DIV" };

  it("whileAChatsScreenStandsTheTakerIsTheChatsAndElseTheItems", () => {
    const state = { itemOpen: true, itemArmed: true, chatOpen: false, listFocused: false };
    const { done, item, chat } = both(state);
    let standing: ChatTaker | null = null;
    const detail = detailTaker(item, () => standing);
    // No chat stands: the item's own word, and its act.
    expect([detail.sheetOpen(), detail.armed(), detail.chat?.(), detail.listFocused?.(), detail.act({ type: "next" })]).toEqual([true, true, false, false, true]);
    expect(frontOf("item", null, detail)).toEqual({ screen: "item", taker: detail });
    // A chat stands: what stands over the chat, no armed answer, the chat's list, and the chat's act and its answer.
    standing = chat;
    expect([detail.sheetOpen(), detail.armed(), detail.chat?.(), detail.listFocused?.()]).toEqual([false, false, true, false]);
    state.chatOpen = true; state.listFocused = true;
    expect([detail.sheetOpen(), detail.listFocused?.(), detail.act({ type: "next" }), detail.act({ type: "pane" })]).toEqual([true, true, true, false]);
    expect(frontOf("item", null, detail)).toEqual({ screen: "chat", taker: detail });
    expect(done).toEqual(["item:next", "chat:next", "chat:pane"]);
    // The list beside a chat is in front only while something of its own is open and nothing stands over the chat, as beside an item.
    const open = takerOf({ covers: () => true }, { armed: () => false, act: () => true });
    expect(frontOf("item", open, detail)?.screen).toBe("chat");
    state.chatOpen = false;
    expect(frontOf("item", open, detail)?.screen).toBe("stream");
    // The chat's screen has gone: the item's again.
    standing = null;
    expect([detail.chat?.(), detail.armed(), frontOf("item", null, detail)?.screen]).toEqual([false, true, "item"]);
  });

  it("onAChatTheListenerHandsTheChatsKeysWithAFieldFocusedAndUnderTheListsFocus", () => {
    const state = { chatOpen: false, listFocused: false };
    const { done, item, chat } = both(state);
    const detail = detailTaker(item, () => chat);
    const key = (active: { tagName: string }, name: string, more: Partial<Parameters<typeof pressOf>[0]> = {}): boolean =>
      keyDown(active, pressOf(event(name, more)), frontOf("item", null, detail));
    // The two chords send from the composer itself, and from anywhere on the screen; a bare key in the composer is its text.
    expect([key(FIELD, "Enter", { metaKey: true }), key(FIELD, "Enter", { ctrlKey: true, shiftKey: true }), key(BODY, "Enter", { ctrlKey: true }), key(FIELD, "j"), key(FIELD, "Enter")])
      .toEqual([true, true, true, false, false]);
    expect(done.splice(0)).toEqual(["chat:send", "chat:sendAndNext", "chat:send"]);
    // The bare keys of a chat, and none of an item's that a chat has not: no digit, Y, N, K, R or Return reaches it.
    expect(["j", "c", "e", "z", "ArrowDown", "Escape"].map((name) => key(BODY, name))).toEqual([true, true, true, true, true, true]);
    expect(done.splice(0)).toEqual(["chat:next", "chat:chat", "chat:markReadOrDone", "chat:undo", "chat:next", "chat:escape"]);
    for (const name of ["1", "y", "n", "k", "r", "o", " ", "Enter", "ArrowUp"]) expect(key(BODY, name), name).toBe(false);
    // P is handed, and the press stays the browser's where the chat did not take it.
    expect([key(BODY, "p"), done.splice(0)]).toEqual([false, ["chat:pane"]]);
    // While the chat's list has the focus the down arrow is the list's own scroll (D15); J still goes on.
    state.listFocused = true;
    expect([key(LIST, "ArrowDown"), key(LIST, "j"), done.splice(0)]).toEqual([false, true, ["chat:next"]]);
    state.listFocused = false;
    // Under what stands over the chat only Escape reaches it, and the send key, which is then never the composer's (chatKey).
    state.chatOpen = true;
    for (const name of ["j", "c", "e", "z", "p"]) expect(key(BODY, name), name).toBe(false);
    expect([key(BODY, "Enter", { metaKey: true, shiftKey: true }), key(BODY, "Escape"), key(BODY, "Enter", { metaKey: true }), done.splice(0)])
      .toEqual([false, true, true, ["chat:escape", "chat:send"]]);
  });

  it("theListenersStepHandsTheKeyMapWhetherTheChatsListHasTheFocus", () => {
    const front: KeyFront = { screen: "chat", sheetOpen: false, armed: false };
    expect(keyStep(LIST, pressOf(event("ArrowDown")), front)).toEqual({ type: "hand", action: { type: "next" } });
    expect(keyStep(LIST, pressOf(event("ArrowDown")), { ...front, listFocused: false })).toEqual({ type: "hand", action: { type: "next" } });
    expect(keyStep(LIST, pressOf(event("ArrowDown")), { ...front, listFocused: true })).toEqual({ type: "leave" });
    // An answer armed on the item beneath is nothing on a chat: Return confirms nothing there.
    expect(keyStep(BODY, pressOf(event("Enter")), { ...front, armed: true })).toEqual({ type: "leave" });
  });
});

// Who takes a key, and whether the browser keeps it (section 8; the screens'
// review, U12 and U18): the root's choice of the screen in front, what a
// screen hands the listener, and the listener's whole step are plain code,
// since no test here can press a key on a page. The guards against a key
// reaching a screen under what stands over it are held here by their effect:
// what the screen is handed.
describe("who takes a key, and whether the browser keeps it (section 8)", () => {
  // A screen's taker that notes what it is handed; `state` says what stands over it, whether an answer is armed, and whether it takes a key.
  function noting(name: string, done: string[], state: { open?: boolean; armed?: boolean; takes?: boolean } = {}): KeyTaker {
    return takerOf({ covers: () => state.open === true }, { armed: () => state.armed === true, act: (action) => {
      done.push(name + ":" + action.type);
      return state.takes !== false;
    } });
  }
  const BODY = { tagName: "BODY" }, BUTTON = { tagName: "BUTTON" };

  // The stream's screen is in front on its own route. Beside an item's
  // screen, from 700, it is in front only while a sheet or a menu of its own
  // is open and the item's screen has none of its own open, and Escape is
  // then its own; otherwise the item's screen is. On any other route no
  // screen takes a key.
  it("theListIsInFrontOnItsRouteAndBesideAnItemOnlyWhileSomethingOfItsOwnIsOpen", () => {
    const done: string[] = [];
    const list = noting("list", done), open = noting("list", done, { open: true }), detail = noting("item", done);
    expect(frontOf("stream", list, detail)).toEqual({ screen: "stream", taker: list });
    expect(frontOf("stream", list, null)).toEqual({ screen: "stream", taker: list });
    expect(frontOf("stream", null, detail)).toBeNull();
    expect(frontOf("item", list, detail)).toEqual({ screen: "item", taker: detail });
    expect(frontOf("item", open, detail)).toEqual({ screen: "stream", taker: open });
    expect(frontOf("item", open, null)).toEqual({ screen: "stream", taker: open });
    expect(frontOf("item", null, detail)).toEqual({ screen: "item", taker: detail });
    expect(frontOf("item", list, null)).toBeNull();
    // The Fleet's route has a list of its own, which the root hands in beside these two (below); the routes that have none take no key.
    for (const route of ["settings", "history", "health", "alarms", "pair"]) expect(frontOf(route, open, detail), route).toBeNull();
    // Both open at once: a sheet or a menu of the item's own stands in front of the list's. On its own route the list is in front all the same.
    const sheet = noting("item", done, { open: true });
    expect(frontOf("item", open, sheet)).toEqual({ screen: "item", taker: sheet });
    expect(frontOf("item", list, sheet)).toEqual({ screen: "item", taker: sheet });
    expect(frontOf("stream", open, sheet)).toEqual({ screen: "stream", taker: open });
    expect(done).toEqual([]);
  });

  // The Fleet's list and the side screens (S11; the fleet plan's ruling E12).
  // The root hands frontOf one more thing: the Fleet's list's taker, the
  // taker of the side screen on top, which screen an entry names, and the
  // layout. Without it every answer is as it was.
  const SIDE: SideScreen = { type: "session", id: "0a1b2c3d-1794000000" };
  function takers(done: string[], more: Partial<SideTakers> = {}): SideTakers {
    return { fleet: noting("fleet", done), top: null, screen: null, layout: "three", ...more };
  }

  it("onTheFleetsRouteItsListIsInFrontUnderItsOwnNameAndEveryOtherRouteIsAsItWas", () => {
    const done: string[] = [];
    const list = noting("list", done), open = noting("list", done, { open: true }), detail = noting("item", done), sheet = noting("item", done, { open: true });
    const side = takers(done);
    expect(frontOf("fleet", list, detail, side)).toEqual({ screen: "fleet", taker: side.fleet });
    expect(frontOf("fleet", null, null, takers(done, { fleet: null }))).toBeNull();
    // Handed nothing of the Fleet, the function knows no list on its route.
    expect(frontOf("fleet", list, detail)).toBeNull();
    // With no side screen on top, the stream's and the item's routes are as they were, whatever the layout.
    for (const layout of ["one", "two", "three"] as const) {
      for (const [l, d] of [[list, detail], [open, detail], [open, sheet], [list, sheet], [null, detail], [list, null], [open, null], [null, null]] as const) {
        for (const route of ["stream", "item", "settings", "history"])
          expect(frontOf(route, l, d, takers(done, { layout })), route + " " + layout).toEqual(frontOf(route, l, d));
      }
    }
    expect(done).toEqual([]);
  });

  it("aSideScreenOnTopHoldsTheKeysInOneColumnAndTheListBesideItHoldsThemFromThere", () => {
    const done: string[] = [];
    const list = noting("list", done), detail = noting("item", done), top = noting("side", done);
    // In one column the screens are a stack: the side screen holds its own keys, on every route.
    for (const route of ["fleet", "item", "stream"])
      expect(frontOf(route, list, detail, takers(done, { top, screen: SIDE, layout: "one" })), route).toEqual({ screen: "fleet", taker: top });
    // Beside a detail on the Fleet's route, the Fleet's list holds them, and says itself where C, P and Escape go.
    for (const layout of ["two", "three"] as const) {
      const side = takers(done, { top, screen: SIDE, layout });
      expect(frontOf("fleet", list, detail, side), layout).toEqual({ screen: "fleet", taker: side.fleet });
      expect(frontOf("fleet", list, detail, takers(done, { fleet: null, top, screen: SIDE, layout })), layout).toBeNull();
    }
    // Beside the stream, over an item's screen or with none: J, K, Return and O act on the stream's list, and C, P, Escape and Z go to the side screen.
    for (const route of ["item", "stream"]) {
      const front = frontOf(route, list, detail, takers(done, { top, screen: SIDE, layout: "three" }));
      expect([front?.screen, front?.taker.sheetOpen(), front?.taker.armed(), front?.taker.chat?.(), front?.taker.listFocused?.()], route)
        .toEqual(["fleet", false, false, undefined, undefined]);
      const every: KeyAction[] = [{ type: "next" }, { type: "previous" }, { type: "open" }, { type: "chat" }, { type: "pane" }, { type: "escape" }, { type: "undo" },
        { type: "inspector" }];
      expect(every.map((action) => front?.taker.act(action)), route).toEqual(every.map(() => true));
      expect(done.splice(0), route).toEqual(["list:next", "list:previous", "list:open", "side:chat", "side:pane", "side:escape", "side:undo", "side:inspector"]);
    }
    // The item's screen under the side screen is handed nothing: its taker is asked no key.
    const armed = noting("item", done, { armed: true });
    const over = frontOf("item", list, armed, takers(done, { top, screen: SIDE, layout: "two" }));
    expect(over?.taker.armed()).toBe(false);
    // With no list beside it the side screen still takes its own.
    const noList = frontOf("item", null, detail, takers(done, { top, screen: SIDE, layout: "two" }));
    expect([noList?.taker.act({ type: "next" }), noList?.taker.act({ type: "escape" }), done.splice(0)]).toEqual([false, true, ["side:escape"]]);
    // On a route with no list of its own, the side screen takes its own keys alone.
    const alone = frontOf("health", list, detail, takers(done, { top, screen: SIDE, layout: "three" }));
    expect([alone?.screen, alone?.taker.act({ type: "next" }), alone?.taker.act({ type: "pane" }), done.splice(0)]).toEqual(["fleet", false, true, ["side:pane"]]);
  });

  // W7's Task 25: the pane is a screen of the key map's own (core's
  // keyAction, `pane`). A pane on top whose taker stands is in front under
  // that name wherever it was opened from, over an item beside the stream,
  // over the Fleet's list, and in one column on every route, so that the key
  // help's group for it is the map's own row and the palette lists the
  // pane's actions; who takes its keys is as it was (S11). A session's
  // detail, a steward's and a topic stay under the Fleet's name.
  it("aPaneOnTopIsInFrontUnderItsOwnNameWhereverItWasOpenedFrom", () => {
    const PANE: SideScreen = { type: "pane", sessionId: "0a1b2c3d-1794000000" };
    const done: string[] = [];
    const list = noting("list", done), detail = noting("item", done), top = noting("side", done);
    for (const route of ["fleet", "item", "stream"])
      expect(frontOf(route, list, detail, takers(done, { top, screen: PANE, layout: "one" })), route).toEqual({ screen: "pane", taker: top });
    for (const layout of ["two", "three"] as const) {
      const side = takers(done, { top, screen: PANE, layout });
      expect(frontOf("fleet", list, detail, side), layout).toEqual({ screen: "pane", taker: side.fleet });
      for (const route of ["item", "stream"]) {
        const front = frontOf(route, list, detail, takers(done, { top, screen: PANE, layout }));
        const every: KeyAction[] = [{ type: "next" }, { type: "previous" }, { type: "open" }, { type: "chat" }, { type: "pane" }, { type: "escape" }, { type: "undo" }];
        expect([front?.screen, every.map((action) => front?.taker.act(action)), done.splice(0)], route + " " + layout)
          .toEqual(["pane", every.map(() => true), ["list:next", "list:previous", "list:open", "side:chat", "side:pane", "side:escape", "side:undo"]]);
      }
    }
    // Every other side screen is read under the Fleet's name, as before.
    const others: SideScreen[] = [SIDE, { type: "steward", name: "nix-steward" }, { type: "topic", channel: "nix-config" }];
    for (const screen of others)
      for (const [route, layout] of [["fleet", "one"], ["fleet", "three"], ["item", "one"], ["item", "three"]] as const)
        expect(frontOf(route, list, detail, takers(done, { top, screen, layout }))?.screen, screen.type + " " + route + " " + layout).toBe("fleet");
    // A pane whose own taker does not stand yet leaves the keys to the screen under it, under that screen's name.
    expect(frontOf("fleet", list, detail, takers(done, { screen: PANE }))?.screen).toBe("fleet");
    expect(frontOf("item", list, detail, takers(done, { screen: PANE }))).toEqual({ screen: "item", taker: detail });
    // The listener reads the pane's row of the map there: no key answers the item a pane covers, Return opens the list's selected row beside it, and C goes to the pane.
    const armed = noting("item", done, { armed: true });
    const front = (): ReturnType<typeof frontOf> => frontOf("item", list, armed, takers(done, { top, screen: PANE, layout: "three" }));
    for (const key of ["1", "9", "y", "n", "e", "r", " "]) expect(keyDown(BODY, pressOf(event(key)), front()), key).toBe(false);
    expect([keyDown(BODY, pressOf(event("Enter")), front()), keyDown(BODY, pressOf(event("c")), front()), keyDown(BODY, pressOf(event("Escape")), front()), done.splice(0)])
      .toEqual([true, true, true, ["list:open", "side:chat", "side:escape"]]);
    // The inspector's key beside a pane over an item is the switch's, as it was under the Fleet's name.
    let turned = 0;
    expect([keyDown(BODY, pressOf(event("i")), front(), { offered: () => true, toggle: () => void (turned += 1) }), turned, done.splice(0)]).toEqual([true, 1, ["side:inspector"]]);
  });

  // An entry may name a side screen whose own taker does not stand, as in
  // the moment before that screen is drawn: the screen under it is then in
  // front as it would be with none named, so that Escape still goes back. On
  // the Fleet's route that is the Fleet's list, in every layout, and on any
  // other route the screen that was in front before.
  it("aSideScreenWithNoTakerOfItsOwnLeavesTheKeysToTheScreenUnderIt", () => {
    const done: string[] = [];
    const list = noting("list", done), detail = noting("item", done);
    for (const layout of ["one", "two", "three"] as const) {
      const side = takers(done, { screen: SIDE, layout });
      expect(frontOf("fleet", list, detail, side), layout).toEqual({ screen: "fleet", taker: side.fleet });
      expect(frontOf("fleet", list, detail, takers(done, { fleet: null, screen: SIDE, layout })), layout).toBeNull();
      for (const [l, d] of [[list, detail], [null, detail], [list, null], [null, null]] as const)
        for (const route of ["item", "stream", "health"]) expect(frontOf(route, l, d, takers(done, { screen: SIDE, layout })), route + " " + layout).toEqual(frontOf(route, l, d));
    }
    expect(done).toEqual([]);
  });

  // While a side screen is on top the key map is read with the Fleet's
  // column on every route: no digit, Y, N, E, R or Return-to-confirm is made
  // there, whatever is armed on the item it covers.
  it("underASideScreenNoKeyAnswersTheItemItCovers", () => {
    const done: string[] = [];
    const list = noting("list", done), armed = noting("item", done, { armed: true }), top = noting("side", done);
    for (const layout of ["one", "two", "three"] as const) {
      const front = (): ReturnType<typeof frontOf> => frontOf("item", list, armed, takers(done, { top, screen: SIDE, layout }));
      for (const key of ["1", "2", "9", "y", "n", "e", "r", " "]) expect(keyDown(BODY, pressOf(event(key)), front()), layout + " " + key).toBe(false);
      expect(done, layout).toEqual([]);
      // Return opens the list's selected row beside a detail, and is the side screen's own in one column; it confirms nothing.
      expect([keyDown(BODY, pressOf(event("Enter")), front()), done.splice(0)], layout).toEqual([true, [layout === "one" ? "side:open" : "list:open"]]);
      expect([keyDown(BODY, pressOf(event("c")), front()), keyDown(BODY, pressOf(event("Escape")), front()), done.splice(0)], layout)
        .toEqual([true, true, ["side:chat", "side:escape"]]);
    }
  });

  // X4 of W4's fix wave (S4, S9; plan Task 22): the pane's box takes the
  // focus so that the arrows and Space scroll it. With the focus in a region
  // that scrolls by the keys, the listener hands the down arrow, the up
  // arrow, Space and Shift-Space to no taker and keeps none of them from the
  // browser, whatever screen is in front: the inspector's pane belongs to no
  // taker, so the fact is read off the focused element (scrollHasFocus). The
  // takers are the real ones' functions (sideKey, itemScreenKey), each
  // noting what it is handed, as the review's probe had them.
  describe("with the focus in a region that scrolls by the keys", () => {
    // The pane's box as the document's active element: a DIV that says it is, or stands in, a scroll region; and a DIV that does not.
    const asked: string[] = [];
    const BOX = { tagName: "DIV", closest: (selector: string): unknown => {
      asked.push(selector);
      return selector === SCROLL_REGION ? BOX : null;
    } };
    const ELSEWHERE = { tagName: "DIV", closest: (): unknown => null };
    const SCROLLS = [event("ArrowDown"), event("ArrowUp"), event(" "), event(" ", { shiftKey: true })];
    const OF_A_LIST: readonly string[] = ["next", "previous", "open"];
    const listTakes = (action: KeyAction): boolean => OF_A_LIST.includes(action.type);
    // A list's taker, the pane's screen's own (sideKey over hands that open nothing) and an item's screen's (itemScreenKey over hands that note), each noting what it was handed.
    const listOf = (name: string, done: string[]): KeyTaker => takerOf({ covers: () => false }, { armed: () => false, act: (action) => {
      done.push(name + ":" + action.type);
      return listTakes(action);
    } });
    const paneOf = (done: string[]): KeyTaker => takerOf({ covers: () => false }, { armed: () => false, act: (action) => {
      done.push("pane:" + action.type);
      return sideKey(action, { chat: () => false, pane: () => false, back: () => undefined, undo: () => undefined, shut: () => false });
    } });
    const itemOf = (done: string[]): KeyTaker => {
      const note = (word: string) => (): void => void done.push(word);
      const hands: ItemHands = { input: () => undefined, answer: () => undefined, skip: note("SKIP"), previous: note("PREVIOUS"), press: () => false, markRead: () => undefined,
        page: (pages) => void done.push("PAGE " + String(pages)), undo: () => undefined, shut: () => false, disarm: () => false, back: () => undefined, send: () => false };
      return takerOf({ covers: () => false }, { armed: () => false, act: (action) => itemScreenKey(action, { model: true, covered: false, chat: false, busy: false }, hands) });
    };
    const PANE: SideScreen = { type: "pane", sessionId: "0a1b2c3d-1794000000" };
    // What each front hands and keeps of the four presses, made on `active`.
    const scrolled = (active: Parameters<typeof keyDown>[0], front: () => ReturnType<typeof frontOf>): boolean[] => SCROLLS.map((press) => keyDown(active, pressOf(press), front()));

    it("scrollHasFocusReadsTheRegionOffTheFocusedElement", () => {
      expect([scrollHasFocus(BOX), asked.splice(0)]).toEqual([true, [SCROLL_REGION]]);
      // An element inside the region is in it too: `closest` answers for the nearest element about it, itself among them.
      expect(scrollHasFocus({ tagName: "PRE", closest: (selector: string) => (selector === SCROLL_REGION ? BOX : null) })).toBe(true);
      expect([scrollHasFocus(ELSEWHERE), scrollHasFocus({ tagName: "DIV" }), scrollHasFocus(null), scrollHasFocus({ tagName: "BODY", closest: () => undefined })]).toEqual([false, false, false, false]);
      // The listener's step reads it: with the box focused the four are left on every screen, and elsewhere each is what it was.
      for (const screen of ["stream", "item", "chat", "fleet"] as const) {
        const front: KeyFront = { screen, sheetOpen: false, armed: false };
        expect(SCROLLS.map((press) => keyStep(BOX, pressOf(press), front).type), screen).toEqual(["leave", "leave", "leave", "leave"]);
        expect(SCROLLS.map((press) => keyStep(ELSEWHERE, pressOf(press), front)), screen).toEqual(SCROLLS.map((press) => keyStep({ tagName: "DIV" }, pressOf(press), front)));
      }
    });

    it("theInspectorsBoxKeepsItsArrowsAndItsSpaceFromTheItemTheChatAndTheStream", () => {
      const done: string[] = [];
      const list = listOf("stream", done), detail = itemOf(done);
      const side = (): SideTakers => ({ fleet: null, top: null, screen: null, layout: "three" });
      // Beside an item, three columns: nothing skips the item, goes back in the pass or pages its context.
      const onItem = (): ReturnType<typeof frontOf> => frontOf("item", list, detail, side());
      expect([onItem()?.screen, scrolled(BOX, onItem), done.splice(0)]).toEqual(["item", [false, false, false, false], []]);
      // The same four with the focus anywhere else are the item's, as they were: this is what the box was keeping from the browser.
      expect([scrolled(ELSEWHERE, onItem), done.splice(0)]).toEqual([[true, true, true, true], ["SKIP", "PREVIOUS", "PAGE 0.9", "PAGE -0.9"]]);
      // J and K still move the pass from the box.
      expect([keyDown(BOX, pressOf(event("j")), onItem()), keyDown(BOX, pressOf(event("k")), onItem()), done.splice(0)]).toEqual([true, true, ["SKIP", "PREVIOUS"]]);
      // On the stream's route: the selection stays, so the inspector goes on showing the session John reads.
      const onStream = (): ReturnType<typeof frontOf> => frontOf("stream", list, null, side());
      expect([onStream()?.screen, scrolled(BOX, onStream), done.splice(0)]).toEqual(["stream", [false, false, false, false], []]);
      expect([scrolled(ELSEWHERE, onStream), done.splice(0)]).toEqual([[true, true, false, false], ["stream:next", "stream:previous"]]);
      expect([keyDown(BOX, pressOf(event("j")), onStream()), keyDown(BOX, pressOf(event("k")), onStream()), done.splice(0)]).toEqual([true, true, ["stream:next", "stream:previous"]]);
      // Beside a chat: the down arrow leaves the chat nowhere, and J still goes on.
      const chat: ChatTaker = { covers: () => false, listFocused: () => false, act: (action) => {
        done.push("chat:" + action.type);
        return true;
      } };
      const onChat = (): ReturnType<typeof frontOf> => frontOf("item", list, detailTaker(detail, () => chat), side());
      expect([onChat()?.screen, scrolled(BOX, onChat), done.splice(0)]).toEqual(["chat", [false, false, false, false], []]);
      expect([scrolled(ELSEWHERE, onChat), done.splice(0)]).toEqual([[true, false, false, false], ["chat:next"]]);
      expect([keyDown(BOX, pressOf(event("j")), onChat()), done.splice(0)]).toEqual([true, ["chat:next"]]);
    });

    it("thePanesBoxKeepsItsArrowsAndItsSpaceFromTheListBesideIt", () => {
      for (const layout of ["two", "three"] as const) {
        const done: string[] = [];
        const stream = listOf("stream", done), fleet = listOf("fleet", done), detail = itemOf(done), top = paneOf(done);
        // The pane's screen over an item beside the stream's list, and on the stream's own route.
        for (const route of ["item", "stream"]) {
          const beside = (): ReturnType<typeof frontOf> => frontOf(route, stream, route === "item" ? detail : null, { fleet: null, top, screen: PANE, layout });
          expect([beside()?.screen, scrolled(BOX, beside), done.splice(0)], layout + " " + route).toEqual(["pane", [false, false, false, false], []]);
          expect([scrolled(ELSEWHERE, beside), done.splice(0)], layout + " " + route).toEqual([[true, true, false, false], ["stream:next", "stream:previous"]]);
          expect([keyDown(BOX, pressOf(event("j")), beside()), keyDown(BOX, pressOf(event("k")), beside()), done.splice(0)], layout + " " + route)
            .toEqual([true, true, ["stream:next", "stream:previous"]]);
        }
        // The pane's screen beside the Fleet's list, which holds the keys there.
        const onFleet = (): ReturnType<typeof frontOf> => frontOf("fleet", null, null, { fleet, top, screen: PANE, layout });
        expect([onFleet()?.screen, scrolled(BOX, onFleet), done.splice(0)], layout).toEqual(["pane", [false, false, false, false], []]);
        expect([scrolled(ELSEWHERE, onFleet), done.splice(0)], layout).toEqual([[true, true, false, false], ["fleet:next", "fleet:previous"]]);
        expect([keyDown(BOX, pressOf(event("j")), onFleet()), keyDown(BOX, pressOf(event("k")), onFleet()), done.splice(0)], layout).toEqual([true, true, ["fleet:next", "fleet:previous"]]);
        // Escape from the box still goes to the pane's screen.
        const beside = frontOf("stream", stream, null, { fleet: null, top, screen: PANE, layout });
        expect([keyDown(BOX, pressOf(event("Escape")), beside), done.splice(0)], layout).toEqual([true, ["pane:escape"]]);
      }
      // In one column the pane's screen holds the keys and takes none of the four, with the box focused or not.
      const done: string[] = [];
      const alone = (): ReturnType<typeof frontOf> => frontOf("fleet", null, null, { fleet: listOf("fleet", done), top: paneOf(done), screen: PANE, layout: "one" });
      expect([scrolled(BOX, alone), done.splice(0)]).toEqual([[false, false, false, false], []]);
      expect([scrolled(ELSEWHERE, alone), done.splice(0)]).toEqual([[false, false, false, false], ["pane:next", "pane:previous"]]);
    });
  });

  it("aScreenWhoseOwnSheetIsOpenIsInFrontTheSideScreensBeforeTheItemsBeforeTheLists", () => {
    const done: string[] = [];
    const list = noting("list", done), openList = noting("list", done, { open: true }), detail = noting("item", done), sheet = noting("item", done, { open: true });
    const top = noting("side", done), openTop = noting("side", done, { open: true }), openFleet = noting("fleet", done, { open: true });
    for (const layout of ["one", "two", "three"] as const) {
      // The side screen's own sheet, on every route and whatever else is open.
      for (const route of ["fleet", "item", "stream"])
        expect(frontOf(route, openList, sheet, takers(done, { fleet: openFleet, top: openTop, screen: SIDE, layout })), route + " " + layout).toEqual({ screen: "fleet", taker: openTop });
      // Then the item's or the chat's, on the item's route.
      expect(frontOf("item", openList, sheet, takers(done, { top, screen: SIDE, layout })), layout).toEqual({ screen: "item", taker: sheet });
      const chat = detailTaker(detail, () => ({ covers: () => true, listFocused: () => false, act: () => true }));
      expect(frontOf("item", openList, chat, takers(done, { top, screen: SIDE, layout })), layout).toEqual({ screen: "chat", taker: chat });
      // Then the list's: the stream's beside an item or on its own route, and the Fleet's on its own.
      expect(frontOf("item", openList, detail, takers(done, { top, screen: SIDE, layout })), layout).toEqual({ screen: "stream", taker: openList });
      expect(frontOf("stream", openList, null, takers(done, { top, screen: SIDE, layout })), layout).toEqual({ screen: "stream", taker: openList });
      expect(frontOf("fleet", list, detail, takers(done, { fleet: openFleet, top, screen: SIDE, layout })), layout).toEqual({ screen: "fleet", taker: openFleet });
    }
    // Under it only Escape reaches the side screen, as under any sheet.
    const front = frontOf("fleet", list, detail, takers(done, { top: openTop, screen: SIDE, layout: "three" }));
    for (const key of ["j", "k", "o", "c", "p", "z", "Enter"]) expect(keyDown(BODY, pressOf(event(key)), front), key).toBe(false);
    expect([keyDown(BODY, pressOf(event("Escape")), front), done]).toEqual([true, ["side:escape"]]);
  });

  // The second review's probe of slice P: the list's filter, or a row's
  // menu, was left open beside the item, and a sheet of the item's was then
  // opened by the keyboard. The sheet's send key, made in its field, is the
  // item's screen's and not the list's, which takes no send; Escape closes
  // the item's sheet first and the list's panel next, and only then leaves
  // the item.
  it("withAPanelOfTheListsAndASheetOfTheItemsBothOpenTheSendKeyAndTheFirstEscapeAreTheItems", () => {
    const done: string[] = [];
    const over = { list: true, item: true };
    const shutting = (name: "list" | "item"): KeyTaker => takerOf({ covers: () => over[name] }, { armed: () => false, act: (action) => {
      done.push(name + ":" + action.type);
      if (action.type === "send") return name === "item";
      if (action.type === "escape") over[name] = false;
      return true;
    } });
    const list = shutting("list"), detail = shutting("item");
    const key = (active: { tagName: string }, name: string, more: Partial<Parameters<typeof pressOf>[0]> = {}): boolean =>
      keyDown(active, pressOf(event(name, more)), frontOf("item", list, detail));
    expect([key({ tagName: "TEXTAREA" }, "Enter", { metaKey: true }), key(BUTTON, "Enter", { ctrlKey: true }), done.splice(0)]).toEqual([true, true, ["item:send", "item:send"]]);
    // No other key reaches either screen under the two.
    for (const name of ["1", "y", "e", "j", "Enter"]) expect(key(BODY, name), name).toBe(false);
    expect(done).toEqual([]);
    expect([key(BUTTON, "Escape"), over, done.splice(0)]).toEqual([true, { list: true, item: false }, ["item:escape"]]);
    expect([key(BUTTON, "Escape"), over, done.splice(0)]).toEqual([true, { list: false, item: false }, ["list:escape"]]);
    expect([key(BUTTON, "Escape"), done.splice(0)]).toEqual([true, ["item:escape"]]);
  });

  // A taker says what its screen's own record of what stands over it says, and nothing of its own.
  it("aTakerReadsWhatStandsOverItsScreenAtEachPress", () => {
    let open = false, armed = false;
    const taker = takerOf({ covers: () => open }, { armed: () => armed, act: () => true });
    expect([taker.sheetOpen(), taker.armed()]).toEqual([false, false]);
    open = true;
    expect([taker.sheetOpen(), taker.armed()]).toEqual([true, false]);
    open = false; armed = true;
    expect([taker.sheetOpen(), taker.armed()]).toEqual([false, true]);
  });

  // The listener's whole step: the press is kept from the browser when it is
  // stopped, and when the screen in front was handed its action and took it.
  it("aPressIsKeptFromTheBrowserWhenItIsStoppedOrTheScreenInFrontTookIt", () => {
    const done: string[] = [];
    const list = noting("list", done), detail = noting("item", done), refusing = noting("item", done, { takes: false });
    expect([keyDown(BODY, pressOf(event("j")), frontOf("stream", list, null)), done]).toEqual([true, ["list:next"]]);
    expect([keyDown(BUTTON, pressOf(event("2")), frontOf("item", list, detail)), done]).toEqual([true, ["list:next", "item:choose"]]);
    // Handed and not taken: the press stays the browser's.
    expect([keyDown(BODY, pressOf(event("r")), frontOf("item", null, refusing)), done.at(-1)]).toEqual([false, "item:reply"]);
    done.length = 0;
    // A key that is the focused control's, the field's or no key of the map's is handed to no one.
    expect(keyDown(BUTTON, pressOf(event("Enter")), frontOf("stream", list, null))).toBe(false);
    expect(keyDown({ tagName: "TEXTAREA" }, pressOf(event("j")), frontOf("stream", list, null))).toBe(false);
    expect(keyDown(BODY, pressOf(event("q")), frontOf("item", null, detail))).toBe(false);
    // A repeat on a control is stopped, with no screen in front too; and no screen is handed it.
    expect(keyDown(BUTTON, pressOf(event("Enter", { repeat: true })), null)).toBe(true);
    expect(keyDown(BUTTON, pressOf(event(" ", { repeat: true })), frontOf("stream", list, null))).toBe(true);
    expect(keyDown(BODY, pressOf(event("j")), null)).toBe(false);
    expect(done).toEqual([]);
    // With an answer armed, Return on another control is the item's screen's confirmation.
    const armed = noting("item", done, { armed: true });
    expect([keyDown(BUTTON, pressOf(event("Enter")), frontOf("item", list, armed)), done]).toEqual([true, ["item:confirm"]]);
  });

  // The inspector's key (section 8; S11; the fleet plan's ruling E31) is the
  // page's and no screen's: the listener takes it itself, before the screen
  // in front is handed anything. Where the inspector is offered its switch
  // is turned and the key kept from the browser; elsewhere nothing is turned
  // and the key is the browser's. The screen in front is then still handed
  // the key, as John's input (itemKey's `input`), and whatever it says of it
  // changes nothing. It is a key of the map's like any other, so a focused
  // field, an open sheet, a repeat and a modifier make none of it; and no
  // other key is changed by the switch being handed in. Beside a chat it
  // turns the switch while no field has the focus (W7's Task 25), and in the
  // composer it is the letter.
  it("theInspectorsKeyTurnsTheSwitchWhereItIsOfferedAndIsTheBrowsersElsewhere", () => {
    const done: string[] = [];
    let turned = 0;
    const turn = (): void => void (turned += 1);
    const offered: InspectorSwitch = { offered: () => true, toggle: turn }, elsewhere: InspectorSwitch = { offered: () => false, toggle: turn };
    expect([inspectorKey(offered), turned]).toEqual([true, 1]);
    expect([inspectorKey(elsewhere), turned]).toEqual([false, 1]);
    const list = noting("list", done), detail = noting("item", done), top = noting("side", done);
    // On the stream, on an item, and beside or under a side screen, in either letter case, as under Caps Lock.
    const fronts = [frontOf("stream", list, null), frontOf("item", list, detail), frontOf("stream", list, null, takers(done, { top, screen: SIDE, layout: "three" })),
      frontOf("item", list, detail, takers(done, { top, screen: SIDE, layout: "three" }))];
    for (const front of fronts) {
      turned = 0;
      expect([keyDown(BODY, pressOf(event("i")), front, offered), keyDown(BUTTON, pressOf(event("I")), front, offered), turned]).toEqual([true, true, 2]);
      expect([keyDown(BODY, pressOf(event("i")), front, elsewhere), turned]).toEqual([false, 2]);
    }
    // Each screen in front heard the key each time, the side screen where one is on top; these say they took it, and elsewhere the key was the browser's all the same.
    expect(done.splice(0)).toEqual([...Array<string>(3).fill("list:inspector"), ...Array<string>(3).fill("item:inspector"), ...Array<string>(6).fill("side:inspector")]);
    // The switch is turned before the screen is handed the key.
    const order: string[] = [];
    const telling = takerOf({ covers: () => false }, { armed: () => false, act: () => { order.push("screen"); return false; } });
    expect([keyDown(BODY, pressOf(event("i")), frontOf("stream", telling, null), { offered: () => true, toggle: () => void order.push("switch") }), order]).toEqual([true, ["switch", "screen"]]);
    // With no switch handed in, the key goes to the screen in front as any action does, and no screen takes it (itemKey, fleetKey).
    const refusing = noting("item", done, { takes: false });
    expect([keyDown(BODY, pressOf(event("i")), frontOf("item", null, refusing)), done.splice(0)]).toEqual([false, ["item:inspector"]]);
    // The key map's guards stand before it: a field, a repeat, a modifier, Shift among them, a text being composed and an open sheet turn nothing.
    turned = 0;
    const stream = frontOf("stream", list, null), sheet = frontOf("stream", noting("list", done, { open: true }), null);
    expect([keyDown({ tagName: "INPUT" }, pressOf(event("i")), stream, offered), keyDown(BODY, pressOf(event("i", { repeat: true })), stream, offered),
      keyDown(BODY, pressOf(event("i", { metaKey: true })), stream, offered), keyDown(BODY, pressOf(event("i", { altKey: true })), stream, offered),
      keyDown(BODY, pressOf(event("I", { shiftKey: true })), stream, offered), keyDown(BODY, pressOf(event("i", { isComposing: true })), stream, offered),
      keyDown(BODY, pressOf(event("i")), sheet, offered)]).toEqual([false, false, false, false, false, false, false]);
    // With no screen in front no key is an action.
    expect([keyDown(BODY, pressOf(event("i")), null, offered), turned, done]).toEqual([false, 0, []]);
    // Beside a chat the key turns the switch where the inspector is offered, and the chat's screen is handed it as every screen in front is; it is the browser's where
    // the inspector is not offered. In the composer it is the letter, and under what stands over the chat it is nothing: the switch is not turned and no one is handed it.
    const covered = { on: false };
    const chat: ChatTaker = { covers: () => covered.on, listFocused: () => false, act: (action) => { done.push("chat:" + action.type); return false; } };
    const onChat = (): ReturnType<typeof frontOf> => frontOf("item", list, detailTaker(detail, () => chat));
    expect([keyDown(BODY, pressOf(event("i")), onChat(), offered), keyDown(BUTTON, pressOf(event("I")), onChat(), offered), turned, done.splice(0)]).toEqual([true, true, 2, ["chat:inspector", "chat:inspector"]]);
    expect([keyDown(BODY, pressOf(event("i")), onChat(), elsewhere), turned, done.splice(0)]).toEqual([false, 2, ["chat:inspector"]]);
    expect([keyDown({ tagName: "TEXTAREA" }, pressOf(event("i")), onChat(), offered), turned, done]).toEqual([false, 2, []]);
    covered.on = true;
    expect([keyDown(BODY, pressOf(event("i")), onChat(), offered), turned, done]).toEqual([false, 2, []]);
    turned = 0;
    // Every other key is as it was with the switch handed in: handed to the screen in front, and kept where that screen took it.
    expect([keyDown(BODY, pressOf(event("j")), stream, offered), keyDown(BODY, pressOf(event("Escape")), frontOf("item", list, detail), offered), turned, done.splice(0)])
      .toEqual([true, true, 0, ["list:next", "item:escape"]]);
  });

  // Under a sheet or a menu that stands over a screen, only Escape reaches
  // that screen, and a sheet's send key: no digit, Y, N, E or Return, on a
  // button, on the page or anywhere else, is handed to it.
  it("underWhatStandsOverAScreenOnlyEscapeAndTheSendKeyAreHandedToIt", () => {
    for (const route of ["stream", "item"] as const) {
      const done: string[] = [];
      const state = { open: true, armed: route === "item" };
      const taker = noting(route, done, state);
      const front = (): ReturnType<typeof frontOf> => (route === "stream" ? frontOf("stream", taker, null) : frontOf("item", null, taker));
      for (const active of [BODY, BUTTON, { tagName: "P" }, null])
        for (const key of ["1", "2", "9", "y", "n", "e", "j", "k", "o", "r", "c", "p", "z", " ", "Enter"])
          expect(keyDown(active, pressOf(event(key)), front()), route + " " + key + " " + (active?.tagName ?? "null")).toBe(false);
      expect(done, route).toEqual([]);
      expect([keyDown(BUTTON, pressOf(event("Escape")), front()), keyDown(BUTTON, pressOf(event("Enter", { metaKey: true })), front()), done]).toEqual([
        true, true, [route + ":escape", route + ":send"]]);
      // With nothing over it, the same digit is the screen's.
      state.open = false;
      expect([keyDown(BUTTON, pressOf(event("1")), front()), done.at(-1)]).toEqual([true, route + ":choose"]);
    }
  });
});

// What the Fleet's list does with what a key came to (S11; section 8's
// Fleet row). What a key comes to is core's (fleetKeyEffect, held by
// test/core/side/keys.test.ts); here each effect goes to the hand of the
// thing the list already does, and the key is taken where that hand acted.
// The History (section 8's History row; W5's ruling F8). The root hands
// frontOf the History's list's taker beside the others, and on the
// History's route that list is in front under the key map's name for it, at
// every width: nothing of the page lies over it but its own question, under
// which only Escape reaches it. And what a key comes to there is core's
// (historyKeyEffect), each effect going to the hand of what the list
// already does (historyKey).
describe("what the History's list takes of its keys (section 8)", () => {
  const BODY = { tagName: "BODY" }, INPUT = { tagName: "INPUT" };
  const A = "qna:e1e2e3e4e5e6", B = "stq:nix-steward:nix-3";
  function noting(name: string, done: string[], state: { open?: boolean } = {}): KeyTaker {
    return takerOf({ covers: () => state.open === true }, { armed: () => false, act: (action) => {
      done.push(name + ":" + action.type);
      return true;
    } });
  }
  function noted(can: { search?: boolean } = {}): { done: string[]; hands: HistoryHands } {
    const done: string[] = [];
    return { done, hands: {
      select: (id) => void done.push("select:" + id), open: (id) => void done.push("open:" + id), undo: () => void done.push("undo"), cancel: () => void done.push("cancel"),
      leaveSearch: () => void done.push("leaveSearch"),
      search: () => {
        done.push("search");
        return can.search !== false;
      },
    } };
  }

  it("onTheHistorysRouteItsListIsInFrontUnderItsOwnNameAtEveryWidth", () => {
    const done: string[] = [];
    const list = noting("list", done), detail = noting("item", done), history = noting("history", done), asking = noting("history", done, { open: true });
    const sides: (SideTakers | undefined)[] = [undefined, ...(["one", "two", "three"] as const).map((layout) => ({ fleet: noting("fleet", done), top: null, screen: null, layout }))];
    for (const side of sides) {
      expect(frontOf("history", list, detail, side, { history })).toEqual({ screen: "history", taker: history });
      expect(frontOf("history", list, detail, side, { history: asking })).toEqual({ screen: "history", taker: asking });
      // Before the History's screen stands, and handed nothing of it, no screen takes a key on its route.
      expect(frontOf("history", list, detail, side, { history: null })).toBeNull();
      expect(frontOf("history", list, detail, side)).toBeNull();
      // On every other route the History's taker changes nothing.
      for (const route of ["stream", "item", "fleet", "health", "settings", "pair"])
        expect(frontOf(route, list, detail, side, { history: asking }), route).toEqual(frontOf(route, list, detail, side));
    }
    expect(done).toEqual([]);
  });

  it("theListenerHandsTheHistoryItsOwnKeysAndUnderItsQuestionEscapeAlone", () => {
    const done: string[] = [];
    const front = frontOf("history", null, null, undefined, { history: noting("history", done) });
    for (const key of ["j", "ArrowDown", "k", "ArrowUp", "Enter", "o", "z", "/", "Escape"]) expect(keyDown(BODY, pressOf(event(key)), front), key).toBe(true);
    expect(done).toEqual(["history:next", "history:next", "history:previous", "history:previous", "history:open", "history:open", "history:undo", "history:search", "history:escape"]);
    // No key of an item's answers, its Reply, its Chat or its Pane is made on the History, nor the inspector's.
    done.length = 0;
    for (const key of ["1", "y", "n", "r", "c", "p", "e", " ", "i"]) expect(keyDown(BODY, pressOf(event(key)), front), key).toBe(false);
    // With the focus in the search field a letter is the field's, and Escape reaches the screen.
    expect([keyDown(INPUT, pressOf(event("j")), front), keyDown(INPUT, pressOf(event("Escape")), front), done]).toEqual([false, true, ["history:escape"]]);
    // Under the question only Escape reaches the list.
    done.length = 0;
    const under = frontOf("history", null, null, undefined, { history: noting("history", done, { open: true }) });
    for (const key of ["j", "Enter", "z", "/"]) expect(keyDown(BODY, pressOf(event(key)), under), key).toBe(false);
    expect([keyDown(BODY, pressOf(event("Escape")), under), done]).toEqual([true, ["history:escape"]]);
  });

  it("eachEffectGoesToItsHandAndTheKeyIsTaken", () => {
    const effects: HistoryKeyEffect[] = [{ type: "select", id: A }, { type: "open", id: B }, { type: "undo" }, { type: "cancel" }, { type: "leaveSearch" }, { type: "search" }];
    const { done, hands } = noted();
    expect(effects.map((effect) => historyKey(effect, hands))).toEqual(effects.map(() => true));
    expect(done).toEqual(["select:" + A, "open:" + B, "undo", "cancel", "leaveSearch", "search"]);
  });

  // The History has no way back of its own (W5's fix wave, X15): no effect
  // of a key is one, its hands hold none, its screen is handed none, and the
  // root hands it none. What was built rewrote the History's entry to the
  // stream at Escape.
  it("theHistoryHasNoWayBackOfItsOwn", () => {
    const keysText = readText("src/ui/keys.ts"), core = readText("src/core/history/screen.ts");
    const hands = /export interface HistoryHands \{([^]*?)\n\}/.exec(keysText)![1]!;
    expect([...hands.matchAll(/^  (\w+): /gm)].map((match) => match[1])).toEqual(["select", "open", "undo", "cancel", "leaveSearch", "search"]);
    const effect = /export type HistoryKeyEffect = ([^]*?) \| null;/.exec(core)![1]!;
    expect([...effect.matchAll(/type: "(\w+)"/g)].map((match) => match[1])).toEqual(["select", "open", "undo", "cancel", "leaveSearch", "search"]);
    // A value that named one would be no effect the hands know: it is taken by none of them.
    const { done, hands: noting } = noted();
    expect([historyKey({ type: "back" } as unknown as HistoryKeyEffect, noting) === true, done]).toEqual([false, []]);
    expect(readText("src/ui/history/HistoryScreen.tsx")).not.toMatch(/onBack|\bback\b/);
    expect(readText("src/ui/App.tsx")).toContain("<HistoryScreen session={session} layout={layout.value} hidden={covered.value} now={now} timeZone={timeZone} push={push} keys={historyKeys} />");
  });

  it("aKeyThatComesToNothingAndASearchWithNoFieldAreNotTaken", () => {
    const { done, hands } = noted({ search: false });
    expect([historyKey(null, hands), historyKey({ type: "search" }, hands), done]).toEqual([false, false, ["search"]]);
  });

  // Through the real listener's step and core's effect: Escape typed in the
  // search field empties and leaves it; with the focus outside the field it
  // is not taken, no hand is asked and the press stays the browser's, as on
  // every other root; under the question it cancels and nothing else.
  it("escapeIsTheSearchFieldsAndElseTheBrowsersAndUnderTheQuestionItCancels", () => {
    const state = { asked: false, focus: INPUT };
    const { done, hands } = noted();
    const taker = takerOf({ covers: () => state.asked }, { armed: () => false, act: (action) => historyKey(historyKeyEffect(action, {
      holder: keyHolder("history", { type: "none" }, "two"), rows: [A, B], selected: A, asked: state.asked, searchFocused: state.focus === INPUT }), hands) });
    const front = frontOf("history", null, null, undefined, { history: taker });
    const escape = (): boolean => keyDown(state.focus, pressOf(event("Escape")), front);
    expect([escape(), done.splice(0)]).toEqual([true, ["leaveSearch"]]);
    state.focus = BODY;
    expect([escape(), done.splice(0)]).toEqual([false, []]);
    // With Shift held too, and from a row's own button, which has the focus after J.
    expect([keyDown(BODY, pressOf(event("Escape", { shiftKey: true })), front), keyDown({ tagName: "BUTTON" }, pressOf(event("Escape")), front), done.splice(0)]).toEqual([false, false, []]);
    state.asked = true;
    expect([escape(), done.splice(0)]).toEqual([true, ["cancel"]]);
    // The send key confirms no undo: under the question it is nothing.
    expect([keyDown(BODY, pressOf(event("Enter", { metaKey: true })), front), done]).toEqual([false, []]);
  });
});

describe("what the Fleet's list takes of its keys (S11)", () => {
  const ROW = { type: "session", id: "0a1b2c3d-1794000000" } as const, STEWARD = { type: "steward", name: "nix-steward" } as const;
  function noted(can: { chat?: boolean; pane?: boolean } = {}): { done: string[]; hands: FleetHands } {
    const done: string[] = [];
    return { done, hands: {
      select: (target) => void done.push("select:" + target.type), open: (target) => void done.push("open:" + target.type),
      chat: (of) => {
        done.push("chat:" + of.type);
        return can.chat !== false;
      },
      pane: (of) => {
        done.push("pane:" + of.type);
        return can.pane !== false;
      },
      back: () => void done.push("back"), undo: () => void done.push("undo"), search: (clear) => void done.push("search:" + String(clear)),
    } };
  }

  it("eachEffectGoesToItsHandAndTheKeyIsTakenWhereTheHandActed", () => {
    const effects: FleetKeyEffect[] = [{ type: "select", target: ROW }, { type: "open", target: STEWARD }, { type: "chat", of: ROW }, { type: "pane", of: ROW },
      { type: "back" }, { type: "undo" }];
    const { done, hands } = noted();
    expect(effects.map((effect) => fleetKey(effect, hands))).toEqual(effects.map(() => true));
    expect(done).toEqual(["select:session", "open:steward", "chat:session", "pane:session", "back", "undo"]);
  });

  it("aKeyThatComesToNothingAndAChatOrAPaneThatIsNotThereAreNotTaken", () => {
    const { done, hands } = noted({ chat: false, pane: false });
    expect(fleetKey(null, hands)).toBe(false);
    // A steward has no pane, and one with no session nobody to chat with: the hand says so, and the key is the browser's.
    expect([fleetKey({ type: "chat", of: STEWARD }, hands), fleetKey({ type: "pane", of: STEWARD }, hands)]).toEqual([false, false]);
    // The inspector is not offered beside the Fleet, whose detail already shows the session: its key is never taken there, and no hand is asked.
    expect(fleetKey({ type: "inspector" }, hands)).toBe(false);
    expect(done).toEqual(["chat:steward", "pane:steward"]);
  });

  // X9 of W4's fix wave (m10, m21, m30): Escape in the search field goes to
  // the field's own hand, with whether it clears the words or leaves the
  // field, and the key is taken either way, so that the browser's own
  // clearing of a search field is not relied on and no engine differs.
  it("escapeInTheSearchFieldGoesToTheSearchsHandAndIsTaken", () => {
    const { done, hands } = noted();
    expect([fleetKey({ type: "search", clear: true }, hands), fleetKey({ type: "search", clear: false }, hands), done]).toEqual([true, true, ["search:true", "search:false"]]);
  });

  // The review's own measure, through the real listener's step: an INPUT has
  // the focus, the Fleet's list is in front beside a session's detail, and
  // the list's taker is core's effect over the list's hands. Escape reaches
  // that taker, since a focused field lets it through the key map, and the
  // way back is not taken while the field has the focus: the first clears
  // the words, the second leaves the field, and the third, made with the
  // focus on the page, goes back.
  it("escapeTypedInTheSearchBesideADetailNeverGoesBack", () => {
    const INPUT = { tagName: "INPUT" }, BODY = { tagName: "BODY" }, SESSION: DetailTop = { type: "session", id: ROW.id };
    const { done, hands } = noted();
    const field = { focused: true, query: "nix" };
    const fleet = takerOf({ covers: () => false }, { armed: () => false, act: (action) => fleetKey(fleetKeyEffect(action, {
      holder: keyHolder("fleet", SESSION, "three"), top: SESSION, rows: [ROW], selected: ROW, pushed: true, seen: () => true, search: fleetSearch(field.focused, field.query),
    }), { ...hands, search: (clear) => {
      hands.search(clear);
      if (clear) field.query = "";
      else field.focused = false;
    } }) });
    const front = (): ReturnType<typeof frontOf> => frontOf("fleet", null, null, { fleet, top: takerOf({ covers: () => false }, { armed: () => false, act: () => {
      done.push("the detail's own taker");
      return true;
    } }), screen: { type: "session", id: ROW.id }, layout: "three" });
    const escape = (): boolean => keyDown(field.focused ? INPUT : BODY, pressOf(event("Escape")), front());
    expect([escape(), field, done.splice(0)]).toEqual([true, { focused: true, query: "" }, ["search:true"]]);
    expect([escape(), field, done.splice(0)]).toEqual([true, { focused: false, query: "" }, ["search:false"]]);
    expect([escape(), done.splice(0)]).toEqual([true, ["back"]]);
    // A letter typed in the field is the field's, as it was: no key of the list is made of it.
    field.focused = true;
    expect([keyDown(INPUT, pressOf(event("c")), front()), keyDown(INPUT, pressOf(event("j")), front()), done]).toEqual([false, false, []]);
    // With no detail beside the list the field's two Escapes are the same, and a third is the browser's.
    const alone = noted(), bare = { focused: true, query: "nix" };
    const list = takerOf({ covers: () => false }, { armed: () => false, act: (action) => fleetKey(fleetKeyEffect(action, {
      holder: keyHolder("fleet", { type: "none" }, "three"), top: { type: "none" }, rows: [ROW], selected: null, pushed: false, seen: () => true, search: fleetSearch(bare.focused, bare.query),
    }), { ...alone.hands, search: (clear) => {
      alone.hands.search(clear);
      if (clear) bare.query = "";
      else bare.focused = false;
    } }) });
    const onList = (): boolean => keyDown(bare.focused ? INPUT : BODY, pressOf(event("Escape")), frontOf("fleet", null, null, { fleet: list, top: null, screen: null, layout: "three" }));
    expect([onList(), onList(), onList(), alone.done]).toEqual([true, true, false, ["search:true", "search:false"]]);
  });
});

// What a side screen takes of its keys (S11; the fleet plan's ruling E12):
// C and P, where it has a session to chat with or a pane; Z; and Escape,
// which shuts a sheet of its own first and only then goes back. J, K, Return
// and O are the list's beside it, and it answers nothing.
describe("what a side screen takes of its keys (S11)", () => {
  function noted(can: { chat?: boolean; pane?: boolean; sheet?: boolean } = {}): { done: string[]; hands: SideHands } {
    const done: string[] = [];
    const asked = (word: string, answer: boolean) => (): boolean => {
      done.push(word);
      return answer;
    };
    return { done, hands: { chat: asked("chat", can.chat !== false), pane: asked("pane", can.pane !== false), shut: asked("shut", can.sheet === true),
      back: () => void done.push("back"), undo: () => void done.push("undo") } };
  }
  const EVERY: KeyAction[] = [{ type: "choose", index: 0 }, { type: "yes" }, { type: "no" }, { type: "confirm" }, { type: "next" }, { type: "previous" }, { type: "reply" },
    { type: "markReadOrDone" }, { type: "pageDown" }, { type: "pageUp" }, { type: "send" }, { type: "sendAndNext" }, { type: "open" }, { type: "inspector" }];

  it("cAndPGoToTheirHandsZUndoesAndNoOtherKeyIsTaken", () => {
    const { done, hands } = noted();
    expect([sideKey({ type: "chat" }, hands), sideKey({ type: "pane" }, hands), sideKey({ type: "undo" }, hands), done]).toEqual([true, true, true, ["chat", "pane", "undo"]]);
    const none = noted({ chat: false, pane: false });
    expect([sideKey({ type: "chat" }, none.hands), sideKey({ type: "pane" }, none.hands), none.done]).toEqual([false, false, ["chat", "pane"]]);
    const rest = noted();
    expect(EVERY.map((action) => sideKey(action, rest.hands))).toEqual(EVERY.map(() => false));
    expect(rest.done).toEqual([]);
  });

  it("escapeShutsAnOpenSheetFirstAndElseGoesBack", () => {
    const open = noted({ sheet: true });
    expect([sideKey({ type: "escape" }, open.hands), open.done]).toEqual([true, ["shut"]]);
    const plain = noted();
    expect([sideKey({ type: "escape" }, plain.hands), plain.done]).toEqual([true, ["shut", "back"]]);
  });

  // A sheet's send key, Cmd-Return or Ctrl-Return (section 8), is the open
  // sheet's Send on a side screen that has a sheet, a detail's Reply over an
  // open item: taken where a sheet with a Send stands, and the browser's
  // where none does, and on a screen that has no sheet at all.
  it("aSheetsSendKeyIsTheScreensWhereASheetWithASendStands", () => {
    const sent: string[] = [];
    const withSheet = (stands: boolean): SideHands => ({ ...noted().hands, send: () => {
      sent.push("send");
      return stands;
    } });
    expect([sideKey({ type: "send" }, withSheet(true)), sideKey({ type: "send" }, withSheet(false)), sent]).toEqual([true, false, ["send", "send"]]);
    const none = noted();
    expect([sideKey({ type: "send" }, none.hands), none.done]).toEqual([false, []]);
    // Send and next is a chat's chord alone: no side screen takes it, and its sheet is asked nothing.
    expect([sideKey({ type: "sendAndNext" }, withSheet(true)), sent]).toEqual([false, ["send", "send"]]);
  });
});

// The strip's Undo (S6.6; the screens' review, N18): it goes to the item's
// screen whenever one stands, whose undo brings the pass back to the item of
// the write, though a menu or the filter of the list beside it is open and
// that list is then in front for the keys.
describe("the screen the strip's Undo goes to (S6.6)", () => {
  const taker = (name: string, done: string[], takes = true): KeyTaker => ({ sheetOpen: () => false, armed: () => false, act: (action) => {
    done.push(name + ":" + action.type);
    return takes;
  } });

  it("theStripsUndoGoesToTheItemsScreenWheneverOneStands", () => {
    const done: string[] = [];
    const item = taker("item", done), list = taker("list", done);
    // Beside an item, the list's menu or filter open: the list is in front for the keys, and the Undo is the item's screen's all the same.
    expect(undoTaker(item, list)).toBe(item);
    expect(undoTaker(item, item)).toBe(item);
    expect(undoTaker(item, null)).toBe(item);
    // With no item's screen, the screen in front; with neither, none, and the flow's own undo is the strip's.
    expect(undoTaker(null, list)).toBe(list);
    expect(undoTaker(null, null)).toBeNull();
    undoTaker(item, list)?.act({ type: "undo" });
    undoTaker(null, list)?.act({ type: "undo" });
    expect(done).toEqual(["item:undo", "list:undo"]);
  });
});

// What a screen decided in a line of its own, which only a reading of its
// text held (W7's Task 16): each is plain code now, which these cases run and
// the screen calls. Each holds the rule as its screen had it, and adds none.
describe("what the screens leave to plain code (W7, Task 16)", () => {
  // An item's screen hands its keys what its drawing knows: the state itemScreenKey judges by, the write of its own that is under way with it, and whether an
  // answer is armed, which it says only while it takes the keys of its row and the view names the armed option.
  it("theKeyHandedToTheItemScreenCarriesBusyAndArmed", () => {
    const STANDS = { model: true, covered: false, chat: false, busy: false, armedKey: null };
    expect(itemKeyState(STANDS)).toEqual({ model: true, covered: false, chat: false, busy: false, armed: false });
    // The write under way is carried as it stands, and so is each of the three that stand between the screen and its keys.
    expect(itemKeyState({ ...STANDS, busy: true })).toEqual({ model: true, covered: false, chat: false, busy: true, armed: false });
    expect(itemKeyState({ model: false, covered: true, chat: true, busy: true, armedKey: null })).toEqual({ model: false, covered: true, chat: true, busy: true, armed: false });
    // An answer is armed while the view names its option, a write under way or not.
    expect([itemKeyState({ ...STANDS, armedKey: "2" }).armed, itemKeyState({ ...STANDS, busy: true, armedKey: "2" }).armed]).toEqual([true, true]);
    // And none is, whatever the view names, while the screen takes no key of its row: before its model, under a pushed screen, and on a chat.
    for (const beneath of [{ model: false }, { covered: true }, { chat: true }]) {
      const state = itemKeyState({ ...STANDS, ...beneath, armedKey: "2" });
      expect([state.armed, takesItsKeys(state)], JSON.stringify(beneath)).toEqual([false, false]);
    }
    // What is handed is what itemScreenKey judges by: with a write under way a digit is taken and answers nothing, and without one it answers.
    const answered: string[] = [];
    const hands: ItemHands = { input: () => undefined, answer: (action) => void answered.push(action.type), skip: () => undefined, previous: () => undefined, press: () => false,
      markRead: () => void answered.push("markRead"), page: () => undefined, undo: () => undefined, shut: () => false, disarm: () => false, back: () => undefined, send: () => false };
    expect([itemScreenKey({ type: "choose", index: 0 }, itemKeyState({ ...STANDS, busy: true }), hands), answered]).toEqual([true, []]);
    expect([itemScreenKey({ type: "choose", index: 0 }, itemKeyState(STANDS), hands), answered]).toEqual([true, ["choose"]]);
  });

  // The controls of an item's screen that start a write wait while a write of the screen's own is under way, and while the view says they wait: drawn waiting
  // for the write, and as ready, `settling`, where the view's wait is all there is (John's word of 2026-12-02).
  it("theWaitDrawnIsBusyOrTheViews", () => {
    expect([waitDrawn(false, false), waitDrawn(true, false), waitDrawn(false, true), waitDrawn(true, true)]).toEqual([false, true, "settling", true]);
  });

  // The root counts the passes begun anew at the item the route names, and hands the item's screen that count and what the entry in front holds: each as
  // it stands, the entry the very value the root read, with nothing added and nothing left out.
  it("thePassCountedAndItsEntryAreHandedOnAsTheyStand", () => {
    const entry: HistoryState = { v: 1, item_id: "qna:2b3b5c56de32", session_id: "0a1b2c3d-1794000000", view: "pane" };
    const handed = passCounted(3, entry);
    expect(handed).toEqual({ pass: 3, state: { v: 1, item_id: "qna:2b3b5c56de32", session_id: "0a1b2c3d-1794000000", view: "pane" } });
    expect(handed.state).toBe(entry);
    const first = passCounted(0, { v: 1 });
    expect([first.pass, first.state]).toEqual([0, { v: 1 }]);
  });

  // Escape on the stream closes what is in front first: a sheet, then a row's menu, then the filter's panel, then Select; with none of them it is not the
  // stream's, and goes back to what lies behind. One of the first three stands at a time (stream/over.ts); the order holds whatever is said to stand.
  it("escapeClosesWhatIsInFrontFirstOnTheStream", () => {
    expect(escapeOrder({ sheet: true, menu: true, panel: true, select: true })).toBe("sheet");
    expect(escapeOrder({ sheet: false, menu: true, panel: true, select: true })).toBe("menu");
    expect(escapeOrder({ sheet: false, menu: false, panel: true, select: true })).toBe("panel");
    expect(escapeOrder({ sheet: false, menu: false, panel: false, select: true })).toBe("select");
    expect(escapeOrder({ sheet: false, menu: false, panel: false, select: false })).toBe("back");
    // Each alone is closed, Select standing or not.
    for (const select of [true, false]) {
      expect(escapeOrder({ sheet: true, menu: false, panel: false, select })).toBe("sheet");
      expect(escapeOrder({ sheet: false, menu: true, panel: false, select })).toBe("menu");
      expect(escapeOrder({ sheet: false, menu: false, panel: true, select })).toBe("panel");
    }
  });

  // Select's write names the picks in the list's order, whatever order they were picked in, and none whose row is no longer drawn.
  it("thePicksAreSentInTheListsOrderAndOnlyForRowsDrawn", () => {
    const rows = ["page:a", "page:b", "page:c", "page:d"];
    expect(pickedIds(new Set(["page:d", "page:a", "page:c"]), rows)).toEqual(["page:a", "page:c", "page:d"]);
    expect(pickedIds(new Set(["page:c", "page:gone", "page:b"]), rows)).toEqual(["page:b", "page:c"]);
    expect([pickedIds(new Set(), rows), pickedIds(new Set(["page:a"]), []), pickedIds(new Set(["page:gone"]), rows)]).toEqual([[], [], []]);
    // The rows are not changed, and a row is named once.
    expect(rows).toEqual(["page:a", "page:b", "page:c", "page:d"]);
  });

  // The fleet review's parked item (W4): the inspector named the stream's selected row's session for a drawing after an item opened, since the item's screen
  // says what it shows in an effect. What is in front is known in the drawing that opens the item: the item the entry in front names, until the item's
  // screen has said what it shows; from then what that screen says, since its pass moves on from the entry's item and ends, which no drawing of the root
  // can know. It names the item alone: the session a screen pushed over the item is of had no reader, and is read off the entry where it is wanted (the fix
  // wave's Task 54, on the coordinator's ruling of 2026-11-24).
  it("whatIsInFrontIsKnownInTheDrawingThatOpensIt", () => {
    const POLL = "qna:2b3b5c56de32", NEXT = "qna:9f3c0d1e2a4b", ARES = "0a1b2c3d-1794000000";
    const item: Route = { name: "item", tag: "0123456789abcdef" };
    // The drawing that opens the item, by its row: the screen has said nothing yet, and the entry names the item.
    expect(inFrontOf(item, { v: 1, item_id: POLL }, null)).toStrictEqual({ itemId: POLL });
    // Once the screen says what it shows, that is in front: the same item, the one its pass moved on to, or none once the pass has ended.
    expect(inFrontOf(item, { v: 1, item_id: POLL }, { id: POLL })).toStrictEqual({ itemId: POLL });
    expect(inFrontOf(item, { v: 1, item_id: POLL }, { id: NEXT })).toStrictEqual({ itemId: NEXT });
    expect(inFrontOf(item, { v: 1, item_id: POLL }, { id: null })).toStrictEqual({ itemId: null });
    // An item opened by its link has an entry that names none: nothing is known until its screen says.
    expect(inFrontOf(item, { v: 1 }, null)).toStrictEqual({ itemId: null });
    expect(inFrontOf(item, { v: 1 }, { id: POLL })).toStrictEqual({ itemId: POLL });
    // A pane or a session's detail pushed over the item: the item is the one under it, and the session the entry names is none of this.
    expect(inFrontOf(item, { v: 1, item_id: POLL, session_id: ARES, view: "pane" }, null)).toStrictEqual({ itemId: POLL });
    expect(inFrontOf(item, { v: 1, item_id: POLL, session_id: ARES, view: "session" }, { id: NEXT })).toStrictEqual({ itemId: NEXT });
    // On every other route no item is in front, whatever an entry holds and whatever a screen that is going said last.
    for (const name of ["stream", "history", "fleet", "health", "settings"] as const)
      expect(inFrontOf({ name }, { v: 1, item_id: POLL, session_id: ARES, view: "pane" }, { id: NEXT }), name).toStrictEqual({ itemId: null });
    // That screen says what it shows a drawing late, so the root keeps it with the route's tag and the count of passes it was said under, and takes it only for
    // the item's screen as it stands: what was said under another tag, under another pass at this tag, or on a route that is no item's is passed over.
    const said = { id: NEXT, under: { tag: item.tag, pass: 2 } };
    expect(saidUnder(said, item.tag, 2)).toBe(said);
    expect([saidUnder(said, "fedcba9876543210", 2), saidUnder(said, item.tag, 3), saidUnder(said, item.tag, 1), saidUnder(said, null, 2), saidUnder(null, item.tag, 2)])
      .toEqual([null, null, null, null, null]);
    // So the drawing that opens another item while one stood names the item its entry names, and not for a drawing the one the screen before it showed;
    const other: Route = { name: "item", tag: "fedcba9876543210" };
    expect(inFrontOf(other, { v: 1, item_id: POLL }, saidUnder(said, other.tag, 2))).toStrictEqual({ itemId: POLL });
    // and so does the drawing that begins a new pass at the route's item, whose screen had moved on to another.
    expect(inFrontOf(item, { v: 1, item_id: POLL }, saidUnder(said, item.tag, 3))).toStrictEqual({ itemId: POLL });
    expect(inFrontOf(item, { v: 1, item_id: POLL }, saidUnder(said, item.tag, 2))).toStrictEqual({ itemId: NEXT });
  });

  // The whole-branch review's C11 (the fix wave's Task 54; P9, C11.7's title rule). The title read the raw word of the item's screen, which for the one
  // drawing that opens another item is still what the screen before said: a Positron item opened from its row beside a personal one, from 700, was titled
  // with the count for that drawing. The title's judgement takes the inspector's rule: what was said under the pass in front (saidUnder), and until that
  // screen has said, what the stream's rows say of the item the path names (positronInFront of core/app/routes.ts, held by routes.test.ts).
  it("theTitleReadsNothingThatTheScreenOfAnEarlierPassSaid", () => {
    const X: Route = { name: "item", tag: "fedcba9876543210" }, P: Route = { name: "item", tag: "0123456789abcdef" };
    const rows = [{ tag: X.tag, positron: false }, { tag: P.tag, positron: true }];
    // The personal item X is in front, on the first pass, and its screen has said so.
    const saidOfX = { id: "qna:2b3b5c56de32", tag: X.tag, positron: false, under: { tag: X.tag, pass: 1 } };
    expect(positronInFront(X, saidUnder(saidOfX, X.tag, 1), rows, saidOfX)).toBe(false);
    // John clicks the Positron item's row: a new pass at P, of which no screen has said anything yet. What X's screen said is not read, and the rows answer.
    expect(saidUnder(saidOfX, P.tag, 2)).toBeNull();
    expect(positronInFront(P, saidUnder(saidOfX, P.tag, 2), rows, saidOfX)).toBe(true);
    // Read raw, as the title read it, the earlier screen's word hid the row's: the count for one drawing.
    expect(positronInFront(P, saidOfX, rows, saidOfX)).toBe(false);
    // A new pass at the very path shown, as a row pressed where the pass had moved on begins: the earlier pass's word is not read there either.
    const movedOn = { id: "qna:2b3b5c56de32", tag: X.tag, positron: false, under: { tag: P.tag, pass: 2 } };
    expect(positronInFront(P, saidUnder(movedOn, P.tag, 3), rows, movedOn)).toBe(true);
    // The pass's own move, from X on to P by Next: the same pass, and what the screen says of P is the judgement, before the entry's path has followed. That the
    // screen says it in the very drawing that moves the pass is the next test's.
    const saidOfP = { id: "ask:0a1b2c3d", tag: P.tag, positron: true, under: { tag: X.tag, pass: 1 } };
    expect(positronInFront(X, saidUnder(saidOfP, X.tag, 1), rows, saidOfP)).toBe(true);
    // The root asks it so, of the pass in front, beside what the screen stands at (the test after the next), and writes the rule out nowhere.
    const shell = readText("src/ui/App.tsx");
    expect(shell).toContain("const itemIsPositron = session !== null && positronInFront(route.value, saidUnder(inFront.value, beganTag, passCount), session.stream.rows, inFront.value);");
    expect(shell).not.toMatch(/inFront\.value\?\.positron/);
  });

  // The second half of C11 (the fix wave's Task 54, its first fix round; P9, C11.7's title rule). A move of the pass from a personal item X to a Positron
  // item P, by Next, J or K or by an answer, begins no new pass: until the item's screen has said that it shows P, the word the root holds under the pass in
  // front is X's, and the rows are not asked. That screen said what it shows in an effect, after the browser had painted P, and the root wrote the title in an
  // effect of its own, a paint later still: the tab read `Inbox (n)` beside a Positron item for those drawings. Both are done as the drawing is committed now,
  // before the browser paints it: the item's screen tells the root in the drawing that moves the pass, the root draws again in the same turn, and that drawing
  // writes the title. A browser holds it (e2e/stream.spec.ts, positronItemIsTheTitleAsThePassMovesToAPositronItem); here the judgement and the two wirings.
  it("theTitleKnowsOfAPositronItemInTheDrawingThatMovesThePassToIt", () => {
    const X: Route = { name: "item", tag: "fedcba9876543210" }, P: Route = { name: "item", tag: "0123456789abcdef" };
    const rows = [{ tag: X.tag, positron: false }, { tag: P.tag, positron: true }];
    // The pass began at X and is at X: the screen has said so. It moves on to P, and until the screen says P the judgement is the one of X's word: the rows
    // are asked of nothing while a word stands under this pass, and the path is X's still.
    const saidOfX = { id: "qna:2b3b5c56de32", tag: X.tag, positron: false, under: { tag: X.tag, pass: 1 } };
    expect(saidUnder(saidOfX, X.tag, 1)).toBe(saidOfX);
    expect(positronInFront(X, saidUnder(saidOfX, X.tag, 1), rows, saidOfX)).toBe(false);
    // Once it has said P, under the same tag and the same count, the item on screen is a Positron item, whatever the rows say of the path's item.
    const saidOfP = { id: "ask:0a1b2c3d", tag: P.tag, positron: true, under: { tag: X.tag, pass: 1 } };
    expect(positronInFront(X, saidUnder(saidOfP, X.tag, 1), rows, saidOfP)).toBe(true);
    // So the screen says what it shows as its drawing is committed, in a layout effect and in no effect after the paint: the first call of its telling stands
    // in one (the second is the screen's going, at its unmount).
    const itemScreen = readText("src/ui/item/ItemScreen.tsx"), calls = drawnInOrder(itemScreen, "ItemScreen");
    expect(calls.filter((name) => name === "page.current.onShows")).toHaveLength(2);
    expect(calls[calls.indexOf("page.current.onShows") - 1]).toBe("useLayoutEffect");
    expect(itemScreen).toContain("  useLayoutEffect(() => {\n"
      + "    page.current.onShows(current === null ? null : { id: shownId, tag: shownId === null ? null : session.stored(shownId)?.tag ?? null, positron });\n"
      + "  }, [current, shownId, positron, session]);\n"
      + "  useEffect(() => () => page.current.onShows(null), []);");
    // And the root writes the title as its own drawing is committed, in the one place that writes it.
    const shell = readText("src/ui/App.tsx");
    expect(shell).toContain("  useLayoutEffect(() => {\n    document.title = title;\n  }, [title]);");
    expect(shell.match(/document\.title = /g)).toHaveLength(1);
    // And the tab's icon, which carries the title's count (J228), with it: in a layout effect of its own, the second of the root's, and in
    // no effect after the paint (audit-60, F2; CC-217: told after the paint, the icon stood a frame behind the title where a count led its row for
    // one drawing that was never painted).
    expect(shell).toContain("  useLayoutEffect(() => {\n    icon.set(iconCount);\n  }, [icon, iconCount]);");
    expect(shell.match(/icon\.set\(/g)).toHaveLength(1);
    // And the app badge, the Dock's or a home screen's, which is given the icon's own number (J250; CC-224), in the third and last: the one place
    // the root tells the app its title's number (`titleCarries`), so that the badge and the title cannot differ, and no number of hera's is
    // given in its place. It is told again each time hera's counts are heard, which puts right a badge a push left at another number (held in
    // a browser by theTitleTheBadgeAndTheCountsAgree of e2e/look.spec.ts). That a change of the engine sets no badge of its own is
    // test/core/app/sessionApp.test.ts's.
    expect(shell).toContain("  useLayoutEffect(() => {\n    app.titleCarries(iconCount);\n  }, [app, iconCount, counts]);");
    expect(shell.match(/titleCarries\(/g)).toHaveLength(1);
    expect(shell.match(/useLayoutEffect\(/g)).toHaveLength(3);
  });

  // The other direction, which the mend above opened (the fix wave's Task 54, its second fix round; P9, C11.7's title rule). The item's screen is not made
  // anew for a new pass: it keeps the model of the pass before until the effect that makes the next one has cleaned up, after the drawing that begins the pass
  // has been painted. So a personal item X opened over a Positron item P, from its row, by a card or by the browser's Back, is drawn once with P's screen
  // still in the detail. The root's judgement for that drawing was the rows' alone, that X is personal, and since the title is written as the drawing is
  // committed the tab read `Inbox (n)` beside P for that frame. The judgement is handed what the screen stands at as well, its last word read raw, and holds
  // `Positron item` while that is a Positron item: the screen says null, or the item it came to, in the very drawing that lets P go, and the root draws again
  // in the same turn. A browser holds it (e2e/stream.spec.ts, positronItemIsTheTitleAsAPersonalItemOpensOverAPositronItem); here the judgement and the wiring.
  it("theTitleHoldsPositronItemUntilTheScreenLetsGoOfThePositronItemOfTheEarlierPass", () => {
    const X: Route = { name: "item", tag: "fedcba9876543210" }, P: Route = { name: "item", tag: "0123456789abcdef" };
    const rows = [{ tag: X.tag, positron: false }, { tag: P.tag, positron: true }];
    // P is in front on the first pass, and its screen has said so.
    const saidOfP = { id: "ask:0a1b2c3d", tag: P.tag, positron: true, under: { tag: P.tag, pass: 1 } };
    expect(positronInFront(P, saidUnder(saidOfP, P.tag, 1), rows, saidOfP)).toBe(true);
    // John clicks X's row: a new pass at X, of which nothing is said yet, and the rows say X is personal. The screen shows P still, and the title holds.
    expect(saidUnder(saidOfP, X.tag, 2)).toBeNull();
    expect(positronInFront(X, saidUnder(saidOfP, X.tag, 2), rows, saidOfP)).toBe(true);
    // Judged without what the screen stands at, as it was, the count showed for that drawing.
    expect(positronInFront(X, saidUnder(saidOfP, X.tag, 2), rows, null)).toBe(false);
    // The screen lets P go, and says that it shows nothing: the rows answer for X. Then it says X, under the new pass.
    expect(positronInFront(X, null, rows, null)).toBe(false);
    const saidOfX = { id: "qna:2b3b5c56de32", tag: X.tag, positron: false, under: { tag: X.tag, pass: 2 } };
    expect(positronInFront(X, saidUnder(saidOfX, X.tag, 2), rows, saidOfX)).toBe(false);
    // A new pass at P's own path, as its row pressed where the pass had moved on to another Positron item begins: held, and then the rows say P.
    const movedOn = { id: "ask:99aa88bb", tag: "00112233445566ff", positron: true, under: { tag: P.tag, pass: 2 } };
    expect([positronInFront(P, saidUnder(movedOn, P.tag, 3), rows, movedOn), positronInFront(P, null, rows, null)]).toEqual([true, true]);
    // The root hands in what the screen stands at raw, the signal's own value, beside what was said under the pass in front: the one reading of the
    // judgement, and no reading of the word's `positron` written out in the shell.
    const shell = readText("src/ui/App.tsx");
    expect(shell).toContain("const itemIsPositron = session !== null && positronInFront(route.value, saidUnder(inFront.value, beganTag, passCount), session.stream.rows, inFront.value);");
    expect(shell.match(/positronInFront\(/g)).toHaveLength(1);
    expect(shell).not.toMatch(/inFront\.value\?\.positron/);
    // What the screen stands at is exact for each drawing of its own: it is said in the layout effect of every drawing whose model, item or Positron mark
    // changed, and the screen's going is said at its unmount (the test before this one holds both whole).
    expect(readText("src/ui/item/ItemScreen.tsx")).toContain("  }, [current, shownId, positron, session]);\n  useEffect(() => () => page.current.onShows(null), []);");
  });
});

describe("what the stream's items offer a filter (S5.5)", () => {
  const SAMPLES = [item("c17-poll"), item("d3-permission"), item("clio-menu"), item("notice-stall"), item("clio-notice")];

  it("theChoicesAreTheItemsOwnEachOnceAndInOrder", () => {
    const choices = filterChoices(SAMPLES);
    expect(choices.kinds).toEqual(["poll", "yesno", "notice"]);
    expect(choices.hosts).toEqual(["andoria-08", "clio", "hera"]);
    expect(choices).toEqual({ kinds: ["poll", "yesno", "notice"], hosts: ["andoria-08", "clio", "hera"], groups: ["conductor", "my-sessions"] });
    expect(filterChoices([])).toEqual({ kinds: [], hosts: [], groups: [] });
  });

  it("theKnownKindsComeFirstInTheirOrderAndTheOthersSorted", () => {
    const poll = item("c17-poll");
    const asked = (kind: string, asker: Partial<Item["asker"]>): Item => ({ ...poll, kind, asker: { ...poll.asker, ...asker } });
    const choices = filterChoices([
      asked("survey", { host: "vulcan", group: null }),
      asked("notice", { host: "hera", group: "zeta" }),
      asked("chat", { host: "hera", group: "alpha" }),
      asked("audit", { host: "clio", group: "alpha" }),
      asked("yesno", { host: "clio" }),
      asked("poll", { host: "hera" }),
    ]);
    expect(choices).toEqual({ kinds: ["poll", "yesno", "chat", "notice", "audit", "survey"], hosts: ["clio", "hera", "vulcan"], groups: ["alpha", "my-sessions", "zeta"] });
  });

  // CC-210. A session's question that lists no option is offered as `ask`, after `poll`, and is no poll: a stream
  // whose one poll it is offers no `poll`. A Positron one, held without its options, is the poll it is tagged until
  // the copy with its text is handed over (`whole`), and no item is asked for anything here.
  it("anAskIsAChoiceOfItsOwnAfterPoll", () => {
    const poll = item("c17-poll");
    const asks: Item = { ...poll, id: "page:" + "5".repeat(32), options: [] };
    expect(filterChoices([item("d3-permission"), asks, poll, item("notice-stall")]).kinds).toEqual(["poll", "ask", "yesno", "notice"]);
    expect(filterChoices([asks, item("notice-stall")]).kinds).toEqual(["ask", "notice"]);
    expect(filterChoices([{ ...asks, kind: "yesno" }]).kinds).toEqual(["ask"]);
    const withheld: Item = { ...asks, positron: true, withheld: true, options: null };
    expect(filterChoices([withheld]).kinds).toEqual(["poll"]);
    expect(filterChoices([withheld], (one) => (one.id === asks.id ? { ...asks, positron: true } : one)).kinds).toEqual(["ask"]);
    // The hosts and the groups are the items' own, as held.
    expect(filterChoices([withheld], () => ({ ...asks, asker: { ...asks.asker, host: "vulcan", group: "zeta" } }))).toEqual({ kinds: ["ask"], hosts: [poll.asker.host], groups: [poll.asker.group] });
  });
});

// The keys that work on every screen (section 8; S11; W5's rulings F8 and
// F13). The page itself takes six actions, whatever screen is in front: the
// palette, the key map, search and the three lists. Its one listener reads
// every press through one reader, which holds `G` then a letter; under the
// key map's sheet or the palette only Escape, and the palette's own arrows,
// reach the page, and nothing reaches the screen behind; and under a modal
// dialog that no taker speaks for every key is that dialog's.
describe("the keys that work on every screen (section 8; ruling F8)", () => {
  const BODY = { tagName: "BODY" }, BUTTON = { tagName: "BUTTON" }, INPUT = { tagName: "INPUT" };
  const SCREENS = ["stream", "item", "chat", "fleet", "history", "health", "settings"] as const;

  // A screen's taker that notes what it is handed; `state` says whether a sheet of its own is open over it.
  function noting(name: string, done: string[], state: { open?: boolean } = {}): KeyTaker {
    return takerOf({ covers: () => state.open === true }, { armed: () => false, act: (action) => {
      done.push(name + ":" + action.type);
      return true;
    } });
  }

  // The page's hands, each noting what it was handed.
  function handsOf(done: string[]): AppHands {
    return { open: (sheet) => void done.push("open:" + sheet), show: (root, focus) => void done.push("show:" + root + (focus === null ? "" : ">" + focus)),
      focus: (field) => void done.push("focus:" + field) };
  }

  // What the listener is handed of the page: a reader over a clock the test
  // moves, the record of what stands over the app, the palette's taker, and
  // the page's hands; `done` notes what each was asked, in order.
  function pageOf(route: string = "stream") {
    const done: string[] = [], clock = { t: 1_000 };
    const over = new AppOver<string, string>(new Cell(0));
    const page: PageKeys = { reader: new KeyReader(() => clock.t), over, palette: { move: (down) => void done.push(down ? "down" : "up") }, modal: false, route, hands: handsOf(done) };
    const front = (screen: KeyFronted["screen"], state: { open?: boolean } = {}): KeyFronted => ({ screen, taker: noting(screen, done, state) });
    return { done, clock, over, page, front };
  }

  // W7's Task 25 (X15: Escape does nothing on the History's, Health's and
  // Settings' roots). Whether Back goes somewhere from where the page
  // stands, which the palette lists Back by: from an item's route always,
  // and from a screen pushed over another; from a root, nowhere. It is held
  // to the takers themselves, each asked what it does with Escape.
  it("backGoesSomewhereFromAnItemsRouteAndFromAScreenPushedOverAnother", () => {
    const pushed: HistoryState[] = [{ v: 1, session_id: "0a1b2c3d-1794000000", view: "pane" }, { v: 1, session_id: "0a1b2c3d-1794000000", view: "session" }, { v: 1, steward: "nix-steward" },
      { v: 1, topic: "nix-config" }, { v: 1, view: "review" }];
    const roots: HistoryState[] = [{ v: 1 }, { v: 1, scroll: 120 }, { v: 1, session_id: "0a1b2c3d-1794000000" }];
    for (const route of ["stream", "history", "fleet", "health", "settings"]) {
      for (const state of roots) expect(backGoes(route, state), route + JSON.stringify(state)).toBe(false);
      for (const state of pushed) expect(backGoes(route, state), route + JSON.stringify(state)).toBe(true);
    }
    for (const state of [...roots, ...pushed, { v: 1, item_id: "qna:2b3b5c56de32" } as HistoryState]) expect(backGoes("item", state), JSON.stringify(state)).toBe(true);
    // The takers: a root's does nothing with Escape, and each screen that stands on an item's route or was pushed goes back.
    const went: string[] = [];
    const back = (name: string) => (): void => void went.push(name);
    expect(rootTaker(() => undefined).act({ type: "escape" })).toBe(false);
    expect(escapeOrder({ sheet: false, menu: false, panel: false, select: false })).toBe("back");
    expect(historyKeyEffect({ type: "escape" }, { holder: keyHolder("history", { type: "none" }, "three"), rows: [], selected: null, asked: false, searchFocused: false }))
      .toBeNull();
    const fleet = (isPushed: boolean): FleetKeyEffect => fleetKeyEffect({ type: "escape" }, { holder: keyHolder("fleet", { type: "none" }, "three"), top: { type: "none" }, rows: [],
      selected: null, pushed: isPushed, seen: () => true, search: null });
    expect([fleet(false), fleet(true)]).toEqual([null, { type: "back" }]);
    expect(reviewTaker(() => undefined, back("review")).act({ type: "escape" })).toBe(true);
    expect(sideKey({ type: "escape" }, { chat: () => false, pane: () => false, back: back("side"), undo: () => undefined, shut: () => false })).toBe(true);
    expect(went).toEqual(["review", "side"]);
  });

  it("healthAndSettingsAreInFrontOnTheirRoutesEachUnderItsOwnName", () => {
    const done: string[] = [];
    const list = noting("list", done), detail = noting("item", done), history = noting("history", done), health = noting("health", done), settings = noting("settings", done);
    const sides: (SideTakers | undefined)[] = [undefined, ...(["one", "two", "three"] as const).map((layout) => ({ fleet: noting("fleet", done), top: null, screen: null, layout }))];
    for (const side of sides) {
      expect(frontOf("health", list, detail, side, { history, health, settings })).toEqual({ screen: "health", taker: health });
      expect(frontOf("settings", list, detail, side, { history, health, settings })).toEqual({ screen: "settings", taker: settings });
      // Handed none of them, neither route has a screen that takes a key, as before.
      expect([frontOf("health", list, detail, side, { history }), frontOf("settings", list, detail, side, { history, health: null, settings: null })]).toEqual([null, null]);
      // On every other route the two change nothing.
      for (const route of ["stream", "item", "fleet", "history", "pair"])
        expect(frontOf(route, list, detail, side, { history, health, settings }), route).toEqual(frontOf(route, list, detail, side, { history }));
    }
    expect(done).toEqual([]);
  });

  // Health and Settings have no key of their own but Z, which undoes (the key map's two columns for them): their taker takes that and nothing else, and says of no sheet that it is open.
  it("aRootWithNoKeysOfItsOwnTakesZAlone", () => {
    let undone = 0;
    const taker = rootTaker(() => void (undone += 1));
    expect([taker.sheetOpen(), taker.armed()]).toEqual([false, false]);
    expect([taker.act({ type: "undo" }), undone]).toEqual([true, 1]);
    const others: KeyAction[] = [{ type: "escape" }, { type: "next" }, { type: "open" }, { type: "send" }, { type: "inspector" }, { type: "search" }, { type: "choose", index: 0 }];
    for (const action of others) expect(taker.act(action), action.type).toBe(false);
    expect(undone).toBe(1);
    // Through the listener: Z is taken on both routes, and Escape is the browser's.
    for (const route of ["health", "settings"] as const) {
      const front = frontOf(route, null, null, undefined, { history: null, health: taker, settings: taker });
      expect([keyDown(BODY, pressOf(event("z")), front), keyDown(BODY, pressOf(event("Escape")), front), keyDown(BODY, pressOf(event("j")), front)], route).toEqual([true, false, false]);
    }
    expect(undone).toBe(3);
  });

  // The router review is pushed over Health and has a Back, so Escape goes
  // back from it, as from every other pushed screen (section 8; W5's fix
  // wave, X15), and Z is the strip's Undo. It takes no other action, says
  // of no sheet that it is open and of no answer that it is armed.
  it("theReviewTakesEscapeAsBackAndZAsUndo", () => {
    const done: string[] = [];
    const taker = reviewTaker(() => void done.push("undo"), () => void done.push("back"));
    expect([taker.sheetOpen(), taker.armed(), taker.chat, taker.listFocused]).toEqual([false, false, undefined, undefined]);
    expect([taker.act({ type: "escape" }), taker.act({ type: "undo" }), done.splice(0)]).toEqual([true, true, ["back", "undo"]]);
    const others: KeyAction[] = [{ type: "next" }, { type: "previous" }, { type: "open" }, { type: "send" }, { type: "sendAndNext" }, { type: "confirm" }, { type: "yes" }, { type: "no" },
      { type: "reply" }, { type: "chat" }, { type: "pane" }, { type: "markReadOrDone" }, { type: "pageDown" }, { type: "pageUp" }, { type: "inspector" }, { type: "search" },
      { type: "palette" }, { type: "keyMap" }, { type: "showInbox" }, { type: "choose", index: 0 }];
    for (const action of others) expect(taker.act(action), action.type).toBe(false);
    expect(done).toEqual([]);
    // Through the listener, on Health's route: Escape, with Shift or without it, and Z are kept from the browser; J and Return are not.
    const front = frontOf("health", null, null, undefined, { history: null, health: rootTaker(() => void done.push("health:undo")), review: taker });
    expect([keyDown(BODY, pressOf(event("Escape")), front), keyDown(BODY, pressOf(event("Escape", { shiftKey: true })), front), keyDown(BODY, pressOf(event("z")), front),
      keyDown(BODY, pressOf(event("j")), front), keyDown(BODY, pressOf(event("Enter")), front)]).toEqual([true, true, true, false, false]);
    expect(done.splice(0)).toEqual(["back", "back", "undo"]);
    // From a button of the review, which has the focus after a press, Escape still goes back; a repeat of it does not.
    expect([keyDown(BUTTON, pressOf(event("Escape")), front), keyDown(BODY, pressOf(event("Escape", { repeat: true })), front), done.splice(0)]).toEqual([true, false, ["back"]]);
  });

  it("onHealthsRouteTheReviewsTakerIsInFrontWhileTheReviewIs", () => {
    const done: string[] = [];
    const list = noting("list", done), detail = noting("item", done), history = noting("history", done), health = noting("health", done), settings = noting("settings", done);
    const review = noting("review", done);
    const sides: (SideTakers | undefined)[] = [undefined, ...(["one", "two", "three"] as const).map((layout) => ({ fleet: noting("fleet", done), top: null, screen: null, layout }))];
    for (const side of sides) {
      // While the review is in front its taker is, under the key map's name for Health, on whose route it stands.
      expect(frontOf("health", list, detail, side, { history, health, settings, review })).toEqual({ screen: "health", taker: review });
      // Without it, handed null or nothing, Health's plain taker is.
      for (const none of [null, undefined]) expect(frontOf("health", list, detail, side, { history, health, settings, review: none })).toEqual({ screen: "health", taker: health });
      // It is in front though Health's own taker is not handed: the review stands on its own.
      expect(frontOf("health", list, detail, side, { history, review })).toEqual({ screen: "health", taker: review });
      // On every other route it changes nothing, Settings' among them.
      for (const route of ["stream", "item", "fleet", "history", "settings", "pair"])
        expect(frontOf(route, list, detail, side, { history, health, settings, review }), route).toEqual(frontOf(route, list, detail, side, { history, health, settings }));
    }
    expect(done).toEqual([]);
    // Health's own taker and Settings' still refuse Escape: such a root has no way back.
    const plain = rootTaker(() => undefined);
    for (const route of ["health", "settings"] as const)
      expect(keyDown(BODY, pressOf(event("Escape")), frontOf(route, null, null, undefined, { history: null, health: plain, settings: plain, review: null })), route).toBe(false);
  });

  // The approval's question is a modal dialog of the page that no taker
  // speaks for: the listener reads it off the page (PageKeys' `modal`), and
  // under it Escape is the question's own cancel and the browser's, so the
  // review is handed nothing and does not go back.
  it("escapeUnderTheReviewsQuestionIsTheQuestionsOwn", () => {
    const done: string[] = [];
    const taker = reviewTaker(() => void done.push("undo"), () => void done.push("back"));
    const front = frontOf("health", null, null, undefined, { history: null, health: null, review: taker });
    const { page } = pageOf("health");
    for (const key of ["Escape", "z", "j"]) expect(keyDown(BODY, pressOf(event(key)), front, undefined, { ...page, modal: true }), key).toBe(false);
    expect(keyDown(BUTTON, pressOf(event("Escape")), front, undefined, { ...page, modal: true })).toBe(false);
    expect(done).toEqual([]);
    // With no question standing the same presses reach the review.
    expect([keyDown(BODY, pressOf(event("Escape")), front, undefined, page), keyDown(BODY, pressOf(event("z")), front, undefined, page), done]).toEqual([true, true, ["back", "undo"]]);
  });

  // The six actions that are the page's own, and what each does (the plan's table for Task 27).
  it("eachOfTheSixActionsOfThePageGoesToItsHand", () => {
    for (const route of ["stream", "item", "fleet", "history", "health", "settings"]) {
      const done: string[] = [];
      const hands = handsOf(done);
      expect([appKey({ type: "palette" }, route, hands), appKey({ type: "keyMap" }, route, hands), appKey({ type: "showInbox" }, route, hands), appKey({ type: "showRead" }, route, hands),
        appKey({ type: "showFleet" }, route, hands)], route).toEqual([true, true, true, true, true]);
      expect(done, route).toEqual(["open:palette", "open:keys", "show:stream", "show:history", "show:fleet"]);
    }
  });

  // Search: on the Fleet's route the focus goes to the Fleet's own search;
  // on the History's to the History's; and from anywhere else the History
  // is shown, and its search takes the focus once it is drawn.
  it("searchIsTheFleetsOnItsRouteAndTheHistorysEverywhereElse", () => {
    const tried = (route: string): string[] => {
      const done: string[] = [];
      expect(appKey({ type: "search" }, route, handsOf(done)), route).toBe(true);
      return done;
    };
    expect([FLEET_SEARCH, HISTORY_SEARCH]).toEqual(["fleet-search", "history-search"]);
    expect(tried("fleet")).toEqual(["focus:fleet-search"]);
    expect(tried("history")).toEqual(["focus:history-search"]);
    for (const route of ["stream", "item", "health", "settings"]) expect(tried(route), route).toEqual(["show:history>history-search"]);
  });

  it("everyOtherActionIsNotThePagesAndNoHandOfItActs", () => {
    const done: string[] = [];
    const others: KeyAction[] = [{ type: "next" }, { type: "previous" }, { type: "open" }, { type: "choose", index: 0 }, { type: "yes" }, { type: "no" }, { type: "confirm" }, { type: "reply" },
      { type: "chat" }, { type: "pane" }, { type: "markReadOrDone" }, { type: "pageDown" }, { type: "pageUp" }, { type: "undo" }, { type: "send" }, { type: "sendAndNext" }, { type: "escape" },
      { type: "inspector" }];
    for (const action of others) expect(appKey(action, "stream", handsOf(done)), action.type).toBe(false);
    expect(done).toEqual([]);
  });

  // `?`, `/`, Cmd-K and Cmd-1 to Cmd-3 act on every screen, are kept from the browser, and are handed to no screen.
  it("thePagesKeysActOnEveryScreenAndAreHandedToNoScreen", () => {
    for (const screen of SCREENS) {
      const { done, page, front } = pageOf("stream");
      const kept = ["?", "/"].map((key) => keyDown(BODY, pressOf(event(key)), front(screen), undefined, page));
      kept.push(keyDown(BODY, pressOf(event("?", { shiftKey: true })), front(screen), undefined, page));
      for (const [key, more] of [["k", { metaKey: true }], ["k", { ctrlKey: true }], ["K", { metaKey: true }], ["1", { metaKey: true }], ["2", { metaKey: true }], ["3", { metaKey: true }]] as const)
        kept.push(keyDown(BODY, pressOf(event(key, more)), front(screen), undefined, page));
      expect(kept, screen).toEqual(Array<boolean>(9).fill(true));
      expect(done, screen).toEqual(["open:keys", "show:history>history-search", "open:keys", "open:palette", "open:palette", "open:palette", "show:stream", "show:history", "show:fleet"]);
    }
  });

  // The palette's key and Cmd-1 to Cmd-3 act while a field has the focus too, and are kept from it; a bare key there is the field's.
  it("thePalettesKeyActsInsideAFieldAndABareKeyThereIsTheFields", () => {
    const { done, page, front } = pageOf();
    expect([keyDown(INPUT, pressOf(event("k", { metaKey: true })), front("chat"), undefined, page), keyDown({ tagName: "TEXTAREA" }, pressOf(event("2", { metaKey: true })), front("item"), undefined, page)])
      .toEqual([true, true]);
    expect(done.splice(0)).toEqual(["open:palette", "show:history"]);
    for (const key of ["?", "/", "g", "i", "z"]) expect(keyDown(INPUT, pressOf(event(key)), front("stream"), undefined, page), key).toBe(false);
    expect(done).toEqual([]);
    // Ctrl-K in a field is the field's own, which deletes to the end of the line: nothing opens, and the press is not kept from the browser.
    for (const screen of SCREENS)
      for (const field of [INPUT, { tagName: "TEXTAREA" }])
        for (const key of ["k", "K"]) expect(keyDown(field, pressOf(event(key, { ctrlKey: true })), front(screen), undefined, page), screen).toBe(false);
    expect(done).toEqual([]);
    // With the focus on no field it opens the palette, as Cmd-K does.
    expect([keyDown(BODY, pressOf(event("k", { ctrlKey: true })), front("chat"), undefined, page), done]).toEqual([true, ["open:palette"]]);
  });

  // `G` then a letter is two presses, which the one reader holds between them (KeyReader of core).
  it("gThenALetterGoesToItsListThroughTheOneReader", () => {
    for (const screen of SCREENS) {
      const { done, page, front } = pageOf();
      const kept = [["g", "i"], ["g", "r"], ["G", "F"]].map(([first, second]) => [keyDown(BODY, pressOf(event(first ?? "")), front(screen), undefined, page),
        keyDown(BODY, pressOf(event(second ?? "")), front(screen), undefined, page)]);
      // `g` itself is no action, and is the browser's; the letter after it is the page's.
      expect(kept, screen).toEqual([[false, true], [false, true], [false, true]]);
      expect(done, screen).toEqual(["show:stream", "show:history", "show:fleet"]);
    }
  });

  // W7's Task 19: on the Fleet's route under a session's detail, a
  // steward's, a topic or a pane, `G` then `F` and Cmd-3 are the page's
  // still, whichever of the Fleet's screens is in front for the keys, and go
  // to the hand that shows a list. That hand is the navigation's own
  // (`navigate` of App.tsx), whose step there is a new entry at the Fleet's
  // root (rootStep of core/app/nav.ts): the list is shown, and Back returns
  // to the screen the keys were pressed on. Before, the hand pushed a screen
  // (pushStep), which under a side screen at the same path wrote nothing.
  it("gThenFReturnsToTheFleetsListFromADetail", () => {
    const tops: readonly HistoryState[] = [{ v: 1, session_id: "48d63b54-1793914207", view: "session" }, { v: 1, steward: "nix-steward" }, { v: 1, topic: "nix-config" },
      { v: 1, session_id: "48d63b54-1793914207", view: "pane" }];
    for (const entry of tops) {
      for (const layout of ["one", "two", "three"] as const) {
        const { done, page } = pageOf("fleet");
        const steps: string[] = [];
        // The hand as the root makes it: the navigation's step for that root, on the route and under the entry the page stands at.
        const hands: AppHands = { ...page.hands, show: (root) => void steps.push(root + ":" + (rootStep("fleet", root, entry).entry ? "entry" : "none")) };
        const front = frontOf("fleet", null, null, { fleet: noting("fleet", done), top: noting("side", done), screen: sideScreenOf(entry), layout }, { history: null });
        // Each of the Fleet's screens under the Fleet's name, and the pane under its own (W7's Task 25).
        expect(front?.screen, layout).toBe(entry.view === "pane" ? "pane" : "fleet");
        const at = { ...page, hands };
        expect([keyDown(BODY, pressOf(event("g")), front, undefined, at), keyDown(BODY, pressOf(event("f")), front, undefined, at),
          keyDown(BODY, pressOf(event("3", { metaKey: true })), front, undefined, at)], layout).toEqual([false, true, true]);
        // Each is a new entry at the Fleet's root, and neither the list nor the screen on top was handed a key.
        expect([steps, done], layout + " " + JSON.stringify(entry)).toEqual([["fleet:entry", "fleet:entry"], []]);
      }
    }
    // On the Fleet's list itself the same keys write no entry: the list is in front already.
    expect(rootStep("fleet", "fleet", { v: 1 })).toEqual({ entry: false });
    // The root's hand that shows a list, and its click on an entry of the navigation, both go by `navigate`, and push no screen.
    const shell = readText("src/ui/App.tsx");
    expect(drawnInOrder(shell, "pageNow").filter((name) => name === "navigate" || name === "push")).toEqual(["navigate"]);
    expect(drawnInOrder(shell, "go").filter((name) => name === "navigate" || name === "push")).toEqual(["navigate"]);
    expect(drawnInOrder(shell, "navigate")).toEqual(["rootStep", "pushRoute", "stand"]);
  });

  it("gThenAnyOtherKeyIsThatKeyAndTheLetterAloneIsTheScreens", () => {
    const { done, clock, page, front } = pageOf();
    expect([keyDown(BODY, pressOf(event("g")), front("stream"), undefined, page), keyDown(BODY, pressOf(event("j")), front("stream"), undefined, page)]).toEqual([false, true]);
    // With no `g` before it, `i` is the inspector's and `r` an item's Reply: each goes to the screen in front.
    expect([keyDown(BODY, pressOf(event("i")), front("stream"), undefined, page), keyDown(BODY, pressOf(event("r")), front("item"), undefined, page)]).toEqual([true, true]);
    expect(done.splice(0)).toEqual(["stream:next", "stream:inspector", "item:reply"]);
    // The prefix has its time, and no more.
    keyDown(BODY, pressOf(event("g")), front("stream"), undefined, page);
    clock.t += G_PREFIX_MS + 1;
    expect([keyDown(BODY, pressOf(event("i")), front("stream"), undefined, page), done.splice(0)]).toEqual([true, ["stream:inspector"]]);
    // A repeat of `g` neither ends the prefix nor acts.
    keyDown(BODY, pressOf(event("g")), front("stream"), undefined, page);
    expect(keyDown(BODY, pressOf(event("g", { repeat: true })), front("stream"), undefined, page)).toBe(false);
    expect([keyDown(BODY, pressOf(event("f")), front("stream"), undefined, page), done.splice(0)]).toEqual([true, ["show:fleet"]]);
  });

  it("everyOtherKeyGoesToTheScreenInFrontAsItDidBefore", () => {
    const { done, page, front } = pageOf();
    expect([keyDown(BODY, pressOf(event("j")), front("stream"), undefined, page), keyDown(BODY, pressOf(event("Escape")), front("item"), undefined, page),
      keyDown(BODY, pressOf(event("z")), front("health"), undefined, page), keyDown(BUTTON, pressOf(event("Enter")), front("stream"), undefined, page),
      keyDown(BODY, pressOf(event("q")), front("stream"), undefined, page)]).toEqual([true, true, true, false, false]);
    expect(done).toEqual(["stream:next", "item:escape", "health:undo"]);
    // The inspector's key is still the switch's, with the page handed in.
    let turned = 0;
    const offered: InspectorSwitch = { offered: () => true, toggle: () => void (turned += 1) };
    expect([keyDown(BODY, pressOf(event("i")), front("stream"), offered, page), turned]).toEqual([true, 1]);
  });

  // The listener's guards (the addendum, section 7): a repeat is no action, a bare key is a focused field's, and under a screen's own sheet only Escape passes.
  it("thePagesKeysKeepTheListenersGuards", () => {
    const { done, page, front } = pageOf();
    for (const [key, more] of [["?", { repeat: true }], ["/", { repeat: true }], ["k", { metaKey: true, repeat: true }], ["1", { metaKey: true, repeat: true }], ["k", { metaKey: true, altKey: true }],
      ["k", { metaKey: true, shiftKey: true }], ["k", { metaKey: true, ctrlKey: true }], ["1", { ctrlKey: true }], ["/", { altKey: true }]] as const)
      expect(keyDown(BODY, pressOf(event(key, more)), front("stream"), undefined, page), key + JSON.stringify(more)).toBe(false);
    // Under a screen's own sheet neither `?`, `/`, the palette's key, Cmd-1 nor `G` then a letter does anything.
    const under = front("item", { open: true });
    for (const [key, more] of [["?", {}], ["/", {}], ["k", { metaKey: true }], ["1", { metaKey: true }], ["g", {}], ["i", {}]] as const)
      expect(keyDown(BODY, pressOf(event(key, more)), under, undefined, page), key).toBe(false);
    expect(done).toEqual([]);
    // Escape reaches that screen, which closes its sheet.
    expect([keyDown(BODY, pressOf(event("Escape")), under, undefined, page), done]).toEqual([true, ["item:escape"]]);
    // With no screen in front no key is the page's either.
    expect([keyDown(BODY, pressOf(event("?")), null, undefined, page), keyDown(BODY, pressOf(event("k", { metaKey: true })), null, undefined, page)]).toEqual([false, false]);
  });

  // A `keydown` of a text being composed is not read at all: not by the reader, whose prefix it would end, and by no screen.
  it("aKeyOfATextBeingComposedIsNotReadAtAll", () => {
    const { done, page, front } = pageOf();
    const read: string[] = [];
    const watched: PageKeys = { ...page, reader: { read: (press, context) => {
      read.push(press.key);
      return page.reader.read(press, context);
    } } };
    expect(keyEvent(event("g"), BODY, front("stream"), undefined, watched)).toBe(false);
    for (const key of ["i", "Escape", "Enter", "?", "j"]) expect(keyEvent(event(key, { isComposing: true }), BODY, front("stream"), undefined, watched), key).toBe(false);
    // Safari's Return that ends a composition comes after the composition's end, and says it is no part of one: its key code, 229, says an input method took
    // the key, and it is not read either (the polish wave's audit 2, row 13). A key of any other code is.
    for (const key of ["Enter", "i", "j", "Escape"]) expect(keyEvent({ ...event(key), keyCode: 229 }, BODY, front("stream"), undefined, watched), key).toBe(false);
    expect([read, done]).toEqual([["g"], []]);
    // The prefix still stands: the letter that comes once the composition has ended is the list's.
    expect([keyEvent(event("i"), BODY, front("stream"), undefined, watched), done]).toEqual([true, ["show:stream"]]);
    // Any other event is read as keyDown reads its press.
    expect([keyEvent(event("j"), BODY, front("stream"), undefined, watched), keyEvent(event("Enter", { repeat: true }), BUTTON, null), done.at(-1)]).toEqual([true, true, "stream:next"]);
    expect([keyEvent({ ...event("j"), keyCode: 74 }, BODY, front("stream"), undefined, watched), done.at(-1)]).toEqual([true, "stream:next"]);
  });

  // Under the key map's sheet and under the palette only Escape reaches the page, and closes the sheet; nothing reaches the screen behind it.
  it("underThePagesOwnSheetOnlyEscapeActsAndItClosesTheSheet", () => {
    for (const sheet of ["keys", "palette"] as const) {
      const { done, over, page, front } = pageOf();
      over.open(sheet, null);
      for (const active of [BODY, BUTTON, INPUT, null])
        for (const [key, more] of [["j", {}], ["1", {}], ["y", {}], ["z", {}], ["?", {}], ["/", {}], ["g", {}], ["i", {}], ["Enter", {}], [" ", {}], ["k", { metaKey: true }], ["1", { metaKey: true }],
          ["Enter", { metaKey: true }]] as const)
          expect(keyDown(active, pressOf(event(key, more)), front("item"), undefined, page), sheet + " " + key + " " + (active?.tagName ?? "null")).toBe(false);
      expect([done, over.covers()], sheet).toEqual([[], true]);
      expect([keyDown(BUTTON, pressOf(event("Escape")), front("item"), undefined, page), over.covers(), done], sheet).toEqual([true, false, []]);
    }
  });

  it("escapeClosesThePagesSheetWhateverIsHeldAndWithNoScreenInFront", () => {
    const { done, over, page } = pageOf();
    over.open("palette", null);
    expect([keyDown(INPUT, pressOf(event("Escape", { shiftKey: true })), null, undefined, page), over.covers()]).toEqual([true, false]);
    over.open("keys", null);
    // A repeat closes nothing; a repeat of Return on a control is stopped there as everywhere.
    expect([keyDown(BODY, pressOf(event("Escape", { repeat: true })), null, undefined, page), keyDown(BUTTON, pressOf(event("Enter", { repeat: true })), null, undefined, page), over.covers()])
      .toEqual([false, true, true]);
    expect(done).toEqual([]);
  });

  // The page's sheet stands in front of a screen's own: Escape closes it first, and the screen is handed nothing.
  it("thePagesSheetStandsInFrontOfAScreensOwn", () => {
    const { done, over, page, front } = pageOf();
    over.open("keys", null);
    const under = front("stream", { open: true });
    expect([keyDown(BODY, pressOf(event("Escape")), under, undefined, page), done, over.covers()]).toEqual([true, [], false]);
    expect([keyDown(BODY, pressOf(event("Escape")), under, undefined, page), done]).toEqual([true, ["stream:escape"]]);
  });

  // The palette's arrows (section 8): with the focus in its field, the down arrow and the up arrow move its highlight and are kept from the field.
  it("thePalettesArrowsMoveItsHighlightFromItsField", () => {
    expect([paletteArrow(INPUT, pressOf(event("ArrowDown"))), paletteArrow(INPUT, pressOf(event("ArrowUp")))]).toEqual(["down", "up"]);
    // Not from a button or the page, not with a key held, not on a repeat, and no other key.
    for (const active of [BODY, BUTTON, null]) expect(paletteArrow(active, pressOf(event("ArrowDown"))), active?.tagName ?? "null").toBeNull();
    for (const more of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }, { shiftKey: true }, { repeat: true }, { isComposing: true }])
      expect(paletteArrow(INPUT, pressOf(event("ArrowDown", more))), JSON.stringify(more)).toBeNull();
    for (const key of ["ArrowLeft", "ArrowRight", "j", "k", "Enter", "Tab", "PageDown"]) expect(paletteArrow(INPUT, pressOf(event(key))), key).toBeNull();

    const { done, over, page, front } = pageOf();
    over.open("palette", null);
    expect([keyDown(INPUT, pressOf(event("ArrowDown")), front("stream"), undefined, page), keyDown(INPUT, pressOf(event("ArrowUp")), front("stream"), undefined, page)]).toEqual([true, true]);
    expect(done.splice(0)).toEqual(["down", "up"]);
    // From a button of the palette the arrow is the browser's.
    expect([keyDown(BUTTON, pressOf(event("ArrowDown")), front("stream"), undefined, page), done]).toEqual([false, []]);
    // Return in the field is the field's own: its form takes it.
    expect([keyDown(INPUT, pressOf(event("Enter")), front("stream"), undefined, page), done]).toEqual([false, []]);
    // Before the palette has told the listener of itself the arrow moves nothing.
    expect(keyDown(INPUT, pressOf(event("ArrowDown")), front("stream"), undefined, { ...page, palette: null })).toBe(false);
    // The key map's sheet has no arrows of its own, and with neither open an arrow is the screen's.
    over.open("keys", null);
    expect([keyDown(INPUT, pressOf(event("ArrowDown")), front("stream"), undefined, page), done]).toEqual([false, []]);
    over.shut();
    expect([keyDown(BODY, pressOf(event("ArrowDown")), front("stream"), undefined, page), done]).toEqual([true, ["stream:next"]]);
  });

  // A press under the page's sheet ends `G`'s wait, as any press under a sheet does.
  it("aPressUnderThePagesSheetEndsTheWaitOfG", () => {
    const { done, over, page, front } = pageOf();
    keyDown(BODY, pressOf(event("g")), front("stream"), undefined, page);
    over.open("keys", null);
    keyDown(BODY, pressOf(event("Escape")), front("stream"), undefined, page);
    expect([keyDown(BODY, pressOf(event("i")), front("stream"), undefined, page), done]).toEqual([true, ["stream:inspector"]]);
  });

  // A modal dialog that no taker speaks for (the reload's question on
  // Health and Settings, the approval's on the review): every key is that
  // dialog's and the browser's, Escape among them, which is its cancel.
  it("underAModalDialogNoTakerSpeaksForNoKeyIsTheScreensOrThePages", () => {
    const { done, page, front } = pageOf("health");
    const modal: PageKeys = { ...page, modal: true };
    for (const screen of ["health", "settings", "history", "stream"] as const)
      for (const [key, more] of [["z", {}], ["?", {}], ["/", {}], ["j", {}], ["Escape", {}], ["k", { metaKey: true }], ["1", { metaKey: true }], ["Enter", { metaKey: true }], ["g", {}], ["i", {}]] as const)
        expect(keyDown(BODY, pressOf(event(key, more)), front(screen), undefined, modal), screen + " " + key).toBe(false);
    expect(done).toEqual([]);
    // A repeat of Return on a control of the dialog is stopped, as everywhere.
    expect(keyDown(BUTTON, pressOf(event("Enter", { repeat: true })), front("health"), undefined, modal)).toBe(true);
    // A sheet the screen in front speaks for is that screen's: Escape and the send key reach it, as they did.
    const own = front("item", { open: true });
    expect([keyDown(BODY, pressOf(event("Escape")), own, undefined, modal), keyDown(BODY, pressOf(event("Enter", { metaKey: true })), own, undefined, modal), done])
      .toEqual([true, true, ["item:escape", "item:send"]]);
  });

  // Where an action takes effect, for a key and for the palette alike: the six are the page's, the inspector's the switch's, and every other the screen's in front.
  it("anActionTakesEffectInOnePlaceForAKeyAndForThePalette", () => {
    const { done, page, front } = pageOf("item");
    let turned = 0;
    const offered: InspectorSwitch = { offered: () => true, toggle: () => void (turned += 1) };
    expect([actOn({ type: "keyMap" }, front("item"), offered, page), actOn({ type: "search" }, front("item"), offered, page), actOn({ type: "showFleet" }, null, offered, page)]).toEqual([true, true, true]);
    expect(done.splice(0)).toEqual(["open:keys", "show:history>history-search", "show:fleet"]);
    expect([actOn({ type: "reply" }, front("item"), offered, page), actOn({ type: "escape" }, front("item"), offered, page), actOn({ type: "choose", index: 1 }, front("item"), offered, page)])
      .toEqual([true, true, true]);
    expect(done.splice(0)).toEqual(["item:reply", "item:escape", "item:choose"]);
    expect([actOn({ type: "inspector" }, front("stream"), offered, page), turned, done.splice(0)]).toEqual([true, 1, ["stream:inspector"]]);
    // With no screen in front an action that is not the page's does nothing.
    expect([actOn({ type: "next" }, null, offered, page), done]).toEqual([false, []]);
    // Without the page handed in, each of the six goes to the screen in front as any action does.
    expect([actOn({ type: "search" }, front("history")), done]).toEqual([true, ["history:search"]]);
  });

  // Whether any sheet is open, for the watch of updates (9.3): the screen's own in front, the page's two, or a modal dialog of the page that no taker speaks for.
  it("aSheetStandsWhereTheScreenInFrontThePageOrTheDocumentSaysSo", () => {
    const { over, front } = pageOf();
    expect([sheetStands(null, null, false), sheetStands(front("stream"), over, false)]).toEqual([false, false]);
    expect([sheetStands(front("stream", { open: true }), over, false), sheetStands(null, null, true), sheetStands(front("stream"), null, true)]).toEqual([true, true, true]);
    over.open("keys", null);
    expect([sheetStands(null, over, false), sheetStands(front("stream"), over, false)]).toEqual([true, true]);
    over.shut();
    expect(sheetStands(front("stream"), over, false)).toBe(false);
  });
});
