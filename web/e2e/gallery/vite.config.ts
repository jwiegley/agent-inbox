// The gallery's own build: a second entry, for the tests alone. The project's
// vite.config.ts does not name it and `npm run build` never makes it:
// e2e/support/gallery.ts runs this configuration, into a directory the caller
// names, and dist/ is never touched. The root is web/, so the built document
// is <outDir>/e2e/gallery/index.html and its files lie under <outDir>/assets/.
// There is no stamp: the gallery has no bundle id, no build.json, no worker,
// and no manifest or icon of the app's.
//
// What draws the components is the app's: the Preact plugin's options and the
// build's target, preload, inlining and source maps are those of the
// project's vite.config.ts, and a change there is made here too.
import { resolve } from "node:path";
import preact from "@preact/preset-vite";
import { defineConfig } from "vite";

export default defineConfig(({ command }) => {
  // As the project's build does: the components are built as production's
  // whatever the caller's NODE_ENV holds (Vitest sets it to "test"), so the
  // gallery draws them by the code John's bundle draws them by. Under another
  // value they would be built for development, each element carrying its
  // source's path on this machine and its line.
  if (command === "build") process.env.NODE_ENV = "production";
  return {
    root: resolve(import.meta.dirname, "../.."),
    // The root's public/ is the app's: its manifest and its icons, which the
    // project's build copies into the bundle. The gallery is no installable
    // app and links neither, so nothing of that directory is copied here.
    publicDir: false,
    plugins: [preact({ devToolsEnabled: false, prefreshEnabled: false, reactAliasesEnabled: false })],
    build: {
      target: "es2022",
      modulePreload: { polyfill: false },
      assetsInlineLimit: 0,
      sourcemap: false,
      rollupOptions: { input: "e2e/gallery/index.html" },
    },
  };
});
