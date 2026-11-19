// The outbox (the design, 7.5; S9.5): the answers John gave while hera could
// not be reached, waiting to be sent, each the record under its `id` in the
// store `outbox`. Outbox.swift, carried, for answers; a chat message's
// entering, and its move back to a draft, are the chat's (W3), and the reads
// here list a message's entry beside the answers'.
//
// What it holds (7.3): routine answers of personal items only. Nothing of a
// Positron item, no risky or protected answer, no Reply and no held Chat is
// ever kept; an answer the outbox refuses is refused before anything is read
// or written. An entry keeps what every send of it repeats, so that hera
// takes each send for the same answer (C3.1): the id, the key, the condition,
// the path, the tap's time and hold, and the digest of the version John was
// shown, computed here from that version and never taken from the served
// digest (7.6). It is signed only when it is sent, and the outbox sends
// nothing itself: whoever sends an entry, or discards it, removes it.
//
// An entry given within 600 s of now, either way, goes by itself once hera
// answers (`due`). Past that, older or dated further ahead, an answer waits
// for John's review (`review`, `notSentCounts`) and a message goes back to
// its composer (`expiredMessages`). An entry dated more than 600 s ahead was
// given by a clock set back since, and the device cannot tell how long ago
// the tap was, so it never goes by itself; neither does one whose time
// cannot be read.
//
// Every write is one `readwrite` transaction, done when it completes. Once
// the pairing the outbox was kept for has ended (`end`), a write is refused
// before it asks anything of the database: a pairing's commit and a
// revocation empty the store, and an answer given under the old pairing must
// not land among the new one's.
//
// An outbox is one device's. Each record carries, beside its entry, the id
// of the device it was given under (`device_id`), and every read lists the
// entries of this outbox's device alone: a window still on a pairing that
// another window has replaced closes its session only at its next sync, and
// what it writes meanwhile lands in the store the new pairing owns. Such a
// record, and one that names no device, is no entry here: it is never
// listed, counted or sent, it stands in no answer's way, and `removeOthers`,
// which the start of a session calls, takes it out. A chat message's
// entering (W3) keeps its record with the device's id likewise.
//
// A record also carries, once a send of its entry was tried, the mark
// `tried` (`markTried`): whoever sends an entry writes it before the POST,
// and sends only what it marked. So an entry taken out of the store with no
// mark (`take`) was sent by no window and will be sent by none, the store's
// own transactions deciding which came first, the mark or the taking; one
// taken out with the mark may have reached hera. The mark is the record's
// alone: an entry reads the same with it, and is due as before, since every
// send of it is the same answer to hera (C3.1).
import { digestOfItem } from "../digest";
import { deviceCanAct } from "../item/canAct";
import type { Shown } from "../item/copies";
import type { AnswerPath } from "../net/endpoints";
import { runOf } from "../stream/local";
import type { Run } from "../stream/local";
import { hasUnknownValues } from "../wire/item";
import type { Item } from "../wire/item";
import { parseWireTime } from "../wire/time";
import { committed, requested } from "./db";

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
  // none, and once the item has turned Positron (`withholdTitle`).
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

// Why the outbox refuses an answer.
// - positron: the item is Positron's, so nothing of it may be stored (C1.6).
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

// The store.
const STORE = "outbox";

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
// tried: anything under `tried` but false. Only `markTried` writes the key,
// and what cannot be read under it is read as a send tried.
function wasTried(stored: unknown): boolean {
  if (typeof stored !== "object" || stored === null) return false;
  const kept: { tried?: unknown } = stored;
  return kept.tried !== undefined && kept.tried !== false;
}

// Whether a record of the store names the item `itemId` as its target under
// a title other than that id.
function titledFor(stored: unknown, itemId: string): stored is object {
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return false;
  const kept: { target?: unknown; title?: unknown } = stored;
  return kept.target === itemId && kept.title !== itemId;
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
  const order = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  return entries.sort((a, b) => order(a.given_at, b.given_at) || order(a.id, b.id));
}

