// A time's exact form (the look-and-feel addendum, 5): the full local date
// and time with the weekday, as `Saturday 7 November 2026, 14:20:05`, which
// a time element carries as its title so that a pointer can ask when exactly.
// It is a formatted date, not a line of lines.ts and not a session's text.
// The clock times `hm` and `hms` are lines.ts's, and the ages and the day
// dividers are their screens' own: this module adds the one form they lack.

// The parts are asked of the engine in English, as `hm` and `hms` are, with a
// 24-hour clock that reads midnight as 00.
const PARTS: Intl.DateTimeFormatOptions = {
  weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
};

// The exact form of `millis`, a moment as time.ts has it, in `timeZone`: the
// weekday, the day, the month and the year, a comma, then HH:MM:SS. The
// parts are taken from formatToParts and put in this order here, whatever
// the engine's own pattern and whatever the browser's locale, so that every
// engine reads the same. The fraction of a second is dropped. A number that
// is no moment, and a name that is no zone, throw the engine's RangeError.
export function exactTitle(millis: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", { ...PARTS, timeZone }).formatToParts(millis);
  const part = (type: Intl.DateTimeFormatPartTypes): string => parts.find((one) => one.type === type)?.value ?? "";
  return part("weekday") + " " + part("day") + " " + part("month") + " " + part("year") + ", " + part("hour") + ":" + part("minute") + ":" + part("second");
}
