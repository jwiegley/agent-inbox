// What John sets in the page (the design, 7.3 and section 8; the look's
// addendum, 2.2 and section 8): the hold, the full swipe with the trip that
// turned it off, whether the hold is doubled, the theme, his own quick
// replies, his own question for the Why link of the fleet's summary, and
// whether this browser raises a notification for a new row of the Inbox
// while the page is open (J224). It
// is one record, under the key `settings` of the store `settings`, with the
// keys below. It holds nothing secret and no text of an item: the quick
// replies and that question are John's own words, the two texts of his a
// store keeps.
//
// A record kept without one of its keys, as by a build before that key was
// added, reads with that key at its default, so that John's settings survive a
// new one. A key kept with a value that cannot be read fails the read.
import { DecodeError } from "../wire/decode";
import { parseWireTime } from "../wire/time";
import { committed, requested } from "./db";

// Which scheme the page takes: the system's, or one John fixed.
export type Theme = "system" | "light" | "dark";

// The three, in the order the setting offers them.
export const THEMES: readonly Theme[] = Object.freeze(["system", "light", "dark"]);

// How many quick replies the list holds at most, and how long one is at most, in code points.
export const QUICK_REPLIES_MAX = 12;
export const QUICK_REPLY_MAX_CHARS = 40;

// How long his own question for the Why link is at most, in code points.
export const WHY_QUESTION_MAX_CHARS = 500;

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
  // The scheme John chose; `system` follows the device.
  theme: Theme;
  // John's own short replies, in his order, offered above a chat's composer:
  // at most QUICK_REPLIES_MAX of them, each one trimmed line of 1 to
  // QUICK_REPLY_MAX_CHARS code points, no two the same.
  quick_replies: string[];
  // The question the Why link of a paused or blocked session's line sends
  // (John, 2026-12-09, J200: "it should be customizable in the Settings"):
  // his own, one trimmed text of 1 to WHY_QUESTION_MAX_CHARS code points, on
  // one line or several; null while he has written none, when the build's own
  // is sent (WHY_TEXT of stream/glance.ts), whatever a later build makes of it.
  why_question: string | null;
  // `While an Inbox tab is open`, one of the three choices of Settings'
  // `Notifications` (J238, 2026-12-17; core/settings/notify.ts), which until
  // then was a checkbox of its own, `Notify here while this page is open`
  // (John, 2026-12-14, J224: "when that page is loaded and running in
  // Firefox, I will receive notifications about new inbox entries when they
  // appear"): whether a page of this browser raises a notification for each
  // new row of the Inbox while he is not looking at it (core/notifyHere.ts).
  // Off until he chooses it, in each browser by itself, and set off again
  // where he chooses `Always, by web push` or `Off`. A boolean and nothing
  // else: nothing of a notification is ever kept, and the choice of web push
  // is no key of this record, being the browser's own subscription.
  notify_here: boolean;
}

// The quick replies of the settings John has not changed: none. The list is
// frozen, as those settings are, and readSettings gives each reader a list of its own.
const NO_QUICK_REPLIES: string[] = [];
Object.freeze(NO_QUICK_REPLIES);

