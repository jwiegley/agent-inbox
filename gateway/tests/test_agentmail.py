# gateway/tests/test_agentmail.py
# The topics and hera's mail pause (C3.7, C10.1): agent-mail's two command lines, their parsers and the reader.
import dataclasses
import pytest
from agent_inbox.config import DEV_AGENT_MAIL
from agent_inbox.context import Context
from agent_inbox.readers import agentmail
from agent_inbox.readers.agentmail import CUT_MARKER, Channel, MailReader, argv, parse_channels, parse_doctor
from agent_inbox.readers.run import TextResult, run_text
from tests.helpers import CTX_NOW, fake_text_runner, make_ctx, run

TEXT = """agent-mail: 3 channel(s)
+fleet: Fleet-wide notices; every host reads them; 3 post(s) in 7 days; last post 20261111T170244Z; subscribers listed: none
+nix-config (you, wake, write) (pinned): nix-config changes, pins and host rollouts; 12 post(s) in 7 days; last post 20261112T184803.250000Z; subscribers listed: ares-1, nix-1, nix-steward
+odd: a purpose; 9 post(s) in 7 days; last post none; subscribers listed: x: and more; 0 post(s) in 7 days; last post none; subscribers listed: none
known sessions (approximate; member records are written by peers): nix-1 on hera, checked 20261112T221000Z
bound name none; host hera; watch backend poll; mailbox on NFS: no (apfs)
"""

def test_channels_are_read_from_the_right():                                    # Review Focus 1
    assert parse_channels(TEXT) == ([
        Channel("fleet", "Fleet-wide notices; every host reads them", 3, 1794416564.0, ()),
        Channel("nix-config", "nix-config changes, pins and host rollouts", 12, 1794509283.25, ("ares-1", "nix-1", "nix-steward")),
        Channel("odd", "a purpose; 9 post(s) in 7 days; last post none; subscribers listed: x: and more", 0, None, ())], False)

def test_the_cut_marker_sets_truncated_and_excuses_the_count():
    text = ("agent-mail: 60 channel(s)\n+fleet: notices; 3 post(s) in 7 days; last post none; subscribers listed: none\n"
            + CUT_MARKER + "\nbound name none; host hera; watch backend poll; mailbox on NFS: not checked\n")
    assert parse_channels(text) == ([Channel("fleet", "notices", 3, None, ())], True)

LINE = "+fleet: n; 0 post(s) in 7 days; last post none; subscribers listed: none\n"

@pytest.mark.parametrize("text", [
    "", LINE, "agent-mail (bound name nix@hera): 1 channel(s)\n" + LINE,
    "agent-mail: 2 channel(s)\n" + LINE,                                         # a count other than the first line's
    "agent-mail: 1 channel(s)\n" + LINE.replace(" post(s) in 7 days", " posts"),
    "agent-mail: 1 channel(s)\n" + LINE.replace("post none", "post yesterday"),
    "agent-mail: 1 channel(s)\n" + LINE.replace("+fleet:", "+Fleet:"),
    "agent-mail: 1 channel(s)\n" + LINE.replace("+fleet:", "+fleet"),
    "agent-mail: 1 channel(s)\n" + LINE.replace("0 post(s)", "x post(s)"),
    "agent-mail: 1 channel(s)\n" + LINE.replace("; subscribers listed: none", "")])
def test_text_out_of_form_is_a_value_error(text):
    with pytest.raises(ValueError):
        parse_channels(text)

@pytest.mark.parametrize("text,paused", [
    ("agent-mail doctor: 0 finding(s)\nmailbox: /Users/johnw/Mailbox\npaused: no\nconfig: x (read)\n", False),
    ("agent-mail doctor: 2 finding(s)\nfinding: stale lock\nfinding: paused: ~/x exists, so this host sends nothing and "
     "rings no doorbell\n", True),
    ("agent-mail doctor: 1 finding(s)\nfinding: stale lock\n", None), ("", None), ("paused: nope\n", None)])
def test_doctor_reads_its_paused_line(text, paused):
    assert parse_doctor(text) is paused

