# Packaging brief: the gateway and inbox-declare in nix-config

For the session that maintains nix-config. It says what the agent inbox's gateway needs in order to run on hera as a declarative service, and what `inbox-declare` needs on the hosts. John decided on 2026-11-16 that the gateway runs for real on hera only once it is packaged in nix-config like his other services, with nothing installed by hand. The Swift app under `app/` is not packaged by nix and is not covered here.

Read at commit 13bd448 (main). Every fact below names where it was read. `README` alone means `gateway/README.md`; `ai/` means `gateway/agent_inbox/`; `plist` means `gateway/launchd/org.newartisans.agent-inbox.plist`; other paths are from the repository's root. Where neither the code nor a README settles a point, it is under "Open questions" and nowhere else. Nothing here was run: no command of the gateway, no test, no build. `<user>` stands for the account name that the repository's own files spell out.

Five things to know before the rest:

- There is no `agent-inbox doctor`. The only `doctor` in the code is agent-mail's, which the gateway calls (`ai/readers/agentmail.py:29`). The checks that exist are in section 2.4.
- The repository has no `flake.nix`, no `default.nix`, no lock file and no installable Python package: `gateway/pyproject.toml` has no `[build-system]`, no scripts and no entry points, and says "nothing installs this package" (`gateway/pyproject.toml:1-10`).
- The code finds `launcher.py` beside the `agent_inbox` package by path arithmetic (section 1.4), so the installed tree must keep that layout.
- All state, every key and every record lives under the user's home and never in the store (section 3). Both production secrets are read from the login keychain and from nowhere else.
- Any command that opens the production store migrates it forward, one way (section 6). Before John's switch, run nothing of the packaged tool against the default state directory but `--help`.

## 1. What runs

### 1.1 The command line

The repository's LaunchAgent runs `/bin/sh -c "/bin/wait4path /nix/store && exec <checkout>/gateway/bin/agent-inbox serve"` (`plist:24-29`). The wrapper is two lines: it runs the virtualenv beside it as `PYTHONPATH="$here" exec "$here/.venv/bin/python" -P -m agent_inbox "$@"`, where `$here` is `gateway/` (`gateway/bin/agent-inbox:1-4`).

So the packaged service's command is:

```
<python 3.14 with aiohttp and cryptography> -P -m agent_inbox serve
```

with the directory that holds `agent_inbox/` on the module path. `serve` takes no arguments. With no `--env` the gateway is production's, and with no `--state-dir` its state directory is `~/.local/share/agent-inbox` (`ai/cli.py:79-82`, `ai/config.py:18-19`, `ai/config.py:122-124`). `-P` is deliberate and tested: the caller's working directory must not be first on `sys.path` (`gateway/tests/test_foundation.py:394-405`).

The repository's wrapper cannot be linked or copied as it stands: it looks for `.venv` beside itself, and "a link to it would look for the venv beside the link" (`tools/README.md:90`). The package needs a wrapper of its own that does what the two lines do. The same wrapper is John's command-line tool for `pair`, `approve-router` and the rest (`README:28-36`).

### 1.2 Python and its libraries

| Need | Bound the project declares | Read at | Used by |
|---|---|---|---|
| Python | `>=3.14` | `gateway/pyproject.toml:4`, `README:3` | everything |
| aiohttp | none | `gateway/pyproject.toml:5` | `ai/server.py:73`, `ai/api/*.py` |
| cryptography | none | `gateway/pyproject.toml:5` | `ai/tlsid.py:25-31`, `ai/sigs.py`, `ai/notify/webhook.py` |
| pytest, jinja2, PyYAML | none; tests and `dev-fleet ha` only | `gateway/pyproject.toml:7-10`, `README:15` | never imported in production |

No version is pinned anywhere and there is no lock file. From the standard library the interpreter must provide: `sqlite3` with the JSON functions and WAL (`ai/server.py:298-302`, `ai/store.py:263`); `zoneinfo` with a time zone database that holds the configured `tz`, by default `America/Los_Angeles` (`ai/clock.py:5`, `ai/health.py:45`, `ai/builds.py:66`, `ai/readers/scanstate.py:29`, `ai/config.py:286`); `ssl` with TLS 1.3, the only version the listeners speak (`ai/tlsid.py:59-65`); and `tomllib`.

### 1.3 Programs it runs

The gateway starts every program through one runner, with its own environment passed on (`ai/readers/run.py:43-53`), or through `subprocess.run`. Nothing is found by any means but an absolute path or `PATH`.

| Program | How it is found | Called from | For |
|---|---|---|---|
| `agent-deck` | `gateway.toml` key `agent_deck`, default the bare name on `PATH` (`ai/config.py:272`) | `ai/readers/catalog.py:314`, `:341`, `:347`; `ai/sources.py:250-256`; `ai/executors/conductor.py:245-246` | listing sessions and conductors, reading output, sending text; `remote <name>` for other hosts, which goes over ssh inside agent-deck (`ai/readers/catalog.py:30`) |
| `agent-mail` | key `agent_mail`, default the bare name on `PATH` (`ai/config.py:273`) | `ai/readers/agentmail.py:40-45` | `channels` and `doctor`, those two command lines and no other (`README:383`). While it is not found the Fleet shows no topics and health says `unreadable` (`README:499`) |
| `git` | bare name on `PATH` | `ai/gitrepo.py:38-47` | reading the conductor repository's and the app repository's objects; local only, 10 s each (`ai/gitrepo.py:22`) |
| `<conductor_dir>/venv/bin/python3` | absolute, from `conductor_dir` (`ai/config.py:275`, `:284`) | `ai/launch.py:22-28` | runs `python3 -I -B launcher.py --code <copy> --data <director> <subcommand>`, the approved router copy. It is the conductor's own virtualenv, not this package's. `launcher.py` uses `X \| Y` annotations with no `__future__` import (`gateway/launcher.py:183`, `:504`), so that interpreter must be 3.10 or later |
| `/usr/bin/security` | absolute (`ai/config.py:26`, `:29`) | `ai/config.py:350-360`, `:413-422` | reading the two keychain items, once at each start, 30 s each (`ai/config.py:27`) |
| `<state>/bin/hera-factor` | absolute, in the state directory (`ai/factor.py:27`, `:127-131`) | `ai/factor.py:72` | hera's factor at `pair`, from John's terminal only, never from `serve` |
| `ykman` | bare name on `PATH` (`ai/factor.py:93`) | `ai/factor.py:99` | only where `factor = "yubikey"`; from John's terminal only (`README:112`) |
| `qrencode` | bare name on `PATH` | `ai/cli.py:271-284` | the pairing QR code; without it the link is printed and pairing goes on |

