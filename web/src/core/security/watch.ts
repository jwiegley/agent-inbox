// The device's three checks, made at every change of the sync engine (C2.4;
// the design's 5.5): the audit chain, link by link from the checkpoint the
// store keeps (security/audit.ts); the answers, the messages and the other
// signed writes the audit attributes to this device, against the journal of
// what it signed (security/journal.ts); and the roster, against the devices this browser
// has acknowledged (security/rosterWatch.ts). What one change's checks come
// to is written in one transaction (security/state.ts), and the alarms that
// stand are held in a cell for the screens.
//
// The changes are checked one after another, in the order they were taken,
// and the engine's question of where the audit stands (`auditAfter`) waits
// for every change taken before it. So the page the engine asks next begins
// after the last record this one verified, and the engine asks for none
// where this one's check verified nothing, the chain having broken.
//
// The store is every tab's of the browser (7.8), and no tab tells another of
// a check. Each tab reads the store at its own next change: what another tab
// verified is not verified again, what it raised is raised once, and what
// John acknowledged in it stands no more here. Two tabs sync at the same
// moments, and each one's page was asked for before the other's check was
// written, so three rules keep one tab from reading the other's progress as
// hera's fault:
// - a commit keeps the higher checkpoint and the later verified time
//   (state.ts), so a tab whose check ends after another's moves neither back;
// - the watch remembers the seq it last gave its engine (`auditAfter`), and a
//   page whose head is below the store's checkpoint but not below that seq
//   is a page another tab overtook: it raises nothing and writes nothing.
//   Where the watch does not know that seq, it is judged as any page, and
//   the alarm is raised: the rule fails closed;
// - the journal is read before the checkpoint, and no record at or below the
//   checkpoint that this very check read is held to the journal: so a row
//   another tab pruned, after it verified the record, makes no stranger of
//   an answer this browser signed, wherever that tab's commit and prune fall
//   among this one's reads.
//
// An audit that ends before the checkpoint, hera's audit having been rewound
// or restored, raises an alarm that takes no acknowledgement and stands
// until the browser is paired anew (John's J51; state.ts). While it stands
// nothing is verified, whatever page arrives: the store's commit puts no
// checkpoint and no verified time under it, and each check here reads the
// outcome from the alarms that stand after its commit. Where a rewind's is
// among them, the engine is told that the page verified none, as after a
// break, so that it asks no further page of that sync; the seq this watch
// holds is not moved to a checkpoint the commit did not keep; and the
// journal is not pruned by a verified time that was not written. The
// standing alarm is the one sign that the checks have stopped.
//
// A check that fails, because the store or the journal could not be read or
// written, writes nothing: the checkpoint stays, the same records are asked
// for again by the next sync, and the alarms are as they were. What failed
// it is handed to `onFault`, so that the page says the checks are not being
// made: whatever alarm that check had found is not kept, and not shown,
// until a later check can write it.
import * as L from "../lines";
import type { AuditStand, SyncChange } from "../net/sync";
import { Cell } from "../observe";
import type { AuditPage } from "../wire/sync";
import { formatWireTime, parseWireTime } from "../wire/time";
import { chainBroken, chainPruned, chainRewound, newDevice, stranger } from "./alarms";
import type { DeviceAlarm } from "./alarms";
import { stopsShort, verify } from "./audit";
import type { AuditCheckpoint, AuditVerdict } from "./audit";
import { auditIds, strangers } from "./journal";
import type { Journal } from "./journal";
import { unacknowledged } from "./rosterWatch";
import type { SecurityState, StateWrite } from "./state";

// - state: the store `audit` of the page's database.
// - journal: the app's journal, which the client of the pairing writes.
// - deviceId: the device the pairing in force runs as.
// - now: the time, in milliseconds since 1970.
// - timeZone: the zone a new device's alarm dates its pairing in.
// - onFault: handed what a check, an acknowledgement or the start threw or
//   rejected with, once each, while the watch has not stopped; and what a
//   listener of `alarms` throws, so that no listener stops a check, an
//   acknowledgement or the stop. Nothing is told when left out.
export interface WatchDeps {
  state: SecurityState;
  journal: Journal;
  deviceId: string;
  now: () => number;
  timeZone: string;
  onFault?: (error: unknown) => void;
}

