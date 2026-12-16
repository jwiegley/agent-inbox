// The tab's icon with the count on it (J228; src/ui/tabIcon.ts), over a
// stand-in for the document: a link that records each address it was given,
// a canvas whose pen writes down what it was asked to draw and whose PNG's
// address names the text drawn, and a picture the test hands over when it
// chooses. Node has no canvas: what an engine draws with these calls is the
// browser cases' (e2e/last-row.spec.ts, its last case).
import { describe, expect, it } from "vitest";
import { browserIcon } from "../../src/ui/tabIcon";
import type { IconDocument } from "../../src/ui/tabIcon";
import { settle } from "../support/clock";
import { readText } from "../support/node";

const OWN = "/icons/icon-192.png";
const PICTURE = { the: "page's own icon" };

// What a test may have go wrong, each as the browser would.
interface Faults {
  // The document has no icon link, or cannot be asked for it; or the link names nothing.
  link?: "none" | "throws" | "bare";
  // The link refuses an address.
  refuses?: boolean;
  // The document makes no canvas; the canvas gives no pen; the pen cannot draw the picture; the canvas gives no PNG, or throws for one.
  canvas?: "throws" | "no pen" | "no picture" | "no png" | "tainted";
  // The picture's own promise, where the test settles it by hand; else it is loaded at once.
  picture?: () => Promise<unknown>;
  // How wide the pen says a character is.
  charWidth?: number;
}

interface Tab {
  doc: IconDocument;
  // What the link names now, each address it was given, each selector the document was asked, each picture asked for, and each canvas's calls.
  href: () => string | null;
  given: string[];
  selected: string[];
  asked: string[];
  canvases: string[][];
  pictureAt: (href: string) => Promise<unknown>;
  faults: Faults;
}

function tab(faults: Faults = {}): Tab {
  let href: string | null = faults.link === "bare" ? null : OWN;
  const given: string[] = [], selected: string[] = [], asked: string[] = [], canvases: string[][] = [];
  const link = {
    getAttribute: (name: string): string | null => (name === "href" ? href : null),
    setAttribute: (name: string, value: string): void => {
      if (held.faults.refuses === true) throw new Error("the link takes no address");
      if (name !== "href") throw new Error("only the address is set");
      given.push(value);
      href = value;
    },
  };
  const doc: IconDocument = {
    querySelector: (selector) => {
      selected.push(selector);
      if (faults.link === "throws") throw new Error("the document cannot be asked");
      return faults.link === "none" ? null : link;
    },
    createElement: (tag) => {
      if (held.faults.canvas === "throws") throw new Error("no canvas");
      const calls: string[] = [tag];
      canvases.push(calls);
      let text = "";
      const pen = {
        fillStyle: "" as unknown,
        font: "",
        textAlign: "",
        textBaseline: "",
        drawImage: (picture: unknown, x: number, y: number, width: number, height: number): void => {
          if (held.faults.canvas === "no picture") throw new Error("the picture is broken");
          calls.push("picture " + (picture === PICTURE ? "own" : "another") + " " + [x, y, width, height].join(" "));
        },
        measureText: (measured: string) => ({ width: measured.length * (held.faults.charWidth ?? 20), actualBoundingBoxAscent: 28, actualBoundingBoxDescent: 0 }),
        beginPath: (): void => { calls.push("begin"); },
        arc: (x: number, y: number, radius: number): void => { calls.push("arc " + [x, y, radius].join(" ")); },
        closePath: (): void => { calls.push("close"); },
        fill: (): void => { calls.push("fill " + String(pen.fillStyle)); },
        fillText: (drawn: string, x: number, y: number, maxWidth: number): void => {
          text = drawn;
          calls.push("text " + drawn + " " + [x, y, maxWidth].join(" ") + " " + String(pen.fillStyle) + " " + pen.font + " " + pen.textAlign + " " + pen.textBaseline);
        },
      };
      const canvas = {
        width: 0,
        height: 0,
        getContext: (kind: "2d") => {
          calls.push("pen " + kind + " " + String(canvas.width) + "x" + String(canvas.height));
          return held.faults.canvas === "no pen" ? null : pen;
        },
        toDataURL: (type: string): string => {
          if (held.faults.canvas === "tainted") throw new Error("the canvas may not be read");
          calls.push("png " + type);
          return held.faults.canvas === "no png" ? "data:," : "data:image/png;drawn," + text;
        },
      };
      return canvas;
    },
  };
  const held: Tab = {
    doc, href: () => href, given, selected, asked, canvases, faults,
    pictureAt: (address) => {
      asked.push(address);
      return held.faults.picture === undefined ? Promise.resolve(PICTURE) : held.faults.picture();
    },
  };
  return held;
}

