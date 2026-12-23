// What a session's detail, a steward's and a topic's screen are each made of
// (S10.5, S10.6; the design, section 8; the look-and-feel addendum, 3.2),
// written once so that the three draw and act alike: a section under its
// heading, the foot pinned under the screen, and a session's last response;
// and the frame of a screen that is the detail's whole, with its bar; the
// focus's way to the heading and back; where the page stands, for a chat hera opens after a
// wait; and the taker the page's key listener finds.
//
// Every part here draws what core decided (core/side/detailScreens.ts,
// rows.ts) and works out nothing itself; every word is hera's as it stands
// or a member of the lines. What is grey says so twice and never by a colour
// alone: by its attribute, with the muted words of the look, and by the
// words of when it was read. The drawing parts are functions of their props
// and keep nothing; the three hooks keep what only a mounted screen has.
import type { ComponentChildren, RefObject, VNode } from "preact";
import { useEffect, useMemo, useRef } from "preact/hooks";
import type { InboxApp } from "../../core/app/inboxApp";
import type { HistoryState, Route } from "../../core/app/routes";
import type { InboxSession } from "../../core/app/session";
import type { TypeSize } from "../../core/item/answerBar";
import * as L from "../../core/lines";
import { Came } from "../../core/settle";
import type { LastResponseView } from "../../core/side/detailScreens";
import { openerAmong, openerMark, sideScreenOf, topKey } from "../../core/side/screens";
import { FocusReturn } from "../../core/side/visible";
import type { JsonValue } from "../../core/wire/json";
import { sideKey, takerOf } from "../keys";
import type { KeyTaker, SideHands } from "../keys";
import { Button } from "../look/Button";
import type { Busy } from "../look/Button";
import { Reason } from "../look/Reason";
import { useSettled } from "../look/useSettled";
import { Markdown } from "../markdown/Markdown";
import { flag } from "./SessionRow";

// What the page gives every screen that is pushed over another and shows the
// fleet: a session's detail, a steward's and a topic.
export interface SideProps {
  // The app, of which a screen reads the connection alone: whether hera is heard.
  app: InboxApp;
  // The session of the pairing in force, whose fleet the screen shows.
  session: InboxSession;
  // What the entry in front holds, as it may be trusted: this screen's own state.
  state: HistoryState;
  // Whether the page is hidden, and the root covered: no sheet is drawn over the screen meanwhile.
  hidden: boolean;
  // The page's clock, in milliseconds since 1970.
  now: () => number;
  // The zone the screen shows its times in.
  timeZone: string;
  // The size of type the page is read at, which a panel is laid out for.
  size: TypeSize;
  // Pushes the screen of another route: a chat's, and an item's own.
  push: (route: Route, state: JsonValue) => void;
  // Pushes a screen over this one, at the path the page stands at, whose state is what may be kept of `state`.
  over: (state: JsonValue) => void;
  // The way back to the screen under this one.
  onBack: () => void;
  // The tag of the item this screen stands over, on an item's route while the item's screen under it shows that item; null elsewhere (itemUnder of core/side/screens.ts).
  under: string | null;
  // What the frame pins under the bar: the freshness line, the notice and the strip in the one pane under 700, and the strip alone beside a list.
  pinned?: ComponentChildren;
  // Where the page's key listener finds the side screen on top: the screen puts itself there while it stands.
  keys: { current: KeyTaker | null };
}

export interface SideFrameProps {
  // Which screen it is, by its test id.
  testid: string;
  // What the screen is of, by its identifier: a session's id, a steward's name or a topic's channel.
  sessionId?: string;
  steward?: string;
  topic?: string;
  // The session is a Positron one, as the fleet lists it.
  positron?: boolean;
  // The screen's heading, as core gives it.
  title: string;
  // Where the screen finds its heading once it is drawn.
  heading?: RefObject<HTMLHeadingElement>;
  onBack: () => void;
  // The screen has just come, and takes no press for its settle time (useArriving, below).
  arriving?: boolean;
  // A control at the bar's end; nothing for a screen with none.
  act?: ComponentChildren;
  // What the frame pins under the bar.
  pinned?: ComponentChildren;
  // What is pinned at the screen's foot; nothing for a screen with no control there.
  foot?: ComponentChildren;
  // What stands over the screen: a sheet.
  sheet?: ComponentChildren;
  // What scrolls.
  children?: ComponentChildren;
}

