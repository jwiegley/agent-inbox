// The fleet at a glance (J158): under the line of an Inbox that lists
// nothing, one line a session with its colour, its title, the Fleet's word
// for it and its host. Lines only: nothing here takes a press, so a line
// that changes its colour or its place changes no control under a pointer.
// The colours and their order are core's (stream/glance.ts); the rows are
// the Fleet's own, read from the snapshot the page already keeps.
import type { VNode } from "preact";
import type { InboxSession } from "../../core/app/session";
import { glance, glanceHead, glanceSpoken, GLANCE_LABEL, GLANCE_WORD } from "../../core/stream/glance";
import { signalOf } from "../cells";

export interface FleetGlanceProps {
  session: InboxSession;
  nowMs: number;
  timeZone: string;
}

export function FleetGlance({ session, nowMs, timeZone }: FleetGlanceProps): VNode | null {
  const fleet = session.fleet;
  const snapshot = signalOf(fleet.state).value.snapshot;
  if (snapshot === null) return null;
  const seen = glance(snapshot.sessions.flatMap((one) => fleet.fleetRow(one, nowMs, timeZone) ?? []));
  if (seen.lines.length === 0) return null;
  return (
    <section class="glance" data-testid="fleet-glance" aria-label={GLANCE_LABEL}>
      <h2 class="glance-head label" data-testid="fleet-glance-head">{glanceHead(seen.counts)}</h2>
      <ul class="glance-lines">
        {seen.lines.map((line) => (
          <li class="glance-line" key={line.id} data-colour={line.colour} data-old={line.old ? "" : undefined} data-testid="fleet-glance-line">
            <span class="glance-dot" aria-hidden="true" />
            <span class="glance-title">{line.title}</span>
            <span class="glance-word">
              <span class="vh">{glanceSpoken(line.colour)}</span>
              {line.word ?? GLANCE_WORD[line.colour]}
            </span>
            <span class="glance-host">{line.host}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
