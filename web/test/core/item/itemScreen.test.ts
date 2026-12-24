// The item screen in every state (S6.1 to S6.4, S6.8, S6.11): what scrolls,
// what is pinned, the answer bar by its rules, and the version that holds the
// screen still. Groups of tests, each named for where its tests come from.
//
// The first is the plan's own cases. The others are named for Swift files:
// an item is the item of that id as the sample of that name (stream-basic,
// dialog-basic, declared-basic) serves it, each event read by decodeEvent as
// a sync serves it, with no context; a moment is a number of milliseconds; a
// zone is its IANA name; the size `large` begins at 200% text; and the
// connection, offline or not, is a boolean. The last group is this client's
// own.
//
// The gateway is the judge of an item's document (digest.ts): a router card
// without its fingerprint or its row id has one, with a null in its place,
// and is answered, and the item with no document is the one with no options
// at all.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { describe, expect, it } from "vitest";
import { digestOfItem } from "../../../src/core/digest";
import { historyActions } from "../../../src/core/history/days";
import { historyRow } from "../../../src/core/history/screen";
import { answerBar, offersContext, offlineLine, oneReason, optionButtons, overTheHead, takesField, typeSizeFor } from "../../../src/core/item/answerBar";
import type { AnswerBar, EscapeButton, OptionButton, TypeSize } from "../../../src/core/item/answerBar";
import { atTheTerminal, chatAction, replyAction } from "../../../src/core/item/escapeAction";
import { headerLines } from "../../../src/core/item/headerLine";
import { collapsedPanel, itemScreen, optionsReason, shownScreen } from "../../../src/core/item/itemScreen";
import type { ItemScreen, ShownScreen } from "../../../src/core/item/itemScreen";
import * as L from "../../../src/core/lines";
import { NO_MARKS } from "../../../src/core/stream/local";
import type { LocalState } from "../../../src/core/stream/local";
import { presentRow } from "../../../src/core/stream/row";
import { rowActions } from "../../../src/core/stream/rowActions";
import { decodeItem, hasUnknownValues, withheldForm } from "../../../src/core/wire/item";
import type { Answer, ChatInfo, Escape, Escapes, Item, ItemOption } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { parseWireTime } from "../../../src/core/wire/time";
import { T0 } from "../../support/keys";
import { from, item, manifest } from "../../support/pages";

// T0 is 2026-11-07T22:20:05Z, the clock the samples are read at.
const LA = "America/Los_Angeles";
const UTC = "UTC";

const STREAM = manifest("stream-basic"), DIALOG = manifest("dialog-basic"), DECLARED = manifest("declared-basic");

const POLL = "qna:2b3b5c56de32", YESNO = "qna:4a5b6c7d8e9f", PERMISSION = "qna:9f3c0d1e2a4b";
const POSITRON = "qna:7d0e4b1c9a2f", READY = "stq:ingest-steward:ingest-2", NOT_READY = "stq:nix-steward:nix-4";
const NOTICE = "page:0123456789abcdef0123456789abcdef", ANSWERED = "qna:e1e2e3e4e5e6", PROSE_PAGE = "page:fedcba9876543210fedcba9876543210";
// The samples' line for a steward that has not read S2 and S3, on its options and its disabled escapes.
const NOT_READY_LINE = "Answer in the pane or on Discord: the steward has not read the app's label yet";
const PANE_LINE = "Needs the pane until the router can answer this dialog";
const PANE_FOR_NOW = "Needs the pane for now";
const ZEROS = "0".repeat(64);

// The item `id` of stream-basic, and its routine poll with three enabled
// options, the first recommended, which most cases change one thing of.
function sample(id: string, overrides: Partial<Item> = {}): Item {
  return from(STREAM, id, overrides);
}
function poll(overrides: Partial<Item> = {}): Item {
  return sample(POLL, overrides);
}

// `of` with its marks, its risk, its escapes or its options changed.
function marked(of: Item, change: Partial<Item["marks"]>): Item {
  return { ...of, marks: { ...of.marks, ...change } };
}
function atRisk(of: Item, level: string): Item {
  return { ...of, risk: { ...of.risk, level } };
}
function escaping(of: Item, change: Partial<Escapes>): Item {
  return { ...of, escapes: { ...of.escapes, ...change } };
}
function withOptions(of: Item, change: (option: ItemOption, place: number) => ItemOption): Item {
  return { ...of, options: (of.options ?? []).map(change) };
}

// A version of `of` that hera served with another digest: what the screen
// shows when the Swift passes it 64 zeros as the digest displayed.
function another(of: Item): Item {
  return { ...of, display_digest: ZEROS };
}

interface With { version?: Item | null; size?: TypeSize; local?: LocalState; zone?: string; nowMs?: number; hostDown?: boolean }

function screen(of: Item, w: With = {}): ItemScreen {
  return itemScreen({ item: of, shownVersion: w.version ?? null, nowMs: w.nowMs ?? T0, timeZone: w.zone ?? LA, size: w.size ?? "standard",
    local: w.local ?? NO_MARKS, ...(w.hostDown === undefined ? {} : { hostDown: w.hostDown }) });
}

function bar(of: Item, w: With = {}): AnswerBar {
  return screen(of, w).bar;
}

// `of`'s screen as John sees it while it shows `w.version`.
function shown(of: Item, w: With & { offline?: boolean } = {}): ShownScreen {
  return shownScreen({ item: of, version: w.version ?? null, nowMs: w.nowMs ?? T0, timeZone: w.zone ?? LA, size: w.size ?? "standard",
    local: w.local ?? NO_MARKS, offline: w.offline ?? false });
}

type OptionsBar = Extract<AnswerBar, { type: "options" }>;

// The bar when it is an options bar; it throws on any other, naming it.
const options = (bar: AnswerBar): OptionsBar => { if (bar.type !== "options") throw new Error(bar.type); return bar; };

// The bar when it is an options bar, else null.
function panel(bar: AnswerBar): OptionsBar | null {
  return bar.type === "options" ? bar : null;
}

function option(key: string, label: string | null, extra: { description?: string | null; recommended?: boolean; enabled?: boolean; reason?: string | null } = {}): ItemOption {
  return { key, label, description: extra.description ?? null, recommended: extra.recommended ?? false, enabled: extra.enabled ?? true,
    disabled_reason: extra.reason ?? null };
}

// `n` enabled options keyed `1` to `n` and labelled `Option {n}`, those in `recommended` marked so.
function numbered(n: number, recommended: number[] = []): ItemOption[] {
  return Array.from({ length: n }, (_, place) => option(String(place + 1), "Option " + (place + 1), { recommended: recommended.includes(place + 1) }));
}

function button(key: string, label: string, extra: { detail?: string | null; recommended?: boolean; enabled?: boolean; reason?: string | null } = {}): OptionButton {
  return { key, label, detail: extra.detail ?? null, recommended: extra.recommended ?? false, enabled: extra.enabled ?? true,
    disabledReason: extra.reason ?? null };
}

function escapeButton(title: string, enabled: boolean): EscapeButton {
  return { title, enabled };
}

function escape(enabled: boolean, via: string | null, reason: string | null = null): Escape {
  return { enabled, via, reason };
}

// An answer whose receipt is `state`, with `text`; the app's unless `by` says otherwise.
function answer(state: string, text: string | null, by: string = "app"): Answer {
  return { answer_id: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", by, device_id: "7c1e2b9a40d3", via: null, path: "screen", choice: "1", choices: null, condition: null,
    text: null, given_at: "2026-11-07T22:19:00.000Z", hold_id: null, due_at: null,
    receipt: { state, code: null, text, at: "2026-11-07T22:19:30.000Z" }, decision: null };
}

function chat(route: string, turn: string): ChatInfo {
  return { session_id: "0a1b2c3d-1794000000", route, binding: null, turn, parked: false, live_line: null, quick_replies: [], last_agent_at: null };
}

// The device's own marks: `sending` and `queued` by id, the flow's lines and the review's by id.
function local(marks: { sending?: string[]; queued?: string[]; lines?: [string, string][]; review?: [string, string][] }): LocalState {
  return { ...NO_MARKS, sending: new Set(marks.sending ?? []), queued: new Set(marks.queued ?? []), sendingLines: new Map(marks.lines ?? []),
    reviewLines: new Map(marks.review ?? []) };
}

describe("the plan's own cases", () => {
  it("pollBar", () => {
    const bar = options(answerBar(item("c17-poll-r6"), null, "standard", NO_MARKS));
    expect(bar.buttons.map((b) => [b.key, b.label, b.recommended, b.enabled])).toEqual([["1", "File (2) only", true, true], ["2", "Both files \u2014 one migration", false, true], ["3", "Neither: leave caf\u00E9 as is", false, true]]);
    expect([bar.style, bar.armed, bar.moreSheet, bar.more]).toEqual(["stacked", false, null, null]);
    expect([bar.reply, bar.chat]).toEqual([{ title: "Reply", enabled: true }, { title: "Chat", enabled: true }]);
    expect(options(answerBar(item("c17-poll"), null, "standard", NO_MARKS)).reply).toMatchObject({ enabled: false });   // the gateway disabled it
  });

  it("riskyYesNoPutsNoFirstAndArms", () => {
    const bar = options(answerBar(item("permission-r8"), null, "standard", NO_MARKS));
    expect(bar.buttons.map((b) => b.key)).toEqual(["3", "1"]);                         // No first, its key unchanged
    expect([bar.style, bar.armed, bar.reply, bar.chat]).toEqual(["sideBySide", true, null, { title: "Chat (No, then chat)", enabled: true }]);
  });

  it("stewards", () => {
    const ready = options(answerBar(item("steward-ready"), null, "standard", NO_MARKS));
    expect([ready.buttons.map((b) => b.key), ready.reply?.title, ready.more]).toEqual([["A", "B"], "Reply (letter, condition)", { title: "More", enabled: true }]);
    const not = answerBar(item("c17-steward"), null, "standard", NO_MARKS);
    expect(not.type).toBe("stewardNotReady");
  });

  it("eachRuleOfTheBarComesBeforeEveryRuleAfterIt", () => {
    const poll = item("c17-poll"), id = poll.id, changed = { ...poll, display_digest: "1".repeat(64) };
    expect(answerBar(item("withdrawn-pane"), null, "standard", NO_MARKS)).toEqual({ type: "resolved", line: "Answered in the pane" });
    expect(answerBar(changed, poll, "standard", NO_MARKS)).toEqual({ type: "changed" });
    expect(answerBar(changed, poll, "standard", { ...NO_MARKS, sending: new Set([id]), sendingLines: new Map([[id, "Sending 1"]]) })).toEqual({ type: "settled", line: "Sending 1" });
    expect(answerBar(item("c17-positron"), null, "standard", NO_MARKS)).toEqual({ type: "loading" });
    expect(answerBar(item("c17-poll", { kind: "survey" }), null, "standard", NO_MARKS)).toEqual({ type: "needsPane", reason: "Answer at the terminal." });
    expect(answerBar(poll, null, "standard", { ...NO_MARKS, queued: new Set([id]) })).toEqual({ type: "settled", line: "Queued: sends when hera answers" });
    expect(answerBar(item("notice-stall"), null, "standard", NO_MARKS)).toEqual({ type: "notice", chat: null });
  });

  // John's J274: "no buttons pressed in the UI should send anything" to a session he has flagged.
  it("anOpenQuestionOfAFlaggedSessionOffersNoAnswerAndSaysWhatTakesTheFlagOff", () => {
    const FLAGS: LocalState = { ...NO_MARKS, flags: true }, SAYS = { type: "needsPane", reason: "Flagged: deal with it at the computer. A message in its chat takes the flag off." };
    const flagged = (one: Item, over: Partial<Item> = {}): Item => ({ ...one, ...over, asker: { ...one.asker, flagged: true } });
    const bar = (one: Item, local: LocalState = FLAGS, hostDown = false): AnswerBar => answerBar(one, null, "standard", local, null, hostDown);
    for (const name of ["c17-poll", "prose-yesno", "permission-r8"]) {
      expect(bar(item(name)).type, name).toBe("options");
      expect(bar(flagged(item(name))), name).toEqual(SAYS);
    }
    // Its host out of reach too: no answer waits there for the host to come back.
    expect([bar(item("c17-poll"), FLAGS, true).type, bar(flagged(item("c17-poll")), FLAGS, true)]).toEqual(["unreachable", SAYS]);
    // What became of an answer he gave keeps its own words: one that settled uncertain or not applied, one being read again, one that waits in the outbox.
    const poll = item("c17-poll");
    for (const over of [{ state: "uncertain" }, { state: "not_applied" }, { marks: { ...poll.marks, rereading: true } }]) {
      expect(bar(flagged(poll, over)), JSON.stringify(over)).toEqual(bar({ ...poll, ...over }));
      expect(bar(flagged(poll, over)).type).toBe("settled");
    }
    expect(bar(flagged(poll), { ...FLAGS, queued: new Set([poll.id]) })).toEqual({ type: "settled", line: "Queued: sends when hera answers" });
    // The terminal's own mark says more than the flag; and a notice asks nothing.
    for (const one of [item("d3-permission"), item("notice-stall")]) expect(bar(flagged(one)), one.id).toEqual(bar(one));
    // A gateway gone back to one without the flag could not take it off: a stamp left on an item hides no answer.
    expect(bar(flagged(poll), NO_MARKS)).toEqual(bar(poll, NO_MARKS));
  });

  it("manyOptions", () => {
    const six = ["1", "2", "3", "4", "5", "6"].map((key) => ({ key, label: "Option " + key, description: null, recommended: key === "5", enabled: true, disabled_reason: null }));
    const bar = options(answerBar(item("c17-poll", { options: six }), null, "standard", NO_MARKS));
    expect(bar.buttons.map((b) => b.key)).toEqual(["1", "2", "3", "5"]);               // three in order, then the recommended one under its own number
    expect(bar.moreSheet!.map((b) => b.key)).toEqual(["1", "2", "3", "4", "5", "6"]);
    expect(optionButtons(bar, "6").map((b) => b.key)).toEqual(["1", "2", "3", "5", "6"]);   // an armed option only the sheet lists shows on the panel
    const none = options(answerBar(item("c17-poll", { options: six.map((o) => ({ ...o, recommended: false })) }), null, "standard", NO_MARKS));
    expect(none.buttons.map((b) => b.key)).toEqual(["1", "2", "3", "4"]);
  });

  // The plan's risky item is the sample d3-permission, whose bar needs the
  // pane and so has no line (its last line here, as the Swift has it); the
  // risky item that offers answers is the prose yes/no.
  it("theBarSaysWhatAnAnswerDoesWhileHeraCannotBeReached", () => {
    const routine = item("c17-poll"), risky = item("prose-yesno"), paned = item("d3-permission");
    expect(offlineLine(answerBar(routine, null, "standard", NO_MARKS), routine, true)).toBe("Offline: sends within 10 min of reconnecting");
    expect(offlineLine(answerBar(risky, null, "standard", NO_MARKS), risky, true)).toBe("Offline: answer it when hera is reachable.");
    expect(offlineLine(answerBar(routine, null, "standard", NO_MARKS), routine, false)).toBeNull();
    expect(offlineLine(answerBar(paned, null, "standard", NO_MARKS), paned, true)).toBeNull();
  });
});