// A screen that is the detail's whole: its bar, with the way back, the
// heading, which a script can give the focus, and the screen's own control
// at its end, where it has one; what the frame pins; the one
// scroller; and the foot, pinned under it. The scroller is the screen's last
// part where there is no foot, and takes the bottom inset then.
//
// While it is `arriving` the screen says `data-waits`, the mark of ground
// that waits (ui/look/waitingControl.ts), and the sheet takes the pointer
// from its own three parts, the bar, the scroller and the foot (side.css):
// a press anywhere on them is a press on the screen's ground, which acts on
// nothing, and the page's root says of it that it was not taken. What the
// frame pins, the freshness line and the foot band with the strip's Undo,
// is no part of the screen and takes a press as ever; and so does a key.
export function SideFrame(props: SideFrameProps): VNode {
  return (
    <div class="side" data-testid={props.testid} data-session={props.sessionId} data-steward={props.steward} data-topic={props.topic}
      data-positron={flag(props.positron === true)} data-waits={flag(props.arriving === true)}>
      <header class="bar">
        <Button variants={["icon", "quiet"]} icon="back" name={L.back} testid="detail-back" onClick={props.onBack} />
        <h1 class="bar-title" data-testid="detail-title" tabindex={-1} ref={props.heading}>{props.title}</h1>
        {props.act}
      </header>
      {props.pinned}
      <div class={props.foot === undefined ? "scroll scroll--last side-scroll" : "scroll side-scroll"}>{props.children}</div>
      {props.foot}
      {props.sheet}
    </div>
  );
}

// Whether the screen that calls it has just come: true for the settle time
// from the screen's making, by the page's clock `now`, which core keeps
// (Came of core/settle.ts), and the screen is drawn once more when it is
// over. A side screen is made anew for each thing it shows (App.tsx keys it
// by topKey), so each coming waits.
export function useArriving(now: () => number): boolean {
  const came = useMemo(() => new Came(now), []);
  useSettled(() => came.waitsFor());
  return came.waitsFor() !== null;
}

// `children` under the heading `title`, in the label style.
export function DetailSection({ title, children }: { title: string; children?: ComponentChildren }): VNode {
  return (
    <section class="side-section">
      <h2 class="label">{title}</h2>
      {children}
    </section>
  );
}

// The line a detail shows over its sections: why its last read failed, hera's reason or the connection's line, as it stands.
export function DetailLine({ line, testid }: { line: string | null; testid: string }): VNode | null {
  return line === null ? null : <p class="quote" data-tone="attention" role="status" data-testid={testid}>{line}</p>;
}

// The foot of a detail (S10.6): Pane, where the screen has one, and Chat,
// pinned under the scroller on the look's panel. Chat leads to the chat's
// own screen and its composer: a detail has no field of its own.
//
// Each is drawn only where it can be pressed (John's rule, J123 and J141: a
// control he cannot use is not drawn): where the screen hands its press.
// Until the fleet has listed what the detail shows it hands none, and
// `line` stands in their place: that hera's list is
// waited for, or that hera lists the session or the steward no longer
// (core's `footLine`). While it stands, the room of each control that the
// listing would bring is kept, laid out and neither seen nor reachable, so
// that the listing's coming moves nothing of the foot or of what scrolls
// over it. A steward that is listed and has no session has no Chat, no line
// and no room: the screen draws no foot for it (StewardDetail.tsx).
//
// In one column the foot stands where the lowest rows of the Fleet's list
// stood a frame before, so both are drawn busy, and take nothing, while
// `waits`: the detail's controls wait, its first drawing among it, or a
// write or an opening of the detail's is under way. A wait that is only the
// controls' settle time is drawn as ready (Button.tsx, `settling`). Each
// press is handed on with its event, whose count core judges
// (`DetailPanels.mayOpen`).
export function DetailFoot({ pane, chat, line, waits }: { pane?: ((event: MouseEvent) => void) | null; chat: ((event: MouseEvent) => void) | null; line: string | null;
  waits: Busy }): VNode {
  // The room of a control that is not offered, while the line says that its listing may yet come.
  const room = (control: VNode): VNode | null => (line === null ? null : <span class="kept-room" aria-hidden="true" inert>{control}</span>);
  return (
    <footer class="panel">
      <Reason id="detail-foot-reason" reason={line} testid="detail-foot-reason" />
      <div class="side-foot">
        {pane === null && room(<Button icon="pane" disabled>{L.pane}</Button>)}
        {pane !== null && pane !== undefined && <Button icon="pane" testid="detail-pane" busy={waits} onClick={pane}>{L.pane}</Button>}
        {chat === null ? room(<Button variants={["primary"]} icon="chat" disabled>{L.chatAction}</Button>)
          : <Button variants={["primary"]} icon="chat" testid="detail-chat" busy={waits} onClick={chat}>{L.chatAction}</Button>}
      </div>
    </footer>
  );
}

