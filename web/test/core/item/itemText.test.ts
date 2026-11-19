// The lines that head the item screen (S6.2) and the line under its question
// that says what happens if John does nothing (S4.6, S6.1). Three groups of
// tests.
//
// The first is ItemTextTests.swift's two on these lines, each under its Swift
// name with the plan's own lines before the Swift's. The second is
// ItemTextContractTests.swift's 33 on the header and the default line, each
// under its Swift name: an item the Swift takes from its stream by id is the
// item of that id as the sample stream-basic serves it, each event read by
// decodeEvent as a sync serves it, with no context; a moment is a number of
// milliseconds where the Swift has a Date; a zone is its IANA name; and a
// Swift test changes an item in place where here the item is copied with the
// change. A string compares by its code units here, so what the Swift
// compares byte for byte is compared as it stands. The last group is this
// client's own.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { describe, expect, it } from "vitest";
import { defaultLine } from "../../../src/core/item/defaultLine";
import { headerLines } from "../../../src/core/item/headerLine";
import type { HeaderLine } from "../../../src/core/item/headerLine";
import { NO_MARKS } from "../../../src/core/stream/local";
import { presentRow } from "../../../src/core/stream/row";
import { decodeEvent } from "../../../src/core/wire/events";
import { shortId } from "../../../src/core/wire/ids";
import { decodeItem, withheldForm } from "../../../src/core/wire/item";
import type { Asker, Item, ItemDefault } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { formatWireTime, parseWireTime } from "../../../src/core/wire/time";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";
import { itemEvent } from "../../support/pages";

// T0 is 2026-11-07T22:20:05Z, the clock the samples are read at; 14:20:05 in Los Angeles.
const LA = "America/Los_Angeles";
const UTC = "UTC";
const KOLKATA = "Asia/Kolkata";
const DAY = 86_400_000;

// A decoded sample, with the keys of `overrides` in place of its own.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture(name))), ...overrides };
}

// The sample stream-basic's items as a sync serves them, in the order of its
// events: each event's sample with the event's seq as its own and no context
// (Fixtures.streamBasicItems).
const FIXTURES: Item[] = (parseJson(fixture("stream-basic")) as { events: { seq: number; item: string }[] }).events.map((entry) => {
  const event = decodeEvent(parseJson(JSON.stringify(itemEvent(entry.seq, entry.item, { context: null }))));
  if (event.payload.type !== "item") throw new Error("the sample " + entry.item + " did not read as an item");
  return event.payload.item;
});

const POLL = "qna:2b3b5c56de32", POSITRON = "qna:7d0e4b1c9a2f", YESNO = "qna:4a5b6c7d8e9f", PERMISSION = "qna:9f3c0d1e2a4b";
const STEWARD = "stq:ingest-steward:ingest-2", NOT_READY = "stq:nix-steward:nix-4";
const NOTICE = "page:0123456789abcdef0123456789abcdef", CLIO_NOTICE = "page:00112233445566778899aabbccddeeff";
const CHAT = "chat:48d63b54-1793914207", PROSE_PAGE = "page:fedcba9876543210fedcba9876543210";

// The item `id` of stream-basic, with the keys of `overrides` in place of its own.
function sample(id: string, overrides: Partial<Item> = {}): Item {
  const found = FIXTURES.find((one) => one.id === id);
  if (found === undefined) throw new Error("stream-basic has no item " + id);
  return { ...structuredClone(found), ...overrides };
}

// The item `id` with its asker, or its risk, changed.
function asked(id: string, change: Partial<Asker>, overrides: Partial<Item> = {}): Item {
  return sample(id, { asker: { ...sample(id).asker, ...change }, ...overrides });
}
function atRisk(id: string, change: Partial<Item["risk"]>): Item {
  return sample(id, { risk: { ...sample(id).risk, ...change } });
}

function header(of: Item, nowMs: number = T0, zone: string = LA): HeaderLine {
  return headerLines(of, nowMs, zone);
}

function line(of: Item, nowMs: number = T0, zone: string = LA): string | null {
  return defaultLine(of, nowMs, zone);
}

// The moment `ms` milliseconds before the clock, as the wire writes it.
const ago = (ms: number): string => formatWireTime(T0 - ms);