describe("ItemScreenTests.swift", () => {
  it("pollBar", () => {
    const shownBar = options(bar(poll()));
    expect(shownBar.buttons.map((b) => b.key)).toEqual(["1", "2", "3"]);
    expect([shownBar.buttons[0]?.recommended, shownBar.moreSheet, shownBar.style, shownBar.armed]).toEqual([true, null, "stacked", false]);
    expect(shownBar.reply).toEqual(escapeButton("Reply", false));
    expect(shownBar.chat?.enabled).toBe(false);
    expect(options(bar(poll(), { size: "large" })).style).toBe("fullWidth");
  });

  it("riskyYesNoPutsNoFirstAndArms", () => {
    const shownBar = options(bar(sample(YESNO)));
    expect(shownBar.buttons.map((b) => b.label)).toEqual(["No", "Yes"]);
    expect(shownBar.buttons.map((b) => b.key)).toEqual(["2", "1"]);
    expect([shownBar.style, shownBar.armed]).toEqual(["sideBySide", true]);
  });

  it("stewards", () => {
    const ready = options(bar(sample(READY)));
    expect(ready.reply).toEqual(escapeButton("Reply (letter, condition)", true));
    expect([ready.chat?.enabled, ready.more?.title]).toEqual([true, "More"]);
    // The not-ready case carries its style too.
    const notReady = bar(sample(NOT_READY));
    if (notReady.type !== "stewardNotReady") throw new Error(notReady.type);
    expect([notReady.reason, notReady.more?.enabled]).toEqual([NOT_READY_LINE, true]);
  });

  // The Swift's last line expects a router card without its fingerprint to
  // need the pane; the gateway's document stands with a null fingerprint, so
  // the card is answered here, and the item with no document is the one with
  // no options at all.
  // J90 (C8.21): the notice of an answer that was not delivered holds no word
  // of the question. It names the item it is about, and the bar draws that
  // item's own words and the label of the option answered from the copy the
  // device holds of it, under that copy's rules: none of another item, and
  // none of a copy whose text is withheld. Every other notice has no such
  // part, whatever it is handed.
  it("theNoticeOfAnAnswerNotDeliveredReadsItsQuestionFromTheItemItNames", () => {
    const notice = sample(NOTICE, { notice_action: "undelivered", about: { item_id: POLL, key: "2" } });
    const second = poll().options![1]!;
    const about = (copy: Item | null): AnswerBar => answerBar(notice, null, "standard", NO_MARKS, copy);
    expect(about(poll())).toEqual({ type: "notice", chat: null, undelivered: { question: poll().ask, key: "2", label: second.label } });
    expect(itemScreen({ item: notice, shownVersion: null, nowMs: T0, timeZone: LA, size: "standard", local: NO_MARKS, about: poll() }).bar).toEqual(about(poll()));
    expect(shownScreen({ item: notice, version: notice, nowMs: T0, timeZone: LA, size: "standard", local: NO_MARKS, offline: false, about: poll() }).bar).toEqual(about(poll()));
    // No copy, another item's, and a withheld one: the key alone, which the notice itself names.
    const keyAlone = { type: "notice", chat: null, undelivered: { question: null, key: "2", label: null } };
    expect([about(null), about(sample(PERMISSION)), about(poll({ withheld: true, ask: null, options: null }))]).toEqual([keyAlone, keyAlone, keyAlone]);
    // John's own words have no option, and so no label; a key no option has reads alone too.
    const typed = answerBar({ ...notice, about: { item_id: POLL, key: "(text)" } }, null, "standard", NO_MARKS, poll());
    expect(typed).toEqual({ type: "notice", chat: null, undelivered: { question: poll().ask, key: "(text)", label: null } });
    // Such a notice that names nothing still has its acts, which go by its own id.
    expect(answerBar({ ...notice, about: null }, null, "standard", NO_MARKS, poll())).toEqual({ type: "notice", chat: null, undelivered: { question: null, key: null, label: null } });
    // Any other notice has no such part.
    expect(answerBar(sample(NOTICE), null, "standard", NO_MARKS, poll())).toEqual({ type: "notice", chat: null });
    expect(answerBar(sample(NOTICE, { notice_action: "review-router" }), null, "standard", NO_MARKS, poll())).toEqual({ type: "notice", chat: null });
  });

  it("theOtherBars", () => {
    expect(bar(sample(PERMISSION))).toEqual({ type: "needsPane", reason: PANE_LINE });
    expect(bar(sample(POSITRON))).toEqual({ type: "loading" });
    expect(bar(sample(NOTICE))).toEqual({ type: "notice", chat: null });
    expect(bar(poll(), { version: another(poll()) })).toEqual({ type: "changed" });
    const gone = poll({ stream: null, reason: { code: "answered_in_pane", text: "Answered in the pane: 2", at: "2026-11-07T22:20:05.000Z" } });
    expect(bar(gone)).toEqual({ type: "resolved", line: "Answered in the pane: 2" });
    expect(bar(poll({ kind: "survey" }))).toEqual({ type: "needsPane", reason: "Answer at the terminal." });
    expect(panel(bar(poll({ fingerprint: null }))), "a router card without its fingerprint, as the gateway reads it").not.toBeNull();
    expect(bar(poll({ options: null })), "an item with no document").toEqual({ type: "needsPane", reason: "Answer at the terminal." });
  });

  // The screen agrees with the row on an id already sending or queued.
  it("anAnswerOnItsWayTakesTheAnswersAway", () => {
    expect(bar(poll(), { local: local({ queued: [POLL] }) })).toEqual({ type: "settled", line: L.queued });
    expect(bar(poll(), { local: local({ sending: [POLL] }) })).toEqual({ type: "settled", line: L.sending(null) });
    expect(bar(poll(), { local: local({}) })).toEqual(bar(poll()));
  });

  it("manyOptions", () => {
    const shownBar = options(bar(poll({ options: numbered(6, [5]) })));
    expect(shownBar.buttons.map((b) => b.key)).toEqual(["1", "2", "3", "5"]);
    expect(shownBar.moreSheet).toHaveLength(6);
  });

  // The Swift reads the item back from its store's encoding; the web keeps an
  // item as the object it decoded, so the item here is read back from the
  // wire's own JSON.
  it("panelKeepsTextVerbatim", async () => {
    const ask = "**Ship** `v2` [now](x)?\u2028e\u0301";
    const made = poll({ ask, options: [option("1", "_one_", { description: "a\nb" }), option("2", "\u{1D538} two")] });
    const stored = decodeItem(parseJson(JSON.stringify(made)));
    const shownScreen = screen(stored);
    expect(shownScreen.question).toBe(ask);
    const shownBar = options(shownScreen.bar);
    expect(shownBar.buttons.map((b) => b.label)).toEqual(["_one_", "\u{1D538} two"]);
    expect(shownBar.buttons[0]?.detail).toBe("a");
    expect(shownScreen.optionsBlock[0]?.detail).toBe("a\nb");
    expect(await digestOfItem(stored)).toBe(await digestOfItem(made));
  });
});

