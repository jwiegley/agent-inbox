// A session's and a steward's detail draw their open items as panels,
// answered in place (S10.5, S10.6; the design's 7.6 and section 8). Of
// Side/FleetDetailScreens.swift this is `DetailPanels`, and of the native
// OpenQuestionsView what is no drawing. A screen draws `view` and calls the
// methods; it decides nothing.
//
// A panel is a pinned question. The list of a chat's pinned questions
// (`OpenQuestions` of chat/questions.ts) is the one host of an item drawn
// outside its own screen: it keeps the whole copy and the version on screen
// of each, lets go of a copy read before the item was marked as superseded,
// reads no Positron item while the page may hold no Positron text, and
// answers only the version John read. A detail hands that list its own
// items (`refreshFrom`) and draws what it shows, so that a panel on a detail
// is held to every rule a panel over a chat is, by the same code.
//
// One thing a detail tells the list that a chat does not (`snapshotServes`):
// a panel draws no context, which is all a snapshot lacks of its item (C2,
// C3.2), and no answer's digest covers the context. So a personal item is
// drawn and answered of the session's snapshot, as a row of the stream is,
// and hera is asked for it whole only where that snapshot cannot be drawn
// and answered as it stands: one marked as superseded, and one whose copy
// hera's refusal marked stale. A Positron item's text comes only with a
// whole read, and no store keeps it (C1.6): but the session holds what a
// read brought in memory until the next purge, and a panel draws nothing
// that copy lacks, so a panel is served from it while the session holds one
// that is not behind the snapshot (`heldText`), and its item is read whole
// at a mount only where the session holds none, as after each purge. Every
// such read is the session's (`whole`), which asks hera once for every
// asker. A pass over details spends none of the device's 30 reads of an
// item a minute on a personal item, and one on each Positron item, however
// often a detail is opened again.
//
// Which panels. Those the fleet's model lists for the detail (`setListed`;
// `openItemsOf` of detailScreens.ts), and while the model cannot say, those
// drawn last (`panelIds`); each as the session holds it, and none for an id
// the session holds no item of; less the session's own chat (`panelsDrawn`),
// which is the Chat at the detail's foot.
//
// What a panel offers (John's J60, 2026-11-24: the answering controls). Its
// bar is the chat's pinned bar without a Chat (`detailBar`): the options'
// labelled buttons, More options past four, a Reply, the text sheet's or a
// steward's letter sheet's, and Show new version. A tap on a labelled
// button, on the bar or in the sheet of every option, answers the version on
// screen, by the path `screen`, a risky or a protected item's too, since the
// tap is the deliberate act (S6.7); no key answers on a detail. A notice's
// Next marks it read (`panelNext`). A steward's More and Drop, Not a
// question and every Chat, a held one and No, then chat among them, are the
// item's own screen's, which the panel's title opens. The calls are the
// list's own (`questions`): `tapOption`, `markRead`, `opens`, `moreOptions`,
// `answerLetter`, `version`, `takeNewVersion` and, at each purge,
// `forgetPositronText`, which the screen calls as a chat's does.
//
// The stillness. A detail has one clock (`still`), which its list of
// questions shares. It moves when the panels drawn, a panel's version or its
// bar change, the first drawing among them, and when what stands over the
// panels changes (`above`), since that moves every panel under it. While it
// waits, no control of the detail that starts a write takes anything: a
// panel's options, on its bar and in the sheet of them all, its Next, its
// Reply, its More options and a letter sheet's Send (the list refuses
// them), and a steward's Digest (`digest`); and the detail's foot, which stands where the
// Fleet's lowest rows stood a frame before, opens neither a chat nor a pane
// (`mayOpen`). The view is set anew once the wait has had its time, a panel
// listed or not, so that the screen draws its controls free again.
//
// A steward's Digest is sent once. It marks no item and moves nothing the
// detail draws, and hera types `digest` for each Digest it is asked once
// the one before has fallen due (C3.4), so three things hold its button,
// each of which alone leaves a hole: the hold's life, which the flow keeps
// (its `digests`: no second Digest for a steward while one of this tab's is
// on its way or in its hold); the detail's clock, which a Digest's answer
// moves, whatever the answer was; and the click's count, by which the later
// clicks of a double click start nothing. The settle time is shorter than a
// system's double click, and a hold may be of no time at all.
//
// The Digest names its steward's session, as the conductor's row of the
// fleet's snapshot holds it (`digest`): hera's hold of a Digest names that
// session's chat (C3.4), by which the flow knows the hold of a Digest whose
// 202 was lost.
//
// Nothing here is stored (C1.6, S13.13): the ids are of items the session
// holds, and the key of what stands over the panels is a sum that holds no
// word of a session (`aboveOpenItems`).
import { OpenQuestions, pinnedBar } from "../chat/questions";
import type { PinnedQuestion, QuestionsSession } from "../chat/questions";
import { BottomStill } from "../chat/still";
import type { AnswerBar, TypeSize } from "../item/answerBar";
import type { InboxSession } from "../app/session";
import type { FlowResult } from "../item/answerFlow";
import type { ShownScreen } from "../item/itemScreen";
import { Cell } from "../observe";
import type { Item } from "../wire/item";

