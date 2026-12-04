"""The fixed rule of what a chat's turn asks John (the contracts' C1.8, rule 11; John's decision of 2026-12-01, J93):
whether the turn puts to him, at its end, an open question that only words of his own can answer, and, for a page
of the scanner's, whether it ends in a question of any form that he is to answer.

J93: "I only want to see poll questions and yes/no questions. The only time a chat question should be presented to
me is if it's important and it's really, genuinely asking me an actual question that needs my long-form response."
A model reads that where a turn may be given to one (`asksmodel`). This rule reads it where none may, a Positron
item's turn, an unlisted session's, one with a secret-looking sign, one too long, and where the model's call
failed. It is strict and errs towards not shown: a turn that it lets through is in the stream and may notify, and
one that it keeps out is still in its chat, reached from the Fleet.

`needs_words` holds a turn to all four of these:

1. **Its last sentence is a question.** The last sentence of the turn outside its code, as `shape.chats` cuts a
   prose message, ends in a question mark. A question in the middle of a turn that goes on to report or to explain
   is not what the turn ends by asking.
2. **The question is an open one.** It begins with a question word, `what`, `which`, `who`, `whom`, `whose`,
   `where`, `when`, `why` or `how`, after at most one conjunction (`And how ...`) or one short lead-in that a comma
   or a colon ends (`One question: how ...`, `For the migration, which ...`). A question that begins any other
   way, `May I ...?`, `Should the gateway ...?`, `Is it ...?`, can be settled by a yes or a no, or by an approval,
   which a yes/no question carries and a chat need not.
3. **It is no sign-off, no request for a go-ahead and no choice.** Not one of the turns of phrase by which a
   session offers more work or ends a report (SIGN_OFFS: `What would you like me to do next?`, `What do you
   think?`, `What else?`), not one that asks only whether to go on (GO_AHEADS: `How shall I proceed?`), and not a
   `Which ...` that names its own alternatives with an `or` or asks which of them John wants, which a poll
   carries.
4. **The turn is no report.** It has no Markdown heading and no table row outside its code, no more than
   REPORT_ITEMS list items, and no more than REPORT_CHARS characters: a turn laid out in sections or as a list of
   what was done, or longer than that, reports, whatever it ends with.

`closed_ask` reads the other questions that a turn may end in, for a page of the scanner's alone
(`currency.asks`). The scanner pages what it found as a question in a pane and what no card and no discussion
carries, so its session's chat is the one place where such a question can reach John. It holds a turn to these:

1. **Its last sentence is a question**, as above, once what a question's box draws around its question is set
   aside (BOX_LINES: pi-ask-user's `Context (2 lines) - ctrl+e expand` and the scanner's `Options: 1. ...; 2.
   ...`), and a pointer that the pane draws after it.
2. **It is no sign-off** (SIGN_OFFS), and **the turn is no report**, as above.
3. **It is a yes or no, a go-ahead or a choice**, and no open question: a question of a box, whatever its words;
   one that begins with no question word (`Shall I migrate it now?`, `Do you approve the plan?`); a request for a
   go-ahead (GO_AHEADS); or a `Which ...` that asks for a pick. An open question is `needs_words`'s to read, and
   the model's.

And a page under which the scanner itself wrote that a box or a form stands open in the session (BOX_NOTE:
`(pi-ask-user's box: answer in the session.)`, `(Pi's input form: answer in the session.)`) is a closed ask
whatever it reads: the session waits on John at that box. What the gateway makes of that clause is rule 11's
(`currency.asks_by`): no row, since only the session's terminal answers such a box, and Health's word that the
session waits. `noted_box` says which of the two the note names.

Nothing here reads a model, a file or the store; it reads the turn's text alone, in this process.
"""
import re

from agent_inbox.shape.chats import _CLOSERS, _LIST_ITEM, _MARKER, _ONE_LINE, _QUOTE_MARKS, _blocks, _sentences

REPORT_CHARS = 3000  # a turn longer than this is taken for a report, whatever it ends with
REPORT_ITEMS = 8  # and so is one with more list items than this
LEAD_IN_MOST = 40  # the most characters of a lead-in before the question word, the comma or colon that ends it apart

