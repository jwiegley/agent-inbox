// A session's own question whose answer was not delivered comes back (CC-167): which item says so, and what it
// says. The client's own; the gateway's side is redelivery.py and its tests.
import { describe, expect, it } from "vitest";
import { notDelivered, TEXT_KEY } from "../../../src/core/item/notDelivered";
import { decodeItem } from "../../../src/core/wire/item";
import type { Answer, Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { fixture, readText, repoRoot } from "../../support/node";

const LINE = "Not delivered: answer at the terminal";

function poll(overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture("c17-poll"))), ...overrides };
}

function answer(change: Partial<Answer> = {}, state = "undelivered", text: string | null = LINE): Answer {
  return { answer_id: "6f1e2d3c-4b5a-4987-8a6b-5c4d3e2f1a0b", by: "app", device_id: "device-1", via: null, path: "screen", choice: "1", condition: null, text: null,
    given_at: "2026-11-07T22:18:00.000Z", hold_id: null, due_at: null, receipt: { state, code: "at_terminal", text, at: "2026-11-07T22:19:00.000Z" }, decision: null, ...change };
}

describe("a question that came back, its answer not delivered", () => {
  it("saysHerasLineAndWhatHeHadAnswered", () => {
    const first = poll().options![0]!;
    expect(notDelivered(poll({ answer: answer() }))).toEqual({ line: LINE, yours: "Your answer: 1 \u00B7 " + String(first.label),
      said: LINE + " \u00B7 Your answer: 1 \u00B7 " + String(first.label), answerId: "6f1e2d3c-4b5a-4987-8a6b-5c4d3e2f1a0b" });
    // Words of his own are named as hera names a typed answer, and as the notice of an undelivered answer does.
    expect(readText(repoRoot + "/gateway/agent_inbox/vocab.py")).toContain('\nTEXT_KEY = "' + TEXT_KEY + '"\n');
    expect(notDelivered(poll({ answer: answer({ choice: null, path: "text", text: "Use the staging lock." }) }))?.yours).toBe("Your answer: (text)");
    // hera's line is said as it stands, whatever it is: the box at its typed answer (CC-168).
    expect(notDelivered(poll({ answer: answer({}, "undelivered", "Not delivered: the box is at its typed answer; reply in words") }))?.said)
      .toBe("Not delivered: the box is at its typed answer; reply in words \u00B7 Your answer: 1 \u00B7 " + String(first.label));
    // An answer by another hand of his, a notification's, is his answer too.
    expect(notDelivered(poll({ kind: "yesno", answer: answer({ by: "ha", device_id: null, answer_id: null }) }))?.answerId).toBeNull();
  });

  it("isAnOpenQuestionInTheStreamWhoseReceiptIsUndeliveredAndNoOther", () => {
    expect(notDelivered(poll())).toBeNull();
    for (const state of ["held", "sending", "retrying", "recorded", "sent", "refused", "uncertain", "cancelled", "dropped"]) expect(notDelivered(poll({ answer: answer({}, state) })), state).toBeNull();
    // Out of the stream it is the notice's to say (C8.21), as before; so for a question in another state.
    expect(notDelivered(poll({ answer: answer(), stream: null, state: "undelivered" }))).toBeNull();
    for (const state of ["answered", "undelivered", "uncertain", "not_applied"]) expect(notDelivered(poll({ answer: answer(), state })), state).toBeNull();
    for (const kind of ["notice", "chat"]) expect(notDelivered(poll({ answer: answer(), kind })), kind).toBeNull();
    // A receipt with no line says nothing the page could say for it.
    expect([notDelivered(poll({ answer: answer({}, "undelivered", null) })), notDelivered(poll({ answer: answer({}, "undelivered", "") }))]).toEqual([null, null]);
  });
});
