// The stream as John sees it (S5; J82): three sections of rows, the title
// and the sections' headers, and the filter and its bar. StreamModel.swift,
// carried, and since J82 laid out by what an item is and not by its run: the
// questions, which have options to answer by; then the chats; then the
// notices and every item of another kind; each newest first (J82, J94).
//
// The gateway decides which items are in the stream (C1.1, C2.5). The model
// draws the rows from the items whose `stream` is not null, adds only the
// device's own marks, and counts every number shown from the rows the Inbox
// lists (J126).
//
// What the stream's screen draws of these rows while it is shown is the
// list's own (J91; stable.ts): the rows as they stood at its fresh open,
// each where it was drawn, and what came since at the end. The model keeps
// the stream's true order, which the pass, the pager, the palette and the
// questions pinned over a chat walk.
//
// The model holds nothing back (J91): the native list held its arrivals
// behind a pill while John touched or scrolled it (S5.7), and the web list
// puts an arrival at its own end instead, so every update applies to the
// model's view at once, an arrival among the rest.
import * as L from "../lines";
import { Cell } from "../observe";
import type { Health } from "../wire/health";
import { underQuestion } from "../chat/underQuestion";
import type { Item } from "../wire/item";
import { cameBack, submitOnly } from "./submits";
import type { Counts } from "../wire/sync";
import { filterLabel, filterMatches } from "./filter";
import type { StreamFilter } from "./filter";
import { runOf, sectionOf, SECTIONS } from "./local";
import type { LocalState, Section } from "./local";

// One row of the stream (S5.1).
//
// - item: an item of the stream.
// - unreachable: the items of one section on a host that `health.hosts`
//   marks unreachable, which no one can answer, gathered at the end of their
//   section (S4.8). `since` is when the host became unreachable, as the
//   gateway wrote it.
// - notSent: the outbox's answers too old to go by themselves, the review
//   line at the head of the questions, whose answers they are (S9.5): one
//   row over those of both runs.
export type StreamRow = { type: "item"; item: Item } | { type: "unreachable"; section: Section; host: string; since: string | null; items: Item[] }
  | { type: "notSent"; count: number };

// An item's own id. A group is `unreachable-{section}-{host}`
// (`unreachable-questions-clio`), the identifier an open group is known by,
// and the outbox's row is `not-sent`.
export function rowId(row: StreamRow): string {
  switch (row.type) {
    case "item": return row.item.id;
    case "unreachable": return "unreachable-" + row.section + "-" + row.host;
    case "notSent": return "not-sent";
  }
}

// What the stream's screen draws, as one value.
export interface StreamView {
  // Each section's rows: the newest update's, under the filter.
  sections: Record<Section, StreamRow[]>;
  // inboxTitle's line: how many items the Inbox lists, then each unreachable host's.
  title: string;
  // How many items the Inbox lists, whatever the filter: the number of its title and of its badge (John's word of
  // 2026-12-03: "If the inbox is empty, there should be no content on the right and no badge"). Null before hera's first word.
  listed: number | null;
  // How many of them the list shows, under the filter: `listed` less what the filter hides. It is what the page reads
  // to know that the list beside the pane shows nothing (App.tsx), where the title and the badge keep the whole number.
  // It is no number of the page's, and counts an item whose row the list still keeps off (`keepsOff`), which `listed`
  // does not: the row is on its way, and the pane beside the list is not cleared as beside an Inbox he has emptied.
  showing: number | null;
  // Each section's header, with the number of the section's rows: the words
  // alone before hera's first counts.
  headers: Record<Section, string>;
  // The filter on the stream, or null. A new model has none, so every load of the page clears it (S5.5).
  filter: StreamFilter | null;
  // filtered's line while a filter is on, else null: the filter's own words,
  // the rows it hides of those shown without it, and those of them that hera
  // puts in the blocking run, in whichever section.
  filterBar: string | null;
  // The number of the last update, counted from 1, which departedSince reads by; 0 before the first.
  generation: number;
}

// A filter clears itself after this long without a touch (S5.5).
export const FILTER_IDLE_MS = 600_000;

