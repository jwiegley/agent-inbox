# Director Handover Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the director's `submit` take what the chat showed when John wrote (`shown`), keep it with the turn (`turn_shown`), and bind such a turn by identity and by no clock, as one signed commit on the branch `work/agent-inbox-handover` of the director worktree, made from 10abc17; then, as the coordinator's later step and not this stream's, recompose the line on the then-live conductor `main` with that commit directly after R8.

**Architecture:** One file of code, `director/direct_threads.py`. `submit` checks `shown` by one pattern and writes it to a new table in the insert's own transaction. `question_posts` gives each question its name. `bind_reply` forks on the turn's own `turn_shown` row: with a row, a new `bind_shown` compares the question the row names (H) with the surface's newest question (N) and holds everything but identity, or the same request with the same folded words, under two fixed reasons; without a row every line of the path at 10abc17 runs as it does there, the 20 s rule and `NOT_IN_INBOX` included. A marker, `APP_HANDOVER`, tells the gateway that the copy takes the fourth key. Nothing of a Discord turn changes, and the change stays inside `connect`, `submit`, `submit_main`, `question_posts`, `bind_reply` with its new helper, `held_notice`'s choice of a constant, and constants (with comments alone brought up to truth in `inbox_shows`, `answered` and `held_notice`), so that it re-picks onto a `main` that moved.

