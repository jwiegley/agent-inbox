// What the page's one key listener reads of the browser (the design, section
// 8): a key event as the key map's press, whether a field has the focus,
// whether a region that scrolls by the keys has it (scrollHasFocus),
// whether a press is the focused control's own, what the listener does with
// a press (keyStep, and keyDown for the whole of it), what a screen in front
// gives the listener to hand its actions to (KeyTaker, takerOf), and which
// screen is in front (frontOf). What a press does on a screen is core's
// (core/app/keyMap.ts); here it is only said whether the press is the
// screen's or the focused control's. And which hand of an item's screen each
// action of the key map goes to (itemKey), and what that screen takes of
// them while it is covered, shows a chat, has no model yet, or has a write of
// its own under way (itemScreenKey). A chat's screen stands in the item's
// screen's place: the detail's one taker hands the chat its keys while it
// stands (detailTaker), each to the hand of the chat's own control (chatKey).
// The Fleet's list takes the keys of the Fleet's route, each effect of a key
// going to the hand of what the list already does (fleetKey), and a side
// screen pushed over another, a session's detail, a steward's, a topic or
// the pane, holds its own in one column and shares them with the list beside
// it from 700 (frontOf's fourth argument, sideKey); the pane among them is
// in front under the key map's own name for it. The inspector's key is no
// screen's: the listener takes it itself (inspectorKey). The History's list
// takes the keys of the History's route (frontOf's fifth argument),
// each effect of a key going to the hand of what the list already does
// (historyKey). Health and Settings have no key of their own but Z
// (rootTaker), and the router review, pushed over Health, takes Escape as
// its way back beside it (reviewTaker). And the keys that work on every screen are the page's and no
// screen's (PageKeys): the listener reads every press through the one reader
// that holds `G` then a letter, takes the palette, the key map, search and
// the three lists itself (appKey), hands the key map's sheet and the palette
// their own keys while one of them stands over the app, and leaves every key
// to a modal dialog that no taker speaks for. An action takes effect in one
// place, for a key and for the palette alike (actOn), and the palette lists
// Back only where it goes somewhere from where the page stands (backGoes).
//
// And what a screen decided in a line of its own, which no test could run
// (W7's Task 16), each as the screen had it: what an item's screen hands its
// keys (itemKeyState) and when its controls are drawn waiting (waitDrawn);
// what the root hands the item's screen of the pass and the entry
// (passCounted) and which item is in front in a drawing (saidUnder,
// inFrontOf); and on the stream, what Escape closes first (escapeOrder),
// which picks Select sends (pickedIds, pickedBatch) and what becomes of them
// once their write has its answer (picksAfter).
import type { FocusedField, TypingWatch } from "../core/app/typing";
import { SCROLL_REGION, keyAction } from "../core/app/keyMap";
import type { KeyAction, KeyContext, KeyPress } from "../core/app/keyMap";
import type { AppSheet } from "../core/app/over";
import type { Layout } from "../core/app/layout";
import { pushedOver } from "../core/app/routes";
import type { HistoryState, Route } from "../core/app/routes";
import { MOST_IN_A_BATCH, canBatch } from "../core/history/noticeActions";
import type { HistoryKeyEffect } from "../core/history/screen";
import type { FleetKeyEffect } from "../core/side/keys";
import type { SideScreen } from "../core/side/screens";
import type { FleetRowTarget } from "../core/side/sections";
import type { FleetShown } from "../core/side/shown";
import type { Busy } from "./look/Button";
import type { Item } from "../core/wire/item";
import { isTextField } from "./viewport";

// The press a `keydown` event is, under the key map's names: its key, the
// four modifiers, the keyboard's automatic repeat, and whether the key is a
// part of a text being composed.
export function pressOf(event: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; repeat: boolean; isComposing: boolean }): KeyPress {
  return { key: event.key, meta: event.metaKey, ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey, repeat: event.repeat, composing: event.isComposing };
}

// Where the boxes of a choice of several stand (ui/item/AnswerBar.tsx, `Several`).
const BOXES = ".item-checks";

// Whether what has the focus is a box of a choice of several (CC-179, J202): a checkbox among the boxes of an item's bar. It
// takes one key of its own, Space, which checks it; every other key is its screen's, so that an option's digit checks that
// option's box whichever box a press left the focus on.
export function boxHasFocus(active: { tagName: string; type?: unknown; closest?: unknown } | null): boolean {
  if (active === null || active.tagName !== "INPUT" || active.type !== "checkbox" || typeof active.closest !== "function") return false;
  const among: unknown = active.closest.call(active, BOXES);
  return among !== null && among !== undefined;
}

// Whether what has the focus takes keys as its own text or choice: an input,
// a text area, a select, or content that can be edited; but no box of a choice
// of several, whose keys but Space are its screen's. `active` is the
// document's active element.
export function fieldHasFocus(active: { tagName: string; isContentEditable?: boolean } | null): boolean {
  if (active === null || boxHasFocus(active)) return false;
  return active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT" || active.isContentEditable === true;
}

// What has the focus as the watch of his typing reads it (core/app/typing.ts):
// no field; a field of lines, a text area or content that can be edited, in
// which Return is a line; or a field of one line, an input or a select, in
// which Return is that field's own act.
export function focusedField(active: { tagName: string; isContentEditable?: boolean } | null): FocusedField {
  if (active === null || !fieldHasFocus(active)) return "none";
  return active.tagName === "TEXTAREA" || active.isContentEditable === true ? "lines" : "line";
}

// Whether a `keydown` is a letter of his typing that no field takes, as the
// watch says of the press and of what has the focus: a key that follows his
// typing in a field which was taken from under his hands. The listener asks
// this of every event before anything else reads it, a key of a text being
// composed among them, which is typing as any key into a field is; where it
// says so the event is kept from the browser, and nothing is handed it.
//
// The watch is told beside the field whether it is a field of text, as the
// phone keyboard's rule reads one (viewport.ts, `isTextField`): a text area,
// an input of a text kind or of no stated kind, or content that can be
// edited. A chord that only moves the caret is typing there and nowhere
// else (typing.ts, `movesCaret`): on a tick box Cmd with an arrow is the
// browser's way back.
export function typedIntoNothing(watch: TypingWatch, event: Parameters<typeof pressOf>[0], active: { tagName: string; type?: string; isContentEditable?: boolean } | null): boolean {
  const field = focusedField(active);
  return watch.key(pressOf(event), field, field !== "none" && isTextField(active));
}

// What the listener reads of the document's active element: its tag, whether
// its content can be edited, and the nearest element about it, itself among
// them, that a selector names.
export interface ActiveElement { tagName: string; isContentEditable?: boolean; closest?: (selector: string) => unknown; type?: unknown }

// Whether what has the focus is, or stands in, a region of the page that
// scrolls by the keys (core's SCROLL_REGION): a pane's box, on the pane's
// screen and in the inspector alike. The arrows and Space are then that
// region's (core/app/keyMap.ts). `active` is the document's active element;
// one that cannot be asked for what stands about it is in none.
export function scrollHasFocus(active: ActiveElement | null): boolean {
  if (active === null || typeof active.closest !== "function") return false;
  const region = active.closest(SCROLL_REGION);
  return region !== null && region !== undefined;
}