// The settings John has not changed: a hold of 3 s, the full swipe on
// automatic, the hold not doubled, no trip, the system's theme, no quick reply,
// no question of his own for the Why link, and no notification raised by the page.
export const DEFAULT_SETTINGS: Settings = Object.freeze({
  hold_seconds: 3,
  full_swipe: "automatic",
  double_hold: false,
  full_swipe_tripped_at: null,
  full_swipe_trip_corrected: null,
  full_swipe_trip_answers: null,
  theme: "system",
  quick_replies: NO_QUICK_REPLIES,
  why_question: null,
  notify_here: false,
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

function isTheme(value: unknown): value is Theme {
  return THEMES.some((theme) => theme === value);
}

// The four characters that end a line. A quick reply is one line, and holds none.
const LINE_BREAK = /[\n\r\u2028\u2029]/;

// Whether a trimmed text is too long for a quick reply, or is more than one line.
function tooLong(trimmed: string): boolean {
  return Array.from(trimmed).length > QUICK_REPLY_MAX_CHARS || LINE_BREAK.test(trimmed);
}

// Whether a kept value is a list of quick replies as the settings hold one:
// an array of at most QUICK_REPLIES_MAX strings, each trimmed, not empty and
// not too long, no two equal. A place of the array that holds nothing is no string.
function isQuickReplies(value: unknown): value is string[] {
  if (!Array.isArray(value) || value.length > QUICK_REPLIES_MAX) return false;
  const list: unknown[] = value;
  for (let at = 0; at < list.length; at += 1) {
    const reply = list[at];
    if (typeof reply !== "string" || reply === "" || reply !== reply.trim() || tooLong(reply)) return false;
    if (list.indexOf(reply) !== at) return false;
  }
  return true;
}

// Whether a kept value is the Why link's question as the settings hold one:
// null for none of his own, or a text that is trimmed, not empty, and of no
// more than WHY_QUESTION_MAX_CHARS code points. It may be of several lines.
function isWhyQuestion(value: unknown): value is string | null {
  if (value === null) return true;
  return typeof value === "string" && value !== "" && value === value.trim() && Array.from(value).length <= WHY_QUESTION_MAX_CHARS;
}

// Why `text` cannot join the quick replies of `list`, or null when it can. It
// is judged trimmed, as it would be added, and the first reason that holds is
// the one given: nothing left of it, more than QUICK_REPLY_MAX_CHARS code
// points or more than one line, a reply the list holds already, a list that is full.
export function quickReplyRefusal(list: readonly string[], text: string): "empty" | "tooLong" | "repeated" | "full" | null {
  const trimmed = text.trim();
  if (trimmed === "") return "empty";
  if (tooLong(trimmed)) return "tooLong";
  if (list.includes(trimmed)) return "repeated";
  if (list.length >= QUICK_REPLIES_MAX) return "full";
  return null;
}

// The settings that a kept record spells. A key that is missing, or kept with
// no value, takes its default, and so does one of the first six kept as null,
// the Why link's question, whose default is null, and the page's
// notifications, off for a record kept before J224; the theme and the quick
// replies kept as null are not read. A key kept with a
// value it cannot read throws a DecodeError, and so does anything that is no
// record. A key the settings do not have is passed over. The result is a new
// object each time, and its list of quick replies a new list.
export function readSettings(stored: unknown): Settings {
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) throw new DecodeError("typeMismatch", "");
  const kept: { [K in keyof Settings]?: unknown } = stored;
  // The value under the record's own key, with no value for a key that is missing.
  const own = (key: keyof Settings): unknown => (Object.hasOwn(kept, key) ? kept[key] : undefined);
  // That value, or the default for a key that is missing or null.
  const under = (key: keyof Settings): unknown => own(key) ?? DEFAULT_SETTINGS[key];
  // That value, or the default for a key that is missing: a null stays, and is then not read.
  const unlessMissing = (key: keyof Settings): unknown => (own(key) === undefined ? DEFAULT_SETTINGS[key] : own(key));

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
  const theme = unlessMissing("theme");
  if (!isTheme(theme)) throw unreadable("theme");
  const replies = unlessMissing("quick_replies");
  if (!isQuickReplies(replies)) throw unreadable("quick_replies");
  const why = under("why_question");
  if (!isWhyQuestion(why)) throw unreadable("why_question");
  const notify = under("notify_here");
  if (typeof notify !== "boolean") throw unreadable("notify_here");

  return {
    hold_seconds: hold,
    full_swipe: swipe,
    double_hold: double,
    full_swipe_tripped_at: trippedAt,
    full_swipe_trip_corrected: corrected,
    full_swipe_trip_answers: answers,
    theme,
    quick_replies: [...replies],
    why_question: why,
    notify_here: notify,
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
    return readSettings(kept === undefined ? {} : kept);
  }

  // Keeps the settings, in place of the ones kept before: their ten keys and
  // nothing else. Settings that could not be read back are not written, and reject.
  async write(settings: Settings): Promise<void> {
    const record = readSettings(settings);
    const tx = this.#db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(record, KEY);
    await committed(tx);
  }
}
