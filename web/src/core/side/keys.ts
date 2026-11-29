// Which screen holds the keys beside the Fleet's screens, what a key comes to
// there, and the selected row of the Fleet's list (S11, "one screen holds
// the keys"; section 8's Fleet row: J, K, O, C, P). Of App/SplitColumns.swift,
// carried: `ListScreen`, `DetailTop`, `Keys` and `keys(list:top:compact:)`,
// `chatArrives`, and its `selection` for the Fleet's one selected row.
//
// What is not carried: `Keys.shape` and `escapeGoesBack`, and the detail
// column's path. Natively a screen went back by its stack, by its own
// dismissal or not at all, by the shape of the window; here the browser's
// history is the one stack, and Escape is Back wherever the entry on top was
// pushed, at any width, but in the Fleet's search field, where it is the
// field's.
//
// This file says what a key comes to and does none of it: the screen that
// takes the effect sets the selection, pushes the row's screen, asks for the
// chat or opens the pane. Which keys are pressed at all is the key map's
// (keyAction, with the screen `fleet`, and with the screen `pane` while a
// pane is on top).
import type { KeyAction } from "../app/keyMap";
import type { Layout } from "../app/layout";
import type { Route } from "../app/routes";
import { Cell } from "../observe";
import type { SideScreen } from "./screens";
import { chatAndPane, keyRowTarget, sameTarget } from "./sections";
import type { FleetRowTarget } from "./sections";
import { shownKey } from "./shown";
import type { FleetShown } from "./shown";

// The kind of an item that is a chat, the wire's own string (wire/enums.ts): its screen is the chat's.
const CHAT_KIND = "chat";

// The screen the list's place shows, as the keys take it: the stream, the
// Fleet's table and the history are lists the keys move over.
export type ListScreen = "stream" | "fleet" | "history";

// The screen on top of the detail, as the keys take it: none while nothing
// is there; an item's screen or a chat's; a session's detail, by the
// session's id, or a steward's, by the steward's name; a topic; or the pane,
// which natively was `other`, any other screen, and is named as itself
// since the key map knows it as a screen of its own (keyAction's `pane`).
export type DetailTop = { type: "none" } | { type: "item" } | { type: "chat" } | { type: "session"; id: string } | { type: "steward"; name: string }
  | { type: "topic" } | { type: "pane" };

// What is on top of the detail on the route `route`: a side screen on top,
// `side`, decides, whatever lies under it, a session's detail, a steward's,
// a topic and the pane each as itself. With none, an item's route shows an
// item's screen, a chat's where the item's kind, `itemKind`, is a chat's,
// and an item's own for every other kind and while the page has not read the
// item yet (null). Every other route has nothing there.
export function detailTopOf(route: Route["name"], side: SideScreen | null, itemKind: string | null): DetailTop {
  if (side !== null) {
    switch (side.type) {
      case "pane": return { type: "pane" };
      case "session": return { type: "session", id: side.id };
      case "steward": return { type: "steward", name: side.name };
      case "topic": return { type: "topic" };
    }
  }
  if (route !== "item") return { type: "none" };
  return itemKind === CHAT_KIND ? { type: "chat" } : { type: "item" };
}

// Who holds the keys (S11), so that one screen does.
export interface KeyHolder {
  // Whether the list holds the keys. Else the screen on top does, where it takes any.
  listHolds: boolean;
  // The session or the steward whose detail is on top while the list holds
  // the keys: the list's C and P go to it. Null while the list does not hold
  // them, and while no such detail is on top.
  target: FleetShown | null;
}

