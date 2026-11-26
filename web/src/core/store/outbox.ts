// The outbox (the design, 7.5; S9.5): the answers John gave, and the messages
// he sent to a chat, while hera could not be reached, waiting to be sent,
// each the record under its `id` in the store `outbox`. Outbox.swift,
// carried.
//
// What it holds (7.3): routine answers of personal items, and the messages
// of personal chats. Nothing of a Positron item or chat, no risky or
// protected answer, no Reply and no held Chat is ever kept; an answer the
// outbox refuses is refused before anything is read or written. An entry
// keeps what every send of it repeats, so that hera takes each send for the
// same answer (C3.1): the id, the key, the condition, the path, the tap's
// time and hold, and the digest of the version John was shown, computed here
// from that version and never taken from the served digest (7.6). A
// message's entry keeps its text and, as `shown_message_id`, what its chat
// showed at the tap (7.7 point 4), which every send of it names, whatever
// the chat lists by then. An entry is signed only when it is sent, and the
// outbox sends nothing itself: whoever sends an entry, or discards it,
// removes it.
//
// An entry given within 600 s of now, either way, goes by itself once hera
// answers (`due`). Past that, older or dated further ahead, an answer waits
// for John's review (`review`, `notSentCounts`) and a message goes back to
// its composer (`expiredMessages`): into the open composer by whoever holds
// it (`takeMessage`), or into the chat's stored draft while no screen shows
// the chat (`moveMessageToDraft`). An entry dated more than 600 s ahead was
// given by a clock set back since, and the device cannot tell how long ago
// the tap was, so it never goes by itself; neither does one whose time
// cannot be read.
//
// Every listing is one `getAll` in one read-only transaction (`all`), and
// what it says of a moment is computed from its entries (`reviewOf`,
// `notSentOf`). Whoever wants the entries, the answers under the review and
// their number by run together takes them of one listing (`reading`), as
// the page does at every tick of a visible tab, so that the three are of
// one state of the store and cost one transaction.
//
// Every write is one `readwrite` transaction, done when it completes. Once
// the pairing the outbox was kept for has ended (`end`), a write is refused
// before it asks anything of the database: a pairing's commit and a
// revocation empty the store, and an answer given under the old pairing must
// not land among the new one's.
//
// A write of a message's words also reads, in its own transaction, the
// record the cache keeps of the message's chat (`enqueueMessage`,
// `moveMessageToDraft`), and writes none of them where that record is a
// Positron chat's. The cache's write of a chat's first Positron snapshot
// takes the chat's draft and its waiting messages out of the stores in its
// own transaction (cache.ts), and the one database runs the two one after
// the other: a message entered before the snapshot is swept with it, and
// one entered after it is refused. That closes the race for a chat in the
// unread stream, the only chats the cache keeps a record of; for a chat out
// of the stream, whoever enters or sends a message asks the session what it
// holds of the chat (the flow, and the chat's model).
//
// An outbox is one device's. Each record carries, beside its entry, the id
// of the device it was given under (`device_id`), and every read lists the
// entries of this outbox's device alone: a window still on a pairing that
// another window has replaced closes its session only at its next sync, and
// what it writes meanwhile lands in the store the new pairing owns. Such a
// record, and one that names no device, is no entry here: it is never
// listed, counted, sent, taken or moved, it stands in no answer's way, and
// `removeOthers`, which the start of a session calls, takes it out. Until
// that next start it stays in the store, unlisted and unsent: accepted as
// built (the outbox fixes' residue M25, recorded by the parity pass's Task
// 30). It holds no Positron text: an answer or a message of a Positron item
// is refused before anything is written, and of an item that has turned
// Positron since, the cache's sweep takes the messages out and withholds
// the title, whatever device the record is of (cache.ts).
//
// A record also carries, once a send of its entry was tried, the mark
// `tried`. Whoever sends an entry out of the outbox writes it before the
// POST (`markTried`), and sends only what it marked: so an entry taken out
// of the store with no mark (`take`) was sent out of the outbox by no window
// and will be sent by none, the store's own transactions deciding which
// came first, the mark or the taking; one taken out with the mark may have
// reached hera. And an entry that was POSTed before it was put here, an
// answer whose call got no answer or a message likewise, or a message that
// goes under an id that went out before, is entered with the mark, in the
// one write that enters it (`enqueueAnswer`, `enqueueMessage`, whose caller
// says which): a record without the mark was sent by no one. The mark is the
// record's alone: an entry reads the same with it, and is due as before,
// since every send of it is the same answer to hera (C3.1).
// `moveMessageToDraft` moves no message that carries the mark: from a stored
// draft its text would go again under a new id, and hera would type it twice
// had the first send arrived.
//
// A send that was marked and then never signed, its id refused by the
// journal (the design, 5.5), reached no one, and its mark is taken off again
// (`untried`), but only where the mark stands on that one send. So a mark
// that `markTried` writes on a record that had none carries `tried_once`
// beside it, which says just that; a second `markTried` of the record, with
// the first send's mark still on it, takes `tried_once` away, since that
// first send's POST was made and may have reached hera; and a record entered
// with the mark never carries it. `untried` takes off a mark that carries
// `tried_once` and no other, so a mark whose origin cannot be told stays.
import type { ShownAtTap } from "../chat/drawn";
import { digestOfItem } from "../digest";
import { deviceCanAct } from "../item/canAct";
import type { Shown } from "../item/copies";
import { byCodeUnit } from "../lines";
import type { AnswerPath } from "../net/endpoints";
import { runOf } from "../stream/local";
import type { Run } from "../stream/local";
import { hasUnknownValues } from "../wire/item";
import type { Item } from "../wire/item";
import { parseWireTime } from "../wire/time";
import { itemKey, keptAsPositron, titledFor } from "./cache";
import { committed, requested } from "./db";
import { draftKey } from "./drafts";

