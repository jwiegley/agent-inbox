// Everything the Fleet's screen draws (S10.1, S11; C10.2, C3.7), decided
// once: its own line under the frame's freshness line, the one line under
// that, the sections in their order with every row made, the sort that
// stands, the rows the keys move over, and the sessions drawn. And what the
// screen keeps between two drawings, the place a list made anew owes its
// selected row, where the sidebar's entries lead, how a column of the table
// stands, and whether the list is in front. The screen is the web's own:
// natively these were FleetView's body and its state.
//
// A component draws what these give and decides nothing. Every text here is
// a member of the lines or hera's own, passed through by the rows (rows.ts)
// and the header (header.ts); this file holds no word of its own.
//
// All of it is made from the fleet's model, which is held in memory only
// (C1.6): nothing here is stored, and nothing here changes what it was
// given. What the screen keeps (FleetKept) is John's own: an order, the
// words he seeks, the names of the hosts whose stopped groups he opened, the
// identifier of a row and where the list's scroller stood. None of it is
// hera's text, and none of it goes to a URL, an entry of the history or a
// store.
import type { Layout } from "../app/layout";
import { SETTLE_MS } from "../settle";
import * as L from "../lines";
import type { Connection, SyncState } from "../net/sync";
import { Cell } from "../observe";
import type { FleetSession } from "../wire/fleet";
import type { Health } from "../wire/health";
import { clockOld } from "./clock";
import { keyTargetOf } from "./detailScreens";
import type { ChatTarget, PaneSession } from "./detailScreens";
import type { FleetModel } from "./fleetModel";
import { headerSegments, listLine, ownSegments } from "./header";
import { FleetSelection } from "./keys";
import { conductorRow, hostLine, topicRow } from "./rows";
import type { ConductorRow, FleetRow, TopicRow } from "./rows";
import { shownOf } from "./screens";
import type { SideScreen } from "./screens";
import { keyRows, makeSections, matching, run, sameTarget, sessionsDrawn, sortOffered, sortTitle, targetOf } from "./sections";
import type { FleetRowTarget, FleetSort } from "./sections";
import type { FleetShown } from "./shown";

// What joins the segments of the Fleet's own line: a middle dot between spaces, as the freshness line's are joined.
const JOINT = " \u00B7 ";

// One section of the Fleet's list, in the order the list draws them.
//
// - needs: the sessions that wait on John, under `Needs you {n}`.
// - conductors: the director and the stewards, each with what its row opens;
//   null for a row that opens nothing.
// - topics: the topics, and `cut`, the line that says the channels' read was
//   cut, while it was.
// - host: one host's sessions under `Sessions \u00B7 {host}`, with the line
//   under its heading, null for none, and its stopped group: null for a host
//   with no stopped session, and its rows only while the group is open.
// - run: the sessions under the hosts as one run, in the sort's order.
export type FleetSection =
  | { type: "needs"; title: string; rows: FleetRow[] }
  | { type: "conductors"; title: string; rows: { row: ConductorRow; target: FleetRowTarget | null }[] }
  | { type: "topics"; title: string; rows: TopicRow[]; cut: string | null }
  | { type: "host"; title: string; name: string; line: string | null; rows: FleetRow[]; stopped: { title: string; open: boolean; rows: FleetRow[] } | null }
  | { type: "run"; rows: FleetRow[] };

// The Fleet's screen, whole.
export interface FleetScreenModel {
  // The Fleet's own line under the frame's freshness line: the header's
  // segments less the two that line says, joined. Empty with no snapshot.
  header: string;
  // The snapshot is one the device read more than 90 s ago: every value is grey. Never so without a snapshot.
  old: boolean;
  // The one line under the header; null for none.
  line: string | null;
  // The screen is drawn of a snapshot: false while none is held, before the
  // first read and after a purge, when it has no section and no row whatever
  // the fleet holds.
  held: boolean;
  sections: FleetSection[];
  // The order that stands: the one asked for where the table offers its sorts, and by host where it does not.
  sort: FleetSort;
  sortOffered: boolean;
  // The rows the keys move over, top to bottom.
  keyRows: FleetRowTarget[];
  // The id of every session the table draws a row of its own for, in the table's order.
  drawn: string[];
}

