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
// As a program: node scripts/stamp.mjs [distDir], the default being dist.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const TOKEN = "__INBOX_BUNDLE_ID__";
const AT_THE_ROOT = ["/index.html", "/sw.js", "/manifest.webmanifest"];
const IN_A_DIRECTORY = /^\/(?:assets|icons)\/([^/]+)$/;
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const EXTENSION = /\.(?:html|js|css|json|webmanifest|png)$/;

/**
 * Every regular file under a directory, as paths from it with a leading "/".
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
 * @param {string} distDir
 * @returns {{ bundle: string, files: string[] }}
 */
export function stamp(distDir) {
  const paths = filesUnder(distDir, "/").filter((path) => path !== "/build.json").sort();
  for (const path of paths) {
    if (!isOfTheGatewaysForm(path)) throw new Error("not stamped: " + path + " is not a file the gateway serves");
  }
  if (!paths.includes("/index.html")) throw new Error("not stamped: there is no /index.html");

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
  return { bundle, files };
}

const program = process.argv[1];
if (program !== undefined && realpathSync(program) === fileURLToPath(import.meta.url)) {
  console.log("stamped " + stamp(process.argv[2] ?? "dist").bundle);
}
