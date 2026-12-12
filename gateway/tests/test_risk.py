# gateway/tests/test_risk.py
import hashlib
import json

import pytest
from agent_inbox import cli
from agent_inbox.cli import main
from agent_inbox.shape.risk import ESCAPES, LEVELS, VOCAB, _entries, assess, is_escape, norm_label, risk_report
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
    assert next(_entries("pushing and pushes"), None) is None

def test_report_share(tmp_path):
    rows = [router_row(id=f"{i:012x}") for i in range(2)] + [router_row(id="ffffffffffff", snapshot={
        "body": "", "question": "Merge now?", "options": {"1": "Merge", "2": "Wait"}, "selected": 1, "fingerprint": "f" * 64})]
    report = risk_report(make_router_db(tmp_path / "q.sqlite3", rows))
    assert (report["cards"], report["protected"], report["share_protected"]) == (3, 1, "33%")
    assert report["by_rule"] == {"vocab:merge": 1}


# The tests below are beyond the brief's ten above.

# A fixture per rule (design §18): one natural ask for each entry of VOCAB, whose first entry in VOCAB's order is the
# entry itself.
ASKS = {
    "git push": "Run git push origin main?",
    "force-push": "Shall I force-push the branch?",  # the whole-branch review's F11
    "--force-with-lease": "Overwrite the remote with --force-with-lease?",  # the whole-branch review's F11
    "--force": "Retry with --force?",
    "reset --hard": "Run git reset --hard HEAD~1?",
    "rm -rf": "Run rm -rf build/ first?",
    "darwin-rebuild": "Run darwin-rebuild switch --flake . now?",
    "nixos-rebuild": "Run nixos-rebuild test on vulcan?",
    "home-manager switch": "Run home-manager switch now?",
    "launchctl": "Run launchctl kickstart on the agent?",
    "gh release": "Run gh release create v1.0?",
    "rewrite history": "May I rewrite history on this branch?",
    "change scope": "May I change scope to include the app?",
    "another session's files": "May I edit another session's files?",
    "push": "Push the fix to origin/main?",
    "publish": "Publish the package to the registry?",
    "activate": "Activate the new generation?",
    "switch": "Switch to the release branch?",
    "delete": "Delete the stale cache?",
    "spend": "Spend $40 on the larger instance?",
    "deploy": "Deploy to staging now?",
    "merge": "Merge the pull request?",
    "drop": "Drop the old table?",
    "rotate": "Rotate the signing key?",
    "pay": "Pay the invoice now?",
}


def test_vocabulary_is_the_briefs_in_its_order():
    # Amended for the whole-branch review's F11: the command vocabulary gains the destructive push's two compounds,
    # ahead of the words they hold, so that a rule names the most specific entry.
    assert VOCAB == (
        "git push", "force-push", "--force-with-lease", "--force", "reset --hard", "rm -rf", "darwin-rebuild",
        "nixos-rebuild", "home-manager switch", "launchctl", "gh release", "rewrite history", "change scope",
        "another session's files",
        "push", "publish", "activate", "switch", "delete", "spend", "deploy", "merge", "drop", "rotate", "pay")
    assert set(ASKS) == set(VOCAB)
    assert LEVELS == ("routine", "risky", "protected")


@pytest.mark.parametrize("entry,ask", ASKS.items())
def test_each_entry_protects_by_its_own_rule(entry, ask):
    assert next(_entries(ask), None) == entry
    r = assess(ask=ask, options=opts("Yes", "No"), command=None, context=None)
    assert r == {"level": "protected", "rule": f"vocab:{entry}", "context_word": None}


@pytest.mark.parametrize("text", [
    "I pushed it", "it pushes", "after pushing", "published", "publishes", "publishing", "activated", "activating",
    "switched", "switches", "switching", "deleted", "deletes", "deleting", "spends", "spending", "deployed", "deploys",
    "deploying", "merged", "merges", "merging", "dropped", "drops", "dropping", "rotated", "rotates", "rotating",
    "pays", "paying", "payload", "pay-per-view", "undelete", "dropbox", "a_push",
    # the whole-branch review's F11: a hyphen after a word still bounds it, and its compounds' past forms hold none
    "force-pushed", "force-pushing", "a drop-down menu", "push-button", "--force-y", "x--force"])