The approved router copy is the director's code, from the conductor repository, and runs as a child of the gateway with the gateway's environment. It calls `agent-deck` by bare name (`gateway/launcher.py:248`). What else it runs is in that repository and not in this one (Open questions, 11). The README expects the gateway's children to use ssh to hosts on the LAN (`README:200`).

The repository's plist therefore gives the agent this `PATH`, with the user's nix profile first, and a test pins it: `/etc/profiles/per-user/<user>/bin:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin` (`plist:9-10`, `gateway/tests/test_server.py:814-824`).

### 1.4 The layout the code requires

Three paths are computed from the package's own location:

| Constant | Value | Read at | Needed in production |
|---|---|---|---|
| `LAUNCHER` | `<dir that holds agent_inbox/>/launcher.py` | `ai/launch.py:11` | yes: every router call, discussion submit, transcript read and schema probe |
| `DEV_AGENT_DECK`, `DEV_AGENT_MAIL` | `<same dir>/devbin/agent-deck`, `.../devbin/agent-mail` | `ai/config.py:22`, `:25` | no: development only, and each runs `.venv/bin/python` beside it (`gateway/devbin/agent-deck`) |
| `_GATEWAY_DIR` | `<same dir>`, asked of git for its HEAD | `ai/health.py:96-106` | no, but see below |

So the installed tree is `gateway/` as it stands, at least `agent_inbox/` and `launcher.py` side by side. `launcher.py` is read by the conductor's interpreter, a different Python, so it must be a plain readable file and not only bytecode. That interpreter is given `-B` and writes no bytecode (`ai/launch.py:22-28`).

The health snapshot's `gateway.commit` is `git -C <that dir> rev-parse HEAD`, and is null when git cannot tell (`ai/health.py:100-106`). In a store path it will be null. The app decodes it as optional (`app/AgentInboxCore/Sources/AgentInboxCore/Wire/Health.swift:47-48`), so nothing breaks; Health simply names no gateway commit (Open questions, 7).

`dev-fleet ha` and `dev-fleet declare` reach outside `gateway/`, to `homeassistant/packages/agent_inbox.yaml` and `tools/inbox-declare` (`ai/devfleet/hapackage.py:24`, `ai/devfleet/fleet.py:108`). Both are development commands and need not work from the package.

### 1.5 Tests, if a check runs them

Three suites, none of which has a nix check today:

| Suite | Command the READMEs give | Needs |
|---|---|---|
| gateway | from `gateway/`: `python -m pytest -W error -q -m 'not hera'` (`README:19`) | Python 3.14 with aiohttp, cryptography, pytest, jinja2, PyYAML; `git` and a `python3` on `PATH` (`gateway/tests/test_builds.py:15-16`, `gateway/tests/test_devfleet.py:38`); loopback sockets (20 test files name `127.0.0.1`) |
| tools | from the root: `python3 -I -m unittest discover -s tools/tests -v` (`tools/README.md:251`) | standard library only; fake `tmux`, `ps`, `xcodebuild`, `xcrun`, `security` on a `PATH` of the tests' own; starts no tmux server (`tools/README.md:254`) |
| homeassistant | from the root: `python3 -I -m unittest discover -s homeassistant/tests -v` (`homeassistant/README.md`, "Tests") | PyYAML; jinja2 for six more tests |

pytest is configured with `pythonpath = ["."]` and `filterwarnings = ["error"]` (`gateway/pyproject.toml:12-15`): the package is imported from the source tree, and any warning fails a test, a deprecation in a newer aiohttp or cryptography included.

What must not run in a build sandbox, and how the suite already keeps it out:

- **Tests marked `hera`** (14 marks, in `test_devfleet.py`, `test_director_line.py`, `test_e2e.py`, `test_e2e_2d.py`, `test_e2e_dialog.py`, `test_e2e_fleet.py`, `test_e2e_handover.py`). They need tmux, the conductor's virtualenv on hera and `AGENT_INBOX_DIALOG_COMMIT`; two run the installed agent-deck, one of them reading hera's own listing (`README:15`, `README:24`). `-m 'not hera'` leaves them out.
- **Twenty-seven tests of `gateway/tests/test_devfleet.py` that are not marked `hera`**: seventeen gated by `needs_tmux` (`:91`, for example `:583-584`) and ten that take the `fleet_up` fixture (`:996-1004`, for example `:1117`). With `tmux` on `PATH` each brings the fixture fleet up on a tmux server of the test's own, under its temporary directory. They skip when `tmux` is absent, so keep `tmux` out of the check's `PATH`.
- **Tests that run the repository's wrappers.** Most skip when `gateway/.venv/bin/python` is absent, as it is in a sandbox (`gateway/tests/test_foundation.py:387`, `gateway/tests/test_devfleet.py:94`). Three in `gateway/tests/test_fake_mail.py` do not skip: in a tree without it they fail, on purpose, "as a `git archive` copy" (`:51-61`, `:63-66`, `:150-151`, `:169-170`). A check either gives the tree a `gateway/.venv/bin/python` that is its own interpreter ("make the venv, or link it"), which also lets the other wrapper tests run, or deselects those three.
- **One helper reads the production store** at `~/.local/share/agent-inbox`, read-only, and skips when there is none (`gateway/tests/helpers.py:681-702`). Give the check a `HOME` that is not John's.

