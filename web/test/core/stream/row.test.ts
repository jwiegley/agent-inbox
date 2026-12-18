// The row of the stream as it reads (S5.2), the ages it and the item screen
// spell, and the device's own marks. An item is the wire sample of that id
// (the poll qna:2b3b5c56de32 is c17-poll, the permission dialog
// qna:9f3c0d1e2a4b is d3-permission, and so on, as the sample stream-basic
// lists them), and a moment is a number of milliseconds.
//
// Every character outside ASCII is written as its escape: the deadline's
// clock is "\u23F2".
import { describe, expect, it } from "vitest";
import { paneSession } from "../../../src/core/item/canAct";
import * as L from "../../../src/core/lines";
import { ageLong, ageShort, ageShortSeconds, ageSpoken, ageSpokenSeconds, ageWithin } from "../../../src/core/stream/ages";
import { NO_MARKS, runOf } from "../../../src/core/stream/local";
import type { LocalState } from "../../../src/core/stream/local";
import { firstLine, markText, navigationTitle, presentRow, rowWords } from "../../../src/core/stream/row";
import type { RowMark, RowPresentation } from "../../../src/core/stream/row";
import { hasUnknownValues, withheldForm } from "../../../src/core/wire/item";
import type { Asker, Item, Marks } from "../../../src/core/wire/item";
import { formatWireTime } from "../../../src/core/wire/time";
import { T0 } from "../../support/keys";
import { item } from "../../support/pages";

// T0 is 2026-11-07T22:20:05Z, the clock the samples are read at.
const LA = "America/Los_Angeles";

// The routine poll with three enabled options, which most cases change one thing of.
function poll(overrides: Partial<Item> = {}): Item {
  return item("c17-poll", overrides);
}

// The sample's asker, or its marks, with `change` made to it.
function asker(name: string, change: Partial<Asker>): Asker {
  return { ...item(name).asker, ...change };
}
function marks(name: string, change: Partial<Marks>): Marks {
  return { ...item(name).marks, ...change };
}

// The poll at another level of risk.
function atRisk(level: string, overrides: Partial<Item> = {}): Item {
  return poll({ risk: { ...poll().risk, level }, ...overrides });
}

function row(of: Item, local: LocalState = NO_MARKS, zone: string = LA): RowPresentation {
  return presentRow(of, local, T0, zone);
}

function queued(...ids: string[]): LocalState {
  return { ...NO_MARKS, queued: new Set(ids) };
}

function deadline(when: string): RowMark {
  return { kind: "deadline", when };
}

// The moment `ms` milliseconds before the clock: as a number, and as the wire writes it.
const ago = (ms: number): number => T0 - ms;
const since = (ms: number): string => formatWireTime(ago(ms));

// `text` without each of its lines that is empty or of white space alone,
// written apart from row.ts: the text is cut at every line break, the breaks
// kept, and a line goes with the break that follows it.
function withoutBlank(text: string): string {
  const parts = text.split(/(\r\n|[\n\v\f\r\u0085\u2028\u2029])/);
  const kept: { line: string; end: string }[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    const line = parts[i] ?? "";
    if (!/^\p{White_Space}*$/u.test(line)) kept.push({ line, end: parts[i + 1] ?? "" });
  }
  return kept.map((one, index) => (index === kept.length - 1 ? one.line : one.line + one.end)).join("");
}

const POLL_ID = "qna:2b3b5c56de32";
const CHAT = "chat-discussion";
const NOTICE = "notice-stall";
const STEWARD = "steward-ready";
const PERMISSION = "d3-permission";
const POSITRON = "c17-positron";
const ASK = "Write the migration for file (2) only, or both?";

