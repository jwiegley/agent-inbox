// The root of the page: which screen stands, by the app's phase and the
// pairing's step; the route, from the path; the layout, from the window's
// width; and the title. What each of these is, core/ decides: routes.ts the
// paths, the state an entry may keep and the title, layout.ts the widths, and
// the app and its pairing flow the phase and the step.
import { useSignal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import type { InboxApp } from "../core/app/inboxApp";
import { layoutFor } from "../core/app/layout";
import type { Layout } from "../core/app/layout";
import { pageTitle, parseRoute, pushRoute } from "../core/app/routes";
import type { Route } from "../core/app/routes";
import type { ThemeController } from "../core/app/theme";
import { Frame } from "./Frame";
import { FreshnessLine } from "./FreshnessLine";
import { signalOf } from "./cells";
import { PairFailed, PairScreen } from "./pair/PairScreen";
import { watchViewport } from "./viewport";

export interface AppProps {
  app: InboxApp;
  // The theme on the page, started before the mount. Nothing here reads it yet: the settings' own screen will.
  theme: ThemeController;
  // The page's clock, in milliseconds since 1970.
  now: () => number;
  // The zone the page shows its times in.
  timeZone: string;
}

// The route of the page's path; a path that names no screen shows the stream.
function routeOf(pathname: string): Route {
  return parseRoute(pathname) ?? { name: "stream" };
}

export function App({ app, now, timeZone }: AppProps) {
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
    return () => {
      window.removeEventListener("popstate", moved);
      window.removeEventListener("resize", resized);
    };
  }, [route, layout]);

  // The phone keyboard rule, for every screen, while the app is mounted (the
  // look's addendum, 3.3). It is kept on the document's root, the element that
  // `:root` in the sheets and the theme's attribute are on.
  useEffect(() => watchViewport(document.documentElement), []);

  // A click on an entry: a new history entry at the root's path, whose state
  // holds nothing yet, and no load of the page. The root already shown gets
  // no second entry.
  const navigate = (to: Route): void => {
    if (to.name !== route.value.name) pushRoute(history, to);
    route.value = to;
  };

  const counts = signalOf(app.counts).value;
  const title = pageTitle(counts?.unread ?? null, false);
  useEffect(() => {
    document.title = title;
  }, [title]);

  const phase = signalOf(app.phase).value;
  const step = signalOf(app.pairing.step).value;
  // The pairing screens stand while the page is unpaired, and over a paired
  // page from a code's offer to the end of its attempt.
  const pairing = phase === "unpaired" || step.name === "ready" || step.name === "posting" || step.name === "confirm";
  return (
    <div class={"app layout-" + layout.value} data-testid="app" data-phase={phase} data-layout={layout.value} data-route={route.value.name}>
      {phase !== "starting" && <FreshnessLine app={app} now={now} timeZone={timeZone} />}
      {pairing && <PairScreen app={app} />}
      {!pairing && phase === "paired" && <Frame app={app} layout={layout.value} route={route.value} onNavigate={navigate} />}
      {/* A pairing that failed on a paired page leaves the page as it was, with the failure's line under it. */}
      {!pairing && phase === "paired" && step.name === "failed" && <PairFailed line={step.line} />}
    </div>
  );
}
