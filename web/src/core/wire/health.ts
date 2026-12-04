// The gateway's health snapshot (C10.1): in every sync and in the stream's
// `health` frames, and the whole of the health view. Every block is optional,
// so `{}` decodes, as C2.4's example sync response sends it, and a block the
// gateway leaves out is null. The nested types follow C10.1's fields in its
// order; their timestamps and causes may be null, since the gateway sends null
// for a moment that has not happened and a fault that is not there.
import { DecodeError, asObject, bool, boolOrNull, dict, int, intOrNull, json, part, partOrNull, parts, partsOrNull, str, strArr, strOrNull,
  timeOrNull, under } from "./decode";
import type { Read } from "./decode";
import { isBundleId } from "./ids";
import type { JsonObject, JsonValue } from "./json";
import { decodeAutoApprove } from "./settings";
import type { AutoApprove } from "./settings";

export interface Health {
  at: string | null;
  gateway: GatewayInfo | null;
  scanner: ScannerInfo | null;
  hosts: HostHealth[] | null;
  // How each source reads (`ok`, `unreadable`, `locked` or `stale`), by the source's name as the gateway sends it.
  sources: { [source: string]: string } | null;
  // The sessions whose own questions hera cannot read now (C10.1
  // `unread_sessions`), after `sources`: `[]` while there is none. Null from
  // a gateway that sends no such list, and for a list that cannot be read,
  // which costs the snapshot nothing: the page only shows it.
  unread_sessions: UnreadSession[] | null;
  writes: Writes | null;
  router_copy: RouterCopy | null;
  notifier: NotifierInfo | null;
  // The calls in flight on each path (`router`, `discussion`, `conductor`).
  executors: { [path: string]: number } | null;
  builds: BuildHealth[] | null;
  reconciliation: Reconciliation | null;
  // Whether hera approves by herself a question that only asks for approval,
  // and who last said so (C10.1 `auto_approve`, C3.9, CC-120;
  // wire/settings.ts): with every sync's health, and in a `health` frame
  // whenever it changes. It stands before `web`, as C10.1 has it. Null from
  // a gateway that has no such setting.
  auto_approve: AutoApprove | null;
  // The bundle the gateway serves and the origin it serves it at; null from a
  // gateway that serves no web client (C10.1 `web`, CC-81; the design's 5.6, row 11).
  web: WebInfo | null;
  // Whether every request came with its forwarded address (C10.1 `proxy`,
  // CC-81): `ok` or `no_forwarded_address`, kept as sent; null from a gateway
  // that serves no web client.
  proxy: string | null;
}

// The gateway itself (C10.1 `gateway`).
export interface GatewayInfo {
  // `prod` or `dev`.
  env: string;
  // 40 hex; null before the gateway first read its commit, and whenever git cannot read it.
  commit: string | null;
  started_at: string | null;
}

// The scanner's last pass and the hosts it reached (C10.1 `scanner`).
export interface ScannerInfo {
  last_pass_at: string | null;
  // Null before any pass.
  last_pass_ok: boolean | null;
  // Seconds since the last pass; 300 or more makes the freshness line say so (C10.2). Null before any pass.
  silent_s: number | null;
  hosts_ok: string[];
  hosts_failed: string[];
}

// One host the scanner watches (C10.1 `hosts`).
export interface HostHealth {
  host: string;
  reachable: boolean;
  // Since when the host has been in its present state, reachable or not.
  since: string | null;
  open_items: number;
  blocking_items: number;
}

// A session whose own questions hera cannot read (C10.1 `unread_sessions`).
export interface UnreadSession {
  session_id: string;
  host: string;
  // `no_record`, `host_unread`, `unreadable` or, of a session whose record was read, `dialog_unread` (C8.23), kept as sent: a cause this build does
  // not know reads as `unreadable` where it is shown.
  cause: string;
  // Since when, a timestamp of C0.3.
  since: string | null;
}

// Whether answers can be carried out (C10.1 `writes`).
export interface Writes {
  // False while writes are paused: the freshness line says so (C10.2).
  enabled: boolean;
  // Set from hera only.
  kill_switch: boolean;
  breaker: Breaker;
  // The paths that are paused for a cause of their own.
  paused: PausedPath[];
}

// The write breaker (C10.1 `writes.breaker`).
export interface Breaker {
  tripped: boolean;
  since: string | null;
  cause: string | null;
}

// One paused write path (C10.1 `writes.paused[]`).
export interface PausedPath {
  // `router`, `discussion` or `conductor`.
  path: string;
  // Why it is paused, such as `router_drift`.
  cause: string | null;
  since: string | null;
}

// The router copy the gateway runs, against the router's repository (C10.1 `router_copy`).
export interface RouterCopy {
  // 40 hex; null before the first approval.
  commit: string | null;
  approved_at: string | null;
  commits_since: number;
  files_changed: number;
  drift: boolean;
  // Null from a gateway that does not report them.
  capabilities: RouterCapabilities | null;
}

