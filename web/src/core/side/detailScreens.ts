// What a session's detail, a steward's and the inspector draw of the fleet's
// model (S10.5 to S10.7, S11; C3.7, C1.6): which copy of a session's row,
// what stands under Doing and whether it is grey, the last response and what
// it is as of, the title that names no Positron session, the line of a read
// that failed, the open items a detail lists, where the header of an item
// leads, what C and P open, and the key of what stands over a detail's open
// items. Each is decided here, once, and the screens only draw it.
// Side/FleetDetailScreens.swift, carried, less its DetailPanels; with
// FleetKeyTarget and keyTarget(of:) of Side/FleetSections.swift, which need
// the model. The Swift's members of FleetModel are plain functions here that
// are handed the model.
//
// Every function reads the model's state as it stands and changes nothing:
// none of them reads hera, and none keeps what it is handed. Every text is a
// member of the lines or hera's own, passed through: a session's word and
// its reason reach a screen through rows.ts alone, and this file reads no
// reason's code and holds no word. All of it is made from the fleet, which is
// held in memory only (C1.6): nothing here is stored.
//
// A session's id and a steward's name that these functions hand on come from
// the fleet, whose decoder checks their form, or from an item, whose own they
// are; one that reaches a path or a history entry is checked there
// (routes.ts, endpoints.ts).
import { paneSession } from "../item/canAct";
import * as L from "../lines";
import type { Conductor, FleetSession } from "../wire/fleet";
import type { Item } from "../wire/item";
import { parseWireTime } from "../wire/time";
import { heldIsGrey } from "./clock";
import { showsNoLastResponse } from "./detailPace";
import type { FleetModel } from "./fleetModel";
import { sessionRow } from "./rows";
import type { ConductorRow, FleetRow } from "./rows";
import { shownKey } from "./shown";
import type { FleetShown } from "./shown";

// The `format` of a last response that is Markdown (C3.7); any other is shown as plain text.
const MARKDOWN = "markdown";
// What the id of a steward's own question begins with (C0.5).
const STEWARD_QUESTION = "stq:";

// C11.0's {time} of `stamp` in `timeZone`; null for no stamp, and for one
// that names no moment, which no decoded stamp is.
function timeOf(stamp: string | null, timeZone: string): string | null {
  const moment = stamp === null ? null : parseWireTime(stamp);
  return moment === null ? null : L.hm(moment, timeZone);
}

// `as of {time}` of `stamp`; null where the stamp names no moment, the line having no form without a time.
function asOfLine(stamp: string, timeZone: string): string | null {
  const time = timeOf(stamp, timeZone);
  return time === null ? null : L.asOf(time);
}

// The session whose pane a screen opens, and the host it is on (S6.9).
export interface PaneSession { sessionId: string; host: string }

// The session whose pane `item` opens, on the asker's own host; null for an
// item no session asks. Whether an item has a pane is the item's one rule
// (`paneSession` of canAct.ts): this adds the host beside it.
export function paneSessionOf(item: Item): PaneSession | null {
  const sessionId = paneSession(item);
  return sessionId === null ? null : { sessionId, host: item.asker.host };
}

// The session `id` as its detail and the inspector draw it: the snapshot's
// row, and only for a session the snapshot no longer lists, or while none is
// held, the copy its detail last served.
//
// The snapshot's row is the one every fleet view draws, and its `as_of`
// belongs to the `at` it is judged by. The detail's copy is as of the
// detail's own read, which is made again only every 30 s, while the
// snapshot's `at` moves with every frame: judged against that clock, a fresh
// session of hera's would read grey with `as of {time}` between two reads of
// its detail. The copy stands in only where there is no row: an archived
// session's, beside `Session not listed.`, greys by its own listing's age,
// as it should.
export function shownSession(fleet: FleetModel, id: string): FleetSession | null {
  return fleet.session(id) ?? fleet.state.get().sessionDetails.get(id)?.session ?? null;
}

// The Conductor of the steward `name` as its detail draws it: the snapshot's, else the copy its detail last served.
export function shownConductor(fleet: FleetModel, name: string): Conductor | null {
  return fleet.conductor(name) ?? fleet.state.get().stewardDetails.get(name)?.conductor ?? null;
}

