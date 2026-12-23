// What the app's two sheets draw and do (the design, section 8; S11; the
// look-and-feel addendum, section 7): the key help as the sheet of `?`
// shows it (keyHelpScreen); what the command palette finds of the page as
// it stands (paletteFound), and the palette as one value (paletteScreen);
// and what taking an entry of the palette comes to (takeEntry). Of
// KeyMapView.swift and CommandPaletteView.swift, which are views, what the
// view decided. The components draw these and decide nothing.
//
// Where this differs from the native views: the key help is the map's own
// (keyHelp of keyMap.ts), grouped by the screen a key acts on, where the
// native sheet drew a table kept beside the map; and a conductor's chat
// that hera refuses says so on the page's notice, the palette having closed
// with the choice, where the native palette stayed open with the fleet's
// line inside it.
//
// Nothing here is kept, and nothing is stored. The key help is made anew at
// each call. What the palette finds is made anew at each drawing, of the
// fleet's snapshot as its model holds it and of the stream's rows, so that
// a title the fleet served, a Positron session's among them, goes from the
// palette when the model drops it at a purge (C1.6); and an item is listed
// under the title its row draws, so that the palette shows nothing of a
// withheld Positron item that its row does not.
import * as L from "../lines";
import { keyChat } from "../side/fleetScreen";
import { openFleetChat, openPanelItem, stateFor } from "../side/screens";
import type { LocalState } from "../stream/local";
import { presentRow } from "../stream/row";
import type { FleetSnapshot } from "../wire/fleet";
import type { Item } from "../wire/item";
import type { JsonValue } from "../wire/json";
import { keyHelp } from "./keyMap";
import type { ChatAsker } from "./openChat";
import type { KeyAction, KeyContext, KeyHelpGroupName } from "./keyMap";
import { actionTitle, offeredOn, paletteEntries, sectionTitle } from "./palette";
import type { PaletteEntry, PaletteSection, PaletteTarget } from "./palette";
import type { Route } from "./routes";
import type { InboxSession } from "./session";

// The key help

// A group's heading in the key help, each a member of lines.ts.
export function groupTitle(group: KeyHelpGroupName): string {
  switch (group) {
    case "anywhere": return L.keysAnywhere;
    case "stream": return L.keysStream;
    case "item": return L.keysItem;
    case "chat": return L.keysChat;
    case "fleet": return L.keysFleet;
    case "pane": return L.keysPane;
  }
}

// One binding as the key help draws it: its presses, each as its key's cap
// reads (keyCap of lines.ts), one for a key and two for `G` then a letter;
// the name of what it does; and `id`, by which a list of a group's rows
// tells them apart.
export interface KeyHelpRowView { id: string; caps: string[]; action: string }

// A group as the key help draws it: its name under the map, its heading, and its rows in the map's order.
export interface KeyHelpGroupView { group: KeyHelpGroupName; title: string; rows: KeyHelpRowView[] }

// The key help as the sheet of `?` draws it: the map's own help (keyHelp),
// group for group and row for row, with nothing added and nothing left out,
// so that there is no second list to drift (the addendum, section 7); but
// for Flag's key where hera has no flag, an earlier gateway (`flags`; J272).
// Each call gives a screen of its own.
export function keyHelpScreen(flags: boolean): KeyHelpGroupView[] {
  return keyHelp().map(({ group, rows }) => ({
    group, title: groupTitle(group),
    rows: rows.filter((row) => flags || row.action.type !== "flag").map((row) => {
      const caps = row.presses.map((press) => L.keyCap(press.key, press)), action = actionTitle(row.action);
      return { id: caps.join(" ") + " " + action, caps, action };
    }),
  }));
}

// The palette

// What the palette finds among: the text in its field; the screen in front
// under the key map's name for it, null where none takes keys; whether Back
// goes somewhere from where the page stands (`backGoes`, the root's to say:
// backGoes of ui/keys.ts); the fleet's snapshot as its model holds it, null
// before its first read and after a purge, and whether Resume all has a goal
// of it to resume (`InboxSession.resumable`); the stream's rows, with the
// device's own marks on them; and the clock and the zone a row is read at.
export interface PaletteShown {
  query: string; screen: KeyContext["screen"] | null; backGoes: boolean; snapshot: FleetSnapshot | null; resumable: boolean; rows: readonly Item[]; local: LocalState;
  nowMs: number; timeZone: string;
}

