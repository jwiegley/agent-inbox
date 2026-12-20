// The gateway's side of its own settings, for the tests (wire/settings.ts):
// what hera holds of Auto-approve and of its second box (CC-222), and how
// she answers the three calls. One fake is one gateway: every fetch it is
// put on is a device of hers, so a change made through one is what the
// other reads, and what `health` says.
//
// - `GET /v1/settings`: 200 with what she holds of both.
// - `POST /v1/settings/auto-approve` and `POST
//   /v1/settings/auto-approve-protected`: a body of `enabled`, true or
//   false, and a `write_id`, a lowercase UUID v4 not seen before by either,
//   and of nothing else, is taken: that setting is that, changed now by the
//   device named at `on`, and the answer is 200 with what she then holds of
//   both. Any other body, and an id that was spent, is 400 `malformed`, and
//   changes nothing.
import type { AutoApprove } from "../../src/core/wire/settings";
import { formatWireTime } from "../../src/core/wire/time";
import { refusal } from "./pages";
import type { ScriptedFetch, SentRequest } from "./scriptedFetch";

export const SETTINGS_PATH = "/v1/settings", AUTO_APPROVE_PATH = "/v1/settings/auto-approve", PROTECTED_PATH = "/v1/settings/auto-approve-protected";
// hera's line for a body out of form (the gateway's vocab.py, `malformed`).
export const MALFORMED = "Malformed request.";

const WRITE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export class FakeGatewaySettings {
  // What hera holds.
  autoApprove: AutoApprove = { enabled: false, changed_at: null, changed_by: null };
  // And of Auto-approve's second box.
  autoApproveProtected: AutoApprove = { enabled: false, changed_at: null, changed_by: null };
  // The ids of the writes she took.
  readonly spent = new Set<string>();
  readonly #now: () => number;

  // `now` is hera's clock, in milliseconds.
  constructor(now: () => number) {
    this.#now = now;
  }

  // The block her health carries under `auto_approve`, a copy.
  health(): AutoApprove {
    return { ...this.autoApprove };
  }

  // The block her health carries under `auto_approve_protected`, a copy.
  healthProtected(): AutoApprove {
    return { ...this.autoApproveProtected };
  }

  // What her calls answer: both settings, copies.
  settings(): { auto_approve: AutoApprove; auto_approve_protected: AutoApprove } {
    return { auto_approve: this.health(), auto_approve_protected: this.healthProtected() };
  }

  // Her three calls answered on `f`, a fetch of the device `deviceId`.
  on(f: ScriptedFetch, deviceId: string): void {
    f.on("GET", SETTINGS_PATH, () => ({ status: 200, json: this.settings() }));
    f.on("POST", AUTO_APPROVE_PATH, (request) => this.#set(request, deviceId, "autoApprove"));
    f.on("POST", PROTECTED_PATH, (request) => this.#set(request, deviceId, "autoApproveProtected"));
  }

  #set(request: SentRequest, deviceId: string, setting: "autoApprove" | "autoApproveProtected"): { status: number; json: unknown } {
    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder().decode(request.body));
    } catch {
      body = null;
    }
    const keys = typeof body === "object" && body !== null && !Array.isArray(body) ? Object.keys(body).sort() : [];
    const { enabled, write_id: writeId } = (keys.length === 0 ? {} : body) as { enabled?: unknown; write_id?: unknown };
    if (keys.join(" ") !== "enabled write_id" || typeof enabled !== "boolean" || typeof writeId !== "string" || !WRITE_ID.test(writeId) || this.spent.has(writeId))
      return { status: 400, json: refusal("malformed", MALFORMED) };
    this.spent.add(writeId);
    this[setting] = { enabled, changed_at: formatWireTime(this.#now()), changed_by: deviceId };
    return { status: 200, json: this.settings() };
  }
}