// What the id of a session's own chat begins with (C0.5).
const CHAT_ITEM = "chat:";

// The ids a detail reads its panels' items by: `listed`, what the fleet's
// model says the detail lists, and while the model cannot say, null, the ids
// `held` that the detail drew last.
//
// Every purge of Positron text empties the model, and the detail under it
// goes blank until it is read again (C1.6, S13.13). The ids are of items the
// session holds and carry no word of the fleet's, so the detail keeps them
// across that moment, and its panels stay. A list the model does give, an
// empty one too, replaces them.
export function panelIds(held: readonly string[], listed: readonly string[] | null): string[] {
  return [...(listed ?? held)];
}

// Which of `items`, those a detail's open items name, are drawn as panels:
// every one but an item whose id begins `chat:`.
//
// hera lists every open item of a session (C3.7 `open_items`), a notice and
// an unread chat among them. The session's chat is no question to answer on
// a bar: it is the chat the Chat at the detail's foot opens, and is left to
// it, as a chat's own screen pins none. A notice is drawn, since its detail
// is where its header leads (S10.7), and so is a page that reads as a chat.
export function panelsDrawn(items: readonly Item[]): Item[] {
  return items.filter((item) => !item.id.startsWith(CHAT_ITEM));
}

// What Next does on a detail's panel: a notice's marks it read (S8.3), a
// write through the flow like any other, with its line and Undo on the strip.
export type PanelNext = "markRead";

// What Next does on `bar`, drawn on a detail; null for a bar that offers no
// Next there. A notice's Next marks it read. A bar whose answer has settled,
// or whose item has left the stream, offers Next on the item's own screen
// and over a chat as the way on in a pass (S6.8); a detail has none, since
// nothing follows the panel there, so its bar shows the line alone and no
// button that would do nothing. No other bar has a Next. The rule for a
// panel pinned over a chat is `offersNext` of chat/questions.ts.
export function panelNext(bar: AnswerBar): PanelNext | null {
  return bar.type === "notice" ? "markRead" : null;
}

// The bar a detail's panel draws for `question`: the bar a chat's pinned
// panel draws (`pinnedBar`), the sheet of every option and a steward's
// letter Reply with it, with no Chat on an options bar nor on a notice's. A
// held Chat, which a chat's panel keeps, has no screen to stay in on a
// detail, and the session's chat is the Chat at the detail's foot; the
// item's own screen, which the panel's title opens, has every escape.
export function detailBar(question: { screen: Pick<ShownScreen, "item" | "bar"> }): AnswerBar {
  const bar = pinnedBar(question);
  if ((bar.type !== "options" && bar.type !== "notice") || bar.chat === null) return bar;
  return { ...bar, chat: null };
}

// One open item as a detail draws it: a pinned question, its screen under
// the bar a detail draws (`detailBar`), with what its Next does there.
export interface DetailPanel extends PinnedQuestion {
  next: PanelNext | null;
}

// What the panels are given: the session, of which they read what the list
// of questions reads and, for a steward's session, the fleet's model; the
// page's clock; the zone the panels' times are shown in; the size of type
// the screen lays out for, read at each drawing; whether hera is heard; the
// browser's timers, by which the view is set again once the controls have
// waited their time; and where a throw of a listener of `view`, or of a
// watcher of `still`, is handed, so that it stops neither a drawing nor the
// wait.
export interface PanelsDeps {
  session: QuestionsSession & Pick<InboxSession, "fleet">;
  now: () => number;
  timeZone: string;
  size: () => TypeSize;
  live: () => boolean;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
  onFault?: (error: unknown) => void;
}

