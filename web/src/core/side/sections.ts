// The Fleet's sections, its sorts and its search (S10.1, S11; C3.7's "The
// app's sections"): which session stands under which heading, in what order,
// what a search keeps, and the rows the keys move over. Side/FleetSections.swift,
// carried, less FleetKeyTarget and keyTarget(of:), which need the model.
//
// A screen draws what these give and decides nothing. All of it is made from
// the snapshot, which is held in memory only (C1.6): nothing here is stored,
// and nothing here changes what it was given. The sections' lists are not
// the snapshot's, and a sort gives a list of its own.
//
// A status and a role are the wire's own strings (wire/enums.ts), compared
// here only to say where a row stands. The word a status is shown by is
// fleetWord's alone, and the search compares with that value.
import type { Layout } from "../app/layout";
import * as L from "../lines";
import type { StreamKey } from "../stream/model";
import { STATUS_PRECEDENCE } from "../wire/fleet";
import type { Conductor, FleetHost, FleetSession, FleetSnapshot, FleetTopic } from "../wire/fleet";
import { parseWireTime } from "../wire/time";
import { shownKey } from "./shown";
import type { FleetShown } from "./shown";

// The status of a session that waits on John: it stands under Needs you.
const NEEDS_YOU = "needs_you";
// The status of a session that does not run: it stands in its host's stopped group, and last by status.
const STOPPED = "stopped";
// The role of a Conductor whose row opens a steward's detail.
const STEWARD_ROLE = "steward";

// One host's sessions that stand in no section above it, under the heading the lines' `sessionsOn` gives.
export interface HostSection {
  // The host's name: its Host row's, or, for a host with no row, the one its sessions give.
  name: string;
  // The Host as the snapshot lists it; null for a host that sessions name and
  // no Host row lists, as when its row is one this build cannot read (C3.7
  // "Values this build does not know").
  host: FleetHost | null;
  // Its sessions that are not stopped, in the snapshot's order.
  sessions: FleetSession[];
  // Its stopped sessions, in the snapshot's order: the collapsed group the lines' `stoppedGroup` heads.
  stopped: FleetSession[];
}

// The snapshot as the Fleet's sections (S10.1): Needs you, Stewards and conductors, Topics, and the sessions by host.
export interface FleetSections {
  // Every session whose status is `needs_you`, a conductor's own included,
  // the one longest without activity first and those whose listing gives no
  // activity last.
  needsYou: FleetSession[];
  // The Conductors in the snapshot's order.
  conductors: Conductor[];
  // The Topics in the snapshot's order.
  topics: FleetTopic[];
  // One section for each Host in `hosts`' order, a host with no session to
  // show included; then one for each host that a session to show names and no
  // Host row lists, in the order their first sessions come.
  hosts: HostSection[];
}

// The moment of a session's last activity; null when its listing gives none, and for a stamp that is no wire time.
function activityOf(session: FleetSession): number | null {
  return session.last_activity_at === null ? null : parseWireTime(session.last_activity_at);
}

// `sessions` in the order of their keys, each read once by `keyOf`:
// `compare` is negative when its first key comes before its second, positive
// when it comes after, and zero for a tie, which stays in the given order by
// the sessions' places in it, whatever the engine's sort does with a tie. The
// list given is left as it was.
function inOrder<K>(sessions: readonly FleetSession[], keyOf: (session: FleetSession) => K, compare: (a: K, b: K) => number): FleetSession[] {
  return sessions.map((session, place) => ({ session, place, key: keyOf(session) }))
    .sort((a, b) => compare(a.key, b.key) || a.place - b.place)
    .map((one) => one.session);
}

// The comparison of two moments of last activity, the newest first or the
// oldest: a tie for the same moment and for two that have none, and a session
// with none after one that has it, in either order.
function byActivity(newestFirst: boolean): (a: number | null, b: number | null) => number {
  return (a, b) => {
    if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
    return newestFirst ? b - a : a - b;
  };
}

