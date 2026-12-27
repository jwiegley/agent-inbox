"""Scanner pages, the gateway's own notices and the menus the scanner missed, as items (design §4.3 rows 8, 10, 13, 14,
15 and 19, §4.6, §8; contracts C1.2, C1.3 and C11.8).

A page is an entry of the scanner's pass result (`readers.scanstate.Page`). `shape_page` makes it a `page:` item named by the first 32 hex of the scanner's key, which
goes whole into `native.dedupe_key` beside the page's location and its kind, which withdrawal reads from `native.kind`
(the coordinator's ruling on Task 26). A question is a permission dialog, a menu, or prose; the rest of what the scanner pages (an error, a stale steward STATUS, a key it withheld)
asks John nothing and is a notice. A stall's page is given to no shaper here: it is no item (J92; the engine's
`_register_pages`). Nor is the page of the director's notice that it could not verify a Pi session's goal draft
(`local_only_page`; J148). `shape_pipe` makes the gateway's own health notices, `pipe:<check>:<n>`, and
`missed_menus` and `shape_missed_menu` the `menu:` items for a menu that stayed open unseen (row 19). `stale_steward`
names the steward of a stale STATUS page, whose conductor session the engine looks up for it.

Every text that comes from a pane or a session is cleaned once, before it is classified, shaped or assessed (§12.2
item 2, C0.4): a pane's escape sequences are stripped and the sanitizer runs. The reader keeps a page's detail as the
scanner wrote it, since the key hashes that text, and the key is taken from the page as it stands, never made again
here. The shapers read no stored state: the engine keeps the lifecycle (Tasks 25 and 26).
"""
import re

from agent_inbox.asksrule import noted_box
from agent_inbox.clock import ts
from agent_inbox.ids import ITEM_ID, SESSION_ID, STEWARD
from agent_inbox.model import blank_item, blank_message
from agent_inbox.readers.catalog import Session, is_positron, present
from agent_inbox.readers.scanstate import Page, host_of, names_a_session
from agent_inbox.sanitize import sanitize, strip_ansi
from agent_inbox.shape.chats import around_ask, prose_parts, quick_replies
from agent_inbox.shape.common import asker_block, chat_block, names_terminal, needs_pane_escape
from agent_inbox.shape.escapes import session_chat_escape
from agent_inbox.shape.risk import assess
from agent_inbox.vocab import ANSWER_IN_PANE

PERMISSION_ASK = "Do you want to proceed?"  # the line below a permission dialog's command
PERMISSION_FLOOR = ("risky", "permission-dialog")  # §4.6: the floor under such a dialog's risk, and its rule
# What the scanner adds below the text of a permission dialog that it could not verify, when the dialog's
# warning names a dangerous operation (`record_question_once` in monitor_sessions.py).
UNVERIFIED = ("The complete command and live Yes/No controls could not be verified. "
              "Answer in the session locally.")

# The director's fixed words for a Pi session's goal draft that it could not verify (its `monitor_sessions.py`: a
# goal draft pending, and no question id): `<question>: local interaction required; the complete pending draft
# and live controls could not be verified for Discord Q&A.` They end the text: after them come, at the most, ` for `
# and the name of the place that could not carry the draft, forty characters at the most and no sentence's end among
# them, and a full stop.
LOCAL_ONLY = ": local interaction required; the complete pending draft and live controls could not be verified"
_LOCAL_ONLY_END = re.compile(re.escape(" ".join(LOCAL_ONLY.split())) + r"(?: for [^.?!]{1,40})?\.?")


def local_only(text: str | None) -> bool:
    """Whether `text` is the director's notice of a goal draft that it could not verify (John's J148 of
    2026-12-04): something asked, and then the director's fixed words to the text's end (LOCAL_ONLY), however the
    white space within them runs. Such a text asks nothing that can be answered in the Inbox: the draft is
    confirmed at the session's own terminal, and the notice says only that the director could not carry it. It is
    known by these words and by nothing else, never by its item's source."""
    if not text:
        return False
    said = " ".join(text.split())
    found = said.rfind(": local interaction required;")
    return found > 0 and _LOCAL_ONLY_END.fullmatch(said, found) is not None


