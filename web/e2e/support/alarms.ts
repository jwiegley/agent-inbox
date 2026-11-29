// What the `page` fixture does to the device's alarms on the worker's profile
// before a test's page runs the client (e2e/fixtures.ts, `quiet`): the alarm
// of a new device that stands there is acknowledged, and no other alarm is
// touched.
//
// The reason is the device alarm alone. A test that pairs a second profile
// leaves a device that reads active until the test's end revokes it, and the
// worker's profile, which did not acknowledge it, raises its alarm (the
// design, 5.5): that alarm would stand in the freshness line of every later
// test's page. An alarm of any other kind, a chain that broke or was rewound
// or an answer the device did not sign, is no test's leftover: a spec that
// raises one raises it on a device of its own, or clears it itself through
// the page's own Acknowledge (a rewound chain's takes none, and ends only
// with its pairing: John's J51), and one that a fault raised is for the
// next test to see.
//
// Plain code, with no import and no name of this file's own inside the
// function, which a page runs from its text (`page.evaluate`); so that a
// unit test holds it too, against the product's own store
// (test/policy/alarms.test.ts).

// The database and its store of the device's alarms, the keys of that store
// that the function reads, and the kind of the one alarm it acknowledges
// (src/core/store/db.ts, src/core/security/state.ts and alarms.ts).
export const ALARM_STORE = { database: "inbox", store: "audit", alarm: "alarm:", acknowledged: "acknowledged", kind: "newDevice" } as const;

// In the page, at a path of the origin that runs nothing of the client:
// every alarm of the store `audit` that stands and whose kind is `kind`, a
// new device's, is acknowledged at `at`, and its device joins the list of
// the devices that this browser has acknowledged, all in one transaction,
// as the page's own Acknowledge writes them (`acknowledge` of
// src/core/security/state.ts). An alarm is told by its kind, never by its
// id. A standing alarm of any other kind is left exactly as it is, with
// whatever its own acknowledgement would change, and the checkpoint is not
// touched: a rewound chain's alarm takes no acknowledgement at all, the
// page's or this one. It resolves with how many alarms it acknowledged. A
// profile that keeps no database, or whose database has no such store, is
// left as it is: none is made here.
export async function acknowledgeNewDevices(names: { database: string; store: string; alarm: string; acknowledged: string; kind: string; at: string }): Promise<number> {
  if (!(await indexedDB.databases()).some((one) => one.name === names.database)) return 0;
  const db = await new Promise<IDBDatabase>((opened, failed) => {
    const request = indexedDB.open(names.database);
    request.addEventListener("success", () => { opened(request.result); });
    request.addEventListener("error", () => { failed(request.error ?? new Error("the database could not be opened")); });
  });
  try {
    if (!db.objectStoreNames.contains(names.store)) return 0;
    const tx = db.transaction(names.store, "readwrite"), store = tx.objectStore(names.store);
    const done = new Promise<void>((committed, failed) => {
      tx.addEventListener("complete", () => { committed(); });
      tx.addEventListener("abort", () => { failed(tx.error ?? new Error("the alarms could not be written")); });
    });
    let stood = 0;
    const keys = store.getAllKeys(), values = store.getAll();
    values.addEventListener("success", () => {
      const records: readonly unknown[] = values.result;
      const kept = new Map(keys.result.map((key, at) => [key, records[at]]));
      const listed: unknown = kept.get(names.acknowledged);
      const devices = new Set<unknown>(Array.isArray(listed) ? listed : []);
      for (const [key, record] of kept) {
        if (typeof key !== "string" || !key.startsWith(names.alarm) || typeof record !== "object" || record === null) continue;
        if (Reflect.get(record, "kind") !== names.kind || Reflect.get(record, "acknowledged_at") !== null) continue;
        store.put({ ...record, acknowledged_at: names.at }, key);
        stood += 1;
        const device: unknown = Reflect.get(record, "device_id");
        if (typeof device === "string") devices.add(device);
      }
      if (stood > 0 && devices.size > 0) store.put([...devices], names.acknowledged);
    });
    await done;
    return stood;
  } finally {
    db.close();
  }
}