// An answer or a chat message waiting in the outbox, every string as John
// wrote it or the item gave it (C0.4).
export interface OutboxEntry {
  // The `answer_id` or `message_id`, kept for every send.
  id: string;
  // An answer to an item, or a message to a chat.
  kind: "answer" | "message";
  // The item an answer goes to, or the chat a message goes to.
  target: string;
  // An answer's option key; null for a message.
  key: string | null;
  // A steward answer's condition; null for any other answer and for a message.
  condition: string | null;
  // Where the answer was given; null for a message.
  path: AnswerPath | null;
  // The digest of the item as John saw it when he answered, computed by the
  // page: hera refuses the answer if the item has changed since. Null for a
  // message.
  digest: string | null;
  // A message's text; null for an answer.
  text: string | null;
  // The asker's title as the item gave it, or the item's id when it gave
  // none, and once the item has turned Positron (`withholdTitle`, and the
  // cache's sweep).
  title: string;
  // The run the item was in when the entry was given; null for an item in none.
  run: Run | null;
  // The tap, by the device's clock, as a timestamp of the wire's form.
  given_at: string;
  // The write's hold, as the setting gave it then.
  hold_ms: number;
  // What a message's chat showed at the tap; null for an answer.
  shown_message_id: string | null;
}

// Why the outbox refuses an answer or a message.
// - positron: the item or the chat is Positron's, so nothing of it may be stored (C1.6).
// - riskyOrProtected: a risky or protected answer is refused at the tap and never waits offline.
// - cannotAnswer: the item holds a value this build does not know, or the
//   device cannot act on it or digest it, or an answer to it already waits here.
export type OutboxRefusal = "positron" | "riskyOrProtected" | "cannotAnswer";

export class OutboxRefused extends Error {
  readonly why: OutboxRefusal;

  constructor(why: OutboxRefusal) {
    super("the outbox takes no such answer: " + why);
    this.name = "OutboxRefused";
    this.why = why;
  }
}

