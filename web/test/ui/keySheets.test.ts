// What the key map's sheet and the command palette draw (the design,
// section 8; S11; the look-and-feel addendum, 4.6 and section 7; W5's
// rulings F2, F8, F13 and F14), and how the root wires them and the keys
// that work on every screen. Vitest runs without a DOM: each component here
// but the palette's own is a function of its props that calls no hook, drawn
// through test/support/vnode.ts over the values core makes; a sheet's own
// behaviour is W2's (ui/item/Sheet.tsx), so a sheet is read here as what it
// is handed. The palette and the root keep hooks, and no test here can mount
// them: what they decide is core's (test/core/app/over.test.ts,
// test/core/app/sheets.test.ts) and ui/keys.ts's (test/ui/keys.test.ts), and
// what is read from their text is wiring. What needs a browser is the
// end-to-end tests'.
//
// The clock is T0, 2026-11-07T22:20:05.000Z. Every character outside ASCII
// is written as its escape: the command mark is "\u2318".
import { describe, expect, it } from "vitest";
import { keyHelpScreen, paletteFound, paletteScreen } from "../../src/core/app/sheets";
import type { PaletteScreenModel } from "../../src/core/app/sheets";
import { NO_MARKS } from "../../src/core/stream/local";
import { Sheet } from "../../src/ui/item/Sheet";
import { KeyHelp, KeyMapSheet } from "../../src/ui/keys/KeyMapSheet";
import { PaletteSheet, PaletteView } from "../../src/ui/keys/Palette";
import type { PaletteViewProps } from "../../src/ui/keys/Palette";
import { expectDecls, rules } from "../support/css";
import { IDS, fleetFull } from "../support/fleetSamples";
import { T0 } from "../support/keys";
import { readText } from "../support/node";
import { POLL, STREAM } from "../support/session";
import { all, byTestId, expand, textOf } from "../support/vnode";
import type { El, Node } from "../support/vnode";

const LA = "America/Los_Angeles";

// Every element whose `data-testid` is `id`.
function withId(nodes: Node[] | El, id: string): El[] {
  return all(Array.isArray(nodes) ? nodes : [nodes], (el) => el.props["data-testid"] === id);
}

// The test ids of `nodes`, in document order.
const ids = (nodes: Node[]): string[] => all(nodes, (el) => typeof el.props["data-testid"] === "string").map((el) => String(el.props["data-testid"]));

// What a component that is not expanded was handed.
const given = (node: { props: unknown }): Record<string, unknown> => node.props as Record<string, unknown>;

