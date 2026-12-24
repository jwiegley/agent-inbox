# An indicator outside the page follows the Inbox's badge (CC-220; John's J242 of 2026-12-19): the number that a
# paired page's title would carry, counted from the store by the page's own rule of what is a row
# (`lifecycle.inbox_row`, `lifecycle.inbox_badge`); gateway.toml's two commands (`config.IndicatorConfig`); and the
# indicator's loop (`indicator.Indicator`). No test here runs John's script or reaches his clock: each command is a
# fake runner's, but for one that runs this Python as its program, to see that no shell stands between.
import asyncio
import itertools
import json
import logging
import re
import sys
from pathlib import Path

import pytest

from agent_inbox import indicator, server
from agent_inbox.config import INDICATOR_KEYS, KEYS, IndicatorConfig, load_config
from agent_inbox.indicator import HOLD_STEPS, RESEND_S, RETRY_S, STEP_S, TIMEOUT_S, Indicator
from agent_inbox.lifecycle import counts, inbox_badge, inbox_row, said, stream_of
from agent_inbox.model import blank_item
from agent_inbox.readers.run import TextResult, run_text
from agent_inbox.shape.pages import LOCAL_ONLY
from agent_inbox.store import get_item, put_item
from agent_inbox.vocab import (ANSWER_IN_PANE, CHAT_UNDER_QUESTION, NO_TERMINAL, SEVERAL_CHOICES, SEVERAL_QUESTIONS,
                               TYPED_ANSWER)
from tests.helpers import events, make_ctx, poll, run, with_config

WEB = Path(__file__).resolve().parents[2] / "web" / "src" / "core"
ON, OFF = ("/opt/indicator", "1"), ("/opt/indicator", "--off", "1")
DEV = 'listen = "loopback"\n'


def an_item(kind="poll", *, state="open", host="hera", needs=None, conductor=None, steward=None, source="menu",
            ask="Deploy now?", blocking=False, item_id="qna:000000000001"):
    i = blank_item(item_id, kind, source, host=host)
    i["state"], i["ask"], i["blocking"]["value"] = state, ask, blocking
    i["marks"]["needs_pane"], i["asker"]["conductor"], i["asker"]["steward"] = needs, conductor, steward
    i["stream"] = stream_of(i)
    return i


# The rule, case by case (web/src/core/stream/model.ts, `rowOfTheInbox`).

def test_an_open_question_a_chat_and_a_notice_are_rows_and_the_badge_is_their_number():
    rows = [an_item("poll"), an_item("yesno"), an_item("chat"), an_item("notice")]
    assert [inbox_row(i) for i in rows] == [True] * 4
    assert inbox_badge(rows) == 4 and inbox_badge(iter(rows[:1])) == 1 and inbox_badge([]) == 0


@pytest.mark.parametrize("state", ["held", "sending", "answered", "marked_read", "done_for_now", "delivering",
                                   "undelivered", "resolved_elsewhere"])
def test_an_item_off_the_stream_is_no_row(state):
    off = an_item(state=state)
    assert off["stream"] is None and not inbox_row(off) and inbox_badge([off, an_item()]) == 1


def test_an_item_in_either_run_is_a_row():
    assert inbox_row(an_item(blocking=True)) and an_item(blocking=True)["stream"] == "blocking"
    assert inbox_row(an_item()) and an_item()["stream"] == "rest"
    assert inbox_row(an_item(state="uncertain")) and inbox_row(an_item(state="not_applied"))


@pytest.mark.parametrize("kind", ["poll", "yesno", "chat", "notice"])
@pytest.mark.parametrize("asker", [{"conductor": "director"}, {"steward": "nix-steward"},
                                   {"conductor": "director", "steward": "nix-steward"}])
def test_what_a_conductor_or_a_steward_asks_or_says_is_no_row(kind, asker):
    theirs = an_item(kind, **asker)
    assert theirs["stream"] == "rest" and said(theirs) and not inbox_row(theirs)
    assert inbox_badge([theirs]) == 0 and inbox_badge([theirs, an_item(kind)]) == 1


def test_the_said_rule_is_the_pages_by_the_asker_alone_and_never_by_the_source():
    # `conductor` is the wire's name for the direct route, an ordinary session's chat among its items; and the page
    # reads no source at all, so an item of a steward's source that named no steward is a row there and here,
    # where `lifecycle.said` takes it for a steward's
    assert inbox_row(an_item("chat", source="conductor"))
    by_source = an_item("poll", source="steward")
    assert said(by_source) and inbox_row(by_source)


@pytest.mark.parametrize("kind", ["poll", "yesno", "chat"])
@pytest.mark.parametrize("needs", [ANSWER_IN_PANE, SEVERAL_QUESTIONS, SEVERAL_CHOICES, NO_TERMINAL,
                                   "Answers are off: answer at the terminal", ""])
def test_a_question_or_a_chat_that_needs_its_terminal_is_no_row(kind, needs):
    terminal = an_item(kind, needs=needs)
    assert terminal["stream"] == "rest" and not inbox_row(terminal) and inbox_badge([terminal]) == 0


@pytest.mark.parametrize("kind", ["poll", "yesno", "chat", "notice"])
def test_a_question_that_takes_a_typed_answer_is_a_row(kind):
    assert inbox_row(an_item(kind, needs=TYPED_ANSWER))


def test_a_typed_answers_line_is_compared_whole():
    for near in (TYPED_ANSWER + ".", TYPED_ANSWER.lower(), TYPED_ANSWER[:-1], " " + TYPED_ANSWER):
        assert not inbox_row(an_item(needs=near))


def test_a_chat_under_a_question_is_the_row_it_was_and_a_question_so_marked_is_none():
    assert inbox_row(an_item("chat", needs=CHAT_UNDER_QUESTION))
    assert not inbox_row(an_item("poll", needs=CHAT_UNDER_QUESTION))
    assert not inbox_row(an_item("yesno", needs=CHAT_UNDER_QUESTION))
    assert not inbox_row(an_item("chat", needs=CHAT_UNDER_QUESTION + "."))


