// His words follow a question that its session asks again (the lead's word of 2026-12-08, of a Reply that meets a
// call that is over: it "reads as that, keeps his words in the field, and leaves him on the new question's row and
// not on a dead screen"): which kept words are a question's to take. The client's own.
import { describe, expect, it } from "vitest";
import { carriedFrom } from "../../../src/core/item/carried";
import type { KeptWords } from "../../../src/core/item/carried";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { fixture } from "../../support/node";

const CHANGED = "That question changed or was answered locally. No input sent.";
const OLD = "page:00000000000000000000000000000001", NEW = "page:00000000000000000000000000000002";

// A question that only his words answer, as hera serves one: no option, and a Reply she types.
function asked(id: string, change: Partial<Item> = {}): Item {
  const poll = decodeItem(parseJson(fixture("c17-poll")));
  return { ...poll, id, options: [], escapes: { ...poll.escapes, reply: { enabled: true, via: "native-text", reason: null },
    chat: { enabled: false, via: null, reason: "A typed answer: answer at the terminal" } }, ...change };
}
const kept = (line: string | null, more: Partial<KeptWords> = {}): KeptWords => ({ form: "reply", line, positron: false, ...more });

describe("his words follow a question that its session asks again", () => {
  const over = (): Item => asked(OLD, { stream: null, state: "answered" });
  const stored = (...items: Item[]) => (id: string): Item | null => items.find((one) => one.id === id) ?? null;

  it("theWordsOfAReplyThatCameBackAreTheSameSessionsSameQuestionsOnceTheOldOneHasLeft", () => {
    expect(carriedFrom(new Map([[OLD, kept(CHANGED)]]), stored(over()), asked(NEW))).toBe(OLD);
    // Among several kept, the one that is this question's.
    const other = asked("page:00000000000000000000000000000003", { stream: null, ask: "Another question?" });
    expect(carriedFrom(new Map([[other.id, kept(CHANGED)], [OLD, kept(CHANGED)]]), stored(over(), other), asked(NEW))).toBe(OLD);
  });

  it("noOtherWordsAreCarried", () => {
    const to = asked(NEW), from = new Map([[OLD, kept(CHANGED)]]);
    const none: [string, ReadonlyMap<string, KeptWords>, Item[], Item][] = [
      ["a draft he only typed, with no line", new Map([[OLD, kept(null)]]), [over()], to],
      ["a No, then chat's", new Map([[OLD, kept(CHANGED, { form: "noThenChat" })]]), [over()], to],
      ["a Positron item's", new Map([[OLD, kept(CHANGED, { positron: true })]]), [over()], to],
      ["of a question that still stands", from, [asked(OLD)], to],
      ["of an item the session does not hold", from, [], to],
      ["of another session's", from, [asked(OLD, { stream: null, asker: { ...to.asker, session_id: "another-session" } })], to],
      ["of the same session's id on another host", from, [asked(OLD, { stream: null, asker: { ...to.asker, host: "clio" } })], to],
      ["of other words", from, [asked(OLD, { stream: null, ask: "Another question?" })], to],
      ["into a question that has a draft", new Map([[OLD, kept(CHANGED)], [NEW, kept(null)]]), [over()], to],
      ["into a question with an option he can choose", from, [over()], { ...to, options: decodeItem(parseJson(fixture("c17-poll"))).options }],
      ["into a question whose Reply hera does not type", from, [over()], { ...to, escapes: { ...to.escapes, reply: { enabled: true, via: "router-text", reason: null } } }],
      ["into a question out of the stream", from, [over()], { ...to, stream: null }],
      ["into a Positron question", from, [over()], { ...to, positron: true }],
      ["into a question no session asks", from, [asked(OLD, { stream: null, asker: { ...to.asker, session_id: null } })], { ...to, asker: { ...to.asker, session_id: null } }],
      ["its own", new Map([[NEW, kept(CHANGED)]]), [to], to],
    ];
    for (const [name, drafts, items, into] of none) expect(carriedFrom(drafts, stored(...items), into), name).toBeNull();
  });
});
