// A device on the gateway's roster (C6.5): in every sync, in `roster` events
// and wherever the gateway answers with one. The keys are the wire's own, in
// the table's order. The device list in Settings is read-only (the design's
// 5.3), so nothing here says what a device may approve.
import { asObject, bool, json, str, strArr, strOrNull, timeOrNull } from "./decode";
import type { JsonObject, JsonValue } from "./json";

export interface Device {
  device_id: string;
  name: string;
  // `ios`, `ipados`, `macos`, `simulator`, or `web`.
  platform: string;
  // `secure-enclave`, `software`, or a web device's `webcrypto`.
  key_storage: string;
  // What guards the roster key (C4.4, C6.2): `biometry`, `companion`,
  // `user-presence`, or a web device's `none`. Null from a gateway that sends none.
  roster_guard: string | null;
  // `pending`, `active` or `revoked`.
  state: string;
  // `terminal` and `device`, whichever approvals are still missing; [] once active.
  awaiting: string[];
  paired_at: string | null;
  revoked_at: string | null;
  // `terminal`, or `device:<id>`.
  approved_by: string | null;
  // SHA-256 of the signing key's 65 bytes, in hex; "" while the gateway has none to name.
  sig_key_sha256: string;
  // SHA-256 of the roster key's 65 bytes, in hex. Null for a device that has
  // no roster key, as no web device has (the design's 5.6, row 9).
  roster_key_sha256: string | null;
  // What the device last reported, as it came: `{"commit", "profile_expires_at"}`,
  // the commit a web device's bundle id (the design's 5.6, row 10). Null when it reported nothing.
  build: JsonValue | null;
  // True while a rekey begun at hera for this device awaits the terminal's confirmation (C6.5).
  rekey_pending: boolean;
}

// The roster key's hash. A web device has no roster key, and the gateway's
// store holds an empty value in its place (the design's 5.6, row 9), so a
// missing key, a null and an empty string all read as null.
function rosterKey(raw: JsonObject, at: string): string | null {
  const hash = strOrNull(raw, "roster_key_sha256", at);
  return hash === "" ? null : hash;
}

// The device that `raw` spells, `path` being the place of `raw` in its
// document. `rekey_pending` reads false from a gateway that does not send it.
export function decodeDevice(raw: JsonValue, path: string = ""): Device {
  const device = asObject(raw, path);
  return {
    device_id: str(device, "device_id", path),
    name: str(device, "name", path),
    platform: str(device, "platform", path),
    key_storage: str(device, "key_storage", path),
    roster_guard: strOrNull(device, "roster_guard", path),
    state: str(device, "state", path),
    awaiting: strArr(device, "awaiting", path),
    paired_at: timeOrNull(device, "paired_at", path),
    revoked_at: timeOrNull(device, "revoked_at", path),
    approved_by: strOrNull(device, "approved_by", path),
    sig_key_sha256: str(device, "sig_key_sha256", path),
    roster_key_sha256: rosterKey(device, path),
    build: json(device, "build", path),
    rekey_pending: json(device, "rekey_pending", path) === null ? false : bool(device, "rekey_pending", path),
  };
}