export class DetailPanels {
  // The detail's one clock: every control of the detail that starts a write
  // waits while it does, and draws so. The screen reads `waits` at each
  // drawing, after it has told what stands over the panels (`above`).
  readonly still: BottomStill;
  // The list the panels are drawn from, whose calls a panel's controls make.
  readonly questions: OpenQuestions;
  // What the screen draws: the panels in the model's order. Set whole, once
  // for each change, and once more when the wait is over.
  readonly view = new Cell<readonly DetailPanel[]>([]);

  readonly #deps: PanelsDeps;
  // What the fleet's model lists for the detail, as `setListed` last gave it; null while the model cannot say.
  #listed: readonly string[] | null = null;
  // The key of what stands over the panels, as the last drawing told it; null before the first.
  #above: string | null = null;
  // The screen has drawn its controls waiting, by the view or by a move told in its own drawing, and has not been told since that they are free.
  #waited = false;
  // The timer that sets the view anew once the wait has had its time; null while none runs.
  #settling: { id: unknown } | null = null;
  #closed = false;
  // What ends the hearing of the list's view, and the watch of the clock.
  readonly #unsubscribe: () => void;
  readonly #unwatch: () => void;

  constructor(deps: PanelsDeps) {
    this.#deps = deps;
    this.still = new BottomStill(deps.now);
    // A panel draws no context, which is all a snapshot lacks: a personal item is read whole only where its snapshot cannot be drawn and answered as it stands.
    this.questions = new OpenQuestions(deps.session, { now: deps.now, timeZone: deps.timeZone, size: deps.size, live: deps.live, still: this.still,
      setTimeout: deps.setTimeout, clearTimeout: deps.clearTimeout, snapshotServes: true });
    this.#unsubscribe = this.questions.view.subscribe((questions) => this.#put(questions, this.still.waits()));
    this.#unwatch = this.still.watch(() => this.#moved());
  }

