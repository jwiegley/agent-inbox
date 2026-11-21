// The app's wiring (the design, 5.2 to 5.4, 7.3 and 7.4): what the page is
// below its screens. It opens on the cache, keeps one sync engine for the
// pairing in force, runs the pairing flow, and ends everything of a pairing
// when hera revokes the device or takes a later pairing in its place. Of the
// native InboxApp it ports the start, the pairing in force, the revocation
// and the front and back, and nothing of its screens.
//
// The phase is `starting` until start() has read the key store, then `paired`
// while the page keeps an active key and `unpaired` while it keeps none.
//
// The pairing in force has one client, which signs as its key and writes
// each answer's and each message's id to the app's journal before it signs
// it (the design, 5.5), and one engine over that client, which syncs while
// the page is visible and fills the cells. They are made when an active key
// is read, at the start or once hera has taken a pairing, and they end
// together:
//
// - At a revocation (5.3). The stores are wiped and the device's key
//   deleted, where the database's active key is still that device's, and the
//   page is unpaired. A pending key, of a later pairing on its way, stays.
// - Before a later pairing's commit (5.2). The engine stops and the client
//   ends before the commit's transaction is opened, so that nothing of the
//   pairing that ends is written into the stores of the one hera took.
//
// The database is every tab's and window's of the browser (7.8), so the key
// this page runs under may stop being the database's active one: another
// window pairs the browser again, or reads a revocation first. The page then
// ends what worked for the old key, reads the key again and goes on as the
// device the database names, or unpaired where it names none. It learns of
// it from hera, at the old device's revocation, and by looking: at each sync
// and each time it is shown, it reads which key is the database's active
// one. Each of these changes of what is in force is made one at a time, in
// the order asked.
//
// The pairing in force has one watch too (security/watch.ts), which makes
// the device's three checks (5.5): it is made where the engine is and
// started before it, tells the engine which audit record each page is asked
// from, is handed each of the engine's changes as the engine reports it, and
// is stopped where the client ends. The alarms it holds are the app's.
//
// The pairing in force also has one session (app/session.ts), which the
// stream's and the item's screens stand on: it is made where the engine is,
// on what the cache held, is handed each of the engine's changes after the
// app's own cells have taken theirs, one after another, hears the engine's
// state and the page's visibility, and is closed where the client ends.
//
// The screens read the cells and call the four methods. Nothing here draws.
import { KeyStore, fingerprint } from "../crypto/key";
import type { ActiveKey } from "../crypto/key";
import { GatewayClient } from "../net/client";
import type { Identity } from "../net/client";
import { SyncEngine } from "../net/sync";
import type { Connection, FaultKind, SyncChange, SyncState } from "../net/sync";
import { Cell } from "../observe";
import type { ChannelPort, LockPort } from "../ports";
import type { DeviceAlarm } from "../security/alarms";
import { Journal } from "../security/journal";
import { SecurityState } from "../security/state";
import { SecurityWatch } from "../security/watch";
import { Cache } from "../store/cache";
import type { CacheSnapshot, Found, PageWrite, Stand } from "../store/cache";
import { wipeRevoked } from "../store/db";
import { SettingsStore } from "../store/settings";
import { DecodeError } from "../wire/decode";
import type { Device } from "../wire/device";
import type { Health } from "../wire/health";
import type { Item } from "../wire/item";
import type { Counts } from "../wire/sync";
import { PairingFlow } from "./pairingFlow";
import { InboxSession } from "./session";

