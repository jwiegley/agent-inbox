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

  // The states of the fields (4.5), the segmented controls and the menu
  // (4.7), the card (4.3) and the quotes (4.4), each by its id, in the order
  // they are drawn.
  it("theFieldsSegmentsMenusCardsAndQuotesHaveTheirStates", () => {
    for (const component of ["field", "seg", "menu", "card", "quote"]) expect(COMPONENTS, component).toContain(component);
    const ids = (component: string): string[] => STATES.filter((s) => s.component === component).map((s) => s.id);
    expect(ids("field")).toEqual(["field-rest", "field-invalid", "field-disabled", "field-textarea", "field-in-edit-row"]);
    expect(ids("seg")).toEqual(["seg-three", "seg-two"]);
    expect(ids("menu")).toEqual(["menu-open"]);
    expect(ids("card")).toEqual(["card-plain"]);
    expect(ids("quote")).toEqual(["quote-plain", "quote-labelled", "quote-tones", "quote-raised"]);
  });

  // What a state's name says of it is what it draws.
  it("theStatesOfFieldsSegmentsMenusCardsAndQuotesHoldWhatTheirNamesSay", () => {
    const fields = (id: string): El[] => all(drawn(id), (el) => hasClass(el, "field"));
    const buttons = (id: string): El[] => all(drawn(id), (el) => el.tag === "button");
    // Every field is one element that takes text, and its label is tied to it by `for`.
    for (const id of ["field-rest", "field-invalid", "field-disabled", "field-textarea"]) {
      const tree = drawn(id);
      const [field, ...others] = all(tree, (el) => hasClass(el, "field"));
      expect([others.length, typeof field?.props.id], id).toEqual([0, "string"]);
      const labels = all(tree, (el) => hasClass(el, "field-label"));
      expect(labels.map((label) => [label.tag, label.props.for, textOf(label).length > 0]), id).toEqual([["label", field?.props.id, true]]);
      // The label stands over its field.
      const [holder] = all(tree, (el) => el.children.includes(field!));
      expect(holder?.children.indexOf(field!), id).toBe(holder!.children.indexOf(labels[0]!) + 1);
    }
    expect(fields("field-rest").map((field) => [field.tag, field.props.class, field.props.type, field.props.disabled])).toEqual([["input", "field", "text", undefined]]);
    expect(fields("field-disabled").map((field) => [field.tag, field.props.disabled])).toEqual([["input", true]]);
    expect(fields("field-textarea").map((field) => [field.tag, field.props.class, field.props.rows])).toEqual([["textarea", "field", 3]]);

    // The invalid field says so, and names its status line: under it, in the
    // danger tone, with the limit and the measured value.
    const invalid = drawn("field-invalid");
    const [over] = all(invalid, (el) => hasClass(el, "field"));
    const [status] = all(invalid, (el) => hasClass(el, "field-status"));
    expect([over?.props["aria-invalid"], over?.props["aria-describedby"]]).toEqual(["true", status?.props.id]);
    expect([status?.tag, status?.props.role, status?.props["data-tone"], typeof status?.props.id]).toEqual(["p", "status", "danger", "string"]);
    expect(textOf(status ?? []).match(/\d[\d,]*/g)).toEqual(["4,112", "4,000"]);
    const [statusHolder] = all(invalid, (el) => el.children.includes(over!));
    expect(statusHolder?.children.indexOf(status!)).toBe(statusHolder!.children.indexOf(over!) + 1);
    // No other state of a field has a status line or says it is invalid.
    for (const id of ["field-rest", "field-disabled", "field-textarea", "field-in-edit-row"]) {
      expect(all(drawn(id), (el) => hasClass(el, "field-status")), id).toEqual([]);
      expect(fields(id).map((field) => field.props["aria-invalid"]), id).toEqual([undefined]);
    }

    // A row of the quick replies' editor: a field, which has a name of its own, and its three icon buttons, each with a name.
    const [row] = drawn("field-in-edit-row") as [El];
    expect([row.props.class, (row.children as El[]).map((child) => [child.tag, child.props.class])]).toEqual(["edit-row", [
      ["input", "field"], ["button", "btn btn--icon btn--quiet"], ["button", "btn btn--icon btn--quiet"], ["button", "btn btn--icon btn--quiet"]]]);
    expect((row.children as El[]).map((child) => child.props["aria-label"])).toEqual(["Quick replies", "Move up", "Move down", "Remove"]);

    // The theme's own control, Dark pressed; and a choice of two. Each is a
    // group with a name, of buttons of the look that say which way they stand, and of nothing else.
    for (const [id, pressed] of [["seg-three", ["false", "false", "true"]], ["seg-two", ["true", "false"]]] as const) {
      const groups = all(drawn(id), (el) => hasClass(el, "seg"));
      expect(groups.map((group) => [group.props.role, typeof (group.props["aria-labelledby"] ?? group.props["aria-label"])]), id).toEqual([["group", "string"]]);
      expect(groups[0]?.children.map((child) => typeof child === "string" ? child : child.tag), id).toEqual(pressed.map(() => "button"));
      expect(buttons(id).map((button) => [button.props.class, button.props.type, button.props["aria-pressed"]]), id).toEqual(pressed.map((way) => ["btn", "button", way]));
      for (const button of buttons(id)) expect(textOf(button).length, id).toBeGreaterThan(0);
    }
    expect(buttons("seg-three").map((button) => [button.props["data-testid"], textOf(button)])).toEqual([["theme-system", "System"], ["theme-light", "Light"], ["theme-dark", "Dark"]]);
    expect(all(drawn("seg-three"), (el) => el.props["data-testid"] === "theme-setting")).toHaveLength(1);

    // An open menu: five rows, each a row button of the look, the last in the danger tone.
    const [menu] = drawn("menu-open") as [El];
    expect([menu.props.class, (menu.children as El[]).map((child) => child.tag)]).toEqual(["menu", ["button", "button", "button", "button", "button"]]);
    expect(buttons("menu-open").map((item) => [item.props.class, item.props.type, item.props["data-tone"], textOf(item).length > 0])).toEqual([
      ...Array.from({ length: 4 }, () => ["btn btn--row", "button", undefined, true]), ["btn btn--row", "button", "danger", true]]);

    // A card that stands alone, and holds no card.
    expect(all(drawn("card-plain"), (el) => hasClass(el, "card")).map((card) => textOf(card).length > 0)).toEqual([true]);
    expect((drawn("card-plain")[0] as El).props.class).toBe("card");

    // The quotes: one plain; one whose label is an element of the label style
    // inside it, before its text; the three tones; and one raised.
    const quotes = (id: string): El[] => all(drawn(id), (el) => hasClass(el, "quote"));
    expect(quotes("quote-plain").map((quote) => [quote.props.class, Object.keys(quote.props), textOf(quote).length > 0])).toEqual([["quote", ["class"], true]]);
    const [labelled] = quotes("quote-labelled");
    expect([quotes("quote-labelled").length, (labelled?.children as El[]).map((child) => child.props.class)]).toEqual([1, ["label", undefined]]);
    for (const part of labelled?.children ?? []) expect(textOf(part).length).toBeGreaterThan(0);
    expect(quotes("quote-tones").map((quote) => [quote.props.class, quote.props["data-tone"], textOf(quote).length > 0])).toEqual([
      ["quote", "attention", true], ["quote", "danger", true], ["quote", "ok", true]]);
    expect(quotes("quote-raised").map((quote) => [quote.props.class, quote.props["data-tone"]])).toEqual([["quote quote--raised", undefined]]);
    for (const id of ["quote-plain", "quote-tones", "quote-raised"]) expect(all(drawn(id), (el) => hasClass(el, "label")), id).toEqual([]);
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
