// What `Copy id` says of the copy it made (John's decision J62 of
// 2026-11-24; the contracts' C11.7): `Copied` on the page's notice line for
// about 2 seconds after a copy the browser took, and `Could not copy.` after
// one it refused or could not make, by the same two outcomes as a pane's
// Copy, which says them in its button's place (J46; core/side/copySaid.ts).
// Before it `Copy id` on a row, an item and a chat said nothing either way,
// and a copy the browser refused looked like one that worked.
//
// The notice is the session's passing line (`line` of app/session.ts),
// which the session takes away 2 s after it was last set and the root shows
// on the page's one notice board for as long as it stands. The rule here is
// the word and its tone; the time is the session's. Nothing is held and
// nothing is stored: the id is an identifier and no Positron text, and it is
// handed to the write alone.
import * as L from "../lines";
import type { Tone } from "../notice";
import type { Cell } from "../observe";

// A press on `Copy id`: `write` makes the copy of `id` and answers whether
// the browser took it (copyText of ports.ts). A write that answers false,
// that rejects or that throws is a copy that was not made, and nothing is
// thrown to the press. When the write has ended, and not before, the word
// is said on `line`: the line is first taken away and then set, so that a
// word said again while it stands is a notice of its own with its own 2 s,
// as each outcome of a pane's Copy begins its word anew.
export async function copyId(id: string, write: (text: string) => Promise<boolean>, line: Cell<string | null>): Promise<void> {
  let took: boolean;
  try {
    took = await write(id);
  } catch {
    took = false;
  }
  line.set(null);
  line.set(took ? L.copied : L.couldNotCopy);
}

// The tone the page's notice draws the passing line `line` in: `success` for
// the word of a copy the browser took, which is no warning, and `warning`
// for every other line the session says, a copy that was not made among
// them.
export function passingTone(line: string): Tone {
  return line === L.copied ? "success" : "warning";
}
