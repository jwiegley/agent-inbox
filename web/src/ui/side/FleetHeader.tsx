// The head of the Fleet's list (C10.2, S10.4; the look-and-feel addendum,
// 4.5): the Fleet's own line under the frame's freshness line, the room of
// the one line under that, and the search. The header is one line always,
// cut at its end by the sheet, and the list's line is drawn in a room that
// is there with a line or without one, so that neither's coming, changing or
// going moves a row under a finger. The room is a status, in the page from
// the start, so that a reader's software hears the line when it comes.
//
// At the end of that room stands Resume all (John's J266 of 2026-12-22), so
// that he can press it while the Inbox lists rows still, on a phone too,
// where the fleet's summary with its lines is not to be had. Its own room is
// kept where it is not offered (ResumeAll.tsx). No line of the Fleet says
// what came of a press, so the head does, in that one room and in the place
// of the list's line, for as long as a line of the summary says it: that it
// is on its way, and then to how many goals Resume was sent. One that did
// not go is said on the strip, as a message that did not go is.
//
// The words are core's (core/side/fleetScreen.ts): this draws them and
// decides nothing. The search's words are the screen's, handed in, and each
// change is handed back; they are shown nowhere else and stored nowhere. The
// browser is told to keep, complete and check nothing of them either (W5's
// fix wave, X16), as the History's search and the palette's field are:
// without `autocomplete="off"` an engine may save a field's value with the
// entry it keeps for a tab's restore, which no purge of the page reaches.
// This rests on the engines' rule that a control whose autocomplete is off
// is left out of the saved form state. It is measured for Playwright's
// headless Chromium alone (the parity pass's Task 37,
// `noFieldsWordsAreKeptByTheBrowser` of e2e/parity.spec.ts): a word typed
// into the field stood in no file of the browser's own. What a desktop
// Chrome or a phone's browser keeps for its tab restore is John's to see
// (his row JD.11 of README.md). It is a function of its props and keeps
// nothing.
import type { VNode } from "preact";
import * as L from "../../core/lines";
import { ResumeAll } from "./ResumeAll";

// Resume all in the Fleet's head: whether it is offered, what its last press came to while that is said, null for nothing, and its press.
export interface FleetResume { offered: boolean; said: string | null; onPress: () => void }

export interface FleetHeaderProps {
  // The Fleet's own line; empty with no snapshot.
  header: string;
  // The one line under it; null for none.
  line: string | null;
  resume: FleetResume;
  // The words sought.
  query: string;
  onQuery: (words: string) => void;
}

export function FleetHeader({ header, line, resume, query, onQuery }: FleetHeaderProps): VNode {
  const under = resume.said ?? line;
  return (
    <>
      <p class="fleet-header row-mark" data-testid="fleet-header">{header}</p>
      <div class="fleet-under">
        <div class="fleet-line row-mark" role="status">{under !== null && <span data-testid="fleet-line">{under}</span>}</div>
        <ResumeAll offered={resume.offered} onPress={resume.onPress} />
      </div>
      <div class="fleet-search">
        <input type="search" class="field" data-testid="fleet-search" aria-label={L.search} placeholder={L.search} autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck={false} value={query}
          onInput={(event) => onQuery(event.currentTarget.value)} />
      </div>
    </>
  );
}
