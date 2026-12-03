// The pane's screen (S6.9; C3.2; the design, 7.8 and section 8; the
// look-and-feel addendum, 4.14): a session's pane as hera captured it, read
// again every 2 s by one view of the device, and never written. PaneView.swift,
// carried, with what only the page has: one view for the device, the
// other-window line and Show it here. Its bar has the way back, the heading,
// which names the session beside `Pane` (below), and Copy, the command that
// attaches a terminal to the session, which reads what became of the copy
// for a moment after it (below); under what the frame pins
// stand the time of the capture, the view's one line, why the last read
// failed or that the page is idle, and the pane's box. Nothing is typed into
// the session from here: the screen has no field.
//
// Pane text is text (P1): it reaches the page as the one text of the one
// `pre`, as core drew it (paneDrawn of core/side/pane.ts), and through
// nothing that would read it as markup, as Markdown or as a link.
//
// What is drawn is core's (core/side/paneScreen.ts), and so is every read:
// this file reads the model's view and decides nothing. It keeps what only a
// screen has, and tells the model what the screen sees:
//
// - the session's one model of this pane in the tab, taken while the screen
//   stands and given back when it goes (the session's openPane and
//   closePane): the screen makes no model and names no client;
// - whether it is shown: on top, and the page may show text (the session's
//   `shows`), told again at each change of either and at each purge. A hidden
//   page, an idle purge and a screen that has gone each end the reads, let
//   the device's one lock go and drop the text, and the return begins them
//   again;
// - where the box stands against its foot (PaneFoot, below), by core's rule
//   (staysAtFoot);
// - what Copy says (John's decision J46): the record of core
//   (core/side/copySaid.ts) is this screen's, made on the page's clock; the
//   press hands it the write, the button reads its word, `Copied` or `Could
//   not copy.` for about 2 seconds and `Copy` otherwise, and the screen is
//   drawn again at each outcome and once the word has had its time. The
//   button is the same one meanwhile and takes a press;
// - what the heading names (John's decision J63): `Pane`, a space and the
//   name core gives of the session (paneSessionName of
//   core/side/detailScreens.ts), which is the session's own name as the
//   fleet's row has it, and `Positron item` for a Positron session and until
//   the fleet has said that the session is none, by the judgement the page's
//   own title follows. It is read of the fleet's model in each drawing, and
//   nothing is asked of hera for it. The name is drawn in the heading alone,
//   in the heading's own weight and colour, and the look cuts the one line
//   at its end, so that `Pane` always shows;
// - the keys (section 8; S11): Escape goes back, and Z is the strip's Undo.
//   The screen has no chat and no pane to open, starts no write, and has no
//   sheet.
//
// The body alone, the text without the bar, is PaneBody, which the
// inspector draws.
import { useSignal } from "@preact/signals";
import type { ComponentChildren, RefObject, VNode } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef } from "preact/hooks";
import type { InboxSession } from "../../core/app/session";
import * as L from "../../core/lines";
import { Cell } from "../../core/observe";
import { CopySaid } from "../../core/side/copySaid";
import { paneSessionName } from "../../core/side/detailScreens";
import { staysAtFoot } from "../../core/side/pane";
import type { PaneScreenModel, PaneScreenView, PaneTurn } from "../../core/side/paneScreen";
import { copyText } from "../../ports";
import { Icon } from "../Icon";
import { signalOf } from "../cells";
import type { KeyTaker } from "../keys";
import { Button } from "../look/Button";
import { describedBy } from "../look/Reason";
import { useSettled } from "../look/useSettled";
import { useHeadingFocus, useSideKeys } from "./DetailParts";
import { flag } from "./SessionRow";

// The pane's screen has no sheet: nothing ever stands over it.
const NOTHING_OVER = { covers: (): boolean => false };

// The pane's box as the foot's record reads and moves it: where it is
// scrolled to, how much of its text it shows, and how tall that text is. An
// element of the page is one.
export interface PaneBox { scrollTop: number; readonly clientHeight: number; readonly scrollHeight: number }

// Where the pane's box stands against its foot, where a terminal's prompt
// is (S6.9; the addendum, 4.14). The box opens at its foot. When its text or
// its own size changes it is put at its foot again only if it stood there
// when it last said where it stands, by core's rule (staysAtFoot); otherwise
// it keeps the place John scrolled to, and the pill is drawn. The browser
// moves the box for none of this: its own anchoring is off (base.css).
export class PaneFoot {
  // Whether the box stood at its foot when it last said where it stands. Only this record sets it.
  readonly atFoot = new Cell<boolean>(true);