_FENCE = re.compile(r"[ \t]*```")
_QUESTION_WORD = r"(?:what|which|who|whom|whose|where|when|why|how)\b"
# An open question's beginning: at most one conjunction, or one short lead-in that a comma or a colon ends, and
# then the question word. Emphasis and an opening quote before it are passed over.
_OPEN = re.compile(
    r"[\s*_\"'(\[]*(?:(?:and|so|but|then|now|also|or)[ \t]+|[^,:?]{1,%d}[,:][ \t]+)?[*_\"'(\[]*(?P<word>%s)"
    % (LEAD_IN_MOST, _QUESTION_WORD), re.IGNORECASE)
# The turns of phrase of an offer of more work and of a sign-off, wherever they stand in the question: noise,
# whatever form the question has. A question that asks what John would like to say or to have, `What would you like
# to clarify?`, is none.
SIGN_OFFS = (
    r"\b(?:want|like|need|wish|have) me to\b", r"\b(?:like|want|wish) to (?:do|proceed)\b",
    r"\b(?:i|we)\b[^?]*\bnext\W*$", r"\bwhat(?:'s| is| comes)? next\b", r"\bnext steps?\W*$",
    r"\b(?:anything|something|what|where) else\b",
    r"\bhow (?:can|may|could) i (?:help|assist)\b", r"\bwhat do you (?:think|say|reckon)\b",
    r"\b(?:any )?thoughts\W*$", r"\bhow (?:does|do) (?:that|this|it|these|those) (?:sound|look|seem)\b",
    r"\blet me know\b",
)
# And of a request for a go-ahead: a yes or no in substance, whatever word it begins with.
GO_AHEADS = (
    r"\b(?:shall|should|can|could|may) (?:i|we) (?:proceed|continue|go on|go ahead|start)\b", r"\bproceed\b",
)
_SIGN_OFF = re.compile("|".join(SIGN_OFFS), re.IGNORECASE)
_GO_AHEAD = re.compile("|".join(GO_AHEADS), re.IGNORECASE)
# What makes a `Which ...` a choice among what the turn names: its alternatives, or a word that asks for a pick.
_PICK = re.compile(r"\bor\b|\b(?:do you (?:want|wish)|would you (?:like|prefer|rather)|you(?:'d| would) like|prefer)\b",
                   re.IGNORECASE)


def last_sentence(text: str | None) -> str | None:
    """The last sentence of `text` outside its code, as a prose message is cut (`shape.chats`): without a
    blockquote's markers, and a list item's or a heading's; None for no text, and for one with no sentence."""
    if not text:
        return None
    found = [sentence for _, block in _blocks(text) for _, sentence in _sentences(block)]
    if not found:
        return None
    return _MARKER.sub("", _QUOTE_MARKS.sub("", found[-1]).strip())


def is_report(text: str) -> bool:
    """Whether `text` is laid out as a report (the module's fourth clause): it holds a Markdown heading or a table
    row outside its code, more than REPORT_ITEMS list items there, or more than REPORT_CHARS characters."""
    if len(text) > REPORT_CHARS:
        return True
    fenced, items = False, 0
    for line in text.split("\n"):
        if _FENCE.match(line):
            fenced = not fenced
        elif not fenced and _ONE_LINE.match(line):
            return True
        elif not fenced and _LIST_ITEM.match(line):
            items += 1
    return items > REPORT_ITEMS


# What a question's box draws around its question, as the scanner pages a box, at the end of a page: pi-ask-user's
# context line (`shape.cards._PI_CONTEXT_HINT`), on the question's own line or under it, and the options on a line
# of their own.
BOX_LINES = (r"[ \t\n]+Context \(\d+ lines?\)[^\n]*expand", r"\n[ \t]*Options:[^\n]*(?:\n[ \t]+[^\n]*)*")
_BOX_END = re.compile(r"(?:%s)\s*\Z" % "|".join(BOX_LINES))
# The scanner's own note under a page whose session shows a box or a form: where to answer it.
BOX_NOTE = r"\([^()\n]*\b(?:box|form): answer in the session\.\)"
_BOX_NOTE = re.compile(r"(?:\A|\n)[ \t]*%s\s*\Z" % BOX_NOTE)
_BOX_NOTED = re.compile(r"\b(box|form): answer in the session\.\)\s*\Z")  # which of the two the note names
_POINTERS = "\u2192\u203a\u00bb"  # what a pane may draw after a question: an arrow, a prompt's mark