Tests that need `swiftc` or `qrencode` skip without them (`gateway/tests/test_factor.py:411`, `gateway/tests/test_pairing.py:794`). `gateway/tests/test_server.py:814-824` and `tools/tests/test_launch_agent.py:17-31` pin the two plists in the repository key for key, so the nix unit is a second rendering of those values and the repository's files stay as they are.

## 2. The service

### 2.1 Kind and keys

A per-user LaunchAgent in the `gui/<uid>` domain, never a system daemon: the README installs it in `~/Library/LaunchAgents` and loads it with `launchctl bootstrap gui/$(id -u)` (`README:194-200`); it reads the login keychain (`README:82`) and everything it owns is under the user's home.

| Key | Value in the repository's plist | Read at |
|---|---|---|
| `Label` | `org.newartisans.agent-inbox` | `plist:20-21` |
| `ProgramArguments` | `/bin/sh -c "/bin/wait4path /nix/store && exec <wrapper> serve"` | `plist:24-29` |
| `RunAtLoad` | true | `plist:30-31` |
| `KeepAlive` | true, unconditional | `plist:18-19` |
| `ThrottleInterval` | 10 | `plist:36-37` |
| `ExitTimeOut` | 60 | `plist:16-17` |
| `ProcessType` | `Interactive` | `plist:22-23` |
| `WorkingDirectory` | the user's home | `plist:38-39` |
| `StandardOutPath`, `StandardErrorPath` | both `~/.local/share/agent-inbox/launchd.log`, as an absolute path | `plist:32-35` |
| `EnvironmentVariables` | `HOME`, `PATH` (section 1.3), `PYTHONNOUSERSITE=1`, `PYTHONUNBUFFERED=1` | `plist:5-15` |

The test pins exactly these keys "and nothing else" (`gateway/tests/test_server.py:814`). The README's words for the behaviour: the agent starts at once and at every login (`RunAtLoad`), and again whenever it stops, at most every 10 s (`README:200`). `ExitTimeOut` is 60 because a clean stop takes up to 47 s (`README:383`).

In production the gateway's code names no environment variable of its own. It depends on two: `PATH`, by which the bare names of section 1.3 are found, and `HOME`, through `Path.home()` and `expanduser` (`ai/config.py:124`, `:275`, `:285`; `ai/readers/declarations.py:211`). Its children inherit its whole environment (`ai/readers/run.py:49-53`), git without the `GIT_*` names (`ai/gitrepo.py:42`).

### 2.2 The listeners

Two TLS listeners, one on each of two IPv4 addresses of hera, the home LAN's and the WireGuard network's, and on no other address (`README:47`, `ai/api/app.py:211-226`). They come from `gateway.toml`:

| Key | Default | Rule | Read at |
|---|---|---|---|
| `lan`, `wg` | required | unicast IPv4, not `0.0.0.0`, not multicast | `ai/config.py:189-204`, `:280-281` |
| `port` | 7443 in production | 1 to 65535 | `ai/config.py:18`, `:257-259` |

There is no command-line flag and no environment variable for either. The file is read once, at the start (`README:140`). The certificate is the gateway's own, made at its first start (section 3). `POST /v1/ha/answer` and `/v1/ha/report` are served on the LAN listener alone (`README:240`).

A listener whose address hera does not hold yet, WireGuard's while its tunnel is down at login, is retried every 30 s while the other serves; a start at which neither can be bound fails at once and launchd starts it again 10 s later (`README:381`, `ai/server.py:114`, `ai/api/app.py:148-163`).

### 2.3 Starting, stopping, exit codes

| `serve` ends with | When | Read at |
|---|---|---|
| 0 | after SIGTERM or SIGINT, once it has wound down | `ai/cli.py:620-642`, `ai/server.py:121` |
| 1 | a start that failed or a fault while serving: the keychain would not give the tag key, neither address bound, the store is another environment's or another schema version's, a loop ended; also a second `serve` on the same state directory | `ai/cli.py:631-641`, `ai/server.py:126-146`, `ai/store.py:299-306` |
| 2 | `gateway.toml` missing, unreadable, not UTF-8, not TOML, or refused (an unlisted key, a wrong type, a half-written `ha_` set); or the state directory named is the other environment's | `ai/cli.py:107-145`, `README:42` |

With `KeepAlive` unconditional, launchd starts it again after every one of these, exit 0 included, 10 s apart. Each failed start writes `server.failed` with the fault's class to `gateway.log` and one sentence to stderr, which is `launchd.log` (`README:383`). An agent loaded before John has written `gateway.toml` therefore exits 2 every 10 s; with the file written and no tag key, it exits 1 every 10 s, and each try asks the keychain.