describe("ItemScreenContractTests.swift", () => {
  // The screen's fields

  it("theFixturePollsWholeScreen", () => {
    const buttons = [
      button("1", "File (2) only", { detail: "Rewrites the index; leaves (1) for later", recommended: true }),
      button("2", "Both files \u2014 one migration", { detail: "One migration, a longer lock" }),
      button("3", "Neither: leave caf\u00E9 as is", { detail: "Stop and report back" }),
    ];
    const expected: ItemScreen = {
      header: { first: "POLL \u00B7 ares-pipeline \u00B7 hera \u00B7 11m \u00B7 q-2b3b5c", status: "Waiting at a menu for 11 min \u00B7 Claude \u00B7 my-sessions",
        contextMark: null },
      question: "Write the migration for file (2) only, or both?", command: null, defaultLine: "No deadline. The session waits.",
      bar: { type: "options", buttons, moreSheet: null, reply: escapeButton("Reply", false), chat: escapeButton("Chat", false),
        more: null, style: "stacked", armed: false },
      optionsBlock: buttons, optionsReason: null, context: null, contextFormat: "markdown", notShown: null, contextIsCapture: false, step: null,
    };
    expect(screen(poll())).toEqual(expected);
  });

  it("theFixtureStewardsWholeBars", () => {
    const ready = screen(sample(READY));
    expect(ready.question).toBe("no backlog, 2 workers idle: seed a backlog or wait?");
    expect([ready.defaultLine, ready.header.status]).toEqual(["Default by 17:00Z: hold \u00B7 in 18 h 39 min", "Q ingest-2 \u00B7 blocks 1 item"]);
    expect(ready.bar).toEqual({ type: "options", buttons: [button("A", "seed backlog", { recommended: true }), button("B", "wait")], moreSheet: null,
      reply: escapeButton("Reply (letter, condition)", true), chat: escapeButton("Chat", true), more: escapeButton("More", true),
      style: "sideBySide", armed: false });

    const disabled = [button("A", "pin", { enabled: false, reason: NOT_READY_LINE }), button("B", "follow unstable", { enabled: false, reason: NOT_READY_LINE })];
    const notReady = screen(sample(NOT_READY));
    // The not-ready case carries the style its options take, as the options' bar does.
    expect(notReady.bar).toEqual({ type: "stewardNotReady", reason: NOT_READY_LINE, buttons: disabled, more: escapeButton("More", true),
      style: "sideBySide" });
    expect(notReady.optionsBlock, "the Options block lists the disabled options with their reason").toEqual(disabled);
  });

  it("theFixtureRiskyYesNosWholeBarAndThePermissionDialogsCommand", () => {
    expect(bar(sample(YESNO))).toEqual({ type: "options", buttons: [button("2", "No"), button("1", "Yes")], moreSheet: null,
      reply: escapeButton("Reply", false), chat: escapeButton("Chat", false), more: null, style: "sideBySide", armed: true });

    const dialog = sample(PERMISSION);
    const shownScreen = screen(dialog);
    expect(shownScreen.bar).toEqual({ type: "needsPane", reason: PANE_LINE });
    expect(dialog.command).not.toBeNull();
    expect(shownScreen.command).toEqual(dialog.command);
    expect(shownScreen.question).toBe("Do you want to proceed?");
    expect(shownScreen.optionsBlock.map((b) => b.key)).toEqual(["1", "2"]);
  });

  it("aWithheldItemShowsNothingItsTextWouldSay", () => {
    const withheld = screen(sample(POSITRON));
    expect([withheld.bar, withheld.question, withheld.command, withheld.optionsBlock]).toEqual([{ type: "loading" }, null, null, []]);
    expect([withheld.header.first, withheld.step]).toEqual(["POLL ! \u00B7 Positron item \u00B7 hera \u00B7 10m \u00B7 q-7d0e4b", null]);

    // Once fetched, the copy is answered like any other, deliberately, as protected.
    const fetched = sample(POSITRON, { withheld: false, ask: "Push the release tag now?", options: [option("1", "Push now"), option("2", "Wait")] });
    const opened = screen(fetched);
    expect(opened.question).toBe("Push the release tag now?");
    expect([panel(opened.bar)?.buttons.map((b) => b.key), panel(opened.bar)?.armed]).toEqual([["1", "2"], true]);
  });

  it("theHeaderAndTheDefaultLineReadTheClockInTheZoneGiven", () => {
    expect(screen(sample(NOTICE)).header.status).toBe("since 11:20");
    expect(screen(sample(NOTICE), { zone: UTC }).header.status).toBe("since 19:20");

    const due = poll({ deadline: "2026-11-07T23:00:00.000Z" });
    expect(screen(due).defaultLine).toBe("Deadline 15:00 \u00B7 in 39 min");
    expect(screen(due, { zone: UTC }).defaultLine).toBe("Deadline 23:00 \u00B7 in 39 min");
  });

  it("aFormShowsItsStep", () => {
    // The steps count the questions and the review (C1.2): a question's step is said among the questions, and the review as itself.
    expect(screen(poll({ form: { step: 2, steps: 3, review: false, questions: null } })).step).toBe("Question 2 of 2");
    expect(screen(poll({ form: { step: 1, steps: 4, review: false, questions: null } })).step).toBe("Question 1 of 3");
    expect(screen(poll({ form: { step: 4, steps: 4, review: true, questions: null } })).step).toBe("Review");
    expect(screen(poll()).step).toBeNull();
    expect(L.formStep(1, 3, false)).toBe("Question 1 of 2");
  });

  // C8.18: the review of a call of several questions asks `Submit these answers?` with one option, `Submit answers`. Its
  // bar says that the one button submits, so that the screen draws it as the step's one clear act; a review of two
  // options, as the router's own form has, and a question's step say no such thing.
  it("aReviewOfOneOptionIsABarThatSubmits", () => {
    const submit = { key: "1", label: "Submit answers", description: null, recommended: false, enabled: true, disabled_reason: null };
    const review = options(bar(poll({ ask: "Submit these answers?", form: { step: 3, steps: 3, review: true, questions: null }, options: [submit] })));
    expect([review.submit, review.buttons.map((button) => [button.key, button.label, button.enabled]), review.style]).toEqual([true, [["1", "Submit answers", true]], "stacked"]);
    expect(options(bar(poll({ form: { step: 3, steps: 3, review: true, questions: null }, options: [submit, { ...submit, key: "2", label: "Cancel" }] }))).submit).toBeUndefined();
    expect(options(bar(poll({ form: { step: 1, steps: 3, review: false, questions: null }, options: [submit] }))).submit).toBeUndefined();
    expect(options(bar(poll({ options: [submit] }))).submit).toBeUndefined();
  });

  it("theContextAndItsFormatPassThroughWhateverTheBar", () => {
    const context = "**Bold** `code` [a](b)\n\n- e\u0301\t\u2028end";
    const shownScreen = screen(poll({ context, context_format: "pane" }));
    expect([shownScreen.context, shownScreen.contextFormat]).toEqual([context, "pane"]);

    const unknown = screen(poll({ context, context_format: "rtf" }));
    expect(unknown.bar).toEqual({ type: "needsPane", reason: "Answer at the terminal." });
    expect([unknown.context, unknown.contextFormat]).toEqual([context, "rtf"]);
    expect([screen(sample(NOTICE)).context, screen(sample(NOTICE)).contextFormat]).toEqual([null, "pane"]);
  });

  it("theOptionsBlockKeepsTheProducersOrderAndEveryDescriptionWhole", () => {
    expect(screen(sample(YESNO)).optionsBlock.map((b) => b.label), "the bar's reordering stays on the bar").toEqual(["Yes", "No"]);
    expect(panel(bar(sample(YESNO)))?.buttons.map((b) => b.label)).toEqual(["No", "Yes"]);

    const many = poll({ options: numbered(6, [5]) });
    expect(screen(many).optionsBlock.map((b) => b.key)).toEqual(["1", "2", "3", "4", "5", "6"]);
    expect(screen(many).optionsBlock.map((b) => b.recommended)).toEqual([false, false, false, false, true, false]);

    const mixed = poll({ options: [option("1", "One", { description: "first\nsecond\nthird" }), option("2", null),
      option("3", "Three", { description: "x", enabled: false, reason: "This option needs the pane." })] });
    expect(screen(mixed).optionsBlock).toEqual([button("1", "One", { detail: "first\nsecond\nthird" }), button("2", "2"),
      button("3", "Three", { detail: "x", enabled: false, reason: "This option needs the pane." })]);
    expect([screen(sample(NOTICE)).optionsBlock, screen(sample(POSITRON)).optionsBlock]).toEqual([[], []]);
  });

  // The bar's rules, each against the rules after it

  // The Swift's sixth rule is a router card without its fingerprint, which
  // the gateway's document covers with a null; the item with no document here
  // is the one with no options at all.
  it("eachRuleOfTheBarComesBeforeEveryRuleAfterIt", () => {
    interface Rule { name: string; change: (of: Item) => Item; changed: boolean; bar: AnswerBar }
    const same = (of: Item): Item => of;
    const rules: Rule[] = [
      { name: "out of the stream", change: (of) => ({ ...of, stream: null, reason: { code: "superseded", text: "Superseded", at: "2026-11-07T22:19:00.000Z" } }),
        changed: false, bar: { type: "resolved", line: "Superseded" } },
      { name: "a changed digest", change: same, changed: true, bar: { type: "changed" } },
      { name: "an unknown value", change: (of) => ({ ...of, kind: "survey" }), changed: false, bar: { type: "needsPane", reason: "Answer at the terminal." } },
      { name: "the gateway's mark", change: (of) => marked(of, { needs_pane: PANE_LINE }), changed: false, bar: { type: "needsPane", reason: PANE_LINE } },
      { name: "withheld", change: withheldForm, changed: false, bar: { type: "loading" } },
      { name: "no document", change: (of) => ({ ...of, options: null }), changed: false, bar: { type: "needsPane", reason: "Answer at the terminal." } },
      { name: "uncertain", change: (of) => ({ ...of, state: "uncertain", answer: answer("uncertain", "Uncertain: check the session") }), changed: false,
        bar: { type: "settled", line: "Uncertain: check the session", toSession: true } },
      { name: "re-reading", change: (of) => marked(of, { rereading: true }), changed: false, bar: { type: "settled", line: "Changed at the terminal: re-reading" } },
    ];
    rules.forEach((rule, place) => {
      let made = poll();
      let changed = false;
      for (const later of rules.slice(place)) {
        made = later.change(made);
        changed = changed || later.changed;
      }
      expect(bar(made, { version: changed ? another(made) : null }), rule.name + ", with every later rule").toEqual(rule.bar);
      const alone = rule.change(poll());
      expect(bar(alone, { version: rule.changed ? another(alone) : null }), rule.name + ", alone").toEqual(rule.bar);
    });

    // A notice and a steward question that has not read its labels come after all of those.
    const rereading = { type: "settled", line: "Changed at the terminal: re-reading" };
    expect(bar(marked(sample(NOTICE), { rereading: true }))).toEqual(rereading);
    expect(bar(marked(sample(NOT_READY), { rereading: true }))).toEqual(rereading);
    expect(bar(marked(sample(NOT_READY), { needs_pane: PANE_LINE }))).toEqual({ type: "needsPane", reason: PANE_LINE });
    expect(bar(withheldForm(sample(NOT_READY)))).toEqual({ type: "loading" });
    expect(bar(sample(NOT_READY), { version: another(sample(NOT_READY)) })).toEqual({ type: "changed" });
  });

  it("outOfTheStreamTheBarResolvesOnTheReasonElseTheReceipt", () => {
    // hera's reason of his own answer names the option by its key, `Answered 2 \u00B7 9 s`; the bar names it by its label, as its row of Read does (`answerSaid`).
    expect([sample(ANSWERED).reason?.text, bar(sample(ANSWERED))]).toEqual(["Answered 2 \u00B7 9 s", { type: "resolved", line: "Answered: Changed tests only \u00B7 9 s" }]);
    const receiptOnly = poll({ stream: null, state: "held", answer: answer("held", "Answered 1 \u00B7 ares-pipeline \u00B7 Undo") });
    expect(bar(receiptOnly)).toEqual({ type: "resolved", line: "Answered 1 \u00B7 ares-pipeline \u00B7 Undo" });
    expect(bar(poll({ stream: null })), "neither a reason nor an answer").toEqual({ type: "resolved", line: "" });
    expect(bar(poll({ stream: null, answer: answer("held", null) }))).toEqual({ type: "resolved", line: "" });
  });

  // John's Auto-approve (C8.22): an item hera approved by herself closes under her own answer, `by` `policy`, with the
  // reason `Auto-approved <key> \u00B7 <HH:MM>`. Its screen, as a row of Read opens it, says in its bar what that row
  // says (the lead's word of 2026-12-04): the option by its label where the page holds it, by the row's own function
  // and with its fall-backs. And it offers nothing that cannot be done there: its bar is the line, with no answer, no
  // escape and no Undo, and Read's row offers Chat with its session and nothing else.
  it("anItemHeraApprovedSaysInItsBarWhatItsRowOfReadSaysAndOffersNoAnswerAndNoUndo", () => {
    const text = "Auto-approved 1 \u00B7 14:02", reason = { code: "answered", text, at: "2026-11-07T22:02:00.000Z" };
    const hers: Answer = { ...answer("recorded", null, "policy"), answer_id: null, device_id: null, path: null };
    const approved = (over: Partial<Item> = {}): Item => withOptions(poll({ stream: null, state: "answered", reason, answer: hers, ...over }),
      (option, place) => ({ ...option, label: ["Approve", "Reject"][place] ?? option.label }));
    const one = approved();
    expect(bar(one)).toEqual({ type: "resolved", line: "Auto-approved: Approve \u00B7 14:02" });
    expect(historyRow(one, T0, LA).reason, "the row of Read that opens this screen").toBe("Auto-approved: Approve \u00B7 14:02");
    // The screen draws it whatever version it showed before, and whatever the device's marks: an item out of the stream is resolved first.
    expect(bar(one, { version: another(one) })).toEqual(bar(one));
    // Where the page holds no label for what she took, her line as she sent it, in the bar as on the row: a Positron item withheld, an option with no label.
    for (const without of [withheldForm(approved({ positron: true })), withOptions(approved(), (option) => ({ ...option, label: null })), approved({ options: null })])
      expect([bar(without), historyRow(without, T0, LA).reason]).toEqual([{ type: "resolved", line: text }, text]);
    // His own answer of the same option, and a form's review the gateway submitted for him, read as hera sent them.
    expect(bar(approved({ answer: { ...hers, by: "app" } }))).toEqual({ type: "resolved", line: text });
    expect(bar(approved({ form: { step: 3, steps: 3, review: true, questions: null } }))).toEqual({ type: "resolved", line: text });
    // What Read's row offers on it beside: its Chat, where the item has one. No Mark unread, since he read nothing, and no Undo, since no hold of his
    // stands behind hera's answer and no decision of a steward's was made.
    for (const item of [one, escaping(one, { chat: escape(true, "router-chat") })]) {
      expect(historyActions(item).filter((action) => action.type !== "chat")).toEqual([]);
      expect(historyRow(item, T0, LA).actions.filter((action) => action.code !== "chat")).toEqual([]);
    }
  });

  // The lead's word of 2026-12-04: so it is for his own answer from the app, which hera closes under `Answered <key> \u00B7 <secs> s`. The bar of the screen a row
  // of Read opens names the option by its label, as that row does and by its function, and says her line as sent wherever the row does.
  it("anItemHeAnsweredSaysInItsBarWhatItsRowOfReadSays", () => {
    const text = "Answered 1 \u00B7 9 s", reason = { code: "answered", text, at: "2026-11-07T22:02:00.000Z" };
    const his: Answer = answer("recorded", null);
    const closed = (over: Partial<Item> = {}): Item => withOptions(poll({ stream: null, state: "answered", reason, answer: his, ...over }),
      (option, place) => ({ ...option, label: ["Cancel \u2014 discard this draft", "Continue chatting \u2014 keep refining"][place] ?? option.label }));
    const one = closed();
    expect([his.by, his.choice, his.text]).toEqual(["app", "1", null]);
    expect([bar(one), historyRow(one, T0, LA).reason]).toEqual([{ type: "resolved", line: "Answered: Cancel \u2014 discard this draft \u00B7 9 s" }, "Answered: Cancel \u2014 discard this draft \u00B7 9 s"]);
    // The other option, past 28 characters: cut at a word, her time after it.
    const two = closed({ answer: { ...his, choice: "2" }, reason: { ...reason, text: "Answered 2 \u00B7 31 s" } });
    expect([bar(two), historyRow(two, T0, LA).reason]).toEqual([{ type: "resolved", line: "Answered: Continue chatting \u2014 keep\u2026 \u00B7 31 s" }, "Answered: Continue chatting \u2014 keep\u2026 \u00B7 31 s"]);
    expect(bar(one, { version: another(one) })).toEqual(bar(one));
    // Her line as sent, in the bar as on the row: a Positron item withheld, an option with no label, no options; a line of another form; an answer in his own
    // words; and a form's review.
    const asSent: [Item, string][] = [[withheldForm(closed({ positron: true })), text], [withOptions(closed(), (option) => ({ ...option, label: null })), text], [closed({ options: null }), text],
      [closed({ reason: { ...reason, text: "Answered 1 from the iPhone" } }), "Answered 1 from the iPhone"],
      [closed({ reason: { ...reason, code: "answered_text", text: "Answered (text)" }, answer: { ...his, choice: null, text: "Neither of them" } }), "Answered (text)"],
      [closed({ answer: { ...his, text: "The first, and say why" } }), text], [closed({ form: { step: 3, steps: 3, review: true, questions: null } }), text]];
    for (const [item, line] of asSent) expect([bar(item), historyRow(item, T0, LA).reason], line).toEqual([{ type: "resolved", line }, line]);
  });

  it("aShownVersionChangesTheBarOnlyWhenItsDigestDiffers", () => {
    expect(panel(bar(poll(), { version: poll() })), "the version shown is the item's").not.toBeNull();
    expect(panel(bar(poll(), { version: null })), "nothing shown yet").not.toBeNull();
    expect(bar(poll(), { version: another(poll()) })).toEqual({ type: "changed" });
    expect(bar(sample(NOTICE), { version: another(sample(NOTICE)) })).toEqual({ type: "changed" });
    expect(bar(sample(NOTICE), { version: null })).toEqual({ type: "notice", chat: null });
    expect(bar(sample(POSITRON), { version: another(sample(POSITRON)) }), "a withheld item's digest is the gateway's too").toEqual({ type: "changed" });
    expect(bar(sample(POSITRON), { version: sample(POSITRON) })).toEqual({ type: "loading" });
  });

  // S6.8: a screen that shows a version the item has changed from keeps that
  // version's text still, the question and the default line John read, under
  // the bar of the item as it now stands, `Changed \u00B7 Show new version`,
  // or the line it resolved on once it left the stream. Before a version is
  // shown, and while the one shown has the item's served digest, the screen
  // is the item's own, a newer copy's context included.
  it("aScreenKeepsTheVersionJohnReadUnderTheBarOfTheItemAsItStands", () => {
    const read = poll();
    for (const version of [null, read]) {
      const own = shown(read, { version });
      expect(own.item).toEqual(read);
      expect(own.content).toEqual(screen(read, { version }));
      expect(own.bar).toEqual(own.content.bar);
      expect(panel(own.bar)).not.toBeNull();
    }
    // A newer copy with the same served digest, its context come, shows whole: nothing the digest covers changed.
    const whole = poll({ rev: 2, context: "Two files changed: (1) the schema, (2) the loader." });
    const newer = shown(whole, { version: read });
    expect(newer.item).toEqual(whole);
    expect(newer.content.context).toBe(whole.context);
    expect(panel(newer.bar)).not.toBeNull();

    // A version the item changed from stays, its text still, under `Changed \u00B7 Show new version`.
    const changed = poll({ rev: 3, ask: "Write the migration for both files?", display_digest: ZEROS });
    const frozen = shown(changed, { version: whole });
    expect(frozen.item).toEqual(whole);
    expect(frozen.content).toEqual(screen(whole));
    expect(frozen.bar).toEqual({ type: "changed" });
    expect(frozen.content.question).toBe("Write the migration for file (2) only, or both?");
    // Once John takes the new version, it shows with its answers.
    const taken = shown(changed, { version: changed });
    expect(taken.item).toEqual(changed);
    expect(taken.content.question).toBe("Write the migration for both files?");
    expect(panel(taken.bar)).not.toBeNull();

    // The bar is the item's as it stands: once it leaves the stream it resolves, over the text John read.
    const gone = poll({ rev: 4, stream: null, reason: { code: "answered_in_pane", text: "Answered in the pane: 2", at: "2026-11-07T22:19:30.000Z" },
      display_digest: ZEROS });
    const resolved = shown(gone, { version: whole });
    expect(resolved.item).toEqual(whole);
    expect(resolved.content).toEqual(screen(whole));
    expect(resolved.bar).toEqual({ type: "resolved", line: "Answered in the pane: 2" });

    // The device's marks and the type size reach the bar as the item's screen
    // takes them: a changed version first, but after the flow's sending mark.
    const sending = local({ sending: [POLL] }), queued = local({ queued: [POLL] });
    expect(shown(read, { version: read, local: sending }).bar).toEqual({ type: "settled", line: "Sending" });
    expect(shown(changed, { version: whole, local: sending }).bar).toEqual({ type: "settled", line: "Sending" });
    expect(shown(changed, { version: whole, local: queued }).bar).toEqual({ type: "changed" });
    expect(panel(shown(read, { version: null, size: "large" }).bar)?.style).toBe("fullWidth");
  });

  // The Swift's lines on a router card without its row id or its fingerprint
  // expect it to need the pane; the gateway has a document for each, so each
  // is answered here, and the item with no document is the one with no
  // options at all.
  it("whatTheDeviceCannotActOnNeedsThePaneOrWaitsForItsText", () => {
    const unknowns: [string, (of: Item) => Item][] = [
      ["kind", (of) => ({ ...of, kind: "survey" })],
      ["source", (of) => ({ ...of, source: "telegram" })],
      ["state", (of) => ({ ...of, state: "frozen" })],
      ["stream", (of) => ({ ...of, stream: "archived" })],
      ["risk level", (of) => atRisk(of, "extreme")],
      ["context format", (of) => ({ ...of, context_format: "rtf" })],
      ["chat route", (of) => ({ ...of, chat: chat("pigeon", "john") })],
      ["chat turn", (of) => ({ ...of, chat: chat("discussion", "nobody") })],
      ["answer by", (of) => ({ ...of, answer: answer("held", null, "robot") })],
      ["receipt state", (of) => ({ ...of, answer: answer("pending", null) })],
    ];
    const pane = { type: "needsPane", reason: "Answer at the terminal." };
    for (const [field, change] of unknowns) {
      expect(bar(change(poll())), "an unknown " + field).toEqual(pane);
      expect(bar(marked(change(poll()), { needs_pane: PANE_LINE })), "an unknown " + field + " comes before the gateway's mark").toEqual(pane);
    }

    expect(bar(withheldForm(marked(poll(), { needs_pane: PANE_LINE })))).toEqual({ type: "needsPane", reason: PANE_LINE });
    expect(bar(withheldForm(poll({ fingerprint: null })))).toEqual({ type: "loading" });
    const unrowed = poll();
    expect(panel(bar({ ...unrowed, native: { ...unrowed.native, router_id: null } })), "a card without its row id, as the gateway reads it").not.toBeNull();
    expect(panel(bar(poll({ fingerprint: null }))), "a card without its fingerprint, as the gateway reads it").not.toBeNull();
    expect(bar(poll({ options: null })), "an item with no document").toEqual(pane);
    expect(sample(READY).fingerprint).toBeNull();
    expect(panel(bar(sample(READY)))).not.toBeNull();
    expect(bar(sample(PROSE_PAGE))).toEqual({ type: "needsPane", reason: "Answer in the pane" });
  });

  it("settledLinesStandInForTheAnswers", () => {
    const uncertain = poll({ state: "uncertain", reason: { code: "uncertain", text: "Uncertain: check the session", at: "2026-11-07T22:19:40.000Z" },
      answer: answer("uncertain", "\u26A0 Unconfirmed: check the pane") });
    // An answer that settled uncertain or not applied, on an item a session asks, says besides that the bar offers that session's Terminal view and
    // Chat with the session under its line (`toSession`): the two things he can do about it. Until 2026-12-04 the bar was the one line.
    expect(bar(uncertain), "the reason before the receipt").toEqual({ type: "settled", line: "Uncertain: check the session", toSession: true });
    expect(bar(poll({ state: "uncertain", answer: answer("uncertain", "Uncertain: check the session") }))).toEqual({ type: "settled",
      line: "Uncertain: check the session", toSession: true });
    expect(bar(poll({ state: "uncertain" }))).toEqual({ type: "settled", line: "", toSession: true });

    const notApplied = "Default applied 17:00Z: hold; your 1 was not applied";
    expect(bar(poll({ state: "not_applied", reason: { code: "not_applied", text: notApplied, at: "2026-11-07T22:19:40.000Z" } }))).toEqual({ type: "settled",
      line: notApplied, toSession: true });
    expect(bar(poll({ state: "not_applied", answer: answer("not_applied", notApplied) }))).toEqual({ type: "settled", line: notApplied, toSession: true });
    // An item that no session asks has no session to look at or to chat with: the line alone, with no such word.
    const asked = poll({ state: "uncertain" });
    expect(bar({ ...asked, asker: { ...asked.asker, session_id: null } })).toStrictEqual({ type: "settled", line: "" });
    // Nor has any other settled line the two: an item read again, one whose write is on its way, and one that waits in the outbox.
    const sendingIt: LocalState = { ...NO_MARKS, sending: new Set([poll().id]) }, queuedIt: LocalState = { ...NO_MARKS, queued: new Set([poll().id]) };
    for (const settled of [bar(marked(poll(), { rereading: true })), bar(poll(), { local: sendingIt }), bar(poll(), { local: queuedIt })])
      expect(settled.type === "settled" && "toSession" in settled, JSON.stringify(settled)).toBe(false);

    expect(bar(marked(poll(), { rereading: true }))).toEqual({ type: "settled", line: L.changedInThePane });
    expect(L.changedInThePane).toBe("Changed at the terminal: re-reading");
    for (const state of ["open", "refused"]) expect(panel(bar(poll({ state }))), state + " in the stream is answered again").not.toBeNull();
  });

  // An item whose host hera cannot reach (C10.1 `hosts`; the audit of 2026-12-04): hera refuses every answer to it with
  // `{host} unreachable: answer when it is back.`, its row in the list offers Open alone, and its own screen drew its answers live all the same. The
  // bar now says hera's line in the answers' place and offers none. It keeps the bar the item offers once the host is back (`answers`), by which
  // the panel keeps the answers' room, so that their coming moves nothing.
  it("anItemOnAHostHeraCannotReachOffersNoAnswerUnderHerLineAndKeepsItsAnswersForTheirRoom", () => {
    expect(L.unreachableAnswerWhenBack("clio")).toBe("clio unreachable: answer when it is back.");
    const live = options(bar(poll()));
    const away = bar(poll(), { hostDown: true });
    expect(away).toEqual({ type: "unreachable", line: poll().asker.host + " unreachable: answer when it is back.", answers: live });
    expect([bar(poll(), { hostDown: false }), bar(poll())]).toEqual([live, live]);
    // Nothing of it answers: it has no option for a tap or a key, no line for an answer made offline, and its escapes are the kept bar's alone.
    expect([optionButtons(away, null), optionButtons(away, "1"), offlineLine(away, poll(), true), panel(away)]).toEqual([[], [], null, null]);
    // The panel is laid out by the answers it keeps room for: it offers its Context button where their bar would.
    const large = bar(poll(), { hostDown: true, size: "large" });
    expect([offersContext(away, false), offersContext(away, true), offersContext(large, false)]).toEqual([false, true, true]);
    // Over the screen's head, where the bar he saw is kept in its place, it is the line alone, and offers no Context of its own.
    expect(overTheHead(away)).toEqual({ type: "unreachable", line: poll().asker.host + " unreachable: answer when it is back.", answers: null });
    expect([offersContext(overTheHead(away), true), overTheHead(live) === live]).toEqual([false, true]);
    // A risky item's, a form's review's and one past four options: each keeps the bar it would offer, as it is.
    for (const of of [atRisk(poll(), "risky"), sample(YESNO), poll({ options: [...(poll().options ?? []), ...(poll().options ?? []).map((option) => ({ ...option, key: option.key + "x" }))] })]) {
      const down = bar(of, { hostDown: true });
      expect(down.type === "unreachable" && down.answers, of.id).toEqual(options(bar(of)));
    }
    // Every rule before the options stands whatever the host: what it says of the item is true of it, and none offers an answer hera would refuse for the host.
    const sendingIt: LocalState = { ...NO_MARKS, sending: new Set([poll().id]) }, queuedIt: LocalState = { ...NO_MARKS, queued: new Set([poll().id]) };
    const others: [string, Item, With][] = [
      ["a write on its way", poll(), { local: sendingIt }], ["out of the stream", poll({ stream: null }), {}], ["changed", poll(), { version: another(poll()) }],
      ["needs the terminal", marked(poll(), { needs_pane: PANE_LINE }), {}], ["withheld", withheldForm(poll()), {}], ["uncertain", poll({ state: "uncertain" }), {}],
      ["read again", marked(poll(), { rereading: true }), {}], ["a notice", sample(NOTICE), {}], ["a steward that is not ready", sample(NOT_READY), {}],
      ["in the outbox", poll(), { local: queuedIt }],
    ];
    for (const [name, of, w] of others) {
      expect(bar(of, { ...w, hostDown: true }), name).toEqual(bar(of, w));
      expect(bar(of, w).type, name).not.toBe("options");
    }
    // The screen that shows a version takes the word the same way.
    expect(shownScreen({ item: poll(), version: null, nowMs: T0, timeZone: LA, size: "standard", local: NO_MARKS, offline: true, hostDown: true }))
      .toMatchObject({ bar: { type: "unreachable" }, offlineLine: null });
  });

  // The audit of 2026-12-04, 18: a Positron item whose text has not come is `loading`, and where hera refused the last read of it the bar carries
  // her line for that. No other bar has it, whatever was refused.
  it("aWithheldItemsBarCarriesHerasLineWhereSheRefusedItsRead", () => {
    const withheld = withheldForm(poll()), line = "Too many requests: wait 30 s.";
    const barWith = (of: Item, refusedRead: string | null): AnswerBar => answerBar(of, null, "standard", NO_MARKS, null, false, refusedRead);
    expect(barWith(withheld, null)).toStrictEqual({ type: "loading" });
    expect(barWith(withheld, line)).toStrictEqual({ type: "loading", refused: line });
    expect(itemScreen({ item: withheld, shownVersion: null, nowMs: T0, timeZone: LA, size: "standard", local: NO_MARKS, refusedRead: line }).bar).toEqual({ type: "loading", refused: line });
    expect(shownScreen({ item: withheld, version: null, nowMs: T0, timeZone: LA, size: "standard", local: NO_MARKS, offline: false, refusedRead: line }).bar)
      .toEqual({ type: "loading", refused: line });
    for (const of of [poll(), marked(poll(), { needs_pane: PANE_LINE }), poll({ stream: null }), sample(NOTICE), poll({ state: "uncertain" })])
      expect(barWith(of, line), of.id).toEqual(barWith(of, null));
    // The rules before it stand: an item out of the stream and one that changed are said first.
    expect([barWith({ ...withheld, stream: null }, line).type, answerBar(withheld, another(withheld), "standard", NO_MARKS, null, false, line).type]).toEqual(["resolved", "changed"]);
  });

  it("aNoticeOffersNextAndChatWhereTheSessionCanTakeOne", () => {
    const table: [Escape | null, EscapeButton | null][] = [
      [null, null],
      [escape(true, "conductor"), escapeButton("Chat", true)],
      [escape(true, "discussion"), escapeButton("Chat", true)],
      [escape(true, "router-chat"), escapeButton("Chat", true)],
      [escape(false, "conductor", "Chat with this session at its terminal for now."), escapeButton("Chat", false)],
    ];
    for (const [given, expected] of table)
      expect(bar(escaping(sample(NOTICE), { chat: given })), JSON.stringify(given)).toEqual({ type: "notice", chat: expected });
    expect(screen(sample(NOTICE)).question).toBe("ledger-semantics: no meaningful pane progress for 30 min");
  });

  it("aStewardThatHasNotReadItsLabelsOffersMoreAndThePane", () => {
    const noReason = bar(withOptions(sample(NOT_READY), (one) => ({ ...one, disabled_reason: null })));
    if (noReason.type !== "stewardNotReady") throw new Error("not ready without a reason: " + noReason.type);
    expect(noReason.reason).toBe("Answer at the terminal.");
    expect(noReason.buttons.every((b) => !b.enabled)).toBe(true);
    expect(L.answerInThePane).toBe("Answer at the terminal.");

    expect(bar(escaping(sample(NOT_READY), { more: null }))).toEqual({ type: "stewardNotReady", reason: NOT_READY_LINE,
      buttons: [button("A", "pin", { enabled: false, reason: NOT_READY_LINE }), button("B", "follow unstable", { enabled: false, reason: NOT_READY_LINE })],
      more: null, style: "sideBySide" });

    // Six disabled letters: the bar keeps to four, as the options would.
    const letters = ["A", "B", "C", "D", "E", "F"].map((letter) => option(letter, "choice " + letter, { enabled: false, reason: NOT_READY_LINE }));
    const six = bar(sample(NOT_READY, { options: letters }));
    if (six.type !== "stewardNotReady") throw new Error("six not ready: " + six.type);
    expect([six.buttons.map((b) => b.key), six.style]).toEqual([["A", "B", "C", "D"], "stacked"]);
    const large = bar(sample(NOT_READY), { size: "large" });
    if (large.type !== "stewardNotReady") throw new Error("not ready at 200% text: " + large.type);
    expect(large.style, "from 200% text, the not-ready options are stacked at full width").toBe("fullWidth");

    // One enabled letter is enough to answer; a poll that is no steward's keeps its disabled options on the bar.
    const oneEnabled = withOptions(sample(NOT_READY), (one, place) => (place === 1 ? { ...one, enabled: true } : one));
    expect(panel(bar(oneEnabled))?.buttons.map((b) => b.enabled)).toEqual([false, true]);
    const routerDisabled = withOptions(poll(), (one) => ({ ...one, enabled: false }));
    expect(panel(bar(routerDisabled))?.buttons.map((b) => b.enabled)).toEqual([false, false, false]);
    // A steward question with no option at all is not one waiting on its labels.
    expect(panel(bar(sample(READY, { options: [] })))?.buttons).toEqual([]);
  });

  // The options

  it("pastFourOptionsTheBarShowsThreeThenTheRecommendedElseTheFourth", () => {
    const table: [number, number[], string[]][] = [
      [1, [], ["1"]],
      [3, [], ["1", "2", "3"]],
      [4, [4], ["1", "2", "3", "4"]],
      [5, [], ["1", "2", "3", "4"]],
      [5, [1], ["1", "2", "3", "4"]],
      [5, [3], ["1", "2", "3", "4"]],
      [5, [4], ["1", "2", "3", "4"]],
      [5, [5], ["1", "2", "3", "5"]],
      [9, [7], ["1", "2", "3", "7"]],
      [9, [2, 7], ["1", "2", "3", "4"]],
      [9, [6, 8], ["1", "2", "3", "6"]],
    ];
    for (const [n, recommended, keys] of table) {
      const shownBar = panel(bar(poll({ options: numbered(n, recommended) })));
      const what = n + " options, " + JSON.stringify(recommended) + " recommended";
      expect(shownBar?.buttons.map((b) => b.key), what).toEqual(keys);
      expect(shownBar?.buttons.map((b) => b.recommended), what + ": the star stays with its option").toEqual(keys.map((key) => recommended.includes(Number(key))));
      const sheet = n > 4 ? Array.from({ length: n }, (_, place) => String(place + 1)) : null;
      expect(shownBar?.moreSheet?.map((b) => b.key) ?? null, n + " options: the sheet lists all past four, else none").toEqual(sheet);
    }

    const described = withOptions(poll({ options: numbered(6) }), (one, place) => (place === 5 ? { ...one, description: "first\nsecond" } : one));
    expect(panel(bar(described))?.moreSheet?.[5]?.detail, "the sheet's buttons are the bar's").toBe("first");
    expect(screen(described).optionsBlock[5]?.detail).toBe("first\nsecond");
  });

  it("aRiskyOrProtectedYesNoPutsItsRefusingOptionFirst", () => {
    const table: [(string | null)[], string[]][] = [
      [["Yes", "No"], ["2", "1"]],
      [["Yes, once", "No, then chat"], ["2", "1"]],
      [["Submit answers", "Cancel"], ["2", "1"]],
      [["Confirm", "cancel"], ["2", "1"]],
      [["Yes", "NO"], ["2", "1"]],
      [["Yes", "No."], ["2", "1"]],
      [["Yes", "Yes, and don't ask again", "No, and tell Claude what to do differently"], ["3", "1", "2"]],
      [["No", "Yes"], ["1", "2"]],
      [["No", "Cancel"], ["1", "2"]],
      [["Yes", "Nope"], ["1", "2"]],
      [["Yes", "Not now"], ["1", "2"]],
      [["Yes", "Cancelled"], ["1", "2"]],
      [["Yes", "I said no"], ["1", "2"]],
      [["Yes", " No"], ["1", "2"]],
      [["Yes", null], ["1", "2"]],
    ];
    for (const [labels, keys] of table) {
      const given = labels.map((label, place) => option(String(place + 1), label));
      const producers = given.map((one) => one.key);
      const what = JSON.stringify(labels);
      for (const level of ["risky", "protected"])
        expect(panel(bar(atRisk(sample(YESNO, { options: given }), level)))?.buttons.map((b) => b.key), what + ", " + level).toEqual(keys);
      expect(panel(bar(atRisk(sample(YESNO, { options: given }), "routine")))?.buttons.map((b) => b.key), what + ", routine: the producer's order").toEqual(producers);
      expect(panel(bar(atRisk(poll({ options: given }), "risky")))?.buttons.map((b) => b.key), what + ", a risky poll").toEqual(producers);
    }
  });

  it("theLayoutFollowsTheButtonsAndTheTypeSize", () => {
    const table: [number, string][] = [[1, "stacked"], [2, "sideBySide"], [3, "stacked"], [4, "stacked"], [6, "stacked"]];
    for (const [n, style] of table) {
      const made = poll({ options: numbered(n) });
      expect(panel(bar(made))?.style, n + " options").toBe(style);
      expect(panel(bar(made, { size: "large" }))?.style, n + " options at 200% text").toBe("fullWidth");
    }
  });

  it("onlyARiskyOrProtectedItemIsArmed", () => {
    const table: [string, boolean][] = [["routine", false], ["risky", true], ["protected", true]];
    for (const [level, armed] of table) {
      expect(panel(bar(atRisk(poll(), level)))?.armed, "a " + level + " poll").toBe(armed);
      expect(panel(bar(atRisk(sample(YESNO), level)))?.armed, "a " + level + " yes/no").toBe(armed);
    }
  });

  // The escapes

  it("replyIsEnabledForAStewardsConditionOrTheRouterText", () => {
    const table: [Escape | null, EscapeButton | null][] = [
      [null, null],
      [escape(true, "steward-condition"), escapeButton("Reply (letter, condition)", true)],
      [escape(true, "steward-condition", "stale"), escapeButton("Reply (letter, condition)", true)],
      [escape(true, "router-text"), escapeButton("Reply", true)],
      // C8.19: a typed answer into a session's own question; and greyed where its box has no typed row.
      [escape(true, "native-text"), escapeButton("Reply", true)],
      [escape(false, null, "A typed answer: answer at the terminal"), escapeButton("Reply", false)],
      [escape(true, "discussion"), escapeButton("Reply", false)],
      [escape(true, null), escapeButton("Reply", false)],
      [escape(false, "steward-condition", NOT_READY_LINE), escapeButton("Reply (letter, condition)", false)],
      [escape(false, null), escapeButton("Reply", false)],
    ];
    for (const [given, expected] of table) {
      expect(panel(bar(escaping(poll(), { reply: given })))?.reply, JSON.stringify(given)).toEqual(expected);
      expect(panel(bar(escaping(sample(READY), { reply: given })))?.reply, "a steward's " + JSON.stringify(given)).toEqual(expected);
    }
    // A reply by the conductor, or by a way this build does not know, is a
    // value outside reply's list (C1.2), so the whole item needs the pane.
    for (const via of ["conductor", "telepathy"]) {
      const given = escape(true, via);
      expect(bar(escaping(poll(), { reply: given })), via).toEqual({ type: "needsPane", reason: "Answer at the terminal." });
      expect(bar(escaping(sample(READY), { reply: given })), "a steward's " + via).toEqual({ type: "needsPane", reason: "Answer at the terminal." });
    }
    // Where the item is answered: the line names the session and its host, as hera's does; a Positron item's session is not named, and hera's own
    // line on the item is shown as it is.
    expect([poll().asker.title, poll().asker.host]).toEqual(["ares-pipeline", "hera"]);
    expect(L.needsThePaneForNow(poll().asker.title, poll().asker.host)).toBe("Answer at the terminal: ares-pipeline on hera");
    const served = "Answer at the terminal: ares-pipeline on clio";
    expect([atTheTerminal(poll()), atTheTerminal({ ...poll(), positron: true }), atTheTerminal({ ...poll(), marks: { ...poll().marks, needs_pane: served } })]).toEqual([
      "Answer at the terminal: ares-pipeline on hera", "Answer at the terminal: the session on hera", served]);
  });

  // John's word of 2026-11-30, from the live page: on an item whose Reply is live for a typed answer (C8.19), hera's
  // reason for the greyed Chat, `A typed answer: answer at the terminal`, stood under the Reply and Chat buttons and
  // read as if typing were off. Where a typed answer's Reply is live, a Chat that hera disables is left out of the
  // bar: the one live control stands alone. A Chat that is enabled stays, and where Reply is greyed too the two
  // stand greyed.
  it("aLiveTypedReplyStandsWithoutAGreyedChat", () => {
    const typedAnswer = "A typed answer: answer at the terminal";
    const live = panel(bar(escaping(poll(), { reply: escape(true, "native-text"), chat: escape(false, null, typedAnswer) })));
    expect([live?.reply, live?.chat]).toEqual([escapeButton("Reply", true), null]);
    const both = panel(bar(escaping(poll(), { reply: escape(false, null, typedAnswer), chat: escape(false, null, typedAnswer) })));
    expect([both?.reply, both?.chat]).toEqual([escapeButton("Reply", false), escapeButton("Chat", false)]);
    const chatToo = panel(bar(escaping(poll(), { reply: escape(true, "native-text"), chat: escape(true, "router-chat") })));
    expect([chatToo?.reply?.enabled, chatToo?.chat?.enabled]).toEqual([true, true]);
    // The router's Reply beside a greyed Chat is as it was.
    const router = panel(bar(escaping(poll(), { reply: escape(true, "router-text"), chat: escape(false, null, "Needs the pane for now") })));
    expect([router?.reply?.enabled, router?.chat]).toEqual([true, escapeButton("Chat", false)]);
  });

  // J189, CC-166 (John, 2026-12-08: "it's visible in the Inbox but I can't actually answer"): a question that only his
  // words answer, no option and a Reply that hera types, has an options bar that says so, `words`: the item's own
  // screen then draws the field of his answer where the options would stand, and no empty box with a Reply under it.
  // The bar is otherwise what it was: no button, the live Reply, no Chat. No line is said of an answer made offline,
  // since a Reply waits in no outbox. A host out of reach keeps that bar for its room, the field's. An item with
  // options and a typed row, one whose Reply hera disables, and one whose Reply goes by the router have no such bar.
  it("aQuestionThatOnlyHisWordsAnswerHasABarThatSaysSo", () => {
    const typedAnswer = "A typed answer: answer at the terminal";
    const words = escaping(poll({ options: [] }), { reply: escape(true, "native-text"), chat: escape(false, null, typedAnswer) });
    const drawn = options(bar(words));
    expect([drawn.words, drawn.buttons, drawn.moreSheet, drawn.reply, drawn.chat, drawn.more]).toEqual([true, [], null, escapeButton("Reply", true), null, null]);
    expect([takesField(drawn), offlineLine(drawn, words, true), offlineLine(drawn, words, false)]).toEqual([true, null, null]);
    // Out of reach: hera's line, with the bar kept for its room.
    const away = bar(words, { hostDown: true });
    expect([away.type, takesField(away), takesField(overTheHead(away))]).toEqual(["unreachable", true, false]);
    // Every option disabled and the Reply on, the box at its typed answer's editor (CC-168): the bar says it too, with the options as they are, none to press.
    const editor = withOptions(words.options!.length === 0 ? escaping(poll(), { reply: escape(true, "native-text"), chat: escape(false, null, typedAnswer) }) : words,
      (option) => ({ ...option, enabled: false, disabled_reason: "The box is at its typed answer: reply in words" }));
    expect([options(bar(editor)).words, takesField(bar(editor)), options(bar(editor)).buttons.map((button) => button.enabled), optionButtons(bar(editor), null).some((button) => button.enabled)])
      .toEqual([true, true, [false, false, false], false]);
    // Their one reason is said once: where every option is disabled for the same line. Not where one is enabled, one has no reason, or two differ.
    const off = options(bar(editor)).buttons;
    expect([oneReason(off), oneReason([]), oneReason(options(bar(poll())).buttons), oneReason([off[0]!, { ...off[1]!, disabledReason: "Answer at the terminal" }]),
      oneReason([{ ...off[0]!, disabledReason: null }, off[1]!]), oneReason([off[0]!, { ...off[1]!, enabled: true }])])
      .toEqual(["The box is at its typed answer: reply in words", null, null, null, null, null]);
    // No other bar says it.
    const none: [string, Item][] = [
      ["options and a typed row", escaping(poll(), { reply: escape(true, "native-text"), chat: escape(false, null, typedAnswer) })],
      ["the question hera cannot type into", marked(escaping(poll({ options: [] }), { reply: escape(false, null, typedAnswer), chat: escape(false, null, typedAnswer) }), { needs_pane: typedAnswer })],
      ["no option and the router's Reply", escaping(poll({ options: [] }), { reply: escape(true, "router-text") })],
      ["no option and no Reply", escaping(poll({ options: [] }), { reply: null })],
      ["being read again", marked(words, { rereading: true })],
    ];
    for (const [name, of] of none) {
      const its = bar(of);
      expect([panel(its)?.words, takesField(its), takesField(bar(of, { hostDown: true }))], name).toEqual([undefined, false, false]);
    }
    // An answer of his on its way: the bar is its line, and has no field.
    expect(takesField(bar(words, { local: local({ sending: [words.id] }) }))).toBe(false);
    expect(takesField(bar(words, { local: local({ queued: [words.id] }) }))).toBe(false);
    // The plain poll's bar has no such key at all: every bar drawn before this is as it was.
    expect("words" in options(bar(poll()))).toBe(false);
  });

  // J237, CC-196 (John, 2026-12-17: "Yes, send the label as text"): where the box stands at its empty editor hera types
  // the label of the option he taps, and says so of the item. Its bar is the options' own, every button as it answers
  // at the list and the Reply under them, with the one flag by which it says what a tap does; and it is no bar of a
  // question that only his words answer, which it was while hera took no such tap.
  it("aBoxAtItsEmptyEditorKeepsItsOptionsAndItsBarSaysThatATapIsTyped", () => {
    const typedAnswer = "A typed answer: answer at the terminal", open = "The box is at its typed answer: reply in words";
    const atList = escaping(poll(), { reply: escape(true, "native-text"), chat: escape(false, null, typedAnswer) });
    const atEditor: Item = { ...atList, options_via: "native-text" };
    const drawn = options(bar(atEditor));
    expect([drawn.typedTaps, drawn.words, takesField(drawn), drawn.buttons.map((button) => button.enabled), drawn.reply]).toEqual(
      [true, undefined, false, [true, true, true], escapeButton("Reply", true)]);
    // But for the flag it is the bar of the box at its list: nothing of it moves when the box goes to its editor under him.
    expect({ ...drawn, typedTaps: undefined }).toEqual({ ...options(bar(atList)), typedTaps: undefined });
    expect("typedTaps" in options(bar(atList))).toBe(false);
    // An option whose label she does not type keeps her reason, and the others are tapped as before.
    const one = withOptions(atEditor, (option) => option.key === "2" ? { ...option, enabled: false, disabled_reason: open } : option);
    expect([options(bar(one)).typedTaps, options(bar(one)).buttons.map((button) => button.disabledReason)]).toEqual([true, [null, open, null]]);
    // With none that she types it is the question that only his words answer (CC-168), and says nothing of a tap.
    const none = withOptions(atEditor, (option) => ({ ...option, enabled: false, disabled_reason: open }));
    expect([options(bar(none)).typedTaps, options(bar(none)).words]).toEqual([undefined, true]);
    // A way of carrying a tap that this build does not know is an item it does not understand.
    expect(bar({ ...atEditor, options_via: "telepathy" })).toEqual({ type: "needsPane", reason: "Answer at the terminal." });
    // Out of reach, the bar kept for its room is the same one; and an answer on its way is its line.
    const away = bar(atEditor, { hostDown: true });
    expect([away.type, away.type === "unreachable" && away.answers?.typedTaps]).toEqual(["unreachable", true]);
    expect(bar(atEditor, { local: local({ sending: [atEditor.id] }) }).type).toBe("settled");
  });

  it("chatIsEnabledWhereTheAppCarriesIt", () => {
    const table: [Escape | null, EscapeButton | null][] = [
      [null, null],
      [escape(true, "conductor"), escapeButton("Chat", true)],
      [escape(true, "discussion"), escapeButton("Chat", true)],
      [escape(true, "router-chat"), escapeButton("Chat", true)],
      [escape(true, "no-then-chat"), escapeButton("Chat (No, then chat)", true)],
      [escape(false, "no-then-chat", PANE_FOR_NOW), escapeButton("Chat (No, then chat)", false)],
      [escape(true, null), escapeButton("Chat", false)],
      [escape(false, "conductor"), escapeButton("Chat", false)],
    ];
    for (const [given, expected] of table)
      expect(panel(bar(escaping(sample(YESNO), { chat: given })))?.chat, JSON.stringify(given)).toEqual(expected);
    // A chat by a steward's condition, or by a way this build does not know,
    // is a value outside chat's list (C1.2), so the whole item needs the pane.
    for (const via of ["steward-condition", "smoke-signal"])
      expect(bar(escaping(sample(YESNO), { chat: escape(true, via) })), via).toEqual({ type: "needsPane", reason: "Answer at the terminal." });
  });

  it("moreIsAStewardQuestionsAndGoesByTheConductor", () => {
    const table: [Escape | null, EscapeButton | null][] = [
      [null, null],
      [escape(true, "conductor"), escapeButton("More", true)],
      [escape(true, null), escapeButton("More", false)],
      [escape(false, "conductor", NOT_READY_LINE), escapeButton("More", false)],
    ];
    for (const [given, expected] of table)
      expect(panel(bar(escaping(sample(READY), { more: given })))?.more, JSON.stringify(given)).toEqual(expected);
    // More by a discussion, or by a way this build does not know, is a value
    // outside more's list (C1.2), so the whole item needs the pane.
    for (const via of ["discussion", "relay"])
      expect(bar(escaping(sample(READY), { more: escape(true, via) })), via).toEqual({ type: "needsPane", reason: "Answer at the terminal." });
    const notSteward = escaping(poll(), { more: escape(true, "conductor") });
    expect(panel(bar(notSteward)), "the poll still offers its options").not.toBeNull();
    expect(panel(bar(notSteward))?.more, "More is a steward question's alone").toBeNull();
  });

  // Each escape's `via` is read against that escape's own list (C1.2), the
  // drop's too, which the bar does not show. One outside it, a listed value on
  // another escape or a value this build does not know, is a value the
  // contracts do not list for it, so the item needs the pane, enabled or not.
  // A `via` that is null is no value, and leaves the item answerable.
  it("anEscapeByAViaOutsideItsListNeedsThePane", () => {
    // A newer gateway's way of carrying a chat.
    const routerForm = escaping(sample(YESNO), { chat: escape(true, "router-form") });
    expect(hasUnknownValues(routerForm)).toBe(true);
    expect(bar(routerForm)).toEqual({ type: "needsPane", reason: "Answer at the terminal." });
    const vias = ["router-text", "discussion", "steward-condition", "router-chat", "conductor", "no-then-chat", "router-form"];
    const escapes: [keyof Escapes, string[]][] = [
      ["reply", ["router-text", "discussion", "steward-condition"]],
      ["chat", ["router-chat", "discussion", "conductor", "no-then-chat"]],
      ["more", ["conductor"]],
      ["drop", ["conductor"]],
    ];
    // The steward question's own escapes are all listed: reply by its condition, the others by the conductor.
    expect(hasUnknownValues(sample(READY))).toBe(false);
    expect(sample(READY).escapes.drop?.via).toBe("conductor");
    for (const [name, listed] of escapes) {
      for (const via of vias)
        for (const enabled of [true, false])
          expect(hasUnknownValues(escaping(sample(READY), { [name]: escape(enabled, via) })), name + " via " + via + ", " + enabled).toBe(!listed.includes(via));
      expect(hasUnknownValues(escaping(sample(READY), { [name]: escape(true, null) })), name + " via null").toBe(false);
    }
  });

  // An answer on its way

  // The device's own marks stand in place of the answers of an item that
  // would otherwise offer them: an item in `sending` reads the line the flow
  // carries for it, or, with none, `Sending {key}` with the key of the app's
  // answer the item names while that answer is on its way (C11.2), and
  // `Sending` while it names none; an item in `queued` reads `Queued: sends
  // when hera answers`, or its review line once its answer waits for review;
  // one in both is on its way. An item the flow has a write on its way to
  // reads where it is before every other rule, so that an item hera holds out
  // of the stream reads `Sending 1`, never its receipt's Undo with no
  // control. A queued item that left the stream is still resolved, one that
  // changed on screen still changed, and the queued mark does not hide a bar
  // that offers no answer.
  it("anItemOnItsWayShowsWhereItIsInPlaceOfItsAnswers", () => {
    const queuedLine = { type: "settled", line: "Queued: sends when hera answers" };
    const sendingLine = { type: "settled", line: "Sending" };
    expect(bar(poll(), { local: local({ queued: [POLL] }) })).toEqual(queuedLine);
    expect(bar(poll(), { local: local({ sending: [POLL] }) })).toEqual(sendingLine);
    expect(bar(poll(), { local: local({ sending: [POLL], queued: [POLL] }) })).toEqual(sendingLine);
    expect(bar(poll(), { local: local({ sending: [YESNO], queued: [READY] }) })).toEqual(bar(poll()));
    expect(bar(sample(READY), { local: local({ queued: [READY] }) })).toEqual(queuedLine);
    expect(itemScreen({ item: poll(), shownVersion: null, nowMs: T0, timeZone: LA, size: "standard", local: local({}) })).toEqual(screen(poll()));
    // A sync that shows the app's answer held, or on its way to the owner, has
    // taken the item out of the stream: while the flow has it on its way, it
    // reads `Sending {key}`, the key the flow carries first, else the
    // answer's; once the flow settles it, it is resolved, on the receipt's
    // line.
    const held = poll({ stream: null, state: "held", answer: answer("held", "Answered 1 \u00B7 ares-pipeline \u00B7 Undo") });
    expect(bar(held, { local: local({ sending: [POLL] }) })).toEqual({ type: "settled", line: "Sending 1" });
    expect(bar(held, { local: local({ sending: [POLL], lines: [[POLL, "Sending 3"]] }) })).toEqual({ type: "settled", line: "Sending 3" });
    expect(bar(held)).toEqual({ type: "resolved", line: "Answered 1 \u00B7 ares-pipeline \u00B7 Undo" });
    const onItsWay = poll({ stream: null, state: "sending", answer: answer("sending", "Sending 1") });
    expect(bar(onItsWay, { local: local({ sending: [POLL] }) })).toEqual({ type: "settled", line: "Sending 1" });
    // A held item with no answer, as a notice hera holds for a Mark read,
    // reads the write's own line while the flow has it on its way, never
    // resolved on an empty line.
    const notice = sample(NOTICE, { stream: null, state: "held", reason: null });
    expect(bar(notice, { local: local({ sending: [NOTICE], lines: [[NOTICE, "Marked read \u00B7 director"]] }) })).toEqual({ type: "settled",
      line: "Marked read \u00B7 director" });
    expect(bar(notice, { local: local({ sending: [NOTICE] }) })).toEqual(sendingLine);
    // A queued item that left the stream meanwhile, answered in the pane, keeps Next as the primary button.
    const gone = poll({ stream: null, reason: { code: "answered_in_pane", text: "Answered in the pane: 2", at: "2026-11-07T22:19:30.000Z" } });
    expect(bar(gone, { local: local({ queued: [POLL] }) })).toEqual({ type: "resolved", line: "Answered in the pane: 2" });
    expect(bar(gone, { local: local({ sending: [POLL], queued: [POLL] }) })).toEqual(sendingLine);
    // An answer that waits for review reads its review line, and the item stays unanswerable.
    expect(bar(poll(), { local: local({ queued: [POLL], review: [[POLL, "Answer 1, given 14:02 offline"]] }) })).toEqual({ type: "settled",
      line: "Answer 1, given 14:02 offline" });
    // An answer that has settled, or one not the app's, names no key: here a
    // question refused while it stays in the stream and answered again, and
    // an answer from Home Assistant.
    const refused = poll({ state: "refused", answer: answer("refused", "Not sent") });
    expect(bar(refused, { local: local({ sending: [POLL] }) })).toEqual(sendingLine);
    expect(bar(poll({ answer: answer("accepted", null, "ha") }), { local: local({ sending: [POLL] }) })).toEqual(sendingLine);
    // A bar that offers no answer stands under the queued mark: changed on
    // screen, in need of the pane. Under the sending mark every bar reads
    // where the write is: changed on screen, settled uncertain, being
    // re-read, a notice being marked read, and a steward that has not read
    // the app's label.
    expect(bar(poll(), { version: another(poll()), local: local({ queued: [POLL] }) })).toEqual({ type: "changed" });
    expect(bar(poll(), { version: another(poll()), local: local({ sending: [POLL] }) })).toEqual(sendingLine);
    expect(bar(sample(PERMISSION), { local: local({ queued: [PERMISSION] }) })).toEqual({ type: "needsPane", reason: PANE_LINE });
    const uncertain = poll({ state: "uncertain", answer: answer("uncertain", "Uncertain: check the session") });
    expect(bar(uncertain, { local: local({ sending: [POLL] }) })).toEqual(sendingLine);
    expect(bar(marked(poll(), { rereading: true }), { local: local({ sending: [POLL] }) })).toEqual(sendingLine);
    expect(bar(sample(NOTICE), { local: local({ sending: [NOTICE], lines: [[NOTICE, "Marked read \u00B7 director"]] }) })).toEqual({ type: "settled",
      line: "Marked read \u00B7 director" });
    expect(bar(sample(NOT_READY), { local: local({ sending: [NOT_READY] }) })).toEqual(sendingLine);
    expect([L.sending("A"), L.sending(null)]).toEqual(["Sending A", "Sending"]);
    expect(L.sendingOffline("A", "14:02")).toBe("Sending A, given 14:02 offline");
  });

  // While hera cannot be reached, the line above the options says what an
  // answer will do: C11.7's line for one that may wait in the outbox, routine
  // and not a Positron item's, and C11.1's `risky_outbox` line for any other.
  // No line shows while hera is heard, or on a bar that offers no options. The
  // Swift's connection that is live and its connection not known are both
  // `offline: false` here.
  it("theBarSaysWhatAnAnswerDoesWhileHeraCannotBeReached", () => {
    const line = (of: Item, offline: boolean, marks: LocalState = NO_MARKS): string | null => shown(of, { offline, local: marks }).offlineLine;
    expect(line(poll(), true)).toBe("Offline: sends within 10 min of reconnecting");
    expect(L.offlineSends).toBe(line(poll(), true));
    expect(line(sample(READY), true)).toBe(L.offlineSends);
    expect(line(sample(YESNO), true)).toBe("Offline: answer it when hera is reachable.");
    expect(line(poll({ positron: true }), true)).toBe(L.riskyOutbox);
    expect(line(poll(), false)).toBeNull();
    expect([line(sample(NOTICE), true), line(sample(PERMISSION), true)]).toEqual([null, null]);
    expect(line(poll(), true, local({ sending: [POLL] })), "an answer on its way offers no options").toBeNull();
  });

  // Text kept as sent

  it("theBarCutsADescriptionAtItsFirstLineBreakOfAnyKind", () => {
    const table: [string, string][] = [
      ["one line", "one line"],
      ["a\nb", "a"],
      ["a\r\nb", "a"],
      ["a\rb", "a"],
      ["a\u000Bb", "a"],
      ["a\u000Cb", "a"],
      ["a\u0085b", "a"],
      ["a\u2028b", "a"],
      ["a\u2029b", "a"],
      ["a  \n  b", "a  "],
      ["\nb", ""],
      ["", ""],
      ["tab\tstays\nx", "tab\tstays"],
      ["e\u0301 \u{1D538}\nz", "e\u0301 \u{1D538}"],
    ];
    for (const [description, firstLine] of table) {
      const shownScreen = screen(withOptions(poll(), (one, place) => (place === 0 ? { ...one, description } : one)));
      expect(panel(shownScreen.bar)?.buttons[0]?.detail, JSON.stringify(description)).toBe(firstLine);
      expect(shownScreen.optionsBlock[0]?.detail, JSON.stringify(description) + ", whole").toBe(description);
    }
    expect(panel(bar(sample(YESNO)))?.buttons.map((b) => b.detail)).toEqual([null, null]);
  });

  // The Swift reads the item back from its store's encoding; the item here is
  // read back from the wire's own JSON, as in panelKeepsTextVerbatim.
  it("theQuestionLabelsAndReasonsKeepTheirBytes", () => {
    const decomposed = "Cafe\u0301: ship *v2*?";
    const label = "e\u0301 \u{1D538} `x`";
    const reason = "Ne\u0301eds the pane";
    const made = poll({ ask: decomposed, options: [option("1", label, { description: "d\u0301" }), option("2", "Two", { enabled: false, reason })] });
    const shownScreen = screen(decodeItem(parseJson(JSON.stringify(made))));
    expect(shownScreen.question).toBe(decomposed);
    expect(shownScreen.question).not.toBe("Caf\u00E9: ship *v2*?");
    const buttons = panel(shownScreen.bar)?.buttons;
    expect([buttons?.[0]?.label, buttons?.[0]?.detail]).toEqual([label, "d\u0301"]);
    expect(buttons?.[1]?.disabledReason).toBe(reason);
    expect(shownScreen.optionsBlock[1]?.disabledReason).toBe(reason);
  });

  // The lines the item screen composes itself, as the screen shows them.
  it("theScreensOwnLinesReadAsTheyAreGiven", () => {
    expect(L.changedShowNewVersion).toBe("Changed \u00B7 Show new version");
    expect(L.confirmDrop("nix-4")).toBe("Confirm: drop nix-4.");
    expect(L.commandClipped).toBe("command clipped");
    expect(L.answerInThePaneHeading).toBe("Answer at the terminal");
  });

  // A chat's pinned panel, collapsed while John writes, keeps a screen's
  // command whole whenever it has one, and the question whole for a bar that
  // arms, a risky or protected item's; a routine poll keeps its question's
  // line alone.
  it("aCollapsedPanelKeepsTheCommandAndAnArmedQuestion", () => {
    const riskyScreen = screen(sample(YESNO));
    expect(options(riskyScreen.bar).armed, "the fixture's risky yes/no arms its bar").toBe(true);
    expect(collapsedPanel(riskyScreen, riskyScreen.bar)).toEqual({ command: riskyScreen.command, wholeQuestion: true });
    const command = { text: "rm -rf build/ && make install", warning: "Deletes build/", clipped: true };
    const dialogScreen = screen(sample(YESNO, { command }));
    expect(dialogScreen.command).not.toBeNull();
    expect(collapsedPanel(dialogScreen, dialogScreen.bar).command).toEqual(dialogScreen.command);
    // Whole: its text, its warning and its clipped mark, as the item has them.
    expect(collapsedPanel(dialogScreen, dialogScreen.bar)).toEqual({ command, wholeQuestion: true });
    const routine = screen(poll());
    expect(collapsedPanel(routine, routine.bar)).toEqual({ command: null, wholeQuestion: false });
    // A routine item whose screen has a command keeps it, though its bar does not arm.
    const commanded = screen(poll({ command: { text: "make test", warning: null, clipped: false } }));
    expect(collapsedPanel(commanded, commanded.bar)).toEqual({ command: commanded.command, wholeQuestion: false });
    expect(commanded.command).toEqual({ text: "make test", warning: null, clipped: false });
    // The bar the panel shows decides the question: a version John took on a changed item reads its own bar.
    expect(collapsedPanel(riskyScreen, { type: "changed" }).wholeQuestion).toBe(false);
  });

  // The Context button is offered from 200% text up, and also whenever the
  // window is short, as a phone's in landscape, on an options bar alone.
  it("theContextButtonIsOfferedAtAX3AndInAShortWindow", () => {
    const standard = bar(poll()), large = bar(poll(), { size: "large" });
    expect([offersContext(standard, false), offersContext(standard, true)]).toEqual([false, true]);
    expect([offersContext(large, false), offersContext(large, true)]).toEqual([true, true]);
    const others: AnswerBar[] = [{ type: "needsPane", reason: PANE_LINE }, { type: "changed" }, { type: "loading" }, { type: "notice", chat: null }];
    for (const other of others) expect(offersContext(other, true), other.type).toBe(false);
  });
});

