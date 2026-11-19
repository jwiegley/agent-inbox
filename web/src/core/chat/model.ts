// A chat as its screen shows it (the system design's S7.2 to S7.7; the
// design's 7.3; C1.6, C3.2): its messages, where reading resumes, the
// composer and what stands under it. `ChatModel` of ChatModel.swift,
// carried, as far as a chat is read; what differs is said here.
//
// The messages. No store holds a chat's messages (the design, 7.3): they are
// read from hera into memory, `GET /v1/chats/{id}/messages`, at each `load`,
// after a resync, and whenever the stream brings one it does not show whole.
// A page that came is the chat, with what the stream brought while the page
// was on its way; the stream's own messages join a personal chat between
// pages, each by its id, the higher `rev` kept. Until a page has come the
// chat is not listed: it shows no message, and takes no send (the design,
// 7.7 point 6). Older pages are read one at a time, from the oldest message
// placed (`loadEarlier`).
//
// Where reading resumes. The first agent message above the mark the last
// `load` read, said with that load's page and, where the chat was not listed,
// with the page that lists it, whichever read brings it: a chat that opened
// offline, or that turned Positron, resumes where that mark says once hera
// answers. It then stands until the next load.
//
// The chat itself. Whose turn it is, the live line, the chips, the marks,
// the route and the asker follow the session's newest snapshot of the chat
// (`stored`), chosen against the copy held as an item's are (`mergeDisplay`):
// a snapshot hera has replaced with one that could not be read is shown, and
// needs the pane, until a readable one comes, and a copy read before the
// session last marked the chat so is let go (`marksOf`).
//
// A Positron chat's text (C1.6). It is held only here, in memory, and only
// while the page may show Positron text: its messages, and the chat itself
// read whole when the copy held is withheld or behind the session's. No
// store is read or written for its composer. `forgetPositronText` drops what
// hera served of it at every purge, and whatever a read on its way then
// brings is dropped by an epoch read before the call; John's own words, the
// composer's text and what came back to it, stay in memory through a purge,
// and go when the chat's screen closes or the page is loaded anew. A chat is
// the kind its newest snapshot says: one that turns Positron drops its
// messages and is listed again only from a fetch, its composer's text kept
// in memory alone; one that is Positron's no longer is a personal chat from
// then on, and its composer's text is stored.
//
// The composer. A personal chat's draft is kept in the store of drafts as it
// changes, and comes back from there when the chat loads. Text that comes
// back to the composer (`takeBack`) stands before what it holds, on a line of
// its own; one that waited in the outbox comes with its message id, kept with
// the text until hera's list shows that message, which then takes the text
// out of the composer again where it still holds exactly that. A text whose
// message hera's list shows already does not come back at all: the words are
// in the chat.
//
// The lines. Under the composer stands the line about the last send, or the
// connection's, a read that failed: the newer of the two, and the other once
// the newer clears. hera heard clears the connection's.
//
// The stillness. The model owns the one clock of the chat's bottom
// (still.ts): it says that the bottom moved at its first drawing, when the
// chat becomes listed or stops being so, when the chips' words come, go or
// change, and when what stands under the composer becomes another control,
// but for John's own typing; `view.waits` says that the controls that start
// a write wait, and the model sets the view again once they no longer do.
//
// The view is one value, set whole, once for each change.
import { stripTitle } from "../item/answerFlow";
import type { AnswerFlow, CallResult } from "../item/answerFlow";
import { withoutLoneSurrogates } from "../item/sheets";
import * as L from "../lines";
import { chatMessages } from "../net/endpoints";
import { Cell } from "../observe";
import { mergeDisplay } from "../positron/merge";
import type { DraftStore } from "../store/drafts";
import type { MarksStore } from "../store/marks";
import type { Outbox } from "../store/outbox";
import { navigationTitle } from "../stream/row";
import type { MessagesPage } from "../wire/chat";
import type { ChatMessage } from "../wire/events";
import { hasUnknownValues, isChatId, withheldForm } from "../wire/item";
import type { Item } from "../wire/item";
import { chatEntries, firstUnread, ordered } from "./entries";
import type { ChatEntry } from "./entries";
import { BottomStill } from "./still";

