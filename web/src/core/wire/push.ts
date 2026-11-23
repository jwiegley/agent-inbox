// The answer of web push's read and of its registration (C7.10; the design,
// 10.2): the key a browser subscribes under, and what hera holds of this
// device's own subscription.
//
// The key is what the page hands the browser's `subscribe`, and what it
// compares with the key a subscription was made under, so it is held to its
// form here: one out of it is no answer of the call. A subscription's hash
// is held to its form too, since the page compares it with the hash of the
// browser's own endpoint. `state` is kept as sent, as every enumerated value
// is, and so is `host`, which is shown as it stands. The endpoint itself is
// never served: it is a bearer address, and hera says of it only its host
// and its SHA-256.
import { DecodeError, asObject, hex64, partOrNull, str, time, timeOrNull, under } from "./decode";
import type { JsonObject, JsonValue } from "./json";

// The device's own subscription as hera holds it (C7.10 `subscription`).
export interface PushSubscriptionState {
  // The endpoint's host, as served.
  host: string;
  // The SHA-256 of the UTF-8 of the whole endpoint, 64 lowercase hex digits.
  endpoint_sha256: string;
  // When it was made, a timestamp of C0.3.
  created_at: string;
  // When its push service last accepted a message for it; null until one is.
  last_ok_at: string | null;
  // `ok`, `failing` while the device's outage is open, or `expired` once its push service has said it is gone; kept as sent.
  state: string;
}

// `GET /v1/push`, and the 200 of `PUT /v1/push/subscription` (C7.10).
export interface PushState {
  // The VAPID key's public point, its 65 bytes in 87 characters of base64url: the key a browser subscribes under.
  vapid_public_key: string;
  // Null while the device has none.
  subscription: PushSubscriptionState | null;
}

// 87 characters of base64url without padding (C7.10).
const KEY = /^[A-Za-z0-9_-]{87}$/;

function decodeSubscription(raw: JsonObject, at: string): PushSubscriptionState {
  return {
    host: str(raw, "host", at),
    endpoint_sha256: hex64(raw, "endpoint_sha256", at),
    created_at: time(raw, "created_at", at),
    last_ok_at: timeOrNull(raw, "last_ok_at", at),
    state: str(raw, "state", at),
  };
}

// The state that `raw` spells. A key out of its form is dataCorrupted at its place.
export function decodePushState(raw: JsonValue): PushState {
  const answer = asObject(raw, "");
  const key = str(answer, "vapid_public_key", "");
  if (!KEY.test(key)) throw new DecodeError("dataCorrupted", under("", "vapid_public_key"));
  return { vapid_public_key: key, subscription: partOrNull(answer, "subscription", "", decodeSubscription) };
}
