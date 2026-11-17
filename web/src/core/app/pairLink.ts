// The pairing link (the design, 5.2): hera's terminal prints
// <origin>/pair#<code>, the one-time code in the fragment, which reaches no
// server and no log. The page reads the code from its own fragment, or from
// text John pastes into the pairing screen, since an installed app cannot be
// reached by the camera. Nothing here sends anything: a code is only offered
// to the flow, which waits for the tap.
import { isPairCode } from "../wire/ids";
import { parseRoute } from "./routes";

// The code of the page's own fragment, `location.hash`: "#" and exactly a
// pairing code. Anything else is null: no fragment, a fragment that is none,
// a code with anything before or after it.
export function codeFromFragment(hash: string): string | null {
  if (!hash.startsWith("#")) return null;
  const code = hash.slice(1);
  return isPairCode(code) ? code : null;
}

// The code that the page's own URL offers, from `location.pathname` and
// `location.hash`: the fragment's code on the route `/pair`, where hera's
// link puts it, and null on every other route, whatever the fragment holds.
// A fragment of a code's form elsewhere is no link of hera's, and is not to
// bring the pairing question over the page it was opened on.
export function codeFromLocation(pathname: string, hash: string): string | null {
  return parseRoute(pathname)?.name === "pair" ? codeFromFragment(hash) : null;
}

// The code of pasted text, as a terminal hands it over: the white space at
// its ends is trimmed, and what is left must be a bare code, or the pairing
// link of `origin`, the page's own, and nothing else. Another origin's link is
// no pairing link here: its code is another gateway's, and the comparison code
// covers the origin the page is served under. So is a link broken by a line
// end inside it, or with a prompt line before it.
export function codeFromPaste(text: string, origin: string): string | null {
  const pasted = text.trim();
  if (isPairCode(pasted)) return pasted;
  const before = origin + "/pair#";
  if (!pasted.startsWith(before)) return null;
  const code = pasted.slice(before.length);
  return isPairCode(code) ? code : null;
}
