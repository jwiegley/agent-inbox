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
`dist/index.html` and in `dist/sw.js`. The gateway serves `web/dist`; in
development it looks each file up as it is asked, so a rebuild shows at the
next reload.

The build has two entries: the page, whose files lie flat under
`dist/assets/` with a hash in each name, and the worker, `src/sw.ts`, which
is emitted as `dist/sw.js` at the root, under that one name, since a worker's
scope is the directory it is served from. The worker imports nothing but its
own files under `src/sw/` and the push payload's check, so `sw.js` is one
script that loads no other, and its types are checked with `src/core`,
against the library of a worker.

The build is one build: it sets `NODE_ENV` to `production` itself and refuses
any mode but production's, so the bundle and its id are the same whatever the
caller's environment holds. It looks again once Vite has resolved it: where
`VITE_USER_NODE_ENV`, or a `NODE_ENV` line of an env file, would turn it into
a development build, it ends with `the build has one mode, production` and
builds nothing.

The stamp refuses what the gateway's production start refuses (`load_bundle`
in `gateway/agent_inbox/api/static.py`) and lists what the gateway serves: a
file whose name is out of the gateway's form stops it, and so does a link,
which the gateway would serve outside the id. A production gateway does not
start without `/sw.js` and `/manifest.webmanifest`, and this build makes
both, so what it stamps is a bundle that a production gateway starts on, and
a build without either is not stamped. `OWED` in `scripts/stamp.mjs` named
what the build did not make yet, and names nothing now: the worker left it
when the build first made `/sw.js`, the manifest when
`public/manifest.webmanifest` was written. While a name stood there, the
stamp wrote `not yet whole: a production gateway asks also for <name>` before
its last line, and `dist` was the development gateway's alone.

### The manifest and the icons

`public/` holds the files the build copies into `dist/` as they stand, under
their own names, with no hash: `manifest.webmanifest` (the design's 9.1:
seven fields and no colour, since the bar's two colours are the index's two
`theme-color` metas) and the four icons under `icons/`, which are 192, 512, a
maskable 512 and the 180-pixel touch icon. The index links the manifest, the
touch icon and, since the parity pass's Task 29, the tab's icon
(`<link rel="icon" href="/icons/icon-192.png">`, the manifest's 192-pixel
one), and nothing else; the gateway serves each by a route of its own,
`no-cache`, and all five files stand in `build.json`'s `files`, so the bundle
id covers them. Without the third link a whole browser asked for
`/favicon.ico` at every load, which hera serves under no route and answered
401 (below, "The installed app, the worker's rules and the app with no
network").

The icons are the look layer's `mark` (`src/ui/icons.ts`), drawn in the
tokens' two page colours by a script of the project's own, which needs
nothing but Node:

```sh
node scripts/make-icons.mjs     # writes public/icons/*.png, prints `drew 4 icons`
```

They are drawn once and committed: nothing draws them at build time. Run the
script again only when the mark, the stroke or the two page colours change,
and commit what it wrote. `test/icons.test.ts` holds the committed files to
what the script draws, pixel for pixel, and the script's shapes and colours
to the mark and the tokens, so a change of either that is not drawn again
fails the suite. The files are compared by their pixels, since another
version of zlib may deflate the same rows into other bytes.

In a browser, `e2e/smoke.spec.ts` holds the five to the gateway in each of
the four projects: the served page links the two, the gateway answers each
of the five with 200, the type of its extension and `no-cache`, the manifest
is 9.1's, the page itself decodes every icon as a picture of its size under
the policy, and Chromium reads the manifest through the page's own link and
finds no fault in it (WebKit's driver offers no such reading).

What the page is at this point: the shell. It makes the Trusted Types policy
first, opens its database, pairs (from the link's fragment, or from the link
or the code pasted into the unpaired screen's field), syncs while it is
visible, and shows the freshness line and, at the foot of Health, the block of
this device: its id, its key's fingerprint, the storage line and the build
(Settings, whose own screen stands in the detail on its route, keeps the
storage line alone of them). On a paired
page the whole freshness line is the control that opens Health, one anchor to
Health's path as tall as a control, with the count of the device's alarms
that stand in `data-alarms` and `ready` or `current` in `data-update`; on a
pairing screen it is a plain line and opens nothing. The
frame has its three layouts by the window's width and its five entries. Since
W2 the stream fills its list and an item's screen its detail (below, "W2: what
is built"); the other roots' panes were empty until their plans, and none is
now: the Fleet is W4's, and the History, Health and Settings are W5's (below,
"W4: what is built" and "W5 and W6: what is built"). Once it has
started it registers
its worker, through the policy: under the gateway's header the worker's URL
is a guarded sink, which takes the policy's own value and no string.

The worker is the design's 9.2 and 9.3, and 10.2's part "In the service
worker". `src/sw.ts` holds its listeners, each of which only hands its event
to a handler of `src/sw/handlers.ts`, or, for a push and a click on its
card, of `src/sw/push.ts`; which request is answered, and how, is `classify`
of `src/sw/rules.ts`.

- **Install.** It asks hera for `/build.json`, for the index (at `/`) and
  for each file the list names, each past the browser's own store
  (`no-store`). Only when all of them came with 200 and are this bundle's,
  the list by its id and the index by its `inbox-bundle` mark, does it make
  the cache `inbox-<bundle id>` and fill it: each file under its own path,
  the index under `/index.html`. An install that did not come whole puts
  nothing, and a put that fails takes the cache with it, so the cache is
  one bundle's files whole or it does not exist.
- **Activate.** It deletes every cache whose name is not this bundle's.
- **A request.** A navigation to a client route is answered with the
  network's index when that comes with 200 within 3 s, and with the cached
  index otherwise, the slow request aborted; with no cached index it is
  whatever the network gives. A file of the build is answered from the
  cache, and from the network where the cache lacks it. Every other
  request, each one under the API's prefix among them, is not answered at
  all and goes to the network as if no worker stood there.
- **Nothing is kept at run time.** No handler of a request puts anything
  into the cache or makes one, so the cache holds what install put and
  nothing hera served afterwards.
- **A message.** `{"t":"skipWaiting","bundle":"<64 hex>"}` from a page makes
  a waiting worker take over (9.3) where the bundle named is the worker's
  own, the one it was built with, and nothing where it names another or
  none (the parity pass's Task 29: the page cannot tell whose bundle the
  worker that waits is of, and the worker can). The worker does not skip its
  wait by itself and takes no page that it did not load.
- **A push.** Its data is a payload only when `checkPush` of
  `src/core/pushPayload.ts` took all of it: a text of at most 4,096
  characters that is an object of the nine keys of C7.10, each in its form,
  whose `path` is exactly `/stream` or `/item/` and its own tag, as its kind
  has it. The card is then the payload's title (`Agent inbox` where that is
  empty, a Positron item's), its body and its tag, silent for the level
  `passive` and held on screen for `time-sensitive`, with the path as its
  data; and the app's badge is set from its count where the browser has one,
  cleared for 0. Every push shows a card, since a browser ends a subscription
  that pushes silently: a push that carries nothing, or anything else, shows
  `Agent inbox` and `Open it in the app to read it whole.` under the tag
  `inbox-unread`, opens the stream, and leaves the badge as it stood. Nothing
  of a payload that failed its check reaches a card.
- **A click on a card.** The card is closed. Its path is read again, and is
  the stream's unless it is one of the two forms. A window of the worker's
  origin, the focused one, else a visible one, else the first, is told
  `{"t":"open","path":<path>}` and focused; with no such window the path is
  opened in a new one. No address of a payload's making is ever opened.

## Unit tests

```sh
npm test                      # the whole suite, in Node
npm test -- <path>            # one file
```

The suite runs with eight workers, by the configuration (`maxWorkers` of
`vite.config.ts`, beside the 20 s a test may take) and by no flag. It ran
with four until 2026-12-04: at Vitest's own default, a worker for each
core, it failed by timeouts on a loaded machine, one to seven a run and
never the same tests. What starved it was the tests' own `settle`, which
waited for the garbage collector after every signed request
(`test/support/clock.ts`); with that gone the suite passes whole at every
count and takes some 20 s, and eight workers take most of what more workers
gain without taking the machine from whoever else builds on it. The 20 s
are not raised to hide a starved test: one that times out is run again
alone, and named with both outcomes.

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

```sh
AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e                           # all four projects
AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- --project=webkit-phone # one project
INBOX_E2E_NO_FLEET=1 npm run e2e                                     # without the fixture fleet
```

Playwright drives the built client, under the gateway's real headers, in
WebKit and in Chromium, headless always: the projects `webkit-phone` and
`chromium-phone` (390 by 844, with touch) and `webkit-desktop` and
`chromium-desktop` (1,440 by 900, without). Whatever follows `--` goes to
Playwright as it stands: a project, a file, `-g <words of a test's name>`.
One worker runs the tests one after another, since one gateway serves them
all.
This run collects neither the CSS spike (`e2e/spikes/s5-css.spec.ts`), which
has a configuration of its own and no gateway and is run by
`sh scripts/engines.sh`, nor anything under `e2e/gallery`, the gallery being a
test's entry and no spec. The CSS spike is this file's own, of the look's
CSS in the two engines; its file keeps the number it was first called by, and
it is not the design's S5, which is the link of a Home Assistant notification
on John's iPhone (below, "Spikes", where each has its row).

**The two router copies.** `AGENT_INBOX_DIALOG_COMMIT` names one of two
commits of the conductor's repository, and the suite is right for either:
`abe264a777681d92969d10dae91ef60ae1f66f46`, against which every spec was
first written, whose Health reads `R1 R2 R6 R8 Handover`; and
`01a6eb017f8efa90f23ce33d40b2a11ce0ceebcc`, the director's corrected answer
path, whose Health reads `R1 R2 R6 R8 (answers only) Handover`. Both carry
the handover, so no test skips at one that runs at the other. For the specs
they differ in one capability, C8.9's `no_then_chat`: the first copy takes
No, then chat, and the second does not, so that hera serves a permission
dialog's Chat disabled, under the reason `Answer at the terminal:
<title> on <host>` (C1.2; until J99 `Needs the pane for now`).
Four cases read the capability from a sync (`carriesNoThenChat` of
`e2e/support/chat.ts`) and hold either way: `row6NoThenChat`,
`row12TheSamePathsWithHeraUnreachable` and `row13TheKeys` of
`e2e/dialog.spec.ts`, and `theItemScreenReadsAsTheDesignDrawsIt` of
`e2e/item.spec.ts`. With the capability they are what they were: the
sheet, the strip's `No, then chat`, the pane's reply, the text kept in the
sheet while hera is out of reach, C opening the sheet, and the bar's `Chat
(No, then chat)`. Without it they assert what the app shows in that
place (`chatNeedsThePane` of `e2e/support/page.ts`): the button titled
`Chat` and no more, disabled and described by hera's reason, which stands
under it; a press of it and C opening no sheet and writing nothing; and
the dialog left standing in its pane. Row 6 then types nothing, which is one
typed operation fewer in each project than at the first commit. The second
commit's other changes have no case of their own: a reply after a hold that
followed a send is typed only where it names a message made after the hold
(C8.4), and `e2e/handover.spec.ts`, `e2e/zzz-handover-rows.spec.ts` and the
chat's specs run at it as they are; and its refusals `box_card` and
`pane_in_mode` (C8.2), which send an item back to open under lines the app
has, are provoked by no session of the fleet. Seen on 2026-11-20, each file
in a run of its own: every spec file at the second commit in
`chromium-desktop`, and what skips there in `chromium-phone`; the two files
that were changed, at the second commit in the four projects and at the
first in `chromium-desktop`.

**What a run starts, and removes.** `npm run e2e` is `scripts/e2e.sh`: it
builds the client (`npm run build`) and runs Playwright with `TMUX` removed.
The global setup (`e2e/global-setup.ts`) then makes a development gateway of
the run's own, as the gateway's README has it ("The web mode in development"):
a new state directory `/tmp/aiw-<random>`, whose `gateway.toml` says
`listen = "loopback"` and a port found free, `web_root`, the run's own copy
of the bundle, `push_contact` (below, "The bundle a run serves, and web
push") and `address_per_minute = 3000`, the run's own limit by address
(below, "The gateway's limit by address"); the fixture fleet, on the commit
of the conductor's repository that `AGENT_INBOX_DIALOG_COMMIT` names by its
full id (`approve-router <id>`, `dev-fleet up`, then `dev-fleet run` left
running), the same variable and the same commit as the gateway's own tests
marked `hera` take (`gateway/README.md`, "Set up and test"); and
`agent-inbox --env dev --state-dir <dir> serve`, awaited until
`/build.json` answers with the bundle just built. The approval reads the
conductor repository's git objects and writes nothing there. Without the
variable the setup refuses, naming it and `INBOX_E2E_NO_FLEET`; with
`INBOX_E2E_NO_FLEET=1` no fleet is started and no commit is asked for, which
serves the tests that need no fleet. The teardown stops `serve`, the fleet's fake push service and the fleet's loop (SIGTERM, then
SIGKILL after 10 s), brings the fleet's tmux server down and removes the
state directory, the browsers' profiles under it included. It reads the
run's file again before it stops anything, since a test may have started the
fleet again with a loop of its own (below, "The chat's harness"), and it
stops that one, by its process id and only while `ps` shows that process to
be this run's loop. In the same way it first stops the `serve` that the
file names then, which is another than the setup's once a test restarted
the gateway, and the fleet's fake Home Assistant where a test left one
running (below, "The specs that restart the gateway"): each by the process
id of the file and only while `ps -p` shows that process to be this run's
own, the `serve` by SIGTERM and the fake by SIGINT, with SIGKILL after 60 s.
After a run no
process of it is left and no `/tmp/aiw-*`: `pgrep -f 'aiw-'` prints nothing.

**What the teardown leaves for the acceptance run.** Where
`INBOX_ACCEPTANCE_OUT` names a directory, which is there already, the
teardown writes two files into it before it stops anything
(`leaveForAcceptance` of `e2e/global-teardown.ts`), and the acceptance run
reads those two and nothing else of a run: `run.json`, a copy of the run's
file as `readEnv()` reads it at that moment, whose process ids are the ones
the teardown is about to stop, the `serve` that a test restarted and a fake
Home Assistant left running among them (`servePid`, and `haPid` with
`haPort`, each `null` for none), since the copy is made from the one reading
that the stops go by; and `loop`, one line and a line feed, exactly
`alive <pid>` where `ps` shows the process that the run's file names to be
this run's loop, and exactly `gone <pid>` where it does not, which is
`gone 0` for a run with no fleet. No other value is written. A write that
fails, a directory that is not there among them, is told on stderr, `the
teardown could not leave the acceptance run's two files in <directory>:
<error>`, and stops no teardown. Without the variable nothing is written.
`theTeardownsTwoFilesAreACopyOfTheRunsFileAndTheLoopsOneLine` of
`e2e/chat-harness.spec.ts` calls that function with a directory of its own,
with the loop running and with it ended. Seen on 2026-11-23 through the
teardown itself, in three short runs: `alive <pid>` after a run with the
fleet, `gone 0` after one without, and the line on stderr for a directory
that was not there, the state directory removed all the same.

**The bundle a run serves, and web push.** The setup copies `dist` whole to
`<state directory>/web` and names that directory to the gateway as its
`web_root`: the development gateway looks each file up as it is asked, so a
test serves another bundle by replacing that copy's files
(`e2e/support/bundle.ts`, below), and **`web/dist` is never changed by a
test**. `readEnv().webRoot` is the copy. Web push is set up for every run,
since a paired page asks hera for its push state and a gateway without the
key would refuse each such question with a line in the console: the setup
writes the one line of `agent-inbox vapid new` to `<state directory>/vapid-key`,
mode 0600, puts `push_contact = "mailto:inbox-e2e@example.invalid"` into
`gateway.toml`, and starts the fleet's fake push service, `dev-fleet push`,
which it leaves running beside the loop (`startPush` and `stopPush` of
`e2e/support/gateway.ts`). `readEnv().push` says that push is set up, true in
every run, `readEnv().pushPid` is the fake's process and
`readEnv().pushPort` its port. **The fake listens on a free port of hera's
loopback that the setup found**, as it finds the gateway's (`freePort()`),
and gave it as `dev-fleet push --port <n>`; every subscription of the run
names that port, since `newFakeSubscription()` asks for `dev-fleet push
--new --port <n>`, and no spec names a port of its own. So a run takes two
free loopback ports, the gateway's and the fake's, and the state directory
`/tmp/aiw-<random>` with the fleet's tmux server under it, and it holds no
fixed port: 7446, the fake's own without `--port`, may be held by anything
else on the machine, a build session's fake among them, and the rule is one
run for a state directory. The fake Home Assistant, which the setup
does not start, takes a port of its own in the same way, `dev-fleet ha
--port <n>` (`gateway/README.md`, "The fake Home Assistant"), where a spec
starts one (`startFakeHa`; below, "The specs that restart the gateway"). The setup
fails aloud, and starts nothing more, where `vapid new` prints no key, where
the port it found was taken before the fake bound it (it then stops nothing
that holds it) and where the fake does not answer within 30 s. No real push
service is ever called.

Every page a test opens is `http://127.0.0.1:<port>` of that gateway, which
answers under no other name, and no test reaches anything else, with one
exception: the smoke spec's proof of the guard (below) sends one page to a
server of its own, which it starts on a free loopback port and ends, since
the guard must be seen to hold a request to another origin.
`playwright.config.ts` holds no port; a spec reads the origin from
`readEnv()` (`e2e/support/env.ts`). **Staging is never a test's target** (the
design's section 11): it is for John's own devices, which no headless engine
replaces. Nor does a run touch the day-to-day development gateway, its port
or its state directory.

**What the script takes from nix.** The browsers are nixpkgs' own builds,
`nix build nixpkgs#playwright-driver.browsers`, named to Playwright by
`PLAYWRIGHT_BROWSERS_PATH`, with `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`:
Playwright downloads nothing, and no `playwright install` is ever run. The
first `nix build` may fetch the browsers from nixpkgs' binary cache, which is
the one use of the network. Where that path holds no WebKit build the script
says so and exits 3; `INBOX_E2E_NO_WEBKIT=1` lets it go on, for the two
Chromium projects named with `--project`.

**The version rule** (the design's 12.4). A build of a browser serves one
version of Playwright. The script reads nixpkgs' `playwright-driver.version`
and the setup compares it with the installed `@playwright/test`: where they
differ nothing is started, and the run ends with
`Playwright versions differ: @playwright/test <a>, nixpkgs' playwright-driver <b>`.
The cure is the pin in `package.json`, which is the coordinator's to change,
or the nixpkgs that `nix` resolves; never a download.

**The fixtures** (`e2e/fixtures.ts`). A spec imports `test` and `expect` from
there. `fresh` is a browser profile of the test's own, unpaired; `profile` is
the worker's own, kept for the worker's life, and `page` a new page of it.
Each is a persistent context, since a key that cannot be extracted lives in a
profile's IndexedDB and in no saved state. `guard` is on every test without
being named: it fails a test whose page broke a rule of the policy (a
`securitypolicyviolation` event, or a console message that names
`Content Security Policy`, `Trusted Type` or `C5.1:`), asked another origin
for anything, threw, or wrote an error to the console. Its four lists are
`violations`, `foreign`, `errors` and `console`, the last holding every
console message of the type `error`, in order: the page's own, and the
browser's line for an answer that refuses (401, 403) or for a rule of the
policy that it enforced. A test that means to cause one of these asserts on
the guard's list and empties it: `takeViolations` takes the reports of the
policy and the engine's own lines for them, and `takeLines(guard, line)`
takes one named line out of `console` and says how many there were
(`FORBIDDEN_LINE` for hera's 403, `UNAUTHORIZED_LINE` for its 401). A page
that waits for the terminal is refused every 2 s until hera confirms it, so
`pairIn` takes its own page's refusals out again. The browser's line for an
answer of 429 names neither the call nor the limit, so the guard's failure
names them beside it, one line for each such answer: the call, hera's own
answer, whose `error` says the limit by its `code` and the wait by its
`retry_after_s`, and what the minute before held, the requests of the page's
context, its reads of an item whole and of the rows on screen among them,
and the requests of every context of the worker, since hera gives a device
30 reads of an item a minute and the run's gateway an address 3,000
requests. The note changes
no verdict: a test fails by the guard's four lists, as before. That each list holds what
was planted, and so fails a test that leaves it there, is proved in every
project: `e2e/smoke.spec.ts` plants a request to another origin (a second
page of the profile, sent to the test's own loopback server; a load that the
page's policy refuses would not serve, since WebKit reports no request for
one), an error thrown in a timer of the page and an error written to the
console, and `e2e/policy.spec.ts` a string given to a markup sink. **One
line of WebKit's is kept from the guard, only that one, and only for a
read.** WebKit stops
the requests of a page as a load of that page begins, its stream among
them, and refuses each request the page begins from then until the load's
document has come, with no request sent and the line `Fetch API cannot load
<URL> due to access control checks.`, which Playwright reads as an error
thrown in the page; the same load leaves no line in Chromium. So a page
left by a load whose document is longer in coming than the first delay of
its reconnection, 1 s (`src/core/net/reconnect.ts`), begins its next sync
inside the load, and a
page that polls, as the Fleet's, a read whenever the load falls on one: two
tests of `e2e/look.spec.ts` failed by that line in the whole run of
2026-11-22, while the machine was loaded. The line is the engine's, for the
test's own load, and says nothing of the page that is loaded. The fixtures
take it for the load's own where it names a URL of the gateway's origin and
comes from a page a load of which is under way, from the load's request
until its frame has a document again, in WebKit alone, and only where that
URL is known for a read (the fix wave's X19). A page left by a load may have
begun a write there as well as a read, an answer or a message, and a write
that the engine refused is John's answer lost: its line must fail the test
it happens in, where the rule as first built took it silently. The line
names a URL and no method, and the call it names is never seen: WebKit
sends no request for a call that it refuses, and Playwright reports none
(seen 2026-11-23 with Playwright 1.64.1's WebKit, of a sync and of a POST
that one load cut). So the method is taken from the requests of the same
shape that the fixtures' own `request` listener saw sent before, a shape
being a URL's path and whether it carries a query: the line is taken where
every one of them was a GET, and stays in the guard's errors for a shape
that a POST, a PUT or a DELETE was sent for and for one that was never
asked for. The query's presence tells apart the one path that hera serves
by two methods, a chat's messages, which the client reads with a query and
writes without one. No list of paths is kept. The fixtures keep the URLs
they took for the test that runs (`cutByLoads()`); every other error of a
page fails its test as before.
`aLoadThatIsSlowInComingLeavesNoErrorOfThePageItLeaves` of
`e2e/harness.spec.ts` holds it in each engine, with a load's document held
back for 2 s: in WebKit the sync that the load cut is taken, and a POST
that the page began inside the same load, to a path it had sent one POST to
before, keeps its line in the guard, where the test reads it and takes it
out. `theLinesTextOutsideALoadStillFailsATest` holds the other side, in the
two desktop projects: the line's text, word for word as the guard reads it,
for the page's own last sync, thrown by the page while no load of it is
under way, stays in the guard. Each was seen to fail in `webkit-desktop`
with its part of the rule taken out and put back: the second without the
test for a load under way, the first without the test of the methods. What
the narrower rule costs: a read that a load cut whose shape no request was
sent for before in the worker's life now fails its test, and so does a
write that a test's own load cut, which is the signal wanted. That the page
itself tell of its calls, `fetch` wrapped by a script of each document, was
tried and taken out again: with it a page under its service worker that a
load had left went on syncing beside the page that was loaded
(`anIdlePageAsksOnlyForItsStream` of `e2e/look.spec.ts`, three whole runs
of three in `webkit-phone`, and none of two without the script). `pairIn`
pairs a profile with no one at the
terminal and returns once the page runs as the device that the terminal
printed: it moves the page to Health and reads its block for this device
there until that device's id stands, and only then awaits the line's `live`,
which a pairing that is being replaced still shows; the page is left on
Health. Since the fix wave's Task 60 the page takes the stream's route by
itself at the moment its pairing completes, so that press finds the page at
the stream and no longer at `/pair`; it holds as it did, and the one case
that pairs and presses nothing is
`aPairingThatCompletesShowsTheStreamInThePairingsEntry` of
`e2e/pair.spec.ts`. Its own load is a paced one (below, "The gateway's
limit by address"). **A test's own profile leaves no active device behind**: `pairIn`
notes each device it pairs against its context, a test that pairs by hand
notes its own (`noteDevice(context, deviceId)`), and `fresh` revokes what
was noted for it once the profile is closed, so that none of its pages hears
of it. A device that reads active raises an alarm on every other browser
that has not acknowledged it (the design, 5.5), which would stand in the
freshness line of a later test's page. **The worker's own profile leaves
none either**: its device, paired once for the worker's life, is revoked by
its id in the worker fixture's teardown, once the profile is closed, with
whatever else was noted for that context, so that hera's roster holds no
active device of a worker that has ended, whether its project is over or
Playwright starts a worker again after a failed test. While a worker lives
its device reads active, and no alarm comes of it, a new profile taking
the devices that read active on its first roster as acknowledged. **The
fleet's loop is watched**: the automatic fixture `loopAlive` is on every
test without being named, as `guard` is, and before each test of a run
with a fleet it looks for the loop's process by the process id that the
run's file names and by nothing else (`loopMustRun`, which asks `isLoop` of
`e2e/support/gateway.ts`: `ps -p <pid>`, read by its exit status and the
command line it prints, never by a state's letter, since one build of `ps`
prints no letter for a process that sleeps). Where the process is gone the
test fails with `the fixture fleet's loop is gone (pid <n>): every later
test of this run would fail for it`, and so does each test after it, until
a loop is started again: a fleet without its loop asks nothing and types
nothing, and a project that ran against one would pass or fail for the
wrong reason. The loop itself says a pass that fails and goes on, and
ends only at the fifth in a row (`gateway/README.md`, "The development
gateway", step 3); what it said is in `e2e-fleet-run.out` of the state
directory. **What the watch does not see** is a loop whose scans fail
every minute while its ticks are made: the count is one for both kinds of
pass and any pass that is made begins it again, so such a loop says its
line at each scan and never ends, and the watch reads it alive over a fleet
that pages nothing (chunk A's parked case of the parity pass, Task 6). It
is closed unmended by the fix wave's Task 57, for three reasons. The count
is the fixture fleet's own (`run` of
`gateway/agent_inbox/devfleet/fleet.py`), and a count for scans by
themselves is a change under `gateway/`, which that task does not write.
The harness has no honest reading of it either: the loop says nothing for
a pass that is made, so its output cannot tell five failed scans in a row
from five that had made scans between them, and a reading by the age of the
fleet's state would fail a healthy run that held its loop still for a
case's sake. And a run over such a fleet is not green: every spec that
declares a question or opens a form pages it by a pass of its own
(`scan()` of `e2e/support/fleet.ts`, which twenty-two specs call and
`openForm` makes after each form it opens), which fails by the same cause
and throws what the fleet printed, by name. The case is left to the
gateway's next change of that loop: one count for scans beside the ticks',
with its pytest.
`aDeadLoopFailsTheTestThatMeetsItByName` of
`e2e/chat-harness.spec.ts` ends the loop by its id, calls the check and
reads that line, and starts a loop again in a `finally`; it and the
teardown's test were each seen to fail in `chromium-desktop` on 2026-11-23
with its rule taken out and put back, the check throwing nothing and the
line reading `alive` for a loop that was gone. A run without a fleet has no
loop, and nothing is looked for. And **every test's page begins with no standing
alarm of a new device**: before `page` hands its page to a test, it loads
the page at `/build.json`, a path of the origin that runs nothing of the
client, and there acknowledges each alarm of the kind `newDevice` that
stands in the profile's store `audit`, its device's id joining the list of
the acknowledged, in one transaction, as the page's own Acknowledge writes
them (`acknowledgeNewDevices` of `e2e/support/alarms.ts`, plain code with a
unit test, `test/policy/alarms.test.ts`). An alarm acknowledged so is listed
in Health on that profile from then on, under `Acknowledged in the last 30
days`, as one that the page's own Acknowledge noted is (the parity pass's
Task 47): no test counts those rows on the worker's profile. **An alarm of any other kind is
left exactly as it is**, told by its kind and never by its id: a broken or
rewound chain or a stranger's answer that the product raises on the
worker's profile, by a fault or by a test, stands in the next test's page,
and a spec that raises one raises it on a device of its own or clears it
itself through the page's own Acknowledge; a rewound chain's alarm takes
none, and ends only with its pairing (below, "The security checks"). The
page is left at that path, and a test loads what it needs as before. In WebKit that load
leaves one report in the guard, the engine's own viewer of a text file
styling its text by an attribute, which the fixture awaits and takes out
again. A test that uses `fresh` alone pairs nothing and acknowledges
nothing. `aSecondProfileIsADeviceOfItsOwn` and
`everyTestBeginsWithNoStandingAlarmOfANewDevice` of `e2e/harness-app.spec.ts`
hold both.
`e2e/support/gateway.ts` holds what a spec needs of the gateway's processes:
the tool run once (`inbox`), `pair` driven through its pipes (`startPair`),
`revoke`, a tripped breaker reset at the terminal (`resetBreaker`), the
gateway stopped and continued (`pauseGateway`, `resumeGateway`), hera's own
check of a raw signature (`verifyRaw`), a device name used once
(`uniqueName`), and the tool begun and not awaited (`inboxSoon`). `readEnv()` (`e2e/support/env.ts`)
gives what the setup wrote of the run: the origin and the port, the state
directory, the bundle's id, the gallery's directory, whether the fleet is up
(`fleet`), the two directories of the fleet under the state directory,
`fleetDir` (its `fleet`, the fleet's files) and `tmuxDir` (its `tmux`, the
fleet's own tmux server), which are there only while the fleet is up,
`loopPid`, the process of the fleet's loop as it runs now, 0 without a
fleet: the setup's, until a test starts the fleet again and writes its new
loop's there (`writeEnv`), and `webRoot`, `push`, `pushPid` and `pushPort`
(above, "The bundle a run serves, and web push").

**No service worker over a test's page.** The contexts of the fixtures,
`profile` and `fresh`, are opened with Playwright's `serviceWorkers: "block"`,
so that no page of an ordinary spec is controlled by a worker and a test's
route answers for every request of the page, in both engines. A spec whose
subject is the worker itself asks for a context that allows it, by the
fixtures' option `pageWorker`, at the top of its file:
`test.use({ pageWorker: "allow" })`, as `e2e/policy.spec.ts`,
`e2e/spikes/s4-policy.spec.ts`, `e2e/look.spec.ts`, one test of which
counts the worker's cache, `e2e/harness-app.spec.ts`, `e2e/install.spec.ts`,
`e2e/offline.spec.ts`, `e2e/push.spec.ts`, `e2e/update.spec.ts` and `e2e/worker.spec.ts` do. One file more asks
for it with no worker for its subject, `e2e/zzzzz-gateway-log.spec.ts`
(the parity pass's Task 39): it reads the gateway's log and the breaker
once every other file is through, so it must be the run's last file, and
the files that allow the worker are what a project runs last; its name
sorts last among them, its tests stage no route, and it runs in
`chromium-desktop` alone. The reason for the rule is WebKit's: it hands the requests
of a page that a worker controls to no `page.route`, as it did even while
the worker listened for no fetch, so a refusal staged, a sample served or an
answer held would silently not happen there. Under `block` Playwright answers the page's
registration itself, with a warning in the console and no worker, and the
page runs on without one: its `register` resolves with nothing where a
browser's would reject, which the page's own port reads as no registration
(`keepRegistration` of `src/ports.ts`; before it did, every page of a
`block` profile threw). The option is of the worker's scope, since the
worker's own profile is opened with it, and Playwright takes such an option
for a whole file and for no group of tests: the files that allow run in a
worker process of their own, after the others of their project, on a
profile that is paired for them. **They are a project's last group only
while the project's first file by name allows none**, which today is
`chat-harness.spec.ts`: Playwright orders the groups by each group's first
file. So no spec that allows the worker may sort before that file, and the
proof of this harness is named `harness-app.spec.ts` for it. `aRouteAnswersForAPageOfADefaultContext` of
`e2e/harness.spec.ts` proves the rule in each engine: a route on `/v1/sync`
is called for a page that was loaded twice, and no worker is registered for
it or controls it.

**The page's visibility, and its clock.** A headless engine tells no page
that it is hidden, so both contexts take an init script that has
`document.visibilityState` and `document.hidden` read a value the test sets,
`visible` at each load; `setVisibility` (below) sets it and dispatches
`visibilitychange`. A test that needs a clock of its own installs
Playwright's on its `fresh` context before the first page
(`await fresh.clock.install()`), after which the page's timers run as before,
and moves the page's `Date.now()` by `page.clock.setSystemTime`: in both
engines the page reads the time that was set, and signs by it
(`aTestsClockIsItsOwn`). hera takes a signature made within 60 s of its own
clock, so a test sets the clock back to now before the page signs anything
that hera is to accept.

**The fixture fleet in a test** (`e2e/support/fleet.ts`). The run has one
fleet, which the four projects use one after another, so what one test
answered stays answered for the next. Its limits:

- The five panes are `dev-menu`, `dev-prose`, `conductor-dev-steward`,
  `dev-permission` and `dev-positron`; every other session the fleet lists
  has no pane.
- `dev-menu` and `dev-permission` each ask one question at a time. A fresh
  menu or dialog opens only once the one before it is answered: `openForm`
  asks for it and takes the fleet's refusal `<title> has a call still open:
  answer it first` to mean that the form is there.
- The steward's question, `dev-1`, is asked once for each fleet: its
  accepted answer, its condition and its receipt can be proved in one
  project of a run, and in no other after it. The steward asks again only
  where a test has it ask, under the next id (`askSteward`; below, "The
  steward's question in a run").
- A session that has a pane takes a message as submitted and replies at
  once, unless a test sets it to queue (`queueOn`): the fleet's stand-in
  for agent-deck then answers each send to it as agent-deck answers for a
  working Claude session, the line typed into the pane and no reply said,
  and hera's line for the message is `Queued; the session is working`,
  until `queueOff` ends that turn and each queued message has its reply. A
  test that sets a session to queue ends the queue in a `finally`, so that
  no message is left without the reply that hera reads for it at every
  tick.
- The fleet's loop scans every 60 s. `scan` makes a pass by hand beside it
  (`dev-fleet scan`), so that a test need not wait for the loop's own. The
  gateway's README does not say that a pass by hand is safe beside the loop;
  none has failed for it so far, and a test whose `scan` throws for the
  loop's sake waits for the loop's pass instead, 60 s at the most.
- `dev-menu`'s own menu has one step and two options. The fleet opens two
  other forms of it, each in the menu's place and each only once the call
  before it is answered: a form of two questions, a tab for each and then
  its review, and a menu of seven options (`menuOf`). A test that leaves
  either open brings `dev-menu` back to its own menu (`settleMenu`), which
  the specs after it expect. A state that no pane shows, as an item that
  needs the pane or a steward that has not read its labels, is still drawn
  from a wire sample, by interception (`alter`).
- No call of the gateway returns a device's presence: a test reads what the
  page reported (`watch`).
- With `INBOX_E2E_NO_FLEET=1` there is no fleet at all: a test that needs
  it skips on `readEnv().fleet`. `e2e/zzzz-notifier.spec.ts` does so since
  the fix wave's Task 56, and its two hooks do nothing then: it had started
  the fake Home Assistant, paired a phone, restarted the gateway and failed
  at its first read of a pane.

The helpers: `fleet(args)` runs `dev-fleet` with those arguments for the
run's gateway and gives its status and what it printed; `scan()` is one
pass, and throws what a failed one wrote; `openForm(title, { esc })` opens a
fresh menu on `dev-menu` or a fresh dialog on `dev-permission`, with `esc`
the dialog whose No row takes no text, and then scans; `declare(title,
args)` declares a question for a session by `inbox-declare`'s own arguments
and gives the record's id; `paneText(title)` is the pane as tmux shows it;
`paneKeys(title, keys)` types into it, for a question that is answered in
the pane; `MENU_OPEN` is the line that `dev-menu`'s pane shows while its
menu is open, and `STRICT_TAKEN` the line it says once the menu has taken
option 1; `times(whole, text)` is how often `dev-menu`'s pane, which shows
its session's last response and no more, holds a line, and
`paneHolds(title, text)` waits until a pane holds one; `typedIn(title)` is
the lines a session's pane shows as typed into it, and
`typedOnce(title, before, line)` waits until the pane shows exactly one line
typed after those, and that line (below, "A pane shows some eighteen typed
lines");
`answerMenuInThePane()` answers `dev-menu`'s question in its pane, where it
still stands, and scans; `menuOf("form" | "seven")` opens `dev-menu`'s
two-question form or its menu of seven options in place of its menu
(`dev-fleet menu dev-menu --form`, `--seven`) and scans, and throws the
fleet's refusal where the call before is still open, so a test answers that
one first; `settleMenu()` brings `dev-menu` back to its own menu, open and
paged, whatever stands in its pane: up to five times it asks for a fresh
menu (`dev-fleet menu dev-menu`) and, where the fleet refuses, types Return
into the pane, which takes the selected row there (a form's tab, its
review's Submit, a menu's first option), and waits a second, so a form is
through after three, and it throws if the fifth try is refused;
`reviewChange()` makes one commit more for the router review to show
(`dev-fleet review`) and gives what the command printed, `{ repo, base,
parent, head, file, line }`: every page of the run shows that commit from
then on, so a case that calls it stands in a spec that sorts last: its one
caller is `aChangeIsReviewedAndApprovedAndAnswersGoOn` of
`e2e/zzzz-review-approve.spec.ts`, and `e2e/parity-harness.spec.ts` does
not call it (seen once on 2026-11-23, in
a run of its own: `base` and `parent` the approved commit, `head` a new
one, `file` `director/notify_discord.py`); `fleetFile(name)` says whether
the fleet's directory holds a file, as `ALWAYS-ALLOW-CHOSEN`, which no test
may find there; `askSteward()` has the steward ask its question again
(`dev-fleet ask`), scans, and gives the new question's id, `dev-<n>`, or
throws the fleet's own words where a question of the steward's is still
open;
`dropSteward()` closes the steward's open question as a drop closes it
(`dev-fleet ask --drop`), scans, and gives the id it closed, or null where
none was open; and `queueOn(title)` and `queueOff(title)` set a session
that has a pane to queue what it is sent, and end that (`dev-fleet set
<title> queue=on`, `queue=off`). **A test never
types into a pane but through `paneKeys`**, and reads one through
`paneText`: both run tmux with `TMUX` removed and `TMUX_TMPDIR` the run's
own, and refuse where that directory is not there, so that no test reaches
another tmux server than the fleet's.

**The steward's question in a run.** A fresh fleet asks its steward's one
question, `dev-1`, and four specs name it by its id
(`stq:dev-steward:dev-1` in `chat.spec.ts`, `fleet-detail.spec.ts`,
`item.spec.ts` and `zz-steward.spec.ts`). It stays open in every project
until `theStewardsQuestionFromMoreToApplied` of `zz-steward.spec.ts` spends
it in `chromium-desktop`. `dev-fleet ask` is refused while a question of
the steward's is open, so a case that calls `askSteward()` runs in
`chromium-desktop` alone, stands in `zz-steward.spec.ts` after
`theStewardsDecisionIsUndoneForReal` or in a spec that sorts after that
file, and closes the question it asked in a `finally` with `dropSteward()`,
so that the next such case finds none open. A case that only opens a sheet
or a confirmation on `dev-1` and closes nothing may run in both desktop
projects, before `theStewardsQuestionFromMoreToApplied`. The first case
that asks so is `aStewardsLetterWithAConditionIsSentFromItsDetailsPanel`
(the parity pass's Task 24), and behind it stand the three of its Task 34,
the last tests of `zz-steward.spec.ts`:
`aLetterAndAConditionOutliveTheBrowsersBack`,
`aLetterChosenOnAQuestionThatChangedIsNotKept` and
`sentThenAppliedShowsOnAStewardsDetailPanel`. The last of them lets its
letter go, and the steward applies it: its `dropSteward()` then finds no
question open and returns null, which the case holds. Behind that file
the notifier's row 8 asks once more (`row8AStewardsQuestionTakesNoCard` of
`e2e/zzzz-notifier.spec.ts`), and first drops a question that stands open:
`zzz-handover-rows.spec.ts`, between the two files, starts the fleet again
as new, and a new fleet asks `dev-1` again, as a fresh fleet has it where
the notifier's file runs by itself.

**The specs that restart the gateway** (`e2e/support/restart.ts`,
`notifier.ts` and `log.ts`; their proof is `e2e/zzzz-harness.spec.ts`). A
run has one gateway, and hera reads `gateway.toml` and `ha-webhook-url` at
its start alone: a case that needs the gateway stopped, started on another
configuration or posting to the fleet's fake Home Assistant restarts it.
Such a case stands in a file whose name sorts after
`zzz-handover-rows.spec.ts`: `zzzz-harness.spec.ts`, and behind it the
files that the parity pass names for the notifier, a restart, the review
and the log (`zzzz-notifier.spec.ts`, `zzzz-restart.spec.ts`,
`zzzz-review-approve.spec.ts` and `zzzzz-gateway-log.spec.ts`). Each
begins, in a `beforeEach`, with
`test.skip(test.info().project.name !== "chromium-desktop", "restarts the
run's one gateway")`, and each but the last is serial. Two of them restart
nothing and carry the group's line all the same: the review's file, whose
approval changes the approved router copy for whatever runs behind it, and
the log's, which reads what the others left and allows the service worker
so as to be the run's last file (below, "A restart, an approval and the
log").

- **Why they sort last.** A restart ends every stream that is open and
  drops what hera keeps in memory alone, the counts of its limits and each
  device's presence among it, and what was in flight at the stop is
  settled as not sent (`Not sent: gateway restarted`). The `serve` it
  leaves is a child of the worker that started it, where the setup's was
  the runner's. No spec written against the gateway as the setup started
  it may find that in the middle of its work, so these files stand behind
  every other file that blocks the service worker.
- **Why one project.** One worker runs the four projects one after another,
  and a project's files run in the order of their names: `chromium-desktop`
  is the configuration's last project (`chromiumDesktopIsTheLastProject`).
  In an earlier project the same file would restart the gateway before
  the next project's first spec.
- **They are not the run's last files.** The files that allow the
  service worker run in a worker of their own after the others of their
  project (above, "No service worker over a test's page"): in
  `chromium-desktop` `harness-app`, `install`, `look`, `offline`, `policy`,
  `push`, `update` and `worker` run behind these files, on a gateway that a
  test restarted and through the router copy that
  `zzzz-review-approve.spec.ts` approved, and `zzzzz-gateway-log.spec.ts`,
  which allows the worker for that reason alone, runs behind those eight
  and is what a whole run ends with. So a restart
  leaves the gateway as the setup had it, the same `gateway.toml` and no
  fake Home Assistant running, and nothing is read "after the whole run"
  by a file that blocks the worker: the eight come after it. Seen on 2026-11-23 in
  `chromium-desktop`, in four runs that each began with a file that blocks
  the worker, as a whole run does: behind `zzzz-harness.spec.ts`'s two
  restarts, one of them over a start that failed, the eight files passed,
  50 tests, with the screenshot matrix skipped.
- **A test that changes `gateway.toml` puts it back in an `afterAll`**, by
  a restart of its own (`restartGateway(withoutHa)` after
  `restartGateway(withHa(...))`), so that the spec after it starts from the
  file as the setup wrote it, whatever became of the test. A changed file
  that hera refuses is put back by `restartGateway` itself, and the gateway
  started on the earlier text, before the error is thrown
  (`aFileThatHeraRefusesIsPutBack`).

`restart.ts`: `stopServing()` sends SIGTERM to the `serve` that the run's
file names (`readEnv().servePid`) and waits until `ps -p` no longer shows
it, at most 60 s, then SIGKILL to that id; `startServing()` starts `serve`
as the setup does (`startServe`, awaited until `/build.json` answers with
the run's bundle) and writes the new process id into the run's file as the
process is spawned, before that wait, as `startLoop` writes the loop's and
`startFakeHa` the fake's (the whole-branch review's E12: the wait is 60 s
at the most, and a run cut inside it left a `serve` alive that no file
named, the file still naming the one that was stopped;
`theRunsFileNamesTheNewServeFromItsSpawn` of `e2e/zzzz-harness.spec.ts`
reads the file while a start is still awaited, and failed in
`chromium-desktop` on 2026-11-28 with the id written after the wait);
`restartGateway(change?)` is the two with `gateway.toml` replaced in
between by what `change` makes of its text, or left as it stands;
`tomlNow()` is that file's text; and `addressPerMinute()` is the limit by
address that the file names, production's 300 where it names none, from
which `e2e/update.spec.ts` counts the wait that earns its requests back.
A process is found by the id in the run's
file alone and signalled only while `ps -p <pid>` shows its command line to
be this run's `serve`: nothing is looked for or ended by a name or a
pattern. Every helper of the three files is called by a spec of the tree or
by the teardown (`stopServing`, `stopFakeHa`): the fix wave's Task 57 was
to delete each that none used, once the notifier's, the restart's and the
log's specs were built, and found none on 2026-11-28.

`notifier.ts`: `startFakeHa(port?)` starts `dev-fleet ha --port <n>` with
`TMUX` removed, on a port found free or on the one given, waits until it
has printed its lines and answers there, and gives `{ lines, port, stop }`:
the five lines that `gateway.toml` takes as they stand (`ha_host`,
`ha_secret_sha256`, `ha_user_id`, `ha_watch_id`, `ha_webhook_http`), none
of which names the port, which the fake itself writes into
`<state directory>/ha-webhook-url` with the id that file held. Its process
and its port are in the run's file meanwhile (`readEnv().haPid`, `haPort`),
and `stop()` sends it SIGINT, waits until it is gone and sets both to
`null`. It restarts no gateway and writes nothing into `gateway.toml`: a
spec calls `restartGateway(withHa(fake.lines, phone.name))` after it, where
`withHa(lines, phoneName)` removes any `ha_` line and appends the five and
`ha_iphone = "<phoneName>"`, the phone's pairing by its name
(`gateway/README.md`, "In the web mode"), and `withoutHa(toml)` removes
them all. `phoneProfile()` is that phone: a Chromium profile of its own,
paired under `uniqueName("phone")` with its page then closed, as
`{ deviceId, name, close }`, whose `close()` revokes the device;
`phoneProfile(first)` hands the paired page to `first` before it is
closed. The phone
is read and tapped through `dev-fleet tap`, which needs no running fake and
posts to the run's gateway in plain HTTP: `standing()` is the notifications
that stand, each a `Card` (`tag`, `level`, `title`, `body`, `buttons`);
`untilCard(titleHolds, seconds = 90)` waits for the first whose title holds
a text; `tap(tag, button, flags)` taps a button and gives `{ exit, http,
code, reason, out, err }`, the command's status, the status of hera's
answer, a refusal's code and reason, and what the command printed (the link
for `open`; `needs unlock` on `err` for a button that asks for the unlock
without `--unlocked`); `report(kind, detail?)` posts the package's failure
report; and `haCalls()` is the fake's record, `fleet/ha/calls.jsonl`, oldest
first. Seen once on 2026-11-23, in a run of their own against the run's
gateway and outside the suite: a menu's card stood some 20 s after its
question, `open` printed `<origin>/item/<tag>`, an option's tap was
answered 202, the same tap with `--stale` 409 `nonce_used`, and a report
200.

`log.ts`: `logLines()` is every line of `<state directory>/gateway.log` and
of the files it was rotated into that parses as a JSON object, oldest first;
`logEvents(event, sinceMs?)` those whose `event` is the one named, from a
time on where one is given; and `logText()` the text whole. A restart goes
on in the same file, so a run's log holds every start's lines.

**A restart, an approval and the log** (`e2e/zzzz-restart.spec.ts`,
`e2e/zzzz-review-approve.spec.ts`, `e2e/zzzzz-gateway-log.spec.ts`; the
parity pass's Task 39). Eight tests, in `chromium-desktop` alone: two under
a gateway that is stopped and started while a page runs the client, one
that approves a change of the router from the page for real, and five that
read what the run left, in the run's last file.
`AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/zzz-handover-rows.spec.ts
e2e/zzzz-harness.spec.ts e2e/zzzz-restart.spec.ts
e2e/zzzz-review-approve.spec.ts e2e/zzzzz-gateway-log.spec.ts
--project=chromium-desktop` runs them behind the two files whose lines the
log's tests read, in some six minutes, close to four of them the
handover's rows (18 tests; seen green so on 2026-11-26, and again on
2026-11-27, in 5.4 minutes at a load of 10 to 13). That run holds
none of the specs whose words the log's first test lists; the file was
seen behind those in six runs more (below, "The log read behind its
sources").

| Test | What it holds |
|---|---|
| `aRestartedGatewayBringsAFreshSnapshot` (restart) | phase 2B's row 7, its restart (the gateway's row 6). With the Fleet open, each snapshot reaches the page with its `fleet_rev` raised by 1,000,000 until the gateway is gone, so that the page holds a revision that no gateway of a run comes to. `stopServing()`: within 50 s the freshness line begins `Offline`. `dev-idle` is set `running` while no gateway runs. `startServing()`: within 60 s the line begins `Live` and `dev-idle` reads `Working`, `turn running`, in the document that stood before the stop; every snapshot that the new gateway served has a revision below the one the page held. The fleet is put back in a `finally`, and the gateway started there where the test failed between its stop and its start |
| `aPairedPageNeverReadsUnpairedAcrossARestart` | the terminal runbook's row of a pairing that outlives a restart, in the web's form. The worker's page at the stream, live; a recorder made by `page.evaluate` keeps every value that `data-phase` of `app` takes, at each change of the document, a value replaced within one turn of the page among them. `restartGateway()`: with no load the page opens its stream anew and reads live, and the phases are `paired` alone. Then the page is loaded again, the recorder in the new document from its first moment (`page.addInitScript`): live, Health's `device-id` reads the worker's device, the last phase is `paired`, and neither record holds `unpaired` |
| `hisReloadWhileNoGatewayListensWaitsForOneAndLoadsThePage` | the fast path's gap (2026-12-03): the second bundle served under the worker's page at the stream, which reads `Update ready`; `serve` stopped, and the line reads `Offline`; `freshness-update` pressed: it is drawn waiting, and for 2 s the page asks for no document and is the document it was; `serve` started on the second bundle: the page is loaded once, after that start, and is the second bundle's page, live, with no update to read. The page has no service worker, so a load made into the gap would have been the browser's own error. The first bundle is served again and the page loaded on it at the end |
| `aChangeIsReviewedAndApprovedAndAnswersGoOn` (review-approve) | `reviewChange()` makes one commit on what is approved, in development's stand-in for the conductor's repository. The review shows that commit, and for `director/notify_discord.py` a diff that is one text node and holds the added line; `Approve <seven characters>?`; confirmed, one `POST /v1/router/approve` with `{"commit": <the head, whole>, "write_id"}`, answered 200 with that commit; the review, read again, offers no Approve and no line; Health's `Router copy` reads those seven characters after a sync; and `dev-menu`'s menu, asked anew, takes option 1, 202, the strip reads `\u2713 Recorded` and the pane `Using Strict (Recommended) for the evaluation.`: the copy approved from the page runs |
| `theLogHoldsNoWordOfAPositronSessionOrOfASearch` (gateway-log) | the gateway runbook's row 8 of phase 2B. The log's text holds none of the words the spec lists, each with where it comes from: `dev-positron` and `fixture evaluation`, the runbook's own two; every question, label and consequence that a spec declares for `dev-positron`, `lane nine` of the parity pass's Task 37 among them; what a spec types for a Positron item or chat; `kept across a resize` and `zqxj-kept-nowhere`; and every word a spec types into `history-search`. **A spec that declares for `dev-positron` anew, or types other words into a search, adds them to that list** |
| `noLoopFailedAndNothingFailedToShape` | no line whose event is `server.loop_failed`, `shape.failed` or `fleet.refresh_failed` |
| `theHandoversHeldLinesHoldIdsAlone` | the gateway's handover run, row 5. Two or more `handover.held` lines, and every value of each is a string of at most 80 characters with no space: its time, the event's name, ids and a kind. It needs the rows of `zzz-handover-rows.spec.ts` in the same run, and fails without them |
| `theBreakerReadsNotTrippedAtTheRunsEnd` | the plan's decision 18. On the worker's page, Health: the row `breaker` of the writes begins `not tripped` and carries no note of where it is reset. A run that ends with the breaker tripped fails here |
| `noStartFailedButThePlantedOne` | exactly one `server.failed`, whose error is `valueerror`: the gateway.toml that `aFileThatHeraRefusesIsPutBack` of `zzzz-harness.spec.ts` plants. It needs that file in the same run, and fails without it |

What the tests found, and what they leave:

- **A page that runs the client while no gateway listens has its calls
  refused at the socket**, and Chromium writes `Failed to load resource:
  net::ERR_CONNECTION_REFUSED` to the console for each: three of them in the
  first test and two in the second, in the runs of 2026-11-26, and no other
  line, hera answering what is on its way before it stops listening. The
  tests take exactly that line out of the guard, the first holding that
  there was one at the least. In the first test's run of that day the new
  gateway's `server.started` followed the stopped one's `server.stopped` by
  five seconds in the log, the line having read `Offline` in between.
- **The lower revision is staged, since a run's gateway is young.**
  `fleet_rev` counts the changes of the snapshot's content from 1 at each
  start, and the file runs behind others that restart the gateway: the
  revision that the page holds at the stop need not be above the one that
  a gateway started anew comes to. So the snapshots are served with their
  revision raised, by a route of the test's own that stands until the
  gateway is gone, so that no snapshot of the gateway that is stopping
  reaches the page as hera counted it; a read that finds no gateway there
  is failed as the socket fails it. With a snapshot of a lower revision than the held one not kept,
  planted in `#read` of `src/core/side/fleetModel.ts` and put back, the
  test failed: `dev-idle` read `Idle` through the 60 s.
- **The recorder of phases names what it saw.** With the worker's device
  revoked while the gateway was stopped, planted in the test and taken out
  again, the second test failed on `phases: ["paired", "unpaired"]`, the
  line `unpaired` and no stream opened again.
- **An approval that hera accepts changes the approved copy for the rest of
  the run**, which is why the review's file sorts behind every other file
  that blocks the worker: the eight files that allow it run through the
  copy of the fleet's commit, which is the setup's with one comment more
  at the end of one file. With the approval made to name another commit
  than the head, planted in `approveRouter` of `src/core/net/endpoints.ts`
  and put back, the test failed on hera's 422 `unknown_commit`.
- **The log of a short run reads clean too.** In a run of these files
  with the two cases that `fleet.spec.ts` gained (below, W4's rows 8 and
  13), the log held `server.started`, `server.listening`,
  `server.recovered`, `server.stopped`, the one `server.failed`,
  `run.done`, `fleet.said_read` and, for the message to
  `conductor-dev-ops`, `conductor.no_identity` and
  `conductor.no_baseline`: no value with a
  capital or a space in it, a value that is no id and no code being its
  length and its hash. With `server.started` put into the spec's list,
  planted and taken out again, the first test failed and named it. No run
  was made with the breaker tripped.
- **What they type and leave.** One typed operation, `dev-menu`'s option 1,
  in its pane. One approval that hera accepted, which its audit records.
  `dev-idle` set and put back. They leave the gateway started on the
  `gateway.toml` as the setup wrote it, the approved copy at the fleet's
  commit, the stand-in for the conductor's repository under the state
  directory, and `dev-menu` with its menu answered.

**The log read behind its sources.** The log's file reads what every other
file left, and the run above has no spec that declares for `dev-positron`,
none that types into the search, none that takes a host out of reach,
holds the gateway still or pauses the mail, and no notifier: there the
file's first test read a log that could hold none of its words, and its
second a log that few of the specs that trouble the fleet had written. A
whole project is past the ten minutes that a command has here, and is the
coordinator's. So the file, as committed, was run behind such specs in six
runs of `chromium-desktop`,
each on a gateway and a fleet of its own, on 2026-11-27 between 00:03 and
00:52 PST at loads of 4 to 13, at the director's `01a6eb0`:
`AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- <the files>
e2e/zzzzz-gateway-log.spec.ts --project=chromium-desktop --grep-invert
'theHandoversHeldLinesHoldIdsAlone|noStartFailedButThePlantedOne'`. The
flag leaves out the two tests that fail by name in a run without the
handover's rows and without the planted file. The last run, which has
`zzzz-harness.spec.ts`, leaves out the first of the two alone, and the two
runs of `fleet-stale.spec.ts` name that file's other rows in the same
flag, its row 6 taking five minutes by itself. Every test that ran passed,
in each run, and none was run twice:

| The files before the log's | Tests | Playwright's time | What the log held, beside each start's three lines and `run.done` |
|---|---|---|---|
| `positron.spec.ts`, `chat-positron.spec.ts`, `digest.spec.ts` | 20 passed | 8.3 minutes | 12 `declare.accepted`, 11 of them for `dev-positron`: the declaration's id, the session's id, the verdict `item`, and `options`, `blocking` or `recommended` as true where one was stated; 10 `fleet.said_read` |
| `history.spec.ts`, `offline.spec.ts` | 18 passed, 1 skipped (a phone's) | 4.8 minutes | 3 `declare.accepted`, for `dev-prose`; no line for a search |
| `parity.spec.ts` | 19 passed | 7.1 minutes | 1 `declare.accepted`, for `dev-positron`; 39 `fleet.said_read` |
| `fleet-stale.spec.ts`, its rows 5 and 7 | 5 passed | 5.1 minutes | 24 `fleet.said_read`, 2 of them `dev-remote`'s; no line for the remote out of reach or for the gateway held still |
| `fleet-stale.spec.ts`, its row 6 | 4 passed | 5.4 minutes | 20 `fleet.said_read`; for the mail's pause one `run.done` with the code 1, as the row ended: agent-mail's `doctor`, which exits 1 when it has a finding to tell, and hera reads both exits (`readers/agentmail.py`) |
| `zzzz-harness.spec.ts`, `zzzz-notifier.spec.ts` | 22 passed | 11.1 minutes | six starts and five `server.stopped`; the one `server.failed`; 3 `notifier.phone_chosen`; 3 `ha.refused`, each `ha_secret`; 6 `ha.post_failed`, each with a card's tag and the cause `connect`; 2 `ha.report`, the detail of each a length and a hash; 1 `declare.accepted`, for `dev-prose`; 2 `fleet.said_read` |

Every other `run.done` of the six logs, 1,031 of them, has the code 0, and
in each the command and its output are a length and a hash. So
`theLogHoldsNoWordOfAPositronSessionOrOfASearch` has read logs in which
hera wrote of `dev-positron`'s declarations, eleven lines in the first run
and one in the third, by the declaration's id and the session's id alone,
and wrote nothing for a search; `noLoopFailedAndNothingFailedToShape` has
read the log of a remote out of reach, of a gateway held still, of mail
paused, and of a Home Assistant gone for three minutes with the gateway
started again meanwhile; and `theBreakerReadsNotTrippedAtTheRunsEnd` has
read `not tripped` behind the notifier's row 14, which trips the breaker
and clears it at the terminal.
The last run's command ran past ten minutes; the harness moved it to the
background by itself and it was waited for, with nothing started
meanwhile. Not seen under the log's file by this task, and the whole
run's to show: `stream.spec.ts`, `phase2d.spec.ts` and `update.spec.ts`,
which declare for `dev-positron` too; `keys.spec.ts` and `worker.spec.ts`,
which type into the search; and the specs that hold the fleet's loop
still, but for `zzz-handover-rows.spec.ts`, which the run of 2026-11-26
has.

**What a test does to a page** (`e2e/support/page.ts`). `setVisibility(page,
"hidden" | "visible")` tells the page that it is hidden or shown.
`goOffline(page)` cuts every call of the page's context to hera
(`**/v1/**`), as a device without a network has it, makes the page hidden
and shown so that its open stream ends, and waits until the line reads
`Offline`; `goOnline(page)` ends that, tells the window `online` and waits
for `live`. `loseAnswerOnce(page, pathEnds)` lets the first request whose
path ends so reach hera and then resets the connection, so that hera has
taken what the page never hears of; its promise resolves, once that has
happened, with the body the page sent, so a test calls it, has the page
send, and then awaits it. `alter(page, urlGlob, change)` answers each call
that the glob names with hera's own answer, its JSON changed by the
function, the request still signed and still hera's to judge; the function
gives the changed JSON or a promise of it, where what it puts in is computed
first, as a digest is; it gives back the function that ends the route, and a
glob is held against the whole URL, so the sync's is `**/v1/sync*`.
`join(page, items, down?)` joins items that hera does not hold to every
sync of the page, each as an `item` event after hera's own, under a `seq`
above the page's `next`, in its snapshot form, and counted in `counts` in
its run, a blocking one in the badge too; with `down`, a host and since
when, they are the items of a host out of reach: the health names it so,
the counts give it the items, and the badge stands as hera gave it (C2.6).
The read of each one whole is answered by the test, and the function given
back ends both routes. It is the one join of the run: `states.spec.ts`
joins its wire samples by it, and `longStream` its notices.
`longStream(page, rows)` joins that many notices to every sync of the page,
so that the stream's list is as long: each the wire sample `history-read`
as an open notice in the run `rest`, with an id (`page:` and its number as
32 hex digits, from 1), a tag and a dedupe key of its own, a `since` a
second after the one before it, and the digest that is its own; hera holds
none of them, so each one's whole read is answered by the test, and no test
sends a write for one. It gives back the function that ends it. The page
keeps the rows in its cache, so such a test pairs a profile of its own, and
it needs the fleet, without which hera reports the samples' host out of
reach and their rows are gathered under its group.
`watch(context)` notes every request and
answer of a context from then on: `bodies(method, pathEnds)` and
`responses(method, pathEnds)`, the second filled a moment after each answer,
so a test polls it, and reads a body or an answer by `member(value, key)`.
`openStream(page, hold?)` brings the page to the stream and waits for `live`
(`live(page)`), with the hold set first where one is named, and gives each
later action of the page 20 s. `row(page, title)` is the last row of the
stream with exactly that title, and `row(page, title, kinds)` the last among
the rows of those kinds; `question(page, title)` is the row of the question
that a session asks, a poll's or a yes/no's, and never the session's chat.
`open(page, row, bar?)` waits for a row, presses its own control at the
row's start (`ROW_START`), waits until the item's screen shows that row's
item under the bar named, an open question's `options` unless another is
given, and gives the item's id; `openItem(page, title)` is that for a
session's question. `setHold(page, seconds)` writes the
hold into the page's own `settings` record, John's other settings kept, and
loads the page again: it was written when Settings' control for the hold was
a later plan's, and the specs still set the hold by it now that W5 has built
that control, whose own tests are `e2e/settings.spec.ts`'s. **The record
outlives the test with its profile**, so a test that sets a hold on the
worker's profile puts back what it found, and one on a profile of its own
need not: `keptHold(page)` is the hold that the record names, `null` where
it names none and the default of 3 s stands, and `writeHold(page, seconds)`
writes the record with a hold, or with none for `null`, and loads nothing
(the fix wave's Task 57: `e2e/parity-harness.spec.ts` answered under no hold
on the worker's profile and left the 0 there, for every later spec that
opens the stream with the hold as it finds it; it puts the hold back in a
`finally` now, and its last test holds the profile to that).
`answeredLongAgo(page, key)` is the one set-back routine of the run, which
`e2e/outbox.spec.ts` and `e2e/stream.spec.ts` each had a copy of: on the
item's screen the page goes offline, its clock is set back by `SET_BACK_MS`,
700 s, more than the 600 s within which an answer of the outbox goes by
itself, the page is told that it is hidden and shown, so that the item's
wait begins and ends under the clock as it now reads, the option is tapped
and kept, and the clock is set to now again; it gives the answer as the
outbox keeps it, whose time it holds to the clock that was set back.
`e2e/harness.spec.ts` sets its own clock back by the same constant.
`takeSelectReports(guard, engine, drawings)` takes WebKit's reports for the
filter's four selects out of the guard, for each time a test drew the
filter, and expects none in Chromium (below, "WebKit reports each `select`");
a fourth argument names another number of selects than four, as
`takeSettingsReports` of `e2e/support/appPage.ts` does for Settings' one.
The waits these helpers and their specs share stand there too: `ACT_WAIT_MS`,
`ROW_WAIT_MS`, `WRITE_WAIT_MS`, `RECORDED_WAIT_MS`, the hold of a test that
undoes (`HOLD_S`) and a hand's time before a key (`HAND_MS`).
`dump(page)` is everything the page keeps outside its screen, as one JSON
text: every record of every store of the database `inbox`, a `CryptoKey`
named by its type alone, the cache storage's names and keys, the title, the
URL and `history.state`; for a page that keeps no database `inbox` it is
rejected, since a test searches the text for what must be absent from it.
`outbox(page)` is the records of the store `outbox` read from that text,
each as the page kept it. What several specs find and do on the item's
screen and a row stands there once: `option(page, key)` is the option of a
key on the item's screen; `queuedMark(row)` is a row's mark `queued` and
`answersOf(row)` the answers that the row itself offers;
`chatNeedsThePane(page)` holds that the Chat of the permission dialog on
screen is the one hera serves under a router copy without `no_then_chat`:
titled `Chat`, disabled, and described by the reason under it;
`backToTheStream(page)` goes back by the screen's own way back, from an
item's screen or from a chat's (`chat-back`), the two screens a pass stands
on, and holds that neither stands after; and `holdPointer(page, on,
touch)` brings a pointer down at the middle of an element and holds it, the
mouse or, with `touch`, a touch as dispatched pointer events, and gives back
the function that lifts it away from any control; `swipe(row, fromX, by)`
swipes a row of the stream by one finger, as dispatched pointer events of
the type `touch`, down at `fromX` and across by `by` CSS pixels, to the left
for a number below 0, and gives back the function that lifts the finger
where it is: the specs of the stream, of the digest and of the chat swipe
by it. `rowOf(page, id)` is the
row of an item by its id, `rowButton(row, action)` one of its own buttons by
what `data-action` says, and `middleOf(control)` a control's middle.
`standInClipboard(page, takes)` puts a clipboard of the test's own in the
browser's place on the page as it stands, one that takes every copy or, as
a browser refuses a write, none, and gives the function that reads what the
page handed it; `noticeSaid(page)` gives the function that reads each text
and tone the page's notice has shown since the call, the one it showed then
first, kept in the page so that a word of 2 s is read whatever the
machine's load (the cases of `Copy id`, the parity pass's Task 49). The
page's waits and the stopped clock stand there too (below, "The waits a spec
respects"). `e2e/support/digest.ts` holds what the specs that change an item
on its way to the page share: hera's answer taken apart (`objectOf`,
`itemOf`, `withItem`), the client's own digest of its item (`digestOf`), and
the answer as a version that hera does not hold (`underTheTitle`).
Chromium writes a line to the console, as an error,
for each request that `goOffline` or `loseAnswerOnce` cut, and WebKit writes
none: `takeCutLines(guard)` takes those lines out of the guard, at the
test's end, since a line arrives a moment after its request. A test that
changes a sync's or a stream's answer keeps it readable, or expects a
fault's line and not `Offline`; an event that it adds to a sync carries a
`seq` above the request's `after`, or it is drawn and not kept.
`e2e/harness.spec.ts` is the proof of these two files as far as it needs no
item, and the three specs of the W2 runbook rows (below) are the proof of
what finds and opens a row: the fleet answers `status` and `scan` and shows `dev-menu`'s pane; a
page goes offline and comes back; a hidden page stops its stream and shows
its cover; a test's clock is its own; and the dump of a paired page names
the nine stores, the key by its type, the title and the URL, while a page
without the database gets none.

**What the parity pass's cases need of a page** (`e2e/support/parity.ts`,
with `menuOf`, `settleMenu` and `longStream` above; its proof is
`e2e/parity-harness.spec.ts`, in the four projects). Four routes answer or
hold a call in hera's place. Each takes the page, a method and the end of a
path, stands on the page's whole context, every page of its profile, as
`goOffline`'s cut does, and lasts until the function it gives back is
called: a test ends it in a `finally`, since the worker's profile outlives
the test. A request by another method to such a path goes on untouched,
and a request that one of them answers reaches hera in no form.

- `refuse(page, method, pathEnds, status, code, reason, { retry_after_s })`
  answers with that status and hera's own form of a refusal (C0.6),
  `{"error": {"code", "reason", "args": {}, "retry_after_s"}}`, the last
  null unless it is named. **It is hera's own word**: a body that carries a
  code is hera's refusal to the page whatever its status (`isHerasOwn` of
  `src/core/wire/refusal.ts`), so it is honest only for a case in which
  hera itself refuses, and the code and the line are C11's as they stand.
- `lose(page, method, pathEnds, status = 502)` answers with that status,
  `text/html` and `<html><body>Bad Gateway</body></html>`. **It is a
  proxy's word**, for a gateway it cannot reach or whose reply it lost: a
  status of 500 or more with no code, which the page reads as a call that
  was lost and may have gone through (`call` of
  `src/core/item/answerFlow.ts`), so that an answer the outbox may take
  waits there under `Queued: sends when hera answers` and goes again. A
  case that stages a send lost at the proxy uses `lose`, never `refuse`:
  under a refusal the page would end the write where a real proxy's page
  has it kept.
- `holdBack(page, method, pathEnds)` holds the next such request on its way
  to hera and gives `{ asked, release }`: `asked` resolves when the request
  was made, and `release()` lets it go on to hera as the page made it and
  ends the route. hera takes a signature made within 60 s of its own clock,
  so a request is held for seconds.
- `answerFrom(page, method, pathEnds, body, status = 200)` answers with a
  body of the test's, as JSON. It is honest where hera cannot be asked and
  what it would say is in hand: the read that follows an idle purge is
  answered so, from a body hera served before, since a page whose clock was
  moved ten minutes signs outside hera's 60 s (the parity plan's decision
  12).

Both engines write the browser's line for such an answer of 503 or 502 to
the console, as an error, once for each (`Failed to load resource: the
server responded with a status of 503 (Service Unavailable)`, and `502 (Bad
Gateway)`): a test takes exactly as many out of the guard as its route
answered (`takeLines`). The words after the number are Playwright's own for
the status a route answers with, and not hera's server's: a staged 422
reads `422 (Unprocessable Entity)` in both engines, where hera's own 422
reads `422 (Unprocessable Content)`. hera's log has no line for a read, its access log
being off (the system design's 12.9), so that a call did not reach hera is
told by the answer the page received: every answer of the run's gateway
carries the page's policy (`Content-Security-Policy`), and an answer of a
test's route carries none.

Two surveys read the controls of a screen as it stands: every visible
`button`, `a[href]`, `input`, `select`, `textarea`, `summary` and element
with the role `button`, `link`, `checkbox`, `switch` or `tab`, visible
meaning that it has a box and is not hidden by `visibility`.
`unnamedControls(page)` gives the first 120 characters of the markup of
each that has no name, a name being the first that is not empty of
`aria-labelledby`'s text, `aria-label`, its `label`'s text, its own text
and `title`. `tabStops(page)` lets whatever holds the focus go, presses
Tab until the focus is back at the first stop it came to, however long the
round is, and gives `{ reached, missed }`: each element that held the
focus, in order, and each enabled control of that list that never held it
and has no `tabindex="-1"`. A round has no number of its own to end at:
until the fix wave's Task 56 it stopped at 400 presses, and the History of
the third project of the whole run of 2026-11-27, some 280 rows and 500
stops, had its last hundred controls named as never reached. What ends a
round whose focus never comes back is the document: as many presses as it
held elements when the round began, and 50 more, which is far above the
stops of any screen; what such a round never reached is missed. The cap
was met in WebKit alone: under it the harness's list of 450 buttons was
still reached whole in `chromium-desktop`, and 399 of it in
`webkit-desktop`.
WebKit on a Mac passes a link over on Tab and
reaches one with the Option key held, so where a round by Tab missed
anything a second is made by Option-Tab, and a control counts as reached
that either reached. It is for the desktop projects, and for a screen with
nothing over it: every control behind a modal sheet is out of the
keyboard's way while the sheet is open, and would be named.

The cases of the lines that pass over a pane (the parity pass's Task 17;
below, "The waits a spec respects") read a page in one pass.
`whatStands(page, selector, scroller?)` gives, of one moment: the passing
notice's words, its top and its height; a failed pairing's line's; the
freshness line's height; the top of the pane's scroller, where `scroller`
names it; the window's width; and the box of every element that `selector`
names, by its test id, with its `data-key` after a colon where it has one.
A case that reads the controls while a line stands asserts the line's
words in the same reading, so that a notice which went a moment before
cannot pass for one that stood. `standsAtRest` is that reading once two in
a row agree, for a screen whose parts come as hera answers.
`movedSince(before, now)` names each control that stands elsewhere, or has
another size, by more than half a CSS pixel, and each that is gone; and
`outsideTheWindow(stands)` each that reaches past the window's sides, which
a pane whose parts were laid side by side would hold still and off the
screen. `unheardFreshness(page)` stages the freshness line's own length
under one state of the connection. A sync's health is replaced by the first
frame of the stream that follows it, so the stream's opening is held
unanswered from the call on, and the line reads `Offline`, with the time
of its last sync, in every reading: a screen that says so of itself, as an
item's bar does, says it throughout, and what differs between two readings
is the line's length alone. `longer()` has the page's syncs say the scanner
silent and the notifications down, by which the line gains two segments
(`SCANNER_SILENT`), `shorter()` gives hera's own health back, and `end()`
lets the stream through and awaits a live page.

`armFaults(context)` and `provokeFault(page)` raise a fault of the page's
own while hera is heard. Nothing in `e2e/support/alarms.ts` or in the specs
of the security checks stages a store's failed write, so it has two parts.
`armFaults` adds a script that runs at each load of a page of the context,
before the page's own: it wraps the write of a record to an object store
(`IDBObjectStore.prototype.put`) so that, once the page's flag is set, the
next write to the store `audit` throws `QuotaExceededError`, as a store
that is full refuses one, and the flag is taken down. Such a script runs
only at a load and cannot be taken away again, so it is called before the
page that is to fault is loaded: in a profile of the test's own before
`pairIn`, or on the worker's profile with a reload after it, where the
wrapper then stands at every later load and does nothing until a flag is
set. `provokeFault` sets the flag and has the page sync anew (`syncNow`:
the page is told that it is hidden and then that it is shown, with all
that a hidden page does). The device's check of that sync's audit page
writes the store `audit`, the write is refused, and the check ends there
(`src/core/security/watch.ts`): the page writes `page fault (internal):
QuotaExceededError` to its console, as an error, which the test takes out
of the guard's `console`, nothing being thrown in the page; and the
freshness line reads `This page stopped on an error. Reload it.` while its
state stays `live`, until the page is loaded again. It throws `armFaults
was not called before this page loaded` for a page without the wrapper.
The store is `audit` and not `timing`: a write to the time log that fails
is passed over by every caller of it, and raises no fault. No file of the
product is changed by either.

| Test | What it holds |
|---|---|
| `aRefusalIsStagedAndThenLifted` | under `refuse`, the Fleet's read is answered 503 with hera's code and line as given, `retry_after_s` null; the route ended and the page loaded again, the read is 200 and the Fleet is drawn; the browser's lines for 503 are as many as the refusals |
| `anAnswerIsHeldBackAndThenLetGo` | under `holdBack`, an option of `dev-menu`'s menu tapped: the request was made, and 1.5 s later it has no answer and the strip does not read `Recorded`; released, it is answered 202, the strip reads `Recorded` and the pane took the option |
| `anAnswerIsServedByTheTest` | under `answerFrom` with a snapshot that hera served the page before, the page loaded anew at `/fleet` draws the Fleet; each read begun under the route was answered 200 with no header of hera's, and none with one |
| `theFormAndTheSevenOpenAndSettleBack` | with `dev-menu`'s menu answered in its pane, `menuOf("form")`: the pane holds `Which lanes should the evaluation cover?`; `settleMenu()`: it holds `Which policy should be used for this`; the same for `menuOf("seven")` and `Which lane should the evaluation run first?` |
| `thirtyRowsStandInTheList` | under `longStream(page, 30)` the list holds at least 30 rows, exactly 30 of them the long list's own by their ids, and the thirtieth row begins below the viewport |
| `aSendIsLostAtTheProxyAndNotRefused` | under `lose`, an option of `dev-menu`'s menu tapped: the page received 502 and a body that is no JSON, the strip reads `Queued: sends when hera answers` (`queued` of `src/core/lines.ts`) and the outbox holds the answer; the route ended and the page synced anew, the answer goes again, hera takes it 202, the pane took the option and the outbox is empty |
| `aFaultIsRaisedWhileHeraIsHeard` | `provokeFault` refuses a page that was loaded before `armFaults`, by name; on a profile armed before its pairing, the freshness line's first part reads `This page stopped on an error. Reload it.` while the line's state is `live`, and the guard's `console` holds the page's one report of the fault, which the test takes out |
| `aControlWithoutANameIsFound` | on the unpaired screen `unnamedControls` is empty and, in the desktop projects, `tabStops` misses nothing; a button planted with no text and no label is the one control `unnamedControls` names; named, and with a second button planted in a part that is `inert`, `tabStops` misses that second one alone and reached the first |
| `aRoundOfTabIsAsLongAsItsListAndStillNamesTheControlItCannotReach` | the fix wave's Task 56 (the whole-branch review's E2b2), in the desktop projects: on the unpaired screen a list of 450 buttons is planted, more than the 400 presses a round once stopped at, with one button beside them in a part that is `inert`; `tabStops` reaches all 450, and the one control it names as missed is that button. Under the cap of 400, planted and put back, it failed in `webkit-desktop` with 399 of the 450 reached, and passed in `chromium-desktop`. The sweep itself, `tabReachesEveryControlOnEveryScreen` of `e2e/parity.spec.ts`, was seen to fail for a control Tab cannot reach, naming the stream's Filter and Select with their row made `inert` in `src/ui/stream/StreamScreen.tsx` and put back; and with 300 rows joined to the History's first page its round reached 608 stops and missed none, in `webkit-desktop` |
| `theWorkersProfileKeepsTheHoldTheseTestsFound` | the fix wave's Task 57, the file's last test: the two tests above that answer under no hold (`anAnswerIsHeldBackAndThenLetGo`, `aSendIsLostAtTheProxyAndNotRefused`) each read the hold that the record of the worker's profile named, set 0, and wrote the record back in a `finally` (`keptHold`, `setHold`, `writeHold`); a page of that profile loaded now reads a record that names the hold the first of them found, or none where it found none. With the put-back taken out it failed in `chromium-desktop` on 2026-11-28, `Expected: null, Received: 0`. Skipped where no test of the file set a hold in its worker |

Each survey is held there to a fault planted for it, so that a helper which
always answers with an empty list fails in this spec and not in the case
that trusts it. With each helper changed to do nothing (a refusal that lets
the request through, a proxy's answer in hera's own form, a hold that holds
nothing, a body that goes on to hera, a flag never set, one row too few,
and each survey answering with an empty list) the test of that helper
failed by its own assertion, in `chromium-desktop` on 2026-11-23.

**The chat's harness** (`e2e/support/chat.ts`, and what
`e2e/support/fleet.ts` gained for the chat's specs; its proof is
`e2e/chat-harness.spec.ts`, in the four projects). It holds `ON_ITS_WAY`
too, hera's lines for a message on its way as one expression, which
`e2e/chat.spec.ts` and, since the parity pass's Task 39,
`e2e/fleet.spec.ts` read. **`AGENT_INBOX_DIALOG_COMMIT`
must name a router copy that carries the handover**, one whose Health reads
`R1 R2 R6 R8 Handover` (`gateway/README.md`, "The development gateway",
step 2), as `abe264a777681d92969d10dae91ef60ae1f66f46`, or `R1 R2 R6 R8
(answers only) Handover`, as `01a6eb017f8efa90f23ce33d40b2a11ce0ceebcc`
(above, "The two router copies"): what a message
names is judged by hera only while the copy carries that marker (C8.9).
`theApprovedCopyCarriesTheHandover`, the first test of a project, reads the
copy's capabilities from a sync (`capabilities(page)`) and fails with
`AGENT_INBOX_DIALOG_COMMIT names a router copy without the handover: see row
X9 of the chat plan` where it does not.

What the chat's specs meet in the fleet, beside its limits above:

- **A session is bound once for a fleet.** `bind(title, { channel })` is
  `dev-fleet bind`: a thread's discussion without a thread, or with
  `channel` one with a main-channel surface. A session bound without it is
  refused `--channel` until the fleet is started again (`gateway/README.md`,
  "The development gateway", step 5); bound with it, a second bind without
  it is taken (seen).
- **A later message is posted only under a main-channel discussion that
  stands under the session's last request.** `later(title, text)` is
  `dev-fleet later`, and on a `dev-prose` that a test has written to since
  the bind, or that was bound without `channel`, the session says the text
  and the command fails, `no main-channel discussion stands under that
  request`, which `later` throws: seen so after this file's own message.
  With `unposted` the session says the text and nothing is posted, on any
  fleet. `laterSoon(title, text)` is the unposted saying and then a pass, as
  processes that the test's next line does not wait for; its promise
  resolves once both have ended. A text that ends with a question mark is
  paged by that pass as a prose question, a message of its own in the chat.
- **The loop is held still by a signal.** `pauseLoop()` and `resumeLoop()`
  send SIGSTOP and SIGCONT to the loop's process, as the run's file names it
  (`loopPid`) and only while `ps` shows that process to be the run's loop: a
  loop ends by itself at its fifth failed pass in a row, and its id may be
  another process's later. Held, the loop begins no pass and no tick; the signal
  stops the loop's own process and no child of it, so a pass or a tick that
  it had begun (the launcher's `dev-scan`, `dev-tick`) runs on to its end.
  `loopState()` is that process's state as `ps` gives it (`ps -o stat= -p
  <pid>`), whose first letter is `T` while it is stopped:
  `theLoopHoldsStillAndGoesOn` of the harness's proof reads `T` after the
  one signal and no `T` after the other, and makes a pass by hand beside
  the loop; it shows what the signals did to the process, not that nothing
  ticks. A loop stopped in the middle of a pass may hold what another
  command of the fleet waits for: row 7 of the handover's run holds the
  loop for 15 s with a pass by hand and a `dev-fleet later` beside it, and
  each ended with nothing waiting on the stopped loop (below, "Row 7 as it
  was seen"). A test holds the loop no longer than it must, and lets it go
  on in a `finally`.
- **The fleet is started again as new by `restartFleet()`**: the loop ended,
  by its id, and awaited; `dev-fleet reset`; and a new loop started, its id
  written into the run's file, so that the teardown stops that one. The new
  loop is a child of the worker that started it and runs on after that
  worker has ended (seen: a file of a worker of its own held it still and
  let it go on). The gateway keeps its store through a reset: the chat of
  `dev-prose` keeps the old fleet's messages, and the new fleet's join
  them. A reset undoes what every spec before it left in the fleet, and
  the specs after it meet a fleet as new behind a gateway that is not, so
  only the last ordinary file of a project makes one.
- **hera's ids are small in a new fleet.** A message of the agent's is `m-`
  and a seq of hera's event log, which begins at 1: the first two of
  `dev-prose` in a run are `m-5` and `m-15`. So a test invents no `m-` id
  with a small number.

The helpers of `e2e/support/chat.ts`: `chatRow(page, title)` is the row of
a session's chat, the last of that title whose kind is `chat`;
`openChat(page, title)` opens it by the row's own control and waits until
the chat's screen is listed (`chat` with `data-listed`), and
`carriesNoThenChat(page)` says whether the approved copy takes No, then
chat, by `capabilities`, and so loads the page again and awaits it live;
`openSessionChat(page, itemTitle)` opens the chat of the session that asks
an item's question, from that item's menu. `say(page, text)` fills the
composer and presses Send, which is one typed operation of the device;
`own(page)` is John's newest message in the list, and `agentIds(page)` the
ids of the agent's messages, in the document's order.
`recordTaps(context)` has every page of a context record its taps, by an
init script that is added once for the context, and empties what a page
that is open has recorded: at each click inside Send, a chip, one of
John's own replies or Send again, in the capture phase at the document and
so before the page's own listener, the page notes the id of the last agent
message its document holds at that moment, or null; `taps(page)` reads the
list. A test calls `recordTaps` at its start, before its page is loaded.
`longChat(page, { before, after })` makes the chat that the page reads
long, by `alter` on the read of a chat's messages: hera's own page, with
that many agent messages of the test's put before hera's and after them,
each of six lines, their ids from `m-800000001` and from `m-900000001` on
(`BEFORE_FROM`, `AFTER_FROM`), their times a second apart before hera's
oldest and after hera's newest. Each carries a seq below hera's lowest, so
that the mark of the last message seen stays what it would be; a new
fleet's lowest is 5, which leaves no room for thirty seqs of their own, and
the oldest then share 0, the list ordering by time first. It gives back the
function that ends the route. `wheel(page, deltaY)` turns the wheel over
the middle of the chat's list, in the desktop projects, and
`touchScroll(page, deltaY)` draws a finger along it in the phone ones;
`listTop(page)` is the list's offset and `box(locator)` where an element
stands. And what the specs of the chat's rows and of the handover share,
each in this one home: `ownDevice(fresh, hold)` pairs a device of the
test's own and gives its page at the stream, live, under that hold, with
its taps recorded and its context's calls noted (`watch`);
`message(page, id)` is a message of the list by its id;
`said(page, seen, text)` is `say` and the id that the page gave the
message, read from the request; `agentsAfter(page, id)` is how many of the
agent's messages stand after a message; and `recordLines(page)` has the page
record, at each change of its document, the strip's lines and the lines
under each message of John's, which stand for less than a poll's time.

**WebKit's touch scroll is dispatched events.** In Chromium `touchScroll`
is the engine's own touch, through a DevTools session: a touch down, ten
moves a frame apart, a rest of 150 ms so that the lift is no flick, and the
lift; the engine scrolls by it, by 15 CSS pixels less than the finger's way
(seen: 385 for 400, 135 for 150). Playwright's WebKit has no such door:
there the list is sent `touchstart`, `touchmove` and `touchend` events, and
its offset is moved by a tenth of the way after each move, as the engine
would move it, so the page hears a touch and then that touch's scroll
events, and the list moves by the whole way. Neither is a finger on a
phone: whether the list keeps still under John's own touch scroll in iOS
Safari is John's row.

**The dashboard's harness** (`e2e/support/fleetPage.ts`; its proof is
`e2e/fleetHarness.spec.ts`, in the four projects). What the specs of the
Fleet, of a session's and a steward's detail, of the pane and of the
inspector need beyond the files above, which it stands on and changes none
of. The fleet's dashboard is what `gateway/README.md` lists ("The
development gateway", step 6): hera's nineteen sessions and its `1
archived`, `dev-remote`'s two, the conductors `director`, `dev-steward` and
`dev-quiet-steward`, and the topics `dev-fleet`, `dev-quiet` and `fleet`.

- `setFleet(args)` is `dev-fleet set` with those arguments, a session's
  title and its changes, `--remote dev-remote reachable=<true or false>` or
  `--mail paused=<true or false>`: it gives the one line of JSON that the
  command printed, what it wrote, and throws what a refused set wrote on
  its standard error. `restoreFleet()` puts back what the dashboard's specs
  change, by three sets: `dev-idle status=waiting
  substate=idle-at-empty-prompt detail= background=none`, `--remote
  dev-remote reachable=true` and `--mail paused=false`. A set that changes
  nothing is taken as any other, so it may be called whatever a test
  changed and however far the test came; all three are made though one is
  refused, and what was refused is thrown after the last. **Every test that
  sets the fleet puts it back in a `finally`**, since the run has one fleet,
  which every spec after it reads. `restoreFleet` waits for nothing: hera
  lists `dev-idle` again within some 15 s and `dev-remote` within a minute,
  and it reads its mail's pause every five minutes, so the Fleet's own line
  may still say `mail paused on hera` to the files after a test that paused
  it. A spec therefore holds that line at its start alone
  (`/^hera \d+ \u00B7 remotes \d+/`, and `/^as of \d\d:\d\d \u00B7 /`
  once the snapshot is old), and what reads `Live` or `Offline` on the
  test id `freshness`, which the frame keeps above the Fleet.
- `openFleet(page, hold?)` opens the Fleet as John does: the page at the
  stream, live, by `openStream`, so that its actions have `ACT_WAIT_MS`,
  the hold set first where one is named; the navigation's `nav-fleet`
  pressed; and `fleet-header` awaited until it holds `hera `, which it
  does once the first snapshot is drawn. The worker's page keeps whatever
  hold the spec before it left in its settings, so a test that undoes
  there names its own.
- `sessionRow(page, title)` is the first `session-row` whose
  `session-title` is exactly that title; `conductorRow(page, name)` the
  `conductor-row` of that `data-conductor`; and `topicRow(page, channel)`
  the `topic-row` of that `data-topic`. A session that needs John stands
  under Needs you and not under its host; a session that a Conductor names
  (`conductor-dev-director`, the two stewards') is that conductor's row and
  has a session's row only while it needs John; and a stopped session has
  a row only while its host's `stopped-group` is open.
  `openSession(page, title)` presses that row's `row-open`, waits until
  `session-detail` stands for the row's session, and gives the session's
  id.
- `lastFleet(page)` is the newest snapshot that hera served the page
  (`GET /v1/fleet`, its 200s alone), its sessions as far as a test reads
  them, each value as hera sent it, so that a test holds what is drawn
  against what was served; the page draws a snapshot a moment after it
  arrives, so such a test polls. Its listener is `noteFleet(page)`, which
  `openFleet` calls, and which a test whose page reads the fleet with no
  Fleet open, as the inspector's does, calls itself before the page is
  loaded.
- `paneRequests(page)` notes every read of a pane that the page makes from
  then on (`GET /v1/sessions/{id}/pane`): `times`, when each was begun by
  the test's clock, and `statuses`, what each was answered. The two lists
  are the ones that are filled, so a test reads them again.
- `TOO_MANY_LINE` is the browser's line in the console for an answer of
  429, for `takeLines`, as `FORBIDDEN_LINE` is for a 403. The harness's
  proof reads it, in both engines, off an answer of its own route's, since
  a 429 of hera's would spend the address's or the device's allowance for
  the tests after it; that hera's own 429 writes the same words rests on
  its answers carrying HTTP's phrase for their status, as its 403 and 401
  do.

What a spec of the dashboard meets beside the limits above. hera gives a
device 30 reads a minute each of the rows on screen, of a detail and of a
pane, a pane's no closer than a second apart
(`gateway/agent_inbox/limits.py`), and one beyond is answered 429 with
`TOO_MANY_LINE` in the console, which the guard fails a test for: a test
that opens many details or panes in a row pairs a device of its own
(`ownDevice` of `e2e/support/chat.ts`). A pane is read every 2 s by one
view of the device for as long as its screen stands, so a test leaves a
pane by its own way back (`pane-back`) before it ends, as
`thePaneTheChatAndTheSessionOpenTheirLaterScreens` of `e2e/item.spec.ts`
does since the pane behind the item's Pane button is a real one. No spec
of the dashboard allows a service worker, starts the fleet again, binds a
session, holds the loop still or resets the breaker.

The dashboard's specs, and where they run. `e2e/fleet.spec.ts` and
`e2e/fleet-detail.spec.ts` are the dashboard's run, and
`e2e/fleet-stale.spec.ts`, `e2e/pane.spec.ts` and `e2e/fleet-wide.spec.ts`
the staleness, the pane in two tabs and the wide layout; their rows and
their tests have their tables in the phase's own section (below, "W4: what
is built"). By their names the
five `fleet` files run after `digest.spec.ts` and before
`gallery.spec.ts`, so after the chat's four files and before the
handover's, and `pane.spec.ts` between `pair.spec.ts` and
`positron.spec.ts`; `fleetHarness.spec.ts` sorts last of the five, so in a
whole run a broken helper shows first in `fleet-detail.spec.ts`. Each of
them puts the fixture fleet back as above. Two of the run's rows are in
`chromium-desktop` alone: `row6`'s real run, which pauses hera's mail by
`--mail paused=true` and waits for hera's own reading of it, up to 330 s,
a wait that one project makes for the four; and the
steward's decision row, which reads the decision John gave and so stands
in `e2e/zz-steward.spec.ts` behind the one test that answers
the steward's question, which the fleet asks once and that file answers in
`chromium-desktop` alone. The file's last test, behind that row, undoes
the decision from the History (below, "The History's run").

What the Fleet's screens changed in the files before them. The Fleet's row
of `SCREENS` (`e2e/support/look.ts`) says `quiet: false`, since the Fleet
reads while it is shown, and `anIdlePageAsksOnlyForItsStream` of
`e2e/look.spec.ts` leaves the four quiet roots alone and passes the Fleet
over: its idleness is the dashboard's own case, which names its reads to
`idle`. `look.spec.ts` opens the Fleet in its other tests of every
screen, the widths, the floors, the stores and the console, and allows a
service worker, so in `chromium-desktop` it runs after the two resets of
the fleet that `zzz-handover-rows.spec.ts` makes. It was seen green there
on 2026-11-20: `... npm run e2e -- e2e/fleetHarness.spec.ts
e2e/zzz-handover-rows.spec.ts e2e/look.spec.ts --project=chromium-desktop`,
25 passed and the matrix skipped, in some seven minutes. The harness's
file is named in that command because an ordinary file must sort before
`look`: with the rows' file and `look.spec.ts` alone, `look` runs first
(below, "The W3 runbook rows").

**The harness of the app's later screens, its worker, updates and push**
(`e2e/support/bundle.ts`, `worker.ts`, `push.ts` and `appPage.ts`; its proof
is `e2e/harness-app.spec.ts`, in the two desktop projects, on a profile whose
pages may register the worker).

*A second bundle, served and taken back* (`bundle.ts`). `secondBundle()` is
`{ dir, bundle }`, made once in a run under the state directory: the project
built as `npm run build` builds it, its one `assets/main-<hash>.js` renamed
to `assets/main-<hash>-2.js` with the line `/* second bundle */` appended and
its name replaced in that directory's index, then stamped; so it is the same
client under another id. `serveBundle(dir)` copies a directory's files over
the served copy, each written beside its place and moved there, `build.json`
last, removes what the copy holds beyond them, and waits until the gateway's
own `GET /build.json` names that bundle; `serveFirstBundle()` serves
`web/dist` again; `bundleOf(page)` is the page's `inbox-bundle` meta. **A
test that serves a second bundle ends by `backToFirstBundle(page)`, in a
`finally`**: every spec after it stands on the first. **And the files that
serve one serve the first once more after each test**, in an `afterEach`
(`serveFirstBundle`, which is file work and one question to the gateway,
and needs no page): `e2e/update.spec.ts` for all its tests, and
`e2e/harness-app.spec.ts` for its two bundle tests, in a group of their own.
A test that Playwright timed out may never reach its `finally`, and a
restoration that failed after a body that failed is not told; either left
the second bundle served to every later spec of a run, which compare
against the bundle the run began with (the fix wave's X19). Seen with a
bundle test made to end where a timeout would end it, the second bundle
served: with the `afterEach` the test after it stood on the first bundle,
and without it failed. `backToFirstBundle` serves the first
bundle, removes the page's worker registration, loads the page, awaits the
worker that the page's own start registers anew, loads once more, and holds
the page to the first bundle with no worker on its way and no cache of
another bundle. The document in which the registration is removed is first
kept from registering, its `register` replaced by one that asks the browser
for nothing and never settles (`unregistered`), and the load that follows
must come under no worker, which the helper looks at and fails by. The page
registers its worker at the end of its start (`src/main.tsx`), and the
helper may be called on a document that has only just come: a registration
made behind the removal, while the removed one still has its page, brings
the removed one back whole in Chromium, with its active worker and the one
that waited, so that the next load is under the old worker at once, the
other bundle's worker waits beside it and that bundle's cache stands. That
failed `aPageIsBroughtBackToTheFirstBundle` once, in `chromium-desktop` in
the whole run of 2026-11-28, the machine's load at 10 to 14: the helper's
last look read `coming: true` and the second bundle's cache beside the
first's. Seen again on 2026-11-28 in `chromium-desktop`, by a scratch spec
of the helper's steps that was taken out again: in six runs left alone the
page's own `register` was called 1 ms to 7 ms before the helper's
`unregister`; with it held back until the removal had ended, the steps as
they were ended as the whole run's did, two times of two, the registration
back with `waiting installed, active activated` and the first of the two
loads controlled; with the document kept from registering they ended on the
first bundle alone, two times of two. The page that was left with the
registration that came back settled by itself within 3 s, one worker
active, none waiting and the first bundle's cache alone, the page asking
the worker of its own bundle to take over by that bundle's name (Task 29):
the client's update path has no part in the failure. With the removal
planted out of the helper and put back, the case fails at the helper's look
for a page under no worker. It does not wait a worker out, for two things
seen in
Chromium on 2026-11-22, by the DevTools' own worker events: a worker that
was told to take over (`skipWaiting`) did so only once the active one was
idle, some 30 s after the page's last request where the active worker had
been started again meanwhile; and a reload of the one controlled page made
in that time never ended, the load having been handed to the old worker as
the browser stopped it. **The client's own Reload waits for the takeover
before it reloads**, 5 s at the most (`TAKEOVER_MS` of `src/ports.ts`). John's
own Reload therefore makes that load only where the takeover outlasts the
5 s; a tab's own reload never makes it: where the worker still waits after
the port's wait the tab loads nothing, writes no record and stays `Update
ready` (the fix wave's X7). What a load in that state does in Chromium was
not known when this was written, the two observations named here and below
("Updates with two bundles") not agreeing. Since the parity pass's Task 40 a
test stages a takeover past the wait, `reloadAfterTheTakeoversCapStillLoads`
of `e2e/update.spec.ts`, with the active worker kept busy, and that load
ended, on the new bundle (below, "Updates with two bundles"). The other specs
of updates hold the order on the ordinary path.

*The worker as a test reads it* (`worker.ts`). `untilControlled(page)` waits
for the registration's active worker and loads the page once more where no
worker controls it, the worker claiming no page; `workerState(page)` is
`{ controlled, active, waiting }`, `active` the script's URL;
`cacheContents(page)` is each cache of the origin with the paths of its
keys, sorted, read from the page's `dump`, so of a page that keeps the
database; `apiFromWorker(page).stop()` gives the URL of every answer under
`/v1/` that a worker gave since, which must be none; and
`wholeOffline(context, off)` takes the whole context off the network, its
navigations and its worker's requests too, where `goOffline` cuts the calls
to hera alone by a route, which WebKit hands no request of a controlled page
to. `takeOfflineLines(guard)` takes the engines' own lines for the requests
that found no network, Chromium's and WebKit's, at a test's end.

*Web push with no push service* (`push.ts`). `newFakeSubscription()` is a
subscription of the fleet's fake push service, `{ endpoint, p256dh, auth }`;
`answerWith(201 | 404 | 410 | 429)` sets what the fake answers from now on;
`pushCalls()` is what it took, oldest first, each `{ status, topic, urgency,
payload, problem }` with the payload it opened in the clear. The record is
the run's, every project's calls in one list, so a test reads what was added
since it began. `stubPush(context)`, called before the context's first page,
has every page of it subscribe at the fake: `PushManager`'s `subscribe`
resolves a new subscription of the fake's, `getSubscription` the one in
force, which the test's process keeps so that a reload finds it, and
`Notification.permission` reads `granted`. The three that follow are
Chromium's alone. `deliver(page, payload)` hands a push to the page's worker
as the browser hands it one from a push service (the DevTools'
`ServiceWorker.deliverPushMessage`); `cards(page)` is the cards the worker
showed that still stand, each `{ title, body, tag, silent,
requireInteraction, data }`; `workerBadge(page)` is the count the worker
last set as the app's badge, 0 once it cleared it; and `tapCard(context,
tag)` gives John's tap on a card to the worker's own `notificationclick`.
**The cards and the badge are the worker's own list of what it asked the
browser for, and not the browser's**: Playwright's headless Chromium has no
notification service, so `showNotification` is refused there whatever a
test grants (`No notification permission has been granted for this origin`)
and `getNotifications()` lists nothing, and a worker's own `setAppBadge`
ends the worker (`Service worker restarted`). So before a push is delivered
the test sets `showNotification`, `getNotifications`, `setAppBadge` and
`clearAppBadge` on the worker's own registration and navigator, over their
prototypes'; the check of the payload, the card made of it and the click's
path are the client's code, unchanged. A tap is a plain event that carries
the card, since the browser's `NotificationEvent` takes none but a
notification of its own making. And in a profile that is not stubbed,
headless Chromium's Settings reads `Web push is blocked for this site in the
browser's settings`, its permission being `denied`.

*WebKit has no push at all here.* Playwright's WebKit has a `PushManager`
with no push service behind it: a page that asked it for its subscription,
as the client does once a pairing is in force and its worker is active, was
loaded anew by the engine and then answered nothing more, a test's
`evaluate` among it. So the fixtures take `PushManager` away from every page
of a WebKit profile, which then reads as a browser without web push, and
Settings draws no push block there; `stubPush` gives such a context a
manager of its own, with which the subscription, hera's four calls and the
fake are tested in WebKit too.

*Nor has the Firefox of the probes' project.* Playwright's Firefox has a
`PushManager` with no push service behind it too, and answers the same
question otherwise: it rejects with its own `AbortError`, `Error retrieving
push subscription.`, at each open of a paired page whose worker is active
and at each showing of Settings. Until 2026-12-04 the client told that
rejection once to its console as a fault of its own (`sync fault (internal):
AbortError`), and Settings drew the switch off and disabled, with no line;
the guard failed the test for the console's line, in a spec whose file
allows the worker (`e2e/look.spec.ts`; traced that day: no abort of the
page's own making, and nothing of the sync engine's). So the fixtures take
`PushManager` away from a Firefox profile's pages as from a WebKit one's,
and `stubPush` stands in there as well. And the client reads a manager that
rejects that question as a browser where web push cannot be had
(`src/core/push.ts`; the coordinator's ruling of that day, on J141): the
view is `unsupported`, Settings draws no block, nothing more is asked of the
browser or of hera, and no fault is written. One case gives a Firefox
profile the engine's own manager back to hold that
(`withEnginesPushManager` of the fixtures;
`aPushManagerThatRejectsTheQuestionReadsAsNoWebPushAndWritesNoFault` of
`e2e/push.spec.ts`, in Firefox alone).

*The later screens* (`appPage.ts`). `secondProfile(fresh)` pairs a second
browser in the test's own profile, `{ page, deviceId }`, left on Health; it
raises the alarm of a pairing on the worker's profile, and is revoked with
its profile. `openHistory`, `openHealth` and `openSettings` press the
navigation's entry and await the screen, `openHistory` once the page's
device has the pages of hera's history that a showing reads (`historyPaced`
of `e2e/fixtures.ts`; below, "The gateway's limit by address");
`alarmIds(page)` is the ids of the
alarms that Health draws; `syncNow(page)` tells the page that it is hidden
and shown again and awaits `live`, a sync from the cursor; and
`takeSettingsReports(guard, engine, drawings)` takes WebKit's report for
Settings' one select, the full swipe's, once for each time a test drew
Settings (below, "WebKit reports each `select`": the finding against the
filter's form holds for Settings' select as it stands). What the specs of
the History, Health and Settings ask alike is written there once:
`declaredPoll(ask)` declares the routine poll of `dev-prose`, A `Keep` and B
`Let go`, and pages it; `answered(page, id, typed, within)` takes A on the
item's screen, and `keepRecorded(page, typed, within)` awaits
`\u2713 Recorded` on the strip and `> Keep` in the pane, by `typedOnce`;
`raiseNotice(reason)` and `noNotice()` begin and end a notice of
`dev-limited`'s, by `setFleet`, and `noticeRow(page, reason)` is its row of
the stream; `toTheStream(page)` is the stream's root by its entry;
`markWindow(page)` and `sameWindow(page)` say whether a page was loaded
since; and `PROSE`, `LIMITED`, `STORAGE_LINES`, `HEX64` and `SYNCS` are the
titles, the lines and the patterns that more than one of them reads.

**The W2 runbook rows** (`e2e/stream.spec.ts`, `e2e/item.spec.ts`,
`e2e/dialog.spec.ts`). The native app's runbook (`app/README.md`, "Runbook"
and "What fixture mode cannot run") was run by hand in the Simulator; here
each row that concerns the stream and the item is a test named for it,
against the fixture fleet, and skipped where the run has no fleet. A test
runs in the projects that have what it needs: a pointer that hovers and a
keyboard in the two desktop projects, a finger in the two phone projects.
`AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/stream.spec.ts
e2e/item.spec.ts e2e/dialog.spec.ts` runs the three, in some five minutes
for a phone project and eight for a desktop one as their tasks timed them.
With what the fix waves and the parity pass added, as timed on 2026-11-26 at
background priority: `e2e/stream.spec.ts` alone takes some ten minutes in a
desktop project and four and a half in a phone one, and `e2e/item.spec.ts`
four, with the cases of the parity pass's Task 33 in them; and
`e2e/look.spec.ts` alone some seven and a half in any project.

| Test | Spec | The row it stands for | Projects |
|---|---|---|---|
| `theFixtureStreamShowsAfterPairing` | stream | "Task 40's steps", step 1: after pairing, the stream of the fixture sessions under its freshness line; the dot of an item not yet opened; and no row of the steward's question (J125, John's word of 2026-12-03) | all four |
| `anArrivalWhileAPointerIsDownComesAtTheEndAndNothingHoldsIt` | stream | J91, in the place of "What fixture mode cannot run", rows 1 and 2: with a pointer down on the list, `dev-menu`'s menu is opened, and its row is drawn at the list's end, under `NEW`, while the pointer is still down; no pill is drawn, and the lift moves nothing | all four |
| `aTapOnAnOptionButtonAnswersUnderTheHoldAndARiskyRowsButtonsAreTheDangers` | stream | J82: a routine question's row shows its options as buttons under their words, each inside its row, with no hover and no swipe; a tap in the phone projects and a click in the desktop ones answers by the screen's path under the hold, and the strip's Undo brings the row back with its buttons; the risky row keeps its `!` and has its options as buttons too, each in the danger's outline and none the primary one (J127, John's word of 2026-12-03; it had none until then); in the desktop projects Tab goes from the row's control to its options in their order; and, at every width, the first option begins where the row's line begins, under the question, and two options on one line stand half a rem apart (the integration pass of J82, at the coordinator's word) | all four |
| `theSectionsHeadersCountTheirOwnRowsWhateverTheGatewaySends` | stream | J126 (John's word of 2026-12-03, where J82 and C2.6 had the gateway's numbers): with each sync's `counts` given `questions`, `chats` and `notices` of 41, 17 and 23 by the test, and again with the three taken out, as a gateway older than the sections sends them, each header reads the number of the rows that stand under it and the title the number of them all | the two desktop projects |
| `anArrivalWhileTheListIsScrolledComesAtTheEndAndTheListStandsWhereItStood` | stream | J91, the same two rows for a list scrolled from its top: on a device of the test's own, with thirty rows joined (`longStream`) and `dev-menu`'s question answered, the list is scrolled 240 px from its top by its scroller's own `scrollTo`; `dev-menu`'s menu opened: its row is drawn at the list's end, under `NEW`, below the window, no pill is drawn, and the list stands at its 240 px; the page loaded anew then opens the list sorted and at its top, the question among the questions (his Refresh did that until J147) | all four |
| `aQuestionAnsweredAtTheTerminalUnderAPointerIsGoneAtOnce` | stream | J100, the same table's rows 3 and 4: a row whose item leaves under a pointer is gone at once, as with no pointer down, with nothing greyed kept in its place; a swipe that was under way on it went with it, and the lift that follows swipes no row, opens no item and writes nothing | all four; the swipe in the phone projects |
| `theFilterNamesWhatItHides` | stream | S5.5: the filter's bar says what it shows and how many rows it hides, and Clear brings them back | all four |
| `aRowsButtonsAndMenuWithoutTouch` | stream | S5.6 without touch: a row's own buttons under a hover, its More, and the context menu; and while the row's buttons are shown its age, where they stand, is not drawn (`visibility: hidden`) and keeps its room, so that no icon of theirs is drawn over it | desktop |
| `copyIdOnARowsMenuSaysCopiedOnTheNotice` | stream | John's J62 (the parity pass's Task 49): `Copy id` of `dev-menu`'s row's menu hands the test's own clipboard the row's id, the menu is gone, and the page's notice, recorded from before the press, said nothing, then `Copied` in the success tone, then nothing again; no item's screen opened and nothing was written to any item | desktop |
| `aSwipeAnswersARoutineRowAndOnlyThat` | stream | S5.6's guards: the label before the release, the hold, a risky row's Open alone, the screen's left edge | phone |
| `theKeysOfTheStream` | stream | the design's section 8, the stream's keys: J, K, Return, a digit and Y on the selected row, and none while a field has the focus; the row whose answer is undone is back at the list's end (J117), and the keys walk the list as it then stands | desktop |
| `aHeldDigitAnswersOnce` | stream | section 8: a key held down acts once | desktop |
| `aReturnHeldOnMoreOpensItsMenuAndPressesNothing` | stream | section 8, for the focused control's own press: Return held on a row's More and on the item's More opens the menu once, with the focus on an item that starts no write, Open pane on the row and Copy id on the item; its repeats, which are sent once that item has the focus, press nothing there | desktop |
| `aSecondPressAnswersNoRowThatMovedUp` | stream | S5.7, read for the pointer, under J100, on dev-menu's question and a declared poll, the list filtered to the two: a double click on a row's Mark read, and on its answer, is one request; the row that was pressed is gone at the press, the row under it has moved up with a control of its own where the pressed one stood, drawn waiting (read once it has slid there, J114: on its way it takes no pointer), and the second click does nothing; nor does a press of its own there inside the list's settle time; 400 ms after the row came up, past its settle time, a press where the pointer rests answers it, with no move of the pointer (John's word of 2026-12-02: the row his own answer brought up); an Undo of the Mark read brings the first row back at the list's end, under the second, which does not move for it (the hard rule, J117, John's word of 2026-12-03; above it, where it stood, until then), and the answer by a double click is to the row that stands first then | desktop |
| `aQuestionChangedUnderAPointerLeavesItsRowAsItWasAndItsNewRowIsAnsweredAsItReads` | stream | 7.6 on the list: a row drawn anew for a version under another digest shuts its open menu, drops the key selection and takes neither a press nor a digit for the changed row's settle time; after that time a digit still writes nothing, pressed twice, no row being selected, and a click answers with the digest of the version as the row then read, which hera refuses 409 `item_changed`; and once J has selected the refused row again the digit answers it, by the path `keyboard` and under that same digest, refused as the click's was (the rest of case 18 of the reviews' list, by the parity pass's Task 32) | desktop |
| `aPositronRowsTextComesIntoItsRowAndEveryRowWaitsItsSettleTime` | stream | C1.6 on the list, under J100 (until J82 `aPositronRowsAnswersTakeNoPressAimedAtItsOpen`, then `aPositronRowsAnswersTakeNoPressAimedAtTheRowUnderItNorDoesThatRowWhereItComesToStand`; under J91 `aPositronRowsTextMovesNoRowUnderAPointerAndItsWholeRowAtTheEndTakesNothingForItsSettleTime`, when the row drawn without its text was closed and a second row made): the page hidden and shown with the rows' text held back, the list is opened anew and the Positron row comes at its end of its first line alone; the pointer at rest on the answer of a declared poll above it, the text is let go: it comes into the row where it stands, one row of the item at the top and of the height it had (since 2026-12-03 a row that was drawn whole keeps its box while its text is away, `src/ui/look/keptBox.ts`; it was shorter meanwhile and grew until then); the poll under the pointer has not moved, and waits all the same, as every row that stays does when one grows: a press there answers nothing inside the list's settle time, and after it one press answers it; a digit on the Positron row, the focus in it, only selects it while its words are new; the poll, answered, is gone, the Positron row comes up and takes nothing for the list's settle time (`LIST_SETTLE_MS`), and after it one press answers it | desktop |
| `noRowSlidesUnderAPointerAsTheListsLastRowLeavesAtHisPress` | stream | the ruling Q8b under J100 and the list's kept extent (`src/ui/look/extent.ts`, 2026-12-03), on dev-menu's question and a declared poll, the list filtered to the polls of the fleet's own group, which are then its last rows, and the window made so short that a scroller with nothing held would come back by its last row's height when that row leaves: the last row's answer, one of its option buttons, takes that row out; the scroller stands where it stood and the row above with it, its answer where it was; where the pressed answer stood, under the pointer at rest, there is no row but the room at the list's foot, and a press there answers nothing, inside the list's settle time and after it; the row above is drawn waiting for that time, at its own place, and then takes his press once his pointer is brought to it (until 2026-12-03, as `aRowThatSlidUnderAPointerAsTheListsLastRowLeftTakesNoPress`, the row above slid down under the pointer there and waited) | desktop |
| `theUndoStripMovesNoRowWhateverBecomesOfIt` | stream | the ruling Q25 for the undo strip, on dev-menu's question and a declared poll, the list filtered to its polls, in the desktop projects with the steward's item open beside the list by the link to its tag (it is no row since J125; it was a third row until then): two answers under the stopped clock, by a full swipe on a phone and by the row's own button under a pointer, the hold ended by hera's word and by the page's tick before hera's receipt; read after every change of the document, each row where it is laid out (the slide that draws the rows under it up to there, J114, is `theRowsUnderARowHeAnsweredSlideUpAndOnlyThen`'s), no row and no option of an open item moves but by the answered row's own leaving, the strip goes through each of its steps, on a phone it is never taller than the room at the scroller's foot, a press where it stands over a row reaches neither the row nor a button of it, and the list's end stands clear of it (read on a phone while a row is left in the list, which is at the first answer: the second takes the last, since J125); and the empty strip is a status with no height | all four |
| `theUndoStripMovesNoOptionWhileTheItemsContextIsBehind` | stream | the ruling Q29, in a window 479 px tall, where the item's panel offers its Context button and flows from the pane's top, under the stopped clock: dev-menu's question answered on the item's screen, after which the pass is on a declared poll under the strip of the answer just made, and dev-menu's next question answered by its row's own button while the poll's item is open beside the list; read after every change of the document, an item's panel, its question and each option stand where they stood at the first state that drew that item, through every step of the strip, its coming among them (the item the pass goes on to at his tap starts its panel under its own question, whose lines are its own: in chromium-phone dev-menu's takes two and the poll's one). On a phone, 390 by 479, the item is the one pane: the first answer alone is made, and at every state that draws the strip its foot stands no lower than the panel's top (the parity pass's Task 17) | all four: both answers in the desktop projects, the first in the phone ones |
| `theNoticeLineMovesNoRowAsItComesAndGoes` | stream | the ruling Q25 for the notice line: a link that names no item brings the stream with `No item for that link.`, hera's answer for the tag held back until the page is watched; each row stands where it stands in the stream with no notice, while the line is there and once it has gone | all four |
| `nineHostsOutOfReachAreOneWholeSegmentOfTheFreshnessLine` | stream | John's word of 2026-12-03, with nine hosts lost at once ("why is there a weird "... ... ... ..." at the top of the Inbox pane?"): a sync whose health names nine hosts out of reach, the stream's opening held so that the sync's health stands (the line then begins `Offline \u00B7 last synced` and the time): the line says them in one segment, `9 hosts unreachable`, names none, is one line as tall as it was, and that segment is whole: where the line is too short for both, the connection's segment gives way and no other (bf661ed2; both were cut alike when the case was written, the line being 116 px shorter than its pane for the room kept free for `Update ready`); hera's own sync again, and the segment is gone | all four |
| `theListsHeadingAndItsFreshnessLineKeepToOneLineAndMoveNoRow` | stream | the ruling Q28, the list filtered to its polls: under the longest words the fleet can be made to give (a sync whose health says the scanner silent, the notifications down and a host of a long name out of reach, with two notices of that host's joined, since the heading counts the list's rows (J126) and names a host only for rows of its own; the stream's opening held so that the line reads Offline besides; on a profile of the case's own, which keeps the notices; hera has said the steward's question, which the page holds and the Inbox lists no row of, J125) and under the shortest, the heading and the freshness line are one line of one height, cut at their end with their words whole in the page, and no row stands anywhere else; the empty notice is a status with no height; and a failed pairing's line stands over the list and takes no room from it | phone |
| `aSwipeBegunInsideTheListsSettleTimeSendsNothing` | stream | the rulings Q8, Q8b and Q26, on dev-menu's question and a declared poll, the list filtered to the two, under the stopped clock: the first row answered by a full swipe; the same swipe at once on the row that came up, released inside the list's settle time, sends nothing; begun inside it and lifted once the row waits no more, it sends nothing either; neither shows a label; and a swipe begun after it answers the row once, by the path `swipe` | phone |
| `aDigitWritesFromTheStreamOnlyWithTheFocusInTheSelectedRowAndTheRowInView` | stream | the ruling Q4, cases 6 and 7 of the reviews' list, on dev-menu's question and a declared poll, the list filtered to the two: J at once after the filter panel's Done gives the first row the focus, and the row keeps it; with the focus taken by Tab to the Filter's button a digit only selects; with the selected row wheeled out of the scroller's box the first digit sends nothing and brings it back, and the second answers it once, by the keyboard's path; and after Tab from the first row onto the second row's control the second is the selected one, a digit answers it, and nothing goes to the first | desktop |
| `aRowUnderItsMenuTheFiltersPanelOrTheReviewTakesNoAnsweringKey` | stream | section 8, under what stands over the list, case 10 of the reviews' list, by the parity pass's Task 31, on a device of the test's own whose clock is the test's: a declared, routine poll's row is selected by J; under the review of the answers not sent, which holds `dev-menu`'s answer given more than ten minutes ago offline, under the filter's panel, with the focus where the panel put it and with the focus on the selected row, and under the row's own menu, a digit, Y and E write nothing to any item and open none; Escape shuts each; after the menu's Escape the focus is on the row's More again and the same digit answers the row, once, by the path `keyboard`, which its session takes; and the answer that waited is discarded under the review and never sent | desktop |
| `aDelayedAnswerKeepsTheRowsButtonsBusyUntilItLands` | stream | the screens' review, U4, case 21 of the reviews' list, by the parity pass's Task 32, on a declared, routine poll of `dev-prose`'s, whose row offers its two answers, Mark read and Chat, under a hold of 5 s: with the row's Chat held back on its way to hera (`holdBack`) the row stands, each of those four buttons is disabled and says `aria-busy`, its More is not, and a press where the first answer stands sends nothing; once the call has landed the chat is pushed beside the list and the four are the row's own again. An answer's row needs no such wait to be seen, since it leaves the list at the press: with the answer held back no row of it stands, the strip reads `Answered A \u00B7 dev-prose` with Undo and its bar, which stands whole from the tap until hera's 202 names the hold; the session then takes its one answer | desktop |
| `aRowRefusedFromItsMenuComesBackWithNoMenuOpenAndTheFocusUnmoved` | stream | case 22 of the reviews' list, by the parity pass's Task 32: `dev-menu`'s question is answered from its row's menu, opened by More, and refused by the test in hera's own form (`refuse`, 503 `host_unreachable`): the answer went once, by the path `screen`, the strip reads hera's line, and the row is back with no menu open on it, its More not expanded and the focus nowhere; nothing reached the pane | desktop |
| `theContextMenuOnARunsHeaderHoldsNoArrival` | stream | S5.7, case 23 of the reviews' list, its first half, by the parity pass's Task 32, as J91 leaves it: the secondary button comes down on a section's heading and is not let go, the engine asks for its own menu at that press, and the page hears no lift; the list holds nothing, and `dev-menu`'s question, asked then, is drawn at the list's end, under `NEW`, with no pill, no row that stood having moved | desktop |
| `aBlurWithAPointerDownHoldsNoArrival` | stream | case 23, its second half, as J91 leaves it: the mouse comes down on a section's heading and stays down; the window is told that it lost the focus; the list holds nothing, and `dev-menu`'s question, asked then, is drawn at the list's end, under `NEW`, with no pill, the button still down, no row that stood having moved | desktop |
| `aRowOfAnItemBehindThePassShowsItAndItsMenuOpensThePane` | stream | case 29 of the reviews' list, by the parity pass's Task 33, on a device of the test's own, at 1,440 and at 800 wide, the list filtered to its polls, one of them joined to the page's syncs (the steward's question was the other poll until J125 took it out of the Inbox): `dev-menu`'s question is opened from its row and J moves the pass on, the entry's path following it; a click on `dev-menu`'s row, the row of an item behind the pass, shows the question again in one new entry whose state names it; Open pane from that row's menu pushes the session's pane, an entry at the same path whose state names the pane, under the heading `Pane dev-menu`; and a click on the row while its pane is in front is the way back to the item, in the item's own entry and with the history no longer; from there the browser's Back returns to the item the pass had come to | desktop |
| `openPaneTwiceFromARowsMenuIsOneEntry` | stream | case 30, by the parity pass's Task 33, on a device of the test's own: `dev-menu`'s question opened from its row, and Open pane chosen from the row's menu twice: after the second the pane stands, `history.length` and the entry's state are as after the first, and one Back of the browser returns to the item | desktop |
| `theCoverShutsEveryDialogAndNoneReopens` | stream | case 33, what stands over the list, by the parity pass's Task 33, on a device of the test's own whose clock is the test's: the review, which holds `dev-menu`'s answer given more than ten minutes ago offline, and on a phone the filter, each a modal dialog: the page hidden, no dialog is open under the cover; shown, none opens by itself, and the answer waits under the review still. In the desktop projects the filter's panel and a row's menu, which are no dialog: the panel is in the page under the cover and stands open once the page is shown; a row's menu is of one drawing of the list, which is opened anew when the page is shown again (J91), so the row stands and no menu is open. The answer that waited is discarded unsent | all four; the filter's sheet in the phone projects, the panel and the menu in the desktop ones |
| `aPressAsTheHoldEndsReachesNoRow` | stream | Review Focus 1, by the parity pass's Task 18, on a device of the test's own with a list of thirty and the page's clock stopped: a declared poll is answered by a full swipe; with the clock at the hold's end a tap at the point where the Undo stood lands on the strip, writes nothing and opens no row, the strip's region saying `data-holding`; once the settle time has passed and hera's outcome has come and gone, a tap at the same point opens the row that stands there. And two taps a pixel and a half inside the strip's edges, one while the Undo stands and one inside the settle time, are the strip's: no row opens, nothing is written and no hold is undone | phone |
| `aPressOnTheNoticeReachesNoRow` | stream | the ruling Q25, by the parity pass's Task 18: with a long list scrolled until a row stands at the scroller's top, a link that the test has hera refuse for its rate raises a notice of four lines over that row; a tap in the middle of what the notice covers of the row, and a tap a pixel and a half inside the notice's lower edge, are the notice's: no row opens, no button of a row takes either, and nothing is written | phone |
| `aRowBroughtIntoViewFromAboveIsClearOfItsSectionHead` | stream | the parity pass's Task 18: in a long list whose last row has the focus, K brings three rows in turn into view from above, and each stands clear of its run's heading, which stays at the scroller's top, and takes a press a pixel under its top edge | desktop |
| `theThirtiethRowIsInViewAndSelectedAfterBack` | stream | case 36, by the parity pass's Task 33, on a device of the test's own with thirty notices of a host out of reach joined to its syncs and the stream's opening held: the host's one group stands shut, with its thirty items; opened, its thirtieth row stands below the window, and is brought up and opened; the item's way back draws the list anew with that group open again and the row in view and selected, and no frame of the list drawn anew shows it without that row in view (the polish wave's audit 1, row 1; the frames are read by `e2e/support/placed.ts`, and with the place taken in an effect after the paint the test fails, two frames at the list's top); and a touch on the list, which opens nothing, lets the mark go | phone |
| `theRowALinkBroughtThePageToIsInViewInTheListsFirstFrame` | stream | the polish wave's audit 1, row 1, for the row a link names (`LinkArrival`): on a device of the test's own with a list of thirty, the page is loaded at the link of the list's last row, which stood below the window; the row is ringed and in view, and every frame that drew the list with rows drew it with that row in view. It holds with the arrival in an effect after the paint as well, in Chromium and in WebKit: a page that loads draws more than once before its first frame, and a drawing's waiting effects run before the next drawing. So it guards the first frame, and is no proof of the change | desktop |
| `aRowsMenuWithNoRoomUnderItHangsAboveItsRow` | stream | the polish wave's audit 2, row 1 (`menuHangs` of `src/core/stream/selection.ts`, `placeRowMenu` of `src/ui/stream/RowMenu.tsx`): on a device of the test's own with a list of thirty scrolled to its end, the menu of the last row, opened by its More (on a phone, the More a swipe from the row's end leaves) and with a mouse by a right click as well, says `data-place="above"`, stands whole within the scroller's box, and opening it neither scrolls the list nor makes it longer; the menu of the first row, which has room, hangs under its row. Without the change it fails: the menu is cut by 125 px at the scroller's foot and the list grows by as much | all four |
| `aRowsMenuShutByAPointerLeavesTheListWhereHeScrolledItAndEscapeBringsItsRowBack` | stream | a menu shut by a pointer moves no list (the coordinator's word of 2026-12-03; `openerComesIntoView` of `src/core/stream/over.ts`, by the last hand that `src/ui/look/hand.ts` heard), in a list of thirty joined notices: the first row's menu opened by its More and the list turned away by the wheel, a press on the foot band shuts the menu, the row's More has the focus again and the list stands where the wheel left it (it came back to the row before, the focus bringing its control into view); opened and turned away again, Escape shuts it, the More has the focus and is brought into view, since the keyboard's place must be seen; and the filter's panel beside a detail, whose button stands in the list too, shut by a press outside it, leaves the list where it stood | desktop; Firefox |
| `aSheetClosesByAPressOnItsScrimAndByNoSelectionDraggedOutOfItsField` | polish | the polish wave's audit 2, row 8 (`useModal` of `src/ui/look/useModal.ts`, `ScrimPress` of `src/ui/look/scrimPress.ts`): the Reply's sheet over `dev-menu`'s question, with a text typed; with a mouse, a selection dragged from the field and let go over the scrim leaves the sheet standing with its text (before the change it closed the sheet, in Chromium and in WebKit); a press on the scrim, at the place of a control of the page behind, closes the sheet and presses nothing behind it; the text is there when Reply is opened again, and Escape closes the sheet; nothing is written. The dialog says no `closedby`: with `closedby="any"` this test's press with a finger pressed the item's way back in `webkit-phone`, the sheet being gone before the press's click | all four, and Firefox; the drag in the desktop projects |
| `markReadSaysWhyItCannotBePressedAndAPickMovesNothing` | polish | the polish wave's audit 2, row 7 (`src/ui/look/Reason.tsx`; `pickNotices` of `src/core/lines.ts`), on a device of the test's own with three notices joined: with Select on and nothing picked, Mark read is disabled and names the line under the tools, `Pick the notices to mark read.`; a notice picked enables it and empties the line, whose room is kept, and neither the first row, nor the picked row, nor the button moves; nothing is written | all four |
| `theLetterSheetsSendSaysWhyItCannotBePressedAndALetterMovesNothing` | polish | the same row, for the letter sheet of a steward's question (the wire sample `steward-ready`, joined, and opened by the link to its tag: it is no row of the Inbox since J125): Send, before a letter is chosen, names the line under the letters, `Choose a letter first.`; a letter chosen enables it and empties the line, and neither the options' list, nor the field, nor Send moves; nothing is written | all four |
| `aMenuMovesByItsKeysAndShutsWhenTheFocusLeavesIt` | polish | the polish wave's audit 2, row 9 (`menuKeys` and `menuMove` of `src/ui/look/menuKeys.ts`), on a device of the test's own with three notices joined: a row's menu, opened by its More, says `role="menu"`, each item `menuitem` with `tabindex="-1"`, and More `aria-haspopup="menu"`; Home, End, Down and Up move the focus among the items, round both ends, and none of them, nor J, scrolls the list, selects another row or opens anything; Tab shuts the menu with the focus on a control outside it; Escape shuts it with the focus on More, and so for a menu a right click opened; the item's bar's menu moves by the same keys, and Escape gives its More the focus; nothing is written | desktop, and Firefox |
| `theHoldsBarIsTheAccentInFirefox` | polish | the polish wave's audit 2, row 6 (`.strip progress::-moz-progress-bar` of `src/styles/base.css`), in the gallery's strip with its Undo: the colour Firefox computes for the bar's value is the look's accent, in both themes, and is not the track's; without the rule it is Firefox's own blue, `rgb(0, 100, 180)`. The other engines give no computed style for their parts, and are read off a picture (`theHoldsBarShowsItsValueOnItsTrackInBothThemes`, which passes in Firefox too) | Firefox |
| `aNoticeWaitsWhileASheetStandsAndIsShownWhenItCloses` | polish | the polish wave's audit 1, row 13 (`NoticeBoard.yieldTo` of `src/core/notice.ts`, told of a sheet by `sheetsOpen` of `src/ui/look/useModal.ts`), on a device of the test's own with the page's clock stopped: Copy id of an item's menu says `Copied` on the notice; the Reply's sheet opened then, the notice shows nothing for as long as the sheet stands; the sheet closed half a second later, the notice says `Copied` again, and goes when the passing line's own time is over. Without the change the notice says `Copied` behind the sheet. The session ends its passing line 2 s after it was set, shown or not: one that waits longer than that under a sheet is gone unseen, as under the strip's Undo | all four |
| `anItemOpenedInOnePaneAndAnUndoThatGoesLeaveTheFocusOnTheQuestion` | polish | the polish wave's audit 1, row 15 (`src/ui/item/focusHome.ts`), on `dev-menu`'s question with the hold at 5 s and the list held to its questions: on a phone the question of an item opened from its row has the focus, the page scrolled by nothing (without the change nothing has it), and beside a list nothing is done to the focus, which is where the engine puts it after a click (on the row's opener in Chromium and Firefox; on nothing in WebKit on a Mac, which gives a clicked button none, as Safari does), and the keys go on from the row without it: the row is the selected one, a Tab comes to a control of the same row, J takes the pass and the selection on from the item, and the answer is made by its digit; an answer by its option on a phone, the strip's Undo given the focus and left until its hold is over: the focus is then on the question of the item the pass went on to (without the change, on nothing); the answer stands, recorded | all four |
| `returnInTheReplysFieldSendsAndDoesWhatSendDoesWhereSendCannot` | polish | John's J115 (2026-12-02; audit 2, row 13; `returnStep` of `src/ui/item/returnSends.ts`), on the Reply of `dev-menu`'s question with the hold at 5 s: the field says `enterkeyhint="send"`; Return on an empty field closes nothing, puts no line break in the field and sends nothing; on two pasted lines it is refused under the field with `One line only: no line break or tab.`, the text kept; Shift-Return is a line break; on one line it sends the Reply once, the sheet closes and the strip says `Replied`; the Reply is undone inside its hold | all four, and Firefox |
| `returnInTheLetterSheetsFieldSendsOnceALetterIsChosen` | polish | the same for the letter sheet of `dev-steward`'s question, opened by the link to its tag (no row of the Inbox since J125), on a device of the test's own: with a condition typed and no letter chosen, Return sends nothing and the sheet stands under `Choose a letter first.`; with the letter A chosen, Return in the field sends one answer, A with the condition by the path `screen`, and the sheet closes; the answer is undone inside its hold, and the screen, which had gone on to an item of the Inbox, comes back to the question though it is no row (the Undo's return is for the item he un-answered) | all four, and Firefox |
| `aPagePutAwayAndShownAgainMovesNoRowAndWhatCameMeanwhileIsAtTheEnd` | still | John's word of 2026-12-03 (what he sees never changes under him; what is new goes to the end), read at every animation frame: the page put away for 2 s and shown again with nothing new, and put away, a poll declared meanwhile, and shown again: no row that stood has another box, other words or another label on a control in any frame, and the poll stands after every row, under `NEW` (on main's source before the change it fails: four rows down a row's height, 91 ms after the page is shown) | webkit-phone, chromium-desktop |
| `heraLostAndFoundAgainMovesNoRowAndWhatCameMeanwhileIsAtTheEnd` | still | the same with hera lost and found again, dev-menu's question having come meanwhile: the rows stand through both, and the question is at the end, under `NEW` | webkit-phone, chromium-desktop |
| `aRowHeraTakesOverARestingMouseStandsThroughHisNextAnswerAndLeavesWhenTheMouseLeavesTheList` | still | J147's rule for a row hera takes over a mouse at rest: dev-menu's question and two polls come while the list is shown, the mouse rests on the first poll's answer, and the question is answered at its terminal: its row stands as a row of what was, every control of it disabled, reading `No longer waiting`, and in every frame the control under the mouse is the same and no row has another box; it stands through his own answer where the mouse rests, at which his poll goes and the next comes up, and through the frames after it, while the session's chat says what he answered and keeps its box (`data-held`, wherever it reads otherwise than when the list was opened); and when the mouse leaves the list for the pane it goes, and no row over it moves | chromium-desktop, firefox-desktop |
| `aRowOfWhatWasLeavesWhenTheMouseMovesAboveItAndARowTakenUnderOrBesideTheMouseLeavesAtOnce` | still | the rule's other ways, each with a mouse: a row of what was over a mouse at rest stands through the page put away for 2 s and shown again, the control under the mouse the same in every frame and no row with another box (f84dffbc; without it the row goes at the hiding); it goes when the mouse moves onto the row over it, and nothing where the mouse came to rest changes; a row hera takes UNDER the mouse's row is gone at once, the row under the mouse not moved in any frame and its control his again after the settle time; and with the mouse beside the list a poll hera takes is gone at once; in no frame of the last two is a row of what was drawn (let go after the paint it was drawn in one) | chromium-desktop, firefox-desktop |
| `aRowHeraTakesOverHisTapStandsThreeSecondsAndATapOnTheRowThatComesUpThenIsHeldForTheRestTime` | still | the rule under a finger, on a list longer than the screen and scrolled to its end, hera's word of the question kept from the page until the test lets it through (`streamsCanBeHeld`): he answers the first poll by a tap, the second comes up, and the page then hears that hera took the question over his tap: its row stands, the second poll's answer in one place meanwhile, until 3 s after his finger lifted (`AIM_MS`), through the scroll the engine makes as the list closes up; it goes then, the poll comes up, a tap at its answer at once finds it waiting and sends nothing, and one after the rest time, 600 ms from the row's going (`REST_MS`: a row another hand brought up; until `fdd73044` the name said the settle time), answers it | webkit-phone |
| `aRowHeraTakesOverHisTapLeavesWhenHeScrollsTheList` | still | the same list and tap, and then his finger scrolls the list, as the engine tells the page of it (the touch down, moved and cancelled for a pan, and the list scrolled): the row of what was is gone at once, well inside the three seconds | webkit-phone |
| `aTapOnARowThatCameUpByAnotherHandsDoingIsHeldForTheRestTime` | still | the lead's ruling of 2026-12-04 (J139 keeps 300 ms for what his own press brought up; what moves by itself holds 600), on dev-menu's question and a declared poll under it, no finger on the list: the question is answered at its terminal, its row goes by itself and the poll comes up; the poll's answer is drawn live within 1,000 ms of that (the screen's settle timer, `58c090b1`), a tap on it 400 ms after the row came up sends nothing, and one at 700 ms answers the poll, once (in chromium-phone at 800 ms or later, no sooner than 400 ms after the first: Chromium counts a second tap within its double-tap interval as a double click, `detail` 2 at a gap of 250 ms and 1 at 400 and 700, WebKit's 1 always, and the stillness takes no later click of a double click; Chromium with a finger is the stricter, and no rule is changed for it) | the phone projects |
| `aRowHeraTakesOverARestingMouseWhileThePageIsPutAwayStandsWhenThePageIsShownAgain` | still | J117 through a page's hiding, on two declared polls, the mouse at rest on the second's first answer: the page is put away, the first poll's session asks anew, so that hera takes the row over the mouse, and the page is shown again: the control under the mouse is the same in every frame, the list's last rows are the row of what was, the mouse's row and the new question, and his click answers the row it rested on (red without the guard of `826c8cb6` that a mouse's leaving told while the page is hidden is none of his) | webkit-phone, firefox-desktop |
| `aQuestionThatChangesLeavesItsRowAsItWasAndItsNewFormAtTheEnd` | still | the same for a question that changes under its item's id, the first step of dev-menu's form answered at its terminal while a mouse rests on its row (J147: a row of what was stands only where a pointer rests on it or under it): the row that stood stands as it was, reading the first step's words and `Changed: see the end`, and the item's row with the second step's words is at the end, under `NEW` | webkit-phone, chromium-desktop |
| `aPositronRowKeepsItsBoxWhileItsTextIsAwayAndNoRowUnderItMoves` | still | the same rule for a Positron row whose text the page let go of when it was put away (C1.6), the read of the text held for 2 s by the test's own route: with the row above four others, the page is put away and shown again, and in no frame has a row another box or the rows another order; the row offers no answer meanwhile and is whole again at the end (without `keepBoxes` it fails: the row 154 px to 64 px at 38 ms, four rows 90 px up, and down again at 2 s) | webkit-phone, chromium-desktop |
| `anItemsOptionsStandAsTheyWereWhenItsQuestionChangesAndTheNewOnesComeAtHisPress` | still | the same rule on an item's own page, every control of its panel read at every animation frame (`watchPanel`): the first step of dev-menu's form answered at its terminal while its page is open: no control of the panel has another box or other words in any frame, each is disabled, `Changed` with Show new version is laid over the screen's head and reaches no control, and his press there brings the second step's options | webkit-phone, chromium-desktop |
| `anItemsOptionsStandAsTheyWereWhenHeraTakesItAndItsLineIsOverTheScreensHead` | still | the same for dev-menu's question answered at its terminal while its page is open: the options stand as they were, disabled, and the line the item closed on, with its Next, is over the screen's head (without `kept.seen` the options go and the bar's first control stands 107 px lower) | webkit-phone, chromium-desktop |
| `theRowsUnderARowHeAnsweredSlideUpAndOnlyThen` | polish | John's J114 (2026-12-02; audit 1, rows 10 and 12; `src/ui/look/slide.ts`), on dev-menu's question answered from its row by its first option, a click and on a phone a tap, read frame by frame: the row is in no frame after the press's; the row under it is drawn from where it stood to a row's height higher through places between, never back down, and stands at its end with no animation left on it before the list's settle time is over; in every frame of the slide a press where the row is drawn reaches nothing of it, and at its end reaches it; the scroller stands still. His Undo brings the row back at the list's end and moves no row that stood (J117), and the page loaded anew opens the list sorted (his Refresh sorted it until J147). The same answer for a reader who asked for less motion: the row under it is in two places only, and nothing is animated. And the question answered at its terminal, which is no press of his on this page, with no pointer on the list: its row leaves by itself (J147), in no frame a row of what was, and the row under it is in two places only, where it stood and a row's height higher, with nothing animated | all four |
| `aHeadKeptAtTheListsTopStaysThereWhileTheRowsUnderItSlideUp` | polish | J114 in a list that is scrolled, with the stream's sections one list and a section's head kept at the scroller's top: thirty notices joined and two polls above the fleet's questions, the list scrolled past the head of its first section until dev-menu's row stands just under it, and that question answered from its row; the rows under it slide up as in a list at rest, the head stands at the scroller's top in every frame, before the press, through the slide and after it, with no animation on it, and the scroller stands where it was scrolled to | all four |
| `aRowHeAnsweredAtTheListsEndMovesNoRowOverItAndHisUndoPutsItBackAtTheEnd` | polish | the list keeps its extent when a row he dealt with leaves it (`src/ui/look/extent.ts`; the browser pass of 2026-12-02, where a list scrolled to its end was brought back by its browser at his answer, the rows over the answered one coming down, and his Undo put the row back into a list that stood elsewhere), on dev-menu's question answered from its row with the hold at 5 s, two joined polls above it, in a window made so short that the list is 48 pixels longer than its scroller, and scrolled to its end: at his answer the scroller stands where it stood and is scrolled by nothing, no row over the answered one moves, the row under it slides up a row's height and ends there (J114, which was skipped here before), the list is as long as what is shown of it by the room at its foot, `.stream-held`, in which nothing is drawn, and the foot band is where it was; his Undo puts the row back at the list's end, after every row that stood, and moves none of them (the hard rule, J117, John's word of 2026-12-03; until then it put every row where it had stood), and the page loaded anew, which opens the list sorted, and a scroll to the end put every row and the scroller where they stood, with no room held; answered again and scrolled up by hand, every row is drawn lower by exactly what was scrolled, the room is shorter by as much, and the list scrolls no further down than it stands, and at its top it fits its scroller; undone again; and the question answered at its terminal with the list at its end and a mouse at rest on the row under it, where its row stands as a row of what was (J147), holds nothing, the list as long as it was and the scroller where it stood | all four; Firefox |
| `anOptionTapShowsTheNextItemAtOnceAndIsHeldThenRecorded` | item | "Task 40's steps", step 2, first half: an option's tap, its strip with Undo, the receipt, the pane moved on | all four |
| `anUndoInsideTheHoldSendsNothing` | item | step 2, second half: Undo inside the hold, hera's `cancelled`, the steward's pane as it was; the steward's question is opened by the link to its tag (no row of the Inbox since J125), and the Undo brings the screen back to it all the same | all four; Z in the desktop projects |
| `theItemScreenReadsAsTheDesignDrawsIt` | item | S6.1 to S6.4: the header, the status, the question, the default line, the options, the command of a permission dialog, its refusing option first, and its Chat as the router copy has it: `Chat (No, then chat)`, or no Chat at all where hera disables it (5b163848, John's word of 2026-12-03: a control he cannot use is not drawn; `Chat` disabled under hera's reason until then); and the screen's order on `dev-menu`'s item (J121, J124: title, metadata, buttons, description): right under the bar the question and then the header's lines, under them the panel with the answers, under the panel what scrolls with the description in it, and the same order in the document, which Tab follows | all four |
| `aNoticeIsReadAndThePassGoesOn` | item | S5.7 and S8.3: a notice's Next and Mark read, and the end of the pass, where in one pane the screen gives way to the list and beside a list the detail shows no item and no line (J126; it read `End of stream` or `Stream clear` there until then) | all four |
| `aLinkToAnItemThePageDoesNotHoldIsReadByItsTag` | item | D14: an item read from hera by its tag, and the two lines of a link that opens none | all four |
| `thePaneTheChatAndTheSessionOpenTheirLaterScreens` | item | the session's pane and the session's detail, which W4 built, each pushed over the item and left by its own way back, and the chat's own screen, which W3 built; and what the history's state holds of each; and the pane's heading reads `Pane dev-menu` (J63); the steward's item, whose menu opens the chat, is opened by the link to its tag (no row since J125) | all four |
| `copyIdOnAnItemSaysCopiedOnTheNoticeAndCouldNotCopyWhereTheBrowserRefuses` | item | John's J62 (the parity pass's Task 49), on `dev-menu`'s item: `Copy id` of the item's menu hands the test's own clipboard the item's id, the menu shuts, and the page's notice, recorded from before the press, said nothing, then `Copied` in the success tone, then nothing again; with a clipboard that refuses the write as a browser does, the same press goes on to `Could not copy.` as a warning and then nothing, five readings in all; nothing was written to any item | all four |
| `anItemsMenuIsShutByAHiddenPageAndByAPaneAndADigitThenAnswers` | item | case 49 of the reviews' list, by the parity pass's Task 31, on `dev-menu`'s item and a device of the test's own: with the item's menu open the page is hidden and shown, and no menu is open; with it open again the session's pane is pushed over the item by a click of the bar's Pane that the page itself makes and left by Escape, no pointer pressed and no focus moved between, since a press outside a menu shuts it and, since the polish wave (audit 2, row 9), so does the focus leaving it (the menu's button is held to `aria-expanded="true"` and its entry to the focus, before the click: the fix wave's Task 57; until the polish wave the test gave Pane the focus and pressed Return), and no menu is open; each time a digit then answers, by the path `keyboard`, and is undone inside its hold, and nothing of either reaches the pane | desktop |
| `anItemJustDrawnTakesNoTapUntilItsWaitIsOver` | item | S6.5, the item's wait: at an item's first drawing, and on the item the pass moves on to, the options are drawn disabled and busy, a tap where one stands sends nothing, and one tap answers once the wait is over | phone |
| `aDoubleTapOnAHighRowAnswersNothing` | item | S6.5, what case 24 of the reviews' list still owed, by the parity pass's Task 32, on a device of the test's own with a list of thirty notices and a routine poll of its own, under the stopped clock, and six questions joined above that poll (`longStream`'s third argument), so that the list can be scrolled to bring the poll's row anywhere: the poll's screen is opened once, to read where its two options stand, under its title and its metadata near the pane's head (J121, J124; at the pane's foot before, when the case was of a low row), and left; the list is scrolled until the row's own control, its lines, stands where one of them stood (its option buttons under them answer at a tap, and are not what the first tap is aimed at); the row is tapped at a point inside the option's place and what the list shows of that control, clear of a section's head kept at the list's top, and 150 ms of the page's clock later the same point is tapped again, where that option then stands, drawn waiting: nothing is written; once the wait has had its time one tap there answers, by the path `screen`, which the session takes | phone |
| `aKeyAtOnceAfterTheScreenChangedAnswersNothing` | item | the same wait for the keys: a digit at once after Show new version, and at once after J, answers nothing, and the same digit answers once the wait is over; J starts from a poll joined to the page's syncs (the steward's question until J125) | desktop |
| `theStripsUndoBringsTheItemBackWhileTheFilterIsOpen` | item | S6.6, case 39 of the reviews' list, by the parity pass's Task 32, on `dev-menu`'s question under a hold of 5 s: the question is answered on its screen and the pass moves on; the list's filter is opened beside the item, a panel and no modal sheet; and the strip's Undo is pressed, by Return with the focus put on it and no pointer pressed, so that the panel stands at the press and after it, and then, on a second answer, by a click, whose pointer shuts the panel: each time the item is back on screen with its options and hera has cancelled the hold, and nothing of either answer reaches the pane | desktop |
| `noLineMovesAnOptionAsItComesAndGoes` | item | the parity pass's Task 17, in a window 390 by 479 with `dev-menu`'s question open and its context behind: Chat about this is refused by the test in hera's own form (`refuse`, 422 `chat_unavailable`), and its line is the page's passing notice, laid over the top of the panel and gone 2 s on; then, with the stream's opening held, the page's syncs are given a health that says the scanner silent and the notifications down, and the freshness line, two segments longer, wraps past its one line. Every option is read before, while and after each line stands, in one reading with the line's own words, and stands where it stood; the one write to an item is the Chat that the test refused | phone |
| `aRefusedAnswerHeWentOnFromLeavesTheItemHeIsOnAndItsSheetAsTheyAre` | item | J104's word on a refusal, on the ground of case 26 of the reviews' list (until J104 `aSheetIsNotDrawnOverTheItemTheStreamMovedToAndDoesNotReopen`, when a refusal brought the pass back), the list filtered to its polls: `dev-menu`'s question is answered by a tap, its call held by the test, and the screen goes on to another poll, the router's card of the wire sample joined to the syncs of a device of the test's own (the steward's question until J125), whose Reply is opened, a text sheet; the call is then refused in hera's own form (409 `item_changed`, staged, so that it reaches hera in no form): the strip reads hera's line, the screen is still the other poll's under the sheet he opened, and `dev-menu`'s question, a row of the list again, opened from that row takes an answer as before, with no sheet over it | all four |
| `theCoverShutsEveryDialogAndNoneReopens` | item | the addendum's 4.15, case 33, the item's two sheets, by the parity pass's Task 33, on a device of the test's own with a poll of six options joined to its syncs: the Reply's sheet on `dev-menu`'s question, a text typed and never sent, and More options on the poll of six, each a modal dialog: the page hidden, no dialog is open under the cover; shown, none opens by itself; and Reply opened again by hand holds the text. Nothing is written to any item | all four |
| `aColdItemGoesBackToTheStreamInItsOwnEntry` | item | D14 and J56, case 35, by the parity pass's Task 33, on a device of the test's own: `dev-menu`'s question opened from its row is one entry whose state names it, and the browser's Back leaves it, through a reload too; a move of the pass, by J or by the down chevron on a phone, writes no entry, the entry's path and state follow it, and a reload shows the item the pass moved to; and the question loaded cold at its own address has an entry that names no item, whose way back, and in the desktop projects Escape and the way back from the end of a pass that the list's filter holds to the polls (where a Review stood until J126 took the end's line and its button away), each put the stream in that entry's place, `history.length` as it was and with no load of the page | all four; Escape and the pass's end in the desktop projects |
| `aNewItemsDepthStartsAtItsOwn` | item | S6.12, the review's N15, by the parity pass's Task 33, on a device of the test's own, the list filtered to its polls: `dev-menu`'s question is served with a context of three hundred paragraphs and every other item with one line (the context is no part of a digest); the long context is scrolled to its end, the down chevron moves the pass on to a poll of one line joined to the page's syncs (the steward's question was the other poll until J125), and that poll's scroller stands at its own top with nothing to scroll; once its screen is left the time log holds the first item skipped at a depth of 99 or 100 and the second left at 0 | all four |
| `aScreenOpenedAtAnEmptyInboxStandsAndOneTheInboxEmptiedUnderIsCleared` | item | John's word of 2026-12-03 on the pane at an empty Inbox (58b301de), in the desktop projects, on a device of the test's own whose Inbox is emptied for it alone (from a mark of the test's, every item hera serves that profile is one a conductor says, which is no row since J125; hera's own items are untouched): `dev-menu`'s item open beside the list, the page brought back to the front, the heading `Inbox` alone, the list reading that nothing waits (its rows of what was, the list's last, leave by themselves, 98875a4d), the path the stream's and no item shown; then the same item by its link, opened while the Inbox lists nothing, which stands three clearing times on. As first served the clearing took every item's route at an empty Inbox, a Read row's, a Fleet chat's and a link's, 1.5 s after he opened it: the case fails there, on the path |
| `row2ReplyOnTheMenusCard` | dialog | "Phase 2A's dialog run", row 2 | all four |
| `row3ReplyUndoneInsideItsHold` | dialog | row 3 | all four |
| `row4ChatAboutThis` | dialog | row 4, as far as the item goes: the strip, the chat's screen, the pane's question | all four |
| `row5ThePermissionDialogsYes` | dialog | row 5 | all four |
| `row6NoThenChat` | dialog | row 6, as far as the item goes: the sheet, the strip, the pane's reply; under a router copy without `no_then_chat`, no Chat drawn on the dialog's screen (hera disables it; 5b163848), no sheet open and nothing written | all four |
| `row12TheSamePathsWithHeraUnreachable` | dialog | row 12; under a router copy without `no_then_chat`, the Reply's half, and the dialog's Chat disabled offline too | all four |
| `row13TheKeys` | dialog | row 13: R, Escape, Cmd-Return or Ctrl-Return, which sends the Reply once, Y, Return, C; under a router copy without `no_then_chat`, C opens nothing | desktop |
| `yArmsAndEscapeDisarmsWithNoRequestAndASecondEscapeGoesBack` | dialog | S6.7 and section 8, case 9 of the reviews' list, by the parity pass's Task 31, on `dev-permission`'s dialog: Y arms the affirming option; Escape lets it go, with no write to any item, and the item stays on screen with its options; a second Escape goes back to the stream; the dialog stands in its pane | desktop |
| `aListsPanelLeftOpenUnderAReply` | dialog | section 8, case 13 of the reviews' list, by the parity pass's Task 31, on `dev-menu`'s item and a device of the test's own, at 1,440 and at 800 wide: the list's filter is opened beside the item, a panel and no modal sheet; R with the focus on the bar's Reply opens nothing, since under the list's open panel only Escape is taken, and Return on that button opens the Reply over the panel; the send key in its field posts one Reply, which is undone inside its hold; and with a second Reply open over the panel, on the text that was undone, Escape closes the item's sheet, then the list's panel, then leaves the item | desktop |
| `returnConfirmsTheArmedAnswerWhereverTheFocusIs` | dialog | S6.7: with an answer armed, Return sends the armed option, once and by the keyboard's path, while the focus is on the list's row that opened the item, by J and Return or by a click, and while it is on another option's button | desktop |
| `aDigitOnAProtectedPollSendsNothingUntilReturn` | dialog | S6.7 on a declared, protected poll: a digit arms, the arming lapses when the screen changes, and only Return sends | desktop |
| `aHeldReplyGoesOnAndIsLoggedAnswered` | dialog | S6.5, S6.9 and S6.12, case 28 of the reviews' list, by the parity pass's Task 33, on a device of the test's own under a hold of 5 s: `dev-menu`'s Reply is sent and hera holds it, 202; the sheet is closed and the pass has moved on; the Reply is undone inside its hold and the pass is back; and the time log holds one record of the question, `answered` with neither a key nor a path. Nothing of the Reply reaches the pane | all four |
| `aHeldNoThenChatPushesTheChatAndLeavesOneAnsweredRecord` | dialog | S6.9 and S6.12, case 28, by the parity pass's Task 33, on a device of the test's own, by the router copy's capability. With No, then chat: the text is sent from its sheet, the session's chat stands in front on its own screen, the time log holds the one record of the dialog's question, `answered`, and the pane takes the text. Without it, as under the director's corrected line: no Chat is drawn on the dialog's screen (hera disables it; 5b163848), no sheet and no chat is open, nothing is written, and the log holds no record of the question still on screen | all four |

Rows that these three specs leave. Of "Phase 2A's dialog run": row 1,
Health's capabilities, which is W5's; rows 7 to 11, the chat's own, which
are W3's (below, "The W3 runbook rows"); and of rows 2, 4 and 6 what the
history and the chat show. Of
"What fixture mode cannot run": the line of an item that changed while it
was shown is Task 31's (`e2e/digest.spec.ts`); the sheet of more than four
options and the pass's count of questions marked read and still waiting are
Task 34's (`e2e/states.spec.ts`); a 422 on Chat has no end-to-end test in
this phase; and the two device rows, haptics and the screen readers, have no
headless counterpart.

What a test of these rows must know of the fleet and of the page, each found
by running them:

- **A row is pressed at its start.** Under a pointer that hovers, a row's own
  buttons lie over the far end of its control, on its first lines: at 1,440
  CSS pixels a row is 415 wide, its middle at 207, and its buttons begin 167
  to 243 from its start, the more of them the nearer. The steward's row (A,
  B, Mark read, Chat, More) and a notice's with a Chat (Open, Mark read,
  Chat, More) have a button over the middle, where Playwright presses: there
  a press meant to open the row presses A, or Open. So `open` and `openItem`
  of `e2e/support/page.ts` press at `ROW_START`, `{ x: 20, y: 20 }`, and a
  spec that presses a row's control itself does the same.
- **A session's question is found by its kind.** After a Chat on `dev-menu`
  or a No, then chat on `dev-permission`, the stream holds that session's
  chat too, under the same title and below its question, so the last row of
  a title (`row` without kinds) is the chat. `question`, and `openItem` by
  it, look among the rows whose `data-kind` is `poll` or `yesno`; a declared
  question's row is found by its item's id, `ask:` and what `declare`
  printed, since a declaration left unanswered by an earlier project stands
  until the session asks again.
- **A card that left its pane is gone at the gateway's next tick, not at
  once.** A test that wants a fresh menu waits until the old card's row has
  left the page before it asks for the new one; otherwise it reads the old
  row and opens the new.
- **Why a question answered in the pane left.** hera closes such a card by
  whichever of its rules sees the pane first: its own read of the session's
  transcript, some tens of seconds after the keys, as `Answered in the
  pane`; or a pass of the scanner that finds no question there, as `Question
  gone`. With the fleet's loop scanning every 60 s beside it, either can come
  first, and the kept row reads the one hera gave.
- **The gateway's own notices are titled `agent-inbox`**, as the gateway
  names itself now, where the native runbook saw `gateway`. The fleet has
  one, of the router's change, and the stall of `dev-stalled`; a notice that
  was read stays read for the projects after. The test that reads a notice
  makes its own: `dev-fleet set dev-limited hold=<a reason of its own>`, a
  pass, and at its end `hold=none`.
- **A pass goes on through a chat, by the chat's own controls.** A chat in
  a pass is drawn by its own screen since W3 (`ChatScreen`, under the test
  id `chat`, with `chat-back`), whose bottom offers Next or Done for now:
  the pass goes on through it, but by neither the item's chevron
  (`item-next`) nor anything else that the item's screen draws. The fleet's
  stream always holds `dev-prose`'s chat, and the tests that take a pass to
  its end walk it by the item's chevron or by J and read the item's screen
  at each step. The pass walks the stream under its filter, so they still
  filter the stream first: to the notices (`item.spec.ts`), to the polls
  that are risky or protected (`dialog.spec.ts`), and to the polls and the
  yes/no questions (`states.spec.ts`).
- **WebKit reports each `select` as an inline style.** In Playwright's build
  of WebKit, a `select` attached to the document under the page's policy is
  reported once as `style-src-attr`, with the engine's own line in the
  console, though no source of the client writes a style; a bare
  `document.createElement("select")` does it. The filter's form draws four,
  so each drawing of it breaks the policy four times in the two WebKit
  projects and never in Chromium. It is a finding against the filter's form,
  not yet ruled on: `takeSelectReports` of `e2e/support/page.ts`, called by
  each test that opens the filter, takes exactly those reports out of the
  guard and fails on any other, so that the count is seen to change when the
  form does.
- **A key follows a drawing by a hand's time.** The page takes a key for a
  screen once the frame that drew the screen is painted, and an item that
  took another's place keeps its controls and its keys waiting for 300 ms
  that begin with that frame. A test waits 800 ms between an item's drawing
  and its first key (`HAND_MS` of `e2e/support/page.ts`); a key sent at once
  is dropped, as no hand sends one.
- **Return confirms an armed answer wherever the focus was.** Return on a
  focused button is that button's own press, and the row an item was opened
  by keeps the focus in the list beside it (after a click, in Chromium; after
  J and Return, in both engines), as does the control whose sheet was closed.
  `row13TheKeys` showed Return pressing that button and confirming nothing.
  The page's key listener now decides it: while an answer is armed, Return
  confirms the armed option whatever has the focus, and the focus stays where
  it was (`keyStep` of `src/ui/keys.ts`); Space stays the focused control's.
  The task that found it had first moved the focus to the item's question as
  a key armed an answer; the merge with the fix waves kept the listener's
  rule alone.

A test that fails leaves Playwright's report of it under `test-results/`,
which git ignores and the next run clears.

**The W3 runbook rows** (`e2e/chat.spec.ts`, `e2e/handover.spec.ts`,
`e2e/zzz-handover-rows.spec.ts`). The rows of "Phase 2A's dialog run" that
are the chat's own, 7 to 11, and the rows of "The handover's run" of both
runbooks (`gateway/README.md`, rows 1 to 4, 6 and 7; `app/README.md`, rows
1 to 6), each a test named for it against the fixture fleet, and beside
them what a chat sends and keeps, and the proof, in every project, that
what a request names is what the document listed at its click. Each test
pairs a device of its own (below, "A device's reads of an item"), and runs
under no hold unless it undoes. `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e
-- e2e/chat.spec.ts` runs the first file, in some two minutes for a phone
project and three for a desktop one as its task timed it, with the fix
wave's four held presses, at background priority on a loaded machine, in
three and a half and in six, and with the parity pass's cases, as timed on
2026-11-26, in five and a half and in eight; `... npm run e2e --
e2e/handover.spec.ts e2e/zzz-handover-rows.spec.ts` the other two, the
first in some ninety seconds a project and the second, in
`chromium-desktop` alone, in some three minutes.

**Left out, and why:** the gateway's row 5, its log's `handover.held`
lines, which no page shows: it is the gateway's own
`tests/test_e2e_handover.py`. And the runbooks' rows in WebKit: they need a
`dev-prose` that nothing has written to and their own order, and one fleet
serves the four projects, so they run once, in the last project (the plan's
open decision 3; W7 takes them should one engine not be enough).

| Test | Spec | The row it stands for | Projects |
|---|---|---|---|
| `row7AProseQuestionsChat` | chat | row 7: `dev-prose`'s chat shows its question set apart, in bold; a message sent there has `Message to dev-prose` on the strip, reads one of hera's lines for a message on its way, and the session's reply joins after it; it names the newest agent message that the document listed at the tap | all four |
| `row8AQueuedMessageReadsHerasLine` | chat | row 8, for real since W7: `dev-prose` is set to queue (`queueOn`), so that the fleet's stand-in for agent-deck answers the send as agent-deck answers for a working Claude session; a message sent there reads hera's own line `Queued; the session is working`, with no Send again, its line typed into the pane once and nothing said by the session after it; the queue ended (`queueOff`, in a `finally`), the session's reply joins after the message | all four |
| `row9AMessageIntoASessionAtItsMenuIsNotSent` | chat | row 9: Chat with the session on `dev-menu` while its menu is open; the chat shows the menu's question pinned over the composer, with its options; a message reads `Not sent: a menu or a draft is open in the session`, with Send again, and nothing is typed into the pane | all four |
| `row10AnsweredInThePinnedBarThenSentAgain` | chat | row 10: the menu answered in the pinned bar, by the path `screen`; then Send again on row 9's message: `Message to dev-menu` with Undo on the strip, a new message of John's that reads `Sent; no reply matched yet`, the session's reply after it, and no Send again under the first; the one Send again carries its own id, the hold and what the document listed at its tap | all four |
| `row11ChatWithTheSessionOpensAChatWithNextAndLeavingWritesNothing` | chat | row 11: Chat with the session from the menu of a notice of `dev-limited`'s: a chat that lists no agent message, with Next; Back sends no Done for now. Then a message in it, which hera holds unsent, and the chat left out of the stream | all four |
| `anEmptyChatsFirstMessageNamesNullExplicitly` | chat | the design's 7.7, point 5: the first message of a chat that lists no agent message holds `"shown_message_id":null` in its body as sent, and the key is never left out | all four |
| `aChipSendsItsWord` | chat | S7.2: a yes/no question of the session's brings the chips `Yes` and `No`, which go while the composer holds text; a chip's tap sends its word as John's message, naming the question; once the session has replied the chips are gone | all four |
| `aConfirmedCommandKeepsItsIdAndItsFirstTapsValue` | chat | S7.4, C3.4 and 7.7, point 4: a text that begins with a slash is answered 422 and asked about, `Send as a command?`; Cancel sends nothing and the composer keeps the text; sent again, and confirmed once the session has said more, it goes under the same id, as a command, with the value of its own tap, which is the newest agent message no longer; undone inside its hold, with nothing typed | all four |
| `aStewardsControlAsksWithItsEffect` | chat | S7.4, C11.6: `pause` in the steward's chat is answered 422 and asked about by what it does, `Confirm: pause dev-steward` and the rest; cancelled, with the text kept and nothing typed, and never confirmed | all four |
| `aPersonalChatsDraftSurvivesAReload` | chat | the design's 7.3: a personal chat's draft is in the store `drafts` and nowhere else that the page keeps, stands in the composer after a reload, and leaves the store once the composer is emptied | all four |
| `theKeysOfAChat` | chat | the design's section 8, the Chat row: a digit and Y answer no pinned question; C puts the focus in the composer, where J is a letter, and Escape takes it out; Cmd-Return or Ctrl-Return sends one message; E is Done for now with its Undo and leaves the chat, and Z brings the chat's row back; Cmd-Shift-Return or Ctrl-Shift-Return sends and goes on once hera holds the message; each message sent by a key names the newest agent message in the document | desktop |
| `anUndoOfAHeldChatReturnsToItsItem` | chat | S6.9: Chat about this on `dev-menu`'s question, held, pushes the session's chat over the item; Undo inside the hold brings the item's screen back, its question open, with hera's hold cancelled and the pane untouched | all four |
| `eOnAChatsRowIsDoneForNowOnlyWithTheFocusInsideIt` | chat | the pre-flight ruling D16: on a chat's row selected by J, E with the focus on the Filter's button only selects, and sends nothing; with the focus inside the row it is one Done for now, held, after which the row leaves, and Undo brings the row back | desktop |
| `aSwipeOnAChatsRowIsDoneForNow` | chat | the pre-flight ruling D16, its swipes, by the parity pass's Task 32, on a device of the test's own under a hold of 5 s: a swipe from the trailing edge of `dev-prose`'s chat's row, short of a full one, names nothing, sends nothing and leaves Done for now and Chat; a tap on Done for now is one POST of `done`, held, the strip reads `Done for now \u00B7 dev-prose` with Undo, the row leaves, and Undo brings it back; and the full swipe on `dev-menu`'s own chat, which asks nothing, names `Done for now` before the finger lifts and is one POST of `done` at the lift, taken back in the same way. A run of this test alone first writes one message in `dev-menu`'s chat, which hera holds unsent at the session's open menu, so that the chat stands in the stream | phone |
| `chatFromARowWithHeraDelayedPushesNoChatOnceHeLeft` | chat | S6.9, case 38 of the reviews' list, by the parity pass's Task 32, on a device of the test's own: Chat is pressed on the row of `dev-prose`'s chat, by the row's own button or, on a phone, by the button that a swipe from the trailing edge leaves, its call held back on its way to hera (`holdBack`); with `dev-menu`'s question opened meanwhile, and then with Settings, hera's answer lands and no chat is pushed: the item, or Settings, stays, at the same address and with no entry more; with nothing opened meanwhile the same answer pushes the chat; three calls, and no other write to an item | all four |
| `aHeldPressOnACollapsedPanelsOptionAnswersItWhileJohnWrites` | chat | the fix wave's W11 and W21, in `dev-menu`'s chat at its open menu: with the composer focused, the pinned question collapsed and the list at its end, the mouse is held down for 150 ms on option 1 where it stood; the panel is collapsed still between the down and the up, and the one press is one answer, by the path `screen`, which the session takes in its pane, once | desktop |
| `aHeldPressOnAChipSendsItOnceWhileJohnWrites` | chat | the same for hera's chips, in `dev-prose`'s chat: a yes/no question of the session's brings the chips, and a poll declared after it is pinned over the composer; held so on `Yes`, the press is one message, which names the question and is typed once | desktop |
| `aHeldPressOnSendAgainResendsWhileJohnWrites` | chat | the same for a write control of the list: held so on Send again under a message that was not sent at the menu, the press is one Send again, which hera holds at the menu still, with nothing typed | desktop |
| `aHeldPressOnAMessagesUndoUndoesItWhileJohnWrites` | chat | the same for a message's Undo: a message sent by Cmd-Return or Ctrl-Return, the focus staying in the composer, is undone inside its 5 s hold by a press held so on its Undo: one cancelled hold, the text the composer's again, and the pane as it stood | desktop |
| `theChatsBarsMoreOpensItsMenuAndCopyIdCopiesTheChatsId` | chat | the parity pass's Task 24, in `dev-prose`'s chat: More on the chat's bar (`chat-more`) opens the chat's menu, whose one entry is `Copy id`, in view and with the focus, and which holds no `Not a question`; a press elsewhere shuts it, and with a keyboard Escape shuts it, leaves the chat on screen and hands More the focus again; `Copy id` shuts it and hands the clipboard the chat's own id, once; nothing of it writes to hera | all four |
| `noMenuOfAChatOffersNotAQuestion` | chat | C3.3, case 46 of the reviews' list, by the parity pass's Task 31, on a device of the test's own: the menu of `dev-prose`'s chat's row in the stream, opened by the row's More, and the menu of the chat's bar's More each hold `Copy id` and no `Not a question`, the row's no action `noise`; the chat's screen draws no menu of an item's screen (`item-menu`); and nothing of it writes to hera | desktop |
| `copyIdOnAChatsMenuSaysCopiedOnTheNotice` | chat | John's J62 (the parity pass's Task 49), in `dev-prose`'s chat, opened from its row: `Copy id` of the chat's menu hands the test's own clipboard the chat's id, the menu shuts, and the page's notice, recorded from before the press, said nothing, then `Copied` in the success tone, then nothing again; nothing of it writes to hera | all four |
| `aPinnedMenuOfSevenAnswersItsSixthFromMoreOptions` | chat | John's J60 (the parity pass's Task 24), in `dev-menu`'s chat with its menu of seven open (`menuOf("seven")`), the question's id taken once its row of the stream reads the seven's `Which lane should the evaluation run first?` (`sevenAsked`; until hera's next tick, 5 s at the most, the row is still that of the menu of two just answered in its pane, whose id the case took once in `chromium-phone` in the whole run of 2026-11-27; `aDoubleTapOnMoreOptionsAnswersNothing` waits the same way): the pinned panel shows four options and More options, which takes its press once the panel's controls wait no more; the sheet lists all seven, and the sixth, which only the sheet lists, tapped there closes the sheet and is one answer, 202, with the key hera served for it, by the path `screen`; `dev-menu` is brought back to its own menu (`settleMenu`) | all four |
| `aChipAndAPinnedOptionTakeNoTapForTheSettleTimeAfterTheBottomChanged` | chat | the pre-flight ruling D4, what W3 left to a browser, by the parity pass's Task 34, on a device of the test's own, under the page's stopped clock: `dev-prose`'s chat with hera's chips Yes and No under a yes/no question and a declared poll pinned over the composer; the composer takes the focus and the pinned panel is collapsed, which moves the bottom; a tap on the chip Yes and one on the pinned option A, each at the control's own point and inside that wait, send no message and write nothing to any item, and both are drawn disabled and busy while the clock stands; what the taps did to John's writing is stated as built (below, "The waits a spec respects"): the composer has lost the focus, and after a mouse's click he still writes and the panel stays collapsed, while after a finger's tap he writes no longer and the panel has opened out; once the settle time was let pass both take a press, and one press on the chip is one message, `Yes`, with the newest agent message the document listed, which the session's pane takes once; nothing is written to the pinned question, which leaves or stands resolved | all four; a finger's tap in the phone projects |
| `whatWasSentIsWhatTheDomListedAtTheClick` | handover | the design's 7.7, points 1 to 3, as an invariant under a race: three messages, each sent while a question of the session's is on its way to the list, with Send pressed at once, at the very drawing that lists a new message of the agent's, and once the round's question stands; each request's `shown_message_id` is the newest agent message that the document listed at its own click | all four |
| `aMessageQueuedOfflineCarriesTheValueOfItsTap` | handover | 7.7's point 4, and the app's row 2, its first half: a message sent while hera cannot be reached reads `Queued: sends when hera answers`, has no place in the list, and waits in the outbox with what the document listed at its tap; hera's chat takes a newer message meanwhile; hera in reach again for everything but the send, which alone stays cut off until the document lists that newer message (the parity pass's Task 35; below, "The send that waited is made anew once the page has learned"), the message goes at the page's next flush, hera takes it once, and every send of it, those that were cut off and the one hera took, names the tap's value | all four |
| `aQueuedMessageKeepsItsValueAcrossAReload` | handover | 7.7's point 4 across a reload: the page loaded again while cut off shows the chat not listed, `Offline: opens when hera answers` under its composer, and the outbox's record as it was; once hera answers the message goes, once, with the tap's value | all four |
| `aChatNotListedTakesNoSend` | handover | 7.7's point 6: in a chat that is not listed, a text written and Send pressed ask nothing of hera and keep nothing in the outbox, and the composer keeps the text; once hera answers the chat lists, and Send sends the text with what the document lists at that tap | all four |
| `twoTabsSendAQueuedMessageOnce` | handover | 7.8: a message that waited while two tabs were open on its chat goes once when both find hera again together, under the id it was kept by | all four |
| `aQuickReplyNamesWhatTheDomListedAtItsTap` | handover | the pre-flight ruling D22: one of John's own quick replies, given through the page's own settings record, is a tap that sends, and its message names what the document listed at that tap | all four |
| `row1AReplyUnderTheOpeningIsTypedUnderIt` | zzz-handover-rows | the gateway's row 1, the app's row 1: a message sent at once after a discussion's opening names the opening, is typed under the director's lead with the opening as its context, is never held, and the session's reply joins | chromium-desktop |
| `row2AStaleReplyIsHeldAndSendAgainGoesUnderTheNewerMessage` | zzz-handover-rows | the gateway's rows 2 and 3, the app's row 2: a message that waited in the outbox while the session said more names the message it was written under, in every send of it, the one hera takes made only once the chat on screen lists the later message (the parity pass's Task 35), and is held, `Held: nothing sent`, with Send again and nothing typed; the later message is in the chat once, its newest; Send again, tapped with it on screen, names it and is typed with it as its context | chromium-desktop |
| `row3ALaterMessageBringsTheChatBackToTheStream` | zzz-handover-rows | the gateway's row 3, seen apart, and the app's row 3: a chat left by Done for now is back in the stream within 15 s of a later message, which the chat holds once, as its newest; where the list stands away from its top, as in a whole run, whose list is longer than its window and was scrolled to the chat's row at its opening, the row waits behind the pill as every arrival does (S5.7), and the case presses the pill | chromium-desktop |
| `row4AMessageShownAfterAHoldIsAnswered` | zzz-handover-rows | the gateway's row 4, the app's row 4: a message that waited goes, as row 2's does, once the chat on screen lists the later message, and is held; after the hold the session's current message joins after the later one, shown after the hold, the chat's newest; a reply written under it names it and is typed with it as its context | chromium-desktop |
| `row6AReplyUnderAMessageTheDirectorDoesNotHoldGoesByTheDirectRoute` | zzz-handover-rows | the gateway's row 6, the app's row 5: a reply under a prose question's page in a chat that a discussion binds names that page, reads `Sent; no reply matched yet`, is typed bare, one line and no lead of the director's, and the session's reply joins; the chat stays in the stream and its row never reads `Answered in the pane` | chromium-desktop |
| `row7ADirectReplyWaitsForTheDiscussionsOwnWriter` | zzz-handover-rows | the gateway's row 7, the app's row 6: with the fleet's loop held still, a message under the opening stays `Saved`, and a reply under a prose question's page reads `Held: nothing sent` with Send again, for 15 s, with nothing typed; once the loop runs again and the first turn has settled, Send again is typed bare and reads `Sent; no reply matched yet` | chromium-desktop |

What these rows found of hera, of the fleet and of the page:

- **A press is held, or it shows nothing.** Playwright's `click()` is down
  and up at once, before the page has drawn what the blur of the composer
  began, so a click on a control of the bottom while John writes passed
  before the fix wave too. The four cases of a held press read the
  control's box first, move the mouse there, hold it down for 150 ms
  (`HELD_PRESS_MS`) and lift it at the same point, and read the pinned
  panel between the down and the up. Run against a build whose composer's
  blur ended `writing`, as before the wave, each of the four was red in
  `chromium-desktop`: no answer, no message, no Send again and no
  cancelled hold within 15 s, the press taken by nothing.
- **In WebKit a press on a write control of the list ended `writing`,
  until the wave's residual round.** As the wave's four slices ended, the
  two cases of Send again and of a message's Undo were red in
  `webkit-desktop` and green in `chromium-desktop`. Read off the page
  between the down and the up, in WebKit: the focus was on `chat-list`,
  `data-writing` was gone, the panel was whole again, and both controls
  were drawn busy and disabled. WebKit gives a button no focus at a press,
  and the list can take the focus (`tabIndex` 0), so the composer's blur
  names the list as what took it, and the focus comes into the list
  besides: `Writing` (`src/core/chat/writing.ts`) ended at a blur to, and
  at a focus on, a part that is `elsewhere`, whatever a pointer was down
  on. The two cases of the bottom's controls were green in both engines,
  the bottom having nothing between a button and the page that takes the
  focus. The residual round mended it in core (below, "What the fix wave
  changed", its E1): while a pointer is down on the bottom or on a write
  control of the list, neither that blur nor that focus ends `writing`.
  All four held presses are green in `webkit-desktop` and in
  `chromium-desktop` since.
- **A chat leaves the stream once its question has left the pane.** The
  chip's case declares a poll for `dev-prose` after the session's yes/no
  question, so that the chips and a pinned question stand together. The
  pane then asks the yes/no question no more, and at the tick that reads
  the pass after the declaration hera takes the chat out of the stream,
  as for a question answered in the pane: the bottom offers Next where it
  offered Done for now, which is a move of the bottom, and the chips wait
  after it. The case awaits that move before its press; without the wait
  the move fell inside the press once, and the chip took nothing, as it
  must. The session's reply to the chip's word ends the declaration and
  brings the chat back into the stream, both awaited at the case's end.
- **A device's reads of an item.** hera gives a device 30 reads of an item
  a minute, the rows on screen among them, and the page spends several as
  a screen opens: from the opening of `dev-menu`'s item to its session's
  chat listed, seven reads of an item whole in a desktop project. Run on
  the worker's one device, the file's first five tests made 34 such reads
  in 28 s in Chromium, beside their reads of the rows on screen, and the
  next was answered 429 `rate_limited`, with the browser's line in the
  console. So each test of this file pairs a device of its own
  (`ownDevice`), as "hera paces a device" has it; no test then meets a
  hold or a draft that another left in a profile. Whether a screen should
  read so often was ruled on 2026-11-20: it should not, and one read of an
  item now serves every asker of an opening (below, "One read of an item
  for every asker").
- **A message to a session that the fleet only lists is held.** `dev-limited`
  has no pane, the stand-in refuses the send before anything is typed, and
  the message reads `Held: nothing sent`.
- **A chat left for now stays out of the stream when John sends in it.**
  A chat that hera had made empty comes into the stream as its first
  message is sent, and its bottom then offers Done for now. Once it was
  left for now, only the agent's reply brings it back (S7.3), and
  `dev-limited` never replies: after every later message its bottom offers
  Next, and there is nothing to leave. The two tests on that chat leave it
  by Done for now where the bottom offers it, and expect it wherever hera
  made the chat in that very test.
- **After a send the bottom offers Next until the composer changes** (S7.2).
  Done for now, and E, are offered again once John has written in the
  composer and emptied it, or has opened the chat anew: a test that wants
  them after its own message does the first.
- **The fleet pages a prose question for `dev-prose` and `dev-positron`
  alone.** `dev-fleet later` has `dev-menu` say a text, and no pass pages
  it, since that session asks by its menu (`questions` of
  `gateway/agent_inbox/devfleet/fleet.py`). So the chip's case and the
  confirmed command's, which the plan wrote for `dev-menu`'s chat, run in
  `dev-prose`'s; each has the session say a text with the project's name in
  it, so that each project's question is a page of its own.
- **Under no hold the strip's line stands for less than a tick.** A
  message's line, with its Undo, is drawn at hera's 202 and gone at the
  page's next tick, and a message that is sent may have its reply a moment
  later. A test under no hold reads the strip's lines and the lines under a
  message from a recorder in the page, which notes them at each change of
  the document (`recordLines`).
- **hera's 422 is `Unprocessable Content` in the console**, in both
  engines: a test whose message needs a confirmation takes that line out
  of the guard, once for each time hera asked.

What the handover's two files found, and what they leave:

- **hera judges the name in `zzz-handover-rows` alone.** No ordinary spec
  binds `dev-prose` a discussion, so in `e2e/handover.spec.ts` its chat's
  route is the direct one: hera types every message bare into the pane,
  whatever it names. What those tests hold is the page's half, read off the
  wire: the request's `shown_message_id` against the document at the click.
- **The race is pressed at three moments.** Sent at once while the session
  speaks, as the plan wrote all three rounds, each click found the document
  as the click before had found it: the session's question and its reply
  reach the list seconds later, at hera's tick. So the second round presses
  Send in the page, inside the callback of an observer of the document, at
  the very change that lists another message of the agent's, and the third
  once the round's question stands in the list. Planted, a record of the
  list written in an effect after the paint, where `MessageList.tsx`
  writes it in a layout effect, failed the second round in both engines:
  the request named the message before the one that the document listed.
  And a tap that names nothing failed all six tests. What no browser test
  can stage is the other order, a message in the page's memory and not yet
  drawn (the plan's open decision 4): that is the unit tests'.
- **The send that waited is made anew once the page has learned.** The
  offline row, and rows 2 and 4 of the run, sent the message that waited
  at the page's first flush, at once after hera was in reach, and looked
  for the newer message afterwards: the flush came before the page had
  learned of that message, so a send that named whatever the chat listed
  at its own moment named the tap's message too, and each case passed for
  it (the W3 review's m12). The parity plan's mend, the POST alone held
  back on its way to hera until the document lists the newer message and
  then let go (`holdBack`), was built first and measured: a request is
  made, its body with it, before a route can hold it, and with the
  outbox's send made to name the newest agent message the document lists
  at the send (a scratch change of `#sendMessage`,
  `src/core/item/answerFlow.ts`) the offline row still passed, the one
  request naming the tap's message. So the three cases keep the send from
  hera another way (the parity pass's Task 35): hera is in reach again
  for everything but the sends of a message, which alone stay cut off, by
  a route of the page's own, as goOffline cuts every call; a send that got
  no answer keeps its entry and ends its flush; once the document lists
  the newer message the sends are let through and the page syncs
  (`syncNow`), whose flush makes the request anew. Every send of the
  message, those cut off and the one hera took, must name the tap's
  message, and hera takes one. With the same scratch change the offline
  row fails, the sends made after the page had learned naming the newer
  message, and so does row 2; row 4 holds the same through the same
  helper and was not seen to fail by itself, the rows being serial behind
  row 2.
- **A chat that is not listed has no `data-listed`.** The plan wrote
  `data-listed="false"`; the screen writes the attribute only while the
  chat is listed (`flag`, `src/ui/chat/ChatScreen.tsx`).
- **A fleet started again asks `dev-prose`'s first question anew.**
  `restartFleet()`, a pass and the bind at once, as the plan has them, left
  the chat without the opening as its newest message the second time the
  fleet was started in a run: once anything had been written to the
  session, hera takes the new fleet's first question, paged before the
  bind, for a new asking, and puts its message into the chat at the time of
  the tick that read the pass, which is after the bind's. A reply then goes
  under a message that the director does not hold, by the direct route. So
  the file gives hera three of its ticks, 15 s, between the pass and the
  bind, and each row that follows a start reads hera's own page of the
  chat's messages until its newest agent message is a discussion's, by a
  reload, no more often than every 10 s: reloading at each turn of a poll
  spent the device's 30 reads of an item a minute, and was answered 429.
  `dev-fleet reset` beside the running gateway refused no bind, and the
  chat took each new opening (the plan's open decision 3).
- **hera may never read `Sent {time}` for a turn.** hera reads a turn from
  the director's store at its own tick, every 5 s, as the fleet's worker
  runs every 5 s, and a message that has its reply reads no line. Where
  hera's tick fell after the worker had read the reply, the message went
  from `Saved` to no line, with the reply after it: seen in two runs of
  both files on one fleet, and in none of three of the second file alone.
  A row that awaits a typed turn takes either (`typedAsATurn`), holds
  that the message was never held and never read the direct route's line,
  and reads the pane for the director's lead.
- **A later message is posted after a turn of the discussion's own.**
  `dev-fleet later` posted its message after each turn that the rows had
  typed through the discussion (rows 2 to 4). The refusal that "The chat's
  harness" names for a `dev-prose` written to since the bind was not met
  by such a turn; no row asks for a posted message after one of the direct
  route's.
- **A pane draws a prompt of several lines as one.** The director's prompt
  for a turn from the inbox, its lead, `Question/context:`, the message
  answered, `John:` and John's words, is drawn as one typed line, which
  the terminal breaks wherever its 120 columns end. The rows look for a
  prompt's words with every white space taken out of the pane and of the
  words; that one line more was typed, and no lead, is `typedOnce`'s.
- **Row 7 as it was seen.** The loop held still by its signal, a pass by
  hand beside it and `dev-fleet later` each ended, and nothing waited on
  the stopped loop (the plan's open decision 8). Once the loop ran again
  the first message, written under the opening that the session had since
  moved past, read `Held: nothing sent`, as the gateway's run saw the
  director hold that turn; its Send again is not pressed.
- **What the two files type, and leave.** `handover.spec.ts` sends eight
  messages a project, three of them from one device, each typed into
  `dev-prose`'s pane by the direct route, and pairs six devices; it leaves
  the session at its prompt, bound to nothing, with no message waiting
  anywhere. `zzz-handover-rows.spec.ts` sends seven messages and two Send
  agains, of which five are typed into the pane and four are held with
  nothing typed, and one Done for now, on six devices; it starts the fleet
  again twice, so that what every spec before it left in the fleet is
  gone, and leaves `dev-prose` bound a discussion with a main-channel
  surface, two messages of John's held in its chat with their Send again
  (row 4's first and row 7's first), the loop running as a child of the
  worker that started it, and a pass made. Only the files that allow a
  service worker run after it in a project: `policy.spec.ts`,
  `spikes/s4-policy.spec.ts` and `look.spec.ts`. The first two were seen
  green there: `... npm run e2e -- e2e/handover.spec.ts
  e2e/zzz-handover-rows.spec.ts e2e/policy.spec.ts
  e2e/spikes/s4-policy.spec.ts --project=chromium-desktop`, 21 tests in
  some five minutes. `look.spec.ts`, whose sixteen tests run after the
  two resets of the fleet too, was not in that run and has not been run
  after the rows by itself: it is seen there at the coordinator's whole
  run. Named without a file of the ordinary kind that sorts
  before them, those two run first: Playwright runs the files of one
  worker's options together, in the order of each group's first file.

**Phase 2D's run, in the browser** (`e2e/phase2d.spec.ts`; `app/README.md`,
"Phase 2D's run"; the design, section 13's W5 row). The native app's fifteen
rows were run by hand in the Simulator; here each is a test named for its
row, against the fixture fleet, in the four projects, and skipped where the
run has no fleet. Each test declares its own question, so no row needs
another: `dev-prose`'s poll of rows 1 to 6 is the native run's, Ship and
Hold, each with its consequence, A recommended, blocking, protected, with a
deadline two hours on and B its default. A row that ends in the History
reads it through the History's own screen and holds the row's reason to the
bytes that `GET /v1/history` served the page (`watch`), and then to the
words the native run read. Where the plan's table and the native run's
Result column differ, the Result column stands (the pre-flight ruling for
the task). `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e --
e2e/phase2d.spec.ts --project=<name>` runs it for one project, fourteen
tests in some six and a half minutes at background priority, of which row 10
is three quarters of one.

The run of 2026-11-22, at the director's `01a6eb0`: each project whole and
in the file's order, the file as it stands, on a gateway and a fleet of that
run's own, 14 passed each time: `chromium-desktop` in 5.3 minutes,
`webkit-desktop` in 5.5, `webkit-phone` in 5.5 and `chromium-phone` in 5.2,
between 13:59 and 14:22 PST at loads of 9 to 17. The four were not run one
after another on one fleet, which is how a whole run meets the file. The
file as it was first built had passed the same day, at loads of 27 to 67,
with row 10 in another form (below). `passed` below is that day's result
of the file as it stood, but for row 10: that row as it stands since the
parity pass's Task 40 was run on 2026-11-27, at the same commit of the
director's, the file whole in each project on a gateway and a fleet of that
run's own, 14 passed each time, in 6.4 to 6.7 minutes at loads of 4 to 6,
and its cells are that day's.

| Row | Test | What it holds | webkit-phone | chromium-phone | webkit-desktop | chromium-desktop |
|---|---|---|---|---|---|---|
| 1 | `row1ADeclaredProtectedPollWithADeadlineAndADefault` | the row `POLL !`, `dev-prose`, `\u00B7 hera` in the blocking run with its deadline's mark, a clock time in the attention's colour; on its screen the header `POLL ! \u00B7 dev-prose \u00B7 hera`, the status `Waiting at a prompt for {n} min \u00B7 Claude \u00B7 dev-fleet`, the response as Markdown with the ask in it, `Default by {the mark's time}: Hold \u00B7 in 1 h {n} min`, the star on A and none on B, each option's label and consequence on its own button and no Options block (the options are said once since 2026-11-30), Chat enabled and no Reply | passed | passed | passed | passed |
| 2 | `row2AnAnswerIsRecordedAndReadsInTheHistory` | under a hold of 5 s, B: `Answered B \u00B7 dev-prose` with Undo, then `\u2713 Recorded` and no Undo; the pane was typed `> Hold` and no other line; one answer, B, by the path `screen`; the History's row reads `Answered B \u00B7 {n} s`, as served | passed | passed | passed | passed |
| 3 | `row3UndoInsideTheHoldSendsNothing` | B, then Undo inside the hold: back on the poll with its options enabled, hera's hold `cancelled` for that item, and the lines typed into the pane as they were, 8 s on and again once the poll has left | passed | passed | passed | passed |
| 4 | `row4ThePollAnsweredFromTheChatsBar` | Chat on the poll's bar opens the session's chat with the poll pinned over the composer; A on that bar: `Answered A \u00B7 dev-prose` with Undo, then `\u2713 Recorded`; the pane was typed `> Ship` and no other line, and a message of the agent's joins the chat | passed | passed | passed | passed |
| 5 | `row5AMessageOfHisOwnAnswersThePollAsText` | a message sent in that chat: `Message to dev-prose` with Undo; after its hold the pinned poll is resolved, reads `Answered (text)`, offers no option, and Next stands; the pane was typed the message and no other line, and no answer was sent; the History's row reads `Answered (text)`, as served | passed | passed | passed | passed |
| 6 | `row6ThePollLeavesWhenTheSessionMovesOn` | `dev-fleet later --unposted dev-prose "Never mind."`: the poll, open on screen, stays the item shown, reads `Resolved in the session` with Next and no option; nothing was written and nothing typed; the History's row reads the same, as served | passed | passed | passed | passed |
| 7 | `row7ADeclaredChatIsBlockingUntilHeReplies` | a question with no options, declared blocking: `CHAT`, `dev-prose` in the blocking run, the `counts.badge` of a sync one more than before, and the Inbox's own badge the number of the rows it lists, the chat's among them, which is another number (J126: every run's rows, where hera's counts the blocking and time-sensitive alone); the question is the chat's newest message; his message is typed into the pane, once; the chat's row is then in the rest, a sync's `counts.badge` what it was, and the Inbox's badge the number of its rows still | passed | passed | passed | passed |
| 8 | `row8ADeclarationBesideAMenuIsOneCard` | a record declared with `--menu` and then `dev-fleet menu dev-menu`: one row for `dev-menu` among the questions, the menu's own card (`qna:`) and no `ask:` item, `POLL !` with its deadline's mark and `time-sensitive`; on its screen `Default by {the mark's time}: Permissive \u00B7 in {n} min`, the star on option 1, which the fixture menu marks itself (C8.12), and none on 2, Reply and Chat enabled; 2: `Answered 2 \u00B7 dev-menu` with Undo, then `\u2713 Recorded`, the pane reading `Using Permissive for the evaluation.`, and the one write the answer to that card | passed | passed | passed | passed |
| 9 | `row9AMenuAnsweredInThePaneLeavesByThatLine` | `1` and Enter in the pane, the card left alone and open on screen: it stays the item shown and reads `Answered in the pane` with Next and no option; nothing was written; the History's row reads `Answered in the pane`, as served; and the row has left the stream | passed | passed | passed | passed |
| 10 | `row10ATapInsideItsHoldIsNotSentOnceAPassFindsItsQuestionGone` | the device's hold doubled by Settings' own control, to 10 s; 2 is tapped, `Answered 2 \u00B7 dev-menu`, its body carrying `"hold_ms":10000`, and hera answers 202; then, with the fleet's loop held still and the run's gateway stopped where it stands, `1` and Enter go into the pane and one pass is made, and the gateway goes on: the strip's line changes to `Not sent`, and to no other; the pane reads `Using Strict (Recommended) for the evaluation.` and was typed nothing more, 13 s on; one answer, 2, by the path `screen`; the History's row reads `Question gone`, as served (below, "Row 10 stages a pass") | passed | passed | passed | passed |
| 11 | `row11AHoldIsANoticeAndItsEndReadsInTheHistory` | `dev-fleet set dev-limited hold=usage limit reached`: `NOTICE`, `dev-limited`, `\u00B7 hera` in the rest, its line `usage limit reached; answer or recover it in the session.`, and a sync's `counts.badge` unchanged; its screen reads `since {time}` with Next; Chat opens `dev-limited`'s chat, and its way back returns to the notice; `hold=none` and a pass: the notice is resolved, and the History's row reads `Hold ended {time}`, as served | passed | passed | passed | passed |
| 12 | `row12TheStewardsQuestion` | `stq:dev-steward:dev-1` reads `Q dev-1 \u00B7 blocks 1 item`; the star on A and on no other; each option's label on its button with the first line of its consequence, as hera served them in the item read whole, and no Options block (the options are said once since 2026-11-30); nothing is written | passed | passed | passed | passed |
| 13 | `row13APositronPollIsFetchedAndFetchedAgain` | the row's own read held back: `POLL`, `Positron item`, `\u00B7 hera`, with no line; the read let go: `dev-positron` and the ask; its screen under the page's title `Positron item`, with the ask and the asker; hidden, the cover and no question; shown, `GET /v1/items/{id}` is made again and the ask is back, under the same title | passed | passed | passed | passed |
| 14 | (the iPad's row) | rows 1 and 8 assert the layout they stand in, `one` in the phone projects and `three` in the desktop ones, where the row stays in the list beside its item | `one` | `one` | `three` | `three` |
| 15 | `row15NothingOfThePositronPollIsInAnyStore` | after row 13's flow on a poll of its own, with the text on screen: what the page keeps (`dump`) holds none of the ask, the two labels, the two consequences and `dev-positron`, and every record it keeps of the item is `withheld`. The poll then answered, A, and hera's 202 in: the journal has one row more, under the id the answer was sent with, whose value is exactly `{ kind: "answer", at: <a number> }` (J43), and none of those texts is in anything the page keeps | passed | passed | passed | passed |

What the rows found of hera, of the fleet and of the page, and what they
leave:

- **Two clauses are the fix wave's, and were run in one project.** Row
  10's message for a double miss and row 15's journal row (X19) were run in
  `chromium-desktop` alone, the two rows by themselves: both passed, row 10
  at its first staging. Each was then seen to fail there for its reason,
  with a scratch edit that was put back: row 15 with one member more put
  into the journal's row (`the rows that the answer added to the journal`,
  the member named), and row 10 with its last expectation turned, by its
  message, which read `tapped at 11:24:16.436, 1973 ms before the tick it
  aimed at (11:24:18.409), and the strip had changed 2854 ms after the tap,
  881 ms after that tick`, at a load of 15.6. The other three projects'
  columns of those two rows are of the runs before the wave; the whole run
  is the coordinator's. Row 10's message went with the stagings it told of,
  in the parity pass's Task 40 (the next paragraph); row 15's clause stands
  as it was run.
- **Row 10 stages a pass, and reads `Not sent`** (the parity pass's Task
  40; as it was built before, the row raced hera's clock). The native row
  says "as timing allows", and read `Not sent: already answered in the
  pane`. hera drops a hold when its item resolves on other evidence, and
  that line is the drop's where the evidence is hera's own read of the
  session (C1.8's rule 7, `_transcript_watch` of
  `gateway/agent_inbox/withdrawal.py`), which it makes in a tick: in the
  first tick whose listing shows the session out of its menu after one that
  showed it there, and otherwise in the first that begins a minute or more
  after its last read of that session (`WATCH_S`). hera lists its sessions
  every 10 s and judges every 5 s, and a hold lasts 10 s at the most, so no
  test has that read fall inside a hold but by placing its tap against
  hera's ticks. As first built the row tapped 15 s after its card came and
  answered the pane at once: nine runs of that form on 2026-11-22 read the
  router's refusal for a hold that had run out, `That question changed or
  was answered locally. No input sent.`, nine times, and the test took
  either line. As the fix slice left it, the row read hera's newest tick off
  the Fleet's snapshot, tapped 2 s before the tick of the minute's read,
  staged twice at the most and passed on its own line alone, as it did in
  every run recorded; it still turned on 2 s of room on either side of a
  tick, counted on from two constants copied from the gateway (the review's
  `phase 2D's row 10 proves less than its name`). Since Task 40 the row lays
  the other evidence that ends such a card, which a test lays by itself: a
  pass of the scanner that finds no question in the pane (rule 3,
  `_question_gone`), at which hera closes the card `Question gone`, with no
  winner, and drops the hold as `Not sent`, C11.2's `resolved` row alone.
  Three things make that the one line the row reads. The first two were
  measured on 2026-11-27 in `chromium-desktop`, at loads of 4 to 5, by a
  scratch form of the row that staged three times under each hold with the
  gateway left running:
  - *The hold is doubled, to 10 s.* hera learns of a pass at its next tick,
    and the pass itself (`dev-fleet scan`) took 2.9 to 3.6 s at background
    priority. Under a hold of 5 s two stagings read `Not sent`, each 4.6 s
    after the tap, and the third read the router's refusal, its hold run
    out before a tick had the pass. A tick that has the pass begins inside
    10 s wherever the tap falls against hera's clock. The row sets the hold
    by Settings' `Double the hold`, and holds the tap's body to
    `"hold_ms":10000`.
  - *The gateway is stopped while the pane is answered and the pass is
    made* (`pauseGateway` and `resumeGateway` of `e2e/support/gateway.ts`,
    the second in a `finally`), from hera's 202 for the tap until the pass
    has ended. With the gateway running, under the hold of 10 s, two
    stagings read `Not sent`, 6.0 and 6.5 s after the tap, and the third
    read `Not sent: already answered in the pane`, 3.5 s after the tap: a
    tick fell inside the pass's seconds, a listing had just shown the
    session out of its menu, and rule 7 closed the card before there was a
    pass to read. A stopped gateway ticks nothing; the first tick after it
    goes on has the pass, and rule 3 stands before rule 7 in a tick. The
    hold's time runs on meanwhile, hera's clock being the machine's: some 3
    to 4 of its 10 s are spent stopped.
  - *The fleet's loop is held still* (`pauseLoop`, from 5 s before the tap,
    and let go in a `finally`), as in row 9, so that the one pass is the
    row's own.

  The row as it stands passed in each of the five runs made of it that day:
  in `chromium-desktop` by itself, and with its file in each of the four
  projects. What it no longer shows is the native row's own line: `Not
  sent: already answered in the pane` on the strip is held by
  `test/core/item/answerFlow.test.ts`, and hera's rule 7 by the gateway's
  own tests and by row 9. A miss is still possible where a pass takes more
  than some 9 s; none was seen. The stopped gateway moves the row's race
  with hera's clock and does not end it (the whole-branch review's E15):
  hera applies its holds by a loop of its own, every 0.25 s, apart from
  its ticks, so where the gateway goes on with the hold already due the
  tap is begun before a tick has read the pass, the strip reads that
  tap's outcome and not `Not sent`, and the row fails at the strip's line
  with nothing saying that the pass outlasted the hold. The row's comment
  says so, for whoever meets that failure under a heavy load.
- **hera reads a card's session at once only after a listing showed the
  session at its menu.** The rule that finds a menu answered in its pane
  (C1.8's rule 7, `_transcript_watch` of `gateway/agent_inbox/withdrawal.py`)
  reads the session when a listing shows it out of its menu after one that
  showed it there, and otherwise once a minute. A menu answered within
  seconds of its card's coming, before any listing showed it, was found
  answered the better part of a minute later, in the one run that tried
  it; answered 15 s after its card came (`LISTED_WAIT_MS`), within some
  15 s, in every run since. Row 9 waits that long before the pane's keys.
- **Row 9 holds the fleet's loop still while the pane is answered.** A
  question answered in its pane leaves by whichever of hera's rules sees the
  pane first (above, "The W2 runbook rows"), and a pass of the scanner that
  finds no question closes the card `Question gone`. The native run's card
  was left alone with no pass between, and read `Answered in the pane`; the
  row asserts that line, so it stops the loop (`pauseLoop`) from the keys
  until the card is resolved, and lets it go on in a `finally`.
- **Chat on a question's bar is a write to the item.** For a declared poll
  and for a notice of `dev-limited`'s, Chat is `POST /v1/items/{id}/chat`
  in the form that types nothing and is held for nothing (C3.3; `openChat`
  of `src/core/net/endpoints.ts`); rows 5 and 11 hold that it is the one
  write to their item.
- **A pinned question's Next is the one under the composer while John
  writes.** After a message sent from the composer the pinned panel is
  collapsed to its line, and the bottom's own Next (`chat-next`) stands for
  it (`offersNext` of `src/core/chat/questions.ts`); row 5 takes the panel's
  Next or that one.
- **A declared ask that ends with a question mark is paged into the chat
  too.** `dev-prose`'s chat lists each poll's ask as a message of the
  agent's beside the pinned poll, and the session's scripted replies join
  after an answer or a message, one of the three ending with a question.
- **What the rows do not assert of the native run's Result column.** Row
  1: how soon the row comes, and that the response is drawn by the Markdown
  parser beyond its format and its words. Row 6: that the line comes within
  3 s. Rows 7 and 11: the counts in the runs' headings; the badge is read
  from a sync and, in row 7, from the navigation. Row 9: the line of a tap
  on a stale card, since a card that reads `Answered in the pane` has no
  option left to tap, which the row asserts; and `Question gone` for a card
  whose tap raced its pane, which no row stages. Row 10: the native row's
  own line, `Not sent: already answered in the pane`, with `Answered in the
  pane` in the History (above, "Row 10 stages a pass"); and what the item's
  own screen reads after the tap: its History row is read. Row 12: that a
  button of the bar carries no consequence. Row 13: the header's words
  while the page is hidden. Row 14: the keys of John's own iPad, which no
  headless engine has.
  Row 15: the files of the browser's profile on disk; `dump` reads the
  database through the page.
- **What the file types and leaves, in a project.** Nine typed operations,
  each on a device of its own (`ownDevice`, or `pairIn` in rows 13 and 15):
  an answer in rows 2, 3, 4, 8, 10, 13 and 15, of which row 3's is undone
  and row 10's is never typed, and a message in rows 5 and 7. Rows 1, 6, 9,
  11 and 12 write nothing but row 11's Chat, on the worker's own page. Four
  lines are typed into `dev-prose`'s pane (`> Hold`, `> Ship` and the two
  messages) and two into `dev-positron`'s (`> Retry it`, twice), each
  awaited by `typedOnce`; `dev-menu`'s menu is answered once by hera and
  twice in its pane. Row 10 changes one setting, the doubled hold, on its
  own device, draws Settings once, and stops the run's gateway for the
  seconds of its pane's answer and its pass. Rows 1, 3 and 6 end their
  poll by having the session say `Never mind.`, with nothing typed. The
  file leaves `dev-menu` at its
  prompt with no card, no hold on `dev-limited`, `dev-1` open and
  unanswered, no declared question standing, `dev-prose`'s chat in the
  stream with the session's reply to row 7's message its newest, and the
  served bundle as it was.

**A Claude session's limit menu, in the browser** (`e2e/limit-menu.spec.ts`;
the contracts' C8.24, CC-131; John's J149 of 2026-12-04). The gateway makes
an item of the rate-limit options menu that Claude Code opens at a usage
limit, and the page draws it with what it had: the spec holds that, on the
fixture fleet's `dev-limit` (`limitMenu`, `endLimitMenu` and `paneHeight` of
`e2e/support/fleet.ts`; `dev-fleet limit-menu`), in `chromium-desktop` and
`webkit-phone`, where it was run; nothing of it is a project's own.

| Test | Holds |
|---|---|
| `aLimitMenuIsAProtectedRowAndAnItemWhoseFundsRowCannotBePressedAndStopClosesIt` | the row: a poll under the protected `!`, its line the menu's title, the two rows the gateway knows as its buttons in the danger's outline, and the row that adds funds listed under them with `Answer at the terminal`, no button; the item's screen: the title as the question, the program's notice of the limit as the context, the three rows as options in the danger's outline, none recommended, the funds row disabled and naming its reason, no Reply, Chat, More or More options, and no other control of the screen disabled; a press on the funds row writes nothing and the fixture's tripwire `LIMIT-FUNDS-CHOSEN` is never there; Stop goes under its hold, `Answered Stop and wait for limit to\u2026 \u00B7 dev-limit` with Undo, and the receipt reads `Sent: the menu closed` in the strip's neutral tone, since a success is said only of a state and code the page knows to be one (`SUCCEEDED` of `src/core/item/answerFlow.ts`); the menu is gone from the pane under its notice, one answer was written, the row leaves, and Read's row and the bar of the item it opens say `Answered: Stop and wait for limit to\u2026 \u00B7 N s` |
| `aLimitMenuInAPaneTooShortForItIsNoRowAndHealthSaysItsDialogCouldNotBeRead` | the fixture's pane made 16 lines high at once (`tmux resize-window` on the fleet's own server), which still shows the menu and which C8.24 does not take a menu of three rows for whole in: the Inbox has no row of it; after hera's minute Health's block `Sessions whose questions hera cannot read` names `dev-limit` with `hera \u00B7 its dialog could not be read: answer at the terminal \u00B7 since` its time, and holds no control; nothing was typed into the pane |

One line of the page was wrong for this item and is changed with it:
Health said of the cause `dialog_unread` that `its goal draft's dialog could
not be read`, which a limit's menu is not. The cause is one for both
(C8.23, C8.24) and does not say which, so the line names neither: `its
dialog could not be read: answer at the terminal` (`unreadCause` of
`src/core/lines.ts`).

**A call that pi-warden held, in the browser** (`e2e/warden-hold.spec.ts`;
John's word of 2026-12-04: "Another class of yes/no question I'm not seeing
in the Inbox are when pi-warden asks me for approval to run a risky
command."). On hera pi-warden opens no dialog: it fails the call, the agent
asks in prose, and the user's next message approves. The gateway makes an
item of that from the Pi session's own record and answers it by one message
into the session's chat (agent-inbox a0550aa0), by its own way, as every
write into a Pi session goes; the page draws it with what it had. The
session is `dev-warden`: the gateway's own fixture for the plain hold
(`wardenHeld` and `endWardenDialog` of `e2e/support/fleet.ts`; `dev-fleet
warden --steer`), whose session runs the call after a reply that approves
by pi-warden's own word lists and leaves it after any other; and for
commands and calls that the fixture does not hold, the suite's stand-in
under the same name (`wardenHold` and `endWardenHold` of
`e2e/support/warden.ts`; its pane is `e2e/support/wardenPane.mjs`, which
records a typed line as the user's message). Run in `chromium-desktop`,
`webkit-phone` and Firefox; nothing of it is a project's own.

| Test | Holds |
|---|---|
| `aHeldCallIsOneProtectedRowAndAScreenThatSaysWhatEachAnswerSendsAndApproveIsRecorded` | the hold is the session's one row, a poll under the protected `!`, its line the command, its buttons `Approve` and `Decline` in the danger's outline, inside the row, the page no wider than its window; its screen: `pi-warden held a bash call` as the question, `Held by pi-warden for N min \u00B7 Pi \u00B7 dev-fleet` under it where its source would say `Waiting at a menu`, the command whole in the command's block, each answer with `Sends:` and its message under its label, none recommended, a Reply, no Chat, More, More options or confirm step, the context under them with `Why pi-warden held it:` and the agent's words, and no control of the item's own disabled (the bar's chevrons are the pass's); one press of Approve goes under its hold, `Answered Approve \u00B7 dev-warden` with Undo, the receipt is `\u2713 Recorded` in the success tone, the session's record gains Approve's one message, the session's pane says that it ran the call, one answer was written, the row is gone and no row of the session's comes in eight seconds, and Read says `Answered: Approve \u00B7 N s` |
| `declineOnTheRowsOwnButtonGoesInOnePressAndIsRecordedAndTheRowLeavesAtOnce` | Decline pressed on the row, a tap in the phone projects: `Answered Decline \u00B7 dev-warden`, the row leaves at once, `\u2713 Recorded`, the record gains Decline's one message, the session's pane says that it leaves the call, and no row of the session's comes after |
| `aReplyThatBeginsWithASlashIsRefusedInItsSheetWithHisWordsKeptAndRewordedItGoes` | a Reply `/compact first`, sent: hera's 422 reads in the sheet under the field, `A reply that begins with / or ! would run as a command in Pi. Reword it, or answer at the terminal.`, the field keeps his words and Send can be pressed, the strip says nothing, the screen stays on the hold's item, and nothing is typed into the session; reworded there, it is `Replied \u00B7 dev-warden` and `\u2713 Recorded`, the record holding those words alone, hera having answered the two Replies 422 and 202 |
| `aMessageTypedAtTheTerminalClosesTheOpenItemAndItsRowWithNothingSent` | with the hold's screen open, a line typed into the session's pane: the bar is `resolved` and says `Answered at the terminal`, the two answers stand there disabled and a press on one writes nothing, the record holds the typed line alone, the row goes, and no answer was written |
| `aLongCommandAThreeLineOneAndACutOneAreWholeInTheirBlockWithTheAnswersInReach` | four holds of the stand-in in turn: a command of 500 characters, whole in its block, wrapped inside it on two lines or more, no cut said; one of three lines, on three lines or more; one past pi-warden's 500, its first 500 characters and `\u2026` with `command clipped` under it; for each the page scrolls nowhere sideways and each answer and the Reply, brought into the window, stands whole inside it under no other part; and two calls of which one is the long command: each command whole in a block of the context that stands inside the window and is no wider than its box, the long one wrapped onto several lines and the short one on its one |
| `twoHeldCallsAreOneRowWhoseContextListsBothUnderTheAnswersAndApproveSendsTheOneMessage` | two calls held in one turn, the stand-in's: one row whose line is `pi-warden held 2 calls`, no command's block, Approve saying `pi-warden runs one call for each approval and holds the next again, which comes back as its own question.` before `Sends:` and the message for both; the context under the answers and the Reply: `1. bash`, its command, its reasons, `2. bash`, its command, its reasons, `The agent asks:` and the agent's words, the two blocks on three lines and on one, neither wrapped nor wider than its box; Approve is `\u2713 Recorded` and the record gains the one message |
| `withAutoApproveOnAHoldIsARowAsBeforeAndIsNeverApproved` | hera's Auto-approve ticked in Settings: the hold is a row with its two answers, stands twenty seconds, and nothing is typed into the session; the setting is left off |

**pi-warden's approval dialog, in the browser** (`e2e/warden-dialog.spec.ts`;
the same word of John's). In its confirm mode, the Positron hosts',
pi-warden stops a risky call in a dialog of two rows in the session's pane.
The gateway makes an item of the pending call and the dialog where the
record and the screen agree, and answers it in the pane by an arrow at the
most and Enter (agent-inbox 04a6a619); the page draws it with what it had,
but for one entry: a Yes whose dialog hera saw close before the call's
result was recorded ends `sent` under `dialog_closed`, which the page takes
for final as it takes a limit menu's `menu_closed` (`isSentForGood` of
`src/core/item/answerFlow.ts`). The session is `dev-warden`: the gateway's
own fixture for the plain dialog and for two calls (`wardenDialog` and
`endWardenDialog` of `e2e/support/fleet.ts`; `dev-fleet warden`), and for a
long and a wide command the suite's stand-in under the same name
(`capturedDialog` of `e2e/support/warden.ts`), which draws the screen of
the gateway's own captures of a real dialog line for line and takes its
keys (`e2e/support/wardenDialogPane.mjs`). What the two specs share is
`e2e/support/wardenPage.ts`. Run in `chromium-desktop`, `webkit-phone` and
Firefox; nothing of it is a project's own.

| Test | Holds |
|---|---|
| `aDialogIsOneProtectedRowAndAScreenWithItsCommandAndItsReasonsAndYesIsRecorded` | the dialog is the session's one row, a poll under the protected `!`, its line the command, its buttons `Yes` and `No` in the danger's outline, inside the row, the page no wider than its window; its screen: `warden: allow this bash call?` as the question, `Asked by pi-warden for N min \u00B7 Pi \u00B7 dev-fleet` under it where its source would say `Waiting at a menu`, the command whole in the command's block, the two answers, neither recommended, no Reply, Chat, More, More options or confirm step, the context `Why: destructive: git clean (removes untracked files)` under them, and no control of the item's own disabled; one press of Yes goes under its hold, `Answered Yes \u00B7 dev-warden` with Undo, the receipt is `\u2713 Recorded` in the success tone, the pane shows no dialog and the session's closing words, the record holds the tool's own result, one answer was written, the row is gone and no row of the session's comes in eight seconds, and Read says `Answered: Yes \u00B7 N s` |
| `noOnTheRowsOwnButtonGoesInOnePressAndIsRecordedAndTheRowLeavesAtOnce` | No pressed on the row, a tap in the phone projects: `Answered No \u00B7 dev-warden`, the row leaves at once, `\u2713 Recorded`, the pane shows no dialog, the record holds pi-warden's own words of a declined call, and no row of the session's comes after |
| `twoHeldCallsAreTwoDialogsOneRowAtATimeAndTheFirstYesIsSentAndFinalNotRecorded` | two calls of one message: the first dialog is the session's one row; Yes ends `Sent: the dialog closed` in the strip's neutral tone, with no Undo, the record still holding no result and the pane the second call's dialog; that call is then a row of its own, another item, whose No is `\u2713 Recorded`; the record then holds both results, the first run and the second declined |
| `aDialogAnsweredAtTheTerminalClosesTheOpenItemAndItsRowWithNothingSent` | with the dialog's screen open, Down and Enter in the session's pane: the bar is `resolved` and says `Answered at the terminal`, the two answers stand there disabled and a press on one writes nothing, the record holds the declined call, the row goes, and no answer was written |
| `aCommandThatTheDialogCutAndAWideOneAreWholeInTheirBlockWithBothAnswersInReach` | two captures in turn, drawn by the stand-in: a command of 13 lines and 925 characters, of which the item has the dialog's first 500 and `\u2026` on its seven lines with `command clipped` under it, and Yes from the page is `\u2713 Recorded`, the record holding the tool's result; and one line of 353 characters, which the pane wraps onto three and the item has as one, whole, wrapped inside its block, and No from the page is `\u2713 Recorded`, the record holding the declined call; for each the page scrolls nowhere sideways and both answers, brought into the window, stand whole inside it under no other part |
| `withAutoApproveOnADialogIsARowAsBeforeAndIsNeverAnswered` | hera's Auto-approve ticked in Settings: the dialog is a row with its two answers, stands twenty seconds, its dialog in the pane still and no result in the record; the setting is left off |

**The fleet at a glance, in the browser** (`e2e/glance.spec.ts`; John's word
of 2026-12-04, J158, and J160; below, "The fleet at a glance, since J158").
Each case stands on a device of its own whose Inbox lists only what the case
declares, of the stream's frames as of its syncs (`ownList`: the page's own
`fetch` is wrapped before the client takes it, since a session's chat that
hera pages after an answer comes by a frame and was a row under a list a
case had just emptied). The fleet is hera's, read by the page as it stands:
the summary's lines are held against the snapshot hera served that page, by
a table of colours that is the spec's own. Two cases set the fixture fleet
(`dev-fleet set`) and put it back in a `finally`. Run in `chromium-desktop`,
`webkit-phone` and Firefox.

| Test | Holds |
|---|---|
| `theFleetStandsAtAGlanceUnderAnInboxAnsweredThrough` | on a fresh open of an Inbox that lists nothing, with no Fleet opened before: the summary, once, in the list under the line of an empty Inbox on a phone and in the detail's pane on a desktop; a line for every session hera served but a conductor's (J160), each in the colour of its status and in the summary's order; its head counts the lines; it leaves when an item arrives and stands again once that is answered by its row's button |
| `besideAListTheSummaryComesInThePaneThatTheLastAnswerEmptied` | the desktop projects: the one row opened beside the list and answered on its own screen; the page clears the pane (J138) and the summary stands in it |
| `aSessionThatBeginsToWorkTurnsItsLineAndMovesNoControl` | `dev-idle` set to run a turn with the summary standing and no Fleet open: its line turns from grey to green and stands higher; every line is what hera served; every control of the page stands where it stood, with a mouse at rest on the line that moved |
| `at390PxNoLineScrollsSidewaysAndALongTitleIsCutBeforeItsWordAndHost` | every project at 390 px, a title of 116 characters: the title cut by the ellipsis, its word and host whole after it inside the window, nothing scrolling sideways, and the last line whole over the list's foot with the list at its end |
| `aLineOfAHostOutOfReachIsYellowAndDimmedAsOfItsLastListing` | the fixture's remote out of reach: its two sessions yellow, marked old and drawn dimmed; no line of hera's own is |
| `aSessionsGoalThatReadsBlockedTurnsItsLineRedAndOneThatIsPausedYellow` | with `goal` stood in on the page's own read of the fleet, in the wire's form, since the fixture gateway serves none yet: a working session whose goal reads blocked is red and says `Blocked`; one at rest and paused, and one working and out of its budget, are yellow and say `Paused` and `Budget limited`; one in error and paused stays red and says `Error`; `active` and an unknown state change nothing; every line in the summary's order by those colours, and the head counting them |
| `tenIdleMinutesTakeTheSummaryAwayWithTheListAndHisPressBringsBothBack` | ten idle minutes on the test's clock: the list under its cover's one button, no summary anywhere; his press on the button brings back the list's line and the summary, read anew |

**The notifier's run, in the browser** (`e2e/zzzz-notifier.spec.ts`;
`gateway/README.md`, "Phase 2C's notifier run" and "In the web mode"; the
design's 5.6, 10.1 and D14). The gateway's sixteen rows were run by hand
against the fixture fleet's fake Home Assistant, with the Simulator's app
beside it. Here each row that a page can show is a test named for it, with
a browser beside the phone: the phone is the fake's, its cards read and its
buttons tapped through `dev-fleet tap` (`e2e/support/notifier.ts`), and
the page is the worker's own, which shows what each tap left. The file is
one of those that restart the gateway (above, "The specs that restart the
gateway"): `chromium-desktop` alone, serial, behind `zzzz-harness.spec.ts`.
Before its first test it starts the fake (`startFakeHa`), pairs a browser
of its own as the phone (`phoneProfile`), waits on that phone's page until
each of `dev-menu`'s and `dev-permission`'s forms that stands open in its
pane is a question's row, which is to say an item in hera's store
(`heraHoldsWhatStands`), and starts the gateway again with
the fake's lines and `ha_iphone = "<the phone's name>"`
(`restartGateway(withHa(...))`). The wait is the hook's order and step 1
needs it: the notifier settles what the store holds as it turns on, and a
question that hera first stores after that is an arrival with a card of
its own; in a run that began with this file the gateway was stopped inside
hera's first tick, one run in ten before `dev-permission`'s dialog was
stored, and step 1 found that card. After its last, whatever happened, it
enables answers, resets the breaker, stops the fake, starts the gateway
again on the `gateway.toml` that the setup wrote, and revokes the phone,
and then holds that the file is the setup's and holds no `ha_` line.
`AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/zzzz-notifier.spec.ts
e2e/zzzz-harness.spec.ts --project=chromium-desktop` runs it, fourteen
tests in some ten minutes, of which the outage's test waits three.

The runs of 2026-11-26, at the director's `01a6eb0`, each on a gateway and
a fleet of its own. The command above, with the file as it stands: 18
passed in 11.5 minutes, this file 10.5 of them, between 21:47 and 21:59
PST at loads of 3 to 6. The four last files that block the worker, in
their order (`zz-steward`, `zzz-handover-rows`, `zzzz-harness`, this one),
which is how a whole run meets the file, behind a fleet started again as
new and with `dev-prose` bound to a discussion: 35 passed in 22.5 minutes,
this file 13.9 of them, between 21:10 and 21:33 PST at loads of 7 to 17,
with the file as it stands but for one rule added after it, that the card
awaited carry the button of option 1. Two runs of those four files before
that one each failed once in this file. The first failed at row 1, for an
outage's return, which `freshCard` now waits out (below). The second
failed at rows 3 and 4: the Watch's tap ended with the tool's exit 1 and
no status. The assertion as it then stood kept nothing of what the tool
had said, the same tap passed in the five other runs of the row, and the
cause was not found; a tap's failure now says the tool's whole outcome
(`holds`), what it printed on both streams among it.

A blocking card goes 20 s after its question arrives and waits while a
device is in front and was touched within the last 60 s. So every test
that waits for a card hides its page first (`setVisibility`), which tells
hera at once that the device has left the front, and a card stands some
25 s after its question. "A card for `dev-menu`" is the spec's own
`freshCard`: where the session's form stands open it is answered in its
pane first (`1` and Enter, then a pass), the form is opened anew
(`openForm`), and the card awaited is one that did not stand before,
names the session and carries the button of option 1. `untilCard` alone
would not do for it: the line that hera leaves under an earlier question's
tag, as `Not sent`, keeps that question's title, so the first notification
whose title holds `dev-menu` may be such a line. The steward's card and
`dev-prose`'s are awaited by `untilCard`.

hera gives a question no card of its own while an outage concerns it and
for 180 s after that outage ended: the question joins the one summary
(C7.8). The scanner's silence is such an outage, and a fleet started again
as new opens one, since hera then knows of no pass until the new loop's
first: `zzz-handover-rows.spec.ts`, two files before this one, starts the
fleet again twice. Behind it, the file's first fresh question got `1
blocking item from hera` and no card (seen on 2026-11-26, with the four
files run in their order; the next such run's store held a
`scanner-silent` episode that had cleared under 180 s before that
question fell due). So where the fake took a summary and no card
for a fresh question, `freshCard` waits the 180 s out, once, and asks
again; a question that joins the summary a second time fails its test by
that name. By itself the file meets no such return.

| Row | Test | What it holds |
|---|---|---|
| Step 1 | `step1TheNotifierIsOnForThePhoneAndPostsNothingForWhatStood` | the sync's `health.notifier` reads `state` `ok` and `device` the name of the phone's pairing; Settings' path reads `ok` and that name, as served, with no control in it; the fake's record is empty before and after. Then the half that a look within seconds could not fail for (the fix wave's Task 56; the whole-branch review's E11): a question of `dev-menu`'s or `dev-permission`'s that stood open when the notifier turned on is in the stream, in the run `blocking`; the page is hidden, which tells hera that no device is in front; and 30 s later, past hera's 20 s for a card, the fake's record is still empty and nothing stands on its phone. Seen to fail there, the record holding a card for each question that stood, with `turn_on` of `gateway/agent_inbox/notify/policy.py` noting what stood as `waiting`, planted and put back |
| 1 | `row1ACardsLinkIsAPageOfThisOriginAndItsAnswerReadsFromTheIPhone` | a card for `dev-menu`: its Open prints `<origin>/item/<tag>`; `tap <tag> 1` is 202; the pane reads `Using Strict (Recommended) for the evaluation.`; the History's newest row is `dev-menu`'s and reads `Answered 1 from the iPhone` |
| D14 | `theCardsLinkOpensItsItemAndLaterItsSettledBar` | the link's path opened in the page: the item's screen, its question holding `Which policy should be used for this`; `tap <tag> 2`: 202; a new page of the browser at the same address shows the item under the bar `resolved` |
| 2 | `row2ARiskyAnswerWaitsForTheUnlock` | a card for `dev-permission`: `tap <tag> 1` exits 1 with `needs unlock` and no status, and the dialog stands; with `--unlocked` it is 202, the pane reads `The fixture tests pass.`, and no always-allow file is there |
| 3 and 4 | `rows3And4LaterPostsNothingAndTheWatchAnswers` | a card for `dev-permission`, which carries Later: `tap <tag> later` exits 0 with the status 0, and the fake records a tap that posted nothing; the page still shows the dialog's row, and the dialog stands in its pane; `tap <tag> 1 --watch --stale --unlocked`: 202, the pane reads `The fixture tests pass.`, and the History's newest row reads `Answered 1 from the Watch` |
| 5 | `row5APaneAnswerWithdrawsTheCardAndTheRow` | a card for `dev-menu`, its row on the page; `1` and Enter in the pane: within 90 s the fake took, under that tag, a body that holds `Answered in the pane` and after it a clear, and the row leaves the page |
| 6 and 7 | `rows6And7AVoidedAndAUsedNonceAreRefused` | `tap <row 5's tag> 1 --stale`: 409 `nonce_invalid`, and the fake takes `Not sent` under the tag; `tap <row 1's tag> 1 --stale`: 409 `nonce_used`, and nothing more under the tag. The page is hidden for each tap, and the sync at its return (`watch`) tells it nothing of row 1's item, and of row 5's nothing but an item still out of the stream under `Answered in the pane` |
| 8 | `row8AStewardsQuestionTakesNoCard` | the steward asks again (`askSteward`), and the page holds its question, `stq:dev-steward:<q-id>`, with no row of it in the Inbox; `dev-menu` then asks, with the page hidden, and its card stands, by which time hera's notifier has passed over both: no card stands for the steward's question and none was posted for it, since nothing a conductor or a steward asks or says notifies (John's word of 2026-12-03, J125 and J131; the gateway's `level_of`, 2aeba703). Until then this row was the steward's card: its button for the letter A answered the question from the phone, and the History read `Answered A from the iPhone`. The steward's own screen, in the Fleet, shows the question with its options still |
| 9 | `row9WhileAnswersArePausedBothSaySo` | a card for `dev-menu`; `agent-inbox disable`; `tap <tag> 1`: 503 `writes_disabled`, and the fake takes `Not sent: answers paused on hera` under the tag; the page's line holds `Answers paused on hera`; `agent-inbox enable`: the segment is gone and the menu stands; the same button with `--stale` is 409 `nonce_used`; the tap of a card for a fresh question is 202 |
| 14 | `row14WrongCallsAreRefusedThreeWrongSecretsTripTheBreakerAndTheTerminalClearsIt` | a card for `dev-menu`; `--secret x` first: 401 `ha_secret`, and the stream, shown again, holds one notice of a refused call, `Notification answer refused: secret`; `--user y`: 403 `ha_user`, and after a sync the same one notice reads `Notification answer refused: user`; `--no-user`: 403 `ha_user`; `--action nonsense`: 400 `ha_action`; `--secret x` twice more: 401 `ha_secret` each, and after a sync the one notice reads `user` still, the word moving only forward (the fix wave's Task 56; the whole-branch review's E14; seen to fail there, the notice reading `secret`, with `refused` of `gateway/agent_inbox/notify/notifier.py` taking each refusal's own word, planted and put back). Health's breaker row reads `tripped since` with the note `Reset it at hera's terminal: agent-inbox breaker reset`, and its Writes section holds no control; while the breaker is tripped the Inbox lists no row of `dev-menu`'s question, and its page, opened by its link, offers no option and reads `Answers are paused on hera for now. Answer at the terminal: dev-menu on hera` (J99: he is never shown a question he cannot answer; until then option 1 was pressed there and the strip read hera's line of the breaker, which held only where the press came before hera's next pass), and the menu stands; `agent-inbox breaker reset`: the row reads `not tripped`, with no note, and the question is a row of the Inbox again |
| 2D's row 6 | `g2dRow6ADeclaredChatsCardTakesAReply` | `dev-fleet declare dev-prose --ask "Which host takes the canary?" --blocking`: a card whose buttons hold `reply` and `done`; `tap <tag> reply --text "The fixture host takes it." --unlocked`: 202; in `dev-prose`'s chat a message of John's with that text, and one of hera's delivery lines (C11.4) under it. The pane is not read: whether the text is typed at once is the handover's rule, where its rows left `dev-prose` bound to a discussion |
| 10 and 11 | `rows10And11AnOutageSaysSoAndARestartCountsWhatWasUnsent` | the fake stopped, and a fresh question on `dev-menu` and on `dev-permission`: within 240 s the page's line holds `Notifications down since HH:MM`; the gateway restarted (`restartGateway()`): the stream holds a notice `Gateway restarted with <n> unsent notifications`, or `1 unsent notification`; the fake started again on the port it had: within 120 s it takes a summary whose body holds `<n> blocking items from hera`, and the line holds no `Notifications down` |
| 13 | `row13AReportShowsAsANoticeAndInTheLine` | `tap --report rate_limited --detail "Rate limit exceeded sending notification to x"`: 200, and within 15 s of a sync the stream holds a notice `Home Assistant's limit: <n> of 500 today`; `tap --report notify_failed`: 200, and the line comes to hold `Notifications down` |
| 16 | `row16RevokingThePhoneEndsThePath` | `agent-inbox revoke <the phone's device>`; `tap <the newest tag> 1 --stale`: 403 `ha_device`; Settings' path reads `off` and names no device |

Two rows are not run here. **Row 12**, the limited modes, takes the day's
count set in the gateway's own store, which no test of a page writes: the
page's half is `theFreshnessLineSaysWhatTheNotifierSays` of
`e2e/parity.spec.ts`, which reads both segments from a staged health, and
the policy's is `gateway/tests/test_policy.py`
(`test_from_300_a_window_holds_one_card_and_from_450_only_the_hourly_summary`).
**Row 15**, `ha_source`, shows nothing on a page: it is two more restarts
of the gateway, on another `ha_host` and back, for a refusal that the
phone alone hears. It is `gateway/tests/test_ha_intake.py`'s
(`test_h2_the_source_and_the_body_and_h3_the_user_in_that_order`,
`test_three_refusals_for_the_source_trip_the_breaker_and_the_users_never_do`).

What the rows found of hera and of the fake, where the plan's text read
otherwise, and what they leave:

- **`dev-menu`'s card carries no Later.** A routine question with a
  recommended option gets its answers and Open (C7.2), so `tap <tag> later`
  on it is refused by the fake, `no button later`. Rows 3 and 4 are run on
  the dialog's card, which carries Later, as the gateway's own run of row 3
  was ("the pane's dialog untouched"); its answer asks for the unlock, so
  the Watch's tap carries `--unlocked` beside `--watch --stale`.
- **Later is the tool's status 0, not none.** `dev-fleet tap <tag> later`
  prints `{"status": 0, "response": null, "fallback": null}` and `tap`
  reads `http` 0 for it; `http` is null only where no such line was
  printed, as for Open and for a tap that the fake refused. The row holds
  the 0, and that the fake's record of the tap holds no response.
- **A refused tap takes the card off the fake's phone**, as any tap of a
  button does, and leaves the automation's own line under the tag. So row
  14's later taps name the button with `--stale`, as the gateway's README
  says of a button tapped after Later; `--action` looks for no button and
  needs none.
- **A card's Reply asks for the unlock** (`"auth": true`), so the declared
  chat's reply carries `--unlocked`.
- **A tap refused for paused answers has spent its button.** hera consumes
  the nonce before it meets the pause (C7.3's H5), says `Not sent: answers
  paused on hera` under the tag, and voids the tag's other buttons. Once
  answers are enabled the same button is refused `nonce_used`, and it is
  the card of a fresh question whose tap is taken, which the row holds in
  the place of the plan's 202 for the stale tap.
- **A notification's answer reads the winner's line, and `Sent` may pass
  unseen.** On the steward's detail the panel of a question answered from
  the phone reads hera's `Sent`, while the answer is typed and not yet
  read back, and then `Answered A from the iPhone`, never `Applied`: an
  answer given from a notification or on another device shows the winner's
  line, as the gateway's row 8 was ruled. hera settles the letter in the
  tick in which it reads the steward's answer, which may be the very next,
  and the panel goes once the question is closed, so a page may draw
  either line or neither: one run read both, the next the second alone.
  The row holds that the panel read nothing else and in that order, and
  takes its proof from what stays: the decision listed on the detail, the
  letter in the steward's pane, and the History's row.
- **A voided button's refusal is told of its item.** hera's `Not sent`
  under the tag is counted in the item's `notified` (C7.5), which is an
  event of that item: the sync after row 6's tap brings the item once, out
  of the stream and under the reason it had. Row 7's tap, a second use, is
  refused in silence, and the page is told nothing. The row holds both.
- **`dev-prose` queues while its reply is read.** A session with a pane
  replies at once, after which John's message reads no line. The test sets
  `dev-prose` to queue (`queueOn`, ended in a `finally`) so that hera's
  line stands under the reply for as long as the page reads it.
- **Row 8 drops a question that stands open.** `zz-steward.spec.ts`
  spends `dev-1`, but `zzz-handover-rows.spec.ts` behind it starts the
  fleet again as new, and a new fleet asks `dev-1` again: the steward's
  ledger read `dev-1` open when this file began, behind those files as on
  a fresh fleet by itself (seen on 2026-11-26). The fleet refuses to ask
  while a question is open, so the row begins with `dropSteward()`, which
  closes nothing where none is open, and asks under the next id.
- **During the restart the page holds none of the client.** Row 11 loads
  the build's list (`/build.json`) before `restartGateway()`, as
  `aRestartKeepsThePairingAndLeavesOneGateway` leaves its page, and opens
  the stream again after it: a page in front through a restart is
  `zzzz-restart.spec.ts`'s.
- **What the file types and leaves.** Seven typed operations, every one a
  tap of the phone's that hera took: `dev-menu`'s menu three times (rows 1
  and 9, option 1; the link's test, option 2), `dev-permission`'s dialog
  twice (row 2, and row 4 from the Watch), the steward's letter, and one
  reply to `dev-prose`. The page's one answer, row 14's, is refused. A
  question that stands open when a test asks a fresh one is answered in
  its pane by the test. It leaves `dev-menu`'s menu and `dev-permission`'s
  dialog open, as a fresh fleet has them, no question of the steward's
  open, no queue on `dev-prose`, the breaker not tripped, answers enabled,
  no fake running and `gateway.toml` as the setup wrote it; and in the
  stream three notices of hera's own, unread, which stay until John reads
  them: `Notification answer refused: user`, `Home Assistant's limit: <n>
  of 500 today` and `Gateway restarted with <n> unsent notifications`.
  `Notifications down` and the breaker's notice clear by themselves, the
  first at the latest with the restart that turns the path off.

**The History's run** (`e2e/history.spec.ts`, and the last test of
`e2e/zz-steward.spec.ts`; S5.4, the design's section 8 and 7.3). The History
end to end against the fixture fleet, in the four projects. The history is
hera's, the same for every device, so each test makes what it reads: a poll
declared for `dev-prose` and answered, a notice of `dev-limited`'s marked
read, `dev-menu`'s menu answered in its pane; and a row's reason is held to
the bytes that `GET /v1/history` served the page (`watch`).
`AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/history.spec.ts
--project=<name>` runs the file for one project, fifteen tests in a desktop
project and sixteen in a phone project, in five to six minutes at background
priority (2026-11-27, at loads of 4 to 9: 4.7 minutes in `webkit-phone`, 6.0
in `chromium-phone`, 5.7 in `webkit-desktop` and 5.5 in `chromium-desktop`,
each on a gateway and a fleet of that run's own). The four of the kept
search (the parity pass's Task 48, and the chat's of Task 40) are some
seventy seconds of that, and the other two of Task 40 some thirty.

| Test | What it holds | Projects |
|---|---|---|
| `whatLeftTheStreamIsListedByDayWithHerasReason` | a declared poll answered and a notice marked read stand under `Today`, each row's reason the `reason.text` that hera's page served; the day's line reads `Today: {n} handled \u00B7 {n} answered (median {n} s) \u00B7 {n} elsewhere \u00B7 {n} read`, its parenthesis only while the device's log holds an answer of today's | all four |
| `anItemThatLeavesWhileTheHistoryIsOpenJoinsIt` | with the History in front, a poll answered in a second page of the same browser: its row joins under `Today`, and no page of the history is asked for | all four |
| `aSearchAsksHeraOnceAndItsWordsAreInNoUrlTitleStateOrStore` | P9: `zebra crossing` typed key by key under a clock that stands; one millisecond short of the pause after the last key nothing was asked, and at the pause's end one request, `GET /v1/history?q=zebra%20crossing&limit=200`; `Nothing found.`; `location.href`, `document.title`, `history.state` and everything the page keeps (`dump`) hold no `zebra`; after a reload the field is empty and no search is asked | all four |
| `aSearchWhoseCharactersNeedEncodingIsSignedAsSent` | `fix: 50% of "tests" & more` is sent as `q=fix:%2050%25%20of%20%22tests%22%20%26%20more&limit=200`, and hera, which answers only a request signed as it arrived, answers 200 | all four |
| `markUnreadPutsTheItemBackInItsRun` | under a hold of 5 s, Mark unread on a read notice's row: `Marked unread \u00B7 dev-limited` with Undo, the body `{"read":false,"reason":null,"hold_ms":5000}`; its Undo: hera's hold `cancelled`, and 8 s on the row stands and the stream holds no such notice; Mark unread left to its hold: the row leaves the History and the notice is back in the stream, in the run it stood in | all four; a tap in the phone projects |
| `recentlyAnsweredKeepsHisOwnAnswers` | a poll answered by the device, a notice read and `dev-menu`'s menu answered in its pane are listed; under Recently Answered the poll alone of the three, and no row whose served `reason.code` is other than `answered`, `answered_text` or `answered_chat`; turned off, the three are back | all four |
| `aRowOpensItsItemByItsTagAndBackReturns` | a row's own control: the path `/item/<16 hex>`, the tag hera serves for the item, its screen on the bar `resolved` under the row's reason; the browser's Back: `/history`, the History and the row | all four |
| `theDecisionsUndoAsksFirstAndSendsOnlyAfterTheAnswer` | the sample `history-decision`, as an item of `dev-steward` decided `D-9`, the first item of each page of the history (`alter`): its row offers `Undo D-9`; the press asks `Confirm: undo decision D-9.`; Cancel sends nothing; the confirmation sends `POST /v1/decisions/dev-steward/D-9/undo` once, `{"confirmed":true,"hold_ms":5000}`, which hera refuses 404 `unknown_decision`, and the strip reads `No such decision.` | all four; a tap in the phone projects |
| `aDoublePressOnUndoOfADecisionSendsOne` | the parity pass's Task 40, on a device of the test's own under a hold of 5 s, whose clock is the test's. The same sample, and its row's `Undo D-9` brought into view. Under the page's stopped clock the row's Undo is pressed, and 150 ms of that clock later the question stands, `Confirm: undo decision D-9.`, its act `Undo D-9` disabled and `aria-busy`: a press at the act's middle sends nothing, and the question stands; so too a millisecond short of the settle time's end. Once that time was let pass the act is enabled, and one press there sends `POST /v1/decisions/dev-steward/D-9/undo` once, `{"confirmed":true,"hold_ms":5000}`, which hera refuses 404 `unknown_decision`; the strip reads `No such decision.`, the question is gone, and 2 s on no second undo was sent | all four; a tap in the phone projects |
| `aChatsRowReadsDoneForNowWithItsTime` | the parity pass's Task 40 (what W3 left to a browser), on a device of the test's own under no hold. `dev-prose` asks a question of its own with no prompt before it, and a pass pages it, so that its chat stands in the stream with that question its newest message; the chat is opened from its row and put down by Done for now, hera answers 202, and the row leaves the stream. The History lists the chat under `Today`: `CHAT`, `dev-prose`, its reason the `reason.text` that hera's page served, which reads `Done for now HH:MM` under the served code `done_for_now`, and no action. In a `finally` the session asks a second question, and the chat's row is back in the stream | all four |
| `offlineItKeepsItsRowsAndSaysSo` | hera lost while the History is in front and the page not hidden: the freshness line reads `Offline`, and with the page's clock stopped from that moment, so that no minute begins, the History's own line begins `Offline` within the time one action has, over the rows as they stood, and no page was asked for; hera heard again, the line goes and the rows stay | all four |
| `hiddenAndShownAgainOfflineItSaysNothingToShow` | the History in front and live, a notice's row in it; the page hidden, hera lost and the page shown (`goOffline`): with the page's clock stopped once the freshness line reads `Offline`, the History reads `Nothing to show while hera is unreachable`, draws no row and has asked for no page; hera heard again, the line is gone within the time a page has to go live, and the row is back | the phones |
| `backFromAResultReturnsToTheSameWordsResultsRowAndPlace` | J53. A notice of `dev-limited`'s marked read; `quagga foal` typed, which no item of the fleet holds, and hera's answer to the search joined (`alter`) by the notice as a page of the history served it and by 60 rows of the wire sample `history-read`'s form, each with an id and a tag of its own, 30 that left the stream in the milliseconds after it and 30 before: 61 rows, a list of at least twice its pane's height, with the notice's row brought to the middle of the pane and the scroller short of its end. The row's own control: its item's screen, with nothing the page keeps (`dump`) and no `history.state` holding `quagga`. The browser's Back: `history-search` holds the same words; the same 61 ids in the same order; the notice's row carries `data-selected="true"` and its `row-open` `aria-current`, and no other row is selected; the scroller within 2 px of where it stood; and from the press to the end, the search's pause waited out, the page made one request whose address holds the word, `GET /v1/history?q=quagga%20foal&limit=200`, the one of the typing | all four |
| `backFromAChatThatARowOpenedReturnsToTheSameWordsResultsRowAndPlace` | J53, for the other screen that the History pushes over itself (what the parity pass's Task 48 left to Task 40). A poll declared for `dev-prose` and answered by the device, whose row of the History offers `Chat`; `quagga foal` typed, and hera's answer to the search joined by that poll and by the 60 rows, as above: 61 rows, the poll's row brought to the middle of the pane and selected, by the focus put on its own control. Its `Chat` is waited for until it is enabled, a mouse over the row by then, before the scroller's place is read, and is then pressed at its middle where it stands, whole in view (the fix wave's Task 56; the whole-branch review's E2a1: a row's `Chat` is drawn waiting for the list's settle time, and Playwright's own press of a control that is not enabled tries again and brings it into view by `scrollIntoView`, to the end, the middle or the start of its scroller in turn, so that the press moved the list and the page then kept the moved place; the three projects of the whole run of 2026-11-27 read 31, 312 and 335 px, and the 31 was made again in `webkit-phone` with the control held disabled for 750 ms under the old press): hera opens the session's chat, and the chat's screen stands at `/item/<16 hex>`, the History's gone, with nothing the page keeps and no `history.state` holding `quagga`. The browser's Back: `history-search` holds the same words; the same 61 ids in the same order; the poll's row carries `data-selected="true"` and no other row does; the scroller within 2 px of where it stood; and from the press to the end, the search's pause waited out, the page made one request whose address holds the word, the one of the typing | all four; a tap in the phone projects |
| `aKeptSearchGoesWhenThePageWasHidden` | J53. The same to the item's screen; the page hidden and shown under it (`syncNow`), which purges what the History holds; Back: `history-search` is empty, the list is the pages', read from hera anew, with the notice's row and none of the 60 joined rows, no row selected and the scroller at its top; no second request holds the word, and nothing the page keeps does | all four |
| `aSearchLeftByTheNavigationIsNotKept` | J53. `quagga foal` typed and found, the 60 joined rows, the list scrolled to its middle; the navigation's Fleet and its History again: the field is empty, none of the joined rows is drawn, no row is selected, no second request holds the word, and nothing the page keeps does | all four |
| `theStewardsDecisionIsUndoneForReal` (zz-steward) | behind the test that gave the decision: the History's row of `stq:dev-steward:dev-1` offers `Undo D-{n}`, the number read from the row; confirmed, hera answers 202, the strip reads `D-{n} undo \u00B7 dev-steward` with Undo, and once the hold of 5 s has passed the steward's pane was typed `> D-{n} undo` and no other line | chromium-desktop |

What the tests found of the page, of hera and of the engines:

- **A row's own control takes a click only from a pointer that has moved
  over the row.** The History's rows keep the list's stillness
  (`src/core/stream/stillness.ts`), in which the first sight of a pointer
  is no move: Playwright's `click` alone, which moves the mouse straight to
  the button of a screen just drawn, is refused, with nothing sent and no
  line. A spec hovers the row and then clicks its control; in the phone
  projects it taps, since a finger that comes down was nowhere before
  (`press` of `e2e/history.spec.ts`).
- **A hidden page keeps no history.** The page's purge empties the History
  with everything else hera served (the design, 7.3), so after `goOffline`,
  which hides the page and shows it again to end its stream, the History
  holds no row. As first built it then had no line of its own either until
  the minute's tick (seen once, in Chromium: one row before, none and no
  line after, and the row back within 5 s of `goOnline`). Since the fix
  wave's X9 the History says so at once: hidden while live and shown again
  with hera unreachable, it reads `Nothing to show while hera is
  unreachable` with no rows, by the plan's rule for the model (nothing held
  while hera is unheard), and not by its sentence that the rows stay under
  `goOffline`, which cannot hold through a hide's purge. Back online that
  line stands until the engine is live, and the rows return with the read
  the showing owed, which is made as the engine turns live (the parity
  pass's Task 27; as first built, at the stream's first `health` frame or at
  the minute's tick). `hiddenAndShownAgainOfflineItSaysNothingToShow`
  holds it in the two phone projects. The
  offline test loses hera as a phone that stays in front loses its network:
  every call is cut by a route, and the open stream, which a route reaches
  no more, is given up by the page once 45 s with no byte have passed, by
  the page's own clock (`fresh.clock.install()`,
  `page.clock.fastForward(STREAM_IDLE_MS)`); the clock is then stopped while
  the History's line is looked for (`stopClock`), and let run and set back
  to now before hera is heard again. Playwright's `context.setOffline(true)`
  ends no stream that is open: in Chromium a page stayed `Live` under it,
  its keepalives still arriving, for the 75 s it was watched.
- **The History's own line follows the connection at once.** As first
  built the session composed the History anew only at the first tick of
  each minute of the clock and when the health changed, so the freshness
  line read `Offline` at once and the History's line, over rows that stay,
  up to a minute later, and the test moved the page's clock a minute on.
  Since the fix wave's X9 the session tells the History at each change
  between hera heard and not heard (`connectionChanged` of
  `src/core/app/session.ts` and of `src/core/history/model.ts`), which
  publishes its view and reads nothing: the line stands, or goes, at that
  moment. The test moves no minute on any more: it stops the page's clock
  as soon as the freshness line reads `Offline`, so that no tick can draw
  the line for it (with the clock running, a minute would begin inside the
  wait in one run of three, and the test would pass without the mend). With
  the publish taken out of the model's `connectionChanged`, planted and put
  back, it failed in `webkit-phone`, the line never drawn. The
  hidden-and-shown case stops the clock in the same way. It stayed green
  with that publish alone taken out, the refresh at John's return drawing
  its line as well, and failed with both taken out; before its clock was
  stopped it had passed even so, 18 s late, as a minute's tick would draw it.
- **Every test pairs a device of its own.** hera gives a device ten pages
  of the history at once and one more every six seconds
  (`gateway/agent_inbox/limits.py`). A showing reads up to five pages while
  the day's items go on, as they do by the time a whole run comes to this
  file, a search is one more, and a reload reads them again. The search's
  test waits before its reload for whatever two showings and its search owe
  beyond ten, and the day's test, where five pages do not reach the day's
  start, brings the control for the page after into view once every six
  seconds until the day's line stands; neither wait was met in a run of the
  file alone, where a showing is one page.
- **A notice read first has left by the time an answer is recorded.** hera
  applies what it took in the order it took it, so the day's test marks its
  notice read before it answers its poll, and opens the History once the
  strip reads `\u2713 Recorded`: the page that hera then serves holds both.
- **A question's act takes nothing for its settle time, in a browser too**
  (the parity pass's Task 40; W5 parked it as `a double press in a browser
  on Undo D-n and on Approve`). The question before `D-n undo` opens in
  John's press, and its act comes to stand under a hand that pressed a
  moment before: the act takes nothing for 300 ms after the opening
  (`SETTLE_MS`; `UndoAsked` of `src/core/history/screen.ts`, over the one
  record of `src/core/app/asked.ts`), which Vitest alone held until now.
  `aDoublePressOnUndoOfADecisionSendsOne` presses under the page's stopped
  clock (`fresh.clock.install()`, `stopClock`, `letPass`), so that the
  second press falls inside the wait whatever the machine's load: at the
  act's own middle, by the mouse or a finger at that point (`pressAt`),
  since Playwright's own click waits for a disabled button to be enabled.
  With `ask` of `src/core/app/asked.ts` made to begin no wait, planted and
  put back, the test failed in `chromium-desktop`: 150 ms after the press
  that opened the question its act was enabled. The review's Approve stands
  on the same record, and its case failed with it (below, "Health, the
  alarms, the review and Settings").
- **A press aimed at a point needs its control in view.** The sample
  decision is of 7 November 2026, so its row stands under every row of the
  day, and by the time a run of the whole file comes to the double press
  those are eight and more: at a phone's height the row's Undo lay under
  the fold, a tap at the middle of its box landed on nothing, and no
  question opened (seen once, in `webkit-phone`, the test having passed
  there by itself on a fleet whose History was short). `pressAt` brings its
  control into view before it reads the point, and the test brings the
  row's Undo into view before it stops the clock.
- **A chat that was put down comes back by its session's word alone**
  (S7.3). `aChatsRowReadsDoneForNowWithItsTime` lets its Done for now take
  effect, where the chat's other tests undo theirs, since only a chat that
  has left the stream has a row in the History; and every later spec needs
  `dev-prose`'s chat in the stream. So the test has the session ask twice,
  each time with no prompt before it and paged by a pass (`dev-fleet later
  --unposted`, `scan`): once before, so that the chat stands in the stream
  whatever a test before left of it, and is put down only once that
  question is its newest message, nothing of the session's being then on
  its way to bring it back too soon; and once in a `finally`, which brings
  it back. The row's reason is hera's text as sent, the time in it hera's
  own: with the row made to compose `Done for now` itself for that code,
  planted in `historyRow` of `src/core/history/screen.ts` and put back, the
  test failed in `chromium-desktop`, `Done for now` against the served
  `Done for now 02:01`. The other reason of a chat's that W3 named,
  `Answered 3, then chat`, has no browser case: the director's corrected
  copy takes no No, then chat, and core's test holds it.
- **A chat that a row's Chat opened is pushed by the History's own
  wrapper.** The History keeps its search only under a screen that it
  pushed itself, and a chat is pushed a moment after the press, once hera
  has answered (`openHistoryChat`). With the row's Chat handed the router's
  own function in the wrapper's place, planted in
  `src/ui/history/HistoryScreen.tsx` and put back,
  `backFromAChatThatARowOpenedReturnsToTheSameWordsResultsRowAndPlace`
  failed in `chromium-desktop`, the field empty at the return. The test
  selects its row by the focus before it presses Chat, so that the selected
  row it then holds does not turn on whether an engine gives a pressed
  button the focus.
- **What the file types and leaves, in a project.** Four typed operations,
  on four devices: the answers of the day's test, of the joining test, of
  Recently Answered and of the chat's kept search, each `> Keep` in
  `dev-prose`'s pane, awaited by `typedOnce`. Five notices of
  `dev-limited`'s, and a sixth in a phone project, each ended in a
  `finally`; `dev-menu`'s menu answered once in its pane; two undos that
  hera refused, on two devices; two questions that `dev-prose` asks of
  itself, with nothing typed, and its chat put down once by Done for now
  and brought back by the second. It leaves `dev-menu` at its prompt with
  no card, no hold on `dev-limited`, no declared question standing,
  `dev-prose`'s chat in the stream with the session's second question its
  newest message, and `dev-1` as it found it.
  The last test of `zz-steward` is one typed operation more, in
  `chromium-desktop`, on a device of its own: `> D-{n} undo` in the
  steward's pane, which the fixture steward notes and writes nothing for,
  so the decision stays listed.

**Health, the alarms, the review and Settings, end to end**
(`e2e/health.spec.ts`, `e2e/review.spec.ts`, `e2e/settings.spec.ts`; the
design's 5.3 to 5.5, section 8 and 10.2; S12.1). Twenty-seven tests against
the fixture fleet: twenty-four in the four projects, the double click on
Acknowledge in the two desktop projects, the strip over Settings in
`chromium-desktop` and `webkit-phone`, and the lines over Settings in the
two phone projects.
`AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/health.spec.ts
e2e/review.spec.ts e2e/settings.spec.ts --project=<name>` runs the three
files for one project, in a little over two minutes as W5 built them. Since
the parity pass `e2e/health.spec.ts` alone takes some four minutes for a
project (2026-11-27, at background priority and loads of 4 to 8: 3.6 in
each phone project, 4.4 in `webkit-desktop`, 3.7 in `chromium-desktop`), and
`e2e/review.spec.ts` some fifty seconds (its twenty in the four projects,
on one fleet, in 3.3 minutes).

| Test | What it holds |
|---|---|
| `aTapOnTheFreshnessLineOpensHealth` (health) | on a paired page the line is an anchor to `/health`; its click shows Health at that path in the window it was clicked in, with no document asked for |
| `healthDrawsTheSnapshotAsHeraServedIt` | against the `health` of the page's last sync (`watch`): the gateway's `env` reads `dev`; the router copy's commit its first seven characters, and its capabilities `R1 R2 R6 R8 Handover`, or `R1 R2 R6 R8 (answers only) Handover` under a copy without No, then chat (phase 2A's row 1); each source's state as served; the notifier's state as served; and this device, its id, 64 hex of its key, one of the two storage lines and the run's bundle |
| `pairingASecondBrowserRaisesTheAlarmHere` | Review Focus 5. With the worker's page live, a second browser is paired in the test's own profile: the line reads `data-alarms="1"` and `1 alarm` with no sync made for it, by the roster's event on the open stream; Health shows `New device paired: pw2-... (web), HH:MM`; a reload keeps it; Acknowledge takes the section away and the line back to 0, and hera is asked nothing for it but to note the touch; a reload and a sync do not bring it back |
| `aDevicePairedWhileThisPageWasHiddenAlarmsWhenItReturns` | the same pairing while the page is hidden: it hears nothing, and shown again its sync's roster raises the alarm |
| `aDoubleClickOnAcknowledgeLeavesTheNextAlarmStanding` | the desktop projects. Two browsers paired one after the other in the test's own profile, each a device of its own: the line reads `data-alarms="2"`, and Health draws both alarms. A double click on the upper alarm's Acknowledge, each press held 150 ms with 150 ms between: one alarm is acknowledged, the lower one stands in its place, the line reads 1, and 2 s on it stands still |
| `aSecondPressOnAnAlarmThatMovedUpAcknowledgesNothing` | the parity pass's Task 40, in the four projects, on a device of the test's own, whose clock is the test's. Its two answers to polls declared for `dev-prose` are each served under an id that it never signed, one id for each (`alter`): after a sync Health draws two alarms, `stranger:<id>` twice, and the line reads `data-alarms="2"`. Under the page's stopped clock the upper alarm's Acknowledge is pressed at its middle: one alarm stands, the lower, in the upper's place, and 150 ms of that clock later its Acknowledge stands at that point, disabled and `aria-busy`. A second press there, a click or a tap of its own and the first of its count, acknowledges nothing: 2 s on the lower alarm stands and the line reads 1; so too a millisecond short of the settle time's end. Once that time was let pass the button is enabled; no press is made, and the alarm stands |
| `reloadsComingMovesNoAcknowledge` | the parity pass's Task 17, in the four projects. A browser paired elsewhere raises the one alarm, and Health draws it with its Acknowledge and no Reload. The run's second bundle is served while the page is put away (`secondBundle`, `serveBundle`), so that the page's next sync and every frame of its stream name it: the line reads `data-update="ready"`, Health offers Reload, and Acknowledge stands where it stood. With the first bundle served again and the page loaded on it (`backToFirstBundle`), no Reload is offered and Acknowledge is there still. The alarm is left standing, a new device's, which the fixtures acknowledge before the next test's page |
| `aStrangersAnswerRaisesTheAlarmInHealth` | Review Focus 3. A device of the test's own answers a declared poll: a sync serves the record of that answer under the id the device signed, and nothing is raised. Then every audit record in the device's name that names an answer is served under another id (`alter`), and the same flow raises one alarm, `stranger:<that id>`, reading `An action was recorded in your <the device's name>'s name that it did not take.` (J67) |
| `aLinkThatDoesNotVerifyRaisesItsAlarmAndIsNotVerifiedPast` | one audit record is served with a hash of 64 `a`: `chain:<seq>`, `The audit chain broke at record <seq>.`; the sync that was served it asked `audit_after=<seq - 1>`, and so does the next |
| `anAcknowledgedBreakIsAdoptedAndListedAndTheNextIsItsOwn` | the parity pass's Task 47 (J50), in the four projects, on a device of the test's own. The staging of the test above, to its alarm `chain:<seq>`, and a second answer of the device's own, so that hera's audit holds a record after it; the alarm stands as it stood, and the last sync asked `audit_after=<seq - 1>`. Acknowledge, once it takes a press: the alarm stands no more, and the section `Acknowledged in the last 30 days` holds one row, `The audit chain broke at record <seq>.`, and no button. The next sync asks `audit_after=<seq>`: the record after the adopted one links from hera's true hash and not from the 64 `a` that was served, so one alarm stands, `chain:<seq + 1>`, and the line reads `data-alarms="1"`. Its Acknowledge, and a sync: no alarm, `data-alarms="0"`, `audit_after=<seq + 1>`, two rows listed, the later acknowledged first, and Health fits its window at every width with the list drawn (`fits`). One sync more asks from past `<seq>` and no alarm stands |
| `aRewoundAuditOffersANewPairingAndNoAcknowledge` | the parity pass's Task 46 (J51), in the four projects, on a device of the test's own that has verified hera's audit past its start. Every sync is then served an audit of no record whose head is 0 (`alter`): one alarm, `rewind:<n>`, `n` the `audit_after` of each sync since, reading `The audit ends before this device's checkpoint at record <n>. Pair this browser again.`, with no Acknowledge and one `Pair this browser`; the line reads `data-alarms="1"` and live. That control, once it takes a press, opens the pairing screen over the paired page: the paste field under its hint, no line that the browser is not paired, `Cancel`, and the page fits its window at every width (`fits`). Cancel shows Health again with the alarm standing. The control again, hera's audit served as it stands, and a pairing link pasted: `Replace this browser's pairing?`, Replace, the terminal's code the page's, and the page is the new device, live, with no alarm, whose engine's first sync asked `audit_after=0` |
| `theReviewReadsAsHeraServesIt` (review) | `Review router` on Health: the review, at Health's own path, with as many commits and files as `GET /v1/router` served and no line of a failed read; its way back shows Health |
| `eachDiffIsOneTextNode` | the sample `router` (`alter`), one diff of which spells `<img src=x onerror="document.title='x'">` and a Markdown link: the `pre` holds that string as one text node and no element, the title stays the app's own, and the guard holds nothing |
| `approveNamesTheHeadAndSendsItOnlyAfterTheAnswer` | the sample's head: the question reads `Approve 9e8d7c6?`; Cancel sends nothing; the confirmation sends `POST /v1/router/approve` once, `{"commit":"9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d"}`, which hera refuses 422 `unknown_commit`, and the review reads `Unknown commit.` and was read again |
| `aDoublePressOnApproveSendsOne` | the parity pass's Task 40, in the four projects, on a device of the test's own, whose clock is the test's, with the sample's head offered. Under the page's stopped clock Approve is pressed, and 150 ms of that clock later the question stands, `Approve 9e8d7c6?`, its act disabled and `aria-busy`: a press at the act's middle sends nothing, and the question stands; so too a millisecond short of the settle time's end. Once that time was let pass one press there sends `POST /v1/router/approve` once, for the head whole, which hera refuses 422 `unknown_commit`, once; the review reads `Unknown commit.`, the question is gone, and 2 s on no second approval was sent |
| `anAlteredReviewOffersNoApprove` | one file of the sample `diff_altered`: `Masked or invisible content in the diff: approve it at hera's terminal.` in Approve's place, and no Approve |
| `theHoldIsWhatTheNextAnswerCarries` (settings) | Settings' own controls on a device of the test's own, each change kept through a reload: `Hold 5 s`, and the next answer's body carries `"hold_ms":5000`; `Double the hold`, 10000; `Hold 0 s`, 0. The first two answers are undone inside their holds, and the third is recorded |
| `theDeviceListIsReadOnly` | as many rows as the sync's roster has devices, this device first, its line ending `this device`, with the 64 hex of its key as served; the list holds no control |
| `theFullSwipeSwitchIsKept` | `Off` chosen: after a reload the store's record reads `full_swipe` `off`, the select says so, and no line of a trip stands |
| `storageReadsOneOfTheTwoLines` | `settings-storage` is one of 5.4's two lines |
| `theQuickRepliesEditorKeepsHisList` | two replies added, the second moved up, the first edited, one removed, the store's `quick_replies` after each step; a reply of 41 characters reads `Not added: at most 40 characters, this one has 41.`, stays in its field and writes nothing; `1 of 12`; after a reload the rows and the record are the list he left |
| `aThemeChosenInOneTabIsTheOthersAtOnce` | two pages of one browser: Dark chosen in the first, the second's root reads `data-theme="dark"` within 2 s and was not loaded for it; System chosen, the attribute is gone from both |
| `theHomeAssistantPathIsShownAndNotOffered` | the path's state as the sync's `health.notifier` served it, no control in it, and no device named while hera names none; under a sync whose `notifier.device` is `Phone Safari` (`alter`), with the stream held, the path names it. The name that hera itself serves, with the notifier on for a phone, and `off` once that phone is revoked, are held by `e2e/zzzz-notifier.spec.ts` (`step1TheNotifierIsOnForThePhoneAndPostsNothingForWhatStood`, `row16RevokingThePhoneEndsThePath`) |
| `theInstallHintShowsInATab` | a test's page is a tab: `Install: Add to Home Screen, Add to Dock, or the browser's Install` |
| `theTimeLogIsAFileMadeInThePage` | a notice opened and left is a record of the log; `Export time log` downloads `agent-inbox-times.json`, an array that is the store's records, whose first has exactly the twelve keys, and no request is made between the press and the file |
| `theStripsStepsMoveNoControlOfSettings` | `chromium-desktop` and `webkit-phone`, on a device of the test's own with the hold at 5 s, doubled, and one quick reply. A notice of `dev-limited`'s is marked read by its item's menu, its body carrying `"hold_ms":10000`, and Settings is opened within the hold, the strip standing over it with `Marked read \u00B7 dev-limited` and Undo: the tops of `open-key-map` and of the quick reply's Remove are read. Undo: hera cancels the hold, the strip holds nothing, and neither top has moved by more than half a pixel. The one mark was undone, and the notice stands in the stream |
| `noLineMovesSettingsControls` | the parity pass's Task 17, in the two phone projects, on the worker's device, which changes no setting. Every control of Settings is read at rest. With the stream's opening held, the page's syncs are given a health that says the scanner silent and the notifications down: the freshness line, two segments longer, is drawn taller than its one line, and no control has moved; nor has one once the line is short again. Then a link that is no pairing link is opened in the paired page, and Settings after it: `Not a pairing link.` stands over the top of the pane's scroller, which is where it stood, and so is every control; and after the next load, with the line gone, they are there still. Settings is drawn three times |

What the tests found of the page, of hera and of the engines:

- **A live page hears of a terminal's pairing by the stream's next wake,
  15 s at the latest.** `agent-inbox pair` is a process of its own: it
  writes the `roster` event to hera's store, and no open stream is told.
  A stream sends what it missed when it next wakes, which is at its
  keepalive, every 15 s (C2.4; `keepalive_s` of
  `gateway/agent_inbox/context.py`). So the alarm of a device paired
  elsewhere reaches a page that is live between a moment and 15 s after the
  terminal's confirmation (seen once, in Chromium: not within 10 s of the
  second browser's own `live`; the test waits 25 s and holds that no sync
  was made meanwhile). A page that syncs reads the roster at once. A wake of the
  streams by the terminal's write would be the gateway's to add.
- **A press is a touch, which the page may report.** Acknowledge sends hera
  nothing, and neither does the export; the pointer that goes down on
  either is presence's touch (CC-16), reported at most every 10 s while
  the page is in front, as `POST /v1/presence`. The two tests that hold "nothing was
  asked" leave that one call out, and no other.
- **The stream's first frame is hera's own health.** Each opening of the
  stream sends a `health` frame, which takes the place of a sync's in the
  page. A test that changes the health of a sync (`alter` names no stream)
  holds the stream unanswered meanwhile, as the look suite does for the
  counts, and ends by loading the page again with nothing held.
- **Settings' tests that change a setting pair a device of their own.**
  The settings are a profile's, and the worker's one profile is every
  later spec's. The hold's three answers are one poll's: two undone inside
  their holds, which type nothing, and the third recorded.
- **The alarms that are no new device's are raised on a device of the
  test's own.** The fixtures acknowledge a new device's alarm before each
  test's page and leave every other kind standing (above, "The fixtures"):
  a stranger's or a chain's alarm on the worker's profile would stand in
  every later test's line.
- **A double click acknowledges one alarm, by two rules.** The first click
  acknowledges the upper alarm, and the list is drawn anew with the lower
  one in its place, its Acknowledge under the pointer that has not moved.
  That button is drawn waiting for the settle time after the list moved,
  and the record takes no click whose own count is past 1 (`AlarmAcks` of
  `src/core/health/controls.ts`). With the list's wait taken out of the
  record, planted and put back, the test stayed green in
  `chromium-desktop`, the click's count holding alone; with the count's
  test taken out as well it failed, both alarms acknowledged. So the case
  fails for the two together and for neither alone, and each is held alone
  by the unit cases. The alarm it leaves standing on the worker's profile
  is a new device's, which the next test's page acknowledges.
- **A second press of its own is the wait's alone to refuse** (the parity
  pass's Task 40; parked by W5 beside the double presses).
  `aSecondPressOnAnAlarmThatMovedUpAcknowledgesNothing` makes two presses
  at one point, each a click or a tap of its own and the first of its
  count, which the click's count lets through: the list's wait is what
  refuses the second. It acts under the page's stopped clock, so its page
  is a device of the test's own, whose context took the clock before its
  first page; and its two alarms are a stranger's, which that device raises
  for itself, where a new device's would need two more browsers paired
  beside it. With the list's wait taken out of the record (`drew` of
  `AlarmAcks` beginning none), planted and put back, it failed in
  `chromium-desktop`, the lower alarm's Acknowledge enabled 150 ms after
  the first press, and the double click's case passed in the same run.
- **Approve's question keeps its act waiting, as the History's does**
  (`ApproveAsked` of `src/core/health/reviewScreen.ts`, over the one record
  of `src/core/app/asked.ts`). `aDoublePressOnApproveSendsOne` is the
  History's double press on the review's question (above, "The History's
  run"), and failed with it in `chromium-desktop` under the same planted
  change, the act enabled 150 ms after the press that opened the question.
- **The strip has two steps over Settings, where a write types nothing.**
  An Undo that hera takes empties the strip at once, with no outcome in
  it, and so does the end of a mark's hold: an outcome's line is an
  answer's, `\u2713 Recorded`, and an answer types into a session. So the
  strip's test reads the two controls under the strip with its Undo and
  under the emptied one, and does not stage the outcome; the room's one
  height is held for every content of the strip by
  `theFootBandIsOneRoomOfOneHeightOnEveryScreen` of
  `test/policy/sheets.test.ts` (until J95
  `theFramesOwnDetailPaneKeepsTheStripsRoom`, of the room the strip then had
  at the pane's top).
  With the room's height set to `auto`, planted and put back, the test
  failed in both of its projects: `open-key-map` and the reply's Remove
  each stood 66 pixels higher once Undo had emptied the strip.
- **What the files type and leave, in a project.** Nine typed operations,
  each an answer to a poll declared for `dev-prose`, `> Keep` in its pane,
  awaited by `typedOnce`: eight of `health`, on five devices, two of the
  stranger's test, two of the second press's, one of the chain's, two of
  the adopted break's and one of the rewound audit's; and the hold's third
  answer. Eight devices paired and
  revoked with their profiles as W5 built the files, ten in a desktop
  project, the double click's two more, and one more where the strip's test
  runs; and since the parity pass's Task 40 two more in every project, the
  second press's and the double press's on Approve. One notice of
  `dev-limited`'s raised and ended, and a second in the strip's two
  projects, marked read and undone inside its hold. Two approvals that hera refused, on two devices, each of which
  its audit records as refused. They leave no declared question standing, no hold on
  `dev-limited`, the approved router copy and the served bundle as they
  were, and the worker's profile with its settings unchanged and no alarm
  but a new device's, which the next test's page acknowledges.

**The keys and the palette, across the screens** (`e2e/keys.spec.ts`; the
design's section 8, its key rows; S11; the addendum's section 7). Seventeen
tests against the fixture fleet: sixteen in the two desktop projects, by the
keyboard, and one in the two phone projects, which have none.
`AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/keys.spec.ts
--project=<name>` runs the file for one project, a desktop's sixteen tests
in four to seven minutes on a loaded hera and a phone's one in seconds. The
table lists W5's twelve, the two of the parity pass's Task 25 and the one of
its Task 39; the file
holds two more, of its Task 19 (`theEntryFollowsThePassAndAReloadShowsTheItemItCameTo`
and `theFleetsEntryReturnsToTheListFromADetailAndAPane`), which the spec's
own head describes.

| Test | What it holds | Projects |
|---|---|---|
| `gThenALetterGoesToEachList` | on the stream `G`, 2 s, then `F`: the stream stays and the history has no entry more, `G` waiting 1.5 s for its letter (`G_PREFIX_MS`). Then from the stream, an item's screen, the Fleet, Health and Settings, each reached anew: `G` then `R` shows the History, `G` then `F` the Fleet and `G` then `I` the stream, each at its own path | the desktops |
| `slashReachesTheSearchOfTheListInFront` | on the stream and on an item's screen `/` shows the History with the focus in `history-search`, into which the key wrote nothing; on the Fleet the focus goes to `fleet-search` and the Fleet stays; typed there, `/` is the field's character | the desktops |
| `aQuestionMarkShowsTheHelpTheMapGenerates` | `?`: the sheet titled `Keys`, whose groups are those of `keyHelp()`, which the spec imports from `src/core/app/keyMap.ts`, each with as many rows; under `Anywhere` a row `?` beside `Key map` and a row `G`, `I` beside `Inbox`, and under `Stream` a row `J` beside `Next item`. Under the sheet `J` moves no selection; Escape closes it, and `J` then goes on from the row that was selected | the desktops |
| `aKeyPressedWhileComposingIsNotRead` | a `keydown` of `J` made in the page with `isComposing` is left to the browser and moves no selection, and the same event without it selects the next row. Under a Reply that holds text, the send key and Escape made with `isComposing` are not read either: nothing is written to any item and the sheet stands with its text; Escape with no composition, made the same way, closes it | the desktops |
| `thePaletteFindsAnActionASessionAndAnItemById` | Cmd-K: the palette, the focus in its field, its first entry the one Return takes, and the down arrow moves that by one; on the stream's root it lists no `Back`, and nothing is taken until the fleet's sessions, which it asked for as it opened, have stood for the settle time (the parity pass's Task 25). `fleet` and Return: the Fleet. Ctrl-K, which opens it outside a field, the first eight characters of `dev-prose`'s id as hera's snapshot served it, and Return: that session's detail. Cmd-K, the id of `dev-menu`'s question and Return: its screen. What is held of the words typed is said below | the desktops |
| `commandKWorksInsideAFieldAndABareKeyDoesNot` | with the focus in `history-search`: `J` is the field's text and selects no row; Ctrl-K opens nothing, and the field keeps its focus and its text; Cmd-K opens the palette, the field's text as it was typed | the desktops |
| `aComposerKeepsItsKeysWithControl` | on a device of the test's own, in the composer of `dev-menu`'s chat, opened from its question's menu, with `jk` typed: Ctrl-A, Ctrl-N and Ctrl-K are each a `keydown` that no listener of the page kept from the browser (`defaultPrevented` false, read by a listener of the test's on the window a task later); the composer keeps the focus, no palette opens, and the chat and the history's entry stand as they stood. Cmd-K from the same field opens the palette, and that `keydown` was kept from the browser, which the same record reads | the desktops |
| `escapeIsTheBrowsersOnTheHistorysListAndGoesBackFromTheReview` | on a device of the test's own. On the History, the focus outside its search: Escape is a `keydown` that the page keeps from no one, and `location.pathname`, `history.length` and `history.state` are what they were, the History still in front. On the router review, pushed over Health: Escape goes back, the review is gone and Health stands at `/health` | the desktops |
| `zUndoesOnEveryScreen` | under a hold of 5 s a notice of `dev-limited`'s is marked read on the stream, by its row's own button, and leaves; `G` then `R`, and `Z` on the History: hera's hold `cancelled`; `G` then `I`: the notice is in the stream | the desktops |
| `commandOneToThreeActWhereThePageReceivesThem` | a `keydown` made in the page with `metaKey`, since a tab's browser keeps the real press: `2` shows the History, `1` the stream and `3` the Fleet, each kept from the browser | the desktops |
| `theFleetsChordOpensTheFleetFromAnotherRoot` | the parity pass's Task 39, the dashboard run's row 16. The chord is read from the key map's own help (`keyHelp()`): the one press with Command held that shows the Fleet on every screen, `3`. Made in the page with `metaKey` on the stream's root and on Settings', it is kept from the browser and shows the Fleet at `/fleet` in one new entry, and one Back is the root it was pressed on, at its own path and with its entry's state. With `showFleet` made to show nothing, planted in `src/ui/keys.ts` and put back, the test failed: the root stayed `stream` | the desktops |
| `aKeyHeldDownActsOnce` | `J` held through four repeats selects the first row and no other; pressed again, the second. The send key held through four repeats under a Reply that holds text, Cmd-Return in WebKit and Ctrl-Return in Chromium: one `POST /v1/items/{id}/reply`, no sheet again, and the Reply undone inside its hold | the desktops |
| `theKeySheetNamesThePanesKeysUnderPane` | the parity pass's Task 25. `?` over a pane pushed over `dev-menu`'s item by P, and over `dev-prose`'s pane pushed over the Fleet's list from its detail: the sheet's groups are those of `keyHelp()`, `anywhere`, `stream`, `item`, `chat`, `fleet` and `pane`, each with as many rows, and under `Pane` stand J, the down arrow, K, the up arrow, Return, O, C, P and I, each beside its action; `C` beside `Chat` still stands under `Fleet`. Escape closes the sheet and the pane stands. The palette opened beside the first pane lists `Back`, and a click on it, once the fleet's sessions have stood for the settle time, goes back to the item; Escape, the sheet closed, goes back from the second pane to the detail | the desktops |
| `thePaletteTakesNothingThatJustArrived` | the parity pass's Task 25 and its Review Focus 1, on a device of the test's own whose clock is the test's. The palette's read of the fleet, the page's first, is held on its way to hera (`holdBack`); the first eight characters of a session's id that no listed entry holds are typed, and nothing is found. The clock stopped, the read is let go: the session is listed and highlighted. Return at once and a click on the entry take nothing, the palette standing with the entry in front as it was, and so does Return 299 ms on; 300 ms on (`SETTLE_MS`) Return takes it, and the session's detail stands. With `if (!highlight.takes(now())) return;` taken out of `Palette.tsx` and put back, it failed in `chromium-desktop`: the first Return took the session | the desktops |
| `theTwoSheetsOpenFromSettings` | `open-key-map` at Settings' foot shows `key-map`, which the sheet's close button closes; `open-palette` shows `palette`, and a tap on its entry `Inbox`, made once the fleet's sessions have stood for the settle time (the parity pass's Task 25), closes it and shows the stream | the phones |

What the tests found of the page and of the engines:

- **A field's keys with Control, and Escape, as the fix wave ruled them
  (X15).** John edits with Ctrl-A, E, K, D, F, B, N and P in every field,
  and the one browser case had pressed Ctrl-K with the caret at the end of
  its text, where the value says nothing of who took the key. The
  composer's case reads the event itself. With a field's presses that hold
  Control handed to the command keys, planted in `keyAction` of
  `src/core/app/keyMap.ts` and put back, it failed in `chromium-desktop`:
  the `keydown` of Ctrl-K read `prevented: true`. With the review's taker
  leaving Escape untaken, planted in `reviewTaker` of `src/ui/keys.ts` and
  put back, the other case failed there, the review still in front. No
  such edit was tried for Escape on the History's list, which the client
  no longer takes at all: the rule is held by
  `escapeClearsAndLeavesTheSearchFieldWhenItHasTheFocusAndElseIsNotTheHistorys`
  of `test/core/history/screen.test.ts`. The composer's case opens
  `dev-menu`'s chat, which types nothing, as the chat's own specs do.
- **The words typed into the palette, and the identifiers a screen keeps.**
  The plan held that after each choice no word typed is in
  `location.href`, `document.title` or `history.state`. That cannot be
  held as it is written: the Fleet's own path spells `fleet`, a session's
  detail keeps its session's id in its entry's state and an item's screen
  its item's id, the identifiers of C0.5 that a state may hold (P9). So
  the test holds two things. While a word stands in the palette's field,
  before Return, none of the three holds it, whatever its case. And after
  each choice the path is the chosen screen's own, with no query and no
  fragment; the title is the app's own, `Inbox` with its count or
  `Positron item`; and the entry's state is exactly the screen's:
  `{"v":1}` for the Fleet, the session's id with the client's word
  `session` for a detail, and the item's id for an item.
- **The heading takes the focus it is owed a frame after the click.** From
  700, a click on an entry of the navigation owes the focus to the root's
  heading, and the root gives it in an effect once the screen is drawn:
  Preact runs an effect after the next frame, or 35 ms on where no frame
  comes. A field that took the focus inside that time loses it to the
  heading. Seen in WebKit: the test's `J`, typed at once after the History
  was shown, was the field's text, and the Ctrl-K after it, made with the
  focus on the heading by then, opened the palette, as it does outside a
  field. No hand is that fast, and nothing was changed for it: the spec
  gives a screen a hand's time (`HAND_MS`) before it gives a field the
  focus, as it does before every key.
- **Every test that shows the History pairs a device of its own.** hera
  gives a device ten pages of the history at once (above, "The History's
  run"), a showing reads up to five while the day is long, and each test's
  page is a new one, which reads them again: the five such tests of this
  file, one after another on the worker's one device, would spend one
  another's in a whole run, though a run of the file alone, where a
  showing is one page, would not show it. The tests that show no History
  use the worker's page.
- **The pre-flight ruling on the two guards.** Under a sheet the key map
  lets Escape and the send key through, and no repeat acts. So the
  composing test and the held one each include the send key: made as a
  key of a text being composed it sends nothing, and held down it sends
  once.
- **What the file types and leaves, in a project.** One typed operation,
  in a desktop project: the Reply to `dev-menu`'s menu that the held send
  key sends, on the worker's device, undone inside its hold, so that no
  pane is typed. Five devices paired and revoked with their profiles. One
  notice of `dev-limited`'s raised, marked read, undone and ended. It
  leaves `dev-menu`'s menu and `dev-permission`'s dialog open, as it asked
  for them, no hold on `dev-limited`, no declared question standing, the
  served bundle as it was, and the worker's profile under the hold of 5 s
  that the held key's test sets, as every spec that undoes there does. A
  phone project types nothing and pairs nothing.

**The installed app, the worker's rules and the app with no network**
(`e2e/install.spec.ts`, `e2e/worker.spec.ts`, `e2e/offline.spec.ts`; the
design's 9.1, 9.2, 7.4 and 7.5; Review Focus 1). Eight tests against the
fixture fleet, each on a page that its service worker controls: seven in the
four projects, and one in the two Chromium projects. Every test of the
worker and of the app offline runs in WebKit as in Chromium: WebKit
registers the worker (below, "Spikes", S4), so nothing of them is left to
the Chromium projects. `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e --
e2e/install.spec.ts e2e/worker.spec.ts e2e/offline.spec.ts --project=<name>`
runs the three files for one project, in about a minute.
`nothingIsWrittenOutsideTheOneDatabase` of `e2e/policy.spec.ts` holds the
worker's cache to the same paths as the first test of `e2e/worker.spec.ts`,
since the harness's task changed it (row N14 of the phase's plan).

| Test | What it holds | Projects |
|---|---|---|
| `chromiumFindsNothingAgainstInstalling` (install) | the whole Chromium's own reading of installability (the DevTools' `Page.getInstallabilityErrors`): of `/build.json`, which links no manifest, it says `no-manifest`; of the client's page at `/stream`, in a browser that was never paired, under its worker, it holds nothing. Nothing is thrown in that page and nothing it asks for is refused, the tab's icon among it, which the index links (the parity pass's Task 29); the one request refused is the browser's own for `/favicon.ico` of the bare page `/build.json`, which links no icon | the Chromium projects |
| `theWorkersCacheIsTheBuildsFilesAndTheIndex` (worker) | the origin has one cache, `inbox-<bundle>`, whose paths are the files of the served `build.json` and `/index.html`, and nothing else: the list holds the manifest, the four icons, a script and a sheet, and no path under `/v1`, neither `/sw.js` nor `/build.json` | all four |
| `anApiCallIsNeverServedFromTheCache` | Review Focus 1. On a device of the test's own, from a reload on: the sync and the stream, the History's page and a search (`GET /v1/history?q=zebra&limit=200`), the review's read, the Fleet's, Settings' `GET /v1/push` where the browser has web push, and the answer to a declared poll, each answered by hera, the reads 200 every time and the answer 202 (`watch`); the search's own answer is the network's by the engine's word; no answer under `/v1/` came from a worker (`apiFromWorker`); and the cache is path for path what it was before, with none under `/v1` | all four |
| `theBuildsFilesComeFromTheWorker` | after a reload, with each file then asked for by the page itself: the load's own answer is the worker's; no answer for a file of the build came from the network, and the page's own request for each was answered by the worker; in Chromium so was every request of the load. `/sw.js` and `/build.json`, asked for by the page, were answered by the network and by no worker | all four |
| `nothingOfTheKeyOrTheDatabaseIsInTheCache` | every cached response is read as text: none holds the device's id, its key's public point as the store keeps it, its fingerprint as Health shows it, or the id of an item that the stream draws or the cache store keeps. The same search finds the bundle's id in `/index.html`, and nowhere else | all four |
| `theShellLoadsOfflineAndTheStreamDrawsFromTheDatabase` (offline) | a page put away and then opened with no network at all: the page is the run's bundle, `data-phase="paired"`, the line begins `Offline \u00B7 last synced`, the rows are the rows it had once the page, loaded anew, had opened its list sorted (J91; his Refresh did that until J147), id for id and in their order, and no end-of-stream line shows. Option 1 of `dev-menu`'s menu, tapped then: the bar reads `Offline: sends within 10 min of reconnecting`, the strip `Queued: sends when hera answers`, the outbox keeps the answer, the row is marked `queued`, and nothing was sent. The network back: the page is live, hera answers the one `POST` 202, the pane takes the option, and the outbox is empty | all four |
| `whatEachScreenShowsOffline` | with no network, after a reload: the History, no row and `Nothing to show while hera is unreachable`; Health, `Offline \u00B7 last synced` whole, `as of` the time of the snapshot that the cache store keeps, that snapshot's sections, and this device with its id, its key, its storage line and the bundle; the review, a line that begins `Offline` and no commit; Settings, each of its parts, the device's own row and its storage line, and web push with its switch disabled under a line that begins `Offline` where the browser has web push, and no block elsewhere; the Fleet, `Nothing to show while hera is unreachable`; `/item/<tag>` of an item of the cache, loaded with no network, that item; and `/item/0000000000000000`, the stream at `/stream` with `Offline: that item opens when hera answers.` | all four |
| `theNewScreensGoUnderTheCoverAndASearchsWordsGoWithIt` | with `zebra` in the History's search and hera asked for it once: the page hidden, the cover stands over the History; shown again, the field is empty, no search stands, the History has asked for its page again and for no search, and nothing the page keeps (`dump`) holds the word. The cover stands over Health, over the review and over Settings in the same way. Under each cover the page draws no row of the History and no commit and no file of the review; and the review, drawn before with as many commits and files as `GET /v1/router` served, is read from hera once more, and no more than once, when the page is shown again. Under the History's cover the case first waits until its device has the pages of hera's history that the second showing reads (`historyPaced`; "The gateway's limit by address"), which on a new fleet is no wait, and holds that the History read nothing while the page was hidden | all four |

What the tests found of the engines, of the page and of hera:

- **What the cover takes, as it was seen** (the fix wave's X19). The
  cover's test notes with its result what the page drew of hera's before
  each hide. In `chromium-desktop` and in `webkit-phone`, each run alone:
  nine files of the review and no commit, as hera served them, and under
  the cover none; no row of the History, whose search for `zebra` had found none, so that
  there the count under the cover had nothing to find; and one more
  `GET /v1/router` once the review was shown again. That the History's rows
  go at a hide is held with rows in
  `hiddenAndShownAgainOfflineItSaysNothingToShow` of `e2e/history.spec.ts`.
  A second showing of the History with rows, to hide them here, would cost
  a device's history reads on a long day and was not added.
- **The verdict on installing is the whole browser's, which the fixtures'
  Chromium is not.** Playwright runs `headless: true` in its headless shell,
  whose DevTools answer `Page.getInstallabilityErrors` with an empty list
  for any page, `/build.json` among them: the check lives in the browser's
  own layer, which the shell lacks. An empty list there would have held
  nothing. nixpkgs' browsers hold the whole Chromium beside the shell
  (`chromium-<revision>` beside `chromium_headless_shell-<revision>`), and
  Playwright launches it by the channel `chromium`, headless still: seen on
  hera with Playwright 1.64.1, Chromium 156.0.8078.4, the process registers
  as `BackgroundOnly` (`lsappinfo`), with no window and no icon in the Dock.
  The install test launches a context of its own with it, on a profile
  under the run's state directory, which it removes; no other test does. No
  error of the reading named the browser's mode, so none is left out.
- **A whole browser asks for `/favicon.ico` of a page that links no icon,
  and hera answers 401.** As W5 left it the index linked the manifest and
  the touch icon and no icon of the tab, so a tab of Chromium asked for
  `/favicon.ico` at each load, the gateway answered it 401, as it answers
  every path it does not serve, and the browser wrote its line for a 401 to
  the console. Neither the headless shell nor Playwright's WebKit asks for
  it, so no other spec met it, and it broke nothing. The parity pass's Task
  29 ended it in the index, by the coordinator's word: the index names the
  tab's icon, `/icons/icon-192.png`, a file the gateway already serves
  unsigned, and the gateway is as it was. Playwright reports no request for
  a tab's icon, so the install test reads every request from the DevTools'
  own `Network.requestWillBeSent` and `Network.responseReceived`, each
  answer that refuses with the document it was asked for: no request of
  the client's page is refused, and the one that is, with the browser's
  line for it, is for `/favicon.ico` of the bare page that the test opens
  first, `/build.json`, which is JSON and links nothing.
- **Playwright reports the requests of a controlled page in both engines.**
  WebKit hands them to no route (above, "No service worker over a test's
  page"), but the context's `request` and `response` events come for each,
  with `fromServiceWorker` as the engine has it: `watch` and
  `apiFromWorker` read a page under its worker in WebKit as in Chromium.
- **WebKit gives a load its script and its sheet from its own memory.**
  On a reload under the worker, WebKit answers `/assets/*.js` and
  `/assets/*.css` from its memory of the load before: Playwright reports an
  answer with `fromServiceWorker` false, no server's address and no
  request sent. Chromium asks its worker each time. So the test of the
  build's files holds what is the rule's in both: no such answer names a
  server (`serverAddr()` is null for the worker's and for the engine's own,
  and the gateway's address for the network's), and the page's own `fetch`
  of each file is the worker's.
- **A page is put away before its network goes.** `context.setOffline`
  ends no stream that is open (above, "The History's run"), so a row could
  still come between the reading of the rows and the load with no network.
  The offline test tells the page that it is hidden first, which ends its
  stream, reads the rows then, and only then takes the network: what the
  load draws is held to those rows exactly.
- **Offline, Health is the last sync's.** The `health` frames of the stream
  are never stored (C2.4), so a page loaded with no network shows the
  snapshot of its last sync: the test holds `as of` to the `at` of the
  record `health` of the store `cache`, read in the page's own zone.
- **Web push in a headless Chromium, offline.** Its permission reads
  `denied`, and with hera heard Settings says that web push is blocked
  (above, "Web push with no push service"). With hera not heard the page
  cannot learn hera's side: the block reads the connection's line, under a
  switch that is disabled (`data-view="unknown"`). A WebKit profile of the
  fixtures has no `PushManager` and draws no block, online or off.
- **Each test of the worker was seen to fail against a worker that breaks
  its rule**, in `chromium-desktop`, with the change planted in the sources
  and taken out again: a worker that answers `GET /v1/fleet` itself failed
  `anApiCallIsNeverServedFromTheCache` (in `webkit-desktop` too), one that
  leaves `/assets/*` to the network `theBuildsFilesComeFromTheWorker` (in
  both), and one that keeps the last sync "for speed" failed the cache's
  test by the path `/v1/sync` and the key's test by the device's id and the
  fingerprint found in it. A worker with no cached index to fall back on
  failed the two offline loads, and a History that kept its typed words
  through a purge the cover's test.
- **What the files type and leave, in a project.** Two typed operations,
  on two devices of their own: `> Keep` in `dev-prose`'s pane, the answer
  to the poll that the worker's test declares, awaited by `typedOnce`; and
  option 1 of `dev-menu`'s menu, given offline and sent once, which the
  pane takes (`paneHolds`). Four devices paired and revoked with their
  profiles, one in the worker's file and three in the offline one; the
  install test pairs none. They leave `dev-menu` at its prompt with no
  card, no declared question standing, the served bundle and `web/dist` as
  they were, and the worker's profile with its worker, its cache and its
  settings as they found them.

**Updates with two bundles** (`e2e/update.spec.ts`; the design's 9.3 and
7.8, and section 11's two pages for updates; Review Focus 1 and 2). Seven
tests against the fixture fleet, five in the four projects, one in the two
desktop projects and one in `chromium-desktop` alone, each on a device of
its own whose page its service
worker controls, with the second bundle of `e2e/support/bundle.ts` served in
the first's place and the first served again at each test's end, and once
more after each test by the file's `afterEach`, whatever became of that end
(above, "A second bundle, served and taken back").
`AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/update.spec.ts
--project=<name>` runs the file for one project, in about three minutes on
a desktop project and two on a phone project. `e2e/worker.spec.ts` is the
next file of a project's order, and its first test holds the served bundle
and the worker's cache to the run's own: run after this file, it is the
proof that the first bundle is served again.

| Test | What it holds | Projects |
|---|---|---|
| `updateReadyShowsAndReloadTakesTheNewBundle` | with Settings in front, the second bundle served and the page's next sync: the freshness line has `data-update="ready"` and reads `Update ready`, Settings offers `Reload` (`settings-reload`), the second bundle's worker waits with its cache beside the first's, each whole, and the page was not loaded again. Health offers the same (`health-reload`); pressed, the button is drawn waiting from the tap, the worker that waited becomes the active one, and only then is the page loaded: the second bundle's, live, `data-update="current"`, no Reload offered, a worker in control and none waiting, and the one cache `inbox-<second>` | all four |
| `aHiddenTabOnTheStreamsRootReloadsByItself` | on `/stream` with no sheet, no Undo on the strip and an empty outbox, put away and left hidden, with no click and no showing: within the 20 s of its own look at hera's build list the page is the second bundle's, loaded again at `/stream`, on the second bundle's worker and cache alone, the list, scrolled down by up to 60 px in a window made low enough for it to scroll, standing as far down again, and the record `reloaded` of the store `marks`, which it did not keep before, names the second bundle | all four |
| `aTabHeLooksAtReloadsForNothingByItselfAndUpdateReadyIsOnePress` | John's ruling of 2026-12-03. The same tab, shown and live, the second bundle served under it: it hears by its stream, its worker comes to wait, and it is not loaded again and writes no record; `freshness-update`, the button `Update ready`, has come at the end of the line, after the line's own end, within its height, inside the window and the one control at its own middle; the box of the list's pane, of its bar, its line, its scroller, the foot band and each row is where it was before the button came; one press of it, drawn waiting from the press, loads the second bundle's page at `/stream`, and the record is still unwritten | all four |
| `aTabShownAgainReloadsBeforeHeCanHaveAPointerOnIt` | the tab put away, the second bundle served, and the tab shown again with no pointer on it and no input: it looks at hera's build list at once and is the second bundle's page, at `/stream`, its record written | all four |
| `aTabShownAgainUnderHisPointerStaysAndReloadsOnceItIsPutAway` | the same showing with a pointer's move in the same turn: the page is live, reads `Update ready`, offers the button in its place and, two seconds on, was not loaded again and has no record; put away again it is the second bundle's page at once | all four |
| `aPageLoadedFromTheWorkersKeptIndexOfAnEarlierBuildLoadsItselfAnewOnce` | a cold start that hera did not answer: the second bundle served, and the worker's own request for `/stream` failed once at a route of the test's, so that the page opened anew is the first bundle's, from the worker's cache. Loaded in front with no pointer on it, it looks at hera's build list at its start and loads itself anew: two loads in all, both asked for by the worker, the page the second bundle's at `/stream`, its record written | chromium-desktop |
| `aPageThatIsLeavingAsksNothingOfHerasBuildListAndGivesUpTheLookItBegan` (`e2e/leave.spec.ts`, which allows no worker) | the served build's report of 2026-12-03 (`Fetch API cannot load .../build.json due to access control checks` at every reload, in WebKit): the worker's page at the stream is told `pagehide` and that it is hidden, three times in that order and three in the other, in the turn in which it is loaded again, every request for `/build.json` held at a route: no request for it is made between the telling and the load, and no error names it. The reports of presence that the staging cuts are taken out of the guard, being the staging's own | all four |
| `aTabOnAnItemsPageReloadsByItselfAndShowsThatItem` | every route since the ruling: `dev-menu`'s question open on its own page, the tab put away, the second bundle served, and the tab shown again with no pointer on it: the second bundle's page, at the item's own address, with that item on its screen | all four |
| `aFieldThatHoldsTextKeepsATabFromReloadingByItself` | Settings with half a quick reply typed into `reply-new`, which no store holds: the same putting away and showing leaves the page the page it was, reading `Update ready`, the field holding its text; the field emptied and the page put away, it is the second bundle's page, on Settings | all four |
| `aNewBundleIsWhatTheNextNavigationLoads` | Review Focus 1. With the page put away, so that it hears nothing, and the second bundle served: the first bundle's worker is the active one, its cache stands whole and the index it keeps is the first bundle's, read before the navigation; `goto("/history")` is that worker's to answer, and the page is the second bundle's at once. The second bundle's worker then installs and takes over as it comes to wait, with no load of the page and no sync made for it (the parity pass's Task 29): the one cache is the second's | all four |
| `theOtherTabKeepsItsDraftAndReadsUpdateReady` | section 11's two pages; Review Focus 2. Two pages of one profile: the first on Settings, the second with the Reply's sheet of `dev-menu`'s question open and `keep this draft` in it. The second bundle served, the first hears by its sync and the second by its stream alone, and neither is loaded again as the worker comes to wait. Reload in the first, drawn waiting from the tap: the first is the second bundle's. The second was not loaded again though its controller changed: its sheet is open with the draft, its line reads `Update ready`, and it is the first bundle's page. Then its own: the sheet cancelled, Settings, Reload; it is the second bundle's page, and the same item's Reply opens on `keep this draft` | all four |
| `anAnswerWithinItsHoldKeepsTheTabFromReloading` | on `/stream` under a hold of 5 s: the digit 1 on the selected row of a poll declared for `dev-prose` answers A, and the strip reads `Answered A \u00B7 dev-prose` with Undo. The second bundle is served and heard inside the hold: its worker comes to wait while the strip still offers Undo, and the page is not loaded again. hera records the answer and the pane takes `> Keep`; the page is the page it was, the first bundle's, and reads `Update ready` | all four |
| `reloadAfterTheTakeoversCapStillLoads` | the parity pass's Task 40 (W5's parked `the takeover past its wait, staged in Chromium`). With Health in front, the second bundle served, `Update ready` read and the second bundle's worker waiting, the page asks for `/assets/kept-busy.js`, a file of a build that no cache holds: the first bundle's worker answers it from the network, and the worker's own request stands at a route of the test's, held open. Reload: the button is drawn waiting from the tap; the worker that waits tells no `activated`; the page's own frame is asked for again no sooner than 5 s after the tap (`TAKEOVER_MS`), and the page stands on the second bundle within 30 s of it, live, `data-update="current"`, with no Reload offered; and the takeover has still not come, the second bundle's worker waiting behind the first's with the two caches standing, each whole. The request is let go before the page is brought back to the first bundle | chromium-desktop |
| `reloadAsksBeforeItDropsAPositronDraft` | in `dev-positron`'s chat, opened from a declared question's menu, under a doubled hold of 10 s, with the update ready: a message is sent, and while hera holds it half of another is written. Reload in Health then shows `reload-ask` with `Reload and lose the Positron draft?` and `Reload`; Cancel closes it, the page is not loaded again and is the first bundle's, and the chat's composer, gone back to, holds the half-written text; Reload again asks again, and its confirmation loads the second bundle's page. The pane takes the message once its hold is over | desktop |

What the tests found of hera, of the engines and of the page:

- **A page that is live hears of the other bundle by itself.** hera's
  `health` names the bundle it serves, and a stream sends a `health` frame
  whenever that changes, at its next wake, 15 s at the latest (C2.4). So a
  test that served the second bundle and then asked its page to sync would
  now and then find that the page had heard already, and was on its way to
  a load of its own. The bundle is therefore replaced while the page is put
  away, hidden with its stream ended, as a phone lies in a pocket while the
  build session rebuilds, and the page hears at the sync it makes when it is
  shown (`servedWhileAway`). The second tab is the one page left open and
  shown, with a sheet over it, and reads `Update ready` by its stream alone,
  within 30 s.
- **The client's own Reload does not hang, in either engine, because it
  waits for the takeover** (the note that the harness left, above, "A second
  bundle, served and taken back"). What was seen in Chromium, by the
  DevTools' own worker events, with Playwright 1.64.1's headless shell: at
  the worker's `skipWaiting` the old worker is stopped at once and made
  redundant, the new one is `activating`, and it is `activated` one second
  later, the engine's own wait before its `activate` event. The port
  resolves at `activated` (`activateWaiting` of `src/ports.ts`), so the
  page's `location.reload()` came a second after the tap, was answered by
  the new worker, and the page stood on the second bundle within two
  seconds: after the page had been left alone for 45 s as well, and with a
  presence report of the tap's own on its way at the same moment. A load
  made by hand in the same task as the message, with nothing awaited
  (`postMessage` and then `location.reload()` in one `evaluate`), was handed
  to the old worker and never ended: the page had no document for the 300 s
  it was watched. The same load made 300 ms after the message waited for
  the activation and ended in a second. So the hazard is a load in the very
  instant the takeover is told, which the client never makes;
  `updateReadyShowsAndReloadTakesTheNewBundle` holds the order in both
  engines, the worker that waited `activated` before the page's own frame is
  asked for again. With the port's wait taken out, planted in the sources
  and removed again, that assertion failed in `chromium-desktop`: the page
  was loaded before the worker had taken over (and that load happened to
  end). A takeover that outlasts the port's 5 s is still followed by the
  load where the Reload was John's own, and by none where it was the tab's:
  that tab stays `Update ready` until the controller changes or he presses
  Reload (the fix wave's X7). No test staged either as W5 left it: it needs
  the old worker kept busy for 5 s, and nothing the fixture fleet serves is
  that slow (parked for W7 as `the takeover past its wait, staged in
  Chromium`). John's own is staged since the parity pass's Task 40 (the
  next paragraph); the tab's own is held in core alone, by
  `aTabWhoseWorkerStillWaitsAfterTheTakeoversWaitDoesNotReloadAndWritesNoRecord`
  of `test/core/app/update.test.ts`.
- **A Reload past the takeover's cap loads the page, and the load ends**
  (the parity pass's Task 40; `reloadAfterTheTakeoversCapStillLoads`, in
  `chromium-desktop`). The old worker is kept busy by a request that it
  answers from the network. A page's `GET` of a build file's name that the
  worker's cache lacks is the worker's to answer (`cached` of
  `src/sw/rules.ts`); the worker asks the network for it; and in Chromium
  Playwright hands that request, the worker's own (`request.serviceWorker()`
  names it), to a route of the context, where the test holds it open. WebKit
  hands a route nothing of a controlled page's, so the case is Chromium's.
  A worker told to take over while the active one still has that event to
  answer does not take over, and tells no change of its state at all. Seen
  on 2026-11-27, with Playwright 1.64.1's headless shell, three times, at
  loads of 4 to 8, each as the page told it after the tap: the button busy
  0.1 to 0.2 s after it; the button's wait over and the page's own frame
  asked for again 5.2 to 5.4 s after it (`busy none +5196 | loaded +5205`,
  `+5319 | +5327`, `+5350 | +5357`, in ms); and the page standing on the
  second bundle 0.8 s later (`stood +6109`, `+6166`). That load was
  answered by the first bundle's worker, still the active one, with the
  network's index, as it answers any navigation (9.2): once it had ended
  the page was controlled, the second bundle's worker still waited, and
  both caches stood, which the test holds. So the load that W5 left as not
  known ends where the active worker stays busy. Read once more, by a
  scratch line of the test's that was taken out again: with the held
  request let go after that and nothing else done, 8 s later no worker
  waited and the one cache was the second bundle's, the page of the second
  bundle having asked the waiting worker to take over by its own bundle's
  name as it does since Task 29. The test does not wait for that: it lets
  the request go and brings the page back to the first bundle
  (`backToFirstBundle`). Three scratch forms of the test, each run once and
  taken out again, let the request go at other moments, and each load ended
  too: as the page's own frame was asked for again (`loaded +5357`, `stood
  +6090`, and no worker waiting after it); and 4.80 and 4.95 s after the
  tap, a moment before the cap, where the worker that waited told
  `activating` at once and the page's own frame was asked for again only
  1.7 s after the button's wait was over (`busy none +5426`, `loaded
  +7167`, `stood +8179`; and `+5387`, `+7114`, `+8126`), that load having
  waited for the activation, as the one made 300 ms after the message did
  (above). In those two the worker that waited also told `redundant` before
  the load, 0.1 s after `activated` in the one and with no `activated` told
  in the other, which was not followed up: the page that was loaded was the
  second bundle's, with a worker in control and none waiting. No form met
  the load that was seen never to end (above, "A second bundle, served and
  taken back"), which was made in the very instant a takeover was told.
  With `#go` of `src/core/app/update.ts` made to load
  nothing while a worker still waits, which is the tab's own rule, planted
  and put back, the test failed: the page stood on the first bundle for the
  30 s it was watched. The cap is the spec's own copy of the number,
  `TAKEOVER_MS = 5_000`, `src/ports.ts` exporting none of its constants.
- **A worker of the page's own bundle is taken over as it comes to wait.**
  After the navigation of `aNewBundleIsWhatTheNextNavigationLoads` the page
  is the second bundle's under the first bundle's worker, and the second's
  installs a moment after the page's first sync and its stream's first
  `health` frame, both of which found none waiting. As first built, and
  again after the residual round's E1, it then waited until the page next
  heard hera name its bundle, the next sync or the next change of hera's
  health, and until then a load with no network was answered from the first
  bundle's cache, with the first bundle's shell. Since the parity pass's
  Task 29 the page, which has heard hera name its own bundle, asks a worker
  that comes to wait to take over by that bundle's name, and this worker is
  of it: it takes over at its coming, with no load, and the test makes no
  sync for it. In WebKit that takeover comes before a test has read
  anything of the page that was loaded, the first bundle's cache gone with
  it (seen in `webkit-desktop` under the fix wave's X7), so the test reads
  the first worker's cache, and the index in it, before the navigation, and
  after it holds that the worker answered and the page is the second
  bundle's (Review Focus 1: the navigation is answered with the network's
  index though the worker's own cache keeps the first bundle's).
- **A takeover names its bundle** (the parity pass's Task 29, which built
  what the residual round parked as `the takeover names its bundle`). The
  fix wave's X7 had a page whose last-heard bundle was its own tell a worker
  that came to wait to take over at once, taking it for a worker of its own
  bundle. The watch cannot tell whose bundle a waiting worker is of, and
  every page has heard its own bundle after its first sync. The wave's last
  slice met it in `theOtherTabKeepsItsDraftAndReadsUpdateReady`, which
  failed at `a worker waits behind the active one` in both desktop
  projects: the first tab hears of the second bundle by its sync and has
  the registration look; the second tab has heard nothing yet, its stream
  waking 15 s later at the latest, and the registration is the browser's,
  so the worker's coming to wait is told to both. The second tab posted
  `skipWaiting` (seen in `chromium-desktop` with the message recorded in
  each tab: the second tab's one post 198 ms after the bundle was served,
  its own line still reading `current`, and none of the first tab's), and
  the second bundle's worker took over both tabs with no test of what
  either had to lose; no tab was loaded again by it, but a tab that heard
  of the bundle afterwards found no worker waiting and no moment left, and
  read `Update ready` where one with nothing to lose would have reloaded by
  itself. The residual round withdrew that takeover (its E1), which left a
  worker of the page's own bundle waiting until hera was heard again. What
  holds now closes both: the page's message names the bundle it means
  (`{"t":"skipWaiting","bundle":...}`, `activateWaiting(bundle)` of
  `src/ports.ts`), and the worker takes over only where that bundle is the
  one it was built with (`onMessage` of `src/sw/handlers.ts`). The page asks
  only by the name of a bundle it has heard hera name, the one heard last:
  its own when hera names it and when a worker comes to wait while it is
  the one heard last, the other bundle's in a tab's own test and at John's
  Reload. So the second tab of that test still posts at the worker's coming,
  by its own bundle's name, and the second bundle's worker takes nothing of
  it and waits; the two tabs' test passes unchanged. In
  `test/core/app/update.test.ts` the cases
  `aWaitingWorkerOfThePagesOwnBundleIsTakenOverAtOnce`,
  `aNewerBundlesWorkerIsNeverTakenOverWithoutItsTest` and those of `two tabs
  over one registration` hold the page's side, in `test/sw/handlers.test.ts`
  `aMessageThatNamesAnotherBundleTakesNothingOver` and
  `aMessageWithNoBundleTakesNothingOver` the worker's, and in
  `test/ports.test.ts` `theTakeoversMessageNamesTheBundleThePageAskedFor` the
  message. What it costs: a worker asked by another bundle's name says
  nothing back, so the port's wait for it runs its 5 s; a tab's own test
  that named a bundle the waiting worker is not of ends there with nothing
  loaded, and John's Reload in that state loads after those 5 s. **A page
  of a bundle built before this one posts no bundle, and takes no worker
  of this build or a later one over**: at the update that brings this
  build, a window still running the earlier one reads `Update ready` and
  does not reload by itself, its own test ending at the worker that still
  waits; John's Reload there loads the new bundle's page after the port's
  5 s, through the old worker and from the network, and that page, hearing
  its own bundle, takes its worker over. A window closed and opened again
  does the same without the wait. The runbook's "After each later update"
  is to say so (the parity pass's Task 45).
- **A Positron chat's draft is held off its screen only while a message of
  that chat is in its hold.** The plan's test reads: text in
  `dev-positron`'s composer, then Reload. Reload stands in Health and in
  Settings, which take the detail pane that the chat stands in, at every
  width; and a chat's model, a Positron chat's draft with it, goes when its
  screen does (`closeChat` of `src/core/app/session.ts`), unless a message
  that the model sent is still in its hold. So as the app is built, a tab
  that shows Reload holds a Positron chat's draft only inside that hold,
  and the test stages exactly that: the hold doubled to 10 s through
  Settings' own control, a message sent, the draft written, and both
  Reloads pressed before the hold is over. Whether
  a draft that John leaves on a chat's screen should survive his way to
  Reload is the parity pass's question, with J47 (the words of a Positron
  chat kept in memory once its screen has closed). The pass's Task 20
  answered it in part: a Positron chat's draft is now also held off its
  screen while a pane or a detail stands over the chat (J59), through a
  hide of the page too since the fix wave's Task 52 (J66), and the words
  of a message undone after its screen closed are kept by the flow for
  its next composer (J47). The draft under a side screen is a model's
  that the tab holds, and was counted from the first; the words the flow
  keeps are counted since Task 52 (`AnswerFlow.keepsPositronWords`), by a
  tab's own test for a reload (`loses`) and by Reload's question
  (`positronDraftHeld`): a tab that holds only such words no longer
  reloads by itself, and John's Reload asks `Reload and lose the Positron
  draft?` first
  (`theWordsTheFlowKeepsForAPositronChatAreCountedAsWhatAReloadWouldLose`
  of `test/core/app/session.test.ts`). A personal chat's words that the
  flow keeps in memory, because the store of drafts took no write or
  because a message's time ran out as its composer closed, are counted by
  neither, as before.
- **The address's limit, which a worker's install spends.** hera gives one
  address so many requests a minute, 300 with bursts of 60 in production
  and ten times that on the run's own gateway (below, "The gateway's limit
  by address"), and `paced` counts a page's loads. A test of this file asks
  some forty requests more: a worker's install, eleven of them, twice, and
  the loads its page makes by itself. Run one after another at the engines'
  pace, at 300 a minute, three tests were enough for hera to answer a sync
  429 in `webkit-desktop`. Each test therefore ends by letting the address
  earn them back, and the wait is the limit's own (`earnedBackMs`): forty
  requests at what the run's `gateway.toml` gives an address a minute
  (`addressPerMinute()` of `e2e/support/restart.ts`, production's 300 where
  the file names no number), which is 800 ms at the run's 3,000. Until the
  fix wave's Task 57 it was 8 s whatever the limit, the wait of 300 a
  minute, ten times what each of the file's tests needed in each project.
- **Two pages of one profile, brought back.** `backToFirstBundle` replaces
  the page's registration, which a browser lets go of only once no page
  uses it. So the test of the two tabs closes its second page first, and
  brings the first back alone. A page is put away before it is
  brought back, so that it does not hear of the first bundle and load
  itself in the middle of the helper's own loads; and a page that showed
  Settings is moved to Health first, where a load draws no select for
  WebKit to report.
- **Where a button is drawn waiting for less than a frame.** The Reload of
  a tab with no worker waiting calls the reload in the same turn, and its
  `aria-busy` stands for a moment that no poll would catch. The page tells
  the test each word of it as it changes, through a function that the test
  puts on the page's window and that a load keeps (`tellings`): for the
  first tab the word `true` is what it tells first, before the worker's
  states and the load; for the second it is told, in no fixed order with
  the load.
- **Each test was seen to fail for its reason**, in `chromium-desktop`, with
  the change planted in the sources and taken out again. A watch that
  reloads at each of its moments whatever the tab has to lose failed the
  first, the fourth and the fifth test: the page was loaded again as the
  worker came to wait. A worker that answers a navigation from its cache
  first failed the third: the page was the first bundle's. A Reload that
  never asks failed the sixth at `reload-ask`. A port that does not wait
  for the takeover failed the first at the order of the takeover and the
  load. The second test passed under the first three, and was not run
  under the fourth.
- **What the file types and leaves, in a project.** Typed operations: one
  in a phone project, `> Keep` in `dev-prose`'s pane, the answer of the
  hold's test, awaited by `typedOnce`; two in a desktop project, that
  answer and the message to `dev-positron`, typed into its pane once its
  hold is over, which closes that session's declared question as answered
  by John's own words. Six devices paired in a desktop project and five in
  a phone project, each revoked with its profile; the worker's own profile
  is not used. It leaves `dev-menu`'s menu open, as it asked for it, with
  nothing answered, no declared question standing, `dev-positron` at its
  prompt, and the first bundle served, `web/dist` never touched.

**Web push in development** (`e2e/push.spec.ts`; the design's 10.2 and
section 11's push testing; the contracts' C7.10; Review Focus 4). Nine tests
against the fixture fleet and its fake push service, four in the four
projects and five in the two Chromium projects, each on a device of its
own whose page its service worker controls. No real push service is ever
called. `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/push.spec.ts
--project=<name>` runs the file for one project, in about a minute and a
half in a WebKit project and six in a Chromium project (measured in the two
desktop projects on 2026-11-27, at a load of 5 to 10).

*What web push needs of a development gateway*, which a run's setup does by
itself (above, "The bundle a run serves, and web push") and a build session
does by hand for the day-to-day development gateway (`gateway/README.md`,
"The fake push service", whose walk these three steps open):

- **The key.** `gateway/bin/agent-inbox --env dev vapid new` prints a new
  VAPID key, one line on its standard output, and writes nothing. The
  development gateway reads it from the file `vapid-key` of its state
  directory, mode 0600, and does not start on a file that grants anything
  to the group or to others: `(umask 077; gateway/bin/agent-inbox --env dev
  vapid new > <state directory>/vapid-key)`. A new key ends every
  subscription, so it is made once.
- **`push_contact`** in that directory's `gateway.toml`, beside `listen =
  "loopback"`: a `mailto` or an `https` address, which a push service sees
  as the sender's contact. Without it nothing of web push is read, made or
  sent, and a page's question is refused 409 `push_off`, `Web push is not
  set up on hera.`
- **`dev-fleet push`**, the fleet's fake push service, left running: it
  listens on `http://127.0.0.1:7446` alone, or with `--port <n>` on that
  port, as a run's does (`readEnv().pushPort`), takes what a push service takes
  (a call to a subscription it knows, under a VAPID token that verifies),
  and then opens the body with the subscription's own keys, as no push
  service can, and records the payload in the clear. Its three flags serve
  nothing and need no running fake: `--new` prints a subscription of the
  fake's as one line of JSON, `{"endpoint", "p256dh", "auth"}`, its endpoint
  on the port that `--port <n>` names beside it (`newFakeSubscription()`,
  with the run's); `--answer 201|404|410|429` sets what it answers
  from then on (`answerWith`); and `--calls` prints what it took, a line of
  JSON for each call, oldest first (`pushCalls()`).

*What the stub replaces, and what it does not.* `stubPush(context)` replaces
the browser's side of a subscription and nothing else: `PushManager`'s
`subscribe` and `getSubscription`, a subscription's `unsubscribe`, the
manager's `permissionState`, and `Notification.permission` and
`requestPermission`, which read `granted`, so that no prompt is asked; in
WebKit the manager itself, which the fixtures take away. Everything else
is what runs in production: the page's model and its port
(`src/core/push.ts`, `browserPush` of `src/ports.ts`), the four signed
calls, hera's registration, its queue, its encryption of each message to
the subscription (RFC 8291) and its VAPID token (RFC 8292), which the fake
verifies and opens from the receiving side. In Chromium three more things
stand in for the browser (above, "Web push with no push service"): a push
is handed to the page's real worker by the DevTools, the cards and the
badge are the worker's own list of what it asked the browser for, and a tap
is a plain event that carries the card. The check of the payload, the card
made of it and the click's path are the client's code, unchanged.

| Test | What it holds | Projects |
|---|---|---|
| `aPushManagerThatRejectsTheQuestionReadsAsNoWebPushAndWritesNoFault` | on a device of its own with the engine's own `PushManager` given back and nothing stubbed: the manager rejects the question of its subscription with `AbortError: Error retrieving push subscription.`; Settings draws no `push` block, at its showing and shown again, and asks hera for push's state no more; the freshness line reads live; and the console holds no line (the guard) | Firefox alone (`firefox-desktop` of the probes' config) |
| `turningItOnRegistersTheBrowsersSubscriptionWithHera` | Settings' switch (`push-toggle`) on a browser that holds no subscription: one `PUT /v1/push/subscription`, whose body is the three flat values of the browser's subscription, an endpoint of the fake's with its two keys, and nothing else; hera answers with its row, `host` `127.0.0.1`, `endpoint_sha256` the SHA-256 of the address, `state` `ok`, `last_ok_at` null, and names neither the address nor a key; `push` has `data-view="on"`, `push-state` reads `127.0.0.1 \u00B7 ok`, and Health's row `push` reads `ok \u00B7 1 browser`. A reload keeps all of it: the page puts the same subscription again at its open (C7.10), and every answer names the row that was made first, by its `created_at` | all four |
| `sendATestReachesThePushService` | `push-test`: within 30 s the fake holds one call answered 201 whose payload has exactly the nine keys, `kind` `test`, `title` `Agent inbox`, `body` `Notifications are on for this browser.`, `level` `active`, `path` `/stream`, a tag of 16 hex digits, and which the client's own `checkPush` takes whole. A second press at once: hera answers 429 `rate_limited`, `push-line` reads `Too many requests: wait <n> s.`, the block stays on, the fake holds no second test, and the browser's one line for the 429 is taken out of the guard | all four |
| `turningItOffEndsItOnBothSides` | the switch off: `push` has `data-view="off"` with no state and no `Send a test`, the browser holds no subscription, and hera answered the one `DELETE /v1/push/subscription` 200 `{"subscription": null}`; Health's row reads `off \u00B7 0 browsers`; and after a reload `GET /v1/push` serves `subscription` null, the block reads off, and the page has put nothing and removed nothing more | all four |
| `aSubscriptionThePushServiceEndedIsMadeAgainAtTheNextOpen` | with the fake told to answer 410, a test push: the fake answers hera's one call 410, Health's row reads `off \u00B7 0 browsers`, and the browser still holds its subscription. The fake told 201 again and the page loaded anew: its `GET /v1/push` is served the row `expired`, under the same hash; the browser's subscription is another, at another endpoint of the fake's; that load's `PUT` carries it, and hera's row of it is `ok`; Health reads `ok \u00B7 1 browser` and Settings `127.0.0.1 \u00B7 ok` | all four |
| `aRecordedCardIsShownAndItsTapOpensTheItem` | with push on and the page put away, a blocking poll declared for `dev-prose`: the fake holds hera's `item` payload for it, the nine keys, `POLL ! \u00B7 dev-prose \u00B7 hera` over a body that holds the ask, `level` `active`, `path` `/item/<tag>`. Handed to the page's worker, it shows one card with that title, that body and that tag, not silent, and the badge is the payload's count. Its tap: the page, in the window it had, is at `/item/<tag>` and shows that poll with its options, and the card is gone. The poll is then answered, so that none is left standing | Chromium |
| `aCardPressedForTheItemUnderItsPaneBringsTheItemToTheFront` | John's J64 (the parity pass's Task 49), by the same staging: the card's tap opens its item, and Pane covers the item with `dev-prose`'s pane. The same card handed to the worker again and tapped: the pane is gone, the item's screen shows that item at the same address, `history.state` is `{ v: 1 }` and the history is one entry longer. The browser's Back shows the pane over the item again, and the pane's own way back the item. The poll is then answered | Chromium |
| `aCardClickedOnAVisibleIdlePageShowsItsItemsContextWithNoKey` | the fix wave's Task 53 (the whole-branch review's C21), by the same staging, on a device whose clock is the test's: the page shown again, on the Fleet, and ten idle minutes by its clock, after which the Fleet's line reads `Hidden while this page is idle`, with the clock the machine's again too. The card handed to the worker and clicked, and nothing pressed on the page: the page is at `/item/<tag>` and shows that poll, with its options and with its context, which holds the ask, of one read of the item whole. The poll is then answered | Chromium |
| `aReplacementTakesTheCardsPlaceSilently` | the same staging, and the poll answered, A, which hera types into the session's pane and records: the fake holds a `replacement` under the card's own tag, the card's title over `Answered A \u00B7 <n> s \u00B7 HH:MM`, `level` `passive`, `path` `/item/<tag>`. The card's payload handed to the worker, and then the line's: one card of that tag still, now with the line's body, and `silent` true | Chromium |
| `aForgedPayloadShowsTheFixedCardAndItsTapOpensTheStream` | Review Focus 4. A payload with every key in its form but `path`, which is `https://evil.example/login`: the one card reads `Agent inbox` and `Open it in the app to read it whole.` under the tag `inbox-unread`, with nothing of the payload in it, its title, its body, its tag and its path, and its count never reaches the badge; its tap shows `/stream` in the window there was, the profile has no other page, and the guard holds no request to another origin. The text `not json`: the same card and the same tap | Chromium |

What the tests found of hera, of the engines and of the harness, and where
they read the plan otherwise:

- **A device a test, and never the worker's profile.** `stubPush` is put on
  a context before its first page, and a stub left on the worker's profile
  would stand in the files after this one (`update`, `worker`), whose
  Settings would then read another browser than they assert. So each test
  pairs a device of its own, which its profile's end revokes: hera removes
  a revoked device's subscription, so nothing of a test that failed is left
  either. Each test that turned push on still turns it off through the page
  at its end, and each tells the fake to answer 201 again, whatever became
  of it. A device has one test push a minute, a second reason.
- **The page puts its subscription at each open** (C7.10; the launch ruling
  on the plan's `no second PUT`). The first test holds what the contracts
  say of it: the same subscription put again changes nothing, the row's
  `created_at` being the one it was made with.
- **Every `GET /v1/push` of the page is an open's**, which re-subscribes in
  the same turn where hera's row reads `expired`. So the expiry's test
  cannot read `expired` from the page and only then reload, as the plan has
  it: it reads that hera has no browser left from Health's row, which is
  hera's own word and asks the model nothing, loads the page, and holds
  that load's own read to `expired`.
- **When hera sends a card.** A blocking item falls due 20 s after it
  arrived (C7.8), and only while John is not at the app: a device in front,
  touched under 60 s ago, holds it back, and a device that the terminal
  revoked a moment ago, as the test before's, still reads so until its
  minute is over. What stands in the stream when push is turned on never
  notifies. So the page is put away before its poll is declared, the poll
  is declared after the switch, and the card is given 120 s: the card's
  test took 38 s where it ran first in a run, and about a minute behind
  another test. Every turning on forgets the windows of C7.8
  (`gateway/agent_inbox/notify/policy.py`, `turn_on`), so each test's card
  is its session's first and rings (`active`, not silent).
- **A declared poll with no protection is a risky item**, and its card's
  title says so: `POLL ! \u00B7 dev-prose \u00B7 hera` (C11.11's second
  form).
- **The poll of the replacement's test is answered through the app, not by
  keys in its pane.** The plan answers the declared poll in its pane. The
  fleet cannot: a line typed at a fixture's pane is written nowhere and
  moves no declared question (`gateway/README.md`, "The development
  gateway", step 7). The one question that a pane's keys answer is
  `dev-menu`'s menu, which hera closes by whichever of its two rules sees
  the pane first; by the gateway's own text a card that left as `Question
  gone` returns with the earlier card's `since` when the fixture asks the
  same question again (`gateway/README.md`, "Phase 2D's run"), and an item
  notifies once (C7.8), so a menu's card may be one that never notifies
  again in a run. That was read and not tried here. A is therefore tapped
  on the item's screen, hera types it into `dev-prose`'s pane, and the
  close is hera's own: what the device is sent, and what the worker makes
  of it, is the line of a close under the card's tag either way, here
  `Answered A \u00B7 <n> s \u00B7 HH:MM`.
- **The cards go with a worker that the browser stops.** They are the
  worker's own list (above), so a payload is handed over only where its
  card is read at once: the replacement's test hands the card's payload and
  then the line's one after the other, once hera has sent both, where the
  plan hands over the first before the answer.
- **A profile's first page.** A persistent context opens with an empty page
  at `about:blank`, which no test loads. "No page of the context has
  another origin" is held as: the profile's pages are that one and the
  app's, at `/stream`.
- **Playwright's WebKit with touch is no iOS to the page.** The page reads
  a browser as iOS by its agent, or as an iPad that says it is a Mac by
  more than one touch point (`browserPush`); the `webkit-phone` project is
  neither, so Settings offers the switch there and not the line that asks
  for the Home Screen app.
- **Each test was seen to fail for its reason**, in `chromium-desktop`, with
  the changes planted in the sources and taken out again: a page that puts
  nothing where hera has a row failed the first test at the reload's `PUT`
  and the fourth at the new subscription's; a switch that ends the
  browser's subscription and leaves hera's failed the second and the third
  at the `DELETE`; a click that opens the stream whatever the card says
  failed the fifth at `/item/<tag>`; a worker that shows every card with
  its sound failed the sixth at `silent`; and a worker that makes a card of
  a payload its check refused failed the seventh, the card reading `Sign in
  again` over `x` with the path `https://evil.example/login`.
- **What the file types and leaves, in a project.** Typed operations: none
  in a WebKit project; two in a Chromium project, each `> Keep` in
  `dev-prose`'s pane, the answers of the two cards' tests, awaited by
  `typedOnce`. Four devices paired in a WebKit project and seven in a
  Chromium project, each revoked with its profile; the worker's own profile
  is not used. It leaves no subscription and hera's notifier off, the fake
  answering 201, its record longer by the calls it took, no declared
  question standing, and the served bundle as it was.

*What only a device shows.* Playwright's headless Chromium has no
notification service, neither engine reaches a push service, and
Playwright's WebKit hands a push to no worker, so these are John's rows on
a device, and nothing above stands for them:

- the browser's own prompt at the tap on the switch, and Settings' line
  where John refuses it;
- a subscription at the browser's real push service, which must be one of
  the hosts hera sends to, and a push that comes through it and is opened
  by the browser itself;
- a card as the system draws it: its title and body, its sound or its
  silence, a replacement taking the first card's place under its tag, and a
  time-sensitive card that stays;
- a real tap: the installed app's window brought to the front at the
  item, and a window opened where none is (`clients.openWindow`, which no
  test here reaches, a page of the app being open in each;
  `test/sw/push.test.ts` holds the rule);
- the app's badge on its icon, set and cleared by a push;
- a push that arrives while the browser is closed or the worker is stopped;
- on an iPhone or an iPad, the switch only in the Home Screen app, the
  line `Install the app to the Home Screen to turn web push on` in a tab,
  and WebKit's own worker taking a push at all.

**The digest, judged by the gateway** (`e2e/digest.spec.ts`,
`e2e/form.spec.ts`, `e2e/zz-steward.spec.ts`; the design's 7.6). hera
computes its own digest of an item as it stands and refuses an answer that
carries another, so these tests leave the verdict to it: a 202 says that
the page hashed what hera holds, and a 409 `item_changed` that it hashed
what it showed. What a digest must be is said by the client's own
`digestOfItem`, run in Node on the item as hera served it to the page
(`watch`).
`AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/digest.spec.ts
e2e/form.spec.ts e2e/zz-steward.spec.ts` runs them, in about a minute for
each project, and for `form.spec.ts` a minute more in a phone project and a
minute and a half in a desktop one.

| Test | Spec | What it holds | Projects |
|---|---|---|---|
| `anAnswerIsAcceptedForEachKindTheFleetCanShow` | digest | an answer taken 202, its digest the client's own of the item hera served, for the menu's poll, the permission dialog (the fleet's one yes/no), a declared poll, and a declared poll of the Positron session, tapped once its text has come | all four |
| `aTapOnAVersionHeraNoLongerHoldsIsRefusedAndTheBarThenReadsChanged` | digest | 7.6's change case: a tap on a version hera does not hold carries that version's digest and is refused 409 `item_changed`; the strip reads hera's line. Since J104 the screen went on at the press and is not brought back: the item is a row of the list again, and opened by its row it is hera's own version, which takes an answer. The bar that says an item changed (`changedShowNewVersion`) is held by the case's own first steps, on the item as it changes while he reads it | all four |
| `theDigestIsNeverTheServedValueSentBack` | digest | an item served with a digest that is not its own: the page says so (`C5.1: display digest differs`), and its answer carries the digest the page computed, which hera takes | all four |
| `aRowsButtonKeyAndSwipeCarryTheDigestOfTheRowAsDrawn` | digest | 7.6 item 4, case 19 of the reviews' list, by the parity pass's Task 32, on a device of the test's own: `dev-menu`'s item is altered on its way to the page, one revision back and under another title, with the digest that hera serves of its own, newer item left on it, for which the page says `C5.1: display digest differs`; the row reads the earlier title; and an answer from the row, by a digit on the selected row and by the row's own button in the desktop projects and by a full swipe in the phone projects, carries the client's own digest of the row as drawn, neither hera's nor the one served, which hera refuses 409 `item_changed` each time; nothing reaches the pane | all four; the key and the button in the desktop projects, the swipe in the phone projects |
| `aFormIsAnsweredStepByStepAndItsReviewSubmits` | form | 6.11, 7.6 and C1.2's Form, by the parity pass's Task 36, on the form that the fleet opens in place of `dev-menu`'s menu (`menuOf("form")`), on a device of the test's own under no hold: one item, at each of its three steps as hera last served it whole to the page: `Which lanes should the evaluation cover?` as step 1 of 3 (the panel reads `Question 1 of 2`), `Which records should the evaluation keep?` as step 2 of 3, and the review, `Ready to submit your answers?`, as step 3 of 3 (`Review`); the panel's question is the served one, its step line the served step of its steps, and its options the served keys, labels and recommended one in order, the labels being the pane's rows without Claude's mark; the first option tapped is one answer more, 202, with the served key, the path `screen` and the client's own digest of the served item; the pane then stands at the next tab or at the review, and after a pass the same screen shows the same item at its next step by itself, with no press and under no `Changed, show new version` (2026-11-30); the form's row said `Question 1 of 2` before it was opened; the review's tap leaves the item; after the third the pane says `Using All lanes (Recommended) and Every record (Recommended) for the evaluation.`; the three digests differ, and the page said of no step that its served digest differed; `dev-menu` is brought back to its own menu (`settleMenu`) | all four |
| `aMenuOfSevenShowsFourOnItsBarAndAnswersFromItsSheet` | form | 6.4 and 7.6, by the parity pass's Task 36, on the menu of seven that the fleet opens in place of `dev-menu`'s menu (`menuOf("seven")`), on a device of the test's own under no hold: the item as hera served it whole has the seven options of the pane's rows, the first recommended, and no form; the bar shows the first four as served, the first of them recommended, and no step line; More options opens the sheet of all seven as served, in order, and answers nothing; the sixth, which only the sheet lists, tapped there closes the sheet and is one answer, 202, with the sixth served key, the path `screen` and the client's digest of the served item, and the pane says `Using Export for the evaluation.`; with a keyboard, on a second such menu, an item of its own, the key 7 answers the seventh option, which the bar does not show and with the sheet never opened: one write to the item, an answer, 202, with the seventh served key, the path `keyboard` and that item's digest, and the pane says `Using Archive for the evaluation.`; `dev-menu` is brought back to its own menu | all four; the key in the desktop projects |
| `theSendKeySendsTheLetterSheetOnceWhereverTheFocusIs` | zz-steward | the letter sheet's send key, Cmd-Return or Ctrl-Return: one answer with the letter chosen, by a click or by Return on its button, with the focus on that button or in the condition's field; each undone inside its hold; the steward's question is opened by the link to its tag (no row of the Inbox since J125) | desktop |
| `aLettersSendGoesOnAndARefusedSendKeepsItsSheet` | zz-steward | the letter sheet's Send: refused by hera, 409 `item_changed`, it leaves the sheet, the letter, the condition and hera's line, and no answer in the time log; taken, it moves the pass on and leaves one record, answered, with the letter and the path `screen`; undone inside its hold, which brings the screen back to the question though it is no row (opened by the link to its tag, J125) | all four |
| `dropsConfirmationOpensOnCancelAndReturnThereDropsNothing` | zz-steward | S6.9, case 14 of the reviews' list, its focus half: Drop chosen from the steward question's menu opens its confirmation with the focus on Cancel, and Return there closes it with no request; a Drop, were one ever sent, is cut on its way and still noted | desktop |
| `underMoreOptionsAndUnderDropsConfirmationADigitAndESendNothing` | zz-steward | section 8, case 11 of the reviews' list, its Drop half, and the rest of case 14, by the parity pass's Task 31: with Drop's confirmation open over the steward's question a digit and E write nothing and the confirmation stands; Escape closes it, nothing dropped, the item stays, and the focus is on the item's More, which opened the menu Drop was chosen from; every write to the question, were one ever sent, is cut on its way and still noted | desktop |
| `aConfirmedDropTakesItsScreenAndAnUndoPutsItBack` | zz-steward | J100 and J104 on a Drop, by the ruling of 2026-12-02, on a device of the test's own under a hold of 5 s: Drop is chosen from the menu of the steward's question, opened by the link to its tag (it is no row of the Inbox since J125, John's word of 2026-12-03, so no row of it leaves or returns; the case held its row too until then, and was named for both), and confirmed; the strip reads `Drop \u00B7 dev-1` with Undo, and the item's screen has gone on from the question to one of the Inbox's; the Undo, inside the hold, has hera cancel it, brings the screen back to the question, which takes a Reply again, and leaves the list as it stood. The one write is the Drop, and nothing reaches the steward's pane | all four |
| `theStewardsQuestionFromMoreToApplied` | zz-steward | the steward's question: More, the letter sheet that sends nothing without a letter, Drop's confirmation cancelled, then a letter with its condition, which hera takes, and its two receipts on the strip: sent to the steward, then applied | chromium-desktop |
| `aStewardsLetterWithAConditionIsSentFromItsDetailsPanel` | zz-steward | John's J60 (the parity pass's Task 24), behind the tests that spend `dev-1`: the steward asks again (`askSteward`), and on its detail of the Fleet the new question's panel carries its two letters and `Reply (letter, condition)`, and no More, no Chat, no Not a question and no More options; Reply opens the letter sheet over the detail, on the question as the panel shows it, its Send waiting for a letter; a letter and a condition, sent, are one answer that holds both, 202, by the path `screen`; the sheet goes and the detail stands; the fleet closes the question as the test ends (`dropSteward`) | chromium-desktop |
| `aLetterAndAConditionOutliveTheBrowsersBack` | zz-steward | S6.4 and C3.3, case 31 of the reviews' list, its personal half, by the parity pass's Task 34, behind the tests that spend `dev-1`, on a device of the test's own: the steward asks again; on the question's own screen Reply is opened, the letter B chosen and the condition `only until the fixture lands` typed; the browser's Back, with the sheet open, leaves the item for the screen it was opened from, its steward's detail in the Fleet, by its panel's title (its row in the stream until J125, by which it is no row), with no item and no sheet; the item opened again from that panel, Reply shows B chosen, A not, and the condition as typed; no write to any item was made; the fleet closes the question as the test ends | chromium-desktop |
| `aLetterChosenOnAQuestionThatChangedIsNotKept` | zz-steward | S6.4, C3.3 and 7.6, case 32, by the parity pass's Task 34, behind the tests that spend `dev-1`, on a device of the test's own: the steward asks again; on the question's own screen, opened from its panel on its steward's detail in the Fleet (no row of the Inbox since J125), the letter A is chosen with a condition and the item left by the browser's Back; the question then changes under the same item: its read whole is served with another ask and a higher `rev`, under the digest that is that version's own by the client's function, and that version is joined to the page's next sync as an event after hera's own (`alter`, `withItem`, `digestOf`); the item opened again shows the other question, and Reply opens with no letter chosen and the condition as typed; Send is disabled and its key sends nothing, until a letter is chosen on the words now shown; no write to any item was made | chromium-desktop |
| `sentThenAppliedShowsOnAStewardsDetailPanel` | zz-steward | S10.6 and C11.2, the dashboard's row 11, its clause of the receipts, by the parity pass's Task 34, behind the tests that spend `dev-1`, on a device of the test's own under no hold: the steward asks again; on its detail of the Fleet the letter A is tapped on the panel of the new question, one answer, 202, by the path `screen`, with no condition; the strip over the detail reads `Sent to dev-steward` and then `Sent to dev-steward, recorded as D-n` or `\u2713 Applied` (hera's receipts since its ruling of 2026-12-02), each read at the change of the document; and the panel's own bar reads hera's line of the answered question, `Answered A \u00B7 {n} s`, the question being answered once the letter is typed, with that `Sent` before it where the panel caught it, and nothing else; the fleet's drop at the test's end finds no question open and returns null | chromium-desktop |

What these tests found of the page and of hera, and what they leave:

- **A form's step and an option past the bar's four are answered, and hera
  judges each.** Through W5 the fleet had no form of more than one step and
  no menu of more than four options, so the gateway judged no answer to
  either, though 7.6 lists the step: what stood for it was
  `theQuestionIndexIsTheCurrentStepsAsItStands` of `test/core/digest.test.ts`,
  which holds the step's index in the digest's document to the gateway's own
  reading, and the form and the six options that `e2e/states.spec.ts` draws
  from a wire sample and answers nowhere. The parity pass gave the fleet
  both (its Task 5: `menuOf`, above, "The fixture fleet in a test"), and its
  Task 36's `e2e/form.spec.ts` answers them: each of a form's three steps,
  the sixth of seven from the sheet, and the seventh by its key. Each case
  passed as it was written, in the four projects, and was then seen to fail
  in `chromium-desktop` with its rule taken out in a scratch change: with
  the digest's document given the index 0 at every step
  (`src/core/digest.ts`), hera took the first step's answer and refused the
  second's, 409, and the page said `C5.1: display digest differs` of the
  item; with the sheet given the bar's four alone (`moreSheet` of
  `src/core/item/answerBar.ts`), the sheet listed four of the seven; and
  with a key held to the options on the bar (`optionFor` of
  `src/core/app/keyMap.ts`), the key 7 sent nothing.
- **hera serves a label without Claude's mark.** The pane draws the
  recommended row of a tab and of the seven with ` (Recommended)` after its
  label, and Claude's own line after the review names each answer as its row
  was drawn, mark and all. hera serves the label without the mark and says
  `recommended` of the option, which the page draws as its star: so
  `form.spec.ts` holds the page to what hera served, and what hera served to
  the pane's rows with the mark put back after the recommended one.
- **A form is one item, and each answered step leaves and returns.** hera
  serves a form as one item at the step of its newest row (C1.2's Form). An
  answered step takes the item out of the stream as any answer does, and the
  pass that pages the next tab returns it at the next step, under the same
  id and with another question, other options and so another digest. A page
  that stood on the item's screen when a step was answered has moved on by
  then: `form.spec.ts` loads the stream anew for each step and opens the
  item from its row once the row reads that step's question. Its three
  answers and the seven's two are five typed operations in a desktop
  project and four in a phone one, the form's on one device and the seven's
  on another, all into `dev-menu`'s pane at a form or a menu, where no line
  is typed into a composer.
- **`form.spec.ts` sets no hold on the worker's profile.** Its answers are
  made under no hold, and the hold is a setting that a profile keeps
  (`setHold`). The file sorts between the `fleet` files and
  `gallery.spec.ts`, and specs after it answer on the worker's profile
  under the hold they find there: `anOptionTapShowsTheNextItemAtOnceAndIsHeldThenRecorded`
  of `item.spec.ts` opens the stream with no hold named and expects the
  strip's Undo. So each of its two tests pairs a device of its own
  (`fresh`, `pairIn`), which is revoked and removed with the test.
- **A read that a test changes arrives as a change of the item.** The page
  draws an item from the stream's snapshot at once and reads it whole behind
  that, and it keeps the version John read on screen while hera serves
  another digest (S6.8). So the two tests that change the item read whole
  (`alter` on `**/v1/items/qna:*`) see the bar say `Changed` first, and take
  the new version, as John would, before they tap: the version then on
  screen is the changed one.
- **The development check covers the item read whole.** C5.1's check of the
  served digest ran on the items of a sync alone, while the version the
  item's screen shows is the item read whole. Since this task the session
  checks what it reads from hera itself, under the same switch: the item
  read whole, the rows' Positron text and the item a link's tag names
  (`src/core/app/session.ts`).
- **The third digest refused trips hera's breaker.** hera counts each answer
  it refuses for its digest, and the third within 10 minutes trips the
  breaker (the system's design, 13.9): every write of every device is then
  answered 503 until the breaker is reset. The change case is refused once in
  each project, on the run's one gateway, so it calls `resetBreaker()` after
  its 409, which is `agent-inbox breaker reset` at the terminal and leaves a
  breaker that is not tripped as it is. A later test that has an answer
  refused for its digest does the same.
- **The steward's question is answered for good once.** `zz-steward.spec.ts`
  is named to sort last, and its last test runs in the last project alone:
  the fleet asks `dev-1` once, and the answer that the steward applies
  closes it. Every other test of that question undoes what it sent, or
  sends nothing: the case of Drop's confirmation cuts a Drop on its way,
  were the page ever to send one, so that the question outlives a failure
  of that case.

**Positron, hostile text, and the states the fleet cannot reach**
(`e2e/positron.spec.ts`, `e2e/hostile.spec.ts`, `e2e/states.spec.ts`; the
design's P9, P1 and P3, and its section 11). The last three specs of W2 hold
what the specs before them could not: that no word of a Positron item
outlives its screen, read from what the page keeps (`dump`); that what a
session wrote is text wherever the page draws it, on hera's own answer
changed on its way (`alter`); and the states of the stream and of the item's
screen for which the fleet has no fixture, each drawn from a wire sample
(`test/fixtures/wire`) that is joined to hera's own answer to the page's
syncs. All three need the fleet.
`AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/positron.spec.ts
e2e/hostile.spec.ts e2e/states.spec.ts` runs them, in some four minutes
for each project.

| Test | Spec | What it holds | Projects |
|---|---|---|---|
| `noTextOfAPositronItemOutlivesItsScreen` | positron | P9 for the row and the item's screen, on a question declared for `dev-positron`: its row reads `Positron item`, with no line of the question, until the row's read has brought its text; its screen is titled `Positron item` and its entry of the history holds its item's id and no word; after a reload the bar reads `Positron item` until the item is read whole again; and the dump then holds no word of the question, of its options, of its session or of that session's pane, under a URL that is `/item/` and 16 hex | all four |
| `hidingThePageCoversItAndDropsTheText` | positron | the cover and the purge (section 8): hidden, the page is covered and the row under the cover reads `Positron item`; shown again it reads so until the read it then makes has brought the text back | all four |
| `offlineAPositronItemTakesNoAnswerAndNoSwipe` | positron | C1.6 out of hera's reach: loaded again offline, the row reads `Positron item` and offers no answer, a full swipe names nothing and leaves Open, the item's bar is `loading` with no option, and nothing is written or queued; in reach again the text is read and the question answered | all four; the swipe in the phone projects |
| `aPositronItemWhoseReadHeraRefusesSaysHerLineInItsBarWithTheTerminalView` | positron | the audit of 2026-12-04, 18 (`refusedRead` of `src/core/app/session.ts`; `loading` of `src/core/item/answerBar.ts`): a question declared for `dev-positron`, the rows' read of its text and the read of the item whole both refused as hera refuses a device past its rate, 429 with a wait of 30 s, which no read waits out: the row reads `Positron item`, and the item's bar reads hera's line, `Too many requests: wait 30 s.`, in the place of the wait's `Positron item`, with `Terminal view` under it, its one control; the line stands past the notice's two seconds; Terminal view pushes the session's pane, whose way back returns to the item under the same bar; nothing is written to the item. Then hera answers, the page is put away and brought back, the text comes with its answers and the question is answered | all four (run in chromium-desktop and webkit-phone) |
| `afterMarkReadAndAHiddenPageTheStreamHoldsNoPositronText` | positron | C1.6 on the stream's screen, case 48 of the reviews' list (below, "The cases the reviews' fixes owe, by number"): a Positron row marked read from the list with its text on it, by its own button or, on a phone, by the button that a swipe from its trailing edge leaves: the strip names its session; hidden, the page is covered, the strip's line names `Positron item` in the session's place, and nothing the page draws or keeps holds a word of the question, of its options or of its session; shown again the line stays so, and the row that Undo brings back reads `Positron item` until its text is read again | all four; the swipe in the phone projects |
| `aPositronReplysTextIsGoneAfterAHiddenPageAndAfterTheIdlePurge` | positron | C1.6 and section 8, case 34 of the reviews' list, by the parity pass's Task 34, on a device of the test's own whose clock is the test's: a question declared for `dev-positron`, which read whole is served with a router's Reply beside what hera said of it (no Positron item of the fleet has a Reply, and no digest covers one); words are typed into the Reply's sheet and never sent; hidden, the page is covered, no sheet stands under the cover, no field holds the words and nothing the page keeps does; shown again no sheet opens by itself, and the Reply opened by hand once the text is back holds nothing; the words typed again and ten idle minutes by the page's clock (below, "The waits a spec respects"): the sheet is gone, the bar reads `Positron item`, no field holds the words, and the page asked hera for nothing, of the item or of any other; with the clock the machine's again a press brings the text back, and the Reply opened by hand holds nothing; no write to any item was made, and the question is then answered by its option | all four |
| `afterTheIdlePurgeAKeyAloneBringsAPositronItemsTextBack` | positron | section 8, the screens' review's N16, case 37, by the parity pass's Task 34 and its plan's decision 12, on a device of the test's own whose clock is the test's: a question declared for `dev-positron` on its own screen; ten idle minutes by the page's clock: the bar reads `Positron item` under that title, the page draws no word of the question, of its options or of its session, and asks nothing: not the item whole, not the rows' text, and not the item next in its pass, whose whole copy the purge took too; one key, R, which opens nothing on an item with no Reply: one read of the item and one of the item next in its pass, each answered by the test with the body hera served for that read before the clock was moved, and the touch the page reports of the key, answered by the test as hera answers one, and nothing else; the question and its two options are on screen; the clock the machine's again, the question is answered by its option | desktop |
| `aHostileContextDrawsOnlyTheElementsTheParserNames` | hostile | P3 on `dev-menu`'s item, read whole with a Markdown context of markup, a script, a link that would run code, a link to the page's own origin, three addresses that may be links, two links with nothing to read (case 47 of the reviews' list, by the parity pass's Task 33: `[](<https://a.example>)`, and a label that is a zero-width space alone), a table and a fenced block: only the parser's elements are drawn; the two links with nothing to read are their characters; exactly three anchors, each opened apart from the page (`target="_blank"`, `rel="noopener noreferrer"`) with its host in the span after it; no handler on any element; nothing ran; and the guard's lists are empty, so nothing was asked of another origin, the picture least of all | all four |
| `hostileTextInAnAskALabelATitleAndACommandIsDrawnAsText` | hostile | P1: markup as `dev-menu`'s question, its first option's label and its session's title, and as the command of `dev-permission`'s dialog, is drawn as its characters; the page's title stays the Inbox's; and a tap on that version is refused 409 `item_changed` by hera, which holds other words | all four |
| `aFormShowsItsStep` | states | S6.11: the sample `c17-poll` as the first of three steps reads `Question 1 of 2` over its options | all four |
| `aTypedAnswerGoesFromTheReplySheetAsOneLine` | states | C8.19's typed answer: the sample served with Reply enabled via `native-text`, hera's answers to its Reply the test's own, in hera's words: Reply opens the one-line sheet, whose hint reads `One line, at most 500 characters`; two lines, and 501 characters, are each refused at Send with the device's line, the text kept and nothing sent; one line that hera refuses with 422 `secret_text` keeps the sheet open on the text with hera's line; sent again it goes under the same message id, the Reply's own body, and is held with its Undo | all four |
| `aFormsReviewListsTheAnswersUnderOneSubmit` | states | C8.18's review: the sample as the last of three steps, asking `Submit these answers?` with one option and the answers as its context: the row's first mark reads `Review`; the screen says the question, under it offers the one button, filled, under `Review`, and under the button lists each question with its answer, in view (J124: title, metadata, buttons, description; the answers stood over the button until then); nothing is pressed. The session submits such a review for him and lists no row of it (3aa75d6e, John's word of 2026-12-03); hera holds no such item and refuses that one submit with 404, so the review is listed after all, with its button, which is the row and the screen read here: one `POST` of the answer, the session's, refused | all four |
| `aLongItemReadsAsOnePageFromItsQuestionToItsOptions` | states | an item that does not fit, come to as the next of a pass with the undo strip standing, at 390 by 664: a question of six lines over three options of long descriptions is one page, `data-flow`, the panel in what scrolls with no scroll of its own; the whole question and the header under it (J124) read from the top, over the options; the strip stands at the pane's foot and takes no room over the item; at the page's end the last option, Reply and Chat are clear of the strip, and the options take a press; before it, the poll of three short options is pinned at 844 tall and becomes a page as the window shrinks to 664 | the phones |
| `anOptionsPreviewsScrollInThemselvesAndLeaveTheOptionsInReach` | states | C8.16's previews: the sample with a context of two fenced previews, the first of 60 wide lines, at 390 by 664: neither the page nor what scrolls is wider than the window, the preview keeps its lines and scrolls sideways in itself, and both options stand whole on the screen and take a press, with the context scrolled to its end too | the phones |
| `pastFourOptionsTheBarShowsFourAndTheSheetAll` | states | S6.4: `c17-poll` with six options, the fifth recommended: the bar shows 1, 2, 3 and 5, and More options the sheet of all six; and on a protected copy of the item the key 6 arms its option, which then stands fifth on the bar, and Escape lets it go | all four; the key in the desktop projects |
| `moreOptionsOpensOnItsCloseControlAndReturnThereSendsNothing` | states | S6.4, case 14 of the reviews' list, its focus half: on `c17-poll` with six options, a routine poll, More options opened by Return opens with the focus on its close control, and Return there closes the sheet and answers nothing | desktop |
| `underMoreOptionsAndUnderDropsConfirmationADigitAndESendNothing` | states | section 8, case 11 of the reviews' list, its More options half, and the rest of case 14, by the parity pass's Task 31: on `c17-poll` with six options, a routine poll, with More options open a digit and E write nothing and the sheet stands with its six options; Escape closes it and leaves the item, and the focus is on More options, the control that opened the sheet | desktop |
| `aRowOfSevenOptionsHasTheButtonsOfARowOfThreeAndOpensAtItsStart` | states | the ruling Q27, on `c17-poll` with seven options beside the same poll with three: since J82 the row of seven draws its first four options and More options, in its words, as buttons under its lines, in a block that keeps to the row's width, and at its end Mark read and the menu's More, as the row of three does (until then: three answers, Mark read and More options as an icon at its end, and no More of its menu's); the buttons at its end begin no nearer the row's start than the other row's, end where they end and stand on one line; under a pointer that hovers, the row's own control is what a press meets at the row's start and just before the buttons, and a button inside them; a press at the row's start opens it; and under a pointer that hovers More options opens it too | all four; More options' press in the desktop projects |
| `aStewardThatHasNotReadItsLabelsOffersMoreAndThePane` | states | S6.4: the sample `c17-steward`, opened by the link to its tag (a steward's question is no row of the Inbox since J125, which the case holds first): both options disabled under hera's reason, More and the Pane enabled | all four |
| `anItemThatNeedsThePaneIsNoRowOfTheInbox` | states | J123 (until it, S6.4's row marked `needs the pane` with no answer): `c17-poll` with `marks.needs_pane` beside the same poll under another id without the mark: the second is a row with its three answers, the first is none, and the Inbox's title counts the rows it lists | all four |
| `anUnreachableHostsItemsGatherAndTakeNoAnswer` | states | S4.8: the samples `clio-menu` and `clio-notice` under a host out of reach for an hour: one shut group in each run, reading `clio unreachable since` its time and `1 item`, the heading the number of the items listed and then `2 on clio`, both counted from the rows (J126; by the gateway's counts until then), and the opened group's row offering Open and no answer | all four |
| `anUnreachableHostsItemSaysHerasLineForItsAnswersWhichComeStillAndWaitWhenTheHostIsBack` | states | the audit of 2026-12-04, for the item's own screen (`unreachable` of `src/core/item/answerBar.ts`; `AnswersRoom` of `src/ui/item/AnswerBar.tsx`): the sample `clio-menu` under a host out of reach, opened from its group: the bar reads `clio unreachable: answer when it is back.`, hera's own line for the refusal, in the answers' place; no option, no escape and no confirming control is there, the first answer's box is laid out and neither shown nor reached, and a press there and, with a keyboard, `1` and Return write nothing to the item. Then hera's own health, which names no host out of reach, comes: read at every frame, the panel, its bar, the first answer's place, what scrolls and the item's head keep their boxes; at the frame the answers are first drawn the one at that place takes no press, and it takes one only after the rest time, 600 ms less 50 for the frame's own time. A mouse rests on that place in the desktop projects. It fails without the rest time's hold (`296 ms`) and without the room (`the first answer's room` has no box) | chromium-desktop and webkit-phone (run there; nothing of it is a project's own) |
| `anAnswerThatSettledUncertainOffersTheSessionsTerminalViewAndChatWithTheSession` | states | the audit of 2026-12-04 (`toSession` of `src/core/item/answerBar.ts`): the sample poll joined as an answer that settled `uncertain`: its bar reads hera's reason and, under it, `Terminal view` and `Chat with the session`, its only controls, both live; Terminal view pushes the pane of the session that asks the item, whose way back returns to the item under the same bar; Chat with the session asks hera once for that session's chat (`POST /v1/chats` with the session), which she refuses, 422, for a session she does not hold, and nothing is written to the item | chromium-desktop and webkit-phone (run there) |
| `anItemResolvedWhileReadKeepsItsTextUnderItsReason` | states | S6.8, on the fleet's own: `dev-menu`'s question answered in its pane while its item is on screen: the bar reads hera's reason with Next, the question still shows with no option, and Next goes on | all four |
| `aQuestionMarkedReadLeavesAndThePassEndsOnNoLine` | states | S5.7 as J126 left it, on the fleet's own: `dev-permission`'s question marked read, the screen going on from it, and the pass skipped to its end, where the pane shows no item, no question, no option and no line (until J126 a line stood there and counted the question, `1 marked read, still waiting`) | all four |
| `anItemWhoseUpdateCannotBeReadTwiceNeedsThePane` | states | C0.2 and C2.4, case 44 of the reviews' list, by the parity pass's Task 33, on the fleet's own and a device of the test's own whose stream the test can end: `dev-menu`'s question on screen with its options; the stream is ended, and the sync that follows brings one `item` event, joined by the test, that names the question and cannot be read: the bar reads `Answer in the pane.` with no option, until the whole read that followed, hera's own under a `rev` one above the snapshot's and held back by the test, is let go, and the options are back; the same a second time, with that whole copy held and nothing purged: the bar needs the pane again, a tap where the first option stood and, on a keyboard, a digit write nothing, and the options are back once the read that followed the second update is let go | all four |

What these tests found of the page, of hera and of the fleet, and what they
leave:

- **A sample is joined to a sync, and the page keeps it.** `join` of
  `e2e/support/page.ts` adds each sample to hera's own answer as an `item`
  event after hera's own, under a `seq` above the page's `next`, in its
  snapshot form, and counts it in `counts`. hera holds no such item, and
  would answer the read of one whole with 404, so that read is answered by
  the test, with the sample and its context. The page keeps a sample in its
  cache as it keeps any item, and nothing of hera's ever takes it out again:
  each test of a sample pairs a profile of its own (`fresh`, `pairIn`), which
  goes with the test. An item that a test changed is served under the digest
  that is that version's own (`digestOf`), or the page's check of the served
  digest would report it (C5.1).
- **No write is sent for a sample.** hera would refuse it as an item it does
  not know. So a form's step and a fifth option are drawn here and not
  answered here: the key that shows a fifth option is pressed on a protected
  copy of the item, where it arms and sends nothing, and a routine item, on
  which the same key would answer, is given no key. Both are answered where
  hera holds the item, on the form and the menu of seven that the fleet
  opens (`e2e/form.spec.ts`; above, "The digest, judged by the gateway").
- **A sample needs the fleet.** The samples are items of the host `hera`. A
  gateway without the fixture fleet reports that host as out of reach, and
  the rows of the samples are then gathered under its group, shut. So
  `states.spec.ts` skips whole on `readEnv().fleet`, its tests of a sample
  too.
- **The stream's first frames are hera's own counts and health.** They take
  the place of a sync's. The case of the unreachable host changes both, so it
  holds the stream's opening, unanswered, as `e2e/look.spec.ts` does for its
  counts; the other cases of a sample leave the stream as it is, since the
  rows are of the items and not of the counts.
- **A row that offers no answer still offers its other edge.** The row of a
  Positron item without its text, and a row in an unreachable host's group,
  offer Open where their answers would stand, and still Mark read, and Chat
  where the session takes one. The cases hold the answering edge: no
  `answer:` among the row's buttons, and Open alone beside the other edge's.
- **A row of more than three options had its buttons across its first
  line, and has the buttons of a row of three now.** As Task 34 found it,
  such a row drew three answers, More options in its words, Mark read and
  the menu's More. Measured then, the first of them began 18 CSS pixels
  from the row's edge at 390 wide, and 43 from it at 1,440, where `open`
  presses 35 from it (`ROW_START`). At 390 that press was on an answer's
  button: WebKit gave the buttons no pointer there, and the press opened
  the row; Chromium with touch showed them as the press came down, so that
  it ended on a button and opened nothing. And under a pointer that hovers,
  at 1,440, a press on the row's first line more than 43 pixels in was an
  answer's. The coordinator ruled it (Q27). Which buttons a row draws at
  its end is core's to say (`rowButtons` of `src/core/stream/rowActions.ts`),
  six at the most: a row of four, six or seven options has those of a row
  of three, its first three answers by their keys, its other edge's Mark
  read and Chat, and one last button. On every other row the last button
  is the menu's More; on such a row it is More options, the look's icon
  for more under that name and with no words, which opens the item, and
  the row draws no button for its menu, which the context menu and a
  swipe's own More still open and which holds More options in its words.
  `aRowOfSevenOptionsHasTheButtonsOfARowOfThreeAndOpensAtItsStart` holds
  it in the four projects, at 390 and at 1,440: the buttons of a row of
  seven options begin no nearer the row's start than those of the same
  row with three, end where they end and stand on one line; under a
  pointer that hovers, in the desktop projects, the row's own control is
  what a press meets on its first line at `ROW_START` and just before the
  buttons, and one of the buttons inside them; and a press at `ROW_START`
  opens the row. The case of six
  options opens its row by the ordinary `open`. Since J82 no answer stands
  at a row's end, on any row: a question's options are buttons under its
  lines, four at the most and then More options in its words, and the
  buttons at the end are Mark read, Chat and the menu's More whatever the
  number of options (`rowButtons`). The case holds the same of the end's
  buttons as before, and that the options' block stands under the row's
  own control and inside the row's width.
- **A question answered in its pane leaves by whichever of hera's rules sees
  the pane first** (above, "The W2 runbook rows"): the case of an item
  resolved while it is read takes `Answered in the pane` or `Question gone`
  for its bar's line.
- **A question marked read is out of the stream for every test after it,**
  and its session still asks it, so the fleet opens no fresh dialog. The
  case answers `dev-permission`'s dialog in its pane at its end, whatever
  came before, and scans, as `answerMenuInThePane` does for `dev-menu`.
- **What a screen's script holds in its memory, no test of a page reads.**
  The reviews found the stream's screen keeping the version of a Positron
  row that it last wrote on, text and all, through every purge; nothing drew
  it, and no store held it. The case of a row marked read holds what a page
  shows of that rule: the strip's line, every text and attribute of the
  document (`drawn` of `e2e/positron.spec.ts`), and what the page keeps
  (`dump`). That the screen makes no version of its own and keeps none is
  held by `theScreenAnswersOnTheVersionDrawnAndWritesThroughTheFlow` of
  `test/ui/stream.test.ts` and
  `aPositronRowsVersionCarriesItsTextToTheFlowAndIsKeptByNothingHere` of
  `test/core/stream/rowWrites.test.ts`, and the strip's line at a purge by
  `aPositronTitleLeavesTheFlowsLinesAndTheStripAtThePurge` of
  `test/core/item/flowText.test.ts`. The case sets the hold to `HOLD_S`, so
  that the strip stands with its Undo while the page is hidden and shown,
  and it undoes inside that hold: between its press and its Undo it awaits
  nothing that takes time.
- **A pane shows some eighteen typed lines and no more, so no check counts
  them.** A session's pane that takes prose (`dev-prose`, `dev-positron`)
  draws every line it was typed from its top, under the session's own
  response and with a blank line after each, in a pane 40 rows high: the
  last of the eighteen push the response out at the top, and each line
  after them the oldest typed one; and a pane is read as tmux shows it,
  what has left it not at all. A whole run, on its one fleet, would type
  26 to 28 answers into `dev-prose`: twelve at the most of
  `stream.spec.ts` (one in each project by the strip's case, one in each
  phone project by the swipe's, and up to three in each desktop one, by
  the second press's case, the slid row's and the digit's), one in each
  project of `digest.spec.ts` and one of `outbox.spec.ts`, one in each
  project of `item.spec.ts`, and two in each desktop project of
  `dialog.spec.ts`. And 24 into `dev-positron`: one of `digest.spec.ts`
  and four of `positron.spec.ts` in each project, two of `stream.spec.ts`
  in each desktop one. W3's specs type more: 50 lines into `dev-prose`
  before the last file of the last project starts the fleet again (in
  each project one of `chat-harness.spec.ts`, two of `chat.spec.ts`, and
  in a desktop project a third of it, the held press's chip, one of
  `chat-scroll.spec.ts` and eight of `handover.spec.ts`), and five
  into the new fleet's pane after it (`zzz-handover-rows.spec.ts`); 16
  into `dev-positron`, the three messages and the one answer of
  `chat-positron.spec.ts` in each project; and 12 into `dev-menu`'s pane
  once its menu is answered, one Send again of `chat.spec.ts` and a
  message and a Send again of `chat-scroll.spec.ts` in each project; the
  fix wave's held presses type nothing there, the option's being the
  menu's own answer and the other two made at an open menu. So a
  whole run of the three phases would type 76 to 78 lines into
  `dev-prose` and 40 into `dev-positron`. W4's specs type none into any
  pane: each of the three typed operations a project makes there, an
  answer to `dev-menu`'s menu and the steward's Digest and letter, is
  undone inside its hold, and its check holds the pane's typed lines to
  themselves. The parity pass's Task 34 adds to both: a fourth such
  operation in `fleet-detail`, the Digest of the detail's wait, undone
  like the others; and lines that are typed, a chip's `> Yes` into
  `dev-prose` in every project (`chat`), `> Retry it` into `dev-positron`
  in every project and once more in the desktop ones (`positron`, cases
  34 and 37), and one letter into the steward's pane in
  `chromium-desktop` (`zz-steward`). Many of those lines are the
  same words, `> Keep` above all. A check that counted how often a line
  stood in the pane
  before and after, as these specs did, stops holding there: the count
  does not rise once an older line of the same words has left as the new
  one came. Seen so in one fleet, both panes typed 22 lines first:
  `Expected: 19, Received: 18` in the item's key case, the slid row's and
  the strip's. So every check of what a session's pane was typed reads the
  pane's typed lines before its test acts (`typedIn`) and awaits a pane
  that shows exactly one line after them, the test's own (`typedOnce`;
  the rule is plain code, `e2e/support/typed.ts`, with a unit test), and a
  check that nothing was typed holds those lines to themselves;
  `positron.spec.ts` awaits a pane that has changed and whose last typed
  line is its answer. Each holds whatever the pane held and however full
  it is, but for one case: a full pane whose every typed line is the
  awaited one already reads the same after one line more, and the check
  there goes red, not green; no run comes to it, as the specs type other
  words between. A pane that reads as it read before was typed nothing,
  so that no check passes before its answer is typed. A spec that adds
  answers of `dev-positron`, or of `dev-prose`, does the same. `dev-menu`'s pane is another program's, which shows its
  session's last response alone, and is still counted. That pane draws a
  typed line only once its menu is answered: while the menu stands, a key
  moves the menu's selection or writes into its input row, and `typedIn`,
  which keeps the lines that begin with `> `, reads none before and none
  after whatever was typed. So a check that nothing was typed into
  `dev-menu` at its open menu holds the whole pane to itself (`paneText`
  read before the test acts and expected equal after), as `chat.spec.ts`
  does in its three places and `dialog.spec.ts` in its one.
- **A J in the frame after a panel shut lost the focus.** In a whole run
  `aDigitWritesFromTheStreamOnlyWithTheFocusInTheSelectedRowAndTheRowInView`
  failed once, in `chromium-desktop`: after J the row was selected and its
  control did not have the focus. The stream's screen gives the focus back
  to the control that opened the filter's panel, or a row's menu, only once
  the page is painted, a frame after the panel shut, and the case's J came
  inside that frame: the row took the focus and lost it to the Filter's
  button 0.3 ms later, the selection staying on the row. Alone the case
  won that race by 2 ms (Done's click at 2,532.0 ms of the page's clock,
  the button focused at 2,545.8, J at 2,547.9). That control now takes the
  focus back only where the shutting left the focus nowhere
  (`focusGoesBack`, `src/core/stream/over.ts`, read off the page in
  `src/ui/stream/StreamScreen.tsx`): a row that a key gave the focus keeps
  it, and so does a control that was pressed to shut a panel. The case
  presses J at once after Done, with nothing awaited between, which failed
  in both desktop projects before the change.
- **Two keepalives in a row need 30 s with no frame, and the test holds the
  fleet's loop still for them.** Spike S2's
  `framesArriveOneByOneWithinASecond` waits for two comment chunks one
  after the other, and a round of hera's stream sends the comment only
  when it sent nothing else. A run's fleet is not still whenever a test
  asks: the scanner's pass moves `health` once a minute, and what the
  specs before left goes on arriving, a session's reply as a chat's
  `message`, its item drawn anew at the next pass. In a whole run the case
  failed once, in the last project, with no two comments in a row in 75 s;
  after `item.spec.ts` alone it passed with 4.4 s to spare. Since the
  parity pass it no longer needs a fleet that happens to be still: where
  the run has a fleet, the test stops the fleet's loop (`pauseLoop`) for
  that wait and lets it go on in a `finally` (`resumeLoop`), so that no
  pass and no tick is begun meanwhile. What a pass or a tick had begun
  before the stop still arrives, and so does what hera reads of the fleet
  by itself, so the wait keeps its 150 s, for the same two comments 14 to
  16 s apart, and a failure's line names every chunk it read and when. In
  `chromium-desktop` on 2026-11-23, behind `e2e/parity-harness.spec.ts`,
  whose cases leave a menu answered and a session's reply on its way, the
  test passed three times of three, in 48.4 s, 96 s and 49.6 s; a fourth
  run, with its chunks printed, read `counts` and `health` at the open,
  the two `roster` frames at 1.3 s and 16.3 s, and the two comments at
  31.3 s and 46.3 s. What the run of 96 s read between was not printed.
- **The slid-row case raced the page's own resize.** Run alone in
  `chromium-desktop`, `aRowThatSlidUnderAPointerAsTheListsLastRowLeftTakesNoPress`
  of `e2e/stream.spec.ts` (under J91, until J100,
  `theListsLastRowAnsweredStaysWhereItIsAndNoRowSlidesUnderThePointer`; since 2026-12-03
  `noRowSlidesUnderAPointerAsTheListsLastRowLeavesAtHisPress`) failed two times of four where it makes its window
  shorter: the page takes its height at the window's `resize` event
  (`src/ui/viewport.ts`), a frame after the window's own number has changed,
  and the case measured the list's scroller at once, as it was before. It
  now waits until the scroller is shorter, and passed six times of six in
  each desktop project.

**The waits a spec respects.** The page keeps John's second press from
answering a question other than the one he saw, by three waits, two
conditions and one rule of its layout, and a spec that writes from the
stream or from an item's screen meets each of them. Their constants are the client's own, and
`e2e/support/page.ts` hands them on by their names, so that a spec holds no
number of its own:

- **The list's settle time**, `LIST_SETTLE_MS`, 300 ms
  (`src/core/stream/stillness.ts`; 500 ms until J100, under which a row
  leaves at every press and John answers row after row from the list). For
  that long after a row came to its
  place in the list, or its writes grew where it stands, as when a Positron
  row's text comes, the row's controls that start a write are drawn disabled
  and busy and take nothing: a button, an item of the row's menu, a swipe's
  release. And a swipe is judged by when it began as well (the ruling Q26):
  one that began on a row inside this time shows no label and takes
  nothing at its release, whenever it is lifted, since a finger's aim is
  fixed as it comes down; it leaves its edge's buttons, each a tap of its
  own. A row comes to its place when it is first drawn, and whenever a
  row above it comes or goes. And whenever a row leaves the list, whatever
  took it, every row that stays is held as one that has just come to its
  place, the rows above it among them (the ruling Q8b): after any answer
  from the list, the next row's own control needs the settle time and a
  real move of the pointer again. So is every row that stays held whenever
  a row is drawn taller or shorter where it stands (J82's integration
  pass): a question's options stand in the list's flow, under its row's
  lines, and a row is drawn of blocks, its line, its marks and its option
  buttons (`blocksOf`). A Positron row's text that comes, and a mark that
  comes or goes, each move every row under that row, in its place and with
  no row gone, and at the list's end the rows above it. An arrival holds no row
  whose place it did not change, and a key on the selected row is not held
  by place.
- **The changed row's settle time**, `CHANGED_SETTLE_MS`, 300 ms (the same
  file; 1,000 ms until J100). For that long after a row was drawn in
  another shape, as for a version of its item with other words, which it
  reads where it stands, no way to a write of that row takes anything, a
  key among them; its open menu is shut and the key selection dropped.
- **The item's wait**, `SETTLE_MS`, 300 ms (`src/core/settle.ts`; the model
  of `src/core/item/screenModel.ts` keeps it). For that long after what can
  be answered on the item's screen changed, its first drawing, a move of
  the pass and Show new version among them, neither a tap nor a key answers,
  and the options are drawn disabled and busy.
- **A real move of the pointer, or the row's rest time.** One of a row's
  own buttons acts on a click at once only if the pointer has really moved
  over that row since it came to its place. A row that another hand
  brought under a pointer at rest (hera's word that a row left, an arrival
  that moves rows, the list's first drawing) takes no click for `REST_MS`,
  600 ms from its coming (`src/core/stream/stillness.ts`), and then takes
  one with no move. A row that John's own press brought there, his answer,
  Mark read or Drop taking the row above it out, takes his click from its
  settle time's end, with no move and whatever the click's count: the
  screen tells the stillness which rows his writes hold (`marked`). A
  press that is refused by the pointer's rest, or as a later click of a
  double click, on a row that has stood its settle time is said on the
  page's notice (`The list moved. Press again.`), and the next press on
  that row is taken. Before John's word of 2026-12-02 a row that came
  under a pointer at rest took no click however long it stood, and said
  nothing. Playwright's `click` on a row's button moves the mouse
  there, and the row must be hovered first (`row.hover()`), since the
  buttons take no pointer until it is. A later click of a double click is
  refused by its count besides. And a whole list that comes by no press
  of his holds every row for `REST_MS` from its first drawing with a row,
  against a tap, a click, the menu, a swipe and a key alike (`cameUnasked`;
  the lead's ruling of 2026-12-03): in one column, the list that an item's
  page gives way to by itself, where a form's steps ended 15 s after his
  last answer or hera's word on a write of his ended the pass
  (`view.unasked` of `src/core/item/screenModel.ts`, carried by the page's
  `ReturnPlace`). Measured on a phone before it: a tap 384 ms after such a
  list's first frame answered the row that stood where he had pressed. The
  list his own press brings, his Back or his answer to a pass's last item,
  keeps its settle time (J139; `e2e/still.spec.ts` holds both). The list
  that the review of the answers not sent uncovers is held the same way
  where the sheet closes itself by hera's word, once she has answered the
  Send of its last answer (`Review`'s `onEmpty`, late; `e2e/outbox.spec.ts`):
  before, a tap 414 ms after such a close found a row's answer live. A
  Discard asks nothing of the network, and the close after it is his press's.
- **The focus a stream key needs.** A digit, Y, N and E write from the
  stream only while the focus is inside the selected row and that row is
  within the scroller's box; otherwise the key selects the row and writes
  nothing. J and K give the row the focus as they select it, and a row
  that takes the focus by Tab or by a press takes the selection. Under 700
  the scroller's box is taken less the room it keeps at its foot, over
  which the undo strip is laid (below): a row there may stand under the
  strip.
- **Nothing above the list's scroller changes height** (the ruling Q28).
  The list's heading and the freshness line are one line always: what
  follows the heading's name, and each segment of the line, is cut at its
  end where the words are longer than the list is wide, and is in the page
  whole. The notice line is in the page while it is empty, with no box, as
  the strip is; and a failed pairing's line is laid over the list's top as
  the notice is. `theListsHeadingAndItsFreshnessLineKeepToOneLineAndMoveNoRow`
  of `e2e/stream.spec.ts` holds it on the phones.
- **The strip moves no option of an item whose context is behind** (the
  ruling Q29). In a window under 480 px tall, as a phone's on its side, and
  at the large size of type, the item's panel offers its Context button
  and flows from the pane's top. The item's pane then keeps a room for the
  strip above the panel, always, of the strip's tallest height, so that the
  panel's box never changes. With the context in front the panel stands at
  the pane's foot, and the strip takes its room from the item's scroller,
  which holds no control that writes. Under 700 the notice and a failed
  pairing's line stood in flow above such a panel until the parity pass,
  which laid them over it (below, "Under 700 nothing that comes and goes").
  The case runs in the four projects since then: on a phone, 390 by 479,
  the item is the one pane, the first answer alone is made, and the
  strip's foot is held never to stand below the panel's top.
- **Under 700 nothing that comes and goes stands in flow above a control of
  a detail's pane** (the parity pass's Task 17). In one column the one pane
  has all that the frame pins, and a detail's pane holds controls that
  write under it: an item's options with its context behind, a chat's list
  with Undo and Send again, a detail's panels and a steward's Digest,
  Health's Acknowledge, Settings' own. Each of the three lines took a row
  there: the notice's coming and going, a failed pairing's line, and a
  freshness line whose words wrapped each moved those controls, with no
  drawing of the screen's own and so no wait. Now the frame hands such a
  pane two parts (`Frame.tsx`; two classes of `base.css`, layout and the
  pane's own ground, the same in every such pane). The freshness line
  stands in a room (`freshness-room`) of one height, its one line's: a
  line that wraps is taller than its room and lies over what is under it,
  under the undo strip where one stands, so that Undo is never under the
  line's last words, and under a bar's menu. And the notice and a failed
  pairing's line stand in one part of no height (`laid-over`), the last of
  what is pinned, so that they are laid over the top of the pane's
  scroller, as over the list, each taking the pointer by its own box. A
  screen that is a grid, a chat, a side screen, an item's with the context
  behind, gives the room a row and puts that part in its scroller's own
  cell, each of the two by its row and its column: named by the row alone
  they are placed side by side, the scroller in a column of its own that
  takes the pane's width from every other part, which the builder met and
  the sheets' pins now hold. And Health's head keeps a row for its acts
  always, a control tall (`health-acts`): Review router first, which
  stands always, so that no row of hera's snapshot moves it, then Reload,
  with the button or without, so that Reload's coming moves no
  Acknowledge. So none of those lines is a reason for a wait, and a spec
  may read where a control of such a screen stands across them. Held, on
  the phones, by
  `noLineMovesAnOptionAsItComesAndGoes` (item),
  `noLineAboveTheChatsListMovesIt` (chat-scroll),
  `noLineMovesADetailsPanels` (fleet-detail) and
  `noLineMovesSettingsControls` (settings), and in the four projects by
  `reloadsComingMovesNoAcknowledge` (health). What stays as it was: a
  failed pairing's line stands until the next load, and for that long
  covers the head of what the scroller holds, as it does over the list
  since Q28. Health's own copy of the line, whole in its head, wraps
  where its words are longer than the pane is wide, and as Task 17 left
  it a segment which came, `Update ready` with Reload among them, added a
  line over the alarms on a narrow phone and moved each Acknowledge with
  it. Since the fix wave's Task 55 that copy stands in a part of its own
  (`health-freshness` of `src/styles/health.css`), which under 700 keeps
  the room of two lines whatever it holds (since the Agenda look's stage 3
  the width is the detail pane's own, under 28rem, and no longer the
  window's: the pane is a container), so that a second line's coming
  and going moves no Acknowledge: `aLongerLineOnHealthMovesNoAcknowledge`
  of `e2e/health.spec.ts`, in the phone projects, stages the line on one
  line, on two and, by the stage's `longer`, on three. Two limits stay,
  and the case states the first as it measures it. A third line moves the
  alarms down by a line. And the same part holds, under the line, how
  many items a sync could not read, in the History's own words
  (`itemsCouldNotBeRead` of `src/core/lines.ts`: `1 item could not be
  read`), while that count is above 0: no screen drew the count until
  then. For as long as it stands it has one of the two lines, so that a
  line which wraps then moves the alarms by a line as before; no case
  draws the two together.
- **A chat's bottom under a resting mouse** (the lead's word of 2026-12-04,
  on John's own of the button under his cursor; `src/core/chat/ground.ts`).
  What hera's word changes of the bottom, a question pinned over the
  composer that comes, goes, resolves or changes, the chat's own chips,
  John's own replies, and Next in Done for now's place, comes only where
  no mouse rests on the ground that the change would take, cover or move:
  for the parts over the composer's panel, the pane's width from the
  higher of their two tops down to the foot of the lowest part that
  changed; for the control under the composer, its own box. While a mouse
  rests there the parts stand as they stood, and one that is no longer
  what it shows takes no press. A test's `click()` leaves the mouse at
  rest where it clicked: in a desktop project, a spec that clicks on the
  bottom and then waits for a word of hera's that no act of his brought,
  as a declared question that ends by hera's own rule, moves the mouse off
  the bottom first (`mouseLeavesTheBottom` of `e2e/chat.spec.ts`). His own
  act is no such change: what a press brings at once to the part pressed,
  and what his typing does to the chips, the replies and that control, is
  drawn where it stands. Nor is what his own answer brings, whenever hera
  brings it (the lead's ruling of 2026-12-04; `answered`): the line a
  pinned question resolves on, with its Next, after he answered by it, and
  what becomes of the chips and of his replies at the session's next
  message after he sent a word by one, come under the mouse left where it
  pressed, and wait the rest time from their coming. The screen says in
  each drawing which answers are on their way still (`bottomPending` of
  `src/core/chat/held.ts`); an answer that set nothing on its way is
  awaited no longer than the settle time. The control under the composer
  is not awaited: Next takes Done for now's place under no resting mouse.
  Held by `whatHisAnswerOnAPinnedOptionBringsComesUnderThePointerLeftThereAndWaitsTheRestTime`,
  row 10 and `aChipSendsItsWord` of `e2e/chat.spec.ts`. A finger is no
  resting pointer, and on a device that says nothing of it hovers and its
  one pointer is coarse (`pointerCanRest` of `src/ports.ts`), as the phone
  projects' say, no pointer rests at all, a test's click among them, which
  is made of a mouse's events. Held by `e2e/chat-rests.spec.ts`.
- **The chat's bottom keeps two times** (J139, the lead's word of
  2026-12-04; `src/core/chat/still.ts`). Its controls that start a write,
  a pinned question's options, the chips, his own replies, the leaving,
  Next and a confirmation's Send, wait `SETTLE_MS`, 300 ms, after a move
  that his own act made: the first drawing of a chat he opened and its
  listing, a send of his that was taken, hera's question about it, a text
  of his that comes back, his answer on a pinned question and his focus in
  the composer. They wait `REST_MS`, 600 ms, after a move that came by
  hera's word and no act of his: her chips, a message of the session's, a
  pinned question that comes, resolves or changes, the control under the
  composer made another by the stream, the Pane button, her reason
  against a send, and his own replies changed on another screen. A move
  never shortens a wait that stands. A spec that presses one of them after
  hera's word waits `REST_MS` there. The list's own controls, Undo and
  Send again, and a detail's panels keep the settle time for every move.
  Held by `onAPhoneHerasChipsTakeNoTapForTheRestTimeAndNotTheSettleTimeAlone`
  of `e2e/chat-rests.spec.ts`, in the phone projects.
- **Two movements are kept, by John's word** (the parity plan's Q32, whose
  default he kept: J65), and nothing is built for either. The composer growing by rows under John's
  own typing moves the panels pinned over it, on a chat and on a detail:
  his hands are on the keyboard, and D4 holds nothing under his own
  typing; a sheet's composer over a detail is modal, so it moves nothing
  he can press. And a change of text zoom, which moves a detail's panels,
  is his own act.
- **Nothing over the list moves a row** (the ruling Q25; since J95 both
  lines stand in the foot band, "The foot band since J95", and what follows
  reads as Q25 built it). The undo strip,
  under 700, and the notice line, in every layout, take no room from the
  list: the notice is laid over the top of the list's scroller and the
  strip over its foot, where the scroller keeps a room of the strip's
  tallest height always, 66 CSS pixels at the default size of type
  (`.col--list` of `src/styles/base.css`). So no step of either, its
  coming, its changes or its going, moves a row, and none is a reason for
  a wait; a spec that reads where a row stands may read it across an
  answer's strip. A press on the strip where it stands over a row is the
  strip's, and reaches no row, which the strip's case holds. The notice
  takes the pointer too, by its sheet, and since the parity pass's Task 18
  a case stages a row under it (`aPressOnTheNoticeReachesNoRow` of
  `e2e/stream.spec.ts`).
- **The strip's place is the strip's for a settle time after its Undo went**
  (the parity pass's Task 18; Review Focus 1). On a phone the strip lies over
  the foot of the list, and its Undo goes by the page's clock or by hera's
  word, never by John's hand: an empty strip had no box, so a press that came
  a moment late landed on the row under it. The place is now held for
  `SETTLE_MS`, 300 ms, from the going of an Undo, whether the strip emptied or
  a line with no Undo took its place (`stripPlace` and `stripHolds` of
  `src/core/item/strip.ts`): the region says `data-holding`, keeps the box of
  the strip at its tallest, empty, and takes the pointer
  (`.strip[data-holding="true"]` of `base.css`). A line with no Undo that goes
  begins no hold. John kept the empty bar as built (J68). Two more things came
  with the task's reviews. Playwright's WebKit gave a tap's click to a control
  near the finger where what the finger was on took no click, a row under the
  strip's edge or under the notice's among them: the strip and the notice now
  end a finger's tap on them, so that no click comes of it (`tapTaken` of
  `src/ui/look/tapEnds.ts`); whether an iPhone does as that engine did is
  John's row `JD.13`. Chromium, with a finger, gives the whole touch to such
  a control, so that the line never hears the finger lift: since the Agenda
  look a row of the stream is its control to its last edge, a pixel over the
  band, and each line has a rule for its pressed state that draws nothing
  (`.foot-band > .strip:active` of `base.css`), with which that engine
  leaves a touch on the line with the line. And a row that a key brings into view from above stands
  clear of its run's or its section's heading, which stays at the scroller's
  top: the list's scroller, the stream's, the Fleet's and the History's alike,
  brings a row to under the heading's height (`scroll-padding-top` of
  `.col--list > .scroll--last` in `base.css`, with the two margins that the
  Fleet's sections and its table's rows need in `side.css`). The cases are
  `aPressAsTheHoldEndsReachesNoRow` and `aPressOnTheNoticeReachesNoRow`, in
  the phone projects, and
  `aRowBroughtIntoViewFromAboveIsClearOfItsSectionHead`, in the desktop
  projects, of `e2e/stream.spec.ts`, and the case of that last name in
  `e2e/fleet.spec.ts`; the History's day headings share the rule and have no
  case of their own.

A test that acts only after a wait lets real time pass for it
(`waitedOut(page, LIST_SETTLE_MS)`), and a click that Playwright makes on
a control waits by itself while the control is drawn disabled. A test that
acts inside a wait, to show that nothing is sent there, cannot rest on the
machine's speed. It takes a profile of its own with Playwright's clock
(`await fresh.clock.install()` before `pairIn`) and stops the page's clock
once the fleet has drawn what it needs (`stopClock`): the page's
`Date.now()` then stands and none of its timers runs but as the test moves
them (`letPass(page, SETTLE_MS)`). A test that has let more of the page's
clock pass than passed meanwhile, as one that runs a hold out ahead of
hera, leaves the page's clock ahead of its own when it resumes it;
`stopClock` stops at the later of the two. Under that clock the page's frames are
timers too, so what a screen does once a drawing is painted waits for
`letPass(page, FRAMES_MS)`: an item opened while the clock stands shows only
then, and a sheet's dialog opens only then. One thing of the page runs by
no clock of the page's: the list closing up after a row that left by his
own press (J114, `src/ui/look/slide.ts`), which the engine times itself and
on whose way a row takes no pointer. `letPass` waits that slide out, by the
engine's time, before it moves the clock, as the time it lets pass would
have held it under a clock that ran; a test that reads a row's place at
once after such a leaving, with no time let pass, awaits the place
(`expect.poll`). What hera is asked meanwhile is
signed by the stopped clock, which hera takes within 60 s of its own, so the
clock is stopped for seconds, and `page.clock.resume()` comes before the
test waits for a pane. `pressAtRest` is a press of the mouse with no move
before it, `buttonAt(row, point)` says which of a row's buttons stands at a
point and how it is drawn, whatever the pointer's state, and
`itemWrites(seen)` is every POST under `/v1/items/`, for a test that says
nothing was written.

**Ten idle minutes are the page's clock's** (the parity pass's Task 34; its
plan's decision 12; `tenIdleMinutes` of `e2e/positron.spec.ts`). The idle
purge is found due by the session's tick, a second apart, once ten minutes
have passed on the page's clock since John's last input. A case stops the
clock, puts it ten minutes on (`page.clock.setSystemTime`, which runs no
timer) and lets it pass a tenth of a second at a time until the tick has
purged. The clock is not run through the ten minutes (`letPass`): under a
clock that stands no byte of the stream arrives in the page's time, and the
stream's own 45 s without one would end it, which ten idle minutes with
hera heard never do. What the page signs under a clock ten minutes on hera
refuses, 401, with the browser's line in the console: so nothing of the
page's may reach hera until the clock is the machine's again
(`page.clock.setSystemTime(Date.now())`, then `resume`), and what it asks
meanwhile is answered by the test, from what hera served before
(`answerFrom`). An idle page asks nothing (below), so what the test answers
is what John's next input asks. An item's screen draws two items, the one
shown and the one its pass comes to next (`slots` of
`src/core/item/pager.ts`), and reads each whole. The purge takes the whole
copy of each, a personal item's with a Positron one's (`leftFront` of
`src/core/item/copies.ts`), and John's next input, a key or a press, reads
both again, once each, and is a touch the page reports (`POST
/v1/presence`). Cases 34 and 37 state what the idle page asks, each request
by its method and path: nothing. Case 37 alone states what its one key
asks: one read of the item, one of the item next in its pass (`nextInPass`)
and the touch the page reports of the key, each answered by the test, and
nothing else. Case 34 counts no request of John's next input: that is a
press made once the clock is the machine's again, and what it asks reaches
hera.

**An idle page reads no item whole** (found by the parity pass's Task 34 at
case 37, whose value in the plan reads `the page asks nothing`, and mended
there in the item's screen, by that task's fourth fix round). As first
built the screen read again at once, with no input of John's, each personal
item whose whole copy the purge of ten idle minutes had just taken: `GET
/v1/items/<the item next in the pass>`, seen in `chromium-desktop`, and the
item shown too where that is a personal one (seen in the first of the unit
tests below, before the mend). `#read` of `src/core/item/screenModel.ts`
held back a Positron item alone. So a copy that C1.6 has the page drop
after ten idle minutes was held again a moment later, and each idle purge
spent one or two of the device's thirty reads a minute. The rule is now the
Swift app's, as its source reads: its pager loads no item whole while the
app has idled, a personal item no more than a Positron one (`mayLoad` of
`app/AgentInbox/Views/ItemPagerView.swift`, which its `load` asks before
every read; `mayShowPositronText` of the core's `InboxApp.swift`, false
from `idle()` until a touch, a key press or the next coming to the front),
and once it may again it loads each item it draws that needs it, the one
next in the pass with the one shown. The session says whether the page
stands in an idle spell (`idled` of `src/core/app/session.ts`: from the
purge of ten idle minutes until John's next input or the page's next coming
to the front); the model's `refresh` reads nothing while it does. A purge
that is no idle spell's, with the page in front and hera heard, reads again
at once, as before. Held by `anIdlePageReadsNoItemWholeUntilJohnsNextInput`,
`anIdlePageReadsNeitherThePositronItemShownNorTheItemNextInItsPass` and
`aPurgeThatIsNoIdleSpellsReadsTheItemsDrawnAgainAtOnce` of
`test/core/item/screenModel.test.ts`, and end to end by cases 34 and 37,
each of which pins that its pass has an item next: with the idle spell no
longer asked in `refresh` both cases fail on the one read, seen in
`chromium-desktop`. That a purge ends every whole copy, a personal item's
too, stands as it was
(`leavingTheFrontDropsEveryCopyAndThePositronTextOfEachVersionShown` of
`test/core/item/copies.test.ts`, the Swift's `ItemCopies` carried;
`heraNoLongerHeardThePageHiddenAndAPurgeEachEndEveryCopy` of
`test/core/app/session.test.ts`). What the rule costs: a personal item shown
on a page that John reads for ten minutes without a key or a press stands
from then on as its snapshot gives it, without its context, until his
return, as in the Swift app.

**What an idle page asks, and what ends its spell** (the fix wave's Task 53:
the whole-branch review's C21, and the two matters the paragraph above left
for the fix wave by the ruling of 2026-11-27 04:19). An idle page asks hera
nothing: the session's tick reads nothing, an item's screen reads no item
whole, and neither does a list of pinned questions, over a chat or on a
detail (`#draw` of `src/core/chat/questions.ts`, which asked for a personal
question whole at once after the purge until this task;
`anIdlePageReadsNoPinnedQuestionWholeUntilJohnsNextInput` of
`test/core/chat/questions.test.ts`). The spell ends by John's return, which
is one of four things. A key, a press or an edit anywhere in the document
(`watchInput` of `src/ports.ts`). The page's coming to the front. A click on
a push card that the worker routes into this window, and the browser's Back
and Forward: the document hears no input of either, and a window that was
visible all along hears no change of its visibility, so the root tells the
session of each before it takes the route (`inputNoted`, called where
`src/ui/App.tsx` takes the worker's `open` message, once core's check has
taken the message, and in its `popstate` handler; held as text by
`theRootHearsTheWorkerAndPushesOnlyTheRouteCoreMakesOfAMessage` of
`test/ports.test.ts`). Before that, an item opened by a card on a window
left visible and untouched for ten minutes was drawn from its bare snapshot,
the question and its options with no context, for as long as John pressed
nothing, and his first press could be the answer's own. Whatever ends the
spell, the session says so by one sign, `shows` turning true, and the item's
model hears that sign itself and looks again at once, as the lists of pinned
questions are drawn again at it: so an input elsewhere on the page, in the
list beside the item or on the navigation, brings the item's context back at
once, where it came with the model's next drawing, a minute off at the most.
The screen's own word to its model (`touched`) stays for a Positron item
whose text is not there. Held by
`johnsReturnByACardOrByBackEndsTheIdleSpellBeforeTheItemItOpensIsDrawn` and
`anIdleSpellsEndIsToldTheItemsModelAtOnceByTheSessionsOwnSign` of
`test/core/item/screenModel.test.ts`, and end to end by
`aCardClickedOnAVisibleIdlePageShowsItsItemsContextWithNoKey` of
`e2e/push.spec.ts`, in the two Chromium projects: with the root's call at
the worker's message taken out, the item the card opened stood without its
context (seen in `chromium-desktop`). That case stages its ten minutes on
the Fleet, whose list says `Hidden while this page is idle` for as long as
the spell stands, and puts the clock back to the machine's before the card
is clicked, so that the one read the click brings is hera's to answer. A
browser's Back that the page itself asks for, as its own way back does,
tells the session the same: it follows a key or a press of his, at once or
once that press's write has its answer, and the key or the press had ended
the spell already.

**A finger's tap on a control that is drawn waiting ended John's writing**,
in Playwright's WebKit and in its Chromium with touch (found by the parity
pass's Task 34, which did not mend it, since it writes nothing; mended by
the fix wave's Task 55, as this paragraph's end says). While John
writes, a press on a control of the chat's bottom keeps him writing
(`pressed` of `src/core/chat/writing.ts`): core's record notes the pointer
that came down there, by the `pointerdown` that the chat's root hears, and
while it is down a blur of the composer to nothing ends nothing
(`blurred`). A control that waits is drawn disabled and takes no focus, so
a press on it takes the focus from the composer to nothing, and what
decides is when the engine does that. The events of one tap on the chip
Yes inside the bottom's wait, as the page heard them:

| The pointer | The order | Writing |
|---|---|---|
| A mouse, in WebKit and in Chromium | `pointerdown`, the composer's blur to nothing, `pointerup` | goes on: the blur came under the press |
| A finger, in WebKit and in Chromium | `pointerdown`, `pointerup`, the composer's blur to nothing | ends: the pointer was lifted before the blur, which the record reads as one that nothing caused |

A finger's tap moves the focus only once the finger was lifted: in both
engines the blur followed the tap's `touchend`. So at a finger's tap on a
chip that is drawn waiting John's writing ended, and the pinned panel
opened out a frame later, under the finger, which moved the bottom and
began its wait anew: against the record's own rule, and a control that
moved under his finger. The tap itself sent nothing, the control being
disabled. By the same order the same followed at a finger's tap on
any spot of the bottom that takes no focus; no case stages one, and what
a finger's tap on an enabled control of the bottom does to the focus was
not looked at.

The cause was the page's and no engine's, and the fix wave's Task 55
mended it in the record: a pointer that is lifted from the bottom, or
from a write control of the list, while the composer still has the focus
stays noted, as lifted, for `TAP_MS`, the settle time's 300 ms, by the
page's clock, so that the blur its tap causes, and the focus that follows
it, end no writing and open no panel under the finger (`released` of
`src/core/chat/writing.ts`; `aFingersTapOnAControlKeepsWritingThroughTheBlurThatFollowsItsLift`
and `aLiftedPressKeepsNoBlurThatItsTapDidNotCause` of
`test/core/chat/writing.test.ts`). A blur after that time is no tap's,
as when John puts the keyboard away, and ends writing as before.
`aChipAndAPinnedOptionTakeNoTapForTheSettleTimeAfterTheBottomChanged`
states it: after its two taps the composer has not the focus in any
project, and in every project, the phone ones with a finger's tap, John
still writes and the panel stays collapsed; and it lets the settle time
pass after that. What stays John's to see on the device (`JD.10`):
whether an iPhone's Safari moves the focus at all at a tap on a control
that is drawn waiting, whether its blur comes inside the 300 ms, and
whether an enabled button of the bottom takes the focus at a tap.

What the cases of these waits found of hera and of the fleet:

- **hera paces a device.** One device has two risky answers a minute, five
  typed operations at once and fifteen a minute, an undone one counted too,
  and 30 reads of an item a minute (`gateway/agent_inbox/limits.py`); one
  beyond is answered 429, with the browser's line in the console. A case
  that answers and undoes several times, or that follows such cases, pairs
  a device of its own (`fresh`, `pairIn`), and answers a protected poll, which
  is no risky answer of that budget, where it needs more than two.
- **A 429 that a whole run met, and no run of a file showed.** In the
  whole run of 2026-11-20 at 01a6eb0, `thePaneTheChatAndTheSessionOpenTheirLaterScreens`
  of `e2e/item.spec.ts` was answered 429 in the two Chromium projects, twice
  on the phone, where the case went on, and once on the desktop, where the
  session's chat then never showed; the two WebKit projects were green. Which
  call hera refused, and by which limit, that run did not keep. Counted
  since, by the requests of the page in runs of that file alone, in both
  engines, and after `dialog`, `digest`, `harness` and `hostile` on one
  fleet: the case makes eight reads of an item whole, two at each of its two
  items, the item and the one the pass comes to next, and four at the chat,
  the chat's item twice, the second asked 32 ms after the first was
  answered, the next item a third time, and the session's question, which
  is pinned over the chat; the five cases before it, on the same device,
  make 23 in a desktop project, the three by a tag among them; and that
  device's 30 reads a minute never stood below 21, nor the address's 60
  requests below 48, at the pace of the whole run too. None of those runs
  was answered 429. So the guard now names each such answer (above, "The
  fixtures"), and the second whole run of that day said which call and
  which limit, in `chromium-desktop`: `GET /v1/items/{id}` of the next item
  of the pass and then of the chat, each refused `rate_limited`, after 32
  reads of an item whole and 13 of the rows on screen or of a tag by that
  device in the minute before. It is the device's 30 reads of an item a
  minute: a whole run at its own pace goes through the file's cases inside
  a minute in Chromium, and a run of the file alone starts on a full
  budget. The coordinator ruled it a matter of the product, since John
  triaging briskly meets it the same way: the redundant reads went (below,
  "One read of an item for every asker").
- **The stream's order is by section and then by `since`,** newest first
  (J82, and again J94 of 2026-12-01; J91 had the oldest first for some
  hours, and before J82 the order was by run): the questions, then the
  chats, then the notices, and in each the item asked last at the top;
  and what comes while the list is shown stands at the list's end, under
  `NEW`, until the list is opened anew. A fresh menu or dialog has a
  `since` of its own, so it stands first among the questions of a list
  opened then: which item stands first, and so which item a pass moves
  on to, depends on what the specs before left open and on what the case
  itself has just opened. A case that acts on the item a pass moves on to
  holds the pass to items of its own by the stream's filter, or asserts
  which item it came to.
- **hera says a question just declared twice.** Its item comes at one
  revision and goes to the next within seconds. A Positron row whose text
  was read at the first is drawn withheld again at the second, until its
  text is read anew at the next tick, which a stopped clock never brings.
  A case that stops the clock over a Positron row lets hera say both first
  (`SECOND_WORD_MS` of `e2e/stream.spec.ts`), and holds the row's read of
  its text back only after the page was hidden and shown again.
- **A case that answers a declared question ends once the session's pane
  holds the answer.** A session's next question takes the place of its
  last, and in the one run where a question was declared for a session a
  moment after an answer to its last one had been sent, still held, the new
  question's row never came.
- **A row that slid under a pointer at rest when the list's last row left
  was answered by a second press.** Where the list is longer than its
  scroller and scrolled to its end, the last row's answer takes that row
  out, the browser brings the scroller back by its height, and the row
  above stands where the answered one stood, its place in the list
  unchanged: it did not wait, and a press of its own there, with no move of
  the pointer, answered it. The ruling Q8b closed it (above, "The list's
  settle time"), and
  `aRowThatSlidUnderAPointerAsTheListsLastRowLeftTakesNoPress` of
  `e2e/stream.spec.ts` held it. (Under J91, for a day, the answered row
  stayed where it was and nothing slid; J100 has a row leave at the press
  again, and the case was the one it had been.) Since 2026-12-03 the list
  keeps its extent when a row he dealt with leaves it
  (`src/ui/look/extent.ts`): the scroller stands, no row comes down under
  the pointer, and the case, now
  `noRowSlidesUnderAPointerAsTheListsLastRowLeavesAtHisPress`, holds that
  and the wait of the row that stayed. A row the gateway takes from a list
  at its end still brings the scroller back, and Q8b's wait is what holds
  a press off the row that then comes down.
- **After an answer to a declared question the fleet moves that session's
  rows about.** Run after the strip's case, which answers a poll declared
  for `dev-prose`, the notice's case read that session's page and its chat
  changing places in the list, and one of them its height, while the
  notice stood: hera pages the session's own prose question again once the
  declared one is answered. A row that the fleet brings, takes, moves or
  writes anew moves the rows under it by itself, so the notice's
  measurement stands only where the list was made up of the same rows
  throughout, in their order and each of its height, and is made again
  otherwise, three times at the most. The strip's case holds its list to
  the polls by the filter, where nothing of that comes.
- **In a run's first seconds the fleet's list is not yet what it will be.**
  hera pages the prose questions of `dev-prose` and `dev-positron` then,
  and such a page and its chat stand after a poll that a test declared
  before them; dev-menu's and the steward's questions may not be drawn yet.
  A case that needs its own rows at a known place, run alone and first,
  filters the list to their kind and waits for the fleet's own rows of that
  kind before it measures anything.

**The cases the reviews' fixes owe, by number.** The two reviews of the
whole branch, and the merge that joined their fixes to the end-to-end
specs, left a list of forty-nine end-to-end cases: one for each rule of the
fixes whose deciding input is read off a page. The coordinator ruled where
each goes (the pre-flight ruling A7), and this is the list, kept here since
the phase's own ledger is not tracked. `Built` names the test that holds
the case, which has its row in a table above: the closing pass built
thirteen of them (1 to 5, 15 to 18, 20, 24, 25 and 27), Task 34 one (48),
and the phase's last fix round the three that were owed before this branch
is merged into the first-use line (6, 7 and the focus half of 14), whose
deciding input is read off the page and whose refusing branch nothing else
ran. `W7` is the parity pass, which takes the case; until then its rule is
held by its unit tests in core. The parity pass's Task 11 built the first of
those, case 8, and its Task 31 the cases 9 to 13, 46 and 49, and what case
14 still owed. Each of Task 31's passed as it was written and was then seen
to fail once with its rule taken out of the client in a scratch change,
which its row names; the rule was put back. Its Task 32 built the cases 19,
21 to 23, 38 and 39, and what the cases 18, 20 and 24 still owed, each seen
in the same two ways, the failing run in `chromium-desktop` and, for a
phone's case, in `chromium-phone`. And, of no number, what the ruling D16
of W3 left to a browser, Done for now by a swipe on a chat's row
(`aSwipeOnAChatsRowIsDoneForNow` of `e2e/chat.spec.ts`), which fails, the
trailing edge's buttons then Mark read and Chat, with a chat's trailing
edge made Mark read again (`rowActions` of
`src/core/stream/rowActions.ts`). Its Task 33 built the cases 26, 28 to 30,
33, 35, 36, 44, 45 and 47, each seen in the same two ways, the failing run
in `chromium-desktop` and, for the phone's half of case 33, for case 36 and
for case 44, in `chromium-phone`; and, of no number, the review's N15, the
depth of a new item's context in the time log
(`aNewItemsDepthStartsAtItsOwn` of `e2e/item.spec.ts`), which fails, the
second item logged at 100, with the context's scroller no longer its item's
own (its key, in `src/ui/item/ItemScreen.tsx`). Case 29 found a rule
missing, the row of the item under its own pane, which was written with it
(below, in the table). Its Task 34 built the cases 31, 32, 34 and 37, each
seen in the same two ways, the failing run in `chromium-desktop`; and, of
no number, what W3 and W4 left to a browser, the bottom's wait and a
detail's under the stopped clock
(`aChipAndAPinnedOptionTakeNoTapForTheSettleTimeAfterTheBottomChanged` of
`e2e/chat.spec.ts` and
`aDetailsOptionAndDigestTakeNoTapForTheSettleTimeAfterThePanelsChanged` of
`e2e/fleet-detail.spec.ts`, with the one second of
`aDoubleClickOnALowRowOpensItsDetailAndNoChat` read from that clock), and
the dashboard's row 11, its receipts on a steward's detail
(`sentThenAppliedShowsOnAStewardsDetailPanel` of `e2e/zz-steward.spec.ts`).
With the bottom's clock made to wait for nothing (`waits` of
`src/core/chat/still.ts`) the three of the waits fail, seen in
`chromium-phone`: the chip's tap sends its word, the option's tap on the
detail writes, and the foot's Chat is drawn free at once. With a settled
bar reading no receipt (`settledLine` of `src/core/item/answerBar.ts`) the
row's case fails, the panel reading hera's line of the answered question
with no `Sent` before it. Two things these cases met of the page, neither
of them a write, are said where the waits are (above, "The waits a spec
respects"): what an idle page asked after its purge, which was not the
plan's value and is mended in the item's screen, so that cases 34 and 37
hold the plan's; and a finger's tap on a control that is drawn waiting,
which ended John's writing, was not mended there and was stated as built
by the case that met it, until the fix wave's Task 55 mended it and
turned that case. Its Task 35 built the cases 40 to 43, the last of the
forty-nine, each seen in the same two ways, the failing run in
`chromium-desktop` and, for case 40, in `chromium-phone` too. Each of the
two-window cases keeps one window cut off while the other finds hera, by a
route of that page's own beside goOffline's, which is its whole
context's; and case 42 found that Task 10's `lose` alone could not stage
it, since a request that `lose` answers reaches hera in no form (its row,
below). With them that task mended three cases of the handover, which
could pass for the order in which the send and the page's learning
happened to fall (above, "The send that waited is made anew once the page
has learned"), took the one tolerated 429 out of the pane's two-window
test (below, "What a tab cannot know is another window's read"), and
measured W4's m25 (below, "A tab that comes to the front, measured").

Six more cases of that last round are of no number: they hold its own
rulings. `theUndoStripMovesNoRowWhateverBecomesOfIt` and
`theNoticeLineMovesNoRowAsItComesAndGoes` hold Q25, and
`aSwipeBegunInsideTheListsSettleTimeSendsNothing` holds Q26 with the
closing review's n6, the swipe released inside the list's settle time, on
a phone; `aRowOfSevenOptionsHasTheButtonsOfARowOfThreeAndOpensAtItsStart`
holds Q27; `theListsHeadingAndItsFreshnessLineKeepToOneLineAndMoveNoRow`
holds Q28; and `theUndoStripMovesNoOptionWhileTheItemsContextIsBehind`
holds Q29.

**The whole runs.** Every spec has run green by itself, in the four
projects, each run on a gateway and a fleet of its own. One whole
`npm run e2e`, in the four projects on one carried gateway and fleet, is
the coordinator's to make, and W2's was made on 2026-11-18, at the merged
first-use tree (`work/web-first-use` e6a5880, which holds `work/web-app`
66d0322): 485 passed, none failed and 75 were skipped, in 73 minutes. A
first whole run the same day, at 3d705d9, ended with 479 passed and 2
failed: the digit's case, which showed a real fault one frame wide, the
panel's opener taking the focus back after a key had moved it (mended in
66d0322; above, "A J in the frame after a panel shut lost the focus"), and
spike S2's two keepalives in a row, not reproduced since (above, "Two
keepalives in a row need 30 s with no frame"). The breaker's
reading was taken at neither run's end. What this section says of how many
lines a pane is typed in a whole run is still read from the specs, and was
counted in no run: it is an estimate, as are the counts of typed operations
under W3, W4 and W5 below. The parity pass's acceptance run counted none
either, no file of a run holding such a count (the parity plan's decision
18); what it shows of them is the breaker's reading at its end, `not
tripped` (below, "Acceptance run"). W3's own whole run is the coordinator's
again, after that phase's last task (below, "A whole run with W3 in it"). So
is W4's, after its last task (below, "A whole run with W4 in it"), and W5's,
of which one was made between that phase's two halves (below, "A whole run
with W5 in it").

| No. | The case | Where it went |
|---|---|---|
| 1 | An item opened from the list, by J and Return and by a click at 1,440, an answer armed, Return with the focus on the list's row: one POST, by the path `keyboard`, of the armed option | Built: `returnConfirmsTheArmedAnswerWhereverTheFocusIs` (dialog) |
| 2 | The focus tabbed onto another option's button, N arms, Return sends the armed option | Built: the same test |
| 3 | Return held with its repeats on a row's More and on the item's More: no POST, the menu open, nothing pressed in it | Built: `aReturnHeldOnMoreOpensItsMenuAndPressesNothing` (stream) |
| 4 | The steward's letter sheet: a letter chosen by a click and by the keyboard, Cmd-Return or Ctrl-Return without touching the field and from the condition's field: one answer, with the letter chosen | Built: `theSendKeySendsTheLetterSheetOnceWhereverTheFocusIs` (zz-steward) |
| 5 | Cmd-Return in the Reply's field sends exactly one POST | Built: `row13TheKeys` (dialog) |
| 6 | J, the selected row wheeled out of view, `1` sends nothing and brings the row back; the second `1` answers | Built, by the last fix round: `aDigitWritesFromTheStreamOnlyWithTheFocusInTheSelectedRowAndTheRowInView` (stream) |
| 7 | J, Tab to the next row, `1`: nothing goes to the first row; with the focus on Filter, `1` only selects | Built, by the last fix round: the same test |
| 8 | The gallery: a hovered row that is not selected has no fill on its control | Built, by W7's Task 11: `aHoveredRowThatIsNotSelectedHasNoFillOnItsControl` (gallery), in the two desktop projects and both themes; with the row's exception taken out of `base.css` it fails, the control then drawn in the selected row's fill |
| 9 | Y arms, Escape leaves the item with nothing armed and no request; a second Escape goes back | Built, by W7's Task 31: `yArmsAndEscapeDisarmsWithNoRequestAndASecondEscapeGoesBack` (dialog), in the two desktop projects; with the armed answer's letting go taken out of Escape's order (`itemKey` of `src/ui/keys.ts`) it fails, the first Escape going back |
| 10 | A row selected by J with its menu, the filter's panel or the review open: a digit, Y and E send nothing; after Escape the digit answers | Built, by W7's Task 31: `aRowUnderItsMenuTheFiltersPanelOrTheReviewTakesNoAnsweringKey` (stream), in the two desktop projects; with the key map made to read no open sheet (`keyAction` of `src/core/app/keyMap.ts`) it fails, Y under the review opening the row's item |
| 11 | More options or Drop's confirmation open: a digit and E send nothing; Escape closes the sheet and leaves the item | Built, by W7's Task 31: `underMoreOptionsAndUnderDropsConfirmationADigitAndESendNothing`, a test of that name in each of two specs, More options' in `states` and Drop's confirmation's in `zz-steward`, in the two desktop projects; with the same change of the key map each fails, the digit answering under its sheet |
| 12 | The pane pushed over an item: a digit, Y and E send nothing and J moves nothing; Escape closes it and the same item shows | Built, by W7's Task 31: `underAPaneADigitYAndESendNothingAndJMovesNothing` (pane), in the two desktop projects. J is the list's beside the pane from 700 (below, "Keys, since the parity pass's Task 25"): what the case holds of it is that nothing of the item moves, neither its pass nor the row that reads as selected. With a pane on top no longer in front and the item's screen taking its keys under a screen pushed over it (`frontOf` and `takesItsKeys` of `src/ui/keys.ts`) it fails, J moving the pass; the digit, Y and E write nothing even then, since the item's model refuses its writes under a cover |
| 13 | From 700, the list's filter or a row's menu left open, Reply opened by the keyboard: Cmd-Return sends the Reply; Escape closes the item's sheet, then the list's panel, then leaves | Built, by W7's Task 31: `aListsPanelLeftOpenUnderAReply` (dialog), in the two desktop projects, at 1,440 and at 800 wide, with the filter's panel; a row's menu left open is the same rule of `frontOf` and has no case of its own. The Reply is opened by Return on its button: under the list's open panel R reaches no screen, which the case holds too. With an item's own sheet no longer in front of the list's panel (`frontOf` of `src/ui/keys.ts`) it fails, the send key sending nothing |
| 14 | Drop's confirmation opens with the focus on Cancel and Return does not drop; a closed sheet returns the focus to its opener; More options opens with the focus on its close control and Return sends nothing | Built, by the last fix round, the focus with which the two open, and Return there: `dropsConfirmationOpensOnCancelAndReturnThereDropsNothing` (zz-steward) and `moreOptionsOpensOnItsCloseControlAndReturnThereSendsNothing` (states). And, by W7's Task 31, the focus returned to a closed sheet's opener, in the two tests of case 11: More options' to its own button, and Drop's confirmation's to the item's More. With the opener's focus taken out of `src/ui/item/Sheet.tsx` the Drop half fails, seen in Chromium, and the More options half fails in WebKit and passes in Chromium, where the engine itself gives the focus back to the button that a click left it on |
| 15 | A double click on the first row's answer: one POST, and the second item unanswered; the same for Mark read | Built: `aSecondPressAnswersNoRowThatMovedUp` (stream): the first row leaves at the press (J100), and the row that moves up under the second click takes nothing |
| 16 | A single click on the row that moved up, inside the list's settle time: nothing, its button disabled and busy; after that time and a move of the pointer it answers | Built: the same test |
| 17 | The pointer at rest after the first row's answer: a click on the second row's button sends nothing even after the settle time; after a move it answers | Built: the same test |
| 18 | The fixture's menu replaced under a pointer at rest: no POST, the open row menu shut, a digit nothing until J or K and the changed row's settle time; then the answer carries the new digest | Built: `aQuestionChangedUnderAPointerLeavesItsRowAsItWasAndItsNewRowIsAnsweredAsItReads` (stream). And, by W7's Task 32, the digit that answers again only after J or K, in the same test: after the settle time a digit pressed twice writes nothing, no row being selected, and once J has selected the row again the digit answers it, by the path `keyboard`, under the changed version's digest. With the selection kept through a change (`follow` of `src/core/stream/selection.ts`), and the test's two assertions that no row is selected set aside, it fails at that digit, which answers |
| 19 | A row's button, key and swipe on an item hera changed before the page drew it: 409 `item_changed`, with the digest of the row as drawn | Built, by W7's Task 32: `aRowsButtonKeyAndSwipeCarryTheDigestOfTheRowAsDrawn` (digest), the key and the button in the two desktop projects and the swipe in the two phone projects. The item is given to the page with hera's own served digest left on it, so that an answer which sent the served digest back would be taken: with the answer made to carry it (`answer` of `src/core/item/answerFlow.ts`) it fails, hera answering 202 |
| 20 | A Positron row whose text arrives under a pointer at rest: a click where Open stood, inside the settle time, answers nothing, and a digit only selects | Built: `aPositronRowsAnswersTakeNoPressAimedAtItsOpen` (stream), which since J82 was `aPositronRowsAnswersTakeNoPressAimedAtTheRowUnderItNorDoesThatRowWhereItComesToStand` and since J100 is `aPositronRowsTextComesIntoItsRowAndEveryRowWaitsItsSettleTime`: a Positron row comes at the list's end once it has been waited for, of its first line alone, its text comes into it where it stands, and every row that stays is held while it grows. And, by W7's Task 32, the digit that only selects, in the same test, on the row selected and with the focus |
| 21 | The answer's response delayed: the row's write buttons are disabled and busy until it lands | Built, by W7's Task 32: `aDelayedAnswerKeepsTheRowsButtonsBusyUntilItLands` (stream), in the two desktop projects. An answer's row leaves the list at the press, as Mark read's does, so the wait is seen on the one write that leaves its row standing, Chat, held back on its way; and the answer held back is held to what stands then, no row of it, and the strip with its Undo and the bar that stands from the tap. With a write under way no longer read by the row's controls (`waits` of `src/core/stream/rowWrites.ts`) it fails, the four buttons drawn live |
| 22 | A row answered from its menu and refused comes back with no menu open and the focus unmoved | Built, by W7's Task 32: `aRowRefusedFromItsMenuComesBackWithNoMenuOpenAndTheFocusUnmoved` (stream), in the two desktop projects. Two rules hold it, either of them enough: the press shuts the menu (`act` of `src/ui/stream/StreamScreen.tsx`), and a menu whose row is not drawn is let go of for good (`drawn` of `src/core/stream/over.ts`). With both taken out, the menu only hidden while its row is away, it fails, a menu open again on the row that came back |
| 23 | The context menu on a section's header, then an arrival: no pill; the window's blur with a pointer down lets the list go | Built, by W7's Task 32: `theContextMenuOnARunsHeaderHoldsNoArrival` and `aBlurWithAPointerDownHoldsNoArrival` (stream), in the two desktop projects. Since J91 (2026-12-01) the list holds no arrival, pointer or none, so neither case turns on the lift any more: each holds that the arrival comes at the list's end, under `NEW`, with no pill and no row that stood moved |
| 24 | The first drawing of an item (a phone's double tap on a row that stands where its options will: a low row until J121, a high one since) and a move of the pass: the options disabled and busy, a tap then sends nothing; once the item's wait is over one tap answers | Built: `anItemJustDrawnTakesNoTapUntilItsWaitIsOver` (item), which taps the option's own point at once after the first drawing. And, by W7's Task 32, the literal double tap, on a low row then and on a high row since J121 stood the options near the pane's head: `aDoubleTapOnAHighRowAnswersNothing` (item), in the two phone projects. With the item's wait made nothing (`SETTLE_MS` of `src/core/settle.ts`) it fails, the second tap answering |
| 25 | A key at once after J, and at once after Show new version, sends nothing; after the item's wait it answers | Built: `aKeyAtOnceAfterTheScreenChangedAnswersNothing` (item) |
| 26 | A sheet open when the stream moves the screen to another item is not drawn over it and does not reopen when the first returns | Since J104 no move of the stream's comes under an open sheet: a refusal no longer brings the pass back, and a sheet is a modal dialog, under which neither the strip's Undo nor a row is pressed. The rule that a sheet is its item's is held by `aSheetGoesWithItsItemAndDoesNotComeBackWithIt` of `test/core/item/screenModel.test.ts`; in the browser `aRefusedAnswerHeWentOnFromLeavesTheItemHeIsOnAndItsSheetAsTheyAre` (item), in the four projects, holds what a refusal does now: an answer's call held by the test while the Reply of the item the screen went on to is opened, and then refused in hera's own form, which moves neither the screen nor the sheet |
| 27 | The steward's letter with a condition, Send: the next item shows and the time log has `answered` with the letter and the path `screen`; a refused Send (409, 422) keeps the sheet, the letter, the condition and the line | Built: `aLettersSendGoesOnAndARefusedSendKeepsItsSheet` (zz-steward), with the 409. The 422 is struck: the page refuses such a condition before it sends |
| 28 | A held Reply moves on and is logged answered; a held No, then chat pushes the chat and leaves one answered record | Built, by W7's Task 33: `aHeldReplyGoesOnAndIsLoggedAnswered` and `aHeldNoThenChatPushesTheChatAndLeavesOneAnsweredRecord` (dialog), in the four projects, the time log read from everything the page keeps (`dump`). The second reads the router copy's capability and holds either way: under the director's corrected line, which every run since has used, it is the branch without No, then chat that runs, and the branch with it was written from the row 6 test and has not been run. With the item of a held Reply no longer closed as answered (`sheetEnded` of `src/core/item/screenModel.ts`) the first fails, the log holding no record of the item |
| 29 | Open A, J to B, click A's row: A shows; Open pane from A's row menu while A shows opens the pane | Built, by W7's Task 33: `aRowOfAnItemBehindThePassShowsItAndItsMenuOpensThePane` (stream), in the two desktop projects, at 1,440 and at 800 wide. Since the entry follows the pass (J56) the row of the item behind the pass is a new entry, which the case holds. And the case found the other half of the W2 review's N1: the row of the item under its own pane was dead, its open writing nothing at the path already shown. That open is the way back to the item now, as a panel's title over its own item is since X10 (`listStep` of `src/core/app/routes.ts`, with its unit test `anOpenFromTheListOfTheItemUnderAScreenPushedOverItIsTheWayBack`), the history no longer for it; without that rule, as the case first ran, it fails, the pane still in front after the click |
| 30 | From 700, Open pane from a row's menu while that item's pane is in front: no second entry, one Back returns | Built, by W7's Task 33: `openPaneTwiceFromARowsMenuIsOneEntry` (stream), in the two desktop projects. With the screen in front made an entry again (`pushStep` of `src/core/app/routes.ts`) it fails, the history one entry longer after the second Open pane |
| 31 | A letter and a condition chosen, the browser's Back, Reply again: both there; on a Positron steward question, gone after the page was hidden | Built, by W7's Task 34, the personal half: `aLetterAndAConditionOutliveTheBrowsersBack` (zz-steward), in `chromium-desktop` alone, on a question the steward asks again. With nothing found of what is kept of a letter sheet (`of` of `KeptLetters`, `src/core/item/sheets.ts`) it fails, Reply opening with no letter chosen. The Positron half is held in Vitest, `aPositronItemsKeptWordsGoAtThePurge` of `test/core/item/sheets.test.ts`, and has no browser case: the fixture fleet cannot ask a steward's question on a Positron session. Its steward's session is of the group `conductor`, and a question declared for `dev-positron` (`dev-fleet declare`) is an `ask:` item, which has no Reply at all (C8.12; `gateway/agent_inbox/shape/declared.py`), so no letter sheet opens on it: the letters travel by a Reply via `steward-condition`, which the steward's shaper alone serves (`shape/steward.py`) |
| 32 | A letter chosen with a condition, the item left, the question changed under the same letters: Reply opens with no letter, the condition kept, and Send waits | Built, by W7's Task 34: `aLetterChosenOnAQuestionThatChangedIsNotKept` (zz-steward), in `chromium-desktop` alone, on a question the steward asks again, which the test changes under its item on its way to the page: another ask, a higher `rev`, and the digest that is that version's own. With a kept letter given back whatever digest the version on screen was served under (the sheet's opening, `ConditionSheet` of `src/core/item/sheets.ts`) it fails, Reply opening with the letter A chosen |
| 33 | The cover with a Reply sheet, More options, the review and the phone's filter open: hidden, no dialog is open; shown, none reopens, and the Reply's text is there when it is opened again | Built, by W7's Task 33: `theCoverShutsEveryDialogAndNoneReopens`, a test of that name in each of two specs, in the four projects: the Reply's sheet and More options in `item`, and the review and the phone's filter in `stream`. A row's menu and, from 700, the filter's panel are no modal dialog: the cover lies over each as over the rest of the page; the panel is in the page under it and stands open as John left it once the page is shown, and a row's menu, since J91, goes with the drawing of the list it was of, the list being opened anew when the page is shown, which the stream's test reads in the two desktop projects. With the root's cover no longer told to the item's record (`src/ui/item/ItemScreen.tsx`) the item's test fails, and with a sheet over the list kept under the cover (`drawn` of `src/core/stream/over.ts`) the stream's, the review's in a desktop project and the filter's on a phone, each with a dialog open under the cover |
| 34 | A Reply sheet on a Positron item with text typed is gone after the page was hidden, and after the idle purge | Built, by W7's Task 34: `aPositronReplysTextIsGoneAfterAHiddenPageAndAfterTheIdlePurge` (positron), in the four projects. No Positron item of the fleet has a Reply, so the declared question, read whole, is served with a router's Reply beside what hera said of it, and nothing is sent from its sheet. Two rules hold it, and each was taken out by itself: with the flow's Positron drafts kept through a purge (`purge` of `src/core/app/session.ts`) it fails after the hidden page, the Reply opened again holding the words; and with a Positron item's sheet no longer let go at a purge (`ItemOver` of `src/core/item/over.ts`) it fails after the ten idle minutes, the sheet standing on the idle page |
| 35 | `/item/<tag>` cold: the item's way back, Escape and Review land on `/stream` in the same entry; an item opened from a row goes back by the browser's Back, through a reload too | Built, by W7's Task 33: `aColdItemGoesBackToTheStreamInItsOwnEntry` (item), in the four projects: the way back everywhere, and Escape and Review in the two desktop projects, where the list beside the cold item holds the pass to the polls by its filter (on a phone a cold item's pass is unfiltered and comes to a chat that waits for a reply, whose screen offers no way on that writes nothing). The same entry is held by `history.length` and by a mark on the window that a load of the page would lose. And, since the entry follows the pass (J56), a reload after J, or after the down chevron on a phone, shows the item the pass moved to. With every entry's way back made the browser's own (`wayBack` of `src/core/app/routes.ts`) it fails at the cold item's way back, the page gone to the entry before |
| 36 | Phone, the thirtieth row opened, Back: the row in view and selected, its shut group opened; a touch clears the mark | Built, by W7's Task 33: `theThirtiethRowIsInViewAndSelectedAfterBack` (stream), in the two phone projects. The thirty rows are notices of a host out of reach, made as `longStream` makes its own and joined with that host down, so that they stand under a group, which `longStream`'s rows, items of hera, do not; the stream's opening is held, since its first frames are hera's own health. With no place owed (`ReturnPlace` of `src/core/stream/screen.ts`) it fails, the group shut after Back |
| 37 | After the idle purge a key alone brings a Positron item's text back | Built, by W7's Task 34: `afterTheIdlePurgeAKeyAloneBringsAPositronItemsTextBack` (positron), in the two desktop projects, by the parity plan's decision 12: the ten minutes are the page's clock's, and the read that the key brings is answered by the test with the body hera served for it before. The key is R, which opens nothing on an item with no Reply. With a key no longer told to the item's screen as John's input (`itemKey` of `src/ui/keys.ts`) it fails, the bar reading `Positron item` still after the key. The plan's `the page asks nothing` was not what the idle page did: it read the personal item next in its pass once more. The item's screen is mended in the same task, with its unit tests first (above, "The waits a spec respects": an idle page reads no item whole), and with the mend taken out the case fails on that one read, as case 34 does |
| 38 | Chat from a row with hera delayed, another row or Settings opened meanwhile: no chat pushed | Built, by W7's Task 32: `chatFromARowWithHeraDelayedPushesNoChatOnceHeLeft` (chat), in the four projects. With the push no longer asked where the page stands (`stillWhere` of `src/core/stream/screen.ts`) it fails, the chat pushed over the item that was opened meanwhile |
| 39 | From 700, an answer held, the list's filter opened: the strip's Undo brings the item back | Built, by W7's Task 32: `theStripsUndoBringsTheItemBackWhileTheFilterIsOpen` (item), in the two desktop projects. The deciding press is Return on the strip's Undo, the filter's panel standing open: a click's pointer, coming down outside the panel, shuts it first. With the strip's Undo given to the screen in front (`undoTaker` of `src/ui/keys.ts`) it fails, the hold cancelled and the pass left where it stood |
| 40 | Two old answers, a double tap on Discard at a phone's width and at 700: one remains each time; the same for Send, one POST | Built, by W7's Task 35: `aDoubleTapOnDiscardAndOnSendTakesOneEach` (outbox), in the four projects: at the phone's 390, where the sheet stands at the window's foot and the entry above takes the tapped one's place, and from 700 in the desktop projects, their window set 700 wide, where it is a dialog near the window's top and the entry below does. The two taps are at one point, the second once the list is drawn anew, under the page's stopped clock. With the sheet no longer waiting after its list was drawn anew (`#during` of `src/core/stream/review.ts`) it fails, seen in `chromium-desktop` and in `chromium-phone`: the neighbour's Discard stands where the first tap landed, live |
| 41 | The review closed while a Send is out and the filter opened: the late reading closes nothing | Built, by W7's Task 35: `aLateReadingClosesNothing` (outbox), in the four projects, the Send's POST held back on its way to hera (`holdBack`) while the review is closed by its Done and the filter opened. With a review that has gone no longer stopped before its close (`gone`, read in `#during` of `src/core/stream/review.ts`) it fails, the filter shut once hera has answered |
| 42 | Two windows: an answer queued offline in one, its send by the second lost at the proxy (502) with the entry kept, then Undo in the first: never `undone`, and the DELETE goes once the hold is seen | Built, by W7's Task 35: `anAnswerWhoseSendTheOtherWindowLostIsNeverCalledUndone` (tabs), in the four projects. The loss is a proxy's in full: hera is handed the request and takes it, by a route of the test's own before `lose`, and the page is answered `lose`'s 502; `lose` alone hands hera nothing, and no hold would ever be seen. `undone` is no word of the page: what it shows of an Undo that is not done is the strip's `Offline`, the question's row away from 700, and no DELETE until its sync names the hold. With an entry taken out read as unsent whatever its mark (`take` of `src/core/store/outbox.ts`) it fails, the strip never reading `Offline` |
| 43 | Undo of a queued answer while another window's flush of another entry is held at the gateway: undone at once, no request for it | Built, by W7's Task 35: `anUndoOfAQueuedAnswerIsUndoneAtOnceWhileAnotherEntrysFlushIsHeld` (tabs), in the four projects, the other entry's POST held back on its way to hera (`holdBack`) under the lock `outbox`. With the Undo's taking made to wait for that lock (`undo` of `src/core/item/answerFlow.ts`) it fails, the entry still in the outbox while the other's flush is held |
| 44 | An item whose update cannot be read twice, with a whole copy read between: the bar needs the pane, a tap sends nothing | Built, by W7's Task 33: `anItemWhoseUpdateCannotBeReadTwiceNeedsThePane` (states), in the four projects. Each update is one event that the test joins to a sync, as `join` joins an item's, which names `dev-menu`'s question and cannot be read; and each of those syncs follows the end of the page's stream, which the test ends (`streamsCanBeEnded` of the spec), and not a hidden page, which lets its whole copies go by itself and would show the rule by a purge alone. With the marks no longer heeded (`#heedMarks` of `src/core/item/screenModel.ts`) it fails after the second update, the copy read between the two still shown with its options |
| 45 | A session fault while the engine is live: the freshness line reads the reload line | Built, by W7's Task 33: `aFaultWhileLiveReadsTheReloadLine` (look), in the four projects, by `provokeFault`: the first segment reads the reload line under the state `live`, through the line's tick, on Health and on the stream, until a reload. With the `internal` fault's line no longer said while live (`connectionSegment` of `src/core/stream/freshness.ts`) it fails, the line reading `Live` |
| 46 | A chat's item-screen menu has no Not a question | Built, by W7's Task 31: `noMenuOfAChatOffersNotAQuestion` (chat), in the two desktop projects. A chat has had no item-screen menu since W3, its own screen standing in the item's place, so the case reads the two menus a chat has, its row's in the stream and its bar's More, and holds that the chat's screen draws no `item-menu`. With the entry added to both (`rowActions` of `src/core/stream/rowActions.ts`, `src/ui/chat/ChatBar.tsx`) it fails, naming both |
| 47 | `[](<https://a.example>)` in a context draws no anchor | Built, by W7's Task 33: the hostile context of `aHostileContextDrawsOnlyTheElementsTheParserNames` and of `aHostileTitleReasonAndLastResponseAreDrawnAsText` (hostile) gained that line and a link whose label is a zero-width space alone, in the four projects: each is drawn as its characters and the anchors are the three still. With a label that has nothing to read made a link again (rule 4 of `src/core/markdown/inline.ts`) both fail, a fourth anchor drawn, the zero-width label's; the empty label's address, in its angle brackets, is refused by the link rule even then |
| 48 | After Mark read on a Positron row and a hidden page, the stream's screen holds no Positron text | Built: `afterMarkReadAndAHiddenPageTheStreamHoldsNoPositronText` (positron), by Task 34 |
| 49 | An item's menu open, the page hidden or the pane pushed, then shown: no menu is open and a digit answers | Built, by W7's Task 31: `anItemsMenuIsShutByAHiddenPageAndByAPaneAndADigitThenAnswers` (item), in the two desktop projects; with the menu kept under a cover (`drawn` of `src/core/item/over.ts`) it fails after the hidden page, and with a pushed screen's cover kept from that record (`src/ui/item/ItemScreen.tsx`) after the pane |

**The gateway's limit by address.** Every test of a run comes from one
address. A gateway gives an address 300 requests a minute with bursts of 60
(`gateway/README.md`, "Limits"); a request beyond them is answered 429, and a
page that was loaded then is hera's refusal as text and no page of the client.
**The run's own gateway is given ten times that**: the setup writes
`address_per_minute = 3000` into its `gateway.toml`, a key that the
development gateway alone reads, a whole number from 60 to 6,000 with bursts
of a fifth of it, here 600, and that production's configuration refuses by
its name (the contracts' C3.1 and C4.6). At 300 the loads of a run kept
1,500 ms apart, in a suite that runs past an hour; that the limit holds
at 300, and at the number it is given, is the gateway's own pytest's to
prove (`test_addresses_have_a_bucket_each_of_300_a_minute_bursts_of_60` and
`test_the_address_limit_is_the_number_it_is_given` of
`gateway/tests/test_limits.py`,
`test_requests_per_address_are_limited_before_any_signature` of
`test_app.py`), and no spec asserts on it.
A load of the page is six requests at the most. A spec that loads the page
many times in a row calls `paced(page)` of `e2e/fixtures.ts` before each load,
a `goto` or a `reload`, as `e2e/policy.spec.ts` and
`e2e/spikes/s4-policy.spec.ts` do: it waits until 150 ms have passed since
the last load, in which the address earns 7.5 requests. That clock is one
for the run's one worker and lives in the fixtures alone, so no spec keeps
an interval or a clock of its own. Every load
of a page in a profile of the fixtures moves it, paced or not, in whichever
spec, the pairing of the worker's profile among them. A load that is not paced
waits for nothing, and a context that a spec launches itself is not seen.
The first load of a profile whose pages may register the worker costs more
than six requests, since the worker installs then and its install asks for
the build's list, the index and every file of the list: that load moves the
clock on by another 300 ms, in which the address earns fifteen requests, and
`pairIn`'s own load is a paced one, so a spec that pairs profile after
profile under the worker keeps inside the limit by that alone (the proof of
W5's harness, which pairs four in a row, was answered 429 at production's
number before it did). What the limit by address does not loosen is each
device's own: 600 signed requests a minute with bursts of 120, 30 reads of
an item a minute, and the other paced reads (`gateway/README.md`, "Limits"),
which a spec that reloads one device's page many times in a row still
meets. One of them is paced since the fix wave's Task 56, the pages of the
history: hera gives a device ten at once and one more every 6 s, and a
showing of the History reads one page on a new fleet and up to five late in
a whole run, whose every item left the stream today. A spec that shows the
History from one freshly loaded document after another on the worker's one
device calls `historyPaced(page)` of `e2e/fixtures.ts` before each such
showing, a load at `/history` or a press of its entry: it waits until the
page's context has asked for fewer than five pages of the history in the
last minute, by the fixtures' own record of what each context asked, and
moves the test's limit on by what it waited. `e2e/policy.spec.ts` calls it
(its case `theUrlTheTitleAndTheStateHoldNoWord` was answered 429 for two
pages in `chromium-phone` in the whole run of 2026-11-27, behind the sweeps
of `e2e/look.spec.ts`), and so does the row `history` of `SCREENS`, for every
sweep of `e2e/look.spec.ts` and `e2e/parity.spec.ts`. Alone, a spec never
waits for it: with a threshold of one in place of five, planted and put
back, the policy's case waited 59 s before each of its two showings and
passed. The
fixtures also hold what more than one spec needs of the policy's trials: the
waits (`LIVE_WAIT_MS`, `WORKER_WAIT_MS`), the markup sink given a string
(`assignMarkup`), and the guard's reports awaited and taken out
(`takeViolations`, `SINK_REFUSED`).

**The History's pages, on every way to it.** Since the whole run of 2026-11-28
every shared way to the History waits by `historyPaced`: `openHistory` of
`e2e/support/appPage.ts`, by which every other spec presses the entry, and the
press of the entry in
`theCurrentRootIsNamedAndFocusGoesToTheHeadingOnlyWhenWide` of
`e2e/look.spec.ts`, on the device that file's sweeps show the History on. In
that run `theNewScreensGoUnderTheCoverAndASearchsWordsGoWithIt` of
`e2e/offline.spec.ts` was answered 429 in `chromium-desktop`, on a device of
its own. It shows the History, searches it, has the page hidden, which purges
the History, and shown again; with more than 400 items gone from the stream
that day each showing read five pages, and the two with the search were eleven
pages inside two seconds. hera's answer asked for a wait of 5 s, so the page
it refused came between 1 s and 2 s after the device's first, and that page's
cursor named the 400th item back, which had left the stream four hours before:
the fifth page of the second showing. The case now calls `historyPaced` under
the cover, before the page is shown again, and holds that the History read
nothing meanwhile. What spends a device's ten pages is a showing in a new
document, and a showing after a purge: in one document the History reads again
by itself only 60 s after its last read began, which hera's pace has earned
back by then. So a spec that comes to the History by a key, or again and again
in one document on a device of its own, needs no pace (`e2e/keys.spec.ts`),
nor does one showing with one search; and the two cases of
`e2e/history.spec.ts` that load or purge behind a search wait out what they
count themselves (`PAGES_AT_ONCE`, `PAGE_EARNED_MS`). Seen on 2026-11-28 in
`chromium-desktop`, each change planted and put back. With eight more showings
after a purge planted into the offline spec's case, and no pace, the eleventh
read was answered 429 (`wait 4 s`) and the guard failed the case in the whole
run's own words; with the pace the case waited 59,987 ms under the cover and
passed. With a threshold of one, `markUnreadPutsTheItemBackInItsRun` and
`aSearchLeftByTheNavigationIsNotKept` of `e2e/history.spec.ts` waited 45 s and
59 s before their second showing, and
`row9AMenuAnsweredInThePaneLeavesByThatLine` of `e2e/phase2d.spec.ts` waited
17 s behind row 6 on the worker's device, and each passed. A second showing in
one document within the minute waits here and then reads its five pages, the
model's own minute since its last read having run out by the wait's end: late
in a whole run those two cases of the history's spec are up to a minute longer
each. One thing is not paced: the pages after a showing's five, which the
control at the list's end asks for by itself as it comes into view, once a
day's history is longer than five pages, 500 items; the whole run of
2026-11-28 had more than 400 by its last half hour. `e2e/history.spec.ts` asks
for them one every 6 s (`untilTheDayIsWhole`), and no other spec brings that
control into view on purpose; a sweep that did, by its round of Tab or by a
shot of the whole list, would ask for one more page each time.

## The look

The look of the client (`docs/superpowers/specs/2026-11-17-agent-inbox-web-look-and-feel.md`)
is the tokens of `src/styles/tokens.css`, the classes of `src/styles/base.css`
and `chat.css`, and the components under `src/ui/look`. What can be said of
it without a browser is said by the unit tests under `test/policy` (the
tokens' contrast from a declared table, the sheets' pinned declarations, the
scans). What only a browser can say is measured on the gallery, in WebKit and
in Chromium, by `e2e/gallery.spec.ts`, and on the app's own screens by
`e2e/look.spec.ts`: every screen, since the parity pass (W7's Task 11),
and not the roots alone. That spec holds one state of the freshness line
that no screen of the fleet's reaches, too (case 45 of the reviews' list,
by the parity pass's Task 33): `aFaultWhileLiveReadsTheReloadLine`, in the
four projects, on a device of the test's own whose pages can be made to
fault (`armFaults`). The line reads `Live`; a fault of the page's own is
raised while hera is heard (`provokeFault`); and the line's first segment
reads `This page stopped on an error. Reload it.` under the state `live`,
still the link to Health, through its tick, on Health and back on the
stream, until a reload, after which it reads `Live` again. The page's one
report of the fault is taken out of the guard.

**The gallery** (`e2e/gallery/`) is a page of the tests' own: one entry of
`states.tsx` for each state of each component, drawn by the app's own
components over the app's own sheets, with fixture text and no word of a real
session. With no query the page draws a section for every state that is not
marked `page`; with `?state=<id>` it draws that state alone, a `page` state
as the whole viewport (the frame, the navigation, a sheet, the pane);
`?theme=light` or `dark` sets the theme as the app does. After its main
element the page always draws its index, a hidden list of every state's id,
component and whether it is a page, so that a spec learns the states from
the page and imports nothing of the gallery.

**The later screens have states too** (W7's Task 11): a session's detail, a
steward's and a topic (`detail-session`, `detail-steward`, `detail-topic`),
the inspector (`inspector-shown`), the key map's sheet (`key-map-sheet`) and
the command palette (`palette-sheet`), each a `page` state drawn by the
screen's own component that calls no hook (`SessionDetailDrawn`,
`StewardDetailDrawn`, `TopicScreenDrawn`, `InspectorDrawn`, `KeyHelp`,
`PaletteView`) of fixture values in core's own shapes; the key map's is
core's own help, asked of the key map, so the gallery holds no list of keys.
For them the gallery's page loads three sheets of the app's screens after
the look's two, in the app's order: `item.css`, for the context a last
response is drawn as, `side.css` and `keys.css`. The app draws an inspector
from 1,100 alone, so under that the gallery's own sheet gives its
inspector the place of the pane it would stand beside, and it is measured
at a phone's width too. And one state of a button that a screen showed and
the gallery lacked: `button-pressed-quiet`, the inspector's own button
while the inspector is shown (below, `contrast`).

**It is no part of the bundle.** `npm run build` never makes it and
`vite.config.ts` does not name it. It has a configuration of its own
(`e2e/gallery/vite.config.ts`), which `buildGallery` of
`e2e/support/gallery.ts` runs into a directory the caller names: the global
setup of an end-to-end run builds it into `<state directory>/gallery`, which
the teardown removes, and `readEnv().galleryDir` names it. A build that
fails stops the run with what Vite said. `test/policy/bundle.test.ts` holds
the production bundle to holding nothing of the gallery, and
`test/policy/sources.test.ts` holds every file under `src` to importing
nothing from outside `src`.

**How one state is opened in a test.** No server serves the gallery.
`openGallery` hands its files to the page by interception, under the
gateway's own origin and with the five headers the gateway sent with its own
page (the policy among them, read once from `GET /`), so the gallery runs
under the policy the app runs under and asks the gateway for nothing:

```ts
import { expect, test } from "./fixtures";
import { galleryStates, openGallery } from "./support/gallery";

test("aSheetIsDrawn", async ({ page }) => {
  await openGallery(page, { state: "sheet-foot", theme: "dark" });   // one state, alone
  await expect(page.getByTestId("sheet")).toBeVisible();
  await openGallery(page);                                           // the whole gallery
  const states = await galleryStates(page);                          // { id, component, page } of each
});
```

In the whole gallery a state is the section `[data-state="<id>"]`. The path
is `/__gallery/index.html` of the gateway's origin, which the gateway itself
does not answer; `/assets/<name>` is answered from the gallery's build for
the files that build emitted and for no other.

**The helpers** of `e2e/support/look.ts` (the addendum's 10.2) take a page as
it stands, the gallery's or the app's:

| Helper | What it does |
|---|---|
| `contrast(page)` | Once every transition that runs in the page has ended (a sheet, its scrim and a menu fade in as they come, J114, and what is faded is left out below), in one synchronous pass in the page: every visible text that matches `TEXT_SELECTORS`, its colour over the backgrounds from the root down to it, must be 4.5:1 or more; every boundary that matches `BOUNDARY_SELECTORS`, its border over what lies outside it (or its fill, where it draws no border), must be 3:1 or more. A disabled control and what is faded are left out. A boundary with no border that draws a ring inside its own edge, as a pressed button does (the addendum's 4.1: the soft fill and the inset ring), is held by that ring, laid over its fill, as another is by its border: a quiet button that is pressed has nothing else to end at. The inspector's button is the one such control, and until W7's Task 11 opened the inspector under this helper none was measured: read by its fill alone it came to 1.28:1 on the item's bar and 1.2:1 in the gallery, light, where its ring is the line colour every button's border has. That the ring is read, and that a ring under the floor fails, is held by `aPressedButtonWithNoBorderIsHeldByItsRingAndARingUnderTheFloorFails` (gallery). It gives `{ measured, failures }`, each failure named by its element's test id or class and its text |
| `ring(page, target)` | The focus ring of the element `target` as the page draws it now, read by the same in-page function as `contrast`, which holds the one copy of the colour arithmetic: `{ visible, style, width, ratio }`, whether the element matches `:focus-visible`, its outline's style and width, and the ratio of the outline's colour, laid over the backgrounds from the root down to the element (the look draws the ring inside the element's edge), to those backgrounds. A caller holds the ratio to `BOUNDARY_FLOOR`, 3 |
| `backgroundAlpha(page, target)` | The alpha of the computed background colour of `target`, read by that same function: 1 where the element's own fill lets nothing through |
| `ratioOf(page, one, other)` | WCAG's ratio of two opaque colours given as text, `rgb(122 74 5)`, by that same function: for a colour that no computed style gives, as a pixel of a picture is. A caller holds it to its floor |
| `setTheme(page, theme)` | Sets `data-theme` on the root, as the app does; `null` takes it away |
| `focusKept(page, act)` | The element that has the focus before `act` is the same node after it, still in the document and focused, with its selection range |
| `literal(page, holders)` | With the hostile fixture on screen (`HOSTILE`): every element that `holders` selects has it as text; the body holds no `img`, `iframe` or `script`; no link leaves the origin without `rel="noopener noreferrer"` and `target="_blank"`; and a real click on each such link opens a page with no opener while this page stays where it is |
| `WIDTHS` | The widths a screen is tried at: 320, 390, 700, 1,100 and 1,440 |
| `SCREENS` | The table of the app's own screens, each a `Screen`: its `name`, `open(page)`, which brings a page to it by a paced load and returns once it is ready to be read, and `quiet`; and, on the rows that need them, `desktopOnly`, for a screen that only a wide window shows, and `fleet`, for a screen of a session of the fixture fleet. Fifteen rows. The five roots, `stream`, `history`, `fleet`, `health` and `settings`, each opened by its path and ready once `root-title` reads its label and its own screen stands, the History only once its first page is read; `review`, the router review, which is no root: Health's own button pushes it over Health, and it is ready once hera has answered its one read, awaited from before the press, and the screen has drawn the copy's files or hera's line, or, for a review with nothing to compare (hera's answer before any copy is approved, and so in every run without the fixture fleet), neither. And the nine of W7's Task 11, none of which has a path a page could be loaded at whole, so each is opened as John opens it, from a paced load of the stream: `item`, `dev-menu`'s question from its row (the fleet asked for the menu first, `openForm`); `chat`, `dev-prose`'s chat from its row, ready once a page of its messages has come; `session`, `dev-menu`'s detail from its row of the Fleet, ready once its own read has brought its last response; `steward`, `dev-steward`'s detail from its row, ready once its two digests are offered; `topic`, `+dev-fleet` from its row; `pane`, `dev-menu`'s pane by Pane on its detail, ready once this view reads it and its text is drawn; `inspector` (`desktopOnly`), shown by its key beside `dev-menu`'s item and ready once it has rested on the item's session and drawn that session's word and its pane; `keys`, the key map's sheet, by `?` over the stream; and `palette`, by Cmd-K over the stream, ready once hera has answered the one read of the fleet's snapshot it makes as it opens. The two sheets are opened by their keys in the phone projects too, and not from Settings: no row but `settings` draws a `select`. The nine stand before `settings`, which stays the last row: two tests of `look.spec.ts` open every row in order and then read Settings as the screen in front. Each row's comment says what its screen reads while it stands, and `quiet` follows: the four other roots, `review`, `item`, `chat`, `keys` and `palette` are quiet, each reading once at the most as it is shown; `fleet` reads its snapshot and its rows' lines, and `session`, `steward`, `topic`, `pane` and `inspector` read on over it (a detail every 30 s, a pane every 2 s). A row that pressed a control with the pointer takes the pointer off it, to the window's corner, before it returns: a screen is read at rest, and under a pointer that hovers a button's soft fill is the pointer's state and no boundary of the screen's. What the review shows is the conductor repository's own commits and diffs on the day, so no row and no assertion reads a commit, a file's name or a diff's text |
| `screensFor(project)` | The rows of `SCREENS` that a project of this run can show, in the table's order: every row but a `desktopOnly` one in a phone project, and but the `fleet` rows in a run without the fixture fleet (`INBOX_E2E_NO_FLEET=1`). Every test of `look.spec.ts` that opens every screen opens these. The inspector is offered from 1,376 CSS pixels (`INSPECTOR_FROM_EM` of `src/core/side/inspector.ts`); the desktop projects' window is 1,440 wide, four over |
| `atRest(page, name)` | The screen `name`, a row of `SCREENS` that a sweep has just opened, has begun no request for a tick and a half of the page, 1.5 s, within 20 s. A screen begins its first reads at the session's next tick, and a sweep that left it sooner would leave by a load that falls on one of them: WebKit refuses that read with a line of its own, which the guard takes for the load's own only where it has seen a read of that URL's form before, and so not where the sweep is its worker's first test (seen once in `webkit-desktop`, `/v1/stewards/dev-steward`, in a sweep of `e2e/parity.spec.ts`). The two sweeps of `e2e/parity.spec.ts` call it through `inFront`, and since the fix wave's Task 57 so do the four tests of `e2e/look.spec.ts` that stay on no row for a tick, before they read a row and leave it: `noWidthScrollsThePage`, `theShellMeetsTheFloors`, `theStoresHoldExactlyWhatTheSpecLists` and `theConsoleIsWhatTheTestProvoked`. `anIdlePageAsksOnlyForItsStream` leaves each row alone for 30 s and needs none |
| `idle(page, seconds, allowed?)` | With no input for that time the page began no request whose path no expression of `allowed` matches: none at all by default, since the stream is open already and its keepalives are bytes of that one answer. **Counted in the browser alone**: the development gateway's `gateway.log` holds no line for a request it answers (its lines are the server's and the engine's own events, and aiohttp's access log is off), so there is nothing of them to count there |
| `fits(page)` | At each of `WIDTHS`, the window's height kept: the app's root names that width's layout (`one` at 320 and 390, `two` at 700, `three` at 1,100 and 1,440); neither the document nor the body holds more than the window shows, across or down; every label of the navigation fits its entry; no visible control is under 44 by 44, a checkbox measured by the label that holds it, which is what a press on it lands on (the look's `.check` is a small box). The window is given back its size |
| `stores(page)` | IndexedDB holds the one database `inbox` with exactly the nine stores; its store `settings` holds at most the one key `settings`, whose record's keys are among the eight; `localStorage` and `sessionStorage` are empty and no cookie is set; the cache storage holds exactly `inbox-<bundle>` |
| `consoleIs(guard, expected)` | The guard holds no violation and no error thrown in the page, and the console's error lines are exactly `expected`, in order; the three lists are then emptied, so that the lines a test named do not fail it at its end |
| `cssomAdmitted(page, guard, field)` | With `field` focused, `--vvh` on the root reads a whole number of pixels and the guard holds no violation: the policy admits the one write of the CSSOM |
| `shoot(page, name, whole?)` | Nothing unless `INBOX_SHOTS` is `1`. Else the page as it stands is drawn into four files of `e2e/screenshots/`, `<name>-<width>-<theme>.png`: in a window of 390 by 844 and in one of 1,440 by 900 (`SHOT_WINDOWS`, the projects' own two), under `light` and under `dark` (`SHOT_THEMES`), a motion drawn at its end. A shot is the window; `whole` names the one box whose content the shot must hold entire, as the gallery's box of every state is, and the window is then made as much taller as that box holds more than it shows. The window the page stands in is drawn first, where it is one of the two: the inspector is gone from a narrow window and rests a second before it reads again, so its own window's pictures are made before the window is changed. The page is given back its window and its theme. For the eye: never compared by pixel |

`e2e/gallery.spec.ts` holds the gallery to: the floors in both themes, over
the whole gallery and each page state, and under the pointer on a risky
button; a pressed button with no border held by the ring inside its edge,
and failing with a ring under the floor (below); no state told by colour
alone; every icon inside its grid, in the colour of what holds it, at its
size; a long label wrapped and a command whole, and a short quick reply's
chip keeping a chip's height beside one whose reply wraps; two options side
by side laid out anew at each width the
window is given, their labels inside them; every control 44 by 44 or more;
the phone's keyboard, emulated by a viewport shrunk under a focused field,
hiding the bar and keeping the field in view; a sheet at the foot on a phone
and centred from 700; only a pane scrolling; a field's focus and selection
kept through a redraw beside it; hostile text staying text; nothing moving
for a reader who asked for less motion; the bar of the undo strip's hold
showing its value on its track in both themes, in the two desktop projects;
a tap on the end of a row being the row's, and no hidden button's; and, in
the two desktop projects and both themes, a row under a pointer that hovers
taking no fill on its control
(`aHoveredRowThatIsNotSelectedHasNoFillOnItsControl`, case 8 of the cases
the reviews' fixes owe, above): the control's computed background is its
row's own, which is none, the selected row's is another, and a row button
that stands in no row takes, under the same pointer, the very fill the
selected row has, which is why the exception is the row's
(`.row > .btn--row:hover` of `base.css`). The six `page` states of the later
screens are held with every other, to the floors in both themes and to 44 by
44.

`aPressedButtonWithNoBorderIsHeldByItsRingAndARingUnderTheFloorFails` is
the proof that `contrast`'s reading of a ring can fail (above, `contrast`).
It draws `button-pressed-quiet` alone, in the four projects and both themes,
holds first that the button is the case (no border drawn, a fill, an inset
ring), and reads it four times: as the look draws it, which meets the floor;
with the ring's token, `--line-strong`, set on that one button to the faint
line's, `--line`; with it set to the soft fill's, `--accent-soft`; and as
the look draws it again. The second and the third are each the one failure
of their reading, under 3, and by different ratios, since it is the ring
that is read (2026-11-24, the same in both engines: 1.4 and 1.2 light, where
a ring of the fill's colour is the fill alone, and 2.09 and 1.72 dark). The
write is the test's own, by the CSSOM, under the guard. With the ring's
reading taken out of `measure` the test fails at its first reading, at
1.2:1, and with a ring of any colour let pass it fails at its second.

The bar of the hold is the one thing of the look that is read off a picture.
It is a native `progress`, whose track and value are the engine's own
pseudo-elements, and no computed style gives their colours in both engines;
left to the engine, Chromium's dark theme drew no value at all. So the test
takes a picture of the bar alone, `readPng` of `e2e/support/pixels.ts` reads
its pixels with Node's own zlib, and a point inside the value is held
against a point inside the track by `ratioOf`, to a boundary's floor of 3.
Nothing is stored and no picture is compared with another.

`e2e/look.spec.ts` holds the app's own screens to the helpers, in the four
projects, on the worker's paired page and on the unpaired screen of a profile
of its own: each quiet screen left alone for 30 s asks for nothing, nine of
them with the fixture fleet, its time counted from the rows it idles; every
screen its project can show (`screensFor`) and the pairing screen fit at the
five widths; the one navigation is a bar at the foot at 390, a rail of 76 pixels at 800 and the head of the
sidebar, 220 wide, at 1,200, and is the same node throughout, the first child
of the app's root; a click on an entry names it alone the current one and
loads nothing, and the focus goes to the root's heading at 700 or wider and
not under it; the title and the Inbox entry's badge carry the number of rows
the Inbox lists (J126; until then the counts' `badge`),
the badge is read with its unit, `waiting`, and one of three digits stays inside its
entry; every screen and the pairing screen meet the floors in both themes; a
stored theme is on the root before the app is drawn, the two `theme-color`
metas follow a fixed choice and come back on System, and another page of the
browser shows the choice at its next load; the stores hold what `stores`
lists after every route was visited; the unpaired screen's field admits the
CSSOM write; the cover is opaque, the window's size and over everything while
the page is told it is hidden; the focus and its ring survive the freshness
line's tick; the console holds nothing after every screen and a reload; and
the table of the screenshot matrix (below) names every screen and every page
state of the gallery. A test that opens every screen is given 30 s for each
row, and a minute.

**What the nine rows of W7's Task 11 found**, held to these assertions for
the first time, in the four projects at the five widths (2026-11-24): no
width scrolled a page, no control was under 44 by 44, no quiet screen asked
for anything, and the console held no line of the page's own. Two things
failed `contrast`, and neither was mended in a sheet. The inspector's
button, pressed, was read by its fill alone and not by its ring: the
helper's arithmetic, now taught the ring (above, `contrast`), with the
state added to the gallery and a test that a ring under the floor fails.
That a quiet pressed button ends at its ring is the reading of the
addendum's 4.1 that the coordinator ruled to stand (2026-11-24): a
borderless boundary that draws an inset ring of a pixel or more, neither
moved nor blurred, is held by that ring laid over its fill, and by its
fill alone where it draws none. And a session's detail beside the Fleet's list
was read with the pointer still on the row that had opened it, whose
control then has the hover's soft fill over the selected row's own, 1:1 by
the helper: the pointer's state, so a row now takes the pointer away. That
second one leaves a question that is the design's and not a test's: in the
Fleet's table a row's control under the pointer takes the soft fill, which
on a row of the stream says `selected` and is the one exception case 8
holds; whether a row of the Fleet's table should take none either is not
ruled, and nothing was changed for it.

**A screen added to the app adds its row to `SCREENS`, in the same task**
(the addendum's 12.2, rule 11), before the row `settings`: `look.spec.ts`
then holds it to `idle`, `fits`, `contrast` and the console with no further
line. A screen that polls says `quiet: false`, and its own test gives its
reads to `idle` as `allowed`; its row's comment says what it reads. A screen
that a phone cannot show says `desktopOnly`, and one of a session of the
fixture fleet `fleet`.
The same task gives the screen its row in the table of
`e2e/screenshots/README.md`, with the sentence on what its shot must show:
`theShotsTableNamesEveryPageStateOfTheGallery` fails until it is there. A
state of the gallery that is marked `page` needs its row in the same way.

**A route of a test and the service worker.** WebKit passes the requests of
a page that a service worker controls by a test's `page.route`, as it did
even while the worker listened for no request; Chromium does not. The fixtures' contexts
therefore block the worker for every spec that does not ask for it (above,
"No service worker over a test's page"). `look.spec.ts` asks for it, since
one of its tests counts the worker's cache, and there a paired page of the
worker's profile is controlled from its second load on. So a test of that
spec that answers the page's own requests (it replaces a sync's counts and
holds the stream's opening, whose first frame is hera's own counts) first
removes the worker's registration in the page and then loads it again, as
`loadedAnew` of that spec does: the page that loads then is controlled by
none, and its own start registers the worker anew for the load after it.
The gallery is opened the same way there (`galleryWithoutWorker`): its files
are handed to the page by a test's routes, and the worker answers a
controlled page's requests under `/assets/` itself, from its cache and, for
a file that is not there, from the gateway, which has none of the gallery's
(seen in Chromium, where the gallery's sheet then came as hera's 404).
Settings draws one select, which WebKit reports (above, "The later
screens"): each test of the spec that draws Settings says how often it drew
it and takes exactly those reports, one in `noWidthScrollsThePage`, whose
window crosses 700 twice on its way through the five widths and back: the
frame's own detail pane has one key in every layout since the fix wave's
Task 55 (the whole-branch review's U2), so Settings is the screen that was
opened and is drawn once, where it was made anew at each crossing and the
count was three.

### The standing rules

These bind every task that draws anything, from now on (the addendum's 12.2,
as it stands with the look built). Each is already enforced where a test is
named.

1. Use only the tokens of `tokens.css` and the classes of `base.css` and
   `chat.css`. No colour literal, no type size, no radius and no off-scale
   weight, line height or tracking in any sheet (`theSheetsAreClean`).
2. A new colour, token or component enters the addendum first, then
   `tokens.css` or `base.css` with its pinned declarations, its gallery state
   and its contrast pairs. A screen's own sheet (`stream.css`, `item.css`,
   `side.css`, the rest of `chat.css`) holds its layout and its own parts
   only.
3. State is an ARIA attribute or `data-<name>="true"`; a tone is `data-tone`.
   No state class.
4. No `style` attribute, prop or element; no `.style.` outside
   `src/ui/viewport.ts` (`the sources are clean`). A theme is `data-theme`.
5. Every word shown or spoken is a `lines.ts` member; an icon-only control is
   a `Button` with a `name`.
6. A field's text is its store's; its selection and focus survive a
   re-render (`focusKept` on the screen's row of `look.spec.ts`).
7. A control that starts a write passes `busy` to its `Button` (or sets
   `disabled` and `aria-busy`) in the same handler, before the first await.
8. Every time, age and date is the `Time` component.
9. Every control is a `Button`, an anchor, a `.field` or a native control, at
   least `2.75rem` tall, reachable by Tab; a click is on a real control.
10. Nothing depends on colour alone, on hover alone, or on motion: a tone's
    meaning is in its own words, and a state has a ring, a weight, a shape or
    a word.
11. A screen added to the app adds a row to `SCREENS` in
    `e2e/support/look.ts` in the same task, and a new state of a component a
    state to the gallery.
12. The page does not scroll: a screen stands in a pane (`.col`), whose one
    scroller is its `.scroll`; pinned parts are that scroller's siblings.

### The screenshot matrix

What the measurements cannot say, whether the look reads well, is said by
eye, on pictures (the addendum's 10.2). The matrix is made by one test,
which every other run skips:

```sh
INBOX_SHOTS=1 AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/look.spec.ts -g theScreenshotMatrix
```

`theScreenshotMatrix` removes the pictures of the run before, opens each row
of the table of `e2e/screenshots/README.md` in turn (a screen of `SCREENS`,
once it is live, a `desktopOnly` one in the wider of the two windows
whatever the project's own; the pairing screen of an unpaired profile,
before its button is pressed and while hera waits with the code, by a pairing of the test's own
that is never confirmed; the gallery whole; each `page` state of the
gallery), calls `shoot` on it, and then holds every link of that file to
naming a file that is there. A row is four pictures: 390 and 1,440 wide,
light and dark. The gallery's shot is as tall as the gallery is, many
windows at 390. The table has thirty-five rows since W7's Task 11: the
fifteen screens, the two of the pairing, the gallery, and its seventeen
`page` states. The matrix needs the fixture fleet, and is made with the
director's commit, as the command above carries it: seven of its rows are
screens of the fleet's sessions (`item`, `chat`, `session`, `steward`,
`topic`, `pane` and `inspector`), the `fleet` shot must show the fleet's
sections, and the `review` shot is the review of the router copy that the
setup approved for the fleet. Under `INBOX_E2E_NO_FLEET=1` the matrix is
skipped. The other tests of the spec that open every screen hold without
the fleet as with it, on the rows such a run can show (`screensFor`): the
`review` row is ready on hera's answer to its read, whatever that answer
gives the screen to draw, and the two sheets stand over a stream with no
row.

Each project that runs makes the same files anew, so what is left is the last
project's, `chromium-desktop`'s; `--project=webkit-phone`, or another, after
the test's name leaves that one engine's pictures. A phone project and a
desktop one draw the same two windows, with and without touch.

In WebKit a picture leaves a mark in the guard, and in Chromium none. Before
it draws a page there, Playwright adds a style element of its own to the page
and takes it away again, whatever is asked of it; the policy refuses that
element as it refuses any, and nothing of the page is changed. So each
picture is one report, `style-src-elem inline`, and one line of the console
(`SHOT_REFUSAL` of `e2e/support/look.ts`), and the test asks the guard for
exactly as many of each as it made pictures, with `takeViolations`: a
violation of the page's own among them would still fail it. With them it
asks for the engine's three reports of Settings' one select
(`SELECT_REPORT` of `e2e/support/page.ts`), in their places among the
pictures' own: as the `settings` row opens it, as the second window draws
it anew, and as the window that is given back draws it anew. Until W7's
Task 11 the matrix asked for the pictures' reports alone, and since
Settings has had its select it could not end green in WebKit; it was seen
green there, in `webkit-phone`, on 2026-11-24.

**The pictures are reviewed by eye and never compared by pixel**: open
`e2e/screenshots/README.md`, and read each row's four pictures against its
sentence. They hold fixture text only, and what the run's own gateway and
its pairings gave a profile that the run removes: a device id, a key's
fingerprint, a comparison code. The one exception is the `review` row, whose
pictures show the conductor repository's own files and diffs as hera read
them on the day. **They are never committed**:
`.gitignore` holds `e2e/screenshots/*.png`, and `every file this project
writes is ASCII` (`test/policy/sources.test.ts`) leaves out a `.png` of that
directory and nothing else of it. The table is committed, and
`theShotsTableNamesEveryPageStateOfTheGallery`, which every run of the spec
makes, holds its rows to the screens of `SCREENS`, the two of the pairing,
the gallery and the gallery's `page` states, in that order, and each row to
its four links and a sentence.

### The look on John's devices

What no headless engine shows of the look, the true keyboard, the home
indicator, the rubber band, the zoom on focus, the first frame of a load and
the browser's own bar, is John's to read on the device itself, in Safari and
in the app on the Home Screen, and its six rows stand since the parity pass
under "John's rows" (below) as `JL.1` to `JL.6`, with the limit that the
fifth of them writes down.

## W2: what is built

W2 is the plan `docs/superpowers/plans/2026-11-17-web-client-stream-and-items.md`:
the stream of items, the item's screen and answering, on the foundation and
the look. This is the phase as it was merged: the plan's thirty-four tasks,
the four fix rounds that followed two reviews of the whole branch, and the
closing end-to-end pass. Everything under `src/core` compiles without the
DOM; a screen under `src/ui` draws what core gives it, in the look's classes
and components, and keeps nothing of its own.

**The stream** (`src/core/stream`, `src/ui/stream`; the system design's S5;
laid out anew by J82, below, "The Inbox page since J82").
Three sections by what an item is, the questions, the chats and the notices,
each newest `since` first and then by id (J82, J94), where W2 built two runs,
the blocking and the rest; the items of a host that the
health marks out of reach gathered in a shut group at the end of their
section; the filter, whose bar says what it shows
and how many rows it hides; and the list as it stands while it is shown,
into which nothing is sorted, from which a row John has dealt with is gone
at once, and at whose end what is new comes (`model.ts`, `stable.ts`;
above, "The list since J91 and J100"). What a row offers without being opened: its own
buttons and its menu, a swipe with its four guards on touch, and a digit, Y,
N and E on the selected row (`rowActions.ts`, `swipe.ts`, `selection.ts`).
The pass through the stream and the line it ends on (`pass.ts`), and the
freshness line whole (`freshness.ts`). A row never answers a risky or a
protected item, one the device cannot act on, one whose answer is on its way
or queued, or one of a host out of reach: such a row opens.

**The item** (`src/core/item`, `src/ui/item`; S6). The header and the
context, which is Markdown where its format says so (`src/core/markdown`:
the blocks as a typed tree, an inline grammar of the client's own, and the
one rule for where a link may go); the pinned panel with the question, a
dialog's command, the default line and a form's step; and the answer bar in
each of its states (`answerBar.ts`): the options, four on the bar and all of
them in a sheet past four; a steward that has not read the app's labels;
needs the pane; a notice; an answer settled or on its way; an item resolved
while it is read; an item that changed on screen; and a Positron item whose
text has not come. The sheets are Reply, No, then chat, the steward's letter
with its condition, More options and Drop's confirmation (`sheets.ts`). The
pager walks a pass (`pager.ts`), and the keys of the item are the key map's
(`src/core/app/keyMap.ts`, `src/ui/keys.ts`). A chat, a pane and a session's
detail open the screen a later plan fills, which shows its heading and the
way back (`Later.tsx`).

**Answering and the strip** (the design's 7.6; S6.5 to S6.8). An answer is
of a `Shown<Item>`, the version the screen showed, which `copies.ts` alone
makes, and the digest it carries is computed from that version, never taken
from what hera served. Every held write carries `hold_ms`: the setting's 0
to 5 s, doubled by `double_hold`, never above 10 s (`hold.ts`). The undo
strip shows a write with Undo for its hold, and then hera's receipt
(`strip.ts`, `Strip.tsx`). It stands in the foot band with the notice line
(J95; "The foot band since J95"), a room of one height at the foot of the
one pane under 700 and of the detail from there: neither takes room from
the rows, so that no step of either moves a row under a finger
(`.foot-band` of `src/styles/base.css`). `answerFlow.ts` carries each write from its tap
to its outcome: taken, refused with hera's line, uncertain, or undone. On a
risky or protected item a key arms an answer and Return confirms it; a tap
on a labelled button answers.

**The outbox** (`src/core/store/outbox.ts`; 7.5). A routine answer of a
personal item, given out of hera's reach, waits on the device with the
digest of the version shown. Nothing risky or protected, no Reply, no held
Chat and nothing of a Positron item is ever kept. Within 600 s of its tap,
either way of the clock, an answer goes by itself when hera answers again,
signed then and not before; older, it waits under `Not sent` for John's
Send or Discard. An answer whose acceptance was lost goes again under the
same answer id, which hera replays. A record carries its device's id, and
says whether a send of it was tried.

**Positron** (`src/core/positron`; C1.6, P9). The text of a Positron item
lives in the page's memory alone: a text cache with epochs, so that a read
begun before a purge keeps nothing; the rows' own read, at most once every
2 s and 50 ids at a time; and the purge, when the page is hidden, at
`pagehide` and `freeze`, and after ten minutes without a key or a pointer.
The row of such an item reads `Positron item` until its text has come, its
screen is titled so, and no store, URL, title or entry of the history holds
a word of it; a draft of a Reply to one stays in memory and goes at the
purge.

**The session** (`src/core/app/session.ts`). One for a pairing: it is fed
the sync's changes, reads an item whole, resolves a link's tag (D14), and
holds the device's own stores beside the foundation's, `marks`, `drafts`,
`outbox` and `timing`. It ends with its pairing, and no store takes a write
of it after.

**What the stores keep of a reply begun, and of an item that turned
Positron** (the parity pass's Task 30; C1.6, the design's 7.3).

- **A personal item's condition is stored, and its letter never.** The
  condition John types on a steward's letter sheet is written to the store
  `drafts` as he types, the text itself under `condition:<item id>`
  (`conditionKey` of `src/core/store/drafts.ts`), beside the draft of the
  same item under `draft:<item id>`. A sheet that opens with nothing kept
  of its item in the page's memory reads it back, and takes it unless John
  has typed meanwhile (`KeptLetters.stored`, `ConditionSheet` of
  `src/core/item/sheets.ts`), so the browser's own reload loses none of it.
  The record is deleted when the sheet's answer is sent, when the field is
  emptied, when its item turns Positron and with every record of the store
  at the pairing's end. The letter is in no store: it stands for the words
  it was chosen on, and after a reload he chooses again. Of a Positron item
  nothing is written, whoever says that the item is one: the version the
  sheet opened on, or the session's newest snapshot, which may have turned
  while the sheet stood open. A record whose item's sheet is never sent,
  as where the question was answered by an option's button or went away,
  goes when its item leaves the stream, and so the cache, by a snapshot that
  says so or at a resync that brings the stream without it (the fix wave's
  Task 53; `left` of `KeptLetters`, which the session calls where it takes
  an item out of the stream;
  `aStoredConditionWhoseSheetWasNeverSentGoesWhenItsItemLeavesTheStream` of
  `test/core/app/session.test.ts`). What the page's memory keeps of the
  sheet stays for the session, so that an Undo which brings the item back
  finds the words again; a record of an item that left while the cache was
  emptied, as after seven days away, stays until the pairing's end.
- **What Reload asks.** `Reload and lose the reply you began?` (accepted by
  John as written, J52) is asked only while a letter is chosen on a personal
  item's kept sheet. A condition alone is in the store and asks nothing.
  Anything a Positron item's letter sheet holds asks
  `Reload and lose the Positron draft?`, as before (`reloadDrop` of
  `src/core/app/update.ts`; `KeptLetters.held`). The tab's own reload for an
  update still does not go over a kept letter sheet, stored or not.
- **The sweep.** The cache's write of a Positron snapshot takes out of the
  other stores, in its own transaction, what they may not hold of that
  item (`sweep` of `src/core/store/cache.ts`): the records `draft:<id>` and
  `condition:<id>`, every chat message that waits for it in the outbox, and
  the title under which an answer to it waits there, which becomes the
  item's id (the outbox fixes' residue M26; the rule is `titledFor`, which
  `Outbox.withholdTitle` shares). The transaction is over the three stores
  `cache`, `outbox` and `drafts`, so every one of these is made with the
  write itself.
- **At the start of a session** no write of the cache is made, and a record
  can stand under the id of an item the cache already holds as a Positron
  item: a window that had not yet heard of the item's turn wrote it after
  the write that swept, or a build before this one left it. So
  `InboxSession.start` has the cache make the same sweep for every item it
  holds as a Positron item (`Cache.sweepPositron`), in one transaction of
  its own over the three stores, which reads the cache's records and
  deletes and rewrites by what it read. The order is the database's: the
  sweep is asked for before the session reads the outbox, and `start`
  waits for it, so the flow never lists a title the sweep withheld
  (`aDraftOfAnItemThatTurnedPositronIsGoneAtTheSessionsStart` and
  `aPositronItemsStoredTitleIsEmptiedAtTheSessionsStart` of
  `test/core/store/cache.test.ts` and `test/core/app/session.test.ts`).
  What it does not close: a window that still shows the item as a personal
  one can write such a record again until its own sync brings the turn,
  and the session's taking of that snapshot then deletes the draft and the
  condition (`#place`), and the flow withholds the title, as before.
- **Accepted, with no code** (the outbox fixes' residue M25): a record that
  another device left in the outbox, as a window still on a pairing that
  another window replaced can, stays in the store, unlisted and unsent,
  until the next start of a session takes it out (`Outbox.removeOthers`).
  It holds no Positron text: the outbox refuses an answer and a message of
  a Positron item before anything is written, and the sweep above reaches
  the records of every device.
- **How it is held.** `noStoreHoldsPositronTextAfterEveryFlowOfThisPlan`
  of `test/core/app/session.test.ts` reads every record of the nine stores
  after the flows the reviews found missing from it (M31): a Positron
  snapshot written through a real `Cache` write, a swipe, Mark read, a live
  answer whose call got no answer, a held Chat, a No, then chat with its
  text, lost and then held and undone, a link's tag read from hera, and a
  condition with its letter on a Positron steward's question; and again
  after the purge.

**One read of an item for every asker** (`src/core/app/itemReads.ts`; the
coordinator's ruling R1 of 2026-11-20). hera gives a device 30 reads of an
item a minute, and one opening had several askers of the same item whole:
the item's screen, made anew at each opening, for the item it shows and for
the one the pass comes to next; the questions pinned over a chat; a
Positron chat's model; and the session, for the tag a chat's path is
written with. Each asks the session's `whole`, and the session asks hera
once. A read that is out is shared by every asker that comes under the
same word, the text cache's epoch and the item's marks, by which each
judges what comes. And a personal item's copy that landed while hera was
heard is given in place of a read until something says that the item may
have changed. No clock says so: hera writes one event for each change of
an item, under the item's next `rev` (C2.1), and the stream carries every
event, so a copy at the `rev` of hera's latest word is the item as hera
holds it. What ends a copy: a snapshot of the item above its `rev`; a
snapshot marked as superseded, hera's 409 `item_changed`, and a write of
this device to the item, as it begins and as it is answered; and, for
every copy, a resync, hera heard no longer or anew, a purge, which the
page's leaving the front makes, and the session's end. A read that is out
when one of these comes serves the askers it had and is joined by no later
one, who begins a read of its own; it leaves no copy, but where a snapshot
was heard over it and it brings that snapshot's `rev` or above. Nothing
of it is weaker than a screen's own copies were (`src/core/item/copies.ts`):
a screen kept its copy by the same rules for as long as it drew the item,
and the session now keeps it from one screen to the next, 32 at the most,
in memory only. No Positron item is kept: its text is the text cache's
alone, under its epoch (C1.6). An answer is still given against the
version on screen, by that version's digest, and hera judges it (C5.1): a
copy that hera has since replaced costs a refused answer and never a wrong
one. The reads kept, each by its rule: the item shown, whose context comes
only with a whole read (the contracts' `context`); the item the pass comes to
next, read ahead so that it shows at once (S6.5), once while nothing
changed; a Positron item for each asker once its read has landed (C1.6);
and a read again after each of the events above. Counted on
`thePaneTheChatAndTheSessionOpenTheirLaterScreens` of `e2e/item.spec.ts`,
in `chromium-desktop` at the whole run's pace: eight reads of an item
whole before, and four after, the menu's item, the next item of the pass,
the steward's item and the chat's, each once. So an item opened costs two
reads, or one where the item was the one read ahead; an item and then its
session's chat one more, with one for each question pinned over the chat
that no screen had read; and a pass by Next one for each item it comes to,
as before. Held by `the reads of a brisk minute` of
`test/core/item/screenModel.test.ts` (the ruling R3), over a session on a
scripted hera: one item opened, two reads; ten items by Next, ten; ten
items opened from the list one after another, ten, where the session
without its copies made twenty; and the same ten opened again with nothing
changed, none. The rows' fetch of Positron text is paid from the same 30 a
minute, one read for all the rows in view and no more often than every 2 s
while a row's text is still withheld (`src/core/positron/rowFetch.ts`): the
whole run's minute held 13 reads of the rows or of a tag beside its 32 of
an item whole.

**A read that hera refuses for its rate is asked once more** (the
coordinator's ruling R2 of 2026-11-20; `onceMoreAfterHerasWait` of
`src/core/app/itemReads.ts`). The second whole run showed what a refused
read did to a screen: the read for the tag of a chat's path was answered
429, the session gave no tag, and the chat's screen never showed, under the
line of a device that is offline. A screen's read of an item, the whole
read, the read for a path's tag and the read of a link's tag, is now asked
again once where hera refuses it with a 429 that names a wait of 5 s at the
most (`RETRY_WAIT_MOST_S`; hera's own waits are 2 s for a device's reads
and 1 s for an address), at the session's first tick at or after that
wait, the asker waiting meanwhile; every asker of the read shares the one
second try. Where the second try is refused too, or hera asks for a longer
wait, the read ends with nothing and with hera's own `error.reason` as it
stands, `Too many requests: wait 2 s.`, which the asker puts on the
session's passing line where John is looking at what it asked for: the
item's screen for the item it shows, the questions pinned over a chat, and
a Positron chat's own read; never for the item read ahead, which he did
not ask for. `tagOf` gives its caller that line in place of
`Offline: that item opens when hera answers.`, which stays the line of a
read that got no answer. Before, a whole read waited out every 429 without
end and said nothing, and the read for a tag gave up at the first. No write
goes through the rule: a write that hera refuses is John's to send again.
The rows' fetch of Positron text keeps its own pace and its own wait
(`src/core/positron/rowFetch.ts`). What the rule leaves: a link's tag that
hera refuses twice still reads `Offline: that item opens when hera
answers.`, since what a link came to has no member for hera's line; and an
item whose whole read ended so shows its snapshot, with no context, until
it is opened again or something says that it changed. A read that ended so
does not spend the screen's asking of its item for good (the review of the
mend, F1): the item's screen keeps that the read is owed, and asks once
more when the pass comes to the item, by the coming alone, so that an item
read ahead and refused shows whole when John reaches it, and neither a
timer nor an item that stays on screen asks a device past its rate again.
The questions pinned over a chat are asked anew when they are pinned anew
or change, as before. And no read is sent once the session has closed,
the second try of one that waited among them.

Three of those sentences are otherwise since the parity pass's Task 14. A
link's tag that hera refuses twice for its rate, or with a wait past 5 s,
opens nothing and reads hera's own line, and no longer the offline one: what a
link came to has the member `refused` (`OpenResult`; `linkLine` of
`src/core/app/session.ts`, which the item's screen puts on the notice). An
item that is shown without its context after a refused read is read once more
by its screen's own timer, after hera's wait where that is 5 s at the most
(`WholeRead.waitS`): once for a showing, never a third time by itself, and not
at all once the pass has left the item
(`anItemShownWithoutItsContextIsReadOnceMoreAfterHerasWait`,
`andNotAThirdTimeByItself` and `theLaterReadIsDroppedWhenThePassLeavesTheItem`
of `test/core/item/screenModel.test.ts`). And a detail's Positron panel is
served from the text that the page already holds of its item in memory, where
it holds any, in place of a whole read (`InboxSession.heldText`). One window
stays open as built: hera is held as heard until the stream has brought no
byte for 45 s, so an event lost in such a silence ends no held copy before the
silence is seen. A copy that hera has since replaced costs a refused answer
and never a wrong one, the answer being given against the version on screen
and judged by hera (C5.1). An event that cannot be read ends every held copy,
since the engine's count does not say which item it named.

**The two tab rules** (7.8). W2 adds two coordinations between the tabs of
a browser. The flush of the outbox runs under the exclusive Web Lock
`outbox`, so that one tab sends an entry and a tab whose turn comes second
reads the store again first. And presence speaks with one voice: each
visible tab holds the lock `front` in shared mode, a tab that hides asks
for it exclusively to learn whether it was the last, and the tabs tell one
another by the `BroadcastChannel` named `inbox`. They stand beside the
foundation's own two: the lock `pairing`, which lets one pairing run at a
time, and the cache's epoch with its conditional writes, by which no tab
writes over what another wrote; and a tab follows the key that the database
holds. Nothing else is shared between tabs but the database: every tab has
its own stream, and its own holding of arrivals.

Since the parity pass's Task 21 one more message crosses that channel, and it
is the one channel message that holds text: `{ t: "undone", chat, message,
text }`, posted by the window in which an Undo's words went to a chat's stored
draft, so that the composer of that chat which is open in another window puts
the words before what it holds and writes the joined text as the stored draft
(`ChatModel.undoneElsewhere`); before, a key typed there could write over the
undone words. It is a personal chat's alone: for a Positron chat the message
carries the two ids and no word, and where the words have another place in the
posting window, its own open composer among them, none is carried either. It
lives in the browser alone and no window that hears it stores it. John kept it
so (the parity plan's Q31, J65). Since the fix wave's Task 52 the same message
is posted for the ordinary Undo too, the one pressed on the stream's strip
after John left a personal chat inside a message's hold: the chat's model,
kept for that hold with no screen drawing it, takes the words into its own
composer and so into the stored draft, and tells the other windows as the flow
does (`AnswerFlow.tellUndone`;
`anUndoIntoAPersonalChatsUndrawnModelIsToldToTheOtherWindows` of
`test/core/chat/modelSend.test.ts`; the whole-branch review's C23). A model
that a screen draws tells nothing of its Undo: its composer is the one John
looks at. With it, two messages that another window
moved between two readings both come back, in the stored draft's order, and
the line `Not sent` of another kept text is kept when an undone message's pair
is let go. Two composers of one chat open in two windows are still the last
writer's (7.8).

**What the reviews' fix rounds ruled.** Two reviews of the whole branch
were followed by four rounds of fixes, and these rules of theirs stand over
the plan's text wherever the two differ:

- A digit names the option that carries its number; only among letters, a
  steward's and a declared poll's, is it the option's place.
- With an answer armed, Return confirms it whatever has the focus.
- A row's controls that start a write wait for the list's settle time after
  the row came to its place, and after any row left; and a pointer's click
  on one needs a real move over the row since then.
- A row whose served digest changed, or whose offered writes grew, withholds
  its answers for its settle time.
- An item just drawn, a pass just moved and a new version just taken take
  no tap and no key for the item's wait.
- An item whose latest word could not be read is superseded, and can be
  answered on no screen.
- A steward's Send and a Reply's move the pass on.
- An item's first entry of the history goes back to the stream by a
  replace.
- A sheet is closed under the cover.
- Positron text, and the letter chosen for a Positron item, are dropped at
  every purge, and never kept again by a result that comes late.
- An outbox record carries `device_id` and may carry `tried`, and an Undo
  of an entry whose send was tried answers `waiting`. Since the parity
  pass's Task 12 it may carry `tried_once` beside the mark, which says that
  one send alone wrote it: where the journal refuses that send's row the
  mark is taken off again, and an answer that was lost on its way is
  entered as tried.

The waits among them, with their constants, are under "The waits a spec
respects" (above).

**How it is held.** `npm test` runs 2,068 tests in 91 files, the Swift
tests that W2 translated among them, each under its Swift name:
`test/PORT-LEDGER.md` has a row for each Swift test file, and is closed for
this phase, which is to say that every row still `part` names each test it
owes and the plan that owes it. The end-to-end specs of W2 run against the
fixture fleet in the four projects: the runbook's rows (`stream`, `item`,
`dialog`), the digest judged by the gateway (`digest`, `zz-steward`), the
waits, among whose cases are the thirteen that the closing pass added, and
Positron, hostile text and the states the fleet cannot reach (`positron`,
`hostile`, `states`), each with its table above; and the outbox and the two
pages of one browser, here:

| Test | Spec | What it holds | Projects |
|---|---|---|---|
| `aRoutineAnswerGivenOfflineGoesWhenHeraAnswers` | outbox | 7.5: a routine answer given offline is kept with its time, its row reads `queued` and offers no answer, and it goes once, as kept, when hera answers again | all four |
| `aRiskyAnswerOfflineIsRefusedAtTheTap` | outbox | S9.5: offline, a risky and a protected answer are refused at the tap, with the line `Offline: answer it when hera is reachable.`, and nothing is kept | all four |
| `aLostAcceptanceIsReplayedNotDoubled` | outbox | an answer whose 202 was lost on its way back goes again under the same answer id, and hera replays it and applies it once | all four |
| `aQueuedAnswerSurvivesAReloadAndGoesOnce` | outbox | a waiting answer outlives a reload of the page | all four |
| `anAnswerOlderThanTenMinutesWaitsForJohn` | outbox | the 600 s: an answer given more than ten minutes ago goes only on John's Send, under the review of those not sent, and not at all once he discards it | all four |
| `anUndoOfAQueuedAnswerTakesItOutOfTheOutbox` | outbox | an Undo inside the two seconds of its strip takes a waiting answer out again | all four |
| `aDoubleTapOnDiscardAndOnSendTakesOneEach` | outbox | the screens' review, U15, case 40 of the reviews' list (above, "The cases the reviews' fixes owe, by number"), by the parity pass's Task 35, on a device of the test's own: two answers given more than ten minutes ago and offline, `dev-menu`'s and one to a routine poll declared for `dev-prose`, wait under `Not sent (2) \u00B7 Review`; a double tap is two taps at one point, the second made once the list is drawn anew, under the page's stopped clock: on the entry whose place the other takes, the last where the sheet stands at the window's foot and the first where it is a dialog near the window's top; the neighbour's own button stands at that point, disabled and busy, and the second tap starts nothing: after Discard one answer waits and nothing was sent, and after Send, the discarded answer given again first, one answer waits and hera was sent one POST, which the poll's session takes once; once the settle time was let pass the neighbour's button takes a press, and `dev-menu`'s answer is discarded by one tap, its menu open in its pane as it stood | all four: at the phone's 390, and from 700 in the desktop projects, their window set 700 wide |
| `aLateReadingClosesNothing` | outbox | case 41 of the reviews' list, by the parity pass's Task 35, on a device of the test's own: `dev-menu`'s answer, given more than ten minutes ago and offline, is sent under the review with its POST held back on its way to hera (`holdBack`); the review is closed by its Done while the Send is out, and the list's filter opened, a sheet on a phone and the list's panel from 700; the POST let go, hera takes the answer, the outbox is empty, the review's row is gone, and the filter stands open still | all four |
| `theGatewayTakesOneRequestForAnAnswerQueuedInTwoTabs` | tabs | the lock `outbox`: hera is sent one request for an answer that waited while two tabs were open, and the pane takes it once; in neither tab has the question a row from his answer on (J100), the second tab reading the one database, and each tab's outbox holds the one entry until hera has the answer | all four |
| `theDeviceIsInFrontWhileAnyTabIsVisible` | tabs | presence's one voice, by the lock `front` and the channel `inbox`, read from what each page reported, since no call of the gateway returns a device's presence | all four |
| `eachTabHasItsOwnStreamAndItsOwnList` | tabs | 7.8's limit, so that nobody takes it for a fault: every tab holds its own stream, and the list that stands still while it is shown (J91) is each tab's own: with a pointer down in the first tab, `dev-menu`'s question comes at the end of each tab's list, under `NEW`, with no pill in either; the first tab, loaded anew, opens its list sorted (its Refresh sorted it until J147), and the second's stands as it stood | all four |
| `anAnswerWhoseSendTheOtherWindowLostIsNeverCalledUndone` | tabs | 7.5 and 7.8, case 42 of the reviews' list, by the parity pass's Tasks 12 and 35, in two windows of a device of the test's own, under the page's stopped clock: an answer given in the first window while hera cannot be reached waits, with no mark of a send tried; the first stays cut off while the second finds hera, whose flush sends the answer; hera is handed that request and takes it, 202 with its hold, and the page is answered 502 with a proxy's page (`lose`); the entry is kept, marked `tried`; Undo in the first, whose strip still offers it, takes the entry out and is not said done: the strip reads `Offline`, no DELETE is asked, and from 700 the question's row is away; once the first finds hera its sync names the hold and one DELETE goes, which hera answers `cancelled`; the question is back in both windows and its menu open in its pane | all four |
| `anUndoOfAQueuedAnswerIsUndoneAtOnceWhileAnotherEntrysFlushIsHeld` | tabs | 7.5, case 43 of the reviews' list, by the parity pass's Task 35, in two windows of a device of the test's own: the first, cut off, answers a routine poll declared for `dev-prose`, which waits; it stays cut off while the second finds hera, whose flush sends that answer under the lock `outbox`, its POST held back on its way to hera (`holdBack`), the entry marked `tried`; meanwhile the first answers `dev-menu`'s question and undoes it at once, under the page's stopped clock: its entry is out of the outbox while the other's POST is still held, the strip is clear, and no request was made for it; the POST let go, `dev-prose` takes the poll's answer once; the first finds hera, and over the whole test hera was sent one POST and no DELETE, `dev-menu`'s row offering its answers again and its menu open in its pane | all four |

A whole run has one fleet, and W2's took 73 minutes over the four
projects: it is the coordinator's to make, and was made once the phase had
ended (above, "The whole runs"). At the phase's
end the specs were run in parts, each with a fleet of its own: for each
project the specs that use the fleet in two runs, in their order, and the
others (`gallery`, `look`, `pair`, `policy`, `smoke` and the spikes) in
runs of their own; and after the last fix round each spec by itself, a
project at a time where a spec is long.

### What W2 leaves

By the plan that takes each (the plan's Appendix B), and after them what
is owed before the merge:

- **W3, the chat.** The chat's screen behind the screen a later plan fills;
  `core/chat/`; a chat's message in the outbox, with its move to a draft and
  the Positron turn of C1.6; the Undo that returns from a chat to its item;
  the panel collapsed over a chat; a question pinned in a chat; Done for now
  (`E` on a chat's row, the trailing swipe's); the mark of the last message
  seen; a swipe corrected by a chat in the time log; Cmd-Shift-Return.
- **W4, the dashboard.** The pane behind the Pane control, with its lock and
  its 2 s; a session's detail behind a session's name; the inspector.
- **W5.** History, with Mark unread and the undo of a decision; Health, and
  the freshness line's tap; Settings (the hold, `Double the hold`, the
  full-swipe switch and why it turned off, the time log's export); `/`, `?`,
  `G` and the palette; `Update ready`; the service worker; the Badging API.
- **The plan that builds `security/`.** The answer journal that the client
  is ready to write, the audit's check, the roster watch, and the count of
  the alarms' segment. Until then an answer given on staging is signed and
  not journalled, which that plan allows for when it sets its floor.
- **W7, the parity pass.** Every row of the ledger that this phase left
  `part`; and the end-to-end cases of the reviews' list that went to it
  (above, "The cases the reviews' fixes owe, by number").
- **Before this branch is merged into the first-use line.** The one whole
  run of the end-to-end specs, on one carried gateway and fleet, which was
  the coordinator's, and is made (above, "The whole runs"). The three cases
  that were owed before the merge, 6, 7 and the focus half of 14 of that
  list, are built.

And what the phase found and did not settle, each recorded where it was
found:

- A form's step and a menu of more than four options had no fixture in W2:
  both were drawn from a wire sample and answered in no end-to-end test
  (above, "Positron, hostile text, and the states the fleet cannot reach").
  The gateway stream was asked for a fixture form, and the parity pass has
  both: the fleet opens a form of two questions and its review, and a menu
  of seven options, and `e2e/form.spec.ts` answers each step of the one and
  the sixth and seventh options of the other, each answer judged by hera
  (above, "The digest, judged by the gateway").
- A row of more than three options had its own buttons across its first
  line (the same section). It was ruled (Q27) and had the buttons of a row
  of three; what the ruling cost was that such a row drew no button for
  its menu, More options standing in that button's place. Since J82 no
  answer stands among the buttons at a row's end: a question's options are
  buttons under its lines, More options the last of them past four, and
  every row draws its menu's button (below, "The Inbox page since J82").
- WebKit reports each `select` of the filter's form as an inline style
  (above, "The W2 runbook rows"): a finding against that form, ruled since.
  The native selects stay, and with them the tests' allowance for
  Playwright's WebKit: the parity plan's Q10, (a), by default, which John
  kept (J65). One look at Safari's own console is his row `JD.7`.
- The outbox is read at every tick of a visible tab, three read-only
  transactions a second; folding them into one, or a notice between tabs,
  was parked for the parity pass. (Folded into one by its Task 12: one
  reading, `Outbox.reading`, is one transaction, and the review and the
  counts are of the same reading.)
- A pane shows some eighteen typed lines, and a whole run of W2's specs
  would type 26 to 28 into `dev-prose` and 24 into `dev-positron`, to which
  W3's add 48 and 16: no check of a session's
  pane counts its lines any more (the pre-flight ruling A8; above, "A pane
  shows some eighteen typed lines").

Closed by W7. The lists above stand as the phase left them: what a line says
of the app is of that day, and this paragraph says where each went. The table
of every parked name is the parity plan's
(`docs/superpowers/plans/2026-11-23-web-parity.md`, "Where each parked name
went"); a `J` with a number is John's decision, and `JD`, `JS`, `JW`, `JU` and
`J8` with a number are his rows (below, "John's rows"). The ledger: the rows
that W2 left `part` were closed by Tasks 2 and 3, and Task 43 closed the
ledger, every Swift test accounted for by name and no row `part`. The reviews'
cases: case 8 is Task 11's; 9 to 14, 46 and 49 are Task 31's; 18 to 24, 38 and
39 Task 32's; 26, 28 to 30, 33, 35, 36, 44, 45 and 47 Task 33's; 31, 32, 34
and 37 Task 34's; and 40 to 43 Task 35's. Of case 28, the half that pushes the
chat by No, then chat is not proved end to end, the director's line carrying
that capability off; `test/PARITY.md` says so in its row. The findings above:
a form's step and a fifth option answered end to end, Task 36; the outbox read
once at a tick, Task 12, which also takes the queue on past an entry the
journal refused; and the count of what a whole run types into a pane, which is
Parked beyond W7: nothing a run leaves holds it, and the acceptance run
records the breaker's reading at its end (Task 44, the plan's decision 18).
Parked elsewhere in W2's record: a link's tag that hera refuses twice for its
rate, and Next pressed too soon, Task 14; the lines that stood in flow above
an item's panel under 700, and Q29's browser case at 390 by 479, Task 17; a
row under the notice's pointer, and a press aimed at Undo as the hold ends,
Task 18; Select's picks and its write, the item's menu's deferred focus
return, the decisions of the item's screen that a source pin alone held, N6
and N15, Task 16; the history's entry and the pass, Task 19 (J56); M7, M9,
M10, M11, M18, M19, M21 and M32, the label of zero width, and an item event
whose `id:` spells no seq, Task 15; M31, a personal reply's condition, the
outbox fixes' residues and S9's, Task 30, with Task 12 for the line; the holds
that the other held writes took, Task 13; the closed lists for
`native.router_status`, `reason.code` and `receipt.code`, Task 2; the limit by
address that paced every run, Task 6; spike S2's keepalives, Task 10, watched
in the acceptance run; what `Copy id` says, Task 49 (J62); and the words of
`Reload and lose the reply you began?`, which John accepted as written (J52)
and Task 45 entered in C11.7. John's: hera's 30 whole reads a minute (J48,
kept; `JU.4`); an event written at hera's terminal that reaches open streams
up to 15 s late (the plan's Q8, left as it is, J65); the large type size on a
phone on its side (`JD.5`); what only his devices show of pairing, the stream
and answering (`J8.1` to `J8.9`, `JD.1`); and the rows `JW2.1` to `JW2.5`,
`JS2.1` to `JS2.4` and `JCSS.1`. Parked beyond W7: an answer that waits on the
device goes only while a page is open (7.5, P8); in Chromium with touch the
first tap at a row's end reveals the buttons and opens nothing (the ruling
A4); what the source scans do not see; the foundation's accepted roughnesses
of pairing and the engine; an address that the bundle's tripwire passes,
joined from a scheme and a host; and the flow fixes' four residues, each
accepted and recorded here: a proxy's 4xx is rarer now that hera's nginx is
the one proxy; a draft that turned Positron while the page was hidden is in
memory alone until the next purge; hera's own 400 and 413 can never succeed,
so the entry rightly goes; and an Undo for a hold whose id is out of form ends
when the hold is due. Struck, each answered by the code before the pass began:
the gateway's fixture form and its menu of seven (`dev-fleet menu`, CC-93); a
row of more than three options (Q27); N1's push of the pane from a row's menu;
and what W2 handed to W3, to W4, to W5 and to the plan that builds
`security/`. A change of a pin in `package.json` is the coordinator's to
allow, and no task of the pass made one: it still needs the two npm steps
(above, "Set up").

### John's row on staging

The row that the design's section 13 ends W2 with, which John runs on his
own phone in five steps, stands since the parity pass under "John's rows"
(below) as `JW2.1` to `JW2.5`, written there for the production name by his
decision J55, and has no result yet.

### The idle cover

The coordinator's ruling of 2026-12-01 under J91: "An idle-purged list is
covered, his tap on the cover only lifts it, and what he then sees is a
fresh open, sorted, with text. His first tap after a purge must never land
on a row." The purge of ten idle minutes found nobody at the page: the
list he comes back to is not the one he left, and his first press is aimed
at what he remembers.

- **From that purge the list's place holds one control and no row**
  (`stream-cover`, `Idle for 10 minutes \u00B7 Show the list`;
  `src/ui/stream/StreamScreen.tsx`, `.stream-cover` of
  `src/styles/stream.css`): no row, no tool of the list's and no line of
  it is in the page under it, and the control is most of the window tall,
  so that a press aimed at any row he remembers finds it. The purge that
  a hidden page makes puts no cover there: the page's own cover stands
  then, and the list is opened anew when the page is shown.
- **His press shows the list anew, and does nothing else.** The cover
  goes at the press's click, never as its pointer comes down, so that no
  row is under the pointer while it is down. A key of the list's does the
  same, and nothing else. What comes is a fresh open as any (above): the
  list gathers hera's word and its rows' text, and is drawn sorted.
- **Only the list is covered.** The heading with its count, the freshness
  line, the navigation and, from 700, the item beside the list stand as
  they stood; a press there ends the idle spell for the session and
  leaves the list's cover for his press on the list.
- **Held by** `anIdlePurgedListIsCoveredAndHisFirstPressOnlyShowsItAnew`
  of `e2e/stable.spec.ts` in all four projects, which moves the page's
  clock on ten idle minutes, reads the cover and no row, presses the
  point where an option of dev-menu's row stood, and reads the list drawn
  anew with nothing answered and nothing opened; and by
  `theScreenDrawsTheListAsItStandsAndOpensItAnewOnlyWhereThatIsOwed` of
  `test/ui/stream.test.ts`, which holds the screen's code to the rule.

### An item's screen goes on at his act, since J104

John's ruling J104 (2026-12-02): "when I answer a question by tapping on an
option, I want it to instantly go to the next item for me to answer that
one (rather than prompting me to click a Next button, which really has no
purpose being there)." It reverses the coordinator's ruling of 2026-12-01
on the pass, under which the item's screen stayed on what he had answered
until his own Next, a button in a room of its own at the foot band's end.
That room, its button and the state that kept an answered item on screen
are gone.

- **An act that closes the item shown takes the screen on at the press**
  (`#made` of `src/core/item/screenModel.ts`): an answer by a tap or a
  key, Mark read, Not a question and a confirmed Drop. The item that
  follows is shown in the drawing the press itself makes: the model holds
  it, read whole ahead of time (`view.ahead`), and the screen makes no
  second model for it. That is where the flow took the press, a write of
  the item on its way or entering the outbox, which the flow's marks say
  as its call begins. A press the flow refuses at the tap makes no write,
  a risky answer while hera is not reachable among them
  (`Offline: answer it when hera is reachable.`): the item is in the list
  still, and the screen stays on it under the strip's line
  (`aPressTheFlowRefusesAtTheTapLeavesTheScreenOnItsItem` of
  `test/core/item/screenModel.test.ts`; `aRiskyAnswerOfflineIsRefusedAtTheTap`
  of `e2e/outbox.spec.ts`).
- **What follows is the list's next row** (`ItemPager.next`, `onwardFrom`
  of `src/core/stream/pass.ts`). The pass walks the stream in the order
  the list shows it: the stream's screen tells the session the order of
  what it draws (`InboxSession.listed`, of `StableStream.places`), in a
  layout effect as the drawing is committed and only where the order is
  another than the one last told, so that no drawing writes to what a
  drawing reads (`theListsOrderIsToldTheSessionAsTheDrawingIsCommittedAndOnlyWhenItIsAnother`
  of `test/ui/stream.test.ts`); and that order stays as last said while
  no list is drawn, as in one pane while an item's screen is in front.
  That the stream's page goes on answering with an arrival under NEW, a
  blocking item and nothing opened beside it is held for ten seconds by
  `theStreamWithAnArrivalAndNothingOpenedStaysAnsweringForTenSeconds` of
  `e2e/stable.spec.ts`, in every project and in Firefox
  (`e2e/flicker/flicker.config.ts`, whose Firefox project runs the
  suite's specs in a desktop Firefox as the four projects run them). From
  the
  item shown the pass goes to the row under it, and after the last to the
  first that is left. The item shown keeps its place for that though the
  stream has it no more, as it has an item no longer once a write to it is
  on its way. An item on an unreachable host, a chat whose turn is its
  agent's, and one he passed with a chevron are passed over, as before.
  The header's `3 of 4` counts in the same order.
- **With none left the pass ends at his act** (`view.closedOut`). Beside
  a list the detail read the line the pass ended on, the list's own
  empty line with the time of the sync or what is left, until John's
  word of 2026-12-03 (J126: "If the inbox is empty, there should be no
  content on the right"): the pane says nothing there now, and its bar
  holds what an empty detail's holds, the inspector's button alone
  (`ended` of `src/ui/item/ItemScreen.tsx` and of `ItemBar.tsx`), so no
  chevron or More stands there that cannot be pressed. The code that
  drew the line and its Review is gone; the model still holds the line
  (`view.endLine`), by which the screen knows the pass has ended. In one
  pane the screen gives way to the list, by the way back (`single`
  there). A pass that a chevron ends draws no line either; in one pane
  its bar stays, whose Back is the way out. Held by
  `theBarOfAPassThatEndedBesideTheListHoldsTheInspectorsButtonAloneAndNothingThatCannotBePressed`
  of `test/ui/reason.test.ts` and, in the browser, by
  `aNoticeIsReadAndThePassGoesOn` of `e2e/item.spec.ts`.
- **What he did is the strip's to say**, in the foot band, with its Undo
  through the hold, as for an answer from a row. His Undo brings the
  screen back to the item once the stream has it again, with its options
  live after their settle time. hera's refusal brings the screen back to
  nothing: the strip says why, the item is a row of the list again where
  it stood (J100), and the pass comes to it in its turn.
- **The guard against a second tap is the settle time** (`SETTLE_MS`,
  300 ms; `view.waits`): the item that comes takes no write until it has
  stood, and is drawn as ready meanwhile. Nothing else stands between a
  double tap and the next question, and nothing was lengthened for it.
- **An answer through a sheet goes on once hera holds it**, since a
  refused Send must find the sheet and its words where they were: a
  steward's letter with its condition (`answerWithCondition`), a Reply
  and a typed answer (`sheetEnded`). While the Send is out the item
  stands, the bar he pressed on kept in its place under the line of the
  Send (`ItemView.kept`; `panel-kept` of `src/ui/item/Panel.tsx`), so
  that nothing of the panel moves at his Send or at hera's answer. The
  two acts of the notice of an answer that was not delivered go on in the
  same way once hera has taken one (`redeliver`).
- **Between a form's questions the item stays**, as John's word of
  2026-11-30 has it: the question he answered stands under the line of
  his answer, its options kept in their place, and the model takes the
  next step by itself when hera serves it (`#stepping`), with no Next and
  under no `Changed, show new version`. The review's tap, the form's last
  step, goes on as any answer does.
- **A chat pushed over the item leaves it beneath**: a No, then chat's
  chat and a held Chat about this. Their Undo comes back to the item.
  More, the pane and a copy leave the item open, and move nothing.
- **A write made elsewhere on the page** on the item shown, as an answer
  from its row in the list beside it, takes the screen on in the same way
  (`#takenElsewhere`): the device's mark came on the item while it stood
  free of one. A write to any other item changes nothing in the detail,
  and neither does its Undo (the coordinator's ruling of 2026-12-02: "the
  pane he is reading must not be taken from him by an Undo pressed for a
  different item"): the row comes back into the list where it stood. The
  Undo brings the detail back only to an item it went on from.
- **Where a Next still stands**: on a notice, whose one act it is, and on
  an item that closed by another hand while he read it, each in the bar
  itself (`bar-next`). A notice's Next marks it read and goes on in the
  one press (S8.3); the other only goes on. No Next follows an answer of
  his.
- **The context stays while hera's next word of the item is read.** Each
  word hera says of an item, its hold, its sending, its record, is a newer
  snapshot than the whole copy the screen read, and a snapshot carries no
  context. The newer snapshot is drawn with the context of the copy the
  model holds, where hera served both under one digest
  (`#withItsContext`), until the copy read next replaces it. Held by
  `aNewerSnapshotKeepsTheContextOfTheCopyHeldUntilItsWholeReadComes`.
- **The screen looks again at every change the session takes**
  (`InboxSession.changes`), as before: held by
  `everyChangeTheSessionTakesIsToldEvenWhereNeitherTheStreamNorTheMarksMove`
  of `test/core/app/session.test.ts`, and in the browser by
  `aQuestionMarkedReadLeavesAndThePassEndsOnNoLine` of `e2e/states.spec.ts`.
- **The chevrons and J, K move without answering**, in the list's order:
  down to the row under the item shown, round to the top, each item
  passed once in a pass; up to the row over it.
- **A Drop takes the screen on at the confirmed Drop**, as any answer
  does. The flow marks the question from the press (a Drop's write names
  its item, as a Mark read's does, in `src/core/item/answerFlow.ts`),
  though hera keeps it in the stream until the hold is over; the item's
  screen goes on at the press, and an Undo brings the screen back to it.
  Only a steward's question has a Drop, and since J125 (John's word of
  2026-12-03) it is no row of the Inbox: until then its row left at the
  confirmed Drop like any row he had dealt with (J100) and came back at
  the Undo, and the case held both. Held in the browser by
  `aConfirmedDropTakesItsScreenAndAnUndoPutsItBack` of
  `e2e/zz-steward.spec.ts`.
- **The strip names the answered option by its label** (the owner's word
  of 2026-12-02: `Answered Birch \u00B7 inbox-selftest-live`, where it
  read `Answered 2`), in the list's strip and the item's: `optionSaid` of
  `src/core/lines.ts` gives the label's first line, whole up to 28
  characters and past that cut at a word's end with an ellipsis, and the
  key only where an option has no label. hera's held line names the key,
  so the device's line stands through the hold where it names a label
  (`ownLine`), as a form's step's does; a Positron item withheld holds no
  label, and its line names the key. A form's step reads `Chosen
  {label}` in the same way.
- **Held by** the cases of `test/core/item/screenModel.test.ts`, among
  them `anItemIsLoadedWholeAndItsVersionIsWhatEveryWriteCarries`,
  `thePassGoesOnInTheListsOwnOrderRoundToItsTopAndEndsAtHisActWhenNoneIsLeft`,
  `anUndoBringsThePassBackToTheItem`,
  `after409ItemChangedThePassStaysWhereItWentAndTheItemReadsChangedWhenHeComesBack`,
  `anAnswerFromTheItemsRowTakesTheScreenOnAndItsUndoBringsItBack`,
  `anAnswerFromAnotherItemsRowMovesNothingAndNeitherDoesItsUndo`,
  `aDropGoesOnAndThePassPassesOverItsQuestionThroughItsHold`,
  `markReadGoesOnAndTheTimeLogClosesEachItemWithWhatJohnDid`,
  `theItemThatFollowsAnAnswerTakesNoneUntilItHasStood` and, of a form's
  steps, `aQuestionsTapStaysOnTheItemAndItsNextStepIsTakenByItself`,
  `anUndoneStepKeepsItsBarInItsPlaceUntilItIsHisToAnswerAgain`,
  `theReviewsTapLeavesTheItemAsAnyAnswerDoes` and
  `aStepWhoseNextOneDoesNotComeEndsThePassAndGoesOnToNoOtherItem`; by
  `nextIsTheItemAfterTheOneShownRoundToTheTopAndTheItemAheadIsThatItemOnACopyOfThePass`
  and `theWalkIsInTheListsOwnOrderAndWhatTheListHasNotDrawnComesAfterIt`
  of `test/core/item/pager.test.ts`;
  `noNextStandsInTheFootBandAndTheBarDrawsItsOwnForANoticeAndAClosedItemOnly`
  and `theBarHePressedOnIsKeptInItsPlaceUnderTheItemsLine` of
  `test/ui/item.test.ts`; `theFootBandIsOneRoomOfOneHeightOnEveryScreen`
  of `test/policy/sheets.test.ts`, which holds that the item's sheet
  keeps no room in the band; and in the browser, in all four projects, by
  `anAnswerOnTheItemsScreenShowsTheNextItemAndASecondPressAnswersNothing`
  of `e2e/stable.spec.ts`, which answers from the screen by the first
  press of a double click under a hold, reads the question under it in
  the list in its place, one answer written, and every part of the frame
  where it stood while hera holds the answer, once it is recorded and
  after the strip has gone; by
  `anOptionTapShowsTheNextItemAtOnceAndIsHeldThenRecorded`,
  `anItemJustDrawnTakesNoTapUntilItsWaitIsOver` (the second tap of a
  double tap, where the answered option stood, answers nothing of the
  question that came) and `aNoticeIsReadAndThePassGoesOn` of
  `e2e/item.spec.ts`, `aFormIsAnsweredStepByStepAndItsReviewSubmits` of
  `e2e/form.spec.ts`, `aHeldReplyGoesOnAndIsLoggedAnswered` of
  `e2e/dialog.spec.ts` and
  `aLettersSendGoesOnAndARefusedSendKeepsItsSheet` of
  `e2e/zz-steward.spec.ts`; and, in the desktop projects,
  `anUndoOfAnAnswerFromAnotherRowPutsTheRowBackAndLeavesTheItemBesideIt`
  of `e2e/stable.spec.ts`, where the row comes back at the list's end
  since the hard rule (J117), and no longer where it stood.

### An answer hera keeps since J90

John's ruling J90 (2026-12-01): "I only want to ever answer a question on
my phone once. I do not want an answered question to come back to me to be
answered again." An answer that hera could not deliver is kept as his
answer and tried again by hera itself for ten minutes (the contracts'
C8.21); only when its tries end does he hear of it, by one notice with two
acts. The page's side:

- **The states and the receipts are known.** An item `delivering` or
  `undelivered`, an answer's receipt `retrying` or `undelivered`, and the
  notice action `undelivered` are values this build knows
  (`src/core/wire/enums.ts`), so no such item reads as one to answer at
  the terminal. `about`, the key by which that notice names its question
  and the answer's key, is a key of every item, null on every other
  (`src/core/wire/item.ts`).
- **The device's write is over once hera keeps the answer.** `retrying`
  and `undelivered` are receipts an answer settles in for the flow
  (`FINAL_RECEIPTS` of `src/core/item/answerFlow.ts`): the mark `sending`
  and the Undo go, and the receipt's line passes once in the foot band, as
  a warning. hera's line of an answer that she tries again names the
  option by its key, `Answered 1, not delivered yet: {reason}; trying
  again`; where the item holds that option's label the strip names it by
  the label, as it named the answer in its hold, `Answered Strict, not
  delivered yet: ...` (`saidByLabel` of `answerFlow.ts`, `retryingSaid` of
  `src/core/lines.ts`; the lead's word of 2026-12-04, as for Read's
  lines). What becomes of the answer afterwards is the item's own to say.
- **The row he answered stays in place, closed, and its line follows the
  receipt** (`#following`, `saidOf` and `waitsOn` of
  `src/core/stream/stable.ts`): `Answered 1, not delivered yet: {reason};
  trying again` while hera tries, then the line the answer landed on, or
  `Not delivered: {reason}`. The line is taken from the item's reason and
  its answer's receipt, never from a hold's event. The row is followed
  for as long as its item waits out of the stream (`held`, `sending`,
  `delivering`, `awaiting_confirmation`), and for a minute after it
  closed otherwise. Nothing moves for any of these lines, and the
  question is never a row to answer again.
- **A second answer is hera's to refuse.** The row and the item's screen
  offer none; where one is sent all the same, hera's 409
  `already_answered` reads on the strip in hera's own words, as every
  refusal of an answer does.
- **The notice is an arrival, and reads what it is about.** Its own line
  holds no word of the question: `Your answer {key} to {title} was not
  delivered: {reason}`. On its screen the bar draws, over its buttons, the
  question's words and `Your answer: {key} \u00B7 {label}`
  (`bar-undelivered`), from the copy the device holds of the item it
  names: the session's snapshot where it has the text, else one whole
  read of that item, asked once for a showing and only while hera is heard
  and the page is not idle (`#aboutOf` of `src/core/item/screenModel.ts`).
  A Positron question's text is held as every such text is, in memory and
  until the next purge. With no copy the answer is named by its key alone,
  and the notice's own line is all there is. The words come after the
  notice and move its buttons, so the screen's controls wait their settle
  time anew when they come.
- **Its two acts are his own presses, unheld.** `Try again`
  (`bar-redeliver`) is `POST /v1/items/{notice_id}/redeliver` and `Answer
  differently` (`bar-reanswer`) is `.../reanswer`, each a signed write of
  its own `write_id` and nothing else (`redeliver` of
  `src/core/net/endpoints.ts`, `AnswerFlow.redeliver`,
  `ItemScreenModel.redeliver`). Nothing is held, so there is no Undo and
  no strip. The bar waits while hera is asked, and a second press starts
  nothing. hera's 200 closes the notice: the screen goes on from it then,
  as after any act of his that closes an item (J104; until then it stayed
  on the notice, its bar the line it closed on with Next), and the foot
  band reads `Trying again` or `Open again: the question is at the end of
  the list`. A question opened again is an arrival at the list's end
  (J91): the screen goes on to the row the list has under the notice at
  that moment, and round to its top, as from any item. hera's refusal
  (`item_changed` where the question is undelivered no more, `not_found`
  for a notice that has gone) reads in the band as hera wrote it, and
  the notice stays. The notice's Next marks it read, as any notice's
  does, and is a plain button beside the two acts.
- **Not built.** The row of the notice offers neither act: they are on
  its screen. A chat's pinned questions draw no such notice.
- **Held by** `anAnswerHeraKeepsLeavesNoRowAndTheQuestionOpenedAgainIsAnArrival`
  of `test/core/stream/stable.test.ts`;
  `eachFinalReceiptShowsForTwoSecondsInItsTone` and
  `theNoticeOfAnAnswerNotDeliveredTriesAgainOrOpensItsQuestionAgainUnheld`
  of `test/core/item/answerFlow.test.ts`;
  `theNoticeOfAnAnswerNotDeliveredReadsItsQuestionFromTheItemItNames` of
  `test/core/item/itemScreen.test.ts`; the five cases of "the notice of
  an answer that was not delivered" in
  `test/core/item/screenModel.test.ts`;
  `theNoticeOfAnAnswerNotDeliveredDrawsItsQuestionItsAnswerAndItsTwoActs`
  of `test/ui/item.test.ts`; and in the browser, against the development
  gateway, by `anAnswerHeraCouldNotDeliverLeavesNoRowAndLandsByHerasOwnTry` of
  `e2e/stable.spec.ts`, which answers dev-menu from its row, sets hera's
  switch inside the hold (`agent-inbox disable`), reads the receipt of a
  kept answer on the strip in the foot band with nothing typed and no row
  to answer again (the question has none from his press on, J100), lifts
  the switch, and reads the pane typed by hera's own next try. The switch
  is hera's for every answer: while it is set every other question is one
  for its terminal alone, which is no row of the Inbox (J123), so its row
  is a row of what was, which stands in its box while his pointer rests
  on the list under it or on it, and leaves by itself where his pointer
  rests on no part of the list (J147). The case holds that rule of the
  rows above his answer and of what stands under his pointer, and so
  stands alone: until 2026-12-04 it held that no row above moved, which
  was true only of the list that the cases before it in the file leave,
  with dev-menu's question the newest and first. The notice's screen and its two acts are held in the browser, in
  all four projects, by
  `tryAgainOnTheNoticeOfAnAnswerNotDeliveredDeliversTheSameAnswer` and
  `answerDifferentlyOnTheNoticeOpensTheQuestionAgainAsAnArrival` of
  `e2e/stable.spec.ts`: the development fleet ends dev-menu's answers
  undelivered at once (`dev-fleet set dev-menu undelivered=at_terminal`);
  the question has no row to answer;
  the one notice arrives at the list's end; its screen reads the
  question's words and `Your answer: 1` with the option's label; Try
  again, with the cause lifted, has the pane typed the same answer, and
  the screen goes on from the notice under `Trying again`; Answer
  differently takes the screen on from the notice under `Open again:
  ...`, and the question is a row once more, beside the item an arrival
  at the list's end, and takes another answer, which is delivered.

### The foot band since J95

John's ruling J95 (2026-12-01): "For momentary status lines ... show it at
the bottom so that the text on the screen does not hop up and down when it
reveals and then removes the notice." Every line of the page that comes for
a moment and goes again is drawn in one band at the foot of the screen,
whose room is there always.

- **One band, one height, on every paired screen.** The frame draws it once
  (`src/ui/Frame.tsx`, `foot-band`): under 700 it is the last part of the
  one pane, under the scroller and over the navigation; from 700 it is the
  last part of the detail, and the list has none. A whole pane, an item's
  screen, a chat, a side screen or the review, is handed the band with what
  the frame pins, and its own sheet puts it at the screen's foot, under
  whatever the screen pins there: an item's panel, a chat's composer, a
  detail's buttons. Its height is the undo strip's at its tallest, 66 CSS
  pixels at the default size of type (`.foot-band` of
  `src/styles/base.css`), with a line in it or with none, so nothing above
  it moves when a line comes, changes or goes, and the band itself stands
  at the same place on every screen.
- **What stands in it.** The page's notice line (4.9: `Copied`, a refusal's
  line, a link that names no item) and the undo strip (4.11: the hold with
  Undo and its bar, `Sending`, `\u2713 Recorded`, `Not sent` and its
  reason). Each is in the page from the start, with no box while it is
  empty. The strip's Undo is never covered (the coordinator's ruling of
  2026-12-01: "the strip wins"; one row stays): while a strip offers its
  Undo the notice board gives way and shows nothing, and the notice it
  had, or the latest it is given meanwhile, waits and is shown once the
  Undo has gone, a success for four seconds of its own from then
  (`NoticeBoard.yieldTo` of `src/core/notice.ts`, told by `src/ui/App.tsx`
  of the flow's strip). Over a strip that offers no Undo, an outcome's
  line, a notice lies for its own time. A notice whose words need more
  than the room scrolls in itself, and a strip's line is cut at two
  lines.
- **Nothing that passes is laid over a control any more.** Until J95 the
  notice was laid over the top of a pane's scroller and the strip over the
  list's foot under 700, and the strip had a room at the top of a detail
  (the rulings Q25, Q28, Q29, D5, X13 and W7's Task 17, in the sections
  that follow, which read as they were written). Those kept every row and
  control still; the band keeps them still too, and besides stands where
  no row and no option can. The list's scroller ends above the band under
  700 and keeps no room at its foot for a strip.
- **A failed pairing's line is no such line.** It stays until the pairing
  is made again and carries a link, and is laid over the top of the pane's
  scroller as before.
- **What is not in the band yet.** A screen's own status lines are drawn
  where they were: the line under a chat's composer, a field's status line
  in Settings, the lines of a sheet, a detail's and the History's lines of
  a read that failed. Each keeps a room of its own or stands in a dialog;
  none of them is the frame's.
- **Held by** `theFootBandIsOneRoomOfOneHeightOnEveryScreen` and
  `theListsPaneKeepsTheFootBandUnderItsScrollerAndLaysNoLineThatPassesOverIt`
  of `test/policy/sheets.test.ts`,
  `theFootBandIsTheLastPartOfThePaneThatHasItAndHoldsTheNoticeAndTheStrip`
  and `theFrameDrawsTheBoardsNoticeInTheFootBand` of `test/ui/look.test.ts`,
  and in the browser by `aLineThatPassesStandsInTheFootBandAndMovesNothing`
  of `e2e/stable.spec.ts`, which records the box of every part of the
  frame and of every row, shows the notice and each step of the strip, and
  holds every box to its place (after his Undo the frame and the rows over
  the answered one, whose row is back at the list's end by J117; every
  box again once the page, loaded anew, has opened the list sorted); and by the cases that
  held the old places,
  which now hold the band: `theUndoStripMovesNoRowWhateverBecomesOfIt`,
  `theUndoStripMovesNoOptionWhileTheItemsContextIsBehind`,
  `theNoticeLineMovesNoRowAsItComesAndGoes`,
  `aPressAsTheHoldEndsReachesNoRow` and `aPressOnTheNoticeReachesNoRow` of
  `e2e/stream.spec.ts`, `noLineAboveTheChatsListMovesIt` of
  `e2e/chat-scroll.spec.ts`, `noLineMovesADetailsPanels` of
  `e2e/fleet-detail.spec.ts`, `noLineMovesAnOptionAsItComesAndGoes` of
  `e2e/item.spec.ts`, and the two cases of the item as one page in
  `e2e/states.spec.ts`.

### The list since J91 and J100

John's ruling J91 (2026-12-01): "what I'm looking at on the screen should
never be jumping around and changing." And his J100 (2026-12-02), on what
J91 had been built into for the list: "I think you went a little bit too
far in trying to maintain stability in the user interface. I wanted that
mainly for the question pane. I did not want it for the list of items in
the inbox. If I have answered something or marked it with a checkmark, or
in any other way processed that entry, then it should disappear from being
shown in the inbox immediately. It should not be grayed out and kept
there, because that forces me to have to constantly scroll to the top of
the list and click refresh (every time I want to see what's actually
outstanding for me to respond to)." So the list shows what is outstanding
and nothing else; nothing is sorted into it or put above a row while he
looks at it; and the item's own page is the one that stays pixel-still
(below, "An item's screen goes on only at Next"). The rule is the page's
own, held by `src/core/stream/stable.ts` (`StableStream`) and its tests,
`test/core/stream/stable.test.ts`, and by the cases of
`e2e/stable.spec.ts`.

- **A row he has dealt with is gone at once, at his press.** An answer, a
  Mark read, a Not a question, a Drop or a Done for now of this device's
  takes its row in the drawing that follows the press, before hera has
  said anything: the device's own mark of a write on its way takes the
  item out of the model's rows (`arrange` of `src/core/stream/model.ts`),
  and the list draws no row of an item whose answer waits in the outbox
  either (`current` of `stable.ts`). Nothing greyed is kept in its place:
  the list has no closed row, the component no closed form
  (`src/ui/stream/Row.tsx`), and the sheet no rule for one. The rows above
  stand where they stood, and those under it come up.
- **A row that closes by another hand is gone at once too** (the
  coordinator's call with J100): answered at the terminal, superseded,
  withdrawn, ended. What became of an item is read on its own page and in
  the history, not on a row.
- **Undone or refused, the row stands where it stood.** The list keeps the
  place of a row that may come back as it was: while a write of this
  device's has its item, on its way or queued, and while hera holds that
  write for its Undo, the item out of the stream in the state `held`
  (`mayReturn`). The mark lifted with the item in the stream, by hera's
  refusal or by his Undo, the row is drawn at its place again, as it was.
  Once the write is applied the place is forgotten, and should the item
  come back, as a question opened again by Answer differently does, it is
  an arrival. So that the place is let go of when the hold ends and not at
  whatever drawing comes next, the stream's screen draws the list again at
  each change the session takes (`InboxSession.changes`).
- **The numbers change at the press.** The heading's `Inbox n`, the
  sections' headers, the navigation's badge and the page's title read
  hera's counts less the items he has dealt with on this device that those
  counts still count, each by exactly what hera counts it as
  (`src/core/stream/dealt.ts`, `InboxSession.counts` and `shownCounts`).
  An item is taken out when a write of this device's first has it; it is
  put back when the write lets go of it with the item in the stream still,
  refused or undone; and it is taken out no more once hera's counts have
  been heard with the item out of the stream. hera sends an item's event
  before the counts that follow from it, and in between the number he read
  at his press does not go back up. By the same order of hera's words an
  item that was taken out here, and that hera's counts were then heard
  without, is put into them from when hera's event brings it back into
  the stream, at his Undo of a write hera held or at hera's refusal of
  one, until hera's counts are next heard (`including`): its row and the
  numbers come back in one drawing, where the numbers followed a frame
  later (the flicker probe of 2026-12-02, in Firefox and WebKit). Every
  number was the gateway's then, and nothing counted rows. Since J126
  (2026-12-03; "What the Inbox lists, and what it counts", below) each of
  these numbers counts the rows the Inbox lists, and hera's counts say
  only that she has been heard: no number is drawn before them. The
  app's badge on the device's own icon is hera's number as it was sent,
  C2.6's `badge`, which counts the open blocking and time-sensitive
  items alone: it can be lower than the Inbox entry's number, which
  counts every row, the chats and notices in the rest among them.
- **A fresh open, and nothing else, sorts the list.** At a fresh open the
  list takes the model's rows as they stand: the sections that have a row,
  in the page's order, each newest `since` first (J94; below). A fresh open is
  the stream's screen drawn anew (a load, and each return to the Inbox in
  one column), a change of the filter, the page shown again after it was
  hidden, and a purge of the Positron text. Between two fresh opens the
  order is kept: each row stands at the place it was first drawn at, among
  the rows that are left. Until J147 (below) his own Refresh, a button in
  the list's head, was a fresh open too; there is none now.
- **A row is its item's, and one.** A row's identity in the list is its
  item's id (`ItemSlot.key`), at every open: an item has one row at the
  most, and a row that still stands after a change of the
  filter is the same row to the page, not one made anew. The sections are
  one list for that, each section's head a row of it over its rows
  (`.stream-list` of `src/ui/stream/StreamScreen.tsx`): a row that a
  fresh open sorts into another section, as one under `NEW` into its own,
  is moved, where under a list of its section's own it was taken away and
  made anew. A head stays at the scroller's top while its section's rows
  pass under it, and the next section's head takes its place there.
- **A list that is painted is never sorted anew** (John's word of
  2026-12-03, from his phone: "If I see an option presented to me on the
  screen, what I see should never ever change until I've answered or moved
  on. This means that any new or changed items should always be inserted
  at the end, never at the position I'm currently viewing"). Until that
  day the page shown again after it was hidden owed the list a fresh
  open: on the build of 014df88b the list drew nothing for a moment and
  then the sorted list, and from 2026-12-02 it kept its rows and was
  "sorted anew in one drawing" (`StableStream.reopen(true)`). Either way a
  question that had come while his phone was put away stood at the
  list's top a moment after he had the list before him again, and every
  row under it a row's height lower (read frame by frame in
  `webkit-phone` on both builds: four rows down 154 px, 50 ms after the
  page was shown). Now a page put away and shown again asks nothing of
  the list: its rows stand in their order, what came meanwhile is at the
  end under `NEW`, as an arrival is, and a row's open menu and the key
  selection stand with it. The purge of a page that is put away takes
  the rows' text and nothing else (`StableStream.purged`): each row
  stands at its place, a Positron row of its first line alone since its
  text is gone (C1.6), in its next shape. A fresh open is made only
  where no row of the list is painted: his own filter,
  the idle purge with its cover and a page shown again under that cover,
  and his return to the list from another screen. Held by
  `aListThatStandsIsNeverSortedAnewAndWhatCameMeanwhileIsAtItsEnd` and
  its two neighbours in `test/core/stream/stable.test.ts`, and in the
  browser by `e2e/still.spec.ts`, which reads the list at every
  animation frame (`e2e/support/still.ts`) while the page is put away and
  shown again, and while hera is lost and found again, each with a
  question that came meanwhile: no row that stood has another box, other
  words or another label in any frame, and what came stands after every
  row that stood.
- **There is no Refresh, and a row of what was leaves by itself** (J147,
  John's word of 2026-12-04: "I don't want to ever have to click the
  "Refresh" button. The contents of the Inbox pane should always be
  current and always be actionable. Pressing Refresh should matter so
  little that you should be able to remove the button entirely"). What
  Refresh was pressed for was the rows of what was (the next point), which
  stood until a fresh open so that no row under them moved by no press of
  his. The screen lets such a row go now (`sweep` of
  `src/ui/stream/StreamScreen.tsx`, which names it by its key to
  `StableStream.sweep`; `swept` of `src/core/stream/stable.ts` takes it
  out at the next taking), and keeps the hard rule by which rows it lets
  go, and when: none while a finger or a button is down; where a pointer
  rests on the list, a mouse seen there or a finger that tapped it within
  3 s, only the rows wholly under it, so that what comes up is under the
  pointer too and the row it rests on stays; none where a mouse is over
  the list and was never seen to move there; and every one where no
  pointer rests on the list. A press on a row that has just come up is
  held by the list's stillness, as before. Held by
  `theRowsOfWhatWasTheScreenLetsGoAreTakenOutWhereverTheyStand`,
  `aRowOfWhatWasTheScreenLetsGoIsTakenOutAtTheNextTakingAndNothingOfItIsKept`
  and `aRowHeraReadsAgainIsNoRowOfWhatWasAndIsNotLetGo` of
  `test/core/stream/stable.test.ts`, and the wiring by its words in
  `theRowsOfWhatWasAreLetGoByWhereAPointerRestsAndNoneWhileOneIsDown` of
  `test/ui/stream.test.ts`; and in the browser by four cases of
  `e2e/still.spec.ts`, two with a mouse and two with a finger, whose
  first runs found three faults of the rule as it was first written, each
  put right with them, and a fourth that another run had found the same
  night. The rows were let go once the drawing that made
  them was painted, so a row another hand took where no pointer rested
  under it stood for one frame as a row of what was, dimmed under its
  line, and then went: they are let go in the drawing itself now, before
  it is painted (a layout effect, after the rows' boxes are kept). A page
  that was hidden let every one go: the row under a mouse at rest was
  another when the page was shown again
  (`whatStandsUnderARestingPointerIsChangedByNoHandButHis` went red); a
  hidden page ends a finger's rest alone now (f84dffbc), and besides, a
  leaving that the list is told of while the page is hidden, as for the
  cover that lies over it then, is no leaving of his. A list's scroll was read as his finger's whoever made
  it, and a list scrolled to its end scrolls by itself as it closes up
  after his own tap: a row another hand then took over his finger went
  0.6 s after the tap; a scroll is his only after a touch that the
  engine took for a pan (its cancel). And WebKit tells the page of a
  mouse at the point a finger tapped, when the layout next changes
  there: read as a mouse at rest, it ended the finger's three seconds
  and held the rows above the tap for good; a mouse's move at the point
  a finger last touched is no mouse's.
  A group of what was leaves by the same rule, whole, with the rows
  inside it (`Group.tsx` gives it its key, `data-was-key`; a row inside
  it is named to no end); and a row of what was inside a group that
  still is one is taken out of that group, which stands with the rows
  that wait in it (`swept`). Held by
  `aGroupOfWhatWasLeavesWholeAndARowOfWhatWasLeavesTheGroupItStoodIn`,
  `aGroupOfWhatWasTheScreenLetsGoIsTakenOutWholeAtTheNextTaking` and
  `aRowOfWhatWasInsideAnOpenGroupIsLetGoAndTheGroupStandsWithWhatWaitsInIt`
  of `test/core/stream/stable.test.ts`, and in the browser by
  `aGroupWhoseHostIsFoundAgainStandsUnderAMouseAtRestAndGoesWholeWhenTheMouseLeavesTheList`
  and
  `anItemAnotherHandTakesStandsInsideItsOpenGroupOverAMouseAtRestAndGoesWhenTheMouseMovesAboveIt`
  of `e2e/states.spec.ts`: with the mouse on the first of a host's two
  groups as the host is found again, that group stands as it was and
  the second, under the mouse, is gone at once, in no frame a group of
  what was; and the row hera takes inside an open group stands over a
  mouse that rests under it, and goes when the mouse moves onto the
  group's line.
- **A row that is painted does not go, and does not ask another question,
  by anything but his own press** (the same word of John's, 2026-12-03;
  the coordinator's default of that day). Read frame by frame in
  `webkit-phone` on the build of 014df88b and on main alike: a row hera
  took, answered at its terminal or superseded, went at once and every row
  under it came up by its height (177 px and 154 px seen); and a question
  that changed under the same item id read its new words where it stood,
  "1 All lanes, 2 Changed lanes only" becoming "1 Every record, 2 Failures
  only, 3 No records" in the same row at the same spot. Each stands now as
  a row of what was (`stale` in `src/core/stream/stable.ts`; `was` in
  `screen.ts`; `WasRow` in `src/ui/stream/Row.tsx`): the row as it was
  last drawn, part for part in the same boxes, every control disabled
  where it stood with the words it had, and one line laid over the place
  its age stands in, which takes no room: `No longer waiting`, or
  `Changed: see the end`; and `Answer at the terminal` where hera took
  the item from the Inbox and not from the stream, as her own switch does
  with every question, each then one for its terminal alone (J123): it
  waits still, and the row does not say otherwise (`tookIt` of
  `src/core/stream/screen.ts`; the lead's word of 2026-12-04). The item's new form is at the list's end, under
  `NEW`, as an arrival is. A row whose question hera reads again (the
  item's mark) is drawn as it was meanwhile, with hera's line in that
  place, and is the row it was once hera has read, where it then asks the
  same. An unreachable host's group is held the same way (`GroupSlot.was`;
  `Group.tsx`): where its host is found again, or hera takes the items it
  held, it stands as a group of what was, with the line it had, his to
  open and shut still, each row inside it a row of what was, and the line
  that says what became of it laid over its row's end; the items that wait
  again are rows of their own under `NEW`. Until then it left its place by
  itself, and every row under it came up by a row, and by one more for
  each row it stood open with. Only his own answers, which take its last
  items into the outbox, take the group out at the press. And inside a
  group that still is one, while he has it open, the row of an item that
  another hand takes stands where it stood as a row of what was
  (`#inside`), so that the rows under it, in the group and after it, do
  not come up; the group's line counts the items that wait in it
  (`GroupSlot.count`), and a group he shuts keeps no such row. (How long
  each of these stands is J147's rule, above: while a pointer rests on it
  or under it, and no longer.) A row of what was is no item's: it carries no `data-item`, no key
  moves through it and no write is of it. Of a Positron item it is kept
  through a purge as the row of that item without its text, made anew of
  the item's withheld form, so that no word of it is drawn or kept
  (C1.6; a row's shape is kept as a mark of its words, `markOf`, and
  never as the words). It leaves at his next own action on the list, in the drawing that takes out a row he has just
  dealt with, when the rows under both close up as they do after any
  answer of his (J100, J114), and at any fresh open. A row that offers no
  answer, a chat's or a notice's, reads its item's new words where it
  stands, as before: nothing of it is pressed for an answer, and a chat
  that says more would else leave a row of what it said at every line.
  Held by `aRowWhoseItemHeraTookStandsAsItWasUntilAFreshOpenWhateverHePresses`
  and its neighbours in `test/core/stream/stable.test.ts`, the rule
  itself by `noDrawingPutsARowBeforeARowThatStoodOrChangesTheOrderOfThoseThatStood`
  there, over 2,400 steps of forty sequences, by
  `aRowOfWhatWasIsTheRowItWasInertWithItsLine` of `test/ui/stream.test.ts`,
  and in the browser by two more cases of `e2e/still.spec.ts`.
- **What the Inbox lists, and what it counts** (John's words of
  2026-12-03). J123: "I should never see entries in the inbox that I
  cannot interact with, unless they are critical notices": an item hera
  marks `needs_pane` is no row, a question or a chat; a notice is a row
  whatever it is marked. J125: "99% of the time, messages from stewards
  or conductors are just uninteresting. I care about interacting with
  sessions", and an hour on: "Just omit all conductor and steward
  messages altogether": nothing whose asker is a steward or a conductor
  is a row, a question of theirs too. The asker alone says so, never the
  item's `source`, since `conductor` is the wire's name for the gateway's
  direct route, which every session's chat carries. The same day: "I
  never want to see an Inbox entry whose only button is "Submit
  answers"": a form's review with that one option is no row, and the
  session submits it for him (`src/core/stream/submits.ts`); it is a row
  after all where that submit was refused or undone. J126: "If the inbox
  is empty, there should be no content on the right and no badge": the
  title, each section's number, the Inbox's badge and the page's title
  count the items the Inbox lists (`StreamView.listed`), where they were
  the gateway's counts (C2.6); the title still names each unreachable
  host, `Inbox 11 \u00B7 2 on clio`, with the number of the items gathered
  in that host's groups in the list, so it agrees with the rows under it
  where it read the gateway's number for the host. With no row the
  heading is `Inbox` alone, no zero, and the list's line reads `Nothing
  waiting` with the time of the sync (J133). The rule is the stream
  model's (`arrange` of `src/core/stream/model.ts`), and what reads that
  model's list follows it: the list, the pass an item's screen walks,
  the keys' palette and the filter's choices, whose Steward therefore
  offers nothing. It is a rule of the Inbox: a chat's own screen still
  pins what its asker asks over its composer, a steward's question and
  one that needs its terminal among them (`unlisted` of the model, read
  by `src/core/chat/questions.ts`), and a Fleet detail's panels are of
  the fleet's own items and draw such an item still, under its
  `needsPane` bar. A form's question stays on its screen once he has
  answered it and its next step is taken there (J129, "Stay on the box",
  after J126 had sent the screen on at every step); a step whose next one
  does not come, because the session submitted the review or nothing
  came within 15 s, ends the pass. An item's pane says no line where the
  pass has ended, and beside the list a screen that still stands 1.5 s
  after the Inbox has emptied, with no write of his out, gives way to the
  empty pane (`src/ui/App.tsx`). Held by
  `anItemThatNeedsItsTerminalAndWhatAStewardOrAConductorAsksOrSaysAreNoRows`
  and `everyNumberShownIsTheGatewaysCounts` (the Swift's name) of
  `test/core/stream/model.test.ts`, `aDetailsPersonalPanelsAskHeraForNothing`
  of `test/core/side/panels.test.ts`,
  `whatTheInboxListsForNoRowIsStillPinnedOverItsAskersChat` of
  `test/core/chat/questions.test.ts`, the cases of a form's steps in
  `test/core/item/screenModel.test.ts`, and the source's own words in
  `theScreenResolvesItsTagMakesOneModelAndWritesNoHistoryOfItsOwn` of
  `test/ui/item.test.ts`. Five of the sample stream's eleven items are no
  rows as the sample serves them; a unit case whose subject is another
  rule takes them as rows (`listable` of `test/support/session.ts`).
- **A Positron row keeps its box while its text is away** (the same word
  of John's, 2026-12-03). The page lets go of every Positron text when it
  is put away (C1.6) and asks for it again when it is shown; since the list
  now stands through that, such a row was drawn of its first line alone
  for the time the read took, and of its text after it. Read frame by
  frame in `webkit-phone` with the read held for 2 s: the row 154 px tall
  became 64 px at 38 ms, and the four rows under it stood 90 px higher,
  then came down again as the text returned, 2 s later. The height a
  Positron row has while it is drawn whole is now kept by its item
  (`src/ui/look/keptBox.ts`, a number and nothing of the text), and a row
  of that item drawn without its text is held to that height by one custom
  property on the row, `--kept`, which `viewport.ts`'s `setKept` writes
  and `stream.css` makes the row's least height
  (`.stream .row[data-withheld="true"]`). The text then comes into room
  that is there, and no row under it moves. A row says by `data-withheld`
  that its text is away, and a slot is `whole` only when it is not
  (`stable.ts`, `#item`), so that a row drawn of one line is never taken
  for the row whose options he saw. The heights are forgotten where the
  layout changes. Held by `test/ui/keptBox.test.ts`,
  `aKeptRowsHeightIsWrittenOnTheRowItIsHandedToAHundredthOfAPixel` of
  `test/ui/viewport.test.ts`, the five properties of
  `test/policy/look.test.ts`, and in the browser by
  `aPositronRowKeepsItsBoxWhileItsTextIsAwayAndNoRowUnderItMoves` of
  `e2e/still.spec.ts`, which fails without `keepBoxes` with the lines
  above.
- **A row that offers no answer and reads otherwise keeps the box it
  had** (the same word of John's, 2026-12-03). Such a row, a chat's or a
  notice's, reads its item's new words where it stands, and its line is
  one line or two by them: read in `webkit-phone`, the chat's row of the
  session whose poll he had just answered grew from 104 px to 127 px four
  seconds after his press, and where it then shrank again at the list's
  end the scroller came back and every row came down 43 px. The kept
  order says of a row that it is `held` while it is drawn in another
  shape than the one it was first drawn whole in (`#boxes` in
  `src/core/stream/stable.ts`), and the screen holds a held row to the
  height it had, its least and its greatest (`data-held`;
  `src/ui/look/keptBox.ts`, which now keeps every row's height and not a
  Positron row's alone; `stream.css`): what the new words would take past
  it is not drawn. The row is let go where the list is opened anew, and
  at no press of his (his second word of 2026-12-03: nothing under his
  pointer changes but by his own act on it). A row whose own menu is open
  is not held.
  And a row that comes to offer answers is no such row: it stands as it
  was, a row of what was, and its item's row is at the end
  (`#asksOtherwise`). Held by
  `aRowThatOffersNoAnswerAndReadsOtherwiseKeepsItsBoxUntilTheListIsOpenedAnew` and
  `aRowThatComesToOfferAnswersStandsAsItWasAndItsNewRowIsAtTheEnd` of
  `test/core/stream/stable.test.ts`, `test/ui/keptBox.test.ts`, and in
  the browser by
  `aRowHeraTakesOverARestingMouseStandsThroughHisNextAnswerAndLeavesWhenTheMouseLeavesTheList`
  of `e2e/still.spec.ts`, which reads every frame after his answer.
- **No engine anchors the list's scroller** (`.scroll:has(> .stream)`,
  `overflow-anchor: none`, in `stream.css`). Read in Playwright's WebKit
  with every write of the page traced: at each step of the undo strip's
  bar, ten times a second, the scroller of a scrolled list went from 287
  to 288 and back, and every row with it, with nothing written by the
  page. It is the engine's own anchoring, correcting by a pixel at each
  layout what it had corrected at the last where the rows stand between
  pixels; it stopped in the frame the scroller was told not to be
  anchored. What the anchoring was for the page does itself, alike in
  every engine (the parts above and the kept extent): no row goes from
  above what is shown, since a row of what was stands until the list is
  opened anew. Held by the
  same browser case, in which the rows moved 113 times in two seconds
  before, and by the sheet's pin in `test/ui/above.test.ts`.
- **An option he sees on an item's page is not moved, relabelled or taken
  from under him** (the same word of John's, 2026-12-03). An item whose
  question was answered at its terminal while its page was open lost its
  options in one drawing, and the panel was laid out anew around the line
  that took their place: read frame by frame in `webkit-phone`, the first
  control of the bar stood 107 px lower 1.7 s after the answer. The screen
  kept the bar he pressed on only under his own act (`ItemView.kept`).
  It now keeps the bar he saw whenever the item offers it no longer by no
  press of his there, hera reading the question again, the item asking
  another question under its id, or closed by another hand: `kept.seen`,
  by which the panel draws that bar where it stood, each control disabled
  with the words it had and out of reach (`Panel.tsx`), and draws nothing
  over it. What the item's bar is now, its line and the one button it may
  have (`Changed`, with Show new version; the line it closed on, with
  Next), the screen lays over its own head: a part of no height directly
  under its bar (`item-was` in `ItemScreen.tsx` and `item.css`), over the
  freshness line's room and the top of what scrolls, where no option
  stands and nothing is moved by its coming. The options are his again
  where they stood once hera has read the same question, and the new ones
  come at his own press on Show new version. The options are kept the same
  way where the item's bar becomes another bar with controls by no press
  of his, the one that needs its terminal or whose steward has not read its
  labels: that bar's Pane and Not a question would stand where the options
  stood (on a phone a tap where the first option had been marked the item
  `Not a question`; `anItemWhoseUpdateCannotBeReadTwiceNeedsThePane` of
  `e2e/states.spec.ts`), and are laid over the screen's head with its
  reason. A purge takes the kept bar of
  a Positron item, since its words are that item's text (C1.6): such an
  item's page is still laid out anew when its text goes and comes back.
  Held by `theBarHeSawIsKeptSeenWhileTheItemOffersItNoLongerByNoPressOfHis`
  of `test/core/item/screenModel.test.ts`,
  `theBarHeSawIsKeptSeenAndInertWhenTheItemOffersItNoLongerByNoPressOfHis`
  of `test/ui/item.test.ts`, and in the browser by the two cases of
  `e2e/still.spec.ts` that read every control of the panel at every
  animation frame (`watchPanel` of `e2e/support/still.ts`).
- **The first drawing waits until it is whole.** A list that has drawn
  nothing says `Loading` (`stream-gathering`) and draws no row until hera
  has been heard since the page opened, or is not being asked (a backoff),
  and every row's text is in hand; and no longer than `GATHER_MS`, 1.5 s,
  after which it draws what the store holds.
- **A Positron row waits for its text, and then reads it where it
  stands.** A Positron item's row is not drawn while its text is on its
  way (`InboxSession.rowTextComing`): it comes at the end once the text is
  in hand, and after `READY_WAIT_MS`, 3 s, as it is, withheld. Text that
  comes to a row drawn without it comes into that row, which is taller by
  its line and its answers; and a row whose text is on its way again, as
  after hera's next word of its item, is drawn as it was last drawn
  meanwhile, so that it does not shrink and grow.
- **An arrival comes at the end.** Any item of the stream that has no
  place in the list is put after everything drawn, under the one head `NEW`
  (`section-new`), in the order it came: never into the section it would
  sort into. There is no pill and no holding of arrivals: the stream's
  model (`src/core/stream/model.ts`) holds nothing back either, its
  holding, its pill and the rows it awaited back having gone with the
  tests that were theirs alone (the Swift names among them have their
  reasons in `test/ledger/map.json`). The notice of an answer that was not
  delivered, a question opened again, an unreachable host's group and the
  row of the answers not sent are arrivals as any.
- **A row whose item changed reads the new words where it stands.** A
  change is anything the row shows that John reads or presses (`shapeOf`:
  its title, the words of its line, whether it has a line of marks, its
  option buttons and the options it lists; not the buttons at its end,
  which take no room, are unseen until a pointer hovers, and are held by
  the list's stillness where one comes). The row counts the shapes it has
  been drawn in (`ItemSlot.nth`), by which its writes are withheld for
  `CHANGED_SETTLE_MS`, its open menu is shut and the key selection lets
  go of it. A version that differs in none of that is taken as it is: hera
  says a question it has just read a second time, under another digest and
  in the same words, and an answer from the row is made on the version
  hera holds. The age and the unopened dot are drawn in place too.
- **A host that hera can no longer reach takes its rows,** which no one
  can answer: they are gone from their places, and the host's group, which
  holds them, is an arrival at the end; at the next fresh open the group
  stands in its section. The row of the answers not sent comes at the end
  where none stood, reads how many there are, and goes once there are
  none.
- **The keys walk the rows in the order drawn** (`keyedIds` and
  `keyTarget` of the list).
- **The list's stillness is what keeps a press off the row that came up**
  (`src/core/stream/stillness.ts`): whenever a row leaves, every row that
  stays is held as one that has just come to its place, its controls that
  start a write drawn waiting for `LIST_SETTLE_MS`, 300 ms, and a button
  taking a pointer's click only once the pointer has really moved over the
  row since. So a second press where the answered row stood, the second
  click of a double click or the bounce of a switch, answers no other
  question; and a pointer left at rest answers nothing on the row that
  slid under it, however long it rests there (since 2026-12-02 for
  `REST_MS`, 600 ms, and no longer, and for the settle time alone where
  his own press moved the row: "A real move of the pointer, or the row's
  rest time", above). A finger's tap is a pointer
  moved onto the row it lands on, and only the row's wait holds it. Its
  tests drive it with a list in which rows are also sorted in above
  others, `test/support/movingList.ts`, which is the client's own drawing
  as it was before J91.
- **Not built, and not changed.** The item's page, the foot band, the idle
  cover and Refresh are as they were (Refresh is gone since J147). The words of a row whose answer
  waits (`queued`) are still core's (`src/core/stream/row.ts`,
  `rowActions.ts`), though the list draws no such row.

### The navigation hidden, since J102

John's ruling J102 (2026-12-02): "make it so that I can collapse that
leftmost pane and then just have two panes: the inbox on the left and the
selected item on the right. Otherwise, it just wastes valuable horizontal
real estate."

- **One control hides the navigation's column, and shows it again.** From
  700 the navigation stands at the page's side, a rail of icons up to
  1,099 and from 1,100 the head of the sidebar over the pane that holds
  what a root puts there. An icon button at the end of the list's bar
  (`nav-toggle`, named `Sidebar`, `aria-pressed` while the navigation is
  shown; `NavToggle` of `src/ui/Nav.tsx`) hides that whole column, rail or
  sidebar alike: one choice, one mechanism. The root then says
  `data-nav="hidden"`, and the sheet gives the grid to the list and the
  detail, the list at its own width and the detail the rest, and draws
  neither the navigation nor the pane under it (`base.css`). The
  navigation is in the page all the same, the one tree in every layout.
- **The list's head says where he is.** The bar the control stands in
  holds the heading of the root that is shown, which on the Inbox carries
  the stream's count (`Inbox 4`), so nothing was added for it. There is no
  second navigation: the other roots are reached by showing the navigation
  again, and the three lists by their keys (`G` then `I`, `R` or `F`,
  Cmd-1 to Cmd-3) and by the palette besides. With the navigation hidden
  the Fleet's four entries of the sidebar are not drawn either; the
  Fleet's list holds every section itself.
- **The choice is the device's, and the first drawing has it.** It is one
  record of the page's database, `nav-hidden` in the store `settings`,
  beside John's settings and apart from them, kept only while the
  navigation is hidden (`src/core/store/navChoice.ts`). It is read once,
  with the theme, before the page is mounted (`NavPane` of
  `src/core/app/navPane.ts`, `src/main.tsx`), so a page loaded with the
  navigation hidden never draws it first. The coordinator asked for the
  browser's `localStorage`; the sources' policy P1 has no source use the
  browser's synchronous storage (`test/policy/sources.test.ts`), and the
  design keeps every choice in the database (7.3), so it is kept there. A
  database that cannot be read or written keeps none: the navigation is
  shown, and a choice made holds for the page's life. The record goes
  with the other stores when a pairing ends.
- **Nothing changes on a phone.** Under 700 the navigation is the bar at
  the foot: the control is not drawn, the choice is not read, and the root
  never says it.
- **Not built: a key.** `[` is free on every screen, but a key is a row of
  the key map and an entry of the palette, each asked of the map on every
  screen, a phone's among them, where the entry would do nothing.
- **Held by** the cases of `test/core/app/navPane.test.ts` (the choice,
  its keeping and a store that fails; the record beside the settings);
  `theNavigationHiddenGivesItsColumnToTheListAndTheDetailFrom700` of
  `test/policy/sheets.test.ts`; the three cases of "the navigation's
  control (J102)" in `test/ui/nav.test.ts`; and in the browser, in the two
  desktop projects, `theNavigationIsHiddenShownAndRememberedFromTheListsHead`
  of `e2e/navpane.spec.ts`, which hides it, reads the list at the window's
  edge as wide as it was and the detail to the window's other edge, loads
  the page again and reads the same, does so at 800 wide where the
  navigation is a rail, reads the bar at the foot under 700, and shows it
  again; with `onAPhoneTheNavigationStandsAtTheFootAndHasNoSuchControl` in
  the two phone projects.

### An item's page on a phone, since J116

John's ruling J116 (2026-12-02; the polish wave's audit 3, row 4, which
counted four bars one over another on the phone's item page): "On an item
page the tab bar is not drawn (Back returns to the list, where it is) and
the freshness state moves into the top bar as a dot and a word."

- **Which pages.** The item's own screen and a chat's, in front, in one
  column: the root says `data-pushed="true"` of them and of nothing else
  (`App.tsx`). Each has Back in its bar. A screen pushed over an item, a
  session's pane or detail, a steward's or a topic, is the screen every
  other route draws, with the navigation under it and the whole line in its
  room; so are the screens pushed over a list and the review over Health,
  whose route is their root's. From 700 nothing of this applies.
- **No tab bar.** The sheet draws no navigation under a root that says so
  (`base.css`). The foot band is then the page's last part and takes the
  bottom inset the navigation took, none under an open keyboard; it is of
  the height it has everywhere (J95) and stands at the page's foot, lower
  than on a root's page by the navigation's height. The item's own measure
  of whether it fits its pane counts that inset with the band
  (`src/ui/item/itemFit.ts`).
- **The line in the bar.** The frame hands an item's screen no room for
  the freshness line there, and the room apart, for a side screen over the
  item (`Frame.tsx`). The bar's end holds the line's dot over its first
  word (`freshnessWord` of `src/core/stream/freshness.ts`: `Live`,
  `Offline`; the dot alone for a line that begins with no one word), the
  anchor to Health still, named by the whole line (`freshnessName`), a
  control's least size each way and no wider, so that nothing in the bar
  moves when the line changes. The line's other segments are not drawn
  there. The bar's actions stand a step closer, by which the item's place
  in the stream, two digits each side, is whole from a width of 383.
- **A root from such a page** is two presses, or three from a chat opened
  over an item: Back to where the navigation is, then its entry. The
  specs' `openHealth`, `openSettings`, `openHistory` and `toTheStream` go
  back so first (`e2e/support/appPage.ts`), and `freshnessWords(page)`
  reads the line's words whole on either kind of page
  (`e2e/support/parity.ts`).
- **Held by** `theWordOfTheLineIsItsFirstWordBeforeAJointAndASentenceHasNone`
  of `test/core/stream/freshness.test.ts`;
  `inABarTheLineIsItsDotAndOneWordUnderTheWholeLineAsItsName`,
  `anItemsPageInOneColumnIsHandedTheLinesRoomApart` and
  `theRootSaysThatAnItemsPageIsInFrontInOneColumn` of
  `test/ui/look.test.ts`;
  `anItemsPageInOneColumnHasNoNavigationUnderItAndItsBarHoldsTheLinesDotAndWord`
  and `theBottomInsetIsAddedOnce` of `test/policy/sheets.test.ts`; and in
  the browser by `e2e/pushed.spec.ts`: in the two phone projects, that
  every part of the item's bar and the band stands where it stood while
  the line counts, at an answer, once it is recorded, back from a pane and
  when the line reads `Offline`, that the list's frame is where it was
  after Back, that a chat's page is the same, and that the band's inset is
  no room of the item's; and in the two desktop projects, that an item
  beside a list keeps the navigation and the whole line.

### The Inbox page since J82

John's ruling J82 (2026-11-29): the Inbox page holds only what is current
and can be acted on, laid out by what each item is. The gateway decides
what is in the stream, as ever; the order on the page and what a row
offers are this client's.

- **Three sections, newest first.** The questions (`kind` `poll` or
  `yesno`), then the chats (`chat`), then the notices with every other
  kind, one this build does not know among them. In each the newest
  `since` stands first, then the lesser id (`arrange` and `sectionOf` of
  `src/core/stream/model.ts` and `local.ts`): so J82 had it; J91 turned
  each section round, oldest first, and John's J94 of the same day
  turned it back: the newest is at the top of a list opened anew, and
  what comes while the list is shown still stands at its end (above).
  They take the place of the
  two runs, `BLOCKING n` and `THE REST n`, each oldest first. A section
  with no row draws no header, and the line of an empty stream is as it
  was. The pager, the palette and the questions pinned over a chat walk
  the stream's order as it is handed them, so they follow it.
- **Every list of entries from different times stands newest first (J94).**
  Beside the Inbox's sections: the Fleet's Needs you, by the newest
  activity (`makeSections` of `src/core/side/sections.ts`; until J94 the
  session longest without activity stood first), as its sort by last
  activity already was; Health's alarms that stand, the latest raised
  first (`standing` of `src/core/security/state.ts`), as the acknowledged
  ones already were by their acknowledgement; the review of the answers
  not sent, the newest given first (`src/core/stream/review.ts`), while the
  outbox still keeps and sends them oldest first; and a detail's open
  items, hera's list turned round (`openItemsOf` of
  `src/core/side/detailScreens.ts`). The History was newest first
  already. A chat's thread is no such list: it stays in reading order, the
  oldest message at the top and the newest by the composer.
- **The headers' numbers are the gateway's.** A sync's `counts`, and a
  stream's `counts` frame, gain three integers, `questions`, `chats` and
  `notices` (`decodeCounts` of `src/core/wire/sync.ts`), and the headers
  read `QUESTIONS n`, `CHATS n`, `NOTICES n` (`src/core/lines.ts`). A
  gateway older than that sends none, and so do the counts a device kept
  from one: each is then left out of what is read, and its header reads
  its words alone, `QUESTIONS`, as before the first sync. No row is
  counted in a number's place: what the list shows is not what the stream
  holds while arrivals wait or a filter is on.
- **What the run still means.** An item's `stream`, `blocking` or `rest`,
  lays out nothing now. A row keeps it as `data-run`, and the look draws a
  blocking row's bar at its start, in whichever section; its label says
  `blocking`. The filter's bar counts the rows
  it hides and those of them that are blocking; the navigation's badge
  was `counts.badge` still when this was written, and counts the rows the
  Inbox lists, of both runs, since J126. The answers not sent, counted by run in the
  outbox, head the questions as one row over both runs.
- **A question is answered by a tap.** Its row shows its options as real
  buttons under its lines, each under the option's own words and named
  `Answer {key}: {label}`, Yes and No for a yes/no: the enabled options in
  the producer's order, which is the order the digits answer in, four at
  the most (`ROW_OPTIONS_MOST`), then `More options`, which opens the
  item. The swipe's edge keeps its three and More. They are shown always,
  wrap inside the row, and Tab comes to them right after the row's own
  control. A button is there exactly where the swipe's edge has an answer
  (`mayAct` and an answerable question, `src/core/stream/rowActions.ts`):
  never on a risky or protected item, one that needs the pane or holds a
  value this build does not know, a Positron item whose text is not
  fetched, an item on an unreachable host, or one whose answer is sending
  or queued; such a row says why by its marks as before. A press goes by
  the rows' writes (`src/core/stream/rowWrites.ts`), on the version drawn,
  by the path `screen`, under the flow's hold with its Undo.
- **The list's stillness holds a tap.** A row that has just come to its
  place draws its buttons waiting and takes no press for the settle time.
  A mouse's click needs, besides, a move of the pointer over the row since
  it came there; a finger that comes down on a row counts as that move
  (`touched` of `src/core/stream/stillness.ts`), since a touch is no
  pointer at rest that a row can slide under.
- **History.** An item the gateway lets go because it is no longer
  current leaves as `resolved_elsewhere` under `moved_on` (`Session moved
  on`) or `nothing_asked` (`Nothing asked`), and a notice as `cleared`
  under `expired` (`Expired {time}`). The words are hera's, served in
  `reason.text`, and the client keeps none of them. Each is listed in its
  day, and counted in no part of the day's line (`todayLine` of
  `src/core/history/days.ts`); `session_ended` counts as it did.
- **A work session's rows say who asks (2026-11-30; C1.6).** hera's sync
  and its history carry no Positron words, so the page asks for the text
  of every row it draws as a sync or a page of the History brings the
  item, with no tick and no row on screen, and holds it in memory alone
  (`#rowsChanged` of `src/core/app/session.ts`). A row on screen is asked
  for again at each version of its item, at the rows' pace. A row that is
  not on screen is asked for once, until a purge takes the text or its
  read fails (2026-12-01): hera's 30 item reads a minute are shared with
  the reads by tag and the reads of an item whole, and a work session
  whose chat moves every few seconds, read again at each version with no
  list in sight, took the reads of the item's screen John was on.
- **A form's steps (2026-11-30; C1.2's Form, C8.18).** A call of several
  questions is one item that steps, a router's card or a session's own
  call. Its row and its panel say the step, `Question 1 of 2`, and
  `Review` at the last (`formStep`). On the item's screen a tap on a
  question's step is an answer as any other, under the hold with its
  Undo, but the item stays on screen (`#answerStep` of
  `src/core/item/screenModel.ts`): once hera serves it in its run again
  under another digest, the next question, the review, or the step its
  dialog was found at, the model takes that version by itself, and its
  options wait their settle time as a new item's do. A step that moved by
  no tap of John's reads `Changed, show new version` as before, and so
  does one that moves after his Undo or after he went to another item.
  The review's tap leaves the item as any answer does; where it has one
  option, the bar's button is filled as the step's one act, and so is
  the row's in the stream. A step's
  receipt, `sent` with the code `chosen`, shows its line on the strip as
  a success and is awaited no further, where a steward's `sent` is
  watched for the steward's turn. Through its hold the strip says which
  step the tap was, in the device's own words, which hera's held line
  does not replace: `Chosen 2 \u00B7 question 1 of 2 \u00B7 <title>` for a
  question, and `Submitting answers \u00B7 <title>` for a review of one
  option (`chosenStep`, `submittingAnswers`); a review of several
  options reads hera's `Answered` line as any answer does. A form pinned over a chat's composer
  is not changed by this: it steps as it did.
- **A typed answer (2026-11-30; C8.19, C3.3).** An item whose Reply hera
  enables via `native-text` takes John's own answer, typed by the gateway
  into the session's question. It is the Reply's own sheet, call and
  body, held, undoable and signed, and nothing new on the wire but the
  `via`. Its text is one line of 1 to 500 characters (`typedRefusal` of
  `src/core/item/replyText.ts`), and the sheet says that limit under its
  field. A line break in the sheet's text, pasted or made by Shift-Return
  (Return alone sends: John's J115 of 2026-12-02, `returnStep` of
  `src/ui/item/returnSends.ts`), is refused at Send with `One
  line only: no line break or tab.` and the text kept, as a Reply's is,
  and never made a space: hera types the text as John wrote it or not at
  all. hera's own refusals (`secret_text`, `unseen_text`,
  `placeholder_text` and the rest) keep the sheet open on the text with
  their line and bind nothing; a receipt `refused` puts the text back
  for another try, and `uncertain` does not. Where Reply is not enabled,
  the greyed Reply and its one reason line stay as they were. Where it
  is live, the Chat that hera greys on such an item is left out of the
  bar with its reason (`answerBar`): under the two buttons the line `A
  typed answer: answer at the terminal` read as if typing were off.
- **Previews (C8.16).** An option's preview comes in the context as a
  fenced block, which keeps its lines and scrolls sideways in itself, so
  that the page is never wider than the window.
- **A hold's commands (2026-12-04).** The one context whose fenced blocks
  do not scroll in themselves is that of a call that pi-warden held, the
  item whose risk stands on the rule `warden-hold` (`wardenForm` of
  `src/core/lines.ts`; `data-commands` on the context, `Context.tsx`):
  its blocks are the commands that he reads to approve them, and each
  wraps inside its box and breaks a long word where it must, as the
  command's own block does. On a phone a held command of 500 characters
  on one line had shown 44 of them, in a box to be dragged eleven widths.
- **An item that does not fit is one page (2026-11-30).** An item that
  fits its pane keeps the panel pinned under what scrolls, and so does
  one whose context alone is long under a short panel: a panel of no
  more than half the room that leaves the header and the whole question
  in view over it, so that the options stay in reach while the context,
  an option's previews among it, scrolls above them. Any other, a long
  question over options whose descriptions run to several lines, is
  laid out as one page that scrolls: the
  header, the whole question, the context, and then the panel as the
  page's last part, with no scroll of its own, so that it reads from its
  top to its end. The screen reads the heights of its own parts after
  each drawing and when its pane changes (`src/ui/item/itemFit.ts`) and
  says so of itself, `data-flow`, by core's rule
  (`src/core/item/layout.ts`); the sheet lays it out (`item.css`). The
  foot band's room, the undo strip's at its tallest, is in the sum whether
  a strip stands or not, so a strip never changes the layout. On such a
  page what scrolls ends above the band (J95), so that the strip's coming
  and going moves nothing and the last control can be scrolled clear of
  it. The settle time is
  the model's as before. Where the context stands behind its button, a
  short window or large type, the pane's layout is as it was. This
  replaces the cap of the same day that let a tall panel scroll in
  itself under a room of seven rems.

### The fleet at a glance, since J158

John, 2026-12-04 (J158): "Once I finish answering all items in the inbox,
and it takes me to a relatively blank screens, I'd like to see a
one-line-per-session summary of the current health of my entire fleet:
Green if it's currently working; yellow if it's waiting on something, is
paused, or is presently asking a question; red if the goal is showing as
"blocked"; and gray if it's inactive and not presently in any of those
states." And an hour on (J160): "The conductors and stewards almost never
actually 'need' me. Don't show them in the status list."

- **What it is.** One line a session: a dot in its colour, the session's
  title, the Fleet's word for it and its host, under a head that counts
  each colour (`2 blocked \u00B7 5 waiting \u00B7 4 working \u00B7 6 at rest`). Red
  first, then yellow, green and grey, each by title, so that a line moves
  only when its session's colour changes. Lines only: nothing of it takes
  a press, so a line that changes its colour or its place changes no
  control under a pointer. A session that bears a role's mark, the
  director's, a steward's or another conductor's, has no line. The rule
  and its words are core's (`src/core/stream/glance.ts`); the rows are
  the Fleet's own (`FleetModel.fleetRow`), so a line says the word the
  Fleet says.
- **The colours.** A session's goal decides first, where hera serves one
  (John, 2026-12-04: "I can see very clearly that tron-dsv41f is blocked
  (the pi-goal-x status reports it as such). Why is it showing up with a
  green icon and Working?"); then its served status, the nine of C3.8. A
  fleet session carries `goal`, absent or null where nothing is known,
  else `{ state, since }`, the state the record's own word in lower case:
  `active`, `paused`, `blocked`, `budget_limited`, `complete`. A goal
  that reads `blocked` is red whatever the status says, and its line
  says `Blocked`; one that is `paused` or `budget_limited` is yellow and
  says `Paused` or `Budget limited`, unless the status is red already,
  an error being the worse news; `active`, `complete` and a state this
  build does not know decide nothing. Of the status: `working` is green;
  `needs_you`, `limited`, `paused`, `stale` and `unreachable` are
  yellow; `error` is red; `idle`, `stopped` and a status this build does
  not know are grey. *An error is red too:* John names a blocked goal,
  and a session in `error` is as blocked as a session gets (the lead's
  reading of 2026-12-04). The goal is decoded leniently
  (`src/core/wire/fleet.ts`): one out of its form reads as none and the
  session is kept, so a gateway that serves no goal, as the fixture's
  does not yet, draws every line by its status. `since` is the record's
  own time of its last change. *A pause or a resume by John's own hand
  is not written to that record,* so the line can lag those; nothing on
  the page mends it. The Fleet's own list does not read the goal: its
  row keeps it (`FleetRow.goal`) and draws the status as before.
- **Where it stands,** once: in one column under the line of an empty
  Inbox, in the list (`StreamScreen`); beside a detail, in two columns
  and in three, in the detail's pane, which the page clears once the
  Inbox lists nothing (J138) and which is the blank he is left at there
  (`App.tsx`, `beside`; `Frame.tsx`). The list's column is 319 px in two
  columns and 383 to 415 px in three, and at 319 px a title of 24
  characters is cut; the pane is 505 px at a window of 900, 657 at 1200
  and 865 at 1440, and the lines keep to `--measure` there. From 700 to
  about 760 px the pane is a little narrower than the list (305 px
  against 319): it stands in the pane all the same, one rule for a
  layout. An item's screen and a screen pushed over the list keep the
  pane while they stand.
- **It is a view of the fleet while it stands** (`FleetGlance`'s effect;
  `FleetModel.show`): the snapshot is read when it comes, at a `fleet`
  frame of another revision, every 30 s, on a return to the front and
  after a reconnection. It asks for no row's lines. The first form was no
  view, and drew nothing on a page that had shown no Fleet since its
  load.
- **What it does not pretend.** A line as of an old listing is dimmed
  (`data-old`: a listing more than three of its host's periods old, a
  host out of reach, a snapshot read more than 90 s ago) and keeps its
  colour. With no snapshot nothing is drawn: for the moment before the
  first read, and after a purge of Positron text, which the snapshot
  holds in its titles (C1.6). After ten idle minutes the list is under
  its idle cover and reads not clear, so no summary stands beside it
  either; his press on the cover brings both back. Input is a key, a
  press or typing (`watchInput`): a mouse that only moves and a wheel
  are none, so an empty Inbox left open and only looked at loses its
  summary after ten minutes.
- **Every session that is no conductor's has a line,** the stopped among
  them, where the Fleet's own list folds those under their host. The
  fixture fleet draws 17; about 19 fit a phone's list and 28 the pane at
  1440 by 900 before it scrolls, with the list or the pane.

Held by `e2e/glance.spec.ts` ("The fleet at a glance, in the browser",
above), `test/core/stream/glance.test.ts` and `test/ui/glance.test.ts`.

## W3: what is built

W3 is the plan `docs/superpowers/plans/2026-11-17-web-client-chat.md`: the
chat with a session, and the handover of what the chat showed, on W2. This
is the phase as its twenty-two tasks left it, under the rulings that its
pre-flight made of the plan against the code as W2 had built it. A chat is
an item: it opens at the item's route by its tag, stands in the pass that
the item's screen walks, and the item's screen draws the chat's screen in
its own place for an item of kind `chat` (`src/ui/chat/ChatScreen.tsx`),
where W2 drew the screen a later plan fills. What a chat is, which messages
it lists and what a send does are core's (`src/core/chat`), which compiles
without the DOM; the components draw what core gives them and keep no rule.

**The chat's screen** (`src/ui/chat`; the system design's S7.2 to S7.7; the
design's section 8, the Chat row). Its bar holds the way back, the title,
the Pane control, which pushes W2's screen for a later plan, and `Open in
New Window`, an anchor at the chat's own address (D14, 7.8). The list is the
chat's entries, oldest first (`entries.ts`): a message of the agent's as
Markdown where its format says so, under the session's title, folded past
its first lines with Show more unless it is the agent's newest, and the
question it ends with set apart; a message of John's with hera's delivery
line under it, shown as hera composed it, with Undo while the strip's Undo
is that message's hold and Send again where hera offers it
(`listControls.ts`); the dividers of a session started again and of a fresh
context; the lines of input from outside the chat; and the agent's live
line. The pinned bottom (`ChatBottom.tsx`) is the open questions of the
chat's session, each on the item screen's own panel and collapsed while
John writes (`questions.ts`, `pinned.ts`); the chat's chips, hera's words
for the newest question; John's own quick replies, a strip that draws
nothing while his list is empty; the composer, a `textarea` of one to six
rows, which follow its line feeds and, since 2026-11-30, the rows its text
takes as it wraps, measured of the field (`composerFit.ts`), past which it
scrolls in itself, with Send and one line under it for the last send or
the connection;
and Done for now or Next. A chat that takes no text shows hera's reason
under `Answer in the pane`, with the Pane control. hera's two questions
before a message goes, `Send as a command?` and a steward's control by what
it does, are a confirmation over the chat (`over.ts`,
`ConfirmDialog.tsx`). The keys are the key map's (`src/core/app/keyMap.ts`,
`chatKey` of `src/ui/keys.ts`): Cmd-Return or Ctrl-Return sends, with Shift
it sends and goes on, and of the bare keys a chat has J and the down arrow,
C, P, E, Z and Escape and no other, so that no key answers a question
pinned over the composer.

**A chat's messages are in memory** (the design's 7.3; `model.ts`). No
store holds a message that hera served. A chat is read from hera when its
screen shows it, a page of 200 messages, and the page before the oldest
message when John's own scroll brings the list within 200 CSS pixels of its
top; the stream's messages join an open personal chat by id and `rev`; and
after a resync the chat is read again. Of a personal chat the stores hold
its draft (`drafts`), the seq of the last message seen (`marks`) and its
own messages that wait (`outbox`). A chat for which no page has come since
the page was loaded is not listed: it shows no message, reads `Offline:
opens when hera answers` under its composer, and takes no send.

**The handover** (the design's 7.7; C3.4, CC-74), which is safety-critical:
a message, a chip's word, a quick reply and a Send again each name the
newest agent message that the list showed when John tapped, so that hera
types his words only under the question he had read. Where the value is
read: from `DrawnList` (`src/core/chat/drawn.ts`), the record that the list
component writes in a layout effect after every render of it that reached
the DOM, and never from the model or a store; at the tap, synchronously,
before anything is awaited (`atTap` of `src/ui/chat/tap.ts`). What a tap
took is a `ShownAtTap`, a type that `DrawnList.takeAtTap` alone makes and
every send takes, so that an id read anywhere else does not compile as what
a message names (`test/types/tap.typetest.ts`; the scans `shown-name`,
`tap-take`, `tap-await` and `tap-cast` of `test/policy/scan.ts`). The value
stays with the message from that moment:
in the request, in a confirmation's second send, and in the outbox entry of
a message that waits, whatever the chat lists by then. A text that came
back to the composer and is sent from it again is a new tap. The key
`shown_message_id` is always sent, with an id or an explicit `null`, and a
chat that is not listed gives no tap and so sends nothing.

**Sending** (S7.4; the design's 7.5; `model.ts`, `answerFlow.ts`). hera's
202 puts John's message into the list in its hold, with `Message to` and
the chat's title on the strip, whose Undo puts the text back before what
the composer holds. A message that hera did not answer for waits in the
outbox, a personal chat's alone and one John confirmed nothing for, under
`Queued: sends when hera answers`, and goes by itself, under the lock
`outbox`, when hera answers within 600 s of its tap; older, its text goes
back to the composer. A failed call is read in one place, the flow's
`call`.

**Where the list stands** (S7.2; `src/core/chat/scroll.ts`,
`src/ui/chat/listScroll.ts`). `ChatScroll` is the native rule, carried rule
for rule: a list at its end keeps its newest message in sight as messages
join and as the bottom, the keyboard and the window change; a list John has
scrolled back is left where he reads; a chat opens at its first unread
agent message, or at its end. `ChatList` is the browser's rule around it,
built against the native Mac build's fault, a scroll target put back after
a scroll by wheel so that a click missed Send again. The scroll is two
assignments and no other, both in the one adapter (`listScroll.ts`, the one
file under `src/ui/chat` that assigns `scrollTop`; `scanChatScroll`). A
move, to the list's end or to the top of a message's row, is made at once,
in the task that decided it, or not at all: it is refused while John
scrolls, never kept for later and never animated. John scrolls for 200 ms
after each input or scroll event of his, for as long as a finger is down
on the list, and for as long as a pointer is down on the list's own
element, which is its scroll bar (the parity pass's Task 23). And the
place kept: when content above what John reads changes height, the offset
is moved by exactly that much, so that what he sees stays where it was. No style of the
chat sets `scroll-behavior`, and the list sets `overflow-anchor: none`, so
that both engines do the same. The height that an on-screen keyboard leaves
is `--vvh`, written by `src/ui/viewport.ts`.

**A Positron chat is in memory only** (C1.6; P9, extended to a chat). Its
messages, and the chat itself read whole, are held by its model alone and
only while the page may show Positron text; what hera served of it goes at
every purge, when the page is hidden, at `pagehide` and `freeze` and after
ten idle minutes, and is read again when the page may show it. No store is
read or written for its composer, and no message of it ever waits in the
outbox: one that could not be sent stays in the composer under `Not sent`,
kept with its id, so that the same text goes again under it. Its screen and
the page are titled `Positron item` whatever memory holds, and the stores
hold of it the seq of the last message seen and nothing else. A personal
chat whose session moves to the Positron group has its stored draft and its
waiting messages taken out of the stores by the cache's own write of that
snapshot, in the same transaction (`src/core/store/cache.ts`), and its
texts go back to the composer, in memory.

**The chats of a pairing** (`src/core/app/session.ts`,
`src/core/chat/sessionChat.ts`). The session keeps one model for a chat in
a tab, hands the stream's messages on to it, and drops what hera served of
every Positron chat at a purge. `Chat with the session`, on the menu of
every item that is no chat and whose asker has a session, is `POST
/v1/chats`. A held Chat pushes its chat over the item, and its Undo returns
to the item. Next and Done for now go back, where the chat was pushed over
an item's screen (the entry's own word `from`), and else on through the
pass (`goOn.ts`).

**What the pre-flight ruled.** The plan was written before W2 was built,
and these rules stand over its text wherever the two differ:

- D2, as John reversed it on 2026-11-18: John's own typed words for a
  Positron chat, the composer's text and what came back to it, stay in the
  page's memory through a purge, and go at a reload and when the chat's
  screen closes. What goes at every purge is what hera served. No text of a
  Positron chat reaches a store either way.
- D3: text that returns from the outbox to a composer comes with its
  message id. A send of exactly that text goes under that id, with the new
  tap's value, so that hera takes a message once though a call that
  returned nothing may have been taken; an edited text takes a new id.
- D4: one clock for the whole bottom (`still.ts`). Every control there that
  starts a write, a pinned option, a chip, the leaving, a confirmation's
  Send, takes nothing for the settle time, 300 ms, after anything in the
  bottom came, went or changed. Send is not held by that wait: its control
  is John's own text's. It waits a settle time of its own only after the
  model itself joined a text to one the composer held (below, "What the
  fix wave changed"). The list's write controls wait in the same way, and
  anew whenever the screen itself moves the list (`listControls.ts`).
- D5: what stands above the chat's list takes no room from it. The strip
  stood in a room of its own between the bar and the list, and since J95
  stands in the foot band under the bottom, as tall as the
  strip at its tallest, so that none of its steps changes the list's box,
  and the line under the composer has the room of one line at the least: a
  line of one row comes and goes without moving the composer. Since
  2026-11-30 a longer line takes the rows it needs and is cut nowhere:
  hera's reason for a send it refused was cut at the column's end on a
  phone.
- A send hera refuses (2026-11-30): its reason is the line under the
  composer, and the composer keeps the text. Where the refusal is one of
  hera's three switches, which do not end by themselves (`writes_disabled`,
  `breaker_tripped`, `router_drift`), the reason stands by the field in a
  place of its own, in this chat and in every chat it holds for, before a
  word is typed, and Send and the chips take nothing (`chat/standing.ts`).
  The kill switch and the breaker are also read from the health, with no
  send refused yet; a paused path stands against a chat only once hera has
  refused a send by it, since which path a chat's message takes is hera's
  to say. What was learned goes when the health's `writes` or `router_copy`
  change, and when hera is heard anew; nothing of it is stored.
- D16: Done for now from the stream is a row's write, in the row's menu, by
  the trailing swipe and by E, and is none of the row's own buttons; E makes
  it only with the focus inside the selected row and the row in view.
- D32: the rule of who scrolls goes beyond the plan's words, `every scroll
  event the screen cannot prove its own is John's`, in two places, both
  found by the scroll's end-to-end cases and accepted as built. The
  browser's bound of the offset, after a layout that left the list beyond
  its new end, is an event the screen takes for its own, on the proof
  `boundBy` gives and no wider; and John's own act on a control of the list
  ends his scroll, so that the list goes to its end at Send again.

**What the fix wave changed.** A review of the whole branch, after the
phase's last task, left 19 findings and 26 minors standing, and a fix wave
mended all but what it parked by name (below, "What W3 leaves"). The rules
it changed, each under the ruling that made it (W1 to W24), which stand
over the paragraphs above wherever the two differ:

- **A message that may have reached hera is marked so as it is queued**
  (W1). The outbox's record of a chat message carries `tried` from the
  write that makes it wherever the message was POSTed and got no answer,
  or goes under an id that went out before; only a new id refused at the
  tap for being offline is unmarked. A marked message never moves to a
  stored draft at its expiry: it waits for its chat's composer, and goes
  again under its id.
- **A kept id stays kept through every refusal that is not hera's word on
  the message itself** (W2; `bindsNothing` of `answerFlow.ts`): a proxy's
  refusal, and hera's own 401, 429 and 5xx, which it raises before it
  looks the id up.
- **One tap, one word** (W3). A send that was taken is a move of the
  bottom though the bottom's face is what it was, so a second tap of a
  double tap on a chip takes nothing; and hera's chips take nothing while
  the list shows a message of John's in its hold (`showsAHold` of
  `entries.ts`, `chipsWait` of `replies.ts`), as his own strip of replies
  does.
- **Two windows** (W4). A message this window queued that another window
  of the device moved out of the outbox, at its expiry or because hera
  refused that window's send of it, comes back to the open composer with
  its id, under `Not sent` with its Send: at once where the stored draft
  shows the other window's move, and else at the next page of the chat
  that does not list it. One that the other window sent is not put back.
- **The first read of the stored draft costs nothing** (W5). What the
  composer takes before a chat's stored draft has been read, a text handed
  back, an Undo's text or John's own first key, stands before the stored
  draft, each on its own lines, and the store is written once after the
  read; a kept text that hera then lists leaves the composer's head.
- **What moves the bottom** (W6 to W9). Beside what D4 names: a kept model
  taken by another screen (`drawnAnew`); a new newest message of the
  agent's, so that a chip and a quick reply wait before they name it; the
  composer's rows where the model changed them; and, of a pinned bar, the
  offline line's coming and going and each option's and each escape's
  being enabled and its reason (`barFace` of `questions.ts`).
- **Send waits after a join** (W7). Where the model puts a text into a
  composer that holds text, a text handed back, an Undo's, a chip's word
  that stays with John, or the stored draft joined at the first read, Send
  and both of its chords take nothing for a settle time of Send's own
  (`view.sendWaits`), so that a press aimed at John's words alone does not
  send the joined text.
- **The list's write controls wait whenever a row stands elsewhere** (W10).
  The adapter measures the rows' places after every step and tells the
  controls once where a row drawn before and after stands elsewhere or the
  list's box changed (`placesMoved`, `boxChanged` of `listControls.ts`),
  the browser's own bound of the offset among the causes; a scroll of
  John's tells nothing but a changed box, and since the parity pass's
  Task 23 a changed height of what the list draws (`changed`). They also
  wait whenever the bottom's clock moves (`follow`).
- **Whether John writes is core's** (W11; `src/core/chat/writing.ts`,
  `src/ui/chat/part.ts`). The composer's focus begins it; a press or the
  focus elsewhere ends it; a press or the focus on the bottom or on a
  write control of the list (`data-part`) changes nothing, so that a
  pinned option, a chip, Send again and a message's Undo are taken while
  the panels stay collapsed. After such a press the panels stay collapsed
  until John presses or focuses elsewhere. The residual round changed
  three of its rules (below, E1 to E3).
- **The pinned panels scroll in a region of their own** (W12; `chat-pins`,
  `src/styles/chat.css`). The list keeps at least 4.5rem, the bottom takes
  what it needs up to what is left, and the region with the pinned panels
  gives up the rest and scrolls in itself; the chips, John's replies and
  the panel with the composer, its line and the way out never scroll.
- **A confirmation asked behind a pinned question's sheet is cancelled**
  (the minor m26; `behind` of `over.ts`), as under the cover, and is not
  drawn later where the sheet stood.
- **A Positron chat's model lets go of everything as it is closed** (W13),
  what hera served and John's words alike, and the session closes each
  model guarded. The composer's draft write asks the session's snapshot
  too, the model itself takes a turned chat's draft out of the store, and
  the chats hear of a change though a step before them threw (W14).

**The residual round.** The wave's four slices were each reviewed again,
and one more slice, E, built what those reviews left (rulings E1 to E12).
What it changed:

- **A press held on a control keeps John writing through WebKit's blur**
  (E1). While a pointer is down on the bottom or on a write control of the
  list, a blur of the composer to elsewhere or to nothing, and a focus
  elsewhere, end writing no more; at the release nothing ends it by
  itself. In Safari on a Mac a press on Send again or on a message's Undo
  was taken by nothing before, and for an Undo the hold's seconds ran on.
- **A press elsewhere ends writing only where the composer has not the
  focus** (E2). While the composer keeps the focus the blur decides: on a
  desktop the blur follows the press, and on a phone a touch on the list,
  which leaves the field focused and the keyboard up, opens no collapsed
  panel out under the finger. No browser of the fixture fleet shows a
  finger with a keyboard up: the proof on a real phone is John's own row
  (below), scrolling the list by touch with the composer focused and a
  question pinned.
- **A pointer lifted outside the chat is noted as down no longer** (E3).
  Core forgets the pointer when the composer takes the focus and at the
  next press, and the chat's screen hears `pointerup` and `pointercancel`
  on the window for as long as it stands.
- **A closed Positron chat's model keeps none of hera's chips' words and
  no agent message's id** (E4): what a move of the bottom is judged by is
  set again from the emptied drawing at the close.
- **A message the other window sent and John undid there goes again under
  a new id** (E5). hera's page is asked at every departure of a queued
  message, also where the composer or the stored draft already shows the
  words; where hera lists the id the pair is let go, and the words of an
  undone message stand in the composer with no id and no line; where it
  lists no such message the pair stays, and a tried message goes again
  under its own id. While that page does not come the connection's line
  is the newer of the two lines under the composer, and `Not sent` with
  its Send shows once hera answers.
- **The page asked to judge a departure joins the chat's list** (E6), as a
  message of the stream does, and costs John no earlier page he had read
  back to; a page asked for any other reason is the chat anew, and a read
  that failed runs again as what it was asked for.

It also added the cases that the second reviews found wanting, each seen
to fail with its rule taken out of a scratch copy (E7 to E11): W4's rule
that the stored draft shows the other window's move, where this window's
read of the chat fails; the composer's rows alone moving the bottom, and
Send's own wait in the view; a scroll event handed on as John's only
where the rule reads it so; a Positron chat's close by the session's
snapshot alone, with its confirmation and its lines, and the purge's read
of a chat that turned personal; each clause that ends a departure; and
what the model notes of a message as the outbox takes it, where one line
that no order of events reaches went. And two browser cases assert what
their rulings ask (E12): the held press on a pinned option reads that the
pane says once what it took, and the Positron chat's proof searches the
dump's text for each id, so that a key of an object is found too.

What was seen in a browser, each file run by itself at background
priority, on a fleet of its own: `chat.spec.ts` in `webkit-desktop` and in
`chromium-desktop`, 17 passed in each, the four held presses among them;
in `webkit-phone`, 11 passed and 6 skipped, the desktop's; `chat-scroll.spec.ts`
in `webkit-phone` and in `chromium-phone`, 11 passed and 2 skipped in
each; and `chat-positron.spec.ts` in `chromium-desktop`, 4 passed.
`tabs.spec.ts` stages two tabs for an answer and none for a chat's
message, and was not run. The round parked three matters by name (below,
"What W3 leaves").

**How it is held.** `npm test` runs 2,713 tests in 112 files, the Swift
chat cases that have a web counterpart among them, each under its Swift
name: `test/PORT-LEDGER.md` has a row for every Swift chat test file, says
which cases have none (the row `ChatModelContractTests.swift`), and marks
`SessionChatContractTests.swift` `part`, one test of it owed to W4. The
fix wave's unit cases, which are this client's own and no Swift file's,
are noted in the rows whose blocks hold them. The scans and the type tests hold the handover and
the scroll as rules of the source. The end-to-end specs run against the
fixture fleet, whose router copy must carry the handover (above, "The
chat's harness"): the harness's own proof (`chat-harness`); the chat's rows
of phase 2A and the handover's rows (`chat`, `handover`,
`zzz-handover-rows`), with their table above ("The W3 runbook rows"); and
the scroll and a Positron chat, here. `AGENT_INBOX_DIALOG_COMMIT=<id> npm
run e2e -- e2e/chat-positron.spec.ts` runs the last, in under two minutes a
project as its task timed it, and in two and a half at background priority
on a loaded machine.

| Test | Spec | What it holds | Projects |
|---|---|---|---|
| `afterAWheelScrollAClickOnSendAgainHitsSendAgain` | chat-scroll | the plan's Review Focus 4, in `dev-menu`'s chat made long, its menu answered in the pane: Send again under a held message is brought to the middle of the list by the wheel; a message sent from a second tab joins at the list's end, typed into the session, and the session's reply after it; the list's offset and Send again's box are what they were, to the pixel; a click at the place noted before the messages joined hits Send again, once; and the list goes to its end by that act of John's and keeps it through the message sent again and its reply | desktop |
| `afterATouchScrollATapOnSendAgainHitsSendAgain` | chat-scroll | the same by a finger's scroll and a tap | phone |
| `aScrollByKeyIsJohnsToo` | chat-scroll | PageUp on the focused list scrolls it back, and a message that joins then moves nothing | desktop |
| `draggingTheScrollBarWhileTheSessionSaysMoreLeavesTheListWhereHePutIt` | chat-scroll | the parity pass's Task 23, in `dev-prose`'s chat made long, at its end: the mouse comes down four CSS pixels inside the list's right edge, near its foot, and is drawn up by 200 with its button down, which scrolls the list where an engine draws a bar there and leaves it at its end where it draws none: neither of Playwright's headless engines draws one (seen in both desktop projects, the list's box as wide as what it holds and the list at its end after the drag), so the press lands on the list's own padding, the pointer is held on the list's element all the same, and that a real bar's press and lift reach the page so is John's to see on the Mac; with the button down the session says more by `dev-fleet later` and a pass pages it: the message joins at the list's end, the list's offset is what it was, and the list no longer says that it stands at its end, which is the chat's sign of it, a chat having no pill; the lift keeps no move for later; and then the composer's focus takes the list to its end and what the session says next is followed, so the lift was heard | desktop |
| `aMessageThatJoinsUnderJohnsFingerDoesNotMoveTheList` | chat-scroll | a finger comes down on a list at its end and rests: a message joins, and the list's offset is the same while the finger is down and after the lift, no move having been kept for later | phone |
| `aChatSeenWholeOpensAtItsEndAndKeepsItsEndInSight` | chat-scroll | a chat seen whole opens at its end, and a message that joins is brought into sight; with the composer focused and the window made 480 CSS pixels tall, the on-screen keyboard's stand-in, the root says that a keyboard is open, the list is shorter with its end in sight over the pinned bottom, and the composer, Send and the bottom end within the window; taller again, the list is as tall as it was and at its very end | all four |
| `aChatOpensAtItsFirstUnreadMessage` | chat-scroll | with the mark of the last message seen set back to the tenth of thirty messages, the chat opens with the first message above the mark at the list's top, within 2 CSS pixels, and not at its end; a message that joins leaves the list there | all four |
| `thePinnedPanelsScrollInThemselvesAndTheComposerStaysInThePane` | chat-scroll | the fix wave's W12, in a window 390 by 480 with one question pinned whole and no field focused: the composer, Send, Done for now and the whole bottom stand within the chat's pane, the list keeps its least height, 4.5rem, and ends where the bottom begins, the pinned panels hold more than their region shows, and the question's last option, scrolled into the region, shows as much of itself as the region can show and takes a press at the middle of what shows; the same with the composer focused and the question collapsed | phone |
| `focusingTheComposerBringsTheEndIntoSight` | chat-scroll | a list scrolled back by the project's gesture goes to its end when the composer takes the focus; that a send's own act does the same is the two cases of Send again | all four |
| `thePlaceIsKeptWhenEarlierMessagesComeAbove` | chat-scroll | scrolled by the project's gesture to within 200 CSS pixels of its top, the list asks for the page before its oldest message; once that page's twenty messages are drawn above, the message that stood first stands where it stood, within 1 CSS pixel | all four |
| `aShowMoreWhereJohnReadsLeavesTheReadingInPlace` | chat-scroll | a folded message of twenty lines opened by Show more where John reads: its top and the list's offset are what they were. No delivery line changes under it in this case | all four |
| `theUndoStripMovesNoSendAgainOfTheList` | chat-scroll | the pre-flight ruling D5, under the stopped clock and a hold, with the list away from its end and Send again in view: the session's question is answered on the panel pinned over the composer, and through every step of the strip, its coming with Undo, the bar of its hold, Undo gone, the outcome and its emptying, each read at the change of the document, Send again and the list's offset stand where they stood | all four |
| `noLineAboveTheChatsListMovesIt` | chat-scroll | the parity pass's Task 17, in `dev-menu`'s chat made long, at its end, with the session's question pinned over the composer: Chat about this on that question, which in the session's own chat opens nothing, is refused by the test in hera's own form (`refuse`, 422 `chat_unavailable`), and its line is the page's passing notice, laid over the top of the list and gone 2 s on; then, with the stream's opening held, the freshness line gains two segments and wraps. The list's box and its last message's are read before, while and after each line stands, and stand where they stood | phone |
| `theChatIsLaidOutAtTheThreeWidths` | chat-scroll | section 8's widths: in one column the chat is the window above the bottom navigation, and no stream is drawn; at 800 the list and the detail, the chat in the detail; at 1,440 the sidebar beside them; at each the pinned bottom ends within the window, the list ends where the bottom begins, and the document is no wider than the window | all four: one column in the phone projects, two and three in the desktop ones |
| `aChatOpensInASecondTabByItsTag` | chat-scroll | 7.8 and D14: `Open in New Window` is an anchor at the chat's own address, `/item/` and its tag, opened apart; a second tab at that address lists the same chat, and a message sent in the first shows in the second; after Done for now in the first, a third tab at the address reads the chat still, by its tag, with Next; and the session's next question brings the chat's row back | all four |
| `noTextOfAPositronChatOutlivesItsScreen` | chat-positron | P9, extended to a chat, in `dev-positron`'s chat, opened from the menu of a question declared for the session: the screen and the page are titled `Positron item` and the screen says the chat is a Positron one; a message of John's shows with one of hera's lines under it, and the session's reply joins under the session's title; with half a message left in the composer, the history's entry holds the chat's id and the client's own word `from` alone, and nothing the page keeps holds a word; after a reload the chat lists nothing, reads `Positron item` and has an empty composer until its text is read again, and the dump holds no word of the messages, of the half-written one, of the question, of its options, of the session or of that session's pane, no text of a message of the agent's that the list drew before the reload, the session's `Noted.` among them, and no id of a message it drew, under a URL that is `/item/` and 16 hex, with no draft and no waiting message of the chat; read again, the chat lists its messages, and of the chat the page keeps the mark of the last message seen, a seq and a time | all four |
| `hidingThePageDropsAPositronChatsText` | chat-positron | the cover and the purge (section 8; the pre-flight ruling D2): with the chat's messages on screen and half a message in the composer, the page is hidden: it is covered, the chat lists nothing, no message is in the document, no word of one, of the question or of the session is drawn or kept, nor a text or an id of a message that the list drew, and through two of the page's ticks no text is asked for; shown again, the chat lists nothing until the read it then makes has brought its text back, with John's own half-written message in the composer still; listed anew, it opens as a chat opens, the list at its end with the session's reply in sight | all four |
| `offlineAPositronMessageStaysInItsComposer` | chat-positron | C1.6 for a message that cannot be sent (the pre-flight ruling D30): the message's own request is cut on its way, hera in reach otherwise and the page never hidden: the chat stays listed, the text stays in the composer under `Not sent`, and neither the outbox nor the drafts hold anything of it; out of hera's reach, which hides the page for a moment, the chat is not listed and reads `Offline: opens when hera answers`, John's text is in the composer still, and a tap on Send sends and keeps nothing; in reach again the chat lists and nothing is sent by itself; Send then sends it, once, under the id its first send gave it, and each request names what the document listed at its own tap, the tap on a chat not listed having named nothing | all four |
| `aPinnedPositronQuestionIsAnsweredOnlyOnceItsTextIsRead` | chat-positron | 7.6 for a Positron question pinned over the composer: the panel reads its question whole by itself, and while that read is held back it reads `Positron item`, with no question and no option, and nothing is written; its text read, a tap on option A is taken by hera, 202, by the path `screen`, with a digest of 64 hex that is the client's own of the item as hera served it whole; the session's pane takes the answer once, and the guard holds no violation | all four |
| `aPaneOverAPositronChatKeepsItsHalfTypedWords` | chat-positron | John's J59 (the parity pass's Task 20; Review Focus 2), in `dev-positron`'s chat, opened from the Fleet by the session's detail and its Chat, so that nothing is declared and nothing typed: with half a message in the composer, Pane is pushed over the chat and left again, and the chat that comes back is listed before anything of it is read again, with the words in its composer, which no store held meanwhile; and a page that is hidden while the pane stands over the chat keeps them too (John's J66; the fix wave's Task 52, which turned the rule Task 20 built): hidden, the page draws and keeps no word of them and asks nothing of the chat, and with the pane left the chat lists nothing until the read its screen then makes has brought the text back, the words in its composer throughout and in nothing the page keeps | all four |
| `aDrawingOfTheItemsScreenAsThePaneGoesLosesNoHalfTypedWord` | chat-positron | the same keeping in the one moment where it could be lost (the first review of that task): the pane has gone, the chat's screen is drawn again and has not yet taken its model, the page's clock standing, and a change of the window's width draws the item's screen anew; the chat is listed all the same, by the model that was kept and with every read of it held back, and its composer holds the words | desktop |

What the Positron chat's tests found of hera, of the fleet and of the page:

- **A message of John's closes his session's declared question.** hera
  takes the newest message that John sent in a session's chat after a
  declared question of that session was asked for his answer to it, in his
  own words (`gateway/agent_inbox/declared.py`, "John's own words"): the
  question's item is closed as answered, and its panel over the composer
  reads what it resolved on. The way into `dev-positron`'s chat is the menu
  of a question of the session's, so each test declares one, and the three
  that send a message end with their question closed so; the fourth answers
  its own on the pinned panel.
- **`dev-positron` replies `Noted.` to every message,** a moment after the
  message is typed into its pane, and that reply joins its chat as a
  message of the agent's.
- **What is searched for in what the page keeps** (`keepsNoWord`). The
  words of the file's own messages, question and session, in the dump's
  text. Each line of the session's pane as a stored message would hold
  it, without what the pane's program draws before it (`> ` before a typed
  line, the bullet before a response, the composer's prompt): the raw
  lines, with those prefixes, could match nothing. The text of each
  message of the agent's that the list drew, read off the document before
  the reload and before the hide, whole and line by line; and the id of
  every message it drew, in every string of the parsed dump, a record's
  key among them, and in the dump's text as it stands, where a key of an
  object is found too, an id being the surest sign that a message was
  stored.
  A line or a text is searched for as JSON writes it, so that a quotation
  mark or a backslash in it hides nothing; one shorter than ten
  characters, as `Noted.`, is searched for as a whole string, since so
  short a text may stand inside another's words. Two of the pane's lines
  are left out by name, being the fleet's and no session's: the lead of
  every declared question's response, `Declared by the development
  fleet.`, which a personal session's question holds too and the page may
  rightly keep of it, and the composer's footer. Planted in a store, the
  session's `Noted.` and the id of a drawn message each turned its case
  red.
- **A message's request can be cut by itself.** `goOffline` hides the page
  for a moment, which purges, so a Positron chat is not listed after it. To
  see a message that hera did not answer for in a chat that is listed, the
  test cuts the POST of the message alone, by a route of its own, and takes
  Chromium's line for it out of the guard with the lines of `goOffline`.
- **The marks hold two records of a chat.** The item's screen notes that
  John opened the chat, `opened:` and its id, and the chat's screen the last
  message seen, `seen:` and its id, a seq and a time; the second is written
  once the chat is first drawn listed with a message in it, so a chat that
  listed none then has its mark at its next opening.
- **What a field holds is no markup.** The composer's text is the field's
  value, which the document's markup does not hold: the hidden page's
  drawing is searched for hera's words, and John's own half-written message
  is read off the composer.

**A whole run with W3 in it.** W3's own whole run is the coordinator's to
make, after this phase's last task and its fix wave (above, "The whole
runs"). Read from the specs as the fix wave leaves them, W3 adds 164 tests
to a whole run's count and 40 to its skipped: in each project five of
`chat-harness`, four of `chat-positron` and six of `handover`; eleven of
`chat-scroll` and eleven of `chat` in a phone project, ten of
`chat-scroll` and seventeen of `chat` in a desktop one; and the six of
`zzz-handover-rows` in `chromium-desktop` alone. By the times their own runs took, four of the six
files add some 26 minutes over the four projects (`chat` ten, `handover`
six, `zzz-handover-rows` three and `chat-positron` seven); the harness's
twenty tests and the scroll's forty were not timed apart. With W2's 73
minutes, a whole run of the three phases is expected to take close to two
hours. The fix wave ran its files one at a time at background priority on
a loaded machine, where `chat` took three and a half minutes in a phone
project and six in a desktop one, `chat-scroll` four to six in a phone
project, and `chat-harness` under a minute.

`chat-positron.spec.ts` leaves `dev-positron`'s chat in the unread stream,
in its rest run, as a Positron row: hera made the chat for the file's
first call, each message and each reply keeps it there, nothing leaves it
by Done for now in any project, and the gateway keeps its store across the
fleet's resets. Every page loaded at the stream after that file reads the
row's text once where the row stands in the list's box, one `GET
/v1/items?ids=` at the first tick after `live`. The look's idle case, which
runs after every ordinary file of its project and allows no request at
all, gives a page that has gone live the rows' pace and two ticks before
it listens (`ROWS_TEXT_MS` of `e2e/look.spec.ts`), and still allows
nothing after: seen green after `chat-positron.spec.ts` on one fleet, in
`chromium-phone` and in `chromium-desktop`, the two files named in one
invocation with the look's other tests left out by `-g`.

Of hera's typed operations, which it paces by device and counts across
devices for its breaker (30 in a minute, 300 in an hour), W3's ordinary
files make some 33 to 36 in a phone project and 39 to 42 in a desktop one:
one of `chat-harness`, four of `chat-positron`, nine of `chat-scroll`,
eight of `handover`, and eleven to fourteen of `chat` in a phone project and
seventeen to twenty in a desktop one (row 8's real message, which W7 added,
is one of them; the chip's word of the bottom's wait, which W7's Task 34
added in every project, is one more than these counts), as its three sends
that hera refuses with a 422 are counted or not. The four of a desktop
project that the fix
wave added are its held presses: an answer of `dev-menu`'s menu, a chip's
word, a Send again and a message that is undone; the Send again's case
sends a message of its own besides where the chat holds none that was not
sent, as in a run of that case alone. The budget of a project's ordinary
W3 files, 40 by the pre-flight's D18, is 44 in the two desktop projects by
the fix wave's ruling W21.
`zzz-handover-rows` makes ten more in `chromium-desktop`. That is some 154
to 166 in a whole run, each test on a device of its own where it makes more
than two in ten seconds. These counts are an estimate, read from the specs
and counted in no run. W2's own count has not been measured, so the
margin under the hour's 300 is an estimate, and the breaker's reading at
the end of a whole run is the coordinator's to take; it was taken at the end
of the parity pass's acceptance run, and read `not tripped` (below,
"Acceptance run").

### What W3 leaves

By the plan that takes each (the plan's Appendix B, and what the pre-flight
parked by name):

- **W4, the dashboard.** The pane behind the chat's Pane control and behind
  a pinned question's Pane: W3 pushes W2's screen for a later plan, a
  pinned question's with the chat's id as its item and the asker's session,
  so that the pane's host is the fleet's to give. Starting a chat from the
  Fleet's rows and the conductors' list, by the session's `startChat`
  (`SessionChatContractTests.theConductorsOpenTheirsTheSameWay`). The
  pinned questions on a session's and a steward's detail, by
  `OpenQuestions`. A session's detail in P9's end-to-end test.
- **W5.** History's rows of a chat (`Done for now` with its time,
  `Answered 3, then chat`). Health's `Capabilities` line with `Handover`
  (`HandoverWireContractTests.theCopysSixthMarkerReadsFalseWhenAbsentAndIsNamedLast`).
  The key map's sheet, which names Cmd-Shift-Return. The editor of John's
  own quick replies in Settings: the strip is built, and draws nothing
  while his list is empty. The design's 9.3 test of a tab with something to
  lose, which a chat's composer that holds text is.
- **W6.** A chat's notification and its reply from a card, which names no
  message (C7.3).
- **The plan that builds `security/`.** The journal that records a
  message's and a Send again's id, which the chat's endpoints name.
- **W7, the parity pass.** Every row of the ledger that this phase left
  `part`, and each of these, parked by name with what would bring it
  forward:
  - A scroll of John's that no input told of, no wheel, touch or key in
    the 200 ms before, whose new offset is first read by a commit that also
    changes what the list draws, is answered with a move to the end, by the
    native rule's own branch. It is brought forward by John's report that
    the list jumped to its end while he dragged the scroll bar, or while a
    screen reader moved it. The parity pass's Task 23 took the scroll bar:
    a pointer that comes down on the list's element itself is on its bar,
    and John scrolls for as long as it is down and for 200 ms after its
    lift (`ChatList.input`, `pointer` and `pointerup`), so that commit
    moves nothing. The adapter hears the lift on the list's document while
    the pointer is down, and takes a cancelled pointer, and one that moves
    with no button down, for lifted. No headless engine of the run draws a
    scroll bar, so the browser case holds the rule by a press on the list's
    own padding, and a drag of a real bar is John's to try. Left as built,
    for John's VoiceOver row: a screen reader's scroll, which no input
    tells of, is still read as the list's own where a commit reads its
    offset first (`aScrollUnderAPointerHeldOnTheScrollersOwnBarIsJohns` of
    `scroll.test.ts` states it in its last lines).
  - Under 700 the freshness line, the notice line and a failed pairing's
    line stand in flow above the chat's list, as above the item's panel
    with the context behind; the strip, the one part that steps while John
    reads, has its constant room.
  - The strip's constant room while the on-screen keyboard is open, when a
    phone's list is short: a finding for John's row, step 2.
  - The composer growing by rows while John types moves the pinned panels
    above it.
  - A chat opened from an item after the pass had moved on returns, by
    Next, by Done for now and by a held Chat's Undo, to the route's item on
    a new pass, and not to the item it was opened from.
  - A chat beneath a pane or a session's detail is unmounted, and made
    anew at the return: a Positron chat's half-typed text goes when such a
    screen is pushed over it, as John's ruling allows (gone when the chat's
    screen closes); a personal chat's draft is stored, and returns.
  - Done for now's trailing swipe and full swipe on a chat's row, in a
    browser case; `swipeOffer`, the row's writes and the selection hold it
    in unit tests, and E has its case.
  - A row for the chat, and for the item's screen, in `SCREENS` of
    `e2e/support/look.ts`, so that the look's shared browser assertions run
    on them.
  - A browser case with the stopped clock for the bottom's wait: a chip and
    a pinned option that take no tap for the settle time after the bottom
    changed. Unit tests in core hold it. (Built by the parity pass's Task
    34: `aChipAndAPinnedOptionTakeNoTapForTheSettleTimeAfterTheBottomChanged`
    of `e2e/chat.spec.ts`.)
  - The handover's runbook rows in WebKit, should one engine not be enough.
    (The working fixture session for phase 2A's row 8, `Queued; the session
    is working`, which was parked here, is built: `dev-fleet set <title>
    queue=on`, and `row8AQueuedMessageReadsHerasLine` sends a real message.)
  - Folding the tick's reads of the outbox into one transaction: the
    reading now also feeds the messages that wait and the expiry of
    messages, at no new transaction.
  - Two Swift tests that W3 built the rule of and did not carry under their
    names, each named in its ledger row:
    `aChatsFirstPositronSnapshotTakesItsQueuedMessagesOutOfTheOutbox` of
    `InboxStoreContractTests.swift`, and the `resend` record of
    `theJournalComesBeforeTheFirstSignature` of
    `GatewayClientContractTests.swift`.
- **W7, what the fix wave parked,** each under the name its ruling gave
  it, with what would bring it forward:
  - `a Positron chat's words once its screen has gone`: an Undo pressed
    after a Positron chat's screen closed discards the message's words
    without a sign, as John's ruling has them go when the screen closes;
    hera drops the message, nothing is typed and nothing is stored.
    Brought forward by John's answer to one question, whether that Undo
    should give the words back at his return, or by his first report.
    (John answered it on 2026-11-22, J47: the page keeps the words in its
    memory, never stored, and gives them back in that chat's composer when
    it is opened again. Built by the parity pass's Task 20.)
  - `two windows, an Undo pressed in the other window of a message this
    window queued`: the words go to the stored draft and the open composer
    is not told; they come back at the chat's next load.
  - A browser case for two windows and a queued message past its 600 s:
    unit cases with two flows over one database hold the rule, and which
    of two visible tabs ticks first cannot be staged.
  - `a chip or a quick reply tapped again while its first word still
    waits in the outbox sends a second`: the line reads Queued, and the
    double tap is held by the wave's own move.
  - `Send armed at a chat's first drawing by a stored draft`: Send takes a
    press at once in a chat that opens on a stored draft or a text handed
    back.
  - `the on-screen keyboard moves the bottom and begins no wait`, with the
    confirmation's sheet as the keyboard goes: John's row on the phone.
  - The bound's event read before any layout has read the offset is taken
    for John's, and the list is left unfollowed, and the list's controls
    are not told: the safe side for the list, pinned by a unit case of
    `scroll.test.ts`. A content shrink whose bound is read first by its
    scroll event begins no wait of the list's controls. The parity pass's
    Task 23 tells the controls: the adapter's measure of where the rows
    stand carries the height of all the list draws (`Places.contentHeight`),
    and a scroll event of John's under which that height or the list's box
    is another begins the wait of Send again and Undo (`changed` of
    `listControls.ts`; `aJohnsEventUnderWhichTheContentShrankTellsTheControls`
    of `listScroll.test.ts`). The event is John's still, and the list is
    left unfollowed, as that unit case of `scroll.test.ts` holds.
  - `the line of a chat that is not listed shows twice, and may be a
    send's`, a matter of wording.
  - `every keystroke draws the whole list again`: to be measured on the
    phone's row with a long chat. The parity pass's Task 23 built the mend
    without the measure, by the default of the plan's Q29, which John kept
    (J65; his row `JD.8`), since it
    changes nothing he sees: the list's element is made anew only when a
    value it draws from is another (`MessageList.tsx`), the entries are
    the model's one array until the messages change, and the controls are
    core's one map until the list offers others (`ListControls.drawn`), so
    a key in the composer draws no message again. The list's effects run
    after every render still, and measure its rows at each key.
  - `the offline row does not order the flush after the page's learning
    of the newer message`: the handover's offline row and rows 2 and 4 of
    `zzz-handover-rows` share it; unit tests hold the rule.
  - `a tap carries no mark of its chat`: the record and the model are both
    keyed on the session and the chat's id.
  - `the Pane button of a chat that needs the pane is no part of the
    face`.
  - Not a question, a steward's letter sheet and a steward's More on a
    pinned panel, and `a chat's bar: More and Copy id`, with More options
    and Drop. The parity pass's Task 24 built the answering controls, by
    John's J60 (2026-11-24): More options and a steward's letter sheet on
    a pinned panel, and the chat's bar's More with `Copy id` (below, "On a
    question pinned over a chat's composer"). Not a question, a steward's
    More and Drop stay on the item's own screen by that decision.
  - `a screen's reads of an item against the device's 30 a minute`.
  - A refetch replaces the chat's list, earlier pages included; the page
    asked only to judge a message that left the outbox joins it instead
    (the residual round's E6).
  - Two queued messages moved by another window between two readings
    match rule (b) for neither (W4's, that the stored draft is exactly
    the message's text before what the composer holds), so both wait for
    hera's page; closing the
    screen before hera answers can lose both from the composer (they stay
    in the stored draft unless a key overwrote it). W7, with the other
    two-window items.
  - The line `Not sent` with its `Send`, of another text kept in the
    composer, is cleared when an undone message's pair is let go, in a chat
    open in two windows: no word is lost and Send still sends what the
    composer holds. W7, with the other two-window items. (This line, the
    one before it and `two windows, an Undo pressed in the other window of
    a message this window queued`, above, were mended by the parity pass's
    Task 21.)
  - The look's tuning of W12: at 390 by 480 the pinned panels' region is
    65 px against an option of 77 px; the bound holds; the number is
    John's to tune on his phone row.
  - `an answer lost on its way is entered unmarked`: the answer's analogue
    of the wave's mark for a message, to be read against the gateway's
    rule for an answer sent twice.
- **W5, with the editor of John's own quick replies:** the words of his
  strip change under a button with no wait, which cannot happen until the
  editor exists.

And what the phase found and did not settle, each recorded where it was
found:

- **On a question pinned over a chat's composer.** The pinned panel offers
  the question's options, Show new version, Next once the question has left
  the stream, Reply by the one-line text sheet, Chat where it is held (Chat
  about this, and No, then chat), and Pane. As W3 left it, it did not offer
  More options and Drop (the pre-flight's ruling D21), nor Not a question, a
  steward's letter sheet (its Reply with a condition) and a steward's More:
  the bar drew no control for any of them there, and past four options it
  showed the four the item's own bar shows. The item's own screen has them
  all, opened from its row.

  John decided it on 2026-11-24 (J60, the parity pass's Q14): "The answering
  controls". The parity pass's Task 24 built them. A pinned panel, and a
  detail's panel with it, now carries More options past four, whose sheet
  lists every option and answers at a tap, and a steward's letter sheet,
  its `Reply (letter, condition)`, whose Send is one answer with the letter
  and the condition. Each is the item screen's own sheet, over the chat or
  the detail; it is closed under the cover of a hidden page, a Positron
  question's at a purge, and the sheet of every option when its question's
  bar offers its options no more. The press that opens a sheet, a tap in
  the sheet of every option and a letter's Send take nothing for the settle
  time after the chat's bottom, or the detail, last moved
  (`OpenQuestions.moreOptions`, `tapOption` and `answerLetter` of
  `src/core/chat/questions.ts`; `ChatOver` of `src/core/chat/over.ts`). The
  sheet of every option lists the options as they stood when it opened, so
  that none moves under a finger; what a tap answers is judged at the tap,
  of the bar as it then stands. More options itself is drawn as on the
  item's own screen, never waiting: a press inside the wait opens nothing.
  Still not on a panel, by the same decision: Not a question, a steward's
  More and Drop, and on a detail every Chat; each is one tap away on the
  item's own screen.

  The chat's bar has More (`chat-more`) since the same task: its menu holds
  `Copy id`, which copies the chat's id and, since Task 49, says `Copied`
  or `Could not copy.` on the page's notice (J62; below, "A pane's Copy
  says what became of the copy"). The native chat's menu holds one entry, Open in
  New Window, which is the bar's own anchor here, so the menu repeats
  nothing of the bar, and it never offers Not a question. The menu is the
  chat's record's (`ChatOver`): under it only Escape reaches the chat, a
  press elsewhere shuts it, and it goes where a sheet opens, a confirmation
  is drawn or the page is hidden. On a chat the undo strip stands in the
  bar's own layer, so the bar takes the menu's layer while its menu is open
  (`chat.css`), and the menu lies over the strip.
- **The pinned panels scroll in a region of their own, and the room they
  are left is the look's to tune.** Before the fix wave nothing of the
  bottom scrolled, and with a question pinned whole in a short window the
  bottom pushed its own foot, the composer, Send and the way out, under
  the window's (45.75 CSS pixels at 390 by 480, in both phone engines).
  The wave's ruling W12 bounds the panels and not the composer: they
  scroll in `chat-pins`, the composer and the way out stay in the pane,
  and the list keeps at least 4.5rem
  (`thePinnedPanelsScrollInThemselvesAndTheComposerStaysInThePane`).
  Measured in that window, in both phone engines: the pane is 427 high
  over the navigation, the list 72, and the region of the pinned panels
  65, which holds a whole question of 236 and a collapsed one of 186; an
  option of two lines is 77 high, so the region never shows one whole,
  and John reaches the options by a scroll inside the bottom. The least
  height of the list, and so the room the panels are left, is a number for
  John's W3 row on the phone. A scroll of the region by John's own finger,
  wheel or key begins no wait, as for the list; that his own typing and
  the on-screen keyboard move what the region holds without a wait is
  parked above.
- **A device's reads of an item.** A screen spends several of a device's 30
  reads of an item a minute as it opens, and the chat's rows ran into
  hera's 429 on one device (above, "The W3 runbook rows"); each of those
  tests pairs a device of its own. Whether a screen should read so often is
  not ruled on.
- **Touch scrolling in WebKit is dispatched events**, and the on-screen
  keyboard is a shorter window under a focused field (above, "WebKit's
  touch scroll is dispatched events"): a finger and a keyboard on a real
  phone are John's row, below.
- **The frame of the tap is staged in no browser.** No test of a page can
  hold a message in the page's memory and stop the render before a click:
  that a message is named from what was drawn is held in Vitest on the
  record and the model, by the type and the scans, and in a browser as an
  invariant under a race (`whatWasSentIsWhatTheDomListedAtTheClick`).

Closed by W7. The lists above stand as the phase left them: what a line says
of the app is of that day, and this paragraph says where each went. The table
of every parked name is the parity plan's
(`docs/superpowers/plans/2026-11-23-web-parity.md`, "Where each parked name
went"); a `J` with a number is John's decision, and `JD`, `JS`, `JW`, `JU` and
`J8` with a number are his rows (below, "John's rows"). The ledger:
`DialogAppContractTests.swift`'s row,
`aChatsFirstPositronSnapshotTakesItsQueuedMessagesOutOfTheOutbox` and the
`resend` record of `theJournalComesBeforeTheFirstSignature`, Task 2. A scroll
of John's that no input told of, the bound's event read before any layout, and
`every keystroke draws the whole list again` (the plan's Q29, built without
the measure, which John kept, J65; `JD.8`), Task 23; a reader's scroll is
`JD.1`, and the drag of a real scroll bar `JD.12`. The lines in flow above the
chat's list under 700, Task 17, which records the composer's growing as a kept
movement (the plan's Q32, kept by J65). A chat opened after the pass had moved
on, which returned to the route's item (D9), Task 19 (J56): it returns to the
item it was opened from. `a Positron chat's words once its screen has gone`:
John answered it (J47) and Task 20 built it, with a chat that keeps its model
and its typed words under a pane or a detail (J59); the list's scroll place
under a side screen is Parked beyond W7, and a covered Positron chat's words
are kept through a hide of the page since the fix wave's Task 52 (J66; below,
"For John's record"). Done for now's swipes on a chat's row, Task 32. A row for
the chat and for the item's screen in `SCREENS`, Task 11. The stopped clock's
case for
the bottom's wait, Task 34. A working fixture session for row 8, Task 5. The
handover's rows in WebKit, and a browser case for two windows and a queued
message past its 600 s: named in `test/PARITY.md` with why neither is built,
one engine and the unit cases (Task 42). The tick's reads of the outbox in one
transaction, and `an answer lost on its way is entered unmarked`, Task 12.
`two windows, an Undo pressed in the other window of a message this window
queued`, two queued messages moved between two readings (A3), and the line
`Not sent` of another kept text, Task 21, with the words carried on the
channel for a personal chat alone (the plan's Q31, kept by J65). `a chip or a
quick reply tapped again while its first word still waits in the outbox sends
a second`, `Send armed at a chat's first drawing by a stored draft`, `the line
of a chat that is not listed shows twice`, `a tap carries no mark of its
chat`, `the Pane button of a chat that needs the pane is no part of the face`,
the words of the quick replies' strip changing under a button, a refetch that
replaced the chat's list, and a closed session that emptied a Positron chat's
model, Task 22. `the offline row does not order the flush after the page's
learning of the newer message` (m12), Task 35. The controls of a pinned panel
and `a chat's bar: More and Copy id`, Task 24 (J60), with Task 49 for what
`Copy id` says (J62). The link's tag line, Next pressed while the read-ahead
still waits (P4), the unreadable event and the window of 45 s, Task 14; of
that review's third minor, the liveness toggle's masks, no text was found, and
nothing is built or reported for it. John's: `a screen's reads of an item
against the device's 30 a minute` and the rows' fetch pace (J48, kept;
`JU.4`); the strip's room and the bottom under the on-screen keyboard (`JD.2`,
`JD.3`); the pinned panels' region against one option (`JD.4`); a finger's tap
on a chip that is drawn waiting (`JD.10`); and the rows `JW3.1` to `JW3.7`.
Parked beyond W7: the frame of the tap, staged in no browser, and the
connection's line standing where `Not sent` with its `Send` would. Struck,
each answered before the pass began: what W3 left to W4, to W5, to W6 and to
the plan that builds `security/`.

### John's row on staging

The row that the design's section 13 ends W3 with, which John runs on his
own phone in six steps, stands since the parity pass under "John's rows"
(below) as `JW3.1` to `JW3.6`, written there for the production name by his
decision J55 and with a seventh step, `JW3.7`, that the parity pass adds, and
has no result yet.

## W4: what is built

W4 is the plan `docs/superpowers/plans/2026-11-17-web-client-fleet.md`: the
dashboard, on W2 and W3. This is the phase as its twenty-six tasks left it,
under the rulings that its pre-flight made of the plan against the code as
W2 and W3 had built it (E1 to E36). The Fleet is a root of its own, at
`/fleet`. A session's detail, a steward's, a topic and a session's pane are
screens pushed over the Fleet or over an item, each named in its entry of
the history by an identifier of C0.5 and the client's own word, and by
nothing a session or John wrote. The inspector is a fourth pane of a wide
window. What is shown, when hera is asked and which screen holds the keys
are core's (`src/core/side`), which compiles without the DOM; the
components (`src/ui/side`) draw what core gives them and keep no rule.

**The Fleet** (`fleetScreen.ts`, `sections.ts`, `rows.ts`, `header.ts`,
`clock.ts`, `visible.ts`, `fleetModel.ts`; `FleetScreen.tsx` and its rows;
the system design's S10.1 to S10.5 and S11; C3.7, C10.2). The frame's
freshness line stays above the Fleet, so C10.2's header is drawn as two
lines: the freshness line says the connection and the scanner's silence,
and the Fleet's own line under it (`fleet-header`) the rest, `as of {time}`
once the snapshot is old, `{host} {n}`, `remotes {n}`, `{host} unreachable
{age}`, `mail paused on {host}` and the failure line of a reader of the
fleet's. It is one line always, cut at its end, and the list's one line
under it has its room with a line or without one, so that neither moves a
row: `Hidden while this page is idle` after an idle purge, `Nothing to show
while hera is unreachable` with no snapshot and hera not heard, and else
the model's own line where the two above do not already say it. (Since the
parity pass's Task 26 a pane, a session's and a steward's detail, the
inspector and the History say that first line too, each where its own line
stands: below, "What the parity pass's Task 26 built".) Then the
search, whose words live in the page's memory alone, and the sections:
Needs you, Stewards and conductors and Topics, each drawn only while it
holds a row, and the sessions under their hosts as one table, a host's
stopped sessions in a group that opens. Wherever a detail stands beside
the list, from 700, the table's three heads sort it, by host, by status in
C3.8's precedence and by last activity; a phone's one column has no sort. From
1,100 the sidebar holds four entries under Fleet, each of which brings its
section into view. J and K move over the rows, Return and O open the
selected one, C and P are the chat and the pane of the session John reads,
Escape goes back and Z undoes; one screen holds the keys at a time, which
core says (`keys.ts`). Every row opened is an entry of the history (the
ruling E11), and the list holds no control that starts a write, so its rows
may move at every snapshot: a steward's Digest stands on the steward's own
detail (E17).

A session's word is the word of the status hera served (`fleetWord` of
`lines.ts`, and there alone), its reason hera's `reason.text` as it stands,
and a status this build does not know shows its reason and no word. The
client decides only ages and grey, on two clocks that are never compared
(`clock.ts`): a stamp of hera's is aged against the snapshot's `at`, hera's
too, and the device adds what its own clock has counted since it read that
snapshot. A value is grey once its source is three of its periods old; a
session of a host the snapshot marks unreachable is grey from that snapshot
on, its last line with it under one `as of`; and every value is grey once
the device has read no snapshot for 90 s, the Fleet's line then beginning
`as of {time}`. hera is asked for the snapshot when a view of the fleet
opens, at a `fleet` frame of another revision, at the return to the front,
at a reconnection and every 30 s while one is shown; and for the said and
doing lines of the rows on screen alone, which the list counts in its
scroller's box, at most every 2 s, fifty at the most, again after 30 s, and
10 s after an asking that was not served.

**A session's detail, a steward's and a topic** (`detailScreens.ts`,
`detailPace.ts`, `panels.ts`, `screens.ts`; `SessionDetail.tsx`,
`StewardDetail.tsx`, `TopicScreen.tsx`, `OpenItems.tsx`; S10.5 to S10.7).
A session's detail shows its word and reason, what it does, its open items,
its last response, drawn by the parser that draws an item's context, and
Pane and Chat at its foot. A steward's shows its topic and STATUS's line,
its purpose, its members, its decisions and its open questions; Digest, a
held write on the strip with its Undo (`Digest \u00B7 {steward}`); and Read
DIGEST.md, before which hera reads no DIGEST.md. A topic shows its purpose,
its posts and members, and its steward, who opens from it, or `No steward`.
The open items are the item screen's own panels, each in a card, held by
the list that a chat's pinned questions share (`OpenQuestions` of
`src/core/chat/questions.ts`), so that a panel on a detail is held to every
rule a panel over a chat is: it is answered by the version shown, takes
nothing for the settle time after it moved, and reads a Positron item's
text only while the page may hold it. A panel offers its options, Show new
version, a notice's Next, Reply where that is the one-line sheet, and the
Pane; its title opens the item's own screen, which has the rest. Chat asks
hera for the session's chat (`POST /v1/chats`) and opens it as an item, and
a refusal's line is the page's notice. An item's header opens the detail of
the session that asks it, and a steward's question its steward's. A detail
is read when it is shown, every 30 s, and when its row changes.

**The pane, and its one view for the device** (`pane.ts`, `paneLease.ts`,
`paneScreen.ts`, `attach.ts`; `PaneScreen.tsx`; S6.9, C3.2; the design's
7.8). A pane is read, 2 s are waited after its answer, and it is read
again, and it is never written: the screen has no field. The model keeps
the text as hera sent it, and the drawing is bounded so that no text holds
the page up: its last 1,000 lines, 1,000 code points of each with the cut's
ellipsis, every control character but a line's end and a tab drawn as
U+FFFD, all of it the one text of one `pre` and read by no parser. The box
scrolls both ways in itself, opens at its foot, and follows the text down
only while it stands there; the pill `Latest` brings it back. Copy puts on
the clipboard the command that attaches a terminal to the session,
`agent-deck session attach {id}` on hera and `ssh -t {host} agent-deck
session attach {id}` on any other host, quoted for each shell that reads
it, and then reads `Copied` in its own place for about 2 seconds, or `Could
not copy.` where the browser refused (`copySaid.ts`; John's decision J46,
built in W5's fix wave). And one view of the device reads at a time, which is 7.8's third
coordination between tabs, after W2's `outbox` and `front`: the view that
polls holds the exclusive lock `pane`; any other draws `The pane is open in
another window.` with `Show it here`, which asks for the pane over the
channel (`{"t":"pane","op":"take"}`); and a view that draws the line never
takes the pane by itself, though the view that read has gone. hera gives a
device one capture a second, so a tab keeps its views' reads further apart
than that, by the one clock its lease keeps (`PANE_HANDOVER_MS`, 1,250 ms:
hera's second and a quarter over, since two requests sent a second apart
can reach hera less than a second apart). A view that takes the pane over,
or is handed it under a hold, waits the whole hand-over before its first
read; a view that finds the lock free waits only what is left of it since
its tab last let the pane go; and a lease counts its own making as a
letting go, so a page just loaded, as after a reload on a pane, asks for
its first pane no sooner than a hand-over after it was loaded. A tab could
not know when another window last read, so a window that opened a pane
within that gap of another window's read read at once and could be
answered 429 once. Since the parity pass's Task 26 each read is told: the
session tells its tab's lease as the read is asked, and the lease posts
`{"t":"pane-read","at":<milliseconds>}` on the channel, a time and
nothing of the session; a lease that hears one keeps the latest, and a
view that finds the lock free waits what is left of the hand-over since
the latest moment a view may have read, its tab's last letting go or the
latest read known, this window's or another's. A hidden page reads
nothing, lets the lock go and drops the text.
An open pane is also a view of the fleet, as the Fleet itself is: the
snapshot is read when the pane opens, every 30 s while it is open, at a
`fleet` frame, at the return to the front and at a reconnection, so that
the session's host, which Copy's command needs, and whether its session is
a Positron one, which titles the page, are learned, and learned again
after a purge, whatever screen the pane was opened from.

**The inspector** (`inspector.ts`; `Inspector.tsx`; S11). In a window at
least 1,376 CSS pixels wide, where the detail keeps its floor of 28rem
beside it (`INSPECTOR_FROM_EM`, counted from the sheet's own widths, in em), on the
stream and on an item's route, I and a button in the detail's bar show and
hide a fourth pane, whose switch is the tab's own. In a narrower window of
three panes, from 1,100, there is no button, the key is the browser's, and
a switch left on brings the inspector back with the width.
Beside a chat the button stands in the chat's bar and the pane is drawn,
and the key turns the switch there too while no field has the focus (since
the parity pass's Task 25; in the composer the letter is text). It shows the
item the detail shows, or
else the stream's selected row: that item's status line at once, and, once
the selection has rested on it for a second, its session's word and reason,
its last response and its pane, so that J and K through the stream ask
hera for no session they only passed. While the detail shows that very
session's pane the inspector draws none: hera reads a pane for one view.

**All of it is in memory only** (C1.6, S13.13; the design's 7.3). The
snapshot, a `fleet` frame, the rows' lines, a detail, a DIGEST.md and pane
text live in `FleetModel` and in `PaneModel`, one fleet for a pairing, and
in no store, no outbox, no log and no cache storage: neither model takes a
database, and no file under `src/core/side` or `src/ui/side` imports from
`src/core/store` (`scanSideStore`). Every purge of Positron text empties
them before anything is awaited, every session's alike, and a reply that
arrives after a purge is dropped by the epoch its read began in. A
session's detail and its pane survive a reload by their identifier, which
is all their entry holds, and read what they show again; while the session
may be a Positron one the page's title is `Positron item`.

**What the pre-flight ruled on John's behalf**, each his to reverse: the
line `Hidden while this page is idle` (E19; said on a pane, the details,
the inspector and the History too since the parity pass's Task 26, by
the default of the plan's Q20, which he kept: J65); which dot stands beside each
of the nine words (E6); Digest on the steward's detail and on no row of the
Fleet's list (E17); two lines where C10.2 draws one (E18); a refused Chat's
line as the page's notice (E21); every row opened beside a detail an entry
of the history, as the stream's rows are (E11); and what a panel on a
detail offers (E14).

**W4's fix wave.** A review of the whole branch, after the phase's last
task and before the main line's mend of an item's reads was merged in, left
11 findings and 31 minors standing, and a fix wave on the merged branch
mended all but what it parked by name (below, "What W4 leaves"). The rules
it changed, each under the ruling that made it (X1 to X16, and P1 to P4,
the four the phase itself had parked), which stand over the paragraphs
above wherever the two differ:

- **A steward's Digest is sent once** (X1). While a Digest of this tab's
  for a steward is on its way or in its hold, a second for that steward is
  refused in the flow with the first one's line (`digests` of
  `answerFlow.ts`), nothing begun and nothing shown anew; on the detail
  the button waits for the hold, for a settle time after any Digest's
  answer, and takes no later click of a double click (`digest` and
  `digestWaits` of `panels.ts`). One strip line, one Undo, and that Undo is
  the whole of it.
- **A detail's foot waits with the detail, and a chat is asked for once at
  a time** (X2). Chat and Pane at a detail's foot are drawn busy in the
  detail's wait, its first frame among it, since they stand where the
  list's lowest rows stood a frame before, and take no later click of a
  double click (`mayOpen`); the key C goes through the detail's one run of
  writes; and the fleet's model gives two askings for one session's chat
  the one call (`openChat` of `fleetModel.ts`).
- **What he cannot press is not drawn: the audit of 2026-12-04, part C**
  (John's rule, J123 and J141). Five places drew a control that could not
  be used, or a line with nothing to do about it.
  An item on a host hera cannot reach (`health.hosts`): its own screen drew
  its answers live, and hera refuses each with `{host} unreachable: answer
  when it is back.` The bar is now `unreachable` (`answerBar.ts`): that
  line in the answers' place, no answer, no escape. The answers' room is
  kept under the line, laid out and not shown (`AnswersRoom`;
  `.item-bar[data-away]` of `item.css`), and the options are no block of
  what scrolls meanwhile, so that nothing moves when the host is back; the
  Context button, where the panel offers it, is live in that room. The
  answers that come back wait the rest time, 600 ms, as a form's next step
  does (`#stepped` of `screenModel.ts`); and where the host goes while he
  looks at the answers, they stand as he saw them, inert, with the line
  over the screen's head (`replaced`, `overTheHead`). The pinned questions
  of a chat and the panels of a detail take the same bar.
  A session's or a steward's detail of what the fleet does not list: its
  foot drew Terminal view and Chat disabled under `Waiting for hera to list
  it.` Neither is drawn until it is listed; the line stands in their place
  over the room kept for them (`.kept-room` of `base.css`), and reads
  `hera no longer lists it.` once a snapshot is held that does not hold it
  (`footLine` of `detailScreens.ts`).
  The terminal view's Copy, disabled with `Copy waits for the session's
  host.`: not drawn until the host is known, its room kept; the line is
  gone from `lines.ts`.
  A steward the fleet lists with no session: Chat was live and a press said
  only that there is none to chat with. It is not drawn, the screen then
  has no foot, and the client's own line for it (`chatUnavailable`) and the
  model's answer for a chat of no session are gone: `keyChat` gives no
  target, and the opener's type takes none.
  An item in the stream whose answer settled `uncertain` or `not_applied`:
  the bar was one line. Under it now stand Terminal view and Chat with the
  session, for an item a session asks (`toSession`).
  And the audit's 18: a Positron item whose text has not come reads
  `Positron item` in its bar, right as a wait, and read the same once hera
  had refused the read, a 429 for the device's rate or a 404, where no text
  is on its way. The session keeps her line for the last read of an item
  that she refused (`refusedRead`: set in `whole`, gone once a read brings
  the item and at a purge), and the bar says it in the wait's place with
  the session's Terminal view under it (`loading` with `refused`). The
  button's room stands under the wait's line already, not shown, so the
  refusal's coming moves nothing; and the button waits the screen's settle
  time from its coming. While a read is on its way and none was refused the
  bar is the wait's, as it was.
- **The key over a steward's write controls holds no clock's text** (X3).
  A conductor's row has a still form, its line with no age in it
  (`ConductorRow.still`), and what stands over a steward's controls is
  keyed by that: before, the STATUS line's age moved the key at every
  second of the first minute after a post, and held the controls each
  time. `detailTitle` is gone: no function gives a title that names a
  session.
- **The arrows and Space are a focused pane box's** (X4). While a region
  that scrolls by the keys has the focus (`SCROLL_REGION`, which the
  pane's box carries, in the inspector too), Down, Up, Space and
  Shift-Space are no action of any screen and stay the browser's
  (`keyAction`); J, K and Escape are as they were.
- **A detail's panel asks for its item whole only where its snapshot does
  not serve** (X5). A personal item's panel is drawn and answered of the
  stream's snapshot, which lacks only the context that a panel never
  draws: a pass over details spends none of the device's thirty reads a
  minute on them. A Positron panel, a snapshot marked superseded and a
  copy hera's refusal marked stale are still read whole, through the
  session's one reader; and the read for a chat's path from the Fleet is
  the read the chat's screen is then served by, with hera's own line
  where that read was refused for its rate.
- **Four small mends of what is read, kept, copied and logged** (X6). A
  pane's screen model asks for nothing while the page may show no text;
  a pane's or a detail's reply for another session than the one asked is
  kept of none; Copy is off for a host whose name holds a control
  character; and a fault of a detail's panels goes the session's own way,
  which writes a name alone.
- **C, P and O act on a row John sees, and the focus is the selection**
  (X7). On the Fleet's list a row that takes the focus takes the
  selection, by Tab, a script or a press as by J and K; and O, C and P
  on the list's selected row, and Return while no control has the focus,
  act only while that row stands within the scroller's box: else the
  first press brings it into view, selected and focused, and asks hera
  for nothing. Return on a focused control, a row's own among them, is
  that control's own press and is not held to this. Beside a detail C
  and P are that detail's session's, whatever the row's place.
- **Back returns to the row** (X8). A list of the Fleet that is made
  anew, as after Back from a detail or a pane in one column, brings its
  selected row to the centre once and gives its control the focus where
  nothing has it (`FleetPlace`), and the selection outlives a purge.
- **Escape in the search is the search's** (X9): it clears the words,
  then leaves the field, and is Back only outside the field.
- **A panel's title over its own item is the way back** (X10). On a
  detail that stands over the very item a panel shows, the panel's title
  goes back to that item, where before it pushed the path already in
  front and did nothing.
- **The proofs** (X11 to X13). Row 7 reads the age of one session, of a
  last activity the test itself serves, so that it reads the same on a
  fleet of any age; the sort by last activity is held to the exact order
  of times the test set apart, with one session of none; rows 10 and 11
  hold exactly one POST for each write they tap, row 11's Digest pressed
  by a double click; and a `finally` puts the fleet back before it awaits
  anything.
- **The four the phase had parked** (P1 to P4): the pane's first read, the
  rest of hera's gap with a margin, a page just loaded counted (above,
  "The pane, and its one view for the device"); an open pane as a view of
  the fleet (the same paragraph); the inspector offered only where the
  detail keeps 28rem, from 1,376 CSS pixels (above, "The inspector"); and
  the unit suite's four workers, by its configuration (above, "Unit
  tests").
- **A pane's Copy says what became of the copy** (X16, which built
  nothing and left the word to John; built in W5's fix wave as its X14, by
  his decision J46 of 2026-11-22). After a copy the browser took the button
  reads `Copied` in its own place for about 2 seconds, and `Could not copy.`
  after one the browser refused or could not make, as on an origin that is
  not secure; then `Copy` again. The word and its time are core's
  (`CopySaid` of `core/side/copySaid.ts`, `COPY_SAID_MS`): the word is said
  from the copy's outcome, only the latest copy asked speaks, a clock set
  back says `Copy`, and nothing is kept once the screen went. The button is
  the same one meanwhile, under its own test id, and takes a press.
  `copyGivesTheAttachCommand` of `e2e/pane.spec.ts` holds the word in the
  four projects, `Copy`, `Copied`, `Copy`; with the label fixed to `Copy`,
  planted in `PaneScreen.tsx` and put back, it failed in
  `chromium-desktop`, the button never reading `Copied`. That spec's
  clipboard is a stand-in that takes every copy. `Copy id` on a row, on an
  item and on a chat says the same two words since the parity pass's Task
  49, by John's decision J62 of 2026-11-24 (the parity plan's Q12), where
  W2 and Task 24 built them silent: on the page's notice, the session's
  passing line, for that line's 2 s. The rule is `copyId` of
  `core/app/copyId.ts`: the write's answer is awaited, a write that answers
  false, rejects or throws is a copy that was not made, and the line is
  taken away and set again at each outcome, so that a word said again while
  it stands is a notice of its own with its own 2 s. The three screens hand
  it the port's `copyText` and the session's line and make no copy of their
  own. `Copied` is drawn in the success tone and every other passing line
  as a warning, `Could not copy.` among them (`passingTone` of the same
  file, which the root asks for the notice's tone). Three cases hold it in
  a browser, each with a clipboard of the test's own
  (`standInClipboard` of `e2e/support/page.ts`) and a record of what the
  notice said from before the press (`noticeSaid`):
  `copyIdOnAnItemSaysCopiedOnTheNoticeAndCouldNotCopyWhereTheBrowserRefuses`
  of `e2e/item.spec.ts`, `copyIdOnARowsMenuSaysCopiedOnTheNotice` of
  `e2e/stream.spec.ts` and `copyIdOnAChatsMenuSaysCopiedOnTheNotice` of
  `e2e/chat.spec.ts`. So `Could not copy.` now has a browser case, the
  item's, whose stand-in refuses the second copy as a browser refuses one.
  With the stream's case made `return void copyText(itemId);` again, planted
  in `StreamScreen.tsx` and put back, the row's case failed in
  `chromium-desktop`, the notice never reading `Copied`.
- **A pane's heading names its session** (the parity pass's Task 49, by
  John's decision J63 of 2026-11-24, the parity plan's Q15; W4 parked it
  as `the pane's screen names its session`). The heading reads `Pane`, a
  space and the session's name: its title as the fleet's row has it, and
  its id where it has none. The name is core's (`paneSessionName` of
  `core/side/detailScreens.ts`), by the judgement the page's own title
  follows for a pane (`paneTitleIsPositron`): `Positron item` stands in the
  name's place for a Positron session, and until the fleet has said that
  the session is none, so with no snapshot held, as before the first read
  and after every purge. It is read of the fleet's model in memory at each
  drawing, an open pane being a view of the fleet, and nothing new is asked
  of hera. The name is drawn in the heading alone, in a span of its own
  (`pane-session` within `pane-title`), in the heading's own weight and
  colour, and `.bar-title` cuts the one line at its end, so that `Pane`
  always shows; it goes to no title, no URL, no `history.state` and no
  store, and the page's title is unchanged. So a Positron session's pane
  reads `Pane Positron item` where its detail's heading reads its title.
  `aPanesHeadingNamesItsSessionAndAPositronSessionsReadsPositronItem` of
  `e2e/pane.spec.ts` holds both in the four projects, on `dev-menu`'s pane
  and on `dev-positron`'s, and
  `thePaneTheChatAndTheSessionOpenTheirLaterScreens` of `e2e/item.spec.ts`
  holds the name on the pane pushed over an item.

The wave's browser cases are in the tables below. Each changed spec was
run by itself, one file and one project at a time, on a gateway and a
fleet of its own, at the director's corrected line
(`01a6eb017f8efa90f23ce33d40b2a11ce0ceebcc`); the whole run is the
coordinator's. Three things those runs found, none of them mended in the
client. Playwright's WebKit scrolls no focused box by an arrow key, though
the page leaves the key alone, and does by Shift-Space and Page Up: so in
`webkit-desktop` the pane's case holds that Up is left to the browser and
moves nothing else, and holds the box's scroll by Shift-Space, and Up's
own scroll is held in `chromium-desktop`. The inspector follows the item
that the detail shows a drawing after that item's screen has said what it
shows, and until then still names the session of the stream's selected
row: its test awaits the session there, by its title in the snapshot,
where it read the inspector at once. (So it was until the parity pass's
Task 16: the inspector now knows what is in front in the drawing that
opens it, `inFrontOf` of `src/ui/keys.ts`, and the test reads the
inspector's session at once again.) And after the gateway that row 7
stops goes on, the page's first read of the snapshot can be answered
before hera has listed its sessions again, so that their rows read grey,
as of the stop, until the page's next read. That was at the latest 30 s
on, and the row's last clause was given 35 s. Since the parity pass's Task
26 the model reads the fleet once more 5 s after a reconnection
(`RECONNECT_AGAIN_MS`), by the tick that finds that time passed, and the
row's last clause is given 10 s (`SNAPSHOT_WAIT_MS`); row 6's two waits
for a snapshot at the 30 s keep their 35 s (`NEXT_SNAPSHOT_MS`).

**What the parity pass's Task 26 built.** Eight things of the Fleet, a pane
and the details that W4 and W5 parked by name, each a rule of core's with
its unit cases, and no new word:

- **The list's place across a purge** (`FleetPlace` of `fleetScreen.ts`).
  Every purge of the page's text takes the snapshot, at each hiding of the
  page as after ten idle minutes: the list then draws no row and its
  scroller falls to its top. The scroller tells the place where it stands
  at each scroll, with whether the list is then drawn of a snapshot, and
  the first drawing of a snapshot after one of none puts the scroller back
  there, once, with a row selected or with none. It is a number, John's
  own, kept in the page's memory with the selection. A list made anew, as
  at Back in one column, owes its selected row the centre as before, and
  nothing of the scroller before it.
- **The idle line on every screen that empties** (`idleLine` of
  `header.ts`; by the default of the plan's Q20, which John kept: J65). A pane, a session's and a
  steward's detail, the inspector and the History say `Hidden while this
  page is idle` while they hold no text and the page may show none (the
  session's `shows`), each where its own line stands and first, whatever
  else would stand there: a pane's and a detail's line of a failed read
  (`pane-line`, `detail-line`, `inspector-line`), and the History's
  (`history-line`). The inspector says it once: its pane's body where it
  draws one, and else its own line. A topic's screen was named by neither
  record and says nothing.
- **No failure's line under the other-window line** (`paneScreen.ts`). A
  pane's model keeps the line of a read that failed until a read works; its
  view hands that line on only while its turn is `reading`.
- **The details paced by the clock after the snapshot's read**
  (`FleetModel.readDue`). A tick's read of the snapshot may take seconds;
  what follows it, the details that are due and the rows' ask, is judged by
  the clock read again after each wait.
- **The fleet read once more after a reconnection**
  (`FleetModel.reconnected`, `RECONNECT_AGAIN_MS`, 5,000 ms). The read at
  the reconnection may be answered before hera has listed its sessions
  again; the next tick that finds 5 s passed reads once more, whatever was
  read between, so that hera's own sessions no longer read grey for up to
  30 s after hera returns. It costs one read of `GET /v1/fleet` after each
  reconnection, a page's first among them, while a fleet view is shown.
- **A pane that holds a lone surrogate is read** (`parseJson(text, {
  loneSurrogates: "replace" })` of `wire/json.ts`; `parse` of `pane` in
  `net/endpoints.ts`). The pane's answer alone is read with each lone
  surrogate of a string value as U+FFFD, the mark a pane's drawing gives it
  anyway; a key with one, a number that is no safe integer and every other
  call's document are refused as before. hera's sanitizer serves none
  (C0.4), so this meets only what C0.4 does not allow.
- **One pane read a second across windows** (`PaneLease.reading`; the
  channel's `{"t":"pane-read","at":<milliseconds>}`): above, "The pane,
  and its one view for the device".
- **The hooks' bookkeeping is core's** (`FleetRowsWatched` and
  `FocusReturn` of `visible.ts`; m13). Which rows of the list the observer
  watches and counts, and where the focus goes when a side screen has
  gone, are records that `FleetScreen.tsx` and `useHeadingFocus` feed;
  nothing either does has changed.

**A detail's Markdown at a tick** (m11; measured first). A session's detail
is drawn again at every tick of the fleet's clock, and its last response's
Markdown was read and drawn anew each time. The plan's instrument was run
by a spec that is not kept (`e2e/zz-measure-detail.spec.ts`, one test,
`aDetailsDrawingAtATickIsTimed`, in `chromium-phone` alone): `dev-menu`'s
detail on a device of the test's own, its detail's read altered on its way
so that the last response is 100 paragraphs of 200 characters, each with
one link and one code span; a `MutationObserver` on the document that, at
each batch of mutations under `session-detail`, takes the time from the
batch's delivery to the next frame, by the engine's own clock and frames,
kept from before Playwright's clock was installed; twenty ticks of a
second let pass under the stopped clock; and the median printed. Its
command, run three times, the middle of the three medians being the
number:

```
cd web && AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/zz-measure-detail.spec.ts --project=chromium-phone
```

It read 50.4 ms (62.4, 50.4 and 46.4), on hera on 2026-11-25 at a load
average of 8 to 10, the run at background priority. That is above the
plan's 8 ms, so the mend was built: what a detail's screen makes of its
last response's Markdown is kept by the text (`LastResponseDrawn` of
`detailScreens.ts`) and each tick's drawing is handed the same element,
which the engine draws nothing of again; it is let go in the drawing after
a purge, when the detail has no last response. Run again with the mend it
read 51.3 ms (50.5, 71.6 and 51.3, at a load of 8 to 18). The number did
not move, and could not have: from the delivery of the mutations to the
next frame is what is left of the second of timers that Playwright's clock
is running, and the wait for a frame, and holds nothing of the reading of
the text, which is over before the mutations are delivered. So the same
spec took a second reading beside it, the time from the start of the run
of timers that holds the tick to the delivery of its mutations, which is
the tick's own script: 5.2 ms before the mend (5.2, 5.2 and 5.7, the
largest of each tick, its median of twenty) and 0.1 ms with it (0.1 three
times, the clock's own grain), and the batches of mutations under the
detail fell from two a tick to one, the hundred links' addresses being set
no more at each tick. By that reading alone the plan's 8 ms was not met;
the mend stands on the plan's own instrument, and is recorded with both.
The coordinator ruled on it on 2026-11-25: the memo stays. It is small, it
is tested, and nothing that John sees changes. The record of why is this:
the plan's instrument cannot see the cost of the Markdown, and by the one
reading that can, the tick's own script, the plan's threshold was not met;
so the memo is kept as a mend that was cheap to keep, and not because the
measure asked for it.
The inspector's last response and a steward's DIGEST.md are drawn anew at
each tick as before: neither was measured, and neither was touched.

**A tab that comes to the front, measured** (W4's m25; the parity pass's
Task 35, measured first). A tab that comes to the front asks for the pane
as it is shown; were the tab it replaced not yet hidden then, or its lock
not yet freed, the one coming forward would be refused and draw `The pane
is open in another window.` with no other window showing the pane. The
plan's instrument was run by a spec that is not kept
(`e2e/m25-measure.spec.ts`, one test, `m25TheTabThatComesToTheFrontMeasured`):
two pages of one persistent context of the test's own, which reads the
engine's own `document.visibilityState` where a fixture's context reads a
value that only a test sets; each page on `dev-menu`'s pane, the first
reading and the second drawing the line; `bringToFront()` alternated
twenty times each way, forty switches; and 3,250 ms after each switch, a
read's 2 s and the hand-over's time, both pages read: what the page that
came forward draws, what the other draws, and what the engine says of
each. The count is of the switches after which the page that came forward
draws the other-window line while the other page shows no pane. Its
command, once in each of the two desktop projects:

```
cd web && AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/m25-measure.spec.ts --project=chromium-desktop
```

It counted 0 of 40 in `chromium-desktop` and 0 of 40 in `webkit-desktop`,
on hera on 2026-11-26 at a load average of 6 to 7, the runs at background
priority. At zero in both engines nothing is built, as the plan rules. And
the zero says little of a real browser: at every one of the eighty
readings both pages read `visible` and focused, by the engine's own word,
so no page was ever hidden by a switch, the page that read went on
reading, and the page brought forward drew the line with the other pane
shown, as it should. Two Playwright pages are both visible, and
`bringToFront()` hides neither. The same switch between two real tabs,
each on a pane, is John's to make by hand (the parity pass's Task 41).

**How it is held.** `npm test` runs 3,366 tests in 136 files as the fix
wave leaves it (3,229 in 133 as the phase's last task did, and 3,285 in
136 with the main line merged in), the Swift
dashboard cases that have a web counterpart among them, each under its
Swift name: `test/PORT-LEDGER.md` has a row for every Swift test file of the
dashboard, fourteen of them `done`, and says under its table what the
phase left `part` and why. Three scans hold the phase's rules of the
source: `scanSideStore` (no module of the fleet reaches a store),
`scanServedWords` (no file but `lines.ts` names a status word, and none
reads a reason's code) and `scanPaneParser` (the pane's screen draws
through no parser). The end-to-end specs run against the fixture fleet:
the harness's own proof (`fleetHarness`), the dashboard's run (`fleet`,
`fleet-detail`, and one test at the end of `zz-steward`), and staleness,
the pane in two windows, the wide layout, and what a Positron session and
hostile text leave (`fleet-stale`, `pane`, `fleet-wide`, and the tests
that `positron` and `hostile` gained), with their tables below.
`AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/fleet-stale.spec.ts
e2e/pane.spec.ts e2e/fleet-wide.spec.ts` runs the three new files, in some
six minutes for each project and eleven in `chromium-desktop`.

The dashboard's run is the seventeen rows of `app/README.md` ("Phase 2B's
dashboard run"), which was run by hand in the Simulator; here each row is a
test named for it, in the four projects unless its line says otherwise.
The rows read `Live` and `Offline` on the frame's freshness line and the
rest of the native header on the Fleet's own line (E18).

| Row | Test | Spec | Not run headless, and why |
|---|---|---|---|
| 1 | `row1TheFleetOpensWithItsHeaderAndSections` | fleet | |
| 2 | `row2EveryWordWithItsReasonAsServed` | fleet | |
| 3 | `row3RowsOnScreenAreAskedForAloneAndKeepTheirLines`, `anIdleFleetAsksOnlyForItsSnapshotAndItsRowsOnScreen`; hera's own log of its reads (`fleet.said_read`) is `herasLogReadsOnlyTheRowsOnScreenAndNoneTwiceInAMinute`, in the desktop projects, since the parity pass's Task 37. A line of that log is written where a read ended and hera's floor of 60 s counts from where one began, so the case holds a session's lines to what the floor leaves between them (the fix wave's Task 56; the whole-branch review's E2b4): as many floors as there are reads from one line to the other, less one read's time limit, 15 s on hera and 30 s through a remote, and a second; seen to fail with the floor at 20 s, planted in `gateway/agent_inbox/readers/said.py` and put back, the lines then standing 30 s apart, which is the Fleet's own time between two asks | fleet, parity | |
| 4 | `row4ASetShowsWithinTwentySecondsWithNoReload` | fleet | |
| 5 | `row5AnUnreachableHostGreysItsRowsAtOnce`; the grey reason's contrast in `theDashboardMeetsSectionEightsRulesForControlsAndGrey` | fleet-stale, fleet | |
| 6 | `row6MailPausedShowsInTheHeader` | fleet-stale | hera's own reading of the pause, up to 330 s, in `chromium-desktop` alone; in the four projects the pause is put into hera's snapshot on its way to the page |
| 7 | `row7AQuietFleetAgesAndAStoppedGatewayGreysEverythingAtNinetySeconds`; the restart is `aRestartedGatewayBringsAFreshSnapshot`, in `chromium-desktop` alone, since the parity pass's Task 39: `serve` stopped and another started under the open Fleet, whose snapshot the page draws though its revision is the lower (above, "A restart, an approval and the log") | fleet-stale, zzzz-restart | |
| 8 | `row8ThreeTapsReachASessionsChat`; the message and its reply are `aMessageToASessionAndItsReplyShowInItsChat`, since the parity pass's Task 39, on a device of the test's own: by the Fleet's three taps to `dev-prose`'s composer, `Append speed matters more here.` is answered 202, the strip reads `Message to dev-prose`, the message reads one of hera's lines for a message on its way (`ON_ITS_WAY` of `e2e/support/chat.ts`, which the chat's row 7 reads too), and the session's reply joins after it | fleet-detail, fleet | |
| 9 | `row9APositronSessionsRowDetailAndTitle`, `aPositronSessionsDetailAndPaneLeaveNothingBehind` | fleet, positron | the app switcher's card: a browser has none, and the cover over a hidden page stands for it |
| 10 | `row10ASessionsDetail` | fleet-detail | |
| 11 | `row11TheStewardsDetail`; `row11TheDecisionJohnGaveIsListed` and `sentThenAppliedShowsOnAStewardsDetailPanel` in `chromium-desktop` alone | fleet-detail, zz-steward | the Digest's reply in the steward's chat: the Digest is undone inside its hold. `Sent` and then `Applied` on a steward's detail is `sentThenAppliedShowsOnAStewardsDetailPanel` of zz-steward since the parity pass's Task 34, on a question the steward asks again (`askSteward`), in `chromium-desktop` alone: one engine holds the clause, as it holds the decision's |
| 12 | `row12ThePausedSteward` | fleet-detail | |
| 13 | `row13AConductorThatIsNeithersIsASessionWithItsMark`; a message sent there is `aMessageToAConductorWithNoPaneIsHeldAndSaysSo`, since the parity pass's Task 39, on a device of the test's own: the message is answered 202 and comes to offer `Send again`; the page is loaded again on the chat, and the `delivery.line` that hera served for that message in the chat's messages is the one the page draws, letter for letter, `Held: nothing sent` (`vocab.py`'s row `held_unsent`): the fleet's stand-in refuses a session with no pane, and hera's log has `conductor.no_identity` and `conductor.no_baseline` for it. The chat is then left by Done for now, where the message brought it into the stream | fleet | |
| 14 | `row14ATopic` | fleet | |
| 15 | `row15AnItemsHeaderOpensItsSessionOrItsSteward` | fleet-detail | |
| 16 | `row16TheWideFleetWithAKeyboard`, `theInspectorFollowsTheSelectedItem`; the Fleet in a window of its own is a second tab, `thePaneIsOpenInOneWindowAtATime`; Cmd-3 is `theFleetsChordOpensTheFleetFromAnotherRoot`, from the stream and from Settings, since the parity pass's Task 39, and `theFleetsEntryReturnsToTheListFromADetailAndAPane`, from a detail and a pane, since its Task 19 | fleet-wide, pane, keys | the real press of Cmd-3, which a tab's browser keeps for its own tabs: the tests make the event in the page, as an installed window hands it one. The desktop projects alone |
| 17 | `row17NothingOfTheFleetIsInAnyStore` | fleet | |

The tests of the phase's last task, which hold the plan's five review
focuses in a browser where the unit tests hold them in core:

| Test | Spec | What it holds | Projects |
|---|---|---|---|
| `row5AnUnreachableHostGreysItsRowsAtOnce` | fleet-stale | S10.4: `dev-remote` set unreachable: within 90 s both its rows read `unreachable`, and at that same sight each is grey under the word `Unreachable`, hera's reason `dev-remote unreachable since` its time and `as of` its time, its last line grey with it and with no `as of` of its own, and the Fleet's line holds `dev-remote unreachable` and an age; within reach again, neither row is grey | all four |
| `row6MailPausedShowsInTheHeader` | fleet-stale | C10.2: the first host's `mail_paused` set in hera's snapshot on its way to the page: the Fleet's line holds `mail paused on hera` within 35 s; and with nothing changed on the way, after `dev-fleet set --mail paused=true`, within 330 s | all four; hera's own reading in `chromium-desktop` |
| `row7AQuietFleetAgesAndAStoppedGatewayGreysEverythingAtNinetySeconds` | fleet-stale | the plan's Review Focus 2: left alone for 70 s while hera answers, no row of a host in reach is grey, the snapshot is not old, and `dev-idle`'s age, of a last activity that the test serves in each snapshot, half a minute before it began, reads a later minute than it did; the gateway stopped, the freshness line reads `Offline \u00B7 last synced` with the rows still drawn, and within 125 s of the stop the list is old, the Fleet's line begins `as of` its time, every session's, conductor's and topic's row is grey, and the list draws no line of its own; the gateway let go on, the page is live, the snapshot fresh and, within 10 s, by the read the page makes 5 s after it heard hera again (the parity pass's Task 26), `dev-idle`'s row not grey. The stop writes no line to the console | all four |
| `thePaneIsOpenInOneWindowAtATime` | pane | 7.8 and the plan's Review Focus 3, in two tabs of one device: the first reads `dev-menu`'s pane, and the second, at the same pane, draws `The pane is open in another window.` with `Show it here` and no text; over 12 s the second makes no read and the first from four to seven, none answered 429; Show it here moves the reading within 5 s, and over the next 12 s the first makes none; the second gone, the first still draws the line and reads nothing until its own Show it here; then the first leaves the pane just as it asks for a read and the second, on the session's detail, opens the pane at once, the lock free, and reads; over the whole test hera served every read of either window, none answered 429, and the guard holds no line of one (the parity pass's Tasks 26 and 35) | all four |
| `aHiddenTabPollsNoPane` | pane | a hidden page is covered, its view is `away` with no text, and over 6 s it begins no read of the pane; shown again it reads within 5 s, and Copy, offered before the hide, is offered again once the pane on top has read the fleet anew, which in one column no other view does | all four |
| `aReloadOnAPaneIsServedItsFirstRead` | pane | the page is loaded again on `dev-menu`'s pane straight after hera answered a read of it: the new page asks for the pane no sooner than the hand-over's 1,250 ms after the load began, and hera served every read of the pane before and after the load | all four |
| `theArrowsScrollAFocusedPaneAndNotTheListBesideIt` | pane | in a window 480 CSS pixels tall, with the pane beside the Fleet's list and its box focused: the page leaves every press of Up, Down and Shift-Space to the browser, the list's selected row and the focus stay where they were, and Shift-Space scrolls the box back by a page; in Chromium Up itself scrolls the box by a line. The client's rule is required of every press. That the engine scrolls the box by a key the page left alone is held by a press among five, each given a second (`scrolledByAKey`; the fix wave's Task 56; the whole-branch review's E2b3): in twelve runs in `chromium-desktop` one first Up scrolled nothing, with no scroll event and no write of the box's `scrollTop` by the page, and the second did; the test notes how many presses each key took (`measured`) | desktop |
| `copyGivesTheAttachCommand` | pane | Copy, which is drawn once the session's host is known and is waited for, on `dev-menu`'s pane writes `agent-deck session attach` and its id to the clipboard, and on `dev-remote-shell`'s, opened by P on its selected row beside the list and by the detail's Pane in one column, `ssh -t dev-remote agent-deck session attach` and its id; after the first tap the button reads `Copied` in its own place and `Copy` again within the time core gives the word (`COPY_SAID_MS`), by a record of the button's texts kept in the page, so that a word of 2 s is read whatever the machine's load; the second pane, opened straight after the first was left, is read before it is left, and hera served every read of both | all four |
| `aPanesHeadingNamesItsSessionAndAPositronSessionsReadsPositronItem` | pane | John's J63 (the parity pass's Task 49): the heading of `dev-menu`'s pane reads `Pane dev-menu`, its name in the span `pane-session`; the heading of `dev-positron`'s reads `Pane Positron item`, the pane's bar holds nothing of that session's name, and the page's title is `Positron item` | all four |
| `thePaneScrollsInItsOwnBoxAndOpensAtItsFoot` | pane | in a window 480 CSS pixels tall the pane's text is taller than its box, and the box stands within 2 pixels of its foot; the text's `white-space` is `pre` and it can be selected; the document is no wider than the window; and the pane's screen holds no field | all four |
| `underAPaneADigitYAndESendNothingAndJMovesNothing` | pane | section 8, case 12 of the reviews' list, by the parity pass's Task 31: `dev-menu`'s pane pushed over `dev-menu`'s question by the bar's Pane; under it a digit, Y, E and J write nothing to any item, the pane stands and the item's row is the one that reads as selected: J is the list's beside the pane from 700 (below, "Keys, since the parity pass's Task 25") and moves nothing of the item; Escape goes back to the same item, with its options; and hera served every read of the pane | desktop |
| `row16TheWideFleetWithAKeyboard` | fleet-wide | S11: the layout of three panes; the sidebar's four entries, each of which brings its section's heading into view and gives it the focus; J, J, K over the rows, and a key held down with its repeats moves one row; Return and O each open the selected row's screen beside the list with the selection kept, and two rows opened are two entries of the history (E11); by status the run's rows stand in C3.8's precedence, by last activity newest first by what hera served, and by host the hosts' sections are back; with `dev-prose`'s detail open, P opens its pane, Escape returns, and C asks hera for its chat, once. The order by last activity is the exact order of times the test serves in each snapshot, a minute apart and none for one session of the run, which stands last, and is first held to be neither the order by status nor the one by host | desktop |
| `theInspectorFollowsTheSelectedItem` | fleet-wide | S11: I shows the inspector and its button says so; J pressed three times within 600 ms over the stream, read off the page's own record of the inspected session: each session the selection passed was left within the inspector's second, and hera was asked for the one it rested on and for no other; `dev-menu`'s item opened, the status line stands at once, and within 4 s the word and the reason are what hera served, the last response and the pane's text are drawn; P shows the pane in the detail, the inspector draws none, and over 8 s the page makes from three to five reads of it, one view's; Escape gives the inspector its pane back; no button beside the Fleet; beside a chat the button stands in the chat's bar, pressed; I again hides the inspector; and at 900 CSS pixels wide, and at 1,435, a pixel under the room the inspector needs, there is no button, and I changes nothing: back at the project's 1,440 the switch is as it was left | desktop |
| `iOpensTheInspectorBesideAChat` | fleet-wide | the parity pass's Task 25, in `dev-prose`'s chat, opened by the detail's Chat: the bar's inspector button reads not pressed and no field has the focus; I shows the inspector and the button reads pressed; typed in the composer the letter is the composer's text and the switch stands, and the text is taken out again; Escape leaves the composer and I hides the inspector, the chat standing | desktop |
| `theArrowsStayInTheInspectorsPaneWhileItsBoxHasTheFocus` | fleet-wide | with the inspector's pane box focused: on the stream, with the selection on `dev-menu`'s question, Down, Up and Down leave the selected row and the session the inspector shows as they were, a second on; and on that item, once its wait is over, in a window short enough that the pane's text is taller than the inspector's box, Up and then Down each leave the item in front, a second on, and in Chromium one of the two scrolls the box | desktop |
| `cActsOnlyOnASelectedRowJohnSeesAndFromTheRowThatHasTheFocus` | fleet-wide | in a window 480 CSS pixels tall, with no detail open: `dev-prose`'s row selected by J and the list then scrolled until the row is out of its box, C asks hera for nothing and brings the row back, selected and focused; C again asks once for that session's chat; and with the focus put on `conductor-dev-ops`'s row, that row is the selected one and C asks for its session's chat | desktop |
| `escapeInTheSearchClearsItThenLeavesItAndOnlyThenGoesBack` | fleet-wide | with `dev-prose`'s detail beside the list and words typed in the search: Escape empties the field, which keeps the focus; Escape again leaves the field; the detail stands through both, and a third Escape goes back from it | desktop |
| `aPhoneHasNoInspectorAndNoSort` | fleet-wide | in one column the inspector's button, the inspector and the table's sort are absent on the stream, where I does nothing, on an item and on the Fleet | phone |
| `aRowBroughtIntoViewFromAboveIsClearOfItsSectionHead` | fleet | the parity pass's Task 18, W4's record: in a window so short that the Fleet's list is taller than its scroller, the list's last row is given the focus and K walks to the first; every row brought into view from above while its section's heading stayed at the scroller's top stands clear of that heading, and a section that the sidebar's entry brings to the top stands at the very top still | desktop |
| `backInOneColumnReturnsToTheRowJohnOpened` | fleet | the list's last session's row brought on screen, so that the list stands below its top, and opened: after the detail's own way back the row is in the viewport, selected, and the list is not at its top, and no frame of the list drawn anew shows it without that row in view (the polish wave's audit 1, row 1; `e2e/support/placed.ts`; with the place taken after the paint the test fails, one frame at the list's top); and the same through the detail's Pane, the pane's way back and the detail's | phone |
| `aDoubleClickOnALowRowOpensItsDetailAndNoChat` | fleet-detail | a double click at a point that is on a session's row of the list and, once that row's detail is drawn, on the foot's Chat, on a device of the test's own, under the page's stopped clock since the parity pass's Task 34: the detail of that session opens, the foot's Chat is drawn disabled and busy while the clock stands inside the detail's wait, and takes a press once a second of the page's clock was let pass; hera is asked for no chat, and the page stands on the detail at `/fleet` | phone |
| `aDetailsOptionAndDigestTakeNoTapForTheSettleTimeAfterThePanelsChanged` | fleet-detail | the fleet plan's stillness of a detail, what W4 left to a browser, by the parity pass's Task 34, on a device of the test's own under a hold of 5 s, under the page's stopped clock, on the steward's detail: a tap on the option A of its question's panel and one on Digest, each at the control's own point and inside the wait of the detail's first drawing, write nothing, and both are drawn disabled and busy while the clock stands; once the settle time was let pass both take a press, and one press on Digest is one POST, 202, undone inside its hold; a Digest's answer moves the detail's clock, so the option is drawn waiting anew and a tap on it writes nothing; nothing is typed into the steward's pane; every write to the steward's question, were one ever sent, is cut on its way and still noted | all four; a finger's tap in the phone projects |
| `noLineMovesADetailsPanels` | fleet-detail | the parity pass's Task 17, on `dev-menu`'s detail and on the steward's: the foot's Chat is refused by the test in hera's own form (`refuse` on `POST /v1/chats`, 422 `chat_unavailable`), and its line is the page's passing notice, laid over the top of the detail's scroller and gone 2 s on; the options of the detail's panel, and on the steward's its Digest, are read before, while and after it stands, in one reading with the notice's words, and stand where they stood; nothing is written to any item | phone |
| `aPositronSessionsDetailAndPaneLeaveNothingBehind` | positron | P9 for a session's detail and its pane, the plan's Review Focus 5, on `dev-positron`: the detail and the pane are titled `Positron item`; the pane's entry of the history holds the session's id and the client's word `pane` alone; after a reload on the pane the title reads so before any text shows; with the text read again, nothing the page keeps holds the session's title, the head of its last response's first block or a line of its pane that the page drew, under the address `/fleet`; hidden, the page is covered and the pane's text is gone, and shown again the view passes through `away` to `reading`, the text read anew; back on the detail, hidden and shown, the last response is absent until the detail is read again | all four |
| `hostilePaneTextIsDrawnAsTextAndThePageStillAnswers` | hostile | P1 and the plan's Review Focus 4, on hera's own answer to each read of `dev-menu`'s pane with the hostile text as the pane's: markup, an escape sequence, a link that would run code, and one line of two million characters: the `pre` holds one text and no element; the markup and the link are their characters, the escape character is U+FFFD before its letters, and the text is cut, of no more than 1,002,000 characters; nothing ran; a click on Copy is taken and handled within 2 s; and the guard's lists are empty | all four |
| `aHostileTitleReasonAndLastResponseAreDrawnAsText` | hostile | P1 and P3 on the dashboard: markup as the title and as hera's reason of the snapshot's first session that has a row of its own is exactly those characters on its row, the Fleet draws no picture, and the page's title stays the Inbox's; that session's last response as W2's hostile context, in Markdown, is drawn in the parser's elements alone, with exactly three links, the two links with nothing to read as their characters, and no handler, and nothing ran | all four |

What the specs of the last task found of the page, of hera and of the
fleet, and what they leave:

- **A pane opened within a second of another view's last read was
  answered 429 once, and in one tab no longer is.** hera gives a device
  one capture of a pane a second (`PANE_GAP_PER_MINUTE` of
  `gateway/agent_inbox/limits.py`), and a view that found the lock `pane`
  free read at once, however lately another view had read: the lease
  handed on the hand-over's second only under a hold that passed from view
  to view, to a take-over, and to an asking made in the very turn in which
  the tab let the lock go. So one pane left and another opened inside a
  second, in one tab, met hera's 429: seen in the first runs of
  `pane.spec.ts` and `fleet-wide.spec.ts` in `chromium-desktop`, in Copy's
  case, whose second pane is opened straight after the first was left,
  and in the inspector's, as P gave the detail the pane that the inspector
  showed, the inspector's view going in the drawing and the detail's
  taking the pane in an effect after it. The pane's model waited the
  second out with nothing shown and read again, so John lost a second and
  saw no line, and the browser wrote its line for the 429 to the console.
  It is mended in the lease (`src/core/side/paneLease.ts`, the rule its
  head states): a tab remembers when it last let the lock go, and a view
  granted a free lock within a second of that moment waits the hand-over's
  second before its first read, as a view under a hold handed on does. The
  cases are `aViewerThatEntersWithinTheGapOfItsTabsLettingGoWaitsOutItsRest`
  and `aScreenClosedAndAnotherShownAMomentLaterNeverReadsWithinTheSecond`
  of `test/core/side/paneLease.test.ts`; and Copy's test and the
  inspector's each hold that hera served every read of a pane their page
  made, the second pane's first read and the detail's among them, which
  both failed, on a 429, with the lease's memory taken out. No test but
  the two-window one allowed a 429: its hand-overs wait their time and
  were held to at most one read that met it (E35), its first twelve seconds
  to none; since the parity pass's Task 35 it allows none either (below).
  The fix wave gave the wait its margin and made it the rest of
  the gap where the lock was free (above, "W4's fix wave", P1).
- **What a tab cannot know is another window's read; a page just loaded
  now knows enough.** A tab that did not hold the lock knows nothing of
  the view that did, nothing is kept for a tab but in its memory, and the
  tabs tell each other nothing but the take. As the phase's tasks left it,
  a page just loaded read a pane at once, as after a reload on a pane,
  and the specs stepped round it: each test that opened a pane as its
  first act let hera's second pass first, and the Positron test let the
  reloaded page's read, which it holds back, through a second later. The
  fix wave mended it in the lease (P1): a lease counts its own making as a
  letting go, so a page asks for its first pane no sooner than the
  hand-over's 1,250 ms after it was loaded, the page before it having read
  no later than that, at the price of that wait with nothing shown after a
  reload on a pane. The timed waits are out of the specs; the Positron
  test still holds the reloaded page's read back, for its title's clause
  alone, and lets it go as it stands; and
  `aReloadOnAPaneIsServedItsFirstRead` holds that hera serves a reloaded
  page's first read. What was left was a window that opens a pane within
  the gap of ANOTHER window's last read: it read at once and could meet
  hera's 429 once, waited out with nothing shown, which the two-window
  test alone allows, once. The parity pass's Task 26 mended it in the
  lease: each read is told on the channel, and a window that finds the
  lock free waits out the hand-over since the latest read it knows of
  (above, "The pane, and its one view for the device"; unit cases
  `aViewWaitsOutTheGapSinceAnotherWindowsRead` and
  `aPanesReadIsToldToTheOtherWindowsWhichWaitOutHerasGapSinceIt`). The
  two-window test's own allowance of one 429 stood until the parity
  pass's Task 35, which took it out: the test holds that hera served
  every read of both windows, and its guard holds no line of a 429. As it
  stood the test never came to the case the telling is for, its last
  Show it here being pressed three seconds after the other window had
  left, so it gained that case at its end: the first window leaves the
  pane just as it asks for a read, and the second, on the session's
  detail since it left its own pane, opens the pane at once, the lock
  free. With a lease that no longer keeps a read another window told
  (`#known` of what the channel brings, `src/core/side/paneLease.ts`) the
  test fails, seen in `chromium-desktop`: the second window's first read
  answered 429, with the browser's line in the guard.
- **A stopped gateway writes nothing to the console.** The page gives up
  each call that hera does not answer, at its own time, and neither engine
  writes a line for a request that its page ended: row 7 holds the count
  at none.
- **hera reads its mail's pause every five minutes, from its start.** Row
  6's real run saw the pause some four and a half minutes after it was
  set, the gateway having started half a minute before, and the test took
  five minutes; after it `restoreFleet` clears the pause, which hera reads
  within five minutes more. So in `chromium-desktop` the files after
  `fleet-stale.spec.ts` may still read `mail paused on hera` in the
  Fleet's line, which every spec holds at its start alone.
- **A remote is listed once a minute.** Row 5 took two minutes in each
  project: `dev-remote` read unreachable and came back each within the
  90 s the row allows, and its two rows keep their last lines while it is
  out of reach, a doing line and a said line, grey with their rows.
- **A session with no pane of its own answers a read of its pane with its
  last response** (the contracts, "The development fleet and the
  dashboard"), on hera and on `dev-remote`: so `dev-remote-shell`'s pane
  is read, 200, while its host is in reach, and Copy's case asserts
  nothing of what it shows.
- **The inspector's record is read off the page.** The selection moves at
  a key and the inspector follows a drawing later, so a poll of the test's
  would miss a session it only passed: the page notes, at each change of
  its document, which session the inspector says it shows and when, and
  the test reads that list once the selection has rested. The presses are
  a quarter of a second apart, three within 600 ms: pressed with nothing
  between them, an inspector that asked hera at each move of the selection
  asked for nothing either, its view of each session gone before its read
  began, and the case could not fail. Were the presses ever a second
  apart, on a machine too loaded to make them in time, the case would say
  so and fail, never pass.
- **Five of the cases were seen red against a fault planted in the client,
  each taken out again**, in `chromium-desktop`: the hostile pane's, with
  the escape character left as it is (the mark before `[31mred` missing);
  row 16's, with a key's automatic repeat acted on (the held J moved past
  the second row); the inspector's, with no rest before a session's detail
  is asked for (hera was asked for both sessions the selection passed);
  row 5's, with a session of an unreachable host left to its listing's age
  (its row not grey at the sight of `unreachable`); and the hidden tab's,
  with the pane's screen told that it is shown while the page is hidden
  (four reads in the six seconds).
- **What is searched for in what the page keeps of a Positron session.**
  The session's title; the head of its last response's first block, 40
  characters, since a stored response would hold its blocks apart and
  Markdown draws them with nothing between; and each line of its pane that
  the page itself drew, of ten characters or more, without what the pane's
  program draws before a line. A text of ten characters or more is
  searched for as JSON writes it, and a shorter one, as a reply of one
  word, as a whole string.

**A whole run with W4 in it.** The counts of this paragraph are W4's, as
its fix wave left the specs, and are behind since the parity pass:
`fleet.spec.ts` holds fourteen tests now and `keys.spec.ts` seventeen, and
most of the other files grew with it; what a whole run counts is the
acceptance run's to record (below, "The parity pass"). W4's own whole run is the coordinator's to
make, after this phase's last task and its fix wave (above, "The whole
runs"). Read from the specs as the fix wave leaves them, W4 adds 160 tests
to a whole run's count and 21 to its skipped: in each project four of
`fleetHarness`, eleven of `fleet`, six of `fleet-detail`, three of
`fleet-stale`, six of `pane`, six of `fleet-wide`, one more of `positron`,
two more of `hostile` and one more of `zz-steward`. A desktop project skips
one of `fleet` (the way back in one column), one of `fleet-detail` (the
double click on a low row) and one of `fleet-wide` (the phone's); a phone
project skips one of `pane` (the arrows) and five of `fleet-wide`; and the
one of `zz-steward` runs in `chromium-desktop` alone. By the times their own runs took, each on a
gateway and a fleet of its own, with other work on the machine: `fleet`
some four minutes and `fleet-detail` under one, each timed in
`chromium-desktop` alone; `fleet-stale` under five in each project and
close to ten in `chromium-desktop`, where row 6 waits for hera's own
reading; `pane` under a minute; `fleet-wide` half a minute in a desktop
project; and the rest seconds. That is some eleven minutes a project and
sixteen in `chromium-desktop`, close to fifty minutes over the four, on top
of the three phases before it. The fix wave's cases add under a minute to a
project: by its own runs, one file and one project at a time, `pane` took
some 85 s, `fleet-wide` under a minute in a desktop project and
`fleet-detail` some 80 s, and row 7 of `fleet-stale` some three minutes by
itself, half a minute of it the wait for the page's next snapshot.

Of hera's typed operations W4's files make three in each project, twelve
in a whole run (an estimate, read from the specs and counted in no run),
each undone inside its hold on a device of its own: the
answer to `dev-menu`'s menu on its session's detail, and the steward's
Digest and letter on its detail. The last task's files make none: opening
a chat is no typed operation, and nothing of theirs is written into one.
The two cases that the parity pass's Task 39 added to `fleet` make one
more in each project, on a device of its own: row 8's message, a line in
`dev-prose`'s pane, which the session replies to; row 13's message is
held by hera and typed nowhere. They leave `dev-prose`'s chat in the
stream with that reply as its newest message, one more message of John's
held in `conductor-dev-ops`'s chat under its Send again, and that chat
out of the stream.
What they leave standing in the fleet: the chat of `dev-prose`, opened
again and written nothing into; the chat of `dev-positron`, which row 9
opens again; a chat for `conductor-dev-ops`, which row 13 MAKES where
there was none and the test of C in `fleet-wide` opens again, an item of
hera's store, so that it outlives a reset of the fleet; `dev-menu`'s open
menu, asked for and not answered; `dev-permission`'s dialog, which row 15
opens and leaves open; and, in `chromium-desktop`, hera's reading of its
mail's pause for up to five minutes. Every set of the fleet is put back in
a `finally`, before anything in it is awaited, and the gateway that row 7
stops is let go on in one.

### What W4 leaves

By the plan that takes each (the plan's Appendix B, and what the pre-flight
parked by name):

- **W5.** The palette's list of sessions and `G` then `F`; `/` as the key
  that reaches the Fleet's search; the key map's sheet, which names I and
  the Fleet's keys; the device list and the router review, which share
  the Swift's `Side/` directory; and Health's three failure lines of the
  fleet's readers beside their sources, whose member `lines.ts` holds.
- **What the fix wave parked,** each under the name its ruling gave it.
  For the gateway: `one held Digest for a steward`, a second Digest
  posted while a hold of that steward's waits, as from a second window or
  device, which one tab's flow cannot refuse. For W5, with `G` then `F`:
  the Fleet's entry of the navigation does nothing while a detail or a
  pane stands on `/fleet`. (For John, a word that Copy worked or failed,
  X16: built since, in W5's fix wave, by his decision J46.) And for W7: `the item's own More and Drop take a second press
  once the first's 202 lands`; `a detail's Positron panels served from the
  session's text cache`, each of which costs one whole read at each mount
  and after each purge today; `the Fleet's list keeps its scroll offset
  across a purge, and with no row selected`; a detail's Markdown parsed
  again at every tick of the fleet's clock; `the pane's screen names its
  session` (built by the parity pass's Task 49, by John's J63: above, "A
  pane's heading names its session"); the bookkeeping that still lives in hooks, the rows the
  observer counts and the focus's way back, moved to core with unit
  cases; the idle line on a pane, a detail and the inspector after an
  idle purge; a tab that comes to the front before the tab it replaced
  has let the lock go, which draws the other-window line with no other
  window, to be measured first in two real tabs (measured by the parity
  pass's Task 35, as far as Playwright can: below, "A tab that comes to
  the front, measured"); the page's title while
  the inspector shows a Positron session; and a failure's line that stays
  on a pane under the other-window line. (Built by the parity pass's Task
  26: the list's scroll offset, the Markdown, measured first, the hooks'
  bookkeeping, the idle line and the failure's line; below, "What the
  parity pass's Task 26 built".)
- **W7, the parity pass.** Every row of the ledger that this phase left
  `part`, beyond what W5 owes; the dashboard's run recorded against
  staging; and each of these, parked by name with what would bring it
  forward:
  - A row of a list beside a detail replaces that detail's entry of the
    history, for the stream's list and the Fleet's alike: every open
    pushes today, and the same row opened twice writes one entry. Brought
    forward by John's report of Back stepping through many details.
  - Digest as a button on a steward's row of the Fleet's list, with a wait
    of its own by place. Brought forward by John asking for it.
  - On a detail's panel, More options, a steward's More and Drop, Not a
    question, Chat about this and No, then chat, and the steward's letter
    sheet, its Reply with a condition: the bar draws no control for any of
    them there, as on a question pinned over a chat's composer (above,
    "What W3 leaves"), and they were not taken on a detail's panel either.
    The item's own screen has them all, and the panel's title opens it.
    The parity pass's Task 24 built two of them, by John's J60: More
    options and the steward's letter sheet stand on a detail's panel as on
    a pinned question (above, "On a question pinned over a chat's
    composer"); the rest stay on the item's own screen.
  - Under 700 the freshness line, the notice and a failed pairing's line
    stand in flow above a detail's panels, as above the chat's list.
  - A browser case with the stopped clock for a detail's wait, a panel's
    option and Digest taking no tap for the settle time after the panels
    changed; unit tests in core hold it. (Built by the parity pass's Task
    34: `aDetailsOptionAndDigestTakeNoTapForTheSettleTimeAfterThePanelsChanged`
    of `e2e/fleet-detail.spec.ts`, which also took the one second of
    `aDoubleClickOnALowRowOpensItsDetailAndNoChat` off wall time.)
  - Rows of `SCREENS` in `e2e/support/look.ts`, and states of the gallery,
    for the session's detail, the steward's, the topic, the pane and the
    inspector.
  - The answering keys of the stream's list, the digits, Y, N and E, while
    a session's or a steward's detail, a topic or a pane covers the item
    beside it: they do nothing there, which costs one Escape.
  - The key I on a chat. (Built by the parity pass's Task 25.)
  - A reader that takes pane text with a lone surrogate in it: such a
    pane reads the offline line at every poll today. Brought forward by the
    first pane in real use that reads Offline while hera is Live. (Built
    by the parity pass's Task 26: the pane's answer alone is read with
    each lone surrogate as U+FFFD.)
  - A hold's frame adopting a Digest whose 202 was lost. Brought forward
    by John's report of a Digest he could not undo.
  - The Fleet's own line and the frame's freshness line as one line, if
    John prefers C10.2's single line once he has seen the two.
  - The two-window case of the pane without its one tolerated 429: a
    window that opens a pane within hera's gap of another window's last
    read reads at once (above, "What a tab cannot know is another
    window's read"). The page just loaded, parked here with it by the
    phase's tasks, is mended (P1). (Mended by the parity pass's Task 26,
    in the lease; the spec's allowance went with its Task 35.)
  - The composer growing, and text zoom, moving a detail's panels; and a
    run's sticky heading covering a row that the keys count as in view on
    the Fleet's list, as parked for the stream.
  - A chat under a pane, a session's or a steward's detail or a topic
    keeping its model, its list's place and a Positron chat's typed text:
    it is unmounted under a covering screen today and made anew at the
    return.
  - Next, Done for now and J in a chat opened from the Fleet or from a
    detail go on to the stream's next item, and not back to the Fleet;
    Back and Escape return there.

And what the phase found and did not settle, each recorded where it was
found: the 429 of a pane read by a window that cannot know of another
window's read before it (above); and that the steward's question is asked once for each fleet, so
that its answer applied is seen on a detail in no browser but as the
decision it left, in one project.

Closed by W7. The lists above stand as the phase left them: what a line says
of the app is of that day, and this paragraph says where each went. The table
of every parked name is the parity plan's
(`docs/superpowers/plans/2026-11-23-web-parity.md`, "Where each parked name
went"); a `J` with a number is John's decision, and `JD`, `JS`, `JW`, `JU` and
`J8` with a number are his rows (below, "John's rows"). `one held Digest for a
steward`, Task 7, in the gateway: a second Digest while one waits is answered
with the standing hold. The Fleet's entry of the navigation, `G` then `F` and
Cmd-3 while a detail or a pane stands, Task 19. `the item's own More and Drop
take a second press once the first's 202 lands`, a hold's frame adopting a
Digest whose 202 was lost, and a Digest undone while its POST was out, Task
13. `a detail's Positron panels served from the session's text cache`, Task
14. `the Fleet's list keeps its scroll offset across a purge`, a detail's
Markdown at every tick (m11, measured first; the memo stays by the
coordinator's ruling, above), the bookkeeping that lived in hooks (m13), the
idle line (m24; the plan's Q20, kept by J65), a failure's line under the
other-window line, the stale `nowMs` of `readDue`, the lenient reader for a
lone surrogate, the pane read by a second window without its one 429, and
hera's own sessions grey after hera returns, Task 26. `the pane's screen names
its session`, Task 49 (J63). A tab that comes to the front before the lock is
let go (m25): measured by Task 35, 0 of 40 switches in each desktop engine,
and nothing built; his row by hand is `JD.9`. The controls of a detail's
panel, Task 24 (J60). The lines in flow above a detail's panels under 700,
Task 17; the composer's growing and text zoom are kept movements (the plan's
Q32, kept by J65). The stopped clock's case for a detail's wait,
`aDoubleClickOnALowRowOpensItsDetailAndNoChat` off wall time, and Applied on a
detail, Task 34; the steward's question asked again, Task 5. Rows of `SCREENS`
and states of the gallery for the details, the pane and the inspector, Task
11. The key I on a chat, and the group for the pane in `Keys`, Task 25. A
run's sticky heading over a row that the keys count as in view, Task 18. A
chat under a covering screen keeping its model and its typed text, Task 20
(J59); its list's place is Parked beyond W7. The inspector naming the selected
row's session for one drawing, and the residual round's re-review, Task 16.
The fleet's loop that ended for good at one timed-out tick, Task 6. The
dashboard run's clauses "Not run headless", Task 39, with `test/PARITY.md`'s
table (Task 42). The whole run on a quiet host, `webkit-desktop` with the loop
up, and slice D's one red, an Up that left the pane's box at its foot, are the
acceptance run's to show (Task 44). John's, each kept as built by his word
(J65) and his to reverse: the page's title while the inspector shows a
Positron session (the plan's Q16); the answering keys of the stream's list
while a side screen covers the item beside it (Q17); the Fleet's two header
lines (Q18); Next, Done for now and J in a chat opened from the Fleet (Q19);
and the four calls of Q20, `PANE_HANDOVER_MS`, `Hidden while this page is
idle`, the dots, and a refused Chat's line on the notice. An arrow key in a
focused pane box in Safari is `JD.6`, and the rows are `JW4.1` to `JW4.5`.
Parked beyond W7, the first three kept as built by J49: a row of a list beside
a detail replacing that detail's entry of the history (the plan's Q21, kept by
J65), Digest as a button on a steward's row of the Fleet's list, the inspector
offered only from a window 1,376 CSS pixels wide, and Return on a focused
row's own control on a row scrolled out of view. Struck, each answered before
the pass began: the ledger rows that W4 left `part`; a word that Copy worked
or failed (X16, J46); what W4 left to W5; the stream's four parked findings,
P1 to P4; and `launch-checks-owed.md`. A card pressed for the item that stands
under a pane or a detail, parked with W5's list, is Task 49's (J64).

### John's row on staging

The row that the design's section 13 ends W4 with, which John runs himself
in five steps, the first three on his phone and the last two in the Mac's
browser, stands since the parity pass under "John's rows" (below) as `JW4.1`
to `JW4.5`, written there for the production name by his decision J55, and
has no result yet.

## W5 and W6: what is built

W5 is the plan
`docs/superpowers/plans/2026-11-17-web-client-history-health-app.md`, which
builds phase W5 of the design's section 13 and the client's part of W6: the
History, Health with the device's own alarms and the router review, Settings,
the three checks a device still makes, the whole key map and the command
palette, the installable app with its service worker, updates, the app with no
network, and web push in the browser. This is the phase as its tasks left it,
under the rulings that its pre-flight made of the plan against the code as W2
to W4 had built it (F1 to F24) and the six of its mid-stream fix slice (M1 to
M6). The other part of W6, hera's side of web push and the Home Assistant
link, is the gateway's. What a screen draws, what a key does and when hera is
asked are core's (`src/core/history`, `health`, `settings`, `security`,
`side/review.ts`, `app/keyMap.ts`, `app/palette.ts`, `app/update.ts` and
`push.ts`), which compiles without the DOM; the components (`src/ui/history`,
`health`, `settings` and `keys`) draw what core gives them and keep no rule;
and the worker (`src/sw.ts` over `src/sw/`) is a build entry of its own, which
takes nothing of the client but the push payload's check.

**The History** (`history/model.ts`, `days.ts`, `search.ts`, `screen.ts`;
`HistoryScreen.tsx` and its row; the system design's S5.4; the design's 7.3;
C3.2 to C3.4). The root `/history`, whose heading reads `Read`. It is read
from hera and kept in memory: the model takes no database, so the items, a
search's results and the words John typed live in it and nowhere else, the
words besides in the signed request's query alone, and every purge and the
session's close drop all of it. The search goes with its screen, but for one
case since the parity pass's Task 48 (John's J53): while a screen pushed from
the History is in front the model keeps it, and Back returns to the same
words, results, selected row and scroll place (below, "What the parity
pass's Task 48 built"). A showing reads hera's first page of 100 when
nothing is held or the last read began 60 s ago or more, and goes on by the
cursor while a page's last item still left the stream today, five pages at the
most; `More` reads the page after. An item that leaves the stream while the
page is open joins its day from the change that carried it, with no read of
hera. The days are the local days on which the items left the stream, `Today`,
`Yesterday` and then the weekday, the day and the month, two items of one
moment by id, the greater first, as hera pages them. The day's line (`Today:
{n} handled`, and its counts) stands once the pages read reach before today's
start, with the median of what the device's own log says today's answers took.
The search asks hera 400 ms after the last character typed, shows only what
hera answered to the words now in the field, and since the parity pass's Task
27 is aborted on the wire once John has typed past it (below, "What the
parity pass's Task 27 built"). A search's rows follow the
stream as the pages' do: a hit whose item is back in its run, as after Mark
unread, leaves the results, and one that left the stream again is replaced by
the newer snapshot. A search whose call was never sent, as for pasted words
that cannot be put into a request, ends with `Search failed.` (the one call
of the client that shows a line for that, since a search has no other end to
draw). Recently Answered keeps
John's own answers. A row offers what its item's state gives it: Mark unread
on an item marked read; Chat where the item's Chat opens a chat; and `Undo
D-n` on an answer that led to a steward's decision, where the decision and
the steward's name are in the form the call is built for, which goes only
after the page's one confirmation, `Confirm: undo decision D-n.` Every item
the History keeps, of a page, of a search and of what left the stream, is
kept in the form a list keeps: a Positron item never with its text, whatever
came (C1.6; `keptForm`). Mark unread and the
undo are held, undone and settled through the answer flow, as every other
write is, and their buttons take nothing for the list's settle time after the
rows moved. Each is sent once: a row stays, its control live, from hera's 202
until its hold falls due, and a second Mark unread of that item, or a second
undo of that decision, pressed while this tab's first is on its way or in its
hold, sends nothing and is refused with the first one's line, as a second
Digest is (the fix wave's X11), so that one Undo is the whole of it. The list
takes J, K, Return and O at every width.

While hera cannot be heard no page is asked for: rows that are held stay
under the connection's line, `Offline \u00B7 last synced {time}`, and with
nothing held the History reads `Nothing to show while hera is unreachable`.
That line follows the connection at once, at the change itself, by a path that
publishes and reads nothing (the fix wave's X9). A History hidden while live
and shown again offline therefore reads the unreachable line with no rows, the
hide's purge having emptied it. Nor does the History ask hera for anything
while the page may show no text: after the ten-minute idle purge the screen
that is still in front stays empty until a key or a pointer, where it used to
be read again at the next minute's tick with nobody there; John's return makes
the read then, with no minute waited for. On a return ONLINE after a hide the
unreachable line stands until the engine is live, and the owed read is made
as the engine turns live (the parity pass's Task 27; it used to wait for the
stream's first `health` frame, which the gateway sends as each stream opens,
or for the minute's tick, and was pinned so by
`theOwedReadWaitsForTheStreamsHealthAfterLive`, in whose place
`theOwedReadIsMadeWhenTheEngineTurnsLive` of
`test/core/app/sessionApp.test.ts` now stands).

**What the parity pass's Task 27 built.** Three rules of the History's model
(`core/history/model.ts`), and four things written once that several files
had each written out. Nothing John reads changed, and no line was added.

- **A search John has typed past is aborted on the wire.** The answer flow's
  `call` takes a signal (`AnswerFlow.call(endpoint, signal?)`), which the
  client's `call` already took, and the History's model hands one with each
  ask of a search. Every ask of a search is aborted at the keystroke that
  makes the words in the field another search, and when the search ends with
  a blank text, with its screen or at a purge; and, of two asks for the same
  words' first page, the earlier one as the later goes out, the later one's
  answer being the one read. An aborted call ends, in the flow's reading, as
  one that got no answer; the model reads nothing of it, so it is no failure
  of the search and shows no line: words typed past and typed again at once
  are still being asked for. **An abort saves the answer's work and not the
  bucket.** hera counts a read of the history against the device's ten a
  minute as the request arrives (C3.2), so a search typed past still costs
  its read; what the abort saves is hera's work on an answer nobody reads,
  and the bytes. No other call of the page hands a signal: a write is never
  aborted, since its request may have gone.
- **The owed read is made as the engine turns live**
  (`HistoryModel.wentLive()`, which the session's `connectionChanged` calls
  after the publishing `connectionChanged()`). A showing that could not read,
  hera being unheard, used to wait for a change that carried a health or for
  the minute: a sync's own health comes while the engine is still syncing,
  and C2.4 promises no frame after it. Going live reads nothing where
  nothing is owed, and nothing while the screen has gone or the page may show
  no text, which leaves the read owed for John's return.
- **A showing's re-read keeps the furthest page.** A minute on, a showing
  reads the first page again and goes on while a page still ends today, five
  pages at the most. Each of those pages used to set the cursor, the reach
  and the count of unreadable items anew: `More` then asked again for pages
  already held, the day's line went while the re-read's pages were all of
  today, and items that could not be read on the later pages were counted no
  more. A page now moves the three only where it comes as far as the pages
  held do (`#reaches`): it follows the furthest one, it is the last page, or
  its last item left the stream no later than the furthest one's. Until
  then the count shown is the held one, or the re-read's own where that is
  greater; once a re-read has come as far, the count is its own, of the
  pages as last read. With the last page held, the History has no page to
  ask for until a purge, however short a re-read stops.
- **One record for a confirmation's wait and cover** (`Asked<T>` of
  `core/app/asked.ts`). The question before `D-n undo` (`UndoAsked`), before
  the approval of the router copy's head (`ApproveAsked`) and before a Reload
  that would drop a draft (`ReloadAsked`) each kept the same wait, cover,
  count of changes and closing. Each is now a record over the one, and adds
  what is its own: what may be asked about, what closes the question beside
  John (a purge; a review that offers another head), its words and its act.
  Reload's question is the watch's of updates to hold, so its record is made
  over the watch as the question's holder and keeps nothing of its own. The
  three keep their constructors, their methods and their unit cases.
- **One reader of a failed call's line** (`failedLine(reply)` of
  `core/item/answerFlow.ts`, beside `call`): hera's own reason as it stands,
  or null, in whose place the reader puts the connection's line. The
  History's pages and its search, the Fleet's model and the router review
  each wrote it out.
- **One hook for the redraw after a wait** (`useSettled(left)` of
  `ui/look/useSettled.ts`), in place of the count, the effect and the timer
  that Health, Reload, the router review, the History, Settings, the pane's
  screen and the undo strip each wrote out. It asks core in the effect for
  what is left of the wait and draws its screen once more then. The
  stream's list keeps its own, by another rule: one timer for the earliest
  wait of its rows, kept across the drawings between.
- **A control drawn waiting is always drawn again** (`settleIn` of
  `ui/look/useSettled.ts`; a mend, found by this task's own end-to-end run
  and made in a commit of its own). An effect runs a frame or more after its
  drawing. A drawing made in the last moments of a wait read, of core, that
  its controls waited, and drew them so; by its effect the wait was over,
  core said that nothing was left, and the effect, which had just cleared
  the timer of the drawing before, set none. The controls then stood
  disabled and `aria-busy` until something else drew the screen: on
  Settings, whose screen has no clock, until John typed or changed
  something. `theQuickRepliesEditorKeepsHisList` met it once in
  `chromium-desktop`, at a load of 8 to 11 with the run at background
  priority: after a move and an edit of a reply, `Remove` stayed disabled
  for the click's 20 s. Each of the seven screens had the same three parts
  written out, and so the same gap. The hook now asks core in the drawing
  too, once the screen has told core of that drawing, and where the drawing
  showed a wait that is over by the effect it draws the screen again at
  once. What is left: the hook's reading in the drawing is taken a few
  lines after the screen's own, so a drawing whose two readings fall either
  side of the wait's last millisecond is not drawn again; the pane's and
  the strip's are exact, the hook reading first there or of the same
  number.
- **One `flag`**, the function that writes a state as `true` or as no
  attribute: `ui/side/SessionRow.tsx` exports it, as it did for the Fleet's
  files, and the eleven other files that had it written out take it from
  there. `test/ui/look.test.ts` holds the hook by its text, its seven
  callers, and that no second `flag` is written.

**What the parity pass's Task 48 built: the History keeps its search while a
screen pushed from it is in front** (John's decision J53 of 2026-11-23, "Keep
the search"; the parity plan's decision 22; W5's parked `a search kept while a
screen pushed from the History is in front`). A row's own control opens its
item's screen, and a row's Chat a chat's; either takes the History's screen
away, and Back used to make it anew with no words, no selected row and its
list at the top.

- **The rule.** The History's screen pushes through one function of its own,
  which notes that this screen is the one pushing before it calls the
  router's (`HistoryScreen.tsx`; a row's open and core's opener of a chat,
  `openHistoryChat`, are handed that function, so the note is made only where
  a chat is in fact pushed, after hera's answer and core's own checks). A
  screen that goes with the note made tells the model where it stood,
  `HistoryModel.hide({ selected, offset })`: the selected row's item id and
  the offset of the list's scroller in CSS pixels, neither of them text. The
  model then keeps the search, its results and the words typed, with that
  place beside them: an ask that is on its way is left to answer, and the
  pause before one that has not gone out runs on. The results follow the
  stream meanwhile, as they do while shown (`departed`): a hit whose item is
  back in its run leaves them.
- **The return.** The History's next showing, by whatever way John comes back
  to it, has the search again from its first drawing, the words in the
  field, and **nothing is asked of hera for it**: the results are those
  held, and the History's reads are ten a minute. (A showing still reads the
  pages again where their last read began a minute ago or more, as every
  showing does.) The screen takes the place once, at its mount
  (`HistoryModel.takePlace()`): the row is selected again, with
  `data-selected` on the row and `aria-current` on its control, and after the
  first drawing that holds rows the scroller is put at its offset, before
  the browser paints. A row that left meanwhile lets the selection go, as any
  row that is drawn no more does. The focus is not moved: the keys act on the
  selected row wherever the focus is.
- **With no search on** the selected row and the scroll place are given back
  in the same way where a screen was pushed from the History: the memory is
  one, and J53's "place" covers it (decision 22).
- **Where the words go.** They are the page's memory alone, the model's, the
  whole time, and in the one signed request that asked for them; never in a
  store, in `history.state`, in a URL or in the title, and the entry's state
  is what a push always wrote, the item's id. A kept search goes where the
  History's other text goes: at a hidden page, at the ten idle minutes'
  purge and at the session's close (`forget()`, which drops the place with
  the rest), and at a reload with the page's memory. So Back after the page
  was hidden under the item's screen shows an empty field and the pages
  read anew. Not built, by J53's own words: a kept search that survives a
  hidden page.
- **What is not kept.** A History left with nothing pushed over it, by the
  navigation, a key (`G` then a letter, Cmd-1 to Cmd-3, the palette), a link
  or a notification's tap, drops its search with its screen, as built: the
  screen's cleanup calls `hide()` bare.
- **Tests.** `test/core/history/model.test.ts`, the group named for J53:
  `aSearchIsKeptWhileAScreenPushedFromTheHistoryIsInFront`,
  `aKeptSearchFollowsTheStreamWhileItsScreenIsAway`,
  `aSearchsAnswerThatComesWhileItsScreenIsAwayIsKept`,
  `aKeptSearchGoesAtAPurge`, `aPlaceIsKeptWithNoSearchOn` and
  `theWordsOfAKeptSearchAreStillKeptNowhereButTheModelAndTheRequest`;
  `aPlaceGivenBackSelectsItsRowOnlyWhileTheListDrawsIt` of
  `test/core/history/screen.test.ts`; the wiring pins
  `theScreenShowsTheModelWhileItStandsAndHidesItWhenItGoes` and
  `theScreenThatPushesSaysSoBeforeItPushesAndTakesItsPlaceOnce` of
  `test/ui/history.test.ts`; and three cases of `e2e/history.spec.ts` in the
  four projects (above, "The History's run"). No browser case opened a chat
  from a row then: that a chat keeps the search as an item does rested on
  the one function both push through, which the wiring pins hold. Since the
  parity pass's Task 40 one does:
  `backFromAChatThatARowOpenedReturnsToTheSameWordsResultsRowAndPlace` of
  `e2e/history.spec.ts`.

**What the browser itself may keep of a field** (the fix wave's X16). The
page keeps the search's words in the model and the signed request's query
and nowhere else, and a Positron chat's or item's typed words in memory alone
(J40); but an engine may save the value of a text field with the entry it
keeps for a tab's or a session's restore, in its own profile, which no store
of the page, no purge and no revocation's wipe reaches. So the fields say
that nothing of them is to be kept: `history-search` and the Fleet's
`fleet-search` carry `autocomplete="off"`, `autocapitalize="off"` and no
spell checking, as the palette's field and the pairing's do; and the three
fields that can hold a Positron session's words, the chat's composer, the
Reply sheet's field and the condition's, carry `autocomplete="off"` alone,
their spell checking and capitals left to the browser, since John writes
sentences there. As W5 left it this was not measured: it rested on the
engines' rule that a control whose autocomplete is off is left out of the
saved form state. The parity pass's Task 37 measured it, for Playwright's
headless Chromium alone (`noFieldsWordsAreKeptByTheBrowser` of
`e2e/parity.spec.ts`): a marker word typed into each field of a persistent
profile, the context closed, and the profile's 67 files searched, as UTF-8
and as UTF-16. The word stood in one file, the page's own database
(`Default/IndexedDB/`, where the design stores a quick reply and a
personal Reply's draft), and in no file of the browser's own. That
profile has no session-restore file and no saved-form database at all, so
what a desktop Chrome or a phone's browser keeps for its tab restore is not
shown by it: that is John's row `JD.11`. The comments over the five fields
in `src/ui` say so since the fix wave's Task 59; until then they read that
the measurement was parked. What it costs: a browser no longer offers a half-typed message
back after its own tab restore, which the page's draft store already does
for a personal chat. And a History row's write is guarded as the alarms'
acknowledgement is (`HistoryWrites`): a write that rejects and a listener
that throws are handed to the session's fault, the row's wait ends, and no
row is left waiting for a write that never began.

**Health, and the alarms** (`health/screen.ts`, `controls.ts`;
`HealthScreen.tsx`, `Alarms.tsx`, `Reload.tsx`; C10.1, C10.2, S12.10; the
design's section 8). The root `/health`, which the freshness line opens: on a
paired page the whole line is one anchor to it (above, "The manifest and the
icons"). The screen is the freshness line whole and the time of hera's
snapshot; then the device's alarms that stand, before every section of hera's,
each with its line, since when, and Acknowledge; under them the alarms John
acknowledged in the last 30 days, each its line over the time of its
acknowledgement, with no control (J50; below, "The security checks"); then
one section for each
block of C10.1 that the snapshot holds, in C10.1's order, every value of
hera's shown as it was served and a value the snapshot gives as null as the
dash of an absent value, its row standing; `Review router` in the router
copy's section; Reload while an update is ready; and at the foot this device:
its id, its key's fingerprint whole, the storage line and the build. A tripped
breaker carries the note that it is reset at hera's terminal, since no browser
clears it. Not carried from the native Health, by the design: the builds, the
listener, and the roster's acts.

**The router review** (`side/review.ts`, `health/reviewScreen.ts`;
`ReviewScreen.tsx`; S12.1; C3.2, C3.5). A state of `/health` pushed over it
(the client's word `review` in the entry's state), and no route. It lists what
changed in the conductor's repository since the copy of the router that John
approved, the commits and the files with their diffs, in memory only. A diff
reaches the page as one text node of a `pre`, through no parser: never
Markdown, never a link, never an attribute (`scanTextOnly`). Approve is
offered for the review's head and no other commit, while a commit was approved
before, the head is not that commit and no file's diff is altered; it asks
`Approve {c}?` first, and after every approval that was sent the review is
read again. An approval that hera accepts is held end to end since the parity
pass's Task 39, by `aChangeIsReviewedAndApprovedAndAnswersGoOn` of
`e2e/zzzz-review-approve.spec.ts`, on a commit that the fixture fleet makes
for it (`dev-fleet review`), in `chromium-desktop` alone, since it changes the
approved copy for the rest of a run; `e2e/review.spec.ts` shows hera's
refusal, in the four projects, and the unit tests hold both in core.

**Settings** (`settings/rules.ts`, `quickReplies.ts`, `screen.ts`;
`SettingsScreen.tsx` and its parts; S5.6, S6.6; the design's 5.3, 5.4, 10.2
and section 8; the addendum's 2.2 and section 8). The root `/settings` holds
the theme; the hold, 0 to 5 s, and `Double the hold`; the full swipe, On, Off
or Automatic, with the line that says why it turned off (`Full swipe turned
off: {n} of {m} corrected`), a trip lasting until the setting changes; the
editor of John's own quick replies; the devices of the roster, read only, each
its platform, its state, since when it is paired and `this device`; the
storage line; web push; the Home Assistant path as hera serves it, read only;
the hint of how the app is installed; and, at its foot, `Export time log`,
which hands John the last 30 days of the log as a file of the page's own
making (`saveFile.ts`), ids and numbers and no text of any item; two buttons
that open the key map and the palette where there is no keyboard to open them
by; and, after those three, Reload, while an update is ready. A change of the settings is told
to the browser's other tabs by the one message this phase adds to the channel,
`{"t":"settings"}`, which carries nothing: the tab that hears it reads the
store, and takes the theme and the quick replies at once.

**No step of the undo strip moves a control of Health or of Settings** (the
fix wave's X13; `Frame.tsx`, `base.css`). Both screens stand in the frame's
own detail pane, the base's plain column, and their controls write: Remove
and Move of a quick reply at once and with no undo, the export, Acknowledge.
The strip is on every paired screen, and in that pane it took its own height
above the scroller, some 66 px with Undo, about half that for the outcome and
then nothing, so that each of its steps moved every control of the screen
with no drawing of the screen's own and no wait begun. The frame now hands
the strip there inside a room, a part with the class `strip-room` that is
drawn always, with a strip or without, and the sheet keeps that room one
height, the strip at its tallest, the measure a side screen, a chat and the
list's scroller keep for it (two rules of `base.css`, layout alone, the same
at every width): the strip is laid at the room's top, and one whose line
wraps lies over the scroller's head and takes nothing from it. Under 700 the
room is the last of what is pinned, after the freshness line, the notice and
a failed pairing's line. So Health and Settings keep an empty band of that
height under the bar, as a chat and a detail do. The list's pane and a whole
pane (an item, a side screen, the review) are as they were. And Settings'
Reload, which is drawn only while an update is ready and takes a press at
once, is the last of the foot, where it used to be the first and moved the
export and the two buttons by one place when it came. Since J95 the room
is the foot band's, at the pane's foot (above, "The foot band since J95").
Held by `theFootBandIsOneRoomOfOneHeightOnEveryScreen` of
`test/policy/sheets.test.ts`,
`theFootBandIsTheLastPartOfThePaneThatHasItAndHoldsTheNoticeAndTheStrip` of
`test/ui/look.test.ts` and
`reloadIsTheFootsLastChildAndItsComingMovesNoButtonOfTheFoot` of
`test/ui/settings.test.ts`; no sheet is laid out in a unit test, so the
geometry itself is the browser case's
(`theStripsStepsMoveNoControlOfSettings` of `e2e/settings.spec.ts`). Left as
built and parked for W7 by name, `the stillness of the frame's own detail
pane beyond the strip`: under 700 the notice, a failed pairing's line and a
freshness line that wraps still took their rows there, as they did in a chat,
a detail and an item, and on Health Reload and the snapshot's time stood
above the alarms, whose buttons wait only after the list of alarms changed.
The parity pass's Task 17 built it: under 700 the freshness line keeps a
room of one height in every detail's pane, the notice and a failed
pairing's line are laid over the scroller, and Health's head keeps Reload's
row (above, "The waits a spec respects", "Under 700 nothing that comes and
goes"). The room under the frame's own detail pane's bar is then the
freshness line's and, under it, the strip's. The snapshot's time stands as
it stood: it comes once, with hera's first answer, and does not go.

**The three checks** (`src/core/security`; C2.4, C4.5, S12.9; the design's
5.5) are the audit chain, the answer journal and the roster watch, made at
every change of the sync engine. What raises each alarm, what Acknowledge
does, and where each check writes: below, "The security checks".

**The key map and the palette** (`app/keyMap.ts`, `app/palette.ts`;
`KeyMapSheet.tsx`, `Palette.tsx`; S11; the design's section 8; the addendum's
section 7). Every key of section 8 is one map, `keyAction`, with `KeyReader`
for `G` then a letter, which is two presses. Beside the keys of W2 to W4: `/`
opens the History's search from every screen but the Fleet, whose own search
field it reaches; `?` shows the key map's sheet, whose rows are asked of the
map itself (`keyHelp`), so that there is no second list to drift; `G` then
`I`, `R` or `F` goes to the Inbox, the History or the Fleet, `G` waiting 1.5 s
for its letter, and Cmd-1 to Cmd-3 do the same where the page receives them,
as in an installed window; and the command palette finds any action the keys
take on the screen in front, any conductor that has a session, any session of
the fleet and any item by its id. **Cmd-K opens the palette everywhere, in a
text field too; Ctrl-K opens it only while no text field has the focus** (the
mid-stream ruling M4): in a field Ctrl-K is the system's and the browser's own
editing key, which deletes to the end of the line, and the map gives nothing
for it there, so that the field keeps the press. A bare key acts only while no
field has the focus, never on an automatic repeat and never as part of a text
being composed, and under an open sheet the map lets only Escape and the send
key through. **A text field keeps its own Ctrl and Alt keys**: Ctrl with A, E,
K, D, F, B, N, P, H, T, Y, O, W and `/`, and Alt with each, come to nothing in
a field on every screen, are handed to no screen and are not kept from the
field, which one table holds to the map, to the reader of `G` and to the
page's listener (`aFieldKeepsItsOwnControlAndAltKeys` of
`test/core/app/keyMap.test.ts`; the fix wave's X15). **Escape** closes what is
open, leaves a field, or goes back from a screen that was pushed: from an
item, a chat, a detail, a pane and, since the fix wave, the router review,
which is pushed over Health and has a taker of its own (`reviewTaker`: Escape
is its Back, Z the strip's Undo; under the approval's question Escape is the
question's own cancel). On a root with nothing to close it does nothing and
stays the browser's: on the stream's root, the Fleet's list, Health,
Settings and, since the fix wave, the History's list. On the History Escape
in the search field still empties and leaves it, and under the question
before `Undo D-n` it cancels; with the focus anywhere else it used to rewrite
the History's entry to the stream (`wayBack` answers `stream` for an entry
that names no item), which lost the browser's Forward and left a second
entry of the stream after every use. `G` then `I`, Cmd-1 and the navigation
leave the History. What is typed into the palette is matched in memory and
goes nowhere; a chat that hera refuses to open from it shows its line as the
page's notice, and the palette closes (ruled so, and no longer parked: the
parity plan's decision 13; the notice is the one place for that line).

**Keys, since the parity pass's Task 25.** The palette opens by Cmd-K and by
Ctrl-K, and the key help names the first alone: `lines.ts` composes a cap for
Command and for Shift and none for Control, so the sheet `Keys` has no row
for Ctrl-K (the plan's decision 11). The rest of what that task built:

- **The pane is a screen of the key map's own** (`KeyContext.screen`'s
  `pane`; `paneKey` of `app/keyMap.ts`). W4 read a pane under the Fleet's
  name, so the map could give the help's group `pane` no row. A pane on top
  is now in front under its own name wherever it was opened from, over an
  item beside the stream as over the Fleet's list (`frontOf` of
  `ui/keys.ts`), and `side/keys.ts` names it `pane` among the detail's tops,
  where it was the native `other`. Which screen takes each key is as it was:
  a pane has no key of its own but Escape, its way back, and Z; J, K, the
  arrows, Return and O are the list's beside it from 700, C and P the
  selected row's beside the Fleet's list, and I the inspector's beside a
  pane over an item. The sheet `Keys` draws those nine under `Pane`, its
  last group, whatever screen it is opened over. A session's detail, a
  steward's and a topic stay under `Fleet`.
- **I beside a chat.** The inspector is offered beside a chat as beside an
  item, with its button in the chat's bar, and the map now makes its key
  there while no field has the focus (`chatKey`); in the composer the letter
  is text. The help's `Chat` group names it.
- **The palette takes nothing that just arrived**
  (`PaletteHighlight.found(ids, query, nowMs)` and `takes(nowMs)` of
  `app/palette.ts`). The highlight was already held by its entry's id. An
  arrival still moves entries under the pointer, and gives the highlight to
  the first found where nothing was found before or the highlighted entry
  went. For `SETTLE_MS`, 300 ms, after the entries changed under the same
  text, Return and a click take nothing; the press is dropped and nothing is
  drawn of the wait. A new text begins no wait, the first of an open palette
  among them, and ends none: a wait an arrival began runs its time whatever
  is typed meanwhile, since the first found for the new text may be the
  entry that just arrived. The palette asks the fleet for its snapshot as it
  opens, so on a page that has shown no Fleet the first Return within 300 ms
  of that read's landing is dropped; a spec that takes an entry waits for
  the sessions and that time first (`settledPalette` of `e2e/keys.spec.ts`).
- **Back is listed only where it goes somewhere**
  (`offeredOn(action, screen, wouldAct)` of `app/palette.ts`; `backGoes` of
  `ui/keys.ts`). The map makes Escape on every screen, so the palette listed
  Back on the stream's root, the Fleet's list, the History, Health and
  Settings, where no screen takes it (X15) and the entry did nothing. The
  root now says whether Back goes somewhere from where the page stands: from
  an item's route always, and from a screen pushed over another, a detail, a
  pane or the router review; from a root, nowhere, and Back is not listed.
  On the stream's root Escape still closes a sheet, a row's menu, the
  filter's panel and Select, by the key; the palette offers no entry for it.
- **One opener for a chat asked from a list** (`openChatFromList` of
  `app/openChat.ts`). A row of the stream, an item's screen, a row of the
  History and the Fleet's list with its details and the palette's conductors
  each asked hera for a chat by steps of their own. They are one function:
  it asks hera, through the flow for an item's own chat and through the
  fleet's model for a session's, puts the line on the page's notice where no
  chat comes, tells the session that Chat was opened on an item where it was
  asked on an item's screen or on a row of the History (S5.6), and has the
  chat's tag of the session. It takes the item as its list drew it, where
  the plan's signature named the item's id, since the flow refuses an item
  whose Chat is no such call before anything is sent, and it gives the tag
  beside the chat's id, since the path a list pushes is the tag's. Whether
  the chat still arrives is each list's own to judge after it, and so is
  what a held Chat's return becomes at that push. An item's menu's Chat with
  the session goes through it too, and so through the fleet's model, which
  asks hera once at a time for one session. As Task 25 left it a row of
  the stream's Chat told the session of no correction, as before it, where
  the native app's one opener tells it for every list. The coordinator
  ruled for the native rule, and the fix wave's Task 54 built it: a Chat
  opened on an item is told to the session as a correction of John's
  answer to that item (S5.6: of the latest full-swipe answer to it, within
  its 10 minutes), whichever list asked, the stream's row as the item's
  screen and a row of the History; the Fleet names no item. The four
  copies' cases are one, `everyListOpensAChatByTheOneOpener` of
  `test/core/app/openChat.test.ts`, and
  `aChatOpenedOnAnItemFromTheStreamsRowIsToldAsACorrectionAsFromEveryList`
  beside it holds the row's telling.

**The installable app** (`public/manifest.webmanifest`, `public/icons/`; the
design's 9.1) is above, "The manifest and the icons": the manifest, the four
icons, and `node scripts/make-icons.mjs`, which draws them again and is run
only when the mark, its stroke or the two page colours change. **The service
worker** (`src/sw.ts`, `src/sw/rules.ts`, `handlers.ts`, `push.ts`; 9.2 and
P8) has its rules below, "The service worker".

**Updates** (`app/update.ts`; `Reload.tsx`; the design's 9.3 and 7.8). Every
sync and every health frame names the bundle hera serves; one that is not the
page's own makes the freshness line read `Update ready`, and has the worker
look for its successor. **A tab he may have a pointer on reloads for nothing
by itself** (John's ruling of 2026-12-03: "If there is a button under my
cursor, there should never, ever, be any way in which the content under that
cursor can change without me explicitly changing it"; until it a tab on the
stream's root reloaded as it heard, shown or not). A tab reloads by itself
only while it is hidden, or in the moment after it was shown again or
loaded, which ends at his first input, a pointer's move among them, at a
pointer found resting on the page, and after a second (`app/unseen.ts`); shown, it reads
`Update ready`, and that segment is a button at the end of the freshness
line, in a place the line keeps free always, which reloads as Settings' and
Health's Reload do (`FreshnessLine.tsx`; on a phone's item page, whose bar
has the line's dot and one word, the button is on the list and in Health).
And it reloads by itself only while it has nothing to
lose, whatever its route (until the ruling, the stream's root alone): no
sheet open and none kept with a letter, no hold running, no write and no
pairing on its way, no composer and no other field holding text
(`fieldHoldsText` of `ports.ts`: a search, a quick reply half written), and
an empty outbox. A reload keeps where the page stands: the route is its
address, what stands over the root is the entry's state, and the list's
scroll offset goes through the reload in that state (`listOffset` and
`putListAt` of `ports.ts`), put back in the turn the rows are drawn. Its moments are the worker's three, when a new worker comes to wait,
when the controller changes, and when a bundle is first heard while a worker
already waits (the worker's look for an update then finds nothing newer, and
no other moment would follow); and the page's own, whenever hera has just
named its bundle: a hidden page has no stream, so it looks at hera's build
list (`GET /build.json`, `net/served.ts`) a quarter second after it was
hidden and every 20 s after (not in the turn of the hiding, which is the
turn of an unload too: a page told `pagehide` begins no look and gives up
the one on its way, since WebKit writes a request begun in an unload as an
error of the page; `e2e/leave.spec.ts`), and a page that is shown again, or has just started, looks at once,
beside its sync. So a page that the worker answered with its kept index of
an earlier build, hera not having answered the navigation within 3 s, is
loaded anew in the moment after its load, once. At a
moment of its own a tab asks no worker to take over first and reloads under
the worker it has, which answers the load with the network's index. John's
own Reload first gives hera its time to answer a look, 10 s at the most
(`REACH_MS`): the gateway is started anew at each deploy, and a load made
into that second or two would leave a page without a worker on the
browser's own error. **One tab a browser reloads by itself for a
bundle**: the record `reloaded` of the store `marks` is the browser's, and a
tab that finds the bundle it heard already in it stays. That departs from
7.8's row, by which each tab reloads with nothing to lose, and fails toward
`Update ready`: it is what stops a loop against a gateway whose index and
whose health disagree, where every reload would find the same update ready
(a tab that passed over a record written after its own start would reload in
turn with the other, so that mend was declined). The record is written last,
by a tab that is about to reload: after the takeover, and after the tab asked
again what it has to lose, so a tab that John began something in meanwhile
stays and spends nothing; and what it has to lose is asked once more as the
very last step, in every branch, so that nothing but the reload follows the
answer. A tab makes no load by itself under a takeover that has not come:
where the worker still waits once the port's wait is over, the tab stays, its
record unwritten, and the controller's change is its next moment. **A
takeover names its bundle** (the parity pass's Task 29): the page cannot tell
whose bundle a waiting worker is of, so it asks by the name of the bundle it
heard hera name last, and the worker takes over only where that is its own.
A worker of the page's own bundle is so taken over, with no reload, when the
page hears hera name that bundle and, where that bundle is the one heard
last, as the worker comes to wait; a worker of a newer bundle than the page
has heard of waits on, whatever the page asked, until the tab's own test or
John's Reload names its bundle (above, "Updates with two bundles", with what
a window of a bundle built before the message named one does at the update
that brings this build). Before hera named any bundle the page asks no worker
anything. **A page whose registration failed** has no worker and none of the
three moments, though the browser has service workers: it makes the test of
a page without a worker, once for a bundle, when the bundle is heard with the
registration known to have failed (`registered` of the worker's port; the
parity pass's Task 29, the fix wave's parked `a page whose registration
failed makes the update's test once`). Every other tab reads `Update ready` and
waits for John's own Reload, in Health and in Settings, which goes whatever
the tab has to lose and asks first for what memory alone holds and the reload
would therefore drop: `Reload and lose the Positron draft?` while a Positron
draft is held, and `Reload and lose the reply you began?` while a letter is
chosen on a personal item's kept letter sheet, which no store keeps (the fix
wave's X6; the second line John accepted as written, J52, and the parity
pass's Task 45 enters it in the contracts' C11.7). Where both are held the
question is the Positron draft's. The condition typed on a personal item's
letter sheet is in the store `drafts` since the parity pass's Task 30 and
asks nothing by itself (above, "What the stores keep of a reply begun, and of
an item that turned Positron"). No question can stand before the browser's
own reload, or before an installed app that the system puts away: those keep
a personal item's condition, which the store holds, and still lose its
letter, which only memory holds. Either reload asks the waiting worker to
take over, by
the bundle heard last, and waits for that, 5 s at the most (`TAKEOVER_MS` of
`src/ports.ts`), or until the worker turns `redundant`, as one does that was
replaced and will never take over. John's own Reload then loads the page
whatever the takeover came to, so past the 5 s as well; the tab's own does
not. Nothing is posted between the tabs for an update: each applies the test
for itself.

**At W5's first deploy, every open window of each browser is reloaded or
closed once W5 is served.** A window that was open before runs the earlier
bundle, whose client keeps no answer journal and has no update watch to tell
it to reload; it goes on working, and signs without a journal row. Each
answer given from it is recorded above the floor that the first W5 page of
that browser wrote, and raises `An action was recorded in your <device>'s
name that it did not take.` in a window of the same browser that has reloaded.
It happens once, at this one deploy, and ends when the old window is reloaded;
an alarm it raised is John's own answer, and he acknowledges it (the fix
wave's X18; entered for John).

**Web push in the page** (`core/push.ts`, `src/ports.ts`; `PushControl.tsx`;
the design's 10.2; C7.10). Settings' block is the switch, the subscription as
hera served its host and its state, and `Send a test`. The browser's own
subscription says whether push is on for this browser, and hera's row follows
it: the page puts its subscription at each open, ends hera's row where the
browser holds none, and subscribes again where the served key changed or
hera's row for it reads `expired`. On an iPhone or an iPad only the Home
Screen app may subscribe, so a tab there reads `Install the app to the Home
Screen to turn web push on`; a refused permission reads `Web push is blocked
for this site in the browser's settings`; and a browser without a service
worker, a push manager or notifications draws no block. What the worker does
with a push and with a tap on its card is above ("The manifest and the icons":
"A push", "A click on a card"); the page that is told a path by the worker
checks it again, and opens only `/stream` or `/item/` with 16 hex digits. The
app's badge is set through the Badging API where the browser has one, to
hera's own number, by the page at each of her counts and by the worker at a
push (C2.6's `badge`: blocking and time-sensitive items alone, so it can be
lower than the Inbox entry's number, which counts every row since J126);
where the browser has none there is only the count in the page's title,
which is the Inbox entry's number.

The browser's side of it (`browserPush` of `src/ports.ts`) stands on the
registration the page's start made and keeps, and never waits for ever on a
worker that does not come (the fix wave's X8). `current` and `unsubscribe` read
that registration's push manager with no wait for an active worker, so where
the browser refused the registration, or its first install failed and no
worker ever becomes active, they answer at once: no subscription, and nothing
to end. `subscribe` refuses a key out of form, then a page with no
registration, and otherwise waits for an active worker no longer than a
takeover is waited for, 5 s (`TAKEOVER_MS`): at that bound John's tap ends with
the switch off, and he taps again once the worker is up. `closeCards` closes
every notification the registration shows, and does nothing where there is
none. So Settings' switch no longer stands disabled and waiting for the page's
life where no worker comes, and a later pairing's push is still opened. **A
pairing's push is opened through one door**, `app.openPush()`, by the first
sync and by Settings whenever it shows: only once every ending of the browser's
subscription that the page asked for is over. A subscription the browser
could not end is then still the browser's, and that open registers it with
hera, the browser's subscription deciding, as built. **Where the page ends the
browser's subscription it closes the device's cards too**: at its own wipe of
a revoked device and at a pairing that replaces the stores, the cards being
hera's words for a device that is no more.

**What the pre-flight and the fix slice ruled on John's behalf**, each his to
reverse, and three that he has since confirmed. Nine lines are this plan's own
words (the breaker's hint of the terminal, the question before a Reload, the
blocked push's line, the install hint, the labels `Web push`, `Home Assistant`
and `Proxy`, push's value in Health, and `this browser`): John accepted all
nine as written on 2026-11-22, and the plan's last task enters them in the
contracts. The fix wave's X17 completed that entry in C11.7: the page's title
counts C2.6's `badge` and not the unread count, as the client always drew it;
the five members the client composed that no section of C11 listed
(`Pairing is under way in another window of this browser.`, `hera's answer
could not be read.`, `This page stopped on an error. Reload it.`, the key
help's `then`, and push's `{host} \u00B7 {state}`) are entered, each with
where it shows; and so are J46's `Copied` and `Could not copy.`. Not entered:
`Reload and lose the reply you began?`, which waited for John's word then and is entered since, John having
accepted it as written (J52; the parity pass's Task 45). The freshness line is a link that opens Health, and so stands as
tall as a control on every paired screen. From 700 the list column beside
Health and beside Settings is empty. The block of this device stands in
Health, and the storage line in both. Where the browser's storage refuses the
journal's write, the answer is not sent, the line reads `Store could not be
read.`, the queue stops, and that queued answer is treated as one that may
have been sent (so W5 left it; since the parity pass's Task 12 the queue goes on
past such an entry, a later message of the same chat waiting behind an
earlier one, and the entry is not called tried, so that its Undo says
undone). A broken audit chain with more records behind the break leaves
the page live under its alarm, as the native app does (M1; confirmed by John).
In a text field Ctrl-K is the browser's (M4, above). Acknowledge, Mark unread
and Undo take no tap for the settle time after their list moved. A page that
reloads by itself first waits, 5 s at the most, for the new worker, and does
not reload where the worker has not taken over by then; and one tab a browser
reloads by itself for a bundle, the others reading `Update ready` (the fix
wave's X7). A chat
refused from the palette shows its line as the page's notice. The History's
list takes J, K, Return and O at every width, and the key help has no group
for the pane. The worker's two fixed lines of a card are constants of the
worker's own file. A search typed over is aborted on the wire since the
parity pass's Task 27, and still
counts against hera's ten history reads a minute. A notification tapped for
the item, or for the stream, that already stands under a pane, a session's
detail, a steward's or a topic brings it to the front, since the parity
pass's Task 49 and by John's decision J64 of 2026-11-24 (the parity plan's
Q22); before it the tap left that screen in front. What a card's press
comes to is `toldStep` of `core/app/routes.ts`: a push as any other, but
that at the path already shown, with such a screen's entry in front, it is
one new entry at the same path whose state holds nothing. That entry names
no side screen, so the covering screen is drawn no longer and its model is
closed as at any close, and the item is in front, at the card's own item
where the pass had moved on. The covering screen's entry stays under the
new one, one Back of the browser away, and the item's own Back leads to the
stream, as from any card. No history is walked back: the page keeps no
count of the screens stacked over an item. Every other push of a state
that holds nothing to the path shown still writes nothing (`pushStep`,
unchanged). `aCardPressedForTheItemUnderItsPaneBringsTheItemToTheFront` of
`e2e/push.spec.ts` holds it in the two Chromium projects. A row of the
list is no card, and has X10's rule since the parity pass's Task 33, whose
case 29 found the row dead (the other half of the W2 review's N1): from
700 the list stands beside the detail, and a press on the row of the item
that lies under its own pane, or under a session's detail, a steward's or
a topic, pushed the path already shown with a state that names no screen,
which writes nothing, and left that screen in front. What the list pushes
goes through `listStep` of `core/app/routes.ts` now: such an open is the
way back, the page's own, while the item's screen under the side screen
has that very item in front or has not said, as a panel's title over its
own item is the way back (W4's X10); every other open from the list is the
push it was. One Back is taken: under a side screen that was itself pushed
over another, the row returns to that one, and where the pass moved on or
ended beneath the side screen the row is as it was, a push that writes
nothing. `anOpenFromTheListOfTheItemUnderAScreenPushedOverItIsTheWayBack`
of `test/core/app/routes.test.ts` and
`aRowOfAnItemBehindThePassShowsItAndItsMenuOpensThePane` of
`e2e/stream.spec.ts` hold it. The page sends its push subscription to hera at every open. For every
message John sends, to a Positron session too, the browser keeps the message's
random id and the time, and nothing else of it, for 30 days or more, since the
journal needs it to tell an answer made with a copied key from his own
(confirmed by John): so `a Positron chat keeps nothing on the device` now
reads `no text, and nothing that names the chat`. And an end-to-end run needs
port 7446 free for the fake push service (so W5 left it; since the parity
pass's Task 4 a run finds a free port for the fake, and holds no fixed one).

**How it is held.** `npm test` runs 4,333 tests in 171 files at the head of
the fix wave's residual round (4,325 in 171 at the fix wave's own head; 4,257
in 170 as this phase's ledger task left it; 4,253 in 170 as
the fix slice left it; 3,366 in
136 at the phase's base), the Swift cases that have a web counterpart among
them, each under its Swift name, and the contracts' vector A1 for the audit
chain. `test/PORT-LEDGER.md` has a row for every Swift test file that holds a
test, 118 of them: 96 read `done`, 14 `none`, and 8 `part`, each of which
names the parity pass (W7) and the tests it owes; the paragraph that ends the
ledger says what that task closed, paid and made. Two scans hold the phase's
rules of the source, beside the widened scan of the worker: `scanOneDoor`
(only `src/core/net/client.ts` signs, and only it calls `fetch` for the page,
so that the journal's write stands before every signature) and `scanTextOnly`
(the review's model and its screen reach no parser and draw no link). The
end-to-end specs run against the fixture fleet, twelve files of this phase's
own, two more tests in one earlier file and one more in another: the harness's own proof
(`harness-app`), phase 2D's run (`phase2d`), the History (`history`, and the
last test of `zz-steward`), Health, the review and Settings (`health`,
`review`, `settings`), the keys and the palette (`keys`), the installed app,
the worker and the app offline (`install`, `worker`, `offline`), updates
(`update`) and web push (`push`), each with its table above, under "End-to-end
tests".

**A whole run with W5 in it.** The one whole `npm run e2e`, in the four
projects on one carried gateway and fleet, is the coordinator's to make, after
this phase's last task and its fix wave (above, "The whole runs"). One was
made between the phase's two halves, on 2026-11-22 at `work/web-app` 88a97c8
with the director's `01a6eb0`, when the harness's task had changed the
fixtures every spec stands on and before the phase's own specs were written:
of 960 tests 794 passed, 12 failed and 154 were skipped, in two hours and
three quarters. The 12 are accounted for, with no source of the product
changed: eight were two tests of `chat-positron` in the four projects, which
forbade any id of a drawn message in what the page keeps, where the journal
now keeps the id of each message John signs (the tests were adapted to the
ruling that John confirmed, above); two of `look` in `webkit-desktop` were
WebKit's own line for a request that a load cut, which the guard now leaves
out, with a test of its own in `harness`; one of `stream` was the test's own
race; and one of `chat-scroll` ran while the machine's load passed 100 and did
not repeat alone.

Read from the specs as the fix wave leaves them (`playwright test --list`,
which starts nothing), a whole run lists 1,284 tests in 43 files, 321 in each
project. W5 adds 360 of them, 90 in each project: nine of `harness-app`,
fourteen of `phase2d`, ten of `history`, seven of `health`, four of `review`,
ten of `settings`, twelve of `keys`, one of `install`, four of `worker`, three
of `offline`, six of `update`, seven of `push`, two more of `harness` and one
more of `zz-steward`. Six of the 90 are the fix wave's: one each of `harness`,
`history`, `health` and `settings`, and two of `keys`. Of the 360, 65 are
skipped: a phone project skips the nine of `harness-app`, the two more of
`harness`, eleven of `keys`, one of `health` and one of `update`; a desktop
project one of `keys` and one of `history`; `chromium-phone` and
`webkit-desktop` the one of `settings` that runs in the other two; a WebKit
project the one of `install` and three of `push`; and the one more of
`zz-steward` runs in `chromium-desktop` alone. That is 29 in `webkit-phone`,
26 in `chromium-phone`, 8 in `webkit-desktop` and 2 in `chromium-desktop`.

By the times their own runs took, one project at a time, each on a gateway and
a fleet of its own with other work on the machine: `phase2d` some five and a
half minutes; `history` some two; `health`, `review` and `settings` a little
over two together; `keys` under two in a desktop project and seconds in a
phone project; `install`, `worker` and `offline` about one together; `update`
about three in a desktop project and two in a phone project; and `push` about
one in a WebKit project and three and a half in a Chromium project. That is
some fourteen to nineteen minutes a project, and a little over an hour over
the four, on top of the phases before it. The four projects of this phase's
files were never run one after another on one fleet, which is how a whole run
meets them. The fix wave's six tests add under a minute and a half to a
desktop project and some twenty seconds to a phone project, by their own
runs: the double click some 25 s, the two of `keys` some 15 s, the strip
over Settings and the History's hidden-and-shown case some 8 s each, and the
harness's one under a second.

Of hera's typed operations, W5's files make 19 in `webkit-phone`, 21 in
`chromium-phone`, 21 in `webkit-desktop` and 24 in `chromium-desktop`, 85 in a
whole run (an estimate, read from the specs and counted in no run), each on a
device of the test's own but the one of `keys`, which is
the worker's device's and is undone inside its hold: nine of `phase2d` in each
project; three of `history`, and one more in `chromium-desktop`, the real `D-n
undo` at the end of `zz-steward`; four of `health`, `review` and `settings`;
one of `keys` in a desktop project; two of `install`, `worker` and `offline`;
one of `update` in a phone project and two in a desktop project; and two of
`push` in a Chromium project. `harness-app` types nothing. What each file
leaves standing in the fleet, in the served bundle and in the worker's profile
is said under its own table ("What the file types and leaves, in a project");
every test that serves the second bundle serves the first again in a
`finally`, each of the two files that serve it once more in an `afterEach`,
and `push` leaves no subscription, hera's notifier off and the fake
answering 201. The fix wave's six tests type nothing. Where each runs: the
History's marks one notice of `dev-limited`'s read, on a device of its own;
the strip's marks one read and undoes the mark, on a device of its own; the
double click pairs two devices; and each of the two of `keys` pairs one, one
of them opening `dev-menu`'s chat, which types nothing. Every such device is
revoked with its profile, and every notice ended.

### The service worker

The design's 9.2, as `classify` of `src/sw/rules.ts` and the handlers of
`src/sw/handlers.ts` build it. The first row that holds decides, and a query
and a fragment change no row.

| Request | What the worker does |
|---|---|
| Install | Asks hera for `/build.json`, for the index at `/` and for each file the list names, each past the browser's own store. Only when all of them came with 200 and are this bundle's does it make the cache `inbox-<bundle id>` and fill it, each file under its own path and the index under `/index.html`; an install that did not come whole puts nothing |
| Any method but GET; another origin; a URL that does not parse | Not answered: the request goes as if no worker stood there |
| `/v1`, and every path under `/v1/` | Not answered, whatever its mode or its spelling: the network, never a cache, the stream included |
| `/sw.js`, `/build.json` | Not answered: the network only, so that each is the newest there is |
| A navigation to a client route: `/`, `/stream`, `/history`, `/fleet`, `/health`, `/settings`, `/pair`, or `/item/` and 16 hex digits | The network's index when it comes with 200 within 3 s (`NAVIGATE_TIMEOUT_MS`), the slow request aborted; else the cached index; with none cached, whatever the network gives |
| `/manifest.webmanifest`, and a file directly under `/assets/` or `/icons/` | The cache, and the network where the cache lacks it; nothing is added to the cache at run time |
| Everything else, the path `/index.html` itself among it | Not answered |
| Activate | Deletes every cache whose name is not this bundle's |

Where this differs from 9.2's words: the gateway serves no route
`/index.html`, so the install asks `/` and keeps the answer under that key,
which is the cache's own word; and the last row is the rule for everything the
table does not name, so that a path nobody thought of is never served from a
cache.

The worker holds no key, no response of the API and no item. No file of it
names `indexedDB`, none signs, and it imports nothing of the client but
`src/core/pushPayload.ts`, which is the worker's alone (below, "Rules"). Its
cache holds the files `build.json` lists and the index, put at install and at
no other time (`nothingIsPutIntoTheCacheAfterInstall`). It never claims a
page: a page loaded before the first worker stays uncontrolled until its next
load. And a worker that waits takes over only when a page asks it to by the
name of the worker's own bundle (`{"t":"skipWaiting","bundle":...}`), which a
page does when it already runs the bundle hera serves, and before a reload
for the bundle it heard.

To remove the worker from a browser, clear the site's data for the inbox's
origin, in the browser's own settings. That removes the worker and its cache,
and with them the database `inbox`: the key and the pairing go too, the page
then reads `This browser is not paired.`, and the browser is paired again from
hera's terminal. There is no way to remove the worker alone that lasts, and
none is needed: the page registers its worker at each start, so one
unregistered by a developer's tools is back at the next load, and a worker of
an older bundle gives way to the next by itself (above, "Updates").

### The security checks

A device makes three checks at every change of the sync engine
(`SecurityWatch` of `src/core/security/watch.ts`), on the audit page and the
roster that the change carries: the audit chain, link by link from the
checkpoint it keeps (`audit.ts`; C4.5 and the vector A1); the answers, the
messages and, since the parity pass's Task 8 (John's J54), every other signed
write that the audit attributes to this device, against the journal of what
it signed (`journal.ts`); and the roster, against the devices this browser has
acknowledged (`rosterWatch.ts`). What one change's checks come to is written
in one transaction of the store `audit` (`state.ts`), so that the checkpoint
never moves without the alarm its page raised. An alarm's line is composed
once, when it is raised; it stands until John acknowledges it in Health, is
counted in the freshness line (`1 alarm`, `{n} alarms`) and on Health's entry
of the navigation while it stands, and is kept for 30 days after his
acknowledgement, as the record, and listed in Health for those 30 days under
the alarms that stand (below, "The acknowledged alarms"). One finding is one
alarm, however many syncs or tabs find it again, and an alarm whose id is
kept is not raised a second time: so after an acknowledgement the same
finding is not raised again while its record is kept, with one exception, a
break of the chain that the acknowledgement could adopt nothing of, which is
raised again at the next sync while the fault is found (the paragraph under
the table). One alarm takes no acknowledgement, a rewound audit's: it
stands until the browser is paired anew (John's J51 of 2026-11-23; the
table's third row and the paragraph on it under the table). And one
acknowledgement moves the checkpoint, a break's, which adopts the broken
record (John's J50 of the same day; the table's first row).

| Alarm | Its line | What raises it | What Acknowledge does |
|---|---|---|---|
| `chain:<seq>`, a break | `The audit chain broke at record {seq}.` | A record of the audit page that does not follow from the last one this browser verified, `<seq>` that record's; or a page that says no more follow and stops short of the audit's head, `<seq>` that of the record after the last one verified, of which hera served nothing (the parity pass's Task 28). Verification stops at the record before it; a page that verified nothing ends the sync live, under the alarm (M1). While the alarm stands every sync asks the audit again from the stored checkpoint, hera serves the same first 1,000 records after it, and the sync ends there: no link past the break is verified, and only those 1,000 records are held to the journal | Notes when, and adopts the broken record as the checkpoint (J50): its seq and its hash as hera served it, written in the acknowledgement's own transaction, only forward, and never while a rewind's alarm stands. The next sync asks from that record, verifies what follows it and holds it to the journal, and a later record that does not link is a second break, with an alarm of its own; the records between the old checkpoint and the adopted one are trusted on John's word. A break with nothing to adopt, the page that stopped short and a record whose hash is not 64 lowercase hex digits, is noted and adopts nothing, and is raised again at the next sync while the fault is found (below) |
| `chain:<seq>`, a prune | `The audit was pruned past this device's checkpoint at record {seq}.` | An audit whose base is past the checkpoint, so that records were removed that this browser never checked, `<seq>` the checkpoint's. The checkpoint moves to the base, by the check itself | Notes when, and moves nothing: the check has already gone on from the base. Once acknowledged its id is passed over while its record is kept |
| `rewind:<seq>` | `The audit ends before this device's checkpoint at record {seq}. Pair this browser again.` | An audit whose head is below the checkpoint: the chain was rewound or replaced on hera, as by a restore of its store. Nothing moves, and the page is live under the alarm (J44) | It has none (J51). In its place the alarm carries `Pair this browser`, which opens the pairing screen over the paired page: the paste field under its hint, and a `Cancel` that returns to Health with the alarm standing. A link pasted there asks `Replace this browser's pairing?` as any link does, and the new pairing's commit empties the browser's stores, this alarm among them. Until then the alarm stands, the checkpoint and the floor do not move, and nothing is verified (below). Its id is its own (M2), so that it is raised whatever break of the same record is kept |
| `stranger:<id>` | `An action was recorded in your {name}'s name that it did not take.` | A record above the floor that the audit attributes to this device, whose `answer_id` or `message_id` the journal does not hold, or, since the parity pass's Task 8 (J54), whose `write_id` it does not hold: how the use of a copied key shows. A `write_id` is held to an id signed as a write's alone, and an `answer_id` or a `message_id` to one signed as an answer's or a message's (C2.4). The line says `An action` of each, an answer, a message, a mark, an undo and an approval alike: the words are John's (J67), built by the fix wave's Task 51 in the place of `An answer was recorded in your {name}'s name that it did not send`, which said `An answer` of a write that is none. hera's own notice `answer-unsigned` (C11.8) keeps those earlier words. An answer another tab of this browser signed raises none, the journal being the browser's. Where such a use is not shown is below ("What the rule leaves unchecked") | Notes when |
| `device:<device id>` | `New device paired: {name} ({platform}), {time}` | A device that reads active in a sync's roster, or after a `roster` event of the stream, that is not this device and that this browser has not acknowledged. The first roster a browser reads is its seed: every device that reads active on it is taken as acknowledged, and nothing is raised | Notes when, and adds the device to those acknowledged, so that no later roster raises it again |

A break ends at John's Acknowledge, which adopts the broken record as the
checkpoint (J50, "Adopt it, and list it"; C2.4). Until he presses it all is
as a check left it: the alarm stands, the page is live under it (J44), and
the checkpoint has not moved. The press writes the alarm's acknowledgement
and the record the chain broke at, its seq and its hash as hera served it,
as the checkpoint, in one transaction (`acknowledge` of `state.ts`); the
floor stays and the journal is not emptied (X1). Nothing else changes: the
next sync asks from the store's checkpoint, and the check of its first page
says again whether the chain holds. Where the next record does not link on
from the adopted one, as after a record whose hash alone was wrong, that is
a second break, `chain:<seq + 1>`, an alarm of its own, and its Acknowledge
adopts that record in turn. The one acknowledged break is trusted on his
word: the broken record is taken as hera served it, and where the break was
a gap, the records it left out, which no page served, are verified by no
check and held to no journal. A checkpoint is adopted only forward, where the store holds none
or one of a lower seq, so a second window's late press, or a window's press
after a check moved the checkpoint on, moves nothing back; and nothing is
adopted while a rewound audit's alarm stands, under which nothing moves the
checkpoint (J51). A new pairing does not recover a break that is in hera's
own chain, since it verifies from the audit's base into the same record,
and it is not asked for. And **where hera's store was restored from a
backup, a break is not to be acknowledged either: the runbook's K6 is the
rule**, since an audit restored and regrown past a browser's checkpoint
reads there as a break, and adopting it would take on trust what hera wrote
anew in the restored records' place; the browser is paired anew.

Which breaks are adopted. A break and a prune share the kind `chainBroken`
and the id `chain:<seq>`, so neither says which of the two an alarm is: an
alarm carries a member of its own, `adopt`, the broken record's seq and
hash, which a break's alarm alone sets (`chainBroken` of `alarms.ts`) and
which the acknowledgement reads. It is set where hera served the record and
its hash is in C4.5's one spelling, 64 lowercase hex digits, from which the
next record's link can be computed. Two breaks carry none, and read as any
break, `The audit chain broke at record {seq}.`: the page that stops short
of its head, for which hera served no record, and a record whose hash is in
another spelling. **A break with nothing to adopt is noted at John's
Acknowledge, which moves nothing, and is raised again at the next sync
while the fault is found** (the parity plan's decision 23, which John
confirmed: J57): the check names to the store the breaks it found itself
(`again` of a `StateWrite`), and `commit`, which passes over every other
kept id, keeps such an alarm anew, standing, over its acknowledged record.
With the fault gone nothing is raised, and the verification goes on from
the checkpoint as it stood. Only an adopted break's id is passed over, so
no state exists in which the checks have stopped and no alarm stands. A
prune's alarm is no break that a check found again, and keeps the rule of
every other alarm; so does an alarm kept by an earlier build, which reads
with nothing to adopt and is raised again where its break is found again.

One corner comes of the shared id, and is stated as built (the plan's
decision 21): for the 30 days an acknowledged break's record is kept, a
prune past the checkpoint that the break adopted has that record's id,
`chain:<that seq>`, and raises nothing; the check goes on from the base all
the same. To meet it a browser must have verified nothing for the audit's
year. An id of its own for the prune, as the rewind has one, would close
it, and is parked beyond the parity pass
(`aPrunePastAnAdoptedCheckpointIsPassedOverWhileTheBreaksRecordIsKept` of
`test/core/security/watch.test.ts`).

**The acknowledged alarms.** Health lists the alarms John acknowledged in
the last 30 days, the time their records are kept (`ALARM_KEPT_MS`),
directly under those that stand and above everything of hera's, under the
heading `Acknowledged in the last 30 days`: each row is the line the alarm
was raised with over the time he acknowledged it, the latest first, with no
tone of the danger's and no control. So an acknowledgement never vanishes
from view: an alarm he acknowledges leaves the one list for the other at
the press. The freshness line and the navigation count the alarms that
stand and no other. The watch holds the list in a second cell beside the
standing alarms (`acknowledged` of `watch.ts`; `acknowledgedAlarms` of the
app), read from the store at the start of a pairing, after each check and
after an acknowledgement (`acknowledgedAlarms` of `state.ts`), so that what
John acknowledged in another window is listed here at this window's next
change. One record is kept under an id, so an alarm that is raised again
leaves the list and stands, and acknowledged again is listed with the
later time. The heading is John's own word, as proposed and accepted (J58),
and enters C11.7 at the parity pass's close. The store's cases are
`acknowledgingABreakAdoptsItsRecordAsTheCheckpointAndNeverMovesItBack`,
`anAcknowledgedBreakWithNothingToAdoptIsKeptAnewWhenItIsFoundAgain` and
`theAcknowledgedAlarmsOfTheLastThirtyDaysComeLatestFirst` of
`test/core/security/state.test.ts`; the watch's, the block
`an acknowledged break is adopted, and what was acknowledged is listed
(J50)` of `test/core/security/watch.test.ts`; the app's,
`afterItsAcknowledgementTheChecksGoOnPastTheBreakAndTheStrangerIsRaised`
of `test/core/app/inboxApp.test.ts`, beside
`underABreakAStrangerMoreThanAPagePastTheCheckpointRaisesNothing`, which
states what holds until the press; and in a browser,
`anAcknowledgedBreakIsAdoptedAndListedAndTheNextIsItsOwn` of
`e2e/health.spec.ts`.

A rewound audit asks for a new pairing (J51). Its alarm has no Acknowledge:
its line tells John to pair this browser again, and it stands until he does.
While a rewind's alarm stands no check writes a checkpoint or a verified
time, whatever page arrives: a page that hera served before the restore, or
an audit regrown past the checkpoint, links on and is still not written as
verified, so the alarm is the one sign that the checks have stopped, and it
stays until the new pairing. The rule is the store's own, in the transaction
of each check's one write (`commit` of `state.ts`), since the store is every
window's: a second window's check that read the checkpoint before the first
window's commit raised the rewind is held by it too; and the watch tells its
engine that such a page verified nothing, so that no further page of that
sync is asked, and prunes no journal by a time that was not written. A new
pairing's commit empties the browser's stores, so the browser starts clean
at the restored audit's head: its first page is asked from record 0, the
head of that page is its floor, and no alarm of the old pairing is kept,
standing or acknowledged. What a new pairing cannot do is vouch for the
records written in the old pairing's name before it: they lie at or below
the new floor, and nothing holds them to a journal. The journal's 30 days
stand (J43): no journal is kept for the audit's year. The store's cases are
`aRewindTakesNoAcknowledgement` and
`underAStandingRewindACommitPutsNoCheckpointAndNoVerifiedTime` of
`test/core/security/state.test.ts`; the watch's, the five that follow
`underARewindNoneOfThisBrowsersOwnOldAnswersIsRaised` of
`test/core/security/watch.test.ts`, each a restore of hera's audit that ends
with the one alarm standing, nothing verified and nothing raised falsely;
the app's, to the new pairing,
`aRewindsAlarmStandsUntilANewPairingWhichVerifiesTheRestoredAuditToItsHead`
of `test/core/app/inboxApp.test.ts`; and in a browser,
`aRewoundAuditOffersANewPairingAndNoAcknowledge` of `e2e/health.spec.ts`.

What the rule leaves unchecked. W5 left three orders silent under the floor
written once, and two of them are gone: (a), a record at or below the floor
held to nothing after a restore of hera's audit to a head below the floor,
and (b), a rewind found again under the checkpoint seq of a rewind whose
alarm was kept acknowledged. A rewound audit now asks for a new pairing,
which begins the browser's checks at the restored audit's head and keeps no
acknowledged rewind (J51); and with no verification from the audit's base,
the false alarms for this browser's own old answers are gone with them. One
order stays, as built and not mended (the parity plan's Q6, whose default,
the runbook's rule of one window at a pairing, John kept: J65):

- (c) **Two windows at the browser's first checked page can each give a
  floor.** Each reads that none is kept, holds none of its page's records,
  and gives its page's head; the first put is kept. Where the lower head is
  the one kept, a record between the two heads lies above the floor, is
  verified by the other window and is never held to the journal. It can
  happen once for a pairing, or at a browser's first W5 page.

And one thing the journal's check does not reach, since the parity pass's
Task 8 gave every other signed write its id. As that task left it three
signed calls were named by no id (its review): a chat opened without a hold
(`POST /v1/chats`, and `POST /v1/items/{id}/chat` with an empty body), a
build's approval, which a web device's key could sign, and the page's reports
of presence. The fix wave's Task 50 closed the first two. A chat opened
without a hold names a `write_id` of its own, which the page writes into its
journal before it signs (`openChat` and `startChat` of
`src/core/net/endpoints.ts`), so that an opening this browser did not make
raises the stranger's alarm like any other write. What holds that alarm is
the watch's reading of every record that names a `write_id`, whatever its
`op`, which the watch never reads (`strangers` of
`src/core/security/journal.ts`):
`aWriteInThisDevicesNameThatItDidNotSignRaisesItsAlarm` of
`test/core/security/watch.test.ts`.
`aChatOpenedInThisDevicesNameThatItDidNotOpenRaisesItsAlarm`, beside it, is
an instance of that rule with `op: "chat"` written into its records, and
passes without Task 50's change (the re-review's finding). What Task 50
changed is that an opening's record names an id at all, which hera's
`test_a_chat_opened_with_no_hold_names_its_write` of
`gateway/tests/test_item_writes.py` holds. And hera answers a web device's
`POST /v1/builds/approve` 403 `roster_required`, whatever it sends, and
approves nothing: the page never made the call. With them went the hole
that the whole-branch review found beside them (its G1): an answer's or a
message's id that hera had refused was bound to nothing, so that a holder
of a copied key could answer another item, or type another text, under it,
and the journal, which holds that id as this browser's own, raised nothing.
hera now holds an id to the first record that names it: under a refused id
it takes only the same answer or the same text again, as the outbox sends
it once a pause is lifted, and anything else is 422
`idempotency_mismatch`, recorded, with nothing held and nothing sent
(C2.4, C3.1 "The first record binds", CC-97). And since the fix wave's Task 61
an id that hera accepted once is spent, whatever its first record was: any
record under the id that is no refusal's spends it, so that a request refused,
then accepted on its re-send, is not applied again once hera's row for it is
gone, while a refusal's record never spends an id, so that another's refused
tries cannot shut out John's own request sent again. Two limits stay. The
first is presence, and C2.4 states it with its effect: `POST /v1/presence` is
signed and leaves no record, and while a device counts as present a blocking
item's notification is held back, so a copied key that reports presence each
minute holds back those cards with no alarm. The items still stand in the
stream, nothing is answered by it, and revoking the device ends it. The second
is C3.1's own last sentences: a request that hera refused and has not accepted
since can be sent once more under its id by whoever holds the key, the same
answer or the same text alone, and hera takes it with no alarm (below, "What
W7 leaves", which states both).

Where each check writes, all of it in the one database `inbox`, in two stores
that the earlier phases left empty:

- **The journal**, the store `journal`: under each id the device signs as an
  answer or a message, and since the parity pass's Task 8 as any other write
  (the `write_id` of C3.1, new for each call), the record `{ kind, at }`, the
  kind `answer`, `message` or `write` and the time of its latest signing. The one door for a signed
  request writes it (`src/core/net/client.ts`), and its transaction has
  committed before the request is signed, at strict durability, this write
  alone of the page's, so that a crash of the machine does not lose the row
  of an answer that left: an id whose write fails is never sent, and the
  flow reads that as a write that never left, under `Store could not be
  read.` The id journalled is the id the body carries: a call handed another
  is not built (`src/core/net/endpoints.ts`). A row goes only when it is more than 30 days old and also
  older than 600 s before the last audit this browser verified to its head;
  with no such audit nothing goes.
- **The audit chain**, the store `audit`: `checkpoint`, the last record
  verified, or the broken record John adopted by acknowledging a break
  (above), and `verified_at`, hera's time at the last sync whose audit was
  verified to its head, which the journal's prune reads and the freshness line
  does not.
- **The journal's floor**, `floor` in the store `audit`, written once by a
  check: the audit's head at the device's first verified page, which is the
  first audit page this browser checks. No record at or below it is held to
  the journal, so answers given before this browser kept one raise nothing.
  After a restore of hera's audit to a head below the checkpoint, whether
  below the floor or above it, no record is called verified at all: the
  rewind's alarm stands until a new pairing (above), whose first page writes
  a floor of its own. And where two windows make that first check at
  the same time, each gives its own page's head and the first put is kept,
  so that a record between the two heads can go unheld (above, "What the
  rule leaves unchecked", (c)).
  Nothing raises it afterwards and nothing lowers it: no commit and no
  acknowledgement, a break's among them, which moves the checkpoint alone. The builds of the fix wave kept a
  key `rewound_head` beside it and raised the floor to it where a rewind was
  acknowledged. Nothing reads or writes that key now, and a profile that
  has one keeps it, unread, until its stores are wiped (W5 was not live).
- **The roster watch**, `acknowledged` in the store `audit`: the ids of the
  devices this browser does not raise an alarm for, seeded once from the
  devices that read active on the first roster it reads and joined by each
  device whose alarm John acknowledges. A device that was still pending on
  that first roster, a pairing waiting at hera's terminal, is not in the seed
  and raises its alarm when it turns active.
- **The alarms**, one record `alarm:<id>` in the store `audit` for each,
  standing or acknowledged. A break's record carries `adopt`, the broken
  record's seq and hash, where it has one to adopt, and every other alarm's
  carries null there; a record that an earlier build kept has no such
  member and reads as null.

The stores are every tab's of the browser: what one tab verified is not
verified again, what it raised is raised once, and what John acknowledged in
it stands no more in another at that tab's next change.

Two windows sync at the same moments, and each one's page was asked for
before the other's check was written. Three rules keep one window from reading
the other's progress as hera's fault. A commit keeps the higher checkpoint and
the later verified time, in its own transaction, so a window whose check ends
after another's moves neither back, and an acknowledged break is adopted
by the same rule: a checkpoint goes back only at the stores' wipe. The watch remembers the
seq it last gave its engine to ask from, and a page whose head is below the
store's checkpoint but not below that seq is a page another window overtook,
hera's audit having grown between the two answers: it raises nothing and
writes nothing, and the engine goes on from the checkpoint the other window
kept. That rule fails closed: where the watch was not asked before the page,
or could not read the store when it was asked, the page is judged as any other
and `rewind:<seq>` is raised. What the pass costs is one sync: an audit really
rewound to a head between the seq a page was asked with and a checkpoint
another window moved meanwhile is raised at the next sync, which asks from the
store's checkpoint. And a check reads the journal before it reads the
checkpoint, and holds to the journal no record at or below the checkpoint it
read: a row that another window pruned, after it had verified the record,
makes no stranger of an answer this browser signed.

A pairing's commit and
a revocation empty both stores with every other. A check that cannot read or
write its store writes nothing, so the same records are asked for again, and
what failed it is handed to the page's fault, so that the page says its checks
are not being made (M3). The worker makes none of these checks and reads none
of these stores.

### What W5 leaves

By the plan that takes each (the plan's Appendix B, and what the pre-flight,
the fix slice and the fix wave parked by name), as the fix wave leaves it:

- **The plan's own last task.** The device lines that the five client plans
  composed, entered in the contracts' C11.7 and C11.10, the nine own words
  among them.
- **Nothing more to the phase's fix wave,** which followed the review of the
  whole branch (rulings X1 to X20) and has built what this list named for it
  and what that review found. No longer left: the word that Copy worked or
  failed (X14), which `Copy id` on a row, an item and a chat says too since
  the parity pass's Task 49 (J62; it said nothing here); the push model that stayed busy for ever where no worker came
  (X8); the History's line that followed the connection a minute late, and
  the blank History after a hide and a show offline (X9); and the false
  alarms of two windows over one store (X1). What the wave parked is in the
  lists below, each under the name its ruling gave it, and what it left to
  John in the list after them.
- **Mended in the residual round (E1).** Under X7 a tab that had not yet
  heard of a new bundle took that bundle's worker over as it came to wait,
  and `theOtherTabKeepsItsDraftAndReadsUpdateReady` of `e2e/update.spec.ts`
  failed by it in both desktop projects. That takeover is withdrawn: a
  worker's coming to wait is the tab's own moment again, and a worker of the
  page's own bundle is taken over when the page next hears hera name that
  bundle. Since the parity pass's Task 29 a takeover names its bundle and
  the worker takes over only for its own, so a worker of the page's own
  bundle is taken over as it comes to wait as well, and a newer bundle's
  never without the tab's test. What was seen and what holds now are above
  ("Updates with two bundles").
- **W5's first deploy** (the fix wave's X18; entered for John). Every open
  window of each browser is reloaded or closed once W5 is served: a window
  still running the earlier bundle signs without a journal row and has no
  update watch to tell it to reload, and each answer given from it raises the
  stranger's alarm in a window that has reloaded, once, at this one deploy
  (above, "Updates").
- **W7, the parity pass.** Every row of the ledger that still reads `part`,
  eight of them, each named with its tests in the paragraph that ends the
  ledger; the acceptance run recorded against staging (a loopback run
  since, by the parity plan's decision 15: its Task 44); the two requests for
  the production name and the packaging brief (the production request was
  answered on 2026-11-19 by the nix-config session, as the runbook's section
  C records it, and no staging request is sent, J55; still unwritten, as the
  runbook lists them, are the refresh LaunchAgent, the fleet's two
  paragraphs and the harnesses' write permission for `inbox-declare`); and
  each of these, parked by name:
  - From 700, the stream or another list in the list pane beside Health and
    beside Settings, with the heading it stands under: the pane is empty there
    today. (Left empty for now by John's word, J61, to be looked at again
    after first real use.)
  - A group for the pane in the key help, and a screen `pane` in the key map:
    W4 reads the pane and the details under the name `fleet`, so the map can
    give that group no row. (Built by the parity pass's Task 25, for the
    pane; the details stay under `Fleet`. Above, "Keys, since the parity
    pass's Task 25".)
  - A search that is cancelled on the wire once John has typed past it: its
    late answer is dropped today, and still counts against hera's ten history
    reads a minute. (Built by the parity pass's Task 27: the request is
    aborted; the read is still counted, hera counting it as it arrives.)
  - The mark of a send that was tried, taken off an outbox entry whose journal
    write failed: that entry is treated as possibly sent today. (Built by
    the parity pass's Task 12: the mark of the one send whose journal row
    was refused is taken off, `tried_once` telling it from an earlier
    send's, and the queue goes on past the entry.)
  - An approval of the router copy that hera accepts, end to end, which needs
    a command of the fixture fleet that stages a change of the router, and a
    place of its own, last and in one project. (Built by the parity pass's
    Task 39: `aChangeIsReviewedAndApprovedAndAnswersGoOn` of
    `e2e/zzzz-review-approve.spec.ts`, in `chromium-desktop`; the command,
    `dev-fleet review`, was built before the pass.)
  - The row `review` of `SCREENS` and of the screenshot matrix, and rows and
    gallery states for the key map's sheet and for the palette, with W4's
    parked rows for the details.
  - One opener for a chat that is asked for from a list: the stream's, the
    History's and the Fleet's are three today. (Built by the parity pass's
    Task 25, with the item's as the fourth.)
  - A refused chat's line shown inside the palette, the palette staying open.
    (Ruled, not built: the notice is the one place for that line; the parity
    plan's decision 13.)
  - A notification's tap for the item or the stream that already stands under
    a detail or a pane: whether it should bring that item to the front. One
    unit case states what happens today, which is nothing. (Built by the
    parity pass's Task 49, by John's J64: the tap brings it to the front, by
    one new entry; `toldStep` of `core/app/routes.ts`, and that unit case
    turned, `aCardPressedForWhatStandsUnderASideScreenIsAnEntryOverIt`.)
  - And these, which the fix wave parked, each by the name its ruling gave it:
    - `the stillness of the frame's own detail pane beyond the strip`: the
      notice, a failed pairing's line and a wrapped freshness line still move
      Health's and Settings' controls under 700, and Health's Reload and `as
      of` stand above the alarms. (Built by the parity pass's Task 17, but
      for `as of`, which comes once and stays.)
    - `a personal letter sheet's condition kept in the store drafts`: Reload
      asks for it now; the browser's own reload still loses it. (Built by the
      parity pass's Task 30: the condition is stored and outlives a reload,
      the letter is not, and Reload asks for the letter alone; above, "What
      the stores keep of a reply begun, and of an item that turned
      Positron".)
    - `the History's owed read follows the engine turning live`: today it is
      made at the stream's first `health` frame or at the minute's tick.
      (Built by the parity pass's Task 27.)
    - `a search kept while a screen pushed from the History is in front`
      (John's word). (Built by the parity pass's Task 48, "The History's
      search kept while a screen pushed from it is in front", on John's
      decision J53, "Keep the search": above, "What the parity pass's Task 48
      built".)
    - `a showing's re-read keeps the furthest cursor, reach and unreadable
      count`. (Built by the parity pass's Task 27.)
    - `one record for a confirmation's wait and cover, one reader of a failed
      call's line, one hook for the redraw after a wait and one exported
      flag`. (Built by the parity pass's Task 27: above, "What the parity
      pass's Task 27 built".)
    - `the palette takes nothing for a settle time after its entries moved by
      arrival`, with what the palette lists: Back where the taker in front
      refuses it. (Both built by the parity pass's Task 25.)
    - `an audit page that stops short of its head with no more is read as a
      break`. (Built by the parity pass's Task 28; what its Acknowledge does
      is Task 47's, above, "The security checks".)
    - `the audit's first verification paced under the device's request
      budget`, with the coordinator's check before first real use: hera's
      audit records counted, since past about 120,000 a first sync would meet
      429. (Paced by the parity pass's Task 28, 150 ms between the pages of a
      verification, `AUDIT_PAGE_GAP_MS`; the count is John's row `JU.1`,
      whose mark for telling the coordinator is the one number to go by,
      about 100,000 records: W5's 120,000 was of a first sync that was not
      paced, which no browser makes any more.)
    - `a page whose registration failed makes the update's test once, as a
      page without a worker`. (Built by the parity pass's Task 29.)
    - `the takeover past its wait, staged in Chromium`. (Built by the parity
      pass's Task 40: `reloadAfterTheTakeoversCapStillLoads` of
      `e2e/update.spec.ts`, whose load ends, on the new bundle; above,
      "Updates with two bundles".)
    - `a double press in a browser on Undo D-n and on Approve`, and `the three
      wiring pins read the parsed source` (`test/ui/history.test.ts`,
      `health.test.ts` and `review.test.ts`); Acknowledge has its browser case.
      (The double presses built by the parity pass's Task 40:
      `aDoublePressOnUndoOfADecisionSendsOne` of `e2e/history.spec.ts` and
      `aDoublePressOnApproveSendsOne` of `e2e/review.spec.ts`; and
      Acknowledge's browser case did not hold the alarms' wait, which
      `aSecondPressOnAnAlarmThatMovedUpAcknowledgesNothing` of
      `e2e/health.spec.ts` holds since.)
    - `the browser's own keeping of a field's words, measured`. (Measured by
      the parity pass's Task 37, for Playwright's headless Chromium alone:
      above, "What the browser itself may keep of a field"; a desktop Chrome
      and a phone's browser
      are John's row `JD.11`.)
    - W4's name stands: `the item's own More and Drop take a second press once
      the first's 202 lands`. (Built by the parity pass's Task 13.)
    - Left as built, and not ruled: a `link rel=icon` in the index, to end the
      401 for `/favicon.ico`. (Built by the parity pass's Task 29: the index
      names `/icons/icon-192.png`.)
  - And what this record could not place: the things that the earlier phases'
    lists left to W5 and that no task of this plan names, which the review of
    the whole branch is to check against the code. From W4's list, `G` then
    `F` and the Fleet's entry of the navigation while a detail or a pane
    stands on `/fleet` (built by the parity pass's Task 19: a new entry at
    the Fleet's list). From W3's, the History's rows of a chat (`Done for
    now` with its time, `Answered 3, then chat`; held since the parity pass's
    Task 27 by `aChatsRowsReadHerasReasonAsSent` of
    `test/core/history/days.test.ts`: the row reads hera's reason as it was
    sent; and the first of the two in a browser since Task 40, by
    `aChatsRowReadsDoneForNowWithItsTime` of `e2e/history.spec.ts`), and the
    words of the quick
    replies' strip changing under a button with no wait once the editor
    exists (built by the parity pass's Task 22: a change of his own list
    begins the bottom's wait).
- **The gateway stream, by the coordinator's request.**
  `health.notifier.device`, which the page already reads and shows where it is
  served; a `--port` for the served fake push service, whose one fixed port,
  7446, an end-to-end run needs free; a command of `dev-fleet` that stages a
  router change; and a way to ask the steward's question again. And, parked
  by the fix wave and entered for John, `every signed write names its device
  and an id in the audit summary`: a copied key's Approve of the router copy,
  a decision's undo, More, Drop, Digest, Mark read and unread, Done, the Undo
  of a hold and the push calls raise no stranger's alarm today, the summary
  carrying nothing to match. All of it is answered since. `health.notifier.device`
  and `dev-fleet review` were built before the parity pass; its Task 4 gave
  both fakes a `--port` and has a run find free ports of its own; its Task 5
  built `dev-fleet ask`; and its Task 8, on John's word (J54, "Build it in
  W7"), has every such write name a `write_id` that the audit's summary
  serves and the browser's journal holds, so that each raises the stranger's
  alarm as an answer does (C2.4, CC-96; above, "The security checks").
- **The app's stream** (not W7). The native store has the rule that X1 mends
  on the web, the checkpoint written whatever it was: one process over one
  store has no two-window alarms. Its reset at a rewind's acknowledgement is
  the web's rule too, and both have the rewind's flood.
- **John's, from the fix wave: decided since.** The break of the audit chain,
  with its three options (S3, S8; J50); the rewind's flood, and with it the
  silent orders (a) and (b) (J51); the wording of `Reload and lose the reply you
  began?` (X6; J52); and the search kept while a hit is open (J53): each has a
  paragraph of its own at this section's end, with the task of the parity pass
  that built it.
  Left to him, each kept as built by his word of 2026-11-24 (J65) and his to
  reverse: silent order (c), two windows at the browser's first checked page,
  each of which can give a floor, the first put being kept, so that a record
  between the two heads is verified and never held (above, "What the rule
  leaves unchecked"; the parity plan's Q6, whose default is the runbook's
  rule, one window at a pairing); and one tab that a browser reloads by itself
  for a bundle (X7; the plan's Q25), a departure from 7.8's row. Whether
  `renotify` is passed for a second push under a standing card's tag, and
  whether a pen counts as a finger on a History row's action, were not asked
  of him: each is left as built until first real use, by the coordinator's
  call (the parity plan's decision 17), and is his to reverse.
- **W8.** The native bullets of C11.7 that the plan's last task leaves in
  place, and the archive.
- **John's device rows** (the design's section 15), which no task replaces:
  the Home Screen app paired, opened in airplane mode and showing `Update
  ready`; a real push on the Mac and, if S3 passed, on the phone, with its tap
  and its replacement; the badge on an installed app; the cover in the app
  switcher; and whether a tab left for a week is still paired.
- **Not built, by the design.** An answer from the buttons of a push card
  (D8); anything sent while the page is closed (P8); and a roster act of any
  kind, an approval, a revocation or the breaker's reset (5.5).

And what the phase found and did not settle, each recorded where it was found:
a break of the audit chain, standing or acknowledged, ended both of this
browser's checks past it, as in the native app, which John has decided since
(S3, S8; J50; the paragraph after this one); in Chromium a worker told to take over did
so only once the active one was idle, some 30 s on where the active worker had been started again, and
a reload of the one controlled page made in that time never ended, which is
why the client's Reload waits for the takeover first (above, "The harness of
the app's later screens"; a Reload whose takeover outlasts that wait, the
active worker being kept busy, is staged since the parity pass's Task 40, and
its load ends: above, "Updates with two bundles"); headless Chromium has no
notification service and
Playwright's WebKit hands a push to no worker, so a real card, its tap,
`openWindow` and the badge on an icon are John's rows on a device (above, "Web
push in development"); and WebKit reports Settings' one `select` at every
drawing, as it reports the filter's four.

**The break: John's to decide (S3, S8), and decided (J50).** As W5 left it,
a break kept the checkpoint where it was, while it stood and after John
acknowledged it: every sync asked the audit again from that checkpoint, hera
served the same first 1,000 records after it, and the sync ended there, live
(M1, J44). So no link past the break was verified, only those 1,000 records
were held to the journal, and an answer recorded in this browser's name more
than 1,000 records past the checkpoint, which is how the use of a copied key
shows, raised no alarm; after the acknowledgement no alarm stood for the 30
days its record was kept, and nothing on screen said that the checks had
stopped. The native app has that rule still. Three options were put to him:
a second cursor for the journal's check, a line or a list in Health, and an
Acknowledge that adopts the broken record as the new checkpoint.

John decided on 2026-11-23, "Adopt it, and list it" (J50), and the parity
pass's Task 47 built it, with the change of C2.4 entered in the contracts:
his Acknowledge of a break adopts the broken record as the checkpoint, so
that both checks go on past it and a second break is seen, the acknowledged
break being trusted on his word; and Health lists the alarms acknowledged in
the last 30 days under those that stand. Until he acknowledges a break all
is as it was built: the alarm stands, and nothing past the break is checked.
A break with nothing to adopt is raised again at each sync while the fault
is found (J57), so that no state is left in which the checks have stopped
and no alarm stands. All of it is above, "The security checks". The test
`underABreakAStrangerMoreThanAPagePastTheCheckpointRaisesNothing` of
`test/core/app/inboxApp.test.ts` now states what holds before the press, and
`afterItsAcknowledgementTheChecksGoOnPastTheBreakAndTheStrangerIsRaised`,
beside it, what follows it: the sync asks from the adopted record, meets the
second break, and after that one's acknowledgement verifies the audit to its
head and raises the stranger that stood more than a page past the first
break. What the silence of an acknowledged rewind was (X3; "What the rule
leaves unchecked", (b)) went with J51: a rewound audit's alarm takes no
acknowledgement.

**The rewound audit: decided (J51).** As W5 left it, a rewound audit's alarm
took an Acknowledge, which had the browser verify the whole audit again from
its base: after it this browser's own answers older than the journal's 30 days
read as strangers, one false alarm each, and two orders were silent under the
floor written once, (a) and (b) of "What the rule leaves unchecked". The ways
out that were put to him were a new pairing and a journal kept for as long as
hera keeps the audit. John decided on 2026-11-23, "Page asks for a new
pairing" (J51), and the parity pass's Task 46 built it, with the change of
C2.4 entered in the contracts: the alarm has no Acknowledge, its line ends
with the instruction `Pair this browser again.` (his words, J58), it offers
`Pair this browser`, and while it stands nothing is verified and nothing moves
the checkpoint (above, "The security checks"). It takes the two silent orders
with it: (a), since a new pairing begins the browser's checks at the restored
audit's head; and (b), since no rewind is ever kept acknowledged. And it ends
the false strangers, so `the journal kept for the audit's year` is not built:
J43's "at least 30 days" stands. Silent order (c) stays his (the parity plan's
Q6). One thing beside it stays as built, and the runbook's K6 is the rule for
it: an audit restored and regrown past a browser's checkpoint reads there as a
break and not as a rewind, so after any restore of hera's store every browser
is paired anew, and no break is acknowledged.

**The Reload question's words: decided (J52).** `Reload and lose the reply you
began?` was the builders' own (the fix wave's X6) and stood outside the
contracts. John accepted it as written on 2026-11-23 (J52), and the parity
pass's Task 45 entered it in C11.7, beside `Reload and lose the Positron
draft?`; the comments over `reloadDropsReply` in `src/core/lines.ts` and in
`test/core/lines.test.ts` name both. What the question is asked for narrowed
with the pass's Task 30: a letter chosen on a personal item's reply, the
condition typed beside it being stored since, so that a condition alone asks
nothing.

**The kept search: decided (J53).** W5 dropped the History's search when a hit
was opened. John decided on 2026-11-23, "Keep the search" (J53), and the
parity pass's Task 48 built it: the words, the results, the selected row and
the scroll place are given back at the History's next showing, from the page's
memory alone, with nothing asked of hera (above, "What the parity pass's Task
48 built").

Closed by W7. The lists above stand as the phase left them: what a line says
of the app is of that day, and this paragraph says where each went. The table
of every parked name is the parity plan's
(`docs/superpowers/plans/2026-11-23-web-parity.md`, "Where each parked name
went"); a `J` with a number is John's decision, and `JD`, `JS`, `JW`, `JU` and
`J8` with a number are his rows (below, "John's rows"). The ledger: the eight
rows that read `part`, seven by Task 2 and one by Task 3, and the ledger
closed by Task 43. The acceptance run: a loopback run of every suite, in the
four projects, on a quiet hera, and no run against staging (the plan's
decision 15), by Task 44's script, the run itself being the coordinator's;
John's rows stand beside it. The two requests and the packaging brief: Task
45, as the list above says of them. A list beside Health and Settings from
700: left empty for now (J61). A group for the pane in the key help and a
screen `pane` in the key map, one opener for a chat, the palette's settle time
and its Back, Task 25; a refused chat's line inside the palette is ruled and
not built (the plan's decision 13), and the key help names Cmd-K alone
(decision 11). A search cancelled on the wire, the owed read at live, the
furthest page kept at a re-read, one record for a confirmation's wait, and the
History's rows of a chat, Task 27, with the row's browser case in Task 40. The
mark of a send that was tried, Task 12. An approval of the router copy that
hera accepts, end to end, Task 39. Rows and gallery states for the key map's
sheet and for the palette, Task 11. `the stillness of the frame's own detail
pane beyond the strip`, Task 17; Health's own first line, which could still
gain a line over the alarms, keeps the room of two since the fix wave's Task
55 (below, "For John's record"). `a
personal letter sheet's condition kept in the store drafts`, Task 30. `a
search kept while a screen pushed from the History is in front`, Task 48
(J53). `an audit page that stops short of its head with no more is read as a
break` and `the audit's first verification paced under the device's request
budget`, Task 28; the count of hera's audit before first use is `JU.1`. `a
page whose registration failed makes the update's test once`, `the takeover
names its bundle` and the `link rel=icon`, Task 29. `the takeover past its
wait, staged in Chromium`, the double presses on Undo D-n and on Approve, a
second press on an alarm that moved, and row 10 of phase 2D, Task 40. `the
three wiring pins read the parsed source`, Task 16. `the browser's own keeping
of a field's words, measured`, Task 37 (`JD.11`). `the item's own More and
Drop take a second press once the first's 202 lands`, Task 13. `G` then `F`
and the Fleet's entry, Task 19. The words of the quick replies' strip changing
under a button, Task 22. J47's Undo, Task 20. A notification's tap for the
item under a detail or a pane, and `Copy id`, Task 49 (J64, J62). The idle
History, Task 26. The gateway stream's: a `--port` for the fakes, Task 4; a
way to ask the steward's question again, Task 5; the worker's own profile's
device, Task 6; and `every signed write names its device and an id in the
audit summary`, Task 8 (J54). John's decisions J50 to J53 are under their own
headings above. Still his, each kept by his word (J65): silent order (c) (the
plan's Q6); one tab that a browser reloads by itself for a bundle (Q25); the
nine smaller calls of the fix wave (Q28); and WebKit's report of each `select`
(Q10; `JD.7`). J48's numbers wait on first real use (`JU.4`), and his rows are
`JU.1` to `JU.4`, `JW5.1` to `JW5.4`, `JW6.1` to `JW6.4`, `J8.1` to `J8.9` and
`JS3`. Left as built until first real use, by the coordinator's call (the
plan's decision 17), and his to reverse: no `renotify` for a second push under
a standing card, and a pen as a mouse on a row's buttons. Parked beyond W7:
`the journal kept for the audit's year`, not built, by J51; an id of its own
for the alarm of a prune past the checkpoint; an audit restored and regrown
past a browser's checkpoint, which reads there as a break (the runbook's K6 is
the rule for it); the app's stream; W8; and what the design does not build
(D8, P8, 5.5). Struck, each answered before the pass began:
`health.notifier.device`, served by the gateway; `dev-fleet review`, the
command that stages a router change; the row `review` of `SCREENS` and of the
screenshot matrix; the plan's own last task, the device lines in C11.7 and
C11.10; and `the rewound head told apart by its rewind`, withdrawn by E11.
Watched in the acceptance run: the wheel's case of `chat-scroll.spec.ts`, and
a WebKit read cut by a load; what each did in it is below ("Acceptance
run").

### John's rows on staging

The rows that the design's section 13 ends W5 and W6 with, which John runs
himself, four steps for each phase, stand since the parity pass under "John's
rows" (below) as `JW5.1` to `JW5.4` and `JW6.1` to `JW6.4`, written there for
the production name by his decision J55, and have no result yet.

## The parity pass

The phase W7, built on `work/web-app` by the plan
`docs/superpowers/plans/2026-11-23-web-parity.md`: forty-nine tasks, and
after them the plan's Part G, the fix wave of Tasks 50 to 59. The fix wave
followed a review of the whole branch, nine seats, which found no Critical
defect and thirteen Important ones; it mended those with what the pass's own
reviews had handed on, and built John's two decisions that came after the
tasks they turn, J66 and J67. Part G's Task 60 came after those ten, from
the coordinator's own look at a demonstration gateway: a pairing that
completes shows the inbox (below, "For John's record"). And its Task 61
came beside that one, from the review of Task 50: an answer's or a
message's id that hera accepted once is spent, whatever its first record
was (above, "The security checks"). What the pass built
is recorded where each thing stands: in the sections of the phases above, each of whose "What W2
leaves" to "What W5 leaves" ends with a paragraph "Closed by W7"; in
`test/PORT-LEDGER.md`, closed, and `test/PARITY.md`, the native runbooks'
rows each with the test that holds it; and under "John's rows" (below),
which are his own and are run on the production name alone (J55).

The pass's one whole run of every suite, its acceptance run
(`sh scripts/acceptance.sh`), is the coordinator's, on a quiet hera. A first
whole run, on 2026-11-27, was stopped after three of the four projects and
is no run of record: the four cases it failed were each the test's own or
the harness's, by the reviewers' reading, and the fix wave's Task 56 mended
them. The run of record followed the fix wave and its re-review: it was
made on 2026-11-28, the pass's second whole run, and it was not green. Its
record is below ("Acceptance run"), as it ran: three items kept it from
green, and each was mended and run again on its own. A run
is green only where every suite ran whole, on a living fleet, from one clean
commit. Since the fix wave's Task 58 its summary,
`acceptance-out/summary.json`, carries under `pytest` what each of the two
pytest steps counted, and asks of each a test that passed and none that
failed, so that a suite whose tests all skipped themselves is not green; and
the out directory holds the router copy's commit (`dialog-commit`) and the
tree as it was read again once every step was through (`commit-after`,
`dirty-after`), a tree that was not one clean commit from the run's start to
its end being not green.

What the pass built, by the plan's parts. Part A, the port ledger (Tasks 1 to
3, closed by Task 43): `test/PORT-LEDGER.md`, whose last section, "The ledger
closed", gives its numbers: 118 rows, one for each Swift test file that holds
a test, 104 of them `done` and 14 `none`; of the 1,761 Swift tests in its
snapshot, 1,245 have a web test of their own name, 95 are held by web tests
under other names, and 421 have none, each with its reason; and 18 rows for
the files of the UI tests, which hold 191 tests. Part B, the gateway and the
fixture fleet (Tasks 4 to 8). Part C, the end-to-end harness (Tasks 9 to 11).
Part D, the product mends (Tasks 12 to 30 and 46 to 49). Part E, the
end-to-end cases (Tasks 31 to 40). Part F, the record (Tasks 41 to 45): John's
rows, this section, and `test/PARITY.md`, which has 199 rows as this record is
written, 128 that read `yes`, 27 `part` and 44 `no`. Part G, the fix wave
(Tasks 50 to 61).

### Acceptance run

The run of record is the pass's second whole run, and it was not green. No
single whole run of the pass has been green from end to end. Three items kept
this one from green; each was mended and run again on its own, and no third
whole run was made (John's word of 2026-11-28: he does not want this task to
get heavier). The first whole run, on 2026-11-27 at d769f85e, was stopped on
John's order after three of the four projects and is no run of record; the
four cases it failed all passed in this one.

Every number of the run below is read from the run's out directory, which is
kept whole and read-only on hera, outside the repository
(`~/Products/agent-inbox-design/notes/w7-acceptance-run-2/acceptance-out/`):
`summary.json`, `steps`, `load`, `commit`, `commit-after`, `dialog-commit`,
`dirty`, `dirty-after`, `left`, `loop`, `run.json`, `report.json`, and one log
for each step.

- **The date and the run's length.** 2026-11-28, from 05:07 PST to 10:36 PST,
  five hours and twenty-nine minutes (`load`: 05:07:27 and 10:36:27). The
  end-to-end step was five hours and eight minutes of it (`report.json`:
  18,508 s; Playwright's own line reads `5.1h`).
- **Where.** On hera's loopback, against the run's own gateway and fixture
  fleet at `http://127.0.0.1:<port>`: a loopback run, and none against staging
  (the plan's decision 15). John's rows stand beside it and are his (below,
  "John's rows").
- **The command.** `AGENT_INBOX_DIALOG_COMMIT=<the router copy's commit> sh
  scripts/acceptance.sh`, from `web/`.
- **The commit.** `e800a768e794d447998d5d7363817e5997d3767e` of
  `work/web-app`: a clean tree at the run's start, and the same clean commit
  at its end (`commit`, `commit-after`; `dirty` and `dirty-after` are empty).
- **The router copy's commit** (`dialog-commit`).
  `01a6eb017f8efa90f23ce33d40b2a11ce0ceebcc`.
- **The versions.** Playwright 1.64.1 (`report.json`), with one worker and no
  retry. WebKit 27.2 and Chromium 156.0.8078.4, as the spikes' tests name each
  engine in the report, in the two desktop projects; the two phone projects
  run the same two engines and name none. Vitest 4.1.12 (`vitest.log`).
- **The load** (`load`; the averages of one, five and fifteen minutes).
  Before: 7.07, 12.50, 12.55. After: 7.67, 8.79, 9.94.

| Suite | Passed | Failed | Skipped |
|---|---|---|---|
| Vitest (`npm test`) | 4,729 | 0 | 0 |
| The gateway's suite, without `hera` | 8,476 | 0 | 0 |
| The gateway's `hera`-marked tests | 49 | 1 | 9 |
| The Home Assistant package's tests | 21 | 0 | 0 |
| `webkit-phone` | 318 | 0 | 151 |
| `chromium-phone` | 323 | 0 | 146 |
| `webkit-desktop` | 394 | 0 | 75 |
| `chromium-desktop` | 441 | 2 | 26 |

The six steps ended `vitest 0`, `build 0`, `pytest 0`, `pytest-hera 1`, `ha 0`
and `e2e 1` (`steps`). Vitest ran 178 files. The gateway's suite without
`hera` left out the 59 tests that carry the mark, and the `hera` step ran
those 59. The end-to-end step ran 1,876 tests, 469 in each project: 1,476
passed, 2 failed and 398 were skipped. The summary reads `green: false`. Its
other marks: no parity row skipped; no file out of its order (`order` is
null); the tree clean; no process and no directory left; and the fixture
fleet's loop alive at the teardown (`loop` reads `alive <pid>`).

**The three items that failed**, each with its cause, its mend and what was
run after it:

1. **The gateway's `hera`-marked step: 49 passed, 1 failed, 9 skipped.** The
   failed test is
   `test_agent_deck_refuses_the_conductor_routes_send_with_exit_2_before_it_types`
   of `gateway/tests/test_e2e.py`, which pins the agent-deck whose `session
   send` exits were read (`CONFIRMED_AGENT_DECK`): 1.16.39 at the run's
   commit. hera's installed agent-deck had been upgraded to 1.16.40, from
   outside the branch, and the test failed at its pin, as it is written to
   (`'1.16.40' == '1.16.39'`). Mended in 8dede2fa: the exits were read again
   for 1.16.40, between the sources of the two builds, every fact the
   conductor route relies on held, and the pin was moved; the test's docstring
   records the reading. Run after it: at 007cdce7 the `hera`-marked step, run
   whole, read 50 passed and 9 skipped.
2. **`e2e/offline.spec.ts#theNewScreensGoUnderTheCoverAndASearchsWordsGoWithIt`,
   in `chromium-desktop`.** hera answered 429, `rate_limited`, to a page of
   the history. The case shows the History, searches it, and has the page
   hidden and shown again, on a device of its own. By the last project's turn
   more than 400 items had gone from the stream that day, so that each showing
   read five pages, and the case spent eleven pages of the history inside two
   seconds where hera gives a device ten. The three projects before it passed
   the case. The fault was the harness's, and no product file changed for it.
   Mended in e4a3653b (the case waits under the cover by `historyPaced`, as
   every shared way to the History now does) and in 3428b408 (the case looks
   for the search's words before that wait as well as after it). What the page
   itself does at such a pace is a limit that stays (below, "What W7 leaves").
3. **`e2e/harness-app.spec.ts#aPageIsBroughtBackToTheFirstBundle`, in
   `chromium-desktop`** (it passed in `webkit-desktop`, the other project it
   runs in). After `backToFirstBundle` the second bundle's cache still stood
   and a worker of another bundle was on its way. The cause was a race in the
   bundle helper's removal of a page's registrations: the page registers its
   worker at the end of its start, and where that registration landed after
   the helper's removal, Chromium brought the removed registration back whole,
   its waiting worker with it. The harness's again; no fault was found in the
   update path. Mended in e4a3653b (the helper keeps the document from
   registering before it removes the registration, and fails where the load
   that follows is under a worker) and in 3428b408 (the two removals of
   `e2e/look.spec.ts` use the helper's own).

**What was run after the two harness mends**, each a single spec file in one
project and none a whole run (the commits' messages and the coordinator's
ledger hold them). Each of the two cases alone, three times, in
`chromium-desktop`: passed. `offline.spec.ts`, `harness-app.spec.ts` and
`update.spec.ts`, each whole, in `chromium-desktop` and in `webkit-desktop`,
and `offline.spec.ts` in `webkit-phone`: passed. `look.spec.ts` in
`webkit-desktop`, `chromium-desktop` and `webkit-phone`: passed. And at
007cdce7, whose product code is the head's (since the run's commit no file
of the product has changed but in its comments): `npm test`, 4,729 passed in
178 files; the gateway's suite without `hera`, 8,476 passed; the `hera`-marked
step, 50 passed and 9 skipped; and the Home Assistant package's tests, OK. So
each of the three items has passed since, on its own, and the four projects
have not been run whole again.

**Skipped in all four projects**: one test,
`e2e/look.spec.ts#theScreenshotMatrix`. The report gives its skip no reason;
the spec does: the pictures are made only where `INBOX_SHOTS` is 1 (above,
"The look"), for the eye, and nothing compares them. Each of the other 394
skips is of a test that ran in at least one other project, and the report
names its reason. The nine skips of the `hera` step, by `pytest-hera.log`:
three for no production configuration to read the approved router copy from;
three because the approved copy carries the handover, under which a turn has
no 20 s rule (C8.4); and three because the approved router copy lacks
`no_then_chat` (C8.9).

**The breaker's reading at the run's end: `not tripped`.**
`e2e/zzzzz-gateway-log.spec.ts#theBreakerReadsNotTrippedAtTheRunsEnd` passed
in `chromium-desktop`, the one project it runs in, in the run's last file,
begun at 10:36:25 PST. The count of the run's typed operations is not recorded
(the plan's decision 18): no file that a run leaves holds it. So what this
file says a whole run types (above, "The whole runs", and under W3, W4 and W5)
stays an estimate, beside the one thing the run shows of it: the hour's limit
of 300 was not passed at the run's end.

**The watched cases**, those the plan's Task 44 names and those the
coordinator's ledger marked for the run, each with what it did
(`report.json`):

| Watched | In the run of record |
|---|---|
| `e2e/spikes/s2-stream.spec.ts#framesArriveOneByOneWithinASecond` | passed in `webkit-desktop` and `chromium-desktop`, its two projects; two keepalives in a row came 15,009 ms apart in WebKit and 15,013 ms in Chromium |
| `e2e/chat-scroll.spec.ts#afterAWheelScrollAClickOnSendAgainHitsSendAgain` | passed in the two desktop projects, its two |
| A WebKit read cut by a load, of a shape never sent before (`knownForARead` of `e2e/fixtures.ts`) | none met: such a line stays in the guard's errors and fails its test, and no test failed in `webkit-phone` or in `webkit-desktop` |
| `e2e/pane.spec.ts#theArrowsScrollAFocusedPaneAndNotTheListBesideIt` | passed in the two desktop projects, its two; in `chromium-desktop` the pane's box scrolled at the first Up and at the first Shift-Space, so the Up that once left the box at its foot did not recur |
| `hostile.spec.ts` and `item.spec.ts` in `webkit-phone`, and `fleet-stale.spec.ts` in `chromium-phone` | passed: 4 of 4; 14, with 3 skipped; and 3 of 3 |
| `chat-harness.spec.ts` in the two desktop projects | passed, 7 of 7 in each |
| The whole of `webkit-desktop`, with the loop alive at its end | 394 passed, none failed, 75 skipped; the loop is read once, at the teardown, which follows `chromium-desktop`, and it was alive then |
| `e2e/zzzz-notifier.spec.ts#rows3And4LaterPostsNothingAndTheWatchAnswers` | passed in `chromium-desktop`, its one project |
| Case 42, `e2e/tabs.spec.ts#anAnswerWhoseSendTheOtherWindowLostIsNeverCalledUndone` | passed in all four |
| `noStartFailedButThePlantedOne`, `theLogHoldsNoWordOfAPositronSessionOrOfASearch` and `theBreakerReadsNotTrippedAtTheRunsEnd` of `e2e/zzzzz-gateway-log.spec.ts` | passed in `chromium-desktop`, the file's one project, as its two other tests did |
| A hold of 0 left on the worker's profile by `parity-harness.spec.ts` | the file passed in all four (9, 9, 10 and 10 tests), and neither failed case was a hold's |
| The specs behind `history.spec.ts`, on a fleet where `dev-prose`'s chat was put down and brought back | `history.spec.ts` passed in all four (16, 16, 15 and 15 tests), and nothing failed behind it but the two cases above, neither of them a chat's |
| The approved router copy, changed for the rest of `chromium-desktop` once `zzzz-review-approve.spec.ts` has approved | `aChangeIsReviewedAndApprovedAndAnswersGoOn` passed; in the ten files that ran after it nothing failed but the two cases above, and neither's cause is the copy |
| `e2e/fleet.spec.ts#backInOneColumnReturnsToTheRowJohnOpened` (marked on 2026-11-25) | passed in the two phone projects, its two |
| `e2e/health.spec.ts#aStrangersAnswerRaisesTheAlarmInHealth` (marked on 2026-11-25) | passed in all four |
| The four cases that the first whole run failed: `e2e/history.spec.ts#backFromAChatThatARowOpenedReturnsToTheSameWordsResultsRowAndPlace`, `e2e/chat.spec.ts#aPinnedMenuOfSevenAnswersItsSixthFromMoreOptions`, `e2e/policy.spec.ts#theUrlTheTitleAndTheStateHoldNoWord` and `e2e/parity.spec.ts#tabReachesEveryControlOnEveryScreen` | passed: the first three in all four projects, and the fourth in the two desktop projects, its two |

### What W7 leaves

Nothing of the pass waits on a question to John: he answered each one the plan
put to him, and the plan's "What waits on John" is the record of his answers
(J54 to J68). What the pass parks for good, with the reason of each, is the
plan's "Parked beyond W7", and each "Closed by W7" paragraph above names the
lines of its phase that went there. The fix wave has built what the pass's
reviews, the review of the whole branch and John's two late decisions handed
to it, and nothing of that is owed any more: what of it John can meet is
under "For John's record" (below), each with its task. What follows is what
stands after the fix wave, its re-review and the acceptance run.

**Made since the fix wave**, both the coordinator's. The one re-review of
the fix wave's own changes returned on 2026-11-28: no Critical finding, and
three Important, all mended (the folded-line case's in e800a768, before the
run; the two of the documents in 007cdce7). And the acceptance run of record
was made that day and is recorded above ("Acceptance run"), as it ran: not
green by three items, each mended and run again on its own, with no single
whole run green from end to end.

**Still to be made.** The merge to `main`, which waits for John's word: it
is his to give on what the record shows, no whole run having been green.
John's own rows (below, "John's rows"). And first use on the real fleet,
which is not yet prepared (his decision J71, of 2026-11-27: the fix wave and
the merge come first; by J69 first use starts on the merged build and on no
earlier one).

**Limits that stay, which John can meet.**

- **Presence is signed and leaves no record.** Since the fix wave's Task 50
  every signed write is named in hera's audit by an id of the device's own
  making, or is refused to a browser's key (above, "The security checks").
  `POST /v1/presence`, the page's report that John touched it, is signed and
  is no write of record: hera keeps it in memory and makes no record of it,
  and while a device counts as present a blocking item's notification is
  held back. So a copied key that reports presence each
  minute holds back the cards of blocking items, on the phone, the Watch and
  by web push, with no alarm. The items still stand in the stream and in
  every page, and nothing is answered by it. Revoking the device ends it
  (C2.4, which states the limit with its effect).
- **A request that hera refused can be sent once more with a copied key.**
  Since the fix wave's Task 50 hera holds an answer's or a message's id to the
  first record that names it, a refusal's among them (above, "The security
  checks"). What that leaves is the refused request itself: under an id whose
  only records are refusals, whoever holds a copy of the browser's key can
  send that request again, and hera takes it once what refused it no longer
  stands, in the device's name and with no alarm, the id being one the journal
  holds. It can be the same answer to the same item at the same digest, or the
  same text to the same chat, and nothing else: another answer, another text
  or another item under the id is 422 `idempotency_mismatch`, an answer to an
  item that has changed or been answered since is refused by the item's own
  checks, and once hera has accepted the request it is applied no second time
  (Task 61). What is no part of the binding tuple is the sender's to set:
  `confirm` and `as_command`, so that a text which was refused
  `confirm_command` and which John then left unsent can be sent as a command;
  `outbox`; and `hold_ms`, a hold of 0 among them. The page's outbox sends a
  waiting answer or message again by itself only within 600 s of John's tap,
  and his discarding it afterwards changes nothing on hera. How long: hera
  takes the request for as long as the refusal's record stands in its audit,
  which is a year, and the journal holds the id, so that a record under it
  raises nothing, for 30 days from the browser's last signing under it
  (`JOURNAL_MAX_AGE_MS` of `src/core/security/journal.ts`); a record under it
  that comes once the journal has let the id go raises the stranger's alarm.
  So a quiet Health does not say that presence was all a copied key was used
  for. Revoking the device ends it (C3.1, "The first record binds", its last
  sentences; the re-review's finding R-gateway-1).
- **A third line on Health, and the count beside the line.** Under 700
  (in a detail pane under 28rem wide, since the Agenda look's stage 3)
  Health's own copy of the first line keeps the room of two lines since the
  fix wave's Task 55. A third line, as when the notifications are down and
  the scanner is silent at once on a phone 390 wide, moves each Acknowledge
  down by a line. And the count of the items a sync could not read, which
  stands in the same part while it is above 0, has one of the two lines for
  as long as it stands, so that a line which wraps then moves the alarms by
  a line too (above, "Under 700 nothing that comes and goes").
- **Only Health says that an item could not be read.** An item or an event
  that the page cannot read is passed over and counted. The count is drawn
  on Health alone, under its line, in the History's words (`1 item could not
  be read`): the first line of the Inbox has no segment for it (C10.2 gives
  it none), and the navigation's entry `Health` carries the alarms' count
  and not this one. So a question that the page could not read is missing
  from the stream with no sign on the stream itself. No end-to-end case
  draws the count; its value and its drawing are held in Vitest
  (`theItemsASyncCouldNotReadAreSaidInTheHistorysWords` of
  `test/core/health/screen.test.ts`, and `test/ui/health.test.ts`).
- **A paired page that stands at `/pair` with no pairing made there shows
  an empty list.** The route is no root's, and the frame draws no list at
  it. Since the fix wave's Task 60 a pairing that completes there shows the
  inbox (below, "For John's record"), so he meets the empty list only where
  no pairing completes in that window: after `Cancel` on
  `Replace this browser's pairing?`, after a link that was no pairing link
  or whose attempt failed, at the address `/pair` opened by hand on a
  paired browser, and in a second window left at `/pair` while another
  window of the browser pairs, which runs under the new key once it is
  shown again and is moved by nothing (the re-review's finding R-src-1, by
  reading and not seen in a browser; kept as a limit). A press on `Inbox`
  shows the stream.
- **`More options` takes no focus for the settle time after its sheet
  opened.** Since Task 55 the button waits with its sheet's options, 300 ms
  from the opening. A sheet closed by Escape inside those 300 ms returns the
  focus to a button that is drawn disabled and takes none, so the focus
  falls to the page: a keyboard's edge, which a press or Tab ends.
- **Two entries of the history can name one item**, after the row of an
  item behind the pass (below, "Back during a pass"): the page cannot see
  the entry beneath, and this is not mended.
- **The History shown from empty three times in half a minute is refused
  for some seconds** (found on 2026-11-28 by the review of the acceptance
  run's harness mend; low; not mended, and the first-use runbook does not
  name it). A showing of the History with nothing held reads up to five
  pages of 100 items by itself (`HISTORY_PAGES_AT_ONCE` and `HISTORY_PAGE`
  of `src/core/history/model.ts`), and hera gives a device ten pages of the
  history a minute. So on a day whose history has run past about 400 items,
  the History shown from empty three times inside about half a minute, or
  twice and a search, draws hera's line `Too many requests: wait {n} s.`,
  which read 5 for `{n}` in the acceptance run's failed case. The refused
  pages are asked again by themselves, once, when the wait is over, while
  the screen is still shown. A refused search is not asked again: its words
  must be typed again.

**Not proved end to end.** Of case 28, the half in which No, then chat pushes
the chat and leaves one answered record: the director's line that every run
takes carries that capability off, and the unit tests hold the rule
(`test/PARITY.md`, its row `2A.6`). Row 10 of phase 2D reads `Not sent` and
`Question gone`, and no longer the native row's `Not sent: already answered
in the pane`, whose line no end-to-end case holds. A folded line of a chat
is looked at by one browser case since the fix wave's Task 55, for a link
(`aFoldedLineLongerThanItsColumnHoldsNoAnchorAndTheOpenMessageDrawsItWithItsHost`
of `e2e/chat.spec.ts`); no browser case looks at an emphasis in a folded
line, as Task 15 has it drawn, and `test/ui/chat.test.ts` holds that
drawing. And the parity table's rows that read `part` each say
what is left of them (`test/PARITY.md`: `2B.11`, the Digest's reply joining
the steward's chat on a page, `D.36`, `D.43` and `G2C.14` among them).

**Words that describe the past.** The pass's Task 45 listed here the
comments and the one document that said something was parked which the pass
had built or measured, in files that no task of the pass could write. The
fix wave's Task 59 brought each to the code: `src/core/app/session.ts`, on
the one transaction of an outbox reading (three until Task 12);
`src/core/side/screens.ts`, over `itemUnder`, and its test's comment, on why
the route under a side screen can name another item than the pass shows
(the entry follows the pass since Task 19, but not under a side screen's
entry); the comments over the fields in `src/ui/chat/Composer.tsx`,
`src/ui/item/ReplySheet.tsx`, `src/ui/item/ConditionSheet.tsx`,
`src/ui/history/HistoryScreen.tsx` and `src/ui/side/FleetHeader.tsx`, on the
measurement of what a browser keeps of a field (measured by Task 37, as far
as a headless engine shows); and the look's addendum,
`docs/superpowers/specs/2026-11-17-agent-inbox-web-look-and-feel.md`, whose
4.9 to 4.11 now say what a detail's pane does with the notice, a failed
pairing's line, the freshness line and the strip's room (above, "The waits a
spec respects"). One comment is left as it reads: the head of
`src/core/lines.ts` says that `pairAgain` and `acknowledgedAlarms` "enter
C11.7 at the parity pass's close", and C11.7 has held both since Task 45.

### For John's record

What the pass changed that he can see, beside what his own decisions asked
for, each with the task that made it: first what the pass's forty-nine tasks
changed, and then what its fix wave did. The first-use runbook,
`docs/first-use-runbook.md`, says each of these to him in its own words,
under "What is not in the app yet", "How the pages behave", "What you give
up for now" and "After each later update", but for what the last bullet
holds, which the runbook leaves out, as that bullet says.

- **Back during a pass** (Task 19; J56). Seven cases read otherwise than
  before. Back from a chat opened on a later item of a pass, and that chat's
  Next, Done for now and a held Chat's Undo, land on the item the chat was
  opened from, where they landed on the pass's first item. Back or Forward
  onto an item's entry from anything pushed after it shows the item the pass
  had come to. The row of an item that the pass has left behind, the one it
  began at among them, pressed in the list beside, and a card or a palette
  entry for it, is a new entry, and Back from it returns to the item the pass
  had come to. The row, card or palette entry of the item in front writes
  nothing. A reload during a pass shows the item in front, and after the pass
  has ended its last item. The Fleet's entry of the navigation, `G` then `F`
  and Cmd-3 from a detail or a pane are a new entry at the Fleet's list, and
  the Inbox's entry likewise while a side screen stands on the stream. And one
  Back can show nothing new: after the row of an item behind the pass, where
  the pass at that new entry moves on to the item of the entry beneath, two
  entries name one item; the page cannot see the entry beneath, and this is
  not mended.
- **The list's row of the item under a side screen** is the way back to that
  item, by one Back and no new entry; before, the press did nothing (Task 33's
  mend: `listStep` of `core/app/routes.ts`). Since the fix wave's Task 54 the
  row is dead in no case: where the pass moved on beneath the side screen, or
  ended, as an Undo answered late can make it do, one press writes one new
  entry over the side screen and shows the row's item, and Back from it
  returns to the side screen (the whole-branch review's C12;
  `oneClickOnTheRowOfTheItemUnderAPaneShowsItWhereThePassMovedOnBeneath` of
  `e2e/stream.spec.ts`).
- **An idle page asks hera nothing**: a personal item shown through ten idle
  minutes stands as its snapshot gives it, answerable and without its context,
  until his return: a key or a press anywhere on the page, a click on a push
  card, the browser's Back or Forward, or the page's coming to the front (Task
  34's mend; the fix wave's Task 53 for all but a key or a press on the item's
  own screen, and for the questions pinned over a chat and on a detail, which
  read no question whole while the page is idle either: the whole-branch
  review's C21; above, "What an idle page asks, and what ends its spell").
- **A window that changes its layout keeps what is open.** A window narrowed
  from two panes to one keeps the item's screen and its open sheet (Task 37's
  mend); a phone turned from its side to upright met the loss. Since the fix
  wave's Task 55 the list's pane, and the pane in which Health and Settings
  stand, are each the same pane in every layout (the whole-branch review's
  U2), so that such a turn or a resize keeps what stood there too: on the
  stream, Select's picks and an open filter or review sheet; on the History,
  the search with its results, for which hera is asked nothing again; and in
  Settings, a quick reply half typed
  (`aResizeAcrossTheLayoutsKeepsTheScreen` of `e2e/parity.spec.ts`, which
  holds the History's and Settings' screens through the widths).
- **The undo strip's bar stays, empty, for 300 ms after its Undo goes** (Task
  18); he kept it as built (J68).
- **A lost Digest holds its steward's button for up to a minute**, where it
  was free at once; and Z more than a minute after an answer whose reply was
  lost returns nothing, where it waited for a sync (Task 13). Since the fix
  wave's Task 53 the `Sending` mark of a write whose reply was lost ends a
  minute after the write's request, by the device's clock, at the session's
  own tick, as a sync served then ends it; on a live stream that brought no
  sync it could stand on (`tick` and `dropUnheld` of
  `src/core/item/answerFlow.ts`;
  `aLostWritesSendingMarkIsEndedAtTheTickAMinuteAfterItsRequest` of
  `test/core/item/flowText.test.ts`). An answer, a Reply and a held Chat are
  settled by what their item says alone, as before
  (`noTickDropsAnAnswerWhoseUndoWaitsForASync` of
  `test/core/item/answerFlow.test.ts`).
- **A Return in the palette inside its settle time is dropped and says
  nothing** (Task 25; `JD.14`).
- **What stays under 700** (Task 17): a failed pairing's line covers the first
  label of Settings until the next load; the tail of a first line that wraps
  lies under the strip while one stands; a notice lies over part of an item's
  open menu for its 2 s; and the two movements that follow his own hands, the
  composer's growing and a change of text zoom (the plan's Q32, kept).
- **At the update that brings this build**, a window still on the earlier
  bundle reads `Update ready` and does not reload by itself, and hera refuses
  its marks, undos and approvals until it is reloaded (Tasks 29 and 8;
  `JU.2`), and, since the fix wave's Task 50, every chat that it opens with no
  hold, from the Fleet, a session's detail or an item; the store's version
  rose to 12, one way, and stays 12 through the fix wave.
- **Two windows that verify a long audit at once** ask hera for 13.3 pages a
  second against the device's 10, and are refused now and then, each refusal
  waited out as hera says (Task 28; `JU.1`).
- **As earlier tasks built them, and stated by the pass's cases**: R opens no
  Reply while the list's filter panel stands open, only Escape passing there;
  and beside a pane, from 700, J and K move the list's own row and not the
  pass (Task 31's cases 13 and 12).
- **A Home Assistant card whose tap hera refused while answers were paused**
  is later withdrawn as `Question gone`, and not as `Answered in the pane`,
  where the question is then answered in the pane (seen by Task 38; nothing is
  asserted of it).
- **By his hands alone**: no real scroll bar was dragged in any browser
  (`JD.12`); what a desktop Chrome and a phone's browser keep of a Reply's
  half-typed words for tab restore (`JD.11`); the two-window switch of a
  pane (`JD.9`); Voice Control itself (`JD.15`) and the installed app's badge
  on its icon (`JD.16`), two rows that no id named until the fix wave's Task
  58. And one row is struck since its Task 59, `JS2.4`: `nginx` is no command
  he runs on hera.

What the fix wave did, beside the lines it added to the bullets above:

- **A Positron chat under a pane or a detail keeps its half-typed words when
  the page is hidden** (J66, 2026-11-25, "Keep them"; Task 52), as a Positron
  chat on screen does (J40): never stored, and gone at a reload and after ten
  idle minutes, after either of which the chat opens with an empty composer.
  As Task 20 built it such a chat counted as closed at every purge, and its
  model went with its half-typed words. Now the purge at a hide, and at a
  page put away or frozen, leaves such a chat its model with his words in it
  and takes what hera served of the chat, as it does of a chat on screen, and
  the chat's screen reads the chat anew when the side screen goes (`purge` of
  `src/core/app/session.ts`); no page of the chat's messages is read while
  the side screen stands. Ten minutes spent hidden are no idle purge, for a
  covered chat as for one on screen: a hidden page purges once, at its hide,
  and its idle time begins anew at its return. Held by
  `aPaneOverAPositronChatKeepsItsHalfTypedWords` of
  `e2e/chat-positron.spec.ts`, in its last lines, and by
  `aCoveredPositronChatKeepsItsWordsThroughAHideAndLosesThemAtTheIdlePurge`
  of `test/core/chat/sessionChat.test.ts`, which until that task was
  `aCoveredPositronChatStillLosesItsWordsAtAPurge`. With it, the words that
  the page keeps in memory for a Positron chat's next composer, those of a
  message undone after its screen closed (J47), count as what a reload would
  lose: a tab that holds them does not reload by itself for an update, and
  `Reload` asks `Reload and lose the Positron draft?` for them (Task 20's
  finding; above, "A Positron chat's draft is held off its screen"). And two
  losses without a sign are closed. The Undo of a message that the outbox
  sent for a chat which turned Positron inside the hold kept its words
  nowhere where the chat was not open: the flow keeps them in memory for the
  chat's next composer, until a purge (the whole-branch review's C22;
  `anUndoneMessageWhoseChatTurnedPositronInItsHoldIsKeptInMemoryForItsNextComposer`
  of `test/core/item/flowMessages.test.ts`). And an Undo pressed on the
  stream's strip after he left a personal chat told no other window, whose
  open composer of that chat could then write over the stored draft: it is
  told on the channel (C23; above, "The two tab rules").
- **The alarm for a write this browser did not make reads `An action was
  recorded in your {name}'s name that it did not take.`** (J67; Task 51), in
  the place of `An answer was recorded in your {name}'s name that it did not
  send`, which said `An answer` of an approval, a mark, an undo and a push
  setting too: `strangerAnswer` of `src/core/lines.ts`, C11.7 and C2.4 have
  it so. The alarm's id, its kind and what raises it are as they were, and an
  alarm that a browser raised before it loaded this bundle keeps the line it
  was stored with. hera's own notice `answer-unsigned` (C11.8) and the native
  app's `Lines.swift` keep the earlier words.
- **What a copied key can do unseen is narrower** (Task 50; the whole-branch
  review's G1; J54). An answer's or a message's id that hera refused is held
  to what was refused: under it hera takes the same answer or the same text
  again, as the page sends it by itself once a pause or a rate's wait is
  over, and anything else is refused and recorded, with nothing typed. A chat
  opened with no hold names an id of its own, so that one opened with a copy
  of this browser's key raises the alarm above. And a browser's key approves
  no build: hera refuses it whatever it sends, and the page never asked.
  Nothing of this shows in ordinary use. Two limits stay, presence and a
  request that hera refused, sent once more under its id (above, "What W7
  leaves").
- **`More options` and its sheet wait from the sheet's opening** (Task 55;
  the whole-branch review's U1). The sheet that lists every option, on a
  question pinned over a chat, on a detail's panel and on the item's own
  screen, takes no option for 300 ms after it opened, and `More options`
  itself is drawn waiting with the options: the second tap of a double tap
  on `More options` answers nothing
  (`aDoubleTapOnMoreOptionsAnswersNothing` of `e2e/chat.spec.ts`).
- **A link in a folded line of a chat is its label's words** (Task 55; P3):
  no anchor and no host there, the line being cut where its column ends;
  `Show more` draws the message whole, each link as its anchor with its host
  after it. One more press to follow a link from a folded message.
- **Health's line keeps the room of two lines on a phone, and Health says
  what a sync could not read** (Task 55; Task 17's finding, and the count
  that no screen drew): a segment that comes or goes on Health's own copy of
  the first line moves no Acknowledge, up to two lines, and under the line
  stands `1 item could not be read`, or `<n> items could not be read`, while
  there are any. The two limits are above ("What W7 leaves").
- **A finger's tap on a chip that is drawn waiting ends no writing** (Task
  55; Task 34's finding): the composer keeps him writing and the pinned panel
  stays collapsed, where in both of Playwright's phone engines the tap ended
  his writing and opened the panel under the finger. The cause was the
  page's. Whether an iPhone does as those engines do is his row `JD.10`.
- **Health's entry of the navigation, pressed under the router review,
  returns to Health** (Task 54; the whole-branch review's C13), by a new
  entry, so that one Back returns to the review; before, the press did
  nothing there.
- **A Chat opened on an item from its row in the Inbox counts as a
  correction of his answer to it** (Task 54; Task 25's finding, ruled for the
  native app's rule), as one opened from the item's screen and from a row of
  the History always did: where it follows a full-swipe answer to that item
  within its 10 minutes it is counted in `Full swipe turned off: <n> of <m>
  corrected`, and under `Automatic` it can turn the full swipe off.
- **A condition typed on a steward's question and never sent goes when its
  item leaves the stream** (Task 53; Task 30's finding), and so the cache,
  where it stayed in the browser's store until the pairing's end (above,
  "What the stores keep of a reply begun, and of an item that turned
  Positron").
- **A pairing that completes shows the inbox** (Task 60). Found on
  2026-11-27 by the coordinator's own look at a demonstration gateway, and by
  no test, since the harness's pairing presses Health at once after the
  terminal's yes: the page stayed at `/pair` with its list column empty,
  though the navigation counted the Inbox's items and the first line read
  Live, until he pressed `Inbox`. Now, at the moment the pairing flow says
  `paired` on the route `/pair`, the stream is put in that entry's place and
  the page stands at `/stream` (`replaceWhenPaired` of
  `src/core/app/routes.ts`, which the root asks at that step and at no
  other: `src/ui/App.tsx`). The entry is replaced and none is written, with
  a state that holds nothing: the history is as long as it was on the
  pairing screen, Back does not return to a link that is spent, and no entry
  holds the code, whose fragment left the URL at the page's start. The rule
  is the route's alone, whichever pairing completed there: a browser's
  first, one that replaces a pairing (`Replace`), and one that a rewound
  audit's alarm asked for (J51) where its link is opened in the browser. A
  pairing that completes on another route leaves the page there, since that
  route draws its own screen: a link pasted into the unpaired screen's
  field, and one pasted into the field that `Pair this browser` opens over
  Health, after which Health stands again as the new device. No word is
  drawn for any of it. Held by three tests of
  `test/core/app/routes.test.ts`
  (`aPairingThatCompletesOnThePairRoutePutsTheStreamInItsEntry`,
  `theStreamsEntryHoldsNothingOfThePairingsEntry`,
  `aPairingThatCompletesOnAnyOtherRouteWritesNothing`), by the root's pin
  `theRootAsksCoreAtTheStepPairedAndStandsWhereItSays` of
  `test/ui/nav.test.ts`, and in a browser by the row below. The limit that
  stays is above ("What W7 leaves").

  | Test of `e2e/pair.spec.ts` | What it holds | Projects |
  |---|---|---|
  | `aPairingThatCompletesShowsTheStreamInThePairingsEntry` | on a device of the test's own, which pairs by its link over the entry of the unpaired page at `/` and presses nothing after the terminal's yes: the address is `/stream` with no fragment, `data-route` reads `stream`, the first line is live, the heading reads `Inbox <n>`, a row of the stream is visible, no control of the pairing screen is drawn, and `history.length` is what it was while the page showed the code. Back loads the entry before the link's, the paired page at `/` with no pairing screen; Forward shows the entry that was the pairing's, which is the stream's. Then a second link in the same profile, `Replace`, and nothing pressed after the terminal's yes: the stream again, in a history one entry longer than the first, the second link's own; and only then Health is pressed, which reads the second device. Seen to fail in `chromium-desktop` before the root asked the rule, the address reading `/pair` 30 s after the terminal's yes | all four |
- **Not in the runbook**, each being a single drawing or a rare race between
  two windows that he could meet only by looking for it. The page's title
  shows no count for the one drawing in which a Positron item opens over a
  personal one, the pass moves to one, or a personal item opens over a
  Positron one (Task 54; the whole-branch review's C11; P9). Every order of
  records that ends on a tie-break by an id takes the one comparison of two
  names (`byCodeUnit`; Task 53, from Task 15). The messages that a chat's
  model awaits hera's page for are judged together when it lands, so that two
  whose words stand at the composer's head are each kept and neither comes
  back twice; and words that another window's Undo tells a composer of while
  its first read of the stored draft is under way are joined once with what
  that draft holds (Task 53, from Task 21).

## Spikes

| Spike | Must show | Result | Date |
|---|---|---|---|
| S1 | In Playwright's WebKit and Chromium on `http://127.0.0.1:<port>`: a non-extractable P-256 key is made, stored in IndexedDB, survives a reload and a relaunch of a persistent context, and signs vector S1's base so that `verify_raw` accepts it; Web Locks and `BroadcastChannel` work between two pages. Also: nixpkgs' browsers run on hera | All of it held, in WebKit 27.2 and in Chromium 156.0.8078.4, the versions that Playwright 1.64.1 reports, each headless on `http://127.0.0.1:<port>` of the run's own gateway. In each engine: loopback is a secure context; a P-256 key made with `extractable` false is stored in IndexedDB and read back, still not extractable, after a reload and after a relaunch of the persistent context; hera's `verify_raw` accepts its signature over S1's base after the reload and after the relaunch, and refuses that signature over the base with `PUT` for `POST`; a Web Lock that one page holds is refused to a second page that asks with `ifAvailable`, and given to it once the first lets go; a `BroadcastChannel` message posted in the second page reaches the first within 1 s. The browsers were nixpkgs' (`playwright-driver.browsers` 1.64.1), and they ran on hera. The run is `INBOX_E2E_NO_FLEET=1 npm run e2e -- e2e/spikes/s1-key.spec.ts`, which needs no fleet and whose json report (`--reporter=json`) names each engine and its version | 2026-11-17 |
| S2 | The stream read by a signed `fetch`: frames arrive one by one within a second; an abort ends it; a body idle for 45 s is seen. Then the same through hera's nginx, on the production name: the design says the staging name, which John's decision J55 took out | On loopback all of it held in both engines, but for one delay, which is hera's and no engine's (below). WebKit 27.2 and Chromium 156.0.8078.4, the versions that Playwright 1.64.1 reports, each headless on `http://127.0.0.1:<port>` of the run's own gateway. In each engine a script of the page's own signed `GET /v1/stream?after=<cursor>` with the key of the database `inbox`, and read the body chunk by chunk. **A frame of the serving gateway's own event**: the `roster` frame of a second browser's `POST /v1/pair` was a chunk of its own, read in the millisecond in which the test saw the response to the POST, in each engine, so within the second. **A frame of the terminal's event**: the `roster` frame of the terminal's confirmation was a separate chunk, 14,310 ms after the terminal printed `paired` in WebKit and 14,306 ms in Chromium, so not within the second. `agent-inbox pair` confirms in a process of its own, whose write wakes no stream, and a stream sends such an event at its next wake, the keepalive's 15 s after its last round at most (`gateway/agent_inbox/api/reads.py`); the test gives that frame 16 s, and the 1 s stands for the POST's. Whether an event written at the terminal should reach the streams sooner is the coordinator's and John's to decide. **The keepalive**: two comments in a row, each a chunk of its own, 15,003 ms apart in each engine. **An abort**: the read in hand rejected with `AbortError` 2 ms after the abort in WebKit and in the abort's own millisecond in Chromium, one more read rejected in the same way, and no chunk followed. **The client's 45 s**, against a gateway stopped where it stood (`SIGSTOP`): the freshness line still read Live 25 s after the stop, left Live 45.4 s after the stop in each engine and read Offline, and read Live again within 45 s of the gateway going on (`SIGCONT`). The run is `INBOX_E2E_NO_FLEET=1 npm run e2e -- e2e/spikes/s2-stream.spec.ts`, which needs no fleet and whose json report (`--reporter=json`) names each engine and each measurement. Through hera's nginx, on the production name: the rows `JS2.1` to `JS2.3` of "John's rows", not yet run (`JS2.4`, the proxy's reload, is struck there) | 2026-11-17 |
| S3 | The design's S3, on John's iPhone, under his own CA: a service worker registers on the page in Safari and in a Home Screen app; a push subscription is granted in the Home Screen app; a pushed card shows and its tap opens the app; a replacement under the same tag replaces | John's row `JS3` of "John's rows", on the production name by his decision J55; not yet run | |
| S4 | The policy of 6.1 with the pinned Preact's production bundle: the page mounts in both engines with no violation; an `innerHTML` assignment throws in Chromium; the worker registers through the `inbox` policy | All of it held, in WebKit 27.2 and in Chromium 156.0.8078.4, the versions that Playwright 1.64.1 reports, each headless on `http://127.0.0.1:<port>` of the run's own gateway, under the gateway's own header, over the built bundle (Preact 10.29.1, the build of production) on the worker's paired page. Neither engine refused the `trusted-types` directive. **The page mounts with no violation**, in each engine: at `/stream`, moved to `/settings` by its entry and reloaded, the freshness line read Live, with no `securitypolicyviolation` event, no line of the console that names the policy, no request to another origin and no error. **Trusted Types exist and enforce in both** (`"trustedTypes" in globalThis` is true in WebKit as in Chromium): markup assigned as a string to `innerHTML` of an element that was made and never attached threw `TypeError` in each, with the one report `require-trusted-types-for` of `trusted-types-sink`. **`eval` and an injected script did not run**, in each engine: `eval` of a string, in a task of the page's own, threw `EvalError`; a `script` element's `text` given as a string threw `TypeError`, and the element, appended to the head, set no mark; a `script` element given its code as a text node, which is no sink, was appended and set no mark. Each of the three was reported as a refused sink, so where Trusted Types are enforced they refuse code from a string before `script-src 'self'` is asked. (An `eval` written in the function that `page.evaluate` runs does evaluate, in both engines: that is the inspector's own evaluation, which the policy does not bind, so the test calls `eval` from a timer of the page's.) **The worker registered through the policy**, in each engine: `navigator.serviceWorker.ready` resolved, in a test that took about a second in all, with `active.scriptURL` the origin and `/sw.js` and `scope` the origin and `/`, and `caches.keys()` was `inbox-<bundle id>` alone; `trustedTypes.createPolicy("other", {})` threw `TypeError` (the header allows the one name), `trustedTypes.createPolicy("inbox", {})` threw `TypeError` (the page made it first), and `navigator.serviceWorker.register("/sw.js")`, by a plain string, was refused with `TypeError`: the sink is guarded, so the registration that worked was the policy's. The run is `INBOX_E2E_NO_FLEET=1 npm run e2e -- e2e/spikes/s4-policy.spec.ts`, which needs no fleet and whose json report (`--reporter=json`) names each engine and what each test saw. `e2e/policy.spec.ts` holds the shell to the same policy in all four projects: the refusal of `innerHTML`, no request to another origin (P5), every route under the header with no violation (P2), nothing kept but the database `inbox` and the worker's one cache, which was empty when this spike ran and holds the build's files and the index since W5 built the worker (7.3, 9.2), and the URL, the title and `history.state` (P9) | 2026-11-17 |
| S5 | The design's S5, on John's iPhone: a Home Assistant notification whose `url` is a page of the app opens in Safari proper, where a paired key lives; the same for an Open button's `uri`; on the Watch, what Open does | John's row `JS5` of "John's rows", on the production name by his decision J55; not yet run | |
| The CSS spike (this file's own, which this table called S5 until the parity pass; it is not the design's S5) | In Playwright's WebKit and Chromium, on a page the test wrote, with no gateway (`sh scripts/engines.sh`): `light-dark()` follows `color-scheme` under the system's scheme and under `data-theme` on the root; a translucent colour and a `color-mix()` compute; a modal dialog's backdrop inherits a token of the root; `dvh`, `env(safe-area-inset-bottom)` and `overscroll-behavior: contain` are taken | WebKit 27.2: all seven held. Chromium 156.0.8078.4: all seven held. Both are nixpkgs' browsers under `@playwright/test` 1.64.1, headless. The form taken is A: `tokens.css` writes each colour once, as `light-dark(<light>, <dark>)`, and `data-theme` changes `color-scheme` alone. A mixed colour is serialized as `color(srgb r g b)`, its channels from 0 to 1, and never as `rgb()`: `color-mix(in srgb, rgb(255 102 115) 12%, rgb(10 11 14))` computed to `color(srgb 0.15451 0.085961 0.102431)` in WebKit and to `color(srgb 0.15451 0.0859608 0.102431)` in Chromium. A translucent token computed to `rgba(246, 181, 69, 0.22)`. A custom property keeps its text, `light-dark(` included, and a `background-color` made of it computes to a plain `rgb()`: the page's colour is read from a background, never from the property. The backdrop read the root's `--scrim` as `rgba(0, 0, 0, 0.45)`, so the scrim's token stays on the root | 2026-11-16 |

### S2 on staging

The nginx between a browser and the gateway, hera's own, with no proxy
before it since John's decision of 2026-11-18, is no test's target, so the
second half of S2 is John's, and its four rows stand since the parity pass
under "John's rows" (below) as `JS2.1` to `JS2.4`, written there for the
production name by his decision J55. The fourth, the proxy's reload, is
struck since the pass's fix wave, with its reason there.

### S5 on John's devices

The engines of the CSS spike, which the table above called S5 until the
parity pass, are Playwright's own builds, and its row on the device itself
stands under "John's rows" (below) as `JCSS.1`, where `JS5` is the design's
own S5, the link of a Home Assistant notification.

## John's rows

Every row of this section is John's own act, made with his own hands on his
own devices. By his decision of 2026-11-23 (J55) the rows are run on
production alone, `https://inbox.hera.lan`, as part of first real use: the
staging name `inbox-dev.hera.lan` is not stood up, no certificate, DNS
record or vhost is asked of him for it, and no request for one is drafted or
sent. On production a browser is paired at hera's terminal with the factor
(`agent-inbox pair --name <name>`; the first-use runbook,
`docs/first-use-runbook.md`, steps I1, I2 and L2) and the sessions are real,
so a row that an earlier phase wrote for a session of the fixture fleet is
written here for a real session, and a row, or the part of one, that only
the staging name or the fixture fleet could show is struck with its reason.
No test and no session runs a row, opens the production name or pairs with
it.

How the tables read. `Id` is what `test/PARITY.md` names a row by, and no id
is used again. `Result` and `Date` are John's to fill, with what he saw and
the day: a cell is empty until he has run the row, and no session writes
one. A struck row keeps its words and reads `Struck` in `Result`, with the
reason; where a part of a row is struck, the paragraph under its table
quotes the words that went and gives the reason. Where a row waits on what
first use cannot be made to show at will, a tab left for a week, a deploy, a
long chat, its `Do` says so, and the row is run when that is met. Where a
row's taps act on a real session, its `Do` says what each sends. What he
finds wrong he tells the coordinator. The parts stand in the order in which
the parity pass's plan lists them, which is not the order of the acts:
`JU.1`, where it applies, comes before a pairing, and the runbook gives the
order of first use.

### Before any staging row (`JA.1` to `JA.4`)

The four acts that the staging name would have asked of John before any row
could be run there. All four are struck: J55 asks none of them. What the
production name asks in their place is no row of this section but the
runbook's own steps, which come before every row below: the certificate for
`inbox.hera.lan` placed beside hera's key (B1), its DNS record (B2), his
word for the vhost and its switch (C2), and the phone's and the iPad's
addresses given to the nix-config session for the vhost's sources (C1),
without which hera's nginx answers those devices 403.

| Id | Do | Must show | Result | Date |
|---|---|---|---|---|
| JA.1 | Place the certificate for `inbox-dev.hera.lan`, and its key, beside hera's key | hera's nginx reads both files | Struck (J55): no staging name is stood up, so no certificate is asked for one | |
| JA.2 | Add the DNS record `inbox-dev.hera.lan`, pointing at hera | The name resolves on his devices | Struck (J55): no staging name is stood up, so no record is asked for one | |
| JA.3 | Give his word for the staging vhost, a second vhost of hera's nginx to the development gateway's loopback port, and for its switch | The name answers: 502 until the development gateway runs | Struck (J55): no staging vhost is asked for, and the request for one is neither drafted nor sent | |
| JA.4 | Have the phone's and the iPad's addresses put among the staging vhost's sources | Each device is admitted, and not answered 403 | Struck (J55): there is no staging vhost to admit them; for the production vhost the same act is the runbook's C1 | |

### Act 8, which gates the parity pass (`J8.1` to `J8.9`)

The design's section 15, act 8, read for hera. The design names
`inbox.vulcan.lan` and says "all on staging", and both are superseded: the
first by John's decision of 2026-11-18, the second by J55. The design proves
W7 by these rows having results (section 13, the W7 row); they are run on
production, at first real use. "The line" is the freshness line.

| Id | Do | Must show | Result | Date |
|---|---|---|---|---|
| J8.1 | On the iPhone, on Wi-Fi, open `https://inbox.hera.lan` in Safari, paired (`JW2.1`), and answer a real session's question by a tap | The name resolves, the page loads, the line reads Live, and the answer is recorded: the strip reads Recorded, and the session's pane has taken the answer | | |
| J8.2 | The same with the phone's Wi-Fi off and the tunnel up | The same four: the name resolves on the tunnel, the page loads, the line reads Live, and an answer is recorded. Whose a failure is, the runbook's J6 says | | |
| J8.3 | Open the Home Screen app, paired by a pasted link (`JW5.1`, `JW5.2`), in airplane mode | The app opens with no network: the shell is drawn, the line reads Offline, and the stream shows the items of the last sync | | |
| J8.4 | In the Home Screen app, open Settings | Under this device it reads `Storage: persistent`. Where it reads `Storage: the browser may clear it, and this browser would then be paired again`, that is what is written down | | |
| J8.5 | With a Positron item on screen, in Safari and then in the Home Screen app, open the app switcher | The switcher's card shows the cover, and no word of the item. What the card shows is written down either way: whether the system takes its picture after the cover is drawn is the browser's (the design's section 8) | | |
| J8.6 | Web push on the Mac: a card, its tap and its replacement, which are `JW6.1` to `JW6.3` | A card that the system draws; its tap brings the app's window to the front at the item; and after the replacement one card stands under its tag | | |
| J8.7 | The same in the phone's Home Screen app, only if spike S3 passed (`JS3`), which is `JW6.4` | As `J8.6`, the card on the lock screen and its tap opening the app at the item | | |
| J8.8 | Leave a paired tab unused for a week, and open it again; noted when it is known | Whether the tab is still paired, or reads `This browser is not paired.`, is written down | | |
| J8.9 | On the Mac, from a paired browser, install the app (Add to Dock, or the browser's Install) and open the installed window | Whether the window holds its browser's pairing and opens on the stream, or opens on `This browser is not paired.` and is then paired by a pasted link under a name of its own, is written down | | |

### The spikes that are his (`JS3`, `JS5`, `JS2.1` to `JS2.4`, `JCSS.1`)

Two of the design's spikes are John's and have no result: its S3 and its S5
(section 13, "The spikes"), each written there for a staging page and run on
the production name by J55. The design's S2 has its loopback half in the
Spikes table above and its other half here, through hera's nginx. `JCSS.1`
is the device row of this file's own CSS spike, which the Spikes table
called S5 until the parity pass. For the `JS2` rows the page is open and in
front, in a paired browser, and "the line" is the freshness line, named by
its words: Live with its count of seconds, or Offline. `JS2.4` is struck,
for the reason under the table.

| Id | Do | Must show | Result | Date |
|---|---|---|---|---|
| JS3 | The design's S3. On the iPhone, under his own CA, at `https://inbox.hera.lan`: open the page in Safari, and the app from the Home Screen (`JW5.1`, `JW5.2`), each with a network and then in airplane mode; in the Home Screen app turn `Web push on this device` on and allow the prompt (the runbook's L7, after its L3 to L5); lock the phone and wait for a real session's question; tap its card; then leave a second question's card standing and answer that question elsewhere | A service worker registers in Safari and in the Home Screen app: each draws its shell with no network. A push subscription is granted in the Home Screen app: the box stays ticked, over the push service's host and `ok`. A pushed card shows, and its tap opens the app at the item. A replacement under the same tag takes the card's place. If no worker registers, the phone has no offline shell and the tab still works; if no push comes, web push is the Mac's alone (the design's D8), and `J8.7` and `JW6.4` are not run | | |
| JS5 | The design's S5. On the iPhone, tap a Home Assistant notification whose link is a page of `https://inbox.hera.lan`: the package's own card at the first real question (the runbook's J1 and J2), or, before the package is pasted, one notification sent by hand from Home Assistant's own service call with such a page as its `url`. Tap a card's Open button as well. On the Watch, press Open | The link, and the Open button's, open in Safari proper, where the paired key lives: the page is the item's or the stream's, and not `This browser is not paired.` in a view of the companion app. Where it opens in such a view, the companion app is set to open links in Safari (the runbook's H4). What Open does on the Watch is written down | | |
| JS2.1 | Watch the line for two minutes | It reads Live with its count of seconds, and the count never passes 16: a keepalive every 15 s arrives unbuffered | | |
| JS2.2 | The same two minutes | It never reads Offline: no hop cuts the stream | | |
| JS2.3 | Pair a second browser at the terminal (`agent-inbox pair`; the runbook's I2 is such a pairing), and watch the first's line as the second's `Pair this browser` is pressed | No difference of a second between the two: the first's count goes back to 0 in the second of the press, since a frame is not held back | | |
| JS2.4 | Run `nginx -s reload` on hera | The line reads Offline, and then Live again, within a minute | Struck (the parity pass's fix wave): `nginx` is not a command John runs on hera, and a change of hera's nginx is the nix-config session's act, on his word (the runbook's C2) | |
| JCSS.1 | The CSS spike, on the device itself. In iOS Safari 17.5 or later, look at the page with the system light and with it dark, and with the theme set to Light and to Dark against the system | The page is drawn in the system's scheme, light and dark, and in the chosen one when the theme is set to Light or to Dark against the system | | |

`JS2.3` is timed by the press in the second browser and not by the `y` at
the terminal. The press is the second browser's `POST /v1/pair`, whose frame
the gateway sends at once. The frame of the terminal's `y` comes at the
stream's next wake, 15 s later at most, on loopback as through the proxy
(S2's row of the Spikes table), so a count that does not go back to 0 at the
`y` shows nothing about the proxy. What J55 changed in these rows: the
`JS2` rows were to be run in a browser paired with staging, once
`inbox-dev.hera.lan` was up, and S3 and S5 on a staging page; each is run on
the production name, and none of them needs the fixture fleet.

`JS2.4` is struck since the parity pass's fix wave (its Task 59; the
whole-branch review's D1), and keeps its words. It cannot be run as it was
written. `nginx` is not on hera's `PATH`: hera's nginx is started by its
launcher from the store, as root, one for each listen address and each with
a configuration of its own, so the command as written is not found, and
the form that would work needs root, the store's binary and the right
instance's configuration. That nginx also serves hera's oMLX gateway on the
same port (the runbook's B1), so a reload of it by hand is a reload of the
proxy that his other sessions' model traffic goes through. And a change of
hera's nginx is not his to make at a terminal: it is the nix-config
session's act, made on his word, as the vhost's own switch is (the runbook's
C2). What the row was for, that a page finds hera again once its proxy was
restarted under it, shows without an act of its own at any later switch of
hera that restarts its nginx or the gateway (the runbook's "After each later
update"): an open page reads Offline for some seconds and then Live again.
Where nginx reloads gracefully, an open stream can stay on the worker that
served it and the line may never read Offline; that is no fault.

### Rows of the earlier phases (`JL`, `JW2` to `JW6`)

The look's plan and each phase from W2 wrote rows for John's own devices
into this file, the phases' for the staging name, and none had a result.
They are moved here in their own words. What J55 changes in them is said
under each table: a session of the fixture fleet becomes a real session, the
build session's pairing, which took no factor, becomes the terminal's with
the factor, and what only the fixture fleet could stage is struck.

**The look** (`JL.1` to `JL.6`; above, "The look on John's devices"). What
no headless engine shows: the true keyboard, the home indicator, the rubber
band, the zoom on focus, the first frame of a load, and the browser's own
bar. Read on the device itself, in Safari and in the app on the Home Screen.

| Id | Do | Must show | Result | Date |
|---|---|---|---|---|
| JL.1 | On the iPhone, tap a field; then close the keyboard | The keyboard comes up, the field stays above it and the bottom bar is gone; after the keyboard closes the page is whole again, with the bar at the foot and nothing left short | | |
| JL.2 | On the iPhone, look at the foot of a root, and of an open sheet | The bottom bar and the sheet's foot clear the home indicator, and nothing is drawn twice the inset's height above the bar | | |
| JL.3 | Pull down, and push up, on each screen | The pane moves, and never the page: the bars stay where they are | | |
| JL.4 | Tap each field | The page does not zoom | | |
| JL.5 | With the system light, choose Dark in Settings; then reload | No light frame of the app is shown. What is seen of the bare first frame, before the app is drawn, is written down in Result | | |
| JL.6 | Look at the browser's bar, and at the installed app's, with the system light, with it dark, and with Light and with Dark chosen against it | The bar takes the page's colour in the system's scheme and in the chosen one | | |

`JL.5` has a limit that is the design's own: nothing synchronous may hold
the choice, so the first frame of a load, before the script has read the
store, is drawn in the system's scheme. The app itself is never mounted
under the wrong theme (`aStoredThemeIsOnTheRootBeforeAnythingIsDrawn`); the
row is there to write down what that first frame looks like on the device.
`JL.1` and `JL.2` are read whole on a paired screen, where the Reply sheet
is a field and a sheet, and `JL.4` on each field of the item's sheets; the
installed app of `JL.6` is the Home Screen app of `JW5.1`. None of the six
named staging or the fixture fleet, and J55 changes no word of them.

**W2: the stream and answering** (`JW2.1` to `JW2.5`; the design's section
13, W2's row), on his own phone, in Safari.

| Id | Do | Must show | Result | Date |
|---|---|---|---|---|
| JW2.1 | At hera's terminal, run `agent-inbox pair --name phone` and approve the factor; open the link it prints with the phone's camera, in Safari; tap `Pair this browser`; and when the terminal's six digits are the page's, answer `y` and approve the factor again (the runbook's I1) | The terminal asks about the same six digits, and once it has answered yes the page runs paired: Settings shows this device | | |
| JW2.2 | Open the Inbox | The stream shows, his real sessions' open questions in it, and the freshness line reads Live with its count of seconds | | |
| JW2.3 | Open a real session's question that offers its options, and answer it by a tap | The strip reads Answered, with the option's key, the session's name and Undo, and then Recorded; the session's pane has taken the answer | | |
| JW2.4 | At the next such question, answer by a tap, and tap Undo inside the hold | The question is back on screen with its options, and its pane is untouched: the menu still stands there | | |
| JW2.5 | When a routine question stands in the stream, swipe its row to the right, to its end, and read the label before lifting the finger | Before the finger lifts, the row's edge names the answer the swipe would give: its key, its words, and the star where hera recommends it | | |

What J55 changed. `JW2.1` was "Open the link that the build session prints,
tap `Pair this browser`, and read the page's six digits back to the
session": struck, since `agent-inbox --env dev pair`, which takes no factor,
is the development gateway's alone; the terminal's pairing stands in its
place. `JW2.2` showed "the fixture stream", with `dev-menu`,
`dev-permission`, `dev-steward` and `dev-prose` among its sessions: struck,
since no fixture fleet stands behind production. `JW2.3` named `dev-menu`'s
question and `dev-menu` on the strip. `JW2.4` began "Have the session ask it
again (`dev-fleet menu dev-menu`)": struck, a command of the fixture
fleet's; the Undo is made on the next real question. In `JW2.5` the lifted
finger answers a real question, so he swipes a row whose named answer he
means to give; the hold's Undo stands after it.

**W3: the chat** (`JW3.1` to `JW3.7`; W3's row), on his own phone, in
Safari, paired as `JW2.1` has it, on an approved router copy that carries
the handover (Health reads `R1 R2 R6 R8 Handover`). A fault of the
keyboard's room is mended in `src/ui/viewport.ts` and `src/styles/chat.css`
alone.

| Id | Do | Must show | Result | Date |
|---|---|---|---|---|
| JW3.1 | Open a real session's chat from its row in the Inbox | The chat opens at its first unread message, or at its end where nothing is unread | | |
| JW3.2 | Tap the composer | The keyboard comes up, the composer stays above it, and the list keeps its end in sight | | |
| JW3.3 | Type a message on the keyboard and tap Send | The strip reads `Message to` and the session's name, with Undo, and then hera's lines stand under the message in the list | | |
| JW3.4 | Dictate a message by the keyboard's own microphone and tap Send | The dictated words are the composer's text, and they go as the typed message did | | |
| JW3.5 | Once a message has gone (`JW3.3`), scroll the list back by touch before the session has replied, and wait for its reply | The list stays where it is read: the new message joins below, out of sight, and nothing moves under the finger | | |
| JW3.6 | On a held message, scroll the list by touch so that its Send again stands in view, and tap Send again | The one tap sends the message again: the strip reads `Message to` and the session's name, with Undo, and nothing else on the screen was pressed | | |
| JW3.7 | With a question pinned over a chat and the composer focused, scroll the list with a finger | The pinned panels stay collapsed, and nothing opens under the finger | | |

For `JW3.6` a held message is one sent in the chat of a real session while
its menu is open, which reads `Not sent: a menu or a draft is open in the
session` with Send again; the menu is then answered on the panel pinned over
the composer. `JW3.7` is new with the parity pass, and is the step that the
residual round of W3 owed this row (its E2 and E3): on a phone a touch on
the list leaves the field focused and the keyboard up, and must open no
collapsed panel out under the finger, which no browser of a test can show.

What J55 changed. `JW3.1` named `dev-prose`'s chat, and the strips of
`JW3.3` and `JW3.6` named `dev-prose` and `dev-menu`. `JW3.5` read "have the
build session make the session say more", by `dev-fleet later`: struck, a
command of the fixture fleet's; on production the session's own reply to the
message of `JW3.3` is what joins below. `JW3.6`'s held message was staged by
`dev-fleet menu dev-menu`: struck for the same reason, and the row waits for
a real session whose menu stands open.

**W4: the Fleet, the pane and the inspector** (`JW4.1` to `JW4.5`; W4's
row), the first three on his phone and the last two in the Mac's browser,
each browser paired as `JW2.1` has it.

| Id | Do | Must show | Result | Date |
|---|---|---|---|---|
| JW4.1 | On the phone, open the Fleet from the navigation | The freshness line reads Live, the sections stand under it, Needs you first, and a session's row shows its last line, what it said or what it does | | |
| JW4.2 | Open a real session's detail from its row, and its pane by Pane; pan the pane sideways with a finger; tap Copy | The pane's text is at its foot, it pans sideways inside its box while the page stays still, and Copy puts `agent-deck session attach` and the session's id on the clipboard and the button reads Copied for about 2 seconds | | |
| JW4.3 | Lock the phone, and unlock it | The cover showed over the page as it came back, and the Fleet reads again: its rows return, their last lines a moment after them | | |
| JW4.4 | In the Mac's browser, in a window at least 1,376 CSS pixels wide, open the Fleet, press the Status head of the table, then open the Inbox and press I | The three columns, the sidebar's four entries under Fleet, the sessions under the hosts as one run sorted by status, the most urgent word first and Stopped last, and on the Inbox the inspector as a fourth pane. The inspector needs a window at least 1,376 CSS pixels wide: in a narrower window of three panes it has no button, and I is the browser's | | |
| JW4.5 | Open a real session's pane in the Mac's browser, and the same pane in a second window; press `Show it here` in the second | The second window reads `The pane is open in another window.` and shows no text until `Show it here`, after which it shows the pane and the first window reads the line | | |

What J55 changed. `JW4.2` and `JW4.5` named `dev-menu`'s detail and pane;
nothing of the five is struck. `JW4.4` read "at full width": the width that
the inspector needs is now said in the row (above, "The inspector").

**W5: the installed app, with no network, and an update** (`JW5.1` to
`JW5.4`; W5's row), on his own phone.

| Id | Do | Must show | Result | Date |
|---|---|---|---|---|
| JW5.1 | On the phone, in Safari, open `https://inbox.hera.lan` and add it to the Home Screen (the runbook's L1) | The app's icon on the Home Screen, the look's mark, under the name `Inbox` | | |
| JW5.2 | Open the Home Screen app. At hera's terminal, run `agent-inbox pair --name "phone app"`, or another name that is not `phone`, and approve the factor; paste the link it prints into the unpaired screen's field; and when the terminal's six digits are the app's, answer `y` and approve the factor again (the runbook's L2) | The app opens unpaired, `This browser is not paired.`; after the terminal has answered yes the freshness line reads Live and the stream is drawn | | |
| JW5.3 | Turn airplane mode on, close the app and open it again | The app opens with no network: the shell is drawn, the freshness line reads Offline, and the stream shows the items of the last sync | | |
| JW5.4 | Turn airplane mode off and open Health from the freshness line. Then, at a later deploy of a new bundle (the runbook's "After each later update"), with Health in front through the switch of hera, tap Reload | The line reads Live again. After the switch, through which it reads Offline for some seconds, it gains `Update ready` and Reload stands in Health; after Reload the line reads Live without it, and the build at Health's foot is the new one | | |

What J55 changed. `JW5.1` read "open staging". `JW5.2` read "Have the build
session run `agent-inbox --env dev pair`" and "read the page's code back to
it": struck, the development gateway's pairing; the terminal's stands in its
place, under a name of the app's own. `JW5.4` read "have the build session
rebuild the bundle": struck, an act of the development gateway's; production
serves a new bundle only at a deploy, so the row's second half waits for the
first deploy after the one that brings this build (`JU.2` says what that one
asks of every window).

**W6: web push** (`JW6.1` to `JW6.4`; W6's row). The rows need hera's side
of web push (the runbook's L3 to L5), and `JW6.4` is run only if spike S3
passed on the phone (`JS3`).

| Id | Do | Must show | Result | Date |
|---|---|---|---|---|
| JW6.1 | In the Mac's browser, open Settings and turn `Web push on this device` on; allow the browser's prompt; press `Send a test` | The block reads the push service's host and `ok`, and a card of the test arrives, drawn by the system | | |
| JW6.2 | Put the Mac's page away; wait for a real session's question; tap its card | A card for that question, and its tap brings the app's window to the front at its item | | |
| JW6.3 | At a real session's next question, leave its card standing, and answer the question elsewhere, on the phone or in the session's pane | One card: the replacement takes the first card's place under its tag, a quiet line that says how the question ended, and does not stand beside it | | |
| JW6.4 | If spike S3 passed: in the phone's Home Screen app, open Settings, turn web push on, and repeat `JW6.2` and `JW6.3` there with the phone locked | The switch is offered in the Home Screen app, where a Safari tab reads `Install the app to the Home Screen to turn web push on`; a card on the lock screen, whose tap opens the app at the item, and its replacement in its place | | |

What J55 changed. `JW6.2` read "have a session of the fixture fleet ask a
question". `JW6.3` read "Have a session ask another question and leave its
card standing; have that question replaced by a new version of it", with
"the new version's takes the first card's place": struck, since only the
fixture fleet asks a question again at will; the replacement that production
shows is the one hera sends under a card's tag when its question closes (the
design's 10.2, "Withdrawal").

### Looks that only a device gives (`JD.1` to `JD.16`)

What no headless engine and no fixture shows, each with the default that the
parity pass took, which stands until John's result says otherwise. `JD.1` to
`JD.9` are the plan's own; `JD.10` to `JD.14` are what the pass's builders
handed on while they built its cases; `JD.15` and `JD.16` are two acts of his
that no id named until the pass's fix wave, and that rows of
`test/PARITY.md` had left to nothing: Voice Control itself (its `FM.10`,
`ML.5` and `D.12`) and the installed app's badge on its icon (its `L.16`).
Each uses real sessions and none is struck, but for the one clause of `JD.1`.

| Id | Do | Must show | The default taken | Result | Date |
|---|---|---|---|---|---|
| JD.1 | With VoiceOver on, on the iPhone and on the Mac: move over a row of the stream and its actions; over an item's question and its options; and, after an answer, over the strip's Undo. In a chat, let VoiceOver scroll the list while its session says more | Each is read by a name that says what it is, each action can be taken, and Undo is reached inside the hold. What VoiceOver reads badly, and whether the chat's list jumps to its end under the reader's own scroll, is written down | Every control's name and the Tab order are held headless (`everyControlHasANameOnEveryScreen`, `tabReachesEveryControlOnEveryScreen`). Nothing is built for a reader's scroll of a chat's list, which no input tells of and which is read as the list's own: it waits for this row. Haptics, the native runbook's other device row, are struck: the design's section 1 gives them up, and a browser on iOS has none | | |
| JD.2 | On the iPhone, in a chat whose list is short, tap the composer, and with the keyboard up send a message and press its Undo | The list stands above the composer, and the strip has its room: nothing moves as the strip comes and goes. What is left of the list with the keyboard up is written down | The strip keeps its one constant room with the keyboard up as without it (as W3 built it and left it for this row) | | |
| JD.3 | In a chat with a chip or `Done for now` drawn, and then with a confirmation open, bring the keyboard up by the composer and put it away, tapping the chip, `Done for now` or the confirmation's button as the keyboard moves. The chat is a real session's, and each of the three taps acts on it: use a chat, and a moment, where he means the tap (under the table) | Whether any of the three moves under the finger as the keyboard comes and goes, and whether a tap then lands on another control, is written down | The on-screen keyboard moves the bottom and begins no wait: a control that moved with the keyboard takes a tap at once (as built; W3's parked name) | | |
| JD.4 | With the keyboard up, in a chat with a question pinned whole over the composer, look at the pinned options and at the list above them | The pinned panels scroll in a region of their own, and the list keeps its least height. Whether an option can be read and tapped in that region is written down | The list keeps at least `4.5rem` and the pinned panels have the rest: at 390 by 480 a strip of 65 px against an option of 77 px. The bound holds, and the number is his to tune | | |
| JD.5 | Turn the phone on its side, at the large type size, and open an item whose question has options; answer it and press Undo | The item's panel offers its Context button and is left about 110 px, and the strip moves no option. Whether about 110 px is enough to read and to tap an option is written down | The item's pane keeps the strip's room above the panel always, so that the panel's box never changes (above, "The strip moves no option of an item whose context is behind") | | |
| JD.6 | In Safari on the Mac, open a session's pane, put the focus in the pane's box, and press Up, and then Down, Space and Shift-Space | The box scrolls by the key, and neither the list beside it nor the page moves. What Safari does otherwise is written down | While the pane's box has the focus the four keys are the browser's and no action of any screen; J, K and Escape are as they were (the fix wave's X4) | | |
| JD.7 | In Safari on the Mac, with its console open, open the stream's filter and then Settings | Whether the console reports `style-src-attr` where the filter's form is drawn, four selects, and at Settings, one, is written down. Nothing is broken either way | The native selects stay, and with them the tests' allowance for Playwright's WebKit, which reports each (the plan's Q10, kept by J65) | | |
| JD.8 | When a chat of his holds some 200 messages, type a sentence in its composer on the phone | Whether the typing lags is written down | A keystroke redraws the composer alone: the list's element is made anew only when what it draws from is another (the parity pass's Task 23; the plan's Q29, kept by J65). It was built without the measure | | |
| JD.9 | In the Mac's browser, open one session's pane in two tabs of one window, so that only one of the two shows at a time; switch from each to the other twenty times, and wait some four seconds after each switch | After each switch the tab that came to the front shows the pane's text. The count of switches after which it reads `The pane is open in another window.` while no other tab shows the pane is written down | Nothing is built. The scripted measure counted 0 of 40 switches in each desktop engine, and says little: its two pages, which it calls windows, both read visible throughout, so no switch hid either (above, "A tab that comes to the front, measured") | | |
| JD.10 | On the phone, in a chat with a question pinned over it and a chip drawn: tap the composer, so that the pinned panel collapses, and at once tap the chip, while it is still drawn waiting. The chat is a real session's, and the chip waits only 0.3 s after the tap on the composer: a tap that falls later sends the chip's short answer to the session (under the table), so use a chat whose chip he means to send | Nothing is sent where the tap on the chip fell inside the 0.3 s; where it fell later, the chip's answer goes under its hold, the strip reading `Message to` and the session's name with Undo. Either way, whether the tap ended his writing, the composer losing the focus and the pinned panel opening out under the finger, or left him writing with the panel collapsed, is written down; and whether an enabled button of the bottom takes the focus at a tap | Mended by the parity pass's fix wave (its Task 55). As the pass's Task 34 found it, a finger's tap on a chip that is drawn waiting ended his writing and opened the panel under the finger in both phone projects, Playwright's WebKit and its Chromium with touch, and a mouse's click did neither. Task 55 found the cause in the page's own record of whether he writes (`src/core/chat/writing.ts`) and in no engine: an engine moves the focus for a finger's tap only once the finger was lifted, and the record forgot a press at its lift. A lifted press now stays noted for 300 ms, so that the blur its tap causes ends no writing and opens no panel, in both projects. Whether an iPhone's Safari moves the focus at such a tap at all, and whether its blur comes inside the 300 ms, was not known (above, "A finger's tap on a control that is drawn waiting ended John's writing") | | |
| JD.11 | In Chrome on the Mac, and in the phone's browser: open a Reply on a personal session's question, and later on a Positron session's; type a word that stands nowhere else and do not send it; close the tab and bring it back by the browser's own restore, and then quit the browser and open it again with its tabs; open the Reply again | Whether the Reply's field holds the word after each restore is written down. On a personal question the page's own draft store may give it back. On a Positron question the page holds the word in memory alone, so a word that is back there was kept by the browser itself, which is a finding | The fields that can hold a Positron session's words carry `autocomplete="off"` (the fix wave's X16). It is measured for Playwright's headless Chromium alone, whose profile held the word in the page's own database and in no file of the browser's (`noFieldsWordsAreKeptByTheBrowser`) | | |
| JD.12 | In a browser on the Mac that draws a scroll bar, in a long chat whose session is still writing: drag the list's scroll bar up and hold it while a message joins; let go; then return to the list's end | The list stays where the bar holds it and does not jump to its end while the pointer is down; after the lift, at its end again, it follows the next message | A pointer that comes down on the list's own element is on its bar, and John scrolls for as long as it is down and for 200 ms after its lift (the parity pass's Task 23). No headless engine of the run draws a bar, so the test presses the list's own padding | | |
| JD.13 | On the iPhone, in the Inbox's list: after an answer, tap the very edge of the undo strip where a row lies under it; and where a notice stands over a row, tap the notice's lower edge | No row opens and nothing is written. Where a row does open, that is written down | A finger's tap on the strip's own ground, and on the notice's, ends there (the parity pass's Task 18, after Playwright's WebKit gave a tap 1.5 px inside the notice's lower edge to the row beneath). Whether an iPhone does as that engine did was not known | | |
| JD.14 | In the Mac's browser, on a page that has shown no Fleet yet: press Cmd-K, type a session's name and press Return at once | Whether the Return is dropped, the palette standing with its entry found and nothing said, is written down, and whether he meets it in ordinary use | The palette takes no entry for the settle time, 300 ms, after its entries arrived, and says nothing of a Return it did not take (the parity pass's Task 25) | | |
| JD.15 | With Voice Control on, on the iPhone, in Safari and in the app on the Home Screen: on the stream, on an item whose question offers its options, in a chat, and, after an answer, while the strip's Undo stands, speak the words that a button shows, each button in turn | Each button answers to the label it shows, and Undo is reached inside the hold. A button that does not answer to the words it shows, or that answers only to another name, is written down, with the screen it stands on | Every control of every screen has a name, held headless (`everyControlHasANameOnEveryScreen`). Nothing is built for Voice Control itself, which no headless engine runs: whether a button whose name is longer than the words it shows answers to those words was not known | | |
| JD.16 | With the app installed, in the Mac's Dock (`J8.9`) and on the phone's Home Screen (`JW5.1`, `JW5.2`), while the navigation's Inbox entry carries a count: look at the app's icon; answer a question that the count holds, and look again; and on the phone look once before web push is turned on there and once after (`JW6.4`) | Whether the icon carries a badge, whether its number is the count of the Inbox entry and of the page's title, and whether it follows that count down and goes at 0, is written down for the Dock and for the Home Screen each; and whether the phone's icon carries one at all before web push is on | The page sets the app's badge through the Badging API where the browser has one, to the count that the title and the Inbox entry carry, and clears it at 0 (`browserBadge` of `src/ports.ts`); the worker sets it from a push's count. No prompt is asked at pairing for it. No headless engine draws an icon: the count is held in the title and in the navigation (`theTitleTheBadgeAndTheCountsAgree`), and the worker's call by `test/sw/push.test.ts` | | |

`JD.3` and `JD.10` are run in a real session's chat, and their taps are real
(the whole-branch review's D2). A tap on a chip sends the chip's short
answer, `Yes` for one, to the session as a message: it stands in the list in
its hold, the strip reads `Message to` and the session's name, and Undo
takes it back for the hold's 3 seconds, after which it is typed into the
session. A tap on `Done for now` closes the chat until the agent writes
again; it types nothing into the session, and its Undo stands for the same
3 seconds. A confirmation is hera's question before a message goes, `Send as
a command?` or a steward's control named by what it does: its own button
lets that message go, and its Cancel sends nothing. So each row is run in a
chat, and at a moment, where he means the tap, and with an eye on the strip
for its Undo. In `JD.10` nothing is sent only where the second tap falls
inside the bottom's wait, 0.3 s after the tap on the composer, which two
taps by hand at two places seldom do: the tests needed a stopped clock for
it. Past the wait the chip is enabled, and the one tap sends its answer.

### Acts at first real use (`JU.1` to `JU.4`)

What only hera's production store, a real deploy and real use can show.
`JU.1` is the one row that comes before a pairing, and it is run only where
its `Do` says: at first use of a store that the gateway has just made there
is nothing to count. The switch-over's own
rows of the design's act 16, the real package's card and its tap, the
Watch's buttons, a real session's question answered and recorded, and the
name reached on the tunnel, are the runbook's section J and, in this
section, `JS5`, `J8.1` and `J8.2`.

| Id | Do | Must show | Result | Date |
|---|---|---|---|---|
| JU.1 | Only where a browser is paired with a store that has been in use: a production store carried over from earlier use, or a browser paired anew after long use, as after a restore (the runbook's K6) or a lost pairing. Then, once the gateway has run (the runbook's D6: before it the store's file does not exist, and the command fails to open it), and before that browser's first sync, so before its pairing (`JW2.1`), count the records of hera's production audit, at hera's terminal: `sqlite3 -readonly ~/.local/share/agent-inbox/inbox.sqlite3 'select count(*) from audit'`. At first use the row is not run: the runbook's D3 has production begin with no store, and the audit of a store just made holds a handful of records | A number, which is written down. Past about 100,000 records he tells the coordinator before he pairs. The first verification is paced either way, 150 ms between its pages (the parity pass's Task 28), and is begun in one window of a browser: two windows that verify a long audit at once ask hera for more pages than a device is allowed, and are refused now and then, each refusal waited out as hera says | | |
| JU.2 | At the first deploy that holds W5 or later, where a browser was paired on an earlier version: once the new bundle is served, reload or close every open window of each paired browser (the runbook's "After each later update") | Each window's `Build`, at the foot of Health, is the bundle that is served, and no alarm is raised for an answer of his own given from a window left behind. A window left on an earlier bundle does not reload by itself at this deploy: one from before W5 is told nothing; one from before the parity pass's build reads `Update ready` and waits for his Reload; and hera refuses such a window's marks, undos and approvals as `malformed` until it is reloaded | | |
| JU.3 | After the first Approve in a page, in the router review | The review no longer offers Approve, and Health's `Router copy` names the commit. If not, he approves at hera's terminal (the runbook's F3) and tells the coordinator | | |
| JU.4 | Through first real use, note each time a page reads `Too many requests: wait 2 s.`, and what he was doing | What he met of it is written down. It is what the plan's Q9 waits on: whether 30 whole reads of items and 10 pages of the history a minute are right for a device (J48) | | |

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
  there. An `href` is assigned, as a member or by `setAttribute`, in two
  files: `src/core/markdown/links.ts`, which holds the link rule, and
  `src/ui/settings/saveFile.ts`, which hands John the time log as a file by
  an address the page made itself.
- **Nothing a session or John wrote in the title, a URL or `history.state`.**
  `document.title` is assigned in `src/ui/App.tsx` alone. `pushState` and
  `replaceState` are called in `src/core/app/routes.ts` alone, through
  `pushRoute` and `replaceWithPath`, which the shell hands the browser's
  history.
- **The served digest is read once.** The name `display_digest` stands in
  `src/core/digest.ts`, for its one comparison, in the item's decoder, and in
  `src/core/net/endpoints.ts`, which reads no served value and builds each
  request body from a digest handed in, and nowhere else under `src`: an
  answer carries the digest the page computed.
- **`src/core` has no DOM.** No file under it imports a bare module specifier
  or names `document` or `window`; it compiles under `tsconfig.core.json`. No
  file under `src` imports a `node:` module or names `process`, `Buffer` or
  another of Node's own globals, and none names `localStorage`,
  `sessionStorage` or a cookie.
- **The worker reaches neither the key nor the API.** The worker is
  `src/sw.ts` and the files under `src/sw/`. They import nothing but each
  other, each by its bare name (`./sw/<name>` in `src/sw.ts`, `./<name>` under
  `src/sw/`), and `src/core/pushPayload.ts`, the push payload's type and
  check, which is the worker's alone: no other file under `src` asks for it,
  for its types either, and it asks for no module itself, so that the build
  shares nothing between the page's script and the worker's (the scan's rule
  `push-check`). No file of the worker names `indexedDB`, `IDBDatabase`,
  `importScripts`, `subtle` or `claim`, in code, in a comment or in a string,
  and none but
  `src/sw/rules.ts`, whose rule leaves every such request alone, names a path
  under `/v1/`. The worker's cache holds the files `build.json` lists and
  the index, put at install and at no other time: no handler of a request
  puts anything (`nothingIsPutIntoTheCacheAfterInstall` of
  `test/sw/handlers.test.ts`). The page registers the worker with the value
  the policy `inbox` made, and never with a string: that call holds the one
  `as unknown as` under `src`.
- **ASCII only**: bytes 0x20 to 0x7E and LF in every file, no TAB and no CR. A
  character outside ASCII is written as an escape. The exceptions are the
  fixture files copied byte for byte under `test/fixtures/` and the pictures
  of the screenshot matrix, `e2e/screenshots/*.png`, which are never
  committed.
- **Every line John reads** is a member of `src/core/lines.ts`. No task
  invents a line, and lines the gateway composed are shown as they stand. The
  one exception is the worker's, which takes nothing of the client's lines:
  the two lines of the card of a push that could not be read, `Agent inbox`
  and `Open it in the app to read it whole.`, are constants of
  `src/sw/push.ts`, both the contracts' own (C11.11), held letter for letter
  by `theFixedCardsWordsAreTheContractsOwnLetterForLetter` of
  `test/sw/push.test.ts`. In
  `src/ui` no text with a letter stands among an element's children, and no
  string literal is a child in braces, behind a condition or not. No literal
  stands anywhere in the value of `aria-label`, `title`, `placeholder`, `alt`
  or `label` but as the operand of a comparison, none is assigned to a member
  of one of those names, and none is given to one of them, or to `children`,
  by an object spread onto a tag.