describe("RowTests.swift", () => {
  it("ages", () => {
    const at = (ms: number) => ageShort(T0, T0 + ms);
    expect([0, 59_999, 60_000, 3_599_999, 3_600_000, 86_399_999, 86_400_000, 172_800_000].map(at)).toEqual(["now", "now", "1m", "59m", "1h", "23h", "1d", "2d"]);
    expect(ageShort(T0, T0 - 5_000)).toBe("now");
    expect([ageLong(T0, T0), ageLong(T0, T0 + 720_000), ageLong(T0, T0 + 10_800_000)]).toEqual(["0 min", "12 min", "3 h"]);
    expect([ageSpoken(T0, T0 + 60_000), ageSpoken(T0, T0 + 660_000), ageSpoken(T0, T0 + 3_600_000), ageSpoken(T0, T0)]).toEqual(["1 minute ago", "11 minutes ago", "1 hour ago", "now"]);
    expect([ageWithin(40), ageWithin(60), ageWithin(-3)]).toEqual(["40 s", "1m", "0 s"]);
    // The Swift's own two moments.
    expect(ageShort(ago(30_000), T0)).toBe("now");
    expect([ageShort(ago(715_000), T0), ageSpoken(ago(715_000), T0)]).toEqual(["11m", "11 minutes ago"]);
  });

  // The row's two texts, which its notification says too (J224; core/notifyHere.ts): one reading for both.
  it("theRowsWordsAreItsTitleAndItsLine", () => {
    const sample = item("c17-poll");
    expect(rowWords(sample)).toEqual({ title: "ares-pipeline", line: "Write the migration for file (2) only, or both?" });
    for (const one of [sample, item("d3-permission"), item("c17-positron"), item("prose-chat"), item("notice-stall"), { ...sample, withheld: true, ask: null },
      { ...sample, ask: "One\n\n  \nTwo" }, { ...sample, asker: { ...sample.asker, title: null } }]) {
      const row = presentRow(one, NO_MARKS, T0, "UTC");
      expect(rowWords(one), one.id).toEqual({ title: row.title, line: row.line });
    }
    expect(rowWords(item("c17-positron"))).toEqual({ title: "Positron item", line: null });
    expect(rowWords({ ...sample, ask: "One\n\n  \nTwo" }).line).toBe("One\nTwo");
    expect(rowWords(item("d3-permission")).line).toBe(presentRow(item("d3-permission"), NO_MARKS, T0, "UTC").line);
  });

  it("presentations", () => {
    const sample = item("c17-poll");                            // since 22:08:10.000Z: 11 min 55 s before T0
    expect(presentRow(sample, NO_MARKS, T0, "UTC")).toEqual({ kindLabel: "POLL", bang: false, title: "ares-pipeline", host: "hera", age: "11m",
      line: "Write the migration for file (2) only, or both?", marks: [], notSent: false, notDelivered: null, dimmed: null, unopened: true,
      accessibilityLabel: "Poll, blocking, ares-pipeline, on hera, 11 minutes ago. Write the migration for file (2) only, or both?" });
    // An answer of his to it did not go, and he has neither opened nor answered it since (the device's `returned`; the lead's ruling of
    // 2026-12-05): the row says `Not sent`, to the eye and to a reader after its line and before its marks, and is the row it was in every
    // other part, its marks' line among them, so that the word's coming and going make it no other row (stable.test.ts).
    const back = presentRow(sample, { ...NO_MARKS, returned: new Set([sample.id]) }, T0, "UTC");
    expect(back).toEqual({ ...presentRow(sample, NO_MARKS, T0, "UTC"), notSent: true,
      accessibilityLabel: "Poll, blocking, ares-pipeline, on hera, 11 minutes ago. Write the migration for file (2) only, or both?. Not sent" });
    expect(presentRow(sample, { ...NO_MARKS, returned: new Set(["qna:4a5b6c7d8e9f"]) }, T0, "UTC").notSent, "another item's").toBe(false);
    const both = presentRow(item("d3-permission"), { ...NO_MARKS, queued: new Set(["qna:9f3c0d1e2a4b"]), returned: new Set(["qna:9f3c0d1e2a4b"]) }, T0, "UTC");
    expect([both.notSent, both.marks, both.accessibilityLabel.endsWith(". Not sent. " + L.queuedMark + ". " + L.needsPaneMark)]).toEqual([true, [{ kind: "queued" }, { kind: "needsPane" }], true]);
    const risky = presentRow(item("d3-permission"), { ...NO_MARKS, opened: new Set(["qna:9f3c0d1e2a4b"]), queued: new Set(["qna:9f3c0d1e2a4b"]) }, T0, "UTC");
    expect([risky.kindLabel, risky.bang, risky.unopened]).toEqual(["YES/NO", true, false]);
    expect(risky.line).toBe(withoutBlank(item("d3-permission").command!.text));           // the command, not the ask
    // The sample answer at the terminal, and that mark is the row's last (S5.2): `queued` stands before it.
    expect(risky.marks).toEqual([{ kind: "queued" }, { kind: "needsPane" }]);
    const withheld = presentRow(item("c17-positron"), NO_MARKS, T0, "UTC");
    expect([withheld.title, withheld.line, withheld.bang]).toEqual(["Positron item", null, true]);
    expect(navigationTitle({ ...item("c17-poll"), positron: true })).toBe("Positron item");
    // A form's row says which of its steps it asks, before every other mark (C1.2's Form, C8.18): the item comes back under the same
    // id with another question, and the row says that it is one of several.
    expect(row({ ...sample, form: { step: 1, steps: 3, review: false, questions: null } }).marks).toEqual([{ kind: "step", text: "Question 1 of 2" }]);
    expect(row({ ...sample, form: { step: 3, steps: 3, review: true, questions: null }, deadline: "2026-11-07T23:00:00.000Z" }, NO_MARKS, "UTC").marks)
      .toEqual([{ kind: "step", text: "Review" }, deadline("23:00")]);
    expect(markText({ kind: "step", text: "Question 1 of 2" })).toBe("Question 1 of 2");
    // The Swift's own rows of its stream.
    expect([row(item("prose-yesno")).bang, row(item("prose-yesno")).kindLabel]).toEqual([true, "YES/NO"]);
    expect(row(item(PERMISSION)).line?.startsWith("sudo systemctl restart ingest-worker")).toBe(true);
    expect(row(item(PERMISSION)).marks).toEqual([{ kind: "needsPane" }]);
    expect(row(item(STEWARD)).marks).toEqual([deadline("17:00Z")]);
    const turn = item(CHAT);
    expect(row({ ...turn, chat: { ...turn.chat!, turn: "agent" } }).dimmed).toBe("waiting on agent");
  });
});