// The screen of `fleet` as it stands at `nowMs` by the device's clock.
//
// `state` and `connection` are the engine's and the page's, `health` the
// gateway's last, null before one; `sort`, `query` and `openGroups` are what
// the screen keeps; `idle` says that the page may not show text now, as
// after an idle purge.
//
// The header is ownSegments' line. The list's line is listLine's, judged
// against the header's whole order, so that nothing the freshness line or
// the header says is said again; the page is `offline` for it in every sync
// state but `live`, and never under a fault, a refusal or the clock's line,
// under which hera is reached and the freshness line says what stands.
//
// With no snapshot there is no section. Else, of what the search keeps:
// Needs you while it has a row, its count the rows kept; Stewards and
// conductors while it has one; Topics while it has a row or the channels'
// read was cut; then, by host, one section for each host, and under any
// other sort one run. Where the table offers no sort the order is by host
// whatever was asked. The keys' rows and the sessions drawn are of the same
// sections in the same order.
export function fleetScreen(p: { fleet: FleetModel; state: SyncState["name"]; connection: Connection; health: Health | null; sort: FleetSort; query: string;
  openGroups: ReadonlySet<string>; layout: Layout; nowMs: number; timeZone: string; idle: boolean }): FleetScreenModel {
  const { fleet, connection, timeZone, nowMs } = p;
  const offered = sortOffered(p.layout);
  const sort: FleetSort = offered ? p.sort : "host";
  const held = fleet.state.get(), snapshot = held.snapshot, clock = fleet.clock(nowMs);
  const given = { state: p.state, connection, snapshot, health: p.health, clock, timeZone, nowMs };
  const offline = p.state !== "live" && connection.fault === null && connection.refusalLine === null && !connection.clockOff;
  const top = {
    header: ownSegments(given).join(JOINT), old: clock !== null && clockOld(clock),
    line: listLine({ line: held.line, segments: headerSegments(given), snapshot, offline, idle: p.idle }), sort, sortOffered: offered,
  };
  if (snapshot === null || clock === null) return { ...top, held: false, sections: [], keyRows: [], drawn: [] };

  const matched = matching(makeSections(snapshot), p.query);
  // A row of each session the model can count an age for: every one, while a snapshot is held.
  const rowsOf = (sessions: readonly FleetSession[]): FleetRow[] => sessions.flatMap((session) => fleet.fleetRow(session, nowMs, timeZone) ?? []);
  const sections: FleetSection[] = [];
  if (matched.needsYou.length > 0) {
    const rows = rowsOf(matched.needsYou);
    sections.push({ type: "needs", title: L.needsYou(rows.length), rows });
  }
  if (matched.conductors.length > 0) {
    const scannerLastPassAt = p.health?.scanner?.last_pass_at ?? null;
    sections.push({ type: "conductors", title: L.stewardsAndConductors, rows: matched.conductors.map((conductor) => {
      const session = conductor.session_id === null ? null : fleet.session(conductor.session_id);
      const host = session === null ? null : fleet.host(session.host);
      return { row: conductorRow({ conductor, session, host, sources: snapshot.sources, scannerLastPassAt, clock, timeZone }), target: targetOf(conductor) };
    }) });
  }
  const cut = snapshot.sources.channels?.truncated === true ? L.topicsCut : null;
  if (matched.topics.length > 0 || cut !== null) {
    sections.push({ type: "topics", title: L.topics, rows: matched.topics.map((topic) => topicRow({ topic, sources: snapshot.sources, clock, timeZone })), cut });
  }
  const sorted = run(matched, sort);
  if (sorted !== null) sections.push({ type: "run", rows: rowsOf(sorted) });
  else {
    for (const section of matched.hosts) {
      const open = p.openGroups.has(section.name);
      sections.push({
        type: "host", title: L.sessionsOn(section.name), name: section.name, line: section.host === null ? null : hostLine(section.host, timeZone),
        rows: rowsOf(section.sessions),
        stopped: section.stopped.length === 0 ? null : { title: L.stoppedGroup(section.stopped.length), open, rows: open ? rowsOf(section.stopped) : [] },
      });
    }
  }
  return { ...top, held: true, sections, keyRows: keyRows(matched, sort, p.openGroups), drawn: sessionsDrawn(matched, sort).map((session) => session.id) };
}

