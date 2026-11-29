// The frame of a paired page (the design, section 8; the look-and-feel
// addendum, 3.2): the panes that the layout gives, each a column of the
// app's grid. From 1,100 CSS pixels the sidebar, the list and the detail; from
// 700 the list and the detail; under 700 one pane, the one the route shows.
// A pane is a bar, then its pinned parts, then the one child that scrolls,
// which holds what the pane shows: so a pane scrolls by itself, and the page
// never does. The list's bar, and the one pane's under 700, holds the
// heading of the route's root, which on the stream's root carries the
// stream's counts, and the freshness line stands under it;
// directly under that, the notice line (4.9), which is there from the start
// and takes no room while it is empty; and under that, the line of a pairing
// that failed on this paired page, while there is one. The undo strip (4.11)
// is on every paired screen, and takes no room while it is empty: under 700
// it is among what is pinned in the one pane, which on an item is the top of
// the item; from 700 it stands at the top of the detail column, under that
// column's bar, and the list has none.
//
// In the frame's own detail pane, where Health and Settings stand, the strip
// is handed inside a room (`strip-room`), a part that is drawn always, with
// a strip or without, which the sheet keeps one height (base.css): those
// screens' controls write, a quick reply's Remove and Move at once and with
// no undo, and a strip that took its own room above their scroller would
// move each of them under the finger as it came, stepped and went, with no
// drawing of the screen's own (W5's fix wave, X13). Under 700 the room
// stands there under the freshness line's (below). A whole pane, an item's
// screen, a side screen or the review, is handed the strip as it is and
// keeps a room in its own sheet; the list's pane keeps the strip as its own
// child (below).
//
// In the list's pane neither of the two takes room from the list, with
// words or without, and neither does a failed pairing's line: the sheet lays
// the notice and that line over the top of the list's scroller and the strip
// over its foot, where the scroller keeps a room for it always (base.css,
// `.col--list`). Each of them comes, changes and goes while rows can be
// pressed, and a part that took its room over the scroller would move every
// row under the finger at each step, with no drawing of the list and so no
// wait of the list's stillness. What stands above the list's scroller for
// good, its bar with the heading and the freshness line, the sheet holds to
// one line whatever its words. So the frame puts no part between the list's
// bar and its scroller whose height can change while the list stands, but
// through that sheet.
//
// Under 700 a detail's pane is the one pane, and has all that the frame
// pins: the frame's own detail pane, where Health and Settings stand, and a
// whole pane, an item's screen, a chat's, a side screen or the review. Each
// holds controls that write under what is pinned, an item's options with its
// context behind, a chat's list, a detail's panels, Health's Acknowledge,
// Settings' own; and the notice comes and goes by itself, a failed pairing's
// line comes with a link, and the freshness line's words grow and shrink
// with each thing that goes amiss. In flow above such a screen each of those
// would move its controls under the finger with no drawing of the screen's
// own. So in a detail's one pane the frame hands them in two parts, and the
// sheet keeps each from taking room that can change (base.css): the
// freshness line in a room (`freshness-room`), one height always, the
// line's one line, over which a line that wraps lies; then the strip, in its
// own room in the frame's own pane; and last, directly over the scroller,
// one part of no height (`laid-over`) that holds the notice and a failed
// pairing's line, which are so laid over the scroller's top. The list's pane
// keeps the three as its own parts, which its sheet lays out itself, and
// from 700 a detail is handed the strip alone. The roots' entries
// are not here: they are the one navigation's (Nav.tsx), which the app draws
// beside the frame, so the sidebar holds only what a root puts there, which
// is nothing yet. The list's scroller holds the stream on the routes
// `stream` and `item`; in one column the stream is the route `stream`'s
// pane. An item's screen is the detail's whole: it draws its own bar
// and has its own scroller over its pinned panel, so the frame gives it the
// pane and what it pins there, the strip among it, and draws no bar of its
// own over it. On the Fleet's route the list's scroller holds the Fleet's
// list, which the app draws; from 1,100 the sidebar holds the Fleet's four
// entries; and a side screen that stands on top of the Fleet, a session's
// detail, a steward's, a topic or the pane, is given the detail whole as an
// item's screen is, and in one column the one pane in the list's place. So
// is one that stands on top of the stream. On an item's route the item's
// screen has the detail, and draws a side screen over itself. On the
// History's route the list's scroller holds the History, which the app
// draws; in one column it is the one pane, and from 700 the detail beside
// it holds nothing. On Health's route the detail's scroller holds Health,
// which the app draws; in one column it is the one pane, and from 700 the
// list beside it holds nothing under its heading and the freshness line.
// The router review, which is pushed over Health, is given the detail whole
// on Health's route, as a side screen is on the Fleet's, and in one column
// the one pane; Health is not drawn under it. On Settings' route the
// detail's scroller holds Settings, which the app draws, as it holds Health
// on Health's, with nothing in the list beside it from 700.
//
// From 1,100 the inspector (S11) is a fourth pane, after the detail, while
// the app draws it: the frame places it and draws nothing of it. And the
// button that shows and hides it stands in the bar of what the detail holds:
// an item's screen and a chat's draw it in their own bars, and the frame in
// the bar of its own detail pane, which on the stream's route is otherwise
// empty.
import type { ComponentChildren, VNode } from "preact";
import type { Layout } from "../core/app/layout";
import { NAV, rootOf } from "../core/app/nav";
import type { Route } from "../core/app/routes";
import type { NoticeBoard } from "../core/notice";
import { titleRest } from "../core/stream/screen";
import { signalOf } from "./cells";
import { Notice } from "./look/Notice";
import { RootHeading } from "./look/RootHeading";

