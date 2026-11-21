// The fleet's samples as the bodies hera would serve (C3.7, C3.2), for a
// scripted answer and for a test that reads one. `fleet-full` is C3.7's
// example at 2026-11-07T22:20:05Z: six sessions on hera, andoria-08 and clio,
// the director and nix-steward, two topics. `fleet-every-word` has a session
// for each status word and one of a status no build lists, and a steward with
// no session. `fleet-reads` holds what the reads of those sessions and each
// steward's detail serve, and `pane` a pane's text. Every body is read anew
// from its sample, so a test that changes one changes its own.
import { decodeFleetSnapshot } from "../../src/core/wire/fleet";
import type { FleetSnapshot } from "../../src/core/wire/fleet";
import { parseJson } from "../../src/core/wire/json";
import type { JsonObject, JsonValue } from "../../src/core/wire/json";
import { fixture } from "./node";

// The sessions of `fleet-full`, by what each one is there: on hera the
// session that waits on John, a Positron session at work, the director's and
// nix-steward's; on andoria-08 one with a background workflow; on clio, which
// is unreachable, one as of its last listing.
export const IDS = {
  ares: "0a1b2c3d-1794000000",
  positron: "9b8a7c6d-1794005000",
  director: "3c4d5e6f-1794001200",
  steward: "5e6f7a8b-1794003600",
  andoria: "7f6e5d4c-1794002400",
  clio: "1a2b3c4d-1794000600",
};

// The samples' now, where the tests' clock starts: the `at` of both fleets.
export const AT = "2026-11-07T22:20:05.000Z";

// The two fleets, in the order a session or a steward is looked for.
const FLEETS = ["fleet-full", "fleet-every-word"] as const;

// `value` as the object a sample holds at `what`; anything else is a sample this file does not know.
function objectAt(value: JsonValue | undefined, what: string): JsonObject {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("the samples hold no object at " + what);
  return value;
}

// A sample's document.
function sample(name: string): JsonObject {
  return objectAt(parseJson(fixture(name)), name);
}

// The member of `parent` under its own key `key`, an object; null when it has no such key.
function held(parent: JsonObject, key: string, what: string): JsonObject | null {
  return Object.hasOwn(parent, key) ? objectAt(parent[key], what) : null;
}

// The row of the list `key` of the first fleet that has one whose `named` is `value`; null when neither has.
function rowNamed(key: string, named: string, value: string): JsonObject | null {
  for (const name of FLEETS) {
    const rows = sample(name)[key];
    if (!Array.isArray(rows)) throw new Error("the samples hold no list at " + key);
    for (const row of rows) {
      const one = objectAt(row, key);
      if (one[named] === value) return one;
    }
  }
  return null;
}

// What `fleet-reads` holds of the session `id`; null for a session it does not hold.
function readOf(id: string): JsonObject | null {
  return held(objectAt(sample("fleet-reads")["sessions"], "sessions"), id, "sessions");
}

// When a read was made: the sample's own `as_of` where it has that key, a null among them, and `at` otherwise.
function asOf(read: JsonObject | null, at: string): JsonValue {
  return read !== null && Object.hasOwn(read, "as_of") ? read["as_of"] ?? null : at;
}

// The value of `read` under `key`, null for a session the sample does not hold and for a key it leaves out.
function valueOf(read: JsonObject | null, key: string): JsonValue {
  return read?.[key] ?? null;
}

// `GET /v1/fleet`: the sample's document, after `change` has had it.
export function fleetBody(name: "fleet-full" | "fleet-every-word", change?: (raw: { [key: string]: JsonValue }) => void): JsonValue {
  const raw = sample(name);
  change?.(raw);
  return raw;
}

// C3.7's example fleet as the client reads it.
export function fleetFull(): FleetSnapshot {
  return decodeFleetSnapshot(fleetBody("fleet-full"));
}