// The steward item's deadline, 2026-11-08T17:00:00Z, and the clock `ms`
// milliseconds before it; a negative `ms` is after it.
const DEADLINE = "2026-11-08T17:00:00.000Z";
function beforeDeadline(ms: number): number {
  const deadline = parseWireTime(DEADLINE);
  if (deadline === null) throw new Error("the deadline is no time");
  return deadline - ms;
}

// The steward item with its default replaced.
function withDefault(value: ItemDefault | null, overrides: Partial<Item> = {}): Item {
  return sample(STEWARD, { default: value, ...overrides });
}

describe("ItemTextTests.swift", () => {
  it("headers", () => {
    expect(headerLines(item("c17-poll"), T0, "UTC")).toEqual({ first: "POLL \u00B7 ares-pipeline \u00B7 hera \u00B7 11m \u00B7 q-2b3b5c",
      status: "Waiting at a menu for 11 min \u00B7 Claude \u00B7 my-sessions", contextMark: null });
    const risky = headerLines(item("d3-permission"), T0, "UTC");
    expect(risky.first).toBe("YES/NO ! \u00B7 ingest-worker-2 \u00B7 andoria-08 \u00B7 6m \u00B7 q-9f3c0d");
    expect(risky.status).toBe("Waiting at a permission dialog for 6 min \u00B7 Claude \u00B7 my-sessions");
    expect(headerLines(item("c17-poll", { risk: { level: "routine", rule: null, context_word: "push" } }), T0, "UTC").contextMark).toBe("Context mentions push");

    // The Swift's lines.
    const poll = header(sample(POLL));
    expect([poll.first, poll.status]).toEqual(["POLL \u00B7 ares-pipeline \u00B7 hera \u00B7 11m \u00B7 q-2b3b5c",
      "Waiting at a menu for 11 min \u00B7 Claude \u00B7 my-sessions"]);
    expect(header(sample(YESNO)).first.startsWith("YES/NO ! \u00B7 ingest-worker-2 \u00B7 andoria-08")).toBe(true);
    expect(header(sample(NOT_READY)).status).toBe("Q nix-4 \u00B7 blocks 2 items");
    expect(header(sample(NOTICE)).status).toBe("since 11:20");
    expect(header(sample(POSITRON)).first).toContain("Positron item");
  });

  it("defaultLines", () => {
    expect(defaultLine(item("c17-poll"), T0, "UTC")).toBe("No deadline. The session waits.");
    expect(defaultLine(item("steward-ready"), T0, "UTC")).toBe("Default by 17:00Z: hold \u00B7 in 18 h 39 min");      // the deadline is 2026-11-08T17:00:00.000Z
    expect(defaultLine(item("steward-ready"), parseWireTime("2026-11-08T17:00:00.000Z")!, "UTC")).toBe("Default by 17:00Z: hold \u00B7 due now");
    expect(defaultLine(item("c17-positron"), T0, "UTC")).toBeNull();

    // The Swift's lines.
    expect(line(sample(POLL))).toBe("No deadline. The session waits.");
    expect(line(sample(STEWARD))).toBe("Default by 17:00Z: hold \u00B7 in 18 h 39 min");
    expect(line(sample(STEWARD), T0 + DAY)).toBe("Default by 17:00Z: hold \u00B7 due now");
  });
});

