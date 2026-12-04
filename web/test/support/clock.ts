// Time for the tests: a clock a test moves by hand, and the wait for what the
// code under test is still doing. A test never sleeps for an effect and never
// uses Vitest's fake timers, which stall fake-indexeddb; a module that waits is
// handed this clock's functions, and the test advances it.
import { createHook } from "node:async_hooks";
import { T0 } from "./keys";

// What is on its way outside the promises' own queue: each task that
// setImmediate holds, which is how fake-indexeddb runs its transactions in
// Node, and each job WebCrypto has given to its threads (a digest, a
// signature, a key). Node names every such job's kind in capitals ending in
// REQUEST, as HASHREQUEST and SIGNREQUEST, and no other resource so. An entry
// leaves when its callback begins, or when it is cleared.
//
// But for one kind, which is not counted: a draw of random bytes
// (RANDOM_DRAW). `crypto.getRandomValues` and `crypto.randomUUID`, the only
// draws the page makes, run their job in the caller's own turn: it is done
// when they return, it has no callback, and Node tells of its end only when
// the garbage collector takes the job's object. Counted, each draw kept
// `settle` turning the loop until a collection happened to run: about a
// quarter of a second after every signed request, whose nonce is one draw,
// longer on a loaded machine, and never the same twice. A test with some
// dozens of requests spent seconds so, and under load the suite's 20 s
// (found 2026-12-04, by counting the loop's turns in flowOutbox's
// `aProxysAnswerNeverRemovesAnEntryFromTheOutbox`: 82,970 of them, against
// some 900 tasks of the code under test). Of every job the page starts
// (a digest, a signature and its check, a key's making and its export) this
// is the one that does not call back, read from Node 22 itself; a key's
// import starts none.
const RANDOM_DRAW = "RANDOMBYTESREQUEST";
const onItsWay = new Set<number>();
// True while settle makes its own turn of the loop, which is not work to wait for.
let ownTurn = false;

createHook({
  init(id, kind) {
    if ((kind === "Immediate" && !ownTurn) || (kind.endsWith("REQUEST") && kind !== RANDOM_DRAW)) onItsWay.add(id);
  },
  before(id) {
    onItsWay.delete(id);
  },
  destroy(id) {
    onItsWay.delete(id);
  },
}).enable();

// One turn of Node's loop: what setImmediate held runs, a finished job's
// callback too, and after each of them every promise that it settled.
function turn(): Promise<void> {
  return new Promise((resolve) => {
    ownTurn = true;
    setImmediate(resolve);
    ownTurn = false;
  });
}

// Waits until pending promises and fake-indexeddb's tasks have run, and
// WebCrypto's jobs with them: until nothing is on its way that could run
// another line of the code under test. It waits for no timer, since time is
// the test's to move, and for no promise that nothing will settle.
export async function settle(): Promise<void> {
  // After a turn every promise settled before it has run its reactions, so
  // what is left can only come from a task or a job, and those are counted.
  do {
    await turn();
  } while (onItsWay.size > 0);
}

interface Timer { readonly id: number; readonly due: number; readonly fn: () => void }

// A clock that stands still until a test advances it. Its functions are
// properties, so that they go by themselves wherever a module takes `now`,
// `setTimeout`, `clearTimeout` or `sleep`.
export class TestClock {
  #time: number;
  #nextId = 1;
  // In the order they were set, which is the order of two timers due at the same time.
  #timers: Timer[] = [];

  // `start` is S1's created, in milliseconds, unless given.
  constructor(start: number = T0) {
    this.#time = start;
  }

  // The time, in milliseconds since 1970.
  readonly now = (): number => this.#time;

  // Runs `fn` once the clock has been advanced `ms` from now, and returns the timer's id.
  readonly setTimeout = (fn: () => void, ms: number): unknown => {
    const id = this.#nextId;
    this.#nextId += 1;
    this.#timers.push({ id, due: this.#time + Math.max(0, ms), fn });
    return id;
  };

  // Clears the timer of that id; anything else, a timer that ran among it, is let be.
  readonly clearTimeout = (id: unknown): void => {
    this.#timers = this.#timers.filter((timer) => timer.id !== id);
  };

  // Resolves once the clock has been advanced `ms`. It rejects with an
  // AbortError, and leaves no timer, when `signal` aborts first or had aborted.
  readonly sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
    new Promise((resolve, reject) => {
      const stopped = (): DOMException => new DOMException("The sleep was aborted.", "AbortError");
      if (signal?.aborted === true) {
        reject(stopped());
        return;
      }
      const onAbort = (): void => {
        this.clearTimeout(timer);
        reject(stopped());
      };
      const timer = this.setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      signal?.addEventListener("abort", onAbort, { once: true });
    });

  // How many timers have neither run nor been cleared.
  get pending(): number {
    return this.#timers.length;
  }

  // Moves the time `ms` on, in steps: to each timer due within it, earliest
  // first, which then runs at its own time, and at last to the end. Before the
  // first step and after each timer it lets real promises, fake-indexeddb's
  // tasks and WebCrypto's jobs settle, so that work begun before the call has
  // set its timers at the time it began, and a timer set by what an earlier
  // one began runs in its turn when it is due within the same `ms`.
  async advance(ms: number): Promise<void> {
    const end = this.#time + ms;
    await settle();
    for (;;) {
      const next = this.#timers.reduce<Timer | null>((first, timer) => (timer.due <= end && (first === null || timer.due < first.due) ? timer : first), null);
      if (next === null) break;
      this.#time = Math.max(this.#time, next.due);
      this.clearTimeout(next.id);
      next.fn();
      await settle();
    }
    this.#time = end;
  }
}