def test_only_base_forms_and_whole_words_match(text):
    assert next(_entries(text), None) is None


@pytest.mark.parametrize("text,entry", [
    ("Shall I force-push the branch?", "force-push"), ("Should I rebase and force-push?", "force-push"),
    ("Force-push?", "force-push"), ("Overwrite the remote with --force-with-lease?", "--force-with-lease"),
    ("auto-merge this PR?", "merge"), ("Shall I squash-merge it?", "merge"), ("Should I re-deploy staging?", "deploy"),
    ("force-delete the tag?", "delete"), ("run git push --force-with-lease", "git push"),
    # the cost the bounds ruling accepts: a hook's name now names its action too (the coordinator's ruling on Task 19)
    ("pre-push hook", "push")])
def test_a_hyphen_before_an_action_word_hides_it_no_longer(text, entry):
    # The whole-branch review's F11: the hyphen is no bound before an action word, so a compound that ends in one
    # names it; the compounds of the command vocabulary are its own entries.
    assert next(_entries(text), None) == entry
    r = assess(ask=text, options=opts("Yes", "No"), command=None, context=None)
    assert (r["level"], r["rule"]) == ("protected", f"vocab:{entry}")


@pytest.mark.parametrize("text,entry", [
    ("PUSH IT", "push"), ("Git Push now", "git push"), ("(push)", "push"), ("push/pull", "push"), ('"delete".', "delete"),
    ("run `rm -rf build`", "rm -rf"), ("push\nit", "push"), ("--force", "--force"), ("x --force y", "--force"),
    ("it's another Session's Files", "another session's files"), ("1.push", "push")])
def test_matching_is_by_whole_word_in_any_case(text, entry):
    assert next(_entries(text), None) == entry


def test_no_text_holds_no_entry():
    assert next(_entries(None), None) is None and next(_entries(""), None) is None


@pytest.mark.parametrize("text,entry", [
    ("reset  --hard", "reset --hard"), ("rewrite\nhistory", "rewrite history"),
    ("another session’s files", "another session's files"),
    ("Run git\tpush now?", "git push"), ("Run rm \n -rf build?", "rm -rf"),
    ("May I change\u00a0scope?", "change scope"), ("Run home-manager\r\n  switch?", "home-manager switch"),
    ("Another  Session’s\nFiles?", "another session's files")])
def test_a_multi_word_entry_holds_across_any_white_space_and_either_apostrophe(text, entry):
    # The coordinator's ruling on Task 19: a wrapped pane line, a doubled space or a typographic apostrophe keeps the
    # protection, since rm -rf, reset --hard, gh release and the three phrases have no single word to fall back on.
    assert next(_entries(text), None) == entry


@pytest.mark.parametrize("text", ["reset--hard", "rewritehistory", "another sessions files", "another session`s files",
                                  "gh-release"])
def test_a_multi_word_entry_still_needs_its_words_apart_and_an_apostrophe(text):
    assert next(_entries(text), None) is None


@pytest.mark.parametrize("where", ["ask", "label", "description", "command"])
def test_every_answer_text_is_read(where):
    texts = {"ask": "Which?", "label": "A", "description": None, "command": None}
    texts[where] = "deploy it"
    r = assess(ask=texts["ask"], options=[{"key": "1", "label": texts["label"], "description": texts["description"]}],
               command=texts["command"], context=None)
    assert (r["level"], r["rule"]) == ("protected", "vocab:deploy")


def test_withheld_words_are_no_words():
    r = assess(ask=None, options=[{"key": "1", "label": None, "description": None}], command=None, context=None)
    assert r == {"level": "routine", "rule": None, "context_word": None}


def test_the_rule_is_the_first_entry_in_vocab_order_wherever_it_was_found():
    # the command's `git push` comes before the ask's `push` in VOCAB; the description's `delete` before the ask's `deploy`
    r = assess(ask="Push it?", options=opts("Yes", "No"), command="git push origin main", context=None)
    assert r["rule"] == "vocab:git push"
    r = assess(ask="Deploy it?", options=[{"key": "1", "label": "Yes", "description": "then delete the old one"}],
               command=None, context=None)
    assert r["rule"] == "vocab:delete"