describe("EscapeActionContractTests.swift", () => {
  it("theBarEnablesTheReplyTheAppCarries", () => {
    const reply = (of: Item): EscapeButton | null => panel(bar(of))?.reply ?? null;
    const card = from(DIALOG, POLL);
    expect(reply(card)).toEqual(escapeButton("Reply", true));
    expect(reply(escaping(card, { reply: escape(true, "discussion") }))).toEqual(escapeButton("Reply", false));
    expect(reply(escaping(card, { reply: escape(false, "router-text", "x") }))).toEqual(escapeButton("Reply", false));
    const dialog = from(DIALOG, "qna:4e7a1c9b0d2f");
    expect(panel(bar(dialog)), "the dialog offers its options").not.toBeNull();
    expect(reply(dialog)).toBeNull();
  });
});

const DECLARED_POLL = "ask:3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a14", DECLARED_ROUTINE = "ask:7a1c5e9d-2b4f-4c6a-8d0e-1f3a5b7c9d2e";
const DECLARED_MENU = "qna:5d6e7f8a9b0c", HELD_PAGE = "page:95b451e65285445e2e6fbec520065016";

// The item `id` of declared-basic, with the keys of `overrides` in place of its own.
function declared(id: string, overrides: Partial<Item> = {}): Item {
  return from(DECLARED, id, overrides);
}

