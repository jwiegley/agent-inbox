# Packaging brief: the gateway, the web client's bundle and inbox-declare in nix-config

For the session that maintains nix-config. It says what the agent inbox needs in order to run on hera as a declarative service in the web mode: the gateway, the page it serves, and `inbox-declare` on the hosts. John decided on 2026-11-16 that the gateway runs for real on hera only once it is packaged in nix-config like his other services, with nothing installed by hand, and on 2026-11-17 that his first real use comes as soon as answering works in the web client, not after every phase. So this brief is written before the work is whole, and section 7.1 says what the pinned commit must hold.

Revised on 2026-11-17 for the web mode. The first brief, for the native gateway, was read at commit 13bd448 and is this file's history. The gateway's facts below were read from the branch `work/web-gateway` at 6f0401e, and the client's from `work/web-app` at aea3bb0. The two have since met on the branch `work/web-first-use`, which also holds the manifest and is the first form of the commit to pin (section 7.1). A fact names the file it was read in and a heading or a function, never a line number. `README` alone means `gateway/README.md`; `gw/` means `gateway/agent_inbox/`; `plist` means `gateway/launchd/org.newartisans.agent-inbox.plist`; other paths are from the repository's root. A sentence marked **unchecked** states what no file read for this brief settles. Nothing here was run: no command of the gateway, no test, no build.

Corrected on 2026-11-17 from what the nix-config session reported after it prepared the package. Its report is gathered in "What the nix-config session reported", before the open questions, and the sections it corrects say so where they stand. What that session measured is its own statement and was not run again for this brief.

Revised on 2026-11-18 for John's decision of that day: the agent inbox is served from hera under a name of hera's own, `https://inbox.hera.lan`, a virtual host on hera's nginx with TLS on port 443, and not through a vhost on Vulcan. Production is one proxy where it was two. The package itself is untouched by the decision: the two derivations, `inbox-declare`, the agent and the suites stand as this session prepared them. Two things change. The route on port 8447 becomes a vhost, asked in `docs/requests/2026-11-18-production-vhost-hera.md`, which takes the place of the route's request of 2026-11-17; the request for a vhost on Vulcan is withdrawn. And two keys of `gateway.toml`, the file John writes, change: `origin` is `"https://inbox.hera.lan"`, and `forwarders` is the empty list. A production gateway takes the empty list only from the commit that carries that change, so the commit to pin must hold it (section 7.1). The gateway's side of the decision is on the branch to pin from the commit 87e4207, and from it the README's section on the proxy is headed "What hera's nginx must preserve", which is how it is cited below.

Revised on 2026-11-27, at the close of the web client's parity pass (the phase W7, built on `work/web-app`). Four things change, and the rest stands as it was. The commit to pin is the commit of the parity pass's acceptance record (the placeholder `<commit>`, and section 7.1). The store's version is 12, not 11: the pass's Task 8 added one column, `audit.write_id`, and with it a rule that binds the deploy, which sections 6 and 7.1 now say. Section 1.6 says what the suites are as the pass leaves them. And no staging name is asked: by John's decision of 2026-11-23 (J55) his own rows are run on the production name alone (section 8, and open question 17).

Revised on 2026-11-28, at the close of the parity pass's fix wave (the pass's plan, Part G, built on `work/web-app` after a review of the whole branch). Three things change for this session, and the rest stands. The commit to pin holds the fix wave: the pass's acceptance record is made after it, and by John's decision J69 first use starts on that build and on no earlier one (the placeholder `<commit>`). The store's version is still 12: the fix wave raised nothing, and added two indexes to the step from 11 (section 6). And the gateway and the page still change together, by one call more: a page of an earlier bundle is refused each chat that it opens where the opening types nothing, until it reloads (section 6). Section 1.6's counts are those of the pass's acceptance run of 2026-11-28, its second whole run, at commit e800a768, which holds the whole fix wave, Tasks 50 to 61; the commit to pin is still the placeholder `<commit>`.

Placeholders, each written once here and used below as it stands. No address, secret, token or personal address is written in this file. Where a value is settled it stands in the last column.

| Placeholder | Stands for | Who fills it | Value |
|---|---|---|---|
| `<commit>` | the commit that the input pins, 40 lowercase hex; its first form is on the branch `work/web-first-use` | the coordinator names the final one once answering is built and reviewed | the commit of the parity pass's acceptance record: the commit, made on `work/web-app` and merged by the coordinator into `work/web-first-use` and `main`, whose `web/README.md` records the acceptance run under "Acceptance run" (the parity plan's Task 44), or a later commit that the coordinator names in its place. The run of record is made after the pass's fix wave (the plan's Part G), so that commit holds the fix wave, and by John's decision J69 (2026-11-27) first use starts on that build, merged to `main`, and never on the build of 2026-11-23. Its id is the coordinator's to give this session once that record is committed. Earlier forms: `e6a5880ba933e770ab9ef9724d08df4f0deaad85`, named on 2026-11-18 and pinned by this session's candidate, which lacks the gateway's changes for the director's corrected line; and `main` at `b572fdeb1bf70026d3233b1e2e1b327608dd2030`, the close of the phase W5 |
| `<P_gw>` | the gateway's loopback port on hera, to which hera's vhost proxies | this session chose it, by the route's request of 2026-11-17 | chosen on 2026-11-17: `7443`, the gateway's default; it stays |
| `<P_route>` | until 2026-11-18, the port of hera's route for the production name | nobody any more | no longer used since 2026-11-18. `8447` was chosen on 2026-11-17; the vhost on port 443 takes the route's place |
| `<Vulcan_addr>` | until 2026-11-18, Vulcan's address as hera sees it, for `forwarders` | nobody any more | no longer used since 2026-11-18: `forwarders` is the empty list |
| `<HA_addr>` | Home Assistant's address as hera's nginx sees it; Home Assistant runs on Vulcan | this session reports what it knows, by the vhost's request, or John measures it at hera; John confirms it and writes it | proposed on 2026-11-19 and still unconfirmed: Vulcan's LAN address as this session's host registry holds it (`hosts.vulcan.ipv4.lan`); John measures it and confirms it (his runbook's step C1) |
| `<bundle_dir>` | the path that `web_root` names: the bundle derivation's output directory, or one link to it | this session, by section 3.2 | reported on 2026-11-17: `~/.local/share/agent-inbox-web`, one Home Manager link to the bundle derivation's output directory |
| `<John's address>` | the contact address the push services see | John, by his own hand | never written here |
| `<token>` | the read-only token that fetches the private repository | John creates it and puts it among his secrets | never written here; where it is kept is proposed and not decided (section 7) |
| `<user>` | the account name that the repository's own files spell out | this session | never written here |

Eight things to know before the rest:

- **One mode is packaged.** The gateway is packaged with `listen = "loopback"`: one plain HTTP listener on hera's loopback, behind one proxy, a vhost of hera's own nginx, serving the web client at `https://inbox.hera.lan`. The two TLS listeners of the native app, the gateway's own CA and the pin are no part of this packaging; they leave the repository with the native app's archive.
- **Two derivations and a script.** The gateway's Python tree; the web client's bundle, built from `web/` by `buildNpmPackage`; and `tools/inbox-declare`.
- **The repository is private** on GitHub. The input is an ordinary `github:` input fetched with a read-only token (section 7).
- There is no `agent-inbox doctor` and no command that prints health. The checks that exist are in section 2.4.
- The repository has no `flake.nix`, no `default.nix` and no installable Python package: `gateway/pyproject.toml` has no `[build-system]`, no scripts and no entry points, and says "nothing installs this package".
- The code finds `launcher.py` beside the `agent_inbox` package by path arithmetic (section 1.4), so the installed tree keeps that layout.
- All state, every key and every record lives under the user's home and never in the store (section 3). The production secrets are read from the login keychain and from nowhere else.
- Any command that opens the production store read-write migrates it forward, one way (section 6). Before John's switch, run nothing of the packaged tool against the default state directory but `--help`.

## 1. What is built

### 1.1 The command line

The repository's own wrapper is two lines: it runs the virtualenv beside it as `PYTHONPATH="$here" exec "$here/.venv/bin/python" -P -m agent_inbox "$@"`, where `$here` is `gateway/` (`gateway/bin/agent-inbox`). The packaged service's command is therefore:

```
<python 3.14 with aiohttp and cryptography> -P -m agent_inbox serve
```

with the directory that holds `agent_inbox/` on the module path. `serve` takes no arguments. With no `--env` the gateway is production's, and with no `--state-dir` its state directory is `~/.local/share/agent-inbox` (`gw/cli.py`, `build_parser`; `gw/config.py`, `STATE_DIRS` and `default_state_dir`). `-P` is deliberate: the caller's working directory must not be first on `sys.path`.

The repository's wrapper cannot be linked or copied as it stands, since it looks for `.venv` beside itself. The package needs a wrapper of its own that does what the two lines do. That wrapper, on John's `PATH` as `agent-inbox`, is also his command-line tool for `pair`, `approve-router` and the rest (section 4). The README's commands spell it `gateway/bin/agent-inbox`, from a checkout; under the package the same commands begin `agent-inbox`.

### 1.2 Python and its libraries

| Need | Bound the project declares | Used for |
|---|---|---|
| Python | `>=3.14` (`gateway/pyproject.toml`) | everything |
| aiohttp | `>=3.14.5` (below) | the server; and, as a client, the one kind of outbound call web push makes (`gw/notify/pushcall.py`). `yarl`, which aiohttp brings, is imported by name there |
| cryptography | none | request signatures (`gw/sigs.py`); the webhook's pin (`gw/notify/webhook.py`); web push's encryption and its VAPID key (`gw/notify/webpush.py`; `gw/config.py`, `vapid_key_of`) |
| pytest, jinja2, PyYAML | none; tests and `dev-fleet ha` only | never imported in production (`gateway/pyproject.toml`, the `dev` extra) |

No version is pinned anywhere and there is no lock file for Python. One floor is declared, aiohttp's.