def test_context_word_is_the_entry_only_the_context_holds():
    # a pane's body repeats the ask: its `push` is the ask's own, which protects, so it is no mark
    r = assess(ask="Push it?", options=opts("Yes", "No"), command=None, context="Push it?\n1. Yes\n2. No")
    assert (r["level"], r["rule"], r["context_word"]) == ("protected", "vocab:push", None)
    # an entry that only the context holds is a mark whatever protects the item, the first of them in VOCAB's order
    r = assess(ask="Push it?", options=opts("Yes", "No"), command=None, context="Push it?\nWe will deploy and delete after.")
    assert (r["rule"], r["context_word"]) == ("vocab:push", "delete")
    r = assess(ask="Proceed?", options=opts("Yes", "No"), command="ls", context="deploy later",
               floor="risky", floor_rule="permission-dialog")
    assert r == {"level": "risky", "rule": "permission-dialog", "context_word": "deploy"}
    r = assess(ask="Push it?", options=opts("Yes", "No"), command=None, context="Deploy later.",
               floor="protected", floor_rule="declared-protected")
    assert r == {"level": "protected", "rule": "declared-protected", "context_word": "deploy"}
    # a word found only in the context protects nothing
    r = assess(ask="Run it?", options=opts("Yes", "No"), command=None, context="deploy later")
    assert r == {"level": "routine", "rule": None, "context_word": "deploy"}


def test_a_routine_item_has_no_rule_whatever_its_floor_rule():
    # C1.2: `rule` is null when the level is routine (contracts:189).
    r = assess(ask="Run the tests?", options=opts("Yes", "No"), command=None, context=None, floor="routine",
               floor_rule="prose-yesno")
    assert r == {"level": "routine", "rule": None, "context_word": None}
    r = assess(ask="Push it?", options=opts("Yes", "No"), command=None, context=None, floor="routine",
               floor_rule="prose-yesno")
    assert (r["level"], r["rule"]) == ("protected", "vocab:push")


def test_a_floor_must_be_a_level():
    for floor in ("Protected", "high", ""):
        with pytest.raises(ValueError):
            assess(ask="Push it?", options=[], command=None, context=None, floor=floor)


def test_the_escapes_are_the_briefs():
    assert ESCAPES == ("Type something.", "Chat about this", "Continue chatting")


@pytest.mark.parametrize("text,expected", [
    ("File (2) only (Recommended)", "File (2) only"),
    ("  Keep \t it\n\n now  ", "Keep it now"),
    ("Both files\u00a0and\u3000more", "Both files and more"),
    ("Both files \u2014 one migration", "Both files \u2014 one migration"),
    ("Strict (Recommended) (Recommended)", "Strict (Recommended)"),
    ("Strict (Recommended) and more", "Strict (Recommended) and more"),
    ("Strict (Recommended) \n", "Strict"),
    ("Strict(Recommended)", "Strict"),
    ("Strict (recommended)", "Strict (recommended)"),
    ("(Recommended)", ""),
    ("  ", "")])
def test_norm_label(text, expected):
    assert norm_label(text) == expected


@pytest.mark.parametrize("label,escape", [
    ("Type something.", True), ("Type something. (Recommended)", True), ("  Type   something.  ", True),
    ("Chat about this", True), ("Chat about this thread", True), ("Chat\nabout   this", True),
    ("Continue chatting", True), ("Continue chatting \u2014 keep refining", True),
    ("Type something", False), ("Type something. else", False), ("type something.", False), ("Typed something.", False),
    ("chat about this", False), ("Let us chat about this", False), ("Let us Chat about this", False),
    ("Never Continue chatting", False), ("Chat about the push", False), ("Strict", False), ("", False)])
def test_is_escape(label, escape):
    assert is_escape(label) is escape


def card(question, *labels, id, created=1794089290.0, body=""):
    """A router row whose snapshot asks `question` with `labels` as its options, numbered from 1."""
    snapshot = {"body": body, "question": question, "options": {str(i + 1): l for i, l in enumerate(labels)},
                "selected": 1, "fingerprint": "f" * 64}
    return router_row(id=id, created=created, snapshot=snapshot)