  // The box was scrolled, by John or by this record: where it stands now is noted.
  scrolled(box: PaneBox): void {
    this.atFoot.set(staysAtFoot(box));
  }

  // The box's text or its own size changed, or the box came or went; `box`
  // is null while none stands. A box that stood at its foot is put there
  // again. One that did not keeps its place, and says where it stands now:
  // a box whose text has gone is at its foot, so that the next text opens
  // there. And with no box, the next one opens at its foot.
  changed(box: PaneBox | null): void {
    if (box === null) this.atFoot.set(true);
    else if (this.atFoot.get()) box.scrollTop = box.scrollHeight;
    else this.atFoot.set(staysAtFoot(box));
  }

  // The pill: the box goes to its foot, from wherever it stood.
  latest(box: PaneBox | null): void {
    if (box === null) return;
    box.scrollTop = box.scrollHeight;
    this.atFoot.set(true);
  }
}

export interface PaneBodyDrawnProps {
  // What the screen draws, as core made it; null until the session has handed the screen its model.
  view: PaneScreenView | null;
  // Whether the box stands at its foot, as it last said: the pill is drawn while it does not.
  atFoot: boolean;
  // Where the screen finds the box once it is drawn.
  box?: RefObject<HTMLDivElement>;
  // The box was scrolled.
  onScroll?: () => void;
  // The pill: back to the foot.
  onLatest: () => void;
  // Show it here: this view asks for the pane.
  onShowHere: () => void;
}

// The pane's body as it stands, of what core gave: a function of its props,
// which calls no hook. In the look's wrap, one under another: `as of` and
// the time hera captured the text; the view's line, why the last read
// failed, hera's reason or the connection's line as it stands, or, on a page
// that may show no text, that the page is idle; and the box, a log that takes the
// focus and says that it is a region which scrolls by the keys (core's
// SCROLL_REGION), so that the arrows and Space scroll it and are no screen's
// while it has the focus, and scrolls both ways in itself, with the one
// `pre` whose one text is the drawn text. While a view of another
// window reads the pane, the other-window line and Show it here stand in the
// box's place. The pill stands after the box, in the wrap and never in what
// scrolls, while the box holds a text and is not at its foot.
export function PaneBodyDrawn({ view, atFoot, box, onScroll, onLatest, onShowHere }: PaneBodyDrawnProps): VNode {
  const drawn = view === null ? null : view.drawn;
  const elsewhere = view === null ? null : view.elsewhere;
  return (
    <div class="pane-wrap">
      {view !== null && view.asOf !== null && <p class="pane-as-of" data-testid="pane-as-of">{view.asOf}</p>}
      {view !== null && view.line !== null && <p class="quote" data-tone="attention" role="status" data-testid="pane-line">{view.line}</p>}
      {elsewhere !== null ? (
        <div class="pane-elsewhere">
          <p class="empty" data-testid="pane-elsewhere">{elsewhere}</p>
          <Button variants={["primary"]} testid="pane-show-here" onClick={onShowHere}>{L.showItHere}</Button>
        </div>
      ) : (
        <div class="pane" tabindex={0} role="log" aria-live="off" data-scroll-region="true" data-testid="pane-scroll" ref={box} onScroll={onScroll}>
          {drawn !== null && <pre data-testid="pane-text" data-cut={flag(drawn.cut)}>{drawn.text}</pre>}
        </div>
      )}
      {elsewhere === null && drawn !== null && !atFoot && (
        <button type="button" class="btn pill" data-testid="pane-latest" onClick={onLatest}>
          <Icon name="down" />
          <span class="btn-label">{L.latest}</span>
        </button>
      )}
    </div>
  );
}

