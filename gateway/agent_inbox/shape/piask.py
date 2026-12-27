"""A Pi session's pending `ask_user` call as an item (the contracts' C8.13, C8.15, C1.3): what `readers.pinative`
read of the session's own file, shaped as the question that it is.

The item is a `poll` of source `menu`, as the card that the director makes of the same box is, and as the page of a
menu that the router could not drive is: its id is C0.5's `page:` and the first 32 hex of the call's key
(`readers.pinative.call_key`, over the session's id and the call's id), so that it is the same item for as long as the
call is, and another call has another. It holds its session, which is stopped inside the tool, so it is in the
blocking run. `native.kind` is `question`, by which it holds its session's place against a missed menu
(`withdrawal.asks`); `native.tool_use_id` is the call's id, which no scanner's page has, and by which the item is
told from one (`piasks.is_native`); it has no location and no scanner's key, since the scanner never read it, so that
no rule that reads a pass judges it and the day's reconciliation does not count it.

**What the inbox answers** (C8.15). The gateway itself chooses an option in the box (`executors.native`), so a call
that one choice answers has its options enabled, each under the number that the box gives it, and no mark: a tap
answers it. `answerable` says which calls those are, and for every other why not, in words that say what to do:
the reason is the item's `marks.needs_pane`, and that of each of its options, all listed and disabled. An option
after the ninth is disabled alone, since the box takes a digit for the first nine. A batch of several such
questions is answered a question at a time, as a form (`as_form`, `shape_form`; C8.18). The typed answer is never the
inbox's choice: the item's Chat is present and disabled, and says so, and so is its Reply, but where the box has the
row of a typed answer and the inbox answers the call: there the Reply is enabled, via `native-text`, and the gateway
types John's own words into the box (C8.19). A form's step is such a box where that question's own page or tab has
the row, and its Reply is enabled so too; its review takes no words.

Every text is the session's, so each is cleaned as pane text is, its escape sequences stripped and then C0.4's
sanitizing; and the item is Positron's as its session is (`is_positron`), its words then withheld wherever it is
pushed or listed (C1.6). The shaper reads no stored state: the engine keeps the lifecycle (`piasks`).
"""
from agent_inbox.clock import ts
from agent_inbox.ids import TMUX_NAME
from agent_inbox.model import SELECT_MANY, blank_item, option
from agent_inbox.formsteps import QUESTIONS_MOST, Progress, fit
from agent_inbox.questionbridge import chat_words, one_tap, shown
from agent_inbox.readers.catalog import Session, is_positron
from agent_inbox.readers.pinative import Asked, call_key
from agent_inbox.sanitize import exact_line, sanitize, strip_ansi
from agent_inbox.shape.common import asker_block
from agent_inbox.shape.risk import assess
from agent_inbox.vocab import (ANSWER_IN_PANE, EDITOR_HOLDS, EDITOR_OPEN, NO_TERMINAL, REVIEW_ASK, SEVERAL_CHOICES,
                               SEVERAL_QUESTIONS, SUBMIT_ANSWERS, TYPED_ANSWER, GatewayError)

NATIVE_TEXT = "native-text"  # the via of a Reply that the gateway itself types into the question's box (C8.19, C1.2)
NO_QUESTION = "A question is open at the terminal"  # the ask of a call that names no question of its own
OPTIONS_MOST = 99  # an option's key is its number, and C0.5's key of a number has two digits
DIGITS_MOST = 9  # the options that the box takes a digit for: the others are not answered from the inbox (C8.15)
CALL_ID_MOST = 200  # the most of a call's id that the item keeps


def native_id(session_id: str, call_id: str) -> str:
    """The id of the item of the call `call_id` of the session `session_id`."""
    return "page:" + call_key(session_id, call_id)[:32]


def _served(text: str | None) -> str | None:
    """A text of the session's as it is served; None for none, and for one of which nothing is left."""
    return (sanitize(strip_ansi(text)).strip() or None) if text else None


served = _served  # for the executor, which compares what the record holds with what the item shows


