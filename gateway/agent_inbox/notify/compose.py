"""The notification's composer (design §9.3; C7.1, C7.2, C11.5, C11.11): the bodies the gateway posts to Home
Assistant's webhook, each made whole from an item as the store holds it, or from a count for the summary, its links
pointing at the pages of the web client under the `origin` the caller passes, the gateway's own (C0.7), and with
none at the native app (`item_url`, `stream_url`).

Every fixed word is a row of `vocab` (NOTIFICATION, KIND_LABELS, REPLACEMENTS). Nothing is ever truncated: an item
whose text does not fit says so in one line and takes Later and Open (`fits`). This module reads no store, logs
nothing and keeps no nonce: a button's nonce is the caller's `issue`'s, asked for only once the body it goes into is
settled, so that none is issued for a body that is not returned. A Positron item's words are never read here.
"""
import json
import re
from collections.abc import Callable

from agent_inbox import ids
from agent_inbox.clock import local_hhmm, parse_ts
from agent_inbox.model import group_of, summary_group, summary_tag
from agent_inbox.vocab import KIND_LABELS, NOTIFICATION, POSITRON_REASONS, REPLACEMENTS, line, positron_line

# What gives a button its nonce: `(choice, kind, auth, destructive) -> nonce`, for an `answer`, `reply`, `read` or
# `done` button, `choice` an option's key or the kind's own word (`nonces.issue`, bound to the item and the store).
Issue = Callable[[str, str, bool, bool], str]

# C7.2's limits. A character is a Unicode scalar value, which is what `len` counts in a sanitized string (C0.4).
BODY_MAX = 1500  # a body has 1 to 1,500 characters
POST_MAX = 3000  # the webhook body, as the compact JSON it is posted as, has at most 3,000 bytes of UTF-8
TITLE_MAX = 100
BUTTON_TITLE_MAX = 24  # what the script takes: a key of two digits, a label of 20 characters and the star
LABEL_MAX = 20  # a label is shown on its button when it has at most 20 characters
BUTTONS_MAX = 4

# What the script refuses in a title, a button's title and a body (C7.2's table). Of these the sanitizer leaves an
# item's words only the tab and the line break (C0.4), the two that C7.2 names: a body may hold line breaks.
_CONTROL = re.compile(r"[\x00-\x1f\x7f]")
_BODY_CONTROL = re.compile(r"[\x00-\x09\x0b-\x1f\x7f]")

_JOIN = " · "  # C11.11: the options of the body's options line are joined by it
_QUESTIONS = ("poll", "yesno")  # the kinds with options and a default line
_GUARDED = ("risky", "protected")  # the levels whose title carries `!` and whose answers ask for the unlock
_NONCE_STANDS = "0" * 22  # a nonce's 22 characters, for the measure of a body whose nonces are not yet issued
_GROUP_STANDS = "0" * 16  # a session's group's 16 characters, for the measure of a replacement's line

# C11.5: the reason codes whose text carries a time of its own, and so stands without the ` · {time}`.
_OWN_TIME = frozenset({"default_applied", "done_for_now", "cleared", "not_applied", "expired"})
# Where `lifecycle.close` printed the default's UTC time in a reason's text, by the reason's code (C1.5's templates):
# at the end of `default_applied`'s and at the start of `not_applied`'s, so that a time inside the default the text
# quotes is never taken for it.
_DEFAULT_TIME = {"default_applied": re.compile(r", ([0-9]{2}:[0-9]{2})Z\Z"),
                 "not_applied": re.compile(r"\ADefault applied ([0-9]{2}:[0-9]{2})Z")}

# A button before its id: its kind, its choice (None for Open, which carries none), its title, `auth`, `destructive`.
_Button = tuple[str, str | None, str, bool, bool]
_LATER: _Button = ("later", "later", NOTIFICATION["button"][0], False, False)
_OPEN: _Button = ("open", None, NOTIFICATION["button"][1], False, False)
_REPLY: _Button = ("reply", "reply", NOTIFICATION["button"][2], True, False)
_READ: _Button = ("read", "read", NOTIFICATION["button"][3], False, False)
_DONE: _Button = ("done", "done", NOTIFICATION["button"][4], False, False)


