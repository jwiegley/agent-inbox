# Agent Inbox Gateway, Slice 1: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the gateway on hera that turns the fleet's questions, chats and notices into one signed, synced item stream for John's iPhone and iPad, and carries his answers back only through the fleet's existing fail-closed paths.

**Architecture:** One asyncio process (`python -m agent_inbox serve`), loaded by hand as a launchd agent. Read-only readers poll the router's and the discussion store, `state.json`, the steward files and agent-deck's catalog; one sanitizer and a shaper turn them into items in the gateway's own SQLite store, whose append-only event log feeds sync and server-sent events on two TLS listeners. Every write is a signed, typed, held operation, and executors deliver it through the router copy John approved (R1), the discussion queue (R2) or the conductor route, never by raw keys; a stdlib-only launcher runs the vendored conductor modules under the conductor's venv, pointed at the live director data.

**Tech Stack:** Python 3.14.8 (`/etc/profiles/per-user/johnw/bin/python3`), asyncio, aiohttp 3, cryptography (x509, ECDSA P-256), sqlite3 in WAL mode, pytest. On hera: tmux, `agent-deck` v1.16.36, `qrencode`, `ykman` 5.9.2, `swiftc`; the conductor venv's Python 3.14.8 (aiohttp 3.14.3, no cryptography) runs the launcher only.

**Spec:** `/Users/johnw/src/sys/agent-inbox/docs/superpowers/specs/2026-11-07-agent-inbox-design.md` (the design, cited §n) and `/Users/johnw/src/sys/agent-inbox/docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` (the contracts, cited Cn). The contracts fix every wire shape, the design governs the contracts, and John's words govern both. Read both whole before Task 1.

**What this plan read, read-only, to design the fixtures.**
- John's conductor repository, `~/.local/share/agent-deck/conductor`, at `5c7dd70579944159c140abf02bf4e6a3dbaa33d7` (`main`, 2026-11-07 16:04 PST; the files cited below are byte-identical to their blobs there). Router schema `director/discord_qna.py:89-99`; publish reset `:590`; policy reply `:729`; claim `:748`; task log `:811`. Discussion schema `director/direct_threads.py:26-41`; `receive()` `:299-311`; `_advance()` `:353-410` (30-minute expiry `:362`, `running` check `:367`, prompt `:379`, claim `:381`). Transcript ops `director/thread_transcript.py:938-978` (`handle`), `:891-926` (`question`), run as `python3 -I -c SCRIPT JSON`; its `expected` identity needs `tool`, which a Claude card's router identity lacks (`discord_qna.py:531-540`). Scanner: `director/monitor_sessions.py:30-32` (data constants), `:1714` (dedupe key `sha256(json.dumps([identity, item], sort_keys=True))`), `:1681-1757` (`deliver_attention`), `:2232-2233` (pass result saved by `write_text`, not atomically), `:341-405` (remote listings; a failed host leaves `<remote>/fallback/...` or `<remote>/list` errors), `:1610-1661` (stale steward STATUS pages, `where: "steward"`). The bridge calls the router at `bridge.py:2552-2558` (`[sys.executable, router]`, JSON on stdin, `timeout=90`). The director's own tests isolate tmux with `tmux -S <socket>` (`director/test_discord_qna.py:1044-1088`) and give a real Claude menu pane, `MENU` (`:21-33`).
- agent-mail at `2db6b87`, `steward/CLAUDE.md`: question line `:276-291`, John's grammar and controls `:296-319`, `applied` receipt `:335`, ledger template `:364-385`, DECISIONS.md line `:387-393`, steward-state.json keys `:406`, STATUS `:465-471`, fresh context `:475-484`. No ledger holds an open question today, so steward fixtures follow these templates and the closed questions `nix-1` and `ares-1`.
- agent-deck's source, `/Users/johnw/src/fork/agent-deck` at `9e57638b` (the installed binary is v1.16.36; that they are one build is not proven, so Task 13 re-checks the shapes against the live CLI, keys only). `remote sessions --with-errors` prints `{"sessions": [...], "errors": [{"name", "host", "error"}]}` and its rows do not name their remote (`RemoteName` is `json:"-"`; `cmd/agent-deck/remote_cmd.go:665-673`, `internal/session/ssh.go:3134-3202`), so the reader calls it once per remote. `session send --json` returns `success`, `session_id`, `session_title`, `message` (the text echoed back), `tagged`, `delivery`, `confirmation` (`cmd/agent-deck/session_send_cmd.go:690, 1172-1193`). `session output --pane --json` returns `{success, session_id, session_title, tool, role: "pane", content}` (`cmd/agent-deck/session_output_cmd.go:110-135`). `list --json` rows carry the fields of research note u2 F13 (vault folder `agent-inbox-app-design-research-20261107/`).

**Consumed, not built here.** R1 (C8.2), R2 (C8.4), S2 and S3 (C8.5) are planned and executed in their own repositories; this plan calls them only through those contracts and tests against fakes until they land (Task 40 runs against them once John's approved copy contains them). The Home Assistant notifier and `/v1/ha/*` are slice 2: in slice 1 both listeners answer `/v1/ha/*` with 404. The dashboard beyond `GET /v1/fleet`'s conductors (CC-22) is slice 4.

## Global Constraints

- Python 3.14; the venv is `gateway/.venv`, made by `python3 -m venv .venv && .venv/bin/pip install aiohttp cryptography pytest`, and no other third-party package is added. `gateway/launcher.py` imports only the standard library and the vendored modules, since it runs as `python3 -I`.
- Tests run from `gateway/` as `.venv/bin/python -m pytest` (pytest's `pythonpath = ["."]`; no editable install). The command-line tool is `gateway/bin/agent-inbox`, a shell wrapper for `PYTHONPATH=<gateway> .venv/bin/python -m agent_inbox`.
- State lives in `~/.local/share/agent-inbox/` (mode 0700), the development gateway's in `~/.local/share/agent-inbox-dev/`; the store is `inbox.sqlite3` in WAL mode, mode 0600; TLS files in `tls/` as `ca.pem`, `leaf.pem`, `leaf.key` (key 0600); the kill switch is the file `WRITES-DISABLED`. The gateway's own code writes nothing under `~/Mailbox`, the vault or the conductor repository. The one exception is R1 and R2, run by `launcher.py` from the approved copy, which write only C8.7's data files in `<conductor>/director`: the live `discord-qna.sqlite3` and `task-log.md` for R1 and `direct-threads.sqlite3` for R2 (C8.7, §12.1), as Tasks 17, 30 and 33 do; nothing else of the gateway writes there.
- Listeners: TLS 1.3 only, IPv4 only, bound to exactly hera's LAN and WireGuard addresses from `gateway.toml`; port 7443 (production) and 7444 (development); never `0.0.0.0` or IPv6.
- Sources are read-only: `discord-qna.sqlite3` and `direct-threads.sqlite3` through `file:<path>?mode=ro` (never `immutable`), retried on a lock; `state.json` when its mtime moves, keeping the last good read on a parse error; the steward files when their mtime moves.
- Cadences: router and discussion stores every 5 s; `agent-deck list --json` every 10 s; `agent-deck remote sessions <remote> --json --with-errors` every 60 s for each remote; `agent-deck conductor status --json` every 30 s.
- agent-deck rows keep only the fields Task 13 names; `command` and any environment are dropped at the reader and never stored, served or logged.
- Never: agent-mail's `receive`, `read`, `watch`, `subscribe`, `pending NAME`, `steward-signals signals` or `probe`; mail of any kind; raw `send-keys` on the gateway's own paths (`agent_inbox` outside `devfleet/`; the one exception is `devfleet/fake_cli.py`, the agent-deck stand-in, which may run `tmux send-keys -l` and Enter only on the fixture socket under `TMUX_TMPDIR=<state>/tmux`); `--wait` on a send; a retry of any send whose outcome is uncertain; an always-allow option; applying a default.
- Every string served that carries a session's words is the sanitizer's output (C0.4). Outbound text is 1 to 4,000 characters (code points, after sanitizing); a steward condition is one line of at most 300.
- Wire format: every schema key emitted, `null` for no value; timestamps `YYYY-MM-DDTHH:MM:SS.mmmZ` in UTC; integers only, no floats; lowercase UUID v4 ids; refusals as C0.6 with C11's lines, times composed in `America/Los_Angeles`.
- Signatures (C4): label `inbox`; components `"@method" "@path" "@query" "content-digest"` in that order; parameters `created`, `keyid`, `nonce` in that order; `ecdsa-p256-sha256`, raw `r ‖ s`; `created` within ±60 s; nonce cache 10 minutes, filled only after verification; caps before authentication: headers 8 KiB, bodies 64 KiB from the app and 4 KiB for pairing.
- Holds: `hold_ms` 0 to 10,000; every hold persisted with its due time; a restart drops each pending hold as `Not sent: gateway restarted`.
- The owners' clocks: R1 runs with a 90 s timeout and R2 with 25 s; a `submitting` row older than 90 s is uncertain; `awaiting_confirmation` unsettled after 2 minutes is uncertain; a `publishing` refusal waits up to 60 s for `pending`, then calls once more.
- Limits: per device 15 typed operations a minute with bursts of 5, and 2 risky answers a minute; the breaker trips at more than 30 typed operations in a minute, more than 300 in an hour, or 3 failed roster checks or 3 digest mismatches within 10 minutes.
- Pairing: a 128-bit code (22 base64url characters) valid 5 minutes, used once, stored only as its SHA-256; a pending device is dropped 10 minutes after its POST.
- Retention: events older than 30 days are compacted except each open item's latest; closed items are deleted 30 days after closing; the audit keeps one year.
- Logging: one handler; field values are ids, codes, counts or hashes; anything else, subprocess output included, is logged only as its length and SHA-256; aiohttp's access log is off.
- Commits: one or more signed commits per task, `git -C /Users/johnw/src/sys/agent-inbox commit -S`, adding explicit paths only; each message ends with the attribution lines the executing session is given.

## Review Focus

1. **Another surface answers inside the hold.** John taps an option, and within the 3 s hold the same card is answered on Discord or in the pane: the hold is dropped with the winner's line (`Not sent: already answered in the pane (B)`), and the router is never called. Task 31 adds `test_hold_dropped_when_router_row_leaves_pending`.
2. **Two of John's devices answer one item inside the hold.** The iPad answers while the iPhone's hold still runs: the iPad gets 409 `already_answered` naming the iPhone, and exactly one router call happens. Task 31 adds `test_second_device_inside_hold_gets_409_with_winner`.
3. **A host becomes unreachable with items open.** A pass that could not list clio withdraws none of clio's items: they keep their runs, count under `counts.unreachable`, leave the badge, and answers to them get 503 `host_unreachable`. Task 26 adds `test_unreachable_host_withdraws_nothing`; Task 31 adds `test_answer_refused_on_unreachable_host`.
4. **Dictated text to a steward that spans lines.** A chat message whose second line reads `nix-4 a` is refused with `use_answer_bar` exactly as a one-line answer is, since the steward takes its grammar wherever it is typed. Task 34 adds `test_grammar_line_anywhere_in_message_is_refused`.
5. **The scanner holds the router store's lock.** The router's store keeps SQLite's rollback journal (no `-wal` file sits beside it), so a reader is refused while a writer commits. A 5 s poll that meets that lock retries, reports `sources.router_store = "locked"` once its retries are spent, and no item changes state because of the missed read. Task 14 adds `test_locked_store_raises_after_retries`; Task 26 adds `test_missed_router_read_changes_nothing`.

---

## File structure

All paths are under `/Users/johnw/src/sys/agent-inbox/gateway/`.

| Path | Responsibility | Task |
|---|---|---|
| `pyproject.toml`, `README.md`, `bin/agent-inbox` | project metadata, pytest config, the venv recipe, the CLI wrapper | 1 |
| `agent_inbox/config.py`, `clock.py`, `ids.py`, `logrule.py`, `cli.py`, `__main__.py` | configuration and paths, time, C0.5's id patterns, the logging rule, the command-line tool | 1 |
| `agent_inbox/canonical.py`, `ids.py`, `model.py` | canonical JSON, id patterns, the item shape, display digest, tag, snapshots | 2 |
| `agent_inbox/vocab.py` | C11's fixed lines and the error body | 3 |
| `agent_inbox/sanitize.py` | the one sanitizer, credential masks, ANSI stripping, outbound checks | 4 |
| `agent_inbox/store.py` | `inbox.sqlite3`: schema, items, events, messages, compaction | 5 |
| `agent_inbox/audit.py` | the hash-chained audit | 6 |
| `agent_inbox/tlsid.py` | the gateway's CA, leaf and pin | 7 |
| `agent_inbox/sigs.py` | RFC 9421 verification and the nonce cache | 8 |
| `agent_inbox/factor.py`, `factor/hera_factor.swift` | hera's factor for pairing | 9 |
| `agent_inbox/pairing.py` | pair codes, the comparison code, devices and keys | 10 |
| `agent_inbox/limits.py` | rate limits, the breaker, the kill switch, paused targets | 11 |
| `agent_inbox/context.py`, `api/app.py`, `api/roster.py` | the shared context, listeners, middlewares, roster calls | 12 |
| `agent_inbox/readers/run.py`, `readers/catalog.py` | subprocess JSON calls; agent-deck's catalog | 13 |
| `agent_inbox/readers/routerstore.py`, `readers/discussions.py` | the two conductor stores | 14 |
| `agent_inbox/readers/scanstate.py` | `state.json`: pass result, pages, receipts | 15 |
| `agent_inbox/readers/stewards.py` | STATUS, LEDGER.md, DECISIONS.md, steward-state.json, the Q line | 16 |
| `launcher.py`, `agent_inbox/launch.py`, `readers/transcripts.py` | the conductor-venv launcher and the transcript reader | 17 |
| `agent_inbox/routercopy.py`, `api/router.py` | the vendored router copy, drift, refresh, approval | 18 |
| `agent_inbox/shape/risk.py` | the risk rules and the protected-share report | 19 |
| `agent_inbox/shape/cards.py` | router rows to `qna:` items, forms, the transcript join | 20 |
| `agent_inbox/shape/steward.py` | steward questions to `stq:` items | 21 |
| `agent_inbox/shape/chats.py` | chats and their messages | 22 |
| `agent_inbox/shape/pages.py` | pages, notices, `pipe:` notices, missed menus | 23 |
| `agent_inbox/lifecycle.py` | states, `stream`, counts, closing and reopening | 24 |
| `agent_inbox/engine.py`, `agent_inbox/sources.py` | the polling loop: registration, withdrawal, timers | 25, 26 |
| `agent_inbox/bus.py`, `api/reads.py` | live events; sync, stream, presence, reads | 27, 28 |
| `agent_inbox/holds.py` | the persisted undo hold | 29 |
| `agent_inbox/executors/*.py` | per-session locks; router, discussion, conductor and steward executors | 30, 33, 34, 35 |
| `agent_inbox/api/writes.py`, `api/chats.py` | answers, item writes, chats, steward calls | 29, 31-35 |
| `agent_inbox/grammar.py` | the steward's answer grammar and controls, line by line | 32 |
| `agent_inbox/health.py` | health snapshot, `pipe:` notices, reconciliation, measurements | 36 |
| `agent_inbox/builds.py`, `api/builds.py` | approved builds, refresh requests and results | 37 |
| `agent_inbox/server.py`, `launchd/org.newartisans.agent-inbox.plist` | startup recovery, the serve loop, the plist | 38 |
| `agent_inbox/devfleet/*.py`, `devbin/agent-deck` | the development gateway's fixture fleet | 39 |
| `tests/` | one test module per task; `tests/helpers.py` and `tests/fixtures/` shared | all |

**Shared test helpers** (`tests/helpers.py` and `tests/fakes.py`, each name added by the task that first needs it and reused, never redefined): `run(coro)` (Task 1); `point_of`, `sign_headers` (Task 8); `b64url` (Task 10); `client_for`, `signed` (Task 12); `ROUTER_DDL`, `make_router_db`, `router_row`, `DISCUSSION_DDL`, `make_discussion_db` (Task 14); `fake_runner` (Task 17), a stand-in for `run_json` that answers by the launcher's subcommand or agent-deck's words and records each call; `MENU`, copied verbatim from `director/test_discord_qna.py:21-33` (Task 20); `make_ctx` (Task 25, extended by Tasks 28 to 30, 33 and 37) and `FakeSources` in `tests/fakes.py` (Task 25); `enrol` (Task 27); `open_ids` (Task 36); `approved_copy`, `dev_config` (Task 39). There is no pytest-asyncio: async code is tested through `run(...)`.

---
## Phase A: foundations

### Task 1: Scaffold, configuration, clock, logging rule and the CLI skeleton

**Files:**
- Create: `gateway/pyproject.toml`, `gateway/README.md`, `gateway/bin/agent-inbox` (mode 0755)
- Create: `gateway/agent_inbox/__init__.py`, `__main__.py`, `config.py`, `clock.py`, `ids.py`, `logrule.py`, `cli.py`
- Create: `gateway/tests/helpers.py`, `gateway/tests/test_foundation.py`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `config.Config`, a frozen dataclass: `env: str` (`prod`|`dev`), `state_dir: Path`, `name: str`, `lan: str`, `wg: str`, `port: int`, `conductor_dir: Path`, `conductor_python: Path`, `app_repo: Path`, `tz: str`, `positron_hosts: tuple[str, ...]`, `factor: str` (`localauth`|`yubikey`|`none`), `agent_deck: str`, `tmux_tmpdir: Path | None`, `remote_delivery_proven: bool` (false until the supervised deliveries to andoria-08 of §7.4 step 7 pass); properties `store_path`, `tls_dir`, `kill_switch_path`, `router_copy_dir` (`state_dir/"router"`), `refresh_dir`, `builds_dir`, `log_path` (`state_dir/"gateway.log"`), `bin_dir`.
  - `config.load_config(env: str = "prod", state_dir: Path | None = None) -> Config` reads `<state_dir>/gateway.toml` with `tomllib`; `config.ensure_state_dir(cfg: Config) -> None` (mode 0700); `config.load_tag_key(cfg: Config, run=subprocess.run) -> bytes`.
  - `clock.Clock` (`now() -> float`, Unix seconds), `clock.FakeClock(t: float)` with `advance(seconds: float)`; `clock.ts(t: float) -> str`; `clock.parse_ts(s: str) -> float`; `clock.local_hhmm(t: float, tz: str) -> str`; `clock.local_hhmmss(t: float, tz: str) -> str`; `clock.utc_hhmm(t: float) -> str`.
  - `ids`: compiled `re.Pattern`s `ITEM_ID`, `SESSION_ID`, `STEWARD`, `QID`, `UUID4`, `DEVICE_ID`, `KEY_ID`, `NONCE`, `TAG`, `DECISION`, `COMMIT`, `OPTION_KEY`, the twelve C0.5 lines, each used with `fullmatch` (Task 2 adds the rest of `ids.py`).
  - `logrule.setup_logging(path: Path) -> None`; `logrule.log_event(event: str, **fields: object) -> None`; `logrule.safe_value(value: object) -> bool`.
  - `cli.main(argv: list[str] | None = None) -> int`; `cli.command(name: str, help: str, *arguments: tuple[tuple[str, ...], dict])` registers `fn(args: argparse.Namespace, cfg: Config) -> int`; a two-word name such as `"audit verify"` nests under its first word. Global options `--env {prod,dev}` (default `prod`) and `--state-dir PATH`.
  - `tests/helpers.run(coro) -> object`.

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_foundation.py
import hashlib, json, stat
from pathlib import Path
import pytest
from agent_inbox.config import load_config, ensure_state_dir, load_tag_key
from agent_inbox.clock import ts, parse_ts, local_hhmm, utc_hhmm
from agent_inbox.logrule import setup_logging, log_event
from agent_inbox.cli import main

def write_toml(d, text='lan = "192.168.1.20"\nwg = "10.6.0.1"\n'):
    (d / "gateway.toml").write_text(text)

def test_config_values_and_paths(tmp_path):
    write_toml(tmp_path)
    cfg = load_config("prod", state_dir=tmp_path)
    assert (cfg.port, cfg.lan, cfg.wg, cfg.tz, cfg.name, cfg.factor) == (
        7443, "192.168.1.20", "10.6.0.1", "America/Los_Angeles", "hera", "localauth")
    assert cfg.store_path == tmp_path / "inbox.sqlite3"
    assert cfg.kill_switch_path == tmp_path / "WRITES-DISABLED"
    assert cfg.conductor_dir == Path.home() / ".local/share/agent-deck/conductor"
    assert cfg.conductor_python == cfg.conductor_dir / "venv/bin/python3"
    assert cfg.positron_hosts == ()
    dev = load_config("dev", state_dir=tmp_path)
    assert (dev.env, dev.port, dev.factor) == ("dev", 7444, "none")

@pytest.mark.parametrize("lan,wg", [("0.0.0.0", "10.6.0.1"), ("192.168.1.20", "fe80::1"), ("hera", "10.6.0.1")])
def test_config_refuses_anything_but_two_unicast_ipv4(tmp_path, lan, wg):
    write_toml(tmp_path, f'lan = "{lan}"\nwg = "{wg}"\n')
    with pytest.raises(ValueError):
        load_config("prod", state_dir=tmp_path)

def test_state_dir_mode_and_dev_tag_key(tmp_path):
    d = tmp_path / "s"; d.mkdir(mode=0o755); write_toml(d)
    cfg = load_config("dev", state_dir=d)
    ensure_state_dir(cfg)
    assert stat.S_IMODE(d.stat().st_mode) == 0o700
    key = load_tag_key(cfg)
    assert len(key) == 32 and load_tag_key(cfg) == key
    assert stat.S_IMODE((d / "tag.key").stat().st_mode) == 0o600

def test_prod_tag_key_reads_the_keychain_once(tmp_path):
    write_toml(tmp_path)
    calls = []
    def fake_run(argv, **kw):
        calls.append(argv)
        class R: returncode = 0; stdout = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=\n"
        return R()
    assert load_tag_key(load_config("prod", state_dir=tmp_path), run=fake_run) == bytes(range(32))
    assert calls == [["/usr/bin/security", "find-generic-password", "-s", "agent-inbox-tag-key", "-w"]]

def test_timestamps_and_local_lines():
    assert ts(1794090005.123) == "2026-11-07T22:20:05.123Z"
    assert parse_ts("2026-11-07T22:20:05.123Z") == 1794090005.123
    assert local_hhmm(1794090005.0, "America/Los_Angeles") == "14:20"
    assert utc_hhmm(1794090005.0) == "22:20"

def test_log_event_keeps_ids_and_hashes_everything_else(tmp_path):
    setup_logging(tmp_path / "gateway.log")
    log_event("answer.accepted", item="qna:2b3b5c56de32", device="7c1e2b9a40d3",
              state="held", count=3, text="Push the fix?")
    raw = (tmp_path / "gateway.log").read_text()
    line = json.loads(raw.splitlines()[-1])
    assert (line["event"], line["item"], line["device"], line["state"], line["count"]) == (
        "answer.accepted", "qna:2b3b5c56de32", "7c1e2b9a40d3", "held", 3)
    assert line["text"] == {"len": 13, "sha256": hashlib.sha256(b"Push the fix?").hexdigest()}
    assert "Push" not in raw

def test_cli_help_exits_zero():
    with pytest.raises(SystemExit) as exc:
        main(["--help"])
    assert exc.value.code == 0
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && python3 -m venv .venv && .venv/bin/pip install aiohttp cryptography pytest && .venv/bin/python -m pytest tests/test_foundation.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox'`.

- [ ] **Step 3: Implement the scaffold and the five modules**

- `pyproject.toml`: `[project] name = "agent-inbox-gateway"`, `version = "0.1.0"`, `requires-python = ">=3.14"`, `dependencies = ["aiohttp", "cryptography"]`; `[tool.pytest.ini_options] pythonpath = ["."]`, `testpaths = ["tests"]`, `markers = ["hera: needs tmux and the conductor venv on hera", "needs_r1r2: needs R1 and R2 in the approved router copy"]`.
- `bin/agent-inbox`: `#!/bin/sh`, then `here=$(cd "$(dirname "$0")/.." && pwd)` and `PYTHONPATH="$here" exec "$here/.venv/bin/python" -m agent_inbox "$@"`. `__main__.py` calls `raise SystemExit(cli.main())`.
- `README.md`: the venv recipe of Step 2, the test command, and `gateway.toml`'s keys with their defaults: `name = "hera"`, `lan`, `wg` (required), `port` (7443 or 7444), `tz = "America/Los_Angeles"`, `positron_hosts = []`, `factor` (`localauth` in production, `none` in development, which production refuses), `conductor_dir = "~/.local/share/agent-deck/conductor"`, `app_repo = "/Users/johnw/src/sys/agent-inbox"`, `agent_deck = "agent-deck"`, `remote_delivery_proven = false`.
- `config.py`: the state directories are `~/.local/share/agent-inbox` and `~/.local/share/agent-inbox-dev`. `lan` and `wg` must parse as `ipaddress.IPv4Address` and be neither unspecified nor multicast. `load_config` sets `factor` to `none` whenever `env` is `dev`, whatever `gateway.toml` says (C4.6: the development gateway's pairing factor is none); production reads it from `gateway.toml`, defaults to `localauth`, and refuses `none` with a `ValueError`. `load_tag_key`: in production, the base64 output of `/usr/bin/security find-generic-password -s agent-inbox-tag-key -w`, which must decode to 32 bytes (else `RuntimeError`); in development, `<state_dir>/tag.key` (32 random bytes, created 0600 when absent).
- `clock.py`: `ts` rounds to whole milliseconds and always prints three digits; `local_hhmm` uses `zoneinfo.ZoneInfo(tz)`.
- `ids.py`: the twelve compiled C0.5 patterns, `ITEM_ID` to `OPTION_KEY`, each C0.5's line used with `fullmatch`; Task 2 modifies `ids.py`, adding `PIPE_CHECKS`, `new_uuid`, `new_device_id` and `new_token`.
- `logrule.py`: one `logging.handlers.RotatingFileHandler` (10 MB, 5 files) on the `agent_inbox` logger writing one JSON object per line, `{"at": ts, "event": ..., **fields}`. `safe_value` passes `None`, `bool`, `int`, and strings that `fullmatch` any of the twelve patterns it imports from `ids` (never a second copy of C0.5) or `^[a-z][a-z0-9_.-]{0,39}$`; every other value becomes `{"len": <code points>, "sha256": <hex of its UTF-8>}`. `setup_logging` also sets `logging.getLogger("aiohttp.access").disabled = True`.
- `cli.py`: argparse; no subcommand yet beyond `--help`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_foundation.py -v`
Expected: 9 passed (the parametrized test counts three).

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/pyproject.toml gateway/README.md gateway/bin/agent-inbox gateway/agent_inbox/__init__.py gateway/agent_inbox/__main__.py gateway/agent_inbox/config.py gateway/agent_inbox/clock.py gateway/agent_inbox/ids.py gateway/agent_inbox/logrule.py gateway/agent_inbox/cli.py gateway/tests/helpers.py gateway/tests/test_foundation.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: scaffold, configuration, clock and the logging rule"
```

### Task 2: Canonical JSON, identifiers and the item model

**Files:**
- Create: `gateway/agent_inbox/canonical.py`, `model.py`
- Modify: `gateway/agent_inbox/ids.py` (add `PIPE_CHECKS`, `new_uuid`, `new_device_id` and `new_token`; Task 1's twelve patterns stand)
- Create: `gateway/tests/fixtures/item_d1.json` (C1.7's first example, verbatim), `gateway/tests/fixtures/digest_vectors.json` (C12's D1, D2 and D3: each `input` object and its `sha256`), `gateway/tests/test_model.py`

**Interfaces:**
- Consumes: `ids`' twelve compiled C0.5 patterns, `ITEM_ID` to `OPTION_KEY` (Task 1).
- Produces:
  - `canonical.canonical_json(doc: object) -> bytes` (C5.2; raises `TypeError` on a float); `canonical.sha256_hex(data: bytes) -> str`.
  - `ids` (added to Task 1's module, whose patterns are not redefined): `ids.PIPE_CHECKS: tuple[str, ...]` (C0.5's eleven slice-1 checks); `ids.new_uuid() -> str`; `ids.new_device_id() -> str`; `ids.new_token() -> str` (16 random bytes, base64url without padding, 22 characters).
  - `model.ITEM_KEYS: tuple[str, ...]` (C1.1's 34 fields); `model.CLOSED_STATES = frozenset({"answered", "resolved_elsewhere", "answered_on_discord", "defaulted", "policy", "cleared"})`, the states an item never leaves (C1.4); `model.blank_item(item_id: str, kind: str, source: str, host: str = "hera") -> dict`; `model.blank_message(chat_id: str, message_id: str, sender: str, at: str) -> dict` (C2.2, every key); `model.option(key: str, label: str | None, description: str | None = None, recommended: bool = False, enabled: bool = True, disabled_reason: str | None = None) -> dict`; `model.display_doc(item: dict) -> dict` (C5.1; `ValueError` on a withheld item); `model.display_digest(item: dict) -> str`; `model.tag_of(item_id: str, key: bytes) -> str` (C7.1); `model.withhold(item: dict) -> dict` and `model.withhold_message(message: dict) -> dict` (C1.6); `model.snapshot(item: dict) -> dict` (context `null`, then withheld when `positron`).

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_model.py
import json
from pathlib import Path
import pytest
from agent_inbox.canonical import canonical_json, sha256_hex
from agent_inbox import ids
from agent_inbox.model import (ITEM_KEYS, blank_item, option, display_digest, display_doc,
                               tag_of, snapshot)

FIX = Path(__file__).parent / "fixtures"

def test_digest_vectors_d1_to_d3():
    for vector in json.loads((FIX / "digest_vectors.json").read_text()):
        assert sha256_hex(canonical_json(vector["input"])) == vector["sha256"]
    assert len(canonical_json(json.loads((FIX / "digest_vectors.json").read_text())[0]["input"])) == 497

def test_item_d1_digest_from_the_item():
    item = json.loads((FIX / "item_d1.json").read_text())
    assert display_digest(item) == "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a"
    assert display_doc(item)["router"] == {"row_id": "2b3b5c56de32", "question_index": 0,
        "fingerprint": "99d8d7b10cd725c95e3cd3f80421c948bb29418ccb9204daae140c10f1fc04c5"}

def test_steward_item_digest_d2():
    item = blank_item("stq:nix-steward:nix-4", "poll", "steward")
    item["ask"] = "pin nixpkgs to 24.11"
    item["options"] = [option("A", "pin"), option("B", "follow unstable")]
    item["asker"].update(session_id="5e6f7a8b-1794003600", title="nix-steward")
    assert display_digest(item) == "988654db8b6f322e746397d2c9e1001a01aa50e4f8c1f898de6e6171b0e3dd53"

def test_canonical_json_refuses_floats():
    with pytest.raises(TypeError):
        canonical_json({"a": 1.5})

def test_tag_vector():
    assert tag_of("qna:2b3b5c56de32", bytes(range(32))) == "4eb450bb3e22b520"
    assert tag_of("stq:nix-steward:nix-4", bytes(range(32))) == "d0172d2111a9abf3"

def test_blank_item_emits_every_key():
    item = blank_item("chat:48d63b54-1793914207", "chat", "discussion")
    assert tuple(item) == ITEM_KEYS and len(ITEM_KEYS) == 34
    assert item["escapes"] == {"reply": None, "chat": None, "more": None, "drop": None}
    assert item["risk"] == {"level": "routine", "rule": None, "context_word": None}
    assert item["native"]["discussion_ids"] == [] and item["state"] == "open"
    assert item["marks"] == {"needs_pane": None, "still_open": False, "reread_at": None,
                             "rereading": False, "returned": False}

def test_snapshot_withholds_positron_text_and_keeps_digest():
    item = json.loads((FIX / "item_d1.json").read_text())
    item.update(positron=True, command={"text": "git push", "warning": None, "clipped": False})
    item["risk"] = {"level": "protected", "rule": "vocab:push", "context_word": "push"}
    snap = snapshot(item)
    assert snap["withheld"] is True and snap["context"] is None
    assert (snap["ask"], snap["options"], snap["default"], snap["command"]) == (None, None, None, None)
    assert snap["asker"]["title"] is None and snap["native"]["location"] is None
    assert snap["risk"] == {"level": "protected", "rule": None, "context_word": None}
    assert snap["display_digest"] == item["display_digest"] and snap["tag"] == item["tag"]
    with pytest.raises(ValueError):
        display_doc(snap)

def test_identifier_patterns():
    assert ids.UUID4.fullmatch(ids.new_uuid())
    assert ids.ITEM_ID.fullmatch("chat:48d63b54-1793914207")
    assert ids.ITEM_ID.fullmatch("pipe:host-clio:2")
    assert not ids.ITEM_ID.fullmatch("qna:2B3B5C56DE32")
    assert ids.NONCE.fullmatch(ids.new_token()) and ids.DEVICE_ID.fullmatch(ids.new_device_id())
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_model.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.canonical'`.

- [ ] **Step 3: Implement `canonical.py` and `model.py`, and add to `ids.py`**

`canonical_json` is C5.2's Python line after a recursive check that no value is a `float`. `ITEM_KEYS` is C1.1's field order. `blank_item` sets `seq` and `rev` to 0, `shape` `"derived"`, `positron` and `withheld` `False`, `state` `"open"`, `options` `[]`, `display_digest` and `tag` `""` (the store fills both), every sub-object of C1.2 with its keys present, and `asker.host` from `host`. `display_doc` builds C5.1's object: `options` as `[{"key", "label"}]` in display order; `command` as `{"text", "warning"}` or `null`; `router` as `{"row_id": native.router_id, "question_index": native.question_index, "fingerprint": fingerprint}` only when `native.router_id` is set; `binding` from `chat.binding`. `withhold` nulls exactly C1.6's text set and sets `withheld`; `chat.quick_replies` becomes `[]`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_model.py -v`
Expected: 8 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/canonical.py gateway/agent_inbox/ids.py gateway/agent_inbox/model.py gateway/tests/fixtures/item_d1.json gateway/tests/fixtures/digest_vectors.json gateway/tests/test_model.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: canonical JSON, identifiers, the item model and the display digest"
```

### Task 3: The vocabulary and the error body

**Files:**
- Create: `gateway/agent_inbox/vocab.py`, `gateway/tests/test_vocab.py`

**Interfaces:**
- Consumes: `clock.local_hhmm`, `clock.local_hhmmss`, `clock.parse_ts`, `clock.utc_hhmm` (Task 1).
- Produces:
  - Tables copied verbatim from the contracts: `REFUSALS: dict[str, tuple[int, str]]` (C11.1, the first line of each row), and beside it `DEVICE_PENDING_APPROVE = "Approve this device from an enrolled one."`, C11.1's second `device_pending` line; `RECEIPTS: dict[tuple[str, str | None], str]` (C11.2, keyed `(state, code)`, its `("refused", "not_sent")` and `("refused", "router_drift")` rows included); `REASONS: dict[str, tuple[str, ...]]` (C1.5, each code's texts in table order: `answered` 1 is the notification's line, `answered_in_pane` 1 carries `{key}`, `cleared` 0 is a stall page's, 1 an error page's, 2 a stale steward page's; C1.5 is not amended); `DELIVERY: dict[tuple[str, str | None], str]` (C11.4); `NOTICE_ASKS: dict[str, str]` (C11.8, keyed by check; `host-<host>` as `host`); `CONTROL_EFFECTS: dict[str, str]` (C11.6). Placeholders are renamed to Python names: `{HH:MM}` → `{hhmm}`, `{device name}` → `{device}`, `{q-id}` → `{q_id}`, `{iPhone or Watch}` → `{via}`, `{secret or host}` → `{what}`; every other placeholder keeps its name.
  - `class GatewayError(Exception)` with `__init__(self, code: str, extra: dict | None = None, retry_after_s: int | None = None, **args)`; attributes `code`, `args_`, `extra`, `retry_after_s`.
  - `line(template: str, tz: str, **args) -> str`: a value passed for `time` or `time_s` is a C0.3 timestamp, printed as `local_hhmm` or `local_hhmmss`; `KeyError` when a placeholder has no value.
  - `error_body(err: GatewayError, tz: str, device_names: dict[str, str] | None = None) -> tuple[int, dict]` (C0.6, with `err.extra` merged beside `error`; `device_pending` takes `DEVICE_PENDING_APPROVE` when `args.awaiting` is `["device"]`, hera having confirmed and an enrolled device's approval outstanding (C6.4), else the first line).
  - `already_answered_line(winner: dict, device_names: dict[str, str], tz: str, **args) -> str` (C11.1's six variants, chosen by `winner["by"]`: `app` fills `{device}` from `device_names`, else `another device`; `{hhmm}` is `utc_hhmm` of `winner["at"]`; `{key}` is `winner["choice"]`; `{default}` comes from `args`, its `: {default}` part omitted for a Positron item (`args` `positron`, C11.0); `worker` and `unknown` take the pane line (C11.2). The winner keeps C3.1's shape, with no name in it. A winner whose `choice` is unknown drops the `: {key}` or ` ({key})` part, as in `Already answered on Discord.`).

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_vocab.py
import pytest
from agent_inbox.vocab import (REFUSALS, RECEIPTS, GatewayError, error_body, line,
                               already_answered_line, CONTROL_EFFECTS, DEVICE_PENDING_APPROVE)

TZ = "America/Los_Angeles"

def test_refusal_table_is_c11_1():
    assert len(REFUSALS) == 65
    assert REFUSALS["item_changed"] == (409, "Item changed: look again.")
    assert REFUSALS["writes_disabled"] == (503, "Answers paused on hera.")
    assert REFUSALS["invalid_hold"] == (422, "The hold must be 0 to 10 seconds.")

def test_error_body_shape():
    status, body = error_body(GatewayError("router_drift", path="router"), TZ)
    assert status == 503
    assert body == {"error": {"code": "router_drift",
                              "reason": "Answers paused on router until you approve the refresh.",
                              "args": {"path": "router"}, "retry_after_s": None}}
    status, body = error_body(GatewayError("rate_limited", n=7, retry_after_s=7), TZ)
    assert (status, body["error"]["reason"], body["error"]["retry_after_s"]) == (429, "Too many requests: wait 7 s.", 7)

def test_device_pending_lines():
    status, body = error_body(GatewayError("device_pending", awaiting=["terminal", "device"]), TZ)
    assert (status, body["error"]["reason"]) == (403, "Confirm the code on hera.")
    status, body = error_body(GatewayError("device_pending", awaiting=["device"]), TZ)
    assert body["error"]["reason"] == DEVICE_PENDING_APPROVE == "Approve this device from an enrolled one."

def test_times_print_in_heras_zone():
    assert line("Sending {key}, given {time} offline", TZ, key="A",
                time="2026-11-07T22:02:00.000Z") == "Sending A, given 14:02 offline"
    with pytest.raises(KeyError):
        line("Sending {key}", TZ)

def test_receipt_lines():
    assert RECEIPTS[("recorded", None)] == "✓ Recorded"
    assert RECEIPTS[("refused", "label_mismatch")] == "Labels differ: answer in the pane"
    assert RECEIPTS[("dropped", "restart")] == "Not sent: gateway restarted"
    assert RECEIPTS[("refused", "not_sent")] == "Not sent"
    assert RECEIPTS[("refused", "router_drift")] == "Answers paused on router until you approve the refresh"

def test_already_answered_variants():
    names = {"7c1e2b9a40d3": "iPhone"}
    assert already_answered_line({"by": "discord", "choice": "2"}, names, TZ) == "Already answered on Discord: 2."
    assert already_answered_line({"by": "app", "device_id": "7c1e2b9a40d3", "choice": "1"}, names, TZ) == "Already answered on iPhone: 1."
    assert already_answered_line({"by": "pane", "choice": "B"}, names, TZ) == "Already answered in the pane (B)."
    assert already_answered_line({"by": "policy", "choice": "1"}, names, TZ) == "Approved by your standing policy."

def test_control_effects():
    assert line(CONTROL_EFFECTS["pause"], TZ, steward="nix-steward") == "pause nix-steward: it stops nudging and offering"
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_vocab.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.vocab'`.

- [ ] **Step 3: Implement `vocab.py`**

Copy C1.5, C11.1, C11.2, C11.4, C11.6 and C11.8 as data, with the placeholder renames above; C11.5 (notification replacements) waits for slice 2. `line` formats with `str.format_map` over the processed arguments. `error_body` takes the status and template from `REFUSALS[err.code]` (for `device_pending`, `DEVICE_PENDING_APPROVE` when `args.awaiting` is `["device"]`), uses `already_answered_line(winner, device_names or {}, tz, **err.args_)` for `already_answered` when `err.extra` holds a `winner`, and puts every argument into `args` unchanged.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_vocab.py -v`
Expected: 7 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/vocab.py gateway/tests/test_vocab.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: the fixed vocabulary and the error body"
```

### Task 4: The sanitizer

**Files:**
- Create: `gateway/agent_inbox/sanitize.py`, `gateway/tests/test_sanitize.py`

**Interfaces:**
- Consumes: `vocab.GatewayError` (Task 3).
- Produces: `sanitize(text: str) -> str` (C0.4: CRLF and CR to LF; the forbidden code points removed; lone surrogates replaced by U+FFFD; credentials masked); `mask_credentials(text: str) -> str`; `strip_ansi(text: str) -> str`; `outbound(text: str, limit: int = 4000) -> str` (sanitizes; `GatewayError("empty_text")` when nothing but whitespace remains, `GatewayError("text_too_long")` above `limit` code points); `looks_like_command(text: str) -> bool` (first non-blank character is `!` or `/`).

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_sanitize.py
import pytest
from agent_inbox.sanitize import sanitize, mask_credentials, strip_ansi, outbound, looks_like_command
from agent_inbox.vocab import GatewayError

FORBIDDEN = [0x00, 0x08, 0x0B, 0x0C, 0x0D, 0x1F, 0x7F, 0x85, 0x9F, 0x061C, 0x200B, 0x200D, 0x200F,
             0x202A, 0x202E, 0x2060, 0x2066, 0x2069, 0xFEFF]

@pytest.mark.parametrize("cp", FORBIDDEN)
def test_forbidden_code_points_are_removed(cp):
    assert sanitize("a" + chr(cp) + "b") == ("a\nb" if cp == 0x0D else "ab")

def test_tab_lf_crlf_and_surrogates():
    assert sanitize("a\tb\r\nc\rd\n") == "a\tb\nc\nd\n"
    assert sanitize("a\ud800b") == "a�b"
    assert sanitize("café — 𝔸") == "café — 𝔸"

@pytest.mark.parametrize("secret,masked", [
    ("ghp_" + "A1b2C3d4" * 5, "ghp_⟨masked 44⟩C3d4"),
    ("sk-ant-api03-" + "x" * 40, "sk-a⟨masked 53⟩xxxx"),
    ("AKIAIOSFODNN7EXAMPLE", "AKIA⟨masked 20⟩MPLE"),
])
def test_tokens_keep_start_end_and_length(secret, masked):
    assert mask_credentials(f"use {secret} now") == f"use {masked} now"

def test_key_value_and_bearer_and_url_credentials():
    assert mask_credentials("password=hunter2hunter2") == "password=⟨masked 14⟩"
    assert mask_credentials("Authorization: Bearer abcdefghijklmnopqrstuvwxyz012345") == \
        "Authorization: Bearer abcd⟨masked 32⟩2345"
    assert mask_credentials("https://john:s3cretpass@example.com/x") == "https://john:⟨masked 10⟩@example.com/x"
    block = "-----BEGIN OPENSSH PRIVATE KEY-----\nAAAA\n-----END OPENSSH PRIVATE KEY-----"
    assert "AAAA" not in mask_credentials(block)

def test_sanitize_is_idempotent():
    text = "ghp_" + "A1b2C3d4" * 5 + " password=abcdefghijklmnopqrst \x1b x\u202ey Bearer " + "z" * 30
    once = sanitize(text)
    assert sanitize(once) == once

def test_strip_ansi():
    assert strip_ansi("\x1b[1;31mred\x1b[0m \x1b]0;title\x07ok") == "red ok"

def test_outbound_limits_and_commands():
    assert outbound("Append speed most.\u200b") == "Append speed most."
    with pytest.raises(GatewayError) as e:
        outbound(" \n\t")
    assert e.value.code == "empty_text"
    with pytest.raises(GatewayError) as e:
        outbound("é" * 4001)
    assert e.value.code == "text_too_long"
    assert looks_like_command("  /compact") and looks_like_command("!ls") and not looks_like_command("a/b")
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_sanitize.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.sanitize'`.

- [ ] **Step 3: Implement `sanitize.py`**

The forbidden set is C0.4's ranges exactly. A masked value of 16 or more code points becomes `value[:4] + "⟨masked " + str(n) + "⟩" + value[-4:]`, a shorter one `"⟨masked " + str(n) + "⟩"`; a private-key block is masked whole. The patterns, applied in this order: PEM private-key blocks; `sk-ant-[A-Za-z0-9_-]{20,}`; `sk-(?:proj-)?[A-Za-z0-9_-]{20,}`; `gh[pousr]_[A-Za-z0-9]{36,}`; `github_pat_[A-Za-z0-9_]{22,}`; `xox[abprs]-[A-Za-z0-9-]{10,}`; `(?:AKIA|ASIA)[0-9A-Z]{16}`; `AIza[0-9A-Za-z_-]{35}`; JWTs `eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}`; Discord tokens `[MN][A-Za-z\d]{23,25}\.[\w-]{6}\.[\w-]{27,}`; the value after `Bearer `, as `[^\s"'⟨]{8,}`, the key-word rule's class and minimum (excluding `⟨` and needing 5 or more characters keeps a second pass off a mask's 4-character head); the value after `(?i)\b(password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|client[_-]?secret)\s*[:=]\s*"?`, as `[^\s"'⟨]{8,}`; the password in `scheme://user:password@`. No value class admits `⟨`, which keeps a second pass from matching a mask. `strip_ansi` removes CSI (`\x1b\[[0-?]*[ -/]*[@-~]`), OSC (`\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)`) and two-character escapes, before `sanitize` drops any ESC left.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_sanitize.py -v`
Expected: 27 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/sanitize.py gateway/tests/test_sanitize.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: the one sanitizer, with credential masks and outbound checks"
```

### Task 5: The store and the event log

**Files:**
- Create: `gateway/agent_inbox/store.py`, `gateway/tests/test_store.py`

**Interfaces:**
- Consumes: `model.display_digest`, `model.tag_of`, `model.snapshot`, `model.CLOSED_STATES` (Task 2); `clock.ts` (Task 1).
- Produces:
  - `open_store(path: Path) -> sqlite3.Connection`: directory 0700, file 0600, `PRAGMA journal_mode=WAL`, `foreign_keys=ON`, `busy_timeout=5000`, `row_factory=sqlite3.Row`, `isolation_level=None`; applies the schema below to a new store and records `meta.schema_version` (`SCHEMA_VERSION`, `"5"`); brings a store of an earlier version up one version at a time, each step in the transaction that reads its version; refuses any other version with a `RuntimeError`.
  - `txn(db) -> ContextManager[sqlite3.Connection]` (`BEGIN IMMEDIATE`, commit or roll back); `meta_get(db, key: str) -> str | None`; `meta_set(db, key: str, value: str) -> None`.
  - `append_event(db, type: str, target: str | None, data: dict, now: float) -> int` (`type` in `item`, `message`, `hold`, `roster`; returns `seq`).
  - `put_item(db, item: dict, now: float, tag_key: bytes) -> dict`: fills `display_digest` and `tag`; when nothing but `seq` and `rev` differs from the stored item it returns the stored one and appends nothing; otherwise `rev` + 1, one `item` event whose data is `snapshot(item)` carrying the new `seq`, and the row's columns updated (`closed_at` set when `stream` becomes `null`, cleared when it returns).
  - `get_item(db, item_id: str) -> dict | None` (whole, context included); `open_items(db) -> list[dict]` (`stream` not null, plus states `held`, `sending`, `awaiting_confirmation`); `items_by_ids(db, ids: list[str]) -> list[dict]`.
  - `put_message(db, message: dict, now: float, source_key: str, positron: bool) -> dict` (same rule; a new gateway-made message, whose `message_id` arrives as `None`, takes `m-<seq of its first event>`; one `message` event, through `withhold_message` when `positron`); `get_messages(db, chat_id: str, before: int | None, limit: int) -> tuple[list[dict], bool]` (newest first).
  - `set_return_at(db, item_id: str, at: float | None) -> None`; `due_returns(db, now: float) -> list[str]` (ids of items whose `return_at` has passed).
  - `head_seq(db) -> int` (`max(COALESCE(MAX(events.seq), 0), compacted_through(db))`, so the head never falls below a seq already served: C2.1, C2.4); `events_after(db, after: int, limit: int) -> list[dict]` (C2.1 envelopes, ascending); `compact(db, now: float) -> int`; `compacted_through(db) -> int`; `prune(db, now: float) -> int`.

The schema at version 4, which version 5 extends as the paragraph after it says (later tasks use these names; none adds a table):

```sql
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE items (id TEXT PRIMARY KEY, seq INTEGER NOT NULL, rev INTEGER NOT NULL, kind TEXT NOT NULL,
  source TEXT NOT NULL, state TEXT NOT NULL, stream TEXT, since TEXT NOT NULL, host TEXT NOT NULL,
  session_id TEXT, positron INTEGER NOT NULL, tag TEXT NOT NULL UNIQUE, display_digest TEXT NOT NULL,
  closed_at REAL, return_at REAL, data TEXT NOT NULL);
CREATE TABLE events (seq INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, type TEXT NOT NULL,
  target TEXT, data TEXT NOT NULL);
CREATE INDEX events_target ON events (target, seq);
CREATE TABLE messages (chat_id TEXT NOT NULL, message_id TEXT NOT NULL, source_key TEXT UNIQUE,
  seq INTEGER NOT NULL, rev INTEGER NOT NULL, at TEXT NOT NULL, data TEXT NOT NULL,
  PRIMARY KEY (chat_id, message_id));
CREATE TABLE answers (device_id TEXT NOT NULL, answer_id TEXT NOT NULL, op TEXT NOT NULL,
  target TEXT NOT NULL, binding_sha256 TEXT NOT NULL, hold_id TEXT, state TEXT NOT NULL,
  receipt TEXT NOT NULL, payload TEXT NOT NULL, signature TEXT, created_at REAL NOT NULL,
  PRIMARY KEY (device_id, answer_id));
CREATE TABLE holds (hold_id TEXT PRIMARY KEY, device_id TEXT NOT NULL, op TEXT NOT NULL,
  target TEXT NOT NULL, targets TEXT, state TEXT NOT NULL, due_at REAL NOT NULL,
  answer_id TEXT, reason TEXT, created_at REAL NOT NULL, note TEXT, prior_state TEXT);
CREATE INDEX holds_held_due ON holds (due_at) WHERE state = 'held';
CREATE INDEX holds_target ON holds (target);
CREATE TABLE devices (device_id TEXT PRIMARY KEY, name TEXT NOT NULL, platform TEXT NOT NULL,
  key_storage TEXT NOT NULL, state TEXT NOT NULL, awaiting TEXT NOT NULL, sig_key BLOB NOT NULL,
  roster_key BLOB NOT NULL, comparison_code TEXT, created_at REAL NOT NULL, paired_at REAL,
  revoked_at REAL, approved_by TEXT, build TEXT);
CREATE TABLE enrolled_keys (key_sha256 TEXT PRIMARY KEY, device_id TEXT NOT NULL);
CREATE TABLE pair_codes (code_sha256 TEXT PRIMARY KEY, expires_at REAL NOT NULL, rekey TEXT, used_at REAL,
  device_id TEXT, comparison_code TEXT, roster_key BLOB);
CREATE TABLE seen_nonces (keyid TEXT NOT NULL, nonce TEXT NOT NULL, seen_at REAL NOT NULL,
  PRIMARY KEY (keyid, nonce));
CREATE TABLE checks (name TEXT PRIMARY KEY, episode INTEGER NOT NULL, open INTEGER NOT NULL,
  opened_at REAL, cleared_at REAL);
CREATE TABLE noise (item_id TEXT NOT NULL, dedupe_key TEXT, location TEXT, device_id TEXT NOT NULL, at REAL NOT NULL);
CREATE TABLE conductor_sends (send_id TEXT PRIMARY KEY, session_id TEXT NOT NULL, chat_id TEXT NOT NULL,
  message_id TEXT, item_id TEXT, op TEXT NOT NULL, prompt TEXT NOT NULL, baseline TEXT,
  sent_at REAL, state TEXT NOT NULL, reply_message_id TEXT, hold_id TEXT, device_id TEXT);
CREATE TABLE refresh_requests (request_id TEXT PRIMARY KEY, device_id TEXT NOT NULL,
  requested_at REAL NOT NULL, state TEXT NOT NULL);
CREATE TABLE audit (seq INTEGER PRIMARY KEY, at TEXT NOT NULL, op TEXT NOT NULL, device_id TEXT,
  answer_id TEXT, message_id TEXT, body TEXT NOT NULL, body_sha256 TEXT NOT NULL, hash TEXT NOT NULL);
```

Each version adds to the one before it, its columns last in their tables and its rows kept. Version 2 gives `pair_codes` `comparison_code` and `roster_key`: a used pair code keeps the comparison code its POST was shown, and a rekey's code also the new roster key, which waits there for the terminal (C6.4). Version 3 adds the two indexes on `holds`, the pending holds by their due time, which the hold manager polls four times a second, and every hold by its item, which the engine's listener looks up for each item it closes; and it gives each stored item `native.kind` (C1.2). Version 4 gives each hold its `note`, what the write carries that no other column holds (a Mark read's reason, a D-n undo's decision), and its `prior_state`, the state and reason each of its items had when the hold took it, which an undo, a drop or a restart gives back; and each conductor send its `hold_id` and `device_id`, so that the record of a send cut off names its hold after a restart. Version 5 gives each device `judged_build`, the build a sync last judged against the approved commits, NULL after pairing, so that the paired build is judged at the device's first sync (C9.4); each conductor send `created_at`, its own stamp, by which prune deletes a send whose hold is gone once it is 30 days old; and `audit` an index on `op`, so that the health checks' reads of the records are index-backed.

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_store.py
import json, stat
from pathlib import Path
from agent_inbox.store import (open_store, put_item, get_item, events_after, compact, compacted_through,
                               prune, meta_get, head_seq)

KEY = bytes(range(32))
T0 = 1794090000.0
DAY = 86400.0

def d1():
    item = json.loads((Path(__file__).parent / "fixtures/item_d1.json").read_text())
    item.update(seq=0, rev=0, display_digest="", tag="")
    return item

def test_open_store_modes_and_wal(tmp_path):
    db = open_store(tmp_path / "s" / "inbox.sqlite3")
    assert stat.S_IMODE((tmp_path / "s").stat().st_mode) == 0o700
    assert stat.S_IMODE((tmp_path / "s" / "inbox.sqlite3").stat().st_mode) == 0o600
    assert db.execute("PRAGMA journal_mode").fetchone()[0] == "wal"
    assert meta_get(db, "schema_version") == "5" and head_seq(db) == 0

def test_put_item_revs_and_events(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    a = put_item(db, d1(), T0, KEY)
    assert (a["rev"], a["seq"], a["tag"]) == (1, 1, "4eb450bb3e22b520")
    assert a["display_digest"] == "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a"
    assert put_item(db, a, T0 + 1, KEY)["seq"] == 1
    b = put_item(db, {**a, "state": "held", "stream": None}, T0 + 2, KEY)
    assert (b["rev"], b["seq"]) == (2, 2)
    events = events_after(db, 0, 500)
    assert [(e["seq"], e["type"]) for e in events] == [(1, "item"), (2, "item")]
    assert events[1]["at"] == "2026-11-07T22:20:02.000Z" and events[1]["data"]["context"] is None
    assert events[1]["data"]["seq"] == 2
    assert get_item(db, "qna:2b3b5c56de32")["context"].startswith("I compared")

def test_positron_event_is_withheld(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    put_item(db, {**d1(), "positron": True}, T0, KEY)
    data = events_after(db, 0, 1)[0]["data"]
    assert data["withheld"] is True and data["ask"] is None and data["options"] is None

def test_compaction_keeps_open_items_latest_event(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    put_item(db, d1(), T0, KEY)                                            # seq 1, open
    other = {**d1(), "id": "qna:9f3c0d1e2a4b"}
    other["native"] = {**other["native"], "router_id": "9f3c0d1e2a4b"}
    c = put_item(db, other, T0, KEY)                                        # seq 2
    put_item(db, {**c, "state": "answered", "stream": None}, T0 + 1, KEY)   # seq 3, closed
    assert compact(db, T0 + 31 * DAY) == 2
    assert [e["seq"] for e in events_after(db, 0, 500)] == [1]
    assert compacted_through(db) == 3
    assert head_seq(db) == 3

def test_prune_deletes_items_closed_thirty_days(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    a = put_item(db, d1(), T0, KEY)
    put_item(db, {**a, "state": "answered", "stream": None}, T0, KEY)
    assert prune(db, T0 + 29 * DAY) == 0
    assert prune(db, T0 + 31 * DAY) == 1 and get_item(db, a["id"]) is None
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_store.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.store'`.

- [ ] **Step 3: Implement `store.py`**

`put_item` runs in one `txn`: insert the event with placeholder data, take its `seq`, write the snapshot with that `seq` into it, then upsert the item. `compact` deletes events older than 30 days except, for each item not in `CLOSED_STATES`, its highest-`seq` event, and records the highest deleted `seq` in `meta.compacted_through`. `prune` deletes items whose `stream` is `null`, whose state is not `held`, `sending` or `awaiting_confirmation`, and whose `closed_at` is more than 30 days old; it also deletes audit rows older than 365 days after storing the last deleted row's `seq` and `hash` in `meta.audit_base_seq` and `meta.audit_base_hash` (C2.4's `audit.base`), and `seen_nonces` older than 600 s.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_store.py -v`
Expected: 5 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/store.py gateway/tests/test_store.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: the item store and its append-only event log"
```

### Task 6: The audit chain and `agent-inbox audit verify`

**Files:**
- Create: `gateway/agent_inbox/audit.py`, `gateway/tests/test_audit.py`
- Modify: `gateway/agent_inbox/cli.py` (add `audit verify`)

**Interfaces:**
- Consumes: `store.open_store`, `store.txn`, `store.meta_get` (Task 5); `canonical.canonical_json`, `canonical.sha256_hex` (Task 2); `cli.command` (Task 1).
- Produces: `chain_link(prev_hex: str, body_sha256_hex: str) -> str` (C4.5); `audit_body(op: str, now: float, **fields) -> dict` (`{"op": op, "at": ts(now), **fields}`; values are ids, codes, hashes and the whole signature headers, never item text); `append_audit(db, body: dict, now: float) -> tuple[int, str]` (hashes `{**body, "seq": seq}`; fills the `op`, `device_id`, `answer_id`, `message_id` columns from the body); `verify_chain(db) -> tuple[bool, int | None, int]` (ok, first broken seq, records in the chain; starts from `meta.audit_base_hash` or 64 zeros); `audit_summaries(db, after: int, limit: int = 1000) -> dict` (C2.4's `audit` object, `base` included: `{"seq", "hash"}` from `meta.audit_base_seq` and `meta.audit_base_hash`, the last pruned record, or `0` and 64 zeros before any prune); `approvals(db, op: str) -> list[dict]` (bodies of `router-approve` or `build-approve` records, oldest first).

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_audit.py
from agent_inbox.store import open_store
from agent_inbox.audit import chain_link, append_audit, audit_body, verify_chain, audit_summaries, approvals
from agent_inbox.cli import main

T0 = 1794090000.0

def test_a1_vector(tmp_path):
    assert chain_link("0" * 64, "2c8a995c328928f6b690413cb5e4c8070f65f275a7cc2aa573b9fd4fad0dae13") == \
        "a082696710ffad16784689a16a63a57d0b5fd400908122bb52781d1861b8c862"
    db = open_store(tmp_path / "inbox.sqlite3")
    assert append_audit(db, {"op": "pair"}, T0) == (1, "a082696710ffad16784689a16a63a57d0b5fd400908122bb52781d1861b8c862")
    assert append_audit(db, {"op": "answer"}, T0 + 1) == (2, "23e197243b359ee3b640f5427dd928177819ec4f6b49b0953c7f2d2f66b7008b")
    assert verify_chain(db) == (True, None, 2)

def test_a_rewritten_record_is_a_break(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    append_audit(db, {"op": "pair"}, T0); append_audit(db, {"op": "answer"}, T0)
    db.execute("""UPDATE audit SET body='{"op":"pair","seq":1,"x":1}' WHERE seq=1""")
    assert verify_chain(db) == (False, 1, 2)

def test_summaries_carry_answer_ids(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    append_audit(db, audit_body("answer", T0, device_id="7c1e2b9a40d3",
                                answer_id="0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", verdict="accepted"), T0)
    s = audit_summaries(db, after=0)
    assert (s["head"], s["more"]) == (1, False)
    assert s["base"] == {"seq": 0, "hash": "0" * 64}
    rec = s["records"][0]
    assert (rec["seq"], rec["op"], rec["device_id"], rec["answer_id"], rec["message_id"]) == (
        1, "answer", "7c1e2b9a40d3", "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", None)
    assert approvals(db, "router-approve") == []

def test_cli_audit_verify(tmp_path, capsys):
    (tmp_path / "gateway.toml").write_text('lan = "192.168.1.20"\nwg = "10.6.0.1"\n')
    db = open_store(tmp_path / "inbox.sqlite3"); append_audit(db, {"op": "pair"}, T0); db.close()
    assert main(["--env", "dev", "--state-dir", str(tmp_path), "audit", "verify"]) == 0
    assert capsys.readouterr().out.strip() == "ok 1 records"
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_audit.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.audit'`.

- [ ] **Step 3: Implement `audit.py` and the command**

`append_audit` reads the previous `hash` inside its `txn`. `agent-inbox audit verify` prints `ok <n> records` and returns 0, or `broken at <seq>` and returns 1.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_audit.py -v`
Expected: 4 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/audit.py gateway/agent_inbox/cli.py gateway/tests/test_audit.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: the hash-chained audit and audit verify"
```

## Phase B: the security layer

### Task 7: The TLS identity and the pin

**Files:**
- Create: `gateway/agent_inbox/tlsid.py`, `gateway/tests/test_tlsid.py`

**Interfaces:**
- Consumes: nothing beyond the standard library and `cryptography`.
- Produces: `TlsPaths` (frozen dataclass: `ca: Path`, `leaf: Path`, `key: Path`); `ensure_tls(tls_dir: Path, addresses: tuple[str, str], now: float) -> TlsPaths`; `spki_pin(point: bytes) -> str` (CC-2: SHA-256 of the 26-byte prefix `3059301306072a8648ce3d020106082a8648ce3d030107034200` and the 65-byte point, lowercase hex); `leaf_pin(paths: TlsPaths) -> str`; `server_context(paths: TlsPaths) -> ssl.SSLContext`.

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_tlsid.py
import ssl, stat
from cryptography import x509
from cryptography.hazmat.primitives.asymmetric import ec
from agent_inbox.tlsid import ensure_tls, spki_pin, leaf_pin, server_context

ADDRS = ("192.168.1.20", "10.6.0.1")
T0 = 1794090000.0

def sans(paths):
    leaf = x509.load_pem_x509_certificate(paths.leaf.read_bytes())
    return sorted(str(a) for a in leaf.extensions.get_extension_for_class(
        x509.SubjectAlternativeName).value.get_values_for_type(x509.IPAddress))

def test_pin_vector_p1():
    point = bytes.fromhex("045ecbe4d1a6330a44c8f7ef951d4bf165e6c6b721efada985fb41661bc6e7fd6c"
                          "8734640c4998ff7e374b06ce1a64a2ecd82ab036384fb83d9a79b127a27d5032")
    assert spki_pin(point) == "2b985badf1bac8293f6b92e8c0acc1139bc5a5ecbbf97a6271dcf0d4f6c68af6"

def test_ensure_tls_makes_a_p256_ca_and_leaf_once(tmp_path):
    paths = ensure_tls(tmp_path / "tls", ADDRS, T0)
    leaf = x509.load_pem_x509_certificate(paths.leaf.read_bytes())
    ca = x509.load_pem_x509_certificate(paths.ca.read_bytes())
    leaf.verify_directly_issued_by(ca)
    assert isinstance(leaf.public_key().curve, ec.SECP256R1) and sans(paths) == ["10.6.0.1", "192.168.1.20"]
    assert stat.S_IMODE(paths.key.stat().st_mode) == 0o600
    assert stat.S_IMODE((tmp_path / "tls").stat().st_mode) == 0o700
    assert leaf_pin(ensure_tls(tmp_path / "tls", ADDRS, T0 + 5)) == leaf_pin(paths)

def test_changed_addresses_reissue_the_leaf_with_the_same_key(tmp_path):
    pin = leaf_pin(ensure_tls(tmp_path / "tls", ADDRS, T0))
    paths = ensure_tls(tmp_path / "tls", ("192.168.1.21", "10.6.0.1"), T0 + 5)
    assert leaf_pin(paths) == pin and sans(paths) == ["10.6.0.1", "192.168.1.21"]

def test_server_context_is_tls13_only(tmp_path):
    ctx = server_context(ensure_tls(tmp_path / "tls", ADDRS, T0))
    assert ctx.minimum_version == ssl.TLSVersion.TLSv1_3 and ctx.maximum_version == ssl.TLSVersion.TLSv1_3
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_tlsid.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.tlsid'`.

- [ ] **Step 3: Implement `tlsid.py`**

CC-2: a P-256 CA (`BasicConstraints(ca=True)`, subject `CN=agent-inbox CA <hostname>`) and a P-256 leaf signed by it (`BasicConstraints(ca=False)`, `ExtendedKeyUsage(serverAuth)`, SANs exactly the two `IPAddress` entries), both valid from `now` minus one day for 3,650 days. An existing leaf whose SANs differ from `addresses` is re-issued with its existing key, so the pin and the pairing survive a changed address; the CA key never leaves `tls/` (`ca.key`, 0600). The pin is computed from the point, never from the certificate's own DER.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_tlsid.py -v`
Expected: 4 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/tlsid.py gateway/tests/test_tlsid.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: the gateway's own CA, leaf certificate and pin"
```

### Task 8: Request signatures and the nonce cache

**Files:**
- Create: `gateway/agent_inbox/sigs.py`, `gateway/tests/test_sigs.py`
- Modify: `gateway/tests/helpers.py` (add `TEST_SCALARS`, `point_of`, `sign_headers`)

**Interfaces:**
- Consumes: `vocab.GatewayError` (Task 3); `store.open_store` (Task 5).
- Produces:
  - `EMPTY_DIGEST = "sha-256=:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=:"`; `content_digest(body: bytes) -> str`; `check_digest(header: str, body: bytes) -> None` (`content_digest_mismatch`).
  - `ParsedSig` (frozen dataclass: `keyid: str`, `created: int`, `nonce: str`, `params: str` (the Signature-Input value after `inbox=`), `signature: bytes` (64 raw bytes), `digest: str`); `parse_sig_headers(headers: Mapping[str, str]) -> ParsedSig` (case-insensitive names; `signature_missing` when any of the three is absent, `signature_malformed` when a value misses C4.1's patterns).
  - `check_created(created: int, now: float) -> None` (`signature_stale` beyond ±60 s).
  - `signature_base(method: str, raw_path: str, raw_query: str, digest: str, params: str) -> bytes` (C4.2; `raw_query` without its `?`).
  - `verify_raw(point: bytes, signature: bytes, data: bytes) -> bool`; `point_from_b64url(text: str) -> bytes` (`malformed_key` unless an uncompressed point on P-256).
  - `nonce_fresh(db, keyid: str, nonce: str, now: float) -> bool` (inserts and returns `True` once per pair within 600 s).
  - `tests/helpers.py`: `TEST_SCALARS = (1, 2, 3)`; `point_of(scalar: int) -> bytes`; `sign_headers(method: str, path: str, query: str, body: bytes, keyid: str, scalar: int, created: int, nonce: str) -> dict[str, str]`.

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_sigs.py
import hashlib
import pytest
from agent_inbox.sigs import (EMPTY_DIGEST, content_digest, parse_sig_headers, signature_base, verify_raw,
                              point_from_b64url, check_created, nonce_fresh)
from agent_inbox.store import open_store
from agent_inbox.vocab import GatewayError
from tests.helpers import point_of, sign_headers

S1_BODY = (b'{"answer_id":"0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10","choice":"1","condition":null,'
           b'"display_digest":"3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a",'
           b'"given_at":"2026-11-07T22:20:05.123Z","hold_ms":3000,"outbox":false,"path":"screen"}')
S1 = {"Content-Digest": "sha-256=:8SIc4BlJkgfErkN6UTkgVJMsYI0u2+41hA6+W+A/1zY=:",
      "Signature-Input": 'inbox=("@method" "@path" "@query" "content-digest");created=1794090005;'
                         'keyid="7c1e2b9a40d3.sig";nonce="NmkxjQ3gLBio8-S9irAVuQ"',
      "Signature": "inbox=:3EpWDarkw3uWk4rHluHZqR5CD/s49oF+em/UBgQDQew40tiAne2zwdooZkazK16UX8bqL1v3GxzdLiKnHznAAw==:"}

def test_s1_vector_verifies():
    assert len(S1_BODY) == 250 and content_digest(S1_BODY) == S1["Content-Digest"]
    p = parse_sig_headers(S1)
    assert (p.keyid, p.created, p.nonce) == ("7c1e2b9a40d3.sig", 1794090005, "NmkxjQ3gLBio8-S9irAVuQ")
    base = signature_base("POST", "/v1/items/qna:2b3b5c56de32/answer", "", p.digest, p.params)
    assert len(base) == 285
    assert hashlib.sha256(base).hexdigest() == "4ccabcd09319bf1d7c909b039e424635a5f34fdc0186944d0e2ce8543d30bbfa"
    assert verify_raw(point_of(1), p.signature, base) and not verify_raw(point_of(1), p.signature, base + b"x")

def test_empty_body_digest():
    assert content_digest(b"") == EMPTY_DIGEST

@pytest.mark.parametrize("value", [
    'inbox=("@method" "@path" "content-digest");created=1794090005;keyid="7c1e2b9a40d3.sig";nonce="NmkxjQ3gLBio8-S9irAVuQ"',
    'inbox=("@method" "@path" "@query" "content-digest");keyid="7c1e2b9a40d3.sig";created=1794090005;nonce="NmkxjQ3gLBio8-S9irAVuQ"',
    'inbox=("@method" "@path" "@query" "content-digest");created=1794090005;keyid="7c1e2b9a40d3.sig";nonce="short"',
])
def test_header_grammar_is_strict(value):
    with pytest.raises(GatewayError) as e:
        parse_sig_headers({**S1, "Signature-Input": value})
    assert e.value.code == "signature_malformed"

def test_missing_header_and_stale_clock():
    with pytest.raises(GatewayError) as e:
        parse_sig_headers({k: v for k, v in S1.items() if k != "Signature"})
    assert e.value.code == "signature_missing"
    check_created(1794090005, 1794090065.0)
    with pytest.raises(GatewayError) as e:
        check_created(1794090005, 1794090066.0)
    assert e.value.code == "signature_stale"

def test_query_is_covered_and_helper_round_trips():
    h = sign_headers("GET", "/v1/sync", "after=0&limit=500", b"", "7c1e2b9a40d3.sig", 1, 1794090005,
                     "NmkxjQ3gLBio8-S9irAVuQ")
    p = parse_sig_headers(h)
    base = signature_base("GET", "/v1/sync", "after=0&limit=500", p.digest, p.params)
    assert b'"@query": ?after=0&limit=500\n' in base and verify_raw(point_of(1), p.signature, base)

def test_points():
    assert point_from_b64url("BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU") == point_of(1)
    with pytest.raises(GatewayError) as e:
        point_from_b64url("BA" + "A" * 85)
    assert e.value.code == "malformed_key"

def test_nonce_cache(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    assert nonce_fresh(db, "7c1e2b9a40d3.sig", "NmkxjQ3gLBio8-S9irAVuQ", 1794090005.0)
    assert not nonce_fresh(db, "7c1e2b9a40d3.sig", "NmkxjQ3gLBio8-S9irAVuQ", 1794090100.0)
    assert nonce_fresh(db, "7c1e2b9a40d3.roster", "NmkxjQ3gLBio8-S9irAVuQ", 1794090100.0)
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_sigs.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.sigs'`.

- [ ] **Step 3: Implement `sigs.py` and the helpers**

The three patterns are C4.1's, verbatim. `verify_raw` turns `r ‖ s` into DER with `encode_dss_signature` and verifies with `ec.ECDSA(hashes.SHA256())` over the base. `sign_headers` derives the key with `ec.derive_private_key(scalar, ec.SECP256R1())`, signs the base, and converts the DER signature to 64 raw bytes with `decode_dss_signature`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_sigs.py -v`
Expected: 9 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/sigs.py gateway/tests/helpers.py gateway/tests/test_sigs.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: RFC 9421 request verification and the nonce cache"
```

### Task 9: Hera's factor

**Files:**
- Create: `gateway/agent_inbox/factor.py`, `gateway/factor/hera_factor.swift`, `gateway/tests/test_factor.py`
- Modify: `gateway/README.md` (building the helper; preparing a YubiKey)

**Interfaces:**
- Consumes: `config.Config`, `config.load_config` (Task 1).
- Produces: `HeraFactor` (a `typing.Protocol`: `name: str`, `confirm(self, reason: str) -> bool`, blocking until John acts, `False` on refusal or failure); `LocalAuthFactor(helper: Path, run=subprocess.run)`; `YubiKeyFactor(slot: int = 2, ykman: str = "ykman", run=subprocess.run)`; `NoFactor()` (always `True`; development only); `factor_for(cfg: Config) -> HeraFactor`.

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_factor.py
from agent_inbox.config import load_config
from agent_inbox.factor import LocalAuthFactor, YubiKeyFactor, NoFactor, factor_for

def test_localauth_runs_the_helper_with_the_reason(tmp_path):
    helper = tmp_path / "hera-factor"
    helper.write_text('#!/bin/sh\n[ "$1" = "Pair iPhone with the agent inbox" ]\n'); helper.chmod(0o755)
    assert LocalAuthFactor(helper).confirm("Pair iPhone with the agent inbox") is True
    assert LocalAuthFactor(helper).confirm("anything else") is False
    assert LocalAuthFactor(tmp_path / "missing").confirm("x") is False

def test_yubikey_needs_a_touch_response():
    seen = []
    class Ok: returncode = 0; stdout = "a" * 40 + "\n"
    class Fail: returncode = 1; stdout = ""
    assert YubiKeyFactor(run=lambda argv, **kw: seen.append(argv) or Ok()).confirm("x") is True
    assert seen[0][:4] == ["ykman", "otp", "calculate", "2"] and len(seen[0][4]) == 32
    assert YubiKeyFactor(run=lambda argv, **kw: Fail()).confirm("x") is False

def test_factor_for(tmp_path):
    (tmp_path / "gateway.toml").write_text('lan = "192.168.1.20"\nwg = "10.6.0.1"\nfactor = "yubikey"\n')
    assert isinstance(factor_for(load_config("prod", state_dir=tmp_path)), YubiKeyFactor)
    assert isinstance(factor_for(load_config("dev", state_dir=tmp_path)), NoFactor)
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_factor.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.factor'`.

- [ ] **Step 3: Implement `factor.py` and the helper**

`LocalAuthFactor.confirm` runs `[helper, reason]` with a 120 s timeout and is `True` only on exit 0; a missing helper is `False`. `YubiKeyFactor.confirm` runs `[ykman, "otp", "calculate", str(slot), <16 random bytes as hex>]` with a 60 s timeout and is `True` only on exit 0 with 40 hex characters on stdout; the README says to program the slot once with `ykman otp chalresp --touch --generate 2`. `factor_for` maps `localauth` to `LocalAuthFactor(cfg.bin_dir / "hera-factor")`, `yubikey` to `YubiKeyFactor()`, and `none` (development only, Task 1) to `NoFactor()`. `hera_factor.swift` evaluates `LAContext().evaluatePolicy(.deviceOwnerAuthenticationWithBiometricsOrCompanion, localizedReason: CommandLine.arguments[1])` with `localizedFallbackTitle = ""`, so that no password can stand in, waits on a semaphore, and exits 0 on success and 1 otherwise; the README builds it with `install -d -m 700 ~/.local/share/agent-inbox ~/.local/share/agent-inbox/bin && swiftc -O gateway/factor/hera_factor.swift -o ~/.local/share/agent-inbox/bin/hera-factor` (the state directory is 0700, Global Constraints).

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_factor.py -v`
Expected: 3 passed.

- [ ] **Step 5: Check the helper on hera, with John at the keyboard**

Run: `install -d -m 700 ~/.local/share/agent-inbox ~/.local/share/agent-inbox/bin && swiftc -O /Users/johnw/src/sys/agent-inbox/gateway/factor/hera_factor.swift -o ~/.local/share/agent-inbox/bin/hera-factor && ~/.local/share/agent-inbox/bin/hera-factor "Test the agent inbox factor"; echo "exit $?"`
Expected: Touch ID or the Watch is asked; `exit 0` after approval and `exit 1` after Cancel. If hera offers neither, record that in the README and set `factor = "yubikey"` at setup.

- [ ] **Step 6: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/factor.py gateway/factor/hera_factor.swift gateway/tests/test_factor.py gateway/README.md
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: hera's factor for pairing, LocalAuthentication or a YubiKey touch"
```

### Task 10: Pairing and the roster

**Files:**
- Create: `gateway/agent_inbox/pairing.py`, `gateway/tests/test_pairing.py`
- Modify: `gateway/agent_inbox/cli.py` (add `pair`, `revoke`), `gateway/tests/helpers.py` (add `b64url(point: bytes) -> str`)

**Interfaces:**
- Consumes: `store.*`, `audit.append_audit`, `audit.audit_body` (Tasks 5, 6); `sigs.point_from_b64url` (Task 8); `factor.factor_for` (Task 9); `tlsid.ensure_tls`, `tlsid.leaf_pin` (Task 7); `vocab.GatewayError` (Task 3); `ids.new_token`, `ids.new_device_id` (Task 2).
- Produces:
  - `PAIR_CODE_TTL_S = 300`; `PENDING_TTL_S = 600`; `PairTicket` (frozen: `code`, `url`, `expires_at: float`, `rekey: str | None`).
  - `pair_url(cfg: Config, code: str, pin: str, exp: int) -> str` (C6.1, fields in its order).
  - `issue_pair_code(db, cfg: Config, pin: str, now: float, rekey: str | None = None) -> PairTicket` (stores only the code's SHA-256).
  - `comparison_code(code: str, sig_key: str, roster_key: str, pin: str) -> str` (C6.3).
  - `begin_pairing(db, cfg: Config, body: dict, keyid: str, pin: str, now: float) -> dict` (C6.2's 202 body; refusals as C6.2's codes); `confirm_pairing(db, device_id: str, now: float) -> dict` (the terminal's confirmation, run after hera's factor); `approve_device(db, device_id: str, by_device: str, now: float) -> dict`; `revoke_device(db, device_id: str, by: str, now: float) -> dict` (`by` is `terminal` or `device:<id>`); `expire_pending(db, now: float) -> int`.
  - `KeyRef` (frozen: `device_id: str | None`, `kind: str` (`sig`|`roster`|`pair`), `point: bytes`, `state: str | None`, `awaiting: list[str]`); `lookup_key(db, keyid: str) -> KeyRef | None`.
  - `device_json(row) -> dict` (C6.5); `roster(db) -> list[dict]`. Each change appends a `roster` event (C2.1) and an audit record (`pair-begin`, `pair-confirm`, `device-approve`, `device-revoke`).

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_pairing.py
import pytest
from agent_inbox.config import load_config
from agent_inbox.store import open_store
from agent_inbox.pairing import (pair_url, issue_pair_code, comparison_code, begin_pairing, confirm_pairing,
                                 approve_device, revoke_device, expire_pending, lookup_key)
from agent_inbox.vocab import GatewayError
from tests.helpers import point_of, b64url

PIN = "2b985badf1bac8293f6b92e8c0acc1139bc5a5ecbbf97a6271dcf0d4f6c68af6"
SIG, ROSTER = b64url(point_of(1)), b64url(point_of(2))
T0 = 1794090000.0

def setup(tmp_path, env="prod"):
    (tmp_path / "gateway.toml").write_text('lan = "192.168.1.20"\nwg = "10.6.0.1"\n')
    return open_store(tmp_path / "inbox.sqlite3"), load_config(env, state_dir=tmp_path)

def body(code, sig=SIG, roster=ROSTER, **kw):
    return {"code": code, "name": "iPhone", "platform": "ios", "model": "iPhone17,1", "os": "26.2",
            "key_storage": "secure-enclave", "sig_key": sig, "roster_key": roster,
            "build": {"commit": "dev", "profile_expires_at": None}, "rekey": None, **kw}

def code_of(e):
    return e.value.code

def test_vectors():
    assert SIG == "BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU"
    assert comparison_code("day6-mTEWr8OgGabwfPAjg", SIG, ROSTER, PIN) == "239620"

def test_pair_url(tmp_path):
    _, cfg = setup(tmp_path)
    assert pair_url(cfg, "day6-mTEWr8OgGabwfPAjg", PIN, 1794090300) == (
        "agentinbox://pair?v=1&env=prod&gw=hera&code=day6-mTEWr8OgGabwfPAjg"
        "&lan=192.168.1.20:7443&wg=10.6.0.1:7443&pin=" + PIN + "&exp=1794090300")

def test_first_device_pairs_after_the_terminal_confirms(tmp_path):
    db, cfg = setup(tmp_path)
    t = issue_pair_code(db, cfg, PIN, T0)
    r = begin_pairing(db, cfg, body(t.code), "pair:" + SIG, PIN, T0 + 10)
    assert (r["state"], r["awaiting"], r["gateway"], r["env"]) == ("pending", ["terminal"], "hera", "prod")
    assert r["comparison_code"] == comparison_code(t.code, SIG, ROSTER, PIN)
    assert lookup_key(db, r["device_id"] + ".sig").state == "pending"
    dev = confirm_pairing(db, r["device_id"], T0 + 20)
    assert (dev["state"], dev["awaiting"], dev["approved_by"]) == ("active", [], "terminal")
    assert lookup_key(db, r["device_id"] + ".roster").point == point_of(2)

def test_code_is_single_use_and_expires(tmp_path):
    db, cfg = setup(tmp_path)
    t = issue_pair_code(db, cfg, PIN, T0)
    begin_pairing(db, cfg, body(t.code), "pair:" + SIG, PIN, T0 + 10)
    with pytest.raises(GatewayError) as e:
        begin_pairing(db, cfg, body(t.code, b64url(point_of(4)), b64url(point_of(5))), "pair:" + b64url(point_of(4)), PIN, T0 + 11)
    assert code_of(e) == "pair_code_invalid"
    late = issue_pair_code(db, cfg, PIN, T0)
    with pytest.raises(GatewayError) as e:
        begin_pairing(db, cfg, body(late.code, b64url(point_of(4)), b64url(point_of(5))), "pair:" + b64url(point_of(4)), PIN, T0 + 301)
    assert code_of(e) == "pair_code_invalid"

@pytest.mark.parametrize("field,value,code", [("key_storage", "software", "software_key_refused"),
                                               ("platform", "simulator", "simulator_refused")])
def test_production_refuses_what_development_accepts(tmp_path, field, value, code):
    db, cfg = setup(tmp_path)
    with pytest.raises(GatewayError) as e:
        begin_pairing(db, cfg, body(issue_pair_code(db, cfg, PIN, T0).code, **{field: value}), "pair:" + SIG, PIN, T0 + 1)
    assert code_of(e) == code
    (tmp_path / "dev").mkdir()
    db2, dev = setup(tmp_path / "dev", env="dev")
    assert begin_pairing(db2, dev, body(issue_pair_code(db2, dev, PIN, T0).code, **{field: value}),
                         "pair:" + SIG, PIN, T0 + 1)["state"] == "pending"

def test_second_device_reuse_approval_and_revocation(tmp_path):
    db, cfg = setup(tmp_path)
    first = begin_pairing(db, cfg, body(issue_pair_code(db, cfg, PIN, T0).code), "pair:" + SIG, PIN, T0 + 1)["device_id"]
    confirm_pairing(db, first, T0 + 2)
    with pytest.raises(GatewayError) as e:
        begin_pairing(db, cfg, body(issue_pair_code(db, cfg, PIN, T0).code), "pair:" + SIG, PIN, T0 + 3)
    assert code_of(e) == "key_reused"
    s4, r5 = b64url(point_of(4)), b64url(point_of(5))
    second = begin_pairing(db, cfg, body(issue_pair_code(db, cfg, PIN, T0).code, s4, r5, name="iPad", platform="ipados"),
                           "pair:" + s4, PIN, T0 + 4)
    assert second["awaiting"] == ["terminal", "device"]
    assert confirm_pairing(db, second["device_id"], T0 + 5)["awaiting"] == ["device"]
    dev = approve_device(db, second["device_id"], first, T0 + 6)
    assert (dev["state"], dev["approved_by"]) == ("active", "device:" + first)
    with pytest.raises(GatewayError) as e:
        revoke_device(db, first, "device:" + first, T0 + 7)
    assert code_of(e) == "self_revoke"
    assert revoke_device(db, first, "terminal", T0 + 8)["state"] == "revoked"
    assert lookup_key(db, first + ".sig").state == "revoked"

def test_rekey_is_pending_until_the_terminal_confirms(tmp_path):
    db, cfg = setup(tmp_path)
    first = begin_pairing(db, cfg, body(issue_pair_code(db, cfg, PIN, T0).code), "pair:" + SIG, PIN, T0 + 1)["device_id"]
    confirm_pairing(db, first, T0 + 2)
    r6 = b64url(point_of(6))
    t = issue_pair_code(db, cfg, PIN, T0 + 3, rekey=first)
    r = begin_pairing(db, cfg, body(t.code, SIG, r6, rekey=first), first + ".sig", PIN, T0 + 4)
    assert (r["device_id"], r["state"], r["awaiting"]) == (first, "pending", ["terminal"])
    assert r["comparison_code"] == comparison_code(t.code, SIG, r6, PIN)
    assert lookup_key(db, first + ".sig").state == "pending" and lookup_key(db, first + ".roster").state == "pending"
    dev = confirm_pairing(db, first, T0 + 5)
    assert (dev["state"], dev["awaiting"]) == ("active", [])
    assert lookup_key(db, first + ".roster").point == point_of(6)

def test_pending_devices_expire(tmp_path):
    db, cfg = setup(tmp_path)
    begin_pairing(db, cfg, body(issue_pair_code(db, cfg, PIN, T0).code), "pair:" + SIG, PIN, T0)
    assert expire_pending(db, T0 + 600) == 0 and expire_pending(db, T0 + 601) == 1
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_pairing.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.pairing'`.

- [ ] **Step 3: Implement `pairing.py` and the two commands**

`begin_pairing` checks in this order: the code's hash exists, is unused and unexpired, and matches the call's kind (a rekey code names the device; any other failure is `pair_code_invalid`); `key_storage` and `platform` in production; both keys decode as points (`malformed_key`); the signer: `pair:<sig_key>` for a pairing, `<device>.sig` with `body.rekey` equal to that device and `sig_key` its enrolled key for a rekey; no key ever enrolled (`key_reused`, revoked devices included; for a rekey only the roster key must be new). A new device is `pending`, awaiting `["terminal"]`, or `["terminal", "device"]` when an active device exists; a rekey replaces the roster key and sets the device `pending`, awaiting `["terminal"]` (C6.4's "as before", C6.3, C6.5), so it signs only `GET /v1/sync` (C4.4) and its new roster key is unusable until `confirm_pairing`, after the factor, makes it `active` (CC-31); `expire_pending` drops it like any pending device. The code is marked used with the device's id. `agent-inbox pair --name NAME [--rekey DEVICE]`: hera's factor (`"Pair NAME with the agent inbox"`), then `issue_pair_code` with the pin from `ensure_tls(cfg.tls_dir, (cfg.lan, cfg.wg), now)`; the QR code from `qrencode -t ANSIUTF8 -o - <url>`, then the URL itself on its own line, whether or not `qrencode` is present, in both environments (C6.1); polling `pair_codes.device_id` once a second until the code expires; `Confirm on the phone: 239 620 matches? [y/N]`; on `y`, the factor again (CC-31), then `confirm_pairing`. `agent-inbox revoke DEVICE` revokes with `by="terminal"` and needs no factor.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_pairing.py -v`
Expected: 9 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/pairing.py gateway/agent_inbox/cli.py gateway/tests/helpers.py gateway/tests/test_pairing.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: pairing with hera's factor, the comparison code and the roster"
```

### Task 11: Switches: rate limits, the breaker and the kill switch

**Files:**
- Create: `gateway/agent_inbox/limits.py`, `gateway/tests/test_limits.py`
- Modify: `gateway/agent_inbox/cli.py` (add `disable`, `enable`)

**Interfaces:**
- Consumes: `store.meta_get`, `store.meta_set`, `audit.append_audit` (Tasks 5, 6); `vocab.GatewayError` (Task 3); `clock.ts` (Task 1).
- Produces:
  - `TokenBucket(per_minute: int, burst: int)` with `take(now: float) -> bool`; `AddressLimiter(per_minute: int = 300, burst: int = 60)` with `take(address: str, now: float) -> bool`.
  - `Switches(db, cfg: Config, on_trip: Callable[[str, float], None] | None = None)`: `kill_switch_on() -> bool`; `check_writes(now: float, path: str | None = None) -> None` (`writes_disabled`, then `breaker_tripped`, then `router_drift` with `args.path` when `path` is paused); `take_typed(device_id: str, risky: bool, now: float) -> None` (`device_rate`; feeds the breaker's minute and hour counts); `note_roster_failure(now: float) -> None`; `note_digest_mismatch(now: float) -> None`; `breaker() -> dict` (`{"tripped", "since", "cause"}`, persisted in `meta.breaker`); `reset_breaker(now: float) -> dict` (`breaker_not_tripped`); `pause_path(path: str, cause: str, now: float)`, `resume_path(path: str)`, `paused() -> list[dict]` (C10.1's `writes.paused`); `note_refusal(session_id: str, now: float) -> None`, `target_paused(session_id: str, now: float) -> bool`.
  - Breaker causes: `rate-minute`, `rate-hour`, `roster`, `digest`.

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_limits.py
import stat
import pytest
from agent_inbox.config import load_config
from agent_inbox.store import open_store
from agent_inbox.limits import Switches, TokenBucket
from agent_inbox.vocab import GatewayError
from agent_inbox.cli import main

T0 = 1794090000.0

def make(tmp_path):
    (tmp_path / "gateway.toml").write_text('lan = "192.168.1.20"\nwg = "10.6.0.1"\n')
    cfg = load_config("dev", state_dir=tmp_path)
    return Switches(open_store(cfg.store_path), cfg), cfg

def refused(fn, *a):
    with pytest.raises(GatewayError) as e:
        fn(*a)
    return e.value.code

def test_bucket_15_a_minute_bursts_of_5():
    b = TokenBucket(15, 5)
    assert all(b.take(T0) for _ in range(5)) and not b.take(T0) and b.take(T0 + 4)

def test_device_and_risky_limits(tmp_path):
    s, _ = make(tmp_path)
    for _ in range(5):
        s.take_typed("7c1e2b9a40d3", False, T0)
    assert refused(s.take_typed, "7c1e2b9a40d3", False, T0) == "device_rate"
    s.take_typed("aaaaaaaaaaaa", True, T0); s.take_typed("aaaaaaaaaaaa", True, T0)
    assert refused(s.take_typed, "aaaaaaaaaaaa", True, T0 + 1) == "device_rate"

def test_breaker_over_30_a_minute_and_reset(tmp_path):
    tripped = []
    s, _ = make(tmp_path)
    s.on_trip = lambda cause, now: tripped.append(cause)
    for i in range(31):
        s.take_typed(f"{i:012x}", False, T0)
    assert s.breaker()["tripped"] is True and tripped == ["rate-minute"]
    assert refused(s.check_writes, T0) == "breaker_tripped"
    assert s.reset_breaker(T0 + 1) == {"tripped": False, "since": None, "cause": None}
    assert refused(s.reset_breaker, T0 + 2) == "breaker_not_tripped"

def test_three_digest_mismatches_in_ten_minutes(tmp_path):
    s, _ = make(tmp_path)
    s.note_digest_mismatch(T0); s.note_digest_mismatch(T0 + 300)
    assert not s.breaker()["tripped"]
    s.note_digest_mismatch(T0 + 599)
    assert s.breaker()["cause"] == "digest"

def test_kill_switch_paths_and_targets(tmp_path):
    s, cfg = make(tmp_path)
    assert main(["--env", "dev", "--state-dir", str(tmp_path), "disable"]) == 0
    assert stat.S_IMODE(cfg.kill_switch_path.stat().st_mode) == 0o600
    assert refused(s.check_writes, T0) == "writes_disabled"
    assert main(["--env", "dev", "--state-dir", str(tmp_path), "enable"]) == 0
    s.pause_path("router", "router_drift", T0)
    assert refused(s.check_writes, T0, "router") == "router_drift"
    s.check_writes(T0, "conductor")
    for t in (T0, T0 + 60, T0 + 120):
        s.note_refusal("48d63b54-1793914207", t)
    assert s.target_paused("48d63b54-1793914207", T0 + 121)
    assert not s.target_paused("48d63b54-1793914207", T0 + 721)
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_limits.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.limits'`.

- [ ] **Step 3: Implement `limits.py` and the two commands**

Per device: `TokenBucket(15, 5)` for typed operations and `TokenBucket(2, 2)` for risky answers. The breaker counts typed operations across devices over a sliding 60 s and 3,600 s and trips above 30 and above 300; roster failures and digest mismatches trip at the third within 600 s. Three router refusals for one session within 600 s pause answers to it for 600 s from the third (`target_paused`). `disable` writes the kill switch file (0600) and an audit record `kill-switch` with `on: true`; `enable` removes it and records `on: false`; the breaker can be reset from a device, the kill switch never.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_limits.py -v`
Expected: 5 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/limits.py gateway/agent_inbox/cli.py gateway/tests/test_limits.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: rate limits, the breaker and the kill switch"
```

### Task 12: The HTTP app: listeners, caps, authentication and the roster calls

**Files:**
- Create: `gateway/agent_inbox/context.py`, `gateway/agent_inbox/api/__init__.py`, `gateway/agent_inbox/api/app.py`, `gateway/agent_inbox/api/roster.py`, `gateway/tests/test_app.py`
- Modify: `gateway/tests/helpers.py` (add `client_for`, `signed`)

**Interfaces:**
- Consumes: Tasks 3, 5, 6, 7, 8, 10, 11.
- Produces:
  - `context.Context` (a dataclass: `cfg: Config`, `db: sqlite3.Connection`, `clock: Clock`, `tag_key: bytes`, `pin: str`, `switches: Switches`, `addresses: AddressLimiter`); later tasks each add the field they name.
  - `api.app.build_app(ctx: Context) -> web.Application`; `api.app.ROUTE_KEYS: dict[tuple[str, str], str]` (method and canonical route to `sig`, `roster` or `pair`; CC-26); `api.app.listener_of(request) -> str` (`lan`, `wg` or `other`, by the socket's local address); `api.app.json_body(request) -> dict` (parsed only after authentication; `malformed` when not a JSON object); `api.app.start_listeners(app, cfg: Config, ssl_ctx: ssl.SSLContext) -> web.AppRunner` (two `TCPSite`s, `access_log=None`).
  - After authentication a handler reads `request["device"]` (C6.5 dict, or `None` for a pairing), `request["keyid"]` and `request["sig_headers"]` (the three headers whole, for the audit).
  - `api.roster.routes(ctx) -> list[web.RouteDef]`: `POST /v1/pair` (202), `POST /v1/devices/{device_id}/approve` (200 `{"device"}`), `POST /v1/devices/{device_id}/revoke` (`{"confirmed": true}`; 200 `{"device"}`; `needs_confirmation` otherwise), `POST /v1/breaker/reset` (200 `{"breaker"}`).
  - `tests/helpers.client_for(app) -> TestClient`; `tests/helpers.signed(client, method: str, path: str, *, keyid: str, scalar: int, created: int, body: bytes = b"", query: str = "", nonce: str | None = None) -> Awaitable[ClientResponse]`.

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_app.py
import json
from agent_inbox.config import load_config
from agent_inbox.clock import FakeClock
from agent_inbox.context import Context
from agent_inbox.store import open_store
from agent_inbox.limits import Switches, AddressLimiter
from agent_inbox.pairing import issue_pair_code, begin_pairing, confirm_pairing, revoke_device
from agent_inbox.api.app import build_app
from tests.helpers import run, client_for, signed, point_of, b64url

PIN = "2b985badf1bac8293f6b92e8c0acc1139bc5a5ecbbf97a6271dcf0d4f6c68af6"
NOW = 1794090005

def make_ctx(tmp_path):
    (tmp_path / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "10.6.0.1"\n')
    cfg = load_config("prod", state_dir=tmp_path)
    db = open_store(cfg.store_path)
    return Context(cfg=cfg, db=db, clock=FakeClock(float(NOW)), tag_key=bytes(range(32)), pin=PIN,
                   switches=Switches(db, cfg), addresses=AddressLimiter())

def enrol(ctx, sig=1, roster=2):
    s, r = b64url(point_of(sig)), b64url(point_of(roster))
    body = {"code": issue_pair_code(ctx.db, ctx.cfg, PIN, NOW).code, "name": "iPhone", "platform": "ios",
            "model": "iPhone17,1", "os": "26.2", "key_storage": "secure-enclave", "sig_key": s,
            "roster_key": r, "build": {"commit": "dev", "profile_expires_at": None}, "rekey": None}
    device = begin_pairing(ctx.db, ctx.cfg, body, "pair:" + s, PIN, NOW)["device_id"]
    confirm_pairing(ctx.db, device, NOW)
    return device

def test_auth_order_and_key_types(tmp_path):
    ctx = make_ctx(tmp_path)
    d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await c.post("/v1/ha/answer", data=b"{}")
            assert r.status == 404 and (await r.json())["error"]["code"] == "not_found"
            r = await c.post("/v1/breaker/reset", data=b"{}")
            assert r.status == 401 and (await r.json())["error"]["code"] == "signature_missing"
            r = await signed(c, "POST", "/v1/breaker/reset", keyid=d + ".sig", scalar=1, created=NOW, body=b"{}")
            assert (r.status, (await r.json())["error"]["code"]) == (403, "roster_required")
            r = await signed(c, "POST", "/v1/breaker/reset", keyid=d + ".roster", scalar=2, created=NOW, body=b"{}")
            assert (r.status, (await r.json())["error"]["code"]) == (409, "breaker_not_tripped")
            r = await signed(c, "POST", "/v1/breaker/reset", keyid=d + ".roster", scalar=2, created=NOW - 61, body=b"{}")
            assert (await r.json())["error"]["code"] == "signature_stale"
            r = await signed(c, "POST", "/v1/breaker/reset", keyid="ffffffffffff.roster", scalar=2, created=NOW, body=b"{}")
            assert (await r.json())["error"]["code"] == "unknown_key"
            r = await signed(c, "POST", "/v1/breaker/reset", keyid=d + ".roster", scalar=3, created=NOW, body=b"{}")
            assert (await r.json())["error"]["code"] == "signature_invalid"
            r1 = await signed(c, "POST", "/v1/breaker/reset", keyid=d + ".roster", scalar=2, created=NOW,
                              body=b"{}", nonce="AAAAAAAAAAAAAAAAAAAAAA")
            r2 = await signed(c, "POST", "/v1/breaker/reset", keyid=d + ".roster", scalar=2, created=NOW,
                              body=b"{}", nonce="AAAAAAAAAAAAAAAAAAAAAA")
            assert r1.status == 409 and (await r2.json())["error"]["code"] == "nonce_replayed"
            r = await signed(c, "POST", "/v1/breaker/reset", keyid=d + ".roster", scalar=2, created=NOW,
                             body=b"x" * (64 * 1024 + 1))
            assert (r.status, (await r.json())["error"]["code"]) == (413, "too_large")
    run(go())

def test_pairing_and_device_calls_over_http(tmp_path):
    ctx = make_ctx(tmp_path)
    first = enrol(ctx)
    s4, r5 = b64url(point_of(4)), b64url(point_of(5))
    body = json.dumps({"code": issue_pair_code(ctx.db, ctx.cfg, PIN, NOW).code, "name": "iPad",
                       "platform": "ipados", "model": "iPad16,3", "os": "26.2", "key_storage": "secure-enclave",
                       "sig_key": s4, "roster_key": r5, "build": {"commit": "dev", "profile_expires_at": None},
                       "rekey": None}).encode()
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", "/v1/pair", keyid="pair:" + s4, scalar=4, created=NOW, body=body)
            assert r.status == 202
            second = (await r.json())["device_id"]
            confirm_pairing(ctx.db, second, NOW)
            r = await signed(c, "POST", f"/v1/devices/{second}/approve", keyid=first + ".roster", scalar=2,
                             created=NOW, body=b"{}")
            assert r.status == 200 and (await r.json())["device"]["state"] == "active"
            r = await signed(c, "POST", f"/v1/devices/{first}/revoke", keyid=first + ".roster", scalar=2,
                             created=NOW, body=b'{"confirmed": true}')
            assert (await r.json())["error"]["code"] == "self_revoke"
            revoke_device(ctx.db, first, "terminal", NOW)
            r = await signed(c, "POST", "/v1/breaker/reset", keyid=first + ".roster", scalar=2, created=NOW, body=b"{}")
            assert (r.status, (await r.json())["error"]["code"]) == (403, "device_revoked")
    run(go())
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_app.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.context'`.

- [ ] **Step 3: Implement the context, the app and the roster calls**

Three middlewares, outermost first. Errors: a `GatewayError` becomes `error_body(err, ctx.cfg.tz, {d["device_id"]: d["name"] for d in pairing.roster(ctx.db)})` as JSON; any other exception becomes 500 `internal`, logged by `log_event` with the exception's class name only. Caps: the request line and headers over 8 KiB, or a `Content-Length` or read body over 64 KiB (4 KiB on `POST /v1/pair`), is 413 `too_large`; `AddressLimiter` refuses with 429 `rate_limited` and `retry_after_s`; `/v1/ha/` paths answer 404 `not_found` here, before authentication. Authentication follows C4.3 in order, building the base from `request.rel_url.raw_path` and `request.rel_url.raw_query_string`: header grammar; `check_created`; `lookup_key` (`unknown_key`); a `pending` device gets 403 `device_pending` with `args.awaiting` on every call, a `revoked` one 403 `device_revoked`; the route's key type from `ROUTE_KEYS` (`roster_required`, `sig_required`; `POST /v1/pair` takes `pair:` or `<device>.sig`); `check_digest`; `verify_raw` (`signature_invalid`, and `note_roster_failure` when a roster key failed); `nonce_fresh` (`nonce_replayed`). Every route not in `ROUTE_KEYS` is a `sig` route.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_app.py -v`
Expected: 2 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/context.py gateway/agent_inbox/api/__init__.py gateway/agent_inbox/api/app.py gateway/agent_inbox/api/roster.py gateway/tests/helpers.py gateway/tests/test_app.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: the HTTP app, request authentication and the roster calls"
```

## Phase C: the readers

### Task 13: The subprocess runner and agent-deck's catalog

**Files:**
- Create: `gateway/agent_inbox/readers/__init__.py`, `gateway/agent_inbox/readers/run.py`, `gateway/agent_inbox/readers/catalog.py`
- Create: `gateway/tests/fixtures/catalog_list.json`, `gateway/tests/fixtures/conductor_status.json`, `gateway/tests/test_catalog.py`

**Interfaces:**
- Consumes: `config.Config`, `clock.Clock` (Task 1); `logrule.log_event` (Task 1).
- Produces:
  - `run.RunResult` (frozen: `code: int | None`, `data: object | None`, `stdout_len: int`, `stdout_sha256: str`, `timed_out: bool`); `async run.run_json(argv: list[str], *, stdin: str | None = None, timeout: float, env: dict[str, str] | None = None) -> RunResult` (kills the child on timeout; `data` is the parsed stdout on exit 0, else `None`; logs only `argv[0]`, the exit code, and stdout's length and SHA-256).
  - `catalog.KEEP: tuple[str, ...] = ("id", "title", "tool", "status", "substate", "substate_detail", "group", "conductor_name", "claude_session_id", "codex_session_id", "tmux_session", "transcript_path", "last_activity_at", "viewers", "parent_session_id")`; no other field of a row is read.
  - `catalog.Session` (frozen: `id`, `title`, `host`, `remote: str | None`, `tool`, `status`, `substate`, `substate_detail`, `group`, `conductor_name`, `claude_session_id`, `codex_session_id`, `tmux_session`, `transcript_path`, `last_activity_at: float | None`, `viewer_activity: tuple[float, ...]`, `parent_session_id`; text fields `str | None`).
  - `catalog.parse_time(text: str | None) -> float | None` (the three forms of u2 F13; `None` when unparsable); `catalog.parse_session(row: dict, host: str, remote: str | None) -> Session`; `catalog.parse_envelope(data: dict) -> tuple[list[dict], str | None]` (the rows, and the first error's text or `None`).
  - `catalog.HostState` (frozen: `reachable: bool`, `since: float`, `listed_at: float | None`).
  - `catalog.Catalog(cfg: Config, clock: Clock, run=run.run_json)`: `async refresh_local()`, `async refresh_remotes()`, `async refresh_conductors()`, `async run(stop: asyncio.Event)` (10 s, 60 s and 30 s); `sessions() -> dict[str, Session]`; `session(session_id: str) -> Session | None`; `hosts() -> dict[str, HostState]`; `conductors() -> list[dict]` (`name`, `session_id`, `session_title`, `running`, `last_activity_at`); `status_of_source() -> str` (`ok`, `unreadable`, `stale`).
  - `catalog.is_positron(session: Session | None, host: str, positron_hosts: tuple[str, ...]) -> bool` (`True` when the session is unknown, its group is `Positron` or starts with `Positron/`, or its host is listed); `catalog.present(session: Session, now: float) -> bool` (a viewer active within 60 s).

- [ ] **Step 1: Write the fixtures and the failing tests**

`catalog_list.json` is a bare array of three rows in `list --json`'s shape (u2 F13): `ares-pipeline` (`id` `0a1b2c3d-1794000000`, `status` `waiting`, `substate` `interactive-menu`, `group` `my-sessions`, `tool` `claude`, `claude_session_id`, `tmux_session`, `transcript_path`, `last_activity_at` `2026-11-07T03:12:41Z`, `viewers` `[]`, plus `command` `"export ANTHROPIC_API_KEY=sk-ant-api03-SECRETSECRETSECRETSECRET && claude"`, `extra_args`, `path`, `account`, `profile`); `tron-kernels` (`id` `9b8a7c6d-1794005000`, `group` `Positron`, `status` `running`, `substate` `background-work`, `substate_detail` `bash Arm the 15-minute steward tick`, `last_activity_at` `2026-11-06T19:15:08.61824-08:00`, one viewer with `activity` `2026-11-06T19:14:47-08:00`); `conductor-nix-steward` (`id` `5e6f7a8b-1794003600`, `group` `conductor`, `conductor_name` `nix-steward`, `parent_session_id` `e78b9a6d-1784130784`, `substate` `idle-at-empty-prompt`, `last_activity_at` `2026-11-06T19:15:08-08:00`). `conductor_status.json` is u2 F13's object with one conductor, `nix-steward`, `session_id` `5e6f7a8b-1794003600`, `running` `true`.

```python
# gateway/tests/test_catalog.py
import asyncio, dataclasses, json, sys
from pathlib import Path
import pytest
from agent_inbox.clock import FakeClock
from agent_inbox.config import load_config
from agent_inbox.readers.run import run_json, RunResult
from agent_inbox.readers.catalog import parse_session, parse_time, parse_envelope, Catalog, is_positron
from tests.helpers import run

FIX = Path(__file__).parent / "fixtures"
ROWS = json.loads((FIX / "catalog_list.json").read_text())

def test_reader_keeps_named_fields_and_drops_command():
    s = parse_session(ROWS[0], "hera", None)
    assert (s.id, s.substate, s.group, s.host, s.remote) == ("0a1b2c3d-1794000000", "interactive-menu", "my-sessions", "hera", None)
    assert "sk-ant" not in json.dumps(dataclasses.asdict(s)) and not hasattr(s, "command")

@pytest.mark.parametrize("text,expected", [("2026-11-07T03:12:41Z", 1794021161.0),
    ("2026-11-06T19:15:08.61824-08:00", 1794021308.61824), ("2026-11-06T19:15:08-08:00", 1794021308.0),
    (None, None), ("yesterday", None)])
def test_three_timestamp_forms(text, expected):
    assert parse_time(text) == expected

def test_envelope():
    assert parse_envelope({"sessions": [ROWS[0]], "errors": []}) == ([ROWS[0]], None)
    assert parse_envelope({"sessions": [], "errors": [{"name": "clio", "host": "clio", "error": "ssh: timed out"}]}) == ([], "ssh: timed out")

def test_refresh_lists_hosts_and_marks_failures(tmp_path):
    (tmp_path / "gateway.toml").write_text('lan = "192.168.1.20"\nwg = "10.6.0.1"\n')
    replies = {("list",): ROWS, ("remote", "list"): [{"name": "andoria-08"}, {"name": "clio"}],
               ("remote", "sessions", "andoria-08"): {"sessions": [ROWS[1]], "errors": []},
               ("remote", "sessions", "clio"): {"sessions": [], "errors": [{"name": "clio", "host": "clio", "error": "x"}]},
               ("conductor", "status"): json.loads((FIX / "conductor_status.json").read_text())}
    async def fake(argv, **kw):
        words = tuple(a for a in argv[1:] if not a.startswith("-"))
        return RunResult(0, replies[words], 1, "0" * 64, False)
    cat = Catalog(load_config("prod", state_dir=tmp_path), FakeClock(1794090000.0), run=fake)
    async def go():
        await cat.refresh_local(); await cat.refresh_remotes(); await cat.refresh_conductors()
    run(go())
    assert cat.session("9b8a7c6d-1794005000").host == "andoria-08"
    hosts = cat.hosts()
    assert hosts["hera"].reachable and hosts["andoria-08"].reachable and not hosts["clio"].reachable
    assert hosts["clio"].since == 1794090000.0
    assert [c["name"] for c in cat.conductors()] == ["nix-steward"]

def test_positron_rule():
    assert is_positron(parse_session(ROWS[1], "hera", None), "hera", ())
    assert not is_positron(parse_session(ROWS[0], "hera", None), "hera", ())
    assert is_positron(None, "hera", ()) and is_positron(parse_session(ROWS[0], "hera", None), "andoria-t2", ("andoria-t2",))

def test_run_json_parses_times_out_and_hides_text():
    ok = run(run_json([sys.executable, "-c", "print('{\"a\": 1}')"], timeout=5))
    assert (ok.code, ok.data, ok.timed_out) == (0, {"a": 1}, False)
    slow = run(run_json([sys.executable, "-c", "import time; time.sleep(5)"], timeout=0.5))
    assert slow.timed_out and slow.code is None
    plain = run(run_json([sys.executable, "-c", "print('hello')"], timeout=5))
    assert plain.data is None and plain.stdout_len == 6
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_catalog.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.readers'`.

- [ ] **Step 3: Implement `run.py` and `catalog.py`**

`refresh_local` runs `[cfg.agent_deck, "list", "--json"]` (timeout 15 s); `refresh_remotes` runs `[cfg.agent_deck, "remote", "list", "--json"]`, then for each name `[cfg.agent_deck, "remote", "sessions", name, "--json", "--with-errors"]` (timeout 30 s), since the envelope's rows do not name their remote. A host is reachable when its call exits 0 with no error in the envelope; `since` moves only when reachability changes. When `cfg.tmux_tmpdir` is set (development, Task 39), every call gets `TMUX_TMPDIR` in its environment and `cfg.agent_deck` names the fake.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_catalog.py -v`
Expected: 10 passed.

- [ ] **Step 5: Check the fixtures' keys against the live CLI (read-only, keys only)**

Run: `agent-deck list --json | python3 -I -c 'import json,sys; print(sorted(set().union(*[r.keys() for r in json.load(sys.stdin)])))'` and `agent-deck remote sessions andoria-08 --json --with-errors | python3 -I -c 'import json,sys; d=json.load(sys.stdin); print(sorted(d), sorted(set().union(*[r.keys() for r in d["sessions"]])) if d["sessions"] else [])'`
Expected: every name in `KEEP` that the fixtures use appears; the envelope's keys are `errors` and `sessions`. Where the live CLI differs, change the fixtures' key names and `KEEP` only, and note it in the commit message.

- [ ] **Step 6: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/readers/__init__.py gateway/agent_inbox/readers/run.py gateway/agent_inbox/readers/catalog.py gateway/tests/fixtures/catalog_list.json gateway/tests/fixtures/conductor_status.json gateway/tests/test_catalog.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: the subprocess runner and agent-deck's catalog, named fields only"
```

### Task 14: The router's and the discussion store's readers

**Files:**
- Create: `gateway/agent_inbox/readers/routerstore.py`, `gateway/agent_inbox/readers/discussions.py`, `gateway/tests/test_stores.py`
- Modify: `gateway/tests/helpers.py` (add `ROUTER_DDL`, `make_router_db`, `router_row`, `DISCUSSION_DDL`, `make_discussion_db`)

**Interfaces:**
- Consumes: nothing beyond the standard library.
- Produces:
  - `routerstore.RouterRow` (frozen: `id`, `location`, `identity: dict`, `snapshot: dict`, `fingerprint`, `status`, `created: float`, `reply: str | None`, `result: str | None`, `choice: int | None`, the last from a `LEFT JOIN` on `submissions`, which is how a Discord winner's key is known); `routerstore.RouterUnavailable(Exception)` with `cause` (`locked`, `unreadable`, `missing`).
  - `routerstore.connect_ro(path: Path) -> sqlite3.Connection` (`file:<path>?mode=ro`, `uri=True`, `timeout=0.5`; never `immutable`).
  - `routerstore.read_rows(path: Path, created_after: float, ids: Iterable[str] = ()) -> list[RouterRow]` (rows created after the cutoff, and the named ids at any age; three retries after a lock, 0.2 s, 0.4 s and 0.8 s apart, then `RouterUnavailable("locked")`); `routerstore.read_row(path: Path, qid: str) -> RouterRow | None`.
  - `routerstore.winner_of(reply: str | None) -> dict | None` (C8.1: digits `{"by": "discord"}`; `policy:` `{"by": "policy"}`; `app:<device>:<path>:<uuid>` `{"by": "app", "device_id", "path", "answer_id"}`; `app:ha:<via>:<uuid>` `{"by": "ha", "via", "answer_id"}`; anything else `{"by": "unknown"}`).
  - `routerstore.table_columns(path: Path) -> dict[str, list[tuple[str, str]]]` (`PRAGMA table_info` per table, name and declared type).
  - `discussions.Discussion` (frozen: `id`, `location`, `identity: dict`, `context`, `state`, `thread: str | None`, `created: float`, `request: str | None`); `discussions.Turn` (frozen: `event`, `discussion`, `body`, `state`, `created: float`, `result: str | None`, `wait: str | None`, `wait_at: float | None`, `sent_at: float | None`, `hold: str | None`, `request: str | None`); `discussions.ACTIVE = ("new", "opening", "active")`.
  - `discussions.read_discussions(path: Path) -> tuple[list[Discussion], list[Turn]]` (R2's four columns when `PRAGMA table_info(turns)` has them, else `None`); `discussions.find_turn(path: Path, event: str) -> Turn | None`.
  - `tests/helpers`: `ROUTER_DDL` and `DISCUSSION_DDL`, the `CREATE TABLE` statements copied verbatim from `discord_qna.py:89-99` and `direct_threads.py:26-40` at 5c7dd70; `make_router_db(path, rows: list[dict]) -> Path`; `router_row(**fields) -> dict` (defaults: `choice` `None` (stored in `submissions` when set), `id` `2b3b5c56de32`, `location` `local/ares-pipeline`, `status` `pending`, `created` 1794089290.0, an identity `{"session": "0a1b2c3d-1794000000", "target": "ares-pipeline", "thread": "11111111-2222-4333-8444-555555555555", "host": None, "remote": "local", "pane": "%1:4242:$1"}`, and the snapshot `parse()` gives for `MENU`; `identity` and `snapshot` are dicts, which `make_router_db` stores as JSON, and `fingerprint` defaults to the snapshot's; `reply` and `result` default to `None` beside those eight, and it returns exactly `RouterRow`'s ten fields and no other key); `make_discussion_db(path, discussions: list[dict], turns: list[dict], r2: bool = False) -> Path`.

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_stores.py
import sqlite3
import pytest
from agent_inbox.readers.routerstore import (read_rows, read_row, winner_of, connect_ro, table_columns,
                                             RouterUnavailable, RouterRow)
from agent_inbox.readers.discussions import read_discussions, find_turn
from tests.helpers import make_router_db, router_row, make_discussion_db

def test_rows_parse_and_filter(tmp_path):
    assert RouterRow(**router_row()).reply is None
    db = make_router_db(tmp_path / "q.sqlite3", [router_row(), router_row(id="aaaaaaaaaaaa", created=1793000000.0,
                                                  status="recorded", reply="1435990000000000000")])
    rows = read_rows(db, created_after=1794000000.0)
    assert [r.id for r in rows] == ["2b3b5c56de32"] and rows[0].identity["session"] == "0a1b2c3d-1794000000"
    assert rows[0].snapshot["options"]["1"] == "Strict (Recommended)"
    assert sorted(r.id for r in read_rows(db, 1794000000.0, ids=["aaaaaaaaaaaa"])) == ["2b3b5c56de32", "aaaaaaaaaaaa"]
    assert read_row(db, "aaaaaaaaaaaa").status == "recorded"
    with pytest.raises(sqlite3.OperationalError):
        connect_ro(db).execute("DELETE FROM questions")
    assert ("reply", "TEXT") in table_columns(db)["questions"]

@pytest.mark.parametrize("reply,winner", [
    ("1435990000000000000", {"by": "discord"}),
    ("policy:claude-command-approval:2b3b5c56de32", {"by": "policy"}),
    ("app:7c1e2b9a40d3:screen:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10",
     {"by": "app", "device_id": "7c1e2b9a40d3", "path": "screen", "answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"}),
    ("app:ha:watch:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", {"by": "ha", "via": "watch", "answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"}),
    ("something else", {"by": "unknown"}), (None, None)])
def test_winner_of(reply, winner):
    assert winner_of(reply) == winner

def test_locked_store_raises_after_retries(tmp_path):
    db = make_router_db(tmp_path / "q.sqlite3", [router_row()])
    writer = sqlite3.connect(db, isolation_level=None)
    writer.execute("BEGIN EXCLUSIVE")
    with pytest.raises(RouterUnavailable) as e:
        read_rows(db, 0.0)
    assert e.value.cause == "locked"
    writer.execute("ROLLBACK")
    assert len(read_rows(db, 0.0)) == 1

def test_discussions_with_and_without_r2_columns(tmp_path):
    d = {"id": "9a8b7c6d5e4f3a2b1c0d9e8f", "location": "local/ingest-worker-3", "identity": {"session": "c3d4e5f6-1794010000"},
         "context": "Which constraints matter to you?", "state": "active", "thread": None, "created": 1794089000.0}
    t = {"event": "app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "discussion": d["id"], "body": "Append speed.",
         "state": "received", "created": 1794089100.0}
    old = make_discussion_db(tmp_path / "a.sqlite3", [d], [t])
    (disc,), (turn,) = read_discussions(old)
    assert disc.state == "active" and turn.wait is None and turn.hold is None
    new = make_discussion_db(tmp_path / "b.sqlite3", [d], [{**t, "wait": "queue-source", "wait_at": 1794089160.0}], r2=True)
    assert find_turn(new, t["event"]).wait == "queue-source" and find_turn(new, "nope") is None
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_stores.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.readers.routerstore'`.

- [ ] **Step 3: Implement the two readers and the helpers**

Both stores keep SQLite's rollback journal, so a committing writer refuses readers: a `database is locked` or `busy` error is retried as above, and every read happens in one short connection that is closed at once. `router_row`'s snapshot is computed once, by hand, from `MENU` (`{"body": ..., "question": "Which policy should be used for this evaluation?", "options": {"1": "Strict (Recommended)", "2": "Permissive", "3": "Type something.", "4": "Chat about this"}, "selected": 1, "fingerprint": <sha256 of the stable lines, as discord_qna.py:430-435 computes it>}`) and stored as JSON, which is how the router stores it.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_stores.py -v`
Expected: 9 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/readers/routerstore.py gateway/agent_inbox/readers/discussions.py gateway/tests/helpers.py gateway/tests/test_stores.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: read-only readers for the router's and the discussion store"
```

### Task 15: The scanner's state

**Files:**
- Create: `gateway/agent_inbox/readers/scanstate.py`, `gateway/tests/fixtures/state_pass.json`, `gateway/tests/test_scanstate.py`

**Interfaces:**
- Consumes: nothing beyond the standard library.
- Produces:
  - `dedupe_key(identity: str, item: dict) -> str` (`monitor_sessions.py:1714`, the same call).
  - `host_of(where: str) -> str` (`local/...`, `local_scan` and `steward` are `hera`; otherwise the first segment).
  - `Page` (frozen: `key: str`, `item_id: str` (`page:` and the key's first 32 hex), `where`, `host`, `kind` (`question`, `stall`, `steward`, `error`), `detail`, `session_id: str`, `question_id: str | None`, `discussion_id: str | None`).
  - `PassResult` (frozen: `started_at: float`, `completed_at: float`, `pages: tuple[Page, ...]`, `failed_hosts: frozenset[str]`, `failed_locations: frozenset[str]`, `question_locations: frozenset[str]`, `session_ids: dict[str, str]`).
  - `parse_pass(raw: dict, tz: str) -> PassResult` (the items exactly as `deliver_attention` builds them, `monitor_sessions.py:1691-1712`, the recovered-error exclusion included; the pass's naive local times read in `tz`).
  - `host_clean(p: PassResult, host: str) -> bool` (no error at `local_scan` for hera, none at `<host>/fallback...` or `<host>/list` for a remote); `location_clean(p: PassResult, where: str) -> bool` (its host clean and no error whose `where` extends it, such as `<where>/direct-capture`).
  - `Receipt` (frozen: `key`, `kind`, `where`, `question_id: str | None`, `discussion_id: str | None`, `sent_at: float`); `StateView` (frozen: `mtime_ns: int`, `pass_result: PassResult | None`, `receipts: dict[str, Receipt]`, `progress: dict[str, float]` (`where` to `last_change_epoch`)).
  - `StateReader(path: Path, tz: str)`: `read() -> StateView | None` (a new view when the file's `(st_mtime_ns, st_size)` moved and it parsed; `None` otherwise); `status: str` (`ok`, `unreadable`, `stale`); `last_good: StateView | None`. A parse failure leaves the stamp unrecorded, so the next poll reads again.

- [ ] **Step 1: Write the fixture and the failing tests**

`state_pass.json` holds `last_full_monitor_pass` with `timestamp` `2026-11-07T14:12:08`, `completed_at` `2026-11-07T14:20:05`; `session_ids` for `local/ares-pipeline` (`0a1b2c3d-1794000000`), `andoria-08/glm-5.2` (`98b49bcc-1792520694`) and `local/conductor-nix-steward` (`5e6f7a8b-1794003600`); `questions`: a card (`where` `local/ares-pipeline`, `question_id` `2b3b5c56de32`), a prose question on `andoria-08/glm-5.2` with neither id, and the steward's line `Q nix-4: pin nixpkgs to 24.11: A pin, B follow unstable?` at `local/conductor-nix-steward`; `stalled_sessions` `[{"where": "local/ares-pipeline", "unchanged_seconds": 1900}]`; `steward_alerts` one item `{"where": "steward", "kind": "steward", "detail": "conductor-nix-steward STATUS unchanged since 20261107T120000Z (tick 15m, 1 open)"}`; `errors` `[{"where": "clio/fallback/~/.local/bin/agent-deck", "error": "ssh: timed out"}, {"where": "local/x", "error": "session status is error"}]`; `actions` `[{"where": "local/x", "action": "Continue", "reason": "errored-session recovery"}]`. `attention_delivery` holds one receipt for the stall's key, `kind` `stall`, `sent_at` `2026-11-07T14:20:04`, with a `detail` the reader drops; `progress_watch` has `local/ares-pipeline` with `last_change_epoch` 1794088100.

```python
# gateway/tests/test_scanstate.py
import json, os
from pathlib import Path
from agent_inbox.readers.scanstate import dedupe_key, parse_pass, host_clean, location_clean, StateReader

TZ = "America/Los_Angeles"
RAW = json.loads((Path(__file__).parent / "fixtures/state_pass.json").read_text())

def test_dedupe_key_is_the_scanners():
    item = {"where": "local/ares-pipeline", "kind": "stall", "detail": "No meaningful pane progress for the policy threshold."}
    assert dedupe_key("0a1b2c3d-1794000000", item) == "43d7c292c192d038f8dc63e7bc0d86d97d9ae5b7017f7b3c03ab4b9a0a7143ae"

def test_parse_pass():
    p = parse_pass(RAW["last_full_monitor_pass"], TZ)
    assert (p.started_at, p.completed_at) == (1794089528.0, 1794090005.0)
    kinds = sorted((pg.kind, pg.where) for pg in p.pages)
    assert kinds == [("error", "clio/fallback/~/.local/bin/agent-deck"), ("question", "andoria-08/glm-5.2"),
                     ("question", "local/ares-pipeline"), ("question", "local/conductor-nix-steward"),
                     ("stall", "local/ares-pipeline"), ("steward", "steward")]
    stale = next(pg for pg in p.pages if pg.kind == "steward")
    assert stale.key == "f3a6b69950122a7b95b648ffb8ad7214fa0a1f0576b982bc834fb47e2bbd61c1" and stale.host == "hera"
    stall = next(pg for pg in p.pages if pg.kind == "stall")
    assert stall.item_id == "page:43d7c292c192d038f8dc63e7bc0d86d9"
    steward_q = next(pg for pg in p.pages if pg.where == "local/conductor-nix-steward")
    assert steward_q.key == "f6ada6777b195f3ed973acc30ef07cbe46e26af71767272cbdb89b634c7930ed"
    assert not host_clean(p, "clio") and host_clean(p, "hera") and host_clean(p, "andoria-08")
    assert location_clean(p, "local/ares-pipeline") and not location_clean(p, "clio/huquq-dryrun")
    assert "local/conductor-nix-steward" in p.question_locations

def test_reader_keeps_the_last_good_read(tmp_path):
    path = tmp_path / "state.json"
    path.write_text(json.dumps(RAW))
    r = StateReader(path, TZ)
    view = r.read()
    assert view.pass_result is not None and r.status == "ok" and r.read() is None
    (key,) = view.receipts
    assert view.receipts[key].kind == "stall" and view.progress["local/ares-pipeline"] == 1794088100.0
    whole = json.dumps(RAW)
    path.write_text(whole[: len(whole) // 2])
    assert r.read() is None and r.status == "stale" and r.last_good is view
    assert r.read() is None
    path.write_text(json.dumps(RAW)); os.utime(path, ns=(1, 2))
    assert r.read() is not None and r.status == "ok"
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_scanstate.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.readers.scanstate'`.

- [ ] **Step 3: Implement `scanstate.py`**

A question item is `{"where", "kind": "question", "detail": question}` with `question_id` and `discussion_id` added only when present, key order as `deliver_attention` writes it; `dedupe_key` hashes it with `json.dumps(..., sort_keys=True)` and Python's default separators and `ensure_ascii`, exactly the scanner's call. Of the fixture's two errors only `local/x`'s `session status is error` is dropped, as recovered, exactly as `deliver_attention` does (`monitor_sessions.py:1795-1826` today); the host error at `clio/fallback/~/.local/bin/agent-deck` is a page, so the fixture gives six. A receipt keeps only `kind`, `where`, `question_id`, `discussion_id` and `sent_at`; its `detail` is never read into memory beyond the parse.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_scanstate.py -v`
Expected: 3 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/readers/scanstate.py gateway/tests/fixtures/state_pass.json gateway/tests/test_scanstate.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: the scanner's pass result, pages and delivery receipts"
```

### Task 16: The steward files

**Files:**
- Create: `gateway/agent_inbox/readers/stewards.py`, `gateway/tests/test_stewards.py`
- Create: `gateway/tests/fixtures/conductor/nix-steward/STATUS`, `LEDGER.md`, `DECISIONS.md`, `steward-state.json`, `TOPIC.md`

**Interfaces:**
- Consumes: nothing beyond the standard library.
- Produces:
  - `StewardStatus` (frozen: `stamp: float`, `tick: int`, `open: int`, `active: int`, `waiting_john: int`, `last_post: float | None`, `doorbell: str`); `parse_status(text: str) -> StewardStatus | None` (`steward/CLAUDE.md:468`).
  - `ItemRow` (frozen: `slug`, `owner`, `state`, `cells: tuple[str, ...]`); `QuestionRow` (frozen: `q`, `frm`, `protected`, `since`, `rung`, `default_by`, `summary`, `refs`); `Ledger` (frozen: `items: tuple[ItemRow, ...]`, `questions: tuple[QuestionRow, ...]`); `parse_ledger(text: str) -> Ledger` (`:364-385`).
  - `Decision` (frozen: `n: int`, `at: float`, `q_id: str | None`, `letter: str | None`, `option: str`, `who: str`, `who_kind: str` (`john`, `default`, `worker`, `other`), `post: str`, `mail: str`); `parse_decisions(text: str) -> list[Decision]` (`:390`; both of John's labels are `john`, C8.5).
  - `StewardState` (frozen: `text_version: int | None`, `closed: bool`); `parse_state(text: str) -> StewardState`; `ready(state: StewardState) -> bool` (C8.5: an integer, or a string of digits, of 1 or more, and no `closed`).
  - `QLine` (frozen: `q_id`, `text`, `options: tuple[tuple[str, str], ...]`, `still_open: bool`); `parse_q_line(line: str) -> QLine | None` (`:278`, `:289`; letters A to D).
  - `parse_default_by(cell: str, ref: float) -> tuple[str | None, str | None, float | None]` (the default's words, the stamp as written, the deadline).
  - `parse_receipt(text: str) -> tuple[str, str, str | None, str | None] | None` (C8.5's two patterns on any line: `("applied", q_id, letter, "HH:MM")` or `("closed", q_id, None, "D-n")`).
  - `StewardFiles` (frozen: `name`, `dir: Path`, `channel: str | None`, `status: StewardStatus | None`, `status_mtime: float | None`, `ledger: Ledger | None`, `decisions: tuple[Decision, ...]`, `state: StewardState`); `StewardReader(conductor_dir: Path)` with `scan() -> dict[str, StewardFiles]` (directories named `*-steward`; each file re-read only when its mtime moves; a missing or unreadable `LEDGER.md` gives `ledger` `None`, never an empty `Ledger`; any other missing or unreadable file reads as empty; neither is an error that withdraws anything).

- [ ] **Step 1: Write the fixtures and the failing tests**

Fixtures: `STATUS` is `20261107T224000Z tick=15 open=2 active=1 waiting-john=1 last-post=20261107T220000Z doorbell=ok`. `LEDGER.md` follows the template of `steward/CLAUDE.md:366-383`, with two Items rows, `nix-pin` in state `waiting-john` whose `waiting on` cell reads `John, nix-4` and `conductor-false-pages` in `active`, and two Questions rows: `| nix-4 | nix-worker-1 | no | 22:10Z | john | hold 17:00Z | pin nixpkgs to 24.11 | nix-config_20261107T221000.000000Z_from-nix-worker-1_a1b2c3d4 |` and `| nix-5 | pi | perhaps | 22:20Z | routed | - | seed the backlog | - |`. `DECISIONS.md` has `D-1 20261106T071404Z nix-1 A wait | by: steward default | post: - | mail: pi_20261106T071351.977079Z_from-conductor-nix-steward_3054f9a1`, `D-2 20261107T230000Z nix-3 B follow unstable | by: John, in my session (pane, Discord or app, not distinguishable), 20261107T230000Z | post: - | mail: -` and `D-3 20261105T220057Z - - one KDA path | by: glm-5.3-flash, asserted (reports John in its own pane) | post: - | mail: -`. `steward-state.json` is `{"next_q": 6, "text_version": 1, "signals_last": "20261108T000433.103287Z"}`. `TOPIC.md` begins `# +nix-config`.

```python
# gateway/tests/test_stewards.py
import json, shutil
from pathlib import Path
import pytest
from agent_inbox.readers.stewards import (parse_status, parse_ledger, parse_decisions, parse_state, ready, parse_q_line,
                                          parse_default_by, parse_receipt, StewardReader)

FIX = Path(__file__).parent / "fixtures/conductor/nix-steward"
T0 = 1794090000.0

def test_status_and_ledger():
    s = parse_status((FIX / "STATUS").read_text())
    assert (s.stamp, s.tick, s.open, s.waiting_john, s.last_post, s.doorbell) == (1794091200.0, 15, 2, 1, 1794088800.0, "ok")
    led = parse_ledger((FIX / "LEDGER.md").read_text())
    assert [q.q for q in led.questions] == ["nix-4", "nix-5"] and led.questions[0].rung == "john"
    assert led.questions[0].default_by == "hold 17:00Z" and led.items[0].state == "waiting-john"
    assert parse_status("not a status line") is None

def test_decisions():
    d1, d2, d3 = parse_decisions((FIX / "DECISIONS.md").read_text())
    assert (d1.n, d1.q_id, d1.letter, d1.option, d1.who_kind) == (1, "nix-1", "A", "wait", "default")
    assert (d2.q_id, d2.letter, d2.who_kind) == ("nix-3", "B", "john")
    assert (d3.q_id, d3.letter, d3.who_kind) == (None, None, "worker")

@pytest.mark.parametrize("text,is_ready", [('{"text_version": 1}', True), ('{"text_version": "2"}', True), ("{}", False),
    ('{"text_version": 0}', False), ('{"text_version": 1, "closed": "20261107T230000Z"}', False), ("{broken", False)])
def test_text_version_gate(text, is_ready):
    assert ready(parse_state(text)) is is_ready

def test_q_lines():
    q = parse_q_line("Q nix-1: no backlog, 2 idle (pi, pi-agent-mail): A wait, B seed backlog?")
    assert (q.q_id, q.text, q.options, q.still_open) == ("nix-1", "no backlog, 2 idle (pi, pi-agent-mail)",
                                                         (("A", "wait"), ("B", "seed backlog")), False)
    q = parse_q_line("Q ingest-3 still open 4h: HF org for glm-5.3-fp8: A positron-internal, B positron-ai?")
    assert (q.text, q.still_open) == ("HF org for glm-5.3-fp8", True)
    assert parse_q_line("Should I push now?") is None

def test_default_by_cells():
    assert parse_default_by("hold 17:00Z", T0) == ("hold", "17:00Z", 1794157200.0)
    assert parse_default_by("A wait by 20261106T064000Z", T0) == ("A wait", "20261106T064000Z", 1793947200.0)
    assert parse_default_by("B wait by 2026-11-06T22:40Z", T0) == ("B wait", "2026-11-06T22:40Z", 1794004800.0)
    assert parse_default_by("17:00Z", T0) == (None, "17:00Z", 1794157200.0)
    assert parse_default_by("-", T0) == (None, None, None)

def test_receipts():
    assert parse_receipt("Relayed.\napplied nix-4 A at 22:41Z") == ("applied", "nix-4", "A", "22:41")
    assert parse_receipt("closed nix-4 D-3, nothing applied") == ("closed", "nix-4", None, "D-3")
    assert parse_receipt("applied nix-4 A") is None

def test_reader_rereads_on_mtime(tmp_path):
    shutil.copytree(FIX, tmp_path / "nix-steward")
    r = StewardReader(tmp_path)
    files = r.scan()["nix-steward"]
    assert files.channel == "nix-config" and ready(files.state) and len(files.decisions) == 3
    with open(tmp_path / "nix-steward/DECISIONS.md", "a") as f:
        f.write("D-4 20261107T231000Z nix-4 drop hold | by: John, in my session (pane or Discord, not distinguishable), 20261107T231000Z | post: - | mail: -\n")
    assert r.scan()["nix-steward"].decisions[-1].letter == "drop"
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_stewards.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.readers.stewards'`.

- [ ] **Step 3: Implement `stewards.py`**

The Q line: `^Q (?P<q>[a-z0-9][a-z0-9-]{0,40}-[1-9][0-9]{0,5})(?P<still> still open 4h)?: (?P<text>.+): (?P<opts>A .+)\?$`, the text greedy so that the last `: A ` starts the options, which split on `, ` before `B `, `C ` or `D `. `parse_default_by`: the first token matching `\d{8}T\d{6}Z`, `\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z` or `\d{2}:\d{2}Z` is the stamp as written; the words are the cell without it and without a `by` just before it, or `None` when nothing is left; a full stamp is its own deadline, and `HH:MMZ` is the first UTC instant with that time at or after `ref` (the item's `since`). A table row is split on `|` with its cells stripped; a row whose cell count differs from its header's is skipped.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_stewards.py -v`
Expected: 12 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/readers/stewards.py gateway/tests/fixtures/conductor gateway/tests/test_stewards.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: the steward files, the Q line and the text_version gate"
```

### Task 17: The launcher and the transcript reader

**Files:**
- Create: `gateway/launcher.py`, `gateway/agent_inbox/launch.py`, `gateway/agent_inbox/readers/transcripts.py`, `gateway/tests/test_launcher.py`
- Modify: `gateway/tests/helpers.py` (add `fake_runner`)

**Interfaces:**
- Consumes: `readers.run.run_json`, `readers.run.RunResult` (Task 13); `config.Config` (Task 1).
- Produces:
  - `launcher.py` (standard library only, run as `<conductor>/venv/bin/python3 -I -B launcher.py --code <copy>/director --data <data> <sub>`): sets `sys.dont_write_bytecode` before it imports the copy, so that no `__pycache__` lands beside the copy's verified files; puts `--code` first on `sys.path`; imports `monitor_sessions`, `discord_qna`, `direct_threads`; sets C8.7's constants (`monitor_sessions.STATE`, `monitor_sessions.LOG`, `discord_qna.DB`, `discord_qna.TASK_LOG`, `direct_threads.DB`) under `--data`, touching no `ROOT` or `CWD`; then runs `router` (`discord_qna.main()`), `discussion-submit` (`direct_threads.submit_main()`), `transcript` (stdin `{"identity", "request"}`; prints `direct_threads.transcript(identity, request)`, or `{"outcome": "held", "reason": <first 300 characters>}` when it raises `ValueError`) or `schema` (prints `{"router": {table: [[column, type], ...]}, "discussion": {...}}` from scratch stores made in a fresh `tempfile.TemporaryDirectory`, `tmp`, by the copy's own code: `discord_qna.connect(tmp / "discord-qna.sqlite3")`, and `direct_threads.connect()` with `direct_threads.DB = tmp / "direct-threads.sqlite3"` set just before it, so that no `CREATE TABLE` runs on a live store and nothing is created under `--data`).
  - `launch.data_dir(cfg: Config) -> Path` (`cfg.conductor_dir / "director"` in production, `cfg.state_dir / "fleet" / "director"` in development); `launch.launcher_argv(cfg: Config, copy_dir: Path, sub: str) -> list[str]` (C8.7's command line, `-B` beside `-I`, so that no bytecode is written into the copy); `async launch.call_launcher(cfg: Config, copy_dir: Path, sub: str, payload: dict | None, timeout: float, run=run_json) -> RunResult` (JSON on stdin; `TMUX_TMPDIR` and the development `PATH` added when `cfg.tmux_tmpdir` is set).
  - `transcripts.expected_identity(identity: dict, tool: str | None) -> dict` (adds `tool`, which a Claude card's router identity lacks; `"claude"` when unknown); `transcripts.Transcripts(cfg: Config, copy_dir: Callable[[], Path], run=run_json)` with `async question(identity: dict, tool: str | None) -> dict`, `async snapshot(identity: dict, tool: str | None, mode: str = "prompt") -> dict`, `async poll(identity: dict, tool: str | None, state: dict, prompt: str | None) -> dict`; each returns `thread_transcript.py`'s result, or `{"outcome": "held", "reason": "launcher_failed"}` after a failure or its 30 s timeout.
  - `tests/helpers.fake_runner(replies: dict, calls: list) -> Callable`: an async stand-in for `run_json` that records `(argv, stdin)` and answers with `RunResult(0, replies[key], ...)`, `key` being the launcher's subcommand (the last argument) or, for agent-deck, the longest key in `replies` that is a prefix of the tuple of its non-flag words (so `("session", "output")` answers any session).

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_launcher.py
import json, subprocess, sys
from pathlib import Path
from agent_inbox.config import load_config
from agent_inbox.launch import launcher_argv, data_dir
from agent_inbox.readers.transcripts import Transcripts, expected_identity
from tests.helpers import run, fake_runner

LAUNCHER = Path(__file__).parents[1] / "launcher.py"
STUBS = {
    "monitor_sessions.py": "from pathlib import Path\nCWD = Path(__file__).resolve().parent\nSTATE = CWD / 'state.json'\nLOG = CWD / 'task-log.md'\n",
    "discord_qna.py": ("import json, sqlite3, sys\nfrom pathlib import Path\nROOT = Path(__file__).resolve().parent\nDB = ROOT / 'q.sqlite3'\n"
                       "def connect(path=None):\n    db = sqlite3.connect(path or DB)\n    db.execute('CREATE TABLE IF NOT EXISTS questions (id TEXT, reply TEXT)')\n    return db\n"
                       "def main():\n    import monitor_sessions as m\n    print(json.dumps({'db': str(DB), 'log': str(TASK_LOG), 'root': str(ROOT), 'state': str(m.STATE), 'in': json.load(sys.stdin)}))\n"),
    "direct_threads.py": ("import json, sqlite3\nfrom pathlib import Path\nROOT = Path(__file__).resolve().parent\nDB = ROOT / 'd.sqlite3'\n"
                          "def connect():\n    db = sqlite3.connect(DB)\n    db.execute('CREATE TABLE IF NOT EXISTS turns (event TEXT, wait TEXT)')\n    return db\n"
                          "def transcript(identity, request):\n    if request.get('op') == 'fail':\n        raise ValueError('Conversation changed')\n    return {'outcome': 'pending', 'tool': identity['tool']}\n"),
}

def launch(tmp_path, sub, payload):
    code = tmp_path / "copy" / "director"; code.mkdir(parents=True)
    for name, text in STUBS.items():
        (code / name).write_text(text)
    data = tmp_path / "live"; data.mkdir()
    out = subprocess.run([sys.executable, "-I", str(LAUNCHER), "--code", str(code), "--data", str(data), sub],
                         input=json.dumps(payload), capture_output=True, text=True, timeout=30)
    return json.loads(out.stdout), code, data

def test_router_runs_the_copy_against_live_data(tmp_path):
    got, code, data = launch(tmp_path, "router", {"principal": "app"})
    assert got["db"] == str(data / "discord-qna.sqlite3") and got["log"] == str(data / "task-log.md")
    assert got["state"] == str(data / "state.json") and got["root"] == str(code) and got["in"] == {"principal": "app"}

def test_transcript_and_schema(tmp_path):
    got, _, _ = launch(tmp_path, "transcript", {"identity": {"tool": "claude"}, "request": {"op": "fail"}})
    assert got == {"outcome": "held", "reason": "Conversation changed"}
    got, _, data = launch(tmp_path / "b", "schema", None)
    assert got == {"router": {"questions": [["id", "TEXT"], ["reply", "TEXT"]]}, "discussion": {"turns": [["event", "TEXT"], ["wait", "TEXT"]]}}
    assert list(data.iterdir()) == []

def test_argv_and_identity(tmp_path):
    (tmp_path / "gateway.toml").write_text('lan = "192.168.1.20"\nwg = "10.6.0.1"\n')
    cfg = load_config("prod", state_dir=tmp_path)
    assert launcher_argv(cfg, tmp_path / "router/abc", "router") == [
        str(cfg.conductor_python), "-I", "-B", str(LAUNCHER), "--code", str(tmp_path / "router/abc/director"),
        "--data", str(cfg.conductor_dir / "director"), "router"]
    assert data_dir(load_config("dev", state_dir=tmp_path)) == tmp_path / "fleet" / "director"
    assert expected_identity({"session": "s"}, None)["tool"] == "claude"
    calls = []
    t = Transcripts(cfg, lambda: tmp_path, run=fake_runner({"transcript": {"outcome": "pending"}}, calls))
    assert run(t.question({"session": "s", "thread": "x"}, "claude")) == {"outcome": "pending"}
    sent = json.loads(calls[0][1])
    assert sent["request"] == {"op": "question"} and sent["identity"]["tool"] == "claude"
```

(`launch` creates a fresh tree per call: `test_transcript_and_schema` passes a second directory for the second call.)

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_launcher.py -v`
Expected: FAIL with `can't open file '.../gateway/launcher.py'` in the first test and `ModuleNotFoundError: No module named 'agent_inbox.launch'` in the third.

- [ ] **Step 3: Implement the launcher, `launch.py` and `transcripts.py`**

`launcher.py` sets `discord_qna.TASK_LOG` whether or not the copy defines it yet (R1 adds it). `schema` lists each table's columns from `PRAGMA table_info` in column order, with `sqlite_%` tables left out. `Transcripts` sends `{"identity": expected_identity(...), "request": {...}}` to the `transcript` subcommand; `snapshot` sends `{"op": "snapshot", "mode": mode}` and `poll` `{"op": "poll", "state": state, "prompt": prompt}`, the prompt left out when `None`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_launcher.py -v`
Expected: 3 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/launcher.py gateway/agent_inbox/launch.py gateway/agent_inbox/readers/transcripts.py gateway/tests/helpers.py gateway/tests/test_launcher.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: the launcher that runs the router copy, and the transcript reader"
```

### Task 18: The router copy: vendoring, drift, refresh and approval

**Files:**
- Create: `gateway/agent_inbox/routercopy.py`, `gateway/agent_inbox/api/router.py`, `gateway/tests/test_routercopy.py`
- Modify: `gateway/agent_inbox/cli.py` (add `approve-router`), `gateway/agent_inbox/context.py` (add `copy: CopyGuard | None = None`), `gateway/agent_inbox/api/app.py` (mount `api.router.routes`)

**Interfaces:**
- Consumes: `clock.ts` (Task 1); `launch.call_launcher` (Task 17); `readers.routerstore.table_columns` (Task 14); `audit.append_audit`, `audit.audit_body`, `audit.approvals` (Task 6); `store.meta_get`, `store.meta_set` (Task 5); `limits.Switches.pause_path`, `resume_path` (Task 11); `vocab.GatewayError` (Task 3).
- Produces:
  - `COPY_FILES = ("discord_qna.py", "notify_discord.py", "direct_threads.py", "thread_transcript.py", "monitor_sessions.py", "pi_goal_context.py")`; `CopyInfo` (frozen: `commit: str`, `dir: Path`, `sha256: dict[str, str]`).
  - `vendor(conductor_dir: Path, commit: str, dest_root: Path) -> CopyInfo` (each file from `git -C <conductor_dir> show <commit>:director/<file>`, never a working tree; written 0600 under `dest_root/<commit>/director/`, directories 0700; `unknown_commit` when `git cat-file -e <commit>^{commit}` fails).
  - `verify(info: CopyInfo) -> bool`; `current(db, cfg: Config) -> CopyInfo | None` (from `meta.router_copy`).
  - `schema_drift(expected: dict[str, list], live: dict[str, list]) -> list[str]` (`"<table>"` or `"<table>.<column>"` for each table or column the copy expects that the live store lacks or declares with another type; extra live columns are not drift).
  - `router_status(db, cfg: Config) -> dict` (C3.2's `GET /v1/router` body: commits `git log --format=%H%x09%ct%x09%s <approved>..HEAD -- director/<the six>`, newest first, each `at` emitted as `clock.ts(float(ct))`, a C0.3 timestamp, never `%cI` as printed; each file's two hashes and `git diff <approved> HEAD -- director/<file>`, capped at 256 KiB with `diff_truncated`).
  - `approve(db, cfg: Config, commit: str, by: str, now: float, *, listed_only: bool) -> dict` (`{"commit", "approved_at", "audit_seq"}`; `unknown_commit`, or, when `listed_only`, a commit that is neither `head` nor in `router_status`'s list; `already_approved`; audit op `router-approve` with the commit, `by` and the six hashes).
  - `CopyGuard(db, cfg: Config, switches: Switches, run=run_json)`: `check_files(now: float) -> bool` (before each write; on a mismatch pauses `router` and `discussion` with cause `router_drift`); `async check_stores(now: float) -> list[str]` (the copy's `schema` against the live stores' `table_columns`; drift pauses the path it touches, `router` or `discussion`, and resumes it once clear); `status() -> dict` (C10.1's `router_copy`).
  - `api.router.routes(ctx) -> list[web.RouteDef]`: `GET /v1/router`, `POST /v1/router/approve` (`by="device:<id>"`, `listed_only=True`).
  - `agent-inbox approve-router [COMMIT]` (default: the conductor's `HEAD`): prints the commits and changed files since the approved copy, asks `Approve <commit>? [y/N]`, then `approve(..., by="terminal", listed_only=False)`.

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_routercopy.py
import hashlib, re, stat, subprocess
import pytest
from agent_inbox.config import load_config
from agent_inbox.store import open_store
from agent_inbox.audit import approvals
from agent_inbox.routercopy import COPY_FILES, vendor, verify, schema_drift, router_status, approve
from agent_inbox.vocab import GatewayError

T0 = 1794090000.0

def git(repo, *args):
    return subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True, text=True).stdout.strip()

def conductor(tmp_path):
    repo = tmp_path / "conductor"; (repo / "director").mkdir(parents=True)
    git(repo, "init", "-q"); git(repo, "config", "user.email", "t@example.com"); git(repo, "config", "user.name", "t")
    for name in COPY_FILES:
        (repo / "director" / name).write_text(f"# {name} at A\n")
    git(repo, "add", "."); git(repo, "commit", "-q", "-m", "A")
    a = git(repo, "rev-parse", "HEAD")
    (repo / "director" / "direct_threads.py").write_text("# direct_threads.py at B\n")
    git(repo, "commit", "-q", "-am", "fix(discord): route prose")
    return repo, a, git(repo, "rev-parse", "HEAD")

def setup(tmp_path):
    repo, a, b = conductor(tmp_path)
    (tmp_path / "gateway.toml").write_text(f'lan = "192.168.1.20"\nwg = "10.6.0.1"\nconductor_dir = "{repo}"\n')
    cfg = load_config("prod", state_dir=tmp_path)
    return open_store(cfg.store_path), cfg, a, b

def test_vendor_from_git_objects(tmp_path):
    db, cfg, a, b = setup(tmp_path)
    (cfg.conductor_dir / "director" / "discord_qna.py").write_text("# uncommitted edit\n")
    info = vendor(cfg.conductor_dir, a, cfg.router_copy_dir)
    assert (info.dir / "director" / "discord_qna.py").read_text() == "# discord_qna.py at A\n"
    assert info.sha256["discord_qna.py"] == hashlib.sha256(b"# discord_qna.py at A\n").hexdigest()
    assert stat.S_IMODE((info.dir / "director" / "discord_qna.py").stat().st_mode) == 0o600
    assert verify(info)
    (info.dir / "director" / "discord_qna.py").write_text("tampered")
    assert not verify(info)
    with pytest.raises(GatewayError) as e:
        vendor(cfg.conductor_dir, "0" * 40, cfg.router_copy_dir)
    assert e.value.code == "unknown_commit"

def test_schema_drift():
    expected = {"questions": [["id", "TEXT"], ["reply", "TEXT"]], "turns": [["event", "TEXT"]]}
    assert schema_drift(expected, {"questions": [["id", "TEXT"], ["reply", "TEXT"], ["extra", "TEXT"]], "turns": [["event", "TEXT"]]}) == []
    assert schema_drift(expected, {"questions": [["id", "TEXT"]], "turns": [["event", "INTEGER"]]}) == ["questions.reply", "turns.event"]
    assert schema_drift(expected, {"questions": [["id", "TEXT"], ["reply", "TEXT"]]}) == ["turns"]

def test_status_and_approval(tmp_path):
    db, cfg, a, b = setup(tmp_path)
    assert approve(db, cfg, a, "terminal", T0, listed_only=False)["commit"] == a
    status = router_status(db, cfg)
    assert status["approved"]["commit"] == a and status["head"] == b
    assert [c["commit"] for c in status["commits"]] == [b] and status["commits"][0]["subject"] == "fix(discord): route prose"
    assert re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z", status["commits"][0]["at"])
    changed = {f["path"]: f for f in status["files"]}
    assert changed["director/direct_threads.py"]["diff"].count("+# direct_threads.py at B") == 1
    assert changed["director/discord_qna.py"]["diff"] == "" and status["drift"] == {"files": False, "stores": False}
    with pytest.raises(GatewayError) as e:
        approve(db, cfg, a, "terminal", T0 + 1, listed_only=False)
    assert e.value.code == "already_approved"
    assert approve(db, cfg, b, "device:7c1e2b9a40d3", T0 + 2, listed_only=True)["commit"] == b
    assert [r["commit"] for r in approvals(db, "router-approve")] == [a, b]
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_routercopy.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.routercopy'`.

- [ ] **Step 3: Implement the copy, its guard, the two calls and the command**

`router_status` reports `drift.files` from `verify` and `drift.stores` from the guard's last check. A copy that does not exist yet (no approval) pauses all three write paths: until John approves the first commit at a terminal (§16.0), the gateway reads and does not write. The router-changed notice (`pipe:router-changed:<n>`, `notice_action` `review-router`) and the drift notice are raised by Task 36 from `status()`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_routercopy.py -v`
Expected: 3 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/routercopy.py gateway/agent_inbox/api/router.py gateway/agent_inbox/api/app.py gateway/agent_inbox/context.py gateway/agent_inbox/cli.py gateway/tests/test_routercopy.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: the approved router copy, its drift checks and its refresh"
```

## Phase D: shaping items

### Task 19: The risk rules and the protected-share report

**Files:**
- Create: `gateway/agent_inbox/shape/__init__.py`, `gateway/agent_inbox/shape/risk.py`, `gateway/tests/test_risk.py`
- Modify: `gateway/agent_inbox/cli.py` (add `risk-report`)

**Interfaces:**
- Consumes: `readers.routerstore.read_rows` (Task 14); `config.load_config` (Task 1); `launch.data_dir` (Task 17).
- Produces:
  - `ESCAPES = ("Type something.", "Chat about this", "Continue chatting")`; `norm_label(text: str) -> str` (C8.2's normalization: every run of whitespace, newlines included, becomes one space, the ends are trimmed, one trailing `(Recommended)` is removed, and the ends are trimmed again); `is_escape(label: str) -> bool` (the normalized label equals `Type something.` or starts with `Chat about this` or `Continue chatting`). Task 20's `cards.py` imports all three from here, so the cards and the report share one escape list.
  - `VOCAB: tuple[str, ...]`, matched in this order (§4.6): the command vocabulary `git push`, `force-push`, `--force-with-lease`, `--force`, `reset --hard`, `rm -rf`, `darwin-rebuild`, `nixos-rebuild`, `home-manager switch`, `launchctl`, `gh release`; the phrases `rewrite history`, `change scope`, `another session's files`; the words `push`, `publish`, `activate`, `switch`, `delete`, `spend`, `deploy`, `merge`, `drop`, `rotate`, `pay`.
  - `find_action(text: str | None) -> str | None` (the first entry present, case-insensitive, bounded by `(?<![\w-])` and `(?![\w-])`, but by `(?<!\w)` alone before one of the words, so that a compound that ends in one, `squash-merge`, `re-deploy` or `pre-push`, names its action; its words apart by any run of white space, and its apostrophe straight or typographic; base forms only, so `pushed`, `pushes` and `pushing` never match).
  - `LEVELS = ("routine", "risky", "protected")`; `assess(*, ask: str | None, options: list[dict], command: str | None, context: str | None, floor: str = "routine", floor_rule: str | None = None) -> dict` (C1.2's Risk: a vocabulary entry in the ask, an option's label or description, or the command makes the item `protected` with rule `vocab:<entry>`, unless the floor is already `protected`, whose rule then stands; otherwise the floor and its rule; `context_word` is the entry found only in the context).
  - `risk_report(router_db: Path, limit: int | None = None) -> dict` (`{"cards", "protected", "risky", "share_protected", "by_rule", "skipped"}`, the share an integer percent written as `"33%"`; a row is a card when its snapshot's `question` and `body` are text and its `options` an object of text labels (C8.1), and any other row is left out and counted in `skipped`, the last key); `agent-inbox risk-report [--limit N] [--json]`, which reads `launch.data_dir(cfg) / "discord-qna.sqlite3"` read-only and refuses a negative `N` (exit 2, usage).

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_risk.py
import pytest
from agent_inbox.shape.risk import find_action, assess, risk_report
from tests.helpers import make_router_db, router_row

def opts(*labels):
    return [{"key": str(i + 1), "label": l, "description": None} for i, l in enumerate(labels)]

@pytest.mark.parametrize("ask,options,command,context,expected", [
    ("Push the ingest fix to origin/main now?", opts("Push now", "Hold"), None, None, ("protected", "vocab:push", None)),
    ("I pushed the fix; shall I run the tests?", opts("Run", "Skip"), None, None, ("routine", None, None)),
    ("Run the tests now?", opts("Run", "Skip"), None, "We should push later.", ("routine", None, "push")),
    ("Do you want to proceed?", opts("Yes", "No"), "git push --force origin main", None, ("protected", "vocab:git push", None)),
    ("Which cache?", opts("Delete the cache", "Keep it"), None, None, ("protected", "vocab:delete", None)),
    ("Deleted files stay in the trash. Continue?", opts("Yes", "No"), None, None, ("routine", None, None)),
    ("Proceed?", opts("Yes", "No"), "home-manager switch --flake .", None, ("protected", "vocab:home-manager switch", None)),
    ("Shall I drop the stale branch?", opts("Yes", "No"), None, None, ("protected", "vocab:drop", None)),
])
def test_vocabulary(ask, options, command, context, expected):
    r = assess(ask=ask, options=options, command=command, context=context)
    assert (r["level"], r["rule"], r["context_word"]) == expected

def test_floors_raise_and_never_lower():
    assert assess(ask="Do you want to proceed?", options=opts("Yes", "No"), command="ls -la", context=None,
                  floor="risky", floor_rule="permission-dialog") == {"level": "risky", "rule": "permission-dialog", "context_word": None}
    assert assess(ask="Proceed?", options=opts("Yes", "No"), command="rm -rf build", context=None,
                  floor="risky", floor_rule="permission-dialog")["rule"] == "vocab:rm -rf"
    assert assess(ask="Push it?", options=opts("Yes", "No"), command=None, context=None,
                  floor="protected", floor_rule="steward-protected")["rule"] == "steward-protected"
    assert find_action("pushing and pushes") is None

def test_report_share(tmp_path):
    rows = [router_row(id=f"{i:012x}") for i in range(2)] + [router_row(id="ffffffffffff", snapshot={
        "body": "", "question": "Merge now?", "options": {"1": "Merge", "2": "Wait"}, "selected": 1, "fingerprint": "f" * 64})]
    report = risk_report(make_router_db(tmp_path / "q.sqlite3", rows))
    assert (report["cards"], report["protected"], report["share_protected"]) == (3, 1, "33%")
    assert report["by_rule"] == {"vocab:merge": 1}
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_risk.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.shape'`.

- [ ] **Step 3: Implement `risk.py` and the command**

`risk_report` reads every row (or the `limit` most recent) read-only, takes each card's question and its options, dropping every option where `is_escape` holds, as the ask and options, the body as the context, and counts `assess`'s levels and rules; a row that is no card is counted in `skipped`, so that one malformed row makes no traceback; `--json` prints the dict, otherwise one line per rule and the share.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_risk.py -v`
Expected: 10 passed.

- [ ] **Step 5: Measure the live share (read-only)**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && s=$(mktemp -d) && printf 'lan = "127.0.0.1"\nwg = "127.0.0.2"\n' > "$s/gateway.toml" && bin/agent-inbox --state-dir "$s" risk-report --json && bin/agent-inbox --state-dir "$s" risk-report --limit 400 --json`
The scratch state directory's `gateway.toml` leaves `conductor_dir` at its default, so `risk-report` reads the live `launch.data_dir(cfg) / "discord-qna.sqlite3"` read-only. Never create `~/.local/share/agent-inbox/gateway.toml`: it is John's setup (Task 38's README), and its addresses go into the TLS leaf.
Expected: a protected share near §4.6's figures (39% of the 544 cards and 35% of the latest 400 on 2026-11-08). Put both lines in the commit message; a share far from them is a finding to report, not to tune away.

- [ ] **Step 6: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/shape/__init__.py gateway/agent_inbox/shape/risk.py gateway/agent_inbox/cli.py gateway/tests/test_risk.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: the present-tense risk rules and the protected-share report"
```

### Task 20: Shaping router cards

**Files:**
- Create: `gateway/agent_inbox/shape/cards.py`, `gateway/tests/fixtures/transcript_menu.json`, `gateway/tests/test_cards.py`
- Modify: `gateway/tests/helpers.py` (add `MENU`)

**Interfaces:**
- Consumes: `model.blank_item`, `model.option` (Task 2); `readers.routerstore.RouterRow` (Task 14); `readers.catalog.Session`, `is_positron` (Task 13); `shape.risk.assess`, `ESCAPES`, `norm_label`, `is_escape` (Task 19); `sanitize.sanitize` (Task 4); `clock.ts` (Task 1).
- Produces:
  - `ESCAPES`, `norm_label` and `is_escape`, imported from `shape.risk` (Task 19), never copied: an option where `is_escape` holds is an escape, never an option; `CUSTOM_CHOICE`, the router's pattern from `discord_qna.py:21-22`, copied.
  - `labels_match(shown: str, snapshot_label: str) -> bool` (C8.2's rule over `norm_label`, exactly as R1 applies it).
  - `classify(snapshot: dict) -> tuple[str, str]` (`(source, kind)`: `command_permission` is `permission`/`yesno`; `reply_mode` `text` is `prose-yesno`/`yesno`; options `{"1": "Submit answers", "2": "Cancel"}`, or Pi's `{"1": "Submit these answers"}`, are `review`/`yesno`; a Pi `confirmation` whose first option starts `Confirm` is `goal-draft`/`yesno`; anything else is `menu`, a `yesno` when exactly two real options remain, the first starting `Yes`, `Confirm`, `Submit`, `Approve`, `Proceed` or `Allow` and the second `No`, `Cancel`, `Deny` or `Reject`, else a `poll`).
  - `JoinResult` (frozen: `ok: bool`, `question_index: int | None`, `steps: int | None`, `tool_use_id: str | None`, `labels: tuple[str, ...]`, `descriptions: tuple[str | None, ...]`, `recommended: int | None`); `join_claude(snapshot: dict, transcript: dict, review: bool = False) -> JoinResult` (§4.9: exactly one pending question whose normalized text equals the snapshot's `question`, its labels matching the snapshot's real labels in order; for a review step, exactly one pending call with two or more questions, `question_index` = their number).
  - `shape_card(row: RouterRow, *, join: JoinResult | None, session: Session | None, positron_hosts: tuple[str, ...], first_id: str | None = None, first_created: float | None = None, capture: str | None = None) -> dict` (the item before the store fills `seq`, `rev`, `display_digest` and `tag`; `capture` the session's pane, from which a Claude menu's or review's context is taken, Step 3).

- [ ] **Step 1: Write the fixture and the failing tests**

`transcript_menu.json` is the `question` result for `MENU`'s session: `{"outcome": "pending", "complete": false, "content": "", "body": "", "pending_questions": [{"tool_use_id": "toolu_01HxQ3sV9cK2mN8bR4tY7wZp", "message_id": "11111111-2222-4333-8444-555555555555:msg_01", "questions": [{"question": "Which policy should be used for this evaluation?", "header": "Policy", "multiSelect": false, "options": [{"label": "Strict (Recommended)", "description": "Reject skipped lanes."}, {"label": "Permissive", "description": "Report skipped lanes."}]}]}]}`. `MENU` is `director/test_discord_qna.py:21-33`, verbatim.

```python
# gateway/tests/test_cards.py
import copy, json
from pathlib import Path
import pytest
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.readers.catalog import parse_session
from agent_inbox.shape.cards import classify, labels_match, join_claude, shape_card
from tests.helpers import router_row

FIX = Path(__file__).parent / "fixtures"
TRANSCRIPT = json.loads((FIX / "transcript_menu.json").read_text())
SESSION = parse_session(json.loads((FIX / "catalog_list.json").read_text())[0], "hera", None)

def row(**kw):
    return RouterRow(**router_row(**kw))

def test_claude_menu_from_the_transcript():
    item = shape_card(row(), join=join_claude(row().snapshot, TRANSCRIPT), session=SESSION, positron_hosts=())
    assert (item["id"], item["kind"], item["source"], item["state"], item["stream"]) == ("qna:2b3b5c56de32", "poll", "menu", "open", None)
    assert item["ask"] == "Which policy should be used for this evaluation?"
    assert [(o["key"], o["label"], o["description"], o["recommended"], o["enabled"]) for o in item["options"]] == [
        ("1", "Strict", "Reject skipped lanes.", True, True), ("2", "Permissive", "Report skipped lanes.", False, True)]
    assert item["native"]["tool_use_id"] == "toolu_01HxQ3sV9cK2mN8bR4tY7wZp" and item["native"]["question_index"] == 0
    assert item["blocking"] == {"value": True, "how": "modal", "blocks": None}
    assert item["escapes"]["reply"] == {"enabled": False, "via": None, "reason": "Needs the pane for now"}
    assert item["since"] == "2026-11-07T22:08:10.000Z" and item["marks"]["needs_pane"] is None
    assert item["asker"]["title"] == "ares-pipeline" and item["positron"] is False and item["context_format"] == "pane"

def test_labels_differ_fails_closed():
    other = copy.deepcopy(TRANSCRIPT)
    other["pending_questions"][0]["questions"][0]["options"][1]["label"] = "Lenient"
    join = join_claude(row().snapshot, other)
    item = shape_card(row(), join=join, session=SESSION, positron_hosts=())
    assert not join.ok and item["marks"]["needs_pane"] == "Labels differ: answer in the pane"
    assert all(not o["enabled"] for o in item["options"])
    twice = copy.deepcopy(TRANSCRIPT)
    twice["pending_questions"].append(copy.deepcopy(twice["pending_questions"][0]))
    assert not join_claude(row().snapshot, twice).ok

@pytest.mark.parametrize("shown,pane,ok", [("File (2) only", "File (2) only (Recommended)", True),
    ("Both files — one migration", "Both files", True), ("Both", "Both files", False), ("Keep  it", "Keep it", True)])
def test_label_rule(shown, pane, ok):
    assert labels_match(shown, pane) is ok

@pytest.mark.parametrize("snapshot,expected", [
    ({"command_permission": True, "confirmation": True, "options": {"1": "Yes", "2": "No"}}, ("permission", "yesno")),
    ({"reply_mode": "text", "tool": "pi", "options": {"1": "Yes", "2": "No"}}, ("prose-yesno", "yesno")),
    ({"confirmation": True, "options": {"1": "Submit answers", "2": "Cancel"}}, ("review", "yesno")),
    ({"tool": "pi", "confirmation": True, "options": {"1": "Confirm — create this goal now ★",
      "2": "Continue chatting — keep refining", "3": "Cancel — discard this draft"}}, ("goal-draft", "yesno")),
    ({"tool": "codex", "options": {"1": "a", "2": "b", "3": "c"}}, ("menu", "poll"))])
def test_classify(snapshot, expected):
    assert classify(snapshot) == expected

def test_permission_and_prose_yesno_risk():
    perm = row(snapshot={"body": " Bash command\n\n   rm -rf build\n\n Do you want to proceed?\n\n1. Yes\n2. No",
                         "question": "Do you want to proceed?", "options": {"1": "Yes", "2": "No"}, "selected": 1,
                         "confirmation": True, "command_permission": True, "fingerprint": "a" * 64})
    item = shape_card(perm, join=None, session=SESSION, positron_hosts=())
    assert (item["kind"], item["risk"]["level"], item["risk"]["rule"]) == ("yesno", "protected", "vocab:rm -rf")
    assert "rm -rf build" in item["command"]["text"] and item["command"]["clipped"] is False
    assert (item["marks"]["needs_pane"], item["native"]["question_index"]) == ("Answer in the pane", 0)
    prose = row(snapshot={"body": "Should I run the tests?\n\n1. Yes\n2. No", "question": "Should I run the tests?",
                          "options": {"1": "Yes", "2": "No"}, "selected": 1, "tool": "claude", "reply_mode": "text",
                          "fingerprint": "b" * 64})
    item = shape_card(prose, join=None, session=SESSION, positron_hosts=())
    assert (item["risk"]["level"], item["risk"]["rule"], item["blocking"]["value"]) == ("risky", "prose-yesno", False)
    assert item["native"]["question_index"] == 0

def test_custom_choice_option_needs_the_pane():
    pi = row(snapshot={"body": "", "question": "Which branch?", "options": {"1": "Main", "2": "Use the other branch"},
                       "selected": 1, "tool": "pi", "fingerprint": "c" * 64})
    item = shape_card(pi, join=None, session=SESSION, positron_hosts=())
    assert item["options"][1]["enabled"] is False and item["options"][1]["disabled_reason"] == "This option needs the pane."
    assert item["native"]["question_index"] == 0

def test_text_is_sanitized_before_shaping():
    codex = row(snapshot={"body": "Token ghp_" + "A1b2C3d4" * 5, "question": "Ship\u200b it?", "options": {"1": "Yes", "2": "No"},
                          "selected": 1, "tool": "codex", "fingerprint": "e" * 64})
    item = shape_card(codex, join=None, session=SESSION, positron_hosts=())
    assert (item["ask"], item["context"]) == ("Ship it?", "Token ghp_⟨masked 44⟩C3d4")

def test_form_steps_and_review():
    two = copy.deepcopy(TRANSCRIPT)
    q2 = {"question": "Which records?", "header": "Records", "multiSelect": False,
          "options": [{"label": "All", "description": ""}, {"label": "New", "description": ""}]}
    two["pending_questions"][0]["questions"].append(q2)
    first = shape_card(row(), join=join_claude(row().snapshot, two), session=SESSION, positron_hosts=())
    assert first["form"] == {"step": 1, "steps": 3, "review": False}
    review = row(id="3c4d5e6f7a8b", snapshot={"body": "", "question": "Ready to submit your answers?",
                 "options": {"1": "Submit answers", "2": "Cancel"}, "selected": 1, "confirmation": True, "fingerprint": "d" * 64})
    item = shape_card(review, join=join_claude(review.snapshot, two, review=True), session=SESSION, positron_hosts=(),
                      first_id="2b3b5c56de32", first_created=1794089290.0)
    assert item["id"] == "qna:2b3b5c56de32" and item["native"]["router_id"] == "3c4d5e6f7a8b"
    assert item["form"] == {"step": 3, "steps": 3, "review": True} and item["native"]["question_index"] == 2
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_cards.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.shape.cards'`.

- [ ] **Step 3: Implement `cards.py`**

Labels: a joined Claude card shows the transcript's labels with one trailing `(Recommended)` removed (that option is `recommended`) and the transcript's descriptions; every other card shows the snapshot's labels, escapes removed. An option the router cannot type (`CUSTOM_CHOICE`) is disabled with C11.1's `choice_needs_pane` line. A failed join disables every option with `Labels differ: answer in the pane` and sets `marks.needs_pane` to that line. A Pi or Codex card rests on the router's own parse and needs no join (§4.9). `native.question_index` is the successful join's index, else `0`, never `null` (C1.2, vector D3). Every `permission` card has `marks.needs_pane` `Answer in the pane`, as Task 23 does for permission pages, so the answer call's `needs_pane` check refuses it (422) until R8 (§4.3 rows 7 and 8, §16.1). Every text input, the snapshot's question, labels and body and the transcript's labels and descriptions, passes through `sanitize.sanitize` first, before shaping and `assess` (§12.2 item 2, C0.4). `since` is the row's `created` (the first tab's for a form); `context` is pane text, `context_format` `pane`: for a Claude menu or review step, the agent's latest message above the menu's block in `capture`, its session's pane as the engine captured it for the row's fingerprint, at most the `CONTEXT_LINES` (40) lines above the block, its tabs, rule and blank lines left out, nothing of an earlier turn before John's newest prompt (`pane_context`), else the snapshot's `body`, which is the block alone; `fingerprint` is the row's; `native.location` the row's `location`; `native.router_status` its `status`. The command of a permission dialog is the body above its `Do you want to proceed?` line, verbatim. Floors: `permission` is `risky` (`permission-dialog`), `prose-yesno` `risky` (`prose-yesno`); every router card but a prose yes/no is blocking (`modal`). Every escape of a native menu is present and disabled with `Needs the pane for now` (C1.2). `asker` comes from the catalog's session, else from the row's location and identity, except `asker.host`, which always comes from the location (`hera` for `local/`, else the remote's name; C1.2); `positron` comes from `is_positron`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_cards.py -v`
Expected: 15 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/shape/cards.py gateway/tests/fixtures/transcript_menu.json gateway/tests/helpers.py gateway/tests/test_cards.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: router cards to items, with the transcript join and forms"
```

### Task 21: Shaping steward questions

**Files:**
- Create: `gateway/agent_inbox/shape/steward.py`, `gateway/tests/test_steward_shape.py`

**Interfaces:**
- Consumes: `readers.stewards.*` (Task 16); `readers.scanstate.Page` (Task 15); `readers.catalog.Session`, `is_positron` (Task 13); `shape.risk.assess` (Task 19); `sanitize.sanitize` (Task 4); `model.blank_item`, `model.option`, `model.display_digest` (Task 2).
- Produces:
  - `GATE_LINE = "Answer in the pane or on Discord: the steward has not read the app's label yet"`.
  - `steward_detail(last_response: str | None, q_id: str) -> str | None` (the steward's last response above its last line that parses as this q-id's Q line; `None` when no such line).
  - `recommendation(detail: str | None) -> str | None` (the letter after `recommend`, `recommended` or `recommendation`, an optional colon and spaces, as `(?i:recommend\w*):?\s+([A-D])\b`, so the word ignores case and only a capital letter counts, returned as matched; else `None`).
  - `shape_steward_question(steward: StewardFiles, *, q_id: str, row: QuestionRow | None, qline: QLine | None, page: Page | None, detail: str | None, session: Session | None, positron_hosts: tuple[str, ...], first_seen: float) -> dict` (§4.3 row 11, §12.4 B, C1.7's steward example).

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_steward_shape.py
import dataclasses, json, shutil
from pathlib import Path
from agent_inbox.readers.stewards import StewardReader, parse_q_line, parse_state
from agent_inbox.readers.catalog import parse_session
from agent_inbox.model import display_digest
from agent_inbox.shape.steward import shape_steward_question, steward_detail, recommendation, GATE_LINE

FIX = Path(__file__).parent / "fixtures"
T0 = 1794090000.0
LINE = "Q nix-4: pin nixpkgs to 24.11: A pin, B follow unstable?"

def files(tmp_path, state_text=None):
    shutil.copytree(FIX / "conductor/nix-steward", tmp_path / "nix-steward")
    if state_text is not None:
        (tmp_path / "nix-steward/steward-state.json").write_text(state_text)
    return StewardReader(tmp_path).scan()["nix-steward"]

def session():
    return parse_session(json.loads((FIX / "catalog_list.json").read_text())[2], "hera", None)

def build(f, **kw):
    row = next(q for q in f.ledger.questions if q.q == "nix-4")
    args = dict(q_id="nix-4", row=row, qline=parse_q_line(LINE), page=None, detail=None, session=session(),
                positron_hosts=(), first_seen=T0)
    return shape_steward_question(f, **{**args, **kw})

def test_before_s2_s3_the_options_are_gated_and_d2_holds(tmp_path):
    item = build(files(tmp_path, "{}"))
    assert item["id"] == "stq:nix-steward:nix-4" and display_digest(item) == "988654db8b6f322e746397d2c9e1001a01aa50e4f8c1f898de6e6171b0e3dd53"
    assert [(o["key"], o["label"], o["enabled"], o["disabled_reason"]) for o in item["options"]] == [
        ("A", "pin", False, GATE_LINE), ("B", "follow unstable", False, GATE_LINE)]
    assert item["escapes"]["more"] == {"enabled": True, "via": "conductor", "reason": None}
    assert item["escapes"]["drop"] == {"enabled": False, "via": "conductor", "reason": GATE_LINE}
    assert (item["deadline"], item["default"]) == ("2026-11-08T17:00:00.000Z", {"text": "hold", "by_text": "17:00Z"})
    assert item["blocking"] == {"value": True, "how": "steward-items", "blocks": 1}
    assert (item["asker"]["title"], item["asker"]["steward"], item["asker"]["topic"]) == ("nix-steward", "nix-steward", "nix-config")

def test_ready_steward_enables_answers(tmp_path):
    item = build(files(tmp_path))
    assert all(o["enabled"] for o in item["options"]) and item["escapes"]["reply"]["via"] == "steward-condition"
    assert item["escapes"]["reply"]["enabled"] and item["risk"]["level"] == "routine"

def test_protection_unparsed_fails_closed_and_row_alone(tmp_path):
    f = files(tmp_path)
    row = dataclasses.replace(next(q for q in f.ledger.questions if q.q == "nix-4"), protected="perhaps")
    assert build(f, row=row)["risk"] == {"level": "protected", "rule": "steward-protection-unparsed", "context_word": None}
    lone = build(f, qline=None)
    assert lone["options"] == [] and lone["ask"] == "pin nixpkgs to 24.11" and lone["escapes"]["more"]["enabled"]

def test_detail_recommendation_and_still_open(tmp_path):
    response = "A pins nixpkgs to 24.11; B follows unstable. My recommendation: A.\n\n" + LINE
    detail = steward_detail(response, "nix-4")
    assert detail == "A pins nixpkgs to 24.11; B follows unstable. My recommendation: A." and recommendation(detail) == "A"
    item = build(files(tmp_path), detail=detail, qline=parse_q_line("Q nix-4 still open 4h: pin nixpkgs to 24.11: A pin, B follow unstable?"))
    assert item["options"][0]["recommended"] and item["marks"]["still_open"] and item["context"] == detail
    assert recommendation("I recommend a pin") is None

def test_uncatalogued_steward_is_positron(tmp_path):
    assert build(files(tmp_path), session=None)["positron"] is True

def test_default_without_words_is_null(tmp_path):
    f = files(tmp_path)
    row = dataclasses.replace(next(q for q in f.ledger.questions if q.q == "nix-4"), default_by="17:00Z")
    item = build(f, row=row)
    assert (item["deadline"], item["default"]) == ("2026-11-08T17:00:00.000Z", None)

def test_steward_text_is_sanitized(tmp_path):
    item = build(files(tmp_path), detail="Use ghp_" + "A1b2C3d4" * 5 + "\u200b to pin.")
    assert item["context"] == "Use ghp_⟨masked 44⟩C3d4 to pin."
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_steward_shape.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.shape.steward'`.

- [ ] **Step 3: Implement `shape/steward.py`**

The ask is the line's text, else the row's summary; options are the line's letters and words, `[]` without a line. Readiness is `ready(steward.state)`: options, `reply` and `drop` enabled or gated with `GATE_LINE`; `chat` and `more` always enabled (`more` answers nothing, §6.4). Blocking: Items rows in `blocked` or `waiting-john` with the q-id as a whole token in any cell; `blocks` their number. Risk floor from the row's `protected` cell: `yes` is `protected` (`steward-protected`), `no` routine, anything else `protected` (`steward-protection-unparsed`), no row routine; then `assess` over the ask, the options and the detail as context. `deadline` from `parse_default_by(row.default_by, first_seen)`, and `default` `{"text": words, "by_text": stamp}`, or `null`, keeping `deadline`, when it finds no words (C1.1, C1.2: `Default.text` is never `null`). `positron` is `is_positron(session, item["asker"]["host"], positron_hosts)`, so a steward whose session the catalog lacks is Positron's (§13.13, C1.1). Every text input, the Q line, the row's cells and summary, and the detail, passes through `sanitize.sanitize` first, before shaping and `assess` (§12.2 item 2, C0.4). The asker is the steward's own session from the catalog, shown under the steward's name, with `conductor`, `steward` and `topic` set; `since` is `first_seen`; `context` is the detail (`markdown`), else the row's summary (`plain`); `native.dedupe_key` and `native.location` come from the page when there is one, else `location` is `local/conductor-<steward>`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_steward_shape.py -v`
Expected: 7 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/shape/steward.py gateway/tests/test_steward_shape.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: steward questions to items, gated on text_version"
```

### Task 22: Shaping chats and their messages

**Ruling (C8.3 `notice`, C8.4 `sent_at`):** `delivery_of` treats a turn in state `notice` (the session has answered; its Discord notice is still to post; app turns never enter it) exactly as `done`; when `sent_at` is NULL for a turn in `waiting`, `ready`, `done` or `notice` (a row `reconcile()` moved without a send, or one sent before R2), the delivery line's time is the turn's `created`. A test covers each.

**Files:**
- Create: `gateway/agent_inbox/shape/chats.py`, `gateway/tests/test_chat_shape.py`

**Interfaces:**
- Consumes: `readers.discussions.Discussion`, `Turn` (Task 14); `readers.catalog.Session` (Task 13); `readers.stewards.StewardFiles` (Task 16); `model.blank_item`, `model.blank_message` (Task 2); `vocab.DELIVERY`, `vocab.line` (Task 3); `shape.risk.assess` (Task 19); `sanitize.sanitize` (Task 4).
- Produces:
  - `prose_ask(text: str | None) -> str | None` (§6.3: the last sentence ending in `?`, sentences split after `.`, `!` or `?` followed by whitespace).
  - `quick_replies(ask: str | None) -> list[str]` (§7.2: `["Yes", "No"]` when the ask starts, case-insensitively, with `Shall I`, `Should I`, `Do you want`, `Would you like`, `Can I`, `May I`, `Is it okay` or `Proceed`; else `[]`).
  - `age_text(seconds: float) -> str` (`"12 min"` below an hour, `"2 h 5 min"` above).
  - `delivery_of(turn: Turn, now: float, tz: str, *, remote_unproven: bool = False) -> dict` (C2.2's Delivery from R2's row, with C11.4's lines).
  - `shape_discussion_chat(session_id: str, discussions: list[Discussion], turns: list[Turn], *, session: Session | None, positron_hosts: tuple[str, ...], tz: str, now: float, remote_unproven: bool = False) -> tuple[dict, list[tuple[str, dict]]]` (the `chat:` item, and `(source_key, message)` pairs: `disc:<id>` for each discussion's opening question, `turn:<event>` for a turn's text, `reply:<event>` for its matched reply; `remote_unproven` is passed to `delivery_of` for a remote session: the catalog's `remote` set, or, uncatalogued, a location not `local/`).
  - `shape_conductor_chat(name: str, session: Session, *, steward: StewardFiles | None) -> dict` (`chat:<session>`, source `conductor`, `chat.route` `conductor`).

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_chat_shape.py
import dataclasses, json
from pathlib import Path
import pytest
from agent_inbox.clock import ts
from agent_inbox.readers.catalog import parse_session
from agent_inbox.readers.discussions import Discussion, Turn
from agent_inbox.shape.chats import prose_ask, quick_replies, delivery_of, shape_discussion_chat, age_text

FIX = Path(__file__).parent / "fixtures"
TZ = "America/Los_Angeles"
NOW = 1794090005.0
D = Discussion(id="9a8b7c6d5e4f3a2b1c0d9e8f", location="local/ingest-worker-3", identity={"session": "c3d4e5f6-1794010000"},
               context="I found two layouts. Which constraints matter to you for the archive format?", state="active",
               thread=None, created=NOW - 3600, request="r1")

def turn(event, state, **kw):
    base = dict(event=event, discussion=D.id, body="Append speed most.", state=state, created=NOW - 600, result=None,
                wait=None, wait_at=None, sent_at=None, hold=None, request=None)
    return Turn(**{**base, **kw})

def test_ask_and_quick_replies():
    assert prose_ask("I found two ways. Which constraints matter to you: size or speed?") == "Which constraints matter to you: size or speed?"
    assert prose_ask("All done.") is None
    assert quick_replies("Shall I also migrate the 2025 archive now?") == ["Yes", "No"] and quick_replies("Which one?") == []
    assert (age_text(600), age_text(7500)) == ("10 min", "2 h 5 min")

@pytest.mark.parametrize("t,state,line", [
    (turn("e", "received", created=NOW - 30), "saved", "Saved"),
    (turn("e", "received", wait="queue-source", wait_at=NOW - 5), "waiting", "Saved; the session is working · 10 min"),
    (turn("e", "received", wait="queue-prior", wait_at=NOW - 5), "waiting", "Waiting for your previous message"),
    (turn("e", "received", created=NOW - 130), "not_picked_up", "Not yet picked up: check the bridge"),
    (turn("e", "submitting"), "sending", "Sending"),
    (turn("e", "waiting", sent_at=1794090005.0), "sent", "Sent 14:20:05"),
    (turn("e", "held", hold="not-sent"), "held_unsent", "Held: the session changed; nothing sent"),
    (turn("e", "held", hold="uncertain"), "held_uncertain", "Held: input may have landed; check the session"),
    (turn("e", "held", hold="no-reply"), "held_no_reply", "Held: no reply yet; check the session"),
    (turn("e", "done", result="Done."), "replied", None)])
def test_delivery_table(t, state, line):
    d = delivery_of(t, NOW, TZ)
    assert (d["state"], d["line"]) == (state, line)
    assert d["resend"] is (state == "held_unsent")

def test_discussion_chat():
    discord = turn("1435990000000000000", "done", created=NOW - 3000, sent_at=NOW - 2990,
                   result="Done: day segments. Shall I also migrate the 2025 archive now?")
    app = turn("app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "received", created=NOW - 30)
    item, messages = shape_discussion_chat("c3d4e5f6-1794010000", [D], [discord, app], session=None,
                                           positron_hosts=(), tz=TZ, now=NOW)
    assert (item["id"], item["source"], item["chat"]["route"], item["chat"]["binding"]) == (
        "chat:c3d4e5f6-1794010000", "discussion", "discussion", D.id)
    assert item["chat"]["turn"] == "agent" and item["chat"]["quick_replies"] == ["Yes", "No"]
    assert item["native"]["discussion_ids"] == [D.id] and item["fingerprint"] == D.id and item["positron"] is True
    assert [(k, m["from"], m["via"]) for k, m in messages] == [
        ("disc:" + D.id, "agent", None), ("turn:1435990000000000000", "john", "discord"),
        ("reply:1435990000000000000", "agent", None), ("turn:" + app.event, "john", "app")]
    assert messages[0][1]["ask"] == "Which constraints matter to you for the archive format?"
    assert messages[3][1]["delivery"]["state"] == "saved" and messages[3][1]["message_id"] == "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
    assert (messages[0][1]["at"], messages[2][1]["at"]) == (ts(D.created), ts(NOW - 2990))
    assert item["since"] == item["chat"]["last_agent_at"] == ts(NOW - 2990) and item["chat"]["live_line"] is None
    running = dataclasses.replace(parse_session(json.loads((FIX / "catalog_list.json").read_text())[1], "hera", None),
                                  id="c3d4e5f6-1794010000")
    live, _ = shape_discussion_chat("c3d4e5f6-1794010000", [D], [discord, app], session=running,
                                    positron_hosts=(), tz=TZ, now=NOW)
    assert live["chat"]["live_line"] == "bash Arm the 15-minute steward tick"

def test_remote_sent_line_until_proven():
    sent = turn("app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "waiting", sent_at=1794090005.0)
    _, messages = shape_discussion_chat("c3d4e5f6-1794010000", [dataclasses.replace(D, location="andoria-08/glm-5.2")], [sent],
                                        session=None, positron_hosts=(), tz=TZ, now=NOW, remote_unproven=True)
    assert messages[-1][1]["delivery"]["line"] == "Sent 14:20:05 · outcome may be unconfirmed"

def test_chat_text_is_sanitized():
    t = turn("1435990000000000000", "done", sent_at=NOW - 10, result="Set ghp_" + "A1b2C3d4" * 5 + "\u200b now.")
    _, messages = shape_discussion_chat("c3d4e5f6-1794010000", [D], [t], session=None, positron_hosts=(), tz=TZ, now=NOW)
    assert messages[2][1]["text"] == "Set ghp_⟨masked 44⟩C3d4 now."
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_chat_shape.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.shape.chats'`.

- [ ] **Step 3: Implement `shape/chats.py`**

`delivery_of` follows C2.2's table, a `received` turn tested in this order: `not_picked_up` when older than 120 s with `wait_at` absent or 120 s stale; `waiting` when `wait` is set and the turn is 60 s old or more (its age counted from `created`); otherwise `saved`. The other states map one to one: `submitting` is `sending`, `waiting` is `sent` (with ` · outcome may be unconfirmed` when `remote_unproven`); `ready` and `done` are `replied`, and `held` maps by its `hold`. A chat's messages: the opening question of each discussion, oldest first, then each turn's text and, once `ready` or `done`, its `result` as the agent's reply; a turn whose event is all digits came from Discord, one that starts `app:` from the app (its `message_id` the part after the device), and a gateway-made message's `message_id` is left `None` for the store to assign. `chat.turn` is `agent` while any of John's turns is unfinished. A reply's `at` is its turn's `sent_at`, else its `created` (C8.4 records no completion time); an opening question's `at` is its discussion's `created`; `since` and `chat.last_agent_at` take the newest agent message's `at`; the item's `ask` is that message's `prose_ask`; `chat.live_line` is the session's `substate_detail` while its status is `running`, else `null` (C1.2). `chat.binding` is the newest of the session's discussions in state `opening` or `active`, the states C8.4's submit accepts (C1.2's "active"); a `new` one still makes and fills the chat but is never bound; with none, `binding` is `null` and `chat.route` `pane`, so a message gets 422 `needs_pane` (C3.4). The chat's risk is `assess(ask=<its ask>, options=[], command=None, context=<the newest agent message>)` (§4.6, C1.2). `escapes.chat` is the only escape (`via` `discussion`). Every text input, the discussion's context, each turn's body and result, and the session's title and `substate_detail`, passes through `sanitize.sanitize` first, before shaping and `assess` (§12.2 item 2, C0.4). A chat on a Positron session is Positron's (a session missing from the catalog counts as Positron, Task 13's rule).

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_chat_shape.py -v`
Expected: 14 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/shape/chats.py gateway/tests/test_chat_shape.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: chats from discussions and conductors, with delivery states"
```

### Task 23: Shaping pages, notices, gateway notices and missed menus

**Files:**
- Create: `gateway/agent_inbox/shape/pages.py`, `gateway/tests/test_pages.py`

**Interfaces:**
- Consumes: `readers.scanstate.Page` (Task 15); `readers.catalog.Session`, `is_positron`, `present` (Task 13); `shape.chats.prose_ask`, `shape.chats.quick_replies` (Task 22); `shape.risk.assess` (Task 19); `sanitize.sanitize` (Task 4); `model.blank_item`, `model.option` (Task 2); `vocab.NOTICE_ASKS`, `vocab.line` (Task 3).
- Produces:
  - `UNVERIFIED = "The complete command and live Yes/No controls could not be verified. Answer in the session locally."` (`monitor_sessions.py:1159-1161`).
  - `shape_page(page: Page, *, session: Session | None, positron_hosts: tuple[str, ...], first_seen: float) -> dict` (a page without `question_id` or `discussion_id`; §4.3 rows 8, 10, 13 and 14): a question whose detail ends with `UNVERIFIED`, or with `Do you want to proceed?`, is a risky `permission` yes/no needing the pane (rows 7 and 8: a dialog the router could not verify, such as one offering a persistent permission), its command the detail before that sentence, `clipped` `true` when `UNVERIFIED` is present; a question whose session's substate is `interactive-menu` is a `menu` poll needing the pane (`blocking` `modal`); any other question is a prose `chat` with `chat.route` `pane`; stalls, errors and stale steward STATUS pages are notices whose `ask` is the page's detail as the scanner wrote it. Every page item has `native.dedupe_key` and `native.location` from the page, `marks.needs_pane` `Answer in the pane` when it needs the pane, and `since` `first_seen`. `shape_page` runs `assess` over the item's ask, options and command text, with the floor `risky` (`permission-dialog`) for a permission page and `routine` for a menu or prose page; notices stay `routine` (§4.6, C1.2).
  - `shape_pipe(check: str, episode: int, ask: str, now: float, gateway_name: str, notice_action: str | None = None) -> dict` (`pipe:<check>:<episode>`, kind `notice`, source `pipeline`, `asker` `{"session_id": None, "title": "agent-inbox", "host": gateway_name, ...}`, `time_sensitive` `{"value": True, "how": "health"}` except `router-changed`).
  - `shape_missed_menu(session: Session, *, minutes: int, pane_text: str | None, positron_hosts: tuple[str, ...], first_seen: float) -> dict` (§4.3 row 19: `menu:<session>`, a poll with no options needing the pane, ask `Menu open {minutes} min, not read by the scanner`, the live pane as `context`).
  - `missed_menus(sessions: dict[str, Session], open_sessions: set[str], first_menu_at: dict[str, float], now: float) -> list[tuple[Session, int]]` (sessions `waiting` with substate `interactive-menu` for 180 s or more, with no open item, and not `present`; `first_menu_at` is kept by the caller).

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_pages.py
import dataclasses, json
from pathlib import Path
from agent_inbox.readers.scanstate import parse_pass
from agent_inbox.readers.catalog import parse_session
from agent_inbox.shape.pages import shape_page, shape_pipe, shape_missed_menu, missed_menus, UNVERIFIED

FIX = Path(__file__).parent / "fixtures"
T0 = 1794090000.0
PASS = parse_pass(json.loads((FIX / "state_pass.json").read_text())["last_full_monitor_pass"], "America/Los_Angeles")
ROWS = json.loads((FIX / "catalog_list.json").read_text())
IDLE = dataclasses.replace(parse_session(ROWS[0], "hera", None), substate="idle-at-empty-prompt")
MENU_OPEN = parse_session(ROWS[0], "hera", None)

def page(kind, where=None):
    return next(p for p in PASS.pages if p.kind == kind and (where is None or p.where == where))

def test_stall_is_a_notice():
    item = shape_page(page("stall"), session=IDLE, positron_hosts=(), first_seen=T0)
    assert (item["id"], item["kind"], item["source"]) == ("page:43d7c292c192d038f8dc63e7bc0d86d9", "notice", "page")
    assert item["ask"] == "No meaningful pane progress for the policy threshold."
    assert item["blocking"]["value"] is False and item["time_sensitive"]["value"] is False
    assert item["native"]["dedupe_key"] == "43d7c292c192d038f8dc63e7bc0d86d97d9ae5b7017f7b3c03ab4b9a0a7143ae"

def test_prose_question_is_a_chat_that_needs_the_pane():
    p = dataclasses.replace(page("question", "andoria-08/glm-5.2"),
        detail="I found two layouts. Shall I also migrate the 2025 archive now?")
    item = shape_page(p, session=IDLE, positron_hosts=(), first_seen=T0)
    assert (item["kind"], item["chat"]["route"], item["marks"]["needs_pane"]) == ("chat", "pane", "Answer in the pane")
    assert item["ask"] == "Shall I also migrate the 2025 archive now?" and item["chat"]["quick_replies"] == ["Yes", "No"]
    assert item["blocking"]["value"] is False

def test_unsupported_form_and_unverified_permission():
    p = page("question", "andoria-08/glm-5.2")
    form = shape_page(p, session=MENU_OPEN, positron_hosts=(), first_seen=T0)
    assert (form["kind"], form["source"], form["options"], form["blocking"]["how"]) == ("poll", "menu", [], "modal")
    perm = shape_page(dataclasses.replace(p, detail="Dangerous rm operation\nDo you want to proceed?\n\n" + UNVERIFIED),
                      session=MENU_OPEN, positron_hosts=(), first_seen=T0)
    assert (perm["kind"], perm["source"], perm["risk"]["level"], perm["risk"]["rule"]) == ("yesno", "permission", "risky", "permission-dialog")
    assert perm["command"]["clipped"] is True and perm["marks"]["needs_pane"] == "Answer in the pane"

def test_page_risk_runs_the_vocabulary():
    p = dataclasses.replace(page("question", "andoria-08/glm-5.2"),
                            detail="git push origin main\nDo you want to proceed?\n\n" + UNVERIFIED)
    perm = shape_page(p, session=MENU_OPEN, positron_hosts=(), first_seen=T0)
    assert (perm["source"], perm["risk"]["level"], perm["risk"]["rule"]) == ("permission", "protected", "vocab:git push")

def test_page_text_is_sanitized():
    p = dataclasses.replace(page("stall"), detail="Stuck on ghp_" + "A1b2C3d4" * 5 + "\u200b auth.")
    assert shape_page(p, session=IDLE, positron_hosts=(), first_seen=T0)["ask"] == "Stuck on ghp_⟨masked 44⟩C3d4 auth."

def test_gateway_notices():
    n = shape_pipe("scanner-silent", 1, "Scanner has not completed a pass for 5 min", T0, "hera")
    assert (n["id"], n["source"], n["time_sensitive"]) == ("pipe:scanner-silent:1", "pipeline", {"value": True, "how": "health"})
    r = shape_pipe("router-changed", 2, "Router changed: 3 files, 4 commits · Review", T0, "hera", notice_action="review-router")
    assert r["time_sensitive"]["value"] is False and r["notice_action"] == "review-router"

def test_missed_menus():
    s = MENU_OPEN
    assert missed_menus({s.id: s}, set(), {s.id: T0 - 200}, T0) == [(s, 3)]
    assert missed_menus({s.id: s}, {s.id}, {s.id: T0 - 200}, T0) == []
    assert missed_menus({s.id: s}, set(), {s.id: T0 - 100}, T0) == []
    watched = dataclasses.replace(s, viewer_activity=(T0 - 30,))
    assert missed_menus({s.id: watched}, set(), {s.id: T0 - 200}, T0) == []
    item = shape_missed_menu(s, minutes=4, pane_text="❯ 1. Strict", positron_hosts=(), first_seen=T0)
    assert (item["id"], item["ask"], item["context_format"]) == ("menu:0a1b2c3d-1794000000", "Menu open 4 min, not read by the scanner", "pane")
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_pages.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.shape.pages'`.

- [ ] **Step 3: Implement `shape/pages.py`**

A stale steward STATUS page names its steward in its detail (`conductor-<name> STATUS unchanged since ...`), which becomes `asker.steward` and `asker.title`. The pipe notices' asks come from `NOTICE_ASKS` through `line`, composed by the caller (Task 36). Every text input, the page's detail, the pane text and the session's title, passes through `sanitize.sanitize` first, before shaping and `assess` (§12.2 item 2, C0.4).

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_pages.py -v`
Expected: 7 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/shape/pages.py gateway/tests/test_pages.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: pages, gateway notices and missed menus to items"
```

### Task 24: Lifecycle, streams and counts

**Files:**
- Create: `gateway/agent_inbox/lifecycle.py`, `gateway/tests/test_lifecycle.py`

**Interfaces:**
- Consumes: `vocab.REASONS`, `vocab.line` (Task 3); `clock.ts` (Task 1).
- Produces:
  - `RUN_STATES = frozenset({"open", "uncertain", "not_applied"})`; `MARK_READ_RETURN_S = 14400`.
  - `stream_of(item: dict, *, question_open: bool = True) -> str | None` (C1.4: a state in `RUN_STATES`, or `refused` while its question is open, puts the item in `blocking` when `blocking.value`, else in `rest`; every other state is `null`).
  - `close(item: dict, state: str, code: str, now: float, tz: str, *, variant: int = 0, **args) -> dict` (a copy with `state`, `stream` and `reason` `{code, text, at}`; the text is `REASONS[code][variant]` through `line`, and `reason.code` stays the C1.5 code (C0.2): `answered` 1 is the notification's line, `answered_in_pane` 1 carries `{key}` (Task 26 rule 4; chats use 0), `cleared` 0 is a stall page's, 1 an error page's and Task 36's clear, 2 a stale steward page's; Tasks 26 and 36 pass `variant`. For a Positron item the text never quotes the asker, so the `: {default}` part is omitted from `default_applied`, `dropped` and `not_applied` (C11.0); no new C1.5 rows).
  - `reopen(item: dict, *, returned: bool = False) -> dict`.
  - `mark_read(item: dict, now: float, tz: str, *, noise: bool) -> tuple[dict, float | None]` (the item, and its return time: 4 hours on for a question or a prose chat, `None` for a notice).
  - `counts(items: Iterable[dict], unreachable: set[str]) -> dict` (C2.6).

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_lifecycle.py
from agent_inbox.model import blank_item
from agent_inbox.lifecycle import stream_of, close, reopen, mark_read, counts

TZ = "America/Los_Angeles"
NOW = 1794090005.0

def item(item_id, kind="poll", blocking=False, ts=False, host="hera", state="open", positron=False):
    i = blank_item(item_id, kind, "menu", host=host)
    i["blocking"]["value"], i["time_sensitive"]["value"], i["state"], i["positron"] = blocking, ts, state, positron
    i["stream"] = stream_of(i)
    return i

def test_streams():
    assert stream_of(item("qna:000000000001", blocking=True)) == "blocking"
    assert stream_of(item("qna:000000000002")) == "rest"
    assert stream_of(item("qna:000000000003", state="uncertain", blocking=True)) == "blocking"
    refused = item("qna:000000000004", state="refused")
    assert stream_of(refused, question_open=True) == "rest" and stream_of(refused, question_open=False) is None
    for state in ("held", "sending", "answered", "marked_read", "done_for_now", "policy"):
        assert stream_of(item("qna:000000000005", state=state)) is None

def test_close_and_reopen():
    done = close(item("qna:000000000001", blocking=True), "answered", "answered", NOW, TZ, key="A", secs=9)
    assert (done["state"], done["stream"]) == ("answered", None)
    assert done["reason"] == {"code": "answered", "text": "Answered A · 9 s", "at": "2026-11-07T22:20:05.000Z"}
    dflt = close(item("stq:nix-steward:nix-4", positron=True), "defaulted", "default_applied", NOW, TZ, default="hold", hhmm="17:00")
    assert "hold" not in dflt["reason"]["text"]
    back = reopen(dflt, returned=True)
    assert (back["state"], back["reason"], back["marks"]["returned"], back["stream"]) == ("open", None, True, "rest")

def test_mark_read_returns_questions_only():
    q, at = mark_read(item("qna:000000000001"), NOW, TZ, noise=False)
    assert (q["state"], q["stream"], q["reason"]["text"], at) == ("marked_read", None, "Marked read", NOW + 14400)
    n, at = mark_read(item("page:" + "0" * 32, kind="notice"), NOW, TZ, noise=True)
    assert (n["reason"]["code"], n["reason"]["text"], at) == ("noise", "Noise", None)

def test_counts():
    items = [item("qna:000000000001", blocking=True), item("qna:000000000002"),
             item("qna:000000000003", blocking=True, host="clio"), item("qna:000000000004", state="uncertain"),
             item("pipe:scanner-silent:1", kind="notice", ts=True), item("qna:000000000005", state="held")]
    assert counts(items, {"clio"}) == {"unread": 5, "blocking": 2, "rest": 3, "badge": 2, "check": 1, "unreachable": {"clio": 1}}
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_lifecycle.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.lifecycle'`.

- [ ] **Step 3: Implement `lifecycle.py`**

The badge counts items in the stream on reachable hosts that are blocking or time-sensitive (§5.3, §9.8); `check` counts `uncertain` items in the stream; `unreachable` counts each unreachable host's rows in the stream. Notices never return after Mark read; questions and prose chats do, once.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_lifecycle.py -v`
Expected: 4 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/lifecycle.py gateway/tests/test_lifecycle.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: the item lifecycle, the two runs and the counts"
```

## Phase E: the engine

### Task 25: The engine: sources, registration and the first start

**Ruling S2130-14:** `Sources.snapshot(now, router_ids: Iterable[str] = ())` takes the router ids the engine's open `qna:` items name (the id's own and `native.router_id`; §4.8), and `LiveSources` passes them to `read_rows(ids=...)`; `FakeSources` ignores them. A steward's Q line is the last response line `parse_q_line` reads as that q-id.

**Files:**
- Create: `gateway/agent_inbox/sources.py`, `gateway/agent_inbox/engine.py`, `gateway/tests/fakes.py`, `gateway/tests/test_engine_register.py`
- Modify: `gateway/agent_inbox/context.py` (add `engine: Engine | None = None`, `catalog: Catalog | None = None`), `gateway/tests/helpers.py` (add `make_ctx`)

**Interfaces:**
- Consumes: the readers (Tasks 13 to 17), the shapers (Tasks 20 to 23), `lifecycle` (Task 24), `store.put_item`, `put_message`, `get_item`, `open_items` (Task 5).
- Produces:
  - `sources.Snapshot` (frozen: `now: float`, `router_rows: list[RouterRow] | None` (`None` when the read failed), `router_source: str` (`ok`, `locked`, `unreadable`), `discussions: tuple[list[Discussion], list[Turn]] | None`, `state: StateView | None` (the latest good view), `state_changed: bool`, `stewards: dict[str, StewardFiles]`, `sessions: dict[str, Session]`, `hosts: dict[str, HostState]`).
  - `sources.Sources` (a `Protocol`): `async snapshot(now: float) -> Snapshot`; `async question(identity: dict, tool: str | None) -> dict`; `async last_response(session: Session) -> str | None` (`session output --json`, `--if-version` cached per session); `async pane(session: Session) -> str | None`; `async stewards() -> dict[str, StewardFiles]` (the stewards' files as they stand, read by the one `StewardReader` the snapshots read them with, so that `GET /v1/fleet` (Task 28) and the engine share one C8.5 cache). `sources.LiveSources(cfg: Config, catalog: Catalog, transcripts: Transcripts)` reads the router store, the discussion store and `state.json` from `launch.data_dir(cfg)`, router rows created in the last 7 days plus every row an open item names.
  - `engine.merge(stored: dict | None, shaped: dict) -> dict`: the shaper owns `kind`, `source`, `positron`, `asker`, `ask`, `context`, `context_format`, `options`, `escapes`, `blocking`, `time_sensitive`, `deadline`, `default`, `risk`, `command`, `fingerprint`, `native`, `form`, `chat` (except that a stored `chat.parked` stands while the item is `done_for_now`, until Task 26 rule 5's reopen clears it), `notice_action`, `marks.needs_pane` (except that a stored one stands while the stored `answer.receipt` is `refused` with code `label_mismatch` and the shaped `native.router_id` and `fingerprint` equal the stored ones, C8.2: the item takes `needs_pane`; otherwise the shaper's value wins, §4.9) and `marks.still_open`; the stored item keeps `since` (a `chat:` item takes the shaper's, its newest agent message: C1.1, §7.3), `state`, `reason`, `answer`, `notified` and its other marks; `stream` is recomputed with `lifecycle.stream_of`.
  - `engine.Engine(ctx: Context, sources: Sources)`: `async tick() -> TickReport` (one pass over a snapshot: registration, then Task 26's withdrawal and timers); `async run(stop: asyncio.Event)` (a tick every 5 s); `listeners: list[Callable[[str, dict | None], None]]` (called with an item id and the winner, C3.1's shape with every key present as Task 26 composes it, or `None`, whenever an item leaves `open`, `held` or `sending` on outside evidence; Task 29 registers the hold manager here).
  - `engine.TickReport` (frozen: `created: int`, `updated: int`, `closed: int`).
  - `tests/fakes.FakeSources(**fields)`: a `Sources` whose snapshot fields, transcripts, last responses and panes the test sets directly; its `stewards` default to `StewardReader(<tests>/fixtures/conductor).scan()` (Task 16) unless `stewards=` is given, since this task's own tests count `nix-4` (`created == 2`, `stq:nix-steward:nix-4`).

Registration (§4.3, slice 1), decided here:
- A `pending` or `publishing` router row becomes `qna:<id>`. A Claude row is joined with its transcript's `question` read once per `(row id, fingerprint)`; Pi and Codex rows are not joined. Rows of one session whose joins name the same `tool_use_id` form one item, `qna:<first tab's id>`, whose current step is the newest pending row; when a later tab registers, the item returns to `open` at that step. A row joins `qna:<first tab's id>` as a later tab only when its join's `question_index` exceeds the stored item's `native.question_index` (the review step last); a row with the same `tool_use_id` and an equal or lower index is a newer question at the location, its own `qna:<id>`, for Task 26's rules 1 and 2 (§4.8).
- A row whose `reply` is `policy:...` is stored once in state `policy`, never in the stream. A `command_permission` row that is still `pending` waits until a pass has completed after its `created` (so the standing policy has had its turn) before it is shown.
- The pass result's pages, read only when `state_changed`: a page with `question_id` is the router's; one with `discussion_id` joins its session's chat; one from `local/conductor-<steward>` whose detail parses as a Q line is that steward's question; every other page goes to `shape_page`.
- Each Questions row with rung `john` is a steward question; without a current page, its line and detail come from the steward's last response (`steward_detail`).
- Discussions in `new`, `opening` or `active` make one chat per session; their messages are upserted by source key.
- `missed_menus` adds `menu:` items, keeping `first_menu_at` per session in memory.
- The first start (no `meta.first_start_done`) imports only what is open at its sources, marks every imported item unread, and sets `first_start_done`; nothing closed is imported, and nothing of the first start is ever notified (§12.11).

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_engine_register.py
import json
from pathlib import Path
from agent_inbox.clock import ts
from agent_inbox.engine import Engine, merge
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.readers.scanstate import parse_pass, StateView
from agent_inbox.readers.catalog import parse_session
from agent_inbox.readers.discussions import Discussion, Turn
from agent_inbox.store import get_item, head_seq, meta_get, put_item
from tests.fakes import FakeSources
from tests.helpers import run, router_row, make_ctx

FIX = Path(__file__).parent / "fixtures"
T0 = 1794090010.0
TRANSCRIPT = json.loads((FIX / "transcript_menu.json").read_text())
SESSIONS = {s.id: s for s in (parse_session(r, "hera", None) for r in json.loads((FIX / "catalog_list.json").read_text()))}
PASS = parse_pass(json.loads((FIX / "state_pass.json").read_text())["last_full_monitor_pass"], "America/Los_Angeles")

def sources(rows, state_changed=False):
    return FakeSources(now=T0, router_rows=[RouterRow(**r) for r in rows], sessions=SESSIONS,
                       state=StateView(1, PASS, {}, {}), state_changed=state_changed, question=TRANSCRIPT)

def test_pending_card_registers_once(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, sources([router_row()]))
    report = run(engine.tick())
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (report.created, item["state"], item["stream"], item["options"][0]["label"]) == (2, "open", "blocking", "Strict")  # and nix-4
    seq = head_seq(ctx.db)
    run(engine.tick())
    assert head_seq(ctx.db) == seq and meta_get(ctx.db, "first_start_done") == "1"

def test_first_start_imports_only_open_rows_and_later_policy_goes_to_history(tmp_path):
    ctx = make_ctx(tmp_path)
    answered = router_row(id="aaaaaaaaaaaa", status="recorded", reply="1435990000000000000")
    engine = Engine(ctx, sources([answered]))
    run(engine.tick())
    assert get_item(ctx.db, "qna:aaaaaaaaaaaa") is None
    policy = router_row(id="bbbbbbbbbbbb", status="recorded", reply="policy:claude-command-approval:bbbbbbbbbbbb",
                        snapshot={"body": "", "question": "Do you want to proceed?", "options": {"1": "Yes", "2": "No"},
                                  "selected": 1, "confirmation": True, "command_permission": True, "fingerprint": "e" * 64})
    engine.sources = sources([answered, policy])
    run(engine.tick())
    item = get_item(ctx.db, "qna:bbbbbbbbbbbb")
    assert (item["state"], item["stream"], item["reason"]["text"]) == ("policy", None, "Approved by your standing policy")

def test_permission_waits_for_its_pass(tmp_path):
    ctx = make_ctx(tmp_path)
    perm = router_row(id="cccccccccccc", created=PASS.completed_at + 5, snapshot={"body": " Bash command\n\n   ls\n\n Do you want to proceed?",
        "question": "Do you want to proceed?", "options": {"1": "Yes", "2": "No"}, "selected": 1, "confirmation": True,
        "command_permission": True, "fingerprint": "f" * 64})
    run(Engine(ctx, sources([perm])).tick())
    assert get_item(ctx.db, "qna:cccccccccccc") is None

def test_pages_become_items(tmp_path):
    ctx = make_ctx(tmp_path)
    run(Engine(ctx, sources([], state_changed=True)).tick())
    assert get_item(ctx.db, "page:43d7c292c192d038f8dc63e7bc0d86d9")["kind"] == "notice"
    assert get_item(ctx.db, "stq:nix-steward:nix-4")["options"][1]["label"] == "follow unstable"
    assert get_item(ctx.db, "page:" + "f6ada6777b195f3ed973acc30ef07cbe") is None

def test_merge_keeps_gateway_fields():
    stored = {"id": "qna:2b3b5c56de32", "since": "2026-11-07T22:08:10.000Z", "state": "uncertain", "reason": {"code": "uncertain"},
              "answer": {"answer_id": "x"}, "notified": None, "ask": "old", "blocking": {"value": True, "how": "modal", "blocks": None},
              "marks": {"needs_pane": None, "still_open": False, "reread_at": None, "rereading": True, "returned": False}}
    shaped = {**stored, "since": "2026-11-07T23:00:00.000Z", "state": "open", "reason": None, "answer": None, "ask": "new",
              "marks": {**stored["marks"], "needs_pane": "Labels differ: answer in the pane", "rereading": False}}
    m = merge(stored, shaped)
    assert (m["ask"], m["since"], m["state"], m["answer"], m["marks"]["rereading"], m["marks"]["needs_pane"]) == (
        "new", "2026-11-07T22:08:10.000Z", "uncertain", {"answer_id": "x"}, True, "Labels differ: answer in the pane")

def test_merge_keeps_needs_pane_while_the_label_refusal_stands():
    refused = {"state": "refused", "code": "label_mismatch", "text": "Labels differ: answer in the pane", "at": "2026-11-07T22:20:15.000Z"}
    stored = {"id": "qna:2b3b5c56de32", "since": "2026-11-07T22:08:10.000Z", "state": "refused", "reason": None,
              "answer": {"answer_id": "x", "receipt": refused}, "notified": None, "ask": "q", "fingerprint": "f" * 64,
              "native": {"router_id": "2b3b5c56de32"}, "blocking": {"value": True, "how": "modal", "blocks": None},
              "marks": {"needs_pane": "Labels differ: answer in the pane", "still_open": False, "reread_at": None,
                        "rereading": False, "returned": False}}
    shaped = {**stored, "marks": {**stored["marks"], "needs_pane": None}}
    assert merge(stored, shaped)["marks"]["needs_pane"] == "Labels differ: answer in the pane"
    assert merge(stored, {**shaped, "fingerprint": "e" * 64})["marks"]["needs_pane"] is None

def test_chat_since_follows_the_newest_agent_message_and_a_tick_keeps_parked(tmp_path):
    ctx = make_ctx(tmp_path)
    d = Discussion(id="9a8b7c6d5e4f3a2b1c0d9e8f", location="local/ingest-worker-3", identity={"session": "c3d4e5f6-1794010000"},
                   context="Which constraints matter to you?", state="active", thread=None, created=T0 - 3600, request="r1")
    def done(event, sent_at):
        return Turn(event=event, discussion=d.id, body="Append speed.", state="done", created=sent_at - 10, result="Done.",
                    wait=None, wait_at=None, sent_at=sent_at, hold=None, request=None)
    one, two = done("1435990000000000000", T0 - 3000), done("1435990000000000001", T0 - 60)
    engine = Engine(ctx, FakeSources(now=T0, router_rows=[], discussions=([d], [one]), stewards={}))
    run(engine.tick())
    assert get_item(ctx.db, "chat:c3d4e5f6-1794010000")["since"] == ts(T0 - 3000)
    engine.sources = FakeSources(now=T0 + 5, router_rows=[], discussions=([d], [one, two]), stewards={})
    run(engine.tick())
    chat = get_item(ctx.db, "chat:c3d4e5f6-1794010000")
    assert chat["since"] == ts(T0 - 60)
    put_item(ctx.db, {**chat, "state": "done_for_now", "stream": None, "chat": {**chat["chat"], "parked": True}}, T0 + 6, ctx.tag_key)
    engine.sources = FakeSources(now=T0 + 10, router_rows=[], discussions=([d], [one, two]), stewards={})
    run(engine.tick())
    chat = get_item(ctx.db, "chat:c3d4e5f6-1794010000")
    assert (chat["state"], chat["chat"]["parked"]) == ("done_for_now", True)

def test_a_tick_after_17_00z_keeps_the_steward_deadline(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, FakeSources(now=T0, router_rows=[]))
    run(engine.tick())
    assert get_item(ctx.db, "stq:nix-steward:nix-4")["deadline"] == "2026-11-08T17:00:00.000Z"
    engine.sources = FakeSources(now=1794157260.0, router_rows=[])      # 2026-11-08T17:01:00Z
    run(engine.tick())
    assert get_item(ctx.db, "stq:nix-steward:nix-4")["deadline"] == "2026-11-08T17:00:00.000Z"
```

`tests/helpers.make_ctx(tmp_path, env="prod") -> Context` (added here) creates `tmp_path` if needed and builds Task 12's context over a fresh store with `FakeClock(1794090010.0)` and `lan = "127.0.0.1"`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_engine_register.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.engine'`.

- [ ] **Step 3: Implement `sources.py`, `engine.py` and the fakes**

`Engine.tick` reads one snapshot, shapes every source above, merges each result with its stored item, and writes with `put_item` only what changed; chat messages go through `put_message` with their source keys. Transcript reads are cached by `(row id, fingerprint)`, last responses by session and `content_version`, so a quiet fleet costs no subprocess per tick. Every write of a tick runs before the bus is told (Task 27). The engine passes `first_seen = parse_ts(stored["since"])` when the item is stored, else the snapshot's `now`, to `shape_steward_question`, `shape_page` and `shape_missed_menu`, so a steward's deadline stays the first `HH:MMZ` at or after its `since` (Task 16, C1.1); it passes `positron_hosts=ctx.cfg.positron_hosts` to the shapers that take it, and `remote_unproven=not ctx.cfg.remote_delivery_proven` to `shape_discussion_chat` (§7.4 step 7).

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_engine_register.py -v`
Expected: 8 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/sources.py gateway/agent_inbox/engine.py gateway/agent_inbox/context.py gateway/tests/fakes.py gateway/tests/helpers.py gateway/tests/test_engine_register.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: the engine's sources, registration and first start"
```

### Task 26: The engine: withdrawal and timers

**Files:**
- Modify: `gateway/agent_inbox/engine.py` (the tick applies the rules below), `gateway/tests/fakes.py` (add `with_stewards`)
- Create: `gateway/agent_inbox/withdrawal.py` (the rules below, a mixin of the engine's, where Tasks 30 and 35 find rule 1 and the steward settle), `gateway/tests/test_engine_withdraw.py`

**Interfaces:**
- Consumes: Task 25's engine; `readers.scanstate.host_clean`, `location_clean` (Task 15); `readers.routerstore.winner_of` (Task 14); `lifecycle.close`, `reopen` (Task 24); `store.due_returns`, `store.set_return_at` (Task 5).
- Produces: no new public names; `Engine.tick` applies the rules below, each only on positive evidence, never because a read failed (§4.8).

The rules, in the order a tick applies them:
1. **The router row left `pending`** (skipped when `router_rows` is `None`). `recorded` with an `app:` reply settles to `answered` (the executor normally does it first); `awaiting_confirmation` stays so, and becomes `uncertain` 120 s after it was first seen; `unconfirmed` becomes `uncertain`, and so does `submitting` once 90 s have passed (§4.7, P-F3), counted from the item's entry into `sending` (its latest event's `at`) while it is `sending`, else from the first tick that saw the row `submitting` (kept per row id, as `awaiting_confirmation`'s 120 s), never from the row's `created`; a Discord reply is `answered_on_discord`; `policy:` is `policy`; `resolved_elsewhere` is `superseded` when a newer row shares its location, `session_ended` when the catalog lists the session's host and not the session (or lists it `stopped`), and `question_gone` otherwise.
2. **Superseded with continuity** (UX-15): a new row at a location whose previous item closed at most 600 s before the new row's `created`, with the same normalized ask and option labels, takes the previous item's `since` and sets `marks.reread_at` to now.
3. **Question gone** (gateway's own view): on a new pass, a `qna:` item whose row is still `pending`, or a question page, at a location the pass read cleanly (`location_clean`) with no question there, closes as `question_gone`, provided the pass started after the item's `since`. An item marked `rereading` has the mark cleared at the first new pass that started after the refusal (its `answer.receipt.at`) and read the item's location cleanly, its question still there; were the question gone, this rule would close the item instead (§4.8, UX-15; C8.2).
4. **Steward evidence**: a DECISIONS.md line naming the q-id closes the item: `steward default` is `defaulted` (`default_applied`), a letter `drop` is `resolved_elsewhere` (`dropped`), John's label is `resolved_elsewhere` (`answered_in_pane`, variant 1, `Answered in the pane: {key}` with the letter), even in `sending`, and the pending answer's receipt then becomes `refused`, code `closed`, `Already decided: D-<n>` (C1.5, C11.2); the one exception is a John's-label line whose letter is the pending app answer's choice, which Task 35's settle owns; a worker's is `resolved_elsewhere` (`resolved_in_session`); a ledger row gone with no line is `question_gone`, tested only against a ledger that is not `None` (Task 16), so an unreadable `LEDGER.md` closes no `stq:` item.
5. **Chats**: once a minute per open discussion chat, a `question` read whose `observed_request_id` is neither the discussion's request nor any of its turns' requests closes the chat as `resolved_elsewhere` (`answered_in_pane`, variant 0); a new agent message reopens a `done_for_now` chat, unread, clearing `chat.parked`.
6. **Notices clear**: three pages close as `cleared`, each passing its `variant` to `close`: a stall page when `progress[where]` moves past its `since` (variant 0, `Progress resumed {time}`); an error page when a pass whose host is clean no longer lists it (variant 1, `Running again {time}`); a stale steward page when a pass no longer lists it (variant 2, `STATUS fresh again {time}`); a `menu:` item when an item registers for its session or its substate changes (`question_gone`).
7. **Removed.** In slice 1 `session_ended` comes only from rule 1 (a `resolved_elsewhere` row whose session the catalog no longer lists); an ended session's questions and pages close by rule 3 on a clean pass, and its `menu:` item by rule 6 (§4.8, §16.1, §16.2).
8. **Returns**: `due_returns` reopens a marked-read item, once, with `marks.returned`, when its source still holds it open.

Each closing calls `engine.listeners` with C3.1's winner, every key present (`by`, `device_id`, `via`, `choice`, `at`), when the router or DECISIONS.md names one, and with `None` otherwise. Router evidence gives `{**winner_of(row.reply), "choice": str(row.choice) if row.choice is not None else None}` (C8.1), with `device_id` and `via` `None` where `winner_of` gives none and `at` `ts(snapshot.now)`. A DECISIONS.md line gives `by` from its label (`pane` for John's, `steward-default`, `worker`), `choice` its letter and `at` its time; a steward default adds `default`, its option text, and `hhmm`, its UTC `HH:MM`.

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_engine_withdraw.py
import dataclasses, json
from pathlib import Path
from agent_inbox.engine import Engine
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.readers.scanstate import parse_pass, StateView
from agent_inbox.readers.catalog import HostState, parse_session
from agent_inbox.readers.stewards import parse_decisions
from agent_inbox.store import get_item, put_item
from tests.fakes import FakeSources
from tests.helpers import run, router_row, make_ctx

FIX = Path(__file__).parent / "fixtures"
T0 = 1794090010.0
RAW = json.loads((FIX / "state_pass.json").read_text())["last_full_monitor_pass"]
SESSIONS = {s.id: s for s in (parse_session(r, "hera", None) for r in json.loads((FIX / "catalog_list.json").read_text()))}
ROW = router_row()
TRANSCRIPT = json.loads((FIX / "transcript_menu.json").read_text())

def snap(rows, raw=RAW, hosts=None, changed=True, now=T0):
    return FakeSources(now=now, router_rows=None if rows is None else [RouterRow(**r) for r in rows], sessions=SESSIONS,
                       hosts=hosts or {"hera": HostState(True, 0.0, now)}, question=TRANSCRIPT,
                       state=StateView(2, parse_pass(raw, "America/Los_Angeles"), {}, {}), state_changed=changed)

def settle(tmp_path, *later):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, snap([ROW], changed=False))
    run(engine.tick())
    for s in later:
        engine.sources = s
        run(engine.tick())
    return ctx, engine

def test_discord_answer_withdraws(tmp_path):
    ctx, _ = settle(tmp_path, snap([{**ROW, "status": "recorded", "reply": "1435990000000000000"}], changed=False))
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["state"], item["stream"], item["reason"]["text"]) == ("answered_on_discord", None, "Answered on Discord")

def test_superseded_and_gone(tmp_path):
    newer = router_row(id="dddddddddddd", created=ROW["created"] + 60)
    ctx, _ = settle(tmp_path, snap([{**ROW, "status": "resolved_elsewhere"}, newer], changed=False))
    assert get_item(ctx.db, "qna:2b3b5c56de32")["reason"]["code"] == "superseded"
    assert get_item(ctx.db, "qna:dddddddddddd")["marks"]["reread_at"] is not None
    later = {**RAW, "timestamp": "2026-11-07T14:21:00", "completed_at": "2026-11-07T14:21:30",
             "questions": [q for q in RAW["questions"] if q["where"] != "local/ares-pipeline"]}
    ctx2, _ = settle(tmp_path / "b", snap([ROW], raw=later, now=T0 + 90))
    assert get_item(ctx2.db, "qna:2b3b5c56de32")["reason"]["code"] == "question_gone"

def test_unreachable_host_withdraws_nothing(tmp_path):
    remote = {**ROW, "location": "clio/huquq-dryrun", "identity": {**ROW["identity"], "host": "clio", "remote": "clio"}}
    later = {**RAW, "timestamp": "2026-11-07T14:21:00", "completed_at": "2026-11-07T14:21:30", "questions": []}
    hosts = {"hera": HostState(True, 0.0, T0), "clio": HostState(False, T0, None)}
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, snap([remote], hosts=hosts, changed=False))
    run(engine.tick())
    engine.sources = snap([remote], raw=later, hosts=hosts, now=T0 + 90)
    run(engine.tick())
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["state"], item["stream"]) == ("open", "blocking")

def test_missed_router_read_changes_nothing(tmp_path):
    ctx, _ = settle(tmp_path, snap(None, changed=False, now=T0 + 200))
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "open"

def test_awaiting_confirmation_becomes_uncertain_after_two_minutes(tmp_path):
    waiting = {**ROW, "status": "awaiting_confirmation", "reply": "app:7c1e2b9a40d3:screen:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"}
    ctx, _ = settle(tmp_path, snap([waiting], changed=False, now=T0 + 10), snap([waiting], changed=False, now=T0 + 131))
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["state"], item["stream"], item["reason"]["text"]) == ("uncertain", "blocking", "Uncertain: check the session")

def test_steward_default_and_listeners(tmp_path):
    ctx = make_ctx(tmp_path)
    seen = []
    engine = Engine(ctx, snap([], changed=True))
    engine.listeners.append(lambda item_id, winner: seen.append((item_id, winner)))
    run(engine.tick())
    files = engine.sources.stewards["nix-steward"]
    extra = parse_decisions("D-4 20261107T231000Z nix-4 A hold | by: steward default | post: - | mail: -\n")
    engine.sources = snap([], changed=False).with_stewards(
        {"nix-steward": dataclasses.replace(files, decisions=files.decisions + tuple(extra))})
    run(engine.tick())
    assert get_item(ctx.db, "stq:nix-steward:nix-4")["state"] == "defaulted" and seen[-1][0] == "stq:nix-steward:nix-4"

def test_submitting_counts_from_first_sight_not_created(tmp_path):
    card = {**ROW, "created": T0 - 600}
    seen = {**card, "status": "submitting", "reply": "app:7c1e2b9a40d3:screen:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"}
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, snap([card], changed=False))
    run(engine.tick())
    engine.sources = snap([seen], changed=False, now=T0 + 10)      # seen submitting once
    run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "open"

def test_unreadable_ledger_closes_no_steward_question(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, snap([], changed=True))
    run(engine.tick())
    files = engine.sources.stewards["nix-steward"]
    engine.sources = FakeSources(now=T0 + 5, router_rows=[], sessions=SESSIONS,
                                 stewards={"nix-steward": dataclasses.replace(files, ledger=None)})
    run(engine.tick())
    assert get_item(ctx.db, "stq:nix-steward:nix-4")["state"] == "open"

def test_rereading_clears_on_a_clean_new_pass(tmp_path):
    ctx, engine = settle(tmp_path)
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    refused = {"state": "refused", "code": "session_changed", "text": "Changed in the pane: re-reading", "at": "2026-11-07T22:20:15.000Z"}
    answer = {"answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "by": "app", "device_id": "7c1e2b9a40d3", "via": None,
              "path": "screen", "choice": "1", "condition": None, "text": None, "given_at": "2026-11-07T22:20:05.123Z",
              "hold_id": None, "due_at": None, "receipt": refused, "decision": None}
    put_item(ctx.db, {**item, "state": "refused", "answer": answer, "marks": {**item["marks"], "rereading": True}}, T0 + 5, ctx.tag_key)
    later = {**RAW, "timestamp": "2026-11-07T14:21:00", "completed_at": "2026-11-07T14:21:30"}   # the question still there
    engine.sources = snap([ROW], raw=later, now=T0 + 90)
    run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["marks"]["rereading"] is False
```

`FakeSources` already reads the steward fixture directory (`tests/fixtures/conductor`) unless given `stewards=` (Task 25); this task adds only `with_stewards(stewards) -> FakeSources`, in `tests/fakes.py`, which returns a copy holding other steward files.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_engine_withdraw.py -v`
Expected: FAIL: 5 tests fail, `test_discord_answer_withdraws`, `test_superseded_and_gone`, `test_awaiting_confirmation_becomes_uncertain_after_two_minutes` and `test_steward_default_and_listeners`, which assert on states the engine does not change yet, and so does the added `test_rereading_clears_on_a_clean_new_pass`; the two §4.8 guards, `test_unreachable_host_withdraws_nothing` and `test_missed_router_read_changes_nothing`, pass before Step 3 and stay as written, as do the added guards `test_submitting_counts_from_first_sight_not_created` and `test_unreadable_ledger_closes_no_steward_question`.

- [ ] **Step 3: Implement the rules in `engine.py`**

Keep each rule a private method named for its row of §4.8, called in the order above, each receiving the snapshot and returning the items it closed; a rule whose evidence is missing (`router_rows` `None`, a host not listed, a pass not new) does nothing.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_engine_withdraw.py tests/test_engine_register.py -v`
Expected: 17 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/engine.py gateway/tests/fakes.py gateway/tests/test_engine_withdraw.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: withdrawal on positive evidence, and the lifecycle timers"
```

## Phase F: the API's reads

### Task 27: Sync, the event stream and presence

**Files:**
- Create: `gateway/agent_inbox/bus.py`, `gateway/agent_inbox/api/reads.py`, `gateway/tests/test_sync.py`
- Modify: `gateway/agent_inbox/context.py` (add `bus: Bus = field(default_factory=Bus)`, `presence: dict[str, dict] = field(default_factory=dict)`, `health: Callable[[], dict]` (default `lambda: {}` until Task 36), `keepalive_s: float = 15.0`; every field added after Task 12 takes a default, so `context.py` imports cleanly and `test_app.py`'s `make_ctx` still builds, and Task 38's `build_context` sets the live ones), `gateway/agent_inbox/api/app.py` (mount `api.reads.routes`), `gateway/agent_inbox/engine.py` (call `ctx.bus.notify()` after a tick that wrote anything), `gateway/tests/helpers.py` (add `enrol`), `gateway/tests/test_app.py` (its `enrol` moves to the helpers)

**Interfaces:**
- Consumes: `store.events_after`, `head_seq`, `compacted_through`, `open_items` (Task 5); `audit.audit_summaries` (Task 6); `pairing.roster` (Task 10); `lifecycle.counts` (Task 24); `ctx.catalog.hosts()` (Task 13).
- Produces:
  - `bus.Bus`: `notify() -> None`; `async wait(timeout: float) -> None` (returns on the next `notify` or after `timeout`); `close_device(device_id: str) -> None` and `is_closed(device_id: str) -> bool` (a revoked device's streams end at once).
  - `api.reads.sync_body(ctx: Context, device: dict, after: int, limit: int, audit_after: int) -> dict` (C2.4; `GatewayError("resync", oldest=..., head=...)` when `after` is below `compacted_through`); `api.reads.current_counts(ctx: Context) -> dict`.
  - `api.reads.sse_event(event: dict) -> bytes` (`id: <seq>\nevent: <type>\ndata: <compact JSON>\n\n`); `api.reads.sse_frame(kind: str, data: dict) -> bytes` (no `id:`); `api.reads.routes(ctx) -> list[web.RouteDef]`: `GET /v1/sync`, `GET /v1/stream`, `POST /v1/presence` (204; CC-16).
  - `GET /v1/sync` also stores the device's reported `build` and `profile_expires` on its row (Task 37 checks them).

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_sync.py
import asyncio, json
from agent_inbox.model import blank_item
from agent_inbox.store import put_item, compact
from agent_inbox.pairing import revoke_device
from agent_inbox.api.app import build_app
from tests.helpers import run, client_for, signed, make_ctx, enrol

NOW = 1794090010

def add(ctx, n, positron=False):
    item = blank_item(f"qna:{n:012x}", "poll", "menu")
    item.update(since="2026-11-07T22:08:10.000Z", ask="Run the tests?", positron=positron, stream="rest")
    return put_item(ctx.db, item, float(NOW), ctx.tag_key)

def test_sync_pages_to_head_and_withholds_positron(tmp_path):
    ctx = make_ctx(tmp_path)
    add(ctx, 1); add(ctx, 2); add(ctx, 3, positron=True)
    d = enrol(ctx)                                   # two roster events, seq 4 and 5
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "GET", "/v1/sync", query="after=0&limit=2&audit_after=0&build=dev", keyid=d + ".sig", scalar=1, created=NOW)
            body = await r.json()
            assert (r.status, [e["seq"] for e in body["events"]], body["next"], body["head"], body["more"]) == (200, [1, 2], 2, 5, True)
            assert body["counts"]["unread"] == 3 and [x["device_id"] for x in body["roster"]] == [d]
            r = await signed(c, "GET", "/v1/sync", query="after=2&limit=500&audit_after=0&build=dev", keyid=d + ".sig", scalar=1, created=NOW)
            body = await r.json()
            assert (body["next"], body["more"]) == (5, False) and body["events"][0]["data"]["ask"] is None
            assert [e["type"] for e in body["events"]] == ["item", "roster", "roster"]
            assert body["server_time"] == "2026-11-07T22:20:10.000Z"
    run(go())

def test_too_old_cursor_gets_410(tmp_path):
    ctx = make_ctx(tmp_path)
    a = add(ctx, 1)
    put_item(ctx.db, {**a, "state": "answered", "stream": None}, float(NOW), ctx.tag_key)
    compact(ctx.db, NOW + 31 * 86400.0)              # compacted through seq 2
    d = enrol(ctx)                                   # seq 3 and 4
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "GET", "/v1/sync", query="after=0&limit=500&audit_after=0&build=dev", keyid=d + ".sig", scalar=1, created=NOW)
            body = await r.json()
            assert (r.status, body["error"]["code"]) == (410, "resync") and body["error"]["args"]["head"] == 4
    run(go())

def test_stream_replays_then_goes_live_and_closes_on_revoke(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx); ctx.keepalive_s = 0.2   # roster events 1 and 2
    add(ctx, 1)                                                          # seq 3
    async def frame(resp):
        lines = []
        while (line := (await resp.content.readline()).decode()) != "\n":
            lines.append(line.rstrip("\n"))
        return lines
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "GET", "/v1/stream", query="after=2", keyid=d + ".sig", scalar=1, created=NOW)
            assert r.headers["Content-Type"].startswith("text/event-stream")
            first = await frame(r)
            assert first[:2] == ["id: 3", "event: item"] and json.loads(first[2][6:])["seq"] == 3
            add(ctx, 2); ctx.bus.notify()                                # seq 4
            seen = [await frame(r) for _ in range(3)]
            assert ["id: 4", "event: item"] in [f[:2] for f in seen]
            assert any(f[0].startswith(": keepalive") or f[0] == "event: counts" for f in seen)
            revoke_device(ctx.db, d, "terminal", NOW); ctx.bus.close_device(d)
            await asyncio.wait_for(r.content.read(), 2)
            assert r.content.at_eof()
            r = await signed(c, "POST", "/v1/presence", body=b'{"foreground": true, "touched_at": "2026-11-07T22:20:09.000Z"}',
                             keyid=d + ".sig", scalar=1, created=NOW)
            assert r.status == 403
    run(go())

def test_presence(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", "/v1/presence", body=b'{"foreground": true, "touched_at": "2026-11-07T22:20:09.000Z"}',
                             keyid=d + ".sig", scalar=1, created=NOW)
            assert r.status == 204 and ctx.presence[d] == {"foreground": True, "touched_at": "2026-11-07T22:20:09.000Z"}
    run(go())
```

`tests/helpers.enrol(ctx, sig=1, roster=2) -> str` (added here: Task 12's `enrol`, moved from `test_app.py` into the helpers).

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_sync.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.bus'`.

- [ ] **Step 3: Implement the bus, the three calls and the engine's notify**

`/v1/stream` refuses a stale cursor with 410 before it starts; then it replays `events_after(after)` in pages of 500, then loops: `await ctx.bus.wait(ctx.keepalive_s)`, sends the new events, a `counts` frame when the counts changed, a `health` frame when `ctx.health()` changed, and a `: keepalive <ts>` comment when nothing was sent; it ends when `bus.is_closed(device)`. `Last-Event-ID` is ignored (C2.4). Validation: `limit` 1 to 500, `after` and `audit_after` non-negative integers, else 400 `malformed`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_sync.py tests/test_app.py -v`
Expected: 6 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/bus.py gateway/agent_inbox/api/reads.py gateway/agent_inbox/api/app.py gateway/agent_inbox/context.py gateway/agent_inbox/engine.py gateway/tests/helpers.py gateway/tests/test_app.py gateway/tests/test_sync.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: sync, server-sent events and presence"
```

### Task 28: Item reads, history, chat messages, the pane and the fleet

**Files:**
- Modify: `gateway/agent_inbox/api/reads.py`, `gateway/agent_inbox/store.py` (add `history_page`), `gateway/agent_inbox/context.py` (add `run: Callable = run_json`), `gateway/agent_inbox/limits.py` (add `ReadPacer` and `TokenBucket.wait_s`: §13.9's paced reads, C3.2), `gateway/agent_inbox/sources.py` (`capture_pane` and `session_call`, the engine's pane read shared with `GET /v1/sessions/{session_id}/pane`), `gateway/tests/helpers.py` (`make_ctx(..., with_fixture_fleet=True)`)
- Create: `gateway/tests/test_reads.py`

**Interfaces:**
- Consumes: Task 27's module; `store.get_item`, `items_by_ids`, `open_items`, `get_messages` (Task 5); `model.snapshot` (Task 2); `sanitize.strip_ansi`, `sanitize.sanitize` (Task 4); `readers.run.run_json` (Task 13); `readers.stewards.ready` (Task 16).
- Produces:
  - `store.history_page(db, since: float, q: str | None, limit: int, cursor: str | None) -> tuple[list[dict], str | None]` (items out of the stream with a `reason`, newest `reason.at` first; `q` matched case-insensitively against the whole stored item, Positron text included; the cursor an opaque base64url of `reason.at` and `id`).
  - The item reads, the history's pages and the pane are paced per device by one `limits.ReadPacer` in the routes' closure (C3.2's budgets: 30, 10 and 30 a minute, the pane never two within a second, one capture in flight).
  - Calls (C3.2): `GET /v1/items?state=open` (`{"items": [snapshot], "head"}`, read in one transaction); `GET /v1/items?ids=` (at most 50, the text set returned, `context` `null`); `GET /v1/items/{item_id}` (`{"item"}`, whole); `GET /v1/history` (`since` optional, `limit` 1 to 200, default 100; snapshots; read in a thread on a read-only connection of its own, `store.open_ro`, so that a search holds up no stream); `GET /v1/chats/{chat_id}/messages` (`before`, a message's seq placed by its `at`, `limit` 1 to 200; with text, newest first by `at`, ties by `seq`; CC-21); `GET /v1/sessions/{session_id}/pane` (`[agent_deck, "session", "output", "--pane", "--json", id]`, or `[agent_deck, "remote", <remote>, "session", "output", "--pane", "--json", id]` for a remote session; `content` through `strip_ansi` then `sanitize`; `{"session_id", "text", "captured_at", "lines"}`; 404 `not_found`, 503 `host_unreachable` with `args.host` for a host whose last listing failed or a capture that fails, 429 `rate_limited` beyond C3.2's pace or while the device's capture is in flight); `GET /v1/fleet` (CC-22: `{"fleet_rev", "at", "conductors"}`, `fleet_rev` from 1 at the start and one more whenever the conductors served change, each `{"name", "role", "session_id", "title", "host", "topic", "text_version", "text_ok", "answers_enabled", "running", "chat_id"}`, the stewards' files read through `ctx.sources.stewards()` (Task 25), `role` `director` for `director` and `steward` for a `*-steward`; each `title` passes through `sanitize.sanitize` first, §12.2 item 2, C0.4).

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_reads.py
from agent_inbox.model import blank_item
from agent_inbox.store import put_item
from agent_inbox.readers.run import RunResult
from agent_inbox.api.app import build_app
from tests.helpers import run, client_for, signed, make_ctx, enrol, fake_runner

NOW = 1794090010

def add(ctx, n, positron=False, state="open"):
    item = blank_item(f"qna:{n:012x}", "poll", "menu")
    item.update(since="2026-11-07T22:08:10.000Z", ask=f"Ship build {n}?", context="the whole context", positron=positron, state=state,
                stream="rest" if state == "open" else None,
                reason=None if state == "open" else {"code": "answered", "text": "Answered 1 · 9 s", "at": "2026-11-07T22:19:00.000Z"})
    return put_item(ctx.db, item, float(NOW), ctx.tag_key)

def get(c, d, path, query=""):
    return signed(c, "GET", path, query=query, keyid=d + ".sig", scalar=1, created=NOW)

def test_open_ids_and_one(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, 1); add(ctx, 2, positron=True); add(ctx, 3, state="answered")
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(c, d, "/v1/items", "state=open")).json()
            assert [i["id"] for i in body["items"]] == ["qna:000000000001", "qna:000000000002"] and body["head"] == 5
            assert body["items"][1]["withheld"] and body["items"][1]["ask"] is None and body["items"][0]["context"] is None
            body = await (await get(c, d, "/v1/items", "ids=qna:000000000002")).json()
            assert body["items"][0]["ask"] == "Ship build 2?" and body["items"][0]["withheld"] is False and body["items"][0]["context"] is None
            body = await (await get(c, d, "/v1/items/qna:000000000002")).json()
            assert body["item"]["context"] == "the whole context"
            r = await get(c, d, "/v1/items/qna:00000000000f")
            assert (r.status, (await r.json())["error"]["code"]) == (404, "not_found")
    run(go())

def test_history_searches_positron_text_but_withholds_it(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, 4, positron=True, state="answered"); add(ctx, 5, state="answered")
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(c, d, "/v1/history", "since=2026-11-07T00:00:00.000Z&q=build%204&limit=100")).json()
            assert [i["id"] for i in body["items"]] == ["qna:000000000004"] and body["items"][0]["ask"] is None
    run(go())

def test_pane_is_masked_and_paced(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    calls = []
    ctx.run = fake_runner({("session", "output"): {"success": True, "role": "pane",
        "content": "\x1b[1mBuild\x1b[0m ghp_" + "A1b2C3d4" * 5 + "\nline 2"}}, calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(c, d, "/v1/sessions/0a1b2c3d-1794000000/pane")).json()
            assert body["text"] == "Build ghp_⟨masked 44⟩C3d4\nline 2" and body["lines"] == 2
            assert calls[0][0][1:] == ["session", "output", "--pane", "--json", "0a1b2c3d-1794000000"]
            r = await get(c, d, "/v1/sessions/0a1b2c3d-1794000000/pane")
            assert (r.status, (await r.json())["error"]["code"]) == (429, "rate_limited")
            r = await get(c, d, "/v1/sessions/ffffffff-1794000000/pane")
            assert (await r.json())["error"]["code"] == "not_found"
    run(go())

def test_fleet_lists_conductors(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(c, d, "/v1/fleet")).json()
            (nix,) = [x for x in body["conductors"] if x["name"] == "nix-steward"]
            assert (nix["role"], nix["answers_enabled"], nix["text_version"], nix["chat_id"]) == (
                "steward", True, 1, "chat:5e6f7a8b-1794003600")
    run(go())
```

`make_ctx(..., with_fixture_fleet=True)` (extended here) gives the context a `Catalog` loaded from `catalog_list.json` and `conductor_status.json`, copies `tests/fixtures/conductor` into the test's directory and points `conductor_dir` at the copy, so that no test writes into the fixtures; Task 28 also adds `run: Callable = run_json` to the context, the subprocess runner every call path uses.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_reads.py -v`
Expected: FAIL: the calls answer 404 (routes not mounted).

- [ ] **Step 3: Implement the reads**

The pane call looks the session up in `ctx.catalog` first (404, then 503 for a session on an unreachable host, before any subprocess), then paces the device (429). `captured_at` is the gateway's clock at the capture. The text set is served only by `GET /v1/items/{id}`, `GET /v1/items?ids=`, the chat messages and the pane (C1.6); every other read serves `snapshot(item)`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_reads.py -v`
Expected: 4 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/api/reads.py gateway/agent_inbox/store.py gateway/agent_inbox/context.py gateway/tests/helpers.py gateway/tests/test_reads.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: item reads, history, chat messages, the pane and the conductors"
```

## Phase G: writes and executors

### Task 29: The persisted undo hold

**Files:**
- Create: `gateway/agent_inbox/holds.py`, `gateway/agent_inbox/appliers.py`, `gateway/agent_inbox/api/writes.py`, `gateway/tests/test_holds.py`
- Modify: `gateway/agent_inbox/context.py` (add `holds: Holds | None = None`), `gateway/agent_inbox/api/app.py` (mount `api.writes.routes`), `gateway/tests/helpers.py`

**Interfaces:**
- Consumes: `store` (Task 5); `lifecycle.reopen`, `close` (Task 24); `vocab.GatewayError`, `RECEIPTS`, `already_answered_line` (Task 3); `pairing.roster` (Task 10); `engine.Engine.listeners` (Task 25).
- Produces:
  - `holds.Holds(ctx: Context)`: `place(device_id: str, op: str, target: str, hold_ms: int, now: float, *, answer_id: str | None = None, targets: list[str] | None = None, request_sig: dict | None = None, note: str | None = None, prior_state: dict | None = None) -> dict` (C2.3's Hold; `invalid_hold` outside 0 to 10,000; one `hold` event; `note` is what the write carries that no other column holds, the Mark read's reason or the D-n undo's decision, which its applier reads from the hold, and `prior_state` the state and reason of each item the write takes `held`, which an undo, a drop or a restart gives back); `cancel(hold_id: str, device_id: str, now: float) -> dict` (`hold_not_found` for an unknown hold or another device's; `hold_applied` once applied; cancelling twice answers the same body); `drop_for_target(target: str, winner: dict | None, now: float) -> list[dict]`; `drop_pending_at_start(now: float) -> int`; `async tick(now: float) -> list[dict]` (applies every hold now due, in due order); `async run(stop: asyncio.Event)`.
  - On cancel and drop the target returns to the stream (`reopen`; after a restart with reason `not_sent_restart`) only while its state is still `held`, so an item the engine has already closed stays closed; and the answer's receipt (the `answers` row) becomes `cancelled` or `dropped` with code `resolved`, `restart`, `revoked` (a hold whose device the roster no longer holds active when it falls due) or `not_sent` (one that falls due while the kill switch or the breaker stands, whose op has no applier, or whose applier sent nothing), C11.2. A drop's reason text is `Not sent: ` and `already_answered_line(winner, device_names, ctx.cfg.tz, **args)` (called directly; `device_names` from `pairing.roster`, `args` the winner's `default` and the item's `positron` flag) with its first letter lowered and its final period dropped (`Not sent: already answered in the pane (B)`); a `None` winner, or one with no C11.1 line, drops as `Not sent`.
  - `appliers.HOLD_APPLIERS: dict[str, Applier]` (each held op's effect, filled by Tasks 31 to 35, in a domain module so that `holds.py` imports no web module); `appliers.Applier(apply, on_drop=None, drop_when_resolved=True, holds_target=True)`: `apply(ctx, hold)` is awaited when the hold falls due and returns `None`, or `appliers.NotSent(text)` when it sent nothing, and the hold is then dropped `not_sent` after `applied`; `on_drop(ctx, hold)`, when set, is told of a hold that ends without taking effect, cancelled, dropped or dropped at a restart, in the transaction that ends it (Task 34's message settles its delivery there); `drop_when_resolved` false keeps the hold of an op whose applier passes over each item that left it, a batch of notices read, when its target resolves; `holds_target` false marks an op whose hold holds no item out of the stream (More, Drop, Digest, D-n undo, a chat message, an unread), so that its cancel, its drop or a failure of its applier leaves every item it names as it finds it. `appliers.apply_hold(ctx: Context, hold: dict) -> Awaitable[NotSent | None]`, `appliers.holds_target(op: str) -> bool` and `appliers.on_drop(ctx: Context, hold: dict) -> None`; `api.writes.routes(ctx) -> list[web.RouteDef]` with `DELETE /v1/holds/{hold_id}` (C3.3).
  - `holds.Holds.attach(engine: Engine) -> None` registers on `engine.listeners` a callable that runs `drop_for_target(item_id, winner, ctx.clock.now())`: a listener carries no time, so `attach` adds the clock's now; `tests/helpers.make_ctx` now also sets `ctx.holds = Holds(ctx)`.

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_holds.py
import pytest
from agent_inbox.holds import Holds
from agent_inbox.appliers import HOLD_APPLIERS, Applier
from agent_inbox.api.app import build_app
from agent_inbox.model import blank_item
from agent_inbox.store import put_item, get_item, events_after
from agent_inbox.vocab import GatewayError
from tests.helpers import run, client_for, signed, make_ctx, enrol

T0 = 1794090010.0

def held_item(ctx):
    item = blank_item("qna:2b3b5c56de32", "poll", "menu")
    item.update(since="2026-11-07T22:08:10.000Z", state="held", stream=None)
    return put_item(ctx.db, item, T0, ctx.tag_key)

def active(ctx, device_id):
    ctx.db.execute("INSERT INTO devices (device_id, name, platform, key_storage, state, awaiting, sig_key, roster_key, "
                   "created_at, paired_at) VALUES (?, 'iPhone', 'ios', 'secure-enclave', 'active', '[]', ?, ?, ?, ?)",
                   (device_id, b"sig:" + device_id.encode(), b"roster:" + device_id.encode(), T0, T0))

def test_place_cancel_and_apply(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path); held_item(ctx)
    applied = []
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(lambda c, hold: applied.append(hold["hold_id"]) or _done()))
    active(ctx, "7c1e2b9a40d3")
    holds = Holds(ctx)
    h = holds.place("7c1e2b9a40d3", "answer", "qna:2b3b5c56de32", 3000, T0)
    assert (h["state"], h["due_at"], h["op"]) == ("held", "2026-11-07T22:20:13.000Z", "answer")
    with pytest.raises(GatewayError) as e:
        holds.cancel(h["hold_id"], "aaaaaaaaaaaa", T0 + 1)
    assert e.value.code == "hold_not_found"
    assert holds.cancel(h["hold_id"], "7c1e2b9a40d3", T0 + 1)["state"] == "cancelled"
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "open"
    h2 = holds.place("7c1e2b9a40d3", "answer", "qna:2b3b5c56de32", 0, T0 + 2)
    assert [x["hold_id"] for x in run(holds.tick(T0 + 2))] == [h2["hold_id"]] and applied == [h2["hold_id"]]
    with pytest.raises(GatewayError) as e:
        holds.cancel(h2["hold_id"], "7c1e2b9a40d3", T0 + 3)
    assert e.value.code == "hold_applied"
    with pytest.raises(GatewayError) as e:
        holds.place("7c1e2b9a40d3", "answer", "qna:2b3b5c56de32", 10001, T0)
    assert e.value.code == "invalid_hold"
    assert [ev["type"] for ev in events_after(ctx.db, 0, 50)].count("hold") == 4

async def _done():
    return None

def test_drops(tmp_path):
    ctx = make_ctx(tmp_path); held_item(ctx)
    holds = Holds(ctx)
    h = holds.place("7c1e2b9a40d3", "answer", "qna:2b3b5c56de32", 3000, T0)
    (dropped,) = holds.drop_for_target("qna:2b3b5c56de32", {"by": "pane", "choice": "B"}, T0 + 1)
    assert dropped["reason"]["text"] == "Not sent: already answered in the pane (B)"
    held_item(ctx)
    holds.place("7c1e2b9a40d3", "answer", "qna:2b3b5c56de32", 3000, T0 + 2)
    assert holds.drop_pending_at_start(T0 + 3) == 1
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["state"], item["reason"]["text"]) == ("open", "Not sent: gateway restarted")

def test_delete_call(tmp_path):
    ctx = make_ctx(tmp_path); held_item(ctx); d = enrol(ctx)
    ctx.holds = Holds(ctx)
    h = ctx.holds.place(d, "answer", "qna:2b3b5c56de32", 3000, T0)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "DELETE", f"/v1/holds/{h['hold_id']}", keyid=d + ".sig", scalar=1, created=int(T0))
            assert (r.status, await r.json()) == (200, {"hold_id": h["hold_id"], "state": "cancelled", "op": "answer",
                                                         "target": "qna:2b3b5c56de32"})
    run(go())
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_holds.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.holds'`.

- [ ] **Step 3: Implement the holds and the DELETE call**

A hold's state moves `held` to `applied`, `cancelled` or `dropped` by one conditional `UPDATE ... WHERE hold_id=? AND state='held'`, so a cancel and the due-time loop never both win. `tick` marks a hold `applied` before it awaits its applier; an applier's exception is logged by class name and becomes the item's `uncertain` receipt, never a retry.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_holds.py -v`
Expected: 3 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/holds.py gateway/agent_inbox/api/writes.py gateway/agent_inbox/api/app.py gateway/agent_inbox/context.py gateway/tests/helpers.py gateway/tests/test_holds.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: the persisted undo hold"
```

### Task 30: Per-session locks and the router executor (R1)

**Ruling S2130-05:** `send_router_answer` passes `copy_dir = routercopy.current(ctx.db, ctx.cfg).dir` to `call_launcher` (C8.7), and a `None` copy is refused `router_drift` with nothing called; Task 30's `make_ctx` stub also records an approved `CopyInfo` in `meta.router_copy`, in `routercopy`'s own format, so `current()` returns it. Task 33's `discussion-submit` takes its copy the same way.

**Files:**
- Create: `gateway/agent_inbox/executors/__init__.py`, `gateway/agent_inbox/executors/locks.py`, `gateway/agent_inbox/executors/router.py`, `gateway/agent_inbox/receipts.py` (the one set of receipt helpers that the holds, the router executor and the engine's withdrawal share: `new_receipt`, `line_receipt`, `holds_answer`, `with_receipt`, `record_receipt`), `gateway/tests/test_receipts.py`, `gateway/tests/test_router_executor.py`
- Modify: `gateway/agent_inbox/context.py` (add `locks: SessionLocks = field(default_factory=SessionLocks)` and `read_row: Callable[[str], RouterRow | None] | None = None`), `gateway/agent_inbox/withdrawal.py` (Task 26 rule 1's `app:` rows call `settle_from_row`, its receipts through `receipts.py`), `gateway/agent_inbox/holds.py` (its receipts through `receipts.py`), `gateway/tests/helpers.py` (the copy stub and `read_row` in `make_ctx`)

**Interfaces:**
- Consumes: `launch.call_launcher`, `launch.data_dir` (Task 17); `routercopy.CopyGuard`, `current` (Task 18); `readers.routerstore.read_row` (Task 14); `lifecycle.close` (Task 24); `limits.Switches.note_refusal` (Task 11); `audit.append_audit` (Task 6); `vocab.RECEIPTS` (Task 3).
- Produces:
  - `locks.SessionLocks` with `lock(session_id: str) -> asyncio.Lock` (one answer at a time per session, shared by every executor).
  - `router.r1_payload(item: dict, choice: str, device_id: str, path: str, answer_id: str, signature: dict) -> dict` (C8.2's stdin; `expected_label` is the chosen option's `label` exactly as served).
  - `router.OUTCOMES: dict[tuple[str, str | None], tuple[str, str]]` (C8.2's table: `(status, reason)` to `(receipt state, item state)`).
  - `async router.send_router_answer(ctx: Context, item: dict, answer: dict) -> dict` (the receipt; it updates the item, the `answers` row and the audit; it never calls R1 twice except once after `publishing`, and never after a call that may have pressed a key).
  - `router.settle_from_row(row: RouterRow, now: float, called_at: float | None, *, launcher_dead: bool) -> tuple[str, str | None] | None` (C8.2's last row, written once: a row still `pending` is `refused` only when `launcher_dead`, the launcher that ran R1 for the answer having exited, or been killed and reaped at its timeout, so that no key was or will be pressed, and otherwise `uncertain`, as is a row still `publishing` without `launcher_dead`, since a stopped gateway's launcher may outlive it and claim the row yet; a row with an `app:` reply whose status has settled maps through `OUTCOMES`; `submitting` with one is `uncertain` 90 s after `called_at`, at once when `called_at` is `None`; `resolved_elsewhere` after an `app:` claim is `uncertain`, the item following the row; else `None`). Its timeout path (`launcher_dead` true), Task 26 rule 1's `app:` rows (`withdrawal.py`, changed here to call it) and Task 38's startup (`launcher_dead` false) call it, so no second copy of the mapping exists.

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_router_executor.py
import json
from pathlib import Path
import pytest
from agent_inbox.executors.router import r1_payload, send_router_answer
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.readers.run import RunResult
from agent_inbox.store import put_item, get_item
from tests.helpers import run, make_ctx, fake_runner, router_row

FIX = Path(__file__).parent / "fixtures"
SIG = {"keyid": "7c1e2b9a40d3.sig", "signature_input": "inbox=(...)", "signature": "inbox=:x:", "content_digest": "sha-256=:y:"}
ANSWER = {"answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "choice": "1", "device_id": "7c1e2b9a40d3", "path": "screen", "signature": SIG}

def d1(ctx):
    item = json.loads((FIX / "item_d1.json").read_text())
    item.update(seq=0, rev=0, display_digest="", tag="", state="sending", stream=None)
    return put_item(ctx.db, item, 1794090010.0, ctx.tag_key)

def test_payload_is_c8_2():
    item = json.loads((FIX / "item_d1.json").read_text())
    assert r1_payload(item, "1", "7c1e2b9a40d3", "screen", ANSWER["answer_id"], SIG) == {
        "principal": "app", "question_id": "2b3b5c56de32", "text": "1", "expected_label": "File (2) only",
        "message": "app:7c1e2b9a40d3:screen:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "signature": SIG}

@pytest.mark.parametrize("status,reason,receipt,state", [
    ("recorded", None, "recorded", "answered"),
    ("awaiting_confirmation", None, "awaiting_confirmation", "awaiting_confirmation"),
    ("unconfirmed", None, "unconfirmed", "uncertain"),
    ("refused", "changed", "refused", "refused"),
    ("refused", "label_mismatch", "refused", "refused"),
    ("refused", "session_changed", "refused", "refused")])
def test_outcomes(tmp_path, status, reason, receipt, state):
    ctx = make_ctx(tmp_path); item = d1(ctx)
    ctx.run = fake_runner({"router": {"handled": True, "status": status, "reason": reason, "row_status": status,
                                      "winner": None, "replayed": False, "enter_sent": status != "refused", "response": ""}}, [])
    got = run(send_router_answer(ctx, item, ANSWER))
    after = get_item(ctx.db, item["id"])
    assert (got["state"], after["state"]) == (receipt, state)
    if reason == "label_mismatch":
        assert after["marks"]["needs_pane"] == "Labels differ: answer in the pane"
    if reason == "session_changed":
        assert after["marks"]["rereading"] is True

def test_publishing_waits_then_calls_once_more(tmp_path):
    ctx = make_ctx(tmp_path); item = d1(ctx); calls = []
    replies = iter([{"handled": True, "status": "refused", "reason": "publishing"}, {"handled": True, "status": "recorded", "reason": None}])
    async def fake(argv, **kw):
        calls.append(argv)
        return RunResult(0, next(replies), 1, "0" * 64, False)
    ctx.run = fake
    ctx.read_row = lambda qid: RouterRow(**router_row(status="pending"))
    assert run(send_router_answer(ctx, item, ANSWER))["state"] == "recorded" and len(calls) == 2

@pytest.mark.parametrize("row_status,reply,receipt", [
    ("submitting", "app:7c1e2b9a40d3:screen:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "uncertain"), ("pending", None, "refused")])
def test_timeout_settles_from_the_row_without_retry(tmp_path, row_status, reply, receipt):
    ctx = make_ctx(tmp_path); item = d1(ctx); calls = []
    async def fake(argv, **kw):
        calls.append(argv)
        return RunResult(None, None, 0, "0" * 64, True)
    ctx.run = fake
    ctx.read_row = lambda qid: RouterRow(**router_row(status=row_status, reply=reply))
    assert run(send_router_answer(ctx, item, ANSWER))["state"] == receipt and len(calls) == 1
```

`make_ctx` gives the context an approved router copy stub, defined whole: `ctx.copy.check_files(now) -> True`, `async ctx.copy.check_stores(now) -> []` with no subprocess, and `ctx.copy.status() -> dict`, C10.1's `router_copy` with `drift` false and zero counts, none of them calling a runner, so that Task 36's snapshot test and Task 38's startup test (every `ctx.run` raises) pass with no edit to `helpers.py`; and `ctx.read_row = lambda qid: read_row(<router store>, qid)`. Task 30 adds `read_row: Callable[[str], RouterRow | None] | None = None` to the context.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_router_executor.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.executors'`.

- [ ] **Step 3: Implement the locks and the router executor**

Under `ctx.locks.lock(session_id)`: `ctx.copy.check_files(now)` (a failure is receipt `refused` with code `router_drift`, `Answers paused on router until you approve the refresh`, nothing called); the launcher's `router` subcommand with a 90 s timeout; for `refused`/`publishing`, `ctx.read_row` every 5 s for up to 60 s, then one more call only if the row reads `pending`, else receipt `refused` with code `not_sent` (`Not sent`); for an `error`, a non-zero exit or a timeout, `ctx.read_row` and `settle_from_row` settle it (`submitting` with our reply is `uncertain`; `pending` is `refused` with code `not_sent`, `Not sent`; anything else follows the row). The receipt's text comes from `RECEIPTS`; the item's `answer.receipt` and the `answers` row take it; refusals with `changed`, `session_changed`, `label_mismatch`, `not_pending` or `claimed` call `ctx.switches.note_refusal(session_id, now)`; `invalid_choice`, `custom_choice`, `bad_request` and `not_found` are receipt `refused` with code `not_sent`, their reason going only to the log as `router.bug` (C8.2). The audit gets `router-call` with the question id, status, reason and `replayed`, never text.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_router_executor.py -v`
Expected: 10 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/executors/__init__.py gateway/agent_inbox/executors/locks.py gateway/agent_inbox/executors/router.py gateway/agent_inbox/context.py gateway/agent_inbox/engine.py gateway/tests/helpers.py gateway/tests/test_router_executor.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: the router executor, R1 through the approved copy"
```

### Task 31: The answer call

**Files:**
- Modify: `gateway/agent_inbox/api/writes.py`, `gateway/agent_inbox/readers/catalog.py` (add `Catalog.set_hosts`), `gateway/tests/helpers.py` (`enrol` enrols a second device, approved by the first), `gateway/tests/test_holds.py`, `gateway/tests/test_reads.py` and `gateway/tests/test_sync.py` (their second devices enrolled by that `enrol`)
- Create: `gateway/tests/test_answer.py`

**Interfaces:**
- Consumes: Tasks 11, 24, 29 and 30; `ids.UUID4` (Task 2); `sanitize.outbound` (Task 4).
- Produces: `POST /v1/items/{item_id}/answer` (C3.3); `api.writes.binding_sha256(*parts: object) -> str` (SHA-256 of the canonical JSON of the binding tuple, CC-18); `HOLD_APPLIERS["answer"]` (sets the item `sending`, then calls `send_router_answer` for a `qna:` item and `send_steward_answer` (Task 35) for an `stq:` item).

The checks, in this order (§12.7 3 to 8, with the device's rate taken last so that a refused request spends no token): the body's shape (`malformed`: lowercase UUID v4 `answer_id`, `path` in `screen`, `swipe`, `keyboard`, `outbox` a boolean; `hold_ms` outside 0 to 10,000 is 422 `invalid_hold`); `writes_disabled`; `breaker_tripped`; `router_drift` (`qna:` items); `target_paused`; `host_unreachable`; idempotency (a bound `answer_id` from this device replays with `replayed: true` when `binding_sha256(item_id, choice, condition, display_digest, path)` matches, else 422 `idempotency_mismatch`); the item: `not_found`; held, sending or decided is 409 `already_answered` with `winner` (from the holding answer, the router's reply or DECISIONS.md); a kind other than poll or yes/no is `not_answerable`; `marks.needs_pane` is `labels_differ` (409) when it is the labels line, else `needs_pane`; an `stq:` item of a steward that is not ready is `steward_not_ready`; the digest (`item_changed`, which also counts toward the breaker); the choice (`invalid_choice`, `choice_needs_pane`, `condition_not_allowed`, a condition through `outbound(limit=300)` that must hold no LF: one that still holds an LF is 400 `malformed`, C0.6, since C3.3 makes the condition one line and C11.1 has no line for more); the path (`risky_path`, `risky_outbox`); then `take_typed` (`device_rate`). Accepted: an `answers` row, a hold (op `answer`), the item `held` with its `answer` (receipt `held`, text `Answered {key} · {title} · Undo`, or `Answered {key} · Undo` for a Positron item, since C1.6 withholds `asker.title` from every stored or pushed form, as C1.5 drops `{default}`: the 202, the `answers` row and the item's `answer.receipt` all carry that text, and the app's strip keeps the title only in memory), and an audit record `answer` with the device, the answer id, the item, the path, the verdict and the three signature headers whole; 202 with C3.1's body and `receipt`.

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_answer.py
import json
from pathlib import Path
import pytest
from agent_inbox.api.app import build_app
from agent_inbox.store import put_item, get_item
from agent_inbox.model import blank_item, option
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.engine import Engine
from tests.fakes import FakeSources
from tests.helpers import run, client_for, signed, make_ctx, enrol, fake_runner, router_row

FIX = Path(__file__).parent / "fixtures"
NOW = 1794090010
D1 = "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a"
RECORDED = {"router": {"handled": True, "status": "recorded", "reason": None, "row_status": "recorded",
                       "winner": None, "replayed": False, "enter_sent": True, "response": ""}}

def setup(tmp_path, **changes):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    item = json.loads((FIX / "item_d1.json").read_text())
    item.update(seq=0, rev=0, display_digest="", tag="", **changes)
    put_item(ctx.db, item, float(NOW), ctx.tag_key)
    ctx.calls = []
    ctx.run = fake_runner(RECORDED, ctx.calls)
    return ctx, enrol(ctx), enrol(ctx, sig=4, roster=5)

def body(**kw):
    b = {"answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "choice": "1", "condition": None, "display_digest": D1,
         "given_at": "2026-11-07T22:20:05.123Z", "hold_ms": 3000, "outbox": False, "path": "screen"}
    return json.dumps({**b, **kw}).encode()

def post(c, d, scalar=1, **kw):
    return signed(c, "POST", "/v1/items/qna:2b3b5c56de32/answer", body=body(**kw), keyid=d + ".sig", scalar=scalar, created=NOW)

def routed(ctx):
    return [c for c in ctx.calls if c[0][-1] == "router"]

def test_accept_hold_then_router(tmp_path):
    ctx, d, _ = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d)
            got = await r.json()
            assert (r.status, got["op"], got["replayed"], got["receipt"]["state"]) == (202, "answer", False, "held")
            assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "held"
            again = await (await post(c, d)).json()
            assert again["replayed"] is True and again["hold_id"] == got["hold_id"]
            r = await post(c, d, choice="2")
            assert (r.status, (await r.json())["error"]["code"]) == (422, "idempotency_mismatch")
            await ctx.holds.tick(NOW + 4)
            assert len(routed(ctx)) == 1 and get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "answered"
    run(go())

@pytest.mark.parametrize("kw,status,code", [
    ({"answer_id": "0F8E5A52-3C1D-4B8E-9A77-5D2C8E1F6B10"}, 400, "malformed"),
    ({"display_digest": "0" * 64}, 409, "item_changed"),
    ({"choice": "9"}, 422, "invalid_choice"),
    ({"condition": "only on hera"}, 422, "condition_not_allowed"),
    ({"hold_ms": 10001}, 422, "invalid_hold")])
def test_refusals(tmp_path, kw, status, code):
    ctx, d, _ = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d, **kw)
            assert (r.status, (await r.json())["error"]["code"]) == (status, code)
    run(go())

def test_risky_paths_and_switches(tmp_path):
    ctx, d, _ = setup(tmp_path, risk={"level": "protected", "rule": "vocab:push", "context_word": None})
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await (await post(c, d, path="swipe")).json())["error"]["code"] == "risky_path"
            assert (await (await post(c, d, outbox=True)).json())["error"]["code"] == "risky_outbox"
            ctx.cfg.kill_switch_path.write_text("")
            r = await post(c, d)
            assert (r.status, (await r.json())["error"]["code"]) == (503, "writes_disabled")
    run(go())

def test_hold_dropped_when_router_row_leaves_pending(tmp_path):
    ctx, d, _ = setup(tmp_path)
    discord = RouterRow(**router_row(status="recorded", reply="1435990000000000000", choice=2))
    engine = Engine(ctx, FakeSources(now=NOW + 1, router_rows=[discord], stewards={}))
    ctx.holds.attach(engine)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post(c, d)).status == 202
            await engine.tick()                          # the Discord answer lands inside the hold
            await ctx.holds.tick(NOW + 4)
            assert routed(ctx) == []
            got = await (await post(c, d)).json()
            assert got["receipt"]["state"] == "dropped" and got["receipt"]["text"] == "Not sent: already answered on Discord: 2"
    run(go())

def test_second_device_inside_hold_gets_409_with_winner(tmp_path):
    ctx, d, ipad = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post(c, d)).status == 202
            r = await post(c, ipad, scalar=4, answer_id="1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", choice="2")
            got = await r.json()
            assert (r.status, got["error"]["code"], got["winner"]["by"], got["winner"]["device_id"]) == (409, "already_answered", "app", d)
            assert got["error"]["reason"] == "Already answered on iPhone: 1."
            assert set(got["winner"]) == {"by", "device_id", "via", "choice", "at"} and got["winner"]["at"] == "2026-11-07T22:20:05.123Z"
            await ctx.holds.tick(NOW + 4)
            assert len(routed(ctx)) == 1
    run(go())

def test_answer_refused_on_unreachable_host(tmp_path):
    ctx, d, _ = setup(tmp_path, asker={**json.loads((FIX / "item_d1.json").read_text())["asker"], "host": "clio"})
    ctx.catalog.set_hosts({"hera": HostState(True, 0.0, NOW), "clio": HostState(False, NOW - 600, None)})
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d)
            got = await r.json()
            assert (r.status, got["error"]["code"], got["error"]["args"]["host"]) == (503, "host_unreachable", "clio")
    run(go())

def test_permission_dialog_needs_the_pane(tmp_path):
    three = [option("1", "Yes"), option("2", "Yes, and don't ask again for git push commands"), option("3", "No")]
    ctx, d, _ = setup(tmp_path, source="permission", kind="yesno", options=three,
                      command={"text": "git push origin main", "warning": None, "clipped": False},
                      marks={"needs_pane": "Answer in the pane", "still_open": False, "reread_at": None,
                             "rereading": False, "returned": False})
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d)
            assert (r.status, (await r.json())["error"]["code"]) == (422, "needs_pane") and routed(ctx) == []
    run(go())

def test_condition_with_a_line_break_is_malformed(tmp_path):
    ctx, d, _ = setup(tmp_path)
    stq = blank_item("stq:nix-steward:nix-4", "poll", "steward")
    stq.update(since="2026-11-07T22:10:00.000Z", stream="rest", ask="pin nixpkgs to 24.11",
               options=[option("A", "pin"), option("B", "follow unstable")])
    stq["asker"].update(session_id="5e6f7a8b-1794003600", title="nix-steward", steward="nix-steward", conductor="nix-steward")
    stq["native"].update(steward="nix-steward", q_id="nix-4")
    digest = put_item(ctx.db, stq, float(NOW), ctx.tag_key)["display_digest"]    # the fixture's nix-steward is ready
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", "/v1/items/stq:nix-steward:nix-4/answer", keyid=d + ".sig", scalar=1, created=NOW,
                             body=body(choice="A", condition="only if CI passes\nand on hera", display_digest=digest))
            assert (r.status, (await r.json())["error"]["code"]) == (400, "malformed")
    run(go())

def test_positron_receipt_leaves_out_the_title(tmp_path):
    ctx, d, _ = setup(tmp_path, positron=True)
    async def go():
        async with client_for(build_app(ctx)) as c:
            got = await (await post(c, d)).json()
            assert got["receipt"]["text"] == "Answered 1 · Undo"
            assert get_item(ctx.db, "qna:2b3b5c56de32")["answer"]["receipt"]["text"] == "Answered 1 · Undo"
            assert "ares-pipeline" not in ctx.db.execute("SELECT receipt FROM answers").fetchone()[0]
    run(go())
```

`Catalog.set_hosts(hosts: dict[str, HostState]) -> None` is a test seam added here; `enrol(ctx, sig=4, roster=5)` enrols a second device named `iPad` (approved by the first, as C6.4 requires).

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_answer.py -v`
Expected: FAIL: the answer call answers 404.

- [ ] **Step 3: Implement the answer call and its applier**

As specified above. Every 409 `already_answered` `winner` carries C3.1's five keys, `at` never `null`: the holding or sending answer's `given_at`, else the decided item's `reason.at`; `choice` from that answer, the router row's `submissions` choice or the DECISIONS.md letter, else `null`. For a held item it comes from its pending answer (`{"by": "app", "device_id", "via": None, "choice", "at"}`), and its line names the device by the roster's name. The 409 passes the item's `default` and its `positron` flag as `GatewayError` args, which `already_answered_line` takes (C11.1, C11.0).

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_answer.py -v`
Expected: 13 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/api/writes.py gateway/agent_inbox/readers/catalog.py gateway/tests/helpers.py gateway/tests/test_answer.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: the answer call with the fail-closed checks and the hold"
```

### Task 32: The steward grammar, and Read, Not a question, Reply and Chat on an item

**Files:**
- Create: `gateway/agent_inbox/grammar.py`, `gateway/tests/test_grammar.py`, `gateway/tests/test_item_writes.py`
- Modify: `gateway/agent_inbox/api/writes.py`, `gateway/agent_inbox/cli.py` (add `noise`), `gateway/agent_inbox/appliers.py` (`Applier.drop_when_resolved`, false for `read-batch`, whose applier passes over each item that left it), `gateway/agent_inbox/holds.py` (`drop_for_target` leaves such a hold when its target resolves; a Mark read that takes no effect gives its item back as it was), `gateway/tests/test_answer.py`, `gateway/tests/test_holds.py`

**Interfaces:**
- Consumes: Tasks 24, 29, 31; `vocab.CONTROL_EFFECTS`, `vocab.line`, `vocab.GatewayError` (Task 3).
- Produces:
  - `grammar.ANSWER_PATTERNS: tuple[re.Pattern, ...]` (C8.6's three answer patterns, case-insensitive) and `grammar.CONTROLS: tuple[str, ...]` (`channel`, `purpose`, `members`, `add`, `drop`, `pause`, `resume`, `close`, `undo`); both are applied to every line of a text, since the steward takes its grammar wherever it is typed (`steward/CLAUDE.md:296`).
  - `grammar.control_of(line: str) -> tuple[str, dict] | None` (the control and its arguments: `drop <name>` gives `("drop", {"name": ...})`, `D-<n> undo` gives `("undo", {"n": ...})`; `<q-id> drop` is an answer, not a control).
  - `grammar.check_steward_text(text: str, confirm: str | None, *, steward: str, topic: str | None, tz: str) -> None` (422 `use_answer_bar` when a line is in the answer grammar; 422 `confirm_control` with `args.control` and `args.effect` (C11.6) when a line is a control that `confirm` does not name).
  - `POST /v1/items/{item_id}/read` (`{"read": true, "reason": "read" | "noise", "hold_ms"}` or `{"read": false, "reason": null, "hold_ms"}`; a `chat:` item gets 422 `use_done`; unread applies only to `marked_read` items, else 422 `not_answerable`); after the hold, `lifecycle.mark_read` and `store.set_return_at`, and for `noise` a `noise` row with the page's dedupe key and location.
  - `POST /v1/items/read` (`{"ids", "hold_ms"}`; at most 200; any non-notice refuses the whole call, 422 `notices_only`; one hold, op `read-batch`, `targets` the ids).
  - `POST /v1/items/{item_id}/reply` (`{"message_id", "text", "display_digest", "hold_ms"}`): text with a line in the answer grammar is 422 `use_answer_bar`; every other reply is 422 `not_answerable` in slice 1 (C3.3).
  - `POST /v1/items/{item_id}/chat` (`{}`): an `stq:` item opens its steward's conductor chat (made with `shape_conductor_chat` when absent); an item whose session has a discussion chat answers with that chat; anything else is 422 `chat_unavailable`; 200 `{"chat_id", "created"}`.
  - `agent-inbox noise [--json] [--since TIMESTAMP]` prints the noise reports (item id, dedupe key, location, time), read-only, for the director (§6.10).

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_grammar.py
import pytest
from agent_inbox.grammar import check_steward_text
from agent_inbox.vocab import GatewayError

def refusal(text, confirm=None):
    with pytest.raises(GatewayError) as e:
        check_steward_text(text, confirm, steward="nix-steward", topic="nix-config", tz="America/Los_Angeles")
    return e.value.code, e.value.args_

@pytest.mark.parametrize("text", ["nix-4 a", "nix-4 B only if CI passes", "nix-4 more", "nix-4 drop", "digest",
                                  "rate nix-4 useful", "rate D-3 noise", "Sounds good.\nnix-4 a"])
def test_answer_grammar_on_any_line(text):
    assert refusal(text)[0] == "use_answer_bar"

@pytest.mark.parametrize("text,control,effect", [("pause", "pause", "pause nix-steward: it stops nudging and offering"),
    ("drop pi", "drop", "drop pi from the topic and orphan its items"), ("D-3 undo", "undo", "undo decision D-3"),
    ("Thanks.\nclose", "close", "close the topic +nix-config")])
def test_controls_need_confirmation(text, control, effect):
    assert refusal(text) == ("confirm_control", {"control": control, "effect": effect})
    check_steward_text(text, control, steward="nix-steward", topic="nix-config", tz="America/Los_Angeles")

def test_instructions_pass():
    check_steward_text("Thanks, that helps. Keep the ledger short.", None, steward="nix-steward", topic="nix-config",
                       tz="America/Los_Angeles")
```

```python
# gateway/tests/test_item_writes.py
import json
from agent_inbox.api.app import build_app
from agent_inbox.model import blank_item
from agent_inbox.store import put_item, get_item
from agent_inbox.cli import main
from tests.helpers import run, client_for, signed, make_ctx, enrol

NOW = 1794090010

def add(ctx, item_id, kind, **kw):
    item = blank_item(item_id, kind, "page" if kind == "notice" else "menu")
    item.update(since="2026-11-07T22:08:10.000Z", stream="rest", **kw)
    item["native"]["dedupe_key"] = "43d7c292c192d038f8dc63e7bc0d86d97d9ae5b7017f7b3c03ab4b9a0a7143ae"
    item["native"]["location"] = "local/ares-pipeline"
    return put_item(ctx.db, item, float(NOW), ctx.tag_key)

def post(c, d, path, payload):
    return signed(c, "POST", path, body=json.dumps(payload).encode(), keyid=d + ".sig", scalar=1, created=NOW)

def test_read_noise_and_return(tmp_path, capsys):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, "qna:000000000001", "poll"); add(ctx, "page:" + "4" * 32, "notice"); add(ctx, "chat:0a1b2c3d-1794000000", "chat")
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d, "/v1/items/qna:000000000001/read", {"read": True, "reason": "noise", "hold_ms": 0})
            assert r.status == 202
            await ctx.holds.tick(NOW)
            item = get_item(ctx.db, "qna:000000000001")
            assert (item["state"], item["reason"]["code"]) == ("marked_read", "noise")
            r = await post(c, d, "/v1/items/chat:0a1b2c3d-1794000000/read", {"read": True, "reason": "read", "hold_ms": 0})
            assert (await r.json())["error"]["code"] == "use_done"
            r = await post(c, d, "/v1/items/read", {"ids": ["page:" + "4" * 32, "qna:000000000001"], "hold_ms": 0})
            assert (await r.json())["error"]["code"] == "notices_only"
            r = await post(c, d, "/v1/items/read", {"ids": ["page:" + "4" * 32], "hold_ms": 0})
            assert r.status == 202
            await ctx.holds.tick(NOW)
            assert get_item(ctx.db, "page:" + "4" * 32)["state"] == "marked_read"
    run(go())
    assert main(["--env", "prod", "--state-dir", str(ctx.cfg.state_dir), "noise", "--json"]) == 0
    (report,) = json.loads(capsys.readouterr().out)
    assert (report["item_id"], report["location"]) == ("qna:000000000001", "local/ares-pipeline")

def test_reply_and_chat(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    add(ctx, "qna:000000000001", "poll")
    add(ctx, "stq:nix-steward:nix-4", "poll", asker={"session_id": "5e6f7a8b-1794003600", "title": "nix-steward", "tool": "claude",
        "host": "hera", "group": "conductor", "conductor": "nix-steward", "steward": "nix-steward", "topic": "nix-config"})
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d, "/v1/items/qna:000000000001/reply", {"message_id": "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d",
                           "text": "Use file (2).", "display_digest": "0" * 64, "hold_ms": 3000})
            assert (r.status, (await r.json())["error"]["code"]) == (422, "not_answerable")
            r = await post(c, d, "/v1/items/stq:nix-steward:nix-4/chat", {})
            assert (r.status, await r.json()) == (200, {"chat_id": "chat:5e6f7a8b-1794003600", "created": True})
            r = await post(c, d, "/v1/items/qna:000000000001/chat", {})
            assert (await r.json())["error"]["code"] == "chat_unavailable"
    run(go())
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_grammar.py tests/test_item_writes.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.grammar'`.

- [ ] **Step 3: Implement `grammar.py`, the four calls, their appliers and the command**

The grammar's patterns are C8.6's, verbatim, matched against each line with `re.fullmatch` after stripping it. Mark read, Not a question and a batch read are holds like any other write (§6.6) but take no typed-operation token (§13.9). A question marked read returns once after 4 hours (Task 26 rule 8); a notice does not.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_grammar.py tests/test_item_writes.py -v`
Expected: 15 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/grammar.py gateway/agent_inbox/api/writes.py gateway/agent_inbox/cli.py gateway/tests/test_grammar.py gateway/tests/test_item_writes.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: the steward grammar check; read, Not a question, Reply and Chat on items"
```

### Task 33: The discussion executor (R2) and John's chat messages

**Ruling S2130-05:** `send_router_answer` passes `copy_dir = routercopy.current(ctx.db, ctx.cfg).dir` to `call_launcher` (C8.7), and a `None` copy is refused `router_drift` with nothing called; Task 30's `make_ctx` stub also records an approved `CopyInfo` in `meta.router_copy`, in `routercopy`'s own format, so `current()` returns it. Task 33's `discussion-submit` takes its copy the same way.

**Files:**
- Create: `gateway/agent_inbox/executors/discussion.py`, `gateway/agent_inbox/api/chats.py`, `gateway/tests/test_discussion_chat.py`
- Modify: `gateway/agent_inbox/api/app.py` (mount `api.chats.routes`), `gateway/agent_inbox/context.py` (add `find_turn`, default `None`), `gateway/agent_inbox/executors/router.py` (the check of the copy and the switches takes the write's path, so that the discussion route shares it), `gateway/agent_inbox/vocab.py` (`store_busy` in `REFUSALS`, C11.1), `gateway/tests/helpers.py` (`find_turn` in `make_ctx`), `gateway/tests/test_vocab.py`

**Interfaces:**
- Consumes: `launch.call_launcher` (Task 17); `readers.discussions.find_turn` (Task 14); `shape.chats.delivery_of` (Task 22); `sanitize.outbound`, `looks_like_command` (Task 4); `store.put_message`, `get_messages` (Task 5); Tasks 29 and 31's hold and idempotency.
- Produces:
  - `discussion.submit_payload(discussion_id: str, body: str, event_id: str) -> dict` (C8.4's stdin); `async discussion.submit_turn(ctx: Context, chat: dict, message: dict) -> dict` (the message's new `delivery`: `saved` for `saved` and `duplicate`; `refused` for any refusal, the text kept for the composer; after a non-zero exit or the 25 s timeout, `find_turn(event)` decides: a row is `saved`, none is `refused`; never called twice for one message).
  - `api.chats.routes(ctx) -> list[web.RouteDef]` with, in this task: `POST /v1/chats/{chat_id}/messages` (C3.4: `message_id`, `text`, `as_command`, `confirm`, `hold_ms`; `needs_pane` for a `pane` route; `confirm_command` for `!` or `/` to a Claude session without `as_command`; the idempotency tuple chat id and text; `check_writes(now, "discussion")` for the discussion route; a typed operation; John's message stored at once with source key `turn:app:<device>:<message_id>`, `delivery.state` `in_hold`; op `message`); `POST /v1/chats/{chat_id}/messages/{message_id}/resend` (`resend_id`, `hold_ms`; 422 `resend_needs_pane` while the delivery offers `resend`, else 409 `resend_unavailable`; slice 1 binds no new conversation, CC-20); `POST /v1/chats/{chat_id}/done` (`hold_ms`; after the hold the chat is `done_for_now`, reason `Done for now {time}`, or `chat.parked` while a turn of John's is unfinished, UX-9).
  - `HOLD_APPLIERS["message"]` (the discussion route: `submit_turn` to `chat.binding` with event `app:<device>:<message_id>`; the conductor route: Task 34) and `HOLD_APPLIERS["done"]`.
  - A remote session's `sent` line carries ` · outcome may be unconfirmed` while `cfg.remote_delivery_proven` is false.

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_discussion_chat.py
import json
import pytest
from agent_inbox.api.app import build_app
from agent_inbox.executors.discussion import submit_payload
from agent_inbox.model import blank_item
from agent_inbox.readers.run import RunResult
from agent_inbox.store import put_item, get_item, get_messages
from tests.helpers import run, client_for, signed, make_ctx, enrol, fake_runner

NOW = 1794090010
CHAT = "chat:c3d4e5f6-1794010000"
DISC = "9a8b7c6d5e4f3a2b1c0d9e8f"

def chat(ctx, route="discussion", tool="claude"):
    item = blank_item(CHAT, "chat", "discussion")
    item.update(since="2026-11-07T22:08:10.000Z", stream="rest")
    item["asker"].update(session_id="c3d4e5f6-1794010000", title="ingest-worker-3", tool=tool)
    item["chat"] = {"session_id": "c3d4e5f6-1794010000", "route": route, "binding": DISC, "turn": "john", "parked": False,
                    "live_line": None, "quick_replies": [], "last_agent_at": "2026-11-07T22:08:10.000Z"}
    return put_item(ctx.db, item, float(NOW), ctx.tag_key)

def send(c, d, text, **kw):
    b = {"message_id": "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "text": text, "as_command": False, "confirm": None, "hold_ms": 0, **kw}
    return signed(c, "POST", f"/v1/chats/{CHAT}/messages", body=json.dumps(b).encode(), keyid=d + ".sig", scalar=1, created=NOW)

def test_payload():
    assert submit_payload(DISC, "Append speed most.", "app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d") == {
        "discussion_id": DISC, "body": "Append speed most.", "event_id": "app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"}

def test_message_is_held_then_submitted(tmp_path):
    ctx = make_ctx(tmp_path); chat(ctx); d = enrol(ctx); calls = []
    ctx.run = fake_runner({"discussion-submit": {"status": "saved", "reason": None, "state": "received",
                           "event_id": f"app:{d}:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "discussion_id": DISC}}, calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await send(c, d, "Append speed most, size least.\u200b")
            assert (r.status, (await r.json())["message_id"]) == (202, "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d")
            await ctx.holds.tick(NOW)
            assert json.loads(calls[0][1]) == {"discussion_id": DISC, "body": "Append speed most, size least.",
                                               "event_id": f"app:{d}:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"}
            (msg,), _ = get_messages(ctx.db, CHAT, None, 10)
            assert (msg["from"], msg["via"], msg["delivery"]["state"], msg["delivery"]["line"]) == ("john", "app", "saved", "Saved")
    run(go())

@pytest.mark.parametrize("text,kw,code", [(" ", {}, "empty_text"), ("é" * 4001, {}, "text_too_long"),
                                          ("/compact", {}, "confirm_command")])
def test_refusals(tmp_path, text, kw, code):
    ctx = make_ctx(tmp_path); chat(ctx); d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await (await send(c, d, text, **kw)).json())["error"]["code"] == code
    run(go())

def test_pane_route_and_submit_failures(tmp_path):
    ctx = make_ctx(tmp_path); chat(ctx, route="pane"); d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await (await send(c, d, "Hello")).json())["error"]["code"] == "needs_pane"
    run(go())
    ctx2 = make_ctx(tmp_path / "b"); chat(ctx2); d2 = enrol(ctx2)
    async def timed_out(argv, **kw):
        return RunResult(None, None, 0, "0" * 64, True)
    ctx2.run = timed_out
    ctx2.find_turn = lambda event: None
    async def go2():
        async with client_for(build_app(ctx2)) as c:
            assert (await send(c, d2, "Hello")).status == 202
            await ctx2.holds.tick(NOW)
            (msg,), _ = get_messages(ctx2.db, CHAT, None, 10)
            assert msg["delivery"]["state"] == "refused"
    run(go2())

def test_done_and_parked(tmp_path):
    ctx = make_ctx(tmp_path); chat(ctx); d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", f"/v1/chats/{CHAT}/done", body=b'{"hold_ms": 0}', keyid=d + ".sig", scalar=1, created=NOW)
            assert r.status == 202
            await ctx.holds.tick(NOW)
            item = get_item(ctx.db, CHAT)
            assert (item["state"], item["reason"]["text"]) == ("done_for_now", "Done for now 14:20")
    run(go())
```

`make_ctx` (extended here) sets `ctx.find_turn = lambda event: find_turn(<discussion store>, event)`; Task 33 adds `find_turn: Callable[[str], Turn | None] | None = None` to the context (every field added after Task 12 takes a default; Task 38's `build_context` sets the live one).

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_discussion_chat.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.executors.discussion'`.

- [ ] **Step 3: Implement the executor and the three calls**

The submit runs under the session's lock (Task 30), so one session's turns are saved in the order John sent them; the bridge's worker delivers them (§7.4), and the engine (Task 25) maps each turn's row to the message's `delivery` from then on. A message whose chat is Positron's is stored and evented withheld (C1.6).

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_discussion_chat.py -v`
Expected: 7 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/executors/discussion.py gateway/agent_inbox/api/chats.py gateway/agent_inbox/api/app.py gateway/agent_inbox/context.py gateway/tests/helpers.py gateway/tests/test_discussion_chat.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: chat messages through R2's discussion queue, Done for now"
```

### Task 34: The conductor route: chats with stewards and conductors, More, Drop, Digest and Undo

**Files:**
- Create: `gateway/agent_inbox/executors/conductor.py`, `gateway/tests/test_conductor_route.py`
- Modify: `gateway/agent_inbox/api/chats.py`, `gateway/agent_inbox/api/writes.py`, `gateway/agent_inbox/engine.py` (call `match_replies` each tick, counting its replies as the tick's writes so that the tick's notify reaches the bus, Task 27), `gateway/launcher.py` (add `identity`), `gateway/agent_inbox/appliers.py` (`Applier.holds_target`, false for More, Drop, Digest, D-n undo, a message and an unread), `gateway/agent_inbox/holds.py` (a hold ends only what it holds; a send cut off midway is settled), `gateway/agent_inbox/shape/chats.py` (a steward's topic sanitized; the route's messages are the executor's), `gateway/tests/test_discussion_chat.py`, `gateway/tests/test_holds.py`

**Interfaces:**
- Consumes: `grammar.check_steward_text` (Task 32); `readers.transcripts.Transcripts` (Task 17); `routercopy.current` (Task 18); `readers.stewards.ready`, `StewardReader` (Task 16); `shape.chats.shape_conductor_chat` (Task 22); `sanitize.sanitize` (Task 4); `store` (`conductor_sends`, Task 5).
- Produces:
  - `conductor.send_argv(cfg: Config, session: Session) -> list[str]` (`[agent_deck, "session", "send", "--json", "--no-tag", "--message-file", "-", "--no-wait", "--require-input-prompt", "--", session.id]`, prefixed by `["remote", <remote>]` after the binary for a remote session: the text typed at once, as the director's worker sends, and refused before anything is typed when no input prompt shows, C8.6); `async conductor.send(ctx: Context, session: Session, text: str, *, chat_id: str, op: str, item_id: str | None = None, message_id: str | None = None, device_id: str | None = None, hold_id: str | None = None, send_id: str | None = None, wanted: Callable[[sqlite3.Connection], bool] | None = None, conductor: str | None = None) -> dict` (re-validates the session in the catalog (`session_changed` when missing, stopped or in error; a changed `claude_session_id` adds a `fresh-context` divider message, UX-9), takes the session's identity, the copy's `direct_threads.identity_for(where, session)` (C8.3) through the launcher's `identity` subcommand, then a `snapshot` baseline with that identity, storing both in the row's `baseline` (§7.5), sends the text on stdin once under the session's lock, and records a `conductor_sends` row; the result is `sent` only when agent-deck's reply says `success: true`, `submitted: true` and `tagged: false` (a tagged one logged as `send.tagged`); `refused`, `not_sent`, only on positive evidence that nothing was typed, as agent-deck's own queue worker reads its refusals: a JSON error, which the runner keeps on a failed exit, whose `delivery` is `composer_blocked`, `target_busy` or `acceptance_refused`, a `menu_open` refusal whose error ends `no keys typed`, an exit of 2 with agent-deck's JSON error naming its `code` and no `delivery`, each logged as `send.not_typed`, or an agent-deck that could not be started; and `uncertain` for anything else: a `delivery` of `queued`, `delivered`, `typed_not_submitted`, `pane_gone` or `line_too_long`, any other `menu_open`, a value it does not know, a timeout, an exit of 2 with no JSON, a crash; never resent).
  - `async conductor.match_replies(ctx: Context, now: float) -> int` (for each `sent` row, at most two at a time, a `poll` with its baseline and its prompt; a `completed` result, its content through `sanitize.sanitize` first (§12.2 item 2, C0.4), becomes the agent's message in that chat, source key `reply:send:<send_id>`, and the row turns `replied`. The message is marked `after_other_input` when the newest human request the session took before the prompt, the poll's `observed_request_id`, is not the request of the gateway's previous send to the session that may have typed something, so that a request the gateway did not send came between the two; a compaction summary there reads as one, since the copy's snapshot cannot tell a summary from a prompt. The copy's poll is never edited and never takes the latest response: a poll that the copy holds, because another human request came before or after the prompt, and a row with no reply an hour after its send, end the row `held`, and John's message reads `held_no_reply`, `Held: no reply yet; check the session`; a row held for want of a reply in its hour is polled again from the baseline it kept every five minutes for up to a day after its send, so that a late reply still joins the chat and John's message turns `replied`, while a poll that the copy holds ends those polls).
  - `conductor.py` builds `Transcripts` per call with `run=ctx.run` and the approved copy's dir as Task 30 finds it (`routercopy.current(ctx.db, ctx.cfg).dir`). `launcher.py` gains `identity` (stdin `{"where", "session"}`, `session` the agent-deck row; prints the copy's `direct_threads.identity_for(where, session)`), taken before the snapshot: an identity built from the catalog fails `Live.validate`, and no reply would join.
  - Calls: `POST /v1/chats` (`{"session"}`; conductors and stewards only, else 422 `chat_unavailable`; 200 `{"chat_id", "created"}`); `POST /v1/chats/{chat_id}/messages` on a `conductor` route (a steward's text passes `check_steward_text` with `confirm`; op `message`); `POST /v1/items/{item_id}/more` (any steward question, gate or not; `<q-id> more`); `POST /v1/items/{item_id}/drop` (`display_digest`, `confirmed: true` else `needs_confirmation`; a ready steward only, else `steward_not_ready`; `<q-id> drop`); `POST /v1/stewards/{name}/digest` (`not_a_steward`; `digest`); `POST /v1/decisions/{steward}/{decision}/undo` (`confirmed: true`; `unknown_decision` when DECISIONS.md has no such line; `D-<n> undo`). Each is a held, typed write checked with `check_writes(now, "conductor")`.

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_conductor_route.py
import json
import pytest
from agent_inbox.api.app import build_app
from agent_inbox.executors.conductor import send_argv, match_replies
from agent_inbox.model import blank_item
from agent_inbox.store import put_item, get_messages
from tests.helpers import run, client_for, signed, make_ctx, enrol, fake_runner

NOW = 1794090010
STEWARD_CHAT = "chat:5e6f7a8b-1794003600"
SENT = {"success": True, "session_id": "5e6f7a8b-1794003600", "session_title": "conductor-nix-steward",
        "message": "(echoed text)", "tagged": False, "delivery": "submitted", "submitted": True, "confirmation": "confirmed"}

def setup(tmp_path, send_reply=SENT):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx); ctx.calls = []
    ctx.run = fake_runner({("session", "send"): send_reply, "transcript": {"outcome": "pending", "state": {"cursor": 1}},
                           "identity": {"session": "5e6f7a8b-1794003600", "tool": "claude"}}, ctx.calls)
    item = blank_item("stq:nix-steward:nix-4", "poll", "steward")
    item.update(since="2026-11-07T22:10:00.000Z", stream="rest")
    item["asker"].update(session_id="5e6f7a8b-1794003600", title="nix-steward", steward="nix-steward", conductor="nix-steward")
    item["native"].update(steward="nix-steward", q_id="nix-4")
    put_item(ctx.db, item, float(NOW), ctx.tag_key)
    return ctx, d

def post(c, d, path, payload):
    return signed(c, "POST", path, body=json.dumps(payload).encode(), keyid=d + ".sig", scalar=1, created=NOW)

def sends(ctx):
    return [(c[0], c[1]) for c in ctx.calls if "send" in c[0]]

async def open_chat(c, d):
    return await (await post(c, d, "/v1/chats", {"session": "5e6f7a8b-1794003600"})).json()

def test_grammar_line_anywhere_in_message_is_refused(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await open_chat(c, d)) == {"chat_id": STEWARD_CHAT, "created": True}
            r = await post(c, d, f"/v1/chats/{STEWARD_CHAT}/messages", {"message_id": "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d",
                           "text": "Thanks.\nnix-4 a", "as_command": False, "confirm": None, "hold_ms": 0})
            assert (r.status, (await r.json())["error"]["code"]) == (422, "use_answer_bar") and sends(ctx) == []
    run(go())

def test_control_needs_confirmation_then_sends_untagged(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            body = {"message_id": "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "text": "pause", "as_command": False, "confirm": None, "hold_ms": 0}
            got = await (await post(c, d, f"/v1/chats/{STEWARD_CHAT}/messages", body)).json()
            assert got["error"]["args"] == {"control": "pause", "effect": "pause nix-steward: it stops nudging and offering"}
            assert (await post(c, d, f"/v1/chats/{STEWARD_CHAT}/messages", {**body, "confirm": "pause"})).status == 202
            await ctx.holds.tick(NOW)
            ((argv, stdin),) = sends(ctx)
            assert argv[1:] == ["session", "send", "--json", "--no-tag", "--message-file", "-", "--no-wait",
                                "--require-input-prompt", "--", "5e6f7a8b-1794003600"] and stdin == "pause"
            msgs, _ = get_messages(ctx.db, STEWARD_CHAT, None, 10)
            assert msgs[0]["delivery"]["line"] == "Sent; no reply matched yet"
    run(go())

def test_tagged_send_is_uncertain_and_not_resent(tmp_path):
    ctx, d = setup(tmp_path, send_reply={**SENT, "tagged": True})
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            await post(c, d, f"/v1/chats/{STEWARD_CHAT}/messages", {"message_id": "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d",
                       "text": "Status, please.", "as_command": False, "confirm": None, "hold_ms": 0})
            await ctx.holds.tick(NOW); await ctx.holds.tick(NOW + 5)
            assert len(sends(ctx)) == 1
            msgs, _ = get_messages(ctx.db, STEWARD_CHAT, None, 10)
            assert msgs[0]["delivery"]["state"] == "held_uncertain"
    run(go())

def test_reply_is_matched_into_the_chat(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            await post(c, d, f"/v1/chats/{STEWARD_CHAT}/messages", {"message_id": "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d",
                       "text": "Status, please.", "as_command": False, "confirm": None, "hold_ms": 0})
            await ctx.holds.tick(NOW)
            ctx.run = fake_runner({"transcript": {"outcome": "completed", "content": "All quiet: 1 open, 0 for you."}}, ctx.calls)
            assert await match_replies(ctx, NOW + 30) == 1
            newest = get_messages(ctx.db, STEWARD_CHAT, None, 10)[0][0]
            assert (newest["from"], newest["text"]) == ("agent", "All quiet: 1 open, 0 for you.")
    run(go())

@pytest.mark.parametrize("path,payload,code", [
    ("/v1/items/stq:nix-steward:nix-4/drop", {"display_digest": "x", "confirmed": False, "hold_ms": 0}, "needs_confirmation"),
    ("/v1/stewards/ares-steward/digest", {"hold_ms": 0}, "not_a_steward"),
    ("/v1/decisions/nix-steward/D-9/undo", {"confirmed": True, "hold_ms": 0}, "unknown_decision")])
def test_steward_call_refusals(tmp_path, path, payload, code):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await (await post(c, d, path, payload)).json())["error"]["code"] == code
    run(go())

@pytest.mark.parametrize("path,payload,text", [
    ("/v1/items/stq:nix-steward:nix-4/more", {"hold_ms": 0}, "nix-4 more"),
    ("/v1/stewards/nix-steward/digest", {"hold_ms": 0}, "digest"),
    ("/v1/decisions/nix-steward/D-1/undo", {"confirmed": True, "hold_ms": 0}, "D-1 undo")])
def test_steward_calls_type_the_grammar(tmp_path, path, payload, text):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post(c, d, path, payload)).status == 202
            await ctx.holds.tick(NOW)
            assert [s[1] for s in sends(ctx)] == [text]
    run(go())
```

`ares-steward` has no directory in the fixture conductor, so it is not a steward; `D-1` is in the fixture's DECISIONS.md. Drop checks, in order: the item (404), `confirmed`, the steward's readiness, the digest.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_conductor_route.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.executors.conductor'`.

- [ ] **Step 3: Implement the conductor route and its calls**

The send never uses `--wait` (§7.5: its output can be the previous turn). The `snapshot` baseline is taken before the send and stored with the prompt, the exact text typed, which `poll` must match. A conductor's chat is Positron's exactly when `is_positron` says so for its session (a Positron group, a Positron-only host, or no group: it fails closed, §13.13), and its messages are then stored and announced withheld (C1.6); the chat's `since` is set before `put_item`, since `shape_conductor_chat` leaves it `None`. The sent message's `message` field in agent-deck's reply echoes the text and is never logged.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_conductor_route.py -v`
Expected: 10 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/executors/conductor.py gateway/agent_inbox/api/chats.py gateway/agent_inbox/api/writes.py gateway/agent_inbox/engine.py gateway/launcher.py gateway/tests/test_conductor_route.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: the conductor route for stewards and conductors, with reply matching"
```

### Task 35: Steward answers: the gate, the last look and settlement

**Files:**
- Create: `gateway/agent_inbox/executors/steward.py`, `gateway/tests/test_steward_answers.py`
- Modify: `gateway/agent_inbox/api/writes.py` (the `stq:` branch of `HOLD_APPLIERS["answer"]`), `gateway/agent_inbox/engine.py` (settle steward answers each tick), `gateway/agent_inbox/context.py` (add `raise_notice: Callable[..., None]`, a no-op until Task 36), `gateway/agent_inbox/executors/conductor.py` (`send` takes the `send_id` the steward executor keeps on the answer's row, so that an answer whose send is cut off is settled from that row), `gateway/agent_inbox/withdrawal.py` (`decision_line`, which rule 4, the last look and the settle share), `gateway/tests/test_answer.py`, `gateway/tests/test_engine_withdraw.py`

**Interfaces:**
- Consumes: `executors.conductor.send` (Task 34); `readers.stewards.StewardReader`, `parse_receipt`, `ready` (Task 16); `lifecycle.close`, `reopen` (Task 24).
- Produces:
  - `steward.answer_text(q_id: str, letter: str, condition: str | None) -> str` (C8.6: `nix-4 A`, or `nix-4 A only if CI passes`).
  - `async steward.send_steward_answer(ctx: Context, item: dict, answer: dict) -> dict` (re-reads DECISIONS.md and the ledger just before sending, the last look of §12.4 B step 3: a DECISIONS.md line naming the q-id means nothing is sent and the receipt is `refused`, code `closed`, `Already decided: D-<n>`; else, with no Questions row for the q-id, nothing is sent and the receipt is `refused`, code `item_changed`, `Not sent: item changed` (C11.2), and Task 26 rule 4 closes the item `question_gone`; otherwise `conductor.send` with op `answer`, receipt `sent`, `Sent · the steward applies it at its next turn`).
  - `steward.settle(item: dict, answer: dict, files: StewardFiles, reply: str | None, now: float, *, tz: str = ZONE) -> tuple[str, dict, tuple[str, dict] | None] | None` (the receipt state, the item's new fields and the `not-applied` notice for the engine to raise once the settle is written, else `None`; or `None` while undecided): a reply `applied <q-id> <letter> at HH:MMZ` is `applied` (item `answered`); `closed <q-id> D-<n>, nothing applied` is `refused` with `closed`; a DECISIONS.md line with John's label and his letter is `applied` with `decision`; `by: steward default` is `not_applied` (the item back in its run, `Not applied`), and when stamped after the send its notice is `("not-applied", {"q_id": ..., "key": ...})`; no D-n by the first of the STATUS stamp passing the send once the send's own turn is done (`answer["send_state"]`), one tick after it, or the default's deadline is `uncertain`. `answer` is the answer as the engine reads it: its `choice`, `sent_at`, `send_state` and `given_at`; `tz` the zone in which a reason's time prints (`ctx.cfg.tz`).

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_steward_answers.py
import dataclasses, shutil
from pathlib import Path
from agent_inbox.executors.steward import answer_text, send_steward_answer, settle
from agent_inbox.readers.stewards import StewardReader, parse_status
from agent_inbox.model import blank_item
from tests.helpers import run, make_ctx, fake_runner

FIX = Path(__file__).parent / "fixtures/conductor"
SENT_AT = 1794091300.0
ANSWER = {"answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "choice": "A", "condition": None, "device_id": "7c1e2b9a40d3",
          "path": "screen", "sent_at": SENT_AT}

def stq():
    item = blank_item("stq:nix-steward:nix-4", "poll", "steward")
    item["native"].update(steward="nix-steward", q_id="nix-4")
    item["asker"].update(session_id="5e6f7a8b-1794003600", steward="nix-steward")
    item["deadline"] = "2026-11-08T17:00:00.000Z"
    return item

def files(tmp_path, extra_decisions="", status=None):
    shutil.copytree(FIX / "nix-steward", tmp_path / "nix-steward")
    with open(tmp_path / "nix-steward/DECISIONS.md", "a") as f:
        f.write(extra_decisions)
    got = StewardReader(tmp_path).scan()["nix-steward"]
    return dataclasses.replace(got, status=parse_status(status)) if status else got

def test_answer_text():
    assert (answer_text("nix-4", "A", None), answer_text("nix-4", "B", "only if CI passes")) == ("nix-4 A", "nix-4 B only if CI passes")

def test_last_look_before_sending(tmp_path):
    ctx = make_ctx(tmp_path / "ctx", with_fixture_fleet=True); calls = []
    ctx.run = fake_runner({("session", "send"): {"success": True, "tagged": False, "submitted": True}, "transcript": {"outcome": "pending", "state": {}},
                           "identity": {"session": "5e6f7a8b-1794003600", "tool": "claude"}}, calls)
    assert run(send_steward_answer(ctx, stq(), ANSWER))["state"] == "sent"
    assert [c[1] for c in calls if "send" in c[0]] == ["nix-4 A"]
    with (ctx.cfg.conductor_dir / "nix-steward/DECISIONS.md").open("a") as f:
        f.write("D-4 20261107T231000Z nix-4 B follow unstable | by: John, in my session (pane, Discord or app, not distinguishable), 20261107T231000Z | post: - | mail: -\n")
    got = run(send_steward_answer(ctx, stq(), {**ANSWER, "answer_id": "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d"}))
    assert (got["state"], got["code"], got["text"]) == ("refused", "closed", "Already decided: D-4")
    assert len([c for c in calls if "send" in c[0]]) == 1

def test_settlement(tmp_path):
    state, fields, _ = settle(stq(), ANSWER, files(tmp_path / "a"), "applied nix-4 A at 22:42Z", SENT_AT + 60)
    assert state == "applied" and fields["state"] == "answered"
    line = "D-4 20261107T224500Z nix-4 A pin | by: John, in my session (pane, Discord or app, not distinguishable), 20261107T224500Z | post: - | mail: -\n"
    state, fields, _ = settle(stq(), ANSWER, files(tmp_path / "b", line), None, SENT_AT + 300)
    assert (state, fields["answer"]["decision"]) == ("applied", "D-4")
    late = "D-4 20261107T224500Z nix-4 A hold | by: steward default | post: - | mail: -\n"
    state, fields, _ = settle(stq(), ANSWER, files(tmp_path / "c", late), None, SENT_AT + 300)
    assert (state, fields["state"], fields["stream"]) == ("not_applied", "not_applied", "rest")
    assert settle(stq(), ANSWER, files(tmp_path / "d"), None, SENT_AT + 60) is None
    stamped = files(tmp_path / "e", status="20261107T224500Z tick=15 open=2 active=1 waiting-john=1 last-post=20261107T220000Z doorbell=ok")
    assert settle(stq(), {**ANSWER, "send_state": "replied"}, stamped, None, SENT_AT + 400)[0] == "uncertain"
```

(The fixture's STATUS stamp, 20261107T224000Z, is 1794091200, before the send at 1794091300; 20261107T224500Z is 1794091500, after it; one tick of 15 minutes after the send is 1794092200.)

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_steward_answers.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.executors.steward'`.

- [ ] **Step 3: Implement the steward executor, its applier and the engine's settlement**

The answer's `sent_at` is recorded on the `answers` row when the send returns. Each tick, the engine settles every `stq:` item in `sending` with its newest matched reply (Task 34's `conductor_sends`) and its steward's files. `not_applied` stamped after the send raises the time-sensitive notice (UX-4); John's own later line for another letter, written in the pane, is `resolved_elsewhere`, `Answered in the pane: {key}` (Task 26 rule 4), even in `sending`, and the answer's receipt becomes `refused`, code `closed`, `Already decided: D-<n>` (C1.5, C11.2); `settle` owns only a John's-label line whose letter is the pending answer's choice.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_steward_answers.py -v`
Expected: 3 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/executors/steward.py gateway/agent_inbox/api/writes.py gateway/agent_inbox/engine.py gateway/agent_inbox/context.py gateway/tests/test_steward_answers.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: steward answers with a last look and settlement from DECISIONS.md"
```

## Phase H: health, builds and operation

### Task 36: Health, the gateway's notices, reconciliation and the measurements

**Files:**
- Create: `gateway/agent_inbox/health.py`, `gateway/tests/test_health.py`
- Modify: `gateway/agent_inbox/engine.py` (run `Health.evaluate` each tick), `gateway/agent_inbox/context.py` (set `health` and `raise_notice` from `Health`), `gateway/agent_inbox/cli.py` (add `report`), `gateway/tests/fakes.py` (add `snapshot_now`), `gateway/tests/helpers.py` (add `open_ids`)

**Interfaces:**
- Consumes: `shape.pages.shape_pipe` (Task 23); `vocab.NOTICE_ASKS`, `line` (Task 3); `store` (`checks`, `noise`; Task 5); `audit` (Task 6); `routercopy.CopyGuard.status`, `router_status` (Task 18); `readers.scanstate.Receipt` (Task 15); `lifecycle.close` (Task 24).
- Produces:
  - `health.Notices(ctx: Context)`: `open(check: str, now: float, *, notice_action: str | None = None, **args) -> dict` (a new episode, `pipe:<check>:<n>`, when none is open; an open one has its ask updated in place); `clear(check: str, now: float) -> None` (closes the open episode through `lifecycle.close(item, "cleared", "cleared", now, tz, variant=1)`: state `cleared`, text `Running again {time}`).
  - `health.reconcile_day(receipts: dict[str, Receipt], item_ids: set[str], qna_ids: dict[str, str], chat_ids: dict[str, str], page_keys_today: set[str], menu_items_today: int, day: date, tz: str) -> dict` (C10.1's `reconciliation`: `discord_pages` the receipts sent that local day; `app_items` those with an item (`question_id` through `qna_ids`, the form's first id included; `discussion_id` through `chat_ids`; others `page:` and the key's first 32 hex); `missing`; `app_only`, the day's page keys with no receipt; `missed_menus`).
  - `health.Health(ctx: Context)`: `async evaluate(snapshot: Snapshot, now: float) -> None` (the checks below) and `snapshot(now: float) -> dict` (C10.1, every key; `notifier` `{"state": "off", "since": null, "sent_today": 0, "limit": 500, "mode": "normal"}` in slice 1).
  - The checks: `scanner-silent` from the last pass's `completed_at` at 300 s; `host-<host>` once a host is unreachable 900 s with open items; `router-changed` (not time-sensitive, `notice_action` `review-router`) while commits since the approved copy exist; `router-drift` while the guard reports drift; `reconcile` while `missing` is above 0; `breaker` from `Switches.on_trip`, cleared by a reset; `answer-unsigned` for a router row whose `reply` is `app:<device>:<path>:<answer_id>` with no accepted `answer` audit record of that device and id, or `app:ha:...` while slice 2 has consumed no nonce; `roster-unseen` for an active device with no `pair-confirm` audit record; `not-applied` through `ctx.raise_notice` (Task 35). Health notices are time-sensitive (§8.1).
  - `agent-inbox report [--days 14] [--json]`: per source, the count and the median and p90 of `since` to `reason.at` for closed items; the waits at idle prose questions (page chats); noise reports; missed menus; the risk rules that fired and the protected share; the reconciliation per day (§16.1 "Measurement from the first day").

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_health.py
import json
from datetime import date
from agent_inbox.health import Notices, Health, reconcile_day
from agent_inbox.readers.scanstate import Receipt
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.store import get_item
from agent_inbox.cli import main
from tests.fakes import FakeSources
from tests.helpers import run, make_ctx, router_row, open_ids

T0 = 1794090010.0

def test_episodes_open_update_and_clear(tmp_path):
    ctx = make_ctx(tmp_path)
    n = Notices(ctx)
    first = n.open("scanner-silent", T0)
    assert (first["id"], first["ask"], first["time_sensitive"]["value"]) == (
        "pipe:scanner-silent:1", "Scanner has not completed a pass for 5 min", True)
    assert n.open("scanner-silent", T0 + 60)["id"] == "pipe:scanner-silent:1"
    n.clear("scanner-silent", T0 + 120)
    assert get_item(ctx.db, "pipe:scanner-silent:1")["state"] == "cleared"
    assert n.open("scanner-silent", T0 + 600)["id"] == "pipe:scanner-silent:2"
    host = n.open("host-clio", T0, host="clio", n=11)
    assert (host["id"], host["ask"]) == ("pipe:host-clio:1", "clio unreachable 15 min with 11 open items")

def test_reconciliation_counts_and_notice(tmp_path):
    receipts = {"k1": Receipt("k1", "question", "local/ares-pipeline", "2b3b5c56de32", None, T0),
                "43d7c292c192d038f8dc63e7bc0d86d97d9ae5b7017f7b3c03ab4b9a0a7143ae":
                    Receipt("43d7c292c192d038f8dc63e7bc0d86d97d9ae5b7017f7b3c03ab4b9a0a7143ae", "stall", "local/ares-pipeline", None, None, T0),
                "e" * 64: Receipt("e" * 64, "error", "local/x", None, None, T0)}
    got = reconcile_day(receipts, {"qna:2b3b5c56de32", "page:43d7c292c192d038f8dc63e7bc0d86d9"}, {"2b3b5c56de32": "qna:2b3b5c56de32"},
                        {}, {"f" * 64}, 1, date(2026, 11, 7), "America/Los_Angeles")
    assert got == {"date": "2026-11-07", "discord_pages": 3, "app_items": 2, "missing": 1, "app_only": 1, "missed_menus": 1}

def test_unsigned_app_answer_raises_a_notice(tmp_path):
    ctx = make_ctx(tmp_path)
    ghost = router_row(id="eeeeeeeeeeee", status="recorded", reply="app:7c1e2b9a40d3:screen:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10")
    h = Health(ctx)
    run(h.evaluate(FakeSources(now=T0, router_rows=[RouterRow(**ghost)], stewards={}).snapshot_now(), T0))
    (item,) = [i for i in open_ids(ctx) if i.startswith("pipe:answer-unsigned:")]
    assert get_item(ctx.db, item)["ask"].startswith("An answer was recorded in your")

def test_snapshot_shape(tmp_path):
    ctx = make_ctx(tmp_path)
    snap = Health(ctx).snapshot(T0)
    assert set(snap) == {"at", "gateway", "scanner", "hosts", "sources", "writes", "router_copy", "notifier", "executors",
                         "builds", "reconciliation"}
    assert snap["notifier"]["state"] == "off" and snap["writes"]["kill_switch"] is False

def test_report_command(tmp_path, capsys):
    ctx = make_ctx(tmp_path)
    assert main(["--env", "prod", "--state-dir", str(ctx.cfg.state_dir), "report", "--json"]) == 0
    assert {"resolve_times", "prose_waits", "noise", "missed_menus", "risk", "reconciliation"} <= set(json.loads(capsys.readouterr().out))
```

`FakeSources.snapshot_now()` returns the snapshot without awaiting; `tests/helpers.open_ids(ctx) -> list[str]` (added here) lists the ids of open items.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_health.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.health'`.

- [ ] **Step 3: Implement `health.py`, wire it into the engine and add the command**

The unsigned-answer check reads the router rows the engine already holds, once per row; the reconciliation runs after each new `state.json` and once at local midnight for the day that ended. The health snapshot feeds sync, the `health` stream frames and the freshness line (C10.2); the app composes the line, the gateway only serves the facts.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_health.py -v`
Expected: 5 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/health.py gateway/agent_inbox/engine.py gateway/agent_inbox/context.py gateway/agent_inbox/cli.py gateway/tests/fakes.py gateway/tests/helpers.py gateway/tests/test_health.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: health, the gateway's notices, reconciliation and measurements"
```

### Task 37: Builds and refresh

**Files:**
- Create: `gateway/agent_inbox/builds.py`, `gateway/agent_inbox/api/builds.py`, `gateway/tests/test_builds.py`
- Modify: `gateway/agent_inbox/cli.py` (add `approve-build`), `gateway/agent_inbox/api/app.py` (mount), `gateway/agent_inbox/api/reads.py` (check the reported build at sync), `gateway/tests/helpers.py` (`make_ctx(..., app_repo=PATH)`)

**Interfaces:**
- Consumes: `audit.append_audit`, `approvals` (Task 6); `health.Notices` (Task 36); `api.app.listener_of` (Task 12).
- Produces:
  - `builds.write_json_atomic(path: Path, doc: dict) -> None` (temporary name, rename, mode 0600; C9's rule for every file).
  - `builds.app_status(db, cfg: Config) -> dict` (`GET /v1/builds`: the approved commit, `git -C <app_repo> rev-parse HEAD`, the commits since touching `app/`, and their diff capped at 256 KiB).
  - `builds.approve_build(db, cfg: Config, commit: str, by: str, now: float, *, listed_only: bool) -> dict` (as Task 18's `approve`: `unknown_commit`, and, with `listed_only` (`POST /v1/builds/approve`, `by="device:<id>"`), a commit that is neither `app_status`'s `head` nor in its `commits` is 422 `unknown_commit` (C3.5); `approve-build` passes `False`; `already_approved`; an audit record `build-approve`; `builds/approved.json` per C9.1; a `refresh/request.json` with `trigger` `approval`).
  - `builds.request_refresh(db, cfg: Config, device: dict, listener: str, now: float) -> dict` (C3.5: `not_home` unless the request came through the LAN listener; `refresh_too_soon` within 6 hours of the device's newest `refresh_requests` row; `refresh_running` while a `pending` row is under 2 hours old; otherwise it inserts a `refresh_requests` row, state `pending`, `requested_at` now, with an accepted `refresh` audit record in the same transaction (§12.9 records every request), and writes `refresh/request.json` per C9.2; 202 `{"request_id", "requested_at"}`).
  - `builds.read_results(db, cfg: Config, notices: Notices, now: float) -> list[dict]` (each `refresh/results/*.json` validated against C9.3, a device's `expires_at` accepted as `null`, and moved to `refresh/results/done/`; the `refresh_requests` row its `request_id` names set to `done`; an audit record `install` per installed device; a failure opens `refresh-failed` with `cause`, `name` and `date`, its `context` the failed device's `detail`, sanitized and cut to 2,000 characters (C9.3); a result file over 1 MiB is logged invalid and skipped unread, and a file whose name begins with a dot is skipped).
  - `builds.check_build(db, notices: Notices, device: dict, commit: str, now: float) -> bool` (`dev` passes on the development gateway; any other commit must be in `approvals(db, "build-approve")`, else `build-unapproved`). A sync judges the reported build whenever it differs from the device's `judged_build` (schema version 5, Task 5), which is NULL after pairing, so that the paired build is judged at the device's first sync (§14.4, C9.4).
  - Calls: `GET /v1/builds`, `POST /v1/builds/approve` (`by="device:<id>"`, `listed_only=True`), `POST /v1/refresh`; `agent-inbox approve-build COMMIT` (`by="terminal"`, `listed_only=False`).

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_builds.py
import json, stat, subprocess
import pytest
from agent_inbox.builds import approve_build, request_refresh, read_results, check_build
from agent_inbox.health import Notices
from agent_inbox.vocab import GatewayError
from tests.helpers import make_ctx, open_ids

T0 = 1794090010.0
DEVICE = {"device_id": "7c1e2b9a40d3", "name": "iPhone"}

def app_repo(tmp_path):
    repo = tmp_path / "app-repo"; (repo / "app").mkdir(parents=True)
    run_git = lambda *a: subprocess.run(["git", "-C", str(repo), *a], check=True, capture_output=True, text=True).stdout.strip()
    run_git("init", "-q"); run_git("config", "user.email", "t@example.com"); run_git("config", "user.name", "t")
    (repo / "app" / "Main.swift").write_text("// 1\n"); run_git("add", "."); run_git("commit", "-q", "-m", "app 1")
    return repo, run_git("rev-parse", "HEAD")

def test_approve_writes_the_file_and_requests_a_refresh(tmp_path):
    repo, commit = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    got = approve_build(ctx.db, ctx.cfg, commit, "terminal", T0, listed_only=False)
    approved = ctx.cfg.builds_dir / "approved.json"
    doc = json.loads(approved.read_text())
    assert (doc["v"], doc["commit"], doc["approved_by"], doc["audit_seq"]) == (1, commit, "terminal", got["audit_seq"])
    assert stat.S_IMODE(approved.stat().st_mode) == 0o600
    assert json.loads((ctx.cfg.refresh_dir / "request.json").read_text())["trigger"] == "approval"
    with pytest.raises(GatewayError) as e:
        approve_build(ctx.db, ctx.cfg, commit, "terminal", T0, listed_only=False)
    assert e.value.code == "already_approved"

def test_a_device_approves_only_a_listed_commit(tmp_path):
    repo, first = app_repo(tmp_path)
    run_git = lambda *a: subprocess.run(["git", "-C", str(repo), *a], check=True, capture_output=True, text=True).stdout.strip()
    (repo / "app" / "Main.swift").write_text("// 2\n"); run_git("commit", "-q", "-am", "app 2")
    second = run_git("rev-parse", "HEAD")
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    approve_build(ctx.db, ctx.cfg, second, "terminal", T0, listed_only=False)
    with pytest.raises(GatewayError) as e:                     # first is neither head nor listed since second
        approve_build(ctx.db, ctx.cfg, first, "device:7c1e2b9a40d3", T0 + 1, listed_only=True)
    assert e.value.code == "unknown_commit"
    (repo / "app" / "Main.swift").write_text("// 3\n"); run_git("commit", "-q", "-am", "app 3")
    third = run_git("rev-parse", "HEAD")
    assert approve_build(ctx.db, ctx.cfg, third, "device:7c1e2b9a40d3", T0 + 2, listed_only=True)["commit"] == third

def test_refresh_rules(tmp_path):
    ctx = make_ctx(tmp_path)
    with pytest.raises(GatewayError) as e:
        request_refresh(ctx.db, ctx.cfg, DEVICE, "wg", T0)
    assert e.value.code == "not_home"
    got = request_refresh(ctx.db, ctx.cfg, DEVICE, "lan", T0)
    req = json.loads((ctx.cfg.refresh_dir / "request.json").read_text())
    assert (req["v"], req["request_id"], req["trigger"], req["device_id"], req["device_name"]) == (
        1, got["request_id"], "device", "7c1e2b9a40d3", "iPhone")
    with pytest.raises(GatewayError) as e:
        request_refresh(ctx.db, ctx.cfg, DEVICE, "lan", T0 + 60)
    assert e.value.code == "refresh_too_soon"
    with pytest.raises(GatewayError) as e:
        request_refresh(ctx.db, ctx.cfg, {"device_id": "aaaaaaaaaaaa", "name": "iPad"}, "lan", T0 + 60)
    assert e.value.code == "refresh_running"

def test_failed_result_raises_a_notice_and_moves(tmp_path):
    ctx = make_ctx(tmp_path)
    results = ctx.cfg.refresh_dir / "results"; results.mkdir(parents=True)
    (results / "r1.json").write_text(json.dumps({"v": 1, "run_id": "9c1e2b9a-40d3-4e5f-8a9b-0c1d2e3f4a5b", "request_id": None,
        "trigger": "nightly", "started_at": "2026-11-08T10:00:00.000Z", "finished_at": "2026-11-08T10:05:00.000Z",
        "commit": "a" * 40, "xcode": {"developer_dir": "/Applications/Xcode-27.2.app/Contents/Developer", "version": "27.2", "build": "27C1"},
        "status": "failed", "devices": [{"device_id": "7c1e2b9a40d3", "name": "iPhone", "udid": "00008150-000A1B2C3D4E5F60",
        "status": "failed", "expires_at": "2026-11-10T18:00:00.000Z", "cause": "session_expired", "detail": "Your session has expired."}]}))
    (got,) = read_results(ctx.db, ctx.cfg, Notices(ctx), T0)
    assert got["status"] == "failed" and (results / "done" / "r1.json").exists() and not (results / "r1.json").exists()
    (item_id,) = [i for i in open_ids(ctx) if i.startswith("pipe:refresh-failed:")]
    from agent_inbox.store import get_item
    assert get_item(ctx.db, item_id)["ask"] == "Refresh failed on hera: session_expired · the iPhone's build expires 2026-11-10"

def test_unapproved_build_is_reported(tmp_path):
    ctx = make_ctx(tmp_path)
    assert not check_build(ctx.db, Notices(ctx), DEVICE, "b" * 40, T0)
    assert any(i.startswith("pipe:build-unapproved:") for i in open_ids(ctx))
```

`make_ctx(..., app_repo=PATH)` (extended here) writes `app_repo` into `gateway.toml`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_builds.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.builds'`.

- [ ] **Step 3: Implement `builds.py`, its calls and the command**

`{date}` in the refresh notice is the device's `expires_at` as a local date (`YYYY-MM-DD`), or, when it is `null` (C9.3), the device's reported `build.profile_expires_at` (C6.5); `detail` is sanitized and never logged. A result that fails C9.3's shape is moved to `done/` and logged by its file name only. `GET /v1/sync` passes the device's `build` to `check_build` when it changes.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_builds.py -v`
Expected: 5 passed.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/builds.py gateway/agent_inbox/api/builds.py gateway/agent_inbox/api/app.py gateway/agent_inbox/api/reads.py gateway/agent_inbox/cli.py gateway/tests/helpers.py gateway/tests/test_builds.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: approved builds, refresh requests and refresh results"
```

### Task 38: The server, startup recovery and the launchd agent

**Files:**
- Create: `gateway/agent_inbox/server.py`, `gateway/launchd/org.newartisans.agent-inbox.plist`, `gateway/tests/test_server.py`
- Modify: `gateway/agent_inbox/cli.py` (add `serve`), `gateway/README.md` (setup and loading by hand)

**Interfaces:**
- Consumes: every earlier task.
- Produces:
  - `server.build_context(cfg: Config, clock: Clock | None = None) -> Context` (the store, the tag key read once, the TLS identity and pin, the switches, the catalog, the transcripts, the copy guard, the locks, the bus, the holds, the health and notices, the engine with the holds attached).
  - `async server.startup(ctx: Context) -> dict` (`{"holds_dropped", "sends_settled", "pending_expired"}`, in this order: `holds.drop_pending_at_start`; every item in `sending` settled from its owner's record (the router row through Task 30's `router.settle_from_row(row, now, called_at, launcher_dead=False)`, `called_at` the item's entry into `sending` (its latest event's `at`), so a row still `pending` or `publishing` is `uncertain` until it changes, and a `submitting` row is `uncertain` once 90 s have passed since then, never counted from the row's `created` (§4.7, P-F3); a steward answer through `steward.settle`; a chat turn through `find_turn`), never by a new call; `expire_pending`; `compact` and `prune`; `verify_chain`, a break logged as `audit.broken` with its seq; `copy.check_files` and `check_stores`).
  - `async server.serve(cfg: Config) -> None` (`startup`, the two TLS listeners, then the loops: the engine every 5 s, whose tick runs `match_replies` (Task 34) and counts its replies as writes so the tick's notify reaches the bus (Task 27), with no separate `match_replies` loop; the catalog's three cadences, the holds, `read_results` every 60 s, maintenance (`compact`, `prune`, `expire_pending`) hourly; it stops on SIGTERM).
  - `agent-inbox serve` (`--env dev` serves the development gateway).
  - The plist: `Label` `org.newartisans.agent-inbox`; `ProgramArguments` `/bin/sh -c "/bin/wait4path /nix/store && exec /Users/johnw/src/sys/agent-inbox/gateway/bin/agent-inbox serve"`; `EnvironmentVariables` `HOME`, `PATH` (the bridge's own: `/etc/profiles/per-user/johnw/bin:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin`), `PYTHONNOUSERSITE=1`, `PYTHONUNBUFFERED=1`; `RunAtLoad` and `KeepAlive` true; `ProcessType` `Interactive`; `ThrottleInterval` 10; `WorkingDirectory` `/Users/johnw`; `StandardOutPath` and `StandardErrorPath` `/Users/johnw/.local/share/agent-inbox/launchd.log`.

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_server.py
import json, plistlib, subprocess
from pathlib import Path
from agent_inbox.server import startup
from agent_inbox.store import put_item, get_item
from agent_inbox.readers.routerstore import RouterRow
from tests.helpers import run, make_ctx, router_row

FIX = Path(__file__).parent / "fixtures"
T0 = 1794090010.0
PLIST = Path(__file__).parents[1] / "launchd/org.newartisans.agent-inbox.plist"

def d1(ctx, item_id, router_id, state):
    item = json.loads((FIX / "item_d1.json").read_text())
    item.update(id=item_id, seq=0, rev=0, display_digest="", tag="", state=state, stream=None)
    item["native"] = {**item["native"], "router_id": router_id}
    return put_item(ctx.db, item, T0, ctx.tag_key)

def test_restart_drops_holds_and_settles_sends_without_calling(tmp_path):
    ctx = make_ctx(tmp_path); calls = []
    d1(ctx, "qna:000000000001", "000000000001", "held")
    ctx.holds.place("7c1e2b9a40d3", "answer", "qna:000000000001", 3000, T0)
    d1(ctx, "qna:000000000002", "000000000002", "sending")
    d1(ctx, "qna:000000000003", "000000000003", "sending")
    rows = {"000000000002": router_row(id="000000000002", status="recorded",
                                       reply="app:7c1e2b9a40d3:screen:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"),
            "000000000003": router_row(id="000000000003", status="submitting", created=T0 - 200,
                                       reply="app:7c1e2b9a40d3:screen:1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d")}
    ctx.read_row = lambda qid: RouterRow(**rows[qid])
    async def no_calls(argv, **kw):
        calls.append(argv)
        raise AssertionError("startup must not call an owner")
    ctx.run = no_calls
    ctx.clock.advance(100)
    report = run(startup(ctx))
    assert (report["holds_dropped"], report["sends_settled"]) == (1, 2) and calls == []
    assert get_item(ctx.db, "qna:000000000001")["reason"]["text"] == "Not sent: gateway restarted"
    assert get_item(ctx.db, "qna:000000000002")["state"] == "answered"
    assert get_item(ctx.db, "qna:000000000003")["state"] == "uncertain"

def test_plist():
    subprocess.run(["plutil", "-lint", str(PLIST)], check=True, capture_output=True)
    doc = plistlib.loads(PLIST.read_bytes())
    assert doc["Label"] == "org.newartisans.agent-inbox" and doc["KeepAlive"] is True
    assert doc["ProgramArguments"][-1].endswith("/gateway/bin/agent-inbox serve")
    assert doc["EnvironmentVariables"]["PYTHONNOUSERSITE"] == "1"
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_server.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.server'`.

- [ ] **Step 3: Implement the server, the command, the plist and the README's setup**

The README's setup section lists, in order, what John does once (§16.0, §18): `gateway.toml` with hera's LAN and WireGuard addresses; the tag key, `security add-generic-password -s agent-inbox-tag-key -a johnw -T /usr/bin/security -w "$(head -c 32 /dev/urandom | base64)"`; the factor helper (Task 9); `agent-inbox approve-router` for the first router commit; then the check under launchd that the keychain read, the listener and the subprocesses' ssh raise no prompt (§18); then loading: `cp gateway/launchd/org.newartisans.agent-inbox.plist ~/Library/LaunchAgents/ && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/org.newartisans.agent-inbox.plist`; rollback: `launchctl bootout gui/$(id -u)/org.newartisans.agent-inbox` (§12.11).

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_server.py -v`
Expected: 2 passed.

- [ ] **Step 5: Run the whole suite**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest -m "not hera and not needs_r1r2" -q`
Expected: every test passes; no test touches the live conductor directory, `~/Mailbox` or the network.

- [ ] **Step 6: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/server.py gateway/agent_inbox/cli.py gateway/launchd/org.newartisans.agent-inbox.plist gateway/README.md gateway/tests/test_server.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: the server, startup recovery and the launchd agent"
```

Loading the agent is John's act at hera, after the setup above; this plan never runs `launchctl`.

### Task 39: The development gateway and its fixture fleet

**Files:**
- Create: `gateway/agent_inbox/devfleet/__init__.py`, `devfleet/fleet.py`, `devfleet/fake_cli.py`, `devfleet/panes.py`, `gateway/devbin/agent-deck` (mode 0755), `gateway/tests/test_devfleet.py`
- Modify: `gateway/launcher.py` (add four subcommands: `init-stores`, `dev-register`, `dev-bind` and `probe`), `gateway/agent_inbox/cli.py` (add `dev-fleet up|down|register|status`), `gateway/agent_inbox/config.py` (`load_config("dev")` fixes `agent_deck` and `tmux_tmpdir`), `gateway/tests/helpers.py` (add `approved_copy`, `dev_config`)

**Interfaces:**
- Consumes: `launch.call_launcher`, `data_dir` (Task 17); `routercopy.current`, `routercopy.approve` (Task 18); `store.open_store` (Task 5); `config` (Task 1).
- Produces:
  - The development gateway is `agent-inbox --env dev ...`: state `~/.local/share/agent-inbox-dev/`, port 7444, no factor, software keys and the Simulator accepted (C4.6), its own certificate, tag key, store and roster; `load_config("dev")` fixes `cfg.agent_deck = str(<gateway>/devbin/agent-deck)`, `<gateway>` being `config.py`'s `parents[1]`, and `cfg.tmux_tmpdir = state_dir / "tmux"` (production keeps `agent_deck` from `gateway.toml`, default `"agent-deck"`, and `tmux_tmpdir` `None`), so every agent-deck and tmux call, the router copy's included, reaches the fixture fleet and never the live one.
  - `fleet.FLEET` (three fixture sessions: `dev-menu`, a Claude session showing `MENU` with a transcript holding the matching `AskUserQuestion` call; `dev-prose`, a Claude session at an empty composer after a prose question; `conductor-dev-steward`, a steward whose files under `<state>/fleet/conductor/dev-steward/` hold one Questions row with rung `john` and `text_version` 1, and whose last response ends with that row's Q line, so Task 25's `steward_detail` finds it); `fleet.write_fleet(cfg) -> None` (`fleet.json` and the steward files, no tmux); `fleet.up(cfg) -> dict` (refused while `routercopy.current()` is `None`); `fleet.down(cfg) -> None`; `fleet.register(cfg) -> list[str]` (the router rows `dev-register` made); `fleet.bind_discussion(cfg, title: str) -> str` (an active discussion for that session, made by `dev-bind` through the copy's own `direct_threads.save`); `fleet.session_id(cfg, title: str) -> str`; `fleet.capture(cfg, title: str) -> str`; `fleet.status(cfg) -> dict`; `tests/helpers.approved_copy() -> CopyInfo | None` (`routercopy.current` over the production store, opened `mode=ro`; `None` if absent); `tests/helpers.dev_config(tmp_path) -> Config` (writes a development `gateway.toml`, `lan = "127.0.0.1"`, whose `conductor_dir` is the real one, and approves `approved_copy()`'s commit into its own store via `routercopy.approve(..., "terminal", listed_only=False)`, or calls `pytest.skip()` when there is none).
  - `fake_cli.main(argv: list[str]) -> int`, the fake `agent-deck` behind `devbin/agent-deck`, reading `<state>/fleet/fleet.json`: `list --json`, `session show --json <id>`, `session output --json [--if-version <v>] <id>` as agent-deck takes it (`{"unchanged": true}` when `<v>` equals the fixture's `content_version`; `--if-version` never comes with `--pane`), `session output --pane --json <id>`, `session send --json --no-tag --message-file - -- <id>` (types the text into the fixture pane with `tmux send-keys -l` and Enter, and answers `{"success": true, "tagged": false, "delivery": "submitted", "confirmation": "confirmed", ...}`), `conductor status --json`, `remote list --json` (`[]`).
  - `panes.py`: the pane programs, run as `python3 -u panes.py menu|prose|steward`, the menu one moving its selection on arrow keys and printing `RECORDED <n>` on Enter, as `director/test_discord_qna.py:1045-1062` does.
  - `launcher.py` gains four subcommands, the first three for the development gateway only (each refuses a `--data` inside `Path.home()`'s `.local/share/agent-deck/conductor`, checked before the copy is imported: exit 3, stderr `refused: live conductor data`): `init-stores` (creates empty stores with the copy's own `connect()`), `dev-register` (stdin `{"where", "session", "text", "question"}`; runs the copy's `discord_qna.register`, as the scanner does), `dev-bind` (stdin `{"where", "identity", "context", "request"}`; runs the copy's `direct_threads.save` and marks the discussion `active`) and, read-only and allowed everywhere, `probe` (prints one JSON object with exactly these keys: `router_db` (`discord_qna.DB`), `task_log` (`discord_qna.TASK_LOG`), `discussion_db` (`direct_threads.DB`), `state` (`monitor_sessions.STATE`) and `log` (`monitor_sessions.LOG`), each the repointed path as a string (C8.7), and `question_ids`, `SELECT id FROM questions ORDER BY rowid` through the copy's `discord_qna.connect()`, the ids in rowid order).

- [ ] **Step 1: Write the failing tests**

```python
# gateway/tests/test_devfleet.py
import json, os, shutil, subprocess
from pathlib import Path
import pytest
from agent_inbox.config import load_config
from agent_inbox.devfleet import fleet, fake_cli
from tests.helpers import dev_config
from tests.test_launcher import STUBS

def dev(tmp_path):
    (tmp_path / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "127.0.0.2"\n')
    return load_config("dev", state_dir=tmp_path)

def test_dev_configuration_points_at_the_fixtures(tmp_path):
    cfg = dev(tmp_path)
    assert cfg.agent_deck.endswith("gateway/devbin/agent-deck") and cfg.tmux_tmpdir == tmp_path / "tmux" and cfg.port == 7444

def test_fake_cli_lists_the_fixture_sessions(tmp_path, capsys, monkeypatch):
    cfg = dev(tmp_path)
    fleet.write_fleet(cfg)                      # fleet.json and the steward files, no tmux
    monkeypatch.setenv("AGENT_INBOX_STATE", str(tmp_path))
    assert fake_cli.main(["list", "--json"]) == 0
    titles = sorted(row["title"] for row in json.loads(capsys.readouterr().out))
    assert titles == ["conductor-dev-steward", "dev-menu", "dev-prose"]
    assert fake_cli.main(["remote", "list", "--json"]) == 0 and json.loads(capsys.readouterr().out) == []

@pytest.mark.parametrize("sub", ["init-stores", "dev-register", "dev-bind"])
def test_launcher_refuses_dev_commands_on_live_data(tmp_path, sub):
    home = tmp_path / "home"
    live = home / ".local/share/agent-deck/conductor/director"; live.mkdir(parents=True)
    code = tmp_path / "copy" / "director"; code.mkdir(parents=True)
    for name, text in STUBS.items():
        (code / name).write_text(text)
    out = subprocess.run(["python3", "-I", str(Path(__file__).parents[1] / "launcher.py"), "--code", str(code),
                          "--data", str(live), sub], input="{}", capture_output=True, text=True,
                         env={**os.environ, "HOME": str(home)})
    assert (out.returncode, out.stderr.strip()) == (3, "refused: live conductor data")

@pytest.mark.hera
def test_fleet_comes_up_on_its_own_socket(tmp_path):
    if not shutil.which("tmux"):
        pytest.skip("tmux absent")
    cfg = dev_config(tmp_path)
    try:
        status = fleet.up(cfg)
        assert status["sessions"] == 3 and (tmp_path / "tmux").exists()
        assert "Enter to select" in fleet.capture(cfg, "dev-menu")
    finally:
        fleet.down(cfg)
```

(`fake_cli` finds the development state through `AGENT_INBOX_STATE`. `devbin/agent-deck` exits 2, running nothing, when `TMUX_TMPDIR` is unset, since the fake's sends would otherwise reach the live tmux server, and it sets an unset `AGENT_INBOX_STATE` to `$TMUX_TMPDIR`'s parent, since `cfg.tmux_tmpdir` is `<state>/tmux` and Tasks 13 and 17 pass it to the catalog's and the launcher's calls.)

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_devfleet.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'agent_inbox.devfleet'`.

- [ ] **Step 3: Implement the fleet, the fake CLI, the panes and the launcher's four subcommands**

`dev-fleet up` writes the fleet, starts a tmux server with `TMUX_TMPDIR=<state>/tmux` and one session per fixture, creates the fleet's `director/` stores through `init-stores` with the approved copy, and an empty `state.json`; `dev-fleet register` registers the menu through `dev-register` and writes a pass result naming its page, so the development gateway sees exactly what the scanner would make; `dev-fleet down` kills that tmux server only. The Simulator pairs with the development gateway at `127.0.0.1:7444`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_devfleet.py -v`
Expected: 6 passed (5 where tmux is absent or no approved router copy exists, the hera test skipped).

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/agent_inbox/devfleet gateway/devbin/agent-deck gateway/launcher.py gateway/agent_inbox/cli.py gateway/agent_inbox/config.py gateway/tests/helpers.py gateway/tests/test_devfleet.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: the development gateway and its fixture fleet"
```

### Task 40: End to end on hera: one store, an answer through the copy, a chat turn

**Files:**
- Create: `gateway/tests/test_e2e.py`

**Interfaces:**
- Consumes: Tasks 17, 18, 31, 33 and 39; R1 and R2 in John's approved router copy (C8.2, C8.4).
- Produces: no code; three tests marked `hera`, the second and third also `needs_r1r2`, which skip unless the approved copy's `discord_qna.py` contains `"principal"` and its `direct_threads.py` defines `submit_main`: the skip is the helper `skip_unless_r1r2(cfg)`, written in `test_e2e.py` and called first in the second and third tests.

- [ ] **Step 1: Write the tests**

```python
# gateway/tests/test_e2e.py
import json, subprocess, sys
from pathlib import Path
import pytest
from agent_inbox.routercopy import vendor, COPY_FILES, current
from agent_inbox.server import build_context, startup
from agent_inbox.devfleet import fleet
from agent_inbox.api.app import build_app
from agent_inbox.store import get_item, get_messages, open_store
from agent_inbox.readers.routerstore import read_row
from agent_inbox.readers.discussions import find_turn
from agent_inbox.launch import data_dir
from agent_inbox.clock import ts
from tests.helpers import run, client_for, signed, enrol, dev_config

ANSWER_ID = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
MESSAGE_ID = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"

CONDUCTOR = Path.home() / ".local/share/agent-deck/conductor"
LAUNCHER = Path(__file__).parents[1] / "launcher.py"
pytestmark = pytest.mark.hera

def head():
    return subprocess.run(["git", "-C", str(CONDUCTOR), "rev-parse", "HEAD"], check=True, capture_output=True, text=True).stdout.strip()

def skip_unless_r1r2(cfg):
    copy = current(open_store(cfg.store_path), cfg)
    assert copy is not None
    director = copy.dir / "director"
    if "principal" not in (director / "discord_qna.py").read_text() or \
            "def submit_main" not in (director / "direct_threads.py").read_text():
        pytest.skip("R1 and R2 are not yet in the approved router copy")

def test_copy_and_live_tree_share_one_store(tmp_path):
    commit = head()
    live = tmp_path / "live" / "director"; live.mkdir(parents=True)
    for name in COPY_FILES:                     # the "live tree": the same files, from git objects, in another place
        (live / name).write_bytes(subprocess.run(["git", "-C", str(CONDUCTOR), "show", f"{commit}:director/{name}"],
                                                 check=True, capture_output=True).stdout)
    copy = vendor(CONDUCTOR, commit, tmp_path / "router")
    scanner = ("import sys; sys.path.insert(0, sys.argv[1]); import discord_qna as q; db = q.connect(); "
               "db.execute(\"INSERT INTO questions VALUES ('0123456789ab','local/x','{}','{}','f','pending',1.0,NULL,NULL)\"); db.commit()")
    subprocess.run([str(CONDUCTOR / "venv/bin/python3"), "-I", "-c", scanner, str(live)], check=True)
    out = subprocess.run([str(CONDUCTOR / "venv/bin/python3"), "-I", str(LAUNCHER), "--code", str(copy.dir / "director"),
                          "--data", str(live), "probe"], check=True, capture_output=True, text=True)
    probe = json.loads(out.stdout)
    assert probe["router_db"] == str(live / "discord-qna.sqlite3") and probe["question_ids"] == ["0123456789ab"]

@pytest.mark.needs_r1r2
def test_answer_through_the_copy_types_into_the_fixture_pane(tmp_path):
    cfg = dev_config(tmp_path)
    skip_unless_r1r2(cfg)
    try:
        fleet.up(cfg)
        (row_id,) = fleet.register(cfg)
        ctx = build_context(cfg); run(startup(ctx)); run(ctx.engine.tick())
        device = enrol(ctx)
        item = get_item(ctx.db, f"qna:{row_id}")
        body = {"answer_id": ANSWER_ID, "choice": "1", "condition": None, "display_digest": item["display_digest"],
                "given_at": ts(ctx.clock.now()), "hold_ms": 0, "outbox": False, "path": "screen"}
        async def go():
            async with client_for(build_app(ctx)) as c:
                r = await signed(c, "POST", f"/v1/items/qna:{row_id}/answer", body=json.dumps(body).encode(),
                                 keyid=device + ".sig", scalar=1, created=int(ctx.clock.now()))
                assert r.status == 202
                await ctx.holds.tick(ctx.clock.now())
        run(go())
        assert "RECORDED 1" in fleet.capture(cfg, "dev-menu")
        row = read_row(data_dir(cfg) / "discord-qna.sqlite3", row_id)
        assert (row.status, row.reply) == ("recorded", f"app:{device}:screen:{ANSWER_ID}")
        assert get_item(ctx.db, f"qna:{row_id}")["answer"]["receipt"]["state"] == "recorded"
    finally:
        fleet.down(cfg)

@pytest.mark.needs_r1r2
def test_chat_turn_through_r2_submit(tmp_path):
    cfg = dev_config(tmp_path)
    skip_unless_r1r2(cfg)
    try:
        fleet.up(cfg)
        fleet.bind_discussion(cfg, "dev-prose")
        ctx = build_context(cfg); run(startup(ctx)); run(ctx.engine.tick())
        device = enrol(ctx)
        chat_id = "chat:" + fleet.session_id(cfg, "dev-prose")
        body = {"message_id": MESSAGE_ID, "text": "Append speed most.", "as_command": False, "confirm": None, "hold_ms": 0}
        async def go():
            async with client_for(build_app(ctx)) as c:
                r = await signed(c, "POST", f"/v1/chats/{chat_id}/messages", body=json.dumps(body).encode(),
                                 keyid=device + ".sig", scalar=1, created=int(ctx.clock.now()))
                assert r.status == 202
                await ctx.holds.tick(ctx.clock.now())
        run(go())
        turn = find_turn(data_dir(cfg) / "direct-threads.sqlite3", f"app:{device}:{MESSAGE_ID}")
        assert (turn.state, turn.body) == ("received", "Append speed most.")
        john = [m for m in get_messages(ctx.db, chat_id, None, 20)[0] if m["from"] == "john"]
        assert john[0]["delivery"]["state"] == "saved"
    finally:
        fleet.down(cfg)
```

`dev_config(tmp_path)` (Task 39) writes a development `gateway.toml` (`lan = "127.0.0.1"`) whose `conductor_dir` is the real one, and approves `approved_copy()`'s commit, the production store's, into its own store via `routercopy.approve(..., "terminal", listed_only=False)`, or calls `pytest.skip()` when there is none, so `routercopy.current` finds John's approved copy; `skip_unless_r1r2(cfg)` takes `routercopy.current(open_store(cfg.store_path), cfg)` (`None` fails the test) and calls `pytest.skip` unless its `director/discord_qna.py` contains `"principal"` and its `director/direct_threads.py` defines `submit_main`; `ANSWER_ID` and `MESSAGE_ID` are fixed lowercase UUIDs. The second and third tests import `build_context`, `startup` (Task 38), `fleet` (Task 39), `build_app` (Task 12), `get_item`, `get_messages` (Task 5), `read_row`, `find_turn` (Task 14), `data_dir` (Task 17), `ts` (Task 1) and the helpers.

- [ ] **Step 2: Run them on hera**

Run: `cd /Users/johnw/src/sys/agent-inbox/gateway && .venv/bin/python -m pytest tests/test_e2e.py -v -m hera`
Expected: the first passes; the other two pass once John's approved copy contains R1 and R2, and skip before.

- [ ] **Step 3: The supervised remote deliveries (with John)**

On John's word, one supervised answer and one supervised chat turn to two sessions on andoria-08, one of them running a doorbell (§7.4 step 7, §18). When both land as expected, set `remote_delivery_proven = true` in `gateway.toml`; until then remote turns read `· outcome may be unconfirmed`.

- [ ] **Step 4: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add gateway/tests/test_e2e.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "gateway: end-to-end tests on hera's fixture fleet"
```

---

## Coverage map

| Design or contract | Task |
|---|---|
| §12.1 listener, own certificate, IPv4 only (C0.1, CC-1, CC-2) | 7, 12, 38 |
| §12.2 readers, `mode=ro`, named fields only, `command` dropped | 13, 14, 15, 16, 17 |
| §13.7 one sanitizer (C0.4) | 4, every shaper |
| §4.3 sources and §4.6 risk, present tense, protected share | 19, 20, 21, 22, 23 |
| §4.7 lifecycle, §5.3 counts (C1.4, C2.6) | 24 |
| §4.8 withdrawal rows marked slice 1; §4.9 ids, idempotency, one answer wins | 25, 26, 31 |
| §12.6 event log, sync, SSE, compaction, 410 (C2) | 5, 27, 28 |
| §13.3 pairing with hera's factor, keys, rekey (C6) | 9, 10, 12 |
| §13.4 request signatures (C4) | 8, 12 |
| §12.7 the answer path's checks 0 to 9 | 12, 31 |
| §6.6 persisted undo hold (C2.3, CC-17) | 29 |
| §12.1 router copy, hashes, schema drift, refresh, `approve-router` | 17, 18 |
| R1 caller (C8.2), R2 submitter (C8.4) | 30, 33, 40 |
| Steward sender, grammar check, `text_version` gate (C8.5, C8.6) | 21, 32, 34, 35 |
| §7 chats, §7.6 waits, Done for now | 22, 33, 34 |
| §6.10 Not a question, `noise` | 32 |
| §12.9 audit chain, whole signature headers, answer ids for the devices' journals | 6, 31, 36 |
| §12.10 health, daily reconciliation, missed menus | 23, 36 |
| §13.9 rate limits and breaker; §13.10 kill switch | 11 |
| §12.9 logging rule | 1, 13 |
| §14.3 refresh request and results; `approve-build`; build check (C9) | 37 |
| §16.1 measurements | 19, 36 |
| §18 development gateway, fixture sessions, copy of the router's store | 39 |
| §18 tests: copy and scanner share one store; restart mid-hold and mid-send; a fixture per source | 40, 38, 20 to 23 |
| launchd plist loaded by hand | 38 |