@pytest.mark.parametrize("kind", ["notice", "review", "alarm"])
@pytest.mark.parametrize("needs", [None, ANSWER_IN_PANE, NO_TERMINAL, TYPED_ANSWER, CHAT_UNDER_QUESTION])
def test_a_notice_is_a_row_whatever_it_needs_and_so_is_an_item_of_any_kind_but_the_three(kind, needs):
    assert inbox_row(an_item(kind, needs=needs))


def test_a_notice_of_a_conductors_or_a_stewards_is_still_no_row():
    assert not inbox_row(an_item("notice", needs=ANSWER_IN_PANE, steward="nix-steward"))
    assert not inbox_row(an_item("notice", conductor="director"))


def test_an_item_on_an_unreachable_host_is_counted_where_c2_6s_badge_leaves_it_out():
    away = an_item(host="clio", blocking=True, item_id="qna:000000000002")
    here = an_item(host="hera", blocking=True)
    assert inbox_row(away) and inbox_badge([away]) == 1 and inbox_badge([away, here]) == 2
    tally = counts([away, here], {"clio"})
    assert (tally["badge"], tally["unread"], tally["unreachable"]) == (1, 2, {"clio": 1})
    # and one there that needs its terminal is gathered by no row of the page's, as it is counted by none here
    assert inbox_badge([an_item(host="clio", needs=ANSWER_IN_PANE)]) == 0


def test_the_directors_word_that_a_draft_could_not_be_verified_is_no_row_as_a_chat():
    words = "Confirm Goal Draft" + LOCAL_ONLY + " for Discord Q&A."
    assert not inbox_row(an_item("chat", ask=words))
    assert not inbox_row(an_item("chat", ask="x" + LOCAL_ONLY))                 # found anywhere in it, as the page finds it
    assert inbox_row(an_item("poll", ask=words)) and inbox_row(an_item("notice", ask=words))   # a chat's alone
    assert inbox_row(an_item("chat", ask=None)) and inbox_row(an_item("chat", ask=LOCAL_ONLY[:-1]))


def test_the_badge_is_not_unread_nor_c2_6s_badge():
    # one row that is neither blocking nor time-sensitive, and one terminal-only question that is blocking
    row, terminal = an_item(), an_item(needs=ANSWER_IN_PANE, blocking=True, item_id="qna:000000000002")
    tally = counts([row, terminal], set())
    assert (tally["unread"], tally["badge"]) == (2, 1) and inbox_badge([row, terminal]) == 1
    assert inbox_badge([terminal]) == 0 and counts([terminal], set())["badge"] == 1


def page_says(item):
    """`rowOfTheInbox` of model.ts over a stored item, term for term, with `arrange`'s filter on the stream; the
    page's `quiet`, and its own presses in `flagged`, are the page's own and false here."""
    said_ = item["asker"]["conductor"] is not None or item["asker"]["steward"] is not None
    unverified = item["kind"] == "chat" and LOCAL_ONLY in (item["ask"] or "")
    section = "questions" if item["kind"] in ("poll", "yesno") else "chats" if item["kind"] == "chat" else "notices"
    under = item["kind"] == "chat" and item["marks"]["needs_pane"] == CHAT_UNDER_QUESTION
    needs = item["marks"]["needs_pane"]
    flagged = item["asker"].get("flagged") is True
    return item["stream"] is not None and not said_ and not unverified and not flagged and (
        section == "notices" or needs is None or needs == TYPED_ANSWER or under)


def test_every_combination_reads_as_the_pages_rule_reads_it():
    seen = set()
    for kind, state, needs, conductor, steward, ask, flagged in itertools.product(
            ("poll", "yesno", "chat", "notice", "other"), ("open", "held", "uncertain", "answered"),
            (None, TYPED_ANSWER, CHAT_UNDER_QUESTION, ANSWER_IN_PANE, NO_TERMINAL), (None, "director"),
            (None, "nix-steward"), ("Deploy now?", "Draft" + LOCAL_ONLY, None), (False, True)):
        one = an_item(kind, state=state, needs=needs, conductor=conductor, steward=steward, ask=ask)
        if flagged:
            one["asker"]["flagged"] = True
        assert inbox_row(one) is page_says(one), (kind, state, needs, conductor, steward, ask, flagged)
        seen.add(inbox_row(one))
    assert seen == {True, False}


def test_the_pages_rule_and_its_fixed_words_stand_as_this_copy_was_made_from_them():
    # The gateway's rule is a copy of the page's. Where this fails the page's rule has moved: read it again, move
    # `lifecycle.inbox_row` and `page_says` with it, and then these lines.
    model = (WEB / "stream" / "model.ts").read_text(encoding="utf-8")
    assert ("  const rowOfTheInbox = (item: Item): boolean => !said(item) && !unverified(item) && !quiet(item) && !flagged(item)\n"
            '    && (sectionOf(item) === "notices" || item.marks.needs_pane === null || item.marks.needs_pane === '
            "TYPED_ANSWER || underQuestion(item));\n") in model
    assert "  const flagged = (item: Item): boolean => (item.asker.flagged === true && health?.session_flags === true)\n" in model
    assert ("  const said = (item: Item): boolean => item.asker.conductor !== null || item.asker.steward !== null;\n"
            in model)
    assert ('  const unverified = (item: Item): boolean => item.kind === "chat" && (whole(item).ask ?? "")'
            ".includes(LOCAL_ONLY);\n") in model
    assert "  const answerable = items.filter((item) => item.stream !== null && rowOfTheInbox(item));\n" in model
    assert f"const TYPED_ANSWER = {json.dumps(TYPED_ANSWER)};\n" in model
    assert f"const LOCAL_ONLY = {json.dumps(LOCAL_ONLY)};\n" in model
    under = (WEB / "chat" / "underQuestion.ts").read_text(encoding="utf-8")
    assert f"export const CHAT_UNDER_QUESTION = {json.dumps(CHAT_UNDER_QUESTION)};\n" in under
    assert '  return item.kind === "chat" && item.marks.needs_pane === CHAT_UNDER_QUESTION;\n' in under
    local = (WEB / "stream" / "local.ts").read_text(encoding="utf-8")
    assert ('  if (item.kind === "poll" || item.kind === "yesno") return "questions";\n'
            '  return item.kind === "chat" ? "chats" : "notices";\n') in local


