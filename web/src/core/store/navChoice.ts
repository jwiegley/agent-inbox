// The device's choice of the navigation at the page's side, shown or hidden
// (J102; app/navPane.ts): one record of the store `settings`, beside John's
// settings and apart from them, under a key of its own. It is kept only
// while the navigation is hidden, as `true`; shown, the key is not kept, so
// that a device that never chose holds nothing. It is the device's and no
// pairing's, and goes with the stores when a pairing ends, as the settings do.
import { committed, requested } from "./db";

const STORE = "settings";
const KEY = "nav-hidden";

// Whether the device keeps the navigation hidden: only where the key holds what keepNavHidden wrote.
export async function navHiddenKept(db: IDBDatabase): Promise<boolean> {
  const kept: unknown = await requested(db.transaction(STORE).objectStore(STORE).get(KEY));
  return kept === true;
}

// Keeps the choice, in one `readwrite` transaction, done when it has committed.
export async function keepNavHidden(db: IDBDatabase, hidden: boolean): Promise<void> {
  const tx = db.transaction(STORE, "readwrite");
  if (hidden) tx.objectStore(STORE).put(true, KEY);
  else tx.objectStore(STORE).delete(KEY);
  await committed(tx);
}