// The elements Return and Space press where they have the focus.
const PRESSED_BY_RETURN: readonly string[] = ["BUTTON", "A", "SUMMARY"];

// Whether `press` is Return or Space made on a button, a link or a summary,
// whatever is held with it: the keys a browser presses such a control by. And
// Space made on a box of a choice of several, which checks it.
function onControl(active: { tagName: string } | null, press: KeyPress): boolean {
  if (active !== null && press.key === " " && boxHasFocus(active)) return true;
  return active !== null && (press.key === "Enter" || press.key === " ") && PRESSED_BY_RETURN.includes(active.tagName);
}

// Whether `press` is the focused control's own: Return or Space on a button,
// a link or a summary presses that control, and is not the screen's key.
// Without this, Return on a button that Tab reached would open the stream's
// selected row and never press the button. Return with Cmd or with Ctrl is
// not the control's own: it is a sheet's send key (section 8), which the key
// map judges wherever in the sheet the focus is, on a letter's button or on
// Cancel as in the field. The listener's one other exception is keyStep's:
// Return while an answer is armed.
export function pressesControl(active: { tagName: string } | null, press: KeyPress): boolean {
  if (press.key === "Enter" && (press.meta || press.ctrl)) return false;
  return onControl(active, press);
}

// The screen in front as the listener reads it at a press: its name under the
// key map, whether a sheet or a menu of its own is open over it, whether an
// answer is armed on it, and, on a chat, whether its list of messages has
// the focus, which then scrolls by the down arrow.
//
// And whether a bare Return submits on it with no answer armed (`submits`):
// an item's screen at the review of a form that it asks itself, where every
// question is routine (core's item/wholeForm.ts; J221). The key map then
// reads that Return as `send`, which is left to a button, a link or a
// summary that has the focus, as every key but a confirmation is: so Return
// on an answer listed in the review goes back to its question, and submits
// nothing.
export interface KeyFront { screen: KeyContext["screen"]; sheetOpen: boolean; armed: boolean; listFocused?: boolean; submits?: boolean }

// What the page's listener does with a press.
//
// - leave: the press is the browser's, the field's, or the focused control's own.
// - stop: the press is kept from the browser, and no one acts on it.
// - hand: the screen in front is handed `action`, and the press is kept from
//   the browser where the screen says it took it.
export type KeyStep = { type: "leave" } | { type: "stop" } | { type: "hand"; action: KeyAction };

// What the listener does with `press`, made while `active` has the focus and
// `front` is the screen in front, null where no screen takes keys.
//
// First, on every route, with a screen in front or none: a key never acts on
// an automatic repeat, and that holds for the browser's own press of a
// focused control too. A repeated Return or Space on a button, a link or a
// summary is stopped, whatever is held with it. A browser presses a focused
// button anew at each repeat of Return, so a Return held a moment too long
// on a control that opens a menu or a sheet would go on to press whatever
// took the focus there.
//
// The key map is then asked, with its guards (a repeat, a text being
// composed, a modifier, an open sheet, a focused field) and with whether a
// region that scrolls by the keys has the focus, read off `active`: the
// arrows and Space are then left to the browser, whatever screen is in
// front, since the inspector's pane belongs to no taker. Return and Space on
// a button, a link or a summary are then left to that control, with one
// exception: while an answer is armed, Return confirms the armed option
// whatever has the focus (S6.7), since the screen says `Return to confirm` of
// that option and of no other. Left to the control, Return on another
// option's button would answer that option, and on a row of the list beside
// the item it would confirm nothing. The screen takes a confirmation, so the
// press is kept from the focused control. Space stays the control's. Return
// with Cmd or with Ctrl is never the control's own (pressesControl): under an
// open sheet it is `send`, which the item's screen takes for the sheet's
// Send, so that the press is kept from the focused letter or Cancel.
//
// The key map is asked through `read`: the map itself (keyAction) where none
// is handed in, and the page's reader, which holds `G` then a letter before
// it asks the map (KeyReader of core), where the listener hands one.
export function keyStep(active: ActiveElement | null, press: KeyPress, front: KeyFront | null,
  read: (press: KeyPress, context: KeyContext) => KeyAction | null = keyAction): KeyStep {
  if (press.repeat && onControl(active, press)) return { type: "stop" };
  if (front === null) return { type: "leave" };
  // The send key made while a box of a choice of several has the focus is read as one made in a field (CC-179, J202): the key map's
  // `send`, which the item's screen takes for the Submit of its boxes. Every other key there is the screen's, as boxHasFocus says.
  const sendsBoxes = boxHasFocus(active) && press.key === "Enter" && press.meta !== press.ctrl && !press.alt && !press.shift;
  const action = read(press, { screen: front.screen, fieldFocused: fieldHasFocus(active) || sendsBoxes, sheetOpen: front.sheetOpen, armed: front.armed,
    listFocused: front.listFocused === true, scrollFocused: scrollHasFocus(active), submits: front.submits === true });
  if (action?.type !== "confirm" && pressesControl(active, press)) return { type: "leave" };
  return action === null ? { type: "leave" } : { type: "hand", action };
}

// What the screen in front gives the page's key listener: whether a sheet or
// a menu of its own is open over it, under which only Escape reaches it;
// whether an answer is armed on it, which Return then confirms (S6.7), as
// only an item's screen has; and what it does with an action of the key map,
// of which it says whether it took it, so that the listener keeps the browser
// from acting on the key too. The detail's taker says besides whether a
// chat's screen stands in the item's screen's place (`chat`), whose keys are
// the key map's chat's, and whether that chat's list has the focus
// (`listFocused`); a taker that says neither is no chat's.
export interface KeyTaker {
  sheetOpen: () => boolean; armed: () => boolean; act: (action: KeyAction) => boolean;
  chat?: () => boolean; listFocused?: () => boolean;
  // Whether Return submits on the screen with no answer armed: an item's screen at the review of a form it asks itself (KeyFront's `submits`). A taker that says none has no such Return.
  submits?: () => boolean;
}

// The taker a screen gives the listener. `over` is the screen's own record of
// what stands over it (core's ItemOver, StreamOver), read at each press, and
// `screen` what the screen itself says and does: whether an answer is armed
// on it, and its act. A screen spells no `sheetOpen` of its own, so that what
// keeps a key from a screen under its sheet or its menu is one fact, core's,
// with no second copy in a component to fall out of step with it.
export function takerOf(over: { covers: () => boolean }, screen: { armed: () => boolean; act: (action: KeyAction) => boolean; submits?: () => boolean }): KeyTaker {
  const submits = screen.submits;
  return { sheetOpen: () => over.covers(), armed: () => screen.armed(), act: (action) => screen.act(action), ...(submits === undefined ? {} : { submits: () => submits() }) };
}

// What a chat's screen gives the detail's taker while it stands: whether
// the confirmation or a sheet stands over the chat, as core's record of it
// says (core/chat/over.ts), read at each press; whether its list of messages
// has the focus; and what it does with an action of the key map, of which it
// says whether it took it.
export interface ChatTaker { covers: () => boolean; listFocused: () => boolean; act: (action: KeyAction) => boolean }

