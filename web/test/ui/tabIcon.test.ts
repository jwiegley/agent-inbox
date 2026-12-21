// The tab's icon with the count on it (J228; src/ui/tabIcon.ts), over a
// stand-in for the document: a link that records each address it was given,
// a canvas whose pen writes down what it was asked to draw and whose PNG's
// address names the text drawn, and a picture the test hands over when it
// chooses. Node has no canvas: what an engine draws with these calls is the
// browser cases' (e2e/last-row.spec.ts, its last case), and so is what the
// page's start and its root make of this port (e2e/tab-icon.spec.ts): no
// case here reads the text of a source file.
import { describe, expect, it } from "vitest";
import { iconCount } from "../../src/core/lines";
import { faultReport } from "../../src/core/net/sync";
import { browserIcon, FAULT_TOLD_AFTER_MS, IconFault, toldByAPageThatStands } from "../../src/ui/tabIcon";
import type { IconDocument } from "../../src/ui/tabIcon";
import { TestClock, settle } from "../support/clock";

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
  // What the canvas gives for its PNG, where a test says: an address that is no PNG of a canvas.
  png?: string;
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
  // What the icon told of a failure, each by its name, and the faults themselves; `tell` is what the icon is handed for them.
  told: string[];
  toldFaults: IconFault[];
  tell: (fault: IconFault) => void;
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
          return held.faults.png ?? (held.faults.canvas === "no png" ? "data:," : "data:image/png;drawn," + text);
        },
      };
      return canvas;
    },
  };
  const told: string[] = [], toldFaults: IconFault[] = [];
  const held: Tab = {
    doc, href: () => href, given, selected, asked, canvases, faults, told, toldFaults,
    tell: (fault) => {
      told.push(fault.name);
      toldFaults.push(fault);
    },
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
    const icon = browserIcon(page.doc, page.tell, page.pictureAt);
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
    // Nothing failed, and nothing was told.
    expect(page.told).toEqual([]);
  });

  it("theDrawingIsThePagesIconWithARedDiscAtItsUpperRightAndTheCountInWhite", async () => {
    const page = tab();
    browserIcon(page.doc, page.tell, page.pictureAt).set(7);
    await settle();
    // A canvas of 64 pixels a side; the icon over all of it; the disc, of radius 22, against the top and the right; the digit at its middle, by its own ink's height.
    expect(page.canvases).toEqual([["canvas", "pen 2d 64x64", "picture own 0 0 64 64", "begin", "arc 42 22 22", "arc 42 22 22", "close", "fill #d93025",
      "text 7 42 36 42 #ffffff bold 40px sans-serif center alphabetic", "png image/png"]]);
  });

  it("theDiscWidensToALozengeForMoreCharactersAndNeverPastTheIcon", async () => {
    const page = tab();
    const icon = browserIcon(page.doc, page.tell, page.pictureAt);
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
    const icon = browserIcon(page.doc, page.tell, page.pictureAt);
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
    const icon = browserIcon(page.doc, page.tell, page.pictureAt);
    icon.set(0);
    icon.set(Number.NaN);
    icon.set(-4);
    await settle();
    expect([page.given, page.asked, page.canvases, page.href(), page.told]).toEqual([[], [], [], OWN, []]);
  });

  it("aCountThatChangesWhileThePictureIsOnItsWayIsDrawnOnceAsItThenStands", async () => {
    const coming = later();
    const page = tab({ picture: () => coming.promise });
    const icon = browserIcon(page.doc, page.tell, page.pictureAt);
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
    const emptied = browserIcon(other.doc, other.tell, other.pictureAt);
    emptied.set(3);
    emptied.set(0);
    slow.resolve(PICTURE);
    await settle();
    expect([other.given, other.canvases, other.href()]).toEqual([[], [], OWN]);
    expect([page.told, other.told]).toEqual([[], []]);
  });

  // The audit of 2026-12-16, finding 4: each of these was swallowed, and a browser that drew no count said so nowhere. Each is told
  // once, by the step that failed, for the four counts set: a document without its link as the port is made, the others as the one
  // count that stands is drawn.
  it("aBadgeThatCannotBeDrawnLeavesThePagesIconThrowsNothingAndIsToldOnce", async () => {
    const faults: [Faults, string][] = [
      [{ link: "none" }, "IconFault(link: Error)"], [{ link: "throws" }, "IconFault(link: Error)"], [{ link: "bare" }, "IconFault(link: Error)"],
      [{ refuses: true }, "IconFault(address: Error)"],
      [{ canvas: "throws" }, "IconFault(drawing: Error)"], [{ canvas: "no pen" }, "IconFault(drawing: Error)"], [{ canvas: "no picture" }, "IconFault(drawing: Error)"],
      [{ canvas: "no png" }, "IconFault(drawing: Error)"], [{ canvas: "tainted" }, "IconFault(drawing: Error)"],
      [{ picture: () => Promise.reject(new Error("the icon did not load")) }, "IconFault(picture: Error)"],
      [{ picture: () => { throw new Error("no picture can be asked for"); } }, "IconFault(picture: Error)"],
    ];
    for (const [fault, name] of faults) {
      const page = tab(fault);
      const icon = browserIcon(page.doc, page.tell, page.pictureAt);
      expect(() => { icon.set(4); icon.set(9); icon.set(0); icon.set(120); }, JSON.stringify(fault)).not.toThrow();
      // Nothing is left unhandled: a rejection that nobody took would fail the run.
      await settle();
      expect([page.given, page.href(), page.told], JSON.stringify(fault)).toEqual([[], fault.link === "bare" ? null : OWN, [name]]);
    }
  });

  // What is told is the step and the failing error's name, as the page's console takes a fault (faultReport): never the error's message.
  it("aFaultNamesItsStepAndTheErrorsNameAndCarriesNoMessageOfIt", async () => {
    const decode = Object.assign(new Error("https://elsewhere.example/ could not be decoded"), { name: "EncodingError" });
    const page = tab({ picture: () => Promise.reject(decode) });
    browserIcon(page.doc, page.tell, page.pictureAt).set(2);
    await settle();
    const [fault] = page.toldFaults;
    if (fault === undefined) throw new Error("nothing was told");
    expect([fault instanceof IconFault, fault.step, fault.name, fault.message]).toEqual([true, "picture", "IconFault(picture: EncodingError)", "the tab's icon: picture"]);
    expect(faultReport("internal", fault, "page")).toBe("page fault (internal): IconFault(picture: EncodingError)");
    expect(JSON.stringify([fault.name, fault.message, String(fault)]).includes("elsewhere")).toBe(false);
    // What was thrown and is no error is told by its type.
    const odd = tab({ picture: () => Promise.reject("a string, thrown") });
    browserIcon(odd.doc, odd.tell, odd.pictureAt).set(2);
    await settle();
    expect(odd.told).toEqual(["IconFault(picture: string)"]);
  });

  // A hook that throws in its turn stops nothing: the icon never throws, and the page's own icon stands.
  it("whatTheFaultHookThrowsIsDropped", async () => {
    const page = tab({ canvas: "tainted" });
    let asked = 0;
    const icon = browserIcon(page.doc, () => {
      asked += 1;
      throw new Error("the console is gone");
    }, page.pictureAt);
    expect(() => icon.set(3)).not.toThrow();
    await settle();
    expect([asked, page.given, page.href()]).toEqual([1, [], OWN]);
    // And a document without its link tells as the port is made, through the same hook.
    const bare = tab({ link: "none" });
    expect(() => browserIcon(bare.doc, () => {
      throw new Error("the console is gone");
    }, bare.pictureAt)).not.toThrow();
  });

  it("aPictureThatDidNotLoadIsAskedForAgainAtTheNextChange", async () => {
    let fails = true;
    const page = tab({ picture: () => (fails ? Promise.reject(new Error("offline")) : Promise.resolve(PICTURE)) });
    const icon = browserIcon(page.doc, page.tell, page.pictureAt);
    icon.set(2);
    await settle();
    // The same count asks nothing again: the icon is drawn when the count changes. The picture that did not load is told once.
    icon.set(2);
    await settle();
    expect([page.given, page.asked, page.told]).toEqual([[], [OWN], ["IconFault(picture: Error)"]]);
    // Two counts that wait for one picture are told of it once, and each asking that fails is told.
    icon.set(4);
    icon.set(5);
    await settle();
    expect([page.asked, page.told]).toEqual([[OWN, OWN], ["IconFault(picture: Error)", "IconFault(picture: Error)"]]);
    fails = false;
    icon.set(3);
    await settle();
    expect([page.given, page.asked, page.told.length]).toEqual([["data:image/png;drawn,3"], [OWN, OWN, OWN], 2]);
  });

  it("aDrawingThatFailsAfterOneThatStoodLeavesThePagesOwnIconAndNeverTheEarlierCount", async () => {
    const page = tab();
    const icon = browserIcon(page.doc, page.tell, page.pictureAt);
    icon.set(3);
    await settle();
    expect(page.href()).toBe("data:image/png;drawn,3");
    page.faults.canvas = "tainted";
    icon.set(4);
    await settle();
    expect([page.given, page.told]).toEqual([["data:image/png;drawn,3", OWN], ["IconFault(drawing: Error)"]]);
    // The next count that can be drawn is.
    page.faults.canvas = undefined;
    icon.set(5);
    await settle();
    expect(page.href()).toBe("data:image/png;drawn,5");
  });
});

