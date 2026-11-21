// A screen that shows the fleet (C2.4): the Fleet itself, a session's or a
// steward's detail, or a topic. The snapshot is read while one of them is
// shown. FleetShown of Side/FleetModel.swift, carried as a union tagged by
// `type`; each holds an identifier of C0.5 and nothing an agent wrote.
export type FleetShown =
  | { type: "fleet" }
  // A session's detail, by the session's id.
  | { type: "session"; id: string }
  // A steward's detail, by the steward's name.
  | { type: "steward"; name: string }
  // A topic, by its channel without the `+`.
  | { type: "topic"; channel: string };

// The one key of a shown screen, by which every map and count of the fleet's
// model names it: `fleet`, `session:<id>`, `steward:<name>` or
// `topic:<channel>`. No two screens share one: what stands before the first
// colon is the kind's own word, and what follows is that kind's identifier
// whole.
export function shownKey(what: FleetShown): string {
  switch (what.type) {
    case "fleet": return "fleet";
    case "session": return "session:" + what.id;
    case "steward": return "steward:" + what.name;
    case "topic": return "topic:" + what.channel;
  }
}
