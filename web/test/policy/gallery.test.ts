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
import { all, expand, textOf } from "../support/vnode";
import type { El, Node } from "../support/vnode";
import { scanCss } from "./scan";

// What the state `id` draws.
function drawn(id: string): Node[] {
  const state = STATES.find((one) => one.id === id);
  if (state === undefined) throw new Error("no state " + id);
  return expand(state.render());
}

// Whether an element has `name` among its classes.
function hasClass(el: El, name: string): boolean {
  return String(el.props.class ?? "").split(" ").includes(name);
}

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

  // The states of the buttons, the tags and the chips (the look-and-feel
  // addendum, 4.1 and 4.2), each by its id, in the order they are drawn.
  it("theButtonsTheTagsAndTheChipsHaveTheirStates", () => {
    for (const component of ["button", "tag", "chip"]) expect(COMPONENTS, component).toContain(component);
    const ids = (component: string): string[] => STATES.filter((s) => s.component === component).map((s) => s.id);
    expect(ids("button")).toEqual(["button-rest", "button-primary", "button-danger", "button-quiet", "button-icon", "button-row", "button-with-icon",
      "button-pressed", "button-disabled-with-reason", "button-busy", "button-armed", "button-long-label"]);
    expect(ids("tag")).toEqual(["tag-plain", "tag-kind", "tag-tones", "tag-dots"]);
    expect(ids("chip")).toEqual(["chip-row", "chip-disabled"]);
  });

  // What a state's name says of it is what it draws.
  it("theStatesOfButtonsTagsAndChipsHoldWhatTheirNamesSay", () => {
    const buttonsIn = (nodes: Node[]): El[] => all(nodes, (el) => el.tag === "button");
    const buttons = (id: string): El[] => buttonsIn(drawn(id));
    // Every button of every such state is a button of the look, and sends no form.
    for (const s of STATES.filter((one) => ["button", "chip"].includes(one.component))) {
      expect(buttons(s.id).length, s.id).toBeGreaterThan(0);
      for (const button of buttons(s.id)) expect([hasClass(button, "btn"), button.props.type], s.id).toEqual([true, "button"]);
    }
    for (const [id, variant] of [["button-primary", "primary"], ["button-danger", "danger"], ["button-quiet", "quiet"], ["button-icon", "icon"], ["button-row", "row"]] as const)
      expect(buttons(id).map((button) => button.props.class), id).toEqual(["btn btn--" + variant]);
    expect(buttons("button-rest").map((button) => [button.props.class, Object.keys(button.props).sort()])).toEqual([["btn", ["class", "type"]]]);
    // The icon button has a name and no label; the button with an icon has the icon and then its label.
    const [icon] = buttons("button-icon");
    expect([icon?.props["aria-label"], icon?.children.length, textOf(icon ?? [])]).toEqual(["Close", 1, ""]);
    expect((buttons("button-with-icon")[0]?.children as El[]).map((child) => child.tag)).toEqual(["svg", "span"]);
    expect(buttons("button-pressed").map((button) => button.props["aria-pressed"])).toEqual(["true"]);
    expect(buttons("button-busy").map((button) => [button.props.disabled, button.props["aria-busy"]])).toEqual([[true, "true"]]);

    // The reason of a disabled button is under it, in the line the button names.
    const withReason = drawn("button-disabled-with-reason");
    const [disabled] = buttonsIn(withReason);
    const [reason] = all(withReason, (el) => hasClass(el, "field-status"));
    expect([disabled?.props.disabled, typeof disabled?.props["aria-describedby"]]).toEqual([true, "string"]);
    expect(reason?.props.id).toBe(disabled?.props["aria-describedby"]);
    expect(textOf(reason ?? []).length).toBeGreaterThan(0);
    const [holder] = all(withReason, (el) => el.children.includes(disabled!));
    expect(holder?.children.indexOf(reason!)).toBe(holder!.children.indexOf(disabled!) + 1);

    // Three risky options, the second armed.
    expect(buttons("button-armed").map((button) => [button.props.class, button.props["data-armed"]])).toEqual([
      ["btn btn--danger", undefined], ["btn btn--danger", "true"], ["btn btn--danger", undefined]]);

    // A label of 160 characters, with a run in it that no space breaks, in a container 16rem wide.
    const [narrow] = drawn("button-long-label") as [El];
    expect(narrow.props.class).toBe("gallery-narrow");
    expect(textOf(buttons("button-long-label")).length).toBe(160);
    expect(Math.max(...textOf(buttons("button-long-label")).split(" ").map((word) => word.length))).toBeGreaterThan(100);
    expect(readText("e2e/gallery/gallery.css")).toMatch(/\.gallery-narrow\s*\{\s*width:\s*16rem;\s*\}/);

    // The tags: one plain, one of a kind, the five tones, and the five dots, each dot with its word.
    const tags = (id: string): El[] => all(drawn(id), (el) => hasClass(el, "tag"));
    expect(tags("tag-plain").map((tag) => [tag.tag, tag.props.class, Object.keys(tag.props)])).toEqual([["span", "tag", ["class"]]]);
    expect(tags("tag-kind").map((tag) => tag.props.class)).toEqual(["tag tag--kind"]);
    expect(tags("tag-tones").map((tag) => tag.props["data-tone"])).toEqual(["ok", "attention", "danger", "working", "info"]);
    expect(tags("tag-dots").map((tag) => tag.props["data-dot"])).toEqual(["running", "working", "waiting", "error", "idle"]);
    for (const tag of [...tags("tag-tones"), ...tags("tag-dots")]) expect(textOf(tag).length, String(tag.props.class)).toBeGreaterThan(0);
    for (const tag of tags("tag-dots"))
      expect((tag.children as Node[]).map((child) => typeof child === "string" ? "word" : [child.props.class, child.props["aria-hidden"]]), String(tag.props["data-dot"]))
        .toEqual([["tag-dot", "true"], "word"]);

    // Eight chips in their row, in a container 16rem wide; and a row of chips disabled together.
    const [chipHolder] = drawn("chip-row") as [El];
    expect([chipHolder.props.class, (chipHolder.children as El[]).map((child) => child.props.class)]).toEqual(["gallery-narrow", ["chips"]]);
    expect(buttons("chip-row").map((chip) => [chip.props.class, chip.props.disabled])).toEqual(Array.from({ length: 8 }, () => ["btn chip", undefined]));
    const off = buttons("chip-disabled");
    expect(off.length).toBeGreaterThan(1);
    expect(off.map((chip) => [chip.props.class, chip.props.disabled])).toEqual(off.map(() => ["btn chip", true]));
    for (const id of ["chip-row", "chip-disabled"]) {
      const row = drawn(id);
      for (const chip of buttonsIn(row)) expect(all(row, (el) => hasClass(el, "chips") && el.children.includes(chip)), id).toHaveLength(1);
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