// How many updates' departures departedSince gives at most. A screen reads
// after each change of its rows; one that has read none for that many
// updates was not drawn meanwhile, so that no finger was down on a row of it.
export const DEPARTURES_KEPT = 100;

// The director's fixed words for a Pi session's goal draft that it could not verify (the director's
// monitor_sessions.py): an item that carries them asks nothing that can be answered here.
const LOCAL_ONLY = ": local interaction required; the complete pending draft and live controls could not be verified";

// What a key asks of the stream (section 8): J, K, and Return or O.
export type StreamKey = "next" | "previous" | "open";

// One update's rows before the filter, its counts, and the ids of its items in the stream.
interface Arranged {
  sections: Record<Section, StreamRow[]>;
  counts: Counts | null;
  // The ids of the items whose `stream` is not null, the ones being sent among them.
  members: ReadonlySet<string>;
  // The items the Inbox does not list because the session submits them by itself (submits.ts).
  submits: Item[];
  // The items in the stream that are no rows by John's rule of what the Inbox lists (J123, J125), newest first, the ones being sent left out.
  unlisted: Item[];
  // The ids of the items whose answer waits in the outbox: the list draws no row of one (J100; stable.ts), and no number counts one.
  waiting: ReadonlySet<string>;
}

// A section's rows, each section's own list.
function emptySections(): Record<Section, StreamRow[]> {
  return { questions: [], chats: [], notices: [] };
}

const NOTHING: Arranged = { sections: emptySections(), counts: null, members: new Set<string>(), submits: [], unlisted: [], waiting: new Set<string>() };

// Newest `since` first, then by id (J82, and again J94 of 2026-12-01, which
// turned back J91's oldest first): what was asked last stands first in its
// section at a fresh open. What comes while the list is shown is still put
// after everything drawn (stable.ts), and takes its place in this order at
// the next fresh open. The wire's form of a moment is of one width and in
// digits (C0.3), so its text sorts as its moments do.
function byNewestThenId(a: Item, b: Item): number {
  if (a.since !== b.since) return a.since < b.since ? 1 : -1;
  return L.byCodeUnit(a.id, b.id);
}

// Hera's line for a session's own question that only words of John's answer (the gateway's `vocab.TYPED_ANSWER`,
// C8.15): the wire's value, compared whole, never shown from here.
const TYPED_ANSWER = "A typed answer: answer at the terminal";