// The detail's one taker: `item`, the item's screen's own, but while a
// chat's screen stands in that screen's place, `chat()` not null, the
// chat's. On a chat what lies over the screen is what stands over the chat,
// no answer is armed, and every action is the chat's to take. `chat` is
// asked at each press, so that the taker follows the chat's screen as it
// comes and goes.
export function detailTaker(item: KeyTaker, chat: () => ChatTaker | null): KeyTaker {
  return {
    sheetOpen: () => chat()?.covers() ?? item.sheetOpen(),
    armed: () => chat() === null && item.armed(),
    submits: () => chat() === null && item.submits?.() === true,
    act: (action) => (chat() ?? item).act(action),
    chat: () => chat() !== null,
    listFocused: () => chat()?.listFocused() === true,
  };
}

// A screen that takes the keys, under the key map's name for it.
export interface KeyFronted { screen: KeyContext["screen"]; taker: KeyTaker }

// What the root hands frontOf of the Fleet and of the screens pushed over
// another (S11): the taker of the Fleet's list and that of the side screen
// on top, each null while its screen does not stand; the side screen the
// entry in front names, null for none; and the layout.
export interface SideTakers { fleet: KeyTaker | null; top: KeyTaker | null; screen: SideScreen | null; layout: Layout }

// What the root hands frontOf of the roots that have a screen of their own
// beside the stream's and the Fleet's: the taker of the History's list,
// null while its screen does not stand; Health's and Settings', each null
// or left out where the root hands none; and the router review's, which is
// pushed over Health, null or left out while the review is not in front.
export interface RootTakers { history: KeyTaker | null; health?: KeyTaker | null; settings?: KeyTaker | null; review?: KeyTaker | null }

// The taker of a root that has no key of its own (section 8): Health's and
// Settings', on each of which the key map has Z alone, which undoes, by
// `undo`. Every other action is not taken, Escape among them: such a root
// has nothing of its own to close and no way back. It says of no sheet that
// it is open: a question that stands over such a root, the reload's or the
// approval's, is a modal dialog of the page that the listener reads off the
// page itself (PageKeys' `modal`).
export function rootTaker(undo: () => void): KeyTaker {
  return { sheetOpen: () => false, armed: () => false, act: (action) => {
    if (action.type !== "undo") return false;
    undo();
    return true;
  } };
}

// The taker of the router review (S12.1; section 8): the one screen pushed
// over a root of this kind, Health, with a Back of its own. Escape goes
// back, by `back`, as it does from every other pushed screen, and Z undoes,
// by `undo`; every other action is not taken. It says of no sheet that it
// is open and of no answer that it is armed: the approval's question is a
// modal dialog of the page that the listener reads off the page itself
// (PageKeys' `modal`), under which no key is handed here, Escape being the
// question's own cancel.
export function reviewTaker(undo: () => void, back: () => void): KeyTaker {
  return { sheetOpen: () => false, armed: () => false, act: (action) => {
    if (action.type === "escape") back();
    else if (action.type === "undo") undo();
    else return false;
    return true;
  } };
}

// The actions that are a list's own beside a side screen: J, K, Return and O.
const OF_THE_LIST: readonly KeyAction["type"][] = ["next", "previous", "open"];

// The taker of a side screen that stands beside a list, from 700 (S11): J,
// K, Return and O act on the list, `list`, and every other key of the
// Fleet's column, C, P, Escape and Z among them, goes to the side screen,
// `top`. Nothing stands over it and no answer is armed on it: the item the
// side screen covers is handed no key. With no list beside it the side
// screen takes its own keys alone.
function besideASideScreen(list: KeyTaker | null, top: KeyTaker): KeyTaker {
  return { sheetOpen: () => false, armed: () => false, act: (action) => (OF_THE_LIST.includes(action.type) ? list : top)?.act(action) === true };
}

// The screen in front, which takes the keys (section 8), on the route named
// `route`; null where none does. `list` is the taker of the stream's screen
// and `detail` that of an item's, each null while its screen does not stand.
// On the stream's route the list is in front. From 700 the list stands beside
// an item's screen: a sheet or a menu of the list's that is open there is in
// front, and Escape is its own, while the item's screen has no sheet and no
// menu of its own open; otherwise the item's screen is in front. A sheet or
// a menu of the item's own stands in front of the list's: a panel of the
// list's, its filter beside the detail or a row's menu, may be left open
// while a sheet of the item's is opened by the keyboard, and that sheet's
// send key is then the item's screen's and not the list's, which takes
// none; Escape closes the item's sheet first and the list's panel next. A
// chat's screen that stands in the item's screen's place is in front as the
// item's would be, under the key map's name for a chat. On every other route
// no screen takes a key.
//
// That is the whole of it while nothing of the Fleet is handed in. With
// `side`, the Fleet's list and the side screens join, in this order (S11):
//
// 1. A screen whose own sheet or menu is open is in front: the side screen's
//    before the item's or the chat's, and those before the list's, the
//    Fleet's on its own route and the stream's on the stream's and an
//    item's.
// 2. Else, with a side screen on top whose own taker stands, on every route:
//    in one column that screen, which holds its own keys; from 700 the
//    Fleet's list on the Fleet's route, which says itself where C, P and
//    Escape go, and on any other route the list beside the side screen with
//    that screen (besideASideScreen). Each is in front under the key map's
//    name for the Fleet, and the pane under the map's name for a pane,
//    wherever it was opened from (W7's Task 25), so that no key that answers
//    an item is made while a side screen covers it.
// 3. Else, on the Fleet's route, the Fleet's list: also under a side screen
//    whose taker does not stand, as in the moment before it is drawn, so
//    that Escape still goes back from it.
// 4. Else as above, which under such a side screen is the screen it covers.
//
// With `roots`, the History joins (section 8's History row): on its own
// route its list is in front, under the key map's name for it, at every
// width, since nothing of the page stands beside it that takes a key; its
// own question, the one thing that stands over it, is its own open sheet,
// under which only Escape reaches it. On every other route it changes
// nothing, and handed nothing of it the History's route takes no key.
// Health and Settings are each in front on their own route, under the key
// map's name for them, where the root hands their taker (rootTaker): nothing
// of the page stands beside either that takes a key. While the router review
// is in front, which is pushed over Health on Health's route, its own taker
// (reviewTaker) is in front there in Health's place, under the same name.
export function frontOf(route: string, list: KeyTaker | null, detail: KeyTaker | null, side?: SideTakers, roots?: RootTakers): KeyFronted | null {
  const historyList = route === "history" ? roots?.history ?? null : null;
  if (side !== undefined) {
    const ofTheFleet = (taker: KeyTaker | null): KeyFronted | null => (taker === null ? null : { screen: "fleet", taker });
    // What the side screen on top is read as: a pane under its own name, and a session's detail, a steward's and a topic under the Fleet's.
    const ofTheSide = (taker: KeyTaker | null): KeyFronted | null => (taker === null ? null : { screen: side.screen?.type === "pane" ? "pane" : "fleet", taker });
    if (side.top !== null && side.top.sheetOpen()) return ofTheSide(side.top);
    // An item's or a chat's own open sheet is in front as it was: the rule below answers for it.
    const itemsOwn = route === "item" && detail !== null && detail.sheetOpen();
    if (!itemsOwn) {
      const beside = route === "fleet" ? side.fleet : route === "stream" || route === "item" ? list : historyList;
      if (beside !== null && beside.sheetOpen()) return { screen: route === "fleet" ? "fleet" : route === "history" ? "history" : "stream", taker: beside };
      if (side.screen !== null && side.top !== null) {
        if (side.layout === "one") return ofTheSide(side.top);
        return ofTheSide(route === "fleet" ? side.fleet : besideASideScreen(beside, side.top));
      }
      if (route === "fleet") return ofTheFleet(side.fleet);
    }
  }
  if (route === "stream") return list === null ? null : { screen: "stream", taker: list };
  if (route === "history") return historyList === null ? null : { screen: "history", taker: historyList };
  if (route === "health" || route === "settings") {
    const taker = (route === "health" ? roots?.review : null) ?? roots?.[route] ?? null;
    return taker === null ? null : { screen: route, taker };
  }
  if (route !== "item") return null;
  if (list !== null && list.sheetOpen() && (detail === null || !detail.sheetOpen())) return { screen: "stream", taker: list };
  return detail === null ? null : { screen: detail.chat?.() === true ? "chat" : "item", taker: detail };
}