// What an audit verdict raises, in order, and the checkpoint it leaves to
// keep: none after a break and after an audit that ends before the
// checkpoint, so that the stored one stays and the next sync is asked for
// the same records. The alarm of an audit that ends before the checkpoint
// then stands until a new pairing, and no later check moves the checkpoint
// under it (the head of this file). A prune past the checkpoint raises its
// alarm and then whatever the check from the base came to.
function applied(verdict: AuditVerdict, at: string): { alarms: DeviceAlarm[]; checkpoint: AuditCheckpoint | null } {
  switch (verdict.type) {
    case "ok": return { alarms: [], checkpoint: verdict.checkpoint };
    case "broken": return { alarms: [chainBroken(verdict.atSeq, at)], checkpoint: null };
    case "prunedPastCheckpoint": {
      const then = applied(verdict.then, at);
      return { alarms: [chainPruned(verdict.seq, at), ...then.alarms], checkpoint: then.checkpoint };
    }
    case "endsBeforeCheckpoint": return { alarms: [chainRewound(verdict.seq, at)], checkpoint: null };
  }
}

// What the chain's check of one audit page came to (`#chain` of the watch).
interface ChainCheck {
  checkpoint: AuditCheckpoint | null;
  toHead: boolean;
  from: number;
  overtaken: boolean;
}

// Whether two lists of standing alarms are the same alarms in the same
// order. An alarm that stands is never changed, so its id says all of it.
function sameAlarms(a: readonly DeviceAlarm[], b: readonly DeviceAlarm[]): boolean {
  return a.length === b.length && a.every((alarm, index) => alarm.id === b[index]?.id);
}

export class SecurityWatch {
  // The alarms John has not acknowledged, as the store last gave them:
  // earliest raised first. [] before start() and once the watch has stopped.
  readonly alarms: Cell<DeviceAlarm[]> = new Cell<DeviceAlarm[]>([]);

  readonly #deps: WatchDeps;
  // The last of the work queued, which never rejects: each check, each
  // acknowledgement and the start runs once everything queued before it has.
  #tail: Promise<void> = Promise.resolve();
  // True once the pairing has ended: nothing more is checked or written.
  #stopped = false;
  // This device's name on the last roster that listed it; null before any did.
  #name: string | null = null;
  // The checkpoint's seq as the store last gave it, or as this watch last
  // wrote it: what the engine is told while the store cannot be read.
  #seq = 0;
  // The seq this watch last gave the engine through `auditAfter`, as it read
  // it from the store then: what the engine asks its next page from. null
  // before any `auditAfter`, and after one whose read of the store failed:
  // the watch then does not know what the store held when the page was asked
  // for, and no page is taken for one another tab overtook.
  #asked: number | null = null;
  // Whether the check of the last audit page taken came to a checkpoint
  // that the store kept. It is false only once such a check came to none,
  // the chain having broken, the page having stopped short of its head or
  // the audit ending before the checkpoint, and what it raised was written;
  // and once a check found a rewound audit's alarm standing after its write,
  // under which no checkpoint is kept (the head of this file).
  // So it is true before any change, and stays true where a check failed.
  #verified = true;

  constructor(deps: WatchDeps) {
    this.#deps = deps;
  }

  // At the open of a pairing, before its engine: reads the alarms that
  // stand, then deletes the alarms acknowledged long ago and the journal's
  // rows that are old and lie before the verified audit. It never rejects: a
  // store that cannot be read shows no alarm, nothing is pruned, and what it
  // failed with is handed to `onFault`.
  start(): Promise<void> {
    return this.#queued(async () => {
      const { state, journal, now } = this.#deps;
      this.#show(await state.standing());
      const nowMs = now();
      if (!this.#stopped) await state.prune(nowMs);
      const verifiedAtMs = await state.verifiedAtMs();
      if (!this.#stopped) await journal.prune(nowMs, verifiedAtMs);
    });
  }