def types_whole(label: object, title: object) -> bool:
    """Whether the gateway types `label`, an option's as the item serves it, for a tap on that option (CC-196):
    it is the session's own `title` of the option to the letter, its ends trimmed, so that what is typed is what
    the session called it and no form that the sanitizer gave it; and it is a line that is typed as it stands,
    every character of it and nothing else (`sanitize.exact_line`, a typed answer's own rule; C8.19): one line of
    1 to 500 characters, with no run of spaces, nothing that no screen shows and nothing that reads as a
    credential."""
    if not isinstance(label, str) or not isinstance(title, str) or label != title.strip():
        return False
    try:
        return exact_line(label) == label
    except GatewayError:
        return False


def answerable(session: Session, asked: Asked) -> str | None:
    """Why the inbox does not answer the call `asked` of `session`, as the item says it; None where it does, by a
    choice of one of its options (C8.15). In order: the call asks several questions together and is not one that
    the inbox answers a question at a time (SEVERAL_QUESTIONS; `as_form`, C8.18);
    its question takes several choices (SEVERAL_CHOICES); it has no option and no question either, so that the
    form it is asked by cannot be known for its own (TYPED_ANSWER); it has options and no question, an option of
    which nothing is left once it is cleaned, or more
    options than the item numbers, so that the item's numbers are not the box's; or one option alone, to which the
    pointer cannot be seen to move, so that its box cannot be proved live; or it asks for an overlay, whose box
    the gateway does not read (ANSWER_IN_PANE, each); or its session
    has no tmux session's name that the gateway may give to tmux (NO_TERMINAL, `ids.TMUX_NAME`).

    A call with a question and NO option is one that the inbox answers (CC-166; John's J189), by no choice: only
    words of John's own answer it, and the gateway types them into Pi's own input form, where pi-ask-user asks
    such a question whatever the call says of a typed answer or of an overlay (C8.19)."""
    if asked.batch:
        if not as_form(asked):
            return SEVERAL_QUESTIONS
    elif asked.multiple:
        return SEVERAL_CHOICES
    elif not asked.options:
        if _served(asked.question) is None:
            return TYPED_ANSWER
    elif _served(asked.question) is None or not 2 <= len(asked.options) <= OPTIONS_MOST or asked.overlay \
            or any(_served(title) is None for title, _ in asked.options):
        return ANSWER_IN_PANE
    return no_terminal(session)


def as_form(asked: Asked) -> bool:
    """Whether `asked`, a call that asks several questions together, is one that the inbox answers a question at
    a time (C8.18): two to QUESTIONS_MOST questions, which its box numbers by one digit each, no two with the same
    words; each with its words left once cleaned, at least two options and no more than the item numbers, every
    option's title left once cleaned, and one choice for its answer, by the call's own word of each (`batch_multiple`);
    and no overlay asked for."""
    batch = asked.batch
    return (2 <= len(batch) <= QUESTIONS_MOST and not asked.overlay
            and len(asked.batch_multiple) == len(batch) and not any(asked.batch_multiple)
            and all(_served(question) is not None and 2 <= len(options) <= OPTIONS_MOST
                    and all(_served(title) is not None for title, _ in options) for question, _, options in batch)
            and len({_served(question) for question, _, _ in batch}) == len(batch))


def _titled(options: tuple[tuple[str, str | None], ...]) -> list[tuple[str, str | None]]:
    """The options as they are served, in order, each its title and its description; one whose title has nothing
    left is left out."""
    served = [(_served(title), _served(description)) for title, description in options[:OPTIONS_MOST]]
    return [(title, description) for title, description in served if title is not None]


def _batch(asked: Asked) -> str:
    """The questions of a call that asks several together, as Markdown: a numbered list, each question with its
    context and its options under it."""
    parts = []
    for number, (question, context, options) in enumerate(asked.batch, 1):
        lines = [f"{number}. {_served(question) or NO_QUESTION}"]
        if (context := _served(context)) is not None:
            lines += ["", *(f"   {line}" if line else "" for line in context.split("\n"))]
        titled = _titled(options)
        if titled:
            lines += ["", *(f"   - {title}" + ("" if description is None else f": {description}")
                            for title, description in titled)]
        parts.append("\n".join(lines))
    return "\n\n".join(parts)