// The inspector's switch as the root hands it to the listener (S11; section
// 8): whether the inspector is offered where the page stands, asked at each
// press, and what turns the switch.
export interface InspectorSwitch { offered: () => boolean; toggle: () => void }

// The inspector's key, I, made where the key map makes it: on the stream,
// on an item, beside a chat while no field has the focus, on the Fleet and
// beside a pane. It is the page's and no screen's: where the inspector is
// offered its switch is turned and the key is kept from the browser;
// elsewhere nothing is turned, and the key is the browser's.
export function inspectorKey(inspector: InspectorSwitch): boolean {
  if (!inspector.offered()) return false;
  inspector.toggle();
  return true;
}

// Whether Back goes somewhere from where the page stands, on the route named
// `route` with the entry in front holding `entry` (as cleanHistoryState gave
// it): from an item's route always, whose every screen, an item's, a chat's
// and one pushed over either, has a way back (itemKey, chatKey, sideKey);
// and from a screen pushed over another on any other route (pushedOver of
// core/app/routes.ts), a session's detail, a steward's, a topic or a pane
// over the Fleet's list, and the router review over Health. From a root it
// goes nowhere: Escape is not the stream's, the Fleet's list's, the
// History's, Health's or Settings' to take (W5's fix wave, X15). The palette
// lists Back by this (offeredOn of core/app/palette.ts), so that it offers
// no entry that would do nothing.
export function backGoes(route: string, entry: HistoryState): boolean {
  return route === "item" || pushedOver(entry);
}

// The names of the two search fields, as their screens draw them: the Fleet's and the History's.
export const FLEET_SEARCH = "fleet-search";
export const HISTORY_SEARCH = "history-search";

// What the page does for the six actions that are its own (section 8), each
// hand one thing the root does.
export interface AppHands {
  // Opens the key map's sheet, or the command palette, over whatever screen is in front.
  open: (sheet: AppSheet) => void;
  // Shows one of the three lists, as its entry of the navigation does (rootStep of core/app/nav.ts): a new entry of the history from another route, and from a side
  // screen that stands on that list's own root, a session's detail, a steward's, a topic or a pane, so that the list is shown and Back returns to that screen; none
  // where the list is in front already. And where `focus` names a field, puts the focus in it once that list is drawn.
  show: (root: "stream" | "history" | "fleet", focus: string | null) => void;
  // Puts the focus in the field named, where the page draws it now.
  focus: (field: string) => void;
}

// The action `action` where it is one of the page's own six (section 8),
// made on the route named `route` and done by the page's `hands`; it says
// whether it was the page's. No screen takes any of them (itemKey).
//
// - palette, keyMap: the command palette, and the key map's sheet.
// - search: on the Fleet's route the focus goes to the Fleet's own search;
//   on the History's to the History's; and from anywhere else the History
//   is shown, and its search takes the focus once it is drawn.
// - showInbox, showRead, showFleet: the stream, the History and the Fleet,
//   each as its entry of the navigation shows it: `G` then `F` and Cmd-3
//   return to the Fleet's list from a screen pushed over it.
export function appKey(action: KeyAction, route: string, hands: AppHands): boolean {
  switch (action.type) {
    case "palette":
      hands.open("palette");
      return true;
    case "keyMap":
      hands.open("keys");
      return true;
    case "search":
      if (route === "fleet") hands.focus(FLEET_SEARCH);
      else if (route === "history") hands.focus(HISTORY_SEARCH);
      else hands.show("history", HISTORY_SEARCH);
      return true;
    case "showInbox":
      hands.show("stream", null);
      return true;
    case "showRead":
      hands.show("history", null);
      return true;
    case "showFleet":
      hands.show("fleet", null);
      return true;
    default:
      return false;
  }
}

// What the palette gives the page's key listener while it stands: its
// highlight, moved one entry down, or up.
export interface PaletteTaker { move: (down: boolean) => void }

// What the root hands the listener of the page itself (section 8).
export interface PageKeys {
  // The reader of every press, which holds `G` then a letter (KeyReader of core).
  reader: { read: (press: KeyPress, context: KeyContext) => KeyAction | null };
  // What stands over the app, the key map's sheet or the palette (AppOver of core), read at each press; null while no pairing's session stands.
  over: { covers: () => boolean; shut: () => boolean; readonly sheet: AppSheet | null } | null;
  // The palette's taker, while the palette stands and has told the listener of itself; null otherwise.
  palette: PaletteTaker | null;
  // Whether a modal dialog stands open in the page, as the root reads it off
  // the document at the press: a screen's own sheet, of which its taker says
  // so too, or one that no taker speaks for, as the reload's question on
  // Health and Settings and the approval's on the review are.
  modal: boolean;
  // The name of the route the page is on.
  route: string;
  // What the page does for its own six actions.
  hands: AppHands;
}

// The palette's own key (section 8): with the focus in a field, which under
// the palette is its own, the down arrow or the up arrow, with nothing held;
// `down` or `up`, and null for any other press, for a repeat and for a key
// of a text being composed. Return there is the field's own, which its form
// takes.
export function paletteArrow(active: ActiveElement | null, press: KeyPress): "down" | "up" | null {
  if (press.repeat || press.composing || press.meta || press.ctrl || press.alt || press.shift || !fieldHasFocus(active)) return null;
  if (press.key === "ArrowDown") return "down";
  return press.key === "ArrowUp" ? "up" : null;
}

// What every press is read as under one of the page's own two sheets: a
// screen under an open sheet, whatever screen is behind it.
const UNDER_THE_PAGES_SHEET: KeyFront = { screen: "stream", sheetOpen: true, armed: false };

// The listener's step for `press` while the key map's sheet or the palette
// stands over the app, `over`: Escape, whatever is held with it, closes the
// sheet and is kept from the browser; under the palette its arrows move its
// highlight (paletteArrow), where the palette has told the listener of
// itself; a repeat of Return or Space on a control is stopped, as
// everywhere; and every other key is the sheet's own and the browser's.
// Nothing is handed to the screen behind the sheet, and none of the page's
// six acts. The press is read by the page's reader all the same, so that it
// ends a wait of `G`.
function overKey(active: ActiveElement | null, press: KeyPress, page: PageKeys, over: NonNullable<PageKeys["over"]>): boolean {
  const step = keyStep(active, press, UNDER_THE_PAGES_SHEET, (one, context) => page.reader.read(one, context));
  if (step.type === "stop") return true;
  if (step.type === "hand" && step.action.type === "escape") {
    over.shut();
    return true;
  }
  const arrow = over.sheet === "palette" ? paletteArrow(active, press) : null;
  if (arrow === null || page.palette === null) return false;
  page.palette.move(arrow === "down");
  return true;
}

