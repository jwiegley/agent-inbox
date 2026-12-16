// P1, P3, 6.1, 7.1, 7.3, 7.6 item 5, E28 and the ASCII rule, read from the sources:
// each scan of scan.ts is tried on planted text first, then run on the project.
// The look's two scans of the sources (style written from script, and an
// import that leaves src) are tried on planted text in look.test.ts and run
// on the project here, with the rest. So are the chat's two: who names the
// message a send carries and who takes it at the tap, and who moves the
// chat's list. And so are the fleet's three: no store, no status word and no
// reason's code of the client's own, and no parser before pane text. The
// fleet's fourth, no wire field of a session's read in a component, is tried
// on planted text in ui.test.ts, beside its own run over the fleet's
// components, and is run on the project here with the rest. And W5's: the
// worker's files and what they may ask for, who may ask for the push
// payload's check, the one door a signed request passes, and no parser
// before a diff.
import { describe, expect, it } from "vitest";
import { listFiles, nodePath, readBytes, readText, run, webRoot } from "../support/node";
import { scanAscii, scanChatScroll, scanCore, scanDetailWire, scanDigestRead, scanHref, scanJsxHref, scanKind, scanOneDoor, scanOutsideImport, scanPaneParser,
  scanPushCheck, scanServedWords, scanShownCast, scanSideStore, scanSinks, scanStyleWrite, scanTap, scanTextOnly, scanTitleAndHistory, scanWorker } from "./scan";
import type { Finding } from "./scan";

// Every file under src, named from web/ as the scans expect.
const sources = listFiles("src").map((f) => "src/" + f);

