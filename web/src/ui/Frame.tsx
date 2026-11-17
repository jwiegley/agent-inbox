// The frame of a paired page (the design, section 8; the look-and-feel
// addendum, 3.2): the panes that the layout gives, each a column of the
// app's grid. From 1,100 CSS pixels the sidebar, the list and the detail; from
// 700 the list and the detail; under 700 one pane, the one the route shows.
// A pane is a bar, then its pinned parts, then the one child that scrolls,
// which holds what the pane shows: so a pane scrolls by itself, and the page
// never does. The list's bar, and the one pane's under 700, holds the
// heading of the route's root, and the freshness line stands under it; under
// that, the line of a pairing that failed on this paired page, while there is
// one. The roots' entries are not here: they are the one navigation's (Nav.tsx), which
// the app draws beside the frame, so the sidebar holds only what a root puts
// there, which is nothing yet. The scrollers are empty but for Settings'
// device block: the screens are the later plans'.
import type { ComponentChildren, VNode } from "preact";
import type { InboxApp } from "../core/app/inboxApp";
import type { Layout } from "../core/app/layout";
import { NAV, rootOf } from "../core/app/nav";
import type { Route } from "../core/app/routes";
import { RootHeading } from "./look/RootHeading";
import { ThisDevice } from "./settings/ThisDevice";

export interface FrameProps {
  app: InboxApp;
  layout: Layout;
  route: Route;
  // The freshness line, which the app draws and the frame places. It keeps a clock, and nothing else here does.
  freshness: ComponentChildren;
  // The line of a pairing that failed on this paired page, which the app
  // draws and the frame places; nothing while there is none. It is pinned in
  // the list, and in the one pane under 700, over the scroller: the root's
  // grid has no place for it, and would put it under the navigation at the foot.
  failed?: ComponentChildren;
}

// The routes whose screen stands in the detail (section 8's table); every other route's stands in the list.
const IN_DETAIL: readonly Route["name"][] = ["item", "health", "settings"];

// One pane. `head` is what its bar holds, `pinned` what stands between the
// bar and the scroller, and `children` what scrolls. No screen has a pinned
// part at its foot yet, so the scroller is the pane's last and takes the bottom inset.
function Pane(props: { which: "side" | "list" | "detail"; testid: string; head?: ComponentChildren; pinned?: ComponentChildren; children?: ComponentChildren }): VNode {
  return (
    <section class={"col col--" + props.which} data-testid={props.testid}>
      <header class="bar">{props.head}</header>
      {props.pinned}
      <div class="scroll scroll--last">{props.children}</div>
    </section>
  );
}

export function Frame({ app, layout, route, freshness, failed }: FrameProps): VNode {
  // The heading of the route's root, by the label its entry in the navigation shows. The pairing route is no root's, and has none.
  const root = rootOf(route.name);
  const label = NAV.find((entry) => entry.root === root)?.label;
  const heading = label === undefined ? null : <RootHeading name={label} />;
  // What the detail holds for now: this device, on Settings.
  const detail = route.name === "settings" ? <ThisDevice app={app} /> : null;
  // What is pinned under the bar of the list, and of the one pane under 700.
  const pinned = (
    <>
      {freshness}
      {failed}
    </>
  );
  if (layout === "one") {
    const inDetail = IN_DETAIL.includes(route.name);
    return (
      <Pane which={inDetail ? "detail" : "list"} testid={inDetail ? "detail" : "list"} head={heading} pinned={pinned}>
        {inDetail ? detail : null}
      </Pane>
    );
  }
  return (
    <>
      {layout === "three" && <Pane which="side" testid="sidebar" />}
      <Pane which="list" testid="list" head={heading} pinned={pinned} />
      <Pane which="detail" testid="detail">
        {detail}
      </Pane>
    </>
  );
}
