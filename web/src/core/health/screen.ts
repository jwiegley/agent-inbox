// What Health draws of the snapshot (C10.1, C10.2, S12.10; the design,
// section 8): the freshness line whole, the time of hera's snapshot, the
// device's alarms that stand, those John acknowledged in the last 30 days
// (his J50), and one section for each block of C10.1 the snapshot holds, in
// C10.1's order. What HealthView.swift decides of its
// rows, carried, less the builds, the listener, the roster and its acts (the
// design, 5.5 and section 8's list of what is not carried over); HealthLines
// of Stream/Freshness.swift is the reconciliation's first row here and the
// note of a source.
//
// A screen draws these as they stand and decides nothing: every label and
// every word of the client's is a member of the lines, and every value of
// hera's (an environment, a source's state, a cause, a mode, a date) is shown
// as it was served (C0.4). A time is `dated`'s, so that one of another day
// carries its day and month, and a value the snapshot gives as null is the
// dash of an absent value, its row standing.
//
// One section is not a block of rows as served: the sessions whose own
// questions hera cannot read (C10.1 `unread_sessions`), which stands only
// while the list names one. Each is named by its title where the page's
// copy of the fleet knows it, which the screen sees to: while the block
// stands it is a view of the fleet (controls.ts's `namesSessions`), so the
// snapshot is read as for any other. Why is said in plain words, the lines'
// own, since her cause is a code. It is Health's alone: no row of the
// Inbox, no alarm and no count comes of it, and it offers nothing to press.
// It is the last section, though the snapshot lists it after the sources:
// it comes, grows and goes as hera's frames arrive, and moves no other
// section so. No section moves a button: Health's controls stand in its
// head and with its alarms, over every section (HealthScreen.tsx).
// Under the last section stands this device, which has nothing to press.
//
// Two things differ from the Swift's view. A row whose time the snapshot
// gives as null stands with the dash, where the Swift leaves the row out, so
// that the section reads the same before and after hera's first pass. And a
// tripped breaker carries a note that says where it is reset, where the
// Swift offers `Clear the breaker`: no browser clears it (the design, 5.6,
// row 15; E10), and nothing here names that call.
import * as L from "../lines";
import type { Connection, SyncState } from "../net/sync";
import type { DeviceAlarm } from "../security/alarms";
import { fleetSourceFailure } from "../side/header";
import { freshnessSegments, freshnessText } from "../stream/freshness";
import type { FleetSession } from "../wire/fleet";
import type { GatewayInfo, Health, HostHealth, NotifierInfo, Reconciliation, RouterCopy, ScannerInfo, UnreadSession, Writes } from "../wire/health";
import type { Counts } from "../wire/sync";
import { parseWireTime } from "../wire/time";

// One line of a section. `key` names the row within its section, for the
// screen's own use and never shown; `label` is what the value is, null for a
// row that is a line by itself; `note` is a line under the row, null for none.
export interface HealthRow { key: string; label: string | null; value: string; note: string | null }

// One block of the snapshot. `key` names the section, never shown; `title` is its heading.
export interface HealthSection { key: string; title: string; rows: HealthRow[] }

// One of the device's alarms that stand: its id, the line it was raised
// with, since when, and what its one control does: `pair` for a rewound
// audit's, which takes no acknowledgement and offers the way to a new
// pairing of the browser (John's J51), and `acknowledge` for every other.
export interface HealthAlarm { id: string; text: string; since: string; act: "acknowledge" | "pair" }

// One of the device's alarms that John acknowledged: its id, the line it was
// raised with and kept, and when he acknowledged it. It has no control.
export interface HealthAcknowledged { id: string; text: string; at: string }

// The whole of Health but this device and the controls, which are the screen's.
export interface HealthScreen {
  freshness: string; unreadable: string | null; asOf: string | null; alarms: HealthAlarm[]; acknowledged: HealthAcknowledged[]; sections: HealthSection[];
  updateReady: boolean;
}