describe("the key map's sheet (section 8; the addendum, section 7)", () => {
  const drawn = expand(KeyHelp({ groups: keyHelpScreen() })) as El[];

  it("theHelpIsItsGroupsEachUnderItsNameInTheLabelStyle", () => {
    const [root] = drawn;
    expect([drawn.length, root!.tag, root!.props["data-testid"]]).toEqual([1, "div", "key-map"]);
    const groups = withId(drawn, "key-group");
    expect(groups.map((group) => [group.tag, group.props["data-group"]])).toEqual([["section", "anywhere"], ["section", "stream"], ["section", "item"], ["section", "chat"], ["section", "fleet"],
      ["section", "pane"]]);
    expect(root!.children).toEqual(groups);
    expect(groups.map((group) => {
      const [title] = withId(group, "key-group-title");
      return [title!.tag, title!.props.class, textOf(title!)];
    })).toEqual([["h3", "label", "Anywhere"], ["h3", "label", "Stream"], ["h3", "label", "Item"], ["h3", "label", "Chat"], ["h3", "label", "Fleet"], ["h3", "label", "Terminal view"]]);
  });

  // It holds no list of its own (the addendum, section 7): every row is one of core's screen, in its order.
  it("everyRowIsOneOfTheMapsOwnWithOneKbdForEachPress", () => {
    const screen = keyHelpScreen(), groups = withId(drawn, "key-group");
    for (const [at, group] of screen.entries()) {
      const rows = withId(groups[at]!, "key-row");
      expect(rows.map((row) => [all(row.children, (el) => el.tag === "kbd").map((key) => textOf(key)), textOf(byTestId(row.children, "key-action"))]), group.group)
        .toEqual(group.rows.map((row) => [row.caps, row.action]));
      // A row's keys stand in `key-keys`, before what they do, and the row holds nothing else.
      for (const row of rows) expect(ids(row.children)).toEqual(["key-keys", "key-action"]);
    }
    // Eighty since J189, which gave the stream R; seventy-nine until then.
    expect(withId(drawn, "key-row")).toHaveLength(80);
  });

  it("twoPressesAreJoinedByThenAndOnePressStandsAlone", () => {
    const [anywhere] = withId(drawn, "key-group");
    const rows = withId(anywhere!, "key-row").map((row) => [textOf(byTestId(row.children, "key-keys")), textOf(byTestId(row.children, "key-action"))]);
    expect(rows).toEqual([["Z", "Undo"], ["Esc", "Back"], ["\u2318K", "Command palette"], ["\u23181", "Inbox"], ["\u23182", "Read"], ["\u23183", "Fleet"], ["/", "Search"],
      ["?", "Key map"], ["GthenI", "Inbox"], ["GthenR", "Read"], ["GthenF", "Fleet"]]);
    // The word between two keys is no key: it stands in no `kbd`.
    const two = byTestId(withId(anywhere!, "key-row")[8]!.children, "key-keys");
    expect((two.children as El[]).map((part) => [part.tag, textOf(part)])).toEqual([["kbd", "G"], ["span", "then"], ["kbd", "I"]]);
    const one = byTestId(withId(anywhere!, "key-row")[0]!.children, "key-keys");
    expect((one.children as El[]).map((part) => [part.tag, textOf(part)])).toEqual([["kbd", "Z"]]);
  });

  it("theSheetIsTheLooksOneOfTheKindKeysTitledKeysAndItsCloseAsksTheRoot", () => {
    const done: string[] = [];
    const opener = { name: "Settings' button" } as unknown as HTMLElement;
    const dialog = KeyMapSheet({ opener, onClose: () => done.push("close") });
    expect([dialog.type === Sheet, given(dialog).kind, given(dialog).title, given(dialog).opener, given(dialog).focus, given(dialog).actions]).toEqual([true, "keys", "Keys", opener, undefined, undefined]);
    // Escape, the scrim and the close button close it.
    (given(dialog).onClose as () => void)();
    expect(done).toEqual(["close"]);
    // Its body is the map's own help.
    expect(expand(given(dialog).children)).toEqual(drawn);
    expect(given(KeyMapSheet({ opener: null, onClose: () => undefined })).opener).toBeNull();
  });
});

// The palette over the fleet's sample and the stream's, on Health under the router review, where the key map has seven actions, Back among them.
const found = (query: string = "") => paletteFound({ query, screen: "health", backGoes: true, snapshot: fleetFull(), rows: STREAM, local: NO_MARKS, nowMs: T0, timeZone: LA });
const model = (highlighted: string | null = null, line: string | null = null, query: string = ""): PaletteScreenModel => paletteScreen(found(query), highlighted, line);

// What the view's hands were handed, in order.
type Noted = [string, ...unknown[]][];

// The view of `screen`, drawn, with what its hands were handed noted.
function viewOf(screen: PaletteScreenModel, more: Partial<PaletteViewProps> = {}): { nodes: El[]; noted: Noted } {
  const noted: Noted = [];
  const nodes = expand(PaletteView({ screen, text: "", onTyped: (text) => void noted.push(["typed", text]), onEntered: () => void noted.push(["entered"]),
    onChoose: (id) => void noted.push(["choose", id]), ...more })) as El[];
  return { nodes, noted };
}