**aiohttp is 3.14.5 or later.** The nix-config session found that under aiohttp 3.14.3 two tests of the gateway's suite fail, each time. One of them is `tests/test_app.py::test_a_head_that_trickles_past_the_bound_is_closed`: a connection whose request head never ends is not closed, and that close is the only bound on such a connection before authentication. Both pass under 3.14.5 with yarl 1.25.1, which is also what hera's development environment has; cryptography there is 50.0.2. 3.14.4 was not tried. `gateway/pyproject.toml` states `aiohttp>=3.14.5` from the commit of `work/web-gateway` that says so, which the coordinator merges into the branch to pin. The package's interpreter is given aiohttp 3.14.5 or later.

From the standard library the interpreter must provide `sqlite3` with the JSON functions and WAL, `zoneinfo` with a time zone database that holds the configured `tz` (by default `America/Los_Angeles`), `tomllib`, and `ssl`.

In the web mode the gateway makes no TLS identity and serves no TLS. `ssl` is used outbound only, by two callers: the post to Home Assistant's webhook, and web push's posts to the push services' hosts, `fcm.googleapis.com`, `updates.push.services.mozilla.com`, and hosts that end in `.push.apple.com` or `.notify.windows.com` (`gw/notify/pushcall.py`, `PUSH_HOSTS` and `PUSH_SUFFIXES`). Both verify against the certificate authorities that the packaged interpreter loads under launchd, unless the webhook is pinned. The nix-config session reports which those are: with the agent's bare environment the packaged interpreter loads the public roots of the default Nix profile alone, and no Vulcan root. Web push therefore verifies. A Home Assistant webhook whose certificate Vulcan's authority issued does not verify, and for it the pinned transport is the one that works (Open questions, 8). The gateway never calls its own name, `inbox.hera.lan`: the calls under that name are the browsers' and Home Assistant's, and Home Assistant's host must trust John's root to make them, as it already does for the other names under his CA that it calls.

### 1.3 Programs it runs

Nothing is found by any means but an absolute path or `PATH`.

| Program | How it is found | For |
|---|---|---|
| `agent-deck` | `gateway.toml` key `agent_deck`, default the bare name on `PATH` | listing sessions and conductors, reading output, sending text; other hosts go over ssh inside agent-deck |
| `agent-mail` | key `agent_mail`, default the bare name on `PATH` | `channels` and `doctor`, those two command lines and no other (`README`, "Serving") |
| `git` | bare name on `PATH` (`gw/gitrepo.py`) | reading the conductor repository's objects; local only, 10 s each, with every `GIT_*` name taken out of its environment |
| `<conductor_dir>/venv/bin/python3` | absolute, from `conductor_dir` (`gw/config.py`, `load_config`) | runs `python3 -I -B launcher.py --code <copy> --data <director> <subcommand>`, the approved router copy (`gw/launch.py`, `launcher_argv`). It is the conductor's own virtualenv, not this package's |
| `/usr/bin/security` | absolute (`gw/config.py`, the three `*_KEYCHAIN_ARGV`) | reading the keychain items, once at each start, 30 s each |
| `<state>/bin/hera-factor` | absolute, in the state directory (`gw/factor.py`) | hera's factor at `pair` and `breaker reset`, from John's terminal only, never from `serve` |
| `ykman` | bare name on `PATH` | only where `factor = "yubikey"`; from John's terminal only |
| `qrencode` | bare name on `PATH` | the pairing link's QR code; without it the link is printed and pairing goes on (`README`, "Pairing a browser") |

The approved router copy is the director's code, from the conductor repository, and runs as a child of the gateway with the gateway's environment. It calls `agent-deck` by bare name. What else it runs is in that repository and not in this one (Open questions, 9).

The repository's plist therefore gives the agent this `PATH`, with the user's nix profile first: `/etc/profiles/per-user/<user>/bin:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin` (`plist`, `EnvironmentVariables`). The agent as nix-config declares it keeps that order: its `PATH` starts with the per-user profile, which is where `agent-deck` is installed on hera (the nix-config session's report).

### 1.4 The layout the code requires, and the commit it names

Paths computed from the package's own location:

| Constant | Value | Needed in production |
|---|---|---|
| `LAUNCHER` (`gw/launch.py`) | `<dir that holds agent_inbox/>/launcher.py` | yes: every router call, discussion submit, transcript read and schema probe |
| `DEV_AGENT_DECK`, `DEV_AGENT_MAIL`, `DEV_WEB_ROOT` (`gw/config.py`) | `<same dir>/devbin/...`, and `<repository>/web/dist` | no: development only |
| `_GATEWAY_DIR` (`gw/health.py`) | `<same dir>`, asked of git for its HEAD | no: see below |

So the installed tree is `gateway/` as it stands, at least `agent_inbox/` and `launcher.py` side by side. `launcher.py` is read by the conductor's interpreter, a different Python, so it is a plain readable file and not only bytecode.

**The commit.** Health's `gateway.commit` is the commit the gateway's code was built from. A packaged gateway runs from a store path, which is no git checkout, so its unit sets the environment variable `AGENT_INBOX_COMMIT` to the input's commit, 40 lowercase hex characters. The gateway reads it once a process, before it asks git. A value out of that form, the empty one among them, is ignored and logged as `health.commit_ignored`, with no field (`gw/health.py`, `gateway_commit`; `README`, "The commit in health").

### 1.5 The bundle

The page the gateway serves is a second derivation: the web client under `web/`, built from the lockfile.

| Fact | Read at |
|---|---|
| The build is `npm run build`: two type checks (`tsc --noEmit`, then `tsc --noEmit -p tsconfig.core.json`), `vite build`, then `node scripts/stamp.mjs` | `web/package.json`, `scripts` |
| The type checks cover `src`, `test`, `e2e` and `scripts`, so the build's source is `web/` whole, not `web/src` alone | `web/tsconfig.json`, `include` |
| The build has one mode, production: it sets `NODE_ENV` itself and refuses any other mode, with `the build has one mode, production` | `web/vite.config.ts` |
| No package's install script runs: `web/.npmrc` holds `ignore-scripts=true`, and the install is `npm install --ignore-scripts` | `web/.npmrc`; `web/README.md`, "Set up" |
| The lockfile is `web/package-lock.json`, lockfile version 3; run-time dependencies are `preact` and `@preact/signals` alone | `web/package-lock.json`; `web/package.json` |
| The output directory is `web/dist`. The build ends with the line `stamped <64 hex>`, the bundle id, which the stamp writes into `dist/build.json`, `dist/index.html` and `dist/sw.js` | `web/scripts/stamp.mjs`; `web/README.md`, "Build" |
| `build.json` is `{"bundle":"<64 lowercase hex>","files":[...]}` on one line | `web/scripts/stamp.mjs`, `stamp` |

The derivation, after the pattern nix-config already uses for a Vite front end:

```nix
buildNpmPackage {
  pname = "agent-inbox-web";
  version = "<as this session names it>";
  nodejs = nodejs_22;                 # not nixpkgs' default: see below
  src = <the agent-inbox input>;
  sourceRoot = "source/web";
  npmDepsHash = "sha256-<from web/package-lock.json>";
  npmFlags = [ "--ignore-scripts" ];
  # the build phase is the default: npm run build
  installPhase = ''
    runHook preInstall
    mkdir -p $out
    cp -R dist/. $out/
    runHook postInstall
  '';
  doInstallCheck = true;
  installCheckPhase = ''
    for f in index.html sw.js manifest.webmanifest build.json; do
      test -f "$out/$f" && test ! -L "$out/$f"
    done
    grep -Eq '^\{"bundle":"[0-9a-f]{64}",' "$out/build.json"
  '';
}
```

Three rules the derivation keeps:

1. **The output is the bundle itself.** `$out` holds `index.html`, `sw.js`, `manifest.webmanifest` and `build.json` at its root and the files of `assets/` and `icons/` as regular files of its own directory. The gateway reads a file only where its resolved path lies under the bundle's resolved root (`gw/api/static.py`, `_file`), so a directory whose entries are each a link into another store path serves nothing, and production refuses to start on it: `index.html is not a file of the bundle`.
2. **The install check is not optional.** On `work/web-first-use` the build makes `manifest.webmanifest` and the icons: `OWED` is empty, and a build without the manifest is not stamped, `not stamped: there is no /manifest.webmanifest` (`web/scripts/stamp.mjs`, `OWED` and `stamp`; `web/README.md`, "Build"). At aea3bb0 the build did not make it: the stamp said `not yet whole: a production gateway asks also for /manifest.webmanifest` on stderr and still exited 0. A production gateway refuses a bundle without it at its start, `manifest.webmanifest is not a file of the bundle` (`gw/api/static.py`, `load_bundle`). The check above turns a commit of before the manifest into a failed build, which is where it belongs.
3. **No test of `e2e/` is a check's.** `npm run e2e` needs browsers, tmux and the conductor. `npm test` (Vitest, `environment: "node"`, no browser) may be run by a check. The nix-config session reports that it passes as a build under Node 22: 1,736 tests at commit 84eed32.

**The package uses Node 22, and the sketch names it.** The sketch first named no Node version. The nix-config session found that nixpkgs' default, Node 24, builds a bundle that is byte for byte the same, but fails one unit test, because Node 24 has a `navigator.locks` of its own. So the derivation is given Node 22, as above. (The lockfile was resolved with the npm of Node 24 and is kept in the form hera's npm 10.9.9 left it in; `web/README.md`, "Set up".)

The nix-config session reports that the bundle builds as a nix build at 84eed32, and that its id is equal to that of `web/dist/build.json` in the repository's own build. Two things this brief first listed as unchecked were not reported on by name and are left as they were: that `vite build` and its native helpers run with install scripts off in the sandbox (the lockfile marks two packages as having install scripts), and that the build needs no network and no writable home.

### 1.6 Tests, if a check runs them

