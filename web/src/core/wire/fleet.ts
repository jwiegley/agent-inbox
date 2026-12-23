// The fleet as hera serves it (C3.7): the snapshot of `GET /v1/fleet`, the
// on-screen read, a session's and a steward's detail; and the pane's answer
// (C3.2). The keys are the wire's own, in the tables' order.
//
// Nothing here is kept in a store: the fleet is held in memory only (C1.6).
//
// A value hera lists (`status`, `role`, `doorbell`, `by`, `format`) is kept
// as the string it came as, whether or not this build lists it (enums.ts);
// what shows one asks the lists, by C3.7's "Values this build does not know".
// Which key is required is its type's to say: a `T | null` reads a missing
// key as null (C0.2), anything else must be there.
//
// The identifiers that later reach a request's path or history.state are
// held to their patterns (C0.5) in two places. Here: a Session's `id`, a
// steward Conductor's `name`, a Topic's `channel` and a pane's `session_id`;
// one that has not its form makes its row, or the pane's answer, unreadable.
// Downstream, where each is used, since this file reads them as the strings
// they came as: a Conductor's `session_id`, by `sessionIdOf` of
// net/endpoints.ts before it goes into a path or a body; a Topic's `steward`,
// by `stewardNameOf` there; either, before it is an entry's state, by
// `cleanHistoryState` of app/routes.ts, which drops what is out of form; and
// the ids of a Session's `open_items` and of a steward's `open_questions`,
// which only name items the session holds: one that names none finds none in
// the session's own lookup and draws no panel, and an item's id reaches an
// entry through `cleanHistoryState` alone. So nothing out of form is sent or
// kept, though not all of it is refused here.
import { DecodeError, arr, asObject, bool, boolOrNull, formed, int, intOrNull, objOrNull, orNone, part, partOrNull, str, strArr, strOrNull, time, timeOrNull,
  under } from "./decode";
import type { Read } from "./decode";
import { KNOWN } from "./enums";
import { isChannel, isSessionId, isStewardName } from "./ids";
import type { JsonObject, JsonValue } from "./json";

// Why a session has its word (C3.8): `{"code", "text"}`, with no `at`. Only `text` is shown, as it stands.
export interface FleetReason {
  code: string;
  text: string;
}

// One of the snapshot's `sources`: its refresh period and its last good read (C3.7).
export interface FleetSource {
  period_s: number;
  // Null before the first good read.
  as_of: string | null;
  // `channels` only: true when agent-mail cut its text, so that topics past the cut are missing.
  truncated: boolean | null;
}

// The snapshot's `sources` (C3.7): what the conductors, the stewards' fields,
// the topics and the mail pause are as of. One that is missing, null or
// cannot be read is null, which dates nothing and fails nothing.
export interface FleetSources {
  conductors: FleetSource | null;
  stewards: FleetSource | null;
  channels: FleetSource | null;
  mail_doctor: FleetSource | null;
}

// A Host (C3.7): hera or a remote, and what its sessions are as of.
export interface FleetHost {
  host: string;
  // Its last listing was got.
  reachable: boolean;
  // When `reachable` last changed.
  since: string;
  // When its last good listing was got; null if never.
  as_of: string | null;
  // Its listing's period: 10 for hera, 60 for a remote.
  period_s: number;
  // Its sessions in the snapshot.
  listed: number;
  // Its archived sessions, which the snapshot leaves out.
  archived: number;
  // hera's only; null before a good read and on every other host.
  mail_paused: boolean | null;
}

