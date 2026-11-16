// What John sets in the page (the design, 7.3 and section 8): the hold, the
// full swipe with the trip that turned it off, and whether the hold is
// doubled. It is one record, under the key `settings` of the store `settings`,
// with the keys below. It holds nothing secret and no text of an item.
//
// A record kept without one of its keys, as by a build before that key was
// added, reads with that key at its default, so that John's settings survive a
// new one. A key kept with a value that cannot be read fails the read.
import { DecodeError } from "../wire/decode";
import { parseWireTime } from "../wire/time";
import { committed, requested } from "./db";

export interface Settings {
  // How long hera holds each write before it takes effect, in seconds.
  hold_seconds: number;
  // Whether a full swipe from the list answers. `automatic` offers it until
  // the time log shows too many full-swipe answers corrected, and from then on
  // it stays off until John changes the setting.
  full_swipe: "on" | "off" | "automatic";
  // `Double the hold` (E17): the page cannot ask whether a screen reader runs, so John says.
  double_hold: boolean;
  // When `automatic` first turned the full swipe off, as a timestamp of the wire's form; null while it has not.
  full_swipe_tripped_at: string | null;
  // The full-swipe answers John had corrected, and all of them, in the records
  // the verdict that tripped read; null while no trip stands, and for a trip kept without them.
  full_swipe_trip_corrected: number | null;
  full_swipe_trip_answers: number | null;
}

// The settings John has not changed: a hold of 3 s, the full swipe on automatic, the hold not doubled, and no trip.
export const DEFAULT_SETTINGS: Settings = Object.freeze({
  hold_seconds: 3,
  full_swipe: "automatic",
  double_hold: false,
  full_swipe_tripped_at: null,
  full_swipe_trip_corrected: null,
  full_swipe_trip_answers: null,
});

// The store, and its one record's key.
const STORE = "settings";
const KEY = "settings";

// The error of a key kept with a value that cannot be read. It names the key and never the value.
function unreadable(key: keyof Settings): DecodeError {
  return new DecodeError("dataCorrupted", key);
}

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

// The settings that a kept record spells. A key that is missing, or kept as
// null or with no value, takes its default; a key kept with a value it cannot
// read throws a DecodeError, and so does anything that is no record. A key the
// settings do not have is passed over. The result is a new object each time.
export function readSettings(stored: unknown): Settings {
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) throw new DecodeError("typeMismatch", "");
  const kept: { [K in keyof Settings]?: unknown } = stored;
  // The value under the record's own key, or the default for a key that is missing or null.
  const under = (key: keyof Settings): unknown => (Object.hasOwn(kept, key) ? kept[key] : null) ?? DEFAULT_SETTINGS[key];

  const hold = under("hold_seconds");
  if (!isInteger(hold)) throw unreadable("hold_seconds");
  const swipe = under("full_swipe");
  if (swipe !== "on" && swipe !== "off" && swipe !== "automatic") throw unreadable("full_swipe");
  const double = under("double_hold");
  if (typeof double !== "boolean") throw unreadable("double_hold");
  const trippedAt = under("full_swipe_tripped_at");
  if (trippedAt !== null && (typeof trippedAt !== "string" || parseWireTime(trippedAt) === null)) throw unreadable("full_swipe_tripped_at");
  const corrected = under("full_swipe_trip_corrected");
  if (corrected !== null && !isInteger(corrected)) throw unreadable("full_swipe_trip_corrected");
  const answers = under("full_swipe_trip_answers");
  if (answers !== null && !isInteger(answers)) throw unreadable("full_swipe_trip_answers");

  return {
    hold_seconds: hold,
    full_swipe: swipe,
    double_hold: double,
    full_swipe_tripped_at: trippedAt,
    full_swipe_trip_corrected: corrected,
    full_swipe_trip_answers: answers,
  };
}

// The one record of the store `settings`.
export class SettingsStore {
  readonly #db: IDBDatabase;

  constructor(db: IDBDatabase) {
    this.#db = db;
  }

  // The settings kept, or the ones John has not changed when none are. It rejects for a record that cannot be read.
  async read(): Promise<Settings> {
    const kept: unknown = await requested(this.#db.transaction(STORE).objectStore(STORE).get(KEY));
    return kept === undefined ? { ...DEFAULT_SETTINGS } : readSettings(kept);
  }

  // Keeps the settings, in place of the ones kept before: their six keys and
  // nothing else. Settings that could not be read back are not written, and reject.
  async write(settings: Settings): Promise<void> {
    const record = readSettings(settings);
    const tx = this.#db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(record, KEY);
    await committed(tx);
  }
}
