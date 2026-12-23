// What came of each line he sent a session at one press (`InboxSession.quickSay`): by a link of the fleet's summary, Resume or Why (J198,
// J199), and by Resume all (John's J266 of 2026-12-22: "One press resumes every blocked or paused goal, on all hosts, except those with a question
// waiting for you."), which presses the Resume of each line that has one, in one instant. One record of a pairing's, since the three places it is
// pressed from, the summary under an empty Inbox, the Fleet's head and the command palette, send the same sessions the same line: what one of them
// or a link has just sent, no other press of Resume all sends again, and the summary's lines say what came of a press wherever it was made.
//
// Which lines have a Resume is the summary's own rule (`glanceActs` of stream/glance.ts), and Resume all has none beside it: it takes those lines,
// less the sessions with a question open that waits for him, those at work and those just resumed (`resumable`). hera proves that each goal goes on,
// and sends the command again where the session dropped it (CC-234): the page sends it once.
//
// In memory alone, and no word of a session's is in it but hera's own reason for a refusal: no title, no line of a chat.
import * as L from "../lines";
import { Cell } from "../observe";
import { GLANCE_SAID_MS, GLANCE_SENDING, GLANCE_SENT } from "../stream/glance";
import type { GlanceAct, GlanceLine } from "../stream/glance";

// For how long Resume all leaves a session whose Resume hera took and whose goal says what it said: a goal on another host may go on already, since
// hera reads those every 30 s, and one that does not she says herself, under his message, once her three tries are over, after some 90 s.
const RESUMED_MS = 120_000;

// What a session's line says of the last press on one of its links, which sent `text`: on its way (`line` null, `done` false), taken (`done`), or why
// it did not go; when it was pressed, and once it is answered when that was; and what the goal said at the press and since when (`GlanceLine.goal`).
export interface Said { text: string; done: boolean; line: string | null; at: number; goal: string }

// What the last Resume all that no line of the summary speaks for came to: when it was pressed, and once each is answered when the last of them was;
// to how many sessions it went; and how many of them hera took, null until then.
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
  // When hera last took a Resume to each session, and what its goal said at that press: a Why pressed since has the line's word, and not this.
  readonly #resumed = new Map<string, { at: number; goal: string }>();
  readonly #deps: QuickSaysDeps;

  constructor(deps: QuickSaysDeps) {
    this.#deps = deps;
  }

  // What the line of the session `id` says of its last press at `nowMs`: that it is on its way, for as long as it is, and what came of it for
  // GLANCE_SAID_MS from hera's answer; null where it says nothing of one.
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
    const put = (done: boolean, why: string | null): void =>
      this.said.set(new Map(this.said.get()).set(line.id, { text: act.text, done, line: why, at: this.#deps.now(), goal: line.goal }));
    put(false, null);
    const why = await this.#deps.say(line.id, act.text, act.asCommand).catch(() => this.#deps.lost());
    if (why === null && act.kind === "resume") this.#resumed.set(line.id, { at: this.#deps.now(), goal: line.goal });
    put(why === null, why);
    return why;
  }

  // The lines of `lines` that Resume all takes at `nowMs`: each that has a Resume of its own which takes a press, but these.
  // - A session in `asking`, which has a question open that waits for him.
  // - One he has flagged as his to deal with at the computer (J272): nothing goes there but by his own press on its own link.
  // - One at work: as often as not on the answer he has just given, at the end of which hera resumes its goal (CC-234). A Resume sent into that work
  //   she refuses (`Not sent: the session is working`), and the refusal would be a row of his Inbox.
  // - One just resumed, for RESUMED_MS while its goal has not moved: a second Resume to a goal that goes on already is a row too.
  // The line's own links take a press all the same.
  resumable(lines: readonly GlanceLine[], asking: ReadonlySet<string>, nowMs: number): GlanceLine[] {
    const justResumed = ({ id, goal }: GlanceLine): boolean => {
      const last = this.#resumed.get(id);
      return last !== undefined && last.goal === goal && nowMs - last.at <= RESUMED_MS;
    };
    return lines.filter((line) => {
      const act = resumeOf(line);
      return act !== undefined && !line.working && !line.flagged && !asking.has(line.id) && this.takes(line, act, nowMs) && !justResumed(line);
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
      if (this.all.get() === press) this.all.set({ at: this.#deps.now(), of: press.of, sent: came.filter(({ why }) => why === null).length });
      for (const [why, those] of stopped) this.#deps.notSent(those, why);
    });
  }

  // What is said at `nowMs` of the last such press: that it is on its way, for as long as it is, and then for GLANCE_SAID_MS to how many goals Resume
  // was sent; null where nothing is, as where none went, which is said apart.
  allWord(nowMs: number): string | null {
    const all = this.all.get();
    if (all === null) return null;
    if (all.sent === null) return L.resumingGoals(all.of);
    return all.sent === 0 || nowMs - all.at > GLANCE_SAID_MS ? null : L.resumeSentTo(all.sent, all.of);
  }

  // What is said at `nowMs` of the last press of the session `id`. One on its way stands until it is answered, which each of its two calls is within
  // 15 s, so that no press is made again while the first may still land; only an answer is said for a time.
  #standing(id: string, nowMs: number): Said | null {
    const one = this.said.get().get(id);
    if (one === undefined) return null;
    return (!one.done && one.line === null) || nowMs - one.at <= GLANCE_SAID_MS ? one : null;
  }
}

// The Resume of `line`'s own links; none for a line without one.
function resumeOf(line: GlanceLine): GlanceAct | undefined {
  return line.acts.find((act) => act.kind === "resume");
}