describe("DeclaredPollContractTests.swift", () => {
  // The bar of two options that the declared poll's screen shows while it is open.
  const pollsBar: AnswerBar = { type: "options",
    buttons: [button("A", "Push now", { detail: "CI starts", recommended: true }), button("B", "Hold", { detail: "nothing changes" })],
    moreSheet: null, reply: null, chat: escapeButton("Chat", true), more: null, style: "sideBySide", armed: true };

  it("theHeaderOfADeclaredPollIsAProseCards", () => {
    const h = headerLines(declared(DECLARED_POLL), T0, LA);
    expect(h.first).toBe("POLL ! \u00B7 ares-pipeline \u00B7 hera \u00B7 11m \u00B7 a-3f2b8c");
    expect(h.status).toBe("Waiting at a prompt for 11 min \u00B7 Claude \u00B7 my-sessions");
    const r = headerLines(declared(DECLARED_ROUTINE), T0, LA);
    expect([r.first, r.status]).toEqual(["POLL \u00B7 ledger-export \u00B7 hera \u00B7 5m \u00B7 a-7a1c5e", "Waiting at a prompt for 5 min \u00B7 Codex \u00B7 my-sessions"]);
    const base = declared(DECLARED_POLL);
    const bare = { ...base, asker: { ...base.asker, tool: null, group: null } };
    expect(headerLines(bare, T0, LA).status).toBe("Waiting at a prompt for 11 min");
    // C1.6: the withheld form of the poll made Positron's.
    const withheld = withheldForm({ ...base, positron: true, asker: { ...base.asker, group: "Positron" } });
    const w = headerLines(withheld, T0, LA);
    expect(w.first).toBe("POLL ! \u00B7 Positron item \u00B7 hera \u00B7 11m \u00B7 a-3f2b8c");
    expect(w.status).toBe("Waiting at a prompt for 11 min \u00B7 Claude \u00B7 Positron");
    // The default is withheld.
    expect(shown(withheld).content.defaultLine).toBe("Deadline 16:08 \u00B7 in 1 h 48 min");
    expect(shown(withheld).bar).toEqual({ type: "loading" });
  });

  // pi-warden's two items are a session's own call's, whose source is `menu`, and neither waits at a menu: the header says whose question each
  // is, by the rule that its risk stands on and by nothing of its words (the lead's word of 2026-12-04). Withheld, the rule is not there, and
  // the line is its source's.
  it("theHeaderOfPiWardensTwoItemsSaysWhoseTheyAreAndNotAMenu", () => {
    const base = declared(DECLARED_POLL);
    const own = (rule: string | null): Item => ({ ...base, source: "menu", asker: { ...base.asker, tool: "pi", group: "dev-fleet" }, risk: { level: "protected", rule, context_word: null } });
    expect([headerLines(own("warden-hold"), T0, LA).status, headerLines(own("warden-confirm"), T0, LA).status, headerLines(own("vocab:git push"), T0, LA).status]).toEqual([
      "Held by pi-warden for 11 min \u00B7 Pi \u00B7 dev-fleet", "Asked by pi-warden for 11 min \u00B7 Pi \u00B7 dev-fleet", "Waiting at a menu for 11 min \u00B7 Pi \u00B7 dev-fleet"]);
    const bare = own("warden-hold");
    expect(headerLines({ ...bare, asker: { ...bare.asker, tool: null, group: null } }, T0, LA).status).toBe("Held by pi-warden for 11 min");
    expect(headerLines(withheldForm({ ...own("warden-hold"), positron: true }), T0, LA).status).toBe("Waiting at a menu for 11 min \u00B7 Pi \u00B7 dev-fleet");
    // A source that waits at no dialog says nothing of pi-warden, whatever its rule.
    expect(headerLines({ ...own("warden-hold"), source: "pane" }, T0, LA).status).toBe("");
  });

  // The Swift's four lines on `KeyMap.option` are the key map's, which is not
  // built yet; they are owed under this name where it is.
  it("itIsDrawnAsAnyPollWithLetters", async () => {
    const card = declared(DECLARED_POLL), s = shown(card);
    expect(s.content.question).toBe("Push the ingest fix to origin/main now?");
    expect(s.content.defaultLine).toBe("Default by 16:08: Hold \u00B7 in 1 h 48 min");
    expect(s.bar).toEqual(pollsBar);
    expect([chatAction(card), replyAction(card)]).toEqual(["openChat", "none"]);
    const row = presentRow(card, NO_MARKS, T0, LA);
    expect([row.kindLabel, row.bang, row.marks]).toEqual(["POLL", true, [{ kind: "deadline", when: "16:08" }]]);
    expect(row.accessibilityLabel).toBe("Poll, blocking, protected, ares-pipeline, on hera, 11 minutes ago. Push the ingest fix to origin/main now?. \u23F2 16:08");
    expect(shown(declared(DECLARED_ROUTINE)).content.defaultLine).toBe("No deadline. The session waits.");
    const alone = declared(DECLARED_ROUTINE, { deadline: "2026-11-07T23:00:00.000Z" });
    expect(shown(alone).content.defaultLine).toBe("Deadline 15:00 \u00B7 in 39 min");
    // C5.1: the digest moves with a label, and with nothing else a declaration states.
    const relabelled = withOptions(card, (one, place) => (place === 0 ? { ...one, label: "Push" } : one));
    expect(await digestOfItem(relabelled)).not.toBe(card.display_digest);
    const restated = { ...withOptions(card, (one, place) => (place === 0 ? { ...one, description: "x", recommended: false } : one)), deadline: null,
      default: null };
    expect(await digestOfItem(restated)).toBe(card.display_digest);
  });

  // The Swift's lines on the flow, an answer held at the deadline and one
  // refused once the session acted, are the answer flow's; the item the
  // session acted on is built here as hera serves it then (C1.5), where the
  // Swift takes it from its fake gateway.
  it("aDeadlinePassedLeavesTheAnswersUntilTheSessionActs", () => {
    const then = parseWireTime("2026-11-08T00:08:05.412Z");
    if (then === null) throw new Error("the deadline is no time");
    // At the deadline itself.
    expect(shown(declared(DECLARED_POLL), { nowMs: then }).content.defaultLine).toBe("Default by 16:08: Hold \u00B7 due now");
    expect(shown(declared(DECLARED_POLL), { nowMs: then }).bar).toEqual(pollsBar);
    // The session acted.
    const read = declared(DECLARED_POLL);
    const acted = declared(DECLARED_POLL, { state: "resolved_elsewhere", stream: null,
      reason: { code: "resolved_in_session", text: "Resolved in the session", at: "2026-11-08T00:08:05.412Z" } });
    expect(shown(acted, { nowMs: then, version: read }).bar).toEqual({ type: "resolved", line: "Resolved in the session" });
  });
});