export interface FrameProps {
  // The page's one notice board, whose notice the frame draws under the freshness line, and in a detail's one pane over the scroller.
  notices: NoticeBoard;
  layout: Layout;
  route: Route;
  // The freshness line, which the app draws and the frame places. It keeps a clock, and nothing else here does.
  freshness: ComponentChildren;
  // The line of a pairing that failed on this paired page, which the app
  // draws and the frame places; nothing while there is none. It is pinned in
  // the list, and in the one pane under 700, over the scroller, after the
  // notice: the root's grid has no place for it, and would put it under the
  // navigation at the foot.
  failed?: ComponentChildren;
  // The undo strip, which the app draws and the frame places: once, in the
  // one pane under 700 and in the detail from there.
  strip?: ComponentChildren;
  // The stream's screen, which the app draws and the frame places in the
  // list's scroller; nothing while no pairing's session stands. It keeps
  // listeners and timers, and nothing else here does.
  stream?: ComponentChildren;
  // The stream's title, inboxTitle's line, whose counts the stream's heading
  // carries after its name; null before a session stands.
  streamTitle?: string | null;
  // The item's screen, on the route `item`: the app draws it, around what the
  // frame pins under a bar, and the frame gives it the detail's pane whole.
  // It is handed `pinned`: in the one pane under 700 the freshness line in
  // its room, the strip, and the part that holds the notice and a failed
  // pairing's line; and the strip alone beside a list, which has the others.
  // Nothing while no pairing's session stands.
  item?: ((pinned: ComponentChildren) => ComponentChildren) | false | null;
  // The Fleet's list, which the app draws and the frame places in the list's
  // scroller on the Fleet's route; nothing while no pairing's session stands.
  fleet?: ComponentChildren;
  // The History's list, which the app draws and the frame places in the
  // list's scroller on the History's route; nothing while no pairing's
  // session stands.
  history?: ComponentChildren;
  // Health's screen, which the app draws and the frame places in the
  // detail's scroller on Health's route; nothing while none is handed.
  health?: ComponentChildren;
  // The router review, on Health's route while it is pushed over Health: the
  // app draws it, around what the frame pins under a bar, and the frame
  // gives it the detail's pane whole, in Health's place; under 700 it takes
  // the one pane. Nothing while it is not in front.
  review?: ((pinned: ComponentChildren) => ComponentChildren) | false | null;
  // Settings' screen, which the app draws and the frame places in the
  // detail's scroller on Settings' route; nothing while none is handed.
  settings?: ComponentChildren;
  // The side screen on top of the Fleet or of the stream, on the Fleet's
  // route and the stream's: the app draws it, around what the frame pins
  // under a bar, and the frame gives it the detail's pane whole, as it gives
  // an item's screen; under 700 it takes the one pane, in the list's place.
  // Nothing while none is on top.
  side?: ((pinned: ComponentChildren) => ComponentChildren) | false | null;
  // The Fleet's own entries, which the app draws and the frame places in the
  // sidebar's scroller, from 1,100 on the Fleet's route.
  fleetNav?: ComponentChildren;
  // The inspector, the fourth pane, which the app draws while its switch is
  // on where it is offered, and the frame places after the detail from
  // 1,100; nothing otherwise.
  inspector?: ComponentChildren;
  // The button that shows and hides the inspector, which the app draws where
  // the inspector is offered, for the bar of the frame's own detail pane;
  // nothing elsewhere.
  inspectorToggle?: ComponentChildren;
}

