// A timestamp as the gateway writes it: UTC, exactly three fractional digits
// and Z, as in 2026-11-07T22:20:05.123Z (C0.3). In the client a moment is a
// whole number of milliseconds since the epoch, and the wire's form is its string.

// The first and the last moment the form can spell: the years 0000 and 9999.
const FIRST = -62167219200000;
const LAST = 253402300799999;

// The value of the text from `from` to `to` when every character there is an ASCII digit, else null.
function digits(text: string, from: number, to: number): number | null {
  let value = 0;
  for (let i = from; i < to; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x30 || code > 0x39) return null;
    value = value * 10 + (code - 0x30);
  }
  return value;
}

// The milliseconds since the epoch that `text` names; null unless it is
// exactly YYYY-MM-DDTHH:MM:SS.mmmZ in ASCII digits and names a moment that
// exists. 2026-02-30T00:00:00.000Z has the form and is still no time, so it
// is refused and not rolled over into March.
export function parseWireTime(text: string): number | null {
  if (text.length !== 24 || text[4] !== "-" || text[7] !== "-" || text[10] !== "T" || text[13] !== ":" || text[16] !== ":"
    || text[19] !== "." || text[23] !== "Z") return null;
  const year = digits(text, 0, 4), month = digits(text, 5, 7), day = digits(text, 8, 10);
  const hour = digits(text, 11, 13), minute = digits(text, 14, 16), second = digits(text, 17, 19), fraction = digits(text, 20, 23);
  if (year === null || month === null || day === null || hour === null || minute === null || second === null || fraction === null) return null;

  // By the setters and not by Date.UTC, which reads a year from 0 to 99 as one of the 1900s.
  const moment = new Date(0);
  moment.setUTCFullYear(year, month - 1, day);
  moment.setUTCHours(hour, minute, second, fraction);
  // A Date rolls an impossible field over (the 30th of February becomes the
  // 2nd of March), so the fields are read back: the moment must spell the text.
  return moment.toISOString() === text ? moment.getTime() : null;
}

// The wire's form of a moment. A number that is not whole, or a moment
// outside the years 0000 to 9999, has no such form and throws a RangeError.
export function formatWireTime(millis: number): string {
  if (!Number.isInteger(millis) || millis < FIRST || millis > LAST) throw new RangeError("not a moment the wire's form can spell");
  return new Date(millis).toISOString();
}
