# The agent inbox gateway

The service on hera that turns the fleet's questions, chats and notices into one signed, synced item stream for John's iPhone and iPad, and carries his answers back only through the router's and the discussion store's fail-closed paths. It is one asyncio and aiohttp process on Python 3.14. The design and the wire contracts are under `docs/superpowers/specs/` at the repository's root, and the plans under `docs/superpowers/plans/`.

## Set up and test

From this directory:

```sh
python3 -m venv .venv
.venv/bin/pip install aiohttp cryptography pytest
.venv/bin/python -m pytest
```

Nothing else is installed, and the package is not installed either: pytest's `pythonpath = ["."]` finds `agent_inbox`. Tests marked `hera` need tmux and the conductor venv on hera; those marked `needs_r1r2` need R1 and R2 in the approved router copy. `-m "not hera"` leaves the hera tests out; run them with `env -u TMUX`, so that the fixture fleet's tmux is its own. Two of them, in `tests/test_e2e.py`, run the agent-deck that hera has installed: one in a profile of the test's own, with no session in it, and one that reads hera's own listing and the stewards' `meta.json`, writing nothing.

## The command-line tool

`bin/agent-inbox` runs `python -m agent_inbox` in the venv, from any directory:

```sh
bin/agent-inbox [--env {prod,dev}] [--state-dir PATH] COMMAND ...
```

`--env` chooses the gateway, `prod` by default and `dev` for the development gateway; `--state-dir` replaces that gateway's state directory. Both come before the command. `--help` lists the commands there are.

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
| `remote_delivery_proven` | `false` | stays false until the supervised deliveries to andoria-08 of the design's §7.4 step 7 pass |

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

A device's id is twelve lowercase hexadecimal digits: `sqlite3 -readonly ~/.local/share/agent-inbox/inbox.sqlite3 'select device_id, name, state from devices'` lists them.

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

Discord goes on as before throughout. R1 and R2 change Discord's own paths too, so they roll back by their own reverts, with John's word before the reload.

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

While it serves, the engine ticks every 5 s; agent-deck is read every 10 s for hera's sessions, every 60 s for each remote's and every 30 s for the conductors; each hold is applied at its due time; the refresh results are read, and the pending devices dropped, every minute; and the log is compacted and the store pruned every hour. SIGTERM, which `launchctl bootout` sends, stops it, and so does Ctrl-C at a terminal: it stops listening first and ends the open event streams, within 2 s; gives a request still at work 5 s, then cancels it and gives it 5 s more to end; then gives its loops 35 s: a discussion submit, whose R2 is given 25 s, ends within them, and so does a call to R1 or to agent-deck that finishes within them, though each is given 90 s; one still at work then is cut off, to be settled at the next start. From the stop on, no hold is begun: one that falls due, a hold of 0 among them, stays held, and the next start drops it, `Not sent: gateway restarted`. These bounds come to 47 s, within the 60 s that the LaunchAgent gives a stop (`ExitTimeOut`) before launchd kills the gateway. A gateway that cannot start, or stops on a fault, writes `server.failed` to `gateway.log`, by the fault's class alone, and then one line to stderr, which under launchd is `launchd.log`, saying what the fault was; and launchd starts it again. A fault that leaves no log to write, as a state directory that cannot be made, is that line alone, and so is a second `serve`'s refusal (above).

## The development gateway

The Simulator pairs only with the development gateway (the design's §13.3 and §18). It keeps its state in `~/.local/share/agent-inbox-dev`, listens on `127.0.0.1:7444`, takes no factor, and answers through a fixture fleet of its own: tmux sessions on a tmux server under its state directory's `tmux/`, and director stores under its `fleet/`, which the approved router copy makes and reads. It never touches the live tmux server, the live director's data, or Discord: in development, `agent_deck` is always `gateway/devbin/agent-deck`, the fixture fleet's stand-in, and `factor` always `none`, whatever `gateway.toml` says. Each `--env dev` command reads that `gateway.toml` first, so step 1 comes before them all. From the repository's root:

1. The state directory and its `gateway.toml`, which names hera's loopback address for both listeners:

   ```sh
   mkdir -p -m 700 ~/.local/share/agent-inbox-dev
   printf 'lan = "127.0.0.1"\nwg = "127.0.0.1"\n' > ~/.local/share/agent-inbox-dev/gateway.toml
   ```

2. A router copy, approved at the terminal: `gateway/bin/agent-inbox --env dev approve-router`. Until one is, `dev-fleet up` refuses.

3. The fixture fleet: `gateway/bin/agent-inbox --env dev dev-fleet up`; then `dev-fleet status`, which says which of its sessions run; and `dev-fleet register`, which registers the fixture menu through the approved copy's own `discord_qna.register`, as the scanner would, and pages it.

4. The gateway, in a terminal of its own: `gateway/bin/agent-inbox --env dev serve`, until Ctrl-C.

5. The Simulator, paired while the gateway serves: `gateway/bin/agent-inbox --env dev pair --name Simulator`. It asks for no factor and prints the link on its own line, which `xcrun simctl openurl booted '<link>'` opens in the booted Simulator; then `y` at the comparison code.

6. When done: `gateway/bin/agent-inbox --env dev dev-fleet down`, which kills the fleet's tmux server and nothing else, keeping its files and stores for the next `up`.

`approve-router` approves the conductor's HEAD unless it is given a commit. A copy without R1 and R2 serves the fixture menu's card, but an answer to it cannot be recorded, nor a chat message saved, until a commit that carries them is approved; the steward's question is answered through the stand-in by the conductor route, and needs only an approved copy.
