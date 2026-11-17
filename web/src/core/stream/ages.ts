// How long ago a moment was, in the spellings the app uses: the row's (S5.2),
// the item screen's status line (S6.2), a screen reader's, and the one the
// dashboard writes inside `... ago` (C11.10). Ages.swift, carried.
//
// Each reads a span in whole units rounded down: minutes below an hour, hours
// below a day, days beyond. A span is given as two moments, each a number of
// milliseconds as time.ts has it, or as a number of seconds for a caller that
// counts it itself, as the dashboard does from its snapshot's own time. A
// `since` after `now`, as when the device's clock runs behind hera's, counts
// as no time, and so does a negative number of seconds, so an age is never
// negative.

// The age in the largest unit that holds at least one, and how many of it.
type Span = { unit: "underAMinute" } | { unit: "minutes" | "hours" | "days"; n: number };

// The whole seconds from `sinceMs` to `nowMs`, and none when `sinceMs` is the later.
function secondsBetween(sinceMs: number, nowMs: number): number {
  return Math.max(0, Math.floor((nowMs - sinceMs) / 1000));
}

function span(seconds: number): Span {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  if (minutes === 0) return { unit: "underAMinute" };
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return { unit: "minutes", n: minutes };
  const days = Math.floor(hours / 24);
  return days === 0 ? { unit: "hours", n: hours } : { unit: "days", n: days };
}

// The row's age (S5.2): `now` below a minute, else `11m`, `3h` or `2d`.
export function ageShort(sinceMs: number, nowMs: number): string {
  return ageShortSeconds(secondsBetween(sinceMs, nowMs));
}

// The row's age from a number of seconds (C11.10): `now` below 60, else `11m`, `3h` or `2d`.
export function ageShortSeconds(seconds: number): string {
  const age = span(seconds);
  switch (age.unit) {
    case "underAMinute": return "now";
    case "minutes": return age.n + "m";
    case "hours": return age.n + "h";
    case "days": return age.n + "d";
  }
}

// The age the dashboard writes inside `... ago`, as in `last scan 40 s ago`
// (C11.10): `40 s` below 60, where `now ago` would not read, else as
// ageShortSeconds. The seconds are whole, rounded down.
export function ageWithin(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return whole < 60 ? whole + " s" : ageShortSeconds(whole);
}

// The age as a duration, for "Waiting at a menu for 12 min" (S6.2): `{m} min`,
// `{h} h` or `{d} d`, and `0 min` below a minute, since a duration has to read
// as one.
export function ageLong(sinceMs: number, nowMs: number): string {
  const age = span(secondsBetween(sinceMs, nowMs));
  switch (age.unit) {
    case "underAMinute": return "0 min";
    case "minutes": return age.n + " min";
    case "hours": return age.n + " h";
    case "days": return age.n + " d";
  }
}

// The age as a screen reader reads it: `11 minutes ago`, `1 hour ago`,
// `2 days ago`, and `now` below a minute, as the row itself shows it.
export function ageSpoken(sinceMs: number, nowMs: number): string {
  return ageSpokenSeconds(secondsBetween(sinceMs, nowMs));
}

// The age as a screen reader reads it, from a number of seconds: `11 minutes ago`, and `now` below 60.
export function ageSpokenSeconds(seconds: number): string {
  const age = span(seconds);
  switch (age.unit) {
    case "underAMinute": return "now";
    case "minutes": return age.n + (age.n === 1 ? " minute ago" : " minutes ago");
    case "hours": return age.n + (age.n === 1 ? " hour ago" : " hours ago");
    case "days": return age.n + (age.n === 1 ? " day ago" : " days ago");
  }
}