// How far from now an entry's time may be, either way, for it to go by itself: 600 s.
export const OUTBOX_WINDOW_MS = 600_000;

// The store, and the two others a write of a message's words is made over.
const STORE = "outbox";
const CACHE = "cache";
const DRAFTS = "drafts";

// What became of a message that was to move to its chat's stored draft.
// - moved: it left the outbox, and its text is in the draft.
// - gone: the outbox holds no such message of this device's.
// - positron: the cache holds its chat as a Positron chat, whose words no draft may keep (C1.6).
// - tried: a send of it was tried, so it may be with hera and stays where it is.
// Only `moved` changes anything.
export type MessageMove = "moved" | "gone" | "positron" | "tried";

const PATHS: readonly AnswerPath[] = ["screen", "swipe", "keyboard"];

function isPath(value: unknown): value is AnswerPath {
  return PATHS.some((path) => path === value);
}

// The entry a record of the store holds, or null for a record that no call
// of the outbox wrote. A key that may be null reads as null where the record
// leaves it out.
function entryOf(stored: unknown): OutboxEntry | null {
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return null;
  const kept: { [K in keyof OutboxEntry]?: unknown } = stored;
  // Each reader gives undefined for a value it cannot read.
  const text = (key: keyof OutboxEntry): string | undefined => {
    const value = kept[key];
    return typeof value === "string" ? value : undefined;
  };
  const textOrNull = (key: keyof OutboxEntry): string | null | undefined => {
    const value = kept[key] ?? null;
    return value === null || typeof value === "string" ? value : undefined;
  };

  const id = text("id"), target = text("target"), title = text("title"), givenAt = text("given_at");
  const key = textOrNull("key"), condition = textOrNull("condition"), digest = textOrNull("digest"), words = textOrNull("text");
  const shownMessageId = textOrNull("shown_message_id");
  const kind = kept.kind, path = kept.path ?? null, run = kept.run ?? null, holdMs = kept.hold_ms;
  if (id === undefined || target === undefined || title === undefined || givenAt === undefined) return null;
  if (key === undefined || condition === undefined || digest === undefined || words === undefined || shownMessageId === undefined) return null;
  if (kind !== "answer" && kind !== "message") return null;
  if (path !== null && !isPath(path)) return null;
  if (run !== null && run !== "blocking" && run !== "rest") return null;
  if (typeof holdMs !== "number" || !Number.isSafeInteger(holdMs)) return null;
  return { id, kind, target, key, condition, path, digest, text: words, title, run, given_at: givenAt, hold_ms: holdMs, shown_message_id: shownMessageId };
}

// Whether a record of the store was given under the device `deviceId`: it
// names that device. A record that names none is no device's.
function isOf(stored: unknown, deviceId: string): stored is object {
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return false;
  const kept: { device_id?: unknown } = stored;
  return kept.device_id === deviceId;
}

// Whether a record of the store carries the mark that a send of it was
// tried: anything under `tried` but false. `markTried` writes the key, and
// `enqueueAnswer` and `enqueueMessage` for an entry their caller says was
// tried already, each as `true`; what cannot be read under it is read as a
// send tried.
function wasTried(stored: unknown): boolean {
  if (typeof stored !== "object" || stored === null) return false;
  const kept: { tried?: unknown } = stored;
  return kept.tried !== undefined && kept.tried !== false;
}

// Whether the mark a record carries stands on one send of the outbox alone:
// `tried_once` is `true`, as `markTried` writes it on a record that had no
// mark. Anything else under the key, and no key, says no such thing.
function triedOnce(stored: unknown): boolean {
  if (typeof stored !== "object" || stored === null) return false;
  const kept: { tried_once?: unknown } = stored;
  return kept.tried_once === true;
}

