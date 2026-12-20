// The tools over the Inbox's list and the parts of the filter's form
// (src/core/stream/tools.ts; J141 as the lead applied it on 2026-12-04):
// which are wanted, which parts the form holds, and what is drawn of the
// tools where a pointer rests by them.
import { describe, expect, it } from "vitest";
import { filterChoices } from "../../../src/core/stream/choices";
import type { StreamFilter } from "../../../src/core/stream/filter";
import type { ScreenRow } from "../../../src/core/stream/screen";
import { drawsANotice, drawsARow, filterParts, formHasPart, ToolsRest, ToolsShown, toolsWanted } from "../../../src/core/stream/tools";
import type { StreamTools, ToolsPointer } from "../../../src/core/stream/tools";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { fixture } from "../../support/node";

const NONE: StreamFilter = { kinds: [], host: null, group: null, riskyOnly: false };
const item = (name: string, over: Partial<Item> = {}): Item => ({ ...decodeItem(parseJson(fixture(name))), ...over });
const POLL = item("c17-poll");
// The same poll as a notice.
const NOTICE = item("c17-poll", { id: "page:0123456789abcdef0123456789abcdef", kind: "notice" });

// A row of the list's as the screen draws it, of which the tools read its type, its item's kind and a group's rows.
const row = (of: Item): ScreenRow => ({ type: "item", key: of.id, itemId: of.id, item: of }) as unknown as ScreenRow;
const was = (of: Item): ScreenRow => ({ type: "was", key: of.id, itemId: of.id, item: of }) as unknown as ScreenRow;
const group = (...rows: ScreenRow[]): ScreenRow => ({ type: "group", key: "host:clio", rows }) as unknown as ScreenRow;
const REVIEW: ScreenRow = { type: "review", key: "review", line: "2 answers not sent" };
const sections = (...rows: ScreenRow[]): { rows: ScreenRow[] }[] => [{ rows: [] }, { rows }];

describe("the parts of the filter's form", () => {
  it("holdsWhatTheStreamsItemsOfferAndLeavesOutAPartWithNothingToChoose", () => {
    const parts = filterParts(filterChoices([POLL]), null);
    expect(parts).toEqual({ kinds: ["poll"], host: [POLL.asker.host], group: POLL.asker.group === null ? [] : [POLL.asker.group] });
    expect(formHasPart(parts)).toBe(true);
  });

  it("keepsWhatTheFilterIsSetToSoThatItCanBeLetGo", () => {
    const set: StreamFilter = { ...NONE, kinds: ["chat"], host: "vulcan" };
    const parts = filterParts(filterChoices([POLL]), set);
    expect([parts.kinds, parts.host]).toEqual([["poll", "chat"], [POLL.asker.host, "vulcan"]]);
    // What the filter is set to and the stream holds is offered once.
    expect(filterParts(filterChoices([POLL]), { ...NONE, kinds: ["poll"], host: POLL.asker.host }).host).toEqual([POLL.asker.host]);
    // With no item at all only what is set is a part.
    const none = filterParts(filterChoices([]), { ...NONE, group: "alpha" });
    expect([none, formHasPart(none)]).toEqual([{ kinds: [], host: [], group: ["alpha"] }, true]);
  });

  // CC-210. A filter set to `poll` over a stream whose one question lists no option: the form offers the ask, which
  // the stream holds, and keeps the poll, which it does not, so that it can be let go.
  it("offersTheAskTheStreamHoldsAndKeepsAPollThatIsSet", () => {
    const asks = item("c17-poll", { id: "page:" + "5".repeat(32), options: [] });
    expect(filterParts(filterChoices([asks]), null).kinds).toEqual(["ask"]);
    expect(filterParts(filterChoices([asks]), { ...NONE, kinds: ["poll"] }).kinds).toEqual(["ask", "poll"]);
    expect(filterParts(filterChoices([asks, POLL]), { ...NONE, kinds: ["poll"] }).kinds).toEqual(["poll", "ask"]);
    // And a filter set to `ask` over a stream that holds none keeps it.
    expect(filterParts(filterChoices([POLL]), { ...NONE, kinds: ["ask"] }).kinds).toEqual(["poll", "ask"]);
  });

  it("holdsNoPartForAnEmptyStreamWithNoFilter", () => {
    const parts = filterParts(filterChoices([]), null);
    expect([parts, formHasPart(parts)]).toEqual([{ kinds: [], host: [], group: [] }, false]);
    // `Risky only` is no part: it narrows a list, and an empty one has nothing to narrow.
    expect(formHasPart(filterParts(filterChoices([]), { ...NONE, riskyOnly: true }))).toBe(false);
  });
});