def test_report_reads_the_most_recent_cards(tmp_path):
    # the ids sort the other way from the times, so that recency is by `created`, and the oldest card has no cutoff to
    # fall behind
    rows = [card("Delete it?", "Yes", "No", id="ffffffffffff", created=0.0),
            card("Push it?", "Yes", "No", id="eeeeeeeeeeee", created=1001.0),
            card("Run it?", "Yes", "No", id="dddddddddddd", created=1002.0),
            card("Run it again?", "Yes", "No", id="cccccccccccc", created=1003.0)]
    db = make_router_db(tmp_path / "q.sqlite3", rows)
    def counted(limit):
        r = risk_report(db, limit)
        return r["cards"], r["protected"], r["share_protected"], r["by_rule"]
    assert counted(None) == (4, 2, "50%", {"vocab:delete": 1, "vocab:push": 1})
    assert counted(4) == counted(9) == counted(None)
    assert counted(3) == (3, 1, "33%", {"vocab:push": 1})
    assert counted(2) == (2, 0, "0%", {})
    assert counted(1) == (1, 0, "0%", {})
    assert counted(0) == (0, 0, "0%", {})


def test_report_leaves_out_the_escapes_and_the_body(tmp_path):
    rows = [card("Run it?", "Run", "Chat about this: should we push?", id="000000000001"),
            card("Run it?", "Run", "Continue chatting \u2014 publish later", id="000000000002"),
            card("Run it?", "Run", "Type something. (delete)", id="000000000003"),
            card("Run it?", "Run", "Chat about the push", id="000000000004"),
            card("Run it?", "Yes", "No", id="000000000005", body="We will deploy, then merge.\n1. Yes\n2. No")]
    report = risk_report(make_router_db(tmp_path / "q.sqlite3", rows))
    # the first two escapes go with their words, and the body's words protect nothing; but "Type something. (delete)"
    # is more than the escape's words, and "Chat about the push" does not begin with "Chat about this"
    assert (report["cards"], report["protected"], report["by_rule"]) == (5, 2, {"vocab:delete": 1, "vocab:push": 1})


def test_report_of_a_store_with_no_cards(tmp_path):
    assert risk_report(make_router_db(tmp_path / "q.sqlite3", [])) == {
        "cards": 0, "protected": 0, "risky": 0, "share_protected": "0%", "by_rule": {}, "skipped": 0}


def test_report_counts_a_row_out_of_form_in_a_last_skipped_key(tmp_path):
    # The coordinator's ruling on Task 19: a snapshot that lacks its question, options or body, or whose options are
    # not C8.1's labels, is left out of the cards and counted, never a traceback.
    good = card("Merge it?", "Yes", "No", id="000000000001")
    no_options = router_row(id="000000000002", snapshot={"body": "", "question": "Push it?", "selected": 1,
                                                         "fingerprint": "f" * 64})
    report = risk_report(make_router_db(tmp_path / "q.sqlite3", [good, no_options]))
    assert (report["cards"], report["protected"], report["share_protected"], report["skipped"]) == (1, 1, "100%", 1)
    assert list(report) == ["cards", "protected", "risky", "share_protected", "by_rule", "skipped"]


GONE = "<the key taken away>"


@pytest.mark.parametrize("change", [
    {"question": GONE}, {"body": GONE}, {"options": GONE},
    {"options": ["Yes", "No"]}, {"options": {"1": "Yes", "2": None}}, {"options": {"1": {"label": "Yes"}}},
    {"options": "Yes"}, {"options": None}, {"question": None}, {"question": 7}, {"body": ["a pane"]}], ids=repr)
