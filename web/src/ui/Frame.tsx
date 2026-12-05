// The frame of a paired page (the design, section 8; the look-and-feel
// addendum, 3.2): the panes that the layout gives, each a column of the
// app's grid. From 1,100 CSS pixels the sidebar, the list and the detail; from
// 700 the list and the detail; under 700 one pane, the one the route shows.
// A pane is a bar, then its pinned parts, then the one child that scrolls,
// which holds what the pane shows: so a pane scrolls by itself, and the page
// never does. The list's bar, and the one pane's under 700, holds the
// heading of the route's root, which on the stream's root carries the
// stream's counts, and the freshness line stands under it; and under that,
// laid over the scroller's top, the line of a pairing that failed on this
// paired page, while there is one.
//
// The foot band (J95, the owner's ruling of 2026-12-01: a line that shows
// for a moment is shown at the bottom, so that the screen's text does not
// hop up and down as it comes and goes) is on every paired screen: one part
// at the foot of the pane that has it, drawn always, with a line or without,
// which the sheet keeps one height (base.css, `.foot-band`). It holds the
// notice line (4.9) and the undo strip (4.11), and nothing else. Under 700
// it is the last part of the one pane, under the scroller and over the
// navigation; from 700 it is the last part of the detail, and the list has
// none. Until J95 the notice was laid over the top of a pane's scroller,
// the strip over the list's foot under 700, and in a room at the top of a
// detail: each kept the rows and controls still, and each stood where a
// control could stand, or took a room that the eye met as a line hopping
// in and out over the screen's text.
//
// In the list's pane nothing between the bar and the scroller takes room
// that can change: the bar with the heading and the freshness line are one
// line each, whatever their words, and a failed pairing's line is laid over
// the top of the list's scroller by the sheet (base.css, `.col--list`).
//
// Under 700 a detail's pane is the one pane, and has all that the frame
// pins: the frame's own detail pane, where Health and Settings stand, and a
// whole pane, an item's screen, a chat's, a side screen or the review. Each
// holds controls that write under what is pinned, an item's options with its
// context behind, a chat's list, a detail's panels, Health's Acknowledge,
// Settings' own; a failed pairing's line comes with a link, and the
// freshness line's words grow and shrink with each thing that goes amiss.
// In flow above such a screen each of those would move its controls under
// the finger with no drawing of the screen's own. So in a detail's one pane
// the frame hands them in two parts before the scroller, and the sheet
// keeps each from taking room that can change (base.css): the freshness
// line in a room (`freshness-room`), one height always, the line's one
// line, over which a line that wraps lies; and, directly over the scroller,
// one part of no height (`laid-over`) that holds a failed pairing's line,
// which is so laid over the scroller's top. The frame's own pane has the
// band after its scroller; a whole pane is handed the band with those two
// parts, and its own sheet puts the band at the screen's foot, under
// whatever the screen pins there, an item's panel, a chat's composer, a
// detail's buttons. The list's pane keeps the two lines as its own parts,
// which its sheet lays out itself, and from 700 a detail is handed the band
// alone. The roots' entries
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
  // The page's one notice board, whose notice the frame draws in the foot band.
  notices: NoticeBoard;
  layout: Layout;
  route: Route;
  // The freshness line, which the app draws and the frame places. It keeps a clock, and nothing else here does.
  freshness: ComponentChildren;
  // The line of a pairing that failed on this paired page, which the app
  // draws and the frame places; nothing while there is none. It is pinned in
  // the list, and in the one pane under 700, over the scroller: the root's
  // grid has no place for it, and would put it under the navigation at the
  // foot.
  failed?: ComponentChildren;
  // The undo strip, which the app draws and the frame places: once, in the
  // foot band, after the notice.
  strip?: ComponentChildren;
  // The stream's screen, which the app draws and the frame places in the
  // list's scroller; nothing while no pairing's session stands. It keeps
  // listeners and timers, and nothing else here does.
  stream?: ComponentChildren;
  // What the detail holds on the stream's own route, beside the list, where
  // no screen stands over it: the fleet at a glance once the Inbox lists
  // nothing (J158), which the app draws; nothing otherwise, and never in one
  // column, where the list has it.
  beside?: ComponentChildren;
  // The stream's title, inboxTitle's line, whose counts the stream's heading
  // carries after its name; null before a session stands.
  streamTitle?: string | null;
  // The item's screen, on the route `item`: the app draws it, around what the
  // frame pins under a bar, and the frame gives it the detail's pane whole.
  // It is handed `pinned`: in the one pane under 700 the part that holds a
  // failed pairing's line, and the foot band; and the band alone beside a
  // list, which has the others. In the one pane it is handed the freshness
  // line in its room apart, as `room`, and draws it only around a side
  // screen that stands over the item: its own page has the line's dot and
  // word in its bar, and no room under it (J116). Nothing while no
  // pairing's session stands.
  item?: ((pinned: ComponentChildren, room?: ComponentChildren) => ComponentChildren) | false | null;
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
  // The button that hides the navigation at the page's side and shows it
  // again (J102), which the app draws from 700, for the end of the list's
  // bar, beside the heading that says which root is shown; nothing in one
  // column.
  navToggle?: ComponentChildren;
}

// The routes whose screen stands in the detail (section 8's table); every other route's stands in the list.
const IN_DETAIL: readonly Route["name"][] = ["item", "health", "settings"];