// The page's clock and the zone its times are read in.
interface Clock { nowMs: number; timeZone: string }

// The time a wire time of the snapshot names, as `dated` reads it by `clock`,
// with its seconds when `seconds`; null for none, and for a text that is no
// wire time, which reads as a time the snapshot did not give.
function timeOf(wireTime: string | null, clock: Clock, seconds: boolean = false): string | null {
  const moment = wireTime === null ? null : parseWireTime(wireTime);
  return moment === null ? null : L.dated(moment, clock.nowMs, clock.timeZone, seconds);
}

function row(key: string, label: string | null, value: string, note: string | null = null): HealthRow {
  return { key, label, value, note };
}

// The members of a dictionary of the snapshot, by the order of their keys.
function byKey<T>(members: { [key: string]: T }): [string, T][] {
  return Object.entries(members).sort(([a], [b]) => L.byCodeUnit(a, b));
}

// The gateway itself; its `proxy`, a key of the snapshot's own, only while the snapshot has one.
function gatewaySection(gateway: GatewayInfo, proxy: string | null, clock: Clock): HealthSection {
  const rows = [
    row("env", L.environment, gateway.env),
    row("commit", L.commit, L.shortCommit(gateway.commit)),
    row("started", L.started, timeOf(gateway.started_at, clock) ?? L.noValue),
  ];
  if (proxy !== null) rows.push(row("proxy", L.proxy, proxy));
  return { key: "gateway", title: L.gateway, rows };
}

// The scanner's last pass, with its seconds, and the hosts it reached and failed, each list only when it names one.
function scannerSection(scanner: ScannerInfo, clock: Clock): HealthSection {
  const rows = [
    row("last_pass", L.lastPass, timeOf(scanner.last_pass_at, clock, true) ?? L.noValue),
    row("ok", L.lastPassSucceeded, L.yesOrNo(scanner.last_pass_ok)),
    row("silent", L.silentFor, L.seconds(scanner.silent_s)),
  ];
  if (scanner.hosts_ok.length > 0) rows.push(row("reached", L.hostsReached, L.list(scanner.hosts_ok)));
  if (scanner.hosts_failed.length > 0) rows.push(row("failed", L.hostsFailed, L.list(scanner.hosts_failed)));
  return { key: "scanner", title: L.scanner, rows };
}

// Each host the scanner watches, in the gateway's order.
function hostsSection(hosts: readonly HostHealth[], clock: Clock): HealthSection {
  return { key: "hosts", title: L.hosts, rows: hosts.map((host) =>
    row("host:" + host.host, host.host, L.hostHealth(host.reachable, timeOf(host.since, clock), host.open_items, host.blocking_items))) };
}

// How each source reads, as served; one of the fleet's three readers that cannot be read says what that leaves out (C10.2).
function sourcesSection(sources: { [source: string]: string }): HealthSection {
  return { key: "sources", title: L.sources, rows: byKey(sources).map(([source, state]) =>
    row("source:" + source, source, state, fleetSourceFailure(source, state))) };
}

// The sessions whose own questions hera cannot read now, in the gateway's
// order: each under its title, where the page's own copy of the fleet knows
// that session (`titleOf`), else under its id; with its host, why in plain
// words, and since when. An id is one host's own, so a row is keyed by both.
function unreadSection(unread: readonly UnreadSession[], titleOf: (sessionId: string) => string | null, clock: Clock): HealthSection {
  return { key: "unread_sessions", title: L.unreadSessions, rows: unread.map((one) =>
    row("unread:" + one.host + ":" + one.session_id, titleOf(one.session_id) ?? one.session_id, L.unreadSession(one.host, one.cause, timeOf(one.since, clock)))) };
}

