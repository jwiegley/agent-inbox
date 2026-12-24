# gateway/tests/test_pi_agent_dir.py
"""The agent directory that a case gives a real Pi (CC-186): never one that Pi would open its intro in.

Pi 1.9.1 plays a full-screen intro at its first interactive start in an agent directory whose settings do not say
`radiusIntroShown`. It does not end by itself; the keys typed into it are swallowed, and Enter leaves the session
at a sign-in selector. Every live case and the recorder make a new agent directory for their Pi, so each met the
intro and failed at its first prompt. They now take the directory from one place (`tests.livebuilds.pi_agent_dir`),
which says in its settings that the intro was shown, and this file holds them to that with no real program: a
case that starts a Pi in a made-up agent directory of its own making fails here."""
import json
import re
from pathlib import Path

from tests.livebuilds import PI_SETTINGS, pi_agent_dir

TESTS = Path(__file__).resolve().parent
NAME = "PI_CODING_AGENT" + "_DIR"  # the variable that names a Pi's agent directory, spelt so that this file holds none
GIVEN = re.compile(re.escape(f'"{NAME}": pi_agent_dir('))
# The four panes, the two recorders, and the browser and SSH broker fixtures start a real Pi.
STARTERS = {"test_held_live.py", "test_warden_live.py", "test_goal_live.py", "test_goal_dialogs_live.py",
            "fixtures/record_pi_tall_box.py", "fixtures/record_pi_editor.py", "fixtures/question_ssh.py",
            "question_fleet.py"}


def test_the_settings_say_that_the_intro_was_shown():
    assert PI_SETTINGS == {"radiusIntroShown": True}  # the key that Pi 1.9.1's settings manager reads, and no other


def test_a_made_up_agent_directory_holds_the_settings_before_any_pi_starts_in_it(tmp_path):
    made = pi_agent_dir(tmp_path / "pi" / "agent")
    assert made == str(tmp_path / "pi" / "agent") and isinstance(made, str)
    assert json.loads((tmp_path / "pi" / "agent" / "settings.json").read_text()) == {"radiusIntroShown": True}


def test_a_directory_made_already_is_taken_and_what_its_settings_held_is_kept(tmp_path):
    agent = tmp_path / "agent"
    agent.mkdir()
    (agent / "ask-user.json").write_text('{"allowComment": true}')
    (agent / "settings.json").write_text(json.dumps({"tuiMode": "inline", "radiusIntroShown": False}))
    assert pi_agent_dir(agent) == str(agent)
    assert json.loads((agent / "settings.json").read_text()) == {"tuiMode": "inline", "radiusIntroShown": True}
    assert (agent / "ask-user.json").read_text() == '{"allowComment": true}'
    assert pi_agent_dir(agent) == str(agent)  # and again changes nothing
    assert json.loads((agent / "settings.json").read_text()) == {"tuiMode": "inline", "radiusIntroShown": True}


def test_every_file_that_names_a_pis_agent_directory_takes_it_from_the_one_place():
    named = {}
    for path in sorted(TESTS.rglob("*.py")):
        text = path.read_text(encoding="utf-8")
        if NAME in text:
            named[str(path.relative_to(TESTS))] = (text.count(NAME), len(GIVEN.findall(text)))
    assert set(named) == STARTERS | {"livebuilds.py"}, "the files that name a Pi's agent directory"
    own = {file: counts for file, counts in named.items() if file != "livebuilds.py"}
    assert own == dict.fromkeys(STARTERS, (1, 1)), "each names it once, and gives it by pi_agent_dir alone"
