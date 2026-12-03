// The freshness line (S5.3, C10.2; the design, 7.4; the look-and-feel
// addendum, 4.10): whether the stream can be trusted, shown in every phase
// once the page has started. Its words are core's (stream/freshness.ts):
// what the page hears of hera, then the device's own alarms that stand, then
// what the gateway's health and counts report amiss, and that an update is
// ready, each segment in an element of its own, so that the elements read
// one after another are the line as core joins it. This file says when to
// read them again, and draws them after a dot that the sheet fills while
// the state is `live` and leaves a ring in every other; but with no pairing
// in force, where nothing is wrong: the line then says that the browser is
// not paired, and has no dot.
//
// On a paired page the whole line is the control that opens Health (C10.2:
// "A tap on the line opens the health view"): one anchor to Health's own
// path, so that the browser can open it in a tab of its own, whose click the
// root follows with no load. On a pairing screen there is no Health to
// open, and the line is the plain element it was. Either says, for the
// sheet and a test, how many of the device's alarms stand and whether an
// update is ready, which its segments say in words.
//
// That an update is ready is said by a control of its own, beside the line
// and not in it (John's ruling of 2026-12-03: nothing under his pointer
// changes without his own act, so a page that he looks at reloads for no
// update by itself, and the reload is one press where he already looks):
// `Update ready`, a button at the line's end that reloads the page as
// Health's and Settings' Reload do, with the same question first where a
// reload would drop what only memory holds (ui/health/Reload.tsx). The
// sheet keeps its place free at the end of the line always, in the list's
// pane and in the line's room over a detail (base.css, `.freshness-update`):
// the line that opens Health ends before it, so the button comes to a place
// where no control stood and no word of the line, and its coming and going
// moves nothing. The line that stands beside it leaves the segment out; a
// line that has no such place says it in its words as before, the bar's of
// an item's page in its name, and a pairing screen's, where no update is
// offered.
//
// In the bar of an item's page and of a chat's, in one column (J116, John's
// ruling of 2026-12-02: "the freshness state moves into the top bar as a dot
// and a word"), the same control draws its dot and the line's first word,
// and is named by the whole line.
import { useSignal } from "@preact/signals";
import type { VNode } from "preact";
import { useEffect } from "preact/hooks";
import type { InboxApp } from "../core/app/inboxApp";
import { routePath } from "../core/app/routes";
import { updateIsReady } from "../core/health/controls";
import { updateReady } from "../core/lines";
import { connectionSegment, freshnessName, freshnessParts, freshnessSegments, freshnessWord } from "../core/stream/freshness";
import type { Segment } from "../core/stream/freshness";
import { signalOf } from "./cells";
import { useReload } from "./health/Reload";

// How often the line's `now` moves, so that the seconds of `Live` count up.
const TICK_MS = 1_000;

export interface FreshnessProps {
  // The engine's state by its name, which the sheet selects on.
  state: string;
  // The first segment's words, as core/ gives them.
  line: string;
  // The line's parts after the first, each with the joint before its words (freshnessParts); none for a line of one segment.
  rest?: readonly Segment[];
  // How many of the device's alarms stand, which the line says in `data-alarms`; not said where none is handed.
  alarms?: number;
  // The state of the watch of updates, `ready` or `current`, which the line says in `data-update`; not said where none is handed.
  update?: string;
  // A click on the line, of any button and with any key held: whether it is
  // the page's to follow is the caller's to say. Given, the line is the
  // anchor that opens Health; not given, as on a pairing screen, it opens
  // nothing.
  onOpen?: (event: MouseEvent) => void;
  // The line as a bar's end holds it (J116), on a phone's item page, where no
  // room is kept for the line under the bar: the dot and the first segment's
  // word, and the whole line as the control's name.
  bar?: boolean;
}