// The title Health names a session by, of the session as the page's copy of
// the fleet lists it: its title as the Fleet's own row has it, a Positron
// session's whole (C1.6); null, and Health then names it by its id, for a
// session the fleet does not list and for one with no title. A Positron
// title is read of the fleet's model in memory at each drawing and drawn in
// the screen's content alone, as the Fleet's row and a detail's heading
// draw it: it goes to no title, no URL, no entry's state and no store, and
// it goes from the screen when the purge empties that model.
export function sessionTitle(session: Pick<FleetSession, "title"> | null): string | null {
  return session === null || session.title === null || session.title === "" ? null : session.title;
}

// Whether answers can be carried out: `enabled`, the kill switch, the
// breaker, with where it is reset while it is tripped, and each path paused
// for a cause of its own, in the gateway's order.
function writesSection(writes: Writes, clock: Clock): HealthSection {
  const breaker = writes.breaker;
  return { key: "writes", title: L.writes, rows: [
    row("enabled", L.writesEnabled, L.yesOrNo(writes.enabled)),
    row("kill", L.killSwitch, writes.kill_switch ? L.on : L.off),
    row("breaker", L.breaker, L.stateSince(breaker.tripped ? L.tripped : L.notTripped, timeOf(breaker.since, clock), breaker.cause),
      breaker.tripped ? L.breakerResetAtTerminal : null),
    ...writes.paused.map((path) => row("paused:" + path.path, path.path, L.stateSince(L.paused, timeOf(path.since, clock), path.cause))),
  ] };
}

// The router copy the gateway runs (S12.1).
function routerSection(copy: RouterCopy, clock: Clock): HealthSection {
  return { key: "router", title: L.routerCopy, rows: [
    row("commit", L.commit, L.shortCommit(copy.commit)),
    row("approved", L.approved, timeOf(copy.approved_at, clock) ?? L.noValue),
    row("commits", L.commitsSince, String(copy.commits_since)),
    row("files", L.filesChanged, String(copy.files_changed)),
    row("drift", L.drift, L.yesOrNo(copy.drift)),
    row("capabilities", L.capabilities, L.capabilityNames(copy.capabilities)),
  ] };
}

// The notifier: its state, which is Home Assistant's, and web push as a carrier of its own, only while the snapshot has one (the design, 10.2).
function notifierSection(notifier: NotifierInfo, clock: Clock): HealthSection {
  const rows = [
    row("state", L.homeAssistant, L.stateSince(notifier.state, timeOf(notifier.since, clock), null)),
    row("sent", L.sentToday, String(notifier.sent_today)),
    row("limit", L.limit, String(notifier.limit)),
    row("mode", L.mode, notifier.mode),
  ];
  if (notifier.push !== null) rows.push(row("push", L.webPush, L.pushHealth(notifier.push.state, notifier.push.devices)));
  return { key: "notifier", title: L.notifier, rows };
}

// The calls in flight on each path.
function executorsSection(executors: { [path: string]: number }): HealthSection {
  return { key: "executors", title: L.executors, rows: byKey(executors).map(([path, calls]) => row("executor:" + path, path, String(calls))) };
}

// The day's reconciliation of Discord pages against the app's items (S12.10): its line, then what else it counts.
function reconciliationSection(told: Reconciliation): HealthSection {
  return { key: "reconciliation", title: L.reconciliationHeading, rows: [
    row("line", null, L.reconciliation(told.discord_pages, told.app_items, told.missed_menus)),
    row("date", L.date, told.date),
    row("missing", L.missing, String(told.missing)),
    row("app_only", L.appOnly, String(told.app_only)),
  ] };
}

