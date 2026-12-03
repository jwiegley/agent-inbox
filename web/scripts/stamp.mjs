// The bundle id and build.json (the design's 9.3), by rules the gateway reads too.
//
// 1. The files are every regular file under the directory, each named by its
//    path from it with "/" and a leading "/", except /build.json. Each must be
//    of the gateway's form or nothing is written.
// 2. A file's hash is the SHA-256 of its bytes as the build emitted them, the
//    token still in place, as lowercase hex.
// 3. The bundle id is the SHA-256, as lowercase hex, of one line for each file,
//    "<path> <hash>" and a line feed, in ascending order of path by code unit.
// 4. The token is replaced by the id in /index.html, where it must stand
//    exactly once, and in /sw.js when that file exists, where it must stand at
//    least once.
// 5. /build.json is written last, with the paths less /index.html and /sw.js.
//
// The gateway's side is `load_bundle` and `_file` of its api/static.py, and
// the two agree. A name is of the gateway's form when it is one of the files
// at the root, or lies directly under assets/ or icons/, is spelt as NAME has
// it and ends in one of the seven extensions (the gateway's TYPES; the seventh
// is the page's own font, a WOFF2 file); so `files` holds only
// /manifest.webmanifest, /assets/<name> and /icons/<name>, each a file of
// the bundle under exactly that spelling, since the names are the
// directory's own listing. The gateway serves a link that resolves to a file
// under the root; here an entry that is neither a directory nor a regular
// file stops the stamp, so that nothing is served that the id does not cover.
// In production the gateway does not start without /index.html, /sw.js,
// /manifest.webmanifest and /build.json: a bundle without one of the first
// three is not stamped, but for those in OWED, which names none.
//
// As a program: node scripts/stamp.mjs [distDir], the default being dist.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const TOKEN = "__INBOX_BUNDLE_ID__";
const AT_THE_ROOT = ["/index.html", "/sw.js", "/manifest.webmanifest"];
// The files of AT_THE_ROOT that this build does not make yet: none. While a
// name stood here, a production gateway refused the bundle (`<name> is not a
// file of the bundle`) and the development gateway served it. A name left
// this list in the commit that first built its file, and from then on a build
// without it is not stamped; test/policy/bundle.test.ts fails while a file
// that is built is still here. /sw.js left it when the build first made its
// worker (src/sw.ts), and /manifest.webmanifest when the manifest was written
// (public/manifest.webmanifest, which the build copies as it stands). So what
// this build stamps is a bundle that a production gateway starts on.
/** @type {readonly string[]} */
export const OWED = Object.freeze([]);
const IN_A_DIRECTORY = /^\/(?:assets|icons)\/([^/]+)$/;
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const EXTENSION = /\.(?:html|js|css|json|webmanifest|png|woff2)$/;

/**
 * Every regular file under a directory, as paths from it with a leading "/".
 * Throws for an entry that is neither a directory nor a regular file: a link,
 * whatever it leads to, is no file of the bundle.
 * @param {string} directory
 * @param {string} prefix
 * @returns {string[]}
 */
function filesUnder(directory, prefix) {
  /** @type {string[]} */
  const found = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) found.push(...filesUnder(join(directory, entry.name), prefix + entry.name + "/"));
    else if (entry.isFile()) found.push(prefix + entry.name);
    else throw new Error("not stamped: " + prefix + entry.name + " is neither a directory nor a regular file");
  }
  return found;
}

/**
 * Whether the gateway would serve a file of this path.
 * @param {string} path
 * @returns {boolean}
 */
function isOfTheGatewaysForm(path) {
  if (AT_THE_ROOT.includes(path)) return true;
  const name = IN_A_DIRECTORY.exec(path)?.[1];
  return name !== undefined && NAME.test(name) && EXTENSION.test(name);
}

/**
 * @param {string | Uint8Array} data
 * @returns {string}
 */
function sha256Hex(data) {
  return createHash("sha256").update(data).digest("hex");
}

/**
 * How many times the token stands in a text.
 * @param {string} text
 * @returns {number}
 */
function tokens(text) {
  return text.split(TOKEN).length - 1;
}

/**
 * Stamps a build: computes the bundle id, puts it where the token stands and
 * writes build.json. Throws, with nothing written, when a rule is broken.
 * `owed` names the files at the root that the build may still lack (OWED);
 * /index.html is owed by no build. What was owed and is not there is returned.
 * @param {string} distDir
 * @param {readonly string[]} [owed]
 * @returns {{ bundle: string, files: string[], owed: string[] }}
 */
export function stamp(distDir, owed = OWED) {
  if (statSync(distDir, { throwIfNoEntry: false })?.isDirectory() !== true) throw new Error("not stamped: " + distDir + " is not a directory");
  const paths = filesUnder(distDir, "/").filter((path) => path !== "/build.json").sort();
  for (const path of paths) {
    if (!isOfTheGatewaysForm(path)) throw new Error("not stamped: " + path + " is not a file the gateway serves");
  }
  const absent = AT_THE_ROOT.filter((path) => !paths.includes(path));
  for (const path of absent) {
    if (path === "/index.html" || !owed.includes(path)) throw new Error("not stamped: there is no " + path);
  }

  const lines = paths.map((path) => path + " " + sha256Hex(readFileSync(join(distDir, path))) + "\n");
  const bundle = sha256Hex(lines.join(""));

  const index = readFileSync(join(distDir, "index.html"), "utf8");
  if (tokens(index) !== 1) throw new Error("not stamped: /index.html holds the token " + tokens(index) + " times, not once");
  const worker = paths.includes("/sw.js") ? readFileSync(join(distDir, "sw.js"), "utf8") : undefined;
  if (worker !== undefined && tokens(worker) === 0) throw new Error("not stamped: /sw.js does not hold the token");

  writeFileSync(join(distDir, "index.html"), index.replaceAll(TOKEN, bundle));
  if (worker !== undefined) writeFileSync(join(distDir, "sw.js"), worker.replaceAll(TOKEN, bundle));
  const files = paths.filter((path) => path !== "/index.html" && path !== "/sw.js");
  writeFileSync(join(distDir, "build.json"), JSON.stringify({ bundle, files }) + "\n");
  return { bundle, files, owed: absent };
}

const program = process.argv[1];
if (program !== undefined && realpathSync(program) === fileURLToPath(import.meta.url)) {
  const stamped = stamp(process.argv[2] ?? "dist");
  // Said before the id, which stays the last line, of a bundle that is the development gateway's alone. Nothing
  // is owed now (OWED), so no build says it: it would be said again from the day a name entered that list.
  if (stamped.owed.length > 0) console.error("not yet whole: a production gateway asks also for " + stamped.owed.join(" and "));
  console.log("stamped " + stamped.bundle);
}
