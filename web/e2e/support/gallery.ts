// The gallery's build, and its serving to a test's page. The gallery is built
// by its own configuration into a directory the caller names; dist/ is never
// touched. No server serves it: openGallery hands its files to the page by
// interception, under the gateway's own origin and the gateway's own headers,
// so that the gallery runs under the policy the app runs under. This file is
// for Node only (the tests and Playwright's setup and specs), and takes of
// Playwright nothing but a type.
import { extname, join } from "node:path";
import type { Page } from "@playwright/test";
import { listFiles, nodePath, readText, run, webRoot } from "../../test/support/node";
import { readEnv } from "./env";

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

// The path of the gallery's document under the gateway's origin, which the
// gateway itself does not answer: every path under /__gallery/ is the tests'.
export const GALLERY_PATH = "/__gallery/index.html";
// The built document, and the directory of its files, under the directory of the build.
const DOCUMENT = "e2e/gallery/index.html";
const ASSETS = "assets";
// The mark of the gallery's page, on its main element (e2e/gallery/states.tsx).
const DRAWN = '[data-gallery="inbox-look-gallery"]';

// The headers of the gateway's own page that the gallery's files are handed
// to the browser with: the policy, and the four beside it (the design, 6.1).
const KEPT: readonly string[] = ["content-security-policy", "x-content-type-options", "referrer-policy", "cross-origin-opener-policy", "cross-origin-resource-policy"];
// The type of each kind of file the gallery's build emits.
const TYPES: Readonly<Record<string, string>> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };

// The five headers as the gateway of `origin` sent them with its page. They
// are read once for a worker: a run has one gateway, which sends the same.
let kept: { origin: string; headers: Record<string, string> } | null = null;
// The pages whose requests for the gallery are already answered here.
const routed = new WeakSet<Page>();

// The type of a file the gallery's build emitted; a file of another kind is thrown, since nothing here knows how to serve it.
function typeOf(file: string): string {
  const type = TYPES[extname(file)];
  if (type === undefined) throw new Error("the gallery's build emitted " + file + ", of a kind that is not served");
  return type;
}

// The gateway's own five headers, from its answer to `GET /`.
async function gatewayHeaders(page: Page, origin: string): Promise<Record<string, string>> {
  if (kept !== null && kept.origin === origin) return kept.headers;
  const index = await page.request.get(origin + "/");
  if (index.status() !== 200) throw new Error("the gateway answered GET / with " + String(index.status()));
  const sent = index.headers(), headers: Record<string, string> = {};
  for (const name of KEPT) {
    const value = sent[name];
    if (value === undefined) throw new Error("the gateway's page came without " + name);
    headers[name] = value;
  }
  kept = { origin, headers };
  return headers;
}

// Answers the page's requests for the gallery from the build: every path
// under /__gallery/ with the built document, and /assets/<name>, for each file
// the build emitted and for no other, with that file; each with the gateway's
// five headers and its own type. Every other request goes to the gateway.
async function route(page: Page, origin: string, galleryDir: string, headers: Record<string, string>): Promise<void> {
  const fulfil = async (asks: (path: string) => boolean, file: string): Promise<void> => {
    const type = typeOf(file), path = join(galleryDir, file);
    await page.route((url) => url.origin === origin && asks(url.pathname), (asked) => asked.fulfill({
      status: 200, headers: { ...headers, "content-type": type, "cache-control": "no-store" }, body: readText(path),
    }));
  };
  await fulfil((path) => path.startsWith("/__gallery/"), DOCUMENT);
  for (const name of listFiles(join(galleryDir, ASSETS))) await fulfil((path) => path === "/" + ASSETS + "/" + name, ASSETS + "/" + name);
}

// Opens the gallery in `page`: the whole of it, or the one state `state`
// names, in the system's scheme or in `theme`. It returns once the gallery's
// main element is drawn. The page asks the gateway for nothing of it.
export async function openGallery(page: Page, p: { state?: string; theme?: "light" | "dark" } = {}): Promise<void> {
  const env = readEnv();
  if (!routed.has(page)) {
    await route(page, env.origin, env.galleryDir, await gatewayHeaders(page, env.origin));
    routed.add(page);
  }
  const query = new URLSearchParams();
  if (p.state !== undefined) query.set("state", p.state);
  if (p.theme !== undefined) query.set("theme", p.theme);
  const asked = query.toString();
  await page.goto(env.origin + GALLERY_PATH + (asked === "" ? "" : "?" + asked));
  await page.locator(DRAWN).waitFor();
}

// The states of the gallery, in their order, as the open gallery's own index
// lists them: each state's id, its component, and whether it is a page.
export async function galleryStates(page: Page): Promise<{ id: string; component: string; page: boolean }[]> {
  return page.locator("ul[data-gallery-index] > li").evaluateAll((items) => items.map((item) => ({
    id: item.getAttribute("data-id") ?? "", component: item.getAttribute("data-component") ?? "", page: item.getAttribute("data-page") === "true",
  })));
}