// A session's last response (S10.6), as core read it of its detail: under
// its heading, with its time, the text through Markdown where hera says it
// is and else as it stands, in the pane's face; `as of` over a text that is
// grey; and the line of a cut under one hera cut. A session hera read that
// has said nothing reads that one line, under no heading. Its parts are
// named after `testid`: a detail's own are `last-response`, and the
// inspector, which may stand beside a detail of the same session, gives its
// own. `markdown` is what the screen made of a Markdown text before, where
// it keeps that (core's LastResponseDrawn): it is drawn in the Markdown's
// place, the very element, so that a drawing which changes nothing of the
// text draws nothing of it again; a screen that hands none has the text
// read here.
export function LastResponse({ view, origin, testid = "last-response", markdown }: { view: LastResponseView; origin: string; testid?: string; markdown?: ComponentChildren }): VNode {
  if (view.text === null) return <p class="row-host" data-testid={testid + "-none"}>{view.heading}</p>;
  return (
    <section class="side-section">
      <h2 class="label" data-testid={testid + "-heading"}>{view.heading}</h2>
      {view.asOf !== null && <p class="row-mark" data-testid={testid + "-as-of"}>{view.asOf}</p>}
      <div class={view.grey ? "item-context row-host" : "item-context"} data-testid={testid} data-format={view.markdown ? "markdown" : "plain"}
        data-grey={flag(view.grey)}>
        {view.markdown ? markdown ?? <Markdown text={view.text} origin={origin} /> : <pre class="mono">{view.text}</pre>}
      </div>
      {view.cut && <p class="row-mark" data-testid={testid + "-cut"}>{L.lastResponseCut}</p>}
    </section>
  );
}

// The focus (the design, section 8): a screen that opens moves it to its
// heading, without scrolling; and when the screen goes, Back returns it to
// the row or the control that opened it. That control is the one that had
// the focus as the screen opened. The screen under this one is often drawn
// anew meanwhile, in one column always, so the control is found again by
// what it says of itself where its element has gone (openerMark and
// openerAmong of core/side/screens.ts), once the drawing that took this
// screen away is done. The focus is left alone where something else has
// taken it by then, and where another side screen stands in this one's
// place, a row opened beside it or a screen pushed over it: that screen's
// own heading takes the focus.
//
// Where the focus goes is core's to say (FocusReturn of
// core/side/visible.ts): this hook hands it the control that had the focus
// as the screen opened, with what that says of itself, and, when the screen
// has gone, what the page shows by then; and puts the focus where it says.
export function useHeadingFocus(heading: RefObject<HTMLElement>): void {
  useEffect(() => {
    const active = document.activeElement;
    const opener = new FocusReturn(active instanceof HTMLElement ? { control: active, mark: openerMark(active) } : null);
    heading.current?.focus({ preventScroll: true });
    return () => {
      if (!opener.owed) return;
      queueMicrotask(() => {
        const held = document.activeElement;
        const back = opener.to({ taken: held !== null && held !== document.body, sideStands: document.querySelector(".side") !== null, drawn: (control) => control.isConnected });
        if (back === null) return;
        const again = back.type === "control" ? back.control : openerAmong(document.querySelectorAll<HTMLElement>("[data-testid]"), back.mark);
        again?.focus({ preventScroll: true });
      });
    };
  }, [heading]);
}

// Where the page stands, as the screen was last drawn: the name of what the
// entry in front shows on top (topKey), and null once the screen has gone. A
// chat or an item that hera is asked for is pushed only where the page still
// stands where it was asked (chatArrives).
export function useShownNow(state: HistoryState): () => string | null {
  const standing = useRef<{ state: HistoryState } | null>(null);
  standing.current = { state };
  useEffect(() => () => {
    standing.current = null;
  }, []);
  return () => (standing.current === null ? null : topKey(sideScreenOf(standing.current.state)));
}

// The record of a screen that has no sheet and no menu of its own, the
// Fleet's list, the pane and a topic: nothing ever stands over it.
export const NOTHING_OVER = { covers: (): boolean => false };

// The page's key listener finds this screen for as long as it stands, and
// always its latest drawing's hands (section 8; S11). What a key comes to is
// plain code's to say (sideKey of ui/keys.ts); `over` is the screen's record
// of what stands over it, read at each press, under which only Escape and a
// sheet's send key reach the screen. No answer is armed on a side screen.
export function useSideKeys(keys: { current: KeyTaker | null }, over: { covers: () => boolean }, hands: SideHands): void {
  const taking = useRef(hands);
  taking.current = hands;
  useEffect(() => {
    const taker = takerOf(over, { armed: () => false, act: (action) => sideKey(action, taking.current) });
    keys.current = taker;
    return () => {
      if (keys.current === taker) keys.current = null;
    };
  }, [keys, over]);
}