def _question(text: str | None) -> tuple[str, re.Match | None] | None:
    """The last sentence of `text` where it is a question, with its opening as an open question's (`_OPEN`), None
    for one that begins no such way; None for a turn that does not end in a question. A pointer that the pane drew
    after the turn's last line (`_POINTERS`) is passed over."""
    sentence = last_sentence(text.rstrip(_POINTERS + " \t\n") if text else text)
    if sentence is None or not sentence.rstrip(_CLOSERS + " \t").endswith("?"):
        return None
    return sentence, _OPEN.match(sentence)


def _picks(sentence: str, opening: re.Match) -> bool:
    """Whether the open question `sentence` is a `Which ...` that asks for a pick among what the turn names."""
    return opening["word"].lower() == "which" and _PICK.search(sentence) is not None


# The clause by which `needs_words` read a turn (`words_clause`): OPEN_QUESTION alone says that it needs John's
# words; each other names the first of the module's first four clauses that the turn failed, in their order.
OPEN_QUESTION = "open_question"
WORDS_CLAUSES = (OPEN_QUESTION, "no_question", "closed_question", "sign_off", "go_ahead", "pick", "report")
# And the clause by which `closed_ask` found a page a closed ask (`closed_clause`).
CLOSED_CLAUSES = ("page_box_note", "page_box", "page_go_ahead", "page_pick", "page_yes_no")


def words_clause(text: str | None) -> str:
    """The clause by which the fixed rule reads the turn `text` for the words it needs, one of WORDS_CLAUSES:
    `open_question`, a turn that ends by asking John an open question which only words of his own can answer; or
    the first clause that it fails: `no_question`, its last sentence is none, as for no text; `closed_question`,
    one that begins with no question word; `sign_off` and `go_ahead`; `pick`, a `Which ...` that asks for a choice
    among what the turn names; `report`, a turn laid out as one. A code, never a word of the turn."""
    found = _question(text)
    if found is None:
        return "no_question"
    sentence, opening = found
    if opening is None:
        return "closed_question"
    if _SIGN_OFF.search(sentence) is not None:
        return "sign_off"
    if _GO_AHEAD.search(sentence) is not None:
        return "go_ahead"
    if _picks(sentence, opening):
        return "pick"
    return "report" if is_report(text) else OPEN_QUESTION


def needs_words(text: str | None) -> bool:
    """Whether the turn `text` ends by asking John an open question that only words of his own can answer, by the
    fixed rule (the module's first four clauses; `words_clause`). False for no text."""
    return words_clause(text) == OPEN_QUESTION


def closed_clause(text: str | None) -> str | None:
    """The clause by which the turn `text` is a closed ask, one of CLOSED_CLAUSES, or None for a turn that is
    none: `page_box_note`, a page that the scanner noted a box or a form under; `page_box`, a question of a box,
    whatever its words; `page_go_ahead`, a request for a go-ahead; `page_pick`, a `Which ...` that asks for a
    pick; `page_yes_no`, a question that begins with no question word. A code, never a word of the turn."""
    if not text:
        return None
    if _BOX_NOTE.search(text) is not None:
        return "page_box_note"
    asked, boxed = text, False
    while (cut := _BOX_END.search(asked)) is not None:
        asked, boxed = asked[:cut.start()], True
    found = _question(asked)
    if found is None:
        return None
    sentence, opening = found
    if _SIGN_OFF.search(sentence) is not None or is_report(asked):
        return None
    if boxed:
        return "page_box"
    if _GO_AHEAD.search(sentence) is not None:
        return "page_go_ahead"
    if opening is None:
        return "page_yes_no"
    return "page_pick" if _picks(sentence, opening) else None


def noted_box(text: str | None) -> str | None:
    """Which of the two the scanner's own note under the page `text` names, `box` or `form`, the note's own word
    and a code; None for a text that ends in no such note (`closed_clause`'s `page_box_note`)."""
    if not text or _BOX_NOTE.search(text) is None:
        return None
    return _BOX_NOTED.search(text)[1]


def closed_ask(text: str | None) -> bool:
    """Whether the turn `text` ends in a yes or no, a request for a go-ahead, a choice or a question's box, by the
    fixed rule (the module's last three clauses), or is a page that the scanner noted a box or a form under: the
    questions that are John's to answer and need no words of his own (`closed_clause`). False for no text, and for
    an open question outside a box, which `needs_words` reads."""
    return closed_clause(text) is not None