// The rows of the items whose `stream` is not null and that are not being
// sent, each in its section (sectionOf), a section's newest `since` first,
// then by id. A section's items on hosts `health.hosts` marks unreachable
// gather in one row for each host at its end, hosts by name, and the
// questions are headed by the row of the answers not sent, where there are
// any, those of both runs as one.
function arrange(items: readonly Item[], counts: Counts | null, health: Health | null, local: LocalState, unsubmitted: ReadonlySet<string>,
  whole: (item: Item) => Item): Arranged {
  const down = (health?.hosts ?? []).filter((host) => !host.reachable);
  const downHosts = [...new Set(down.map((host) => host.host))].sort(L.byCodeUnit);
  // John's word of 2026-12-03 (J123): "I should never see entries in the inbox that I cannot interact with, unless
  // they are critical notices." An item that can only be answered at its terminal (`marks.needs_pane`) offers him
  // nothing here but a look at the terminal: it is no row of the Inbox. A notice is told to him whatever it offers.
  // And of the same morning (J125): "99% of the time, messages from stewards or conductors are just uninteresting. I
  // care about interacting with sessions." What a steward or a conductor says, a chat's line or a notice, is no row
  // of the Inbox; it is read on that steward's or conductor's own screen in the Fleet. A question of theirs that he
  // can answer stays, since a lane or a decision waits on it.
  // And at about 12:54 PST: "Just omit all conductor and steward messages altogether." So nothing a steward or a
  // conductor asks or says is a row, a question of theirs too, which an hour before he had kept (J131). They are
  // known by their asker, which every item of theirs carries (shape/chats.py `shape_conductor_chat`, the `stq:`
  // questions). NOT by `source`: "conductor" is the wire's name for the gateway's direct route, and every ordinary
  // session's chat and prose question has it; c93a801b read it as the conductor's and hid them all for 21 minutes.
  const said = (item: Item): boolean => item.asker.conductor !== null || item.asker.steward !== null;
  // Nor is the director's word that a Pi session's goal draft "could not be verified" a row (John, 2026-12-04, of
  // "Confirm Goal Draft: local interaction required; the complete pending draft and live controls could not be
  // verified for Discord Q&A": "It presents *nothing* useful to me, and I don't ever want to see entries like this.
  // They just force me to mark them read"). It comes as a chat of the session's, with nothing to answer, and is
  // known by the director's own fixed words (monitor_sessions.py), read off the copy of the item that has its text;
  // hera is to stop making an item of it.
  const unverified = (item: Item): boolean => item.kind === "chat" && (whole(item).ask ?? "").includes(LOCAL_ONLY);
  // And of 2026-12-08 (J189), of two sessions that stood asking him for words of his own while the Inbox showed
  // neither: "I'd like to see those too, even though they are not poll questions, since they are questions that must
  // be answered in order to progress the goal." A session's own question that takes only a typed answer is marked as
  // one for its terminal by hera's fixed line (TYPED_ANSWER, the gateway's `vocab.TYPED_ANSWER`), and it is a row
  // from now on: a session stands still on it. Every other question that needs its terminal stays out, as J123 says.
  // And a chat that hera marks while its session stands in a question (CC-170; chat/underQuestion.ts) is the row it
  // was: the mark comes and goes with each question the session asks, and a row that left and came back with it
  // would move the list twice by no press of his.
  // And of 2026-12-09 (J198), of the fleet's summary under an Inbox that lists nothing: "I just want to be able to very
  // quickly just click on items and resume them or send that question". A press there writes into its session's
  // chat, and a chat row at that press would end the empty Inbox and take the summary from under his next (seen in a
  // browser on the first form). The message parks its chat as hera takes it (C3.4, CC-180), so she lists none; and
  // while the press's calls are out (`local.quiet`) the list makes no row of that session's chat, whatever frame of
  // it comes before her answer. Once she has answered, the chat is a row where she lists it: at its session's reply,
  // and at a delivery that did not reach the session.
  const quiet = (item: Item): boolean => item.chat !== null && local.quiet.has(item.chat.session_id);
  // And of 2026-12-23 (J272), of a session he has flagged as one that needs him at the computer: "If any further
  // notifications or messages come through for that one, they won't show up. I won't get notifications about them, and
  // they won't show up in the inbox." hera stamps each item of such a session (C8.31), and until her word of a flag he
  // has just set the page keeps out by itself what the session asks meanwhile (`local.flagging`); the items it had in
  // the stream at his press are on their way with the write (`local.sending`), as any item is that he deals with. A
  // stamp says nothing under a gateway that has no flag, one gone back to: it can clear none (health's `session_flags`).
  const flagged = (item: Item): boolean => (item.asker.flagged === true && health?.session_flags === true)
    || (item.asker.session_id !== null && !local.sending.has(item.id) && local.flagging?.has(item.asker.session_id) === true);
  const rowOfTheInbox = (item: Item): boolean => !said(item) && !unverified(item) && !quiet(item) && !flagged(item)
    && (sectionOf(item) === "notices" || item.marks.needs_pane === null || item.marks.needs_pane === TYPED_ANSWER || underQuestion(item));
  const answerable = items.filter((item) => item.stream !== null && rowOfTheInbox(item));
  const unlisted = items.filter((item) => item.stream !== null && !rowOfTheInbox(item) && !local.sending.has(item.id)).sort(byNewestThenId);
  // A review whose one button is Submit answers is submitted for him and is no row (submits.ts), unless that failed
  // or was undone, here or on another device. A Positron review is held without its options, so whether it has the
  // one button is read off the copy the session has read of it (`whole`): until that has come it is a row like any.
  const submits = answerable.filter((item) => submitOnly(whole(item)) !== null && !unsubmitted.has(item.id) && !cameBack(item));
  const inStream = answerable.filter((item) => !submits.includes(item));
  const listed = inStream.filter((item) => !local.sending.has(item.id)).sort(byNewestThenId);
  const notSent = local.notSent;

  const rowsOf = (section: Section): StreamRow[] => {
    const inSection = listed.filter((item) => sectionOf(item) === section);
    const rows: StreamRow[] = [];
    if (section === "questions" && notSent > 0) rows.push({ type: "notSent", count: notSent });
    for (const item of inSection) if (!downHosts.includes(item.asker.host)) rows.push({ type: "item", item });
    for (const host of downHosts) {
      const gathered = inSection.filter((item) => item.asker.host === host);
      if (gathered.length > 0) rows.push({ type: "unreachable", section, host, since: down.find((one) => one.host === host)?.since ?? null, items: gathered });
    }
    return rows;
  };

  return { sections: { questions: rowsOf("questions"), chats: rowsOf("chats"), notices: rowsOf("notices") }, counts, members: new Set(inStream.map((item) => item.id)), submits, unlisted,
    waiting: local.queued };
}

