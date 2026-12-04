// The review of the answers not sent as its sheet keeps it (S9.5; the
// design, 7.5; the screens' review, U15 and N4): the whole sheet waits from a
// press until a settle after the list was drawn anew, the answer acted on is
// never drawn with live buttons, a rejected Send lands in the sheet's line,
// and a sheet that has gone closes nothing. The tests are this plan's own,
// over a flow the test scripts and the clock it moves.
import { describe, expect, it } from "vitest";
import type { FlowResult } from "../../../src/core/item/answerFlow";
import { SETTLE_MS } from "../../../src/core/settle";
import type { OutboxEntry } from "../../../src/core/store/outbox";
import { Review } from "../../../src/core/stream/review";
import type { ReviewState } from "../../../src/core/stream/review";
import { TestClock, settle } from "../../support/clock";

const POLL = "qna:2b3b5c56de32", PERMISSION = "qna:9f3c0d1e2a4b", NOTICE = "page:0123456789abcdef0123456789abcdef";
const FIRST = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", SECOND = "5d3a0b2f-9c4e-4a7b-8d2f-3e4a5b6c7d8e", THIRD = "6e4b1c3a-0d5f-4b8c-9e3a-4f5b6c7d8e9f";

const entry = (id: string, target: string): OutboxEntry => ({ id, kind: "answer", target, key: "2", condition: null, path: "screen", digest: "0".repeat(64), text: null,
  title: "ares-pipeline", run: "blocking", given_at: "2026-11-07T22:02:00.000Z", hold_ms: 3000, shown_message_id: null });