describe("the command palette (section 8; S11)", () => {
  it("theViewIsItsFieldThenTheSectionsEachUnderItsName", () => {
    const { nodes } = viewOf(model());
    const [root] = nodes;
    expect([nodes.length, root!.tag, root!.props["data-testid"]]).toEqual([1, "div", "palette"]);
    expect(ids(nodes).filter((id) => id !== "palette-entry" && id !== "palette-entry-title" && id !== "palette-entry-detail")).toEqual(["palette", "palette-field", "palette-section",
      "palette-section-title", "palette-section", "palette-section-title", "palette-section", "palette-section-title", "palette-section", "palette-section-title"]);
    const sections = withId(nodes, "palette-section");
    expect(sections.map((section) => {
      const [title] = withId(section, "palette-section-title");
      return [section.tag, section.props["data-section"], title!.tag, title!.props.class, textOf(title!), withId(section, "palette-entry").length];
    })).toEqual([["section", "actions", "h3", "label", "Actions", 7], ["section", "conductors", "h3", "label", "Conductors", 2], ["section", "sessions", "h3", "label", "Sessions", 6],
      ["section", "items", "h3", "label", "Items", STREAM.length]]);
    // With nothing found there is the field alone.
    expect(ids(viewOf(model(null, null, "no such thing anywhere")).nodes)).toEqual(["palette", "palette-field"]);
  });

  it("theFieldIsATextInputNamedSearchThatHoldsTheTextItIsHanded", () => {
    const { nodes, noted } = viewOf(model(), { text: "ares" });
    const field = byTestId(nodes, "palette-field");
    expect([field.tag, field.props.type, field.props.class, field.props["aria-label"], field.props.placeholder, field.props.value]).toEqual(["input", "text", "field", "Search", "Search", "ares"]);
    // The browser neither completes nor corrects what is looked for.
    expect([field.props.autocomplete, field.props.autocapitalize, field.props.spellcheck]).toEqual(["off", "off", false]);
    // A phone is told so in its own word too, and its Return key reads as what Return does here, which is to go to the entry (audit 2, row 14).
    expect([field.props.autocorrect, field.props.enterkeyhint]).toEqual(["off", "go"]);
    (field.props.onInput as (event: unknown) => void)({ currentTarget: { value: "aresp" } });
    expect(noted).toEqual([["typed", "aresp"]]);
  });

  // Return in the field is its form's: the form's own submit is kept from the browser, which would load the page anew, and the highlighted entry is taken.
  it("returnInTheFieldTakesTheHighlightedEntryThroughItsForm", () => {
    const { nodes, noted } = viewOf(model());
    const [form] = all(nodes, (el) => el.tag === "form");
    expect(form!.children).toEqual([byTestId(nodes, "palette-field")]);
    let kept = 0;
    (form!.props.onSubmit as (event: unknown) => void)({ preventDefault: () => void (kept += 1) });
    expect([kept, noted]).toEqual([1, [["entered"]]]);
  });

  it("anEntryIsARowsButtonWithItsTitleAndWhatStandsUnderIt", () => {
    const { nodes, noted } = viewOf(model());
    const entries = withId(nodes, "palette-entry");
    expect(entries.map((entry) => entry.props["data-entry"])).toEqual(model().ids);
    for (const entry of entries) expect([entry.tag, entry.props.type, entry.props.class], String(entry.props["data-entry"])).toEqual(["button", "button", "btn btn--row"]);
    const of = (id: string): El => entries.find((entry) => entry.props["data-entry"] === id)!;
    // An action has its name alone; a session its host under its title; an item its id.
    expect(ids([of("action-Inbox")])).toEqual(["palette-entry", "palette-entry-title"]);
    expect(textOf(byTestId([of("action-Inbox")], "palette-entry-title"))).toBe("Inbox");
    expect([textOf(byTestId([of("session-" + IDS.andoria)], "palette-entry-title")), textOf(byTestId([of("session-" + IDS.andoria)], "palette-entry-detail"))]).toEqual(["ledger-semantics", "andoria-08"]);
    expect([textOf(byTestId([of("item-" + POLL)], "palette-entry-title")), textOf(byTestId([of("item-" + POLL)], "palette-entry-detail"))]).toEqual(["ares-pipeline", POLL]);
    // Each entry stands in a row of its section's list.
    const [list] = all(nodes, (el) => el.tag === "ul");
    expect((list!.children as El[]).map((row) => [row.tag, row.props.class])).toEqual(Array<[string, string]>(7).fill(["li", "row"]));
    // A click takes its own entry.
    (of("conductor-nix-steward").props.onClick as (event: unknown) => void)({});
    (of("item-" + POLL).props.onClick as (event: unknown) => void)({});
    expect(noted).toEqual([["choose", "conductor-nix-steward"], ["choose", "item-" + POLL]]);
  });

  // The entry Return takes says so on its control and on its row, by which the sheet gives it the selected row's fill; no other entry says anything.
  it("theHighlightedEntryAloneSaysSoOnItsControlAndItsRow", () => {
    const id = "session-" + IDS.ares;
    const { nodes } = viewOf(model(id));
    const said = withId(nodes, "palette-entry").filter((entry) => "data-highlighted" in entry.props || "aria-current" in entry.props);
    expect(said.map((entry) => [entry.props["data-entry"], entry.props["data-highlighted"], entry.props["aria-current"]])).toEqual([[id, "true", "true"]]);
    const rows = all(nodes, (el) => el.tag === "li" && "data-selected" in el.props);
    expect(rows.map((row) => [row.props["data-selected"], withId(row, "palette-entry")[0]?.props["data-entry"]])).toEqual([["true", id]]);
    expect(all(viewOf(model()).nodes, (el) => "data-highlighted" in el.props || "data-selected" in el.props || "aria-current" in el.props)).toEqual([]);
  });

  it("theFleetsLineIsAStatusUnderTheFieldWhileThereIsOne", () => {
    const { nodes } = viewOf(model(null, "hera is restarting."));
    const line = byTestId(nodes, "palette-line");
    expect([line.tag, line.props.class, line.props["data-tone"], textOf(line)]).toEqual(["p", "quote", "attention", "hera is restarting."]);
    expect(ids(nodes).slice(0, 3)).toEqual(["palette", "palette-field", "palette-line"]);
    // The status is in the page from the start, so that a line that comes is read out.
    const status = (of: El[]): El[] => all(of, (el) => el.props.role === "status");
    expect([status(nodes).length, status(nodes)[0]?.children.length, status(viewOf(model()).nodes).length, status(viewOf(model()).nodes)[0]?.children.length]).toEqual([1, 1, 1, 0]);
    expect(withId(viewOf(model()).nodes, "palette-line")).toEqual([]);
  });

  it("theSheetIsTheLooksOneOfTheKindPaletteWhichOpensInItsFieldWithCancelAtItsFoot", () => {
    const done: Noted = [];
    const opener = { name: "Settings' button" } as unknown as HTMLElement;
    const dialog = PaletteSheet({ screen: model(), text: "ares", opener, onTyped: (text) => void done.push(["typed", text]), onEntered: () => void done.push(["entered"]),
      onChoose: (id) => void done.push(["choose", id]), onClose: () => void done.push(["close"]) });
    expect([dialog.type === Sheet, given(dialog).kind, given(dialog).title, given(dialog).opener, given(dialog).focus]).toEqual([true, "palette", "Command palette", opener, "palette-field"]);
    (given(dialog).onClose as () => void)();
    const acts = expand(given(dialog).actions);
    expect(ids(acts)).toEqual(["palette-cancel"]);
    expect([byTestId(acts, "palette-cancel").tag, textOf(byTestId(acts, "palette-cancel"))]).toEqual(["button", "Cancel"]);
    (byTestId(acts, "palette-cancel").props.onClick as (event: unknown) => void)({});
    // Its body is the view, handed the same text and hands.
    const body = expand(given(dialog).children) as El[];
    expect(byTestId(body, "palette-field").props.value).toBe("ares");
    (withId(body, "palette-entry")[0]!.props.onClick as (event: unknown) => void)({});
    expect(done).toEqual([["close"], ["close"], ["choose", "action-Inbox"]]);
  });
});

