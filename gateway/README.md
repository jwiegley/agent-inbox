# The agent inbox gateway

The service on hera that turns the fleet's questions, chats and notices into one signed, synced item stream for John's iPhone and iPad, and carries his answers back only through the router's and the discussion store's fail-closed paths. It is one asyncio and aiohttp process on Python 3.14. The design and the wire contracts are under `docs/superpowers/specs/` at the repository's root, and the plans under `docs/superpowers/plans/`.

## Set up and test

From this directory:

```sh
python3 -m venv .venv
.venv/bin/pip install aiohttp cryptography pytest
.venv/bin/python -m pytest
```

Nothing else is installed, and the package is not installed either: pytest's `pythonpath = ["."]` finds `agent_inbox`. Tests marked `hera` need tmux and the conductor venv on hera; those marked `needs_r1r2` need R1 and R2 in the approved router copy.

## The command-line tool

`bin/agent-inbox` runs `python -m agent_inbox` in the venv, from any directory:

```sh
bin/agent-inbox [--env {prod,dev}] [--state-dir PATH] COMMAND ...
```

`--env` chooses the gateway, `prod` by default and `dev` for the development gateway; `--state-dir` replaces that gateway's state directory. Both come before the command. `--help` lists the commands there are.

## State and `gateway.toml`

Each gateway keeps its state in a directory of mode 0700: `~/.local/share/agent-inbox` in production and `~/.local/share/agent-inbox-dev` in development. Its configuration is the file `gateway.toml` in that directory. A key with a value of the wrong type is refused, as is anything but two unicast IPv4 addresses for `lan` and `wg`, and so is a key that is not listed, by its name: a misspelt `positron_hosts` stops the gateway and the command, rather than leaving the list empty. The command says what it refused on one line and exits 2, and so it does for a `gateway.toml` that is missing, cannot be read or is not TOML; `serve` first writes `server.failed`, with the error's class, to `gateway.log`, where the log can be opened. `disable` and `enable` read no `gateway.toml` at all: the kill switch is the state directory's, which `--env` and `--state-dir` name alone, so that a file mistyped never stands in the way of the stop. The store, `inbox.sqlite3`, keeps the environment that made it, and a command of the other environment is refused in one line, exit 2, before it does anything: `--env dev` with production's state directory never pairs a device with development's rules into production's roster, nor does `--env prod` serve the development gateway's devices.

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
| `agent_deck` | `"agent-deck"` | the agent-deck command |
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