// The session's one model of the pane of the session `sessionId` in this
// tab, for a screen that shows that pane; null until the session has handed
// it over. It is taken in an effect of the session and the id and given back
// once in that effect's cleanup, and is handed on only while it is this
// session's model of this very pane. `itemId` is the item whose screen
// opened the pane, null where none did, as it stands when the model is
// taken: the session reads the pane's host of it.
//
// The model is told whether the screen is shown: `onTop`, and the page may
// show text. It is told again at each change of either and at each purge of
// the page's text, after which the model reads nothing until it is told so.
function usePane(session: InboxSession, sessionId: string, itemId: string | null, onTop: boolean): PaneScreenModel | null {
  const taken = useSignal<{ session: InboxSession; sessionId: string; model: PaneScreenModel } | null>(null);
  const opener = useRef(itemId);
  opener.current = itemId;
  useEffect(() => {
    taken.value = { session, sessionId, model: session.openPane(sessionId, opener.current) };
    return () => {
      taken.value = null;
      session.closePane(sessionId);
    };
  }, [session, sessionId, taken]);
  const held = taken.value;
  const model = held !== null && held.session === session && held.sessionId === sessionId ? held.model : null;
  const shows = signalOf(session.shows).value, purges = signalOf(session.purges).value;
  useEffect(() => {
    model?.setShown(onTop && shows);
  }, [model, onTop, shows, purges]);
  return model;
}

// The pane's body over `model`: what the model's view holds, drawn, and the
// box kept at its foot by the foot's record, which is told of each scroll, of
// each drawing that changed the text or brought or took the box, and of each
// change of the box's own size.
function PaneBodyOf({ model }: { model: PaneScreenModel | null }): VNode {
  const view = model === null ? null : signalOf(model.view).value;
  const box = useRef<HTMLDivElement>(null);
  const foot = useMemo(() => new PaneFoot(), [model]);
  const text = view === null || view.drawn === null ? null : view.drawn.text;
  // Whether the box is drawn: the other-window line stands in its place otherwise.
  const boxed = view === null || view.elsewhere === null;
  useLayoutEffect(() => foot.changed(box.current), [foot, text, boxed]);
  useEffect(() => {
    const element = box.current;
    if (element === null) return undefined;
    const watch = new ResizeObserver(() => foot.changed(element));
    watch.observe(element);
    return () => watch.disconnect();
  }, [foot, boxed]);
  const scrolled = (): void => {
    if (box.current !== null) foot.scrolled(box.current);
  };
  // The pill goes when the box is at its foot: the box takes the focus the pill had.
  const latest = (): void => {
    foot.latest(box.current);
    box.current?.focus({ preventScroll: true });
  };
  return <PaneBodyDrawn view={view} atFoot={signalOf(foot.atFoot).value} box={box} onScroll={scrolled} onLatest={latest} onShowHere={() => void model?.showHere()} />;
}

export interface PaneBodyProps {
  // The session of the pairing in force, whose model of the pane the body draws.
  session: InboxSession;
  // The session whose pane it is.
  sessionId: string;
  // The item whose screen opened the pane; null where none did.
  itemId: string | null;
  // Whether this view of the pane is the one to show it, as its screen judges.
  shown: boolean;
}

// The pane's text alone, with its time and its lines, for a place that has
// its own bar: the inspector's. It takes the session's model while it
// stands, as the pane's screen does.
export function PaneBody({ session, sessionId, itemId, shown }: PaneBodyProps): VNode {
  return <PaneBodyOf model={usePane(session, sessionId, itemId, shown)} />;
}

export interface PaneScreenDrawnProps {
  // The session whose pane it is.
  sessionId: string;
  // What the heading names of the session beside `Pane`, as core says (paneSessionName).
  name: string;
  // Whose turn it is to read the pane, as core says; undefined until the session has handed the screen its model.
  turn?: PaneTurn;
  // Copies the command that attaches a terminal to the session; null while the session's host is not known.
  copy: (() => void) | null;
  // What Copy reads: its name, or for a moment what became of the last copy, as core says (CopySaid.label).
  copyLabel: string;
  // Why Copy cannot be pressed, a line of core's; null, or not given, where it can be or where the screen has nothing to say yet.
  copyReason?: string | null;
  onBack: () => void;
  // Where the screen finds its heading once it is drawn.
  heading?: RefObject<HTMLHeadingElement>;
  // What the frame pins under the bar.
  pinned?: ComponentChildren;
  // The pane's body.
  children?: ComponentChildren;
}

