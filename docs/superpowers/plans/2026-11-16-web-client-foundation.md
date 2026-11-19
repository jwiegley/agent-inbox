# Agent Inbox Web Client, Foundation (the project, its policy tests, the core plumbing, pairing) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The foundation of the web client that replaces the native apps: the `web/` project with its security policy tests, the core plumbing every screen needs (wire decoding, canonical JSON and the display digest, the device key and request signing, the API client, the stream reader and the sync engine, the IndexedDB cache), and a shell that pairs a browser at hera's terminal and shows a live freshness line, proved in WebKit and Chromium against the development gateway.

**Architecture:** `web/src/core/` is plain TypeScript that compiles without the DOM library and takes everything it touches (the database, `fetch`, the clock, timers) as arguments, so that Vitest runs all of it in Node with Node's WebCrypto and `fake-indexeddb`; it ports the Swift package `app/AgentInboxCore` module by module, test first, from the contracts' vectors and the translated Swift tests. `web/src/ui/` is thin Preact that draws what core's cells hold and is proved only in a browser. The gateway serves the built `web/dist` itself under the real headers, so there is no development server: Playwright starts a development gateway on loopback, pairs a persistent browser profile with nobody at the terminal, and runs the pairing, the first sync, the policy and the three spikes that need no device.

**Tech Stack:** TypeScript 5.9.3 (strict), Vite 7.3.7, Preact 10.29.1 with `@preact/signals` 1.3.4, `@preact/preset-vite` 2.10.2, Vitest 4.1.12, `fake-indexeddb` 6.2.6, `@types/node` 22.19.17, `@playwright/test` 1.64.1 (nixpkgs' `playwright-driver` on hera); Node 22 and npm 10 as hera has them; the gateway's own Python for one check of a signature.

**Spec:** `docs/superpowers/specs/2026-11-16-agent-inbox-web-app-design.md` ("the design"; its sections are cited bare, as 7.4, and its requirements as P1 to P10, D1 to D17, E1 to E28), with its sources in `docs/superpowers/research/2026-11-16-web/`; `docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` ("the contracts", `Cn`: C0.2 to C0.6, C1.1, C1.2, C1.6, C2, C4, C5, C6, C10, C11.1, C11.7 and C12's vectors for this plan); and the native reference `app/AgentInboxCore/Sources/AgentInboxCore` ("Swift", cited by file) with its tests `app/AgentInboxCore/Tests/AgentInboxCoreTests`. The design is the authority; where the Swift reference differs, the design wins and the difference is named in "Order with the other plans".

## Global Constraints

- **Where.** All work is in the worktree `/Users/johnw/Products/agent-inbox-web`, branch `work/web-app`. Every command starts with `cd /Users/johnw/Products/agent-inbox-web/web` unless it says otherwise. Every path in a Files block is relative to that worktree's `web/`; a commit block names its paths from the worktree's root, so with `web/` before them. If the coordinator names another path, that path stands for this one throughout.
- **TypeScript strict.** `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `verbatimModuleSyntax`. No `any` in `src/`, no `// @ts-ignore`, no `as unknown as` outside the one place Task 26 names (tests may use it to plant a value the types forbid).
- **The dependency list is fixed** (P7, D5, E13). Run-time: `preact` and `@preact/signals`, nothing else. Development: `typescript`, `vite`, `@preact/preset-vite`, `vitest`, `@playwright/test`, `fake-indexeddb`, and `@types/node` (allowed by the coordinator on 2026-11-16, beyond the design's list), nothing else. Every version is pinned exactly, with no range. A task that seems to need another package, or another version, is a defect of this plan: stop and report it. Never add one silently, and never pass `--force` or `--legacy-peer-deps`.
- **npm.** Task 1 runs `npm install --ignore-scripts` once and is the only task allowed the network. No later task runs `npm install`, `npm ci`, `npm update` or `npx` of a package not installed. `.npmrc` holds `ignore-scripts=true`. Tools are run from `node_modules` by the npm scripts.
- **Node's types are for tests and tools only.** `@types/node` lets the tests, `e2e/` and the two configuration files be TypeScript that imports `node:` modules. No file under `src` imports a `node:` module or uses `process` or `Buffer` (Task 3's scan, rule `node`), and `tsconfig.core.json` takes no types at all. `scripts/stamp.mjs` stays JavaScript with JSDoc types, since `node` runs it as it stands and `vite.config.ts` imports it.
- **No HTML from strings, anywhere** (P1): none of `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `dangerouslySetInnerHTML`, `document.write`, `DOMParser`, `createContextualFragment`, `srcdoc`, `eval`, `new Function`, a string given to `setTimeout` or `setInterval`. No dynamic `import()` (E28). No `style` attribute and no `style` prop: classes only (6.1). Nothing is written to `localStorage`, `sessionStorage` or a cookie (7.3). The page requests nothing from another origin (P5).
- **`core/` has no DOM** (7.1). No file under `src/core` imports a bare module specifier (not `preact`, not `@preact/signals`) or names `document` or `window`; it compiles under `tsconfig.core.json`, whose library is `ES2022` and `WebWorker`, where `history`, `HTMLElement` and every other DOM name do not exist.
- **No network in tests or at run time** but loopback to the test's own gateway. Vitest tests reach nothing: `fetch` is a scripted stand-in. Playwright reaches only `http://127.0.0.1:<port>` of the gateway its own setup started.
- **Nothing agent-written in a URL, a title, `history.state` or a store beyond 7.3** (P9, D17). `history.state` holds identifiers of C0.5 and a screen's own numbers. The cache holds what 7.3's table allows and no text of a Positron item (C1.6).
- **Test first.** Each task writes its failing test before its code, with the vector or the translated Swift case named. A policy test is written to pass on the clean project and is proved by a planted violation that the step names and removes.
- **Every line John reads** is a member of `src/core/lines.ts`, and every member is the contracts' C11, the design's own text, or a member of `Lines.swift` carried letter for letter; Appendix A lists them all. No task invents a line. Lines the gateway composed (`error.reason`) are shown as they stand. The copy rule of `app/scripts/check-copy.sh` is carried as `test/policy/copy.test.ts` (Task 3): none of the words it forbids, and no string literal as JSX text or as an `aria-label`, `title`, `placeholder` or `alt` in `src/ui`.
- **ASCII only, and no invisible characters, in every file this plan writes**, this plan's own file included: bytes 0x20 to 0x7E and LF, no TAB, no CR. A character outside ASCII that a contract line or a vector needs is written as an escape (`"\u00B7"` for the middle dot of C10.2's lines, `"\u2014"` in D1). The one exception is the fixture files copied byte for byte under `test/fixtures/`.
- **Commits** are signed and name their paths, from the worktree's root: the commit block of "Conventions", run whole, as one command, whose last line prints `2`. No push, rebase, reset, stash or amend. Nothing is pushed, landed or activated: that is John's word.
- **Nothing live.** No `launchctl`; nothing under `~/.local/share/agent-inbox`, `~/.local/share/agent-inbox-dev` or `~/.local/state/agent-inbox`; no keychain; no real session; no default tmux server (`TMUX` is unset for every child, and the fixture fleet's server is its own, under the test's state directory); no Simulator; nothing on screen. Playwright is headless only. Tasks 1 to 21 start no gateway, no fleet and no browser.
- **Models and reports.** Every agent that builds or reviews this plan runs on the model the coordinator names. Implementers write no report file: their structured result is the report.
- **Storage** (7.3). One IndexedDB database, `inbox`, version 1, with exactly the nine stores `key`, `cache`, `marks`, `drafts`, `outbox`, `journal`, `audit`, `settings`, `timing`, all made at version 1 with out-of-line keys and no index. This plan writes `key`, `cache` and `settings` and leaves the other six empty for the plans that own them.
- **The signature** (C4). Every request the page makes carries exactly C4.1's three headers and is signed afresh, with the clock's `created` and a new nonce, on every transmission. The target sent is byte for byte the target signed.
- **The watchdog and the delays** (7.4). A stream with no byte for 45,000 ms is dead. Reconnection waits 1, 2, 4, 8, 16, then 30 s, and 1 s again after a stream that lived 60 s. A pending pairing polls every 2 s and lapses 600 s after its POST.
- **Widths** (section 8). Under 700 CSS pixels one column; 700 to 1,099 the list and the detail; 1,100 or more the sidebar, the list and the detail.

## Review Focus

1. **A search, or any query, whose characters need encoding** (John searches the history for `fix: 50% of "tests" & more`): the gateway verifies the raw target, so one byte that the browser's URL parser writes otherwise than the client signed refuses every such request with `Request refused: bad signature.`. The client signs C4.2's encoding and then proves, before it sends, that the URL parser leaves the target as signed; a target it would rewrite is never sent. Tests `theTargetSentIsTheTargetSignedForEveryByte` and `aTargetTheBrowserWouldRewriteIsNeverSent` in Task 14, on `encodeQuery`'s own table in Task 10.
2. **Canonical JSON that differs from the gateway's by one byte** (an ask with an em dash, an emoji, U+2028, or a key order that JavaScript's default sort gives): every answer to that item would be refused `Item changed: look again.`, with nothing wrong on screen. Tests `vectorD1`, `vectorD2`, `vectorD3`, `membersAreSortedByTheKeysUtf8BytesNotByCodeUnits`, `integersAreShortestDecimalAndNothingElseIsANumber` and `aLoneSurrogateIsRefusedNotReplaced` in Task 6, and `everyWireSampleHasTheDigestItCarries` in Task 8.
3. **The key marked active before the terminal confirmed** (John taps Pair, then walks to hera; meanwhile the phone's tab is discarded and reloads, or the network blips): a key that reads active too early opens the stream screen on a device hera still refuses, and replaces a working pairing with one that may never be confirmed. The new key stays in the pending slot through every answer but hera's own proof that the device is active, and a reload resumes the wait with the same code on screen. Tests `theKeyStaysPendingUntilHeraTakesTheDevice`, `aReloadWhileHeraWaitsResumesWithTheSameCode` and `aReplacingPairingKeepsTheOldKeyUntilTheNewOneIsTaken` in Task 18.
4. **A stream that silently stops while the line reads live** (a proxy that holds the connection open, a phone that changed networks): John would wait for a question that has already been asked. Forty-five seconds without a byte end the stream, the state leaves `live`, and the engine syncs again. Tests `fortyFiveSecondsWithoutAByteEndTheStream` and `anyByteStartsTheFortyFiveSecondsAgain` in Task 16, and `aDeadStreamLeavesLiveAndSyncsAgain` in Task 17.
5. **A cursor that moves before its event is stored** (the tab is closed, or the database refuses a write, between the two): the item is then missing from the cache for good, since no later sync brings it again. The item and the cursor are written in one transaction, and a write that fails ends the stream with the cursor where it was. Tests `anEventAndItsCursorAreOneTransaction` in Task 13 and `aFrameWhoseWriteFailsLeavesTheCursorWhereItWas` in Task 17.

---

## Conventions

- **Unit tests**: `cd /Users/johnw/Products/agent-inbox-web/web && npm test -- <path of the test file>`; the whole suite is `npm test`. Vitest runs in Node (`environment: "node"`), with explicit imports (`import { describe, expect, it } from "vitest"`). A test never sleeps for an effect and never uses Vitest's fake timers, which stall `fake-indexeddb`: time is a `TestClock` (Task 14) passed in.
- **Type checks and the build**: `npm run build` ends with `stamped <64 hex>`. It type-checks the whole project, then `src/core` alone against the library without the DOM, builds, and stamps.
- **Test layout**: `test/core/<module>.test.ts` beside the module's path under `src/core`; `test/policy/` for the scans; `test/support/` for helpers; `test/fixtures/` for copied files.
- **Translating a Swift test.** "Translate `<Suite>.<test>`" means: the same inputs and the same expected values, in Vitest, under the Swift test's name, read from the Swift file the task names. Wire keys keep their wire names in TypeScript (`display_digest`, never `displayDigest`), so a Swift property `sigKeySha256` is the key `sig_key_sha256`. Where a Swift expectation has no web counterpart (a listener, a roster key, the keychain, SQLite's files), the test is not translated and the port ledger says why, by name.
- **The port ledger**, `test/PORT-LEDGER.md`: one row for each Swift test file, `| Swift test file | Tests | Web counterpart | State | Note |`. `State` is `done` (every `@Test` of the file has a web test of its name, or a reason by name in the note), `part` (the note names each test still owed and the plan or task that owes it) or `none` (the file is native-only; the note says why). A task that translates from a file adds or updates that file's row in its own commit. The parity pass (W7) is done when no row reads `part` and every Swift test file has a row.
- **Wire types.** An enumerated value is typed `string` and kept as sent; `src/core/wire/enums.ts` lists the known values. A timestamp is typed `string` and is checked at decoding. An integer is a `number` that passed `Number.isSafeInteger`. A key the gateway may send as `null` or leave out is `T | null` and is always present after decoding.
- **Test bodies.** A test whose body is a comment is written from that comment, with the exact values shown; a line of TypeScript given is used as given.
- **The commit block**, every task's last step, with its own subject and paths in place of `<subject>` and `<paths>` (the paths twice):

```bash
cd /Users/johnw/Products/agent-inbox-web &&
TRAILERS='Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc' &&
git add <paths> &&
git commit -S -m "<subject>" -m "$TRAILERS" -- <paths> &&
git log -1 --format=%B | grep -c -e '^Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>$' -e '^Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc$'
```

## What this plan needs from the gateway stream

The gateway's web foundation (the design's 5.6 rows 1 to 12, 15 and 17) is planned and built in parallel from the same design. Tasks 1 to 21 need none of it. Tasks 22 to 26 need all of G1 to G9 merged into this branch. Each row is this plan's reading of the design; where the contracts as that stream amends them say otherwise, the contracts win, and the implementer who meets the difference stops and reports it instead of choosing.

| # | Needed | From the design | First needed by |
|---|---|---|---|
| G1 | `gateway.toml` takes `listen = "loopback"` and `port`; `agent-inbox --env dev --state-dir <dir> serve` then serves plain HTTP at `http://127.0.0.1:<port>` and nothing else | section 4, 5.6 rows 1 and 2 | Task 22 |
| G2 | Static routes, unsigned: `/`, `/stream`, `/item/{tag}`, `/history`, `/fleet`, `/health`, `/settings`, `/pair` all answer `index.html`; `/assets/{file}`, `/sw.js`, `/build.json`. In development `web_root` defaults to the checkout's `web/dist` and each file is looked up as it is asked | 5.6 rows 3 and 4, 12.2 | Task 22 |
| G3 | Section 6.1's headers on every response, with `trusted-types inbox` and `require-trusted-types-for 'script'`; no `Strict-Transport-Security` on an `http` origin | 5.6 row 5, 6.1 | Tasks 22, 26 |
| G4 | `agent-inbox --env dev --state-dir <dir> pair --name <name>` prints `http://127.0.0.1:<port>/pair#<code>` on a line of its own, then, once the browser has posted, the prompt `Confirm on <name> (web, no roster key): 239 620 matches? [y/N] ` on standard output, reads `y` from standard input, and prints `paired <device id>` | 5.2, 5.6 rows 8 and 15, section 11 | Task 23 |
| G5 | `POST /v1/pair` takes the web body of Task 14 and answers 202 `{"device_id", "state": "pending", "awaiting": ["terminal"], "comparison_code", "gateway", "env"}` with comparison code v2; a body whose `origin` it does not accept is 400 `malformed` | 5.2, 5.6 row 8 | Task 23 |
| G6 | Vector P2 in the contracts' C12: the inputs and the six digits of comparison code v2 | 5.2 | Task 11 (which says what stands until then) |
| G7 | `GET /v1/sync` takes `build=<64 hex>` from a web device with no `profile_expires`; answers 403 `device_pending` to a pending device; `roster` lists a web device with `platform` `web`, `key_storage` `webcrypto`, `roster_guard` `none`; `health.web` is `{"bundle", "origin"}` | 5.6 rows 8, 10 and 11 | Task 23 |
| G8 | The gateway reads `build.json` in the form its own plan fixes and Task 1 writes: `{"bundle": <64 lowercase hex>, "files": [<path>...]}`, each path `/assets/<name>`, `/icons/<name>` or `/manifest.webmanifest`, a name matching `[A-Za-z0-9][A-Za-z0-9._-]{0,127}` with the extension `.html`, `.js`, `.css`, `.json`, `.webmanifest` or `.png`, and no directory under `assets/` or `icons/`. The production gateway refuses to start on any other form | 9.3, 12.2 | Tasks 1, 22 |
| G9 | The stream is as C2.4 has it, with `X-Accel-Buffering: no`; `agent-inbox --env dev --state-dir <dir> revoke <device>` closes the device's streams at once | section 4 (E5), 5.3 | Tasks 23, 25 |

Not needed by this plan: the read by tag (5.6 row 17), the limits (rows 6 and 7), the breaker's reset, push.

## File structure

```
web/
  package.json  package-lock.json  .npmrc  .gitignore  README.md
  tsconfig.json  tsconfig.core.json  vite.config.ts  playwright.config.ts (Task 22)
  index.html
  scripts/
    stamp.mjs                 the bundle id and build.json (9.3)
    e2e.sh                    Playwright with nixpkgs' browsers (Task 22)
  src/
    main.tsx                  the Trusted Types policy, the wiring, the mount
    policy.ts                 the one policy, `inbox`
    sw.ts                     a worker that only installs (Task 26)
    styles/base.css
    core/
      observe.ts              Cell<T>: a value and its listeners
      lines.ts                every line the client composes
      canonical.ts  digest.ts
      wire/   json.ts decode.ts time.ts ids.ts hex.ts enums.ts item.ts events.ts device.ts
              sync.ts health.ts refusal.ts responses.ts
      crypto/ key.ts sign.ts query.ts comparison.ts
      net/    endpoints.ts client.ts sse.ts reconnect.ts stream.ts sync.ts
      store/  db.ts cache.ts settings.ts
      stream/ freshness.ts    the freshness line's first segment
      app/    pairLink.ts pairingFlow.ts routes.ts layout.ts inboxApp.ts
    ui/
      App.tsx  cells.ts  Frame.tsx  FreshnessLine.tsx
      pair/PairScreen.tsx  pair/Unpaired.tsx
      settings/ThisDevice.tsx
  test/
    PORT-LEDGER.md
    support/  node.ts keys.ts clock.ts scriptedFetch.ts pages.ts
    fixtures/ wire/*.json (the 50 samples)  digest/digest_vectors.json  digest/item_d1.json
    policy/   deps.test.ts index.test.ts bundle.test.ts sources.test.ts copy.test.ts scan.ts
    core/...  one test file for each module above
    stamp.test.ts
  e2e/
    support/  gateway.ts  env.ts
    global-setup.ts  global-teardown.ts  fixtures.ts
    pair.spec.ts  policy.spec.ts
    spikes/   s1-key.spec.ts  s2-stream.spec.ts  s4-policy.spec.ts
```

Not made by this plan, and why: `public/` (the manifest and the icons are W5's, and an index that linked a manifest the gateway cannot serve would break P4's tests); `src/core/markdown/links.ts` (the one place an `href` is assigned is the item plan's; Task 3's scan already allows it there and nowhere else).

---

### Task 1: The project, its build and the bundle id

**Files:**
- Create: `package.json`, `.npmrc`, `.gitignore`, `tsconfig.json`, `tsconfig.core.json`, `vite.config.ts`, `index.html`, `README.md`
- Create: `scripts/stamp.mjs`, `src/main.tsx`, `src/styles/base.css`, `src/core/observe.ts`
- Create: `test/support/node.ts`, `test/PORT-LEDGER.md`
- Create (by npm): `package-lock.json`
- Test: `test/policy/deps.test.ts`, `test/policy/index.test.ts`, `test/stamp.test.ts`, `test/core/observe.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - npm scripts (12.1): `build` is `tsc --noEmit && tsc --noEmit -p tsconfig.core.json && vite build && node scripts/stamp.mjs` (12.1's script, with core's own type check between); `watch` is `vite build --watch`; `test` is `vitest run`; `e2e` is `sh scripts/e2e.sh` (the file is Task 22's).
  - `scripts/stamp.mjs`: `export function stamp(distDir)` returning `{ bundle: string, files: string[] }`, and, run as a program (`node scripts/stamp.mjs [distDir]`, default `dist`), printing `stamped <bundle>`.
  - The token `__INBOX_BUNDLE_ID__`, which `index.html` holds once in `<meta name="inbox-bundle" content="__INBOX_BUNDLE_ID__">`.
  - `src/core/observe.ts`: `export class Cell<T> { constructor(initial: T); get(): T; set(next: T): void; subscribe(listener: (value: T) => void): () => void }`. `set` tells the listeners only when `Object.is` says the value changed; `subscribe` returns the function that ends it and does not call the listener at once.
  - `test/support/node.ts`: `webRoot: string` and `repoRoot: string` (absolute); `readText(path: string): string`; `readBytes(path: string): Uint8Array`; `writeText(path: string, text: string): void`; `exists(path: string): boolean`; `listFiles(dir: string): string[]` (every regular file under `dir`, recursively, as paths relative to it with `/`, sorted); `tempDir(prefix: string): string`; `removeDir(path: string): void`; `sha256Hex(data: string | Uint8Array): string`; `run(command: string, args: string[], options?: { cwd?: string; input?: string }): { status: number; stdout: string; stderr: string }` (it never throws for a non-zero status); `nodePath: string` (the running Node). A path that is not absolute is read against `webRoot`.

**The pins.** `dependencies`: `preact` `10.29.1`, `@preact/signals` `1.3.4`. `devDependencies`: `typescript` `5.9.3`, `vite` `7.3.7`, `@preact/preset-vite` `2.10.2`, `vitest` `4.1.12`, `@playwright/test` `1.64.1`, `fake-indexeddb` `6.2.6`, `@types/node` `22.19.17`. `"private": true`, `"type": "module"`, `"name": "agent-inbox-web"`, `"version": "0.0.0"`, and no other key but `scripts`.

- [ ] **Step 1: Write the four tests.**

`test/policy/deps.test.ts`:

```ts
it("the dependency tree is the design's list, pinned exactly (P7)", () => {
  const pkg = JSON.parse(readText("package.json"));
  expect(pkg.dependencies).toEqual({ "@preact/signals": "1.3.4", preact: "10.29.1" });
  expect(pkg.devDependencies).toEqual({
    "@playwright/test": "1.64.1", "@preact/preset-vite": "2.10.2", "@types/node": "22.19.17", "fake-indexeddb": "6.2.6",
    typescript: "5.9.3", vite: "7.3.7", vitest: "4.1.12",
  });
  expect(Object.keys(pkg).sort()).toEqual(["dependencies", "devDependencies", "name", "private", "scripts", "type", "version"]);
  for (const v of Object.values({ ...pkg.dependencies, ...pkg.devDependencies })) expect(v).toMatch(/^\d+\.\d+\.\d+$/);
});
it("npm runs no install script, and the lockfile is the package's (P7)", () => {
  expect(readText(".npmrc")).toBe("ignore-scripts=true\n");
  const pkg = JSON.parse(readText("package.json")), lock = JSON.parse(readText("package-lock.json"));
  expect(lock.lockfileVersion).toBe(3);
  expect(lock.packages[""].dependencies).toEqual(pkg.dependencies);
  expect(lock.packages[""].devDependencies).toEqual(pkg.devDependencies);
  for (const [name, version] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies }))
    expect(lock.packages["node_modules/" + name].version, name).toBe(version);
  for (const [path, entry] of Object.entries<{ resolved?: string }>(lock.packages))
    if (entry.resolved !== undefined) expect(entry.resolved, path).toMatch(/^https:\/\/registry\.npmjs\.org\//);
});
it("the build, the watch and the two test runs are 12.1's", () => {
  expect(JSON.parse(readText("package.json")).scripts).toEqual({
    build: "tsc --noEmit && tsc --noEmit -p tsconfig.core.json && vite build && node scripts/stamp.mjs",
    watch: "vite build --watch", test: "vitest run", e2e: "sh scripts/e2e.sh",
  });
});
```

`test/policy/index.test.ts`, over `readText("index.html")` as `html`:

```ts
it("the index invites no translation and loads one module (P10, P5)", () => {
  expect(html).toMatch(/<html lang="en" translate="no">/);
  expect(html).toContain('<meta charset="utf-8">');
  expect(html).toContain('<meta name="google" content="notranslate">');
  expect(html).toContain('<meta name="inbox-bundle" content="__INBOX_BUNDLE_ID__">');
  expect(html.split("__INBOX_BUNDLE_ID__").length).toBe(2);                 // once
  expect(html.match(/<script\b[^>]*>/g)).toEqual(['<script type="module" src="/src/main.tsx">']);
  expect(html).toContain("<title>Inbox</title>");
  for (const never of [/<style\b/, /\sstyle=/, /\son[a-z]+=/, /https?:\/\//, /<base\b/, /<link\b/, /<iframe\b/, /srcdoc/])
    expect(html).not.toMatch(never);
});
```

`test/stamp.test.ts`, each test in a `tempDir` of its own that it removes:

```ts
const INDEX = '<meta name="inbox-bundle" content="__INBOX_BUNDLE_ID__">\n';
it("the bundle id is the SHA-256 of the sorted lines of path and file hash (9.3)", () => {
  // dir holds index.html = INDEX, assets/a.js = "console.log(1);\n", assets/b.css = "body{}\n"
  const stamped = stamp(dir);
  expect(stamped.bundle).toBe("88427208094786d9e234224c94817667b63b7a045184ae3ccae23e5c28b15bfa");
  expect(stamped.files).toEqual(["/assets/a.js", "/assets/b.css"]);
  expect(readText(dir + "/build.json")).toBe(
    '{"bundle":"88427208094786d9e234224c94817667b63b7a045184ae3ccae23e5c28b15bfa","files":["/assets/a.js","/assets/b.css"]}\n');
  expect(readText(dir + "/index.html")).toBe(
    '<meta name="inbox-bundle" content="88427208094786d9e234224c94817667b63b7a045184ae3ccae23e5c28b15bfa">\n');
});
it("a worker is hashed, stamped and left out of the files", () => {
  // the same dir, and sw.js = 'const BUNDLE="__INBOX_BUNDLE_ID__";\n'
  const stamped = stamp(dir);
  expect(stamped.bundle).toBe("ceef8323237fc0f7c916c13979c98c9e5c451b29b4163f44ac274a382ed549e9");
  expect(stamped.files).toEqual(["/assets/a.js", "/assets/b.css"]);
  expect(readText(dir + "/sw.js")).toBe('const BUNDLE="ceef8323237fc0f7c916c13979c98c9e5c451b29b4163f44ac274a382ed549e9";\n');
});
it("stamping refuses a build already stamped, an index without the token, and one with two", () => {
  // stamp(dir) twice: the second throws. index.html = "<p>\n": throws. index.html = INDEX + INDEX: throws.
  // A sw.js without the token: throws. In each case no build.json is written by the call that threw.
});
it("one byte changes the id", () => { /* a.js = "console.log(2);\n": stamp(dir).bundle is 64 hex and not the id above */ });
it("aFileOutOfTheGatewaysFormStopsTheStamp", () => {
  // The first test's dir, and one more file at a time: assets/sub/a.js, assets/a.js.map, assets/a.svg, assets/-a.js, assets/a b.js,
  // other/a.js, a.js (at the root, and not sw.js), icons/sub/i.png, assets/ + "a".repeat(126) + ".js" (129 characters): each makes
  // stamp(dir) throw an error that names the path, with no build.json written and index.html still holding the token.
  // And icons/icon-192.png with manifest.webmanifest beside the first test's files: stamp(dir).files is
  // ["/assets/a.js", "/assets/b.css", "/icons/icon-192.png", "/manifest.webmanifest"].
});
```

`test/core/observe.test.ts`: `aCellTellsItsListenersOnlyOfAChange` (set to the same value: no call; to another: one call with it; `Object.is` decides, so `NaN` to `NaN` is no change and `0` to `-0` is one); `subscribeDoesNotCallAtOnceAndItsReturnEndsIt`; `aListenerThatUnsubscribesWhileToldDoesNotStopTheOthers`.

- [ ] **Step 2: Make the project files, then install once.** Write `package.json` as "The pins" and the Produces block give it, `.npmrc` as `ignore-scripts=true` and a line feed, `.gitignore` as the two lines `node_modules/` and `dist/`, and `test/support/node.ts` as the Produces block gives it (on `node:fs`, `node:path`, `node:os`, `node:crypto` and `node:child_process`). Then, the one use of the network in this plan:

```bash
cd /Users/johnw/Products/agent-inbox-web/web && npm install --ignore-scripts
```

Expected: `package-lock.json` and `node_modules/` are made and npm reports no `ERESOLVE`. If npm refuses the set for `@preact/preset-vite`'s peer range on `vite`, and for that reason alone, change the one pin `vite` to `6.4.3` in `package.json` and in `deps.test.ts`, install again, and say so first in the task's result. Any other refusal: stop and report npm's text. Run nothing with `--force` or `--legacy-peer-deps`.

- [ ] **Step 3: Run the tests.** `npm test`. Expected: `deps.test.ts` passes; the other three FAIL (no `index.html`, no `scripts/stamp.mjs`, no `src/core/observe.ts`).

- [ ] **Step 4: Write the configuration.**

`tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022", "module": "ESNext", "moduleResolution": "bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "jsx": "react-jsx", "jsxImportSource": "preact",
    "strict": true, "noUncheckedIndexedAccess": true, "noImplicitOverride": true, "noFallthroughCasesInSwitch": true,
    "verbatimModuleSyntax": true, "isolatedModules": true,
    "allowJs": true, "checkJs": false, "skipLibCheck": true, "noEmit": true, "types": ["node"]
  },
  "include": ["src", "test", "e2e", "scripts", "vite.config.ts", "playwright.config.ts"],
  "exclude": ["src/sw.ts", "node_modules", "dist"]
}
```

`tsconfig.core.json`: `{"extends": "./tsconfig.json", "compilerOptions": {"lib": ["ES2022", "WebWorker"], "types": []}, "include": ["src/core"], "exclude": []}`. `allowJs` stays in `tsconfig.json` for the one JavaScript file, `scripts/stamp.mjs`.

`vite.config.ts`, with `defineConfig` from `vitest/config` so that the one file configures both:
  - `plugins`: `preact({ devToolsEnabled: false, prefreshEnabled: false, reactAliasesEnabled: false })` (no devtools bridge, no prefresh, no React aliases; if the preset's own types name these options otherwise, its names stand), and a plugin of this file's own, `inbox-stamp`, whose `closeBundle` calls `stamp` on the output directory only while `this.meta.watchMode` is true (so `npm run watch` leaves a stamped `dist` after each rebuild, and `npm run build` stamps once, by its script).
  - `build`: `target: "es2022"`, `modulePreload: { polyfill: false }`, `assetsInlineLimit: 0`, `sourcemap: false`, `rollupOptions: { input: { main: "index.html" }, output: { entryFileNames: "assets/[name]-[hash].js", chunkFileNames: "assets/[name]-[hash].js", assetFileNames: "assets/[name]-[hash][extname]" } }`, so that every emitted file lies flat in `assets/` under a name of the gateway's form (G8). That `input` object is the hook the worker's entry joins in Task 26; nothing else names an entry.
  - `test`: `environment: "node"`, `include: ["test/**/*.test.ts"]`, `testTimeout: 20000`.
  - No `server` and no `preview` block: nothing serves the client but the gateway (E2).

`index.html`: the document `index.test.ts` describes: `<!doctype html>`, `<html lang="en" translate="no">`, a head with the charset, a viewport meta (`width=device-width, initial-scale=1, viewport-fit=cover`), the `google` meta, the `inbox-bundle` meta and the title, and a body with `<div id="app"></div>` and the one module script.

`src/main.tsx` for now: imports `./styles/base.css` and renders an empty `<main>` into `#app` with Preact's `render`. `src/styles/base.css`: system fonts (`font-family: system-ui, sans-serif`), sizes in `rem`, `color-scheme: light dark`, and nothing fetched (no `@import`, no `url(`).