// A Session (C3.7). It carries no said line, doing text or last response: the on-screen read and the detail serve them.
export interface FleetSession {
  // C0.5's session id, checked here.
  id: string;
  host: string;
  // agent-deck's title, whole, a Positron session's included (C1.6).
  title: string | null;
  tool: string | null;
  group: string | null;
  positron: boolean;
  // As sent: `director`, `steward` or `conductor`. Any other value is to be read as no role (C3.7).
  role: string | null;
  // Its `conductor_name`, when its row names one.
  conductor: string | null;
  // As sent. A value outside KNOWN.fleetStatus shows no word, only its reason (C3.7).
  status: string;
  reason: FleetReason;
  // Its host's `as_of`: every value of the row is as of that listing.
  as_of: string | null;
  last_activity_at: string | null;
  // The ids of its open items, oldest first. From hera's store, so never grey.
  open_items: string[];
  // The chat hera's store holds for it. Information only: a chat opens by `POST /v1/chats` (C3.4).
  chat_id: string | null;
  // Its goal as its own record states it, where hera knows one; null where
  // nothing is known, as from a gateway that serves no `goal` and of a
  // session that has none. One out of its form reads as none, and the
  // session is kept.
  goal: SessionGoal | null;
  // Since when John has flagged the session as his to deal with at the computer (C8.31; J272, CC-248); null while it is not flagged, from a
  // gateway before the flag, and for a value out of its form.
  flagged_at: string | null;
}

// The answer to the session's own flag (C8.31): since when it is flagged, null once it is not.
export interface SessionFlag {
  session_id: string;
  flagged_at: string | null;
}

// A session's goal (John's word of 2026-12-04 on a session that read Working
// while its goal was blocked). `state` is the record's own word in lower
// case, kept as sent: pi-goal-x has `active`, `paused`, `blocked`,
// `budget_limited` and `complete`, and a word this build does not know is
// kept and decides nothing. `since` is the record's own time of its last
// change, null where none is known or it is out of form. A pause or a
// resume by John's own hand is not written to the record, so the state can
// lag those.
//
// `wait` is a wait the goal's own program has scheduled (C8.26; CC-153):
// the session is at rest by its own plan until `until`, and looks again at
// `next_check` where it has said when. Null where the goal waits for
// nothing, from a gateway that serves no `wait`, and for one out of its
// form, of which the goal's state and `since` are kept.
export interface SessionGoal {
  state: string;
  since: string | null;
  wait: GoalWait | null;
}

// A goal's scheduled wait: until when, and when it next looks, null where it has not said.
export interface GoalWait {
  until: string;
  next_check: string | null;
}

// STATUS's one line (C8.5), as a steward's `status` serves it.
export interface StewardStatus {
  // The line's stamp.
  at: string;
  // Its cadence in minutes.
  tick: number;
  open: number;
  active: number;
  waiting_john: number;
  // Null when the line gives no stamp.
  last_post_at: string | null;
  // `ok` or `missing`; any other value shows nothing.
  doorbell: string;
}

// A Conductor's `steward` (C3.7): a steward's own fields.
export interface StewardFields {
  // Null when STATUS is missing or out of its form.
  status: StewardStatus | null;
  // `status.at` is more than two ticks before the snapshot's `at`.
  stale: boolean;
  // Null while the steward is not paused.
  paused_since: string | null;
  // The ids of its open `stq:` items. From hera's store, so never grey.
  open_questions: string[];
  // The text under TOPIC.md's `## Purpose`.
  purpose: string | null;
}

// The director or a steward (C3.2 `conductors[]`).
export interface Conductor {
  // `director`, or `<topic>-steward`: a steward's is C0.5's steward name, checked here.
  name: string;
  // `director` or `steward`.
  role: string;
  // agent-deck's id.
  session_id: string | null;
  title: string | null;
  host: string | null;
  // A steward's channel without its `+`.
  topic: string | null;
  // The number on the steward's `Text version:` line (C8.5); null when it has recorded none.
  text_version: number | null;
  // Whether the steward's own CLAUDE.md carries its version line (C8.5); null for the director and for a steward whose files were not read.
  text_ok: boolean | null;
  answers_enabled: boolean;
  running: boolean;
  // The id its chat has or would have, made from its `session_id` (C3.2), and
  // no sign that a chat exists; null for a conductor with no session.
  chat_id: string | null;
  // A steward's own fields; null for the director.
  steward: StewardFields | null;
}