A stop is SIGTERM, which `launchctl bootout` sends. The gateway stops listening, ends the event streams within 2 s, gives requests 5 s and 5 s more, then its loops 35 s; what is still at work is cut off and settled from its owner's record at the next start (`README:383`, `ai/server.py:112-120`). One gateway serves a state directory at a time, by a lock on `serve.lock` (`README:377`, `ai/server.py:130-146`).

Every restart is visible to John: each hold still pending is dropped as `Not sent: gateway restarted`, and his devices find hera unreachable until it is back (`README:372`). An activation should restart the agent only when the unit or the package changed.

### 2.4 Health checks

No single command reports health. What exists:

| Check | What it tells | Side effects | Read at |
|---|---|---|---|
| `gateway.log` shows `server.started`, then `server.listening` for `lan` and for `wg` | the start recovered and both listeners are bound | none | `README:200`, `README:381` |
| `launchd.log` is empty | no failed start, no fault, no stray traceback | none | `README:200` |
| `lsof -nP -iTCP:7443 -sTCP:LISTEN` lists the two addresses | both listeners bound | none | `README:381` |
| `agent-inbox audit verify` | exit 0 and `ok <n> records`, or exit 1 and `broken at <seq>` | opens the store read-write, and so migrates it | `ai/cli.py:148-158` |
| `agent-inbox report` | the measurements, read-only | reads `gateway.toml`; opens the store read-only | `ai/cli.py:711-734` |
| the app's Health view | the health snapshot | needs a paired device | `README:311` |

For an activation, a failing line means: `server.failed` in `gateway.log` with a sentence in `launchd.log` is a start that will be retried every 10 s until its cause is removed, and the cause is nearly always John's to remove (the file, a keychain item, an address). `server.listener_failed` for `wg` alone is normal while the tunnel is down. Neither is a reason for activation to do anything but report.

## 3. Files and where they live

The production state directory is `~/.local/share/agent-inbox`, mode 0700 (`README:42`). The gateway makes it and sets its mode at each `serve` and each time it opens the store (`ai/config.py:298-301`, `ai/store.py:256-257`). The README makes it in step 1, before the agent is loaded in step 5 (`README:127`, `README:194-197`), and `tools/README.md:30` gives the reason for the refresh job: launchd opens a job's log whenever it starts the job, so the directory must exist first. Nothing in it may live in the nix store, and activation leaves every entry untouched. "Untouched" includes adding files: an extra entry in a router copy's directory is read as drift and pauses John's answers (`ai/routercopy.py:126-135`).

| Path under the state directory | Holds | Made by | Mode | Read at |
|---|---|---|---|---|
| `gateway.toml` | configuration, 20 keys | John, by hand (`README:124-134`); rewritten in place by `agent-inbox factor install` | as John made it; kept on rewrite | `ai/config.py:57-58`, `:320-347` |
| `inbox.sqlite3`, `-wal`, `-shm` | the item store, the paired devices, pairing codes, the audit chain, the approval records, notification nonces as hashes | the gateway | 0600 | `ai/store.py:238-263` |
| `tls/ca.key`, `tls/leaf.key`, `tls/ca.pem`, `tls/leaf.pem` | the TLS identity. Keys are made once and never replaced; a new leaf key means pairing every device again | the gateway, at its first `serve` or first `pair` | directory 0700, files 0600 | `ai/tlsid.py:12-13`, `:68-102` |
| `router/<commit>/director/` | the approved copy of the director's modules, from git objects | `approve-router`, or an approval from the phone | directories 0700, files 0600 | `ai/routercopy.py:100-123` |
| `bin/hera-factor` | the pairing factor's helper; runs only while its SHA-256 equals `factor_helper_sha256` in `gateway.toml` | `agent-inbox factor install` | directory and file 0700 | `ai/factor.py:116-124`, `README:92` |
| `WRITES-DISABLED` | the kill switch: anything at this path refuses every write | `agent-inbox disable`, or John's `touch` | 0600 | `ai/limits.py:171-181`, `:317-330`, `README:232` |
| `serve.lock` | the one-gateway lock | the gateway | 0600 | `ai/server.py:130-146` |
| `gateway.log`, `gateway.log.1` to `.5` | the gateway's log, rotated at 10 MiB, ids and hashes only | the gateway | not set by the code | `ai/logrule.py:15-16`, `:80-89` |
| `launchd.log` | the agent's stdout and stderr; rotated by nothing | launchd | not set by the code | `plist:32-35` |
| `builds/approved.json` | the app commit John approved | the gateway | 0600 | `ai/builds.py:10`, `:116-118` |
| `refresh/request.json`, `refresh/results/`, `refresh/results/done/` | requests to the refresh script and its results | the gateway and the script | 0600 | `ai/builds.py:10-11`, `:275-277` |
| `refresh/devices.json` | John's devices and the signing team's id | John, by hand | his | `tools/README.md:17`, `:37-57` |
| `refresh/installs.json`, `refresh/run.lock`, `refresh/work/`, `refresh/launchd.log` | the refresh script's own | the script and launchd | 0600, 0700 | `tools/README.md:12-22` |

Outside the state directory:

| Path | Holds | Made by | Read at |
|---|---|---|---|
| `~/.local/state/agent-inbox/declarations/` | the spool of declared questions; the gateway reads each record and unlinks it | `inbox-declare`, mode 0700, records 0600 | `ai/readers/declarations.py:206-212`, `tools/README.md:227` |
| the login keychain | two generic-password items (below) | John | `README:142-148`, `README:279-285` |
| `conductor_dir`, default `~/.local/share/agent-deck/conductor` | John's conductor repository: its git objects, `director/` with the live stores, each `*-steward` directory, `venv/bin/python3` | not this project's | `ai/config.py:275`, `:284`; `ai/launch.py:14-19`; `ai/readers/stewards.py:520` |
| `app_repo`, default `/Users/<user>/src/sys/agent-inbox` | a git checkout of this repository, read for its objects by `approve-build` and the build review | John | `ai/config.py:285`, `ai/builds.py:136-143` |