// Who holds the keys, by the screen on top of the detail, `top`, beside the
// list `list`, in the layout `layout`.
//
// In the one column the screens are a stack: the list holds the keys only
// while nothing lies over it, the screen in front holds its own, and there
// is no target.
//
// Beside a detail, an item's screen or a chat's on top holds them itself.
// Under any other screen there, a session's detail, a steward's, a topic,
// the pane, and with nothing there, the list beside it holds them: J, K,
// Return and O act on the list, and C and P go to the session or the steward
// whose detail is on top, beside the stream as beside the Fleet. The
// history's list holds J, K, Return and O at every width while nothing lies
// over it; a screen on top of the history holds its own, and there is no
// target: no row of the history is a session's.
export function keyHolder(list: ListScreen, top: DetailTop, layout: Layout): KeyHolder {
  if (layout === "one" || list === "history") return { listHolds: top.type === "none", target: null };
  if (top.type === "item" || top.type === "chat") return { listHolds: false, target: null };
  if (top.type === "session") return { listHolds: true, target: { type: "session", id: top.id } };
  if (top.type === "steward") return { listHolds: true, target: { type: "steward", name: top.name } };
  return { listHolds: true, target: null };
}

// Whether a chat that a key of the list asked hera for still arrives once
// hera has answered (S11): only if the detail still shows on top what it
// showed when the key was pressed, `asked`, so that a chat asked beside one
// screen never comes over another that John has opened meanwhile. Each
// names what was on top, null for nothing there.
export function chatArrives(asked: string | null, shown: string | null): boolean {
  return asked === shown;
}

// The selected row of the Fleet's list: a tab's own, held in memory, and by
// the row's identifier alone.
export class FleetSelection {
  // The row selected; null while none is.
  readonly selected = new Cell<FleetRowTarget | null>(null);

  // Selects the row `target`, or none. The row already selected stays as it
  // is, and its listeners are told nothing.
  select(target: FleetRowTarget | null): void {
    if (sameTarget(this.selected.get(), target)) return;
    this.selected.set(target);
  }

  // The selection once the list draws `rows` and the detail shows `detail`:
  // kept while its row is drawn, and while the detail still shows what it
  // selected, as when a search has hidden the row of the session John reads;
  // let go otherwise, so that no key acts on a row he cannot see. `detail`
  // is null in the one column and while the detail shows none of the fleet.
  //
  // Nothing is let go while the list is drawn of no snapshot (`held` false):
  // before the first read, and after a purge, no row is drawn whatever the
  // fleet holds, and a purge between a row's opening and the way back would
  // else cost John the selected row. No key acts on a row that is not drawn
  // meanwhile (keyRowTarget, chatAndPane), and the first snapshot held lets
  // go of a row that has gone.
  follow(rows: readonly FleetRowTarget[], detail: FleetShown | null, held: boolean): void {
    const selected = this.selected.get();
    if (selected === null || !held) return;
    if (rows.some((row) => sameTarget(row, selected))) return;
    if (detail !== null && shownKey(detail) === shownKey(selected)) return;
    this.selected.set(null);
  }
}

// What a key comes to on the Fleet's screens; null for a key that does
// nothing there.
//
// - select: the row `target` becomes the selected one, takes the focus and
//   is brought into view.
// - open: the row `target` is opened: its session's detail, its steward's or its topic.
// - chat: a chat is asked for with the session, or the steward's session, of `of`.
// - pane: the pane of `of`'s session is opened; a steward has none, which is the screen's to say.
// - back: the screen on top goes back to the one under it.
// - search: Escape in the list's search field, which is the field's own: its
//   words are cleared where `clear`, and else the field is left.
// - undo: John's latest write is undone within its hold.
// - inspector: the inspector's key; whether it is taken is inspectorOffered's.
export type FleetKeyEffect = { type: "select"; target: FleetRowTarget } | { type: "open"; target: FleetRowTarget } | { type: "chat"; of: FleetShown }
  | { type: "pane"; of: FleetShown } | { type: "back" } | { type: "search"; clear: boolean } | { type: "undo" } | { type: "inspector" } | null;

// How the Fleet's search field stands at a press: it has the focus and holds
// words, it has the focus and is empty, or, null, it has not the focus.
export type FleetSearch = "words" | "empty" | null;

// How the search field stands, by whether it has the focus, `focused`, and
// the words the list keeps for it, `query`: any text is words, spaces among
// them, since the field shows them.
export function fleetSearch(focused: boolean, query: string): FleetSearch {
  if (!focused) return null;
  return query === "" ? "empty" : "words";
}