// The items the rows stand for, in order, each group's in its place; the outbox's row stands for none.
function itemsOf(rows: readonly StreamRow[]): Item[] {
  return rows.flatMap((row) => (row.type === "item" ? [row.item] : row.type === "unreachable" ? row.items : []));
}

// The sections' rows one after another, in the page's order.
function inOrder(sections: Record<Section, readonly StreamRow[]>): StreamRow[] {
  return SECTIONS.flatMap((section) => sections[section]);
}

// Each section's rows as `each` makes them of its own.
function eachSection(sections: Record<Section, readonly StreamRow[]>, each: (rows: readonly StreamRow[]) => StreamRow[]): Record<Section, StreamRow[]> {
  return { questions: each(sections.questions), chats: each(sections.chats), notices: each(sections.notices) };
}

// The rows `filter` leaves: the items it matches, each group cut to its items
// that match and dropped when none does, and the outbox's rows, which are no
// items. An item's kind is the filter's to read off `whole` of it, the copy
// the session holds with its text (filterMatches; CC-210).
function under(filter: StreamFilter | null, rows: readonly StreamRow[], whole: (item: Item) => Item): StreamRow[] {
  if (filter === null) return [...rows];
  const keep = (item: Item): boolean => filterMatches(filter, item, whole(item));
  const kept: StreamRow[] = [];
  for (const row of rows) {
    if (row.type === "notSent") kept.push(row);
    else if (row.type === "item") {
      if (keep(row.item)) kept.push(row);
    } else {
      const items = row.items.filter(keep);
      if (items.length > 0) kept.push({ type: "unreachable", section: row.section, host: row.host, since: row.since, items });
    }
  }
  return kept;
}


export class StreamModel {
  // What the screen draws. It is set once for each change, whole, never part
  // by part: by every update and every setFilter, and by expireFilter only
  // when it changed what is shown.
  readonly view: Cell<StreamView>;

  readonly #now: () => number;
  // The newest update, before the filter.
  #latest: Arranged = NOTHING;
  #filter: StreamFilter | null = null;
  #lastTouch: number | null = null;
  #generation = 0;
  // By item id, the generation of the update in which a row shown left the
  // stream, resolved elsewhere, for the last DEPARTURES_KEPT updates, less
  // the items that have come back into the stream since (departedSince). A
  // row the device's `sending` mark took is not among them, since its item is
  // still in the stream. Nothing is drawn from it.
  readonly #departures = new Map<string, number>();

  // The ids of the items whose rows the list on screen keeps off its drawing (`keepsOff`); none while no list says so.
  #keptOff: ReadonlySet<string> = new Set<string>();

  // The ids of the reviews the session could not submit by itself, or whose submit he undid: they are rows, with their button (submits.ts).
  readonly unsubmitted = new Set<string>();

  // The copy the session holds of `item` with its text, where it has one of that version; the item itself otherwise.
  // The session sets it (app/session.ts): a Positron item is kept without its options, and only its read copy says
  // whether a review has Submit answers alone, and whether a question lists no option, which the filter by kind
  // tells from a poll (filter.ts, `filterKind`; CC-210).
  whole: (item: Item) => Item = (item) => item;

  // The items of the newest update that are no rows because the session submits them by itself.
  get submits(): Item[] {
    return this.#latest.submits;
  }

