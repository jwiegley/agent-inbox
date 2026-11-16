// The bundle id and build.json (9.3), by the rules the gateway reads too (G8).
import { afterEach, describe, expect, it } from "vitest";
import { stamp } from "../scripts/stamp.mjs";
import { exists, readText, removeDir, tempDir, writeText } from "./support/node";

const TOKEN = "__INBOX_BUNDLE_ID__";
const INDEX = '<meta name="inbox-bundle" content="__INBOX_BUNDLE_ID__">\n';
const FIRST_ID = "88427208094786d9e234224c94817667b63b7a045184ae3ccae23e5c28b15bfa";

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
    const stamped = stamp(dir);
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
    const stamped = stamp(dir);
    expect(stamped.bundle).toBe("ceef8323237fc0f7c916c13979c98c9e5c451b29b4163f44ac274a382ed549e9");
    expect(stamped.files).toEqual(["/assets/a.js", "/assets/b.css"]);
    expect(readText(dir + "/sw.js")).toBe('const BUNDLE="ceef8323237fc0f7c916c13979c98c9e5c451b29b4163f44ac274a382ed549e9";\n');
  });

  it("stamping refuses a build already stamped, an index without the token, and one with two", () => {
    const twice = build();
    stamp(twice);
    const first = readText(twice + "/build.json");
    expect(() => stamp(twice)).toThrow();
    expect(readText(twice + "/build.json")).toBe(first);

    const none = build();
    writeText(none + "/index.html", "<p>\n");
    expect(() => stamp(none)).toThrow();
    expect(exists(none + "/build.json")).toBe(false);

    const two = build();
    writeText(two + "/index.html", INDEX + INDEX);
    expect(() => stamp(two)).toThrow();
    expect(exists(two + "/build.json")).toBe(false);
    expect(readText(two + "/index.html")).toBe(INDEX + INDEX);

    const worker = build();
    writeText(worker + "/sw.js", "const BUNDLE=1;\n");
    expect(() => stamp(worker)).toThrow();
    expect(exists(worker + "/build.json")).toBe(false);
    expect(readText(worker + "/index.html")).toBe(INDEX);
  });

  it("one byte changes the id", () => {
    const dir = build();
    writeText(dir + "/assets/a.js", "console.log(2);\n");
    const { bundle } = stamp(dir);
    expect(bundle).toMatch(/^[0-9a-f]{64}$/);
    expect(bundle).not.toBe(FIRST_ID);
  });

  it("aFileOutOfTheGatewaysFormStopsTheStamp", () => {
    const outOfForm = [
      "assets/sub/a.js", "assets/a.js.map", "assets/a.svg", "assets/-a.js", "assets/a b.js",
      "other/a.js", "a.js", "icons/sub/i.png", "assets/" + "a".repeat(126) + ".js",
    ];
    expect(outOfForm.at(-1)?.slice("assets/".length).length).toBe(129);
    for (const path of outOfForm) {
      const dir = build();
      writeText(dir + "/" + path, "x\n");
      expect(() => stamp(dir), path).toThrow("/" + path);
      expect(exists(dir + "/build.json"), path).toBe(false);
      expect(readText(dir + "/index.html"), path).toContain(TOKEN);
    }

    const dir = build();
    writeText(dir + "/icons/icon-192.png", "png\n");
    writeText(dir + "/manifest.webmanifest", "{}\n");
    expect(stamp(dir).files).toEqual(["/assets/a.js", "/assets/b.css", "/icons/icon-192.png", "/manifest.webmanifest"]);
  });
});
