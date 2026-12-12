// The database's stores for the tests: every one of them emptied at once, as
// no call of the page empties them. A pairing's commit and a revocation each
// empty what is theirs in a transaction of their own (src/core/store/db.ts).
import { STORES, committed } from "../../src/core/store/db";

// Empties every store, `key` included, in one transaction, whoever's the keys are.
export async function wipeAll(db: IDBDatabase): Promise<void> {
  const tx = db.transaction([...STORES], "readwrite");
  for (const name of STORES) tx.objectStore(name).clear();
  await committed(tx);
}
