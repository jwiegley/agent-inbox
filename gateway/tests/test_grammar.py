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


# Beyond the brief: C8.6's patterns verbatim and the nine controls, how a line's first word is read, every line of a
# text as it would be typed, the answer grammar before the controls, each control's effect line, and the refusal's line.

import re
from pathlib import Path
from agent_inbox.grammar import ANSWER_PATTERNS, CONTROLS, control_of, in_answer_grammar
from agent_inbox.vocab import CONTROL_EFFECTS, error_body

TZ = "America/Los_Angeles"
CONTRACTS = Path(__file__).parents[2] / "docs" / "superpowers" / "specs" / "2026-11-07-agent-inbox-contracts.md"

def passes(text, confirm=None, topic="nix-config"):
    check_steward_text(text, confirm, steward="nix-steward", topic=topic, tz=TZ)
    return True

def test_the_answer_patterns_are_c8_6s_three_verbatim_and_ignore_case():
    section = CONTRACTS.read_text().split("### 8.6")[1].split("### 8.7")[0]
    assert [pattern.pattern for pattern in ANSWER_PATTERNS] == re.findall(r"`(\^.*?\$)`", section)
    assert len(ANSWER_PATTERNS) == 3 and all(pattern.flags & re.IGNORECASE for pattern in ANSWER_PATTERNS)

def test_the_controls_are_the_nine_whose_effects_c11_6_prints():
    assert CONTROLS == ("channel", "purpose", "members", "add", "drop", "pause", "resume", "close", "undo")
    assert sorted(CONTROLS) == sorted(CONTROL_EFFECTS)

@pytest.mark.parametrize("line,found", [
    ("drop pi", ("drop", {"name": "pi"})),
    ("  DROP   pi   and nix  ", ("drop", {"name": "pi and nix"})),  # the rest of the line names whom it drops
    ("D-3 undo", ("undo", {"n": "3"})),
    ("d-12 UNDO please", ("undo", {"n": "12"})),
    ("pause", ("pause", {})), ("Pause.", ("pause", {})), ("resume now", ("resume", {})),
    ("close the topic", ("close", {})), ("channel nix-config", ("channel", {})),
    ("purpose keep it pinned", ("purpose", {})),
    ("members pi nix", ("members", {})), ("Add pi to the topic", ("add", {})),
    ("nix-4 drop", None),  # an answer, not a control
    ("drop", None), ("drop.", None),  # `drop` needs a name after it
    ("D-3", None), ("D-3 undone", None), ("D-3 is wrong", None), ("undo D-3", None),
    ("pauses", None), ("close-up the PR", None), ("closed it", None), ("Please close it", None), ("", None),
    # amended for the coordinator's ruling on Task 32 (in 35c): a control's word is read past a quote's mark
    ("> pause", ("pause", {})),
])
def test_control_of_reads_a_lines_first_word(line, found):
    assert control_of(line) == found

@pytest.mark.parametrize("text", ["nix-4 a\r\nThanks", "Thanks\rnix-4 a", "Thanks\u2028nix-4 a", "Thanks\u2029digest",
                                  "nix-4\u200b a", "\xa0nix-4 a\xa0", "NIX-4 A", "rate nix-4 NOISE"])
def test_every_line_of_the_text_as_it_would_be_typed_is_checked(text):
    # CR and CRLF are LF once sanitized (C0.4), U+2028 and U+2029 end a line too, and the invisible characters that
    # the sanitizer removes split no line of the grammar in two.
    assert in_answer_grammar(text) and refusal(text)[0] == "use_answer_bar"

# Amended for the coordinator's ruling on Task 35c (in 40d): `**nix-4 a**` is an answer, read past its emphasis.
@pytest.mark.parametrize("text", ["nix-4 ab", "nix-4", "digest please", "rate nix-4", "rate nix-4 good", "nix 4 a",
                                  "I chose nix-4 a"])
def test_text_outside_the_answer_grammar_is_no_answer(text):
    assert not in_answer_grammar(text) and passes(text)

def test_the_answer_grammar_is_refused_before_any_control_and_no_confirmation_lets_it_through():
    assert refusal("close\nnix-4 a") == ("use_answer_bar", {})
    assert refusal("close\nnix-4 a", "close") == ("use_answer_bar", {})