// What a host's section's name begins with.
const HOST_KEY = "host:";

// The name of the one run's section.
const RUN_KEY = "run";

// The name of a section, as the list marks it and the sidebar's entries find
// it: `needs`, `conductors`, `topics`, `run`, and `host:{name}` for a host's.
export function sectionKey(section: FleetSection): string {
  return section.type === "host" ? HOST_KEY + section.name : section.type;
}

// The sidebar's four entries under Fleet, from 1,100 (S11).
export type FleetNavEntry = "needs" | "conductors" | "topics" | "hosts";

// The four, in their order, each with its label (C11.10).
export const FLEET_NAV: readonly { entry: FleetNavEntry; label: string }[] = [
  { entry: "needs", label: L.needsYouEntry }, { entry: "conductors", label: L.stewardsAndConductors }, { entry: "topics", label: L.topics },
  { entry: "hosts", label: L.hosts },
];

// The section the sidebar's entry `entry` leads to, among the sections the
// list draws, by their names in `keys`: its own; for `hosts` the first
// host's, or under a sort the one run. Null where the list draws none such,
// as for Needs you while nobody waits on John.
export function navSection(entry: FleetNavEntry, keys: readonly string[]): string | null {
  if (entry !== "hosts") return keys.includes(entry) ? entry : null;
  return keys.find((key) => key.startsWith(HOST_KEY)) ?? (keys.includes(RUN_KEY) ? RUN_KEY : null);
}

// One column of the sessions' table: its heading, and the order its heading sorts by; null for a column that sorts by none.
export interface FleetColumn { title: string; sort: FleetSort | null }

// The table's four columns (S11; C11.10): the status, the session, its host and its last activity.
export const FLEET_COLUMNS: readonly FleetColumn[] = [
  { title: sortTitle("status"), sort: "status" }, { title: L.sessions, sort: null }, { title: sortTitle("host"), sort: "host" },
  { title: sortTitle("lastActivity"), sort: "lastActivity" },
];

// How the heading that sorts by `column` stands while the table is in the
// order `sort`: the one sorted by says which way, the newest first for the
// last activity and rising for the others, and every other says `none`.
export function sortStands(sort: FleetSort, column: FleetSort): "ascending" | "descending" | "none" {
  if (sort !== column) return "none";
  return column === "lastActivity" ? "descending" : "ascending";
}

// Whether the Fleet's list itself is in front, in `layout` with `side` on
// top: always beside a detail, and in the one column only while no side
// screen lies over it. Its rows are on nobody's screen otherwise.
export function fleetListInFront(layout: Layout, side: SideScreen | null): boolean {
  return layout !== "one" || side === null;
}

// What C opens for `of`, the session or the steward the list's key acts on
// (S11): its chat's target, a session's own or a steward's session's. Null
// where there is no session to chat with: a steward that has none, a topic,
// the Fleet itself, and what the fleet has not listed.
export function keyChat(fleet: FleetModel, of: FleetShown): ChatTarget | null {
  const target = keyTargetOf(fleet, of);
  return target === null || target.chatSession === null ? null : { ...target, chatSession: target.chatSession };
}

// The pane P opens for `of`: a session's, on the host the fleet lists it on.
// Null for a steward, whose detail has no Pane, and wherever C opens nothing
// either but a steward's session.
export function keyPane(fleet: FleetModel, of: FleetShown): PaneSession | null {
  return keyTargetOf(fleet, of)?.pane ?? null;
}

// What the detail beside the Fleet's list shows of the fleet, in `layout`
// with `side` on top: the session, the steward or the topic of that screen,
// by which the list's selection is kept while a search hides its row
// (FleetSelection.follow). Null in the one column, where nothing stands
// beside the list, for the pane, which shows nothing of the fleet, and with
// no side screen.
export function detailBeside(layout: Layout, side: SideScreen | null): FleetShown | null {
  return layout === "one" ? null : shownOf(side);
}

