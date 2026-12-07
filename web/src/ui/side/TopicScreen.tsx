// A topic's screen (S10.5; C3.7; the design, section 8), which its row of
// the Fleet opens: TopicView.swift, carried. Under the heading `+{channel}`,
// the topic's purpose as agent-mail lists it; its row's line, its posts in 7
// days, its newest post and its members; the subscribers agent-mail lists,
// by name; and the steward whose topic it is, a button that opens that
// steward's detail over the topic, or `No steward`.
//
// What is drawn is core's, as one value (topicShown of
// core/side/detailScreens.ts): this file decides nothing. It tells the
// fleet's model that a view of the topic stands, for as long as it does, and
// takes the keys a topic has (section 8; S11): Escape goes back, and Z
// undoes. It has no session to chat with and no pane, starts no write, and
// has no sheet.
//
// What is as of a read of the channels too old is grey and says `as of
// {time}`, and the grey follows the model's ticks. The screen is emptied
// with the model at every purge of Positron text (C1.6, S13.13), and then
// shows why the snapshot's read failed, while it did.
import type { ComponentChildren, RefObject, VNode } from "preact";
import { useEffect, useMemo, useRef } from "preact/hooks";
import * as L from "../../core/lines";
import { detailHeading, shownLine, topicShown } from "../../core/side/detailScreens";
import type { TopicShown } from "../../core/side/detailScreens";
import { stateFor } from "../../core/side/screens";
import type { FleetShown } from "../../core/side/shown";
import { signalOf } from "../cells";
import { Button } from "../look/Button";
import { DetailLine, DetailSection, SideFrame, useArriving, useHeadingFocus, useSideKeys } from "./DetailParts";
import type { SideProps } from "./DetailParts";
import { flag } from "./SessionRow";

// The topic has no sheet: nothing ever stands over it.
const NOTHING_OVER = { covers: (): boolean => false };

export interface TopicScreenDrawnProps {
  // The topic's channel, without its `+`.
  channel: string;
  title: string;
  // The topic, as core made it; null while the fleet lists none of that name.
  shown: TopicShown | null;
  // Why the snapshot's read failed, while none is held; null otherwise.
  line: string | null;
  // Opens the detail of the steward `name`.
  onSteward: (name: string) => void;
  onBack: () => void;
  // The screen has just come, and takes no press for its settle time (SideFrame's `arriving`).
  arriving?: boolean;
  heading?: RefObject<HTMLHeadingElement>;
  pinned?: ComponentChildren;
}

// The screen as it stands, of what core gave: a function of its props, which calls no hook.
export function TopicScreenDrawn({ channel, title, shown, line, onSteward, onBack, heading, pinned, arriving }: TopicScreenDrawnProps): VNode {
  const steward = shown === null ? null : shown.steward;
  return (
    <SideFrame testid="topic-screen" topic={channel} title={title} heading={heading} onBack={onBack} pinned={pinned} arriving={arriving}>
      <DetailLine line={line} testid="detail-line" />
      {shown !== null && (
        <>
          <DetailSection title={L.purpose}>
            <p class={shown.row.grey ? "row-host" : undefined} data-testid="topic-purpose" data-grey={flag(shown.row.grey)}>{shown.purpose}</p>
            <p class={shown.row.grey ? "row-host" : undefined} data-testid="topic-line" data-grey={flag(shown.row.grey)}>{shown.row.line}</p>
            {shown.row.asOf !== null && <p class="row-mark" data-testid="topic-as-of">{shown.row.asOf}</p>}
          </DetailSection>
          <DetailSection title={L.subscribersListed}>
            <ul class="side-list">
              {shown.subscribers.map((name, at) => <li key={at} data-testid="topic-subscriber">{name}</li>)}
            </ul>
          </DetailSection>
          <div class="side-acts">
            {steward === null
              ? <p class="row-host" data-testid="topic-no-steward">{L.noSteward}</p>
              : <Button testid="topic-steward" onClick={() => onSteward(steward.name)}>{steward.title}</Button>}
          </div>
        </>
      )}
    </SideFrame>
  );
}

export interface TopicScreenProps extends SideProps {
  // The topic's channel, without its `+`.
  channel: string;
}

export function TopicScreen(props: TopicScreenProps): VNode {
  const { session, channel, now, timeZone } = props;
  const fleet = session.fleet;
  const what = useMemo<FleetShown>(() => ({ type: "topic", channel }), [channel]);

  // A view of the topic stands while the screen does (C2.4).
  useEffect(() => {
    void fleet.show(what);
    return () => fleet.hide(what);
  }, [fleet, what]);

  // Each change of what the model holds draws the screen again, the clock's move among them; and so does each purge.
  void signalOf(fleet.state).value;
  void signalOf(session.purges).value;
  const shown = topicShown(fleet, channel, now(), timeZone);

  const heading = useRef<HTMLHeadingElement>(null);
  useHeadingFocus(heading);

  useSideKeys(props.keys, NOTHING_OVER, {
    chat: () => false,
    pane: () => false,
    back: props.onBack,
    undo: () => void session.flow.undo(),
    shut: () => false,
  });

  // The screen has just come, perhaps under the pointer that opened it: it takes no press for its settle time.
  const arriving = useArriving(now);
  return (
    <TopicScreenDrawn channel={channel} title={detailHeading(what, null)} shown={shown} line={shownLine(fleet, what)}
      onSteward={(name) => props.over({ ...stateFor({ type: "steward", name }) })} onBack={props.onBack} heading={heading} pinned={props.pinned} arriving={arriving} />
  );
}
