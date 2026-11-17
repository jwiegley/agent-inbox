// The frame of a paired page (the design, section 8): the panes that the
// layout gives, and the five entries that lead to the roots. From 1,100 CSS
// pixels the sidebar, the list and the detail; from 700 the list and the
// detail, with the entries in the list's header; under 700 one pane, the one
// the route shows, under the entries. The panes are empty but for Settings'
// device block: the screens are the later plans'.
import type { InboxApp } from "../core/app/inboxApp";
import type { Layout } from "../core/app/layout";
import { routePath } from "../core/app/routes";
import type { Route } from "../core/app/routes";
import * as L from "../core/lines";
import { ThisDevice } from "./settings/ThisDevice";

export interface FrameProps {
  app: InboxApp;
  layout: Layout;
  route: Route;
  // Shows `route` without loading the page.
  onNavigate: (route: Route) => void;
}

// The entries, in the sidebar's order: each one's test id, its root and its line.
const ENTRIES: readonly { testId: string; route: Route; line: string }[] = [
  { testId: "nav-stream", route: { name: "stream" }, line: L.inbox },
  { testId: "nav-history", route: { name: "history" }, line: L.read },
  { testId: "nav-fleet", route: { name: "fleet" }, line: L.fleet },
  { testId: "nav-health", route: { name: "health" }, line: L.health },
  { testId: "nav-settings", route: { name: "settings" }, line: L.settings },
];

// The routes whose screen stands in the detail (section 8's table); every other route's stands in the list.
const IN_DETAIL: readonly Route["name"][] = ["item", "health", "settings"];

// The entries as anchors, so that the browser can open one in a tab of its
// own. A plain click moves the route and loads nothing.
function Entries({ onNavigate }: { onNavigate: (route: Route) => void }) {
  return (
    <nav class="entries">
      {ENTRIES.map((entry) => (
        <a
          key={entry.testId}
          data-testid={entry.testId}
          href={routePath(entry.route)}
          onClick={(event) => {
            // Any other click is the browser's own: a new tab or a new window (7.8).
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            onNavigate(entry.route);
          }}
        >
          {entry.line}
        </a>
      ))}
    </nav>
  );
}

export function Frame({ app, layout, route, onNavigate }: FrameProps) {
  const entries = <Entries onNavigate={onNavigate} />;
  // What the detail holds for now: this device, on Settings.
  const detail = route.name === "settings" ? <ThisDevice app={app} /> : null;
  if (layout === "one") {
    const inDetail = IN_DETAIL.includes(route.name);
    return (
      <div class="frame">
        <section class="pane" data-testid={inDetail ? "detail" : "list"}>
          <header>{entries}</header>
          {inDetail ? detail : null}
        </section>
      </div>
    );
  }
  return (
    <div class="frame">
      {layout === "three" && (
        <aside class="pane" data-testid="sidebar">
          {entries}
        </aside>
      )}
      <section class="pane" data-testid="list">
        {layout === "two" && <header>{entries}</header>}
      </section>
      <section class="pane" data-testid="detail">
        {detail}
      </section>
    </div>
  );
}