// One pane. `head` is what its bar holds, `pinned` what stands between the
// bar and the scroller, `children` what scrolls, and `foot` what stands
// under the scroller: the foot band, in the pane that has it. Without a foot
// the scroller is the pane's last part and takes the bottom inset
// (`scroll--last`); with one the foot does. The list's pane is the sheet's
// grid, in which a failed pairing's line among what is pinned is laid over
// the scroller, and each other part says its row. The detail's pane is the
// base's plain column, in which each pinned part takes its own height: so
// in the one pane the freshness line and a failed pairing's line are handed
// to it in parts whose height no line changes (`overADetail`, below). The
// scroller has a key: what is pinned before it is a fragment in one layout
// and nothing in another, and a `div` without a key takes the place of any
// other such among its siblings, so that a part before the scroller took
// the scroller's place and the screen in it was made anew. The band has a
// key for the same reason.
function Pane(props: { which: "side" | "list" | "detail"; testid: string; head?: ComponentChildren; pinned?: ComponentChildren; foot?: ComponentChildren;
  children?: ComponentChildren }): VNode {
  const footed = props.foot !== undefined && props.foot !== null && props.foot !== false;
  return (
    <section class={"col col--" + props.which} data-testid={props.testid}>
      <header class="bar">{props.head}</header>
      {props.pinned}
      <div key="scroll" class={footed ? "scroll" : "scroll scroll--last"}>{props.children}</div>
      {props.foot}
    </section>
  );
}

export function Frame({ notices, layout, route, freshness, failed, strip, stream, beside, streamTitle, item, fleet, history, health, review, settings, side, fleetNav, inspector, inspectorToggle, navToggle }: FrameProps): VNode {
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
  // What the detail holds: on Settings, Settings' screen; on Health, Health's; on the stream's, what the app hands for beside the list.
  const detail = route.name === "settings" ? settings : route.name === "health" ? health : route.name === "stream" ? beside : null;
  // The foot band (J95), which the frame draws once: the notice line and
  // the undo strip, the two lines of the page that come for a moment and go
  // again, in a room of one height that is there always. In one pane it is
  // that pane's foot; from 700 the detail's.
  const band = (
    <div key="band" class="foot-band" data-testid="foot-band">
      <Notice view={signalOf(notices.view).value} />
      {strip}
    </div>
  );
  // What is pinned under the bar of the list, in every layout: the freshness
  // line, and then a failed pairing's.
  const pinned = (
    <>
      {freshness}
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
  if (layout === "one") {
    // The one pane has all that is pinned, and the band at its foot. Over a
    // detail, whose controls write: the freshness line in its room, and a
    // failed pairing's line in the part that is laid over the scroller,
    // which stands directly before it.
    const room = <div class="freshness-room">{freshness}</div>, laidOver = <div class="laid-over">{failed}</div>;
    const overADetail = (
      <>
        {room}
        {laidOver}
      </>
    );
    // An item's page (J116, John's ruling of 2026-12-02: "On an item page
    // the tab bar is not drawn ... and the freshness state moves into the
    // top bar as a dot and a word"): no room for the line is pinned under
    // its bar, which holds the line's dot and word; the room is handed
    // apart, for a side screen over the item.
    if (route.name === "item" && typeof item === "function") return wholePane((under) => item(under, room), <>{laidOver}{band}</>);
    // A whole pane is handed the band with what is pinned, and its own sheet puts the band at its foot.
    if (whole !== null) return wholePane(whole, <>{overADetail}{band}</>);
    if (IN_DETAIL.includes(route.name)) return <Pane key="own-detail" which="detail" testid="detail" head={heading} pinned={overADetail} foot={band}>{detail}</Pane>;
    // The list's one pane has the two lines as its own parts.
    return (
      <Pane key="list" which="list" testid="list" head={heading} pinned={pinned} foot={band}>
        {route.name === "stream" ? stream : onFleet ? fleet : onHistory ? history : null}
      </Pane>
    );
  }
  // Beside the detail the list keeps the stream while an item is open in it, the Fleet's list on the Fleet's route, and the History on its own.
  const listed = route.name === "stream" || route.name === "item" ? stream : onFleet ? fleet : onHistory ? history : null;
  // The bar of the frame's own detail pane holds the inspector's button, at its end, where the app handed one.
  const toggles = inspectorToggle !== undefined && inspectorToggle !== null && inspectorToggle !== false;
  // The list's bar: the heading, and at its end the navigation's button, where the app handed one.
  const hides = navToggle !== undefined && navToggle !== null && navToggle !== false;
  const listHead = hides ? <>{heading}<div class="bar-actions">{navToggle}</div></> : heading;
  return (
    <>
      {layout === "three" && <Pane which="side" testid="sidebar">{onFleet ? fleetNav : null}</Pane>}
      <Pane key="list" which="list" testid="list" head={listHead} pinned={pinned}>
        {listed}
      </Pane>
      {whole !== null ? wholePane(whole, band) : (
        <Pane key="own-detail" which="detail" testid="detail" head={toggles ? <div class="bar-actions">{inspectorToggle}</div> : undefined} foot={band}>
          {detail}
        </Pane>
      )}
      {layout === "three" && inspector}
    </>
  );
}