// What the approved copy carries, by C8.9's six markers (C10.1
// `router_copy.capabilities`): each false while its marker cannot be read.
// `r8` is R8's one-time answers, `no_then_chat` the No, then chat that R8
// carries besides them, and `handover` R2's handover of what the chat showed
// (C8.4). A capability the snapshot does not name reads false, which fails closed.
export interface RouterCapabilities {
  r1: boolean;
  r2: boolean;
  r6: boolean;
  r8: boolean;
  no_then_chat: boolean;
  handover: boolean;
}

// The notifier (C10.1 `notifier`). Its `state` and `since` are Home
// Assistant's own, whatever web push does.
export interface NotifierInfo {
  // `off`, `ok` or `down`.
  state: string;
  since: string | null;
  sent_today: number;
  limit: number;
  // `normal`, `summaries` or `health_only`.
  mode: string;
  // The roster name of the device that `ha_iphone` names, as served; null
  // while that path is off or the device is not active, from a gateway that
  // does not send the key, and for a value that is no string.
  device: string | null;
  // Web push as a carrier of its own; null from a gateway that does not send
  // the key, and for a value that is no object of this shape.
  push: PushCarrier | null;
}

// Web push as the notifier's second carrier (C10.1 `notifier.push`; C7.10).
export interface PushCarrier {
  // `off`, `ok` or `down`, kept as sent.
  state: string;
  // How many devices hold a push subscription that has not expired.
  devices: number;
}

// The build one device runs and how its last refresh went (C10.1 `builds[]`).
export interface BuildHealth {
  device_id: string;
  name: string;
  // Null for a device that has reported no build.
  commit: string | null;
  profile_expires_at: string | null;
  // Whether the commit is one the audit chain approved (C9.4).
  approved: boolean;
  // Null for a device the refresh script has not touched yet.
  last_refresh: LastRefresh | null;
}

// How a device's last refresh ended (C10.1 `builds[].last_refresh`).
export interface LastRefresh {
  at: string | null;
  // `ok`, `partial` or `failed`.
  status: string;
  // One of C9.3's causes when the refresh did not end well.
  cause: string | null;
}

// The day's check of Discord pages against the inbox's items (C10.1 `reconciliation`), for the history's footer.
export interface Reconciliation {
  // The local day, `2026-11-07`.
  date: string;
  discord_pages: number;
  app_items: number;
  missing: number;
  app_only: number;
  missed_menus: number;
}

// The web client as the gateway serves it (C10.1 `web`, CC-81; the design's 5.6, row 11).
export interface WebInfo {
  // The bundle id, 64 lowercase hex (the design's 9.3): the page learns of an
  // update when it differs from its own. Null where the gateway has no bundle
  // or the bundle no id, as in development while build.json is absent or out
  // of its form; a null says nothing of an update.
  bundle: string | null;
  origin: string;
}

const decodeGateway: Read<GatewayInfo> = (raw, at) => ({
  env: str(raw, "env", at),
  commit: strOrNull(raw, "commit", at),
  started_at: timeOrNull(raw, "started_at", at),
});

const decodeScanner: Read<ScannerInfo> = (raw, at) => ({
  last_pass_at: timeOrNull(raw, "last_pass_at", at),
  last_pass_ok: boolOrNull(raw, "last_pass_ok", at),
  silent_s: intOrNull(raw, "silent_s", at),
  hosts_ok: strArr(raw, "hosts_ok", at),
  hosts_failed: strArr(raw, "hosts_failed", at),
});

const decodeHost: Read<HostHealth> = (raw, at) => ({
  host: str(raw, "host", at),
  reachable: bool(raw, "reachable", at),
  since: timeOrNull(raw, "since", at),
  open_items: int(raw, "open_items", at),
  blocking_items: int(raw, "blocking_items", at),
});

const decodeBreaker: Read<Breaker> = (raw, at) => ({
  tripped: bool(raw, "tripped", at),
  since: timeOrNull(raw, "since", at),
  cause: strOrNull(raw, "cause", at),
});

const decodePausedPath: Read<PausedPath> = (raw, at) => ({
  path: str(raw, "path", at),
  cause: strOrNull(raw, "cause", at),
  since: timeOrNull(raw, "since", at),
});

const decodeWrites: Read<Writes> = (raw, at) => ({
  enabled: bool(raw, "enabled", at),
  kill_switch: bool(raw, "kill_switch", at),
  breaker: part(raw, "breaker", at, decodeBreaker),
  paused: parts(raw, "paused", at, decodePausedPath),
});

// One capability: false for a key the snapshot leaves out or holds as null.
function capability(raw: JsonObject, key: string, at: string): boolean {
  return json(raw, key, at) === null ? false : bool(raw, key, at);
}

