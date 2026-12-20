// Auto-approve, in Settings (John's word of 2026-12-03: "a global checkbox
// labelled 'Auto-approve' which, when checked, will cause all questions that
// simply ask for Approval to be automatically approved without presenting
// them to me"; by his own choice of that evening, all but a protected one).
//
// The setting is hera's, one for every device, and hera does the approving.
// This model holds what she last said of it and makes the one write. What
// she says reaches it three ways, and the latest change wins among them
// (`changed_at`): the health snapshot, with every sync and in a `health`
// frame whenever the setting changes, so that the box on a second device
// follows the first; the answer to its own write; and a read of `GET
// /v1/settings` each time Settings shows the box, which holds even where a
// health frame could not be read.
//
// What a failed call means is read in one place, the answer flow's `call`,
// which this model is handed, as web push's is (push.ts):
// - taken: hera's answer is what she holds now.
// - unreadable: she took the write, in a form this build cannot read: her
//   settings are read again, and no line is shown.
// - refused: her own refusal, whose line is shown beside the box as it
//   stands. The box stays as she has it.
// - unheard: no answer of hers: the connection's line is shown, and the box
//   stays as she last said. Her next word says what became of the write.
// - nothing: never sent, the pairing ended, or the device is revoked, which
//   is the sync's to act on: nothing changes and nothing is said.
//
// Nothing is asked of a gateway that has not said it has the setting, and
// nothing is drawn of it (`autoApproveDrawn`): no box, and no line. He is
// shown no control he cannot use (J99, J123): the setting comes with hera's
// health snapshot, and before the first of them nothing is known of it.
//
// Auto-approve's second box, "Auto-allow even for risky operations" (John's
// J247 of 2026-12-20; CC-222), is a setting of hera's beside it, with which
// she takes a protected question too while Auto-approve is on. A model of
// the same kind holds it (`key`), heard and written as Auto-approve is, and
// read by Auto-approve's own read, whose answer carries both settings and is
// handed on to it (`handOn`), so that Settings asks hera once as it shows;
// its box is drawn under Auto-approve's by the same rules, disabled while
// hera has Auto-approve off (`autoApproveProtectedDrawn`).
import type { AnswerFlow, CallResult } from "../item/answerFlow";
import * as L from "../lines";
import { gatewaySettings, setAutoApprove, setAutoApproveProtected } from "../net/endpoints";
import { Cell } from "../observe";
import { isHerasOwn } from "../wire/refusal";
import type { AutoApprove, GatewaySettings } from "../wire/settings";
import { parseWireTime } from "../wire/time";

// hera's word that the device is revoked (C3.1): the sync engine's to act on, on any call.
const REVOKED = "device_revoked";

// Which of hera's settings a model holds: Auto-approve, or its second box (CC-222).
export type SettingKey = "auto_approve" | "auto_approve_protected";

// What the model is handed.
// - call: the answer flow's `call`, through which both calls go.
// - offlineLine: the connection's line (C11.7), for a write that got no
//   answer of hera's.
// - onFault: handed what a listener of a cell throws.
// - key: the setting it holds, Auto-approve unless it is named.
// - handOn: handed every answer of hera's that this model takes, to its
//   read and to its write, which carries all of her settings: so that one
//   read serves the second box's model too (inboxApp).
export interface AutoApproveDeps {
  call: AnswerFlow["call"];
  offlineLine: () => string;
  onFault?: (error: unknown) => void;
  key?: SettingKey;
  handOn?: (settings: GatewaySettings) => void;
}

// When `value` was last changed, in milliseconds; before every time for one never set, or whose time cannot be read.
function changedAt(value: AutoApprove): number {
  return (value.changed_at === null ? null : parseWireTime(value.changed_at)) ?? Number.NEGATIVE_INFINITY;
}

export class AutoApproveModel {
  // What hera last said of the setting; null until she has.
  readonly known: Cell<AutoApprove | null> = new Cell<AutoApprove | null>(null);
  // The write runs.
  readonly busy: Cell<boolean> = new Cell(false);
  // The line for the last press that hera refused or did not answer; null once a new press begins, and once she says a later change.
  readonly line: Cell<string | null> = new Cell<string | null>(null);

  readonly #deps: AutoApproveDeps;
  // The setting held.
  readonly #key: SettingKey;
  // A read is on its way.
  #reading = false;

  constructor(deps: AutoApproveDeps) {
    this.#deps = deps;
    this.#key = deps.key ?? "auto_approve";
  }

  // hera said `value` of the setting, in a health snapshot: null from a gateway that has none, which says nothing.
  heard(value: AutoApprove | null): void {
    if (value !== null) this.#take(value);
  }