def local_only_page(page: Page) -> bool:
    """Whether `page` is the scanner's page of that notice: a question whose text, as it is served, is one
    (`local_only`)."""
    return page.kind == "question" and local_only(_served(page.detail))


def box_noted(page: Page) -> str | None:
    """The scanner's own note of a box or a form under `page`, a question's page, as a code, `box` or `form`
    (`asksrule.noted_box`, of the text as it is served and as its chat's message holds it); None for a page with
    none."""
    return noted_box(_served(page.detail)) if page.kind == "question" else None


MISSED_MENU_AFTER_S = 180  # §4.3 row 19: a menu this long open, with no item and no viewer, is one the scanner missed
GATEWAY_TITLE = "agent-inbox"  # the asker of the gateway's own notices
PI_UNREAD = "pi-unread-"  # the head of the check of a remote whose Pi sessions' files cannot be read (C8.13)
_MENU_SUBSTATE = "interactive-menu"  # agent-deck's substate of a session whose pane shows a menu
_MENU_ASK = "Menu open {minutes} min, not read by the scanner"  # §4.3 row 19
_NOTICE_ACTIONS = ("review-router", "undelivered")  # C1.1's `notice_action`
# The detail of a stale steward STATUS, `conductor-<steward> STATUS unchanged since <stamp> (...)` (the scanner's
# `steward_status_alert`): only that line, from its start, names the steward that went quiet.
_STALE_STEWARD = re.compile(r"conductor-(\S+) STATUS unchanged since ")
_CONDUCTOR_WHERE = re.compile(r"steward/conductor-(.+)")  # the scanner's `where` of a steward it could not read


def _served(text: str) -> str:
    """Pane text, or the scanner's line about it, as it is served: its escape sequences stripped, then C0.4's
    sanitizing (§12.2 item 2)."""
    return sanitize(strip_ansi(text))


def stale_steward(page: Page) -> str | None:
    """The steward that a stale steward STATUS page names (row 14): a `steward` page whose detail, as it is served,
    starts with the scanner's line `conductor-<steward> STATUS unchanged since ...`, with a C0.5 steward name. None for
    any other page."""
    named = _STALE_STEWARD.match(_served(page.detail)) if page.kind == "steward" else None
    return named[1] if named is not None and STEWARD.fullmatch(named[1]) else None


def steward_of(page: Page) -> str | None:
    """The steward whose own conductor session a page is about, which the engine looks up for it: the one a stale
    STATUS line names (`stale_steward`), and the one whose files the scanner could not read, at the `where`
    `steward/conductor-<name>` (the whole-branch review's F10), each a C0.5 steward name. None for any other page."""
    named = _CONDUCTOR_WHERE.fullmatch(page.where)
    if named is not None and STEWARD.fullmatch(named[1]):
        return named[1]
    return stale_steward(page)


def _pane_modal(item: dict) -> None:
    """Make `item` a native modal that only the pane can answer: it holds its session (§4.5), its Reply and Chat are
    shown and disabled, and it says so (§4.3 rows 7, 8, 13 and 19)."""
    item["blocking"] = {"value": True, "how": "modal", "blocks": None}
    item["escapes"].update(reply=needs_pane_escape(None), chat=needs_pane_escape(None))
    item["marks"]["needs_pane"] = ANSWER_IN_PANE


def permission_command(body: str) -> str:
    """A permission dialog's command: its body above the last `Do you want to proceed?` line, verbatim but for the blank
    lines at either end. A body without that line is all command, so that nothing of it is hidden."""
    lines = body.split("\n")
    asks = [index for index, line in enumerate(lines) if line.strip() == PERMISSION_ASK]
    above = lines[:asks[-1]] if asks else lines
    kept = [index for index, line in enumerate(above) if line.strip()]
    return "\n".join(above[kept[0]:kept[-1] + 1]) if kept else ""


