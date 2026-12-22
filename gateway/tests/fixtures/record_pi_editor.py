"""Makes `pi_editor.json` (CC-235): what a real Pi draws of its own editor, at rest and at work, and what stands in its
place or over it while a dialog does, each screen with the place of the terminal's cursor. Run by hand and never by the
suite, with the `pi` of each version that is to be recorded:

    cd gateway && env -u TMUX .venv/bin/python -B tests/fixtures/record_pi_editor.py OUT.json PI [PI ...]

The extensions are the ones that the running system installs (`tests.livebuilds`): pi-ask-user, pi-warden with its judge
off, pi-goal-x and pi-idle-check; and one of this script's own (SHELF), which draws made-up lines under the editor as
pi-subagents and pi-dynamic-workflows do. The model is the scripted provider of `goal_state_faux.ts`: no model, no
network. Each Pi runs in a tmux session on a server of this script's own (the socket `editor-record` under a directory
that the script makes beside OUT.json and removes), with a made-up HOME and agent directory, whose settings of the
screen are the ones that John's machines install (SETTINGS), but where a run says otherwise. Every word on the screens
is this file's own; the foot's line that names the scratch directory is replaced (PROJ)."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1]))
from tests.livebuilds import live_build, pi_agent_dir, version_of  # noqa: E402

NAME, SOCKET = "agentdeck_editor_1a2b3c4d", "editor-record"
PROJ = "/Users/dev/scratch/proj"
AT = "#{pane_in_mode} #{pane_dead} #{pane_id} #{cursor_x}.#{cursor_y}"  # `executors.native.FLAGS`
SETTINGS = {"editorPaddingX": 1, "outputPad": 1, "quietStartup": True}
SHELF = """import { existsSync, readFileSync } from "node:fs";
export default function (pi: any) {
  pi.on("session_start", (_event: any, ctx: any) => {
    const timer = setInterval(() => {
      const said = existsSync(process.env.SHELF!) ? readFileSync(process.env.SHELF!, "utf8") : "";
      const lines = said.split("\\n").filter(Boolean);
      ctx.ui.setWidget("shelf", lines.length ? () => ({ render: () => lines, invalidate() {} }) : undefined,
        { placement: "belowEditor" });
    }, 300);
    timer.unref?.();
  });
}
"""
UNDER = ["  2 active agents \u00b7 Async runs 2/4 \u00b7 41.0k tokens", "Workflows running (1):",
         "  \u25c6 tidy-the-notes  1/3 agents \u00b7 check", "  /workflows \u2014 open navigator"]
LINE = "Please also check the second page; it's `odd`, says \"q\""
LINES = "First the index.\nThen the notes:\n\n  two in, the last page"
ODD = ("It\u2019s done \u2764\ufe0f \u2705 \u2014 \u26a0\ufe0f 1\ufe0f\u20e3 \U0001f44d\U0001f3fd "
       "\U0001f1fa\U0001f1f8 \u201ccafe\u0301\u201d \u0633\u0644\u0627\u0645 \u6f22\u5b57 \U0001f680")
LONG = "\n".join(f"Point {n}: the scratch index is read by every tick and written by the sweeper alone, so its store "
                 "decides how long a tick waits." for n in range(1, 8))  # seven lines, 14 on a screen of 100 columns
MANY = "\n".join(f"line {n}" for n in range(1, 15))
WIDE = "The scratch index is read by every tick. " * 30
ASK = {"question": "Which page first?", "options": [{"title": "Index"}, {"title": "Notes"}]}
TASKS = {"tasks": [{"id": "t1", "title": "Write the index page"}, {"id": "t2", "title": "Run the fixture's checks"}]}
PAUSE = {"call": {"name": "update_goal", "args": {"status": "paused", "reason": "The script is out of steps."}}}


def bash(command: str) -> dict:
    return {"call": {"name": "bash", "args": {"command": command}}}


def call(name: str, args: dict) -> dict:
    return {"call": {"name": name, "args": args}}


# One Pi each: its extensions, its pane, the settings over SETTINGS, files of its agent directory, and its steps. `ask`
# arms the scripted model and enters a line; `paste` pastes as the gateway does; `shot` keeps the screen.
IDLE_SOON = {"pi-idle-check.json": json.dumps({"contextThreshold": 1, "idleThresholdMinutes": 1})}
BOXED = {"pi-goal-x-settings.json": json.dumps({"dashboard": {"style": "box"}})}
PANES = [
    (("ask", "warden", "goal", "shelf"), (100, 30), {}, {}, [
        ("shot", "rest", "at rest, before anything was said"),
        ("ask", "Do the scripted step.", bash("echo working; sleep 60")), ("wait", 3),
        ("shot", "work", "a command at work, the editor empty"),
        ("type", "a draft of his"), ("shot", "draft", "a draft typed while it works"), ("key", "C-c"), ("wait", 1),
        ("paste", LINE), ("shot", "line", "one line pasted"), ("key", "C-c"), ("wait", 1),
        ("paste", ODD), ("shot", "odd", "emoji of two code points and more, letters of other scripts, an accent apart"),
        ("key", "C-c"), ("wait", 1),
        ("paste", LINES), ("shot", "lines", "four lines pasted, one of them empty"), ("key", "C-c"), ("wait", 1),
        ("paste", LONG), ("shot", "scrolled", "a text of more lines than the editor shows: its end"),
        ("key", "C-c"), ("wait", 1),
        ("paste", MANY), ("shot", "marked-lines", "fourteen lines pasted: Pi shows a mark in their place"),
        ("key", "C-c"), ("wait", 1),
        ("paste", WIDE), ("shot", "marked-characters", "more than 1,000 characters pasted: a mark too"),
        ("key", "C-c"), ("wait", 1),
        ("key", "C-j"), ("key", "C-j"), ("shot", "blank-lines", "a draft of empty lines alone"), ("key", "C-c"),
        ("wait", 1),
        ("type", "/goal-"), ("wait", 1), ("key", "C-u"),
        ("shot", "menu", "the menu of commands still open under the editor, which was emptied by ctrl+u"),
        ("key", "C-c"), ("wait", 1),
        ("under", UNDER), ("wait", 1), ("shot", "widgets", "the lines of two extensions under the editor"),
        ("under", []), ("wait", 1),
        ("paste", LINE), ("key", "Enter"), ("shot", "queued", "a line entered while it works: queued over the editor"),
        ("key", "Escape"), ("wait", 3), ("key", "C-c"), ("wait", 1),
        ("ask", "Do the held step.", bash("git clean -fd")), ("wait", 3),
        ("shot", "warden", "pi-warden's dialog in the editor's place"), ("key", "Escape"), ("wait", 2),
        ("ask", "Ask me.", call("ask_user", ASK)), ("wait", 3),
        ("shot", "ask", "pi-ask-user's box in the editor's place"), ("key", "Escape"), ("wait", 2),
        ("ask", "Ask me over it.", call("ask_user", {**ASK, "displayMode": "overlay"})), ("wait", 3),
        ("shot", "ask-overlay", "pi-ask-user's box over the transcript, the editor drawn under it, empty"),
        ("key", "Escape"), ("wait", 2),
        ("ask", "Ask me for a word.", call("ask_user", {"question": "What shall the page be called?"})), ("wait", 3),
        ("shot", "form", "Pi's own input form in the editor's place: the cursor in its line, between its two rules"),
        ("key", "Escape"), ("wait", 2),
    ]),
    (("goal",), (100, 30), {}, BOXED, [
        ("ask", "/goal-direct Tidy the fixture notes into one page", bash("sleep 8"), call("set_goal_tasks", TASKS)),
        ("wait", 4), ("shot", "goal", "a goal at work, its dashboard in a frame right over the editor"),
        ("wait", 8), ("shot", "tasks", "pi-goal-x's task list over the transcript, the editor drawn under it, empty"),
        ("key", "Escape"), ("wait", 3)]),
    (("goal",), (80, 24), {"editorPaddingX": 0, "tuiMode": "regular"}, {}, [
        ("ask", "Do the scripted step.", bash("seq 1 60; sleep 20")), ("wait", 3),
        ("shot", "work-regular", "80x24, Pi's own defaults of the editor and its scrollback mode: a command at work"),
        ("paste", LINE + " " + LINE), ("shot", "line-regular", "the same, a text pasted that wraps"), ("key", "C-c"),
        ("wait", 1), ("paste", "\u2500" * 60 + "\nand so on"), ("shot", "rule-regular", "the same, a pasted text "
                                                                  "that holds a rule of its own"),
        ("key", "C-c")]),
    (("idle",), (100, 30), {}, IDLE_SOON, [
        ("ask", "Say a word.", {"say": "Noted. " * 1500}), ("wait", 66), ("paste", LINE), ("key", "Enter"), ("wait", 1),
        ("shot", "idle", "pi-idle-check's dialog in the editor's place, a line entered after a minute's rest")]),
]


def record(pi: str, base: Path, exts: dict, runs: dict, pane: tuple) -> None:
    names, (cols, rows), settings, files, steps = pane
    for made in ("home", "tmp", "agent/pi-warden", "proj", "sessions"):
        (base / made).mkdir(parents=True)
    agent = base / "agent"
    (agent / "settings.json").write_text(json.dumps({**SETTINGS, **settings}))
    (agent / "pi-warden/config.json").write_text(json.dumps({"enabled": True, "typesafe": False, "mode": "confirm"}))
    for name, text in files.items():
        (agent / name).write_text(text)
    script, shelf = base / "script.json", base / "under"
    script.write_text(json.dumps({"queue": []}))
    (base / "proj/victim.txt").write_text("made-up\n")
    clean = {"PATH": os.environ["PATH"], "HOME": str(base / "home")}
    subprocess.run(["git", "init", "-q", str(base / "proj")], check=True, env=clean)
    faux = Path(pi).resolve().parents[1] / ("lib/node_modules/@earendil-works/pi-coding-agent/node_modules/"
                                            "@earendil-works/pi-ai/dist/providers/faux.js")
    keep = {**clean, "TMPDIR": str(base / "tmp"), "PI_CODING_AGENT_DIR": pi_agent_dir(agent), "TERM": "xterm-256color",
            "LANG": "en_US.UTF-8", "FAUX_SCRIPT": str(script), "FAUX_LOG": str(base / "faux.log"),
            "PI_AI_FAUX": str(faux), "SHELF": str(shelf)}
    argv = ["env", "-i", *(f"{name}={value}" for name, value in keep.items()), pi, "--offline", "--no-approve",
            "--no-context-files", "--no-extensions", "--no-skills", "--no-prompt-templates", "--no-mcp"]
    for name in names:
        argv += ["-e", exts[name]]
    argv += ["-e", str(HERE / "goal_state_faux.ts"), "--provider", "faux", "--model", "faux-1", "--session-dir",
             str(base / "sessions")]
    env = {**os.environ, "TMUX_TMPDIR": str(base.parent / "t"), "TMUX": ""}

    def tmux(*args: str) -> str:
        return subprocess.run(["tmux", "-u", "-L", SOCKET, *args], env=env, check=True, capture_output=True, text=True,
                              timeout=20).stdout

    def look() -> list[str]:
        got = tmux("display-message", "-p", "-t", f"={NAME}:", AT, ";", "capture-pane", "-p", "-t", f"={NAME}:")
        lines = [line.rstrip() for line in got.split("\n")[:-1]]
        return [line.replace(str(base / "proj"), PROJ, 1) for line in lines]

    def enter(text: str) -> None:
        tmux("send-keys", "-t", f"={NAME}:", "-l", text)
        time.sleep(0.5)
        tmux("send-keys", "-t", f"={NAME}:", "Enter")
    try:
        tmux("new-session", "-d", "-s", NAME, "-x", str(cols), "-y", str(rows), "-c", str(base / "proj"), *argv)
        end = time.monotonic() + 60
        while not any("faux-1" in line for line in look()):
            assert time.monotonic() < end, look()
            time.sleep(0.2)
        time.sleep(1.5)
        for step, *given in steps:
            if step == "ask":
                script.write_text(json.dumps({"queue": given[1:], "then": PAUSE if "/goal" in given[0]
                                              else {"say": "Noted."}}))
                Path(str(script) + ".n").unlink(missing_ok=True)
                enter(given[0])
            elif step == "type":
                tmux("send-keys", "-t", f"={NAME}:", "-l", given[0])
            elif step == "paste":
                tmux("set-buffer", "-b", "record", "--", given[0], ";", "paste-buffer", "-p", "-d", "-b", "record",
                     "-t", f"={NAME}:")
            elif step == "key":
                tmux("send-keys", "-t", f"={NAME}:", given[0])
            elif step == "under":
                shelf.write_text("\n".join(given[0]))
            elif step == "wait":
                time.sleep(given[0])
            else:
                time.sleep(0.5)
                screen = look()
                assert len(screen) == rows + 1, (given[0], len(screen))
                runs[given[0]] = {"about": given[1], "size": [cols, rows], "look": screen}
            time.sleep(0.2)
    finally:
        subprocess.run(["tmux", "-L", SOCKET, "kill-server"], env=env, capture_output=True, timeout=20)
        shutil.rmtree(base, ignore_errors=True)


def main() -> None:
    out = Path(sys.argv[1]).resolve()
    top = Path(tempfile.mkdtemp(prefix="ed-", dir=out.parent))
    (top / "t").mkdir()
    (top / "shelf.ts").write_text(SHELF)
    where = {"ask": ("pi-ask-user", "index.ts"), "warden": ("pi-warden", "extensions/index.js"),
             "goal": ("pi-goal-x", "extensions/goal.ts"), "idle": ("pi-idle-check", "index.ts")}
    exts = {key: live_build(package, f"share/pi-packages/{package}/{file}", f"EDITOR_RECORD_{key.upper()}")
            for key, (package, file) in where.items()}
    built = ", ".join(f"{package} {version_of(exts[key], package)}" for key, (package, _) in where.items())
    exts["shelf"] = str(top / "shelf.ts")
    runs: dict = {}
    try:
        for at, pi in enumerate(sys.argv[2:]):
            mine = runs[version_of(os.path.realpath(pi), "pi")] = {}
            for number, pane in enumerate(PANES):
                record(pi, top / f"p{at}{number}", exts, mine, pane)
    finally:
        shutil.rmtree(top, ignore_errors=True)
    about = ["Real screens of Pi's own editor (CC-235), made by tests/fixtures/record_pi_editor.py: for each version "
             "of Pi, each run's pane, columns by rows, and one look of the gateway's at it: the flags' line, which "
             "ends in the cursor's column and row, from 0, and then the pane's lines, their trailing spaces taken off.",
             f"The extensions: {built}. The settings: {json.dumps(SETTINGS)}, but where a run says otherwise."]
    texts = {"line": LINE, "odd": ODD, "lines": LINES, "scrolled": LONG, "marked-lines": MANY,
             "marked-characters": WIDE, "line-regular": LINE + " " + LINE,
             "rule-regular": "\u2500" * 60 + "\nand so on"}
    out.write_text(json.dumps({"about": about, "pasted": texts, "runs": runs}, indent=1, ensure_ascii=True) + "\n")
    print({version: len(mine) for version, mine in runs.items()})


if __name__ == "__main__":
    main()