- [ ] **Step 5: Implement `stamp(distDir)` in `scripts/stamp.mjs`**, by these rules, which the gateway stream reads too (G8):
  1. The files are every regular file under `distDir`, recursively, named by its path from `distDir` with `/` separators and a leading `/`, except `/build.json`. Each must be of the gateway's form (G8), or `stamp` throws, naming it, before anything is written: `/index.html`, `/sw.js`, `/manifest.webmanifest`, or `/assets/<name>` or `/icons/<name>` with no further directory, where `<name>` matches `^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$` and ends in `.html`, `.js`, `.css`, `.json`, `.webmanifest` or `.png`.
  2. Each file's hash is the SHA-256 of its bytes as the build emitted them, the token still in place, as lowercase hex.
  3. The bundle id is the SHA-256, as lowercase hex, of the UTF-8 text made of one line for each file, `<path> <hash>` and a line feed, in ascending order of path by code unit.
  4. The token is replaced by the id in `/index.html`, where it must stand exactly once, and in `/sw.js` when that file exists, where it must stand at least once. A rule broken throws before anything is written.
  5. `/build.json` is written last: `{"bundle":"<id>","files":[...]}` and a line feed, compact, `files` the paths of rule 1 less `/index.html` and `/sw.js`, in the same order.

Then implement `Cell` as the Produces block gives it.

- [ ] **Step 6: Run the tests and the build.** `npm test`: PASS, four files. `npm run build`: ends `stamped <64 hex>`; `dist/` holds `index.html`, `build.json` and `assets/` with one `.js` and one `.css`; `grep -c __INBOX_BUNDLE_ID__ dist/index.html` prints `0`.

- [ ] **Step 7: Prove `deps.test.ts` by a planted violation.** Add `"left-pad": "1.3.0"` to `dependencies` in `package.json`; `npm test -- test/policy/deps.test.ts` FAILS on the first test; remove the line; it PASSES. Then change `preact` to `^10.29.1`: FAILS; restore: PASSES. `git diff --stat package.json` shows nothing.

- [ ] **Step 8: Write `README.md` and begin the ledger.** `README.md` has these sections, each a few lines: "What this is" (the web client of the design, served by the gateway, never by a development server); "Set up" (`npm install --ignore-scripts`, once, and that nothing else installs); "Build" (`npm run build`, `npm run watch`, what `stamped` means, that the gateway serves `web/dist`); "Unit tests" (`npm test`, one file by `npm test -- <path>`); "End-to-end tests" (a line saying Task 22 fills it); "Spikes" (a table `| Spike | Must show | Result | Date |` with the three rows S1, S2 and S4 and empty results, and under it "S2 on staging", empty, for Task 25); "Rules" (the Global Constraints of this plan that bind every later change: the dependency list, no HTML from strings, `core/` without the DOM, ASCII, lines from `lines.ts`). `test/PORT-LEDGER.md` has the rule of "Conventions" as its first paragraph and the table's header with no row.

- [ ] **Step 9: Commit**: subject `web: the project, its pinned dependencies, the build and the bundle id`; paths `web/package.json web/package-lock.json web/.npmrc web/.gitignore web/tsconfig.json web/tsconfig.core.json web/vite.config.ts web/index.html web/README.md web/scripts/stamp.mjs web/src/main.tsx web/src/styles/base.css web/src/core/observe.ts web/test`.

### Task 2: The bundle's own test (P1, 6.1)

**Files:**
- Test: `test/policy/bundle.test.ts`

**Interfaces:**
- Consumes: `run`, `tempDir`, `removeDir`, `listFiles`, `readText`, `nodePath`, `webRoot` (Task 1); `stamp` (Task 1).
- Produces: `PREACT_VERSION` and `PREACT_INNER_HTML`, two constants at the head of the test, which a change of the Preact pin must change together.

The test builds the real project into a temporary directory once, in `beforeAll` (timeout 120 s): `run(nodePath, ["node_modules/vite/bin/vite.js", "build", "--outDir", out, "--emptyOutDir", "--logLevel", "silent"], { cwd: webRoot })`, status 0, then `stamp(out)`. It never touches `dist/`.

- [ ] **Step 1: Write the test.** With `js` the text of every `.js` file under `out` joined, `count = (text, word) => text.split(word).length - 1`:

```ts
const PREACT_VERSION = "10.29.1";
const PREACT_INNER_HTML = 2;   // Preact's own unused dangerouslySetInnerHTML branch; measured in Step 2

it("the bundle holds innerHTML exactly as often as the pinned Preact does (P1)", () => {
  expect(JSON.parse(readText("node_modules/preact/package.json")).version).toBe(PREACT_VERSION);
  expect(count(readText("node_modules/preact/dist/preact.module.js"), "innerHTML")).toBe(PREACT_INNER_HTML);
  expect(count(js, "innerHTML")).toBe(PREACT_INNER_HTML);
});
it("no other string sink reaches the bundle (P1)", () => {
  for (const word of ["outerHTML", "insertAdjacentHTML", "document.write", "DOMParser", "createContextualFragment", "srcdoc",
                      "eval(", "new Function"]) expect(count(js, word), word).toBe(0);
});
it("the build emits no inline script, no data: asset, no source map and no lazy part (6.1, E28)", () => {
  const html = readText(out + "/index.html");
  const scripts = html.match(/<script\b[^>]*>[^<]*/g) ?? [];
  expect(scripts.length).toBe(1);
  expect(scripts[0]).toMatch(/^<script type="module" crossorigin src="\/assets\/[A-Za-z0-9_.-]+\.js">$/);
  expect(html).not.toMatch(/<style\b|\sstyle=|\son[a-z]+=|data:|modulepreload|https?:\/\//);
  const dataUri = /data:[a-z]+\/[a-z0-9.+-]+[;,]/i;                                // a data: URI, not an object's `data:` key
  expect(listFiles(out).filter((f) => f.endsWith(".map"))).toEqual([]);
  expect(listFiles(out).filter((f) => f.endsWith(".js")).length).toBe(1);          // one chunk: nothing loads later
  const css = listFiles(out).filter((f) => f.endsWith(".css")).map((f) => readText(out + "/" + f)).join("");
  for (const text of [js, css]) {
    expect(text).not.toMatch(dataUri);
    expect(text).not.toMatch(/sourceMappingURL|https?:\/\/(?!www\.w3\.org\/)/);
  }
  expect(js).not.toMatch(/\bimport\(/);
  expect(js).not.toContain("__vitePreload");
});
it("build.json lists exactly the files a worker would cache (9.2, 9.3)", () => {
  const build = JSON.parse(readText(out + "/build.json"));
  expect(build.bundle).toMatch(/^[0-9a-f]{64}$/);
  expect(build.files).toEqual(listFiles(out).map((f) => "/" + f).filter((f) => !["/index.html", "/build.json", "/sw.js"].includes(f)));
  for (const path of build.files)                                                  // the gateway's form (G8): flat, named, of a served type
    expect(path).toMatch(/^(\/(assets|icons)\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}|\/manifest\.webmanifest)$/);
  for (const path of build.files) expect(path).toMatch(/\.(html|js|css|json|webmanifest|png)$/);
  expect(readText(out + "/index.html")).toContain('<meta name="inbox-bundle" content="' + build.bundle + '">');
});
```

`https://www.w3.org/` is allowed in the bundle's text because Preact names the SVG and MathML namespaces; nothing is fetched from it.

- [ ] **Step 2: Run it.** `npm test -- test/policy/bundle.test.ts`. Expected: PASS. If the first test fails on `PREACT_INNER_HTML` alone, the measured count is the truth: set the constant to the number that `preact.module.js` holds, state it in the task's result beside the Preact version, and run again. If the bundle's count differs from Preact's own, or the second test finds one of its words in the bundle, that is a real finding: stop and report it, with the file of `node_modules` or of `src` that holds the word.

- [ ] **Step 3: Prove it by planted violations**, one at a time in `src/main.tsx`, each run FAILS on the test named, each removed after: (a) a line `document.body.innerHTML = "";` fails the first test; (b) `void import("./core/observe.ts");` fails the third; (c) in `vite.config.ts`, `sourcemap: true` fails the third. After the last, `git status --short` shows only the new test file.

- [ ] **Step 4: Commit**: subject `web: the built bundle is scanned for string sinks, inline script and lazy parts`; paths `web/test/policy/bundle.test.ts`.

### Task 3: The source scans: sinks, `core/` without the DOM, the one `href`, the one digest read, ASCII, the copy rule

**Files:**
- Create: `test/policy/scan.ts`
- Test: `test/policy/sources.test.ts`, `test/policy/copy.test.ts`