// What the page hands the app: its database, its network, its clock and what the browser says of its storage.
export interface AppEnv {
  // The page's database, opened (store/db.ts).
  db: IDBDatabase;
  fetch: typeof fetch;
  // The page's own origin, as `location.origin` spells it: every call goes there, and a pairing names it.
  origin: string;
  // The bundle id, 64 hex, which every sync and a pairing report.
  bundle: string;
  // The zone the page shows its times in. The screens read it; nothing here does.
  timeZone: string;
  // The time, in milliseconds since 1970.
  now: () => number;
  // Resolves once `ms` have passed; rejects, and leaves nothing behind, when `signal` aborts first.
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
  // The browser's storage manager (5.4), whose two functions are called as its own members; null in a browser without one.
  storage: { persist(): Promise<boolean>; persisted(): Promise<boolean> } | null;
  // The browser's locks, shared by its tabs and windows (7.8): a pairing
  // holds `pairing`, the outbox's flush `outbox`, and a visible tab `front`.
  locks: LockPort;
  // The one channel between the browser's tabs and windows (7.8): a tab tells the others of a touch it reported.
  channel: ChannelPort;
  // Told the id of each item whose served digest is not the one the page computes, while that check is on (7.6 item 5).
  onDigestMismatch: (itemId: string) => void;
  // Told each fault of the engine once, when it is set, with the error that
  // set it (net/sync.ts): the page writes faultReport's line of it to its
  // console as an error.
  onFault: (kind: FaultKind, error: unknown) => void;
}

// - starting: the key store has not been read yet.
// - unpaired: the page keeps no active key (`This browser is not paired.`).
// - paired: it keeps one, and an engine works for it.
export type Phase = "starting" | "unpaired" | "paired";

// This device, as Settings shows it.
export interface DeviceSummary {
  deviceId: string;
  // C6.5's sig_key_sha256 of the device's key: 64 lowercase hex.
  fingerprint: string;
  // The bundle id the device reports as its build.
  bundle: string;
}

// What the two cells of the engine read while no pairing is in force.
const NO_STATE: SyncState = { name: "unpaired" };
const NO_CONNECTION: Connection = { lastHeardMs: null, lastSyncedMs: null, refusalLine: null, clockOff: false, fault: null };
// What the connection reads once a later build has taken the database: the fault whose line says to reload.
const TAKEN: Connection = { ...NO_CONNECTION, fault: "internal" };
// What a session is opened on where the cache could not be read, and was emptied: nothing, and no sync yet.
const NO_CACHE: CacheSnapshot = { cursor: 0, items: [], counts: null, health: null, roster: null, syncedAt: null };

// What the cell of the alarms reads while no pairing is in force: none, and always this one list.
const NO_ALARMS: DeviceAlarm[] = [];

// The functions of AppEnv, each to be called with no receiver.
type Functions = Pick<AppEnv, "fetch" | "now" | "sleep" | "setTimeout" | "clearTimeout" | "onDigestMismatch" | "onFault">;

// The page's own fetch and timers refuse to run as members of another
// object, the one that holds them here included. So each function is taken
// out of `env` once and called by its own name, as client.ts does. The
// page's fetch is taken under another name, `ask`: a call of the bare name
// stands in client.ts alone (the policy tests' scan of the one door).
function detached(env: AppEnv): Functions {
  const { fetch: ask, now, sleep, setTimeout, clearTimeout, onDigestMismatch, onFault } = env;
  return {
    fetch: (input, init) => ask(input, init),
    now: () => now(),
    sleep: (ms, signal) => sleep(ms, signal),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
    onDigestMismatch: (itemId) => onDigestMismatch(itemId),
    onFault: (kind, error) => onFault(kind, error),
  };
}

// The cache as one pairing's engine writes it. Once the pairing has ended it
// takes no write: each rejects, with nothing asked of the database. An
// engine that was stopped may still have a frame of its stream in hand, read
// and not yet written (sync.ts), and without this its write could come after
// a later pairing's commit and leave an item and a cursor of the old pairing
// in the new one's cache. A write asked for before the end needs no such
// care: its transaction was opened before the commit's, and so runs first.
class PairingCache extends Cache {
  #ended = false;

  end(): void {
    this.#ended = true;
  }

  override stand(): Promise<Stand> {
    return this.#ended ? this.#refused() : super.stand();
  }