describe("RowContractTests.swift", () => {
  // Ages

  it("agesRoundDownAndTurnOverExactlyAtEachUnit", () => {
    const table: [number, string, string, string][] = [
      [0, "now", "0 min", "now"],
      [59_999, "now", "0 min", "now"],
      [60_000, "1m", "1 min", "1 minute ago"],
      [119_999, "1m", "1 min", "1 minute ago"],
      [120_000, "2m", "2 min", "2 minutes ago"],
      [715_000, "11m", "11 min", "11 minutes ago"],
      [3_599_999, "59m", "59 min", "59 minutes ago"],
      [3_600_000, "1h", "1 h", "1 hour ago"],
      [7_199_999, "1h", "1 h", "1 hour ago"],
      [7_200_000, "2h", "2 h", "2 hours ago"],
      [86_399_999, "23h", "23 h", "23 hours ago"],
      [86_400_000, "1d", "1 d", "1 day ago"],
      [172_799_999, "1d", "1 d", "1 day ago"],
      [172_800_000, "2d", "2 d", "2 days ago"],
      [40 * 86_400_000, "40d", "40 d", "40 days ago"],
    ];
    for (const [elapsed, short, long, spoken] of table) {
      expect(ageShort(ago(elapsed), T0), "short, " + elapsed + " ms").toBe(short);
      expect(ageLong(ago(elapsed), T0), "long, " + elapsed + " ms").toBe(long);
      expect(ageSpoken(ago(elapsed), T0), "spoken, " + elapsed + " ms").toBe(spoken);
    }
  });

  it("anAgeIsNeverNegative", () => {
    for (const elapsed of [-1, -1_000, -3_600_000, -90_000_000]) {
      expect(ageShort(ago(elapsed), T0), "short, " + elapsed + " ms").toBe("now");
      expect(ageLong(ago(elapsed), T0), "long, " + elapsed + " ms").toBe("0 min");
      expect(ageSpoken(ago(elapsed), T0), "spoken, " + elapsed + " ms").toBe("now");
    }
  });

  // The Swift's clock stands 123 ms past the second, which no Double holds
  // exactly. A moment here is a whole number of milliseconds from the start,
  // so the boundary falls where it says at any millisecond.
  it("agesCompareWholeMillisecondsOfBothMoments", () => {
    const now = T0 + 123;
    const minuteAgo = now - 60_000;
    expect(ageShort(minuteAgo, now)).toBe("1m");
    expect(ageShort(minuteAgo + 1, now)).toBe("now");
  });

  // Marks

  it("aPositronItemsScreenIsTitledPositronItemEvenWithItsText", () => {
    const fetched = poll({ positron: true, withheld: false, asker: asker("c17-poll", { title: "positron-billing" }) });
    expect(navigationTitle(fetched)).toBe("Positron item");
    expect(navigationTitle(withheldForm(fetched))).toBe("Positron item");
    expect(row(fetched).title, "the row, which the cover hides, keeps the asker").toBe("positron-billing");
    expect(navigationTitle(poll())).toBe("ares-pipeline");
    expect(navigationTitle(poll({ asker: asker("c17-poll", { title: null }) }))).toBe("gateway");
  });

  // The half of the Swift test on the session itself; its two lines on the
  // row's menu, which offers Open pane only for such a session, are Task 9's.
  // The Swift's PaneSession holds the asker's host beside the id: here the
  // session is its id, and the host is the asker's own.
  it("anItemHasAPaneOnlyThroughTheSessionThatAsksIt", () => {
    const asked = item(CHAT);
    expect([paneSession(asked), asked.asker.host]).toEqual(["48d63b54-1793914207", "hera"]);
    const unasked = item(CHAT, { asker: asker(CHAT, { session_id: null }) });
    expect(unasked.chat?.session_id).toBe("48d63b54-1793914207");
    expect(paneSession(unasked)).toBeNull();
  });

  it("eachMarkReadsAsTheDesignWritesIt", () => {
    expect(markText(deadline("17:00Z"))).toBe("\u23F2 17:00Z");
    expect(markText(deadline("09:00"))).toBe("\u23F2 09:00");
    expect(markText({ kind: "timeSensitive" })).toBe("time-sensitive");
    expect(markText({ kind: "check" })).toBe("Check");
    expect(markText({ kind: "notApplied" })).toBe("Not applied");
    expect(markText({ kind: "stillOpen" })).toBe("still open 4h");
    expect(markText({ kind: "reread", time: "14:22" })).toBe("re-read 14:22");
    expect(markText({ kind: "queued" })).toBe("queued");
    expect(markText({ kind: "needsPane" })).toBe("answer at the terminal");
  });

  it("theDeadlineIsTheAskersOwnCellElseTheDeadlineInTheZone", () => {
    expect(row(item(STEWARD)).marks, "the cell wins over the formatted deadline").toEqual([deadline("17:00Z")]);
    const formatted = item(STEWARD, { default: null });
    expect(row(formatted).marks, "17:00Z is 09:00 in Los Angeles").toEqual([deadline("09:00")]);
    expect(row(formatted, NO_MARKS, "Asia/Kolkata").marks).toEqual([deadline("22:30")]);
    const noCell = item(STEWARD, { default: { text: "hold", by_text: null } });
    expect(row(noCell).marks).toEqual([deadline("09:00")]);
    const cellOnly = poll({ deadline: null, default: { text: "hold", by_text: "EOD" } });
    expect(row(cellOnly).marks).toEqual([deadline("EOD")]);
    expect(row(poll()).marks, "no deadline, no mark").toEqual([]);
    // A Positron item keeps its deadline, which is no words, and loses the default's cell with the rest of the text.
    const positron = item(POSITRON, { deadline: "2026-11-08T17:00:00.000Z" });
    expect(positron.default).toBeNull();
    expect(row(positron).marks).toEqual([deadline("09:00")]);
  });

  it("eachOtherMarkComesFromItsOwnField", () => {
    expect(row(poll({ time_sensitive: { value: true, how: "declared" } })).marks).toEqual([{ kind: "timeSensitive" }]);
    expect(row(poll({ time_sensitive: { value: false, how: "health" } })).marks).toEqual([]);
    expect(row(poll({ state: "uncertain" })).marks).toEqual([{ kind: "check" }]);
    expect(row(poll({ state: "not_applied" })).marks).toEqual([{ kind: "notApplied" }]);
    expect(row(poll({ marks: marks("c17-poll", { still_open: true }) })).marks).toEqual([{ kind: "stillOpen" }]);
    expect(row(poll({ marks: marks("c17-poll", { reread_at: "2026-11-07T22:22:00.000Z" }) })).marks).toEqual([{ kind: "reread", time: "14:22" }]);
    expect(row(poll({ marks: marks("c17-poll", { needs_pane: "Answer in the pane" }) })).marks).toEqual([{ kind: "needsPane" }]);
    expect(row(poll(), queued(POLL_ID)).marks).toEqual([{ kind: "queued" }]);
    expect(row(poll(), queued("qna:000000000000")).marks, "another item's queued answer is not this one's").toEqual([]);
  });

  // J189, CC-166: a question that only his words answer, and that hera types for him, says so in one mark, `type an
  // answer`, which its row reads out last as it does every mark. The question hera cannot type into keeps its own
  // mark, `answer at the terminal`, and never has both; one with options has neither; and one out of the stream none.
  it("aQuestionThatOnlyHisWordsAnswerSaysSoInOneMark", () => {
    const TYPED = "A typed answer: answer at the terminal", off = { enabled: false, via: null, reason: TYPED };
    const words = poll({ options: [], escapes: { ...poll().escapes, reply: { enabled: true, via: "native-text", reason: null }, chat: off } });
    expect(row(words).marks).toEqual([{ kind: "typed" }]);
    expect([markText({ kind: "typed" }), L.typedMark]).toEqual(["type an answer", "type an answer"]);
    expect(row(words).accessibilityLabel.endsWith(". type an answer")).toBe(true);
    // After the marks that come before a terminal's: the order is the design's.
    expect(row({ ...words, marks: marks("c17-poll", { reread_at: "2026-11-07T22:22:00.000Z" }) }, queued(POLL_ID)).marks).toEqual([{ kind: "reread", time: "14:22" }, { kind: "queued" }, { kind: "typed" }]);
    const terminal = poll({ options: [], marks: marks("c17-poll", { needs_pane: TYPED }), escapes: { ...poll().escapes, reply: off, chat: off } });
    expect(row(terminal).marks).toEqual([{ kind: "needsPane" }]);
    // hera never serves both; were she to, the terminal's mark alone is said.
    expect(row({ ...words, marks: marks("c17-poll", { needs_pane: TYPED }) }).marks).toEqual([{ kind: "needsPane" }]);
    expect(row(poll({ escapes: words.escapes })).marks).toEqual([]);
    // One whose options are all disabled with hera's reason for a box at its typed answer (CC-168) has the mark too: only his words answer it.
    expect(row(poll({ escapes: words.escapes, options: poll().options!.map((one) => ({ ...one, enabled: false, disabled_reason: "The box is at its typed answer: reply in words" })) })).marks)
      .toEqual([{ kind: "typed" }]);
    expect(row({ ...words, state: "answered", stream: null }).marks).toEqual([]);
  });

  // CC-167: a session's own question whose answer was not delivered comes back open, its `answer` still the earlier
  // one with the receipt `undelivered` and hera's line. Its row says why it is back in a line of its own, hera's
  // line as it stands and what he had answered, the option's key with its label or `(text)` for words of his own;
  // the reader's name of the row says it after the question. No other row has the line.
  it("aQuestionThatCameBackSaysWhyAndWhatHeHadAnswered", () => {
    const receipt = { state: "undelivered", code: "at_terminal", text: "Not delivered: answer at the terminal", at: "2026-11-07T22:19:00.000Z" };
    const answer = (choice: string | null, text: string | null): Item["answer"] => ({ answer_id: "6f1e2d3c-4b5a-4987-8a6b-5c4d3e2f1a0b", by: "app", device_id: "device-1", via: null,
      path: choice === null ? "text" : "screen", choice, choices: null, condition: null, text, given_at: "2026-11-07T22:18:00.000Z", hold_id: null, due_at: null, receipt, decision: null });
    const first = poll().options![0]!;
    const tapped = row(poll({ answer: answer(first.key, null) }));
    expect(tapped.notDelivered).toBe("Not delivered: answer at the terminal \u00B7 Your answer: " + first.key + " \u00B7 " + String(first.label));
    expect(tapped.accessibilityLabel).toContain(". " + String(poll().ask) + ". Not delivered: answer at the terminal \u00B7 Your answer: " + first.key);
    expect([tapped.marks, tapped.notSent]).toEqual([[], false]);
    expect(row(poll({ answer: answer(null, "Use the staging lock.") })).notDelivered).toBe("Not delivered: answer at the terminal \u00B7 Your answer: (text)");
    // An option the question offers no more is named by its key alone.
    expect(row(poll({ answer: answer("9", null) })).notDelivered).toBe("Not delivered: answer at the terminal \u00B7 Your answer: 9");
    // None on a question never answered, on one whose answer is tried still or was delivered, or on one out of the stream.
    expect(row(poll()).notDelivered).toBeNull();
    for (const state of ["retrying", "recorded", "sent", "refused", "held"])
      expect(row(poll({ answer: { ...answer("1", null)!, receipt: { ...receipt, state } } })).notDelivered, state).toBeNull();
    expect(row(poll({ answer: answer("1", null), stream: null, state: "undelivered" })).notDelivered).toBeNull();
    expect(row(poll({ answer: answer("1", null), state: "answered" })).notDelivered).toBeNull();
  });

  it("marksComeInTheDesignsOrder", () => {
    // As the plan gives it, on the steward sample of C1.7.
    const all = item("c17-steward", { deadline: "2026-11-08T01:00:00.000Z", default: { text: "hold", by_text: "17:00Z" },
      time_sensitive: { value: true, how: "steward-record" }, state: "uncertain",
      marks: { needs_pane: "Labels differ: answer in the pane.", still_open: true, reread_at: "2026-11-07T22:22:00.000Z", rereading: false, returned: false } });
    expect(presentRow(all, { ...NO_MARKS, queued: new Set([all.id]) }, T0, "America/Los_Angeles").marks.map(markText))
      .toEqual(["\u23F2 17:00Z", "time-sensitive", "Check", "still open 4h", "re-read 14:22", "queued", "answer at the terminal"]);
    // As the Swift has it, on the steward of its stream.
    const swift = item(STEWARD, { time_sensitive: { value: true, how: "declared" }, state: "uncertain",
      marks: marks(STEWARD, { still_open: true, reread_at: "2026-11-07T22:22:00.000Z", needs_pane: "Answer in the pane" }) });
    const local = queued(swift.id);
    expect(row(swift, local).marks).toEqual([deadline("17:00Z"), { kind: "timeSensitive" }, { kind: "check" }, { kind: "stillOpen" },
      { kind: "reread", time: "14:22" }, { kind: "queued" }, { kind: "needsPane" }]);
    expect(row({ ...swift, state: "not_applied" }, local).marks).toEqual([deadline("17:00Z"), { kind: "timeSensitive" }, { kind: "notApplied" },
      { kind: "stillOpen" }, { kind: "reread", time: "14:22" }, { kind: "queued" }, { kind: "needsPane" }]);
  });

  it("anItemWithAValueThisBuildDoesNotKnowNeedsThePane", () => {
    const unknown: [string, Item][] = [
      ["source", poll({ source: "voice" })],
      ["state", poll({ state: "frozen" })],
      ["stream", poll({ stream: "urgent" })],
      ["risk", atRisk("critical")],
      ["context format", poll({ context_format: "html" })],
      ["kind", poll({ kind: "hold" })],
    ];
    for (const [name, one] of unknown) {
      expect(hasUnknownValues(one), name).toBe(true);
      expect(row(one).marks, name).toEqual([{ kind: "needsPane" }]);
    }
  });

  // What the row shows

  it("theKindLabelAndTheSpokenKindAreEachKindsOwn", () => {
    const kinds: [string, string, string][] = [["poll", "POLL", "Poll"], ["yesno", "YES/NO", "Yes or no"], ["chat", "CHAT", "Chat"], ["notice", "NOTICE", "Notice"]];
    for (const [kind, label, word] of kinds) {
      const presentation = row(poll({ kind }));
      expect(presentation.kindLabel, kind).toBe(label);
      expect(presentation.accessibilityLabel.startsWith(word + ", blocking, "), kind).toBe(true);
    }
    const odd = row(poll({ kind: "hold" }));
    expect(odd.kindLabel, "a kind this build does not know, uppercased").toBe("HOLD");
    expect(odd.accessibilityLabel.startsWith("hold, blocking, "), "and spoken as the gateway wrote it").toBe(true);
  });

  // J236, CC-197 (John, 2026-12-17: "I don't understand why the poll question isn't presented as a poll"): a session's
  // question that lists no option is a poll by its kind and no poll to him. Its row is tagged `ASK`, and a reader hears
  // `Question`, before the mark that says how it is answered.
  it("aSessionsQuestionWithNoOptionIsTaggedAskAndNotPoll", () => {
    const reply = { enabled: true, via: "native-text", reason: null };
    const asks = poll({ id: "page:" + "5".repeat(32), options: [], escapes: { ...poll().escapes, reply } });
    const shown = row(asks);
    expect([L.askTag, L.askSpoken]).toEqual(["ASK", "Question"]);
    expect([shown.kindLabel, shown.marks, shown.accessibilityLabel.startsWith("Question, blocking, "), shown.accessibilityLabel.endsWith(". type an answer")])
      .toEqual(["ASK", [{ kind: "typed" }], true, true]);
    // The item's kind is `poll` as hera sent it, and that kind's tag is `POLL` still: the filter by kind knows the question by what it is (stream/filter.ts; CC-210).
    expect([asks.kind, L.kindTag(asks.kind)]).toEqual(["poll", "POLL"]);
    // In the history, where its Reply is gone, it is tagged the same.
    expect(row({ ...asks, stream: null, state: "answered", escapes: { ...asks.escapes, reply: null } }).kindLabel).toBe("ASK");
    // With an option it is a poll: at its list, and at its editor, whose options hera types or disables.
    const off = poll().options!.map((option) => ({ ...option, enabled: false, disabled_reason: "The box is at its typed answer: reply in words" }));
    expect([poll().options, off].map((options) => row({ ...asks, options }).kindLabel)).toEqual(["POLL", "POLL"]);
    // And a card with no option, which names no call of its session's own, keeps its kind's tag.
    expect(row(poll({ options: [], escapes: { ...poll().escapes, reply } })).kindLabel).toBe("POLL");
  });

  it("theBangIsEveryRiskLevelButRoutine", () => {
    expect(row(poll()).bang).toBe(false);
    expect(row(atRisk("risky")).bang).toBe(true);
    expect(row(atRisk("protected")).bang).toBe(true);
    expect(row(atRisk("critical")).bang).toBe(true);
  });

  it("theTitleIsTheAskersThenGatewayAndPositronItemWhileWithheld", () => {
    expect(L.positronItem).toBe("Positron item");
    const gateway = item(NOTICE, { asker: asker(NOTICE, { title: null, session_id: null }) });
    expect(row(gateway).title).toBe("gateway");
    expect(row(item(POSITRON)).title).toBe("Positron item");
    const leaking = item(POSITRON, { asker: asker(POSITRON, { title: "must not show" }) });
    expect(row(leaking).title, "withheld decides, whatever the title holds").toBe("Positron item");
    const loaded = item(POSITRON, { withheld: false, asker: asker(POSITRON, { title: "positron-session" }), ask: "Push?" });
    expect([row(loaded).title, row(loaded).line]).toEqual(["positron-session", "Push?"]);
    const odd = " **x** `y` [a](b)\u2028e\u0301 ";
    expect(row(poll({ asker: asker("c17-poll", { title: odd }) })).title, "text is bytes").toBe(odd);
  });

  it("theRowShowsTheHostAndTheAgeFromSince", () => {
    const yesno = row(item("prose-yesno"));
    expect([yesno.host, yesno.age]).toEqual(["andoria-08", "8m"]);
    expect(row(item(NOTICE)).age).toBe("3h");
    expect(row(poll({ since: since(30_000) })).age).toBe("now");
  });

  // Surprise 8 of the second run on the development gateway: a permission
  // dialog's command is served with the blank line that stands under the
  // dialog's heading, and a row that cuts the command to two lines drew it.
  it("theLineLeavesOutEveryLineThatIsEmptyOrOfWhiteSpaceAlone", () => {
    const served = "Bash command\n\n   pytest -q gateway/tests\n   Run the fixture fleet's tests";
    const dialog = item(PERMISSION, { ask: "Do you want to proceed?", command: { text: served, warning: null, clipped: false } });
    expect([dialog.kind, dialog.risk.level]).toEqual(["yesno", "risky"]);
    const drawn = "Bash command\n   pytest -q gateway/tests\n   Run the fixture fleet's tests";
    expect(row(dialog).line).toBe(drawn);
    expect(row(dialog).accessibilityLabel).toBe("Yes or no, blocking, risky, ingest-worker-2, on andoria-08, 6 minutes ago. " + drawn + ". answer at the terminal");
    // An ask's blank lines go the same way, with those at either end, whatever the white space and the line break.
    const line = (ask: string): string | null => row(poll({ ask })).line;
    expect(line("Keep both?\n \t\u00A0\nOr one?")).toBe("Keep both?\nOr one?");
    expect(line("Keep both?\r\n\r\n\r\nOr one?\r\n")).toBe("Keep both?\r\nOr one?");
    expect(line("\n\n  Keep both?\u2028\u2028Or one?\n\n")).toBe("  Keep both?\u2028Or one?");
    // A text with no such line is drawn as it was sent, its bytes untouched.
    expect(line("Keep both?\n  Or one?  ")).toBe("Keep both?\n  Or one?  ");
    // Nothing but such lines is no line at all, and a screen reader reads none.
    expect([line(""), line(" \n\t\n")]).toEqual([null, null]);
    expect(row(poll({ ask: " \n" })).accessibilityLabel).toBe("Poll, blocking, ares-pipeline, on hera, 11 minutes ago");
  });

  it("theLineIsTheCommandOfARiskyOrProtectedItemElseTheAskVerbatim", () => {
    const permission = item(PERMISSION);
    const command = permission.command?.text ?? "";
    expect([command.includes("\n\t"), command.includes("\u2028")]).toEqual([true, true]);
    expect(row(permission).line, "the command whole, so the view keeps its start").toBe(command);
    const push = { text: "git push origin main", warning: null, clipped: false };
    expect(row(atRisk("protected", { command: push })).line).toBe("git push origin main");
    expect(row(atRisk("critical", { command: push })).line).toBe("git push origin main");
    expect(row(poll({ command: push })).line, "routine: the ask").toBe(ASK);
    const prose = item("prose-yesno");
    expect(prose.command).toBeNull();
    expect(row(prose).line).toBe("Shall I restart ingest-worker on andoria-08 now?");
    const odd = "  Keep **both**?\u2028\u{1D538}  ";
    expect(row(poll({ ask: odd })).line, "text is bytes").toBe(odd);
    expect(row(item(CHAT, { ask: null })).line, "a chat with no open question").toBeNull();
    expect([row(withheldForm(permission)).line, row(item(POSITRON)).line]).toEqual([null, null]);
    expect(row(poll({ withheld: true })).line, "withheld decides, whatever the ask holds").toBeNull();
  });

  it("dimmedRowsSayWhy", () => {
    const chat = item(CHAT);
    expect(row(chat).dimmed, "John's turn").toBeNull();
    expect(row({ ...chat, chat: { ...chat.chat!, turn: "agent" } }).dimmed).toBe("waiting on agent");
    const rereading = poll({ marks: marks("c17-poll", { rereading: true }) });
    expect([row(rereading).dimmed, row(rereading).marks]).toEqual(["Changed at the terminal: re-reading", []]);
    expect(row(poll()).dimmed).toBeNull();
  });

  it("theUnopenedDotLastsUntilTheItemIsOpened", () => {
    expect(row(poll()).unopened).toBe(true);
    const opened: LocalState = { ...NO_MARKS, opened: new Set([POLL_ID]) };
    expect(row(poll(), opened).unopened).toBe(false);
    expect(row(item(NOTICE), opened).unopened, "another item's opening is not this one's").toBe(true);
  });

  // What a screen reader reads

  it("theLabelFollowsItsTemplate", () => {
    expect(row(item("prose-yesno")).accessibilityLabel)
      .toBe("Yes or no, blocking, risky, ingest-worker-2, on andoria-08, 8 minutes ago. Shall I restart ingest-worker on andoria-08 now?");
    expect(row(item(POSITRON)).accessibilityLabel).toBe("Poll, blocking, protected, Positron item, on hera, 10 minutes ago");
    expect(row(item(NOTICE)).accessibilityLabel).toBe("Notice, director, on hera, 3 hours ago. ledger-semantics: no meaningful pane progress for 30 min");
    const gateway = item(NOTICE, { asker: asker(NOTICE, { title: null }), since: since(3_600_000) });
    expect(row(gateway).accessibilityLabel).toBe("Notice, gateway, on hera, 1 hour ago. ledger-semantics: no meaningful pane progress for 30 min");
    expect(row(poll({ kind: "hold" })).accessibilityLabel).toBe("hold, blocking, ares-pipeline, on hera, 11 minutes ago. " + ASK + ". answer at the terminal");
    expect(row(atRisk("critical")).accessibilityLabel, "no risk word for a level this build does not know")
      .toBe("Poll, blocking, ares-pipeline, on hera, 11 minutes ago. " + ASK + ". answer at the terminal");
  });

  it("theLabelHasNoLineSegmentWhenThereIsNoLine", () => {
    const quiet = item(CHAT, { ask: null });
    expect(row(quiet).accessibilityLabel).toBe("Chat, ingest-worker-3, on hera, 48 minutes ago");
    expect(row(quiet, queued(quiet.id)).accessibilityLabel).toBe("Chat, ingest-worker-3, on hera, 48 minutes ago. queued");
  });

  it("theLabelAppendsEachMarkAfterTheLineInOrder", () => {
    const all = item(STEWARD, { time_sensitive: { value: true, how: "declared" }, state: "uncertain",
      marks: marks(STEWARD, { still_open: true, reread_at: "2026-11-07T22:22:00.000Z", needs_pane: "Answer in the pane" }) });
    expect(row(all, queued(all.id)).accessibilityLabel).toBe("Poll, blocking, ingest-steward, on hera, 4 minutes ago. "
      + "no backlog, 2 workers idle: seed a backlog or wait?. \u23F2 17:00Z. time-sensitive. Check. still open 4h. re-read 14:22. "
      + "queued. answer at the terminal");
    const permission = item(PERMISSION);
    expect(row(permission).accessibilityLabel).toBe("Yes or no, blocking, risky, ingest-worker-2, on andoria-08, 6 minutes ago. "
      + (permission.command?.text ?? "") + ". answer at the terminal");
  });
});