def test_the_two_command_lines_and_no_other(tmp_path):
    ctx = make_ctx(tmp_path); calls = []
    ctx.run_text = fake_text_runner({"channels": TEXT, "doctor": TextResult(1, "finding: paused: p exists, so this host "
                                                                           "sends nothing and rings no doorbell\n", False)}, calls)
    mail = MailReader(ctx)
    run(mail.refresh_channels()); run(mail.refresh_doctor())
    assert calls == [(["agent-mail", "channels"], 15, None), (["agent-mail", "doctor"], 15, None)]
    assert (len(mail.channels()), mail.truncated(), mail.paused(), mail.channels_at(), mail.doctor_at()) == (3, False, True, CTX_NOW, CTX_NOW)
    for call in ("pending", "signals", "probe", "channels nix", "doctor nix", "send", ""):
        with pytest.raises(ValueError):
            argv(ctx.cfg, call)

@pytest.mark.parametrize("bad", [
    TextResult(2, "usage", False), TextResult(None, None, True), TextResult(None, None, False), TextResult(0, None, False),
    TextResult(0, TEXT.replace("3 channel(s)", "4 channel(s)"), False),
    TextResult(0, TEXT.replace("; last post 20261111T170244Z", ""), False)])
def test_a_failed_read_keeps_the_last_topics_and_says_unreadable(tmp_path, bad):   # Review Focus 1
    ctx = make_ctx(tmp_path); replies = {"channels": TEXT}
    ctx.run_text = fake_text_runner(replies, []); mail = MailReader(ctx)
    assert (mail.channels(), mail.channels_at(), mail.channels_status(CTX_NOW)) == ([], None, "unreadable")
    run(mail.refresh_channels()); kept = mail.channels()
    assert len(kept) == 3 and mail.channels_status(CTX_NOW) == "ok"
    ctx.clock.advance(60); replies["channels"] = bad; run(mail.refresh_channels())
    assert (mail.channels(), mail.channels_at(), mail.channels_status(ctx.clock.now())) == (kept, CTX_NOW, "unreadable")
    replies["channels"] = TEXT; run(mail.refresh_channels())
    assert mail.channels_status(ctx.clock.now()) == "ok" and mail.channels_status(ctx.clock.now() + 180.5) == "stale"

def test_doctor_reads_exit_0_and_1_and_keeps_its_mark_through_a_failure(tmp_path):
    ctx = make_ctx(tmp_path); replies = {"doctor": "paused: no\n"}
    ctx.run_text = fake_text_runner(replies, []); mail = MailReader(ctx)
    assert (mail.paused(), mail.doctor_status(CTX_NOW)) == (None, "unreadable")
    run(mail.refresh_doctor()); assert (mail.paused(), mail.doctor_status(CTX_NOW)) == (False, "ok")
    replies["doctor"] = TextResult(1, "finding: paused: p exists, so this host sends nothing and rings no doorbell\n", False)
    run(mail.refresh_doctor()); assert mail.paused() is True
    for bad in (TextResult(2, "paused: no\n", False), TextResult(1, "finding: stale lock\n", False), TextResult(None, None, True)):
        replies["doctor"] = bad; run(mail.refresh_doctor())
        assert (mail.paused(), mail.doctor_at(), mail.doctor_status(CTX_NOW)) == (True, CTX_NOW, "unreadable")
    replies["doctor"] = "paused: no\n"; run(mail.refresh_doctor())
    assert (mail.doctor_status(CTX_NOW + 900), mail.doctor_status(CTX_NOW + 900.5)) == ("ok", "stale")


# Everything below goes beyond the brief's own tests: what its Interfaces and its Step 3 state and those do not test.

def test_the_constants_are_c37s_and_c101s():
    assert (agentmail.CHANNELS_PERIOD_S, agentmail.DOCTOR_PERIOD_S, agentmail.TIMEOUT_S) == (60, 300, 15)
    assert (agentmail.CHANNELS_STALE_S, agentmail.DOCTOR_STALE_S) == (180, 900)
    assert (CUT_MARKER, agentmail.CALLS) == ("[... the rest is cut at 8 KB]", ("channels", "doctor"))
    with pytest.raises(dataclasses.FrozenInstanceError):
        Channel("fleet", "n", 0, None, ()).name = "other"