describe("DeclaredShapesContractTests.swift", () => {
  // The decorated card as hera serves it once its declaration no longer
  // stands (C8.12): `derived`, with no deadline, no default, nothing
  // time-sensitive, a routine risk under no rule and no option recommended.
  // Its id, source, ask, options, escapes and digest are the card's own.
  function plain(): Item {
    const card = withOptions(declared(DECLARED_MENU), (one) => ({ ...one, recommended: false }));
    return { ...card, shape: "derived", deadline: null, default: null, time_sensitive: { value: false, how: null },
      risk: { level: "routine", rule: null, context_word: null } };
  }

  it("aDecoratedCardShowsWhatItsDeclarationAdds", async () => {
    const m = declared(DECLARED_MENU), s = shown(m);
    expect(s.content.header.first).toBe("POLL ! \u00B7 nix-rebuild \u00B7 hera \u00B7 6m \u00B7 q-5d6e7f");
    expect(s.content.header.status).toBe("Waiting at a menu for 6 min \u00B7 Claude \u00B7 my-sessions");
    expect(s.content.defaultLine).toBe("Default by 15:05: Wait for tonight \u00B7 in 44 min");
    const shownBar = options(s.bar);
    expect(shownBar.buttons.map((b) => b.key)).toEqual(["1", "2", "3"]);
    expect(shownBar.buttons.map((b) => b.recommended)).toEqual([false, true, false]);
    expect([shownBar.style, shownBar.armed]).toEqual(["stacked", true]);
    expect(shownBar.reply).toEqual(escapeButton("Reply", true));
    expect(shownBar.chat).toEqual(escapeButton("Chat", true));
    expect([shownBar.moreSheet, shownBar.more]).toEqual([null, null]);
    expect([replyAction(m), chatAction(m)], "the card's own escapes").toEqual(["textSheet", "heldChat"]);
    const row = presentRow(m, NO_MARKS, T0, LA);
    expect([row.bang, row.marks]).toEqual([true, [{ kind: "deadline", when: "15:05" }, { kind: "timeSensitive" }]]);
    expect(row.accessibilityLabel).toBe("Poll, blocking, risky, nix-rebuild, on hera, 6 minutes ago. Switch hera to the new generation now?. \u23F2 15:05. time-sensitive");
    expect(rowActions(m, NO_MARKS, true, false).leading).toEqual([{ type: "open" }]);
    expect(await digestOfItem(m)).toBe("1864792f22075777527ff3dedbd89810e5d038967dbca1ffb77a0d15c649655b");
    expect(await digestOfItem(plain()), "C5.1").toBe(await digestOfItem(m));
  });

  it("aDecorationThatComesOrGoesChangesNoVersion", () => {
    const m = declared(DECLARED_MENU);
    // The declaration came while the screen showed the plain card.
    const came = shown(m, { version: plain() });
    expect(came.bar.type).not.toBe("changed");
    expect(came.content.defaultLine).toBe("Default by 15:05: Wait for tonight \u00B7 in 44 min");
    const cameBar = options(came.bar);
    expect([cameBar.buttons.map((b) => b.key), cameBar.buttons.map((b) => b.recommended), cameBar.armed]).toEqual([["1", "2", "3"], [false, true, false], true]);
    // It went while the screen showed the decorated one.
    const went = shown(plain(), { version: m });
    expect(went.bar.type).not.toBe("changed");
    expect(went.content.defaultLine).toBe("No deadline. The session waits.");
    const wentBar = options(went.bar);
    expect([wentBar.buttons.map((b) => b.key), wentBar.buttons.map((b) => b.recommended), wentBar.armed]).toEqual([["1", "2", "3"], [false, false, false], false]);
    const row = presentRow(plain(), NO_MARKS, T0, LA);
    expect([row.bang, row.marks]).toEqual([false, []]);
  });

  // The Swift's last lines take the page from its fake gateway once its hold
  // ended, and ask the history what it offers for it; the page is built here
  // as hera serves it then (C1.8's rule 6, C8.10), and the history's line is
  // the history's.
  it("aHeldPageIsANoticeUntilItsHoldEnds", () => {
    const h = declared(HELD_PAGE), s = shown(h);
    expect([s.content.header.first, s.content.header.status]).toEqual(["NOTICE \u00B7 nix-rebuild \u00B7 hera \u00B7 1m \u00B7 p-95b451", "since 14:19"]);
    expect(s.content.question).toBe("Continue withheld: the composer or a live menu holds input; answer or recover it in the session.");
    expect(s.bar).toEqual({ type: "notice", chat: escapeButton("Chat", true) });
    const row = presentRow(h, NO_MARKS, T0, LA);
    expect([row.kindLabel, row.bang, row.marks]).toEqual(["NOTICE", false, []]);
    expect(row.accessibilityLabel).toBe("Notice, nix-rebuild, on hera, 1 minute ago. Continue withheld: the composer or a live menu holds input; answer or recover it in the session.");
    const actions = rowActions(h, NO_MARKS, true, false);
    expect([actions.trailing, actions.trailingFullSwipe, actions.leading]).toEqual([[{ type: "read" }, { type: "chat" }], true, [{ type: "open" }]]);

    // Its hold ends.
    const ended = declared(HELD_PAGE, { state: "cleared", stream: null, reason: { code: "cleared", text: "Hold ended 14:20", at: "2026-11-07T22:20:05.000Z" } });
    expect(shown(ended, { version: h }).bar).toEqual({ type: "resolved", line: "Hold ended 14:20" });
    // In the history it offers nothing: a notice that cleared itself has no way back (C1.4).
    expect(historyActions(ended)).toEqual([]);
  });
});