// Where an action takes effect, for a key and for the palette alike
// (section 8), with `front` the screen in front; it says whether the action
// was taken. With the page handed in, `page`, the six that are the page's
// own are done by its hands (appKey), on whatever screen. With the
// inspector's switch handed in, `inspector`, the inspector's key is taken
// here, before the screen in front is handed anything (inspectorKey), and
// whether it is taken is the switch's to say alone. The screen in front is
// then handed the key all the same: none takes it, and an item's screen notes
// it as John's input, as it does every key (itemKey). Every other action
// goes to the screen in front, which says whether it took it; with none in
// front it is not taken.
export function actOn(action: KeyAction, front: KeyFronted | null, inspector?: InspectorSwitch, page?: PageKeys): boolean {
  if (page !== undefined && appKey(action, page.route, page.hands)) return true;
  if (action.type === "inspector" && inspector !== undefined) {
    const kept = inspectorKey(inspector);
    front?.taker.act(action);
    return kept;
  }
  return front !== null && front.taker.act(action);
}

// The listener's whole step for `press`, made while `active` has the focus
// and `front` is the screen in front: what the press comes to there
// (keyStep), read with what that screen's taker says at this press, and the
// action done where there is one (actOn). It says whether the press is to be
// kept from the browser: a press that is stopped, and one whose action was
// taken. With the inspector's switch handed in, `inspector`, the inspector's
// key is the switch's; with no switch handed in, the key goes to the screen
// in front as any action does.
//
// With the page handed in, `page` (section 8's keys that work on every
// screen):
//
// - While the key map's sheet or the palette stands over the app, the press
//   is that sheet's (overKey), and the screen in front is handed nothing.
// - Else the press is read through the page's reader, so that `G` then a
//   letter is one of the three lists.
// - Under a modal dialog that the taker in front does not speak for
//   (`modal`), no key is the screen's or the page's: every key is the
//   dialog's own and the browser's, Escape among them, which is the dialog's
//   cancel. A repeat on a control is stopped there as everywhere.
// - The page's own six actions are done by its hands, and kept from the
//   browser, Cmd-K inside a field too; Ctrl-K inside a field is the
//   field's own, which the map gives nothing for, and is not kept.
export function keyDown(active: ActiveElement | null, press: KeyPress, front: KeyFronted | null, inspector?: InspectorSwitch, page?: PageKeys): boolean {
  if (page !== undefined && page.over !== null && page.over.covers()) return overKey(active, press, page, page.over);
  const own = front !== null && front.taker.sheetOpen();
  const foreign = page !== undefined && page.modal && !own;
  const step = keyStep(active, press, front === null ? null
    : { screen: front.screen, sheetOpen: own || foreign, armed: front.taker.armed(), listFocused: front.taker.listFocused?.() === true,
        ...(front.taker.submits?.() === true ? { submits: true } : {}) },
  page === undefined ? keyAction : (one, context) => page.reader.read(one, context));
  if (step.type !== "hand" || foreign) return step.type === "stop";
  return actOn(step.action, front, inspector, page);
}

// The listener's whole reading of a `keydown` event. A key of a text being
// composed, as an input method's keys and a dead key's are, is not read at
// all: not by the page's reader, whose wait for `G`'s letter it would end,
// and by no screen (the look-and-feel addendum, section 7). Safari sends the
// Return that ends a composition after the composition's own end, so that
// the event says it is no part of one: its key code is then 229, the code
// of a key an input method took, and an event of that code is not read
// either (the polish wave's audit 2, row 13; the guide's check for Safari).
// Any other event is read as its press (pressOf, keyDown).
export function keyEvent(event: Parameters<typeof pressOf>[0] & { keyCode?: number }, active: ActiveElement | null, front: KeyFronted | null, inspector?: InspectorSwitch,
  page?: PageKeys): boolean {
  if (event.isComposing || event.keyCode === 229) return false;
  return keyDown(active, pressOf(event), front, inspector, page);
}

// Whether any sheet is open, as the watch of updates is told (the design,
// 9.3): one of the screen's own in front, a menu of its own among them, as
// its taker says; the key map's sheet or the palette, as the record of what
// stands over the app says (`over`); or a modal dialog of the page that
// neither speaks for (`modal`).
export function sheetStands(front: KeyFronted | null, over: { covers: () => boolean } | null, modal: boolean): boolean {
  return modal || (over !== null && over.covers()) || (front !== null && front.taker.sheetOpen());
}

// The screen the strip's Undo goes to (S6.6): the item's screen whenever one
// stands, `item`, whose undo brings the pass back to the item of the write;
// otherwise the screen in front, `front`. From 700 the list stands beside an
// item, and while a menu or the filter of the list is open the list is in
// front for the keys: the strip's button is no key, and stays the item's
// screen's. Null where neither stands, and the Undo is the flow's own.
export function undoTaker(item: KeyTaker | null, front: KeyTaker | null): KeyTaker | null {
  return item ?? front;
}

// What an item's screen does for its keys, each hand one thing the screen
// already does for a press on a control of its own.
export interface ItemHands {
  // A key is John's input, as a press on the screen is: the screen then looks again for a Positron item's text that is not there.
  input: () => void;
  // A digit, Y or N, and Return on an armed answer: the model's key, which answers a routine item and arms or confirms on a risky or protected one (S6.7).
  answer: (action: KeyAction) => void;
  // The down chevron's skip, and the up chevron's way back.
  skip: () => void;
  previous: () => void;
  // Presses the bar's Reply, its Chat or the Pane button, and says whether it did: false where that control is absent or disabled.
  press: (control: "reply" | "chat" | "pane") => boolean;
  // Mark read.
  markRead: () => void;
  // Scrolls the context by `pages` of its own height, back where `pages` is below zero.
  page: (pages: number) => void;
  // The strip's Undo.
  undo: () => void;
  // Closes the sheet or the menu that is open over the item, and says whether one was.
  shut: () => boolean;
  // Lets the answer a key armed go, and says whether one was armed.
  disarm: () => boolean;
  // The way back to the list.
  back: () => void;
  // Sends the sheet that is open, as its Send button does, and says whether a sheet with a Send was open.
  send: () => boolean;
  // The field of a typed answer, where the screen keeps one (J189): asked first of every action while the screen takes
  // its keys, it says whether the field took it (typedFieldKey, below, says which it takes). A screen with no such field hands none.
  field?: (action: KeyAction) => boolean;
}

// How much of the context's height Space pages it by.
const PAGE = 0.9;