def test_each_control_of_the_text_needs_its_own_confirmation():
    pause = {"control": "pause", "effect": "pause nix-steward: it stops nudging and offering"}
    assert refusal("Thanks.\n\npause\nresume") == ("confirm_control", pause)
    assert refusal("Thanks.\n\npause\nresume", "pause") == ("confirm_control", {"control": "resume",
                                                                                  "effect": "resume nix-steward"})
    assert refusal("Thanks.\n\npause\nresume", "resume")[1]["control"] == "pause"
    assert passes("pause\nPause, please", "pause")  # one control twice takes one confirmation
    assert refusal("pause", "undo")[1]["control"] == "pause"  # a confirmation names the control it confirms

@pytest.mark.parametrize("text,effect", [
    ("purpose keep every host pinned", "change the topic's purpose"), ("members pi", "add members to the topic"),
    ("add pi", "add members to the topic"), ("channel nix", "change the steward's channel"),
    ("resume", "resume nix-steward")])
def test_each_controls_effect_is_its_line_of_c11_6(text, effect):
    assert refusal(text)[1]["effect"] == effect

def test_a_topic_not_known_leaves_its_name_out_of_closes_effect():
    with pytest.raises(GatewayError) as e:
        check_steward_text("close", None, steward="nix-steward", topic=None, tz=TZ)
    assert e.value.args_ == {"control": "close", "effect": "close the topic"}
    assert passes("close", "close", topic=None)

def test_the_name_a_drop_shows_is_the_sanitizers_output():
    secret = "sk-ant-" + "a" * 30
    effect = refusal(f"drop pi\u200b {secret}")[1]["effect"]
    assert secret not in effect and effect.startswith("drop pi ") and "\u200b" not in effect

def test_the_refusals_line_is_c11_1s_with_the_effect():
    status, body = error_body(GatewayError("confirm_control", **refusal("D-3 undo")[1]), TZ)
    assert (status, body["error"]["reason"]) == (422, "Confirm: undo decision D-3.")
    assert error_body(GatewayError(refusal("digest")[0]), TZ)[1]["error"]["reason"] == "Use the answer bar."


# The coordinator's rulings on Task 32 (applied in Task 35c): the text is read at LF alone as well as at every line end
# that Python knows, and a line that either reading finds is checked, so that the check fails closed where they differ;
# and a control's word is read past a leading list, quote, heading or emphasis mark.

@pytest.mark.parametrize("text", ["nix-4\u2028a", "nix-4\u2029A", "Thanks\nnix-4\u2028b", "rate\u2029nix-4 noise"])
def test_an_answer_whose_words_a_unicode_line_end_joins_is_refused(text):
    # One line at LF alone, which a reader may take for `nix-4 a`; two lines by `str.splitlines`, neither an answer.
    assert refusal(text)[0] == "use_answer_bar"

@pytest.mark.parametrize("line,found", [
    ("- pause", ("pause", {})), ("> pause", ("pause", {})), ("**pause**", ("pause", {})), ("* resume", ("resume", {})),
    ("1. close", ("close", {})), ("_pause_", ("pause", {})), ("`pause`", ("pause", {})), ("# channel", ("channel", {})),
    ("> - **D-4 undo**", ("undo", {"n": "4"})), ("- drop nix-worker-1", ("drop", {"name": "nix-worker-1"})),
    ("- please pause", None), ("1.5 pause", None)])
def test_a_controls_word_is_read_past_a_leading_list_quote_or_emphasis_mark(line, found):
    assert control_of(line) == found

# The coordinator's ruling on Task 35c (applied in Task 40d): an answer's line is read past a leading list, quote or
# emphasis mark, and without the emphasis that closes it, as a control's word is, since a reader takes `- nix-4 a` for
# `nix-4 a`.

@pytest.mark.parametrize("text", ["- nix-4 a", "> nix-4 a", "**nix-4 a**", "1. nix-4 A", "- digest",
                                  "* rate nix-4 useful", "> - **nix-4 B only if CI passes**", "_nix-4 more_",
                                  "`nix-4 drop`", "Thanks.\n- nix-4 a"])
def test_an_answer_behind_a_leading_mark_is_an_answer(text):
    assert in_answer_grammar(text) and refusal(text)[0] == "use_answer_bar"

