"""Run by hand, at 29542d0 only, and never collected with the suite, whose files are named `test_*.py`.

The recording run of `fixtures/notifier_replay_beyond.json`, for a scratch copy of the tree at 29542d0, the commit
the web notifications branch began from: the replay module of the fix wave, `tests/test_notifier_replay.py`, and the
recorded file `notifier_replay.json` are copied in (29542d0 has neither), this file is copied into that tree's
`gateway/tests` as `test_zz_record_beyond.py`, and it is run there with pytest, BEYOND_OUT naming the file to write.
The steps, and what to do when a record that is not the notifier's changes, are in that module's docstring."""
import json
import os
from pathlib import Path

from tests import test_notifier_replay as R

PUSH = ("push_subscriptions", "push_queue", "push_cards")


def test_record_the_second_reading_at_the_base(tmp_path, monkeypatch, caplog):
    assert not Path(R.__file__).parents[1].joinpath("agent_inbox", "notify", "carriers.py").exists()   # the base
    monkeypatch.setattr(R, "PUSH", ())                      # 29542d0 has no table of web push for `seen` to count
    marks, rest = R.replay_whole(tmp_path / "a", monkeypatch, caplog)
    assert (marks, rest) == R.replay_whole(tmp_path / "b", monkeypatch, caplog)
    golden = json.loads(R.GOLDEN.read_text(encoding="ascii"))
    assert {act: {**mark, "push": dict.fromkeys(PUSH, 0)} for act, mark in marks.items()} == golden
    Path(os.environ["BEYOND_OUT"]).write_text(json.dumps(rest, indent=1, sort_keys=True) + "\n", encoding="ascii")
