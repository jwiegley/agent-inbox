# Gateway Dialog (Phase 2A) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** John can talk to any session from the app: Reply and Chat on a card, No, then chat on a permission dialog, a prose question as its session's chat, a chat with any session the catalog lists, and Send again. The development fleet answers back, so that every one of these paths runs end to end on hera without touching anything live.

**Architecture:** The gateway already sends to conductors and stewards by its own route (agent-deck `session send --no-wait --require-input-prompt`, the reply matched from the transcript). This plan generalises that route to every listed session as "the direct route" (C8.6). It adds the Reply and held-Chat calls, which reach R6 and R8 through the launcher's existing `router` subcommand under three new ops. The gateway learns which director changes the approved copy carries from markers in the copy (C8.9), and escapes are shaped from those markers and the snapshot's marks (C1.2). The fixture fleet gains transcripts that change, a steward that answers in its grammar, menu and permission panes that close once answered, and development-only scanner and worker stand-ins.

**Tech Stack:** Python 3.14, aiohttp, SQLite (the gateway's store), pytest (`filterwarnings = error`), tmux on the fixture fleet's own socket, the conductor venv's interpreter for the launcher (stdlib plus the copy).

**Spec:** `docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` and `docs/superpowers/specs/2026-11-07-agent-inbox-design.md` as amended at 4c88eb8 on work/docs-2. Also binding: the coordinator's rulings, `/Users/johnw/Products/agent-inbox-design/notes/scope-2/rulings.md`. The scope this plan answers is `/Users/johnw/Products/agent-inbox-design/notes/scope-2/gateway-dialog.md`.

**Branch and worktree:** `work/gateway-2` in `/Users/johnw/Products/agent-inbox-gateway`. Every path below is relative to that worktree. Every command runs from `/Users/johnw/Products/agent-inbox-gateway/gateway`, whose `.venv` exists.

## Global Constraints

- Nothing touches hera's live state: no `launchctl`, nothing written under `~/.local/share/agent-inbox` or `~/.local/share/agent-deck`, no write to the live conductor (`git log`, `git show` and reads only), no tmux server but a test's own or the fixture fleet's, no real agent-deck or agent-mail called by a test that sends, no device and no keychain. Things run on the development gateway (`--env dev`, state under `~/.local/share/agent-inbox-dev`, port 7444) and its fixture fleet.
- Development launcher subcommands (`init-stores`, `dev-register`, `dev-bind`, `dev-scan`, `dev-tick`) exit 3 with nothing on stdout and nothing of the copy imported for a `--data` inside `~/.local/share/agent-deck/conductor` by any name (`in_live_conductor`). The production engine has no scan or tick path (§7.4 step 3).
- Commits are signed (`git commit -S`; hera signs with GnuPG) and name their paths explicitly (`git add <paths>`, `git commit -S -m "<msg>" -- <paths>`). End each message with the executing session's attribution lines. No push, rebase, reset or amend.
- Every line John reads is a vocabulary row: `agent_inbox/vocab.py` for the gateway, pinned row for row to the contracts by `tests/test_vocab.py`. No line is written inline in any other module.
- No invisible characters anywhere: no U+00A0, no zero-width or bidi characters, no tabs in Python sources. Tests name U+2028 and U+2029 only as the escapes `\u2028` and `\u2029`, never as the characters themselves.
- TDD: each task writes its failing test first, sees it fail, implements, sees it pass, then commits.
- Tests: `.venv/bin/python -m pytest -W error <files> -q`. Fixture-fleet tests are marked `hera` and run as `env -u TMUX .venv/bin/python -m pytest -W error -m hera <files> -q`. Every task's pass step ends with the whole suite but the fixture fleet's, `.venv/bin/python -m pytest -W error -q -m 'not hera'`, so that an existing test a change breaks is found in the task that broke it. An existing test whose expectation the contracts change is amended in the task that changes it, and the task names it.
- Every CLI call in a test passes `--state-dir` under its `tmp_path`, so that no test acts on `~/.local/share/agent-inbox-dev` or its fleet.
- The direct route keeps the wire value `conductor` for `chat.route`, `escapes.chat.via` and `source`. No new enum value.
- A Reply's and a No, then chat's text: one line of 1 to 2,000 characters (`REPLY_MOST = 2000`, CC-24, CC-50). The order is C3.3's: `empty_text`, then `text_too_long` with `{n}` 2000, then 422 `one_line` (`One line only: no line break or tab.`) for a line break, a tab or any control character in the text as John sent it, before the sanitizer removed or changed any of them. A chat message keeps 4,000.
- The gateway's own always-allow check: `PERSISTENT_CHOICE = re.compile(r"^Yes, and don't ask again(?: for .+)?$")`, applied to every `permission` card whatever `one_time` says (C1.2).
- `message` paths: `^app:(?:[0-9a-f]{12}:(?:screen|swipe|keyboard|text|chat)|ha:(?:iphone|watch)):<uuid>$` (C8.2, C8.8).
- Router ops: `answer`, `text`, `chat`, `no-then-chat`. The gateway sends an op only to a copy whose `discord_qna.APP_OPS` holds it (C8.8). A copy with no `APP_OPS` takes `answer` alone.
- Capabilities (C8.9): `r1` is `discord_qna` defining `app_main`; `r2` is `direct_threads` defining `submit_main`; `r6` is `APP_OPS` holding `text` and `chat`; `r8` is `APP_OPS` holding `no-then-chat`. Unreadable capabilities count as all false, so the gateway fails closed.
- The copy is the six modules plus `command_judge.py` and `turn_reader.py` wherever the approved commit holds them. `command_judge.JUDGMENT_LOG` is pointed at `<data>/command-judgments.log` (C8.7).
- Holds: `hold_ms` 0 to 10,000. Op `chat` joins C2.3's list. Neither a Reply nor a held Chat ever comes from the outbox: their bodies carry no `given_at` and no `outbox`, and `answer.given_at` is the gateway's acceptance time (C3.3).
- agent-deck 1.16.38's send readings (C8.6): sent when it exits 0 with `success: true`, `tagged: false` and either `submitted: true` or `delivery: queued`. Not sent, with Send again, when `success: false` and the `delivery` is `composer_blocked`, `target_busy` or `acceptance_refused`, or `menu_open` with an error ending `no keys typed`. Refused when it exits 2 with a `code` and no `delivery`, or could not be started. Everything else is uncertain. Nothing is sent again.
- Missed menu (§4.3 row 19): `MISSED_MENU_AFTER_S = 180`, counted from the later of the menu's first sighting and the close of the session's last item that asked a question.
- The fleet loop runs `dev-scan` every 60 s and `dev-tick` every 5 s (C8.7).

## Review Focus

1. **A Reply or a No, then chat whose text carries a line break, a CR, a tab or another control character.** Dictation and paste both produce these, and a CR typed into a menu's text field is Enter. Expected: 422 `one_line` before any hold, nothing typed. Test in Task 9, `test_reply_refuses_every_line_break_and_control_character`, and Task 10.
2. **A permission snapshot that serves the always-allow row**, through a bad `one_time` mark or a two-row dialog relabelled. Expected: the row is never served, never sent as `expected_label`, the card needs the pane, and `router.bug` is logged. Tests in Task 3, `test_always_allow_never_served_whatever_one_time_says`, and Task 8, `test_op_payload_refuses_an_always_allow_label_before_any_call`.
3. **A message to a session that is working or shows a menu or a draft.** Expected: the right one of `Queued; the session is working`, `Not sent: the session is working`, or `Not sent: a menu or a draft is open in the session`, with Send again where nothing was typed, and never a silent uncertain. Test in Task 4, `test_agent_deck_refusals_read_as_their_lines`.
4. **The same prose question shown twice**, as a stored `page:` from before the upgrade beside its new chat message, or again after a restart. Expected: one chat message per page key, and the old page closed `superseded`. Test in Task 6, `test_a_stored_prose_page_closes_superseded_and_never_doubles`.
5. **A gateway restart while a No, then chat's text is `sending` by the direct route with no send row yet.** Expected: settled `held_unsent` with Send again, never sent by the gateway. Test in Task 10, `test_restart_settles_an_orphaned_no_then_chat_message_held_unsent`.

## What this plan needs from the other three plans, and in what order

- **Docs (work/docs-2):** the amended contracts (4c88eb8) merged into work/gateway-2 before Task 1, because `tests/test_vocab.py` pins the vocabulary to `docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` in the same repository.
- **Director plan (work/agent-inbox-r5-r8):** none of Tasks 1 to 13 waits on it, since their tests use stub copies and `fake_runner`. Task 14 commits with its R6 and R8 cases skipping, and its last step, which commits nothing, runs them once a director commit carries `APP_OPS` (R6, then R8), the snapshot marks `escapes` and `one_time`, `op` and `body_typed` on stdout, and the reasons `no_text_path`, `draft_mismatch` and `always_allow`. That commit must be in the conductor's git objects; it is, because the director worktree shares the live conductor's repository. Task 12's fixture panes stand in for Claude's own rendering of "Type something.", "Chat about this" and the No row until the director plan's capture (ruling 5) lands. When it does, the constants in `panes.py` are replaced by the captured text, and its test pins them. The director plan must also say in its R8 commit whether the No row takes text (`body_typed` true or false). The fixture supports both.
- **App plan (work/app-2):** it consumes the shapes this plan serves: Reply's 202 with `receipt` and `message_id`; held Chat's 202 with `chat_id`; op `chat`; the codes `one_line` and `draft_mismatch`; the receipts `held`/`reply`, `held`/`chat` and `held`/`no_then_chat`; and the delivery lines. The two branches should merge to main together, gateway first: an app build that predates them treats a held Chat's 202 as an error.
- **Mac plan (work/mac):** MAC-6 (platform `macos`, `roster_guard` in the pairing body and the roster) stays the Mac plan's, in `agent_inbox/pairing.py` and the roster serializer. It must not edit `vocab.py`. Task 1 carries C11.1's three amended Mac lines (`roster_required`, `sig_required`, `breaker_tripped`), because the pinning test compares the whole table.

## File map

- Create `agent_inbox/copycaps.py`: the `Capabilities` record, reading, keeping and failing closed.
- Create `agent_inbox/shape/escapes.py`: C1.2's escape rules and `PERSISTENT_CHOICE`, used by cards, pages, chats and `lifecycle.close`.
- Create `agent_inbox/api/dialog.py`: the Reply call, the held Chat call, their appliers, and what a recorded held Chat writes.
- Create `agent_inbox/devfleet/talkback.py`: stdlib-only. Live fixture state, transcript appends and scripted replies, used by `fake_cli` and `panes`.
- Create `agent_inbox/devfleet/fixture_steward.py`: stdlib-only. The fixture steward's answers in its grammar.
- Modify `launcher.py`, `agent_inbox/routercopy.py`, `agent_inbox/server.py`, `agent_inbox/vocab.py`, `agent_inbox/sanitize.py`, `agent_inbox/lifecycle.py`, `agent_inbox/holds.py`, `agent_inbox/engine.py`, `agent_inbox/withdrawal.py`, `agent_inbox/shape/{cards,pages,chats}.py`, `agent_inbox/executors/{conductor,router}.py`, `agent_inbox/api/{writes,chats}.py`, `agent_inbox/devfleet/{fake_cli,fleet,panes}.py`, `agent_inbox/cli.py`, `README.md`, `pyproject.toml`.
- Tests: new `tests/test_copycaps.py`, `tests/test_reply.py`, `tests/test_held_chat.py`, `tests/test_session_chats.py`, `tests/test_talkback.py`, `tests/test_e2e_dialog.py`. Extend `tests/helpers.py` (Tasks 2, 4 and 14) and the existing `tests/test_*.py` named per task.

---

### Task 1: The vocabulary of phase 2A, pinned to the amended contracts

**Files:**
- Modify: `gateway/agent_inbox/vocab.py:12-80` (REFUSALS), `:106-133` (RECEIPTS, HELD_UNTITLED), `:138-159` (REASONS), `:178-193` (DELIVERY)
- Modify: `gateway/agent_inbox/api/writes.py:539-547` (`_held_receipt` reads `HELD_UNTITLED[None]`)
- Test: `gateway/tests/test_vocab.py`; amend `gateway/tests/test_limits.py:399`

**Interfaces:**
- Consumes: the contracts at 4c88eb8.
- Produces:
  - `REFUSALS["one_line"]`. `REPLY_MOST: int = 2000`.
  - `RECEIPTS[("held", "reply")]`, `[("held", "chat")]`, `[("held", "no_then_chat")]`, `[("refused", "draft_mismatch")]`.
  - `HELD_UNTITLED: dict[str | None, str]`, keyed by the held receipt's code.
  - `REASONS["answered_chat"]`.
  - `DELIVERY` keys `("sent", "conductor-remote-unproven")`, `("sent", "queued")`, `("sent", "queued-remote-unproven")`, `("held_unsent", "working")`, `("held_unsent", "menu")`.
  - `SENDING_LINE = DELIVERY[("sending", None)]`, the keyless `Sending` of a Reply's and a held Chat's sending receipt (C11.0).

- [ ] **Step 1: Bring the amended contracts into the branch**

```bash
git -C /Users/johnw/Products/agent-inbox-gateway merge -S --no-ff work/docs-2 -m "Merge work/docs-2: phase 2A's amended contracts and plans"
```
Expected: a merge commit. `docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` now holds `### 8.8 R6 and R8`.

- [ ] **Step 2: Write the failing tests**

In `tests/test_vocab.py`, amend the three counts and `DELIVERY_LINES`, and amend `test_the_held_line_without_its_title_is_an_entry_of_its_own` (line 429 and 430) to read `HELD_UNTITLED[None]` where it reads `HELD_UNTITLED`. In `tests/test_limits.py:399`, the `breaker_tripped` row's line becomes C11.1's amended one, `Answers paused: too many in a short time. Clear it from a paired device's roster.`. Then add:

```python
QUEUED_CELL = ("`sent`, conductor route, `queued` (a working Claude session took it into its composer's queue, "
               "C8.6)")
# added to DELIVERY_LINES
#   ("sent", "conductor-remote-unproven"): ("`sent`, conductor route", 1),
#   ("sent", "queued"): (QUEUED_CELL, 0), ("sent", "queued-remote-unproven"): (QUEUED_CELL, 1),
#   ("held_unsent", "working"): ("`held_unsent`", 1), ("held_unsent", "menu"): ("`held_unsent`", 2),

def test_phase_2a_refusals():
    assert len(REFUSALS) == 68 and len(contract_table("11.1")) == 68
    assert REFUSALS["one_line"] == (422, "One line only: no line break or tab.")
    assert REFUSALS["resend_needs_pane"] == (422, "Not sent: the session is no longer listed.")
    assert REFUSALS["roster_required"] == (
        403, "This needs the roster key (Face ID, Touch ID, Apple Watch or the login password).")
    assert REFUSALS["sig_required"] == (403, "The roster key is only for approvals.")
    assert REFUSALS["breaker_tripped"] == (
        503, "Answers paused: too many in a short time. Clear it from a paired device's roster.")
    assert REPLY_MOST == 2000

def test_phase_2a_receipts_reasons_and_lines():
    assert RECEIPTS[("held", "reply")] == "Replied · {title} · Undo"
    assert RECEIPTS[("held", "chat")] == "Chat · {title} · Undo"
    assert RECEIPTS[("held", "no_then_chat")] == "No, then chat · {title} · Undo"
    assert RECEIPTS[("refused", "draft_mismatch")] == "Not sent: the typed text did not match; nothing entered"
    assert REASONS["answered_chat"] == ("Continued in the chat", "Answered {key}, then chat")
    assert len(contract_table("1.5")) == 21
    assert DELIVERY[("sent", "queued")] == "Queued; the session is working"
    assert DELIVERY[("held_unsent", "working")] == "Not sent: the session is working"
    assert DELIVERY[("held_unsent", "menu")] == "Not sent: a menu or a draft is open in the session"
    assert SENDING_LINE == "Sending"

def test_untitled_held_lines_are_c11_0s():
    text = CONTRACTS.read_text(encoding="utf-8")
    assert HELD_UNTITLED == {None: "Answered {key} · Undo", "reply": "Replied · Undo", "chat": "Chat · Undo",
                             "no_then_chat": "No, then chat · Undo"}
    assert all(f"`{line}`" in text for line in HELD_UNTITLED.values())
```

- [ ] **Step 3: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_vocab.py -q`
Expected: FAIL, with `KeyError: 'one_line'`, the counts at 67 and 20, and `test_delivery_lines_are_c11_4` naming the queued cell.

- [ ] **Step 4: Amend the tables in `agent_inbox/vocab.py`**

Copy each row verbatim from C11.1, C11.2, C1.5 and C11.4. `HELD_UNTITLED` becomes the dict above. `_held_receipt` in `api/writes.py` reads `HELD_UNTITLED[None]`. The module docstring's C11.5 sentence stays.

- [ ] **Step 5: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_vocab.py tests/test_limits.py tests/test_item_writes.py tests/test_answer.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git commit -S -m "gateway: phase 2A's vocabulary, pinned to the amended contracts" -- gateway/agent_inbox/vocab.py gateway/agent_inbox/api/writes.py gateway/tests/test_vocab.py gateway/tests/test_limits.py
```

---

### Task 2: What the approved copy carries (capabilities, and the copy's two optional files)

**Files:**
- Create: `gateway/agent_inbox/copycaps.py`
- Modify: `gateway/launcher.py:57-63` (`point_data_at`), `:162-165` (SUBCOMMANDS), `:194-211` (`main`); `gateway/agent_inbox/routercopy.py:56-60` (COPY_FILES, PATHSPECS, NO_COPY), `:75-115` (`vendor`, `verify`), `:154-181` (`router_status` files), `:218-242` (`_checked_copy`, `_record_approval`), `:292-304` (`CopyGuard.status`); `gateway/agent_inbox/server.py` (`_check_copy`)
- Modify: `gateway/tests/helpers.py:287-311` (`ApprovedCopy.status`, `approve_copy`) and a new `set_capabilities`
- Test: `gateway/tests/test_launcher.py`, `gateway/tests/test_routercopy.py`, create `gateway/tests/test_copycaps.py`, `gateway/tests/test_health.py`

**Interfaces:**
- Consumes: `launch.call_launcher(cfg, copy_dir, sub, payload, timeout, run=...)`, `readers.run.run_json`.
- Produces:
  - `copycaps.Capabilities(r1: bool = False, r2: bool = False, r6: bool = False, r8: bool = False)`, frozen, with `as_json() -> dict`, and `copycaps.NONE`.
  - `copycaps.parse(data: object) -> Capabilities`: exactly the four keys, each a bool, else `NONE`.
  - `copycaps.read(cfg: Config, copy_dir: Path) -> Capabilities`: synchronous. It runs `asyncio.run(call_launcher(cfg, copy_dir, "capabilities", None, 30, run=run_json))` and parses its stdout; any failure gives `NONE`. It is called only off the event loop: `_checked_copy` runs in `asyncio.to_thread` for the phone, and the terminal's `approve` has no loop.
  - `copycaps.of(db: sqlite3.Connection) -> Capabilities`: `parse(meta.router_copy["capabilities"])`, else `NONE`.
  - `async copycaps.refresh(ctx: Context) -> Capabilities`: re-reads the approved copy through `asyncio.to_thread(read, ...)` and rewrites its record.
  - `routercopy.NO_COPY` gains `"capabilities": NONE.as_json()`, all false.
  - `routercopy.OPTIONAL_COPY_FILES = ("command_judge.py", "turn_reader.py")`.
  - `routercopy.copy_files(info: CopyInfo) -> tuple[str, ...]`.
  - `CopyGuard.status()["capabilities"]`.
  - `launcher.point_data_at(data, monitor_sessions, discord_qna, direct_threads, command_judge=None) -> None`.
  - In `tests/helpers.py`:
    - `approve_copy` records `"capabilities": {"r1": True, "r2": True, "r6": False, "r8": False}` in `meta.router_copy`, the slice-1 copy's markers, so that every `make_ctx` context serves slice 1's cards as before.
    - `ApprovedCopy.status()` adds `"capabilities": copycaps.NONE.as_json() | {"r1": True, "r2": True}`.
    - `set_capabilities(ctx: Context, caps: Capabilities) -> None` rewrites that key of `meta.router_copy`. A test that needs R6 or R8 calls it.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_launcher.py
@pytest.mark.parametrize("qna,threads,expected", [
    ("", "", {"r1": False, "r2": False, "r6": False, "r8": False}),
    ("def app_main(event): pass\n", "def submit_main(): pass\n", {"r1": True, "r2": True, "r6": False, "r8": False}),
    ("APP_OPS = ('answer', 'text', 'chat')\n", "", {"r1": False, "r2": False, "r6": True, "r8": False}),
    ("APP_OPS = ('answer', 'text', 'chat', 'no-then-chat')\n", "", {"r1": False, "r2": False, "r6": True, "r8": True}),
    ("APP_OPS = ('answer', 'text')\n", "", {"r1": False, "r2": False, "r6": False, "r8": False}),
    ("APP_OPS = ('answer', 'no-then-chat')\n", "", {"r1": False, "r2": False, "r6": False, "r8": True}),
])
def test_capabilities_reads_the_copys_markers_and_no_store(tmp_path, qna, threads, expected):
    got, code, data = launch(tmp_path, "capabilities", {}, extra={"discord_qna.py": qna, "direct_threads.py": threads})
    assert got == expected and list(data.iterdir()) == []

def test_command_judge_log_is_pointed_at_the_data_when_the_copy_holds_it(tmp_path):
    got, _, data = launch(tmp_path, "router", {}, extra={"command_judge.py": "JUDGMENT_LOG = None\n",
        "discord_qna.py": "def main():\n    import command_judge, json\n    print(json.dumps(str(command_judge.JUDGMENT_LOG)))\n"})
    assert got == str(data / "command-judgments.log")
```
(`launch` gains `extra: dict[str, str] = {}`, whose texts are appended to, or added beside, `STUBS`.)

```python
# tests/test_copycaps.py
def test_parse_fails_closed():
    assert parse({"r1": True, "r2": True, "r6": True, "r8": True}) == Capabilities(True, True, True, True)
    for bad in (None, [], {"r1": True}, {"r1": 1, "r2": True, "r6": True, "r8": True},
                {"r1": True, "r2": True, "r6": True, "r8": True, "r9": True}):
        assert parse(bad) == NONE

OTHER_COPY = "89abcdef" * 5  # a commit of C0.5's form, not make_ctx's APPROVED_COPY

def test_approval_keeps_the_copys_capabilities_and_status_shows_them(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    monkeypatch.setattr(copycaps, "read", lambda cfg, d: Capabilities(True, True, True, False))
    info = CopyInfo(OTHER_COPY, ctx.cfg.router_copy_dir / OTHER_COPY, {name: "0" * 64 for name in COPY_FILES})
    monkeypatch.setattr(routercopy, "_checked_copy", lambda cfg, approved, commit, by, *, listed_only: (
        info, True, copycaps.read(cfg, info.dir)))
    routercopy.approve(ctx.db, ctx.cfg, OTHER_COPY, "terminal", CTX_NOW, listed_only=False)
    assert of(ctx.db) == Capabilities(True, True, True, False)
    assert CopyGuard(ctx.db, ctx.cfg, ctx.switches).status()["capabilities"] == {
        "r1": True, "r2": True, "r6": True, "r8": False}

def test_no_copy_carries_none(tmp_path):
    ctx = make_ctx(tmp_path)
    with txn(ctx.db):
        ctx.db.execute("DELETE FROM meta WHERE key = 'router_copy'")
    assert of(ctx.db) == NONE
    assert CopyGuard(ctx.db, ctx.cfg, ctx.switches).status() == NO_COPY
    assert NO_COPY["capabilities"] == {"r1": False, "r2": False, "r6": False, "r8": False}

def test_an_unreadable_record_carries_none(tmp_path):
    ctx = make_ctx(tmp_path)
    record = json.loads(meta_get(ctx.db, COPY_KEY))
    with txn(ctx.db):
        meta_set(ctx.db, COPY_KEY, json.dumps({**record, "capabilities": "x"}))
    assert of(ctx.db) == NONE

def test_make_ctx_serves_the_slice_1_copys_markers(tmp_path):
    ctx = make_ctx(tmp_path)
    assert of(ctx.db) == Capabilities(True, True, False, False)
    set_capabilities(ctx, Capabilities(True, True, True, True))
    assert of(ctx.db) == Capabilities(True, True, True, True)

def test_start_refreshes_the_capabilities_of_the_approved_commit(tmp_path, monkeypatch): ...
    # startup with copycaps.read returning r8 true: meta's record now carries r8 true, the commit unchanged
```

```python
# tests/test_routercopy.py
def test_vendor_takes_the_optional_files_the_commit_holds(tmp_path):
    # a scratch git repository whose commit holds the six and command_judge.py
    info = vendor(repo, commit, tmp_path / "router")
    assert set(info.sha256) == set(COPY_FILES) | {"command_judge.py"} and verify(info)

def test_verify_refuses_an_optional_file_added_beside_the_hashed_ones(tmp_path):
    ...  # turn_reader.py written into director/ after vendor: verify(info) is False
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_launcher.py tests/test_copycaps.py tests/test_routercopy.py -q`
Expected: FAIL, with `invalid choice: 'capabilities'` and `ModuleNotFoundError: agent_inbox.copycaps`.

- [ ] **Step 3: Implement**

- In `launcher.py`, add `run_capabilities` and add `"capabilities"` to SUBCOMMANDS. It is not DEV_ONLY.
- `main` imports `command_judge` after the three only when `args.code / "command_judge.py"` exists, and `point_data_at` sets its `JUDGMENT_LOG`.
- In `routercopy`, `vendor` takes every optional file the commit holds (`_blob` not None). `verify` requires `set(COPY_FILES) <= set(info.sha256) <= set(COPY_FILES) | set(OPTIONAL_COPY_FILES)` and a `director/` listing equal to `sorted(info.sha256)`.
- `PATHSPECS` covers all eight files, so a review lists a change to either optional file. `router_status` lists the files the copy or HEAD holds.
- `_checked_copy` returns `(info, intact, copycaps.read(cfg, info.dir))`. It runs in a thread for the phone, which keeps git and the launcher off the event loop.
- `_record_approval` writes `"capabilities": caps.as_json()` into `meta.router_copy`. `CopyGuard.status()` adds `"capabilities": of(self.db).as_json()`, and `NO_COPY` carries them all false.
- `server._check_copy` awaits `copycaps.refresh(ctx)`. In development, `call_launcher` runs nothing while `<state>/tmux` is not a directory (`launch.no_tmux_dir`), so a copy approved before `dev-fleet up` records `NONE` until a `refresh` made with the fleet up: the gateway's next start, or Task 14's `dialog_config`. That is the fail-closed reading, and it stays; the runbook says so (Task 13).
- In `tests/helpers.py`, `approve_copy`, `ApprovedCopy.status` and `set_capabilities` as the Interfaces say.
- Update the launcher module docstring's subcommand list.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_launcher.py tests/test_copycaps.py tests/test_routercopy.py tests/test_health.py tests/test_server.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS. `tests/test_health.py`'s expected `router_copy` objects gain `"capabilities"`: all false for a context with no copy, and r1 and r2 true for a `make_ctx` context, whose `ApprovedCopy` says so.

- [ ] **Step 5: Commit**

```bash
git add gateway/agent_inbox/copycaps.py gateway/tests/test_copycaps.py
git commit -S -m "gateway: learn R1, R2, R6 and R8 from the approved copy's markers, failing closed" -- gateway/launcher.py gateway/agent_inbox/copycaps.py gateway/agent_inbox/routercopy.py gateway/agent_inbox/server.py gateway/tests/helpers.py gateway/tests/test_launcher.py gateway/tests/test_copycaps.py gateway/tests/test_routercopy.py gateway/tests/test_health.py
```

---

### Task 3: Escapes on cards and closed items (C1.2, C8.1's marks, C8.9)

**Files:**
- Create: `gateway/agent_inbox/shape/escapes.py`
- Modify: `gateway/agent_inbox/shape/cards.py:261-337` (`shape_card`); `gateway/agent_inbox/engine.py:370`, `:405` (pass `caps` and `bound`), `:112-138` (`merge` keeps escapes in flight); `gateway/agent_inbox/lifecycle.py:43` (`close` takes `reach`); every caller of `lifecycle.close` that closes a card or a notice naming a session, in `withdrawal.py`, `holds.py`, `health.py`, `engine.py`, `executors/router.py`, `executors/steward.py` and `api/chats.py` (passes `reach`)
- Test: `gateway/tests/test_cards.py`, `gateway/tests/test_lifecycle.py`, `gateway/tests/test_engine_register.py`, `gateway/tests/test_answer.py`

**Interfaces:**
- Consumes: `copycaps.Capabilities`, `copycaps.of(db)`.
- Produces:
  - `escapes.PERSISTENT_CHOICE`.
  - `escapes.card_escapes(source: str, snapshot: dict, *, joined: bool, multi_select: bool, tool: str | None, listed: bool, bound: bool, caps: Capabilities, row_pending: bool) -> dict`, returning `{"reply", "chat", "more": None, "drop": None}`.
  - `escapes.session_chat_escape(listed: bool, bound: bool) -> dict`: via `discussion` when `bound`, else via `conductor` when `listed`, else OFF (C1.2's order).
  - `escapes.closed_escapes(item: dict, *, listed: bool, bound: bool) -> dict`.
  - `escapes.reach(db: sqlite3.Connection, catalog: Catalog | None, session_id: str | None) -> dict`, `{"listed", "bound"}`: `listed` while the catalog lists the session; `bound` while the stored `chat:<session_id>` has `chat.route` `discussion` and a `chat.binding`. Both false for no session or no catalog.
  - `escapes.route_escape(route: str) -> dict`, the escape of a `chat:` item.
  - `shape_card(..., caps: Capabilities = NONE, bound: bool = False)`. The default `NONE` fails closed.
  - `lifecycle.close(..., reach: dict | None = None)`. With `reach` None, a closed card's `chat` is OFF (fail closed).

The rules, from C1.2:
- **Reply via `router-text`:** a Claude menu or a form's tab, joined, not multi-select, whose snapshot has `escapes.text`, with `caps.r6` and the row pending.
- **Chat via `router-chat`:** the same with `escapes.chat`, or a Pi `goal-draft` whose `escapes.chat` row's label begins `Continue chatting`.
- **Chat via `no-then-chat`:** a `permission` card with `one_time`, `caps.r8` and the row pending. Its `reply` is `null`.
- **`prose-yesno`:** `reply` is `null`, and `chat` is `session_chat_escape(listed, bound)`. The engine's `bound` is `session_id in {d.identity.get("session") for d in discussions if d.state in ACTIVE}`, read from `snap.discussions` once per tick.
- **Anything the form offers that no route carries:** `{"enabled": False, "via": None, "reason": "Needs the pane for now"}`.
- **`caps.r1` false:** every option is disabled with `Needs the pane for now`, and `marks.needs_pane` is `Needs the pane for now`.
- **A permission card with `caps.r8` and `one_time`:** options are only `one_time.yes` and `one_time.no`, in that order, with their native labels, and `marks.needs_pane` is `None`. Any option whose sanitized label matches `PERSISTENT_CHOICE` is dropped, `router.bug` is logged with `reason="always_allow"`, `marks.needs_pane` is `Answer in the pane`, and `escapes.chat` is OFF. The answer call then refuses that key 422 `invalid_choice` before any hold, since it is not one of the item's options (C1.2).
- **`closed_escapes`:** for an item that is not a chat, `reply` becomes `None`, and `chat` becomes `session_chat_escape(listed, bound)`: via `discussion` while the session's chat is bound, else via `conductor` while the catalog lists the session, else OFF (C1.2). `lifecycle.close` applies it, with its caller's `reach`, for every state but `open`, `refused`, `uncertain`, `held`, `sending` and `awaiting_confirmation`. The engine and withdrawal pass the tick's catalog and bindings; every other caller passes `escapes.reach(ctx.db, ctx.catalog, item["asker"]["session_id"])`.
- **`merge`:** keeps the stored `escapes` while the stored state is `held`, `sending` or `awaiting_confirmation`.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_cards.py
# `row` is test_cards' own helper, `RouterRow(**router_row(...))`. Every existing `shape_card(...)` call in this file
# passes `caps=R1R2`, the slice-1 copy's markers, so that slice 1's expectations hold; `shape_card`'s default stays NONE.
R1R2 = Capabilities(True, True, False, False)
R6 = Capabilities(True, True, True, False); R8 = Capabilities(True, True, True, True)
OFF = {"enabled": False, "via": None, "reason": "Needs the pane for now"}
MARKED = {**MENU_SNAPSHOT, "escapes": {"text": "3", "chat": "4"}}  # helpers' MENU: 3 Type something., 4 Chat about this

def test_a_joined_menu_with_marks_offers_reply_and_chat():
    item = shape_card(row(snapshot=MARKED), join=JOINED, session=SESSION, positron_hosts=(), caps=R6)
    assert item["escapes"]["reply"] == {"enabled": True, "via": "router-text", "reason": None}
    assert item["escapes"]["chat"] == {"enabled": True, "via": "router-chat", "reason": None}
    assert [o["key"] for o in item["options"]] == ["1", "2"]

@pytest.mark.parametrize("case", ["no_marks", "no_r6", "join_failed", "multi_select", "codex", "review",
                                  "row_submitting"])
def test_menus_no_route_carries_keep_both_escapes_disabled(case):
    item = shape_card(...)  # one case each
    assert item["escapes"]["reply"] == OFF and item["escapes"]["chat"] == OFF

def test_pi_goal_draft_chats_by_continue_chatting():
    snap = {..., "tool": "pi", "confirmation": True,
            "options": {"1": "Confirm", "2": "Cancel", "3": "Continue chatting — keep refining"},
            "escapes": {"chat": "3"}}
    item = shape_card(row(snapshot=snap), join=None, session=SESSION, positron_hosts=(), caps=R6)
    assert item["escapes"]["chat"]["via"] == "router-chat" and item["escapes"]["reply"] == OFF

PERMISSION = {"body": "Bash command\n\n  pytest -q gateway/tests\n\nDo you want to proceed?", "question": "Do you want to proceed?",
              "options": {"1": "Yes", "3": "No, and tell Claude what to do differently (esc)"}, "selected": 1,
              "command_permission": True, "one_time": {"yes": "1", "no": "3"}, "fingerprint": "f"}

def test_a_permission_card_with_r8_is_a_risky_yes_no_with_no_then_chat():
    item = shape_card(row(snapshot=PERMISSION), join=None, session=SESSION, positron_hosts=(), caps=R8)
    assert [(o["key"], o["label"]) for o in item["options"]] == [
        ("1", "Yes"), ("3", "No, and tell Claude what to do differently (esc)")]
    assert item["marks"]["needs_pane"] is None and item["escapes"]["reply"] is None
    assert item["escapes"]["chat"] == {"enabled": True, "via": "no-then-chat", "reason": None}
    assert item["risk"]["level"] == "risky" and item["command"]["text"] == "Bash command\n\n  pytest -q gateway/tests"

def test_always_allow_never_served_whatever_one_time_says(monkeypatch):  # Review Focus 2
    caplog_events = []
    monkeypatch.setattr(escapes, "log_event", lambda name, **kw: caplog_events.append((name, kw.get("reason"))))
    snap = {**PERMISSION, "options": {"1": "Yes", "2": "Yes, and don't ask again for pytest commands",
                                      "3": "No, and tell Claude what to do differently (esc)"},
            "one_time": {"yes": "2", "no": "3"}}
    item = shape_card(row(snapshot=snap), join=None, session=SESSION, positron_hosts=(), caps=R8)
    assert all(not PERSISTENT_CHOICE.match(o["label"]) for o in item["options"])
    assert item["marks"]["needs_pane"] == "Answer in the pane" and item["escapes"]["chat"] == OFF
    assert ("router.bug", "always_allow") in caplog_events

def test_a_permission_card_without_r8_or_marks_needs_the_pane():
    for caps, snap in ((R6, PERMISSION), (R8, {k: v for k, v in PERMISSION.items() if k != "one_time"})):
        item = shape_card(row(snapshot=snap), join=None, session=SESSION, positron_hosts=(), caps=caps)
        assert item["marks"]["needs_pane"] == "Answer in the pane" and item["escapes"]["chat"] == OFF
        assert item["escapes"]["reply"] is None

def test_prose_yes_no_chats_by_the_direct_route():
    item = shape_card(row(snapshot=PROSE_YESNO), join=None, session=SESSION, positron_hosts=(), caps=R6)
    assert item["escapes"]["reply"] is None
    assert item["escapes"]["chat"] == {"enabled": True, "via": "conductor", "reason": None}

def test_prose_yes_no_of_a_bound_session_chats_by_its_discussion():
    item = shape_card(row(snapshot=PROSE_YESNO), join=None, session=SESSION, positron_hosts=(), caps=R6, bound=True)
    assert item["escapes"]["chat"] == {"enabled": True, "via": "discussion", "reason": None}

def test_without_r1_every_option_needs_the_pane():
    item = shape_card(row(snapshot=MARKED), join=JOINED, session=SESSION, positron_hosts=(), caps=NONE)
    assert all(o["enabled"] is False and o["disabled_reason"] == "Needs the pane for now" for o in item["options"])
    assert item["marks"]["needs_pane"] == "Needs the pane for now"
```

```python
# tests/test_lifecycle.py
LISTED = {"listed": True, "bound": False}

def test_closing_a_card_leaves_its_sessions_chat_unheld():
    out = close(card_with_router_escapes(), "answered", "answered", NOW, TZ, key="1", secs=3, reach=LISTED)
    assert out["escapes"]["reply"] is None
    assert out["escapes"]["chat"] == {"enabled": True, "via": "conductor", "reason": None}
    bound = close(card_with_router_escapes(), "answered", "answered", NOW, TZ, key="1", secs=3,
                  reach={"listed": True, "bound": True})
    assert bound["escapes"]["chat"] == {"enabled": True, "via": "discussion", "reason": None}
    assert close(card_with_no_session(), "resolved_elsewhere", "question_gone", NOW, TZ)["escapes"]["chat"] == OFF
    assert close(card_with_router_escapes(), "refused", "refused", NOW, TZ,
                 reach=LISTED)["escapes"]["reply"]["via"] == "router-text"

def test_a_closed_card_whose_session_the_catalog_no_longer_lists_has_chat_off():
    out = close(card_with_router_escapes(), "answered", "answered", NOW, TZ, key="1", secs=3,
                reach={"listed": False, "bound": False})
    assert out["escapes"]["chat"] == OFF
    assert close(card_with_router_escapes(), "answered", "answered", NOW, TZ, key="1", secs=3)["escapes"]["chat"] == OFF
```

```python
# tests/test_answer.py
def test_an_always_allow_key_is_invalid_choice(tmp_path):
    # set_capabilities(ctx, R8); a permission card registered from a snapshot whose options hold
    # "2": "Yes, and don't ask again for pytest commands" and whose one_time says {"yes": "2", "no": "3"}
    status, body = post(c, d, f"/v1/items/{PERMISSION_ID}/answer", answer_body(choice="2"))
    assert (status, body["error"]["code"]) == (422, "invalid_choice") and holds(ctx) == []
```

```python
# tests/test_engine_register.py
def test_a_held_card_keeps_its_escapes_while_its_row_is_submitting(tmp_path): ...
    # register with the row pending (router escapes enabled), hold an answer, set the row submitting, tick:
    # the stored item's escapes equal those before the hold
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_cards.py tests/test_lifecycle.py tests/test_engine_register.py tests/test_answer.py -q`
Expected: FAIL (`ModuleNotFoundError: agent_inbox.shape.escapes`, unexpected keyword `caps`).

- [ ] **Step 3: Implement `shape/escapes.py` and the call sites**

`shape_card` replaces `cards.py:327` and `:336` with `card_escapes(...)` and the permission and R1 rules above. `listed` is `session is not None`. `row_pending` is `row.status == "pending"`. The engine passes `caps=copycaps.of(self.ctx.db)`, read once per tick, and `bound` from the tick's bound set. Every `lifecycle.close` call that closes a card or a notice naming a session passes `reach`, as the rules say; one that closes a `chat:` item passes none.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_cards.py tests/test_lifecycle.py tests/test_engine_register.py tests/test_engine_withdraw.py tests/test_pages.py tests/test_answer.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS. Every engine, answer and end-to-end test that answers a card still does, since `make_ctx`'s copy carries r1 (Task 2).

- [ ] **Step 5: Commit**

```bash
git add gateway/agent_inbox/shape/escapes.py
git commit -S -m "gateway: shape Reply, Chat and No, then chat from the copy's capabilities and the snapshot's marks" -- gateway/agent_inbox/shape/escapes.py gateway/agent_inbox/shape/cards.py gateway/agent_inbox/engine.py gateway/agent_inbox/lifecycle.py gateway/agent_inbox/withdrawal.py gateway/agent_inbox/holds.py gateway/agent_inbox/health.py gateway/agent_inbox/executors/router.py gateway/agent_inbox/executors/steward.py gateway/agent_inbox/api/chats.py gateway/tests/test_cards.py gateway/tests/test_lifecycle.py gateway/tests/test_engine_register.py gateway/tests/test_answer.py
```

---

### Task 4: The direct route for any listed session (the executor)

**Files:**
- Modify: `gateway/agent_inbox/executors/conductor.py`:
  - `:148-177`: constants. `_NO_KEYS = "no keys typed"`; `_NO_PROMPT = "input prompt unavailable; no keys typed"`.
  - `:191-213`: `send`.
  - `:216-229`: `_Send` gains `host: str | None`.
  - `:274-318`: `_locked`, and `_its_conductor` becomes `_still_its`.
  - `:369-409`: `_outcome`, `_untyped`.
  - `:523-534`: `send_message`.
  - `:570-579`: `_delivery_of`.
  - `:858-863`: `_poll`, with a continuation row's `prompt` `None`.
- Modify: `gateway/tests/helpers.py:254-274`. `fake_runner` returns a reply given as a `RunResult` as it is.
- Test: `gateway/tests/test_conductor_route.py`

**Interfaces:**
- Consumes: `vocab.DELIVERY` (Task 1).
- Produces:
  - `send(ctx, session, text, *, chat_id, op, item_id=None, message_id=None, device_id=None, hold_id=None, send_id=None, wanted=None, conductor=None, host=None) -> dict`. It returns `{"state", "code", "send_id"}`. `host` None means `session.host`, the host of the session it is given.
  - `_send(ctx, session_id, text, *, ..., host: str | None = None)` passes `host` into `_Send`. `apply_typed` passes `host="hera"`, since a steward's session is hera's own. `settle_cut_off_message`'s `_Send`, which types nothing, keeps `host` None.
    - `state` is `sent`, `uncertain` or `refused`.
    - A `sent` code is `None` or `queued`.
    - A `refused` code is one of `working`, `menu`, `session_changed`, `session_stopped`, `router_drift` or `not_sent`.
    - `conductor` None means an ordinary session: no conductor check, but the session must still be listed on `host`.
  - `send_message(ctx, chat: dict, message: dict) -> dict | None`, for any chat. It passes `conductor=chat["asker"]["conductor"]` and `host=chat["asker"]["host"]`.
  - `add_continuation(ctx, *, session_id: str, chat_id: str, item_id: str | None, message_id: str | None, device_id: str | None, hold_id: str | None, baseline: dict, now: float) -> str`. It writes a `conductor_sends` row with `op` `chat` and `prompt` `''` (a continuation; no store migration), `state` `sent` and `sent_at` `now`, plus its `conductor-send` record. It returns the `send_id`. `match_replies` polls such a row with `prompt=None`.
  - `delivery_of(state: str, code: str | None, now: float, tz: str, *, remote_unproven: bool) -> tuple[dict, str | None]`. This is the renamed `_delivery_of`, made public for Tasks 5b and 10, which pass `ctx.cfg.tz`. The `session_stopped` line's `{time}` is `ts(now)`, filled through `vocab.line(DELIVERY[("session_stopped", "not-sent")], tz, time=ts(now))`, so that it prints as `HH:MM` in hera's zone (C11.0).

`_outcome` and `_delivery_of`, read from C8.6:

| agent-deck answer | (state, code) | John's message |
|---|---|---|
| exit 0, `success` true, `tagged` false, `submitted` true | (`sent`, None) | `sent`, `Sent; no reply matched yet` (remote unproven: `… · outcome may be unconfirmed`) |
| exit 0, `success` true, `tagged` false, `delivery` `queued` | (`sent`, `queued`) | `sent`, `Queued; the session is working` (remote unproven variant) |
| `success` false, `composer_blocked`, error ends `input prompt unavailable; no keys typed` | (`refused`, `working`) | `held_unsent`, `Not sent: the session is working`, `resend` true |
| `success` false, any other `composer_blocked` | (`refused`, `menu`) | `held_unsent`, `Not sent: a menu or a draft is open in the session`, `resend` true |
| `success` false, `menu_open`, error ends `no keys typed` | (`refused`, `menu`) | as above |
| `success` false, `target_busy` or `acceptance_refused` | (`refused`, `working`) | `held_unsent`, working line, `resend` true |
| exit 2 with `code` and no `delivery`; program not started | (`refused`, `not_sent`) | `refused`, `Not sent` |
| catalog shows the session `stopped` at the recheck | (`refused`, `session_stopped`) | `session_stopped`, `Session stopped {time}; your message was not sent` |
| unlisted, `deleted`, `error`, another host, not its conductor | (`refused`, `session_changed`) | `held_unsent`, `Held: the session changed; nothing sent`, `resend` true |
| anything else | (`uncertain`, None) | `held_uncertain` |

`apply_typed` (the steward's More, Drop, Digest and undo) still returns `NOT_SENT` for every `refused`.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_conductor_route.py
WORKER = session_row(id="0a1b2c3d-1794000000", title="ingest-worker-3", conductor_name=None)
REMOTE = session_row(id="5e6f7a8b-1794000000", title="andoria-job", remote="andoria-08", host="andoria-08")

def test_any_listed_session_takes_a_send_by_the_direct_route(tmp_path):
    # sends to WORKER and to REMOTE; the agent-deck argv of each
    assert argv_of(calls, WORKER) == [cfg.agent_deck, "session", "send", "--json", "--no-tag", "--message-file", "-",
                                      "--no-wait", "--require-input-prompt", "--", WORKER.id]
    assert argv_of(calls, REMOTE)[1:3] == ["remote", "andoria-08"]
    assert results == [{"state": "sent", "code": None, "send_id": ANY}] * 2

def test_queued_send_to_a_working_claude_session_counts_sent(tmp_path):
    reply = {"success": True, "tagged": False, "submitted": False, "delivery": "queued"}
    got = run(send_message(ctx, chat, message))
    assert got["state"] == "sent" and got["line"] == "Queued; the session is working"
    assert db_row(ctx, "conductor_sends")["state"] == "sent"  # its reply is polled

@pytest.mark.parametrize("code,reply,line", [
    (1, {"success": False, "delivery": "composer_blocked", "error": "input prompt unavailable; no keys typed"},
     "Not sent: the session is working"),
    (1, {"success": False, "delivery": "composer_blocked",
         "error": "composer is occupied or unreadable; existing draft preserved"},
     "Not sent: a menu or a draft is open in the session"),
    (1, {"success": False, "delivery": "menu_open", "error": "interactive menu open; no keys typed"},
     "Not sent: a menu or a draft is open in the session"),
    (1, {"success": False, "delivery": "target_busy", "error": "send lock held"}, "Not sent: the session is working"),
    (1, {"success": False, "delivery": "acceptance_refused", "error": "x"}, "Not sent: the session is working"),
])
def test_agent_deck_refusals_read_as_their_lines(tmp_path, code, reply, line):  # Review Focus 3
    got = run(send_message(ctx, chat, message))
    assert got == {**got, "state": "held_unsent", "line": line, "resend": True}

def test_not_found_and_not_started_are_refused_not_sent(tmp_path): ...
    # exit 2 {"code": "NOT_FOUND", "error": "..."} and code None: delivery state refused, line "Not sent", no resend

def test_a_stopped_session_reads_session_stopped(tmp_path):
    got = run(send_message(ctx, chat, message))  # catalog row status "stopped" at the recheck
    assert (got["state"], got["line"]) == ("session_stopped", "Session stopped 14:20; your message was not sent")

def test_a_session_on_another_host_at_the_recheck_is_held_unsent(tmp_path): ...
    # accepted for host hera, the catalog now lists it under andoria-08: held_unsent,
    # "Held: the session changed; nothing sent", no agent-deck call

def test_a_conductors_chat_still_requires_its_conductor(tmp_path): ...  # the existing F7 case, unchanged

def test_a_continuation_row_joins_the_next_completed_turn(tmp_path):
    send_id = add_continuation(ctx, session_id=WORKER.id, chat_id=f"chat:{WORKER.id}", item_id="qna:2b3b5c56de32",
                               message_id=MESSAGE_ID, device_id=DEVICE, hold_id=None,
                               baseline={"identity": IDENTITY, "state": {"mode": "continuation"}}, now=NOW)
    run(match_replies(ctx, NOW + 5))  # transcript poll answers completed, "Running only the fast tests."
    assert polls[-1]["request"]["prompt"] is None
    assert newest_agent_message(ctx, f"chat:{WORKER.id}")["text"] == "Running only the fast tests."
    assert john_message(ctx, MESSAGE_ID)["delivery"]["state"] == "replied"

def test_steward_calls_refused_before_typing_still_drop_not_sent(tmp_path): ...

def test_steward_calls_still_reach_hera_steward(tmp_path):
    # a Digest hold applied through apply_typed, which passes host "hera"; the catalog lists the steward on hera
    assert sent_row(ctx)["state"] == "sent" and len(agent_deck_sends(calls)) == 1
```

Amend the parametrize of `test_what_agent_deck_answers_decides_the_send_which_is_never_made_again` (`tests/test_conductor_route.py:341-361`) to the new table; every other row stays:
- `{**SENT, "delivery": "queued", "submitted": False}` gives (`sent`, `queued`).
- `composer_blocked` with `NO_KEYS_TYPED` (`input prompt unavailable; no keys typed`) gives (`refused`, `working`).
- Every other `composer_blocked` (`composer is not empty; …`, and the row whose `error` is None) gives (`refused`, `menu`).
- `menu_open` with `NO_KEYS_TYPED` gives (`refused`, `menu`).
- `target_busy` and `acceptance_refused` give (`refused`, `working`).
- `failed(1, delivery_failed("queued", NO_KEYS_TYPED))` stays `uncertain`, since `success` is false.

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_conductor_route.py -q`
Expected: FAIL. The worker send is `session_changed`, `queued` is uncertain, and `add_continuation` is undefined.

- [ ] **Step 3: Implement as the table says**

`_still_its(current, attempt)`:
- The catalog lists the session, and its status is not `deleted` or `error`. A `stopped` status is `session_stopped`.
- `current.host == attempt.host`, compared only when `attempt.host` is not None.
- When `attempt.conductor` is not None, the existing conductor rule holds.

`remote_unproven` is `current.remote is not None and not ctx.cfg.remote_delivery_proven`. Replace the module docstring's sentences that say "conductor or steward" and "queued … uncertain" with the C8.6 reading.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_conductor_route.py tests/test_steward_answers.py tests/test_discussion_chat.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -S -m "gateway: the direct route sends to any listed session and reads agent-deck 1.16.38's refusals" -- gateway/agent_inbox/executors/conductor.py gateway/tests/helpers.py gateway/tests/test_conductor_route.py
```

---

### Task 5a: Chats with any session: open and message by the direct route

**Files:**
- Modify: `gateway/agent_inbox/shape/chats.py` (`shape_session_chat`; the route rule in `shape_discussion_chat`, `:301-379`); `gateway/agent_inbox/executors/conductor.py:660-746` (`session_chat`, `empty`); `gateway/agent_inbox/api/chats.py:199-220` (`_open`), `:251-293` (`_check_switches`, `_check_chat`), `:331-356` (`_apply_message`)
- Test: create `gateway/tests/test_session_chats.py`; `gateway/tests/test_chat_shape.py`

**Interfaces:**
- Consumes: `send` and `send_message` (Task 4). `escapes.route_escape` (Task 3). `copycaps.of` (Task 2).
- Produces:
  - `shape_session_chat(session_id: str, session: Session | None, *, host: str, route: str, binding: str | None, positron_hosts: tuple[str, ...]) -> dict`. It returns a `chat:` item with source `conductor` and `chat.route` `route`.
  - `async conductor.session_chat(ctx, session_id: str, now: float) -> dict | None`. It returns the chat a call opens: the stored one; else a conductor's or steward's `new_chat`; else `shape_session_chat` with route `discussion` while the discussion store holds an active binding for the session, else `conductor`. A chat it makes is out of the stream (`empty`). It returns None while the catalog lists no such session.
  - `conductor.empty(chat: dict, now: float) -> dict`: `since` now, `state` `done_for_now`, `stream` None, `reason` None, `chat.turn` `john`.

The rules:
- **`shape_discussion_chat` route:** `discussion` while a binding is active; else `conductor` while `session` (the catalog's row) is given; else `pane`. `escapes.chat` is `route_escape(route)`.
- **Message checks on the direct route:** after the chat's checks and before the text's, a host whose last listing failed is 503 `host_unreachable`.
- **`_check_chat` and R2 (C8.9):** a chat whose route is `discussion` while `copycaps.of(ctx.db).r2` is false takes no text: 422 `needs_pane`.
- **`_apply_message`:** an `empty` chat (`done_for_now` with `reason` None) is reopened into its run when the message goes `sending`.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_session_chats.py
def test_any_listed_session_opens_an_empty_chat_on_the_direct_route(tmp_path):
    status, body = post(c, d, "/v1/chats", {"session": WORKER.id})
    assert (status, body) == (200, {"chat_id": f"chat:{WORKER.id}", "created": True})
    chat = get_item(ctx.db, f"chat:{WORKER.id}")
    assert (chat["source"], chat["chat"]["route"], chat["chat"]["binding"]) == ("conductor", "conductor", None)
    assert (chat["state"], chat["stream"], chat["reason"], chat["chat"]["turn"]) == ("done_for_now", None, None, "john")
    assert post(c, d, "/v1/chats", {"session": WORKER.id}) == (200, {"chat_id": f"chat:{WORKER.id}", "created": False})

def test_a_remote_session_opens_and_an_unlisted_one_does_not(tmp_path):
    assert post(c, d, "/v1/chats", {"session": REMOTE.id})[0] == 200
    assert post(c, d, "/v1/chats", {"session": "ffffffff-1794000000"})[1]["error"]["code"] == "chat_unavailable"
    assert post(c, d, "/v1/chats", {"session": "not an id"})[0] == 400

def test_a_bound_session_opens_its_discussion_chat(tmp_path): ...  # route "discussion", binding the active id

def test_a_discussion_chat_takes_no_text_without_r2(tmp_path):
    # a bound session's chat; set_capabilities(ctx, Capabilities(True, False, False, False))
    status, body = post(c, d, f"/v1/chats/chat:{BOUND.id}/messages", msg(text="Append speed most."))
    assert (status, body["error"]["code"]) == (422, "needs_pane") and launcher_calls(ctx) == []

def test_host_unreachable_comes_after_the_chats_checks_and_before_the_texts(tmp_path):
    # hera's last listing failed; an empty text proves the order
    assert post(c, d, f"/v1/chats/chat:{WORKER.id}/messages", msg(text=""))[1]["error"]["code"] == "host_unreachable"

def test_a_message_brings_an_empty_chat_into_the_stream(tmp_path): ...  # after the applier: state "open", stream "rest"
```

```python
# tests/test_chat_shape.py
def test_a_discussion_chat_without_a_binding_takes_the_direct_route_while_listed(): ...
    # binding None, session given: route "conductor", escapes.chat via "conductor"; session None: route "pane"
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_session_chats.py tests/test_chat_shape.py -q`
Expected: FAIL. An ordinary session gets `chat_unavailable`.

- [ ] **Step 3: Implement as the rules say**

Replace `api/chats.py`'s module-docstring paragraph for `POST /v1/chats` with the C3.4 text it now follows.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_session_chats.py tests/test_chat_shape.py tests/test_discussion_chat.py tests/test_conductor_route.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add gateway/tests/test_session_chats.py
git commit -S -m "gateway: open and message a chat with any listed session by the direct route" -- gateway/agent_inbox/shape/chats.py gateway/agent_inbox/executors/conductor.py gateway/agent_inbox/api/chats.py gateway/tests/test_session_chats.py gateway/tests/test_chat_shape.py
```

---

### Task 5b: Send again, and Chat on an item without a hold

**Files:**
- Modify: `gateway/agent_inbox/executors/conductor.py` (`send_again`); `gateway/agent_inbox/api/chats.py:395-409` (`_resend`), and the `HOLD_APPLIERS["resend"]` registration with its `on_drop`; `gateway/agent_inbox/api/writes.py:871-913` (`_open_chat`)
- Test: `gateway/tests/test_session_chats.py`; amend `gateway/tests/test_item_writes.py::test_reply_and_chat` (the slice-1 `chat_unavailable` assertions for ordinary sessions)

**Interfaces:**
- Consumes: `send`, `send_message` and `delivery_of` (Task 4). `session_chat` (Task 5a).
- Produces:
  - `async conductor.send_again(ctx, chat: dict, message: dict) -> dict | None`: the direct route whatever the chat's route.
  - `HOLD_APPLIERS["resend"]`, with its `on_drop`.
  - `_open_chat` takes a body of `{}` only. Any other body is 400 `malformed` until Task 10 adds the held branch.

The rules:
- **Send again, the checks in C3.4's order:**
  1. `resend_id` a lowercase UUID v4 (400 `malformed`), then `hold_ms` (422 `invalid_hold`).
  2. The switches, and `router_drift` on the `conductor` path.
  3. Idempotency, by device and `resend_id` over (chat id, original `message_id`). A replay answers 202 again.
  4. `not_found`, then `already_answered` for a chat held or being sent.
  5. 409 `resend_unavailable` unless the original's `delivery.resend` is true.
  6. 422 `resend_needs_pane` when the catalog no longer lists the session. A context with no catalog lists nothing.
  7. 503 `host_unreachable`.
  8. 429 `device_rate`.
- **Send again accepted:** hold op `resend`, target the chat id. The new message is stored at once under `resend_id` with the original's text, `in_hold`. The original's `resend` turns false. `on_drop` puts the original's `resend` back to true and settles the new message as `_message_dropped` does.
- **Chat on an item without a hold:** 404 `not_found`. An `escapes.chat` that is `None` or disabled is 422 `chat_unavailable`. A via of `router-chat` or `no-then-chat` is 409 `item_changed`. A steward question opens its steward's chat, and a `chat:` item returns its own id. Any other item opens `session_chat(ctx, asker.session_id)`, and that returning None is 422 `chat_unavailable`.
- **`tests/test_discussion_chat.py:850`** keeps its 422 `resend_needs_pane`: its `make_ctx` context has no catalog, so the session is not listed (check 6). The accepted Send again is tested in `tests/test_session_chats.py`, whose context lists the session.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_session_chats.py
def test_send_again_checks_in_order(tmp_path): ...
    # parametrised: malformed resend_id 400; hold_ms 11000 422 invalid_hold; unknown chat 404;
    # message without resend 409 resend_unavailable; unlisted session 422 resend_needs_pane;
    # unreachable host 503 host_unreachable

def test_send_again_holds_a_new_message_and_sends_it_by_the_direct_route(tmp_path):
    status, body = post(c, d, f"/v1/chats/{chat_id}/messages/{ORIGINAL}/resend", {"resend_id": RESEND, "hold_ms": 3000})
    assert status == 202 and body == {"hold_id": ANY, "due_at": ANY, "op": "resend", "target": chat_id,
                                      "answer_id": None, "message_id": RESEND, "replayed": False}
    assert message(ctx, RESEND)["delivery"]["state"] == "in_hold" and message(ctx, RESEND)["text"] == ORIGINAL_TEXT
    assert message(ctx, ORIGINAL)["delivery"]["resend"] is False
    # undo: the new message cancelled, the original's resend true again; a second resend applied: sent

def test_chat_on_an_item_opens_its_sessions_chat_unheld(tmp_path):
    assert post(c, d, f"/v1/items/{PROSE_YESNO_ID}/chat", {}) == (200, {"chat_id": f"chat:{WORKER.id}", "created": True})
    assert post(c, d, f"/v1/items/{MENU_WITH_R6}/chat", {})[1]["error"]["code"] == "item_changed"
    assert post(c, d, f"/v1/items/{PERMISSION_WITHOUT_R8}/chat", {})[1]["error"]["code"] == "chat_unavailable"
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_session_chats.py -q`
Expected: FAIL. Send again gets `resend_needs_pane`, and Chat on a prose yes/no card gets `chat_unavailable`.

- [ ] **Step 3: Implement as the rules say**

Replace `api/chats.py`'s module-docstring paragraph for Send again with the C3.4 text it now follows.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_session_chats.py tests/test_item_writes.py tests/test_discussion_chat.py tests/test_conductor_route.py tests/test_holds.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -S -m "gateway: Send again by the direct route, and Chat on an item opens its session's chat" -- gateway/agent_inbox/executors/conductor.py gateway/agent_inbox/api/chats.py gateway/agent_inbox/api/writes.py gateway/tests/test_session_chats.py gateway/tests/test_item_writes.py
```

---

### Task 6: A prose question is its session's chat, and a session's notice offers Chat (CC-9, §4.3 row 10)

**Files:**
- Modify: `gateway/agent_inbox/engine.py:652-674` (`_register_pages`); `gateway/agent_inbox/shape/pages.py:117-260` (`shape_page`: `prose_message`, and the notice's chat escape); `gateway/agent_inbox/withdrawal.py` (rule 3 for a chat that holds a prose question's message)
- Test: `gateway/tests/test_pages.py`, `gateway/tests/test_engine_register.py`, `gateway/tests/test_engine_withdraw.py`

**Interfaces:**
- Consumes: `shape_session_chat` and `conductor.empty` (Task 5a); `escapes.session_chat_escape` (Task 3).
- Produces:
  - `pages.prose_message(page: Page, chat_id: str, at: float) -> tuple[str, dict]`. It returns a source key, `prose:<page.key>`, and an agent message:
    - `text`: the page's detail, served (`strip_ansi`, then `sanitize`), `format` `pane`.
    - `ask`: `prose_parts(text)[0]` or the text.
    - `at`: the page's first read.
  - The chat that takes the message keeps `native.location` = the page's `where` and `native.kind` = `question`, for rule 3.

The rules:
- **A `question` page that is prose** (not a permission dialog, not an `interactive-menu` session) and whose session the catalog or the scanner's record names is folded into the session's chat. The chat is the stored one, or else made by `shape_session_chat`: route `conductor` when listed, `pane` when only the record names it.
- **The fold** adds the message once per page key. It sets the chat's `turn` to `john`, reopens a chat that was `done_for_now` (`lifecycle.reopen`), and makes no `page:` item.
- **A stored `page:` item of source `page` and kind `chat` with the same key** closes `superseded`.
- **A prose page with no session to name** stays the `page:` notice that needs the pane, as now.
- **A notice (`stall`, `error`, `steward`) shaped with a catalog session** carries `escapes.chat = session_chat_escape(True, bound)`, `bound` the engine's bound set holding the session (Task 3): via `discussion` while its chat is bound, else via `conductor`. Without a session, `chat` is None. `shape_page` gains `bound: bool = False`.
- **Rule 3 for such a chat:** a clean pass that reads the chat's `native.location`, finds no question there, and finds no send of the gateway's to the session `sending` or `sent` closes the chat `resolved_elsewhere`, `answered_in_pane` variant 0 (`Answered in the pane`). It comes back with the next agent message or the next prose question.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_engine_register.py
PROSE_PAGE = {"where": "local/dev-prose", "question": PROSE, "status": "waiting"}  # no question_id, no discussion_id

def test_a_prose_page_of_a_listed_session_joins_its_chat(tmp_path):
    tick_with_pass(ctx, [PROSE_PAGE])
    assert not [i for i in open_ids(ctx) if i.startswith("page:")]
    chat = get_item(ctx.db, f"chat:{PROSE_SESSION}")
    assert (chat["source"], chat["chat"]["route"], chat["chat"]["turn"], chat["stream"]) == (
        "conductor", "conductor", "john", "rest")
    newest = newest_agent_message(ctx, chat["id"])
    assert (newest["format"], newest["ask"]) == (
        "pane", "How would you weigh append speed against durability here, and why?")

def test_a_stored_prose_page_closes_superseded_and_never_doubles(tmp_path):  # Review Focus 4
    put_item(ctx.db, slice_1_prose_page(PROSE_PAGE), NOW, ctx.tag_key)
    tick_with_pass(ctx, [PROSE_PAGE]); tick_with_pass(ctx, [PROSE_PAGE]); restart(ctx); tick_with_pass(ctx, [PROSE_PAGE])
    assert get_item(ctx.db, slice_1_id)["reason"]["code"] == "superseded"
    assert len([m for m in messages(ctx, f"chat:{PROSE_SESSION}") if m["from"] == "agent"]) == 1

def test_a_session_named_only_by_the_scanner_gets_a_pane_chat(tmp_path): ...  # chat.route "pane", chat escape OFF
def test_a_prose_page_with_no_session_stays_a_notice(tmp_path): ...  # page:, marks.needs_pane "Answer in the pane"
def test_a_done_chat_comes_back_with_the_next_prose_question(tmp_path): ...
```

```python
# tests/test_engine_withdraw.py
def test_a_prose_chat_leaves_as_answered_in_the_pane_on_a_clean_pass(tmp_path):
    # pass 2 reads local/dev-prose cleanly with no question, no send in flight
    assert get_item(ctx.db, f"chat:{PROSE_SESSION}")["reason"] == {"code": "answered_in_pane",
                                                                    "text": "Answered in the pane", "at": ANY}

def test_a_prose_chat_stays_while_a_send_to_its_session_is_sent(tmp_path): ...
```

```python
# tests/test_pages.py
def test_a_listed_sessions_notice_offers_chat_by_the_direct_route():
    item = shape_page(stall_page, session=SESSION, positron_hosts=(), first_seen=NOW)
    assert item["escapes"]["chat"] == {"enabled": True, "via": "conductor", "reason": None}
    assert shape_page(host_error_page, session=None, positron_hosts=(), first_seen=NOW)["escapes"]["chat"] is None
    bound = shape_page(stall_page, session=SESSION, positron_hosts=(), first_seen=NOW, bound=True)
    assert bound["escapes"]["chat"] == {"enabled": True, "via": "discussion", "reason": None}
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_engine_register.py tests/test_engine_withdraw.py tests/test_pages.py -q`
Expected: FAIL. A `page:` item is made for prose.

- [ ] **Step 3: Implement as the rules say**

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_engine_register.py tests/test_engine_withdraw.py tests/test_pages.py tests/test_sync.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -S -m "gateway: a prose question joins its session's chat, and a session's notice offers Chat" -- gateway/agent_inbox/engine.py gateway/agent_inbox/shape/pages.py gateway/agent_inbox/withdrawal.py gateway/tests/test_engine_register.py gateway/tests/test_engine_withdraw.py gateway/tests/test_pages.py
```

---

### Task 7: The missed-menu timer counts from the last asking item's close (§4.3 row 19, A9)

**Files:**
- Modify: `gateway/agent_inbox/engine.py:741-783` (`_register_missed_menus`, a new `self._asked_until: dict[str, float]`); `gateway/agent_inbox/shape/pages.py:314-329` (`missed_menus`)
- Test: `gateway/tests/test_engine_register.py`, `gateway/tests/test_pages.py`

**Interfaces:**
- Produces: `missed_menus(sessions, open_sessions, first_menu_at, now, *, asked_until: dict[str, float]) -> list[tuple[Session, int]]`. A session is due when `now - max(first_menu_at[s], asked_until.get(s, first_menu_at[s])) >= MISSED_MENU_AFTER_S`. Its minutes still count from `first_menu_at[s]`. Each tick, the engine sets `_asked_until[s] = snap.now` for every session in `asked_sessions(...)`, so that `_asked_until[s]` is the time of the last tick at which an item asked for `s`. It drops the entry with `_first_menu_at`'s.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_pages.py
def test_a_menu_is_missed_only_180_s_after_the_last_asking_item_closed():
    s = menu_session("0a1b2c3d-1794000000")
    first = {s.id: NOW - 600}
    assert missed_menus({s.id: s}, set(), first, NOW, asked_until={s.id: NOW - 5}) == []
    assert missed_menus({s.id: s}, set(), first, NOW + 174, asked_until={s.id: NOW - 5}) == []
    assert missed_menus({s.id: s}, set(), first, NOW + 175, asked_until={s.id: NOW - 5}) == [(s, 12)]
```

```python
# tests/test_engine_register.py
def test_no_missed_menu_the_moment_a_forms_tab_is_answered(tmp_path):
    # the session in interactive-menu for 10 minutes with an open qna item; a tick at T-1 sees the item open;
    # the item closes at T and a tick at T sees it closed, so _asked_until is T-1 and the menu is due at T+179;
    # a tick at T+178 makes no menu: item; the tick at T+185 makes "Menu open 13 min, not read by the scanner"
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_pages.py tests/test_engine_register.py -q -k "missed or tab"`
Expected: FAIL, with an unexpected keyword `asked_until`, and a `menu:` item at the tick at T.

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_pages.py tests/test_engine_register.py tests/test_engine_withdraw.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -S -m "gateway: count a missed menu's three minutes from the close of its last asking item" -- gateway/agent_inbox/engine.py gateway/agent_inbox/shape/pages.py gateway/tests/test_pages.py gateway/tests/test_engine_register.py
```

---

### Task 8: R6's and R8's ops through the router executor (C8.8)

**Files:**
- Modify: `gateway/agent_inbox/executors/router.py`:
  - `:78-85`: `OUTCOMES` gains C8.8's rows.
  - `:139-156`: `op_payload`, and `reply_of` paths.
  - `:200-217`: `send_router_op` wraps today's `send_router_answer` body.
  - `:323-343`: `_reply` reads `op` and `body_typed`.
  - `:345-379`: `_outcome`.
  - `:484-501`: `_moved` takes its reason from `answered_reason`.
- Modify: `gateway/agent_inbox/withdrawal.py:215-232` (rule 1's answered reason); `gateway/agent_inbox/executors/router.py:504-585` (`settle_cut_off`'s reason)
- Test: `gateway/tests/test_router_executor.py`, `gateway/tests/test_engine_withdraw.py`

**Interfaces:**
- Consumes: `copycaps.of(db)` (Task 2); `escapes.PERSISTENT_CHOICE` (Task 3); `vocab.SENDING_LINE`, `REASONS["answered_chat"]` (Task 1).
- Produces:
  - `op_payload(row: RouterRow, op: str, *, device_id: str, message_id: str, body: str | None, signature: dict) -> dict`. It returns C8.8's stdin. `text` is the snapshot's `escapes.text`, `escapes.chat` or `one_time.no` for `text`, `chat` and `no-then-chat`. `expected_label` is `row.snapshot["options"][text]`. The path in `message` is `text` for `text`, else `chat`. A mark the snapshot lacks raises `ValueError("no_mark")`. A label matching `PERSISTENT_CHOICE` raises `ValueError("always_allow")`.
  - `@dataclass(frozen=True) class OpResult: receipt: dict; status: str | None; body_typed: bool | None`. `status` is None when the outcome was settled from the row.
  - `async send_router_op(ctx, item: dict, write: dict, *, before: Callable[[], Awaitable[None]] | None = None) -> OpResult`.
    - `write` holds `op`, `answer_id` (the Reply's or held Chat's `message_id`), `device_id`, `path`, `choice` (the row's number as text), `body`, `signature` and `hold_id`.
    - Under the session's lock, `before` is awaited first, then the call.
    - For `op` other than `answer`, the payload is made from the router row read now (`read_router_row`), never from the item.
    - An `op` that `copycaps.of(ctx.db)`'s `APP_OPS` reading lacks (r6 for `text` and `chat`, r8 for `no-then-chat`) calls nothing, and the receipt is `refused`, `not_sent`.
    - An `op_payload` that raises calls nothing, and the receipt is `refused`, `not_sent`. `always_allow` also logs `router.bug` with `reason="always_allow"`.
  - `send_router_answer(ctx, item, answer) -> dict` stays, and returns `send_router_op(..., {**answer, "op": "answer", "body": None}).receipt`.
  - `answered_reason(item: dict, key: str | None) -> tuple[str, int, dict]`:
    - `answer.path` `text` gives `("answered_text", 0, {})`.
    - `chat` with `answer.text` None gives `("answered_chat", 0, {})`.
    - `chat` with text gives `("answered_chat", 1, {"key": key})`.
    - Otherwise it gives today's `answered` variant.

C8.8's outcomes, added to `OUTCOMES` or read in `_outcome`:

| status, reason | receipt (state, code) | item |
|---|---|---|
| `recorded` | `recorded` | `answered`, `answered_reason` |
| `refused`, `no_text_path` | `refused`, `changed` | `refused`, reason `refused`, `marks.rereading` true; `router.bug` |
| `refused`, `draft_mismatch` | `refused`, `draft_mismatch` | `lifecycle.reopen`: `open` in its run, reason None |
| `unconfirmed`, `draft_mismatch` | `unconfirmed`, None | `uncertain` |
| `refused`, `always_allow` | `refused`, `not_sent` | `refused`, reason `refused`; `router.bug` |

- The sending receipt of a `text`, `chat` or `no-then-chat` op is `new_receipt("sending", None, SENDING_LINE, now)`.
- An `op` on stdout other than the one sent, or a missing `op` for any op but `answer`, is `error`, reason `op_mismatch`, settled from the row, and logs `router.bug`.
- `body_typed` is read only as a bool, and only for `no-then-chat`.
- None of the four new reasons counts toward `target_paused`.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_router_executor.py
MARKED_ROW = RouterRow(**router_row(snapshot={**MENU_SNAPSHOT, "escapes": {"text": "3", "chat": "4"}}))
# PERMISSION_ROW likewise: RouterRow(**router_row(snapshot=PERMISSION_SNAPSHOT)), one_time {"yes": "1", "no": "3"}

def test_op_payloads_are_c8_8s():
    assert op_payload(MARKED_ROW, "text", device_id="7c1e2b9a40d3", message_id=MID, body="Rename the columns only.",
                      signature=SIG) == {
        "principal": "app", "op": "text", "question_id": "2b3b5c56de32", "text": "3",
        "expected_label": "Type something.", "body": "Rename the columns only.",
        "message": f"app:7c1e2b9a40d3:text:{MID}", "signature": SIG}
    chat = op_payload(MARKED_ROW, "chat", device_id="7c1e2b9a40d3", message_id=MID, body=None, signature=SIG)
    assert (chat["text"], chat["expected_label"], chat["body"], chat["message"]) == (
        "4", "Chat about this", None, f"app:7c1e2b9a40d3:chat:{MID}")
    no = op_payload(PERMISSION_ROW, "no-then-chat", device_id="7c1e2b9a40d3", message_id=MID, body="Run only the fast tests.",
                    signature=SIG)
    assert (no["text"], no["expected_label"]) == ("3", "No, and tell Claude what to do differently (esc)")

def test_op_payload_refuses_an_always_allow_label_before_any_call(tmp_path, monkeypatch):  # Review Focus 2
    snapshot = {**PERMISSION_SNAPSHOT, "one_time": {"yes": "1", "no": "2"},
                "options": {"1": "Yes", "2": "Yes, and don't ask again"}}
    with pytest.raises(ValueError, match="always_allow"):
        op_payload(RouterRow(**router_row(snapshot=snapshot)), "no-then-chat", device_id="7c1e2b9a40d3",
                   message_id=MID, body="x", signature=SIG)
    # the router row read at apply time holds `snapshot`; the copy carries R8, so only the label check can refuse
    set_capabilities(ctx, Capabilities(True, True, True, True))
    events = []
    monkeypatch.setattr(router, "log_event", lambda name, **kw: events.append((name, kw.get("reason"))))
    result = run(send_router_op(ctx, permission_item, write(op="no-then-chat")))
    assert calls == [] and result.receipt["state"] == "refused" and result.receipt["code"] == "not_sent"
    assert ("router.bug", "always_allow") in events

def test_an_op_the_copy_lacks_calls_nothing(tmp_path): ...  # capabilities r6 false: text not sent, calls == []

@pytest.mark.parametrize("stdout,receipt,state,reason", [
    ({"status": "recorded", "reason": None, "op": "text"}, ("recorded", None), "answered", ("answered_text", "Answered (text)")),
    ({"status": "recorded", "reason": None, "op": "chat"}, ("recorded", None), "answered", ("answered_chat", "Continued in the chat")),
    ({"status": "recorded", "reason": None, "op": "no-then-chat", "body_typed": True}, ("recorded", None), "answered",
     ("answered_chat", "Answered 3, then chat")),
    ({"status": "refused", "reason": "no_text_path", "op": "text"}, ("refused", "changed"), "refused", ("refused", ANY)),
    ({"status": "refused", "reason": "draft_mismatch", "op": "text"}, ("refused", "draft_mismatch"), "open", None),
    ({"status": "unconfirmed", "reason": "draft_mismatch", "op": "text"}, ("unconfirmed", None), "uncertain", ("uncertain", ANY)),
    ({"status": "refused", "reason": "always_allow", "op": "no-then-chat"}, ("refused", "not_sent"), "refused", ("refused", ANY)),
])
def test_r6_and_r8_outcomes(tmp_path, stdout, receipt, state, reason):
    set_capabilities(ctx, Capabilities(True, True, True, True))
    # the item and its router row: permission_item (one_time marked) for a no-then-chat row, else the marked menu's
    item = permission_item if stdout["op"] == "no-then-chat" else menu_item
    result = run(send_router_op(ctx, item, write(op=stdout["op"])))
    stored = get_item(ctx.db, item["id"])
    assert (result.receipt["state"], result.receipt["code"]) == receipt and stored["state"] == state
    assert (None if stored["reason"] is None else (stored["reason"]["code"], stored["reason"]["text"])) == reason
    assert len(router_calls) == 1  # never retried

def test_body_typed_is_returned_for_no_then_chat(tmp_path): ...  # True, False, and None for a missing key
def test_a_reply_whose_op_is_not_the_one_sent_is_settled_from_the_row(tmp_path): ...  # router.bug op_mismatch
def test_before_runs_under_the_sessions_lock_and_before_the_call(tmp_path): ...  # order: before, then launcher
```

```python
# tests/test_engine_withdraw.py
def test_rule_1_closes_a_reply_and_a_held_chat_by_their_paths(tmp_path): ...
    # rows recorded under app:<d>:text:<mid> and app:<d>:chat:<mid>: "Answered (text)" and "Answered 3, then chat"
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_router_executor.py tests/test_engine_withdraw.py -q`
Expected: FAIL (`op_payload` undefined).

- [ ] **Step 3: Implement as the table says**

Update the module docstring's opening paragraph to name the three ops.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_router_executor.py tests/test_engine_withdraw.py tests/test_answer.py tests/test_server.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -S -m "gateway: carry Reply, Chat and No, then chat to R6 and R8 through the router executor" -- gateway/agent_inbox/executors/router.py gateway/agent_inbox/withdrawal.py gateway/tests/test_router_executor.py gateway/tests/test_engine_withdraw.py
```

---

### Task 9: The Reply call and its applier (C3.3 reply, CC-50)

**Files:**
- Create: `gateway/agent_inbox/api/dialog.py`
- Modify: `gateway/agent_inbox/api/writes.py:186-196` (the `reply` handler returns `json_response(await dialog.accept_reply(...), 202)`), `:250-256` (`_hold_body` gains `message_id`), `:835-868` (`_reply` and `_reply_given` removed); `gateway/agent_inbox/sanitize.py` (`one_line`); `gateway/agent_inbox/server.py:63`, `:92` (`APPLIER_MODULES` gains `dialog`)
- Test: create `gateway/tests/test_reply.py`; remove the slice-1 reply refusal from `gateway/tests/test_item_writes.py::test_reply_and_chat`

**Interfaces:**
- Consumes:
  - From Task 8: `send_router_op` and `OpResult`.
  - From `writes`: `bind_write`, `replay_bound`, `_check_switches`, `_taken`, `_already_answered`, `_evidence`, `_row_of`, `binding_sha256`.
  - From Task 1: `RECEIPTS`, `HELD_UNTITLED` and `REPLY_MOST`.
- Produces:
  - `sanitize.one_line(text: str, limit: int = REPLY_MOST) -> str`. `clean = outbound(text, limit)` (`empty_text`, `text_too_long`). Then 422 `one_line` if the raw `text`, not `clean`, holds LF, CR, TAB, `\u2028`, `\u2029` or any character of Unicode category `Cc`, since `sanitize` turns CR into LF and removes U+000B to U+001F and U+007F to U+009F (`sanitize._FORBIDDEN`). It returns `clean`.
  - `async dialog.accept_reply(ctx, request, device_id: str, item_id: str, body: dict) -> dict`.
  - `dialog.held_receipt(item: dict, code: str, now: float, tz: str) -> dict`, the C11.2 `held` line for `reply`, `chat` or `no_then_chat`, with the untitled forms (Task 10 uses it).
  - `HOLD_APPLIERS["reply"] = Applier(_apply_reply)`.

The imports, so that no module meets another half made:
- `dialog` imports what it takes from `writes` at its top, and nothing from `chats`.
- `writes` imports `dialog` only inside its `reply` and `chat` handlers (`from agent_inbox.api import dialog`).
- `chats` imports `held_chat_of` from `dialog` at its top (Task 10).
- `server` imports `dialog` beside `writes` and `chats`, and `APPLIER_MODULES` becomes `(writes, chats, dialog)`, so that `dialog`'s appliers are registered at startup, before any held Reply or Chat is applied or dropped.

The checks, in C3.3's order:
1. Shape: `message_id` a lowercase UUID v4, `text` a string, `display_digest` of C5.1's form, else 400 `malformed`.
2. `hold_ms`, 422 `invalid_hold`.
3. The switches: `writes_disabled`, `breaker_tripped`, `router_drift` on `router`, `target_paused` and `host_unreachable`, by `writes._check_switches`.
4. Idempotency, by device and `message_id` over `binding_sha256(item_id, text, display_digest)`. A replay is 202 with the current receipt, and another tuple is 422 `idempotency_mismatch`.
5. 404 `not_found`. 409 `already_answered` with the winner.
6. 422 `not_answerable` unless `escapes.reply.enabled`. 422 `use_answer_bar` when its via is `steward-condition`.
7. 409 `item_changed` for a digest other than the item's. It counts toward the breaker.
8. `one_line`: `empty_text`, `text_too_long` with `{n}` 2000, then `one_line` on the text as sent. The row `"   \n"` proves that `empty_text` still comes first.
9. 429 `device_rate` (`take_typed`, risky false).

Accepted, in one transaction:
- A hold with op `reply` and target the item.
- The item `held`, with its `answer` set to:
  - `answer_id`: the `message_id`; `by`: `app`; `device_id`; `via`: None; `path`: `text`.
  - `choice`: the snapshot's `escapes.text` row number, read from the row now.
  - `condition`: None; `text`: the sanitized text; `given_at`: acceptance; `hold_id`; `due_at`; `receipt`; `decision`: None.
- A row of `answers` with op `reply`.
- A `reply` audit record with no text.

202 body: `{"hold_id", "due_at", "op": "reply", "target", "answer_id": None, "message_id", "replayed", "receipt"}`.

`_apply_reply` sets the item `sending` with the `Sending` receipt, then awaits `send_router_op` with op `text`. A hold whose item no longer holds the reply returns `NOT_SENT`, as `_apply_answer` does.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_reply.py
# Each test's context carries R6 (`set_capabilities(ctx, Capabilities(True, True, True, False))`) before its menu is
# registered; the `reply_disabled` case registers it without.
BODY = {"message_id": MID, "text": "Rename the columns only; keep the index as it is.", "display_digest": None,
        "hold_ms": 3000}

def test_a_reply_is_held_with_its_receipt(tmp_path):
    status, body = post(c, d, f"/v1/items/{MENU_ID}/reply", {**BODY, "display_digest": item["display_digest"]})
    assert status == 202
    assert body == {"hold_id": ANY, "due_at": ANY, "op": "reply", "target": MENU_ID, "answer_id": None,
                    "message_id": MID, "replayed": False,
                    "receipt": {"state": "held", "code": "reply", "text": "Replied · ares-pipeline · Undo", "at": ANY}}
    stored = get_item(ctx.db, MENU_ID)
    assert stored["state"] == "held" and stored["answer"]["path"] == "text" and stored["answer"]["answer_id"] == MID
    assert stored["answer"]["choice"] == "3" and stored["answer"]["given_at"] == ts(CTX_NOW)

@pytest.mark.parametrize("change,status,code", [
    ({"message_id": MID.upper()}, 400, "malformed"), ({"display_digest": "x"}, 400, "malformed"),
    ({"hold_ms": 10001}, 422, "invalid_hold"), ("writes_disabled", 503, "writes_disabled"),
    ("no_item", 404, "not_found"), ("held_by_another", 409, "already_answered"),
    ("reply_disabled", 422, "not_answerable"), ("steward", 422, "use_answer_bar"),
    ({"display_digest": "0" * 64}, 409, "item_changed"), ({"text": "   "}, 422, "empty_text"),
    ({"text": "x" * 2001}, 422, "text_too_long"), ({"text": "   \n"}, 422, "empty_text"),
])
def test_reply_checks_in_order(tmp_path, change, status, code): ...
    # the text_too_long case's reason reads "Too long: at most 2000 characters."

@pytest.mark.parametrize("text", ["a\nb", "a\rb", "a\tb", "a\u2028b", "a\u2029b", "a\x0bb", "a\x1bb"])
def test_reply_refuses_every_line_break_and_control_character(tmp_path, text):  # Review Focus 1
    status, body = post(c, d, f"/v1/items/{MENU_ID}/reply", {**BODY, "text": text, "display_digest": digest})
    assert (status, body["error"]["code"], body["error"]["reason"]) == (
        422, "one_line", "One line only: no line break or tab.")
    assert get_item(ctx.db, MENU_ID)["state"] == "open" and holds(ctx) == []

def test_a_replay_answers_202_and_another_text_is_a_mismatch(tmp_path): ...
def test_a_risky_item_takes_a_reply_on_its_screen(tmp_path): ...  # risk risky, 202
def test_a_positron_reply_withholds_its_text_in_events(tmp_path): ...  # the event's answer.text is None

def test_the_applier_types_through_r6_and_closes_answered_text(tmp_path):
    # hold_ms 0; launcher router answers {"handled": True, "status": "recorded", "reason": None, "op": "text"}
    payload = router_payloads[0]
    assert (payload["op"], payload["text"], payload["body"]) == (
        "text", "3", "Rename the columns only; keep the index as it is.")
    assert get_item(ctx.db, MENU_ID)["reason"]["text"] == "Answered (text)"

def test_a_draft_mismatch_returns_the_item_to_its_run(tmp_path): ...  # state open, receipt draft_mismatch, one call
def test_undo_returns_the_item_and_types_nothing(tmp_path): ...
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_reply.py -q`
Expected: FAIL. Every reply is `not_answerable`.

- [ ] **Step 3: Implement as the checks say**

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_reply.py tests/test_item_writes.py tests/test_holds.py tests/test_sanitize.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add gateway/agent_inbox/api/dialog.py gateway/tests/test_reply.py
git commit -S -m "gateway: Reply on a menu, held and carried to R6" -- gateway/agent_inbox/api/dialog.py gateway/agent_inbox/api/writes.py gateway/agent_inbox/sanitize.py gateway/agent_inbox/server.py gateway/tests/test_reply.py gateway/tests/test_item_writes.py
```

---

### Task 10: Chat from a card as a held write: router-chat and No, then chat (C3.3 chat, CC-46)

**Files:**
- Modify: `gateway/agent_inbox/api/dialog.py` (the held Chat); `gateway/agent_inbox/api/writes.py:198-205` (`chat` handler: a body with `message_id` goes to `dialog.accept_held_chat`, 202; `{}` stays Task 5b's 200; anything else 400 `malformed`); `gateway/agent_inbox/api/chats.py:271-293` (`_check_chat`'s 409); `gateway/agent_inbox/holds.py:81` (OPS gains `chat`); `gateway/agent_inbox/executors/conductor.py` (`:523-567`: `send_message` gains `own_write`, `_hold_of`, `settle_cut_off_message`; `:582-597`: `_johns_outcome`; `:953-972`: `_after_other_input`; `:1040-1054`: `_johns_delivery`; `add_continuation` gains `own_write`); `gateway/agent_inbox/withdrawal.py` (rule 1 calls `chat_recorded`); `gateway/agent_inbox/server.py` (`_settle_cards` calls `chat_recorded` for a held Chat it closes `answered`; `:340-372`: `_settle_messages`, `_sending_messages`)
- Test: create `gateway/tests/test_held_chat.py`

**Interfaces:**
- Consumes:
  - From Task 8: `send_router_op`, `OpResult`, `answered_reason`.
  - From Task 4: `add_continuation`, `send_message`, `delivery_of`. This task gives `send_message` and `add_continuation` a keyword `own_write: bool = False`.
  - From Task 5a: `session_chat`, and the existing `conductor.open_chat`. From Task 5b: the unheld Chat call (`_open_chat`).
  - From Task 9: `held_receipt`, `one_line`.
  - `readers.transcripts.Transcripts.snapshot(identity, tool, mode="continuation")`, and `conductor._identity`.
- Produces:
  - `async dialog.accept_held_chat(ctx, request, device_id: str, item_id: str, body: dict) -> dict`.
  - `HOLD_APPLIERS["chat"] = Applier(_apply_chat)`.
  - `dialog.held_chat_of(db: sqlite3.Connection, session_id: str) -> dict | None`: the item of that session that is `held`, `sending` or `awaiting_confirmation` with `answer.path` `chat`.
  - `dialog.chat_recorded(ctx, item: dict, *, body_typed: bool | None, baseline: dict | None, now: float) -> None`, called in the transaction that closes the item `answered`.

The body is `{"message_id", "display_digest", "text", "as_command", "hold_ms"}`. The checks, in order:
1. Shape: `message_id` a lowercase UUID v4; `display_digest` of C5.1's form; `text` a string or null; `as_command` a bool. Else 400 `malformed`. Then `hold_ms`.
2. The switches, as the reply's.
3. Idempotency over `binding_sha256(item_id, text, display_digest)`. It comes before the item's checks, so a replay answers as C3.1 says whatever the item's escapes are now.
4. `not_found`, then `already_answered`.
5. An `escapes.chat` that is `None` or disabled is 422 `chat_unavailable`. One whose via is `conductor` or `discussion` is 409 `item_changed`.
6. For `router-chat`, a non-null `text` or an `as_command` other than false is 400 `malformed`. For `no-then-chat`, a null `text` is 400 `malformed`.
7. The digest, 409 `item_changed`.
8. For `no-then-chat`: `one_line(text)`, then 422 `confirm_command` for text starting `!` or `/` without `as_command`.
9. 429 `device_rate`.

Accepted, in one transaction:
- A hold with op `chat`.
- `session_chat(ctx, session_id, now)`, made empty when the store holds none.
- The item `held`, with `answer.path` `chat`, `answer.choice` the row number (`escapes.chat` or `one_time.no`), `answer.text` the text or null, and `given_at` the acceptance time.
- The receipt `held_receipt(item, "chat" or "no_then_chat", ...)`.
- The row of `answers` with op `chat`, and the `chat` audit record.

The 202 body is C3.1's with `op` `chat`, `answer_id` None, the `message_id`, the `receipt` and the `chat_id`.

`_apply_chat`:
1. Set the item `sending`.
2. Await `send_router_op` with op `chat` or `no-then-chat`. Its `before`, under the session's lock, takes the identity (the launcher's `identity`) and a continuation baseline (`snapshot` with mode `continuation`). A failure leaves the baseline None and never stops the call.
3. On `recorded` from stdout, in one transaction, call `chat_recorded(ctx, item, body_typed=result.body_typed, baseline=baseline, now=now)`.
4. When `body_typed` is false, await `send_message(ctx, chat, john_message)` afterwards, outside the router's lock.

`chat_recorded`:
- Adds the item's `ask` as the chat's agent message, `format` `plain`, at `now`. A permission dialog's ask is followed by a blank line and its `command.text`.
- Calls `add_continuation` when `baseline` is not None and the op was not a `no-then-chat` whose `body_typed` is false. The row's `message_id` is the held Chat's when `body_typed` is true, else None. While the row waits, the chat's turn is `agent`; otherwise it is `john`.
- Writes John's message for `no-then-chat` (`from` `john`, `via` `app`, his `device_id`, the call's `message_id`):
  - `body_typed` true: `sent`, `Sent; no reply matched yet`.
  - `body_typed` false: `sending`.
  - `body_typed` None (settled from the row): `held_unsent`, with `resend` true.
- Writes nothing else on any other outcome.
- Writes John's message on the message alone. The row of `answers` keyed (device, `message_id`) is the held Chat's, and it keeps the held Chat's receipt.

John's no-then-chat message keeps its delivery on the message alone. `_johns_outcome` and `_johns_delivery` skip `record_delivery` when the row of `answers` for (device, `message_id`) has op `chat`, so that the row keeps the held Chat's receipt (`recorded`) for a replay (C3.1) and for `tests/helpers.settled`.

The reply to a no-then-chat's text, by either path, is never marked `after_other_input` for the dialog's own interrupt record (C3.3, C2.2). The gateway cannot learn that record's request id, so it marks the row instead:
- `chat_recorded` passes `own_write=True` to `add_continuation` for a `no-then-chat` whose `body_typed` is true.
- `_apply_chat` passes `own_write=True` to `send_message` when `body_typed` is false.
- `own_write` is kept in the `conductor_sends` row's baseline (`"own_write": true`; no migration). `_after_other_input` returns False for a row so marked, since the request just before its prompt is the router's own write (the typed No, or the interrupt record). The row's learned `request_id` still serves the next send's comparison.

`_sending_messages` joins `a.op IN ('message', 'chat')` and returns `a.op`. `_settle_messages` sends a row whose op is `chat` to `conductor.settle_cut_off_message`, whatever its payload's route, since a held Chat's payload names none. `_hold_of` reads the row of `answers` whose op is `message` or `chat`.

`settle_cut_off_message` settles a `sending` message whose `answers` row has op `chat`, and which no send row names, as `held_unsent` with `resend` true and the line `Held: the session changed; nothing sent`. Every other such message stays `refused`.

`_check_chat`: while `held_chat_of(db, chat.session_id)` is not None, a message is 409 `already_answered`, its winner that item's answer.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_held_chat.py
# Each test's context carries R6 and R8 (`set_capabilities(ctx, Capabilities(True, True, True, True))`) before its
# items are registered; `menu_without_r6` and `permission_without_r8` register theirs under R1 and R2 alone.
def held(text=None, as_command=False, **kw):
    return {"message_id": MID, "display_digest": DIGEST, "text": text, "as_command": as_command, "hold_ms": 3000, **kw}

def test_chat_on_a_menu_is_held_and_names_the_chat(tmp_path):
    status, body = post(c, d, f"/v1/items/{MENU_ID}/chat", held())
    assert status == 202 and body == {"hold_id": ANY, "due_at": ANY, "op": "chat", "target": MENU_ID, "answer_id": None,
        "message_id": MID, "replayed": False, "chat_id": f"chat:{SESSION}",
        "receipt": {"state": "held", "code": "chat", "text": "Chat · ares-pipeline · Undo", "at": ANY}}
    chat = get_item(ctx.db, f"chat:{SESSION}")
    assert (chat["state"], chat["stream"]) == ("done_for_now", None) and messages(ctx, chat["id"]) == []

def test_no_then_chat_carries_the_text_and_its_own_strip(tmp_path):
    status, body = post(c, d, f"/v1/items/{PERMISSION_ID}/chat", held(text="Run only the fast tests: pytest -q -m 'not slow'."))
    assert body["receipt"]["text"] == "No, then chat · ares-pipeline · Undo"
    assert get_item(ctx.db, PERMISSION_ID)["answer"]["text"] == "Run only the fast tests: pytest -q -m 'not slow'."

@pytest.mark.parametrize("item,body,status,code", [
    ("menu", held(text="x"), 400, "malformed"), ("menu", held(as_command=True), 400, "malformed"),
    ("permission", held(text=None), 400, "malformed"), ("permission", held(text="a\nb"), 422, "one_line"),
    ("permission", held(text="/compact"), 422, "confirm_command"), ("prose_yesno", held(), 409, "item_changed"),
    ("menu_without_r6", held(), 422, "chat_unavailable"), ("permission_without_r8", held(text="x"), 422, "chat_unavailable"),
])
def test_held_chat_checks(tmp_path, item, body, status, code): ...

def test_a_replay_after_the_item_closed_still_replays(tmp_path): ...  # 202 replayed True, same chat_id

def test_a_message_to_the_chat_during_the_hold_is_already_answered(tmp_path):
    status, body = post(c, d, f"/v1/chats/chat:{SESSION}/messages", msg())
    assert (status, body["error"]["code"], body["winner"]["by"]) == (409, "already_answered", "app")

def test_undo_leaves_the_chat_empty_and_out_of_the_stream(tmp_path): ...

def test_router_chat_recorded_opens_the_chat_on_the_question(tmp_path):
    # hold 0; identity and continuation snapshot answered; router answers recorded, op chat
    assert transcript_requests[0] == {"op": "snapshot", "mode": "continuation"}
    item = get_item(ctx.db, MENU_ID)
    assert (item["state"], item["reason"]["text"]) == ("answered", "Continued in the chat")
    first = agent_messages(ctx, f"chat:{SESSION}")[0]
    assert (first["text"], first["format"]) == ("Which policy should be used for this evaluation?", "plain")
    assert get_item(ctx.db, f"chat:{SESSION}")["chat"]["turn"] == "agent" and continuation_rows(ctx) == 1

def test_no_then_chat_typed_by_r8_is_sent(tmp_path): ...  # body_typed True: John's message sent, its reply by the row
def test_no_then_chat_not_typed_goes_by_the_direct_route(tmp_path): ...
    # body_typed False: agent-deck send with the text on stdin, no continuation row, message sent
def test_a_baseline_that_cannot_be_had_does_not_stop_the_call(tmp_path): ...  # recorded, turn john, no continuation

def test_a_no_then_chat_settled_from_the_row_is_held_unsent(tmp_path):
    # withdrawal rule 1 settles the row recorded: John's message held_unsent, resend True, never sent
    assert john_message(ctx, MID)["delivery"] == {**ANY_DELIVERY, "state": "held_unsent", "resend": True}
    assert agent_deck_sends(calls) == []

def test_restart_settles_an_orphaned_no_then_chat_message_held_unsent(tmp_path):  # Review Focus 5
    # a no-then-chat message stored sending with no conductor_sends row, its only row of answers the held Chat's
    # (op chat, its payload naming no route); startup's _settle_messages reaches settle_cut_off_message, never
    # startup.message_unrouted
    assert john_message(ctx, MID)["delivery"]["state"] == "held_unsent"
    assert john_message(ctx, MID)["delivery"]["resend"] is True and agent_deck_sends(calls) == []

def test_draft_mismatch_and_refusals_write_no_message(tmp_path): ...

def test_a_no_then_chat_message_keeps_the_held_chats_receipt(tmp_path):
    # body_typed False, then the direct-route send answered sent
    assert replay(c, d, PERMISSION_ID, held(text="Run only the fast tests."))["receipt"]["state"] == "recorded"
    assert john_message(ctx, MID)["delivery"]["state"] == "sent"

def test_no_then_chat_reply_is_not_after_other_input(tmp_path):
    # an earlier gateway send to the session exists; body_typed False; the transcript holds the rejection and
    # "[Request interrupted by user for tool use]" before the direct-route send's prompt; the poll answers completed
    assert newest_agent_message(ctx, f"chat:{SESSION}")["after_other_input"] is False
    # and likewise for body_typed True, whose reply the continuation row matches
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_held_chat.py -q`
Expected: FAIL. A held body is 400 `malformed`.

- [ ] **Step 3: Implement as the rules say**

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_held_chat.py tests/test_reply.py tests/test_session_chats.py tests/test_holds.py tests/test_server.py tests/test_engine_withdraw.py tests/test_conductor_route.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add gateway/tests/test_held_chat.py
git commit -S -m "gateway: Chat on a menu or a dialog is a held write, and No, then chat carries John's text" -- gateway/agent_inbox/api/dialog.py gateway/agent_inbox/api/writes.py gateway/agent_inbox/api/chats.py gateway/agent_inbox/holds.py gateway/agent_inbox/executors/conductor.py gateway/agent_inbox/withdrawal.py gateway/agent_inbox/server.py gateway/tests/test_held_chat.py
```

---

### Task 11: The fleet's stand-in talks back, and the fixture steward answers in its grammar

**Files:**
- Create: `gateway/agent_inbox/devfleet/talkback.py`, `gateway/agent_inbox/devfleet/fixture_steward.py` (both stdlib-only)
- Modify: `gateway/agent_inbox/devfleet/fake_cli.py:119-172`; `gateway/agent_inbox/devfleet/fleet.py:99-125` (`write_fleet` makes `fleet/live/`; STATUS `tick=15` stays)
- Test: create `gateway/tests/test_talkback.py`; `gateway/tests/test_devfleet.py`

**Interfaces:**
- Produces, in `talkback`:
  - `LIVE = Path("fleet") / "live"`.
  - `read_live(state: Path, session_id: str) -> dict` and `write_live(state: Path, session_id: str, **fields) -> None`. They merge into `<state>/fleet/live/<id>.json`, written by temp file and rename, mode 0600. The keys are `status`, `substate`, `last_activity_at` and `response`. `read_live` of a session with no file is `{}`.
  - `live_substate(state: Path, session_id: str, row: dict) -> str`: `read_live(state, session_id).get("substate")`, else the fleet.json row's `substate`. It is the one reading of "the live substate", used by `fake_cli`'s send refusal and by `fleet.questions` (Task 13), so that a session no pane has written a live file for yet reads its static substate.
  - `append(transcript: Path, records: list[dict]) -> None`, and `last_uuid(transcript: Path) -> str | None`.
  - `user_record(text: str | list, *, parent: str, session_uuid: str, now: float) -> dict`.
  - `assistant_record(content: list, *, parent: str, session_uuid: str, now: float, stop: str = "end_turn") -> dict`.
  - `scripted_reply(title: str, n: int) -> str`.
  - `SCRIPTED: dict[str, tuple[str, ...]]`, keyed by fixture title. `dev-prose`'s second line ends with `?`, to exercise the chips.
- Produces, in `fixture_steward`: `respond(steward_dir: Path, text: str, now: float) -> str`.
- `fake_cli`:
  - `list` and `session show` merge each session's live `status`, `substate` and `last_activity_at` over its row.
  - `session output` returns the live `response` over the static one, with its own `content_version`.
  - `session send`:
    - Refuses a session whose `live_substate` is `interactive-menu` by printing `{"success": false, "delivery": "menu_open", "error": "interactive menu open; no keys typed"}` and exiting 1, before anything is typed.
    - Otherwise it appends the user record of the exact text and the assistant reply to the session's transcript. The reply is `fixture_steward.respond` for the steward and `scripted_reply` for the others.
    - It sets the live `response`, types into the pane as today, and answers `submitted`.

`fixture_steward.respond`:

| text, case-insensitive | reply | files |
|---|---|---|
| `dev-1 A` or `dev-1 B`, optional condition | `applied dev-1 <L> at <HH:MM>Z` | appends `D-1 <YYYYmmddTHHMMSSZ> dev-1 <L> <option text> \| by: John, in my session (pane, Discord or app, not distinguishable) \| post: - \| mail: -` to DECISIONS.md; removes the `dev-1` Questions row; Items row `dev-pin` state `active`; STATUS restamped with `waiting-john=0` |
| the same after a D-1 line exists | `closed dev-1 D-1, nothing applied` | none |
| `dev-1 more` | `dev-1: pinning 24.11 freezes the fixture lock; following unstable moves it weekly.` | none |
| `digest` | `Digest: one item, dev-pin, waits on dev-1.` (or `… is settled by D-1.`) | none |
| `dev-1 drop` | `dropped dev-1: dev-pin follows its default.` | Questions row removed |
| anything else | `Noted: <the text's first 60 characters>.` | none |

Option texts: A is `pin 24.11`, B is `follow unstable`.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_talkback.py (no tmux)
def test_a_user_and_an_assistant_record_chain_and_end_the_turn(tmp_path):
    t = tmp_path / "t.jsonl"; t.write_text(json.dumps({"type": "assistant", "uuid": "u0"}) + "\n")
    user = user_record("Append speed most.", parent=last_uuid(t), session_uuid=S, now=NOW)
    reply = assistant_record([{"type": "text", "text": "Noted."}], parent=user["uuid"], session_uuid=S, now=NOW)
    append(t, [user, reply])
    lines = [json.loads(line) for line in t.read_text().splitlines()]
    assert lines[1]["parentUuid"] == "u0" and lines[1]["message"]["content"] == "Append speed most."
    assert lines[2]["parentUuid"] == lines[1]["uuid"] and lines[2]["message"]["stop_reason"] == "end_turn"
    assert lines[2]["message"]["id"].startswith("msg_") and lines[1]["sessionId"] == S

def test_the_fixture_steward_applies_once_and_writes_its_decision(tmp_path):
    d = steward_files(tmp_path)  # fleet._steward_files written
    assert respond(d, "dev-1 A", NOW) == "applied dev-1 A at 22:20Z"
    assert (d / "DECISIONS.md").read_text() == ("D-1 20261107T222010Z dev-1 A pin 24.11 | by: John, in my session "
                                                "(pane, Discord or app, not distinguishable) | post: - | mail: -\n")
    assert "| dev-1 |" not in (d / "LEDGER.md").read_text() and "waiting-john=0" in (d / "STATUS").read_text()
    assert respond(d, "dev-1 B", NOW) == "closed dev-1 D-1, nothing applied"
    assert StewardReader(...).read()["dev-steward"].decisions[0].q_id == "dev-1"  # the gateway's own reader agrees

def test_live_state_merges_into_list_show_and_output(tmp_path, capsys, monkeypatch): ...
    # write_live(state, MENU_ID, substate="idle-at-empty-prompt", status="waiting", response="RECORDED 2"):
    # list's row substate and output's content follow it, its content_version changes
```

```python
# tests/test_devfleet.py
@pytest.mark.hera
def test_a_send_writes_the_prompt_and_a_scripted_reply_that_the_copy_matches(tmp_path):
    # fleet up on a stub-free copy (dev_config); launcher transcript snapshot; fake_cli send "Append speed most.";
    # launcher transcript poll with that prompt: outcome completed, text scripted_reply("dev-prose", 0)

@pytest.mark.hera
def test_a_send_to_an_open_menu_is_refused_before_typing(tmp_path):
    out = run_fake_cli(cfg, ["session", "send", "--json", "--no-tag", "--message-file", "-", "--no-wait",
                             "--require-input-prompt", "--", MENU_ID], stdin="hello")
    assert out.returncode == 1 and json.loads(out.stdout)["delivery"] == "menu_open"
    assert "hello" not in fleet.capture(cfg, "dev-menu")
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_talkback.py -q && env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_devfleet.py -q`
Expected: FAIL (`ModuleNotFoundError: agent_inbox.devfleet.talkback`).

- [ ] **Step 3: Implement as the table says**

Update `fake_cli`'s docstring list of calls.

- [ ] **Step 4: Run them and see them pass**

Run: the two commands of Step 2, then `.venv/bin/python -m pytest -W error -q -m 'not hera'`.
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add gateway/agent_inbox/devfleet/talkback.py gateway/agent_inbox/devfleet/fixture_steward.py gateway/tests/test_talkback.py
git commit -S -m "devfleet: the stand-in's send writes the transcript and a scripted reply; the fixture steward applies" -- gateway/agent_inbox/devfleet/talkback.py gateway/agent_inbox/devfleet/fixture_steward.py gateway/agent_inbox/devfleet/fake_cli.py gateway/agent_inbox/devfleet/fleet.py gateway/tests/test_talkback.py gateway/tests/test_devfleet.py
```

---

### Task 12: Fixture panes that answer: the menu's escape rows, a permission dialog, and re-arming

**Files:**
- Modify: `gateway/agent_inbox/devfleet/panes.py`; `gateway/agent_inbox/devfleet/fleet.py:83-96` (FLEET), `:131-138` (`up` starts each pane as `panes.py <program> <state> <title>`), new `rearm_menu`; `gateway/agent_inbox/cli.py` (`dev-fleet menu`)
- Test: `gateway/tests/test_devfleet.py`

**Interfaces:**
- Consumes: `talkback` (Task 11). `panes.py` imports it as `try: from agent_inbox.devfleet import talkback` / `except ImportError: import talkback`, so that it loads both as a package module (`fleet.py` imports `panes` for its constants, line 42) and as the script `up` runs, whose own directory is `sys.path[0]`.
- Produces:
  - `panes.PERMISSION_PREAMBLE = "I'll run the fixture fleet's tests."`, the response the permission dialog's call follows, and `panes.PERMISSION_QUESTION = "Do you want to proceed?"`.
  - `Fixture.drawn` becomes: `"Enter to select"` for `menu`, `"Do you want to proceed?"` for `permission`, else the last line of the response, so that `up`'s `_wait_drawn` sees the permission pane drawn.
  - `FLEET` gains `Fixture("dev-permission", "de0e0004-1794100000", "permission", "interactive-menu", "dev-fleet", None, "Run the fixture fleet's tests.", panes.PERMISSION_PREAMBLE, None)`. Its transcript ends with a pending `Bash` `tool_use` whose input is `{"command": "pytest -q gateway/tests", "description": "Run the fixture fleet's tests"}`.
  - `fleet.rearm_menu(cfg: Config, title: str) -> None`. For `dev-menu` it appends an assistant record with a new `AskUserQuestion` `tool_use` and sets live `interactive-menu`. For `dev-permission` it appends a new `Bash` `tool_use`. Either way it respawns the pane (`tmux respawn-pane -k`).
  - The CLI command `dev-fleet menu <title>`.
  - `panes.ALWAYS_ALLOW_TRIPWIRE = "ALWAYS-ALLOW-CHOSEN"`, a file under `<state>/fleet/` that row 2's Enter writes. No test may ever find it.

The pane programs. Every tool_result text and every draft rendering is a stand-in for the director plan's capture (ruling 5), and the module says so in one line.
- **`menu`:** rows 1 to 4 as MENU. On row 3, printable keys build a draft drawn in place of the label, `❯ 3. <draft>`; Backspace edits it, and Esc clears it.
  - Enter on row 1, row 2 or a drafted row 3 appends the AskUserQuestion `tool_result`: `User has answered your questions: "Which policy should be used for this evaluation?"="<label or draft>". You can now continue with the user's answers in mind.`. Then it appends an assistant follow-up, `Using <label or draft> for the evaluation.`, with `end_turn`.
  - Enter on row 4 appends the `tool_result` `The user wants to clarify these questions. This means they may have additional information, context or questions for you. Take their response into account and then reformulate the questions if appropriate. Start by asking them what they would like to clarify.` Then it appends an assistant turn, `What would you like to clarify about the policy?`, with `end_turn`.
  - Either way it sets live `idle-at-empty-prompt` with that response, and becomes a composer.
- **`permission`:** draws, with the selection marker on row 1:

```
────────────────────────────────────────────────────────────────────────────────
 Bash command

   pytest -q gateway/tests
   Run the fixture fleet's tests

 Do you want to proceed?
 ❯ 1. Yes
   2. Yes, and don't ask again for pytest commands
   3. No, and tell Claude what to do differently (esc)

 Esc to cancel · Tab to amend
```

  - Enter on 1 appends a `tool_result` `5 passed` and an assistant `The fixture tests pass.` with `end_turn`.
  - Enter on 3 with no draft appends the rejection `tool_result` `The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file). STOP what you are doing and wait for the user to tell you how to proceed.`, then a user record whose content is `[{"type": "text", "text": "[Request interrupted by user for tool use]"}]`, and no assistant turn.
  - Enter on 3 with a draft typed on that row appends the rejection `tool_result` with `To tell you how to proceed, the user said:\n<draft>` in place of its last sentence, then an assistant `Understood: <draft>` with `end_turn`.
  - Enter on 2 writes the tripwire and nothing else.
  - Then it sets live `idle-at-empty-prompt` and becomes a composer.
- **`prose` and `steward`:** unchanged composers. They only echo, since the stand-in's send writes their transcript.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_devfleet.py
@pytest.mark.hera
def test_type_something_takes_a_draft_and_closes_the_menu(tmp_path):
    keys(cfg, "dev-menu", "Down", "Down"); keys(cfg, "dev-menu", "-l", "Rename the columns only.")
    assert "❯ 3. Rename the columns only." in fleet.capture(cfg, "dev-menu")
    keys(cfg, "dev-menu", "Enter")
    last = transcript_records(cfg, "dev-menu")[-2:]
    assert '"Which policy should be used for this evaluation?"="Rename the columns only."' in last[0]["message"]["content"][0]["content"]
    assert last[1]["message"]["stop_reason"] == "end_turn"
    assert listed(cfg, "dev-menu")["substate"] == "idle-at-empty-prompt"

@pytest.mark.hera
def test_chat_about_this_ends_its_turn_with_a_question(tmp_path): ...  # Down x3, Enter: the clarify text, then end_turn

def test_panes_imports_as_a_package_module():
    import agent_inbox.devfleet.panes  # noqa: F401  (its talkback import falls back only when run as a script)
    from agent_inbox.devfleet import fleet  # noqa: F401

@pytest.mark.hera
def test_the_permission_dialog_parses_answers_and_never_allows_always(tmp_path):
    # Down, Down, Enter: rejection tool_result, then the interrupt record; the tripwire file is absent, always
    assert not (cfg.state_dir / "fleet" / ALWAYS_ALLOW_TRIPWIRE).exists()
    # the copy's own discord_qna.claude_permission_controls, read through the approved copy on the drawn pane:
    # three controls when copycaps.of(...).r8 is true (J7's parse); else, as at 38a1822, which takes exactly two,
    # it returns None

@pytest.mark.hera
def test_no_with_a_draft_tells_claude_what_to_do(tmp_path): ...

@pytest.mark.hera
def test_dev_fleet_menu_rearms_a_fresh_menu(tmp_path):
    first = pending_tool_use_ids(cfg, "dev-menu"); answer_menu(cfg)
    main(["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "menu", "dev-menu"])
    assert pending_tool_use_ids(cfg, "dev-menu") not in ([], first) and "Enter to select" in fleet.capture(cfg, "dev-menu")
```

- [ ] **Step 2: Run them and see them fail**

Run: `env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_devfleet.py -q`
Expected: FAIL. Row 3 prints `RECORDED 3`, and there is no `dev-permission`.

- [ ] **Step 3: Implement as the pane rules say**

Amend `test_fake_cli_lists_the_fixture_sessions` to the four titles.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_devfleet.py -q && env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_devfleet.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -S -m "devfleet: the menu's Type something. and Chat about this, a permission dialog, and dev-fleet menu" -- gateway/agent_inbox/devfleet/panes.py gateway/agent_inbox/devfleet/fleet.py gateway/agent_inbox/cli.py gateway/tests/test_devfleet.py
```

---

### Task 13: The scanner and worker stand-ins, the fleet loop, and the runbook

**Files:**
- Modify: `gateway/launcher.py` (`run_dev_scan`, `run_dev_tick`, SUBCOMMANDS, DEV_ONLY, docstring); `gateway/agent_inbox/devfleet/fleet.py` (`questions`, `scan`, `tick`, `run`; `register` becomes one `scan`; `_write_pass` removed); `gateway/agent_inbox/cli.py` (`dev-fleet scan`, `dev-fleet worker`, `dev-fleet run`, `dev-fleet bind <title>`, `dev-fleet reset`); `gateway/README.md:224-244`
- Test: `gateway/tests/test_launcher.py`, `gateway/tests/test_devfleet.py`

**Interfaces:**
- Consumes: `talkback.read_live` (Task 11), and FLEET with `dev-permission` (Task 12).
- Produces:
  - `launcher.run_dev_scan` implements C8.7's `dev-scan` row exactly. Its stdin is `{"questions": [{"where", "session", "text", "question", "kind"}]}`. `session` is the agent-deck row, as `dev-register` takes it, and `session_ids` maps `where` to `session["id"]`. It prints `{"question_ids": [...], "at": <timestamp>}`. It writes `state.json` by temp file and rename, keeping every other key.
  - `launcher.run_dev_tick` runs `direct_threads.tick()` once and prints `{}`.
  - `DEV_ONLY = ("init-stores", "dev-register", "dev-bind", "dev-scan", "dev-tick")`.
  - `fleet.questions(cfg) -> list[dict]`. It returns a `question` entry for `dev-menu` and `dev-permission` while their `talkback.live_substate` is `interactive-menu` (`text` the pane capture; `question` `MENU_QUESTION` or `Do you want to proceed?`). It returns one for `dev-prose` while its live, or static, response ends with `?` (`question` the response's last line).
  - `fleet.scan(cfg) -> list[str | None]`.
  - `fleet.tick(cfg) -> None`.
  - `fleet.run(cfg, *, scan_s: float = 60.0, tick_s: float = 5.0, passes: int | None = None) -> None`. It runs in the foreground, scanning at once and then every `scan_s`, and ticking every `tick_s`. `passes` bounds it for tests.
  - The CLI commands, each refused in production (`_development`) with exit 1:
    - `dev-fleet scan` prints the question ids.
    - `dev-fleet worker` ticks once.
    - `dev-fleet run` runs the loop until Ctrl-C.
    - `dev-fleet bind <title>` prints the discussion id.
    - `dev-fleet reset` kills the server, removes `<state>/fleet`, and runs `up`.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_launcher.py
@pytest.mark.parametrize("sub", ["dev-scan", "dev-tick"])
def test_new_dev_subcommands_refuse_live_data(tmp_path, sub): ...  # exit 3, "refused: live conductor data", no stdout

def test_dev_scan_writes_the_pass_as_the_reader_reads_it(tmp_path):
    # `launch` gains `data_files: dict[str, str] = {}`, each written into its `data` directory before the launcher runs
    payload = {"questions": [
        {"where": "local/dev-menu", "session": {"id": MENU_ID}, "text": "pane", "question": "Q?", "kind": "question"},
        {"where": "local/dev-stall", "session": {"id": STALL_ID}, "text": "", "question": "stalled", "kind": "stall"},
        {"where": "steward", "session": {"id": STEWARD_ID}, "text": "", "question": "dev-1 waits", "kind": "steward"},
        {"where": "local/x", "session": {"id": X_ID}, "text": "", "question": "boom", "kind": "error"}]}
    got, _, data = launch(tmp_path, "dev-scan", payload,
                          extra={"discord_qna.py": "def register(w, s, t, q):\n    return 'abcdef012345'\n"},
                          data_files={"state.json": json.dumps({"other": 1})})
    state = json.loads((data / "state.json").read_text())
    view = parse_view(state, 0, "America/Los_Angeles")  # readers.scanstate.parse_view(raw, mtime_ns, tz)
    assert state["other"] == 1 and got["question_ids"] == ["abcdef012345", None, None, None]
    assert [p.question_id for p in view.pass_result.pages if p.kind == "question"] == ["abcdef012345"]
    assert state["last_full_monitor_pass"]["stalled_sessions"] == [{"where": "local/dev-stall"}]
    assert state["last_full_monitor_pass"]["steward_alerts"] == [
        {"where": "steward", "kind": "steward", "detail": "dev-1 waits"}]
    assert state["last_full_monitor_pass"]["errors"] == [{"where": "local/x", "error": "boom"}]
    assert state["last_full_monitor_pass"]["session_ids"]["local/dev-menu"] == MENU_ID
```

```python
# tests/test_devfleet.py
@pytest.mark.hera
def test_one_run_pass_pages_the_fleet_and_keeps_the_scanner_fresh(tmp_path):
    fleet.up(cfg); fleet.run(cfg, scan_s=0.1, tick_s=0.05, passes=2)
    ctx = build_context(cfg); run(begun(ctx))
    assert any(i.startswith("qna:") for i in open_ids(ctx)) and f"chat:{PROSE_ID}" in open_ids(ctx)
    assert not any(i.startswith("pipe:scanner-silent") for i in open_ids(ctx))

def test_dev_fleet_commands_refuse_production(tmp_path, capsys): ...
    # each new command as main(["--env", "prod", "--state-dir", str(tmp_path), "dev-fleet", ...]): exit 1, the refusal line
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_launcher.py tests/test_devfleet.py -q`
Expected: FAIL (`invalid choice: 'dev-scan'`).

- [ ] **Step 3: Implement, then write the runbook**

`README.md`'s development section gains these steps, in order:
1. `dev-fleet up`.
2. `agent-inbox --env dev approve-router <the director's R6 and R8 commit, by its full id>`. Approve by id, not the conductor's HEAD, which carries none of R1, R2, R6 or R8. Approve with the fleet up: in development the launcher runs nothing while the fleet's tmux directory is absent, so a copy approved before `dev-fleet up` shows all four capabilities false until the gateway's next start reads them again.
3. `dev-fleet run` in its own terminal.
4. The Simulator pairing as before.
5. One line per dialog path, naming what to tap and what the pane then shows.
6. `dev-fleet menu dev-menu` to answer again.
7. `dev-fleet reset`.

Rulings 5 and 10 enter the runbook as two items for John:
- The fixture's renderings stand in until the capture.
- The pane stays read-only.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_launcher.py tests/test_devfleet.py -q && env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_devfleet.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -S -m "devfleet: dev-scan and dev-tick stand in for the scanner and the worker, run by dev-fleet run" -- gateway/launcher.py gateway/agent_inbox/devfleet/fleet.py gateway/agent_inbox/cli.py gateway/README.md gateway/tests/test_launcher.py gateway/tests/test_devfleet.py
```

---

### Task 14: Every dialog path, end to end on the fixture fleet

**Files:**
- Create: `gateway/tests/test_e2e_dialog.py`
- Modify: `gateway/tests/helpers.py` (`dialog_config`); `gateway/pyproject.toml` (marker `needs_r6r8: needs R6 and R8 in the approved router copy`); `gateway/README.md` (the run table: `AGENT_INBOX_DIALOG_COMMIT=<id> env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_e2e_dialog.py`)

**Interfaces:**
- Consumes: everything above. From `tests/helpers.py`: `dev_config`, `enrol`, `settled`, `client_for`, `signed`, `run`. From `tests/test_e2e.py`: `begun`.
- Produces: `dialog_config(tmp_path) -> tuple[Config, Capabilities]`. It skips when `AGENT_INBOX_DIALOG_COMMIT` is unset. Otherwise it calls `dev_config(tmp_path, commit=os.environ["AGENT_INBOX_DIALOG_COMMIT"])`, brings the fleet up (`fleet.up(cfg)`), then `run(copycaps.refresh(build_context(cfg)))`, and reads `copycaps.of`. The refresh is made with the fleet up because `dev_config`'s approval ran the launcher before `<state>/tmux` existed, which in development runs nothing and records `NONE` (Task 2). A test marked `needs_r6r8` skips while the capabilities lack its flag.

Each test calls `dialog_config` (which brings the fleet up), runs `fleet.scan` and one engine tick, enrols a device, acts through the signed API with `hold_ms` 0, waits with `settled`, and runs `fleet.down` in its `finally`.

- [ ] **Step 1: Write the tests**

```python
pytestmark = pytest.mark.hera

def test_chat_with_a_session_john_opened(tmp_path):  # the direct route, no R6 needed
    # POST /v1/chats {"session": dev-prose}; message "Append speed most."; match_replies tick
    assert john["delivery"]["state"] == "replied" and agent[-1]["text"] == scripted_reply("dev-prose", 0)

def test_a_prose_question_is_answered_in_its_chat(tmp_path):
    assert f"chat:{PROSE_ID}" in open_ids(ctx) and not [i for i in open_ids(ctx) if i.startswith("page:")]
    # message, reply joins, chat turn john again

def test_send_again_after_a_menu_refused_the_message(tmp_path):
    # message to dev-menu's chat while its menu is open: held_unsent, "Not sent: a menu or a draft is open in the session"
    # answer the menu (choice 1); resend: sent, then replied

def test_the_steward_answer_is_applied_never_uncertain(tmp_path):
    # answer stq:dev-steward:dev-1 with B: receipt "✓ Applied"; DECISIONS.md has D-1; the item answered
    assert receipt["text"] == "✓ Applied" and get_item(ctx.db, STQ)["state"] == "answered"

def test_no_missed_menu_after_the_menu_is_answered(tmp_path):
    # answer the menu; ticks with the clock 200 s on: no menu: item

@pytest.mark.needs_r6r8
def test_reply_on_the_menu_types_into_its_field(tmp_path):
    assert get_item(ctx.db, menu_item)["reason"]["text"] == "Answered (text)"
    assert '="Rename the columns only."' in transcript_text(cfg, "dev-menu")

@pytest.mark.needs_r6r8
def test_chat_on_the_menu_continues_in_the_sessions_chat(tmp_path):
    # held Chat; recorded: "Continued in the chat"; the chat's first agent message is the menu's question,
    # the next the follow-up turn "What would you like to clarify about the policy?"

@pytest.mark.needs_r6r8
@pytest.mark.parametrize("choice", ["1", "3"])
def test_permission_yes_and_no(tmp_path, choice): ...  # answered; the tripwire absent

@pytest.mark.needs_r6r8
def test_no_then_chat_reaches_the_agent(tmp_path):
    # held Chat with text "Run only the fast tests."; recorded "Answered 3, then chat";
    # John's message in the chat, then the agent's reply joins (by the row's typing or by the direct route)
    assert not (cfg.state_dir / "fleet" / ALWAYS_ALLOW_TRIPWIRE).exists()
```

- [ ] **Step 2: Run them before the director's commit**

Run: `env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_e2e_dialog.py -q`
Expected: with no `AGENT_INBOX_DIALOG_COMMIT`, every test is SKIPPED. With the R1 and R2 commit (`AGENT_INBOX_DIALOG_COMMIT=38a1822cd22d4762d20dd04d98e71a5d5d1d2a85`), the five unmarked tests PASS and the `needs_r6r8` ones skip. Then `.venv/bin/python -m pytest -W error -q -m 'not hera'` PASS.

- [ ] **Step 3: Fix what they find**

Fix in the task that owns the code, with that task's test, and re-run.

- [ ] **Step 4: Commit**

```bash
git add gateway/tests/test_e2e_dialog.py
git commit -S -m "gateway: an end-to-end test on the fixture fleet for each dialog path" -- gateway/tests/test_e2e_dialog.py gateway/tests/helpers.py gateway/pyproject.toml gateway/README.md
```

The task is done here, with the `needs_r6r8` tests skipping.

- [ ] **Step 5: Later, once the director plan's R6 and R8 commit exists: run them with it (no commit)**

Run: `AGENT_INBOX_DIALOG_COMMIT=<the director plan's R6 and R8 commit> env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_e2e_dialog.py -q`, then `.venv/bin/python -m pytest -W error -q`.
Expected: PASS. Any fix this run finds goes to the task that owns the code, with that task's test and its own commit; this step commits nothing.

---

## Decisions this plan makes where the documents leave a choice

1. **Where the capabilities are kept.** In `meta.router_copy` under `"capabilities"`. They are read by the launcher in `_checked_copy` (in a thread for the phone) and refreshed at start by `copycaps.refresh`. A missing record is all false.
2. **The two optional copy files.** `verify` accepts the six plus any subset of `command_judge.py` and `turn_reader.py`, but only as the approval hashed them.
3. **Where an op's payload comes from.** `text`, `chat` and `no-then-chat` payloads are built from the router row read at apply time (its `escapes` and `one_time` marks and its labels), never from served item fields. This adds nothing to `native` on the wire.
4. **Continuation rows.** These are `conductor_sends` rows with op `chat`, prompt `''` (no migration of `prompt NOT NULL`) and state `sent` at creation. They are polled with `prompt=None`.
5. **A closed card's Chat.** As C1.2 says: once closed, a card's `chat` is its session's chat, unheld, via `discussion` while that chat is bound, else via `conductor` while the catalog lists the session, else present and disabled with `Needs the pane for now`. `lifecycle.close` takes that reach from its caller (the tick's catalog and bindings in the engine and withdrawal, `escapes.reach` elsewhere) and fails closed without one. The escape is read at close time and not re-read later, so the unheld call checks the catalog again at the tap (422 `chat_unavailable` for a session no longer listed).
6. **When an empty chat enters the stream.** A chat made empty (by `POST /v1/chats` or a held Chat) enters the stream when John's message goes `sending`, not at its acceptance. An Undo then leaves it empty.
7. **One-line text.** `one_line` refuses every `Cc` control character, CR and VT among them, as well as LF, tab, U+2028 and U+2029, read in the text as John sent it, after `empty_text` and `text_too_long`. A CR typed into a menu field would be Enter, and the sanitizer would otherwise turn CR into LF or remove VT and ESC before the check could see them.
8. **Not counted toward pausing.** `no_text_path`, `draft_mismatch` and `always_allow` do not count toward `target_paused`.
9. **The item Chat call's body.** An empty object is unheld, a body with `message_id` is held, and any other body is 400 `malformed`. The held body's text-against-via `malformed` check runs right after the via check, since it needs the via.
10. **The missed-menu ask.** Its minutes still count from the menu's first sighting. The 180 s count from the later of that and the last asking item's close, kept in memory as `_asked_until`: the time of the last tick at which an item asked for the session.
11. **The fixture fleet's transcript.** The stand-in's send writes the user record and the scripted reply at once, with no running spell. Live state lives in per-session files under `<state>/fleet/live/`. A send to an open menu is refused `menu_open … no keys typed`, exit 1.
12. **`dev-scan`'s `session`.** It is the agent-deck row, as `dev-register`'s is, and `session_ids` takes its `id`.
13. **The fixture's renderings and transcript texts** for "Type something.", "Chat about this" and the No row are stand-ins, until the director plan's capture replaces them. The permission fixture takes both No forms, typed and untyped.
14. **The e2e copy.** The end-to-end tests take the director's commit from `AGENT_INBOX_DIALOG_COMMIT`, under a new marker `needs_r6r8`. `dialog_config` reads the capabilities again once the fleet is up. Task 14 commits with the R6 and R8 cases skipping; running them is a later step that commits nothing.
15. **`vocab.py` ownership.** This plan owns every `vocab.py` change of phase 2A, the Mac's three C11.1 lines included, because the pinning test compares whole tables.
16. **Test contexts' capabilities.** `make_ctx` records the slice-1 copy's markers (r1 and r2 true, r6 and r8 false), so that existing tests serve slice 1's cards unchanged; a test that needs R6 or R8 says so with `set_capabilities`. `shape_card`'s own default stays `NONE`, failing closed.
17. **John's no-then-chat message and the held Chat's row.** The message shares the held Chat's `message_id` (C3.3) and so its row of `answers`; that row keeps the held Chat's receipt, and the message's delivery lives on the message alone.
18. **The no-then-chat reply and `after_other_input`.** The gateway cannot learn the request id of the router's own write, so the send row that carries the text (the continuation row, or the direct-route send) is marked `own_write` in its baseline, and `_after_other_input` never marks its reply.
19. **Task 5's split.** Task 5a (open and message any session, the route rule, the host check, R2's rule) and Task 5b (Send again, and Chat on an item without a hold) are reviewed and committed apart.