  override applyPage(page: PageWrite, at: Stand): Promise<Found> {
    return this.#ended ? this.#refused() : super.applyPage(page, at);
  }

  override applyEvent(seq: number, change: { item?: Item; device?: Device; superseded?: string }, at: Stand): Promise<Found> {
    return this.#ended ? this.#refused() : super.applyEvent(seq, change, at);
  }

  override replaceAll(open: Item[], head: number, syncedAt: number, at: Stand): Promise<Stand | null> {
    return this.#ended ? this.#refused() : super.replaceAll(open, head, syncedAt, at);
  }

  override empty(): Promise<void> {
    return this.#ended ? this.#refused() : super.empty();
  }

  #refused(): Promise<never> {
    return Promise.reject(new Error("the pairing this cache was written for has ended"));
  }
}

// What works for the pairing in force.
interface InForce {
  // The device it works as, and the point of its key: the active record it was opened on.
  readonly deviceId: string;
  readonly point: string;
  readonly client: GatewayClient;
  readonly cache: PairingCache;
  readonly engine: SyncEngine;
  // What the stream's and the item's screens stand on (app/session.ts).
  readonly session: InboxSession;
  // The device's three checks for this pairing (security/watch.ts).
  readonly watch: SecurityWatch;
  // Ends the subscriptions that carry the engine's cells to the app's.
  readonly unmirror: () => void;
}

export class InboxApp {
  readonly phase: Cell<Phase> = new Cell<Phase>("starting");
  // The pairing flow, whose `step` the pairing screens draw and whose `pair`, `paste` and `cancel` they call.
  readonly pairing: PairingFlow;
  // The engine's state and connection (net/sync.ts) while a pairing is in
  // force; `unpaired`, and nothing heard or synced, while none is.
  readonly syncState: Cell<SyncState> = new Cell<SyncState>(NO_STATE);
  readonly connection: Cell<Connection> = new Cell<Connection>(NO_CONNECTION);
  // What hera last sent of each, or the cache held at the open; null before either, and without a pairing.
  readonly counts: Cell<Counts | null> = new Cell<Counts | null>(null);
  readonly health: Cell<Health | null> = new Cell<Health | null>(null);
  readonly roster: Cell<Device[] | null> = new Cell<Device[] | null>(null);
  // This device; null without a pairing.
  readonly device: Cell<DeviceSummary | null> = new Cell<DeviceSummary | null>(null);
  // Whether the browser has promised to keep the page's storage (5.4); null
  // while it has not been asked, and wherever it cannot be.
  readonly persistent: Cell<boolean | null> = new Cell<boolean | null>(null);
  // The events and items the engine passed over because they could not be read (net/sync.ts); 0 without a pairing.
  readonly unreadable: Cell<number> = new Cell<number>(0);
  // The session of the pairing in force; null without a pairing, and from a pairing's end until the next is opened.
  readonly session: Cell<InboxSession | null> = new Cell<InboxSession | null>(null);
  // The answer journal (the design, 5.5; security/journal.ts), over the
  // page's database: the one object every client of a pairing in force
  // records under before it signs an answer's or a message's id. The store
  // is the browser's, so a row another tab wrote is held here too (7.8).
  readonly journal: Journal;
  // The watch of the pairing in force, which makes the device's three checks
  // at each change of the engine (5.5; security/watch.ts); null without a
  // pairing, and from a pairing's end until the next is opened.
  readonly watch: Cell<SecurityWatch | null> = new Cell<SecurityWatch | null>(null);
  // The device alarms that stand, as that watch holds them, earliest raised
  // first: Health shows them first, and the freshness line counts them. []
  // without a pairing.
  readonly alarms: Cell<DeviceAlarm[]> = new Cell<DeviceAlarm[]>(NO_ALARMS);