// The action `action` of the key map on an item's screen (section 8), done by
// the screen's `hands`; it says whether the key was taken. Whatever the
// action, and taken or not, the key is John's input, and the screen is told
// so first (`input`).
//
// - choose, yes, no, confirm: the model's key.
// - next, previous: the item is skipped, or the one before it shown.
// - reply, chat, pane: what the bar's Reply, its Chat and the Pane button
//   open, and nothing, the key not taken, where that control is absent or
//   disabled.
// - markReadOrDone: Mark read.
// - pageDown, pageUp: the context, by nine tenths of its height.
// - undo: the strip's Undo.
// - escape: the open sheet or menu is closed; with none open, an armed
//   answer is let go (S6.7), the item staying on screen; and only with
//   nothing open and nothing armed, back.
// - send: the open sheet's Send, as its button's press, wherever in the
//   sheet the focus is; the key is taken where a sheet with a Send is open,
//   and is the browser's otherwise.
//
// `open` is the stream's and `sendAndNext` a chat's, and `inspector` is no
// hand of an item's screen: none of the three is taken here. Nor are the
// palette's key, search's, the key map's and the three lists': they are the
// page's, and no screen's.
export function itemKey(action: KeyAction, hands: ItemHands): boolean {
  hands.input();
  switch (action.type) {
    case "choose":
    case "yes":
    case "no":
    case "confirm":
      hands.answer(action);
      return true;
    case "next":
      hands.skip();
      return true;
    case "previous":
      hands.previous();
      return true;
    case "reply":
    case "chat":
    case "pane":
      return hands.press(action.type);
    case "markReadOrDone":
      hands.markRead();
      return true;
    case "pageDown":
      hands.page(PAGE);
      return true;
    case "pageUp":
      hands.page(-PAGE);
      return true;
    case "undo":
      hands.undo();
      return true;
    case "escape":
      if (!hands.shut() && !hands.disarm()) hands.back();
      return true;
    case "send":
      return hands.send();
    case "open":
    case "sendAndNext":
    case "inspector":
    case "palette":
    case "search":
    case "keyMap":
    case "showInbox":
    case "showRead":
    case "showFleet":
      return false;
  }
}

// What stands between an item's screen and its keys, as the screen reads it
// in a drawing.
export interface ItemScreenState {
  // The screen has its model: none before the item is known.
  model: boolean;
  // A screen pushed over the item covers it.
  covered: boolean;
  // The item shown is a chat, whose own screen stands in this one's place (ui/chat/ChatScreen.tsx): this one draws no control of the item's, and the chat's keys are
  // that screen's (chatKey).
  chat: boolean;
  // A write of the screen's own that leaves its item on screen is under way.
  busy: boolean;
}

// Whether an item's screen takes the keys of its row at all: it has its
// model, no screen is pushed over the item, and the item is no chat.
// Otherwise it takes Escape alone, and says of no answer that it is armed.
export function takesItsKeys(state: ItemScreenState): boolean {
  return state.model && !state.covered && !state.chat;
}

// What an item's screen does with the action `action` of the key map, while
// it is in front and `state` is as its drawing has it; it says whether the
// key was taken.
//
// Under a screen pushed over the item, on a chat, and before the item is
// known, only Escape is taken, and goes back: no key answers, marks read or
// moves a pass that John does not see, and no hand but `back` is asked. The
// model refuses its own screen's writes under a pushed screen, but none of a
// chat's, so on a chat this is what keeps E, J and K from one. A chat's own
// keys never come here: the detail's taker hands them to the chat's screen
// while it stands (detailTaker), and this holds for the moment before it
// does.
//
// Otherwise the field of a typed answer is asked first, where the screen
// hands one (`hands.field`), and the action goes to its hand (itemKey) where
// the field takes none. While a write of the
// screen's own is under way, a key that answers or marks read is still taken,
// and is John's input, but no hand acts on it: the model is handed no second
// write beside the one that is out.
export function itemScreenKey(action: KeyAction, state: ItemScreenState, hands: ItemHands): boolean {
  if (!takesItsKeys(state)) {
    if (action.type !== "escape") return false;
    hands.back();
    return true;
  }
  if (hands.field?.(action) === true) return true;
  return itemKey(action, state.busy ? { ...hands, answer: () => undefined, markRead: () => undefined } : hands);
}

// What the field of a typed answer does with the action `action` of the key map, before its item's screen is asked
// (J189, CC-166; the field in the answers' place of a question that only John's words answer, ui/item/AnswerBar.tsx):
// `send`, the field's Send; `leave`, the focus leaves the field, its text kept; null, the key is the screen's. While
// the field holds the focus (`focused`) and neither a sheet nor the menu stands over the item (`over`), the send key,
// Cmd-Return or Ctrl-Return, sends the field where its Send takes a press (`canSend`), and Escape leaves it, so that
// the next Escape is the screen's and goes back. A send key that cannot send is the screen's, which has no sheet to
// send and takes none. In every other case the key is the screen's: under a sheet Escape shuts the sheet and the send
// key sends it, as before.
export function typedFieldKey(action: KeyAction, state: { focused: boolean; over: boolean; canSend: boolean }): "send" | "leave" | null {
  if (!state.focused || state.over) return null;
  if (action.type === "escape") return "leave";
  return action.type === "send" && state.canSend ? "send" : null;
}

// What an item's screen hands its keys in a drawing: the state itemScreenKey
// judges by, and `armed`, whether the screen says that an answer is armed.
export interface ItemKeyState extends ItemScreenState { armed: boolean }

// What an item's screen hands its keys, of what its drawing knows: whether
// it has its model, whether a screen is pushed over the item, whether the
// item is a chat, whether a write of its own is under way (`busy`), each
// carried as it stands, and the key of the option the view says is armed,
// `armedKey`, null for none. An answer is armed while the view names one and
// the screen takes the keys of its row (takesItsKeys): under a pushed
// screen, on a chat and before its model it says of no answer that it is
// armed, so that Return there confirms nothing.
export function itemKeyState(p: ItemScreenState & { armedKey: string | null }): ItemKeyState {
  const state: ItemScreenState = { model: p.model, covered: p.covered, chat: p.chat, busy: p.busy };
  return { ...state, armed: takesItsKeys(state) && p.armedKey !== null };
}

// Whether an item's screen says that a bare Return submits on it (KeyFront's
// `submits`), of what its drawing knows: `returns`, the view's word that the
// screen shows the review of a form it asks itself, all of whose questions
// are routine (`ItemView.whole.returns`; J221, S6.7), and only while the
// screen takes the keys of its row (takesItsKeys), as an armed answer is
// said: under a pushed screen, on a chat and before its model Return
// submits nothing.
export function reviewSubmits(state: ItemScreenState, returns: boolean): boolean {
  return takesItsKeys(state) && returns;
}

// Whether the controls of a screen that start a write wait, and for what
// (Button.tsx, `Busy`): for a write of the screen's own that leaves what it
// shows on screen and is under way (`busy`), true; or only because the view
// says its controls wait (`viewWaits`: the model's own fact, for a moment
// after what can be answered changed or what the controls stand under
// moved), `settling`, which is drawn as ready. An item's screen says it so,
// and a chat's pinned questions and a detail's panels and foot as it does.
export function waitDrawn(busy: boolean, viewWaits: boolean): Busy {
  return busy ? true : viewWaits ? "settling" : false;
}

// What the root hands the item's screen of the pass and of the entry in
// front, each as it stands: `pass`, the count of the passes the root has
// begun (passAt of core/app/routes.ts), on which that screen makes its model
// again, and `entry`, what the entry's state holds (cleanHistoryState), of
// which that screen reads the screen pushed over the item. Nothing is added
// and nothing judged here.
export function passCounted(pass: number, entry: HistoryState): { pass: number; state: HistoryState } {
  return { pass, state: entry };
}