`app_repo` keeps the checkout on hera in use after packaging: the gateway reads the app's commits from it, and the refresh script builds from it (section 9).

### Secrets

Two values are secrets, and the gateway takes each from the login keychain only, by running `/usr/bin/security find-generic-password -s <service> -w` once at each start. There is no file path, no environment variable and no `gateway.toml` key for either in production (`ai/config.py:374-379`, `:443-450`).

| Secret | Keychain service | Form | When read | Read at |
|---|---|---|---|---|
| the tag key | `agent-inbox-tag-key` | 32 bytes in base64. Made once and kept: it names every item's tag | every start | `README:82`, `README:142-148`, `ai/config.py:26` |
| the Home Assistant webhook's address | `agent-inbox-ha-webhook` | a URL whose last path segment is a bearer secret | only while `gateway.toml` holds the five `ha_` keys | `README:279-285`, `ai/config.py:29`, `:443-450` |

John makes each item himself with `security add-generic-password ... -T /usr/bin/security`, the second at a prompt so that it enters no shell history (`README:145`, `README:282-285`). `/usr/bin/security` is on each item's access list on purpose: "an access list naming the venv's interpreter breaks whenever its nix store path changes" (`docs/superpowers/specs/2026-11-07-agent-inbox-design.md:1558`). So a new store path for the interpreter does not disturb the keychain reads.

So nix-config's secret mechanism has nothing to deliver to this service as the code stands (Open questions, 2). Never write either value as a literal, into the unit, the store or `gateway.toml`.

The private keys under `tls/` and the store are secret material by their nature and are covered by "never in the store, never touched".

`gateway.toml` holds no secret by the project's own account: the webhook's address is kept out of it because it is one, and `ha_secret_sha256` is "the hash and never the secret" (`README:59`, `README:66`). It does hold John's private values: hera's two addresses, Home Assistant's address and user id, device ids. Whether those may sit in the world-readable store or in the nix-config repository is John's to say (Open questions, 1).

## 4. What stays John's own act

The README is explicit that these are his alone, at hera itself: "no plan and no session takes one for him" (`README:122`). Activation may install the package and the unit and may restart the agent. It must never do any of the following, and must never reach his keychain, his devices, his Home Assistant or the conductor.

| Act | Why it cannot be automated | Read at |
|---|---|---|
| `agent-inbox approve-router <commit>` | interactive; approves the director's code that types into his sessions. It comes only after the director has reviewed and rebased the commit, John has given his word, and the director has fast-forwarded the conductor's main and reloaded the bridge and the heartbeat together. Approved before the reload, a commit that adds a table reads as drift and pauses answers. Until the first approval every write path stays paused | `README:152-192` |
| `agent-inbox pair`, `revoke`, and approving a second device | asks hera's factor twice and a comparison code at the terminal | `README:202-222` |
| the two keychain items | his secrets, typed by him | `README:142-148`, `README:279-285` |
| building and installing `hera-factor`, and its first check at the keyboard | records a hash in `gateway.toml`; the check needs him and his Watch | `README:92-108`, `README:150` |
| everything of Home Assistant: the six by-hand tests, the package, the five `ha_` keys, turning the notifier on or off | "Everything in this section is John's own act" | `README:242-261`, `README:307-312` |
| `agent-inbox approve-build`, and `refresh/devices.json` | approves what is installed on his devices | `tools/README.md:37-57`, `:84-92` |
| `agent-inbox disable` and `enable` | the kill switch is the terminal's alone | `README:232`, `README:354` |
| the first start | he watches hera's screen for a keychain, firewall or Local Network prompt, answers it, and restarts until a start asks nothing | `README:200` |

The README also says the agent "is loaded with `launchctl` by him alone" (`README:122`), and since f380706 it opens that section by saying that on hera the service is to come from nix-config, as this brief sets out. Under nix-config the activation loads it instead, which is what John's decision of 2026-11-16 changes. To keep the first start his, the simplest shape is a unit that is off until he enables it and switches himself, at hera's screen, after steps 1 to 3 of the README's setup (`gateway.toml`, the tag key, the factor: `README:124-150`). This is a recommendation, not something the repository says (Open questions, 9).

## 5. inbox-declare

`tools/inbox-declare` is one file of Python, standard library only, with the first line `#!/usr/bin/env python3` and no `.py` (`tools/inbox-declare:1`, `tools/README.md:9`). The existing packaging text is one sentence, which this brief does not change: it "runs from the checkout ... under the `python3` of the host's `PATH`, Python 3.9 or later, until nix-config packages it onto the hosts, which is John's word" (`tools/README.md:196`). The design gives the same owner: "its packaging onto the hosts is nix-config's, on his word" (`docs/superpowers/specs/2026-11-07-agent-inbox-design.md:1048`).

What it needs:

| Need | Detail | Read at |
|---|---|---|
| name on `PATH` | `inbox-declare`, as the fleet's instructions call it by bare name | `docs/fleet-question-instructions.md:7` |
| Python | 3.9 or later, standard library only | `tools/README.md:196` |
| `tmux` and `ps` | found on the caller's `PATH`, each given 10 s; it runs `tmux list-panes -a` and `ps -A` with the caller's own environment, so that tmux reaches the server the session lives in | `tools/inbox-declare:38-39`, `tools/README.md:223` |
| a writable home | the spool is `~/.local/state/agent-inbox/declarations/` in the caller's home, made 0700, records 0600; no absolute home is exit 4 | `tools/README.md:227-229` |
| nothing else | no network, no gateway, no configuration | `tools/README.md:196` |

