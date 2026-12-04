// The parts of a chat's bottom that the rule of the resting pointer holds
// (core/chat/held.ts; ground.ts): what a drawing wants of them, when two
// drawings of one part are the same to a press, and what a screen draws of
// the parts the rule gives back. This client's own cases.
import { describe, expect, it } from "vitest";
import { LEAVE } from "../../../src/core/chat/ground";
import type { Drawn, Part } from "../../../src/core/chat/ground";
import { chatEntries } from "../../../src/core/chat/entries";
import { CHIPS, REPLIES, bottomDrawn, bottomParts, bottomPending, hisWordIsNewest, questionKey, sameBottomPart } from "../../../src/core/chat/held";
import type { BottomValue } from "../../../src/core/chat/held";
import type { PinnedQuestion } from "../../../src/core/chat/questions";
import type { OwnReplies } from "../../../src/core/chat/replies";
import { ItemCopies } from "../../../src/core/item/copies";
import { shownScreen } from "../../../src/core/item/itemScreen";
import { NO_MARKS } from "../../../src/core/stream/local";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { handover } from "../../support/chat";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";

const POLL = "qna:2b3b5c56de32", DIALOG = "qna:4e7a1c9b0d2f";
const item = (name: string, over: Partial<Item> = {}): Item => ({ ...decodeItem(parseJson(fixture(name))), ...over });
// The question `of` as a chat's list shows it at T0, on the version `of` itself, hera heard unless `offline`.
function pinned(of: Item, more: { offline?: boolean; over?: Partial<PinnedQuestion> } = {}): PinnedQuestion {
  const screen = shownScreen({ item: of, version: of, nowMs: T0, timeZone: "UTC", size: "standard", local: NO_MARKS, offline: more.offline === true });
  return { id: of.id, positron: of.positron, screen, shown: new ItemCopies().show(of), collapsed: null, waits: false, ...more.over };
}
const NO_REPLIES: OwnReplies = { words: [], disabled: false, settling: false };
const own = (words: string[], more: Partial<OwnReplies> = {}): OwnReplies => ({ words, disabled: false, settling: false, ...more });

describe("the parts a drawing wants (bottomParts)", () => {
  it("theQuestionsThenTheChipsThenTheRepliesThenTheControlUnderTheComposerEachOnlyWhileItIsDrawn", () => {
    const card = pinned(item("c17-poll-r6")), dialog = pinned(item("permission-r8"));
    const all = bottomParts([card, dialog], ["Yes", "No"], own(["On it"]), "doneForNow");
    expect(all.map((part) => part.key)).toEqual([questionKey(POLL), questionKey(DIALOG), CHIPS, REPLIES, LEAVE]);
    expect([questionKey(POLL), CHIPS, REPLIES, LEAVE]).toEqual(["q:" + POLL, "chips", "replies", "leave"]);
    expect(all.map((part) => part.value.kind)).toEqual(["question", "question", "chips", "replies", "leave"]);
    // Nothing pinned, no chip, no reply, and a composer that holds text or a chat that takes none: no part at all.
    expect(bottomParts([], [], NO_REPLIES, "send")).toEqual([]);
    expect(bottomParts([], [], NO_REPLIES, "needsPane")).toEqual([]);
    expect(bottomParts([], [], NO_REPLIES, "next").map((part) => [part.key, part.sig, part.value])).toEqual([[LEAVE, "next", { kind: "leave", leave: "next" }]]);
  });

  it("theChipsAndTheRepliesAreTheirWordsAndTheControlIsWhichOfTheTwoItIs", () => {
    const sig = (parts: Part<BottomValue>[], key: string): string | undefined => parts.find((part) => part.key === key)?.sig;
    const yes = bottomParts([], ["Yes", "No"], own(["On it"]), "doneForNow");
    expect(sig(yes, CHIPS)).not.toBe(sig(bottomParts([], ["No", "Yes"], NO_REPLIES, "send"), CHIPS));
    expect(sig(yes, CHIPS)).toBe(sig(bottomParts([], ["Yes", "No"], NO_REPLIES, "send"), CHIPS));
    // Whether his replies take a tap is no part of them: the words are.
    expect(sig(yes, REPLIES)).toBe(sig(bottomParts([], [], own(["On it"], { disabled: true, settling: true }), "send"), REPLIES));
    expect(sig(yes, REPLIES)).not.toBe(sig(bottomParts([], [], own(["On it", "Later"]), "send"), REPLIES));
    expect([sig(yes, LEAVE), sig(bottomParts([], [], NO_REPLIES, "next"), LEAVE)]).toEqual(["doneForNow", "next"]);
  });
});

