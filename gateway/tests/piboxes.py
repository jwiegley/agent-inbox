"""pi-ask-user's single-select box as it draws it, for the tests of what the gateway reads of a screen (C8.15): a
port of the lines that its source makes (`index.ts`'s `renderInlineLayout`, `buildListLines`, `frameBodyLines` and
the two borders; `single-select-layout.ts`'s `renderSingleSelectRows`), without their colours, which a capture of a
pane does not carry. It is made from the source as read, not from a run of it."""
import math
import textwrap

ARROW, RULE, BAR = "\u2192", "\u2500", "\u2502"
VERSION = "0.17.2"
HELP = ("type filter \u2022 ctrl+h erase \u2022 \u2191\u2193 navigate \u2022 enter select \u2022 "
        "esc clear/cancel \u2022 ctrl+c cancel")
# The same with a context opened (`updateHelpText`: the context's own hint and the prompt's scrolling).
HELP_OPENED = ("type filter \u2022 ctrl+e collapse context \u2022 PgUp/PgDn prompt \u2022 ctrl+h erase \u2022 "
               "\u2191\u2193 navigate \u2022 enter select \u2022 esc clear/cancel \u2022 ctrl+c cancel")


def wrapped(text, width):
    """`wrapText`: white space made one space, then wrapped by words."""
    text = " ".join(text.split())
    return textwrap.wrap(text, max(1, width), break_long_words=True) or [""]


def matching(options, query):
    """`fuzzyFilter` (pi-tui's `fuzzy.js`) as far as a test needs it: the `options`, each a title and a description
    or None, that `query` matches, in their order: every word of it found letter after letter, in that order and
    whatever the case, in the title and the description; all of them for a query of white space alone. The list
    shows those, numbered anew from 1."""
    words = query.lower().replace("/", " ").split()

    def found(word, text):
        rest = iter(text)
        return all(letter in rest for letter in word)
    return [(title, description) for title, description in options
            if all(found(word, f"{title} {description or ''}".lower()) for word in words)]


def rows_of(options, selected, width, *, freeform=True, comment=None, max_rows=None, hide=False):
    """`renderSingleSelectRows`: the rows of the list, the window about the selected one where they do not fit."""
    width = max(12, width)
    items = [("option", title, description) for title, description in options]
    if comment is not None:
        items.append(("comment", f"[{'\u2713' if comment else ' '}] Add extra context after selection", None))
    if freeform:
        items.append(("freeform", "Type something. \u2014 Enter a custom response", None))
    blocks = []
    for index, (kind, title, description) in enumerate(items):
        pointer = ARROW if index == selected else " "
        prefix = f"{pointer}   " if kind != "option" else f"{pointer} {index + 1}. "
        lines = [(prefix if n == 0 else " " * len(prefix)) + part
                 for n, part in enumerate(wrapped(title, max(8, width - len(prefix))))]
        if kind == "option" and description and not hide:
            lines += ["      " + part for part in wrapped(description, max(8, width - 6))]
        blocks.append([line.rstrip() for line in lines])
    everything = [line for block in blocks for line in block]
    if not max_rows or len(everything) <= max_rows:
        return everything
    indicator = f"  ({selected + 1}/{len(items)})"
    available = max_rows - 1 if max_rows > 1 else 1
    chosen = blocks[selected]
    if len(chosen) >= available:
        return (chosen[:available] + ([indicator] if max_rows > 1 else []))[:max_rows]
    start, end, used = selected, selected + 1, len(chosen)
    while True:
        if end < len(blocks) and used + len(blocks[end]) <= available:
            used += len(blocks[end])
            end += 1
        elif start > 0 and used + len(blocks[start - 1]) <= available:
            start -= 1
            used += len(blocks[start])
        else:
            break
    return ([line for block in blocks[start:end] for line in block] + [indicator])[:max_rows]