describe("the row's line", () => {
  const line = (ask: string): string | null => row(poll({ ask })).line;

  it("every line break of Unicode's ends a line, and the break that ended a kept line joins it to the next", () => {
    expect(line("a\n\nb\r\rc\u0085\u0085d\u2029\u2029e\f\ff\v\vg")).toBe("a\nb\rc\u0085d\u2029e\ff\vg");
    // CR LF is one break, not two with an empty line between them.
    expect(line("a\r\nb")).toBe("a\r\nb");
    // The last line kept loses the break that ended it with the blank lines after it.
    expect(line("a\n \n")).toBe("a");
  });

  it("white space is Unicode's, so a line of a character that only looks empty is kept", () => {
    // U+3000 and U+2003 are white space; U+FEFF and U+200B are not.
    expect(line("a\n\u3000\u2003\nb")).toBe("a\nb");
    expect(line("a\n\uFEFF\nb")).toBe("a\n\uFEFF\nb");
    expect(line("\u200B")).toBe("\u200B");
  });
});

describe("the row's dimming", () => {
  it("a chat that waits on its agent says so, also while it is read again", () => {
    const chat = item(CHAT);
    const both = { ...chat, chat: { ...chat.chat!, turn: "agent" }, marks: marks(CHAT, { rereading: true }) };
    expect(row(both).dimmed).toBe("waiting on agent");
  });
});

