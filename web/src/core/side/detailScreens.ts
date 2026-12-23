// What a session's detail, a steward's and the inspector draw of the fleet's
// model (S10.5 to S10.7, S11; C3.7, C1.6): which copy of a session's row,
// what stands under Doing and whether it is grey, the last response and what
// it is as of, the title that names no Positron session, the line of a read
// that failed, the open items a detail lists, where the header of an item
// leads, what C and P open, the key of what stands over a detail's open
// items, the heading a detail's screen shows, a steward's detail and a
// topic's screen whole, and whether the page's title may name what is on
// screen. Each is decided here, once, and the screens only draw it.
// The functions are plain ones that are handed the model.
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
import type { LocalState } from "../stream/local";
import type { Conductor, FleetSession } from "../wire/fleet";
import type { Item } from "../wire/item";
import { parseWireTime } from "../wire/time";
import { heldIsGrey } from "./clock";
import { showsNoLastResponse } from "./detailPace";
import type { DigestState, FleetModel } from "./fleetModel";
import { idleLine } from "./header";
import { conductorRow, sessionRow, topicRow } from "./rows";
import type { ConductorRow, FleetRow, TopicRow } from "./rows";
import type { SideScreen } from "./screens";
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
  return sessionRow({ session, host: fleet.host(session.host), read: null, readAt: null, clock, timeZone, flagged: fleet.isFlagged(id) });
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

// What a screen made of a session's last response, kept while its text is
// the same (W7's Task 26; m11 of W4's record, measured first: web/README.md,
// "A detail's Markdown at a tick"). A detail is drawn again at every tick of
// the fleet's clock, so that its ages and its grey go on, and the Markdown
// of its last response was read and drawn anew at each: the whole of the
// text for a change of none of it. A screen hands each drawing's view here
// and is given back what it made of that text before, the very thing, which
// the engine then draws nothing of again; `make` is asked only for a text
// not yet made, once.
//
// It is kept by the text alone: a tick, an age, a heading's time and the
// grey make nothing anew. Only a Markdown response is kept: any other is
// its text as it stands, which costs nothing to draw. And what is kept
// holds hera's text, a Positron session's included, so it is let go in the
// same drawing in which the view has no such text: after every purge the
// model holds no detail (`forget()`), the view is null, and nothing of the
// text outlives that drawing here (C1.6).
//
// `D` is whatever the screen makes, an element of the page there; core
// names none.
export class LastResponseDrawn<D> {
  // The text last made of, and what was made of it; null while nothing is kept.
  #kept: { text: string; drawn: D } | null = null;

  // Whether anything is kept.
  get holds(): boolean {
    return this.#kept !== null;
  }