**Tech Stack:** Python 3.14.8 (the conductor venv's interpreter, read and run, never written), `unittest` and `unittest.mock`, sqlite3, `test_thread_continuation`'s offline harness (the real queue and the real native check on a synthetic transcript; Agent Deck, the pane and Discord as stubs), git with GnuPG signing.

**Spec:** `/Users/johnw/Products/agent-inbox-2e/docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` (cited Cn; C8.4 as amended, C8.3's `result` bullet, C8.9 and CC-74 bind this plan) and `/Users/johnw/Products/agent-inbox-2e/docs/superpowers/specs/2026-11-07-agent-inbox-design.md` (cited §n; §7.4 steps 1 to 3, §7.6, §12.3's R2 row), both at 5272e99 on `work/phase-2e`; the coordinator's rulings, `/Users/johnw/Products/agent-inbox-design/notes/scope-2/rulings-2e.md` (rulings 1, 4, 6, 12 to 15 and 17 bind this plan); the scope, `/Users/johnw/Products/agent-inbox-design/notes/scope-2/phase-2e.md` (its unit D-1, its sections 3, 5 and 6); John's decisions J1 to J4 at the end of `rulings-2d.md` (J2 defines this phase). The design governs the contracts, the rulings govern both where they speak, and John's words govern all.

**What was read, and at which commit.**
- The worktree `/Users/johnw/Products/agent-inbox-director-changes`, on `work/agent-inbox-r1-r8-on-main-3-final-2`, clean at **10abc17** (`10abc17e705dd4bc5f71e6e306f693fd80843f75`: R1 82028f0, R2 5b01a4d, R6 515f797, R8 8290d01 the landing candidate, and the no-then-chat commit, on AR1's 041c845). Every `file:line` below is at 10abc17. Its git directory is the live conductor repository's, so its commits write objects and branch refs there; `commit.gpgsign` is true with key `12D70076AB504679`.
- `director/direct_threads.py` whole (1484 lines); `director/test_app_turns.py` whole (1521 lines, **89 tests**: the app turns' tests live here, and this plan adds to this file and no other); `director/test_thread_continuation.py:1-270` (`ThreadCase`); `docs/DIRECT-THREADS.md` (52 lines).
- The record of the line, `/Users/johnw/Products/agent-inbox-r1-r8-rebase-20261114/README.md`: the whole suite is **1459** at 8290d01 and at 10abc17. `rereview-result.json` there (finding 1 and "allowance") and `closing-fix-brief.md` (ruling 1): the re-review's two probes and its three-message window stand at 10abc17 as `test_a_reply_handed_over_just_after_the_answer_reached_its_row_is_not_typed_under_that_answer` and `test_of_three_replies_written_in_a_row_none_is_typed_under_the_answer_to_the_first`, which pin a turn handed over with nothing and stay as they are.
- The live conductor `main`, **b464bd5** (`b464bd5e7e9d888980224baf42c90897b745ff9a`, "Merge the inline Pi box card"), by git objects only. It is not an ancestor of 10abc17. Since 041c845 it changed `director/direct_threads.py` in these places and no other (396a1fc): a new `refresh_terminal(discussion)` after `identity_for`, its call as the first line of `show_current`, and its two calls in `_advance`, after the queue-prior return and inside the `waiting` branch's `try`. Five files are changed both by `main` since 041c845 and by the line: `director/DISCORD-QNA.md`, `director/POLICY.md`, `director/direct_threads.py`, `director/discord_qna.py`, `director/monitor_sessions.py`. `docs/DIRECT-THREADS.md` and `director/test_app_turns.py` are untouched by `main`.
- **A prototype, in scratch only and thrown away.** The tests of Tasks 1 and 2 were run on a `git archive` copy of 10abc17's `director/` against a prototype of the change: all 26 fail or error at 10abc17; Task 1's eight pass with Task 1's code alone while 17 of Task 2's 18 fail; all 115 of `test_app_turns` and the five discussion suites' 235 pass with both; the five mutants of Task 2 Step 5 and nine more (the rule after a hold dropped, H looked for first, N read without `turn_answers`, H's words typed in place of N's, the old form's words, `match` for `fullmatch`, a second row on a duplicate, a `null` let through, every hold closing a threadless discussion) each die by an assertion of a named test. So the assertions below are measured. The code in the worktree is the implementer's to write, from the signatures and rules here.
- **A forecast for Task 4, from the same scratch.** With `main`'s diff of `direct_threads.py` applied by `patch(1)` to the prototype (one hunk with fuzz, in the `waiting` branch), this plan's 26 tests pass and two of R2's own reviewed tests fail, both because they count the calls of `Live.validate`, which `refresh_terminal` adds to: `WorkerTests.test_an_app_turns_hold_stands_when_showing_its_message_fails_at_once` (`test_app_turns.py:507`) and `AppRoutingTests.test_with_a_surface_a_hold_with_nothing_typed_closes_it_until_the_message_is_shown` (`:1490`). No merge was tried: a trial merge writes objects into the conductor repository.
- **Measured for the repair of this plan, after a builder's check, in scratch only** (`/Users/johnw/.cache/claude/claude-501/-Users-johnw-src-sys-agent-mail/b08d2817-bd2a-40fa-8e6b-e40bcc16c0f4/scratchpad/phase2e/director-repair`). The runner of Task 3 Step 1 was run, as it is printed there, on a toy suite under a scratch home: an `open`, a `read_text` and an `os.open` of the watched file each raise `PermissionError`; a read whose error the test swallows still leaves its line; a settings file that is a symbolic link is caught; a connection to a loopback address and one to a Unix socket pass; a connection, a name lookup and a `urlopen` that leave the host are refused before anything is sent. `rollback_sql.py` of Task 3 Step 2 was run, as it is printed there, against a `git archive` copy of 10abc17's `direct_threads.py` with the table `turn_shown` added to its `connect()`, on the SQL of Task 3 Step 3: it prints the line Task 3 Step 4 expects, and four altered copies of the SQL (the binding not excluded, the surface not asked, the row not asked, the state not asked) each fail one of its assertions. Two things were changed after the prototype was thrown away and are not measured by it: the last line of `test_equal_words_under_another_request_are_refused`, which is true of the two reasons as they are written here (checked as strings), and the last sentence of `INBOX_AFTER_HOLD_SHOWN`, which no test reads but by the constant's name. The whole suite was not run under the runner: Task 3 Step 1 is its first run.

## Global Constraints

**Standing rules of this program.**
- Nothing touches hera's live state: no `launchctl`; nothing under `~/.local/share/agent-inbox` or `~/.local/state/agent-inbox`; no write to the live conductor (`/Users/johnw/.local/share/agent-deck/conductor`: its working tree, its index, its stores and logs, `main` and every ref but this plan's branches); no tmux server but a test's own or the fixture fleet's, with `TMUX` emptied (this plan starts no fleet; the director's whole suite starts its own private servers, as in every earlier phase); no real agent-deck or agent-mail; no device; no keychain; never the Mac app launched, nor a test on a Mac destination.
- John's Discord and its settings file `~/.config/agent-deck/config.toml` are never read by anything this plan runs. Both harnesses the new tests use replace `direct_threads.discord.settings`, and `ThreadCase` replaces `direct_threads.api`. The whole suite is run only through Task 3's runner (its Step 1), which refuses, before it happens, and records every open of that file by the suite's process, and with it every connection and every name lookup that leaves hera; a line in its log stops the plan for a ruling. A child process that a test starts is outside the runner, as it was outside every earlier phase's run of this suite.
- The only refs this plan writes are `work/agent-inbox-handover-parts` and `work/agent-inbox-handover` (Tasks 1 to 3) and `work/agent-inbox-r1-r8-on-main-4` (Task 4, the coordinator's). Never `git push`, `git gc`, `git prune`, `git worktree add` or `remove`, `git rebase`, `git reset`, `git stash`, a checkout in the live tree, or any command run with `-C /Users/johnw/.local/share/agent-deck/conductor`. The one branch this plan ever moves is its own `work/agent-inbox-handover`, by `git switch -C`, when a fix wave folds again (Task 3 Step 7). A `cherry-pick -n` that stops on a conflict is resolved by reading both sides or left as it is and reported; never `--continue`, `--abort` or `--skip`. The parts branch is the record of the three reviewed parts, as the closing fix kept its fixups: it is never merged, never a landing point, and is named as scratch in the report of Task 3 Step 7 and in the record of Task 4 Step 8 ("what is superseded"). Both branches are written only on the coordinator's word for this plan; if the coordinator makes the commits itself, Steps 1.6, 2.6, 3.5 and 3.6 are its own and the implementer stops before each.
- Commits are signed and name their paths: `git -C $W add <paths>` then `git -C $W commit -S -F <message file>`, each message ending with the two lines `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc`.
- No invisible characters in any file written: no zero-width, bidirectional or other format character (the check is in Task 3 Step 5).
- Test first: each task's tests run and fail before its code exists, except where a step names a test that pins what must not change.
- `W=/Users/johnw/Products/agent-inbox-director-changes` and `PY=/Users/johnw/.local/share/agent-deck/conductor/venv/bin/python` throughout; a shell that keeps no variables between calls sets them, and `SCRATCH`, again in each. Tests run from the worktree's `director/`, writing no bytecode: `cd $W/director && env -u TMUX PYTHONDONTWRITEBYTECODE=1 $PY -m unittest <modules> -v`. Their stores are temporary directories under `~/Products`, as the two harnesses make and remove them.
- Scratch is `SCRATCH=/Users/johnw/.cache/claude/claude-501/-Users-johnw-src-sys-agent-mail/b08d2817-bd2a-40fa-8e6b-e40bcc16c0f4/scratchpad/phase2e/director` (message files, logs, the suite runner, the check of the rollback's SQL with its store, the copy of 10abc17, the mutants' copies). Nothing else is written outside the worktree.
- This commit changes three files and no other: `director/direct_threads.py`, `director/test_app_turns.py`, `docs/DIRECT-THREADS.md`. Nothing of `director/discord_qna.py`, `director/monitor_sessions.py` or `director/thread_transcript.py`; `receive`, `receive_reply` and `questions_before` are not edited, and what a Discord turn does is not changed (ruling 14; the scope's section 6). No hold's reason is shown in the app and no reason code is put on the row.
- The 89 tests of `test_app_turns.py` are not edited: the new tests are added after `AppRoutingTests`, before `if __name__ == "__main__":` (`:1520`), and `git -C $W diff 10abc17 -- director/test_app_turns.py | grep -c '^-[^-]'` prints `0`.
- No line John reads in the app is added: the gateway parses and serves none of a held turn's `result` (C8.3).

**The contract, exact values (C8.4 as amended; C8.3; C8.9).**
- `submit(discussion_id: str, body: str, event_id: str, shown: str | None = None) -> dict`. Stdin of `submit_main` has one of two key sets and any other is `bad_request`: `{"discussion_id", "body", "event_id"}`, or those three and `"shown"`.
- `shown`, where stdin gives it, is matched whole (`fullmatch`) against the one pattern `^(?:opening:[0-9a-f]{24}|answer:(?:[0-9]+|app:(?:[0-9a-f]{12}|ha:(?:iphone|watch)):<uuid>)|(?:later|shown):[0-9a-f]{24}:[0-9a-f]{16}|other)$`, `<uuid>` being `APP_EVENT`'s `[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}`. A `shown` that is no text, `null` among them, or that does not match is `bad_request`, checked with the other shapes and before every other refusal, and nothing is saved.
- The table: `CREATE TABLE IF NOT EXISTS turn_shown (event TEXT PRIMARY KEY, shown TEXT NOT NULL)`, made by `connect()`.
- Where stdin gave `shown` and the insert made the row, the same transaction runs `INSERT INTO turn_shown (event, shown) VALUES (?, ?)`. An ignored insert writes none: the first submit's stands, and `shown` is no part of what a duplicate is compared by. The stdout object is C8.4's five keys, unchanged: it has no `shown`.
- A question's name: `opening:<discussion>`; `answer:<event>`; `later:<discussion>:<digest>` and `shown:<discussion>:<digest>`, as their receipts are keyed without the part's number; `other` names none.
- **A turn with a row** is bound once, at the tick that binds any turn, in this order and by nothing else:
  1. N is the newest of `question_posts(db, discussion, app=True)`, whole: no 20 s rule, no `inbox_shows`.
  2. The rule after a hold, applied to N before H is looked for: where a reply of the surface was held before this one (`held_before`, with `sent` true where the surface takes no reply, so that a hold with nothing typed is passed over there) and N has no receipt newer than that hold, the reason is `NOT_SHOWN`.
  3. Where the surface has no question, or N has no native request on record, the reason is the text at 10abc17, `Native discussion request binding is unavailable; answer not sent`, whatever `shown` names.
  4. H is the question among the same whose name is `shown`. Where there is none (`other`, a post of another discussion, a post the director does not count), the reason is `NOT_THIS_DISCUSSION`.
  5. Where H is N, or N has H's request and, with white space folded as `inbox_shows` folds it (`' '.join(str(text or '').split())`, so that a context that is no text is compared as text and raises nothing inside the binding), H's words, the turn is bound to N: N's request and N's context go into `turn_bindings`. Anything else is `SUPERSEDED`.
  Each reason is raised as a `ValueError` while the row is `received`, so the turn is held `not-sent` by the code that holds any turn (`hold_kind`, `hold_app_turn`), and its hold is followed by the post of the session's current message exactly as at 10abc17 (ruling 6). Neither `INBOX_SHOWN_AFTER` nor `NOT_IN_INBOX` applies to such a turn.
- **A turn with no row** goes by `bind_reply` as it stands at 10abc17, line for line.
- A held app turn's `result` ends with `INBOX_AFTER_HOLD`, word for word as at 10abc17, for a turn with no row; with `INBOX_AFTER_HOLD_SHOWN` for a turn with a row; and with `INBOX_NO_SURFACE` for either in a thread's discussion without a thread.
- The marker: `direct_threads.APP_HANDOVER = True`.
- **The fixed words.** The contracts fix the senses and leave the words to this commit. They are these. The gateway's tests of the line read the three texts from this plan's tip by `ast` and pin them by name alone, their words being this commit's: each of `SUPERSEDED`, `NOT_THIS_DISCUSSION` and `INBOX_AFTER_HOLD_SHOWN` stays a module-level constant made of string literals alone, with no f-string, no name and no `+` of a name, so that a rewording at review needs no change on the gateway's side:

```python
APP_HANDOVER = True
APP_SHOWN = re.compile(r'^(?:opening:[0-9a-f]{24}'
                       r'|answer:(?:[0-9]+|app:(?:[0-9a-f]{12}|ha:(?:iphone|watch)):'
                       r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})'
                       r'|(?:later|shown):[0-9a-f]{24}:[0-9a-f]{16}|other)$')
SUPERSEDED = 'this reply was written under a message that the session has since moved past, so it answers nothing that stands'
NOT_THIS_DISCUSSION = "this reply was written under a message that is no question of this discussion's, so it answers nothing here"
INBOX_AFTER_HOLD_SHOWN = ('The session may have moved on, so nothing that stood before is answered now. Its current message is '
                          'posted to this discussion in Discord once it has one, and joins this chat once Discord holds that '
                          'post, unless it repeats the message this chat already ends with. A reply written under it, from '
                          'this chat or in Discord, is put to it. A reply written under an earlier message that it does not '
                          'repeat is not typed.')
```

  The form's last sentence leaves room for the allowance of step 5: a reply written under the earlier message that the current one repeats is typed, under the current one. Neither reason holds the word `superseded` in lower case: the native check's own refusal does (`A newer human request superseded this discussion question; answer not sent`), and the tests tell the two apart by it, which the last line of `test_equal_words_under_another_request_are_refused` pins. `test_app_turns.py:578` already has a module constant named `SUPERSEDED`, that `ValueError`; the new tests always write `t.SUPERSEDED`.

## Review Focus

1. **A reply that waited while the session answered.** John writes under a question; the outbox, the undo hold or a lagging stream keeps the message, up to 600 s; the session answers in between. Expected: whatever the delay, nothing is typed under the answer he had not seen, and the same words sent again under the answer are typed at once. Test: `test_a_reply_that_names_the_message_before_the_answer_is_not_typed_under_that_answer` (delays 0, 15 and 600 s) and `test_of_three_replies_written_under_the_opening_only_the_first_is_typed`, in Task 2.
2. **The same words asked again.** John answers in the pane and the session asks the same question again, word for word, under a new request. Expected: a reply that names the first asking is not put to the second; one that names the second is. Test: `test_equal_words_under_another_request_are_refused` in Task 2, with its mirror `test_other_words_under_the_same_request_are_refused`.
3. **A submit that is made twice, or fails half way.** The gateway looks a turn up after a timeout and may call again; a store error can fall between the two inserts. Expected: the first handover stands and no second row is written, a duplicate is still `duplicate` whatever `shown` it carries, and a turn's row never stands without its handover (a turn silently bound by the 20 s rule would be typed under a guess). Tests: `test_a_duplicate_submit_writes_no_second_row_and_does_not_compare_shown` and `test_a_turn_is_never_saved_without_its_handover` in Task 1.
4. **Send again while nothing can be shown, and a chat that ends with a message the director does not hold.** After a hold with Discord down or the pane unreadable, John taps Send again; or his chat ends with a prose page or a declared question (`other`). Expected: nothing is typed until the session's current message is posted, whatever the reply names; `other` is held, and held again, and the discussion's own question is answered as soon as a reply names it. Tests: `test_after_a_hold_nothing_is_typed_until_the_current_message_is_shown_whatever_the_reply_names` and `test_other_is_held_and_held_again` in Task 2.
5. **The landing's mixed states.** A store made before the table; a turn submitted by an older approved copy, with three keys, while the reloaded worker is new. Expected: `connect()` makes the table in any store it opens, and a turn with no row is bound, held and worded exactly as at 10abc17, beside turns that have one, in one pass. Tests: `test_connect_makes_turn_shown_in_a_store_made_before_it` in Task 1 and `test_a_turn_handed_over_with_nothing_keeps_the_twenty_seconds_beside_one_handed_over` in Task 2; the 89 unedited tests are the rest of that proof.
6. **A rollback of the handover while a reply waits.** A turn handed over with a name can wait unbound behind an earlier turn of its session, for up to the hour; the reverted worker would bind it by the 20 s rule, to a question its handover may not name (a reply captured as `other`, or one written under a message the session has since moved past). Expected: the record's rollback holds every such turn before the revert, each followed by the session's current message where its surface takes a reply, and leaves a turn already bound, a turn with no row and a turn past `received` as they are. Check: `rollback_sql.py`, which runs the SQL as the document holds it on a store this commit's `connect()` makes, in Task 3 Step 4 and again on the recomposed tip in Task 4 Step 7. It is a check in scratch and no test of the suite, as the record of 2026-11-14 checked the SQL of `Rolling back R2`.

---

## File Structure

| File | Responsibility | Tasks |
|---|---|---|
| `director/direct_threads.py` | `connect` (the table); `APP_SHOWN`, `submit`, `submit_main`; `question_posts` (each question's name); `SUPERSEDED`, `NOT_THIS_DISCUSSION`, `bind_shown`, `bind_reply`'s fork; `INBOX_AFTER_HOLD_SHOWN` and `held_notice`'s choice; `APP_HANDOVER` | 1, 2 |
| `director/test_app_turns.py` | `HandoverStoreTests(StoreCase)`, 8 tests; `HandoverTests(ThreadCase)`, 18 tests; 89 becomes 115 | 1, 2 |
| `docs/DIRECT-THREADS.md` | the director's record of the handover, its landing order and its rollback | 3 |
| `$SCRATCH/runner/run_suite.py` (scratch, not committed) | the whole suite with every open of John's Discord settings file, and every connection and name lookup that leaves hera, refused and recorded | 3, 4 |
| `$SCRATCH/runner/rollback_sql.py` (scratch, not committed) | the record's SQL for rolling back the handover alone, run as the document holds it on a scratch store | 3, 4 |
| `/Users/johnw/Products/agent-inbox-r1-r8-rebase-<YYYYMMDD>-handover/README.md` (new, outside both repositories) | the record of the recomposed line for the director, with the rollback | 4 |

Tasks 1 to 3 each make one signed commit on `work/agent-inbox-handover-parts`, so that each can be reviewed and rejected alone; Task 3 then folds the three into the one signed commit of `work/agent-inbox-handover`, as the closing fix folded its fixups (the record, "How the fold was made and checked"). The parts branch stays as the record of the three parts and is nothing else: never merged, never a landing point (Global Constraints).

---

### Task 1: The handover's store and `submit`

**Files:**
- Modify: `director/direct_threads.py:27-63` (`connect`: one table after `turn_answers`), `:946-949` (after `APP_EVENT`: `APP_SHOWN`), `:957-988` (`submit`), `:1459-1473` (`submit_main`)
- Test: `director/test_app_turns.py` (`HEX24`, `HEX16` and the new class `HandoverStoreTests`, after `AppRoutingTests`, before `:1520`)

**Interfaces:**
- Consumes: `connect() -> sqlite3.Connection`; `APP_EVENT`; `INSERT_RECEIVED_TURN`; `submit(discussion_id, body, event_id) -> dict` and `submit_main() -> int` as at 10abc17; the tests' `StoreCase`, `EVENT`, `UUID`, `OLD_SCHEMA`.
- Produces: the table `turn_shown(event TEXT PRIMARY KEY, shown TEXT NOT NULL)`; `APP_SHOWN: re.Pattern[str]`; `submit(discussion_id: str, body: str, event_id: str, shown: str | None = None) -> dict`; `submit_main()` taking the two key sets. Task 2 reads the handover with `SELECT shown FROM turn_shown WHERE event=?`.

- [ ] **Step 1: Check the base and make the parts branch**

```bash
W=/Users/johnw/Products/agent-inbox-director-changes
git -C $W status --short                                # expected: empty
git -C $W rev-parse HEAD                                # expected: 10abc17e705dd4bc5f71e6e306f693fd80843f75
git -C $W branch --list 'work/agent-inbox-handover*'    # expected: empty
mkdir -p $SCRATCH/runner
git -C $W rev-parse main | tee $SCRATCH/main-at-start   # the live main; Task 3 checks that nothing moved it
git -C $W switch -c work/agent-inbox-handover-parts 10abc17
```
If any expectation fails, stop and report: another stream holds the worktree.

- [ ] **Step 2: Write the failing tests**

```python
HEX24, HEX16 = "9a8b7c6d5e4f3a2b1c0d9e8f", "0123456789abcdef"


class HandoverStoreTests(StoreCase):
    """The handover at submit (contracts C8.4, CC-74): `shown`, its one pattern, and the table turn_shown."""

    def kept(self, event=EVENT):
        with closing(t.connect()) as db:
            return [tuple(row) for row in db.execute("SELECT event,shown FROM turn_shown WHERE event=?", (event,))]

    def turns(self):
        with closing(t.connect()) as db:
            return db.execute("SELECT count(*) FROM turns").fetchone()[0]

    def test_connect_makes_turn_shown_in_a_store_made_before_it(self):
        old = Path(self.tmp.name) / "old.sqlite3"
        with closing(sqlite3.connect(old)) as db, db:
            db.executescript(OLD_SCHEMA)
        with patch.object(t, "DB", old), closing(t.connect()) as db:
            columns = [(r[1], r[2], r[3], r[5]) for r in db.execute("PRAGMA table_info(turn_shown)")]
        self.assertEqual(columns, [("event", "TEXT", 0, 1), ("shown", "TEXT", 1, 0)])  # name, type, NOT NULL, key

    def test_submit_keeps_what_the_chat_showed_with_the_turn(self):
        shown = f"opening:{self.key}"
        self.assertEqual(t.submit(self.key, "Yes", EVENT, shown),
                         {"status": "saved", "reason": None, "event_id": EVENT, "discussion_id": self.key,
                          "state": "received"})
        self.assertEqual(self.kept(), [(EVENT, shown)])

    def test_a_turn_handed_over_with_nothing_has_no_row(self):
        self.assertEqual(t.submit(self.key, "Yes", EVENT)["status"], "saved")
        self.assertEqual(t.submit(self.key, "Yes", f"app:ha:watch:{UUID}", None)["status"], "saved")
        self.assertEqual((self.kept(), self.kept(f"app:ha:watch:{UUID}")), ([], []))

    def test_shown_goes_by_one_pattern(self):
        good = (f"opening:{HEX24}", "answer:0", "answer:1435990000000000001", f"answer:{EVENT}",
                f"answer:app:ha:iphone:{UUID}", f"answer:app:ha:watch:{UUID}", f"later:{HEX24}:{HEX16}",
                f"shown:{HEX24}:{HEX16}", "other")
        for n, shown in enumerate(good):
            with self.subTest(shown=shown):
                event = f"app:7c1e2b9a40d3:{UUID[:-2]}{n:02d}"
                self.assertEqual(t.submit(self.key, "Yes", event, shown)["status"], "saved")
                self.assertEqual(self.kept(event), [(event, shown)])
        bad = ("", "Other", "other\n", " other", f"opening:{HEX24.upper()}", f"opening:{HEX24[:-1]}",
               f"opening:{HEX24}:0", f"disc:{HEX24}", "answer:", "answer:30a", "answer:-1", "reply:300",
               f"answer:app:ha:ipad:{UUID}", f"answer:app:7c1e2b9a40d3:screen:{UUID}", f"answer:{EVENT.upper()}",
               f"later:{HEX24}", f"later:{HEX24}:{HEX16[:-1]}", f"shown:{HEX24}:{HEX16}:0", f"surface:{HEX24}:0",
               f"opening:{HEX24}\n", 7, True, ["other"], {"key": "other"}, b"other")
        before = self.turns()
        for shown in bad:
            with self.subTest(shown=shown):
                self.assertEqual(t.submit(self.key, "Yes", EVENT, shown),
                                 {"status": "refused", "reason": "bad_request", "event_id": EVENT,
                                  "discussion_id": self.key, "state": None})
        self.assertEqual((self.turns(), self.kept()), (before, []))

    def test_a_bad_shown_is_refused_before_every_other_check(self):
        for discussion, body in ((self.key, ""), (self.key, "x" * 4001), ("0" * 24, "Yes")):
            self.assertEqual(t.submit(discussion, body, EVENT, "opening")["reason"], "bad_request")
        self.assertEqual(t.submit(self.key, "", EVENT, "other")["reason"], "empty_body")
        self.assertEqual(t.submit("0" * 24, "Yes", EVENT, "other")["reason"], "unknown_discussion")
        self.set_discussion(state="new")
        self.assertEqual(t.submit(self.key, "Yes", EVENT, "other")["reason"], "discussion_inactive")
        self.assertEqual((self.turns(), self.kept()), (0, []))

    def test_a_duplicate_submit_writes_no_second_row_and_does_not_compare_shown(self):
        first = f"opening:{self.key}"
        self.assertEqual(t.submit(self.key, "Yes", EVENT, first)["status"], "saved")
        for shown in (first, "other", f"answer:{EVENT}", None):
            with self.subTest(shown=shown):
                self.assertEqual(t.submit(self.key, "Yes", EVENT, shown)["status"], "duplicate")
                self.assertEqual(self.kept(), [(EVENT, first)])
        self.assertEqual(t.submit(self.key, "No", EVENT, "other")["reason"], "event_conflict")
        self.assertEqual(self.kept(), [(EVENT, first)])
        # A turn first handed over with nothing stays so: its duplicate brings no row.
        bare = f"app:ha:iphone:{UUID}"
        self.assertEqual(t.submit(self.key, "Yes", bare)["status"], "saved")
        self.assertEqual(t.submit(self.key, "Yes", bare, "other")["status"], "duplicate")
        self.assertEqual((self.kept(bare), self.turns()), ([], 2))

    def test_a_turn_is_never_saved_without_its_handover(self):
        refuse = "CREATE TRIGGER refuse BEFORE INSERT ON turn_shown BEGIN SELECT RAISE(ABORT, 'store error'); END"
        with closing(t.connect()) as db, db:
            db.execute(refuse)
        with self.assertRaises(sqlite3.IntegrityError):
            t.submit(self.key, "Yes", EVENT, "other")
        self.assertEqual((self.turns(), self.kept()), (0, []))
        self.assertEqual(t.submit(self.key, "Yes", EVENT)["status"], "saved")  # with nothing, the table is not written

    def run_submit_main(self, request):
        out = io.StringIO()
        with patch.object(t.sys, "stdin", io.StringIO(json.dumps(request))), patch.object(t.sys, "stdout", out):
            self.assertEqual(t.submit_main(), 0)
        return json.loads(out.getvalue())

    def test_submit_main_takes_two_key_sets_and_no_other(self):
        three = {"discussion_id": self.key, "body": "Yes", "event_id": EVENT}
        four = {**three, "event_id": f"app:ha:iphone:{UUID}", "shown": f"opening:{self.key}"}
        self.assertEqual(self.run_submit_main(three)["status"], "saved")
        self.assertEqual(self.run_submit_main(four),
                         {"status": "saved", "reason": None, "event_id": four["event_id"], "discussion_id": self.key,
                          "state": "received"})
        self.assertEqual((self.kept(), self.kept(four["event_id"])), ([], [(four["event_id"], four["shown"])]))
        refused = {"status": "refused", "reason": "bad_request", "event_id": None, "discussion_id": None, "state": None}
        other = f"app:ha:watch:{UUID}"
        for request in ({**three, "event_id": other, "shown": None}, {**three, "event_id": other, "shown": 7},
                        {**three, "event_id": other, "shown_message_id": "m-1"},
                        {**three, "event_id": other, "shown": "other", "kind": "other"},
                        {"discussion_id": self.key, "event_id": other, "shown": "other"}):
            with self.subTest(request=sorted(request)):
                self.assertEqual(self.run_submit_main(request), refused)
        # A text that does not match is submit's own refusal, which names the event and the discussion.
        self.assertEqual(self.run_submit_main({**three, "event_id": other, "shown": "opening"}),
                         {**refused, "event_id": other, "discussion_id": self.key})
        self.assertEqual(self.turns(), 2)
```

- [ ] **Step 3: Run them and see them fail**

Run: `cd $W/director && env -u TMUX PYTHONDONTWRITEBYTECODE=1 $PY -m unittest test_app_turns.HandoverStoreTests -v`
Expected: none of the eight passes. Five end in `TypeError: submit() takes 3 positional arguments but 4 were given`; `test_a_turn_is_never_saved_without_its_handover` in `no such table: main.turn_shown`; `test_connect_makes_turn_shown_in_a_store_made_before_it` fails on `[] != [('event', 'TEXT', 0, 1), ('shown', 'TEXT', 1, 0)]`; `test_submit_main_takes_two_key_sets_and_no_other` fails on `refused` where the four keys are `saved`.

- [ ] **Step 4: Implement**
- `connect()`: the table, in the same `executescript`, after `turn_answers`.
- `APP_SHOWN`, beside `APP_EVENT`, as Global Constraints gives it; applied with `fullmatch`, as `APP_EVENT` is.
- `submit(discussion_id: str, body: str, event_id: str, shown: str | None = None) -> dict`. `None` means that nothing was handed over. A `shown` that is not `None` joins the first check: it must be a `str` that `APP_SHOWN.fullmatch` takes, else `bad_request` by the existing `result()`, before `empty_body`. Where `INSERT_RECEIVED_TURN` made the row and `shown` is not `None`, the same connection, before it returns `saved`, runs `INSERT INTO turn_shown (event, shown) VALUES (?, ?)`; the `with closing(connect()) as db, db:` that is there commits both or neither. Nothing is written on any other path. Its docstring says the fourth parameter.
- `submit_main()`: the request is passed to `submit` where its keys are the three, or the three and `shown` with a `str` under it; anything else prints the fixed `bad_request` object it prints today. A `null` therefore never reaches `submit`, where `None` has the other meaning.

- [ ] **Step 5: Run them and see them pass, then the discussion suites**

Run: `… -m unittest test_app_turns.HandoverStoreTests -v`
Expected: PASS, 8 tests.

Run: `… -m unittest test_direct_threads test_thread_continuation test_answer_routing test_reply_readiness test_app_turns`
Expected: `Ran 217 tests`, OK (209 at 10abc17 and these 8).

- [ ] **Step 6: Commit**

`$SCRATCH/msg-part1.txt` holds the subject `handover(1): submit takes what the chat showed and keeps it with the turn (contracts C8.4)`, one paragraph (the pattern, the table, the one transaction, a duplicate writing none), and the two closing lines.

```bash
git -C $W add director/direct_threads.py director/test_app_turns.py
git -C $W commit -S -F $SCRATCH/msg-part1.txt
```

### Task 2: A turn with a row is bound by what the chat showed

**Files:**
- Modify: `director/direct_threads.py:627-684` (`question_posts`: `add` at `:666-668` and its three calls), `:779-781` (after `NOT_SHOWN`: the two reasons), a new `bind_shown` before `bind_reply` (`:793`), `:819-820` (`bind_reply`'s fork), `:946-949` (`APP_HANDOVER`, beside `APP_SHOWN`), `:1086-1093` (`INBOX_AFTER_HOLD_SHOWN`, between the two forms that stand), `:1113-1120` (`held_notice`), and the comments at `:641-651`, `:698-705`, `:712-717`, `:759-761` (`inbox_shows`' docstring), `:999-1003` (`answered`'s docstring), `:1084-1085` (over `INBOX_AFTER_HOLD`) and `:1108-1111` (`held_notice`'s docstring)
- Test: `director/test_app_turns.py` (the new class `HandoverTests`, after `HandoverStoreTests`)

**Interfaces:**
- Consumes: Task 1's `turn_shown`, `APP_SHOWN` and `submit(..., shown)`; `question_posts(db, discussion, app=False) -> list[dict]`; `held_before(db, discussion, reply, sent=False)`; `takes_replies(db, discussion)`; `placed(turn)`; `NOT_SHOWN`; the table `turn_bindings`; the tests' `ThreadCase`, `Clock`, `Snowflakes` and `AppRoutingTests`' helpers, borrowed by assignment (its `setUp` is not borrowed: it calls `super()`).
- Produces: every dict of `question_posts` gains `'key': str`, the question's name; `SUPERSEDED`, `NOT_THIS_DISCUSSION`, `INBOX_AFTER_HOLD_SHOWN`, `APP_HANDOVER`, as Global Constraints gives them; `bind_shown(db: sqlite3.Connection, row: sqlite3.Row, discussion: sqlite3.Row, shown: str) -> sqlite3.Row`, which returns the turn's `turn_bindings` row (`request`, `context`) or raises `ValueError` with one of the four reasons; `bind_reply(row, discussion)`, its signature and its result unchanged.

- [ ] **Step 1: Write the failing tests**

```python
class HandoverTests(ThreadCase):
    """A turn handed over with what the chat showed (contracts C8.4, CC-74), end to end and offline on
    test_thread_continuation's harness, as AppRoutingTests runs a turn handed over with nothing.

    It is bound by identity and by no clock: to N, the surface's newest question at the binding tick, only where
    the question its `shown` names (H) is N or N has H's request and, white space folded, H's words.  Every reply
    here is handed over at once (`after=0`) unless a test says otherwise."""

    BRANCH = AppRoutingTests.BRANCH
    bound, notices, under = AppRoutingTests.bound, AppRoutingTests.notices, AppRoutingTests.under
    shown_posts, main_channel_surface = AppRoutingTests.shown, AppRoutingTests.main_channel_surface
    later_message, threadless, refusal = AppRoutingTests.later_message, AppRoutingTests.threadless, AppRoutingTests.refusal

    def setUp(self):
        super().setUp()
        self.clock = Clock()
        self.enterContext(patch.object(t, "time", self.clock))
        self.ids, self.sent = Snowflakes(self.clock), 0
        self.opening = f"opening:{self.key}"

    def app(self, text, shown, after=0):
        """John's reply from the inbox, handed over `after` seconds from now with what his chat showed: one of the
        director's names for a question, or None for a turn handed over with nothing."""
        self.sent += 1
        event = f"app:7c1e2b9a40d3:{UUID[:-2]}{self.sent:02d}"
        time.sleep(0.002)
        self.clock.wait(after)
        self.assertEqual(t.submit(self.key, text, event, shown)["status"], "saved")
        return event

    def held(self, event, reason, after=None):
        """The turn is held before any send under `reason`, its result ending with the inbox's form `after`."""
        row = self.turn(event)
        self.assertEqual((row["state"], row["hold"], row["send"]), ("held", "not-sent", None))
        self.assertEqual(row["result"], t.NEVER_SENT + reason + ". Nothing was typed into the session. "
                         + (t.INBOX_AFTER_HOLD_SHOWN if after is None else after))

    def newest_shown(self):
        """The name of the newest message shown after a hold, as its receipts are keyed without the part's number."""
        with closing(t.connect()) as db:
            row = db.execute("SELECT discussion,digest FROM shown_messages ORDER BY created DESC LIMIT 1").fetchone()
        return f"shown:{row['discussion']}:{row['digest']}"

    def keys(self):
        with closing(t.connect()) as db:
            discussion = db.execute("SELECT * FROM discussions WHERE id=?", (self.key,)).fetchone()
            return [post["key"] for post in t.question_posts(db, discussion, app=True)]

    def test_the_copy_carries_the_marker(self):
        self.assertIs(t.APP_HANDOVER, True)

    def test_a_reply_at_zero_delay_is_typed_under_the_message_it_names(self):
        self.answers = ["First answer.", "Second answer."]
        first = self.app("One.", self.opening)
        self.run_queue()
        second = self.app("Two.", f"answer:{first}")
        self.run_queue()
        self.assertEqual(self.typed, [self.under(QUESTION, "One."), self.under("First answer.", "Two.")])
        self.assertEqual([(self.turn(e)["state"], self.turn(e)["hold"]) for e in (first, second)], [("done", None)] * 2)
        self.assertEqual(self.bound(), {first: QUESTION, second: "First answer."})

    def test_replies_in_a_row_at_zero_delay_on_a_main_channel_surface_each_answer_the_answer_they_name(self):
        opening = self.main_channel_surface()
        self.answers = ["First answer.", "Second answer.", "Third answer."]
        contexts, shown = [QUESTION, "First answer.", "Second answer."], self.opening
        for n, said in enumerate(("One.", "Two.", "Three.")):
            event = self.app(said, shown)
            self.run_queue(2)  # typed and answered; no marker is posted here, and the next reply does not wait for one
            self.assertEqual((self.turn(event)["state"], self.typed[n]), ("ready", self.under(contexts[n], said)))
            shown = f"answer:{event}"
        self.assertEqual(len(self.posts), opening)

    def test_a_reply_at_zero_delay_is_typed_in_a_threadless_discussion_whose_opening_was_never_posted(self):
        self.threadless()
        self.answers = ["Counts and trends, then."]
        first = self.app("Counts and trends only.", self.opening)
        self.run_queue()
        self.assertEqual((self.turn(first)["state"], self.typed, self.posts),
                         ("done", [self.under(QUESTION, "Counts and trends only.")], []))

    def test_each_question_carries_its_name(self):
        archive = "One more thing before you answer: shall I also delete the old archive" + Q
        self.assertEqual(self.keys(), [self.opening])
        self.later_message(archive)
        later = f"later:{self.key}:{hashlib.sha256(archive.encode()).hexdigest()[:16]}"
        self.answers = ["The archive stays, then.", "Noted."]
        discord = self.reply("No, keep the archive.")
        self.run_queue()
        mine = self.app("And the review itself" + Q, f"answer:{discord}")
        self.run_queue()
        self.assertEqual(self.keys(), [self.opening, later, f"answer:{discord}", f"answer:{mine}"])
        self.app("Late.", "other")  # held: the thread is shown the session's current message
        self.run_queue()
        self.assertEqual(self.keys()[-1], self.newest_shown())
        self.assertRegex(self.keys()[-1], r"\Ashown:[0-9a-f]{24}:[0-9a-f]{16}\Z")
        self.assertTrue(all(t.APP_SHOWN.fullmatch(key) for key in self.keys()))

    def test_a_reply_that_names_the_message_before_the_answer_is_not_typed_under_that_answer(self):
        # The re-review's first probe (rereview-result.json, finding 1), with the handover.  John sends "Yes, go
        # ahead." and, while the session works, writes "Also skip the tests." under the same question.  However long
        # the outbox and the hold keep it (the outbox sends up to 600 s later), it names the opening, and the
        # surface's newest question is by then the answer: nothing is typed under an answer he had not seen.
        self.answers = [self.BRANCH, "Understood."]
        first = self.app("Yes, go ahead.", self.opening)
        self.run_queue(2)
        self.assertEqual(self.turn(first)["state"], "ready")
        for after in (0, 15, 600):
            with self.subTest(after=after):
                early = self.app("Also skip the tests.", self.opening, after=after)
                self.run_queue()
                self.held(early, t.SUPERSEDED)
                self.assertEqual(self.typed, [self.under(QUESTION, "Yes, go ahead.")])
                self.assertNotIn(early, self.bound())
        self.assertEqual((self.notices(), len(self.shown_posts())), ([], 3))
        # Sent again under the answer, at once, it is typed under it: the message shown after the hold repeats it.
        again = self.app("Also skip the tests.", f"answer:{first}")
        self.run_queue()
        self.assertEqual((self.turn(again)["state"], self.typed[1:]),
                         ("done", [self.under(self.BRANCH, "Also skip the tests.")]))

    def test_of_three_replies_written_under_the_opening_only_the_first_is_typed(self):
        # The re-review's second probe and its three-message window (rereview-result.json, "allowance"): three
        # messages John wrote in a row, none after seeing an answer.  With the 20 s stand-in the third, handed over
        # after the hold's post, went through the allowance wherever the answer had stood its time.  Each names the
        # opening, so the second and the third are both held as superseded whenever they are handed over.
        self.answers = [self.BRANCH, "Deleted."]
        first = self.app("Yes, go ahead.", self.opening)
        self.run_queue(1)
        self.assertEqual(self.turn(first)["state"], "waiting")
        second = self.app("And skip the tests.", self.opening)
        self.run_queue(2)
        self.assertEqual((self.turn(first)["state"], len(self.shown_posts())), ("done", 1))
        self.assertIn(self.BRANCH, self.shown_posts()[0])
        self.held(second, t.SUPERSEDED)
        third = self.app("Yes, definitely.", self.opening, after=30)  # past the stand-in's 20 s: no clock decides
        self.run_queue()
        self.held(third, t.SUPERSEDED)
        self.assertEqual((self.typed, self.bound()), ([self.under(QUESTION, "Yes, go ahead.")], {first: QUESTION}))
        # Written under the message the hold showed, it is typed under it.
        fourth = self.app("Yes, definitely.", self.newest_shown())
        self.run_queue()
        self.assertEqual((self.turn(fourth)["state"], self.typed[1:]), ("done", [self.under(self.BRANCH, "Yes, definitely.")]))

    def test_a_reply_under_the_answer_is_typed_under_the_shown_message_that_repeats_it(self):
        # The allowance, generalised: N is the message shown after a hold, H the answer the chat still ends with
        # (the gateway makes no chat message of an equal shown row).  The same native request and, white space
        # folded, the same words: the row's copy of the answer ends with a newline.  What is typed is N's text.
        point = "First answer. And the second point" + Q
        self.answers = [point]
        first = self.app("One.", self.opening)
        self.run_queue()
        t.change(first, result=point + "\n")
        self.lands, self.send_error = False, ValueError("Agent Deck timed out")  # sent, and it never landed
        second = self.app("Two.", f"answer:{first}")
        self.run_queue()
        self.assertEqual((self.turn(second)["hold"], len(self.shown_posts())), ("uncertain", 1))
        self.assertTrue(self.turn(second)["result"].endswith(t.INBOX_AFTER_HOLD_SHOWN + " No earlier reply is ever replayed."))
        self.lands, self.send_error, self.answers = True, None, ["Second answer."]
        third = self.app("Two, again.", f"answer:{first}")
        self.run_queue()
        self.assertEqual((self.turn(third)["state"], self.typed[-1]), ("done", self.under(point, "Two, again.")))
        self.assertEqual(self.bound()[third], point)

    def test_equal_words_under_another_request_are_refused(self):
        # John typed in the pane and the session asked the same words again.  The message shown after the hold has
        # the opening's words and another native request's: a reply that names the opening is not typed under it.
        self.human("Set the mail aside for now. Ask me again once the calendar is done.")
        self.assistant(QUESTION)
        first = self.app("Counts and trends only.", self.opening)
        self.run_queue()
        self.assertIn("superseded", self.turn(first)["result"])  # bound to the opening; the native check refuses
        self.assertEqual((self.turn(first)["hold"], len(self.shown_posts())), ("not-sent", 1))
        self.assertIn(QUESTION, self.shown_posts()[0])
        again = self.app("Counts and trends only.", self.opening)
        self.run_queue()
        self.held(again, t.SUPERSEDED)
        self.assertEqual(self.typed, [])
        asked_again = self.app("Counts and trends only.", self.newest_shown())
        self.run_queue()
        self.assertEqual((self.turn(asked_again)["state"], self.typed), ("done", [self.under(QUESTION, "Counts and trends only.")]))
        self.assertNotIn("superseded", t.SUPERSEDED + t.NOT_THIS_DISCUSSION)  # the native check's own word

    def test_other_words_under_the_same_request_are_refused(self):
        # A later message under the opening's own request: a reply that names the opening was written before it.
        archive = "One more thing before you answer: shall I also delete the old archive" + Q
        self.later_message(archive)
        mine = self.app("Yes, go ahead.", self.opening)
        self.run_queue()
        self.held(mine, t.SUPERSEDED)
        self.assertEqual((self.typed, self.bound()), ([], {}))
        # Named, the later message takes the reply: no NOT_IN_INBOX for a turn handed over with what the chat showed.
        self.answers = ["The archive goes too."]
        later = f"later:{self.key}:{hashlib.sha256(archive.encode()).hexdigest()[:16]}"
        named = self.app("Yes, go ahead.", later)
        self.run_queue()
        self.assertEqual((self.turn(named)["state"], self.typed), ("done", [self.under(archive, "Yes, go ahead.")]))

    def test_other_is_held_and_held_again(self):
        # The coordinator's rulings 4 and 15: a chat that ends with a message the director does not hold.
        for _ in range(2):
            event = self.app("Counts and trends only.", "other")
            self.run_queue()
            self.held(event, t.NOT_THIS_DISCUSSION)
        self.assertEqual((self.typed, self.bound(), self.notices(), len(self.shown_posts())), ([], {}, [], 2))
        self.answers = ["Counts and trends, then."]
        named = self.app("Counts and trends only.", self.opening)
        self.run_queue()
        self.assertEqual((self.turn(named)["state"], self.typed), ("done", [self.under(QUESTION, "Counts and trends only.")]))

    def test_a_name_that_is_no_question_of_the_surface_is_held(self):
        unposted = "A message the scanner recorded and Discord does not hold yet" + Q
        with closing(t.connect()) as db, db:
            owner = db.execute("SELECT request FROM request_owners WHERE discussion=?", (self.key,)).fetchone()["request"]
            db.execute("INSERT INTO surface_messages (discussion, digest, request, context, created) VALUES (?,?,?,?,?)",
                       (self.key, HEX16, owner, unposted, time.time()))
        self.human("Never mind the mail; look at the calendar instead.")
        self.assistant(CALENDAR)
        old = self.reply("Counts and trends only.")  # a Discord turn, held with its notice
        self.run_queue()
        self.assertEqual(self.turn(old)["state"], "held")
        for name in (f"opening:{HEX24}",              # another discussion's opening
                     f"answer:{EVENT}",               # the answer to a turn that does not exist
                     f"answer:{old}",                 # a held Discord turn, whose notice the chat shows as a reply
                     f"later:{self.key}:{HEX16}",     # a later message that Discord does not hold yet
                     f"shown:{self.key}:{HEX16}"):    # no such row
            with self.subTest(name=name):
                event = self.app("Counts and trends only.", name)
                self.run_queue()
                self.held(event, t.NOT_THIS_DISCUSSION)
        # The same turn while its notice is still to post (state notice, Discord down): the gateway reads it as
        # done, and the director counts no answer of it.  One more accepted hold (the rulings, 17).
        t.change(old, state="notice")
        with patch.object(t, "settle_hold", side_effect=ValueError("Discord is down")), \
             self.assertLogs(t.__name__, "WARNING"):
            event = self.app("Counts and trends only.", f"answer:{old}")
            self.run_queue(1)
        self.assertEqual(self.turn(old)["state"], "notice")
        self.held(event, t.NOT_THIS_DISCUSSION)
        self.assertEqual(self.typed, [])

    def test_a_reply_under_a_discord_turns_answer_that_discord_does_not_yet_hold_is_held_once(self):
        # The coordinator's ruling 12, accepted and not built around: the chat shows a Discord turn's answer from the
        # moment its row holds it, and the director counts it once its outcome post is done.
        import discord_qna
        self.main_channel_surface()
        self.answers = ["First answer.", "Second answer."]
        first = str(next(self.ids))
        discord_qna.surface_reply({"reference": str(self.post_ids[-1]), "message": first, "author": "42",
                                   "channel": "100", "text": "One."})
        self.discord_errors = [self.refusal()]  # Discord refuses the answer's post once
        with self.assertLogs(t.__name__, "WARNING"):
            self.run_queue(3)
        self.assertEqual(self.turn(first)["state"], "ready")
        early = self.app("Two.", f"answer:{first}")
        self.discord_errors = [self.refusal()]
        with self.assertLogs(t.__name__, "WARNING"):
            self.run_queue(1)
        self.held(early, t.NOT_THIS_DISCUSSION)
        self.run_queue()  # the answer's post is done
        self.assertEqual(self.turn(first)["state"], "done")
        again = self.app("Two.", f"answer:{first}")
        self.run_queue()
        self.assertEqual((self.turn(again)["state"], self.typed[1:]), ("done", [self.under("First answer.", "Two.")]))

    def test_where_the_chats_order_and_the_directors_disagree_the_reply_is_held_as_superseded(self):
        # The chat dates a later message by its row's making and a reply by its send; the director places both on
        # Discord's clock.  A later message recorded before the answer and posted after it is the director's newest
        # question and not the chat's last message: the reply names the answer and is held.  It fails closed.
        archive = "One more thing: shall I also delete the old archive" + Q
        self.answers = ["First answer."]
        first = self.app("One.", self.opening)
        with closing(t.connect()) as db, db:
            owner = db.execute("SELECT request FROM request_owners WHERE discussion=?", (self.key,)).fetchone()["request"]
            db.execute("INSERT INTO surface_messages (discussion, digest, request, context, created) VALUES (?,?,?,?,?)",
                       (self.key, hashlib.sha256(archive.encode()).hexdigest()[:16], owner, archive, time.time()))
        self.run_queue()
        with closing(t.connect()) as db:
            t.post_later_messages(db, db.execute("SELECT * FROM discussions WHERE id=?", (self.key,)).fetchone(), "200")
        self.assertEqual(self.keys()[-1][:6], "later:")
        second = self.app("Two.", f"answer:{first}")
        self.run_queue()
        self.held(second, t.SUPERSEDED)
        self.assertEqual(len(self.typed), 1)

    def test_after_a_hold_nothing_is_typed_until_the_current_message_is_shown_whatever_the_reply_names(self):
        # The rule after a hold is applied to N before H is looked for.  Nothing can be shown here (Discord down,
        # or the source without a completed message), so no post newer than the held turn stands.
        with patch.object(t, "show_current", side_effect=ValueError("nothing to show")), \
             self.assertLogs(t.__name__, "WARNING"):
            self.live.return_value.validate.side_effect = ValueError("pane changed")
            first = self.app("Counts and trends only.", self.opening)
            self.run_queue(1)
            self.live.return_value.validate.side_effect = None
            self.held(first, "pane changed")
            for name in (self.opening, "other"):
                later = self.app("Counts and trends only.", name)
                self.run_queue(1)
                self.held(later, t.NOT_SHOWN)
        self.assertEqual((self.typed, self.shown_posts()), ([], []))

    def test_in_a_threadless_discussion_a_hold_with_nothing_typed_is_passed_over_and_one_after_a_send_is_not(self):
        self.threadless()
        self.live.return_value.validate.side_effect = ValueError("pane changed")  # once
        first = self.app("Counts and trends only.", self.opening)
        self.run_queue(1)
        self.live.return_value.validate.side_effect = None
        self.held(first, "pane changed", after=t.INBOX_NO_SURFACE)
        self.lands, self.send_error = False, ValueError("Agent Deck timed out")
        second = self.app("Counts and trends only.", self.opening)
        self.run_queue()
        self.assertEqual((self.turn(second)["hold"], self.typed), ("uncertain", [self.under(QUESTION, "Counts and trends only.")]))
        self.lands, self.send_error = True, None
        third = self.app("Counts only, in fact.", self.opening)
        self.run_queue()
        self.held(third, t.NOT_SHOWN, after=t.INBOX_NO_SURFACE)
        self.assertEqual((len(self.typed), self.posts), (1, []))

    def test_a_question_with_no_native_request_binds_nothing_whatever_the_reply_names(self):
        # As at 10abc17 and under its reason.  In a threadless discussion, so that nothing is shown after the hold
        # and the second reply meets the same question.
        self.threadless()
        with closing(t.connect()) as db, db:
            db.execute("DELETE FROM request_owners WHERE discussion=?", (self.key,))
        for name in ("other", self.opening):
            with self.subTest(name=name):
                event = self.app("Counts and trends only.", name)
                self.run_queue(1)
                self.held(event, "Native discussion request binding is unavailable; answer not sent",
                          after=t.INBOX_NO_SURFACE)
        self.assertEqual((self.typed, self.posts), ([], []))

    def test_a_turn_handed_over_with_nothing_keeps_the_twenty_seconds_beside_one_handed_over(self):
        # The fork is by the turn's own row, in one store and one pass: an older approved copy's submit beside a
        # reloaded worker.  The first is held as at 10abc17, with INBOX_AFTER_HOLD's words; the second is typed.
        opening = self.main_channel_surface()
        soon = self.app("Counts and trends only.", None, after=5)
        self.run_queue()
        self.held(soon, "Native discussion request binding is unavailable; answer not sent", after=t.INBOX_AFTER_HOLD)
        self.assertEqual((self.typed, len(self.shown_posts("100")), len(self.posts)), ([], 1, opening + 1))
        self.answers = ["Counts and trends, then."]
        named = self.app("Counts and trends only.", self.opening)
        self.run_queue()
        self.assertEqual((self.turn(named)["state"], self.typed), ("done", [self.under(QUESTION, "Counts and trends only.")]))
```

- [ ] **Step 2: Run them and see them fail**

Run: `… -m unittest test_app_turns.HandoverTests -v`
Expected: 17 of the 18 fail or error: `KeyError: 'key'`; `AttributeError` for `APP_HANDOVER`, `SUPERSEDED`, `NOT_THIS_DISCUSSION` and `INBOX_AFTER_HOLD_SHOWN`; and assertions (one an `IndexError` on `self.typed`) where a reply at zero delay is held by the 20 s rule and nothing is typed. One passes already and must: `test_a_question_with_no_native_request_binds_nothing_whatever_the_reply_names` pins a reason and a form that this task may not change.

- [ ] **Step 3: Implement**
- `question_posts`: each question's dict gains `'key'`: `'opening:' + id` for the opening, whichever prefix its receipts have (`surface:` or `opening:`); `'later:' + id + ':' + digest` and `'shown:' + id + ':' + digest`; `'answer:' + event`. Its order, `ids`, `at` and every other key are as they are.
- `SUPERSEDED`, `NOT_THIS_DISCUSSION`, `INBOX_AFTER_HOLD_SHOWN` and `APP_HANDOVER`, word for word as Global Constraints gives them. Each of the three texts is a module-level constant made of string literals alone, with no f-string, no name and no `+` of a name (adjacent literals in parentheses, as Global Constraints writes them, are one literal): the gateway's tests read them by `ast` and by name.
- `bind_shown(db, row, discussion, shown)`: the five steps of Global Constraints, "A turn with a row", in that order. Step 5 folds both texts as `inbox_shows` folds them at `:776`, `' '.join(str(text or '').split())`: an answer's context is its turn's `result`, which is written from a transcript's `content` and is not always a text, and a comparison that raised `AttributeError` there would hold the turn under Python's own message. It uses the caller's connection, writes `turn_bindings` with `INSERT OR IGNORE` and returns the row read back, as `bind_reply` ends.
- `bind_reply`: the first thing inside its `with closing(connect()) as db, db:` reads the turn's `turn_shown` row, and where there is one returns `bind_shown(db, row, discussion, <its shown>)`. Every line below stays as it is.
- `held_notice`: in the connection it already opens, it reads whether the event has a `turn_shown` row; for an app turn whose surface takes replies the form is `INBOX_AFTER_HOLD_SHOWN` where it has one and `INBOX_AFTER_HOLD` where it has none. `INBOX_NO_SURFACE` and a Discord turn's words are untouched.
- Comments, one clause each, so that none states what is no longer true: `question_posts`' docstring (`:647-650`), `placed`'s (`:700-705`) and the comment over `INBOX_SHOWN_AFTER` (`:715-717`) say that they describe a turn handed over with nothing, and that a turn with a `turn_shown` row is bound by `bind_shown`; `bind_reply`'s docstring gains one paragraph that states the fork. `inbox_shows`' docstring (`:759-761`, "A later message under the same request and a message shown after a hold are posted to Discord alone") and `answered()`'s (`:999-1003`, an answer counting for a reply from the inbox `INBOX_SHOWN_AFTER` or more after it) say that they describe a reply handed over with nothing; the comment at `:1084-1085` and `held_notice`'s docstring (`:1108-1111`) name `INBOX_AFTER_HOLD_SHOWN` beside `INBOX_AFTER_HOLD`. These four are comments only: no line of code in `inbox_shows` or `answered` changes, and none of them is near a hunk of 396a1fc, so the re-pick of Task 4 is unaffected.

- [ ] **Step 4: Run them and see them pass, then the discussion suites**

Run: `… -m unittest test_app_turns.HandoverTests -v`
Expected: PASS, 18 tests.

Run: `… -m unittest test_direct_threads test_thread_continuation test_answer_routing test_reply_readiness test_app_turns`
Expected: `Ran 235 tests`, OK.

- [ ] **Step 5: The mutants of the comparison**

Each mutant is a copy of the working tree's tracked files with one edit to `bind_shown`'s step 5 in the copy's `direct_threads.py`; nothing in the worktree is edited. A baseline copy with no edit runs first.

```bash
for m in baseline any words request nofold strict; do
  mkdir -p $SCRATCH/mut/$m && (cd $W && git ls-files -z director | tar --null -T - -cf -) | tar -xf - -C $SCRATCH/mut/$m
done
# Edit $SCRATCH/mut/<name>/director/direct_threads.py for each of the five, as the table says. Then:
for m in baseline any words request nofold strict; do
  (cd $SCRATCH/mut/$m/director && env -u TMUX PYTHONDONTWRITEBYTECODE=1 $PY -m unittest \
    test_direct_threads test_thread_continuation test_answer_routing test_reply_readiness test_app_turns > ../log.txt 2>&1)
  echo "$m: $(tail -1 $SCRATCH/mut/$m/log.txt)"
done
```

| Mutant | Step 5's comparison becomes | It must fail these, each by an `AssertionError` |
|---|---|---|
| `any` | true for every H that is a question of the surface | `test_a_reply_that_names_the_message_before_the_answer_is_not_typed_under_that_answer`, `test_of_three_replies_written_under_the_opening_only_the_first_is_typed`, `test_equal_words_under_another_request_are_refused`, `test_other_words_under_the_same_request_are_refused`, `test_where_the_chats_order_and_the_directors_disagree_the_reply_is_held_as_superseded` |
| `words` | H is N, or the folded words are equal: the request is not compared | `test_equal_words_under_another_request_are_refused` |
| `request` | H is N, or the requests are equal: the words are not compared | `test_other_words_under_the_same_request_are_refused` |
| `nofold` | as written, the words compared without folding | `test_a_reply_under_the_answer_is_typed_under_the_shown_message_that_repeats_it` |
| `strict` | H is N, and nothing else | `test_a_reply_under_the_answer_is_typed_under_the_shown_message_that_repeats_it`, `test_other_is_held_and_held_again`, `test_other_words_under_the_same_request_are_refused` |

Expected: `baseline` prints `Ran 235 tests` and OK; each of the five prints FAILED with the tests its row names among its failures. `any`, `words` and `request` are the three that would type under the wrong question; `nofold` and `strict` would close the allowance that every hold relies on. Read each failure's text in the log: a mutant that dies by a `TypeError`, a `NameError` or an import error has killed nothing and is made again. A mutant that survives means a test is missing: add it to `HandoverTests`, see it fail against the mutant and pass against the code, before the commit. The report gives, for each mutant, the tests that failed.

- [ ] **Step 6: Commit**

`$SCRATCH/msg-part2.txt` holds the subject `handover(2): a turn handed over with what the chat showed is bound by identity (contracts C8.4)`, one paragraph (N, H, the allowance, the two reasons, the rule after a hold first, a turn with no row as before, the marker), the mutants' result in one line, and the two closing lines.

```bash
git -C $W add director/direct_threads.py director/test_app_turns.py
git -C $W commit -S -F $SCRATCH/msg-part2.txt
```

### Task 3: The director's record, the whole suite, and the one commit

**Files:**
- Modify: `docs/DIRECT-THREADS.md` (`:25` and `:27`, five clauses; `:29`, the paragraph that begins `What an app turn's hold brings.`, two clauses; one new paragraph after it, with one block of SQL; one sentence in `Rolling back R2` at `:35`)
- Create (scratch, not committed): `$SCRATCH/runner/run_suite.py`, `$SCRATCH/runner/rollback_sql.py`

**Interfaces:**
- Consumes: the two commits of Tasks 1 and 2 on `work/agent-inbox-handover-parts`.
- Produces: the third part's commit; the branch `work/agent-inbox-handover`, one signed commit whose parent is 10abc17 and whose tree is the parts branch's; the report (its id, the two counts, the mutants' table, the runner's two logs, the line of the rollback's SQL check). The gateway's hera-marked tests name that id as their dialog commit.

- [ ] **Step 1: The suite's count before, and what it opens**

```python
"""The director's suite as `python -m unittest discover -s . -p "test_*.py"` runs it, with every open, by this
process, of John's Discord settings file refused and recorded in the file named first, and with it every connection
and every name lookup that leaves this host."""
import os
import sys
import unittest

WATCHED = os.path.realpath(os.path.expanduser("~/.config/agent-deck/config.toml"))
LOG = sys.argv.pop(1)
LOCAL = (None, "", b"", "localhost", b"localhost", "127.0.0.1", b"127.0.0.1", "::1", b"::1")


def refuse(what):
    with open(LOG, "a") as log:
        log.write(what + "\n")
    raise PermissionError("refused in this suite run: " + what)


def hook(event, args):
    if event == "open" and args and isinstance(args[0], (str, bytes, os.PathLike)):
        if os.path.realpath(os.fsdecode(args[0])) == WATCHED:
            refuse("settings")
    elif event == "socket.connect" and isinstance(args[1], tuple) and args[1][0] not in LOCAL:
        refuse("connect")
    elif event == "socket.getaddrinfo" and args[0] not in LOCAL:
        refuse("lookup")


sys.addaudithook(hook)
unittest.main(module=None, argv=["unittest", "discover", "-s", ".", "-p", "test_*.py"])
```

Save it as `$SCRATCH/runner/run_suite.py` (a directory of its own: the script's directory is first on the import path). It refuses the open before it happens (an audit hook that raises aborts the operation) and records it, and it does the same for a connection to an address that is a host and a port other than this host's own, and for a lookup of such a name, so that the run is also closed against Discord's API; a connection to a Unix socket, as tmux's, is not looked at, and a child process that a test starts is outside it. Both sides of the comparison are resolved, so a settings file that is a symbolic link is caught. Then run the suite of 10abc17 itself, from a copy:

```bash
mkdir -p $SCRATCH/base && git -C $W archive 10abc17 | tar -xf - -C $SCRATCH/base
: > $SCRATCH/base-settings.log
ls "${TMUX_TMPDIR:-/tmp}/tmux-$(id -u)" 2>/dev/null | sort > $SCRATCH/tmux-before.txt
cd $SCRATCH/base/director && env -u TMUX PYTHONDONTWRITEBYTECODE=1 $PY $SCRATCH/runner/run_suite.py $SCRATCH/base-settings.log 2>&1 | tail -3
wc -l < $SCRATCH/base-settings.log
ls "${TMUX_TMPDIR:-/tmp}/tmux-$(id -u)" 2>/dev/null | sort | cmp - $SCRATCH/tmux-before.txt
```
The copy is the whole tree, not `director` and `docs` alone: `test_bridge_routing` (`:34`, `:56`), `test_heartbeat_wake` (`:36`) and `test_discord_qna` (`:1135`) load `../bridge.py`, the first as the module is imported, and `test_heartbeat_wake` (`:668`) reads `../.gitignore`. No test of the suite asks git anything, so a copy that is no checkout serves.

Expected: `Ran 1459 tests`, OK; `0`; and `cmp` silent (the suite starts its own private tmux servers with `-S`, and none reached the default directory). A difference in the tmux listing is read before it is blamed on the run: other sessions on hera use that directory too. If the log holds a line, a test of the reviewed line tried to read John's settings file (`settings`), or to reach an address or a name outside hera (`connect`, `lookup`), and was refused, whether or not that test then failed (the scanner's delivery calls `direct_threads.discord.settings()` at `monitor_sessions.py:5326` and `:5362`, inside a `try` whose `except Exception` at `:5387` takes what the call raises, and only twelve of the suite's 48 test files name `settings` at all): stop here, run nothing more of the whole suite, and report to the coordinator with the log and the names of the tests that failed, who rules (Tasks 1 and 2 stand on the five discussion suites, whose harnesses replace the settings). A count other than 1459 with an empty log is reported as it is, before Step 2.

- [ ] **Step 2: Write the checks of the record that fail**

```bash
cd $W && for term in turn_shown APP_SHOWN APP_HANDOVER bind_shown SUPERSEDED NOT_THIS_DISCUSSION INBOX_AFTER_HOLD_SHOWN \
    'Rolling back the handover'; do grep -q -- "$term" docs/DIRECT-THREADS.md || echo "MISSING: $term"; done
grep -o 'which is not made\|that is not made\|hands over nothing of what the chat displayed\|is not told what the chat showed\|those are posted to Discord alone' docs/DIRECT-THREADS.md | wc -l
grep "^What an app turn.s hold brings\." docs/DIRECT-THREADS.md | grep -c 'INBOX_AFTER_HOLD_SHOWN.*handed over with nothing'
```
Expected now: eight `MISSING` lines, `5`, and `0`. The third check is of the paragraph at `:29`, which the five phrases do not see: after Step 3 that paragraph names both forms and then says, of a reply handed over with nothing, what it says today of every reply from the inbox.

The check of the rollback's SQL, saved as `$SCRATCH/runner/rollback_sql.py`:

```python
"""The record's SQL for rolling back the handover alone, run as the document named second holds it, on the scratch
store named first, which this copy's own connect() makes.  Of seven turns from the agent inbox it must hold three,
the ones that have a turn_shown row, are still received and have no binding, and queue the two whose surface takes
a reply."""
import re
import sys
import time
from contextlib import closing
from pathlib import Path

store, document = Path(sys.argv[1]), Path(sys.argv[2])
sys.path.insert(0, str(Path.cwd()))
import direct_threads as t  # noqa: E402  (run from the copy's director/)

t.DB = store
FENCE = "`" * 3  # the document's code fence, not written out here
text = document.read_text(encoding="utf-8")
blocks = re.findall(FENCE + r"sql\n(BEGIN IMMEDIATE;\n(?:.*\n)*?COMMIT;\n)" + FENCE, text)
ours = [block for block in blocks if "turn_shown" in block]
assert len(ours) == 1, f"{len(ours)} SQL blocks of the document name turn_shown"
THREAD, CHANNEL, BARE = "a" * 24, "b" * 24, "c" * 24
#        name          discussion  state      row    bound   held   queued
CASES = (("unbound",    THREAD,  "received", True,  False,  True,  True),
         ("bound",      THREAD,  "received", True,  True,   False, False),
         ("no-row",     THREAD,  "received", False, False,  False, False),
         ("waiting",    THREAD,  "waiting",  True,  True,   False, False),
         ("held",       THREAD,  "held",     True,  False,  False, False),
         ("channel",    CHANNEL, "received", True,  False,  True,  True),
         ("threadless", BARE,    "received", True,  False,  True,  False))
event = {case[0]: f"app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c{n:02d}" for n, case in enumerate(CASES)}
now = time.time()
with closing(t.connect()) as db, db:
    for key, state, thread in ((THREAD, "active", "200"), (CHANNEL, "active", None), (BARE, "opening", None)):
        db.execute("INSERT INTO discussions (id, location, identity, context, state, thread, created) "
                   "VALUES (?, 'local/test', '{}', 'A question', ?, ?, ?)", (key, state, thread, now - 86400))
    db.execute("INSERT INTO surfaces (discussion, kind, human) VALUES (?, 'channel', 'native:human')", (CHANNEL,))
    for n, (name, discussion, state, row, bound, _, _) in enumerate(CASES):
        db.execute("INSERT INTO turns (event, discussion, body, state, created, result, hold) VALUES (?,?,?,?,?,?,?)",
                   (event[name], discussion, "Yes", state, now - 60 + n, "as it was" if state == "held" else None,
                    "uncertain" if state == "held" else None))
        if row:
            db.execute("INSERT INTO turn_shown (event, shown) VALUES (?, 'other')", (event[name],))
        if bound:
            db.execute("INSERT INTO turn_bindings (event, request, context) VALUES (?, 'native:1', 'A question')",
                       (event[name],))


def read():
    with closing(t.connect()) as db:
        turns = {r["event"]: (r["state"], r["hold"], r["wait"], r["result"]) for r in db.execute("SELECT * FROM turns")}
        queued = {r["event"]: (r["discussion"], r["tried"]) for r in db.execute("SELECT * FROM holds_to_show")}
        kept = db.execute("SELECT (SELECT count(*) FROM turn_shown), (SELECT count(*) FROM turn_bindings)").fetchone()
    return turns, queued, tuple(kept)


before = read()
for run in (1, 2):  # run again, it changes nothing
    with closing(t.connect()) as db:
        db.executescript(ours[0])
    turns, queued, kept = read()
    for name, discussion, state, row, bound, held, queues in CASES:
        got = turns[event[name]]
        if held:
            assert got[:3] == ("held", "not-sent", None) and got[3].startswith(t.NEVER_SENT), (run, name, got)
            assert got[3].endswith(". Nothing was typed into the session."), (run, name, got)
        else:
            assert got == before[0][event[name]], (run, name, got)
        assert (event[name] in queued) is queues, (run, name, queued)
        assert not queues or queued[event[name]] == (discussion, 0), (run, name, queued)
    assert kept == before[2], (run, kept)
print("held:", ", ".join(case[0] for case in CASES if case[5]) + ";", "queued to show:",
      ", ".join(case[0] for case in CASES if case[6]))
```

It imports the worktree's `direct_threads` and calls nothing of it but `connect()`, on the scratch store: no settings are read and nothing is posted. Run it now:

```bash
rm -f $SCRATCH/rollback.sqlite3
cd $W/director && env -u TMUX PYTHONDONTWRITEBYTECODE=1 $PY $SCRATCH/runner/rollback_sql.py $SCRATCH/rollback.sqlite3 $W/docs/DIRECT-THREADS.md
```
Expected now: `AssertionError: 0 SQL blocks of the document name turn_shown`.

- [ ] **Step 3: Write the record**
- The paragraphs at `:25` and `:27` describe a turn handed over with nothing from here on, and keep every sentence but five clauses, each of which is reworded so that Step 2's phrase is gone. At `:25`, "those are posted to Discord alone" becomes: posted to Discord, and shown in the chat by the gateway only while its copy carries the handover (the new paragraph). At `:27`, "hands over nothing of what the chat displayed" and "is not told what the chat showed" are said of a turn handed over with nothing; and the two clauses that call the C8.4 amendment not made ("which is not made, and until it is", "an amendment of contracts C8.4 that is not made") say that it is the handover below, and that the 20 s stand for a turn handed over with nothing.
- The paragraph at `:29` (`What an app turn's hold brings.`) keeps every sentence but two clauses, which after this commit are false of a turn with a row. "ending with the inbox's form of what follows (`INBOX_AFTER_HOLD`)" names both forms: `INBOX_AFTER_HOLD` for a turn handed over with nothing, `INBOX_AFTER_HOLD_SHOWN` for one handed over with what the chat showed. And the sentence "a reply from the inbox where the post is the message its chat already ends with ... and otherwise once the session has answered a reply made in Discord, since the inbox shows that answer; in either case only once that message has stood its 20 s" is said of a reply from the inbox handed over with nothing, in those words, with a pointer to the new paragraph for a reply handed over with what the chat showed. The phrase "has stood its 20 s" stays, here and at `:27`, since it is true of such a reply.
- One new paragraph, after the one that begins `What an app turn's hold brings.`, beginning `The handover of what the chat showed (2026-11-14; contracts C8.4, CC-74):`. It states, in the document's own prose:
  - `submit(discussion_id, body, event_id, shown=None)` and stdin's two key sets; `shown`'s five forms, the one pattern `APP_SHOWN`, and that a `null` or a text that does not match is `bad_request` with nothing saved;
  - `turn_shown(event, shown)`: made by `connect()`, written in the insert's own transaction and only when the row was made; a duplicate writes none and is not compared by it;
  - the binding of a turn with a row (`bind_shown`): N, H, the five steps in their order, the allowance and what it is for (the message shown after a hold repeats the message the chat ends with), `SUPERSEDED` and `NOT_THIS_DISCUSSION` with their senses, and that neither the 20 s nor `NOT_IN_INBOX` applies; that what is typed as the question is N's text;
  - a turn with no row: everything the paragraphs above say, unchanged;
  - `INBOX_AFTER_HOLD_SHOWN`, and that the post after a hold is as it was;
  - `APP_HANDOVER`, the marker the gateway reads;
  - the holds that are accepted and not built around: a reply under a Discord turn's answer before Discord holds its post, and under a Discord turn that is held or in `notice` (the coordinator's ruling 12), each `NOT_THIS_DISCUSSION`; a reply where the chat's order and Discord's clock disagree, `SUPERSEDED`;
  - landing: the bridge and the heartbeat are reloaded together first, since the reloaded worker's `connect()` makes `turn_shown` in the live store; only then is the gateway's router copy approved at a commit that holds the handover;
  - `Rolling back the handover` alone, in this order: stop the gateway, and keep it stopped until its copy is approved again; stop the bridge and the heartbeat; back up `direct-threads.sqlite3`; with everything stopped, hold every turn of the inbox's that has a `turn_shown` row, is still `received` and has no `turn_bindings` row, by the SQL below, since the reverted worker would bind such a turn by the 20 s rule, to a question its handover may not name (a turn already bound keeps its binding, since the worker reads `turn_bindings` before it binds; a turn past `received` goes on as it is; a turn with no row is untouched); revert the one commit; reload the bridge and the heartbeat together; the table stays, unused; approve the gateway's copy again at the reverted commit before it starts, where its marker reads false. A turn held so reads as any turn held before a send (`hold` `not-sent`: `Held: nothing sent` in the chat, with Send again), and where its surface takes a reply its queued row makes the reverted worker post the session's current message, as after any hold; in a thread's discussion without a thread nothing is queued. The same SQL is run first in any rollback that takes the handover out together with other commits.
  - The SQL, in a fenced `sql` block of its own as `Rolling back R2`'s is, word for word (Step 2's check reads the block that names `turn_shown`, and the document has one such block):

```sql
BEGIN IMMEDIATE;
INSERT OR IGNORE INTO holds_to_show (event, discussion, created, tried)
  SELECT t.event, t.discussion, CAST(strftime('%s','now') AS REAL), 0 FROM turns t JOIN discussions d ON d.id=t.discussion
  WHERE t.state='received' AND t.event IN (SELECT event FROM turn_shown)
    AND t.event NOT IN (SELECT event FROM turn_bindings)
    AND (COALESCE(d.thread,'')<>'' OR (SELECT kind FROM surfaces WHERE discussion=d.id)='channel');
UPDATE turns SET state='held', hold='not-sent', wait=NULL,
  result='Not sent: held for the rollback of the handover. Nothing was typed into the session.'
  WHERE state='received' AND event IN (SELECT event FROM turn_shown)
    AND event NOT IN (SELECT event FROM turn_bindings);
COMMIT;
```

- In `Rolling back R2` (`:35`), where it says that the four columns and the table `turn_answers` stay, unused: `turn_shown` stays with them. The SQL of `Rolling back R2` is unchanged: it settles every turn of the inbox's, with or without a row, and needs nothing of the handover's.

- [ ] **Step 4: Run the check and the whole suite**

Run Step 2's first block of commands. Expected: no `MISSING` line, `0`, and `1`. Then Step 2's run of `rollback_sql.py`, with its `rm -f` first. Expected: the one line `held: unbound, channel, threadless; queued to show: unbound, channel`. An `AssertionError` names the run, the turn and what its row holds: the SQL in the document is then not the SQL of Step 3, or this commit's `connect()` makes another store than Task 1 says.

```bash
git -C $W status --short --ignored > $SCRATCH/status-before.txt
ls "${TMUX_TMPDIR:-/tmp}/tmux-$(id -u)" 2>/dev/null | sort > $SCRATCH/tmux-before.txt
: > $SCRATCH/tip-settings.log
cd $W/director && env -u TMUX PYTHONDONTWRITEBYTECODE=1 $PY $SCRATCH/runner/run_suite.py $SCRATCH/tip-settings.log 2>&1 | tail -3
wc -l < $SCRATCH/tip-settings.log
git -C $W status --short --ignored | cmp - $SCRATCH/status-before.txt
ls "${TMUX_TMPDIR:-/tmp}/tmux-$(id -u)" 2>/dev/null | sort | cmp - $SCRATCH/tmux-before.txt
for i in $(seq 20); do cd $W/director && env -u TMUX PYTHONDONTWRITEBYTECODE=1 $PY -m unittest test_app_turns 2>&1 | tail -1; done | sort | uniq -c
```
Expected: `Ran 1485 tests`, OK (1459 and the 26); `0`, and a line in the log stops the task as in Step 1; the first `cmp` silent (both listings hold the record's uncommitted edit and the two ignored `__pycache__` directories, and nothing else), so the suite left no file; the second `cmp` silent, so no tmux server of the suite's reached the default directory, as the record of 2026-11-14 found after each of its runs (a difference is read before it is blamed on the run: other sessions on hera use that directory too); `20 OK` (the routing tests run on a clock set ahead and on Discord ids a millisecond apart: twenty runs in a row show that none of the new ones is flaky).

- [ ] **Step 5: Check the shape of the change, and commit the third part**

```bash
cd $W && for f in director/direct_threads.py director/test_app_turns.py docs/DIRECT-THREADS.md; do
  $PY -I -c 'import sys,unicodedata; t=open(sys.argv[1],encoding="utf-8").read(); sys.exit(any(unicodedata.category(c) in ("Cf","Zl","Zp") for c in t))' "$f" || echo "INVISIBLE: $f"
done                                                                        # expected: no output
git -C $W diff 10abc17 -- director/test_app_turns.py | grep -c '^-[^-]'     # expected: 0
git -C $W diff --quiet 10abc17 -- director/discord_qna.py director/monitor_sessions.py director/thread_transcript.py && echo untouched
git -C $W add docs/DIRECT-THREADS.md
git -C $W commit -S -F $SCRATCH/msg-part3.txt    # subject: handover(3): the director's record of the handover, its landing and its rollback
git -C $W diff --stat 10abc17 HEAD               # expected: the three files of Global Constraints and no other
```

- [ ] **Step 6: Fold the three parts into the one commit**

`$SCRATCH/msg-handover.txt` holds the subject `feat(discord): R2's handover, a reply from the agent inbox is bound by what the chat showed`, and a body that states: what `submit` takes and keeps; the binding of a turn with a row, in the five steps; the two reasons and the new form by their constants' names; what stays (a turn with no row and its 20 s, every Discord turn, the post after a hold); the marker; `test_app_turns` 89 to 115 and the suite 1459 to 1485; the mutants killed; that it was made on 10abc17 and stands directly after R8 on a recomposed line; the three parts' ids; and the two closing lines.

```bash
git -C $W log --format='%G? %h %s' 10abc17..work/agent-inbox-handover-parts   # expected: three lines, G on each
git -C $W switch -c work/agent-inbox-handover 10abc17
git -C $W -c rerere.enabled=false -c core.attributesFile=/dev/null cherry-pick -n 10abc17..work/agent-inbox-handover-parts
git -C $W commit -S -F $SCRATCH/msg-handover.txt
git -C $W log -1 --format=%B | tail -2                                       # expected: the two closing lines
git -C $W diff --quiet work/agent-inbox-handover-parts work/agent-inbox-handover && echo "same tree"
git -C $W log --format='%G? %H %P %s' 10abc17..work/agent-inbox-handover     # expected: one line, G, parent 10abc17e705dd...
git -C $W diff --stat 10abc17 work/agent-inbox-handover                      # expected: three files
git -C $W rev-parse main | cmp - $SCRATCH/main-at-start && echo "main unmoved"
git -C $W status --short                                                     # expected: empty
```
Expected: `same tree`, one `G` line, three files, `main unmoved`, a clean tree. The picks are of commits made on the same base and meet no conflict; one that stops is reported, not continued. The worktree is left on `work/agent-inbox-handover`. `main` is the live conductor's branch, and the director lands on it at will (it moved twice on 2026-11-14): if it differs from the id saved at the start, read `git -C $W reflog show main -3`. A move made by the director's own landing is reported with the new id (Task 4 then starts from it) and stops nothing; this stream never names `main` in a command that writes. Any other move stops the task and is reported.

- [ ] **Step 7: Report**

The one commit's full id (the gateway's `AGENT_INBOX_DIALOG_COMMIT` for the scratch tip); the three parts' ids, and that `work/agent-inbox-handover-parts` is scratch, the record of the three parts, never merged and never a landing point; 1459 before and 1485 after, with the runner's two logs' line counts and the two comparisons of the tmux directory; the line `rollback_sql.py` printed; the mutants' table; `main`'s id at the start and at the end; anything a step found other than as expected. A fix after review is one more signed commit on `work/agent-inbox-handover-parts`, with its test first, and the fold made again by `git -C $W switch -C work/agent-inbox-handover 10abc17` and Step 6's pick of the whole range: the id changes, and the report says so to the gateway's stream.

### Task 4: The recomposition (the coordinator's; not built by this plan's stream)

**This task is the coordinator's to dispatch, after Tasks 1 to 3 are reviewed and the gateway's end-to-end cases have passed at 10abc17 and at the handover commit. An implementer of Tasks 1 to 3 stops at Task 3 Step 7.** It composes the line again on the then-live conductor `main` and writes the director's record. It lands nothing: the landing is the director's review and John's word.

**Files:**
- On a new branch `work/agent-inbox-r1-r8-on-main-4` of the director worktree: what R1, R2, R6, R8, the handover commit and the no-then-chat commit change
- Create: `/Users/johnw/Products/agent-inbox-r1-r8-rebase-<YYYYMMDD>-handover/README.md`

**Interfaces:**
- Consumes: the reviewed commits R1 `82028f07e3261a98ddeb0d1577e0eb354e6081cf`, R2 `5b01a4d5754e8ff4a2883cd2af3cadbfee1725f2`, R6 `515f797a681a132982078bb285d6f025f347ace7`, R8 `8290d01db22c49694a8d664bab8556f4bcebaad0`, no-then-chat `10abc17e705dd4bc5f71e6e306f693fd80843f75`; the handover commit H, the tip of `work/agent-inbox-handover`; the rollback's side commit `73749f8482e966558ebe3092f4cc457803dfda12`; the record `/Users/johnw/Products/agent-inbox-r1-r8-rebase-20261114/README.md`, whose form and whose checks this task repeats.
- Produces: six signed commits on `LIVE`, in this order: R1, R2, R6, R8, the handover, no-then-chat; the record.

The reviewed commits' patch ids (`git -C $W diff <id>~1 <id> | git patch-id --stable`, first field), against which Step 5 compares:

| Commit | Patch id |
|---|---|
| R1 82028f0 | `a01ba9b1ea6396fed8a404726bd45668a1586bca` |
| R2 5b01a4d | `23dc4a3a0da34416eec0c6a7b5b42b7faeb9aa9b` |
| R6 515f797 | `d92892fa41b94283da1fc871feb50f4d28a005aa` |
| R8 8290d01 | `19f9cd95a61878713ce253b41e69d568fff428fc` |
| no-then-chat 10abc17 | `8cf093b1707ebc6a51baef5efb7cdadfb6a225bb` |
| the handover H | `git -C $W diff 10abc17 $H \| git patch-id --stable`, taken in Step 1 |

- [ ] **Step 1: Record the base**

```bash
W=/Users/johnw/Products/agent-inbox-director-changes
git -C $W status --short                                  # expected: empty
H=$(git -C $W rev-parse work/agent-inbox-handover)
git -C $W log -1 --format='%G? %P' $H                     # expected: G 10abc17e705dd4bc5f71e6e306f693fd80843f75
git -C $W diff 10abc17 $H | git patch-id --stable         # the handover's patch id, for Step 3
LIVE=$(git -C $W rev-parse main); echo $LIVE              # b464bd5e7e9d888980224baf42c90897b745ff9a at this writing
git -C $W merge-base --is-ancestor 041c845 $LIVE && echo "AR1 is under it"
git -C $W diff --stat b464bd5 $LIVE -- director docs      # empty unless main moved again
git -C $W show $LIVE:director/discord_qna.py | grep -c '^PERSISTENT_CHOICE = '    # expected: 0, J7 has not landed
```
If `main` moved past b464bd5, every file the `--stat` names is read against the line before any pick, and the record says what it found. If J7's parse is on `LIVE`, stop: R8's own parse must not be stacked on it (the plan of 2026-11-12, Task 13 Step 2), and that is a ruling. Then the suite of `LIVE` itself, from a `git archive $LIVE` copy of the whole tree in scratch (the whole tree, since three of the suite's files load `../bridge.py` and one reads `../.gitignore`: Task 3 Step 1), with Task 3's runner and its listing of the tmux directory before and after: its count is `L0` (1186 at 041c845; `main` has since added five test files), and its log has no line.

- [ ] **Step 2: R1, R2, R6 and R8 onto `LIVE`**

```bash
git -C $W switch -c work/agent-inbox-r1-r8-on-main-4 $LIVE
git -C $W -c rerere.enabled=false -c core.attributesFile=/dev/null cherry-pick -n 82028f0
```
and the same for 5b01a4d, 515f797 and 8290d01, one at a time: after each pick, every conflict is resolved by reading both sides, every file that git merged by itself among the five that both sides changed is read against both sides, the whole suite runs (Step 6), and the commit is made with `git -C $W commit -S -F <message file>`: the reviewed commit's message, a line `Recomposed onto <LIVE>:` that says what the recomposition changed in it, or that it changed nothing, and the two closing lines. What is known of the conflicts:
- **`director/discord_qna.py`** (the Pi box card, 36ab65a to acd3e49: `answer()` in five hunks, `wait_for_advance`, `register`, `class Live`, `pi_box_open`, `parse_claude_permission`). The rule is the earlier recompositions': `answer()` keeps `LIVE`'s Discord and policy paths word for word and calls `_submit` for its keys; `_submit` is `LIVE`'s key path verbatim, with whatever the card added to it; `answer_app`, `app_main`, `TASK_LOG` and `publish()`'s conditional reset are R1's. The app path still refuses a row under pi-ask-user's box (`box_open`): nothing of the card is served to the app in this phase. ec4ed62 moved the pane-mode refusal from `Live.validate` to where a key is sent, so every place the app path sends a key (`_walk`, `_submit_text`, `_submit_no_then_chat`, `_clear_draft`, `Live.type`) is read for that refusal, and the record lists what was found. `wait_for_advance`, `class Live` and `parse_claude_permission` are changed by R6 and R8 too: both sides are kept, `LIVE`'s lines verbatim.
- **`director/direct_threads.py`** (396a1fc's `refresh_terminal`). Its three call sites stand exactly where `LIVE` has them, R2's lines around them as in 5b01a4d; in the `waiting` branch, R2's `elapsed` line (`row['sent_at'] or …`) and `LIVE`'s two lines inside the `try` both stand. Read, whether or not git marks a conflict: that an app turn's hold reaches `refresh_terminal` only through `show_current`, inside the `try` of `show_pending`, so that a refresh that fails is logged and the hold stands; and that a `waiting` app turn whose refresh fails is held by `tick` as any failed poll is.
- **R2's two tests that count `Live.validate`'s calls** (the forecast above) fail once `refresh_terminal` validates first: `test_an_app_turns_hold_stands_when_showing_its_message_fails_at_once` and `test_with_a_surface_a_hold_with_nothing_typed_closes_it_until_the_message_is_shown`. Their `side_effect` lists are adapted to the calls `LIVE` makes, their assertions unchanged, and the record names both as R2's difference from the reviewed diff. `LIVE`'s own `test_thread_terminal_rebind.py` passes unedited.
- **`director/DISCORD-QNA.md`, `director/POLICY.md`, `director/monitor_sessions.py`**: both sides' passages kept; each read after the pick.

- [ ] **Step 3: The handover, directly after R8**

```bash
git -C $W -c rerere.enabled=false -c core.attributesFile=/dev/null cherry-pick -n $H
git -C $W diff --cached | git patch-id --stable      # expected: Step 1's patch id of H
```
Expected: no conflict (`main` touched none of its hunks, and neither of its other two files) and the same patch id. The whole suite, then `git -C $W commit -S -F <H's message, with the line "Recomposed onto <LIVE>: unchanged.">`. A conflict, or another patch id, is new work that no reviewer has read: resolve it by reading, and the record says exactly which lines differ.

- [ ] **Step 4: The no-then-chat commit on top**

`cherry-pick -n 10abc17`, the suite, `commit -S` with its message. Its diff is two lines, the `APP_OPS` entry and `LandingGateTests`' expectation, in files the handover does not touch.

- [ ] **Step 5: Verify the line against the reviewed commits**

```bash
git -C $W log --format='%G? %h %s' $LIVE..work/agent-inbox-r1-r8-on-main-4     # expected: six lines, G on each, in the order above
for c in $(git -C $W rev-list --reverse $LIVE..work/agent-inbox-r1-r8-on-main-4); do
  echo "$c $(git -C $W diff $c~1 $c | git patch-id --stable | cut -d' ' -f1)"; done
git -C $W range-diff 041c845..10abc17 $LIVE..work/agent-inbox-r1-r8-on-main-4
git -C $W rev-parse main                                                       # expected: still $LIVE
```
A commit whose patch id equals its reviewed one is the reviewed diff. For one that differs, the `range-diff` shows the hunks, and each is in the record with its reason: R1's in `discord_qna.py`, and R2's two tests, are expected; the handover's and the no-then-chat commit's must be equal. `git diff <R8'> <tip> -- director/discord_qna.py director/test_app_permission.py` is the `APP_OPS` pair alone.

- [ ] **Step 6: The whole suite at each of the six**

As Task 3 Step 4 runs it, in the worktree after each pick and before its commit, through the runner, the status and the tmux directory's listing before and after compared. Expected: `L0 + 38` at R1, `L0 + 127` at R2, `L0 + 162` at R6, `L0 + 273` at R8, `L0 + 299` at the handover and at the tip, each OK, each log of the runner without a line, each pair of listings equal; any other count is explained in the record by the tests the recomposition added or changed. The twenty runs of `test_app_turns` are made once, at the handover commit, not at each of the six.

- [ ] **Step 7: The rollback, checked on the new ids**

In a scratch clone (`git clone --no-hardlinks`, outside the worktree, unsigned, `core.attributesFile=/dev/null`), as the record of 2026-11-14 did, on the six new commits (written R1', R2', R6', R8', H' for the handover, and the tip), in this order, each pair of trees compared with `git diff --quiet`:

- (a) from the tip, H' reverted alone: the tree of R8' with the no-then-chat commit picked on it. This is what the document's `Rolling back the handover` leaves where capture 3 has landed.
- (b) from the tip, the no-then-chat commit reverted: the tree of H'.
- (c) from (b), H' reverted: the tree of R8'. This is what `Rolling back the handover` leaves where capture 3 has not landed.
- (d) from (c), R8' and R6' reverted together: the tree of R2'.
- (e) from (d), R2' reverted: the tree of R1'.
- (f) from (e), `73749f8` picked and R1' reverted: `LIVE` and the two named-insert hunks.

(a) alone is made from the tip; (c) to (f) each hold only after the reverts before them. The handover is never left on a line without R8: R8' and R6' are not reverted while H' stands, a state at which no suite count and no tree of this plan is taken.

The stores, in the same clone:
- `rollback_sql.py` (Task 3 Step 2), run from the tip's `director/` on a new scratch store with the tip's `docs/DIRECT-THREADS.md`: the line Task 3 Step 4 expects. Of an unbound `received` turn that has a row, one that is bound and one without a row, only the first is held.
- A store that the new tip wrote, with a `turn_shown` row for a done turn and for a held one, is settled by the document's SQL of `Rolling back R2` and read by the code of (f), as the record of 2026-11-14 checked it.

- [ ] **Step 8: Write the record**

`/Users/johnw/Products/agent-inbox-r1-r8-rebase-<YYYYMMDD>-handover/README.md`, in the form of the record of 2026-11-14, which it replaces for the ids:
- `LIVE`, the six commits with their full ids and subjects, G on each; the landing points: R8 (the line with the 20 s stand-in), the handover commit (R8 and the handover), the tip after capture 3; R6 is never a landing point, and R1 and R2 are not either;
- how it was composed: each conflict and its resolution by Step 2's rules; the table of patch ids, reviewed against new, with every differing hunk;
- the six suite counts and `L0`, the tree unchanged after each;
- for the director's review, the handover as one bounded diff of three files: `bind_shown` and its five steps, the fork in `bind_reply`, `held_notice`'s choice, the three texts, `turn_shown`, `APP_HANDOVER`, what a Discord turn does (unchanged), the accepted holds, the mutants, the rollback's SQL with its check; and what the recomposition itself changed, which no reviewer has read;
- what the gateway reads at the new tip, by line: `APP_HANDOVER`, `APP_SHOWN`, `submit`, `submit_main`, the three texts, and the store's new table;
- landing, not run: the director's review; John's word; the fast-forward check (`git merge-base --is-ancestor main <landing point>`); the bridge and the heartbeat reloaded together; `turn_shown` present in the live store; only then the gateway's copy approved;
- rolling back, never commit by commit and never by moving `main` back, the gateway stopped first for any of it: the handover alone, as `docs/DIRECT-THREADS.md` says it (the bridge and the heartbeat stopped, the store backed up, the turns in flight that have a row and no binding held by its SQL, the one revert, the reload); to R2, a valid stopping point: the same stops, the same backup and the same holding SQL first, then revert the no-then-chat commit if it landed, then the handover, then R8 and R6 together, every revert in before any reload, and never R8 alone; the handover is not left on a line without R8, a state this record did not test; further, to the live main without the line, as the record of 2026-11-14 says, with the new ids; and Step 7's results, (a) to (f) and the two stores;
- what is superseded: `work/agent-inbox-r1-r8-on-main-3-final-2` (its base is no longer the live main) and the record of 2026-11-14 for the ids; and what is scratch: `work/agent-inbox-handover-parts`, the record of the handover's three parts, never merged and never a landing point, and `work/agent-inbox-handover`, the handover on 10abc17, which the gateway's hera-marked tests named and which the line's fifth commit replaces.

No further commit: the record lives outside both repositories.

---

## What this plan needs from the other two plans, and gives them

- **Nothing to start.** Tasks 1 to 3 depend on the contract text alone and run beside the gateway's and the app's builds.
- **One worktree, one checkout.** While Tasks 1 to 3 run, no other stream switches a branch or writes a file in `/Users/johnw/Products/agent-inbox-director-changes`. The gateway's tests read the director by commit id, through the copy the launcher makes, never by the worktree's checkout.
- **The gateway's plan uses this plan's results:**
  - Its `capabilities` reads `direct_threads.APP_HANDOVER is True` (C8.9): false at 10abc17, true at the handover commit. Its end-to-end cases that are about the 20 s rule decide by that marker: `INBOX_SHOWN_AFTER` is still in the file at the handover commit, so the present test of the file's text (`gateway/tests/test_e2e_dialog.py:353`, `:413`, `:484`) no longer tells the two lines apart.
  - It sends the fourth key as C8.4 says, and checks a capture against the same pattern as `APP_SHOWN` before it keeps it; a `null` or a name that does not match is `bad_request` here, with nothing saved.
  - Its tests of the line (`gateway/tests/test_director_line.py`) read `SUPERSEDED`, `NOT_THIS_DISCUSSION` and `INBOX_AFTER_HOLD_SHOWN` from the handover commit by name (by `ast`), their words being this commit's: each stays a module-level constant made of string literals alone, with no f-string, no name and no `+` of a name, so a rewording at review needs no change on the gateway's side; a held turn's result is `NEVER_SENT + <reason> + ". Nothing was typed into the session. " + <form>`, as at 10abc17. A turn held by the SQL of `Rolling back the handover` has the first two parts and no form after them; the gateway reads a held turn by its `hold` alone (C8.3), and that turn's is `not-sent`.
  - Its hera-marked tests name Task 3's commit as `AGENT_INBOX_DIALOG_COMMIT`; the id changes if a fix wave folds again. The copy needs no file it does not already hold.
  - Its stand-in for Discord is specified against 10abc17, and this commit changes nothing the stand-in answers: `post`, `publish`, `save` and `show_current` are untouched. On the recomposed line `show_current` begins with `refresh_terminal` (396a1fc), which the gateway's side reads before its cases run there.
- **The app's plan:** nothing from this plan, and nothing in it waits on the app.
- **Task 4** waits on the reviews of Tasks 1 to 3 and on the gateway's end-to-end cases at both commits; the landing after it is the director's and John's.