A wrapper should add nothing to the environment and should not put a `tmux` of its own ahead of the session's. The second half of that is inference from the line above, not a sentence of the repository.

`AGENT_INBOX_DECLARE_DIR` moves the spool and is "the development fleet's and the tests' alone" (`tools/README.md:227`). The package must not set it.

Where it must be: on hera, for the account that runs both the sessions and the gateway, since the gateway reads the spool in its own home (`ai/readers/declarations.py:206-212`). On every other host it is optional today: "The gateway reads hera's spool only. A remote host's is read by nobody yet, so a remote session's record waits unread and changes nothing" (`tools/README.md:231`), and nothing removes those files. The instruction that names it is written for a host without it: "If the command is missing or fails, ask all the same" (`docs/fleet-question-instructions.md:7`). Which hosts get it is John's word (Open questions, 5).

Two more things are nix-config's and are already recorded in the repository:

- The two paragraphs for the fleet's instructions, F1a and F1b, word for word, are `docs/fleet-question-instructions.md:5` and `:7`. "John hands them to nix-config ... nothing in this repository places them" (`docs/fleet-question-instructions.md:3`). A test holds the file to the contracts' text (`tools/tests/test_fleet_instructions.py`).
- "A harness that denies writes outside its project makes every declaration exit 4 ... Whether to allow `~/.local/state/agent-inbox/` in each harness's settings is nix-config's and John's" (`docs/superpowers/plans/2026-11-13-inbox-declare.md:1213`).

`inbox-declare --help` prints the flags, exits 0, asks tmux nothing and writes nothing (`tools/README.md:209`). It is the one safe smoke test of the packaged tool.

## 6. Upgrade and rollback

**The store migrates itself, forward only.** `inbox.sqlite3` records `meta.schema_version`; this code reads version 9 (`ai/store.py:25`). The first command that opens a store of version 1 to 8 read-write brings it to 9, step by step, in one transaction, keeping its rows (`ai/store.py:270-296`). There is no step back. A build whose version differs from the store's refuses it: `the store has schema version N; this gateway reads version M` (`ai/store.py:303-306`), before it writes anything of its own.

So:

- An upgrade needs nothing from activation. The new build migrates at its first start.
- A downgrade is refused, not destructive. Rolling nix-config back to a generation whose gateway reads a lower version leaves the agent failing every 10 s with `server.failed`, and John's devices find hera unreachable, until a build of the store's version or later runs again.
- To be able to go back, the README's rule is to copy `inbox.sqlite3` aside before the new build first opens it, with the gateway stopped, together with `inbox.sqlite3-wal` and `inbox.sqlite3-shm` where they stand; "what the gateway then does is not in that copy" (`README:364`). That copy is John's act or needs his word: it is his state.
- Every command that opens the store read-write migrates it, not `serve` alone: `pair`, `revoke`, `devices`, `disable`, `enable`, `approve-router`, `approve-build`, `audit verify` (`ai/cli.py:152`, `:197`, `:303`, `:333`, `:407`, `:482`). `report` and `noise` open it read-only (`ai/cli.py:704`, `:724`). Once the package is live, the checkout's `gateway/bin/agent-inbox` at a newer commit, run against the production state directory, would migrate the store past what the packaged gateway reads.

The store also records the environment that made it, and refuses the other's (`ai/store.py:250-254`, `:299-302`).

**What a version change must preserve:** the whole state directory, the spool, the two keychain items, and `gateway.toml`. The README says the same of a stop: it "leaves the state directory as it is: the store, the paired devices, the approved router copy and the TLS identity" (`README:358`).

**Stopping cleanly, and so that it stays stopped** (`README:350-358`), in this order:

1. `agent-inbox disable`: the kill switch, which lasts across restarts and reads no `gateway.toml`.
2. `launchctl bootout gui/$(id -u)/org.newartisans.agent-inbox`: SIGTERM, and launchd forgets the agent until the next login.
3. `launchctl disable gui/$(id -u)/org.newartisans.agent-inbox`, or removing the plist, so that a login does not load it again.

Under nix-config, step 3's lasting form is the unit turned off, since a managed plist comes back at the next activation. Step 1 is John's (section 4). One rollback has an order of its own, the handover's, and for it the gateway must be stopped first and stay stopped: `README:362`, and "Rolling back the handover" in the conductor repository's `docs/DIRECT-THREADS.md`.

The package has no version to compare: `gateway/pyproject.toml:3` says `0.1.0`, the tool has no `--version` flag (`ai/cli.py:77-96`), and the repository has no tags.

## 7. Source and the flake input

The repository is on GitHub: `https://github.com/jwiegley/agent-inbox`, which John reaches over SSH as `git@github.com:jwiegley/agent-inbox.git`. It is public and, as this is written on 2026-11-16, empty: nothing is pushed, and the first push waits for John's word. That is John's statement, relayed by the coordinator; the checkout this was read from has no remote configured. The tip of main carries a good signature, and there are no tags, so the input pins a commit.

The tree at 13bd448 holds no `flake.nix`, no `default.nix`, no `shell.nix`, no lock file of any kind for Python, no `requirements.txt`, no `setup.py` and no `Makefile`. So the input is a plain source tree:

```nix
inputs.agent-inbox = {
  url = "github:jwiegley/agent-inbox";
  flake = false;
};
```