def no_terminal(session: Session) -> str | None:
    """Why the inbox does not answer in this session's pane, None where it does: a session with no tmux
    session's name that the gateway may give to tmux says so (NO_TERMINAL, `ids.TMUX_NAME`)."""
    return None if isinstance(session.tmux_session, str) and TMUX_NAME.fullmatch(session.tmux_session) else NO_TERMINAL


def shape_native(session: Session, call_id: str, asked_at: float | None, ask: str | None, context: str | None,
                 titled: list[tuple[str, str | None]], *, positron_hosts: tuple[str, ...], first_seen: float,
                 needs: str | None = ANSWER_IN_PANE, typed: bool = False, editor: str | None = None,
                 titles: tuple = (), many: bool = False, command: dict | None = None, floor: str = "routine",
                 floor_rule: str | None = None) -> dict:
    """The item of a session's own open call, whichever tool's: all of it but `seq`, `rev`, `display_digest` and
    `tag`, which the store fills. `ask`, `context` and the options `titled` are given as they are served, cleaned
    already; an `ask` of None is NO_QUESTION. The options are keyed by their numbers from 1, none recommended.
    `needs` is why the inbox does not answer the call, and then the item's mark and the reason of each of its
    options, all disabled, and of its Reply and its Chat; None for a call that it answers, whose options are
    enabled, those after the DIGITS_MOST-th apart, and whose Reply and Chat alone are disabled, as TYPED_ANSWER
    says; but with `typed`, for a call that the inbox answers and whose box has the row of a typed answer, its
    Reply is enabled, via NATIVE_TEXT: John's own words, typed there by the gateway itself (C8.19). A call with
    no options that the inbox answers is such a one, and its item has no option at all: its Reply is the one way
    to answer it (CC-166). `editor` says that a look saw the box of a call that the inbox answers at its editor
    of a typed answer, where no list stands to choose from (CC-168): `words`, and every option and the Reply are
    disabled with EDITOR_HOLDS; `empty`, and the Reply stays as it is, while each option stays live that a tap
    answers at the list and whose label the gateway types (`types_whole`, against `titles`, the session's own
    title of each option in order), since a tap on it is then sent as his typed answer, that label (CC-196;
    John's J237), and the item says so, `options_via` NATIVE_TEXT, which no other item has; every other option
    there is disabled with EDITOR_OPEN, and so is every one where the box has no row of a typed answer for the
    gateway to type into, or `titles` are not given for every option. The item has no mark for either, and
    stays a row. `many` says that the question takes several
    options, and the item's `select` is then `many` (C1.1; CC-179), whether or not the inbox answers it. `command`
    is the item's command, where its call has one. Its risk is `assess` over the ask, the options and the
    command's text, with the context as context, from `floor` and `floor_rule`, the level that the kind of call
    gives its item and the rule that names it. Its `since` is the time of the call's own entry, `asked_at`, where it gives one that is not after
    `first_seen`, when the gateway first saw the call, and else `first_seen`: a far host's clock never puts an
    item ahead of hera's."""
    item = blank_item(native_id(session.id, call_id), "poll", "menu", session.host)
    item["asker"].update(asker_block(session))
    item["positron"] = is_positron(session, session.host, positron_hosts)
    item["since"] = ts(first_seen if asked_at is None else min(asked_at, first_seen))
    stands = {"empty": EDITOR_OPEN, "words": EDITOR_HOLDS}.get(editor) if needs is None else None
    # The empty editor takes an option's label as his words (CC-196)
    labels = stands == EDITOR_OPEN and typed and len(titles) == len(titled)
    options = []
    for number, (title, description) in enumerate(titled, 1):
        live = labels and number <= DIGITS_MOST and types_whole(title, titles[number - 1])
        reason = needs if needs is not None else (None if live else stands) if stands is not None \
            else None if number <= DIGITS_MOST else ANSWER_IN_PANE
        options.append(option(str(number), title, description, enabled=reason is None, disabled_reason=reason))
    ask = ask or NO_QUESTION
    item.update(ask=ask, context=context, context_format=None if context is None else "markdown", options=options,
                select=SELECT_MANY if many else None, command=command,
                risk=assess(ask=ask, options=options, command=None if command is None else command["text"],
                            context=context, floor=floor, floor_rule=floor_rule))
    item["blocking"] = {"value": True, "how": "modal", "blocks": None}  # a native modal, as `shape.pages` makes one
    words = {"enabled": False, "via": None, "reason": TYPED_ANSWER if needs is None else needs}
    reply = {"enabled": True, "via": NATIVE_TEXT, "reason": None} if needs is None and typed else dict(words)
    if stands == EDITOR_HOLDS:  # nothing of the inbox's is typed into an editor that holds words (C8.19)
        reply = {"enabled": False, "via": None, "reason": EDITOR_HOLDS}
    item["escapes"].update(reply=reply, chat=dict(words))
    if labels and any(one["enabled"] for one in options):  # a tap there is typed as its option's label (CC-196)
        item["options_via"] = NATIVE_TEXT
    item["marks"]["needs_pane"] = needs
    item["native"].update(kind="question", tool_use_id=(_served(call_id) or item["id"])[:CALL_ID_MOST])
    return item


