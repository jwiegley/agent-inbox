// Node for the tests: files, hashes, temporary directories and child processes.
// Nothing under src may import this file or any node: module (Task 3's scan).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";

// This file is web/test/support/node.ts.
export const webRoot: string = resolve(import.meta.dirname, "../..");
export const repoRoot: string = resolve(webRoot, "..");
export const nodePath: string = process.execPath;

// A path that is not absolute is read against webRoot.
function at(path: string): string {
  return isAbsolute(path) ? path : join(webRoot, path);
}

export function readText(path: string): string {
  return readFileSync(at(path), "utf8");
}

export function readBytes(path: string): Uint8Array {
  return new Uint8Array(readFileSync(at(path)));
}

// The text of a wire sample, test/fixtures/wire/<name>.json.
export function fixture(name: string): string {
  return readText("test/fixtures/wire/" + name + ".json");
}

// The text of a wire sample of the web client's own, test/fixtures/web/<name>.json: a shape the gateway serves that
// none of the samples copied from the native app holds.
export function webSample(name: string): string {
  return readText("test/fixtures/web/" + name + ".json");
}

// Writes the file, making the directories above it.
export function writeText(path: string, text: string): void {
  mkdirSync(dirname(at(path)), { recursive: true });
  writeFileSync(at(path), text, "utf8");
}

export function exists(path: string): boolean {
  return existsSync(at(path));
}

// Every regular file under dir, recursively, as paths relative to it with "/", sorted.
export function listFiles(dir: string): string[] {
  const found: string[] = [];
  const walk = (directory: string, prefix: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(join(directory, entry.name), prefix + entry.name + "/");
      else if (entry.isFile()) found.push(prefix + entry.name);
    }
  };
  walk(at(dir), "");
  return found.sort();
}

export function tempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function removeDir(path: string): void {
  rmSync(at(path), { recursive: true, force: true });
}

export function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

// Runs a program to its end. A non-zero status is returned, never thrown;
// a program that could not be started, or that a signal ended, is thrown.
export function run(
  command: string,
  args: string[],
  options?: { cwd?: string; input?: string },
): { status: number; stdout: string; stderr: string } {
  // No child of a test may find the default tmux server.
  const env = { ...process.env };
  delete env.TMUX;
  const result = spawnSync(command, args, {
    cwd: options?.cwd === undefined ? webRoot : at(options.cwd),
    input: options?.input,
    env,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error !== undefined) throw result.error;
  if (result.status === null) throw new Error(command + " was ended by " + String(result.signal));
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}
