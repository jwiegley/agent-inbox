// What stands over a chat's screen (the system design's S7.4, S6.4 and
// S6.9; the design, section 8; the pre-flight's D21): the confirmation hera
// asks for before a message goes, which is the chat's model's, and the one
// text sheet of a question pinned over the composer. The four rules the
// item's record has (item/over.ts), on a chat: one thing stands at a time; a
// sheet is its question's, and is drawn for no other; under the root's
// cover everything is closed, and at a purge a Positron question's sheet;
// and what the page's key listener is told stands over the screen is the
// record's own word. This client's own cases: the native screen kept these
// in its view, and no Swift test names them.
import { describe, expect, it } from "vitest";
import { ChatOver, promptQuestion } from "../../../src/core/chat/over";
import type { ChatSheetOf } from "../../../src/core/chat/over";
import type { ChatPrompt } from "../../../src/core/chat/model";
import { TextSheet } from "../../../src/core/item/sheets";

const POLL = { id: "qna:2b3b5c56de32", positron: false }, SHARD = { id: "qna:7d0e4b1c9a2f", positron: true };
const COMMAND: ChatPrompt = { type: "command" };
const CONTROL: ChatPrompt = { type: "control", name: "pause", effect: "pause ingest-steward: it stops nudging and offering" };

// A text sheet that shows no version, so that it asks its flow for nothing, and how often it was told that it has gone.
function sheetOf(kind: "reply" | "no-then-chat" = "reply"): { sheet: ChatSheetOf; ended: () => number } {
  const text = new TextSheet({} as unknown as ConstructorParameters<typeof TextSheet>[0], kind === "reply" ? "reply" : "noThenChat", () => null);
  let ended = 0;
  const end = text.end.bind(text);
  text.end = () => {
    ended += 1;
    end();
  };
  return { sheet: { kind, text }, ended: () => ended };
}

// A record over a chat whose model asks `asked.prompt`, with purges a test makes, and what the record did.
function world(): { over: ChatOver<string>; asked: { prompt: ChatPrompt | null }; cancels: () => number; purge: () => void; moves: () => number; hearing: () => number } {
  const asked: { prompt: ChatPrompt | null } = { prompt: null };
  const listeners = new Set<(count: number) => void>();
  let cancels = 0, moves = 0, purges = 0;
  const over = new ChatOver<string>({ subscribe: (listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  } }, { prompt: () => asked.prompt, cancel: () => {
    cancels += 1;
    asked.prompt = null;
  } });
  over.changes.subscribe(() => {
    moves += 1;
  });
  return { over, asked, cancels: () => cancels, moves: () => moves, hearing: () => listeners.size, purge: () => {
    purges += 1;
    for (const listener of [...listeners]) listener(purges);
  } };
}