  readonly #db: IDBDatabase;
  readonly #origin: string;
  readonly #bundle: string;
  readonly #timeZone: string;
  readonly #locks: LockPort;
  readonly #channel: ChannelPort;
  readonly #storage: AppEnv["storage"];
  readonly #fn: Functions;
  readonly #keys: KeyStore;
  #inForce: InForce | null = null;
  // Whether the page is visible, as start() or setVisible() last said.
  #visible = false;
  // The last change of what is in force, settled or on its way: the next one begins after it.
  #changes: Promise<void> = Promise.resolve();
  // True from a pairing's beforeCommit until its commit has been made or
  // found nothing to make: the stores are about to become that pairing's,
  // and nothing is opened on the key they hold until then.
  #committing = false;
  // True once another tab has opened the database at a newer version, which
  // closed this page's connection for good (store/db.ts): nothing more is
  // opened on it, and the connection says to reload.
  #closed = false;

  constructor(env: AppEnv) {
    this.#db = env.db;
    this.#origin = env.origin;
    this.#bundle = env.bundle;
    this.#timeZone = env.timeZone;
    this.#locks = env.locks;
    this.#channel = env.channel;
    this.#storage = env.storage;
    this.#fn = detached(env);
    this.#keys = new KeyStore(env.db);
    this.journal = new Journal(env.db);
    env.db.addEventListener("versionchange", () => this.#taken());
    this.pairing = new PairingFlow({
      db: env.db,
      keys: this.#keys,
      locks: env.locks,
      origin: env.origin,
      bundle: env.bundle,
      // The pairing's own calls name no id to journal, and its client is given no journal.
      clientFor: (identity) => this.#clientFor(identity, false),
      now: this.#fn.now,
      sleep: this.#fn.sleep,
      shown: () => this.#visible,
      persist: () => this.#persist(),
      // After any change on its way, and done before the flow opens the commit's transaction.
      beforeCommit: () => this.#oneAtATime(async () => {
        this.#committing = true;
        if (this.#inForce !== null) this.#end(this.#inForce);
      }),
      onPaired: () => this.#afterCommit(),
      // Nothing was committed: the pairing in force, which beforeCommit ended, works again.
      onUncommitted: () => this.#afterCommit(),
    });
  }