// What a chat's model is given.
// - flow: every call goes through it (`call`), so that what a failed call
//   means is read in one place; it also keeps the texts that came back for
//   the chat while none was open (`takeTextsBack`).
// - outbox, offline, newId: what a send reads.
// - drafts, marks: a personal chat's composer, and where reading stopped.
// - stored: the session's newest snapshot of the chat, null for none.
// - whole: `GET /v1/items/{id}`, as the session reads it: null for a
//   Positron item while the page may hold no Positron text, and for a read
//   that began before the session last marked the item as superseded.
// - marksOf: how often the session has marked the chat as superseded.
// - offlineLine: the connection's line (C11.7), composed by the session.
// - mayShowPositronText: whether the page may hold Positron text now.
// - now, setTimeout, clearTimeout: the page's clock and timers, by which the
//   view is set again once the bottom's controls have waited their time.
// - timeZone: the zone of the dividers' times.
// - inputNoted: told of each edit of the composer that is John's own.
export interface ChatDeps {
  flow: AnswerFlow; outbox: Outbox; drafts: DraftStore; marks: MarksStore;
  stored: (id: string) => Item | null;
  whole: (id: string) => Promise<{ item: Item | null; live: boolean }>;
  marksOf: (id: string) => number;
  offline: () => boolean;
  offlineLine: () => string;
  mayShowPositronText: () => boolean;
  now: () => number; timeZone: string; newId?: () => string; inputNoted?: () => void;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
}

// What stands under the composer (S7.2, S6.4).
// - doneForNow: the composer is empty.
// - send: the composer holds text.
// - next: the composer is empty in a chat out of the stream, which waits on nothing.
// - needsPane: the chat takes no text from the device, for `reason`; it has no composer.
export type ChatBottom = { type: "doneForNow" } | { type: "send" } | { type: "next" } | { type: "needsPane"; reason: string };

// A confirmation hera asks for before it takes a message (S7.4, C3.4): that
// the text goes as a command, or a steward's control by its name, with what
// it does.
export type ChatPrompt = { type: "command" } | { type: "control"; name: string; effect: string };

// What the chat's screen draws, as one value.
export interface ChatView {
  id: string;
  // The chat's own title: the asker's, `Positron item` while a Positron chat's text is not in memory, the chat's id when hera gives none.
  title: string;
  // The screen's title (navigationTitle): `Positron item` for a Positron chat, whatever memory holds.
  navigationTitle: string;
  positron: boolean;
  // Whether a page of the chat's messages has come: a chat that is not listed shows none and takes no send.
  listed: boolean;
  // Whether hera holds messages placed before the oldest listed.
  more: boolean;
  // The entries, oldest first; none while the chat is not listed.
  entries: ChatEntry[];
  // The first agent message John has not seen, where the chat opens, by the mark the last load read: as of that load, or
  // of the page that listed the chat since; null when he has seen them all, and while the chat is not listed.
  firstUnreadId: string | null;
  // The composer's text.
  draft: string;
  bottom: ChatBottom;
  // The chips, while the composer is empty and the chat takes text.
  quickReplies: string[];
  // The line about the agent's work, while the turn is the agent's.
  liveLine: string | null;
  prompt: ChatPrompt | null;
  // The line under the composer; null for none.
  line: string | null;
  // What leaving the chat is called: `Done for now` for a chat, `Mark read` for any other item.
  leaveTitle: string;
  // Whether the bottom's controls that start a write wait, the bottom having just moved.
  waits: boolean;
}

// The entries of a chat that is not listed.
const NO_ENTRIES: ChatEntry[] = [];

// Why `chat` takes no text from the device, or null when it takes text. A
// value this build does not know, a superseded snapshot among them, reads
// `Answer in the pane.`, checked first, so that nothing unknown is guessed
// at. An item that is no chat by its id, one without a chat part, a chat
// whose route is `pane`, and one hera marks as needing the pane read the
// mark's line, else `Answer in the pane.`
function paneLine(chat: Item): string | null {
  if (hasUnknownValues(chat)) return L.answerInThePane;
  if (!isChatId(chat.id) || chat.chat === null || chat.chat.route === "pane" || chat.marks.needs_pane !== null)
    return chat.marks.needs_pane ?? L.answerInThePane;
  return null;
}