describe("what the list draws, as the tools read it", () => {
  it("drawsARowOfAnyKindAndANoticeOnlyWhereOneCanBePicked", () => {
    expect([drawsARow([]), drawsARow(sections()), drawsANotice(sections())]).toEqual([false, false, false]);
    expect([drawsARow(sections(row(POLL))), drawsANotice(sections(row(POLL)))]).toEqual([true, false]);
    expect([drawsARow(sections(row(POLL), row(NOTICE))), drawsANotice(sections(row(POLL), row(NOTICE)))]).toEqual([true, true]);
    // A notice in an unreachable host's group that is open is drawn; in one that is shut its row is not.
    expect([drawsANotice(sections(group(row(POLL), row(NOTICE)))), drawsANotice(sections(group())), drawsARow(sections(group()))]).toEqual([true, false, true]);
    // A row of what was is picked by nothing, and the row of the answers not sent is no notice; each is a row.
    expect([drawsANotice(sections(was(NOTICE))), drawsANotice(sections(group(was(NOTICE)))), drawsANotice(sections(REVIEW))]).toEqual([false, false, false]);
    expect([drawsARow(sections(was(NOTICE))), drawsARow(sections(REVIEW))]).toEqual([true, true]);
  });
});

describe("the tools the list wants", () => {
  const OFF = { rows: false, notice: false, filterSet: false, formOpen: false, formHasPart: false, picking: false };

  it("wantsNoToolOverAnEmptyListWithNoFilterSet", () => {
    expect(toolsWanted(OFF)).toEqual({ filter: false, select: false });
    // Nor Filter where rows are drawn and the form would hold no part: the row of the answers not sent alone, or rows of what was.
    expect(toolsWanted({ ...OFF, rows: true })).toEqual({ filter: false, select: false });
    // Nor where the form would hold a part and the list draws no row, as while it gathers.
    expect(toolsWanted({ ...OFF, formHasPart: true })).toEqual({ filter: false, select: false });
  });

  it("wantsFilterWhileTheListDrawsARowItsFormHasAPartFor", () => {
    expect(toolsWanted({ ...OFF, rows: true, formHasPart: true })).toEqual({ filter: true, select: false });
  });

  it("keepsFilterWhileAFilterIsSetAndWhileItsFormIsOpenWhateverTheListHolds", () => {
    // A filter that hides every row: Filter is how he lets it go.
    expect(toolsWanted({ ...OFF, filterSet: true })).toEqual({ filter: true, select: false });
    // The form open over a list that another hand emptied: the control he is using does not leave.
    expect(toolsWanted({ ...OFF, formOpen: true })).toEqual({ filter: true, select: false });
  });

  it("wantsSelectOnlyWhileTheListDrawsANoticeAndForAsLongAsHeIsInItsMode", () => {
    expect(toolsWanted({ ...OFF, rows: true, formHasPart: true, notice: true })).toEqual({ filter: true, select: true });
    expect(toolsWanted({ ...OFF, rows: true, formHasPart: true, notice: false })).toEqual({ filter: true, select: false });
    // In its mode it stays, over a list with no notice left and over an empty one.
    expect(toolsWanted({ ...OFF, rows: true, formHasPart: true, picking: true })).toEqual({ filter: true, select: true });
    expect(toolsWanted({ ...OFF, picking: true })).toEqual({ filter: false, select: true });
  });
});

