// The bundle that the run's gateway serves, replaced by a test and put back.
// The gateway serves the directory `readEnv().webRoot`, a copy of the build
// that the global setup made under the run's state directory, and looks each
// file up as it is asked; so a test serves another bundle by replacing that
// directory's files, and web/dist is never changed. The other bundle is a
// second build of the same sources, made once in a run, which differs from
// the first in one file's name and one comment, and so in its id. A test
// that serves it ends by `backToFirstBundle`, in a `finally`: every spec
// after it stands on the first.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Page } from "@playwright/test";
import { stamp } from "../../scripts/stamp.mjs";
import { listFiles, nodePath, run, webRoot } from "../../test/support/node";
import { expect, paced, WORKER_WAIT_MS } from "../fixtures";
import { readEnv } from "./env";
import { readyWithin } from "./worker";

// The build's list, which names its bundle, and the client's own build.
const LIST = "build.json";
const DIST = join(webRoot, "dist");
// The second bundle's directory under the run's state directory, and the same while it is being made.
const SECOND = "web-second";
const MAKING = SECOND + ".making";
// The one script of the page, as the build names it; what the second bundle adds to its name, and to its text.
const MAIN = /^assets\/main-[^/]+\.js$/;
const SECOND_SUFFIX = "-2.js";
const SECOND_LINE = "/* second bundle */\n";
// How long the gateway has to serve a list that was just written, which it reads at the next request.
const SERVED_WAIT_MS = 15_000;

// The bundle that the list of the directory `dir` names.
function bundleIn(dir: string): string {
  const list: unknown = JSON.parse(readFileSync(join(dir, LIST), "utf8"));
  const bundle: unknown = typeof list === "object" && list !== null ? Reflect.get(list, "bundle") : undefined;
  if (typeof bundle !== "string") throw new Error(join(dir, LIST) + " names no bundle");
  return bundle;
}

// A second bundle of the same sources, made once in a run: its directory,
// under the run's state directory, and its id. The project is built as
// `npm run build` builds it, into a directory of its own, which leaves the
// token in place; the page's one script, `assets/main-<hash>.js`, is renamed
// to `assets/main-<hash>-2.js`, the line `/* second bundle */` is appended
// to it, and its name is replaced in that directory's index; and the
// directory is stamped. It is made beside its place and moved there whole,
// so a second caller finds it made or not at all.
export function secondBundle(): { dir: string; bundle: string } {
  const env = readEnv(), dir = join(env.stateDir, SECOND);
  if (existsSync(join(dir, LIST))) return { dir, bundle: bundleIn(dir) };
  const making = join(env.stateDir, MAKING);
  rmSync(making, { recursive: true, force: true });
  // Vite says nothing of a build that goes well and names what stopped one that did not.
  const built = run(nodePath, ["node_modules/vite/bin/vite.js", "build", "--outDir", making, "--emptyOutDir", "--logLevel", "error"], { cwd: webRoot });
  if (built.status !== 0) throw new Error("the second bundle's build ended with status " + String(built.status) + "\n" + built.stdout + built.stderr);
  const mains = listFiles(making).filter((file) => MAIN.test(file));
  const [main] = mains;
  if (main === undefined || mains.length !== 1) throw new Error("the build holds " + String(mains.length) + " scripts named assets/main-<hash>.js, not one");
  const renamed = main.slice(0, -".js".length) + SECOND_SUFFIX;
  const script = readFileSync(join(making, main), "utf8");
  writeFileSync(join(making, renamed), script + (script.endsWith("\n") ? "" : "\n") + SECOND_LINE);
  rmSync(join(making, main));
  const index = readFileSync(join(making, "index.html"), "utf8");
  if (index.split("/" + main).length !== 2) throw new Error("the build's index does not name /" + main + " once");
  writeFileSync(join(making, "index.html"), index.replace("/" + main, "/" + renamed));
  const stamped = stamp(making);
  renameSync(making, dir);
  return { dir, bundle: stamped.bundle };
}

