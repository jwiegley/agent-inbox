// The fleet at a glance (J158): where an Inbox that lists nothing leaves
// him, one line a session with its colour, its title, the Fleet's word for
// it and its host. A line takes no press, but a Pi session's whose goal
// reads Paused or Blocked (J198, John's request of 2026-12-09): a press on
// it sends that session `/goal-resume`, or asks it why it is blocked, at
// once, and the line's end says what a press does, that it is on its way,
// that hera took it, or hera's reason where she did not. A line that has
// just changed its colour or its place takes no press for GLANCE_STILL_MS,
// so that a line that moved under his finger sends nothing; and one whose
// word was sent takes none while its end says so.
//
// Where it stands is the page's to say, and it is drawn once. In one column
// he is left at the list, and it stands there under the line of an empty
// Inbox (StreamScreen). Beside a detail, in two columns and in three, the
// blank he is left at is the detail's pane, which the page clears once the
// Inbox lists nothing (J138): it stands there, where a line has room for a
// whole title, and the list's column draws none (App.tsx, `beside`). At 319
// px, the list's column in two columns, a title of 24 characters is cut.
// The colours and their order are core's (stream/glance.ts); the rows are
// the Fleet's own. The fleet's model reads its snapshot only while a view of
// the Fleet is shown (C2.4), so the summary stands as one for as long as it
// is drawn: the snapshot is read at its coming and every 30 s after.
import type { VNode } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { InboxSession } from "../../core/app/session";
import type { FleetShown } from "../../core/side/shown";
import { glance, glanceHead, glanceSpoken, GLANCE_LABEL, GLANCE_SAID_MS, GLANCE_SENDING, GLANCE_SENT, GLANCE_STILL_MS, GLANCE_WORD } from "../../core/stream/glance";
import type { GlanceLine } from "../../core/stream/glance";
import { signalOf } from "../cells";

const THE_FLEET: FleetShown = { type: "fleet" };

export interface FleetGlanceProps {
  session: InboxSession;
  // The page's clock, in milliseconds since 1970: read in each drawing, and the model's own tick draws the summary again each second.
  now: () => number;
  timeZone: string;
}

// What a line's end says of a press on it: on its way (`line` null, `done` false), taken (`done`), or hera's line; and when it was pressed.
interface Said { done: boolean; line: string | null; at: number }

export function FleetGlance({ session, now, timeZone }: FleetGlanceProps): VNode | null {
  const fleet = session.fleet;
  const [said, setSaid] = useState<ReadonlyMap<string, Said>>(new Map());
  // Where each line stood at the last drawing, and since when: its place among the lines and its colour.
  const places = useRef(new Map<string, { index: number; colour: string; since: number }>());
  useEffect(() => {
    void fleet.show(THE_FLEET);
    return () => fleet.hide(THE_FLEET);
  }, [fleet]);
  const snapshot = signalOf(fleet.state).value.snapshot;
  if (snapshot === null) return null;
  const nowMs = now();
  const seen = glance(snapshot.sessions.flatMap((one) => fleet.fleetRow(one, nowMs, timeZone) ?? []), new Map(snapshot.sessions.map((one) => [one.id, one.tool])));
  if (seen.lines.length === 0) return null;
  const stood = new Map<string, { index: number; colour: string; since: number }>();
  seen.lines.forEach((line, index) => {
    const was = places.current.get(line.id);
    stood.set(line.id, was !== undefined && was.index === index && was.colour === line.colour ? was : { index, colour: line.colour, since: nowMs });
  });
  places.current = stood;
  const endOf = (line: GlanceLine): string | null => {
    const one = said.get(line.id);
    if (one === undefined || nowMs - one.at > GLANCE_SAID_MS) return line.act === null ? null : line.act.hint;
    return one.line ?? (one.done ? GLANCE_SENT : GLANCE_SENDING);
  };
  const press = (line: GlanceLine): void => {
    const act = line.act, at = now(), place = places.current.get(line.id), one = said.get(line.id);
    if (act === null || place === undefined || at - place.since < GLANCE_STILL_MS) return;
    if (one !== undefined && one.line === null && at - one.at <= GLANCE_SAID_MS) return;
    const put = (next: Said): void => setSaid((was) => new Map(was).set(line.id, next));
    put({ done: false, line: null, at });
    void session.quickSay(line.id, act.text, act.asCommand).then(
      (refusal) => put({ done: refusal === null, line: refusal, at }),
      () => put({ done: false, line: session.offlineLine(), at }),
    );
  };
  return (
    <section class="glance" data-testid="fleet-glance" aria-label={GLANCE_LABEL}>
      <h2 class="glance-head label" data-testid="fleet-glance-head">{glanceHead(seen.counts)}</h2>
      <ul class="glance-lines">
        {seen.lines.map((line) => (
          <li class="glance-line" key={line.id} data-colour={line.colour} data-old={line.old ? "" : undefined} data-testid="fleet-glance-line">
            {line.act === null && endOf(line) === null ? parts(line, null) : (
              <button type="button" class="glance-press" data-testid="fleet-glance-press" data-act={line.act?.kind} disabled={line.act === null}
                onClick={() => press(line)}>
                {parts(line, endOf(line))}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

// A line's parts, in their order; `end` is what its end says of a press on it, null for a line that takes none.
function parts(line: GlanceLine, end: string | null): VNode[] {
  return [
    <span class="glance-dot" aria-hidden="true" />,
    <span class="glance-title">{line.title}</span>,
    <span class="glance-word">
      <span class="vh">{glanceSpoken(line.colour)}</span>
      {line.word ?? GLANCE_WORD[line.colour]}
    </span>,
    ...(end === null ? [] : [<span class="glance-act" data-testid="fleet-glance-act" role="status">{end}</span>]),
    <span class="glance-host">{line.host}</span>,
  ];
}
