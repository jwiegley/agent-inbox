// The fleet's screens that are pushed over another, as an entry of the
// history names them (section 8; D17, P9): the pane of a session, a session's
// detail, a steward's detail and a topic. Natively these were destinations of
// SwiftUI's navigation path; here the browser's history is the stack, and an
// entry's state says which screen it is of.
//
// A state names its screen by identifiers of C0.5 alone, a session's id, a
// steward's name or a topic's channel, and by the client's own word `view`
// for which of a session's two screens it is. Nothing a session or John
// wrote is in one: no host, title, reason or said line. Every state made
// here passes cleanHistoryState unchanged, and is one of a pushed screen
// (pushedOver of app/routes.ts), so that the way back from it is the
// browser's own Back.
//
// How such a screen is opened is not said here: every open is a push, of a
// row of the Fleet's list as of a row of the stream's, and what a push comes
// to is pushStep's.
//
// And the chat that a row of the Fleet's list or a detail opens (S7.8, S11;
// C3.4): one function for the key and the button alike (openFleetChat),
// which asks by the one opener of every list (app/openChat.ts), with
// the name of what stands on top that its arrival is judged by (topKey); the
// item a panel of a detail opens by its title (openPanelItem), and which
// item a side screen stands over, for a title that is the way back to it
// (itemUnder); and the control that opened a pushed screen, as it is found
// again when the screen has gone (openerMark, openerAmong).
import { openChatFromList } from "../app/openChat";
import type { ChatAsker } from "../app/openChat";
import type { HistoryState, Route } from "../app/routes";
import type { InboxSession } from "../app/session";
import type { JsonValue } from "../wire/json";
import type { FleetKeyTarget } from "./detailScreens";
import { chatArrives } from "./keys";
import type { FleetShown } from "./shown";

// A screen pushed over another: the pane of the session `sessionId`; the
// detail of the session `id`; the detail of the steward `name`; or the topic
// of `channel`, without the `+`.
export type SideScreen = { type: "pane"; sessionId: string } | { type: "session"; id: string } | { type: "steward"; name: string } | { type: "topic"; channel: string };

// The screen `state` names (as cleanHistoryState gave it), read in this
// order: the word `pane` with a session's id, that session's pane; the word
// `session` with one, that session's detail; a steward's name, its detail; a
// topic's, the topic. Null for any other state: one that holds nothing, an
// item's own, a word with no session's id, and a session's id with no word
// for its screen.
export function sideScreenOf(state: HistoryState): SideScreen | null {
  if (state.session_id !== undefined && state.view === "pane") return { type: "pane", sessionId: state.session_id };
  if (state.session_id !== undefined && state.view === "session") return { type: "session", id: state.session_id };
  if (state.steward !== undefined) return { type: "steward", name: state.steward };
  if (state.topic !== undefined) return { type: "topic", channel: state.topic };
  return null;
}

// The state that names `screen`, and holds nothing else of it.
//
// A pane's also keeps the id of the item whose screen it is pushed over,
// where `under`, the entry it is pushed from, has one: the state W2 pushes
// for an item's pane, by which the item's screen under it knows its own.
// Nothing else of `under` is carried, and nothing of it for any other screen.
export function stateFor(screen: SideScreen, under?: HistoryState): HistoryState {
  switch (screen.type) {
    case "pane":
      return under?.item_id === undefined ? { v: 1, session_id: screen.sessionId, view: "pane" } : { v: 1, item_id: under.item_id, session_id: screen.sessionId, view: "pane" };
    case "session": return { v: 1, session_id: screen.id, view: "session" };
    case "steward": return { v: 1, steward: screen.name };
    case "topic": return { v: 1, topic: screen.channel };
  }
}

// What `screen` shows of the fleet, as the fleet's model is told it by the
// screen itself: a session's detail, a steward's or a topic. Null for no
// screen, and for a pane, whose screen tells the model nothing: an open pane
// is a view of the fleet's snapshot all the same, counted by the session
// that makes its model (`openPane` of app/session.ts).
export function shownOf(screen: SideScreen | null): FleetShown | null {
  if (screen === null) return null;
  switch (screen.type) {
    case "pane": return null;
    case "session": return { type: "session", id: screen.id };
    case "steward": return { type: "steward", name: screen.name };
    case "topic": return { type: "topic", channel: screen.channel };
  }
}

// The screen that shows `shown`: the session's detail, the steward's or the
// topic. Null for the Fleet itself, which is a root and no screen pushed over
// another.
export function screenOf(shown: FleetShown): SideScreen | null {
  switch (shown.type) {
    case "fleet": return null;
    case "session": return { type: "session", id: shown.id };
    case "steward": return { type: "steward", name: shown.name };
    case "topic": return { type: "topic", channel: shown.channel };
  }
}

// What stands on top beside the Fleet's list, as a chat's arrival compares
// it (chatArrives): `list` for nothing there, and each screen by its kind and
// its identifier, so that no two read alike. The screen that asks for a chat
// gives this while it stands, and null once it has gone.
export function topKey(screen: SideScreen | null): string {
  if (screen === null) return "list";
  switch (screen.type) {
    case "pane": return "pane:" + screen.sessionId;
    case "session": return "session:" + screen.id;
    case "steward": return "steward:" + screen.name;
    case "topic": return "topic:" + screen.channel;
  }
}

