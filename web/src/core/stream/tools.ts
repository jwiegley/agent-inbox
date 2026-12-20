// The tools over the Inbox's list, Filter and Select, and the parts of the
// filter's form: which of them are drawn (John's rule, J141, as the lead
// applied it to them on 2026-12-04: a control he cannot use is not drawn,
// and no line stands in its place to say why).
//
// Until then both tools stood over every list, an empty one among them.
// Select picks notices and nothing else: over a list with no notice it
// opened a mode with no checkbox, a Mark read that could not be pressed and
// a line saying so. Over an empty Inbox, `Nothing waiting`, Filter opened a
// form of four selects that could not be opened, each under `Nothing to
// choose.`; and over any small list a part the list held nothing of was such
// a select.
//
// What is wanted (`toolsWanted`):
//
// - Filter, while a filter is set, since it is how he lets it go; while its
//   form is open, since a control he is using does not leave; and else while
//   the list draws a row and the form would hold a part (`formHasPart`).
//   Over an empty list with no filter set there is no tool.
// - Select, while the list draws a notice's row, which is all it picks; and
//   for as long as he is in its mode, whatever the list then holds.
//
// The form's parts (`filterParts`): the kinds the stream's items hold, and
// for each of host and group the values they hold, each with
// what the filter is set to beside it, so that a part that is set can always
// be let go. A part with nothing to choose is left out.
//
// And when (`ToolsShown`). The tools stand at the list's head, in a room
// that is kept whether or not a tool is in it, so that no row moves as one
// comes or goes; and under his own rule that nothing under his pointer
// changes but by his own act (J117), what is drawn follows what is wanted
// only where no pointer rests on it:
//
// - with no pointer in the tools' room, or a finger's, which rests nowhere:
//   at once;
// - with the pointer on Filter: Filter stays as it is, and Select comes and
//   goes beside it, after it, where the pointer is not;
// - with the pointer elsewhere in the room, where a tool would come or
//   stands: nothing comes and nothing goes until it has left.
//
// Select stands after Filter. Where Select is drawn and Filter is not, in
// its mode over a list that another hand emptied, Filter's place is kept
// unseen before it (`room`), so that the control he is on does not move.
//
// And where the pointer rests is his to change, and no one else's
// (`ToolsRest`; audit-60c, finding 5). An engine tells the room that the
// pointer left it whenever what stands under the pointer is the room's no
// more, and so it does, with no move of his, when the page draws something
// over the room: a sheet, which is a dialog over the whole page, the key
// map's and the palette's among them, or the cover of a page that is put
// away. Until 2026-12-19 every such word was his leaving: with a notice
// come while his mouse rested where Select would stand, so that Select was
// held off, the key map opened and shut brought Select under the mouse
// that had not moved, and a press at rest turned its mode on. Whether he
// left is judged by where the pointer is, as the list judges it
// (pointers.ts, `leftByHisHand`): told to have left for something of the
// page, at a point inside the place the room shows, the pointer is under
// something drawn over the room and rests where it did; it has left where
// it is outside that place, or went to nothing of the page. From such a
// word on the pointer is followed over the whole page, since the room
// hears nothing of it while it is covered: a move out of the room's place,
// or off the page, is his leaving; and a move inside that place leaves it
// in the room, on no part the room named before, so that nothing comes or
// goes under it (audit-62, F1).
import type { FilterChoices } from "./choices";
import type { StreamFilter } from "./filter";
import { leftByHisHand } from "./pointers";
import type { Box } from "./pointers";
import type { ScreenRow } from "./screen";

// The parts of the filter's form, each as the values it offers, in the form's order: the kinds as checkboxes, and one select for each of the two.
// An empty list is a part that is left out.
export interface FilterParts { kinds: string[]; host: string[]; group: string[] }

// The values offered, and after them the ones the filter is set to that the stream no longer holds.
function withSet(offered: readonly string[], set: readonly (string | null)[]): string[] {
  return [...offered, ...set.filter((value): value is string => value !== null && !offered.includes(value))];
}

// The form's parts for what the stream's items offer, `choices`, under the filter `filter`, null for none.
export function filterParts(choices: FilterChoices, filter: StreamFilter | null): FilterParts {
  return {
    kinds: withSet(choices.kinds, filter?.kinds ?? []),
    host: withSet(choices.hosts, [filter?.host ?? null]),
    group: withSet(choices.groups, [filter?.group ?? null]),
  };
}

// Whether the form would hold a part at all: a kind to tick or a select with something to choose. Its `Risky only` narrows a list and is no part
// of an empty one's form.
export function formHasPart(parts: FilterParts): boolean {
  return parts.kinds.length > 0 || parts.host.length > 0 || parts.group.length > 0;
}

