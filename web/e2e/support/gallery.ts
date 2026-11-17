// The gallery's build, for Node only: the tests and Playwright's setup. The
// gallery is built by its own configuration into a directory the caller
// names; dist/ is never touched, and nothing here serves anything.
import { nodePath, run, webRoot } from "../../test/support/node";

// Vite's arguments for a build of the gallery into `outDir`, run from web/.
// Vite says nothing of a build that goes well and names what stopped one
// that did not: silent, it would leave a failed build with no cause to throw.
export function galleryBuildArgs(outDir: string): string[] {
  return ["node_modules/vite/bin/vite.js", "build", "--config", "e2e/gallery/vite.config.ts", "--outDir", outDir, "--emptyOutDir", "--logLevel", "error"];
}

// Builds the gallery into `outDir` with the running Node, from web/. A build
// that does not end with status 0 is thrown, with its status and what it wrote.
export function buildGallery(outDir: string): void {
  const done = run(nodePath, galleryBuildArgs(outDir), { cwd: webRoot });
  if (done.status !== 0) throw new Error("the gallery's build ended with status " + String(done.status) + "\n" + done.stdout + done.stderr);
}