describe("PermissionDialogContractTests.swift", () => {
  const PERMISSION_R8 = "qna:4e7a1c9b0d2f";
  const PAGED = "page:fedcba98765432100123456789abcdef";

  // `permission-r8` as dialog-basic serves it.
  function dialog(overrides: Partial<Item> = {}): Item {
    return from(DIALOG, PERMISSION_R8, overrides);
  }

  it("theRefusingOptionComesFirstAndTheCommandIsWhole", () => {
    const card = dialog();
    const shownBar = options(shown(card).bar);
    expect([shownBar.buttons.map((b) => b.key), shownBar.armed]).toEqual([["3", "1"], true]);
    expect(shownBar.reply).toBeNull();
    expect(shownBar.chat).toEqual(escapeButton("Chat (No, then chat)", true));
    const alwaysAllow = /^Yes, and don't ask again/;
    expect((card.options ?? []).some((one) => alwaysAllow.test(one.label ?? ""))).toBe(false);
    expect(shownBar.buttons.some((b) => alwaysAllow.test(b.label))).toBe(false);
    expect([card.command?.text, card.command?.clipped]).toEqual(["pytest -q gateway/tests", false]);
  });

  it("theDigestCoversTheCommand", async () => {
    const card = dialog();
    if (card.command === null) throw new Error("the dialog has no command");
    expect(await digestOfItem(card)).toBe(card.display_digest);
    const shorter = await digestOfItem(dialog({ command: { ...card.command, text: "pytest -q" } }));
    expect(shorter).not.toBeNull();
    expect(shorter).not.toBe(card.display_digest);
  });

  it("aPagedDialogStillNeedsThePane", () => {
    const pagedReason = "Needs the pane until the router can answer this dialog";
    const card = dialog();
    const page = escaping(marked({ ...card, id: PAGED, source: "permission", native: { ...card.native, router_id: null } }, { needs_pane: pagedReason }),
      { chat: escape(false, null, PANE_FOR_NOW) });
    expect(shown(page).bar).toEqual({ type: "needsPane", reason: pagedReason });
    expect(chatAction(page)).toBe("none");
  });
});

