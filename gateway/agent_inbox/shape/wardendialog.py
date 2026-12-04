"""pi-warden's approval dialog as an item (John's word of 2026-12-04): the held call that pi-warden asks about in
its confirm mode, which the reader found pending in the session's record and whose dialog its screen showed whole
(`readers.wardenscreen`), shaped as the question that it is.

The item is the one that a session's own call has (`shape.piask.shape_native`): a `poll` in the blocking run, its
id made of the call's, its session's own Chat. What is its own:

- **Its ask** is the dialog's own title, `warden: allow this bash call?`.
- **Its command** is the held call as the dialog says it: the command that it would run, by the session's own
  record, cut as the dialog cuts one; or its tool and its path by the record, with what the dialog adds after a
  path, that it is outside the project and that the file is new.
- **Its context** is what the dialog says under it: the reasons' line, `Why: ...`, and a judge's line, `Jev:
  ...`, where there is one, each as the screen drew it, its wrapped lines joined.
- **Its two options** are the dialog's two rows, Yes and No, keyed 1 and 2. A tap answers it in the dialog
  (`executors.nativewarden`). It takes no typed answer: the dialog has no row for one.
- **Its risk** is `protected` by a floor of its own (WARDEN_DIALOG_RULE), whatever its words: Yes runs a call
  that pi-warden held because it may be destructive. So Auto-approve never takes it.

The rule that the floor records is also how the item is known for the dialog's wherever it is stored
(`is_dialog`).

The command and the path are the record's words and the rest the screen's, so each is cleaned as pane text is,
and the item is Positron's as its session is (C1.6).
"""
from agent_inbox.executors import wardenbox
from agent_inbox.executors.wardenbox import ROWS, Box
from agent_inbox.ids import TMUX_NAME
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.wardenheld import CONFIRM_CALL, WardenAsked
from agent_inbox.shape.piask import served, shape_native
from agent_inbox.shape.risk import assess
from agent_inbox.vocab import NO_TERMINAL

WARDEN_DIALOG_RULE = "warden-confirm"  # C1.2's rule of the risk that stands on this item's own floor
ASK = "warden: allow this {tool} call?"  # the dialog's own title


def is_dialog(item: dict) -> bool:
    """Whether `item` is the item of a call that pi-warden's dialog asks about: a session's own
    (`piasks.is_native`), its call's id such a call's, whose risk stands on this shaper's floor."""
    call = item["native"].get("tool_use_id")
    return (item["id"].startswith("page:") and isinstance(call, str) and call.startswith(CONFIRM_CALL)
            and item["risk"]["rule"] == WARDEN_DIALOG_RULE)


def _command(asked: WardenAsked) -> dict | None:
    """The held call as the item's command (the module's docstring), cleaned; None for a call of which nothing
    is left."""
    if asked.command is not None and asked.path is None:
        shown = wardenbox.clipped(asked.command)
        text = served(shown)
        return None if text is None else {"text": text, "warning": None, "clipped": shown != asked.command}
    path = None if asked.path is None or asked.command is not None else served(asked.path)
    if path is None:
        return None
    said = "".join("".join(asked.said).split())
    reasons = said.find("".join(wardenbox.WHY.split()))
    body = said if reasons < 0 else said[:reasons]
    new = body.endswith("".join(wardenbox.NEW.split()))
    outside = body.removesuffix("".join(wardenbox.NEW.split())).endswith("".join(wardenbox.OUTSIDE.split()))
    return {"text": f"{asked.tool} {path}" + (f" {wardenbox.OUTSIDE}" if outside else "")
            + (f" {wardenbox.NEW}" if new else ""), "warning": None, "clipped": False}


def _context(asked: WardenAsked) -> str | None:
    """The reasons' line and a judge's, as the dialog said them, cleaned; None where it said neither."""
    _, why, jev = wardenbox.said_of(Box(asked.tool, wardenbox.YES, asked.said))
    return "\n\n".join(part for part in (served(why), served(jev)) if part) or None


def shape_warden_dialog(session: Session, asked: WardenAsked, *, positron_hosts: tuple[str, ...], first_seen: float,
                        progress: object | None = None) -> dict:
    """The item of `asked`, a held call of `session` whose dialog the screen showed whole: all of it but `seq`,
    `rev`, `display_digest` and `tag`, which the store fills (the module's docstring). Its options are enabled,
    a tap answers it (`executors.nativewarden`); but for a session with no tmux session's name that the gateway
    may give to tmux, whose item says so (NO_TERMINAL). `progress` is a form's, which this is none of."""
    needs = None if isinstance(session.tmux_session, str) and TMUX_NAME.fullmatch(session.tmux_session) else NO_TERMINAL
    item = shape_native(session, asked.call_id, asked.asked_at, ASK.format(tool=asked.tool), _context(asked),
                        [(label, None) for label in ROWS], positron_hosts=positron_hosts, first_seen=first_seen,
                        needs=needs)
    command = _command(asked)
    item["command"] = command
    item["risk"] = assess(ask=item["ask"], options=item["options"],
                          command=None if command is None else command["text"], context=item["context"],
                          floor="protected", floor_rule=WARDEN_DIALOG_RULE)
    return item