def test_the_pages_number_of_its_rows_stands_as_the_badge_was_made_from_it():
    # `lifecycle.inbox_badge` is every row of `inbox_row`, counted once: a notice like a question, and an item on an
    # unreachable host like any other. That is the page's number only while these lines of the page stand, the ones
    # between its rule of what is a row and the number on its title and its tab's icon (CC-221; audit-61's F2: the
    # pin of the rule alone let a page that stopped counting the items under an unreachable host, one that counted
    # no notice, and one that showed C2.6's count under a pairing all pass here). Where this fails the page's count
    # has moved: read it again, move `inbox_badge` and its account of what the number leaves out with it
    # (`lifecycle.inbox_badge`, the README's "What lights it"), and then these lines.
    model = (WEB / "stream" / "model.ts").read_text(encoding="utf-8")
    # Which rows there are: every item the rule passes but a review that the page submits by itself and an item
    # with a write of this page's in flight, both of them the page's own to know (`inbox_badge`'s docstring).
    assert ("  const inStream = answerable.filter((item) => !submits.includes(item));\n"
            "  const listed = inStream.filter((item) => !local.sending.has(item.id)).sort(byNewestThenId);\n") in model
    # Each of them is in one row of its section, a row of its own or its unreachable host's, and the three
    # sections are all there are: none is dropped for its section or for its host.
    assert "    const inSection = listed.filter((item) => sectionOf(item) === section);\n" in model
    assert ('    for (const item of inSection) if (!downHosts.includes(item.asker.host)) rows.push({ type: "item", '
            "item });\n"
            "    for (const host of downHosts) {\n"
            "      const gathered = inSection.filter((item) => item.asker.host === host);\n"
            '      if (gathered.length > 0) rows.push({ type: "unreachable", section, host, since: down.find((one) => '
            "one.host === host)?.since ?? null, items: gathered });\n"
            "    }\n") in model
    assert ('  return { sections: { questions: rowsOf("questions"), chats: rowsOf("chats"), notices: rowsOf("notices") '
            "}, counts, ") in model
    local = (WEB / "stream" / "local.ts").read_text(encoding="utf-8")
    assert 'export const SECTIONS: readonly Section[] = ["questions", "chats", "notices"];\n' in local
    # The number is the items of every row, a host's gathered items with the rows of their own, in every section,
    # less what waits in this page's outbox and what its list keeps off for a moment, the page's own again.
    assert ('  return rows.flatMap((row) => (row.type === "item" ? [row.item] : row.type === "unreachable" ? row.items '
            ": []));\n") in model
    assert "  return SECTIONS.flatMap((section) => sections[section]);\n" in model
    assert "    const shown = latest.sections;\n" in model
    assert ("    const rowsIn = (rows: readonly StreamRow[]): Item[] => itemsOf(rows).filter((item) => "
            "!latest.waiting.has(item.id));\n"
            "    const counted = (rows: readonly StreamRow[]): Item[] => rowsIn(rows).filter((item) => "
            "!keptOff.has(item.id));\n") in model
    assert "    const listed = counts === null ? null : counted(inOrder(shown)).length;\n" in model
    # And under a pairing the title and the icon carry that number, never hera's `badge` (C2.6); a hidden page's
    # is the same rule's over the items its listener has brought (`listedItems`, `hiddenListed`).
    nav = (WEB / "app" / "nav.ts").read_text(encoding="utf-8")
    assert ("  const count = paired ? listed : titleCount(counts);\n"
            "  return { title: pageTitle(count, positronOnScreen), icon: count ?? 0 };\n") in nav
    assert ("export function listedCarried(hidden: number | null, listed: number | null): number | null {\n"
            "  return hidden ?? listed;\n") in nav
    assert "    return itemsOf(inOrder(this.#latest.sections));\n" in model
    assert "    return this.unfiltered.filter((item) => !waiting.has(item.id));\n" in model
    session = (WEB / "app" / "session.ts").read_text(encoding="utf-8")
    assert ("    const items = this.#peeked.size === 0 ? null : this.#peeked.over(this.#inStream, "
            "(id) => this.stored(id));\n") in session
    assert "    this.hiddenListed.set(items === null || this.counts === null ? null : rows.length);\n" in session
    app = (WEB.parent / "ui" / "App.tsx").read_text(encoding="utf-8")
    assert "  const streamListed = session === null ? null : signalOf(session.stream.view).value.listed;\n" in app
    assert ("  const { title, icon: iconCount } = carried(session !== null, counts, listedCarried(hiddenListed, "
            "streamListed), positronOnScreen);\n") in app


# gateway.toml's two keys.

def cfg_of(root, text, env="dev"):
    root.mkdir(parents=True, exist_ok=True)
    (root / "gateway.toml").write_text(text)
    return load_config(env, state_dir=root)