// The entries of the device `deviceId` among the store's records, oldest
// given first, then by id. The wire's form of a time is of one width, so its
// texts sort as their moments do. The records may also be those a write of
// the cache took out of the store for a chat that turned Positron
// (Cache.takeTurnedPositron), which the cache hands out as the store held
// them, of whatever device: read here, they are this device's messages.
export function entriesOf(records: readonly unknown[], deviceId: string): OutboxEntry[] {
  const entries: OutboxEntry[] = [];
  for (const record of records) {
    const entry = isOf(record, deviceId) ? entryOf(record) : null;
    if (entry !== null) entries.push(entry);
  }
  return entries.sort((a, b) => byCodeUnit(a.given_at, b.given_at) || byCodeUnit(a.id, b.id));
}

// Whether the entry goes by itself at `nowMs`: it was given less than 600 s
// before, and no more than 600 s after, to the millisecond. `due` lists by
// it, and whoever sends the entries one after another judges each by it
// again as its turn comes.
export function goesByItself(entry: OutboxEntry, nowMs: number): boolean {
  const given = parseWireTime(entry.given_at);
  return given !== null && given > nowMs - OUTBOX_WINDOW_MS && given <= nowMs + OUTBOX_WINDOW_MS;
}

// The entries of `kind` among `entries` that do not go by themselves at
// `nowMs`, 600 s old or older or dated more than 600 s ahead, in the order
// given.
function outsideTheWindow(entries: readonly OutboxEntry[], kind: OutboxEntry["kind"], nowMs: number): OutboxEntry[] {
  return entries.filter((entry) => entry.kind === kind && !goesByItself(entry, nowMs));
}

// The answers among `entries` that wait for John's review at `nowMs`, 600 s
// old or older or dated more than 600 s ahead, which go only on his tap; in
// the order given.
export function reviewOf(entries: readonly OutboxEntry[], nowMs: number): OutboxEntry[] {
  return outsideTheWindow(entries, "answer", nowMs);
}

// The answers of `reviewOf`, counted by run, for the row that heads each
// run. An answer to an item that was in no run counts under the rest, so
// that every answer waiting for review has a row to be reached from.
export function notSentOf(entries: readonly OutboxEntry[], nowMs: number): { blocking: number; rest: number } {
  const counts = { blocking: 0, rest: 0 };
  for (const entry of reviewOf(entries, nowMs)) counts[entry.run ?? "rest"] += 1;
  return counts;
}

// One reading of the outbox at a moment: every entry of this device's,
// oldest first, then by id; those of its answers that wait for John's
// review, which are entries of `all`; and their number by run.
export interface OutboxReading { all: OutboxEntry[]; review: OutboxEntry[]; notSent: { blocking: number; rest: number } }

export class Outbox {
  readonly #db: IDBDatabase;
  // The device whose entries these are: the one the session's pairing gave.
  readonly #deviceId: string;
  #ended = false;

  constructor(db: IDBDatabase, deviceId: string) {
    this.#db = db;
    this.#deviceId = deviceId;
  }

  // The pairing this outbox was kept for has ended: no write is made from here on.
  end(): void {
    this.#ended = true;
  }

