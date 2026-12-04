// The one configuration of the build (Vite) and of the unit tests (Vitest).
// There is no server and no preview block: nothing serves the client but the gateway.
import { resolve } from "node:path";
import preact from "@preact/preset-vite";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { stamp } from "./scripts/stamp.mjs";

// Stamps the output after each rebuild of `npm run watch`. `npm run build`
// stamps once, by its own script, so a build that is not watching is left alone.
//
// It is also where the build looks at what Vite resolved (see the pin below):
// a build that is not production's, by Vite's own word or by NODE_ENV as it
// stands after resolution, is refused before anything is built.
function inboxStamp(): Plugin {
  let outDir = "dist";
  return {
    name: "inbox-stamp",
    apply: "build",
    configResolved(config) {
      if (config.command === "build" && !(config.isProduction && process.env.NODE_ENV === "production"))
        throw new Error("the build has one mode, production: NODE_ENV came to " + String(process.env.NODE_ENV));
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle(error) {
      if (this.meta.watchMode && error === undefined) stamp(outDir);
    },
  };
}

// The build is one build (P5 of the closing wave's rulings): `npm run build`
// and `npm run watch` give the bundle of the mode production whatever the
// caller's NODE_ENV holds. Under any other value Vite and the Preact preset
// build another bundle, with preact/debug in it, than the one the policy
// tests scan. So a build sets NODE_ENV itself, before Vite and the plugins
// read it, and refuses any mode but production's. That is not the last word:
// where the caller's NODE_ENV was unset, Vite sets it to development after
// this function has run if VITE_USER_NODE_ENV says so, a variable it also
// fills from a NODE_ENV line of an env file. So the plugin above refuses a
// build that Vite did not resolve as production's. The tests are no build:
// Vitest reads this file as a server would, and its NODE_ENV stays its own.
export default defineConfig(({ command, mode }) => {
  if (command === "build") {
    if (mode !== "production") throw new Error("the build has one mode, production: not " + mode);
    process.env.NODE_ENV = "production";
  }
  return {
    plugins: [
      preact({ devToolsEnabled: false, prefreshEnabled: false, reactAliasesEnabled: false }),
      inboxStamp(),
    ],
    build: {
      target: "es2022",
      modulePreload: { polyfill: false },
      assetsInlineLimit: 0,
      sourcemap: false,
      rollupOptions: {
        // The page and the worker; nothing else names an entry.
        input: { main: "index.html", sw: "src/sw.ts" },
        // Every emitted file lies flat in assets/ under a name of the gateway's form, but the
        // worker, which is /sw.js at the root: its scope is the origin, and its name never changes.
        output: {
          entryFileNames: (chunk) => (chunk.name === "sw" ? "sw.js" : "assets/[name]-[hash].js"),
          chunkFileNames: "assets/[name]-[hash].js",
          assetFileNames: "assets/[name]-[hash][extname]",
        },
      },
    },
    test: {
      environment: "node",
      include: ["test/**/*.test.ts"],
      testTimeout: 20000,
      // Eight workers, by the configuration and not by a flag. Ruling P4 of
      // W4's fix wave set four: at Vitest's default count, one for each
      // core, the suite failed by 20 s timeouts on a loaded machine, 1 to 7
      // a run and different tests each time. What starved it was the tests'
      // own `settle`, which turned the loop until the garbage collector ran
      // after every signed request (test/support/clock.ts, fe41d50b). With
      // that gone the suite passes whole at every count, measured on
      // 2026-12-04 on hera's 32 cores at a load of 13 to 30, the other
      // builders at work: 25 to 28 s at four workers, 14 to 26 s at eight,
      // 17 to 19 s at one for each core. The time is each worker's reading
      // of the sources now, not the tests: one for each core spends some
      // six times the processor of eight for two seconds, and its slowest
      // case, which runs the compiler, took 10 s of the 20. So eight: most
      // of the gain, and the machine left to whoever else builds on it.
      // The limit above is not raised to hide a starved test: one that
      // times out is run again alone and named.
      maxWorkers: 8,
    },
  };
});