// A Topic (C3.7): one channel of `agent-mail channels`.
export interface FleetTopic {
  // The channel without its `+`: C0.5's channel, checked here.
  channel: string;
  purpose: string;
  // Its posts in the last 7 days.
  posts_7d: number;
  last_post_at: string | null;
  // The names agent-mail lists, which are approximate.
  subscribers: string[];
  // The steward whose topic this channel is, when one is open.
  steward: string | null;
}

// `GET /v1/fleet` (C3.7): the dashboard's snapshot.
export interface FleetSnapshot {
  fleet_rev: number;
  // The gateway's clock. Every age and every grey is judged against it.
  at: string;
  sources: FleetSources;
  // hera first, then each remote.
  hosts: FleetHost[];
  // By host in `hosts`' order, then in the listing's order.
  sessions: FleetSession[];
  conductors: Conductor[];
  topics: FleetTopic[];
}

// One session of `GET /v1/sessions?ids=`: what it last said and what it is
// doing. A Positron session's are served whole (C1.6).
export interface SessionRead {
  id: string;
  // The first line of its last response; null when it has none.
  said: string | null;
  said_at: string | null;
  // Its doing line (C11.9), the gateway's own; null when it does nothing that line names.
  doing: string | null;
  // When the read that `said` comes from was made; null when none has been.
  as_of: string | null;
}

// `GET /v1/sessions?ids=` (C3.7): the asked sessions in the request's order, those hera lists.
export interface SessionsRead {
  sessions: SessionRead[];
  // The gateway's clock.
  at: string;
}

// A session's last response, whole (C3.7), cut by hera at 64 KiB.
export interface LastResponse {
  text: string;
  // `markdown`; any other value is shown as plain text.
  format: string;
  at: string | null;
  // hera cut the text.
  truncated: boolean;
}

// `GET /v1/sessions/{session_id}` (C3.7): the Session as the snapshot serves
// it, the on-screen read's values, and its last response.
export interface SessionDetail {
  session: FleetSession;
  said: string | null;
  said_at: string | null;
  doing: string | null;
  // Null when the session has none.
  last_response: LastResponse | null;
  as_of: string | null;
  // The gateway's clock.
  at: string;
}

// A row of TOPIC.md's `## Members` table, each cell as written.
export interface StewardMember {
  name: string;
  host: string;
  harness: string;
}

// One of a steward's decisions as C8.5 reads its line.
export interface StewardDecision {
  // Its `D-n`.
  decision: string;
  at: string;
  // Null for `-`.
  q_id: string | null;
  // Null for `-`.
  letter: string | null;
  option: string;
  // As sent: `john`, `default`, `worker` or `other`. Any other value reads `other` (C3.7).
  by: string;
  // The `by:` field as written.
  who: string;
}

// DIGEST.md's text, cut by hera at 32 KiB, and its mtime.
export interface StewardDigest {
  text: string;
  at: string;
  // hera cut the text.
  truncated: boolean;
}

// `GET /v1/stewards/{name}` (C3.7): the steward's Conductor, its members and its newest decisions, the last first.
export interface StewardDetail {
  conductor: Conductor;
  members: StewardMember[];
  decisions: StewardDecision[];
  // Null unless the read asked for it with `digest=1`, and when DIGEST.md is missing.
  digest: StewardDigest | null;
}

// `GET /v1/sessions/{session_id}/pane` (C3.2): the pane, masked and read-only.
export interface PaneResponse {
  // C0.5's session id, checked here.
  session_id: string;
  // As captured, never normalized (C0.4).
  text: string;
  captured_at: string;
  lines: number;
}

// A session's nine statuses in C3.8's order, the first the most urgent: the words' precedence.
export const STATUS_PRECEDENCE: readonly string[] = [...KNOWN.fleetStatus];