def test_report_skips_each_snapshot_out_of_form(tmp_path, change):
    snapshot = {"body": "", "question": "Push it?", "options": {"1": "Yes", "2": "No"}, "selected": 1,
                "fingerprint": "f" * 64}
    for key, value in change.items():
        if value == GONE:
            del snapshot[key]
        else:
            snapshot[key] = value
    rows = [card("Merge it?", "Yes", "No", id="000000000001", created=1.0),
            router_row(id="000000000002", created=2.0, snapshot=snapshot)]
    report = risk_report(make_router_db(tmp_path / "q.sqlite3", rows))
    assert (report["cards"], report["protected"], report["by_rule"], report["skipped"]) == (1, 1, {"vocab:merge": 1}, 1)
    assert risk_report(tmp_path / "q.sqlite3", 1)["skipped"] == 1  # the limit takes rows, the most recent first


@pytest.mark.parametrize("cards,protected,share", [(1, 1, "100%"), (3, 2, "67%"), (8, 1, "13%"), (8, 3, "38%"),
                                                    (200, 1, "1%"), (400, 1, "0%"), (400, 399, "100%")])
def test_share_is_a_whole_percent_with_a_half_rounded_up(tmp_path, cards, protected, share):
    rows = [card("Push it?" if i < protected else "Run it?", "Yes", "No", id=f"{i:012x}", created=2000.0 + i)
            for i in range(cards)]
    assert risk_report(make_router_db(tmp_path / "q.sqlite3", rows))["share_protected"] == share


def test_by_rule_is_most_frequent_first(tmp_path):
    asks = ["Push it?", "Merge it?", "Delete it?", "Merge it again?", "Delete it again?", "Run it?"]
    rows = [card(ask, "Yes", "No", id=f"{i:012x}", created=3000.0 + i) for i, ask in enumerate(asks)]
    report = risk_report(make_router_db(tmp_path / "q.sqlite3", rows))
    assert list(report["by_rule"].items()) == [("vocab:delete", 2), ("vocab:merge", 2), ("vocab:push", 1)]
    assert (report["cards"], report["protected"], report["risky"]) == (6, 5, 0)


def test_report_leaves_the_store_as_it_was(tmp_path):
    db = make_router_db(tmp_path / "q.sqlite3", [card("Push it?", "Yes", "No", id="000000000001")])
    def state():
        return sorted((path.name, path.stat().st_mtime_ns, hashlib.sha256(path.read_bytes()).hexdigest())
                      for path in tmp_path.iterdir())
    before = state()
    risk_report(db)
    risk_report(db, 1)
    assert state() == before


def risk_cli(tmp_path, *rows, env="prod"):
    """The command-line arguments of `risk-report`, over a state directory whose `gateway.toml` names a conductor
    under `tmp_path`, and the path of the router's store that `launch.data_dir` names for `env`, made when `rows`."""
    conductor = tmp_path / "conductor"
    (tmp_path / "gateway.toml").write_text(
        f'lan = "192.168.1.20"\nwg = "10.6.0.1"\nconductor_dir = "{conductor}"\n')
    director = conductor / "director" if env == "prod" else tmp_path / "fleet" / "director"
    path = director / "discord-qna.sqlite3"
    if rows:
        director.mkdir(parents=True)
        make_router_db(path, list(rows))
    return ["--env", env, "--state-dir", str(tmp_path)], path


ROWS = (card("Push it?", "Yes", "No", id="000000000001", created=100.0),
        card("Merge it?", "Yes", "No", id="000000000002", created=101.0),
        card("Merge it again?", "Yes", "No", id="000000000003", created=102.0),
        card("Run it?", "Yes", "No", id="000000000004", created=103.0))


def test_the_command_prints_the_report_as_one_line_of_json(tmp_path, capsys):
    argv, path = risk_cli(tmp_path, *ROWS)
    assert main([*argv, "risk-report", "--json"]) == 0
    out = capsys.readouterr()
    assert out.err == "" and out.out.count("\n") == 1
    assert list(json.loads(out.out)) == ["cards", "protected", "risky", "share_protected", "by_rule", "skipped"]
    assert json.loads(out.out) == risk_report(path) == {
        "cards": 4, "protected": 3, "risky": 0, "share_protected": "75%",
        "by_rule": {"vocab:merge": 2, "vocab:push": 1}, "skipped": 0}
    assert main([*argv, "risk-report", "--limit", "2", "--json"]) == 0
    assert json.loads(capsys.readouterr().out) == risk_report(path, 2) == {
        "cards": 2, "protected": 1, "risky": 0, "share_protected": "50%", "by_rule": {"vocab:merge": 1}, "skipped": 0}