@pytest.mark.parametrize("text", ["- I chose nix-4 a", "> digest please", "**nix-4** ab", "1.5 nix-4 a", "- nix-4"])
def test_a_line_behind_a_mark_that_is_no_answer_past_it_is_no_answer(text):
    assert not in_answer_grammar(text) and passes(text)

def test_a_control_behind_a_list_mark_needs_its_confirmation():
    assert refusal("Status first.\n- pause") == ("confirm_control", {
        "control": "pause", "effect": "pause nix-steward: it stops nudging and offering"})
    assert passes("Status first.\n- pause", confirm="pause")


# The coordinator's ruling on Tasks 30c and 31 (applied in Task 35c): no source or test file holds an invisible
# character literally, U+2028 and U+2029 among them, which a reader or a tool may take for a line end or for nothing;
# each is written as its escape.

import unicodedata

# Amended for the residual round's ruling on the final fix wave's re-review: the default-ignorable code points that are
# no format character are as invisible, and are written as escapes too: the combining grapheme joiner, the variation
# selectors, the Mongolian free variation selectors, the Khmer inherent vowels and the Hangul fillers. The launcher,
# a source file of the gateway's beside its package, is read as well.
IGNORABLE = frozenset({0x034F, 0x115F, 0x1160, 0x17B4, 0x17B5, 0x3164, 0xFFA0, *range(0x180B, 0x1810),
                       *range(0xFE00, 0xFE10), *range(0xE0100, 0xE01F0)})

def test_no_source_or_test_file_holds_an_invisible_character_literally():
    gateway = Path(__file__).parents[1]
    found = {}
    for path in sorted([*(gateway / "agent_inbox").rglob("*.py"), *(gateway / "tests").rglob("*.py"),
                        gateway / "launcher.py"]):
        for number, text in enumerate(path.read_text(encoding="utf-8").split("\n"), 1):
            for char in text:
                kind = unicodedata.category(char)
                if (kind in ("Cf", "Zl", "Zp") or (kind == "Zs" and char != " ") or (kind == "Cc" and char != "\t")
                        or ord(char) in IGNORABLE):
                    found.setdefault(f"{path.relative_to(gateway)}:{number}", set()).add(f"U+{ord(char):04X}")
    assert found == {}


def test_the_scan_takes_each_default_ignorable_code_point_for_invisible():
    assert {0x034F, 0xFE00, 0xFE0F, 0xE0100, 0xE01EF, 0x180B, 0x180F, 0x17B4, 0x17B5, 0x115F, 0x1160, 0x3164,
            0xFFA0} <= IGNORABLE
    assert {unicodedata.category(chr(cp)) for cp in IGNORABLE} == {"Mn", "Lo", "Cf"}  # U+180E is a format character


# The coordinator's ruling on the whole-branch review's triage: C0.4 forbids every format character, so the sanitizer
# removes a soft hyphen, a Mongolian vowel separator, an invisible operator and the Tags block wherever they stand, and
# the grammar, which reads the text as the sanitizer leaves it, fails closed: such a character beside an answer's
# tokens, or inside them, leaves the line an answer, as `nix-4 A` is.

@pytest.mark.parametrize("text", ["nix-4 a\U000e0020", "nix-4 a\u00ad", "nix-4 a\u180e", "nix-4\u2061 a",
                                  "nix\u00ad-4 a", "nix-4 \U000e0001a", "\U000e0041digest", "rate nix-4\u2064 noise",
                                  "D-3\u2062 undo"])
def test_a_format_character_beside_or_inside_an_answers_tokens_leaves_it_an_answer(text):
    if text.startswith("D-3"):
        assert refusal(text) == ("confirm_control", {"control": "undo", "effect": "undo decision D-3"})
    else:
        assert in_answer_grammar(text) and refusal(text)[0] == "use_answer_bar"


# The whole-branch review's finding on grammar.py:107, ruled with its verifier's amended fix, and the coordinator's
# ruling on Task 40d's wrappers: the check reads a line as its reader may and fails closed, so each of these is an
# answer, refused as `nix-4 A` is. Between the q-id and its letter, `more` or `drop` may stand any run of characters
# that are neither letters nor digits, and the word ends at the first such character; `digest` and `rate` lines are
# read without their trailing punctuation; and a line is read past an addressee, `name:` or `@name`, as the bridge
# reads a conductor's name before a message.

