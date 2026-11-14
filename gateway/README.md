# The agent inbox gateway

The service on hera that turns the fleet's questions, chats and notices into one signed, synced item stream for John's iPhone and iPad, and carries his answers back only through the router's and the discussion store's fail-closed paths. It is one asyncio and aiohttp process on Python 3.14. The design and the wire contracts are under `docs/superpowers/specs/` at the repository's root, and the plans under `docs/superpowers/plans/`.

## Set up and test

From this directory:

```sh
python3 -m venv .venv
.venv/bin/pip install aiohttp cryptography pytest jinja2 pyyaml
.venv/bin/python -m pytest
```

Nothing else is installed, and the package is not installed either: pytest's `pythonpath = ["."]` finds `agent_inbox`. jinja2 and PyYAML are for `dev-fleet ha` and the tests that render the Home Assistant package (contracts C4.6), and production imports neither. Tests marked `hera` need tmux and the conductor venv on hera; those marked `needs_r1r2` need R1 and R2 in the approved router copy, and those marked `needs_r6r8` one of R6, R8's one-time answers and R8's No, then chat, each test naming its own. `-m "not hera"` leaves the hera tests out; run them with `env -u TMUX`, so that the fixture fleet's tmux is its own. Two of them, in `tests/test_e2e.py`, run the agent-deck that hera has installed: one in a profile of the test's own, with no session in it, and one that reads hera's own listing and the stewards' `meta.json`, writing nothing.

| What | Run |
|---|---|
| Everything but the fixture fleet | `.venv/bin/python -m pytest -W error -q -m 'not hera'` |
| The fixture fleet's tests | `env -u TMUX .venv/bin/python -m pytest -W error -q -m hera` |
| Every dialog path, the dashboard and the last phase's paths, end to end on the fixture fleet, on the director's commit `<id>` | `AGENT_INBOX_DIALOG_COMMIT=<id> env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_e2e_dialog.py tests/test_e2e_fleet.py tests/test_e2e_2d.py` |

The dialog's end-to-end tests skip while `AGENT_INBOX_DIALOG_COMMIT` is unset, and so do the dashboard's, in `tests/test_e2e_fleet.py`, and the last phase's, in `tests/test_e2e_2d.py`: a menu answered in its pane, the steward's record, and a declared question accepted and answered, decorating a menu's card, left behind by its session, and notified as a chat. Neither file needs more than R1 and R2's commit. They approve that commit, by its full id, from the conductor's git objects into a store of the test's own, bring the fixture fleet up and read the copy's capabilities again; each of those marked `needs_r6r8` skips while the copy lacks the capability it names (C8.9): `r6` for Reply and Chat on a menu, `r8` for a permission dialog's Yes and No, `no_then_chat` for No, then chat. R1 and R2's commit, `38a1822cd22d4762d20dd04d98e71a5d5d1d2a85`, runs the direct route's paths, a bound chat through the worker's stand-in, the steward's answer and the missed menu; a commit that carries R6 and R8 runs them all, save that one whose `APP_OPS` lacks `no-then-chat`, as the director's landing candidate, skips the No, then chat tests. Each path ends by checking that the fleet's director stores hold nothing bound for Discord: no published question, no queued post, no discussion with a thread.

## The command-line tool

`bin/agent-inbox` runs `python -m agent_inbox` in the venv, from any directory:

```sh
bin/agent-inbox [--env {prod,dev}] [--state-dir PATH] COMMAND ...
```

`--env` chooses the gateway, `prod` by default and `dev` for the development gateway; `--state-dir` replaces that gateway's state directory. Both come before the command. `--help` lists the commands there are.

`agent-inbox report` prints the measurements of the last `--days` days, 14 unless given, from the store alone and read-only: counts and times, never an item's text or a session's title, as lines or, with `--json`, as one line of JSON. Its last line is the decision-89 signal's (the contracts' C8.11), `Steward lines: {lines} from {stewards} stewards · missed {missed} · paged twice {paged_twice} · undecided {undecided}`, and the JSON's section `steward_lines` holds the same five counts. It counts the question lines of the stewards that have read S1 (`Text version: 2`) which the gateway first read, in those days, in an open record of `questions/` no more than 120 s old: `missed` is a line that no pass had paged 600 s after that first read, once a pass begun since had read the steward's own session cleanly; `paged twice` one whose pages came under two dedupe keys or more; `undecided` one with no page that is not yet judged. A line judged missed stays so, whatever is paged later; and since the gateway forgets at a restart which lines it met too late to count, a line paged before it looked, whose record is written again afterwards, can be counted then and judged `missed` once. The counts are evidence for John and nothing else: no notice, no item and no health field comes of them, and the store keeps each line's SHA-256 and never its text.

## State and `gateway.toml`

Each gateway keeps its state in a directory of mode 0700: `~/.local/share/agent-inbox` in production and `~/.local/share/agent-inbox-dev` in development. Its configuration is the file `gateway.toml` in that directory. A key with a value of the wrong type is refused, as is anything but two unicast IPv4 addresses for `lan` and `wg`, and so is a key that is not listed, by its name: a misspelt `positron_hosts` stops the gateway and the command, rather than leaving the list empty. The command says what it refused on one line and exits 2, and so it does for a `gateway.toml` that is missing, cannot be read, or is not UTF-8 or not TOML, naming the file; `serve` first writes `server.failed`, with the error's class, to `gateway.log`, where the log can be opened. `disable` and `enable` read no `gateway.toml` at all: the kill switch is the state directory's, which `--env` and `--state-dir` name alone, so that a file mistyped never stands in the way of the stop. The store, `inbox.sqlite3`, keeps the environment that made it. Given the other environment's own state directory, `~/.local/share/agent-inbox` with `--env dev` or `~/.local/share/agent-inbox-dev` with `--env prod`, by whatever name, every command is refused in one line on stderr, exit 2, before it reads `gateway.toml` or makes anything. Given another directory whose store the other environment made, a command is refused in one line, exit 2, once it opens the store and before it acts, save three: `serve` takes `serve.lock` and checks the store at once, before it makes or reads its TLS identity and its tag key, and so writes `server.failed` to `gateway.log` and exits 1; `disable` sets the switch first, as it always does, and then says that its record could not be written, exit 1; and `enable` cannot record the clearing, and leaves the switch on, exit 1. So `--env dev` never pairs a device with development's rules into production's roster, nor does `--env prod` serve the development gateway's devices.