def shape_pi_ask(session: Session, asked: Asked, *, positron_hosts: tuple[str, ...], first_seen: float,
                 progress: Progress | None = None) -> dict:
    """The item of `asked`, a pending `ask_user` call of `session`: all of it but `seq`, `rev`, `display_digest` and
    `tag`, which the store fills.

    Its ask is the call's question and its context the call's, as Markdown; its options are the call's, in order,
    keyed by their numbers from 1, each with its description, none recommended, OPTIONS_MOST of them at most,
    enabled where the inbox answers the call and else disabled with why (`answerable`). A call that asks several
    questions together (pi-ask-user's `questions`) has as its ask the question given beside them, which is their
    heading there, or the first of them where none is; all of them, each with its context and its options, are its
    context (`_batch`), after the call's own; and it has no options of its own; but a batch that the inbox answers
    a question at a time (`as_form`) is a form, at the step that `progress` says (`shape_form`; C8.18), its heading
    the call's own question and context. A call that names no question at all
    still says that one is open (NO_QUESTION). Its risk is `assess` over the ask and the options, with the context
    as context. Its `since` is the time of the call's own entry, where it gives one that is not after `first_seen`,
    when the gateway first saw the call, and else `first_seen`: a far host's clock never puts an item ahead of
    hera's.

    A call that Pi's question bridge opened (`asked.direct`, its specification checked) is answered through the
    bridge, never by keys (`_shape_direct`)."""
    if asked.direct:
        return _shape_direct(session, asked, positron_hosts=positron_hosts, first_seen=first_seen)
    if asked.terminal_only:
        return shape_native(session, asked.call_id, asked.asked_at, _served(asked.question), _served(asked.context),
                            _titled(asked.options), positron_hosts=positron_hosts, first_seen=first_seen,
                            needs=ANSWER_IN_PANE)
    if asked.batch and as_form(asked):
        heading = "\n\n".join(filter(None, (_served(asked.question), _served(asked.context)))) or None
        steps = [(_served(question), _served(context), _titled(options)) for question, context, options in asked.batch]
        # A page is the box of one question, with the row of a typed answer unless its entry allows none (C8.19).
        typed = asked.batch_freeform if len(asked.batch_freeform) == len(asked.batch) else ()
        return shape_form(session, asked.call_id, asked.asked_at, heading, steps, progress,
                          positron_hosts=positron_hosts, first_seen=first_seen, needs=answerable(session, asked),
                          typed=typed)
    if asked.batch:
        ask = _served(asked.question) or _served(asked.batch[0][0])
        context, titled = "\n\n".join(filter(None, (_served(asked.context), _batch(asked)))), []
    else:
        ask, context, titled = _served(asked.question), _served(asked.context), _titled(asked.options)
    return shape_native(session, asked.call_id, asked.asked_at, ask, context, titled, positron_hosts=positron_hosts,
                        first_seen=first_seen, needs=answerable(session, asked),
                        typed=not asked.batch and (asked.freeform or not asked.options),
                        editor=None if asked.batch else asked.editor,
                        titles=() if asked.batch else tuple(title for title, _ in asked.options),
                        many=not asked.batch and asked.multiple)