  // What the screen made of the text of `view`, made by `make` where that
  // text is not the one kept; null, and nothing kept, for no view, for a
  // session with no last response and for a response that is no Markdown.
  of(view: LastResponseView | null, make: (text: string) => D): D | null {
    if (view === null || view.text === null || !view.markdown) {
      this.#kept = null;
      return null;
    }
    if (this.#kept === null || this.#kept.text !== view.text) this.#kept = { text: view.text, drawn: make(view.text) };
    return this.#kept.drawn;
  }
}

// The name the fleet gives the screen `what`; null where the fleet has not
// said that its session is no Positron one (`titleIsPositron`). It is read
// for that judgement and for a pane's heading (`paneSessionName`), and is
// put in no title.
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

// Whether the page's title is `Positron item` over the fleet's screen `what`
// in `fleet`, the pairing's model, null without a pairing.
//
// A page's title never holds a session's title: a title is no identifier,
// and a browser hands the page's to the system (C1.6). The page's title is
// `pageTitle`'s, which names no session; this says only which of its two
// forms stands. It is `Positron item` for a Positron session, and until the
// fleet has said which the session is: with no model, while no snapshot is
// held, as before the first read and after every purge, and for a session
// neither the snapshot nor a detail holds. A steward's is so while the
// session its Conductor names is a Positron one. The Fleet's own and a
// topic's name no session, and are never so. The session's own title stands
// in the screen's content alone (`detailHeading`).
export function titleIsPositron(what: FleetShown, fleet: FleetModel | null): boolean {
  return nameOf(what, fleet) === null;
}

// `titleIsPositron` for the pane of the session `sessionId`: a pane's page
// is titled by the judgement of its session's detail, from its first drawing
// and before any read.
export function paneTitleIsPositron(sessionId: string, fleet: FleetModel | null): boolean {
  return titleIsPositron({ type: "session", id: sessionId }, fleet);
}

// What the heading of the pane of the session `sessionId` names beside
// `Pane` (John's decision J63 of 2026-11-24): the session's title as its row
// has it, its id where it has none, read of the fleet's model in memory,
// which an open pane is a view of; and `Positron item` in the name's place
// exactly where `paneTitleIsPositron` is true, by the one judgement: for a
// Positron session, and until the fleet has said that the session is none.
// The name is drawn in the screen's content alone, as a detail's heading
// draws it, and goes to no title, no URL, no entry's state and no store.
export function paneSessionName(sessionId: string, fleet: FleetModel | null): string {
  return nameOf({ type: "session", id: sessionId }, fleet) ?? L.positronItem;
}

// Whether the page's title names no item (P9; C1.6): `itemIsPositron`, the
// item's own rule, that a Positron item is on screen; or the side screen on
// top, `side`, is one whose title may name nothing of its session, a
// session's detail or a steward's (`titleIsPositron`) or a session's pane
// (`paneTitleIsPositron`), each from its first drawing and before any read.
// A topic's screen names no session, and with no side screen the item's rule
// stands alone.
export function positronTitled(itemIsPositron: boolean, side: SideScreen | null, fleet: FleetModel | null): boolean {
  if (itemIsPositron) return true;
  if (side === null) return false;
  switch (side.type) {
    case "pane": return paneTitleIsPositron(side.sessionId, fleet);
    case "session": return titleIsPositron({ type: "session", id: side.id }, fleet);
    case "steward": return titleIsPositron({ type: "steward", name: side.name }, fleet);
    case "topic": return false;
  }
}

// The heading the screen of `what` shows in its content, which is no title
// handed to the system: a session's title as its row has it, `row`, a
// Positron session's whole (C1.6), and `Positron item` alone while the fleet
// has no row of the session to draw; a steward's own name; a topic's channel
// after its `+`; and the Fleet's own.
export function detailHeading(what: FleetShown, row: Pick<FleetRow, "title"> | null): string {
  switch (what.type) {
    case "session": return row === null ? L.positronItem : row.title;
    case "steward": return what.name;
    case "topic": return L.plus(what.channel);
    case "fleet": return L.fleet;
  }
}

// The line the detail `what` shows over its sections: why its own last read
// failed (`detailLines`), hera's reason or the connection's line as it
// stands; and, while no snapshot is held, as after a purge, why the
// snapshot's read failed (`line`), since no detail is read without one. With
// a snapshot held the Fleet's line is the Fleet's own.
//
// `idle` says that the page may show no text now, as the screen reads it of
// the session; a caller that leaves it out says that it may. While it may
// not and no snapshot is held, the model emptied by the purge and nothing
// read until John touches the page, the line is the idle line, first and
// whatever else would stand, as on the Fleet's list (`idleLine` of
// header.ts; W7's Task 26). A session's and a steward's detail say so, and
// the inspector, whose line this is too.
export function shownLine(fleet: FleetModel, what: FleetShown, idle: boolean = false): string | null {
  const { detailLines, snapshot, line } = fleet.state.get();
  return idleLine({ held: snapshot !== null, idle }) ?? detailLines.get(shownKey(what)) ?? (snapshot === null ? line : null);
}

// A steward's purpose as its detail draws it (S10.6): TOPIC.md's text as it
// stands, and whether it is grey, which is by the read of the stewards'
// files alone and never by the listing of its session's host: that greys the
// word and the reason under Status, where the row's `as of` is.
export interface StewardPurpose { text: string; grey: boolean }

// One of a steward's decisions as its detail draws it: its line, and under
// it the option's text as the steward wrote it.
export interface StewardDecisionShown { line: string; option: string }

// What stands under a steward's Digest once John has asked for DIGEST.md
// (S10.6; `FleetModel.readDigest`).
// - reading: the ask is on its way, or waits to be made again.
// - text: DIGEST.md's text as hera served it, Markdown; null without one.
// - cut: the line under a text hera cut; null otherwise.
// - none: the line for a steward that has no DIGEST.md; null otherwise.
// - failed: why the ask failed, hera's reason or the connection's line, as
//   it stands; null otherwise.
export interface DigestShown { reading: boolean; text: string | null; cut: string | null; none: string | null; failed: string | null }

// What a steward's detail draws of the fleet's model (S10.5, S10.6).
// - listed: the fleet has listed the steward, by its snapshot or its detail:
//   its Digest section stands, and its Chat acts.
// - row: its Conductor's row as the Fleet draws it, under Status; null while
//   no snapshot is held to count its ages from.
// - purpose: null for a steward whose TOPIC.md gives none.
// - members: TOPIC.md's members, one line each, each cell as written.
// - decisions: its newest decisions in hera's order, the newest first.
// - digest: what stands under Digest.
export interface StewardShown {
  listed: boolean;
  row: ConductorRow | null;
  purpose: StewardPurpose | null;
  members: string[];
  decisions: StewardDecisionShown[];
  digest: DigestShown;
}

// What the entry `digest` of the model's digests draws; nothing for a steward John has asked no DIGEST.md of.
function digestShown(digest: DigestState | undefined): DigestShown {
  const nothing: DigestShown = { reading: false, text: null, cut: null, none: null, failed: null };
  if (digest === undefined) return nothing;
  switch (digest.type) {
    case "loading": return { ...nothing, reading: true };
    case "text": return { ...nothing, text: digest.digest.text, cut: digest.digest.truncated ? L.digestCut : null };
    case "absent": return { ...nothing, none: L.noDigest };
    case "failed": return { ...nothing, failed: digest.line };
  }
}

// The detail of the steward `name` as its screen draws it, at `nowMs` by the
// device's clock.
//
// The row is `conductorRow` of the steward's Conductor (`shownConductor`),
// with the session it names as the snapshot lists it and that session's
// host, and with no pass of the scanner's, which is the director's alone.
// The members and the decisions are those its detail's read served, each
// decision's time in its own UTC form; a decision whose stamp names no
// moment, which no decoded one is, has no line to draw. Everything is the
// model's as it stands: after a purge there is nothing of it.
export function stewardShown(fleet: FleetModel, name: string, nowMs: number, timeZone: string): StewardShown {
  const { snapshot, stewardDetails, digests } = fleet.state.get();
  const conductor = shownConductor(fleet, name), clock = fleet.clock(nowMs), detail = stewardDetails.get(name);
  const session = conductor === null || conductor.session_id === null ? null : fleet.session(conductor.session_id);
  const row = conductor === null || clock === null || snapshot === null ? null
    : conductorRow({ conductor, session, host: session === null ? null : fleet.host(session.host), sources: snapshot.sources, scannerLastPassAt: null, clock, timeZone });
  const purpose = conductor?.steward?.purpose ?? null;
  return {
    listed: conductor !== null, row,
    purpose: purpose === null ? null : { text: purpose, grey: row !== null && row.sourceGrey },
    members: (detail?.members ?? []).map((member) => L.member(member.name, member.host, member.harness)),
    decisions: (detail?.decisions ?? []).flatMap((decision) => {
      const moment = parseWireTime(decision.at);
      return moment === null ? [] : [{ line: L.decision(decision.decision, L.hmZ(moment), decision.q_id, decision.letter, decision.by, decision.who), option: decision.option }];
    }),
    digest: digestShown(digests.get(name)),
  };
}

// What a topic's screen draws of the fleet's model (S10.5).
// - purpose: the topic's purpose as agent-mail lists it, as it stands.
// - row: its row as the Fleet draws it, whose line stands under the purpose,
//   and whose grey and `as of` are the purpose's too: both are as of the
//   channels' read.
// - subscribers: the names agent-mail lists.
// - steward: the steward whose topic it is, by its name, and the words of
//   the control that opens its detail; null for a topic that none keeps.
export interface TopicShown { purpose: string; row: TopicRow; subscribers: string[]; steward: { name: string; title: string } | null }

// The topic `channel` as its screen draws it, at `nowMs` by the device's
// clock; null while the snapshot lists no such topic, and while none is
// held, as after a purge.
export function topicShown(fleet: FleetModel, channel: string, nowMs: number, timeZone: string): TopicShown | null {
  const snapshot = fleet.state.get().snapshot, topic = fleet.topic(channel), clock = fleet.clock(nowMs);
  if (snapshot === null || topic === null || clock === null) return null;
  return {
    purpose: topic.purpose, row: topicRow({ topic, sources: snapshot.sources, clock, timeZone }), subscribers: [...topic.subscribers],
    steward: topic.steward === null ? null : { name: topic.steward, title: L.stewardNamed(topic.steward) },
  };
}

// The ids of the open items the detail `what` lists (C3.7): a session's
// `open_items` and a steward's `open_questions`, as the held snapshot lists
// them, turned round: hera lists them oldest first, and the detail draws the
// newest first (J94).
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
      return [...fleet.session(what.id)?.open_items ?? []].reverse();
    case "steward":
      return [...fleet.conductor(what.name)?.steward?.open_questions ?? []].reverse();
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
// detail, and any other item to its session's. Every gateway this client
// meets serves details, so the header leads at once.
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

// Such a target that has a session to chat with: what a Chat is offered for, and what C opens.
export type ChatTarget = FleetKeyTarget & { chatSession: string };

// The line at a detail's foot while the fleet does not list what the detail
// shows, in the place of its Terminal view and its Chat, which are drawn
// only for a session or a steward that is listed (John's rule, J123 and
// J141: a control he cannot press is not drawn): that hera's list is waited
// for while no snapshot is held, and that hera lists it no longer once one
// is held that does not hold it. Null for what is listed, by the snapshot or
// by its own detail (`keyTargetOf`); and for the Fleet and a topic, whose
// screens have no such foot.
export function footLine(fleet: FleetModel, what: FleetShown): string | null {
  if ((what.type !== "session" && what.type !== "steward") || keyTargetOf(fleet, what) !== null) return null;
  return fleet.state.get().snapshot === null ? L.notListedYet : L.listedNoLonger;
}

// Whether the bar of the session's own screen has the flag's toggle (J272), which sets the flag and takes it off: hera has the flag (`flags`), the
// fleet lists the session, and it is no conductor's and no steward's, whose flag she refuses (C8.31's `not_flaggable`).
export function hasFlagToggle(session: FleetSession | null, local: LocalState): boolean {
  return local.flags === true && session !== null && session.role === null && session.conductor === null;
}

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
// - statusLine: a steward's STATUS line in the row's still form (`still` of
//   `ConductorRow`), never its drawn line, which ends in an age.
// - purpose: a steward's purpose, TOPIC.md's, as it stands.
// - lists: what stands between the panels and the write controls under
//   them, as a steward's members and its decisions stand over its Digest:
//   each list's lines, in its own place. Left out by a detail that has no
//   such control.
export interface AboveOpenItems {
  line: string | null;
  row: (Pick<FleetRow, "word" | "reason" | "asOf"> & Partial<Pick<FleetRow, "goalLine" | "flaggedLine">>) | Pick<ConductorRow, "word" | "reason" | "asOf"> | null;
  doing: DetailDoing | null;
  statusLine: string | null;
  purpose: string | null;
  lists?: readonly (readonly string[])[] | null;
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
// It reads the detail's line, the row's word, reason and `as of`, its
// goal's line, the word and since when or until when it waits, which
// comes, changes and goes with the session's goal (side/goal.ts), the line
// that says the session is flagged (J272), the doing
// line and its `as of`, a steward's STATUS line in its still form and its
// purpose, and the lines of the lists given. It reads no age and no grey: a
// drawing that only counts the ages on moves nothing, and a colour takes no
// room. An `as of` is a time of day, which stands until the read it names is
// another.
//
// The key is a sum of the texts and holds none of them, so that a model that
// keeps it from one drawing to the next keeps no word of a session over a
// purge (C1.6).
export function aboveOpenItems(p: AboveOpenItems): string {
  const { line, row, doing, statusLine, purpose } = p;
  // A session's goal line, where its row has one: a conductor's row has none, and a session with no goal none either.
  const goal = row !== null && "goalLine" in row ? row.goalLine ?? null : null, flagged = row !== null && "flaggedLine" in row ? row.flaggedLine ?? null : null;
  return sumOf(JSON.stringify([line, row === null ? null : [row.word, row.reason, row.asOf, ...(goal === null ? [] : [[goal.word, goal.sinceText, ...(goal.wait === null ? [] : [goal.wait.text])]]),
    ...(flagged === null ? [] : [flagged])], doing === null ? null : [doing.text, doing.asOf], statusLine, purpose,
    p.lists ?? null]));
}

// The key of what stands over the write controls of a steward's detail
// (`aboveOpenItems`), of `line`, its detail's line (`shownLine`), and
// `shown`, the detail as its screen draws it (`stewardShown`): over its open
// questions the line, its row's word, reason and `as of`, its STATUS line and
// its purpose; and between those panels and its Digest, its members and its
// decisions, each decision's line and its option's text. So a decision that
// hera's next read adds holds the Digest's controls for a moment, as a move
// over the panels holds theirs. What stands under the controls, the
// DIGEST.md John asked for, is not in it.
//
// The STATUS line is read in its still form (`ConductorRow.still`), which
// holds no clock's text: the drawn line ends in the age of the steward's
// last post, in whole seconds below a minute, and the detail is drawn at
// every tick, so a key of the drawn line would hold every write control for
// the settle time of each second of the minute after a steward posts.
export function aboveStewardsControls(line: string | null, shown: Pick<StewardShown, "row" | "purpose" | "members" | "decisions">): string {
  const { row, purpose } = shown;
  return aboveOpenItems({ line, row, doing: null, statusLine: row === null ? null : row.still, purpose: purpose === null ? null : purpose.text,
    lists: [shown.members, shown.decisions.flatMap((decision) => [decision.line, decision.option])] });
}
