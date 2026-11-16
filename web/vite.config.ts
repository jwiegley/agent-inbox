// The one configuration of the build (Vite) and of the unit tests (Vitest).
// There is no server and no preview block: nothing serves the client but the gateway.
import { resolve } from "node:path";
import preact from "@preact/preset-vite";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { stamp } from "./scripts/stamp.mjs";

// Stamps the output after each rebuild of `npm run watch`. `npm run build`
// stamps once, by its own script, so a build that is not watching is left alone.
function inboxStamp(): Plugin {
  let outDir = "dist";
  return {
    name: "inbox-stamp",
    apply: "build",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle(error) {
      if (this.meta.watchMode && error === undefined) stamp(outDir);
    },
  };
}

export default defineConfig({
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
      // The worker's entry joins this object; nothing else names an entry.
      input: { main: "index.html" },
      // Every emitted file lies flat in assets/ under a name of the gateway's form.
      output: {
        entryFileNames: "assets/[name]-[hash].js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
      },
    },
  },
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    testTimeout: 20000,
  },
});