// The routes whose screen stands in the detail (section 8's table); every other route's stands in the list.
const IN_DETAIL: readonly Route["name"][] = ["item", "health", "settings"];

// One pane. `head` is what its bar holds, `pinned` what stands between the
// bar and the scroller, and `children` what scrolls. No screen has a pinned
// part at its foot yet, so the scroller is the pane's last and takes the
// bottom inset. The list's pane is the sheet's grid, in which the notice and
// the strip among what is pinned are laid over the scroller, and each other
// pinned part says its row. The detail's pane is the base's plain column,
// in which each pinned part takes its own height: so the strip is handed to
// it inside its room (`roomed`, below), whose height no step of the strip
// changes, and never as the pane's own child; and so are, in the one pane,
// the freshness line and the lines that pass (`overADetail`, below). The
// scroller has a key: what is pinned before it is a fragment in one layout
// and the strip's room, a `div`, in another, and a `div` without a key
// takes the place of any other such among its siblings, so that the room
// took the scroller's and the screen in it was made anew.
function Pane(props: { which: "side" | "list" | "detail"; testid: string; head?: ComponentChildren; pinned?: ComponentChildren; children?: ComponentChildren }): VNode {
  return (
    <section class={"col col--" + props.which} data-testid={props.testid}>
      <header class="bar">{props.head}</header>
      {props.pinned}
      <div key="scroll" class="scroll scroll--last">{props.children}</div>
    </section>
  );
}

