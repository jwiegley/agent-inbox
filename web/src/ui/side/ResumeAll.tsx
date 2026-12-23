// Resume all (John's J266 of 2026-12-22): the one button that resumes every
// goal that stands stopped, but a session's with a question open that waits
// for him. It stands in the head of the fleet's summary
// (ui/stream/FleetGlance.tsx) and in the Fleet's (FleetHeader.tsx), drawn as
// the links of the summary's lines are, and a press of it is a press on the
// Resume of each. What it takes is core's to say (`InboxSession.resumable`),
// and what came of it its place's.
//
// It is in the page whether or not it is offered. Where it is not, it is
// disabled and the sheet does not draw it, and it keeps its room: so its
// coming and its going move nothing, under his finger least of all, and
// where it is not drawn no press, no key and no reader's software comes to
// it. It is a function of its props and keeps nothing.
import type { VNode } from "preact";
import * as L from "../../core/lines";

export interface ResumeAllProps {
  // Whether there is something for a press to resume, as its place offers it.
  offered: boolean;
  onPress: () => void;
}

export function ResumeAll({ offered, onPress }: ResumeAllProps): VNode {
  return (
    <button type="button" class="glance-link resume-all" data-testid="resume-all" aria-label={L.resumeAllGoals} disabled={!offered} onClick={onPress}>
      {L.resumeAll}
    </button>
  );
}