def test_argv_is_the_configurations_agent_mail_and_the_one_word(tmp_path):
    cfg = dataclasses.replace(make_ctx(tmp_path).cfg, agent_mail="/opt/bin/agent-mail")
    assert [argv(cfg, call) for call in agentmail.CALLS] == [["/opt/bin/agent-mail", "channels"],
                                                             ["/opt/bin/agent-mail", "doctor"]]
    for call in ("--help", "channels\n", " doctor", "CHANNELS", "watch", "receive", "subscribe"):
        with pytest.raises(ValueError):
            argv(cfg, call)

@pytest.mark.parametrize("head,name", [
    ("+a", "a"), ("+a.b-c (you, quiet)", "a.b-c"), ("+nix (you, quiet, write)", "nix"), ("+nix (you, wake) (pinned)", "nix"),
    ("+" + "a" * 64, "a" * 64)])
def test_a_channels_marks_are_passed_over(head, name):
    text = f"agent-mail: 1 channel(s)\n{head}: (pinned): a purpose: with colons; 7 post(s) in 7 days; last post none; " \
           "subscribers listed: one\n"
    assert parse_channels(text) == ([Channel(name, "(pinned): a purpose: with colons", 7, None, ("one",))], False)

@pytest.mark.parametrize("line", [
    LINE.replace("+fleet:", "+fleet (pinned) (you, wake):"),      # the marks in the other order
    LINE.replace("+fleet:", "+fleet (you, loud):"), LINE.replace("+fleet:", "+fleet (you, wake, write, more):"),
    LINE.replace("+fleet:", "+fleet (archived):"), LINE.replace("+fleet:", "+a--b:"), LINE.replace("+fleet:", "+a-:"),
    LINE.replace("+fleet:", "+" + "a" * 65 + ":"), LINE.replace("+fleet:", "+:"), LINE.replace("+fleet: ", "+fleet:"),
    LINE.replace("0 post(s)", " post(s)"), LINE.replace("0 post(s)", "-1 post(s)"), LINE.replace("0 post(s)", "1.5 post(s)"),
    LINE.replace("0 post(s)", "٣ post(s)"),                  # a digit that is not ASCII's
    LINE.replace("post none", "post 20261311T170244Z"),           # no thirteenth month
    LINE.replace("post none", "post 2026-11-11T17:02:44Z"), LINE.replace("post none", "post None"),
    LINE.replace("post none", "post "), LINE.replace("; last post none", ""),
    LINE.replace("listed: none", "listed: "), LINE.replace("listed: none", "listed: a, , b"),
    LINE.replace("listed: none", "listed: a, b, "), LINE.replace("; ", ";")])
def test_a_channel_line_out_of_form_fails_the_whole_read(line):
    good = "+ok: n; 1 post(s) in 7 days; last post none; subscribers listed: none\n"
    with pytest.raises(ValueError):
        parse_channels("agent-mail: 2 channel(s)\n" + good + line)
    with pytest.raises(ValueError):                                # the cut marker excuses the count, never a line
        parse_channels("agent-mail: 9 channel(s)\n" + good + line + CUT_MARKER + "\n")

# A stamp in the stamp's form, of a date that exists, which C0.3 cannot carry (`clock.carried`): the channel has no
# last post, and the read is a good one (R1 of the dashboard's residual round). A date that does not exist is above.
@pytest.mark.parametrize("stamp", ["99990101T000000Z", "99991231T235959Z", "19691231T235959Z", "19691231T235959.999999Z",
                                   "00010101T000000Z"])