export function Frame({ notices, layout, route, freshness, failed, strip, stream, streamTitle, item, fleet, history, health, review, settings, side, fleetNav, inspector, inspectorToggle }: FrameProps): VNode {
  // The heading of the route's root, by the label its entry in the navigation
  // shows. The pairing route is no root's, and has none. The stream's root
  // has its own test id, and after its name what follows the name in the
  // stream's title: the unread count, and each unreachable host's.
  const root = rootOf(route.name);
  const label = NAV.find((entry) => entry.root === root)?.label;
  const rest = typeof streamTitle === "string" ? titleRest(streamTitle) : null;
  const heading = label === undefined ? null
    : root === "stream" ? <RootHeading name={label} rest={rest} testid="stream-title" />
    : <RootHeading name={label} />;
  // What the detail holds: on Settings, Settings' screen; on Health, Health's.
  const detail = route.name === "settings" ? settings : route.name === "health" ? health : null;
  // The notice line, which the frame draws once, in the pane that has what is pinned.
  const notice = <Notice view={signalOf(notices.view).value} />;
  // What is pinned under the bar of the list, in every layout: the freshness
  // line, directly under it the notice line, and then a failed pairing's.
  const pinned = (
    <>
      {freshness}
      {notice}
      {failed}
    </>
  );
  // The detail as a screen of its own fills it: the pane, and in it the
  // screen whole. An item's screen on the item's route; on the Fleet's and
  // the stream's, the side screen on top of the list; on Health's, the
  // router review pushed over Health. The pane has a key, one in every
  // layout: in one pane it is all that the frame draws, and beside a list it
  // is the third of the frame's places, two of which hold nothing at a width
  // of two panes. Preact gives a child that has no key the empty place of its
  // own index and makes it anew, and looks for one that has a key wherever
  // it stood. So a window narrowed from two panes to one keeps the screen
  // that stands, and with an item's screen the sheet that is open over it
  // (the native runbooks' rows D.22 and L.10, which the parity pass's Task 37
  // found wanting at that one step). The list's pane and the frame's own
  // detail pane are places of the same kind, and each has a key of its own,
  // the same in every layout, for the same reason: without one the list's
  // pane was made anew from two panes to one, and took the sidebar's place
  // or lost its own to it between three panes and one, and with it went the
  // stream's picks and its sheet, the History's search and Settings'
  // half-typed quick reply (the whole-branch review's U2).
  const onFleet = route.name === "fleet", onHistory = route.name === "history";
  const whole = route.name === "item" && typeof item === "function" ? item
    : (onFleet || route.name === "stream") && typeof side === "function" ? side
    : route.name === "health" && typeof review === "function" ? review : null;
  const wholePane = (screen: (pinned: ComponentChildren) => ComponentChildren, under: ComponentChildren): VNode => (
    <section key="detail" class="col col--detail" data-testid="detail">
      {screen(under)}
    </section>
  );
  // The strip in its room, for the frame's own detail pane: the room is drawn
  // always, with a strip or without, and holds the strip and nothing else.
  const roomed = <div class="strip-room">{strip}</div>;
  if (layout === "one") {
    // The one pane has all that is pinned. Over a detail, whose controls
    // write: the freshness line in its room; the strip, as it is in a whole
    // pane and in its room in the frame's own detail pane; and the notice
    // and a failed pairing's line in the part that is laid over the
    // scroller, which stands directly before it.
    const overADetail = (room: boolean): ComponentChildren => (
      <>
        <div class="freshness-room">{freshness}</div>
        {room ? roomed : strip}
        <div class="laid-over">
          {notice}
          {failed}
        </div>
      </>
    );
    if (whole !== null) return wholePane(whole, overADetail(false));
    if (IN_DETAIL.includes(route.name)) return <Pane key="own-detail" which="detail" testid="detail" head={heading} pinned={overADetail(true)}>{detail}</Pane>;
    // The list's one pane has the three lines as its own parts, and the strip the last of what is pinned.
    return (
      <Pane key="list" which="list" testid="list" head={heading} pinned={<>{pinned}{strip}</>}>
        {route.name === "stream" ? stream : onFleet ? fleet : onHistory ? history : null}
      </Pane>
    );
  }
  // Beside the detail the list keeps the stream while an item is open in it, the Fleet's list on the Fleet's route, and the History on its own.
  const listed = route.name === "stream" || route.name === "item" ? stream : onFleet ? fleet : onHistory ? history : null;
  // The bar of the frame's own detail pane holds the inspector's button, at its end, where the app handed one.
  const toggles = inspectorToggle !== undefined && inspectorToggle !== null && inspectorToggle !== false;
  return (
    <>
      {layout === "three" && <Pane which="side" testid="sidebar">{onFleet ? fleetNav : null}</Pane>}
      <Pane key="list" which="list" testid="list" head={heading} pinned={pinned}>
        {listed}
      </Pane>
      {whole !== null ? wholePane(whole, strip ?? null) : (
        <Pane key="own-detail" which="detail" testid="detail" head={toggles ? <div class="bar-actions">{inspectorToggle}</div> : undefined} pinned={roomed}>
          {detail}
        </Pane>
      )}
      {layout === "three" && inspector}
    </>
  );
}