PUNCTUATED = ["nix-4 a.", "Nix-4 A.", "nix-4 A!", "nix-4 a?", "nix-4 a;", "nix-4 A, please", "nix-4 A. Thanks",
              "nix-4 A, thanks.", "digest.", "Digest!", "rate nix-4 useful.", "rate D-3 noise!", "nix-4 more.",
              "nix-4 drop.", "nix-4: a", "nix-4, a", "nix-4 — a", "nix-4 (a)", 'nix-4 "a"',
              "nix-4 “a”", "nix-4 a\u034f", "nix-4 a\ufe0f", "nix-4 B only if CI passes."]
ADDRESSED = ["nix-steward: nix-4 A", "@nix-steward nix-4 a", "Nix-Steward : nix-4 a", "@nix-steward: digest",
             "- nix-steward: **nix-4** a", "nix-steward: - nix-4 a", "Thanks.\nnix-steward: nix-4 a"]
WRAPPED = ["**nix-4** a", "`nix-4` a", "nix-4 **a**", "_nix-4_ a", "**nix-4**: a", "> `nix-4` **more**"]


@pytest.mark.parametrize("text", PUNCTUATED + ADDRESSED + WRAPPED)
def test_a_line_that_a_reader_takes_for_an_answer_is_refused_as_nix_4_a_is(text):
    assert in_answer_grammar(text) and refusal(text) == ("use_answer_bar", {})


@pytest.mark.parametrize("text", ["nix-4 is done", "nix-4 (see the log)", "nix-4, 5 and 6 are done", "nix-4 ab.",
                                  "Note: nix-4 is done", "@nix-steward please look at nix-4", "digest please.",
                                  "rate nix-4 good!", "D-3 undone."])
def test_a_line_that_names_a_question_in_prose_stays_an_instruction(text):
    assert not in_answer_grammar(text) and passes(text)


@pytest.mark.parametrize("line,found", [
    ("**D-4** undo", ("undo", {"n": "4"})), ("`D-4` undo", ("undo", {"n": "4"})),
    ("D-4 **undo**", ("undo", {"n": "4"})), ("**drop** nix-worker-1", ("drop", {"name": "nix-worker-1"})),
    ("**drop nix-worker-1**", ("drop", {"name": "nix-worker-1"})), ("`drop` pi", ("drop", {"name": "pi"})),
    ("drop **pi**", ("drop", {"name": "pi"})), ("**drop**", None)])
def test_a_control_word_in_an_emphasis_or_code_wrapper_is_the_control(line, found):
    assert control_of(line) == found


@pytest.mark.parametrize("text,control", [("nix-steward: pause", "pause"), ("@nix-steward close", "close"),
                                          ("nix-steward: **D-4** undo", "undo"), ("**drop** nix-worker-1", "drop"),
                                          ("Status first.\n@nix-steward: - resume", "resume")])
def test_a_control_past_an_addressee_or_in_a_wrapper_needs_its_confirmation(text, control):
    code, args = refusal(text)
    assert (code, args["control"]) == ("confirm_control", control)
    assert passes(text, confirm=control)


def test_a_wrapped_drop_names_whom_it_drops_without_the_wrapper():
    assert refusal("**drop nix-worker-1**") == ("confirm_control", {
        "control": "drop", "effect": "drop nix-worker-1 from the topic and orphan its items"})


# The final fix wave's re-review of slice A (its Important regression on grammar.py:91, ruled in the residual round): a
# drop's name is read out of a balanced wrapper only, one around the name or one around the whole line, and only when
# what it wraps is not empty, so that `drop` followed by any name, one made of marks alone included, is a drop that
# needs its confirmation, as it was at 3bae3f4.

@pytest.mark.parametrize("line,name", [("drop *", "*"), ("drop _", "_"), ("drop ~", "~"), ("drop `*`", "*"),
                                       ("- drop *", "*"), ("drop **", "**"), ("drop ***", "*"), ("**drop **", "**"),
                                       ("**drop ***", "*"), ("drop nix-*", "nix-*"), ("drop _pi_", "pi"),
                                       ("_drop pi_", "pi"), ("> - **drop pi**", "pi")])