// What the link is given, and what is drawn on it, by what the port does over the stand-in: until the audit of 2026-12-16 (finding 7)
// these were read from the text of src/ui/tabIcon.ts, src/main.tsx and src/ui/App.tsx. What the page's start and its root make of the
// port is a browser's to show (e2e/tab-icon.spec.ts, e2e/last-row.spec.ts and e2e/look.spec.ts); the one number the title and the
// icon carry is `carried` of core/app/nav.ts (test/core/app/nav.test.ts); and the app's badge, which since J250 is given that same
// number and is no business of the icon's port (CC-224), is test/core/app/sessionApp.test.ts's, under "the badge is the title's number".
describe("the tab's icon: what its link is given (J228)", () => {
  it("theLinkIsOnlyEverGivenAPngOfTheCanvassOrWhatItNamed", async () => {
    // Whatever a canvas gives for its PNG that is no PNG's data: URL is given to no link, and is told as a drawing that failed.
    for (const png of ["", "data:,", "data:text/html,<p>3</p>", "data:image/svg+xml,<svg/>", "javascript:void 0", "https://elsewhere.example/3.png", "/icons/other.png", " data:image/png;base64,AAAA"]) {
      const page = tab({ png });
      const icon = browserIcon(page.doc, page.tell, page.pictureAt);
      icon.set(3);
      await settle();
      expect([page.given, page.href(), page.told], png).toEqual([[], OWN, ["IconFault(drawing: Error)"]]);
    }
    // And through counts that come, change, fail and go, every address the link is given is the canvas's own PNG or what the link named.
    const page = tab();
    const icon = browserIcon(page.doc, page.tell, page.pictureAt);
    for (const count of [1, 2, 0, 3, 150, 0, 0, 7]) {
      page.faults.canvas = count === 150 ? "tainted" : undefined;
      icon.set(count);
      await settle();
    }
    expect(page.given).toEqual(["data:image/png;drawn,1", "data:image/png;drawn,2", OWN, "data:image/png;drawn,3", OWN, "data:image/png;drawn,7"]);
    for (const address of page.given) expect(address === OWN || address.startsWith("data:image/png;drawn,"), address).toBe(true);
  });

  it("theTextDrawnIsCoresCountAndNoOtherWord", async () => {
    for (const count of [1, 9, 10, 42, 99, 100, 101, 5000]) {
      const page = tab();
      browserIcon(page.doc, page.tell, page.pictureAt).set(count);
      await settle();
      const texts = page.canvases.flatMap((calls) => calls.filter((call) => call.startsWith("text ")).map((call) => call.split(" ")[1]));
      expect([texts, page.href()], String(count)).toEqual([[iconCount(count)], "data:image/png;drawn," + String(iconCount(count))]);
    }
  });
});