// Opens the chat of `target`, a session's or a steward's session's, from the
// Fleet's list or from a detail, and pushes the chat's screen (S7.8, S11).
//
// hera is asked by the one opener of a chat asked from a list
// (openChatFromList of app/openChat.ts), as the Fleet's: it asks through
// the fleet's model, which always asks hera, and asks nothing for a target
// with no session. No chat comes with the line to show, which that opener
// puts on the session's passing line, the page's notice: hera's refusal as
// it stands, the connection's line, or, for a target with no session, that
// it has none to chat with. A chat whose path cannot be had puts the line
// the session gives for it there too, as it is given (`tagOf`): hera's own
// line for a read it refused for its rate, a second time or with a long
// wait, and else that the item opens when hera answers. The read for the
// path is one of the session's whole reads, so the chat's screen that then
// opens is served by it.
//
// Each of the two waits may last seconds. So what stood on top when the chat
// was asked for is noted first (`shownNow`: topKey's name, or null once the
// asking screen has gone), and only with every wait behind it is it judged
// whether the chat still arrives (chatArrives): what was on top is on top
// still, and the page may show text (`shows`), so that a call that comes
// back once the page is hidden pushes no chat that would read Positron text
// after the purge. The chat is then pushed at its own tag's path with its id
// and nothing else, as the stream's own Chat pushes it, and as a chat that
// was not held: no held Chat's return stands over it.
export async function openFleetChat(session: ChatAsker & Pick<InboxSession, "shows" | "heldChatPushed">, target: FleetKeyTarget, shownNow: () => string | null,
  push: (to: Route, state: JsonValue) => void): Promise<void> {
  const asked = shownNow();
  const opened = await openChatFromList(session, { item: null, sessionId: target.chatSession, from: "fleet" });
  if (opened.chatId === null || !chatArrives(asked, shownNow()) || !session.shows.get()) return;
  session.heldChatPushed.set(null);
  push({ name: "item", tag: opened.tag }, { v: 1, item_id: opened.chatId });
}

// The tag of the item a side screen on `route` stands over, for a panel's
// title that is the way back to it (openPanelItem): the route's own tag on
// an item's route, while the item's screen under the side screen has that
// very item in front (`front`: what that screen says, its tag null once its
// pass has ended) or has not said yet (`front` null). Null on every other
// route; and null where the pass has moved the item's screen on to another
// item, or has ended. The item's entry follows its pass (passOwed and
// passStep of app/routes.ts, since the parity pass's Task 19), but not
// while a side screen's entry is in front, where the page cannot write the
// entry beneath, nor once the pass has ended: the route then names the item
// the pass showed before, so Back would show the item the pass is at, or
// none, and not the route's.
export function itemUnder(route: Route, front: { tag: string | null } | null): string | null {
  if (route.name !== "item") return null;
  return front === null || front.tag === route.tag ? route.tag : null;
}

// Opens the item `itemId` from the panel of a detail that draws it: the
// item's own screen, pushed at its tag's path with its id and nothing else,
// as a row of the stream opens it. The path is had of the session, which may
// have to ask hera for it: where none can be had the session's passing line
// says the line the session gives for it, as it is given (`tagOf`: hera's
// own for a read refused for its rate, else that the item opens when hera
// answers), and the screen is opened only while what stood on top when it was
// asked for (`shownNow`: topKey's name, or null once the asking screen has
// gone) stands on top still (chatArrives), so that an item asked for on one
// detail never comes over another screen.
//
// Where the detail stands over that very item, `under` its tag (itemUnder;
// null where the detail lies over no item), the open is the way back to it,
// `back`, the screen's own, and nothing is pushed: a push to the path
// already in front, with a state that is no pushed screen's, writes no entry
// (pushStep), and the detail would stay on top. That is the usual way to
// meet the panel, since a detail opened from an item's header lists that
// item.
export async function openPanelItem(session: Pick<InboxSession, "tagOf" | "line">, itemId: string, shownNow: () => string | null,
  push: (to: Route, state: JsonValue) => void, under: string | null, back: () => void): Promise<void> {
  const asked = shownNow();
  const found = await session.tagOf(itemId);
  if (found.tag === null) return session.line.set(found.line);
  const tag = found.tag;
  if (!chatArrives(asked, shownNow())) return;
  if (tag === under) return back();
  push({ name: "item", tag }, { v: 1, item_id: itemId });
}

// An element of the page as the two functions below read it: an attribute
// of its own, and the nearest element about it, itself among them, that a
// selector names. An element of the browser is one; core names none.
export interface Marked { getAttribute(name: string): string | null; closest(selector: string): Marked | null }

// What a control says of itself, by which it is found again once the screen
// it stands in was drawn anew: its test id, and the row it stands in, by the
// row's own name (shownKey), null for a control in no row. Both are the
// client's own words and identifiers of C0.5; nothing a session wrote.
export interface OpenerMark { testid: string; row: string | null }

// The row a control stands in, by the row's name; null for one in no row.
function rowAbout(control: Marked): string | null {
  return control.closest("[data-row]")?.getAttribute("data-row") ?? null;
}

// The mark of `active`, the control that has the focus as a pushed screen
// opens, which is the control that opened it; null for no element, and for
// one that says no test id, which could not be told from another.
export function openerMark(active: Marked | null): OpenerMark | null {
  const testid = active === null ? null : active.getAttribute("data-testid");
  return active === null || testid === null ? null : { testid, row: rowAbout(active) };
}

// The control of `mark` among `drawn`, the controls the page draws now: the
// first that says the same test id in the same row; null where none does, as
// when the row has gone from its list.
export function openerAmong<E extends Marked>(drawn: Iterable<E>, mark: OpenerMark): E | null {
  for (const control of drawn) if (control.getAttribute("data-testid") === mark.testid && rowAbout(control) === mark.row) return control;
  return null;
}
