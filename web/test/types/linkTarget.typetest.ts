import { linkTarget, setLinkTarget } from "../../src/core/markdown/links";
import type { LinkTarget } from "../../src/core/markdown/links";
declare const judged: LinkTarget;
declare const anchor: { href: string; target: string; rel: string };
declare const dest: string;
declare function takesTarget(target: LinkTarget): void;
takesTarget(judged);
// @ts-expect-error an object that only looks like a judged target is none (P3; W7's Task 15, M18)
takesTarget({ href: dest, host: "" });

// The one function that assigns an address takes what the link rule judged
// and no object that only resembles it. Above the expectation stands the same
// call with the rule's own result, which compiles: an expectation is met by
// any error on its line, so without that twin a change to the anchor's
// parameter would keep it satisfied while it held nothing.
const made = linkTarget(dest, "https://inbox.hera.lan");
if (made !== null) setLinkTarget(anchor, made);
setLinkTarget(anchor, judged);
// @ts-expect-error an address is set from no object literal
setLinkTarget(anchor, { href: dest, host: "" });
