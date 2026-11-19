// When the full swipe is offered from the list (S5.6).
//
// A full swipe commits the recommended option from a two-line row, which is
// the rubber stamp the design guards against. The guard that rests on
// measurement is this one: the device logs the full-swipe answers John
// corrects afterwards (store/timing.ts), and when too many were, the full
// swipe goes off by itself, and stays off, through the trip the settings
// record, until John changes the setting.
import type { Settings } from "../store/settings";
import type { TimingRecord } from "../store/timing";

// The fewest full-swipe answers the log must hold before `automatic` judges
// them: with fewer, a few corrections say too little.
const JUDGED_FROM = 50;

// Whether the full swipe is offered under `settings`, given the log's
// records: `on` always and `off` never, neither reading the records; and
// `automatic` unless a trip is recorded (`full_swipe_tripped_at`), which
// keeps it off whatever the records say since, or at least 50 full-swipe
// answers are among `records` and more than 2% of them were corrected.
// Exactly 2% still offers it.
//
// Only records of a full-swipe answer count (`full_swipe`), for or against:
// an answer given any other way neither makes the 50 nor tips the share. The
// caller passes the log's records, which the store keeps for 30 days.
export function fullSwipeEnabled(settings: Settings, records: readonly TimingRecord[]): boolean {
  if (settings.full_swipe === "on") return true;
  if (settings.full_swipe === "off" || settings.full_swipe_tripped_at !== null) return false;
  let answers = 0, corrected = 0;
  for (const record of records) {
    if (!record.full_swipe) continue;
    answers += 1;
    if (record.corrected) corrected += 1;
  }
  // More than 2% corrected, in whole numbers: corrected / answers > 2 / 100.
  return answers < JUDGED_FROM || corrected * 100 <= answers * 2;
}
