// What core needs of the browser beyond its database, its network and its
// clock, each taken as an argument: core names nothing of the DOM (the
// design, 7.1), so the page hands it a port, and a test hands it its own
// (test/support/locks.ts). The browser's side is src/ports.ts.

export interface LockPort {                                     // the Web Locks API, as much as 7.8 uses
  request<T>(name: string, options: { mode: "exclusive" | "shared"; ifAvailable?: boolean }, held: (granted: boolean) => Promise<T>): Promise<T>;
}                                                               // with ifAvailable, held(false) is called when the lock is not free; without it, the request waits

// One pairing at a time for the browser: a pairing flow holds this lock,
// exclusively, from its tap until its commit, its failure or its lapse
// (app/pairingFlow.ts).
export const LOCK_PAIRING = "pairing";