  // Takes a change of the engine, and queues its checks. It never throws,
  // and what its checks meet is never thrown to anyone: a check that fails
  // is handed to `onFault`. A change that says hera revoked the device stops
  // the watch.
  took(change: SyncChange): void {
    if (this.#stopped) return;
    if (change.revoked) {
      this.stop();
      return;
    }
    void this.#queued(() => this.#check(change));
  }

  // Where the device's check of the audit stands, once every change taken
  // before the call has been checked. Its `seq` is that of the last audit
  // record the device verified: what the engine asks its next page from. Its
  // `verified` is whether the check of the last audit page taken came to a
  // checkpoint: where it did not, the engine asks no further page of that
  // sync, and the alarm of the break stands. It never rejects: while the
  // store cannot be read it gives the seq it last read or wrote, 0 before
  // any. A seq below the store's own costs nothing but records served again,
  // which the check passes over.
  //
  // The seq read from the store is also remembered as the one the next page
  // is asked with (`#asked`), which is what tells a page another tab
  // overtook from an audit that was rewound (`#chain`). Where the store could
  // not be read nothing is remembered, never the seq last known and never 0:
  // a real rewind must not pass for an overtaken page.
  async auditAfter(): Promise<AuditStand> {
    await this.#tail;
    try {
      this.#seq = (await this.#deps.state.checkpoint()).seq;
      this.#asked = this.#seq;
    } catch {
      // The seq last known stands, and is not what a page is known to have been asked with.
      this.#asked = null;
    }
    return { seq: this.#seq, verified: this.#verified };
  }

  // John acknowledged the alarm `id`: the store notes when, with what
  // follows from it (state.ts), and the alarm leaves the cell. A rewound
  // audit's alarm takes none: the store writes nothing, and it stands.
  // Nothing is sent to hera. It never rejects: where the store could not
  // keep it, the alarm stands as it did, and what the store failed with is
  // handed to `onFault`.
  acknowledge(id: string): Promise<void> {
    return this.#queued(async () => {
      const { state, now } = this.#deps;
      await state.acknowledge(id, formatWireTime(now()));
      this.#show(await state.standing());
    });
  }

  // Resolves once everything queued so far has run.
  idle(): Promise<void> {
    return this.#tail;
  }

  // The pairing ended: nothing more is checked or written, by a check on
  // its way either, and the cell holds no alarm. A write whose transaction
  // was opened before this is the store's to finish, before whatever empties
  // the stores after it.
  stop(): void {
    if (this.#stopped) return;
    this.#stopped = true;
    this.#name = null;
    this.#set([]);
  }

  // Runs `work` once everything queued before it has run, unless the watch
  // has stopped by then. What it throws or rejects with ends it: nothing
  // more of that work is done (the head of this file), and the error is
  // handed to `onFault`, unless the watch stopped meanwhile, the pairing
  // having ended under the work. The promise returned never rejects.
  #queued(work: () => Promise<void>): Promise<void> {
    const done = this.#tail.then(async () => {
      if (this.#stopped) return;
      try {
        await work();
      } catch (error) {
        if (!this.#stopped) this.#fault(error);
      }
    });
    this.#tail = done;
    return done;
  }