SEND = "Send: "  # the head of the label of an option that sends words into the chat, before the words themselves
# The level of risk that a question of Pi's question bridge has by its owner, and the rule that says so.
_BRIDGE_FLOORS = {"warden": ("protected", "warden-confirm"), "propose_goal_draft": ("risky", "goal-draft"),
                  "set_goal_tasks": ("risky", "goal-task-list")}


def _shape_direct(session: Session, asked: Asked, *, positron_hosts: tuple[str, ...], first_seen: float) -> dict:
    """The item of `asked`, a call that Pi's question bridge opened. It says the bridge's own block (`direct`), and
    has no mark: it is answered from the app, whatever the session's terminal shows.

    Where one tap answers it (`questionbridge.one_tap`; CC-222, John's J245, and since CC-226, his J252, a question
    of one choice whatever else it allows) its options are the item's own: keyed `1` to `n` in the specification's
    order, each labelled with its title and described by its description, every one enabled, the box's limit of
    nine digits being no limit of the bridge's; a tap on one is answered as any option is (`api.writes`) and
    delivered as the editor's whole answer of that one choice (`questionbridge.tapped`, `executors.direct`). After
    them comes one more, `Send: <words>`, for each reply that a box tells him to type in the chat instead
    (`questionbridge.chat_words`; CC-274, John's J281). The
    question that such an item asks is the one that it shows (`questionbridge.shown`): of pi-goal-x's goal-draft
    confirmation, the question beside its Completion auditor, which the gateway answers Enabled itself (CC-226,
    John's J254); its risk is assessed over every question all the same.

    Any other is a form (C8.30), at its first question (CC-245; John's J270 of 2026-12-23, of a series that came
    through the bridge with all its questions at once and no button on its row: "Each question should be its own
    card [...] There should only be one approach here."): `form.questions` says each question of the specification
    with its options, keyed and labelled so, `select` `many` where it takes several, `typed` where it takes his own
    words, its context under the call's heading, and its own risk; and the item's own fields are the first one's, as
    a form's step has them (`shape_form`). It is answered whole, by one write that names the bridge's opening
    (`api.writes._check_form`), and never a step at a time: no part of it stands anywhere before that."""
    spec = asked.direct["spec"]
    questions, heading = spec["questions"], spec.get("heading")
    floor, rule = _BRIDGE_FLOORS.get(spec["owner"], ("routine", None))

    def shaped(ask: str, context: str | None, one: dict, over: list[dict]) -> dict:
        """The item of the question `one`, which asks `ask`, its risk assessed over the questions `over`."""
        item = shape_native(session, asked.call_id, asked.asked_at, ask, context, [], positron_hosts=positron_hosts,
                            first_seen=first_seen, needs=None, many=one["allowMultiple"])
        item["options"] = [option(str(number), given["title"], given.get("description"))
                           for number, given in enumerate(one["options"], 1)]
        item["risk"] = assess(
            floor=floor, floor_rule=rule, ask="\n".join([ask, *(q["question"] for q in over)]),
            options=[option(str(i), o["title"], o.get("description")) for q in over
                     for i, o in enumerate(q["options"], 1)],
            context="\n".join(q.get("context", "") for q in over), command=None)
        return item
    if one_tap(spec):
        only = shown(spec)[0]
        item = shaped(heading or only["question"], only.get("context"), only, questions)
        item["options"] += [option(str(number), SEND + words, None)
                            for number, words in enumerate(chat_words(spec), len(item["options"]) + 1)]
    else:
        def step(one: dict) -> dict:
            context = "\n\n".join(filter(None, (heading, one.get("context")))) or None
            return shaped(one["question"], context, one, [one])
        item = step(questions[0])
        item["form"] = {"step": 1, "steps": len(questions) + 1, "review": False, "questions": [
            {**_question(step(one), None, False), "typed": one["allowFreeform"]} for one in questions]}
        item["native"]["question_index"] = 0
    item["direct"] = asked.direct
    return item


