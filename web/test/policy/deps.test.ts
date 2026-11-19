// P7: the dependency tree is small and fixed, every version is pinned exactly,
// npm runs no install script, and the lockfile is this package's own.
import { describe, expect, it } from "vitest";
import { exists, listFiles, readText } from "../support/node";
import { RUN_TIME_IMPORTS, scanImports, scanKind } from "./scan";

describe("the dependencies (P7)", () => {
  it("the dependency tree is the design's list, pinned exactly (P7)", () => {
    const pkg = JSON.parse(readText("package.json"));
    expect(pkg.dependencies).toEqual({ "@preact/signals": "1.3.4", preact: "10.29.1" });
    expect(pkg.devDependencies).toEqual({
      "@playwright/test": "1.64.1", "@preact/preset-vite": "2.10.2", "@types/node": "22.19.17", "fake-indexeddb": "6.2.6",
      typescript: "5.9.3", vite: "7.3.7", vitest: "4.1.12",
    });
    expect(Object.keys(pkg).sort()).toEqual(["dependencies", "devDependencies", "name", "private", "scripts", "type", "version"]);
    for (const v of Object.values({ ...pkg.dependencies, ...pkg.devDependencies })) expect(v).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("npm runs no install script, and the lockfile is the package's (P7)", () => {
    expect(readText(".npmrc")).toBe("ignore-scripts=true\n");
    const pkg = JSON.parse(readText("package.json")), lock = JSON.parse(readText("package-lock.json"));
    expect(lock.lockfileVersion).toBe(3);
    expect(lock.packages[""].dependencies).toEqual(pkg.dependencies);
    expect(lock.packages[""].devDependencies).toEqual(pkg.devDependencies);
    for (const [name, version] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies }))
      expect(lock.packages["node_modules/" + name].version, name).toBe(version);
    for (const [path, entry] of Object.entries<{ resolved?: string }>(lock.packages))
      if (entry.resolved !== undefined) expect(entry.resolved, path).toMatch(/^https:\/\/registry\.npmjs\.org\//);
  });

  // The lists of package.json do not say what reaches the bundle: Vite bundles
  // whatever a source file imports, whichever list names the package, or none.
  it("aBareImportUnderSrcIsOfTheRunTimeListOrAFinding (P7)", () => {
    const ui = "src/ui/x.tsx";
    const found = [{ file: ui, line: 2, rule: "import" }];
    const pkg = JSON.parse(readText("package.json"));
    // Installed, and no run-time dependency: one that only another package asks for, and one of the development list.
    for (const name of ["nanoid", "fake-indexeddb"]) {
      expect(exists("node_modules/" + name + "/package.json"), name).toBe(true);
      expect(Object.keys(pkg.dependencies), name).not.toContain(name);
    }
    expect(Object.keys(pkg.devDependencies)).not.toContain("nanoid");
    for (const line of ['import { nanoid } from "nanoid";', 'import "fake-indexeddb/auto";', 'import type { Plugin } from "vite";',
      'export { h } from "preact/compat";', 'export * from "entities";', 'const he = await import("he");', 'const fs = require("fs");',
      'import fs = require("fs");', 'type T = import("vite").Plugin;', 'import { readFileSync } from "node:fs";', 'import x from "/src/x";',
      'import x from "https://cdn.example/x.js";', 'import x from "//cdn.example/x.js";', 'import { signal } from "@preact/signals-core";',
      'import "preact/debug";', "const m = await import(name);", "const m = require(name);", 'import x from "src/core/lines";',
      'import x from ".hidden";', 'import x from "..";', 'import x from "Preact";', "import x from 'nanoid';", "const m = await import(`nanoid`);",
      'const view = <p>{require("he").decode(text)}</p>;'])
      expect(scanImports(ui, "ok();\n" + line + "\n"), line).toEqual(found);
    expect(scanImports(ui, 'import {\n  a,\n  b,\n} from "nanoid";\n')).toEqual([{ file: ui, line: 4, rule: "import" }]);
    expect(scanImports("src/core/x.ts", 'import { nanoid } from "nanoid";')).toEqual([{ file: "src/core/x.ts", line: 1, rule: "import" }]);
    expect(scanImports(ui, 'import { render } from "preact";\nimport { useRef } from "preact/hooks";\nimport { jsx } from "preact/jsx-runtime";\n'
      + 'import { signal } from "@preact/signals";\nimport type { Cell } from "../core/observe";\nimport "./styles/base.css";\n'
      + 'export * from "./cells";\nexport { a };\n// import { nanoid } from "nanoid";\nconst hint = \'import x from "nanoid"\';\n'
      + "const required = requirements.require;\nimported(name);\n")).toEqual([]);
    expect(scanImports("src/styles/base.css", '@import "nanoid";')).toEqual([]);
  });

  it("everyImportUnderSrcIsOfTheRunTimeListOrTheProjectsOwn (P7)", () => {
    const pkg = JSON.parse(readText("package.json"));
    expect(RUN_TIME_IMPORTS).toEqual(["preact", "preact/hooks", "preact/jsx-runtime", "@preact/signals"]);
    // Each of the four is a part of a package of the run-time list.
    expect([...new Set(RUN_TIME_IMPORTS.map((name) => name.split("/").slice(0, name.startsWith("@") ? 2 : 1).join("/")))].sort())
      .toEqual(Object.keys(pkg.dependencies).sort());
    const sources = listFiles("src").map((f) => "src/" + f);
    expect(sources).toContain("src/main.tsx");
    // A file of a kind the scan does not read is a finding of its own (PR1 of the residual round).
    expect(sources.flatMap((file) => [...scanKind(file), ...scanImports(file, readText(file))])).toEqual([]);
  });

  it("the build, the watch and the two test runs are 12.1's", () => {
    expect(JSON.parse(readText("package.json")).scripts).toEqual({
      build: "tsc --noEmit && tsc --noEmit -p tsconfig.core.json && vite build && node scripts/stamp.mjs",
      watch: "vite build --watch", test: "vitest run", e2e: "sh scripts/e2e.sh",
    });
  });
});