  // At each open of the page, once. It reads whether the storage persists,
  // empties a cache that no sync has confirmed for 7 days (7.3), and reads
  // the key store. With an active key the page is `paired`: the cells take
  // what the cache holds, and an engine is made, which syncs at once when
  // `visible`. Without one it is `unpaired`. Either way a pairing that a
  // reload interrupted while hera waited takes up its wait.
  //
  // It never rejects. A store that cannot be read is no reason to show
  // nothing: a key that cannot be read is no key, and a cache that cannot be
  // read is an empty one, and is emptied (#open).
  async start(visible: boolean): Promise<void> {
    this.#visible = visible;
    await this.#readPersistent();
    try {
      await new Cache(this.#db).pruneStale(this.#fn.now());
    } catch {
      // The same failure meets the read of the cache below, which then shows nothing.
    }
    await this.#oneAtATime(() => this.#open());
    await this.pairing.resume();
  }

  // The page's `visibilitychange`: the engine in force syncs and follows the
  // stream while the page is visible, and gives up whatever is on its way
  // when it is hidden (7.4). A pairing that waits for hera asks at once.
  //
  // A page that is shown reads which key the database holds now, since
  // another window may have changed it while this one was away: with an
  // engine, at the sync the engine begins; without one, here.
  //
  // And it looks again for a pairing's wait to take up: one that another
  // window held when this page last looked, and has left since, as a window
  // that was closed while John was at hera; or this page's own, which its
  // flow let go of while the page was hidden past the lapse. The flow does
  // that only while it has nothing in flight (pairingFlow.ts). Before
  // start() has read the key it is start()'s to do.
  setVisible(visible: boolean): void {
    this.#visible = visible;
    // The session first, so that a change the engine reports as it starts finds the page visible.
    this.#inForce?.session.setVisible(visible);
    this.#inForce?.engine.setVisible(visible);
    if (visible && this.#inForce === null) void this.#follow();
    if (visible && this.phase.get() !== "starting") void this.pairing.resume();
    this.pairing.wake();
  }

  // The browser's `online` event: the engine skips the rest of a delay, and a pairing that waits for hera asks at once.
  online(): void {
    this.#inForce?.engine.online();
    this.pairing.wake();
  }

  // John acknowledged the device alarm `id` (5.5): the store of the pairing
  // in force notes when, and the alarm leaves `alarms` at once. Nothing is
  // sent to hera. It never rejects, and does nothing without a pairing.
  acknowledge(id: string): Promise<void> {
    return this.#inForce?.watch.acknowledge(id) ?? Promise.resolve();
  }

  // Takes the code of a pairing link the page was opened with. Nothing is sent before the tap (5.2).
  offerCode(code: string): Promise<void> {
    return this.pairing.offer(code);
  }

  // A pairing's commit is over, made or not: the page opens on the key the database holds now.
  #afterCommit(): Promise<void> {
    return this.#oneAtATime(async () => {
      this.#committing = false;
      await this.#open();
    });
  }

  // Reads the database's active key, and where it is not the one this page
  // runs under, restarts under it: what worked for the old key ends, and the
  // page opens on the database's, or is `unpaired` where there is none. The
  // key is another's once another tab or window has paired the browser
  // again, or has read a revocation and wiped (7.8); a page that went on
  // under the old key would sign as a device hera may have revoked, and
  // write a replaced pairing's events into the stores of its successor.
  //
  // It does nothing before start() has read the key, nothing while a
  // pairing of this page commits, and nothing once the database is closed. A key store that cannot be read says
  // nothing either way, and the page goes on as it was. It never rejects.
  #follow(): Promise<void> {
    return this.#oneAtATime(async () => {
      if (this.phase.get() === "starting" || this.#committing || this.#closed) return;
      let key: ActiveKey | null;
      try {
        key = await this.#keys.active();
      } catch {
        return;
      }
      const inForce = this.#inForce;
      const same = inForce === null ? key === null : key !== null && key.deviceId === inForce.deviceId && key.point === inForce.point;
      if (!same) await this.#open();
    });
  }

  // Runs `change` once every change asked before it has settled, and settles as it does.
  #oneAtATime<T>(change: () => Promise<T>): Promise<T> {
    const made = this.#changes.then(change);
    this.#changes = made.then(() => undefined, () => undefined);
    return made;
  }

  // What the page does for the database's active key, at the start, once
  // hera has taken a pairing, and whenever the key it ran under is the
  // database's no more: what worked before ends; the cells take what the
  // cache holds, `device` its summary, and a session and an engine are made
  // over a client that signs as that key, visible as the page last was. The
  // session is started on what the cache held before the engine reports
  // anything. Without an active key the page is `unpaired`.
  async #open(): Promise<void> {
    if (this.#inForce !== null) this.#end(this.#inForce);
    if (this.#closed) return;
    const paired = await this.#activeDevice();
    if (paired === null) {
      this.#unpaired();
      return;
    }
    const { key, summary } = paired;
    const cache = new PairingCache(this.#db);
    let kept: CacheSnapshot | null;
    // The page's place in the cache, taken before the read: the engine begins
    // there, and so asks for whatever another window stores from now on.
    let at: Stand | undefined;
    try {
      at = await cache.stand();
      kept = await cache.read();
    } catch (error) {
      at = undefined;
      kept = null;
      // A record that cannot be read, as one an older build kept, has no
      // other way out: the cache is emptied, never the key, and the engine's
      // first sync builds it again from 0 (7.3). A store that cannot be
      // emptied either is the engine's to meet, and to show.
      if (error instanceof DecodeError) await cache.empty().catch(() => undefined);
    }
    const client = this.#clientFor({ deviceId: key.deviceId, privateKey: key.privateKey, point: key.point }, true);
    // Whether this session has rejected a change, or a listener of its
    // answer flow's cells, or of the watch's alarms, has thrown. What the
    // change brought is then missing from its memory until a reload, though
    // the cache holds it, and what the listener was to draw, an alarm among
    // it, is not drawn, so from then on the app's connection carries the
    // `internal` fault, whose line tells John to reload, whatever the
    // engine's own connection says: the engine knows nothing of the
    // session's fault, and its next word would clear it. It stands while
    // this pairing is in force.
    let faulted = false;
    const told = (connection: Connection): Connection => (faulted && connection.fault !== "internal" ? { ...connection, fault: "internal" } : connection);
    // A fault of the session's, or of a listener of the alarms: told, and shown on the app's connection while the session is the one in force.
    const sessionFault = (error: unknown): void => {
      faulted = true;
      this.#sessionFault(error, () => {
        if (this.#inForce?.session === session) this.connection.set(told(this.connection.get()));
      });
    };
    // C5.1's check is a development build's (7.6 item 5): it runs while hera says it is the development gateway, on
    // what the engine brings and on what the session reads itself.
    const checkDigests = (): boolean => this.health.get()?.gateway?.env === "dev";
    const session: InboxSession = new InboxSession({ db: this.#db, client, cache, settings: new SettingsStore(this.#db), locks: this.#locks,
      channel: this.#channel, deviceId: key.deviceId, timeZone: this.#timeZone, now: this.#fn.now, sleep: this.#fn.sleep, setTimeout: this.#fn.setTimeout,
      clearTimeout: this.#fn.clearTimeout, onFault: sessionFault, checkDigests, onDigestMismatch: this.#fn.onDigestMismatch });
    await session.start(kept ?? NO_CACHE);
    // The device's checks for this pairing, over the store `audit` and the
    // app's journal, which this pairing's client writes. It is started
    // before the engine: the alarms that stand are read before any sync. What
    // a listener of them throws is told and shown as the session's faults
    // are, the alarm it was to draw being one John must not miss.
    const watch = new SecurityWatch({ state: new SecurityState(this.#db), journal: this.journal, deviceId: key.deviceId, now: this.#fn.now,
      timeZone: this.#timeZone, onFault: sessionFault });
    await watch.start();
    // The session's changes, each after the one before it has been taken.
    let taken: Promise<void> = Promise.resolve();
    const engine = new SyncEngine({
      client,
      cache,
      build: this.#bundle,
      lastSyncedMs: kept?.syncedAt ?? null,
      at,
      now: this.#fn.now,
      sleep: this.#fn.sleep,
      setTimeout: this.#fn.setTimeout,
      clearTimeout: this.#fn.clearTimeout,
      onChange: (change) => {
        try {
          this.#changed(change);
        } finally {
          // The session is handed the change whatever a listener of the
          // app's cells threw, which goes on to the engine as its own
          // `internal` fault: the cache holds the change already, and the
          // session's memory must not lag it. The session's taking is
          // outside the engine's guard: what it rejects with is told as the
          // engine's own fault would be, and shown as one (`told`).
          taken = taken.then(() => session.changed(change)).catch(sessionFault);
          // The watch too, here and not on the session's chain: the engine's
          // next question of where the audit stands waits for this change's
          // checks, whatever the session is still taking (auditAfter).
          watch.took(change);
        }
      },
      auditAfter: () => watch.auditAfter(),
      onRevoked: () => this.#revoked(inForce),
      checkDigests,
      onDigestMismatch: this.#fn.onDigestMismatch,
      onFault: this.#fn.onFault,
    });
    const mirrors = [
      engine.state.subscribe((state) => {
        this.syncState.set(state);
        session.connectionChanged(state.name, engine.connection.get());
        // At each sync, which a page begins while it is visible: is the key it runs under still the database's?
        if (state.name === "syncing") void this.#follow();
      }),
      engine.connection.subscribe((connection) => {
        this.connection.set(told(connection));
        session.connectionChanged(engine.state.get().name, connection);
      }),
      engine.unreadable.subscribe((count) => this.unreadable.set(count)),
      // What a listener of the app's alarms throws goes back through the watch's own set, to `sessionFault`.
      watch.alarms.subscribe((alarms) => this.alarms.set(alarms)),
    ];
    const inForce: InForce = { deviceId: key.deviceId, point: key.point, client, cache, engine, session, watch, unmirror: () => mirrors.forEach((end) => end()) };
    this.#inForce = inForce;
    this.session.set(session);
    this.#guarded(() => this.watch.set(watch), sessionFault);
    this.#guarded(() => this.alarms.set(watch.alarms.get()), sessionFault);
    this.counts.set(kept?.counts ?? null);
    this.health.set(kept?.health ?? null);
    this.roster.set(kept?.roster ?? null);
    this.device.set(summary);
    this.syncState.set(engine.state.get());
    this.connection.set(told(engine.connection.get()));
    this.unreadable.set(engine.unreadable.get());
    this.phase.set("paired");
    session.connectionChanged(engine.state.get().name, engine.connection.get());
    session.setVisible(this.#visible);
    engine.setVisible(this.#visible);
  }

  // The active key and its device's summary; null when the page keeps no
  // active key. A key store that cannot be read, and a key whose point is not
  // a point's, read as no key, as crypto/key.ts reads a record that is not a
  // key's: the page shows itself unpaired, and a pairing replaces it (5.3).
  async #activeDevice(): Promise<{ key: ActiveKey; summary: DeviceSummary } | null> {
    try {
      const key = await this.#keys.active();
      if (key === null) return null;
      return { key, summary: { deviceId: key.deviceId, fingerprint: await fingerprint(key.point), bundle: this.#bundle } };
    } catch {
      return null;
    }
  }

  // No pairing is in force: the cells are emptied, and the page is `unpaired`.
  #unpaired(): void {
    this.session.set(null);
    this.counts.set(null);
    this.health.set(null);
    this.roster.set(null);
    this.device.set(null);
    this.phase.set("unpaired");
  }

  // A client that signs as `identity`: the active key's for the engine, and
  // a pairing's own for its flow. Where `journals`, which is for the active
  // key's alone, it is handed the app's journal itself, and records there
  // each id it signs under before it signs (client.ts, step 3).
  #clientFor(identity: Identity, journals: boolean): GatewayClient {
    const { fetch, now, setTimeout, clearTimeout } = this.#fn;
    return new GatewayClient({ fetch, origin: this.#origin, identity: async () => identity, now, setTimeout, clearTimeout,
      journal: journals ? this.journal : null });
  }

  // A change of the engine in force: the counts, the health and the roster it carries, each as hera sent it.
  #changed(change: SyncChange): void {
    if (change.counts !== null) this.counts.set(change.counts);
    if (change.health !== null) this.health.set(change.health);
    if (change.roster !== null) this.roster.set(change.roster);
  }

  // The session rejected a change, or a listener of its answer flow's cells
  // threw: told as an `internal` fault, once for each, and then shown by
  // `show`, which sets the app's connection to that fault. It never throws,
  // so that the changes after it are still taken, and the write goes on.
  #sessionFault(error: unknown, show: () => void): void {
    try {
      this.#fn.onFault("internal", error);
    } catch {
      // What the page's own report throws has nowhere further to go.
    }
    try {
      show();
    } catch {
      // The connection holds the fault already: a cell takes its value before it tells its listeners.
    }
  }

  // Sets one of the two cells of the watch. What a listener of the cell
  // throws is handed to `told`, the cell being set all the same, so that no
  // listener of an alarm stops a pairing's opening or its end.
  #guarded(set: () => void, told: (error: unknown) => void): void {
    try {
      set();
    } catch (error) {
      told(error);
    }
  }

  // hera has revoked the device this page runs as (5.3). The revocation
  // names that device: the stores are wiped and the active key deleted only
  // where the database's active key is still its key, which the wipe reads
  // in its own transaction. What worked for the pairing ends either way, and
  // the page reads the key again: after a wipe there is none, the cells are
  // emptied, and the page is `unpaired`. Where another window has paired the
  // browser again, the active key is the later device's and nothing was
  // wiped: the page goes on as that device.
  //
  // A pending key is left alone, and a pairing of this page that waits for
  // hera goes on waiting: it is not the revoked device's (E8), and its commit
  // finds its key where it was.
  //
  // A wipe that rejects is passed on to the engine with the pairing in force
  // as it was, its client included, so that the next sync, which hera refuses
  // in the same way, wipes again (sync.ts).
  #revoked(inForce: InForce): Promise<void> {
    return this.#oneAtATime(async () => {
      // An engine that is no longer the one in force wipes nothing: the stores are a later pairing's.
      if (this.#inForce !== inForce) return;
      // A check of the watch that is still on its way has its write behind
      // it before the wipe, which then takes it with the rest. The engine
      // reports no change while it waits here, so none follows.
      await inForce.watch.idle();
      await wipeRevoked(this.#db, inForce.deviceId);
      await this.#open();
    });
  }

  // Ends what works for a pairing, at once: the engine stops, which gives
  // up its stream and whatever else is on its way; the watch stops, so that
  // nothing more of the pairing is checked, and no check on its way writes
  // into the store after this; the session closes, with no wait, so that its
  // flow sends nothing more, its Positron text goes and its stores take no
  // further write; the client ends, so that nothing more is signed as the
  // device; the cache takes no further write of that engine; and the
  // engine's cells and the alarms read as with no pairing.
  #end(inForce: InForce): void {
    inForce.unmirror();
    inForce.engine.stop();
    inForce.watch.stop();
    void inForce.session.close();
    inForce.client.end();
    inForce.cache.end();
    this.#inForce = null;
    const told = (error: unknown): void => this.#sessionFault(error, () => undefined);
    this.#guarded(() => this.watch.set(null), told);
    this.#guarded(() => this.alarms.set(NO_ALARMS), told);
    this.session.set(null);
    this.syncState.set(NO_STATE);
    this.connection.set(this.#closed ? TAKEN : NO_CONNECTION);
    this.unreadable.set(0);
  }

  // The database's `versionchange`: another tab runs a later build, whose
  // database is a newer version, and this page's connection has closed for
  // it (store/db.ts). No transaction can be opened here again, so what works
  // for the pairing in force ends, nothing is opened after it, and the
  // connection carries the `internal` fault, whose line tells John to reload
  // the page, which then runs the later build too. The fault is told once.
  #taken(): void {
    if (this.#closed) return;
    this.#closed = true;
    try {
      this.#fn.onFault("internal", new DOMException("The database was opened at a newer version.", "VersionError"));
    } catch {
      // The fault is set all the same.
    }
    void this.#oneAtATime(async () => {
      if (this.#inForce !== null) this.#end(this.#inForce);
      this.connection.set(TAKEN);
    });
  }

  // The tap's request for persistent storage (5.4): what the browser
  // answers, false in a browser that cannot be asked. Whatever it answers,
  // `persistent` is read again after it.
  async #persist(): Promise<boolean> {
    const storage = this.#storage;
    if (storage === null) return false;
    try {
      return await storage.persist();
    } finally {
      await this.#readPersistent();
    }
  }

  // Reads whether the storage persists into `persistent`: null in a browser without the API, and when it cannot say.
  async #readPersistent(): Promise<void> {
    const storage = this.#storage;
    if (storage === null) return;
    try {
      this.persistent.set(await storage.persisted());
    } catch {
      this.persistent.set(null);
    }
  }
}
