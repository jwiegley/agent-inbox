// Presence (CC-16; the design, 7.8). The stream carries nothing from the page,
// so the page reports a touch while it is in front with `POST /v1/presence`,
// at most once every 10 s, and its leaving the foreground at once. hera counts
// a device as present while it is in front and its last touch is under 60 s
// old (S9.2).
//
// All tabs of a browser are one device, and hera keeps a device's latest
// report whoever sent it, so the tabs speak with one voice: the device is in
// front while any tab is visible. Each visible tab holds the lock `front` in
// shared mode. A tab that becomes hidden lets it go and asks for it
// exclusively, without waiting: granted, no tab is visible and it reports the
// leaving; refused, another tab is in front and it reports nothing. A touch
// is reported by the tab it happened in, which tells the channel, so that the
// others begin their 10 s again from it. A tab that comes to the front begins
// its 10 s anew: the device may have left meanwhile, by another tab's report.
import { LOCK_FRONT } from "../ports";
import type { ChannelPort, LockPort } from "../ports";
import type { JsonValue } from "../wire/json";
import { formatWireTime } from "../wire/time";
import type { PresenceBody } from "./endpoints";

// The shortest time between two touch reports of the device.
export const PRESENCE_INTERVAL_MS = 10_000;

// Which reports a tab posts. A moment is whole milliseconds since 1970, as the clock gives them.
export class PresenceThrottle {
  // The last touch reported, by this tab or by another it heard of; null before the first and after leaving the foreground.
  #lastReported: number | null = null;

  // The report for a touch at `atMs`, `{"foreground": true, "touched_at": <atMs>}`,
  // or null when a touch was reported less than 10 s before it. A touch dated
  // before the last one reported, as after the clock is set back, is
  // reported: waiting for the clock to pass the old time again would leave
  // hera without a touch for as long as the clock was set back.
  touched(atMs: number): PresenceBody | null {
    const since = this.#lastReported === null ? null : atMs - this.#lastReported;
    if (since !== null && since >= 0 && since < PRESENCE_INTERVAL_MS) return null;
    // Spelt before it is noted: a moment the wire's form cannot spell throws, and is no report.
    const body = { foreground: true, touched_at: formatWireTime(atMs) };
    this.#lastReported = atMs;
    return body;
  }

  // The report for leaving the foreground, `{"foreground": false, "touched_at": null}`.
  // The first touch after it is reported whenever it comes, so that hera
  // counts the device as in front again from that touch, not up to 10 s later.
  leftForeground(): PresenceBody {
    this.#lastReported = null;
    return { foreground: false, touched_at: null };
  }

  // Another tab reported a touch at `atMs`: this tab's 10 s begin again from it (7.8).
  reportedElsewhere(atMs: number): void {
    this.#lastReported = atMs;
  }
}

// The moment of the touch a message of the channel tells of,
// `{"t": "touch", "at": <milliseconds>}`, or null for a message of any other
// shape: the channel is every tab's, for whatever the tabs tell each other.
function touchTold(message: JsonValue): number | null {
  if (typeof message !== "object" || message === null || Array.isArray(message)) return null;
  const at = message["at"];
  return message["t"] === "touch" && typeof at === "number" && Number.isSafeInteger(at) ? at : null;
}

export interface VoiceDeps {
  // The browser's locks and the channel `inbox`, shared by its tabs and windows.
  locks: LockPort;
  channel: ChannelPort;
  // `POST /v1/presence` with that body. A report that fails is not sent again.
  send: (body: PresenceBody) => Promise<void>;
  // The time, in milliseconds since 1970.
  now: () => number;
}

// One tab's part in the device's one voice. The page tells it when the tab
// becomes visible or hidden and of each touch; it is hidden until told
// otherwise, and a tab that never was visible has nothing to say.
export class PresenceVoice {
  readonly #deps: VoiceDeps;
  // Begun anew each time the tab comes to the front.
  #throttle = new PresenceThrottle();
  readonly #unsubscribe: () => void;
  // The page's last word on the tab.
  #visible = false;
  // Whether the tab holds `front`: its touches are reports only then.
  #inFront = false;
  // Ends the shared hold of `front`; null while the tab asks for none.
  #letGo: (() => void) | null = null;
  // Settles once the shared hold of `front` has been let go.
  #released: Promise<void> = Promise.resolve();
  // The changes of visibility, each after the one before it has ended.
  #changes: Promise<void> = Promise.resolve();
  // The last report made, on its way or gone.
  #reported: Promise<void> = Promise.resolve();
  #stopped = false;

