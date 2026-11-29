// The whole reads of items that one session makes (C3.2:
// `GET /v1/items/{item_id}`), as one thing. hera gives a device 30 reads of
// an item a minute (the design, 13.9), and several askers of one opening
// want the same item whole: the item's screen for the item it shows and the
// one the pass comes to next, the questions pinned over a chat, a Positron
// chat's model, and the session itself for the tag a path is written with.
// Each of them asks here, and hera is asked once (the coordinator's ruling
// R1 of 2026-11-20).
//
// A read on its way is shared. An asker that comes while a read of the item
// is out is given that read, where it was begun under the asker's own word
// (`under`): the session's word is what it will judge the answer by, the
// text cache's epoch and the item's marks, so that a read begun before a
// purge or a mark is never the read of an asker that came after it.
//
// A copy that landed is given again. What a read brought is kept, in memory
// only, and an asker is given it in place of a read until something says
// that the item may have changed. No clock says so: hera writes one `item`
// event for each change of an item, which takes the item's next `rev`
// (C2.1), and the stream carries every event to a device that is heard, so
// while hera is heard a copy at the `rev` of hera's latest word of the item
// is the item as hera holds it. What ends a copy:
//
// - `heard`: an event's snapshot of the item above the copy's `rev`;
// - `changed`: a change that no `rev` here tells of, which is a snapshot
//   marked as superseded, hera's 409 `item_changed` to a write, and a write
//   of this device to the item, as it begins and as it is answered;
// - `forget`: a resync, hera no longer heard or heard anew, a purge, which
//   the page's leaving the front makes, an event that could not be read,
//   and the session's end.
//
// An event that could not be read may name no item (net/sync.ts), and then
// nothing says which item hera changed: the engine counts each, and at a
// rise of that count every copy ends. One that names its item marks that
// item besides (`changed`); the count does not tell the two apart.
//
// A read that is out when one of these comes brings the askers it had what
// it brings, since each judges it by its own word, and is joined by no
// later asker, who begins a read of its own. One that `changed` or `forget`
// came over leaves no copy, and one that a snapshot was `heard` over leaves
// one only where it brings that snapshot's `rev` or above.
// Whoever makes the reads says what may be kept at all (`mayKeep`): the
// session keeps no Positron item, whose text lives in the text cache alone
// (C1.6), nothing that came while hera was not heard, and no copy that the
// snapshot it holds stands against.
//
// What a copy is good for is what a fresh read is good for, and no more: an
// answer is given against the version the screen shows, by that version's
// digest, and hera judges it (C5.1; item/copies.ts), so a copy that hera has
// since replaced costs a refused answer and never a wrong one. That is all
// the one window left open costs: hera is held as heard until the stream
// has brought no byte for 45 s (net/stream.ts), and an event lost in such a
// silence ends no copy before the silence is seen.
import { GatewayError } from "../net/client";
import type { Endpoint } from "../net/endpoints";
import type { Item } from "../wire/item";

// How many whole copies are kept: the two a screen draws, the questions
// pinned over a chat, and what a pass over some ten items opens, three
// times over. The one given longest ago goes first.
export const LANDED_KEPT = 32;

// What the reads are given: the read itself, which rejects as the client
// does, and whether a copy that landed may be kept.
export interface ItemReadsDeps {
  read: (id: string) => Promise<Item>;
  mayKeep: (item: Item) => boolean;
}

// A read that is out: its item, the word it was begun under, what it will bring, whether a change came over it, and the highest `rev` heard of its item meanwhile.
interface Flight { id: string; under: string; read: Promise<Item>; spoiled: boolean; heardRev: number }

export class ItemReads {
  readonly #deps: ItemReadsDeps;
  // The read of each item that an asker may join, by id: the newest that is out, while no change has come over it.
  readonly #joined = new Map<string, Flight>();
  // Every read that is out, one that is joined no more among them.
  readonly #out = new Set<Flight>();
  // The copies that landed, by id, the one given longest ago first.
  readonly #landed = new Map<string, Item>();

  constructor(deps: ItemReadsDeps) {
    this.#deps = deps;
  }

  // The item `id` whole, for an asker under the word `under`: the copy that
  // landed, while nothing has ended it; else the read that is out, where it
  // was begun under that word and no change has come over it; else a read of
  // the asker's own. It rejects as the read does, for every asker of it.
  whole(id: string, under: string): Promise<Item> {
    const landed = this.#landed.get(id);
    if (landed !== undefined) {
      // Given now, so the last to go.
      this.#landed.delete(id);
      this.#landed.set(id, landed);
      return Promise.resolve(landed);
    }
    const out = this.#joined.get(id);
    if (out !== undefined && out.under === under) return out.read;
    const flight: Flight = { id, under, spoiled: false, heardRev: 0, read: this.#deps.read(id).then(
      (item) => {
        this.#ended(flight);
        if (!flight.spoiled && item.rev >= flight.heardRev && this.#deps.mayKeep(item)) this.#keep(item);
        return item;
      },
      (error: unknown) => {
        this.#ended(flight);
        throw error;
      },
    ) };
    this.#joined.set(id, flight);
    this.#out.add(flight);
    return flight.read;
  }

