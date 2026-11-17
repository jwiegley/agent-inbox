// The root of the page: which screen stands, by the app's phase and the
// pairing's step; the route, from the path; the layout, from the window's
// width; the title; and the cover, drawn over everything while the page is
// hidden. What each of these is, core/ decides: routes.ts the paths, the
// state an entry may keep and the title, layout.ts the widths, and the app
// and its pairing flow the phase and the step. The root is the fixed box the
// whole page stands in (the look-and-feel addendum, 3.2): a grid of the one
// navigation and the frame's panes, laid out by base.css from the width alone.
import { useSignal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import type { InboxApp } from "../core/app/inboxApp";
import { layoutFor } from "../core/app/layout";
import type { Layout } from "../core/app/layout";
import { badges, focusesHeading, rootOf, titleCount } from "../core/app/nav";
import type { Root } from "../core/app/nav";
import { pageTitle, parseRoute, pushRoute } from "../core/app/routes";
import type { Route } from "../core/app/routes";
import type { ThemeController } from "../core/app/theme";
import type { NoticeBoard } from "../core/notice";
import { Frame } from "./Frame";
import { FreshnessLine } from "./FreshnessLine";
import { Icon } from "./Icon";
import { Nav } from "./Nav";
import { signalOf } from "./cells";
import { PairFailed, PairScreen } from "./pair/PairScreen";
import { watchViewport } from "./viewport";

export interface AppProps {
  app: InboxApp;
  // The theme on the page, started before the mount. The frame's Settings pane shows its choice and changes it.
  theme: ThemeController;
  // The page's one notice board (the look's addendum, 4.9). The frame draws
  // its notice under the freshness line; a screen gives it what has no home of its own.
  notices: NoticeBoard;
  // The page's clock, in milliseconds since 1970.
  now: () => number;
  // The zone the page shows its times in.
  timeZone: string;
}

// The route of the page's path; a path that names no screen shows the stream.
function routeOf(pathname: string): Route {
  return parseRoute(pathname) ?? { name: "stream" };
}

export function App({ app, theme, notices, now, timeZone }: AppProps) {
  const route = useSignal<Route>(routeOf(location.pathname));
  const layout = useSignal<Layout>(layoutFor(window.innerWidth));
  useEffect(() => {
    // Back and Forward: the path is the browser's, and the route follows it.
    const moved = (): void => {
      route.value = routeOf(location.pathname);
    };
    const resized = (): void => {
      layout.value = layoutFor(window.innerWidth);
    };
    window.addEventListener("popstate", moved);
    window.addEventListener("resize", resized);
    // The width was read when the page was first drawn, which is before this
    // listens: a resize in between was told to no one, so it is read again.
    resized();
    return () => {
      window.removeEventListener("popstate", moved);
      window.removeEventListener("resize", resized);
    };
  }, [route, layout]);

  // The cover (the look's addendum, 4.15): while the page is hidden the root
  // says so, and the sheet draws the cover over everything, so that a picture
  // the system takes of a page in the background holds nothing of an item.
  const covered = useSignal(document.visibilityState === "hidden");
  useEffect(() => {
    const seen = (): void => {
      covered.value = document.visibilityState === "hidden";
    };
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [covered]);

  // The phone keyboard rule, for every screen, while the app is mounted (the
  // look's addendum, 3.3). It is kept on the document's root, the element that
  // `:root` in the sheets and the theme's attribute are on.
  useEffect(() => watchViewport(document.documentElement), []);

  // A new history entry at the route's path, whose state holds nothing yet,
  // and no load of the page. The route already shown gets no second entry.
  const navigate = (to: Route): void => {
    if (to.name !== route.value.name) pushRoute(history, to);
    route.value = to;
  };

  // Whether the heading of the root just gone to is owed the focus: said by a
  // click on an entry, and spent once that root's screen is drawn.
  const headingOwedFocus = useRef(false);
  // A click on an entry of the navigation.
  const go = (root: Root, event: MouseEvent): void => {
    // Any other click is the browser's own: a new tab or a new window (7.8).
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    headingOwedFocus.current = focusesHeading(layout.value, rootOf(route.value.name), root);
    navigate({ name: root });
  };
  // On a change of root at 700 CSS pixels or wider the focus goes to the
  // screen's heading, without scrolling to it (the look's addendum, 3.1). The
  // effect runs once the route's screen is drawn; a screen with no such
  // heading leaves the focus where it was.
  const shown = route.value.name;
  useEffect(() => {
    if (!headingOwedFocus.current) return;
    headingOwedFocus.current = false;
    document.getElementById("root-title")?.focus({ preventScroll: true });
  }, [shown]);

  // The title carries the count the Inbox entry's badge carries, so that the two agree.
  const counts = signalOf(app.counts).value;
  const title = pageTitle(titleCount(counts), false);
  useEffect(() => {
    document.title = title;
  }, [title]);

  const phase = signalOf(app.phase).value;
  const step = signalOf(app.pairing.step).value;
  // The pairing screens stand while the page is unpaired, and over a paired
  // page from a code's offer to the end of its attempt.
  const pairing = phase === "unpaired" || step.name === "ready" || step.name === "posting" || step.name === "confirm";
  // The frame is drawn on a paired page with no pairing screen in front, and
  // the one navigation with it, as the root's first child. The alarms' count
  // is 0 until the device alarms are built and hand their own.
  const framed = !pairing && phase === "paired";
  // The freshness line stands once the page has started: under the list's
  // bar on a paired page, where the frame places it, and at the top of a
  // pairing screen, which places it there.
  const freshness = phase !== "starting" && <FreshnessLine app={app} now={now} timeZone={timeZone} />;
  // A pairing that failed on a paired page leaves the page as it was, with
  // the failure's line pinned in the list, where the frame places it: the
  // root's grid has no place for a line of its own.
  const failed = framed && step.name === "failed" && <PairFailed line={step.line} />;
  return (
    <div class="app" data-testid="app" data-phase={phase} data-layout={layout.value} data-route={shown} data-covered={covered.value ? "true" : undefined}>
      {framed && <Nav current={rootOf(shown)} badges={badges(counts, 0)} onGo={go} />}
      {framed && <Frame app={app} theme={theme} notices={notices} layout={layout.value} route={route.value} freshness={freshness} failed={failed} />}
      {/* A pairing screen has no pane: it is a scroller of its own, which takes the whole of the root. */}
      {pairing && <PairScreen app={app} freshness={freshness} />}
      {/* The cover is the root's last child in every phase, and is drawn only while the root is covered. */}
      <div class="cover" data-testid="cover" aria-hidden="true">
        <Icon name="mark" size="nav" />
      </div>
    </div>
  );
}