// The name under which the Fleet's list tells the model its rows on screen (FleetModel.rowsShown): a tab has one such list.
const LIST_VIEW = "list";

// What a drawing of the Fleet's list does for John's place on it
// (FleetPlace.step).
//
// - arrive: the row `target` is brought to the centre of the scroller, and
//   its control is given the focus, without scrolling, where `focus`.
// - restore: the scroller is put at `offset`, where it stood before a purge
//   emptied the list.
// - wait: nothing yet; the place is still owed.
// - none: nothing.
export type FleetPlaceStep = { type: "arrive"; target: FleetRowTarget; focus: boolean } | { type: "restore"; offset: number } | { type: "wait" } | { type: "none" };

// The place John comes back to on the Fleet's list (the design, section 8;
// the stream's twin is ReturnPlace of stream/screen.ts). Two things can take
// it from him, and each is given back once.
//
// A list made anew. In one column the frame draws a side screen in the
// list's place, so Back from a detail or a pane makes a new list in a new
// scroller, which stands at its top; the selection is kept (FleetKept), and
// the selected row is then owed its place once. It is owed at every mount
// of the list, also beside a detail, on arriving at the Fleet with a row
// selected from before: the same return.
//
// A purge (W7's Task 26). Every purge of the page's text takes the snapshot
// (C1.6), at each hiding of the page as after ten idle minutes: the list
// then draws no row, and its scroller, emptied, falls to its top, whether
// or not a row is selected. The scroller tells the place where it stands at
// each scroll (`scrolled`), and the place keeps what it said last while the
// list was drawn of a snapshot: a number of CSS pixels, John's own, and no
// word hera served. The first drawing of a snapshot after one of none gives
// it back. No row is brought anywhere then: this list was not made anew.
//
// The row that is brought back into the list's box once the list's pane has
// changed that box (core/app/layout.ts, `fullPane`): alone the list has
// both columns and ends over the foot band, and beside a detail it has its
// own column to the window's foot. `changed` says that this drawing is the
// first since the pane went from the one to the other, which only John's
// own act does, a row opened or a step back. The selected row, where it is
// no longer seen, as after a step back for a row that stood where the band
// now is; null where no row is selected, where the selected one is in
// sight, and in every drawing that changed nothing, so that no drawing of
// hera's moves the list. A key acts only on a row that is seen
// (fleetKeyEffect): without this the first `P` or `C` after such a step
// back would only bring the row back.
export function rowToBringBack(changed: boolean, selected: FleetRowTarget | null, seen: (target: FleetRowTarget) => boolean): FleetRowTarget | null {
  return changed && selected !== null && !seen(selected) ? selected : null;
}

// The list's pane turning between its two boxes, alone across both columns
// and in its own column beside a detail, and the wait of the rows after it
// (J117, J139: a control that has just come to a new place takes no press
// for the settle time, also where his own act brought it there). A step
// back gives the list the detail's column, so that rows stand where the
// detail's controls stood; a row opened takes it away, and the row brought
// back into sight moves the others. The list is told at each drawing how it
// stands, and says whether that drawing is the first since it turned
// (`drew`); from then its rows' open controls wait SETTLE_MS by the page's
// clock (`left`). The first drawing of a list is no turn, and a drawing of
// hera's that leaves the pane as it stood begins no wait.
export class ListTurn {
  #alone: boolean | null = null;
  // When the pane last turned, by the page's clock; null while no wait runs.
  #at: number | null = null;

  // The list is drawn at `nowMs`, alone or beside a detail: whether its pane has turned since the drawing before.
  drew(alone: boolean, nowMs: number): boolean {
    const turned = this.#alone !== null && this.#alone !== alone;
    this.#alone = alone;
    if (turned) this.#at = nowMs;
    return turned;
  }

