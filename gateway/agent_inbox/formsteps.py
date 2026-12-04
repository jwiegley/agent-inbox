"""Where the dialog of a session's own call of several questions stands (the contracts' C8.18): the step that its
item shows, and the answers chosen so far.

A call that asks several questions together, a Claude session's `AskUserQuestion` of two to four or a Pi session's
batch, is one item, a form (C1.2), answered a question at a time: each tap chooses one option in the dialog, and
the last submits them all (`executors.nativeform`). The session's own record says only that the call is pending;
which question its dialog shows is known from the screen alone, and the gateway looks at a screen only when John
answers. So what it last saw there is kept here, in the store's `meta`, by the item's id: the item is shaped at that
step on every tick (`piasks`), and an answer that finds the dialog elsewhere sends nothing and puts the item where
the dialog is.

Nothing here is a secret or a word of a question's but the labels of the options chosen, which the item shows
anyway, and John's own words where he typed an answer to a question (C8.19), which are his and which the item
shows too; the newest FORMS_MOST are kept. To lose it costs one tap: the item starts again at the first question, and
the first answer finds the dialog where it is.
"""
import json
import sqlite3
from dataclasses import dataclass

from agent_inbox.store import meta_get, meta_set

# meta's key: by item id, `{"step": <n>, "answers": [<label, typed text or null>, ...]}`, and `"typed": [<bool>, ...]`
# where an answer was typed, oldest first
FORMS = "native_forms"
FORMS_MOST = 200  # and no more of them than this: the oldest are dropped
QUESTIONS_MOST = 9  # the questions of a call that is answered as a form: a Pi batch numbers its pages by one digit


@dataclass(frozen=True)
class Progress:
    """Where a form stands: `step`, the question that its dialog shows, from 1, and one more than the questions for
    the review; and `answers`, for each question in order the label of the option chosen for it, as the session's
    record names it, None for one not answered yet and for one answered at the terminal, which the gateway never
    saw chosen; and `typed`, for each question whether its answer is no option's label but John's own words, which
    the gateway typed into the question's own row or editor (C8.19): empty where none is, so that a form with no
    typed answer is what it always was."""
    step: int
    answers: tuple[str | None, ...]
    typed: tuple[bool, ...] = ()

    def texts(self) -> tuple[str | None, ...]:
        """For each question his typed answer, None for one answered by an option or not answered."""
        return tuple(answer if is_typed else None
                     for answer, is_typed in zip(self.answers, self.typed or (False,) * len(self.answers)))


def typed_of(flags: object) -> tuple[bool, ...]:
    """`Progress.typed` of `flags`, a flag a question: the flags themselves, and none at all where none is set."""
    flags = tuple(bool(flag) for flag in flags)
    return flags if any(flags) else ()


def fit(progress: Progress | None, questions: int) -> Progress:
    """`progress` where it is of a call of `questions` questions, and else the start: the first question, nothing
    answered."""
    if progress is None or len(progress.answers) != questions or not 1 <= progress.step <= questions + 1 \
            or len(progress.typed) not in (0, questions) \
            or any(flag and answer is None for flag, answer in zip(progress.typed, progress.answers)):
        return Progress(1, (None,) * questions)
    return progress


def _parsed(value: object) -> Progress | None:
    if not isinstance(value, dict):
        return None
    step, answers, typed = value.get("step"), value.get("answers"), value.get("typed", [])
    if isinstance(step, bool) or not isinstance(step, int) or not isinstance(answers, list) \
            or not all(one is None or isinstance(one, str) for one in answers) \
            or not isinstance(typed, list) or not all(isinstance(one, bool) for one in typed):
        return None
    return Progress(step, tuple(answers), typed_of(typed))


def read_forms(db: sqlite3.Connection) -> dict[str, Progress]:
    """Every form's progress that the store keeps, by its item's id, oldest first. A value out of its form keeps
    none: each form then starts again (`fit`)."""
    try:
        kept = json.loads(meta_get(db, FORMS) or "{}")
    except ValueError:
        return {}
    if not isinstance(kept, dict):
        return {}
    found = {item_id: _parsed(value) for item_id, value in kept.items()}
    return {} if None in found.values() else found


def write_form(db: sqlite3.Connection, item_id: str, progress: Progress) -> None:
    """Keep `progress` as the form's of the item `item_id`, as the newest, in the caller's transaction."""
    kept = {one: other for one, other in read_forms(db).items() if one != item_id}
    kept[item_id] = progress
    newest = list(kept.items())[-FORMS_MOST:]
    meta_set(db, FORMS, json.dumps({one: {"step": other.step, "answers": list(other.answers),
                                          **({"typed": list(other.typed)} if other.typed else {})}
                                    for one, other in newest}, separators=(",", ":"), ensure_ascii=True))