  // An event's snapshot of the item `id` at `rev`: a copy below it is no
  // longer the item as hera holds it; a read that is out is to bring no
  // less, to be kept; and that read is joined no more, since it began before
  // this word of hera's and may bring the version before it, which is its
  // askers' to judge and no later asker's.
  heard(id: string, rev: number): void {
    const landed = this.#landed.get(id);
    if (landed !== undefined && rev > landed.rev) this.#landed.delete(id);
    for (const flight of this.#out) if (flight.id === id) flight.heardRev = Math.max(flight.heardRev, rev);
    this.#joined.delete(id);
  }

  // The item `id` changed in a way no `rev` here tells of: its copy goes, and the reads of it that are out leave none and are joined no more.
  changed(id: string): void {
    this.#landed.delete(id);
    for (const flight of this.#out) if (flight.id === id) flight.spoiled = true;
    this.#joined.delete(id);
  }

  // Nothing read before now is the item as hera holds it for sure: every copy goes, and every read that is out leaves none and is joined no more.
  forget(): void {
    this.#landed.clear();
    for (const flight of this.#out) flight.spoiled = true;
    this.#joined.clear();
  }

  // The read `flight` has ended: it is out no longer, and joined no more.
  #ended(flight: Flight): void {
    this.#out.delete(flight);
    if (this.#joined.get(flight.id) === flight) this.#joined.delete(flight.id);
  }

  // Keeps `item` as the copy of its id, unless a copy above it is held, and lets the copy given longest ago go past LANDED_KEPT.
  #keep(item: Item): void {
    const held = this.#landed.get(item.id);
    if (held !== undefined && held.rev > item.rev) return;
    this.#landed.delete(item.id);
    this.#landed.set(item.id, item);
    for (const id of this.#landed.keys()) {
      if (this.#landed.size <= LANDED_KEPT) break;
      this.#landed.delete(id);
    }
  }
}

// The item a call writes to, by its id: the one its path names, an item's
// own (`/v1/items/{id}/...`) or a chat's, which is an item too
// (`/v1/chats/{id}/...`); null for a read, and for a call whose path names
// no one item, as a batch's, the opening of a chat and a hold's end, of
// which the stream tells.
export function writeTarget(endpoint: Pick<Endpoint<unknown>, "method" | "path">): string | null {
  if (endpoint.method === "GET") return null;
  const parts = endpoint.path.split("/");
  // "", "v1", "items" or "chats", the id, and what is asked of it.
  if (parts.length < 5 || parts[1] !== "v1" || (parts[2] !== "items" && parts[2] !== "chats")) return null;
  return parts[3] ?? null;
}

// The longest wait of hera's that a read waits out, in seconds: a few. hera
// asks a device that is past its 30 reads of an item a minute to wait until
// the next is earned, 2 s at the most, and an address past its rate 1 s
// (gateway/agent_inbox/limits.py); a longer wait is no pause of a screen
// that is opening, and is John's to see.
export const RETRY_WAIT_MOST_S = 5;

// hera's own wait for the refusal `error`, in seconds, where it is one that
// is waited out: a 429 that names a wait of RETRY_WAIT_MOST_S at the most.
// Null for every other failure, a 429 that names none among them. It is the
// one cap for a read that is waited out, by whoever waits: the read itself
// (`onceMoreAfterHerasWait`), and the screen that reads the item John is
// looking at once more after a refusal (item/screenModel.ts).
export function herasWait(error: unknown): number | null {
  if (!(error instanceof GatewayError) || error.kind !== "refused" || error.status !== 429) return null;
  const waitS = error.refusal?.error.retry_after_s ?? null;
  return waitS !== null && waitS >= 0 && waitS <= RETRY_WAIT_MOST_S ? waitS : null;
}

// What `read` brings, a read of a screen's: where hera refuses it for its
// rate and names a wait of a few seconds, the read is asked again once that
// wait is over (`wait`), once, and what the second brings is the read's
// own, a second refusal too (the coordinator's ruling R2 of 2026-11-20). No
// other failure is asked again, and no write goes through here: a write is
// John's to send again.
export async function onceMoreAfterHerasWait<T>(read: () => Promise<T>, wait: (ms: number) => Promise<void>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    const waitS = herasWait(error);
    if (waitS === null) throw error;
    await wait(waitS * 1_000);
    return read();
  }
}
