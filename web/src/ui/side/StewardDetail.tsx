// A steward's detail (S10.5, S10.6; C3.7, C11.10; the design, section 8),
// which its row of the Fleet opens and the header of a question it asks:
// StewardDetailView.swift, carried. Under Status, its topic, the word and
// reason of its session as hera gives them, and its STATUS line; its
// purpose; its open questions, each a panel answered in place
// (OpenItems.tsx); TOPIC.md's members; its newest decisions, each over its
// option's text; and its two digests. Digest is the typed one, a held write
// the strip shows and undoes like any other, whose answer comes in the
// steward's chat. Read DIGEST.md asks hera for the file's text, which is read
// only then, and shows it as Markdown. Pinned at the foot is Chat, which
// leads to the chat of the steward's session; a steward has no Pane.
//
// What is drawn is core's, as one value (stewardShown of
// core/side/detailScreens.ts): this file decides nothing. It keeps what only
// a screen has, and tells the fleet's model what the screen sees:
//
// - that a view of this steward's detail stands, for as long as it does;
// - what stands over its write controls, its panels' and its Digest's, so
//   that they wait a moment after it changed. Digest is drawn waiting
//   meanwhile and takes nothing then, and Read DIGEST.md, which starts no
//   write, is drawn so with it; and so is the foot's Chat, which waits too
//   while a write or an opening of the detail's is under way;
// - that a Digest is sent once: the screen is drawn again when a Digest of
//   this tab's comes or goes (the flow's `digests`), draws Digest waiting for
//   as long as core says it does (`digestWaits`: the detail's wait, and the
//   Digest's own way to hera and its hold), and hands core the count of the
//   click that pressed it;
// - where the page stands, so that a chat hera opens after a wait is pushed
//   only where John still is;
// - the keys (section 8; S11): C is Chat, Escape closes an open sheet and
//   else goes back, and Z undoes. C acts on an identifier and takes no wait;
//   it opens the chat through the detail's one record of its writes, as the
//   button does, so that one opening is out at a time.
//
// The heading in the bar is the steward's own name. The page's title is the
// root's, and names no steward whose session is a Positron one
// (positronTitled). The screen is emptied with the model at every purge of
// Positron text (C1.6, S13.13), DIGEST.md's text among it; its panels stay
// meanwhile, by their ids alone.
import type { ComponentChildren, RefObject, VNode } from "preact";
import { useEffect, useMemo, useRef } from "preact/hooks";
import * as L from "../../core/lines";
import { aboveStewardsControls, detailHeading, footLine, shownLine, stewardShown } from "../../core/side/detailScreens";
import type { DigestShown, StewardShown } from "../../core/side/detailScreens";
import { keyChat } from "../../core/side/fleetScreen";
import type { DetailPanel } from "../../core/side/panels";
import type { ConductorRow } from "../../core/side/rows";
import { openFleetChat } from "../../core/side/screens";
import type { FleetShown } from "../../core/side/shown";
import { signalOf } from "../cells";
import { waitDrawn } from "../keys";
import { Button } from "../look/Button";
import type { Busy } from "../look/Button";
import { Markdown } from "../markdown/Markdown";
import { DetailFoot, DetailLine, DetailSection, SideFrame, useArriving, useHeadingFocus, useShownNow, useSideKeys } from "./DetailParts";
import type { SideProps } from "./DetailParts";
import { OpenItems, useOpenItems } from "./OpenItems";
import type { PanelHands } from "./OpenItems";
import { flag, WordTag } from "./SessionRow";

// Under Status: the steward's row as the Fleet's list draws it, less its
// name, which is the screen's heading. Its topic; the word of its session in
// the look's tag, with hera's reason as it stands, where it has a session;
// its line, from its STATUS; and `as of` while the row is grey.
export function StewardStatus({ row }: { row: ConductorRow }): VNode {
  return (
    <div class="side-head" data-testid="steward-status" data-grey={flag(row.grey)}>
      {row.topic !== null && <p class="row-mark" data-testid="steward-topic">{row.topic}</p>}
      {(row.word !== null || row.reason !== null) && (
        <p class={row.grey ? "side-status row-host" : "side-status"}>
          {row.word !== null && <WordTag word={row.word} dot={row.dot} testid="steward-word" />}
          {row.reason !== null && <span data-testid="steward-reason">{row.reason}</span>}
        </p>
      )}
      <p class={row.grey ? "row-host" : undefined} data-testid="steward-line">{row.line}</p>
      {row.asOf !== null && <p class="row-mark" data-testid="steward-as-of">{row.asOf}</p>}
    </div>
  );
}

