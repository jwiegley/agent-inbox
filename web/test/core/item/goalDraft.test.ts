// A Pi session's goal draft on the page (the contracts' C8.23, CC-124): the
// item that the gateway makes of pi-goal-x's `propose_goal_draft` dialog, so
// that John confirms, refines or cancels a draft from the Inbox. The item is
// shaped by the gateway's shape/goaldraft.py (github work/gw-goal-1, 17fe261b,
// not yet in the served branch): a session's own call's, a `poll` in the
// blocking run, its ask the dialog's header, three options keyed 1 to 3 under
// the dialog's own labels, its context the draft as Markdown, `risky` by the
// rule `goal-draft`, its Reply and its Chat disabled. The cases build it so
// from the sample `c17-poll`, since no fixture of the gateway's own bytes
// holds one yet.
//
// What they hold: that the page needs nothing new to draw it, a risky poll of
// three with its context, on its row and on its own screen, each of whose
// answers is a deliberate press in the danger's outline; and what Read and the
// item's bar say once it is answered, by the reason hera closes it under. The
// strip's line and tone for each of the five new receipts are the answer
// flow's (test/core/item/answerFlow.test.ts,
// `aReceiptReadsAsASuccessOnlyUnderACodeThisBuildKnows`).
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7", the dash of the dialog's labels "\u2014", the check mark "\u2713".
import { describe, expect, it } from "vitest";
import { historyActions, recentlyAnswered, todayLine } from "../../../src/core/history/days";
import { historyRow } from "../../../src/core/history/screen";
import { deviceCanAct } from "../../../src/core/item/canAct";
import { itemScreen } from "../../../src/core/item/itemScreen";
import { NO_MARKS } from "../../../src/core/stream/local";
import { presentRow } from "../../../src/core/stream/row";
import { rowActions } from "../../../src/core/stream/rowActions";
import { decodeItem, hasUnknownValues } from "../../../src/core/wire/item";
import type { Answer, Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";

const LA = "America/Los_Angeles";
// The dialog's three rows, as the item's options name them (executors/goalbox.py's LABELS).
const LABELS = ["Confirm \u2014 create this goal now", "Continue chatting \u2014 keep refining", "Cancel \u2014 discard this draft"];
// The reason of its Reply and its Chat, which the dialog has no row for (the gateway's TYPED_ANSWER).
const TYPED = "A typed answer: answer at the terminal";
// A draft's context as the shaper writes it: of a new goal, and of a tweak, which says first that it changes the goal that runs.
const DRAFT = "Bring the fixture suite under a minute.\n\n**Tasks**\n\n- t1: Profile the slowest fifty cases\n- t2: Take the syncs out of the tests' stores\n\n"
  + "- Budget: 200000 tokens\n- Auto-continue: yes\n- Auditor on";
const TWEAK = "**Changes the running goal**\n\nBring the fixture suite under thirty seconds.\n\n**Tasks**\n\n- t3: Run it on several processes\n\n- Auditor off";

// The item of a goal draft, as the gateway shapes it: `kind` the draft's, with the keys of `over` in place of its own.
function draft(kind: "goal" | "tweak" | "sisyphus" = "goal", over: Partial<Item> = {}): Item {
  const base = decodeItem(parseJson(fixture("c17-poll")));
  return { ...base, id: "page:5f0c2d7e9a1b4c3d8e6f7a0b1c2d3e4f", kind: "poll", source: "menu", shape: "derived",
    ask: kind === "sisyphus" ? "Confirm Sisyphus Goal Draft" : "Confirm Goal Draft", context: kind === "tweak" ? TWEAK : DRAFT, context_format: "markdown",
    options: LABELS.map((label, at) => ({ ...base.options![0]!, key: String(at + 1), label, description: null, recommended: false, enabled: true, disabled_reason: null })),
    risk: { level: "risky", rule: "goal-draft", context_word: null }, command: null, default: null, deadline: null, form: null,
    escapes: { reply: { enabled: false, via: null, reason: TYPED }, chat: { enabled: false, via: null, reason: TYPED }, more: null, drop: null },
    blocking: { value: true, how: "modal", blocks: null }, native: { ...base.native, tool_use_id: "call_goal_draft_1" }, ...over };
}

// John's answer of the row `choice` from the app, with the receipt hera gives it.
function answered(choice: string, state: string, code: string | null, text: string): Answer {
  return { answer_id: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", by: "app", device_id: "7c1e2b9a40d3", via: null, path: "screen", choice, choices: null, condition: null, text: null,
    given_at: "2026-11-07T22:19:00.000Z", hold_id: null, due_at: null, receipt: { state, code, text, at: "2026-11-07T22:19:09.000Z" }, decision: null };
}

describe("a Pi session's goal draft (C8.23), as the page stands", () => {
  it("isAnItemThisBuildKnowsWholeAndMayAnswer", () => {
    // Its rule of risk, `goal-draft`, is a value of the gateway's own that the page keeps as served, as it keeps a reason's and a receipt's code: none of them is a value this build does not know.
    for (const kind of ["goal", "tweak", "sisyphus"] as const) expect([hasUnknownValues(draft(kind)), deviceCanAct(draft(kind))], kind).toEqual([false, true]);
    const closed = draft("goal", { stream: null, state: "resolved_elsewhere", reason: { code: "not_done", text: "Not done: the goal was not changed; look at the session",
      at: "2026-11-07T22:19:09.000Z" }, answer: answered("1", "refused", "not_done", "Not done: the goal was not changed; look at the session") });
    expect(hasUnknownValues(closed)).toBe(false);
  });

  it("isARowOfARiskyPollWithItsThreeAnswersInTheDangersOutline", () => {
    const row = presentRow(draft(), NO_MARKS, T0, LA);
    expect([row.kindLabel, row.bang, row.line]).toEqual(["POLL", true, "Confirm Goal Draft"]);
    expect(row.accessibilityLabel).toMatch(/^Poll, blocking, risky, /);
    expect(presentRow(draft("sisyphus"), NO_MARKS, T0, LA).line).toBe("Confirm Sisyphus Goal Draft");
    // The row's own buttons: each of the three by its label, a deliberate press that the item's own screen takes, drawn in the danger's outline; none recommended.
    const actions = rowActions(draft(), NO_MARKS, true, false);
    expect(actions.options).toEqual(LABELS.map((label, at) => ({ type: "answer", key: String(at + 1), title: label, label, recommended: false, danger: true })));
    // No swipe answers a risky item: the leading swipe opens it, and no full swipe commits anything.
    expect([actions.leading, actions.leadingFullSwipe]).toEqual([[{ type: "open" }], false]);
    // The menu holds no Chat: the dialog takes no text, and the item's Chat is disabled.
    expect(actions.menu.map((one) => one.type)).toEqual(["open", "read", "openPane", "notAQuestion", "copyId"]);
    expect(actions.listed).toBeNull();
  });

  it("isOnItsOwnScreenTheHeaderAsItsQuestionTheDraftAsItsContextAndThreeArmedAnswers", () => {
    const screen = itemScreen({ item: draft(), shownVersion: null, nowMs: T0, timeZone: LA, size: "standard", local: NO_MARKS });
    expect([screen.question, screen.command, screen.defaultLine, screen.contextFormat, screen.contextIsCapture, screen.context])
      .toEqual(["Confirm Goal Draft", null, "No deadline. The session waits.", "markdown", false, DRAFT]);
    const bar = screen.bar;
    if (bar.type !== "options") throw new Error("the bar of a goal draft is " + bar.type);
    // Risky: a key arms and Return confirms, a tap answers; nothing is hidden behind More options.
    expect([bar.armed, bar.moreSheet, bar.more, bar.submit]).toEqual([true, null, null, undefined]);
    expect(bar.buttons.map((button) => [button.key, button.label, button.enabled, button.recommended, button.disabledReason]))
      .toEqual(LABELS.map((label, at) => [String(at + 1), label, true, false, null]));
    // Its Reply and its Chat cannot be used, which the bar says and the screen then draws neither (J141).
    expect([bar.reply, bar.chat]).toEqual([{ title: "Reply", enabled: false, reason: TYPED }, { title: "Chat", enabled: false, reason: TYPED }]);
    expect(screen.optionsReason).toBeNull();
    // A tweak says first, in the draft itself, that it changes the goal that runs: the dialog's own rows do not.
    const tweak = itemScreen({ item: draft("tweak"), shownVersion: null, nowMs: T0, timeZone: LA, size: "standard", local: NO_MARKS });
    expect([tweak.question, tweak.context?.split("\n")[0]]).toEqual(["Confirm Goal Draft", "**Changes the running goal**"]);
  });

  // Once the dialog's row is taken the item is `answered` by John under C1.5's line of an answer from the app, whichever row it was, and the receipt says what the
  // row did; a Confirm that the tool then refused closes the item `resolved_elsewhere` under the reason `not_done`. The bar of the closed item and its row of
  // Read say hera's reason as she sent it. The day's line counts his answer as his, and a Confirm that came to nothing as nothing.
  it("readsOnceItIsClosedAsHeraClosedItAndCountsOnlyAnAnswerThatWasOne", () => {
    const at = "2026-11-07T22:19:09.000Z";
    // hera's line names the row by its key, and the three keys mean three different things: the bar and the row of Read name it by the dialog's own label, said
    // as the strip says an option (cut at a word past 28 characters), with her time after it.
    const done: [string, string, string, string][] = [["1", "goal_created", "\u2713 Goal created", "Confirm \u2014 create this goal\u2026"],
      ["1", "goal_changed", "\u2713 Goal changed", "Confirm \u2014 create this goal\u2026"], ["2", "draft_kept", "\u2713 Draft kept for refining", "Continue chatting \u2014 keep\u2026"],
      ["3", "draft_discarded", "\u2713 Draft discarded", "Cancel \u2014 discard this draft"]];
    for (const [choice, code, receipt, said] of done) {
      const closed = draft("goal", { stream: null, state: "answered", reason: { code: "answered", text: "Answered " + choice + " \u00B7 9 s", at },
        answer: answered(choice, "recorded", code, receipt) });
      const screen = itemScreen({ item: closed, shownVersion: null, nowMs: T0, timeZone: LA, size: "standard", local: NO_MARKS });
      const reason = "Answered: " + said + " \u00B7 9 s";
      expect([screen.bar, historyRow(closed, T0, LA).reason, historyActions(closed)], code).toEqual([{ type: "resolved", line: reason }, reason, []]);
      expect([todayLine([closed], [], T0, LA), recentlyAnswered([closed]).map((one) => one.id)], code)
        .toEqual(["Today: 1 handled \u00B7 1 answered \u00B7 0 elsewhere \u00B7 0 read", [closed.id]]);
    }
    for (const line of ["Not done: the goal was not changed; look at the session", "Not done: the goal changed while it was drafted; look at the session",
      "Not done: the dialog failed and no goal was made; look at the session"]) {
      const refused = draft("tweak", { stream: null, state: "resolved_elsewhere", reason: { code: "not_done", text: line, at }, answer: answered("1", "refused", "not_done", line) });
      const screen = itemScreen({ item: refused, shownVersion: null, nowMs: T0, timeZone: LA, size: "standard", local: NO_MARKS });
      expect([screen.bar, historyRow(refused, T0, LA).reason, historyActions(refused)], line).toEqual([{ type: "resolved", line }, line, []]);
      // Nothing was made or changed: it is no answer of his day's, none answered elsewhere and none read, and none of Recently Answered.
      expect([todayLine([refused], [], T0, LA), recentlyAnswered([refused])], line).toEqual(["Today: 0 handled \u00B7 0 answered \u00B7 0 elsewhere \u00B7 0 read", []]);
    }
  });
});
