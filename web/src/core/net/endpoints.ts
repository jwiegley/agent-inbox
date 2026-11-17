// The calls of C3.1 that the foundation makes, one constructor for each: what
// goes to hera, which key id signs it, whether the journal records an id of
// its own first, and how its answer is read. The calls of the later plans join
// this file with those plans. Ids go into a path as they are: every id
// alphabet of C0.5 is legal in a path segment, and the client proves each
// target before it sends it (client.ts).
import type { QueryItem } from "../crypto/query";
import type { JsonValue } from "../wire/json";
import { decodeOpenItems, decodePairAccepted } from "../wire/responses";
import type { OpenItemsResponse, PairAccepted } from "../wire/responses";
import { decodeSyncResponse } from "../wire/sync";
import type { SyncResponse } from "../wire/sync";

// The key id a call signs under (C4.4). A web device has one key, so this
// names no key, only the id: `sig` is <device>.sig, every call but a pairing;
// `pairing` is pair:<the key's point>, which hera verifies before the device
// has an id.
export type SignWith = "sig" | "pairing";

// One call of C3: `R` is what its answer reads as.
export interface Endpoint<R> {
  method: "GET" | "POST" | "PUT" | "DELETE";
  // The path as sent and signed.
  path: string;
  // The query's items in order, which encodeQuery turns into the query that is sent and signed.
  query: readonly QueryItem[];
  // The body, sent as its canonical JSON (C5.2); null for a call that sends none.
  body: JsonValue | null;
  signWith: SignWith;
  // The id of its own under which the device signs this call, and what it
  // names (C0.5). The client records it in the journal before it signs, so
  // that the audit never shows one of the device's own answers as a
  // stranger's (the design, 5.5).
  journal: { id: string; kind: "answer" | "message" } | null;
  // Reads the answer's document; it is given null for an empty 2xx body. It
  // throws a DecodeError for a document that is not the call's answer.
  decode: (body: JsonValue | null) => R;
  // True for an answer that is read part by part, a page or a list: its
  // decoder checks each value where it takes it, so a value the wire does not
  // carry costs the part it sits in and never the answer (wire/json.ts). Left
  // out, the answer is one object of the client's own reading, and its whole
  // document is checked before the decoder sees it.
  byParts?: true;
}

// The most events one sync page carries, and the default the gateway applies (C2.4).
export const PAGE_LIMIT = 500;

// `GET /v1/sync` (C2.4): the events after the cursor `after`, at most `limit`,
// and the audit records after `auditAfter`. `build` is the bundle id, 64 hex
// (the design, 5.6 row 10); a web device has no profile, so no
// `profile_expires` goes.
export function sync(q: { after: number; auditAfter: number; build: string; limit?: number }): Endpoint<SyncResponse> {
  return {
    method: "GET",
    path: "/v1/sync",
    query: [["after", String(q.after)], ["limit", String(q.limit ?? PAGE_LIMIT)], ["audit_after", String(q.auditAfter)], ["build", q.build]],
    body: null,
    signWith: "sig",
    journal: null,
    decode: (answer) => decodeSyncResponse(answer),
    byParts: true,
  };
}

// `GET /v1/stream?after=` (C2.4): the live stream, which the client opens and
// does not read. The cursor travels in the query, so it is signed.
export function stream(after: number): Endpoint<null> {
  return { method: "GET", path: "/v1/stream", query: [["after", String(after)]], body: null, signWith: "sig", journal: null, decode: () => null };
}

// `GET /v1/items?state=open` (C3.2): the snapshots and the `head` to resume from after a resync (C2.5).
export function openItems(): Endpoint<OpenItemsResponse> {
  return {
    method: "GET",
    path: "/v1/items",
    query: [["state", "open"]],
    body: null,
    signWith: "sig",
    journal: null,
    decode: (answer) => decodeOpenItems(answer),
    byParts: true,
  };
}

// `POST /v1/pair` (C6.2; the design, 5.2 and 5.6 row 8), in the web body's
// form, every key present (C0.2). `code` is the one-time code of the pairing
// link, `sigKey` the new key's point in base64url, `origin` the page's own
// origin, which joins the comparison code, and `bundle` the bundle id. A web
// device declares its key as WebCrypto's and has no roster key, so no guard of
// one; its name is the terminal's to give. The design names no model and no
// system for a browser, and a web device has no rekey.
export function pair(body: { code: string; sigKey: string; origin: string; bundle: string }): Endpoint<PairAccepted> {
  return {
    method: "POST",
    path: "/v1/pair",
    query: [],
    body: {
      code: body.code,
      name: null,
      platform: "web",
      model: null,
      os: null,
      key_storage: "webcrypto",
      roster_guard: "none",
      sig_key: body.sigKey,
      roster_key: null,
      build: { commit: body.bundle, profile_expires_at: null },
      rekey: null,
      origin: body.origin,
    },
    signWith: "pairing",
    journal: null,
    decode: (answer) => decodePairAccepted(answer),
  };
}
