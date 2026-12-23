// What came of each line he sent a session at one press (`InboxSession.quickSay`): by a link of the fleet's summary, Resume or Why (J198,
// J199), and by Resume all (John's J266 of 2026-12-22: "One press resumes every blocked or paused goal, on all hosts, except those with a question
// waiting for you."), which presses the Resume of each line that has one, in one instant. One record of a pairing's, since the three places it is
// pressed from, the summary under an empty Inbox, the Fleet's head and the command palette, send the same sessions the same line: what one of them
// or a link has just sent, no other press of Resume all sends again, and the summary's lines say what came of a press wherever it was made.
//
// Which lines have a Resume is the summary's own rule (`glanceActs` of stream/glance.ts), and Resume all has none beside it: it takes those lines,
// less the sessions with a question open that waits for him and those just resumed (`resumable`). hera proves that each goal goes on, and sends the
// command again where the session dropped it (CC-234): the page sends it once.
//
// In memory alone, and no word of a session's is in it but hera's own reason for a refusal: no title, no line of a chat.
import * as L from "../lines";
import { Cell } from "../observe";
import { GLANCE_SAID_MS, GLANCE_SENDING, GLANCE_SENT } from "../stream/glance";
import type { GlanceAct, GlanceLine } from "../stream/glance";

// What a session's line says of the last press on one of its links, which sent `text`: on its way (`line` null, `done` false), taken (`done`), or why
// it did not go; when it was pressed; and what the goal said then and since when (`GlanceLine.goal`).
export interface Said { text: string; done: boolean; line: string | null; at: number; goal: string }

// What the last Resume all that no line of the summary speaks for came to: when it was pressed, to how many sessions it went, and how many of them
// hera took, null until each has been answered.
export interface AllSaid { at: number; of: number; sent: number | null }

export interface QuickSaysDeps {
  // Sends the session `text` at once, a command where `asCommand`: null once hera took it, else why it did not go (`InboxSession.quickSay`).
  say: (sessionId: string, text: string, asCommand: boolean) => Promise<string | null>;
  // What is said of a press whose sending threw: the connection's line.
  lost: () => string;
  // The Resume of each of `lines` did not go, as `why` says of them all, pressed by a Resume all that no line of the summary speaks for.
  notSent: (lines: readonly GlanceLine[], why: string) => void;
  // The page's clock, in milliseconds since 1970.
  now: () => number;
}

export class QuickSays {
  // What came of the last press of each session's line, by the session's id, told at each change.
  readonly said = new Cell<ReadonlyMap<string, Said>>(new Map());
  // And of the last Resume all from the Fleet's head or the palette (`resumeAll`); null before one.
  readonly all = new Cell<AllSaid | null>(null);
  // When each session was last sent a Resume that hera took, and what its goal said then: a Why pressed since has the line's word, and not this.
  readonly #resumed = new Map<string, { at: number; goal: string }>();
  readonly #deps: QuickSaysDeps;

  constructor(deps: QuickSaysDeps) {
    this.#deps = deps;
  }

  // What the line of the session `id` says of its last press at `nowMs`, for GLANCE_SAID_MS from the press; null where it says nothing of one.
  wordOf(id: string, nowMs: number): string | null {
    const one = this.#standing(id, nowMs);
    return one === null ? null : one.line ?? (one.done ? GLANCE_SENT : GLANCE_SENDING);
  }

  // Whether the link `act` of `line` takes a press at `nowMs`. None is taken while a word of the line is on its way; and the link whose word hera took
  // takes none while the line says so, but where the goal has moved since, which is another stop, or where the link says something else by now, as Why
  // does once he has written its question anew in Settings (J200).
  takes(line: GlanceLine, act: GlanceAct, nowMs: number): boolean {
    const one = this.#standing(line.id, nowMs);
    if (one === null || one.line !== null) return true;
    return one.done && (one.text !== act.text || one.goal !== line.goal);
  }

  // Sends the session of `line` what its link `act` says, at once: null once hera took it, else why it did not go. The line says it either way.
  async say(line: GlanceLine, act: GlanceAct): Promise<string | null> {
    const at = this.#deps.now();
    const put = (done: boolean, why: string | null): void => this.said.set(new Map(this.said.get()).set(line.id, { text: act.text, done, line: why, at, goal: line.goal }));
    put(false, null);
    const why = await this.#deps.say(line.id, act.text, act.asCommand).catch(() => this.#deps.lost());
    if (why === null && act.kind === "resume") this.#resumed.set(line.id, { at, goal: line.goal });
    put(why === null, why);
    return why;
  }

  // The lines of `lines` that Resume all takes at `nowMs`: each that has a Resume of its own which takes a press, but those of the sessions in
  // `asking`, which have a question open that waits for him, and of one just resumed, for as long as a line would say so and its goal has not moved.
  resumable(lines: readonly GlanceLine[], asking: ReadonlySet<string>, nowMs: number): GlanceLine[] {
    const justResumed = ({ id, goal }: GlanceLine): boolean => {
      const last = this.#resumed.get(id);
      return last !== undefined && last.goal === goal && nowMs - last.at <= GLANCE_SAID_MS;
    };
    return lines.filter((line) => {
      const act = resumeOf(line);
      return act !== undefined && !asking.has(line.id) && this.takes(line, act, nowMs) && !justResumed(line);
    });
  }

  // Resume all, pressed where the lines stand: each of `lines` is sent its own Resume, all in this turn, and says itself what came of it.
  resumeEach(lines: readonly GlanceLine[]): { line: GlanceLine; went: Promise<string | null> }[] {
    return lines.flatMap((line) => {
      const act = resumeOf(line);
      return act === undefined ? [] : [{ line, went: this.say(line, act) }];
    });
  }

  // Resume all, pressed where no line of the summary stands to speak for it, in the Fleet's head or from the palette: the same, and what it came to is
  // said once each is answered: in one line, to how many it was sent (`allWord`); and those that did not go apart, once for each reason (`notSent`), so
  // that a press made while hera cannot be reached is one line and not one a goal.
  resumeAll(lines: readonly GlanceLine[]): void {
    const each = this.resumeEach(lines);
    if (each.length === 0) return;
    const press: AllSaid = { at: this.#deps.now(), of: each.length, sent: null };
    this.all.set(press);
    void Promise.all(each.map(async ({ line, went }) => ({ line, why: await went }))).then((came) => {
      const stopped = new Map<string, GlanceLine[]>();
      for (const { line, why } of came) if (why !== null) stopped.set(why, [...stopped.get(why) ?? [], line]);
      // Another press since then has the one line.
      if (this.all.get() === press) this.all.set({ ...press, sent: came.filter(({ why }) => why === null).length });
      for (const [why, those] of stopped) this.#deps.notSent(those, why);
    });
  }

  // What is said at `nowMs` of the last such press, for GLANCE_SAID_MS from it: that it is on its way, and then to how many goals Resume was sent; null
  // where nothing is, as where none went, which is said apart.
  allWord(nowMs: number): string | null {
    const all = this.all.get();
    if (all === null || nowMs - all.at > GLANCE_SAID_MS) return null;
    if (all.sent === null) return L.resumingGoals(all.of);
    return all.sent === 0 ? null : L.resumeSentTo(all.sent, all.of);
  }

  #standing(id: string, nowMs: number): Said | null {
    const one = this.said.get().get(id);
    return one === undefined || nowMs - one.at > GLANCE_SAID_MS ? null : one;
  }
}

// The Resume of `line`'s own links; none for a line without one.
function resumeOf(line: GlanceLine): GlanceAct | undefined {
  return line.acts.find((act) => act.kind === "resume");
}