describe("what stands over a chat's screen", () => {
  it("theConfirmationAsksInTheLineOfWhatHeraAsked", () => {
    expect(promptQuestion(COMMAND)).toBe("Send as a command?");
    expect(promptQuestion(CONTROL)).toBe("Confirm: pause ingest-steward: it stops nudging and offering.");
  });

  it("oneThingStandsAtATimeAndASheetStandsBeforeTheConfirmation", () => {
    const { over, asked, moves } = world();
    expect([over.kind(), over.covers(), over.drawn([POLL], false)]).toEqual(["none", false, { sheet: null, prompt: null }]);
    // The confirmation is the model's, and stands from the moment the model asks, drawn yet or not.
    asked.prompt = COMMAND;
    expect([over.kind(), over.covers()]).toEqual(["confirm", true]);
    expect(over.drawn([POLL], false)).toEqual({ sheet: null, prompt: COMMAND });
    // No sheet is opened beside it: the sheet is told that it has gone, and nothing changes.
    const refused = sheetOf();
    expect([over.open(POLL, refused.sheet, "escape-reply"), refused.ended(), over.kind(), moves()]).toEqual([false, 1, "confirm", 0]);
    asked.prompt = null;
    // A sheet opens over its question, in place of any that is open.
    const first = sheetOf(), second = sheetOf("no-then-chat");
    expect([over.open(POLL, first.sheet, "escape-reply"), over.kind(), over.covers(), moves()]).toEqual([true, "sheet", true, 1]);
    expect([over.open(POLL, second.sheet, "escape-chat"), first.ended(), second.ended(), moves()]).toEqual([true, 1, 0, 2]);
    expect(over.drawn([POLL], false).sheet).toMatchObject({ kind: "no-then-chat", itemId: POLL.id, positron: false, opener: "escape-chat" });
    // A confirmation hera asks for meanwhile is not drawn over the sheet John writes in. Left to the record alone it would be
    // drawn once the sheet has gone; the screen says `behind` when hera asks, which cancels it (the next case but three).
    asked.prompt = CONTROL;
    expect([over.kind(), over.drawn([POLL], false).prompt]).toEqual(["sheet", null]);
    over.close();
    expect([second.ended(), over.kind(), over.drawn([POLL], false)]).toEqual([1, "confirm", { sheet: null, prompt: CONTROL }]);
    // No question, no sheet.
    asked.prompt = null;
    const none = sheetOf();
    expect([over.open(null, none.sheet, null), none.ended(), over.covers()]).toEqual([false, 1, false]);
  });

  it("aSheetIsItsQuestionsAndIsDrawnForNoOther", () => {
    const { over, moves } = world();
    const reply = sheetOf();
    expect(over.open(POLL, reply.sheet, "escape-reply")).toBe(true);
    const open = over.drawn([SHARD, POLL], false).sheet!;
    expect([open.itemId, over.isOpen(open), over.standing]).toEqual([POLL.id, true, open]);
    // The drawing that pins the question no more draws no sheet, and lets go of it for good: no cell changes, since that drawing is the one without it.
    expect([over.drawn([SHARD], false), reply.ended(), over.covers(), over.standing, over.isOpen(open), moves()]).toEqual([{ sheet: null, prompt: null }, 1, false, null, false, 1]);
    // It does not come back when its question is pinned again.
    expect(over.drawn([POLL], false).sheet).toBeNull();
    // A sheet that is open and not drawn yet is not the one a send key sends.
    const later = sheetOf();
    over.open(POLL, later.sheet, null);
    expect(over.standing).toBeNull();
    expect(over.standing).toBeNull();
    expect(over.drawn([POLL], false).sheet).toBe(over.standing);
    expect(over.standing).not.toBeNull();
  });

  it("underTheRootsCoverNothingIsDrawnAndEverythingIsClosed", () => {
    const { over, asked, cancels, moves } = world();
    const reply = sheetOf();
    over.open(POLL, reply.sheet, "escape-reply");
    asked.prompt = COMMAND;
    // The drawing under the cover: no sheet, which is let go of, and no confirmation, above which the browser would draw a dialog.
    expect([over.drawn([POLL], true), reply.ended(), cancels()]).toEqual([{ sheet: null, prompt: null }, 1, 0]);
    // The cover came: the confirmation is cancelled, through the model, whose composer keeps its text.
    over.covered();
    expect([cancels(), asked.prompt, over.kind(), over.covers()]).toEqual([1, null, "none", false]);
    // Neither comes back when the cover goes.
    expect(over.drawn([POLL], false)).toEqual({ sheet: null, prompt: null });
    // A cover over a chat with nothing over it changes nothing, as often as it is told.
    const before = moves();
    over.covered();
    over.covered();
    expect([cancels(), moves()]).toEqual([1, before]);
    // A sheet open when the cover comes is closed by the cover itself, with no drawing between.
    const second = sheetOf();
    over.open(POLL, second.sheet, null);
    over.covered();
    expect([second.ended(), over.covers(), moves()]).toEqual([1, false, before + 2]);
  });

  it("aPurgeClosesAPositronQuestionsSheetAndNoOther", () => {
    const { over, asked, cancels, purge, hearing } = world();
    const shard = sheetOf();
    expect(over.open(SHARD, shard.sheet, "escape-reply")).toBe(true);
    expect(over.drawn([SHARD], false).sheet?.positron).toBe(true);
    purge();
    // Before anything is drawn again: nothing stands over the chat, and the sheet was told it went.
    expect([over.covers(), over.standing, shard.ended()]).toEqual([false, null, 1]);
    // A sheet over a question that is no Positron item stays through a purge, and so does the confirmation: both are John's own words.
    const plain = sheetOf();
    over.open(POLL, plain.sheet, null);
    purge();
    expect([over.kind(), over.drawn([POLL], false).sheet?.itemId, plain.ended()]).toEqual(["sheet", POLL.id, 0]);
    over.close();
    asked.prompt = COMMAND;
    purge();
    expect([over.kind(), cancels()]).toEqual(["confirm", 0]);
    // A record whose screen has gone hears no purge, and holds no sheet; the confirmation is the model's still, which a screen that goes cancels nothing of.
    const last = sheetOf();
    asked.prompt = null;
    over.open(POLL, last.sheet, null);
    expect(hearing()).toBe(1);
    over.gone();
    expect([hearing(), last.ended(), over.covers(), cancels()]).toEqual([0, 1, false, 0]);
  });

  // The fix wave's m26. A confirmation that waited behind a sheet would be drawn, when the sheet went, where the sheet stood,
  // with its Send live: its wait is counted from the moment hera asked, long past by then. So it does not wait: the screen
  // says `behind` when hera asks, and a confirmation that stands behind a sheet is cancelled, as under the cover: the composer
  // keeps its text, and John sends again.
  it("aConfirmationAskedBehindASheetIsCancelled", () => {
    const { over, asked, cancels, moves } = world();
    // Nothing stands over the chat; and a confirmation with no sheet over it is the one John reads: neither is touched.
    over.behind();
    asked.prompt = COMMAND;
    over.behind();
    expect([cancels(), over.kind(), over.drawn([POLL], false).prompt]).toEqual([0, "confirm", COMMAND]);
    asked.prompt = null;
    // A sheet with nothing asked behind it stays as it is.
    const reply = sheetOf();
    over.open(POLL, reply.sheet, "escape-reply");
    over.behind();
    expect([cancels(), over.kind(), reply.ended()]).toEqual([0, "sheet", 0]);
    // hera asks while the sheet stands: the confirmation is cancelled through the model, and the sheet stays, John's text in it.
    asked.prompt = CONTROL;
    const before = moves();
    over.behind();
    expect([cancels(), asked.prompt, over.kind(), reply.ended(), moves()]).toEqual([1, null, "sheet", 0, before]);
    // Once the sheet goes, nothing comes into its place.
    over.close();
    expect([over.kind(), over.drawn([POLL], false)]).toEqual(["none", { sheet: null, prompt: null }]);
    over.behind();
    expect(cancels()).toBe(1);
  });

  it("escapeClosesTheSheetFirstThenCancelsTheConfirmation", () => {
    const { over, asked, cancels } = world();
    expect(over.shut()).toBe(false);
    const reply = sheetOf();
    over.open(POLL, reply.sheet, null);
    asked.prompt = COMMAND;
    expect([over.shut(), reply.ended(), cancels(), over.kind()]).toEqual([true, 1, 0, "confirm"]);
    expect([over.shut(), cancels(), over.kind()]).toEqual([true, 1, "none"]);
    expect([over.shut(), cancels()]).toEqual([false, 1]);
  });
});
