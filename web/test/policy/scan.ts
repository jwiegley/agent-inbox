// The source scans of the policy tests: pure functions over a file's text or
// bytes, so that each is itself tested on planted text (sources.test.ts,
// copy.test.ts, deps.test.ts, index.test.ts, look.test.ts). A file is named by its path from web/, with "/". A scan is
// the quick sign of a broken rule, never the proof: the proofs are the built
// bundle's own test, the compile of core/ without the DOM library, and the
// headers the gateway sends. It is there to stop an honest change that
// forgets a rule, not a writer who hides one, and every change is read by a
// reviewer: where a rule is known not to see a spelling, its comment says
// `Not seen:` and which (ruled on 2026-11-16).
//
// Where a rule is about what the code is, and not about a word in it, the file
// is read by TypeScript's own parser (the pinned development dependency): a
// JSX child, an attribute's value, a module specifier.
import ts from "typescript";

export interface Finding { file: string; line: number; rule: string }

// A rule and what it looks for; the expression is global, to find every place.
interface Rule { readonly rule: string; readonly pattern: RegExp }

// The rule of a token: the token itself wherever it begins a word, a comment
// included, so that `eval(` is found and a function named `retrieval(` is not.
function token(text: string): Rule {
  return { rule: text, pattern: new RegExp("(?<![\\w$])" + text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g") };
}

function lineAt(text: string, index: number): number {
  let line = 1;
  for (let i = text.indexOf("\n"); i !== -1 && i < index; i = text.indexOf("\n", i + 1)) line += 1;
  return line;
}

// One finding for each place a rule's expression matches, in the order of the lines.
function findAll(file: string, text: string, rules: readonly Rule[]): Finding[] {
  const findings: Finding[] = [];
  for (const { rule, pattern } of rules)
    for (const match of text.matchAll(pattern)) findings.push({ file, line: lineAt(text, match.index), rule });
  return findings.sort((a, b) => a.line - b.line);
}

// The kinds of file there are under src: TypeScript with and without JSX,
// which the parsed rules read, and a style sheet, which the rules by word
// read. The build would bundle a file of another kind (.js, .jsx, .mjs, .mts
// and more) and no parsed rule would have read it, so such a file is itself a
// finding, on its first line (rule `kind`).
const KINDS: readonly string[] = [".ts", ".tsx", ".css"];

export function scanKind(file: string): Finding[] {
  return KINDS.some((kind) => file.endsWith(kind)) ? [] : [{ file, line: 1, rule: "kind" }];
}

// The file as TypeScript's parser reads it: with JSX in a .tsx file, without it in any other.
function parse(file: string, text: string): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

// P1: no HTML and no code from a string. A timer is a sink only when its first
// argument is a string, so each timer has three tokens, one for each quote.
const QUOTES = ['"', "'", "`"];
const SINKS: readonly Rule[] = [
  ...["innerHTML", "outerHTML", "insertAdjacentHTML", "dangerouslySetInnerHTML", "document.write", "DOMParser",
    "createContextualFragment", "srcdoc", "eval(", "new Function"].map(token),
  // The ways to markup from a string that the design's list did not name.
  ...["setHTMLUnsafe", "parseHTMLUnsafe", "execCommand"].map(token),
  ...["setTimeout(", "setInterval("].flatMap((timer) => QUOTES.map((quote) => token(timer + quote))),
  token("import("),                                                     // E28: no part of the build loads later
  // 7.3: nothing is stored but in IndexedDB. Each is a word wherever it stands, so that a quoted key,
  // an alias of window or of the document, and the cookie store are found as the plain spelling is.
  ...["localStorage", "sessionStorage", "cookie"].map(token),
  // 6.1: classes only. The style attribute and the handlers by setAttribute (`srcdoc` is found by its
  // own token, and `href` by scanHref), and an element's style assigned whole. A member of the style,
  // and the whole of it as text (`cssText`), are scanStyleWrite's.
  // Not seen: setAttributeNS, the method named as a quoted key, and an attribute's name in parentheses.
  { rule: "setAttribute", pattern: /(?<![\w$])setAttribute\s*\(\s*["'`](?:style|on\w+)["'`]/gi },
  { rule: ".style=", pattern: /(?:\.\s*style|\[\s*["'`]style["'`]\s*\])\s*\+?=(?!=)/g },
  // Node's types are in the program for the tests' sake; nothing under src may lean on them. The two
  // words are found in every file, of whatever kind, and in a comment; scanCode finds the names as code.
  { rule: "node", pattern: /\b(?:from|import)\s*\(?\s*["']node:/g },
  { rule: "node", pattern: /(?<![\w$])process\./g },
  { rule: "node", pattern: /(?<![\w$])Buffer(?![\w$])/g },
];
// 6.1: classes only. The token is the plain spelling of the prop, wherever it is written;
// scanCode finds the prop itself, however it is spaced.
const STYLE: Rule = token("style=");

// The names Node gives a program and a browser does not. Each is found as a
// word of the code, an identifier or a quoted key, in a file the parser reads;
// `process.` and `Buffer` are found by word as well (SINKS), in every file.
const NODE_WORDS = new Set(["process", "Buffer", "setImmediate", "clearImmediate", "__dirname", "__filename"]);

// Whether a JSX tag names an element of the page, and not a component. A
// component is a member of something (`L.Row`, `this.Row`) or a plain name
// that begins with a capital and holds no dash; every other tag, a name with
// a namespace among them, is an element. Not seen: an element under a
// capitalised alias (`const Tag = "a"`), which reads as a component here.
function isIntrinsic(tag: ts.JsxTagNameExpression): boolean {
  if (ts.isPropertyAccessExpression(tag) || tag.kind === ts.SyntaxKind.ThisKeyword) return false;
  return !ts.isIdentifier(tag) || /^[a-z]/.test(tag.text) || tag.text.includes("-");
}

// Whether an object spread onto an element could give it an href or a style:
// any object that is not written out there, and one written out that holds
// either name, a spread of its own, or a key that is computed.
function couldCarryHrefOrStyle(spread: ts.Expression): boolean {
  if (!ts.isObjectLiteralExpression(spread)) return true;
  return spread.properties.some((member) => {
    if (ts.isSpreadAssignment(member) || member.name === undefined || ts.isComputedPropertyName(member.name)) return true;
    const name = ts.isIdentifier(member.name) || ts.isStringLiteralLike(member.name) ? member.name.text : null;
    return name === null || name === "href" || name === "style";
  });
}

// What only the parsed code shows, in a .ts or .tsx file: a name of Node's
// (rule `node`); a `style` prop, however it is spaced (rule `style=`); and a
// spread onto an element of the page that could carry an href or a style past
// the rules that look for `href=` and `style=` (rule `spread`; a spread onto
// a component is that component's props, and what it gives an element stands
// in its own file).
function scanCode(file: string, text: string): Finding[] {
  if (!file.endsWith(".ts") && !file.endsWith(".tsx")) return [];
  const source = parse(file, text);
  const findings: Finding[] = [];
  const at = (node: ts.Node, rule: string): void => {
    findings.push({ file, line: lineAt(text, node.getStart(source)), rule });
  };
  const visit = (node: ts.Node): void => {
    if ((ts.isIdentifier(node) || ts.isStringLiteralLike(node)) && NODE_WORDS.has(node.text)) at(node, "node");
    else if (ts.isJsxAttribute(node) && node.name.getText(source) === "style") at(node, STYLE.rule);
    else if (ts.isJsxSpreadAttribute(node) && isIntrinsic(node.parent.parent.tagName) && couldCarryHrefOrStyle(node.expression)) at(node, "spread");
    node.forEachChild(visit);
  };
  visit(source);
  return findings;
}

// At most one finding of a rule for a line where both the words and the parsed code show it.
export function scanSinks(file: string, text: string): Finding[] {
  const byWord = findAll(file, text, file.endsWith(".tsx") ? [...SINKS, STYLE] : SINKS);
  const byCode = scanCode(file, text).filter((found) => !byWord.some((other) => other.line === found.line && other.rule === found.rule));
  return [...byWord, ...byCode].sort((a, b) => a.line - b.line);
}

// The words after which a "/" begins a regular expression and does not divide.
const BEFORE_A_REGEX = new Set(["return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do",
  "else", "yield", "await"]);

// The text with every comment, and the inside of every string, template and
// regular expression, made spaces. Line breaks and the quotes stay where they
// were, so an index or a line of the result is the text's own, and the code
// inside a template's ${...} is kept as code. This reads TypeScript without
// JSX, which is what core/ holds.
function codeOf(text: string): string {
  const out = text.split("");
  const blank = (from: number, to: number): void => {
    for (let i = from; i < to && i < out.length; i += 1) if (out[i] !== "\n") out[i] = " ";
  };
  const end = text.length;
  // One number for each template the scan is inside: the braces open in its current ${...}.
  const templates: number[] = [];
  // Whether the code just before stands where a value is expected, so that a "/" begins a regular expression.
  let valueExpected = true;

  // Blanks a template's text from `from` to its closing quote or its next ${, and returns the index after that.
  const templateText = (from: number): number => {
    let i = from;
    while (i < end) {
      if (text[i] === "\\") i += 2;
      else if (text[i] === "`") {
        blank(from, i);
        templates.pop();
        valueExpected = false;
        return i + 1;
      } else if (text[i] === "$" && text[i + 1] === "{") {
        blank(from, i);
        valueExpected = true;
        return i + 2;
      } else i += 1;
    }
    blank(from, end);
    return end;
  };

  let i = 0;
  while (i < end) {
    const c = text[i] ?? "";
    const next = text[i + 1];
    if (c === "/" && next === "/") {
      const stop = text.indexOf("\n", i);
      blank(i, stop === -1 ? end : stop);
      i = stop === -1 ? end : stop;
    } else if (c === "/" && next === "*") {
      const stop = text.indexOf("*/", i + 2);
      blank(i, stop === -1 ? end : stop + 2);
      i = stop === -1 ? end : stop + 2;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < end && text[j] !== c && text[j] !== "\n") j += text[j] === "\\" ? 2 : 1;
      blank(i + 1, j);
      i = j + 1;
      valueExpected = false;
    } else if (c === "`") {
      templates.push(0);
      i = templateText(i + 1);
    } else if (c === "/" && valueExpected) {
      // A regular expression ends at the first "/" outside a class, on its own line.
      let j = i + 1;
      let inClass = false;
      while (j < end && text[j] !== "\n" && (inClass || text[j] !== "/")) {
        if (text[j] === "\\") j += 1;
        else if (text[j] === "[") inClass = true;
        else if (text[j] === "]") inClass = false;
        j += 1;
      }
      if (j < end && text[j] === "/") {
        blank(i + 1, j);
        i = j + 1;
      } else i += 1;                                                    // no end on the line: it divided after all
      valueExpected = false;
    } else if (/[\w$]/.test(c)) {
      let j = i + 1;
      while (j < end && /[\w$]/.test(text[j] ?? "")) j += 1;
      valueExpected = BEFORE_A_REGEX.has(text.slice(i, j));
      i = j;
    } else {
      const depth = templates.length - 1;
      if (c === "{" && depth >= 0) templates[depth] = (templates[depth] ?? 0) + 1;
      if (c === "}" && depth >= 0) {
        if (templates[depth] === 0) {
          i = templateText(i + 1);
          continue;
        }
        templates[depth] = (templates[depth] ?? 0) - 1;
      }
      if (!/\s/.test(c)) valueExpected = c !== ")" && c !== "]";
      i += 1;
    }
  }
  return out.join("");
}

// A module specifier is the string after `from`, after a bare `import`, or in `import(`.
const SPECIFIER = /(?<![.\w$])(?:from\s*|import\s*\(?\s*)(["'])/g;
const DOM_NAME = /(?<![\w$])(?:document|window)(?![\w$])/g;

// 7.1: a file under src/core imports only core's own files and names nothing
// of the DOM. The proof is the compile under tsconfig.core.json.
export function scanCore(file: string, text: string): Finding[] {
  if (!file.startsWith("src/core/")) return [];
  const code = codeOf(text);
  const findings: Finding[] = [];
  for (const match of code.matchAll(SPECIFIER)) {
    const from = match.index + match[0].length;
    const specifier = text.slice(from, text.indexOf(match[1] ?? "", from));
    if (!specifier.startsWith("./") && !specifier.startsWith("../")) findings.push({ file, line: lineAt(text, match.index), rule: "bare-import" });
  }
  for (const match of code.matchAll(DOM_NAME)) findings.push({ file, line: lineAt(text, match.index), rule: "dom" });
  return findings.sort((a, b) => a.line - b.line);
}

// P7: the modules a file under src may name that are not the project's own.
// Vite bundles whatever a source file imports, so this list, and not
// package.json's, is what holds a package out of the bundle.
export const RUN_TIME_IMPORTS: readonly string[] = ["preact", "preact/hooks", "preact/jsx-runtime", "@preact/signals"];

// Whether a call is `require(...)` or `import(...)`.
function asksForAModule(call: ts.CallExpression): boolean {
  return call.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(call.expression) && call.expression.text === "require");
}

// Every module a parsed file asks for, by any of the ways there are (import
// and export declarations, `import x = require()`, a call of `import()` or
// `require()`, a type's `import()`): `asked` is given the specifier, which is
// undefined where there is none to read, and the node that asks.
function eachModuleAsked(source: ts.SourceFile, asked: (specifier: ts.Node | undefined, at: ts.Node) => void): void {
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) asked(node.moduleSpecifier, node);
    else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined) asked(node.moduleSpecifier, node);
    else if (ts.isExternalModuleReference(node)) asked(node.expression, node);
    else if (ts.isCallExpression(node) && asksForAModule(node)) asked(node.arguments[0], node);
    else if (ts.isImportTypeNode(node)) asked(ts.isLiteralTypeNode(node.argument) ? node.argument.literal : undefined, node);
    node.forEachChild(visit);
  };
  visit(source);
}

// Every module a .ts or .tsx file asks for (eachModuleAsked): the specifier as
// it is written, null for one that is no plain string and so cannot be read,
// and the line the specifier stands on.
function modulesAsked(file: string, text: string): { name: string | null; line: number }[] {
  const source = parse(file, text);
  const found: { name: string | null; line: number }[] = [];
  eachModuleAsked(source, (specifier, at) => {
    const name = specifier !== undefined && ts.isStringLiteralLike(specifier) ? specifier.text : null;
    found.push({ name, line: lineAt(text, (specifier ?? at).getStart(source)) });
  });
  return found;
}

// P7: every module a .ts or .tsx file under src asks for (modulesAsked) is one
// of RUN_TIME_IMPORTS or a relative path. A specifier that is no plain string
// cannot be read and is a finding too. The finding is on the specifier's line.
// Where a relative path leads is scanOutsideImport's.
// Not seen: `import.meta.glob`, and a style sheet's `@import` of a package
// (which scanCss finds as a fetch).
export function scanImports(file: string, text: string): Finding[] {
  if (!file.endsWith(".ts") && !file.endsWith(".tsx")) return [];
  return modulesAsked(file, text)
    .filter(({ name }) => name === null || !(RUN_TIME_IMPORTS.includes(name) || name.startsWith("./") || name.startsWith("../")))
    .map(({ line }) => ({ file, line, rule: "import" }));
}

// Where a relative specifier leads from the file that names it, as a path
// from web/ with "/"; null when it climbs out of web/ itself.
function resolveFrom(file: string, specifier: string): string | null {
  const parts = file.split("/").slice(0, -1);
  for (const part of specifier.split("/")) {
    if (part === "" || part === ".") continue;
    if (part !== "..") parts.push(part);
    else if (parts.pop() === undefined) return null;
  }
  return parts.join("/");
}

// The look plan's Review Focus 5: no .ts or .tsx file under src asks for a
// module outside src, by any of the ways there are, so that nothing of the
// tests or of the gallery (test/, e2e/) can reach the bundle. A relative
// specifier is resolved from its file; the finding is on the specifier's
// line (rule `outside-import`). A specifier that is not relative, or is no
// plain string, is scanImports' to judge.
// Not seen: `import.meta.glob`, and a path that a link in the file system
// leads out of src.
export function scanOutsideImport(file: string, text: string): Finding[] {
  if (!file.endsWith(".ts") && !file.endsWith(".tsx")) return [];
  const source = parse(file, text);
  const findings: Finding[] = [];
  eachModuleAsked(source, (specifier) => {
    if (specifier === undefined || !ts.isStringLiteralLike(specifier)) return;
    const name = specifier.text;
    if (name !== "." && name !== ".." && !name.startsWith("./") && !name.startsWith("../")) return;
    const target = resolveFrom(file, name);
    if (target === null || !(target === "src" || target.startsWith("src/")))
      findings.push({ file, line: lineAt(text, specifier.getStart(source)), rule: "outside-import" });
  });
  return findings;
}

// P8 (W5's row N6; its Review Focus 1): the service worker never reads the
// key, never signs, never calls the API, and holds nothing of the page but
// the push payload's type and check. The worker is its entry, `src/sw.ts`,
// and every file under `src/sw/`. In those files:
//
// - every module asked for (modulesAsked) is a finding (rule `worker-import`),
//   a package as much as a file of core/, unless it is one of the worker's own
//   files, named as the file that asks may name it, a file's bare name with
//   no extension (`./sw/<name>` in the entry, `./<name>` in a file under
//   `src/sw/`), or the push payload's module (`./core/pushPayload` in the
//   entry, `../core/pushPayload` under `src/sw/`);
// - the names `indexedDB`, `IDBDatabase`, `importScripts`, `subtle` and
//   `claim`, each as a whole word, are findings wherever they stand, a comment
//   and a string included (rule `worker-reach`): the key's database, a
//   worker's own way to load a script, the signature's interface, and the
//   taking of a page the worker did not load;
// - so is the API's prefix, `/v1/`, in every one of them but
//   `src/sw/rules.ts`, whose rule is that a request under it is left alone.
//
// Not seen: the database, the interface or the taking reached through an
// alias or a name built from parts, and a path built from parts
// (`"/v" + "1/"`).
const WORKER_ENTRY = "src/sw.ts";
const WORKER_DIRECTORY = "src/sw/";
const WORKER_RULES = "src/sw/rules.ts";
// What a file of the worker may ask for: the entry, and a file under the worker's directory.
const ENTRY_MAY_IMPORT = /^\.\/(?:sw\/[\w-]+|core\/pushPayload)$/;
const WORKER_FILE_MAY_IMPORT = /^(?:\.\/[\w-]+|\.\.\/core\/pushPayload)$/;
const WORKER_REACH: Rule = { rule: "worker-reach", pattern: /(?<![\w$])(?:indexedDB|IDBDatabase|importScripts|subtle|claim)(?![\w$])/g };
const WORKER_API: Rule = { rule: "worker-reach", pattern: /\/v1\//g };

// Whether a file is the worker's entry or lies under the worker's directory.
function ofTheWorker(file: string): boolean {
  return file === WORKER_ENTRY || file.startsWith(WORKER_DIRECTORY);
}

export function scanWorker(file: string, text: string): Finding[] {
  if (!ofTheWorker(file)) return [];
  const allowed = file === WORKER_ENTRY ? ENTRY_MAY_IMPORT : WORKER_FILE_MAY_IMPORT;
  const imports = modulesAsked(file, text).filter(({ name }) => name === null || !allowed.test(name)).map(({ line }) => ({ file, line, rule: "worker-import" }));
  return [...imports, ...findAll(file, text, file === WORKER_RULES ? [WORKER_REACH] : [WORKER_REACH, WORKER_API])].sort((a, b) => a.line - b.line);
}

// The design, 10.2, and 6.1's P8 (W5's Task 20): the push payload's check
// is the worker's alone, and it brings nothing with it. The build has two
// scripts, the page's and the worker's, and the worker's loads no other: a
// module that both asked for would be a third file, which a worker could not
// load. So in a .ts or .tsx file under src:
//
// - a module asked for, by any of the ways there are and for its types
//   alone too, whose specifier's last part is `pushPayload`, with a script's
//   extension after it or none, is a finding (rule `push-check`) in every
//   file but the worker's own, its entry and the files under `src/sw/`;
// - every module that `src/core/pushPayload.ts` itself asks for is a finding
//   under the same rule: whatever the check took would be the worker's too.
//
// The finding is on the specifier's line. A test may ask for both sides.
// Not seen: the check handed on by a file of the worker that a file of the
// page asks for, which the built worker's own test finds (bundle.test.ts: a
// third script, or a word that loads one in sw.js); and a specifier that is
// no plain string, which is scanImports' finding.
const PUSH_CHECK_FILE = "src/core/pushPayload.ts";
const PUSH_CHECK_MODULE = /(?:^|\/)pushPayload(?:\.[cm]?[jt]sx?)?$/;

export function scanPushCheck(file: string, text: string): Finding[] {
  if (!file.startsWith("src/") || !(file.endsWith(".ts") || file.endsWith(".tsx")) || ofTheWorker(file)) return [];
  if (file === PUSH_CHECK_FILE) return modulesAsked(file, text).map(({ line }) => ({ file, line, rule: "push-check" }));
  return modulesAsked(file, text).filter(({ name }) => name !== null && PUSH_CHECK_MODULE.test(name)).map(({ line }) => ({ file, line, rule: "push-check" }));
}

// P3: an href is assigned in three files, as a member or by setAttribute:
// where the link rule is; where the time log is handed to John as a file, by
// an address the page made itself (W5's row N6); and where the tab's icon is
// given the count's drawing, a data: URL of the page's own canvas, or what
// its link named as the page was served (J228).
// Not seen: setAttributeNS, and the method named as a quoted key.
const HREF_FILES: readonly string[] = ["src/core/markdown/links.ts", "src/ui/settings/saveFile.ts", "src/ui/tabIcon.ts"];
const HREF: readonly Rule[] = [
  { rule: "href", pattern: /(?:\.\s*href|\[\s*["'`]href["'`]\s*\])\s*=(?!=)/g },
  { rule: "href", pattern: /(?<![\w$])setAttribute\s*\(\s*["'`]href["'`]/gi },
];

export function scanHref(file: string, text: string): Finding[] {
  return HREF_FILES.includes(file) ? [] : findAll(file, text, HREF);
}

// P3, and W2's Review Focus 5: scanHref lets `<a href={path}>` be, so a
// component could give an anchor an address an agent wrote. In a .tsx file an
// attribute named `href`, on an element or on a component, with a namespace
// before it or none, is a finding (rule `jsx-href`) unless its whole value is
// one call of `routePath`, written in the attribute itself: a path of the
// page's own routes. An address from a text is set by links.ts alone, through
// a ref. The finding is on the attribute's line.
// Not seen: an href given by a spread onto a component or by `h("a", { href })`
// (onto an element a spread is scanCode's finding), another function under
// the name `routePath`, and what the call is given.
const ROUTE_PATH = "routePath";

function isRoutePathCall(value: ts.JsxAttributeValue | undefined): boolean {
  if (value === undefined || !ts.isJsxExpression(value) || value.expression === undefined) return false;
  const call = value.expression;
  return ts.isCallExpression(call) && ts.isIdentifier(call.expression) && call.expression.text === ROUTE_PATH;
}

export function scanJsxHref(file: string, text: string): Finding[] {
  if (!file.endsWith(".tsx")) return [];
  const source = parse(file, text);
  const findings: Finding[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isJsxAttribute(node)) {
      const name = ts.isIdentifier(node.name) ? node.name.text : node.name.name.text;
      if (name === "href" && !isRoutePathCall(node.initializer)) findings.push({ file, line: lineAt(text, node.getStart(source)), rule: "jsx-href" });
    }
    node.forEachChild(visit);
  };
  visit(source);
  return findings;
}

// The design's section 8 (W2-28): a click is on a real control, which the
// keyboard reaches and a reader of the page hears as one. In a .tsx file an
// attribute named `onClick`, in any case and with `Capture` after it or not,
// on an element of the page that is not a `button`, an `a`, an `input` or a
// `summary`, is a finding (rule `click-not-a-control`), on the attribute's
// line. A component takes the name as a prop of its own, and the element it
// gives it to stands in its own file.
// Not seen: a handler given by `h("div", { onClick })`, by a spread that is
// written out, or by addEventListener; another element given a control's
// role (`role="button"`); and an element under a capitalised alias, which
// reads as a component.
const CLICKED: readonly string[] = ["button", "a", "input", "summary"];
const CLICK_NAME = /^onclick(?:capture)?$/i;

export function scanClicks(file: string, text: string): Finding[] {
  if (!file.endsWith(".tsx")) return [];
  const source = parse(file, text);
  const findings: Finding[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isJsxAttribute(node)) {
      const name = ts.isIdentifier(node.name) ? node.name.text : node.name.name.text;
      const tag = node.parent.parent.tagName;
      const control = ts.isIdentifier(tag) && CLICKED.includes(tag.text);
      if (CLICK_NAME.test(name) && isIntrinsic(tag) && !control) findings.push({ file, line: lineAt(text, node.getStart(source)), rule: "click-not-a-control" });
    }
    node.forEachChild(visit);
  };
  visit(source);
  return findings;
}

// W2's Review Focus 1: an answer is given the item that was shown, a
// `Shown<Item>`, and digests that object; one module makes such an item, and a
// stored item is none. So in every other .ts or .tsx file a cast whose type
// names `Shown`, alone or within another type (`x as Shown<Item>`, however it
// is spaced, `<Shown<Item>>x`, `x as Shown<Item>[]`), is a finding (rule
// `shown-cast`), on the line that names the type. The type where nothing is
// cast to it, a parameter's or a variable's, is none.
// Not seen: the type under another name (an alias, an import renamed, a
// type's `import()`), and a value that reaches the type without a cast (from
// `any`, or through a function that is typed to return it).
const SHOWN_FILE = "src/core/item/copies.ts";
const SHOWN_TYPE = "Shown";

// The first place a type names `name`, in the type itself or in a part of it; undefined when it names it nowhere.
function namedIn(type: ts.Node, name: string): ts.Node | undefined {
  if (ts.isTypeReferenceNode(type)) {
    const last = ts.isIdentifier(type.typeName) ? type.typeName : type.typeName.right;
    if (last.text === name) return last;
  }
  return type.forEachChild((part) => namedIn(part, name));
}

// One finding of `rule` for each cast, in a .ts or .tsx file, whose type names `name` (namedIn), on the line that names it.
function castsTo(file: string, text: string, name: string, rule: string): Finding[] {
  if (!file.endsWith(".ts") && !file.endsWith(".tsx")) return [];
  const source = parse(file, text);
  const findings: Finding[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) {
      const named = namedIn(node.type, name);
      if (named !== undefined) findings.push({ file, line: lineAt(text, named.getStart(source)), rule });
    }
    node.forEachChild(visit);
  };
  visit(source);
  return findings;
}

export function scanShownCast(file: string, text: string): Finding[] {
  return file === SHOWN_FILE ? [] : castsTo(file, text, SHOWN_TYPE, "shown-cast");
}

// The chat plan's Review Focus 1 (the design, 7.7): a message names the
// newest agent message that the chat's list had drawn at the tap, and never
// what the model or a store holds by then. One module keeps what was drawn,
// reads that name from it and makes the tap's value (a `ShownAtTap`); one
// helper of the components takes the value, in the tap's own event. So:
//
// - `takeAtTap(`, however it is spaced, is a finding in every file but those
//   two (rule `tap-take`), and `newestAgentMessageId(` in every file but the
//   first (rule `shown-name`). Both are by word, a comment included.
// - A cast whose type names `ShownAtTap`, alone or within another type, in
//   any form a cast has, is a finding in every .ts or .tsx file but the first
//   (rule `tap-cast`), on the line that names the type, as `shown-cast` is.
//   The type where nothing is cast to it is none.
// - In the helper's file the words `await` and `async`, and `.then(`, are
//   findings (rule `tap-await`), a comment included: what was drawn is taken
//   before anything is waited for, or it is no longer what was drawn at the
//   tap.
//
// Not seen: either function taken without being called there (`const take =
// drawn.takeAtTap`, a destructuring, `.call(` and `.bind(` after the name),
// named as a quoted key, or under another name; the type under another name
// (an alias, an import renamed, a type's `import()`), and a value that
// reaches it without a cast (from `any`, or through a function that is typed
// to return it); and in the helper a taking put off by another way than the
// three (a callback handed to a timer, to a listener, to `queueMicrotask` or
// to a promise's `catch` or `finally`).
const DRAWN_FILE = "src/core/chat/drawn.ts";
const TAP_FILE = "src/ui/chat/tap.ts";
const TAP_TYPE = "ShownAtTap";
const TAP_TAKE: Rule = { rule: "tap-take", pattern: /(?<![\w$])takeAtTap\s*(?:\?\.\s*)?\(/g };
const SHOWN_NAME: Rule = { rule: "shown-name", pattern: /(?<![\w$])newestAgentMessageId\s*(?:\?\.\s*)?\(/g };
const TAP_AWAIT: readonly Rule[] = [
  { rule: "tap-await", pattern: /(?<![\w$])(?:await|async)(?![\w$])/g },
  { rule: "tap-await", pattern: /\.\s*then\s*(?:\?\.\s*)?\(/g },
];

export function scanTap(file: string, text: string): Finding[] {
  const words = [...(file === DRAWN_FILE || file === TAP_FILE ? [] : [TAP_TAKE]), ...(file === DRAWN_FILE ? [] : [SHOWN_NAME]), ...(file === TAP_FILE ? TAP_AWAIT : [])];
  const casts = file === DRAWN_FILE ? [] : castsTo(file, text, TAP_TYPE, "tap-cast");
  return [...findAll(file, text, words), ...casts].sort((a, b) => a.line - b.line);
}

// The chat plan's Review Focus 4 (the design, section 8): the chat's list
// never moves under John's finger. Its offset is written by one adapter, at
// once, in the task that decided the move; nothing else of the chat's
// components writes one, nothing animates one, and the adapter keeps no move
// for later. The rules are by word, a comment included, and hold for the
// chat's own files: every file under src/ui/chat/, and the chat's sheet.
//
// - In a file under src/ui/chat/ other than the adapter: `scrollTop` or
//   `scrollLeft` assigned, by `=` or by an operator that assigns (`+=`,
//   `-=`, `++` and the rest), as a member, as a quoted key or as a prop, and
//   never where it is compared; and a call of `scrollTo(`, `scrollBy(` or
//   `scrollIntoView(` (rule `scroll-write`).
// - In every file under src/ui/chat/ and in the chat's sheet: the word
//   `smooth`, and the property `scroll-behavior` with no letter or hyphen
//   before it, so that `overscroll-behavior` is none, in any case (rule
//   `scroll-animated`, one finding for a line).
// - In the adapter: `scrollTo(`, `scrollBy(` and `scrollIntoView(`, which a
//   browser may animate or finish later, and `requestAnimationFrame(`,
//   `setTimeout(` and `setInterval(`, which put a move off (rule
//   `scroll-later`).
//
// Not seen: an offset written through another name or without an operator
// (`Object.assign(el, { scrollTop })`, `Reflect.set`, a destructuring
// assignment), `++` or `--` before the name, a scroll that a focus or an
// anchor makes (`focus()` without `preventScroll`, a fragment), and one made
// from a file outside src/ui/chat/; an animation by another means than the
// two names (a transition, a script that steps the offset); and in the
// adapter a move put off by another way (`requestIdleCallback`,
// `queueMicrotask`, a promise, an observer's or a listener's callback).
const CHAT_UI = "src/ui/chat/";
const CHAT_SHEET = "src/styles/chat.css";
const SCROLL_FILE = "src/ui/chat/listScroll.ts";
const SCROLL_WRITE: readonly Rule[] = [
  { rule: "scroll-write", pattern: /(?<![\w$])scroll(?:Top|Left)(?:["'`]\s*\])?\s*(?:(?:\*\*|<<|>>>?|[-+*\/%&|^]|\?\?|\|\||&&)?=(?![=>])|\+\+|--)/g },
  { rule: "scroll-write", pattern: /(?<![\w$])(?:scrollTo|scrollBy|scrollIntoView(?:IfNeeded)?)\s*(?:\?\.\s*)?\(/g },
];
const SCROLL_LATER: Rule = {
  rule: "scroll-later",
  pattern: /(?<![\w$])(?:scrollTo|scrollBy|scrollIntoView(?:IfNeeded)?|requestAnimationFrame|setTimeout|setInterval)\s*(?:\?\.\s*)?\(/g,
};
const SCROLL_ANIMATED: Rule = { rule: "scroll-animated", pattern: /(?<![\w$])smooth(?![\w$])|(?<![a-z-])scroll-behavior/gi };

export function scanChatScroll(file: string, text: string): Finding[] {
  const component = file.startsWith(CHAT_UI);
  if (!component && file !== CHAT_SHEET) return [];
  const moves = component ? findAll(file, text, file === SCROLL_FILE ? [SCROLL_LATER] : SCROLL_WRITE) : [];
  // The findings are in the lines' order, so a line's second is the one that follows its first.
  const animated = findAll(file, text, [SCROLL_ANIMATED]).filter((found, index, all) => all[index - 1]?.line !== found.line);
  return [...moves, ...animated].sort((a, b) => a.line - b.line);
}

// The fleet's own files, core's and the components': what the fleet plan's
// three scans hold to its rules.
const SIDE: readonly string[] = ["src/core/side/", "src/ui/side/"];

// Whether a file is a .ts or .tsx file of the fleet's.
function ofTheFleet(file: string): boolean {
  return SIDE.some((directory) => file.startsWith(directory)) && (file.endsWith(".ts") || file.endsWith(".tsx"));
}

// One finding of `rule` for each node of a parsed file for which `found` gives a place, the node itself or a part of it, on the line that place begins.
function nodesFound(file: string, text: string, rule: string, found: (node: ts.Node) => ts.Node | null): Finding[] {
  const source = parse(file, text);
  const findings: Finding[] = [];
  const visit = (node: ts.Node): void => {
    const place = found(node);
    if (place !== null) findings.push({ file, line: lineAt(text, place.getStart(source)), rule });
    node.forEachChild(visit);
  };
  visit(source);
  return findings;
}

// One finding of `rule` for each module a parsed file asks for (eachModuleAsked) whose specifier, a plain string, `held` names, on the specifier's line.
function modulesFound(file: string, text: string, rule: string, held: (specifier: string) => boolean): Finding[] {
  const source = parse(file, text);
  const findings: Finding[] = [];
  eachModuleAsked(source, (specifier) => {
    if (specifier !== undefined && ts.isStringLiteralLike(specifier) && held(specifier.text))
      findings.push({ file, line: lineAt(text, specifier.getStart(source)), rule });
  });
  return findings;
}

// The fleet plan's Review Focus 5 (C1.6, S13.13): the fleet is memory only.
// In a .ts or .tsx file under src/core/side/ or src/ui/side/ a module asked
// for, by any of the ways there are, whose specifier holds `/store/`, and the
// names `indexedDB`, `IDBDatabase` and `caches`, each as a whole identifier
// of the code, are findings (rule `side-store`): a comment, a string and a
// longer name that holds one of them are none.
// Not seen: a store reached through a module outside the fleet's files that
// hands it on, a specifier that is no plain string, one of the three names as
// a quoted key (`self["caches"]`), and the database's other types
// (`IDBFactory`, `IDBObjectStore` and the rest).
const STORE_PATH = "/store/";
const STORE_NAMES = new Set(["indexedDB", "IDBDatabase", "caches"]);

export function scanSideStore(file: string, text: string): Finding[] {
  if (!ofTheFleet(file)) return [];
  const asked = modulesFound(file, text, "side-store", (specifier) => specifier.includes(STORE_PATH));
  const named = nodesFound(file, text, "side-store", (node) => (ts.isIdentifier(node) && STORE_NAMES.has(node.text) ? node : null));
  return [...asked, ...named].sort((a, b) => a.line - b.line);
}

// The fleet plan's Review Focus 1 (D6; C3.8, C11.9): the server's words are
// shown, never made. A session's word is the map of its served status in
// core/lines.ts, which this scan does not read, and its reason is the served
// text. So in a .ts or .tsx file under src/core/side/ or src/ui/side/:
//
// - a string that is exactly one of the nine status words, in single or
//   double quotes or as a template with no substitution, is a finding (rule
//   `status-word`);
// - a member `code` read of something named `reason`, `reason.code` or
//   `reason["code"]`, however it is spaced and whatever `reason` is itself a
//   member of, is a finding (rule `reason-code`), on the line that names the
//   code.
//
// A comment that holds a word, and a name such as `Error`, are none.
// Not seen: a word within a longer string, built from parts, or written as an
// element's text; the code read by a destructuring (`const { code } =
// reason`), through another name for the reason, or by a key that is no
// plain string; and either in a file outside the fleet's two directories.
const STATUS_WORDS = new Set(["Unreachable", "Needs you", "Error", "Limited", "Paused", "Stale", "Working", "Idle", "Stopped"]);

// The name an expression ends in, a plain name or a member's (memberName), through any wrapper; null for any other expression.
function lastName(node: ts.Expression): string | null {
  if (isWrapper(node)) return lastName(node.expression);
  return ts.isIdentifier(node) ? node.text : memberName(node);
}

// Where a node reads the member `code` of something named `reason`, the place that names the code; null for any other node.
function reasonsCode(node: ts.Node): ts.Node | null {
  if (!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) return null;
  if (memberName(node) !== "code" || lastName(node.expression) !== "reason") return null;
  return ts.isPropertyAccessExpression(node) ? node.name : node.argumentExpression;
}

export function scanServedWords(file: string, text: string): Finding[] {
  if (!ofTheFleet(file)) return [];
  const words = nodesFound(file, text, "status-word", (node) => (ts.isStringLiteralLike(node) && STATUS_WORDS.has(node.text) ? node : null));
  return [...words, ...nodesFound(file, text, "reason-code", reasonsCode)].sort((a, b) => a.line - b.line);
}

// The fleet plan's Review Focus 4 (P1, S6.9): pane text is text, and reaches
// the page through no parser. In the pane's three files a module asked for,
// by any of the ways there are, whose specifier holds `markdown`, in any
// case, is a finding; and in the pane's screen so are the names `Markdown`,
// `parseInline`, `parseBlocks` and `setLinkTarget`, each as a whole
// identifier of the code, and an attribute named `href`, on an element or on
// a component, whatever its value (rule `pane-parser`).
// Not seen: a parser reached through a module of another name that hands it
// on, a specifier that is no plain string, one of the four names under
// another name, and an href given by a spread or by `h("a", { href })`.
const PANE_FILES: readonly string[] = ["src/core/side/pane.ts", "src/core/side/paneScreen.ts", "src/ui/side/PaneScreen.tsx"];
const PANE_SCREEN = "src/ui/side/PaneScreen.tsx";
const PARSER_PATH = "markdown";
const PARSER_NAMES = new Set(["Markdown", "parseInline", "parseBlocks", "setLinkTarget"]);

// One finding of `rule` for each way a parsed file reaches a parser of
// Markdown: a module asked for whose specifier holds `markdown`, in any case;
// and, where the file is a `screen`, one of the parser's four names as a whole
// identifier of the code, and an attribute named `href`, whatever its value.
function parserFound(file: string, text: string, rule: string, screen: boolean): Finding[] {
  const asked = modulesFound(file, text, rule, (specifier) => specifier.toLowerCase().includes(PARSER_PATH));
  const named = !screen ? [] : nodesFound(file, text, rule, (node) => {
    if (ts.isIdentifier(node)) return PARSER_NAMES.has(node.text) ? node : null;
    return ts.isJsxAttribute(node) && (ts.isIdentifier(node.name) ? node.name.text : node.name.name.text) === "href" ? node : null;
  });
  return [...asked, ...named].sort((a, b) => a.line - b.line);
}

export function scanPaneParser(file: string, text: string): Finding[] {
  return PANE_FILES.includes(file) ? parserFound(file, text, "pane-parser", file === PANE_SCREEN) : [];
}

// W5's Global Constraint "A diff is text" (P1, S12.1): a review's diff
// reaches the page as one text node, through no parser. In the review's two
// files, its model and its screen, a module asked for, by any of the ways
// there are, whose specifier holds `markdown`, in any case, is a finding; and
// in the screen so are the names `Markdown`, `parseInline`, `parseBlocks` and
// `setLinkTarget`, each as a whole identifier of the code, and an attribute
// named `href`, on an element or on a component, whatever its value (rule
// `text-only`). The rule is the pane's (scanPaneParser), under its own name
// and for its own two files.
// Not seen: a parser reached through a module of another name that hands it
// on, a specifier that is no plain string, one of the four names under
// another name, and an href given by a spread or by `h("a", { href })`.
const REVIEW_FILES: readonly string[] = ["src/core/side/review.ts", "src/ui/health/ReviewScreen.tsx"];
const REVIEW_SCREEN = "src/ui/health/ReviewScreen.tsx";

export function scanTextOnly(file: string, text: string): Finding[] {
  return REVIEW_FILES.includes(file) ? parserFound(file, text, "text-only", file === REVIEW_SCREEN) : [];
}

// W5's Review Focus 3 (the design, 5.5 and 7.8; S12.9): one door for a signed
// request. Only core/net/client.ts signs and only it calls fetch for the
// page, so that the journal's write, which stands in that door, comes before
// every signature, and no later call builds a request of its own. In a .ts or
// .tsx file under src that is none of the worker's (scanWorker holds those,
// and a worker answers a request by fetching it):
//
// - a call of a member `sign` of something named `subtle`, `subtle.sign(...)`
//   or `subtle["sign"](...)`, however it is spaced, through any wrapper and
//   whatever `subtle` is itself a member of, is a finding in every file but
//   core/crypto/sign.ts, which makes the signature (rule `signs-elsewhere`),
//   on the line that names the member;
// - an import or an export from a module whose specifier's last segment is
//   `sign` that names `sign`, under that name or another, or carries the
//   whole module (`import * as`, `export *`), is a finding in every file but
//   the client (rule `signs-elsewhere`), on the specifier's line: the module's
//   other members, the digest, the base, the check of a signature, are any
//   file's to take;
// - a call whose callee is the bare name `fetch`, through any wrapper, is a
//   finding in every file but the client (rule `fetch-elsewhere`). A member
//   of that name (`deps.fetch(...)`, `window.fetch(...)`) is none, nor is the
//   name where nothing is called.
//
// A comment and a string that hold one of these are none.
// Not seen: fetch called as a member of the page (`window.fetch(url)`,
// `globalThis.fetch(url)`) or under another name (`const ask = fetch`, a
// destructuring renamed, `.call(` and `.bind(` after the name), a request
// sent by another means (XMLHttpRequest, sendBeacon, an EventSource); the
// signature's interface under another name, or `sign` taken out of it by a
// destructuring; and the signing function reached through a module of another
// name that hands it on, by `require` or by a type's `import()`.
const CLIENT_FILE = "src/core/net/client.ts";
const SIGN_FILE = "src/core/crypto/sign.ts";
const SIGN_NAME = "sign";
const SIGN_INTERFACE = "subtle";
const FETCH_NAME = "fetch";

// An expression with every wrapper taken off.
function unwrapped(node: ts.Expression): ts.Expression {
  return isWrapper(node) ? unwrapped(node.expression) : node;
}

// Where an import or an export of a module takes the function that signs, the module's specifier; null for any other node.
function takesSign(node: ts.Node): ts.Node | null {
  if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) return null;
  const specifier = node.moduleSpecifier;
  if (specifier === undefined || !ts.isStringLiteralLike(specifier) || specifier.text.split("/").at(-1) !== SIGN_NAME) return null;
  const bindings = ts.isImportDeclaration(node) ? node.importClause?.namedBindings : node.exportClause;
  if (bindings !== undefined && (ts.isNamedImports(bindings) || ts.isNamedExports(bindings)))
    return bindings.elements.some((element) => (element.propertyName ?? element.name).text === SIGN_NAME) ? specifier : null;
  // No list of names. A namespace and an `export *` carry the whole module; an import that binds no member of it takes nothing.
  return bindings === undefined && ts.isImportDeclaration(node) ? null : specifier;
}

// Where a node makes a signature by the interface itself, the place that names its member; null for any other node.
function signsItself(node: ts.Node): ts.Node | null {
  if (!ts.isCallExpression(node)) return null;
  const callee = unwrapped(node.expression);
  if (!ts.isPropertyAccessExpression(callee) && !ts.isElementAccessExpression(callee)) return null;
  if (memberName(callee) !== SIGN_NAME || lastName(callee.expression) !== SIGN_INTERFACE) return null;
  return ts.isPropertyAccessExpression(callee) ? callee.name : callee.argumentExpression;
}

// Where a node calls the bare name `fetch`, that name; null for any other node.
function fetchesItself(node: ts.Node): ts.Node | null {
  if (!ts.isCallExpression(node)) return null;
  const callee = unwrapped(node.expression);
  return ts.isIdentifier(callee) && callee.text === FETCH_NAME ? callee : null;
}

export function scanOneDoor(file: string, text: string): Finding[] {
  if (!file.startsWith("src/") || ofTheWorker(file) || !(file.endsWith(".ts") || file.endsWith(".tsx"))) return [];
  const signed = file === SIGN_FILE ? [] : nodesFound(file, text, "signs-elsewhere", signsItself);
  const taken = file === CLIENT_FILE ? [] : nodesFound(file, text, "signs-elsewhere", takesSign);
  const fetched = file === CLIENT_FILE ? [] : nodesFound(file, text, "fetch-elsewhere", fetchesItself);
  return [...signed, ...taken, ...fetched].sort((a, b) => a.line - b.line);
}

// The fleet plan's Task 21 (Q24; D6): a component of the fleet's draws what
// core decided and reads no wire field it would have to interpret. A session's
// word and its reason reach a screen through a row of core/side/rows.ts, its
// last response through `lastResponseView`, and a detail's open items through
// `openItemsOf` of core/side/detailScreens.ts. So in a .ts or .tsx file under
// src/ui/side/ each of these is a finding (rule `detail-wire`):
//
// - a member `text` read of something named `reason`, `reason.text` or
//   `reason["text"]`, however it is spaced and whatever `reason` is itself a
//   member of, on the line that names the text;
// - a comparison, by `===`, `!==`, `==` or `!=`, one side of which is named
//   `status`, a plain name or a member, through any wrapper;
// - the names `last_response`, `open_items` and `open_questions`, each as a
//   whole identifier of the code or as a key written as a plain string.
//
// A comment that holds one of these is none, nor is a longer name that holds
// one, nor a row's own `reason` or `status` handed on as it stands.
// Not seen: a wire field read by a destructuring under another name or
// through an alias of the session; a status compared by a `switch`, by
// `includes` or by a function it is handed to; a key built from parts; and
// any of these in a file outside src/ui/side/.
const DETAIL_UI = "src/ui/side/";
const WIRE_NAMES = new Set(["last_response", "open_items", "open_questions"]);
const EQUALITIES = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken]);

// Where a node reads a wire field of the fleet's that a component may not, the place that names it; null for any other node.
function detailWire(node: ts.Node): ts.Node | null {
  if (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) return WIRE_NAMES.has(node.text) ? node : null;
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    if (memberName(node) !== "text" || lastName(node.expression) !== "reason") return null;
    return ts.isPropertyAccessExpression(node) ? node.name : node.argumentExpression;
  }
  if (ts.isBinaryExpression(node) && EQUALITIES.has(node.operatorToken.kind)) {
    if (lastName(node.left) === "status") return node.left;
    if (lastName(node.right) === "status") return node.right;
  }
  return null;
}

export function scanDetailWire(file: string, text: string): Finding[] {
  if (!file.startsWith(DETAIL_UI) || !(file.endsWith(".ts") || file.endsWith(".tsx"))) return [];
  return nodesFound(file, text, "detail-wire", detailWire);
}

// P9: nothing a session or John wrote reaches the title, a URL or
// history.state. The title is assigned in one module, where it is pageTitle's
// value; an entry of the history is written in the routes' module alone, whose
// functions give it a route's path and a state that cleanHistoryState made.
// `title` is the document's alone, a session's title being a member of many
// objects; pushState and replaceState are found as members of anything, so
// that an alias of the history is found and a function of the name is not.
// Not seen: the title where another token stands between `document` and the
// member (`(document).title`, `document!.title`, `window["document"].title`),
// and pushState or replaceState taken out of the history by a destructuring.
const TITLE_FILE = "src/ui/App.tsx";
const HISTORY_FILE = "src/core/app/routes.ts";
const TITLE: Rule = { rule: "title", pattern: /(?<![\w$])document\s*(?:\.\s*title|\[\s*["'`]title["'`]\s*\])\s*(?:[-+*\/%&|^]|\?\?|\|\||&&)?=(?!=)/g };
const HISTORY: Rule = { rule: "history", pattern: /\.\s*(?:pushState|replaceState)(?![\w$])|\[\s*["'`](?:pushState|replaceState)["'`]\s*\]/g };

export function scanTitleAndHistory(file: string, text: string): Finding[] {
  return findAll(file, text, [...(file === TITLE_FILE ? [] : [TITLE]), ...(file === HISTORY_FILE ? [] : [HISTORY])]);
}

// 7.6 item 5: the served digest is read in one place, to be compared with the
// page's own and never sent back: sent back it would be accepted, and would
// have bound nothing. The rule is on the name itself, in any form it can take
// (a member, a key, a binding of a destructuring, a string, a comment), since a
// read needs none of them in particular. The name may stand in three files,
// and in each no oftener than this: once in digest.ts, its one comparison;
// three times in the decoder, the type's member and the line that reads the
// key; and seven times in endpoints.ts, which reads no served value and gives
// the digest the page computed the wire's key on its way out: the types of the
// three bodies that carry it, the three functions that build them from a
// digest handed in, and Drop's body. Each place beyond those is a finding, so
// the flow and the outbox build a body by those functions and never spell the
// name. (An item spread whole into another object carries the value without
// the name; no scan of words sees that.)
// Not seen: the name spelt with an escape in place of one of its characters,
// and a key built from parts (`"display" + "_digest"`).
const DIGEST_NAME = /(?<![\w$])display_digest(?![\w$])/g;
const DIGEST_PLACES: Readonly<Record<string, number>> = { "src/core/digest.ts": 1, "src/core/wire/item.ts": 3, "src/core/net/endpoints.ts": 7 };

export function scanDigestRead(file: string, text: string): Finding[] {
  const allowed = Object.hasOwn(DIGEST_PLACES, file) ? DIGEST_PLACES[file] ?? 0 : 0;
  return findAll(file, text, [{ rule: "digest-read", pattern: DIGEST_NAME }]).slice(allowed);
}

// 6.1 and the look-and-feel addendum's 3.3 and 14: script writes a style in
// one file, by setProperty of five custom properties, two on the root, the
// third on the row being swiped, the fourth on the room at the foot of the
// Inbox's list (src/ui/look/extent.ts) and the fifth on a row whose text is
// away (src/ui/look/keptBox.ts). So a
// member of an element's style is named nowhere else (rule `style-write`:
// `.style.` or `.style[`, however it is spaced, with `?.`, or with the style
// as a quoted key); in that file a `setProperty(` names one of the five as a
// plain string in either quote (rule `style-property`); and no file makes a
// sheet from script: a style element, by createElement, by Preact's `h` or by
// JSX, a constructed sheet, a rule inserted, a style's whole text (rule
// `style-element`). The rules are by word, a comment included. A style sheet
// is not read: it writes nothing from script, and `.style.` in one is two
// classes. The style assigned whole, and the style attribute, are scanSinks',
// which holds in the one file as in every other.
// Not seen: the style under another name (`const s = el.style; s.height = h`);
// in the one file, a style written by another way than setProperty, and which
// element it is written on; setProperty named as a quoted key; a style element
// made by createElementNS or under a capitalised alias.
export const STYLE_WRITE_FILE = "src/ui/viewport.ts";
export const STYLE_PROPERTIES = ["--vvh", "--vvt", "--swipe", "--held", "--kept"] as const;

const STYLE_MEMBER: Rule = { rule: "style-write", pattern: /(?:\.\s*style|\[\s*["'`]style["'`]\s*\])\s*(?:\?\.|\.|\[)/g };
const SET_PROPERTY = /(?<![\w$])setProperty\s*\(/g;
// What follows `setProperty(` where it is one of the five: the name, in one quote, and the comma after it.
const ALLOWED_PROPERTY = new RegExp("^\\s*([\"'])(?:" + STYLE_PROPERTIES.join("|") + ")\\1\\s*,");
const STYLE_ELEMENT: readonly Rule[] = [
  { rule: "style-element", pattern: /(?<![\w$])(?:createElement|h)\s*\(\s*["'`]style["'`]/gi },
  { rule: "style-element", pattern: /<style(?![\w-])/g },
  { rule: "style-element", pattern: /(?<![\w$])new\s+CSSStyleSheet(?![\w$])/g },
  ...["adoptedStyleSheets", "insertRule(", "cssText"].map((text) => ({ ...token(text), rule: "style-element" })),
];

export function scanStyleWrite(file: string, text: string): Finding[] {
  if (file.endsWith(".css")) return [];
  if (file !== STYLE_WRITE_FILE) return findAll(file, text, [STYLE_MEMBER, ...STYLE_ELEMENT]);
  const findings = findAll(file, text, STYLE_ELEMENT);
  for (const match of text.matchAll(SET_PROPERTY))
    if (!ALLOWED_PROPERTY.test(text.slice(match.index + match[0].length))) findings.push({ file, line: lineAt(text, match.index), rule: "style-property" });
  return findings.sort((a, b) => a.line - b.line);
}

// A style sheet's text with every comment, and the inside of every quoted
// string, made spaces. Line breaks and the quotes stay where they were, so an
// index or a line of the result is the text's own.
function sheetOf(text: string): string {
  const out = text.split("");
  const blank = (from: number, to: number): void => {
    for (let i = from; i < to && i < out.length; i += 1) if (out[i] !== "\n") out[i] = " ";
  };
  const end = text.length;
  let i = 0;
  while (i < end) {
    const c = text[i];
    if (c === "/" && text[i + 1] === "*") {
      const stop = text.indexOf("*/", i + 2);
      blank(i, stop === -1 ? end : stop + 2);
      i = stop === -1 ? end : stop + 2;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < end && text[j] !== c && text[j] !== "\n") j += text[j] === "\\" ? 2 : 1;
      blank(i + 1, j);
      i = j + 1;
    } else i += 1;
  }
  return out.join("");
}

// What a sheet says, as the scan reads it: each declaration, with its property
// in lower case, its value with white space collapsed, and the index its
// property begins at; and each at-rule's own text (`@media (min-width:
// 700px)`, `@import url(x.css)`) with its index.
// A declaration knows the block it stands in: `within` is that block's own
// prelude (a selector, or an at-rule as `@font-face`), empty at the top, and
// `block` the index that prelude begins at; and `end` is where its text ends.
interface Declaration { property: string; value: string; at: number; end: number; within: string; block: number }
interface AtRule { text: string; at: number }

// The sheet is split at `{`, `}` and `;`. What ends at `{` is a selector or an
// at-rule that opens a block; what begins with `@` is an at-rule; anything
// else with a colon is a declaration, whose value is what follows its first
// colon. So a selector, a property's name and a comment are never judged as a
// value. Not seen: a `;` or a brace in a url() without quotes, which splits
// what holds it (and is itself the finding `css-fetch`).
function readSheet(code: string): { declarations: Declaration[]; atRules: AtRule[] } {
  const declarations: Declaration[] = [];
  const atRules: AtRule[] = [];
  const open: { prelude: string; at: number }[] = [];   // the blocks that stand open, the innermost last
  let from = 0;
  for (let i = 0; i <= code.length; i += 1) {
    const c = i === code.length ? "}" : code[i];
    if (c !== "{" && c !== "}" && c !== ";") continue;
    const raw = code.slice(from, i);
    const at = from + raw.length - raw.trimStart().length;
    const part = raw.trim();
    from = i + 1;
    if (part.startsWith("@")) atRules.push({ text: part.replace(/\s+/g, " "), at });
    else if (c !== "{" && part.indexOf(":") > 0) {
      const colon = part.indexOf(":");
      const inner = open.at(-1);
      declarations.push({ property: part.slice(0, colon).trim().toLowerCase(), value: part.slice(colon + 1).replace(/\s+/g, " ").trim(), at, end: at + part.length,
        within: inner?.prelude ?? "", block: inner?.at ?? -1 });
    }
    if (c === "{") open.push({ prelude: part.replace(/\s+/g, " "), at });
    else if (c === "}") open.pop();
  }
  return { declarations, atRules };
}

// The one sheet that may hold a colour (the look-and-feel addendum, 2 and 10.1).
const TOKENS_FILE = "src/styles/tokens.css";

// The one sheet that may declare a face, and fetch one (the Agenda look's
// plan, stage 1). A face's block holds descriptors, which are no
// declarations of a rule: these ten and no other. One source of a face, as
// the sheet's own text has it, is the bundled file by its place from the
// sheet, a WOFF2 file directly under fonts/ named in lower case, or a local
// face by its name; so nothing is fetched from another origin, from a path
// of the page's, or inline.
const FONTS_FILE = "src/styles/fonts.css";
const FACE = /^@font-face$/i;
const FACE_DESCRIPTORS: readonly string[] = ["font-family", "src", "font-weight", "font-style", "font-display", "unicode-range", "size-adjust", "ascent-override",
  "descent-override", "line-gap-override"];
const FACE_SOURCE = /^(?:url\("\.\.\/\.\.\/fonts\/[a-z0-9][a-z0-9-]*\.woff2"\) format\("woff2"\)|local\("[A-Za-z0-9][A-Za-z0-9 -]*"\))$/;
const FETCH = /(?<![\w-])url\(/gi;

// The containers (the Agenda look's plan, stage 3): the list's pane and the
// detail's, each declared once, in the base, by its own name over its inline
// size; and a query of one, which names the pane and a least width in rem.
const BASE_FILE = "src/styles/base.css";
const CONTAINERS: Readonly<Record<string, string>> = { ".col--list": "list / inline-size", ".col--detail": "detail / inline-size" };
const CONTAINER_PROPERTY = /^container(?:-type|-name)?$/;
const CONTAINER_QUERY = /^@container (?:list|detail) \(min-width: \d+(?:\.\d+)?rem\)$/i;

// A media query's width or height (stage 3; audit 3, row 13): each length a
// query names of the window is in em, the measure the page's columns are
// counted in. One that names a width or a height in any other unit, or by a
// range (`width >= ...`), is found.
const QUERY_SIZE = /(?<![\w-])(?:(?:min-|max-)?(?:width|height|inline-size|block-size))\s*(?::|[<>]=?|=)\s*([^)\s]+)/gi;
const QUERY_SIZE_IN_EM = /^\d+(?:\.\d+)?em$/i;
const QUERY_RANGE = /(?<![\w-])(?:width|height|inline-size|block-size)\s*(?:[<>]=?|=)/i;

// W2-28: sizes are rem. The five properties, each with its sides and its two
// axes; and a length in px, which may be 1px, or none at all (0px), and no other.
const PX_PROPERTY = /^(?:font-size|line-height|(?:padding|margin)(?:-[a-z-]+)?|(?:row-|column-)?gap)$/;
const PX_LENGTH = /(?<![\w.#])(\d*\.?\d+)px(?![\w-])/gi;

// A colour written out: `#` and 3, 4, 6 or 8 hex digits as a whole word; a
// colour function (`color-mix(` and `light-dark(` are none: they make a colour
// of others, which are read in their turn); and a colour's name as a whole
// word, where a hyphen is a part of a word, so that `var(--text-red)` holds none.
// Not seen: the named colours beyond these eighteen, and the system's colours
// (`Canvas`, `GrayText`).
const COLOUR_NAMES = "aqua black blue fuchsia gray grey green lime maroon navy olive orange purple red silver teal white yellow".split(" ");
const COLOUR = new RegExp("#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\\w-])"
  + "|(?<![\\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\\("
  + "|(?<![\\w-])(?:" + COLOUR_NAMES.join("|") + ")(?![\\w(-])", "i");

// The type's sizes, the corners and the three scales (2.3, 2.4).
const FONT_SIZE = /^(?:var\(--fs-(?:meta|ui|read|title|display)\)|inherit)$/;
const RADIUS_PROPERTY = /^border-(?:(?:top|bottom|start|end)-(?:left|right|start|end)-)?radius$/;
const RADIUS_PART = /^(?:0|var\(--r-[a-z0-9-]+\))$/;
const SCALES: Readonly<Record<string, readonly string[]>> = {
  "font-weight": ["400", "600", "700", "inherit"],
  "line-height": ["1", "var(--lh-tight)", "var(--lh-ui)", "var(--lh-read)", "inherit"],
  "letter-spacing": ["normal"],
};

// The rules a declaration breaks, each once, whatever it holds twice.
function declarationRules(file: string, { property, value }: Declaration): string[] {
  const broken: string[] = [];
  if (PX_PROPERTY.test(property) && [...value.matchAll(PX_LENGTH)].some((match) => Number(match[1]) !== 0 && Number(match[1]) !== 1)) broken.push("px-size");
  if (file !== TOKENS_FILE && COLOUR.test(value)) broken.push("colour-literal");
  if (property === "font-size" && !FONT_SIZE.test(value)) broken.push("type-literal");
  if (RADIUS_PROPERTY.test(property) && !value.split(/[\s/]+/).every((part) => RADIUS_PART.test(part))) broken.push("radius-literal");
  const scale = Object.hasOwn(SCALES, property) ? SCALES[property] : undefined;
  if (scale !== undefined && !scale.includes(value)) broken.push("off-scale");
  return broken;
}

// The sheets (the look-and-feel addendum, 2 and 10.1; the look plan's Global
// Constraints), for a .css file, over its text with comments and quoted text
// removed. W2-28's two rules: one of the five sizes in px other than 0 and
// 1px (rule `px-size`); and `url(` and `@import`, wherever they stand, since
// nothing is fetched but the bundle (rule `css-fetch`). And the look's: a
// colour written out in any sheet but the tokens' (rule `colour-literal`); a
// `font-size` that is not one of the five role tokens, `var(--fs-meta)` to `var(--fs-display)`, or `inherit`
// (rule `type-literal`); a `border-radius`, or one corner's, with a part that
// is not `0` or a `var(--r-...)` (rule `radius-literal`); a `font-weight`, a
// `line-height` or a `letter-spacing` outside its scale (rule `off-scale`);
// and an `@media` that names `max-width`, the widths being written from the
// narrow up (rule `max-width-query`). The tokens' file is let off the colour
// rule alone. And the faces (the Agenda look's plan, stage 1): an
// `@font-face` in any sheet but fonts.css, and in that sheet a descriptor
// that is none of a face's ten (rule `font-face`); a face that fetches and is
// not `font-display: optional`, and any other word for a face's display
// (rule `font-display`). In that sheet alone a `url(` is let be, where it
// stands in the `src` of a face whose every source is of FACE_SOURCE's
// form. And the containers (stage 3): a `container` declared anywhere but
// by the list's pane and the detail's in the base, each as CONTAINERS has it
// (rule `container`); and an `@container` that does not name one of the two
// and a least width in rem, a width held from above among them, which is a
// `max-width-query` as a media query's is (rule `container-query`). And a
// media query that names a width or a height of the window in a unit other
// than em, or by a range (rule `px-query`). A finding is on the line its
// declaration, or its at-rule, begins.
// Not seen: a size of type, a weight or a line height given by the `font`
// shorthand; a width held from above by a range (`(width < 700px)`); and a
// token's name given a value outside the tokens' file (`--fs-ui: 2rem`, or a
// `--r-` of the sheet's own).
export function scanCss(file: string, text: string): Finding[] {
  if (!file.endsWith(".css")) return [];
  const code = sheetOf(text);
  const { declarations, atRules } = readSheet(code);
  const findings = findAll(file, code, [{ rule: "css-fetch", pattern: /@import(?![\w-])/gi }]);
  // The sources of a face that are let be: read from the sheet's own text, since the scan's copy has every quoted name blanked.
  const sources = (declaration: Declaration): string[] => {
    const whole = text.slice(declaration.at, declaration.end);
    return whole.slice(whole.indexOf(":") + 1).split(",").map((source) => source.replace(/\s+/g, " ").trim());
  };
  const letBe = file !== FONTS_FILE ? [] : declarations.filter((declaration) => FACE.test(declaration.within) && declaration.property === "src"
    && sources(declaration).every((source) => FACE_SOURCE.test(source)));
  for (const match of code.matchAll(FETCH))
    if (!letBe.some((declaration) => match.index >= declaration.at && match.index < declaration.end)) findings.push({ file, line: lineAt(text, match.index), rule: "css-fetch" });
  for (const declaration of declarations) {
    const broken = !FACE.test(declaration.within) ? declarationRules(file, declaration)
      : [...(FACE_DESCRIPTORS.includes(declaration.property) ? [] : ["font-face"]), ...(declaration.property === "font-display" && declaration.value !== "optional" ? ["font-display"] : [])];
    if (CONTAINER_PROPERTY.test(declaration.property)
      && !(file === BASE_FILE && declaration.property === "container" && Object.hasOwn(CONTAINERS, declaration.within) && CONTAINERS[declaration.within] === declaration.value))
      broken.push("container");
    for (const rule of broken) findings.push({ file, line: lineAt(text, declaration.at), rule });
  }
  for (const { text: rule, at } of atRules) {
    if (/^@(?:media|container)(?![\w-])/i.test(rule) && /(?<![\w-])max-width(?![\w-])/i.test(rule)) findings.push({ file, line: lineAt(text, at), rule: "max-width-query" });
    if (/^@container(?![\w-])/i.test(rule) && !CONTAINER_QUERY.test(rule)) findings.push({ file, line: lineAt(text, at), rule: "container-query" });
    if (/^@media(?![\w-])/i.test(rule) && (QUERY_RANGE.test(rule) || [...rule.matchAll(QUERY_SIZE)].some((size) => !QUERY_SIZE_IN_EM.test(String(size[1])))))
      findings.push({ file, line: lineAt(text, at), rule: "px-query" });
    if (!FACE.test(rule)) continue;
    const own = declarations.filter((declaration) => declaration.block === at);
    if (file !== FONTS_FILE) findings.push({ file, line: lineAt(text, at), rule: "font-face" });
    else if (own.some((declaration) => declaration.property === "src" && /(?<![\w-])url\(/i.test(declaration.value)) && !own.some((declaration) => declaration.property === "font-display"))
      findings.push({ file, line: lineAt(text, at), rule: "font-display" });
  }
  return findings.sort((a, b) => a.line - b.line);
}

// One finding for each line that holds a byte outside 0x20 to 0x7E other than LF.
export function scanAscii(file: string, bytes: Uint8Array): Finding[] {
  const findings: Finding[] = [];
  let line = 1;
  for (const byte of bytes) {
    if (byte === 0x0a) line += 1;
    else if ((byte < 0x20 || byte > 0x7e) && findings.at(-1)?.line !== line) findings.push({ file, line, rule: "ascii" });
  }
  return findings;
}

// The index, as it is written and as the build emits it (P5, P10, 6.1):
// nothing inline, nothing from another origin, nothing loaded ahead. HTML
// reads the names of its elements and attributes without regard to case, so
// every expression here does too.
const HTML: readonly Rule[] = [
  { rule: "style", pattern: /<style\b|\sstyle\s*=/gi },
  { rule: "handler", pattern: /\son[a-z]+\s*=/gi },
  { rule: "origin", pattern: /https?:\/\//gi },
  { rule: "base", pattern: /<base\b/gi },
  { rule: "iframe", pattern: /<iframe\b/gi },
  { rule: "srcdoc", pattern: /srcdoc/gi },
  { rule: "data:", pattern: /data:/gi },
  { rule: "modulepreload", pattern: /modulepreload/gi },
];

export function scanHtml(file: string, text: string): Finding[] {
  return findAll(file, text, HTML);
}

// Every script element of an HTML text: its opening tag and what stands
// directly after it, up to the next tag, so that a script with a body of its
// own does not read as one that only names its source.
export function scriptsOf(html: string): string[] {
  return html.match(/<script\b[^>]*>[^<]*/gi) ?? [];
}

// The words and the three characters app/scripts/check-copy.sh forbids, found
// as its grep finds them: anywhere in a line, whatever the case.
const CHEER = ["ai summary", "great job", "awesome", "oops", "all caught up", "inbox zero", "\u2728", "\u{1F389}", "\u{1F916}"];
// The attributes whose value is shown or read out.
const SHOWN_ATTRIBUTES = new Set(["aria-label", "title", "placeholder", "alt", "label"]);
const LETTER = /\p{L}/u;

// Whether an expression only wraps another: parentheses, `as`, `satisfies`, `!`.
function isWrapper(node: ts.Node): node is ts.ParenthesizedExpression | ts.AsExpression | ts.SatisfiesExpression | ts.NonNullExpression {
  return ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node);
}

// The string and template literals an expression may come to as it stands:
// the expression itself, either arm of a conditional, either side of `&&`,
// `||`, `??` and `+`, through any parentheses, and a literal that a member is
// read from or a method called on (`"Paste".trim()`). A string that is
// compared, or given to a function, is not one of them: it is not what is shown.
function literalsOf(node: ts.Expression): ts.Expression[] {
  if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) return [node];
  if (isWrapper(node) || ts.isCallExpression(node) || ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))
    return literalsOf(node.expression);
  if (ts.isConditionalExpression(node)) return [...literalsOf(node.whenTrue), ...literalsOf(node.whenFalse)];
  if (ts.isBinaryExpression(node)) {
    const operator = node.operatorToken.kind;
    if (operator === ts.SyntaxKind.AmpersandAmpersandToken || operator === ts.SyntaxKind.BarBarToken
      || operator === ts.SyntaxKind.QuestionQuestionToken || operator === ts.SyntaxKind.PlusToken)
      return [...literalsOf(node.left), ...literalsOf(node.right)];
  }
  return [];
}

// The operators that compare, and those that assign.
const COMPARISONS = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken, ts.SyntaxKind.LessThanToken, ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanEqualsToken]);
const ASSIGNMENTS = new Set([ts.SyntaxKind.EqualsToken, ts.SyntaxKind.PlusEqualsToken, ts.SyntaxKind.QuestionQuestionEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken, ts.SyntaxKind.AmpersandAmpersandEqualsToken]);

// Every string and template literal anywhere in an expression, a function's
// argument and a member of an array or an object among them, but one that is
// itself the operand of a comparison, through any parentheses: that one is
// asked about and not shown. A literal of a type is no literal of the code.
function literalsIn(node: ts.Node): ts.Node[] {
  const found: ts.Node[] = [];
  const visit = (inner: ts.Node, compared: boolean): void => {
    if (ts.isTypeNode(inner)) return;
    if ((ts.isStringLiteralLike(inner) || ts.isTemplateExpression(inner)) && !compared) found.push(inner);
    if (isWrapper(inner)) visit(inner.expression, compared);
    else if (ts.isBinaryExpression(inner) && COMPARISONS.has(inner.operatorToken.kind)) {
      visit(inner.left, true);
      visit(inner.right, true);
    } else inner.forEachChild((child) => visit(child, false));
  };
  visit(node, false);
  return found;
}

// The name of a member as it is written, `x.title` or `x["title"]`; null for any other expression.
function memberName(node: ts.Expression): string | null {
  if (isWrapper(node)) return memberName(node.expression);
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) return node.argumentExpression.text;
  return null;
}

// The literals a written-out object gives, when it is spread onto a tag, to a
// shown attribute (as that attribute's value would be read) or to `children`
// (as a child in braces would be). An object that is not written out there is
// not read: onto an element it is the spread rule's finding (scanCode).
function literalsOfASpread(spread: ts.Expression): ts.Node[] {
  if (isWrapper(spread)) return literalsOfASpread(spread.expression);
  if (!ts.isObjectLiteralExpression(spread)) return [];
  return spread.properties.flatMap((member) => {
    if (ts.isSpreadAssignment(member)) return literalsOfASpread(member.expression);
    if (!ts.isPropertyAssignment(member) || !(ts.isIdentifier(member.name) || ts.isStringLiteralLike(member.name))) return [];
    if (member.name.text === "children") return literalsOf(member.initializer);
    return SHOWN_ATTRIBUTES.has(member.name.text) ? literalsIn(member.initializer) : [];
  });
}

// The places where a .tsx file shows words of its own, each as an index into
// the text: a text run among an element's children that holds a letter, at
// that letter; a string literal in braces as a child, also behind a condition
// (literalsOf); for a shown attribute, a bare string as its value and every
// literal anywhere in a value in braces but the operand of a comparison
// (literalsIn); a literal assigned to a member that is named as a shown
// attribute is (`el.title = "..."`); and a literal that a written-out object
// spread onto a tag gives a shown attribute or `children`.
//
// Not seen: the DOM's own name for a shown attribute where it differs from the
// attribute's (`ariaLabel`), a variable of such a name, `children` written as
// an attribute, and a literal in an array or given to a function as a child.
function shownLiterals(file: string, text: string): number[] {
  const source = parse(file, text);
  const places: number[] = [];
  const add = (literals: readonly ts.Node[]): void => {
    for (const literal of literals) places.push(literal.getStart(source));
  };
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node)) {
      const letter = node.text.search(LETTER);
      if (letter !== -1) places.push(node.getFullStart() + letter);
    } else if (ts.isJsxExpression(node) && node.expression !== undefined && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) {
      add(literalsOf(node.expression));
    } else if (ts.isJsxAttribute(node) && SHOWN_ATTRIBUTES.has(node.name.getText(source)) && node.initializer !== undefined) {
      const value = node.initializer;
      if (ts.isStringLiteral(value)) add([value]);
      else if (ts.isJsxExpression(value) && value.expression !== undefined) add(literalsIn(value.expression));
    } else if (ts.isJsxSpreadAttribute(node)) {
      add(literalsOfASpread(node.expression));
    } else if (ts.isBinaryExpression(node) && ASSIGNMENTS.has(node.operatorToken.kind) && SHOWN_ATTRIBUTES.has(memberName(node.left) ?? "")) {
      add(literalsOf(node.right));
    }
    node.forEachChild(visit);
  };
  visit(source);
  return places;
}

// At most one finding of each rule for a line. `cheer` holds in every file;
// `literal` holds in a .tsx file under src/ui, where every line John reads is
// a member of core/lines.ts, and a line that says `copy-ok:` and why is let be.
export function scanCopy(file: string, text: string): Finding[] {
  const ui = file.startsWith("src/ui/") && file.endsWith(".tsx");
  const lines = text.split("\n");
  const literal = new Set(ui ? shownLiterals(file, text).map((place) => lineAt(text, place)) : []);
  const findings: Finding[] = [];
  lines.forEach((content, index) => {
    const lower = content.toLowerCase();
    if (CHEER.some((word) => lower.includes(word))) findings.push({ file, line: index + 1, rule: "cheer" });
    if (literal.has(index + 1) && !content.includes("copy-ok:")) findings.push({ file, line: index + 1, rule: "literal" });
  });
  return findings;
}
