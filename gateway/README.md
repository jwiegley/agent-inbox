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

The dialog's end-to-end tests skip while `AGENT_INBOX_DIALOG_COMMIT` is unset, and so do the dashboard's, in `tests/test_e2e_fleet.py`, and the last phase's, in `tests/test_e2e_2d.py`: a menu answered in its pane, the steward's record, and a declared question accepted and answered, decorating a menu's card, left behind by its session, and notified as a chat. Neither file needs more than R1 and R2's commit. They approve that commit, by its full id, from the conductor's git objects into a store of the test's own, bring the fixture fleet up and read the copy's capabilities again; each of those marked `needs_r6r8` skips while the copy lacks the capability it names (C8.9): `r6` for Reply and Chat on a menu, `r8` for a permission dialog's Yes and No, `no_then_chat` for No, then chat. R1 and R2's commit, `38a1822cd22d4762d20dd04d98e71a5d5d1d2a85`, runs the direct route's paths, a bound chat through the worker's stand-in, the steward's answer and the missed menu; a commit that carries R6 and R8 runs them all, save that one whose `APP_OPS` lacks `no-then-chat`, as the director's landing candidate, skips the No, then chat tests. The commit to name is the tip of the director's line as recomposed on the conductor's main with AR1, `10abc17e705dd4bc5f71e6e306f693fd80843f75`, which runs every path; its landing candidate, `8290d01db22c49694a8d664bab8556f4bcebaad0`, skips the No, then chat tests. On that line the test of a message handed over within 20 s of its discussion's opening runs too, and `tests/test_director_line.py` holds the line's words that the gateway reads to that commit; a commit from before the line, as the earlier tip `565da63`, skips both. Each path ends by checking that the fleet's director stores hold nothing bound for Discord: no published question, no queued post, no discussion with a thread.

## The command-line tool

`bin/agent-inbox` runs `python -m agent_inbox` in the venv, from any directory:

```sh
bin/agent-inbox [--env {prod,dev}] [--state-dir PATH] COMMAND ...
```

`--env` chooses the gateway, `prod` by default and `dev` for the development gateway; `--state-dir` replaces that gateway's state directory. Both come before the command. `--help` lists the commands there are.

`agent-inbox report` prints the measurements of the last `--days` days, 14 unless given, from the store alone and read-only: counts and times, never an item's text or a session's title, as lines or, with `--json`, as one line of JSON. Its last line is the decision-89 signal's (the contracts' C8.11), `Steward lines: {lines} from {stewards} stewards · missed {missed} · paged twice {paged_twice} · undecided {undecided}`, and the JSON's section `steward_lines` holds the same five counts. It counts the question lines of the stewards that have read S1 (`Text version: 2`) which the gateway first read, in those days, in an open record of `questions/` no more than 120 s old: `missed` is a line that no pass had paged 600 s after that first read, once a pass begun since had monitored the steward's own session and read it cleanly, its record still open then; `paged twice` one whose pages came under two dedupe keys or more; `undecided` one with no page that is not yet judged. A line whose record closes before it has a page or is judged, as one that John answers in the app before the scanner's next pass, is counted no more: it was never the scanner's miss. A line judged missed stays so, whatever is paged later; and since the gateway forgets at a restart which lines it met too late to count, a line paged before it looked, whose record is written again afterwards, can be counted then and judged `missed` once. The counts are evidence for John and nothing else: no notice, no item and no health field comes of them, and the store keeps each line's SHA-256 and never its text.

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
| `ha_iphone` | none | the device id that John's iPhone has in the roster, as `agent-inbox devices` prints it (below, "Pairing a device") |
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

A device's id is twelve lowercase hexadecimal digits: `sqlite3 -readonly ~/.local/share/agent-inbox/inbox.sqlite3 'select device_id, name, state from devices'` lists them. So does `gateway/bin/agent-inbox devices`, which writes nothing to the roster or the audit and prints one line a device, revoked ones included, as `<device id>  <state>  <platform>  <name>`; `ha_iphone` in `gateway.toml` takes the id it prints for the iPhone. It reads no `gateway.toml`, so it runs before `ha_iphone` is written, whatever the other `ha_` keys hold; where the state directory has no store it makes none, says `agent-inbox: no store at <path>` and exits 2.

A device's first sync after its install from Xcode raises the notice "Installed build matches no approved commit", its context `iPhone reports build dev`: the build Xcode installed is no commit John approved. It is expected, and stays until John marks it read; once the refresh script installs the first approved commit (`tools/README.md`, step 5), the device reports that commit and raises no other.

## When a device is lost