What the gateway checks is a program's answer: the helper's exit status, or what `ykman` prints. So the factor proves that John is at hera only while hera is honest. A hostile process of John's can replace the helper, or put a `ykman` of its own first on the PATH, as it can take the gateway's TLS key, its store and the router copy (the design's §13.12 and §14.4). One thing narrows this for `localauth`: the helper runs only while its SHA-256 is the one `agent-inbox factor install` recorded in `gateway.toml`. A helper replaced by a program that does not know of the record is refused, and `factor_helper_mismatch` is logged; a program that rewrites the record too is not stopped.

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

**What hera offers.** hera is a Mac Studio, which has no Touch ID reader of its own. On 2026-11-08 the check above, run from a background session, exited 1 at once, saying `Biometric accessory is not paired.`, so no Touch ID keyboard is paired, and `canEvaluatePolicy` for a companion device alone answered `No companion device was discovered.`, so no Watch was found from there. John's decision of 2026-11-08 is that hera's factor is `localauth`, so its `gateway.toml` says `factor = "localauth"`, and the first check at the keyboard, the one above with the Watch on and near, is his at install (below, "Setting up hera"). Until that check shows the helper asking for the factor, no pairing on hera can be confirmed; `factor = "yubikey"` is the other choice.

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
   TOML
   ```

   The addresses here are placeholders: the file takes hera's own. The leaf certificate carries them, so a change of address means the gateway issues it again at its next start, keeping its key and so its pin.

2. **The tag key**, in the login keychain, with `/usr/bin/security` on its access list, so that the gateway reads it under launchd with no prompt (§18):

   ```sh
   security add-generic-password -s agent-inbox-tag-key -a johnw -T /usr/bin/security -w "$(head -c 32 /dev/urandom | base64)"
   ```

   The gateway reads it once at each start. It names every item's tag (C7.1), so it is made once and kept.

3. **Hera's factor**: the helper built and installed, then its first check at the keyboard, which must exit 0 after an approval and 1 after Cancel (above, "Touch ID or the Apple Watch").

4. **The first router commit**, approved at the terminal, which shows the commit and its six files and asks before it approves: `gateway/bin/agent-inbox approve-router`. Until then every write path stays paused (§16.0).

5. **The check under launchd, then the agent loaded for good**, at hera's screen. From the repository's root:

   ```sh
   cp gateway/launchd/org.newartisans.agent-inbox.plist ~/Library/LaunchAgents/ && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/org.newartisans.agent-inbox.plist
   ```

   The agent starts at once, and at every login after (`RunAtLoad`), and again whenever it stops (`KeepAlive`, at most every 10 s). At its first start, check that nothing asks anything on hera's screen: not the keychain for the tag key, not the firewall for the listeners, and not Local Network for the subprocesses' ssh to the hosts on the LAN (§18). One that asks is answered there, the keychain's with Always Allow (§16.0), and the agent started again with `launchctl kickstart -k gui/$(id -u)/org.newartisans.agent-inbox`, until a start asks nothing. `~/.local/share/agent-inbox/gateway.log` then shows `server.started`. `launchd.log` beside it, the agent's stdout and stderr, stays empty while the gateway serves: every logger's warnings, aiohttp's and asyncio's among them, and Python's own warnings, by the `py.warnings` logger, go to `gateway.log` as `log.warning` or `log.error` lines that name the logger and give its message by its length and SHA-256. A line there is a start that failed or a stop on a fault (below), or a traceback that no logger took.

**Rolling back** is stopping the gateway (§12.11):

```sh
launchctl bootout gui/$(id -u)/org.newartisans.agent-inbox
```

Discord goes on as before. R1 and R2 change Discord's own paths too, so they roll back by their own reverts, with John's word before the reload.

## Serving

`agent-inbox serve` runs the gateway, which is what the LaunchAgent runs. `bin/agent-inbox --env dev serve` runs the development gateway instead, from its own state directory, on port 7444.

At each start, before any hold is applied and before anything is served, it settles what the last stop left in flight, each thing from its owner's record and never by a new call (the design's §4.7, UX-16):

- every hold still pending is dropped, `Not sent: gateway restarted`, and its item comes back to the stream; a chat message still in its hold, whose hold is no longer pending, was never sent, and is `Not sent: gateway restarted` too, its text back in the composer;
- a card that was being sent is settled from its router row: recorded, awaiting confirmation or unconfirmed as the row says, and `uncertain` while the row is still open or cannot be read, since the stopped gateway's launcher may still have pressed a key, or press one yet; a `submitting` row is `uncertain` 90 s after the card was sent;
- a steward answer from DECISIONS.md and then its send's row, and a chat message from its discussion turn or its send's row; a discussion message whose turn is not in the store is `Not sent` only once R2's bound, 35 s, has passed since it was sent, since at a terminal the stopped gateway's R2 may outlive it and save the turn yet, and the gateway settles the younger ones itself once the bound has passed;
- an item left `held` is `uncertain`, through its hold when that was applied, and alone when no hold is left to name it.

Each cut-off call of R1 or R2 is recorded once, and only when its own record is missing. One gateway serves a state directory at a time: `serve` holds `serve.lock` there while it serves, and a second `serve` of the same directory says so in one line on stderr and exits 1.

It then drops the devices and rekeys still pending 10 minutes after their request, compacts the event log, prunes the store, verifies the audit chain, and checks the router copy. A break in the chain is logged as `audit.broken` with its seq, and the gateway serves all the same; `agent-inbox audit verify` says where it is. Last, before it listens, it reads hera's sessions and the conductors from agent-deck once, within 15 s, so that its first tick finds each open item's session and shapes the item as it stood, rather than withholding it as Positron's for want of its session; a remote host's items take that from their first listing, within a minute.

Each of the two listeners is bound on its own. One whose address hera does not hold at the start, WireGuard's while its tunnel is down at login, is logged as `server.listener_failed`, with the listener's name, `wg`, and the error, and tried again every 30 s, each try logged, until it binds and logs `server.listening`; the other serves meanwhile, so that the phone still reaches hera at home. A start at which neither address can be bound fails at once, before it settles anything, with `server.failed`, and launchd starts it again 10 s later. Once both are up, `gateway.log` shows `server.listening` for `lan` and for `wg`, and `lsof -nP -iTCP:7443 -sTCP:LISTEN` lists the two addresses.

While it serves, the engine ticks every 5 s; agent-deck is read every 10 s for hera's sessions, every 60 s for each remote's and every 30 s for the conductors; each hold is applied at its due time; the refresh results are read, and the pending devices dropped, every minute; and the log is compacted and the store pruned every hour. SIGTERM, which `launchctl bootout` sends, stops it, and so does Ctrl-C at a terminal: it stops listening first and ends the open event streams, within 2 s; gives a request still at work 5 s, then cancels it and gives it 5 s more to end; then gives its loops 35 s, so that a call to R1, R2 or agent-deck already at work ends rather than being killed mid-type, and what is still at work then is cut off, to be settled at the next start. From the stop on, no hold is begun: one that falls due, a hold of 0 among them, stays held, and the next start drops it, `Not sent: gateway restarted`. These bounds come to 47 s, within the 60 s that the LaunchAgent gives a stop (`ExitTimeOut`) before launchd kills the gateway. A gateway that cannot start, or stops on a fault, writes `server.failed` to `gateway.log`, by the fault's class alone, and then one line to stderr, which under launchd is `launchd.log`, saying what the fault was; and launchd starts it again. A fault that leaves no log to write, as a state directory that cannot be made, is that line alone, and so is a second `serve`'s refusal (above).