// The screen as it stands, the detail's whole: a function of its props,
// which calls no hook. Its bar, with the way back, the heading, which a
// script can give the focus and which reads `Pane`, a space and the name it
// is handed, and Copy, which does nothing, and is drawn so,
// until the session's host is known, and reads the word it is handed; what
// the frame pins; and the body.
export function PaneScreenDrawn(props: PaneScreenDrawnProps): VNode {
  // The heading's own word and the space after it, as the root's heading puts a space before its rest (RootHeading.tsx): the name follows in a span of its own.
  const word = L.pane + " ";
  // Said only while Copy is off; and as it stands after the note, a space before it.
  const why = props.copy === null ? props.copyReason ?? null : null;
  const afterNote = why === null ? null : " " + why;
  return (
    <div class="side" data-testid="pane" data-session={props.sessionId} data-turn={props.turn}>
      <header class="bar">
        <Button variants={["icon", "quiet"]} icon="back" name={L.back} testid="pane-back" onClick={props.onBack} />
        <h1 class="bar-title" data-testid="pane-title" tabindex={-1} ref={props.heading}>{word}<span data-testid="pane-session">{props.name}</span></h1>
        <div class="bar-actions">
          <Button icon="copy" testid="pane-copy" disabled={props.copy === null} describedBy={describedBy("pane-copy-reason", why)} onClick={props.copy ?? undefined}>{props.copyLabel}</Button>
        </div>
        {/* What the screen is, directly under its title: a picture, which takes no typing (the owner's ruling of 2026-11-30). And, after it on the
            same line, why Copy cannot be pressed where the screen is told why (the polish wave's audit 2, row 7): the note's line is there already. */}
        <p class="pane-note option-reason" data-testid="pane-note">
          {L.paneReadOnly}
          {afterNote !== null && <span id="pane-copy-reason" data-testid="pane-copy-reason">{afterNote}</span>}
        </p>
      </header>
      {props.pinned}
      {props.children}
    </div>
  );
}

export interface PaneScreenProps {
  // The session of the pairing in force.
  session: InboxSession;
  // The session whose pane this is.
  sessionId: string;
  // The item whose screen opened the pane, as the entry's state names it; null where none did.
  itemId: string | null;
  // The page's clock, in milliseconds since 1970.
  now: () => number;
  // The way back to the screen under this one.
  onBack: () => void;
  // What the frame pins under the bar: the freshness line, the notice and the strip in the one pane under 700, and the strip alone beside a list.
  pinned?: ComponentChildren;
  // Where the page's key listener finds the side screen on top: the screen puts itself there while it stands.
  keys: { current: KeyTaker | null };
}

export function PaneScreen(props: PaneScreenProps): VNode {
  const { session, sessionId, now } = props;
  // The page draws this screen only while the entry in front names it: it is on top for as long as it stands.
  const model = usePane(session, sessionId, props.itemId, true);
  const view = model === null ? null : signalOf(model.view).value;

  // The session's host may be learned of the fleet after the view was last
  // set: each change of the fleet's model draws the bar again, and Copy is
  // offered from the drawing in which the model has a command. The heading's
  // name is read of that same model in each drawing (J63).
  void signalOf(session.fleet.state).value;
  // What Copy says of the copy it made is core's record, this pane's on this
  // screen, which is told when the screen goes. Its word is read in the
  // drawing, and the screen is drawn again at each outcome and once the word
  // has had its time: each drawing sets the timer anew (the look's one hook).
  const said = useMemo(() => new CopySaid(now, (error) => session.fault(error)), [session, sessionId, now]);
  useEffect(() => () => said.gone(), [said]);
  void signalOf(said.changes).value;
  useSettled(() => said.saysFor());
  // Why Copy is off: the session's host is not known, to a model that is there. The screen's first drawing has no model yet, for the length of a
  // frame at each opening, and says nothing then: a line that came and went with every opening would be a flash (the polish wave's audit 2, row 7).
  const copyReason = model !== null && model.attach() === null ? L.copyWaitsForHost : null;
  const copy = model === null || model.attach() === null ? null : (): void => {
    const command = model.attach();
    if (command !== null) void said.copy(() => copyText(command));
  };

  const heading = useRef<HTMLHeadingElement>(null);
  useHeadingFocus(heading);

  useSideKeys(props.keys, NOTHING_OVER, {
    chat: () => false,
    pane: () => false,
    back: props.onBack,
    undo: () => void session.flow.undo(),
    shut: () => false,
  });

  return (
    <PaneScreenDrawn sessionId={sessionId} name={paneSessionName(sessionId, session.fleet)} turn={view === null ? undefined : view.turn} copy={copy} copyLabel={said.label()} copyReason={copyReason} onBack={props.onBack} heading={heading} pinned={props.pinned}>
      <PaneBodyOf model={model} />
    </PaneScreenDrawn>
  );
}