const decodeCapabilities: Read<RouterCapabilities> = (raw, at) => ({
  r1: capability(raw, "r1", at),
  r2: capability(raw, "r2", at),
  r6: capability(raw, "r6", at),
  r8: capability(raw, "r8", at),
  no_then_chat: capability(raw, "no_then_chat", at),
  handover: capability(raw, "handover", at),
});

const decodeRouterCopy: Read<RouterCopy> = (raw, at) => ({
  commit: strOrNull(raw, "commit", at),
  approved_at: timeOrNull(raw, "approved_at", at),
  commits_since: int(raw, "commits_since", at),
  files_changed: int(raw, "files_changed", at),
  drift: bool(raw, "drift", at),
  capabilities: partOrNull(raw, "capabilities", at, decodeCapabilities),
});

const decodePushCarrier: Read<PushCarrier> = (raw, at) => ({
  state: str(raw, "state", at),
  devices: int(raw, "devices", at),
});

// What `read` gives, or null where the value it reads is out of its form.
// For the two keys of the notifier that a gateway may not send yet, and that
// the page only shows: one that cannot be read costs the snapshot nothing.
function orNull<T>(read: () => T | null): T | null {
  try {
    return read();
  } catch (error) {
    if (error instanceof DecodeError) return null;
    throw error;
  }
}

const decodeNotifier: Read<NotifierInfo> = (raw, at) => ({
  state: str(raw, "state", at),
  since: timeOrNull(raw, "since", at),
  sent_today: int(raw, "sent_today", at),
  limit: int(raw, "limit", at),
  mode: str(raw, "mode", at),
  device: orNull(() => strOrNull(raw, "device", at)),
  push: orNull(() => partOrNull(raw, "push", at, decodePushCarrier)),
});

const decodeUnreadSession: Read<UnreadSession> = (raw, at) => ({
  session_id: str(raw, "session_id", at),
  host: str(raw, "host", at),
  cause: str(raw, "cause", at),
  since: timeOrNull(raw, "since", at),
});

const decodeLastRefresh: Read<LastRefresh> = (raw, at) => ({
  at: timeOrNull(raw, "at", at),
  status: str(raw, "status", at),
  cause: strOrNull(raw, "cause", at),
});

const decodeBuild: Read<BuildHealth> = (raw, at) => ({
  device_id: str(raw, "device_id", at),
  name: str(raw, "name", at),
  commit: strOrNull(raw, "commit", at),
  profile_expires_at: timeOrNull(raw, "profile_expires_at", at),
  approved: bool(raw, "approved", at),
  last_refresh: partOrNull(raw, "last_refresh", at, decodeLastRefresh),
});

const decodeReconciliation: Read<Reconciliation> = (raw, at) => ({
  date: str(raw, "date", at),
  discord_pages: int(raw, "discord_pages", at),
  app_items: int(raw, "app_items", at),
  missing: int(raw, "missing", at),
  app_only: int(raw, "app_only", at),
  missed_menus: int(raw, "missed_menus", at),
});

// The bundle's id, which is one when it is there: another text would read as an update that is none.
function bundleOrNull(raw: JsonObject, at: string): string | null {
  const bundle = strOrNull(raw, "bundle", at);
  if (bundle !== null && !isBundleId(bundle)) throw new DecodeError("dataCorrupted", under(at, "bundle"));
  return bundle;
}

const decodeWeb: Read<WebInfo> = (raw, at) => ({
  bundle: bundleOrNull(raw, at),
  origin: str(raw, "origin", at),
});

// The snapshot that `raw` spells, `path` being the place of `raw` in its
// document. A block that is there must be whole: one that cannot be read
// throws, which costs a sync page its health alone (sync.ts) and a stream's
// `health` frame only itself.
export function decodeHealth(raw: JsonValue, path: string = ""): Health {
  const health = asObject(raw, path);
  return {
    at: timeOrNull(health, "at", path),
    gateway: partOrNull(health, "gateway", path, decodeGateway),
    scanner: partOrNull(health, "scanner", path, decodeScanner),
    hosts: partsOrNull(health, "hosts", path, decodeHost),
    sources: partOrNull(health, "sources", path, (sources, at) => dict(sources, at, str)),
    unread_sessions: orNull(() => partsOrNull(health, "unread_sessions", path, decodeUnreadSession)),
    writes: partOrNull(health, "writes", path, decodeWrites),
    router_copy: partOrNull(health, "router_copy", path, decodeRouterCopy),
    notifier: partOrNull(health, "notifier", path, decodeNotifier),
    executors: partOrNull(health, "executors", path, (executors, at) => dict(executors, at, int)),
    builds: partsOrNull(health, "builds", path, decodeBuild),
    reconciliation: partOrNull(health, "reconciliation", path, decodeReconciliation),
    auto_approve: partOrNull(health, "auto_approve", path, decodeAutoApprove),
    web: partOrNull(health, "web", path, decodeWeb),
    proxy: strOrNull(health, "proxy", path),
  };
}