// The file `file` of the directory `from`, put into the served directory whole: written beside its place under a
// name that the gateway serves nothing by, and moved there, so that a request finds the file as it was or as it is.
function put(from: string, served: string, file: string): void {
  const beside = join(served, file + ".new");
  mkdirSync(dirname(beside), { recursive: true });
  writeFileSync(beside, readFileSync(join(from, file)));
  renameSync(beside, join(served, file));
}

// The bundle that the run's gateway names now, null where its list could not be read.
async function servedBundle(): Promise<string | null> {
  try {
    const answer = await fetch(readEnv().origin + "/" + LIST, { signal: AbortSignal.timeout(SERVED_WAIT_MS) });
    const list: unknown = answer.status === 200 ? await answer.json() : null;
    const bundle: unknown = typeof list === "object" && list !== null ? Reflect.get(list, "bundle") : null;
    return typeof bundle === "string" ? bundle : null;
  } catch {
    return null;
  }
}

// The run's gateway serves the bundle of the directory `dir` from now on:
// that directory's files are copied over the served one's, its list last,
// what the served directory holds beyond them is removed, and the gateway's
// own `GET /build.json` is awaited until it names that bundle. A page that
// was loaded before stays the bundle it is until its next load.
export async function serveBundle(dir: string): Promise<void> {
  const served = readEnv().webRoot, wanted = bundleIn(dir), files = listFiles(dir);
  if (!files.includes(LIST)) throw new Error(dir + " holds no " + LIST);
  for (const file of files) if (file !== LIST) put(dir, served, file);
  put(dir, served, LIST);
  for (const file of listFiles(served)) if (!files.includes(file)) rmSync(join(served, file));
  await expect.poll(servedBundle, { message: "the bundle that the gateway's build.json names", timeout: SERVED_WAIT_MS }).toBe(wanted);
}

// The run's gateway serves the client's own build again, the bundle the run began with.
export function serveFirstBundle(): Promise<void> {
  return serveBundle(DIST);
}

// In the page: the content of the index's `inbox-bundle` meta, null where the page holds none.
function bundleMeta(): string | null {
  return document.querySelector('meta[name="inbox-bundle"]')?.getAttribute("content") ?? null;
}

// The bundle of the page as it stands: the content of its `inbox-bundle` meta. A page that holds none is thrown.
export async function bundleOf(page: Page): Promise<string> {
  const bundle = await page.evaluate(bundleMeta);
  if (bundle === null) throw new Error("the page at " + page.url() + " holds no inbox-bundle meta");
  return bundle;
}

interface Standing { bundle: string | null; coming: boolean; caches: string[] }

// In the page: its document registers no worker from here on, and every
// registration of a worker that the origin has is removed, their number
// given back.
//
// The document is kept from registering first. The page registers its
// worker at the end of its start (src/main.tsx), after its database and its
// session, and a test may ask this of a page whose document has only just
// come: the page's start then registers behind the removal. In Chromium a
// registration made while the removed one still has its page brings the
// removed one back whole, with the worker that was active and the worker
// that waited: the page that is loaded next is under the old worker at
// once, a worker of the other bundle waits beside it, and that bundle's
// cache stands (the whole run of 2026-11-28, in chromium-desktop,
// aPageIsBroughtBackToTheFirstBundle; seen again two times of two with the
// page's own registration held back until the removal had ended, where in
// six loads left alone it came 1 ms to 7 ms before the removal). So the
// document's `register` is replaced by one that asks the browser for
// nothing and never settles: a registration that the page's start has made
// by then stands in front of the removal, which takes it too, and one that
// it makes after is none. The load that follows leaves the document, and
// the page that comes registers as it always does.
export async function unregistered(): Promise<number> {
  if (!("serviceWorker" in navigator)) return 0;
  const container = navigator.serviceWorker;
  container.register = () => new Promise<ServiceWorkerRegistration>(() => undefined);
  const registrations = await container.getRegistrations();
  for (const registration of registrations) await registration.unregister();
  return registrations.length;
}