def encode(body: dict) -> bytes:
    """`body` as it is posted (C7.2): compact JSON in UTF-8, nothing escaped that JSON lets stand."""
    return json.dumps(body, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def fits(body: dict) -> bool:
    """C7.2's one measure of a notify body: its `body` has 1 to 1,500 characters and none that the script refuses,
    which in an item's words is the tab, and the whole of it, as it is posted, has at most 3,000 bytes."""
    text = body["body"]
    return 0 < len(text) <= BODY_MAX and _BODY_CONTROL.search(text) is None and len(encode(body)) <= POST_MAX


def buttons_served(body: dict) -> list[str]:
    """C1.2's `notified.buttons` for a notify body: an answer by its key and every other button by its kind, in the
    body's order (`["1", "2", "3", "open"]`)."""
    return [button["id"].split(":")[2] if button["kind"] == "answer" else button["kind"] for button in body["buttons"]]


def carries_nonce(buttons: list[str]) -> bool:
    """Whether a body that served `buttons` (`buttons_served`) carried a nonce the store keeps: whether any of them
    is other than Later and Open."""
    return any(button not in ("later", "open") for button in buttons)


def compose_item(item: dict, *, level: str, key: bytes, tz: str, issue: Issue,
                 later: Callable[[], str] = ids.new_token, origin: str | None = None) -> dict:
    """C7.2's notify body for `item` as the store holds it, at `level`: its ten keys in the example's order, each
    button its seven. `key` is the tag key, for the group; `tz` hera's zone, for a deadline's time; `origin` where
    its link points (`item_url`), so that the measure below is taken with the link that is sent.

    It works in two passes. The first builds the title, the body and the buttons of the first row of C7.2's table
    that fits the item, and measures the whole with each nonce standing as 22 characters. An item that does not fit
    (`fits`) keeps its title and takes the one line that says so, with Later and Open. The second gives each button
    of the body that is returned its id: `issue` is called once for each `answer`, `reply`, `read` and `done` button,
    in the buttons' order, and `later` once for Later, whose nonce is stored nowhere; so no nonce is issued for a
    body that fell back. A Positron item sends an empty title and `Positron item`, with Later and Open (C1.6)."""
    tag = item["tag"]
    group = group_of(item["asker"]["session_id"], key)
    url = item_url(tag, origin)
    title = _title(item)
    text = NOTIFICATION["positron"][0] if item["positron"] else _body(item, tz)
    row = _row(item)
    measured = _notify(title, text, level, tag, group, url, [_button(tag, url, b, _NONCE_STANDS) for b in row])
    if not fits(measured):
        text, row = NOTIFICATION["unfit"][0], [_LATER, _OPEN]
    buttons = []
    for button in row:
        kind, choice, _, auth, destructive = button
        nonce = None if kind == "open" else later() if kind == "later" else issue(choice, kind, auth, destructive)
        buttons.append(_button(tag, url, button, nonce))
    return _notify(title, text, level, tag, group, url, buttons)


def compose_replacement(item: dict, text: object, *, key: bytes, origin: str | None = None) -> dict:
    """C7.2's replacement for `item`'s notification, with the line `text` (`replacement_text`, or a line C11.5 takes
    as it stands) as its body: the item's tag, group, link and title, the last empty for a Positron item, passive
    and with no buttons; the link is the one under `origin` (`item_url`). The line is held here too
    (`line_or_not_sent`): whatever a caller gives, the body is one the script takes, `Not sent` where the text
    could not stand."""
    return _replacement(item, line_or_not_sent(item, text, origin), group_of(item["asker"]["session_id"], key), origin)


def line_or_not_sent(item: dict, text: object, origin: str | None = None) -> str:
    """`text` where it can be the line of `item`'s replacement as it stands, else `Not sent` (C11.5): the one rule
    for a replacement's line, which `replacement_text` applies to the lines it makes and the notifier to the three
    it reads at the attempt, a receipt's text, a delivery's line and a winner's line. Nothing is cut and nothing is
    guessed: a text that is not to be had, `None` or no string, is `Not sent` as well. `origin` is where the
    replacement's link points, since the line is measured in the body it goes out in (`_stands`)."""
    return text if isinstance(text, str) and _stands(item, text, origin) else REPLACEMENTS["not_sent"]


def replacement_text(item: dict, code: str, tz: str, *, origin: str | None = None, **args: object) -> str:
    """C11.5's line for `code`, a row of `vocab.REPLACEMENTS`, filled from `args` (`vocab.line`). `origin` is this
    function's own, where the replacement's link points, and never a value of the line. For `withdrawn`,
    the line of an item closed after its notification, it is the item's `reason.text` as it stands with ` · {time}`
    from the reason's `at`, the time left out where the text carries one of its own: the reason codes
    `default_applied`, `done_for_now`, `cleared`, `not_applied` and `expired`, and a Positron item's `dropped`.

    A line that holds a tab or a line break, passes the body's 1,500 characters, or makes the webhook body pass its
    3,000 bytes (`_stands`), as one may from a default it quotes, is given in its Positron form (C7.2), which quotes
    nothing: `vocab.positron_line` for a withdrawn item whose reason is one of the three codes that have one, else
    `Not sent` (`line_or_not_sent`). That form's values come from the item
    alone: `{hhmm}` is the default's UTC time as `lifecycle.close` printed it in the reason's own text, read where
    the code's template has it; `{key}` is `item["answer"]["choice"]`; `{time}` is the reason's `at`. Where one of
    them is not to be had the line is `Not sent`, and nothing is guessed."""
    if code != "withdrawn":
        return line_or_not_sent(item, line(REPLACEMENTS[code], tz, **args), origin)
    reason = item["reason"]
    text = reason["text"]
    if not (reason["code"] in _OWN_TIME or (item["positron"] and reason["code"] == "dropped")):
        text = line(REPLACEMENTS["withdrawn"], tz, reason=text, time=reason["at"])
    return text if _stands(item, text, origin) else line_or_not_sent(item, _positron_form(item, tz), origin)


def compose_summary(key: bytes, *, n: int, host: str | None, level: str, origin: str | None = None) -> dict:
    """C7.2's summary of `n` blocking items, at `level`: the title `Agent inbox`, C11.11's line for the count as its
    body, naming `host` when the caller gives one (all its items on one host and none Positron's, C7.8), the
    summary's own tag and group (C7.1), the stream's link under `origin` (`stream_url`), and the one button Open,
    which goes there."""
    many_from, one_from, many, one = NOTIFICATION["summary"]
    template = (one if n == 1 else many) if host is None else (one_from if n == 1 else many_from)
    tag, url = summary_tag(key), stream_url(origin)
    return _notify(NOTIFICATION["summary_title"][0], template.format(n=n, host=host), level, tag, summary_group(key),
                   url, [_button(tag, url, _OPEN, None)])


def compose_clear(tag: str) -> dict:
    """C7.2's clear: the body that takes the notification under `tag` off the phone."""
    return {"v": 1, "op": "clear", "tag": tag}


def _notify(title: str, body: str, level: str, tag: str, group: str, url: str, buttons: list[dict]) -> dict:
    """A notify body: C7.2's ten keys, in its example's order."""
    return {"v": 1, "op": "notify", "title": title, "body": body, "level": level, "tag": tag, "group": group,
            "url": url, "action_data": {"tag": tag}, "buttons": buttons}


def _button(tag: str, url: str, button: _Button, nonce: str | None) -> dict:
    """`button` as a notify body carries it, C7.2's seven keys in its example's order: its id
    `AINBOX:<tag>:<choice>:<nonce>`, or, for Open, no id and the body's link `url` as its `uri`. No button of C7.2's
    table has a placeholder."""
    kind, choice, title, auth, destructive = button
    return {"kind": kind, "id": None if kind == "open" else f"AINBOX:{tag}:{choice}:{nonce}", "title": title,
            "auth": auth, "destructive": destructive, "placeholder": None, "uri": url if kind == "open" else None}


def item_url(tag: str, origin: str | None = None) -> str:
    """C7.1: the link that opens the item under `tag`. Under `origin`, the gateway's own (C0.7), it is the web
    client's page `<origin>/item/<tag>`; with none, as in `addresses` mode, the native app's
    `agentinbox://item/<tag>`."""
    return f"agentinbox://item/{tag}" if origin is None else f"{origin}/item/{tag}"


def stream_url(origin: str | None = None) -> str:
    """C7.1: the summary's link, which opens the stream. Under `origin` it is the web client's page
    `<origin>/stream`; with none the native app's `agentinbox://stream`."""
    return "agentinbox://stream" if origin is None else f"{origin}/stream"


def _guarded(item: dict) -> bool:
    return item["risk"]["level"] in _GUARDED


def _title(item: dict) -> str:
    """The row's title (C7.2): the kind label, `!` after it for a risky or protected item, the asker's title and the
    host. The asker's title is left out when it has none, and when the title would then pass 100 characters or hold
    a tab or a line break. A Positron item's title is empty.

    Where the title cannot name the host either (`_names_its_host`), it is the kind label alone, C11.11's own word,
    so that no title the script refuses is ever sent; such an item's card has Later and Open (`_row`)."""
    if item["positron"]:
        return ""
    titled, titled_guarded, untitled, untitled_guarded = NOTIFICATION["title"]
    kind, asker, guarded = KIND_LABELS[item["kind"]], item["asker"], _guarded(item)
    if not _names_its_host(item):
        return kind
    if asker["title"]:
        whole = (titled_guarded if guarded else titled).format(kind=kind, title=asker["title"], host=asker["host"])
        if _a_title(whole):
            return whole
    return (untitled_guarded if guarded else untitled).format(kind=kind, host=asker["host"])


def _a_title(text: str) -> bool:
    """Whether the script takes `text` as a title (C7.2): at most 100 characters, none of them a control."""
    return len(text) <= TITLE_MAX and _CONTROL.search(text) is None


def _names_its_host(item: dict) -> bool:
    """Whether the title of `item`, which is not Positron's, can name its host: whether its shortest form with the
    host, the one without the asker's title, is a title the script takes. A host name is not the composer's to
    trust (M13 of the notifier's whole-branch review): one of some 90 characters or more, or with a tab or a line
    break in it, would make the script refuse the whole body, and the item would never reach the phone."""
    untitled, untitled_guarded = NOTIFICATION["title"][2:]
    return _a_title((untitled_guarded if _guarded(item) else untitled).format(kind=KIND_LABELS[item["kind"]],
                                                                             host=item["asker"]["host"]))


def _body(item: dict, tz: str) -> str:
    """The body's parts (C7.2), each on a line of its own and left out when the item has none of it: for a
    question that is open again after an answer to it was not delivered, that answer's line, `Not delivered:
    <reason>` (its receipt's own text; C8.21); the ask; for a
    poll and a yesno, every option, enabled or not, in the item's order, with the star before a recommended one, and
    then the default line; and a command whole, with its warning on the line after it. A part may hold line breaks
    of its own."""
    parts = []
    receipt = (item["answer"] or {}).get("receipt") or {}
    if item["state"] == "open" and receipt.get("state") == "undelivered" and receipt.get("text"):
        # A question that is back because its answer was not delivered (C8.21; CC-167): why it is back, first
        parts.append(receipt["text"])
    if item["ask"]:
        parts.append(item["ask"])
    if item["kind"] in _QUESTIONS:
        if item["options"]:
            plain, starred = NOTIFICATION["option"]
            parts.append(_JOIN.join((starred if option["recommended"] else plain).format(
                key=option["key"], label=option["label"] or "") for option in item["options"]))
        parts.append(_default_line(item, tz))
    command = item["command"]
    if command is not None:
        parts.append(command["text"])
        if command["warning"]:
            parts.append(command["warning"])
    return "\n".join(parts)


def _default_line(item: dict, tz: str) -> str:
    """C11.11's default line, its four forms: a default with its own deadline cell or, for want of one, the item's
    deadline as a time in `tz`; a default with neither; a deadline with no default; and neither."""
    with_by, bare, deadline_alone, neither = NOTIFICATION["default"]
    default, deadline = item["default"], item["deadline"]
    if default is None:
        return neither if deadline is None else line(deadline_alone, tz, time=deadline)
    by = default["by_text"] or (None if deadline is None else local_hhmm(parse_ts(deadline), tz))
    return bare.format(default=default["text"]) if by is None else with_by.format(by=by, default=default["text"])


def _row(item: dict) -> list[_Button]:
    """The item's buttons, in order, by the first row of C7.2's table that fits it. "Options" are the enabled ones,
    which alone become answer buttons, and a recommended option counts only while it is enabled. An answer to a risky
    or protected item asks for the unlock and is destructive.

    The first row, Later and Open, is also that of an item whose card the script would refuse for what the composer
    does not choose (M13 of the notifier's whole-branch review, as ruled): a question with an enabled option whose
    key is not an option key (`ids.OPTION_KEY`, the one form the script takes in a button's id), since its button
    could not be sent, and any item whose title cannot name its host (`_title`). And it is that of every `page:`
    item, a session's own question among them (C8.15): the gateway answers one from the app, where its hold can be
    undone, and takes no answer to one from a notification, which is not held (`api.ha`)."""
    kind = item["kind"]
    enabled = [option for option in item["options"] or [] if option["enabled"]]
    keyed = all(isinstance(option["key"], str) and ids.OPTION_KEY.fullmatch(option["key"]) for option in enabled)
    if (item["positron"] or item["marks"]["needs_pane"] or (kind in _QUESTIONS and not (enabled and keyed))
            or not _names_its_host(item) or item["id"].startswith("page:")):
        return [_LATER, _OPEN]
    if kind == "notice":
        return [_READ, _OPEN]
    if kind == "chat":
        return [_LATER, _REPLY, _DONE, _OPEN]
    guarded = _guarded(item)
    answers = [("answer", option["key"], _answer_title(option), guarded, guarded) for option in enabled]
    if guarded and kind == "yesno":  # the refusal before the assent: its second option, then its first
        return [_LATER, *reversed(answers[:2]), _OPEN]
    recommended = None if guarded else next((n for n, option in enumerate(enabled) if option["recommended"]), None)
    if recommended is not None:  # then the first two of the others, which are all of them for up to 3 options
        others = answers[:recommended] + answers[recommended + 1:]
        return [answers[recommended], *others[:2], _OPEN]
    if len(answers) <= 3:  # Open where a fourth place remains
        return [_LATER, *answers, _OPEN][:BUTTONS_MAX]
    return [_LATER, _OPEN]


def _answer_title(option: dict) -> str:
    """An answer button's title (C7.2): the option's key and its label, or its key alone when the label has more than
    20 characters or holds a line break, or the title would pass the 24 characters the script takes; ending in the
    star for a recommended option."""
    labelled, bare, labelled_starred, bare_starred = NOTIFICATION["answer"]
    key, label, starred = option["key"], option["label"], option["recommended"]
    if label and len(label) <= LABEL_MAX and _CONTROL.search(label) is None:
        title = (labelled_starred if starred else labelled).format(key=key, label=label)
        if len(title) <= BUTTON_TITLE_MAX:
            return title
    return (bare_starred if starred else bare).format(key=key)


def _replacement(item: dict, text: str, group: str, origin: str | None) -> dict:
    """`item`'s replacement with the line `text` as its body, in `group`, its link under `origin` (`item_url`):
    C7.2's notify body, passive, no buttons."""
    tag = item["tag"]
    return _notify(_title(item), text, "passive", tag, group, item_url(tag, origin), [])


def _stands(item: dict, text: str, origin: str | None) -> bool:
    """Whether the line `text` can be the body of `item`'s replacement as it stands (C7.2): one line, with no tab, of
    1 to 1,500 characters, in a webhook body of at most 3,000 bytes, which is C7.2's one measure (`fits`) taken of
    the replacement itself (M14 of the notifier's whole-branch review): a line within the characters may pass the
    bytes, as a default quoted in text of two bytes a character or more does, and Home Assistant's push then fails
    after the gateway has counted the body accepted. The group stands as 16 characters, or as `health` where the
    item has no session, which is how long the item's own is (`model.group_of`), so the measure needs no tag key.
    The link is the one under `origin`, the one the replacement goes out with, which is longer or shorter than the
    native one by the origin's own length."""
    group = _GROUP_STANDS if item["asker"]["session_id"] is not None else group_of(None, b"")
    return _CONTROL.search(text) is None and fits(_replacement(item, text, group, origin))


def _positron_form(item: dict, tz: str) -> str | None:
    """The Positron form of a withdrawn item's reason (`vocab.POSITRON_REASONS`), filled from the item alone, or
    None when its code has none or a value the form names is not to be had."""
    reason = item["reason"]
    code = reason["code"]
    if code not in POSITRON_REASONS:
        return None
    found = _DEFAULT_TIME[code].search(reason["text"]) if code in _DEFAULT_TIME else None
    answer = item["answer"]
    try:
        return positron_line(code, tz, time=reason["at"], hhmm=None if found is None else found[1],
                             key=None if answer is None else answer["choice"])
    except KeyError:  # a placeholder of the form with no value
        return None