def test_the_two_keys_are_argv_lists_and_with_neither_there_is_no_indicator(tmp_path):
    assert INDICATOR_KEYS == ("indicator_on", "indicator_off") and set(INDICATOR_KEYS) <= KEYS
    assert cfg_of(tmp_path, DEV).indicator is None
    both = ('indicator_on = ["/Users/johnw/src/scripts/indicator", "1"]\n'
            'indicator_off = ["/Users/johnw/src/scripts/indicator", "--off", "1"]\n')
    assert cfg_of(tmp_path, DEV + both).indicator == IndicatorConfig(
        on=("/Users/johnw/src/scripts/indicator", "1"), off=("/Users/johnw/src/scripts/indicator", "--off", "1"))
    prod = 'origin = "https://inbox.hera.lan"\nweb_root = "/srv/inbox-web"\nforwarders = []\n'
    assert cfg_of(tmp_path, DEV + prod + both, "prod").indicator == cfg_of(tmp_path, DEV + both).indicator
    # one word is a command, and a word is taken as written: nothing of it is split, expanded or looked for
    one = cfg_of(tmp_path, DEV + 'indicator_on = ["light on; rm -rf $HOME"]\nindicator_off = ["dark"]\n').indicator
    assert one == IndicatorConfig(on=("light on; rm -rf $HOME",), off=("dark",))


@pytest.mark.parametrize("text,missing,there", [('indicator_on = ["/x", "1"]\n', "indicator_off", "indicator_on"),
                                                ('indicator_off = ["/x"]\n', "indicator_on", "indicator_off")])
def test_a_config_with_one_key_of_the_two_is_refused_by_the_name_of_the_other(tmp_path, text, missing, there):
    for env, more in (("dev", ""), ("prod", 'origin = "https://inbox.hera.lan"\nweb_root = "/w"\nforwarders = []\n')):
        with pytest.raises(ValueError) as refused:
            cfg_of(tmp_path, DEV + more + text, env)
        assert str(refused.value) == f"gateway.toml: {missing} is required with {there}"


@pytest.mark.parametrize("bad", ['"/x 1"', "[]", '[""]', '["/x", ""]', '["/x", 1]', "[1]", "true", "7", '[["/x"]]',
                                 '["/x\\u0000"]', "[" + ", ".join(['"a"'] * 17) + "]",
                                 '["' + "a" * 1025 + '"]'])
@pytest.mark.parametrize("key", INDICATOR_KEYS)
def test_a_command_out_of_its_form_is_refused_by_its_keys_name_and_never_by_its_value(tmp_path, key, bad):
    other = next(name for name in INDICATOR_KEYS if name != key)
    with pytest.raises(ValueError) as refused:
        cfg_of(tmp_path, DEV + f'{key} = {bad}\n{other} = ["/x"]\n')
    # every rule of the form, whichever one the value broke (CC-221), and nothing of the value
    assert str(refused.value) == (f"gateway.toml: {key} must be a command as a list of 1 to 16 strings, the program "
                                  "first, none of them empty, none longer than 1,024 characters and none with a NUL")


def test_a_command_takes_sixteen_words_of_1024_characters(tmp_path):
    longest = [("a" * 1024)] * 16
    text = f"indicator_on = {json.dumps(longest)}\nindicator_off = {json.dumps(longest[:1])}\n"
    assert cfg_of(tmp_path, DEV + text).indicator == IndicatorConfig(on=tuple(longest), off=("a" * 1024,))


# The indicator.

class Clock:
    """The fake clock's hand: a command that fails or passes, by the script it is given, each call kept. An
    exception in the script is raised to the caller, as a runner that fails itself raises it."""

    def __init__(self, ctx, results=()):
        self.ctx, self.calls, self.results = ctx, [], list(results)
        ctx.run_text = self

    async def __call__(self, argv, *, timeout, env=None, quiet=False):
        self.calls.append((tuple(argv), timeout, env, quiet))
        result = self.results.pop(0) if self.results else TextResult(0, "", False)
        if isinstance(result, BaseException):
            raise result
        return result

    @property
    def sent(self):
        """The commands run so far, each as `on` or `off`, and the list is emptied."""
        out = [{ON: "on", OFF: "off"}[argv] for argv, *_ in self.calls]
        assert all(rest == [TIMEOUT_S, None, False] for _, *rest in self.calls)   # 10 s, no environment, logged
        self.calls.clear()
        return out


FAILED, TIMED_OUT, UNSTARTED = TextResult(7, "", False), TextResult(None, None, True), TextResult(None, None, False)
# What a runner raised and never answered: asyncio's own where no thread can be started, which is no OSError
# (audit-61's F3), with words that no line may hold; and one that IS an OSError, which the real runner answers for
# only at the child's start
NO_THREAD, RAISED_OS = RuntimeError("can't start new thread: Deploy now?"), BrokenPipeError("Deploy now?")


def lit_ctx(tmp_path, results=(), *, rows=1):
    """A context whose gateway.toml names the two commands, with `rows` open questions in its store, the fake clock
    that its commands reach, and the indicator."""
    ctx = with_config(make_ctx(tmp_path), indicator=IndicatorConfig(on=ON, off=OFF))
    for n in range(rows):
        poll(ctx, f"qna:00000000000{n}")
    return ctx, Clock(ctx, results), Indicator(ctx)


def answer(ctx, item_id="qna:000000000000"):
    """The question leaves the stream, as an answer of John's takes it."""
    put_item(ctx.db, {**get_item(ctx.db, item_id), "state": "answered", "stream": None}, ctx.clock.now(), ctx.tag_key)


def steps(ctx, light, n=1):
    """`n` steps of the indicator, STEP_S apart on the clock, each after its wait."""
    for _ in range(n):
        ctx.clock.advance(STEP_S)
        run(light.step())


def lines(caplog):
    """The indicator's own lines of the log, each without its time, and the log is emptied."""
    out = [{k: v for k, v in e.items() if k != "at"} for e in events(caplog) if e["event"].startswith("indicator.")]
    caplog.clear()
    return out


def test_the_constants_are_the_briefs():
    assert (STEP_S, HOLD_STEPS, RESEND_S, TIMEOUT_S) == (5.0, 2, 900.0, 10.0)
    assert RETRY_S == (30.0, 60.0, 120.0, 240.0, 480.0, 600.0)


