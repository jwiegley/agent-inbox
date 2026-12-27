// The root of the page: which screen stands, by the app's phase and the
// pairing's step; the route, from the path; the layout, from the window's
// width; the title; and the cover, drawn over everything while the page is
// hidden. What each of these is, core/ decides: routes.ts the paths, the
// state an entry may keep and the title, layout.ts the widths, and the app
// and its pairing flow the phase and the step. The root is the fixed box the
// whole page stands in (the look-and-feel addendum, 3.2): a grid of the one
// navigation and the frame's panes, laid out by base.css from the width alone.
// On a paired page it draws the stream of the session in force, which the
// frame places, and pushes the screen a row opens; and on the route of an
// item it draws that item's screen, for the frame to give the detail to,
// with what the entry's state holds of a screen pushed over the item; it
// keeps the pass that screen walks, and has the entry in front follow that
// pass, by core's rules (passAt, passOwed and passStep of routes.ts). And it
// holds the page's one listener for the keys that act (the design, section
// 8): what a press does is the key map's to say, and the screen in front
// does it. It draws the undo strip, on every paired screen, whose Undo is
// the item's screen's where one stands and else that screen's; it tells the
// session the page is hidden in the moment it covers it, so that the
// Positron text goes as the cover comes; and it reads the size of type off
// the root, which the root then says and the item's screen lays out for. On
// the Fleet's route it draws the Fleet's list and, from 1,100, the sidebar's
// entries under Fleet, for the frame to place, and keeps for the pairing
// what that list keeps between two drawings. And it draws the side screen
// the entry in front names, a session's detail, a steward's, a topic or a
// session's pane, for the frame to give the detail to, or for the item's
// screen to stand under. And it holds the inspector's switch (S11), a tab's
// own and off at first, which the key I and the button in the detail's bar
// turn wherever the inspector is offered, which is only in a window that has
// the room for it beside the detail; while it is on there it draws the
// inspector, of the item the detail shows or else of the stream's selected
// row, for the frame to place as a fourth pane, and says so on the root, by
// which the sheet gives that pane its column; which item the detail shows it
// knows in the drawing that opens the item, of the entry in front, and from
// the item's screen only what that screen alone can know. On the History's route it
// draws the History's list, for the frame to place, and hands the key
// listener that list's taker. On Health's route it draws Health's screen,
// for the frame to place; it hands the navigation the count of the device's
// alarms that stand, which the Health entry's badge carries; and on a paired
// page it follows a click on the freshness line to Health. And it draws the
// router review while the entry in front names it over Health, for the
// frame to give the detail to. On Settings' route it draws Settings' screen,
// for the frame to place, and hands it the theme's controller. The keys that
// work on every screen are the page's own (section 8): the listener reads
// every press through one reader, which holds `G` then a letter, and the
// palette, the key map, search and the three lists take effect here, for a
// key and for an entry of the palette alike. And it draws the key map's
// sheet or the command palette while core's record says one stands over the
// app, does what an entry of the palette comes to once the palette has gone
// from the page, and tells the app what the page shows now, which the watch
// of updates asks before a tab reloads by itself (9.3). It hears the page's
// service worker (10.2): a card of a push that was clicked names a path, and
// the root pushes the route core makes of that message, the stream or an
// item and no other, in front of a side screen that stands over it (J64).
// And it has the theme read the settings again whenever another tab says it
// wrote them (the look's addendum, 2.2). And at the moment a pairing
// completes on the pairing's own route it stands at the stream, in that
// route's entry, as core says (replaceWhenPaired of routes.ts).
import { useComputed, useSignal } from "@preact/signals";
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef } from "preact/hooks";
import { passingTone } from "../core/app/copyId";
import { EmptiedUnder } from "../core/app/emptied";
import { pairingInFront } from "../core/app/inboxApp";
import type { InboxApp } from "../core/app/inboxApp";
import { KeyReader } from "../core/app/keyMap";
import { TypingWatch } from "../core/app/typing";
import { WaitingPress } from "../core/app/waitingPress";
import type { KeyAction } from "../core/app/keyMap";
import { fullPane, layoutOf, THREE_QUERY, TWO_QUERY } from "../core/app/layout";
import { notTaken } from "../core/lines";
import { navChoiceOffered, navHiddenIn } from "../core/app/navPane";
import type { NavPane } from "../core/app/navPane";
import type { Layout } from "../core/app/layout";
import { badges, carried, focusesHeading, listedCarried, plainClick, rootOf, rootStep } from "../core/app/nav";
import type { Root } from "../core/app/nav";
import { AppOver, screenNow, standsAt } from "../core/app/over";
import type { ScreenHolder } from "../core/app/over";
import type { PairingStep } from "../core/app/pairingFlow";
import type { PaletteTarget } from "../core/app/palette";
import { cleanHistoryState, listStep, parseRoute, passAt, passOwed, passStep, positronInFront, pushRoute, pushScreen, pushStep, replaceWhenPaired, replaceWithPath, routePath,
  routeToldByWorker, toldStep, wayBack } from "../core/app/routes";
import type { HistoryState, PassAt, Route } from "../core/app/routes";
import { takeEntry } from "../core/app/sheets";
import type { ThemeController } from "../core/app/theme";
import { reviewInFront } from "../core/health/reviewScreen";
import { typeSizeFor } from "../core/item/answerBar";
import type { TypeSize } from "../core/item/answerBar";
import type { NoticeBoard } from "../core/notice";
import { positronTitled } from "../core/side/detailScreens";
import { fleetListInFront, FleetKept } from "../core/side/fleetScreen";
import { INSPECTOR_QUERY, inspectorDrawn, inspectorOffered } from "../core/side/inspector";
import { itemUnder, sideScreenOf, topKey } from "../core/side/screens";
import { LinkArrival, ReturnPlace } from "../core/stream/screen";
import { selectedRow } from "../core/stream/selection";
import type { JsonValue } from "../core/wire/json";
import { hearWorker } from "../ports";
import { Frame } from "./Frame";
import { FreshnessLine } from "./FreshnessLine";
import { Icon } from "./Icon";
import { Nav, NavToggle } from "./Nav";
import { signalOf } from "./cells";
import { HealthScreen } from "./health/HealthScreen";
import { ReviewScreen } from "./health/ReviewScreen";
import { HistoryScreen } from "./history/HistoryScreen";
import { ItemScreen } from "./item/ItemScreen";
import { actedOffTheStrip, Strip } from "./item/Strip";
import { actOn, backGoes, frontOf, inFrontOf, keyEvent, passCounted, reviewTaker, rootTaker, saidUnder, sheetStands, typedIntoNothing, undoTaker } from "./keys";
import type { InspectorSwitch, KeyFronted, KeyTaker, PageKeys, PaletteTaker, SaidUnder } from "./keys";
import { KeyMapSheet } from "./keys/KeyMapSheet";
import { Palette } from "./keys/Palette";
import { watchHand } from "./look/hand";
import { pressesAControl, waitingControl } from "./look/waitingControl";
import { sheetsOpen } from "./look/useModal";
import { PairFailed, PairScreen } from "./pair/PairScreen";
import { SettingsScreen } from "./settings/SettingsScreen";
import { FleetNav } from "./side/FleetNav";
import { FleetScreen } from "./side/FleetScreen";
import { Inspector, InspectorToggle } from "./side/Inspector";
import { PaneScreen } from "./side/PaneScreen";
import { SessionDetail } from "./side/SessionDetail";
import { StewardDetail } from "./side/StewardDetail";
import { TopicScreen } from "./side/TopicScreen";
import { FleetGlance } from "./stream/FleetGlance";
import { glanceStays } from "../core/stream/glance";
import { StreamScreen } from "./stream/StreamScreen";
import { watchTextFocus } from "./textFocus";
import { isWriting, watchViewport } from "./viewport";

// How long the Inbox lists nothing, with nothing of his on its way, before a screen that still stands beside it is cleared (J126).
const INBOX_ZERO_CLEAR_MS = 1_500;

