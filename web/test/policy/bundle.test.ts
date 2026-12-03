// P1 and 6.1, read from the bundle as it is built: the real project is built
// into a directory of its own, stamped, and scanned, and built again under
// each other NODE_ENV to see that the build is one build. dist/ is never touched.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { OWED, stamp } from "../../scripts/stamp.mjs";
import { listFiles, nodePath, readBytes, readText, removeDir, run, tempDir, webRoot } from "../support/node";
import { scanHtml, scriptsOf } from "./scan";

// A change of the Preact pin must change these three together.
const PREACT_VERSION = "10.29.1";
const PREACT_INNER_HTML = 3;   // Preact's own unused dangerouslySetInnerHTML branch; measured in Step 2
const PREACT_CSS_TEXT = 2;     // Preact's own branch for a style prop that is a string, which no source here gives it

// An address of another origin in the built text (P5): a scheme with
// anything after it in its string, since whatever follows the two slashes is
// the host or will be: a name, a number, the `[` of an IPv6 literal, a host
// written in percent escapes or in an escape of the string, the `${` of a
// template. The one address the bundle may hold is the SVG namespace that
// Preact names. The scheme alone is no address, and it is alone where a
// quote ends its string at once, or where white space, a comma or a closing
// parenthesis follows it, none of which begins a host: the link rule tests a
// text for its eight characters (core/markdown), and a text that only begins
// a comparison names no place to ask. The rule is a tripwire and not the
// fence, which is the policy's connect-src: an address joined from the
// scheme's own string and another (`"https://" + host`) passes it.
const FOREIGN_ADDRESS = /https?:\/\/(?!www\.w3\.org\/)[^"'`\s,)]/;

// How many times a word stands in a text.
const count = (text: string, word: string): number => text.split(word).length - 1;

let out = "";
let js = "";   // the text of every .js file under out, joined
let owed: string[] = [];   // what stamp said this build still owes a production gateway
const built: string[] = [];   // every directory a build was made into, removed at the end

// Builds the real project as `npm run build` does, into a directory of its
// own, with each variable of the environment as given (undefined: not set at
// all), and gives the directory and how the build ended.
function buildUnder(env: Record<string, string | undefined>, ...more: string[]): { dir: string; status: number; stderr: string } {
  const dir = tempDir("inbox-bundle-");
  built.push(dir);
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  try {
    const done = run(nodePath, ["node_modules/vite/bin/vite.js", "build", "--outDir", dir, "--emptyOutDir", "--logLevel", "error", ...more], { cwd: webRoot });
    return { dir, status: done.status, stderr: done.stderr };
  } finally {
    vi.unstubAllEnvs();
  }
}

// The build with NODE_ENV as given. Vitest itself sets NODE_ENV to "test".
function build(nodeEnv: string | undefined, ...more: string[]): { dir: string; status: number; stderr: string } {
  return buildUnder({ NODE_ENV: nodeEnv }, ...more);
}

beforeAll(() => {
  // The build is one build whatever NODE_ENV holds (the last test here), so it is made as the test finds it.
  const done = build(process.env.NODE_ENV);
  expect(done.status, done.stderr).toBe(0);
  out = done.dir;
  owed = stamp(out).owed;
  js = listFiles(out).filter((f) => f.endsWith(".js")).map((f) => readText(out + "/" + f)).join("");
}, 120000);

afterAll(() => {
  for (const dir of built) removeDir(dir);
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
    const scripts = scriptsOf(html);
    expect(scripts.length).toBe(1);
    expect(scripts[0]).toMatch(/^<script type="module" crossorigin src="\/assets\/[A-Za-z0-9_.-]+\.js">$/);
    expect(scanHtml("index.html", html)).toEqual([]);
    const dataUri = /data:[a-z]+\/[a-z0-9.+-]+[;,]/i;                                // a data: URI, not an object's `data:` key
    expect(listFiles(out).filter((f) => f.endsWith(".map"))).toEqual([]);
    const scriptFiles = listFiles(out).filter((f) => f.endsWith(".js"));              // the page's one chunk, so nothing loads later, and the worker
    expect(scriptFiles).toHaveLength(2);
    expect(scriptFiles[0]).toMatch(/^assets\/[A-Za-z0-9_.-]+\.js$/);
    expect(scriptFiles[1]).toBe("sw.js");
    const css = listFiles(out).filter((f) => f.endsWith(".css")).map((f) => readText(out + "/" + f)).join("");
    for (const text of [js, css]) {
      expect(text).not.toMatch(dataUri);
      expect(text).not.toMatch(/sourceMappingURL/);
      expect(text).not.toMatch(FOREIGN_ADDRESS);
    }
    expect(js).not.toMatch(/\bimport\(/);
    expect(js).not.toContain("__vitePreload");
  });

  // The rule of the test above on an address, on planted text of each side.
  it("aForeignAddressIsASchemeWithAHostAndTheSchemeAloneIsNone", () => {
    for (const planted of ['fetch("https://example.org/x")', 'u="http://example.org"', "import'https://cdn.example/a.js'", 'a="https://127.0.0.1:7443/"',
                           'a="https://[::1]/"', 'createElementNS("http://www.w3.org.example/2000/svg","svg")',
                           // An address built in a template, one whose host is written in percent escapes, and one in an escape of the string.
                           "fetch(`https://${host}/v1`)", 'a="https://%65xample.org/"', 'a="https://\\u0065xample.org/"'])
      expect(planted, planted).toMatch(FOREIGN_ADDRESS);
    for (const clean of ['t.startsWith("https://")', "t.startsWith('https://',1)", 'e="<https://"', "p===`https://`", 'u.protocol!=="https:"',
                         'createElementNS("http://www.w3.org/2000/svg","svg")'])
      expect(clean, clean).not.toMatch(FOREIGN_ADDRESS);
  });

  it("build.json lists exactly the files a worker would cache (9.2, 9.3)", () => {
    const build = JSON.parse(readText(out + "/build.json"));
    expect(build.bundle).toMatch(/^[0-9a-f]{64}$/);
    expect(build.files).toEqual(listFiles(out).map((f) => "/" + f).filter((f) => !["/index.html", "/build.json", "/sw.js"].includes(f)));
    expect(listFiles(out)).toContain("sw.js");                                       // the worker is built, and is no file of the list
    expect(build.files).not.toContain("/sw.js");
    for (const path of build.files)                                                  // the gateway's form (G8): flat, named, of a served type
      expect(path).toMatch(/^(\/(assets|icons)\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}|\/manifest\.webmanifest)$/);
    for (const path of build.files) expect(path).toMatch(/\.(html|js|css|json|webmanifest|png|woff2)$/);
    expect(readText(out + "/index.html")).toContain('<meta name="inbox-bundle" content="' + build.bundle + '">');
  });

  // The page's own font (the Agenda look's plan, stage 1): the faces' sheet
  // fetches one file, and the build emits it as a file of assets/ under a
  // name with its hash, byte for byte the committed one. The list names it,
  // so the bundle's id covers it, the gateway serves it and a worker caches
  // it at install; and the built sheet asks for it at that path of the
  // page's own origin, the only thing any sheet fetches.
  it("theFontIsAFileOfTheBuildAndTheOnlyThingTheSheetFetches", () => {
    const build = JSON.parse(readText(out + "/build.json"));
    const fonts = listFiles(out).filter((f) => /\.(?:woff2?|ttf|otf|eot)$/.test(f));
    expect(fonts).toHaveLength(1);
    const font = String(fonts[0]);
    expect(font).toMatch(/^assets\/inbox-sans-[A-Za-z0-9_-]+\.woff2$/);
    expect(build.files).toContain("/" + font);
    expect(Buffer.from(readBytes(out + "/" + font)).equals(Buffer.from(readBytes("fonts/inbox-sans.woff2")))).toBe(true);
    const css = listFiles(out).filter((f) => f.endsWith(".css")).map((f) => readText(out + "/" + f)).join("");
    expect(css.match(/url\([^)]*\)/g)).toEqual(["url(/" + font + ")"]);
    expect(css.match(/(?<![\w-])font-display:\s*[a-z]+/g)).toEqual(["font-display:optional"]);      // the descriptor, and not the token `--font-display`
    // The index loads nothing ahead: the font is the sheet's to ask for, and the page's start waits for it (src/fonts.ts).
    expect(readText(out + "/index.html")).not.toContain("woff2");
  });
  // The worker of 9.2 and 9.3: it carries the bundle's id, which names its
  // cache, and it is one script that loads no other, its own files under
  // src/sw/ built into it. Nothing of the client was drawn into it (P8): not
  // the key's database, not the signature's header or its interface, not the
  // page's drawing; so it is small, and a file of the page that came to be
  // shared with it would show here by its size or by an import.
  it("theWorkerCarriesTheBundlesIdAndNothingOfTheClient", () => {
    const build = JSON.parse(readText(out + "/build.json"));
    const worker = readText(out + "/sw.js");
    expect(count(worker, build.bundle)).toBeGreaterThanOrEqual(1);
    expect(worker).not.toContain("__INBOX_BUNDLE_ID__");
    expect(worker).toMatch(/addEventListener\(["'`]install["'`]/);
    expect(worker).not.toMatch(/\b(?:import|export)\b/);                              // a classic script: it loads nothing
    for (const word of ["indexedDB", "Signature-Input", "subtle", "createElement"]) expect(count(worker, word), word).toBe(0);
    expect(readBytes(out + "/sw.js").length).toBeLessThan(20_000);
    // And it is the worker of 9.2, not the one that only installed: it answers requests, and the built text holds the cache's own word for the index.
    expect(worker).toMatch(/addEventListener\(["'`]fetch["'`]/);
    expect(worker).toContain("/index.html");
  });

  // P6 of the closing wave: stamp refuses what the gateway's production start
  // refuses, but for the root files this build does not make yet, which OWED
  // names. The list is exactly what is missing, and nothing is: the build
  // makes its worker and its manifest, both names have left OWED in
  // scripts/stamp.mjs, and stamp refuses a build without either. So the
  // bundle is whole: the four files a production gateway's start asks for.
  it("theBuildOwesAProductionGatewayExactlyWhatStampNames", () => {
    expect(owed).toEqual([...OWED]);
    for (const path of OWED) expect(listFiles(out), path).not.toContain(path.slice(1));
    expect([...OWED]).toEqual([]);
    for (const file of ["index.html", "sw.js", "manifest.webmanifest", "build.json"]) expect(listFiles(out), file).toContain(file);
  });

  // 9.1: the manifest and the four icons are files of public/, which the
  // build copies as they stand: nothing draws an icon at build time and
  // nothing rewrites the manifest. Each is a file the worker would cache, so
  // the bundle id covers it; and the three links of the index (the
  // manifest's, the touch icon's and the tab's icon, which is the
  // manifest's 192-pixel one) keep their addresses, which are the gateway's
  // own routes and carry no hash.
  it("theManifestAndTheIconsAreBuiltAsTheyStandUnderPublic", () => {
    const build = JSON.parse(readText(out + "/build.json"));
    const five = ["manifest.webmanifest", "icons/apple-touch-icon.png", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png"];
    expect(listFiles("public")).toEqual([...five].sort());
    expect(listFiles(out).filter((f) => f.startsWith("icons/"))).toEqual(five.slice(1));
    for (const file of five) {
      expect(build.files, file).toContain("/" + file);
      expect(Buffer.from(readBytes(out + "/" + file)).equals(Buffer.from(readBytes("public/" + file))), file).toBe(true);
    }
    const links = readText(out + "/index.html").match(/<link\b[^>]*>/gi) ?? [];
    expect(links.filter((link) => !/rel="stylesheet"/.test(link))).toEqual(
      ['<link rel="manifest" href="/manifest.webmanifest">', '<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">', '<link rel="icon" href="/icons/icon-192.png">']);
    // And the one more is the build's own style sheet, a file of the bundle.
    expect(links).toHaveLength(4);
    expect(links.filter((link) => /^<link rel="stylesheet" crossorigin href="\/assets\/[A-Za-z0-9_.-]+\.css">$/.test(link))).toHaveLength(1);
  });

  // P5 of the closing wave: under any NODE_ENV but "production" Vite and the
  // Preact preset would build another bundle, with preact/debug in it, than
  // the one this file scans. The configuration pins the build, so the id is one.
  it("theBuildIsOneBuildWhateverNodeEnvHolds", () => {
    const id = JSON.parse(readText(out + "/build.json")).bundle;
    expect(process.env.NODE_ENV).toBe("test");
    for (const nodeEnv of ["production", "development", undefined]) {
      const done = build(nodeEnv);
      expect(done.status, done.stderr).toBe(0);
      expect(stamp(done.dir).bundle, String(nodeEnv)).toBe(id);
    }
    expect(js).not.toContain("preact/debug");
    // The mode is production's and no other: a build asked for under another is refused, with nothing built.
    const other = build("production", "--mode", "development");
    expect(other.status).not.toBe(0);
    expect(other.stderr).toContain("the build has one mode, production");
    expect(listFiles(other.dir)).toEqual([]);
  }, 120000);

  // PR2 of the residual round: the configuration's own NODE_ENV is not the
  // last word. Where the caller's NODE_ENV is unset, as it is for a plain
  // `npm run build`, Vite sets it to development after the configuration has
  // run if VITE_USER_NODE_ENV says so, and fills that variable itself from a
  // NODE_ENV line of an env file. So the build looks again once Vite has
  // resolved it, and refuses what would not be production's, with nothing built.
  it("aBuildThatWouldNotBeProductionsIsRefused", () => {
    const id = JSON.parse(readText(out + "/build.json")).bundle;
    const turned = buildUnder({ NODE_ENV: undefined, VITE_USER_NODE_ENV: "development" });
    expect(turned.status).not.toBe(0);
    expect(turned.stderr).toContain("the build has one mode, production");
    expect(listFiles(turned.dir)).toEqual([]);
    // Where the caller's NODE_ENV is set, Vite leaves that variable unread, and the build is the one build.
    const kept = buildUnder({ NODE_ENV: "test", VITE_USER_NODE_ENV: "development" });
    expect(kept.status, kept.stderr).toBe(0);
    expect(stamp(kept.dir).bundle).toBe(id);
  }, 120000);

  // The look plan's Review Focus 5: the gallery is a test's entry, built by
  // its own configuration (e2e/gallery), and nothing of it is in what John
  // is served: not its mark, not its attribute, not a file, and neither the
  // project's configuration nor its page names it.
  it("theBundleHoldsNothingOfTheGallery", () => {
    expect(count(js, "inbox-look-gallery")).toBe(0);
    expect(count(js, "data-gallery")).toBe(0);
    expect(listFiles(out).filter((f) => f.includes("gallery"))).toEqual([]);
    expect(readText("vite.config.ts")).not.toContain("gallery");
    expect(readText("index.html")).not.toContain("gallery");
  });
});