// In the page: whether a worker controls it.
function controlled(): boolean {
  return "serviceWorker" in navigator && navigator.serviceWorker.controller !== null;
}

// In the page: its bundle, whether a worker of another build is on its way,
// and the caches that the origin keeps. The page's registration is first
// asked to look for the worker that is served, and one that installs for it
// is awaited to the end of its install, `within` ms at the most.
async function standing(within: number): Promise<Standing> {
  const bundle = document.querySelector('meta[name="inbox-bundle"]')?.getAttribute("content") ?? null;
  let coming = false;
  const registration = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
  if (registration !== undefined) {
    await registration.update().catch(() => undefined);
    const installing = registration.installing;
    if (installing !== null) {
      await new Promise<void>((settled) => {
        const late = setTimeout(settled, within);
        const look = (): void => {
          if (installing.state === "installing") return;
          clearTimeout(late);
          installing.removeEventListener("statechange", look);
          settled();
        };
        installing.addEventListener("statechange", look);
        look();
      });
    }
    coming = registration.installing !== null || registration.waiting !== null;
  }
  return { bundle, coming, caches: await caches.keys() };
}

// In the page: a pointer moves over it, which is an input of John's.
function touched(): void {
  document.dispatchEvent(new Event("pointermove"));
}

// The first bundle is served again, and `page` is brought to stand on it for
// good: its `inbox-bundle` meta names the first bundle, no worker of another
// build installs or waits over it, and the origin's caches are the first
// bundle's alone, or none where the page's profile allows no worker. A test
// that served another bundle ends by this, in a `finally`.
//
// The page's worker is not waited out, it is replaced: its registration is
// removed, by a document that registers nothing after (`unregistered`); the
// page is loaded, which no worker then controls and whose own start
// registers the served worker anew; that worker is awaited until it is
// active, and the page is loaded once more, to come under it. That no worker
// controls the first of the two loads is looked at, and failed by: a page
// that one does control there is under the registration that was removed,
// come back, whose old worker is the one that `ready` names, at once, with
// another bundle's worker waiting beside it. A reload alone
// would not do. A worker that waits takes over only once the active one is
// idle, which in Chromium is 30 s after the page's last request once the
// active worker was started again; and a reload of the one controlled page
// made meanwhile was seen never to end there: the load was handed to the old
// worker as the browser stopped it for the new one (2026-11-22, Chromium of
// Playwright 1.64.1, traced by the DevTools' own worker events).
//
// Before anything else the page is told that John is at it (`touched`): a
// page that was only just loaded, or shown again, may still reload by itself
// for a bundle it hears of in the moment after (src/core/app/unseen.ts), and
// the first bundle served again is such a one to a page of the other. Under
// his hand the page reloads for nothing by itself, and is loaded by this
// helper's own loads alone.
export async function backToFirstBundle(page: Page): Promise<void> {
  await page.evaluate(touched).catch(() => undefined);
  await serveFirstBundle();
  const first = readEnv().bundle;
  const workers = await page.evaluate(unregistered);
  await paced(page);
  await page.reload();
  if (workers > 0) {
    expect(await page.evaluate(controlled), "no worker controls the page that was loaded with every registration removed").toBe(false);
    expect(await page.evaluate(readyWithin, WORKER_WAIT_MS), "the first bundle's worker became active for the page").toBe(true);
    await paced(page);
    await page.reload();
  }
  expect(await page.evaluate(standing, WORKER_WAIT_MS), "the page stands on the first bundle, with no worker of another on its way")
    .toEqual({ bundle: first, coming: false, caches: workers > 0 ? ["inbox-" + first] : [] });
}