  // The ids the fleet's model lists for the detail now (`openItemsOf`); null
  // while it cannot say, when the panels drawn stay. The panels are drawn
  // for a list that is another than the one held; one equal to it draws
  // nothing, so that a screen may tell it at every drawing.
  setListed(listed: readonly string[] | null): void {
    if (this.#closed) return;
    const held = this.#listed;
    if (listed === held || (listed !== null && held !== null && listed.length === held.length && listed.every((id, at) => id === held[at]))) return;
    this.#listed = listed === null ? null : [...listed];
    this.refresh();
  }

  // Brings the panels into step with the session: after each change of the
  // stream, of the flow's marks and of the session's purges.
  refresh(): void {
    if (this.#closed) return;
    this.#guarded(() => this.questions.refreshFrom((drawn) => this.#items(drawn)));
  }

  // What stands over the panels at this drawing, as one key
  // (`aboveOpenItems`): where it is another than at the last drawing, the
  // panels under it moved, and the detail's controls wait from now. The
  // first key told is a move too: the controls stand where nothing stood.
  // The screen tells it in its drawing, before it reads `view` and the
  // clock.
  above(face: string): void {
    if (this.#closed || face === this.#above) return;
    this.#above = face;
    this.#guarded(() => this.still.moved());
  }

  // A steward's Digest (S10.6, C3.4): a held write of the flow's, whose line
  // and Undo show on the strip, and whose refusal shows hera's line.
  // `clicks` is the count of the click that pressed it (`event.detail`): 1
  // for a single click and the first of a double click, 0 for a key's press
  // of the button.
  //
  // Null, with nothing sent: once the screen has gone; while the detail's
  // controls wait; for a click whose count is above 1, the later clicks of a
  // double click, as a row of the stream refuses them (`RowStillness.takes`),
  // and for a count that is no number; and while a Digest of this tab's is
  // out for the steward, on its way or in its hold (the flow's `digests`),
  // so that one Undo is the whole of a Digest.
  //
  // The write names the steward's session, the `session_id` of its
  // conductor as the fleet's snapshot lists it at the press (C3.2), and none
  // for a steward the snapshot does not list or lists with no session: by
  // its chat the flow knows the hold of a Digest whose 202 was lost.
  //
  // Whatever the write's answer was, held, refused or uncertain, the
  // detail's clock is told of a move when it comes: every write control of
  // the detail waits the settle time from a Digest's answer, a refused one's
  // too, which leaves no hold to wait by.
  async digest(steward: string, clicks: number): Promise<FlowResult | null> {
    const session = this.#deps.session;
    if (this.#closed || this.still.waits() || !(clicks <= 1) || session.flow.digests.get().has(steward)) return null;
    try {
      return await session.flow.write({ type: "digest", steward, sessionId: session.fleet.conductor(steward)?.session_id ?? null }, null);
    } finally {
      if (!this.#closed) this.#guarded(() => this.still.moved());
    }
  }

  // Whether the Digest of `steward` waits, and is drawn so: while the
  // detail's controls do, and while a Digest of this tab's is out for the
  // steward. The screen reads it in its drawing, which the flow's `digests`
  // brings about anew when a Digest comes or goes.
  digestWaits(steward: string): boolean {
    return this.still.waits() || this.#deps.session.flow.digests.get().has(steward);
  }

  // Whether the Digest of `steward` waits only because the detail's controls
  // wait their settle time, with no Digest of this tab's out for the
  // steward: it is then drawn as ready (ui/look/Button.tsx, `settling`).
  digestSettles(steward: string): boolean {
    return this.still.waits() && !this.#deps.session.flow.digests.get().has(steward);
  }

  // Whether the detail's foot may open what its button says, a chat or a
  // pane, for a click of the count `clicks` (`event.detail`). Not once the
  // screen has gone; not while the detail's controls wait, its first drawing
  // among it, when the foot stands where a row of the Fleet's list stood a
  // frame before; and not for a click whose count is above 1, the later
  // clicks of a double click, nor for a count that is no number. A key's
  // press of the button has the count 0.
  mayOpen(clicks: number): boolean {
    return !this.#closed && !this.still.waits() && clicks <= 1;
  }

  // The detail's screen has gone: no timer is kept, and nothing draws, answers or writes afterwards.
  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#unsubscribe();
    this.#unwatch();
    this.questions.close();
    if (this.#settling !== null) this.#deps.clearTimeout(this.#settling.id);
    this.#settling = null;
  }

  // The items the panels are drawn from, `drawn` being those drawn last:
  // each id of `panelIds` as the session holds it, less the ids it holds no
  // item of and less the session's own chat.
  #items(drawn: readonly Item[]): Item[] {
    const session = this.#deps.session;
    return panelsDrawn(panelIds(drawn.map((item) => item.id), this.#listed).flatMap((id) => {
      const stored = session.stored(id);
      return stored === null ? [] : [stored];
    }));
  }

  // Sets the view to `questions`, the list's, as panels, each with the wait
  // `waits`, the clock's own reading now: whenever the list sets its view,
  // and once the wait is over.
  #put(questions: readonly PinnedQuestion[], waits: boolean): void {
    if (this.#closed) return;
    this.#waited = waits;
    const panels = questions.map((question): DetailPanel => {
      const bar = detailBar(question);
      return { ...question, screen: { ...question.screen, bar }, waits, next: panelNext(bar) };
    });
    this.#guarded(() => this.view.set(panels));
  }

  // The clock moved, by the panels' own change or by what stands over them:
  // the screen draws its controls waiting from now, and one timer waits the
  // time out.
  #moved(): void {
    if (this.#closed) return;
    this.#waited = true;
    this.#settle();
  }

  // Waits out the settle time by one timer, set again while a later move
  // still holds the controls; then sets the view anew, a panel listed or
  // not, unless the list has set it for the wait's end already: its own
  // timer, which it keeps only while it lists a question, was set first.
  #settle(): void {
    if (this.#settling !== null) return;
    this.#settling = { id: this.#deps.setTimeout(() => {
      this.#settling = null;
      if (this.#closed) return;
      if (this.still.waits()) this.#settle();
      else if (this.#waited) this.#put(this.questions.view.get(), false);
    }, Math.max(0, this.still.until - this.#deps.now())) };
  }

  // Runs `step`, which sets a cell or tells the clock's watchers: what a
  // listener throws there is handed to `onFault`, the step having done its
  // own part first.
  #guarded(step: () => void): void {
    try {
      step();
    } catch (error) {
      this.#deps.onFault?.(error);
    }
  }
}