// W7's Task 15 (M9): the line breaks a row reads its lines by are the ones a
// text's first line ends at, one expression for both (row.ts); an option's
// description is drawn by that first line (answerBar.ts).
describe("a text's first line", () => {
  it("aTextsFirstLineEndsAtItsFirstLineBreakOfAnyKind", () => {
    for (const end of ["\n", "\r\n", "\r", "\u000B", "\u000C", "\u0085", "\u2028", "\u2029"])
      expect(firstLine("one" + end + "two" + end + "three"), JSON.stringify(end)).toBe("one");
    expect([firstLine(""), firstLine("one"), firstLine("\nx"), firstLine("a\tb c"), firstLine(" a \n")]).toEqual(["", "one", "", "a\tb c", " a "]);
    // Each reading begins at its text's start, whatever was read before it, the row's own reading of a text's lines among them.
    expect([firstLine("ab\ncd"), firstLine("a\nb"), firstLine("a\nb")]).toEqual(["ab", "a", "a"]);
    expect(presentRow(poll({ ask: "first\n\nsecond\nthird" }), NO_MARKS, T0, LA).line).toBe("first\nsecond\nthird");
    expect(firstLine("x\ny")).toBe("x");
  });
});

describe("a time that is no time", () => {
  // A decoded item's times were checked as it was read (C0.3), so only an item built by hand holds one.
  it("counts as now for the age, and gives no mark", () => {
    const odd = poll({ since: "yesterday", deadline: "soon", marks: marks("c17-poll", { reread_at: "earlier" }) });
    expect([row(odd).age, row(odd).marks]).toEqual(["now", []]);
    expect(row(odd).accessibilityLabel).toBe("Poll, blocking, ares-pipeline, on hera, now. " + ASK);
  });
});