// The tag an item's screen began its pass at and the count of passes, as it
// stood under them when it said what it shows. The route's own tag follows
// the pass, and is the item's in front; the tag here is the one that screen
// was handed, which its pass keeps.
export interface SaidUnder { tag: string; pass: number }

// What the item's screen has said it shows, `said`, where it was said of the
// item's screen as it stands now, under the tag its pass began at, `tag`
// (null on every route but an item's), and the count of passes `pass`; null
// where it has said nothing of it. That screen says what it shows as its
// own drawing is committed, and of an item just opened only once it has a
// model of it, after the root has drawn: what it said under another tag, or
// under an earlier pass at this one, is of an item that is in front no
// more.
export function saidUnder<S extends { under: SaidUnder }>(said: S | null, tag: string | null, pass: number): S | null {
  return said !== null && said.under.tag === tag && said.under.pass === pass ? said : null;
}

// What is in front on the route `route`, whose entry in front holds `entry`
// (cleanHistoryState), in a drawing of the root: `itemId`, the item the
// detail shows. `shown` is what the item's screen has said it shows under
// this route and pass (saidUnder), its id null once its pass has ended; null
// while it has said nothing.
//
// Until the item's screen has said, the item is the one the entry names,
// which the drawing that opens an item already holds: a row's open, a
// panel's and a chat's each push the item's id with its path. From then it
// is what that screen says, since its pass moves on from the entry's item
// and ends, which no drawing of the root can know: the entry follows the
// pass only once that screen has said (passOwed of core/app/routes.ts). An
// entry that names no item, as one opened by its link, gives none until the
// screen says. On every other route nothing is in front, whatever a screen
// that is going said last. The title's judgement of a Positron item takes
// the same rule, and holds beside it while the screen of an earlier pass
// still shows a Positron item (positronInFront of core/app/routes.ts).
export function inFrontOf(route: Route, entry: HistoryState, shown: { id: string | null } | null): { itemId: string | null } {
  if (route.name !== "item") return { itemId: null };
  return { itemId: shown === null ? entry.item_id ?? null : shown.id };
}

// What a chat's screen does for its keys, each hand one thing the screen
// already does for a press on a control of its own.
export interface ChatHands {
  // Send's own press, with what the list had drawn taken first; and the same, after which the screen goes on once the send was taken.
  send: () => void;
  sendAndNext: () => void;
  // Goes on from the chat, as Next does.
  next: () => void;
  // Puts the focus in the composer, and says whether it did: false where the screen has none.
  compose: () => boolean;
  // Opens the pane of the chat's session, as the bar's Pane does, and says whether it did: false for a chat with no pane session.
  pane: () => boolean;
  // Done for now's own press, or Mark read's on an item that is no chat by its id.
  leave: () => void;
  // The strip's Undo.
  undo: () => void;
  // Closes what stands over the chat, a pinned question's sheet, else the confirmation, else the bar's menu, and says whether anything stood.
  shut: () => boolean;
  // Sends the sheet that is open, as its Send button does, and says whether a sheet with a Send was open.
  sendSheet: () => boolean;
  // Takes the focus out of the composer, and says whether the composer had it.
  blur: () => boolean;
  // The way back.
  back: () => void;
}

// What stands between a chat's screen and its keys, read at the press.
export interface ChatScreenState {
  // Which control stands under the composer, by its type; null before the chat has its model.
  bottom: "send" | "doneForNow" | "next" | "needsPane" | null;
  // What stands over the chat, as core's record says (ChatOver's `kind`): nothing, the confirmation hera asks for, a pinned question's sheet, or the bar's menu.
  over: "none" | "confirm" | "sheet" | "menu";
}

// What a chat's screen does with the action `action` of the key map (section
// 8's Chat row), while it is in front and `state` is as the press finds it,
// done by the screen's `hands`; it says whether the key was taken.
//
// Before the chat has its model only Escape is taken, and goes back.
//
// Under what stands over the chat only Escape is the chat's, and closes it:
// the sheet first, else the confirmation is cancelled, else the bar's menu
// is shut. The send key is then never the composer's: under a pinned
// question's sheet it is that sheet's Send, taken where the sheet has one,
// and under the confirmation and under the menu it is nothing, so that
// Return with Cmd confirms no command.
//
// Otherwise:
//
// - send, sendAndNext: Send's own press, while the bottom offers Send; for
//   the second the screen then goes on once that send was taken. Nothing
//   while the composer is empty or the chat takes no text.
// - next: goes on, as Next does, marking nothing.
// - chat: the focus goes to the composer, where the chat takes text.
// - pane: the pane of the chat's session.
// - markReadOrDone: Done for now's press, where the screen shows it: under
//   an empty composer that offers it, and under a bar that needs the pane.
// - undo: the strip's Undo.
// - escape: the focus leaves the composer when it has it; else, back.
//
// No other action is a chat's: no key answers a question pinned over the
// composer, and a chat has no previous item, no row to open, no Reply and no
// context to page.
export function chatKey(action: KeyAction, state: ChatScreenState, hands: ChatHands): boolean {
  if (state.bottom === null) {
    if (action.type !== "escape") return false;
    hands.back();
    return true;
  }
  if (state.over !== "none") {
    if (action.type === "escape") {
      hands.shut();
      return true;
    }
    return action.type === "send" && state.over === "sheet" && hands.sendSheet();
  }
  switch (action.type) {
    case "send":
      if (state.bottom !== "send") return false;
      hands.send();
      return true;
    case "sendAndNext":
      if (state.bottom !== "send") return false;
      hands.sendAndNext();
      return true;
    case "next":
      hands.next();
      return true;
    case "chat":
      return state.bottom !== "needsPane" && hands.compose();
    case "pane":
      return hands.pane();
    case "markReadOrDone":
      if (state.bottom !== "doneForNow" && state.bottom !== "needsPane") return false;
      hands.leave();
      return true;
    case "undo":
      hands.undo();
      return true;
    case "escape":
      if (!hands.blur()) hands.back();
      return true;
    default:
      return false;
  }
}

// What the Fleet's list does for its keys, each hand one thing the list
// already does.
export interface FleetHands {
  // Selects the row, gives it the focus and brings it into view.
  select: (target: FleetRowTarget) => void;
  // Opens the row, as its control does.
  open: (target: FleetRowTarget) => void;
  // Asks for the chat with the session, or the steward's session, of `of`, and says whether it did: false where there is no session to chat with.
  chat: (of: FleetShown) => boolean;
  // Opens the pane of `of`'s session, and says whether it did: false where it has none.
  pane: (of: FleetShown) => boolean;
  // The way back from the screen on top.
  back: () => void;
  // Escape in the list's search field: clears its words where `clear`, and else takes the focus out of the field.
  search: (clear: boolean) => void;
  // The strip's Undo.
  undo: () => void;
}

