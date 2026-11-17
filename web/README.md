# The agent inbox, web client

## What this is

The web client of the design (`docs/superpowers/specs/2026-11-16-agent-inbox-web-app-design.md`):
TypeScript and Preact, built by Vite into `dist/`. The gateway serves the built
files itself, under the real origin and the real headers. Nothing else serves
them: there is no development server and no preview server.

## Set up

```sh
cd web && npm install --ignore-scripts
```

Once. It installs what `package-lock.json` names, and nothing else installs
anything: no other `npm install`, no `npm update`, no `npx` of a package that
is not installed. `.npmrc` holds `ignore-scripts=true`, so no package's install
script ever runs.

The lockfile is committed and is what makes the install work. npm 10.9.9,
hera's own, cannot resolve the pinned set from `package.json` alone: it stops
with `Cannot read properties of null (reading 'edgesOut')`, a fault in its
resolver and no refusal of a peer range. So the lockfile was resolved once
with npm 11.19.0, the npm beside Node 24.20.0 and Node 24.21.0 in hera's nix
store (`npm install --ignore-scripts --package-lock-only`), and is in the form
npm 10.9.9 left it in after its own install over it. Those two steps, in that
order, gave this lockfile on 2026-11-16, byte for byte. Only the nine pins are
exact: every other entry was chosen from a range, so on a later day the same
steps may choose newer versions and give another file. A change of a pin,
which is the coordinator's to allow, needs the two steps again: npm 10.9.9
alone cannot make the lockfile anew.

## Build

```sh
npm run build     # type checks, vite build, then the stamp
npm run watch     # vite build --watch, stamped after each rebuild
```

`npm run build` checks the types of the whole project, then of `src/core`
alone against the library without the DOM, builds, and ends with the line
`stamped <64 hex>`. That value is the bundle id: the SHA-256 over the sorted
lines of each emitted file's path and hash. `scripts/stamp.mjs` writes it into
`dist/build.json` and in place of the token `__INBOX_BUNDLE_ID__` in
`dist/index.html`. The gateway serves `web/dist`; in development it looks each
file up as it is asked, so a rebuild shows at the next reload.

The build is one build: it sets `NODE_ENV` to `production` itself and refuses
any mode but production's, so the bundle and its id are the same whatever the
caller's environment holds. It looks again once Vite has resolved it: where
`VITE_USER_NODE_ENV`, or a `NODE_ENV` line of an env file, would turn it into
a development build, it ends with `the build has one mode, production` and
builds nothing.

The stamp refuses what the gateway's production start refuses (`load_bundle`
in `gateway/agent_inbox/api/static.py`) and lists what the gateway serves: a
file whose name is out of the gateway's form stops it, and so does a link,
which the gateway would serve outside the id. One difference stands for now.
A production gateway does not start without `/sw.js` and
`/manifest.webmanifest`, and this build makes neither yet: the worker and the
manifest are later plans'. Until then the stamp writes
`not yet whole: a production gateway asks also for ...` before its last line,
and `dist` is the development gateway's alone. `OWED` in `scripts/stamp.mjs`
names the two; a name leaves it in the commit that first builds its file, and
from then on a build without that file is not stamped.