export interface AppProps {
  app: InboxApp;
  // The theme on the page, started before the mount. Settings' screen shows its choice and changes it.
  theme: ThemeController;
  // The navigation's choice, shown or hidden (J102), started before the mount as the theme is.
  nav: NavPane;
  // The page's one notice board (the look's addendum, 4.9). The frame draws
  // its notice under the freshness line; a screen gives it what has no home of its own.
  notices: NoticeBoard;
  // The holder of what the page shows now, which the page's start made and
  // handed the app (9.3): the root fills it for as long as it stands.
  screen: ScreenHolder;
  // The page's clock, in milliseconds since 1970.
  now: () => number;
  // The zone the page shows its times in.
  timeZone: string;
  // The tab's icon (browserIcon of ui/tabIcon.ts), which is given the count the title carries, and 0 for none (J228).
  icon: { set(count: number): void };
}

// The route of the page's path; a path that names no screen shows the stream.
function routeOf(pathname: string): Route {
  return parseRoute(pathname) ?? { name: "stream" };
}

export function App({ app, theme, nav, notices, screen, now, timeZone, icon }: AppProps) {
  const route = useSignal<Route>(routeOf(location.pathname));
  // What the entry's state holds, as it may be trusted (routes.ts): the
  // identifiers of the screen and, for a screen pushed over an item, its word.
  const entry = useSignal<HistoryState>(cleanHistoryState(history.state));
  // The pass the item's screen walks (passAt of routes.ts): the tag of the
  // item it began at, null on a route that is no item's, and the count of
  // the passes begun, on which that screen makes its model anew. The route's
  // own tag does not say it: the entry follows the pass, and the path with
  // it, while the pass is the same one.
  const walked = useSignal<PassAt>(passAt({ tag: null, count: 0 }, route.peek(), route.peek(), false));
  // The page stands at the route `to` from now on, by anything but the
  // pass's own move: a push, an entry of the navigation, the browser's Back
  // or Forward, the stream put in an item's place. The pass is what core
  // says it then is, a new one with `newPass` (pushStep's), and the entry's
  // state is read again.
  const stand = (to: Route, newPass: boolean): void => {
    walked.value = passAt(walked.value, route.value, to, newPass);
    route.value = to;
    entry.value = cleanHistoryState(history.state);
  };
  // The layout is what the sheets' own two questions of the window's width
  // answer (core/app/layout.ts): the browser is asked them, in em, and no
  // width is read in pixels, so the script's layout is the sheets' at every
  // size of type.
  const layout = useSignal<Layout>(layoutOf(window.matchMedia(TWO_QUERY).matches, window.matchMedia(THREE_QUERY).matches));
  // Whether the window has the room for the inspector beside the detail
  // (INSPECTOR_QUERY of core): a third question of the same width, asked at
  // the same two places. Its answer changes only as the width crosses that
  // one threshold, so the root is not drawn again at every pixel of a resize.
  const fits = useSignal(window.matchMedia(INSPECTOR_QUERY).matches);
  // The size of type the page is read at (S6.2; section 8): `large` from
  // twice the root's font size a browser starts from. It is read off the
  // root at the start and at each resize, which a zoom of the page is too.
  const type = useSignal<TypeSize>(typeSizeFor(parseFloat(getComputedStyle(document.documentElement).fontSize)));
  useEffect(() => {
    // Back and Forward: the path and the state are the browser's, and the
    // route follows them. They are John's return to the page, of which its
    // document hears no input: the session is told first (inputNoted), a
    // touch of his as a key is.
    const moved = (): void => {
      app.session.get()?.inputNoted();
      stand(routeOf(location.pathname), false);
    };
    // The three questions of the width tell when an answer changes, which is
    // at their thresholds. They are asked again at each resize too, where
    // the size of type is read: an engine tells of a changed answer only
    // when it next looks at its queries, and an answer that changed with no
    // resize (the browser's own size of type, changed under an open page) is
    // found at the next one (seen in Chromium, 2026-12-02).
    const two = window.matchMedia(TWO_QUERY), three = window.matchMedia(THREE_QUERY), room = window.matchMedia(INSPECTOR_QUERY);
    const widthChanged = (): void => {
      layout.value = layoutOf(two.matches, three.matches);
      fits.value = room.matches;
    };
    const resized = (): void => {
      widthChanged();
      type.value = typeSizeFor(parseFloat(getComputedStyle(document.documentElement).fontSize));
    };
    window.addEventListener("popstate", moved);
    window.addEventListener("resize", resized);
    for (const asked of [two, three, room]) asked.addEventListener("change", widthChanged);
    // The width and the size of type were read when the page was first drawn,
    // which is before this listens: a resize in between was told to no one, so
    // they are read again.
    resized();
    return () => {
      window.removeEventListener("popstate", moved);
      window.removeEventListener("resize", resized);
      for (const asked of [two, three, room]) asked.removeEventListener("change", widthChanged);
    };
  }, [app, route, layout, fits, type]);

  // A pairing that completes shows the inbox (the design, 5.2). hera's link
  // opens the page at `/pair`, where the frame of a paired page draws no
  // list. So at the moment the pairing flow says `paired`, which it says
  // once hera has taken the device and its key is the page's own, core is
  // asked what that comes to on the route as it stands (replaceWhenPaired of
  // routes.ts): on the pairing's route the stream is put in the entry's
  // place, with no new entry, and the page stands there; on every other
  // route nothing is written and the page stays. It is asked as the step is
  // taken, and not of a drawing: the frame that then stands, at once over a
  // pairing that is replaced and else when the app has opened on the new
  // key, is drawn at the stream. No other step asks it, so a paired page
  // that merely stands at `/pair` is not moved. The step is read once as the
  // listening begins, too: an effect runs after the page's first paint, which
  // a tab in the background puts off, and a wait that a reload took up can
  // have ended by then.
  useEffect(() => {
    const taken = (step: PairingStep): void => {
      if (step.name !== "paired") return;
      const to = replaceWhenPaired(history, route.value);
      if (to !== null) stand(to, false);
    };
    taken(app.pairing.step.get());
    return app.pairing.step.subscribe(taken);
  }, [app]);

  // The cover (the look's addendum, 4.15; the design, section 8): while the
  // page is hidden the root says so, and the sheet draws the cover over
  // everything, so that a picture the system takes of a page in the
  // background holds nothing of an item. The cover's moment is the purge's:
  // the session of the pairing in force is told the page is hidden here, in
  // the listener that covers the root, and with that it drops the Positron
  // text (C1.6); the page's own listener tells the app the same, whichever of
  // the two runs first, and the session takes it once. When the page is
  // shown again the cover goes, the app begins a sync, and the screens read
  // again what they show. A sheet is a modal dialog, which the browser draws
  // above the cover: each screen is told that the root is covered, and closes
  // the sheet that is open over it.
  const covered = useSignal(document.visibilityState === "hidden");
  useEffect(() => {
    const seen = (): void => {
      covered.value = document.visibilityState === "hidden";
      if (covered.value) app.session.get()?.setVisible(false);
    };
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [covered, app]);

  // The phone keyboard rule, for every screen, while the app is mounted (the
  // look's addendum, 3.3). It is kept on the document's root, the element that
  // `:root` in the sheets and the theme's attribute are on.
  useEffect(() => watchViewport(document.documentElement), []);
  // And the focus of a text box on a touch screen, so that a tap on one raises that keyboard (textFocus.ts; CC-278).
  useEffect(() => watchTextFocus(), []);

  // By which hand he last did something on the page, a key or a pointer, for every screen that gives the focus back to the control that opened
  // a menu: after a pointer that focus moves nothing (look/hand.ts).
  useEffect(() => watchHand(), []);

  // One of the roots, by its entry of the navigation or by its keys: a new
  // history entry at the root's path, whose state holds nothing yet, and no
  // load of the page. Whether one is written is core's to say (rootStep of
  // nav.ts): the root already shown gets no second entry, unless a screen
  // pushed over it is in front, a session's detail, a steward's, a topic, a
  // pane or the router review over Health, from which the press returns to
  // the root's own screen, with Back the way to that screen again.
  const navigate = (root: Root): void => {
    if (rootStep(route.value.name, root, entry.value).entry) pushRoute(history, { name: root });
    stand({ name: root }, false);
  };

  // What the item's screen shows, as it says: the id and the tag of the item
  // in front, which its pass moves on from the one it began at, and whether
  // that item is a Positron item. Null while no such screen stands. It is
  // said as that screen's own drawing is committed, and the root draws again
  // in the same turn, before the browser paints: a move of the pass is known
  // here in the drawing that John sees of it. An item just opened is another
  // matter: its screen makes its model after the root has drawn, and until
  // then what was said is of the screen before. So it is kept with the tag
  // the pass began at and the count of passes it was said under (`under`):
  // by them a drawing tells what was said of the item's screen as it stands
  // from what was said of the one before (saidUnder of ui/keys.ts).
  const inFront = useSignal<{ id: string | null; tag: string | null; positron: boolean; under: SaidUnder } | null>(null);
  // What the item's screen last said of its wait for a lone form's next question (`onAwaits`).
  const stepAwaited = useSignal(false);

  // A screen pushed over the one shown, as a row's open does: a new entry at
  // the route's path, whose state is what may be kept of `state`, the
  // identifiers the screen is of. What a push to the path already shown comes
  // to is core's to say (pushStep of routes.ts): no second entry, but for a
  // screen pushed over the item that is not the one already in front, and a
  // new pass at the route's item where the item's screen shows another or
  // none, so that its row in the list beside the item opens it again.
  //
  // `take` does what a step says, whoever asked core for it: it writes the
  // entry the step names, and the page stands at the route with the new pass
  // the step names.
  const take = (step: { entry: boolean; newPass: boolean }, to: Route, state: JsonValue): void => {
    if (step.entry) pushScreen(history, to, state);
    stand(to, step.newPass);
  };
  const push = (to: Route, state: JsonValue): void => take(pushStep(route.value, to, state, inFront.value, entry.value), to, state);

  // A card of a push that John clicked (the design, 10.2): the page's
  // service worker tells an open page which path the card is for, and the
  // page checks again what it is told, by its own rule (routeToldByWorker of
  // routes.ts): only the stream or an item is opened, with a state that holds
  // nothing, and an item's route then finds its item by its tag as any
  // link's does (D14), and its way back is the stream, as a link's is
  // (wayBack). What the press comes to is core's to say (toldStep of
  // routes.ts; John's decision J64): a push as any other, but for a card
  // whose item, or the stream, already stands under a pane, a session's
  // detail, a steward's or a topic. There it is one new entry at the same
  // path, which names no side screen: that screen is drawn no longer and its
  // model is closed as at any close, the item is in front, at the card's
  // item where the pass had moved on, and the screen's own entry stays under
  // the new one, one Back of the browser away. No history is walked back.
  //
  // The click is John's return to the page, and the worker brings the window
  // to the front where it can; but a window that was visible all along hears
  // no change of its visibility, and its document no input. So the session
  // is told of a message the page takes, before the route is (inputNoted):
  // a touch of his as a key is. The item of the card is read whole and drawn
  // with its context, with no key and no press of his, as on any page on
  // screen: no time without input keeps a page from reading (J208).
  useEffect(() => hearWorker((data) => {
    const told = routeToldByWorker(data);
    if (told === null) return;
    app.session.get()?.inputNoted();
    take(toldStep(route.value, told, inFront.value, entry.value), told, { v: 1 });
  }), [app]);

  // A screen pushed over the item shown, the pane of the session that asks
  // it or that session itself: a new entry at the same path, since the item
  // lies under it, whose state names the screen by the client's own word.
  const pushOver = (state: JsonValue): void => {
    pushScreen(history, route.value, state);
    entry.value = cleanHistoryState(history.state);
  };

  // The route's tag names no item the page can show (D14): the stream stands
  // in its place, in the same entry, under the line the session shows.
  const toStream = (): void => {
    replaceWithPath(history, routePath({ name: "stream" }));
    stand({ name: "stream" }, false);
  };

  // The way back from an item's screen, its Back, Escape and Review: the
  // browser's own Back where the page pushed the entry, and the stream in the
  // entry's place where the item's entry is the page's first, as one opened
  // by its link is, with nothing of the page before it (wayBack of
  // routes.ts, by what the entry's state holds).
  const back = (): void => {
    if (wayBack(entry.value) === "stream") toStream();
    else history.back();
  };

  // What the stream's list pushes, a row's open, its menu's Open pane and its
  // Chat, is core's to say (listStep of routes.ts): the step of a push, taken
  // as any push's is, but for the row of the item that lies under the side
  // screen in front. A push of that row's open would write nothing at the
  // path already shown, and leave the side screen in front: it is the way
  // back to the item, or, where the pass moved on beneath the side screen or
  // ended there, one new entry over that screen, on a new pass at the row's
  // item, so that the first press shows the item.
  const pushFromList = (to: Route, state: JsonValue): void => {
    const step = listStep(route.value, to, state, inFront.value, entry.value);
    if (step === "back") back();
    else take(step, to, state);
  };

  // The keys (section 8). One listener for the page: it reads the press off
  // the event and what has the focus off the document, and the rest is plain
  // code (keyDown of ui/keys.ts): which screen is in front on the route
  // (frontOf), whether a sheet lies over that screen or an answer is armed on
  // it, what the press comes to there (keyStep, which asks the key map), and
  // the action handed to the screen, which says whether it took it; a key
  // that was taken is kept from the browser. The key map holds the
  // guards (the look's addendum, 12.1 row 12): nothing with Cmd, Ctrl or
  // Alt, nothing of a text being composed, nothing on an automatic repeat,
  // and under a sheet only Escape. Return and Space on a button or a link
  // are that control's own press, and are left to it, but Return while an
  // answer is armed, which confirms that answer whatever has the focus; and
  // a repeat of either on a control is stopped, on every route, so that a
  // key held down presses a control once. The stream's screen takes the
  // keys of the stream's route and an item's screen those of the item's,
  // each where it puts itself while it stands; the Fleet's list takes those
  // of the Fleet's route, and a side screen on top, a session's detail, a
  // steward's, a topic or the pane, puts itself where the listener looks for
  // the screen on top; the History's list takes those of the History's
  // route; Health and Settings have no key of their own but Z, which
  // undoes, and are handed in with the one taker of such a root; on every
  // other route a key is the browser's, but for that repeat. The
  // inspector's key is no screen's: the listener is handed the inspector's
  // switch, and turns it where the inspector is offered (inspectorKey of
  // ui/keys.ts).
  const streamKeys = useRef<KeyTaker | null>(null);
  const itemKeys = useRef<KeyTaker | null>(null);
  const fleetKeys = useRef<KeyTaker | null>(null);
  const sideKeys = useRef<KeyTaker | null>(null);
  const historyKeys = useRef<KeyTaker | null>(null);
  // Health's taker and Settings', the one taker of a root that has no key
  // of its own: Z is the strip's Undo, which is the flow's own of the session
  // in force at the press. It stands where the listener looks only while the
  // frame does, as the taker of every screen the frame draws.
  const plain = useMemo(() => rootTaker(() => void app.session.get()?.flow.undo()), [app]);
  const plainKeys = useRef<KeyTaker | null>(null);
  // The router review's taker, which is pushed over Health: Escape is its
  // way back, the page's own, and Z the strip's Undo. Made once; it stands
  // where the listener looks only while the review is drawn (below).
  const backNow = useRef(back);
  backNow.current = back;
  const reviewing = useMemo(() => reviewTaker(() => void app.session.get()?.flow.undo(), () => backNow.current()), [app]);
  const reviewKeys = useRef<KeyTaker | null>(null);
  // The screen in front, which takes the keys, under the key map's name for
  // it; null where none does (frontOf).
  const inFrontNow = (): KeyFronted | null => frontOf(route.value.name, streamKeys.current, itemKeys.current,
    { fleet: fleetKeys.current, top: sideKeys.current, screen: sideScreenOf(entry.value), layout: layout.value },
    { history: historyKeys.current, health: plainKeys.current, settings: plainKeys.current, review: reviewKeys.current });
  // The inspector's switch (S11; section 8): off at first, and a tab's own,
  // which no store, URL or entry of the history keeps. The key I and the
  // button in the detail's bar turn it, wherever the inspector is offered:
  // whether it is, is core's to say, of the layout, the route and the
  // window's room as they stand at the press (inspectorOffered). In a window
  // without the room the key is the browser's, no button is drawn and no
  // fourth pane; the switch stays as John left it, and the inspector comes
  // back with the width.
  const inspecting = useSignal(false);
  const turnInspector = (): void => {
    inspecting.value = !inspecting.value;
  };
  const inspectorSwitch: InspectorSwitch = { offered: () => inspectorOffered(layout.value, route.value.name, fits.value), toggle: turnInspector };
  // The navigation at the page's side, shown or hidden (J102; core's
  // navPane.ts): the device's own choice, read before the mount as the
  // theme is and kept at each turn, and the page is right without it. The
  // control at the head of the list turns it wherever the navigation stands
  // at the side, which is from 700; in one column the choice is not
  // offered, changes nothing and is not turned. It has no key of its own:
  // the three lists have theirs, and the palette, whatever the choice.
  const turnNav = (): void => nav.turn(layout.value);
  // The row of the stream the keys act on, as the stream's screen says: the
  // inspector follows it where the detail shows no item.
  const selected = useSignal<string | null>(null);
  // Whether the stream's list reads clear, as its screen last said (StreamScreen's `onClear`).
  const listClear = useSignal(false);
  // Whether the fleet's summary stands beside the list: it stays there, once the list read clear, until he opens something (J201; `glanceStays`).
  const glanceHeld = useRef(false);

  // The session of the pairing in force.
  const session = signalOf(app.session).value;
  // The keys that work on every screen (section 8) are the page's and no
  // screen's. Every press is read through one reader, which holds `G` then a
  // letter between its two presses. What stands over the app, the key map's
  // sheet or the command palette, is core's one record, a pairing's own,
  // which closes at every purge of Positron text: under either only Escape
  // and the palette's two arrows reach the page (ui/keys.ts), and the
  // palette puts its taker where the listener looks for its highlight.
  const reader = useMemo(() => new KeyReader(now), [now]);
  const over = useMemo(() => (session === null ? null : new AppOver<HTMLElement, PaletteTarget>(session.purges, (error) => session.fault(error))), [session]);
  useEffect(() => () => over?.gone(), [over]);
  // A theme chosen in another tab is this tab's at once (the look's
  // addendum, 2.2): the session counts each word of another tab that the
  // settings' record was written, and at each the theme reads it again. What
  // the page then refuses of the theme is the session's fault to tell.
  useEffect(() => session?.settingsHeard.subscribe(() => void theme.reload().catch((error: unknown) => session.fault(error))), [session, theme]);
  const paletteKeys = useRef<PaletteTaker | null>(null);
  // The search field that is owed the focus once the list it stands in is
  // drawn: the History's, where search was asked for from another route.
  const searchOwed = useRef<string | null>(null);
  // Puts the focus in the field of that name, where the page draws it now.
  const focusField = (field: string): void => document.querySelector<HTMLElement>('[data-testid="' + field + '"]')?.focus();
  // Whether a modal dialog stands open in the page, read off the document:
  // a sheet of the screen in front, or one that no taker speaks for, as the
  // reload's question and the approval's are, under which no key is the
  // page's or a screen's (keyDown of ui/keys.ts).
  const modalNow = (): boolean => document.querySelector("dialog[open]") !== null;
  // What the listener is handed of the page at a press, and what an action
  // that is the page's own does (appKey of ui/keys.ts): a sheet opens over
  // the app, with `opener` the control that asked for it, null for a key; a
  // list is shown as its entry of the navigation shows it (navigate), so
  // that its keys return to the list from a side screen that stands on its
  // root; and a search field takes the focus by its name, now where it is
  // drawn and else once its list is.
  const pageNow = (opener: HTMLElement | null): PageKeys => ({
    reader, over, palette: paletteKeys.current, modal: modalNow(), route: route.value.name,
    hands: {
      open: (sheet) => void over?.open(sheet, opener),
      show: (root, focus) => {
        searchOwed.current = focus;
        navigate(root);
      },
      focus: focusField,
    },
  });
  // The watch of his typing (core/app/typing.ts): a key that follows his
  // typing in a field which was taken from under his hands is a letter, and
  // acts on nothing. It is asked of every press before anything reads it,
  // and where it says so the press is kept from the browser and from every
  // screen; and it is told of every pointer that comes down, wherever in the
  // page, before any control hears it: his press ends his typing.
  const typing = useMemo(() => new TypingWatch(now), [now]);
  useEffect(() => {
    const pressed = (): void => typing.acted();
    document.addEventListener("pointerdown", pressed, true);
    return () => document.removeEventListener("pointerdown", pressed, true);
  }, [typing]);
  // The line that says an answer did not go stands until his next act (the
  // flow's `acted`; Strip.tsx): a click anywhere but on the strip, heard
  // before the control it lands on hears it, so that the answer it may give
  // finds the strip free; and a key, below. A click, and no pointer coming
  // down: the finger that begins a scroll is no act.
  useEffect(() => {
    const clicked = (event: MouseEvent): void => {
      if (actedOffTheStrip(event.target, null)) session?.flow.acted(now());
    };
    document.addEventListener("click", clicked, true);
    return () => document.removeEventListener("click", clicked, true);
  }, [session, now]);
  // A press on a control that waits its settle time gives no click, and is
  // never silent (core/app/waitingPress.ts): the page's notice line says
  // that it was not taken, for its 2 s, anew at each such press, as the
  // list's rest rule says its own; nothing else changes.
  useEffect(() => {
    const press = new WaitingPress();
    const down = (event: PointerEvent): void => press.down(event.pointerId, waitingControl(event.target), event.clientX, event.clientY, pressesAControl(event));
    const cancelled = (event: PointerEvent): void => press.cancelled(event.pointerId);
    const up = (event: PointerEvent): void => {
      if (!press.up(event.pointerId, waitingControl(event.target), event.clientX, event.clientY) || session === null) return;
      session.line.set(null);
      session.line.set(notTaken);
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointercancel", cancelled, true);
    document.addEventListener("pointerup", up, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointercancel", cancelled, true);
      document.removeEventListener("pointerup", up, true);
    };
  }, [session]);
  useEffect(() => {
    const down = (event: KeyboardEvent): void => {
      if (typedIntoNothing(typing, event, document.activeElement)) {
        event.preventDefault();
        return;
      }
      if (actedOffTheStrip(event.target, event.key)) session?.flow.acted(now());
      if (keyEvent(event, document.activeElement, inFrontNow(), inspectorSwitch, pageNow(null))) event.preventDefault();
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, [route, over, reader, typing, session, now]);
  // Where an action takes effect, for a key and for the palette alike
  // (actOn of ui/keys.ts): the page's own six here, the inspector's at its
  // switch, and every other at the screen in front. Settings' two buttons
  // come here too, each with itself as the control that asked.
  const dispatch = (action: KeyAction, opener: HTMLElement | null = null): void => {
    actOn(action, inFrontNow(), inspectorSwitch, pageNow(opener));
  };
  // An entry of the palette is taken once the palette has gone from the
  // page: core's record holds what was chosen, and hands it over in the
  // effect of the drawing that drew without the palette, so that the dialog
  // has given the focus back before anything moves it. What taking it comes
  // to is core's (takeEntry): an action comes back here, and a chat or an
  // item hera is asked for arrives only while the page still stands where
  // it stood at the asking.
  const changes = over === null ? 0 : signalOf(over.changes).value;
  useEffect(() => {
    const target = over === null ? null : over.due();
    if (target === null || session === null) return;
    void takeEntry(target, { session, act: (action) => dispatch(action), shownNow: () => standsAt(route.value, entry.value), push }).catch((error: unknown) => session.fault(error));
  }, [over, changes]);
  // What the page shows now, for the watch of updates (9.3): the route,
  // whether something stands over its root, and whether any sheet is open,
  // each read at the asking. The holder answers by this root while it stands.
  useEffect(() => screen.fill(() => screenNow(route.value, entry.value, sheetStands(inFrontNow(), over, modalNow()))), [screen, over]);

  // Whether the heading of the root just gone to is owed the focus: said by a
  // click on an entry, and spent once that root's screen is drawn.
  const headingOwedFocus = useRef(false);
  // A click on an entry of the navigation.
  const go = (root: Root, event: MouseEvent): void => {
    // Any other click is the browser's own: a new tab or a new window (7.8).
    if (!plainClick(event)) return;
    event.preventDefault();
    headingOwedFocus.current = focusesHeading(layout.value, rootOf(route.value.name), root);
    navigate(root);
  };
  // A click on the freshness line of a paired page (C10.2): Health is pushed,
  // with no load, as a screen is pushed over the one shown. Any other click
  // is the browser's own, as on an entry of the navigation.
  const openHealth = (event: MouseEvent): void => {
    if (!plainClick(event)) return;
    event.preventDefault();
    push({ name: "health" }, { v: 1 });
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
  // The search field that was owed the focus takes it once its route's list
  // is drawn, and what is owed is spent either way: a field that is not
  // there then, as under a screen that covers its list, is owed nothing
  // later.
  useEffect(() => {
    const field = searchOwed.current;
    searchOwed.current = null;
    if (field !== null) focusField(field);
  }, [shown]);

  // The strip's Undo (S6.6): the undo of the item's screen whenever one
  // stands, which comes back to the item of the write, though a menu or the
  // filter of the list beside it is open; otherwise that of the screen in
  // front, as Z is (undoTaker of ui/keys.ts); and where no screen takes it,
  // the flow's own.
  const undo = (): void => {
    const taker = undoTaker(itemKeys.current, inFrontNow()?.taker ?? null);
    if (taker === null || !taker.act({ type: "undo" })) void session?.flow.undo();
  };
  // The control beside the strip's line that says an answer did not go: the
  // item of that answer is opened again, as its row's own control opens it,
  // and the line goes with the press (the flow's `opened`, which takes none
  // while the line rests).
  const openNotSent = (): void => {
    const itemId = session?.flow.opened(now()) ?? null;
    if (session === null || itemId === null) return;
    void session.markOpened(itemId);
    const tag = session.stored(itemId)?.tag;
    if (tag !== undefined) push({ name: "item", tag }, { v: 1, item_id: itemId });
  };
  // The stream of the session in force, as it now reads.
  const streamTitle = session === null ? null : signalOf(session.stream.view).value.title;
  // How many items the Inbox lists: the number of its badge and of the page's title (John's word of 2026-12-03).
  const streamListed = session === null ? null : signalOf(session.stream.view).value.listed;
  // How many rows it would list with what a hidden page's listener has brought, while that stands; null otherwise (the session's `hiddenListed`).
  const hiddenListed = session === null ? null : signalOf(session.hiddenListed).value;
  // How many items the list shows, under his filter: what the pane beside the list is cleared by (below).
  const streamShowing = session === null ? null : signalOf(session.stream.view).value.showing;
  // The tag of the item the path names, and the arrival owed to the tag the
  // page was opened at: a link's, whose row the stream arrives at, once (the
  // look's addendum, section 6). It is kept for the page's life, here and not
  // in the stream's screen, which the frame draws anew at each return to the
  // Inbox and when one column becomes two.
  const shownTag = route.value.name === "item" ? route.value.tag : null;
  // The tag the item's screen began its pass at, and the count of passes,
  // by which that screen makes its model (`walked`): the tag is null on
  // every route but an item's, and on an item's never. The path's tag,
  // `shownTag`, is the item's in front once the entry has followed the pass.
  const beganTag = walked.value.tag;
  // John, 2026-12-03 (J126, said again at about 13:25): once he has answered all the Inbox lists, "the screen should
  // be likewise clear." Beside the list, an item's or a chat's screen that still stands when the Inbox lists nothing, with no
  // write of his on its way, is left for the stream's own route, whose pane is empty. Nothing is taken from under
  // what he is writing or from under a screen that covers the item.
  const marksNow = session === null ? null : signalOf(session.flow.marks).value;
  // Whether a write of his is on its way to a hera that is in reach: read as one word, so that the wait below is
  // begun anew only when that changes (the marks are made anew at each try of an answer that waits in the outbox).
  // With hera out of reach a write in its hold stays on its way for as long as she is, and so did the entry beside an
  // empty Inbox (the browser run of 2026-12-03: the last rows answered, then no network): nothing of that write
  // comes back to this pane meanwhile, and it is not waited for.
  const onItsWay = marksNow === null ? null : marksNow.sending.size > 0 && signalOf(app.syncState).value.name === "live";
  const frontId = inFront.value?.id ?? null;
  // Whether the item's screen, its pass ended at his answer to a lone form's question, waits for that form's next question
  // (the item screen's model, `view.awaits`; the lead's ruling of 2026-12-14 on the review of J223's change, F2).
  const awaitsStep = stepAwaited.value;
  // Only a screen the Inbox emptied under: one that stood while the Inbox still listed something. A screen he opened
  // when it was already empty, a row of Read, a chat or an item from the Fleet, a link's item, is his to keep (found
  // in a browser by polish-b, 2026-12-03: such a screen was replaced by the stream 1.5 s after he opened it). The
  // mark is the item's route's, and passes to the screen that takes the front's place there; and a chat he opened
  // from an item, by Chat about this or Chat with the session, is his until he has sent in it and that message is
  // through. Both are core's to say (core/app/emptied.ts), drawing by drawing.
  // It is the list as it shows that counts, here and below: under a filter that hides every row the list reads empty
  // beside the pane as at an empty Inbox, and the pane is cleared alike (the lead's ruling of 2026-12-03). The title
  // and the badge keep the whole number, and the filter's bar says how many it hides.
  const emptied = useRef<EmptiedUnder | null>(null);
  emptied.current ??= new EmptiedUnder();
  const stripNow = session === null ? null : signalOf(session.flow.strip).value;
  const under = emptied.current.drawn({
    onItemRoute: route.value.name === "item", id: frontId, showing: streamShowing, pushedOverAnItem: entry.value.from === "item", strip: stripNow,
    messageWaits: session !== null && frontId !== null && session.flow.messageWaitsFor(frontId),
  });
  useEffect(() => {
    if (session === null || onItsWay === null || layout.value === "one" || route.value.name !== "item" || streamShowing !== 0) return undefined;
    if (!under.had || under.unsent) return undefined;
    // Nothing in front: his own act ended the pass on the last row the Inbox listed. The pane is the stream's at once,
    // whatever is on its way (J206, John's word of 2026-12-09: "I never want to be held waiting while transmission is
    // going on", and of a send that fails, "it can return back to the inbox as something I need to review"). Until
    // that day the empty pane stood under the strip's line through the hold and the delivery, some six seconds, and
    // for good where a new row came to the list meanwhile (the list then shows something, and nothing below runs). A
    // write that hera refuses gives its item back as a row of the list (J100), and the fleet's summary stands beside
    // a list that reads clear from this moment (J201).
    // But for the pane that waits for a lone form's next question: he answered the one row the Inbox listed, a form's
    // question, and that form's next question is to take this pane when hera serves it, some seconds on, so that a
    // lone form does not cost him a press on its row at each question. The item's route is kept until the screen
    // says that it waits no more: the question came, the form ended, or 15 s passed. The fleet's summary (J201) waits
    // as long in that one case.
    if (frontId === null && awaitsStep) return undefined;
    if (frontId === null) {
      toStream();
      return undefined;
    }
    // A write on its way may yet be refused and its item given back to this pane (S5.7), so it is waited for. One that
    // waits in the outbox is not: hera may be out of reach for hours, and the entry stood for as long.
    if (onItsWay) return undefined;
    // A form's question is cleared like any other item (J223): its screen goes on at his answer, and waits for no next
    // step. From 2026-12-03 until that word a form in front was given 16 s, the time its step stood on its own screen.
    let timer: ReturnType<typeof setTimeout>;
    const clear = (): void => {
      // His writing is a text field that has the focus and holds something (viewport.ts, `isWriting`). Until 2026-12-03
      // any focused input held the screen, an empty composer whose caret a sent message leaves in it and a ticked
      // checkbox among them: a chat he had replied in stood beside an empty Inbox for as long as the caret rested there.
      // And he is writing while the watch of his typing says that he types still (core/app/typing.ts, `typingStill`),
      // whatever has the focus: the field he typed in can be taken from the page under his hands, as a chat's composer
      // is when hera marks the chat as one that needs the pane, and the letters he types on are then taken for nothing
      // and reach no field. Until 2026-12-18 the focus alone was asked (audit-53, Q4(b)): the last chat the list
      // showed, marked so while he typed in it, left the list, and the reason's panel that took its composer's place
      // gave way to the empty pane 1.5 s on, in the middle of his sentence. The pane now stands for as long as he
      // types, and goes at the clearing's next look once his typing is over, at a pointer's press of his or after the
      // quiet time with no key: at most the clearing's own time later.
      const writing = isWriting(document.activeElement) || typing.typingStill();
      if (writing) timer = setTimeout(clear, INBOX_ZERO_CLEAR_MS);
      else toStream();
    };
    timer = setTimeout(clear, INBOX_ZERO_CLEAR_MS);
    return () => clearTimeout(timer);
  }, [session, onItsWay, layout.value, route.value.name, streamShowing, frontId, awaitsStep, under.had, under.unsent, typing]);
  const passCount = walked.value.count;
  // The entry follows the pass (the parity plan's decision 7; John's J56).
  // What the item's screen has said of this pass tells which item is in
  // front; where the item's own entry is in front and names another, core
  // says what it is owed (passOwed), and the entry is replaced with that
  // item's path and id (passStep), in the effect of the drawing that knew
  // it: no entry is written, and the pass is the same one, so the item's
  // screen keeps its model. Under a side screen pushed over the item nothing
  // is owed, and the item's entry takes the item the pass came to once that
  // screen has gone. The effect asks again what is owed, of the page as it
  // stands when it runs: a screen pushed over the item since the drawing has
  // put its own entry in front, which is not the item's to replace.
  const owed = passOwed(route.value, entry.value, saidUnder(inFront.value, beganTag, passCount));
  useEffect(() => {
    const owedNow = passOwed(route.value, entry.value, saidUnder(inFront.value, walked.value.tag, walked.value.count));
    if (owedNow === null) return;
    const step = passStep(entry.value, owedNow);
    replaceWithPath(history, step.path, step.state);
    route.value = { name: "item", tag: owedNow.tag };
    entry.value = cleanHistoryState(history.state);
  }, [owed?.tag, owed?.itemId]);
  const link = useMemo(() => new LinkArrival(shownTag), []);
  // The place John comes back to (section 6): under 700 the item's screen
  // stands in the stream's place, so the root keeps the tag of the item last
  // in front there, as a value the item's screen does not clear as it goes,
  // and the next screen of the stream takes it, once.
  const place = useMemo(() => new ReturnPlace(), []);
  // What the Fleet's list keeps between two drawings: its order, the words
  // sought, the open stopped groups and the selected row. A tab's own and a
  // pairing's, kept here and not in the Fleet's screen, which the frame
  // draws anew at each return to the Fleet: none of it reaches a URL, an
  // entry of the history or a store, and a reload begins it anew.
  const fleetKept = useMemo(() => new FleetKept(), [session]);

  // The title carries the count the Inbox entry's badge carries, so that the
  // two agree, first and in parentheses on every route (J224: `(9) Inbox`,
  // `(9) Positron item`; until then it came last, and a Positron item's
  // title had none). After it the words are `Inbox`; and while the item on
  // screen is a Positron item, as its screen has said of the pass in front,
  // and before that as far as the stream's rows say, they are `Positron
  // item` and name no item (P9): core's judgement (positronInFront of
  // routes.ts), which takes nothing that the screen of an earlier pass said
  // for a word of the item in front, so that `Inbox` is not read for the one
  // drawing that opens a Positron item over a personal one. Nor is it under
  // a side screen whose title may name nothing of its session: a session's
  // detail, a steward's and a pane, each from its first drawing and until
  // the fleet has said that the session is no Positron one. The judgement is
  // core's, whole (positronTitled); it follows the fleet's model, and the
  // root is drawn again when the judgement changes, not at each move of the
  // fleet's clock.
  //
  // Nor is `Inbox` read as the pass moves to a Positron item, by Next, J,
  // K or an answer. Such a move begins no new pass and draws the item's
  // screen alone, so the root knows of it only once that screen has said so:
  // it says so as its drawing is committed (ItemScreen.tsx), the root draws
  // again in the same turn, and the title is written here as the root's own
  // drawing is committed, not in an effect after the paint. The browser then
  // paints the Positron item under its title (the whole-branch review's C11).
  //
  // Nor is it as a personal item is opened over a Positron one,
  // from its row, by a card or by the browser's Back. The item's screen is
  // one screen through every pass, and it lets go of the Positron item only
  // after the drawing that begins the new pass has been painted: for that
  // drawing the rows say that a personal item is in front, while the screen
  // in the detail is the Positron item's still. So the judgement is handed
  // what that screen last said it shows, read raw, beside what it said under
  // the pass in front, and holds while that is a Positron item; the screen
  // says that it shows none in the very drawing that lets the item go, and
  // the root draws again in that turn. By the two, an item's screen that
  // has said it shows a Positron item is painted under `Positron item`, whether
  // the page comes to that item or leaves it (held in a browser by
  // e2e/stream.spec.ts: a move of the pass to one, and a row pressed each
  // way between one and a personal item).
  // hera's counts, as they are heard: the badge is given again at each of
  // them (below), and the title has their number where no pairing is in force.
  const counts = signalOf(app.counts).value;
  const itemIsPositron = session !== null && positronInFront(route.value, saidUnder(inFront.value, beganTag, passCount), session.stream.rows, inFront.value);
  const sideTitled = useComputed(() => {
    const pairing = signalOf(app.session).value, onTop = sideScreenOf(entry.value);
    if (pairing !== null && onTop !== null) void signalOf(pairing.fleet.state).value;
    return positronTitled(false, onTop, pairing === null ? null : pairing.fleet);
  });
  void sideTitled.value;
  const positronOnScreen = positronTitled(itemIsPositron, sideScreenOf(entry.value), session === null ? null : session.fleet);
  // The count the title carries, and the tab's icon with it (J228): one number for the two (`carried` of core/app/nav.ts),
  // so that a pinned tab, which shows its icon and no title, says what the title says. Under a hidden page that listens the number is
  // of the rows its listener has made known (`listedCarried`), so that a tab in the background counts what waits now.
  const { title, icon: iconCount } = carried(session !== null, counts, listedCarried(hiddenListed, streamListed), positronOnScreen);
  useLayoutEffect(() => {
    document.title = title;
  }, [title]);
  // The icon is told as the drawing is committed, as the title is, and not after the paint (audit-60, F2; CC-217). A count that leads its row
  // for one drawing that is never painted, as when a Positron row comes to a list that keeps it off (stream/stable.ts, `keptOff`), is put right
  // by the drawing that follows, before any paint: told after the paint, the icon was given that count as the next drawing began, drew it
  // before the paint, and showed one over the title for a frame (read in a browser: `(4) Inbox` under the icon of 5).
  useLayoutEffect(() => {
    icon.set(iconCount);
  }, [icon, iconCount]);
  // And the app badge, the Dock's or a home screen's, is given the same number, as the drawing is committed (J250; CC-224): the app
  // sets the badge to it while a pairing is in force (`titleCarries`), so that the badge says what the title says, and never hera's
  // `badge` (C2.6). A push sets the badge to hera's copy of this number (sw/push.ts; the contracts' C7.10), and does so while the page
  // is hidden and hears nothing of her, so the number is given again each time her counts are heard (`counts`), the number as it then
  // stands: a badge a push left at another number is put right at the page's next sync, though the title's number has not changed.
  useLayoutEffect(() => {
    app.titleCarries(iconCount);
  }, [app, iconCount, counts]);

  // The session's passing line (D14's two, a refusal with no row to sit on,
  // and what became of a `Copy id`, J62) is the page's notice for as long as
  // the session shows it, in the tone core gives the line (passingTone).
  useEffect(() => {
    if (session === null) return undefined;
    let end: (() => void) | null = null;
    const show = (line: string | null): void => {
      end?.();
      end = line === null ? null : notices.showWhile(line, passingTone(line));
    };
    show(session.line.get());
    const unsubscribe = session.line.subscribe(show);
    return () => {
      unsubscribe();
      end?.();
    };
  }, [session, notices]);

  // The undo strip's Undo is never covered (the ruling of 2026-12-01: the
  // strip wins the foot band's one row): while the flow's strip offers its
  // Undo the notice board gives way, and the notice that waits is shown once
  // the Undo has gone (`NoticeBoard.yieldTo`).
  useEffect(() => {
    if (session === null) return undefined;
    const heed = (strip: { undoable: boolean } | null): void => notices.yieldTo(strip !== null && strip.undoable);
    heed(session.flow.strip.get());
    const unsubscribe = session.flow.strip.subscribe(heed);
    return () => {
      unsubscribe();
      notices.yieldTo(false);
    };
  }, [session, notices]);

  // And no notice has its time behind a sheet's scrim (the polish wave's
  // audit 1, row 13): while any sheet stands open, as the one hook that
  // opens a sheet counts them, the board gives way as it does to the Undo,
  // and the notice that waits is shown once the sheet has gone.
  useEffect(() => {
    const heed = (open: number): void => notices.yieldTo(open > 0, "sheet");
    heed(sheetsOpen.get());
    const unsubscribe = sheetsOpen.subscribe(heed);
    return () => {
      unsubscribe();
      notices.yieldTo(false, "sheet");
    };
  }, [notices]);

  const phase = signalOf(app.phase).value;
  const step = signalOf(app.pairing.step).value;
  // The pairing screens stand while the page is unpaired, and over a paired
  // page from a code's offer to the end of its attempt, and while John asked
  // to pair the browser again from a rewound audit's alarm (J51): core's rule.
  const pairing = pairingInFront(phase, step.name, signalOf(app.pairAgain).value);
  // The frame is drawn on a paired page with no pairing screen in front, and
  // the one navigation with it, as the root's first child. Its Health entry
  // carries the count of the device's alarms that stand.
  const framed = !pairing && phase === "paired";
  // Health and Settings take their one key, and the page's own keys act on
  // them, only while the frame stands: on a pairing screen no key is the
  // page's.
  plainKeys.current = framed ? plain : null;
  // The freshness line stands once the page has started: under the list's
  // bar on a paired page, where the frame places it, and at the top of a
  // pairing screen, which places it there. In the frame it is the control
  // that opens Health; on a pairing screen, which can stand over a paired
  // page too, it opens nothing.
  const freshness = phase !== "starting" && <FreshnessLine app={app} now={now} timeZone={timeZone} onOpen={framed ? openHealth : undefined} hidden={covered.value} />;
  // A pairing that failed on a paired page leaves the page as it was, with
  // the failure's line pinned in the list, where the frame places it: the
  // root's grid has no place for a line of its own.
  const failed = framed && step.name === "failed" && <PairFailed line={step.line} />;
  // The undo strip (4.11): on every paired screen from the start, empty
  // while the flow has none, where the frame places it.
  const strip = framed && <Strip session={session} now={now} onUndo={undo} onOpen={openNotSent} />;
  // The link's arrival is told what the paired page shows, before the stream
  // is drawn from it: under 700 its arrival is the item's own screen, and no
  // row's, and a page that shows another item, or none, has left the link.
  // And the place John comes back to is told what the item's screen has in
  // front, while one stands: the stream's screen that is drawn once it has
  // gone takes the last of it.
  if (framed && inFront.value !== null) place.inFront(layout.value === "one", inFront.value.tag);
  if (framed && session !== null) link.shows(layout.value === "one", shownTag);
  // The stream of the session in force, which the frame places in the list.
  // Its selected row is the item in front, where an item's screen says which.
  const stream = framed && session !== null && (
    <StreamScreen app={app} session={session} shownTag={inFront.value === null ? shownTag : inFront.value.tag} link={link} place={place} now={now} timeZone={timeZone} push={pushFromList} hidden={covered.value} layout={layout.value} keys={streamKeys}
      onClear={(clear) => {
        listClear.value = clear;
      }}
      onSelected={(itemId) => {
        selected.value = itemId;
      }} />
  );
  // The fleet at a glance (J158), beside a list that reads clear: in two
  // columns and in three the blank he is left at is the detail's pane, which
  // the page has cleared by then (J138, above), and the summary stands there
  // and not under the list's line, where one column has it (FleetGlance.tsx).
  // On the stream's own route alone: an item's screen, or a screen pushed
  // over the list, has the pane while it stands (Frame.tsx).
  // Once it stands there it stays while he is on the stream's route, though
  // an item comes to the list meanwhile: only his opening of an item, or of
  // another screen, takes the pane from it (J201; `glanceStays` of core).
  if (framed && session !== null) {
    glanceHeld.current = glanceStays(glanceHeld.current, { wide: layout.value !== "one", onStream: route.value.name === "stream", clear: listClear.value });
  }
  const beside = framed && session !== null && glanceHeld.current && <FleetGlance session={session} now={now} timeZone={timeZone} />;
  // The side screen the entry in front names (section 8), a session's
  // detail, a steward's, a topic or a session's pane, around what is pinned
  // under its bar. On the Fleet's route and the stream's the frame gives it
  // the detail; on an item's route the item's screen draws it in its own
  // place, and stays as it is beneath it. A screen it opens is pushed over
  // it at the path the page stands at: on the Fleet's route as a row's
  // screen is, so that the very screen in front gets no second entry, and
  // over an item as the item's own screens are. Each is told which item it
  // stands over, where it stands over one (itemUnder of core): the title of
  // that item's panel on a detail is then the way back to it. The pane opens
  // no screen; it is handed the item whose screen opened it, where the
  // entry's state names one, of which the session reads the pane's host.
  const top = sideScreenOf(entry.value);
  const overHere = (state: JsonValue): void => {
    if (route.value.name === "fleet") push({ name: "fleet" }, state);
    else pushOver(state);
  };
  const side = framed && session !== null && top !== null && ((pinned: ComponentChildren) => {
    switch (top.type) {
      case "pane":
        return <PaneScreen key={topKey(top)} sessionId={top.sessionId} itemId={entry.value.item_id ?? null} session={session} now={now} onBack={back} pinned={pinned} keys={sideKeys} />;
      case "session":
        return <SessionDetail key={topKey(top)} id={top.id} app={app} session={session} state={entry.value} hidden={covered.value} now={now} timeZone={timeZone} size={type.value}
          push={push} over={overHere} onBack={back} under={itemUnder(route.value, inFront.value)} pinned={pinned} keys={sideKeys} />;
      case "steward":
        return <StewardDetail key={topKey(top)} name={top.name} app={app} session={session} state={entry.value} hidden={covered.value} now={now} timeZone={timeZone} size={type.value}
          push={push} over={overHere} onBack={back} under={itemUnder(route.value, inFront.value)} pinned={pinned} keys={sideKeys} />;
      case "topic":
        return <TopicScreen key={topKey(top)} channel={top.channel} app={app} session={session} state={entry.value} hidden={covered.value} now={now} timeZone={timeZone} size={type.value}
          push={push} over={overHere} onBack={back} under={itemUnder(route.value, inFront.value)} pinned={pinned} keys={sideKeys} />;
    }
  });
  // The button that shows and hides the inspector, drawn only where the
  // inspector is offered: it stands in the bar of what the detail holds, the
  // item's screen's or the chat's on an item's route, and the frame's own
  // detail pane's on the stream's.
  const inspectorToggle = framed && inspectorOffered(layout.value, shown, fits.value) && <InspectorToggle on={inspecting.value} onToggle={turnInspector} />;
  // The screen of the item the route names, which the frame gives the detail
  // to, around what it pins there. It is handed the tag its pass began at,
  // the count of passes and the entry's state as they stand (passCounted of
  // ui/keys.ts), and what it says it shows is kept with the tag and the
  // count of this drawing, which are the ones that screen stood under when
  // it said so.
  const handed = passCounted(passCount, entry.value);
  const single = layout.value === "one";
  // The freshness line as the bar of an item's page holds it in one column
  // (J116): its dot and one word, the same control under the same name,
  // which opens Health. Wider, the list beside the item has the line.
  const status = framed && single && <FreshnessLine app={app} now={now} timeZone={timeZone} onOpen={openHealth} bar />;
  const item = framed && session !== null && beganTag !== null && ((pinned: ComponentChildren, room?: ComponentChildren) => (
    <ItemScreen app={app} session={session} tag={beganTag} pass={handed.pass} state={handed.state} hidden={covered.value} now={now} timeZone={timeZone} push={push} over={pushOver} side={side} onBack={back} onGone={toStream} onGaveWay={() => place.gaveWay()}
      onAwaits={(awaits) => { stepAwaited.value = awaits; }}
      onShows={(shown) => {
        inFront.value = shown === null ? null : { ...shown, under: { tag: beganTag, pass: handed.pass } };
      }} pinned={pinned} room={room} status={status} keys={itemKeys} size={type.value} inspector={inspectorToggle} single={single} />
  ));
  // An item's page in one column (J116): the item's own screen or a chat's,
  // in front, each of which has Back in its bar. The root says so, and the
  // navigation at the foot is not drawn there. Under a side screen that
  // stands over the item the root does not say so: that screen is the one
  // every other route draws, with the navigation under it.
  const pushed = single && shown === "item" && item !== false && top === null;
  // The Fleet's list, which the frame places in the list on the Fleet's
  // route, and from 1,100 its four entries in the sidebar.
  const fleet = framed && session !== null && shown === "fleet" && (
    <FleetScreen app={app} session={session} kept={fleetKept} state={entry.value} front={fleetListInFront(layout.value, sideScreenOf(entry.value))} layout={layout.value} now={now} timeZone={timeZone} push={push} onBack={back} keys={fleetKeys} />
  );
  const fleetNav = fleet !== false && layout.value === "three" && <FleetNav />;
  // The History's list, which the frame places in the list on the History's
  // route. A row's screen is pushed as the stream's is. The History is a
  // root, and is handed no way back.
  const historyList = framed && session !== null && shown === "history" && (
    <HistoryScreen session={session} layout={layout.value} hidden={covered.value} now={now} timeZone={timeZone} push={push} keys={historyKeys} />
  );
  // Health's screen, which the frame places in the detail on Health's
  // route. It reads the app's own cells, and is drawn with or without a
  // session; its `Review router` pushes the review over it.
  const healthDetail = framed && shown === "health" && (
    <HealthScreen app={app} session={session} hidden={covered.value} now={now} timeZone={timeZone} push={push} />
  );
  // The router review (S12.1), while the entry in front names it over Health
  // (reviewInFront of core): the frame gives it the detail, in Health's
  // place, around what is pinned under its bar. Its Back is the way back to
  // Health, the entry it was pushed over.
  const reviewOver = framed && session !== null && reviewInFront(shown, entry.value) && ((pinned: ComponentChildren) => (
    <ReviewScreen session={session} hidden={covered.value} now={now} timeZone={timeZone} onBack={back} pinned={pinned} />
  ));
  // Its taker is in front for the keys while it is drawn, and Health's plain one otherwise (frontOf).
  reviewKeys.current = reviewOver === false ? null : reviewing;
  // Settings' screen, which the frame places in the detail on Settings'
  // route. It reads the app's own cells and the theme's, and is drawn with
  // or without a session, whose settings and time log its other parts are of.
  const settingsDetail = framed && shown === "settings" && (
    <SettingsScreen app={app} session={session} theme={theme} hidden={covered.value} now={now} timeZone={timeZone} dispatch={dispatch} />
  );
  // The inspector, while its switch is on where it is offered (inspectorDrawn
  // of core). The inspected item is the one the detail shows, else the
  // stream's selected row's, by the rule that marks one row of the stream as
  // selected (selectedRow), as the session holds it. Which item the detail
  // shows is known in this drawing (inFrontOf of ui/keys.ts): what the item's
  // screen has said of this route and this pass, and until it has, the item
  // the entry in front names, so that the drawing that opens an item
  // inspects that item and not, for a drawing, the row selected before it.
  // The selection is read only while the inspector is drawn, so that a move
  // of it draws the root again only then.
  const inspects = framed && session !== null && inspectorDrawn(inspecting.value, layout.value, shown, fits.value);
  const front = inFrontOf(route.value, entry.value, saidUnder(inFront.value, beganTag, passCount));
  const inspectedId = inspects ? selectedRow(front.itemId, selected.value) : null;
  const inspector = inspects && <Inspector session={session} item={inspectedId === null ? null : session.stored(inspectedId)} top={top} now={now} timeZone={timeZone} />;
  // What stands over the app in this drawing, as core's record says: the
  // key map's sheet or the palette, and neither under the root's cover nor
  // while a pairing screen stands in the frame's place, where the record
  // lets go of it for good. The palette is handed the screen in front under
  // the key map's name, whose keys' actions it lists.
  const standing = over === null ? null : over.drawn(covered.value || !framed);
  // The navigation is hidden where John chose so and it stands at the page's
  // side (navHiddenIn): the root says so, by which the sheet gives its column
  // to the list and the detail and draws neither the navigation nor the
  // pane under it (base.css). The navigation is in the page all the same,
  // the one tree in every layout. Its control stands at the head of the
  // list, which every route draws from 700, and says which way the choice
  // stands.
  const navHidden = navHiddenIn(layout.value, signalOf(nav.hidden).value);
  const navToggle = framed && navChoiceOffered(layout.value)
    && <NavToggle shown={!navHidden} onToggle={turnNav} />;
  return (
    <div class="app" data-testid="app" data-phase={phase} data-layout={layout.value} data-route={shown} data-covered={covered.value ? "true" : undefined} data-type={type.value} data-inspector={inspector === false ? undefined : "true"} data-nav={framed && navHidden ? "hidden" : undefined} data-full={(framed ? fullPane(layout.value, route.value.name, typeof side === "function") : null) ?? undefined} data-pushed={pushed ? "true" : undefined}>
      {framed && <Nav current={rootOf(shown)} badges={session === null ? badges(counts, signalOf(app.alarms).value.length) : { ...badges(counts, signalOf(app.alarms).value.length), stream: streamListed ?? 0 }} onGo={go} />}
      {framed && <Frame notices={notices} layout={layout.value} route={route.value} freshness={freshness} failed={failed} strip={strip} stream={stream} beside={beside} streamTitle={streamTitle} history={historyList} health={healthDetail} review={reviewOver} settings={settingsDetail} item={item} side={side} fleet={fleet} fleetNav={fleetNav} inspector={inspector} inspectorToggle={inspectorToggle} navToggle={navToggle} />}
      {/* A pairing screen has no pane: it is a scroller of its own, which takes the whole of the root. */}
      {pairing && <PairScreen app={app} freshness={freshness} />}
      {standing?.sheet === "keys" && <KeyMapSheet flags={session?.local.get().flags === true} opener={standing.opener} onClose={() => void over?.shut()} />}
      {standing?.sheet === "palette" && session !== null && (
        <Palette session={session} screen={inFrontNow()?.screen ?? null} backGoes={backGoes(route.value.name, entry.value)} opener={standing.opener} now={now} timeZone={timeZone}
          keys={paletteKeys} onChoose={(target) => void over?.choose(target)} onClose={() => void over?.shut()} />
      )}
      {/* The cover is the root's last child in every phase, and is drawn only while the root is covered. */}
      <div class="cover" data-testid="cover" aria-hidden="true">
        <Icon name="mark" size="nav" />
      </div>
    </div>
  );
}
