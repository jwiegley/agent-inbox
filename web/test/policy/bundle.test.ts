// P1 and 6.1, read from the bundle as it is built: the real project is built
// once into a directory of its own, stamped, and scanned. dist/ is never touched.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { stamp } from "../../scripts/stamp.mjs";
import { listFiles, nodePath, readText, removeDir, run, tempDir, webRoot } from "../support/node";

// A change of the Preact pin must change these three together.
const PREACT_VERSION = "10.29.1";
const PREACT_INNER_HTML = 3;   // Preact's own unused dangerouslySetInnerHTML branch; measured in Step 2
const PREACT_CSS_TEXT = 2;     // Preact's own branch for a style prop that is a string, which no source here gives it

// How many times a word stands in a text.
const count = (text: string, word: string): number => text.split(word).length - 1;

let out = "";
let js = "";   // the text of every .js file under out, joined

beforeAll(() => {
  out = tempDir("inbox-bundle-");
  // Vitest sets NODE_ENV to "test" and the child inherits it. Under any value
  // but "production" Vite and the Preact preset build another bundle, with
  // preact/debug in it; the one that `npm run build` makes is asked for by name.
  vi.stubEnv("NODE_ENV", "production");
  try {
    const built = run(
      nodePath,
      ["node_modules/vite/bin/vite.js", "build", "--outDir", out, "--emptyOutDir", "--logLevel", "silent"],
      { cwd: webRoot },
    );
    expect(built.status, built.stderr).toBe(0);
  } finally {
    vi.unstubAllEnvs();
  }
  stamp(out);
  js = listFiles(out).filter((f) => f.endsWith(".js")).map((f) => readText(out + "/" + f)).join("");
}, 120000);

afterAll(() => {
  if (out !== "") removeDir(out);
});

describe("the built bundle (P1, 6.1)", () => {
  it("the bundle holds innerHTML exactly as often as the pinned Preact does (P1)", () => {
    expect(JSON.parse(readText("node_modules/preact/package.json")).version).toBe(PREACT_VERSION);
    expect(count(readText("node_modules/preact/dist/preact.module.js"), "innerHTML")).toBe(PREACT_INNER_HTML);
    expect(count(js, "innerHTML")).toBe(PREACT_INNER_HTML);
  });

  it("no other string sink reaches the bundle (P1)", () => {
    for (const word of ["outerHTML", "insertAdjacentHTML", "document.write", "DOMParser", "createContextualFragment", "srcdoc",
                        "eval(", "new Function", "setHTMLUnsafe", "parseHTMLUnsafe", "execCommand"]) expect(count(js, word), word).toBe(0);
  });

  it("the bundle holds cssText exactly as often as the pinned Preact does (6.1)", () => {
    expect(count(readText("node_modules/preact/dist/preact.module.js"), "cssText")).toBe(PREACT_CSS_TEXT);
    expect(count(js, "cssText")).toBe(PREACT_CSS_TEXT);
  });

  it("the build emits no inline script, no data: asset, no source map and no lazy part (6.1, E28)", () => {
    const html = readText(out + "/index.html");
    const scripts = html.match(/<script\b[^>]*>[^<]*/g) ?? [];
    expect(scripts.length).toBe(1);
    expect(scripts[0]).toMatch(/^<script type="module" crossorigin src="\/assets\/[A-Za-z0-9_.-]+\.js">$/);
    expect(html).not.toMatch(/<style\b|\sstyle=|\son[a-z]+=|data:|modulepreload|https?:\/\//);
    const dataUri = /data:[a-z]+\/[a-z0-9.+-]+[;,]/i;                                // a data: URI, not an object's `data:` key
    expect(listFiles(out).filter((f) => f.endsWith(".map"))).toEqual([]);
    expect(listFiles(out).filter((f) => f.endsWith(".js")).length).toBe(1);          // one chunk: nothing loads later
    const css = listFiles(out).filter((f) => f.endsWith(".css")).map((f) => readText(out + "/" + f)).join("");
    for (const text of [js, css]) {
      expect(text).not.toMatch(dataUri);
      expect(text).not.toMatch(/sourceMappingURL|https?:\/\/(?!www\.w3\.org\/)/);
    }
    expect(js).not.toMatch(/\bimport\(/);
    expect(js).not.toContain("__vitePreload");
  });

  it("build.json lists exactly the files a worker would cache (9.2, 9.3)", () => {
    const build = JSON.parse(readText(out + "/build.json"));
    expect(build.bundle).toMatch(/^[0-9a-f]{64}$/);
    expect(build.files).toEqual(listFiles(out).map((f) => "/" + f).filter((f) => !["/index.html", "/build.json", "/sw.js"].includes(f)));
    for (const path of build.files)                                                  // the gateway's form (G8): flat, named, of a served type
      expect(path).toMatch(/^(\/(assets|icons)\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}|\/manifest\.webmanifest)$/);
    for (const path of build.files) expect(path).toMatch(/\.(html|js|css|json|webmanifest|png)$/);
    expect(readText(out + "/index.html")).toContain('<meta name="inbox-bundle" content="' + build.bundle + '">');
  });
});