describe("the answer bar and the screen, on what no Swift test holds", () => {
  it("200% text is the large size, and anything under it the standard one", () => {
    expect([16, 24, 31.9].map(typeSizeFor)).toEqual(["standard", "standard", "standard"]);
    expect([32, 40, 64].map(typeSizeFor)).toEqual(["large", "large", "large"]);
  });

  it("an armed option the sheet alone lists stands on the panel in the producer's order", () => {
    const nine = options(bar(poll({ options: numbered(9, [7]) })));
    expect(nine.buttons.map((b) => b.key)).toEqual(["1", "2", "3", "7"]);
    expect(optionButtons(nine, "5").map((b) => b.key), "before the recommended one, as the producer has it").toEqual(["1", "2", "3", "5", "7"]);
    expect(optionButtons(nine, "8").map((b) => b.key), "after it").toEqual(["1", "2", "3", "7", "8"]);
    expect(optionButtons(nine, "5")[3], "the sheet's button, its description cut as the bar's").toEqual(nine.moreSheet?.[4]);
    // An option the bar shows already, no armed key, and a key no option has, each leave the bar's own buttons.
    for (const key of ["7", "1", null, "12", ""]) expect(optionButtons(nine, key), String(key)).toEqual(nine.buttons);
    // A bar of four options or fewer has no sheet to take an option from.
    const three = options(bar(poll()));
    expect(optionButtons(three, "9")).toEqual(three.buttons);
    // A risky yes/no keeps its refusing option first.
    expect(optionButtons(options(bar(sample(YESNO))), "1").map((b) => b.key)).toEqual(["2", "1"]);
  });

  it("only an options bar has option buttons for a key to arm", () => {
    const others: AnswerBar[] = [bar(sample(NOT_READY)), { type: "needsPane", reason: PANE_LINE }, { type: "notice", chat: null },
      { type: "settled", line: "Sending 1" }, { type: "resolved", line: "" }, { type: "changed" }, { type: "loading" }];
    for (const other of others) expect(optionButtons(other, "A"), other.type).toEqual([]);
  });

  it("only the app's own answer, held or on its way, gives the sending line its key", () => {
    const sending = local({ sending: [POLL] });
    const held = (by: string): Item => poll({ stream: null, state: "held", answer: answer("held", null, by) });
    expect(bar(held("app"), { local: sending })).toEqual({ type: "settled", line: "Sending 1" });
    for (const by of ["ha", "discord", "pane"]) expect(bar(held(by), { local: sending }), by).toEqual({ type: "settled", line: "Sending" });
  });

  it("a kept snapshot that hera has since replaced needs the pane, whatever it offered", () => {
    expect(bar(poll({ superseded: true }))).toEqual({ type: "needsPane", reason: "Answer at the terminal." });
    expect(bar(sample(NOTICE, { superseded: true }))).toEqual({ type: "needsPane", reason: "Answer at the terminal." });
  });

  it("the offline line is the bar's and the item's, whatever version the screen shows", () => {
    const changed = poll({ rev: 3, display_digest: ZEROS });
    const frozen = shown(changed, { version: poll(), offline: true });
    expect([frozen.bar, frozen.offlineLine], "a changed bar offers no options").toEqual([{ type: "changed" }, null]);
    const taken = shown(changed, { version: changed, offline: true });
    expect(taken.offlineLine).toBe("Offline: sends within 10 min of reconnecting");
  });

  // What a collapsed panel keeps (collapsedPanel) is read of the bar it is
  // given and of nothing else: only an options bar that arms keeps the
  // question whole, a risky item's and a protected one's alike, and every
  // other bar, a risky item's too once it offers no answers, keeps the
  // question's first line. The command is the screen's own, whatever the bar.
  it("only an options bar that arms keeps a collapsed panel's question whole", () => {
    const command = { text: "git push --force", warning: null, clipped: false };
    const risky = screen(sample(YESNO, { command }));
    for (const level of ["risky", "protected"]) {
      const armed = screen(atRisk(poll(), level));
      expect(collapsedPanel(armed, armed.bar), level).toEqual({ command: null, wholeQuestion: true });
    }
    const unarmed = options(bar(poll()));
    expect([unarmed.armed, collapsedPanel(risky, unarmed)]).toEqual([false, { command, wholeQuestion: false }]);
    expect(collapsedPanel(risky, { ...unarmed, armed: true })).toEqual({ command, wholeQuestion: true });
    const others: AnswerBar[] = [bar(sample(NOT_READY)), { type: "needsPane", reason: PANE_LINE }, { type: "notice", chat: null },
      { type: "settled", line: "Sending 1" }, { type: "resolved", line: "" }, { type: "changed" }, { type: "loading" }];
    for (const other of others) expect(collapsedPanel(risky, other), other.type).toEqual({ command, wholeQuestion: false });
    // The command kept is the screen's own, not a copy cut or changed.
    expect(collapsedPanel(risky, risky.bar).command).toBe(risky.command);
  });

  // The owner's ruling of 2026-11-30, on a question he could not answer on
  // his phone. A context captured raw from a terminal repeats the question
  // and its options, so the screen marks it as a capture, which is drawn
  // under the options and shut; a context in any other format is none. The
  // options are all in the block, whether they can be pressed or not, each
  // with its whole description; and where one is disabled the block has one
  // line that says why: the reason the disabled ones share, else the item's
  // `needs_pane` mark, else none.
  it("a terminal's capture is marked so, and disabled options are listed with their one reason", () => {
    const base = poll().options![0]!;
    const off = (key: string, label: string, reason: string | null, description: string | null = null) =>
      ({ ...base, key, label, description, recommended: false, enabled: false, disabled_reason: reason });
    const on = (key: string, label: string) => ({ ...base, key, label, description: null, recommended: false, enabled: true, disabled_reason: null });
    const pane = (needs: string | null, options: Item["options"], format = "pane") =>
      screen(poll({ context: "Continue?\n1. Yes, finish the checkpoint\n2. Keep paused", context_format: format, options, marks: { ...poll().marks, needs_pane: needs } }));
    const served = "Answer at the terminal: ares-pipeline on hera";
    const both = [off("1", "Yes, finish the checkpoint", served, "Writes the checkpoint,\nthen stops."), off("2", "Keep paused", served)];
    const captured = pane("Needs the pane for now", both);
    expect([captured.contextIsCapture, captured.context, captured.contextFormat]).toEqual([true, "Continue?\n1. Yes, finish the checkpoint\n2. Keep paused", "pane"]);
    expect(captured.optionsBlock.map((option) => [option.key, option.label, option.detail, option.enabled])).toEqual([
      ["1", "Yes, finish the checkpoint", "Writes the checkpoint,\nthen stops.", false], ["2", "Keep paused", null, false]]);
    expect(captured.optionsReason).toBe(served);
    // Any other format is no capture, and neither is an item with no context.
    expect([pane(null, both, "markdown").contextIsCapture, pane(null, both, "gateway").contextIsCapture, screen(poll({ context: null, context_format: "pane" })).contextIsCapture]).toEqual([false, false, false]);
    // The reason: the one the disabled options share; where they share none, or carry none, the item's mark; and none where nothing says.
    expect(optionsReason(both, "the mark")).toBe(served);
    expect(optionsReason([off("1", "A", "one"), off("2", "B", "another")], "the mark")).toBe("the mark");
    expect(optionsReason([off("1", "A", null), off("2", "B", null)], "the mark")).toBe("the mark");
    expect(optionsReason([off("1", "A", "one"), off("2", "B", null)], null)).toBeNull();
    // Mixed: the enabled option's reason is not asked for, and the disabled one's is the line.
    expect(optionsReason([on("1", "A"), off("2", "B", "not now")], null)).toBe("not now");
    expect([optionsReason([on("1", "A"), on("2", "B")], "the mark"), optionsReason([], "the mark")]).toEqual([null, null]);
    expect(screen(poll()).optionsReason).toBeNull();
  });

  it("the screen changes nothing of the item it is given", () => {
    const given = poll({ options: numbered(6, [5]) });
    const before = structuredClone(given);
    screen(given);
    shown(given, { version: another(given), offline: true });
    expect(given).toEqual(before);
  });
});