// A Conductor's role whose name is C0.5's steward name.
const STEWARD_ROLE = "steward";

// The rows of the array under a key that must hold one, each read on its own
// under its place: a row that cannot be read is left out and the rest stand
// (C3.7 "Values this build does not know").
function rows<T>(parent: JsonObject, key: string, path: string, read: Read<T>): T[] {
  const at = under(path, key);
  const kept: T[] = [];
  arr(parent, key, path).forEach((member, index) => {
    const place = at + "[" + index + "]";
    try {
      kept.push(read(asObject(member, place), place));
    } catch (error) {
      if (!(error instanceof DecodeError)) throw error;
    }
  });
  return kept;
}

const decodeFleetReason: Read<FleetReason> = (raw, at) => ({
  code: str(raw, "code", at),
  text: str(raw, "text", at),
});

const decodeSource: Read<FleetSource> = (raw, at) => ({
  period_s: int(raw, "period_s", at),
  as_of: timeOrNull(raw, "as_of", at),
  truncated: boolOrNull(raw, "truncated", at),
});

// The snapshot's `sources`, each of the four read alone. A `sources` that is
// missing, null or no object is four sources that are null.
function decodeSources(fleet: JsonObject, path: string): FleetSources {
  const sources = orNone(() => objOrNull(fleet, "sources", path)) ?? {};
  const at = under(path, "sources");
  const source = (key: string): FleetSource | null => orNone(() => partOrNull(sources, key, at, decodeSource));
  return { conductors: source("conductors"), stewards: source("stewards"), channels: source("channels"), mail_doctor: source("mail_doctor") };
}

const decodeHost: Read<FleetHost> = (raw, at) => ({
  host: str(raw, "host", at),
  reachable: bool(raw, "reachable", at),
  since: time(raw, "since", at),
  as_of: timeOrNull(raw, "as_of", at),
  period_s: int(raw, "period_s", at),
  listed: int(raw, "listed", at),
  archived: int(raw, "archived", at),
  mail_paused: boolOrNull(raw, "mail_paused", at),
});

const decodeWait: Read<GoalWait> = (raw, at) => ({
  until: time(raw, "until", at),
  next_check: orNone(() => timeOrNull(raw, "next_check", at)),
});

const decodeGoal: Read<SessionGoal> = (raw, at) => ({
  state: str(raw, "state", at),
  since: orNone(() => timeOrNull(raw, "since", at)),
  wait: orNone(() => partOrNull(raw, "wait", at, decodeWait)),
});

const decodeSession: Read<FleetSession> = (raw, at) => ({
  id: formed(raw, "id", at, isSessionId),
  host: str(raw, "host", at),
  title: strOrNull(raw, "title", at),
  tool: strOrNull(raw, "tool", at),
  group: strOrNull(raw, "group", at),
  positron: bool(raw, "positron", at),
  role: strOrNull(raw, "role", at),
  conductor: strOrNull(raw, "conductor", at),
  status: str(raw, "status", at),
  reason: part(raw, "reason", at, decodeFleetReason),
  as_of: timeOrNull(raw, "as_of", at),
  last_activity_at: timeOrNull(raw, "last_activity_at", at),
  open_items: strArr(raw, "open_items", at),
  chat_id: strOrNull(raw, "chat_id", at),
  goal: orNone(() => partOrNull(raw, "goal", at, decodeGoal)),
  flagged_at: orNone(() => timeOrNull(raw, "flagged_at", at)),
});

const decodeStewardStatus: Read<StewardStatus> = (raw, at) => ({
  at: time(raw, "at", at),
  tick: int(raw, "tick", at),
  open: int(raw, "open", at),
  active: int(raw, "active", at),
  waiting_john: int(raw, "waiting_john", at),
  last_post_at: timeOrNull(raw, "last_post_at", at),
  doorbell: str(raw, "doorbell", at),
});