// A promise the test settles.
function later(): { promise: Promise<unknown>; resolve: (value: unknown) => void; reject: (error: unknown) => void } {
  let resolve: (value: unknown) => void = () => undefined, reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<unknown>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

describe("the tab's icon carries the title's count (J228)", () => {
  it("aCountAboveNoneIsDrawnOnThePagesOwnIconAndNoneGivesTheLinkBackWhatItNamed", async () => {
    const page = tab();
    const icon = browserIcon(page.doc, page.pictureAt);
    // The link is the tab's icon, and nothing is loaded or set before a count.
    expect([page.selected, page.asked, page.given]).toEqual([['link[rel="icon"]'], [], []]);
    icon.set(3);
    await settle();
    expect(page.href()).toBe("data:image/png;drawn,3");
    expect(page.asked).toEqual([OWN]);
    icon.set(12);
    await settle();
    expect(page.href()).toBe("data:image/png;drawn,12");
    // At 0 the link names what it named as the page was served, at once.
    icon.set(0);
    expect(page.href()).toBe(OWN);
    expect(page.given).toEqual(["data:image/png;drawn,3", "data:image/png;drawn,12", OWN]);
    // And a count after it is drawn again, on the picture loaded once.
    icon.set(1);
    await settle();
    expect([page.href(), page.asked]).toEqual(["data:image/png;drawn,1", [OWN]]);
  });

  it("theDrawingIsThePagesIconWithARedDiscAtItsUpperRightAndTheCountInWhite", async () => {
    const page = tab();
    browserIcon(page.doc, page.pictureAt).set(7);
    await settle();
    // A canvas of 64 pixels a side; the icon over all of it; the disc, of radius 22, against the top and the right; the digit at its middle, by its own ink's height.
    expect(page.canvases).toEqual([["canvas", "pen 2d 64x64", "picture own 0 0 64 64", "begin", "arc 42 22 22", "arc 42 22 22", "close", "fill #d93025",
      "text 7 42 36 42 #ffffff bold 40px sans-serif center alphabetic", "png image/png"]]);
  });

  it("theDiscWidensToALozengeForMoreCharactersAndNeverPastTheIcon", async () => {
    const page = tab();
    const icon = browserIcon(page.doc, page.pictureAt);
    icon.set(42);
    await settle();
    icon.set(128);
    await settle();
    const arcs = page.canvases.map((calls) => calls.filter((call) => call.startsWith("arc ") || call.startsWith("text ")));
    // Two characters of 20 pixels and 6 at each side: 52 wide, its left end's middle at 34. Three would ask 72, and are given the icon's 64.
    expect(arcs).toEqual([["arc 34 22 22", "arc 42 22 22", "text 42 38 36 50 #ffffff bold 36px sans-serif center alphabetic"],
      ["arc 22 22 22", "arc 42 22 22", "text 99+ 32 36 62 #ffffff bold 30px sans-serif center alphabetic"]]);
  });

  it("anUnchangedCountDrawsNothingAgainAndThePictureIsLoadedOnce", async () => {
    const page = tab();
    const icon = browserIcon(page.doc, page.pictureAt);
    for (const count of [3, 3, 3]) {
      icon.set(count);
      await settle();
    }
    expect([page.canvases.length, page.given, page.asked]).toEqual([1, ["data:image/png;drawn,3"], [OWN]]);
    // Above 99 every count is drawn as one text, once.
    for (const count of [100, 250, 101]) {
      icon.set(count);
      await settle();
    }
    expect([page.canvases.length, page.given, page.asked]).toEqual([2, ["data:image/png;drawn,3", "data:image/png;drawn,99+"], [OWN]]);
    // And 0 twice sets the link once.
    icon.set(0);
    icon.set(0);
    expect(page.given).toEqual(["data:image/png;drawn,3", "data:image/png;drawn,99+", OWN]);
  });

  it("noCountBeforeAnyTouchesNothing", async () => {
    const page = tab();
    const icon = browserIcon(page.doc, page.pictureAt);
    icon.set(0);
    icon.set(Number.NaN);
    icon.set(-4);
    await settle();
    expect([page.given, page.asked, page.canvases, page.href()]).toEqual([[], [], [], OWN]);
  });

  it("aCountThatChangesWhileThePictureIsOnItsWayIsDrawnOnceAsItThenStands", async () => {
    const coming = later();
    const page = tab({ picture: () => coming.promise });
    const icon = browserIcon(page.doc, page.pictureAt);
    icon.set(3);
    icon.set(5);
    await settle();
    expect([page.given, page.asked]).toEqual([[], [OWN]]);
    coming.resolve(PICTURE);
    await settle();
    expect([page.given, page.canvases.length]).toEqual([["data:image/png;drawn,5"], 1]);

    // And one that went back to none before the picture came draws nothing at all.
    const slow = later();
    const other = tab({ picture: () => slow.promise });
    const emptied = browserIcon(other.doc, other.pictureAt);
    emptied.set(3);
    emptied.set(0);
    slow.resolve(PICTURE);
    await settle();
    expect([other.given, other.canvases, other.href()]).toEqual([[], [], OWN]);
  });

  it("aBadgeThatCannotBeDrawnLeavesThePagesIconAndThrowsNothing", async () => {
    const faults: Faults[] = [{ link: "none" }, { link: "throws" }, { link: "bare" }, { refuses: true }, { canvas: "throws" }, { canvas: "no pen" }, { canvas: "no picture" },
      { canvas: "no png" }, { canvas: "tainted" }, { picture: () => Promise.reject(new Error("the icon did not load")) },
      { picture: () => { throw new Error("no picture can be asked for"); } }];
    for (const fault of faults) {
      const page = tab(fault);
      const icon = browserIcon(page.doc, page.pictureAt);
      expect(() => { icon.set(4); icon.set(9); icon.set(0); icon.set(120); }, JSON.stringify(fault)).not.toThrow();
      // Nothing is left unhandled: a rejection that nobody took would fail the run.
      await settle();
      expect([page.given, page.href()], JSON.stringify(fault)).toEqual([[], fault.link === "bare" ? null : OWN]);
    }
  });

  it("aPictureThatDidNotLoadIsAskedForAgainAtTheNextChange", async () => {
    let fails = true;
    const page = tab({ picture: () => (fails ? Promise.reject(new Error("offline")) : Promise.resolve(PICTURE)) });
    const icon = browserIcon(page.doc, page.pictureAt);
    icon.set(2);
    await settle();
    // The same count asks nothing again: the icon is drawn when the count changes.
    icon.set(2);
    await settle();
    expect([page.given, page.asked]).toEqual([[], [OWN]]);
    fails = false;
    icon.set(3);
    await settle();
    expect([page.given, page.asked]).toEqual([["data:image/png;drawn,3"], [OWN, OWN]]);
  });

  it("aDrawingThatFailsAfterOneThatStoodLeavesThePagesOwnIconAndNeverTheEarlierCount", async () => {
    const page = tab();
    const icon = browserIcon(page.doc, page.pictureAt);
    icon.set(3);
    await settle();
    expect(page.href()).toBe("data:image/png;drawn,3");
    page.faults.canvas = "tainted";
    icon.set(4);
    await settle();
    expect(page.given).toEqual(["data:image/png;drawn,3", OWN]);
    // The next count that can be drawn is.
    page.faults.canvas = undefined;
    icon.set(5);
    await settle();
    expect(page.href()).toBe("data:image/png;drawn,5");
  });
});

// The wiring, read from the text of the page's start and of its root (the count itself is nav.test.ts's pin: the
// title's own expression, `titled`, and no other).
describe("the tab's icon: its wiring (J228)", () => {
  const main = readText("src/main.tsx"), shell = readText("src/ui/App.tsx");

  it("thePagesStartMakesTheIconOverTheDocumentAndTheRootSetsTheTitlesCountOnIt", () => {
    expect(main).toContain('import { browserIcon } from "./ui/tabIcon";');
    expect(main).toContain("  const icon = browserIcon(document);\n");
    expect(main.match(/browserIcon\(/g)).toHaveLength(1);
    expect(main).toContain(" timeZone={timeZone} icon={icon} />, root);");
    expect(shell).toContain("  const titled = session === null ? titleCount(counts) : streamListed;\n  const title = pageTitle(titled, positronOnScreen);\n");
    expect(shell).toContain("  useEffect(() => {\n    icon.set(titled ?? 0);\n  }, [icon, titled]);");
    // The app's badge keeps its own port and its own drive (ports.ts, inboxApp.ts): the icon is no member of the app's environment.
    expect(main).toContain("badge: browserBadge(),");
    expect(readText("src/core/app/inboxApp.ts")).not.toMatch(/icon/i);
  });

  it("theAddressTheLinkIsGivenIsThePagesOwn", () => {
    const source = readText("src/ui/tabIcon.ts");
    // Two places give the link an address, through one function: the canvas's own PNG, and what the link named.
    expect(source.match(/\.setAttribute\(/g)).toHaveLength(1);
    expect(source).toContain('link?.setAttribute("href", address);');
    expect(source.match(/\bput\(/g)).toHaveLength(3);
    expect(source).toContain("put(badgedIcon(doc, picture, label), true);");
    expect(source.match(/put\(own, false\);/g)).toHaveLength(2);
    // The text on it is core's, a count's digits and no other word.
    expect(source).toContain("const label = iconCount(count);");
  });
});