def box(question, options, *, selected=0, width=80, query="", comment=None, freeform=True,
        context=None, title="ask_user", max_rows=12, indent="", opened=None, keys=HELP):
    """The lines of the box of one question as an inline prompt draws it at `width`: `options` each a title and a
    description or None; `selected` the row the pointer is on, from 0; a wide box is drawn in two columns, as
    the box itself chooses; `query` what was typed into the filter; `comment` the comment row's
    state, None for none; `indent` put before every line, as an overlay's box stands in from the left; `keys` the
    words of its line of keys. `options` are the ones that the list SHOWS: for a `query` that matches none
    (`matching`) there are none, and the list then says so, with the comment's row and the typed answer's under
    that line where the box has them (`buildListLines`). `opened` is the rows of the pane where the box's context
    was opened (ctrl+e): the box is then the height-limited one (`renderOverlayLayout`; CC-183), its prompt cut
    to what room it has, its list within a budget of rows and its keys right under the list, on two lines at the
    most."""
    inner = width - 4
    prompt = [" " + line for line in wrapped(question, inner - 2)]
    if context is not None:
        shown = [" Context:", *(" " + line for line in wrapped(context, inner - 2))]
        folds = len(shown) > 3 and opened is None
        prompt += [f"Context ({len(shown)} lines) \u2014 ctrl+e expand"] if folds else ["", *shown]
    split = inner >= 84
    helps = [" " + line for line in wrapped(keys, inner - 2)]
    budget = help_rows = None
    if opened is not None:                                         # `renderOverlayLayout`, a single-select list's
        most = min(max(1, opened - 2), max(min(8, max(1, opened - 2)), math.floor(opened * 0.85)))
        capacity = max(0, most - 2)
        help_rows = 0 if capacity <= 0 else min(2, len(helps)) if capacity >= 12 else 1
        content = max(0, capacity - help_rows)
        blank = 1 if content >= 4 else 0
        both = max(0, content - blank)
        budget = room = 0
        if both > 0:
            least = min(3, max(0, both - 1))
            budget = max(least, min(8, max(0, both - 1)))
            room = both - budget
            useful = min(len(prompt), 2 if both >= least + 2 else 1)
            if room < useful and budget > least:
                moved = min(useful - room, budget - least)
                budget, room = budget - moved, room + moved
        max_rows = max(1, budget)

    def listed(list_width, hide):
        head = ["Filter: " + (query or "type to filter")]
        if query and not options:
            head.append("No matching options")
            if comment is None and not freeform:
                return head[:max_rows]                             # no row at all: the two lines alone
        return (head + rows_of(options, selected, list_width, freeform=freeform, comment=comment,
                               max_rows=max(1, max_rows - len(head)), hide=hide))[:max_rows]
    if split:
        left = max(32, min(math.floor((inner - 3) * 0.42), inner - 3 - 28))
        mode, chosen = listed(left, True), options[selected] if selected < len(options) else None
        preview = ["Custom response"] if chosen is None else [chosen[0], "", *wrapped(
            chosen[1] or "No additional details provided for this option.", inner - 3 - left), "",
            RULE * 3, "", "Press Enter to select this option."]
        count = min(max_rows, max(len(mode), len(preview)))
        mode = [f"{(mode[n] if n < len(mode) else ''):<{left}} {BAR} {preview[n] if n < len(preview) else ''}"
                for n in range(count)]
    else:
        mode = listed(inner, False)
    if opened is None:
        body = [*prompt, "", *mode, "", *helps]
    else:
        mode = mode[:budget]
        room += budget - len(mode)
        pane = prompt[:max(0, room)]
        if pane and len(prompt) > len(pane):                       # `applyPromptOverflowMarkers`: more below
            pane[-1] = ("\u2193 " + pane[-1])[:inner]
        body = [*pane, *([""] if blank and pane and mode else []), *mode, *helps[:help_rows]][:capacity]
    label, tag = f" {title} ", f" v{VERSION} "
    top = f"\u256d{RULE}{label}{RULE * max(0, width - 2 - 1 - len(label))}\u256e"
    bottom = f"\u2570{RULE * max(0, width - 2 - len(tag) - 1)}{tag}{RULE}\u256f"
    return [indent + line for line in (top, *(f"{BAR} {line:<{inner}} {BAR}" for line in body), bottom)]


def screen(lines, *, above=("pi 1.6  ~/work", "", "> Pick a store for me."), below=("", " ctx 12%  model m")):
    """A pane that shows `lines` between what Pi draws above its prompt and below it."""
    return [*above, *lines, *below]


# A batch of questions (C8.18): pi-ask-user's `BatchAskComponent`, as real captures of 0.17.2 show it.

TICK = "\u2713"
REVIEW_KEYS = "enter submit \u2022 1-{n} edit \u2022 tab/shift+tab questions \u2022 escape/ctrl+c cancel"


