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
import type { HistoryState } from "../app/routes";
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

// What `screen` shows of the fleet, as the fleet's model is told it: a
// session's detail, a steward's or a topic. Null for a pane, which reads its
// session's pane and nothing of the fleet, and for no screen.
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