def test_a_last_post_stamp_that_c0_3_cannot_carry_is_no_last_post_and_fails_no_read(tmp_path, stamp):
    text = TEXT.replace("20261111T170244Z", stamp); whole = parse_channels(TEXT)[0]
    assert parse_channels(text) == ([dataclasses.replace(whole[0], last_post=None), *whole[1:]], False)
    ctx = make_ctx(tmp_path); ctx.run_text = fake_text_runner({"channels": text}, []); mail = MailReader(ctx)
    run(mail.refresh_channels())
    assert mail.channels_status(CTX_NOW) == "ok" and [one.last_post for one in mail.channels()] == [None, 1794509283.25, None]

def test_the_first_and_the_last_stamps_carried_are_a_channels_last_post():
    for stamp, seconds in (("19700101T000000Z", 0.0), ("99981231T235959Z", 253370764799.0)):
        assert parse_channels(TEXT.replace("20261111T170244Z", stamp))[0][0].last_post == seconds

@pytest.mark.parametrize("first", [
    "agent-mail: one channel(s)", "agent-mail: 1 channel", "agent-mail: 1 channel(s) ", " agent-mail: 1 channel(s)",
    "agent-mail:  1 channel(s)", "agent-mail: -1 channel(s)", "agent-mail: ١ channel(s)", "agent-mail: 1 channels",
    "Agent-mail: 1 channel(s)", "agent-mail doctor: 0 finding(s)"])
def test_a_first_line_out_of_form_is_a_value_error(first):
    with pytest.raises(ValueError):
        parse_channels(first + "\n" + LINE)

def test_no_channels_and_lines_that_are_no_channels():
    tail = "known sessions (approximate; member records are written by peers): none\n" \
           "bound name none; host hera; watch backend poll; mailbox on NFS: not checked\n"
    assert parse_channels("agent-mail: 0 channel(s)\n" + tail) == ([], False)
    assert parse_channels("agent-mail: 0 channel(s)") == ([], False)
    assert parse_channels("agent-mail: 0 channel(s)\n" + CUT_MARKER + "\n" + tail) == ([], True)
    # the marker is a line of its own: a line that holds more than it, or a purpose that quotes it, marks nothing
    quoted = LINE.replace(": n;", f": {CUT_MARKER};")
    assert parse_channels("agent-mail: 1 channel(s)\n" + quoted + " " + CUT_MARKER + "\n" + tail) == (
        [Channel("fleet", CUT_MARKER, 0, None, ())], False)
    with pytest.raises(ValueError):                                # more channel lines than the first line counts
        parse_channels("agent-mail: 0 channel(s)\n" + LINE + tail)

def test_doctor_reads_whole_lines_and_refuses_both_at_once():
    finding = "finding: paused: p exists, so this host sends nothing and rings no doorbell"
    assert parse_doctor("paused: no") is False and parse_doctor(finding) is True
    for neither in (" paused: no\n", "paused: no \n", "paused: no, really\n", "Paused: no\n", "x paused: no\n",
                    "finding: paused:\n", " " + finding + "\n", "a finding: paused: p\n", "finding:  paused: p\n",
                    "paused: no\n" + finding + "\n", finding + "\npaused: no\n"):
        assert parse_doctor(neither) is None

def test_the_reader_runs_the_contexts_runner_as_it_stands_at_each_call(tmp_path):
    ctx = make_ctx(tmp_path); mail = MailReader(ctx)
    with pytest.raises(KeyError):                                  # make_ctx's runner refuses every program
        run(mail.refresh_channels())
    with pytest.raises(KeyError):
        run(mail.refresh_doctor())
    first, second = [], []
    ctx.run_text = fake_text_runner({"channels": TEXT}, first); run(mail.refresh_channels())
    ctx.run_text = fake_text_runner({"doctor": "paused: no\n"}, second); run(mail.refresh_doctor())
    assert ([call[0][1] for call in first], [call[0][1] for call in second]) == (["channels"], ["doctor"])
    assert Context.run_text is run_text                            # the real runner, where nothing replaces it