// What a page hands the port for its faults (src/main.tsx): written a moment later, and only by a page that still stands. A
// navigation cuts the loading of the icon's picture, in WebKit as it begins and before `pagehide`, and that is no failure of the
// icon (held in a browser by the last case of e2e/tab-icon.spec.ts, which fails in WebKit where the fault is written at once).
describe("the tab's icon: a page tells its faults while it stands (the audit of 2026-12-16, finding 4)", () => {
  // A window of the test's own: the tests' clock for its timers, and its two events fired by hand. And the browser's back-forward
  // cache, as a browser keeps a page in it: `kept` freezes the page, which the test has told `pagehide` first, and from then on none
  // of its timers runs, whatever time passes; `restored` brings it back: the page hears `pageshow`, and only then do the timers run
  // that came due while it was kept, in their order. One that was not yet due runs at its own time, after the restore.
  function windowOf(): { clock: TestClock; win: Parameters<typeof toldByAPageThatStands>[0]; fire: (type: "pagehide" | "pageshow") => void; heard: string[]; kept: () => void; restored: () => void } {
    const clock = new TestClock(), listeners = new Map<string, (() => void)[]>(), heard: string[] = [];
    // The timers that came due while the page was kept; null while it is not.
    let due: (() => void)[] | null = null;
    const fire = (type: "pagehide" | "pageshow"): void => { for (const listener of listeners.get(type) ?? []) listener(); };
    return { clock, heard, fire,
      win: { setTimeout: (run, ms) => clock.setTimeout(() => {
        if (due === null) run();
        else due.push(run);
      }, ms), addEventListener: (type, listener) => {
        heard.push(type);
        listeners.set(type, [...listeners.get(type) ?? [], listener]);
      } },
      kept: () => { due ??= []; },
      restored: () => {
        const late = due ?? [];
        due = null;
        fire("pageshow");
        for (const run of late) run();
      } };
  }
  const fault = (step: "picture" | "drawing"): IconFault => new IconFault(step, new Error("cut"));

  it("aFaultIsWrittenAMomentAfterItCameAndOnce", async () => {
    const { clock, win, heard } = windowOf(), written: string[] = [];
    const tell = toldByAPageThatStands(win, (one) => void written.push(one.name));
    expect(heard.sort()).toEqual(["pagehide", "pageshow"]);
    tell(fault("picture"));
    await clock.advance(FAULT_TOLD_AFTER_MS - 1);
    expect(written).toEqual([]);
    await clock.advance(1);
    expect(written).toEqual(["IconFault(picture: Error)"]);
    await clock.advance(60_000);
    expect([written.length, clock.pending]).toEqual([1, 0]);
  });

  // A page that hears `pagehide` and runs on, its timers with it, with no `pageshow`: one a test tells so by hand
  // (e2e/leave.spec.ts), or one whose browser tells it of a page it only puts away. No browser runs a timer of a page it keeps in
  // its cache: that is the case below.
  it("aPageOnItsWayOutWritesNoneAndOneThatIsShownAgainTellsWhatFailsFromThenOn", async () => {
    const { clock, win, fire } = windowOf(), written: string[] = [];
    const tell = toldByAPageThatStands(win, (one) => void written.push(one.name));
    // The navigation cut the picture's loading, and the page heard `pagehide` before the moment was over.
    tell(fault("picture"));
    await clock.advance(FAULT_TOLD_AFTER_MS / 2);
    fire("pagehide");
    await clock.advance(FAULT_TOLD_AFTER_MS);
    expect(written).toEqual([]);
    // A fault that comes while the page is put away is written by no one either.
    tell(fault("drawing"));
    await clock.advance(FAULT_TOLD_AFTER_MS);
    expect(written).toEqual([]);
    // Shown again, it tells what fails from then on.
    fire("pageshow");
    tell(fault("drawing"));
    await clock.advance(FAULT_TOLD_AFTER_MS);
    expect(written).toEqual(["IconFault(drawing: Error)"]);
  });

  // Audit 48, finding 6. A page the browser keeps whole, in its back-forward cache, is frozen there: the timer of a fault that
  // came before it left does not run while it is kept, and fires once the page is restored, after `pageshow`. Until that audit the
  // page then wrote the fault, as one that stands: the cut picture of the very navigation it had come back from. The page is kept
  // for a minute, so that the fault's moment ends in the cache, and for a tenth of the moment, so that it ends after the restore.
  it("aPageRestoredFromTheBrowsersCacheWritesNothingOfBeforeItLeftAndTellsWhatFailsFromThenOn", async () => {
    for (const keptMs of [60_000, FAULT_TOLD_AFTER_MS / 10]) {
      const { clock, win, fire, kept, restored } = windowOf(), written: string[] = [];
      const tell = toldByAPageThatStands(win, (one) => void written.push(one.name));
      // The navigation cut the picture's loading, as WebKit does before `pagehide`; the page heard `pagehide`; a fault more came in
      // the turn before the browser froze it.
      tell(fault("picture"));
      await clock.advance(FAULT_TOLD_AFTER_MS / 2);
      fire("pagehide");
      tell(fault("drawing"));
      kept();
      await clock.advance(keptMs);
      expect(written, String(keptMs)).toEqual([]);
      // He comes back to it: `pageshow`, and then the timers. Nothing of the navigation it came back from is written, then or later.
      restored();
      expect(written, String(keptMs)).toEqual([]);
      await clock.advance(2 * FAULT_TOLD_AFTER_MS);
      expect([written, clock.pending], String(keptMs)).toEqual([[], 0]);
      // What fails from then on, for a picture asked anew, is told as on any page that stands: a moment later, and once.
      tell(fault("picture"));
      await clock.advance(FAULT_TOLD_AFTER_MS - 1);
      expect(written, String(keptMs)).toEqual([]);
      await clock.advance(1);
      expect(written, String(keptMs)).toEqual(["IconFault(picture: Error)"]);
      // And kept and restored once more, with a fault a moment before it left: nothing again, and the next one told.
      tell(fault("drawing"));
      fire("pagehide");
      kept();
      await clock.advance(keptMs);
      restored();
      await clock.advance(2 * FAULT_TOLD_AFTER_MS);
      expect(written, String(keptMs)).toEqual(["IconFault(picture: Error)"]);
      tell(fault("drawing"));
      await clock.advance(FAULT_TOLD_AFTER_MS);
      expect([written, clock.pending], String(keptMs)).toEqual([["IconFault(picture: Error)", "IconFault(drawing: Error)"], 0]);
    }
  });
});