// The two sheets' own sheet holds where their parts stand, and nothing of
// how they look: that is the base's, on the tokens (the addendum, 12.2).
describe("the key map's and the palette's sheet (the addendum, 12.2)", () => {
  const sheet = readText("src/styles/keys.css");

  it("aRowOfTheKeyHelpHasItsKeysInAColumnOfOneWidthAndWhatTheyDoBesideThem", () => {
    expectDecls(sheet, ".key-row", { "display": "grid", "grid-template-columns": "8rem minmax(0, 1fr)", "align-items": "baseline" });
    expectDecls(sheet, ".key-keys", { "display": "flex", "flex-wrap": "wrap", "align-items": "baseline", "gap": "var(--s-3)" });
    expectDecls(sheet, ".key-map", { "display": "grid", "grid-template-columns": "minmax(0, 1fr)" });
  });

  it("anEntrysTitleStandsOverWhatIsUnderItAndThePaletteIsOneColumn", () => {
    expectDecls(sheet, ".palette", { "display": "grid", "grid-template-columns": "minmax(0, 1fr)" });
    expectDecls(sheet, ".palette-entry", { "flex": "1", "min-width": "0", "display": "grid", "grid-template-columns": "minmax(0, 1fr)" });
  });

  it("theSheetHoldsLayoutAloneAndTheLookIsTheBases", () => {
    // One layout at every width: a sheet is the look's, which says where it stands.
    expect([...new Set(rules(sheet).map((rule) => rule.media))]).toEqual([null]);
    // No colour, type, weight, corner, border or shadow of its own; nothing fetched, and nothing cut.
    const looks = /^(?:color|background|background-color|font|font-family|font-size|font-weight|line-height|letter-spacing|border|border-.*|outline|box-shadow|text-decoration|text-transform|opacity|appearance|white-space|text-overflow|overflow|position)$/;
    expect(rules(sheet).flatMap((rule) => Object.keys(rule.decls).filter((property) => looks.test(property)).map((property) => rule.selector + " { " + property + " }"))).toEqual([]);
    expect(sheet).not.toMatch(/url\(|@import/);
    // Every class it lays out is one the two components draw, and each class of theirs that is no class of the base has its rule here.
    const drawn = ["src/ui/keys/KeyMapSheet.tsx", "src/ui/keys/Palette.tsx"].map((file) => readText(file)).join("\n");
    const laid = [...new Set(rules(sheet).flatMap((rule) => [...rule.selector.matchAll(/\.((?:key|palette)[\w-]*)/g)].map((match) => match[1]!)))].sort();
    expect(laid).toEqual(["key-group", "key-keys", "key-map", "key-row", "key-rows", "palette", "palette-entries", "palette-entry"]);
    expect([...new Set(rules(sheet).flatMap((rule) => [...rule.selector.matchAll(/\.([\w-]+)/g)].map((match) => match[1]!)))].sort()).toEqual(laid);
    expect([...new Set([...drawn.matchAll(/class="([^"]+)"/g)].flatMap((match) => match[1]!.split(" ")).filter((name) => /^(?:key|palette)/.test(name)))].sort()).toEqual(laid);
    // The classes of the look that the two draw are the base's own.
    const base = readText("src/styles/base.css");
    for (const name of ["label", "row", "btn", "btn--row", "btn-label", "row-name", "row-mark", "field", "quote"]) {
      expect(drawn, name).toMatch(new RegExp("[\"\\s]" + name + "[\"\\s]"));
      expect(base, name).toMatch(new RegExp("\\." + name + "\\b"));
    }
    // The sheet is imported after the base and the other screens' sheets.
    const imports = [...readText("src/main.tsx").matchAll(/^import\s[^;]*?"([^"]+)";$/gm)].map((match) => match[1]);
    expect(imports.filter((path) => path?.endsWith(".css")).at(-1)).toBe("./styles/keys.css");
  });
});

// The components' wiring, read from their text: what each hook hands to
// core. What core does with it is held by cases that run it.
describe("the two sheets and the page's keys: their wiring", () => {
  const map = readText("src/ui/keys/KeyMapSheet.tsx"), palette = readText("src/ui/keys/Palette.tsx"), shell = readText("src/ui/App.tsx"), main = readText("src/main.tsx");

  it("bothSheetsOpenThroughTheOneSheetAndNeitherHearsAKey", () => {
    expect(map).toContain('<Sheet kind="keys" title={L.keys} opener={opener} onClose={onClose}>');
    expect(palette).toContain('<Sheet kind="palette" title={L.commandPalette} opener={opener} focus="palette-field" onClose={onClose}');
    for (const [name, text] of [["KeyMapSheet.tsx", map], ["Palette.tsx", palette]] as const) {
      expect(text, name).not.toMatch(/SheetShell|showModal|<dialog|keydown|onKeyDown|onKeyUp|onKeyPress|dangerouslySetInnerHTML|innerHTML|href|style=/);
      expect(text, name).not.toMatch(/localStorage|sessionStorage|indexedDB|history\.|location\.|document\.title/);
    }
    // The two kinds are the sheet's own, beside the six it had.
    expect(readText("src/ui/item/Sheet.tsx")).toContain('export type SheetKind = "reply" | "no-then-chat" | "condition" | "more-options" | "drop" | "confirm" | "keys" | "palette";');
    // The key map's sheet holds no list and no hook: it draws core's screen.
    expect(map).toContain("<KeyHelp groups={keyHelpScreen()} />");
    expect(map).not.toMatch(/use[A-Z]\w*\(|await|async|keyHelp\(\)|keyCap\(|actionTitle\(/);
  });

  it("thePaletteAsksTheFleetForItsSnapshotAsItOpensAndDrawsWhatTheModelHolds", () => {
    expect(palette).toMatch(/useEffect\(\(\) => \{\n\s+void session\.fleet\.refresh\(\);\n\s+\}, \[session\]\);/);
    expect(palette.match(/fleet\.refresh\(\)/g)).toHaveLength(1);
    expect(palette).toContain("const fleet = signalOf(session.fleet.state).value;");
    expect(palette).toContain("const found = paletteFound({ query: text.value, screen, backGoes, snapshot: fleet.snapshot, rows: session.stream.rows, local: signalOf(session.local).value, nowMs: drawnAt, timeZone });");
    expect(palette).toContain("const drawn = paletteScreen(found, highlight.entry(ids), fleet.line);");
    // It asks hera nothing else itself, and keeps nothing it found: no memo, no ref and no signal holds an entry.
    expect(palette).not.toMatch(/\.call\(|fetch\(|whole\(|tagOf\(|openChat\(|startChat\(|flow\./);
    expect(palette).not.toMatch(/use(?:Memo|Ref|Signal|State)[^\n]*(?:found|entries|drawn)\b/);
  });

  it("theTextLivesInThePaletteAloneAndTheHighlightIsToldOfEachDrawing", () => {
    expect(palette).toContain('const text = useSignal("");');
    expect(palette).toContain("const highlight = useMemo(() => new PaletteHighlight(), [session]);");
    // The highlight is told what was found, for the text, in the drawing itself, with the clock the drawing read, before the screen is made of it.
    expect(palette).toContain("const drawnAt = now();");
    expect(palette).toContain("highlight.found(ids, text.value, drawnAt);");
    expect(palette.indexOf("highlight.found(ids, text.value, drawnAt);")).toBeLessThan(palette.indexOf("const drawn = paletteScreen("));
    // The text goes to core's finding and to the field, and nowhere else.
    expect(palette.match(/text\.value/g)).toHaveLength(4);
    expect(palette).toContain("text.value = typed;");
    expect(palette).toContain("text={text.value}");
  });

  it("thePaletteTellsTheListenerOfItsHighlightAndTakesAnEntryByItsId", () => {
    expect(palette).toMatch(/const taker: PaletteTaker = \{ move: \(down\) => \{\n\s+highlight\.move\(down, taking\.current\.ids\);\n\s+moved\.value \+= 1;\n\s+\} \};\n\s+keys\.current = taker;/);
    expect(palette).toContain("if (keys.current === taker) keys.current = null;");
    // It tells the listener in the commit that draws it, as its sheet puts the focus in its field there: an arrow pressed at once after it opened finds it.
    expect(palette).toMatch(/useLayoutEffect\(\(\) => \{\n\s+const taker: PaletteTaker = /);
    expect(palette.match(/useLayoutEffect\(/g)).toHaveLength(1);
    // Return and a click take by the one hand, which takes nothing inside the settle time of an arrival, the clock read at the press (W7's Task 25).
    expect(palette).toContain("if (!highlight.takes(now())) return;\n    const entry = found.find((one) => one.id === id);\n    if (entry !== undefined) onChoose(entry.target);");
    expect(palette.match(/onChoose\(entry\.target\)/g)).toHaveLength(1);
    expect(palette).toContain("onEntered={() => take(highlight.entry(ids))} onChoose={take}");
  });

  it("theRootKeepsOneRecordOfWhatStandsOverTheAppKeyedOnTheSession", () => {
    expect(shell).toContain("const over = useMemo(() => (session === null ? null : new AppOver<HTMLElement, PaletteTarget>(session.purges, (error) => session.fault(error))), [session]);");
    expect(shell).toContain("useEffect(() => () => over?.gone(), [over]);");
    // What stands is asked of core in the drawing, under the cover too, where it is let go of, and while a pairing screen stands in the frame's place.
    expect(shell).toContain("const standing = over === null ? null : over.drawn(covered.value || !framed);");
    expect(shell).toContain('{standing?.sheet === "keys" && <KeyMapSheet opener={standing.opener} onClose={() => void over?.shut()} />}');
    expect(shell).toMatch(/\{standing\?\.sheet === "palette" && session !== null && \(\n\s+<Palette session=\{session\} screen=\{inFrontNow\(\)\?\.screen \?\? null\} backGoes=\{backGoes\(route\.value\.name, entry\.value\)\} opener=\{standing\.opener\} now=\{now\} timeZone=\{timeZone\}\n\s+keys=\{paletteKeys\} onChoose=\{\(target\) => void over\?\.choose\(target\)\} onClose=\{\(\) => void over\?\.shut\(\)\} \/>\n\s+\)\}/);
    expect([shell.match(/<KeyMapSheet /g), shell.match(/<Palette /g), shell.match(/new AppOver</g)].map((matched) => matched?.length)).toEqual([1, 1, 1]);
  });

  it("theOneListenerReadsEveryPressThroughOneReaderAndHandsThePageItsOwnKeys", () => {
    expect(shell).toContain("const reader = useMemo(() => new KeyReader(now), [now]);");
    expect(shell.match(/new KeyReader\(/g)).toHaveLength(1);
    expect(shell).toContain("if (keyEvent(event, document.activeElement, inFrontNow(), inspectorSwitch, pageNow(null))) event.preventDefault();");
    expect(shell).toMatch(/const pageNow = \(opener: HTMLElement \| null\): PageKeys => \(\{\n\s+reader, over, palette: paletteKeys\.current, modal: modalNow\(\), route: route\.value\.name,/);
    expect(shell).toContain('const modalNow = (): boolean => document.querySelector("dialog[open]") !== null;');
    // The page's hands: a sheet opens through core's record; a list is shown as its entry of the navigation shows it (W7's Task 19: rootStep of core/app/nav.ts,
    // held by nav.test.ts), with a state that holds nothing; and a search field takes the focus by its name.
    expect(shell).toContain("open: (sheet) => void over?.open(sheet, opener),");
    expect(shell).toMatch(/show: \(root, focus\) => \{\n\s+searchOwed\.current = focus;\n\s+navigate\(root\);\n\s+\},/);
    expect(shell).toContain("if (rootStep(route.value.name, root, entry.value).entry) pushRoute(history, { name: root });\n    stand({ name: root }, false);");
    expect(shell).toContain("focus: focusField,");
    expect(shell).toMatch(/useEffect\(\(\) => \{\n\s+const field = searchOwed\.current;\n\s+searchOwed\.current = null;\n\s+if \(field !== null\) focusField\(field\);\n\s+\}, \[shown\]\);/);
    // Health and Settings are handed to the listener with the one taker of a root that has no keys of its own, which stands there only while the frame does.
    expect(shell).toContain("const plain = useMemo(() => rootTaker(() => void app.session.get()?.flow.undo()), [app]);");
    expect(shell).toContain("plainKeys.current = framed ? plain : null;");
    expect(shell.indexOf("plainKeys.current = framed ? plain : null;")).toBeGreaterThan(shell.indexOf("const framed = !pairing && phase === \"paired\";"));
    expect(shell).toContain("{ history: historyKeys.current, health: plainKeys.current, settings: plainKeys.current, review: reviewKeys.current });");
    // The router review, pushed over Health, has a taker of its own (W5's fix wave, X15): made once, of the flow's undo and the page's own way back as it
    // stands at the press, and where the listener looks only while the review is drawn, by the very value that draws it.
    expect(shell).toContain("const reviewing = useMemo(() => reviewTaker(() => void app.session.get()?.flow.undo(), () => backNow.current()), [app]);");
    expect(shell).toContain("const backNow = useRef(back);\n  backNow.current = back;");
    expect(shell).toContain("reviewKeys.current = reviewOver === false ? null : reviewing;");
    expect(shell.indexOf("reviewKeys.current = reviewOver === false ? null : reviewing;")).toBeGreaterThan(shell.indexOf("const reviewOver = framed && session !== null && reviewInFront(shown, entry.value)"));
    expect([shell.match(/reviewTaker\(/g)?.length, shell.match(/reviewKeys\.current = /g)?.length]).toEqual([1, 1]);
  });

  it("anActionTakesEffectInOnePlaceAndAChoiceOfThePaletteOnceThePaletteHasGone", () => {
    expect(shell).toMatch(/const dispatch = \(action: KeyAction, opener: HTMLElement \| null = null\): void => \{\n\s+actOn\(action, inFrontNow\(\), inspectorSwitch, pageNow\(opener\)\);\n\s+\};/);
    expect(shell.match(/actOn\(/g)).toHaveLength(1);
    // What a choice owes is asked of core's record once the root has drawn without the palette, and done by core's one function.
    expect(shell).toMatch(/useEffect\(\(\) => \{\n\s+const target = over === null \? null : over\.due\(\);\n\s+if \(target === null \|\| session === null\) return;\n\s+void takeEntry\(target, \{ session, act: \(action\) => dispatch\(action\), shownNow: \(\) => standsAt\(route\.value, entry\.value\), push \}\)\.catch\(\(error: unknown\) => session\.fault\(error\)\);\n\s+\}, \[over, changes\]\);/);
    expect(shell).toContain("const changes = over === null ? 0 : signalOf(over.changes).value;");
    expect(shell).toContain("<SettingsScreen app={app} session={session} theme={theme} hidden={covered.value} now={now} timeZone={timeZone} dispatch={dispatch} />");
  });

  // 9.3; ruling F2: the page's start makes the holder, the app asks it, and the root fills it while it stands.
  it("theRootTellsTheAppWhatThePageShowsThroughTheHolderThePagesStartMade", () => {
    expect(main).toContain("const screen = new ScreenHolder();");
    expect(main).toContain("screen: () => ({ ...screen.now(), typing: fieldHoldsText(document) }),");
    expect(main).toContain("render(<App app={app} theme={theme} nav={nav} notices={notices} screen={screen} now={now} timeZone={timeZone} />, root);");
    expect(main.indexOf("const screen = new ScreenHolder();")).toBeLessThan(main.indexOf("new InboxApp("));
    expect(main).not.toContain('route: "stream", overRoot: false');
    expect(shell).toContain("useEffect(() => screen.fill(() => screenNow(route.value, entry.value, sheetStands(inFrontNow(), over, modalNow()))), [screen, over]);");
    expect(shell.match(/screen\.fill\(/g)).toHaveLength(1);
  });
});
