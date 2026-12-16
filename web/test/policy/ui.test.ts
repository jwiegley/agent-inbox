// What section 8 of the design asks of every control and every sheet, read
// from the sources: a click is on a real control (a button, a link, an input,
// a summary, or a component, which draws one); sizes are rem and nothing is
// fetched (the look's scanCss, whose two rules of W2-28 these are); the
// sheets carry reduced motion, vertical panning on a row, the least height of
// a control and the two widths; and the undo strip is a live region that is
// in the page from the start. And what the fleet's details ask of their
// components: each draws what core decided, and reads no wire field of a
// session's; and what the pane's screen draws of a pane's text: one text in
// one `pre`, through no parser; and what the inspector asks of hera: a
// session's detail only where its selection has rested. Each scan is tried
// on planted text first, then run on the project.
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { listFiles, readText } from "../support/node";
import { scanChatScroll, scanClicks, scanCss, scanDetailWire, scanPaneParser } from "./scan";

// The layout effects of the function `name` of a component's file, in the
// order they are declared: each as its text, and how many arguments it is
// given, one for an effect with no list of dependencies.
function layoutEffectsOf(file: string, name: string): { text: string; args: number }[] {
  const source = ts.createSourceFile(file, readText(file), ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const effects: { text: string; args: number }[] = [];
  const visit = (node: ts.Node, inside: boolean): void => {
    const here = inside || (ts.isFunctionDeclaration(node) && node.name?.text === name);
    if (here && ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "useLayoutEffect")
      effects.push({ text: node.getText(source), args: node.arguments.length });
    node.forEachChild((child) => visit(child, here));
  };
  visit(source, false);
  return effects;
}

// What the JSX of a .tsx file draws, read from the parsed source: the tag of
// every element written there, an element of the page and a component alike,
// in the order they are written; of each `pre`, its children as they are
// written, the white space between them left out; and how many children in
// braces, of any element, are the expression `drawn.text`.
// Not seen: an element made by `h("a", ...)` or `createElement`, a tag
// reached through another name (`const Tag = "a"`), and the text under
// another name (`const text = drawn.text`) or read by a destructuring.
function drawingOf(file: string, text: string): { tags: string[]; pres: string[][]; texts: number } {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const tags: string[] = [], pres: string[][] = [];
  let texts = 0;
  const visit = (node: ts.Node): void => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) tags.push(node.tagName.getText(source));
    if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(source) === "pre") pres.push([]);
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(source) === "pre")
      pres.push(node.children.filter((child) => !(ts.isJsxText(child) && child.containsOnlyTriviaWhiteSpaces)).map((child) => child.getText(source)));
    if (ts.isJsxExpression(node) && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent)) && node.expression?.getText(source) === "drawn.text") texts += 1;
    node.forEachChild(visit);
  };
  visit(source);
  return { tags, pres, texts };
}

// What a file asks of the fleet's model and of its sessions' details, read
// from the parsed source: how many calls it makes of `show` on something
// named `fleet` (`fleet.show(`, `session.fleet.show(`); how many of them
// stand outside every branch whose own condition calls `detailed(`, where a
// branch is what an `if` runs while its condition holds, the first arm of a
// `?:`, and what stands after an `&&`; how many calls it makes of
// `detailed`; and each call it makes of `loadSession` or of `sessionDetail`,
// by its name.
// Not seen: a `show` reached under another name (`const show = fleet.show`)
// or by an index (`fleet["show"](`), and a model that is not named `fleet`.
// A call guarded by a value worked out before the branch, by an early
// `return`, or in the `else` of a condition that calls `detailed(`, counts
// as outside: the check fails where it cannot see the guard.
function asksOf(file: string, text: string): { shows: number; outside: number; detailed: number; reads: string[] } {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const called = (node: ts.CallExpression): string | null =>
    ts.isIdentifier(node.expression) ? node.expression.text : ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : null;
  const callsDetailed = (node: ts.Node): boolean => (ts.isCallExpression(node) && called(node) === "detailed") || ts.forEachChild(node, callsDetailed) === true;
  const within = (inner: ts.Node, outer: ts.Node): boolean => inner.pos >= outer.pos && inner.end <= outer.end;
  // Whether `node` stands in a branch whose own condition calls `detailed(`.
  const guarded = (node: ts.Node): boolean => {
    for (let up = node.parent; up !== undefined; up = up.parent) {
      if (ts.isIfStatement(up) && within(node, up.thenStatement) && callsDetailed(up.expression)) return true;
      if (ts.isConditionalExpression(up) && within(node, up.whenTrue) && callsDetailed(up.condition)) return true;
      if (ts.isBinaryExpression(up) && up.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && within(node, up.right) && callsDetailed(up.left)) return true;
    }
    return false;
  };
  const asks = { shows: 0, outside: 0, detailed: 0, reads: [] as string[] };
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const name = called(node), on = ts.isPropertyAccessExpression(node.expression) ? node.expression.expression : null;
      const ofTheFleet = on !== null && (ts.isIdentifier(on) ? on.text === "fleet" : ts.isPropertyAccessExpression(on) && on.name.text === "fleet");
      if (name === "show" && ofTheFleet) {
        asks.shows += 1;
        if (!guarded(node)) asks.outside += 1;
      }
      if (name === "detailed") asks.detailed += 1;
      if (name === "loadSession" || name === "sessionDetail") asks.reads.push(name);
    }
    node.forEachChild(visit);
  };
  visit(source);
  return asks;
}

