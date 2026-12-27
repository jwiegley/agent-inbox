# gateway/tests/test_risk.py

import pytest
from agent_inbox.shape.risk import LEVELS, VOCAB, _entries, assess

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