// Keeps `message` in `into` unless `into` holds its message at the same `rev` or a higher one; says whether it was kept.
function keepNewer(into: Map<string, ChatMessage>, message: ChatMessage): boolean {
  const held = into.get(message.message_id);
  if (held !== undefined && held.rev >= message.rev) return false;
  into.set(message.message_id, message);
  return true;
}

function sameBottom(a: ChatBottom, b: ChatBottom): boolean {
  return a.type === b.type && (a.type !== "needsPane" || b.type !== "needsPane" || a.reason === b.reason);
}

function sameWords(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((word, index) => word === b[index]);
}

// Whether two views draw the same: the entries are one list until the messages change.
function sameView(a: ChatView, b: ChatView): boolean {
  return a.id === b.id && a.title === b.title && a.navigationTitle === b.navigationTitle && a.positron === b.positron && a.listed === b.listed
    && a.more === b.more && a.entries === b.entries && a.firstUnreadId === b.firstUnreadId && a.draft === b.draft && sameBottom(a.bottom, b.bottom)
    && sameWords(a.quickReplies, b.quickReplies) && a.liveLine === b.liveLine && a.prompt === b.prompt && a.line === b.line
    && a.leaveTitle === b.leaveTitle && a.waits === b.waits;
}

export class ChatModel {
  // What the screen draws. Set whole, once for each change.
  readonly view: Cell<ChatView>;
  // The clock of the chat's bottom, which the model owns and hands to what shares the bottom.
  readonly still: BottomStill;

  readonly #deps: ChatDeps;
  #chat: Item;
  // How often the session had marked the chat as superseded when the model last looked.
  #heeded: number;
  // hera's messages of the chat, by id, in memory only.
  #messages = new Map<string, ChatMessage>();
  // Their entries, one list until the messages change.
  #entries: ChatEntry[] = NO_ENTRIES;
  #listed = false;
  #more = false;
  // The seq of the last message John had seen, as the last load read it; and whether a load is under way, whose page
  // says where reading resumes, as the page that lists a chat not listed does.
  #seen: number | null = null;
  #opening = false;
  #firstUnreadId: string | null = null;
  #draft = "";
  // The texts that came back to the composer under a message id, by that id, until hera's list shows the message.
  readonly #kept = new Map<string, string>();
  // The line about the last send, the connection's, and the one that shows.
  #sendLine: string | null = null;
  #connectionLine: string | null = null;
  #line: string | null = null;
  // Whether a Positron chat's text may be held: from a load made while the page may show it, until it is forgotten.
  #holdsText = false;
  // Moved on whenever what a read on its way would bring may no longer be kept.
  #epoch = 0;
  // The fetch on its way; whether another was asked for meanwhile; whether the last one failed, so that hera heard again runs it again.
  #fetching: Promise<void> | null = null;
  #fetchAgain = false;
  #fetchFailed = false;
  // What the stream brought of a personal chat while a fetch is on its way; null while none is.
  #meanwhile: Map<string, ChatMessage> | null = null;
  // The read of an older page on its way.
  #earlier: Promise<void> | null = null;
  // What of the bottom a move is judged by, as last set.
  #face: string;
  // The timer by which the view is set again once the wait has had its time.
  #settling: { id: unknown } | null = null;
  #closed = false;
  readonly #unwatch: () => void;

  // A chat for `chat`, the item as its row or the session's read of it whole gave it.
  constructor(chat: Item, deps: ChatDeps) {
    this.#chat = chat;
    this.#deps = deps;
    this.#heeded = deps.marksOf(chat.id);
    this.still = new BottomStill(deps.now);
    // The first drawing puts the bottom's controls where another screen's stood.
    this.still.moved();
    const first = this.#drawn();
    this.#face = faceOf(first);
    this.view = new Cell<ChatView>({ ...first, waits: this.still.waits() });
    this.#unwatch = this.still.watch(() => this.#set());
    this.#set();
  }

  // The chat as the model holds it now.
  get chat(): Item {
    return this.#chat;
  }

  // Reading