  constructor(deps: VoiceDeps) {
    this.#deps = deps;
    this.#unsubscribe = deps.channel.subscribe((message) => {
      const at = touchTold(message);
      if (at !== null) this.#throttle.reportedElsewhere(at);
    });
  }

  // The tab became visible, or hidden. Resolves once the change has ended:
  // the lock `front` held, or let go and, where this was the last visible
  // tab, the leaving reported. Telling it what it was told last changes
  // nothing, so a tab that is hidden twice reports its leaving once.
  setVisible(visible: boolean): Promise<void> {
    if (this.#stopped || visible === this.#visible) return this.#changes;
    this.#visible = visible;
    this.#changes = this.#changes.then(() => (visible ? this.#show() : this.#hide()));
    return this.#changes;
  }

  // A touch in this tab, now. While the tab is in front, the report the
  // throttle gives for it is sent, and the other tabs are told its moment.
  touched(): void {
    if (this.#stopped || !this.#visible || !this.#inFront) return;
    const at = this.#deps.now();
    const body = this.#throttle.touched(at);
    if (body === null) return;
    this.#deps.channel.post({ t: "touch", at });
    void this.#report(body);
  }

  // The end of the voice, with its pairing: the lock is let go, the channel
  // is heard no more and nothing is sent, the leaving neither. Nothing moves
  // it afterwards, a second stop neither.
  stop(): void {
    if (this.#stopped) return;
    this.#stopped = true;
    this.#inFront = false;
    this.#letGo?.();
    this.#letGo = null;
    this.#unsubscribe();
  }

  // Holds `front` in shared mode until `#letGo`: the request's callback waits
  // on a promise the tab keeps. Resolves once the lock is granted, which
  // waits while a tab that hid holds it alone to say that the device left; a
  // touch in this tab meanwhile is no report, so hera hears the leaving first.
  #show(): Promise<void> {
    // Stopped before its turn came: nothing is asked for, since nothing would let it go.
    if (this.#stopped) return Promise.resolve();
    return new Promise<void>((shown) => {
      const kept = new Promise<void>((letGo) => {
        this.#letGo = letGo;
      });
      this.#released = this.#deps.locks
        .request(LOCK_FRONT, { mode: "shared" }, (granted) => {
          // A voice stopped while it waited was let go already: `kept` has resolved, and the lock goes at once.
          this.#inFront = granted && !this.#stopped;
          // While this tab was hidden the device may have left the foreground, by a report of another
          // tab's that this one cannot know of, and the first touch after a leaving is reported whenever
          // it comes: so the tab's 10 s begin anew, whatever it reported or heard of before.
          this.#throttle = new PresenceThrottle();
          shown();
          return kept;
        })
        // A browser that refuses the request holds nothing for the tab: it is not in front, and its touches report nothing.
        .then(shown, shown);
    });
  }

  // Lets `front` go, waits for the release, then asks for it exclusively
  // without waiting: granted, no tab is visible, and the leaving is reported
  // under the lock, before any tab is in front again.
  async #hide(): Promise<void> {
    this.#inFront = false;
    this.#letGo?.();
    this.#letGo = null;
    await this.#released;
    if (this.#stopped) return;
    await this.#deps.locks
      .request(LOCK_FRONT, { mode: "exclusive", ifAvailable: true }, async (granted) => {
        if (granted && !this.#stopped) await this.#report(this.#throttle.leftForeground());
      })
      // A browser that refuses the request leaves the device as hera last heard of it: its touch is stale within 60 s.
      .catch(() => {});
  }

  // Sends `body` once every report this tab made before it has gone, one
  // chain of them, so that they reach hera in the order they were made: the
  // leaving, made last, is the last hera hears (CC-16). Resolves once it has
  // gone. A report that fails is dropped and holds up none after it: the
  // next touch the throttle lets through reports again. One that still waits
  // its turn when the voice is stopped is not sent.
  #report(body: PresenceBody): Promise<void> {
    this.#reported = this.#reported
      .then(() => (this.#stopped ? undefined : this.#deps.send(body)))
      .catch(() => {});
    return this.#reported;
  }
}