// What the palette lists (paletteEntries of palette.ts) for what is shown:
// the actions the key map has a key for on the screen in front (offeredOn),
// Back among them only where it goes somewhere and Flag only where hera has
// the flag (`LocalState.flags`; J272), and none with no screen in front; Resume all goals, on every screen, while there is one; the
// snapshot's conductors and its sessions, and neither while no snapshot is
// held; and the stream's rows, each under the title its row draws
// (presentRow), so `Positron item` for a withheld one.
export function paletteFound(p: PaletteShown): PaletteEntry[] {
  const screen = p.screen;
  return paletteEntries({
    query: p.query,
    offered: (action) => screen !== null && (action.type !== "flag" || p.local.flags === true) && offeredOn(action, screen, p.backGoes), resumable: p.resumable,
    conductors: (p.snapshot?.conductors ?? []).map((conductor) => ({ name: conductor.name, sessionId: conductor.session_id })),
    sessions: (p.snapshot?.sessions ?? []).map((session) => ({ id: session.id, title: session.title, host: session.host })),
    items: p.rows.map((item) => ({ id: item.id, title: presentRow(item, p.local, p.nowMs, p.timeZone).title })),
  });
}

// One entry as the palette draws it: its id, its title, what stands under the title or null for nothing, and whether it is the one Return takes.
export interface PaletteEntryView { id: string; title: string; detail: string | null; highlighted: boolean }

// A section as the palette draws it: its name, its heading, and its entries in the order found.
export interface PaletteSectionView { section: PaletteSection; title: string; entries: PaletteEntryView[] }

// The palette as one value: why the fleet's last read failed, as its model
// says it, null for no line; the sections, in the palette's order; and the
// ids of every entry in the order drawn, which the arrows move over.
export interface PaletteScreenModel { line: string | null; sections: PaletteSectionView[]; ids: string[] }

// The palette's sections, in the order it lists them.
const SECTIONS: readonly PaletteSection[] = ["actions", "conductors", "sessions", "items"];

// The palette of `found`, what it has found in the order found, with the
// entry of the id `highlighted` as the one Return takes, null for none, and
// `line` the fleet's own. A section with no entry is left out.
export function paletteScreen(found: readonly PaletteEntry[], highlighted: string | null, line: string | null): PaletteScreenModel {
  const sections = SECTIONS.map((section) => ({
    section, title: sectionTitle(section),
    entries: found.filter((entry) => entry.section === section).map((entry) => ({ id: entry.id, title: entry.title, detail: entry.detail, highlighted: entry.id === highlighted })),
  }));
  return { line, sections: sections.filter((section) => section.entries.length > 0), ids: found.map((entry) => entry.id) };
}

// Does what taking the entry of `target` does, the palette having closed
// (S11; section 8).
//
// - An action goes to `act`, the page's one hand for actions, for a key and
//   for the palette alike.
// - Resume all goals is the session's own press for all (J266), and he
//   stays where he stands.
// - A session's detail is pushed over the Fleet, by the session's id alone.
// - A conductor's chat is asked for as the Fleet's own C asks for it
//   (openFleetChat of side/screens.ts), for the conductor the fleet lists
//   with that session now (keyChat): one it lists no more, as after a purge,
//   has nothing asked of hera. A refusal's line goes to the session's
//   passing line, the page's notice.
// - An item's screen is pushed at its tag's path with its id and nothing
//   else, the tag had of the session (openPanelItem), whose line it is where
//   none can be had.
//
// The last two wait for hera, and arrive only while the page still stands
// where it stood at the asking (`shownNow`: standsAt of over.ts), so that
// neither comes over a root or a screen John went to meanwhile; a chat,
// besides, only while the page may show text.
export async function takeEntry(target: PaletteTarget, p: {
  session: ChatAsker & Pick<InboxSession, "fleet" | "shows" | "heldChatPushed" | "resumeAll">; act: (action: KeyAction) => void; shownNow: () => string | null;
  push: (to: Route, state: JsonValue) => void;
}): Promise<void> {
  switch (target.type) {
    case "action":
      p.act(target.action);
      return;
    case "resumeAll":
      p.session.resumeAll();
      return;
    case "session":
      p.push({ name: "fleet" }, { ...stateFor({ type: "session", id: target.sessionId }) });
      return;
    case "conductor": {
      const fleet = p.session.fleet;
      const conductor = fleet.state.get().snapshot?.conductors.find((one) => one.session_id === target.sessionId) ?? null;
      const chat = conductor === null ? null : keyChat(fleet, { type: "steward", name: conductor.name });
      if (chat !== null) await openFleetChat(p.session, chat, p.shownNow, p.push);
      return;
    }
    case "item":
      await openPanelItem(p.session, target.itemId, p.shownNow, p.push, null, () => undefined);
  }
}