// The sections of `snapshot` (C3.7's sections).
//
// A session that needs John stands in Needs you and not again under its host.
// A session that a Conductor's `session_id` names is that Conductor's row, so
// it stands under no host either; a steward's or a conductor's session that
// no Conductor names stays under its host, as does one whose status this
// build does not know. A host's section is there even when it holds no
// session.
//
// A session is never drawn nowhere: one whose host has no Host row, as when a
// newer gateway's row is one this build cannot read and is left out, stands
// in a section of its own after the hosts', named from the session's own
// `host`. That section has no Host, so no line under its heading, and its
// rows are judged as an unlisted host's (clock.ts, 60 s).
export function makeSections(snapshot: FleetSnapshot): FleetSections {
  const conductorsOwn = new Set<string>();
  for (const conductor of snapshot.conductors) if (conductor.session_id !== null) conductorsOwn.add(conductor.session_id);
  const underHosts = snapshot.sessions.filter((session) => session.status !== NEEDS_YOU && !conductorsOwn.has(session.id));
  const section = (name: string, host: FleetHost | null): HostSection => {
    const its = underHosts.filter((session) => session.host === name);
    return { name, host, sessions: its.filter((session) => session.status !== STOPPED), stopped: its.filter((session) => session.status === STOPPED) };
  };
  const named = new Set(snapshot.hosts.map((host) => host.host));
  const unlisted: string[] = [];
  for (const session of underHosts) {
    if (named.has(session.host)) continue;
    named.add(session.host);
    unlisted.push(session.host);
  }
  return {
    needsYou: inOrder(snapshot.sessions.filter((session) => session.status === NEEDS_YOU), activityOf, byActivity(false)),
    conductors: [...snapshot.conductors],
    topics: [...snapshot.topics],
    hosts: [...snapshot.hosts.map((host) => section(host.host, host)), ...unlisted.map((name) => section(name, null))],
  };
}

// The sessions under the hosts: every host's `sessions`, then its `stopped`, in the hosts' order.
export function others(sections: FleetSections): FleetSession[] {
  return sections.hosts.flatMap((section) => [...section.sessions, ...section.stopped]);
}

// What of `sections` contains `query`, whatever its case and without the
// white space around it.
//
// A session is kept by its title, or its id when it has none, by its host and
// by its status word (fleetWord, which has none for a status outside the
// nine); a conductor by its name and its topic; a topic by its channel. No
// reason, said line or purpose is read. A host's section in which no session
// is kept is left out. A query that is empty, or blank, keeps everything, the
// hosts with no session among it.
export function matching(sections: FleetSections, query: string): FleetSections {
  const sought = query.trim().toLowerCase();
  if (sought === "") return sections;
  const has = (text: string | null): boolean => text !== null && text.toLowerCase().includes(sought);
  const keeps = (session: FleetSession): boolean => has(session.title ?? session.id) || has(session.host) || has(L.fleetWord(session.status));
  const hosts: HostSection[] = [];
  for (const section of sections.hosts) {
    const sessions = section.sessions.filter(keeps), stopped = section.stopped.filter(keeps);
    if (sessions.length > 0 || stopped.length > 0) hosts.push({ name: section.name, host: section.host, sessions, stopped });
  }
  return {
    needsYou: sections.needsYou.filter(keeps),
    conductors: sections.conductors.filter((conductor) => has(conductor.name) || has(conductor.topic)),
    topics: sections.topics.filter((topic) => has(topic.channel)),
    hosts,
  };
}

// The orders the Fleet's table can take (S11): by host, by status or by last activity.
export type FleetSort = "host" | "status" | "lastActivity";

// The three orders, as the table's headers stand.
export const FLEET_SORTS: readonly FleetSort[] = ["host", "status", "lastActivity"];

// The order's name on the table's header (C11.10).
export function sortTitle(sort: FleetSort): string {
  switch (sort) {
    case "host": return L.sortHost;
    case "status": return L.status;
    case "lastActivity": return L.sortLastActivity;
  }
}

// Whether the table offers its sorts: wherever a detail stands beside the
// list, so in every layout but the one column. (The Swift asks also whether
// the fleet serves its sessions; every fleet this client reads does.)
export function sortOffered(layout: Layout): boolean {
  return layout !== "one";
}

// Where a status stands in the `status` order: its place in C3.8's
// precedence, but that `stopped`, the last of the nine, stands one place
// further down, and every status this build does not know takes the place it
// leaves, after `idle` (C3.7).
function rank(status: string): number {
  const last = STATUS_PRECEDENCE.length;
  if (status === STOPPED) return last;
  const place = STATUS_PRECEDENCE.indexOf(status);
  return place < 0 ? last - 1 : place;
}

// `sessions` in the order `sort`, as a list of its own.
//
// `host` keeps the given order: the sessions of `others` come by host
// already, in the order of the snapshot's `hosts`. `status` is C3.8's
// precedence, the most urgent word first, a status this build does not know
// after `idle` and before `stopped`. `lastActivity` is the newest first, a
// session whose listing gives none last. A tie stays in the given order.
export function sorted(sort: FleetSort, sessions: readonly FleetSession[]): FleetSession[] {
  switch (sort) {
    case "host": return [...sessions];
    case "status": return inOrder(sessions, (session) => rank(session.status), (a, b) => a - b);
    case "lastActivity": return inOrder(sessions, activityOf, byActivity(true));
  }
}

// The sessions under the hosts as one run in `sort`'s order (S11), each to be
// drawn with its host and the stopped ones among them; null for `host`, the
// order of the sections by host themselves.
export function run(sections: FleetSections, sort: FleetSort): FleetSession[] | null {
  return sort === "host" ? null : sorted(sort, others(sections));
}