describe("ItemTextContractTests.swift", () => {
  // The first line

  it("theFirstLineOfEveryFixtureItem", () => {
    const table: [string, string][] = [
      [POLL, "POLL \u00B7 ares-pipeline \u00B7 hera \u00B7 11m \u00B7 q-2b3b5c"],
      [POSITRON, "POLL ! \u00B7 Positron item \u00B7 hera \u00B7 10m \u00B7 q-7d0e4b"],
      [YESNO, "YES/NO ! \u00B7 ingest-worker-2 \u00B7 andoria-08 \u00B7 8m \u00B7 q-4a5b6c"],
      [PERMISSION, "YES/NO ! \u00B7 ingest-worker-2 \u00B7 andoria-08 \u00B7 6m \u00B7 q-9f3c0d"],
      [STEWARD, "POLL \u00B7 ingest-steward \u00B7 hera \u00B7 4m \u00B7 ingest-2"],
      [NOT_READY, "POLL \u00B7 nix-steward \u00B7 hera \u00B7 2m \u00B7 nix-4"],
      ["qna:c1c2c3c4c5c6", "POLL \u00B7 clio-research \u00B7 clio \u00B7 1h \u00B7 q-c1c2c3"],
      [NOTICE, "NOTICE \u00B7 director \u00B7 hera \u00B7 3h \u00B7 p-012345"],
      [CHAT, "CHAT \u00B7 ingest-worker-3 \u00B7 hera \u00B7 48m \u00B7 c-48d63b"],
      [PROSE_PAGE, "CHAT \u00B7 mail-dev \u00B7 hera \u00B7 31m \u00B7 p-fedcba"],
      [CLIO_NOTICE, "NOTICE \u00B7 clio-research \u00B7 clio \u00B7 1h \u00B7 p-001122"],
      ["qna:e1e2e3e4e5e6", "POLL \u00B7 mail-dev \u00B7 hera \u00B7 40m \u00B7 q-e1e2e3"],
    ];
    expect(table.map(([id]) => id)).toEqual(FIXTURES.map((one) => one.id));
    for (const [id, first] of table) expect(header(sample(id)).first, id).toBe(first);
  });

  it("theFirstLineTakesItsKindBangAndTitleFromTheRow", () => {
    for (const one of FIXTURES) {
      const row = presentRow(one, NO_MARKS, T0, LA);
      const parts = header(one).first.split(" \u00B7 ");
      expect(parts, one.id).toEqual([row.bang ? row.kindLabel + " !" : row.kindLabel, row.title, row.host, row.age, shortId(one.id)]);
    }
  });

  it("aKindThisBuildDoesNotKnowIsUppercasedAsInTheRow", () => {
    expect(header(sample(POLL, { kind: "survey" })).first.startsWith("SURVEY \u00B7 ares-pipeline \u00B7 hera")).toBe(true);
    expect(header(sample(POLL, { kind: "x/y" })).first.startsWith("X/Y \u00B7 ")).toBe(true);
  });

  it("theBangIsAnyRiskButRoutineAnUnknownLevelIncluded", () => {
    expect(header(sample(POLL)).first.startsWith("POLL \u00B7 ")).toBe(true);
    for (const level of ["risky", "protected", "critical"])
      expect(header(atRisk(POLL, { level })).first.startsWith("POLL ! \u00B7 "), level).toBe(true);
  });

  it("aNoticeOfTheGatewaysOwnReadsGatewayAsItsRowDoes", () => {
    const own = asked(NOTICE, { title: null, session_id: null, tool: null, group: null });
    expect(header(own).first).toBe("NOTICE \u00B7 gateway \u00B7 hera \u00B7 3h \u00B7 p-012345");
    // The same title as the row gives it, so the two never disagree.
    expect(presentRow(own, NO_MARKS, T0, LA).title).toBe("gateway");
  });

  it("aWithheldPositronItemReadsPositronItemWhateverTitleItStillHolds", () => {
    expect(header(sample(POSITRON)).first).toContain(" \u00B7 Positron item \u00B7 ");
    const kept = header(sample(POLL, { withheld: true, positron: true })).first;
    expect(kept).toContain(" \u00B7 Positron item \u00B7 ");
    expect(kept).not.toContain("ares-pipeline");
    // A personal item that retention cut to its withheld form keeps its
    // session's title, and the row, the header and the strip's lines agree.
    const cut = header(sample(POLL, { withheld: true, positron: false })).first;
    expect(cut).toContain(" \u00B7 ares-pipeline \u00B7 ");
    expect(cut).not.toContain("Positron item");
  });

  it("theFirstLineKeepsEveryStringAsTheGatewaySentIt", () => {
    const title = "**ares** `x` [a](b) _c_\u2028e\u0301 \u{1D538}";
    const host = "clio \u0301[x]";
    expect(header(asked(POLL, { title, host })).first).toBe("POLL \u00B7 " + title + " \u00B7 " + host + " \u00B7 11m \u00B7 q-2b3b5c");
  });

  it("theAgeIsTheRowsAndNeverNegative", () => {
    const table: [number, string][] = [[59_999, "now"], [60_000, "1m"], [3_600_000, "1h"], [172_800_000, "2d"], [-90_000_000, "now"]];
    for (const [ms, age] of table)
      expect(header(sample(POLL, { since: ago(ms) })).first, ms + " ms").toBe("POLL \u00B7 ares-pipeline \u00B7 hera \u00B7 " + age + " \u00B7 q-2b3b5c");
  });

  // The status line

  it("theStatusLineOfEverySourceAndKind", () => {
    const table: [string, string, string][] = [
      ["menu", "poll", "Waiting at a menu for 11 min \u00B7 Claude \u00B7 my-sessions"],
      ["review", "yesno", "Waiting at a review for 11 min \u00B7 Claude \u00B7 my-sessions"],
      ["goal-draft", "yesno", "Waiting at a goal draft for 11 min \u00B7 Claude \u00B7 my-sessions"],
      ["prose-yesno", "yesno", "Waiting at a prompt for 11 min \u00B7 Claude \u00B7 my-sessions"],
      ["permission", "yesno", "Waiting at a permission dialog for 11 min \u00B7 Claude \u00B7 my-sessions"],
      ["discussion", "chat", "Waiting for you for 11 min"],
      ["conductor", "chat", "Waiting for you for 11 min"],
      ["page", "chat", "Waiting for you for 11 min"],
      ["page", "notice", "since 14:08"],
      ["pipeline", "notice", "since 14:08"],
      ["page", "poll", ""],
      ["page", "survey", ""],
      ["declared", "poll", "Waiting at a prompt for 11 min \u00B7 Claude \u00B7 my-sessions"],
      ["mystery", "poll", ""],
    ];
    for (const [source, kind, status] of table) expect(header(sample(POLL, { source, kind })).status, source + " " + kind).toBe(status);
  });

  it("theStatusLineOfTheFixtureItems", () => {
    const table: [string, string][] = [
      [POLL, "Waiting at a menu for 11 min \u00B7 Claude \u00B7 my-sessions"],
      [POSITRON, "Waiting at a menu for 10 min \u00B7 Claude \u00B7 Positron"],
      [YESNO, "Waiting at a prompt for 8 min \u00B7 Claude \u00B7 my-sessions"],
      [PERMISSION, "Waiting at a permission dialog for 6 min \u00B7 Claude \u00B7 my-sessions"],
      [STEWARD, "Q ingest-2 \u00B7 blocks 1 item"],
      [NOT_READY, "Q nix-4 \u00B7 blocks 2 items"],
      [NOTICE, "since 11:20"],
      [CLIO_NOTICE, "since 13:10"],
      [CHAT, "Waiting for you for 48 min"],
      [PROSE_PAGE, "Waiting for you for 31 min"],
    ];
    for (const [id, status] of table) expect(header(sample(id)).status, id).toBe(status);
  });

  it("aDialogsStatusLeavesOutAToolOrGroupThatIsMissingOrEmpty", () => {
    const status = (tool: string | null, group: string | null): string => header(asked(POLL, { tool, group })).status;
    expect(status("claude", "my-sessions")).toBe("Waiting at a menu for 11 min \u00B7 Claude \u00B7 my-sessions");
    expect(status("codex", "my-sessions")).toBe("Waiting at a menu for 11 min \u00B7 Codex \u00B7 my-sessions");
    expect(status("pi", "my-sessions")).toBe("Waiting at a menu for 11 min \u00B7 Pi \u00B7 my-sessions");
    expect(status(null, "my-sessions")).toBe("Waiting at a menu for 11 min \u00B7 my-sessions");
    expect(status("claude", null)).toBe("Waiting at a menu for 11 min \u00B7 Claude");
    expect(status(null, null)).toBe("Waiting at a menu for 11 min");
    expect(status("", "")).toBe("Waiting at a menu for 11 min");
    expect(status("", "my-sessions")).toBe("Waiting at a menu for 11 min \u00B7 my-sessions");
    expect(status("claude", "")).toBe("Waiting at a menu for 11 min \u00B7 Claude");
  });

  it("aToolThisBuildDoesNotKnowAndTheGroupAreShownAsTheyStand", () => {
    const group = "**my** `sessions` _x_\u2028e\u0301";
    expect(header(asked(POLL, { tool: "gemini", group })).status).toBe("Waiting at a menu for 11 min \u00B7 gemini \u00B7 " + group);
  });

  it("aStewardQuestionNamesItsQIdAndWhatItBlocks", () => {
    const status = (blocks: number | null, qId: string | null = "nix-4"): string => {
      const base = sample(NOT_READY);
      return header({ ...base, blocking: { ...base.blocking, blocks }, native: { ...base.native, q_id: qId } }).status;
    };
    expect(status(null)).toBe("Q nix-4");
    expect(status(0)).toBe("Q nix-4");
    expect(status(-1)).toBe("Q nix-4");
    expect(status(1)).toBe("Q nix-4 \u00B7 blocks 1 item");
    expect(status(2)).toBe("Q nix-4 \u00B7 blocks 2 items");
    expect(status(12)).toBe("Q nix-4 \u00B7 blocks 12 items");
    // The id carries the q-id too, for an item whose `native` lacks it.
    expect(status(2, null)).toBe("Q nix-4 \u00B7 blocks 2 items");
    expect(status(null, "nix-7")).toBe("Q nix-7");
  });

  it("aStewardQuestionsStatusNamesNeitherToolNorGroup", () => {
    const steward = sample(NOT_READY);
    expect([steward.asker.tool, steward.asker.group]).toEqual(["claude", "conductor"]);
    expect(header(steward).status).not.toContain("Claude");
    expect(header(steward).status).not.toContain("conductor");
  });

  it("theTimeWaitedIsTheAgeInItsLongSpelling", () => {
    const table: [number, string][] = [
      [-90_000_000, "0 min"], [0, "0 min"], [59_999, "0 min"], [60_000, "1 min"], [715_000, "11 min"],
      [3_599_999, "59 min"], [3_600_000, "1 h"], [86_399_999, "23 h"], [86_400_000, "1 d"], [172_800_000, "2 d"],
    ];
    for (const [ms, waited] of table) {
      expect(header(sample(POLL, { since: ago(ms) })).status, ms + " ms").toBe("Waiting at a menu for " + waited + " \u00B7 Claude \u00B7 my-sessions");
      expect(header(sample(CHAT, { since: ago(ms) })).status, ms + " ms").toBe("Waiting for you for " + waited);
    }
  });

  it("sinceIsAClockTimeOnA24HourClockInTheGivenZone", () => {
    const notice = sample(NOTICE, { since: "2026-11-07T19:20:00.000Z" });
    expect(header(notice, T0, LA).status).toBe("since 11:20");
    expect(header(notice, T0, UTC).status).toBe("since 19:20");
    expect(header(notice, T0, KOLKATA).status).toBe("since 00:50");
    const afternoon = sample(NOTICE, { since: "2026-11-07T22:08:10.000Z" });
    expect(header(afternoon, T0, LA).status).toBe("since 14:08");
    const pipeline = sample(NOTICE, { source: "pipeline", since: "2026-11-07T08:05:59.999Z" });
    expect(header(pipeline, T0, UTC).status).toBe("since 08:05");
  });

  it("theStatusKeepsToolAndGroupForAWithheldItem", () => {
    // `Positron item` names a withheld Positron item only, so the withheld item here is one.
    const withheld = withheldForm(sample(POLL, { positron: true }));
    expect(header(withheld).status).toBe("Waiting at a menu for 11 min \u00B7 Claude \u00B7 my-sessions");
    expect(header(withheld).first).toContain(" \u00B7 Positron item \u00B7 ");
  });

  // The context mark

  it("theContextMarkNamesTheWordFoundOnlyInTheContext", () => {
    expect(header(sample(POLL)).contextMark).toBeNull();
    expect(header(atRisk(POLL, { context_word: "push" })).contextMark).toBe("Context mentions push");
    expect(header(atRisk(POLL, { context_word: "git push" })).contextMark).toBe("Context mentions git push");
    expect(header(atRisk(POLL, { context_word: "" })).contextMark).toBeNull();
    const odd = "**push** `x`\u2028e\u0301";
    expect(header(atRisk(POLL, { context_word: odd })).contextMark).toBe("Context mentions " + odd);
  });

  it("aWithheldItemHasNoContextMark", () => {
    const marked = atRisk(POLL, { context_word: "push" });
    expect(header(marked).contextMark).toBe("Context mentions push");
    expect(header(withheldForm(marked)).contextMark).toBeNull();
  });

  // The value type

  // A header is a plain object of three members here, built by a literal and
  // compared by value; what the Swift holds besides, that the type is public,
  // Equatable and Sendable, is the compiler's there and has no counterpart.
  it("theHeaderCanBeBuiltAndComparedOutsideTheModule", () => {
    const made: HeaderLine = { first: "POLL \u00B7 a \u00B7 hera \u00B7 1m \u00B7 q-000000", status: "since 11:20", contextMark: null };
    expect([made.first, made.status, made.contextMark]).toEqual(["POLL \u00B7 a \u00B7 hera \u00B7 1m \u00B7 q-000000", "since 11:20", null]);
    expect(made).toEqual({ first: made.first, status: made.status, contextMark: null });
    expect(made).not.toEqual({ first: made.first, status: made.status, contextMark: "Context mentions push" });
    expect(made).not.toEqual({ first: made.first, status: "", contextMark: null });
  });

  it("aHeaderIsTheSameWhenTheSameItemIsReadAgain", () => {
    for (const one of FIXTURES) expect(header(one), one.id).toEqual(header(one));
  });

  // The default line

  it("aDefaultReadsByItsOwnCellWithTheTimeLeft", () => {
    expect(line(sample(STEWARD))).toBe("Default by 17:00Z: hold \u00B7 in 18 h 39 min");
    expect(line(sample(NOT_READY))).toBe("Default by 17:00Z: hold \u00B7 in 18 h 39 min");
    expect(line(sample(STEWARD), T0 + DAY)).toBe("Default by 17:00Z: hold \u00B7 due now");
  });

  it("theTimeLeftIsWholeMinutesRoundedDownInHoursAndMinutes", () => {
    const table: [number, string][] = [
      [1, "in 0 min"], [59_999, "in 0 min"], [60_000, "in 1 min"], [119_999, "in 1 min"], [120_000, "in 2 min"],
      [3_540_000, "in 59 min"], [3_599_999, "in 59 min"], [3_600_000, "in 1 h"], [3_659_999, "in 1 h"],
      [3_660_000, "in 1 h 1 min"], [5_400_000, "in 1 h 30 min"], [7_199_999, "in 1 h 59 min"], [7_200_000, "in 2 h"],
      [86_399_999, "in 23 h 59 min"], [86_400_000, "in 24 h"], [90_000_000, "in 25 h"], [176_400_000, "in 49 h"],
      [174_600_000, "in 48 h 30 min"], [259_200_000, "in 72 h"],
    ];
    for (const [ms, tail] of table) expect(line(sample(STEWARD), beforeDeadline(ms)), ms + " ms").toBe("Default by 17:00Z: hold \u00B7 " + tail);
  });

  it("theDeadlineIsDueNowFromItsOwnMomentOn", () => {
    for (const ms of [0, -1, -999, -60_000, -3_600_000, -86_400_000, -40 * 86_400_000])
      expect(line(sample(STEWARD), beforeDeadline(ms)), ms + " ms").toBe("Default by 17:00Z: hold \u00B7 due now");
  });

  // The Swift's clock stands between two milliseconds, at 123.9 and at 123.1,
  // and counts as the nearest. A moment here is a whole number of
  // milliseconds, so the two clocks are the milliseconds those round to, and
  // each boundary falls where it says with no fraction to round.
  it("theTimeLeftComparesWholeMillisecondsWithTheClockRoundedToTheNearest", () => {
    for (const now of [1_794_157_140_124, 1_794_157_140_123]) {
      const left = (ms: number): string | null => line(sample(STEWARD, { deadline: formatWireTime(now + ms) }), now);
      expect(left(60_000), String(now)).toBe("Default by 17:00Z: hold \u00B7 in 1 min");
      expect(left(59_999), String(now)).toBe("Default by 17:00Z: hold \u00B7 in 0 min");
      expect(left(1), String(now)).toBe("Default by 17:00Z: hold \u00B7 in 0 min");
      expect(left(0), String(now)).toBe("Default by 17:00Z: hold \u00B7 due now");
      expect(left(-1), String(now)).toBe("Default by 17:00Z: hold \u00B7 due now");
    }
  });

  it("aDefaultWithoutItsOwnCellNamesTheDeadlineInTheZone", () => {
    const cellless = withDefault({ text: "hold", by_text: null });
    expect(line(cellless)).toBe("Default by 09:00: hold \u00B7 in 18 h 39 min");
    expect(line(cellless, T0, UTC)).toBe("Default by 17:00: hold \u00B7 in 18 h 39 min");
    expect(line(cellless, T0, KOLKATA)).toBe("Default by 22:30: hold \u00B7 in 18 h 39 min");
    expect(line(cellless, T0 + DAY)).toBe("Default by 09:00: hold \u00B7 due now");
    // An empty cell names no time, so it is no cell.
    expect(line(withDefault({ text: "hold", by_text: "" }))).toBe("Default by 09:00: hold \u00B7 in 18 h 39 min");
  });

  it("aDefaultWhoseDeadlineIsOnlyItsOwnCellHasNoTimeLeftToCount", () => {
    const cell = withDefault({ text: "hold", by_text: "tomorrow, 5pm" }, { deadline: null });
    for (const now of [T0, T0 + DAY, T0 + 40 * DAY]) expect(line(cell, now)).toBe("Default by tomorrow, 5pm: hold");
  });

  it("aDefaultWithNeitherCellNorDeadlineHasNoTimeToName", () => {
    for (const byText of [null, ""]) {
      const bare = withDefault({ text: "hold", by_text: byText }, { deadline: null });
      expect(line(bare)).toBe("Default: hold");
      expect(line(bare, T0 + 40 * DAY)).toBe("Default: hold");
    }
  });

  it("aDeadlineWithoutADefaultReadsDeadlineAndTheTimeLeft", () => {
    const alone = withDefault(null);
    expect(line(alone)).toBe("Deadline 09:00 \u00B7 in 18 h 39 min");
    expect(line(alone, T0, UTC)).toBe("Deadline 17:00 \u00B7 in 18 h 39 min");
    expect(line(alone, beforeDeadline(3_660_000))).toBe("Deadline 09:00 \u00B7 in 1 h 1 min");
    expect(line(alone, beforeDeadline(59_000))).toBe("Deadline 09:00 \u00B7 in 0 min");
    expect(line(alone, beforeDeadline(0))).toBe("Deadline 09:00 \u00B7 due now");
    expect(line(alone, T0 + DAY)).toBe("Deadline 09:00 \u00B7 due now");
  });

  it("withoutDefaultOrDeadlineTheSessionWaitsWhateverTheClock", () => {
    // The withheld Positron item is not listed: it shows no line (below).
    for (const id of [POLL, NOTICE, CHAT, PERMISSION])
      for (const now of [T0, T0 + DAY, 0]) expect(line(sample(id), now), id).toBe("No deadline. The session waits.");
  });

  it("aWithheldItemKeepsItsDeadlineAndLosesItsDefault", () => {
    const withheld = withheldForm(sample(STEWARD));
    expect([withheld.default, withheld.deadline]).toEqual([null, DEADLINE]);
    expect(line(withheld)).toBe("Deadline 09:00 \u00B7 in 18 h 39 min");
  });

  // A withheld item's default is null because C1.6 withholds it, not because
  // it has none, so with no deadline it shows no default line at all, whatever
  // the clock; with a deadline it reads the deadline, above.
  it("aWithheldItemWithNoDeadlineShowsNoDefaultLine", () => {
    for (const now of [T0, T0 + DAY, 0]) {
      expect(line(sample(POSITRON), now)).toBeNull();
      expect(line(withheldForm(sample(POLL)), now)).toBeNull();
    }
  });

  it("theDefaultsWordsAndItsCellAreShownAsTheGatewaySentThem", () => {
    const words = "**hold** `x` [a](b) _c_\u2028e\u0301 \u{1D538}";
    const cell = "17:00Z (\u2248 **noon**)\u0301";
    expect(line(withDefault({ text: words, by_text: cell }))).toBe("Default by " + cell + ": " + words + " \u00B7 in 18 h 39 min");
  });
});

describe("the header and the default line, on what no Swift test holds", () => {
  it("a time that is no time, which only an item built by hand can hold, is read as none", () => {
    // A `since` that is no time counts as asked now, as the row has it.
    const undated = header(sample(POLL, { since: "yesterday" }));
    expect([undated.first, undated.status]).toEqual(["POLL \u00B7 ares-pipeline \u00B7 hera \u00B7 now \u00B7 q-2b3b5c",
      "Waiting at a menu for 0 min \u00B7 Claude \u00B7 my-sessions"]);
    // A deadline that is no time is no deadline: nothing to name and nothing to count to.
    expect(line(sample(STEWARD, { deadline: "soon" }))).toBe("Default by 17:00Z: hold");
    expect(line(withDefault({ text: "hold", by_text: null }, { deadline: "soon" }))).toBe("Default: hold");
    expect(line(sample(POLL, { deadline: "soon" }))).toBe("No deadline. The session waits.");
  });
});