  // The checks of one change, and their one write.
  async #check(change: SyncChange): Promise<void> {
    const { state, journal, deviceId, now, timeZone } = this.#deps;
    const nowMs = now();
    const at = formatWireTime(nowMs);
    const raise: DeviceAlarm[] = [];
    const write: StateWrite = { raise };
    const named = change.roster?.find((device) => device.device_id === deviceId);
    if (named !== undefined) this.#name = named.name;
    // Whether this change's audit page was checked and came to no checkpoint.
    let verifiedNone = false;
    if (change.audit !== null) {
      // Until this page's check is written the engine is told nothing broke:
      // where the check fails, it asks the same records again after its delay.
      this.#verified = true;
      // The order of the three reads is a rule (the head of this file): the
      // floor, then the journal, and only then the checkpoint, in `#chain`.
      const floor = await state.floor();
      const held = floor === null ? null : await this.#held(change.audit, floor);
      const { checkpoint, toHead, from, overtaken } = await this.#chain(change.audit, raise, at);
      // A page another tab overtook is no page of this check's: no
      // checkpoint, no verified time and no floor is written for it, none of
      // its records is held to the journal, and the engine is told what it
      // is told after a healthy page.
      if (!overtaken) {
        if (checkpoint !== null) write.checkpoint = checkpoint;
        else verifiedNone = true;
        const verifiedAtMs = toHead && change.serverTime !== null ? parseWireTime(change.serverTime) : null;
        if (verifiedAtMs !== null) write.verifiedAtMs = verifiedAtMs;
        // The floor: before the first page this browser checked, it kept no
        // journal that the audit could be held to, so the page's head becomes
        // the floor and no record of the page is a stranger. Past it, a
        // record is held to the journal where it lies above the floor and
        // above the checkpoint this check began from: one at or below that
        // checkpoint was verified already, by this tab or another, and held
        // to the journal then, whose row may since have been pruned.
        if (floor === null || held === null) write.floor = change.audit.head;
        else {
          const name = this.#name ?? L.thisBrowser;
          raise.push(...strangers(change.audit.records, deviceId, held.ids, Math.max(floor, from), held.writes).map((found) => stranger(found.id, name, at)));
        }
      }
    }
    if (change.roster !== null) {
      // The first roster this browser reads is the seed: every device that
      // reads active on it is taken as acknowledged, this device among them
      // and an empty roster's none too, and nothing is raised. A device that
      // reads pending there, revoked, or in a state this build does not
      // know, is not seeded: John was never shown it on this browser, so a
      // pairing that was waiting at the terminal then raises its alarm when
      // it turns active (the design's 5.5).
      const acknowledged = await state.acknowledged();
      if (acknowledged === null) write.seedAcknowledged = change.roster.filter((device) => device.state === "active").map((device) => device.device_id);
      else raise.push(...unacknowledged(change.roster, acknowledged, deviceId).map((device) => newDevice(device, at, nowMs, timeZone)));
    }
    if (this.#stopped) return;
    const writes = write.checkpoint !== undefined || write.verifiedAtMs !== undefined || write.floor !== undefined || write.seedAcknowledged !== undefined;
    if (writes || raise.length > 0) await state.commit(write);
    // Told only now, with the alarm of the break kept.
    if (verifiedNone) this.#verified = false;
    // Whatever this change raised: what another tab raised or John
    // acknowledged in it shows here too. And the alarms that stand say what
    // the commit kept (the head of this file): under a rewound audit's,
    // whichever window raised it, it put neither the checkpoint nor the
    // verified time. Where one was raised only after this commit, the seq
    // held here lags the store's until the engine's next question reads it
    // (`auditAfter`), which costs nothing.
    const standing = await state.standing();
    const rewound = standing.some((alarm) => alarm.kind === "chainRewound");
    if (rewound) this.#verified = false;
    else if (write.checkpoint !== undefined) this.#seq = write.checkpoint.seq;
    this.#show(standing);
    if (write.verifiedAtMs !== undefined && !rewound && !this.#stopped) await journal.prune(nowMs, write.verifiedAtMs);
  }

  // The chain's check of an audit page: its alarms are added to `raise`, and
  // it gives the checkpoint to keep, null for none; whether that checkpoint
  // reaches the page's head, which is when the audit was verified to its
  // head; `from`, the seq of the checkpoint it read from the store, its one
  // read for this check; and whether the page is one another tab overtook.
  //
  // The records are checked from the checkpoint the store keeps now, which
  // another tab may have moved since this page was asked for (7.8): two tabs
  // that sync at once ask from the same seq and are served the same records.
  // So a record at or below the checkpoint is passed over, as one this
  // browser has verified, and the others must link on from the checkpoint,
  // one by one, as in any page.
  //
  // The two tabs' answers may also be moments apart, hera's audit having
  // grown between them, and the tab with the older page may check it last.
  // Its page's head is then below the checkpoint the other tab kept, which
  // is how an audit that was rewound reads. What tells them apart is the seq
  // this page was asked with (`#asked`): a head that is not below it cannot
  // be a rewind of what this tab knew when it asked, so the page was
  // overtaken, and it is passed over whole: no alarm, nothing verified,
  // nothing to keep. Where the watch does not know that seq, or the head is
  // below it, the page is judged as any other and the rewind's alarm is
  // raised.
  //
  // What the pass costs: an audit really rewound to a head that lies between
  // the seq a page was asked with and a checkpoint another tab moved
  // meanwhile is not raised by that page. It is raised at the next sync,
  // whose page is asked from the store's checkpoint.
  //
  // A page whose records all link, which says no more follow and yet stops
  // short of its head (`stopsShort` of audit.ts), is a break at the record
  // after the last one verified: hera says the audit holds it and served
  // none of it. So it raises the break's own alarm, under that record's seq,
  // beside whatever the check raised, a prune's alarm among it; and, as
  // after any break, no checkpoint is kept of the page: the stored one
  // stays, the next sync asks the same records, and where hera then serves
  // the rest the chain goes on from there. Two tabs served the same short
  // page each find it, and the store keeps the alarm of the one whose check
  // commits first (state.ts).
  async #chain(page: AuditPage, raise: DeviceAlarm[], at: string): Promise<ChainCheck> {
    const from = await this.#deps.state.checkpoint();
    if (page.head < from.seq && this.#asked !== null && page.head >= this.#asked) {
      return { checkpoint: null, toHead: false, from: from.seq, overtaken: true };
    }
    const records = page.records.filter((record) => record.seq > from.seq);
    const { alarms, checkpoint } = applied(await verify(records, from, page.base, page.head), at);
    raise.push(...alarms);
    if (checkpoint !== null && stopsShort(checkpoint, page.head, page.more)) {
      raise.push(chainBroken(checkpoint.seq + 1, at));
      return { checkpoint: null, toHead: false, from: from.seq, overtaken: false };
    }
    return { checkpoint, toHead: checkpoint !== null && checkpoint.seq >= page.head, from: from.seq, overtaken: false };
  }