// What the line draws: the dot, which says nothing to a reader of the page,
// and each segment's words in an element of its own, the alarms' marked as
// such for the sheet. With no pairing in force there is no dot: it is a
// fault's or a live line's sign, and an unpaired browser has neither. Where
// the line opens Health its element is itself the anchor, with no element
// about it: the sheets select the line as a pane's own child. It calls no
// hook, so that it is drawn the same wherever it is called.
export function Freshness({ state, line, rest, alarms, update, onOpen, bar }: FreshnessProps): VNode {
  // In a bar's end: the same control, the anchor that opens Health, under the
  // same name, which is the whole line as its segments read one after
  // another; and of it the dot and one word are drawn, the dot alone where
  // the line begins with no one word (freshnessWord). The dot is drawn in
  // every state there, so that the control is never empty. The line's other
  // segments stand whole on the list's page and on Health. Only a line that
  // opens Health is drawn so: one that opens nothing is no control, and has
  // no name but its words.
  const inBar = bar === true && onOpen !== undefined;
  const word = freshnessWord(line), name = freshnessName(line, rest ?? []);
  const parts = inBar ? (
    <>
      <span class="freshness-dot" aria-hidden="true" />
      {word !== null && <span class="freshness-seg">{word}</span>}
    </>
  ) : (
    <>
      {state !== "unpaired" && <span class="freshness-dot" aria-hidden="true" />}
      <span class="freshness-seg">{line}</span>
      {rest?.map((part, index) => (
        <span class="freshness-seg" key={index} data-kind={part.kind === "alarms" ? "alarm" : undefined}>{part.text}</span>
      ))}
    </>
  );
  if (onOpen === undefined) return <div class="freshness" data-testid="freshness" data-state={state} data-alarms={alarms} data-update={update}>{parts}</div>;
  return (
    <a class={inBar ? "freshness freshness--bar" : "freshness"} data-testid="freshness" data-state={state} data-alarms={alarms} data-update={update} href={routePath({ name: "health" })}
      aria-label={inBar ? name : undefined} onClick={onOpen}>
      {parts}
    </a>
  );
}

export interface UpdateReadyProps {
  // A Reload is on its way: the button is drawn waiting, and takes no press.
  busy: boolean;
  // The button was pressed; it is handed itself, which takes the focus back from the question.
  onReload: (opener: EventTarget | null) => void;
}

// The update's control beside the line: one real button under the line's own
// words for it, which says that it waits from John's press until the page
// is told to reload. A function of its props that calls no hook.
export function UpdateReady({ busy, onReload }: UpdateReadyProps): VNode {
  return (
    <button type="button" class="btn freshness-update" data-testid="freshness-update" disabled={busy ? true : undefined} aria-busy={busy ? "true" : undefined}
      data-writing={busy ? "true" : undefined} onClick={(event) => onReload(event.currentTarget)}>
      {updateReady}
    </button>
  );
}

// The update's control with its hooks: the button while an update is ready,
// and the question its press may ask first, which goes under the root's
// cover and with the line.
function UpdateControl({ app, hidden, now }: { app: InboxApp; hidden: boolean; now: () => number }): VNode {
  const { reload, question } = useReload(app, hidden, now);
  return (
    <>
      {updateIsReady(signalOf(app.update.state).value) && <UpdateReady busy={signalOf(app.update.busy).value} onReload={reload} />}
      {question}
    </>
  );
}

export interface FreshnessLineProps {
  app: InboxApp;
  // The page's clock, in milliseconds since 1970.
  now: () => number;
  // The zone the line's clock time is shown in.
  timeZone: string;
  // A click on the line, where the line opens Health: on a paired page. Not given on a pairing screen.
  onOpen?: (event: MouseEvent) => void;
  // The line as a bar's end holds it: its dot and one word (Freshness, `bar`).
  bar?: boolean;
  // Whether the page is hidden, and the root covered (the addendum, 4.15): no question of the update's control stands meanwhile.
  hidden?: boolean;
}

export function FreshnessLine({ app, now, timeZone, onOpen, bar, hidden }: FreshnessLineProps) {
  const at = useSignal(now());
  useEffect(() => {
    const tick = window.setInterval(() => {
      at.value = now();
    }, TICK_MS);
    return () => window.clearInterval(tick);
  }, [at, now]);
  const state = signalOf(app.syncState).value.name;
  const connection = signalOf(app.connection).value;
  // The device's own alarms that stand, as the app holds them, and what its watch of updates says.
  const alarms = signalOf(app.alarms).value.length;
  const update = signalOf(app.update.state).value;
  const segments = freshnessSegments({
    state, connection, alarms, health: signalOf(app.health).value, counts: signalOf(app.counts).value, updateReady: updateIsReady(update), nowMs: at.value, timeZone,
  });
  // The update's control stands beside the whole line that opens Health, and says the update in that line's place.
  const beside = onOpen !== undefined && bar !== true;
  const said = beside ? segments.filter((segment) => segment.kind !== "updateReady") : segments;
  // The first segment is the connection's, whatever it reads; the others follow it, each after its joint.
  return (
    <>
      <Freshness state={state} line={connectionSegment(state, connection, at.value, timeZone)} rest={freshnessParts(said).slice(1)}
        alarms={alarms} update={update} onOpen={onOpen} bar={bar} />
      {beside && <UpdateControl app={app} hidden={hidden === true} now={now} />}
    </>
  );
}