| Key | Default | Meaning |
|---|---|---|
| `name` | `"hera"` | the gateway's name, which the phone shows |
| `lan`, `wg` | required | hera's address on the home network and on the WireGuard network, the only two the listeners bind, each on its own (below, "Serving"): IPv4, neither `0.0.0.0` nor multicast; one address named for both is bound once |
| `port` | 7443 in production, 7444 in development | the listeners' port |
| `tz` | `"America/Los_Angeles"` | the zone in which refusal lines compose their times |
| `positron_hosts` | `[]` | hosts whose sessions are Positron work whatever their group |
| `factor` | `"localauth"` in production | the pairing factor, `localauth` or `yubikey`. Development always uses `none`, whatever the file says, and production refuses `none` |
| `factor_helper_sha256` | none | the SHA-256 of `bin/hera-factor`, in lowercase hex, which `agent-inbox factor install` writes. `localauth` runs the helper only while it matches |
| `conductor_dir` | `"~/.local/share/agent-deck/conductor"` | John's conductor repository |
| `app_repo` | `"/Users/johnw/src/sys/agent-inbox"` | the repository the app is built from |
| `agent_deck` | `"agent-deck"` | the agent-deck command, in production. Development always runs `gateway/devbin/agent-deck`, the fixture fleet's stand-in, whatever the file says |
| `agent_mail` | `"agent-mail"` | the agent-mail command, in production; the gateway runs `channels` and `doctor` of it and nothing else. Development always runs `gateway/devbin/agent-mail`, the fixture fleet's stand-in |
| `remote_delivery_proven` | `false` | stays false until the supervised deliveries to andoria-08 of the design's §7.4 step 7 pass |
| `ha_host` | none | Home Assistant's IPv4 address on the home LAN: the one source address from which an answer to a notification is taken |
| `ha_secret_sha256` | none | the SHA-256 of Home Assistant's secret, 64 characters of lowercase hex. The gateway keeps the hash and never the secret |
| `ha_user_id` | none | John's Home Assistant user id: 1 to 64 characters of `A-Z`, `a-z`, `0-9`, `_` and `-` |
| `ha_watch_id` | none | the Watch's `sourceDeviceID`: at most 64 characters, none of them a control character; the empty string where no Watch is told apart |
| `ha_iphone` | none | the device id that John's iPhone has in the roster |
| `ha_webhook_pin` | none | optional: the SHA-256 of the SubjectPublicKeyInfo of Home Assistant's certificate, 64 characters of lowercase hex, formed as the app's pin of hera is |
| `ha_webhook_http` | `false` | optional, `true` or `false`: `true` says in so many words that the webhook is called over plain `http` |

The seven `ha_` keys are for notifications through Home Assistant. The first five are the notifier's configuration, and they are set together or not at all. With none of the seven, the notifier is off. With some of the five and not all, with one of the two options and not the five, or with a value out of its form, `gateway.toml` is refused as it is for a key it does not list, and the line names the key: a half-written configuration never runs. The webhook's address is not a key, since the id in it is a secret: the section "Notifications through Home Assistant" says where it goes.

The smallest file:

```toml
lan = "192.168.1.20"
wg = "10.6.0.1"
```

The development gateway's, for the Simulator, which reaches it at `127.0.0.1:7444`, names hera's loopback address for both, which its listener binds once:

```toml
lan = "127.0.0.1"
wg = "127.0.0.1"
```

The production tag key is read from the login keychain, once, at start: `/usr/bin/security find-generic-password -s agent-inbox-tag-key -w` must print 32 bytes in base64. The development gateway keeps its own in `tag.key` in its state directory, made when it is absent.

## Hera's factor

Pairing a device asks for a factor, and so does the terminal's confirmation of its comparison code: Touch ID or an Apple Watch approval, or a touch on a YubiKey, which takes a person at hera. In production `factor` in `gateway.toml` chooses it, `localauth` or `yubikey`. The development gateway asks for none.