describe("the scans, on planted text", () => {
  it("each sink of P1 is found on its line, and clean text has none", () => {
    const planted = ["a.innerHTML = b", "x.outerHTML", "el.insertAdjacentHTML('beforeend', s)", "<p dangerouslySetInnerHTML={x} />",
      "document.write(s)", "new DOMParser()", "r.createContextualFragment(s)", "f.srcdoc = s", "eval(s)", "new Function(s)",
      'setTimeout("x", 1)', "setInterval(`x`, 1)", 'await import("./x")', "localStorage.a = 1", "sessionStorage.getItem(k)", "document.cookie"];
    planted.forEach((line) => expect(scanSinks("src/x.ts", "ok()\n" + line + "\n"), line).toEqual([expect.objectContaining({ line: 2 })]));
    expect(scanSinks("src/ui/x.tsx", '<p style="color:red" />')).toHaveLength(1);
    expect(scanSinks("src/x.ts", 'import { a } from "./a";\nsetTimeout(() => f(), 1);\nconst important = 1;\n')).toEqual([]);
    for (const line of ['import { readFileSync } from "node:fs";', "const home = process.env.HOME;", "Buffer.from(x)"])
      expect(scanSinks("src/ui/x.tsx", line), line).toEqual([expect.objectContaining({ rule: "node" })]);
    expect(scanSinks("src/x.ts", "const processed = 1; // the process of pairing")).toEqual([]);
  });

  it("a sink's rule is its token, each timer has its three, and style= is held in a .tsx file only", () => {
    expect(scanSinks("src/x.ts", "a.innerHTML = b")).toEqual([{ file: "src/x.ts", line: 1, rule: "innerHTML" }]);
    expect(scanSinks("src/x.ts", 'await import("./x")')).toEqual([{ file: "src/x.ts", line: 1, rule: "import(" }]);
    for (const timer of ["setTimeout", "setInterval"])
      for (const quote of ['"', "'", "`"])
        expect(scanSinks("src/x.ts", timer + "(" + quote + "x" + quote + ", 1)")).toEqual([{ file: "src/x.ts", line: 1, rule: timer + "(" + quote }]);
    expect(scanSinks("src/ui/x.tsx", '<p style="color:red" />')).toEqual([{ file: "src/ui/x.tsx", line: 1, rule: "style=" }]);
    expect(scanSinks("src/styles/base.css", 'a[style="x"] { color: red; }')).toEqual([]);
    expect(scanSinks("src/x.ts", "const view = new ArrayBuffer(8); retrieval(x); reimport(y); subprocess.run();")).toEqual([]);
    expect(scanSinks("src/x.ts", "ok();\n// never innerHTML\n")).toEqual([{ file: "src/x.ts", line: 2, rule: "innerHTML" }]);
    expect(scanSinks("src/x.ts", 'export { x } from "node:path";')).toEqual([expect.objectContaining({ rule: "node" })]);
  });

  it("core may import only its own files and names nothing of the DOM", () => {
    expect(scanCore("src/core/a.ts", 'import { h } from "preact";')).toEqual([expect.objectContaining({ rule: "bare-import" })]);
    expect(scanCore("src/core/a.ts", 'export { x } from "@preact/signals";')).toHaveLength(1);
    expect(scanCore("src/core/a.ts", "const t = document.title;")).toEqual([expect.objectContaining({ rule: "dom" })]);
    expect(scanCore("src/core/a.ts", "window.addEventListener('x', f)")).toHaveLength(1);
    expect(scanCore("src/core/a.ts", 'import { x } from "../wire/item";\n// the document of C5.1\nconst documentTitle = 1;')).toEqual([]);
  });

  it("core's scan reads code only: no comment, no string, no regular expression, and a template's own code", () => {
    const core = "src/core/a.ts";
    expect(scanCore(core, 'import {\n  a,\n  b,\n} from "preact/hooks";\n')).toEqual([{ file: core, line: 4, rule: "bare-import" }]);
    expect(scanCore(core, 'import "preact/debug";')).toEqual([{ file: core, line: 1, rule: "bare-import" }]);
    expect(scanCore(core, 'import type { Item } from "./wire/item";\nexport * from "../lines";\n')).toEqual([]);
    expect(scanCore(core, 'export const hint = \'Copied from "hera"\';\nconst n = Array.from("abc");\n')).toEqual([]);
    expect(scanCore(core, '/* import { h } from "preact";\n   window.close() */\nconst a = "the window", b = \'a document\';\n')).toEqual([]);
    expect(scanCore(core, "const quote = /[\"'`]/g, slash = /https?:\\/\\//;\nconst t = window.name;\n")).toEqual([{ file: core, line: 2, rule: "dom" }]);
    expect(scanCore(core, "const half = total / 2; // a window\nconst w = total / window.innerWidth;\n")).toEqual([{ file: core, line: 2, rule: "dom" }]);
    expect(scanCore(core, "const s = `the document ${document.title} of the window`;\n")).toEqual([{ file: core, line: 1, rule: "dom" }]);
    expect(scanCore(core, "const s = `a ${ok ? `window ${n}` : \"document\"} b`;\nconst after = window;\n")).toEqual([{ file: core, line: 2, rule: "dom" }]);
    expect(scanCore("src/ui/a.tsx", 'import { h } from "preact";\nconst t = document.title;\n')).toEqual([]);
  });

  it("an href is assigned in one file, and the served digest is read in one", () => {
    expect(scanHref("src/ui/a.tsx", "a.href = u")).toHaveLength(1);
    expect(scanHref("src/ui/a.tsx", 'a["href"]=u')).toHaveLength(1);
    expect(scanHref("src/core/markdown/links.ts", "a.href = u")).toEqual([]);
    expect(scanHref("src/ui/a.tsx", "<a href={path}>")).toEqual([]);
    expect(scanDigestRead("src/core/item/answerFlow.ts", "send(item.display_digest)")).toHaveLength(1);
    expect(scanDigestRead("src/core/x.ts", 'item["display_digest"]')).toHaveLength(1);
    expect(scanDigestRead("src/core/digest.ts", "item.display_digest")).toEqual([]);
    expect(scanDigestRead("src/core/wire/item.ts", 'display_digest: hex64(raw, "display_digest", path)')).toEqual([]);
  });

  it("an href compared is not an href assigned, and each finding names its file, line and rule", () => {
    expect(scanHref("src/ui/a.tsx", "ok();\na . href=u")).toEqual([{ file: "src/ui/a.tsx", line: 2, rule: "href" }]);
    expect(scanHref("src/ui/a.tsx", "if (a.href === u || a.href == v) ok();")).toEqual([]);
    expect(scanDigestRead("src/core/x.ts", "ok();\nsend(item?.display_digest)")).toEqual([{ file: "src/core/x.ts", line: 2, rule: "digest-read" }]);
  });

  // P4 of the closing wave: the sinks the design's list did not name, the two
  // attributes by the ways a scan of `x=` does not see, and the storage and
  // Node rules by word. (`cssText` is the look's rule now, with the other ways
  // to a sheet from script: scanStyleWrite's `style-element`, in look.test.ts.)
  it("theSinksOfTheClosingWaveAreFound", () => {
    const file = "src/ui/x.ts";
    const cases: [string, string][] = [
      ["el.setHTMLUnsafe(s)", "setHTMLUnsafe"], ["shadow.setHTMLUnsafe(s)", "setHTMLUnsafe"], ["Document.parseHTMLUnsafe(s)", "parseHTMLUnsafe"],
      ['document.execCommand("insertHTML", false, s)', "execCommand"],
      ['el.setAttribute("style", s)', "setAttribute"], ["el.setAttribute('onclick', s)", "setAttribute"], ['el.setAttribute( "onLoad" , s)', "setAttribute"],
      ["el.setAttribute(`STYLE`, s)", "setAttribute"], ['el?.setAttribute("onpointerdown", s)', "setAttribute"], ['el.setAttribute("srcdoc", s)', "srcdoc"],
      ["el.style = s", ".style="], ['el["style"] = s', ".style="], ["el.style += s", ".style="], ["el . style=s", ".style="],
      ['document["cookie"] = s', "cookie"], ["const jar = d.cookie;", "cookie"], ["cookieStore.set(name, value)", "cookie"],
      ["w.localStorage.setItem(k, v)", "localStorage"], ['w["sessionStorage"].getItem(k)', "sessionStorage"],
      ["const env = globalThis.process?.env;", "node"], ['const p = globalThis["process"];', "node"], ["const { env } = process;", "node"],
      ["const { Buffer } = globalThis;", "node"], ["setImmediate(f);", "node"], ["clearImmediate(t);", "node"], ["const here = __dirname;", "node"],
      ["const self = __filename;", "node"],
    ];
    for (const [line, rule] of cases) expect(scanSinks(file, "ok();\n" + line + "\n"), line).toEqual([{ file, line: 2, rule }]);
    for (const line of ['el.setAttribute("data-theme", theme);', 'el.setAttribute("aria-label", line);', "const s = el.getAttribute('style');",
      "if (el.style === s || el.style == t) ok();", "const styles = 1, restyle = 2;", 'root.style.setProperty("--vvh", px);',
      "const processed = 1, subprocess = 2; // setImmediate and the process of Node", "const s = 'the process';"])
      expect(scanSinks(file, line), line).toEqual([]);
  });

  // PR1 of the residual round: the parsed rules read a .ts or .tsx file and
  // no other, and the build bundles more kinds than those. So the kind of a
  // file under src is a rule of its own, and the two words of Node that the
  // base found in every file are found in every file again.
  it("aFileOfAnotherKindUnderSrcIsAFinding", () => {
    for (const file of ["src/ui/x.js", "src/ui/x.jsx", "src/ui/x.mjs", "src/core/x.cjs", "src/x.mts", "src/x.cts", "src/ui/x.json", "src/ui/x.svg",
      "src/ui/x.html", "src/styles/x.scss", "src/ui/x.TS", "src/ui/x.ts.bak", "src/ui/x.tsx~", "src/ui/ts", "src/x"])
      expect(scanKind(file), file).toEqual([{ file, line: 1, rule: "kind" }]);
    for (const file of ["src/main.tsx", "src/core/lines.ts", "src/core/wire/item.d.ts", "src/styles/base.css"]) expect(scanKind(file), file).toEqual([]);
  });

  it("theTwoWordsOfNodeAreFoundInEveryFileUnderSrc", () => {
    for (const file of ["src/ui/x.js", "src/ui/x.jsx", "src/ui/x.mjs", "src/x.mts", "src/x.cts", "src/styles/x.css", "src/ui/x.ts", "src/ui/x.tsx"]) {
      for (const line of ["const home = process.env.HOME;", "Buffer.from(x)", "const b = new Buffer(8);", "globalThis.process.exit(1);"])
        expect(scanSinks(file, "ok();\n" + line + "\n"), file + ": " + line).toEqual([{ file, line: 2, rule: "node" }]);
      expect(scanSinks(file, "const view = new ArrayBuffer(8); subprocess.run(); const processed = 1;"), file).toEqual([]);
    }
    // By word, as at the wave's base: a comment that names either is a finding too, and each word is one.
    expect(scanSinks("src/x.ts", "ok();\n// the Buffer of Node\n")).toEqual([{ file: "src/x.ts", line: 2, rule: "node" }]);
    expect(scanSinks("src/x.ts", "ok();\nprocess.stdout.write(Buffer.from(x));\n"))
      .toEqual([{ file: "src/x.ts", line: 2, rule: "node" }, { file: "src/x.ts", line: 2, rule: "node" }]);
  });

  it("anHrefOrAStyleThroughASpreadOntoAnElementIsFound", () => {
    const ui = "src/ui/x.tsx";
    const found = [{ file: ui, line: 2, rule: "spread" }];
    for (const line of ["<a {...props}>{L.open}</a>", "<a {...{ href: u }} />", "<p {...{ style: s }} />", '<a {...{ "href": u }} />', "<a {...{ href }} />",
      "<p {...{ ...rest }} />", "<p {...{ [name]: value }} />", "<a {...(ok ? one : other)} />", "<my-link {...props} />", "<p class={L.row} {...rest} />",
      "<a {...{ get href() { return u; } }} />", "<svg:a {...props} />"])
      expect(scanSinks(ui, "ok();\n" + line + "\n"), line).toEqual(found);
    for (const line of ["<Row {...props} />", "<L.Row {...props} />", '<p {...{ class: "row", id: FIELD_ID }} />', "const next = { ...now, ...part };",
      "<p>{rows.map((row) => <Row {...row} />)}</p>"])
      expect(scanSinks(ui, line), line).toEqual([]);
    expect(scanSinks("src/ui/x.ts", "const view = <T,>(x: T) => ({ ...x });")).toEqual([]);
    // The style prop itself, however it is spaced: the token `style=` sees the plain spelling alone.
    for (const line of ['<p style="color:red" />', "<p style = {s} />", "<p style\n  ={s} />", "<Row style={{ color }} />"])
      expect(scanSinks(ui, line), line).toEqual([{ file: ui, line: 1, rule: "style=" }]);
    expect(scanSinks(ui, "const style = pick(styles);\n<p class={style} />")).toEqual([]);
  });

  it("setAttributeWithAnHrefIsAnHrefAssigned", () => {
    const ui = "src/ui/a.tsx";
    for (const line of ['a.setAttribute("href", u)', "a.setAttribute('href', u)", "a.setAttribute(`href`, u)", 'a.setAttribute( "HREF" , u)', 'a?.setAttribute("href", u)'])
      expect(scanHref(ui, "ok();\n" + line + "\n"), line).toEqual([{ file: ui, line: 2, rule: "href" }]);
    expect(scanHref("src/core/markdown/links.ts", 'a.setAttribute("href", u)')).toEqual([]);
    for (const line of ['a.getAttribute("href")', 'a.setAttribute("hreflang", l)', 'a.setAttribute("data-href", u)']) expect(scanHref(ui, line), line).toEqual([]);
  });

  // P9: the title is the client's own words and a count, and an entry of the
  // history holds a route's path and a cleaned state, each written in one place.
  it("theTitleIsAssignedInOneModuleAndTheHistoryWrittenInOne", () => {
    const ui = "src/ui/a.tsx";
    for (const line of ["document.title = s;", "document . title=s;", 'document["title"] = s;', "document.title += s;", "document.title ??= s;",
      "window.document.title = item.ask;"])
      expect(scanTitleAndHistory(ui, "ok();\n" + line + "\n"), line).toEqual([{ file: ui, line: 2, rule: "title" }]);
    expect(scanTitleAndHistory("src/ui/App.tsx", "document.title = title;")).toEqual([]);
    for (const line of ['history.pushState({ ask }, "", "/stream?q=" + ask);', 'history.replaceState(state, "", path);', "window.history.pushState(s, t, u);",
      'history["pushState"](s, t, u);', "h?.replaceState(s, t, u);", "const push = history . pushState;"])
      expect(scanTitleAndHistory(ui, "ok();\n" + line + "\n"), line).toEqual([{ file: ui, line: 2, rule: "history" }]);
    expect(scanTitleAndHistory("src/core/app/routes.ts", 'history.pushState(cleanHistoryState(null), "", routePath(route));')).toEqual([]);
    for (const line of ["if (document.title === s) ok();", "const t = document.title;", "copy.asker.title = null;", "history.back();",
      "const kept = cleanHistoryState(history.state);", "client.send(pushState());", "export function pushState(): Endpoint<PushState> {}"])
      expect(scanTitleAndHistory(ui, line), line).toEqual([]);
  });

  // The one-read rule (7.6 item 5; P3 of the closing wave): the name is found in
  // any form, and the three files that may hold it hold it no oftener than they
  // do. The third never reads the served value: it gives the page's own digest
  // the wire's key in a request body (W2's pre-flight ruling 1).
  it("theServedDigestsNameIsFoundInEveryFormOutsideItsThreeFiles", () => {
    const flow = "src/core/item/answerFlow.ts";
    const found = [{ file: flow, line: 2, rule: "digest-read" }];
    for (const line of ["const { display_digest } = item;", "const { display_digest: served } = item;", "const { id, display_digest = none } = item;",
      'const KEY = "display_digest"; send(item[KEY]);', "const KEY = 'display_digest';", "const KEY = `display_digest`;",
      "send({ id, display_digest: served });", "send(item?.display_digest);", "send(item . display_digest);", 'send(item["display_digest"]);',
      "function pick(item: Pick<Item, \"display_digest\">) {}", "// the display_digest goes back as it came", "type Body = { display_digest: string };"])
      expect(scanDigestRead(flow, "ok();\n" + line + "\n"), line).toEqual(found);
    expect(scanDigestRead(flow, "ok();\nconst pick = ({ display_digest }: Item): string => display_digest;\n")).toEqual([...found, ...found]);
    expect(scanDigestRead("src/ui/item/Row.tsx", "ok();\n<p>{item.display_digest}</p>\n")).toEqual([{ file: "src/ui/item/Row.tsx", line: 2, rule: "digest-read" }]);
    for (const line of ["const displayDigest = await digestOfItem(item);", "const display_digests = 1;", "const my_display_digest = 1;", "send({ digest });"])
      expect(scanDigestRead(flow, line), line).toEqual([]);
    // digest.ts holds the name once, in its one comparison; the decoder thrice, in the type and in the line that reads the key.
    const digest = "src/core/digest.ts", decoder = "src/core/wire/item.ts";
    expect(scanDigestRead(digest, "return computed !== item.display_digest;\n")).toEqual([]);
    expect(scanDigestRead(digest, "return computed !== item.display_digest;\nsend(item.display_digest);\nconst { display_digest } = item;\n"))
      .toEqual([{ file: digest, line: 2, rule: "digest-read" }, { file: digest, line: 3, rule: "digest-read" }]);
    const decoded = 'interface Item {\n  display_digest: string;\n}\nconst item = { display_digest: str(raw, "display_digest", path) };\n';
    expect(scanDigestRead(decoder, decoded)).toEqual([]);
    expect(scanDigestRead(decoder, decoded + "ok();\nsend(item.display_digest);\n")).toEqual([{ file: decoder, line: 6, rule: "digest-read" }]);
    // endpoints.ts holds it seven times: in the three bodies' types, in the three functions that build them, and in Drop's body.
    const calls = "src/core/net/endpoints.ts";
    const bodies = ["Answer", "Reply", "HeldChat"].map((name) => "interface " + name + "Body { display_digest: string }\n"
      + "function body(digest: string): " + name + "Body { return { display_digest: digest }; }\n").join("")
      + "const dropped = { confirmed: true, display_digest: digest };\n";
    expect(scanDigestRead(calls, bodies)).toEqual([]);
    expect(scanDigestRead(calls, bodies + "send(item.display_digest);\n")).toEqual([{ file: calls, line: 8, rule: "digest-read" }]);
    // And the file as it stands holds it exactly so often, none of them a member read off an item or a body.
    const standing = readText(calls);
    expect(standing.match(/(?<![\w$])display_digest(?![\w$])/g)).toHaveLength(7);
    expect(standing).not.toMatch(/[.[]\s*["'`]?display_digest/);
  });

  // P8 (W5's row N6; its Review Focus 1): the worker is its one entry and the
  // files under src/sw/. They ask for each other and for the push payload's
  // type and check, and for no other module; and none of them reaches the
  // key's database, signs, takes a page it did not load, loads a script, or
  // names the API's prefix, but the one file whose rule leaves every such
  // request alone. The words are found wherever they stand, a comment
  // included; the scan is of the worker's files and of no other.
  it("theWorkerImportsOnlyItsOwnFilesAndThePushCheck", () => {
    expect(scanWorker("src/sw.ts", 'import { respond } from "./sw/handlers";\nimport { checkPush } from "./core/pushPayload";')).toEqual([]);
    expect(scanWorker("src/sw/push.ts", 'import { checkPush } from "../core/pushPayload";\nimport { cacheName } from "./rules";')).toEqual([]);
    for (const bad of ['import { sign } from "./core/crypto/sign";', 'import "./core/push";', 'import { x } from "./core/lines";', 'import { h } from "preact";'])
      expect(scanWorker("src/sw.ts", bad), bad).toEqual([expect.objectContaining({ rule: "worker-import" })]);
    expect(scanWorker("src/sw/handlers.ts", 'import { x } from "../core/net/client";')).toHaveLength(1);
    for (const bad of ['indexedDB.open("inbox")', "crypto.subtle.sign(a, k, b)", "self.clients.claim()", "importScripts('x.js')", 'fetch("/v1/sync")'])
      expect(scanWorker("src/sw/handlers.ts", bad), bad).toEqual([expect.objectContaining({ rule: "worker-reach" })]);
    expect(scanWorker("src/sw/rules.ts", 'if (path.startsWith("/v1/")) return PASS;')).toEqual([]);

    // Each file's own spellings are the only ones: the entry's are no file's under src/sw/, and the other way about.
    const entry = "src/sw.ts", handlers = "src/sw/handlers.ts";
    for (const line of ['import { cacheName } from "./rules";', 'import { checkPush } from "../core/pushPayload";', 'import { respond } from "./sw/handlers.ts";',
      'import { respond } from "./sw/deep/handlers";', 'import { respond } from "./sw/";', 'import { respond } from "./sw/../core/net/client";',
      'import { checkPush } from "./core/pushPayload/check";', 'import { checkPush } from "./core/push";'])
      expect(scanWorker(entry, "ok();\n" + line + "\n"), line).toEqual([{ file: entry, line: 2, rule: "worker-import" }]);
    for (const line of ['import { respond } from "./sw/handlers";', 'import { checkPush } from "./core/pushPayload";', 'import { x } from "./rules.ts";',
      'import { x } from "./deep/rules";', 'import { x } from "../sw";', 'import { x } from "./";', 'import { x } from "./../core/lines";',
      'import { checkPush } from "../core/push";', 'import { render } from "preact";'])
      expect(scanWorker(handlers, "ok();\n" + line + "\n"), line).toEqual([{ file: handlers, line: 2, rule: "worker-import" }]);
    // Every way to ask for a module, as the import scan reads them.
    for (const line of ['export { x } from "./core/digest";', 'export * from "./core/lines";', 'import type { Item } from "./core/wire/item";',
      'const digest = await import("./core/digest");', 'import digest = require("./core/digest");', 'let item: import("./core/wire/item").Item;'])
      expect(scanWorker(entry, "ok();\n" + line + "\n"), line).toEqual([{ file: entry, line: 2, rule: "worker-import" }]);
    for (const line of ['import type { PushPayload } from "./core/pushPayload";', 'export { checkPush } from "./core/pushPayload";', 'export * from "./sw/rules";',
      "export {};", 'const BUNDLE = "__INBOX_BUNDLE_ID__";', 'self.addEventListener("install", (event) => event.waitUntil(caches.open("inbox-" + BUNDLE)));',
      "const indexedDBs = 1, subtlety = 2, claims = 3, reclaim = 4; // the version v1 of /v10/, and what it IDBDatabases"])
      expect(scanWorker(entry, line), line).toEqual([]);
    // Each word wherever it stands, a comment and a string included, and the prefix in every file but the one.
    for (const file of [entry, handlers, "src/sw/rules.ts", "src/sw/push.ts"]) {
      for (const line of ["// never indexedDB", "let db: IDBDatabase;", 'const how = "importScripts";', "self.crypto.subtle;", "// no claim of the clients"])
        expect(scanWorker(file, "ok();\n" + line + "\n"), file + ": " + line).toEqual([{ file, line: 2, rule: "worker-reach" }]);
      expect(scanWorker(file, "ok();\n// no call under /v1/\n"), file).toEqual(file === "src/sw/rules.ts" ? [] : [{ file, line: 2, rule: "worker-reach" }]);
    }
    expect(scanWorker(entry, "ok();\n// never indexedDB, and no call under /v1/\n"))
      .toEqual([{ file: entry, line: 2, rule: "worker-reach" }, { file: entry, line: 2, rule: "worker-reach" }]);
    // The page's own files may do all of it: the rule is the worker's.
    for (const file of ["src/main.tsx", "src/swipe.ts", "src/sweep/rules.ts", "src/core/sw/rules.ts", "src/ui/sw.ts"])
      expect(scanWorker(file, 'import { openDb } from "./core/store/db";\nindexedDB.open("inbox");\nfetch("/v1/sync");\nself.clients.claim();\n'), file).toEqual([]);
  });

  // 10.2 and P8 (W5's Task 20): the push payload's check is the worker's
  // alone. The build has the page's script and the worker's, which loads no
  // other, so a module both asked for would be a third file the worker could
  // not load: no file under src but the worker's entry and the files under
  // src/sw/ asks for a module whose specifier ends `pushPayload`, by any way
  // of asking and for its types alone too; and the check's own file asks for
  // no module at all, since what it took would be the worker's as well.
  // (Proved on the project by a planted src/ui/planted.ts holding
  // `import type { PushPayload } from "../core/pushPayload";`, and by an
  // import of "./wire/ids" planted in src/core/pushPayload.ts, each of which
  // failed `the sources are clean` under the rule `push-check` and was taken
  // out again.)
  it("onlyTheWorkerImportsThePushPayloadsCheck", () => {
    const found = (file: string): Finding[] => [{ file, line: 2, rule: "push-check" }];
    // By every way a module is asked for, however the path to it is spelt, in a file of the page and in one of core.
    for (const file of ["src/main.tsx", "src/ports.ts", "src/core/push.ts", "src/core/app/routes.ts", "src/ui/App.tsx", "src/core/sw/rules.ts", "src/swipe.ts"])
      for (const line of ['import { checkPush } from "./core/pushPayload";', 'import type { PushPayload } from "../pushPayload";', 'export { isOpenPath } from "./pushPayload";',
        'export * from "../../core/pushPayload";', 'import * as P from "./core/pushPayload.ts";', 'import "./core/pushPayload.js";', 'const m = await import("./core/pushPayload");',
        'type P = import("../core/pushPayload").PushPayload;', 'const m = require("./core/pushPayload");', 'import { checkPush } from "pushPayload";'])
        expect(scanPushCheck(file, "ok();\n" + line + "\n"), file + ": " + line).toEqual(found(file));
    // The worker's own files ask for it as scanWorker lets them.
    expect(scanPushCheck("src/sw.ts", 'ok();\nimport type { PushPayload } from "./core/pushPayload";\n')).toEqual([]);
    expect(scanPushCheck("src/sw/push.ts", 'ok();\nimport { checkPush, isOpenPath } from "../core/pushPayload";\n')).toEqual([]);
    // Another module, a longer name, the subscription's state, a comment and a string are none.
    for (const line of ['import { PushModel } from "./core/push";', 'import { x } from "./core/pushPayloads";', 'import { x } from "./core/myPushPayload";', 'import { x } from "./pushPayload/check";',
      'import { x } from "./core/xpushPayload";', '// import { checkPush } from "./core/pushPayload";', 'const name = "./core/pushPayload";', "const pushPayload = 1;"])
      expect(scanPushCheck("src/main.tsx", "ok();\n" + line + "\n"), line).toEqual([]);
    // The check's own file asks for nothing: any module there is a finding, its types alone too.
    const check = "src/core/pushPayload.ts";
    for (const line of ['import { isTag } from "./wire/ids";', 'import type { Route } from "./app/routes";', 'export * from "./push";', 'type T = import("./wire/json").JsonValue;',
      'import { h } from "preact";'])
      expect(scanPushCheck(check, "ok();\n" + line + "\n"), line).toEqual(found(check));
    expect(scanPushCheck(check, "export const PUSH_MAX_CHARS = 4_096;\n// it asks for no other module\nexport function checkPush(): null { return null; }\n")).toEqual([]);
    // Files of a kind the rule does not read, and files outside src, are none of its.
    for (const file of ["src/styles/base.css", "test/core/pushPayload.test.ts", "test/sw/push.test.ts", "e2e/push.spec.ts"])
      expect(scanPushCheck(file, 'import { checkPush } from "../../src/core/pushPayload";'), file).toEqual([]);
  });

  // P3 (W5's row N6): an address is set in three files, the link rule's, the
  // one that hands John the time log as a file, an address of the page's own
  // making, and the one that draws the count on the tab's icon (J228), whose
  // address is the page's own canvas or its own icon; and nowhere else, as a
  // member or by setAttribute.
  it("anAddressIsSetInThreeFilesAndNowhereElse", () => {
    expect(scanHref("src/ui/tabIcon.ts", 'link?.setAttribute("href", address);')).toEqual([]);
    for (const file of ["src/ui/tabIcon.tsx", "src/ui/tabIcons.ts", "src/tabIcon.ts", "src/ui/stream/tabIcon.ts", "src/ports.ts", "src/ui/App.tsx"])
      expect(scanHref(file, 'ok();\nlink.setAttribute("href", address)\n'), file).toEqual([{ file, line: 2, rule: "href" }]);
    expect(scanHref("src/ui/settings/saveFile.ts", 'a.setAttribute("href", url)')).toEqual([]);
    expect(scanHref("src/ui/settings/SettingsScreen.tsx", "a.setAttribute('href', url)")).toHaveLength(1);
    expect(scanHref("src/ui/health/ReviewScreen.tsx", "a.href = u")).toHaveLength(1);
    expect(scanHref("src/ui/settings/saveFile.ts", "a.href = url;\na[`href`] = url;")).toEqual([]);
    expect(scanHref("src/core/markdown/links.ts", 'a.setAttribute("href", url);\na.href = url;')).toEqual([]);
    for (const file of ["src/ui/settings/saveFile.tsx", "src/ui/settings/saveFiles.ts", "src/ui/saveFile.ts", "src/core/settings/saveFile.ts"])
      expect(scanHref(file, "ok();\na.setAttribute(`href`, url)\n"), file).toEqual([{ file, line: 2, rule: "href" }]);
  });

  // W5's Review Focus 3: one door for a signed request. Only the client signs
  // and only it calls fetch for the page, so that the journal's write, which
  // stands in that door, comes before every signature.
  it("onlyTheClientSignsAndOnlyItFetches", () => {
    expect(scanOneDoor("src/core/item/answerFlow.ts", 'import { sign } from "../crypto/sign";')).toEqual([expect.objectContaining({ rule: "signs-elsewhere" })]);
    expect(scanOneDoor("src/core/push.ts", "await crypto.subtle.sign(alg, key, base)")).toHaveLength(1);
    expect(scanOneDoor("src/ui/history/HistoryScreen.tsx", 'const r = await fetch("/v1/history")')).toEqual([expect.objectContaining({ rule: "fetch-elsewhere" })]);
    expect(scanOneDoor("src/core/net/client.ts", 'import { sign } from "../crypto/sign";\nconst r = await deps.fetch(url, init);')).toEqual([]);
    expect(scanOneDoor("src/main.tsx", "const env = { fetch: window.fetch.bind(window) };\n// the page's fetch(url) goes through the client")).toEqual([]);
    expect(scanOneDoor("src/core/crypto/key.ts", 'import { verify, signatureBase } from "./sign";')).toEqual([]);

    const flow = "src/core/item/answerFlow.ts", found = (file: string, rule: string): Finding[] => [{ file, line: 2, rule }];
    // The signature itself, however it is spaced or reached, in every file but the one that makes it.
    for (const line of ["await crypto.subtle.sign(alg, key, base);", "await crypto . subtle . sign (alg, key, base);", "await subtle.sign(alg, key, base);",
      'await crypto.subtle["sign"](alg, key, base);', "await crypto.subtle!.sign(alg, key, base);", "await crypto.subtle?.sign(alg, key, base);",
      "const made = (globalThis.crypto.subtle).sign(alg, key, base);"])
      expect(scanOneDoor(flow, "ok();\n" + line + "\n"), line).toEqual(found(flow, "signs-elsewhere"));
    expect(scanOneDoor("src/core/crypto/sign.ts", "const signature = new Uint8Array(await crypto.subtle.sign(ECDSA_SHA256, request.key, base));")).toEqual([]);
    // The function that signs a request, by any import or export that names it or carries the whole module.
    for (const line of ['import { newNonce, sign } from "../crypto/sign";', 'import { sign as make } from "../crypto/sign";', 'import * as signing from "../crypto/sign";',
      'import type { sign } from "./sign";', 'export { sign } from "../crypto/sign";', 'export * from "../crypto/sign";', 'import { sign } from "sign";'])
      expect(scanOneDoor(flow, "ok();\n" + line + "\n"), line).toEqual(found(flow, "signs-elsewhere"));
    for (const line of ['import { newNonce, contentDigest } from "../crypto/sign";', 'import { sign } from "../crypto/signature";', 'import { sign } from "./design";',
      'import type { SignedHeaders } from "../crypto/sign";', "const sign = 1; subtle.signal(); design.sign(x); // subtle.sign( and fetch( in a comment",
      'const said = "crypto.subtle.sign(a, k, b) and fetch(url)";', "crypto.subtle.verify(alg, key, signature, base);"])
      expect(scanOneDoor(flow, line), line).toEqual([]);
    // A call of the bare name, however it is spaced or wrapped; a member of that name, and the name where nothing is called, are none.
    for (const line of ["await fetch(url);", "await fetch (url, init);", "const answer = (fetch)(url);", "await fetch!(url);", "void fetch?.(url);",
      "const ask = (input: string) => fetch(input);"])
      expect(scanOneDoor("src/core/app/inboxApp.ts", "ok();\n" + line + "\n"), line).toEqual(found("src/core/app/inboxApp.ts", "fetch-elsewhere"));
    for (const line of ["await deps.fetch(url);", "await this.#fetch(url);", "await window.fetch(url);", "const { fetch: ask } = env; await ask(url);",
      "const env = { fetch };", "prefetch(url); fetched(url); fetch$(url); _fetch(url);", "class A { fetch(url: string): void {} }"])
      expect(scanOneDoor("src/core/app/inboxApp.ts", line), line).toEqual([]);
    expect(scanOneDoor("src/core/net/client.ts", "const fetch = deps.fetch;\nawait fetch(url, init);\n")).toEqual([]);
    // The worker's files are not the page: their own rule holds them, and a worker answers a request by fetching it.
    for (const file of ["src/sw.ts", "src/sw/handlers.ts"]) expect(scanOneDoor(file, "event.respondWith(fetch(event.request));"), file).toEqual([]);
    expect(scanOneDoor("src/swipe.ts", "fetch(url);")).toHaveLength(1);
    expect(scanOneDoor("src/styles/base.css", "a { fetch(url); }")).toEqual([]);
  });

  // W5's Global Constraints (P1, S12.1): a diff is text, and reaches the page
  // through no parser. The review's model and its screen ask for no module of
  // the Markdown's, and the screen names no parser and gives nothing an
  // address.
  it("aDiffIsDrawnThroughNoParser", () => {
    expect(scanTextOnly("src/ui/health/ReviewScreen.tsx", 'import { Markdown } from "../markdown/Markdown";')).not.toEqual([]);
    expect(scanTextOnly("src/ui/health/ReviewScreen.tsx", "<a href={x}>")).toHaveLength(1);
    expect(scanTextOnly("src/ui/health/ReviewScreen.tsx", '<pre data-testid="review-diff">{file.diff}</pre>')).toEqual([]);

    const screen = "src/ui/health/ReviewScreen.tsx", model = "src/core/side/review.ts";
    for (const file of [screen, model])
      expect(scanTextOnly(file, 'ok();\nimport { blocks } from "../../core/Markdown/blocks";\n'), file).toEqual([{ file, line: 2, rule: "text-only" }]);
    for (const line of ["<Markdown text={file.diff} />;", "parseInline(file.diff);", "parseBlocks(file.diff);", "setLinkTarget(anchor, target);", '<Link href="/health" />;',
      "<a href={routePath(route)} />;", "<a xlink:href={target} />;"])
      expect(scanTextOnly(screen, "ok();\n" + line + "\n"), line).toEqual([{ file: screen, line: 2, rule: "text-only" }]);
    for (const line of ["const parseInlines = 1; // no Markdown, no parseInline", 'const href = "markdown";', "<pre>{file.diff}</pre>;"])
      expect(scanTextOnly(screen, line), line).toEqual([]);
    // The parser's names are the screen's rule alone, and the rule is the review's two files' alone.
    expect(scanTextOnly(model, "export const parseBlocks = 1;")).toEqual([]);
    for (const file of ["src/ui/health/HealthScreen.tsx", "src/core/side/reviews.ts", "src/ui/side/PaneScreen.tsx"])
      expect(scanTextOnly(file, 'import { Markdown } from "../markdown/Markdown";\n<a href={x} />;'), file).toEqual([]);
  });

  // What W2 needs of the scans (its plan's row N5; its Review Focus 1 and 5).
  // An answer takes the item that was shown, which one module makes: a cast to
  // that type anywhere else would let a stored item through.
  it("onlyCopiesMakesAShownItem", () => {
    expect(scanShownCast("src/core/item/answerFlow.ts", "flow.answer(item as Shown<Item>, key)")).toEqual([expect.objectContaining({ rule: "shown-cast" })]);
    expect(scanShownCast("src/ui/item/Panel.tsx", "const s = stored as  Shown <Item>;")).toHaveLength(1);
    expect(scanShownCast("src/core/item/copies.ts", "return frozen as Shown<Item>;")).toEqual([]);
    expect(scanShownCast("src/core/item/answerFlow.ts", "answer(shown: Shown<Item>, key: string): Promise<FlowResult>")).toEqual([]);
  });

  it("aCastToAShownItemIsFoundHoweverItIsWritten", () => {
    const flow = "src/core/item/answerFlow.ts";
    for (const line of ["flow.answer(item as unknown as Shown<Item>, key);", "const s = stored  as  Shown < Item >;", "const s = <Shown<Item>>stored;",
      "const all = stored as Shown<Item>[];", "const all = stored as readonly Shown<Item>[];", "const by = kept as Map<string, Shown<Item>>;",
      "const s = stored as copies.Shown<Item>;", "const s = stored as Shown;", "const s = (stored as Shown<Item>)!;"])
      expect(scanShownCast(flow, "ok();\n" + line + "\n"), line).toEqual([{ file: flow, line: 2, rule: "shown-cast" }]);
    // The finding is on the line that names the type.
    expect(scanShownCast(flow, "ok();\nconst s = stored as\n  Shown<Item>;\n")).toEqual([{ file: flow, line: 3, rule: "shown-cast" }]);
    expect(scanShownCast("src/ui/item/Panel.tsx", "ok();\nconst row = <Row item={stored as Shown<Item>} />;\n")).toEqual([{ file: "src/ui/item/Panel.tsx", line: 2, rule: "shown-cast" }]);
    // The type where nothing is cast to it, a cast to another type, a word, a comment and a string.
    for (const line of ["function digest(shown: Shown<Item>): Promise<string> { return digestOfItem(shown); }", "const copy: Shown<Item> = copies.show(item);",
      "const kept = raw as Item;", "const s = stored as ShownItem;", "const s = stored as Unshown<Item>;", "const shown = stored satisfies Shown<Item>;",
      "// never `stored as Shown<Item>`: only copies.ts makes one", 'const hint = "item as Shown<Item>";', "import type { Shown } from \"./copies\";"])
      expect(scanShownCast(flow, line), line).toEqual([]);
    expect(scanShownCast("src/styles/item.css", ".as Shown<Item> { margin: 0; }")).toEqual([]);
  });

  // An address is set in one place (core/markdown/links.ts, scanHref); what a
  // component writes as an attribute is a route of the page's own.
  it("anHrefInTheUiIsARouteOrGoesThroughLinks", () => {
    expect(scanJsxHref("src/ui/markdown/Markdown.tsx", "<a href={span.dest}>")).toEqual([expect.objectContaining({ rule: "jsx-href" })]);
    expect(scanJsxHref("src/ui/a.tsx", '<a href="https://example.com">')).toHaveLength(1);
    expect(scanJsxHref("src/ui/a.tsx", "<a href={target.href}>")).toHaveLength(1);
    expect(scanJsxHref("src/ui/a.tsx", "<a href={path}>")).toHaveLength(1);
    expect(scanJsxHref("src/ui/App.tsx", '<a href={routePath({ name: "settings" })}>')).toEqual([]);
    expect(scanJsxHref("src/ui/markdown/Markdown.tsx", "<a ref={(el) => el && setLinkTarget(el, target)}>")).toEqual([]);
    expect(scanJsxHref("src/core/x.ts", "const href = 1;")).toEqual([]);
  });

  it("anHrefAttributeIsFoundHoweverItIsWritten", () => {
    const ui = "src/ui/a.tsx";
    for (const line of ["<a href = {path}>{L.open}</a>", "<a href={ path } />", "<a href />", "<a href={`/item/${tag}`} />", '<a href={"/stream"} />',
      "<a href={ok ? routePath(route) : path} />", "<a href={(routePath(route))} />", "<a href={routes.routePath(route)} />", "<a href={routePath} />",
      "<a href={routePath(route) + query} />", "<Link href={path} />", "<svg:a xlink:href={path} />", "<a class={L.row} data-testid={id} href={path} />"])
      expect(scanJsxHref(ui, "ok();\n" + line + "\n"), line).toEqual([{ file: ui, line: 2, rule: "jsx-href" }]);
    // The attribute on a line of its own is found on that line.
    expect(scanJsxHref(ui, "<a\n  class={L.row}\n  href={path}\n/>")).toEqual([{ file: ui, line: 3, rule: "jsx-href" }]);
    expect(scanJsxHref(ui, "<a\n  href={routePath({ name: entry.root })}\n  onClick={go}\n/>")).toEqual([]);
    for (const line of ["<a href={routePath(route)} />", "<a href={ routePath ( route ) } />", "<a hreflang={lang} data-href={path} />", "const href = path;",
      "const props = { href: path };", "if (a.href === path) ok();"])
      expect(scanJsxHref(ui, line), line).toEqual([]);
  });

  // What chat needs of the scans (the chat plan's Review Focus 1 and 4). A
  // message names what the list had drawn at the tap: one module reads that
  // name and makes the tap's value, and one helper takes it, in the tap's own
  // event.
  it("onlyTheDrawnRecordNamesAMessageAndOnlyTheTapHelperTakesIt", () => {
    expect(scanTap("src/core/chat/model.ts", "const shown = newestAgentMessageId(this.entries);")).toEqual([expect.objectContaining({ rule: "shown-name" })]);
    expect(scanTap("src/ui/chat/Composer.tsx", "onClick={() => model.send(drawn.takeAtTap())}")).toEqual([expect.objectContaining({ rule: "tap-take" })]);
    expect(scanTap("src/core/chat/model.ts", "send({ shown_message_id: id } as ShownAtTap)")).toEqual([expect.objectContaining({ rule: "tap-cast" })]);
    expect(scanTap("src/ui/chat/tap.ts", "return async () => { await ready; act(drawn.takeAtTap()); };")).toEqual(expect.arrayContaining([expect.objectContaining({ rule: "tap-await" })]));
    expect(scanTap("src/ui/chat/tap.ts", "return () => { const tap = drawn.takeAtTap(); act(tap); };")).toEqual([]);
    expect(scanTap("src/core/chat/drawn.ts", "return box(newestAgentMessageId(this.committed)) as ShownAtTap;")).toEqual([]);
    expect(scanTap("src/core/chat/model.ts", "async send(tap: ShownAtTap | null): Promise<void>")).toEqual([]);
  });

  it("theTapsRulesAreFoundHoweverTheyAreWritten", () => {
    const model = "src/core/chat/model.ts", helper = "src/ui/chat/tap.ts", drawn = "src/core/chat/drawn.ts";
    const found = (file: string, rule: string) => [{ file, line: 2, rule }];
    for (const line of ["const tap = drawn.takeAtTap();", "const tap = drawn . takeAtTap ();", "const tap = drawn?.takeAtTap?.();", "takeAtTap(): ShownAtTap {",
      "// send(drawn.takeAtTap()) is the helper's alone"])
      expect(scanTap(model, "ok();\n" + line + "\n"), line).toEqual(found(model, "tap-take"));
    for (const line of ["const id = newestAgentMessageId(entries);", "const id = entries.newestAgentMessageId ();", "export function newestAgentMessageId(entries: Entry[]): string | null {"])
      expect(scanTap(model, "ok();\n" + line + "\n"), line).toEqual(found(model, "shown-name"));
    // The helper takes the tap and names no message; the name is the record's alone, in the helper's file too.
    expect(scanTap(helper, "ok();\nconst id = newestAgentMessageId(entries);\n")).toEqual(found(helper, "shown-name"));
    // A cast, in each form a cast has, and on the line that names the type.
    for (const line of ["send(tap as unknown as ShownAtTap);", "const tap = boxed  as  ShownAtTap ;", "const tap = <ShownAtTap>boxed;", "const taps = boxed as ShownAtTap[];",
      "const tap = boxed as ShownAtTap | null;", "const tap = boxed as drawn.ShownAtTap;", "const tap = (boxed as ShownAtTap)!;"])
      expect(scanTap(model, "ok();\n" + line + "\n"), line).toEqual(found(model, "tap-cast"));
    expect(scanTap(model, "ok();\nconst tap = boxed as\n  ShownAtTap;\n")).toEqual([{ file: model, line: 3, rule: "tap-cast" }]);
    expect(scanTap("src/ui/chat/Composer.tsx", "ok();\nconst row = <Send tap={boxed as ShownAtTap} />;\n")).toEqual(found("src/ui/chat/Composer.tsx", "tap-cast"));
    expect(scanTap(helper, "ok();\nconst tap = boxed as ShownAtTap;\n")).toEqual(found(helper, "tap-cast"));
    // In the helper, each way to put the taking off, a comment that names one included.
    for (const line of ["const taken = await drawn.ready;", "export async function tapOf(drawn: DrawnList) {}", "ready.then(() => act(tap));", "ready . then (act);",
      "// never after an await"])
      expect(scanTap(helper, "ok();\n" + line + "\n"), line).toEqual(found(helper, "tap-await"));
    // The type where nothing is cast to it, a longer name, a name without its call, and the three words outside the helper.
    for (const line of ["send(tap: ShownAtTap | null): void {}", "const tap: ShownAtTap = drawn.committedTap;", "import type { ShownAtTap } from \"./drawn\";",
      "const tap = boxed as ShownAtTapLike;", "const tap = boxed satisfies ShownAtTap;", "const retakeAtTap = 1; mistakeAtTap(x);", "const taker = \"takeAtTap\";",
      "const unnewestAgentMessageId = 1; // newestAgentMessageId is the record's", "async function load(): Promise<void> { await fetched.then(() => ok()); }"])
      expect(scanTap(model, line), line).toEqual([]);
    for (const line of ["const awaited = 1, asyncish = 2; // awaiting nothing", "const thenable = { then }; other.thenDo();", "export function tapOf(drawn: DrawnList): ShownAtTap | null { return drawn.takeAtTap(); }"])
      expect(scanTap(helper, line), line).toEqual([]);
    expect(scanTap(drawn, "takeAtTap(): ShownAtTap | null { return this.listed ? box(newestAgentMessageId(this.committed)) : null; }")).toEqual([]);
    expect(scanTap("src/styles/chat.css", ".as ShownAtTap { margin: 0; }")).toEqual([]);
  });

  // The list moves by one adapter, at once: nothing else in the chat's
  // components writes a scroll offset, nothing animates one, and the adapter
  // keeps no move for later.
  it("nothingInTheChatScrollsButTheOneAdapter", () => {
    for (const line of ["el.scrollTop = el.scrollHeight;", "list.scrollTop += 40", "node.scrollIntoView()", "el.scrollTo({ top: 0 })", "window.scrollBy(0, 10)"])
      expect(scanChatScroll("src/ui/chat/MessageList.tsx", line), line).toEqual([expect.objectContaining({ rule: "scroll-write" })]);
    expect(scanChatScroll("src/ui/chat/MessageList.tsx", "if (el.scrollTop === 0) more();")).toEqual([]);
    expect(scanChatScroll("src/ui/chat/listScroll.ts", "el.scrollTop = target;")).toEqual([]);
    for (const line of ["requestAnimationFrame(() => apply(move));", "setTimeout(() => apply(move), 50);", "el.scrollTo(0, target);"])
      expect(scanChatScroll("src/ui/chat/listScroll.ts", line), line).toEqual([expect.objectContaining({ rule: "scroll-later" })]);
    expect(scanChatScroll("src/styles/chat.css", ".chat-list { scroll-behavior: smooth; }")).toEqual([expect.objectContaining({ rule: "scroll-animated" })]);
    expect(scanChatScroll("src/ui/chat/listScroll.ts", 'el.scrollIntoView({ behavior: "smooth" });').map((f) => f.rule).sort()).toEqual(["scroll-animated", "scroll-later"]);
    expect(scanChatScroll("src/styles/chat.css", ".chat-list { overscroll-behavior: contain; overflow-anchor: none; }")).toEqual([]);
    expect(scanChatScroll("src/ui/stream/StreamScreen.tsx", "el.scrollTop = 0;")).toEqual([]);          // the rule is the chat's
  });

  it("theScrollsRulesAreFoundHoweverTheyAreWritten", () => {
    const list = "src/ui/chat/MessageList.tsx", adapter = "src/ui/chat/listScroll.ts", sheet = "src/styles/chat.css";
    const found = (file: string, rule: string) => [{ file, line: 2, rule }];
    for (const line of ["el.scrollTop -= 40;", "el.scrollLeft = 0;", "el . scrollTop=0;", 'el["scrollTop"] = 0;', "el.scrollTop ??= 0;", "el.scrollTop *= 2;", "el.scrollTop++;",
      "el.scrollLeft--;", "<ul scrollTop={0} />", "el.scrollBy({ top: 40 });", "el.scrollTo ( 0, 0 );", "el?.scrollIntoView?.();", "el.scrollIntoViewIfNeeded();",
      "// el.scrollTop = 0 would move the list"])
      expect(scanChatScroll(list, "ok();\n" + line + "\n"), line).toEqual(found(list, "scroll-write"));
    // A reading, a comparison, a member's type and a longer name are no write.
    for (const line of ["const top = el.scrollTop;", "if (el.scrollTop == 0 || el.scrollLeft !== 0) ok();", "if (el.scrollTop >= max || el.scrollTop <= 0) ok();",
      "interface Box { scrollTop: number; scrollLeft: number }", "const at = { scrollTop: el.scrollTop };", "const byTop = (scrollTop: number) => scrollTop + 1;", "const next = scrollTop => scrollTop + 1;",
      "port.onScrollTop = handler; const scrollToEnd = 1; autoscrollTo(end); scrollTopOf(el);"])
      expect(scanChatScroll(list, line), line).toEqual([]);
    // Every file of the chat's components is held, whatever its kind, and the adapter alone is let off the write.
    expect(scanChatScroll("src/ui/chat/tap.ts", "ok();\nel.scrollTop = 0;\n")).toEqual(found("src/ui/chat/tap.ts", "scroll-write"));
    expect(scanChatScroll(adapter, "el.scrollTop = target; el.scrollLeft = 0; el.scrollTop += delta;")).toEqual([]);
    expect(scanChatScroll("src/ui/chat/more/listScroll.ts", "ok();\nel.scrollTop = 0;\n")).toEqual(found("src/ui/chat/more/listScroll.ts", "scroll-write"));
    // What is animated: the word and the property, once for a line, in the chat's components and its sheet.
    for (const [file, line] of [[sheet, ".chat-list { scroll-behavior: auto; }"], [sheet, ".chat-list { SCROLL-BEHAVIOR: Smooth }"], [sheet, "/* never smooth */"],
      [sheet, "html { scroll-behavior : smooth }"], [list, 'const how = "smooth";'], [list, "<ul class={L.smooth} />"]] as const)
      expect(scanChatScroll(file, "ok();\n" + line + "\n"), line).toEqual(found(file, "scroll-animated"));
    expect(scanChatScroll(sheet, ".a { scroll-behavior: smooth; }\n.b { scroll-behavior: smooth; }\n").map((f) => f.line)).toEqual([1, 2]);
    for (const line of [".chat-list { overscroll-behavior-y: contain; }", ".chat-list { -webkit-scroll-behavior: auto; }", ".smoother { margin: 0; }", ".chat-list { scroll-padding: 0; }"])
      expect(scanChatScroll(sheet, line), line).toEqual([]);
    // The other sheets and the other components are their own.
    expect(scanChatScroll("src/styles/base.css", "html { scroll-behavior: smooth; }")).toEqual([]);
    expect(scanChatScroll("src/ui/item/Panel.tsx", 'el.scrollIntoView({ behavior: "smooth" });')).toEqual([]);
    // The adapter keeps nothing for later: each way named, however it is spaced, and a comment that names one.
    for (const line of ["window.requestAnimationFrame (apply);", "const timer = setInterval(apply, 16);", "globalThis.setTimeout(apply);", "el.scrollBy(0, delta);",
      "el.scrollIntoView();", "// a move by setTimeout(apply) would come too late"])
      expect(scanChatScroll(adapter, "ok();\n" + line + "\n"), line).toEqual(found(adapter, "scroll-later"));
    for (const line of ["export function apply(el: ScrollBox, move: Move): void { el.scrollTop = move.top; }", "const frame = cancelAnimationFrame; clearTimeout(timer);",
      "const resetTimeout = 1; presetInterval(x);"])
      expect(scanChatScroll(adapter, line), line).toEqual([]);
    // Outside the adapter a timer is no finding of this rule: the adapter is where a move is made.
    expect(scanChatScroll(list, "setTimeout(() => refresh(), 50); requestAnimationFrame(measure);")).toEqual([]);
  });

  // The fleet plan's Global Constraint and its Review Focus 5: the fleet is memory only.
  it("noModuleOfTheFleetReachesAStore", () => {
    expect(scanSideStore("src/core/side/fleetModel.ts", 'import { Cache } from "../store/cache";')).toEqual([expect.objectContaining({ rule: "side-store" })]);
    expect(scanSideStore("src/ui/side/FleetScreen.tsx", "const db = await indexedDB.open('inbox');")).toHaveLength(1);
    expect(scanSideStore("src/core/side/pane.ts", "await caches.open('x')")).toHaveLength(1);
    expect(scanSideStore("src/core/side/fleetModel.ts", 'import type { FleetSnapshot } from "../wire/fleet";\n// nothing here is stored\nconst cachesOfLines = 1;')).toEqual([]);
    expect(scanSideStore("src/core/app/session.ts", 'import { Cache } from "../store/cache";')).toEqual([]);
  });

  // The fleet plan's Review Focus 1: the server's words are shown, never made.
  it("noFileButLinesNamesAStatusWordAndNoneReadsAReasonsCode", () => {
    for (const word of ["Unreachable", "Needs you", "Error", "Limited", "Paused", "Stale", "Working", "Idle", "Stopped"]) {
      expect(scanServedWords("src/core/side/rows.ts", "const word = '" + word + "';"), word).toEqual([expect.objectContaining({ rule: "status-word" })]);
      expect(scanServedWords("src/core/lines.ts", 'case "x": return "' + word + '";'), word).toEqual([]);
    }
    expect(scanServedWords("src/ui/side/SessionRow.tsx", "if (session.reason.code === 'menu_open') {}")).toEqual([expect.objectContaining({ rule: "reason-code" })]);
    expect(scanServedWords("src/core/side/rows.ts", 'session.reason ["code"]')).toHaveLength(1);
    expect(scanServedWords("src/core/side/rows.ts", "reason: session.reason.text, // Needs you is the word of needs_you\nthrow new Error(message);")).toEqual([]);
    expect(scanServedWords("src/core/wire/fleet.ts", "a.reason.code === b.reason.code")).toEqual([]);
  });

  // The fleet plan's Review Focus 4: pane text is text. The plan's unclosed `<a href={routePath(route)}>` is closed here, so that the planted text is whole syntax for the parser.
  it("thePaneFilesImportNoParser", () => {
    expect(scanPaneParser("src/ui/side/PaneScreen.tsx", 'import { Markdown } from "../markdown/Markdown";')).not.toEqual([]);
    expect(scanPaneParser("src/core/side/pane.ts", 'import { parseBlocks } from "../markdown/blocks";')).toHaveLength(1);
    expect(scanPaneParser("src/ui/side/PaneScreen.tsx", "<a href={routePath(route)}></a>")).toHaveLength(1);
    expect(scanPaneParser("src/ui/side/PaneScreen.tsx", '<pre data-testid="pane-text">{drawn.text}</pre>')).toEqual([]);
    expect(scanPaneParser("src/ui/side/SessionDetail.tsx", 'import { Markdown } from "../markdown/Markdown";')).toEqual([]);
  });

  // The three scans read the parsed code: each rule is found however it is
  // written, on its line, and a comment, a string that only holds the word
  // and a longer name are none.
  it("theFleetsRulesAreFoundHoweverTheyAreWritten", () => {
    const rows = "src/core/side/rows.ts", row = "src/ui/side/SessionRow.tsx", pane = "src/ui/side/PaneScreen.tsx";
    const found = (file: string, rule: string): Finding[] => [{ file, line: 2, rule }];
    // A store, by every way a module is asked for and from either directory, and the three names wherever the code names them.
    for (const line of ['const m = await import("../store/db");', 'export * from "../store/outbox";', 'import type { Cache } from "../store/cache";', 'type Db = typeof import("../store/db");',
      "let db: IDBDatabase;", "self.caches.keys();", "void indexedDB;"])
      expect(scanSideStore(rows, "ok();\n" + line + "\n"), line).toEqual(found(rows, "side-store"));
    expect(scanSideStore(row, 'ok();\nimport { openDb } from "../../core/store/db";\n')).toEqual(found(row, "side-store"));
    for (const line of ['const stored = "../store/db"; // indexedDB, caches', "const indexedDBs = 1, cachesOfLines = 2;", 'import { restore } from "./restore";'])
      expect(scanSideStore(rows, line), line).toEqual([]);
    // A status word in each kind of quote and as an attribute's value; a reason's code however the member is read.
    for (const line of ['const word = "Working";', "const word = `Needs you`;", "const words = { Idle: 1, 'Stopped': 2 };", 'if (word === "Stale") {}'])
      expect(scanServedWords(rows, "ok();\n" + line + "\n"), line).toEqual(found(rows, "status-word"));
    expect(scanServedWords(row, 'ok();\n<Tag label="Paused" />;\n')).toEqual(found(row, "status-word"));
    for (const line of ["reason?.code", "(session.reason)!.code", "row.session.reason [ 'code' ]", "reason[`code`]"])
      expect(scanServedWords(rows, "ok();\n" + line + "\n"), line).toEqual(found(rows, "reason-code"));
    // The finding is on the line that names the code, wherever the expression began.
    expect(scanServedWords(rows, "const code = sessions\n  .find(first)!\n  .reason\n  .code;\n")).toEqual([{ file: rows, line: 4, rule: "reason-code" }]);
    for (const line of ['const word = "working"; // Working', "const line = `Idle ${age}`;", 'const said = "Working on it";', "const Idle = 1; throw new Error(Idle);",
      "reasons.code", "reason.codes", "reason.text", "reason[code]", "error.code"])
      expect(scanServedWords(rows, line), line).toEqual([]);
    // A parser's module in any case; in the pane's screen its names and an href, on an element or on a component.
    for (const file of ["src/core/side/pane.ts", "src/core/side/paneScreen.ts", pane])
      expect(scanPaneParser(file, 'ok();\nimport { blocks } from "../../core/Markdown/blocks";\n'), file).toEqual(found(file, "pane-parser"));
    for (const line of ["<Markdown text={drawn.text} />;", "parseInline(drawn.text);", "setLinkTarget(anchor, target);", '<Link href="/fleet" />;', "<a xlink:href={target} />;"])
      expect(scanPaneParser(pane, "ok();\n" + line + "\n"), line).toEqual(found(pane, "pane-parser"));
    for (const line of ["const parseInlines = 1; // no Markdown, no parseInline", 'const href = "markdown";', "<pre>{drawn.text}</pre>;"])
      expect(scanPaneParser(pane, line), line).toEqual([]);
    // The parser's names are the screen's rule alone: core's two files of the pane draw nothing.
    expect(scanPaneParser("src/core/side/pane.ts", "export const parseBlocks = 1;")).toEqual([]);
  });

  it("a byte outside printable ASCII and LF is found", () => {
    const bytes = (s: string) => new TextEncoder().encode(s);
    for (const bad of ["a\tb", "a\r\n", "caf\u00e9", "a\u200bb", "x\u00a0y"]) expect(scanAscii("f", bytes(bad)), JSON.stringify(bad)).toHaveLength(1);
    expect(scanAscii("f", bytes('const dot = "\\u00B7";\n'))).toEqual([]);
    expect(scanAscii("f", bytes("ok\n\u00b7 and \u00b7\nok\n\tx\n"))).toEqual([{ file: "f", line: 2, rule: "ascii" }, { file: "f", line: 4, rule: "ascii" }]);
    expect(scanAscii("f", new Uint8Array([0x7f]))).toHaveLength(1);
    expect(scanAscii("f", new Uint8Array([0x20, 0x7e, 0x0a]))).toEqual([]);
  });
});

describe("the project's own sources", () => {
  // PR1 of the residual round: nothing under src is of a kind the scans below
  // do not read. (Proved by a planted src/ui/x.js holding a bare import, which
  // every other gate let through.)
  it("everyFileUnderSrcIsOfAKindTheScansRead", () => {
    expect(sources).toContain("src/styles/base.css");
    expect(sources.flatMap((file) => scanKind(file))).toEqual([]);
  });

  it("the sources are clean", () => {
    expect(sources).toContain("src/main.tsx");
    expect(sources).toContain("src/sw.ts");
    const findings: Finding[] = [];
    for (const file of sources) {
      const text = readText(file);
      findings.push(...scanKind(file), ...scanSinks(file, text), ...scanHref(file, text), ...scanDigestRead(file, text), ...scanCore(file, text),
        ...scanTitleAndHistory(file, text), ...scanWorker(file, text), ...scanStyleWrite(file, text), ...scanOutsideImport(file, text),
        ...scanShownCast(file, text), ...scanJsxHref(file, text), ...scanTap(file, text), ...scanChatScroll(file, text),
        ...scanSideStore(file, text), ...scanServedWords(file, text), ...scanPaneParser(file, text), ...scanDetailWire(file, text),
        ...scanOneDoor(file, text), ...scanTextOnly(file, text), ...scanPushCheck(file, text));
    }
    expect(findings).toEqual([]);
  });

  // P7 of the closing wave: the page's start reads its fragment's code through
  // codeFromLocation, which knows the route; the fragment's own reading is
  // named nowhere but in the file that holds both.
  it("theFragmentsCodeIsReadThroughTheRoutesRuleAlone", () => {
    const named = sources.filter((file) => /(?<![\w$])codeFromFragment(?![\w$])/.test(readText(file)));
    expect(named).toEqual(["src/core/app/pairLink.ts"]);
    expect(readText("src/main.tsx")).toContain("codeFromLocation(location.pathname, ");
  });

  // Playwright's report of a run, test-results/ and playwright-report/, is a
  // tool's output as dist/ is, and no file of the project's: a test that
  // failed leaves the page as it stood there, with whatever the page showed.
  // (Proved by a planted test-results/planted/error-context.md holding U+00B7.)
  //
  // The pictures of the screenshot matrix are a tool's output too (the look
  // plan's row C9): a file of e2e/screenshots itself whose name ends `.png`,
  // which git ignores. The table beside them is the project's, and is read.
  // (Proved by the matrix's own pictures, which failed this test until they
  // were left out; and by a planted e2e/screenshots/planted.txt,
  // e2e/screenshots/more/planted.png and e2e/planted.png, each holding U+00B7
  // and each still found.)
  //
  // The app's four icons are the project's own files and are pictures (W5's
  // row N17): each is left out by its path, and what scripts/make-icons.mjs
  // drew into it is held by test/icons.test.ts. The manifest beside them is
  // text, and is read. (Proved by the four files, which failed this test
  // until they were left out; and by a planted public/icons/planted.png,
  // public/icons/more/icon-192.png and public/planted.txt, each holding
  // U+00B7 and each still found.)
  //
  // The acceptance run's out directory, acceptance-out/ (W7's Task 44), is a
  // tool's output as well: Playwright's list reporter and Vite's build print
  // their own marks into its logs, and the directory stands after the run for
  // the record to be read from. (Proved by a planted acceptance-out/planted.log
  // holding U+00B7, which failed this test until the directory was left out.)
  it("every file this project writes is ASCII", () => {
    const notOurs = ["node_modules/", "dist/", "test-results/", "playwright-report/", "acceptance-out/", "test/fixtures/"];
    const shot = /^e2e\/screenshots\/[^/]+\.png$/;
    const icons = ["public/icons/icon-192.png", "public/icons/icon-512.png", "public/icons/icon-maskable-512.png", "public/icons/apple-touch-icon.png"];
    // The bundled font, which is no text, and its licence as IBM ships it, with the copyright sign in its first line and a CR at each line's end (fonts/README.md).
    const font = ["fonts/inbox-sans.woff2", "fonts/LICENSE.txt"];
    const ours = listFiles(webRoot).filter((f) => !notOurs.some((directory) => f.startsWith(directory)) && f !== "package-lock.json" && !shot.test(f)
      && !icons.includes(f) && !font.includes(f));
    expect(ours).toContain("package.json");
    expect(ours).toContain("e2e/smoke.spec.ts");
    expect(ours).toContain("e2e/screenshots/README.md");
    expect(ours).toContain("public/manifest.webmanifest");
    expect(ours).toContain("scripts/make-icons.mjs");
    expect(listFiles(webRoot).filter((f) => icons.includes(f))).toHaveLength(4);     // each name left out is a file that is there
    expect(listFiles(webRoot).filter((f) => font.includes(f))).toHaveLength(2);
    expect(ours).toContain("fonts/fonts.json");
    expect(ours).toContain("fonts/README.md");
    expect(ours).toContain("scripts/make-fonts.py");
    expect(ours.flatMap((f) => scanAscii(f, readBytes(f)))).toEqual([]);
  });

  it("core compiles without the DOM library", () => {
    const done = run(nodePath, ["node_modules/typescript/bin/tsc", "--noEmit", "-p", "tsconfig.core.json"], { cwd: webRoot });
    expect(done.stdout + done.stderr).toBe("");
    expect(done.status).toBe(0);
  }, 120000);

  // A package's types, or a reference to a library, could bring the DOM's names
  // back into that compile and leave it passing: the program is read as well.
  // The worker's files are of that program too, its entry (Task 26) and each file under src/sw/ (W5's Tasks 18 to 20,
  // named here as its task adds it): the worker's scope has a name in the worker's library alone, and no file of the
  // worker may come to need the page's.
  it("core's program is core's own files and TypeScript's libraries, the DOM's not among them", () => {
    const done = run(nodePath, ["node_modules/typescript/bin/tsc", "-p", "tsconfig.core.json", "--listFilesOnly"], { cwd: webRoot });
    expect(done.status, done.stdout + done.stderr).toBe(0);
    const files = done.stdout.split("\n").filter((f) => f !== "");
    const libraries = files.filter((f) => /\/node_modules\/typescript\/lib\/lib\.[a-z0-9.]+\.d\.ts$/.test(f));
    expect(libraries.some((f) => f.endsWith("/lib.webworker.d.ts"))).toBe(true);
    expect(libraries.filter((f) => f.includes("/lib.dom."))).toEqual([]);
    const own = files.filter((f) => !f.includes("/node_modules/") && (f.includes("/src/core/") || f.endsWith("/src/sw.ts") || f.includes("/src/sw/")));
    expect(own.some((f) => f.endsWith("/src/core/observe.ts"))).toBe(true);
    expect(own.filter((f) => !f.includes("/src/core/")).map((f) => f.slice(f.lastIndexOf("/src/"))).sort()).toEqual(["/src/sw.ts", "/src/sw/handlers.ts", "/src/sw/push.ts", "/src/sw/rules.ts"]);
    expect(files.filter((f) => !libraries.includes(f) && !own.includes(f))).toEqual([]);
  }, 120000);
});
