// The stream a hidden page still listens to (J224; the design, 7.4's note
// of 2026-12-14). John's word: "when that page is loaded and running in
// Firefox, I will receive notifications about new inbox entries when they
// appear." A hidden page's engine gives its stream up (sync.ts), so a
// background tab learned of no row and could raise nothing. While the
// switch of the page's own notifications is on, and only then, a hidden
// page follows the stream by this listener instead, for one thing: to learn
// which items come and go, so that the notifier can raise and close their
// notifications (core/notifyHere.ts).
//
// It is no engine, and the engine is not told of it. It writes nothing: no
// cache, no cursor, no store. It reports nothing but the item snapshots the
// stream brings, each as it came, to a caller that keeps them in memory in
// their withheld form (the session's `peek`). It reads no message of a
// chat, no hold, no roster, no counts, no health and no fleet frame, sets
// no state and no connection, and counts nothing it could not read. So when
// the page is shown again the engine begins exactly where it stood when
// the page was hidden, as it does today: it syncs from its own cursor, and
// hera's log brings it every event this listener looked at, which the
// session then takes by its one path, with the holds and the messages
// between them. Nothing is taken twice into a store, and no write the page
// tracks is settled by anything but the engine's own events.
//
// The stream is asked from the cursor of the page's cache as it stands when
// the listener starts, and from then on from the last event it has seen
// itself. A cache with no cursor yet, which no sync has filled, is not
// listened from at all. hera's stream first replays what the log holds after that cursor,
// and then says the counts, in every stream (C2.4; the gateway's
// `_send_live`: the counts and the health "follow the replay"): so what
// comes before a stream's first `counts` frame, or before its first comment,
// is what the page would have found at a sync, and is reported as not live;
// what comes after is reported as live. A live arrival raises its
// notification at once. The replay of the first stream raises nothing; the
// rows that a later stream replays, those of the gap since the stream
// before it ended, are gathered and raised when that replay is over, as a
// catch-up's are (core/notifyHere.ts; the session's `peekBegan`).
//
// A stream that ends is asked again after reconnect.ts's delay, as the
// engine's is, with no sync between: nothing is kept that a sync would
// mend. Two refusals end the listening until it is started anew, at the
// page's next hiding: 410, a cursor hera's log no longer reaches, which the
// engine's resync mends when the page is shown; and 403, a device hera no
// longer takes, which is the engine's to act on then. Nothing of such a
// failure, of the network's or of hera's, is told to anyone: the page's
// fault is the engine's to set, when the page is shown.
//
// What the listening itself throws is another matter: a clock or a timer of
// the page's that throws, an error of this file's own. That ends the
// listening, is handed to `onFault`, once, and leaves the listener as one
// that does not listen, so that it reads so and its next start begins anew
// (the audit of 2026-12-16, finding 5: until then it was dropped, the
// listener read as listening for the rest of that hiding, and nothing said
// why no row raised).
import type { Item } from "../wire/item";
import { ReconnectPolicy } from "./reconnect";
import { decodeFrame } from "./sse";
import type { SseOutput, StreamFrame } from "./sse";
import { followStream } from "./stream";
import type { StreamDeps } from "./stream";

export interface ListenDeps extends StreamDeps {
  // Resolves after `ms`, and rejects when `signal` aborts.
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  // The seq the first stream is asked after: the cursor of the page's cache as it stands.
  cursor: () => Promise<number>;
  // An item snapshot the stream brought, as it came; `live` is false for one of a stream's replay.
  onItem: (item: Item, live: boolean) => void;
  // hera is heard live, the replay of a stream being over; and heard no more, that stream having ended.
  onHeard: (live: boolean) => void;
  // What a listening threw that no stream's end accounts for: it has ended, and the listener listens no more until it is started again.
  onFault: (error: unknown) => void;
}

// The seq a frame's `id:` spells: a whole number in decimal digits; null for no id and for any other text.
function seqOf(id: string | null): number | null {
  if (id === null || !/^[0-9]+$/.test(id)) return null;
  const seq = Number(id);
  return Number.isSafeInteger(seq) ? seq : null;
}

