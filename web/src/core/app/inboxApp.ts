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
// each answer's and each message's id, and the id of every other write it
// signs (C3.1's `write_id`), to the app's journal before it signs it (the
// design, 5.5), and one engine over that client, which syncs while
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
// one, and again where its engine finds the cache replaced or emptied under
// it, before the engine takes its place there and signs its next sync
// (sync.ts, `onMoved`): a sync that was on its way when another window
// wiped or paired begins no new one, so only that look keeps it from
// signing once more as the old device and from writing into stores that are
// its no more. Each of these changes of what is in force is made one at a
// time, in the order asked.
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
// The page has one watch of updates (app/update.ts; the design, 9.3), made
// with the app and never ended: it is the page's, whatever pairing is in
// force. Each change of the engine that carries a health hands it the bundle
// hera serves. The health the cache held at the open never does: after a
// reload into a new bundle the cached snapshot still names the old one. What
// a reload would lose is the session's word over what the page shows, and
// the record of the bundle a tab last reloaded for is the browser's, in the
// store `marks`.
//
// The pairing in force has one model of web push too (push.ts; the design,
// 10.2), where the browser hands the page a push port: made where the
// session is, over the session's flow, and opened once, after the first
// change that carries hera's time. A new pairing starts clean (E4): the
// subscription the browser holds is ended where a pairing's commit was made,
// and where this page's own wipe of a revoked device was, and nowhere else a
// pairing in force ends, so that a pairing that was never committed, and a
// revocation another window read, end no subscription. The model of a new
// pairing reads the browser only once that ending is over, so that push is
// never on by a subscription an earlier pairing left behind: it is opened
// through one door, `openPush`, by the first sync and by Settings alike.
// Where the subscription is ended the cards the browser still shows are
// closed too, being the earlier device's (`#closeCards`).
//
// The app badge (S5.3; the design, section 8), the Dock's or a home
// screen's, carries the number the page's title and the tab's icon carry
// (J250; CC-224): the root tells the app that number as each drawing that
// changes it, or that follows hera's counts, is committed (`titleCarries`;
// ui/App.tsx, `carried` of app/nav.ts), and while a pairing is in force it
// is set to it, and to 0 while none is. No change of the engine sets it of
// itself: until CC-224 it carried hera's count (C2.6 `badge`), the blocking
// and time-sensitive rows alone, set at each change that carried counts. It
// is set to 0 once a revocation's wipe was made.
//
// The screens read the cells and call the methods. Nothing here draws.
import { KeyStore, fingerprint } from "../crypto/key";
import type { ActiveKey } from "../crypto/key";
import { GatewayClient } from "../net/client";
import type { Identity } from "../net/client";
import { HerasClock } from "../net/herasClock";
import { StreamListener } from "../net/listen";
import { SyncEngine } from "../net/sync";
import type { Connection, FaultKind, FaultSource, SyncChange, SyncState } from "../net/sync";
import { Cell } from "../observe";
import type { ChannelPort, LockPort } from "../ports";
import { PushModel } from "../push";
import { AutoApproveModel } from "../settings/autoApprove";
import { listensHidden } from "../settings/notify";
import type { PushPort } from "../push";
import type { HerePort, HereView } from "../notifyHere";
import type { DeviceAlarm } from "../security/alarms";
import { Journal } from "../security/journal";
import { SecurityState } from "../security/state";
import { SecurityWatch } from "../security/watch";
import { Cache } from "../store/cache";
import type { CacheSnapshot, Found, PageWrite, Stand } from "../store/cache";
import { wipeRevoked } from "../store/db";
import { reloadedFor, setReloadedFor } from "../store/marks";
import { SettingsStore } from "../store/settings";
import { DecodeError } from "../wire/decode";
import type { Device } from "../wire/device";
import type { Health } from "../wire/health";
import type { Item } from "../wire/item";
import type { Counts } from "../wire/sync";
import { PairingFlow } from "./pairingFlow";
import type { PairingStep } from "./pairingFlow";
import { InboxSession } from "./session";
import type { ScreenNow } from "./session";
import { Unseen } from "./unseen";
import { UpdateWatch } from "./update";
import type { LoseInputs, WorkerPort } from "./update";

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
  // set it (net/sync.ts), and each fault of the page's own outside the
  // engine, with whose it is: the page writes faultReport's line of it to
  // its console as an error. The engine tells one thing more by it that
  // sets no fault: an OwedUnsettled, a read of what a resync left owed that
  // settled nothing (net/sync.ts), which is written as the engine's own.
  onFault: (kind: FaultKind, error: unknown, source: FaultSource) => void;
  // The page's side of its service worker (app/update.ts); null where the page has none.
  worker: WorkerPort | null;
  // The browser's side of web push (push.ts); null in a page that is handed none.
  pushPort: PushPort | null;
  // The browser's side of the notifications the page raises by itself (J224; notifyHere.ts), which each pairing's session is handed; left out
  // or null in a page that is handed none.
  herePort?: HerePort | null;
  // The app badge, whose `set` is called as its own member with the number the page's title carries; null in a browser without one.
  badge: { set(count: number): void } | null;
  // Reloads the page.
  reload: () => void;
  // The bundle hera's build list names now, null where it could not be
  // read (net/served.ts): the page's look for an update while it is hidden
  // and as it is shown again. It never rejects. A page that is handed none
  // makes no such look, and hears of a bundle by its syncs and its stream
  // alone. `signal`, where the app hands one, gives the look up, as the app
  // does when the page is unloaded under it.
  served?: ((signal?: AbortSignal) => Promise<string | null>) | null;
  // Whether a pointer rests on the page now, as far as the browser can tell
  // (app/unseen.ts); a page that is handed none is taken to have none.
  pointerRests?: (() => boolean) | null;
  // What the page shows now, which only its screens know: the route in
  // front, whether something stands over that route's root, and whether a
  // sheet is open.
  screen: () => ScreenNow;
}

