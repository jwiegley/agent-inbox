// The browser's side of core's ports (core/ports.ts): what core takes as an
// argument because it names nothing of the DOM (the design, 7.1). main.tsx
// hands these to the app.
import type { LockPort } from "./core/ports";

// The Web Locks of the page's origin, which every tab and window of the
// browser shares (the design, 7.8), as a LockPort. A lock that is not free,
// which the browser hands its callback as null, is `held(false)`. The
// request settles as the browser's does: once the callback's promise has
// settled and the lock is let go.
//
// Where the browser has no Web Locks, every request is granted at once: each
// tab is then on its own, as it was before the locks. Every browser the
// design supports has them (7.8 takes them as a browser fact), so this is a
// known limit and no mode of the page: two tabs that both tap there replace
// each other's pending key, and the commit promotes only the key of the
// device hera answered (store/db.ts), so one attempt ends unpaired and no
// wrong key is kept.
export function browserLocks(manager: Pick<LockManager, "request"> | undefined = navigator.locks): LockPort {
  if (manager === undefined) return { request: (_name, _options, held) => held(true) };
  return {
    request: async <T>(name: string, options: { mode: "exclusive" | "shared"; ifAvailable?: boolean }, held: (granted: boolean) => Promise<T>): Promise<T> => {
      // What the callback gave, kept as it is: the browser's own promise would give it back as another type.
      const kept: { result: Promise<T> | null } = { result: null };
      await manager.request(name, options, (lock) => {
        const result = held(lock !== null);
        kept.result = result;
        // The lock is let go when the callback's promise settles, either way.
        return result.then(() => undefined, () => undefined);
      });
      if (kept.result === null) throw new Error("the browser's locks never called back");
      return kept.result;
    },
  };
}
