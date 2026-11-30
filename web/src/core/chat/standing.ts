// The refusals of a chat's send that do not end by themselves: hera's three
// switches, each a 503 with a code of its own (C11.1). `writes_disabled` is
// the kill switch, which only hera's terminal clears; `breaker_tripped` the
// breaker, reset there too; and `router_drift` a write path paused until
// John approves the router's copy. While one of them stands against a chat,
// its composer says the reason before John types, and Send is off
// (chat/model.ts): a message typed there would be refused as the last was.
//
// What stands is said from two things, and never from a guess at what hera
// would do:
//
// - The health hera last sent (C10.1 `writes`). The kill switch and the
//   breaker refuse every write, a chat's message among them, so either one
//   read there stands against every chat at once, with no send refused yet.
// - A refusal hera gave a chat's send on this page. Which path a chat's
//   message takes, and whether that path needs the router at all, is hera's
//   to say and may change with its build, so a paused path stands against a
//   chat only once hera has refused a send by it: against the chats of that
//   route, the path's own name (C10.1's `discussion` and `conductor`).
//
// A refusal that was learned is no longer held to once hera's word changes:
// it is kept while the health shows what it named, the switch on or the
// path among the paused, and goes when a health that showed it shows it no
// longer; one no health has shown is kept only while the health's `writes`
// and `router_copy` are what they were when it was learned. So an approval,
// a resumption or a reset lets the next send go. The session forgets them
// all when its connection comes back, since a gateway that was restarted
// may refuse nothing of what it did (`forget`). Nothing here is stored: a
// page loaded anew has learned nothing.
//
// The reason shown is hera's own line where a refusal brought one, and for
// a switch read from the health alone the page's own line for it.
import { answersPaused, answersPausedBreaker } from "../lines";
import type { Health } from "../wire/health";
import { isHerasOwn } from "../wire/refusal";
import type { Refusal } from "../wire/refusal";

const SWITCH = "writes_disabled", BREAKER = "breaker_tripped", DRIFT = "router_drift";

// What a refusal learned is kept under: the code, and for a paused path its name too.
const driftOf = (path: string): string => DRIFT + ":" + path;

// The path hera's refusal names (`args.path`), or null.
function pathNamed(refusal: Refusal): string | null {
  const args = refusal.error.args;
  if (args === null || typeof args !== "object" || Array.isArray(args)) return null;
  const path = args["path"];
  return typeof path === "string" ? path : null;
}

// What of `health` a learned refusal is held against, as one text.
function stateOf(health: Health | null): string {
  return health === null ? "" : JSON.stringify([health.writes, health.router_copy]);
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

  // hera refused a send of a chat whose route is `route` with `status` and
  // `refusal`: one of the three switches' 503s is learned, a paused path's
  // under the path the refusal names, else under the chat's route. Any
  // other refusal is of that message or that moment, and is not kept.
  note(refusal: Refusal, status: number, route: string | null): void {
    if (status !== 503 || !isHerasOwn(refusal)) return;
    const code = refusal.error.code;
    const path = code === DRIFT ? pathNamed(refusal) ?? route : null;
    const key = code === SWITCH || code === BREAKER ? code : path === null ? null : driftOf(path);
    if (key !== null) this.#learned.set(key, { reason: refusal.error.reason, state: stateOf(this.#health()), shown: false });
  }

  // Why a send of a chat whose route is `route` would be refused now, as far
  // as hera has said, or null: the kill switch, then the breaker, then the
  // route's paused path.
  reason(route: string | null): string | null {
    const health = this.#health(), writes = health?.writes ?? null, state = stateOf(health);
    const killed = writes?.kill_switch === true, tripped = writes?.breaker.tripped === true;
    const paused = new Set((writes?.paused ?? []).map((one) => driftOf(one.path)));
    for (const [key, learned] of [...this.#learned]) {
      const shown = key === SWITCH ? killed : key === BREAKER ? tripped : paused.has(key);
      if (shown) learned.shown = true;
      else if (learned.shown || learned.state !== state) this.#learned.delete(key);
    }
    const switched = this.#learned.get(SWITCH)?.reason ?? (killed ? answersPaused : null);
    if (switched !== null) return switched;
    const broken = this.#learned.get(BREAKER)?.reason ?? (tripped ? answersPausedBreaker : null);
    if (broken !== null) return broken;
    return route === null ? null : this.#learned.get(driftOf(route))?.reason ?? null;
  }

  // Nothing learned is held to any longer.
  forget(): void {
    this.#learned.clear();
  }
}