// - starting: the key store has not been read yet.
// - unpaired: the page keeps no active key (`This browser is not paired.`).
// - paired: it keeps one, and an engine works for it.
export type Phase = "starting" | "unpaired" | "paired";

// Whether a pairing screen stands in the frame's place, for a page in
// `phase` whose pairing flow is at `step`: while the page is unpaired; from
// a code's offer to the end of its attempt, whatever the page; and over a
// paired page while `again`, John having asked to pair the browser again
// from a rewound audit's alarm (J51; `InboxApp.pairAgain`), through its
// paste field and a failed attempt's line. A page that has not started
// draws none for the asking.
export function pairingInFront(phase: Phase, step: PairingStep["name"], again: boolean): boolean {
  return phase === "unpaired" || step === "ready" || step === "posting" || step === "confirm" || (phase === "paired" && again);
}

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

// How long John's Reload waits for hera to answer a look before it loads the
// page all the same, and how long it lets pass between two looks: a gateway
// that is started anew at a deploy listens again within a second or two.
export const REACH_MS = 10_000;
const REACH_STEP_MS = 500;

// The steps of a pairing that is under way, from a code's offer to John's confirmation at hera: a reload would drop it.
const PAIRING_UNDER_WAY: readonly PairingStep["name"][] = ["ready", "posting", "confirm"];

// How often a hidden page looks at the build's list hera serves: the engine
// follows no stream while the page is hidden (7.4), and a tab that is put
// away is to be the build hera serves when John comes back to it.
export const HIDDEN_LOOK_MS = 20_000;

// How long after a page was told that it is hidden its first look begins.
// A browser tells a page that it unloads that it is hidden, in the turn of
// its `pagehide`, before or after it; and a request begun in the unload is
// what WebKit writes as an error of the page (`leaving`, below). A page
// that is unloaded is gone before this time has passed, and one that is
// only put away, as a phone's is, looks a moment later for it.
export const HIDE_LOOK_MS = 250;

// What each cell of the alarms reads while no pairing is in force: none, and always this one list.
const NO_ALARMS: DeviceAlarm[] = [];

// The functions of AppEnv, each to be called with no receiver.
type Functions = Pick<AppEnv, "fetch" | "now" | "sleep" | "setTimeout" | "clearTimeout" | "onDigestMismatch" | "onFault" | "reload" | "screen">;

