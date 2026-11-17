// The frame of a paired page (the design, section 8): the panes that the
// layout gives. From 1,100 CSS pixels the sidebar, the list and the detail;
// from 700 the list and the detail; under 700 one pane, the one the route
// shows. The roots' entries are not here: they are the one navigation's
// (Nav.tsx), which the app draws beside the frame, so the sidebar holds only
// what a root puts there, which is nothing yet. The panes are empty but for
// Settings' device block: the screens are the later plans'.
import type { InboxApp } from "../core/app/inboxApp";
import type { Layout } from "../core/app/layout";
import type { Route } from "../core/app/routes";
import { ThisDevice } from "./settings/ThisDevice";

export interface FrameProps {
  app: InboxApp;
  layout: Layout;
  route: Route;
}

// The routes whose screen stands in the detail (section 8's table); every other route's stands in the list.
const IN_DETAIL: readonly Route["name"][] = ["item", "health", "settings"];

export function Frame({ app, layout, route }: FrameProps) {
  // What the detail holds for now: this device, on Settings.
  const detail = route.name === "settings" ? <ThisDevice app={app} /> : null;
  if (layout === "one") {
    const inDetail = IN_DETAIL.includes(route.name);
    return (
      <div class="frame">
        <section class="pane" data-testid={inDetail ? "detail" : "list"}>
          {inDetail ? detail : null}
        </section>
      </div>
    );
  }
  return (
    <div class="frame">
      {layout === "three" && <aside class="pane" data-testid="sidebar" />}
      <section class="pane" data-testid="list" />
      <section class="pane" data-testid="detail">
        {detail}
      </section>
    </div>
  );
}