with the commit held in `flake.lock`, or written into the URL as `github:jwiegley/agent-inbox/<40 hex>`. Which commit comes first is open (Open questions, 8). What this kind of input means here:

- A public repository needs no credential on any host that fetches it. Were it made private, the `github:` fetch would need a token in nix's `access-tokens` on each such host, or the input would become `git+ssh://git@github.com/jwiegley/agent-inbox.git`, which needs John's SSH key at every fetch.
- The fetch is a tarball of the tree, with no `.git` in it. `gateway.commit` stays null (section 1.4), though the input's `rev` is there for a derivation to use (Open questions, 7).
- The fetch checks no signature. That the pinned commit is one of John's signed commits on main is checked in a clone before its id is written into the lock.
- `inbox-declare` goes to hosts where the gateway does not (section 5), so every host that builds it fetches the same input.

A derivation has to do all of this itself:

1. Take `gateway/agent_inbox/` and `gateway/launcher.py`, kept side by side (section 1.4). Do not build a wheel: nothing declares how.
2. Provide a Python 3.14 or later with aiohttp and cryptography.
3. Write a wrapper `agent-inbox` equal to `exec <python> -P -m agent_inbox "$@"` with that directory on the module path (section 1.1). Do not hard-wire a `PATH` that hides the user's profile from the gateway's children (section 1.3).
4. Install `tools/inbox-declare` as `inbox-declare`, with an interpreter of 3.9 or later, as its own output or package, since it goes to hosts where the gateway does not (section 5).
5. Leave out `gateway/.venv`, `gateway/tests`, `app/` and `homeassistant/`. `gateway/devbin/` may come along or not; it works only from a checkout (section 8).
6. Render the LaunchAgent from the values of section 2.1, with the wrapper's store path in place of the checkout's.

`gateway/factor/hera_factor.swift` is built with `swiftc -O` and installed by John (`README:92-96`); whether a derivation builds it is open (Open questions, 3).

## 8. Keeping clear of the development gateway

The development gateway stays outside nix: it is run from the checkout, in terminals, as `gateway/bin/agent-inbox --env dev ...` (`README:385-402`). The code already keeps the two apart; the unit only has to not undo it.

| | Production | Development | Read at |
|---|---|---|---|
| state directory | `~/.local/share/agent-inbox` | `~/.local/share/agent-inbox-dev` | `ai/config.py:19` |
| port | 7443 | 7444; the fake Home Assistant on 7445 | `ai/config.py:18`, `ai/devfleet/fakeha.py:58` |
| addresses | hera's LAN and WireGuard addresses | `127.0.0.1` for both | `README:68-80` |
| launchd label | `org.newartisans.agent-inbox` | none: no plist exists for it | `plist:20-21` |
| tag key | login keychain | `tag.key` in its state directory | `ai/config.py:374-379` |
| agent-deck, agent-mail | from `gateway.toml` or `PATH` | always `gateway/devbin/`'s stand-ins, whatever the file says | `ai/config.py:263-273` |
| tmux | the agent's environment, left as it is | children get `TMUX_TMPDIR=<state>/tmux` and an empty `TMUX` | `ai/launch.py:31-40` |
| spool | `~/.local/state/agent-inbox/declarations` | `<state>/declarations` | `ai/readers/declarations.py:206-212` |
| factor | `localauth` or `yubikey`; `none` is refused | always `none` | `ai/config.py:263-271` |

The guards behind the table: either environment given the other's own state directory is refused before anything is read or made (`ai/config.py:69-83`); a store remembers its environment and refuses the other (`ai/store.py:299-302`); each state directory has its own `serve.lock` (`ai/server.py:130-146`); and the launcher refuses its six development subcommands on the live conductor's data (`gateway/launcher.py:486-501`).

What the unit must not do: pass `--env` or `--state-dir`; set `port` to 7444 or 7445; set `TMUX`, `TMUX_TMPDIR`, `AGENT_INBOX_STATE` or `AGENT_INBOX_DECLARE_DIR`; or use a second label for anything.

The packaged `agent-inbox` on `PATH` does not shadow the development wrapper, which "is on no `PATH`" and is always called by its path (`tools/README.md:90`). `agent-inbox --env dev` from the package would not work and need not: the stand-ins it would run look for `.venv` beside themselves (`gateway/devbin/agent-deck`).

## 9. Beside the gateway: the refresh LaunchAgent

Not asked of this brief, but it shares the state directory, so the unit's author should know it exists. `tools/com.newartisans.agent-inbox.refresh.plist`, label `com.newartisans.agent-inbox.refresh`, runs `/etc/profiles/per-user/<user>/bin/python3 -I <checkout>/tools/agent_inbox_refresh.py --repo <checkout> --state-dir ~/.local/share/agent-inbox` with a pinned Xcode, nightly at 03:30 and whenever `refresh/request.json` changes; `LimitLoadToSessionType` is `Aqua`, `RunAtLoad` is false, and its `PATH` is `/usr/bin:/bin:/usr/sbin:/sbin` (`tools/README.md:3-22`, `:149-153`; `tools/tests/test_launch_agent.py:17-31`). It signs with John's keychain, never runs as root or over SSH, and "launchd runs the copy in the checkout's working tree" (`tools/README.md:159`). Its install is John's one-time setup (`tools/README.md:24-94`). Whether nix-config takes it over is open (Open questions, 6).

## 10. Checklist: after a build, before John switches

No step here touches a live session, the keychain, a device, the conductor or the production state directory.

