// The tab's icon with the count drawn on it (J228, John's word of
// 2026-12-16: "I'm also not yet seeing badges or notifications from Firefox";
// the design, section 8). A pinned tab shows its icon and never its title,
// and Firefox has no app badge (browserBadge of ports.ts), so the count the
// title carries is drawn on the icon itself, in every browser: the page's own
// icon, the one its link names as the page was served, on a canvas of
// ICON_SIDE pixels a side, and at its upper right a filled disc that holds
// iconCount's text (core/lines.ts), widened to a lozenge for two characters
// and for three. The link is then given the canvas as a PNG in a data: URL,
// which the policy's `img-src` allows. At 0 the link is given back what it
// named. The number is a count of rows: no word of any session reaches the
// icon, as none reaches the title.
//
// The icon is loaded once, at the first count above 0, and drawn again only
// when what is drawn would change. A badge that could not be drawn stops
// nothing of the page: a document without the link or without a canvas, a
// picture that did not load (asked for again at the next change) and a
// canvas that throws each leave the page's own icon, never an earlier count,
// and nothing is thrown. Each such failure is told, once, to `onFault` (the
// audit of 2026-12-16, finding 4: until then every one was swallowed, and a
// browser that drew no count on a tab said so nowhere): an IconFault, whose
// name says which step failed and the name of the error it failed with, and
// no message of that error, as the page's console takes a fault
// (faultReport of core/net/sync.ts). The page writes it a moment later, and
// only while it still stands (toldByAPageThatStands).
//
// This is the third and last file in which an address is set (the scan's
// rule `href`, test/policy/scan.ts), and the address is either the one the
// page's link named as it was served or the data: URL the canvas made a line
// earlier: never one a session, hera or John wrote.
import { iconCount } from "../core/lines";

// The tab's icon among the page's links (index.html).
const ICON_LINK = 'link[rel="icon"]';
// The canvas's side: four times a tab's 16 pixels, and twice what a dense screen draws there.
const ICON_SIDE = 64;
// The disc: its radius, so that it is 11 of a tab's 16 pixels high; its red, which is 3.8:1 on the icon's ground; and the white of its digits, 4.8:1 on the red.
const BADGE_RADIUS = 22;
const BADGE_FILL = "#d93025";
const BADGE_INK = "#ffffff";
// The digits' size for one character, for two and for three, and the room kept at each side of them.
const BADGE_FONTS: readonly [number, number, number] = [40, 36, 30];
const BADGE_PAD = 6;

// The link, the canvas and its pen, as much as the drawing asks of each, so that a test needs no page.
interface IconLink { getAttribute(name: string): string | null; setAttribute(name: string, value: string): void }
interface IconPen {
  fillStyle: unknown;
  font: string;
  textAlign: string;
  textBaseline: string;
  drawImage(picture: unknown, x: number, y: number, width: number, height: number): void;
  measureText(text: string): { width: number; actualBoundingBoxAscent?: number; actualBoundingBoxDescent?: number };
  beginPath(): void;
  arc(x: number, y: number, radius: number, from: number, to: number): void;
  closePath(): void;
  fill(): void;
  fillText(text: string, x: number, y: number, maxWidth: number): void;
}
interface IconCanvas { width: number; height: number; getContext(kind: "2d"): IconPen | null; toDataURL(type: string): string }
export interface IconDocument { querySelector(selector: string): IconLink | null; createElement(tag: "canvas"): IconCanvas }

// The steps of the icon that can fail: the document was asked for its link, and gave none, or one that names nothing; the link was
// given an address; the page's own icon was loaded; the count was drawn on it.
export type IconStep = "link" | "address" | "picture" | "drawing";

// A failure of the tab's icon, as `onFault` is told it. Its name is the step
// and the name of what the step failed with (the type of what was thrown,
// where that is no error): `IconFault(picture: EncodingError)`. The error's
// message is never carried.
export class IconFault extends Error {
  readonly step: IconStep;

  constructor(step: IconStep, cause: unknown) {
    super("the tab's icon: " + step);
    this.step = step;
    this.name = "IconFault(" + step + ": " + (cause instanceof Error ? cause.name : typeof cause) + ")";
  }
}

// How long after a failure of the icon a page tells it.
export const FAULT_TOLD_AFTER_MS = 1_000;

// The window, as much as the telling of the icon's faults asks of it.
interface IconWindow { setTimeout(run: () => void, ms: number): unknown; addEventListener(type: "pagehide" | "pageshow", listener: () => void): void }

// What a page hands `browserIcon` for its faults: each is written by
// `write` FAULT_TOLD_AFTER_MS after it came, and only by a page that still
// stands then. A page on its way out writes none: a navigation cuts the
// loading of the icon's picture, which is no failure of the icon, and WebKit
// cuts it as the navigation begins, before the page hears `pagehide` (seen
// 2026-12-17 in Playwright's WebKit, where a page that was loaded anew while
// its picture was on its way wrote the fault at once). So the fault waits:
// a page that has gone by then runs no timer, and a fault is written only
// where the page has heard no `pagehide` since it came. One that comes to a
// page which has heard `pagehide` and no `pageshow` since is written by no
// one.
//
// A `pageshow` gives back nothing of what came before it. A page the
// browser keeps whole, in its back-forward cache, is frozen there with its
// timers, and the timer of a fault of the navigation it left by fires once
// the page is restored, after its `pageshow`: a flag that `pageshow`
// cleared had that page write the cut picture of the very navigation it
// came back from (audit 48, finding 6). So each fault is held to the
// leavings the page had heard as it came. What fails on the restored page
// from then on, for a picture asked anew, is told as on any page that
// stands.
export function toldByAPageThatStands(win: IconWindow, write: (fault: IconFault) => void): (fault: IconFault) => void {
  // Whether the page has heard `pagehide` and no `pageshow` since; and how often it has heard `pagehide`.
  let leaving = false, left = 0;
  win.addEventListener("pagehide", () => {
    leaving = true;
    left += 1;
  });
  win.addEventListener("pageshow", () => {
    leaving = false;
  });
  return (fault) => {
    if (leaving) return;
    const before = left;
    win.setTimeout(() => {
      if (left === before) write(fault);
    }, FAULT_TOLD_AFTER_MS);
  };
}

