// The navigation's rules (the look-and-feel addendum, 3.1 and 14): the five
// roots in their order, which root a route belongs to, the count each entry
// carries, when a change of root moves the focus to the screen's heading, and
// the count the page's title carries; which click on an anchor of the page's
// own the page follows itself; and what going to a root comes to in the
// browser's history. Nothing here names the browser: Nav.tsx draws the
// entries and App.tsx moves the focus, writes the title and the entry.
import { fleet, health, inbox, read, settings } from "../lines";
import type { Counts } from "../wire/sync";
import type { Layout } from "./layout";
import { pageTitle, pushedOver } from "./routes";
import type { HistoryState, Route } from "./routes";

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

// What going to the root `to` comes to, by its entry of the navigation or by
// its keys (`G` then a letter, Cmd and a digit), on a page whose route is
// named `shown` and whose entry in front holds `entry` (as cleanHistoryState
// gave it): whether a new entry is written, at the root's path, with a state
// that holds nothing (pushRoute).
//
// - From any other route, an item's among them: a new entry.
// - On the root itself with a screen pushed over it, by the routes' own
//   sign of one (pushedOver): a session's detail, a steward's, a topic or a
//   pane, and the router review over Health. A new entry too, so that the
//   root's own screen is what is shown, and Back returns to the screen that
//   was pushed. The Fleet's entry pressed from a row's screen is this, and
//   so is Health's pressed under the review.
// - On the root itself with nothing over it: none, the root is in front.
export function rootStep(shown: Route["name"], to: Root, entry: HistoryState): { entry: boolean } {
  return { entry: shown !== to || pushedOver(entry) };
}

// The count beside each entry; 0 draws no badge. Health carries `alarms`, the
// number of device alarms not yet acknowledged; the others carry none. The
// Inbox entry's is given here as the counts' `badge` (C2.6: open blocking and
// time-sensitive items on reachable hosts), and 0 before hera has sent any
// counts, and that is what it reads only where no pairing is in force: under
// a pairing the root puts the number of rows the Inbox lists in its place,
// of every run (J126; `StreamView.listed` of stream/model.ts, App.tsx), so
// that an empty Inbox has no badge and the badge agrees with the list.
export function badges(counts: Counts | null, alarms: number): Readonly<Record<Root, number>> {
  return { stream: counts === null ? 0 : counts.badge, history: 0, fleet: 0, health: alarms, settings: 0 };
}

// Whether a move from the root `from` (null where the page showed none) to
// the root `to` takes the focus to the screen's heading: at 700 CSS pixels or
// wider, when the root changes. In one column the focus stays on the entry.
export function focusesHeading(layout: Layout, from: Root | null, to: Root): boolean {
  return layout !== "one" && from !== to;
}

// The count the page's title carries where no pairing is in force: the
// counts' `badge`, as `badges` gives the Inbox entry there, so that the two
// agree; null before hera has sent any counts. Under a pairing the title
// carries the number of rows the Inbox lists, as the entry does (J126).
export function titleCount(counts: Counts | null): number | null {
  return counts === null ? null : counts.badge;
}

// What the page's title and the tab's icon carry, of one number (J126,
// J228): under a pairing the number of rows the Inbox lists (`listed`, null
// before its list is drawn), and hera's count, by `titleCount`, where no
// pairing is in force; never hera's number under a pairing. The title is
// `pageTitle`'s of that number, and the icon is given the same, 0 for none:
// a pinned tab, which shows its icon and no title, says what the title says.
// Since J250 the root gives the app the icon's number too (CC-224;
// ui/App.tsx, `titleCarries` of app/inboxApp.ts), which sets the app badge,
// the Dock's or a home screen's, to it while a pairing is in force.
export function carried(paired: boolean, counts: Counts | null, listed: number | null, positronOnScreen: boolean): { title: string; icon: number } {
  const count = paired ? listed : titleCount(counts);
  return { title: pageTitle(count, positronOnScreen), icon: count ?? 0 };
}

// The number of rows a paired page's title and its tab's icon carry, which
// `carried` is handed as its `listed`: the rows the Inbox lists (`listed`,
// `StreamView.listed`), and in their place, while a hidden page's listener
// has brought items the list has not yet been given, the rows it would list
// with them (`hidden`; the session's `hiddenListed`, null while there are
// none). So a tab in the background counts the rows that wait now, a row
// that came while it was hidden among them and one that left not (John's
// report of 2026-12-17). The entry of the navigation carries the list's own
// number throughout, which is the number of the list drawn beside it.
export function listedCarried(hidden: number | null, listed: number | null): number | null {
  return hidden ?? listed;
}

// Whether a click on an anchor of the page's own, an entry of the navigation
// or the freshness line, is the page's to follow, with no load: the main
// button's, with no key held. Any other is the browser's own: a new tab or a
// new window (the design, 7.8). `click` is as much of the event as is read.
export function plainClick(click: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }): boolean {
  return click.button === 0 && !click.metaKey && !click.ctrlKey && !click.shiftKey && !click.altKey;
}
