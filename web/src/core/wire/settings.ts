// The gateway's own settings, which hold for every device (John's word of
// 2026-12-03): what `GET /v1/settings` answers, what `POST
// /v1/settings/auto-approve` and `POST /v1/settings/auto-approve-protected`
// answer, and the blocks the health snapshot carries under `auto_approve`
// and `auto_approve_protected` (C10.1), so that a second device follows a
// change made on the first.
//
// Auto-approve is hera's to apply: while it is on she answers by herself a
// session's question that only asks for approval, and a protected one only
// while its second box is on too ("Auto-allow even for risky operations",
// John's J247 of 2026-12-20; CC-222). The page shows the switches and asks
// for the change; it answers nothing by these settings itself.
import { asObject, bool, part, partOrNull, strOrNull, timeOrNull } from "./decode";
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

// `GET /v1/settings`, and the 200 of either `POST`.
export interface GatewaySettings {
  auto_approve: AutoApprove;
  // Auto-approve's second box (CC-222), in the same shape; null from a gateway before it, which has none.
  auto_approve_protected: AutoApprove | null;
}

// The block that `raw` spells, at `at` in its document.
export const decodeAutoApprove: Read<AutoApprove> = (raw, at) => ({
  enabled: bool(raw, "enabled", at),
  changed_at: timeOrNull(raw, "changed_at", at),
  changed_by: strOrNull(raw, "changed_by", at),
});

// The settings that `raw` spells: an object whose `auto_approve` is whole,
// and whose `auto_approve_protected` is whole where it is there. Any other
// document is no answer of these calls.
export function decodeGatewaySettings(raw: JsonValue): GatewaySettings {
  const settings = asObject(raw, "");
  return { auto_approve: part(settings, "auto_approve", "", decodeAutoApprove),
    auto_approve_protected: partOrNull(settings, "auto_approve_protected", "", decodeAutoApprove) };
}
