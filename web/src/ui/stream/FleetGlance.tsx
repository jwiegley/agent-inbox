// The fleet at a glance (J158): where an Inbox that lists nothing leaves
// him, one line a session with its colour, its title, the Fleet's word for
// it and its host. Lines only: nothing here takes a press, so a line that
// changes its colour or its place changes no control under a pointer.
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
import { useEffect } from "preact/hooks";
import type { InboxSession } from "../../core/app/session";
import type { FleetShown } from "../../core/side/shown";
import { glance, glanceHead, glanceSpoken, GLANCE_LABEL, GLANCE_WORD } from "../../core/stream/glance";
import { signalOf } from "../cells";

const THE_FLEET: FleetShown = { type: "fleet" };

export interface FleetGlanceProps {
  session: InboxSession;
  // The page's clock, in milliseconds since 1970: read in each drawing, and the model's own tick draws the summary again each second.
  now: () => number;
  timeZone: string;
}

export function FleetGlance({ session, now, timeZone }: FleetGlanceProps): VNode | null {
  const fleet = session.fleet;
  useEffect(() => {
    void fleet.show(THE_FLEET);
    return () => fleet.hide(THE_FLEET);
  }, [fleet]);
  const snapshot = signalOf(fleet.state).value.snapshot;
  if (snapshot === null) return null;
  const nowMs = now();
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