// Every session the table draws a row of its own for, in the table's order in
// `sort`: Needs you, then the sessions under the hosts, by host or as one
// run. The rows on screen are told to the model in this order (C3.7's
// on-screen read).
export function sessionsDrawn(sections: FleetSections, sort: FleetSort): FleetSession[] {
  return [...sections.needsYou, ...(run(sections, sort) ?? others(sections))];
}

// What a row of the Fleet opens (S10.1): a session's detail, by the session's
// id; a steward's, by the steward's name; or a topic's screen, by its channel
// without the `+`. The list's selection and the keys name a row by it. Each
// holds an identifier the decoder checked (C0.5) and nothing an agent wrote.
export type FleetRowTarget = { type: "session"; id: string } | { type: "steward"; name: string } | { type: "topic"; channel: string };

// What `conductor`'s row opens: a steward's the steward's detail, whether or
// not the steward has a session, since its files are read without one; any
// other's its session's detail. Null for a director with no session, and for
// a Conductor of a role this build does not know with none, whose rows open
// nothing.
export function targetOf(conductor: Conductor): FleetRowTarget | null {
  if (conductor.role === STEWARD_ROLE) return { type: "steward", name: conductor.name };
  return conductor.session_id === null ? null : { type: "session", id: conductor.session_id };
}

// Whether two rows are one: of the same kind and the same identifier. No row
// is the same as none, and none is the same as none.
export function sameTarget(a: FleetRowTarget | null, b: FleetRowTarget | null): boolean {
  if (a === null || b === null) return a === b;
  return shownKey(a) === shownKey(b);
}

// The row named `key` among `rows`, the name a drawn row says of itself
// (shownKey of its target): by it the row a control stands in is found when
// that control takes the focus, so that the row takes the selection. Null
// for a name no row has, and for none.
export function rowNamed(rows: readonly FleetRowTarget[], key: string | null): FleetRowTarget | null {
  if (key === null) return null;
  return rows.find((row) => shownKey(row) === key) ?? null;
}

// The rows of the Fleet's table that the keys move over (S11), top to bottom
// as the table draws them in `sort`: Needs you; the conductors whose rows
// open something; the topics; then the sessions under the hosts, by host, a
// host's stopped ones only while their group is open (`openGroups` holds the
// host's name), or as `sort`'s one run, the stopped ones among them.
//
// A row drawn twice is here once, at its first place: a director's session
// that needs John stands under Needs you and is the director's row too, and a
// key that came to it a second time would step on from its first place again.
export function keyRows(sections: FleetSections, sort: FleetSort, openGroups: ReadonlySet<string>): FleetRowTarget[] {
  const under = run(sections, sort)
    ?? sections.hosts.flatMap((section) => (openGroups.has(section.name) ? [...section.sessions, ...section.stopped] : section.sessions));
  const drawn: FleetRowTarget[] = [];
  for (const session of sections.needsYou) drawn.push({ type: "session", id: session.id });
  for (const conductor of sections.conductors) {
    const target = targetOf(conductor);
    if (target !== null) drawn.push(target);
  }
  for (const topic of sections.topics) drawn.push({ type: "topic", channel: topic.channel });
  for (const session of under) drawn.push({ type: "session", id: session.id });
  const seen = new Set<string>();
  return drawn.filter((target) => {
    const key = shownKey(target);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// How far each key steps from the selected row.
const STEPS: { readonly [key in StreamKey]: number } = { next: 1, previous: -1, open: 0 };

// The row a key selects (S11), as the stream's keys select its rows: for
// Return or O (`open`) the row `selected`, for J (`next`) the one after it
// and for K (`previous`) the one before it; the first row while none is
// selected, or the one selected is not among the rows drawn; null past either
// end, and with no row drawn.
export function keyRowTarget(rows: readonly FleetRowTarget[], key: StreamKey, selected: FleetRowTarget | null): FleetRowTarget | null {
  const place = selected === null ? -1 : rows.findIndex((row) => sameTarget(row, selected));
  if (place < 0) return rows[0] ?? null;
  return rows[place + STEPS[key]] ?? null;
}

// What C and P act on (S11): the session or the steward whose detail is
// shown on top, `shown`, whatever row is selected, since the keys act on what
// John reads there; and with neither there, the session whose row is
// `selected`, a session's row or the director's, while the table draws it.
// Null with neither: for a steward's row, a topic's, and with none selected.
export function chatAndPane(rows: readonly FleetRowTarget[], selected: FleetRowTarget | null, shown: FleetShown | null): FleetShown | null {
  if (shown !== null && (shown.type === "session" || shown.type === "steward")) return shown;
  if (selected === null || selected.type !== "session" || !rows.some((row) => sameTarget(row, selected))) return null;
  return { type: "session", id: selected.id };
}