| Suite | Command the READMEs give | Needs |
|---|---|---|
| gateway | from `gateway/`: `python -m pytest -W error -q -m 'not hera'` (`README`, "Set up and test") | Python 3.14 with aiohttp 3.14.5 or later, cryptography, pytest, jinja2, PyYAML; `git` and `python3` on `PATH`; the local time zone `America/Los_Angeles`; Apple's `plutil` for one test; loopback sockets |
| web | from `web/`: `npm test` (`web/package.json`) | the lockfile's packages; Node 22 (section 1.5); no browser |
| tools | from the root: `python3 -I -m unittest discover -s tools/tests -v` (`tools/README.md`, "Tests") | standard library only; fake programs on a `PATH` of the tests' own; `/usr/bin/env` for one test |
| homeassistant | from the root: `python3 -I -m unittest discover -s homeassistant/tests -v` (`homeassistant/README.md`, "Tests") | PyYAML; jinja2 for six more tests |

pytest is configured with `pythonpath = ["."]` and `filterwarnings = ["error"]` (`gateway/pyproject.toml`): the package is imported from the source tree, and any warning fails a test, a deprecation in a newer aiohttp or cryptography included.

What must not run in a build sandbox, and how the suite keeps it out:

- **Tests marked `hera`** need tmux, the conductor's virtualenv on hera and a director's commit. `-m 'not hera'` leaves them out.
- **Twenty-seven tests of `gateway/tests/test_devfleet.py` that are not marked `hera`** bring the fixture fleet up on a tmux server of the test's own whenever `tmux` is on `PATH`, and skip when it is absent (`README`, "Set up and test"). Keep `tmux` out of the check's `PATH`.
- **Tests that run the repository's wrappers** skip when `gateway/.venv/bin/python` is absent, as it is in a sandbox, `gateway/tests/test_web_e2e.py` among them. Three in `gateway/tests/test_fake_mail.py` do not skip: in a tree without the venv they fail, on purpose. A check either gives the tree a `gateway/.venv/bin/python` that is its own interpreter or deselects those three.
- **Give the check a `HOME` that is not John's.** The native brief found one helper that reads the production store read-only where it exists; that was not read again for this revision (**unchecked**).

Four needs this section first missed, each found by the nix-config session when it ran the suites as builds:

- **`python3` on `PATH`.** Four tests need the bare name.
- **The local time zone `America/Los_Angeles`.** One test needs the build's own zone to be that one.
- **Apple's `plutil`.** `test_plist` (`gateway/tests/test_server.py`) runs `plutil -lint` on the repository's plist, so that test cannot run in a sandboxed build.
- **`/usr/bin/env`.** One test of `inbox-declare` runs the file by its own first line, through `/usr/bin/env`. The nix package leaves that one test out, and checks that exactly one is omitted.

As builds, at commit 84eed32, the nix-config session reports on 2026-11-17: the gateway's suite with `-m 'not hera'`, 8,236 passed, 38 skipped and 56 deselected; the web client's, 1,736; `inbox-declare`'s, 64. Under aiohttp 3.14.3 two of the gateway's tests fail (section 1.2).

**The suites as the parity pass leaves them** (2026-11-27, `work/web-app`, with the two counts those of the pass's acceptance run of 2026-11-28, its second whole run, at commit e800a768, which holds the fix wave's Tasks 50 to 61 and is not thereby the commit to pin; each number is of the repository's own run on hera, from a checkout with `tmux` on `PATH` and with `gateway/.venv`, and none is a build's, so a build's counts differ by what a sandbox skips and are this session's to measure at the commit it pins):