  // The journal's answer for the ids that the page's records above the floor
  // name in this device's name, an answer's, a message's and a write's
  // (`auditIds`): those it keeps (`ids`), and those of them it keeps as a
  // write's (`writes`), since an id vouches only for a record that names it
  // as what it was signed as. It is what the page is held to (`strangers` of
  // journal.ts, the one place that says which records are). The journal is
  // read only where a record names this device and an id; a row is written
  // before the request that carries its id is signed, so both reads find the
  // row of every record this browser signed.
  async #held(page: AuditPage, floor: number): Promise<{ ids: ReadonlySet<string>; writes: ReadonlySet<string> }> {
    const { journal, deviceId } = this.#deps;
    const ids = page.records.filter((record) => record.device_id === deviceId && record.seq > floor).flatMap(auditIds);
    if (ids.length === 0) return { ids: new Set<string>(), writes: new Set<string>() };
    return { ids: await journal.holding(ids), writes: await journal.writes(ids) };
  }

  // Shows what the store gave as standing, unless the watch has stopped.
  #show(standing: DeviceAlarm[]): void {
    if (!this.#stopped) this.#set(standing);
  }

  // Sets the cell, where the alarms are not the ones it holds. What a
  // listener throws is handed to `onFault`: the cell is set all the same, and
  // whoever set it goes on.
  #set(alarms: DeviceAlarm[]): void {
    if (sameAlarms(this.alarms.get(), alarms)) return;
    try {
      this.alarms.set(alarms);
    } catch (error) {
      this.#fault(error);
    }
  }

  // Hands `error` to `onFault`. It never throws.
  #fault(error: unknown): void {
    try {
      this.#deps.onFault?.(error);
    } catch {
      // What the report itself throws has nowhere further to go.
    }
  }
}
