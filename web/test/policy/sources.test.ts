// P1, P3, 6.1, 7.1, 7.3, 7.6 item 5, E28 and the ASCII rule, read from the sources:
// each scan of scan.ts is tried on planted text first, then run on the project.
import { describe, expect, it } from "vitest";
import { listFiles, nodePath, readBytes, readText, run, webRoot } from "../support/node";
import { scanAscii, scanCore, scanDigestRead, scanHref, scanSinks } from "./scan";
import type { Finding } from "./scan";

// Every file under src, named from web/ as the scans expect.
const sources = listFiles("src").map((f) => "src/" + f);

describe("the scans, on planted text", () => {
  it("each sink of P1 is found on its line, and clean text has none", () => {
    const planted = ["a.innerHTML = b", "x.outerHTML", "el.insertAdjacentHTML('beforeend', s)", "<p dangerouslySetInnerHTML={x} />",
      "document.write(s)", "new DOMParser()", "r.createContextualFragment(s)", "f.srcdoc = s", "eval(s)", "new Function(s)",
      'setTimeout("x", 1)', "setInterval(`x`, 1)", 'await import("./x")', "localStorage.a = 1", "sessionStorage.getItem(k)", "document.cookie"];
    planted.forEach((line, i) => expect(scanSinks("src/x.ts", "ok()\n" + line + "\n"), line).toEqual([expect.objectContaining({ line: 2 })]));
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

  // The one-read rule (7.6 item 5; P3 of the closing wave): the name is found in
  // any form, and the two files that may hold it hold it no oftener than they do.
  it("theServedDigestsNameIsFoundInEveryFormOutsideItsTwoFiles", () => {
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
  it("the sources are clean", () => {
    expect(sources).toContain("src/main.tsx");
    const findings: Finding[] = [];
    for (const file of sources) {
      const text = readText(file);
      findings.push(...scanSinks(file, text), ...scanHref(file, text), ...scanDigestRead(file, text), ...scanCore(file, text));
    }
    expect(findings).toEqual([]);
  });

  it("every file this project writes is ASCII", () => {
    const ours = listFiles(webRoot).filter((f) =>
      !f.startsWith("node_modules/") && !f.startsWith("dist/") && !f.startsWith("test/fixtures/") && f !== "package-lock.json");
    expect(ours).toContain("package.json");
    expect(ours.flatMap((f) => scanAscii(f, readBytes(f)))).toEqual([]);
  });

  it("core compiles without the DOM library", () => {
    const done = run(nodePath, ["node_modules/typescript/bin/tsc", "--noEmit", "-p", "tsconfig.core.json"], { cwd: webRoot });
    expect(done.stdout + done.stderr).toBe("");
    expect(done.status).toBe(0);
  }, 120000);

  // A package's types, or a reference to a library, could bring the DOM's names
  // back into that compile and leave it passing: the program is read as well.
  it("core's program is core's own files and TypeScript's libraries, the DOM's not among them", () => {
    const done = run(nodePath, ["node_modules/typescript/bin/tsc", "-p", "tsconfig.core.json", "--listFilesOnly"], { cwd: webRoot });
    expect(done.status, done.stdout + done.stderr).toBe(0);
    const files = done.stdout.split("\n").filter((f) => f !== "");
    const libraries = files.filter((f) => /\/node_modules\/typescript\/lib\/lib\.[a-z0-9.]+\.d\.ts$/.test(f));
    expect(libraries.some((f) => f.endsWith("/lib.webworker.d.ts"))).toBe(true);
    expect(libraries.filter((f) => f.includes("/lib.dom."))).toEqual([]);
    const own = files.filter((f) => !f.includes("/node_modules/") && f.includes("/src/core/"));
    expect(own.some((f) => f.endsWith("/src/core/observe.ts"))).toBe(true);
    expect(files.filter((f) => !libraries.includes(f) && !own.includes(f))).toEqual([]);
  }, 120000);
});