// The steward's two digests (S10.5, S10.6): Digest, the typed one, and Read
// DIGEST.md; then what the model holds of DIGEST.md once John has asked for
// it: its text as Markdown, the line of a cut under a text hera cut, the
// line of a steward that has none, or why the ask failed, as it stands,
// beside the button that asked. `waits` holds Read DIGEST.md for a moment
// after what the two stand under moved. Digest waits by `digestWaits`, core's
// word (`DetailPanels.digestWaits`): through that same moment, and for as
// long as a Digest of this tab's is out for the steward, on its way or in
// its hold, so that a Digest is sent once and one Undo is the whole of it;
// and by `busy`, while a write of the detail's is under way. Where either
// waits only for that moment, with no write and no Digest behind the wait
// (`DetailPanels.digestSettles`), it is drawn as ready (Button.tsx,
// `settling`). Its press is handed on with its event, whose count core
// judges. The second button does nothing more while its read is on its way.
export function StewardDigests(props: { digest: DigestShown; waits: boolean; digestWaits: Busy; busy: boolean; origin: string;
  onDigest: (event: MouseEvent) => void; onRead: () => void }): VNode {
  const { digest } = props;
  return (
    <DetailSection title={L.stewardDigest}>
      <div class="side-acts">
        <Button testid="steward-digest" busy={props.busy || props.digestWaits} onClick={props.onDigest}>{L.stewardDigest}</Button>
        <Button testid="steward-read-digest" busy={props.waits && "settling"} disabled={digest.reading} onClick={props.onRead}>{L.readDigest}</Button>
      </div>
      {digest.text !== null && (
        <div class="item-context" data-testid="steward-digest-text">
          <Markdown text={digest.text} origin={props.origin} />
        </div>
      )}
      {digest.cut !== null && <p class="row-mark" data-testid="steward-digest-cut">{digest.cut}</p>}
      {digest.none !== null && <p class="row-host" data-testid="steward-digest-none">{digest.none}</p>}
      {digest.failed !== null && <p class="quote" data-tone="attention" role="status" data-testid="steward-digest-failed">{digest.failed}</p>}
    </DetailSection>
  );
}

export interface StewardDetailDrawnProps {
  // The steward's name, which is the screen's heading too.
  name: string;
  title: string;
  // The detail, as core made it.
  shown: StewardShown;
  // Why the detail's last read failed; null while it did not.
  line: string | null;
  // The open questions, as panels; whether the detail's write controls wait; whether its Digest does, by that wait or by a
  // Digest that is out for the steward; and whether a write of the detail's is under way.
  panels: readonly DetailPanel[];
  waits: boolean;
  digestWaits: Busy;
  busy: boolean;
  hands: PanelHands;
  // Digest, given its press.
  onDigest: (event: MouseEvent) => void;
  onReadDigest: () => void;
  // What Chat does, given its press; null until the fleet has listed the steward, and for a steward that has no session: it is not drawn then.
  chat: ((event: MouseEvent) => void) | null;
  // The line in its place until the fleet has listed the steward, as core says (footLine); null for a steward that is listed.
  footLine: string | null;
  // The page's own origin, which no link of DIGEST.md may go to.
  origin: string;
  onBack: () => void;
  // The detail has just come, and takes no press for its settle time (SideFrame's `arriving`).
  arriving?: boolean;
  heading?: RefObject<HTMLHeadingElement>;
  pinned?: ComponentChildren;
  // The sheet that stands over the detail; nothing for none.
  sheet?: ComponentChildren;
}

// The screen as it stands, of what core gave: a function of its props, which calls no hook.
//
// Its foot is its Chat's alone. A steward that the fleet lists with no
// session has none to chat with: Chat stood there live, and a press said
// only `Chat with this session at its terminal for now.` John's rule (J123,
// J141): it is not drawn, and with no line to say either the screen has no
// foot, as a topic's has none.
export function StewardDetailDrawn(props: StewardDetailDrawnProps): VNode {
  const { shown } = props;
  const foot = props.chat === null && props.footLine === null ? undefined
    : <DetailFoot chat={props.chat} line={props.footLine} waits={waitDrawn(props.busy, props.waits)} />;
  return (
    <SideFrame testid="steward-detail" steward={props.name} title={props.title} heading={props.heading} onBack={props.onBack} pinned={props.pinned}
      foot={foot} sheet={props.sheet} arriving={props.arriving}>
      {shown.row !== null && (
        <DetailSection title={L.status}>
          <StewardStatus row={shown.row} />
        </DetailSection>
      )}
      <DetailLine line={props.line} testid="detail-line" />
      {shown.purpose !== null && (
        <DetailSection title={L.purpose}>
          <p class={shown.purpose.grey ? "row-host" : undefined} data-testid="steward-purpose" data-grey={flag(shown.purpose.grey)}>{shown.purpose.text}</p>
        </DetailSection>
      )}
      <OpenItems title={L.openQuestions} panels={props.panels} busy={props.busy} hands={props.hands} />
      {shown.members.length > 0 && (
        <DetailSection title={L.membersHeading}>
          <ul class="side-list">
            {shown.members.map((member, at) => <li key={at} data-testid="steward-member">{member}</li>)}
          </ul>
        </DetailSection>
      )}
      {shown.decisions.length > 0 && (
        <DetailSection title={L.decisions}>
          <ul class="side-list">
            {shown.decisions.map((decision, at) => (
              <li key={at} data-testid="steward-decision">
                <p data-testid="steward-decision-line">{decision.line}</p>
                <p class="row-host" data-testid="steward-decision-option">{decision.option}</p>
              </li>
            ))}
          </ul>
        </DetailSection>
      )}
      {shown.listed && (
        <StewardDigests digest={shown.digest} waits={props.waits} digestWaits={props.digestWaits} busy={props.busy} origin={props.origin} onDigest={props.onDigest}
          onRead={props.onReadDigest} />
      )}
    </SideFrame>
  );
}