// The row of the session `id` as its detail's head and the inspector draw it
// (`shownSession`), at `nowMs` by the device's clock: its word, its reason,
// its age and its grey, without the on-screen read's line, since a detail
// shows what the session does under a heading of its own. Null for a session
// neither the snapshot nor a detail holds, and while no snapshot is held to
// count an age from.
export function detailRow(fleet: FleetModel, id: string, nowMs: number, timeZone: string): FleetRow | null {
  const session = shownSession(fleet, id), clock = fleet.clock(nowMs);
  if (session === null || clock === null) return null;
  return sessionRow({ session, host: fleet.host(session.host), read: null, readAt: null, clock, timeZone });
}

// What a session's detail shows under Doing (S10.6).
// - text: the doing line as the detail's read served it.
// - grey: as the session's row is, or because the detail's reply is more
//   than 90 s behind the snapshot.
// - asOf: `as of {time}`, from the detail's reply, while that reply's age
//   greys the text; null while the text is not grey, and while it is grey
//   only as its row is, whose own `as of` stands in the detail's head.
export interface DetailDoing { text: string; grey: boolean; asOf: string | null }

// What the detail of the session `id` shows under Doing, at `nowMs` by the
// device's clock: the doing line its own read served, whatever its kind
// (C3.7); null for a session with no detail held, and while that names no
// work.
//
// The text is the detail's and its colour the row's, which is as of the
// host's listing (`detailRow`): grey as the row is, under the row's own
// `as of` in the head. And the model keeps a detail while its reads are
// refused or get no answer and after its view has gone, under a snapshot
// that is read on: once the detail's reply is more than 90 s behind the held
// snapshot's `at` (`heldIsGrey`, the rule of a row's last line and of the
// last response), the text is grey too, with its own `as of {time}` from
// that reply's `at`, so that a doing line of any age is never drawn as what
// the session does now, and no colour says it alone.
export function detailDoing(fleet: FleetModel, id: string, nowMs: number, timeZone: string): DetailDoing | null {
  const { sessionDetails, snapshot } = fleet.state.get(), detail = sessionDetails.get(id);
  if (detail === undefined || detail.doing === null) return null;
  const rowGrey = detailRow(fleet, id, nowMs, timeZone)?.grey ?? false;
  const held = snapshot !== null && heldIsGrey(detail.at, snapshot.at);
  return { text: detail.doing, grey: rowGrey || held, asOf: held ? asOfLine(detail.at, timeZone) : null };
}

// A session's last response as its detail and the inspector draw it (S10.6).
// - heading: `Last response {time}`, of the response's own time, without it
//   where the response carries none; `No last response` for a session that
//   has none.
// - text: the response as hera served it, whole; null for a session that
//   has none.
// - markdown: hera says the text is Markdown; any other format is drawn as
//   plain text.
// - cut: hera cut the text.
// - none: hera read the session and it has no last response: the heading
//   says so, and there is no text.
// - grey: the text is as of a read too old, or of a snapshot too old.
// - asOf: `as of {time}` while the text is grey, so that no colour says it
//   alone; null while it is not.
export interface LastResponseView { heading: string; text: string | null; markdown: boolean; cut: boolean; none: boolean; grey: boolean; asOf: string | null }

// What stands for a session hera read that has said nothing: one line,
// which is of no read's age and so has no grey and no `as of` of its own.
const NO_LAST_RESPONSE: LastResponseView = { heading: L.noLastResponse, text: null, markdown: false, cut: false, none: true, grey: false, asOf: null };

// The last response of the session `id` as its detail draws it, at `nowMs`
// by the device's clock.
//
// Null for a session with no detail held, and for one whose last response
// hera has not read, `last_response` and `as_of` both null: nothing is said
// of it, since `No last response` would say what nobody has seen, and the
// model reads such a detail again soon. A session hera read that has none
// says so (`showsNoLastResponse`).
//
// A response is grey as the model judges it (`lastResponseIsGrey`): by the
// age of the read its text comes from, by its reply's age against the held
// snapshot, or because the snapshot itself is old. While grey it says what
// it is as of: the read its text comes from, the detail's `as_of`, and where
// the reply gave none, that reply's own `at`.
export function lastResponseView(fleet: FleetModel, id: string, nowMs: number, timeZone: string): LastResponseView | null {
  const detail = fleet.state.get().sessionDetails.get(id);
  if (detail === undefined) return null;
  const response = detail.last_response;
  if (response === null) return showsNoLastResponse(detail) ? NO_LAST_RESPONSE : null;
  const grey = fleet.lastResponseIsGrey(id, nowMs);
  return { heading: L.lastResponse(timeOf(response.at, timeZone)), text: response.text, markdown: response.format === MARKDOWN, cut: response.truncated, none: false,
    grey, asOf: grey ? asOfLine(detail.as_of ?? detail.at, timeZone) : null };
}