def batch_title(answered, page):
    """The frame's title of a batch: a mark a question, ticked once answered, in brackets while its page is
    shown, `page` from 0, and `review`, in brackets where `page` is None."""
    marks = []
    for number, done in enumerate(answered, 1):
        mark = f"{number}{TICK if done else ''}"
        marks.append(f"[{mark}]" if page == number - 1 else mark)
    return "ask_user " + " ".join(marks) + " \u00b7 " + ("[review]" if page is None else "review")


def batch_page(questions, answered, page, *, selected=0, width=80, **drawn):
    """The page of the question `page`, from 0, of a batch: `questions` each its words and its options; the page
    is the box of that one question (`box`) under the batch's title."""
    question, options = questions[page]
    return box(question, options, selected=selected, width=width, title=batch_title(answered, page), **drawn)


def batch_review(questions, answered, answers, *, width=80):
    """The review of a batch: each question under its number with its answer, `answers` None for one skipped."""
    inner = width - 4
    body = ["Review answers", ""]
    for number, ((question, _), answer) in enumerate(zip(questions, answers), 1):
        body += [f"{TICK if answer is not None else '\u25cb'} {number}. {question}",
                 f"   \u2192 {answer}" if answer is not None else "   unanswered"]
    keys = REVIEW_KEYS.format(n=len(questions))
    body += ["", keys if all(answer is not None for answer in answers) else keys.replace(
        "enter submit", "enter submit with skips")]
    label = f" {batch_title(answered, None)} "
    top = f"\u256d{RULE}{label}{RULE * max(0, width - 2 - 1 - len(label))}\u256e"
    return [top, *(f"{BAR} {line:<{inner}} {BAR}" for line in body), f"\u2570{RULE * (width - 2)}\u256f"]


# The editor of a typed answer (C8.19): pi-ask-user's freeform mode, as real captures of 0.17.2 show it.

EDITOR_KEYS = "enter submit \u2022 shift+enter/ctrl+j newline \u2022 esc back \u2022 ctrl+c cancel"


# A batch's page puts its own hint before every mode's keys (`setBatchChrome`, `updateHelpText`).
BATCH_EDITOR_KEYS = "tab/shift+tab questions \u2022 " + EDITOR_KEYS


def editor(question, text="", *, width=80, title="ask_user", keys=EDITOR_KEYS):
    """The lines of the box while the editor of a typed answer is open: the question, `Custom response`, and
    between two rules the words typed, wrapped at the box's width; `title` and `keys` are a batch's page's own
    where it is one (`batch_title`, BATCH_EDITOR_KEYS)."""
    inner = width - 4
    body = [*(" " + line for line in wrapped(question, inner - 2)), "", " Custom response", "", RULE * inner,
            *(wrapped(text, inner) if text else [""]), RULE * inner, "",
            *(" " + line for line in wrapped(keys, inner - 2))]
    label, tag = f" {title} ", f" v{VERSION} "
    top = f"\u256d{RULE}{label}{RULE * max(0, width - 2 - 1 - len(label))}\u256e"
    bottom = f"\u2570{RULE * max(0, width - 2 - len(tag) - 1)}{tag}{RULE}\u256f"
    return [top, *(f"{BAR} {line:<{inner}} {BAR}" for line in body), bottom]


# Pi's own input form (C8.19; CC-166): what pi-ask-user asks a question of no options by (`ctx.ui.input`), as real
# captures of Pi 1.8.0 show it (`fixtures/pi_input_form.json`).

INPUT_KEYS = "enter submit  escape/ctrl+c cancel"


def line_shows(text, width):
    """What the form's one line shows of `text`, the cursor at its end: all of it up to three characters fewer
    than the pane has columns, and beyond that its last so many (pi-tui's `Input.render`)."""
    return text if len(text) <= width - 3 else text[3 - width:]


def input_form(question, context=None, text="", *, width=80):
    """The lines of the form at `width`, the pane's: between two rules as wide as the pane, the question and, where
    there is one, `Context:` and the context under it, each line wrapped by words and one column in; the line of
    the answer, `>` and what it shows of `text`; and the line of its keys."""
    prompt = question if context is None else f"{question}\n\nContext:\n{context}"
    body = [" " + part if part else "" for line in prompt.split("\n") for part in wrapped(line, width - 2)]
    shown = line_shows(text, width)
    return [RULE * width, "", *body, "", "> " + shown if shown else ">", "", " " + INPUT_KEYS, "", RULE * width]