def test_at_the_start_the_state_that_stands_is_sent_at_once_lit_or_dark(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, clock, light = lit_ctx(tmp_path / "lit")
    run(light.step())
    assert clock.sent == ["on"] and lines(caplog) == [{"event": "indicator.set", "state": "on", "why": "start"}]
    ctx, clock, light = lit_ctx(tmp_path / "dark", rows=0)
    run(light.step())                                       # a stop may have left the light lit: dark is sent too
    assert clock.sent == ["off"] and lines(caplog) == [{"event": "indicator.set", "state": "off", "why": "start"}]
    steps(ctx, light, 5)
    assert clock.sent == [] and lines(caplog) == []         # and nothing more while nothing changes


def test_off_to_on_and_on_to_off_each_once_the_change_has_held_for_two_readings(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, clock, light = lit_ctx(tmp_path, rows=0)
    run(light.step())
    assert clock.sent == ["off"]
    poll(ctx)
    steps(ctx, light)
    assert clock.sent == []                                 # the first reading of the change: not yet
    lines(caplog)
    steps(ctx, light)
    assert clock.sent == ["on"] and lines(caplog) == [{"event": "indicator.set", "state": "on", "why": "change"}]
    steps(ctx, light, 4)
    assert clock.sent == []
    answer(ctx, "qna:2b3b5c56de32")
    steps(ctx, light)
    assert clock.sent == []
    steps(ctx, light)
    assert clock.sent == ["off"] and lines(caplog) == [{"event": "indicator.set", "state": "off", "why": "change"}]
    steps(ctx, light, 4)
    assert clock.sent == []


def test_a_flicker_of_one_reading_runs_nothing_either_way(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, clock, light = lit_ctx(tmp_path)
    run(light.step())
    assert clock.sent == ["on"]
    lines(caplog)
    answer(ctx)                                             # the one row leaves
    steps(ctx, light)
    poll(ctx, "qna:000000000009")                           # and another arrives before the next reading
    steps(ctx, light, 3)
    assert clock.sent == [] and lines(caplog) == []
    answer(ctx, "qna:000000000009")                         # dark for one reading, lit, dark for one, lit: never two
    steps(ctx, light)
    poll(ctx, "qna:00000000000a")
    steps(ctx, light)
    answer(ctx, "qna:00000000000a")
    steps(ctx, light)
    poll(ctx, "qna:00000000000b")
    steps(ctx, light, 2)
    assert clock.sent == []
    # and from dark: a row for one reading lights nothing
    ctx, clock, light = lit_ctx(tmp_path / "dark", rows=0)
    run(light.step())
    assert clock.sent == ["off"]
    poll(ctx)
    steps(ctx, light)
    answer(ctx, "qna:2b3b5c56de32")
    steps(ctx, light, 3)
    assert clock.sent == []


def test_a_row_that_is_no_row_of_the_inbox_lights_nothing(tmp_path):
    ctx, clock, light = lit_ctx(tmp_path, rows=0)
    stored = poll(ctx)
    put_item(ctx.db, {**stored, "marks": {**stored["marks"], "needs_pane": ANSWER_IN_PANE}}, ctx.clock.now(),
             ctx.tag_key)
    theirs = poll(ctx, "qna:00000000000c")
    put_item(ctx.db, {**theirs, "asker": {**theirs["asker"], "steward": "nix-steward"}}, ctx.clock.now(), ctx.tag_key)
    run(light.step())
    steps(ctx, light, 3)
    assert clock.sent == ["off"]


def test_the_state_that_stands_is_sent_again_every_fifteen_minutes_with_no_line_of_its_own(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, clock, light = lit_ctx(tmp_path)
    run(light.step())
    assert clock.sent == ["on"]
    lines(caplog)
    steps(ctx, light, int(RESEND_S / STEP_S) - 1)           # 14 minutes 55 seconds on
    assert clock.sent == []
    steps(ctx, light)
    assert clock.sent == ["on"]                             # at the fifteenth minute
    steps(ctx, light, int(RESEND_S / STEP_S) - 1)
    assert clock.sent == []
    steps(ctx, light)
    assert clock.sent == ["on"] and lines(caplog) == []     # and from that one, fifteen minutes again
    answer(ctx)
    steps(ctx, light, 2)
    assert clock.sent == ["off"]
    steps(ctx, light, int(RESEND_S / STEP_S))
    assert clock.sent == ["off"]                            # dark is sent again too: the clock may have come back lit


@pytest.mark.parametrize("failure,code,timed_out,raised", [
    (FAILED, 7, False, {}), (TIMED_OUT, None, True, {}), (UNSTARTED, None, False, {}),
    # a runner that raised is a command that failed like these, with its error's class and never its words (CC-221)
    (NO_THREAD, None, False, {"error": "runtimeerror"}), (RAISED_OS, None, False, {"error": "brokenpipeerror"})])
def test_a_command_that_fails_is_tried_again_after_30_s_then_1_2_4_8_and_every_10_minutes(tmp_path, caplog, failure,
                                                                                         code, timed_out, raised):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, clock, light = lit_ctx(tmp_path, [failure] * 8)
    run(light.step())                                       # `step`, so that nothing a runner raised is caught for it
    assert clock.sent == ["on"]
    said_ = [{"event": "indicator.failed", "state": "on", "code": code, "timed_out": timed_out, "retry_s": 30,
              **raised}]
    assert lines(caplog) == said_
    for wait in (30, 60, 120, 240, 480, 600, 600):
        steps(ctx, light, int(wait / STEP_S) - 1)
        assert clock.sent == [] and lines(caplog) == [], wait      # one reading short of the wait: nothing
        steps(ctx, light)
        assert clock.sent == ["on"], wait
        after = {30: 60, 60: 120, 120: 240, 240: 480}.get(wait, 600)
        assert lines(caplog) == [{**said_[0], "retry_s": after}], wait
    steps(ctx, light, int(600 / STEP_S))                    # the ninth command exits 0
    assert clock.sent == ["on"] and lines(caplog) == [{"event": "indicator.set", "state": "on", "why": "retry"}]
    steps(ctx, light, int(RESEND_S / STEP_S) - 1)
    assert clock.sent == []                                 # the run of failures is over: fifteen minutes from it
    steps(ctx, light)
    assert clock.sent == ["on"]


def test_after_a_command_that_exits_0_the_next_failure_waits_30_s_again(tmp_path):
    ctx, clock, light = lit_ctx(tmp_path, [FAILED, FAILED, TextResult(0, "", False), FAILED])
    run(light.step())
    steps(ctx, light, 6)
    steps(ctx, light, 12)
    assert clock.sent == ["on", "on", "on"]                 # failed, failed 30 s on, passed 60 s after that
    steps(ctx, light, int(RESEND_S / STEP_S))
    assert clock.sent == ["on"]                             # the re-send fails
    steps(ctx, light, 5)
    assert clock.sent == []
    steps(ctx, light)
    assert clock.sent == ["on"]                             # and is tried again 30 s on, not 120


def test_the_retry_sends_what_is_wanted_then_and_never_the_command_that_failed(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, clock, light = lit_ctx(tmp_path, [TextResult(0, "", False), FAILED, FAILED])
    run(light.step())
    answer(ctx)
    steps(ctx, light, 2)
    assert clock.sent == ["on", "off"]                      # lit at the start; the dark that held, which fails
    assert lines(caplog)[-1] == {"event": "indicator.failed", "state": "off", "code": 7, "timed_out": False,
                                 "retry_s": 30}
    poll(ctx, "qna:000000000009")                           # a new row meanwhile, which holds
    steps(ctx, light)
    assert clock.sent == []
    steps(ctx, light)
    assert clock.sent == ["on"]                             # sent at once as a change, 10 s on: it fails too
    assert lines(caplog) == [{"event": "indicator.failed", "state": "on", "code": 7, "timed_out": False,
                              "retry_s": 60}]
    steps(ctx, light, 11)
    assert clock.sent == []
    steps(ctx, light)
    assert clock.sent == ["on"]                             # the retry, a minute after it: the newest, and it exits 0
    assert lines(caplog) == [{"event": "indicator.set", "state": "on", "why": "retry"}]
    steps(ctx, light, 20)
    assert clock.sent == []                                 # `off` is never tried again


def test_a_change_of_one_reading_during_the_wait_changes_nothing_of_the_retry(tmp_path):
    ctx, clock, light = lit_ctx(tmp_path, [FAILED])
    run(light.step())
    assert clock.sent == ["on"]
    answer(ctx)
    steps(ctx, light)                                       # dark for one reading
    poll(ctx, "qna:000000000009")
    steps(ctx, light, 4)
    assert clock.sent == []                                 # 25 s on
    steps(ctx, light)
    assert clock.sent == ["on"]


def test_a_retry_that_comes_due_while_the_inbox_has_emptied_sends_off(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, clock, light = lit_ctx(tmp_path, [FAILED, FAILED])
    run(light.step())
    answer(ctx)
    steps(ctx, light, 2)
    assert clock.sent == ["on", "off"]                      # the change that held is sent at once, and fails
    lines(caplog)
    steps(ctx, light, 11)
    assert clock.sent == []
    steps(ctx, light)
    assert clock.sent == ["off"] and lines(caplog) == [{"event": "indicator.set", "state": "off", "why": "retry"}]


def test_no_line_of_the_log_holds_a_word_of_an_item_or_of_the_command(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, clock, light = lit_ctx(tmp_path, [FAILED])
    stored = get_item(ctx.db, "qna:000000000000")
    run(light.step())
    steps(ctx, light, 6)
    answer(ctx)
    steps(ctx, light, 2)
    said_ = events(caplog)
    assert [e["event"] for e in said_] == ["indicator.failed", "indicator.set", "indicator.set"]
    text = json.dumps(said_)
    for word in (stored["ask"], stored["asker"]["title"], stored["id"], ON[0], OFF[1]):
        assert word and word not in text
    assert {key for e in said_ for key in e} == {"at", "event", "state", "why", "code", "timed_out", "retry_s"}


def test_a_runner_that_raises_at_every_call_is_run_once_a_wait_and_not_once_a_step(tmp_path, caplog, monkeypatch):
    # audit-61's probe of F3: the loop itself, 30 steps of it with no wait of the ladder's over (the fake clock
    # stands), against a runner that raises at each call. It ran the command at every step, 26 times in 0.3 s, and
    # wrote `indicator.step_failed` each time; a returned failure ran it once.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    monkeypatch.setattr(indicator, "STEP_S", 0.001)
    ctx, clock, light = lit_ctx(tmp_path, [NO_THREAD] * 40)
    reads, read = [], light._read

    def counted():
        reads.append(len(reads))
        return read()

    light._read = counted

    async def served():
        stop = asyncio.Event()
        loop = asyncio.create_task(light.run(stop))
        while len(reads) < 30 and not loop.done():
            await asyncio.sleep(0.001)
        assert not loop.done()
        stop.set()
        await asyncio.wait_for(loop, 5)

    run(served())
    assert len(reads) >= 30 and clock.sent == ["on"]
    said_ = events(caplog)
    assert lines(caplog) == [{"event": "indicator.failed", "state": "on", "code": None, "timed_out": False,
                              "retry_s": 30, "error": "runtimeerror"}]
    assert "thread" not in json.dumps(said_) and "Deploy" not in json.dumps(said_)
    ctx.clock.advance(30)                                   # and at the wait's end the loop's next step tries again
    reads.clear()
    run(served())
    assert clock.sent == ["on"]
    assert [(e["event"], e.get("retry_s")) for e in lines(caplog)] == [("indicator.failed", 60)]


def test_a_runner_that_raises_and_then_answers_ends_its_run_of_failures(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, clock, light = lit_ctx(tmp_path, [NO_THREAD, FAILED, NO_THREAD, TextResult(0, "", False), NO_THREAD])
    run(light.turn())
    steps(ctx, light, 6 + 12 + 24)                          # 30, 60 and 120 s on: raised or returned, one run of them
    assert clock.sent == ["on"] * 4
    assert [(e["event"], e.get("retry_s"), e.get("error"), e.get("why")) for e in lines(caplog)] == [
        ("indicator.failed", 30, "runtimeerror", None), ("indicator.failed", 60, None, None),
        ("indicator.failed", 120, "runtimeerror", None), ("indicator.set", None, None, "retry")]
    assert (light._shown, light._failures) == (True, 0)
    steps(ctx, light, int(RESEND_S / STEP_S))               # the re-send raises: unknown again, and 30 s, not 240
    assert clock.sent == ["on"] and light._shown is None
    assert lines(caplog) == [{"event": "indicator.failed", "state": "on", "code": None, "timed_out": False,
                              "retry_s": 30, "error": "runtimeerror"}]
    answer(ctx)                                             # and a change that held is sent at once, as after any
    steps(ctx, light, 2)
    assert clock.sent == ["off"] and lines(caplog) == [{"event": "indicator.set", "state": "off", "why": "change"}]


def turns(ctx, light, n=1):
    """`n` turns of the loop, STEP_S apart on the clock, each after its wait: `steps`, with the loop's own catch."""
    for _ in range(n):
        ctx.clock.advance(STEP_S)
        run(light.turn())


def test_readings_that_keep_failing_are_logged_at_the_first_and_then_once_a_wait_of_the_ladder(tmp_path, caplog):
    # audit-61's F3, its second half: a store that could not be read wrote a line every 5 s, 720 an hour.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, clock, light = lit_ctx(tmp_path)
    run(light.turn())
    assert clock.sent == ["on"] and lines(caplog) == [{"event": "indicator.set", "state": "on", "why": "start"}]
    read, reads = light._read, []

    def unread():
        reads.append(len(reads))
        raise RuntimeError("Deploy now?")

    light._read = unread
    turns(ctx, light)
    failed = {"event": "indicator.step_failed", "error": "runtimeerror"}
    assert lines(caplog) == [{**failed, "failures": 1, "quiet_s": 30}]
    count = 1
    for wait in (30, 60, 120, 240, 480, 600, 600):
        turns(ctx, light, int(wait / STEP_S) - 1)
        assert lines(caplog) == [], wait                    # one reading short of the wait: read each time, and no line
        turns(ctx, light)
        count += int(wait / STEP_S)
        after = {30: 60, 60: 120, 120: 240, 240: 480}.get(wait, 600)
        assert lines(caplog) == [{**failed, "failures": count, "quiet_s": after}], wait
    assert len(reads) == count == 427 and clock.sent == []  # 35 minutes 30 s of readings, 8 lines, and no command
    light._read = read
    turns(ctx, light)
    assert lines(caplog) == [{"event": "indicator.step_recovered", "failures": 427}]
    turns(ctx, light, 5)
    assert lines(caplog) == []                              # said once
    light._read = unread
    turns(ctx, light)
    assert lines(caplog) == [{**failed, "failures": 1, "quiet_s": 30}]     # a new run of them starts the ladder anew
    turns(ctx, light, 5)
    assert lines(caplog) == []
    turns(ctx, light)
    assert lines(caplog) == [{**failed, "failures": 7, "quiet_s": 60}]
    assert "Deploy" not in json.dumps(events(caplog))


def test_a_reading_that_fails_changes_nothing_of_the_light_and_is_no_reading_of_the_hold(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, clock, light = lit_ctx(tmp_path, [FAILED])
    run(light.turn())
    assert clock.sent == ["on"]                             # failed: its retry is due 30 s on
    read = light._read

    def unread():
        raise OSError("disk I/O error")

    light._read = unread
    lines(caplog)
    turns(ctx, light, 8)                                    # 40 s of readings that fail: no retry goes out meanwhile
    assert clock.sent == [] and [(e["event"], e["failures"]) for e in lines(caplog)] == [
        ("indicator.step_failed", 1), ("indicator.step_failed", 7)]
    light._read = read
    turns(ctx, light)                                       # the first reading that is taken: the retry, overdue
    assert clock.sent == ["on"] and lines(caplog) == [{"event": "indicator.set", "state": "on", "why": "retry"},
                                                      {"event": "indicator.step_recovered", "failures": 8}]
    answer(ctx)
    turns(ctx, light)                                       # dark, once
    light._read = unread
    turns(ctx, light, 3)
    light._read = read
    turns(ctx, light)                                       # dark, twice: the readings between were none
    assert clock.sent == ["off"]
    assert [e["event"] for e in lines(caplog)] == ["indicator.step_failed", "indicator.set",
                                                   "indicator.step_recovered"]


class NoException(BaseException):
    """What is raised and is no Exception, as a cancellation is none."""


@pytest.mark.parametrize("left", [asyncio.CancelledError(), NoException()])
def test_what_is_no_exception_is_no_failure_of_a_command_or_of_a_reading_and_leaves_the_loop(tmp_path, caplog, left):
    # The wind-down cancels a loop that is still at work (`server._wind_down`): a cancellation that was taken for a
    # failure would be logged, waited on, and the loop would go on past its own cancelling.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, clock, light = lit_ctx(tmp_path / "command", [left])
    with pytest.raises(type(left)):
        run(light.turn())
    assert clock.sent == ["on"] and lines(caplog) == [] and (light._failures, light._raised) == (0, 0)

    def unread():
        raise left

    ctx, clock, light = lit_ctx(tmp_path / "reading")
    light._read = unread
    with pytest.raises(type(left)):
        run(light.turn())
    assert clock.sent == [] and lines(caplog) == [] and (light._failures, light._raised) == (0, 0)


def test_a_step_that_cannot_read_the_store_is_logged_and_the_loop_goes_on_until_the_stop(tmp_path, caplog, monkeypatch):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    monkeypatch.setattr(indicator, "STEP_S", 0.01)
    ctx, clock, light = lit_ctx(tmp_path)
    reads = []

    def read():
        reads.append(len(reads))
        if len(reads) == 2:
            raise RuntimeError("a word of an item")
        return len(reads) < 5

    light._read = read

    async def served():
        stop = asyncio.Event()
        loop = asyncio.create_task(light.run(stop))
        while len(reads) < 8 and not loop.done():
            await asyncio.sleep(0.005)
        assert not loop.done()                              # a loop that ended before the stop would end the serving
        stop.set()
        await asyncio.wait_for(loop, 5)

    run(served())
    assert clock.sent == ["on", "off"]                      # lit at once; dark at the second dark reading in a row
    assert lines(caplog) == [{"event": "indicator.set", "state": "on", "why": "start"},
                             {"event": "indicator.step_failed", "error": "runtimeerror", "failures": 1, "quiet_s": 30},
                             {"event": "indicator.step_recovered", "failures": 1},
                             {"event": "indicator.set", "state": "off", "why": "change"}]


def test_the_loop_takes_its_first_reading_at_once_and_ends_at_a_stop_set_before_it(tmp_path):
    ctx, clock, light = lit_ctx(tmp_path)

    async def served(stopped):
        stop = asyncio.Event()
        if stopped:
            stop.set()
        loop = asyncio.create_task(light.run(stop))
        await asyncio.sleep(0.05)                           # far short of STEP_S
        stop.set()
        await asyncio.wait_for(loop, 5)

    run(served(False))
    assert clock.sent == ["on"]
    run(served(True))
    assert clock.sent == []


def test_the_command_is_run_as_written_with_no_shell_through_the_real_runner(tmp_path, caplog):
    # The one test with a real child: this Python, which writes its arguments to a file. Never John's script.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    out = tmp_path / "seen.json"
    program = "import json, sys; json.dump(sys.argv[1:], open(sys.argv[1], 'w')); sys.exit(sys.argv[2] == 'fail')"
    words = ["$HOME; echo no > " + str(tmp_path / "shell"), "`id`", "a b", "*"]
    ctx = with_config(make_ctx(tmp_path / "state"), indicator=IndicatorConfig(
        on=(sys.executable, "-c", program, str(out), "on", *words), off=(sys.executable, "-c", program, str(out), "fail")))
    ctx.run_text = run_text
    light = Indicator(ctx)
    poll(ctx)
    run(light.step())
    assert json.loads(out.read_text()) == [str(out), "on", *words] and not (tmp_path / "shell").exists()
    answer(ctx, "qna:2b3b5c56de32")
    steps(ctx, light, 2)
    assert json.loads(out.read_text()) == [str(out), "fail"]
    said_ = [{k: v for k, v in e.items() if k != "at"} for e in events(caplog)]
    assert [(e["event"], e.get("argv0"), e.get("code")) for e in said_ if e["event"].startswith("run.")] == [
        ("run.done", {"len": len(sys.executable), "sha256": said_[0]["argv0"]["sha256"]}, 0),
        ("run.done", {"len": len(sys.executable), "sha256": said_[0]["argv0"]["sha256"]}, 1)]
    assert [e for e in said_ if e["event"].startswith("indicator.")] == [
        {"event": "indicator.set", "state": "on", "why": "start"},
        {"event": "indicator.failed", "state": "off", "code": 1, "timed_out": False, "retry_s": 30}]


# Nothing runs without the keys.

def loop_names(ctx):
    loops = server._loops(ctx, asyncio.Event(), None)
    for loop in loops.values():
        loop.close()                                        # never awaited: closed, so that none warns
    return set(loops)


def dev_cfg(tmp_path, extra=""):
    tmp_path.mkdir(parents=True, exist_ok=True)
    (tmp_path / "gateway.toml").write_text(f'conductor_dir = {json.dumps(str(tmp_path / "c"))}\n' + extra)
    return load_config("dev", state_dir=tmp_path)


def test_with_neither_key_there_is_no_loop_and_no_indicator_and_nothing_runs(tmp_path):
    ctx = server.build_context(dev_cfg(tmp_path / "none"))
    try:
        assert ctx.cfg.indicator is None and "indicator" not in loop_names(ctx)
        with pytest.raises(ValueError, match="^no indicator is configured$"):
            Indicator(ctx)
    finally:
        ctx.db.close()
    both = f"indicator_on = {json.dumps(list(ON))}\nindicator_off = {json.dumps(list(OFF))}\n"
    ctx = server.build_context(dev_cfg(tmp_path / "both", both))
    try:
        assert ctx.cfg.indicator == IndicatorConfig(on=ON, off=OFF)
        assert loop_names(ctx) - loop_names(with_config(ctx, indicator=None)) == {"indicator"}
    finally:
        ctx.db.close()


def test_the_module_reads_the_store_and_runs_the_contexts_runner_and_nothing_else():
    source = Path(indicator.__file__).read_text(encoding="utf-8")
    assert re.findall(r"^(?:from|import) .*$", source, flags=re.MULTILINE) == [
        "import asyncio", "from agent_inbox.context import Context", "from agent_inbox.lifecycle import inbox_badge",
        "from agent_inbox.logrule import log_event", "from agent_inbox.store import open_items"]
    assert source.count("run_text(") == 1 and "subprocess" not in source