def test_text_in_form_from_a_run_that_did_not_exit_as_its_call_does_is_a_failed_read(tmp_path):
    ctx = make_ctx(tmp_path); replies = {"channels": TEXT, "doctor": "paused: no\n"}
    ctx.run_text = fake_text_runner(replies, []); mail = MailReader(ctx)
    for code in (1, 2, -9):                                        # `channels` is read at exit 0 alone
        replies["channels"] = TextResult(code, TEXT, False); run(mail.refresh_channels())
        assert (mail.channels(), mail.channels_at(), mail.channels_status(CTX_NOW)) == ([], None, "unreadable")
    for code in (2, -9):                                           # `doctor` at 0 and 1
        replies["doctor"] = TextResult(code, "paused: no\n", False); run(mail.refresh_doctor())
        assert (mail.paused(), mail.doctor_at(), mail.doctor_status(CTX_NOW)) == (None, None, "unreadable")

def test_a_runner_that_raises_is_a_failed_read_and_its_error_goes_on(tmp_path):
    ctx = make_ctx(tmp_path); replies = {"channels": TEXT, "doctor": "paused: no\n"}
    ctx.run_text = fake_text_runner(replies, []); mail = MailReader(ctx)
    run(mail.refresh_channels()); run(mail.refresh_doctor())
    kept = mail.channels()
    async def boom(argv, **kw):
        raise RuntimeError("boom")
    ctx.run_text = boom
    for refresh in (mail.refresh_channels, mail.refresh_doctor):
        with pytest.raises(RuntimeError):
            run(refresh())
    assert (mail.channels(), mail.channels_at(), mail.channels_status(CTX_NOW)) == (kept, CTX_NOW, "unreadable")
    assert (mail.paused(), mail.doctor_at(), mail.doctor_status(CTX_NOW)) == (False, CTX_NOW, "unreadable")

def test_a_good_read_takes_the_place_of_the_last_and_gives_out_copies(tmp_path):
    ctx = make_ctx(tmp_path); replies = {"channels": TEXT}
    ctx.run_text = fake_text_runner(replies, []); mail = MailReader(ctx)
    run(mail.refresh_channels())
    mail.channels().clear()                                        # the caller's list, not the reader's
    assert [c.name for c in mail.channels()] == ["fleet", "nix-config", "odd"]
    ctx.clock.advance(60)
    replies["channels"] = ("agent-mail: 60 channel(s)\n+fleet: notices; 4 post(s) in 7 days; last post none; "
                           "subscribers listed: none\n" + CUT_MARKER + "\n")
    run(mail.refresh_channels())
    assert (mail.channels(), mail.truncated(), mail.channels_at()) == (
        [Channel("fleet", "notices", 4, None, ())], True, CTX_NOW + 60)
    replies["channels"] = "agent-mail: 0 channel(s)\n"             # a good read of no channels is no failed read
    run(mail.refresh_channels())
    assert (mail.channels(), mail.truncated(), mail.channels_status(CTX_NOW + 60)) == ([], False, "ok")

def test_development_runs_the_stand_in_with_the_fixture_fleets_tmux(tmp_path):
    ctx = make_ctx(tmp_path, "dev"); calls = []
    ctx.run_text = fake_text_runner({"channels": TEXT, "doctor": "paused: no\n"}, calls)
    mail = MailReader(ctx)
    run(mail.refresh_channels()); run(mail.refresh_doctor())
    env = {"TMUX_TMPDIR": str(tmp_path / "tmux"), "TMUX": ""}
    assert calls == [([str(DEV_AGENT_MAIL), "channels"], 15, env), ([str(DEV_AGENT_MAIL), "doctor"], 15, env)]

def test_the_fake_text_runner_answers_by_the_call_alone():
    calls = []; fake = fake_text_runner({"channels": "text", "doctor": TextResult(None, None, True)}, calls)
    assert run(fake(["agent-mail", "channels"], timeout=15)) == TextResult(0, "text", False)
    assert run(fake(["x", "doctor"], timeout=3, env={"A": "b"})) == TextResult(None, None, True)
    assert calls == [(["agent-mail", "channels"], 15, None), (["x", "doctor"], 3, {"A": "b"})]
    for unanswered in (["agent-mail", "pending"], ["agent-mail"], ["channels"]):
        with pytest.raises(KeyError):
            run(fake(unanswered, timeout=15))