// Whether the entry goes by itself at `nowMs`: it was given less than 600 s
// before, and no more than 600 s after, to the millisecond. `due` lists by
// it, and whoever sends the entries one after another judges each by it
// again as its turn comes.
export function goesByItself(entry: OutboxEntry, nowMs: number): boolean {
  const given = parseWireTime(entry.given_at);
  return given !== null && given > nowMs - OUTBOX_WINDOW_MS && given <= nowMs + OUTBOX_WINDOW_MS;
}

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
  async enqueueAnswer(shown: Shown<Item>, answer: { key: string; condition: string | null; path: AnswerPath; answerId: string; givenAt: string; holdMs: number }): Promise<void> {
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
      // `add`, not `put`: under an id already kept it fails, and the transaction with it.
      if (!waiting) store.add({ ...entry, device_id: this.#deviceId }, entry.id);
    });
    await done;
    if (waiting) throw new OutboxRefused("cannotAnswer");
  }

  // The entries of both kinds given within 600 s of `nowMs`, either way,
  // which go by themselves once hera answers; oldest first, then by id.
  async due(nowMs: number): Promise<OutboxEntry[]> {
    return (await this.all()).filter((entry) => goesByItself(entry, nowMs));
  }

  // The answers 600 s old or older, or dated more than 600 s after `nowMs`,
  // which wait for John's review and go only on his tap.
  review(nowMs: number): Promise<OutboxEntry[]> {
    return this.#outsideTheWindow("answer", nowMs);
  }

  // The messages 600 s old or older, or dated more than 600 s after `nowMs`,
  // which go back to their composer. Reading them removes none.
  expiredMessages(nowMs: number): Promise<OutboxEntry[]> {
    return this.#outsideTheWindow("message", nowMs);
  }

  // The answers of `review`, counted by run, for the row that heads each
  // run. An answer to an item that was in no run counts under the rest, so
  // that every answer waiting for review has a row to be reached from.
  async notSentCounts(nowMs: number): Promise<{ blocking: number; rest: number }> {
    const counts = { blocking: 0, rest: 0 };
    for (const entry of await this.review(nowMs)) counts[entry.run ?? "rest"] += 1;
    return counts;
  }

  // Every entry of this device's, whatever its age; oldest first, then by
  // id. Every other read is made of this one, so none lists another device's.
  async all(): Promise<OutboxEntry[]> {
    const records: unknown[] = await requested(this.#db.transaction(STORE).objectStore(STORE).getAll());
    return entriesOf(records, this.#deviceId);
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
  async markTried(id: string): Promise<boolean> {
    const store = this.#write();
    const done = committed(store.transaction);
    const read = store.get(id);
    let marked = false;
    // The write is asked for inside the read's own event, while the transaction is surely still active.
    read.addEventListener("success", () => {
      const record: unknown = read.result;
      if (!isOf(record, this.#deviceId)) return;
      store.put({ ...record, tried: true }, id);
      marked = true;
    });
    await done;
    return marked;
  }

  // The item `itemId` is a Positron item now: the title of every record
  // that names it as its target, kept while it was a personal item's, is
  // rewritten to the item's id, which is what an entry is titled by when its
  // item gives no title, in one transaction. A Positron item's title is text
  // the store may not hold (C1.6; the design, 7.3), whatever device the
  // record is of. Every other key of the record stands, so the answer still
  // waits and goes as it was given.
  async withholdTitle(itemId: string): Promise<void> {
    const store = this.#write();
    const keys = store.getAllKeys();
    const values = store.getAll();
    // Both lists are in the keys' order, and the second read's event comes after the first's.
    values.addEventListener("success", () => {
      const records: unknown[] = values.result;
      keys.result.forEach((key, index) => {
        const record = records[index];
        if (titledFor(record, itemId)) store.put({ ...record, title: itemId }, key);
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

  // The entries of `kind` that `due` does not list at `nowMs`.
  async #outsideTheWindow(kind: OutboxEntry["kind"], nowMs: number): Promise<OutboxEntry[]> {
    return (await this.all()).filter((entry) => entry.kind === kind && !goesByItself(entry, nowMs));
  }

  // The store in a new `readwrite` transaction of its own; it throws, with nothing asked, once the pairing has ended.
  #write(): IDBObjectStore {
    if (this.#ended) throw new Error("the pairing this outbox was kept for has ended");
    return this.#db.transaction(STORE, "readwrite").objectStore(STORE);
  }
}