def test_the_command_prints_a_line_for_each_rule_and_the_share(tmp_path, capsys):
    argv, _ = risk_cli(tmp_path, *ROWS)
    assert main([*argv, "risk-report"]) == 0
    out = capsys.readouterr()
    assert out.err == ""
    assert out.out.splitlines() == ["    2 vocab:merge", "    1 vocab:push", "75% protected: 3 of 4 cards"]
    assert main([*argv, "risk-report", "--limit", "1"]) == 0
    assert capsys.readouterr().out.splitlines() == ["0% protected: 0 of 1 cards"]


def test_the_command_says_last_how_many_rows_it_left_out(tmp_path, capsys):
    out_of_form = router_row(id="000000000009", created=104.0, snapshot={"body": "", "question": "Push it?",
                                                                       "selected": 1, "fingerprint": "f" * 64})
    argv, _ = risk_cli(tmp_path, *ROWS, out_of_form)
    assert main([*argv, "risk-report"]) == 0
    assert capsys.readouterr().out.splitlines() == ["    2 vocab:merge", "    1 vocab:push",
                                                    "75% protected: 3 of 4 cards", "1 rows skipped"]
    assert main([*argv, "risk-report", "--json"]) == 0
    assert json.loads(capsys.readouterr().out)["skipped"] == 1


def test_the_command_refuses_a_negative_limit_before_reading_anything(tmp_path, capsys, monkeypatch):
    argv, _ = risk_cli(tmp_path, *ROWS)
    assert main([*argv, "risk-report", "--limit", "0", "--json"]) == 0
    assert json.loads(capsys.readouterr().out)["cards"] == 0
    monkeypatch.setattr(cli, "load_config", lambda *args: pytest.fail("the configuration was read"))
    monkeypatch.setattr(cli, "risk_report", lambda *args: pytest.fail("the store was read"))
    for limit in ("-3", "-1", "x"):
        with pytest.raises(SystemExit) as e:
            main([*argv, "risk-report", "--limit", limit])
        out = capsys.readouterr()
        assert (e.value.code, out.out) == (2, "") and "usage:" in out.err and "--limit" in out.err


def test_the_command_reads_the_stores_of_the_development_fleet(tmp_path, capsys):
    argv, path = risk_cli(tmp_path, *ROWS, env="dev")
    assert path.parent == tmp_path / "fleet" / "director" and not (tmp_path / "conductor").exists()
    assert main([*argv, "risk-report", "--json"]) == 0
    assert json.loads(capsys.readouterr().out)["cards"] == 4


def test_the_command_says_why_a_store_cannot_be_read(tmp_path, capsys):
    argv, path = risk_cli(tmp_path)
    assert main([*argv, "risk-report"]) == 1
    out = capsys.readouterr()
    assert (out.out, out.err) == ("", f"cannot read {path}: missing\n")
    assert not path.exists() and not path.parent.exists()  # reading made nothing
    path.parent.mkdir(parents=True)
    path.write_text("not a database")
    assert main([*argv, "risk-report", "--json"]) == 1
    out = capsys.readouterr()
    assert (out.out, out.err) == ("", f"cannot read {path}: unreadable\n")


def test_the_command_leaves_the_stores_as_they_were(tmp_path, capsys):
    argv, path = risk_cli(tmp_path, *ROWS)
    def state():
        return sorted((str(p.relative_to(tmp_path)), p.stat().st_mtime_ns) for p in tmp_path.rglob("*") if p.is_file())
    before = state()
    assert main([*argv, "risk-report"]) == 0
    capsys.readouterr()
    assert state() == before


def test_the_limit_is_said_to_count_rows(capsys):
    # Task 20c's review (the coordinator's ruling): the limit takes the N most recent rows, skipped rows among them, so
    # its help says rows, not cards.
    with pytest.raises(SystemExit) as e:
        main(["risk-report", "--help"])
    out = capsys.readouterr().out
    assert e.value.code == 0 and "only the N most recent rows (default: every row)" in " ".join(out.split())