describe("whether two drawings of one part are the same to a press (sameBottomPart)", () => {
  const partOf = (question: PinnedQuestion): Part<BottomValue> => bottomParts([question], [], NO_REPLIES, "send")[0]!;

  it("aQuestionIsItsBarAndTheVersionOnScreenAndNotWhetherItIsCollapsedOrWaits", () => {
    const card = item("c17-poll-r6"), open = partOf(pinned(card));
    expect(sameBottomPart(open, partOf(pinned(card)))).toBe(true);
    // Collapsed while he writes, and waiting its settle time: the same part.
    expect(sameBottomPart(open, partOf(pinned(card, { over: { collapsed: { command: null, wholeQuestion: false }, waits: true } })))).toBe(true);
    // Hera is not heard: the bar draws its offline line, and is another.
    expect(sameBottomPart(open, partOf(pinned(card, { offline: true })))).toBe(false);
    // Answered elsewhere: the bar is the resolved line.
    const answered = item("answered", { id: card.id });
    expect(sameBottomPart(open, partOf(pinned(answered)))).toBe(false);
    // Another version under another digest, the bar's controls alike: another.
    const later = { ...card, rev: card.rev + 1, ask: card.ask + " Now?", display_digest: "f".repeat(64) };
    expect(partOf(pinned(later)).sig).toBe(open.sig);
    expect(sameBottomPart(open, partOf(pinned(later)))).toBe(false);
    // Withheld in both is the same; withheld in one is not.
    const withheld = pinned(card, { over: { shown: null } });
    expect([sameBottomPart(partOf(withheld), partOf(pinned(card, { over: { shown: null } }))), sameBottomPart(open, partOf(withheld)), sameBottomPart(partOf(withheld), open)]).toEqual([true, false, false]);
  });

  it("anyOtherPartIsItsSignature", () => {
    const chips = (words: string[]): Part<BottomValue> => bottomParts([], words, NO_REPLIES, "send")[0]!;
    expect([sameBottomPart(chips(["Yes"]), chips(["Yes"])), sameBottomPart(chips(["Yes"]), chips(["No"]))]).toEqual([true, false]);
  });
});

describe("the parts of which an answer of his is on its way still (bottomPending)", () => {
  // The handover chat's list: two messages of the agent's, then John's.
  const agents = chatEntries(handover.slice(0, 2), "UTC"), his = chatEntries(handover.slice(0, 3), "UTC");
  // `of` with the device's own mark that a write to it is on its way.
  function sending(of: Item): PinnedQuestion {
    const screen = shownScreen({ item: of, version: of, nowMs: T0, timeZone: "UTC", size: "standard", local: { ...NO_MARKS, sending: new Set([of.id]) }, offline: false });
    return { ...pinned(of), screen };
  }

  it("aQuestionWhoseBarIsTheLineInItsAnswersPlaceAndHisRepliesWithIt", () => {
    const card = item("c17-poll-r6"), dialog = item("permission-r8");
    expect(handover.slice(0, 3).map((message) => message.from)).toEqual(["agent", "agent", "john"]);
    expect(sending(card).screen.bar.type).toBe("settled");
    expect([...bottomPending([pinned(card), pinned(dialog)], { entries: agents, queued: false })]).toEqual([]);
    expect([...bottomPending([sending(card), pinned(dialog)], { entries: agents, queued: false })]).toEqual([questionKey(POLL), REPLIES]);
    // Resolved, answered here or elsewhere: nothing of it is on its way.
    expect([...bottomPending([pinned(item("answered", { id: card.id }))], { entries: agents, queued: false })]).toEqual([]);
    // No drawing of the chat yet: the questions alone.
    expect([...bottomPending([sending(card)], null)]).toEqual([questionKey(POLL), REPLIES]);
  });

  it("theChipsAndHisRepliesWhileHisWordIsTheChatsNewestOrWaitsInTheOutbox", () => {
    expect([hisWordIsNewest(agents), hisWordIsNewest(his), hisWordIsNewest([])]).toEqual([false, true, false]);
    // A divider and a line of other input after his message are passed over.
    expect(hisWordIsNewest([...his, { type: "divider", id: "d-1", text: "A break" }, { type: "muted", id: "o-1", text: "typed at the pane" }])).toBe(true);
    expect(hisWordIsNewest([...agents, { type: "divider", id: "d-1", text: "A break" }])).toBe(false);
    expect([...bottomPending([], { entries: his, queued: false })]).toEqual([CHIPS, REPLIES]);
    expect([...bottomPending([], { entries: agents, queued: true })]).toEqual([CHIPS, REPLIES]);
    expect([...bottomPending([], { entries: agents, queued: false })]).toEqual([]);
    expect([...bottomPending([], null)]).toEqual([]);
  });
});

describe("what a screen draws of the parts the rule gives back (bottomDrawn)", () => {
  it("eachPartWhereItIsDrawnAndTheQuestionsAndTheOtherPartsThatTakeNoPress", () => {
    const card = pinned(item("c17-poll-r6")), dialog = pinned(item("permission-r8")), replies = own(["On it"]);
    const parts = bottomParts([card, dialog], ["Yes", "No"], replies, "next");
    const free = bottomDrawn({ parts, inert: new Set() });
    expect([free.questions, free.chips, free.replies, free.leave, [...free.inertQuestions], [...free.inert]]).toEqual([[card, dialog], ["Yes", "No"], replies, "next", [], []]);
    // The first question and the chips as they stood: the question by its id, the chips by their key.
    const held: Drawn<BottomValue> = { parts, inert: new Set([questionKey(POLL), CHIPS]) };
    const drawn = bottomDrawn(held);
    expect([[...drawn.inertQuestions], drawn.inert.has(CHIPS), drawn.inert.has(REPLIES), drawn.inert.has(LEAVE)]).toEqual([[POLL], true, false, false]);
    // No part at all: nothing pinned, no chip, no reply of his, and no word of which control stands under the composer.
    const none = bottomDrawn({ parts: [], inert: new Set() });
    expect([none.questions, none.chips, none.replies, none.leave]).toEqual([[], [], { words: [], disabled: false, settling: false }, null]);
  });
});