  // Keeps John's answer to the version he was shown, with that version's digest.
  //
  // The checks run in this order, and the first that fails rejects with an
  // OutboxRefused, before anything is read or written:
  // 1. An item that holds a value this build does not know: cannotAnswer.
  //    This comes first, so that a risk level this build does not know is
  //    never read as routine.
  // 2. A Positron item, its fetched copy too: positron (C1.6).
  // 3. A risk level other than routine: riskyOrProtected.
  // 4. An item the device cannot act on, or cannot digest: cannotAnswer.
  //
  // Then, in one transaction: an item that already has an answer of this
  // device's waiting here rejects with cannotAnswer, since hera takes one
  // answer to an item and the second would be lost when it went (C3.1); an
  // `answerId` already kept rejects with the database's own error and leaves
  // that entry as it was; else the entry is put, with this device's id.
  //
  // `tried` says whether a send of the answer may have reached hera before
  // it was put here: it was POSTed and got no answer. Such a record carries
  // the mark `tried` from the one write that enters it, so that no moment
  // exists in which the store holds it unmarked (the head of this file); one
  // given while hera could not be reached carries no such key.
  async enqueueAnswer(shown: Shown<Item>, answer: { key: string; condition: string | null; path: AnswerPath; answerId: string; givenAt: string; holdMs: number;
    tried: boolean }): Promise<void> {
    const item = shown.item;
    if (hasUnknownValues(item)) throw new OutboxRefused("cannotAnswer");
    if (item.positron) throw new OutboxRefused("positron");
    // After the first check the level is one the contracts list, so anything but routine is risky or protected.
    if (item.risk.level !== "routine") throw new OutboxRefused("riskyOrProtected");
    if (!deviceCanAct(item)) throw new OutboxRefused("cannotAnswer");

    // Before the transaction opens: a transaction does not outlive a wait for anything but its own requests.
    const digest = await digestOfItem(item);
    if (digest === null) throw new OutboxRefused("cannotAnswer");
    const entry: OutboxEntry = {
      id: answer.answerId, kind: "answer", target: item.id, key: answer.key, condition: answer.condition, path: answer.path, digest,
      text: null, title: item.asker.title ?? item.id, run: item.stream === null ? null : runOf(item), given_at: answer.givenAt,
      hold_ms: answer.holdMs, shown_message_id: null,
    };

    // The pairing may have ended while the digest was computed: `#write` refuses then.
    const store = this.#write();
    const done = committed(store.transaction);
    const read = store.getAll();
    let waiting = false;
    // The write is asked for inside the read's own event, while the transaction is surely still active.
    read.addEventListener("success", () => {
      const records: unknown[] = read.result;
      waiting = entriesOf(records, this.#deviceId).some((one) => one.kind === "answer" && one.target === entry.target);
      if (waiting) return;
      const record = { ...entry, device_id: this.#deviceId };
      // `add`, not `put`: under an id already kept it fails, and the transaction with it.
      store.add(answer.tried ? { ...record, tried: true } : record, entry.id);
    });
    await done;
    if (waiting) throw new OutboxRefused("cannotAnswer");
  }

  // Keeps John's message to the chat, with what the chat showed at the tap.
  //
  // A Positron chat, its fetched copy too, rejects with an OutboxRefused
  // `positron` before anything is read or written (C1.6). Then, in one
  // transaction over the outbox and the cache: a chat whose record in the
  // cache is a Positron chat's rejects `positron` likewise, whatever `chat`
  // says, as the snapshot of a model that has not heard of the chat's turn,
  // and nothing is written (the head of this file); a `messageId` already
  // kept rejects with the database's own error and leaves that entry as it
  // was; else the entry is put, with this device's id. A chat takes any
  // number of messages, each under its own id.
  //
  // The entry is titled as an answer's is, by the asker's title or the
  // chat's id, and keeps the chat's run, or none for a chat out of the
  // stream. What it names as shown is the tap's value and no other: there is
  // no parameter here for an id, and a tap is made by the record of what the
  // chat's list drew alone (chat/drawn.ts; 7.7 points 2 and 4).
  //
  // `tried` says whether a send of the message may have reached hera before
  // it was put here: it was POSTed and got no answer, or it goes under an id
  // that went out before. Such a record carries the mark `tried` from the
  // one write that enters it, as `markTried` would leave it, so that no
  // moment exists in which the store holds it unmarked (the head of this
  // file); one that was sent by no one carries no such key.
  async enqueueMessage(chat: Item, message: { messageId: string; text: string; givenAt: string; holdMs: number; tap: ShownAtTap; tried: boolean }): Promise<void> {
    if (chat.positron) throw new OutboxRefused("positron");
    const entry: OutboxEntry = {
      id: message.messageId, kind: "message", target: chat.id, key: null, condition: null, path: null, digest: null, text: message.text,
      title: chat.asker.title ?? chat.id, run: chat.stream === null ? null : runOf(chat), given_at: message.givenAt, hold_ms: message.holdMs,
      shown_message_id: message.tap.shown_message_id,
    };

    const tx = this.#writeOver([STORE, CACHE]);
    const done = committed(tx);
    const kept = tx.objectStore(CACHE).get(itemKey(chat.id));
    let positron = false;
    // The write is asked for inside the read's own event, while the transaction is surely still active.
    kept.addEventListener("success", () => {
      positron = keptAsPositron(kept.result);
      // `add`, not `put`: under an id already kept it fails, and the transaction with it.
      if (positron) return;
      const record = { ...entry, device_id: this.#deviceId };
      tx.objectStore(STORE).add(message.tried ? { ...record, tried: true } : record, entry.id);
    });
    await done;
    if (positron) throw new OutboxRefused("positron");
  }

  // Takes this device's message `id` out of the outbox for the open composer
  // of its chat, and gives its entry: one transaction reads the record and
  // deletes it, so that of two windows one is handed the text. Null, with
  // nothing deleted, where the store holds no message of this device's under
  // the id: an id not kept, an answer, another device's record. A message is
  // taken whether or not a send of it was tried: its text goes back with its
  // id, and a send of the same text under that id is a replay of the first
  // to hera (C3.1).
  async takeMessage(id: string): Promise<OutboxEntry | null> {
    const store = this.#write();
    const done = committed(store.transaction);
    const read = store.get(id);
    let taken: OutboxEntry | null = null;
    // The deletion is asked for inside the read's own event, while the transaction is surely still active.
    read.addEventListener("success", () => {
      const entry = this.#messageOf(read.result);
      if (entry === null) return;
      store.delete(id);
      taken = entry;
    });
    await done;
    return taken;
  }

  // Moves this device's message `id` back to its chat while no composer of
  // the chat is open: in one transaction over the outbox, the drafts and the
  // cache, the entry leaves the outbox and the chat's stored draft becomes
  // the entry's text, then what the draft kept on a line of its own, or the
  // text alone where it kept none. The text is never in neither store.
  //
  // It says what became of the message (MessageMove), and changes nothing
  // but where it says `moved`. The checks run in this order: no message of
  // this device's under the id, or one without a text, `gone`; the cache's
  // record of its chat a Positron chat's, `positron`, since no draft may
  // keep that chat's words (the head of this file), and before the mark, so
  // that the caller hears of words the store may not hold whatever was
  // tried; a record that carries the mark `tried`, `tried`.
  async moveMessageToDraft(id: string): Promise<MessageMove> {
    const tx = this.#writeOver([STORE, DRAFTS, CACHE]);
    const done = committed(tx);
    const outbox = tx.objectStore(STORE), drafts = tx.objectStore(DRAFTS);
    let moved: MessageMove = "gone";
    const read = outbox.get(id);
    // Each request is asked for inside the event of the one before, while the transaction is surely still active.
    read.addEventListener("success", () => {
      const record: unknown = read.result;
      const entry = this.#messageOf(record);
      const text = entry?.text ?? null;
      if (entry === null || text === null) return;
      const key = draftKey(entry.target);
      const chat = tx.objectStore(CACHE).get(itemKey(entry.target));
      chat.addEventListener("success", () => {
        if (keptAsPositron(chat.result)) {
          moved = "positron";
          return;
        }
        if (wasTried(record)) {
          moved = "tried";
          return;
        }
        const draft = drafts.get(key);
        draft.addEventListener("success", () => {
          const kept: unknown = draft.result;
          outbox.delete(id);
          drafts.put(typeof kept === "string" && kept !== "" ? text + "\n" + kept : text, key);
          moved = "moved";
        });
      });
    });
    await done;
    return moved;
  }

  // The entries of both kinds given within 600 s of `nowMs`, either way,
  // which go by themselves once hera answers; oldest first, then by id.
  async due(nowMs: number): Promise<OutboxEntry[]> {
    return (await this.all()).filter((entry) => goesByItself(entry, nowMs));
  }

  // The answers 600 s old or older, or dated more than 600 s after `nowMs`,
  // which wait for John's review and go only on his tap (`reviewOf`).
  async review(nowMs: number): Promise<OutboxEntry[]> {
    return reviewOf(await this.all(), nowMs);
  }

  // The messages 600 s old or older, or dated more than 600 s after `nowMs`,
  // which go back to their composer. Reading them removes none.
  async expiredMessages(nowMs: number): Promise<OutboxEntry[]> {
    return outsideTheWindow(await this.all(), "message", nowMs);
  }

  // The answers of `review`, counted by run, for the row that heads each
  // run (`notSentOf`).
  async notSentCounts(nowMs: number): Promise<{ blocking: number; rest: number }> {
    return notSentOf(await this.all(), nowMs);
  }

  // Every entry of this device's, whatever its age; oldest first, then by
  // id: one `getAll` in one read-only transaction. Every other read is made
  // of this one, so none lists another device's.
  async all(): Promise<OutboxEntry[]> {
    const records: unknown[] = await requested(this.#db.transaction(STORE).objectStore(STORE).getAll());
    return entriesOf(records, this.#deviceId);
  }

  // What the outbox holds at `nowMs`, of one read (`all`): every entry, the
  // answers under the review and their number by run, each computed from the
  // entries of that read, so that the three agree and one transaction is
  // opened where asking each by itself opens three.
  async reading(nowMs: number): Promise<OutboxReading> {
    const all = await this.all();
    return { all, review: reviewOf(all, nowMs), notSent: notSentOf(all, nowMs) };
  }

  // Removes the entry `id`, once it is sent or discarded. An id that is not kept is ignored.
  async remove(id: string): Promise<void> {
    const store = this.#write();
    store.delete(id);
    await committed(store.transaction);
  }

  // Removes the entry `id`, and says whether that leaves its answer unsent
  // for certain: the outbox held it, and no send of it was tried
  // (`markTried`). False when another write removed it first, so that what
  // is taken out of the outbox is handed on by the one write that removed
  // it, and false for an entry that carries the mark, whose answer may have
  // reached hera; it is removed all the same.
  async take(id: string): Promise<boolean> {
    const store = this.#write();
    // The requests of a transaction run in the order asked, so the record is read before it is deleted.
    const held = store.get(id);
    store.delete(id);
    await committed(store.transaction);
    const record: unknown = held.result;
    return record !== undefined && !wasTried(record);
  }

  // Marks the entry `id` as one a send of which was tried, in one
  // transaction, and says whether it did: false for an id under which the
  // store holds no record of this device's, an entry that has gone since it
  // was read among them, which is then not put back. Whoever sends an entry
  // calls this first and makes the POST only on true, so that an entry
  // `take` found unmarked is one no window sent (the head of this file). A
  // second send of an entry marks it again.
  //
  // The mark written on a record that had none carries `tried_once`, which
  // says that it stands on this one send; on a record that carried the mark
  // already, whoever wrote it, `tried_once` is taken away, so that no later
  // `untried` takes off a mark an earlier send or the entering left.
  async markTried(id: string): Promise<boolean> {
    const store = this.#write();
    const done = committed(store.transaction);
    const read = store.get(id);
    let marked = false;
    // The write is asked for inside the read's own event, while the transaction is surely still active.
    read.addEventListener("success", () => {
      const record: unknown = read.result;
      if (!isOf(record, this.#deviceId)) return;
      const kept: { tried?: unknown; tried_once?: unknown } = { ...record, tried: true };
      if (wasTried(record)) delete kept.tried_once;
      else kept.tried_once = true;
      store.put(kept, id);
      marked = true;
    });
    await done;
    return marked;
  }

  // Takes the mark off the entry `id`, in one transaction: the send that
  // wrote it was never signed, so nothing of it reached hera, and the entry
  // is again one no window sent, which `take` says is unsent for certain and
  // `moveMessageToDraft` moves. Only a mark that stands on that one send is
  // taken off, one that carries `tried_once` (`markTried`): a mark an
  // earlier send left, whose POST may have reached hera, and one the entry
  // was entered with, stay. An id under which the store holds no record of
  // this device's, and a record that carries no such mark, are left as they
  // are.
  async untried(id: string): Promise<void> {
    const store = this.#write();
    const read = store.get(id);
    // The write is asked for inside the read's own event, while the transaction is surely still active.
    read.addEventListener("success", () => {
      const record: unknown = read.result;
      if (!isOf(record, this.#deviceId) || !triedOnce(record)) return;
      const kept: { tried?: unknown; tried_once?: unknown } = { ...record };
      delete kept.tried;
      delete kept.tried_once;
      store.put(kept, id);
    });
    await committed(store.transaction);
  }

  // The item `itemId` is a Positron item now: the title of every record
  // that names it as its target, kept while it was a personal item's, is
  // rewritten to the item's id, which is what an entry is titled by when its
  // item gives no title, in one transaction. A Positron item's title is text
  // the store may not hold (C1.6; the design, 7.3), whatever device the
  // record is of. Every other key of the record stands, so the answer still
  // waits and goes as it was given. Which record carries such a title is the
  // cache's to say (`titledFor` of cache.ts), whose write of the item's
  // Positron snapshot, and whose sweep at the start of a session, rewrite it
  // by the same rule in their own transactions; this is for the window whose
  // flow hears of the item's turn with the entry in its hands.
  async withholdTitle(itemId: string): Promise<void> {
    const store = this.#write();
    const keys = store.getAllKeys();
    const values = store.getAll();
    // Both lists are in the keys' order, and the second read's event comes after the first's.
    values.addEventListener("success", () => {
      const records: unknown[] = values.result;
      keys.result.forEach((key, index) => {
        const record = records[index];
        if (titledFor(record, [itemId])) store.put({ ...record, title: itemId }, key);
      });
    });
    await committed(store.transaction);
  }

  // Removes every record that was not given under this device: another
  // device's, which a window on an ended pairing left, and one that names no
  // device, in one transaction. This device's own records are left, those no
  // read can list among them.
  async removeOthers(): Promise<void> {
    const store = this.#write();
    const keys = store.getAllKeys();
    const values = store.getAll();
    // Both lists are in the keys' order, and the second read's event comes after the first's.
    values.addEventListener("success", () => {
      const records: unknown[] = values.result;
      keys.result.forEach((key, index) => {
        if (!isOf(records[index], this.#deviceId)) store.delete(key);
      });
    });
    await committed(store.transaction);
  }

  // Removes every record of the store. A pairing's commit and a revocation
  // do not call it: each empties the store in its own transaction (db.ts).
  async empty(): Promise<void> {
    const store = this.#write();
    store.clear();
    await committed(store.transaction);
  }

  // The entry of a record of the store that is a message of this device's; null for any other record, and for none.
  #messageOf(stored: unknown): OutboxEntry | null {
    const entry = isOf(stored, this.#deviceId) ? entryOf(stored) : null;
    return entry !== null && entry.kind === "message" ? entry : null;
  }

  // The store in a new `readwrite` transaction of its own; it throws, with nothing asked, once the pairing has ended.
  #write(): IDBObjectStore {
    if (this.#ended) throw new Error("the pairing this outbox was kept for has ended");
    return this.#db.transaction(STORE, "readwrite").objectStore(STORE);
  }

  // A new `readwrite` transaction over `stores`, the outbox among them; it throws, with nothing asked, once the pairing has ended.
  #writeOver(stores: string[]): IDBTransaction {
    if (this.#ended) throw new Error("the pairing this outbox was kept for has ended");
    return this.#db.transaction(stores, "readwrite");
  }
}