def _dialog(text: str) -> tuple[str, bool] | None:
    """`(dialog, clipped)` where `text`, sanitized, is the page of a permission dialog: it
    ends with the dialog's own question, or with the scanner's note (`UNVERIFIED`), after which only white space may
    stand. `dialog` is the text without the note and `clipped` says the note was there; None for any other text."""
    body = text.rstrip()
    clipped = body.endswith(UNVERIFIED)
    dialog = body.removesuffix(UNVERIFIED) if clipped else body
    return (dialog, clipped) if clipped or dialog.endswith(PERMISSION_ASK) else None


def _form(page: Page, dialog: tuple[str, bool] | None, session: Session | None, recorded: str | None) -> str:
    """How `page` is shown: `permission`, `menu`, `prose` or `notice`. Only a question is anything else than a notice:
    a stall, a stale steward STATUS, a held key and an error each take the notice form.
    A permission dialog (`dialog`, from `_dialog`) is judged by its text alone, before the session's substate, since a
    dialog is a menu to agent-deck too. A prose question that no session can be named for would be a chat with none, so
    it is a notice."""
    if page.kind != "question":
        return "notice"
    if dialog is not None:
        return "permission"
    if session is not None and session.substate == _MENU_SUBSTATE:
        return "menu"
    return "prose" if session is not None or recorded is not None else "notice"


# A page's form by the kind and the source it takes (`shape_page`), and each back (`page_form`).
_FORMS = {"permission": ("yesno", "permission"), "menu": ("poll", "menu"), "prose": ("chat", "page"),
          "notice": ("notice", "page")}


def page_form(item: dict) -> str | None:
    """The form that a stored `page:` item took when it was shaped (`shape_page`), by its kind and its source; None for
    any other pair, which no page takes."""
    return next((form for form, shown in _FORMS.items() if shown == (item.get("kind"), item.get("source"))), None)


def recorded_session(page: Page) -> str | None:
    """The session that the scanner recorded for `page`, where that is a C0.5 id; None otherwise."""
    return page.session_id if SESSION_ID.fullmatch(page.session_id) else None


def form_of(page: Page, session: Session | None, kept: str | None = None) -> str:
    """The form that `shape_page` shapes `page` in, `permission`, `menu`, `prose` or `notice`: `kept`, the form of the
    stored item (`page_form`), while it is one of these, and for `permission` while the text is still a dialog's, so
    that a page never moves between the runs with its session's substate (M11 of the whole-branch review); else the
    one decided now (`_form`). The engine reads it first, since a prose question of a named session is its session's
    chat and no `page:` item (CC-9)."""
    dialog = _dialog(_served(page.detail))
    if kept not in _FORMS or (kept == "permission" and dialog is None):
        return _form(page, dialog, session, recorded_session(page))
    return kept


def prose_message(page: Page, chat_id: str, at: float) -> tuple[str, dict]:
    """A prose question's page as the agent's message of its session's chat `chat_id` (§4.3 row 10, CC-9), with the
    source key it is stored under, `prose:<the page's key>`, so that the question is one message however many passes
    page it, and after a restart. Its text is the page's detail as the pane showed it (`format` `pane`), cleaned as
    every page's text is (`_served`); its ask is the question as §6.3 finds it (`prose_parts`), else the whole text,
    since the scanner found a question there; `at` is when the gateway first read the page. No discussion binds it."""
    text = _served(page.detail)
    message = blank_message(chat_id, None, "agent", ts(at))
    message.update(text=text, format="pane", ask=prose_parts(text)[0] or text)
    return f"prose:{page.key}", message


