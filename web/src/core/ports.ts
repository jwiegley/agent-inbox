// What core needs of the browser beyond its database, its network and its
// clock, each taken as an argument: core names nothing of the DOM (the
// design, 7.1), so the page hands it a port, and a test hands it its own
// (test/support/locks.ts). The browser's side is src/ports.ts.
import type { JsonValue } from "./wire/json";

// The Web Locks API, as much as 7.8 uses. With ifAvailable, held(false) is
// called when the lock is not free; without it, the request waits.
//
// When a request settles is part of the port, and the pane's lease rests on
// it (side/paneLease.ts): the promise `request` returns settles only once
// the lock it was granted is free again, which is after the promise that
// `held` returned has settled, never with it or before it. So whoever waits
// for a request of its own to settle, and then asks with ifAvailable, is
// never refused by the hold it has just let go. A request that was granted
// nothing, `held(false)`, settles once what `held` returned has. It settles
// as `held`'s promise did: with its value, or rejected with what it threw.
export interface LockPort {
  request<T>(name: string, options: { mode: "exclusive" | "shared"; ifAvailable?: boolean }, held: (granted: boolean) => Promise<T>): Promise<T>;
}
export interface ChannelPort { post(message: JsonValue): void; subscribe(listener: (message: JsonValue) => void): () => void }   // BroadcastChannel "inbox": a tab does not hear itself

// One pairing at a time for the browser: a pairing flow holds this lock,
// exclusively, from its tap until its commit, its failure or its lapse
// (app/pairingFlow.ts).
export const LOCK_PAIRING = "pairing";
// One tab sends an entry of the outbox: the flush runs under this lock,
// exclusively (the design, 7.5, 7.8).
export const LOCK_OUTBOX = "outbox";
// The device is in front while any tab is visible: each visible tab holds
// this lock in shared mode, and a tab that hides asks for it exclusively to
// learn whether it was the last (7.8; net/presence.ts).
export const LOCK_FRONT = "front";
// He is looking at a page of the Inbox: each page whose document is visible
// and has the focus holds this lock in shared mode, and a page about to
// raise a notification of its own asks for it exclusively, without waiting,
// to learn whether he looks at none (core/notifyHere.ts; J224).
export const LOCK_LOOKING = "looking";
// One view of the device reads a pane: the view that polls holds this lock,
// exclusively, for as long as it does (7.8).
export const LOCK_PANE = "pane";
// The one channel between the tabs of the browser (7.8).
export const CHANNEL_NAME = "inbox";
