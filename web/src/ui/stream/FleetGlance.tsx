// The fleet at a glance (J158): where an Inbox that lists nothing leaves
// him, one line a session with its colour, its title, the Fleet's word for
// it and its host. A line takes no press. A Pi session's whose goal reads
// Paused or Blocked has two links after its title (J198, J199, John's words
// of 2026-12-09): Resume, which sends that session `/goal-resume`, and Why,
// which asks it why it is paused or blocked and what he can do, in his own
// words or in those he wrote in Settings (J200), each at once on a press.
// The line then says that the word is on its way, that hera took it, or
// hera's reason where she did not, in the room of its own word and host,
// which give way to it while it stands: nothing of the line is made
// narrower or moved by its coming or its going, the links least of all,
// which stand under the finger that has just pressed one (seen in a browser
// on 2026-12-09, on the first form: it stood between the links and the
// word, a title cut by its ellipsis gave it its room, and the links moved
// left by as much). The links of a line that has just changed its colour or
// its place take no press for GLANCE_STILL_MS, so that a line that moved
// under his finger sends nothing; none is taken while a word of the line is
// on its way; and a link whose word hera took takes none while the line
// says so. And a press leaves the Inbox empty, so that the summary stands
// for his next (`InboxSession.quickSay`).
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
import { glance, glanceHead, glanceSpoken, linkSpoken, whyText, GLANCE_LABEL, GLANCE_SAID_MS, GLANCE_SENDING, GLANCE_SENT, GLANCE_STILL_MS, GLANCE_WORD } from "../../core/stream/glance";
import type { GlanceAct, GlanceLine } from "../../core/stream/glance";
import { signalOf } from "../cells";

const THE_FLEET: FleetShown = { type: "fleet" };

export interface FleetGlanceProps {
  session: InboxSession;
  // The page's clock, in milliseconds since 1970: read in each drawing, and the model's own tick draws the summary again each second.
  now: () => number;
  timeZone: string;
}

// What a line says of the last press on one of its links, `kind`: on its way (`line` null, `done` false), taken (`done`), or hera's line; and when it was pressed.
interface Said { kind: GlanceAct["kind"]; done: boolean; line: string | null; at: number }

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
  // The Why link's question is the device's setting (J200), read at each drawing: a change in Settings is the next press's text.
  const why = whyText(signalOf(session.settings).value);
  if (snapshot === null) return null;
  const nowMs = now();
  const seen = glance(snapshot.sessions.flatMap((one) => fleet.fleetRow(one, nowMs, timeZone) ?? []), new Map(snapshot.sessions.map((one) => [one.id, one.tool])), why);
  if (seen.lines.length === 0) return null;
  const stood = new Map<string, { index: number; colour: string; since: number }>();
  seen.lines.forEach((line, index) => {
    const was = places.current.get(line.id);
    stood.set(line.id, was !== undefined && was.index === index && was.colour === line.colour ? was : { index, colour: line.colour, since: nowMs });
  });
  places.current = stood;
  const saidOf = (line: GlanceLine): string | null => {
    const one = said.get(line.id);
    if (one === undefined || nowMs - one.at > GLANCE_SAID_MS) return null;
    return one.line ?? (one.done ? GLANCE_SENT : GLANCE_SENDING);
  };
  const press = (line: GlanceLine, act: GlanceAct): void => {
    const at = now(), place = places.current.get(line.id), one = said.get(line.id);
    if (place === undefined || at - place.since < GLANCE_STILL_MS) return;
    if (one !== undefined && one.line === null && at - one.at <= GLANCE_SAID_MS && (!one.done || one.kind === act.kind)) return;
    const put = (next: Said): void => setSaid((was) => new Map(was).set(line.id, next));
    put({ kind: act.kind, done: false, line: null, at });
    void session.quickSay(line.id, act.text, act.asCommand).then(
      (refusal) => put({ kind: act.kind, done: refusal === null, line: refusal, at }),
      () => put({ kind: act.kind, done: false, line: session.offlineLine(), at }),
    );
  };
  return (
    <section class="glance" data-testid="fleet-glance" aria-label={GLANCE_LABEL}>
      <h2 class="glance-head label" data-testid="fleet-glance-head">{glanceHead(seen.counts)}</h2>
      <ul class="glance-lines">
        {seen.lines.map((line) => {
          const word = saidOf(line);
          return (
            <li class="glance-line" key={line.id} data-colour={line.colour} data-old={line.old ? "" : undefined} data-testid="fleet-glance-line">
              <span class="glance-dot" aria-hidden="true" />
              <span class="glance-title">{line.title}</span>
              {line.acts.map((act) => (
                <button type="button" class="glance-link" key={act.kind} data-testid="fleet-glance-link" data-act={act.kind} aria-label={linkSpoken(act, line.title)}
                  title={act.says} onClick={() => press(line, act)}>
                  {act.label}
                </button>
              ))}
              <span class="glance-end" data-said={word === null ? undefined : ""}>
                <span class="glance-word">
                  <span class="vh">{glanceSpoken(line.colour)}</span>
                  {line.word ?? GLANCE_WORD[line.colour]}
                </span>
                <span class="glance-host">{line.host}</span>
                {/* The status is there from the line's first drawing with its links, empty, so that a reader's software hears what comes into it. */}
                {(line.acts.length > 0 || word !== null) && <span class="glance-said" data-testid="fleet-glance-said" role="status" title={word ?? undefined}>{word}</span>}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