// What a key came to on the Fleet (core's fleetKeyEffect), done by the
// list's `hands`; it says whether the key was taken.
//
// - select, open: the row is selected, or opened.
// - chat, pane: the chat or the pane of the session John reads, and nothing,
//   the key not taken, where there is none to open.
// - back: the screen on top goes back.
// - search: the search field is cleared, or left. The key is taken either
//   way: the list does both itself, so that a browser's own clearing of a
//   search field is not relied on, and the detail beside the list stands.
// - undo: the strip's Undo.
//
// A key that came to nothing is not taken; nor is the inspector's, which is
// not offered beside the Fleet, whose detail already shows the session.
export function fleetKey(effect: FleetKeyEffect, hands: FleetHands): boolean {
  if (effect === null) return false;
  switch (effect.type) {
    case "select":
      hands.select(effect.target);
      return true;
    case "open":
      hands.open(effect.target);
      return true;
    case "chat":
      return hands.chat(effect.of);
    case "pane":
      return hands.pane(effect.of);
    case "back":
      hands.back();
      return true;
    case "search":
      hands.search(effect.clear);
      return true;
    case "undo":
      hands.undo();
      return true;
    case "inspector":
      return false;
  }
}

// What a side screen does for its keys, each hand one thing the screen
// already does for a press on a control of its own.
export interface SideHands {
  // Opens the chat with the screen's session, as its Chat does, and says whether it did: false where the screen has none to chat with.
  chat: () => boolean;
  // Opens the pane of the screen's session, as its Pane does, and says whether it did: false where the screen has none.
  pane: () => boolean;
  // The way back to the screen under this one.
  back: () => void;
  // The strip's Undo.
  undo: () => void;
  // Closes the sheet that is open over the screen, and says whether one was.
  shut: () => boolean;
  // Sends the sheet that is open, as its Send button does, and says whether a sheet with a Send was open; a screen that has no sheet gives none.
  send?: () => boolean;
}

// The action `action` of the key map on a side screen (S11; section 8), a
// session's detail, a steward's, a topic or the pane, done by the screen's
// `hands`; it says whether the key was taken.
//
// - chat, pane: what the screen's Chat and its Pane open, and nothing, the
//   key not taken, where the screen has none.
// - undo: the strip's Undo.
// - escape: the open sheet is closed; with none open, back.
// - send: the open sheet's Send, as its button's press, wherever in the
//   sheet the focus is; the key is taken where a sheet with a Send is open,
//   and is the browser's otherwise, as on a screen that has no sheet.
//
// No other action is a side screen's: J, K, Return and O are the list's
// beside it, and it has no answer to give.
export function sideKey(action: KeyAction, hands: SideHands): boolean {
  switch (action.type) {
    case "chat":
      return hands.chat();
    case "pane":
      return hands.pane();
    case "undo":
      hands.undo();
      return true;
    case "escape":
      if (!hands.shut()) hands.back();
      return true;
    case "send":
      return hands.send?.() === true;
    default:
      return false;
  }
}

// What the History's list does for its keys, each hand one thing the list
// already does.
export interface HistoryHands {
  // Selects the row of the item, gives it the focus and brings it into view.
  select: (id: string) => void;
  // Opens the row of the item, as its control does.
  open: (id: string) => void;
  // The strip's Undo.
  undo: () => void;
  // Closes the question asked before `D-n undo`, as its Cancel does.
  cancel: () => void;
  // Empties the search field and takes the focus out of it.
  leaveSearch: () => void;
  // Puts the focus in the search field, and says whether it did: false where no field is drawn.
  search: () => boolean;
}

// What a key came to on the History (core's historyKeyEffect), done by the
// list's `hands`; it says whether the key was taken.
//
// - select, open: the row is selected, or opened.
// - undo: the strip's Undo.
// - cancel: the question asked before `D-n undo` is closed.
// - leaveSearch: the search field is emptied and left. The list does both
//   itself, so that a browser's own clearing of a search field is not
//   relied on.
// - search: the focus goes to the search field, and the key is the
//   browser's where there is none.
//
// A key that came to nothing is not taken: Escape with nothing to close and
// the focus outside the search field among them, the History having no way
// back of its own.
export function historyKey(effect: HistoryKeyEffect, hands: HistoryHands): boolean {
  if (effect === null) return false;
  switch (effect.type) {
    case "select":
      hands.select(effect.id);
      return true;
    case "open":
      hands.open(effect.id);
      return true;
    case "undo":
      hands.undo();
      return true;
    case "cancel":
      hands.cancel();
      return true;
    case "leaveSearch":
      hands.leaveSearch();
      return true;
    case "search":
      return hands.search();
    default:
      return false;
  }
}

// What Escape closes first on the stream (section 8), of what stands there
// at the press: a sheet over the list, the review's or in one column the
// filter's; a row's menu; the filter's panel beside a detail; and Select,
// while notices are being picked. The first of the four that stands is
// closed, in that order; one of the first three stands at a time
// (stream/over.ts). With none of them the key is not the stream's: `back`,
// and it is left to what lies behind.
export function escapeOrder(p: { sheet: boolean; menu: boolean; panel: boolean; select: boolean }): "sheet" | "menu" | "panel" | "select" | "back" {
  if (p.sheet) return "sheet";
  if (p.menu) return "menu";
  if (p.panel) return "panel";
  return p.select ? "select" : "back";
}

// The ids Select's write names (C3.3): the picks, `picked`, in the list's
// order, `rows` being the ids of the rows a pick is of as the list holds
// them now. A pick whose row is no longer drawn is left out.
export function pickedIds(picked: ReadonlySet<string>, rows: readonly string[]): string[] {
  return rows.filter((id) => picked.has(id));
}

// The notices among the stream's items, by id: the rows a pick is of.
function noticeIds(rows: readonly Item[]): string[] {
  return rows.flatMap((item) => (item.kind === "notice" ? [item.id] : []));
}

// The batch the picks make, of the stream's items `rows` in the list's
// order: the ids one write names, the picked notices' (pickedIds), a batch's
// most at the most (C3.3); null where they make none, which core says of the
// items themselves (canBatch). Of more picks than a batch takes, the first
// in the list's order are the batch and the rest wait for the next (the
// parity plan's decision 11): picksAfter keeps them picked.
export function pickedBatch(picked: ReadonlySet<string>, rows: readonly Item[]): string[] | null {
  const ids = new Set(pickedIds(picked, noticeIds(rows)).slice(0, MOST_IN_A_BATCH));
  return canBatch(rows.filter((item) => ids.has(item.id))) ? [...ids] : null;
}

// What is picked once the write of the batch `sent` has its answer: `picked`
// is the picks as they stand then, null where John has ended Select
// meanwhile, and `rows` the stream's items then. Null ends Select.
//
// Select ends only once hera holds the write, `held`. A batch that hera
// refused, that did not reach it, or whose answer could not be read leaves
// every pick as it was, under the line the flow shows for it, so that
// nothing John picked is dropped unsent. Once the write is held, the notices
// it named are picked no more; what is still picked and still drawn, the
// picks past a batch's most and any made while the write was out, stays
// picked with Select open, and with nothing left Select ends.
export function picksAfter(picked: ReadonlySet<string> | null, rows: readonly Item[], sent: readonly string[], held: boolean): ReadonlySet<string> | null {
  if (picked === null || !held) return picked;
  const gone = new Set(sent);
  const rest = pickedIds(picked, noticeIds(rows)).filter((id) => !gone.has(id));
  return rest.length === 0 ? null : new Set(rest);
}
