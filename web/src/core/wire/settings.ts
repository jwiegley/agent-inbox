// The gateway's own settings, which hold for every device (John's word of
// 2026-12-03): what `GET /v1/settings` answers, what `POST
// /v1/settings/auto-approve` answers, and the block the health snapshot
// carries under `auto_approve` (C10.1), so that a second device follows a
// change made on the first.
//
// Auto-approve is hera's to apply: while it is on she answers by herself a
// session's question that only asks for approval, and never a protected one.
// The page shows the switch and asks for the change; it answers nothing by
// this setting itself.
import { asObject, bool, part, strOrNull, timeOrNull } from "./decode";
import type { Read } from "./decode";
import type { JsonValue } from "./json";

// Whether hera approves by herself, and who last said so.
export interface AutoApprove {
  enabled: boolean;
  // When it was last set, a timestamp of C0.3; null until it ever was.
  changed_at: string | null;
  // The device that last set it, by its id; null until it ever was.
  changed_by: string | null;
}

// `GET /v1/settings`, and the 200 of `POST /v1/settings/auto-approve`.
export interface GatewaySettings {
  auto_approve: AutoApprove;
}

// The block that `raw` spells, at `at` in its document.
export const decodeAutoApprove: Read<AutoApprove> = (raw, at) => ({
  enabled: bool(raw, "enabled", at),
  changed_at: timeOrNull(raw, "changed_at", at),
  changed_by: strOrNull(raw, "changed_by", at),
});

// The settings that `raw` spells: an object whose `auto_approve` is whole.
// Any other document is no answer of either call.
export function decodeGatewaySettings(raw: JsonValue): GatewaySettings {
  return { auto_approve: part(asObject(raw, ""), "auto_approve", "", decodeAutoApprove) };
}
