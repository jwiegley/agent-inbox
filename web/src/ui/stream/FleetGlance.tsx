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
// says so, but where its goal has moved since. And a press leaves the Inbox
// empty, so that the summary stands for his next (`InboxSession.quickSay`).
//
// At the end of its head stands Resume all (John's J266 of 2026-12-22: "One
// press resumes every blocked or paused goal, on all hosts, except those
// with a question waiting for you."), offered where a press would resume two
// goals or more: one alone has its own link. The press is a press on the
// Resume of each, in one instant, and each line says what came of its own as
// it says it of a link's; nothing else says it. The button keeps its room
// where it is not offered (side/ResumeAll.tsx), and takes no press for
// GLANCE_STILL_MS from its coming, as the links of a line that has just come
// take none: the summary comes into the place of the last row he answered.
// What a line says of a press is the session's (side/quickSays.ts), so that
// it says the same of one made in the Fleet's head or from the palette.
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
import { useEffect, useRef } from "preact/hooks";
import type { InboxSession } from "../../core/app/session";
import { flaggedWord, flagMark } from "../../core/lines";
import type { FleetShown } from "../../core/side/shown";
import { glanceHead, glanceOfFleet, glanceSpoken, linkSpoken, whyText, GLANCE_LABEL, GLANCE_STILL_MS, GLANCE_WORD } from "../../core/stream/glance";
import type { Glance, GlanceAct, GlanceLine } from "../../core/stream/glance";
import { signalOf } from "../cells";
import { ResumeAll } from "../side/ResumeAll";

const THE_FLEET: FleetShown = { type: "fleet" };

export interface FleetGlanceProps {
  session: InboxSession;
  // The page's clock, in milliseconds since 1970: read in each drawing, and the model's own tick draws the summary again each second.
  now: () => number;
  timeZone: string;
}

export function FleetGlance({ session, now, timeZone }: FleetGlanceProps): VNode | null {
  const { fleet, says } = session;
  // Where each line stood at the last drawing, and since when: its place among the lines and its colour.
  const places = useRef(new Map<string, { index: number; colour: string; since: number }>());
  // Since when the head has offered Resume all; null while it does not.
  const offeredAt = useRef<number | null>(null);
  useEffect(() => {
    void fleet.show(THE_FLEET);
    return () => fleet.hide(THE_FLEET);
  }, [fleet]);
  void signalOf(fleet.state).value;
  void signalOf(says.said).value;
  // The Why link's question is the device's setting (J200), read at each drawing: a change in Settings is the next press's text.
  const why = whyText(signalOf(session.settings).value);
  const nowMs = now(), seen = glanceOfFleet(fleet, nowMs, timeZone, why);
  if (seen === null || seen.lines.length === 0) return null;
  const stood = new Map<string, { index: number; colour: string; since: number }>();
  seen.lines.forEach((line, index) => {
    const was = places.current.get(line.id);
    stood.set(line.id, was !== undefined && was.index === index && was.colour === line.colour ? was : { index, colour: line.colour, since: nowMs });
  });
  places.current = stood;
  const offered = session.resumable().length > 1;
  offeredAt.current = offered ? offeredAt.current ?? nowMs : null;
  const still = (since: number | null | undefined): boolean => since !== null && since !== undefined && now() - since >= GLANCE_STILL_MS;
  return (
    <GlanceDrawn seen={seen} offered={offered} wordOf={(id) => says.wordOf(id, nowMs)}
      onPress={(line, act) => {
        if (still(places.current.get(line.id)?.since) && says.takes(line, act, now())) void says.say(line, act);
      }}
      onResumeAll={() => {
        if (still(offeredAt.current)) says.resumeEach(session.resumable());
      }} />
  );
}

export interface GlanceDrawnProps {
  // The summary, as core made it.
  seen: Glance;
  // Whether its head offers Resume all.
  offered: boolean;
  // What the line of a session, by its id, says of the last press on it; null for nothing.
  wordOf: (id: string) => string | null;
  // A link of a line was pressed.
  onPress: (line: GlanceLine, act: GlanceAct) => void;
  onResumeAll: () => void;
}

// The summary, drawn of core's one value. A function of its props, which calls no hook.
export function GlanceDrawn({ seen, offered, wordOf, onPress, onResumeAll }: GlanceDrawnProps): VNode {
  return (
    <section class="glance" data-testid="fleet-glance" aria-label={GLANCE_LABEL}>
      <div class="glance-top">
        <h2 class="glance-head label" data-testid="fleet-glance-head">{glanceHead(seen.counts)}</h2>
        <ResumeAll offered={offered} onPress={onResumeAll} />
      </div>
      <ul class="glance-lines">
        {seen.lines.map((line) => {
          const word = wordOf(line.id);
          return (
            <li class="glance-line" key={line.id} data-colour={line.colour} data-old={line.old ? "" : undefined} data-testid="fleet-glance-line">
              <span class="glance-dot" aria-hidden="true" />
              <span class="glance-title">{line.title}</span>
              {line.acts.map((act) => (
                <button type="button" class="glance-link" key={act.kind} data-testid="fleet-glance-link" data-act={act.kind} aria-label={linkSpoken(act, line.title)}
                  title={act.says} onClick={() => onPress(line, act)}>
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
              {/* The flag he has set on the session (J272), at the line's very end, in the list's own margin: it takes no room of the line, so its
                  coming and its going move nothing of it. */}
              {line.flagged && <span class="glance-flag" data-testid="fleet-glance-flag" role="img" aria-label={flaggedWord}>{flagMark}</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