// Whether the list draws a row at all, of any kind; and whether it draws a notice's row, which Select can pick: an item's row as it stands now,
// in a section or in an unreachable host's group that is open. A row of what was is picked by nothing.
export function drawsARow(sections: readonly { rows: readonly ScreenRow[] }[]): boolean {
  return sections.some((section) => section.rows.length > 0);
}
export function drawsANotice(sections: readonly { rows: readonly ScreenRow[] }[]): boolean {
  const notice = (row: ScreenRow): boolean => (row.type === "item" ? row.item.kind === "notice" : row.type === "group" && row.rows.some(notice));
  return sections.some((section) => section.rows.some(notice));
}

// Which of the two tools are drawn.
export interface StreamTools { filter: boolean; select: boolean }

// What the list asks for now (the head of this file).
// - rows: the list draws a row. notice: it draws a notice's.
// - filterSet: a filter is on the stream. formOpen: its form is open.
// - formHasPart: the form would hold a part.
// - picking: he is in Select's mode.
export function toolsWanted(p: { rows: boolean; notice: boolean; filterSet: boolean; formOpen: boolean; formHasPart: boolean; picking: boolean }): StreamTools {
  return { filter: p.filterSet || p.formOpen || (p.rows && p.formHasPart), select: p.picking || p.notice };
}

// Where a pointer that rests stands by the tools: `away` from their room, a finger and no pointer among it; on `filter`; or elsewhere in the `room`.
export type ToolsPointer = "away" | "filter" | "room";

// What is drawn of the tools, and whether Filter's place is kept unseen before a Select that stands without it.
export interface ToolsDrawn extends StreamTools { room: boolean }

// The tools as they are drawn, which follow what is wanted only where no pointer rests on what would change (the head of this file). It keeps what
// it last said, for as long as the list's screen that made it.
export class ToolsShown {
  #held: StreamTools | null = null;

  // The tools of this drawing, for what the list wants and where the pointer rests.
  take(wanted: StreamTools, pointer: ToolsPointer): ToolsDrawn {
    const held = this.#held;
    if (held === null || pointer === "away") this.#held = { ...wanted };
    else if (pointer === "filter") this.#held = { filter: held.filter, select: wanted.select };
    const shown = this.#held ?? wanted;
    return { ...shown, room: shown.select && !shown.filter };
  }
}

// Where a pointer that rests stands by the tools, as the room and the page hear of it (the head of this file): what
// `ToolsShown.take` is given. It keeps where the room last heard the pointer, and whether the pointer was since told
// to have left for something drawn over the room (covered), from when the page's own word of it is taken. Each
// telling gives back where the pointer rests after it. It lasts as long as the list's screen that made it.
export class ToolsRest {
  #at: ToolsPointer = "away";
  #covered = false;

  // Where the pointer rests by the tools.
  get at(): ToolsPointer {
    return this.#at;
  }

  // Whether the pointer was told to have left for something drawn over the room, and is followed over the page: only then does the screen
  // measure the room for a move it hears elsewhere.
  get covered(): boolean {
    return this.#covered;
  }

  // The room heard the pointer in it, coming or moving: on Filter, or elsewhere in the room.
  seen(on: "filter" | "room"): ToolsPointer {
    this.#covered = false;
    this.#at = on;
    return on;
  }

  // An engine says that the pointer left the room: `to` is where it says the pointer is, and whether it went to
  // something of the page; `shown` is the box the room shows of itself in the window, null where it shows none.
  // Still inside that box, over something of the page, the pointer is under something drawn over the room: it rests
  // where it did, and is followed from here (`moved`, `wentOff`). Anywhere else, it has left by his hand.
  left(to: { x: number; y: number; onThePage: boolean }, shown: Box | null): ToolsPointer {
    if (this.#at === "away" || leftByHisHand(to, shown)) return this.#gone();
    this.#covered = true;
    return this.#at;
  }

  // The page heard the pointer move at `to`, elsewhere than in the room. While the pointer is under something drawn
  // over the room, a move out of the place the room shows is his leaving. A move inside it leaves the pointer in the
  // room, and on no part of it that the room named before (audit-62, F1): the room said `filter` of where the pointer
  // was, and of where it is now, under the sheet, nothing says but the point. So it rests in the `room`, under which
  // nothing comes and nothing goes until it has left: kept as on Filter, a mouse moved under the key map from Filter
  // to where Select will stand had Select drawn under it when a notice came. Filter's box is not asked for the part:
  // `room` is the stricter of the two wherever the pointer is, Filter's own place among it, and what it costs is a
  // Select that comes beside Filter only once the room hears the pointer again.
  // A pointer that is not covered is the room's own to tell of, and this says nothing of it.
  moved(to: { x: number; y: number }, shown: Box | null): ToolsPointer {
    if (!this.#covered) return this.#at;
    if (leftByHisHand({ ...to, onThePage: true }, shown)) return this.#gone();
    this.#at = "room";
    return this.#at;
  }

  // The page heard the pointer go to nothing of the page, as when it leaves the window: his leaving, where it was covered.
  wentOff(): ToolsPointer {
    return this.#covered ? this.#gone() : this.#at;
  }

  #gone(): ToolsPointer {
    this.#covered = false;
    this.#at = "away";
    return "away";
  }
}