const decodeStewardFields: Read<StewardFields> = (raw, at) => ({
  status: partOrNull(raw, "status", at, decodeStewardStatus),
  stale: bool(raw, "stale", at),
  paused_since: timeOrNull(raw, "paused_since", at),
  open_questions: strArr(raw, "open_questions", at),
  purpose: strOrNull(raw, "purpose", at),
});

// A `steward` that is there and cannot be read makes its Conductor unreadable.
const decodeConductor: Read<Conductor> = (raw, at) => {
  const role = str(raw, "role", at);
  return {
    name: role === STEWARD_ROLE ? formed(raw, "name", at, isStewardName) : str(raw, "name", at),
    role,
    session_id: strOrNull(raw, "session_id", at),
    title: strOrNull(raw, "title", at),
    host: strOrNull(raw, "host", at),
    topic: strOrNull(raw, "topic", at),
    text_version: intOrNull(raw, "text_version", at),
    text_ok: boolOrNull(raw, "text_ok", at),
    answers_enabled: bool(raw, "answers_enabled", at),
    running: bool(raw, "running", at),
    chat_id: strOrNull(raw, "chat_id", at),
    steward: partOrNull(raw, "steward", at, decodeStewardFields),
  };
};

const decodeTopic: Read<FleetTopic> = (raw, at) => ({
  channel: formed(raw, "channel", at, isChannel),
  purpose: str(raw, "purpose", at),
  posts_7d: int(raw, "posts_7d", at),
  last_post_at: timeOrNull(raw, "last_post_at", at),
  subscribers: strArr(raw, "subscribers", at),
  steward: strOrNull(raw, "steward", at),
});

const decodeSessionRead: Read<SessionRead> = (raw, at) => ({
  id: str(raw, "id", at),
  said: strOrNull(raw, "said", at),
  said_at: timeOrNull(raw, "said_at", at),
  doing: strOrNull(raw, "doing", at),
  as_of: timeOrNull(raw, "as_of", at),
});

const decodeLastResponse: Read<LastResponse> = (raw, at) => ({
  text: str(raw, "text", at),
  format: str(raw, "format", at),
  at: timeOrNull(raw, "at", at),
  truncated: bool(raw, "truncated", at),
});

const decodeMember: Read<StewardMember> = (raw, at) => ({
  name: str(raw, "name", at),
  host: str(raw, "host", at),
  harness: str(raw, "harness", at),
});

const decodeDecision: Read<StewardDecision> = (raw, at) => ({
  decision: str(raw, "decision", at),
  at: time(raw, "at", at),
  q_id: strOrNull(raw, "q_id", at),
  letter: strOrNull(raw, "letter", at),
  option: str(raw, "option", at),
  by: str(raw, "by", at),
  who: str(raw, "who", at),
});

const decodeDigest: Read<StewardDigest> = (raw, at) => ({
  text: str(raw, "text", at),
  at: time(raw, "at", at),
  truncated: bool(raw, "truncated", at),
});

// The snapshot that `raw` spells, `path` being the place of `raw` in its
// document. `fleet_rev`, `at` and the four lists must be there: this client
// reads no older gateway's fleet, so a snapshot that lacks one, or holds null
// for it, is refused. Each Host, Session, Conductor and Topic is read on its
// own, and one that cannot be read is left out.
export function decodeFleetSnapshot(raw: JsonValue, path: string = ""): FleetSnapshot {
  const fleet = asObject(raw, path);
  return {
    fleet_rev: int(fleet, "fleet_rev", path),
    at: time(fleet, "at", path),
    sources: decodeSources(fleet, path),
    hosts: rows(fleet, "hosts", path, decodeHost),
    sessions: rows(fleet, "sessions", path, decodeSession),
    conductors: rows(fleet, "conductors", path, decodeConductor),
    topics: rows(fleet, "topics", path, decodeTopic),
  };
}