export interface StewardDetailProps extends SideProps {
  // The steward whose detail this is.
  name: string;
}

export function StewardDetail(props: StewardDetailProps): VNode {
  const { app, session, name, state, now, timeZone } = props;
  const fleet = session.fleet;
  const what = useMemo<FleetShown>(() => ({ type: "steward", name }), [name]);

  // A view of this steward's detail stands while the screen does (C2.4, C3.7).
  useEffect(() => {
    void fleet.show(what);
    return () => fleet.hide(what);
  }, [fleet, what]);

  // Each change of what the model holds draws the screen again, the clock's
  // move among them, so that the STATUS line's age and the grey go on by the
  // device's clock; and so does each purge, and a Digest of this tab's that
  // comes or goes, by which its button waits.
  void signalOf(fleet.state).value;
  void signalOf(session.purges).value;
  void signalOf(session.flow.digests).value;
  // Whether the page may show no text now: emptied by the purge, the detail says so on its own line (core's shownLine).
  const idle = !signalOf(session.shows).value;
  const shown = stewardShown(fleet, name, now(), timeZone);
  const line = shownLine(fleet, what, idle);
  // What Chat opens, and C with it; null until the fleet has listed the steward, and for a steward that has no session.
  const chatOf = keyChat(fleet, what);

  const shownNow = useShownNow(state);
  const open = useOpenItems({ app, session, what, above: aboveStewardsControls(line, shown), state, hidden: props.hidden, now, timeZone, size: props.size, shownNow,
    push: props.push, over: props.over, under: props.under, back: props.onBack });

  const heading = useRef<HTMLHeadingElement>(null);
  useHeadingFocus(heading);

  // Chat: hera is asked for the chat of the steward's session, and its screen is pushed; a steward with no session has no Chat.
  // Nothing is opened while core says the foot may not (the detail's wait, a later click of a double click), and the opening is begun through the
  // detail's one record of its writes: one is out at a time, and the detail's controls wait by it.
  const chat = chatOf === null ? null : (event: MouseEvent): void => {
    if (open.panels.mayOpen(event.detail)) open.run(() => openFleetChat(session, chatOf, shownNow, props.push));
  };
  // Digest (C3.4): a held write, begun inside the press through the detail's one record of its writes. Core is handed the click's count, and sends
  // nothing while the controls wait, for a later click of a double click, or while a Digest is out for the steward.
  const digest = (event: MouseEvent): void => open.run(() => open.panels.digest(name, event.detail));
  // Read DIGEST.md: the model asks hera for the file's text, and holds what comes.
  const readDigest = (): void => void fleet.readDigest(name);

  useSideKeys(props.keys, open.over, {
    chat: () => {
      const of = keyChat(fleet, what);
      if (of !== null) open.run(() => openFleetChat(session, of, shownNow, props.push));
      return of !== null;
    },
    pane: () => false,
    back: props.onBack,
    undo: () => void session.flow.undo(),
    shut: open.shut,
    send: open.sendSheet,
  });

  // The detail has just come, perhaps under the pointer that opened it: it takes no press for its settle time.
  const arriving = useArriving(now);
  return (
    <StewardDetailDrawn name={name} title={detailHeading(what, null)} shown={shown} line={line} panels={open.shown} waits={open.waits}
      digestWaits={open.panels.digestSettles(name) ? "settling" : open.panels.digestWaits(name)} busy={open.busy} hands={open.hands} onDigest={digest} onReadDigest={readDigest} chat={chat} footLine={footLine(fleet, what)} origin={location.origin}
      onBack={props.onBack} heading={heading} pinned={props.pinned} sheet={open.sheet} arriving={arriving} />
  );
}