// The name the screen `what` is titled by; null where its title may name
// none and is `Positron item` (`detailTitle`).
function nameOf(what: FleetShown, fleet: FleetModel | null): string | null {
  switch (what.type) {
    case "fleet":
      return L.fleet;
    case "topic":
      return L.plus(what.channel);
    case "session": {
      const session = fleet === null ? null : shownSession(fleet, what.id);
      return session === null || session.positron ? null : session.title ?? session.id;
    }
    case "steward": {
      if (fleet === null || fleet.state.get().snapshot === null) return null;
      const sessionId = shownConductor(fleet, what.name)?.session_id ?? null;
      const session = sessionId === null ? null : fleet.session(sessionId);
      return session !== null && session.positron ? null : what.name;
    }
  }
}

// The title of the fleet's screen `what` in `fleet`, the pairing's model,
// null without a pairing.
//
// A browser hands a page's title to the system (C1.6), so a detail's is
// `Positron item` for a Positron session, and until the fleet has said which
// the session is: with no model, while no snapshot is held, as before the
// first read and after every purge, and for a session neither the snapshot
// nor a detail holds. Else it is the name: a session's title, or its id when
// it has none, as its row's is; and a steward's own name, unless the session
// its Conductor names is a Positron one. The Fleet's own and a topic's name
// no session.
export function detailTitle(what: FleetShown, fleet: FleetModel | null): string {
  return nameOf(what, fleet) ?? L.positronItem;
}

// Whether the title of the screen `what` is `Positron item` (`detailTitle`):
// the page's title then names nothing of the session either.
export function titleIsPositron(what: FleetShown, fleet: FleetModel | null): boolean {
  return nameOf(what, fleet) === null;
}

// `titleIsPositron` for the pane of the session `sessionId`: a pane's page
// is titled by the judgement of its session's detail, from its first drawing
// and before any read.
export function paneTitleIsPositron(sessionId: string, fleet: FleetModel | null): boolean {
  return titleIsPositron({ type: "session", id: sessionId }, fleet);
}

// The line the detail `what` shows over its sections: why its own last read
// failed (`detailLines`), hera's reason or the connection's line as it
// stands; and, while no snapshot is held, as after a purge, why the
// snapshot's read failed (`line`), since no detail is read without one. With
// a snapshot held the Fleet's line is the Fleet's own.
export function shownLine(fleet: FleetModel, what: FleetShown): string | null {
  const { detailLines, snapshot, line } = fleet.state.get();
  return detailLines.get(shownKey(what)) ?? (snapshot === null ? line : null);
}

// The ids of the open items the detail `what` lists (C3.7): a session's
// `open_items` and a steward's `open_questions`, as the held snapshot lists
// them.
//
// Null while the model cannot say: no snapshot is held, as from every purge
// until the fleet is read again. A detail then keeps the panels it drew.
// With a snapshot held it is the list: an empty one for a row that lists
// none, and for a session or a steward the snapshot no longer lists, whose
// panels then go, though its detail's last copy may still be drawn beside
// `Session not listed.`; and for the Fleet and a topic, which have none.
export function openItemsOf(fleet: FleetModel, what: FleetShown): string[] | null {
  if (fleet.state.get().snapshot === null) return null;
  switch (what.type) {
    case "session":
      return fleet.session(what.id)?.open_items ?? [];
    case "steward":
      return fleet.conductor(what.name)?.steward?.open_questions ?? [];
    case "fleet":
    case "topic":
      return [];
  }
}

// Where the header of `item` leads (S10.7): to a steward's detail or to a
// session's; null for an item that names neither.
//
// With a snapshot held, an item whose `asker.steward` names a Conductor of
// the fleet's leads to that steward's detail, whether or not the steward has
// a session, and any other item to the detail of its `asker.session_id`'s
// session.
//
// With none held, `fleet` null among it, as on the item's screen before any
// fleet view has opened, the item alone says: a steward's own question, its
// id beginning `stq:` with `asker.steward` set, leads to that steward's
// detail, and any other item to its session's. The native app leads nowhere
// until a fleet is held; every gateway this client meets serves details, so
// the header leads at once.
export function detailAskedBy(item: Item, fleet: FleetModel | null): Extract<FleetShown, { type: "session" | "steward" }> | null {
  const { steward, session_id: sessionId } = item.asker;
  const held = fleet !== null && fleet.state.get().snapshot !== null;
  const itsSteward = steward !== null && (held ? fleet.conductor(steward) !== null : item.id.startsWith(STEWARD_QUESTION));
  if (itsSteward) return { type: "steward", name: steward };
  return sessionId === null ? null : { type: "session", id: sessionId };
}