// The on-screen read that `raw` spells, `path` being the place of `raw` in
// its document. A row that cannot be read is left out, as the snapshot's are.
export function decodeSessionsRead(raw: JsonValue, path: string = ""): SessionsRead {
  const read = asObject(raw, path);
  return {
    sessions: rows(read, "sessions", path, decodeSessionRead),
    at: time(read, "at", path),
  };
}

// The session's detail that `raw` spells, `path` being the place of `raw` in
// its document. It is about one session, so a part of it that cannot be read
// refuses the whole.
export function decodeSessionDetail(raw: JsonValue, path: string = ""): SessionDetail {
  const detail = asObject(raw, path);
  return {
    session: part(detail, "session", path, decodeSession),
    said: strOrNull(detail, "said", path),
    said_at: timeOrNull(detail, "said_at", path),
    doing: strOrNull(detail, "doing", path),
    last_response: partOrNull(detail, "last_response", path, decodeLastResponse),
    as_of: timeOrNull(detail, "as_of", path),
    at: time(detail, "at", path),
  };
}

// The steward's detail that `raw` spells, `path` being the place of `raw` in
// its document. A member or a decision that cannot be read is left out, as
// the snapshot's rows are, and a digest out of its form reads as no digest:
// the steward's members and decisions show whatever a newer gateway makes of
// its digest (C3.7).
export function decodeStewardDetail(raw: JsonValue, path: string = ""): StewardDetail {
  const detail = asObject(raw, path);
  return {
    conductor: part(detail, "conductor", path, decodeConductor),
    members: rows(detail, "members", path, decodeMember),
    decisions: rows(detail, "decisions", path, decodeDecision),
    digest: orNone(() => partOrNull(detail, "digest", path, decodeDigest)),
  };
}

// The pane's answer that `raw` spells, `path` being the place of `raw` in its
// document. Its text is kept as it was read (C0.4): the pane's call has its
// body read with each lone surrogate as U+FFFD (the `parse` of `pane` in
// net/endpoints.ts; parseJson of json.ts), so a pane that held one reaches
// this with the mark in its place and is read like any other. A value handed
// here that still holds one is refused at its place, as everywhere.
export function decodePane(raw: JsonValue, path: string = ""): PaneResponse {
  const pane = asObject(raw, path);
  return {
    session_id: formed(pane, "session_id", path, isSessionId),
    text: str(pane, "text", path),
    captured_at: time(pane, "captured_at", path),
    lines: int(pane, "lines", path),
  };
}

// The answer to a session's own flag that `raw` spells.
export function decodeSessionFlag(raw: JsonValue): SessionFlag {
  const answer = asObject(raw, "");
  return { session_id: formed(answer, "session_id", "", isSessionId), flagged_at: timeOrNull(answer, "flagged_at", "") };
}

// Whether two rows of a session differ in nothing but their ages: every field
// but `as_of` and `last_activity_at`, which move with every listing and
// change nothing a detail shows (C3.7), the open items in their order.
export function sameContent(a: FleetSession, b: FleetSession): boolean {
  return a.id === b.id && a.host === b.host && a.title === b.title && a.tool === b.tool && a.group === b.group && a.positron === b.positron
    && a.role === b.role && a.conductor === b.conductor && a.status === b.status && a.reason.code === b.reason.code
    && a.reason.text === b.reason.text && a.chat_id === b.chat_id && a.open_items.length === b.open_items.length
    && a.open_items.every((id, index) => id === b.open_items[index])
    && (a.goal?.state ?? null) === (b.goal?.state ?? null) && (a.goal?.since ?? null) === (b.goal?.since ?? null)
    && (a.goal?.wait?.until ?? null) === (b.goal?.wait?.until ?? null) && (a.goal?.wait?.next_check ?? null) === (b.goal?.wait?.next_check ?? null)
    && a.flagged_at === b.flagged_at;
}
