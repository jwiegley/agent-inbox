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

  // The states of the sheets (4.6), the notice line (4.9), the undo strip
  // (4.11), the pinned answer panel (4.12) and the quick replies' strip (8),
  // each by its id, in the order they are drawn.
  it("theSheetsNoticesStripsPanelsAndRepliesHaveTheirStates", () => {
    for (const component of ["sheet", "notice", "strip", "panel", "replies"]) expect(COMPONENTS, component).toContain(component);
    const ids = (component: string): string[] => STATES.filter((s) => s.component === component).map((s) => s.id);
    expect(ids("sheet")).toEqual(["sheet-foot", "sheet-with-actions", "sheet-long"]);
    expect(ids("notice")).toEqual(["notice-neutral", "notice-success", "notice-warning", "notice-six-lines"]);
    expect(ids("strip")).toEqual(["strip-undoable", "strip-success", "strip-warning", "strip-empty"]);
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
    // No other state draws a dialog: in a section it would be one that is not open, and so not drawn.
    expect(STATES.filter((s) => all(expand(s.render()), (el) => el.tag === "dialog").length > 0).map((s) => s.id)).toEqual(sheets);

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
      expect(found.map((one) => [one.props.role, one.props["aria-live"]]), id).toEqual([["status", "polite"]]);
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
    expect(strip("strip-empty").children).toEqual([]);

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

    // The gallery's page has the sheets the app has, in the app's order, and then its own.
    const sheets = [...readText("e2e/gallery/main.tsx").matchAll(/^import "([^"]+\.css)";$/gm)].map((match) => match[1]);
    expect(sheets).toEqual(["../../src/styles/tokens.css", "../../src/styles/base.css", "../../src/styles/chat.css", "./gallery.css"]);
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