// The sections of `health`, in C10.1's order but for the last (the file's
// head): a block the snapshot lacks
// leaves its section out, and so does a block that names nothing (no host,
// no source, no path), which would be a heading alone. The builds draw
// nothing: a web client has no builds review (the design, section 8).
function sectionsOf(health: Health, clock: Clock, titleOf: (sessionId: string) => string | null): HealthSection[] {
  const sections: HealthSection[] = [];
  if (health.gateway !== null) sections.push(gatewaySection(health.gateway, health.proxy, clock));
  if (health.scanner !== null) sections.push(scannerSection(health.scanner, clock));
  if (health.hosts !== null) sections.push(hostsSection(health.hosts, clock));
  if (health.sources !== null) sections.push(sourcesSection(health.sources));
  if (health.writes !== null) sections.push(writesSection(health.writes, clock));
  if (health.router_copy !== null) sections.push(routerSection(health.router_copy, clock));
  if (health.notifier !== null) sections.push(notifierSection(health.notifier, clock));
  if (health.executors !== null) sections.push(executorsSection(health.executors));
  if (health.reconciliation !== null) sections.push(reconciliationSection(health.reconciliation));
  // Last, whatever the snapshot's own order: this one comes and goes while John reads, and under it stands nothing to press.
  if (health.unread_sessions !== null) sections.push(unreadSection(health.unread_sessions, titleOf, clock));
  return sections.filter((section) => section.rows.length > 0);
}

// What Health shows, at `nowMs` by the page's clock, with clock times in
// `timeZone`: a function of its argument and nothing else.
//
// `freshness` is the freshness line with every segment, whole, as the
// frame's line composes it (C10.2), for the engine's `state` and
// `connection`, with `alarms` counted and `updateReady` named. `unreadable`
// is the line for the items the device's sync could not read, the History's
// own for its pages' count (`itemsCouldNotBeRead`), while the count handed
// in is above 0, and null otherwise, and where none is handed in: it is
// said beside the line, which C10.2 gives no such segment. `asOf` is the
// time of hera's snapshot with its seconds, null with no snapshot and for one
// that gives no time. `alarms` are those handed in, which are the device's
// alarms that stand, in their order, each with the line it was raised with,
// since when, and the act of its control, by its kind. `acknowledged` are
// those handed in, which are the alarms John acknowledged in the last 30
// days, in their order, the latest first: each with the line it was raised
// with and the time of its acknowledgement, the dash of an absent value
// where that cannot be read. The line counts the alarms that stand and no
// other. `sections` are the snapshot's, none with no snapshot.
// `updateReady` is the caller's own, for the screen's Reload. `titleOf`
// gives the title of a session by its id where the page knows it, for the
// block of the sessions hera cannot read; without it each is named by its
// id.
export function healthScreen(p: {
  state: SyncState["name"]; connection: Connection; health: Health | null; counts: Counts | null; alarms: readonly DeviceAlarm[];
  acknowledged: readonly DeviceAlarm[]; updateReady: boolean; nowMs: number; timeZone: string; unreadable?: number;
  titleOf?: (sessionId: string) => string | null;
}): HealthScreen {
  const clock: Clock = { nowMs: p.nowMs, timeZone: p.timeZone };
  const at = p.health === null || p.health.at === null ? null : parseWireTime(p.health.at);
  const unreadable = p.unreadable ?? 0;
  return {
    freshness: freshnessText(freshnessSegments({ state: p.state, connection: p.connection, alarms: p.alarms.length, health: p.health, counts: p.counts,
      updateReady: p.updateReady, nowMs: p.nowMs, timeZone: p.timeZone })),
    unreadable: unreadable > 0 ? L.itemsCouldNotBeRead(unreadable) : null,
    asOf: at === null ? null : L.asOf(L.hms(at, p.timeZone)),
    alarms: p.alarms.map((alarm) => ({ id: alarm.id, text: alarm.text, since: L.since(timeOf(alarm.raised_at, clock) ?? L.noValue),
      act: alarm.kind === "chainRewound" ? "pair" : "acknowledge" })),
    acknowledged: p.acknowledged.map((alarm) => ({ id: alarm.id, text: alarm.text, at: timeOf(alarm.acknowledged_at, clock) ?? L.noValue })),
    sections: p.health === null ? [] : sectionsOf(p.health, clock, p.titleOf ?? (() => null)),
    updateReady: p.updateReady,
  };
}