@names_terminal
def shape_page(page: Page, *, session: Session | None, positron_hosts: tuple[str, ...], first_seen: float,
               form: str | None = None, bound: bool = False) -> dict:
    """The `page:` item of a page: all of it but `seq`, `rev`,
    `display_digest` and `tag`, which the store fills. `session` is the catalog's row for the page's session, None when
    the catalog lacks it; `first_seen` is the item's `since` (C1.1). `form` is the form that the stored item took when
    it first registered (`page_form`), which it keeps, so that a page never moves between the rest run and the
    blocking run with its session's substate (M11 of the whole-branch review); None for a page not yet stored, whose
    form is decided now. The detail, the location and the session's title are cleaned before anything reads them.

    A question is shaped by its text, then by its session (§4.3):
    - A text that ends with `Do you want to proceed?`, or with the scanner's note (`UNVERIFIED`), is a permission
      dialog (rows 7 and 8): a `yesno` of source `permission`, with no options, since the
      page names none. Its ask is the dialog's own question. Its command is the text above that question, as written
      but for the blank lines at either end (all of the text where the question has no line of its own), `clipped`
      when the note is there. The whole text is its context, as the pane shows it. Its risk is `risky` by its floor (`PERMISSION_FLOOR`), and a word of the vocabulary in its command raises it to `protected`.
    - Otherwise a question of a session whose substate is `interactive-menu` is a `poll` of source `menu`, with no
      options: a form for the terminal (row 13). Its ask is the text, and its risk is `assess` over it.
    - Any other question is prose (row 10): a `chat` of source `page` whose route is `pane`. Its ask is the last
      sentence of the text that ends in `?` (§6.3, `prose_ask`), or the whole text where none does, since the scanner
      found a question there; the text is its context, as the pane showed it, where it holds more than the ask. It is
      John's turn, it blocks nothing, and it has a chat's quick replies. Its risk is `assess` over the ask, with the
      text but for the ask's sentence, what stands before it and after it, as context (`chats.around_ask`; §6.3; the
      coordinator's ruling on Task 25c, and M8 of the whole-branch review).
    A permission and a menu are modal, and block their session. Each of the three needs the pane: `marks.needs_pane`
    says `Answer at the terminal`, and the escapes it would offer, Reply and Chat on a permission and a menu and Chat on a
    chat, are shown and disabled. A stall, an error, a stale steward STATUS (row 14) and a held key (C8.10: a key the
    scanner withheld from a session, its text the hold's reason and where to answer it) are notices whose ask is the
    text. They stay `routine`, since they ask nothing to protect, block nothing and are never time-sensitive, and the
    steward that a stale STATUS line names is the asker's `steward` and `title` (`stale_steward`). Such a notice shaped
    with the catalog's row of a session offers that session's chat, unheld (C1.2, `escapes.session_chat_escape`): via
    its discussion while `bound` says that the session's chat holds an active discussion binding, else by the
    gateway's direct route; one with no row has no Chat.
    A prose question with no session to name, from the catalog or the scanner, cannot be a chat, which names its
    session: it is a notice that still needs the pane, and says so, and offers no Chat. The engine shapes a prose
    question of a named session as no `page:` item, but as a message of its session's chat (`prose_message`, CC-9);
    the prose form here is the one that a page stored before then took (`page_form`).

    The asker is the catalog's session where there is one; else the session the scanner recorded for the page, when
    that is a C0.5 id, titled by the rest of the location; else none, and no title, since a page that names no session,
    as a host that could not be listed, has none. Its host is the location's: hera for a `local/` location, `steward`
    and `local_scan`. The engine gives the row of the page's owner, the session whose location the page's `where` is
    or lies under (`Page.owner`), so that an error at a session's `/restart`, `/attach` or `direct-` step is that
    session's; for a stale steward page, and for an error at `steward/conductor-<name>`, it gives the steward's own
    conductor session (`steward_of`). `is_positron` says whether the item is Positron's (§13.13), so one whose session
    the catalog lacks is, and so is a page at a session's location that names no session the gateway can tell, since
    it cannot tell (C1.1; the whole-branch review's F10). Only a page about no session, at a host's or the scanner's
    own where (`names_a_session`), given none, is Positron's by its host alone (the coordinator's ruling on Tasks 23
    and 25), so that the scanner's line about a host is shown unless the host is a Positron-only one. Whatever it is
    shaped as, the item keeps the page's kind, `question`, `stall`, `steward`, `held` or `error`, in `native.kind`."""
    text, location = _served(page.detail), sanitize(page.where)
    recorded = recorded_session(page)
    dialog = _dialog(text)
    form = form_of(page, session, form)  # a form decided now, else the one kept
    kind, source = _FORMS[form]
    item = blank_item(page.item_id, kind, source, host_of(location))
    asker = item["asker"]
    if session is not None:
        asker.update(asker_block(session))
    elif recorded is not None:  # the scanner's record names the session and no tool
        asker.update(session_id=recorded, title=location.partition("/")[2] or None)
    # A page about no session, at a host's or the scanner's own where, is Positron's
    # by its host alone; one at a session's location, its owner's row not given,
    # cannot be told apart from Positron's (the whole-branch review's F10).
    nameless = session is None and not page.session_id and not page.owner and not names_a_session(page.where)
    item["positron"] = (asker["host"] in positron_hosts if nameless
                        else is_positron(session, asker["host"], positron_hosts))
    item["since"] = ts(first_seen)
    item["native"].update(dedupe_key=page.key, location=location, kind=page.kind)

    if form == "permission":
        dialog_text, clipped = dialog
        command = permission_command(dialog_text)
        floor, floor_rule = PERMISSION_FLOOR
        item.update(ask=PERMISSION_ASK, context=text, context_format="pane",
                    command={"text": command, "warning": None, "clipped": clipped},
                    risk=assess(ask=PERMISSION_ASK, options=[], command=command, context=text, floor=floor,
                                floor_rule=floor_rule))
        _pane_modal(item)
    elif form == "menu":
        item.update(ask=text, risk=assess(ask=text, options=[], command=None, context=None))
        _pane_modal(item)
    elif form == "prose":
        found = prose_parts(text)[0]
        ask = found or text
        context = text if text != ask else None
        item.update(ask=ask, context=context, context_format=None if context is None else "pane",
                    risk=assess(ask=ask, options=[], command=None,
                                context=None if found is None else around_ask(text)))
        item["escapes"]["chat"] = needs_pane_escape(None)  # no route carries it: present, disabled, via null (C1.2)
        item["chat"] = chat_block(asker["session_id"], "pane", binding=None, turn="john", live_line=None,
                                  quick_replies=quick_replies(ask), last_agent_at=item["since"])
        item["marks"]["needs_pane"] = ANSWER_IN_PANE
    else:
        item["ask"] = text
        if page.kind == "question":  # a question that no session could be named for: still the pane's to answer
            item["marks"]["needs_pane"] = ANSWER_IN_PANE
        elif session is not None:  # a stall, an error, a stale STATUS or a held key of a listed session: its chat
            item["escapes"]["chat"] = session_chat_escape(True, bound)
        if (named := stale_steward(page)) is not None:
            asker.update(title=named, steward=named)
    return item


