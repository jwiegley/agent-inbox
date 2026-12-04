"""pi-goal-x's proposal dialog, the one that `propose_goal_draft` opens, drawn as pi-goal-x 0.35.1 draws it in a Pi
1.8.0 pane, for the tests that move its pointer (`tests.test_goal_answer`). pi-goal-x's source is not run:
`test_goalbox` holds this drawing to the real captures of `fixtures/goal_draft.json`, line for line."""
RULE = "\u2500"
HEADERS = {"goal": " Confirm Goal Draft", "sisyphus": " Confirm Sisyphus Goal Draft"}
LABELS = ("Confirm \u2014 create this goal now", "Continue chatting \u2014 keep refining",
          "Cancel \u2014 discard this draft")
STAR = " \u2605"  # after the first row's label: the row that the dialog recommends
HINT = " \u2191\u2193 navigate \u2022 Enter select \u2022 Esc cancel \u2022 a toggle auditor"
AUDITOR = {True: " \u25cf Auditor enabled  (press 'a' to toggle)", False: " \u25cb Auditor disabled  (press 'a' to toggle)"}
TASKS = ("Tasks proposed for confirmation:", "[ ] t1: Write the index file", "[ ] t2: Run the scratch tests")
# Pi's own two lines under the dialog: the directory and the model's line
FOOT = ("/home/dev/scratch/proj", "\u219372 W3.4k CH0.0% 1.7%/200k (auto)" + " " * 60 + "faux-1")


def rows(pointer: int | None) -> list[str]:
    """The three numbered rows, the pointer before the row `pointer`, before none for None."""
    return [f"{'>' if number == pointer else ' '} {number}. {label}{STAR if number == 1 else ''}"
            for number, label in enumerate(LABELS, 1)]


def dialog(kind: str = "goal", pointer: int | None = 1, auditor: bool | None = True, *, width: int = 120,
           middle: tuple[str, ...] = TASKS, tight: bool = False) -> list[str]:
    """The dialog's lines, from the rule above its header to its closing rule: `middle` is what stands between
    the header and the auditor's line, the draft's own words; `auditor` None leaves the auditor's line out;
    `tight` is the dialog cut to its least, with no blank line in it (a pane of 14 rows)."""
    lines = [RULE * width, HEADERS[kind], *middle]
    if auditor is not None:
        lines.append(AUDITOR[auditor])
    lines += [] if tight else ["", ""]
    lines += rows(pointer)
    lines += [] if tight else [""]
    return [*lines, HINT, RULE * width]


def screen(drawn: list[str], *, above: tuple[str, ...] = ("", " Noted.", ""), foot: tuple[str, ...] = FOOT) -> list[str]:
    """A pane's lines with the dialog `drawn` in it: what Pi shows above it, the dialog, and Pi's own foot."""
    return [*above, *drawn, *foot]


def composer(*, width: int = 120, above: tuple[str, ...] = ("", " Noted.", ""), foot: tuple[str, ...] = FOOT) -> list[str]:
    """A pane's lines with no dialog: Pi's editor between its two rules, and the foot."""
    return [*above, RULE * width, "", RULE * width, *foot]