  // Reads the chat as it stands, and where John's reading resumes. The chat
  // is first the kind its newest snapshot says. A personal chat's composer
  // takes the stored draft when it is empty, then the texts the flow kept
  // for it, each before what it holds, with `Not sent \u00B7 Send`; then
  // the messages are fetched. A Positron chat reads no store for its
  // composer, and takes the flow's texts, the chat itself and its messages
  // only while the page may show Positron text: while it may not, nothing is
  // taken and nothing is asked, and the chat keeps its withheld form until a
  // load once it may. An item that is no chat by its id asks hera nothing:
  // hera serves messages of `chat:` ids alone.
  //
  // A fetch hera refuses shows its `error.reason`; one that gets no answer
  // shows `Offline: opens when hera answers` while the chat is not listed,
  // and the connection's line once it is. Each store that cannot be read is
  // read as empty. After each wait the model looks again at what it is by
  // then, and a closed one goes no further.
  async load(): Promise<void> {
    if (this.#closed) return;
    this.#takeSnapshot();
    this.#set();
    const id = this.#chat.id;
    if (!isChatId(id)) return;
    const seen = await this.#deps.marks.lastSeen(id).catch(() => null);
    if (this.#closed) return;
    this.#seen = seen;
    if (!this.#chat.positron && this.#draft === "") {
      const kept = await this.#deps.drafts.get(id).catch(() => null);
      if (this.#closed) return;
      // What the store keeps is the composer's: nothing is written for it.
      if (kept !== null && !this.#chat.positron && this.#draft === "") this.#draft = kept;
    }
    if (this.#chat.positron) {
      if (!this.#deps.mayShowPositronText()) {
        this.#set();
        return;
      }
      this.#holdsText = true;
    }
    // Each before what the composer holds, so the newest goes first and they read oldest first.
    for (const back of this.#deps.flow.takeTextsBack(id).reverse()) this.#putBack(back.text, L.notSentSend, back.id);
    this.#set();
    this.#opening = true;
    try {
      await this.#fetch();
    } finally {
      this.#opening = false;
    }
    if (this.#closed) return;
    this.#resume();
    this.#set();
  }

  // Reads the page of messages placed before the oldest the chat holds
  // (C3.2), while the chat is listed and hera holds more, one page at a
  // time: a call made while a page is on its way gives that same read. The
  // page's messages join the chat's; `more` is the page's, and false for a
  // page that brought no message the chat lacked, so that no page is asked
  // for again for ever. A page that did not come says why as a fetch does,
  // and leaves the chat as it was.
  loadEarlier(): Promise<void> {
    if (this.#earlier !== null) return this.#earlier;
    if (!this.#listed || !this.#more || !this.#mayFetch()) return Promise.resolve();
    const oldest = ordered([...this.#messages.values()])[0];
    if (oldest === undefined) return Promise.resolve();
    const reading = this.#readEarlier(oldest.seq).finally(() => {
      this.#earlier = null;
    });
    this.#earlier = reading;
    return reading;
  }

  // A change of the stream that names the chat, by a snapshot, by a message
  // or as one whose latest word could not be read (`unread`), and every
  // resync. hera was heard (`heardHera`); then the chat is the kind its
  // newest snapshot says, which is also where an unread word shows: the
  // session marked the chat's snapshot, and the model looks at its marks.
  //
  // Of the change's messages of this chat, a personal chat keeps each by its
  // id, the higher `rev` standing; one that is withheld is never kept, and
  // is a cause to fetch. A Positron chat's come withheld: one that shows
  // what the text in memory lacks, a message it does not hold that is newer
  // than the oldest it does, or a newer `rev` of one it holds, is a cause to
  // fetch, while the chat may hold its text. After a resync events were
  // missed, and the chat is fetched (the design, 7.3).
  changed(change: { messages: readonly ChatMessage[]; resynced: boolean; unread: boolean }): void {
    if (this.#closed) return;
    let fetch = this.#heard();
    if (this.#takeSnapshot()) fetch = true;
    let joined = false;
    for (const message of change.messages) {
      if (message.chat_id !== this.#chat.id) continue;
      if (this.#chat.positron) {
        if (this.#isNews(message)) fetch = true;
      } else if (message.withheld) {
        fetch = true;
      } else if (keepNewer(this.#messages, message)) {
        if (this.#meanwhile !== null) keepNewer(this.#meanwhile, message);
        joined = true;
      }
    }
    if (joined) this.#relist();
    if (change.resynced) fetch = true;
    if (fetch) void this.#fetch();
    this.#set();
  }

  // hera was heard: a change came from a sync or the stream, whether or not
  // it named this chat. The connection's line goes, and a fetch that failed
  // runs again.
  heardHera(): void {
    if (this.#closed) return;
    if (this.#heard()) void this.#fetch();
    this.#set();
  }

  // Notes that John has seen the chat: the store keeps the highest `seq`
  // the chat lists, unless it keeps a higher one. Where the chat opened
  // stands until the next load. A mark the store does not take is not kept:
  // the chat then opens at an earlier message.
  async markSeen(): Promise<void> {
    if (this.#closed || !this.#listed) return;
    let newest: number | null = null;
    for (const message of this.#messages.values()) if (newest === null || message.seq > newest) newest = message.seq;
    if (newest === null) return;
    await this.#deps.marks.setLastSeen(this.#chat.id, newest).catch(() => undefined);
  }

  // The composer

  // John's own edit of the composer, which its field writes through: the
  // draft becomes `text`, without any half of a surrogate pair that stands
  // by itself, and the edit is noted as an input of his. A write of the text
  // the composer holds changes nothing, and is no input: a field may write
  // back what the model put there. A personal chat's draft is kept in the
  // store as it changes, the empty text deleting it; for a Positron chat the
  // store is told so and keeps nothing (C1.6).
  typed(text: string): void {
    if (this.#closed || !this.#setDraft(withoutLoneSurrogates(text))) return;
    this.#deps.inputNoted?.();
    this.#set(true);
  }

  // Puts `text` back in the composer, before what it holds, on a line of its
  // own, and shows `line` as the line about the last send, null clearing it.
  // `id` is the message id the text waited in the outbox under, null for a
  // text that came back from a hold undone: the pair is kept until hera's
  // list shows a message of that id, and a text whose message the list shows
  // already is not put back, the composer and its line staying as they were.
  // The chat is first the kind its newest snapshot says, so that text that
  // comes back as the chat turns Positron, before the model was handed the
  // change, is not stored.
  takeBack(text: string, line: string | null, id: string | null = null): void {
    if (this.#closed) return;
    const fetch = this.#takeSnapshot();
    this.#putBack(text, line, id);
    if (fetch) void this.#fetch();
    this.#set();
  }

  // The purge of Positron text (C1.6), for a Positron chat alone: what
  // hera served of it goes, its messages, John's own among them, and the
  // chat's text set, the live line and the chips included; the chat is not
  // listed until a load once the page may show its text again; and a read
  // on its way is dropped when it comes back. John's own words stay, in
  // memory, as no store keeps them: the composer's text, every text kept
  // under a message id, and the line about the last send. Any other chat is
  // left as it is.
  forgetPositronText(): void {
    if (this.#closed || !this.#chat.positron) return;
    this.#holdsText = false;
    this.#fetchAgain = false;
    this.#fetchFailed = false;
    this.#dropMessages();
    if (!this.#chat.withheld) this.#chat = withheldForm(this.#chat);
    this.#set();
  }

  // The chat's screen closed: the model takes nothing from now on, writes
  // nothing, and keeps no timer; what a read on its way brings is dropped.
  // The view stays as it was.
  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#epoch += 1;
    this.#unwatch();
    if (this.#settling !== null) this.#deps.clearTimeout(this.#settling.id);
    this.#settling = null;
  }

  // The chat's snapshot

  // Takes the session's snapshot of the chat where it stands against the
  // copy held (`mergeDisplay`), and says whether the chat is to be fetched
  // for it. A copy read before the session last marked the chat as
  // superseded is let go for the snapshot, whatever their `rev`s.
  //
  // - A Positron chat that holds its text keeps its whole copy against a
  //   withheld snapshot that is only newer, and reads the item again by a
  //   fetch; one whose snapshot is superseded, and one held withheld, takes
  //   the snapshot, and reads the item again where it may.
  // - A chat whose snapshot says it is Positron's no longer is a personal
  //   chat from then on: its composer's text is stored, and it is fetched
  //   where it was not listed.
  // - A personal chat whose snapshot says it is Positron's now drops its
  //   messages, and what a read on its way would bring; its composer's text
  //   stays, in memory, and no store keeps it (the cache's own write took
  //   its draft). Its text is fetched while the page may show it.
  // - Any other chat takes the snapshot.
  #takeSnapshot(): boolean {
    const was = this.#chat;
    const marks = this.#deps.marksOf(was.id), marked = marks !== this.#heeded;
    this.#heeded = marks;
    const stored = this.#deps.stored(was.id);
    if (stored === null || (marked ? stored : mergeDisplay(stored, was)) === was) return false;
    if (was.positron && stored.positron) {
      if (was.withheld || !stored.withheld || stored.superseded || marked) this.#chat = stored;
      return this.#holdsText;
    }
    this.#chat = stored;
    if (was.positron) {
      this.#holdsText = false;
      this.#keepDraft();
      return !this.#listed;
    }
    if (!stored.positron) return false;
    this.#dropMessages();
    this.#holdsText = this.#deps.mayShowPositronText();
    return this.#holdsText;
  }

  // Fetching

  // Whether the chat's messages may be asked of hera now: of a chat by its
  // id, and of a Positron chat only while it may hold its text and the page
  // may show it.
  #mayFetch(): boolean {
    if (this.#closed || !isChatId(this.#chat.id)) return false;
    return !this.#chat.positron || (this.#holdsText && this.#deps.mayShowPositronText());
  }

  // Fetches the chat, one fetch at a time: one asked for while another is on
  // its way runs once that one ends, so that it reads what hera has by then.
  // Gives the fetch on its way; one that may not be made is over at once.
  #fetch(): Promise<void> {
    if (!this.#mayFetch()) return Promise.resolve();
    if (this.#fetching !== null) {
      this.#fetchAgain = true;
      return this.#fetching;
    }
    const fetching = this.#fetchInTurn().finally(() => {
      this.#fetching = null;
    });
    this.#fetching = fetching;
    return fetching;
  }

  // Fetch after fetch, for as long as another was asked for while one was on its way and the chat may still be fetched.
  async #fetchInTurn(): Promise<void> {
    do {
      this.#fetchAgain = false;
      await this.#fetchOnce();
    } while (this.#fetchAgain && this.#mayFetch());
  }

  // One fetch: for a Positron chat, the chat itself when the copy held is
  // withheld or behind the session's snapshot, taken when it is this
  // Positron chat with its text, and stands against both; then the newest
  // page of the messages. What comes back once the epoch has moved is
  // dropped.
  async #fetchOnce(): Promise<void> {
    const id = this.#chat.id, epoch = this.#epoch;
    const meanwhile = new Map<string, ChatMessage>();
    this.#fetchFailed = false;
    this.#meanwhile = meanwhile;
    try {
      if (this.#chat.positron && this.#lacksWhole()) {
        const read = await this.#deps.whole(id).then((answer) => answer.item, () => null);
        if (this.#epoch !== epoch) return;
        if (read !== null && this.#takesWhole(read)) this.#chat = read;
      }
      const reply = await this.#deps.flow.call(() => chatMessages(id, null));
      if (this.#epoch !== epoch) return;
      if (reply.type === "accepted") this.#landed(reply.value, meanwhile);
      else {
        this.#fetchFailed = reply.type !== "dropped";
        this.#setConnectionLine(this.#lineOf(reply));
      }
      this.#set();
    } finally {
      this.#meanwhile = null;
    }
  }

  // Whether a Positron chat's own copy is to be read again: it is withheld, or the session's snapshot stands against it.
  #lacksWhole(): boolean {
    const stored = this.#deps.stored(this.#chat.id);
    return this.#chat.withheld || (stored !== null && mergeDisplay(stored, this.#chat) !== this.#chat);
  }

  // Whether `read`, the chat read whole, is taken: a Positron chat's copy
  // with its text, which stands against the copy held and against the
  // session's snapshot, so that the version before a superseded one is
  // never shown in its place.
  #takesWhole(read: Item): boolean {
    if (read.id !== this.#chat.id || !read.positron || read.withheld || !this.#chat.positron) return false;
    const stored = this.#deps.stored(read.id);
    return mergeDisplay(this.#chat, read) === read && (stored === null || mergeDisplay(stored, read) === read);
  }

  // A page came: its readable messages are the chat's, with what the stream
  // brought while it was on its way, the higher `rev` of each standing;
  // `more` is the page's; the chat is listed; and the connection's line
  // goes. A load's page says where reading resumes, and so does the page
  // that lists a chat not listed, whichever read brings it: the page of a
  // read made again after the load's own got no answer, or after the chat
  // turned Positron, is where the chat opens, and the mark the last load
  // read still says what John has seen.
  #landed(page: MessagesPage, meanwhile: ReadonlyMap<string, ChatMessage>): void {
    const opens = this.#opening || !this.#listed;
    const messages = new Map<string, ChatMessage>();
    for (const message of page.messages) if (message !== null) keepNewer(messages, message);
    for (const message of meanwhile.values()) keepNewer(messages, message);
    this.#messages = messages;
    this.#more = page.more;
    this.#listed = true;
    this.#setConnectionLine(null);
    this.#relist();
    if (opens) this.#resume();
  }

  // One read of the page placed before the message whose seq is `before`.
  async #readEarlier(before: number): Promise<void> {
    const id = this.#chat.id, epoch = this.#epoch;
    const reply = await this.#deps.flow.call(() => chatMessages(id, before));
    if (this.#epoch !== epoch) return;
    if (reply.type === "accepted") {
      let brought = false;
      for (const message of reply.value.messages) {
        if (message === null) continue;
        if (!this.#messages.has(message.message_id)) brought = true;
        keepNewer(this.#messages, message);
      }
      this.#more = reply.value.more && brought;
      this.#relist();
    } else {
      this.#setConnectionLine(this.#lineOf(reply));
    }
    this.#set();
  }

  // The line of a read that did not come, as the flow read its call: hera's
  // `error.reason` as it stands, or the device's own line where the refusal
  // brought none; `This device was revoked.` once the pairing has ended;
  // and for a call that got no answer that could be read, or was never
  // sent, `Offline: opens when hera answers` while the chat is not listed
  // and the connection's line once it is.
  #lineOf(reply: Exclude<CallResult<MessagesPage>, { type: "accepted" }>): string {
    if (reply.type === "refused") return reply.refusal.error.reason;
    if (reply.type === "dropped") return L.deviceRevoked;
    return this.#listed ? this.#deps.offlineLine() : L.offlineOpens;
  }

  // hera was heard: the connection's line goes. Says whether a fetch that failed is to run again.
  #heard(): boolean {
    if (this.#connectionLine !== null) this.#setConnectionLine(null);
    return this.#fetchFailed;
  }

  // Whether `message`, as the stream brought it, shows what a Positron
  // chat's text in memory lacks: a newer `rev` of a message held, or a
  // message not held that is newer than the oldest held.
  #isNews(message: ChatMessage): boolean {
    const held = this.#messages.get(message.message_id);
    if (held !== undefined) return message.rev > held.rev;
    let oldest: number | null = null;
    for (const one of this.#messages.values()) if (oldest === null || one.seq < oldest) oldest = one.seq;
    return oldest === null || message.seq > oldest;
  }

  // The model's own state

  // The messages changed: their entries are made anew. A text kept under
  // the id of a message hera now holds is kept no longer; where hera lists
  // that message and the composer still holds exactly its text, the
  // composer is emptied and its line cleared, since the words are in the
  // chat. A message that was undone is not listed, and its words stay.
  #relist(): void {
    this.#entries = chatEntries([...this.#messages.values()], this.#deps.timeZone);
    for (const [id, text] of [...this.#kept]) {
      const held = this.#messages.get(id);
      if (held === undefined) continue;
      this.#kept.delete(id);
      if (held.delivery?.state === "cancelled" || this.#draft !== text) continue;
      this.#setDraft("");
      this.#setSendLine(null);
    }
  }

  // The chat lists nothing from now on, until a fetch: its messages go, and what a read on its way would bring.
  #dropMessages(): void {
    this.#epoch += 1;
    this.#messages = new Map();
    this.#meanwhile?.clear();
    this.#entries = NO_ENTRIES;
    this.#listed = false;
    this.#more = false;
    this.#firstUnreadId = null;
  }

  // Where reading resumes, by the mark the last load read: the first agent message above it, in the order the screen lists them.
  #resume(): void {
    this.#firstUnreadId = this.#listed ? firstUnread([...this.#messages.values()], this.#seen) : null;
  }

  // Makes `text` the composer's, and keeps it as the chat's draft; says whether that changed the composer.
  #setDraft(text: string): boolean {
    if (text === this.#draft) return false;
    this.#draft = text;
    this.#keepDraft();
    return true;
  }

  // Keeps the composer's text as the chat's draft: a personal chat's in the
  // store, the empty text deleting it; a Positron chat's nowhere, the store
  // being told so. A store that takes no write, as once the pairing has
  // ended, keeps nothing.
  #keepDraft(): void {
    void this.#deps.drafts.set(this.#chat.id, this.#draft, { positron: this.#chat.positron }).catch(() => undefined);
  }

  // Puts `text` before what the composer holds, on a line of its own, with
  // `line` as the line about the last send; and keeps the text under `id`,
  // the message id it waited in the outbox under, where it has one.
  //
  // Where the chat already holds hera's message of that id, no pair is kept,
  // as none is once the messages change (`#relist`): hera has bound the id.
  // A message hera lists has the words in the chat, so nothing is put back
  // and the composer and its line stay as they were: `Not sent` is never
  // said of a message the list shows. One that was undone is not listed,
  // and its words go back to the composer.
  #putBack(text: string, line: string | null, id: string | null): void {
    const held = id === null ? undefined : this.#messages.get(id);
    if (held !== undefined && held.delivery?.state !== "cancelled") return;
    this.#setDraft(this.#draft === "" ? text : text + "\n" + this.#draft);
    if (id !== null && held === undefined) this.#kept.set(id, text);
    this.#setSendLine(line);
  }

  // Shows `text` as the line about the last send, or clears it; the connection's line shows while there is none.
  #setSendLine(text: string | null): void {
    this.#sendLine = text;
    this.#line = text ?? this.#connectionLine;
  }

  // Shows `text` as the line about the connection, or clears it; the send's line shows while there is none.
  #setConnectionLine(text: string | null): void {
    this.#connectionLine = text;
    this.#line = text ?? this.#sendLine;
  }

  // The view

  // What the screen draws now, but for the wait.
  #drawn(): Omit<ChatView, "waits"> {
    const chat = this.#chat, reason = paneLine(chat), empty = this.#draft === "";
    const bottom: ChatBottom = reason !== null ? { type: "needsPane", reason }
      : !empty ? { type: "send" }
        : chat.stream === null ? { type: "next" } : { type: "doneForNow" };
    return {
      id: chat.id, title: stripTitle(chat), navigationTitle: navigationTitle(chat), positron: chat.positron, listed: this.#listed, more: this.#more,
      entries: this.#listed ? this.#entries : NO_ENTRIES, firstUnreadId: this.#firstUnreadId, draft: this.#draft, bottom,
      quickReplies: empty && reason === null ? chat.chat?.quick_replies ?? [] : [],
      liveLine: chat.chat?.turn === "agent" ? chat.chat.live_line : null, prompt: null, line: this.#line,
      leaveTitle: isChatId(chat.id) ? L.doneForNowAction : L.markReadAction,
    };
  }

  // Sets the view to what the model holds now, where that draws another
  // view. A change of the bottom is a move of it, but for `typing`, John's
  // own edit of the composer, under which nothing is held: his hands are on
  // the keys. The clock is told of the model's own move as of anyone's, and
  // the model's watch of the clock then sets the view, as it does when
  // whatever else shares the bottom moved it. Nothing calls this once the
  // model is closed.
  #set(typing: boolean = false): void {
    const drawn = this.#drawn(), face = faceOf(drawn);
    const moved = face !== this.#face && !typing;
    this.#face = face;
    if (moved) {
      this.still.moved();
      return;
    }
    const view: ChatView = { ...drawn, waits: this.still.waits() };
    if (!sameView(view, this.view.get())) this.view.set(view);
    // The view is set again once the wait has had its time: by one timer, which is set again while the wait still runs.
    if (this.#settling !== null || !view.waits) return;
    this.#settling = { id: this.#deps.setTimeout(() => {
      this.#settling = null;
      this.#set();
    }, Math.max(0, this.still.until - this.#deps.now())) };
  }
}

// What of a view a move of the bottom is judged by: whether the chat is listed, which control stands under the composer, and the chips' words.
function faceOf(view: Omit<ChatView, "waits">): string {
  return JSON.stringify([view.listed, view.bottom.type, view.quickReplies]);
}