What the page is at this point: the shell. It makes the Trusted Types policy
first, opens its database, pairs (from the link's fragment, or from the link
or the code pasted into the unpaired screen's field), syncs while it is
visible, and shows the freshness line and, under Settings, the block of this
device: its id, its key's fingerprint, the storage line and the build. The
frame has its three layouts by the window's width and its five entries, and
its panes are empty until the stream plan.

## Unit tests

```sh
npm test                      # the whole suite, in Node
npm test -- <path>            # one file
```

### The gateway's bytes, as fixtures

Two files under `test/fixtures/` hold what the gateway's own Python writes,
so that the suite compares the client with the gateway and not with itself:

- `canonical_differential.json`: about three hundred stress values, each with
  the bytes of the gateway's `canonical_json` (C5.2) in hex, or its refusal.
  `test/core/canonical.test.ts` holds `canonicalBytes` to them.
- `digest_differential.json`: every wire sample that is an item, and about
  three hundred changes to them, each with the bytes of the gateway's
  `display_doc` (C5.1) and their digest, or its refusal.
  `test/core/digest.test.ts` holds `digestDocument` and `digestOfItem` to
  them. The gateway is the judge of what a digest covers: where a row and the
  client differ, the client is wrong.

Each is made by a script beside the tests' other helpers, run by hand from the
repository's root with the gateway's own interpreter, and committed:

```sh
PYTHONPATH=gateway gateway/.venv/bin/python web/test/support/canonical_differential.py
PYTHONPATH=gateway gateway/.venv/bin/python web/test/support/digest_differential.py
```

Run the first again when `gateway/agent_inbox/canonical.py` changes, and the
second when `display_doc` in `gateway/agent_inbox/model.py`, `canonical.py` or
a wire sample changes. A run that changes nothing writes the same file. The
scripts are test tooling: they are no part of the bundle, nothing under `src`
knows of them, the first reads no file, and the second reads the samples of
`test/fixtures/wire` and nothing else. `npm test` runs neither, and needs no
Python.

## End-to-end tests

Task 22 fills this section.

## Spikes

| Spike | Must show | Result | Date |
|---|---|---|---|
| S1 | In Playwright's WebKit and Chromium on `http://127.0.0.1:<port>`: a non-extractable P-256 key is made, stored in IndexedDB, survives a reload and a relaunch of a persistent context, and signs vector S1's base so that `verify_raw` accepts it; Web Locks and `BroadcastChannel` work between two pages. Also: nixpkgs' browsers run on hera | | |
| S2 | The stream read by a signed `fetch`: frames arrive one by one within a second; an abort ends it; a body idle for 45 s is seen. Then the same through the staging name | | |
| S4 | The policy of 6.1 with the pinned Preact's production bundle: the page mounts in both engines with no violation; an `innerHTML` assignment throws in Chromium; the worker registers through the `inbox` policy | | |
| S5 | In Playwright's WebKit and Chromium, on a page the test wrote, with no gateway (`sh scripts/engines.sh`): `light-dark()` follows `color-scheme` under the system's scheme and under `data-theme` on the root; a translucent colour and a `color-mix()` compute; a modal dialog's backdrop inherits a token of the root; `dvh`, `env(safe-area-inset-bottom)` and `overscroll-behavior: contain` are taken | WebKit 27.2: all seven held. Chromium 156.0.8078.4: all seven held. Both are nixpkgs' browsers under `@playwright/test` 1.64.1, headless. The form taken is A: `tokens.css` writes each colour once, as `light-dark(<light>, <dark>)`, and `data-theme` changes `color-scheme` alone. A mixed colour is serialized as `color(srgb r g b)`, its channels from 0 to 1, and never as `rgb()`: `color-mix(in srgb, rgb(255 102 115) 12%, rgb(10 11 14))` computed to `color(srgb 0.15451 0.085961 0.102431)` in WebKit and to `color(srgb 0.15451 0.0859608 0.102431)` in Chromium. A translucent token computed to `rgba(246, 181, 69, 0.22)`. A custom property keeps its text, `light-dark(` included, and a `background-color` made of it computes to a plain `rgb()`: the page's colour is read from a background, never from the property. The backdrop read the root's `--scrim` as `rgba(0, 0, 0, 0.45)`, so the scrim's token stays on the root | 2026-11-16 |

### S2 on staging

### S5 on John's devices

The engines above are Playwright's own builds. This row is the runbook's, read
on the device itself.

| Device | Must show | Result | Date |
|---|---|---|---|
| iOS Safari 17.5 or later | The page is drawn in the system's scheme, light and dark, and in the chosen one when the theme is set to Light or to Dark against the system | | |

## Rules

These bind every later change. The plan's Global Constraints
(`docs/superpowers/plans/2026-11-16-web-client-foundation.md`) hold them whole.

- **The dependency list is fixed.** Run-time: `preact` and `@preact/signals`.
  Development: `typescript`, `vite`, `@preact/preset-vite`, `vitest`,
  `@playwright/test`, `fake-indexeddb` and `@types/node`. Every version is
  pinned exactly. Never `--force` and never `--legacy-peer-deps`. A file under
  `src` imports `preact`, `preact/hooks`, `preact/jsx-runtime`,
  `@preact/signals` and relative paths, and nothing else: what a source file
  imports is what the bundle holds, whichever list names the package.
- **A file under `src` is `.ts`, `.tsx` or `.css`.** The scans read those
  kinds and no other, and the build would bundle a `.js` or `.mts` file
  unread: a file of another kind is a finding. `allowJs` stays on for
  `scripts/stamp.mjs` alone, which the configuration and two tests import.
- **No HTML from strings, anywhere**: none of `innerHTML`, `outerHTML`,
  `insertAdjacentHTML`, `dangerouslySetInnerHTML`, `document.write`,
  `DOMParser`, `createContextualFragment`, `srcdoc`, `eval`, `new Function`, a
  string given to `setTimeout` or `setInterval`, `setHTMLUnsafe`,
  `parseHTMLUnsafe`, `execCommand`. No dynamic `import()`. No `style`
  attribute and no `style` prop: classes only, so no `setAttribute` with
  `style` or a handler's name, no `cssText`, no assignment to an element's
  `.style`, and no spread onto an element of an object that is not written out
  there. An `href` is assigned, as a member or by `setAttribute`, in the one
  file that holds the link rule.
- **Nothing a session or John wrote in the title, a URL or `history.state`.**
  `document.title` is assigned in `src/ui/App.tsx` alone. `pushState` and
  `replaceState` are called in `src/core/app/routes.ts` alone, through
  `pushRoute` and `replaceWithPath`, which the shell hands the browser's
  history.
- **The served digest is read once.** The name `display_digest` stands in
  `src/core/digest.ts`, for its one comparison, and in the item's decoder, and
  nowhere else under `src`: an answer carries the digest the page computed.
- **`src/core` has no DOM.** No file under it imports a bare module specifier
  or names `document` or `window`; it compiles under `tsconfig.core.json`. No
  file under `src` imports a `node:` module or names `process`, `Buffer` or
  another of Node's own globals, and none names `localStorage`,
  `sessionStorage` or a cookie.
- **ASCII only**: bytes 0x20 to 0x7E and LF in every file, no TAB and no CR. A
  character outside ASCII is written as an escape. The fixture files copied
  byte for byte under `test/fixtures/` are the one exception.
- **Every line John reads** is a member of `src/core/lines.ts`. No task
  invents a line, and lines the gateway composed are shown as they stand. In
  `src/ui` no text with a letter stands among an element's children, and no
  string literal is a child in braces, behind a condition or not. No literal
  stands anywhere in the value of `aria-label`, `title`, `placeholder`, `alt`
  or `label` but as the operand of a comparison, none is assigned to a member
  of one of those names, and none is given to one of them, or to `children`,
  by an object spread onto a tag.