**Interfaces:**
- Consumes: `listFiles`, `readText`, `readBytes`, `run`, `nodePath`, `webRoot` (Task 1).
- Produces, from `test/policy/scan.ts` (pure functions over text, so that they are themselves tested on planted text):
  - `export interface Finding { file: string; line: number; rule: string }`
  - `export function scanSinks(file: string, text: string): Finding[]`: the tokens of P1 (`innerHTML`, `outerHTML`, `insertAdjacentHTML`, `dangerouslySetInnerHTML`, `document.write`, `DOMParser`, `createContextualFragment`, `srcdoc`, `eval(`, `new Function`, `setTimeout("`, `setTimeout('`, ``setTimeout(` ``, and the same three for `setInterval`), a dynamic `import(` (E28), `localStorage`, `sessionStorage`, `document.cookie` (7.3), in a `.tsx` file `style=` (6.1), and, since Node's types are in the program, an import of a `node:` specifier, `process.` and the identifier `Buffer` (rule `node`). Rule names are the tokens but for that last one.
  - `export function scanCore(file: string, text: string): Finding[]`: for a file under `src/core`: an `import` or `export ... from` whose specifier does not start with `./` or `../` (rule `bare-import`); the words `document` and `window` as whole identifiers outside comments and strings (rule `dom`). The scan is the quick sign; the proof is the compile under `tsconfig.core.json`, in which no DOM name exists at all.
  - `export function scanHref(file: string, text: string): Finding[]`: `.href =` (any spacing, and `["href"] =`) anywhere but `src/core/markdown/links.ts` (rule `href`, P3).
  - `export function scanDigestRead(file: string, text: string): Finding[]`: a member access `.display_digest` or `["display_digest"]` anywhere but `src/core/digest.ts` (rule `digest-read`, 7.6 item 5). The key written in an object literal or named as a string to a decoder is not a read.
  - `export function scanAscii(file: string, bytes: Uint8Array): Finding[]`: a byte outside 0x20 to 0x7E other than LF (rule `ascii`).
  - `export function scanCopy(file: string, text: string): Finding[]`: in any file, case-insensitively, the words of `app/scripts/check-copy.sh` (`AI summary`, `Great job`, `Awesome`, `Oops`, `all caught up`, `Inbox zero`, and the three characters U+2728, U+1F389 and U+1F916, which the scan names by escape) (rule `cheer`); and in a `.tsx` file under `src/ui`, on a line without `copy-ok:`, text with a letter directly before a closing tag (`/>[^<>{}]*[A-Za-z][^<>{}]*<\//`) or a string literal as the value of `aria-label`, `title`, `placeholder` or `alt` (rule `literal`).

- [ ] **Step 1: Write `scan.ts`'s own tests and the real scans.** In `sources.test.ts`:

```ts
it("each sink of P1 is found on its line, and clean text has none", () => {
  const planted = ["a.innerHTML = b", "x.outerHTML", "el.insertAdjacentHTML('beforeend', s)", "<p dangerouslySetInnerHTML={x} />",
    "document.write(s)", "new DOMParser()", "r.createContextualFragment(s)", "f.srcdoc = s", "eval(s)", "new Function(s)",
    'setTimeout("x", 1)', "setInterval(`x`, 1)", 'await import("./x")', "localStorage.a = 1", "sessionStorage.getItem(k)", "document.cookie"];
  planted.forEach((line, i) => expect(scanSinks("src/x.ts", "ok()\n" + line + "\n"), line).toEqual([expect.objectContaining({ line: 2 })]));
  expect(scanSinks("src/ui/x.tsx", '<p style="color:red" />')).toHaveLength(1);
  expect(scanSinks("src/x.ts", 'import { a } from "./a";\nsetTimeout(() => f(), 1);\nconst important = 1;\n')).toEqual([]);
  for (const line of ['import { readFileSync } from "node:fs";', "const home = process.env.HOME;", "Buffer.from(x)"])
    expect(scanSinks("src/ui/x.tsx", line), line).toEqual([expect.objectContaining({ rule: "node" })]);
  expect(scanSinks("src/x.ts", "const processed = 1; // the process of pairing")).toEqual([]);
});
it("core may import only its own files and names nothing of the DOM", () => {
  expect(scanCore("src/core/a.ts", 'import { h } from "preact";')).toEqual([expect.objectContaining({ rule: "bare-import" })]);
  expect(scanCore("src/core/a.ts", 'export { x } from "@preact/signals";')).toHaveLength(1);
  expect(scanCore("src/core/a.ts", "const t = document.title;")).toEqual([expect.objectContaining({ rule: "dom" })]);
  expect(scanCore("src/core/a.ts", "window.addEventListener('x', f)")).toHaveLength(1);
  expect(scanCore("src/core/a.ts", 'import { x } from "../wire/item";\n// the document of C5.1\nconst documentTitle = 1;')).toEqual([]);
});
it("an href is assigned in one file, and the served digest is read in one", () => {
  expect(scanHref("src/ui/a.tsx", "a.href = u")).toHaveLength(1);
  expect(scanHref("src/ui/a.tsx", 'a["href"]=u')).toHaveLength(1);
  expect(scanHref("src/core/markdown/links.ts", "a.href = u")).toEqual([]);
  expect(scanHref("src/ui/a.tsx", "<a href={path}>")).toEqual([]);
  expect(scanDigestRead("src/core/item/answerFlow.ts", "send(item.display_digest)")).toHaveLength(1);
  expect(scanDigestRead("src/core/x.ts", 'item["display_digest"]')).toHaveLength(1);
  expect(scanDigestRead("src/core/digest.ts", "item.display_digest")).toEqual([]);
  expect(scanDigestRead("src/core/wire/item.ts", 'display_digest: hex64(raw, "display_digest", path)')).toEqual([]);
});
it("a byte outside printable ASCII and LF is found", () => {
  const bytes = (s: string) => new TextEncoder().encode(s);
  for (const bad of ["a\tb", "a\r\n", "caf\u00e9", "a\u200bb", "x\u00a0y"]) expect(scanAscii("f", bytes(bad)), JSON.stringify(bad)).toHaveLength(1);
  expect(scanAscii("f", bytes('const dot = "\\u00B7";\n'))).toEqual([]);
});
it("the sources are clean", () => {
  // every file under src: scanSinks, scanHref, scanDigestRead; every file under src/core: scanCore. All findings: [].
});
it("every file this project writes is ASCII", () => {
  // every file of listFiles(webRoot) outside node_modules/, dist/, test/fixtures/ and package-lock.json: scanAscii. All findings: [].
});
it("core compiles without the DOM library", () => {
  const done = run(nodePath, ["node_modules/typescript/bin/tsc", "--noEmit", "-p", "tsconfig.core.json"], { cwd: webRoot });
  expect(done.stdout + done.stderr).toBe("");
  expect(done.status).toBe(0);
}, 120000);
```

In `copy.test.ts`: `theForbiddenWordsAreFoundWhateverTheirCase` (each word of the list, upper and lower, in a `.ts` and a `.tsx` text; the three characters by escape); `aLiteralShownToJohnIsFound` (`<button>Pair</button>`, `<p>Not paired.</p>`, `<input placeholder="Paste" />`, `<img alt="Icon" />` each one finding; `<button>{L.pairThisBrowser}</button>`, `<input placeholder={L.pasteHint} />`, `<div class="row">` and a line ending `// copy-ok: a test id, never shown` none; a `.ts` file under `src/core` is never held to the `literal` rule); `theSourcesFollowTheCopyRule` (every file under `src`: all findings `[]`).

- [ ] **Step 2: Run.** `npm test -- test/policy/sources.test.ts test/policy/copy.test.ts`. Expected: FAIL (`scan.ts` does not exist).

- [ ] **Step 3: Implement `scan.ts`** to the Produces block. `scanCore`'s `dom` rule strips `//` and `/* */` comments and string literals before it looks, and matches whole identifiers (`\bdocument\b`), so that `documentTitle` and a comment are not findings.

- [ ] **Step 4: Run.** PASS, both files.

- [ ] **Step 5: Prove the real scans by planted violations**, one at a time, each run FAILS on the test named and is then removed: (a) a file `src/planted.ts` holding `export const x = (e: Element) => { e.innerHTML = ""; };` fails `the sources are clean`; (b) a file `src/core/planted.ts` holding `export const t = () => document.title;` fails `the sources are clean` and `core compiles without the DOM library`; (c) a file `src/planted.ts` holding a comment with the character U+00B7 itself fails `every file this project writes is ASCII`; (d) a file `src/ui/Planted.tsx` holding `export const P = () => <p>Hello there</p>;` fails `theSourcesFollowTheCopyRule`. After the last, `git status --short` shows only this task's three files.

- [ ] **Step 6: Commit**: subject `web: the source scans of P1, P3 and 7.6, core without the DOM, ASCII and the copy rule`; paths `web/test/policy/scan.ts web/test/policy/sources.test.ts web/test/policy/copy.test.ts`.

### Task 4: Wire primitives: JSON as the wire carries it, times, ids, hex, the known values

**Files:**
- Create: `src/core/wire/json.ts`, `src/core/wire/decode.ts`, `src/core/wire/time.ts`, `src/core/wire/ids.ts`, `src/core/wire/hex.ts`, `src/core/wire/enums.ts`
- Test: `test/core/wire/primitives.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Wire/JSONValue.swift`, `Wire/WireTime.swift`, `Wire/Ids.swift`, `Wire/Hex.swift`, `Wire/WireEnum.swift`, `Wire/ItemEnums.swift` (the lists), `Wire/WireCoding.swift` (`undecodableDescription`).

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `json.ts`: `export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }`; `export function parseJson(text: string): JsonValue` (throws `DecodeError` of kind `dataCorrupted`: text that is not JSON; a number that is not a safe integer; a string or a key that holds a lone surrogate); `export function isWellFormed(text: string): boolean` (no lone surrogate; by `/[\uD800-\uDFFF]/u`, which a paired surrogate does not match).
  - `decode.ts`: `export type DecodeKind = "typeMismatch" | "valueNotFound" | "keyNotFound" | "dataCorrupted"`; `export class DecodeError extends Error { readonly kind: DecodeKind; readonly path: string; constructor(kind: DecodeKind, path: string) }`, whose `message` is `<kind> at <path>`, or `<kind>` alone for an empty path, and never holds a value (C1.6). The path is the keys from the top joined by `.`, an index as `[3]`: `events[3].data.since`. The readers every decoder of this plan is built from, each taking the parent object, the key and the parent's path: `obj`, `objOrNull`, `str`, `strOrNull`, `int`, `intOrNull`, `bool`, `time`, `timeOrNull`, `arr`, `strArr`, `hex64`, `json` (the value kept as it is). A missing key and a `null` are the same to an `OrNull` reader (C0.2); to the others a missing key is `keyNotFound`, a `null` `valueNotFound`, another type `typeMismatch`, and a value of the right type that the reader refuses (a timestamp out of form, a number that is no safe integer, hex out of form) `dataCorrupted`.
  - `time.ts`: `export function parseWireTime(text: string): number | null` (milliseconds since the epoch; `null` unless the text is exactly C0.3's form and names a moment that exists); `export function formatWireTime(millis: number): string`.
  - `ids.ts`: `newUuid(): string` (lowercase version 4, from `crypto.randomUUID`), and the whole-string tests `isUuid`, `isItemId`, `isAgentMessageId`, `isTag`, `isCommit`, `isDeviceId` (`[0-9a-f]{12}`), `isSessionId`, `isStewardName`, `isChannel` (C0.5's `<channel>`, at most 64 characters), `isBundleId` (`[0-9a-f]{64}`), `isPairCode` (`[A-Za-z0-9_-]{22}`), each `(text: string) => boolean`; `shortId(itemId: string): string`.
  - `hex.ts`: `toHex(bytes: Uint8Array): string`; `fromHex(text: string): Uint8Array | null` (lowercase, even length, else `null`); `toBase64(bytes: Uint8Array): string` (standard, padded); `fromBase64(text: string): Uint8Array | null`; `toBase64Url(bytes: Uint8Array): string` (no padding); `fromBase64Url(text: string): Uint8Array | null`; `utf8(text: string): Uint8Array`.
  - `enums.ts`: `export const KNOWN = { itemKind, itemSource, itemState, streamRun, riskLevel, contextFormat, escapeVia, chatRoute, chatTurn, answerBy, receiptState, eventType, messageFrom, deliveryState, holdState, holdOp, deviceState } as const`, each a `ReadonlySet<string>` of exactly the values `Wire/ItemEnums.swift` lists; `export function isKnown(list: ReadonlySet<string>, value: string): boolean`.

- [ ] **Step 1: Write the failing tests.** Translate, from `WirePrimitivesTests.swift` and `WirePrimitivesContractTests.swift`: `wireTimeRoundTrips`, `wireTimeRejectsOtherForms`, `wireTimeIsExactAtTheEdges`, `uuidsAreLowercaseV4`, `itemIdsAndShortIds`, `idPatternsAreStrict`, `shortIdNeverLosesAnId`, `openEnumsKeepUnknownValues`, `wireEnumsListExactlyTheContractsValues`; from `CanonicalJSONContractTests.swift`: `decodesEveryKindOfValue`, `integersOutsideC5Rule1AreRefused`, `aLoneSurrogateIsRefusedNotReplaced` (its decoding half); from `DisplayDigestContractTests.swift`: `hexIsTwoLowercaseDigitsPerByte`, `hexReadsOnlyTheContractsSpelling`; from `RequestSigningContractTests.swift`: `base64urlHasTheURLAlphabetAndNoPadding`. And these, as given:

```ts
it("wire time is exact", () => {
  expect(parseWireTime("2026-11-07T22:20:05.123Z")).toBe(1794090005123);
  expect(formatWireTime(1794090005123)).toBe("2026-11-07T22:20:05.123Z");
  expect(formatWireTime(-1)).toBe("1969-12-31T23:59:59.999Z");
  for (const bad of ["2026-02-30T00:00:00.000Z", "2026-11-07T22:20:05Z", "2026-11-07T22:20:05.12Z", "2026-11-07 22:20:05.123Z",
                     "2026-11-07T22:20:05.123+00:00", "2026-11-07T24:00:00.000Z", " 2026-11-07T22:20:05.123Z", "2026-11-07T22:20:05.123Z\n",
                     "2026-13-01T00:00:00.000Z", "2026-11-07T22:60:05.123Z"]) expect(parseWireTime(bad), bad).toBeNull();
});
it("parseJson takes what the wire carries and refuses the rest", () => {
  expect(parseJson('{"a":[1,-2,0,true,null,"x"],"b":{}}')).toEqual({ a: [1, -2, 0, true, null, "x"], b: {} });
  expect(parseJson("9007199254740991")).toBe(9007199254740991);
  expect(parseJson('"\\ud83d\\ude42"')).toBe("\u{1F642}");
  for (const bad of ["1.5", "9007199254740992", "-9007199254740992", "1e400", '"\\ud800"', '"\\udc00x"', '{"\\ud800":1}', "{", "", "[1,]"]) {
    let thrown: unknown; try { parseJson(bad); } catch (e) { thrown = e; }
    expect(thrown, bad).toBeInstanceOf(DecodeError);
    expect((thrown as DecodeError).kind).toBe("dataCorrupted");
  }
});
it("a decoding error names its kind and its path and never the value", () => {
  const raw = parseJson('{"item":{"since":"SECRET WORDS","n":"x"}}') as { [k: string]: JsonValue };
  const item = obj(raw, "item", "");
  for (const [read, kind, path] of [[() => time(item, "since", "item"), "dataCorrupted", "item.since"],
       [() => int(item, "n", "item"), "typeMismatch", "item.n"], [() => str(item, "gone", "item"), "keyNotFound", "item.gone"]] as const) {
    let thrown: unknown; try { read(); } catch (e) { thrown = e; }
    expect(thrown).toBeInstanceOf(DecodeError);
    expect((thrown as DecodeError).message).toBe(kind + " at " + path);
    expect(String(thrown)).not.toContain("SECRET");
  }
  expect(strOrNull(item, "gone", "item")).toBeNull();
});
it("the lists are C0.5's and the fleet's own forms", () => {
  expect(isDeviceId("7c1e2b9a40d3") && !isDeviceId("7C1E2B9A40D3") && !isDeviceId("7c1e2b9a40d3\n")).toBe(true);
  expect(isPairCode("day6-mTEWr8OgGabwfPAjg") && !isPairCode("day6-mTEWr8OgGabwfPAj") && !isPairCode("day6+mTEWr8OgGabwfPAjg")).toBe(true);
  expect(isBundleId("a".repeat(64)) && !isBundleId("A".repeat(64)) && !isBundleId("a".repeat(63))).toBe(true);
  expect(isSessionId("48d63b54-1793914207") && isStewardName("nix-steward") && isChannel("dev-fleet") && !isChannel("a--b") && !isChannel("a-")).toBe(true);
  expect(newUuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
```

- [ ] **Step 2: Run** `npm test -- test/core/wire/primitives.test.ts`. Expected: FAIL (the modules do not exist).

- [ ] **Step 3: Implement** the six modules to the Produces block. `parseWireTime` reads the seven fields as ASCII digits and reads them back from the `Date.UTC` it makes, as the Swift does, so that the 30th of February is refused and not rolled over. `parseJson` is `JSON.parse` followed by one walk that checks every number and every string and key; `1.0` therefore reads as `1`, which is right, since the wire has no float. Every id test anchors its pattern at both ends with no multiline flag.

- [ ] **Step 4: Run** the test, then `npm test`. Expected: PASS.

- [ ] **Step 5: Ledger.** Rows for `WirePrimitivesTests.swift` and `WirePrimitivesContractTests.swift`: `part`, the note naming `clockLines` and `deviceLinesAreC117Verbatim` as Task 5's and `wireTimeDecodingRefusesWhatParsingRefuses` and `wireEnumsCodeAsPlainStrings` as Task 7's (they are about decoding a model). Rows for `CanonicalJSONContractTests.swift`, `DisplayDigestContractTests.swift` and `RequestSigningContractTests.swift`: `part`, naming what this task took and leaving the rest to Tasks 6, 8 and 10; `subscriptAndStringValue` and `codableRoundTrips` are noted as having no counterpart (a `JsonValue` is a plain value with no wrapper).

- [ ] **Step 6: Commit**: subject `web: wire primitives: strict JSON, times, ids, hex and the known values`; paths `web/src/core/wire web/test/core/wire/primitives.test.ts web/test/PORT-LEDGER.md`.

### Task 5: The lines this plan composes

**Files:**
- Create: `src/core/lines.ts`
- Test: `test/core/lines.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** the members of `Lines.swift` that Appendix A names, letter for letter.

**Interfaces:**
- Consumes: nothing.
- Produces, all from `lines.ts` (Appendix A gives each one's text and source; a function's parameters are named here):
  - constants: `pairThisBrowser`, `pairingCodesDiffer`, `pairingLapsed`, `pairingHeraDidNotAnswer`, `pairingKeysUnusable`, `replacePairing`, `replace`, `cancel`, `pasteHint`, `notAPairingLink`, `notPaired`, `clockDiffers`, `storeCouldNotBeRead`, `storagePersistent`, `storageMayClear`, `thisDevice`, `id`, `sigKey`, `build`, `inbox`, `read`, `fleet`, `health`, `settings`, `positronItem`;
  - `live(secondsAgo: number): string`; `offline(lastSynced: string | null): string`; `confirmOnHera(grouped: string): string`; `groupCode(code: string): string` (`"239620"` gives `"239 620"`); `documentTitle(unread: number | null): string`; `notSentHeraRefused(status: number): string`; `itemsCouldNotBeRead(n: number): string`;
  - `hm(millis: number, timeZone: string): string` and `hms(millis: number, timeZone: string): string`: `HH:MM` and `HH:MM:SS`, 24-hour, in the named zone, whatever the browser's locale (C11.0).

- [ ] **Step 1: Write the failing test.** One table, each row a member and its exact text as Appendix A gives it, with the middle dot written `\u00B7`; and:

```ts
it("the composed lines are the contracts' to the letter", () => {
  expect(L.live(0)).toBe("Live \u00B7 synced 0 s ago");
  expect(L.live(14)).toBe("Live \u00B7 synced 14 s ago");
  expect(L.offline("14:02")).toBe("Offline \u00B7 last synced 14:02");
  expect(L.offline(null)).toBe("Offline");
  expect(L.confirmOnHera(L.groupCode("239620"))).toBe("Confirm on hera: 239 620");
  expect(L.groupCode("000353")).toBe("000 353");
  expect(L.documentTitle(null)).toBe("Inbox");
  expect(L.documentTitle(0)).toBe("Inbox");
  expect(L.documentTitle(9)).toBe("Inbox (9)");
  expect(L.notSentHeraRefused(502)).toBe("Not sent: hera refused (502)");
  expect(L.itemsCouldNotBeRead(1)).toBe("1 item could not be read");
  expect(L.itemsCouldNotBeRead(3)).toBe("3 items could not be read");
});
it("clock times are 24-hour in the zone given", () => {
  const t = 1794090005123;                                  // 2026-11-07T22:20:05.123Z
  expect(L.hm(t, "America/Los_Angeles")).toBe("14:20");
  expect(L.hms(t, "America/Los_Angeles")).toBe("14:20:05");
  expect(L.hm(t, "UTC")).toBe("22:20");
  expect(L.hm(1794096000000, "UTC")).toBe("00:00");         // midnight reads 00, never 24
  expect(L.hm(t, "Asia/Kolkata")).toBe("03:50");
});
```

Translate `WirePrimitivesTests.clockLines` and the rows of `WirePrimitivesContractTests.deviceLinesAreC117Verbatim` that name a member of this task.

- [ ] **Step 2: Run** `npm test -- test/core/lines.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `lines.ts`.** Each member carries a one-line comment naming its source as Appendix A does. `hm` and `hms` use `Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", hour: "2-digit", minute: "2-digit" })` and its `formatToParts`, never a locale's own pattern.

- [ ] **Step 4: Run.** PASS; then `npm test` (the ASCII scan of Task 3 passes with the escapes).

- [ ] **Step 5: Ledger**: the two rows of Task 4 lose `clockLines`; `deviceLinesAreC117Verbatim` stays owed for the lines that later plans compose, named as such.

- [ ] **Step 6: Commit**: subject `web: the lines the foundation composes, each from the contracts, the design or Lines.swift`; paths `web/src/core/lines.ts web/test/core/lines.test.ts web/test/PORT-LEDGER.md`.

### Task 6: Canonical JSON (C5.2)

**Files:**
- Create: `src/core/canonical.ts`
- Create (copied byte for byte): `test/fixtures/digest/digest_vectors.json`, `test/fixtures/digest/item_d1.json` from `gateway/tests/fixtures/`
- Test: `test/core/canonical.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Wire/CanonicalJSON.swift`.

**Interfaces:**
- Consumes: `JsonValue`, `isWellFormed` (Task 4); `sha256Hex`, `readText` (Task 1).
- Produces: `export function canonicalBytes(value: JsonValue): Uint8Array`, C5.2's seven rules, and `export class CanonicalError extends Error`, thrown for a number that is not a safe integer, a string or key with a lone surrogate, and anything that is no `JsonValue` (`undefined`, a function, a `bigint`).

- [ ] **Step 1: Write the failing tests.** With `text = (v: JsonValue) => new TextDecoder().decode(canonicalBytes(v))`:

```ts
const D1 = { v: 1, id: "qna:2b3b5c56de32", kind: "poll", ask: "Write the migration for file (2) only, or both?",
  options: [{ key: "1", label: "File (2) only" }, { key: "2", label: "Both files \u2014 one migration" },
            { key: "3", label: "Neither: leave caf\u00e9 as is" }],
  command: null, asker: { session_id: "0a1b2c3d-1794000000", title: "ares-pipeline", host: "hera" },
  router: { row_id: "2b3b5c56de32", question_index: 0, fingerprint: "99d8d7b10cd725c95e3cd3f80421c948bb29418ccb9204daae140c10f1fc04c5" },
  binding: null };
it("vectorD1", () => {
  expect(text(D1)).toBe('{"ask":"Write the migration for file (2) only, or both?","asker":{"host":"hera","session_id":"0a1b2c3d-1794000000","title":"ares-pipeline"},"binding":null,"command":null,"id":"qna:2b3b5c56de32","kind":"poll","options":[{"key":"1","label":"File (2) only"},{"key":"2","label":"Both files \u2014 one migration"},{"key":"3","label":"Neither: leave caf\u00e9 as is"}],"router":{"fingerprint":"99d8d7b10cd725c95e3cd3f80421c948bb29418ccb9204daae140c10f1fc04c5","question_index":0,"row_id":"2b3b5c56de32"},"v":1}');
  expect(canonicalBytes(D1).length).toBe(497);
  expect(sha256Hex(canonicalBytes(D1))).toBe("3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a");
});
it("vectorD2", () => {
  // C12's D2 input, as an object literal; 280 bytes; SHA-256 988654db8b6f322e746397d2c9e1001a01aa50e4f8c1f898de6e6171b0e3dd53
});
it("vectorD3", () => {
  const command = { text: "sudo systemctl restart ingest-worker && echo \"done\" > /tmp/\u00e9tat\n\tgrep -c '\\d' log \u2014 \ud835\udd38\u2028end",
                    warning: "Runs as root on andoria-08" };
  // C12's D3 input with that command; 545 bytes; the bytes hold c3 a9, e2 80 94, f0 9d 94 b8 and e2 80 a8 in that order, U+2028
  // written literally and the line feed and the tab as \n and \t; SHA-256 c11494b3caf94189c5151f428d5d2b1efada0600d2cc48706d205b07e44bee53
});
it("membersAreSortedByTheKeysUtf8BytesNotByCodeUnits", () => {
  // U+FB00 is ef ac 80 and U+1F600 is f0 9f 98 80: bytes put U+FB00 first, UTF-16 code units (d83d before fb00) the other way.
  expect(text({ "\u{1F600}": 1, "\uFB00": 2 })).toBe('{"\uFB00":2,"\u{1F600}":1}');
  expect(text({ b: 1, a: 2, B: 3, aa: 4, "": 5 })).toBe('{"":5,"B":3,"a":2,"aa":4,"b":1}');
});
it("integersAreShortestDecimalAndNothingElseIsANumber", () => {
  expect(text([0, -0, 7, -7, 9007199254740991, -9007199254740991])).toBe("[0,0,7,-7,9007199254740991,-9007199254740991]");
  for (const bad of [1.5, 9007199254740992, NaN, Infinity, -Infinity, 1e21]) expect(() => canonicalBytes(bad), String(bad)).toThrow(CanonicalError);
});
it("aLoneSurrogateIsRefusedNotReplaced", () => {
  expect(() => canonicalBytes("a\ud800b")).toThrow(CanonicalError);
  expect(() => canonicalBytes({ "\udc00": 1 })).toThrow(CanonicalError);
  expect(Array.from(canonicalBytes("\ud83d\ude42"))).toEqual([0x22, 0xf0, 0x9f, 0x99, 0x82, 0x22]);
});
it("controlCharactersAreEscapedByRule4", () => {
  expect(text("\u0000\u0001\u0008\u0009\u000a\u000b\u000c\u000d\u001f")).toBe('"\\u0000\\u0001\\b\\t\\n\\u000b\\f\\r\\u001f"');
  expect(text('"\\/\u007f\u2028\u2029\u0085')).toBe('"\\"\\\\/\u007f\u2028\u2029\u0085"');
});
it("the gateway's three digest vectors", () => {
  const vectors = JSON.parse(readText("test/fixtures/digest/digest_vectors.json")) as { input: JsonValue; sha256: string }[];
  expect(vectors.length).toBe(3);
  for (const v of vectors) expect(sha256Hex(canonicalBytes(v.input))).toBe(v.sha256);
});
```

Translate also, from `CanonicalJSONTests.swift` and `CanonicalJSONContractTests.swift`: `escapesAndIntegers`, `rejectsFloats`, `everythingElseIsWrittenLiterally`, `textIsNeverNormalized`, `containersAreCompactAndMayBeEmpty`, `vectorD3InTheContractsAsciiForm`, `vectorsHashToTheContractsDigests`, `vectorS1Body` (the 250 bytes of C12's S1 body from its object, and its `Content-Digest` is Task 10's).

- [ ] **Step 2: Run** `npm test -- test/core/canonical.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `canonicalBytes(value: JsonValue): Uint8Array`**, by hand: no `JSON.stringify` for anything but nothing at all. Keys are ordered by comparing their UTF-8 bytes (`TextEncoder`), never by `sort()`'s default; a string is walked by code point; the output is encoded once by `TextEncoder`. `-0` is written `0`.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `CanonicalJSONTests.swift` `done`; `CanonicalJSONContractTests.swift` `done`, the note naming the two tests without a counterpart from Task 4.

- [ ] **Step 6: Commit**: subject `web: canonical JSON to C5.2, on D1 to D3 and the gateway's vectors`; paths `web/src/core/canonical.ts web/test/core/canonical.test.ts web/test/fixtures/digest web/test/PORT-LEDGER.md`.

### Task 7: The item, and the wire samples

**Files:**
- Create: `src/core/wire/item.ts`
- Create (copied byte for byte): `test/fixtures/wire/*.json`, the 50 files of `app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/`
- Test: `test/core/wire/item.test.ts`, `test/fixtures.test.ts`
- Modify: `test/support/node.ts` (one export), `test/PORT-LEDGER.md`

**Ports:** `Wire/Item.swift`.

**Interfaces:**
- Consumes: Task 4's readers, `DecodeError`, `JsonValue`, `KNOWN`, `isKnown`.
- Produces:
  - `test/support/node.ts`: `fixture(name: string): string`, the text of `test/fixtures/wire/<name>.json`.
  - `item.ts`: `export function decodeItem(raw: JsonValue, path?: string): Item` (throws `DecodeError`); `export function hasUnknownValues(item: Item): boolean`; `export function withheldForm(item: Item): Item` (a copy; C1.6's text set removed); `export function isRouterCard(item: Item): boolean` (`qna:`); `export function isChatId(id: string): boolean` (`chat:`); and the types below, whose keys are the wire's own.

```ts
export interface Item {
  id: string; seq: number; rev: number; kind: string; source: string; shape: string; positron: boolean; withheld: boolean;
  asker: Asker; since: string; ask: string | null; context: string | null; context_format: string | null;
  options: ItemOption[] | null; escapes: Escapes; blocking: Blocking; time_sensitive: TimeSensitive; deadline: string | null;
  default: ItemDefault | null; risk: Risk; command: Command | null; fingerprint: string | null; display_digest: string;
  native: Native; form: Form | null; chat: ChatInfo | null; state: string; stream: string | null; reason: Reason | null;
  answer: Answer | null; marks: Marks; notice_action: string | null; tag: string; notified: JsonValue | null;
}
export interface Asker { session_id: string | null; title: string | null; tool: string | null; host: string; group: string | null;
  conductor: string | null; steward: string | null; topic: string | null }
export interface ItemOption { key: string; label: string | null; description: string | null; recommended: boolean; enabled: boolean;
  disabled_reason: string | null }
export interface Escape { enabled: boolean; via: string | null; reason: string | null }
export interface Escapes { reply: Escape | null; chat: Escape | null; more: Escape | null; drop: Escape | null }
export interface Blocking { value: boolean; how: string | null; blocks: number | null }
export interface TimeSensitive { value: boolean; how: string | null }
export interface ItemDefault { text: string; by_text: string | null }
export interface Risk { level: string; rule: string | null; context_word: string | null }
export interface Command { text: string; warning: string | null; clipped: boolean }
export interface Native { router_id: string | null; router_status: string | null; question_index: number | null; tool_use_id: string | null;
  steward: string | null; q_id: string | null; discussion_ids: string[]; request_id: string | null; dedupe_key: string | null;
  location: string | null }
export interface Form { step: number; steps: number; review: boolean }
export interface ChatInfo { session_id: string; route: string; binding: string | null; turn: string; parked: boolean;
  live_line: string | null; quick_replies: string[]; last_agent_at: string | null }
export interface Receipt { state: string; code: string | null; text: string | null; at: string | null }
export interface Answer { answer_id: string | null; by: string; device_id: string | null; via: string | null; path: string | null;
  choice: string | null; condition: string | null; text: string | null; given_at: string; hold_id: string | null; due_at: string | null;
  receipt: Receipt; decision: string | null }
export interface Reason { code: string; text: string; at: string }
export interface Marks { needs_pane: string | null; still_open: boolean; reread_at: string | null; rereading: boolean; returned: boolean }
```

Which keys are required and which may be `null` or missing is `Item.swift`'s: a Swift `String?` is `string | null` here and reads a missing key as `null`; a non-optional Swift property is required. `tag` must pass `isTag`, `display_digest` and a present `fingerprint` of a router card are kept as sent, and a timestamp must pass `parseWireTime`. Every string is kept exactly as `JSON.parse` gave it (C0.4).

- [ ] **Step 1: Copy the samples and write the failing tests.**

```bash
cd /Users/johnw/Products/agent-inbox-web && mkdir -p web/test/fixtures/wire &&
cp app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/*.json web/test/fixtures/wire/ && ls web/test/fixtures/wire | wc -l
```

Expected: `50`.

`test/fixtures.test.ts`: `thereAreFiftySamples` (`listFiles("test/fixtures/wire").length` is 50); `eachCopyIsItsSourceWhileTheSourceExists` (for each sample and for the two digest fixtures of Task 6, when its source under `repoRoot` exists, `sha256Hex` of the copy equals that of the source; when `app/` is gone, as after the archive, the test passes with nothing compared).

`test/core/wire/item.test.ts`: translate, from `ItemTests.swift` and `ItemContractTests.swift`: `decodesThePoll`, `decodesThePositronSnapshot`, `withheldFormEmptiesTheTextSet`, `unknownValuesMeanNeedsPane`, `missingKeysReadAsNull`, `everyFieldDecodesFromItsWireKey`, `theStewardFixtureIsC17sExample`, `thePermissionFixtureIsVectorD3`, `theOtherFixturesHoldOnlyListedValues`, `hasUnknownValuesReadsAllTenFields`, `aMissingValueIsNotAnUnknownOne`, `withheldFormChangesExactlyC16sTextSet`, `withheldFormDoesNotConjureAnAnswerOrAChat`, `theGatewaysWithheldSnapshotIsAFixedPoint`, `idFamiliesTellRouterCardsAndChatsApart`, `eachMarksFlagIsItsOwn`, `notifiedKeepsItsKeysAsTheyArrived`, `keysThatNoTypeNamesAreIgnored`, `aRequiredKeyThatIsMissingOrNullDoesNotDecode`; from `WirePrimitivesContractTests.swift`: `wireTimeDecodingRefusesWhatParsingRefuses`, `wireEnumsCodeAsPlainStrings`. And, as given:

```ts
it("every item among the samples decodes, and its strings are the bytes that came", () => {
  const names = ["answered", "c17-poll", "c17-poll-r6", "c17-positron", "c17-positron-r6", "c17-steward", "chat-dialogs", "chat-discussion",
    "chat-handover", "clio-menu", "clio-notice", "d3-permission", "declared-chat", "declared-menu", "declared-poll", "declared-poll-routine",
    "fleet-chat", "fleet-notice-stall", "history-decision", "history-noise", "history-read", "notice-stall", "page-held", "permission-r8",
    "prose-chat", "prose-page", "prose-yesno", "prose-yesno-chat", "steward-nix-ready", "steward-ready", "withdrawn-pane"];
  expect(names.length).toBe(31);
  for (const name of names) {
    const raw = parseJson(fixture(name)) as { [k: string]: JsonValue };
    const item = decodeItem(raw);
    expect(item.id, name).toBe(raw.id);
    expect(item.ask, name).toBe(raw.ask ?? null);
    expect(item.display_digest, name).toBe(raw.display_digest);
  }
});
it("an item's text never reaches a decoding error", () => {
  const raw = parseJson(fixture("c17-poll")) as { [k: string]: JsonValue };
  raw.ask = 7;
  (raw.asker as { [k: string]: JsonValue }).title = "SECRET TITLE";
  let thrown: unknown; try { decodeItem(raw, "data"); } catch (e) { thrown = e; }
  expect((thrown as DecodeError).message).toBe("typeMismatch at data.ask");
  expect(String(thrown)).not.toContain("SECRET");
});
```

- [ ] **Step 2: Run** `npm test -- test/core/wire/item.test.ts test/fixtures.test.ts`. Expected: `fixtures.test.ts` passes; `item.test.ts` FAILS.

- [ ] **Step 3: Implement `item.ts`** to the Produces block and to `Item.swift`'s comments: `hasUnknownValues` is the ten fields and the escapes' own lists (`reply`: `router-text`, `discussion`, `steward-condition`; `chat`: `router-chat`, `discussion`, `conductor`, `no-then-chat`; `more` and `drop`: `conductor`); `withheldForm` clears exactly `asker.title`, `ask`, `context`, `options` (to `null`), `default`, `command`, `risk.rule`, `risk.context_word`, `native.location`, `answer.text`, `answer.condition`, `chat.live_line`, and sets `chat.quick_replies` to `[]` and `withheld` to `true`.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `ItemTests.swift` and `ItemContractTests.swift` `done`; the notes name, as without a counterpart, `roundTripsThroughTheStoreEncoding`, `everyFieldEncodesUnderItsWireKey`, `fixturesRoundTripKeyForKey`, `anUnknownValueSurvivesTheStoreEncoding`, `textKeepsItsBytesThroughTheStoreEncoding` and `eachAccessMakesANewCoder` (the web keeps an item as the object it decoded, under the wire's own keys, so there is no second encoding to test; Task 13 tests what the cache gives back).

- [ ] **Step 6: Commit**: subject `web: the item's types and decoder, and the fifty wire samples`; paths `web/src/core/wire/item.ts web/test/core/wire/item.test.ts web/test/fixtures.test.ts web/test/fixtures/wire web/test/support/node.ts web/test/PORT-LEDGER.md`.

### Task 8: The display digest (C5.1, 7.6)

**Files:**
- Create: `src/core/digest.ts`
- Test: `test/core/digest.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Digest/DisplayDigest.swift`.

**Interfaces:**
- Consumes: `Item`, `isRouterCard`, `decodeItem` (Task 7); `canonicalBytes` (Task 6); `toHex` (Task 4); `fixture` (Task 7).
- Produces:
  - `export function digestDocument(item: Item): JsonValue | null`: C5.1's object, every key present; `null` for a withheld item and for a router card without `native.router_id` or `fingerprint`.
  - `export async function digestOf(document: JsonValue): Promise<string>`: the SHA-256 of its canonical bytes by `crypto.subtle.digest`, as 64 lowercase hex.
  - `export async function digestOfItem(item: Item): Promise<string | null>`.
  - `export async function servedDigestDiffers(item: Item): Promise<boolean>`: `false` when the item has no document; else whether the computed digest differs from the one the gateway served. This function holds the only read of `item.display_digest` in `src/` (7.6 item 5), which Task 3's scan enforces.

- [ ] **Step 1: Write the failing tests.** Translate every test of `DisplayDigestTests.swift` (`d1`, `d2`, `d3`, `commandOnlyForPermissionDialogs`, `routerCardWithoutFingerprintCannotBeAnswered`, `withheldCannotBeAnswered`, `chatBindsItsBinding`) and, from `DisplayDigestContractTests.swift`, `theVectorsDocumentsAreC12sBytes`, `computeHashesAnyDocument`, `theWithheldFlagAloneDecides`, `aFetchedPositronItemHasTheDigestOfItsText`, `aRouterCardWithoutItsRowCannotBeAnswered`, `onlyARouterCardHasARouter`, `theQuestionIndexIsTheCurrentStepsAndZeroWhenUnset`, `theCommandIsItsTextAndWarningOnly`, `optionsAreKeysAndLabelsInTheItemsOrder`, `aGatewayNoticeHasNullForWhatItLacks`, `aChatIsBoundByItsBindingAlone`, `digestHexMatchesPublishedValues` (its two SHA-256 values, through `digestOf`'s own hashing of known bytes). And, as given:

```ts
it("item_d1 has D1's digest", async () => {
  const item = decodeItem(parseJson(readText("test/fixtures/digest/item_d1.json")));
  expect(await digestOfItem(item)).toBe("3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a");
});
it("everyWireSampleHasTheDigestItCarries", async () => {
  // the 31 names of Task 7's list. 29 of them: digestOfItem(item) === raw.display_digest and servedDigestDiffers(item) === false.
  // The two withheld ones, c17-positron and c17-positron-r6: digestDocument(item) === null and servedDigestDiffers(item) === false.
  // The count of items compared is asserted: 29.
});
it("a digest that differs is seen", async () => {
  const item = decodeItem(parseJson(fixture("c17-poll")));
  expect(await servedDigestDiffers({ ...item, ask: item.ask + " " })).toBe(true);
});
it("the document takes its strings as they came, never normalized", async () => {
  const item = decodeItem(parseJson(fixture("c17-poll")));
  const composed = await digestOfItem({ ...item, ask: "caf\u00e9" }), decomposed = await digestOfItem({ ...item, ask: "cafe\u0301" });
  expect(composed).not.toBe(decomposed);
});
```

- [ ] **Step 2: Run** `npm test -- test/core/digest.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `digest.ts`** as `DisplayDigest.swift` builds the document: `command` only when `item.source` is `permission` and the item has a command; `router` only for a router card, `question_index` `0` when unset; `binding` from `item.chat`; options as `{key, label}` in the item's order, `[]` when there are none.

- [ ] **Step 4: Run.** PASS; `npm test` (Task 3's `digest-read` scan passes: the read is in `digest.ts`).

- [ ] **Step 5: Ledger**: `DisplayDigestTests.swift` and `DisplayDigestContractTests.swift` `done`.

- [ ] **Step 6: Commit**: subject `web: the display digest, on C12's vectors and every wire sample's own`; paths `web/src/core/digest.ts web/test/core/digest.test.ts web/test/PORT-LEDGER.md`.

### Task 9: Events, the sync page, health, the roster and refusals

**Files:**
- Create: `src/core/wire/events.ts`, `src/core/wire/device.ts`, `src/core/wire/sync.ts`, `src/core/wire/health.ts`, `src/core/wire/refusal.ts`, `src/core/wire/responses.ts`
- Test: `test/core/wire/models.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Wire/Events.swift`, `Wire/Device.swift`, `Wire/Sync.swift`, `Wire/Health.swift`, and of `Wire/Responses.swift` the open items, the pairing's answer and the refusal.

**Interfaces:**
- Consumes: Tasks 4 and 7.
- Produces (keys are the wire's; every decoder throws `DecodeError` and takes an optional `path`):
  - `events.ts`: `export type EventPayload = { type: "item"; item: Item } | { type: "message"; message: ChatMessage } | { type: "hold"; hold: Hold } | { type: "roster"; device: Device } | { type: "unknown"; name: string } | { type: "undecodable"; what: string }`; `export interface WireEvent { seq: number; at: string; type: string; payload: EventPayload }`; `decodeEvent(raw: JsonValue, path?: string): WireEvent` (an unreadable envelope throws; a `data` that cannot be read is `undecodable` with the error's message; a type this build does not list is `unknown` and its data is not read); `ChatMessage` and `Delivery` and `Hold` as C2.2 and C2.3 give them, field for field as `Events.swift` has them; `decodeChatMessage`, `decodeHold`; `export interface FleetFrame { fleet_rev: number; at: string }` and `decodeFleetFrame`.
  - `device.ts`: `export interface Device { device_id: string; name: string; platform: string; key_storage: string; roster_guard: string | null; state: string; awaiting: string[]; paired_at: string | null; revoked_at: string | null; approved_by: string | null; sig_key_sha256: string; roster_key_sha256: string | null; build: JsonValue | null; rekey_pending: boolean }`; `decodeDevice`. `roster_key_sha256` reads `null` for a missing key, a `null` and an empty string, since a web device has none (5.6 row 9); `rekey_pending` reads `false` when missing; `build` is kept as it came, since its web form is the gateway stream's (5.6 row 10).
  - `sync.ts`: `Counts { unread, blocking, rest, badge, check: number; unreachable: { [host: string]: number } }`; `AuditSummary`, `AuditBase`, `AuditPage` as `Sync.swift` has them; `export interface SyncResponse { events: (WireEvent | null)[]; next: number; head: number; more: boolean; audit: AuditPage; roster: Device[]; counts: Counts; health: Health | null; server_time: string }`; `decodeCounts`, `decodeSyncResponse`. An event whose envelope cannot be read is `null` in `events` and costs nothing else; a `health` that cannot be read is `null`; any other key that cannot be read fails the page.
  - `health.ts`: `Health`, every block optional and `null` when absent, as `Health.swift` has it, with the web's additions: `web: { bundle: string; origin: string } | null`, and `gateway: { env: string; commit: string | null; started_at: string | null } | null`; `decodeHealth`. A capability missing from `router_copy.capabilities` reads `false`.
  - `refusal.ts`: `export interface Refusal { error: { code: string; reason: string; args: JsonValue | null; retry_after_s: number | null }; winner: Winner | null; receipt: Receipt | null }`; `Winner { by: string; device_id: string | null; via: string | null; choice: string | null; at: string | null }`; `decodeRefusal(raw: JsonValue): Refusal` (throws when `error.code` or `error.reason` is no string; a `winner` or a `receipt` that cannot be read is `null` and costs the line nothing); `unreadableRefusal(status: number): Refusal` (`code` `""`, `reason` `notSentHeraRefused(status)`, the rest `null`).
  - `responses.ts`: `OpenItemsResponse { items: (Item | null)[]; head: number }` and `decodeOpenItems`; `PairAccepted { device_id: string; state: string; awaiting: string[]; comparison_code: string; gateway: string | null; env: string | null }` and `decodePairAccepted` (`device_id` must pass `isDeviceId`, `comparison_code` must be six ASCII digits, else `dataCorrupted`).

- [ ] **Step 1: Write the failing tests.** Translate, from `WireModelsTests.swift`: `syncResponse`, `health`, `eventPayloads`, `refusalWithWinner`; from `WireModelsContractTests.swift`: `oneSpoiledElementLosesOnlyItself`, `aSyncPageKeepsEveryReadableEvent`, `anEventReadsDataOnlyForTheTypesItKnows`, `aMessageKeepsEveryFieldInItsPlace`, `aDividerAndAWithheldMessageHaveNoText`, `aValueOutsideTheListsStillDecodesAndIsNotKnown`, `aHoldKeepsEveryFieldAndABatchKeepsItsTargets`, `aDeviceKeepsEveryFieldAndAPendingOneHasNulls`, `everyFieldOfTheSyncResponseIsRead`, `aSyncResponseWithoutHealthHasNone`, `theWholeSnapshotKeepsEveryFieldInItsPlace`, `optionalPartsOfTheSnapshotMayBeNullOrMissing`, `dictionariesKeepTheirKeysAsTheyArrived`, `argsAreAbsentNullOrAnObject`, `aRefusalCarriesItsLineAndWhatBesideIt`, `textStaysAsReceived`; and all nine of `WireModelsDamageTests.swift`. And, as given:

```ts
it("a web device reads with no roster key", () => {
  const d = decodeDevice(parseJson('{"device_id":"7c1e2b9a40d3","name":"Phone Safari","platform":"web","key_storage":"webcrypto","roster_guard":"none","state":"active","awaiting":[],"paired_at":"2026-11-16T20:00:00.000Z","revoked_at":null,"approved_by":"terminal","sig_key_sha256":"698bea63dc44a344663ff1429aea10842df27b6b991ef25866b2c6c02cdcc5be","roster_key_sha256":"","build":{"commit":"' + "a".repeat(64) + '","profile_expires_at":null}}'));
  expect(d.platform).toBe("web");
  expect(d.roster_key_sha256).toBeNull();
  expect(d.rekey_pending).toBe(false);
});
it("health carries the bundle the gateway serves", () => {
  const h = decodeHealth(parseJson('{"gateway":{"env":"dev","commit":null,"started_at":null},"web":{"bundle":"' + "b".repeat(64) + '","origin":"http://127.0.0.1:7444"}}'));
  expect(h.web).toEqual({ bundle: "b".repeat(64), origin: "http://127.0.0.1:7444" });
  expect(h.gateway?.env).toBe("dev");
  expect(decodeHealth(parseJson("{}")).web).toBeNull();
});
it("a refusal that is not C0.6's reads as the device's own line", () => {
  expect(unreadableRefusal(502)).toEqual({ error: { code: "", reason: "Not sent: hera refused (502)", args: null, retry_after_s: null }, winner: null, receipt: null });
  expect(() => decodeRefusal(parseJson('{"error":"no"}'))).toThrow(DecodeError);
});
it("the pairing's answer is checked before it is believed", () => {
  const ok = '{"device_id":"7c1e2b9a40d3","state":"pending","awaiting":["terminal"],"comparison_code":"000353","gateway":"hera","env":"dev"}';
  expect(decodePairAccepted(parseJson(ok)).comparison_code).toBe("000353");
  for (const bad of [ok.replace("000353", "353"), ok.replace("000353", "00035a"), ok.replace("7c1e2b9a40d3", "7C1E2B9A40D3")])
    expect(() => decodePairAccepted(parseJson(bad))).toThrow(DecodeError);
});
```

- [ ] **Step 2: Run** `npm test -- test/core/wire/models.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the six modules to the Produces block and to the Swift files' comments.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `WireModelsDamageTests.swift` `done`. `WireModelsTests.swift` and `WireModelsContractTests.swift` `part`: the note names the tests of bodies and of the calls of later plans (`holdAccepted`, `answerBodyIsS1`, `messageBodyEmitsNulls`, `theHoldResponsesKeepEveryField`, `theItemResponsesKeepTheirItem`, `thePaneAndTheFleetKeepEveryField`, `theReviewsKeepCommitsAndDiffsAndIgnoreTheRest`, `theApprovalPairingAndRosterAnswersKeepEveryField`, `everyBodyWritesEveryKeyItsCallNames`, `bodiesCompareByEveryField`) as owed by the plans that build those calls, and `theListResponsesAreStoredLikeTheOthers` and `aStoredSnapshotComesBackAsItWas` as without a counterpart (no second encoding). `WireModelsPublicAPITests.swift`: `none` (it pins Swift's access levels).

- [ ] **Step 6: Commit**: subject `web: events, the sync page, health, the roster and refusals, decoded as the Swift models read them`; paths `web/src/core/wire web/test/core/wire/models.test.ts web/test/PORT-LEDGER.md`.

### Task 10: Request signing and the query's encoding (C4)

**Files:**
- Create: `src/core/crypto/sign.ts`, `src/core/crypto/query.ts`, `test/support/keys.ts`
- Test: `test/core/crypto/sign.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Security/RequestSigning.swift`, `Security/QueryEncoding.swift`.

**Interfaces:**
- Consumes: `toBase64`, `fromBase64`, `toBase64Url`, `fromHex`, `utf8` (Task 4); `sha256Hex` (Task 1).
- Produces:
  - `query.ts`: `export type QueryItem = readonly [name: string, value: string]`; `export function encodeQuery(items: readonly QueryItem[]): string` (C4.2: `name=value` joined by `&`, no leading `?`; every byte of the UTF-8 outside `A-Z a-z 0-9 - . _ ~ : ,` as `%` and two uppercase hex digits).
  - `sign.ts`: `export const EMPTY_DIGEST = "sha-256=:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=:"`; `export interface SignedHeaders { "Content-Digest": string; "Signature-Input": string; Signature: string }`; `contentDigest(body: Uint8Array): Promise<string>`; `signatureParams(created: number, keyId: string, nonce: string): string`; `signatureBase(method: string, path: string, query: string, contentDigest: string, params: string): Uint8Array` (five lines joined by LF, none after the last; `query` without its `?`); `sign(request: { method: string; path: string; query: string; body: Uint8Array; keyId: string; created: number; nonce: string; key: CryptoKey }): Promise<SignedHeaders>` (`crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, base)`, whose 64 bytes are already `r || s`); `verify(base: Uint8Array, signatureHeader: string, point: Uint8Array): Promise<boolean>` (`false` for a header out of C4.1's form or a point that is no uncompressed P-256 point; never throws); `newNonce(): string` (16 bytes of `crypto.getRandomValues`, 22 base64url characters).
  - `test/support/keys.ts`: `GENERATOR_HEX` (C12's S1 public key, 130 hex), `GENERATOR_B64URL` (`BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU`), `GENERATOR_FINGERPRINT` (`698bea63dc44a344663ff1429aea10842df27b6b991ef25866b2c6c02cdcc5be`), `scalarOneKey(): Promise<CryptoKey>` (the test key of private scalar 1, imported as a JWK with `d` `AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAE`, `x` `axfR8uEsQkf4vOblY6RA8ncDfYEt6zOg9KE5RdiYwpY`, `y` `T-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU`, not extractable, usage `sign`; C12 says it must never be used for anything else), `T0 = 1794090005000` (2026-11-07T22:20:05Z, S1's `created` in milliseconds).

- [ ] **Step 1: Write the failing tests.**

```ts
const S1 = {
  path: "/v1/items/qna:2b3b5c56de32/answer",
  body: '{"answer_id":"0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10","choice":"1","condition":null,"display_digest":"3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a","given_at":"2026-11-07T22:20:05.123Z","hold_ms":3000,"outbox":false,"path":"screen"}',
  digest: "sha-256=:8SIc4BlJkgfErkN6UTkgVJMsYI0u2+41hA6+W+A/1zY=:",
  params: '("@method" "@path" "@query" "content-digest");created=1794090005;keyid="7c1e2b9a40d3.sig";nonce="NmkxjQ3gLBio8-S9irAVuQ"',
  signature: "inbox=:3EpWDarkw3uWk4rHluHZqR5CD/s49oF+em/UBgQDQew40tiAne2zwdooZkazK16UX8bqL1v3GxzdLiKnHznAAw==:",
};
it("vectorS1", async () => {
  expect(utf8(S1.body).length).toBe(250);
  expect(await contentDigest(utf8(S1.body))).toBe(S1.digest);
  expect(await contentDigest(new Uint8Array())).toBe(EMPTY_DIGEST);
  expect(signatureParams(1794090005, "7c1e2b9a40d3.sig", "NmkxjQ3gLBio8-S9irAVuQ")).toBe(S1.params);
  const base = signatureBase("POST", S1.path, "", S1.digest, S1.params);
  expect(base.length).toBe(285);
  expect(sha256Hex(base)).toBe("4ccabcd09319bf1d7c909b039e424635a5f34fdc0186944d0e2ce8543d30bbfa");
  expect(await verify(base, S1.signature, fromHex(GENERATOR_HEX)!)).toBe(true);        // WebCrypto verifies the contracts' signature
});
it("signReproducesVectorS1ButItsRandomizedSignature", async () => {
  const h = await sign({ method: "POST", path: S1.path, query: "", body: utf8(S1.body), keyId: "7c1e2b9a40d3.sig",
                         created: 1794090005, nonce: "NmkxjQ3gLBio8-S9irAVuQ", key: await scalarOneKey() });
  expect(h["Content-Digest"]).toBe(S1.digest);
  expect(h["Signature-Input"]).toBe("inbox=" + S1.params);
  expect(h.Signature).toMatch(/^inbox=:[A-Za-z0-9+/]{86}==:$/);
  expect(h.Signature).not.toBe(S1.signature);
  expect(await verify(signatureBase("POST", S1.path, "", S1.digest, S1.params), h.Signature, fromHex(GENERATOR_HEX)!)).toBe(true);
});
it("queryEncodingOfEveryASCIIByte", () => {
  const kept = new Set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~:,");
  for (let b = 0; b < 128; b++) {
    const ch = String.fromCharCode(b), want = kept.has(ch) ? ch : "%" + b.toString(16).toUpperCase().padStart(2, "0");
    expect(encodeQuery([[ch, ch]]), String(b)).toBe(want + "=" + want);
  }
});
it("queryEncodingKeepsTheItemsTextAndOrder", () => {
  expect(encodeQuery([])).toBe("");
  expect(encodeQuery([["q", ""]])).toBe("q=");
  expect(encodeQuery([["q", "e\u0301 \u00e9 \u{1F642}"]])).toBe("q=e%CC%81%20%C3%A9%20%F0%9F%99%82");
  expect(encodeQuery([["b", "1"], ["a", "2"]])).toBe("b=1&a=2");
  expect(encodeQuery([["since", "2026-10-08T22:20:05.123Z"]])).toBe("since=2026-10-08T22:20:05.123Z");
  expect(encodeQuery([["q", 'fix: 50% of "tests" & more']])).toBe("q=fix:%2050%25%20of%20%22tests%22%20%26%20more");
});
```

Translate also `RequestSigningTests.swift` (`contentDigests`, `scalarOneKey`, `signsWhatItVerifies`, `queryEncoding`) and, from `RequestSigningContractTests.swift`, `theQueryIsSigned`, `verifyRefusesAnotherKeyOrBase`, `verifyTakesTheSignatureHeaderOnlyInItsOneForm` (all its headers, the third `=` included), `everyNonceIsNewAndSpellsSixteenBytes`, `everyKeyIdFormFitsTheGatewaysGrammar` (the forms `<device>.sig` and `pair:<87>`).

- [ ] **Step 2: Run** `npm test -- test/core/crypto/sign.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the two modules. `verify` matches the header against `^inbox=:([A-Za-z0-9+/]{86}==):$` before it decodes, imports the point as `raw`, and returns `false` for anything it cannot read.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `RequestSigningTests.swift` `done`. `RequestSigningContractTests.swift` `done`, the note naming `aSoftwareKeySignsTheSHA256OfTheMessageAsRawRAndS` and `aSoftwareKeyGivesBackItsScalarAndRefusesOneOutOfRange` as without a counterpart (the web has no software key type of its own: a key is WebCrypto's, and Task 12 tests what it is) and the `.roster` form of `everyKeyIdFormFitsTheGatewaysGrammar` as gone with the roster key (E3).

- [ ] **Step 6: Commit**: subject `web: request signatures and the query's encoding, with S1 verified by WebCrypto`; paths `web/src/core/crypto/sign.ts web/src/core/crypto/query.ts web/test/support/keys.ts web/test/core/crypto/sign.test.ts web/test/PORT-LEDGER.md`.

### Task 11: Comparison code v2 (5.2, E3)

**Files:**
- Create: `src/core/crypto/comparison.ts`
- Test: `test/core/crypto/comparison.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Security/ComparisonCode.swift`, with version 2's inputs.

**Interfaces:**
- Consumes: `utf8` (Task 4); `GENERATOR_B64URL` (Task 10).
- Produces: `export async function comparisonCode(code: string, sigKey: string, origin: string): Promise<string>`: the input is the four strings `agent-inbox pair v2`, `code`, `sigKey`, `origin` joined by LF, none after the last, as UTF-8; the first 8 bytes of its SHA-256, as a big-endian unsigned integer (a `BigInt`), modulo 1,000,000, as six digits with leading zeros.

**Vector P2** is the first row below: P1's code and P1's `sig_key` under the origin `https://inbox.vulcan.lan` give `170315`. This plan computed it in Python (`hashlib`) from the design's formula (5.2) on 2026-11-16, the gateway stream's plan computed the same value on its own, and that stream's Task 9 writes it into the contracts' C12 (G6). The other two rows are this plan's further cases, computed the same way. Once that task is merged, this command shows C12's P2:

```bash
cd /Users/johnw/Products/agent-inbox-web && grep -n -A 12 '^### P2' docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
```

Whoever runs this task with P2 in the contracts compares its inputs and its six digits with the first row, and on any difference stops and reports both: the two documents would disagree, and that is the coordinator's to settle. Run before the merge, the task goes on with the rows as they stand, and the ledger's row for `PairingTests.swift` says `P2 as both plans computed it; compare with C12 once the gateway stream's Task 9 is merged`.

| `code` | `sig_key` | `origin` | SHA-256 of the input | Six digits |
|---|---|---|---|---|
| `day6-mTEWr8OgGabwfPAjg` | `GENERATOR_B64URL` | `https://inbox.vulcan.lan` | `843dc0438dbd430ba918ffbe6356449b615404a73286b42fd06ce438ce46ab14` | `170315` |
| `day6-mTEWr8OgGabwfPAjg` | `GENERATOR_B64URL` | `http://127.0.0.1:7444` | `47702aa49df7abfabbb6105a87e6157ca871fa520600fcbd962f1b1ff3700043` | `734394` |
| `day6-mTEWr8OgGabwfPAZO` | `GENERATOR_B64URL` | `https://inbox.vulcan.lan` | `1eccbff5c60635a11d2bba1df04c53e540ccfeac538fb8def50ce8cc8425ef81` | `000353` |

- [ ] **Step 1: Write the failing test.**

```ts
it("vectorP2", async () => {
  expect(await comparisonCode("day6-mTEWr8OgGabwfPAjg", GENERATOR_B64URL, "https://inbox.vulcan.lan")).toBe("170315");
  expect(await comparisonCode("day6-mTEWr8OgGabwfPAjg", GENERATOR_B64URL, "http://127.0.0.1:7444")).toBe("734394");
});
it("theComparisonCodeKeepsItsLeadingZeros", async () => {
  expect(await comparisonCode("day6-mTEWr8OgGabwfPAZO", GENERATOR_B64URL, "https://inbox.vulcan.lan")).toBe("000353");
});
it("a page that lies about its name shows another code", async () => {
  const honest = await comparisonCode("day6-mTEWr8OgGabwfPAjg", GENERATOR_B64URL, "https://inbox.vulcan.lan");
  for (const other of ["https://inbox.vulcan.lan/", "http://inbox.vulcan.lan", "https://inbox-dev.vulcan.lan", "https://INBOX.vulcan.lan"])
    expect(await comparisonCode("day6-mTEWr8OgGabwfPAjg", GENERATOR_B64URL, other), other).not.toBe(honest);
});
```

- [ ] **Step 2: Run** `npm test -- test/core/crypto/comparison.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `comparisonCode`.** The eight bytes are read into a `BigInt`; a `number` cannot hold them.

- [ ] **Step 4: Run.** PASS.

- [ ] **Step 5: Ledger**: `PairingTests.swift` and `PairingContractTests.swift`: `part`, `comparisonCode` and `theComparisonCodeKeepsItsLeadingZeros` taken here in version 2's form; the tests of the `agentinbox` link, the pin, the two listeners and the rekey's body (`parsesTheInvite`, `refusesWhatItMust`, `pinFromPointAndKey`, `deepLinks`, and all of the contract suite but the comparison code) named as without a counterpart (the link is `https` with the code in its fragment, there is no pin and no rekey: 5.2, 5.5); `pairBody` owed by Task 14.

- [ ] **Step 6: Commit**: subject `web: comparison code v2, over the code, the key and the origin`; paths `web/src/core/crypto/comparison.ts web/test/core/crypto/comparison.test.ts web/test/PORT-LEDGER.md`.

### Task 12: The database and the device key (5.1, 7.3)

**Files:**
- Create: `src/core/store/db.ts`, `src/core/crypto/key.ts`
- Test: `test/core/store/db.test.ts`, `test/core/crypto/key.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Interfaces:**
- Consumes: `toBase64Url`, `fromBase64Url`, `toHex` (Task 4); `verify`, `signatureBase` (Task 10); `GENERATOR_B64URL`, `GENERATOR_FINGERPRINT` (Task 10). Tests take a database of their own from `new IDBFactory()` of `fake-indexeddb`.
- Produces:
  - `db.ts`: `export const DB_NAME = "inbox"`; `export const DB_VERSION = 1`; `export const STORES = ["key", "cache", "marks", "drafts", "outbox", "journal", "audit", "settings", "timing"] as const`; `export type StoreName = (typeof STORES)[number]`; `export function openDb(factory?: IDBFactory): Promise<IDBDatabase>` (the global `indexedDB` by default; it closes the connection on `versionchange`); `export function requested<T>(request: IDBRequest<T>): Promise<T>`; `export function committed(tx: IDBTransaction): Promise<void>` (rejects when the transaction aborts or errs); `export function wipeAll(db: IDBDatabase): Promise<void>` (every store emptied, `key` included, in one transaction); `export function commitPairing(db: IDBDatabase): Promise<string>` (one transaction over all nine stores: every store but `key` is emptied; in `key` the record `active` is replaced by the record `pending`, which is then deleted; it resolves with the device id. A pending record that is absent or has no device id rejects, with nothing changed).
  - `key.ts`: `export interface NewKey { privateKey: CryptoKey; point: string }` (`point`: the 65-byte uncompressed point in base64url, 87 characters); `export function generateKey(): Promise<NewKey>` (`crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign"])`, the point from `exportKey("raw", publicKey)`); `export function fingerprint(point: string): Promise<string>` (SHA-256 of the 65 bytes, 64 hex: C6.5's `sig_key_sha256`); `export interface ActiveKey { privateKey: CryptoKey; point: string; deviceId: string }`; `export interface PendingKey { privateKey: CryptoKey; point: string; deviceId: string | null; postedAt: number | null; code: string | null }` (`code`: the six digits hera's 202 matched); `export class KeyStore { constructor(db: IDBDatabase); active(): Promise<ActiveKey | null>; pending(): Promise<PendingKey | null>; stage(key: NewKey): Promise<void>; accepted(deviceId: string, postedAt: number, code: string): Promise<void>; dropPending(): Promise<void> }`. The records live in the store `key` under the keys `active` and `pending`, as `{ private_key, point, device_id, posted_at, code }`.

The pending record's `posted_at` and `code` go beyond 7.3's words for the `key` store ("the `CryptoKey`, its public point, the device id, pending or active"): they are the client's own numbers, and they are what lets a page that reloaded while John walked to hera show the same code again and lapse at the right time (Review Focus 3).

- [ ] **Step 1: Write the failing tests.**

```ts
it("the database is 7.3's: one name, version 1, nine stores", async () => {
  const db = await openDb(new IDBFactory());
  expect([db.name, db.version]).toEqual(["inbox", 1]);
  expect(Array.from(db.objectStoreNames).sort()).toEqual([...STORES].sort());
});
it("Node's structured clone carries a CryptoKey, as a browser's does", async () => {
  const { privateKey } = await generateKey();
  const clone = structuredClone(privateKey);                      // if this throws, stop: report it, the storage tests cannot run here
  expect([clone.type, clone.extractable]).toEqual(["private", false]);
});
it("a generated key cannot be exported, and signs what verify accepts", async () => {
  const key = await generateKey();
  expect(key.privateKey.extractable).toBe(false);
  expect(key.privateKey.usages).toEqual(["sign"]);
  expect(key.point).toMatch(/^[A-Za-z0-9_-]{87}$/);
  const point = fromBase64Url(key.point)!;
  expect([point.length, point[0]]).toEqual([65, 4]);
  for (const format of ["pkcs8", "jwk", "raw"] as const) await expect(crypto.subtle.exportKey(format, key.privateKey)).rejects.toThrow();
  const base = signatureBase("GET", "/v1/sync", "after=0", EMPTY_DIGEST, "x");
  const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key.privateKey, base));
  expect(raw.length).toBe(64);
  expect(await verify(base, "inbox=:" + toBase64(raw) + ":", point)).toBe(true);
  expect((await generateKey()).point).not.toBe(key.point);
});
it("the fingerprint is C6.5's sig_key_sha256", async () => {
  expect(await fingerprint(GENERATOR_B64URL)).toBe(GENERATOR_FINGERPRINT);
});
it("thePendingSlotNeverReadsAsActive", async () => {
  // keys.stage(k): active() === null; pending() is { point: k.point, deviceId: null, postedAt: null, code: null } with a key that signs.
  // keys.accepted("7c1e2b9a40d3", T0, "734394"): pending() has the three values; active() === null still.
  // stage(k2) replaces the pending record whole (deviceId null again). dropPending(): pending() === null.
});
it("commitPairing is one transaction: the pending key in, every other store emptied", async () => {
  // Before: `active` = key A (device aaaaaaaaaaaa); pending = key B accepted as bbbbbbbbbbbb; one record put into each of the other eight stores.
  // await commitPairing(db) === "bbbbbbbbbbbb". After: active() has B's point and device id and signs; pending() === null;
  // each of the other eight stores has count 0.
});
it("commitPairing refuses a key hera has not named, and changes nothing", async () => {
  // pending staged without accepted(): commitPairing rejects; active() is still A; the eight records are still there. No pending at all: the same.
});
it("wipeAll leaves nothing, the key included", async () => { /* all nine stores count 0 */ });
it("the key outlives the connection that wrote it", async () => {
  // one IDBFactory: openDb, stage and accept, commitPairing, db.close(); openDb again: active() signs, and verify accepts it for the same point.
});
```

- [ ] **Step 2: Run** `npm test -- test/core/store/db.test.ts test/core/crypto/key.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the two modules. `openDb`'s `upgradeneeded` makes the nine stores with `createObjectStore(name)` and nothing else. Every write goes through one `readwrite` transaction and resolves on its `complete`, never on a request's `success`.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `KeyRingTests.swift`, `KeyRingContractTests.swift`, `KeyRingStagingTests.swift`, `KeyAccessTests.swift`, `SigningKeyAloneTests.swift`: `part`, the note saying what carries over (a staged key that is not the pairing's until hera takes it, which this task's `thePendingSlotNeverReadsAsActive` and `commitPairing` tests hold, and Task 18's flow) and that the rest is the Secure Enclave's and the keychain's (5.5), to be closed test by test at the parity pass. `RosterGuardTests.swift`: `none` (no roster key, E3).

- [ ] **Step 6: Commit**: subject `web: the IndexedDB database of 7.3 and the non-extractable device key, pending and active`; paths `web/src/core/store/db.ts web/src/core/crypto/key.ts web/test/core/store/db.test.ts web/test/core/crypto/key.test.ts web/test/PORT-LEDGER.md`.

### Task 13: The cache and the settings (7.3)

**Files:**
- Create: `src/core/store/cache.ts`, `src/core/store/settings.ts`
- Test: `test/core/store/cache.test.ts`, `test/core/store/settings.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** of `Store/InboxStore.swift` what 7.3 keeps: the cursor, the unread stream's snapshots, the last sync's counts, health and roster. Of `Measure/Settings.swift` the settings.

**Interfaces:**
- Consumes: `openDb`, `requested`, `committed` (Task 12); `Item`, `withheldForm`, `decodeItem` (Task 7); `Counts`, `Health`, `Device` (Task 9); `fixture` (Task 7).
- Produces:
  - `cache.ts`:
    - `export const CACHE_MAX_AGE_MS = 7 * 86_400_000`.
    - `export function cachedForm(item: Item): Item | null`: what the cache keeps of a served item: `null` when `item.stream` is `null` (it is not in the unread stream); else a copy with `context` and `context_format` `null`, and, when `item.positron` is true, its `withheldForm` whatever the gateway sent.
    - `export interface CacheSnapshot { cursor: number; items: Item[]; counts: Counts | null; health: Health | null; roster: Device[] | null; syncedAt: number | null }`.
    - `export interface PageWrite { items: Item[]; next: number; counts: Counts; health: Health | null; roster: Device[]; syncedAt: number | null }` (`items` in the page's order, as served; `syncedAt` set only for the page that reached `head`).
    - `export class Cache { constructor(db: IDBDatabase); read(): Promise<CacheSnapshot>; cursor(): Promise<number>; applyPage(page: PageWrite, expectCursor: number): Promise<boolean>; applyEvent(seq: number, change: { item?: Item; device?: Device }): Promise<boolean>; advance(seq: number): Promise<void>; replaceAll(open: Item[], head: number, syncedAt: number): Promise<void>; pruneStale(now: number): Promise<boolean>; itemByTag(tag: string): Promise<Item | null> }`.
    - The store `cache` holds the keys `cursor`, `counts`, `health`, `roster`, `synced_at`, and one key `item:<id>` for each snapshot. `cursor()` is `0` when none is kept.
    - `applyPage`: one transaction. When the kept cursor is not `expectCursor` it writes nothing and resolves `false`. Else each item's `cachedForm` is put, or its key deleted when the form is `null`; counts, roster and cursor are written; `health` is written when it is not `null` and left as it was otherwise; `synced_at` is written when given. Resolves `true`.
    - `applyEvent`: one transaction. When `seq` is not above the kept cursor it writes nothing and resolves `false`. Else the item is put or deleted as above, or the device replaces the roster entry of its `device_id` (or joins the roster), and the cursor becomes `seq`. Resolves `true`.
    - `advance`: the cursor becomes `seq` when that is above it.
    - `replaceAll`: one transaction: every `item:` key deleted, the open items' cached forms put, the cursor `head`, `synced_at` set; counts, health and roster left for the sync that follows.
    - `pruneStale(now)`: when `synced_at` is absent or more than `CACHE_MAX_AGE_MS` before `now`, one transaction deletes every key of the store, so that the cursor reads `0` and the next sync builds the cache again, and resolves `true`; else `false`. This is 7.3's "an entry that no sync has confirmed for 7 days is deleted at the next open", read as: a sync that reaches `head` confirms the whole cache.
  - `settings.ts`: `export interface Settings { hold_seconds: number; full_swipe: "on" | "off" | "automatic"; double_hold: boolean; full_swipe_tripped_at: string | null; full_swipe_trip_corrected: number | null; full_swipe_trip_answers: number | null }`; `export const DEFAULT_SETTINGS: Settings` (3, `automatic`, `false`, three `null`s); `export function readSettings(stored: unknown): Settings` (a field missing takes its default; a field kept with a value it cannot read throws); `export class SettingsStore { constructor(db: IDBDatabase); read(): Promise<Settings>; write(settings: Settings): Promise<void> }`, the one record under the key `settings` of the store `settings`. `double_hold` is E17's switch.

- [ ] **Step 1: Write the failing tests.** With `item(name, overrides?)` a decoded sample, `positronWithText` the sample `c17-positron` given `withheld: false`, `asker.title`, `ask`, `context` and `options` from the sample `positron-text`, and `page(items, next, more?)` a `PageWrite` with the counts `{unread: 2, blocking: 1, rest: 1, badge: 1, check: 0, unreachable: {}}`:

```ts
it("the cache keeps a snapshot, never a context, and never a Positron item's words", async () => {
  const poll = item("c17-poll", { context: "ALL THE CONTEXT", context_format: "markdown" });
  expect(cachedForm(poll)).toEqual({ ...poll, context: null, context_format: null });
  expect(cachedForm(item("answered"))).toBeNull();                              // out of the stream: stream is null
  const kept = cachedForm(positronWithText)!;
  expect([kept.withheld, kept.ask, kept.options, kept.asker.title, kept.context]).toEqual([true, null, null, null, null]);
  expect(kept.display_digest).toBe(positronWithText.display_digest);
});
it("anEventAndItsCursorAreOneTransaction", async () => {
  await cache.applyPage(page([item("c17-poll")], 1043), 0);
  const unstorable = { ...item("prose-yesno"), notified: (() => 1) as unknown as JsonValue };   // a value IndexedDB cannot clone
  await expect(cache.applyEvent(1044, { item: unstorable })).rejects.toThrow();
  expect(await cache.cursor()).toBe(1043);                                      // the cursor did not move without its item
  expect((await cache.read()).items.map((i) => i.id)).toEqual(["qna:2b3b5c56de32"]);
  expect(await cache.applyEvent(1044, { item: item("prose-yesno") })).toBe(true);
  expect(await cache.cursor()).toBe(1044);
});
it("aPageIsOneTransaction", async () => {
  const unstorable = { ...item("prose-yesno"), notified: (() => 1) as unknown as JsonValue };
  await expect(cache.applyPage(page([item("c17-poll"), unstorable], 1044), 0)).rejects.toThrow();
  expect(await cache.read()).toEqual({ cursor: 0, items: [], counts: null, health: null, roster: null, syncedAt: null });
});
it("a page overtaken on its way writes nothing", async () => {
  await cache.applyPage(page([item("c17-poll")], 1043), 0);
  expect(await cache.applyPage(page([item("prose-yesno")], 1050), 0)).toBe(false);     // the cursor is 1043 now, not the 0 the page was asked from
  expect([await cache.cursor(), (await cache.read()).items.length]).toEqual([1043, 1]);
});
it("an event the cursor has passed is left alone", async () => {
  await cache.applyPage(page([item("c17-poll")], 1043), 0);
  expect(await cache.applyEvent(1043, { item: item("c17-poll", { ask: "older" }) })).toBe(false);
  expect((await cache.read()).items[0]!.ask).toBe(item("c17-poll").ask);
});
it("an item that leaves the stream leaves the cache", async () => {
  await cache.applyPage(page([item("c17-poll")], 1043), 0);
  await cache.applyEvent(1044, { item: item("c17-poll", { stream: null, state: "answered" }) });
  expect((await cache.read()).items).toEqual([]);
});
it("seven days without a sync empty the cache and its cursor", async () => {
  await cache.applyPage({ ...page([item("c17-poll")], 1043), syncedAt: T0 }, 0);
  expect(await cache.pruneStale(T0 + CACHE_MAX_AGE_MS)).toBe(false);
  expect(await cache.pruneStale(T0 + CACHE_MAX_AGE_MS + 1)).toBe(true);
  expect(await cache.read()).toEqual({ cursor: 0, items: [], counts: null, health: null, roster: null, syncedAt: null });
});
it("noStoreHoldsPositronTextOrAContext", async () => {
  // applyPage with positronWithText and with c17-poll carrying a context; applyEvent with positronWithText again at a later seq;
  // replaceAll with both. After each: JSON.stringify of every record of every one of the nine stores holds none of the sample
  // positron-text's title, ask, context or option labels, and not the string "ALL THE CONTEXT".
});
```

Further tests, each from the Produces block's own sentence: `aRosterEventReplacesItsDeviceOrJoins`; `healthIsKeptWhenAPageBringsNone`; `replaceAllKeepsOnlyTheOpenItemsOfTheStream` (an open item whose `stream` is `null` is not kept); `itemByTagFindsACachedItemAndNoOther`; `advanceNeverMovesTheCursorBack`; `whatTheCacheGivesBackIsWhatWasServed` (a sample with non-ASCII text read back with the same code units: translate `InboxStoreContractTests.textComesBackAsItWent`). Translate also `InboxStoreContractTests.aPageKeepsWhatItDoesNotCarry`, `metaValues` (for the five keys of this store) and `everyWriteKeepsAPositronItemWithheld`.

`settings.test.ts`: translate, from `MeasureContractTests.swift`, `theSettingsStartAtThreeSecondsAndAutomatic`, `settingsKeptWithoutSomeOfTheirKeysReadWithTheirDefaults` and `theSettingsAreKeptInTheStoresSettingsKey`; and `doubleTheHoldIsOffUntilSet` (`DEFAULT_SETTINGS.double_hold` is `false`; `readSettings({ double_hold: true }).double_hold` is `true`; `readSettings({ hold_seconds: "3" })` and `readSettings({ full_swipe: "sometimes" })` throw).

- [ ] **Step 2: Run** `npm test -- test/core/store`. Expected: the two new files FAIL.

- [ ] **Step 3: Implement** the two modules to the Produces block.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `InboxStoreTests.swift` and `InboxStoreContractTests.swift`: `part`. Taken here: the four tests named above and `positronTextIsNeverStored`, `noFileHoldsPositronText` (as `noStoreHoldsPositronTextOrAContext`), `aPageIsOneTransaction`, `wipeLeavesNothing` and `aWipeEmptiesEveryTable` (Task 12's `wipeAll`). Without a counterpart, by name: the SQLite schema, file protection, backups, broken stores and reopening from disk (`theSchemaIsV1`, `rowsKeepMillisecondsAndWireCodingJSON`, `theDatabaseFilesAreCompletelyProtected`, `theStoreIsExcludedFromBackups`, `brokenStoresGoAfterSevenDaysOrAtOnce`, `aRefusedProtectionOpensNothing`, `reopensFromDiskAndProtectsFirst`, `aWipeLeavesNoneOfItsRowsOnDisk`); the history, contexts, messages and holds the web cache does not keep (7.3), each named. Owed by later plans, each named with its store: marks, drafts, alarms, the journal, timing, retention of what those plans keep. `MeasureContractTests.swift` and `MeasureTests.swift`: `part`, the three settings tests taken, the timing log and the full-swipe rule owed by the plan that builds them.

- [ ] **Step 6: Commit**: subject `web: the cache of the unread stream and the settings, each write one transaction`; paths `web/src/core/store/cache.ts web/src/core/store/settings.ts web/test/core/store web/test/PORT-LEDGER.md`.

### Task 14: The calls and the signed client (C3.1, C0.6)

**Files:**
- Create: `src/core/net/endpoints.ts`, `src/core/net/client.ts`
- Create: `test/support/clock.ts`, `test/support/scriptedFetch.ts`
- Test: `test/core/net/client.test.ts`, `test/support/support.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Net/Endpoint.swift`, `Net/Endpoints.swift` (the calls this plan makes), `Net/GatewayClient.swift` less the listeners.

**Interfaces:**
- Consumes: `encodeQuery`, `QueryItem`, `sign`, `newNonce`, `verify`, `signatureBase` (Task 10); `canonicalBytes` (Task 6); `parseJson`, `JsonValue`, `DecodeError` (Task 4); `Refusal`, `decodeRefusal`, `unreadableRefusal`, `decodeSyncResponse`, `SyncResponse`, `decodeOpenItems`, `OpenItemsResponse`, `decodePairAccepted`, `PairAccepted` (Task 9); `scalarOneKey`, `GENERATOR_HEX`, `GENERATOR_B64URL`, `T0` (Task 10).
- Produces:
  - `endpoints.ts`:
    - `export type SignWith = "sig" | "pairing"`.
    - `export interface Endpoint<R> { method: "GET" | "POST" | "PUT" | "DELETE"; path: string; query: readonly QueryItem[]; body: JsonValue | null; signWith: SignWith; journal: { id: string; kind: "answer" | "message" } | null; decode: (body: JsonValue | null) => R }` (`decode` is given `null` for an empty 2xx body).
    - `export const PAGE_LIMIT = 500`.
    - `export function sync(q: { after: number; auditAfter: number; build: string; limit?: number }): Endpoint<SyncResponse>`: `GET /v1/sync` with the query `after`, `limit` (500 unless given), `audit_after`, `build`, in that order, and no `profile_expires`.
    - `export function stream(after: number): Endpoint<null>`: `GET /v1/stream?after=`.
    - `export function openItems(): Endpoint<OpenItemsResponse>`: `GET /v1/items?state=open`.
    - `export function pair(body: { code: string; sigKey: string; origin: string; bundle: string }): Endpoint<PairAccepted>`: `POST /v1/pair`, signed `pairing`, with the body below.
  - `client.ts`:
    - `export interface Identity { deviceId: string | null; privateKey: CryptoKey; point: string }`.
    - `export type GatewayErrorKind = "refused" | "transport" | "decoding" | "notPaired" | "aborted" | "target"`.
    - `export class GatewayError extends Error { readonly kind: GatewayErrorKind; readonly status: number | null; readonly refusal: Refusal | null }`. `refused`: hera answered outside 2xx, and `refusal` is its body, or `unreadableRefusal(status)`. `transport`: no answer, or none within the time; the request may or may not have reached hera. `decoding`: a 2xx that cannot be read; the message is the response's name and the `DecodeError`'s message, never a value. `notPaired`: the call signs under a device id and there is none, or the client has ended. `aborted`: the caller's signal. `target`: the URL parser would send another target than the one signed; nothing was sent.
    - `export const CALL_TIMEOUT_MS = 15_000`.
    - `export interface ClientDeps { fetch: typeof fetch; origin: string; identity: () => Promise<Identity | null>; now: () => number; nonce?: () => string; setTimeout: (fn: () => void, ms: number) => unknown; clearTimeout: (id: unknown) => void; journal?: { record(id: string, kind: "answer" | "message", at: number): Promise<void> } | null }`.
    - `export class GatewayClient { constructor(deps: ClientDeps); call<R>(endpoint: Endpoint<R>, signal?: AbortSignal): Promise<R>; open(endpoint: Endpoint<null>, signal: AbortSignal): Promise<ReadableStream<Uint8Array>>; end(): void }`.
  - `test/support/clock.ts`: `export class TestClock { constructor(start?: number); readonly now: () => number; readonly setTimeout: (fn: () => void, ms: number) => unknown; readonly clearTimeout: (id: unknown) => void; readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>; advance(ms: number): Promise<void>; readonly pending: number }` (`start` is `T0` by default; `advance` moves the time in steps to each due timer, runs it, and after each lets real promises and `fake-indexeddb`'s own tasks settle; `sleep` rejects with an `AbortError` when its signal aborts); `export function settle(): Promise<void>` (waits until pending promises and `fake-indexeddb`'s tasks have run).
  - `test/support/scriptedFetch.ts`: `export interface SentRequest { method: string; url: string; path: string; query: string; headers: Record<string, string>; body: Uint8Array; init: RequestInit }` (header names lowercased; `query` without its `?`); `export class StreamScript { push(text: string): void; pushBytes(bytes: Uint8Array): void; end(): void; fail(): void; readonly cancelled: boolean }`; `export type Answer = { status: number; json?: unknown; text?: string } | { status: number; stream: StreamScript } | { fail: true } | { hang: true }` (`hang` answers nothing until the request's signal aborts, then rejects as `fetch` does); `export class ScriptedFetch { readonly requests: SentRequest[]; on(method: string, path: string, answer: Answer | ((request: SentRequest) => Answer | Promise<Answer>)): void; readonly fetch: typeof fetch }` (the newest rule for a method and path answers; a request no rule takes throws, so that no test reaches the network).

**The pairing body** (5.2, 5.6 row 8; G5), every key present (C0.2):

```json
{"code": "<the 22 characters>", "name": null, "platform": "web", "model": null, "os": null,
 "key_storage": "webcrypto", "roster_guard": "none", "sig_key": "<87 characters>", "roster_key": null,
 "build": {"commit": "<the bundle id, 64 hex>", "profile_expires_at": null}, "rekey": null, "origin": "<location.origin>"}
```

This is the web body as the gateway stream's plan fixes it: `platform` `web`, `key_storage` `webcrypto`, `roster_guard` `none`, `name` and `roster_key` `null`, `origin` the page's `location.origin`, and `build` `{"commit": <the bundle id>, "profile_expires_at": null}` (that plan also takes a `null` build, which this client never sends). `model`, `os` and `rekey` are `null`, by the coordinator's ruling: the design names no value for a browser, and nothing reads them. The sync reports `build=<the bundle id>` with no `profile_expires`. C6.2 as the gateway stream writes it is the authority: if it lists other keys for a `web` body by the time this task runs, the contracts' list is built and the difference is the first line of the task's result.

**How a call goes** (the client's whole rule):
1. A client that has ended throws `notPaired`.
2. The identity is read. `sig` needs a device id: without one, `notPaired`, before anything is signed. The key id is `<device>.sig`, or `pair:<point>` for `pairing`.
3. The journal, when the endpoint names an id and the client has one, records it before anything is signed; a journal or an identity that throws sends nothing, and its error is thrown as it stands.
4. The target is `path`, and `?` and `encodeQuery(query)` when the query is not empty. The client parses `origin + target` with `new URL` and throws `target`, having sent nothing, unless the result's `origin` is `deps.origin`, its `pathname` is `path`, its `search` is `?` and the query (or empty) and its `hash` is empty.
5. The body is `canonicalBytes(body)`, or no bytes. The request is signed with `created = Math.floor(now() / 1000)` and a new nonce, and sent by `fetch(origin + target, { method, headers, body, signal, cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" })`, the three headers and, beside a body, `Content-Type: application/json`.
6. `call` gives up after `CALL_TIMEOUT_MS` by aborting, as `transport`; the caller's signal aborts as `aborted`; any other failure of `fetch`, or of reading the body, is `transport`. `open` has no time limit of its own.
7. A status outside 2xx is `refused`. A 2xx is read as text, parsed by `parseJson` (an empty body is `null`) and given to `decode`; a failure of either is `decoding`. `open` returns the body's stream for a 2xx and reads the refusal otherwise.
8. A client that ended while a call was on its way throws `notPaired` for it, whatever came back.

- [ ] **Step 1: Write the failing tests.** `support.test.ts` holds the helpers' own: `theScriptedFetchFollowsItsScript` (translated from `GatewayClientContractTests.theScriptedTransportFollowsItsScript`: a rule answers, the newest rule wins, an unscripted request throws, `hang` rejects on abort, a `StreamScript` delivers its pushes in order and reports `cancelled`), and `theClockRunsTimersInOrderAndSleepObeysItsSignal`. In `client.test.ts`, with `f` a `ScriptedFetch`, `clock` a `TestClock`, and `client` over them at `http://127.0.0.1:7444` with the identity `{ deviceId: "7c1e2b9a40d3", privateKey: await scalarOneKey(), point: GENERATOR_B64URL }`:

```ts
it("theTargetSentIsTheTargetSignedForEveryByte", async () => {
  const words = "fix: 50% of \"tests\" & more + caf\u00e9 \u{1F642} #1 <a> 'q' ~x,y";
  const history: Endpoint<null> = { method: "GET", path: "/v1/history", body: null, signWith: "sig", journal: null, decode: () => null,
    query: [["q", words], ["since", "2026-10-08T22:20:05.123Z"], ["limit", "50"]] };
  f.on("GET", "/v1/history", { status: 200, json: {} });
  await client.call(history);
  const sent = f.requests[0]!, url = new URL(sent.url);
  expect(url.pathname).toBe("/v1/history");
  expect(url.search).toBe("?q=fix:%2050%25%20of%20%22tests%22%20%26%20more%20%2B%20caf%C3%A9%20%F0%9F%99%82%20%231%20%3Ca%3E%20%27q%27%20~x,y&since=2026-10-08T22:20:05.123Z&limit=50");
  const base = signatureBase("GET", url.pathname, url.search.slice(1), sent.headers["content-digest"]!, sent.headers["signature-input"]!.slice("inbox=".length));
  expect(await verify(base, sent.headers["signature"]!, fromHex(GENERATOR_HEX)!)).toBe(true);     // what the gateway will rebuild from the raw target
  // and for each byte b of 0x00 to 0x7F as a query value on its own: one call, the same three checks.
});
it("aTargetTheBrowserWouldRewriteIsNeverSent", async () => {
  for (const path of ["/v1/items/../x", "/v1/items/a b", "/v1/items/%2e%2e/x", "/v1/x#y", "/v1/x?y", "//evil/x", "/v1/items/a\\b", "v1/sync"]) {
    const bad: Endpoint<null> = { method: "GET", path, query: [], body: null, signWith: "sig", journal: null, decode: () => null };
    await expect(client.call(bad), path).rejects.toMatchObject({ kind: "target" });
  }
  expect(f.requests).toEqual([]);
});
it("everyIdOfC05GoesIntoAPathAsItStands", async () => {
  for (const id of ["qna:2b3b5c56de32", "chat:48d63b54-1793914207", "stq:nix-steward:nix-4", "page:" + "a".repeat(32),
                    "ask:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "menu:48d63b54-1793914207", "pipe:host-clio:3"]) {
    f.on("GET", "/v1/items/" + id, { status: 200, json: {} });
    await client.call({ method: "GET", path: "/v1/items/" + id, query: [], body: null, signWith: "sig", journal: null, decode: () => null });
    expect(f.requests.at(-1)!.path).toBe("/v1/items/" + id);
  }
});
it("vectorS1GoesOutAsSigned", async () => {
  // a client whose now() is 1794090005999 and whose nonce() is "NmkxjQ3gLBio8-S9irAVuQ"; an endpoint POST S1.path with S1's body as an object.
  // The request's body is S1's 250 bytes; content-digest is S1.digest; signature-input is "inbox=" + S1.params (created 1794090005: seconds, rounded down);
  // content-type is application/json; the signature verifies over S1's base for the generator.
});
it("theSyncAndThePairingAreC24sAndC62s", async () => {
  expect(encodeQuery(sync({ after: 0, auditAfter: 0, build: "a".repeat(64) }).query)).toBe("after=0&limit=500&audit_after=0&build=" + "a".repeat(64));
  expect(encodeQuery(stream(1042).query)).toBe("after=1042");
  expect(encodeQuery(openItems().query)).toBe("state=open");
  const p = pair({ code: "day6-mTEWr8OgGabwfPAjg", sigKey: GENERATOR_B64URL, origin: "http://127.0.0.1:7444", bundle: "a".repeat(64) });
  expect([p.method, p.path, p.signWith]).toEqual(["POST", "/v1/pair", "pairing"]);
  expect(new TextDecoder().decode(canonicalBytes(p.body))).toBe('{"build":{"commit":"' + "a".repeat(64) + '","profile_expires_at":null},"code":"day6-mTEWr8OgGabwfPAjg","key_storage":"webcrypto","model":null,"name":null,"origin":"http://127.0.0.1:7444","os":null,"platform":"web","rekey":null,"roster_guard":"none","roster_key":null,"sig_key":"' + GENERATOR_B64URL + '"}');
});
it("aPairingSignsUnderItsOwnPointAndNeedsNoDeviceId", async () => {
  // identity { deviceId: null, ... }: pair(...) goes out with keyid="pair:BGsX...UfU" (92 characters) and verifies; sync(...) throws notPaired and sends nothing.
});
it("everyTransmissionHasANewNonceAndCreated", async () => {
  // the same endpoint called twice, the clock advanced 1,000 ms between: two different nonces of 22 characters, created 1794090005 then 1794090006.
});
it("theRequestCarriesNoCredentialAndFollowsNoRedirect", async () => {
  // sent.init: cache "no-store", credentials "omit", redirect "error", referrerPolicy "no-referrer"; a GET has no body and no content-type.
});
it("fifteenSecondsWithoutAnAnswerIsATransportFailure", async () => {
  f.on("GET", "/v1/sync", { hang: true });
  const call = client.call(sync({ after: 0, auditAfter: 0, build: "a".repeat(64) })).catch((e) => e);
  await clock.advance(14_999); expect(clock.pending).toBe(1);
  await clock.advance(1);
  expect(await call).toMatchObject({ kind: "transport" });
});
```

Translate also, from `GatewayClientTests.swift` and `GatewayClientContractTests.swift`: `refusalsDecode`, `refusalsShowHerasLineOrTheDevicesOwn` (a 502 with an HTML body reads `Not sent: hera refused (502)`), `answersAreReadAsTheirResponse` (a 204 gives `decode(null)`; a 200 that is not the response is `decoding`, whose message holds no value), `aReadSendsNoBodyAndNoContentType`, `eachCallSignsWithItsKey` (the `sig` and `pairing` rows), `theJournalComesBeforeTheFirstSignature`, `aJournalOrIdentityThatFailsSendsNothing`, `aCallOfAPairingThatHasEndedIsRefusedAndItsReplyDropped`, `aFailureThatComesBackOnceThePairingEndedIsDroppedToo`, `theStreamIsSignedAndKeepsItsEmptyLines` (as `theStreamIsSignedAndItsBodyIsHandedOver`: `open` returns the body whose chunks are the script's pushes; a 403 from `open` is `refused` with hera's line), and `everyCallOfC31` for the four calls of this task.

- [ ] **Step 2: Run** `npm test -- test/core/net/client.test.ts test/support/support.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the two support files, then `endpoints.ts` and `client.ts` to "How a call goes".

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `GatewayClientTests.swift` and `GatewayClientContractTests.swift`: `part`. Without a counterpart, each by name: every test of the two listeners, their order, the 3 s LAN wait, the relearning reads, the network change and `URLError`'s mapping (one origin: 5.5), and `aPairingsTokenRunsKeyWorkOnlyWhileItIsOpen` (no key is made by the client). Owed: `everyCallOfC31` for the calls of later plans. `PairingTests.pairBody`: taken here, in the web body's form. `PinnedTransportTests.swift`: `none` (no pin: 5.5).

- [ ] **Step 6: Commit**: subject `web: the signed client: one fetch for each call, the target proved before it is sent, refusals as C0.6`; paths `web/src/core/net/endpoints.ts web/src/core/net/client.ts web/test/support web/test/core/net/client.test.ts web/test/PORT-LEDGER.md`.

### Task 15: The event-stream parser, its frames and the reconnection delays (C2.4)

**Files:**
- Create: `src/core/net/sse.ts`, `src/core/net/reconnect.ts`
- Test: `test/core/net/sse.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Net/SSE.swift`, `Net/ReconnectPolicy.swift`.

**Interfaces:**
- Consumes: `parseJson`, `DecodeError` (Task 4); `decodeEvent`, `WireEvent`, `decodeCounts`, `Counts`, `decodeHealth`, `Health`, `decodeFleetFrame`, `FleetFrame` (Task 9); `KNOWN`, `isKnown` (Task 4); `fixture` (Task 7).
- Produces:
  - `sse.ts`: `export interface SseMessage { id: string | null; event: string | null; data: string }`; `export type SseOutput = { kind: "message"; message: SseMessage } | { kind: "comment"; text: string }`; `export class SseParser { feed(line: string): SseOutput | null }` (one line without its ending, as `SSE.swift` reads it); `export class SseLines { push(chunk: Uint8Array): string[] }` (the complete lines the bytes so far hold, without their endings: a line ends at LF, at CR, or at CR and LF as one; the bytes are decoded as UTF-8 across chunks, and one leading byte-order mark is dropped); `export type StreamFrame = { kind: "event"; event: WireEvent } | { kind: "counts"; counts: Counts } | { kind: "health"; health: Health } | { kind: "fleet"; frame: FleetFrame } | { kind: "other"; name: string }`; `export function decodeFrame(message: SseMessage): StreamFrame` (throws `DecodeError`; a name that is a known event type reads the data as an event, whose own `type` decides its payload; `counts`, `health` and `fleet` read theirs; any other name, and none, is `other` and its data is not read).
  - `reconnect.ts`: `export class ReconnectPolicy { delayMs(streamLivedMs: number | null): number }`: 1,000, 2,000, 4,000, 8,000, 16,000, then 30,000 for ever; a stream that lived 60,000 ms or more starts them again from the first.

- [ ] **Step 1: Write the failing tests.** Translate, from `LiveTests.swift`: `parsesTheC24Stream`, `joinsDataLines`, `reconnectDelays`; from `LiveContractTests.swift`: `eachMessageHasItsOwnIdAndName`, `aBlankLineWithoutDataDispatchesNothingAndForgetsTheFields`, `theLastIdAndNameWin`, `onlyOneSpaceAfterTheColonIsDropped`, `aLineWithoutAColonIsAFieldWithAnEmptyValue`, `aValueKeepsTheColonsAfterTheFirst`, `otherFieldsAreIgnoredAndNamesAreCaseSensitive`, `commentsKeepWhatFollowsTheColonAndLeaveTheMessageOpen`, `theParserReadsScalarsAndKeepsThem`, `everyListedLogEventIsAnEventWhoseOwnTypeDecidesItsPayload`, `countsAndHealthReadTheirOwn`, `anyOtherNameIsOtherAndItsDataIsNotRead`, `aFrameThatCannotBeReadThrowsWithoutItsValue`, `aFrameThatCannotBeReadFailsAlone`, `sixtySecondsExactlyResetTheDelaysAndJustUnderDoesNot`, `withNoStreamAtAllTheDelaysClimbAndStayAt30`, `afterAResetTheDelaysClimbAgainFromTheFirst`; and from `FleetAppContractTests.swift` the two `decodeFrame` assertions on a `fleet` frame. And, as given, with `bytes = (s: string) => new TextEncoder().encode(s)`:

```ts
it("lines come whole whatever the chunks", () => {
  const lines = new SseLines();
  expect(lines.push(bytes("id: 10"))).toEqual([]);
  expect(lines.push(bytes("43\nevent: it"))).toEqual(["id: 1043"]);
  expect(lines.push(bytes("em\n\n: keepalive\n"))).toEqual(["event: item", "", ": keepalive"]);
});
it("a character split between two chunks is one character", () => {
  const whole = bytes("data: caf\u00e9 \u{1F642}\n"), lines = new SseLines(), out: string[] = [];
  for (const b of whole) out.push(...lines.push(Uint8Array.of(b)));              // one byte at a time
  expect(out).toEqual(["data: caf\u00e9 \u{1F642}"]);
});
it("CR, LF and CRLF each end one line, and a CRLF split between chunks ends one", () => {
  const lines = new SseLines();
  expect(lines.push(bytes("a\rb\nc\r\nd\r"))).toEqual(["a", "b", "c"]);       // the last CR waits: an LF may follow
  expect(lines.push(bytes("\ne\n"))).toEqual(["d", "e"]);
  expect(new SseLines().push(bytes("x\r\ry\n"))).toEqual(["x", "", "y"]);
});
it("U+2028 and U+0085 inside a line are not line ends, and a leading byte-order mark is dropped", () => {
  expect(new SseLines().push(bytes("\ufeffdata: a\u2028b\u0085c\n"))).toEqual(["data: a\u2028b\u0085c"]);
});
it("the bytes of C2.4's example read as its frames", () => {
  // The example of C2.4 as one byte string, fed in chunks of 7 bytes through SseLines and SseParser: an item message with id "1043",
  // a counts message with no id, a fleet message with no id and the comment " keepalive 2026-11-07T22:10:17.000Z", in that order;
  // decodeFrame gives counts.unread 45 and fleet_rev 13.
});
```

- [ ] **Step 2: Run** `npm test -- test/core/net/sse.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the two modules. `SseLines` decodes with one `TextDecoder("utf-8")` in streaming mode and keeps the text after the last line end; a CR at the end of what it holds is not a line end until the next chunk shows whether an LF follows.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `LiveTests.swift` and `LiveContractTests.swift`: `part`, the parser, the frames and the delays taken; the four presence tests and `presenceThrottle` owed by the plan that builds `net/presence.ts`; `theFakeGatewaysStreamReadsAsItsFrames` without a counterpart (the development gateway stands where `FakeGateway` stood: 7.2).

- [ ] **Step 6: Commit**: subject `web: the event-stream parser from bytes to frames, and the reconnection delays`; paths `web/src/core/net/sse.ts web/src/core/net/reconnect.ts web/test/core/net/sse.test.ts web/test/PORT-LEDGER.md`.

### Task 16: The stream read by a signed fetch, with its watchdog (7.4)

**Files:**
- Create: `src/core/net/stream.ts`
- Test: `test/core/net/stream.test.ts`

**Interfaces:**
- Consumes: `GatewayClient`, `GatewayError` (Task 14); `stream` (Task 14); `SseLines`, `SseParser`, `SseOutput` (Task 15); `TestClock`, `ScriptedFetch`, `StreamScript` (Task 14).
- Produces:
  - `export const STREAM_IDLE_MS = 45_000`.
  - `export type StreamEnd = { opened: false; error: GatewayError } | { opened: true; reason: "ended" | "failed" | "idle" | "aborted" | "handler"; livedMs: number; error: unknown }` (`error` is what the handler threw for `handler`, else `null`).
  - `export interface StreamDeps { client: Pick<GatewayClient, "open">; now: () => number; setTimeout: (fn: () => void, ms: number) => unknown; clearTimeout: (id: unknown) => void }`.
  - `export function followStream(deps: StreamDeps, after: number, onOpen: () => void, onOutput: (output: SseOutput) => Promise<void>, signal: AbortSignal): Promise<StreamEnd>`. It opens `stream(after)`; a refusal or a failure to open resolves `opened: false`, and so does a request that has brought no answer in 45 s, which it aborts and reports as a `transport` error (the 45 s run from the request, so that a connection that never answers cannot hold the engine in `connecting`). Once open it calls `onOpen`, then reads the body chunk by chunk: every chunk, whatever it holds, starts the 45 s again; each line goes through the parser, and each output is handed to `onOutput` and awaited before the next. It ends, always resolving and never rejecting: `ended` when the body ends; `failed` when a read fails; `idle` when 45 s pass with no byte, after it has aborted the request; `aborted` when `signal` aborts, the request aborted with it; `handler` when `onOutput` rejects, after it has aborted the request. `livedMs` is the time from the opening to the end. No timer is left behind.

- [ ] **Step 1: Write the failing tests.** With `s` a `StreamScript` answering `GET /v1/stream` with status 200, `outputs` the list `onOutput` collects, and `end` the promise `followStream` returned:

```ts
it("fortyFiveSecondsWithoutAByteEndTheStream", async () => {
  s.push(": keepalive 1\n\n");
  await clock.advance(44_999);
  expect(s.cancelled).toBe(false);
  await clock.advance(1);
  expect(await end).toMatchObject({ opened: true, reason: "idle", livedMs: 45_000 });
  expect(s.cancelled).toBe(true);                                 // the request was aborted, not left open
  expect(clock.pending).toBe(0);
});
it("anyByteStartsTheFortyFiveSecondsAgain", async () => {
  for (let i = 0; i < 4; i++) { await clock.advance(30_000); s.push(": keepalive\n\n"); await settle(); }
  expect(s.cancelled).toBe(false);                                // two minutes open, never 45 s silent
  await clock.advance(20_000); s.push("id: 1");                   // half a line is still a byte
  await clock.advance(44_999);
  expect(s.cancelled).toBe(false);
  await clock.advance(1);
  expect(await end).toMatchObject({ reason: "idle", livedMs: 185_000 });
});
it("frames are handed over one at a time, in order, each awaited", async () => {
  // onOutput blocks on a promise the test holds: after two frames pushed in one chunk, outputs holds one; released, the second follows.
});
it("the caller's abort ends it and aborts the request", async () => { /* controller.abort(): reason "aborted"; s.cancelled; clock.pending 0 */ });
it("a handler that fails ends the stream with the request aborted", async () => {
  // onOutput rejects with an Error on the second message: reason "handler", error that Error, s.cancelled true; a third message pushed after is never handed over.
});
it("the body's end and a failed read are told apart", async () => { /* s.end(): "ended"; s.fail(): "failed" */ });
it("a stream that does not open says why", async () => {
  // 410 with C0.6's resync body: { opened: false }, error.kind "refused", error.refusal.error.code "resync"; onOpen was never called.
  // { fail: true }: error.kind "transport". The signal aborted before the answer: error.kind "aborted".
});
it("the stream is asked from the cursor, signed", async () => { /* the one request: GET /v1/stream?after=1042 with the three headers */ });
it("aStreamThatNeverOpensIsGivenUpAfterFortyFiveSeconds", async () => {
  // GET /v1/stream answers { hang: true }: at 44,999 ms nothing; at 45,000 the request is aborted and the end is
  // { opened: false } with error.kind "transport"; onOpen was never called; clock.pending is 0.
});
```

- [ ] **Step 2: Run** `npm test -- test/core/net/stream.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `followStream`.** It makes its own `AbortController`, aborts it when `signal` aborts, hands its signal to `client.open`, and reads with `getReader()`.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Commit**: subject `web: the stream by a signed fetch: frames in order, the 45 s watchdog, abort`; paths `web/src/core/net/stream.ts web/test/core/net/stream.test.ts`.

### Task 17: The sync engine: 7.4's state machine

**Files:**
- Create: `src/core/net/sync.ts`, `test/support/pages.ts`
- Test: `test/core/net/sync.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Net/SyncEngine.swift` less the audit, the journal, the roster watch and the badge, which are the next plans'.

**Interfaces:**
- Consumes: `Cell` (Task 1); `GatewayClient`, `GatewayError`, `sync`, `openItems` (Task 14); `followStream`, `StreamEnd` (Task 16); `decodeFrame`, `SseOutput` (Task 15); `ReconnectPolicy` (Task 15); `Cache`, `PageWrite` (Task 13); `servedDigestDiffers` (Task 8); the wire types of Tasks 7 and 9; `TestClock`, `settle`, `ScriptedFetch`, `StreamScript` (Task 14); `fixture` (Task 7).
- Produces:
  - `export type SyncState = { name: "hidden" } | { name: "syncing" } | { name: "resyncing" } | { name: "connecting" } | { name: "live" } | { name: "backoff"; untilMs: number } | { name: "unpaired" }`.
  - `export interface Connection { lastHeardMs: number | null; lastSyncedMs: number | null; refusalLine: string | null; clockOff: boolean }`.
  - `export interface SyncChange { items: string[]; messages: ChatMessage[]; holds: Hold[]; counts: Counts | null; health: Health | null; roster: Device[] | null; fleet: FleetFrame | null; audit: AuditPage | null; serverTime: string | null; resynced: boolean; revoked: boolean }`.
  - `export interface SyncDeps { client: Pick<GatewayClient, "call" | "open">; cache: Cache; build: string; lastSyncedMs: number | null; now: () => number; sleep: (ms: number, signal: AbortSignal) => Promise<void>; setTimeout: (fn: () => void, ms: number) => unknown; clearTimeout: (id: unknown) => void; onChange: (change: SyncChange) => void; onRevoked: () => Promise<void>; auditAfter?: () => Promise<number>; checkDigests?: () => boolean; onDigestMismatch?: (itemId: string) => void }`.
  - `export class SyncEngine { constructor(deps: SyncDeps); readonly state: Cell<SyncState>; readonly connection: Cell<Connection>; readonly unreadable: Cell<number>; setVisible(visible: boolean): void; online(): void; stop(): void }`.
  - `test/support/pages.ts`: `syncPage(p: { events?: unknown[]; next: number; head: number; counts?: unknown; health?: unknown; roster?: unknown[]; serverTime?: string }): unknown` (C2.4's response, with an empty audit page whose base is seq 0 and 64 zeros, the counts of Task 13's `page` unless given, and `server_time` `2026-11-07T22:20:05.311Z` unless given); `itemEvent(seq: number, name: string, overrides?: object): unknown` (`{seq, at: "2026-11-07T22:20:05.000Z", type: "item", data}`, `data` the sample with its `seq` set to the event's and the overrides applied); `sseOf(event: unknown): string` (the event as C2.4's frame text: `id:`, `event:`, `data:` on one line, and a blank line); `refusal(code: string, reason: string): unknown` (C0.6's body).

**The machine** (7.4, exactly; the engine starts `hidden`):

| In | On | It | Next |
|---|---|---|---|
| `hidden` | `setVisible(true)` | | `syncing` |
| any but `unpaired` | `setVisible(false)` | aborts whatever is on its way, the stream included | `hidden` |
| `syncing` | a page applied with `next` below `head` | asks the next page | `syncing` |
| `syncing` | a page applied with `next` equal to `head` | `lastSyncedMs` and `lastHeardMs` are now; the refusal line and the clock mark are cleared | `connecting` |
| `syncing`, `connecting` | 410 `resync` | | `resyncing` |
| `resyncing` | `GET /v1/items?state=open` answered | `cache.replaceAll(the readable items, head, now)`; the unreadable count becomes the items skipped; a change with `resynced` | `syncing` |
| `syncing` | a second 410 in one sync; a page whose `next` is neither `head` nor above the cursor | | `backoff` |
| `connecting` | the stream opens (200) | | `live` |
| `live` | each output | `lastHeardMs` is now; a message is applied as below | `live` |
| `live` | the stream ends, for any reason but the engine's own abort | | `backoff` |
| `syncing`, `resyncing`, `connecting` | 403 `device_revoked` | awaits `onRevoked()`; a change with `revoked` | `unpaired`, for good |
| the same three | 401 `signature_stale` | the clock mark is set | `backoff` |
| the same three | any other refusal | the refusal line is hera's `error.reason` | `backoff` |
| the same three | `transport`, `decoding`, `notPaired`, a store that throws | | `backoff` |
| `backoff` | the delay passes, or `online()` | | `syncing` |

The delay is `ReconnectPolicy.delayMs`, given the stream's `livedMs` when one had opened and `null` otherwise. `stop()` aborts everything and leaves the state as it is; the engine does nothing more. A `revoked` whose `onRevoked` rejects is `backoff` instead, with no change reported, so that the next sync, which hera refuses in the same way, wipes again.

**A page** (one `GET /v1/sync` from the cache's cursor, with `audit_after` from `auditAfter()` or 0): its events are read in order; an `item` payload joins the page's items; a `message` and a `hold` join the change; a `roster` event is passed over, the page's `roster` being the whole roster; an `unknown` type is passed over; an event that is `null` or `undecodable` is counted as unreadable once the page is written. The write is `cache.applyPage({ items, next, counts, health, roster, syncedAt: next === head ? now : null }, the cursor the page was asked from)`; when that resolves `false`, the page was overtaken and is asked again from the new cursor, nothing reported. Then one change: the ids of the items, the messages, the holds, the counts, the health, the roster, `audit` the page's audit page, `serverTime` only when `next` equals `head`. Then, while `checkDigests?.()` is true, `servedDigestDiffers` for each item, and `onDigestMismatch(id)` for each that differs.

**A message of the stream**: decoded by `decodeFrame`.
- An event whose `seq` the cursor has passed is left alone, nothing reported. Else, by its payload: `item`, `cache.applyEvent(seq, { item })`; `roster`, `cache.applyEvent(seq, { device })`; `message` and `hold`, `cache.advance(seq)`; `unknown`, `cache.advance(seq)`; `undecodable`, `cache.advance(seq)` and the unreadable count plus one. Then the change, and the digest check for an item. A store that throws lets the error out to `followStream`, which ends the stream (`handler`): the cursor has not moved.
- `counts` and `health`: a change carrying them. Nothing is stored (7.4).
- `fleet`: a change carrying the frame. Nothing is stored.
- `other`: `cache.advance` to its `id:` when that is an integer.
- A message that `decodeFrame` cannot read: `cache.advance` to its `id:` when it has one, and, when its name is a known event type, the unreadable count plus one.

- [ ] **Step 1: Write the failing tests.** Each test builds an engine over a real `Cache` on a fresh `IDBFactory`, a real `GatewayClient` over a `ScriptedFetch`, and a `TestClock`; `states` records every value the state cell takes, by name; `BUILD` is `"a".repeat(64)`.

```ts
it("theStatesFollow74", async () => {
  f.on("GET", "/v1/sync", { status: 200, json: syncPage({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001 }) });
  f.on("GET", "/v1/stream", { status: 200, stream: s });
  engine.setVisible(true); await settle();
  expect(states).toEqual(["syncing", "connecting", "live"]);
  expect(f.requests.map((r) => r.path + "?" + r.query)).toEqual(["/v1/sync?after=0&limit=500&audit_after=0&build=" + BUILD, "/v1/stream?after=1001"]);
  expect(engine.connection.get()).toEqual({ lastHeardMs: T0, lastSyncedMs: T0, refusalLine: null, clockOff: false });
});
it("aDeadStreamLeavesLiveAndSyncsAgain", async () => {
  // ... live as above; then no byte:
  await clock.advance(45_000);
  expect(engine.state.get()).toEqual({ name: "backoff", untilMs: T0 + 46_000 });     // the stream lived 45 s: the first delay, 1 s
  await clock.advance(1_000);
  expect(states.slice(-3)).toEqual(["syncing", "connecting", "live"]);               // the sync comes before the stream reopens
});
it("aFrameWhoseWriteFailsLeavesTheCursorWhereItWas", async () => {
  // The engine's cache is a Cache whose applyEvent is made to reject once (a subclass in the test). Live at cursor 1001;
  // s.push(sseOf(itemEvent(1002, "prose-yesno"))): the stream is aborted (s.cancelled), the state is backoff, cache.cursor() is 1001,
  // no change was reported for 1002; after the delay the sync asks after=1001 again.
});
it("countsAndHealthFramesAreReportedAndNeverStored", async () => {
  // live; s.push('event: counts\ndata: {"unread":45,"blocking":13,"rest":32,"badge":10,"check":1,"unreachable":{"clio":11}}\n\n'):
  // the last change's counts.unread is 45; (await cache.read()).counts.unread is still the page's 2; the cursor has not moved.
});
it("a410FromTheSyncOrTheStreamResyncsWithoutReadingAnyHistory", async () => {
  // sync answers 410 resync once, then pages; GET /v1/items?state=open answers { items: [c17-poll, answered (stream null), a value that is no item], head: 2000 }:
  // states start ["syncing", "resyncing", "syncing", ...]; the cache holds c17-poll alone; the cursor is 2000 before the next page; unreadable is 1;
  // no request went to /v1/history. Then the same with the 410 from GET /v1/stream: [..., "connecting", "resyncing", "syncing", ...].
});
it("revocationCallsTheWipeAndEndsUnpaired", async () => {
  // sync answers 403 device_revoked: onRevoked was awaited once, the last change is { revoked: true }, the state is unpaired, and no timer is pending.
  // setVisible(true) and online() afterwards send nothing. The same from GET /v1/stream.
});
it("aClockRefusalShowsTheClockMarkAndBacksOff", async () => {
  // sync answers 401 signature_stale: connection.clockOff is true, refusalLine null, state backoff 1 s; the next sync succeeds: clockOff false.
});
it("theDelaysClimbAndOnlineSkipsTheRest", async () => {
  // sync fails ({ fail: true }) again and again: the backoffs' untilMs are 1, 2, 4, 8, 16, 30, 30 s after each failure;
  // then, 5 s into a 30 s wait, engine.online(): the state is syncing at once, and the pending sleep is gone.
});
it("goingHiddenAbortsTheStreamAndVisibleSyncsFirst", async () => {
  // live; setVisible(false): s.cancelled, the state is hidden, no timer pending, connection unchanged (a hidden page is no news of hera).
  // setVisible(true): a sync request, then a stream request, in that order.
});
```

Translate also, from `SyncEngineTests.swift`, `SyncEngineContractTests.swift` and `SyncEngineRevocationTests.swift`, each on this engine: `catchUpLoopsUntilHead`, `unknownEventAdvancesCursor`, `aPageWritesItsEventsAndSaysWhatItWrote`, `onlyThePageThatReachesHeadCarriesItsServerTime`, `whatCannotBeReadIsCountedAndShown` (the count; its line is `itemsCouldNotBeRead`), `aSecondResyncInOneSyncIsARefusal`, `aPageThatGoesNowhereEndsTheSync`, `failuresGoOfflineAndOnlyASuccessClearsTheRefusal`, `aDeviceWithoutAnIdSendsNothing`, `theLiveLoopAppliesEachFrameAndReportsIt`, `aStreamedEventTheDeviceCannotUseStillMovesTheCursor`, `theDeviceWasLastSyncedWhenItLastHeardTheStream` (as `everyFrameAndCommentIsHeard`: `lastHeardMs` moves with each), `aPageOvertakenOnItsWayIsReadAgainFromTheNewCursor`, `theStreamLeavesAloneWhatASyncAlreadyApplied`, `aStreamThatLivedAMinuteStartsTheDelaysAgain`, `aDigestThatDiffersStopsADebugBuild` (as `aDigestThatDiffersIsReportedWhileTheCheckIsOn`, and is not looked for while it is off), `aWipeThatFailsIsNotReportedAndTheNextSyncWipesAgain`.

- [ ] **Step 2: Run** `npm test -- test/core/net/sync.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `sync.ts`** to "The machine", "A page" and "A message of the stream". One loop runs while the page is visible; every wait and every call takes the loop's own `AbortSignal`, which `setVisible(false)` and `stop()` abort.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `SyncEngineTests.swift`, `SyncEngineContractTests.swift`: `part`. Owed by the plan that builds `security/`: every audit, stranger and known-device test, each by name. Owed by W5: the badge (`appliesTheFixtureAndSetsTheBadge`'s second half, `theBadgeIsSetOnceTheSyncIsCaughtUp`). Owed by the stream plan, with pull to refresh: `aFailedSyncWhileTheStreamIsOpenLeavesTheConnectionLive`. Changed by the design and noted: `resyncOn410` and `aResyncReadsEveryHistoryPageAndSaysSo` (no history is read: 7.3), `aPendingDeviceIsOfflineWithHerasLine` and `pendingThenRevoked`'s first half (a pending device is the pairing flow's, Task 18), `aRefusedStreamIsLeftToTheNextSync` (the machine says what each refusal of the stream does), `aCancelledSyncIsNoNews` (as `goingHiddenAbortsTheStreamAndVisibleSyncsFirst`), `staleClockShowsLineAndKeepsOutbox` (the clock mark here; the outbox with its plan). `SyncEngineRevocationTests.swift`: `done`.

- [ ] **Step 6: Commit**: subject `web: the sync engine as 7.4's state machine: catch up, resync, the stream, backoff, revocation`; paths `web/src/core/net/sync.ts web/test/support/pages.ts web/test/core/net/sync.test.ts web/test/PORT-LEDGER.md`.

### Task 18: The pairing link and the pairing flow (5.2, 5.4)

**Files:**
- Create: `src/core/app/pairLink.ts`, `src/core/app/pairingFlow.ts`
- Test: `test/core/app/pairing.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `App/PairingFlow.swift`, as 5.2 changes it; of `Security/DeepLink.swift` the pasted link.

**Interfaces:**
- Consumes: `Cell` (Task 1); `isPairCode` (Task 4); `lines` (Task 5); `comparisonCode` (Task 11); `KeyStore`, `generateKey`, `NewKey`, `commitPairing` (Task 12); `GatewayClient`, `GatewayError`, `Identity`, `pair`, `sync` (Task 14); the test support of Tasks 10 and 14; `refusal`, `syncPage` (Task 17).
- Produces:
  - `pairLink.ts`: `export function codeFromFragment(hash: string): string | null` (`#` and exactly a pairing code, else `null`); `export function codeFromPaste(text: string, origin: string): string | null` (the text trimmed of white space at its ends; a bare code, or `<origin>/pair#<code>` for the page's own origin and no other; anything else `null`).
  - `pairingFlow.ts`:
    - `export type PairingStep = { name: "idle" } | { name: "ready"; replacing: boolean } | { name: "posting" } | { name: "confirm"; code: string; line: string | null } | { name: "paired" } | { name: "failed"; line: string }` (`code` as shown, `239 620`; `line` hera's own while it answers `device_pending`).
    - `export const POLL_MS = 2_000`; `export const PENDING_MS = 600_000`.
    - `export interface PairingDeps { db: IDBDatabase; keys: KeyStore; origin: string; bundle: string; clientFor: (identity: Identity) => Pick<GatewayClient, "call">; now: () => number; sleep: (ms: number, signal: AbortSignal) => Promise<void>; persist: () => Promise<boolean>; beforeCommit: () => Promise<void>; onPaired: (deviceId: string) => Promise<void>; generateKey?: () => Promise<NewKey> }`.
    - `export class PairingFlow { constructor(deps: PairingDeps); readonly step: Cell<PairingStep>; offer(code: string): Promise<void>; paste(text: string): Promise<void>; pair(): Promise<void>; resume(): Promise<void>; cancel(): Promise<void>; wake(): void }`.

**The flow** (5.2's steps 3 to 6):
1. `offer(code)`: nothing is sent. The step becomes `ready`, `replacing` true when the key store has an active key. While `posting`, and once a commit has begun, an offer is ignored; while `confirm`, it replaces the wait: the poll stops, the pending key is dropped, and the step is `ready` for the new code. `paste(text)`: `codeFromPaste`; a code is offered; anything else, while no attempt runs, is `failed` with `notAPairingLink`.
2. `pair()`, the tap, from `ready` only: the step is `posting`; `persist()` is called once, first, and its answer changes nothing here; a key is made and staged in the pending slot; `POST /v1/pair` goes, signed by that key under `pair:`. A key that cannot be made or staged is `failed` with `pairingKeysUnusable`.
3. The answer. A refusal: the pending key is dropped and the step is `failed` with hera's `error.reason`. No answer, or one that cannot be read: dropped, `failed` with `pairingHeraDidNotAnswer`. A 202 whose `comparison_code` is not the one the page computes from the code, the key's point and `origin`: dropped, `failed` with `pairingCodesDiffer`. A 202 that matches: `keys.accepted(device_id, the time of the POST, the six digits)`, and the step is `confirm` with the code grouped and no line.
4. The wait: `GET /v1/sync` (`after` 0, `limit` 1, `audit_after` 0, `build` the bundle), signed by the pending key under the 202's device id, at once and then every `POLL_MS` after the last answer. 403 `device_pending`: the step's `line` is hera's `error.reason`. No answer: asked again, nothing changed. A 200, or a 410 `resync`, proves hera has taken the device: the commit. 401 `unknown_key` or 403 `device_revoked`, and 600 s after the POST by the page's clock: the pending key is dropped and the step is `failed` with `pairingLapsed`. Any other refusal: dropped, `failed` with hera's line. `wake()` asks at once.
5. The commit: `beforeCommit()` is awaited, then `commitPairing(db)`, tried again every 2 s while it rejects and never given up, since hera holds the key; then the step is `paired` and `onPaired(deviceId)` is awaited. Until `commitPairing` resolves the active key is whatever it was.
6. `resume()`, at each open: a pending key with a device id and a code, posted less than 600 s ago, resumes at step 4 with the step `confirm` and the kept code; one posted longer ago is dropped, `failed` with `pairingLapsed`; one hera never named is dropped, the step `idle`.
7. `cancel()`: the wait stops, a pending key is dropped, the code is forgotten, the step is `idle`.

- [ ] **Step 1: Write the failing tests.** With `flow` over a real `KeyStore` on a fresh `IDBFactory`, `clientFor` building a real `GatewayClient` over the `ScriptedFetch` at `http://127.0.0.1:7444`, `generateKey` giving the scalar-one test key (point `GENERATOR_B64URL`), the bundle `"a".repeat(64)`, and the code `day6-mTEWr8OgGabwfPAjg`, whose comparison code for that key and origin is `734394` (Task 11):

```ts
const ACCEPTED = { device_id: "7c1e2b9a40d3", state: "pending", awaiting: ["terminal"], comparison_code: "734394", gateway: "hera", env: "dev" };
const PENDING = { status: 403, json: refusal("device_pending", "Confirm the code on hera.") };

it("nothingIsSentBeforeTheTap", async () => {
  await flow.offer(CODE);
  expect(flow.step.get()).toEqual({ name: "ready", replacing: false });
  expect([f.requests.length, persistCalls, await keys.pending()]).toEqual([0, 0, null]);
});
it("theKeyStaysPendingUntilHeraTakesTheDevice", async () => {
  f.on("POST", "/v1/pair", { status: 202, json: ACCEPTED });
  f.on("GET", "/v1/sync", PENDING);
  await flow.offer(CODE); void flow.pair(); await settle();
  expect(flow.step.get()).toEqual({ name: "confirm", code: "734 394", line: "Confirm the code on hera." });
  expect(await keys.active()).toBeNull();
  expect((await keys.pending())!.deviceId).toBe("7c1e2b9a40d3");
  f.on("GET", "/v1/sync", { fail: true });                         // a blip: still pending, still asking
  for (let i = 0; i < 5; i++) await clock.advance(POLL_MS);
  expect([await keys.active(), flow.step.get().name]).toEqual([null, "confirm"]);
  f.on("GET", "/v1/sync", { status: 200, json: syncPage({ next: 0, head: 0 }) });
  await clock.advance(POLL_MS);
  expect((await keys.active())!.deviceId).toBe("7c1e2b9a40d3");    // only hera's own answer to the device makes it active
  expect([await keys.pending(), flow.step.get().name, paired]).toEqual([null, "paired", ["7c1e2b9a40d3"]]);
});
it("anyOtherRefusalEndsTheWaitWithHerasLineAndNoKey", async () => {
  // to confirm, as above; then the poll answers 500 internal, "Gateway error: nothing sent.": the step is failed with that line,
  // pending() and active() are both null, and no further request goes. hera's fault is not hera's word that the device is active.
});
it("aReloadWhileHeraWaitsResumesWithTheSameCode", async () => {
  // First flow: to confirm, as above; then it is let go without cancel (the tab was discarded). The clock moves 90 s.
  // A second PairingFlow over the same database and fetch: await second.resume():
  expect(second.step.get()).toMatchObject({ name: "confirm", code: "734 394" });
  // it polls under keyid "7c1e2b9a40d3.sig", signed by the same key (the signature verifies for the generator); a 200 commits and pairs.
  // And: resumed 600 s or more after the POST, the pending key is dropped and the step is failed with "Pairing lapsed: run agent-inbox pair again.".
});
it("aReplacingPairingKeepsTheOldKeyUntilTheNewOneIsTaken", async () => {
  // The store has an active key A (device aaaaaaaaaaaa) and one record in the cache store. offer(CODE): { name: "ready", replacing: true }.
  // pair(): to confirm. active() is still A, the cache record is still there, beforeCommit has not been called.
  // A lapse (600 s), a refusal of the POST and codes that differ each leave A and the cache record as they were.
  // A 200 to the poll: beforeCommit was awaited before the stores changed; then active() is the new key, and the cache store is empty (E4).
});
```

And these, each from the sentence of "The flow" it names: `theTapAsksForPersistenceMakesAPendingKeyAndPosts` (the POST's body is Task 14's canonical text for this code, key, origin and bundle; it is signed under `pair:` and verifies; `persist` was called once, before the request); `theCodeIsComputedHereAndCheckedAgainstHeras` (a 202 with `734395`: `Pairing failed: codes differ`, no pending key, no poll); `aPollNoOneAnswersIsAskedAgain`; `tenMinutesAfterThePostThePairingLapses` (at 599,999 ms still `confirm`; at 600,000 `failed` with the lapse line, the pending key gone, no further request); `aKeyHeraNoLongerKnowsLapses` (401 `unknown_key`); `herasRefusalIsShownAsItStandsAndThePendingKeyGoes` (401 `pair_code_invalid` with its line; 409 `key_reused`; 400 `malformed`); `noAnswerToThePostSaysHeraDidNotAnswer`; `aKeyThatCannotBeMadeSaysSo`; `aResyncAnswerAlsoProvesTheDeviceActive`; `theCommitIsRetriedNeverDropped` (`commitPairing` made to reject twice by a wrapped database: two waits of 2 s, then `paired`); `aPendingKeyHeraNeverNamedIsDroppedAtOpen`; `aNewLinkReplacesAWaitThatHeraHasNotTaken`; `anOfferWhilePostingIsIgnored`; `cancelDropsTheCodeAndThePendingKey`; `wakeAsksAtOnce`. For `pairLink.ts`: `aFragmentIsACodeOrNothing` (`#day6-mTEWr8OgGabwfPAjg` gives the code; `""`, `"#"`, `#day6`, `#day6-mTEWr8OgGabwfPAjg&x=1`, `day6-mTEWr8OgGabwfPAjg` give `null`); `aPastedLinkOrBareCodeGivesItsCode` (the bare code, the code with spaces and a line feed around it, `http://127.0.0.1:7444/pair#<code>` for that origin); `anotherOriginsLinkIsNoPairingLink` (`https://inbox.vulcan.lan/pair#<code>` pasted into the page of `http://127.0.0.1:7444`, `agentinbox://pair?code=<code>`, `http://127.0.0.1:7444/pair`, `http://127.0.0.1:7444/stream#<code>`, prose).

Translate, from `PairingFlowTests.swift` and `PairingFlowContractTests.swift`, the cases that these names already hold, and enter each Swift name beside its web test in the ledger: `pairsThenWaitsForHera`, `codesThatDifferStop`, `theWaitShowsHerasLineBesideTheCode`, `aLaterPairingStagesFreshKeysAndKeepsThePairingInForceUntilHeraTakesThem`, `aLaterPairingThatFailsLeavesThePairingInForce`, `aCommitThatThrowsIsRetriedNeverDropped`, `herasRefusalIsShownAsItStandsAndTheStagedKeysGo`, `aPollNoListenerAnswersIsAskedAgainUntilTenMinutesAfterThePost`, `aPairingLinkWhileAPairingIsKeptAsksBeforeAnythingChanges`, `aLinkThatDoesNotParseLeavesTheAttemptInFlight`.

- [ ] **Step 2: Run** `npm test -- test/core/app/pairing.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the two modules to "The flow".

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `PairingFlowTests.swift` and `PairingFlowContractTests.swift`: `part`, the ten above taken; without a counterpart, each by name: the probe and the Local Network line, the two environments, Face ID's state and the rekey, the keychain after a reinstall, another gateway's pin, a Mac's link gateway (5.5); owed by Task 20: the tests of what the app does around a pairing (`pairedTakesTheDeviceAsTheAppsPairingAndShowsTheStream`, `aPairingThatEndsInFrontCatchesUpAtOnce`, `aLaterPairingEndsTheConnectionOfThePairingItReplaces`, the revocation ones). `MacPairingTests.swift`: `part`, its pasted-link tests taken as `pairLink`'s, the rest a Mac's.

- [ ] **Step 6: Commit**: subject `web: the pairing flow: nothing before the tap, a pending key until hera takes it, the wipe at the commit`; paths `web/src/core/app/pairLink.ts web/src/core/app/pairingFlow.ts web/test/core/app/pairing.test.ts web/test/PORT-LEDGER.md`.

### Task 19: Routes, the layout by width, the freshness line's first segment, the one policy

**Files:**
- Create: `src/core/app/routes.ts`, `src/core/app/layout.ts`, `src/core/stream/freshness.ts`, `src/policy.ts`
- Test: `test/core/app/routes.test.ts`, `test/core/stream/freshness.test.ts`, `test/policy/trusted.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** of `Stream/Freshness.swift` the first segment; of `App/SplitColumns.swift` nothing but the three widths.

**Interfaces:**
- Consumes: `isTag`, `isItemId`, `isSessionId`, `isStewardName`, `isChannel` (Task 4); `lines` (Task 5); `SyncState`, `Connection` (Task 17).
- Produces:
  - `routes.ts`: `export type Route = { name: "stream" } | { name: "item"; tag: string } | { name: "history" } | { name: "fleet" } | { name: "health" } | { name: "settings" } | { name: "pair" }`; `export function parseRoute(pathname: string): Route | null` (`/` is the stream; a tag must pass `isTag`; anything else `null`); `export function routePath(route: Route): string`; `export interface HistoryState { v: 1; item_id?: string; session_id?: string; steward?: string; topic?: string; scroll?: number }` (the type's only strings are the four identifiers of D17); `export function cleanHistoryState(raw: unknown): HistoryState` (keeps `item_id` only when it passes `isItemId`, `session_id` `isSessionId`, `steward` `isStewardName`, `topic` `isChannel`, and `scroll` only when it is a safe integer of 0 or more; every other key and every value out of form is dropped; what is no object gives `{ v: 1 }`); `export function pageTitle(unread: number | null, positronOnScreen: boolean): string` (`Positron item`, else `documentTitle(unread)`).
  - `layout.ts`: `export type Layout = "one" | "two" | "three"`; `export function layoutFor(widthCssPx: number): Layout` (under 700 `one`; 700 to 1,099 `two`; 1,100 or more `three`).
  - `freshness.ts`: `export function connectionSegment(state: SyncState["name"], connection: Connection, nowMs: number, timeZone: string): string`: the clock line while `clockOff`; else hera's refusal line while there is one; else, in the state `live`, `live(n)` with `n` the whole seconds since `lastHeardMs`, rounded down and never negative (0 when it is `null`); else `offline(hm(lastSyncedMs))`, or `offline(null)` when the page has never synced.
  - `policy.ts` (the one file under `src` outside `core` that Vitest tests): `export interface TrustedTypesLike { createPolicy(name: string, rules: { createScriptURL(input: string): string }): { createScriptURL(input: string): unknown } }`; `export const WORKER_PATH = "/sw.js"`; `export function makeInboxPolicy(factory: TrustedTypesLike | undefined): { scriptUrl(): unknown }`: with a factory, it creates the policy `inbox`, once, whose only rule is `createScriptURL`, which returns `/sw.js` for `/sw.js` and throws a `TypeError` for anything else; `scriptUrl()` is that policy's value for `/sw.js`. Without a factory (an engine without Trusted Types) `scriptUrl()` is the string `/sw.js`.

- [ ] **Step 1: Write the failing tests.**

```ts
it("a path names a root or an opaque tag, and nothing else (E16)", () => {
  expect(parseRoute("/")).toEqual({ name: "stream" });
  for (const name of ["stream", "history", "fleet", "health", "settings", "pair"] as const) {
    expect(parseRoute("/" + name)).toEqual({ name });
    expect(routePath({ name })).toBe("/" + name);
  }
  expect(parseRoute("/item/4eb450bb3e22b520")).toEqual({ name: "item", tag: "4eb450bb3e22b520" });
  expect(routePath({ name: "item", tag: "4eb450bb3e22b520" })).toBe("/item/4eb450bb3e22b520");
  for (const bad of ["/item/4EB450BB3E22B520", "/item/4eb450bb3e22b52", "/item/4eb450bb3e22b520/", "/item/qna:2b3b5c56de32", "/item/",
                     "/stream/", "/Stream", "/v1/sync", "/assets/a.js", "", "stream", "/item/4eb450bb3e22b520?x=1"]) expect(parseRoute(bad), bad).toBeNull();
});
it("history.state keeps identifiers and a number, and drops every word (D17, P9)", () => {
  const ids = { v: 1, item_id: "stq:nix-steward:nix-4", session_id: "48d63b54-1793914207", steward: "nix-steward", topic: "dev-fleet", scroll: 120 };
  expect(cleanHistoryState(ids)).toEqual(ids);
  expect(cleanHistoryState({ item_id: "Shall I pin nixpkgs?", session_id: "ares pipeline", steward: "nix", topic: "Dev Fleet", scroll: -1,
                             ask: "Shall I?", title: "ares-pipeline", draft: "yes but", q: "search words", text: "x" })).toEqual({ v: 1 });
  expect(cleanHistoryState({ scroll: 1.5 })).toEqual({ v: 1 });
  for (const raw of [null, undefined, "stream", 7, []]) expect(cleanHistoryState(raw)).toEqual({ v: 1 });
});
it("the title is the client's own words and a count", () => {
  expect([pageTitle(null, false), pageTitle(9, false), pageTitle(9, true)]).toEqual(["Inbox", "Inbox (9)", "Positron item"]);
});
it("three layouts by width (section 8)", () => {
  expect([0, 320, 390, 699].map(layoutFor)).toEqual(["one", "one", "one", "one"]);
  expect([700, 1099].map(layoutFor)).toEqual(["two", "two"]);
  expect([1100, 1440].map(layoutFor)).toEqual(["three", "three"]);
});
```

`freshness.test.ts`, with `c = { lastHeardMs: T0, lastSyncedMs: T0, refusalLine: null, clockOff: false }`:

```ts
it("only the state live reads live (7.4)", () => {
  expect(connectionSegment("live", c, T0 + 14_999, "UTC")).toBe("Live \u00B7 synced 14 s ago");
  expect(connectionSegment("live", c, T0 - 5_000, "UTC")).toBe("Live \u00B7 synced 0 s ago");
  for (const state of ["hidden", "syncing", "resyncing", "connecting", "backoff", "unpaired"] as const)
    expect(connectionSegment(state, c, T0 + 60_000, "America/Los_Angeles"), state).toBe("Offline \u00B7 last synced 14:20");
  expect(connectionSegment("syncing", { ...c, lastSyncedMs: null }, T0, "UTC")).toBe("Offline");
});
it("a refusal replaces the segment, and the clock line comes before it", () => {
  expect(connectionSegment("backoff", { ...c, refusalLine: "Answers paused on hera." }, T0, "UTC")).toBe("Answers paused on hera.");
  expect(connectionSegment("backoff", { ...c, refusalLine: "x", clockOff: true }, T0, "UTC")).toBe("This device's clock differs from hera's by more than a minute.");
});
```

Translate, from `FreshnessAndBuildContractTests.swift`, `liveCountsWholeSecondsRoundedDownAndNeverNegative`, `offlineNamesTheLastSyncOnA24HourClockInTheZone` and the first half of `aRefusalReplacesTheFirstSegmentAndOnlyIt`.

`trusted.test.ts`, with a fake factory that records its calls:

```ts
it("one policy, inbox, with createScriptURL alone, for /sw.js alone (P2, E11)", () => {
  const made: { name: string; rules: object }[] = [];
  const factory = { createPolicy: (name: string, rules: { createScriptURL(input: string): string }) => { made.push({ name, rules }); return rules; } };
  const policy = makeInboxPolicy(factory);
  expect(made.map((m) => m.name)).toEqual(["inbox"]);
  expect(Object.keys(made[0]!.rules)).toEqual(["createScriptURL"]);
  const rule = (made[0]!.rules as { createScriptURL(input: string): string }).createScriptURL;
  expect(rule("/sw.js")).toBe("/sw.js");
  for (const other of ["/sw.js?x=1", "/sw.js#a", "https://evil.example/sw.js", "/assets/a.js", "sw.js", "", "data:text/javascript,1"])
    expect(() => rule(other), other).toThrow(TypeError);
  expect(policy.scriptUrl()).toBe("/sw.js");
  expect(makeInboxPolicy(undefined).scriptUrl()).toBe("/sw.js");
});
```

- [ ] **Step 2: Run** `npm test -- test/core/app/routes.test.ts test/core/stream/freshness.test.ts test/policy/trusted.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the four modules to the Produces block.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `FreshnessAndBuildTests.swift` and `FreshnessAndBuildContractTests.swift`: `part`, the three taken; the health's segments owed by the stream plan; every build and profile test without a counterpart, by name (no profile, no build expiry: the bundle id, 9.3). `DetailColumnTests.swift`: `part`, the widths taken, the rest owed by the screens' plans.

- [ ] **Step 6: Commit**: subject `web: routes that hold a tag and no word, three layouts by width, the freshness line's first segment, the one policy`; paths `web/src/core/app/routes.ts web/src/core/app/layout.ts web/src/core/stream/freshness.ts web/src/policy.ts web/test/core/app/routes.test.ts web/test/core/stream/freshness.test.ts web/test/policy/trusted.test.ts web/test/PORT-LEDGER.md`.

### Task 20: The app's wiring: open, pair, sync, revocation, storage persistence

**Files:**
- Create: `src/core/app/inboxApp.ts`
- Test: `test/core/app/inboxApp.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** of `App/InboxApp.swift` the start, the pairing in force, the revocation and the front and back; nothing of its screens.

**Interfaces:**
- Consumes: `Cell` (Task 1); `wipeAll` (Task 12); `KeyStore`, `fingerprint` (Task 12); `Cache` (Task 13); `GatewayClient`, `Identity` (Task 14); `SyncEngine`, `SyncState`, `Connection`, `SyncChange` (Task 17); `PairingFlow` (Task 18); the wire types; the test support.
- Produces:
  - `export interface AppEnv { db: IDBDatabase; fetch: typeof fetch; origin: string; bundle: string; timeZone: string; now: () => number; sleep: (ms: number, signal: AbortSignal) => Promise<void>; setTimeout: (fn: () => void, ms: number) => unknown; clearTimeout: (id: unknown) => void; storage: { persist(): Promise<boolean>; persisted(): Promise<boolean> } | null; onDigestMismatch: (itemId: string) => void }`.
  - `export type Phase = "starting" | "unpaired" | "paired"`.
  - `export interface DeviceSummary { deviceId: string; fingerprint: string; bundle: string }`.
  - `export class InboxApp { constructor(env: AppEnv); readonly phase: Cell<Phase>; readonly pairing: PairingFlow; readonly syncState: Cell<SyncState>; readonly connection: Cell<Connection>; readonly counts: Cell<Counts | null>; readonly health: Cell<Health | null>; readonly roster: Cell<Device[] | null>; readonly device: Cell<DeviceSummary | null>; readonly persistent: Cell<boolean | null>; readonly unreadable: Cell<number>; start(visible: boolean): Promise<void>; setVisible(visible: boolean): void; online(): void; offerCode(code: string): Promise<void> }`.

**What it does.**
- `start(visible)`: reads `storage.persisted()` into `persistent` (`null` without the API); prunes a stale cache (`pruneStale`); reads the key store. An active key: the phase is `paired`, the cells `counts`, `health` and `roster` take what the cache holds, `device` its summary, and an engine is made over a client whose identity is that key and whose `lastSyncedMs` is the cache's; `setVisible(visible)`. No active key: the phase is `unpaired`. Either way `pairing.resume()` then runs, so a wait that a reload interrupted goes on, with or without a pairing in force.
- The engine's `onChange` moves `counts`, `health` and `roster` to the cells when a change carries them. `syncState` and `connection` mirror the engine's own cells, and read `{ name: "unpaired" }` and four `null`/`false` values while there is none. The digest check is on while `health.gateway.env` is `dev` (7.6 item 5).
- Revocation (the engine's `onRevoked`): the client is ended, `wipeAll(db)`, the cells emptied, the phase `unpaired`. A wipe that rejects is passed on to the engine, which tries again (Task 17).
- The pairing's `persist` is `storage.persist()`, or a function that resolves `false`; after it `persistent` is read again. Its `beforeCommit` stops the engine in force and ends its client, and resolves once both are done. Its `onPaired` does what `start` does for an active key, with the page visible as it last was.
- `setVisible` and `online` go to the engine in force and to `pairing.wake()`.
- `offerCode(code)` is `pairing.offer(code)`.

- [ ] **Step 1: Write the failing tests**, each over a fresh database, a `ScriptedFetch` and a `TestClock`:
  - `aBrowserWithoutAKeyIsUnpairedAndSendsNothing`.
  - `aPairedBrowserOpensOnItsCacheThenSyncs`: with an active key and a cache holding `c17-poll` and counts, `start(true)`: before any answer the phase is `paired`, `counts.get()!.unread` is the cached one and the state is `syncing`; once the sync and the stream answer, the state is `live` and the sync's request was signed `<device>.sig`.
  - `aHiddenPageOpensWithoutAStream`: `start(false)`: no request; `setVisible(true)`: the sync goes.
  - `revocationWipesEveryStoreEndsTheClientAndShowsUnpaired`: the sync answers 403 `device_revoked`: all nine stores count 0, the phase is `unpaired`, `device.get()` is `null`, and a later `setVisible(true)` sends nothing.
  - `aPairingEndsWithTheStreamOpen`: unpaired; `offerCode`, the tap, the 202, a 200 to the poll: the phase is `paired`, `device.get()` is `{ deviceId: "7c1e2b9a40d3", fingerprint: GENERATOR_FINGERPRINT, bundle }`, and the next requests are a sync from cursor 0 and a stream, signed by the new key.
  - `aReplacingPairingStopsTheOldStreamBeforeTheStoresAreWiped`: paired and live as device `aaaaaaaaaaaa`; a pairing to `7c1e2b9a40d3`: at the commit the old stream's script reads `cancelled` before the cache store is empty; afterwards no request is signed `aaaaaaaaaaaa.sig`, and the engine in force asks `after=0`.
  - `storageSaysWhetherItPersists`: `persisted()` false at the start gives `persistent.get() === false`; the tap calls `persist()`, which resolves true, and `persistent.get()` is then `true`; with `storage: null` it stays `null` and the tap still pairs.
  - `aWaitInterruptedByAReloadResumesAtTheStart`: a pending key posted 30 s ago with its code: `start(true)` gives the phase `unpaired` and `pairing.step` `confirm` with that code, polling.
  - `aStaleCacheIsEmptiedBeforeAnythingIsShown`: `synced_at` 8 days old: after `start`, `counts.get()` is `null` and the sync asks `after=0`.
  - `theDigestCheckRunsOnlyAgainstADevelopmentGateway`: a page whose item carries a wrong `display_digest`: with `health.gateway.env` `dev`, `onDigestMismatch` is called with the item's id; with `prod`, never.
  - `countsAndHealthOfAFrameReachTheCells`.

- [ ] **Step 2: Run** `npm test -- test/core/app/inboxApp.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `inboxApp.ts`** to "What it does".

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `InboxAppTests.swift` and `InboxAppContractTests.swift`: `part`, naming the tests these eleven hold (the start, revocation, the pairing taken, front and back) and leaving every screen's, outbox's, purge's and alarm's test to the plan that builds it. `PairingFlowContractTests.swift`: the four tests Task 18 left to this task, closed.

- [ ] **Step 6: Commit**: subject `web: the app's wiring: open on the cache, pair, sync while visible, wipe on revocation`; paths `web/src/core/app/inboxApp.ts web/test/core/app/inboxApp.test.ts web/test/PORT-LEDGER.md`.

### Task 21: The shell: the policy first, the frames, the freshness line, the pairing screens, this device

**Files:**
- Modify: `src/main.tsx`, `src/styles/base.css`
- Create: `src/ui/cells.ts`, `src/ui/App.tsx`, `src/ui/Frame.tsx`, `src/ui/FreshnessLine.tsx`, `src/ui/pair/PairScreen.tsx`, `src/ui/pair/Unpaired.tsx`, `src/ui/settings/ThisDevice.tsx`
- Test: `test/ui/cells.test.ts`
- Modify: `README.md`

**Interfaces:**
- Consumes: `InboxApp` (Task 20); `PairingStep` (Task 18); `parseRoute`, `routePath`, `cleanHistoryState`, `pageTitle`, `Route` (Task 19); `layoutFor` (Task 19); `connectionSegment` (Task 19); `makeInboxPolicy` (Task 19); `codeFromFragment` (Task 18); `openDb` (Task 12); `isBundleId` (Task 4); `lines` (Task 5); `Cell` (Task 1).
- Produces:
  - `ui/cells.ts`: `export function signalOf<T>(cell: Cell<T>): ReadonlySignal<T>`: one signal for each cell, the same one each time, which holds the cell's value and follows it.
  - The page's test ids, which Tasks 23 to 26 find elements by (each written with `// copy-ok: a test id, never shown` where the copy scan would take it for a line):

| `data-testid` | Element | Holds |
|---|---|---|
| `app` | the root | `data-phase` (`starting`, `unpaired`, `paired`), `data-layout` (`one`, `two`, `three`), `data-route` (the route's name) |
| `freshness` | the freshness line, in every phase but `starting` | its text; `data-state` (the sync state's name) |
| `sidebar`, `list`, `detail` | the frame's panes | `sidebar` only in `three`; `list` and `detail` in `two` and `three`; in `one` the one pane that the route shows |
| `nav-stream`, `nav-history`, `nav-fleet`, `nav-health`, `nav-settings` | the entries `Inbox`, `Read`, `Fleet`, `Health`, `Settings`: anchors whose `href` is `routePath` of their route, in the sidebar in `three` and in the header otherwise | |
| `unpaired` | the unpaired screen's line | `This browser is not paired.` |
| `pair-paste` | the field under `Paste the pairing link from agent-inbox pair on hera.` | |
| `pair-button` | the one button of a pairing that replaces nothing | `Pair this browser` |
| `pair-question`, `pair-replace`, `pair-cancel` | a pairing that replaces one | `Replace this browser's pairing?`, `Replace`, `Cancel` |
| `pair-code`, `pair-line` | the wait | `Confirm on hera: 239 620`; hera's own line when there is one |
| `pair-failed` | a failure's line | |
| `storage-failed` | the one line of a page whose database did not open | `Store could not be read.` |
| `this-device` | the Settings' block, with `device-id`, `device-fingerprint`, `device-storage`, `device-bundle` | the id; the 64 hex of the key's fingerprint; one of 5.4's two lines, absent while it is not known; the 64 hex of the bundle |

**What each file is.**
- `main.tsx`, in this order and nothing before it: `makeInboxPolicy(trustedTypes of the global object, when it has one)`; the bundle id from the `inbox-bundle` meta, which must pass `isBundleId` (else the page throws `unstamped build` and mounts nothing); `openDb()`, and where that rejects, as in a browser that gives the page no storage, the page mounts the one line `Store could not be read.` (`storage-failed`) and starts nothing; the `InboxApp` over the real `fetch`, `location.origin`, `navigator.storage` when it has `persist` and `persisted`, the browser's own time zone, `Date.now`, and timers; the fragment: `codeFromFragment(location.hash)`, then, when there was any fragment at all, `history.replaceState(cleanHistoryState(history.state), "", location.pathname)`, before anything else reads the URL (5.2 step 3); the mount; `visibilitychange` to `setVisible`, `online` to `online`; `app.start(document.visibilityState === "visible")`; and then `app.offerCode(code)` when the fragment held a code, or, on the route `pair` with a fragment that held none, `app.pairing.paste(the fragment)`, which reads `Not a pairing link.`. `onDigestMismatch` is `console.error("C5.1: display digest differs: " + id)`, which fails any end-to-end test that sees it.
- `App.tsx`: the root with its three attributes; the route from `location.pathname` (`parseRoute`, the stream for `null`), kept in a signal, moved by `popstate` and by a click on a `nav-` anchor, which calls `history.pushState(cleanHistoryState(state), "", routePath(route))` and never loads the page; the layout from `window.innerWidth` through `layoutFor`, moved by `resize`; `document.title` from `pageTitle(counts?.unread ?? null, false)`. By phase: `starting`, nothing; `unpaired`, or any phase while the pairing's step is not `idle`, `paired` or a `failed` shown under the stream, the pairing screens; `paired`, the frame.
- `Frame.tsx`: the panes for the layout, empty but for `ThisDevice` in the detail (or the one pane) on the route `settings`.
- `FreshnessLine.tsx`: `connectionSegment` of the app's state and connection at a `now` that a one-second interval moves (a function given to `setInterval`, never a string).
- `pair/Unpaired.tsx`: the line, and the field in a form; the form's submit and the field's paste hand the text to `app.pairing.paste`. `pair/PairScreen.tsx`: by the step, as the table says; the button is disabled while `posting`; `pair-button` and `pair-replace` call `app.pairing.pair()`, `pair-cancel` `app.pairing.cancel()`; `pair-button`, and `pair-replace` in its place, takes the focus when it shows, so that Return presses it (section 8's key for this screen).
- `settings/ThisDevice.tsx`: the heading `This device`, and the rows `Id`, `sig`, the storage line and `Build`, from `app.device` and `app.persistent`.
- `base.css`: the three layouts by class, the pairing screens a full page in `one` and a centred card otherwise (section 8), `rem` sizes, tap targets of 44 CSS pixels for the buttons and the field, light and dark by `color-scheme`. No `url(`, no `@import`.

Every string a component shows is a member of `lines.ts`, or hera's own line from a step. No component holds a literal, a `style` prop, or logic that Task 18, 19 or 20 already decides.

- [ ] **Step 1: Write the failing test.** `test/ui/cells.test.ts`: `aSignalFollowsItsCell` (`signalOf(cell).value` is the cell's value, and after `cell.set` the new one; an `effect` of `@preact/signals` that reads it runs again); `oneCellHasOneSignal` (`signalOf(cell) === signalOf(cell)`).

- [ ] **Step 2: Run** `npm test -- test/ui/cells.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `cells.ts`, then the components and `main.tsx` as "What each file is".

- [ ] **Step 4: Run everything.** `npm test`: PASS, with the scans of Task 3 over the new files (no sink, no literal, ASCII, core untouched by the DOM) and Task 2's bundle test, whose `innerHTML` count is still Preact's own. `npm run build`: ends `stamped <64 hex>`. If the copy scan flags a line that holds no shown text, mark that line `copy-ok:` with its reason; if it flags a shown literal, move the words to `lines.ts` only when Appendix A already lists them, and otherwise stop and report.

- [ ] **Step 5: `README.md`**: under "Build", what the page is at this point: it pairs, syncs and shows the freshness line and Settings' device block, and its panes are empty until the stream plan.

- [ ] **Step 6: Commit**: subject `web: the shell: the policy first, three frames by width, the freshness line, the pairing screens, this device`; paths `web/src/main.tsx web/src/styles/base.css web/src/ui web/test/ui/cells.test.ts web/README.md`.

---

Tasks 22 to 26 need the gateway stream's G1 to G9 in this branch, and the gateway's own virtual environment at `gateway/.venv` (in this worktree a link to another worktree's; `gateway/README.md` says how one is made). Before Task 22, the coordinator merges that stream; an implementer who finds `agent-inbox --env dev serve` without a loopback mode stops and says so.

### Task 22: The end-to-end harness: nixpkgs' browsers, four projects, a development gateway on loopback

**Files:**
- Create: `scripts/e2e.sh`, `playwright.config.ts`, `e2e/support/gateway.ts`, `e2e/support/env.ts`, `e2e/global-setup.ts`, `e2e/global-teardown.ts`, `e2e/fixtures.ts`
- Test: `e2e/smoke.spec.ts`
- Modify: `.gitignore` (the two lines `test-results/` and `playwright-report/`), `README.md`

**Interfaces:**
- Consumes: G1, G2, G3, G8; `npm run build` (Task 1); the test ids of Task 21.
- Produces:
  - `npm run e2e` (`sh scripts/e2e.sh`), which takes Playwright's own arguments after `--`.
  - Four projects, by name: `webkit-phone` and `chromium-phone` (viewport 390 by 844, `hasTouch: true`), `webkit-desktop` and `chromium-desktop` (viewport 1,440 by 900, no touch). Headless always. `workers: 1` and `fullyParallel: false`: one gateway serves every test, and Task 25 stops it for a while. `timeout: 120_000`, `retries: 0`, `reporter: "list"`, `testDir: "e2e"`.
  - `e2e/support/env.ts`: `readEnv(): { origin: string; port: number; stateDir: string; repoRoot: string; bundle: string; servePid: number; fleet: boolean }`, read from the JSON file that the global setup wrote and named in `INBOX_E2E_ENV`.
  - `e2e/support/gateway.ts`, everything a spec needs of the gateway's processes:
    - `inbox(args: string[], options?: { input?: string }): { status: number; stdout: string; stderr: string }`: runs `gateway/bin/agent-inbox --env dev --state-dir <stateDir>` and `args`, with `TMUX` removed from its environment.
    - `startPair(name: string): PairProcess`, a running `pair --name <name>` with pipes: `link(): Promise<string>` (the line that starts with the origin and holds `/pair#`), `shown(): Promise<string>` (the six digits of the prompt `Confirm on <name> (web, no roster key): 239 620 matches? [y/N] `, as `239 620`), `confirm(): Promise<string>` (writes `y` and a line feed, resolves with the device id of `paired <id>`), `kill(): void`. Each waits at most 30 s and rejects with what the process printed.
    - `revoke(deviceId: string): void`; `pauseGateway(): void` and `resumeGateway(): void` (SIGSTOP and SIGCONT to the `serve` process); `verifyRaw(pointHex: string, signatureHex: string, base: string): boolean` (the gateway's own `agent_inbox.sigs.verify_raw`, run by `gateway/.venv/bin/python -P` with `PYTHONPATH` the `gateway` directory, the three values on standard input as one JSON line; `True` printed is `true`); `uniqueName(prefix: string): string` (the prefix, the project's name and a counter that never repeats in a run, since `pair` offers to revoke an active web device of the same name: E8).
  - `e2e/fixtures.ts`: `export const test`, Playwright's `test` extended, and `export { expect }`:
    - worker-scoped `profile: { context: BrowserContext; deviceId: string }`: a persistent context of the worker's own (`launchPersistentContext` of the project's browser on a temporary directory, with the project's viewport and touch, `baseURL` the gateway's origin, headless), paired once as Task 23's `pairIn` pairs. In this task it is declared and launches the context; Task 23 adds the pairing.
    - test-scoped `page`: a new page of `profile.context`, closed after the test.
    - test-scoped `fresh: BrowserContext`: a persistent context on a temporary directory of the test's own, unpaired, closed and removed after.
    - test-scoped, automatic `guard: { violations: string[]; foreign: string[]; errors: string[] }`, on every page of both contexts: `violations` collects each `securitypolicyviolation` event (its directive and blocked URI, through a binding and an init script) and each console message that names `Content Security Policy`, `Trusted Type` or `C5.1:`; `foreign` each request whose origin is not the gateway's; `errors` each `pageerror`. After the test, any entry in any of the three fails it, unless the test emptied the list itself after asserting on it.

**The setup, exactly** (`e2e/global-setup.ts`, with its process work in `gateway.ts`):
1. `INBOX_PLAYWRIGHT_DRIVER`, which `e2e.sh` sets, must equal the `version` of `node_modules/@playwright/test/package.json`; else it throws `Playwright versions differ: @playwright/test <a>, nixpkgs' playwright-driver <b>` (12.4). `PLAYWRIGHT_BROWSERS_PATH` must be set.
2. `dist/build.json` must exist; its `bundle` goes into the environment file.
3. The state directory is a new directory `/tmp/aiw-<random>`, mode 0700 (short, so that the fleet's tmux socket fits its path). `gateway.toml` in it holds `listen = "loopback"` and `port = <a free port>`, the port found by binding port 0 on 127.0.0.1 and closing it.
4. The fixture fleet, unless `INBOX_E2E_NO_FLEET` is `1`: `inbox(["approve-router", <commit>], { input: "y\n" })`, the commit from `AGENT_INBOX_DIALOG_COMMIT` as the gateway's own hera-marked tests take it (`gateway/README.md`, "Set up and test"), whose output must end `approved <commit>`; then `inbox(["dev-fleet", "up"])`; then `dev-fleet run` spawned and left running. Without the variable and without `INBOX_E2E_NO_FLEET`, the setup throws a line naming both. The approval reads the conductor repository's git objects and writes nothing there, as those tests do.
5. `serve` is spawned and left running; the setup waits, at most 60 s, until `GET <origin>/build.json` answers 200 with the bundle of step 2, and throws with the tail of the gateway's log otherwise.
6. The environment file is written in the state directory and named in `INBOX_E2E_ENV`.

**The teardown**: SIGTERM to `serve` and to `dev-fleet run`, SIGKILL after 10 s; `inbox(["dev-fleet", "down"])` when a fleet was started; the state directory removed. Since the directory is the run's own, nothing is left for a `dev-fleet reset` to reset.

`scripts/e2e.sh`, whole:

```sh
#!/bin/sh
# Playwright with nixpkgs' browsers (the design's 12.4). Arguments go to Playwright.
set -eu
cd "$(dirname "$0")/.."
browsers=$(nix build nixpkgs#playwright-driver.browsers --no-link --print-out-paths)
driver=$(nix eval --raw nixpkgs#playwright-driver.version)
if ! ls "$browsers" | grep -q '^webkit'; then
  echo "e2e: nixpkgs' playwright browsers at $browsers hold no WebKit build for this machine" >&2
  [ "${INBOX_E2E_NO_WEBKIT:-}" = 1 ] || exit 3
fi
export PLAYWRIGHT_BROWSERS_PATH="$browsers" PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 INBOX_PLAYWRIGHT_DRIVER="$driver"
env -u TMUX npm run build
exec env -u TMUX node node_modules/@playwright/test/cli.js test "$@"
```

`nix build` may fetch nixpkgs' browsers from the binary cache the first time. That is the one use of the network after Task 1, it downloads nothing of Playwright's own, and it is run only with the coordinator's word for it. If the script exits 3, WebKit is missing: say so in the task's result and in `README.md`'s "Spikes" (S1's row: "nixpkgs has no WebKit for hera"), run the two Chromium projects with `INBOX_E2E_NO_WEBKIT=1 npm run e2e -- --project=chromium-phone --project=chromium-desktop`, and stop there for the coordinator: Playwright's own download needs the network and John's word (12.4), and no task takes it.

- [ ] **Step 1: Write the failing test.** `e2e/smoke.spec.ts`, which pairs nothing:

```ts
test("the gateway serves the stamped bundle under the policy", async ({ fresh }) => {
  const env = readEnv(), page = await fresh.newPage();
  const index = await page.request.get("/");
  expect(index.status()).toBe(200);
  const csp = index.headers()["content-security-policy"] ?? "";
  for (const part of ["default-src 'none'", "script-src 'self'", "connect-src 'self'", "require-trusted-types-for 'script'", "trusted-types inbox"])
    expect(csp, part).toContain(part);
  expect(index.headers()["strict-transport-security"]).toBeUndefined();          // an http origin (E12)
  expect((await (await page.request.get("/build.json")).json()).bundle).toBe(env.bundle);
  const unsigned = await page.request.get("/v1/sync");
  expect([unsigned.status(), (await unsigned.json()).error.code]).toEqual([401, "signature_missing"]);
});
test("an unpaired browser sees the unpaired screen, laid out for its width", async ({ fresh }, info) => {
  const page = await fresh.newPage();
  await page.goto("/");
  await expect(page.getByTestId("unpaired")).toHaveText("This browser is not paired.");
  await expect(page.getByTestId("app")).toHaveAttribute("data-phase", "unpaired");
  await expect(page.getByTestId("app")).toHaveAttribute("data-layout", info.project.name.endsWith("phone") ? "one" : "three");
  await expect(page.getByTestId("freshness")).toHaveText("Offline");
  expect(await page.evaluate(() => [window.isSecureContext, typeof crypto.subtle.generateKey])).toEqual([true, "function"]);
});
test("every route of the client answers the page, and no other path does", async ({ fresh }) => {
  const page = await fresh.newPage();
  for (const path of ["/stream", "/history", "/fleet", "/health", "/settings", "/pair", "/item/0000000000000000"])
    expect((await page.request.get(path)).status(), path).toBe(200);
  expect((await page.request.get("/nothing")).status()).toBe(401);
});
```

- [ ] **Step 2: Run** `npm run e2e`. Expected: FAIL (no `scripts/e2e.sh`).

- [ ] **Step 3: Implement** the script, the configuration, the two support files, the setup, the teardown and the fixtures, as given. `playwright.config.ts` holds no port: the port and the origin come from `readEnv()` inside the fixtures, and `globalSetup` and `globalTeardown` are named by path.

- [ ] **Step 4: Run** `npm run e2e`. Expected: PASS, three tests in each of four projects, and afterwards no process of the run and no `/tmp/aiw-*` directory is left (`pgrep -f 'aiw-'` prints nothing).

- [ ] **Step 5: `README.md`**, "End-to-end tests": how to run them (`AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e`, one project by `-- --project=<name>`, without the fleet by `INBOX_E2E_NO_FLEET=1`), what the script takes from nix, the version rule, and that staging is never a test's target (section 11).

- [ ] **Step 6: Commit**: subject `web: the end-to-end harness: nixpkgs' browsers, four projects, a development gateway on loopback`; paths `web/scripts/e2e.sh web/playwright.config.ts web/e2e web/.gitignore web/README.md`.

### Task 23: Pairing and the first sync, in both engines

**Files:**
- Modify: `e2e/fixtures.ts` (the pairing)
- Test: `e2e/pair.spec.ts`

**Interfaces:**
- Consumes: Task 22's harness; G4, G5, G7, G9; the test ids of Task 21; Appendix A's lines.
- Produces, from `e2e/fixtures.ts`:
  - `export async function pairIn(context: BrowserContext, name: string): Promise<{ page: Page; deviceId: string }>`, section 11's pairing with no one at the terminal: `startPair(name)`; its link opened in a new page of `context`; `pair-button` clicked (or `pair-replace`, when the question shows); the six digits read from `pair-code` (the text after `Confirm on hera: `); the same six digits read from the child's prompt, and the two asserted equal; `confirm()`; then the page waits for `freshness` with `data-state="live"`.
  - the worker's `profile`, now paired once by `pairIn(context, uniqueName("pw"))`.

- [ ] **Step 1: Write the failing tests** in `e2e/pair.spec.ts`:

```ts
test("aBrowserPairsAndItsFirstSyncGoesLive", async ({ page, profile }) => {
  await page.goto("/stream");
  const freshness = page.getByTestId("freshness");
  await expect(freshness).toHaveAttribute("data-state", "live");
  await expect(freshness).toHaveText(/^Live \u00B7 synced \d+ s ago$/);
  await expect(page).toHaveTitle(/^Inbox( \(\d+\))?$/);
  await page.getByTestId("nav-settings").click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByTestId("device-id")).toHaveText(profile.deviceId);
  await expect(page.getByTestId("device-fingerprint")).toHaveText(/^[0-9a-f]{64}$/);
  await expect(page.getByTestId("device-bundle")).toHaveText(readEnv().bundle);
  await expect(page.getByTestId("device-storage")).toHaveText(/^Storage: (persistent|the browser may clear it, and this browser would then be paired again)$/);
});
test("theFragmentIsGoneBeforeAnythingIsSent", async ({ fresh }) => {
  const pairing = startPair(uniqueName("frag")), page = await fresh.newPage(), api: string[] = [];
  page.on("request", (r) => { if (new URL(r.url()).pathname.startsWith("/v1/")) api.push(r.url()); });
  await page.goto(await pairing.link());
  await expect(page.getByTestId("pair-button")).toHaveText("Pair this browser");
  expect(new URL(page.url()).hash).toBe("");
  expect(new URL(page.url()).pathname).toBe("/pair");
  expect(api).toEqual([]);                                          // nothing before the tap (5.2 step 3)
  pairing.kill();
});
```

And these, each written from its sentence:
  - `aReloadKeepsThePairing`: the worker's page reloaded: `live` again, and Settings shows the same device id.
  - `returnPressesThePairButton`: in `fresh`: the link opened, then Return pressed with nothing clicked: `pair-code` shows (the button had the focus).
  - `aReloadWhileHeraWaitsShowsTheSameCode`: in `fresh`: the link, the tap, the code read; the page reloaded: `pair-code` shows the same code, and it equals the prompt's; `confirm()`; `live`.
  - `anUnknownCodeIsRefusedInHerasWords`: in `fresh`: `/pair#AAAAAAAAAAAAAAAAAAAAAA`, the tap: `pair-failed` reads `Pairing code invalid or expired: run agent-inbox pair again.`; after a reload the phase is `unpaired`.
  - `pastedTextIsALinkACodeOrNeither`: in `fresh`, at `/`: `some words` typed into `pair-paste` and Return: `pair-failed` reads `Not a pairing link.`; a real link filled in and Return: `pair-button` shows; a fragment that is no code, `/pair#nonsense`: `Not a pairing link.` too.
  - `codesThatDifferStopThePairing`: in `fresh`, with `page.route("**/v1/pair", ...)` fetching hera's answer and fulfilling it with `comparison_code` changed by one digit: `pair-failed` reads `Pairing failed: codes differ`; a reload shows `unpaired`. The child is killed.
  - `aSecondLinkAsksBeforeItReplaces`: in `fresh`, paired by `pairIn`: a new link opened: `pair-question` reads `Replace this browser's pairing?`; `pair-cancel`: the frame, and Settings shows the first device id; a link again and `pair-replace`, the code confirmed: Settings shows another device id, and `freshness` is `live`.
  - `revocationAtTheTerminalWipesTheBrowser`: in `fresh`, paired by `pairIn`: `revoke(deviceId)`; within 30 s `unpaired` shows; then, in the page, every object store of the database `inbox` counts 0.
  - `aBrowserWithoutStorageSaysSo`: in `fresh`, with an init script that makes `indexedDB.open` throw: `storage-failed` reads `Store could not be read.`, nothing else of the app shows, and no request goes to `/v1/`.
  - `theLayoutFollowsTheWidth`: `data-layout` is `one` in a phone project and `three` in a desktop one; with the viewport set to 800 by 900 it is `two`, and `sidebar` is not in the page.
  - `navigationPushesARouteAndKeepsNoWord`: a mark set on `window`; `nav-settings` clicked: the URL is `/settings`, the mark is still there (no load), and `history.state` equals `{ v: 1 }`; Back: `/stream`.

- [ ] **Step 2: Run** `npm run e2e -- e2e/pair.spec.ts`. Expected: FAIL (`pairIn` is not exported).

- [ ] **Step 3: Implement `pairIn`** and the worker fixture's pairing. No product file changes in this task; a test that fails for the product's sake names a gap, which is fixed in the file of Tasks 18 to 21 that owns it, with that task's own unit test extended first, and named in the result.

- [ ] **Step 4: Run** `npm run e2e`. Expected: PASS in the four projects.

- [ ] **Step 5: Commit**: subject `web: pairing with no one at the terminal, and the first sync, in WebKit and Chromium`; paths `web/e2e/fixtures.ts web/e2e/pair.spec.ts` (and any product file Step 3 named, with its test).

### Task 24: Spike S1: the key survives, and hera's own verification accepts its signature

**Files:**
- Test: `e2e/spikes/s1-key.spec.ts`
- Modify: `README.md` ("Spikes", S1's row)

**Interfaces:**
- Consumes: Task 22's harness (`fresh`, `verifyRaw`, `readEnv`); C12's S1 base.
- Produces: S1's result, written into `README.md`.

The spike tests the browsers, not the client: it uses no code of `src/`, a database of its own, `spike-s1`, and plain `page.evaluate`. Each test runs in the two engines; the phone projects skip this file (`test.skip` by the project's name), since the viewport changes nothing here.

- [ ] **Step 1: Write the spike.**
  - `aNonExtractableKeySurvivesAReloadAndARelaunchAndHeraVerifiesIt`: a persistent context on a directory the test keeps. On `/`: `isSecureContext` is true. In the page: `crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign"])`; the private key put into `spike-s1`; the public point exported `raw`, as hex. The page reloaded: the key read back, `extractable` false, and S1's signature base (C12's five lines, 285 bytes) signed; `verifyRaw(point, signature, base)` is `true`. The context closed and launched again on the same directory: read and signed again; `verifyRaw` is `true` again, and `false` for the same signature over the base with `POST` replaced by `PUT`.
  - `webLocksAndBroadcastChannelWorkBetweenTwoPages`: two pages of one context. The first holds the lock `spike` (a request whose callback awaits a promise the test resolves later); the second asks for it with `ifAvailable: true` and is given `null`; the first lets go; the second is then given the lock. A `BroadcastChannel` named `spike`: a message posted in the second reaches the first within 1 s.

- [ ] **Step 2: Run** `npm run e2e -- e2e/spikes/s1-key.spec.ts`. Expected: PASS in `webkit-desktop` and `chromium-desktop`. A failure is the spike's finding, not a test to mend: record it and follow section 13's column "If it fails" (loopback not a secure context in an engine: say so, and that the plan's origin would become `http://localhost`; a `CryptoKey` that cannot be stored or does not survive: stop, this is John's; no Web Locks in an engine: say so). In each case stop and report before any other task.

- [ ] **Step 3: `README.md`**: S1's row: for each engine, with its version as Playwright reports it, what held (secure context on loopback; non-extractable key stored, after a reload, after a relaunch; `verify_raw` accepted; Web Locks; BroadcastChannel), that nixpkgs' browsers ran on hera, and the date.

- [ ] **Step 4: Commit**: subject `web: spike S1: a non-extractable key survives reload and relaunch, and verify_raw accepts it`; paths `web/e2e/spikes/s1-key.spec.ts web/README.md`.

### Task 25: Spike S2 on loopback: frames one by one, abort, the idle watchdog

**Files:**
- Test: `e2e/spikes/s2-stream.spec.ts`
- Modify: `README.md` ("Spikes", S2's row and "S2 on staging")

**Interfaces:**
- Consumes: Tasks 22 and 23 (`profile`, `page`, `fresh`, `pairIn`, `pauseGateway`, `resumeGateway`); G9.
- Produces: S2's result, and the runbook rows for staging.

The first two tests read the stream themselves, inside the page, so that what they measure is the browser and the gateway and not the client: a script given to `page.evaluate` opens the database `inbox`, takes the record `active` of the store `key` (the page's own scripts may use the key; they cannot read it), signs `GET /v1/stream?after=<the cursor the store "cache" holds>` by C4 with `crypto.subtle`, and reads the body with a reader, pushing the time (`Date.now()`) and the text of each chunk onto a list on `window`. Desktop projects only.

- [ ] **Step 1: Write the spike.**
  - `framesArriveOneByOneWithinASecond`: with the page's own reader open, the test pairs a second browser (`pairIn(fresh, ...)`), noting `Date.now()` when the response to its `POST /v1/pair` arrives and when the terminal prints `paired`. The reader's list then holds a chunk with `event: roster` no more than 1,000 ms after the first time, and another, a separate chunk, no more than 1,000 ms after the second. And two chunks that are keepalive comments arrive between 14 s and 16 s apart, each a chunk of its own.
  - `anAbortEndsTheStream`: the page aborts its request: the reader's `read()` rejects with an `AbortError` within 1 s, and no chunk follows.
  - `theClientSeesAStreamGoSilent`: the worker's page, `live`. `pauseGateway()`. `freshness` still has `data-state="live"` 25 s later; within 50 s of the pause it has left `live`, and its text starts `Offline`. `resumeGateway()` (in a `finally`, whatever happened): within 45 s it is `live` again.

- [ ] **Step 2: Run** `npm run e2e -- e2e/spikes/s2-stream.spec.ts`. Expected: PASS in the two desktop projects. A failure is the spike's finding: frames batched on loopback, or no streamed body in an engine, is section 13's "If it fails" (say so; the fallback of a sync every 5 s in that engine is a decision for the coordinator and John, and no task builds it). Stop and report.

- [ ] **Step 3: `README.md`**: S2's row, for each engine: the two delays measured, the keepalive gap, the abort, and the seconds after the pause at which the line left `live`. Under "S2 on staging", the rows John runs once `inbox-dev.vulcan.lan` is up (D12), since the two nginx hops are not a test's target: (1) the page, paired with staging, reads Live with its count of seconds, and the count never passes 16 in two minutes (a keepalive every 15 s arrives unbuffered); (2) it never reads `Offline` in those two minutes (no hop cuts the stream); (3) a second browser paired at the terminal makes no difference to the first's line within the same second (a frame is not held back); (4) after `nginx -s reload` on Vulcan, the line reads `Offline` and then `Live` again within a minute. The README is ASCII, so it names the line by its words and does not quote its middle dot.

- [ ] **Step 4: Commit**: subject `web: spike S2 on loopback: frames one by one, abort, and the client's 45 s watchdog against a stopped gateway`; paths `web/e2e/spikes/s2-stream.spec.ts web/README.md`.

### Task 26: Spike S4 and the policy on the shell: a worker registered through the one policy, P2 and P5 in the browser

**Files:**
- Create: `src/sw.ts`
- Modify: `vite.config.ts` (the worker's entry), `tsconfig.core.json` (`include` gains `src/sw.ts`), `src/main.tsx` (the registration), `test/policy/scan.ts`, `test/policy/sources.test.ts`, `test/policy/bundle.test.ts`
- Test: `e2e/spikes/s4-policy.spec.ts`, `e2e/policy.spec.ts`
- Modify: `README.md` ("Spikes", S4's row)

**Interfaces:**
- Consumes: `makeInboxPolicy` (Task 19); `stamp`'s rule for `/sw.js` (Task 1); Tasks 22 and 23; G2 (`/sw.js`), G3.
- Produces:
  - `src/sw.ts`: a worker that only installs. It imports nothing; it holds `const BUNDLE = "__INBOX_BUNDLE_ID__"`, and its `install` listener waits on `caches.open("inbox-" + BUNDLE)`, the cache 9.2 names, into which this plan puts nothing. It has no `fetch`, `push` or `message` listener. W5 replaces it.
  - The build's second entry: `rollupOptions.input` gains `sw: "src/sw.ts"`, and `output.entryFileNames` names that entry `sw.js` at the root and every other `assets/[name]-[hash].js`, flat as before (G8).
  - The registration, in `main.tsx`, after `app.start`: where `navigator.serviceWorker` exists, `navigator.serviceWorker.register(policy.scriptUrl() as unknown as string, { scope: "/" })`, its rejection caught and dropped. This is the one `as unknown as` under `src` (the DOM's types take a string where Trusted Types hand over a `TrustedScriptURL`), and the page never passes a URL of its own making.
  - `scanWorker(file: string, text: string): Finding[]` in `scan.ts`: for `src/sw.ts`, any `import` or `export ... from` but one from `./core/push` (rule `worker-import`, P8), and the words `indexedDB` and `/v1/` (rule `worker-reach`).

- [ ] **Step 1: Write the failing unit tests.** In `sources.test.ts`: `theWorkerImportsNothingOfCoreButThePushCheck` (`scanWorker` on `import { x } from "./core/digest";` and on `import "./core/wire/item";`: one finding each; on `import { checkPush } from "./core/push";`: none; on `indexedDB.open("inbox")` and on `fetch("/v1/sync")`: one each), and the real scan of `src/sw.ts` added to `the sources are clean`. In `bundle.test.ts`: the `.js` files are now exactly one under `assets/` and `sw.js`; `sw.js` holds `build.bundle` once or more and no token; `build.files` still leaves `sw.js` out; the `innerHTML` count over all the JavaScript is still `PREACT_INNER_HTML`.

- [ ] **Step 2: Run** `npm test -- test/policy`. Expected: FAIL (no `scanWorker`; no `sw.js` in the build).

- [ ] **Step 3: Implement** `sw.ts`, the entry, the registration and `scanWorker`. In `sw.ts` the worker's scope is typed by a module-scoped `declare const self: ServiceWorkerGlobalScope;` after an `export {};`, with no cast.

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS; `dist/sw.js` exists, and `grep -c __INBOX_BUNDLE_ID__ dist/sw.js` prints `0`.

- [ ] **Step 5: Write the spike and the policy's tests.**

`e2e/spikes/s4-policy.spec.ts`, desktop projects, on the worker's paired page, with `hasTT = await page.evaluate(() => "trustedTypes" in globalThis)` noted for the README:
  - `theRealBundleMountsWithNoViolation`: `/stream`, then `/settings` by its entry, then a reload: `guard.violations`, `guard.foreign` and `guard.errors` are all empty, and `freshness` is `live`.
  - `aStringSinkThrows`: `page.evaluate` of an assignment to `innerHTML` on an element it made and never attached, returning the error's name or `assigned`. In Chromium: `TypeError`. In WebKit: `TypeError` when `hasTT`, and otherwise the result is recorded for the README and the test asserts only that `hasTT` is false. The test then empties `guard.violations`, having asserted that it holds the one report where the engine enforces.
  - `evalAndAnInjectedScriptDoNotRun`, in both engines: `eval("1")` throws; a `script` element whose text sets a mark on `window`, appended to the head, sets none (it throws where Trusted Types guard the text, and is refused by `script-src 'self'` otherwise). The violations it caused are asserted and emptied.
  - `theWorkerRegistersThroughTheOnePolicy`: `navigator.serviceWorker.ready` resolves within 30 s; its `active.scriptURL` is the origin and `/sw.js`, its `scope` the origin and `/`; `caches.keys()` is exactly `["inbox-" + bundle]`. Where `hasTT`: `trustedTypes.createPolicy("other", {})` throws (the header allows one name), `trustedTypes.createPolicy("inbox", {})` throws (the page made it first), and `navigator.serviceWorker.register("/sw.js")` with a plain string throws a `TypeError` (the sink is guarded, so the registration that worked went through the policy).

`e2e/policy.spec.ts`, all four projects:
  - `thePageAsksNothingOfAnotherOrigin` (P5): every request the page makes while it loads, opens Settings, goes back and reloads has the gateway's origin; none is `data:` or `blob:`.
  - `everyRouteOfTheShellRunsUnderThePolicyWithNoViolation` (P2): for `/stream`, `/history`, `/fleet`, `/health`, `/settings` and `/item/0000000000000000`: the navigation's response carries `content-security-policy` with `require-trusted-types-for 'script'` and `trusted-types inbox`, and after the page settles the guard's three lists are empty.
  - `anInnerHtmlAssignmentIsRefusedWhereTheEngineHasTrustedTypes` (P2): as the spike's second test, in every project.
  - `nothingIsWrittenOutsideTheOneDatabase` (7.3): `localStorage.length` and `sessionStorage.length` are 0, `document.cookie` is empty, `indexedDB.databases()` names `inbox` and no other, and the cache storage holds `inbox-<bundle>` alone, which is empty.
  - `theUrlTheTitleAndTheStateHoldNoWord` (P9, for the shell): on each route, `location.pathname` is a route's path, `document.title` matches `/^Inbox( \(\d+\))?$/`, and `history.state` is `null` or `{ v: 1 }`.

- [ ] **Step 6: Run** `npm run e2e`. Expected: PASS in the four projects, every earlier spec included, now with a worker registered. A WebKit that refuses the `trusted-types` directive itself, or does not register the worker, is section 13's "If it fails" for S4: record what it did, change nothing in the header (that is the gateway's, and dropping a directive for one engine is a decision, not a task's choice), and report.

- [ ] **Step 7: `README.md`**: S4's row, for each engine: whether the page mounts with no violation, whether Trusted Types exist and enforce (`hasTT`, and what the assignment did), that `eval` and an injected script did not run, and whether the worker registered through the policy; the date.

- [ ] **Step 8: Commit**: subject `web: spike S4 and the policy on the shell: a worker through the one policy, P2 and P5 in both engines`; paths `web/src/sw.ts web/src/main.tsx web/vite.config.ts web/tsconfig.core.json web/test/policy web/e2e/spikes/s4-policy.spec.ts web/e2e/policy.spec.ts web/README.md`.

---

## Appendix A: the lines this plan's code composes

Every member of `src/core/lines.ts` after this plan. "Lines.swift" means the member of that name in `app/AgentInboxCore/Sources/AgentInboxCore/Lines.swift`, carried letter for letter (the native app's approved lines, which J17's parity keeps).

| Member | Text | Source |
|---|---|---|
| `live(n)` | `Live \u00B7 synced {n} s ago` | C11.7, C10.2 |
| `offline(time)` | `Offline \u00B7 last synced {time}`; `Offline` alone before any sync | C11.7, C10.2; the bare form is Lines.swift's `offline(lastSynced:)` |
| `clockDiffers` | `This device's clock differs from hera's by more than a minute.` | the design, 7.4 |
| `notPaired` | `This browser is not paired.` | the design, 5.3 |
| `pairThisBrowser` | `Pair this browser` | the design, 5.2 step 3 |
| `confirmOnHera(code)` | `Confirm on hera: {code}`, the code as `239 620` | C11.7; the design, 5.2 step 5 |
| `pairingCodesDiffer` | `Pairing failed: codes differ` | C11.7 |
| `pairingLapsed` | `Pairing lapsed: run agent-inbox pair again.` | the design, 5.2 |
| `replacePairing` | `Replace this browser's pairing?` | the design, 5.2 |
| `pasteHint` | `Paste the pairing link from agent-inbox pair on hera.` | C11.7; the design, 5.2 |
| `notAPairingLink` | `Not a pairing link.` | C11.7 |
| `pairingHeraDidNotAnswer` | `Pairing failed: hera did not answer` | Lines.swift |
| `pairingKeysUnusable` | `Pairing failed: this device's keys could not be used` | Lines.swift |
| `replace`, `cancel` | `Replace`, `Cancel` | Lines.swift |
| `storagePersistent` | `Storage: persistent` | the design, 5.4 |
| `storageMayClear` | `Storage: the browser may clear it, and this browser would then be paired again` | the design, 5.4 |
| `thisDevice`, `id`, `sigKey`, `build` | `This device`, `Id`, `sig`, `Build` | Lines.swift |
| `inbox`, `read`, `fleet`, `health`, `settings` | `Inbox`, `Read`, `Fleet`, `Health`, `Settings` | Lines.swift (`Inbox` is `inboxTitle`'s word) |
| `documentTitle(n)` | `Inbox`, and `Inbox ({n})` for a count above 0 | the design, section 8 (E16) |
| `positronItem` | `Positron item` | the design, section 8 (E16) |
| `notSentHeraRefused(status)` | `Not sent: hera refused ({status})` | Lines.swift |
| `storeCouldNotBeRead` | `Store could not be read.` | Lines.swift |
| `itemsCouldNotBeRead(n)` | `1 item could not be read`, `{n} items could not be read` | Lines.swift |

Lines shown as hera composed them, through no member: every refusal's `error.reason` (C11.1), among them `Pairing code invalid or expired: run agent-inbox pair again.` and `Confirm the code on hera.`.

The design's own lines above are not yet in the contracts' C11.7, which the design says they join (7.4). That amendment is one documentation commit for the coordinator once both streams have merged; no task of this plan edits the contracts, which the gateway stream is editing.

## Appendix B: what this plan leaves to the plans after it

Presence (`net/presence.ts`) and its report when the page is hidden; the outbox; the audit chain, the journal, the roster watch and the device alarms (the engine hands each page's `audit` to its change, and takes `auditAfter`, for that plan); the stream's rows, the item screens, answering, the `Shown<Item>` type and the copies; Markdown and `links.ts`; chat; the fleet; history; Health and the rest of Settings; the key map; the manifest, the icons, the real service worker, updates and the Badging API; web push; the read by tag behind `/item/<tag>`, which this plan routes and leaves an empty pane; the Positron purge on `pagehide`; the 7.8 coordinations; the second tsconfig for a worker that imports `core/push`.

## Order with the other plans

- **The gateway stream** is planned from the same design and built beside this plan. Tasks 1 to 21 depend on nothing of it. Tasks 22 to 26 run only once G1 to G9 are merged into this branch; the table "What this plan needs from the gateway stream" is the interface, and the contracts as that stream amends them are its authority.
- **Three places are settled against that stream's text when it exists**, each by the task named: vector P2 (Task 11), the web pairing body's keys (Task 14, which states that stream's form), and `build.json`'s form (G8, which Task 1's `stamp` enforces and tests).
- **Where the design and the Swift reference differ**, the design is built, and the ledger notes each: the watchdog is 45 s, not the native 60 s (7.4); a resync reads the open items and no history (7.3); the line reads live only in the state `live`, where the native line read live from a successful sync on (7.4); `counts` and `health` frames are never stored, where the native store kept them (7.4); a pairing that is not confirmed in 600 s reads `Pairing lapsed: run agent-inbox pair again.`, where the native app showed `pair_code_invalid`'s line (5.2); the title is `Inbox (9)`, where the native title was `Inbox 44 \u00B7 11 on clio` (section 8); nothing of the gateway's `env` or name is checked at pairing (5.5); every new pairing wipes the stores at its commit (E4), where the native app kept them for the same gateway.
- **Readings this plan made where the design is silent**, each the coordinator's to reverse: the new key is staged in a pending slot beside the active one, and the stores are wiped at the commit, not at the tap (5.2 says a replacing pairing wipes, not when); the pending record keeps the six digits and the time of the POST (Task 12); the cache is confirmed as a whole by a sync that reaches `head`, and a cache older than 7 days is emptied with its cursor (Task 13); a count of 0 reads `Inbox` (Task 5); a pasted link must be of the page's own origin (Task 18); the pairing's wait takes a 410 `resync` as proof that the device is active, as it takes a 200 (Task 18).
- **`@types/node`** is a development dependency by the coordinator's ruling of 2026-11-16, beyond the design's list (7.1, E13): the tests and the end-to-end support are TypeScript on Node's own modules, and Task 3's scan keeps Node out of `src`.

## Coverage: the design's sections, and the task that builds each part this plan owns

| The design | Task |
|---|---|
| 5.1 the key | 12 |
| 5.2 pairing, step by step; the paste field; the failures; the comparison code | 11, 14 (the body), 18, 21, 23 |
| 5.3 a lost key and revocation, as the page sees them | 17, 20, 23 |
| 5.4 storage persistence | 20, 21, 23 |
| 6.1 P1 | 2, 3, 26 |
| 6.1 P2 | 19, 26 |
| 6.1 P3 (the one `href`), P5, P7, P10 | 3; 2, 22, 26; 1; 1 |
| 6.1 P8, as far as a worker exists | 26 |
| 6.1 P9, for the shell | 19, 23, 26 |
| 6.1 the build's rules (no inline script, no `data:`, no polyfill, no source map), E28 | 1, 2 |
| 7.1 the layout and the stack | 1 |
| 7.2 `wire/` | 4, 7, 9 |
| 7.2 `canonical.ts`, `digest.ts`; 7.6 items 2, 3 and 5 | 6, 8, 3 |
| 7.2 `crypto/` | 10, 11, 12 |
| 7.2 `net/endpoints.ts`, `client.ts` | 14 |
| 7.2 `net/sse.ts`, `stream.ts`, `reconnect.ts`, `sync.ts`; 7.4 | 15, 16, 17 |
| 7.2 `store/db.ts`, `cache.ts`, `settings.ts`; 7.3 | 12, 13 |
| 7.2 `lines.ts`, for these parts | 5 |
| 7.2 `app/`: the wiring, the pairing flow, the routes | 18, 19, 20 |
| section 8: the unpaired and pairing screens; the routes and what a browser may keep; the three widths; this device | 19, 21, 23 |
| 9.3 the bundle id and `build.json` | 1, 2 |
| section 11: Vitest's layer; Playwright's four projects, the setup, the pairing with no one at the terminal | every task; 22, 23 |
| section 11: the copy rule carried | 3 |
| 12.1 the scripts; 12.4 the browsers | 1; 22 |
| section 13: spikes S1, S2 on loopback, S4 | 24, 25, 26 |
| section 13: S2 through the two hops | 25 (a runbook row) |
| 7.2's port ledger | begun in 1, a row in every task that translates |