// A change of `fleet-full` (fleetBody's `change`) that sets its orders apart.
// In C3.7's example the three sessions under the hosts were last active in
// the hosts' own order, the Positron session on hera, then andoria-08's,
// then clio's, so a run sorted by last activity and one left by host read
// the same. Here andoria-08's is the newest, a second after the Positron
// session's: by last activity andoria, positron, clio; by host positron,
// andoria, clio; by status clio, positron, andoria. The sample itself is a
// copy of the Swift's, held to it byte for byte (test/fixtures.test.ts), and
// is not changed.
export function activityApart(raw: { [key: string]: JsonValue }): void {
  const sessions = raw["sessions"];
  if (!Array.isArray(sessions)) throw new Error("the samples hold no list at sessions");
  const andoria = sessions.map((row) => objectAt(row, "sessions")).find((row) => row["id"] === IDS.andoria);
  if (andoria === undefined) throw new Error("fleet-full holds no session on andoria-08");
  andoria["last_activity_at"] = "2026-11-07T22:19:59.000Z";
}

// C3.7's example fleet with its orders set apart (activityApart), as the client reads it.
export function fleetFullApart(): FleetSnapshot {
  return decodeFleetSnapshot(fleetBody("fleet-full", activityApart));
}

// The fleet of every word as the client reads it.
export function fleetWords(): FleetSnapshot {
  return decodeFleetSnapshot(fleetBody("fleet-every-word"));
}

// `GET /v1/sessions?ids=`: in the order given, each id that `fleet-reads`
// holds. Its `doing` is null where the sample marks `idle_work`, since the
// on-screen read names no shell, monitor or watcher (C11.9); its `as_of` is
// the sample's own where the sample has that key and `at` otherwise.
export function readsBody(ids: readonly string[], at: string = AT): JsonValue {
  const sessions: JsonValue[] = [];
  for (const id of ids) {
    const read = readOf(id);
    if (read === null) continue;
    sessions.push({ id, said: valueOf(read, "said"), said_at: valueOf(read, "said_at"),
      doing: read["idle_work"] === true ? null : valueOf(read, "doing"), as_of: asOf(read, at) });
  }
  return { sessions, at };
}

// `GET /v1/sessions/{id}`: the session's row from `fleet-full`, else from
// `fleet-every-word`, with what `fleet-reads` holds of it: the doing line
// whatever its kind, and `as_of` as readsBody gives it. A session that
// `fleet-reads` does not hold has said nothing as of `at`; one that neither
// fleet lists is a test's mistake.
export function detailBody(id: string, at: string = AT): JsonValue {
  const session = rowNamed("sessions", "id", id);
  if (session === null) throw new Error("no sample lists the session " + id);
  const read = readOf(id);
  return { session, said: valueOf(read, "said"), said_at: valueOf(read, "said_at"), doing: valueOf(read, "doing"),
    last_response: valueOf(read, "last_response"), as_of: asOf(read, at), at };
}

// `GET /v1/stewards/{name}`: the Conductor of that name from the fleet that
// lists it, with the members and the decisions `fleet-reads` holds for it,
// and the sample's own digest when `digest` is true, else null, as the read
// without `digest=1` serves it. A steward that no sample lists is a test's
// mistake.
export function stewardBody(name: string, digest: boolean = false): JsonValue {
  const conductor = rowNamed("conductors", "name", name);
  const detail = held(objectAt(sample("fleet-reads")["stewards"], "stewards"), name, "stewards");
  if (conductor === null || detail === null) throw new Error("no sample lists the steward " + name);
  return { conductor, members: valueOf(detail, "members"), decisions: valueOf(detail, "decisions"), digest: digest ? valueOf(detail, "digest") : null };
}

// `GET /v1/sessions/{id}/pane` (C3.2): the sample `pane`, which holds a text
// and its count of lines, with the session and the time of the capture, and
// `text` in place of the sample's when one is given.
export function paneBody(sessionId: string, text?: string, capturedAt: string = AT): JsonValue {
  const pane = sample("pane");
  return { session_id: sessionId, text: text ?? valueOf(pane, "text"), captured_at: capturedAt, lines: valueOf(pane, "lines") };
}
