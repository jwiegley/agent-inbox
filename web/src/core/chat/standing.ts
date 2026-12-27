// The refusals of a chat's send that do not end by themselves: hera's two
// switches, each a 503 with a code of its own (C11.1). `writes_disabled` is
// the kill switch, which only hera's terminal clears, and `breaker_tripped`
// the breaker, reset there too. While one of them stands, a chat's composer
// says the reason before John types, and Send is off (chat/model.ts): a
// message typed there would be refused as the last was.
//
// What stands is said from two things, and never from a guess at what hera
// would do: the health hera last sent (C10.1 `writes`), either switch read
// there standing against every chat at once with no send refused yet; and a
// refusal hera gave a chat's send on this page.
//
// A refusal that was learned is no longer held to once hera's word changes:
// it is kept while the health shows the switch on, and goes when a health
// that showed it shows it no longer; one no health has shown is kept only
// while the health's `writes` are what they were when it was learned. So a
// reset lets the next send go. The session forgets them all when its
// connection comes back, since a gateway that was restarted may refuse
// nothing of what it did (`forget`). Nothing here is stored: a page loaded
// anew has learned nothing.
//
// The reason shown is hera's own line where a refusal brought one, and for
// a switch read from the health alone the page's own line for it.
import { answersPaused, answersPausedBreaker } from "../lines";
import type { Health } from "../wire/health";
import { isHerasOwn } from "../wire/refusal";
import type { Refusal } from "../wire/refusal";

const SWITCH = "writes_disabled", BREAKER = "breaker_tripped";

// What of `health` a learned refusal is held against, as one text.
function stateOf(health: Health | null): string {
  return health === null ? "" : JSON.stringify(health.writes);
}

interface Learned {
  // hera's line, as it stood in the refusal.
  reason: string;
  // The health's state when it was learned.
  state: string;
  // Whether a health has shown what it names since.
  shown: boolean;
}

export class StandingRefusals {
  readonly #health: () => Health | null;
  readonly #learned = new Map<string, Learned>();

  // `health` gives the health hera last sent, null before any.
  constructor(health: () => Health | null) {
    this.#health = health;
  }

  // hera refused a chat's send with `status` and `refusal`: one of the two
  // switches' 503s is learned. Any other refusal is of that message or that
  // moment, and is not kept.
  note(refusal: Refusal, status: number): void {
    if (status !== 503 || !isHerasOwn(refusal)) return;
    const code = refusal.error.code;
    if (code === SWITCH || code === BREAKER) this.#learned.set(code, { reason: refusal.error.reason, state: stateOf(this.#health()), shown: false });
  }

  // Why a chat's send would be refused now, as far as hera has said, or
  // null: the kill switch, then the breaker.
  reason(): string | null {
    const health = this.#health(), writes = health?.writes ?? null, state = stateOf(health);
    const killed = writes?.kill_switch === true, tripped = writes?.breaker.tripped === true;
    for (const [key, learned] of [...this.#learned]) {
      const shown = key === SWITCH ? killed : tripped;
      if (shown) learned.shown = true;
      else if (learned.shown || learned.state !== state) this.#learned.delete(key);
    }
    const switched = this.#learned.get(SWITCH)?.reason ?? (killed ? answersPaused : null);
    if (switched !== null) return switched;
    return this.#learned.get(BREAKER)?.reason ?? (tripped ? answersPausedBreaker : null);
  }

  // Nothing learned is held to any longer.
  forget(): void {
    this.#learned.clear();
  }
}
