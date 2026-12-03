// The bundle id and build.json (9.3), by the rules the gateway reads too (G8):
// what its `load_bundle` refuses of a production bundle is refused here, each
// refusal with its reason, and what it serves is what is hashed and listed.
import { mkdirSync, symlinkSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { OWED, stamp } from "../scripts/stamp.mjs";
import { exists, readText, removeDir, tempDir, writeText } from "./support/node";

const TOKEN = "__INBOX_BUNDLE_ID__";
const INDEX = '<meta name="inbox-bundle" content="__INBOX_BUNDLE_ID__">\n';
const FIRST_ID = "88427208094786d9e234224c94817667b63b7a045184ae3ccae23e5c28b15bfa";

// What a build of three files owes a production gateway, named to stamp in
// full: the build itself owes nothing (OWED), now that it makes its worker
// and its manifest. And what a build with a worker alone owes.
const BOTH_OWED = ["/sw.js", "/manifest.webmanifest"];
const MANIFEST_OWED = ["/manifest.webmanifest"];

const made: string[] = [];

// A build of three files in a directory of its own, removed after the test.
function build(): string {
  const dir = tempDir("inbox-stamp-");
  made.push(dir);
  writeText(dir + "/index.html", INDEX);
  writeText(dir + "/assets/a.js", "console.log(1);\n");
  writeText(dir + "/assets/b.css", "body{}\n");
  return dir;
}

afterEach(() => {
  for (const dir of made.splice(0)) removeDir(dir);
});

describe("stamp (9.3)", () => {
  it("the bundle id is the SHA-256 of the sorted lines of path and file hash (9.3)", () => {
    const dir = build();
    const stamped = stamp(dir, BOTH_OWED);
    expect(stamped.bundle).toBe("88427208094786d9e234224c94817667b63b7a045184ae3ccae23e5c28b15bfa");
    expect(stamped.files).toEqual(["/assets/a.js", "/assets/b.css"]);
    expect(readText(dir + "/build.json")).toBe(
      '{"bundle":"88427208094786d9e234224c94817667b63b7a045184ae3ccae23e5c28b15bfa","files":["/assets/a.js","/assets/b.css"]}\n');
    expect(readText(dir + "/index.html")).toBe(
      '<meta name="inbox-bundle" content="88427208094786d9e234224c94817667b63b7a045184ae3ccae23e5c28b15bfa">\n');
  });

  it("a worker is hashed, stamped and left out of the files", () => {
    const dir = build();
    writeText(dir + "/sw.js", 'const BUNDLE="__INBOX_BUNDLE_ID__";\n');
    const stamped = stamp(dir, MANIFEST_OWED);
    expect(stamped.bundle).toBe("ceef8323237fc0f7c916c13979c98c9e5c451b29b4163f44ac274a382ed549e9");
    expect(stamped.files).toEqual(["/assets/a.js", "/assets/b.css"]);
    expect(readText(dir + "/sw.js")).toBe('const BUNDLE="ceef8323237fc0f7c916c13979c98c9e5c451b29b4163f44ac274a382ed549e9";\n');
  });

  it("stamping refuses a build already stamped, an index without the token, and one with two", () => {
    const twice = build();
    stamp(twice, BOTH_OWED);
    const first = readText(twice + "/build.json");
    expect(() => stamp(twice, BOTH_OWED)).toThrow("not stamped: /index.html holds the token 0 times, not once");
    expect(readText(twice + "/build.json")).toBe(first);

    const none = build();
    writeText(none + "/index.html", "<p>\n");
    expect(() => stamp(none, BOTH_OWED)).toThrow("not stamped: /index.html holds the token 0 times, not once");
    expect(exists(none + "/build.json")).toBe(false);

    const two = build();
    writeText(two + "/index.html", INDEX + INDEX);
    expect(() => stamp(two, BOTH_OWED)).toThrow("not stamped: /index.html holds the token 2 times, not once");
    expect(exists(two + "/build.json")).toBe(false);
    expect(readText(two + "/index.html")).toBe(INDEX + INDEX);

    const worker = build();
    writeText(worker + "/sw.js", "const BUNDLE=1;\n");
    expect(() => stamp(worker, MANIFEST_OWED)).toThrow("not stamped: /sw.js does not hold the token");
    expect(exists(worker + "/build.json")).toBe(false);
    expect(readText(worker + "/index.html")).toBe(INDEX);
    // The same of a whole bundle, with nothing owed.
    writeText(worker + "/manifest.webmanifest", "{}\n");
    expect(() => stamp(worker)).toThrow("not stamped: /sw.js does not hold the token");
    expect(exists(worker + "/build.json")).toBe(false);
    expect(readText(worker + "/index.html")).toBe(INDEX);
  });

  // The gateway's `_file` serves a link that resolves to a file under the
  // root, so a link that the stamp passed over would be served outside the
  // bundle id. No build of this project makes one: a link stops the stamp.
  it("aLinkIsNoFileOfTheBundle", () => {
    const outside = tempDir("inbox-stamp-outside-");
    made.push(outside);
    writeText(outside + "/x.js", "console.log(3);\n");
    const links: [string, (dir: string) => string][] = [
      ["/assets/b.js", (dir) => dir + "/assets/a.js"],       // to a file of the bundle
      ["/assets/c.js", () => outside + "/x.js"],             // out of the root
      ["/assets/d.js", (dir) => dir + "/assets/absent.js"],  // to nothing
      ["/sw.js", (dir) => dir + "/assets/a.js"],             // a root file that is a link
      ["/icons", (dir) => dir + "/assets"],                  // a directory that is a link
    ];
    for (const [path, target] of links) {
      const dir = build();
      symlinkSync(target(dir), dir + path);
      expect(() => stamp(dir), path).toThrow("not stamped: " + path + " is neither a directory nor a regular file");
      expect(exists(dir + "/build.json"), path).toBe(false);
      expect(readText(dir + "/index.html"), path).toContain(TOKEN);
    }
  });

  // The gateway's production start asks for index.html, sw.js and
  // manifest.webmanifest (and build.json, which is written here). The second
  // argument names those the build does not make yet; with none owed, a
  // bundle that is not whole is not stamped.
  it("aBundleThatIsNotWholeIsNotStamped", () => {
    const bare = build();
    expect(() => stamp(bare, [])).toThrow("not stamped: there is no /sw.js");
    writeText(bare + "/sw.js", 'const BUNDLE="__INBOX_BUNDLE_ID__";\n');
    expect(() => stamp(bare, [])).toThrow("not stamped: there is no /manifest.webmanifest");
    expect(() => stamp(bare, ["/sw.js"])).toThrow("not stamped: there is no /manifest.webmanifest");
    expect(exists(bare + "/build.json")).toBe(false);
    expect(readText(bare + "/index.html")).toBe(INDEX);
    writeText(bare + "/manifest.webmanifest", "{}\n");
    const whole = stamp(bare, []);
    expect(whole.files).toEqual(["/assets/a.js", "/assets/b.css", "/manifest.webmanifest"]);
    expect(whole.owed).toEqual([]);

    // index.html is owed by no one, whatever the list says.
    const headless = tempDir("inbox-stamp-");
    made.push(headless);
    writeText(headless + "/assets/a.js", "console.log(1);\n");
    expect(() => stamp(headless)).toThrow("not stamped: there is no /index.html");
    expect(() => stamp(headless, ["/index.html", "/sw.js", "/manifest.webmanifest"])).toThrow("not stamped: there is no /index.html");
    expect(exists(headless + "/build.json")).toBe(false);

    // What is owed and absent is told; what is owed and there is stamped like any file.
    expect(stamp(build(), BOTH_OWED).owed).toEqual(["/sw.js", "/manifest.webmanifest"]);
    const half = build();
    writeText(half + "/manifest.webmanifest", "{}\n");
    expect(stamp(half, BOTH_OWED).owed).toEqual(["/sw.js"]);

    // The build owes nothing, now that it makes its worker and its manifest:
    // with no list named, a bundle without the worker is not stamped, nor one
    // without the manifest, and nothing is written of either; a whole one is.
    expect(OWED).toEqual([]);
    const unworked = build();
    expect(() => stamp(unworked)).toThrow("not stamped: there is no /sw.js");
    expect(exists(unworked + "/build.json")).toBe(false);
    writeText(unworked + "/sw.js", 'const BUNDLE="__INBOX_BUNDLE_ID__";\n');
    expect(() => stamp(unworked)).toThrow("not stamped: there is no /manifest.webmanifest");
    expect(exists(unworked + "/build.json")).toBe(false);
    expect(readText(unworked + "/index.html")).toBe(INDEX);
    expect(readText(unworked + "/sw.js")).toContain(TOKEN);
    writeText(unworked + "/manifest.webmanifest", "{}\n");
    const full = stamp(unworked);
    expect(full.owed).toEqual([]);
    expect(full.files).toEqual(["/assets/a.js", "/assets/b.css", "/manifest.webmanifest"]);
  });

  it("aDirectoryThatIsNotThereIsNotStamped", () => {
    const dir = build();
    expect(() => stamp(dir + "/absent")).toThrow("not stamped: " + dir + "/absent is not a directory");
    expect(() => stamp(dir + "/index.html")).toThrow("not stamped: " + dir + "/index.html is not a directory");
    mkdirSync(dir + "/empty");
    expect(() => stamp(dir + "/empty")).toThrow("not stamped: there is no /index.html");
  });

  it("one byte changes the id", () => {
    const dir = build();
    writeText(dir + "/assets/a.js", "console.log(2);\n");
    const { bundle } = stamp(dir, BOTH_OWED);
    expect(bundle).toMatch(/^[0-9a-f]{64}$/);
    expect(bundle).not.toBe(FIRST_ID);
  });

  it("aFileOutOfTheGatewaysFormStopsTheStamp", () => {
    const outOfForm = [
      "assets/sub/a.js", "assets/a.js.map", "assets/a.svg", "assets/-a.js", "assets/a b.js",
      "assets/a.woff", "assets/a.ttf", "assets/a.otf",                 // a font is WOFF2 and no other kind
      "other/a.js", "a.js", "icons/sub/i.png", "assets/" + "a".repeat(126) + ".js",
    ];
    expect(outOfForm.at(-1)?.slice("assets/".length).length).toBe(129);
    for (const path of outOfForm) {
      const dir = build();
      writeText(dir + "/" + path, "x\n");
      expect(() => stamp(dir), path).toThrow("not stamped: /" + path + " is not a file the gateway serves");
      expect(exists(dir + "/build.json"), path).toBe(false);
      expect(readText(dir + "/index.html"), path).toContain(TOKEN);
    }

    const dir = build();
    writeText(dir + "/icons/icon-192.png", "png\n");
    writeText(dir + "/manifest.webmanifest", "{}\n");
    // The page's own font is a file of the build as a script and a sheet are (the Agenda look's plan, stage 1).
    writeText(dir + "/assets/inbox-sans-Bx3k9.woff2", "wOF2\n");
    expect(stamp(dir, BOTH_OWED).files).toEqual(["/assets/a.js", "/assets/b.css", "/assets/inbox-sans-Bx3k9.woff2", "/icons/icon-192.png", "/manifest.webmanifest"]);
  });
});
