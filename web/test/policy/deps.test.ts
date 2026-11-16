// P7: the dependency tree is small and fixed, every version is pinned exactly,
// npm runs no install script, and the lockfile is this package's own.
import { describe, expect, it } from "vitest";
import { readText } from "../support/node";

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

  it("the build, the watch and the two test runs are 12.1's", () => {
    expect(JSON.parse(readText("package.json")).scripts).toEqual({
      build: "tsc --noEmit && tsc --noEmit -p tsconfig.core.json && vite build && node scripts/stamp.mjs",
      watch: "vite build --watch", test: "vitest run", e2e: "sh scripts/e2e.sh",
    });
  });
});
