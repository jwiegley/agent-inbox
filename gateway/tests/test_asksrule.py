"""The fixed rule of what a chat's turn asks John (J93; the contracts' C1.8, rule 11): a turn is let through only
where it ends in an open question that words of his own must answer, and every doubt keeps it out."""
import pytest

from agent_inbox.asksrule import REPORT_CHARS, REPORT_ITEMS, closed_ask, is_report, last_sentence, needs_words


@pytest.mark.parametrize("turn", [
    "How should the gateway treat a session that asks twice?",
    "I read both designs, and each has a cost.\n\nWhere does the retention rule belong?",
    "The store keeps thirty days. **What should it keep of a chat that John put down?**",
    "One question: how should a held turn be shown?",
    "For the migration, which tables may I leave as they are?",
    "And who should own the index after the split?",
    "> Why was the old limit thirty days?",
    "The cache is cold.\n\n- What may the reader assume of a file that is still being written?",
    "The cache is cold. Where should the reader look first? \u2192",
    "What would you like to clarify about the policy?",
    "Which do you mean by the old store?",
    "The lanes are merged. Where should the reader go next?",
])
def test_a_turn_that_ends_in_an_open_question_needs_his_words(turn):
    assert needs_words(turn)


@pytest.mark.parametrize("turn", [
    "May I push the branch?",
    "Should the gateway keep the old key?",
    "Is it all right to drop the table?",
    "Do you approve the plan?",
    "Shall I go on?",
    "The suite passes. Run my gate now?",
    "If so, should the reader skip it?",
])
def test_a_question_that_a_yes_or_a_no_settles_is_none(turn):
    assert not needs_words(turn)


@pytest.mark.parametrize("turn", [
    "All of it is merged. What would you like me to do next?",
    "Done. How would you like to proceed?",
    "The two branches differ. Which do you want?",
    "That is the whole of it. What do you think?",
    "It is deployed. What else?",
    "Both work. Which would you prefer?",
    "The report is above. How can I help further?",
    "Three files changed. What should I do next?",
    "It builds. How does that sound?",
    "Which colour should the badge take, red or blue?",
    "Two layouts fit. Which would you like?",
    "What do you want me to do with the old branch?",
    "Let me know: what is the plan?",
    "It is merged. What's next?",
    "So what comes next?",
    "What are the next steps?",
    "Where do we go next?",
])
def test_an_offer_a_sign_off_and_a_choice_among_named_options_are_none(turn):
    assert not needs_words(turn)


@pytest.mark.parametrize("turn", [
    "How should the reader treat a cut line? I would skip it and read on.",
    "Where does the rule belong?\n\nOptions: the engine, or the store.",
    "What should it keep? Context: 12 lines.",
    "The index is rebuilt.",
    "nix-config 14:00Z active, nothing blocked",
    "",
    "   \n",
    "```\nwhat does this print?\n```",
    "The run printed `how should this work?` and stopped.\n\nIt is fixed now.",
])
def test_a_turn_that_does_not_end_by_asking_is_none(turn):
    assert not needs_words(turn)


def test_no_text_is_none():
    assert not needs_words(None) and last_sentence(None) is None and last_sentence("```\ncode\n```") is None


def test_a_question_after_which_only_code_stands_is_still_the_turns_last_sentence():
    assert needs_words("How should this function name its result?\n\n```python\ndef f(): ...\n```")
    assert last_sentence("- one\n- **Which host should take it?**") == "**Which host should take it?**"


@pytest.mark.parametrize("report", [
    "## Summary\n\nThe migration ran.\n\nWhat should the next one cover?",
    "| file | lines |\n|---|---|\n| a.py | 12 |\n\nWhat should the next one cover?",
    "\n".join(f"- step {n} is done" for n in range(REPORT_ITEMS + 1)) + "\n\nWhat should the next one cover?",
    "The migration ran. " * (REPORT_CHARS // 19 + 1) + "What should the next one cover?",
])
def test_a_turn_laid_out_as_a_report_is_none_whatever_it_ends_with(report):
    assert is_report(report) and not needs_words(report)


def test_a_short_turn_of_a_few_paragraphs_and_a_short_list_is_no_report():
    turn = ("I compared the two layouts.\n\n" + "\n".join(f"- point {n}" for n in range(REPORT_ITEMS))
            + "\n\n```\n# not a heading: code\n| nor | a | row |\n```\n\nWhich constraints matter most to you here?")
    assert not is_report(turn) and needs_words(turn)
    assert not is_report("x" * REPORT_CHARS) and is_report("x" * (REPORT_CHARS + 1))


# A page of the scanner's: the questions that are his to answer and need no words of his own.

BOX = "Which store?\n\nContext (2 lines) - ctrl+e expand\n\nOptions: 1. SQLite 2. Postgres"


@pytest.mark.parametrize("page", [
    "The store is in.\n\nShall I migrate it now?",
    "Do you approve the plan?",
    "The first step is done. Shall I proceed?",
    "The suite passes. Run my gate now?",
    "Both layouts work. Which would you prefer, the wide one or the narrow one?",
    "The two branches differ. Which do you want?",
    BOX,
    "Which store?\n\nOptions: 1. SQLite 2. Postgres",
    "Where should the log be kept?\n\nContext (12 lines) \u2014 ctrl+x expand",
    "Pick a host.\n\nWhich one?\n\nOptions: 1. hera\n  2. clio\n  3. Other (type your own)",
    "Is the old prompt dismissed? Context (4 lines) \u2014 ctrl+e expand\n(pi-ask-user's box: answer in the session.)",
    "Which target? Context (6 lines) \u2014 ctrl+e expand\nOptions: 1. Hera only; 2. Hera and Clio\n"
    "(pi-ask-user's box: answer in the session.)",
    "I have asked for the lane. Nothing is switched.\n(Pi's input form: answer in the session.)",
    "Do you want the figure noted on the list now? \u2192",
])
def test_a_yes_or_no_a_go_ahead_a_choice_and_a_questions_box_are_closed_asks_and_need_no_words(page):
    assert closed_ask(page) and not needs_words(page)


@pytest.mark.parametrize("page", [
    "nix-config 14:21Z active, nothing blocked, the tick found no change",
    "ares fleet 14:00Z active blocked",
    "The index is rebuilt.",
    "All of it is merged. What would you like me to do next?",
    "Want me to run the migration?",
    "Do you want me to push it?",
    "The report is above. Anything else?",
    "It builds. How does that sound?",
    "Let me know if you want the old one kept?",
    "Is it safe? Yes: the lock is held throughout.",
    "## Summary\n\nThe migration ran.\n\nShall I go on?",
    "The run is over.\n\nOptions: 1. SQLite 2. Postgres",
    "The note said (pi-ask-user's box: answer in the session.) and the run went on.",
    "", None,
])
def test_a_status_line_a_report_and_a_sign_off_are_no_closed_ask(page):
    assert not closed_ask(page) and not needs_words(page)


@pytest.mark.parametrize("page", ["Where does the retention rule belong?",
                                  "And who should own the index after the split?"])
def test_an_open_question_is_no_closed_ask_and_is_read_for_the_words_it_needs(page):
    assert needs_words(page) and not closed_ask(page)