describe("what section 8 asks of every control", () => {
  it("aClickIsOnARealControl", () => {
    expect(scanClicks("src/ui/a.tsx", "<div onClick={open}>")).toEqual([expect.objectContaining({ rule: "click-not-a-control" })]);
    expect(scanClicks("src/ui/a.tsx", "<li class=\"row\" onClick={open}>")).toHaveLength(1);
    expect(scanClicks("src/ui/a.tsx", "<button type=\"button\" onClick={open}>")).toEqual([]);
    expect(scanClicks("src/ui/a.tsx", "<Row onClick={open} />")).toEqual([]);
    // The four elements a click may be on, and a component under a member's name; every other element is a finding.
    for (const control of ["<a href={routePath(to)} onClick={go}>", "<input type=\"checkbox\" onClick={pick} />", "<summary onClick={open}>", "<L.Row onClick={open} />"])
      expect(scanClicks("src/ui/a.tsx", control), control).toEqual([]);
    for (const other of ["<span onClick={open}>", "<p onClick={open}>", "<label onClick={open}>", "<svg onClick={open} />", "<my-row onClick={open} />", "<dialog onClick={shut}>"])
      expect(scanClicks("src/ui/a.tsx", other), other).toEqual([expect.objectContaining({ rule: "click-not-a-control" })]);
    // The attribute is found however it is spaced and on its own line, with its file and its line.
    expect(scanClicks("src/ui/a.tsx", "const a = (\n  <div\n    onClick = {open}\n  />\n);\n")).toEqual([{ file: "src/ui/a.tsx", line: 3, rule: "click-not-a-control" }]);
    // The handler's other spellings are the same attribute; a word in a text or a comment is none; and only a .tsx file is read.
    for (const spelt of ["<div onclick={open}>", "<div onClickCapture={open}>"]) expect(scanClicks("src/ui/a.tsx", spelt), spelt).toHaveLength(1);
    expect(scanClicks("src/ui/a.tsx", "// <div onClick={open}>\nconst a = <p>onClick=</p>;\n")).toEqual([]);
    expect(scanClicks("src/ui/a.ts", "const a = \"<div onClick={open}>\";")).toEqual([]);
    const components = listFiles("src/ui").filter((f) => f.endsWith(".tsx")).map((f) => "src/ui/" + f);
    expect(components.length).toBeGreaterThan(20);
    expect(components.flatMap((f) => scanClicks(f, readText(f)))).toEqual([]);
  });

  it("sizesAreInRemAndNothingIsFetched", () => {
    // A size of type in px is the look's finding too (`type-literal`): the rule of W2-28 is among them.
    expect(scanCss("src/styles/a.css", ".row { font-size: 14px; }").map((finding) => finding.rule)).toContain("px-size");
    expect(scanCss("src/styles/a.css", ".row { padding: 13px; }")).toEqual([expect.objectContaining({ rule: "px-size" })]);
    expect(scanCss("src/styles/a.css", ".row { padding: 0.5rem 1rem; border: 1px solid; margin: 0; }")).toEqual([]);
    expect(scanCss("src/styles/a.css", "@import url(x.css);")).toHaveLength(2);
    expect(scanCss("src/styles/a.css", "@import url(x.css);").map((finding) => finding.rule)).toEqual(["css-fetch", "css-fetch"]);
    const sheets = listFiles("src/styles").filter((f) => f.endsWith(".css")).map((f) => "src/styles/" + f);
    expect(sheets).toEqual(expect.arrayContaining(["src/styles/base.css", "src/styles/stream.css", "src/styles/item.css"]));
    expect(sheets.flatMap((f) => scanCss(f, readText(f)))).toEqual([]);
  });

  it("theStyleSheetsCarryWhatSection8Asks", () => {
    const css = ["base", "stream", "item"].map((n) => readText("src/styles/" + n + ".css")).join("\n");
    for (const needed of ["@media (prefers-reduced-motion: reduce)", "touch-action: pan-y", "min-height: var(--control-min)", "@media (min-width: 43.75em)", "@media (min-width: 68.75em)"])
      expect(css, needed).toContain(needed);
  });

  it("theStripIsALiveRegionThatIsAlwaysThere", () => {
    // Its role makes it a region that speaks politely; it says no `aria-live` besides, which would say the same twice (the polish wave's audit 2, row 12).
    const strip = readText("src/ui/item/Strip.tsx");
    expect(strip).toMatch(/<div class="strip" role="status" /);
    expect(strip).not.toMatch(/aria-live=/);
  });

  // The design, 7.7 point 2: what a message names is read from the list as
  // last committed to the DOM. The chat's list hands the record the two
  // values each render drew from, in a layout effect with no dependency list,
  // which so runs after every render of the list that reached the DOM; and
  // one helper takes the record's value, once, in the tap's own event.
  it("theListRecordsWhatItDrewAfterEveryRender", () => {
    const list = readText("src/ui/chat/MessageList.tsx");
    expect(list.split("\n").filter((line) => line.trim() === "useLayoutEffect(() => { drawn.commit(entries, listed); });")).toHaveLength(1);
    // The record is written nowhere else in the components, and no other effect of the list's writes it.
    const components = listFiles("src/ui").filter((f) => f.endsWith(".ts") || f.endsWith(".tsx")).map((f) => "src/ui/" + f);
    expect(components.flatMap((f) => readText(f).match(/\.commit\(/g) ?? [])).toHaveLength(1);
    expect(readText("src/ui/chat/tap.ts").match(/takeAtTap\(/g)).toHaveLength(1);
  });

  // The chat plan's Review Focus 4: the chat's list moves by one adapter,
  // at once, and nothing else of the chat's components or of its sheet
  // scrolls it, animates a scroll or keeps a move for later (the scan, tried
  // on planted text in sources.test.ts, run here over the chat's own files).
  // The adapter hears each way John scrolls, and watches the list and what
  // it holds for a change of size; the sheet turns the browser's own
  // anchoring off, since the place kept is the adapter's.
  it("theChatsScrollIsOneAdapterThatKeepsNothingForLater", () => {
    const files = listFiles("src/ui/chat").map((f) => "src/ui/chat/" + f).concat("src/styles/chat.css");
    expect(files).toContain("src/ui/chat/listScroll.ts");
    expect(files.flatMap((f) => scanChatScroll(f, readText(f)))).toEqual([]);
    const adapter = readText("src/ui/chat/listScroll.ts");
    expect(adapter).toMatch(/\.scrollTop = /);
    expect(adapter).toContain("new ResizeObserver(");
    for (const kind of ["scroll", "wheel", "touchstart", "touchmove", "touchend", "touchcancel", "pointerdown", "keydown"]) expect(adapter, kind).toContain('"' + kind + '"');
    // The adapter assigns the offset in one place, and holds no clock of its own: the time John still scrolls for is core's.
    expect(adapter.match(/\.scrollTop = /g)).toHaveLength(1);
    expect(adapter).not.toMatch(/USER_SCROLL_QUIET_MS|Date\.now|performance\.now/);
    const css = readText("src/styles/chat.css");
    for (const needed of ["overflow-anchor: none"]) expect(css, needed).toContain(needed);
  });

  // The record of what the list drew is written first, in the list's first
  // layout effect, which is given no list of dependencies; the list's scroll
  // is attached in an effect of its own, and told of the commit in a later
  // one, which runs after every render too and says first where a chat that
  // is first drawn listed opens. So a move the scroll makes for a commit is
  // made over a record that already holds what that commit drew.
  it("theListRecordsWhatItDrewThenTellsItsScroll", () => {
    const effects = layoutEffectsOf("src/ui/chat/MessageList.tsx", "MessageList");
    expect(effects[0]).toEqual({ text: "useLayoutEffect(() => { drawn.commit(entries, listed); })", args: 1 });
    const attaching = effects.filter((effect) => effect.text.includes("attachListScroll("));
    const telling = effects.filter((effect) => /\.committed\(\)/.test(effect.text));
    expect([attaching.length, telling.length, effects.length]).toEqual([1, 1, 3]);
    const told = telling[0]!;
    // The record first, then the scroll's adapter, then what the scroll is told.
    expect([effects.indexOf(attaching[0]!), effects.indexOf(told)]).toEqual([1, 2]);
    expect(told.args).toBe(1);
    // That the chat opens is said before the commit is told, in that one effect, and nowhere else in the components. The
    // opening is told nothing of what John has seen of the chat, and no component names a first unread message (J226).
    expect(told.text.indexOf("scroll.opened()")).toBeGreaterThan(-1);
    expect(told.text.indexOf(".committed()")).toBeGreaterThan(told.text.indexOf("scroll.opened()"));
    const components = listFiles("src/ui").filter((f) => f.endsWith(".ts") || f.endsWith(".tsx")).map((f) => "src/ui/" + f);
    expect(components.flatMap((f) => readText(f).match(/scroll\.opened\(/g) ?? [])).toHaveLength(1);
    expect(components.filter((f) => /firstUnread/.test(readText(f)))).toEqual([]);
    expect(components.flatMap((f) => readText(f).match(/attachListScroll\(/g) ?? [])).toHaveLength(2);    // the adapter's own declaration, and the list's one call
  });

  // The polish wave's audit 1, row 1: a list that is drawn anew is put at
  // the row John came from, or the row a link names, before the browser
  // paints it, so that no frame shows it at its top first. The stream's two
  // arrivals and the History's place are layout effects; and the Fleet's
  // three, in the order they depend on each other: core is told the list was
  // made, the scroller is listened to, and then the place is taken, so that
  // the scroll which puts the list there is heard. (The frames themselves
  // are read in a browser: e2e/support/placed.ts.)
  it("aListDrawnAnewIsPutAtItsRowBeforeThePaint", () => {
    const stream = layoutEffectsOf("src/ui/stream/StreamScreen.tsx", "StreamScreen");
    expect(stream.filter((effect) => effect.text.includes("link.made()") && effect.text.includes("scrollIntoView(")).map((effect) => effect.args)).toEqual([1]);
    expect(stream.filter((effect) => effect.text.includes("returnStep(") && effect.text.includes("scrollIntoView(")).map((effect) => effect.args)).toEqual([1]);
    expect(readText("src/ui/stream/StreamScreen.tsx").match(/scrollIntoView\(\{ block: "center" \}\)/g)).toHaveLength(2);
    const history = layoutEffectsOf("src/ui/history/HistoryScreen.tsx", "HistoryScreen");
    expect(history.filter((effect) => effect.text.includes("scroller.scrollTop = owed.current"))).toHaveLength(1);
    const fleet = layoutEffectsOf("src/ui/side/FleetScreen.tsx", "FleetScreen").map((effect) => effect.text);
    const at = (words: string): number => fleet.findIndex((text) => text.includes(words));
    const made = at("kept.place.made()"), heard = at("kept.place.scrolled("), taken = at("kept.place.step(");
    expect(made, "the Fleet's list says it was made in a layout effect").toBeGreaterThan(-1);
    expect(heard, "its scroller is listened to after that").toBeGreaterThan(made);
    expect(taken, "and its place is taken last").toBeGreaterThan(heard);
    expect(readText("src/ui/side/FleetScreen.tsx").match(/kept\.place\.(made|scrolled|step)\(/g)).toHaveLength(3);
  });

  // The fleet plan's Task 21 (Q24; D6): a session's detail, a steward's and a
  // topic draw what core decided. No file under src/ui/side reads a session's
  // reason, compares a status, or names a last response, a session's open
  // items or a steward's open questions as hera serves them: a component is
  // handed a row or a view of core/side, never a wire field it would have to
  // interpret. The scan reads the parsed source; it is tried on planted text
  // first, then run over the fleet's components. And a detail's open items
  // forget their Positron text at each purge, by the one line that says so.
  it("theDetailsDrawOnlyWhatCoreDecided", () => {
    const file = "src/ui/side/SessionDetail.tsx";
    for (const planted of ['const word = session.status === "idle";', 'if ("idle" !== row.status) {}', "const same = (a.status) == b;", "const reason = session.reason.text;",
      'const reason = detail.session.reason ["text"];', "const text = detail.last_response;", 'const ids = session["open_items"];',
      "const { open_questions } = steward;", "const asked = conductor.steward!.open_questions.length;"])
      expect(scanDetailWire(file, planted), planted).toEqual([{ file, line: 1, rule: "detail-wire" }]);
    // The finding is on the line that names the field, with its file.
    expect(scanDetailWire(file, "const a = 1;\nconst b = session\n  .reason\n  .text;\n")).toEqual([{ file, line: 4, rule: "detail-wire" }]);
    // What a component may write: a row's own parts handed on, a status as an attribute's value, a comment, and a longer name.
    for (const clean of ["<span>{row.reason}</span>;", "<tr data-status={row.status} />;", "// session.status === \"idle\" and reason.text are core's\nconst a = 1;",
      "const open_items_shown = panels.length;", "const text = sheet.text;", "const status = row.status;", "if (row.word === null) {}", "const t = L.status;"])
      expect(scanDetailWire(file, clean), clean).toEqual([]);
    // Core reads the wire: the rule is the components' alone.
    expect(scanDetailWire("src/core/side/detailScreens.ts", "return fleet.session(what.id)?.open_items ?? [];")).toEqual([]);
    expect(scanDetailWire("src/ui/item/Context.tsx", 'const word = session.status === "idle";')).toEqual([]);
    const components = listFiles("src/ui/side").filter((f) => f.endsWith(".ts") || f.endsWith(".tsx")).map((f) => "src/ui/side/" + f);
    for (const made of ["SessionDetail.tsx", "StewardDetail.tsx", "TopicScreen.tsx", "OpenItems.tsx", "DetailParts.tsx"]) expect(components, made).toContain("src/ui/side/" + made);
    expect(components.flatMap((f) => scanDetailWire(f, readText(f)))).toEqual([]);
    // At each purge of Positron text the panels' whole copies go (C1.6), as a chat's pinned questions' do.
    expect(readText("src/ui/side/OpenItems.tsx")).toContain("session.purges.subscribe(() => panels.questions.forgetPositronText()),");
  });

  // The fleet plan's Review Focus 4 (P1, S6.9): pane text is text. The
  // pane's three files ask for no parser (scanPaneParser, whose own cases
  // are in sources.test.ts); and the pane's screen, read as parsed JSX,
  // writes exactly one `pre`, whose one child is the drawn text in braces,
  // which no other element holds, and no link and no field: nothing is typed
  // into a session from it, and nothing of its text is an anchor. The reading
  // is tried on planted text first.
  it("thePaneScreenDrawsThroughNoParser", () => {
    const screen = "src/ui/side/PaneScreen.tsx";
    const planted = (jsx: string): { tags: string[]; pres: string[][]; texts: number } => drawingOf(screen, "const a = (\n  " + jsx + "\n);\n");
    expect(planted('<pre data-testid="pane-text" data-cut={cut}>{drawn.text}</pre>')).toEqual({ tags: ["pre"], pres: [["{drawn.text}"]], texts: 1 });
    // The text handed to a parser's component is no child in braces, and the `pre` then holds something else.
    expect(planted("<pre><Markdown text={drawn.text} /></pre>")).toEqual({ tags: ["pre", "Markdown"], pres: [["<Markdown text={drawn.text} />"]], texts: 0 });
    // A second child, a second `pre` and the text drawn in another element are each seen; white space about the one child is none.
    expect(planted("<pre>{drawn.text}{more}</pre>").pres).toEqual([["{drawn.text}", "{more}"]]);
    expect(planted("<pre>\n  {drawn.text}\n</pre>").pres).toEqual([["{drawn.text}"]]);
    expect(planted("<div><pre>{drawn.text}</pre><pre /><p>{drawn.text}</p></div>")).toEqual({ tags: ["div", "pre", "pre", "p"], pres: [["{drawn.text}"], []], texts: 2 });
    // A tag is read whole: an `aside` is no `a`, and a link, a field and a text area are found wherever they stand.
    expect(planted("<aside><a href={to}>{label}</a><input /><textarea></textarea></aside>").tags).toEqual(["aside", "a", "input", "textarea"]);
    expect(planted("// <a> and <pre> in a comment\n  <p>{line}</p>").tags).toEqual(["p"]);

    for (const file of ["src/core/side/pane.ts", "src/core/side/paneScreen.ts", screen]) expect(scanPaneParser(file, readText(file)), file).toEqual([]);
    const drawn = drawingOf(screen, readText(screen));
    expect(drawn.pres).toEqual([["{drawn.text}"]]);
    expect(drawn.texts).toBe(1);
    expect(drawn.tags.filter((tag) => tag === "a" || tag === "input" || tag === "textarea")).toEqual([]);
  });

  // The fleet plan's Task 23 (S11; the ruling E29 (k)): the inspector asks
  // hera for a session's detail only where its selection has rested. J and K
  // over the stream move the selection through one session after another,
  // and a detail asked for at each would spend hera's budget for the details
  // on sessions John never stopped at. So in the inspector's file every call
  // that shows the fleet's model a session stands in a branch whose own
  // condition asks the rest (`detailed(`), and the file reads no session's
  // detail by any other way. The reading is of the parsed source, and is
  // tried on planted text first.
  it("theInspectorAsksOnlyThroughItsRest", () => {
    const file = "src/ui/side/Inspector.tsx";
    const planted = (code: string): { shows: number; outside: number; detailed: number; reads: string[] } => asksOf(file, code);
    // In a branch the rest guards: an `if`, the first arm of a `?:`, and what stands after `&&`; under a longer name of the model too.
    expect(planted("if (selected !== null && rest.detailed(selected) !== null) {\n  void fleet.show(what);\n}")).toEqual({ shows: 1, outside: 0, detailed: 1, reads: [] });
    expect(planted("const a = rest.detailed(id) !== null ? session.fleet.show(what) : null;")).toEqual({ shows: 1, outside: 0, detailed: 1, reads: [] });
    expect(planted("void (rest.detailed(id) !== null && fleet.show(what));")).toEqual({ shows: 1, outside: 0, detailed: 1, reads: [] });
    expect(planted("if (rest.detailed(id) !== null) later(() => {\n  void fleet.show(what);\n});").outside).toBe(0);
    // Outside one: with no guard, before it, in its `else`, in the second arm, before the `&&`, and after an early return.
    expect(planted("void fleet.show(what);")).toEqual({ shows: 1, outside: 1, detailed: 0, reads: [] });
    expect(planted("void fleet.show(what);\nif (rest.detailed(id) !== null) draw();")).toEqual({ shows: 1, outside: 1, detailed: 1, reads: [] });
    expect(planted("if (rest.detailed(id) === null) {} else {\n  void fleet.show(what);\n}").outside).toBe(1);
    expect(planted("const a = rest.detailed(id) === null ? null : fleet.show(what);").outside).toBe(1);
    expect(planted("void (fleet.show(what) && rest.detailed(id));").outside).toBe(1);
    expect(planted("if (rest.detailed(id) === null) return;\nvoid fleet.show(what);").outside).toBe(1);
    // A guard that asks something else guards nothing, and a value worked out before the branch is not seen as one.
    expect(planted("if (selected !== null) {\n  void fleet.show(what);\n}")).toEqual({ shows: 1, outside: 1, detailed: 0, reads: [] });
    expect(planted("const id = rest.detailed(selected);\nif (id !== null) {\n  void fleet.show(what);\n}")).toEqual({ shows: 1, outside: 1, detailed: 1, reads: [] });
    // Two calls are each judged; another model's `show` and a word in a comment or a text are none.
    expect(planted("if (rest.detailed(id) !== null) {\n  void fleet.show(a);\n}\nvoid fleet.show(b);")).toEqual({ shows: 2, outside: 1, detailed: 1, reads: [] });
    expect(planted("// fleet.show(what) and detailed(id)\nconst a = \"fleet.show(what)\";\nsheet.show(what);\nmodel.hide(what);")).toEqual({ shows: 0, outside: 0, detailed: 0, reads: [] });
    // A read of a session's detail by another way is named, however it is reached.
    expect(planted("void fleet.loadSession(id);\nconst e = sessionDetail(id);\nvoid client.call(E.sessionDetail(id));").reads).toEqual(["loadSession", "sessionDetail", "sessionDetail"]);

    const asks = asksOf(file, readText(file));
    expect(asks.detailed).toBeGreaterThanOrEqual(1);
    expect(asks.shows).toBeGreaterThanOrEqual(1);
    expect([asks.outside, asks.reads]).toEqual([0, []]);
  });
});