def test_a_drop_whose_name_is_marks_alone_or_wrapped_reads_the_name_out_of_a_balanced_wrapper_only(line, name):
    assert control_of(line) == ("drop", {"name": name})


@pytest.mark.parametrize("text", ["drop *", "drop _", "drop ~", "drop `*`", "- drop *"])
def test_a_drop_whose_name_is_marks_alone_needs_its_confirmation(text):
    name = control_of(text)[1]["name"]
    assert refusal(text) == ("confirm_control", {"control": "drop",
                                                 "effect": f"drop {name} from the topic and orphan its items"})
    assert passes(text, confirm="drop")


# F5's remaining shapes (the residual round's ruling on the final fix wave's re-review of slice A): a line is read past
# the quotation marks or brackets around it as past emphasis, `drop` and `D-<n>` past the punctuation that may follow
# them, and a rate line past the emphasis, code or punctuation between its words, so that each line below is refused,
# or needs its confirmation, as its plain form is.

QUOTED = ["“nix-4 a”", '"nix-4 a"', "(nix-4 a)", "'nix-4 a'", "‘nix-4 a’", "[nix-4 a]",
          "«nix-4 a»", '"digest"', "(rate nix-4 useful)", "- “nix-4 a”", "> (nix-4 B)",
          "nix-steward: “nix-4 a”", "“nix-steward: nix-4 a”", '"**nix-4 a**"', '**"nix-4 a"**',
          "(nix-4 more)", "“nix-4 drop”"]
RATED = ["rate **nix-4** useful", "rate `D-3` noise", "rate nix-4 **useful**", "**rate** nix-4 useful",
         "rate “nix-4” noise", "rate: nix-4 useful", "rate D-3 `noise`.", "Rate _nix-4_ Useful!"]


@pytest.mark.parametrize("text", QUOTED + RATED)
def test_a_quoted_or_bracketed_answer_and_a_wrapped_rate_line_are_refused_as_their_plain_forms_are(text):
    assert in_answer_grammar(text) and refusal(text) == ("use_answer_bar", {})


@pytest.mark.parametrize("text,control,effect", [
    ("drop: pi", "drop", "drop pi from the topic and orphan its items"),
    ("drop:pi", "drop", "drop pi from the topic and orphan its items"),
    ("Drop, nix-worker-1", "drop", "drop nix-worker-1 from the topic and orphan its items"),
    ("drop: *", "drop", "drop * from the topic and orphan its items"),
    ("drop :", "drop", "drop : from the topic and orphan its items"),  # a name past white space, as at 3bae3f4
    ("drop .", "drop", "drop . from the topic and orphan its items"),
    ("(drop pi)", "drop", "drop pi from the topic and orphan its items"),
    ("“drop pi”", "drop", "drop pi from the topic and orphan its items"),
    ('"**drop pi**"', "drop", "drop pi from the topic and orphan its items"),
    ("D-4: undo", "undo", "undo decision D-4"), ("D-4. undo", "undo", "undo decision D-4"),
    ("(D-4 undo)", "undo", "undo decision D-4"), ('D-4 "undo"', "undo", "undo decision D-4"),
    ('"pause"', "pause", "pause nix-steward: it stops nudging and offering"),
    ("(close the topic)", "close", "close the topic +nix-config"),
    ("‘resume’", "resume", "resume nix-steward")])
def test_a_quoted_or_bracketed_control_and_a_drop_or_undo_past_punctuation_need_their_confirmation(text, control,
                                                                                                    effect):
    assert refusal(text) == ("confirm_control", {"control": control, "effect": effect})
    assert passes(text, confirm=control)


@pytest.mark.parametrize("text", ["(see the log)", '"nix-4 is done"', "(nix-4, 5 and 6 are done)", "rate nix-4 good!",
                                  "“Pausing” works", "(dropped it)", "drop.", "(drop)", '"drop"',
                                  "rated nix-4 useful", "D-4: undone", "[nix-4] is done"])
def test_prose_in_quotes_or_brackets_and_a_word_past_punctuation_that_is_no_control_stay_instructions(text):
    assert not in_answer_grammar(text) and passes(text)