  // `now` is the clock, in milliseconds, which the filter's idle time is read by.
  constructor(now: () => number) {
    this.#now = now;
    this.view = new Cell<StreamView>(this.#drawn());
  }

  // Takes the stream as the gateway and the device's marks now give it, all
  // of it at once. `items` are the items in the stream; one out of it is not
  // drawn.
  update(items: readonly Item[], counts: Counts | null, health: Health | null, local: LocalState): void {
    const wasShown = this.orderedIds;
    const latest = arrange(items, counts, health, local, this.unsubmitted, this.whole);
    this.#latest = latest;
    this.#generation += 1;
    for (const [id, left] of this.#departures)
      if (latest.members.has(id) || this.#generation - left >= DEPARTURES_KEPT) this.#departures.delete(id);
    for (const id of wasShown) if (!latest.members.has(id)) this.#departures.set(id, this.#generation);

    this.view.set(this.#drawn());
  }

  // The ids of the rows that left the stream, resolved elsewhere, in the
  // updates after `generation` (the last DEPARTURES_KEPT at most), less those
  // whose items have come back into the stream since. It empties nothing:
  // each screen that draws the stream reads it after each change of its rows,
  // by the generation it last read, so that a second update before it reads,
  // such as the one the outbox's flush makes when it marks an answer as
  // sending, hides none of the first one's departures from it (S5.7). The
  // screen cancels a swipe on such a row and shows its `reason.text` before
  // the row fades.
  departedSince(generation: number): ReadonlySet<string> {
    const left = new Set<string>();
    for (const [id, at] of this.#departures) if (at > generation) left.add(id);
    return left;
  }

  // Empties what departedSince gives: the rows that left were not resolved
  // elsewhere, as when a revocation ends the pairing and every row goes with
  // it.
  clearDeparted(): void {
    this.#departures.clear();
  }

  // The list on screen says which items' rows it keeps off its drawing, by their ids (stable.ts, `keptOff`): a
  // Positron item's, until its text is in hand or has been waited for. The numbers are counted without them from
  // then on (`#drawn`), so that what the title, the badge and a section's header say is what the list shows (J126;
  // audit-53, Q4(a)): until 2026-12-18 each counted such an item from hera's word of it, and stood one over the
  // rows for the 1.5 to 3 s before its row was drawn. A list that is on screen no more keeps none off, and says so.
  // The view is set only where the ids are others than those held; the stream's order, its rows and what left it
  // are as they were, and the update's number with them.
  keepsOff(ids: ReadonlySet<string>): void {
    if (ids.size === this.#keptOff.size && [...ids].every((id) => this.#keptOff.has(id))) return;
    this.#keptOff = new Set(ids);
    this.view.set(this.#drawn());
  }

  // Sets the filter, or clears it with null. It counts as a touch for the filter's idle clock.
  setFilter(filter: StreamFilter | null): void {
    this.#filter = filter;
    this.#lastTouch = this.#now();
    this.view.set(this.#drawn());
  }

  // Notes a touch at `atMs`, which restarts the filter's idle clock.
  touched(atMs: number): void {
    this.#lastTouch = atMs;
  }

  // Clears the filter once FILTER_IDLE_MS have passed since the last touch.
  expireFilter(nowMs: number): void {
    if (this.#filter === null || this.#lastTouch === null || nowMs - this.#lastTouch < FILTER_IDLE_MS) return;
    this.setFilter(null);
  }

  // The stream's true order, which the pass and the pager take (S5.7): the
  // ids of the newest update's items under the filter, the questions, then
  // the chats, then the notices, each newest first with its unreachable
  // groups' items last.
  get orderedIds(): string[] {
    return this.rows.map((item) => item.id);
  }

  // The items of the stream's rows in its true order (orderedIds). It is the
  // one read of the rows' items, which the pager walks and the stream's
  // screen opens and picks from, so that none of them reads the cache for
  // them.
  get rows(): Item[] {
    return itemsOf(under(this.#filter, inOrder(this.#latest.sections), this.whole));
  }

  // The items of the newest update in the stream's true order, whatever the
  // filter hides: what the filter's sheet offers its choices from (S5.5), so
  // that a filter on one host still offers the others. The items being sent
  // are not among them, as in `rows`.
  get unfiltered(): Item[] {
    return itemsOf(inOrder(this.#latest.sections));
  }

  // The items the Inbox lists, whatever the filter hides, in the stream's true
  // order: the ones `listed` counts, so one whose answer waits in the outbox
  // is not among them (J100). What the page's own notifications read (J224;
  // core/notifyHere.ts): an item that comes to be among them has become a
  // row of the Inbox by the list's own rule, and one that is among them no
  // more has left it.
  get listedItems(): Item[] {
    const waiting = this.#latest.waiting;
    return this.unfiltered.filter((item) => !waiting.has(item.id));
  }

  // The items of the newest update that wait on John and are no rows of the
  // Inbox by his rule of what it lists: what a steward or a conductor asks or
  // says, and a question or a chat that needs its terminal. His rule is of
  // the Inbox ("entries in the inbox"; "it is read on that steward's or
  // conductor's own screen"), so a chat's screen still pins those of its
  // asker over its composer (chat/questions.ts), where a steward's question
  // is answered now that it is no row. Newest first; the items being sent are
  // not among them, as in `rows`, and neither is a review the session
  // submits by itself.
  get unlisted(): Item[] {
    return this.#latest.unlisted;
  }

  // The view of the model as it stands: the newest update under the filter,
  // with the gateway's numbers.
  #drawn(): StreamView {
    const latest = this.#latest, filter = this.#filter;
    const blocking = (items: readonly Item[]): number => items.filter((item) => runOf(item) === "blocking").length;
    const shown = latest.sections;

    let filterBar: string | null = null;
    if (filter !== null) {
      const hidden = itemsOf(inOrder(shown)).filter((item) => !filterMatches(filter, item, this.whole(item)));
      filterBar = L.filtered(filterLabel(filter), hidden.length, blocking(hidden));
    }

    // Every number is counted from the rows the Inbox lists (John's word of 2026-12-03: a badge of 1 stood over an
    // empty list). The gateway's numbers (C2.6) count items the Inbox does not list: one answered and held, one that
    // can only be answered at its terminal, what a steward merely says.
    // And an item whose answer waits in the outbox is no row (J100; stable.ts draws none), so it is in no number: with
    // hera out of reach, the last question answered left `Inbox 1` and a badge of 1 over a list that read `Nothing
    // waiting`, and the pane was never cleared, for as long as she stayed away (the browser run of 2026-12-03).
    // Nor is an item whose row the list on screen keeps off until its text is in hand (`keepsOff`; stable.ts), for as
    // long as it is kept off: the number goes up in the drawing that draws the row, and not before it.
    const counts = latest.counts, keptOff = this.#keptOff;
    const rowsIn = (rows: readonly StreamRow[]): Item[] => itemsOf(rows).filter((item) => !latest.waiting.has(item.id));
    const counted = (rows: readonly StreamRow[]): Item[] => rowsIn(rows).filter((item) => !keptOff.has(item.id));
    const of = (section: Section): number | null => (counts === null ? null : counted(shown[section]).length);
    const listed = counts === null ? null : counted(inOrder(shown)).length;
    // The title names each unreachable host with the number of its items, as it did from the gateway's counts
    // (C2.6): counted now from the rows too, the items gathered in that host's groups, so that it agrees with the
    // list under it. They are among `listed`, as they were among the gateway's `unread`.
    const onHost = new Map<string, number>();
    for (const row of inOrder(shown)) if (row.type === "unreachable") onHost.set(row.host, (onHost.get(row.host) ?? 0) + counted([row]).length);
    const sections = eachSection(shown, (rows) => under(filter, rows, this.whole));
    return {
      sections,
      title: L.inboxTitle(listed, Object.fromEntries(onHost)),
      listed,
      showing: counts === null ? null : rowsIn(inOrder(sections)).length,
      headers: { questions: L.questionsHeader(of("questions")), chats: L.chatsHeader(of("chats")), notices: L.noticesHeader(of("notices")) },
      filter,
      filterBar,
      generation: this.#generation,
    };
  }
}
