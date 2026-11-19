// Where a link in a text may go, and the one place an address is set (P3).
//
// A context is an agent's last response, which may repeat anything the agent
// read. A link in it to the page's own origin would be asked for as John,
// one to another scheme would run in the page or in another application,
// and an address that is drawn one way and parsed another would take him
// somewhere else than it says. So a link is drawn as a link only when
// linkTarget lets its destination through, with the host it goes to drawn
// beside it, and otherwise as its text; and setLinkTarget below is the one
// function of `src` that assigns an `href` (test/policy/scan.ts, the rules
// `href` and `jsx-href`).
//
// MarkdownBlocks.opens carried, and made stricter by P3: natively the rule
// was an https URL with a host, its scheme in either letter case, and the
// app's own scheme was refused by being another scheme. Here the scheme is
// the eight characters as written, and the page's own origin is https too,
// so it is refused by name.

// Where an anchor goes: `href` is the address as the URL parser wrote it, and
// `host` its host, with its port when it has one, to draw beside the link.
export interface LinkTarget { href: string; host: string }

// What every destination that may be a link begins with, as written.
const HTTPS = "https://";
// A character that no destination may hold: white space, a control, a
// format character (the invisible ones, those that turn the direction of the
// text among them), and a backslash, which the URL parser reads as a slash.
const NEVER = /[\p{White_Space}\p{Cc}\p{Cf}\\]/u;

// The target of a link whose destination is `dest`, on a page whose origin
// is `ownOrigin` (`location.origin`); `null` when it may not be a link.
// Every clause is needed:
// - `dest` begins with exactly the eight characters `https://`, and the
//   host follows them at once, with no third slash. The URL parser would
//   mend another letter case, a missing slash and one too many, and would
//   pass over white space before the scheme: the address is refused instead,
//   so that what is drawn names what is opened.
// - It holds no white space, no control, no format character and no
//   backslash, anywhere.
// - `new URL(dest)` does not throw.
// - The result's `protocol` is `https:`, its `hostname` is not empty, and
//   its `username` and `password` are empty: an address with a name before
//   its host reads as going to that name.
// - Its `origin` is not `ownOrigin`, however the destination wrote its host
//   and port.
export function linkTarget(dest: string, ownOrigin: string): LinkTarget | null {
  if (!dest.startsWith(HTTPS) || dest.startsWith("/", HTTPS.length) || NEVER.test(dest)) return null;
  let url: URL;
  try {
    url = new URL(dest);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname === "" || url.username !== "" || url.password !== "") return null;
  return url.origin === ownOrigin ? null : { href: url.href, host: url.host };
}

// Sets an anchor to open `target` in another browsing context that cannot
// reach this one and is told nothing of where it came from. The anchor is
// the DOM's, or any object with its three members.
export function setLinkTarget(anchor: { href: string; target: string; rel: string }, target: LinkTarget): void {
  anchor.href = target.href;
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
}
