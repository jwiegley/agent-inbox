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
      // Four workers, by the configuration and not by a flag (ruling P4 of
      // W4's fix wave): at Vitest's default count, one for each core, the
      // suite starves on a loaded machine and fails by 20 s timeouts, 1 to 7
      // a run and different tests each time; at four it passes whole. So
      // `npm test` says what the code is. The limit above is not raised to
      // hide a starved test: one that times out is run again alone and named.
      maxWorkers: 4,
    },
  };
});