What the gateway checks is a program's answer: the helper's exit status, or what `ykman` prints. So the factor proves that John is at hera only while hera is honest. A hostile process of John's can replace the helper, or put a `ykman` of its own first on the PATH, as it can take the gateway's TLS key, its store and the router copy (the design's §13.12 and §14.4). One thing narrows this for `localauth`: the helper runs only while its SHA-256 is the one `agent-inbox factor install` recorded in `gateway.toml`. A helper replaced by a program that does not know of the record is refused unrun, said on stderr, and recorded in the audit as `factor-mismatch`, with the SHA-256 of the helper found and of the one recorded; a program that rewrites the record too is not stopped.

### Touch ID or the Apple Watch (`localauth`)

`localauth` runs `hera-factor` from the state directory's `bin/`. The helper asks LocalAuthentication for Touch ID or an Apple Watch approval and shows no password button, so no password can stand in. It exits 0 when John approves and 1 for anything else, and he has two minutes. Build it from the repository's root, then install it: `agent-inbox factor install` copies it to the state directory's `bin/`, mode 0700, and records its SHA-256 in `gateway.toml`, which must already be there (above):

```sh
swiftc -O gateway/factor/hera_factor.swift -o "${TMPDIR:-/tmp}/hera-factor" && gateway/bin/agent-inbox factor install "${TMPDIR:-/tmp}/hera-factor"
```

Install it again after every build. Until the recorded SHA-256 matches the helper, pairing asks for nothing and says that the helper does not match.

Then check it, with John at the keyboard:

```sh
~/.local/share/agent-inbox/bin/hera-factor "Test the agent inbox factor"; echo "exit $?"
```

Touch ID or the Watch is asked. The exit is 0 after an approval and 1 after Cancel, or at once when nothing can be asked, with the system's reason on stderr.

**What hera offers.** hera is a Mac Studio, which has no Touch ID reader of its own. On 2026-11-08 the check above, run from a background session, exited 1 at once, saying `Biometric accessory is not paired.`, so no Touch ID keyboard is paired, and `canEvaluatePolicy` for a companion device alone answered `No companion device was discovered.`, so no Watch was found from there. John's decision of 2026-11-08 is that hera's factor is `localauth`, so its `gateway.toml` says `factor = "localauth"`, and the first check at the keyboard, the one above with the Watch on and near, is his at install (below, "Setting up hera"). For the Watch to be found, hera's System Settings must have "Use Apple Watch to unlock apps and your Mac" on (under Login Password on a Mac with no Touch ID reader, Touch ID & Password on one with), with the Watch unlocked on John's wrist. Until that check shows the helper asking for the factor, no pairing on hera can be confirmed; `factor = "yubikey"` is the other choice.

### A YubiKey (`yubikey`)

`yubikey` runs `ykman otp calculate 2` with a challenge of 16 random bytes, as 32 hex characters, and takes the answer when `ykman` exits 0 and prints 40 hex characters within 60 seconds. `ykman` must be on the PATH of the terminal that runs `agent-inbox`. Program slot 2 once, with touch required. The command replaces whatever the slot holds (a new key's is empty), so look first with `ykman otp info`:

```sh
ykman otp chalresp --touch --generate 2
```

The gateway keeps no secret, so it cannot check the answer: it trusts the exit status and the output of whichever `ykman` the PATH finds. The touch is the factor, and the slot waits for a finger only because of `--touch`.

## Setting up hera

What John does once, at hera itself, in this order (the design's §16.0 and §18). Each step is his alone: no plan and no session takes one for him, and the agent is loaded with `launchctl` by him alone.

1. **`gateway.toml`**, in the state directory, with hera's two addresses, the one on the home network and its WireGuard one, the only two that the listeners bind, and the factor of John's decision 18:

   ```sh
   mkdir -p -m 700 ~/.local/share/agent-inbox
   cat > ~/.local/share/agent-inbox/gateway.toml <<'TOML'
   lan = "192.168.1.20"   # hera on the home network
   wg = "10.6.0.1"        # hera on WireGuard
   factor = "localauth"
   # positron_hosts = ["andoria-08"]   # hosts whose every session is Positron work, whatever its group
   TOML
   ```

   The addresses here are placeholders: the file takes hera's own. hera's LAN address must not change, so the home router gives it a DHCP reservation: the listeners bind it, the leaf certificate carries it, and each paired device keeps it from its pairing's QR code, so that at a new address no device reaches hera at home until it is paired again. (The gateway issues the leaf again at its next start for a changed address, keeping its key and so its pin.)

   `positron_hosts` lists the hosts that run Positron work alone. An item is Positron's, its text fetched on demand and never cached on a device (§13.13), when its session sits in agent-deck's Positron group, or a group under it, or on a host this list names; so a host whose Positron sessions agent-deck does not group under Positron is listed here, or their text is cached like any other. A misspelt key is refused (above).

   The gateway reads the file once, at its start: a change takes effect after `launchctl kickstart -k gui/$(id -u)/org.newartisans.agent-inbox`.

2. **The tag key**, in the login keychain, with `/usr/bin/security` on its access list, so that the gateway reads it under launchd with no prompt (§18):

   ```sh
   security add-generic-password -s agent-inbox-tag-key -a johnw -T /usr/bin/security -w "$(head -c 32 /dev/urandom | base64)"
   ```

   The gateway reads it once at each start. It names every item's tag (C7.1), so it is made once and kept.

3. **Hera's factor**: the helper built and installed, then its first check at the keyboard, which must exit 0 after an approval and 1 after Cancel (above, "Touch ID or the Apple Watch"), with the Watch setting on (above, "What hera offers").

4. **The first router commit, once R1 and R2 have landed**, in this order (§16.0, and the director plan's landing order):

   1. the director reviews R1 and R2 and rebases them onto the conductor's main;
   2. John gives his word for them;
   3. the director fast-forwards the conductor's main to them, and reloads the bridge and the heartbeat together;
   4. John approves that commit at the terminal, by its id, or with no argument once the conductor's HEAD is that commit:

      ```sh
      gateway/bin/agent-inbox approve-router <commit>
      ```

   Never the R1 and R2 branch's tip before its rebase: its base lies behind the live main. Before approving, check that the commit carries both, each command printing a count:

   ```sh
   git -C ~/.local/share/agent-deck/conductor grep -c '"principal"' <commit> -- director/discord_qna.py
   git -C ~/.local/share/agent-deck/conductor grep -c 'def submit_main' <commit> -- director/direct_threads.py
   ```

   `approve-router` checks the same two markers. Of a commit that lacks either it warns, naming what goes unsent, and after the first yes it asks again, `Approve <commit> without R1 and R2? [y/N]`: through such a copy, John's answers to cards (R1) are refused, `Answer in the pane`, and his messages to discussions (R2) read Not sent, until a commit that carries them is approved, while steward answers and conductor chats go on; `gateway.log` names each such refusal, `router.copy_lacks_r1` or `discussion.copy_lacks_r2`. Before it asks, it shows `No router copy is approved yet.`, the commit's id with its committer time and its subject, and the six `director/` files at that commit, each with its SHA-256, or `missing`; John reads the commit itself with git before he answers. Until the first approval every write path stays paused (§16.0).

   **R6 and R8**, the app's Reply and Chat on a menu and a permission dialog's one-time answers, land later, as a commit of their own, in the same order: the director's review and rebase, John's word, the director's fast-forward and reload, and only then John's approval of that commit, by its id:

   ```sh
   gateway/bin/agent-inbox approve-router <commit>
   ```

   The reload comes before the approval for a second reason here. That commit's router keeps a table more, `claims`, in its store, and the live store gains it only when the reloaded router first opens it. A copy approved before the reload finds the live store without the table, the gateway takes that for the store's drift from the copy, and John reads `Answers paused on router until you approve the refresh` just after approving. No second approval clears that pause: it clears by itself at the gateway's next check of the stores, one each tick, once the reloaded router has opened its store. Before approving, check the commit's markers, which the command prints as the commit has them: `APP_OPS` naming `text` and `chat` for R6, and `no-then-chat` where the commit carries R8's No, then chat, and `APP_ONE_TIME = True` for R8's one-time answers:

   ```sh
   git -C ~/.local/share/agent-deck/conductor grep -e '^APP_OPS' -e '^APP_ONE_TIME' <commit> -- director/discord_qna.py
   ```

   The gateway reads what the copy carries from the copy itself, when it is approved and at each start (C8.9), and the app's Health then names it: `R1 R2 R6 R8`, or `R1 R2 R6 R8 (answers only)` for a commit whose `APP_OPS` lacks `no-then-chat`, as the director's landing candidate, through which No, then chat stays `Needs the pane for now`. To back out, approve the earlier commit again, by its id: from then on every Reply, every Chat from a card and every one-time answer reads `Needs the pane for now`, while the answers and chats that R1 and R2 carry go on.

5. **The check under launchd, then the agent loaded for good**, at hera's screen. The plist runs `/Users/johnw/src/sys/agent-inbox/gateway/bin/agent-inbox`, which runs the venv beside it, so the venv is made in that checkout (above, "Set up and test"). From the repository's root:

   ```sh
   cp gateway/launchd/org.newartisans.agent-inbox.plist ~/Library/LaunchAgents/ && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/org.newartisans.agent-inbox.plist
   ```

   The agent starts at once, and at every login after (`RunAtLoad`), and again whenever it stops (`KeepAlive`, at most every 10 s). At its first start, check that nothing asks anything on hera's screen: not the keychain for the tag key, not the firewall for the listeners, and not Local Network for the subprocesses' ssh to the hosts on the LAN (§18). One that asks is answered there, the keychain's with Always Allow (§16.0), and the agent started again with `launchctl kickstart -k gui/$(id -u)/org.newartisans.agent-inbox`, until a start asks nothing. `~/.local/share/agent-inbox/gateway.log` then shows `server.started`, and `server.listening` for each listener (below, "Serving", which says how to see both up). `launchd.log` beside it, the agent's stdout and stderr, stays empty while the gateway serves: every logger's warnings, aiohttp's and asyncio's among them, and Python's own warnings, by the `py.warnings` logger, go to `gateway.log` as `log.warning` or `log.error` lines that name the logger and give its message by its length and SHA-256. A line there is a start that failed or a stop on a fault (below), or a traceback that no logger took.

## Pairing a device

Each device is paired at hera's screen, once the agent serves (`server.started` in `gateway.log`), and once the device has had its first install from Xcode, with the developer trusted on it (the design's §14.3, steps 3 and 4). The iPhone comes first; the iPad is paired the same way, then approved on the iPhone. What the device shows and asks, the Local Network prompt and the check that both paths reach hera, the home Wi-Fi and the tunnel with Wi-Fi off, is the app's runbook's, after the design's §14.3 step 4 and §16.0.

1. At hera's screen, with the Watch on and near (or the YubiKey at hand), from the repository's root:

   ```sh
   gateway/bin/agent-inbox pair --name iPhone
   ```

   While no gateway serves the state directory, `pair` asks nothing and says so in one line, `no gateway serves <state dir>: start it first, with its LaunchAgent or agent-inbox serve`, since the device's request reaches the store only through the gateway. Otherwise it asks for hera's factor, then shows a QR code and, on its own line, the link it holds. The code is good once, for 5 minutes.

2. On the device, on the home Wi-Fi with the tunnel down, the app scans the code and asks for the Local Network permission, which is allowed.

3. The terminal shows `Confirm on iPhone (ios, roster key: Face ID): NNN NNN matches? [y/N]`, naming the device as it named itself, its platform and its roster key's guard (`Touch ID`, `Apple Watch` or `login password` on a Mac); a rekey that changes the guard adds the one it replaces, as `roster key: login password, was Apple Watch`. When the six digits match the device's, `y`, then hera's factor again. `paired <device id>` ends it.

4. The iPad: `gateway/bin/agent-inbox pair --name iPad`, the same steps, ending with `confirmed <device id>: approve it from an enrolled device within 10 minutes of its request`. It is approved on the iPhone, with Face ID, within those 10 minutes; one not approved then is dropped, and paired again.

5. After a face is added to Face ID on a device, or Face ID is reset, the app says "Face ID changed: re-pair to approve or revoke devices", and `gateway/bin/agent-inbox pair --name iPhone --rekey <device id>`, with hera's factor, registers its new roster key (§13.3).

A device's id is twelve lowercase hexadecimal digits: `sqlite3 -readonly ~/.local/share/agent-inbox/inbox.sqlite3 'select device_id, name, state from devices'` lists them. So does `gateway/bin/agent-inbox devices`, which changes nothing and prints one line a device, revoked ones included, as `<device id>  <state>  <platform>  <name>`; `ha_iphone` in `gateway.toml` takes the id it prints for the iPhone.

A device's first sync after its install from Xcode raises the notice "Installed build matches no approved commit", its context `iPhone reports build dev`: the build Xcode installed is no commit John approved. It is expected, and stays until John marks it read; once the refresh script installs the first approved commit (`tools/README.md`, step 5), the device reports that commit and raises no other.

## When a device is lost

In this order (the design's §13.8):

1. Revoke it, from the other device with Face ID, or at hera, which needs no factor: `gateway/bin/agent-inbox revoke <device id>`. Its signatures are refused at once, and its outbox is void.
2. Remove it from Home Assistant, once Home Assistant carries the notifications (slice 2), so that its Lock Screen and its Watch can answer nothing more.
3. `gateway/bin/agent-inbox disable` at hera, which refuses every write until `gateway/bin/agent-inbox enable`, once John is sure. It reads no `gateway.toml`. Where the command cannot run, the switch is any file at its path, and is set by hand, unrecorded: `touch ~/.local/share/agent-inbox/WRITES-DISABLED`; `enable` clears it, with its record.
4. Erase it with Find My, which destroys its keys.
5. Remove its peer from the WireGuard configuration.

A lost iPad is never notified, so step 1 is enough for it.

## Rolling back

Rolling back is stopping the gateway (§12.11), so that it stays stopped. `launchctl bootout` alone lasts only until the next login: the plist stays in `~/Library/LaunchAgents`, which launchd loads at every login, and with `RunAtLoad` and `KeepAlive` the gateway comes back, serving the app and carrying answers through the approved copy. So, in this order, from the repository's root:

1. `gateway/bin/agent-inbox disable`. The kill switch, `WRITES-DISABLED` in the state directory, refuses every write from the app from then on, and lasts across restarts, so that a gateway that comes back writes nothing; it reads no `gateway.toml`. The gateway still serves reads meanwhile.
2. `launchctl bootout gui/$(id -u)/org.newartisans.agent-inbox`. launchd stops the gateway, with SIGTERM, and forgets the agent until the next login, which loads it again from the plist.
3. `launchctl disable gui/$(id -u)/org.newartisans.agent-inbox`. launchd loads the agent no more, at a login or after a reboot, until it is enabled again; this is kept across reboots. Removing the plist from `~/Library/LaunchAgents` does the same.

Each leaves the state directory as it is: the store, the paired devices, the approved router copy and the TLS identity, so that a gateway resumed serves the same devices through the same copy; meanwhile the devices find hera unreachable. To resume, the reverse: `launchctl enable gui/$(id -u)/org.newartisans.agent-inbox`, then `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/org.newartisans.agent-inbox.plist`, with the plist copied back first if it was removed (step 5 above), then `gateway/bin/agent-inbox enable` once the gateway has started.

Discord goes on as before throughout. R1 and R2 change Discord's own paths too, so they roll back by their own reverts, with John's word before the reload. R6 and R8 revert together, the same way: until John approves a commit without them the gateway goes on running the copy he approved, and from then on it serves `Needs the pane for now` on every Reply, Chat from a card and one-time answer (C8.9).

## Serving

`agent-inbox serve` runs the gateway, which is what the LaunchAgent runs. `bin/agent-inbox --env dev serve` runs the development gateway instead, from its own state directory, on port 7444 (below, "The development gateway").

At each start, before any hold is applied and before anything is served, it settles what the last stop left in flight, each thing from its owner's record and never by a new call (the design's §4.7, UX-16):

- every hold still pending is dropped, `Not sent: gateway restarted`, and its item comes back to the stream; a chat message still in its hold, whose hold is no longer pending, was never sent, and is `Not sent: gateway restarted` too, its text back in the composer;
- a card that was being sent is settled from its router row, by the newest call of R1 that the audit records for its answer. A call in flight at the stop, its `calling` record with no outcome after it, gives recorded, awaiting confirmation or unconfirmed as the row says, and `uncertain` while the row is still open or cannot be read, since the stopped gateway's launcher may still have pressed a key, or press one yet; a `submitting` row is `uncertain` 90 s after the call began. A call whose outcome was heard, the stop coming before its write, gives that outcome. With no call made, as after a stop during the wait for the session's lock or the wait that follows a `publishing` refusal, no key was pressed, and the answer is `Not sent`;
- a steward answer from DECISIONS.md and then its send's row, and a chat message from its discussion turn or its send's row; a discussion message for which no call of R2 began is `Not sent` at once, and one whose turn is not in the store is `Not sent` only once R2's bound, 35 s, has passed since its call began, since at a terminal the stopped gateway's R2 may outlive it and save the turn yet, and the engine's tick settles the younger ones once the bound has passed;
- an item left `held` by a hold that was applied, whose applier wrote nothing, comes back, `Not sent: gateway restarted`, as does a steward call that was applied and that no send names; an item left `held` that no hold names is `uncertain`.

Each call of R1 and R2 is recorded as it begins, `calling`, and again with its outcome; one that a stop cut off before its outcome was heard is recorded once more by the next start, its outcome `error` with the reason `cut_off`. One gateway serves a state directory at a time: `serve` holds `serve.lock` there while it serves, and a second `serve` of the same directory says so in one line on stderr and exits 1.

It then drops the devices and rekeys still pending 10 minutes after their request, compacts the event log, prunes the store, verifies the audit chain, and checks the router copy. A break in the chain is logged as `audit.broken` with its seq, and the gateway serves all the same; `agent-inbox audit verify` says where it is. Last, before it listens, it reads hera's sessions and the conductors from agent-deck once, within 15 s, so that its first tick finds each open item's session and shapes the item as it stood, rather than withholding it as Positron's for want of its session; a remote host's items take that from their first listing, within a minute.

Each of the two listeners is bound on its own. One whose address hera does not hold at the start, WireGuard's while its tunnel is down at login, is logged as `server.listener_failed`, with the listener's name, `wg`, and the error, and tried again every 30 s, each try logged, until it binds and logs `server.listening`; the other serves meanwhile, so that the phone still reaches hera at home. A start at which neither address can be bound fails at once, before it settles anything, with `server.failed`, and launchd starts it again 10 s later. Once both are up, `gateway.log` shows `server.listening` for `lan` and for `wg`, and `lsof -nP -iTCP:7443 -sTCP:LISTEN` lists the two addresses.

While it serves, the engine ticks every 5 s; agent-deck is read every 10 s for hera's sessions, every 60 s for each remote's and every 30 s for the conductors; agent-mail is read every 60 s for the topics (`agent-mail channels`) and every 5 minutes for hera's mail pause (`agent-mail doctor`), those two command lines and no other, a read that fails leaving each as its last good read had it while health's `sources.channels` or `sources.mail_doctor` says `unreadable`; each hold is applied at its due time; the refresh results are read, and the pending devices dropped, every minute; and the log is compacted and the store pruned every hour. SIGTERM, which `launchctl bootout` sends, stops it, and so does Ctrl-C at a terminal: it stops listening first and ends the open event streams, within 2 s; gives a request still at work 5 s, then cancels it and gives it 5 s more to end; then gives its loops 35 s: a discussion submit, whose R2 is given 25 s, ends within them, and so does a call to R1 or to agent-deck that finishes within them, though each is given 90 s; one still at work then is cut off, to be settled at the next start. From the stop on, no hold is begun: one that falls due, a hold of 0 among them, stays held, and the next start drops it, `Not sent: gateway restarted`. These bounds come to 47 s, within the 60 s that the LaunchAgent gives a stop (`ExitTimeOut`) before launchd kills the gateway. A gateway that cannot start, or stops on a fault, writes `server.failed` to `gateway.log`, by the fault's class alone, and then one line to stderr, which under launchd is `launchd.log`, saying what the fault was; and launchd starts it again. A fault that leaves no log to write, as a state directory that cannot be made, is that line alone, and so is a second `serve`'s refusal (above).

## The development gateway

The Simulator pairs only with the development gateway (the design's §13.3 and §18). It keeps its state in `~/.local/share/agent-inbox-dev`, listens on `127.0.0.1:7444`, takes no factor, and answers through a fixture fleet of its own: tmux sessions on a tmux server under its state directory's `tmux/`, and director stores under its `fleet/`, which the approved router copy makes and reads. It never touches the live tmux server, the live director's data or the mailbox: in development, `agent_deck` is always `gateway/devbin/agent-deck` and `agent_mail` always `gateway/devbin/agent-mail`, the fixture fleet's stand-ins, and `factor` always `none`, whatever `gateway.toml` says. It stays off Discord by the approved copy's own rules, not by anything of the gateway's: the launcher leaves the copy's Discord configuration where it is, the live bot's, and the copy posts nothing for a question it never published or for a discussion with no thread, which is all the fleet makes. The end-to-end tests check the fleet's stores for that after each path (above, "Set up and test"); a commit that changed those rules would post the fixture's text from `dev-fleet run`, so a commit is read before it is approved into the development store, as one for production is. Each `--env dev` command reads that `gateway.toml`, so it is made first, once, with the state directory, naming hera's loopback address for both listeners:

```sh
mkdir -p -m 700 ~/.local/share/agent-inbox-dev
printf 'lan = "127.0.0.1"\nwg = "127.0.0.1"\n' > ~/.local/share/agent-inbox-dev/gateway.toml
```

Then, from the repository's root:

1. The fixture fleet: `gateway/bin/agent-inbox --env dev dev-fleet up`. It starts the fleet's five panes, `dev-menu`, `dev-prose`, `conductor-dev-steward`, `dev-permission` and `dev-positron`, on the fleet's own tmux server, and makes its director stores through the approved copy's own `connect()`; `dev-fleet status` says which of them run. The fleet lists more than its panes, so that the dashboard has a row for every status word (step 6): fifteen sessions more on hera, the director's (`conductor-dev-director`), `conductor-dev-ops` and the second steward's (`conductor-dev-quiet-steward`) among them; a remote host, `dev-remote`, with two sessions; four conductors as agent-deck names them, the director, the stewards `dev-steward` and `dev-quiet-steward`, and `dev-ops`, which is neither and so has a session's row and no Conductor's; and three topics, `dev-fleet`, `dev-quiet` and `fleet`, in the order agent-mail lists them, by name. A listed session has no pane: its Pane shows its last response, and a message sent to it is refused, the stand-in having no pane to type into; `dev-positron`, `dev-prose` and the steward are the ones to chat with. Two stand-ins answer for the fleet, each from the state directory's `fleet/fleet.json`: `gateway/devbin/agent-deck` for agent-deck, and `gateway/devbin/agent-mail` for agent-mail, which answers `channels` and `doctor` and refuses every other call. `up` runs the approved copy, so it refuses until one is approved: on a state directory that has none yet, approve the conductor's HEAD first, `gateway/bin/agent-inbox --env dev approve-router`, for the stores alone, and then come up. A fleet left running by an earlier build is brought down first, `dev-fleet down`: `up` refuses to start beside one, saying so, and after the `down` it writes the fleet's files again. On a fleet that is up, `up` starts only the sessions that are gone, each as its files leave it: a menu or dialog still open is drawn again, the dialog in the form it was last opened in (`dev-fleet menu dev-permission --esc` or without the flag), and one already answered comes back as a composer below what the session last said.

2. The director's R6 and R8, approved with the fleet up: `gateway/bin/agent-inbox --env dev approve-router <the director's R6 and R8 commit, by its full id>`. Approve by id, not the conductor's HEAD, which carries none of R1, R2, R6 or R8. Approve with the fleet up: in development the launcher runs nothing while the fleet's tmux directory is absent, so a copy approved before `dev-fleet up` shows all five capabilities false until they are read again: by a gateway that serves, at its next tick once the fleet is up, and then no more often than once a minute until a read succeeds (`copycaps.unread` in `gateway.log` names the first that fails, and again one that fails otherwise); else at the gateway's next start.

3. The fleet's loop, in a terminal of its own: `gateway/bin/agent-inbox --env dev dev-fleet run`, until Ctrl-C. It stands in for the director's scanner and discussion worker, which the production gateway leaves to the director and has no pass of its own for (§7.4 step 3). At once and then every 60 s it scans (the launcher's `dev-scan`): each question the fleet asks, the menu of `dev-menu` and the dialog of `dev-permission` while each is open and the response of `dev-prose` while it ends with a question, is offered to the approved copy's own `discord_qna.register`, as the scanner offers what it reads on a pane, and the pass that pages them is written to the fleet's `state.json`: it names every session of the fleet, asking or not, as the scanner's pass names every session it monitors, and it completes in the second after its last registration, as the scanner's pass runs on after it registers, so that the pass which registers the permission dialog also gives John its card (the gateway holds a dialog's card until a pass has completed after its row was made). Every 5 s it runs the copy's own `direct_threads.tick()` once (`dev-tick`). A pass that fails ends the loop, with its reason on stderr; `dev-fleet run` starts it again. One pass at a time, for a check: `dev-fleet scan` prints the router row the copy gave for each question, `null` for none; `dev-fleet worker` ticks once; `dev-fleet register` scans once and prints the menu's row; and `dev-fleet bind <title>` binds the fixture session an active discussion through the copy's own `direct_threads.save` and prints the discussion's id.

4. The gateway and the Simulator, as before. The gateway, in a terminal of its own: `gateway/bin/agent-inbox --env dev serve`, until Ctrl-C. The Simulator, paired while the gateway serves: `gateway/bin/agent-inbox --env dev pair --name Simulator`. It asks for no factor and prints the link on its own line, which `xcrun simctl openurl booted '<link>'` opens in the booted Simulator; then `y` at the comparison code.

5. The dialog paths, one line each: what to tap in the Simulator, and what the fixture's pane then shows. A pane is read, without typing into it, by `env -u TMUX TMUX_TMPDIR=$HOME/.local/share/agent-inbox-dev/tmux tmux capture-pane -p -t <session>`, the sessions named `agentdeck_dev-menu_de0e0001`, `agentdeck_dev-prose_de0e0002`, `agentdeck_conductor-dev-steward_de0e0003`, `agentdeck_dev-permission_de0e0004` and `agentdeck_dev-positron_de0e0005`. Where the approved copy lacks the route, the card says `Needs the pane for now` instead.
   - `dev-menu`, an option: tap `Permissive` on its card; the pane shows `⏺ Using Permissive for the evaluation.` above an empty composer.
   - `dev-menu`, Reply (R6's `text`): tap `Reply` and send one line, of any length up to 2,000 characters; the pane's row 3 shows the line in place of `Type something.`, a long one wrapped onto lines indented under it, then `⏺ Using <the line> for the evaluation.` To see a draft that does not verify: `touch ~/.local/share/agent-inbox-dev/fleet/MANGLE-DRAFTS`, and the pane draws what is typed with its first character twice; the Reply then reads `Not sent: the typed text did not match; nothing entered`, the row shows `Type something.` again, and the card comes back to be answered. Remove the file to end it; `dev-fleet reset` removes it too.
   - `dev-menu`, Chat (R6's `chat`): tap `Chat`; the pane shows `⏺ What would you like to clarify about the policy?`, and the session's chat opens; each message sent there shows on the pane as `> <the message>`, and dev-menu's scripted reply joins the chat.
   - `dev-prose`: tap its card, which is its chat, and send a message; the pane shows `> <the message>`, and the chat takes the reply `Append speed it is: …`. Its second reply ends with a question, which the next scan pages again.
   - `dev-prose`, bound to a discussion (R2): after `dev-fleet bind dev-prose`, a message sent in its chat reads `Saved`; within 5 s the loop's worker types it into the pane, under the lead the director gives an app's turn (`Question/context:`, then `John:` and the message), reads the reply at its next pass, and the reply joins the chat at the gateway's tick after that.
   - Any session at its prompt, `dev-prose` or the steward: a chat opened on it, from an item's `Chat with the session` or for the steward from the Conductors screen, goes by the direct route, its message on the pane as `> <the message>`; to `dev-menu` or `dev-permission` while its menu is open the message reads Not sent, with Send again.
   - `dev-permission`, Yes: tap `Yes`; the pane shows `⏺ The fixture tests pass.`
   - `dev-permission`, No: tap `No`; the dialog closes, and the pane shows `⏺ I'll run the fixture fleet's tests.` above an empty composer, Claude saying nothing more.
   - `dev-permission`, No, then chat (R8), on the dialog as `up` draws it, whose No row takes text (`3. No`, and `3. No, and tell Claude what to do differently` once selected): tap `No, then chat` and send one line; the router types it into the row, which shows `3. No, <the line>`, then the pane shows `⏺ Understood: <the line>`, and that reply joins the chat. This form of the row is a stand-in: it is how the director's reader takes Claude to draw an input row, not yet a capture of a real dialog (below).
   - `dev-permission`, No, then chat, on the dialog whose No row takes no text (`3. No, and tell Claude what to do differently (esc)`), opened by `dev-fleet menu dev-permission --esc` once the first dialog is answered: the router answers a plain No, and the dialog closes with Claude saying nothing more, the pane an empty composer below what the session last said; the gateway then sends the line by the direct route, `> <the line>`, and the chat takes the reply `Noted.`
   - Always-allow is never offered; were its row ever chosen, the pane would write `fleet/ALWAYS-ALLOW-CHOSEN` and keep the dialog open.
   - The steward's `dev-1`: tap `A` or `B`; the pane shows `> dev-1 A`, the steward replies `applied dev-1 A at <hh:mm>Z`, and its `DECISIONS.md` gains the line D-3, after the two the fleet seeds.
   - The steward's record. The fixture steward has read S1, the steward text's version 2 (the contracts' C8.11): its `CLAUDE.md` says `Text version: 2`, its `steward-state.json` holds `text_version` 2 and `topic_since`, the stamp of `up`'s writing, and `up` writes `questions/dev-1.json` in its directory, `~/.local/share/agent-inbox-dev/fleet/conductor/dev-steward/`, a record opened at that same stamp. So `dev-1`'s card shows what the record says: under `pin 24.11`, `the fixture lock stays on 24.11`, and under `follow unstable`, `the fixture lock moves every week`; `A` starred; and blocking by the record, one item (`dev-pin`), not time-sensitive, with no default. The two decisions the fleet seeds carry that stamp too, the topic's first second, so that they stay the topic's own. When `dev-1` is answered the steward rewrites the record closed in the same write as D-3, `"state": "closed"` with `"how": "john"` and the letter; `dev-1 drop`, typed in the steward's pane, is answered `dropped dev-1: dev-pin follows its default.`, appends D-3 as `dev-1 drop hold` and closes the record with `"how": "drop"`, and the card leaves by that line as `Dropped: hold applies`. `dev-quiet-steward` keeps no record, so its questions, had it any, would read as before S1. To see the card without the record, remove `questions/dev-1.json` by hand, or break one field of it: the gateway logs `steward.record_malformed` with the field's name, once, and the card loses its consequences, its star falls to what the steward's last response recommends (nothing, here), and blocking reads from the ledger's Items row again. `dev-1` answered after that is applied as before, D-3, the ledger and `STATUS`: the steward writes no record where it finds none, leaves one that is no JSON object (a brace or a comma lost to the edit) as it stands, and closes one that is still an object with its broken field as it is.

6. The dashboard, one line a row. The Fleet shows hera's nineteen sessions and its `1 archived`, `dev-remote`'s two, the conductors and the three topics. What each listed fixture reads at the start, the app's word for it and its reason line. A doing line that names work of the session's own stands in its row; one that names only a background shell, a monitor or a watcher is left to the session's detail, and its row shows what the session said:

   | Session | Reads | Its reason line, and what else it shows |
   |---|---|---|
   | `dev-positron` | Idle | `at its prompt`; the fleet's one Positron session, and the one of these with a pane |
   | `dev-idle` | Idle | `at its prompt`; the row to try `dev-fleet set` on (below) |
   | `dev-running` | Working | `turn running` |
   | `dev-workflow` | Working | `background workflow running`; doing `workflow: ledger-check · 3/5 · 6m12s` |
   | `dev-doorbell` | Idle | `at its prompt; a background shell runs`; its row shows what it said, and its detail doing `background shell`, and nothing of the shell's command line |
   | `dev-limited` | Limited | `usage limit, resets <HH:MM>`, two hours after `up` wrote the fleet; `usage limit` alone once that time has passed |
   | `dev-auth` | Error | `authentication failed` |
   | `dev-exited` | Error | `process exited with code 137` |
   | `dev-stopped` | Stopped | `stopped` |
   | `dev-queued` | Stopped | `queued; starts when its group has room` |
   | `dev-archived` | no row | hidden, and counted in hera's `1 archived` |
   | `dev-hooklag` | Working | `turn running` |
   | `dev-stalled` | Working | `turn running`, until the loop's first pass pages its stall (below) |
   | `conductor-dev-director` | Idle | `at its prompt`; the director's session, a Codex one |
   | `conductor-dev-ops` | Idle | `at its prompt`; a conductor's session that is neither the director's nor a steward's |
   | `conductor-dev-quiet-steward` | Paused | `paused since <HH:MM>Z`, an hour before `up` wrote the fleet (below, "Paused is the fixture's alone") |
   | `dev-remote-workflow`, on `dev-remote` | Working | `background workflow running`; doing `workflow ledger-check 3/5 · 6m12s`, its row's detail as it stands |
   | `dev-remote-shell`, on `dev-remote` | Idle | `at its prompt; a background shell runs`; its row shows what it said, and its detail doing `background shell` |

   Once `dev-fleet run` (step 3) has made its first pass and the gateway's next tick has read it, `dev-stalled` reads Stale, `no pane progress since <HH:MM>`, and `dev-menu`, `dev-prose`, `dev-permission` and the steward read Needs you, `1 waiting on you`. Until then `dev-menu` and `dev-permission` read Needs you by their open menus alone, `menu open, not yet in the inbox`, and `dev-prose` reads Idle; the steward reads Needs you from the start, its STATUS saying `waiting-john=1`.

   The steward turns Stale by itself, which is the fixture's nature and no fault: its STATUS is stamped when `up` writes the fleet and again when `dev-1` is answered (step 5), and nothing ticks it between, as a real steward's heartbeat would. Its tick is 15 minutes, so 30 minutes after `up` its Conductor's `steward.stale` is true, while the session still reads Needs you for `dev-1`; once `dev-1` is answered the session reads Idle, `at its prompt`, and 30 minutes after the answer Stale, `no STATUS since <HH:MM>Z`, for as long as the fleet's files stand.

   `dev-fleet set` changes the fleet while the app watches: it writes `fleet.json` again, whole, and prints what it wrote as one line of JSON. Of a session, hera's or `dev-remote`'s, by its title, it takes `status=<s>`, `substate=<s>` (`none` for no substate), `detail=<text>` (the row's `substate_detail`; empty for none), `background=<kind>` or `background=<kind>:<task>` (`none` for no background work; not for a remote's row, which carries none) and `archived=<true or false>`, one or more of them. It also drops what the session's pane last said of its own status and substate, so that the row as set is the one listed: of a session with a pane, name both. Last on the line, with those or alone, it takes `hold=<reason>` for a session of hera's, every word after it the reason's: the scanner's stand-in then withholds a key from that session in each of its passes, which the app shows as a notice in the stream, the reason followed by `; answer or recover it in the session.`, until `hold=none` ends the hold and the next pass clears the notice with `Hold ended <HH:MM>`. Each line here follows `gateway/bin/agent-inbox --env dev dev-fleet set`, and names every key its reading turns on, so that they run in any order:

   | After `dev-fleet set` | The app then shows |
   |---|---|
   | `dev-idle status=running substate=running` | Working, `turn running`, within about 15 s: the next listing and then the next tick, and with no pull |
   | `dev-idle status=waiting substate=account-blocked background=none` | Error, `account blocked` |
   | `dev-idle status=waiting substate=model-unavailable background=none` | Error, `model unavailable` |
   | `dev-idle status=waiting substate=unknown-exit background=none` | Error, `exited for an unknown reason` |
   | `dev-idle status=error substate=none background=none` | Error, `agent-deck reports an error` |
   | `dev-idle status=zzz substate=none background=none` | Error, `agent-deck status not known` |
   | `dev-idle status=waiting substate=model-limit background=none` | Limited, `model limit` |
   | `dev-idle status=starting substate=none background=none` | Working, `starting` |
   | `dev-idle status=waiting substate=background-work background=agent:Explore` | Working, `background agent running`; doing `agent: Explore` |
   | `dev-idle status=waiting substate=background-work background=teammate` | Working, `background work running`; doing `background work` |
   | `dev-idle status=waiting substate=background-work background=monitor` | Idle, `at its prompt; a monitor runs`; its row shows what it said, and its detail doing `monitor` |
   | `dev-idle status=waiting substate=watching background=watcher` | Idle, `at its prompt; a watcher is armed`; its row shows what it said, and its detail doing `watcher armed` |
   | `dev-idle status=waiting substate=interactive-menu background=none` | Needs you, `menu open, not yet in the inbox`, for three minutes; then its missed-menu item is in the stream, and it reads `1 waiting on you` |
   | `dev-idle status=waiting substate=idle-at-empty-prompt detail= background=none` | Idle, `at its prompt`: the row as it began |
   | `dev-idle archived=true` | the row leaves, and hera's `1 archived` becomes `2 archived`; `archived=false` brings it back |
   | `dev-limited hold=usage limit reached` | at the loop's next pass, a notice in the stream for `dev-limited`, `usage limit reached; answer or recover it in the session.`, neither blocking nor time-sensitive, which stands through every pass that carries the hold; after `dev-limited hold=none`, the next pass clears it, `Hold ended <HH:MM>` |
   | `--remote dev-remote reachable=false` | within a minute, both its sessions Unreachable, `dev-remote unreachable since <HH:MM>`, and the header's `dev-remote unreachable <age>`; `reachable=true` brings them back |
   | `--mail paused=true` | the header's `mail paused on hera`, within 5 minutes; `paused=false` clears it |

   A set lasts until the fleet is written again: by `dev-fleet up` after a `down`, or by `dev-fleet reset` (step 8).

7. To answer again: `gateway/bin/agent-inbox --env dev dev-fleet menu dev-menu` opens a fresh menu on `dev-menu` once it has answered its own, and `dev-fleet menu dev-permission` a fresh dialog on `dev-permission`, with `--esc` the one whose No row takes no text; the loop's next scan pages it, the dialog too, in that one pass.

   To ask something new, a declared question (the contracts' C8.12): `gateway/bin/agent-inbox --env dev dev-fleet declare <title> <inbox-declare's arguments>` declares for a fixture session that has a pane, as the session itself would by running `tools/inbox-declare` in its pane just before it asks. The record is made by the tool's own functions, loaded from `tools/inbox-declare` in this checkout, and written into the development gateway's spool, `~/.local/share/agent-inbox-dev/declarations/`, never the one under `~/.local/state`. Then the session asks: its last response becomes `Declared by the development fleet.`, a blank line and the ask, said a second after the record, in its transcript and in what the stand-in answers for it. The command prints the record's id; what the tool refuses is refused in the tool's own words, exit 1, with nothing written. The gateway reads the spool at each tick and confirms the response by one read of the transcript through the approved copy, so the question shows within a few ticks, and the record leaves the spool once it is judged. Each line here follows `gateway/bin/agent-inbox --env dev dev-fleet declare`:

   | After `dev-fleet declare` | The app then shows |
   |---|---|
   | `dev-prose --ask "Ship the fixture build now?" --option "A\|Ship" --option "B\|Hold\|nothing changes" --recommended A --blocking` | a poll in the blocking run, `Ship the fixture build now?`, with `Ship`, starred, and `Hold`, under it `nothing changes`. Tap `Hold`: the pane shows `> Hold`, the label as it is served and nothing with it, and the poll reads answered |
   | the same line, and then a message sent in `dev-prose`'s chat in place of a tap | the poll closes as answered in John's own words, `Answered (text)`, and no label is typed |
   | `dev-prose --ask "Which host takes the canary?" --blocking` | no item of its own: `dev-prose`'s chat is the declared question, in the blocking run, with the response as its newest message. A reply sent there ends what was declared, and the chat is as it was before |
   | `dev-menu --menu --ask "Which policy should be used for this evaluation?" --deadline 2h`, once `dev-menu` has answered its own menu, and then `dev-fleet menu dev-menu` | at the loop's next scan, the fresh menu's card with the deadline on it, two hours after the declaration: the declaration decorates the menu's card and makes no second item |

   With `--menu` the record alone is written, for the menu that `dev-fleet menu` then opens: a record waits 10 minutes for its session to ask, and is dropped after them. `--menu` comes before the title or first after it; the rest of the line is the tool's as it stands, and `tools/inbox-declare --help` lists it. A declared poll also leaves when its session goes on without an answer: once the fleet's own agent-deck has sent `dev-prose` a line, `printf 'Never mind.' | env -u TMUX TMUX_TMPDIR=$HOME/.local/share/agent-inbox-dev/tmux gateway/devbin/agent-deck session send --json --no-tag --message-file - -- de0e0002-1794100000`, the poll reads `Resolved in the session`. A line typed at a fixture's pane by hand is drawn there and written nowhere, so it moves nothing. A declaration for the steward's session is written and then dropped by the gateway, since a conductor's session takes none; made with `--menu`, it leaves the steward's own last response, its question line, as it is. A session that the fleet only lists has no pane to declare from, and `dev-fleet declare` refuses it. Where `gateway.toml` holds the notifier's keys (above, "State and `gateway.toml`"), a chat declared with `--blocking` is the one chat that notifies, and its card carries Reply and Done for now.

8. To start again as new: first stop the loop of step 3 with Ctrl-C, then `gateway/bin/agent-inbox --env dev dev-fleet reset`, which kills the fleet's tmux server, removes the state directory's `fleet/`, with the fleet's files, its stores and its pass, and runs `up`, then `dev-fleet run` again in its terminal. The reset does not stop a loop that is running: a loop left running carries on against the new fleet, and a pass that falls in the reset's gap may fail or make a store of its own, so a second `dev-fleet run` beside it would run two workers on one store. The reset removes nothing of the gateway's own: the gateway's store keeps the cards of the old fleet's questions, which the new fleet's sessions no longer ask, so the app goes on showing them (an old question pinned in a chat) until each is answered, marked or withdrawn. The steward's `dev-1` is the exception: every writing of the fleet begins the steward's topic anew (`topic_since`), so the gateway takes the new fleet's `dev-1` for a new question under the old id, closes the old one's card where it was still open, and shows `dev-1` open again. They are harmless; for a store as new, stop the gateway too and remove the state directory's `inbox.sqlite3` before `serve` runs again, which pairs every device anew. When done for the day: `dev-fleet down`, which kills the fleet's tmux server and nothing else. The fleet's files stand until the next `up`, which writes them again, `fleet.json`, the transcripts, both stewards' files and the sessions' live state, so that every `dev-fleet set`, the steward's D-3 and each menu's answer are gone, and the steward's files ask `dev-1` again, in a topic begun at that writing, with its record open again, so that the gateway shows `dev-1` open once more (above); it keeps the director's stores and whatever else the fleet's `state.json` holds, and touches nothing of the gateway's own, whose store still holds what else was answered. For a fleet as new, reset it, as above.

Five things stand for John to decide or confirm:

- **The fixture's renderings stand in until the capture.** What the menu's "Type something." and "Chat about this" and the permission dialog's No rows draw on the pane, and what each writes to the transcript, follow Claude's documented behaviour (the coordinator's ruling 5); they are replaced once the director plan's capture of a real Claude session records them. The No row that takes text stands in most of all: its three readings, `No`, `No, and tell Claude what to do differently` and `No, <draft>`, and a long draft's wrapping onto indented lines, are what the director's reader expects of Claude's code, so that the typed No, then chat runs here end to end, and no capture of a real dialog yet shows them.
- **The pane stays read-only.** The app has no terminal (the design's §2; ruling 10): with the direct route, R6 and R8, what said "Answer in the pane" is answered by other means, and only a clipped or unknown dialog keeps its Pane button. This is a decision John may reverse.
- **Paused is the fixture's alone.** `dev-quiet-steward` reads Paused because its `steward-state.json` holds `paused` (S4, the contracts' C8.5). No production steward writes that key until agent-mail's own change to the steward's text lands, on John's word, and until then a paused steward reads Idle or Stale (rulings 8 and 22). To see `no STATUS since <HH:MM>Z` on it instead, take `paused` out of `~/.local/share/agent-inbox-dev/fleet/conductor/dev-quiet-steward/steward-state.json` by hand; `conductor-dev-steward` comes to that line by itself, 30 minutes after `dev-1` is answered (step 6).
- **No Pause or Resume on the dashboard.** John types `pause` or `resume` in the steward's chat, behind the control's confirmation (ruling 7). This is a decision John may reverse.
- **`agent_mail` in production** names the agent-mail command that the LaunchAgent can find: the default, `agent-mail`, is looked up on the `PATH` the plist gives the agent, as `agent-deck` is, and a command that is not on it is named in `gateway.toml` by its full path. While none is found the Fleet shows no topics and no mail pause, and health says `unreadable` for `sources.channels` and `sources.mail_doctor`.

`approve-router` approves the conductor's HEAD unless it is given a commit. A copy without R1 and R2 serves the fixture menu's card, but an answer to it cannot be recorded, nor a chat message saved, until a commit that carries them is approved; the steward's question is answered through the stand-in by the conductor route, and needs only an approved copy.