// What is drawn follows what is wanted only where no pointer rests on what would change (J117).
describe("the tools as they are drawn under a pointer that rests", () => {
  const NO: StreamTools = { filter: false, select: false }, FILTER: StreamTools = { filter: true, select: false }, BOTH: StreamTools = { filter: true, select: true };

  it("followsAtOnceWithNoPointerInTheirRoom", () => {
    const shown = new ToolsShown();
    expect(shown.take(NO, "away")).toEqual({ filter: false, select: false, room: false });
    expect(shown.take(FILTER, "away")).toEqual({ filter: true, select: false, room: false });
    expect(shown.take(BOTH, "away")).toEqual({ filter: true, select: true, room: false });
    expect(shown.take(NO, "away")).toEqual({ filter: false, select: false, room: false });
  });

  it("drawsItsFirstDrawingAsWantedWhereverThePointerIs", () => {
    expect(new ToolsShown().take(BOTH, "room")).toEqual({ filter: true, select: true, room: false });
    expect(new ToolsShown().take(FILTER, "filter")).toEqual({ filter: true, select: false, room: false });
  });

  it("letsSelectComeAndGoBesideAFilterThePointerRestsOnAndKeepsFilter", () => {
    const shown = new ToolsShown();
    shown.take(FILTER, "away");
    // A notice arrives, and leaves: Select comes after Filter and goes, and Filter stands.
    expect(shown.take(BOTH, "filter")).toEqual({ filter: true, select: true, room: false });
    expect(shown.take(FILTER, "filter")).toEqual({ filter: true, select: false, room: false });
    // The list empties by another hand: Filter stays under the pointer until it has left.
    expect(shown.take(NO, "filter")).toEqual({ filter: true, select: false, room: false });
    expect(shown.take(NO, "away")).toEqual({ filter: false, select: false, room: false });
  });

  it("bringsAndTakesNothingWhileThePointerRestsElsewhereInTheRoom", () => {
    // A first row arrives on an empty list with the pointer where Filter would stand: no tool comes until it has left.
    const empty = new ToolsShown();
    empty.take(NO, "away");
    expect(empty.take(BOTH, "room")).toEqual({ filter: false, select: false, room: false });
    expect(empty.take(BOTH, "room")).toEqual({ filter: false, select: false, room: false });
    expect(empty.take(BOTH, "away")).toEqual({ filter: true, select: true, room: false });
    // The pointer on Select as the last notice leaves by another hand: Select stays until it has left.
    expect(empty.take(FILTER, "room")).toEqual({ filter: true, select: true, room: false });
    expect(empty.take(NO, "room")).toEqual({ filter: true, select: true, room: false });
    expect(empty.take(FILTER, "away")).toEqual({ filter: true, select: false, room: false });
  });

  it("keepsFiltersPlaceUnseenBeforeASelectThatStandsWithoutIt", () => {
    // In Select's mode over a list that another hand emptied, with no filter set: Filter is not drawn, and Select stands where it stood.
    const shown = new ToolsShown();
    shown.take(BOTH, "away");
    expect(shown.take({ filter: false, select: true }, "away")).toEqual({ filter: false, select: true, room: true });
    // Left, with nothing to pick: neither stands, and no room is kept before nothing.
    expect(shown.take(NO, "away")).toEqual({ filter: false, select: false, room: false });
  });
});