  // Settings shows the box: where hera has said that she has the setting,
  // it is read again, once at a time. A read that brings nothing leaves the
  // box as it stands, and says nothing: the box says by itself while hera is
  // not heard.
  async open(): Promise<void> {
    if (this.known.get() === null || this.#reading) return;
    this.#reading = true;
    try {
      await this.#look();
    } finally {
      this.#reading = false;
    }
  }

  // John's press: the setting is asked to be `enabled`. Nothing while a
  // write runs, and while hera has not said that she has the setting.
  async set(enabled: boolean): Promise<void> {
    if (this.busy.get() || this.known.get() === null) return;
    this.#set(this.busy, true);
    this.#set(this.line, null);
    try {
      const reply = await this.#deps.call(() => (this.#key === "auto_approve" ? setAutoApprove(enabled) : setAutoApproveProtected(enabled)));
      if (reply.type === "accepted") this.#deps.handOn?.(reply.value);
      const value = reply.type === "accepted" ? reply.value[this.#key] : null;
      if (value !== null) this.#take(value, true);
      else if (reply.type === "accepted" || reply.type === "unreadable") await this.#look();
      else this.#set(this.line, this.#lineOf(reply));
    } finally {
      this.#set(this.busy, false);
    }
  }

  // Reads hera's settings, and takes what they say of the setting held.
  async #look(): Promise<void> {
    const reply = await this.#deps.call(() => gatewaySettings());
    if (reply.type === "accepted") this.#deps.handOn?.(reply.value);
    const value = reply.type === "accepted" ? reply.value[this.#key] : null;
    if (value !== null) this.#take(value);
  }

  // The line for a write that came to `reply`, which is no answer of hera's that took it; null where nothing is to be said.
  #lineOf(reply: CallResult<GatewaySettings>): string | null {
    if (reply.type === "lost") return this.#deps.offlineLine();
    if (reply.type === "unsent") return reply.cause === "journal" ? L.storeCouldNotBeRead : null;
    if (reply.type !== "refused") return null;
    if (!isHerasOwn(reply.refusal)) return this.#deps.offlineLine();
    return reply.refusal.error.code === REVOKED ? null : reply.refusal.error.reason;
  }

  // Takes `value` as what hera holds, unless what is known was changed
  // later: a read that was overtaken by a frame brings nothing back. The
  // answer to this page's own write (`own`) is hera's newest word whatever
  // the clocks say. A later change ends the line of an earlier press.
  #take(value: AutoApprove, own: boolean = false): void {
    const had = this.known.get();
    if (had !== null && !own && changedAt(value) < changedAt(had)) return;
    if (had !== null && had.enabled === value.enabled && had.changed_at === value.changed_at && had.changed_by === value.changed_by) return;
    if (had !== null && changedAt(value) > changedAt(had)) this.#set(this.line, null);
    this.#set(this.known, value);
  }

  // Sets `cell`; what a listener of it throws is handed to `onFault`.
  #set<T>(cell: Cell<T>, value: T): void {
    try {
      cell.set(value);
    } catch (error) {
      this.#deps.onFault?.(error);
    }
  }
}

// Whether hera has said that she has the setting, which a showing of
// Settings asks once, as it opens, and keeps for as long as it is drawn
// (`autoApproveDrawn`'s `atOpening`). False with no pairing's model.
export function saidAtOpening(model: Pick<AutoApproveModel, "known"> | null): boolean {
  return model !== null && model.known.get() !== null;
}

// The box as a drawing shows it: whether it is ticked, as hera has it;
// whether it takes a press; whether its write runs; and the one line under
// its words, with whether that line is hera's refusal or the connection's
// (`attention`) or only says why the box cannot be pressed.
export interface AutoApproveDrawn { checked: boolean; disabled: boolean; busy: boolean; line: string | null; attention: boolean }

// What Settings draws of the model: `known`, `busy` and `line` are its
// cells' values; `heard` says whether hera is heard now; `offlineLine` is
// the connection's line.
//
// Null, and Settings draws no block at all, until hera has said that she
// has the setting: a gateway that does not offer it never says, and the
// page then has no Auto-approve, no box and no line (the lead's ruling of
// 2026-12-04, by J99 and J123). What she said once is kept with the cache,
// so the block is there from the first drawing of every later visit, and
// its room with it: ticked as she has it; as she last had it, disabled,
// under the connection's line, while she is not heard; and disabled, as it
// stands, while its write runs.
//
// And null for the whole of a showing of Settings that began without the
// block (`atOpening` false: hera had not said when the screen was opened,
// `saidAtOpening`). The block stands near the screen's top, and coming into
// a Settings that is drawn it would move every setting under it by no press
// of his (J117: what he sees does not change until he has acted). So a
// screen that is drawn never gains it: it is there from the screen's next
// opening, which is the first after hera's word.
export function autoApproveDrawn(shown: { known: AutoApprove | null; atOpening: boolean; busy: boolean; line: string | null; heard: boolean; offlineLine: string }): AutoApproveDrawn | null {
  const { known, busy, heard } = shown;
  if (known === null || !shown.atOpening) return null;
  return { checked: known.enabled, disabled: !heard || busy, busy, line: shown.line ?? (heard ? null : shown.offlineLine), attention: shown.line !== null };
}

// What Settings draws of the second box's model (CC-222), under
// Auto-approve's box (`first`, as `autoApproveDrawn` drew it): by
// `autoApproveDrawn`'s own rules for its own cells, so that it is drawn
// only once hera has said that she has it, from a showing's first drawing,
// with the same busy state, line and attention; never without Auto-approve's
// box; and disabled, as she has it, while she has Auto-approve off, since
// it is in force only while Auto-approve is on (C8.22).
export function autoApproveProtectedDrawn(shown: Parameters<typeof autoApproveDrawn>[0] & { first: AutoApproveDrawn | null }): AutoApproveDrawn | null {
  const drawn = autoApproveDrawn(shown);
  if (drawn === null || shown.first === null) return null;
  return shown.first.checked ? drawn : { ...drawn, disabled: true };
}