def shape_pipe(check: str, episode: int, ask: str, now: float, gateway_name: str,
               notice_action: str | None = None) -> dict:
    """The `pipe:<check>:<episode>` item of one of the gateway's own notices (§8.1, C11.8): all of it but `seq`, `rev`,
    `display_digest` and `tag`, which the store fills. `ask` is C11.8's line for the check, which the caller composes
    from `vocab.NOTICE_ASKS`; it is cleaned here all the same, as a page's detail is, its escape sequences stripped and
    then sanitized, since `{cause}` and `{name}` can carry words that the gateway did not write, a subprocess's among
    them. `now` is the notice's `since`. The asker is the gateway itself, with no session, on `gateway_name`, the host
    it runs on.

    A health notice says that the stream itself may be incomplete, so it is time-sensitive, `how` `health`; the two
    that are not are `router-changed` (§4.5) and `pi-unread-<host>` (C8.13), a remote whose Pi sessions' files the
    gateway cannot read, which the scanner still watches. A notice is never blocking and stays `routine`. It is no
    session's and holds none of a session's words, so it is not Positron's. `notice_action` is `review-router` or None
    (C1.1); anything else is a ValueError, and so is a check and an episode that make no id of C0.5."""
    item_id = f"pipe:{check}:{episode}"
    if not ITEM_ID.fullmatch(item_id):  # the id's own prefix leaves its `pipe:` form the only one that can match
        raise ValueError("a gateway notice's id is C0.5's pipe:<check>:<episode>")
    if notice_action is not None and notice_action not in _NOTICE_ACTIONS:
        raise ValueError(f"a notice's action is one of {', '.join(_NOTICE_ACTIONS)}, or none")
    item = blank_item(item_id, "notice", "pipeline", gateway_name)
    item["asker"]["title"] = GATEWAY_TITLE
    health = check != "router-changed" and not check.startswith(PI_UNREAD)
    item.update(since=ts(now), ask=_served(ask), notice_action=notice_action,
                time_sensitive={"value": health, "how": "health" if health else None})
    return item