export class StreamListener {
  readonly #deps: ListenDeps;
  // The signal of the listening that runs; null while none does.
  #running: AbortController | null = null;

  constructor(deps: ListenDeps) {
    const { client, now, setTimeout, clearTimeout, sleep, cursor, onItem, onHeard, onFault } = deps;
    // The page's own timers refuse to run as members of another object: each function is called by its own name.
    this.#deps = {
      client, now: () => now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id), sleep: (ms, signal) => sleep(ms, signal),
      cursor: () => cursor(), onItem: (item, live) => onItem(item, live), onHeard: (live) => onHeard(live), onFault: (error) => onFault(error),
    };
  }

  // Whether a listening runs, one that gave up for a refusal among them: it is over only once it is stopped, or once it has thrown.
  get listening(): boolean {
    return this.#running !== null;
  }

  // Begins to listen. One that listens already goes on as it is.
  start(): void {
    if (this.#running !== null) return;
    const running = new AbortController();
    this.#running = running;
    void this.#follow(running.signal).catch((error: unknown) => this.#threw(running, error));
  }

  // The listening of `running` threw: it is over. Nothing more of it is reported, the listener listens no more where that listening
  // was the one that ran (one begun since stands), and the error is told, unless the listening had been stopped already: what a
  // stopped one throws on its way out is told to no one.
  #threw(running: AbortController, error: unknown): void {
    const stopped = running.signal.aborted;
    running.abort();
    if (this.#running === running) this.#running = null;
    if (stopped) return;
    try {
      this.#deps.onFault(error);
    } catch {
      // Nothing is left to tell.
    }
  }

  // Ends the listening, at once: the stream is given up, and nothing more is reported.
  stop(): void {
    this.#running?.abort();
    this.#running = null;
  }

  // The streams of one listening, one after another, a delay between two.
  async #follow(signal: AbortSignal): Promise<void> {
    const { cursor, sleep, onItem, onHeard } = this.#deps;
    const delays = new ReconnectPolicy();
    let after: number;
    try {
      after = await cursor();
    } catch {
      // A cache that cannot be read gives no place to listen from.
      return;
    }
    // Nor does a cache no sync has filled, whose cursor is 0: hera answers that cursor with every event she ever wrote (sync.ts, "No replay
    // of the past"), and the page has no rows yet to tell a new one from.
    if (after <= 0) return;
    while (!signal.aborted) {
      let live = false;
      // What the caller's listener throws ends nothing here.
      const tell = (said: () => void): void => {
        if (signal.aborted) return;
        try {
          said();
        } catch {
          // The caller's own.
        }
      };
      const heard = (): void => {
        if (live) return;
        live = true;
        tell(() => onHeard(true));
      };
      const onOutput = async (output: SseOutput): Promise<void> => {
        // A comment is hera's keepalive, of a round that sent nothing: the replay is over.
        if (output.kind === "comment") return heard();
        let frame: StreamFrame;
        try {
          frame = decodeFrame(output.message);
        } catch {
          // A frame that cannot be read is passed over; the next stream is asked after it where it names its seq.
          after = Math.max(after, seqOf(output.message.id) ?? after);
          return;
        }
        if (frame.kind === "counts") return heard();
        if (frame.kind !== "event") return;
        const { seq, payload } = frame.event;
        if (seq <= after) return;
        after = seq;
        if (payload.type === "item") tell(() => onItem(payload.item, live));
      };
      const end = await followStream(this.#deps, after, () => undefined, onOutput, signal);
      if (live) tell(() => onHeard(false));
      if (signal.aborted) return;
      if (!end.opened && end.error.kind === "refused" && (end.error.status === 410 || end.error.status === 403)) return;
      try {
        await sleep(delays.delayMs(end.opened ? end.livedMs : null), signal);
      } catch {
        return;
      }
    }
  }
}