// audit-60c, finding 5 (John, 2026-12-03: "If there is a button under my cursor, there should never, ever, be any way in which the content under
// that cursor can change without me explicitly changing it"). An engine tells the tools' room that the pointer left it whenever what stands
// under the pointer is the room's no more, and so it does, with no move of his, when the page draws a sheet over the room or the cover of a page
// that is put away. The screen took every such word for his leaving: a Select held off under a mouse at rest came to stand under it while the key
// map was open, and a press at rest after the sheet turned its mode on. Whether he left is judged by where the pointer is, as for the list
// (pointers.ts, `leftByHisHand`): inside the place the room shows, over something of the page, he has not.
describe("where a pointer rests by the tools, as an engine tells of it (audit-60c)", () => {
  // The room shows itself from 65 to 121 down the window and from 0 to 390 across it; Select would stand at 150, 93.
  const shown = { left: 0, top: 65, right: 390, bottom: 121 };
  const inside = { x: 150, y: 93 };

  it("restsWhereTheRoomLastHeardItAndIsAwayUntilThen", () => {
    const rest = new ToolsRest();
    expect(rest.at).toBe("away");
    expect([rest.seen("room"), rest.at]).toEqual(["room", "room"]);
    expect([rest.seen("filter"), rest.at]).toEqual(["filter", "filter"]);
  });

  it("aLeavingForSomethingDrawnOverTheRoomIsNoneOfHisAndThePointerRestsWhereItDid", () => {
    for (const on of ["room", "filter"] as const) {
      const rest = new ToolsRest();
      rest.seen(on);
      expect(rest.covered, on).toBe(false);
      // The key map came to stand under the mouse: the engine names the sheet's own element, at the point where the mouse rests.
      expect([rest.left({ ...inside, onThePage: true }, shown), rest.at, rest.covered], on).toEqual([on, on, true]);
      // The sheet shut, an engine may say that the pointer is in the room again, or say nothing: it rests where it did either way.
      expect(rest.at, on).toBe(on);
      expect([rest.seen(on), rest.covered], on).toEqual([on, false]);
    }
  });

  it("aLeavingToOutsideTheRoomOrOffThePageIsHis", () => {
    const tellings: [string, { x: number; y: number; onThePage: boolean }, { left: number; top: number; right: number; bottom: number } | null][] = [
      ["onto the list under the room", { x: 150, y: 140, onThePage: true }, shown],
      ["onto the page's heading over it", { x: 150, y: 40, onThePage: true }, shown],
      ["off the page, through the room's own edge", { x: 2, y: 93, onThePage: false }, shown],
      ["a room that shows nothing of itself", { ...inside, onThePage: true }, null],
    ];
    for (const [what, to, box] of tellings) {
      const rest = new ToolsRest();
      rest.seen("room");
      expect([rest.left(to, box), rest.at, rest.covered], what).toEqual(["away", "away", false]);
    }
    // A pointer that was never heard in the room has nothing to keep: its leaving is a leaving.
    const never = new ToolsRest();
    expect([never.left({ ...inside, onThePage: true }, shown), never.covered]).toEqual(["away", false]);
  });

  it("aPointerUnderSomethingDrawnOverTheRoomIsFollowedOverThePageUntilItLeavesByHisHand", () => {
    const covered = (): ToolsRest => {
      const rest = new ToolsRest();
      rest.seen("room");
      rest.left({ ...inside, onThePage: true }, shown);
      return rest;
    };
    // A move under the sheet inside the room's place: it rests there still.
    let rest = covered();
    expect([rest.moved({ x: 200, y: 100 }, shown), rest.at]).toEqual(["room", "room"]);
    // A move under the sheet out of the room's place is his leaving, of which the room itself hears nothing.
    expect([rest.moved({ x: 200, y: 300 }, shown), rest.at, rest.covered]).toEqual(["away", "away", false]);
    // And so is the window's word that the pointer went to nothing of the page.
    rest = covered();
    expect([rest.wentOff(), rest.at]).toEqual(["away", "away"]);
    // Once the room hears the pointer itself, the page's word of a move elsewhere is no news of it: the room's own leave says when it goes.
    rest = covered();
    rest.seen("filter");
    expect([rest.moved({ x: 200, y: 300 }, shown), rest.wentOff(), rest.at]).toEqual(["filter", "filter", "filter"]);
    // A pointer that is not under anything is not followed: the page's moves say nothing of where it rests by the tools.
    const open = new ToolsRest();
    expect([open.moved({ x: 200, y: 300 }, shown), open.wentOff()]).toEqual(["away", "away"]);
    open.seen("room");
    expect([open.moved({ x: 200, y: 300 }, shown), open.wentOff(), open.at]).toEqual(["room", "room", "room"]);
  });

  // audit-62, F1. A pointer that moves under the sheet, inside the room's place, rests in the room and on no part of it that the room named
  // before: the room heard it on Filter, and where it is now under the sheet nothing says but the point. Kept as on Filter, a mouse moved
  // under the key map from Filter to where Select will stand had Select drawn under it when a notice came (ToolsShown lets Select come and go
  // beside a Filter the pointer rests on), and a press at rest after the sheet turned its mode on. In the room, nothing comes and nothing goes
  // until it has left: the stricter of the two, wherever in the room the pointer now is, Filter's own place among it.
  it("aCoveredPointerThatMovesInsideTheRoomsPlaceRestsInTheRoomAndOnFilterNoMore", () => {
    const FILTER: StreamTools = { filter: true, select: false }, BOTH: StreamTools = { filter: true, select: true };
    const rest = new ToolsRest(), drawn = new ToolsShown();
    drawn.take(FILTER, rest.at);
    rest.seen("filter");
    expect(drawn.take(FILTER, rest.at).select, "no notice, no Select").toBe(false);
    // The key map comes over the mouse at rest on Filter, at 40, 93: it rests on Filter still.
    expect([rest.left({ x: 40, y: 93, onThePage: true }, shown), rest.covered]).toEqual(["filter", true]);
    // Under the sheet he moves along the tools' line to 150, 93, where Select will stand: inside the room's place.
    expect([rest.moved(inside, shown), rest.at, rest.covered], "where the pointer rests after the move under the sheet").toEqual(["room", "room", true]);
    // A notice comes while the sheet stands: Select is not drawn where the mouse now rests, nor once the sheet has gone.
    expect(drawn.take(BOTH, rest.at), "the tools, a notice come under the sheet").toEqual({ filter: true, select: false, room: false });
    // The mouse leaves the room's place by his hand: Select comes.
    expect(drawn.take(BOTH, rest.moved({ x: 150, y: 300 }, shown)).select).toBe(true);
    // The same of a covered pointer back over Filter's own place under the sheet: it is in the room, and Filter stands as it stood.
    const back = new ToolsRest();
    back.seen("room");
    back.left({ ...inside, onThePage: true }, shown);
    expect([back.moved({ x: 40, y: 93 }, shown), back.at]).toEqual(["room", "room"]);
    // A pointer that is not covered keeps what the room last said of it: the page's moves are no news of it.
    const heard = new ToolsRest();
    heard.seen("filter");
    expect([heard.moved(inside, shown), heard.at]).toEqual(["filter", "filter"]);
  });

  // The scenario of the finding, by the two records together: a notice comes while the mouse rests where Select would stand, the key map is
  // opened and shut, and Select is not drawn until the mouse has left by his hand.
  it("aSelectHeldOffUnderAMouseAtRestStaysOffThroughASheetOpenedAndShutOverIt", () => {
    const FILTER: StreamTools = { filter: true, select: false }, BOTH: StreamTools = { filter: true, select: true };
    const rest = new ToolsRest(), drawn = new ToolsShown();
    const at = (pointer: ToolsPointer): boolean => drawn.take(BOTH, pointer).select;
    drawn.take(FILTER, rest.at);
    rest.seen("room");
    expect(at(rest.at), "the notice came: Select is held off under the mouse").toBe(false);
    expect(at(rest.left({ ...inside, onThePage: true }, shown)), "the key map opened over the mouse").toBe(false);
    expect(at(rest.at), "the key map shut, the mouse where it was").toBe(false);
    expect(at(rest.left({ x: 150, y: 140, onThePage: true }, shown)), "the mouse moved onto the list").toBe(true);
  });
});
