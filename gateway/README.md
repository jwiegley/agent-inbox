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

Each gateway keeps its state in a directory of mode 0700: `~/.local/share/agent-inbox` in production and `~/.local/share/agent-inbox-dev` in development. Its configuration is the file `gateway.toml` in that directory. A key with a value of the wrong type is refused, as is anything but two unicast IPv4 addresses for `lan` and `wg`; a key that is not listed is ignored.

| Key | Default | Meaning |
|---|---|---|
| `name` | `"hera"` | the gateway's name, which the phone shows |
| `lan`, `wg` | required | hera's address on the home network and on the WireGuard network, the only two the listeners bind: IPv4, neither `0.0.0.0` nor multicast |
| `port` | 7443 in production, 7444 in development | the listeners' port |
| `tz` | `"America/Los_Angeles"` | the zone in which refusal lines compose their times |
| `positron_hosts` | `[]` | hosts whose sessions are Positron work whatever their group |
| `factor` | `"localauth"` in production | the pairing factor, `localauth` or `yubikey`. Development always uses `none`, whatever the file says, and production refuses `none` |
| `conductor_dir` | `"~/.local/share/agent-deck/conductor"` | John's conductor repository |
| `app_repo` | `"/Users/johnw/src/sys/agent-inbox"` | the repository the app is built from |
| `agent_deck` | `"agent-deck"` | the agent-deck command |
| `remote_delivery_proven` | `false` | stays false until the supervised deliveries to andoria-08 of the design's §7.4 step 7 pass |

The smallest file:

```toml
lan = "192.168.1.20"
wg = "10.6.0.1"
```

The production tag key is read from the login keychain, once, at start: `/usr/bin/security find-generic-password -s agent-inbox-tag-key -w` must print 32 bytes in base64. The development gateway keeps its own in `tag.key` in its state directory, made when it is absent.