// The picture at `href`, once the browser has decoded it.
function decodedPicture(href: string): Promise<unknown> {
  const picture = new Image();
  picture.src = href;
  return picture.decode().then(() => picture);
}

// The icon with `label` on it, as a PNG's data: URL. It throws where the document gives no canvas, no pen or no PNG.
function badgedIcon(doc: IconDocument, picture: unknown, label: string): string {
  const canvas = doc.createElement("canvas");
  canvas.width = ICON_SIDE;
  canvas.height = ICON_SIDE;
  const pen = canvas.getContext("2d");
  if (pen === null) throw new Error("no canvas to draw on");
  pen.drawImage(picture, 0, 0, ICON_SIDE, ICON_SIDE);
  const size = label.length === 1 ? BADGE_FONTS[0] : label.length === 2 ? BADGE_FONTS[1] : BADGE_FONTS[2];
  pen.font = "bold " + String(size) + "px sans-serif";
  const measured = pen.measureText(label);
  // The disc for one character; a lozenge as wide as the text asks, and no wider than the icon, for more.
  const width = Math.max(2 * BADGE_RADIUS, Math.min(ICON_SIDE, Math.ceil(measured.width) + 2 * BADGE_PAD));
  const left = ICON_SIDE - width + BADGE_RADIUS, right = ICON_SIDE - BADGE_RADIUS;
  pen.beginPath();
  pen.arc(left, BADGE_RADIUS, BADGE_RADIUS, Math.PI / 2, Math.PI * 1.5);
  pen.arc(right, BADGE_RADIUS, BADGE_RADIUS, -Math.PI / 2, Math.PI / 2);
  pen.closePath();
  pen.fillStyle = BADGE_FILL;
  pen.fill();
  // The text at the disc's middle, by the height of its own ink where the engine measures it.
  const up = measured.actualBoundingBoxAscent ?? size * 0.72, down = measured.actualBoundingBoxDescent ?? 0;
  pen.fillStyle = BADGE_INK;
  pen.textAlign = "center";
  pen.textBaseline = "alphabetic";
  pen.fillText(label, (left + right) / 2, BADGE_RADIUS + (up - down) / 2, width - 2);
  const url = canvas.toDataURL("image/png");
  if (!url.startsWith("data:image/png")) throw new Error("no PNG of the canvas");
  return url;
}

// The icon of `doc` as what the root sets a count on: `set` takes the count
// the title carries, and 0 for none. `onFault` is told each failure, and
// what it throws in turn is dropped: the icon never throws. `pictureAt`
// loads the page's icon, the browser's own way unless a test hands another.
export function browserIcon(doc: IconDocument, onFault: (fault: IconFault) => void, pictureAt: (href: string) => Promise<unknown> = decodedPicture): { set(count: number): void } {
  const tell = (step: IconStep, cause: unknown): void => {
    try {
      onFault(new IconFault(step, cause));
    } catch {
      // Nothing is left to tell.
    }
  };
  // The link and what it named as the page was served; null where the document has none, and then nothing is ever drawn.
  let link: IconLink | null = null, original: string | null = null;
  try {
    link = doc.querySelector(ICON_LINK);
    original = link === null ? null : link.getAttribute("href");
    if (original === null) tell("link", new Error(link === null ? "no icon link" : "the icon link names nothing"));
  } catch (error) {
    link = null;
    tell("link", error);
  }
  // The page's icon once it was asked for; the text the icon is to carry, null for none; and whether the link now names a drawing.
  let loaded: Promise<unknown> | null = null;
  let wanted: string | null = null;
  let drawn = false;
  const put = (address: string, isDrawing: boolean): void => {
    try {
      link?.setAttribute("href", address);
      drawn = isDrawing;
    } catch (error) {
      // The link keeps what it names.
      tell("address", error);
    }
  };
  return {
    set: (count) => {
      const label = iconCount(count);
      if (label === wanted) return;
      wanted = label;
      if (link === null || original === null) return;
      const own = original;
      if (label === null) {
        if (drawn) put(own, false);
        return;
      }
      if (loaded === null) {
        const asked = Promise.resolve().then(() => pictureAt(own));
        loaded = asked;
        // A picture that did not load is told here, once for each asking, however many counts waited for it.
        asked.catch((error: unknown) => {
          if (loaded === asked) loaded = null;
          tell("picture", error);
        });
      }
      loaded.then((picture) => {
        // A count that changed while the picture was on its way is drawn by its own asking, or was put away.
        if (wanted !== label) return;
        let address: string;
        try {
          address = badgedIcon(doc, picture, label);
        } catch (error) {
          tell("drawing", error);
          if (drawn) put(own, false);
          return;
        }
        put(address, true);
      }, () => {
        if (wanted === label && drawn) put(own, false);
      });
    },
  };
}