In this order (the design's §13.8):

1. Revoke it, from the other device with Face ID, or at hera, which needs no factor: `gateway/bin/agent-inbox revoke <device id>`. Its signatures are refused at once, and its outbox is void. When it is the iPhone that `ha_iphone` names, the transaction that revokes it also voids every unused nonce of every notification's buttons and drops what the notifier's queue holds, and the notifier is off from then: nothing more is sent to that phone, a clear included, and each tap of a card still on its Lock Screen or its Watch is refused, `ha_device`. An answer that the gateway accepted before the revocation takes its outcome. The notifier stays off until `ha_iphone` names a new phone and the gateway is restarted (below, "Losing the iPhone"), and the nonces issued before stay void. The revocation of any other device touches no nonce and nothing of the queue.
2. Remove it from Home Assistant: delete its mobile app device there, which ends its notifications, so that its Lock Screen and its Watch can answer nothing more. hera refuses each of its taps from step 1 on, but sends that phone nothing more, so the cards it had keep their buttons until Home Assistant forgets the device.
3. `gateway/bin/agent-inbox disable` at hera, which refuses every write until `gateway/bin/agent-inbox enable`, once John is sure. It reads no `gateway.toml`. Where the command cannot run, the switch is any file at its path, and is set by hand, unrecorded: `touch ~/.local/share/agent-inbox/WRITES-DISABLED`; `enable` clears it, with its record.
4. Erase it with Find My, which destroys its keys.
5. Remove its peer from the WireGuard configuration.

A lost iPad is never notified, so step 1 is enough for it.

## Notifications through Home Assistant

The app cannot notify by itself: a free personal team has no push of its own, and nothing wakes the app when a question arrives (the design's §9.1). So the gateway posts each item that may interrupt John to a webhook of his Home Assistant, whose companion app notifies his iPhone. A tap on a notification's button comes back from Home Assistant to hera's `POST /v1/ha/answer`, and the package's failure reports to `POST /v1/ha/report`, both on the LAN listener alone (the design's §9, §14.1 and §14.2; the contracts' C7). What notifies is a blocking poll or yes/no, a steward's question among them, and a time-sensitive notice of the gateway's own; everything else waits in the app. An answer given from a notification is recorded under the pseudo device `ha`, with the iPhone's id beside it in the audit, and never under an enrolled device (C7.7).

It is off until `gateway.toml` holds the five keys `ha_host`, `ha_secret_sha256`, `ha_user_id`, `ha_watch_id` and `ha_iphone` (above, "State and `gateway.toml`"). Until then nothing is composed, queued or posted, no nonce is issued, the health snapshot's `notifier.state` is `off`, and `/v1/ha/*` answers 404. Everything in this section is John's own act, at Home Assistant, on his devices or at hera: the build ran none of its commands, and no session runs one for him.

### What John does first

Each is his own act, in this order. The tests come first, as the design's §16.2 has it and as the package's own README does (`homeassistant/README.md`, "Before you start"): they need neither the gateway nor the package, and what they show may change the package before he installs it.

1. **The six by-hand tests** of the design's §16.2, from Home Assistant's own service calls, with no gateway and no package. They show what the companion app does where Home Assistant does not document it, and so what the gateway may stand on:

   | The test | What it settles in the gateway |
   |---|---|
   | Text input on the Watch for a Home Assistant notification | whether a reply typed on the Watch arrives as `reply_text`, which the intake's reply path requires (C7.3). No notification carries Reply before phase 2D, so nothing waits on it yet |
   | A background button tapped while Home Assistant is unreachable: dropped, or delivered late | what a late tap meets. The gateway sets nothing by it: it takes a tap only while its nonce is unused and under 24 hours old and its item open and unchanged, and any other gets `Not sent` under the item's tag (C7.5) |
   | Double Tap on a notification whose first button is a nondestructive Later and whose answers are destructive, and what an `authenticationRequired` button does on the Watch | the order of the buttons the gateway sends (C7.2): Later first on a risky or protected item and on one with no recommendation, so that a double tap only dismisses, and the recommended answer first on a routine item that has one. The gateway cannot see the unlock: it marks a risky or protected answer's button `destructive` and `authenticationRequired`, takes such an answer only on a nonce issued for a button so marked, and iOS is what asks |
   | A custom-scheme `uri` opening the app from the Lock Screen, and what it does on the Watch | Open, and a plain tap on the notification: the link `agentinbox://item/<tag>`, or `agentinbox://stream` on the summary, which the gateway puts in every notification. Nothing comes back to the gateway from either |
   | Local Push on a home SSID, and the relay's fallback after 10 s | what the day's count means. The gateway cannot tell which notification went by Local Push, so it counts every body that Home Assistant accepts against the relay's 500 a day, and narrows what it sends from 300 and from 450 (below, "When it fails") |
   | Time-sensitive notifications breaking through his actual Focus modes, and active ones waiting behind them | the levels the gateway sends: `time-sensitive` for its own health notices, and `active`, then `passive`, for blocking items, so that his Focus modes stay his quiet hours (the design's §9.6). Nothing in the gateway is set by it |

   The events of these tests also show the two ids that `gateway.toml` takes, John's `user_id` and the Watch's `sourceDeviceID` (the package's step 9). Where a test shows something other than the package and the contracts assume, other event fields than `sourceDeviceID` and `sourceDeviceName`, no `reply_text` on the Watch, or another log name for a failed notify, the package changes first (`homeassistant/README.md`, "Tests"), and the gateway follows in two places: `ha_watch_id` and C7.4's reading of a report.

2. **The Home Assistant package**, once the tests are done and the package is as they leave it: steps 1 to 8 of `homeassistant/README.md`, on Home Assistant's host. They end with the script tried by hand, which needs no gateway.

### The two weeks of figures

The design's §16.2 ships notifications once those tests pass and John has two weeks of figures on the waits at idle prose questions (its §17, decision 4). The figures come from `gateway/bin/agent-inbox report`, which reads the store and writes nothing: its line `Waits at idle prose questions` gives how many ended, their median and their 90th percentile, and how many still wait, over the last 14 days, or over `--days N`, and `--json` prints the whole report as one line. The gate is John's to keep or to waive (the coordinator's ruling of 2026-11-13), and the build did not wait for it: the notifier is built whole, and stays off until he writes its configuration.

### What John configures

Five keys of `gateway.toml`, set together, the webhook's address in hera's login keychain, and the transport. Read the iPhone's id first: `agent-inbox devices` reads no `gateway.toml`, while a `gateway.toml` that holds some of the five keys and not all is refused, by the gateway and by every command that reads it.

| Key | Where its value comes from |
|---|---|
| `ha_host` | Home Assistant's IPv4 address on the home LAN: the address from which hera sees its calls come. A call from any other address is refused, `ha_source` |
| `ha_secret_sha256` | the hashing line of the package's step 9 (`homeassistant/README.md`), a `python3 -c` line, run on Home Assistant's host at a prompt that does not echo: 64 characters of lowercase hex. The secret itself never comes to hera |
| `ha_user_id` | John's user id in Home Assistant, from his Home Assistant profile. It is the `user_id` in the context of the event that the package's step 9 shows for a tap of his, which is what the gateway compares: a tap by any other user is refused, `ha_user` |
| `ha_watch_id` | the Watch's `sourceDeviceID`, from the by-hand tests and the package's step 9; or `""`, with which no answer is recorded as the Watch's |
| `ha_iphone` | the iPhone's device id, twelve lowercase hexadecimal digits, as `gateway/bin/agent-inbox devices` prints it (above, "Pairing a device"); `agent-inbox pair` printed the same id, as `paired <device id>`. The notifier works only while that device is an active one of platform `ios` |

**The webhook's address** is no key of `gateway.toml`, since the id in it is a bearer secret. It is a generic-password item of hera's login keychain, which John makes by typing the address himself:

```sh
security add-generic-password -s agent-inbox-ha-webhook -a agent-inbox -T /usr/bin/security -w
```

`-w` comes last and takes nothing, so that `security` asks for the address at a prompt and it enters no shell history: `https://<Home Assistant's host>:8123/api/webhook/<agent_inbox_webhook_id>`, the id as Home Assistant's `secrets.yaml` holds it (the package's step 2). `-T /usr/bin/security` puts that program on the item's access list, as the tag key's is, so that the gateway reads the item under launchd with no prompt: once, at its start, by `/usr/bin/security find-generic-password -s agent-inbox-ha-webhook -w`, and only while `gateway.toml` holds the five keys. To change the address, the same command takes `-U`, written before `-w`, since a word that follows `-w` is stored as the address itself, and an address out of form stops the gateway's next start: `security add-generic-password -U -s agent-inbox-ha-webhook -a agent-inbox -T /usr/bin/security -w`. The address is `http` or `https`, a host, an optional port and the path `/api/webhook/<id>`, the id 16 to 128 characters of letters, digits, `_` and `-`, and nothing else: no user, no query and no fragment. It is never written to a log or to the audit, and hera holds neither Home Assistant's secret nor any token of it.

**The transport** is John's choice, made by the address's scheme and the two optional keys:

| The choice | In `gateway.toml` | What the gateway does |
|---|---|---|
| `https`, pinned | `ha_webhook_pin = "<64 lowercase hex>"` | reads Home Assistant's certificate once the TLS handshake is done and before it writes the request, and goes on only when the SHA-256 of that certificate's SubjectPublicKeyInfo is the pin, so that the webhook's id never reaches a server whose key is not the pinned one. It checks nothing else of the certificate: no chain, no name and no date. This is the choice for a certificate that Home Assistant signed itself or that a private authority signed |
| `https`, verified | neither key | verifies the certificate, for the address's host name, against the certificate authorities that Python's default context loads in the gateway's own environment under launchd, which are not the login keychain's. Whether that environment gives Python the authority that signed Home Assistant's certificate is John's to check before he relies on it; a private authority takes the pin |
| `http` | `ha_webhook_http = true` | posts with no TLS, and only to an IPv4 address in 10/8, 172.16/12 or 192.168/16 |

The pin is the SHA-256 of the key, formed as the app's pin of hera is, and this prints it, 64 characters of lowercase hex, for the certificate that answers at Home Assistant's address:

```sh
openssl s_client -connect <Home Assistant's host>:8123 -servername <Home Assistant's host> </dev/null 2>/dev/null | openssl x509 -pubkey -noout | openssl pkey -pubin -outform DER | openssl dgst -sha256 -r | cut -d' ' -f1
```

`-servername` sends the host's name with the handshake, as the gateway's own call does: macOS's own `openssl` sends none unless told, and a server that picks its certificate by name would then answer with another certificate than the one the gateway meets. Leave it out only where the address's host is an IP literal, for which the gateway sends none either. Run from hera the line pins whatever answered there, so compare it with the same line's last four commands run on Home Assistant's host over its own certificate file (`openssl x509 -pubkey -noout -in <the certificate>`, then the rest). A certificate renewed on the same key keeps its pin; a new key takes a new pin and a restart, and until then every post is refused before the request is written.

**The risk of `http`**, in so many words: the webhook's id is a bearer secret, and with `ha_webhook_http = true` it and every nonce cross the LAN in the clear, with the whole text of every notification. Whoever can read the traffic between hera and Home Assistant then reads each question John is asked, can post to the webhook, which puts a notification of their own making on his phone through the fixed script, and holds each button's nonce, which the gateway still takes only with Home Assistant's secret, from `ha_host`, for John's user. Choose it only where Home Assistant serves no TLS and the LAN between the two hosts is one John trusts as he trusts the hosts.

An `http` address without `ha_webhook_http = true`, with a pin, or to any other host, a name among them, and an `https` address with `ha_webhook_http = true`, each stop the gateway's start.

### Turning it on

1. With the iPhone paired, the keychain item made and the keys written, restart the gateway, at hera's screen: `launchctl kickstart -k gui/$(id -u)/org.newartisans.agent-inbox`. It reads `gateway.toml` and the keychain item once, at its start. Check that the keychain asks nothing on hera's screen for the new item, as at the first start (above, "Setting up hera", step 5): a prompt is answered with Always Allow, and the gateway restarted again, since the read is given 30 s and no more.
2. Check that it started: `gateway.log` shows `server.started`. A `gateway.toml` that is refused, and an address that cannot be read, is out of its form, or whose transport is refused, stop the whole gateway and not the notifier alone: `gateway.log` shows `server.failed`, `launchd.log` the sentence, which names the rule and the key and never the address, launchd tries again every 10 s, and the app finds hera unreachable meanwhile.
3. The health snapshot's `notifier` then reads `"state": "ok"`, with `sent_today`, `limit` 500 and `mode` `normal`; the app's health view shows the snapshot. It reads `off` while the device that `ha_iphone` names is not an active one of platform `ios`: `/v1/ha/*` is then served, an answer is refused `ha_device` and a report is taken, and the notifier turns on by itself once that device is active.
4. What was already in the stream never notifies, the open health notices among them: only an item that the store first holds in the stream after the notifier turned on. So the first card is the next blocking question's, 20 s after it arrives, the debounce, and later while John is at its session or has touched the app within the last 60 s, which is presence. A time-sensitive notice waits its 20 s too, and is never held back for presence.

### When it fails

Nothing about it is silent. The gateway raises four notices, all time-sensitive, which the app shows in the stream:

| The notice | When, and how it ends |
|---|---|
| `Notifications down: Home Assistant unreachable since {time}` | a post has gone unaccepted through 120 s, the gateway trying again after 5, 10, 20 and 40 s and then every 60 s, and the blocking items that fall due while posts go unaccepted arrive as one summary once a post is accepted again; or the package reported a failed notify within the last 10 minutes, which it does for every warning and error of the companion app's notify module, the inbox's or not. A reported failure alone holds nothing back: each card is still posted as it falls due. It is the one notice never sent to Home Assistant, which cannot carry word of its own failure. It clears by itself, `Running again {time}`, once neither holds: a post was accepted or nothing is left queued, and the 10 minutes have passed |
| `Home Assistant's limit: {n} of 500 today` | the package reported that the relay's rate limit was met. One a UTC day; it stays until John reads it |
| `Notification answer refused: {secret, host or user}` | a call to `/v1/ha/*` carried a wrong secret, came from another address than `ha_host`, or, with both right, named another user than `ha_user_id`: the one sign of a forged call. One notice for the episode, which ends after 24 hours without such a call; it stays until John reads it. Three calls to `/v1/ha/answer` refused for the secret or the host within 10 minutes trip the breaker, its cause `ha-refused`, and every write then waits for John's reset from the app |
| `Gateway restarted with {n} unsent notifications`, or `1 unsent notification` for one | a start found notifications still queued. The first notifications of blocking items among them arrive as one summary, and the rest are posted as they stand; it stays until John reads it |

The app's freshness line says it too, in three segments, from the health snapshot's `notifier` (C10.2):

- `Notifications down since {time}`, while `notifier.state` is `down`;
- `Notifications limited to summaries: {n} of {limit} today`, from 300 bodies accepted in a UTC day: a burst then gets one notification of its own, and the rest join the summary;
- `Notifications limited to health notices: {n} of {limit} today`, from 450: no blocking item gets a notification of its own, and one summary goes at most once an hour, while the time-sensitive notices go on.

On the phone, a tap that hera refused or could not take ends in a passive line under the item's tag with no buttons: the gateway's own, as `Not sent`, `Not sent: the question changed` or `Not sent: answers paused on hera`, or the answer automation's `Not sent: hera did not answer` and `Not sent: hera refused the answer`, where hera gave no answer or refused before it could say a line itself.

`gateway.log` names each failure by its event and never by any text, nonce or address: `ha.post_failed`, with the tag, what was posted and the cause, `timeout`, `connect`, `tls`, `pin`, `status` or `reply`, or `error`, a fault of the gateway's own in the attempt, with the error's class; `ha.refused`, a call with a wrong secret, by its listener; `ha.report`, a failure that the package reported, `rate_limited` or `notify_failed`, by its kind and its tag, with its detail by length and hash alone; `ha.invalid_call`, a body that the script refused, by the names of its fields, one line for each; and `notifier.step_failed`, a fault of the gateway's own. A call that carried the right secret is in the audit instead, taken or refused, as `ha-answer` with its verdict, and so is each body that Home Assistant accepted or that was dropped unposted, as `ha-notify`.

### Losing the iPhone

Revoking the iPhone is the first step of "When a device is lost" (above), and it stops the notifier: every unused nonce is voided, the queue is dropped, nothing more is sent, and each tap of a card that the lost phone still shows is refused, `ha_device`. A new iPhone is brought in by these acts, in this order:

1. pair it (above, "Pairing a device"), and read its id from `gateway/bin/agent-inbox devices`;
2. in Home Assistant's `secrets.yaml`, name the new phone's notify action as `agent_inbox_notify_action`, and restart Home Assistant (the package's steps 2 and 7);
3. put the new id in `gateway.toml` as `ha_iphone`, and the Watch's `sourceDeviceID` as `ha_watch_id` where that changed;
4. restart the gateway.

That start is a turning on, as the first was: nothing that was already in the stream notifies, the nonces issued before stay void, and the cards that went to the lost phone are ended in the store with nothing sent for them.

### Turning it off

Remove every `ha_` key from `gateway.toml`, the two optional ones with the five, since some without the others are refused, and restart the gateway. Nothing is then composed, queued or posted, and `/v1/ha/*` answers 404. That start clears an open `Notifications down` notice, settles an open limit or refusal episode, each notice left for John to read, and drops what the queue holds. It sends nothing to the phone, a clear included: the cards on it stay as they are, and a tap of an answer on one ends in the automation's `Not sent: hera refused the answer`. The keychain item may stay, since nothing reads it without the keys. The store stays at the version this build gave it (below, "Rolling back").

## Rolling back

Rolling back is stopping the gateway (§12.11), so that it stays stopped. `launchctl bootout` alone lasts only until the next login: the plist stays in `~/Library/LaunchAgents`, which launchd loads at every login, and with `RunAtLoad` and `KeepAlive` the gateway comes back, serving the app and carrying answers through the approved copy. So, in this order, from the repository's root:

1. `gateway/bin/agent-inbox disable`. The kill switch, `WRITES-DISABLED` in the state directory, refuses every write from the app from then on, and lasts across restarts, so that a gateway that comes back writes nothing; it reads no `gateway.toml`. The gateway still serves reads meanwhile.
2. `launchctl bootout gui/$(id -u)/org.newartisans.agent-inbox`. launchd stops the gateway, with SIGTERM, and forgets the agent until the next login, which loads it again from the plist.
3. `launchctl disable gui/$(id -u)/org.newartisans.agent-inbox`. launchd loads the agent no more, at a login or after a reboot, until it is enabled again; this is kept across reboots. Removing the plist from `~/Library/LaunchAgents` does the same.

Each leaves the state directory as it is: the store, the paired devices, the approved router copy and the TLS identity, so that a gateway resumed serves the same devices through the same copy; meanwhile the devices find hera unreachable. To resume, the reverse: `launchctl enable gui/$(id -u)/org.newartisans.agent-inbox`, then `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/org.newartisans.agent-inbox.plist`, with the plist copied back first if it was removed (step 5 above), then `gateway/bin/agent-inbox enable` once the gateway has started.

Discord goes on as before throughout. R1 and R2 change Discord's own paths too, so they roll back by their own reverts, with John's word before the reload. R6 and R8 revert together, the same way: until John approves a commit without them the gateway goes on running the copy he approved, and from then on it serves `Needs the pane for now` on every Reply, Chat from a card and one-time answer (C8.9).

**The store's step to version 7 is one-way.** The first command of this build that opens a store of version 6, `serve` among them, adds the notifier's four tables to it, `ha_nonces`, `notifications`, `ha_queue` and `ha_arrivals`, whether or not `gateway.toml` holds the notifier's keys, and keeps every row it had. Nothing takes it back: a gateway of an earlier build refuses the store, `the store has schema version 7; this gateway reads version 6`, and removing the `ha_` keys does not change its version. So rolling back is stopping this gateway, as above, and never running an earlier build on its state directory. Whoever means to return to an earlier build copies `inbox.sqlite3` aside before this build first opens it, with the gateway stopped, and with `inbox.sqlite3-wal` and `inbox.sqlite3-shm` where they stand beside it; what the gateway then does is not in that copy.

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

While it serves, the engine ticks every 5 s; agent-deck is read every 10 s for hera's sessions, every 60 s for each remote's and every 30 s for the conductors; agent-mail is read every 60 s for the topics (`agent-mail channels`) and every 5 minutes for hera's mail pause (`agent-mail doctor`), those two command lines and no other, a read that fails leaving each as its last good read had it while health's `sources.channels` or `sources.mail_doctor` says `unreadable`; each hold is applied at its due time; the refresh results are read, and the pending devices dropped, every minute; where `gateway.toml` holds the notifier's keys, the notifier steps every second and at each change the gateway announces, and the answer intake looks every 5 s for an answer or a reply accepted from a notification whose hand-over failed or never began, and settles it from its owner's record, `Not sent` where nothing was typed and `Uncertain` where that cannot be known (above, "Notifications through Home Assistant"); and the log is compacted and the store pruned every hour. SIGTERM, which `launchctl bootout` sends, stops it, and so does Ctrl-C at a terminal: it stops listening first and ends the open event streams, within 2 s; gives a request still at work 5 s, then cancels it and gives it 5 s more to end; then gives its loops 35 s: a discussion submit, whose R2 is given 25 s, ends within them, and so does a call to R1 or to agent-deck that finishes within them, though each is given 90 s; one still at work then is cut off, to be settled at the next start. The tasks that carry the answers accepted from notifications are given the same 35 s beside the loops, and one cut off is logged as `server.cut_off` with its answer's id and settled at the next start too. From the stop on, no hold is begun: one that falls due, a hold of 0 among them, stays held, and the next start drops it, `Not sent: gateway restarted`. These bounds come to 47 s, within the 60 s that the LaunchAgent gives a stop (`ExitTimeOut`) before launchd kills the gateway. A gateway that cannot start, or stops on a fault, writes `server.failed` to `gateway.log`, by the fault's class alone, and then one line to stderr, which under launchd is `launchd.log`, saying what the fault was; and launchd starts it again. A fault that leaves no log to write, as a state directory that cannot be made, is that line alone, and so is a second `serve`'s refusal (above).

## The development gateway

The Simulator pairs only with the development gateway (the design's §13.3 and §18). It keeps its state in `~/.local/share/agent-inbox-dev`, listens on `127.0.0.1:7444`, takes no factor, and answers through a fixture fleet of its own: tmux sessions on a tmux server under its state directory's `tmux/`, and director stores under its `fleet/`, which the approved router copy makes and reads. It never touches the live tmux server, the live director's data or the mailbox: in development, `agent_deck` is always `gateway/devbin/agent-deck` and `agent_mail` always `gateway/devbin/agent-mail`, the fixture fleet's stand-ins, and `factor` always `none`, whatever `gateway.toml` says. It stays off Discord by the approved copy's own rules, not by anything of the gateway's: the launcher leaves the copy's Discord configuration where it is, the live bot's, and the copy posts nothing for a question it never published or for a discussion with no thread, which is all the fleet makes. The end-to-end tests check the fleet's stores for that after each path (above, "Set up and test"); a commit that changed those rules would post the fixture's text from `dev-fleet run`, so a commit is read before it is approved into the development store, as one for production is. Each `--env dev` command reads that `gateway.toml`, so it is made first, once, with the state directory, naming hera's loopback address for both listeners:

```sh
mkdir -p -m 700 ~/.local/share/agent-inbox-dev
printf 'lan = "127.0.0.1"\nwg = "127.0.0.1"\n' > ~/.local/share/agent-inbox-dev/gateway.toml
```

Then, from the repository's root:

1. The fixture fleet: `gateway/bin/agent-inbox --env dev dev-fleet up`. It starts the fleet's five panes, `dev-menu`, `dev-prose`, `conductor-dev-steward`, `dev-permission` and `dev-positron`, on the fleet's own tmux server, and makes its director stores through the approved copy's own `connect()`; `dev-fleet status` says which of them run. The fleet lists more than its panes, so that the dashboard has a row for every status word (step 6): fifteen sessions more on hera, the director's (`conductor-dev-director`), `conductor-dev-ops` and the second steward's (`conductor-dev-quiet-steward`) among them; a remote host, `dev-remote`, with two sessions; four conductors as agent-deck names them, the director, the stewards `dev-steward` and `dev-quiet-steward`, and `dev-ops`, which is neither and so has a session's row and no Conductor's; and three topics, `dev-fleet`, `dev-quiet` and `fleet`, in the order agent-mail lists them, by name. A listed session has no pane: its Pane shows its last response, and a message sent to it is refused, the stand-in having no pane to type into; `dev-positron`, `dev-prose` and the steward are the ones to chat with. Two stand-ins answer for the fleet, each from the state directory's `fleet/fleet.json`: `gateway/devbin/agent-deck` for agent-deck, and `gateway/devbin/agent-mail` for agent-mail, which answers `channels` and `doctor` and refuses every other call. `up` runs the approved copy, so it refuses until one is approved: on a state directory that has none yet, approve the conductor's HEAD first, `gateway/bin/agent-inbox --env dev approve-router`, for the stores alone, and then come up. A fleet left running by an earlier build is brought down first, `dev-fleet down`: `up` refuses to start beside one, saying so, and after the `down` it writes the fleet's files again. On a fleet that is up, `up` starts only the sessions that are gone, each as its files leave it: a menu or dialog still open is drawn again, the dialog in the form it was last opened in (`dev-fleet menu dev-permission --esc` or without the flag), and one already answered comes back as a composer below what the session last said.

2. The director's R6 and R8, approved with the fleet up: `gateway/bin/agent-inbox --env dev approve-router <the director's R6 and R8 commit, by its full id>`. Approve by id, not the conductor's HEAD, which carries none of R1, R2, R6 or R8. Approve with the fleet up: in development the launcher runs nothing while the fleet's tmux directory is absent, so a copy approved before `dev-fleet up` shows all five capabilities false until they are read again: by a gateway that serves, at its next tick once the fleet is up, and then no more often than once a minute until a read succeeds (`copycaps.unread` in `gateway.log` names the first that fails, and again one that fails otherwise); else at the gateway's next start.

3. The fleet's loop, in a terminal of its own: `gateway/bin/agent-inbox --env dev dev-fleet run`, until Ctrl-C. It stands in for the director's scanner and discussion worker, which the production gateway leaves to the director and has no pass of its own for (§7.4 step 3). At once and then every 60 s it scans (the launcher's `dev-scan`): each question the fleet asks, the menu of `dev-menu` and the dialog of `dev-permission` while each is open and the response of `dev-prose` while it ends with a question, is offered to the approved copy's own `discord_qna.register`, as the scanner offers what it reads on a pane, and the pass that pages them is written to the fleet's `state.json`: it names every session of the fleet, asking or not, as the scanner's pass names every session it monitors, and it completes in the second after its last registration, as the scanner's pass runs on after it registers, so that the pass which registers the permission dialog also gives John its card (the gateway holds a dialog's card until a pass has completed after its row was made). Every 5 s it runs the copy's own `direct_threads.tick()` once (`dev-tick`). A pass that fails ends the loop, with its reason on stderr; `dev-fleet run` starts it again. One pass at a time, for a check: `dev-fleet scan` prints the router row the copy gave for each question, `null` for none; `dev-fleet worker` ticks once; `dev-fleet register` scans once and prints the menu's row; and `dev-fleet bind <title>` binds the fixture session an active discussion through the copy's own `direct_threads.save` and prints the discussion's id; the discussion is opened 60 s before now (the launcher's `dev-bind`), since the director's line holds a reply from the inbox as not sent while the opening it follows has stood under 20 s.

4. The gateway and the Simulator, as before. The gateway, in a terminal of its own: `gateway/bin/agent-inbox --env dev serve`, until Ctrl-C. The Simulator, paired while the gateway serves: `gateway/bin/agent-inbox --env dev pair --name Simulator`. It asks for no factor and prints the link on its own line, which `xcrun simctl openurl booted '<link>'` opens in the booted Simulator; then `y` at the comparison code.

5. The dialog paths, one line each: what to tap in the Simulator, and what the fixture's pane then shows. A pane is read, without typing into it, by `env -u TMUX TMUX_TMPDIR=$HOME/.local/share/agent-inbox-dev/tmux tmux capture-pane -p -t <session>`, the sessions named `agentdeck_dev-menu_de0e0001`, `agentdeck_dev-prose_de0e0002`, `agentdeck_conductor-dev-steward_de0e0003`, `agentdeck_dev-permission_de0e0004` and `agentdeck_dev-positron_de0e0005`. Where the approved copy lacks the route, the card says `Needs the pane for now` instead.
   - `dev-menu`, an option: tap `Permissive` on its card; the pane shows `⏺ Using Permissive for the evaluation.` above an empty composer.
   - `dev-menu`, Reply (R6's `text`): tap `Reply` and send one line, of any length up to 2,000 characters; the pane's row 3 shows the line in place of `Type something.`, a long one wrapped onto lines indented under it, then `⏺ Using <the line> for the evaluation.` To see a draft that does not verify: `touch ~/.local/share/agent-inbox-dev/fleet/MANGLE-DRAFTS`, and the pane draws what is typed with its first character twice; the Reply then reads `Not sent: the typed text did not match; nothing entered`, the row shows `Type something.` again, and the card comes back to be answered. Remove the file to end it; `dev-fleet reset` removes it too.
   - `dev-menu`, Chat (R6's `chat`): tap `Chat`; the pane shows `⏺ What would you like to clarify about the policy?`, and the session's chat opens; each message sent there shows on the pane as `> <the message>`, and dev-menu's scripted reply joins the chat.
   - `dev-prose`: tap its card, which is its chat, and send a message; the pane shows `> <the message>`, and the chat takes the reply `Append speed it is: …`. Its second reply ends with a question, which the next scan pages again.
   - `dev-prose`, bound to a discussion (R2): after `dev-fleet bind dev-prose`, a message sent in its chat reads `Saved`; within 5 s the loop's worker types it into the pane, under the lead the director gives an app's turn (`Question/context:`, then `John:` and the message), reads the reply at its next pass, and the reply joins the chat at the gateway's tick after that. On the director's line from 8290d01 on, a second message handed over less than 20 s after that reply joined is held by the worker with nothing typed, and reads `Held: nothing sent`, with Send again; one sent later is typed. Send again retries the same discussion, as a new turn of it and never by the direct route: tapped once the 20 s have passed, the message reads `Saved` and the worker types it under its question at its next pass; tapped sooner, it is held again.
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

   The director's session and the two stewards' are shown as their conductors' rows, `director`, `dev-steward` and `dev-quiet-steward`, under Stewards and conductors, and not again under `Sessions · hera`, though the header's `hera 19` counts them: the table's `conductor-dev-director` and `conductor-dev-quiet-steward` are read there, by their conductors' names (the contracts' C3.7, the app's sections). `conductor-dev-ops`, which is neither's, is a session's row among hera's, with the mark `conductor`; and a session that reads Needs you, the steward's among them, is listed under Needs you by its own title.

   Once `dev-fleet run` (step 3) has made its first pass and the gateway's next tick has read it, `dev-stalled` reads Stale, `no pane progress since <HH:MM>`, and `dev-menu`, `dev-prose`, `dev-permission` and the steward read Needs you, `1 waiting on you`. Until then `dev-menu` and `dev-permission` read Needs you by their open menus alone, `menu open, not yet in the inbox`, and `dev-prose` reads Idle; the steward reads Needs you from the start, its STATUS saying `waiting-john=1`.

   The steward turns Stale by itself, which is the fixture's nature and no fault: its STATUS is stamped when `up` writes the fleet and again when `dev-1` is answered (step 5), and nothing ticks it between, as a real steward's heartbeat would. Its tick is 15 minutes, so 30 minutes after `up` its Conductor's `steward.stale` is true, while the session still reads Needs you for `dev-1`; once `dev-1` is answered the session reads Idle, `at its prompt`, and 30 minutes after the answer Stale, `no STATUS since <HH:MM>Z`, for as long as the fleet's files stand.

   An open chat with a reply counts as waiting: a chat in the stream is one of its session's asked items (C3.8), as a poll is. So `dev-prose` still reads Needs you, `1 waiting on you`, after its question is answered in its chat and the reply has joined, and so does the steward after `dev-1` once Digest or More has opened its chat, until the chat is Done for now; the steward reads Idle after `dev-1` only while no chat of its is in the stream.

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

### The fake Home Assistant

The fleet carries a Home Assistant of its own (the contracts' C4.6), so that the notifier, the answer intake and every line the phone would show run on the development gateway with nothing of John's Home Assistant, his devices or the keychain. It is two commands, each refused by a production configuration, exit 1 with the reason on stderr, as every `dev-fleet` command is:

- `gateway/bin/agent-inbox --env dev dev-fleet ha`, in a terminal of its own until Ctrl-C, serves the fake's webhook at `http://127.0.0.1:7445/api/webhook/<id>`. It reads each body by the package's own rules, the script's template of `homeassistant/packages/agent_inbox.yaml` rendered with jinja2 and PyYAML (above, "Set up and test"), so that a body the fake takes is one the script takes. It reads a body as JSON only where the request's `Content-Type` holds `json`, as Home Assistant's webhook does, so that a post without that header is refused as no call at all. It answers 200 whatever the result, as Home Assistant's webhook does, and for a body the script would refuse it shows nothing and posts the script's `invalid_call` report to the gateway.
- `gateway/bin/agent-inbox --env dev dev-fleet tap` taps a button on the fake's phone: it posts to the development gateway's `/v1/ha/answer`, on its LAN listener, what the package's answer automation would post. It reads the fake's record and needs no running `dev-fleet ha`.

**Its two files** are in the state directory, each mode 0600, made at `dev-fleet ha`'s first start and kept from then on, through a `dev-fleet reset` too:

- `ha-secret`, the header secret that its taps and reports carry. The gateway never reads it: it holds the hash alone, as production does.
- `ha-webhook-url`, the fake's webhook address with a random id, which the development gateway reads at its own start, where production reads the keychain.

What the fake took and what was tapped is its record, `fleet/ha/calls.jsonl` under the state directory, one line for each call, tap and report. The phone is read from it: the notification that stands under a tag is the newest one the script took, until a clear for the tag or a tap of one of its buttons other than Open. The record holds nonces, as Home Assistant itself does, and `dev-fleet reset` removes it.

**The six lines.** At each start `dev-fleet ha` prints what `gateway.toml` takes for it:

```toml
ha_host = "127.0.0.1"
ha_secret_sha256 = "<the SHA-256 of ha-secret, 64 lowercase hex>"
ha_user_id = "devuser"
ha_watch_id = "dev-watch"
ha_webhook_http = true
ha_iphone = "<the paired iPhone's device id>"
```

Run it once before the gateway is started with them, since it makes `ha-webhook-url`, without which a gateway that has them does not start. Then put the six into `~/.local/share/agent-inbox-dev/gateway.toml`, the last with the id that `gateway/bin/agent-inbox --env dev devices` prints for the paired Simulator, which stands for the iPhone in development; as printed, that line is a placeholder, and `gateway.toml` is refused with it. Then start the development gateway again (step 4). The first card needs a question that arrives after that start, since what was already in the stream never notifies: `dev-fleet menu dev-menu` or `dev-fleet menu dev-permission` (step 7), then the loop's next scan. An answer from a card goes through the approved copy's R1 as the app's does, so the copy is one that carries R1 (step 2).

**How a tap is made.** With no arguments, `dev-fleet tap` lists the notifications that stand, one line of JSON each: the tag, the level, the title, the body, and each button by the word a tap takes. `dev-fleet tap <tag> <button>` taps one, `<button>` an option's key, `read`, `later` or `open`, and `reply`, with `--text <text>`, or `done` for the day a notification carries them. `later` is dropped, as the automation drops it, and `open` prints its link: neither posts. Any other is posted with the secret from `ha-secret`, as the user `devuser` on the device `dev-iphone`, and the command prints the status, the response, which is read as JSON only where the gateway served it as `application/json`, as Home Assistant's `rest_command` reads one, and `fallback`, the line that the answer automation would then send of itself, `Not sent: hera did not answer` or `Not sent: hera refused the answer`, which stands under the tag from then on. It exits 0 for a 202, for `later`, for `open` and for a listing, and 1 otherwise, the refusals it was run to show among them.

A blocking card goes 20 s after its question arrives, and waits while the app is in front and was touched within the last 60 s, which is presence: put the Simulator's app in the background, or leave it untouched for a minute.

| Flag | What it is for |
|---|---|
| `--unlocked` | the phone is unlocked. A button that asks for the unlock, as a risky or protected answer's does, is not run without it: `needs unlock` on stderr, nothing posted, exit 1. The tap without it and the tap with it are the two steps of a risky answer |
| `--stale` | taps the button in the newest recorded body under the tag that carried it, though a replacement, a clear or an earlier tap has since removed it: a late tap, a replay, `nonce_used`, or a voided nonce, `nonce_invalid` |
| `--watch` | taps on the Watch, `dev-watch`, so that the answer is recorded as the Watch's |
| `--action <identifier>` | posts that identifier as it stands, forged or malformed, whatever stands under the tag: `ha_action`, or `unknown_tag` |
| `--user <id>`, `--no-user` | another user's id, or none, as an event that no user's device fired carries: `ha_user` |
| `--secret <text>` | another header secret than the fake's: `ha_secret`. Three within 10 minutes trip the breaker, which John then resets from the app |
| `--report <kind>`, with `--detail <text>` | taps nothing and takes no tag: it posts the package's failure report to `/v1/ha/report`. `rate_limited` with a detail that holds `rate limit` shows the limit's notice; `notify_failed`, or `rate_limited` with any other detail, shows `Notifications down` for 10 minutes; `invalid_call` raises no notice. It prints the status, and exits 0 for a 200 |

**Home Assistant unreachable** is `dev-fleet ha` stopped: the gateway's posts then fail, after 120 s of them the app shows `Notifications down`, and when `dev-fleet ha` runs again the blocking questions asked meanwhile arrive as one summary. A wrong source host is shown by a `gateway.toml` whose `ha_host` is another address than `127.0.0.1`, and a restart: every tap is then `ha_source`. Three of them within 10 minutes trip the breaker, as three wrong secrets do, and every write of the development gateway then waits until John resets it from the app.

**What the running fleet cannot show** runs in the gateway's tests alone (`tests/test_e2e_ha.py`, `tests/test_ha_intake.py`, `tests/test_policy.py` and `tests/test_compose.py`):

- Reply and Done for now. No notification of this phase carries either: a chat notifies only once it is blocking, which nothing sets on a chat before the director's R7, and no card carries Reply. The intake's `reply` and `done` paths run through the fake's own validation, record and tap in the tests, from a stored chat whose blocking mark the test sets.
- `nonce_expired`, which takes a clock a day on.
- A changed item, a burst past five, a blocking Positron item and an item that does not fit. `dev-fleet menu` opens questions on `dev-menu` and `dev-permission` alone, each with its fixed words, and `dev-positron` asks nothing.