// A call the test lets end when it chooses.
interface Gate<T> { promise: Promise<T>; resolve: (value: T) => void; reject: (error: Error) => void }
function gate<T>(): Gate<T> {
  let resolve: (value: T) => void = () => undefined, reject: (error: Error) => void = () => undefined;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

// A review over an outbox of `held`, whose calls the test ends by hand where
// it sets a gate; every state the sheet was given to draw, and the calls made.
function bench(held: OutboxEntry[]) {
  const clock = new TestClock();
  const outbox = [...held];
  const calls: string[] = [], states: ReviewState[] = [];
  let closed = 0;
  // Each close as the review asked for it: whether it followed hera's answer to a Send (`late`).
  const lates: boolean[] = [];
  const gates: { send: Gate<FlowResult> | null; discard: Gate<void> | null; review: Gate<OutboxEntry[]> | null } = { send: null, discard: null, review: null };
  const review = new Review({
    flow: {
      review: () => {
        calls.push("review");
        return gates.review === null ? Promise.resolve([...outbox]) : gates.review.promise;
      },
      sendReviewed: (id) => {
        calls.push("send " + id);
        return gates.send === null ? Promise.resolve<FlowResult>({ type: "held", holdId: "h" }) : gates.send.promise;
      },
      discardReviewed: (id) => {
        calls.push("discard " + id);
        return gates.discard === null ? Promise.resolve() : gates.discard.promise;
      },
    },
    setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
    onEmpty: (late) => {
      closed += 1;
      lates.push(late);
    },
  });
  review.state.subscribe((state) => states.push(state));
  // The outbox without the answer `id`, as a Send that hera took or a Discard leaves it.
  const leave = (id: string): void => {
    outbox.splice(outbox.findIndex((one) => one.id === id), 1);
  };
  return { clock, review, calls, states, gates, leave, closed: () => closed, lates, ids: () => review.state.get().entries.map((one) => one.id) };
}

// A review opened on `held`, its first listing settled.
async function opened(held: OutboxEntry[]) {
  const b = bench(held);
  await b.review.open();
  await b.clock.advance(SETTLE_MS);
  b.states.length = 0;
  return b;
}

const THREE = [entry(FIRST, POLL), entry(SECOND, PERMISSION), entry(THIRD, NOTICE)];
// As the sheet lists them: the outbox keeps its answers oldest first, and the sheet shows the newest first (J94).
const SHOWN = [...THREE].reverse();

describe("the review of the answers not sent, as its sheet keeps it (U15, N4)", () => {
  // The sheet comes under the finger that pressed the outbox's row of the stream: its
  // buttons wait as it opens, and until a settle after its list was drawn.
  it("theSheetOpensWaitingAndItsFirstListSettles", async () => {
    const b = bench(THREE);
    expect(b.review.state.get()).toEqual({ entries: [], waiting: true, line: null });
    await b.review.open();
    expect([b.ids(), b.review.state.get().waiting]).toEqual([[THIRD, SECOND, FIRST], true]);
    await b.clock.advance(SETTLE_MS - 1);
    expect(b.review.state.get().waiting).toBe(true);
    await b.clock.advance(1);
    expect(b.review.state.get()).toEqual({ entries: SHOWN, waiting: false, line: null });
    // An outbox with nothing to review closes nothing as the sheet opens.
    const empty = bench([]);
    await empty.review.open();
    expect(empty.closed()).toBe(0);
  });

  // Discard needs no network: the list is drawn anew some milliseconds after
  // the tap, and a neighbour takes the place of the answer discarded, the one
  // above it under 700 and the one below it from 700. Every entry's buttons
  // wait from the press until the settle after that drawing.
  it("theWholeSheetWaitsFromAPressUntilTheSettleAfterTheListWasDrawnAnew", async () => {
    const b = await opened(THREE);
    b.gates.discard = gate<void>();
    b.gates.review = gate<OutboxEntry[]>();
    const acting = b.review.discard(SECOND);
    // At the press, before anything is asked of the flow's answer: the sheet waits.
    expect([b.review.state.get().waiting, b.calls]).toEqual([true, ["review", "discard " + SECOND]]);
    b.leave(SECOND);
    b.gates.discard.resolve();
    await settle();
    // The act is over and the outbox is being read: the answer acted on is still listed, and nothing is live.
    expect([b.ids(), b.review.state.get().waiting, b.calls.at(-1)]).toEqual([[THIRD, SECOND, FIRST], true, "review"]);
    b.gates.review.resolve([THREE[0]!, THREE[2]!]);
    await acting;
    // The list is drawn anew, in the one change that takes the answer out, and still waits.
    expect([b.ids(), b.review.state.get().waiting]).toEqual([[THIRD, FIRST], true]);
    await b.clock.advance(SETTLE_MS - 1);
    expect(b.review.state.get().waiting).toBe(true);
    await b.clock.advance(1);
    expect(b.review.state.get().waiting).toBe(false);
    // From the press to the settle's end, no state the sheet was given to draw had a live button.
    expect(b.states.map((state) => state.waiting)).toEqual([...b.states.slice(0, -1).map(() => true), false]);
    expect(b.states.filter((state) => state.entries.length === 2).map((state) => state.waiting)).toEqual([true, false]);
    expect(b.closed()).toBe(0);
  });

  it("aPressWhileTheSheetWaitsStartsNothing", async () => {
    const b = await opened(THREE);
    b.gates.send = gate<FlowResult>();
    const first = b.review.send(FIRST);
    await b.review.send(SECOND);
    await b.review.discard(SECOND);
    await b.review.discard(FIRST);
    expect(b.calls).toEqual(["review", "send " + FIRST]);
    b.leave(FIRST);
    b.gates.send.resolve({ type: "held", holdId: "h" });
    await first;
    // The second tap of a double tap, on the neighbour that moved into place, inside the settle time: nothing.
    await b.review.send(SECOND);
    await b.review.discard(SECOND);
    await b.clock.advance(SETTLE_MS - 1);
    await b.review.discard(THIRD);
    expect([b.calls, b.ids()]).toEqual([["review", "send " + FIRST, "review"], [THIRD, SECOND]]);
    // Once it has settled, a press is taken again.
    await b.clock.advance(1);
    await b.review.discard(THIRD);
    expect(b.calls.slice(3)).toEqual(["discard " + THIRD, "review"]);
  });

  it("whatASendCameToStandsInTheSheetsLine", async () => {
    const b = await opened(THREE);
    const sent = async (result: FlowResult): Promise<string | null> => {
      b.gates.send = gate<FlowResult>();
      const acting = b.review.send(FIRST);
      b.gates.send.resolve(result);
      await acting;
      await b.clock.advance(SETTLE_MS);
      return b.review.state.get().line;
    };
    expect(await sent({ type: "refused", line: "Item changed: look again." })).toBe("Item changed: look again.");
    expect(await sent({ type: "queued" })).toBe("Queued: sends when hera answers");
    expect(await sent({ type: "uncertain", line: "Not confirmed: check the pane." })).toBe("Not confirmed: check the pane.");
    // A Discard leaves the line as it stands; and hera's taking an answer leaves none.
    await b.review.discard(THIRD);
    await b.clock.advance(SETTLE_MS);
    expect(b.review.state.get().line).toBe("Not confirmed: check the pane.");
    expect(await sent({ type: "held", holdId: "h" })).toBeNull();
  });

  // N4: a Send or a Discard that is rejected was left unhandled, and the list
  // was not read again. The rejection lands in the sheet's line, the list is
  // read all the same, and the sheet settles as after any act.
  it("aRejectedSendLandsInTheSheetsLineAndTheListIsReadAllTheSame", async () => {
    for (const act of ["send", "discard"] as const) {
      const b = await opened(THREE);
      const failing = act === "send" ? (b.gates.send = gate<FlowResult>()) : (b.gates.discard = gate<void>());
      const acting = act === "send" ? b.review.send(SECOND) : b.review.discard(SECOND);
      failing.reject(new Error("the store is gone"));
      await expect(acting).resolves.toBeUndefined();
      expect([b.review.state.get(), b.calls], act).toEqual([{ entries: SHOWN, waiting: true, line: "Store could not be read." }, ["review", act + " " + SECOND, "review"]]);
      await b.clock.advance(SETTLE_MS);
      expect(b.review.state.get().waiting, act).toBe(false);
    }
    // A reading that is rejected keeps the list as it stood, and says so in the same line.
    const b = await opened(THREE);
    b.gates.review = gate<OutboxEntry[]>();
    const acting = b.review.discard(FIRST);
    b.gates.review.reject(new Error("the store is gone"));
    await expect(acting).resolves.toBeUndefined();
    expect(b.review.state.get()).toEqual({ entries: SHOWN, waiting: true, line: "Store could not be read." });
    await b.clock.advance(SETTLE_MS);
    expect([b.review.state.get().waiting, b.closed()]).toEqual([false, 0]);
  });

  it("theSheetIsClosedOnceNothingIsLeftAndASheetThatWentClosesNothing", async () => {
    const b = await opened([entry(FIRST, POLL)]);
    b.leave(FIRST);
    await b.review.discard(FIRST);
    expect([b.ids(), b.closed(), b.review.state.get().waiting]).toEqual([[], 1, true]);
    // A Discard asks nothing of the network, and its close comes in the turn of his press: it is not late. A Send waits for hera's answer, and
    // the sheet closes by her word, some time after his press: the close says so, for the list it uncovers to hold its rows as one that came by
    // no press of his (stream/stillness.ts, `cameUnasked`; the lead's ruling of 2026-12-03).
    expect(b.lates).toEqual([false]);
    const sent = await opened([entry(FIRST, POLL)]);
    sent.gates.send = gate<FlowResult>();
    const sending = sent.review.send(FIRST);
    await settle();
    expect(sent.closed()).toBe(0);
    sent.leave(FIRST);
    sent.gates.send.resolve({ type: "held", holdId: "h" });
    await sending;
    expect([sent.ids(), sent.closed(), sent.lates]).toEqual([[], 1, [true]]);
    // N4: the sheet was closed while its act was out, and the filter or a row's menu opened since: the late reading closes nothing, and draws nothing.
    const late = await opened([entry(FIRST, POLL)]);
    late.gates.send = gate<FlowResult>();
    const acting = late.review.send(FIRST);
    late.review.gone();
    late.leave(FIRST);
    late.gates.send.resolve({ type: "held", holdId: "h" });
    await acting;
    expect([late.closed(), late.states.length]).toEqual([0, 1]);
    // A sheet that goes while it settles leaves no timer to draw it again.
    const settling = await opened(THREE);
    settling.leave(THIRD);
    await settling.review.discard(THIRD);
    const drawn = settling.states.length;
    settling.review.gone();
    await settling.clock.advance(SETTLE_MS * 10);
    expect([settling.states.length, settling.review.state.get().waiting]).toEqual([drawn, true]);
    // And one that went before its first listing came draws nothing either.
    const early = bench(THREE);
    early.gates.review = gate<OutboxEntry[]>();
    const opening = early.review.open();
    early.review.gone();
    early.gates.review.resolve(THREE);
    await opening;
    await early.clock.advance(SETTLE_MS);
    expect([early.ids(), early.states.length]).toEqual([[], 0]);
  });
});