def asks_its_call(item: dict) -> bool:
    """Whether `item` asks what its call does, as the page judges it (CC-259; web/src/core/item/wholeForm.ts,
    `saysTheBlock`): true of every item but one of Pi's question bridge that no one tap answers, and of that one where
    its form says each question of the bridge's block, its words, its options in order and what it takes. The page
    asks no other: it says `Answer at the terminal`. `_shape_direct` makes the form of the block, so that false is a
    fault of the gateway's own."""
    if not item.get("direct") or one_tap(item["direct"]["spec"]):
        return True
    said, asked = (item["form"] or {}).get("questions") or [], item["direct"]["spec"]["questions"]
    return len(said) == len(asked) and all(
        one["ask"] == own["question"] and one["typed"] == own["allowFreeform"]
        and (one["select"] == SELECT_MANY) == own["allowMultiple"]
        and [(o["key"], o["label"]) for o in one["options"]]
        == [(str(n), o["title"]) for n, o in enumerate(own["options"], 1)]
        for one, own in zip(said, asked))


# A call of several questions, answered a question at a time (C8.18).

ALL_QUESTIONS = "**All {n} questions**"  # the line over the list of a form's questions, in its context
THIS_QUESTION = "*this question*"  # said in that list of the question that the item now asks
AT_TERMINAL = "*answered at the terminal*"  # and of one behind it whose answer the gateway never saw chosen
SKIPPED = "Skipped"  # and the answer, in it, of a question of the bridge's that he skipped


def _listing(questions: list[str | None], progress: Progress) -> str:
    """A form's questions as Markdown, for its context: under ALL_QUESTIONS a numbered list, each question with
    the answer chosen for it in bold, THIS_QUESTION for the one that the item asks, AT_TERMINAL for one behind
    it, or at the review, with no answer that the gateway saw, and nothing for one still to come."""
    lines = []
    for number, question in enumerate(questions, 1):
        answer = _served(progress.answers[number - 1])
        said = (THIS_QUESTION if number == progress.step else f"**{answer}**" if answer is not None
                else AT_TERMINAL if number < progress.step else None)
        lines.append(f"{number}. {question or NO_QUESTION}" + ("" if said is None else f" {said}"))
    return ALL_QUESTIONS.format(n=len(questions)) + "\n\n" + "\n".join(lines)