@names_terminal
def shape_missed_menu(session: Session, *, minutes: int, pane_text: str | None, positron_hosts: tuple[str, ...],
                      first_seen: float) -> dict:
    """The `menu:<session>` item of a menu that the scanner did not read (§4.3 row 19): all of it but `seq`, `rev`,
    `display_digest` and `tag`, which the store fills. It is a `poll` of source `menu` with no options, which needs the
    pane and answers nothing: the dashboard's own signal brought forward, not a second detector. Its ask counts the
    `minutes` that the menu has been open. Its context is the live pane, as the pane reads, sanitized; None where the
    pane is not given or shows nothing. Its risk is `assess` over the ask with the pane as context, which protects
    nothing and can only mark a word that the pane holds. The scanner never read this menu, so it has no location. The
    asker is the catalog's session, and its host the item's; `first_seen` is the item's `since`. A session id outside
    C0.5 is a ValueError."""
    if not SESSION_ID.fullmatch(session.id):
        raise ValueError("a missed menu's id is C0.5's menu:<session>")
    ask = _MENU_ASK.format(minutes=minutes)
    pane = _served(pane_text) if pane_text else ""
    context = pane if pane.strip() else None
    item = blank_item(f"menu:{session.id}", "poll", "menu", session.host)
    item["asker"].update(asker_block(session))
    item["positron"] = is_positron(session, session.host, positron_hosts)
    item.update(since=ts(first_seen), ask=ask, context=context, context_format=None if context is None else "pane",
                risk=assess(ask=ask, options=[], command=None, context=context))
    _pane_modal(item)
    return item


def missed_menus(sessions: dict[str, Session], open_sessions: set[str], first_menu_at: dict[str, float],
                 now: float, *, asked_until: dict[str, float]) -> list[tuple[Session, int]]:
    """The sessions whose menu the scanner missed, each with the whole minutes it has been open (§4.3 row 19): `waiting`
    in the substate `interactive-menu`, with no item open for it (`open_sessions` holds the ids of the sessions that
    have one) and no viewer active in the last minute (§9.2: John is at it, and sees the menu himself), 180 s or more
    after the later of the time `first_menu_at` gives and the time `asked_until` gives, the last at which an item that
    asked the session's question was seen open, so that a form's next tab or a substate that lags an answer raises
    nothing. The minutes still count from `first_menu_at`.
    A session that `first_menu_at` has no time for has not been watched yet, so it is never missed. The caller keeps
    both maps, setting and dropping them as the substate and the items come and go; nothing here changes them. They
    come in the order of `sessions`."""
    missed = []
    for session in sessions.values():
        first = first_menu_at.get(session.id)
        if (first is not None and now - max(first, asked_until.get(session.id, first)) >= MISSED_MENU_AFTER_S
                and session.status == "waiting"
                and session.substate == _MENU_SUBSTATE and session.id not in open_sessions
                and not present(session, now)):
            missed.append((session, int((now - first) // 60)))
    return missed