// The session or the steward John reads on a detail, which C and P act on
// whatever row is selected: the holder's target, the detail beside the list
// that holds the keys; else the session or the steward on top, which holds
// its own keys, as in the one column and over the history. Null with
// neither.
function detailRead(p: { holder: KeyHolder; top: DetailTop }): FleetShown | null {
  if (p.holder.target !== null) return p.holder.target;
  if (p.top.type === "session") return { type: "session", id: p.top.id };
  if (p.top.type === "steward") return { type: "steward", name: p.top.name };
  return null;
}

// What `action` comes to, with `holder` holding the keys, `top` on top of
// the detail, the list drawing `rows` with `selected` selected, `pushed`
// saying whether the entry on top is a side screen's, pushed over another,
// `seen` saying whether a row of the list stands within the scroller's box
// as the page stands at the press, which is the screen's to read, a row
// that is not drawn being not seen, and `search` saying how the list's
// search field stands (fleetSearch).
//
// - J and K (`next`, `previous`) select the row after and before the
//   selected one, and Return and O (`open`) open the selected row, each only
//   while the list holds the keys. With none selected, or one the list no
//   longer draws, each goes to the first row, so that Return opens no row
//   John has not seen selected. Past either end, and with no row drawn,
//   nothing.
// - C and P (`chat`, `pane`) act on the session or the steward John reads
//   on a detail (detailRead), whatever the selected row's place; and with
//   neither there, while the list holds the keys, on the selected session's
//   row while the list draws it (chatAndPane): with nothing on top, and
//   beside a pane or a topic. Nothing with none.
// - Wherever O, C or P would act on the list's selected row, it acts only
//   where John sees that row (`seen`), and so does Return where it comes
//   here as `open`, with the focus on no control. On a row out of view,
//   scrolled away or moved by a sort or a snapshot, the key comes to
//   `select` of that row, whose hand gives it the focus and brings it into
//   view: that press opens nothing and asks hera for nothing, and the next
//   one acts. Return on a focused control, a row's own among them, never
//   comes here: it is that control's own press (`pressesControl` of
//   ui/keys.ts), and is not held to this rule.
// - Escape in the search field is the field's, in the chat's order for its
//   composer: with words in it they are cleared, and from an empty field the
//   focus is taken; neither goes back, whatever stands beside the list. Only
//   with the focus outside the field is Escape Back, while `pushed`, whoever
//   holds the keys. So beside a detail the first Escape empties the search,
//   the second leaves it and the third goes back.
// - Z and I are themselves.
//
// Every other action comes to nothing: no key of an item's answers, its
// Reply or its context acts on a screen of the fleet.
export function fleetKeyEffect(action: KeyAction, p: { holder: KeyHolder; top: DetailTop; rows: readonly FleetRowTarget[]; selected: FleetRowTarget | null;
  pushed: boolean; seen: (target: FleetRowTarget) => boolean; search: FleetSearch }): FleetKeyEffect {
  switch (action.type) {
    case "next":
    case "previous":
    case "open": {
      if (!p.holder.listHolds) return null;
      const target = keyRowTarget(p.rows, action.type, p.selected);
      if (target === null) return null;
      return action.type === "open" && sameTarget(target, p.selected) && p.seen(target) ? { type: "open", target } : { type: "select", target };
    }
    case "chat":
    case "pane": {
      const read = detailRead(p);
      if (read !== null) return { type: action.type, of: read };
      const of = p.holder.listHolds ? chatAndPane(p.rows, p.selected, null) : null;
      if (of === null || p.selected === null) return null;
      return p.seen(p.selected) ? { type: action.type, of } : { type: "select", target: p.selected };
    }
    case "escape":
      if (p.search !== null) return { type: "search", clear: p.search === "words" };
      return p.pushed ? { type: "back" } : null;
    case "undo": return { type: "undo" };
    case "inspector": return { type: "inspector" };
    default: return null;
  }
}