def shape_form(session: Session, call_id: str, asked_at: float | None, heading: str | None,
               steps: list[tuple[str | None, str | None, list[tuple[str, str | None]]]], progress: Progress | None,
               *, positron_hosts: tuple[str, ...], first_seen: float, needs: str | None,
               typed: tuple[bool, ...] = (), many: tuple[bool, ...] = ()) -> dict:
    """The item of a call of several questions that the inbox answers a question at a time, whichever tool's
    (`shape_native`; C8.18): C1.2's Form, at the step that `progress` says, the first where it says none or is
    not of as many questions (`formsteps.fit`). `steps` are the call's questions, each its words, its own
    context and its options, as they are served. At a question's step the item's ask and options are that
    question's; at the last, the review, its ask is REVIEW_ASK and its one option SUBMIT_ANSWERS. Its context is
    `heading`, the call's own words over them all, then the step's own context, then every question with the
    answer chosen so far (`_listing`). `form` has `step`, `steps` and `review`, the steps one more than the questions,
    and `native.question_index` the step from 0, as a card's of a form has them. `typed` says of each question
    whether its own page or tab has the row of a typed answer: at such a question's step the item's Reply is
    enabled, via NATIVE_TEXT, as a box of one question's is (C8.19); at any other, and at the review, it is not.
    An answer that he typed stands in the list of questions as an option's label does. `many` says of each
    question whether it takes several options: at such a question's step the item's `select` is `many` (CC-179),
    and its answer stands in the list as the labels chosen, joined as the dialog's review joins them.

    `form.questions` says all the call's questions at once, so that the form can be answered whole (C8.30): one
    entry a question, in order (`_question`), while the item stands at a question; null at the review, where
    nothing is left to choose."""
    progress = fit(progress, len(steps))
    review = progress.step > len(steps)
    typed = typed if len(typed) == len(steps) else (False,) * len(steps)
    many = many if len(many) == len(steps) else (False,) * len(steps)

    def shaped(ask: str | None, context: str | None, titled: list[tuple[str, str | None]], number: int) -> dict:
        return shape_native(session, call_id, asked_at, ask, context, titled, positron_hosts=positron_hosts,
                            first_seen=first_seen, needs=needs, typed=number > 0 and typed[number - 1],
                            many=number > 0 and many[number - 1])
    ask, own, titled = (REVIEW_ASK, None, [(SUBMIT_ANSWERS, None)]) if review else steps[progress.step - 1]
    context = "\n\n".join(filter(None, (heading, own, _listing([step[0] for step in steps], progress))))
    item = shaped(ask, context, titled, 0 if review else progress.step)
    questions = None if review else [
        _question(shaped(words, "\n\n".join(filter(None, (heading, its))) or None, rows, number),
                  _served(progress.answers[number - 1]) if number < progress.step else None, number < progress.step)
        for number, (words, its, rows) in enumerate(steps, 1)]
    item["form"] = {"step": progress.step, "steps": len(steps) + 1, "review": review, "questions": questions}
    item["native"]["question_index"] = progress.step - 1
    return item


def closed_series(item: dict, answers: list[dict]) -> dict:
    """`item`, a series of the bridge's (`_shape_direct`), as it closes once the bridge has taken `answers`, one a
    question: at its review, as a form answered at the terminal closes (`shape_form`; `executors.native._write`), so
    that the history lists every question with what he answered: the titles chosen, his words, each on one line, and
    his note, or SKIPPED."""
    spec, said = item["direct"]["spec"], []
    for one, given in zip(spec["questions"], answers):
        titles = ", ".join(one["options"][int(key) - 1]["title"] for key in given.get("choices", ()))
        words = [" ".join(given[part].split()) for part in ("text", "comment") if part in given]
        said.append(" \u00b7 ".join(filter(None, (titles, *words))) or SKIPPED)
    steps = len(said) + 1
    listed = _listing([one["question"] for one in spec["questions"]], Progress(steps, tuple(said)))
    return {**item, "ask": REVIEW_ASK, "context": "\n\n".join(filter(None, (spec.get("heading"), listed))),
            "context_format": "markdown", "options": [option("1", SUBMIT_ANSWERS)], "select": None,
            "form": {"step": steps, "steps": steps, "review": True, "questions": None},
            "native": {**item["native"], "question_index": steps - 1}}


def _question(step: dict, answered: str | None, done: bool) -> dict:
    """One entry of `form.questions` (C1.2, C8.30), of `step`, the item that `shape_native` makes of that question
    alone, its context the call's heading and the question's own with no list of answers: `ask`, `context` and
    `options` are that item's, every option as it stands there, a disabled one too; `select` is `many` for a
    question that takes several options and else null; `typed`, whether the question takes his own words, as
    that item's Reply is enabled via NATIVE_TEXT; `risk`, that item's level. `done` says that the question is
    before the form's step, and `answered` is then the answer kept for it, null where none is kept and for
    every question that is not `done`."""
    reply = step["escapes"]["reply"]
    return {"ask": step["ask"], "context": step["context"], "options": step["options"], "select": step["select"],
            "typed": reply["enabled"] is True and reply["via"] == NATIVE_TEXT, "risk": step["risk"]["level"],
            "done": done, "answered": answered}