// What C and P open for a session or a steward (S6.9, S11), from its detail's buttons and from the keys alike.
// - chatSession: the session whose chat hera is asked for; null for a
//   steward with no session, which has none to chat with.
// - positron: whether that session is a Positron one.
// - pane: the pane P opens, a session's; null for a steward, whose detail
//   has no Pane.
export interface FleetKeyTarget { chatSession: string | null; positron: boolean; pane: PaneSession | null }

// What C and P open for the detail `what`: a session's chat and its pane, on
// the host the fleet lists it on; a steward's session's chat. Null until the
// fleet has listed the session or the steward, by its snapshot or its detail
// (`shownSession`, `shownConductor`), and for the Fleet and a topic.
export function keyTargetOf(fleet: FleetModel, what: FleetShown): FleetKeyTarget | null {
  switch (what.type) {
    case "session": {
      const session = shownSession(fleet, what.id);
      return session === null ? null : { chatSession: what.id, positron: session.positron, pane: { sessionId: what.id, host: session.host } };
    }
    case "steward": {
      const conductor = shownConductor(fleet, what.name);
      if (conductor === null) return null;
      const session = conductor.session_id === null ? null : fleet.session(conductor.session_id);
      return { chatSession: conductor.session_id, positron: session !== null && session.positron, pane: null };
    }
    case "fleet":
    case "topic":
      return null;
  }
}

// The texts that stand over a detail's open items, whose change can move
// the panels under them.
// - line: the detail's line (`shownLine`).
// - row: the head's row, a session's (`detailRow`) or a steward's
//   (`conductorRow` of rows.ts), of which the word, the reason and the
//   `as of` are read; null while there is none.
// - doing: what stands under Doing (`detailDoing`), a session's.
// - statusLine: a steward's STATUS line, its row's `line`.
// - purpose: a steward's purpose, TOPIC.md's, as it stands.
export interface AboveOpenItems {
  line: string | null;
  row: Pick<FleetRow, "word" | "reason" | "asOf"> | Pick<ConductorRow, "word" | "reason" | "asOf"> | null;
  doing: DetailDoing | null;
  statusLine: string | null;
  purpose: string | null;
}

// Two sums of 32 bits over the UTF-16 units of `text`, each by its own
// multiplier, mixed into one another at the end, as sixteen hexadecimal
// digits (the public-domain `cyrb53` mix, kept at its full 64 bits). It
// guards against nothing but chance: two texts that differ have the same
// sum once in 2^64.
function sumOf(text: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let at = 0; at < text.length; at += 1) {
    const unit = text.charCodeAt(at);
    a = Math.imul(a ^ unit, 2654435761);
    b = Math.imul(b ^ unit, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  const hex = (sum: number): string => (sum >>> 0).toString(16).padStart(8, "0");
  return hex(b) + hex(a);
}

// The key of what stands over a detail's open items: one that differs
// whenever one of those texts does, each in its own place, a text that is
// not there differing from an empty one. Whoever draws the panels tells
// their clock of a move when the key is another than at the last drawing, so
// that a tap meant for what stood under the finger a moment ago starts
// nothing on what took its place.
//
// It reads the detail's line, the row's word, reason and `as of`, the doing
// line and its `as of`, a steward's STATUS line and its purpose. It reads no
// age and no grey: a drawing that only counts the ages on moves nothing, and
// a colour takes no room.
//
// The key is a sum of the texts and holds none of them, so that a model that
// keeps it from one drawing to the next keeps no word of a session over a
// purge (C1.6).
export function aboveOpenItems(p: AboveOpenItems): string {
  const { line, row, doing, statusLine, purpose } = p;
  return sumOf(JSON.stringify([line, row === null ? null : [row.word, row.reason, row.asOf], doing === null ? null : [doing.text, doing.asOf], statusLine, purpose]));
}