  // How long from `nowMs` until the rows take a press again, in milliseconds; null while nothing waits. A clock set back ends the wait.
  left(nowMs: number): number | null {
    if (this.#at === null) return null;
    const left = this.#at + SETTLE_MS - nowMs;
    if (left > 0 && left <= SETTLE_MS) return left;
    this.#at = null;
    return null;
  }
}

// The list is drawn again at every snapshot and at every tick of the
// fleet's clock, so a place is spent here, in the step that gives it,
// before anything moves: no later drawing pulls the scroller back from
// where John has scrolled to since.
export class FleetPlace {
  // Whether the list made last still owes its selected row its place.
  #owed = false;
  // Where the list's scroller last said it stands while the list was drawn of a snapshot; null until it has, in the scroller of the list made last.
  #offset: number | null = null;
  // Whether a drawing of no snapshot has come since `#offset` was said: the list lost its rows, and the offset is owed back.
  #emptied = false;

  // A screen of the list was made anew: its scroller stands at its top, and
  // the selected row is owed its place, once. What the scroller before it
  // said is not this one's place.
  made(): void {
    this.#owed = true;
    this.#offset = null;
    this.#emptied = false;
  }

  // The list's scroller stands at `offset`, as it says at each scroll;
  // `held` is whether the list is drawn of a snapshot, as its latest drawing
  // was made. What a scroller says while its list is drawn of none is the
  // emptied list's own fall to its top, and is not kept.
  scrolled(offset: number, held: boolean): void {
    if (held) this.#offset = offset;
  }

  // What this drawing does, with `selected` selected, the list drawing
  // `rows`, `held` saying whether it is drawn of a snapshot, and
  // `focusNowhere` whether nothing on the page has the focus.
  //
  // While no snapshot is held, before the first read after the mount or
  // after a purge: `wait` where a list made anew owes a selected row its
  // place, which stays owed, and else `none`; and an offset the scroller
  // said before is owed back from here on.
  //
  // With a snapshot held, a place a list made anew owes is spent first.
  // With the selected row among `rows`: `arrive`, and the row's control
  // takes the focus only where nothing has it, as in an engine whose tapped
  // button took none (`focusNowhere`); nothing else is owed after it. With
  // no row selected, or one that has gone or that a search hides: nothing
  // of it, so that a row selected later, by a key or a press, stays where
  // John sees it. Then an offset owed back: `restore`, once. Else `none`.
  step(p: { selected: FleetRowTarget | null; rows: readonly FleetRowTarget[]; held: boolean; focusNowhere: boolean }): FleetPlaceStep {
    const selected = p.selected;
    if (!p.held) {
      if (this.#offset !== null) this.#emptied = true;
      if (this.#owed && selected !== null) return { type: "wait" };
      this.#owed = false;
      return { type: "none" };
    }
    const owed = this.#owed, emptied = this.#emptied, offset = this.#offset;
    this.#owed = false;
    this.#emptied = false;
    if (owed && selected !== null && p.rows.some((row) => sameTarget(row, selected))) return { type: "arrive", target: selected, focus: p.focusNowhere };
    return emptied && offset !== null ? { type: "restore", offset } : { type: "none" };
  }
}

// What the Fleet's screen keeps between two drawings, a tab's own: the
// order, `host` at first; the words sought; the hosts whose stopped groups
// are open, none at first; the selected row; the place a list made anew owes
// that row, and the one a purge owes its scroller; and the list's name as a
// view of the model. The page makes one
// for each pairing and hands it to the screen, which is drawn anew at each
// return to the Fleet: so a search, an open group and the selected row are
// there again after Back, the row where John left it, and are gone with the
// tab.
export class FleetKept {
  readonly sort = new Cell<FleetSort>("host");
  readonly query = new Cell<string>("");
  readonly openGroups = new Cell<ReadonlySet<string>>(new Set<string>());
  readonly selection = new FleetSelection();
  readonly place = new FleetPlace();
  readonly view: string = LIST_VIEW;

  // Opens the stopped group of the host `host`, or closes it.
  toggleGroup(host: string): void {
    const next = new Set(this.openGroups.get());
    if (!next.delete(host)) next.add(host);
    this.openGroups.set(next);
  }
}