// The page's own fetch and timers refuse to run as members of another
// object, the one that holds them here included. So each function is taken
// out of `env` once and called by its own name, as client.ts does. The
// page's fetch is taken under another name, `ask`: a call of the bare name
// stands in client.ts alone (the policy tests' scan of the one door).
function detached(env: AppEnv): Functions {
  const { fetch: ask, now, sleep, setTimeout, clearTimeout, onDigestMismatch, onFault, reload, screen } = env;
  return {
    fetch: (input, init) => ask(input, init),
    now: () => now(),
    sleep: (ms, signal) => sleep(ms, signal),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
    onDigestMismatch: (itemId) => onDigestMismatch(itemId),
    onFault: (kind, error, source) => onFault(kind, error, source),
    reload: () => reload(),
    screen: () => screen(),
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
  // What a hidden page follows the stream by while its own notifications are on, or the browser holds a subscription of web push
  // (net/listen.ts; J224; CC-206); null where the page was handed no port for its own.
  readonly listener: StreamListener | null;
  // This pairing's model of web push, which a page that goes hidden asks whether the browser holds a subscription (`#listen`); null where
  // the page was handed no push port.
  readonly push: PushModel | null;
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
  // records under before it signs an answer's, a message's or another
  // write's id. The store is the browser's, so a row another tab wrote is
  // held here too (7.8).
  readonly journal: Journal;
  // The watch of the pairing in force, which makes the device's three checks
  // at each change of the engine (5.5; security/watch.ts); null without a
  // pairing, and from a pairing's end until the next is opened.
  readonly watch: Cell<SecurityWatch | null> = new Cell<SecurityWatch | null>(null);
  // The device alarms that stand, as that watch holds them, latest raised
  // first (J94): Health shows them first, and the freshness line counts them. []
  // without a pairing.
  readonly alarms: Cell<DeviceAlarm[]> = new Cell<DeviceAlarm[]>(NO_ALARMS);
  // The device alarms John acknowledged in the last 30 days, as that watch
  // holds them, latest acknowledged first: Health lists them under those
  // that stand (J50). [] without a pairing.
  readonly acknowledgedAlarms: Cell<DeviceAlarm[]> = new Cell<DeviceAlarm[]>(NO_ALARMS);
  // The page's watch of updates (the design, 9.3; app/update.ts): whether
  // hera serves another bundle than the page's own, and John's Reload. One
  // for the page, made here, whatever pairing is in force.
  readonly update: UpdateWatch;
  // Web push for this browser under the pairing in force (the design, 10.2;
  // push.ts); null without a pairing, from a pairing's end until the next is
  // opened, and in a page that was handed no push port.
  readonly push: Cell<PushModel | null> = new Cell<PushModel | null>(null);
  // hera's Auto-approve as the pairing in force last heard it, and the one
  // write that changes it (settings/autoApprove.ts); null without a pairing.
  // It is told of every health snapshot here (`#changed`), the cache's among
  // them at the open: what the cache held is drawn as hera last had it, and
  // takes no press until she is heard.
  readonly autoApprove: Cell<AutoApproveModel | null> = new Cell<AutoApproveModel | null>(null);
  // Its second box, "Auto-allow even for risky operations" (John's J247 of
  // 2026-12-20; CC-222), held and told the same way by a model of its own.
  readonly autoApproveProtected: Cell<AutoApproveModel | null> = new Cell<AutoApproveModel | null>(null);
  // Whether John asked to pair this browser again, from the control of a
  // rewound audit's alarm (J51): the pairing screen then stands over the
  // paired page with its paste field (`pairingInFront`). False at the start,
  // and again once he lets it go or the pairing it was asked of is the
  // page's no more.
  readonly pairAgain: Cell<boolean> = new Cell<boolean>(false);

  readonly #db: IDBDatabase;
  readonly #origin: string;
  readonly #bundle: string;
  readonly #timeZone: string;
  readonly #locks: LockPort;
  readonly #channel: ChannelPort;
  readonly #storage: AppEnv["storage"];
  readonly #pushPort: PushPort | null;
  readonly #herePort: HerePort | null;
  readonly #badge: AppEnv["badge"];
  readonly #served: ((signal?: AbortSignal) => Promise<string | null>) | null;
  readonly #fn: Functions;
  readonly #keys: KeyStore;
  #inForce: InForce | null = null;
  // Whether the page is visible, as start() or setVisible() last said.
  #visible = false;
  // Whether the page may be drawn anew under John, who cannot have a pointer on it or has left it alone (app/unseen.ts), which the watch of updates asks before a tab reloads by itself.
  readonly #unseen: Unseen;
  // The timer of a hidden page's next look at hera's build list; null while none is set.
  #lookTimer: unknown = null;
  // The timer of a shown page's look once John has left it alone long enough (J209); null while none is set.
  #aloneTimer: unknown = null;
  // What gives up the looks on their way, each at the page's leaving.
  readonly #looks = new Set<AbortController>();
  // The page is being unloaded, as it was last told (`leaving`): it looks at nothing more.
  #leaving = false;
  // Counts the times it was set whether a hidden page listens (`#listen`): what the browser answers a question of an earlier time is dropped.
  #listenAsked = 0;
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
  // Every ending of the browser's push subscription that this page asked
  // for, settled or on its way: a pairing's push is read only after it. It
  // never rejects.
  #pushEnded: Promise<void> = Promise.resolve();
  // The point of the key of the pairing that `pairAgain` was asked of; null while it is not asked.
  #pairAgainOf: string | null = null;

  constructor(env: AppEnv) {
    this.#db = env.db;
    this.#origin = env.origin;
    this.#bundle = env.bundle;
    this.#timeZone = env.timeZone;
    this.#locks = env.locks;
    this.#channel = env.channel;
    this.#storage = env.storage;
    this.#pushPort = env.pushPort;
    this.#herePort = env.herePort ?? null;
    this.#badge = env.badge;
    const served = env.served ?? null;
    this.#served = served === null ? null : (signal) => served(signal);
    this.#fn = detached(env);
    const rests = env.pointerRests ?? null;
    this.#unseen = new Unseen(this.#fn.now, rests === null ? undefined : () => rests());
    this.#keys = new KeyStore(env.db);
    this.journal = new Journal(env.db);
    this.update = new UpdateWatch({
      ownBundle: env.bundle,
      worker: env.worker,
      loses: () => this.#loses(),
      drops: () => this.#inForce?.session.reloadDrops() ?? null,
      unseen: () => this.#unseen.now(),
      reached: () => this.#reached(),
      reload: this.#fn.reload,
      // The browser's record, in the store `marks` of the page's own database (store/marks.ts).
      reloadedFor: { get: () => reloadedFor(env.db), set: (bundle) => setReloadedFor(env.db, bundle, Math.round(this.#fn.now())) },
      onFault: (error) => this.#tell(error),
    });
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
      // The stores are a new pairing's, which starts with no push
      // subscription of an earlier one (E4): the browser is asked to end
      // what it holds before the page opens on the new key, and the new
      // pairing's push is read only once that is over. The cards it still
      // shows were an earlier device's, and are closed.
      onPaired: () => {
        this.#endPushSubscription();
        this.#closeCards();
        return this.#afterCommit();
      },
      // Nothing was committed: the pairing in force, which beforeCommit ended, works again.
      onUncommitted: () => this.#afterCommit(),
    });
  }

  // At each open of the page, once. It reads whether the storage persists,
  // empties a cache that no sync has confirmed for 7 days (7.3) or that a
  // build before the flag on a session kept (J272), and reads the key store. With an active key the page is `paired`: the cells take
  // what the cache holds, and an engine is made, which syncs at once when
  // `visible`. Without one it is `unpaired`. Either way a pairing that a
  // reload interrupted while hera waited takes up its wait.
  //
  // It never rejects. A store that cannot be read is no reason to show
  // nothing: a key that cannot be read is no key, and a cache that cannot be
  // read is an empty one, and is emptied (#open).
  async start(visible: boolean): Promise<void> {
    this.#visible = visible;
    this.#unseen.began(visible);
    await this.#readPersistent();
    try {
      await new Cache(this.#db).pruneStale(this.#fn.now());
    } catch {
      // The same failure meets the read of the cache below, which then shows nothing.
    }
    await this.#oneAtATime(() => this.#open());
    // The page's first look at hera's build list, now that it is known what
    // the page holds: a page that was loaded from a worker's kept index, an
    // earlier build's, hears so within the moment after its load, in which
    // it may still reload by itself; and a page that was loaded hidden
    // looks on from here.
    this.#updatesAt(this.#visible);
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
    const was = this.#visible;
    this.#visible = visible;
    this.#unseen.setVisible(visible);
    // A page that is shown was not unloaded, whatever it was told on its way to the background.
    if (visible) this.#leaving = false;
    // A page that is shown listens no longer: the engine's own sync and stream say everything from here (`#listen`).
    if (visible && this.#inForce !== null) this.#listen(this.#inForce, false);
    // The session first, so that a change the engine reports as it starts finds the page visible.
    this.#inForce?.session.setVisible(visible);
    this.#inForce?.engine.setVisible(visible);
    // A page that is hidden, the engine's stream given up, listens where its own notifications are on, or the browser holds a subscription
    // of web push: begun as it goes hidden, by a page that was shown until now, and at no other moment of its hiding.
    if (!visible && this.#inForce !== null) this.#listen(this.#inForce, was);
    if (visible && this.#inForce === null) void this.#follow();
    if (visible && this.phase.get() !== "starting") void this.pairing.resume();
    this.pairing.wake();
    if (visible !== was) this.#updatesAt(visible);
  }

  // Whether a hidden page listens to the stream, set to what holds now
  // (J224; net/listen.ts). It does while the page is hidden, is not on its
  // way out, and the page's own notifications are on: the switch on AND the
  // browser's permission granted, each read again here, so that a
  // permission withdrawn in the browser since his press is found as the
  // page goes hidden, and not only at the press. A page that is shown, one
  // whose choice is `Off`, and one the browser refuses never listen: for
  // them hidden is what it always was, and nothing is asked of hera. The
  // listening is ended before the engine begins again, and begun after the
  // engine has given its stream up, so the two never run together. The
  // session is told when one ends (`peekEnded`): here, and where one ends
  // by what it threw, with the page still hidden (the listener's `onFault`).
  //
  // Under `Always, by web push` it listens too, for its count alone
  // (CC-206; audit 51, finding 2: with that choice `notify_here` is off, so
  // nothing listened, and the title and the tab's icon carried the number
  // of the hiding, John's report of 2026-12-17 again). Where the page's own
  // are not on but can be offered, the browser is asked whether it holds a
  // subscription hera may send to (`PushModel.holds`), at that moment and
  // by no memory of this page's, since another tab may have made or ended
  // it; the listening is as the answer says (`listensHidden` of
  // core/settings/notify.ts). A listener that runs goes on until the answer
  // has come, and the answer of a question that a later call has overtaken
  // (`#listenAsked`) is dropped, so a page that was shown meanwhile begins
  // nothing. Such a page raises nothing of its own: its switch is off, or,
  // in a browser left with both on, the notifier asks the browser before it
  // raises and leaves the card to hera (notifyHere.ts, "Never both"). What
  // the listener brings is counted by the session as under the page's own
  // (`InboxSession.hiddenListed`). A subscription that another tab ends
  // while this page is hidden and listens for its count is not heard of
  // here, no setting having changed: the page listens on, for a count and
  // nothing else, until it is shown, and asks again at its next hiding.
  //
  // A listening begins only where `mayBegin` says so: as the page goes
  // hidden, and as a page opens hidden. Never in the middle of a hiding, as
  // where the switch is turned on in another tab meanwhile: the listener
  // would start from the cursor of the shared cache, which that tab's engine
  // has moved since this page's rows were last said, and a row that came in
  // between, unknown here, would be raised as new at its next event (the
  // review of 2026-12-15). Such a page listens from its next hiding. One
  // that listens goes on, and is ended as soon as it may listen no longer.
  #listen(inForce: InForce, mayBegin: boolean): void {
    const { listener, session, push } = inForce;
    if (listener === null) return;
    // Whatever was asked of the browser before this call is overtaken by it.
    const asked = ++this.#listenAsked;
    let here: HereView | null = null;
    if (!this.#visible && !this.#leaving && !this.#closed) {
      const notify = session.notify;
      this.#guarded(() => notify?.look(), (error) => this.#tell(error));
      here = notify === null ? null : notify.view.get();
    }
    // Settled here, with nothing asked: the page's own are on; or nothing the browser could say would make it listen, in this browser or
    // at this moment, a page that does not listen and may not begin.
    const sure = listensHidden(here, false), might = listensHidden(here, true) && (mayBegin || listener.listening);
    if (sure || !might || push === null) return this.#listening(inForce, sure, mayBegin);
    // Else it listens only where the browser holds a subscription of web push, for its count: the browser is asked now.
    void push.holds().then((pushed) => {
      // The answer of a question that nothing has overtaken, for the pairing still in force, in a page still hidden and not on its way out.
      const stands = this.#inForce === inForce && this.#listenAsked === asked && !this.#visible && !this.#leaving && !this.#closed;
      if (stands) this.#guarded(() => this.#listening(inForce, listensHidden(here, pushed), mayBegin), (error) => this.#tell(error));
    });
  }

  // Has the hidden page's listener of `inForce` listen, or not (`on`), as `#listen` found it: one that listens goes on, one that does not
  // begins only where `mayBegin`, and one that may listen no longer is ended, and the session told.
  #listening(inForce: InForce, on: boolean, mayBegin: boolean): void {
    const { listener, session } = inForce;
    if (listener === null) return;
    if (on) {
      if (listener.listening || !mayBegin) return;
      // Told as the listening begins, not as each of its streams does: only its first stream's replay raises nothing.
      session.peekBegan();
      listener.start();
    } else if (listener.listening) {
      listener.stop();
      session.peekEnded();
    }
  }

  // An input of John's, of any kind, a pointer that only moves over the
  // page among them: the moment after a showing in which a tab may still
  // reload by itself is over, and the time for which he has left the page
  // alone begins anew (app/unseen.ts). No timer is moved for it (`#aloneLater`).
  touched(): void {
    this.#unseen.input();
  }

  // What the watch of updates is owed at the page's start and at a change
  // of its visibility (9.3): a look at hera's build list. Shown, at once,
  // beside the sync that the engine begins, so that a page a browser
  // suspended while it was hidden hears of a new bundle in the moment it
  // may still reload in; and any looks of a hidden page end. Hidden, after
  // HIDE_LOOK_MS, and again from then on, every HIDDEN_LOOK_MS: each look
  // that hera answers is the tab's own moment, the first among them, for an
  // update it had already heard of. A page that is leaving looks at nothing.
  #updatesAt(visible: boolean): void {
    if (this.#lookTimer !== null) this.#fn.clearTimeout(this.#lookTimer);
    this.#lookTimer = null;
    this.#aloneLater();
    if (this.#leaving) return;
    if (visible) void this.#look();
    else this.#lookLater(HIDE_LOOK_MS);
  }

  // A page that is shown and that John leaves alone (J209; app/unseen.ts):
  // the timer is set for the time at which he will have left it alone long
  // enough, as things stand. His inputs move that time on and no timer: the
  // timer that comes due too early finds the page not left alone yet, and
  // is set again for the time that then holds. Due in time, on a page that
  // reads that an update is ready, it has the page look at hera's build
  // list, and hera's answer is the tab's own moment, as a hidden page's
  // look is; and the page looks again every HIDDEN_LOOK_MS while it is
  // still left alone, so that a tab whose hold has run out or whose write
  // has landed since reloads then. A page that runs what hera serves, as
  // far as it has heard, looks at nothing: it follows its stream. Nothing
  // is set for a hidden page, which has its own looks, for one that is
  // leaving, or for one that was handed no look.
  #aloneLater(): void {
    if (this.#aloneTimer !== null) this.#fn.clearTimeout(this.#aloneTimer);
    this.#aloneTimer = null;
    const at = this.#unseen.aloneAt();
    if (this.#served === null || !this.#visible || this.#leaving || at === null) return;
    const left = at - this.#fn.now();
    this.#aloneTimer = this.#fn.setTimeout(() => {
      this.#aloneTimer = null;
      const due = this.#visible && !this.#leaving && this.#unseen.now() && this.update.state.get() === "ready";
      void (due ? this.#look() : Promise.resolve()).then(() => {
        if (this.#aloneTimer === null) this.#aloneLater();
      });
    }, left > 0 ? left : HIDDEN_LOOK_MS);
  }

  // The page's `pagehide`: it is being unloaded, for a reload, a navigation
  // or its window's end. A browser tells such a page that it is hidden on
  // its way out, and a look begun then would be cut by the unload, which
  // WebKit writes as an error of the page (`Fetch API cannot load ... due
  // to access control checks`): from here on the page looks at nothing, the
  // look that its hiding owed is not begun, whichever of the two it was
  // told first, and the looks on their way are given up. A page that is shown after all,
  // one that a browser kept and brought back, or one whose browser tells
  // `pagehide` of a page it only puts away, was not unloaded, and looks
  // again from that showing (setVisible).
  leaving(): void {
    this.#leaving = true;
    // Nor does a page on its way out listen to the stream: the unload would cut that request too.
    if (this.#inForce !== null) this.#listen(this.#inForce, false);
    if (this.#lookTimer !== null) this.#fn.clearTimeout(this.#lookTimer);
    this.#lookTimer = null;
    if (this.#aloneTimer !== null) this.#fn.clearTimeout(this.#aloneTimer);
    this.#aloneTimer = null;
    for (const look of [...this.#looks]) look.abort();
    this.#looks.clear();
  }

  // A hidden page's next look, `ms` from now, and the one HIDDEN_LOOK_MS after it while the page is still hidden then.
  #lookLater(ms: number = HIDDEN_LOOK_MS): void {
    if (this.#served === null) return;
    this.#lookTimer = this.#fn.setTimeout(() => {
      this.#lookTimer = null;
      void this.#look().then(() => {
        if (!this.#visible && !this.#leaving && this.#lookTimer === null) this.#lookLater();
      });
    }, ms);
  }

  // One look at hera's build list: the watch of updates hears the bundle it
  // names, and a list that could not be read changes nothing. A page that
  // is leaving begins none. It never rejects.
  async #look(): Promise<void> {
    const served = this.#served;
    if (served === null || this.#leaving) return;
    const look = new AbortController();
    this.#looks.add(look);
    const bundle = await served(look.signal).catch(() => null);
    this.#looks.delete(look);
    // A look that was given up heard nothing, whatever it came to.
    if (!look.signal.aborted) await this.#heard(bundle);
  }

  // Resolves once hera answers a look at its build list, and REACH_MS after
  // its first look at the latest, for John's Reload (`reached` of
  // app/update.ts): at once while hera is there, as it is but for the
  // moments of its own restart, and at once on a page that is handed no
  // look. It never rejects.
  async #reached(): Promise<void> {
    const served = this.#served;
    if (served === null) return;
    const until = this.#fn.now() + REACH_MS;
    for (;;) {
      if ((await served().catch(() => null)) !== null) return;
      if (this.#fn.now() + REACH_STEP_MS > until) return;
      try {
        await this.#fn.sleep(REACH_STEP_MS, new AbortController().signal);
      } catch {
        return;
      }
    }
  }

  // The watch of updates hears `bundle`, hera's own word of what it serves,
  // from a sync, a health frame or a look; and where hera named a bundle
  // that is a moment of the tab's own (9.3): while the page is hidden,
  // since what the tab had to lose may be gone since its last test, and in
  // the moment after it was shown again, in which a tab may still reload by
  // itself. Hera has answered just now, so it is there for the load. The
  // watch makes no test while John may have a pointer on the page, so a
  // page that he looks at is told the moment for nothing. It never rejects.
  async #heard(bundle: string | null): Promise<void> {
    try {
      await this.update.heard(bundle);
      if (bundle !== null) await this.update.moment();
    } catch (error) {
      this.#tell(error);
    }
  }

  // The browser's `online` event: the engine skips the rest of a delay, and a pairing that waits for hera asks at once.
  online(): void {
    this.#inForce?.engine.online();
    this.pairing.wake();
  }

  // John acknowledged the device alarm `id` (5.5): the store of the pairing
  // in force notes when, and the alarm leaves `alarms` at once for
  // `acknowledgedAlarms`. For a break of the audit chain the store adopts the
  // broken record as the checkpoint with it, so that the next sync's checks
  // go on past the break (J50; security/state.ts). Nothing is sent to hera.
  // It never rejects, and does nothing without a pairing.
  acknowledge(id: string): Promise<void> {
    return this.#inForce?.watch.acknowledge(id) ?? Promise.resolve();
  }

  // John pressed the control of a rewound audit's alarm (J51), which takes
  // no acknowledgement: the pairing screen is asked to stand over the paired
  // page, where a pairing link is pasted. `pairAgain` turns true while a
  // pairing is in force, and nothing happens otherwise: an unpaired page
  // shows that screen already. Nothing is sent to hera, and nothing of the
  // pairing in force changes until hera has taken a new one. It never
  // rejects.
  //
  // It is asked of the pairing in force, and is let go where that pairing
  // is the page's no more (`#open`): at a new pairing's commit, at a
  // revocation, and once the page runs under a key another window paired.
  // An attempt that failed, and a commit that found nothing to make, leave
  // the page under the same key, and the screen that was asked for stands.
  askPairAgain(): Promise<void> {
    const inForce = this.#inForce;
    if (this.phase.get() === "paired" && inForce !== null) {
      this.#pairAgainOf = inForce.point;
      this.pairAgain.set(true);
    }
    return Promise.resolve();
  }

  // John let the pairing screen go that he asked for (`askPairAgain`): the paired page stands as it did, its alarm with it.
  leavePairAgain(): void {
    this.#pairAgainOf = null;
    this.pairAgain.set(false);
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
    // A pairing that was to be made again (`askPairAgain`) is the page's no more: the screen that was asked for goes with it.
    if (this.#pairAgainOf !== null && paired?.key.point !== this.#pairAgainOf) this.leavePairAgain();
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
    // answer flow's cells, or of the watch's alarms, has thrown; or the
    // store has refused the watch a check, an acknowledgement or its start,
    // which the watch hands on too (the mid-stream ruling M3). What the
    // change brought is then missing from its memory until a reload, though
    // the cache holds it, what the listener was to draw, an alarm among it,
    // is not drawn, and what the refused check had found is not kept and
    // not shown, so from then on the app's connection carries the
    // `internal` fault, whose line tells John to reload, whatever the
    // engine's own connection says: the engine knows nothing of the
    // session's fault, and its next word would clear it. It stands for as
    // long as this pairing is in force.
    let faulted = false;
    const told = (connection: Connection): Connection => (faulted && connection.fault !== "internal" ? { ...connection, fault: "internal" } : connection);
    // A fault of the session's, of a listener of the alarms, or of the
    // watch's own work that the store refused: told, and shown on the app's
    // connection while the session is the one in force.
    const sessionFault = (error: unknown): void => {
      faulted = true;
      this.#sessionFault(error, () => {
        if (this.#inForce?.session === session) this.connection.set(told(this.connection.get()));
      });
    };
    // C5.1's check is a development build's (7.6 item 5): it runs while hera says it is the development gateway, on
    // what the engine brings and on what the session reads itself.
    const checkDigests = (): boolean => this.health.get()?.gateway?.env === "dev";
    // hera's clock against the device's (net/herasClock.ts): this pairing's engine measures it at each sync that reaches her head, and the session,
    // which is made first, reads her times through it where it compares them with the device's now.
    const clock = new HerasClock();
    // This pairing's model of web push, which is made after its session, over the session's flow; null until then, and where the page has no push port.
    const pushOf: { model: PushModel | null } = { model: null };
    const session: InboxSession = new InboxSession({ db: this.#db, client, cache, settings: new SettingsStore(this.#db), locks: this.#locks,
      channel: this.#channel, deviceId: key.deviceId, timeZone: this.#timeZone, now: this.#fn.now, sleep: this.#fn.sleep, setTimeout: this.#fn.setTimeout,
      clearTimeout: this.#fn.clearTimeout, onFault: sessionFault, checkDigests, onDigestMismatch: this.#fn.onDigestMismatch,
      onDevice: (herasMs) => clock.onDevice(herasMs), here: this.#herePort,
      // Never both (J238): the page raises no notification of its own while the browser holds a subscription of web push, which it is asked then.
      pushed: () => (pushOf.model === null ? Promise.resolve(false) : pushOf.model.holds()) });
    await session.start(kept ?? NO_CACHE);
    // The device's checks for this pairing, over the store `audit` and the
    // app's journal, which this pairing's client writes. It is started
    // before the engine: the alarms that stand are read before any sync. What
    // a listener of them throws is told and shown as the session's faults
    // are, the alarm it was to draw being one John must not miss.
    const watch = new SecurityWatch({ state: new SecurityState(this.#db), journal: this.journal, deviceId: key.deviceId, now: this.#fn.now,
      timeZone: this.#timeZone, onFault: sessionFault });
    await watch.start();
    // Web push under this pairing, where the browser hands the page a port:
    // its calls go through the session's flow, which reads what a failed one
    // means. What a call of the port rejects with, and what a listener of
    // its cells throws, is told and no more: neither is a fault that a
    // reload mends.
    const port = this.#pushPort;
    const push = port === null ? null : new PushModel({ call: (endpoint) => session.flow.call(endpoint), port, offlineLine: () => session.offlineLine(),
      onFault: (error) => this.#tell(error) });
    pushOf.model = push;
    // Auto-approve's second box (CC-222) is read by Auto-approve's own read, whose answer is handed on to it, so that Settings asks once.
    const autoApproveProtected = new AutoApproveModel({ call: (endpoint) => session.flow.call(endpoint), offlineLine: () => session.offlineLine(),
      onFault: (error) => this.#tell(error), key: "auto_approve_protected" });
    autoApproveProtected.heard(kept?.health?.auto_approve_protected ?? null);
    const autoApprove = new AutoApproveModel({ call: (endpoint) => session.flow.call(endpoint), offlineLine: () => session.offlineLine(),
      onFault: (error) => this.#tell(error), handOn: (settings) => autoApproveProtected.heard(settings.auto_approve_protected) });
    autoApprove.heard(kept?.health?.auto_approve ?? null);
    // Whether this pairing's push has been opened by its sync: once, after
    // the first change that carries hera's time, through the app's one door
    // (`openPush`). Nothing waits for it.
    let pushOpened = false;
    const openPush = (change: SyncChange): void => {
      if (push === null || pushOpened || change.serverTime === null) return;
      pushOpened = true;
      void this.openPush();
    };
    // The session's changes, each after the one before it has been taken.
    let taken: Promise<void> = Promise.resolve();
    const engine = new SyncEngine({
      client,
      cache,
      build: this.#bundle,
      lastSyncedMs: kept?.syncedAt ?? null,
      at,
      now: this.#fn.now,
      clock,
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
          openPush(change);
          // The watch too, here and not on the session's chain: the engine's
          // next question of where the audit stands waits for this change's
          // checks, whatever the session is still taking (auditAfter).
          watch.took(change);
        }
      },
      auditAfter: () => watch.auditAfter(),
      onRevoked: () => this.#revoked(inForce),
      // The cache moved under the engine: is the key it runs under still the database's? Where it is not, the engine is stopped here.
      onMoved: () => this.#follow(),
      checkDigests,
      onDigestMismatch: this.#fn.onDigestMismatch,
      onFault: (kind, error) => this.#fn.onFault(kind, error, "sync"),
    });
    // A hidden page's listener, in a page that was handed a port for its own notifications: over the pairing's client, which signs its request as any read
    // of the device's, and from the cursor the cache holds as it starts. It hands the session each item it brings, and nothing else. What
    // a listening of its own throws is told and no more, as a port's fault is: the listening is over, and the page's next hiding begins another.
    // The session is told there that it has ended, as it is where the app ends one (`#listen`): the listener reads as one that does not
    // listen from then on, so the page's next showing finds none to end, and without that word the sync of that showing would gather
    // nothing where the throw came in the round that raises nothing, before the listener first heard hera (audit 48, finding 1).
    const listener = session.notify === null ? null : new StreamListener({
      client, now: this.#fn.now, setTimeout: this.#fn.setTimeout, clearTimeout: this.#fn.clearTimeout, sleep: this.#fn.sleep,
      cursor: () => cache.cursor(), onItem: (item) => session.peek(item), onHeard: (live) => session.peekHeard(live),
      onFault: (error) => {
        this.#guarded(() => session.peekEnded(), (thrown) => this.#tell(thrown));
        this.#tell(error);
      },
    });
    const mirrors = [
      // The switch of the page's own notifications, or the browser's permission as the session last read it, changed: a hidden page begins
      // to listen, or listens no longer.
      ...(session.notify === null ? [] : [session.notify.view.subscribe(() => {
        if (this.#inForce === inForce) this.#listen(inForce, false);
      })]),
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
      engine.unreadable.subscribe((count) => {
        // The session first, which lets go of every copy it read before an event that could not be read (app/session.ts, `couldNotRead`).
        session.couldNotRead(count);
        this.unreadable.set(count);
      }),
      // What a listener of the app's alarms, standing or acknowledged, throws goes back through the watch's own set, to `sessionFault`.
      watch.alarms.subscribe((alarms) => this.alarms.set(alarms)),
      watch.acknowledged.subscribe((alarms) => this.acknowledgedAlarms.set(alarms)),
    ];
    const inForce: InForce = { deviceId: key.deviceId, point: key.point, client, cache, engine, listener, push, session, watch,
      unmirror: () => mirrors.forEach((end) => end()) };
    this.#inForce = inForce;
    this.session.set(session);
    this.#guarded(() => this.watch.set(watch), sessionFault);
    this.#guarded(() => this.alarms.set(watch.alarms.get()), sessionFault);
    this.#guarded(() => this.acknowledgedAlarms.set(watch.acknowledged.get()), sessionFault);
    this.#guarded(() => this.push.set(push), sessionFault);
    this.#guarded(() => this.autoApprove.set(autoApprove), sessionFault);
    this.#guarded(() => this.autoApproveProtected.set(autoApproveProtected), sessionFault);
    // What the cache held: shown, and not heard as the bundle hera serves,
    // which only a change of the engine says (`#changed`).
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
    // A page that opens hidden listens where its own notifications are on, or the browser holds a subscription, as one that goes hidden does.
    this.#listen(inForce, true);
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

  // A change of the engine in force: the counts, the health and the roster
  // it carries, each as hera sent it. Before the cells take them, so that no
  // listener of a cell that throws keeps it back: the watch of updates hears
  // the bundle any health names, null where it names none, which is a
  // moment of the tab's own (`#heard`). This is the one place it is done
  // from: never a subscription to the cells, which the cache's own values
  // are put into at the open. The counts set no app badge (CC-224): the
  // badge is the title's number, which the root tells (`titleCarries`).
  #changed(change: SyncChange): void {
    if (change.health !== null) void this.#heard(change.health.web?.bundle ?? null);
    if (change.counts !== null) this.counts.set(change.counts);
    if (change.health !== null) this.health.set(change.health);
    if (change.health !== null) this.autoApprove.get()?.heard(change.health.auto_approve ?? null);
    if (change.health !== null) this.autoApproveProtected.get()?.heard(change.health.auto_approve_protected ?? null);
    if (change.roster !== null) this.roster.set(change.roster);
  }

  // The session rejected a change, or a listener of its answer flow's cells
  // threw: told as an `internal` fault, once for each, and then shown by
  // `show`, which sets the app's connection to that fault. It never throws,
  // so that the changes after it are still taken, and the write goes on.
  #sessionFault(error: unknown, show: () => void): void {
    try {
      this.#fn.onFault("internal", error, "page");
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

  // Tells a fault of the page's own that no reload mends and no line shows,
  // once, as an `internal` fault: what a listener of the update's or of
  // push's cells threw, what a port rejected with, what the badge threw. It
  // never throws.
  #tell(error: unknown): void {
    this.#sessionFault(error, () => undefined);
  }

  // The page's title and the tab's icon carry `count` now, 0 where they carry
  // none: the root tells it as each drawing that changes the number is
  // committed, and again at each drawing that follows hera's counts, the
  // number it hands the icon (ui/App.tsx; `carried` of app/nav.ts), so that
  // a badge a push left at another number is put right at the page's next
  // sync. While a pairing is in force the app badge is set to it, where the
  // browser has one, so that the badge, the Dock's or a home screen's, says
  // what the title says (J250; CC-224): the rows the Inbox lists, those
  // gathered under an unreachable host's row among them, and not hera's
  // `badge` (C2.6), the blocking and time-sensitive rows alone, which the
  // badge carried until CC-224. While none is in force the title carries
  // hera's `badge` where it carries a number (`titleCount`), which only a
  // pairing's end leaves standing, until the next is opened or for good
  // where a later build took the database (`#taken`): the badge is set to 0
  // then, and carries no count of hers. What the port throws is told, and
  // stops nothing (`#setBadge`).
  titleCarries(count: number): void {
    this.#setBadge(this.session.get() === null ? 0 : count);
  }

  // Sets the app badge to `count`, where the browser has one. What the port throws is told, and stops nothing.
  #setBadge(count: number): void {
    const badge = this.#badge;
    if (badge === null) return;
    this.#guarded(() => badge.set(count), (error) => this.#tell(error));
  }

  // What a reload would lose now, for the watch of updates: the session's
  // word over what the page shows (`InboxSession.loses`). With no pairing in
  // force there is no session, and nothing of one to lose: no hold, no
  // composer and no outbox, so what the page shows decides, a field of it
  // that holds text among it. And a pairing under way counts as a write on
  // its way, with a session or without.
  async #loses(): Promise<LoseInputs> {
    const screen = this.#fn.screen();
    const session = this.#inForce?.session;
    // A code that was offered, a pairing that is being posted and one that
    // waits for John at hera are each under way: the code is the page's
    // memory alone, its link having left the address at the start.
    const pairing = PAIRING_UNDER_WAY.includes(this.pairing.step.get().name);
    // Before the key store has been read nothing is known of what the page holds, an outbox's entries among it.
    if (this.phase.get() === "starting") return { route: screen.route, overRoot: screen.overRoot, sheetOpen: screen.sheetOpen, holdRunning: true, composerHasText: false, outboxEmpty: false };
    if (session !== undefined) {
      const lost = await session.loses(screen);
      return pairing ? { ...lost, holdRunning: true } : lost;
    }
    return { route: screen.route, overRoot: screen.overRoot, sheetOpen: screen.sheetOpen, holdRunning: pairing, composerHasText: screen.typing === true, outboxEmpty: true };
  }

  // The one door through which a pairing's push is opened (the pre-flight's
  // F17; the fix wave's X8), for the first sync and for Settings whenever it
  // shows: the model of the pairing in force is opened only once every
  // ending of the browser's subscription that this page asked for is over,
  // and only if it is still the model in force then, so that none reads a
  // subscription an earlier pairing left behind. An ending the browser
  // refused has settled too: the subscription is then still the browser's,
  // and the open registers it, the browser's subscription deciding
  // (push.ts). Nothing where no pairing is in force or the page was handed
  // no push port. It never rejects.
  openPush(): Promise<void> {
    const push = this.push.get();
    if (push === null) return Promise.resolve();
    return this.#pushEnded.then(() => (this.push.get() === push ? push.open() : undefined)).catch(() => undefined);
  }

  // Closes the cards the browser shows for this page's pushes, where the
  // page was handed a push port: they are hera's words for the device whose
  // stores were just wiped or replaced. Asked of the browser at once, at the
  // two places the subscription is ended; nothing waits for it, and what the
  // browser rejects it with, or throws, is dropped.
  #closeCards(): void {
    const port = this.#pushPort;
    if (port === null) return;
    try {
      port.closeCards().catch(() => undefined);
    } catch {
      // A card that could not be closed is the system's, and no fault of the page.
    }
  }

  // Ends the subscription the browser holds for push, where the page was
  // handed a push port: asked of the browser at once, and nothing waits for
  // it but the next reading of push (`#pushEnded`). What the browser
  // rejects it with, or throws, is dropped, and the page goes on: a
  // subscription the browser could not end is still the browser's, and the
  // model of push follows the browser at its next open (push.ts).
  #endPushSubscription(): void {
    const port = this.#pushPort;
    if (port === null) return;
    let ended: Promise<void>;
    try {
      ended = port.unsubscribe();
    } catch {
      return;
    }
    const before = this.#pushEnded;
    this.#pushEnded = ended.then(() => before, () => before);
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
  //
  // Once the wipe has resolved the app badge is cleared: the count was the
  // revoked device's (S5.3). And where the wipe was made, the subscription
  // the browser holds for push is ended, since it was that device's (E4),
  // and the cards the browser still shows for it are closed, hera's words
  // for a device that is no more (5.3, 10.2); where another window made the
  // wipe, or a later pairing holds the stores, neither is this page's to do.
  #revoked(inForce: InForce): Promise<void> {
    return this.#oneAtATime(async () => {
      // An engine that is no longer the one in force wipes nothing: the stores are a later pairing's.
      if (this.#inForce !== inForce) return;
      // A check of the watch that is still on its way has its write behind
      // it before the wipe, which then takes it with the rest. The engine
      // reports no change while it waits here, so none follows.
      await inForce.watch.idle();
      const wiped = await wipeRevoked(this.#db, inForce.deviceId);
      this.#setBadge(0);
      if (wiped) {
        this.#endPushSubscription();
        this.#closeCards();
      }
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
  // engine's cells, the alarms and push read as with no pairing. The
  // browser's push subscription is not ended here: a pairing in force ends
  // in ways that leave the device paired, a commit that found nothing to
  // make among them.
  #end(inForce: InForce): void {
    inForce.unmirror();
    inForce.listener?.stop();
    inForce.engine.stop();
    inForce.watch.stop();
    void inForce.session.close();
    inForce.client.end();
    inForce.cache.end();
    this.#inForce = null;
    const told = (error: unknown): void => this.#sessionFault(error, () => undefined);
    this.#guarded(() => this.watch.set(null), told);
    this.#guarded(() => this.alarms.set(NO_ALARMS), told);
    this.#guarded(() => this.acknowledgedAlarms.set(NO_ALARMS), told);
    this.#guarded(() => this.push.set(null), told);
    this.#guarded(() => this.autoApprove.set(null), told);
    this.#guarded(() => this.autoApproveProtected.set(null), told);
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
      this.#fn.onFault("internal", new DOMException("The database was opened at a newer version.", "VersionError"), "page");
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