1. The package builds. Its tree holds `agent_inbox/` and `launcher.py` in one directory, and `launcher.py` is a readable source file.
2. `agent-inbox --help` exits 0 and prints text that begins `usage: agent-inbox`. Arguments are parsed before any state is looked at (`ai/cli.py:107`), and the import pulls in aiohttp and cryptography, so this also proves both are present.
3. `agent-inbox --state-dir "$(mktemp -d)" devices` exits 2 with `agent-inbox: no store at ...`. That command reads no `gateway.toml` and makes no store where there is none (`ai/cli.py:318-337`).
4. `inbox-declare --help` exits 0 (`tools/README.md:209`).
5. With the package's interpreter: `import zoneinfo; zoneinfo.ZoneInfo("America/Los_Angeles")` succeeds, and `sqlite3.connect(":memory:").execute("select json_valid('{}')")` succeeds.
6. The rendered plist, read as a file and not loaded, has the label, the keys and the values of section 2.1, the user's profile on `PATH`, and no `--env` or `--state-dir`.
7. Nothing in the result contains a secret, an address, a device id or a team id: search the plist and the closure's own files.
8. If a check runs tests: `-m 'not hera'`, no `tmux` on `PATH`, a temporary `HOME`, loopback allowed, and the three tests of `test_fake_mail.py` provided for (section 1.5).
9. The unit is off by default, or John has said otherwise.
10. Do not run: `serve`; any other subcommand against the default state directory (section 6); `launchctl` in any form; `security`.

After John's own switch, the read-only signs of a good start are the first three rows of section 2.4.

## Open questions

1. Is `gateway.toml` left as John's hand-made file, which activation never writes, or rendered by nix-config? The README has him write it by hand (`README:124-134`). Against rendering: `agent-inbox factor install` rewrites the file in place through a temporary file and a rename (`ai/config.py:320-347`), which would replace a link into the store with a regular file; and its values are private. The repository does not say.
2. Are the two keychain items to stay John's manual act? The gateway has no other input for either secret in production (`ai/config.py:374-379`, `:443-450`). Delivering them through nix-config's secret mechanism would need a change to this repository's code first.
3. Is `hera-factor` built by John with `swiftc` from the checkout, as `README:95` has it, or by a derivation? Either way `agent-inbox factor install` must copy it and record its hash, which is his act.
4. Which versions of aiohttp and cryptography did hera's suite last pass with? The repository records none.
5. Which hosts and accounts get `inbox-declare` beyond hera, given that only hera's spool is read (`tools/README.md:231`)? And does each harness's sandbox allow writes to `~/.local/state/agent-inbox/` (`docs/superpowers/plans/2026-11-13-inbox-declare.md:1213`)?
6. Is the refresh LaunchAgent (section 9) to be packaged too, or left as John installed it?
7. Should the package carry its source commit, so that Health can name it? As written, `gateway.commit` can only come from git in the code's own directory (`ai/health.py:96-106`) and will be null from the store.
8. Which commit is pinned first? It is to be the first main that John pushes to GitHub, named in the mail to the nix session. Nothing is pushed yet.
9. How is the first start kept John's own once activation loads the agent? `README:122` has him load it with `launchctl` himself; section 4 recommends a unit that is off until he enables it.
10. If John chooses the "https, verified" transport for the webhook, which certificate authorities does the packaged interpreter load under launchd? The code calls `ssl.create_default_context()` with no file (`ai/notify/webhook.py:86-96`), and the README leaves the check to him (`README:292`). The pinned transport does not depend on it.
11. What programs does the director's router copy run by name, beyond `agent-deck` (`gateway/launcher.py:248`)? That code is in the conductor repository. The only statement here is the `PATH` of the repository's plist.
12. Does macOS ask again, for the firewall or for Local Network, when the interpreter's store path changes? The README covers the first start only (`README:200`). If it does, each such switch needs John at hera's screen.
13. Does the checkout stay at `app_repo`'s default path on hera? The gateway and the refresh script both read it (`ai/config.py:285`, `tools/README.md:157`).
14. Not verified: that the `not hera` suite passes in a nix sandbox, or under the versions of aiohttp and cryptography that nixpkgs gives.

## Where the README and the code disagreed

Three places, found at 13bd448 and corrected on this branch in commit f380706, each within its own line of `gateway/README.md`, so that the line references above still hold:

1. **Schema version.** `README:364` described this build's one-way step as version 6 to 7 and quoted the refusal as `this gateway reads version 6` of a version 7 store. The code reads version 9 and has steps to 8 and to 9 as well (`ai/store.py:25`, `:293-296`). The paragraph now names all three steps and quotes the refusal with the store at version 9.
2. **Which tests need tmux.** `README:19` called `-m 'not hera'` "everything but the fixture fleet". Twenty-seven tests in `gateway/tests/test_devfleet.py` carry no `hera` mark and bring the fixture fleet up on a tmux server of the test's own whenever `tmux` is on `PATH`: seventeen by `needs_tmux` (`:91`, `:583-584`) and ten through the `fleet_up` fixture (`:996-1004`). The row now says so, and that they skip with tmux off the `PATH`. `gateway/pyproject.toml:17` describes the `hera` marker alone, is true of it, and is unchanged.
3. **The wrapper's command.** `README:30` said `bin/agent-inbox` runs `python -m agent_inbox`; it runs `python -P -m agent_inbox` (`gateway/bin/agent-inbox:4`). Corrected.

Two more that are not README against code, and stand:

- The contracts' example shows `gateway.commit` as 40 hex (`docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md:2470`); the code and the app both allow null (section 1.4).
- `README:122` has John load the agent with `launchctl` himself; his decision of 2026-11-16 has nix-config's activation do it (section 4). The manual steps are left as they are, and the section now opens with a sentence that points here.