| Suite | As the pass leaves it | What a check must know that is new |
|---|---|---|
| gateway | with `-m 'not hera'`: 8,476 passed and 59 deselected, with none skipped, in one run (8,454 before the pass's fix wave) | the same command and the same needs. The suite's last change is the fix wave's Task 61 (an id that was accepted once is spent, whatever its first record was; two tests), after its Task 50 (an id bound by the first record that names it; the two indexes of the step to version 12) and the pass's Task 8 (the store at version 12, `write_id`). One commit after the run changes a test marked `hera` and no other: 8dede2fa, which reads agent-deck's exits again for 1.16.40 and moves that test's pin (`gateway/tests/test_e2e.py`), so that the count above stands at it. The tests marked `hera`, 59 of them, are still no check's |
| web | `npm test`: 4,729 tests in 178 files, all passed (4,685 tests in 178 files before the pass's fix wave) | Node 22 and no browser, as before. The suite reads files outside `web/`, as it did for its fixtures (`web/test/fixtures.test.ts` and `web/test/core/item/replyText.test.ts` read under `gateway/`): since the pass, `web/test/parity.test.ts` also looks for the files of `gateway/tests/` that `web/test/PARITY.md` names and reads the titles of the specs under `web/e2e/`, and `web/test/ledger.test.ts` compares its kept list of the Swift tests' names with `app/AgentInboxCore/Tests` where that directory is in the tree, and passes that one comparison over where it is not. So the check builds from the repository's tree and not from `web/` alone; that the suite passes as a build at the pass's commit is **unchecked** |
| tools | `inbox-declare`'s tests are untouched by the pass: no file under `tools/` changed | nothing |
| homeassistant | 21 tests, all passed; no file under `homeassistant/` changed | nothing |

Two commands of `web/` are never a check's, as `npm run e2e` never was: the end-to-end run, which needs tmux, nixpkgs' browsers and the conductor repository's objects, and `sh scripts/acceptance.sh`, the pass's one scripted run of every suite, which is the coordinator's on a quiet hera and whose record in `web/README.md` ("Acceptance run") is what names the commit to pin.

## 2. The service

### 2.1 Kind and keys

A per-user LaunchAgent in the `gui/<uid>` domain, under John's user, never a system daemon: it reads the login keychain, and everything it owns is under the user's home.

| Key | Value in the repository's plist |
|---|---|
| `Label` | `org.newartisans.agent-inbox` |
| `ProgramArguments` | `/bin/sh -c "/bin/wait4path /nix/store && exec <wrapper> serve"` |
| `RunAtLoad` | true |
| `KeepAlive` | true, unconditional |
| `ThrottleInterval` | 10 |
| `ExitTimeOut` | 60 |
| `ProcessType` | `Interactive` |
| `WorkingDirectory` | the user's home |
| `StandardOutPath`, `StandardErrorPath` | both `~/.local/share/agent-inbox/launchd.log`, as an absolute path |
| `EnvironmentVariables` | `HOME`, `PATH` (section 1.3), `PYTHONNOUSERSITE=1`, `PYTHONUNBUFFERED=1` |

The nix unit is a second rendering of these values with two differences: the wrapper's store path in place of the checkout's, and one variable more, `AGENT_INBOX_COMMIT=<commit>` (section 1.4). The repository's own plist stays as it is; a test of the gateway's suite pins it key for key (`gateway/tests/test_server.py`). The label is kept: every command of the README and of John's runbook names `gui/$(id -u)/org.newartisans.agent-inbox`.

`ExitTimeOut` is 60 because a clean stop takes up to 47 s (`README`, "Serving"). In production the gateway reads three environment variables and no other: `PATH`, by which the bare names of section 1.3 are found; `HOME`, through `Path.home()` and `expanduser`; and `AGENT_INBOX_COMMIT`. Its children inherit its whole environment, git without the `GIT_*` names.

**A new bundle must restart the agent.** Production reads the bundle once, whole, at its start, and serves it from memory (`README`, "The bundle"). The unit names the gateway's wrapper and not the bundle, so a change of the bundle alone would leave the running gateway serving the old page. Since both derivations come from one pinned commit and `AGENT_INBOX_COMMIT` is in the plist, a new pin changes the plist and restarts the agent; a unit that drops the variable must restart on a new bundle by some other means. The agent as nix-config declares it has such a means beside the variable: its command waits on the bundle's store path, so a new bundle restarts the agent at activation (the nix-config session's report).

### 2.2 The listener

`listen = "loopback"` in `gateway.toml` (section 3.2). `serve` binds `127.0.0.1` at `port`, in plain HTTP, and no other address; `lan` and `wg` are neither required nor read; no TLS identity is made or read and there is no `tls/` directory (`README`, "The web mode", "The listener"; `gw/config.py`, `load_config`). `gateway.toml` is read once, at the start. There is no command-line flag and no environment variable for the port or the mode.

- The gateway serves a request only where its `Host` header is exactly `127.0.0.1:<port>` or `localhost:<port>`, and answers every other request 404 `not_found` before anything is counted, read or logged (`README`, "The listener's own name"). hera's vhost sets that header, to `127.0.0.1:<P_gw>`; this is why the port the vhost proxies to and `gateway.toml`'s `port` are one number, `<P_gw>`.
- A start at which the port cannot be bound fails at once, with `server.failed` in the log and `hera's loopback address cannot be bound` on stderr, and launchd starts it again 10 s later. There is no retry of an address not yet held: loopback is always held.
- The page, the API and Home Assistant's two calls are all served on this one listener. Nothing listens on hera's LAN or WireGuard addresses for the inbox but hera's nginx, for the vhost `inbox.hera.lan` on port 443.

### 2.3 Starting, stopping, exit codes

| `serve` ends with | When |
|---|---|
| 0 | after SIGTERM or SIGINT, once it has wound down |
| 1 | a start that failed or a fault while serving: the keychain would not give a key it was asked for, the port could not be bound, the bundle is not whole (`bundleerror`), the store is another environment's or another schema version's, a loop ended; also a second `serve` on the same state directory (`gw/cli.py`, `serve_command`) |
| 2 | `gateway.toml` missing, unreadable, not UTF-8, not TOML, or refused (an unlisted key, a wrong type, a web key missing, a half-written `ha_` set); or the state directory named is the other environment's (`README`, "State and `gateway.toml`") |

With `KeepAlive` unconditional, launchd starts it again after every one of these, exit 0 included, 10 s apart. Each failed start writes `server.failed` with the fault's class to `gateway.log` and one sentence to stderr, which is `launchd.log`. An agent loaded before John has written `gateway.toml` therefore exits 2 every 10 s; with the file written and no tag key, it exits 1 every 10 s, and each try asks the keychain.

A stop is SIGTERM, which `launchctl bootout` sends. The gateway stops listening, ends the event streams within 2 s, gives requests 5 s and 5 s more, then its loops 35 s; what is still at work is cut off and settled from its owner's record at the next start (`README`, "Serving"). One gateway serves a state directory at a time, by a lock on `serve.lock`.

Every restart is visible to John: each hold still pending is dropped as `Not sent: gateway restarted`, and his pages read offline until it is back. An activation restarts the agent only when the unit or the package changed.

### 2.4 Health checks

No single command reports health. What exists:

| Check | What it tells | Side effects |
|---|---|---|
| `gateway.log` shows `server.started`, then `server.listening` once, with the listener `loopback` | the start recovered and the listener is bound | none |
| `launchd.log` is empty | no failed start, no fault, no stray traceback | none |
| `lsof -nP -iTCP:<P_gw> -sTCP:LISTEN` lists `127.0.0.1` alone | the one listener, on loopback only | none |
| `curl -s https://inbox.hera.lan/build.json` prints the bytes of `<bundle_dir>/build.json` | the vhost passes, and the gateway serves the bundle that was built. The file is one of the thirteen unsigned routes (`gw/api/static.py`, `FILES`) | one request, counted against the caller's address |
| `grep -c proxy.no_forwarded_address ~/.local/share/agent-inbox/gateway.log` prints 0 after the `curl` above | the forwarded address arrives (`README`, "What hera's nginx must preserve") | none |
| `agent-inbox audit verify` | exit 0 and a count of records, or exit 1 and where the chain breaks | opens the store read-write, and so migrates it |
| `agent-inbox report` | the measurements, read-only | reads `gateway.toml`; opens the store read-only |

Health's snapshot itself, with `web.bundle`, `proxy` and `notifier`, reaches a paired page only. The web client's Health screen is not built at John's first use, so the rows above are the checks until it is.

One caution for whoever checks by hand: a request sent to `http://127.0.0.1:<P_gw>` on hera with the right `Host` and no `X-Forwarded-For` is taken by a production gateway for a request that did not come through the proxy; it logs `proxy.no_forwarded_address` once and health's `proxy` reads `no_forwarded_address` until the next start (`README`, "What hera's nginx must preserve"). Check through the name, not at the port.

For an activation, a failing line means: `server.failed` in `gateway.log` with a sentence in `launchd.log` is a start that will be retried every 10 s until its cause is removed, and the cause is nearly always John's to remove (the file, a keychain item, the bundle's path). It is not a reason for activation to do anything but report.

## 3. Files and where they live

### 3.1 The state directory

The production state directory is `~/.local/share/agent-inbox`, mode 0700. The gateway makes it and sets its mode at each `serve` and each time it opens the store (`gw/config.py`, `ensure_state_dir`; `gw/store.py`, `open_store`). launchd opens the agent's log whenever it starts the job, so the directory exists before the agent is first loaded. Nothing in it may live in the nix store, and activation leaves every entry untouched. "Untouched" includes adding files: an extra entry in a router copy's directory is read as drift and pauses John's answers.

| Path under the state directory | Holds | Made by | Mode |
|---|---|---|---|
| `gateway.toml` | configuration (section 3.2) | John, by hand; rewritten in place by `agent-inbox factor install` | as John made it; kept on rewrite |
| `inbox.sqlite3`, `-wal`, `-shm` | the item store, the paired devices, pairing codes, the audit chain, the approval records, notification nonces as hashes, push subscriptions | the gateway | 0600 |
| `router/<commit>/director/` | the approved copy of the director's modules, from git objects | `approve-router` | directories 0700, files 0600 |
| `bin/hera-factor` | the pairing factor's helper; runs only while its SHA-256 equals `factor_helper_sha256` in `gateway.toml` | `agent-inbox factor install` | directory and file 0700 |
| `WRITES-DISABLED` | the kill switch: anything at this path refuses every write | `agent-inbox disable`, or John's `touch` | 0600 when the command makes it |
| `serve.lock` | the one-gateway lock | the gateway | 0600 |
| `gateway.log`, `gateway.log.1` to `.5` | the gateway's log, rotated at 10 MiB, ids and hashes only | the gateway | not set by the code |
| `launchd.log` | the agent's stdout and stderr; rotated by nothing | launchd | not set by the code |

Not made in the web mode: `tls/`. Of the native app, and leaving with its archive: `builds/` and `refresh/`. `gw/config.py` still names their paths (`StatePaths`); whether a gateway in the web mode ever makes either directory is **unchecked**, and neither is anything activation should make.

Outside the state directory:

| Path | Holds | Made by |
|---|---|---|
| `~/.local/state/agent-inbox/declarations/` | the spool of declared questions; the gateway reads each record and unlinks it (`gw/readers/declarations.py`) | `inbox-declare`, mode 0700, records 0600 |
| the login keychain | up to three generic-password items (section 3.3) | John |
| `conductor_dir`, default `~/.local/share/agent-deck/conductor` | John's conductor repository: its git objects, `director/` with the live stores, each `*-steward` directory, `venv/bin/python3` | not this project's |
| `<bundle_dir>` | the bundle (sections 1.5 and 3.2) | this session's package |

### 3.2 `gateway.toml`, key by key, for production

The file holds 25 keys at most (`gw/config.py`, `KEYS`); a key that is not listed is refused by its name, and so is a value of the wrong type. With `listen = "loopback"` in production, three keys are required, the first one missing named in the refusal: `origin`, `web_root`, `forwarders` (`gw/config.py`, `WEB_KEYS` and `_web_mode`). Every other key has a default or is optional.

| Key | In production's web mode | Form | Value | Private |
|---|---|---|---|---|
| `listen` | written: the default is `"addresses"`, the native mode | one of two words | `"loopback"` | no |
| `origin` | required | `https://`, a host of lowercase labels, an optional port, nothing else; never `:443` | `"https://inbox.hera.lan"` | no |
| `web_root` | required | an absolute path once a leading `~` is expanded | `"<bundle_dir>"` | no |
| `forwarders` | required | a list of unicast IPv4 addresses, each in canonical spelling and named once: none to 4 of them from the commit 87e4207 (section 7.1); before it production asked 1 to 4 | `[]`, the empty list written on purpose: no proxy stands before hera's nginx | no |
| `port` | may be written or left out: `<P_gw>` is 7443, the default | an integer, 1 to 65535 | `<P_gw>` | no |
| `factor` | default `"localauth"` | `"localauth"` or `"yubikey"`; `"none"` is refused | `"localauth"` (John's decision of 2026-11-08; `README`, "What hera offers") | no |
| `factor_helper_sha256` | written by `agent-inbox factor install`, never by hand | 64 lowercase hex | | no |
| `positron_hosts` | default `[]` | a list of host names | the hosts that run Positron work alone, John's to name | host names |
| `name` | default `"hera"` | text | left out | no |
| `tz` | default `"America/Los_Angeles"` | a zone name | left out | no |
| `conductor_dir` | default `"~/.local/share/agent-deck/conductor"` | a path | left out | no |
| `agent_deck`, `agent_mail` | default the bare names on `PATH` | a command | left out | no |
| `remote_delivery_proven` | default `false` | a boolean | left out until the design's supervised deliveries pass | no |
| `app_repo` | default `"/Users/<user>/src/sys/agent-inbox"` | a path | left out. It is read by the native app's build review alone (`gw/builds.py`; `gw/cli.py`, `approve-build`) and leaves with the archive | no |
| `lan`, `wg` | neither required nor read in this mode | | left out | |
| `ha_host` | one of the notifier's five, set together or not at all | one unicast IPv4 address | `"<HA_addr>"`: Home Assistant's address as hera's nginx sees it, the address the vhost's `/v1/ha/` location allows | an address |
| `ha_secret_sha256` | of the five | 64 lowercase hex | the hash of Home Assistant's secret, made on Home Assistant's host | a hash; the secret is never hera's |
| `ha_user_id` | of the five | 1 to 64 characters of `A-Z`, `a-z`, `0-9`, `_`, `-` | John's Home Assistant user id | an id |
| `ha_watch_id` | of the five | at most 64 characters, no control character | the Watch's `sourceDeviceID`, or `""` | an id |
| `ha_iphone` | of the five | a pairing's name as `agent-inbox pair --name` keeps it, or a device id of 12 lowercase hex | a name, for example `"phone"` | no |
| `ha_webhook_pin` | optional, beside the five | 64 lowercase hex | John's choice of transport (`README`, "What John configures") | no |
| `ha_webhook_http` | optional, beside the five | a boolean | John's choice of transport | no |
| `push_contact` | optional; stands only with `listen = "loopback"` | `mailto:<name>@<host>` or an `https://` address, printable ASCII, at most 254 characters | `"mailto:<John's address>"`, by John's own hand | John's address |

The smallest production file, as John first writes it:

```toml
listen = "loopback"
port = <P_gw>
origin = "https://inbox.hera.lan"
web_root = "<bundle_dir>"
forwarders = []
factor = "localauth"
```

As written here the file is refused, a placeholder being no value of its key's form. With the values chosen on 2026-11-17 its second line is `port = 7443`, which may also be left out, and its fourth is `web_root = "~/.local/share/agent-inbox-web"`, written with the leading `~` that the gateway expands.

**`forwarders` is the empty list, on purpose.** hera's nginx is the only proxy since 2026-11-18. Its vhost sets `X-Forwarded-For` to its own peer, replacing whatever the client sent, and the gateway reads the last entry of the header as the client. `forwarders` names the proxies that stand before hera's nginx, and there is none. The key stays required in production, so the line is written and not left out. No address of Vulcan's is written into it any more.

**`ha_iphone` is a name.** The key holds the name the phone's browser was paired under, and the active device that carries that name is the phone; where more than one does, the newest pairing is the phone, and Home Assistant goes on notifying. A re-pairing under the name, as after the browser lost its storage, needs no change of the file and no restart: the new pairing is the phone from the moment the terminal confirms it. Home Assistant's path is off only while no active device carries the name (`gw/config.py`, `_phone` and `HaConfig.phone_name`; `gw/pairing.py`, `phone` and `newest`; `README`, "Notifications through Home Assistant", "In the web mode"). This holds on `work/web-first-use`: on `work/web-gateway` the name arrives in commit 6963783 and the newest pairing's rule in c20b280, and `work/web-app` at aea3bb0, which holds neither, takes a device id alone and refuses a name.

**`push_contact` is optional, and web push is off without it.** While the key is absent nothing of web push is read, made or sent, the VAPID keychain item is not asked for, and everything else works. A browser that asks for push is refused, 409 `push_off`. John fills the address in himself; it is never written in nix-config or in the store.

**`web_root` is the bundle's own directory, or one link to it.** The gateway resolves the path once and reads files only under the resolved root (`gw/api/static.py`, `_file` and `load_bundle`). Two shapes pass:

- the bundle derivation's output path itself, written into the file; the path changes with every new bundle, so the file must then change too;
- a stable path that is one symbolic link, or a chain of links, to that output directory, kept current by activation, with the stable path written into the file once. The link is made outside the state directory.

One shape does not pass: a directory whose entries are each a link into the store, as a profile's merged `share/` becomes when two packages share a directory, or as a recursive file link makes. Production refuses to start on it. The second shape is recommended, since it leaves `gateway.toml` John's own file and lets a later bundle arrive with no edit by him; the choice is this session's and John's (Open questions, 1). The nix-config session took the second shape: `<bundle_dir>` is `~/.local/share/agent-inbox-web`, one Home Manager link to the bundle derivation's output directory, a single link and not a directory of links. It follows the bundle across upgrades, and John writes it once. Whatever the shape, `realpath <bundle_dir>` prints the bundle derivation's output path, and `test ! -L <bundle_dir>/index.html` succeeds.

**Who writes the file.** John writes it by hand, and activation never does: `agent-inbox factor install` rewrites it in place through a temporary file and a rename (`gw/config.py`, `record_factor_helper_sha256`), which would replace a link into the store with a regular file; and it holds private values. The gateway reads the file once, at its start: a change takes effect after `launchctl kickstart -k gui/$(id -u)/org.newartisans.agent-inbox`.

### 3.3 Secrets

Three values are secrets, and the gateway takes each from the login keychain only, by running `/usr/bin/security find-generic-password -s <service> -w` once at a start. There is no file path, no environment variable and no `gateway.toml` key for any of them in production (`gw/config.py`, `load_tag_key`, `load_webhook`, `load_vapid_key`).

| Secret | Keychain service | Form | When read | Made by |
|---|---|---|---|---|
| the tag key | `agent-inbox-tag-key` | 32 bytes in base64. Made once and kept: it names every item's tag | every start | `security add-generic-password -s agent-inbox-tag-key -a <user> -T /usr/bin/security -w "$(head -c 32 /dev/urandom \| base64)"` (`README`, "Setting up hera", step 2) |
| the Home Assistant webhook's address | `agent-inbox-ha-webhook` | a URL whose last path segment is a bearer secret | only while `gateway.toml` holds the five `ha_` keys | `security add-generic-password -s agent-inbox-ha-webhook -a agent-inbox -T /usr/bin/security -w`, the address typed at the prompt (`README`, "What John configures") |
| the VAPID key | `agent-inbox-vapid-key` | 43 characters of base64url, the scalar of a P-256 private key | only while `gateway.toml` holds `push_contact` | `agent-inbox vapid new` prints it; then `security add-generic-password -s agent-inbox-vapid-key -a agent-inbox -T /usr/bin/security -w`, the key pasted at the prompt (`README`, "Web push") |

- `/usr/bin/security` is on each item's access list on purpose, so that a new store path for the interpreter does not disturb the keychain reads.
- An item that is asked for and cannot be read, or is out of its form, stops the whole start, with `server.failed` and a sentence that never holds the value.
- A new VAPID key ends every web push subscription, so `vapid new` is run once and its key kept.
- John makes each item himself. nix-config's secret mechanism has nothing to deliver to this service as the code stands, and never writes any of the three as a literal, into the unit, the store or `gateway.toml`.

One secret is nix's own and not the gateway's: the token that fetches the private repository (section 7).

`gateway.toml` holds no secret by the project's own account. It does hold private values, marked in the table above: addresses, ids, and John's contact address. They are the reason the file stays his.

## 4. What stays John's own act

Activation may install the package and the unit and may restart the agent. It never does any of the following, and never reaches his keychain, his browsers, his Home Assistant or the conductor. John's own checklist, with what he sees at each step, is `docs/first-use-runbook.md`; this table is the same acts as this session needs to know them.

| Act | Command, with the packaged tool | Why it is his |
|---|---|---|
| the state directory and `gateway.toml` | section 3.2 | his file, his private values |
| the keychain items | section 3.3 | his secrets, typed by him |
| the switch, and the first start | his word for the switch of hera, given in the nix-config session, which then publishes and switches, as is practised; he is at hera's screen for the first start | he watches for a keychain prompt, answers it with Always Allow, and restarts until a start asks nothing (`README`, "Setting up hera", step 5) |
| hera's factor | `agent-inbox factor install <the built helper>`; then `~/.local/share/agent-inbox/bin/hera-factor "Test the agent inbox factor"; echo "exit $?"` | records a hash in `gateway.toml`; the check needs him and his Watch (`README`, "Hera's factor") |
| pairing each browser | `agent-inbox pair --name <name>` | hera's factor twice, and the comparison code confirmed at the terminal. No browser approves another; there is no second-device approval in the web mode |
| revoking a device | `agent-inbox revoke <device id>` | the terminal's alone; it takes no factor |
| the router copy | `agent-inbox approve-router <commit>` | approves the director's code that types into his sessions. It comes only after the live director is reloaded on that commit's line (below) |
| the breaker | `agent-inbox breaker reset` | the terminal's alone, after hera's factor |
| the kill switch | `agent-inbox disable`, `agent-inbox enable` | the terminal's alone |
| web push, only when it is wanted | `agent-inbox vapid new`, the keychain item, `push_contact`, a restart | his key, his address |
| everything of Home Assistant | `homeassistant/README.md`, steps 1 to 10 | his host, his secrets |

**The order at the router's landing matters.** The gateway drives the director's code through an approved copy. The line that carries what the inbox needs is, since 2026-11-20, the director's reviewed candidate, the conductor repository's branch `work/agent-inbox-r1-r8-on-main-8` at `01a6eb017f8efa90f23ce33d40b2a11ce0ceebcc`, the corrected line; it takes the place of `work/agent-inbox-r1-r8-on-main-7` at abe264a, which this brief named before. It is NOT landed yet: its landing is John's word, given in the director's own session, by the procedure of the paired landing package (`~/Products/agent-inbox-paired-landing-20261119/LANDING.md`, section 3; the coordinator's statement, and the conductor repository was not read for this brief). The live director is reloaded on that commit first, and only then does John approve the commit as the gateway's copy. A copy approved before the reload finds the live stores without the tables and the column that the reloaded code makes, the gateway takes that for drift, and answers are paused, with the line `Answers paused on router until you approve the refresh.` or the same of `discussion`, until the reloaded director has opened the stores; no second approval clears it, and it clears by itself at the gateway's next check of the stores after that (`README`, "Setting up hera", step 4; the contracts' C8.4). Until the first approval every write path stays paused, so a gateway may be switched in and paired before the director's line lands; it then shows items and takes no answer.

**The approval also depends on the package.** The copy is approved only on a package whose pinned commit carries the gateway's changes for the corrected line, which `work/web-first-use` holds since its merge of `work/web-gateway` at 3a09c63 on 2026-11-20: `git merge-base --is-ancestor <change> <the pinned commit>` exits 0 for each of `ab968368220c4b31511028305584f5d4ac462383`, `0873a049d46b2d7aeaae2a503cd39f594bb3a79e` and `b0869ca3e3fbfbef437c76e7d93df569ebcf95c7`. The package pinned at `e6a5880` holds none of the three and must not be used for that approval, though it may be switched in, paired and read. This is no row of section 7.1 and no install check reads it; the coordinator names the commit that holds them, and only the pin and its lock node change.

**`No, then chat` is off in the corrected line.** Its `APP_OPS` holds `answer`, `text` and `chat` and not `no-then-chat`, so the approved copy gives the capability `no_then_chat` as false and the app does not offer the operation, until a later change of the director's line enables it by a commit of its own. Nothing of the package changes for it.

To keep the first start John's own, the unit is off until he enables it, or the package arrives in the same switch as his readiness: section 10, row 11. As nix-config declares it, the agent is off by default behind two options, one for the tools and the bundle's link and one for the agent.

## 5. inbox-declare

`tools/inbox-declare` is one file of Python, standard library only, with the first line `#!/usr/bin/env python3` and no `.py`. Its packaging onto the hosts is nix-config's, on John's word (`tools/README.md`, "inbox-declare: declaring a question"), and John decided that it is packaged with the real gateway, together with the stewards' text that tells a steward session how to declare a question. That text is the agent-mail repository's branch `work/steward-s1-s4` at 128f79b and lands by that repository's own rule; it is no part of this package (the coordinator's statement; not read for this brief).

| Need | Detail |
|---|---|
| name on `PATH` | `inbox-declare`, as the fleet's instructions call it by bare name (`docs/fleet-question-instructions.md`) |
| Python | 3.9 or later, standard library only |
| `tmux` and `ps` | found on the caller's `PATH`; it runs them with the caller's own environment, so that tmux reaches the server the session lives in |
| a writable home | the spool is `~/.local/state/agent-inbox/declarations/` in the caller's home, made 0700, records 0600; no absolute home is exit 4 |
| nothing else | no network, no gateway, no configuration |

A wrapper adds nothing to the environment and puts no `tmux` of its own ahead of the session's. `AGENT_INBOX_DECLARE_DIR` moves the spool and is the development fleet's and the tests' alone: the package does not set it.

Where it must be: on hera, for the account that runs both the sessions and the gateway, since the gateway reads the spool in its own home. On every other host it is optional today: "The gateway reads hera's spool only. A remote host's is read by nobody yet" (`tools/README.md`). The instruction that names it is written for a host without it. Which hosts get it is John's word (Open questions, 5).

Two more things are nix-config's and are recorded in the repository:

- The two paragraphs for the fleet's instructions, F1a and F1b, word for word, are in `docs/fleet-question-instructions.md`. John hands them to nix-config; nothing in the repository places them. The nix-config session has not placed them, as of its report of 2026-11-17.
- A harness that denies writes outside its project makes every declaration exit 4. Whether to allow `~/.local/state/agent-inbox/` in each harness's settings is nix-config's and John's. The nix-config session has not done it, as of the same report.

`inbox-declare --help` prints the flags, exits 0, asks tmux nothing and writes nothing. It is the one safe smoke test of the packaged tool.

## 6. Upgrade and rollback

**The store migrates itself, forward only.** `inbox.sqlite3` records `meta.schema_version`; the code on `work/web-gateway` reads version 11 (`gw/store.py`, `SCHEMA_VERSION`). The web mode added two steps: version 10 adds one column, `pair_codes.name`, and version 11 adds web push's three tables, whether or not `gateway.toml` holds `push_contact`. The first command that opens a store of an earlier version, `serve` among them and `report` and `noise` aside, which only read it, brings it to 11, one step after another in one transaction, keeping its rows. There is no step back. A build whose version differs from the store's refuses it: `the store has schema version N; this gateway reads version M` (`README`, "Rolling back").

**Since the parity pass the version is 12** (its Task 8, John's decision J54 of 2026-11-23). The step to version 12 adds one column, `audit.write_id`, with its index: the id that every signed write which is no answer and no message now names, so that a browser's own check of the audit covers every write it signs. Two things follow for the first deploy of a commit that holds it. The step is one-way, like those before it: a production store first opened at version 11 is brought to 12, and the generation before that switch then refuses it, so the copy that keeps a way back is made before the switch (the bullets below, and the runbook's "After each later update"). And the gateway and the page change together: a page of the earlier bundle names no `write_id`, and the new gateway refuses each such write of it, 400 `malformed`, until that page has reloaded (the contracts' CC-96); the native app names none and is refused them outright.

**The pass's fix wave left the version at 12** (its Task 50, 2026-11-27; the contracts' CC-97). The step from 11 to 12 now also makes two indexes of the audit, `audit_answer` and `audit_message`, each led by the record's device, by which the gateway finds the first record that names an answer's or a message's id. No version was raised for them, since no machine had been given a build that reads 12: a store first opened by the commit to pin is made, or brought from 11, with both. A store that a build of the pass from before its fix wave had already brought to 12, as a development store of those days may be, lacks the two indexes and is given them by nothing; the gateway reads such a store correctly, by a scan. Two things more bind the deploy, of the same kind as the pass's own. A page of an earlier bundle names no `write_id` for a chat that it opens without a hold, from the Fleet, a session's detail or an item, and the new gateway answers each such opening 400 `malformed` until that page has reloaded. And `POST /v1/builds/approve` is refused to a device of platform `web`, 403 `roster_required`, whatever it sends; from any other device it takes `{"commit", "write_id"}`, so the native app, which names no `write_id`, is refused it as it is refused the other writes. A build is approved for a web gateway at hera's terminal, `agent-inbox approve-build`.

So:

- An upgrade needs nothing from activation. The new build migrates at its first start.
- A downgrade is refused, not destructive. Rolling nix-config back to a generation whose gateway reads a lower version leaves the agent failing every 10 s with `server.failed`, and John's pages offline, until a build of the store's version or later runs again.
- To be able to go back, the README's rule is to copy `inbox.sqlite3` aside before the new build first opens it, with the gateway stopped, together with `inbox.sqlite3-wal` and `inbox.sqlite3-shm` where they stand. That copy is John's act or needs his word.
- Going back with the copy is a restore, and costs what a restore costs. What the gateway recorded after the copy is not in it: the answers and messages given since, their audit records, and the pairings and revocations made since. And each browser that synced after the switch holds its checks of the audit to a place past the copy's end, so every browser is revoked and paired anew, and no break of the audit is acknowledged meanwhile (the runbook's K6 and its "After each later update"). Putting the copy back is John's act, with the gateway stopped.
- The production store has never been made (John's statement, relayed). The first command of the packaged tool that opens it makes it at the build's version.
- Once the package is live, a checkout's `gateway/bin/agent-inbox` at a newer commit, run against the production state directory, would migrate the store past what the packaged gateway reads. The checkout's tool is for `--env dev` only from then on.

The store also records the environment that made it, and refuses the other's.

**What a version change must preserve:** the whole state directory, the spool, the keychain items, and `gateway.toml`.

**Stopping cleanly, and so that it stays stopped** (`README`, "Rolling back"), in this order:

1. `agent-inbox disable`: the kill switch, which lasts across restarts and reads no `gateway.toml`.
2. `launchctl bootout gui/$(id -u)/org.newartisans.agent-inbox`: SIGTERM, and launchd forgets the agent until the next login.
3. `launchctl disable gui/$(id -u)/org.newartisans.agent-inbox`, so that a login does not load it again.

Under nix-config, step 3's lasting form is the unit turned off, since a managed plist comes back at the next activation. Step 1 is John's. One rollback has an order of its own, the handover's, and for it the gateway is stopped first and stays stopped: `README`, "Rolling back", and "Rolling back the handover" in the conductor repository's `docs/DIRECT-THREADS.md`.

The package has no version to compare: `gateway/pyproject.toml` says `0.1.0`, the tool has no `--version` flag, and the repository has no release tags. The commit is the version, and health names it (section 1.4).

## 7. Source and the flake input

The repository is `jwiegley/agent-inbox` on GitHub, and it is private (John's decision). nix-config fetches it as an ordinary `github:` input, not a flake, with a fine-grained, read-only token for that one repository in nix's `access-tokens`, delivered through John's secrets. The token is John's to create.

**Where the token is kept is proposed, not decided.** The nix-config session proposes that it live in John's pass store, under a name of that session's proposing, and be placed only in his user Nix configuration on hera, as an include file of mode 0600 that holds an `access-tokens` line, and never in the system configuration. His user configuration already has one `access-tokens` line, and Nix takes one token for a host name, so John decides whether the existing token serves or one token must cover both uses. The decision is in his runbook's section A.

```nix
inputs.agent-inbox = {
  url = "github:jwiegley/agent-inbox/<commit>";
  flake = false;
};
```

- **The pin is a commit, not a branch.** `main` is held until parity, so the input pins a commit of a work branch, in its first form the head of `work/web-first-use`. The branch's name holds a slash, which the `github:` form's third part does not take as written, so the commit's id is what is written, in the URL or as `rev`. That a commit which is on no default branch fetches by its id through the `github:` fetcher is **unchecked**. When the coordinator names the final commit, only the pin and its lock node change in nix-config, and the lock node needs John's token (the nix-config session's report).
- **The commit must be on GitHub.** The branch is pushed there before the first fetch, by the coordinator at John's word; a commit that is not there is reported to the coordinator (Open questions, 3).
- **The token.** A fine-grained personal access token with read-only access to the contents of that one repository is expected to be enough for the tarball fetch; **unchecked**. It is written as `access-tokens = github.com=<token>` in a file that nix's configuration includes and that John's secrets deliver, never in the store and never in the repository. Every host that fetches the input needs it: hera, which builds the gateway and the bundle; any host that builds `inbox-declare` from the same input; and whichever host relocks the flake. A host that evaluates the flake without building any of the three does not fetch the private input, so long as nothing compares the input with null: the other Macs and the Linux homes evaluate unchanged. Two commands on hera do need the token: the flake check over all systems, which is the publish gate, and the updater of all inputs (the nix-config session's report).
- The fetch is a tarball of the tree, with no `.git` in it, and checks no signature. That the pinned commit is one of John's signed commits is checked in a clone before its id is written into the lock.
- The input's `rev` is what the unit writes as `AGENT_INBOX_COMMIT`.

### 7.1 What the pinned commit must hold

The commit named for first use is one where answering works in the web client. Its first form is on the branch `work/web-first-use`, which holds the gateway's web-mode work (`work/web-gateway`, whole, at c20b280), the client (`work/web-app` at aea3bb0) and the manifest with its icons (`work/web-look` at 03301e0); the coordinator names the final commit once answering is built and reviewed. This brief was written before those branches met, from `work/web-gateway` at 6f0401e and `work/web-app` at aea3bb0. Five things are true of a commit that can be packaged, the fifth added on 2026-11-18, and each can be read in the fetched tree before anything is built:

| The commit holds | Read it by |
|---|---|
| the store at version 12 (version 11 until the parity pass: a commit from the close of W5 back, `e6a5880` among them, reads 11) | `grep -n '^SCHEMA_VERSION' gateway/agent_inbox/store.py` prints `SCHEMA_VERSION = "12"`. At `b572fdeb` it prints `"11"`, and at aea3bb0 `"10"`. An install check of the package that holds this row to `"11"` fails at the pass's commit and is brought to `"12"` with the pin |
| `ha_iphone` by name | `grep -c 'def phone_name' gateway/agent_inbox/config.py` prints 1. At aea3bb0 it prints 0 |
| `push_contact` and the commit's variable | `grep -c 'push_contact' gateway/agent_inbox/config.py` is above 0; `grep -c AGENT_INBOX_COMMIT gateway/agent_inbox/health.py` is above 0 |
| a whole bundle | `grep -n 'OWED = ' web/scripts/stamp.mjs` shows an empty list, and the build's stderr holds no `not yet whole`. At aea3bb0 the list names `/manifest.webmanifest`, and a production gateway refuses that build (section 1.5) |
| a production gateway that takes `forwarders = []` | `grep -c 'list of none to' gateway/agent_inbox/config.py` prints 1. The change is the commit 87e4207 of `work/web-gateway`. At c1baf48 the line prints 0, and a production gateway there refuses the empty list, `forwarders must be a list of 1 to 4 IPv4 addresses, each once` (`gw/config.py`, `_web_mode`) |

A commit that fails a row is reported to the coordinator and not packaged. `work/web-first-use` at 3489da2, the merge that brought the manifest, passes the first four: the rows were read and the bundle built at that merge, which is all that was run for this brief. It does not pass the fifth, and neither does c1baf48. `work/web-first-use` at 5f45b98, the merge that brought the stream and answering (the phase W2, `work/web-app` at 3d705d9), holds 87e4207 and passes all five as far as the table's greps read them; no build and no suite was run at that merge for this brief.

The Home Assistant package's `link_re` holds the new origin, `https://inbox.hera.lan`, from the commit 771f20a, which `work/web-first-use` holds too. That file is no part of the nix package (section 7.2) and is John's to paste.

### 7.2 What the derivations do

1. **The gateway.** Take `gateway/agent_inbox/` and `gateway/launcher.py`, kept side by side (section 1.4). Do not build a wheel: nothing declares how. Provide a Python 3.14 or later with aiohttp and cryptography. Write a wrapper `agent-inbox` equal to `exec <python> -P -m agent_inbox "$@"` with that directory on the module path. Do not hard-wire a `PATH` that hides the user's profile from the gateway's children (section 1.3).
2. **The bundle.** Section 1.5.
3. **`inbox-declare`.** Install `tools/inbox-declare` as `inbox-declare`, with an interpreter of 3.9 or later, as its own output or package, since it goes to hosts where the gateway does not.
4. **Left out:** `gateway/.venv`, `gateway/tests`, `app/`, `homeassistant/`, `web/` from the gateway's tree, and `tools/agent_inbox_refresh.py` with its plist. `gateway/devbin/` may come along or not; it works only from a checkout.
5. **The unit.** Render the LaunchAgent from the values of section 2.1.
6. **The bundle's stable path**, which is the shape chosen: `~/.local/share/agent-inbox-web` (section 3.2).

`gateway/factor/hera_factor.swift` is built with `swiftc -O` and installed by John with `agent-inbox factor install` (`README`, "Touch ID or the Apple Watch"). No derivation builds it: the nix-config session recommends that John build it with `swiftc` as the README says, since the helper needs no identity, no entitlement and no privacy grant, and the copy installed in the state directory is what runs (Open questions, 4). The install, which records the hash, is his act.

## 8. Keeping clear of the development gateway

The development gateway stays outside nix: it is run from the checkout, in terminals, as `gateway/bin/agent-inbox --env dev ...`, and staging fronts it. Until 2026-11-18 staging was `inbox-dev.vulcan.lan`, through hera's staging route. By John's decision of that day the staging name becomes `inbox-dev.hera.lan`, a second vhost on hera's nginx in front of loopback 7444, asked in section 9 of the vhost's request; it is not needed for first use. Since 2026-11-23 it is not asked at all: John decided (J55) that his own rows are run on the production name alone, so the staging vhost is not stood up and nothing fronts the development gateway but its own loopback port. The code keeps the two apart; the unit only has to not undo it.

| | Production | Development |
|---|---|---|
| state directory | `~/.local/share/agent-inbox` | `~/.local/share/agent-inbox-dev` |
| port | `<P_gw>`: 7443, the default | 7444; the fake Home Assistant on 7445; the fake push service on 7446 |
| launchd label | `org.newartisans.agent-inbox` | none: no plist exists for it |
| tag key, VAPID key, webhook | the login keychain | files in its state directory |
| agent-deck, agent-mail | from `gateway.toml` or `PATH` | always `gateway/devbin/`'s stand-ins, whatever the file says |
| tmux | the agent's environment, left as it is | children get `TMUX_TMPDIR=<state>/tmux` and an empty `TMUX` (`gw/launch.py`, `development_env`) |
| spool | `~/.local/state/agent-inbox/declarations` | `<state>/declarations` |
| factor | `localauth` or `yubikey`; `none` is refused | always `none` |
| bundle | `web_root`, read once at the start | the checkout's `web/dist`, looked up at each request |

The guards behind the table: either environment given the other's own state directory is refused before anything is read or made (`gw/config.py`, `StatePaths.of`); a store remembers its environment and refuses the other; and each state directory has its own `serve.lock`.

What the unit must not do: pass `--env` or `--state-dir`; set `port` to 7444, 7445 or 7446; set `TMUX`, `TMUX_TMPDIR` or `AGENT_INBOX_DECLARE_DIR`; or use a second label for anything.

The packaged `agent-inbox` on `PATH` does not shadow the development wrapper, which is on no `PATH` and is always called by its path. `agent-inbox --env dev` from the package would not work and need not: the stand-ins it would run look for `.venv` beside themselves.

## 9. Beside the gateway: the refresh LaunchAgent

Not packaged. `tools/com.newartisans.agent-inbox.refresh.plist` and `tools/agent_inbox_refresh.py` build and install the native app on John's devices. They are the native app's, and they leave the repository with its archive, at the tag `native-final` (the web app's design, section 14). John has not installed the job for the web mode, and nothing of this brief depends on it.

## 10. Checklist: after a build, before John switches

No step here touches a live session, the keychain, a browser, the conductor or the production state directory.

1. The gateway's package builds. Its tree holds `agent_inbox/` and `launcher.py` in one directory, and `launcher.py` is a readable source file.
2. The bundle builds with the network off, and its install check passes (section 1.5). Its output holds `index.html`, `sw.js`, `manifest.webmanifest` and `build.json` as regular files of its own directory, and `assets/` beside them.
3. `build.json`'s `bundle` is 64 lowercase hex, and the build's last line was `stamped` with the same value.
4. `agent-inbox --help` exits 0 and prints text that begins `usage: agent-inbox`. The import pulls in aiohttp and cryptography, so this also proves both are present.
5. `agent-inbox --state-dir "$(mktemp -d)" devices` exits 2 with `agent-inbox: no store at ...`. That command reads no `gateway.toml` and makes no store where there is none (`gw/cli.py`, `devices`).
6. `agent-inbox vapid new` prints one line of 43 characters on stdout. It reads nothing and writes nothing (`gw/cli.py`, `vapid_new`); the key it prints is thrown away.
7. `inbox-declare --help` exits 0.
8. With the package's interpreter: `import zoneinfo; zoneinfo.ZoneInfo("America/Los_Angeles")` succeeds, and `sqlite3.connect(":memory:").execute("select json_valid('{}')")` succeeds.
9. The rendered plist, read as a file and not loaded, has the label, the keys and the values of section 2.1, the user's profile on `PATH`, `AGENT_INBOX_COMMIT` of 40 lowercase hex equal to the input's commit, and no `--env` or `--state-dir`.
10. Nothing in the result contains a secret, a token, an address of a machine, a device id or `push_contact`'s value: search the plist and the closure's own files.
11. The unit is off by default, or John has said otherwise. As declared it is off by default, behind its own option.
12. Where `<bundle_dir>` is a stable link, its target as the build's result holds it, read with `realpath` there and not on the live system, is the bundle derivation's output path, and the directory's entries are files, not links.
13. If a check runs tests: `-m 'not hera'`, no `tmux` on `PATH`, `python3` on `PATH`, the time zone `America/Los_Angeles`, a temporary `HOME`, loopback allowed, the three tests of `test_fake_mail.py` provided for, `test_plist` kept out of a sandboxed build, the one test of `inbox-declare` that needs `/usr/bin/env` left out and counted, aiohttp 3.14.5 or later, and Node 22 for the client's (sections 1.2, 1.5 and 1.6).
14. Do not run: `serve`; any other subcommand against the default state directory (section 6); `launchctl` in any form; `security`.

After John's own switch, the read-only signs of a good start are the first five rows of section 2.4.

## What the nix-config session reported

On 2026-11-17, after it prepared the package. Each statement is that session's and is repeated here as given; none was verified again for this brief.

- **The ports.** `<P_gw>` is 7443, which is also the gateway's default, so `port` need not be written in `gateway.toml` but may be. `<P_route>` is 8447; 8443 was taken already. (Since 2026-11-18 the route's port is no longer used: production is a vhost on port 443, and 7443 stays.)
- **The bundle's path.** `<bundle_dir>` is `~/.local/share/agent-inbox-web`, one Home Manager link to the bundle derivation's output directory (section 3.2).
- **The agent** is declared in nix-config and is off by default behind two options, one for the tools and the link and one for the agent. Its command waits on the bundle's store path, so a new bundle restarts the agent at activation (section 2.1). Its `PATH` starts with the per-user profile, where `agent-deck` is installed (section 1.3).
- **The token** has a proposed place, which John has not decided (section 7).
- **The factor helper** is John's to build with `swiftc`, not a derivation's (section 7.2).
- **aiohttp** has a floor of 3.14.5 (section 1.2).
- **The suites as builds** need four things section 1.6 first missed, and the client's needs Node 22 (section 1.5).
- **Certificate authorities.** The public roots of the default Nix profile alone, and no Vulcan root (section 1.2).
- **Evaluation.** A host that evaluates without building does not fetch the private input; two commands on hera need the token (section 7).
- **Measured as builds at commit 84eed32:** the gateway's suite with `-m 'not hera'`, 8,236 passed, 38 skipped, 56 deselected; the web client's, 1,736; `inbox-declare`'s, 64; and the bundle's id equal to that of `web/dist/build.json` in the repository's own build.
- **The final commit.** When the coordinator names it, only the pin and its lock node change in nix-config, and the lock node needs John's token.

Not done by that session, as of the report: the refresh LaunchAgent (section 9, which is the native app's and is not packaged); the fleet's two paragraphs, F1a and F1b (section 5); and the harnesses' write permission for `inbox-declare` (section 5).

## Open questions

Most important first. Each is the coordinator's or John's to answer; none is settled by a file read for this brief. Five have since been answered by the nix-config session's report of 2026-11-17, and each of those says so and keeps its number, since the sections above name the questions by number. Questions 11 to 18 were added on 2026-11-18 with the vhost.

1. **How does `web_root` follow a store path that changes with every bundle?** Section 3.2 recommends a stable link kept by activation and `gateway.toml` left John's own file. The other course is a rendered `gateway.toml`, which `agent-inbox factor install` would then overwrite and whose private values would enter nix-config. **Answered:** by the stable link, `~/.local/share/agent-inbox-web`, which John writes once.
2. **Which commit is `<commit>`?** Section 7.1 gives four rows it must pass. The branch `work/web-first-use` passes them and holds the commit's first form; the coordinator names the final commit once answering is built and reviewed. **Answered as far as it can be on 2026-11-27:** the commit of the parity pass's acceptance record, as the placeholder's row says; its id follows the record.
3. **When is the commit's branch pushed to GitHub?** The coordinator pushes it, at John's word. The fetch needs the commit there.
4. Is `hera-factor` built by John with `swiftc` from a checkout, as the README has it, or by a derivation? Either way `agent-inbox factor install` is his act. **Answered:** by John with `swiftc`, on the nix-config session's recommendation (section 7.2).
5. Which hosts and accounts get `inbox-declare` beyond hera, given that only hera's spool is read? And does each harness's sandbox allow writes to `~/.local/state/agent-inbox/`? Still open: the nix-config session has changed no harness's settings (section 5).
6. How is the first start kept John's own once activation loads the agent? Section 4 recommends a unit that is off until he enables it. **Answered:** the agent is off by default, behind an option of its own.
7. Does macOS ask again, for the keychain or for Local Network, when the interpreter's store path changes? The README covers the first start only. If it does, each such switch needs John at hera's screen. A loopback listener is not expected to raise the firewall's prompt; **unchecked**.
8. Which certificate authorities does the packaged interpreter load under launchd? Two callers depend on it: the webhook under the "https, verified" transport, which a private authority fails unless that authority is among them (the pinned transport does not depend on it); and web push, whose posts to the push services need the public authorities. **Answered:** the public roots of the default Nix profile alone, with no Vulcan root. Web push verifies; a webhook on a certificate that Vulcan's authority issued does not verify unless the pinned transport is used (section 1.2).
9. What programs does the director's router copy run by name, beyond `agent-deck`? That code is in the conductor repository. The only statement here is the `PATH` of the repository's plist.
10. Which versions of aiohttp and cryptography did hera's suite last pass with? The repository records none. **Answered:** hera's development environment has aiohttp 3.14.5, yarl 1.25.1 and cryptography 50.0.2, and the two tests that fail under aiohttp 3.14.3 pass under 3.14.5 with yarl 1.25.1. The project now declares the floor `aiohttp>=3.14.5` (section 1.2).

Added on 2026-11-18. Questions 11 to 15 are the five of `docs/requests/2026-11-18-production-vhost-hera.md`, section 6, and are this session's to answer; the others are the coordinator's or John's.

11. **How does hera's nginx serve a vhost chosen by name on port 443, and does it do so today?** The module's routes are servers on ports of their own under the certificate for `hera.lan`. The answer says whether the module offers a named server or is changed to, whether hera's nginx can listen on port 443 as it runs today, on which of hera's addresses, and what answers a request on that port under another name.
12. **Where do the certificate and the key for `inbox.hera.lan` go, and under what names?** Issuing the certificate, from his own root CA, is John's act and never an assistant's. Where hera's nginx reads the two files from, and with what owner and mode, is this session's to say.
13. **Which sources does the vhost admit?** hera's nginx is now the edge. The default is the same sources that hera's other LAN-facing names admit; they must hold John's Macs on the LAN, his phone over WireGuard, and hera itself. This session states them and John confirms them before the switch.
14. **Does hera's nginx add anything to every vhost, a response header above all?** None may reach this vhost's responses: the gateway sets the page's security policy itself, and a test reads it.
15. **What is `<HA_addr>`?** Home Assistant's address as hera's nginx sees it. This session reports what its host registry holds for Vulcan and whether Home Assistant's calls come from that address, as far as it can tell, and says how John may read the address at hera, given that the vhost logs nothing. John confirms the value.
16. **Which commit carries a production gateway that takes `forwarders = []`?** **Answered:** 87e4207 of `work/web-gateway`, which `work/web-first-use` holds at 5f45b98; section 7.1 gives the line to read. The final commit to pin is still the coordinator's to name (question 2).
17. **Is the staging name `inbox-dev.hera.lan` wanted now?** It is not needed for first use. And are hera's staging route and Vulcan's staging vhost, where they are switched in, taken out? John's word. **Answered in its first half:** it was the parity plan's question Q1 (`docs/superpowers/plans/2026-11-23-web-parity.md`, "What waits on John"), and John answered it on 2026-11-23 (J55): production only. No staging vhost is asked and no request for one is drafted. Whether a staging route or a staging vhost that was switched in earlier is taken out is still his word.
18. **Is the route on port 8447, where it is already in nix-config, taken out with the vhost's change?** The vhost's request asks that it be; John may say otherwise.

Closed by John's decision of 2026-11-18: the route's port, `<P_route>`; Vulcan's address in `forwarders`, `<Vulcan_addr>`; and the wait for the Vulcan session's report of `<HA_addr>`, since nothing is asked of that session any more.

Closed since the native brief: the commit in health (the variable, section 1.4); the keychain items stay John's manual act (section 3.3); the refresh LaunchAgent and the checkout's path as `app_repo`, which close with the archive.

## What changed since the native brief

1. The gateway is packaged in the web mode: one plain loopback listener behind one nginx vhost on hera (two nginx hops until 2026-11-18). The two TLS listeners, `lan` and `wg`, the gateway's CA and leaf, the pin and the `tls/` directory are gone from the packaging.
2. A second derivation, the web client's bundle, and `web_root`, with the rule that it is the bundle's own directory.
3. `gateway.toml` gains five keys: `listen`, `origin`, `web_root`, `forwarders`, `push_contact`. `ha_iphone` takes a pairing's name. `ha_host` is Home Assistant's address as hera's nginx sees it.
4. A third keychain item, `agent-inbox-vapid-key`, read only while `push_contact` is set; and a new command, `agent-inbox vapid new`.
5. The unit sets `AGENT_INBOX_COMMIT`; health's `gateway.commit` is no longer null from a store path.
6. The store's schema version is 11, not 9.
7. The repository is private; the input needs a token.
8. Pairing: every browser is confirmed at the terminal, with the factor twice. Approving a second device from an enrolled one, the roster key and the rekey are the native app's and are not used. The breaker is reset at the terminal, `agent-inbox breaker reset`.
9. Health checks: one `server.listening`, `lsof` on loopback, and `build.json` fetched through the name.
10. Not packaged, leaving with the archive: the refresh LaunchAgent, `approve-build`, `builds/`, `refresh/`, `app_repo`'s use.
11. A fourth test suite, the client's `npm test`; `npm run e2e` is never a check's.

## Where the sources disagreed

Found while this revision was written. The code is followed in every case.

1. **Schema version.** The native brief says 9. `work/web-gateway` reads 11; `work/web-app` at aea3bb0 reads 10. The web app's design gives all of the web mode's tables to version 10; the code split them into two steps.
2. **The source.** The native brief calls the repository public. It is private.
3. **The fetch's form.** The plan's task for this brief leaves a choice between a `github:` input with a token and `git+ssh://git@github.com/jwiegley/agent-inbox.git`, which needs his SSH key at every fetch. John has decided: `github:` with a token.
4. **The build script.** The design's section 12.1 gives `npm run build` as `tsc --noEmit && vite build && node scripts/stamp.mjs`. `web/package.json` runs a second type check between the first and the build, and `npm run watch` is `vite build --watch` alone.
5. **A whole bundle.** The design's section 12.2 and the gateway require `manifest.webmanifest`; the client's build at aea3bb0 did not make it and said so. On `work/web-first-use` the build makes it, and `OWED` is empty.
6. **`ha_iphone`.** The plan and the design's section 15 have it name a device; the gateway on `work/web-gateway` takes a pairing's name, by John's decision of 2026-11-17.
7. **The README's setup section.** `README`, "Setting up hera", still describes the native mode by hand: a `gateway.toml` with `lan` and `wg`, the plist copied into `~/Library/LaunchAgents`, commands spelt `gateway/bin/agent-inbox`. The web mode's production setup is assembled here from "State and `gateway.toml`", "The web mode", "Web push" and "In the web mode"; the README has no one section for it.
8. **The count of keys.** The native brief counts 20 keys of `gateway.toml`; `KEYS` holds 25.
9. **`revoke` and the factor.** The native brief lists `revoke` among the acts that ask hera's factor. The README says it needs none.
10. **The proxies.** Found on 2026-11-18, when John's decision of that day was ahead of the repository: at c1baf48 `gateway/README.md`, `homeassistant/README.md`, the Home Assistant package's `link_re` and `gw/config.py` still described two proxies, the name `inbox.vulcan.lan` and 1 to 4 `forwarders` in production. Settled since: from the commits 87e4207 and 771f20a the code, both READMEs, the package and the contracts say what this brief says, one proxy on hera, `https://inbox.hera.lan` and `forwarders = []`. What still describes the two proxies is the record: the web app's design of 2026-11-16, which carries a dated note at its head, the plans under `docs/superpowers/plans/`, and the requests of 2026-11-16 and 2026-11-17.