describe("ages from a number of seconds", () => {
  it("each spelling reads whole units of a count of seconds, and a negative count as none", () => {
    expect([0, 59, 60, 3_599, 3_600, 86_399, 86_400].map(ageShortSeconds)).toEqual(["now", "now", "1m", "59m", "1h", "23h", "1d"]);
    expect([0, 59, 60, 119, 120, 3_600, 7_200, 86_400, 172_800].map(ageSpokenSeconds))
      .toEqual(["now", "now", "1 minute ago", "1 minute ago", "2 minutes ago", "1 hour ago", "2 hours ago", "1 day ago", "2 days ago"]);
    expect([ageShortSeconds(-90), ageSpokenSeconds(-90)]).toEqual(["now", "now"]);
    expect([0, 1, 59, 60, 3_600].map(ageWithin)).toEqual(["0 s", "1 s", "59 s", "1m", "1h"]);
    expect(ageWithin(40.9), "a part of a second is not counted").toBe("40 s");
  });
});

describe("the device's own marks", () => {
  it("NO_MARKS is a device with no marks, and no caller can give it one", () => {
    expect([NO_MARKS.sending.size, NO_MARKS.queued.size, NO_MARKS.opened.size, NO_MARKS.sendingLines.size, NO_MARKS.reviewLines.size]).toEqual([0, 0, 0, 0, 0]);
    expect(NO_MARKS.notSent).toBe(0);
  });

  it("an item's run is blocking only for the stream blocking, and the rest for any other", () => {
    expect([runOf(poll()), runOf(item(NOTICE))]).toEqual(["blocking", "rest"]);
    // A run this build does not know still shows, among the rest (C0.2), and so does an item in no run.
    expect([runOf(poll({ stream: "urgent" })), runOf(poll({ stream: null }))]).toEqual(["rest", "rest"]);
  });
});
