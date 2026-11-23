// The navigation's rules (the look-and-feel addendum, 3.1 and 14): the five
// roots in their order, which root a route belongs to, the count each entry
// carries, when a change of root moves the focus to the screen's heading, and
// the count the page's title carries; and which click on an anchor of the
// page's own the page follows itself. Nothing here names the browser: Nav.tsx
// draws the entries and App.tsx moves the focus and writes the title.
import { fleet, health, inbox, read, settings } from "../lines";
import type { Counts } from "../wire/sync";
import type { Layout } from "./layout";
import type { Route } from "./routes";

// A root: a screen the navigation leads to, by its route's name.
export type Root = "stream" | "history" | "fleet" | "health" | "settings";

// An entry of the navigation: its root, the label shown, its icon's name in
// the icons' table, and its test id.
export interface NavEntry { root: Root; label: string; icon: "nav-inbox" | "nav-history" | "nav-fleet" | "nav-health" | "nav-settings"; testid: string }

// The five entries, in the order they stand in. A label is the contracts' word
// (the second root reads Read) and a route keeps its name (`/history`).
export const NAV: readonly NavEntry[] = [
  { root: "stream", label: inbox, icon: "nav-inbox", testid: "nav-stream" },
  { root: "history", label: read, icon: "nav-history", testid: "nav-history" },
  { root: "fleet", label: fleet, icon: "nav-fleet", testid: "nav-fleet" },
  { root: "health", label: health, icon: "nav-health", testid: "nav-health" },
  { root: "settings", label: settings, icon: "nav-settings", testid: "nav-settings" },
];

// The root whose entry is current on a route of that name: an item is opened
// from the stream and is the stream's; the pairing route is no root's.
export function rootOf(route: Route["name"]): Root | null {
  switch (route) {
    case "item":
      return "stream";
    case "pair":
      return null;
    default:
      return route;
  }
}

// The count beside each entry; 0 draws no badge. The Inbox entry carries the
// counts' `badge` (C2.6: open blocking and time-sensitive items on reachable
// hosts), and 0 before hera has sent any counts; Health carries `alarms`, the
// number of device alarms not yet acknowledged; the others carry none.
export function badges(counts: Counts | null, alarms: number): Readonly<Record<Root, number>> {
  return { stream: counts === null ? 0 : counts.badge, history: 0, fleet: 0, health: alarms, settings: 0 };
}

// Whether a move from the root `from` (null where the page showed none) to
// the root `to` takes the focus to the screen's heading: at 700 CSS pixels or
// wider, when the root changes. In one column the focus stays on the entry.
export function focusesHeading(layout: Layout, from: Root | null, to: Root): boolean {
  return layout !== "one" && from !== to;
}

// The count the page's title carries: the counts' `badge`, the same number as
// the Inbox entry's, so that the two agree; null before hera has sent any counts.
export function titleCount(counts: Counts | null): number | null {
  return counts === null ? null : counts.badge;
}

// Whether a click on an anchor of the page's own, an entry of the navigation
// or the freshness line, is the page's to follow, with no load: the main
// button's, with no key held. Any other is the browser's own: a new tab or a
// new window (the design, 7.8). `click` is as much of the event as is read.
export function plainClick(click: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }): boolean {
  return click.button === 0 && !click.metaKey && !click.ctrlKey && !click.shiftKey && !click.altKey;
}
