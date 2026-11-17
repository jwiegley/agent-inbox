// The gallery (the look plan's Review Focus 5; the look-and-feel addendum,
// 10): every component of the look has its states in e2e/gallery/states.tsx,
// each drawn with no hook and no browser, and the gallery builds as an entry
// of its own, into a directory of its own, with nothing of the app's page in
// it. That the production bundle holds nothing of the gallery is
// bundle.test.ts's; that no source imports it is sources.test.ts's.
import { describe, expect, it } from "vitest";
import { COMPONENTS, STATES } from "../../e2e/gallery/states";
import { buildGallery, galleryBuildArgs } from "../../e2e/support/gallery";
import { exists, listFiles, nodePath, readText, removeDir, run, tempDir, webRoot, writeText } from "../support/node";
import { expand } from "../support/vnode";
import { scanCss } from "./scan";

describe("the gallery's states", () => {
  it("everyComponentHasAStateAndEveryStateDraws", () => {
    expect([...new Set(STATES.map((s) => s.component))].sort()).toEqual([...COMPONENTS].sort());
    expect(new Set(STATES.map((s) => s.id)).size).toBe(STATES.length);
    for (const s of STATES) {
      expect(s.id, s.id).toMatch(/^[a-z0-9-]+$/);
      expect(s.id.startsWith(s.component + "-"), s.id).toBe(true);
      expect(expand(s.render()).length, s.id).toBeGreaterThan(0);          // it draws with no hook and no browser
    }
  });

  // The gallery's own sheet lays its page out and nothing more: the scans of
  // the app's sheets find nothing in it, and it sets no colour, no size of
  // type and no radius at all, by a token or otherwise.
  it("theGallerysSheetHoldsNoColourNoTypeSizeAndNoRadius", () => {
    const sheet = "e2e/gallery/gallery.css";
    const css = readText(sheet);
    expect(scanCss(sheet, css)).toEqual([]);
    expect(css).not.toMatch(/(?<![\w-])(color|background|background-color|border-color|font-size|font|border-radius)\s*:/);
    expect(css).toMatch(/\.gallery\s*\{[^}]*position:\s*fixed;[^}]*inset:\s*0;[^}]*overflow:\s*auto;/);
  });
});

describe("the gallery's build", () => {
  it("theGalleryBuildsAsItsOwnEntry", () => {
    const out = tempDir("inbox-gallery-");
    try {
      const done = run(nodePath, galleryBuildArgs(out), { cwd: webRoot });
      expect(done.status, done.stdout + done.stderr).toBe(0);
      expect(exists(out + "/e2e/gallery/index.html")).toBe(true);
      const html = readText(out + "/e2e/gallery/index.html");
      // One module script and one style sheet, each a file under /assets/.
      const scripts = [...html.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]);
      expect(scripts).toHaveLength(1);
      const script = /^<script type="module" crossorigin src="\/(assets\/[A-Za-z0-9_.-]+\.js)">$/.exec(scripts[0] ?? "");
      expect(script, scripts[0]).not.toBeNull();
      const links = [...html.matchAll(/<link\b[^>]*>/g)].map((m) => m[0]);
      expect(links).toHaveLength(1);
      const sheet = /^<link rel="stylesheet" crossorigin href="\/(assets\/[A-Za-z0-9_.-]+\.css)">$/.exec(links[0] ?? "");
      expect(sheet, links[0]).not.toBeNull();
      const files = listFiles(out);
      expect(files).toContain(script?.[1]);
      expect(files).toContain(sheet?.[1]);
      const js = readText(out + "/" + String(script?.[1]));
      expect(js).toContain("inbox-look-gallery");
      // The components are built as production's, though Vitest's NODE_ENV is
      // "test": a development build hands every element its source's path and line, under these two words.
      expect(process.env.NODE_ENV).toBe("test");
      for (const word of ["lineNumber", "fileName"]) expect(js.split(word).length - 1, word).toBe(0);
      // Nothing of the app's own page: no document at the top, no worker, no stamp.
      expect(files.filter((f) => f === "index.html" || f === "sw.js" || f === "build.json")).toEqual([]);
      expect(files.filter((f) => !f.startsWith("assets/") && f !== "e2e/gallery/index.html")).toEqual([]);
    } finally {
      removeDir(out);
    }
  }, 120000);

  // The build's own function: a build that fails is thrown, with its status.
  // The directory asked for here is a file, so nothing can be written under it.
  it("aGalleryBuildThatFailsIsThrown", () => {
    const dir = tempDir("inbox-gallery-");
    try {
      writeText(dir + "/taken", "a file, where the build wants a directory\n");
      expect(() => buildGallery(dir + "/taken")).toThrow(/^the gallery's build ended with status [1-9]/);
      expect(listFiles(dir)).toEqual(["taken"]);
    } finally {
      removeDir(dir);
    }
  }, 120000);
});
