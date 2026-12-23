// The gallery (the look plan's Review Focus 5; the look-and-feel addendum,
// 10): every component of the look has its states in e2e/gallery/states.tsx,
// each drawn with no hook and no browser, and the gallery builds as an entry
// of its own, into a directory of its own, with nothing of the app's page in
// it. That the production bundle holds nothing of the gallery is
// bundle.test.ts's; that no source imports it is sources.test.ts's.
import { describe, expect, it } from "vitest";
import { COMPONENTS, STATES } from "../../e2e/gallery/states";
import { buildGallery, galleryBuildArgs } from "../../e2e/support/gallery";
import { keyHelpScreen } from "../../src/core/app/sheets";
import { tapTaken } from "../../src/ui/look/tapEnds";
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
      "button-pressed", "button-pressed-quiet", "button-disabled-with-reason", "button-busy", "button-armed", "button-long-label"]);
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
    // A quiet icon button that is pressed, as the inspector's own button is while the inspector is shown: it has no
    // border, so its fill and the ring inside its edge are all that say where it ends.
    expect(buttons("button-pressed-quiet").map((button) => [button.props.class, button.props["aria-pressed"], button.props["aria-label"], textOf(button)]))
      .toEqual([["btn btn--icon btn--quiet", "true", "Inspector", ""]]);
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

  // The states of the sheets (4.6), the notice line (4.9), the undo strip
  // (4.11), the pinned answer panel (4.12) and the quick replies' strip (8),
  // each by its id, in the order they are drawn.
  it("theSheetsNoticesStripsPanelsAndRepliesHaveTheirStates", () => {
    for (const component of ["sheet", "notice", "strip", "panel", "replies"]) expect(COMPONENTS, component).toContain(component);
    const ids = (component: string): string[] => STATES.filter((s) => s.component === component).map((s) => s.id);
    expect(ids("sheet")).toEqual(["sheet-foot", "sheet-with-actions", "sheet-long"]);
    expect(ids("notice")).toEqual(["notice-neutral", "notice-success", "notice-warning", "notice-six-lines"]);
    expect(ids("strip")).toEqual(["strip-undoable", "strip-success", "strip-warning", "strip-empty", "strip-holding"]);
    expect(ids("panel")).toEqual(["panel-two-options", "panel-three-options", "panel-risky", "panel-option-with-reason", "panel-offline", "panel-proposal-reserved"]);
    expect(ids("replies")).toEqual(["replies-row", "replies-empty"]);
  });

  // A sheet's state is a page: the dialog alone, which the gallery's entry
  // opens as the app will, with showModal() by its ref, so that the browser
  // makes it modal and draws its backdrop. Nothing here writes `open`.
  it("theStatesOfSheetsAreDialogsThatTheEntryOpens", () => {
    const sheets = ["sheet-foot", "sheet-with-actions", "sheet-long"];
    for (const id of sheets) {
      expect(STATES.find((s) => s.id === id)?.page, id).toBe(true);
      const tree = drawn(id);
      const [dialog] = tree as [El];
      expect([tree.length, dialog.tag, dialog.props.class, dialog.props["data-testid"], "open" in dialog.props], id).toEqual([1, "dialog", "sheet", "sheet", false]);
      // It is named by its title, and has the one button that closes it.
      const titles = all(tree, (el) => el.tag === "h2");
      expect(titles.map((title) => [title.props.id, textOf(title).length > 0]), id).toEqual([[dialog.props["aria-labelledby"], true]]);
      expect(all(tree, (el) => el.props["data-testid"] === "sheet-close").map((button) => button.props["aria-label"]), id).toEqual(["Close"]);
    }
    // No other state of a component draws a dialog: in a section it would be one that is not open, and so not drawn.
    // The two sheets that stand over the app, the key map's and the palette, are dialogs too, each a page of its own.
    expect(STATES.filter((s) => all(expand(s.render()), (el) => el.tag === "dialog").length > 0).map((s) => s.id)).toEqual([...sheets, "key-map-sheet", "palette-sheet"]);

    // A field in the body, under its label, which is tied to it.
    for (const id of ["sheet-foot", "sheet-with-actions"]) {
      const [body] = all(drawn(id), (el) => hasClass(el, "sheet-body"));
      const fields = all([body!], (el) => hasClass(el, "field"));
      const labels = all([body!], (el) => hasClass(el, "field-label"));
      expect([fields.length, typeof fields[0]?.props.id], id).toEqual([1, "string"]);
      expect(labels.map((label) => [label.tag, label.props.for]), id).toEqual([["label", fields[0]?.props.id]]);
    }
    // Only the one with actions has a foot: a plain button, and the recommended one at its end.
    expect(all(drawn("sheet-foot"), (el) => el.tag === "footer")).toEqual([]);
    const feet = all(drawn("sheet-with-actions"), (el) => el.tag === "footer");
    expect(feet.map((foot) => [foot.props.class, (foot.children as El[]).map((child) => [child.tag, child.props.class, textOf(child).length > 0])])).toEqual([
      ["sheet-actions", [["button", "btn", true], ["button", "btn btn--primary", true]]]]);
    // A body of sixty lines, so that the sheet scrolls in itself.
    const [long] = all(drawn("sheet-long"), (el) => hasClass(el, "sheet-body"));
    expect((long!.children as El[]).map((child) => child.tag)).toEqual(Array.from({ length: 60 }, () => "p"));
    expect(new Set(long!.children.map((child) => textOf(child))).size).toBe(60);

    // The three hand the one ref to their dialogs, and the entry opens what
    // the ref holds once the page is drawn. In the page of every state no sheet is drawn, and nothing is opened.
    const states = readText("e2e/gallery/states.tsx");
    expect(states).toContain("export const SHEET_DIALOG: RefObject<HTMLDialogElement> = createRef();");
    expect(states.match(/dialogRef=\{SHEET_DIALOG\}/g)).toHaveLength(1);
    expect(states.match(/<SheetShell\b/g)).toHaveLength(1);
    const main = readText("e2e/gallery/main.tsx");
    expect(main.match(/\.showModal\(/g)).toHaveLength(1);
    expect(main).toContain("SHEET_DIALOG.current?.showModal();");
    expect(main.indexOf("SHEET_DIALOG.current?.showModal();")).toBeGreaterThan(main.indexOf("render("));
    expect(main + states).not.toMatch(/\bopen=|\.show\(\)|setAttribute\("open"/);
  });

  // What a state's name says of it is what it draws.
  it("theStatesOfNoticesStripsPanelsAndRepliesHoldWhatTheirNamesSay", () => {
    const classed = (nodes: Node[], name: string): El[] => all(nodes, (el) => hasClass(el, name));
    const classes = (el: El): unknown[] => (el.children as El[]).map((child) => child.props.class);

    // The notice in each of its three tones, with its words; and one whose
    // words take six lines or more of a place 16rem wide, so that it scrolls in itself.
    for (const tone of ["neutral", "success", "warning"])
      expect(classed(drawn("notice-" + tone), "notice").map((notice) => [notice.tag, notice.props.role, notice.props["data-tone"], notice.props["data-testid"], textOf(notice).length > 0]), tone)
        .toEqual([["div", "status", tone, "stream-line", true]]);
    const [narrowNotice] = drawn("notice-six-lines") as [El];
    expect([narrowNotice.props.class, classes(narrowNotice)]).toEqual(["gallery-narrow", ["notice"]]);
    // Six sentences, each as long as a line of the place or longer.
    const sentences = textOf(narrowNotice).split(/(?<=\.) /);
    expect(sentences).toHaveLength(6);
    for (const sentence of sentences) expect(sentence.length, sentence).toBeGreaterThanOrEqual(40);

    // The strip: in the page from the start, a status that is read out when it changes.
    const strip = (id: string): El => {
      const found = classed(drawn(id), "strip");
      // Its role makes it one that speaks politely: it says no `aria-live` besides (the polish wave's audit 2, row 12).
      expect(found.map((one) => [one.props.role, one.props["aria-live"]]), id).toEqual([["status", undefined]]);
      return found[0]!;
    };
    // While its write is held: the line, the Undo button at its end, and under them the bar of the hold, at 0.4.
    const undoable = strip("strip-undoable");
    expect([undoable.props["data-tone"], undoable.props["data-undoable"]]).toEqual(["neutral", "true"]);
    expect((undoable.children as El[]).map((child) => [child.tag, child.props.class])).toEqual([["p", "strip-line"], ["button", "btn"], ["progress", undefined]]);
    const [line, undo, bar] = undoable.children as [El, El, El];
    expect([textOf(line).length > 0, textOf(undo), undo.props.type, bar.props]).toEqual([true, "Undo", "button", { value: 0.4, max: 1 }]);
    // The outcome: the line alone, in its tone, with no Undo and no bar.
    for (const tone of ["success", "warning"]) {
      const outcome = strip("strip-" + tone);
      expect([outcome.props["data-tone"], outcome.props["data-undoable"], classes(outcome), textOf(outcome).length > 0], tone).toEqual([tone, undefined, ["strip-line"], true]);
    }
    expect([strip("strip-empty").props["data-holding"], strip("strip-empty").children]).toEqual([undefined, []]);
    // Its place held for the settle time after its Undo went (the parity pass, Task 18): empty, and it says so, by which the sheet gives it its box.
    expect([strip("strip-holding").props["data-holding"], strip("strip-holding").children]).toEqual(["true", []]);

    // The panel. Each state is one panel, whose parts stand in the one order:
    // the question, the command, the default line, the step, the proposal slot, the options.
    const ORDER = ["panel-question", "panel-command", "panel-default", "panel-step", "panel-proposal", "panel-options"];
    const panel = (id: string): El => {
      const [only] = drawn(id) as [El];
      expect([drawn(id).length, only.props.class, classed(drawn(id), "panel").length], id).toEqual([1, "panel", 1]);
      const parts = classes(only).filter((name): name is string => typeof name === "string" && ORDER.includes(name));
      expect(parts, id).toEqual(ORDER.filter((name) => parts.includes(name)));
      return only;
    };
    const options = (id: string): El => {
      const found = classed([panel(id)], "panel-options");
      expect(found, id).toHaveLength(1);
      return found[0]!;
    };
    const option = (button: El): unknown[] => [button.tag, button.props.class, button.props["data-key"], button.props["data-recommended"]];
    // Two options, side by side: the first is the recommended one, with its mark.
    const two = options("panel-two-options");
    expect([two.props["data-style"], (two.children as El[]).map(option)]).toEqual(["sideBySide", [["button", "btn btn--primary", "1", "true"], ["button", "btn", "2", "false"]]]);
    expect((two.children as El[]).map((button) => textOf(button).includes("\u2605"))).toEqual([true, false]);
    expect(classed([panel("panel-two-options")], "panel-question").map((question) => textOf(question).length > 0)).toEqual([true]);
    // Three options, one under another, none of them recommended.
    const three = options("panel-three-options");
    expect([three.props["data-style"], (three.children as El[]).map(option)]).toEqual(["stacked", [
      ["button", "btn", "1", "false"], ["button", "btn", "2", "false"], ["button", "btn", "3", "false"]]]);
    for (const button of [...two.children, ...three.children] as El[]) expect(textOf(button).length).toBeGreaterThan(0);

    // A risky item: its command whole, 400 characters with a mark at each end, and every option in the danger's outline.
    const risky = panel("panel-risky");
    const commands = classed([risky], "panel-command");
    expect(commands.map((command) => [command.props.class, textOf(command).length, textOf(command).startsWith("[first]"), textOf(command).endsWith("[last]")])).toEqual([
      ["panel-command", 400, true, true]]);
    const riskyOptions = (options("panel-risky").children as El[]).map(option);
    expect(riskyOptions.length).toBeGreaterThan(1);
    expect(riskyOptions).toEqual(riskyOptions.map((_, index) => ["button", "btn btn--danger", String(index + 1), "false"]));
    // No other state of the panel has a command, and none marks an option as armed.
    for (const s of STATES.filter((one) => one.component === "panel")) {
      if (s.id !== "panel-risky") expect(classed(drawn(s.id), "panel-command"), s.id).toEqual([]);
      expect(all(drawn(s.id), (el) => "data-armed" in el.props), s.id).toEqual([]);
    }

    // A disabled option keeps its reason under it, in the line the option names.
    const withReason = options("panel-option-with-reason");
    const off = all([withReason], (el) => el.tag === "button" && el.props.disabled === true);
    const reasons = classed([withReason], "option-reason");
    expect([off.length, reasons.length]).toEqual([1, 1]);
    expect([reasons[0]!.props.id, textOf(reasons[0]!).length > 0]).toEqual([off[0]!.props["aria-describedby"], true]);
    expect(withReason.children.indexOf(reasons[0]!)).toBe(withReason.children.indexOf(off[0]!) + 1);
    expect(all([withReason], (el) => el.tag === "button").length).toBeGreaterThan(1);

    // A bar that offers no option: its line as a quote in the attention tone, and its one button.
    const offline = panel("panel-offline");
    expect((offline.children as El[]).map((child) => [child.tag, child.props.class, child.props["data-tone"], textOf(child).length > 0])).toEqual([
      ["p", "quote", "attention", true], ["button", "btn", undefined, true]]);

    // The proposal slot: present and empty, between the step and the options.
    const reserved = panel("panel-proposal-reserved");
    expect(classes(reserved).slice(-3)).toEqual(["panel-step", "panel-proposal", "panel-options"]);
    const [slot] = classed([reserved], "panel-proposal");
    expect([slot!.tag, slot!.props, slot!.children]).toEqual(["div", { "class": "panel-proposal", "data-testid": "panel-proposal" }, []]);
    expect(textOf(classed([reserved], "panel-step")).length).toBeGreaterThan(0);

    // The replies: a group with its name, of eight chips in a place 16rem
    // wide, each a reply as John may keep one (8), and one of them of the whole 40 characters.
    const [narrowReplies] = drawn("replies-row") as [El];
    expect([narrowReplies.props.class, classes(narrowReplies)]).toEqual(["gallery-narrow", ["replies"]]);
    const [row] = classed(drawn("replies-row"), "replies");
    expect([row!.tag, row!.props.role, row!.props["aria-label"]]).toEqual(["div", "group", "Quick replies"]);
    expect((row!.children as El[]).map((chip) => [chip.tag, chip.props.class, chip.props.type])).toEqual(Array.from({ length: 8 }, () => ["button", "btn chip", "button"]));
    const replies = row!.children.map((chip) => textOf(chip));
    expect(new Set(replies).size).toBe(8);
    for (const reply of replies) expect([reply.length >= 1 && reply.length <= 40, reply === reply.trim(), reply.includes("\n")], reply).toEqual([true, true, false]);
    expect(replies.filter((reply) => reply.length === 40)).toHaveLength(1);
    // With no reply the group is there and holds nothing: the sheet draws nothing of it.
    expect(drawn("replies-empty").map((el) => [(el as El).props.class, (el as El).props.role, (el as El).props["aria-label"], (el as El).children])).toEqual([
      ["replies", "group", "Quick replies", []]]);

    // The gallery's page has the sheets of the app that its states are drawn on, in the app's order, and then its
    // own: the tokens, the look's two, and the three of the screens whose states it holds (an item's, for the
    // context a last response is drawn as; a side screen's and the inspector's; the key map's and the palette's).
    const sheets = [...readText("e2e/gallery/main.tsx").matchAll(/^import "([^"]+\.css)";$/gm)].map((match) => match[1]);
    expect(sheets).toEqual(["../../src/styles/tokens.css", "../../src/styles/base.css", "../../src/styles/chat.css", "../../src/styles/item.css",
      "../../src/styles/side.css", "../../src/styles/keys.css", "./gallery.css"]);
    const app = [...readText("src/main.tsx").matchAll(/^import "\.\/styles\/([^"]+\.css)";$/gm)].map((match) => "../../src/styles/" + String(match[1]));
    expect(app.filter((sheet) => sheets.includes(sheet)), "in the app's order").toEqual(sheets.slice(0, -1));
  });

  // The look plan's last component task: with it every component of the
  // addendum's section 4, a time (5), a key (7), and the two fixtures the
  // browser tests turn on (the kept focus and the hostile text) have a state.
  it("everyComponentOfTheAddendumHasAState", () => {
    // And, since the parity pass, the four things of the later screens that the look's assertions are held on in
    // the gallery too: a detail (a session's, a steward's and a topic), the inspector, the key map and the palette.
    expect([...COMPONENTS].sort()).toEqual(["badge", "button", "card", "chip", "cover", "detail", "empty", "field", "focus", "frame", "freshness", "hostile", "icon",
      "inspector", "kbd", "key-map", "menu", "msg", "nav", "notice", "palette", "pane", "panel", "pill", "quote", "replies", "root-heading", "row", "run-head", "seg",
      "sheet", "strip", "table", "tag", "time"]);
  });

  // The states of the later screens (the parity pass, Task 11): a session's
  // detail, a steward's and a topic, the inspector, the key map's sheet and
  // the palette, each a page, drawn by the screen's own component that calls
  // no hook, of fixture values in core's own shapes.
  it("theDetailsTheInspectorTheKeyMapAndThePaletteHaveTheirStates", () => {
    const ids = (component: string): string[] => STATES.filter((s) => s.component === component).map((s) => s.id);
    expect(ids("detail")).toEqual(["detail-session", "detail-steward", "detail-topic"]);
    expect(ids("inspector")).toEqual(["inspector-shown"]);
    expect(ids("key-map")).toEqual(["key-map-sheet"]);
    expect(ids("palette")).toEqual(["palette-sheet"]);
    const later = ["detail-session", "detail-steward", "detail-topic", "inspector-shown", "key-map-sheet", "palette-sheet"];
    for (const id of later) expect(STATES.find((s) => s.id === id)?.page, id).toBe(true);
    const classed = (nodes: Node[], name: string): El[] => all(nodes, (el) => hasClass(el, name));
    const tested = (nodes: Node[], id: string): El[] => all(nodes, (el) => el.props["data-testid"] === id);
    const buttons = (nodes: Node[]): El[] => all(nodes, (el) => el.tag === "button");

    // A detail is a side screen in the detail's pane of the app's root, beside the navigation: its bar with the way
    // back and its heading, its one scroller, and its foot where it has one.
    const detail = (id: string, testid: string): El => {
      const tree = drawn(id);
      const [root] = tree as [El];
      expect([tree.length, root.props.class, (root.children as El[]).map((child) => child.tag)], id).toEqual([1, "app", ["nav", "section"]]);
      const [pane] = all(tree, (el) => el.tag === "section" && hasClass(el, "col--detail"));
      const [screen] = pane!.children as [El];
      expect([pane!.children.length, screen.props.class, screen.props["data-testid"]], id).toEqual([1, "side", testid]);
      expect(tested([screen], "detail-back").map((button) => button.props["aria-label"]), id).toEqual(["Back"]);
      expect(tested([screen], "detail-title").map((title) => [title.tag, textOf(title).length > 0]), id).toEqual([["h1", true]]);
      expect(classed([screen], "side-scroll"), id).toHaveLength(1);
      return screen;
    };
    // A session's: its word in the look's tag with its dot, hera's reason, its host and its age, which is a time;
    // what it is doing; its last response, as Markdown; and at its foot Pane and then the filled Chat.
    const session = detail("detail-session", "session-detail");
    expect(tested([session], "detail-word").map((tag) => [tag.props.class, typeof tag.props["data-dot"], textOf(tag).length > 0])).toEqual([["tag", "string", true]]);
    for (const part of ["detail-reason", "detail-host", "detail-doing"]) expect(tested([session], part).map((el) => textOf(el).length > 0), part).toEqual([true]);
    expect(tested([session], "detail-age").map((time) => time.tag)).toEqual(["time"]);
    expect(tested([session], "last-response").map((text) => [text.props["data-format"], textOf(text).length > 0])).toEqual([["markdown", true]]);
    expect(all(tested([session], "last-response"), (el) => el.tag === "pre").length).toBeGreaterThan(0);
    const [foot] = all([session], (el) => el.tag === "footer");
    expect([foot!.props.class, buttons([foot!]).map((button) => [button.props["data-testid"], button.props.class, textOf(button)])]).toEqual([
      "panel", [["detail-pane", "btn", "Terminal view"], ["detail-chat", "btn btn--primary", "Chat"]]]);
    // A steward's: under Status its topic, its word, its reason and its line; its purpose; its members; its
    // decisions, each over its option; its two digests; and at its foot Chat alone.
    const steward = detail("detail-steward", "steward-detail");
    for (const part of ["steward-topic", "steward-word", "steward-reason", "steward-line", "steward-purpose"])
      expect(tested([steward], part).map((el) => textOf(el).length > 0), part).toEqual([true]);
    expect(tested([steward], "steward-member").length).toBeGreaterThan(1);
    const decisions = tested([steward], "steward-decision");
    expect(decisions.length).toBeGreaterThan(1);
    for (const decision of decisions)
      expect((decision.children as El[]).map((line) => [line.props["data-testid"], textOf(line).length > 0])).toEqual([["steward-decision-line", true], ["steward-decision-option", true]]);
    expect(["steward-digest", "steward-read-digest"].map((id) => tested([steward], id).map((button) => textOf(button)))).toEqual([["Digest"], ["Read DIGEST.md"]]);
    expect(buttons(all([steward], (el) => el.tag === "footer")).map((button) => button.props["data-testid"])).toEqual(["detail-chat"]);
    // A topic: its purpose and its line, its subscribers by name, and the button of its steward; it has no foot.
    const topic = detail("detail-topic", "topic-screen");
    for (const part of ["topic-purpose", "topic-line"]) expect(tested([topic], part).map((el) => textOf(el).length > 0), part).toEqual([true]);
    expect(tested([topic], "topic-subscriber").length).toBeGreaterThan(1);
    expect(tested([topic], "topic-steward").map((button) => [button.tag, button.props.class, textOf(button).startsWith("Steward ")])).toEqual([["button", "btn", true]]);
    expect(all([topic], (el) => el.tag === "footer")).toEqual([]);
    // The heading of each is its own: a session's title, a steward's name, and a topic's channel after its plus.
    expect(["detail-session", "detail-steward", "detail-topic"].map((id) => textOf(tested(drawn(id), "detail-title")))).toEqual(["dev-menu", "dev-steward", "+dev-fleet"]);

    // The inspector: a pane of the app's root, which says by its attribute that it draws one, under its own name:
    // the item's status line, the session's word and reason, its last response, and under the scroller its pane.
    const inspector = drawn("inspector-shown");
    const [rooted] = inspector as [El];
    expect([inspector.length, hasClass(rooted, "app"), rooted.props["data-inspector"]]).toEqual([1, true, "true"]);
    const [aside] = all(inspector, (el) => el.tag === "aside");
    expect([aside!.props.class, aside!.props["data-testid"], aside!.props["aria-label"], rooted.children.includes(aside!)]).toEqual(["col inspector", "inspector", "Inspector", true]);
    for (const part of ["inspector-status", "inspector-word", "inspector-reason", "inspector-last"]) expect(tested([aside!], part).map((el) => textOf(el).length > 0), part).toEqual([true]);
    const [held] = tested([aside!], "inspector-pane");
    expect(classed([held!], "pane").map((box) => [box.props.role, all([box], (el) => el.tag === "pre").length])).toEqual([["log", 1]]);
    expect(aside!.children.indexOf(held!)).toBe(aside!.children.length - 1);

    // The key map's sheet: the look's sheet of the kind `keys`, titled Keys, which holds the map's own help and no
    // list of its own: every group of core's value, with as many rows, each row's keys in a kbd.
    const keyMap = drawn("key-map-sheet");
    const [keySheet] = keyMap as [El];
    expect([keyMap.length, keySheet.tag, keySheet.props["data-sheet"], textOf(classed(keyMap, "sheet-title"))]).toEqual([1, "dialog", "keys", "Keys"]);
    const help = keyHelpScreen(true);
    expect(help.length).toBeGreaterThan(1);
    expect(tested(keyMap, "key-group").map((group) => [group.props["data-group"], tested([group], "key-row").length])).toEqual(help.map((group) => [group.group, group.rows.length]));
    expect(tested(keyMap, "key-row").map((row) => all([row], (el) => el.tag === "kbd").map((key) => textOf(key)))).toEqual(help.flatMap((group) => group.rows.map((row) => row.caps)));

    // The palette: the look's sheet of the kind `palette`, titled Command palette, with its field, its four
    // sections in their order, each entry a row's control, the one Return takes marked on its control and its row,
    // and Cancel at its foot.
    const palette = drawn("palette-sheet");
    const [paletteSheet] = palette as [El];
    expect([palette.length, paletteSheet.tag, paletteSheet.props["data-sheet"], textOf(classed(palette, "sheet-title"))]).toEqual([1, "dialog", "palette", "Command palette"]);
    expect(tested(palette, "palette-field").map((field) => [field.tag, field.props.class, field.props["aria-label"]])).toEqual([["input", "field", "Search"]]);
    expect(tested(palette, "palette-section").map((section) => [section.props["data-section"], textOf(tested([section], "palette-section-title")).length > 0]))
      .toEqual([["actions", true], ["conductors", true], ["sessions", true], ["items", true]]);
    const entries = tested(palette, "palette-entry");
    expect(entries.length).toBeGreaterThan(4);
    for (const entry of entries) expect([entry.tag, entry.props.class, entry.props.type, textOf(tested([entry], "palette-entry-title")).length > 0]).toEqual(["button", "btn btn--row", "button", true]);
    expect(entries.filter((entry) => entry.props["data-highlighted"] === "true").map((entry) => entry.props["aria-current"])).toEqual(["true"]);
    expect(classed(palette, "row").filter((row) => row.props["data-selected"] === "true")).toHaveLength(1);
    expect(all(palette, (el) => el.tag === "footer").map((foot) => [foot.props.class, buttons([foot]).map((button) => textOf(button))])).toEqual([["sheet-actions", ["Cancel"]]]);
  });

  // The freshness line's states (4.10): on a paired page the whole line is
  // the control that opens Health, one anchor to Health's own path, and its
  // states are drawn so, by the app's own component, the frame's line among
  // them; the line of a browser that is not paired opens nothing. The alarms'
  // segment follows the first after the lines' own joint, and the line says
  // its count.
  it("theStatesOfTheFreshnessLineAreTheControlOnAPairedPage", () => {
    const ids = STATES.filter((s) => s.component === "freshness").map((s) => s.id);
    expect(ids).toEqual(["freshness-live", "freshness-offline", "freshness-unpaired", "freshness-alarm"]);
    const line = (id: string): El => {
      const found = all(drawn(id), (el) => hasClass(el, "freshness"));
      expect(found, id).toHaveLength(1);
      return found[0]!;
    };
    for (const id of ["freshness-live", "freshness-offline", "freshness-alarm", "frame-one-pane"])
      expect([line(id).tag, line(id).props.href, typeof line(id).props.onClick], id).toEqual(["a", "/health", "function"]);
    expect([line("freshness-unpaired").tag, "href" in line("freshness-unpaired").props, "onClick" in line("freshness-unpaired").props]).toEqual(["div", false, false]);
    // A click on the gallery's line goes nowhere: the gallery has one page.
    let prevented = 0;
    (line("freshness-live").props.onClick as (event: unknown) => void)({ preventDefault: () => void (prevented += 1) });
    expect(prevented).toBe(1);
    const alarm = line("freshness-alarm");
    expect([alarm.props["data-state"], alarm.props["data-alarms"], textOf(alarm)]).toEqual(["live", 2, "Live \u00B7 synced 4 s ago \u00B7 2 alarms"]);
    expect((alarm.children as El[]).map((child) => [child.props.class, child.props["data-kind"]])).toEqual([["freshness-dot", undefined], ["freshness-seg", undefined], ["freshness-seg", "alarm"]]);
  });

  // The states of rows and run headings (4.3), tables (4.8), messages (4.13),
  // the pane and its pill (4.14), a key (7), the empty line and loading
  // (4.15), a time (5), the kept focus and the hostile text, each by its id,
  // in the order they are drawn.
  it("theRowsTablesMessagesThePaneAndTheRestHaveTheirStates", () => {
    const ids = (component: string): string[] => STATES.filter((s) => s.component === component).map((s) => s.id);
    expect(ids("row")).toEqual(["row-rest", "row-blocking", "row-unopened", "row-selected", "row-dimmed", "row-arrived", "row-with-actions"]);
    expect(ids("run-head")).toEqual(["run-head-blocking", "run-head-rest"]);
    expect(ids("table")).toEqual(["table-sorted", "table-none-sorted"]);
    expect(ids("msg")).toEqual(["msg-session", "msg-john", "msg-john-held", "msg-john-refused", "msg-divider", "msg-live", "msg-folded"]);
    expect(ids("pane")).toEqual(["pane-at-foot"]);
    expect(ids("pill")).toEqual(["pill-shown"]);
    expect(ids("kbd")).toEqual(["kbd-row"]);
    expect(ids("empty")).toEqual(["empty-line", "empty-loading"]);
    expect(ids("time")).toEqual(["time-age"]);
    expect(ids("focus")).toEqual(["focus-kept"]);
    expect(ids("hostile")).toEqual(["hostile-text"]);
  });

  // What a state's name says of it is what it draws.
  it("theStatesOfRowsRunHeadingsAndTablesHoldWhatTheirNamesSay", () => {
    const classed = (nodes: Node[], name: string): El[] => all(nodes, (el) => hasClass(el, name));
    // A row is a li of a list that carries a class, and its main control is a
    // row button of the look: line one is the kind's tag, the name, the host
    // and the age, which is a time; line two the row's line; then its marks.
    const row = (id: string): El => {
      const [list] = drawn(id) as [El];
      expect([drawn(id).length, list.tag, typeof list.props.class, (list.children as El[]).map((child) => [child.tag, child.props.class])], id)
        .toEqual([1, "ul", "string", [["li", "row"]]]);
      const [li] = list.children as [El];
      const [open] = li.children as [El];
      expect([open.tag, open.props.class, open.props.type], id).toEqual(["button", "btn btn--row", "button"]);
      expect(classed([open], "tag").map((tag) => tag.props.class), id).toEqual(["tag tag--kind"]);
      for (const part of ["row-name", "row-host", "row-age", "row-line"]) expect(classed([open], part).map((el) => textOf(el).length > 0), id + " " + part).toEqual([true]);
      const [age] = classed([open], "row-age");
      expect((age!.children as El[]).map((child) => [child.tag, child.props.datetime, typeof child.props.title]), id).toEqual([["time", "2026-11-07T22:20:05.123Z", "string"]]);
      expect(classed([open], "row-mark").length, id).toBeGreaterThan(0);
      return li;
    };
    const STATE_ATTRIBUTES = ["data-unopened", "data-selected", "data-dimmed", "data-arrived", "data-departing", "data-swiping"];
    const stateOf = (li: El): string[] => STATE_ATTRIBUTES.filter((name) => name in li.props);
    const control = (li: El): El => li.children[0] as El;

    const rest = row("row-rest");
    expect([rest.props["data-run"], stateOf(rest)]).toEqual(["rest", []]);
    expect(textOf(classed([rest], "row-line")).length).toBe(300);
    expect(classed([rest], "row-mark").map((mark) => mark.props["data-tone"])).toEqual([undefined, "attention"]);
    // The deadline's mark has the clock before its words.
    expect((classed([rest], "row-mark")[1]!.children[0] as El).props["data-icon"]).toBe("clock");
    for (const mark of classed([rest], "row-mark")) expect(textOf(mark).length).toBeGreaterThan(0);
    // The text of a row with no state is said by nothing but itself.
    expect([control(rest).props["aria-current"], control(rest).props["aria-describedby"], classed([rest], "row-dot"), classed([rest], "row-actions")]).toEqual([undefined, undefined, [], []]);

    const blocking = row("row-blocking");
    expect([blocking.props["data-run"], stateOf(blocking)]).toEqual(["blocking", []]);
    expect(classed([blocking], "row-mark").map((mark) => mark.props["data-tone"])).toEqual(["attention", "danger"]);

    // Not yet opened: the dot, hidden from a reader, and the state in the words the control names.
    const unopened = row("row-unopened");
    expect([stateOf(unopened), unopened.props["data-unopened"]]).toEqual([["data-unopened"], "true"]);
    expect(classed([unopened], "row-dot").map((dot) => [dot.props["aria-hidden"], dot.children])).toEqual([["true", []]]);
    const described = all([unopened], (el) => el.props.id === control(unopened).props["aria-describedby"]);
    expect(described.map((el) => [el.props.class, textOf(el).length > 0])).toEqual([["vh", true]]);

    // Selected: the row's fill, and its control says so.
    const selected = row("row-selected");
    expect([stateOf(selected), selected.props["data-selected"], control(selected).props["aria-current"]]).toEqual([["data-selected"], "true", "true"]);

    // Dimmed: every text muted, and a mark that says why in its words.
    const dimmed = row("row-dimmed");
    expect([stateOf(dimmed), dimmed.props["data-dimmed"]]).toEqual([["data-dimmed"], "true"]);
    expect(classed([dimmed], "row-mark").map((mark) => textOf(mark).length > 0)).toContain(true);

    const arrived = row("row-arrived");
    expect([stateOf(arrived), arrived.props["data-arrived"]]).toEqual([["data-arrived"], "true"]);

    // The row's own buttons: after its main control, in the place the sheet
    // reveals, each an icon button with a name; they are never taken out of the page.
    const withActions = row("row-with-actions");
    const [actions] = classed([withActions], "row-actions");
    expect(withActions.children.indexOf(actions!)).toBeGreaterThan(0);
    expect(Object.keys(actions!.props)).toEqual(["class"]);
    const own = actions!.children as El[];
    expect(own.length).toBeGreaterThan(1);
    expect(own.map((button) => [button.tag, button.props.class, typeof button.props["aria-label"], textOf(button)])).toEqual(own.map(() => ["button", "btn btn--icon btn--quiet", "string", ""]));
    // No other state of a row has them.
    for (const s of STATES.filter((one) => one.component === "row" && one.id !== "row-with-actions")) expect(classed(drawn(s.id), "row-actions"), s.id).toEqual([]);

    // A run heading: one element of the two classes, its count in its own span.
    for (const [id, run] of [["run-head-blocking", "blocking"], ["run-head-rest", "rest"]] as const) {
      const [head] = drawn(id) as [El];
      expect([drawn(id).length, head.tag, head.props.class, head.props["data-run"]], id).toEqual([1, "h2", "run-head label", run]);
      const counts = classed([head], "run-head-count");
      expect(counts.map((count) => /^\d+$/.test(textOf(count))), id).toEqual([true]);
      expect(textOf(head).replace(textOf(counts), "").trim().length, id).toBeGreaterThan(0);
    }

    // A table: a real one, of four columns. Three heads sort, each by a row
    // button of the look with the sort icon in it, inside a th that says how
    // it is sorted; the fourth is plain and says nothing of sorting.
    const table = (id: string): El => {
      const [only] = drawn(id) as [El];
      expect([drawn(id).length, only.tag, only.props.class, (only.children as El[]).map((child) => child.tag)], id).toEqual([1, "table", "table", ["thead", "tbody"]]);
      const heads = all([only], (el) => el.tag === "th");
      expect(heads.map((head) => head.props.scope), id).toEqual(["col", "col", "col", "col"]);
      const sorting = heads.filter((head) => "aria-sort" in head.props);
      expect(sorting, id).toHaveLength(3);
      for (const head of sorting) {
        const [button] = head.children as [El];
        expect([head.children.length, button.tag, button.props.class, button.props.type, textOf(button).length > 0], id).toEqual([1, "button", "btn btn--row", "button", true]);
        expect(all([button], (el) => el.tag === "svg").map((icon) => icon.props["data-icon"]), id).toEqual(["sort"]);
      }
      for (const head of heads.filter((one) => !("aria-sort" in one.props))) expect([all([head], (el) => el.tag === "button"), textOf(head).length > 0], id).toEqual([[], true]);
      // Every row of the body has a cell for each head, and a status word with its dot.
      const bodyRows = all([only], (el) => el.tag === "tr").slice(1);
      expect(bodyRows.length, id).toBeGreaterThan(2);
      for (const tr of bodyRows) {
        expect((tr.children as El[]).map((cell) => cell.tag), id).toEqual(["td", "td", "td", "td"]);
        expect(classed([tr], "tag").map((tag) => [typeof tag.props["data-dot"], classed([tag], "tag-dot").length, textOf(tag).length > 0]), id).toEqual([["string", 1, true]]);
        expect(all([tr], (el) => el.tag === "time"), id).toHaveLength(1);
      }
      return only;
    };
    const sortsOf = (el: El): unknown[] => all([el], (one) => one.tag === "th" && "aria-sort" in one.props).map((head) => head.props["aria-sort"]);
    const bodyOf = (el: El): El[] => all([el], (one) => one.tag === "tr").slice(1);
    const sorted = table("table-sorted");
    expect(sortsOf(sorted)).toEqual(["ascending", "none", "none"]);
    // One row is selected, and says so; one is grey, with the words of when it was last read.
    expect(bodyOf(sorted).map((tr) => [tr.props["data-selected"], tr.props["aria-selected"], tr.props["data-grey"]])).toEqual([
      [undefined, undefined, undefined], ["true", "true", undefined], [undefined, undefined, "true"]]);
    const [grey] = bodyOf(sorted).filter((tr) => tr.props["data-grey"] === "true");
    expect(textOf(grey!)).toMatch(/as of \d\d:\d\d/);
    for (const tr of bodyOf(sorted).filter((one) => one !== grey)) expect(textOf(tr)).not.toContain("as of");
    const unsorted = table("table-none-sorted");
    expect(sortsOf(unsorted)).toEqual(["none", "none", "none"]);
    expect(bodyOf(unsorted).flatMap((tr) => Object.keys(tr.props))).toEqual([]);
  });

  // What a state's name says of it is what it draws.
  it("theStatesOfMessagesThePaneAndTheRestHoldWhatTheirNamesSay", () => {
    const classed = (nodes: Node[], name: string): El[] => all(nodes, (el) => hasClass(el, name));
    // A message is one block of the class, which says whose it is.
    const message = (id: string, from: string): El => {
      const [only] = drawn(id) as [El];
      expect([drawn(id).length, only.tag, only.props.class, only.props["data-from"]], id).toEqual([1, "article", "msg", from]);
      return only;
    };
    // A session's: its name and its time, which is a time; then prose, a pre of pane text, and the question it ends with.
    const session = message("msg-session", "agent");
    expect(classed([session], "msg-name").map((name) => textOf(name).length > 0)).toEqual([true]);
    expect(classed([session], "msg-time").map((time) => (time.children as El[]).map((child) => [child.tag, child.props.datetime]))).toEqual([[["time", "2026-11-07T22:20:05.123Z"]]]);
    const [text] = classed([session], "msg-text");
    expect((text!.children as El[]).map((child) => [child.tag, child.props.class])).toEqual([["p", undefined], ["pre", undefined], ["p", "msg-ask"]]);
    for (const part of text!.children) expect(textOf(part).length).toBeGreaterThan(0);
    expect(textOf(text!.children[1]!)).toContain("\n");
    expect(textOf(text!.children[2]!).endsWith("?")).toBe(true);

    // John's: the block alone, plain text of two lines, and no delivery line once it is delivered.
    const john = message("msg-john", "john");
    expect((john.children as El[]).map((child) => child.props.class)).toEqual(["msg-text"]);
    expect([(john.children[0] as El).children.length, textOf(john).split("\n").length]).toEqual([1, 2]);
    // Held: under it the gateway's line in the attention tone and, beside it, two buttons of the look.
    const held = message("msg-john-held", "john");
    expect((held.children as El[]).map((child) => child.props.class)).toEqual(["msg-text", "msg-delivery"]);
    const [heldLine] = classed([held], "msg-delivery");
    expect(heldLine!.props["data-tone"]).toBe("attention");
    expect(all([heldLine!], (el) => el.tag === "button").map((button) => [button.props.class, button.props.type, textOf(button).length > 0])).toEqual([["btn", "button", true], ["btn", "button", true]]);
    expect(textOf(heldLine!.children[0]!).length).toBeGreaterThan(0);
    // Refused: the line in the danger tone, and nothing to press.
    const refused = message("msg-john-refused", "john");
    const [refusedLine] = classed([refused], "msg-delivery");
    expect([refusedLine!.props["data-tone"], textOf(refusedLine!).length > 0, all([refused], (el) => el.tag === "button")]).toEqual(["danger", true, []]);

    // A divider: its words alone, a date as a time; the rules to its sides are the sheet's.
    const [divider] = drawn("msg-divider") as [El];
    expect([divider.props.class, (divider.children as El[]).map((child) => child.tag), textOf(divider).length > 0]).toEqual(["msg-divider", ["time"], true]);
    // The live line: the working dot, hidden from a reader, and then its words.
    const [live] = drawn("msg-live") as [El];
    expect([live.props.class, (live.children[0] as El).props, textOf(live).length > 0]).toEqual(["msg-live", { "class": "working-dot", "aria-hidden": "true" }, true]);
    expect(STATES.flatMap((s) => classed(expand(s.render()), "working-dot")).length).toBe(1);
    // Folded: the preview's lines, and a quiet button that says it shows the rest and that it is shut.
    const folded = message("msg-folded", "agent");
    expect(folded.props["data-folded"]).toBe("true");
    expect(all([folded], (el) => el.tag === "button").map((button) => [button.props.class, button.props["aria-expanded"], textOf(button).length > 0])).toEqual([["btn btn--quiet", "false", true]]);
    expect(classed([folded], "msg-text").map((preview) => (preview.children as El[]).map((line) => [line.tag, textOf(line).length > 0]))).toEqual([[["p", true], ["p", true]]]);

    // The pane is a page: a pane of the app's root, in which the wrap takes
    // what the bar leaves. In the wrap: the as-of line with its time, then
    // the box, a log that takes the focus and is not read out as it changes,
    // holding the one pre with the one text of eighty lines of 200 characters.
    const pane = (id: string): El => {
      expect(STATES.find((s) => s.id === id)?.page, id).toBe(true);
      const tree = drawn(id);
      const [root] = tree as [El];
      expect([tree.length, root.props.class], id).toEqual([1, "app"]);
      const [wrap] = classed(tree, "pane-wrap");
      const column = all(tree, (el) => el.children.includes(wrap!));
      expect(column.map((el) => String(el.props.class).split(" ")[0]), id).toEqual(["col"]);
      const [asOf, box] = wrap!.children as [El, El];
      expect([asOf.props.class, all([asOf], (el) => el.tag === "time").length, textOf(asOf).length > 0], id).toEqual(["pane-as-of", 1, true]);
      expect([box.tag, box.props.class, box.props.tabindex, box.props.role, box.props["aria-live"]], id).toEqual(["div", "pane", 0, "log", "off"]);
      expect((box.children as El[]).map((child) => [child.tag, child.children.length]), id).toEqual([["pre", 1]]);
      const lines = textOf(box).split("\n");
      expect([lines.length, [...new Set(lines.map((line) => line.length))], new Set(lines).size], id).toEqual([80, [200], 80]);
      // Nothing but the pre is inside the box that scrolls.
      expect(all([box], (el) => el.tag === "button"), id).toEqual([]);
      return wrap!;
    };
    expect(pane("pane-at-foot").children).toHaveLength(2);
    // The pill: a button of the look with the class beside its own, in the
    // wrap after the box and never inside it, with the down icon and the app's own word.
    const [, , pill] = pane("pill-shown").children as [El, El, El];
    expect(pane("pill-shown").children).toHaveLength(3);
    expect([pill.tag, pill.props.class, pill.props.type, textOf(pill)]).toEqual(["button", "btn pill", "button", "Latest"]);
    expect(all([pill], (el) => el.tag === "svg").map((icon) => [icon.props["data-icon"], icon.props["aria-hidden"]])).toEqual([["down", "true"]]);
    expect(STATES.filter((s) => classed(expand(s.render()), "pill").length > 0).map((s) => s.id)).toEqual(["pill-shown"]);

    // A key in a kbd, and after it what it does.
    const [key] = drawn("kbd-row") as [El];
    expect((key.children[0] as El).tag).toBe("kbd");
    expect([textOf(key.children[0]!).length > 0, textOf(key.children.slice(1)).trim().length > 0]).toEqual([true, true]);

    // Empty: one short sentence in the place of the content. Loading: the
    // words of the thing that loads, as a status; there is no other mark of it.
    expect(drawn("empty-line").map((el) => [(el as El).tag, (el as El).props, textOf(el).length > 0])).toEqual([["p", { "class": "empty" }, true]]);
    expect(drawn("empty-loading").map((el) => [(el as El).tag, (el as El).props, textOf(el).length > 0])).toEqual([["p", { "class": "empty", "role": "status" }, true]]);

    // A time as a row's age: the wire time, its exact form for a pointer, and the age's own words.
    expect(drawn("time-age")).toEqual([
      { tag: "time", props: { "datetime": "2026-11-07T22:20:05.123Z", "title": "Saturday 7 November 2026, 14:20:05", "data-testid": "row-age" }, children: ["4 min"] }]);
    // Every time of every state is a time element with the wire time as it was served.
    const times = STATES.flatMap((s) => all(expand(s.render()), (el) => el.tag === "time"));
    expect(times.length).toBeGreaterThan(10);
    for (const time of times) expect([time.props.datetime, typeof time.props.title]).toEqual(["2026-11-07T22:20:05.123Z", "string"]);
  });

  // The kept focus (the addendum's 10.2, `focusKept`): a field, with its
  // label, and directly after it a sibling that shows a count. The state is
  // marked as one that is drawn again, and the gallery's entry draws the
  // state the query names again five times a second, each time with the next
  // count, so that a browser test can ask whether the field kept its focus
  // and its selection through a redraw of what stands beside it.
  it("theKeptFocusIsAFieldBesideACountThatTheEntryDrawsAgain", () => {
    const state = STATES.find((one) => one.id === "focus-kept")!;
    expect(STATES.filter((one) => one.redrawn === true).map((one) => one.id)).toEqual(["focus-kept"]);
    const at = (count?: number): El[] => expand(state.render(count)) as El[];
    const [holder] = at();
    expect((holder!.children as El[]).map((child) => [child.tag, child.props.class])).toEqual([["label", "field-label"], ["input", "field"], ["p", "num"]]);
    const [label, field, sibling] = holder!.children as [El, El, El];
    expect([label.props.for, field.props.type, typeof field.props.id]).toEqual([field.props.id, "text", "string"]);
    // The field's text is the reader's own: the state gives it none, so that a redraw writes none over what was typed.
    expect("value" in field.props).toBe(false);
    expect([sibling.props["data-testid"], sibling.children]).toEqual(["focus-kept-count", ["0"]]);
    // Drawn again with the next count, the same tree but for the count.
    const again = at(7);
    expect(textOf((again[0]!.children as El[])[2]!)).toBe("7");
    expect((again[0]!.children as El[]).slice(0, 2)).toEqual((holder!.children as El[]).slice(0, 2));

    const main = readText("e2e/gallery/main.tsx");
    expect(main).toContain("const REDRAW_MS = 200;");
    expect(main.match(/\bsetInterval\(/g)).toHaveLength(1);
    expect(main).toMatch(/if \(named\?\.redrawn === true\) \{[^}]*setInterval\(\(\) => \{\s*count \+= 1;\s*draw\(count\);\s*\}, REDRAW_MS\);\s*\}/);
    // The first draw is the count 0, and comes before any other.
    expect(main.indexOf("draw(0);")).toBeGreaterThan(-1);
    expect(main.indexOf("setInterval(")).toBeGreaterThan(main.indexOf("draw(0);"));
    // A state is handed the count it is drawn with, and nothing else of the page.
    expect(main.match(/state\.render\(count\)/g)).toHaveLength(2);
  });

  // The hostile text (the addendum's 10.2, `literal`): a session's text that
  // is written as markup, held as text by a row, a quote, a message, a
  // notice, a button, a tag and a chip. It is each one's own text, letter for
  // letter, and nothing of it is an element.
  it("theHostileTextIsTextInEveryThingThatHoldsIt", () => {
    const HOSTILE = "<img src=x onerror=alert(1)><script>alert(2)</script><iframe src=//x></iframe> [x](javascript:alert(3))";
    const tree = drawn("hostile-text");
    const holders: [string, (el: El) => boolean][] = [["row", (el) => hasClass(el, "row-line")], ["quote", (el) => hasClass(el, "quote")], ["message", (el) => hasClass(el, "msg-text")],
      ["notice", (el) => hasClass(el, "notice")], ["button", (el) => el.tag === "button" && el.props.class === "btn"], ["tag", (el) => el.props.class === "tag"],
      ["chip", (el) => el.tag === "button" && hasClass(el, "chip")]];
    for (const [name, test] of holders) expect(all(tree, test).map((el) => textOf(el)), name).toEqual([HOSTILE]);
    // The row is a row and the message a message, as any other.
    expect(all(tree, (el) => hasClass(el, "row")).map((el) => el.tag)).toEqual(["li"]);
    expect(all(tree, (el) => hasClass(el, "msg")).map((el) => el.tag)).toEqual(["article"]);
    // The text is seven runs of text, each whole: no part of it was read as a tag, an address or a handler.
    const runs = (nodes: Node[]): string[] => nodes.flatMap((node) => typeof node === "string" ? [node] : runs(node.children));
    expect(runs(tree).filter((run) => run.includes("<"))).toEqual(Array.from({ length: 7 }, () => HOSTILE));
    expect(all(tree, (el) => ["img", "script", "iframe", "a", "object", "embed"].includes(el.tag))).toEqual([]);
    expect(all(tree, (el) => Object.keys(el.props).some((name) => /^href$|^src$|^srcdoc$|^style$/i.test(name)))).toEqual([]);
    // And the one listener in the tree is the notice's own for a finger's lifting, a function of the look's (look/tapEnds.ts) that reads
    // nothing of the text: it is held by what it is, so that nothing else, and no string, is a handler here.
    const listeners = all(tree, (el) => Object.keys(el.props).some((name) => /^on/i.test(name)))
      .map((el) => [el.props.class, Object.entries(el.props).filter(([name]) => /^on/i.test(name))]);
    expect(listeners).toEqual([["notice", [["onTouchEnd", tapTaken]]]]);
    // It is given as a child, which Preact draws as text: the gallery's files name no way to make markup of a string.
    expect(readText("e2e/gallery/states.tsx") + readText("e2e/gallery/main.tsx")).not.toMatch(/dangerouslySetInnerHTML|innerHTML|outerHTML|insertAdjacentHTML|DOMParser|document\.write/);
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

  // The build's own function: a build that fails is thrown, with its status
  // and with what Vite said of the failure, so that the setup of a run that
  // could not build the gallery names the cause. The directory asked for here
  // is a file, so nothing can be written under it, and Vite says so by the
  // system's own word for that and the path.
  it("aGalleryBuildThatFailsIsThrown", () => {
    const dir = tempDir("inbox-gallery-");
    try {
      writeText(dir + "/taken", "a file, where the build wants a directory\n");
      let thrown = "";
      try {
        buildGallery(dir + "/taken");
      } catch (error) {
        thrown = error instanceof Error ? error.message : String(error);
      }
      expect(thrown).toMatch(/^the gallery's build ended with status [1-9]/);
      expect(thrown).toMatch(/ENOTDIR|EEXIST|not a directory/);
      expect(thrown).toContain(dir + "/taken");
      expect(galleryBuildArgs(dir).slice(-2)).toEqual(["--logLevel", "error"]);
      expect(listFiles(dir)).toEqual(["taken"]);
    } finally {
      removeDir(dir);
    }
  }, 120000);
});
