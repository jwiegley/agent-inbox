"""The native executor (the contracts' C8.15, C8.16; John's word of 2026-11-30): John's answer to a Pi session's
own question, the `page:` item of its `ask_user` call (C8.13), typed into pi-ask-user's box by the gateway itself;
and to a Claude session's, the item of its `AskUserQuestion` call (C8.14), given in Claude Code's dialog (below). It
uses nothing of the director's: no router copy, no launcher, no capabilities of a copy, and it answers while none
is approved. What it may type is one digit and Enter, and it types them only into the box that it has read.

When the answer's hold falls due its applier has set the item `sending` (`api.writes._apply_answer`). Then, under
the session's lock, which every executor shares:

1. **The session's own record is read afresh** (`readers.pinative.read_record`, or over ssh `remote_record`),
   never from what the background reader keeps. The item's call must still be pending there, and be the question
   that the item shows: one question, one choice, and under the key that John chose the option that he saw. A call
   pending no more ends the answer as `changed`, the item `Answered at the terminal`. A record that cannot be read, or
   that is not as the item shows it, sends nothing.
2. **The session's terminal is looked at** (`Terminal.look`): the pane of the catalog's `tmux_session`, by one
   tmux command, here or over ssh. Not in a mode of tmux's own, and showing pi-ask-user's box for this question,
   with its opening words and its options under their numbers, nothing typed into its filter and no comment turned
   on (`pibox.read_box`, `pibox.fits`). Anything else sends nothing. A box whose filter holds text is told as
   that (`typed_into`), also where the text matches no option and the list shows none (CC-190), and is not
   tried again: nothing changes there until someone clears it. The look names the pane by its own id
   (`#{pane_id}`), and every later look and key is aimed at that pane, whatever pane the session's window makes
   active meanwhile.
3. **The option is chosen by its digit, and the box is proved live by it.** pi-ask-user's own handler moves the
   pointer to the option of a digit from 1 to 9 while the filter is empty and shows that many options, and does
   nothing else with it (its `index.ts`, `WrappedSingleSelectList.handleInput`: `const numMatch =
   data.match(/^[1-9]$/)` ... `this.selectedIndex = idx`). It is the one key whose effect does not depend on where
   the pointer stood, on the bindings of the arrows, or on how a title matches a filter. So an option after the
   ninth is not answered from the inbox. A frame on a screen may be dead, left by a Pi that was killed in its box,
   so the pointer must be seen to MOVE to the option: where it stands on that option already, another option's
   digit is sent first and the pointer seen there. A call of one option cannot prove it, and is not answered from
   the inbox. After each digit the screen is read again, and Enter may follow only where the box is still this
   question's and its pointer is on the option meant. Where it is not, nothing more is sent, but for one
   Backspace where the screen shows the digit as a filter's whole text, which is how the digit lands in a list
   that shows fewer options, and which empties that list (`_point`; CC-190); and the answer then says that a
   digit was typed, and, where the proving digit left the pointer
   on another option than it stood on, which option: no further digit is sent to put it back. Escape and Ctrl-C
   are never sent.
4. **The record is read again before Enter**, since a screen cannot tell this call's box from the same question
   asked again: the call must be pending still, by its id. Then Enter.
5. **The record confirms it, not the screen.** The call's `toolResult` must appear within CONFIRM_S, and name the
   option: pi-ask-user writes `details.response` `{"kind": "selection", "selections": [<title>]}` and the text
   `User answered: <title>` (its `execute`). That result: `recorded`, the item `answered` by John. A result that
   says anything else, or none in time: `uncertain`, never a success.

Every tmux call is a fixed argv with no shell, its target `=<session>:` at the first look, the session's exact name,
which is held to TMUX_NAME before it is used, and from then on the pane's id that the look gave, held to PANE_ID; on
another host each step is one ssh command to the destination that agent-deck names, the script given on its standard
input, as the reader's is (`REMOTE_SCRIPT`), which holds the name to the same form again. No word of a question or
of an option is ever given to tmux or to a shell: they are compared with what a screen shows, in this process.

**A comment's row that the window hides** (CC-184). pi-ask-user gives a box the row `[ ] Add extra context after
selection`, after the options and before `Type something.`, where the call, a variable of the Pi process or the
host's `ask-user.json` says `allowComment`; only the first is in the record. While the row is ticked, Enter on an
option opens the comment's editor and records nothing, so the row's state must be SEEN before Enter. A box that
shows every row shows it. A box that shows a window of its rows mostly does not: four options with long
descriptions at 80 by 24 show one option of six rows. Such a box is the call's by everything it shows and by its
count, the call's options, one row more, and the call's typed row (`pibox.fits`, `UNSEEN`), and the answer then
looks before it chooses (`_peek`): the digit 1, seen; ONE Up, which goes round to the list's last row, where the
window shows the comment's row right over `Type something.`, or as the last row itself; the look must show it
unticked. Neither key changes anything: the row is ticked only by its own key (ctrl+g by default), and by Space
or Enter while the pointer is ON it, none of which is ever sent. Then the option's digit, the look that proves
the row, and Enter, as above; the pointer was seen to move twice, so no other option's digit is sent first. A
ticked row is `typed_into`, as any comment turned on; a row that the look still cannot show, the list having one
row of room, is `at_terminal`. His own words reach the typed row by the digit 1 and Up already, so that Up is
their look (`nativetext._pi_reach`), and a batch's page is a box like any (`nativeform`). What no look can tell: a
tick made at the terminal after that look, while the option's own window hides the row again.

**Which tmux server** (CC-182). A session that agent-deck lists with `tmux_socket_name` is on a tmux server of that
socket, not the default one, and the default server holds no session of its name. So every tmux command for a
session's pane names the session's server: here by `tmux_argv`, the one maker of a tmux command, which puts `-L
<socket>` before the rest for a session that has one (`Session.tmux_socket`, held to `ids.TMUX_SOCKET` by the
catalog and here again), and on another host by the scripts' own function `tm`, the socket's name passed before
the step as `-L <socket>` and held to its form there too. A session of the default server gets the same words as
before.

**A Claude session's dialog** (C8.16) is answered by the same steps, with what the dialog forces. Its record is
the session's transcript (`readers.claudenative.read_record`), and its screen is read as Claude Code draws the
dialog of one question (`claudebox`). In that dialog a digit chooses its option AND submits at once, so no digit is
ever sent: the pointer is walked to the option by Down and Up, one row a key, and seen on the next row after each
(`_walk`); where it stands on the option already, Down and then Up, so that it is seen to move. The transcript is
read again before Enter, and the answer is confirmed from the `toolUseResult.answers` of the call's own result
line, which must hold the question with the option's label and nothing else. A stop after an arrow says that one
was sent, and which row the pointer was left on where that is not the row it stood on. What differs between the
two tools is held in one place (`_Way`).

**John's own words** (C8.19), the item's Reply, are typed into the box's row for a typed answer by
`executors.nativetext`, with this module's terminal, which types them as one literal argument and never through a
shell (`type_argv`, `REMOTE_TYPE`), and its write: `_send` hands it every answer that carries a text.

**A Code Mode session's question** (C8.20), whose item was read from the terminal's screen, is answered by
`executors.nativescreen`: the same arrows and Enter, under the transcript's word that its script still asks.

**A goal draft's dialog** (C8.23), pi-goal-x's, is answered by `executors.nativegoal`, with this module's terminal
and its write: Down, Up and Enter, by the row that each look shows the pointer on. `_send` hands it every answer
to a goal draft's item (`shape.goaldraft.is_goal`).

**A call that pi-warden held** in a Pi session, which opens no dialog, is answered by `executors.wardensteer`:
one message into the session's chat by the direct route, and no key of this module's. `_send` hands it every
answer to a hold's item (`shape.wardenhold.is_hold`), with this module's write. **pi-warden's own dialog**, which
its confirm mode opens, is answered by `executors.nativewarden`, with this module's terminal and its write: one
arrow at the most and Enter. `_send` hands it every answer to that dialog's item (`shape.wardendialog.is_dialog`).
**A select dialog that a script's call opened** (CC-231), read from the screen, is answered by
`executors.nativeselect`, with this module's terminal and its write: arrows, pi-goal-x's auditor's own key where
its line says disabled, and Enter. `_send` hands it every answer to such an item (`shape.selectdialog.is_select`).

**A call of several questions** (C8.18) is answered a question a tap by `executors.nativeform`, with this
module's terminal, its keys, its record reads and its write: `_send` hands it every answer to an item that is a
form. **A form answered whole** (C8.30) is one answer that carries an answer for every question from the form's
step on (its `form`): `nativeform.send_form` enters them one after another under one hold of the session's lock,
each proved as a step is, and submits the review itself. Between two questions it writes what was proved and what
it begins next in one transaction (`stepped`), so that the audit never shows such an answer finished while keys
are still to come.

**The outcome** is written in one transaction, on the item while it still holds the answer in `sending`, on the
answer's row of `answers` while that is unsettled, and as the audit's record:

| What happened | Receipt | Item |
|---|---|---|
| the result names the option | `recorded` | `answered`, C1.5's line of an answer from the app |
| the call was pending no more, no key sent | `refused`, `changed` | `resolved_elsewhere`, `Answered at the terminal` |
| nothing was sent, or a digit alone | `refused`, `not_sent`, and why (`vocab.NATIVE_NOT_SENT`) | back `open` |
| one question of several was chosen, and seen ticked (C8.18) | `sent`, `chosen` | back `open`, at its next step |
| Enter was sent and the result does not confirm it | `uncertain` | `uncertain` |
| a goal draft's Confirm was sent and pi-goal-x refused it (C8.23) | `refused`, `not_done`, and its class's line (`vocab.GOAL_NOT_DONE`) | `resolved_elsewhere`, `Not done: ...` |
| the Confirm of a task list's whole review ended at a page, after it turned one, nothing confirmed (C8.29) | `refused`, `review_stopped`, with the page | `resolved_elsewhere`, `Superseded`: that page's own item follows; never tried again by itself |
| that walk found the call answered after it turned a page (C8.29) | `refused`, `review_finished`, with the page and how the record says it ended | `resolved_elsewhere`, `Answered at the terminal` |

**The audit** has two records of each answer that reaches the terminal, `native-answer`, never with text: one
with the status `calling` before the first key, in a transaction of its own, and the outcome's, with why it
stopped and how many digits had been sent (`digits`). An answer whose
executor was cut off, by a stop or a failure, is settled from them (`settle_cut_off`): no `calling` record, nothing
was typed, `Not sent` and the item back in its run; a `calling` record with no outcome after it, `Uncertain: check
the session`. A later try of a kept answer, cut off before its own `calling` record, typed nothing either: its
newest call is an earlier try's, ended, and it stays kept (`settle_cut_off`). Nothing is ever sent again.
"""
import asyncio
import contextvars
import re
import sqlite3
import unicodedata
from collections.abc import Callable
from dataclasses import dataclass

from agent_inbox.audit import CALLING, append_audit, audit_body, last_call
from agent_inbox.clock import parse_ts
from agent_inbox.context import Context
from agent_inbox.ids import TMUX_NAME, TMUX_SOCKET
from agent_inbox.executors import claudebox, pibox, questionlock
from agent_inbox.launch import development_env
from agent_inbox.lifecycle import close, reopen
from agent_inbox.logrule import READS, log_event
from agent_inbox.model import SELECT_MANY, answer_key, answers_whole, broker_owned
from agent_inbox.formsteps import Progress, write_form
from agent_inbox.readers import claudenative, pinative
from agent_inbox.readers.catalog import REMOTE_TIMEOUT_S, Session
from agent_inbox.readers.pinative import Asked
from agent_inbox.readers.scanstate import HERA
from agent_inbox import redelivery
from agent_inbox.receipts import (GATEWAY_DEVICE, as_write, holds_answer, line_receipt, new_receipt, record_receipt,
                                  with_receipt)
from agent_inbox.receipts import kept_receipt as _kept  # under the name that the dialogs' executors call it by
from agent_inbox.sanitize import NATIVE_TEXT_MOST
from agent_inbox.shape import (claudeask, codexask, escapes, goalask, goaldraft, limitmenu, selectdialog,
                               suggestedask, wardendialog, wardenhold)
from agent_inbox.shape.piask import NATIVE_TEXT, answerable, native_id, served
from agent_inbox.store import get_item, put_item, txn
from agent_inbox.vocab import GOAL_NOT_DONE, NATIVE_NOT_SENT, REVIEW_FINISHED

AUDIT_OP = "native-answer"
# A tmux session's name as the gateway will name one to tmux: what agent-deck makes (`agentdeck_<title>_<id>`),
# and nothing that tmux, ssh or a shell could read as anything but a name. It never begins with a dash.
TMUX = "tmux"  # found on the gateway's PATH, as agent-deck is
# The first line of a look: tmux's own mode in the pane, whether the pane is dead, the pane's own id, and the terminal's
# cursor, its column, a dot and its row, each from 0 (CC-235), of the same moment as the screen under it (`look_argv`).
FLAGS = "#{pane_in_mode} #{pane_dead} #{pane_id} #{cursor_x}.#{cursor_y}"
PANE_ID = re.compile(r"%[0-9]{1,9}")  # a pane's id as tmux gives one: what every command after the first look aims at
CURSOR = re.compile(r"[0-9]{1,5}\.[0-9]{1,5}")  # the cursor's place, as a look gives it
_SESSION_TARGET = re.compile(r"=[A-Za-z0-9_][A-Za-z0-9_.+@-]{0,127}:")  # `target_of` of a name of TMUX_NAME's form
TMUX_TIMEOUT_S = 10.0  # one tmux command of this host
SETTLE_S = 0.3  # what the box is given to draw itself again after a key
LOOKS_MOST = 5  # the looks, SETTLE_S apart, in which the pointer must be seen on the option after its digit
CONFIRM_S = 10.0  # how long the call's result is waited for in the session's record after Enter
CONFIRM_EVERY_S = 0.5  # and how often the record is read meanwhile
CONFIRM_READS_MOST = 20
HOOKS_S = 60.0  # how long at the most a Pi session's last hooks are waited for, once its turn is over (CC-235)
SCREEN_MOST = 512 * 1024  # the bytes taken of what a remote's look prints
SENDING_BOUND_S = 180.0  # how long an executor of this process may hold an answer before a settle takes it
DIGITS = "123456789"  # the options that a digit reaches (the module's step 3)
ARROWS = ("Down", "Up")  # the keys that move the pointer of Claude Code's dialog, by tmux's names of them
ARROWS_MOST = 12  # the arrows of one answer at the most: its nine options, the two rows after them, and the proof
TYPED_MOST = NATIVE_TEXT_MOST  # the characters of a typed answer at the most, and of the Backspaces that erase one
PASTED_MOST = 16001  # the bytes of a pasted message at the most: 4,000 characters of four each, and a space (CC-235)
_TYPING = frozenset(("send-keys", "if-shell"))  # the commands of tmux's that may put keys into a pane

# The script of one step on another host, given to `sh -s` on its standard input: `[-L <socket>] <step> <tmux
# session> <pane> [<digit>]`, the two words before the step there only for a session whose tmux server is not the
# default one (CC-182): the socket's name, held to its form (`ids.TMUX_SOCKET`) as the session's name is to its own,
# and given to every tmux command of the step after `-L`, by the script's one function that runs tmux (`tm`). The
# step is one of `look`, `digit`, `enter`, `erase`, `down`, `up` and `wipe`, which takes a count of
# Backspaces from 1 to 500 where a digit would stand; so may `enter` take the cursor's place (`enter_argv`); `<pane>`
# the pane's id that a first look gave,
# or `-` for that first look, which alone is aimed at the session by its name. It holds the name, the pane and the
# digit to their forms whatever it is given, sends at most one key, and prints one JSON object: `{"state":
# "refused"}` for arguments out of their form; `{"state": "no-tmux"}`; `{"state": "failed"}` for a tmux command that
# failed; `{"state": "sent"}` after Enter, `{"state": "moved"}` for one that was not sent, the cursor being elsewhere;
# and else `{"state": "seen", "screen": [...]}`, the pane's lines after its
# key, each a JSON string, the first of them FLAGS and the list ended by an empty string. It writes nothing.
# One step more looks at no pane and sends no key: `names <tmux session> -` prints `{"state": "names", "names":
# [...]}`, the names of the tmux server's sessions, the list ended by an empty string, and `failed` where the server
# does not answer (`session_names`).
REMOTE_STEP = r"""LC_ALL=C; export LC_ALL
quote() { tr -d '\000-\011\013-\037' | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/.*/"&",/'; }
say() { printf '{"state":"%s"}\n' "$1"; exit 0; }
sock=-
if [ "$1" = -L ]; then
  if [ "$#" -lt 2 ]; then say refused; fi
  sock=$2; shift 2
  case "$sock" in ''|-*|.*|*[!A-Za-z0-9_.-]*) say refused ;; esac
  if [ "${#sock}" -gt 64 ]; then say refused; fi
fi
step=$1; name=$2; pane=$3; key=$4
case "$name" in ''|-*|.*|*[!A-Za-z0-9_.+@-]*) say refused ;; esac
if [ "${#name}" -gt 128 ]; then say refused; fi
case "$pane" in -) target="=$name:" ;; %*) target=$pane ;; *) say refused ;; esac
case "${pane#%}" in ''|*[!0-9]*) if [ "$pane" != - ]; then say refused; fi ;; esac
if [ "${#pane}" -gt 10 ]; then say refused; fi
case "$step" in
  look) if [ "$#" -ne 3 ]; then say refused; fi ;;
  names) if [ "$#" -ne 3 ] || [ "$pane" != - ]; then say refused; fi ;;
  erase|down|up) if [ "$#" -ne 3 ] || [ "$pane" = - ]; then say refused; fi ;;
  enter) case "${4-0.0}" in ''|*[!0-9.]*) say refused ;; esac
    if [ "$#" -lt 3 ] || [ "$#" -gt 4 ] || [ "$pane" = - ] || [ "${#key}" -gt 11 ]; then say refused; fi ;;
  wipe) case "$key" in ''|0*|*[!0-9]*) say refused ;; esac
    if [ "$#" -ne 4 ] || [ "$pane" = - ] || [ "${#key}" -gt 3 ] || [ "$key" -gt 500 ]; then say refused; fi ;;
  digit) case "$key" in [1-9]) ;; *) say refused ;; esac
    if [ "$#" -ne 4 ] || [ "$pane" = - ]; then say refused; fi ;;
  *) say refused ;;
esac
t=$(command -v tmux 2>/dev/null) || t=''
if [ -z "$t" ]; then
  for c in /run/current-system/sw/bin/tmux "$HOME/.nix-profile/bin/tmux" /opt/homebrew/bin/tmux \
      /usr/local/bin/tmux /usr/bin/tmux; do
    if [ -x "$c" ]; then t=$c; break; fi
  done
fi
if [ -z "$t" ]; then say no-tmux; fi
tm() { if [ "$sock" = - ]; then "$t" -u "$@"; else "$t" -L "$sock" -u "$@"; fi; }
if [ "$step" = names ]; then
  listed=$(tm list-sessions -F '#{session_name}' 2>/dev/null) || say failed
  printf '{"state":"names","names":['
  printf '%s\n' "$listed" | quote
  printf '""]}\n'
  exit 0
fi
case "$step" in
  digit)
    tm send-keys -l -t "$target" -- "$key" >/dev/null 2>&1 || say failed
    sleep 0.3 ;;
  erase)
    tm send-keys -t "$target" BSpace >/dev/null 2>&1 || say failed
    sleep 0.3 ;;
  wipe)
    i=0; set --
    while [ "$i" -lt "$key" ]; do set -- "$@" BSpace; i=$((i + 1)); done
    tm send-keys -t "$target" "$@" >/dev/null 2>&1 || say failed
    sleep 0.3 ;;
  down)
    tm send-keys -t "$target" Down >/dev/null 2>&1 || say failed
    sleep 0.3 ;;
  up)
    tm send-keys -t "$target" Up >/dev/null 2>&1 || say failed
    sleep 0.3 ;;
  enter)
    if [ -z "$key" ]; then
      tm send-keys -t "$target" Enter >/dev/null 2>&1 || say failed
    else
      moved=$(tm if-shell -F -t "$target" "#{==:#{pane_in_mode}.#{cursor_x}.#{cursor_y},0.$key}" \
        "send-keys -t $target Enter" 'display-message -p moved' 2>/dev/null) || say failed
      if [ -n "$moved" ]; then say moved; fi
    fi
    say sent ;;
esac
shown=$(tm display-message -p -t "$target" '#{pane_in_mode} #{pane_dead} #{pane_id} #{cursor_x}.#{cursor_y}' \; \
  capture-pane -p -t "$target" 2>/dev/null) || say failed
printf '{"state":"seen","screen":['
printf '%s\n' "$shown" | quote
printf '""]}\n'
"""

# The script of the two steps that put John's own words into a pane on another host, given to `sh -s` on its standard
# input with the words in it: `[-L <socket>] type <tmux session> <pane>` types one line of them (C8.19), and `paste`
# in its place pastes a whole message (`paste_argv`; CC-235); the socket as REMOTE_STEP takes it. The
# words are no argument of ssh's and no word of the
# script's: they stand in a here-document whose delimiter is quoted, which no shell expands, are read from it by
# `cat` as they are, but for the ends of lines after them, and are given to tmux as one quoted argument after `--`.
# (The here-document is a group's and stands in no `$(...)`, where the bash 3.2 of macOS would trip over an odd quote in
# it.) `main` is called after it, so that a script cut short on its way types nothing. A last `;` is kept from tmux,
# which would end its command there (`type_argv`). It prints what REMOTE_STEP prints, the pane's lines after the
# keys among it. The text is put between REMOTE_TYPE and REMOTE_TYPE_END (`remote_type_stdin`).
REMOTE_TYPE_MARK = "AGENT_INBOX_TYPED_TEXT"
REMOTE_TYPE = r"""LC_ALL=C; export LC_ALL
quote() { tr -d '\000-\011\013-\037' | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/.*/"&",/'; }
say() { printf '{"state":"%s"}\n' "$1"; exit 0; }
main() {
sock=-
if [ "$1" = -L ]; then
  if [ "$#" -lt 2 ]; then say refused; fi
  sock=$2; shift 2
  case "$sock" in ''|-*|.*|*[!A-Za-z0-9_.-]*) say refused ;; esac
  if [ "${#sock}" -gt 64 ]; then say refused; fi
fi
step=$1; name=$2; pane=$3
case "$step" in type) most=2000 ;; paste) most=16001 ;; *) say refused ;; esac
if [ "$#" -ne 3 ]; then say refused; fi
case "$name" in ''|-*|.*|*[!A-Za-z0-9_.+@-]*) say refused ;; esac
if [ "${#name}" -gt 128 ]; then say refused; fi
case "$pane" in %*) ;; *) say refused ;; esac
case "${pane#%}" in ''|*[!0-9]*) say refused ;; esac
if [ "${#pane}" -gt 10 ]; then say refused; fi
if [ -z "$text" ] || [ "${#text}" -gt "$most" ]; then say refused; fi
t=$(command -v tmux 2>/dev/null) || t=''
if [ -z "$t" ]; then
  for c in /run/current-system/sw/bin/tmux "$HOME/.nix-profile/bin/tmux" /opt/homebrew/bin/tmux \
      /usr/local/bin/tmux /usr/bin/tmux; do
    if [ -x "$c" ]; then t=$c; break; fi
  done
fi
if [ -z "$t" ]; then say no-tmux; fi
tm() { if [ "$sock" = - ]; then "$t" -u "$@"; else "$t" -L "$sock" -u "$@"; fi; }
case "$text" in *\;) text="${text%;}\\;" ;; esac
if [ "$step" = type ]; then
  tm send-keys -l -t "$pane" -- "$text" >/dev/null 2>&1 || say failed
else
  tm has-session -t "$pane" \; set-buffer -b agent-inbox -- "$text" \; if-shell -F -t "$pane" '#{pane_in_mode}' \
    'delete-buffer -b agent-inbox' "paste-buffer -p -d -b agent-inbox -t $pane" >/dev/null 2>&1 || say failed
fi
sleep 0.3
shown=$(tm display-message -p -t "$pane" '#{pane_in_mode} #{pane_dead} #{pane_id} #{cursor_x}.#{cursor_y}' \; \
  capture-pane -p -t "$pane" 2>/dev/null) || say failed
printf '{"state":"seen","screen":['
printf '%s\n' "$shown" | quote
printf '""]}\n'
}
{ text=$(cat); } <<'AGENT_INBOX_TYPED_TEXT'
"""
REMOTE_TYPE_END = "\n" + REMOTE_TYPE_MARK + "\nmain \"$@\"\n"

# The answers that an executor of this process is sending, by device and answer id, each with when it began on the
# monotonic clock: the settle of a cut-off answer passes them over for SENDING_BOUND_S. None outlives the process.
_SENDING: dict[tuple[str, str], float] = {}

# What the answer that this task is sending has read its session's record of, by session id: which Pi process and
# which file, where the record is the file that the session's Pi holds open and not its directory's (CC-134;
# `readers.pinative.PiNative.record_now`). None outside an answer, where a read remembers nothing.
_RECORD_SEEN: contextvars.ContextVar[dict | None] = contextvars.ContextVar("native_record_seen", default=None)
# And what that answer's first read of the record said of the session's goal, under `was`, with the session: what the
# goal's resume after the answer is held to (`goalresume.seen`; CC-247). None outside an answer too.
_GOAL_SEEN: contextvars.ContextVar[dict | None] = contextvars.ContextVar("native_goal_seen", default=None)

_ANSWERED, _GONE, _NOT_SENT, _UNCERTAIN = "answered", "gone", "not_sent", "uncertain"
_CHOSEN = "chosen"  # one question of a call of several, chosen in its dialog and seen ticked there (C8.18)
_MISMATCH = "draft_mismatch"  # a typed answer that the box did not show as typed, erased and never entered (C8.19)
# A goal draft's Confirm that pi-goal-x then refused (C8.23): Enter was sent, and nothing was made or changed
_NOT_DONE = "not_done"
# The Confirm of a task list's whole review (C8.29; `executors.nativegoalask`) that ended at a page which it would
# not pass, after it had turned a page: every Enter that it sent turned a page that was seen turned, so nothing was
# confirmed. The item closes, the page that stands being a question of its own from there, and the answer is
# never kept for another try: one answer, one walk. Its cause is the audit's alone: the receipt is one line.
_STOPPED = "review_stopped"
# That walk, after a page of its own turning, found the call answered: the review was finished at the terminal
# under it. The cause is how, a key of `vocab.REVIEW_FINISHED`, by the call's own result where the record has one.
_FINISHED = "review_finished"
# The codes of what an answer did that only the screen showed, its session's record gaining nothing of it: the
# rate-limit options menu seen gone after Enter (C8.24). Such an answer is `sent`, never `recorded`.
# And pi-warden's approval dialog seen gone, its call's result not in the record yet (`executors.nativewarden`).
_SEEN_ONLY = ("menu_closed", "dialog_closed")
# And of an answer that sent nothing by its own word, `Stay blocked` of a message's suggested replies (CC-234): such
# an answer is `applied`, never `recorded`, since the record gains nothing of it.
_APPLIED_ONLY = ("stayed",)


class _Stop(Exception):
    """The answer ends here, with nothing more sent: `outcome`, and for `not_sent` the key of its line. `blind`
    says that it ends at the record, read again before Enter and no longer showing the call, whatever the screen
    showed: the stop's line of the log says so, since that stop takes the line of a key that was not seen
    (`_Way.blind`; CC-191)."""

    def __init__(self, outcome: str, why: str | None = None, *, blind: bool = False) -> None:
        super().__init__(outcome)
        self.outcome, self.why, self.blind = outcome, why, blind


# The terminal.

def target_of(name: str) -> str:
    """tmux's target for the pane that the session `name` shows: the session by its exact name, and its current
    window's active pane. A name with `=` before it matches no other session's beginning. It is what the first
    look is aimed at; every command after it is aimed at the pane's own id, which that look gives."""
    return f"={name}:"


def _aimed(target: str) -> str:
    """`target`, where it is one that a command may be aimed at: a session by its exact name, or a pane by its
    id. Anything else is a ValueError."""
    if PANE_ID.fullmatch(target) is None and _SESSION_TARGET.fullmatch(target) is None:
        raise ValueError("no target that the native executor aims at")
    return target


def tmux_argv(socket: str | None, *rest: str) -> list[str]:
    """The one maker of a tmux command of this host for a session's pane (CC-182): tmux, then `-L <socket>` where
    the session's server is not the default one, then `-u` and `rest`. Every command that this module, the
    reader's look (`readers.piheld`) and whoever else runs tmux for a session's pane gives to tmux is made here,
    so that none goes to the default server for a session that is on another. `socket` is the catalog's
    (`Session.tmux_socket`), held again to its form: a name out of it is a ValueError, and no command."""
    if socket is None:
        return [TMUX, "-u", *rest]
    if not isinstance(socket, str) or TMUX_SOCKET.fullmatch(socket) is None:
        raise ValueError("no socket that the gateway names to tmux")
    return [TMUX, "-L", socket, "-u", *rest]


def look_argv(target: str, socket: str | None = None) -> list[str]:
    """The one command that looks at a pane: its flags (FLAGS) on a first line, then its screen."""
    target = _aimed(target)
    return tmux_argv(socket, "display-message", "-p", "-t", target, FLAGS, ";", "capture-pane", "-p", "-t", target)


def key_argv(target: str, key: str, socket: str | None = None) -> list[str]:
    """The command that sends one key: a digit as the character it is, `-l` and after `--`; `Enter`, `BSpace`,
    `Down` and `Up` by tmux's names of them. Any other key is a ValueError: this module sends no other."""
    if key in DIGITS and len(key) == 1:
        return tmux_argv(socket, "send-keys", "-l", "-t", _aimed(target), "--", key)
    if key in ("Enter", "BSpace", *ARROWS):
        return tmux_argv(socket, "send-keys", "-t", _aimed(target), key)
    raise ValueError("no key that the native executor sends")


def names_argv(socket: str | None = None) -> list[str]:
    """The one command that asks a tmux server for the names of its sessions. It names no session and sends no
    key."""
    return tmux_argv(socket, "list-sessions", "-F", "#{session_name}")


async def session_names(ctx: Context, name: object, destination: str | None,
                        socket: str | None = None) -> list[str] | None:
    """The names of the sessions of the tmux server that holds the session `name`: this host's, or, with
    `destination`, the one that ssh reaches there, by the remote step `names`; the default server, or with
    `socket` the one of that socket's name (CC-182). None where nothing is known: a name, a socket or a
    destination out of its form, which asks nothing; a command that failed or timed out; and a server that did
    not answer, which tmux says as a failure too, so that no silence is ever taken for a server with no such
    session. For the reader, which asks it of a session that a listing lacks (`readers.pinative`, rule 9)."""
    if not isinstance(name, str) or TMUX_NAME.fullmatch(name) is None:
        return None
    if socket is not None and (not isinstance(socket, str) or TMUX_SOCKET.fullmatch(socket) is None):
        return None
    if destination is not None:
        if pinative.DESTINATION.fullmatch(destination) is None:
            return None
        result = await ctx.run(remote_step_argv(destination, "names", name, "-", socket=socket), stdin=REMOTE_STEP,
                               timeout=REMOTE_TIMEOUT_S, max_stdout=SCREEN_MOST)
        data = result.data if result.code == 0 and not result.timed_out else None
        names = data.get("names") if isinstance(data, dict) and data.get("state") == "names" else None
        if not isinstance(names, list) or not names or names[-1] != "" \
                or not all(isinstance(one, str) for one in names):
            return None
        return [one for one in names[:-1] if one]
    cfg = ctx.cfg
    if cfg.tmux_tmpdir is not None and not cfg.tmux_tmpdir.is_dir():
        return None  # development with no fleet: tmux would dial the live server
    result = await ctx.run_text(names_argv(socket), timeout=TMUX_TIMEOUT_S, env=development_env(cfg))
    if result.code != 0 or result.timed_out or result.text is None:
        return None
    return [one for one in result.text.split("\n") if one]


def _typeable(text: str) -> str:
    """`text`, where it is one line that this module types: something, no more than TYPED_MOST characters, no
    control character and no line of its own that would end the remote's here-document. Else a ValueError."""
    if not text or len(text) > TYPED_MOST or text == REMOTE_TYPE_MARK \
            or any(unicodedata.category(char) == "Cc" or char in "\u2028\u2029" for char in text):
        raise ValueError("no text that the native executor types")
    return text


def type_argv(target: str, text: str, socket: str | None = None) -> list[str]:
    """The command that types `text`, John's own words (C8.19), into the pane `target`: one literal argument
    after `--`, of a command aimed at the pane's own id and never at a session's name. tmux ends a command at an
    argument's last `;` and takes that `;` out, unless a backslash stands before it, which it takes out instead:
    so a text that ends in `;` is given with a backslash before that `;`, and tmux types the text as it was."""
    if PANE_ID.fullmatch(target) is None:
        raise ValueError("no pane that the native executor types into")
    return tmux_argv(socket, "send-keys", "-l", "-t", target, "--", _ending(_typeable(text)))


def _ending(text: str) -> str:
    """`text` as the argument that a tmux command ends with, its last `;` kept from tmux (`type_argv`)."""
    return text[:-1] + "\\;" if text.endswith(";") else text


def _pasteable(text: str) -> str:
    """`text`, where it is a message that this module pastes (CC-235): something, no more than PASTED_MOST bytes, and
    no control character but a line's end and a tab, so that nothing in it can end the paste. Else a ValueError."""
    if not text or len(text.encode("utf-8")) > PASTED_MOST \
            or any(unicodedata.category(char) == "Cc" and char not in "\n\t" for char in text):
        raise ValueError("no text that the native executor pastes")
    return text


def paste_argv(target: str, text: str, socket: str | None = None) -> list[str]:
    """The one command that pastes `text`, a message of John's, into the pane `target` (CC-235) between the marks of a
    paste (`-p`), so that no line's end in it is an Enter; but not into one that was scrolled back since the look, where
    tmux leaves the marks out. tmux runs its parts together, so two pastes at once do not mix, and stops at the first
    that fails: with no such pane no buffer is filled."""
    if PANE_ID.fullmatch(target) is None:
        raise ValueError("no pane that the native executor pastes into")
    return tmux_argv(socket, "has-session", "-t", target, ";",
                     "set-buffer", "-b", "agent-inbox", "--", _ending(_pasteable(text)), ";",
                     "if-shell", "-F", "-t", target, "#{pane_in_mode}", "delete-buffer -b agent-inbox",
                     f"paste-buffer -p -d -b agent-inbox -t {target}")


def enter_argv(target: str, at: str, socket: str | None = None) -> list[str]:
    """The one command that sends Enter to the pane `target` only while the terminal's cursor stands at `at` (CURSOR),
    where the look that allowed the Enter saw it, the pane in no mode of tmux's own; and else prints `moved` (CC-235).
    tmux itself compares and sends, so that a dialog drawn since that look, which has moved the cursor, takes none."""
    if PANE_ID.fullmatch(target) is None or CURSOR.fullmatch(at) is None:
        raise ValueError("no Enter that the native executor sends")
    return tmux_argv(socket, "if-shell", "-F", "-t", target,
                     "#{==:#{pane_in_mode}.#{cursor_x}.#{cursor_y},0." + at + "}", f"send-keys -t {target} Enter",
                     "display-message -p moved")


def wipe_argv(target: str, count: int, socket: str | None = None) -> list[str]:
    """The command that sends `count` Backspaces to the pane `target`, 1 to TYPED_MOST of them, each by tmux's
    name of the key."""
    if PANE_ID.fullmatch(target) is None or not 1 <= count <= TYPED_MOST:
        raise ValueError("no Backspaces that the native executor sends")
    return tmux_argv(socket, "send-keys", "-t", target, *(["BSpace"] * count))


def remote_type_stdin(text: str, step: str = "type") -> str:
    """What the remote's step `type`, or `paste`, is given on its standard input: REMOTE_TYPE, the text's one line, or
    the message, and REMOTE_TYPE_END, their mark made longer than any line of the text's that is one."""
    mark = REMOTE_TYPE_MARK
    while mark in text.split("\n"):
        mark += "_"
    head, end = (part.replace(REMOTE_TYPE_MARK, mark) for part in (REMOTE_TYPE, REMOTE_TYPE_END))
    return head + (_typeable if step == "type" else _pasteable)(text) + end


def remote_step_argv(destination: str, step: str, name: str, pane: str, key: str | None = None, *,
                     socket: str | None = None) -> list[str]:
    """The ssh command of one step on another host: the reader's own ssh and options, and REMOTE_STEP's
    arguments; `pane` is the pane's id, or `-` for the first look. With `socket`, the name of the socket of the
    session's tmux server (CC-182), `-L` and that name stand before the step, as tmux itself takes them; a name
    out of its form is a ValueError, and no command."""
    words = [step, name, pane] if key is None else [step, name, pane, key]
    if socket is not None:
        if not isinstance(socket, str) or TMUX_SOCKET.fullmatch(socket) is None:
            raise ValueError("no socket that the gateway names to tmux")
        words = ["-L", socket, *words]
    return [pinative.SSH, *pinative.SSH_OPTIONS, destination, "sh", "-s", "--", *words]


class Terminal:
    """The pane of one session, here or on another host: `look`, and the keys. Each call is one bounded
    command. The first look that is got names the pane, and every later look and key is aimed at that pane; a key
    before it is a failure, and so is a later look that names another pane. None from a look says that the command
    failed, timed out or told nothing; `digits` counts the digits sent and `arrows` the arrows, and `pointer` is
    where the pointer was last seen in this question's box."""

    def __init__(self, ctx: Context, session: Session, destination: str | None, *, quiet: bool = False) -> None:
        self._ctx, self._name, self._destination = ctx, session.tmux_session, destination
        self._socket = session.tmux_socket  # its tmux server's, None for the default one: every command names it
        self._quiet = quiet  # for a look that stands, made every round: this host's command is then not logged
        self._session = session
        self._pane: str | None = None
        self.digits = 0
        self.arrows = 0
        self.typed = 0  # the characters of John's own words that were typed (C8.19)
        self.erased = 0  # the Backspaces sent: to take those out again, and the one that takes a digit back
        # Whether the one look after the Backspace that took a digit back showed a filter that holds nothing
        # (`_point`; CC-191): None while no such Backspace was sent.
        self.cleared: bool | None = None
        self.pointer: int | None = None  # the option that the pointer was last seen on, in this question's box
        # A Pi box's comment row (CC-184): None while no look has said anything of one; OWED once a look showed
        # the call's box with a comment's row that its window hides (`pibox.UNSEEN`), whose state must be seen
        # before an Enter; SEEN_OFF once a look showed the row unticked.
        self.comment: str | None = None
        self.auditor_off = False  # whether a look of this answer's showed a goal draft's auditor disabled (CC-260)
        self.last: list[str] | None = None  # the last look's lines, None for none yet and for one that failed
        self.moved = False  # whether the last Enter surely sent no key, the cursor being elsewhere (`enter`)

    def _seen(self, screen: list[str] | None) -> list[str] | None:
        """`screen`, a look's lines, where its flags name a pane: the pane, for the first of them, and the same
        pane after it. None for a look that failed, and for one that names none or another. Either is kept as the
        last look (`last`), for the line of a stop (`looked`)."""
        flags = screen[0].split() if screen else []
        if len(flags) < 3 or PANE_ID.fullmatch(flags[2]) is None or self._pane not in (None, flags[2]):
            self.last = None
            return None
        self._pane, self.last = flags[2], screen
        return screen

    async def look(self) -> list[str] | None:
        """The pane's lines, the first of them its flags, and then each line of the pane and no other, here as
        from another host (`_screen_of`): a reader that counts a pane's lines counts these (`limitbox.read`).
        None for a look that failed."""
        if self._destination is not None:
            return self._seen(await self._step("look"))
        got = await self._local(look_argv(self._pane or target_of(self._name), self._socket))
        if got is None:
            return self._seen(None)
        lines = got.split("\n")
        return self._seen(lines[:-1] if lines[-1] == "" else lines)  # tmux ends its last line too

    async def digit(self, digit: str) -> list[str] | None:
        """Send `digit`, and look once the box has had SETTLE_S to draw itself; None where either failed."""
        if self._pane is None:
            return None
        self.digits += 1
        if self._destination is not None:
            return self._seen(await self._step("digit", digit))
        if await self._local(key_argv(self._pane, digit, self._socket)) is None:
            return None
        await asyncio.sleep(SETTLE_S)
        return await self.look()

    async def arrow(self, key: str) -> list[str] | None:
        """Send `key`, Down or Up, and look once the dialog has had SETTLE_S to draw itself; None where either
        failed."""
        if self._pane is None or key not in ARROWS:
            return None
        self.arrows += 1
        if self._destination is not None:
            return self._seen(await self._step(key.lower()))
        if await self._local(key_argv(self._pane, key, self._socket)) is None:
            return None
        await asyncio.sleep(SETTLE_S)
        return await self.look()

    async def type(self, text: str) -> list[str] | None:
        """Type `text`, John's own words, into the pane, and look once the box has had SETTLE_S to draw itself;
        None where either failed, which leaves it unknown whether the text stands there."""
        return await self._put("type", type_argv, text)

    async def paste(self, text: str) -> list[str] | None:
        """Paste `text`, a message of John's, into the pane whole (`paste_argv`; CC-235), and look, as `type`."""
        return await self._put("paste", paste_argv, text)

    async def _put(self, step: str, made: Callable, text: str) -> list[str] | None:
        if self._pane is None:
            return None
        self.typed += len(text)
        if self._destination is not None:
            argv = remote_step_argv(self._destination, step, self._name, self._pane, socket=self._socket)
            result = await questionlock.dispatch(
                self._ctx.run(argv, stdin=remote_type_stdin(text, step), timeout=REMOTE_TIMEOUT_S,
                              max_stdout=SCREEN_MOST), self._finished)
            return self._seen(self._screen_of(result.data if result.code == 0 and not result.timed_out else None))
        if await self._local(made(self._pane, text, self._socket)) is None:
            return None
        await asyncio.sleep(SETTLE_S)
        return await self.look()

    async def wipe(self, count: int) -> list[str] | None:
        """Send `count` Backspaces, and look; None where either failed."""
        if self._pane is None or not 1 <= count <= TYPED_MOST:
            return None
        self.erased += count
        if self._destination is not None:
            return self._seen(await self._step("wipe", str(count)))
        if await self._local(wipe_argv(self._pane, count, self._socket)) is None:
            return None
        await asyncio.sleep(SETTLE_S)
        return await self.look()

    async def erase(self) -> None:
        """Send one Backspace, and count it."""
        if self._pane is None:
            return
        self.erased += 1
        if self._destination is not None:
            await self._step("erase")
        else:
            await self._local(key_argv(self._pane, "BSpace", self._socket))

    async def enter(self, at: str | None = None) -> bool:
        """Send Enter; whether the command that sent it succeeded. With `at`, the cursor's place in the look that
        allowed the Enter (`cursor_of`), it is sent only while the cursor stands there (`enter_argv`; CC-235); where it did not,
        `moved` says so, and no key went, which another failure does not say."""
        self.moved = False
        if self._pane is None:
            return False
        if self._destination is not None:
            result = await self._remote("enter", at)
            self._expect()
            self.moved = isinstance(result, dict) and result.get("state") == "moved"
            return isinstance(result, dict) and result.get("state") == "sent"
        said = await self._local(key_argv(self._pane, "Enter", self._socket) if at is None
                                 else enter_argv(self._pane, at, self._socket))
        self.moved = said is not None and said.strip() == "moved"
        return said == ""

    def _expect(self) -> None:
        """Tell the sessions' reader that an Enter was sent into this pane, another host's, whether or not its
        command succeeded, since one that failed may have sent its key: the session goes on to something, which
        the reader then reads sooner than its host's next round (`readers.pinative.PiNative.expect`; CC-155). A
        reader that fails at it costs the Enter nothing."""
        try:
            if self._ctx.pinative is not None:
                self._ctx.pinative.expect(self._session)
        except Exception as error:
            log_event("native.expect_failed", session=self._session.id, error=type(error).__name__.lower())

    async def _local(self, argv: list[str]) -> str | None:
        cfg = self._ctx.cfg
        if cfg.tmux_tmpdir is not None and not cfg.tmux_tmpdir.is_dir():
            return None  # development with no fleet: tmux would dial the live server
        command = self._ctx.run_text(argv, timeout=TMUX_TIMEOUT_S, env=development_env(cfg),
                                     **({"quiet": True} if self._quiet else {}))
        result = (await questionlock.dispatch(command, lambda r: r.code == 0 and not r.timed_out)
                  if _TYPING.intersection(argv) else await command)
        return result.text if result.code == 0 and not result.timed_out and result.text is not None else None

    @staticmethod
    def _finished(result):
        return (result.code == 0 and not result.timed_out and isinstance(result.data, dict)
                and result.data.get("state") in ("sent", "seen", "moved"))

    async def _remote(self, step: str, key: str | None = None) -> object:
        argv = remote_step_argv(self._destination, step, self._name, self._pane or "-", key, socket=self._socket)
        command = self._ctx.run(argv, stdin=REMOTE_STEP, timeout=REMOTE_TIMEOUT_S, max_stdout=SCREEN_MOST)
        result = await command if step == "look" else await questionlock.dispatch(command, self._finished)
        return result.data if result.code == 0 and not result.timed_out else None

    async def _step(self, step: str, key: str | None = None) -> list[str] | None:
        return self._screen_of(await self._remote(step, key))

    @staticmethod
    def _screen_of(data: object) -> list[str] | None:
        """The pane's lines that a remote step's answer holds; None for an answer that holds none."""
        screen = data.get("screen") if isinstance(data, dict) and data.get("state") == "seen" else None
        if not isinstance(screen, list) or not screen or screen[-1] != "" \
                or not all(isinstance(line, str) for line in screen):
            return None
        return screen[:-1]


def unseen(screen: list[str] | None) -> str | None:
    """Why a look shows no screen that a box may be read of: `no_terminal` for a look that failed, a dead pane or
    flags out of their form, and `scrolled` for a pane in a mode of tmux's own, where keys go to tmux; None for a
    screen that may be read."""
    if not screen:
        return "no_terminal"
    flags = screen[0].split()
    if len(flags) < 3 or flags[1] != "0" or flags[0] not in ("0", "1"):
        return "no_terminal"
    return "scrolled" if flags[0] != "0" else None


def box_on(screen: list[str] | None, read=pibox.read_box) -> tuple[object | None, str | None]:
    """What a look shows: the box, as `read` reads one of a screen's lines, pi-ask-user's (`pibox.read_box`) or
    Claude Code's dialog (`claudebox.read_box`); or why none is read, `no_terminal` for a look that failed, a dead
    pane or flags out of their form, `scrolled` for a pane in a mode of tmux's own, where keys go to tmux
    (`unseen`), and `no_box`."""
    why = unseen(screen)
    if why is not None:
        return None, why
    box = read([line.rstrip() for line in screen[1:]])
    return (box, None) if box is not None else (None, "no_box")


def looked(terminal: Terminal, word: Callable[[list[str]], str] | None) -> dict:
    """What a stopped answer's line of the log says of the LAST look that the answer had (`Terminal.last`;
    CC-191): `read`, the reader's verdict of it, a word of `logrule.READS`, which `word` gives of a screen's
    lines where the look shows one that may be read, None where the answer had no call to read it by; `rows`,
    the pane's rows by the look's own lines; and `cols`, the width of pi-ask-user's frame on it, which is its
    pane's, None where it shows none. Words and counts, and never a word of the screen's. The fields say what
    stood there when the answer stopped: `other_box` and `digit_typed` do not say whether a frame stood unread,
    showed other options, or was gone. A reader that fails at it costs the stop nothing: `read` is then None."""
    screen = terminal.last
    why = unseen(screen)
    if why == "no_terminal":
        return {"read": "no_look", "cols": None, "rows": None}
    lines = [line.rstrip() for line in screen[1:]]
    try:
        read = "scrolled" if why is not None else None if word is None else word(lines)
        cols = pibox.frame_width(lines)
    except Exception as error:
        log_event("native.read_unsaid", error=type(error).__name__.lower())
        read, cols = None, None
    return {"read": read if read in READS else None, "cols": cols, "rows": len(lines)}


def whole_word(found: object, own: Callable[[object], bool]) -> str:
    """The reader's verdict (`looked`'s `read`) of a dialog that its reader reads whole or not at all: a goal
    draft's, pi-warden's, Codex's question and its approval, and the limit menu (CC-216). `found` is what that
    reader made of a screen's lines: None, no dialog there, `no_frame`; a word of the reader's own for why a part
    of a dialog is not whole, `pointer` where that is its word, a pointer on no row or on more than one, and
    `unread_frame` for every other; or the dialog whole, `fits` where it is the call's own, as `own` says of it,
    and `question` where it is another's: another kind of draft, another title, another call's words. The
    reader's own word is never passed on: what is said is a word of `logrule.READS`."""
    if found is None:
        return "no_frame"
    if isinstance(found, str):
        return "pointer" if found == "pointer" else "unread_frame"
    return "fits" if own(found) else "question"


def _pi_read(lines: list[str], asked: Asked) -> str:
    """The reader's verdict of a screen's `lines` for the box of the call `asked`, of one question (`looked`)."""
    box = pibox.read_box(lines)
    if box is None:
        return "editor" if pibox.read_editor(lines) is not None else \
            "unread_frame" if pibox.frame_width(lines) is not None else "no_frame"
    return pibox.fits(box, asked) or "fits"


def _claude_read(lines: list[str], asked: claudenative.Asked) -> str:
    """The same for Claude Code's dialog of one question, which has no frame to stand unread: a dialog that is
    read, or none."""
    box = claudebox.read_box(lines)
    return "no_frame" if box is None else claudebox.fits(box, asked.questions[0]) or "fits"


def pi_editor(screen: list[str] | None, asked: Asked) -> str | None:
    """The words that pi-ask-user's editor of a typed answer shows, squeezed, where `screen`, a look's lines,
    shows the editor of the question of `asked` (`pibox.read_editor`; C8.19): its prompt beginning with the
    question's opening words. None where it shows none, another question's among them."""
    editor, _ = box_on(screen, pibox.read_editor)
    opening = pibox.squeezed(asked.question or "")[:pibox.OPENING_MOST]
    return editor.text if editor is not None and opening and editor.prompt.startswith(opening) else None


def cursor_of(screen: list[str] | None) -> str | None:
    """Where the terminal's cursor stood at a look, as `Terminal.enter` takes it (CURSOR); None for a look that failed
    or that does not say."""
    flags = screen[0].split() if screen else []
    return flags[3] if len(flags) > 3 and CURSOR.fullmatch(flags[3]) else None


def pi_composer(screen: list[str] | None) -> pibox.Composer | None:
    """Pi's own editor on `screen`, a look's lines, where it takes the keys (`pibox.composer`; CC-235). None, on which
    nothing is typed, for every other look: a dialog's; one that failed, of a dead pane, or of a pane in a mode of
    tmux's own; and one that does not say where the cursor stands."""
    at = cursor_of(screen)
    return None if at is None else box_on(
        screen, lambda lines: pibox.composer(lines, *(int(one) for one in at.split("."))))[0]


# The session's own record.

async def read_now(ctx: Context, session: Session, destination: str | None, *,
                   require_held: bool = False) -> tuple[pinative.Reading, list]:
    """The session's record read now (`_read_now`); and what an answer's first read says of the session's goal, kept for
    what follows the answer (`_GOAL_SEEN`), whose failure costs the read nothing."""
    reading, lines = await _read_now(ctx, session, destination, require_held=require_held)
    seen = _GOAL_SEEN.get()
    if seen is not None and "was" not in seen:
        try:
            from agent_inbox.executors import goalresume  # which builds on this module
            seen["was"] = session, goalresume.seen(ctx, session, reading)
        except Exception as error:
            log_event("native.goal_unseen", session=session.id, error=type(error).__name__.lower())
    return reading, lines


def goal_seen() -> dict | None:
    """What the first read of the answer now under way said of its session's goal (`_GOAL_SEEN`), as plain JSON; None
    where it said nothing that a resume may follow."""
    return ((_GOAL_SEEN.get() or {}).get("was") or (None, None))[1]


async def _read_now(ctx: Context, session: Session, destination: str | None, *,
                    require_held: bool = False) -> tuple[pinative.Reading, list]:
    """The session's record read now: its reading and its tail's lines (`pinative.read_record`; for a Claude
    session its transcript's, `claudenative.read_record`), over ssh for a session of another host. `unknown` with
    no lines where the context has no reader to say where the records are, and where the read fails.

    A Pi session is read by the reader itself (`PiNative.record_now`), which reads the file that it would
    read at its own round, the one that the session's Pi holds open where that is not its directory's (CC-134;
    on another host by the reader's one command there, CC-141), after a look of its own. Within one answer (`send_native_answer`) it is told what the answer's
    first read was of: a session whose Pi was restarted since, or whose record is another file, reads `unknown`
    from then on, and no key follows."""
    reader = ctx.pinative
    if reader is None:
        return pinative.unknown("no-reader"), []
    try:
        if require_held:
            return await reader.record_now(session, _RECORD_SEEN.get(), destination, require_held=True)
        if session.tool == "claude":
            return await _read_claude(ctx, session, destination)
        if session.tool == "codex":  # a Codex session's rollout, of this host alone (C8.27)
            records = getattr(reader, "codex", None)
            if records is None or destination is not None:
                return pinative.unknown("no-reader"), []
            return await records.record_now(ctx, session, _RECORD_SEEN.get())
        if destination is None:
            now = getattr(reader, "record_now", None)
            if callable(now):
                return await now(session, _RECORD_SEEN.get())
            return await asyncio.to_thread(pinative.read_record, reader.roots, session.id)
        now = getattr(reader, "record_now", None)
        if callable(now):  # the same file as the reader's rounds read, by the same command (CC-141)
            return await now(session, _RECORD_SEEN.get(), destination)
        argv = pinative.remote_argv(destination, {session.id: None})
        if argv is None:
            return pinative.unknown("no-destination"), []
        result = await ctx.run(argv, stdin=pinative.REMOTE_SCRIPT, timeout=REMOTE_TIMEOUT_S,
                               max_stdout=pinative.REMOTE_OUTPUT_MOST)
        return await asyncio.to_thread(pinative.remote_record, result, session.id)
    except Exception as error:
        log_event("native.read_failed", session=session.id, error=type(error).__name__.lower())
        return pinative.unknown("read-failed"), []


async def seen_gone(terminal: Terminal, read: Callable) -> bool:
    """After Enter: whether the screen is seen with nothing in it that `read` reads, a dialog whole or a part
    of one, at two looks in a row, within LOOKS_MOST looks SETTLE_S apart. One look can fall between two
    drawings of the screen, so one proves nothing; nor does a look that could not be had. No key is sent."""
    gone = 0
    for look in range(LOOKS_MOST):
        if look:
            await asyncio.sleep(SETTLE_S)
        screen = await terminal.look()
        gone = gone + 1 if unseen(screen) is None and read(screen[1:]) is None else 0
        if gone == 2:
            return True
    return False


async def _read_claude(ctx: Context, session: Session, destination: str | None) -> tuple[pinative.Reading, list]:
    """`read_now` for a Claude session: the transcript that its listing names, read afresh, here from the file
    system and for another host by the reader's own command, the session named to it as the reader names it
    (`claudenative.remote_locator`)."""
    if destination is None:
        return await asyncio.to_thread(claudenative.read_record, session.transcript_path, ctx.pinative.claude_roots,
                                       session.claude_session_id)
    locator = claudenative.remote_locator(session.transcript_path, session.claude_session_id)
    if isinstance(locator, pinative.Reading):
        return locator, []
    argv = pinative.remote_argv(destination, {}, {session.id: (None, locator)})
    if argv is None:
        return pinative.unknown("no-destination"), []
    result = await ctx.run(argv, stdin=pinative.REMOTE_SCRIPT, timeout=REMOTE_TIMEOUT_S,
                           max_stdout=pinative.REMOTE_OUTPUT_MOST)
    return await asyncio.to_thread(pinative.remote_claude_record, result, session.id, locator)


def names(result: dict, title: str) -> bool:
    """Whether the call's `result` (`pinative.result_of`) says that the option `title` was chosen, and nothing
    else: by its `details`, a selection of that one title with no comment, not cancelled; or, for a result that
    carries no details at all, by its text, `User answered: <title>`."""
    if result["kind"] is None and result["selections"] is None and result["cancelled"] is None:
        return result["text"] == f"User answered: {title}"
    return (result["kind"] == "selection" and result["selections"] == (title,) and result["comment"] is None
            and result["cancelled"] is False)


# The answer.

async def send_native_answer(ctx: Context, item: dict, answer: dict) -> dict:
    """Carry `answer`, the app's answer to the Pi call's item `item` as its applier hands it over, to the session's
    box (the module's docstring), and return the receipt that the answer then has. While it runs the answer is
    this process's (`_SENDING`)."""
    sending = (answer["device_id"], answer["answer_id"])
    _SENDING[sending] = ctx.clock.monotonic()
    seen, goal = _RECORD_SEEN.set({}), _GOAL_SEEN.set({})
    try:
        return await _send(ctx, item, answer)
    finally:
        _RECORD_SEEN.reset(seen)
        _GOAL_SEEN.reset(goal)
        _SENDING.pop(sending, None)


async def _send(ctx: Context, item: dict, answer: dict) -> dict:
    session_id = item["asker"]["session_id"]
    session = None if ctx.catalog is None or session_id is None else ctx.catalog.session(session_id)
    if broker_owned(item) or "opening" in (answer.get("form") or {}):
        from agent_inbox.executors import direct
        return await direct.send(ctx, session, item, answer)
    if session is None:
        return _write(ctx, item["id"], answer, _NOT_SENT, ctx.clock.now(), why="no_terminal")
    from agent_inbox.executors.questionlock import permit
    async with permit(ctx, session) as ready:
        if not ready:
            return _write(ctx, item["id"], answer, _NOT_SENT, ctx.clock.now(), why="at_terminal")
        return await _send_terminal(ctx, item, answer, session)


async def _send_terminal(ctx: Context, item: dict, answer: dict, session: Session) -> dict:
    try:
        terminal, destination = _terminal(ctx, item, session, answer)
    except _Stop as stop:
        log_event("native.not_sent", target=item["id"], answer=answer["answer_id"], cause=stop.why)
        return _write(ctx, item["id"], answer, stop.outcome, ctx.clock.now(), why=stop.why)
    if answer.get("form") is not None:  # a form answered whole (C8.30): every question from its step on, and the review
        from agent_inbox.executors import nativeform  # which builds on this module
        return await nativeform.send_form(ctx, item, answer, session, destination)
    if goaldraft.is_goal(item):  # a goal draft's dialog (C8.23): arrows and Enter, by what the screen shows
        from agent_inbox.executors import nativegoal  # which builds on this module
        return await nativegoal.send_choice(ctx, item, answer, session, terminal, destination)
    if limitmenu.is_limit(item):  # the rate-limit options menu (C8.24): arrows and Enter, as a goal draft's
        from agent_inbox.executors import nativelimit  # which builds on this module
        return await nativelimit.send_choice(ctx, item, answer, session, terminal, destination)
    if wardenhold.is_hold(item):  # a call that pi-warden held: one message into the session's chat, and no key
        from agent_inbox.executors import wardensteer  # which builds on this module
        return await wardensteer.send_choice(ctx, item, answer, session, terminal, destination)
    if suggestedask.is_suggested(item):  # a message's suggested replies (CC-234): one message, or none, and no key
        from agent_inbox.executors import suggestedsend  # which builds on this module
        return await suggestedsend.send_choice(ctx, item, answer, session, terminal, destination)
    if codexask.is_question(item):  # a Codex session's question (C8.27): arrows and Enter, by what the screen shows
        from agent_inbox.executors import nativecodex  # which builds on this module
        return await nativecodex.send_choice(ctx, item, answer, session, terminal, destination)
    if codexask.is_approval(item):  # Codex's approval of a command or a patch (C8.28): one arrow at the most, and Enter
        from agent_inbox.executors import nativecodex  # which builds on this module
        return await nativecodex.send_approval(ctx, item, answer, session, terminal, destination)
    if wardendialog.is_dialog(item):  # pi-warden's own dialog: an arrow at the most and Enter, as a goal draft's
        from agent_inbox.executors import nativewarden  # which builds on this module
        return await nativewarden.send_choice(ctx, item, answer, session, terminal, destination)
    if selectdialog.is_select(item):  # a script's select dialog (CC-231): arrows, the auditor's key, and Enter
        from agent_inbox.executors import nativeselect  # which builds on this module
        return await nativeselect.send_choice(ctx, item, answer, session, terminal, destination)
    if goalask.is_quest(item) or goalask.is_tasks(item):  # pi-goal-x's questionnaire and its task list (C8.29)
        from agent_inbox.executors import nativegoalask  # which builds on this module
        return await nativegoalask.send_choice(ctx, item, answer, session, terminal, destination)
    if answer.get("choices") is not None and item["form"] is None:  # the boxes of a question that takes several
        from agent_inbox.executors import nativechecks  # which builds on this module
        return await nativechecks.send_choices(ctx, item, answer, session, terminal, destination)
    if session.tool == "claude" and claudenative.SCREEN_MARK in item["native"]["tool_use_id"] \
            and answer.get("text") is None:  # a Code Mode session's question, read from its screen (C8.20)
        from agent_inbox.executors import nativescreen  # which builds on this module
        if claudenative.menu_card(item["native"]["tool_use_id"]) is not None:  # one whose line is late (CC-178)
            return await nativescreen.send_menu(ctx, item, answer, session, terminal, destination)
        return await nativescreen.send_choice(ctx, item, answer, session, terminal, destination)
    if answer.get("text") is not None and item["form"] is None:  # John's own words, typed into the box (C8.19)
        from agent_inbox.executors import nativetext  # which builds on this module
        return await nativetext.send_text(ctx, item, answer, session, terminal, destination)
    if item["form"] is not None:  # a call of several questions, a question a tap or a typed answer (C8.18)
        from agent_inbox.executors import nativeform  # which builds on this module
        return await nativeform.send_step(ctx, item, answer, session, terminal, destination)
    way = _CLAUDE if session.tool == "claude" else _PI
    called, stood, wanted, asked = False, None, None, None
    try:
        async with ctx.locks.lock(session.id):
            if not _unsettled(ctx.db, item["id"], answer):
                log_event("native.settled_elsewhere", target=item["id"], answer=answer["answer_id"])
                return _kept(ctx.db, answer["device_id"], answer["answer_id"])
            asked = await _standing(ctx, item, session, destination, answer, way)
            screen = await terminal.look()
            box, why = box_on(screen, way.read_box)
            if box is None and why == "no_box" and way is _PI:
                # The box of this question at its editor of a typed answer shows no list to choose from, and
                # Escape is never sent (CC-168): empty, his words still answer it; with words, nothing does
                held = pi_editor(screen, asked)
                why = why if held is None else "typed_into" if held else "at_editor"
            if box is None:
                raise _Stop(_NOT_SENT, why)
            unfit = way.unfit(box, asked, terminal)
            if unfit is not None:
                raise _Stop(_NOT_SENT, unfit)
            # Settled while this waited, as the tick settles an answer held past its bound: nothing is typed for it.
            if not _unsettled(ctx.db, item["id"], answer):
                log_event("native.settled_elsewhere", target=item["id"], answer=answer["answer_id"])
                return _kept(ctx.db, answer["device_id"], answer["answer_id"])
            if not _calling(ctx, item["id"], answer):
                raise _Stop(_NOT_SENT, "unbegun")
            called, stood, wanted = True, box.highlighted(), int(answer["choice"])
            await way.choose(terminal, asked, wanted, stood)
            # The screen cannot tell this call's box from the same question asked again: the record can.
            reading, _ = await read_now(ctx, session, destination)
            if reading.state != "pending" or reading.asked.call_id != asked.call_id:
                raise _Stop(_NOT_SENT, way.blind, blind=True)
            await terminal.enter()
            outcome = await _confirmed(ctx, session, destination, asked, wanted, way.said)
    except _Stop as stop:
        why, pointer = stop.why, None
        # A key that moved the pointer left it on another row than the one it stood on (and, in a Pi box, than
        # the one meant): a bare Enter at the terminal would take that row, so the answer names it.
        if terminal.digits + terminal.arrows and stop.outcome == _NOT_SENT \
                and terminal.pointer not in way.unnamed(stood, wanted):
            why, pointer = way.moved, terminal.pointer
        log_event("native.stopped", target=item["id"], answer=answer["answer_id"], outcome=stop.outcome,
                  cause=why, digits=terminal.digits, arrows=terminal.arrows, erased=terminal.erased,
                  cleared=terminal.cleared, step=None, blind=stop.blind,
                  **looked(terminal, None if asked is None else lambda lines: way.read(lines, asked)))
        return _write(ctx, item["id"], answer, stop.outcome, ctx.clock.now(), why=why, pointer=pointer,
                      digits=terminal.digits if called else None, arrows=way.arrows(terminal))
    return _write(ctx, item["id"], answer, outcome, ctx.clock.now(), digits=terminal.digits,
                  arrows=way.arrows(terminal))


def _terminal(ctx: Context, item: dict, session: Session | None, answer: dict) -> tuple[Terminal, str | None]:
    """The terminal of the item's session and, for a session of another host, where ssh reaches it; or the stop
    that says why no key may be sent at all: an item that is not a session's own call's, or not one that the
    inbox answers, as its shaper marked it; a choice past the ninth option; a session that is neither Pi's nor
    Claude's, that the
    catalog lacks, or with no tmux session's name in its form, or on a host with no destination in its form.

    The answer of a whole form (C8.30), which names no option of the item's own, is one that the item takes while
    it is a form that says its questions; each of its answers is held to the session's record, read afresh, by
    its own executor before a key (`nativeform.send_form`). That executor looks at each question through a
    terminal of its own, so the one returned here is not used for it."""
    choice, several = answer["choice"], answer.get("choices")
    served = {option["key"]: option for option in item["options"] or ()}
    reply = item["escapes"]["reply"] or {}
    if answer.get("form") is not None:  # every question's answer at once: by the form's own questions (C8.30)
        asked = (item["form"] or {}).get("questions") is not None
    elif answer.get("text") is not None:  # a typed answer goes by the item's Reply (C8.19), and by no option
        asked = reply.get("enabled") is True and reply.get("via") == NATIVE_TEXT
    else:  # an option's key, or for a question that takes several (CC-179) the keys of those checked, ascending
        keys = [choice] if several is None else several
        asked = ((several is not None) == (item.get("select") == SELECT_MANY) and bool(keys)
                 and sorted(set(keys)) == list(keys)
                 and all(key in served and served[key]["enabled"] and len(key) == 1 and key in DIGITS for key in keys))
    if (not item["id"].startswith("page:") or item["native"].get("tool_use_id") is None
            or item["marks"]["needs_pane"] is not None or not asked):
        raise _Stop(_NOT_SENT, "at_terminal")
    # A Codex call's item is answered in a Codex session, a message's suggested replies in their session whatever
    # its tool (CC-234), and every other in a Pi or a Claude one
    tools = (codexask.TOOL,) if codexask.is_codex(item) else (*pinative.TOOLS, codexask.TOOL) \
        if suggestedask.is_suggested(item) else pinative.TOOLS
    if session is None or session.tool not in tools or not isinstance(session.tmux_session, str) \
            or TMUX_NAME.fullmatch(session.tmux_session) is None:
        raise _Stop(_NOT_SENT, "no_terminal")
    destination = None
    if session.host != HERA:
        destination = ctx.catalog.destination(session.host)
        if destination is None or pinative.DESTINATION.fullmatch(destination) is None:
            raise _Stop(_NOT_SENT, "no_terminal")
    return Terminal(ctx, session, destination), destination


async def _standing(ctx: Context, item: dict, session: Session, destination: str | None, answer: dict,
                    way: "_Way") -> object:
    """The item's call as the session's record now holds it, pending (the module's step 1); or the stop: `gone`
    where the record shows it pending no more, and `not_sent` where the record cannot be read, or the call is not
    the question that the item shows, with the option that John chose under his key (`way.shown`)."""
    reading, _ = await read_now(ctx, session, destination)
    if reading.state == "unknown":
        raise _Stop(_NOT_SENT, "no_record")
    if reading.state != "pending" or native_id(session.id, reading.asked.call_id) != item["id"]:
        raise _Stop(_GONE)
    if not way.shown(item, session, reading.asked, int(answer["choice"])):
        raise _Stop(_NOT_SENT, "changed")
    return reading.asked


def _pi_shown(item: dict, session: Session, asked: object, number: int) -> bool:
    """Whether `asked`, a Pi session's pending call, is the question that `item` shows, one that the inbox
    answers, with an option under the number `number`."""
    if not isinstance(asked, Asked) or answerable(session, asked) is not None:
        return False
    shown = [option["label"] for option in item["options"]]
    return (len(asked.options) == len(shown) and number <= len(shown) and served(asked.question) == item["ask"]
            and all(served(title) == label for (title, _), label in zip(asked.options, shown)))


OWED, SEEN_OFF = "owed", "off"  # `Terminal.comment`


def _pi_unfit(box: pibox.Box, asked: Asked, terminal: Terminal) -> str | None:
    """Why `box` is not the box of `asked` to send a key to, as the answer's line says it; None where it is. A
    box of the call's whose window hides a comment's row (`pibox.UNSEEN`; CC-184) is the call's: `terminal`, the
    answer's own, is told that the row's state is owed a look before its Enter (`_noted`, `_peek`)."""
    unfit = _noted(terminal, box, pibox.fits(box, asked))
    return None if unfit is None else "typed_into" if unfit in ("filter", "comment") else "other_box"


def _noted(terminal: Terminal, box: pibox.Box, unfit: str | None) -> str | None:
    """`unfit`, what `pibox.fits` says of `box`, a look's, with what the look says of a comment's row kept on
    `terminal`: seen unticked, for a box that fits and shows the row so; owed, for a box whose window hides it,
    unless a look of this answer saw it unticked already. A box whose row is owed or was seen so is the call's:
    None is returned for it."""
    if unfit is None and box.comment is False:
        terminal.comment = SEEN_OFF
    elif unfit == pibox.UNSEEN:
        terminal.comment = terminal.comment or OWED
        return None
    return unfit


def _pi_said(lines: list, asked: Asked, wanted: int) -> bool | None:
    """Whether the record's `lines` hold the call's result and it names the option `wanted` (`names`); None
    while they hold none."""
    result = pinative.result_of(lines, asked.call_id)
    return None if result is None else names(result, asked.options[wanted - 1][0])


async def _choose(terminal: Terminal, asked: Asked, wanted: int, stood: int | None, read=pibox.read_box, *,
                  peek: bool = True) -> None:
    """Bring the pointer to the option `wanted` and see it MOVE there, so that the box is known to be live before
    Enter may follow (the module's step 3). `stood` is the option that the pointer was on at the first look, None
    for none: where it is `wanted` already, another option's digit is sent first, the next one's, or the one
    before for the last that a digit reaches, and the pointer seen on it. Or stop `not_sent` (`_point`). `read`
    reads the question's box of a screen's lines: a box of one question, or the page of a batch (C8.18).

    Where the first look showed a comment's row hidden by the window (`Terminal.comment` owed; CC-184), the row
    is looked at first (`_peek`), which moves the pointer to the list's last row and so proves the box live too:
    no other option's digit is then sent. With `peek` false the caller's own next key is that look's, as the
    typed answer's Up is, and nothing is added here. `_peek` returns only with the row seen unticked, so no
    Enter of an option follows a state that is owed still."""
    if peek and terminal.comment == OWED:
        await _peek(terminal, asked, read)
    elif stood == wanted:
        await _point(terminal, asked, wanted + 1 if wanted < min(len(asked.options), len(DIGITS)) else wanted - 1,
                     read)
    await _point(terminal, asked, wanted, read)


async def _peek(terminal: Terminal, asked: Asked, read=pibox.read_box) -> None:
    """See the state of a comment's row that the window does not show, by two keys that change nothing
    (pi-ask-user's `handleInput`; CC-184): the digit 1, which puts the pointer on option 1, seen there (`_point`);
    then ONE Up, which goes round to the list's LAST row. A window shows the pointer's row, the rows after it and
    then those before it, so the comment's row is then on the screen: right over `Type something.`, or, for a
    call that takes no typed answer, the last row itself. The look after Up, within LOOKS_MOST looks, must show
    this call's box with the pointer on that last row and the comment's row unticked. Or stop `not_sent`, with
    no further key and the pointer where it is, which chooses nothing: `typed_into` for a row that is ticked,
    as for any comment turned on; `at_terminal` where the row is not shown even so, the list having one row of
    room; `arrow_stuck` where the box is the call's and the pointer is not on its last row; `arrow_sent` for
    anything else. Space and Enter, which tick the row, and Escape are never sent."""
    await _point(terminal, asked, 1, read)
    screen = await terminal.arrow("Up")
    stands = False
    for look in range(LOOKS_MOST):
        if look:
            await asyncio.sleep(SETTLE_S)
            screen = await terminal.look()
        box, _ = box_on(screen, read)
        unfit = None if box is None else pibox.fits(box, asked)
        stands = box is not None and unfit in (None, pibox.UNSEEN, "comment")
        if stands and pibox.on_last(box, asked):
            terminal.pointer = box.highlighted()
            if unfit == "comment":
                raise _Stop(_NOT_SENT, "typed_into")
            if unfit == pibox.UNSEEN or box.comment is not False:
                raise _Stop(_NOT_SENT, "at_terminal")
            terminal.comment = SEEN_OFF
            return
    raise _Stop(_NOT_SENT, "arrow_stuck" if stands else "arrow_sent")


async def _point(terminal: Terminal, asked: Asked, number: int, read=pibox.read_box) -> None:
    """Send the digit of the option `number`, and see the pointer on it in this question's box, within LOOKS_MOST
    looks SETTLE_S apart; or stop `not_sent`, having taken the digit out of a filter that shows it alone
    (`_filter_of`; CC-190): `wrong_row` where the box is this question's still and its pointer is elsewhere, and
    `digit_typed` where the box is another, is gone, or could not be looked at, so that where the digit went is
    not known.

    The one Backspace goes only where the last look shows a filter whose line holds this digit and nothing else
    that a screen can show, which is the gateway's own: it sent the digit after a look that showed the filter
    empty. That is the box of this question or of another, and a batch's page whichever it is, its list emptied by
    the digit or not: the digit is typed text wherever the list shows fewer options than it when the key lands
    (`pibox`, "A filter that matches no option"). A filter that shows anything else is left as it is.

    What the line cannot show is white space after the digit, as a hand's Space within the settle leaves: the
    Backspace then takes the space, and the digit stays. So ONE look follows the Backspace, for the record alone
    (`Terminal.cleared`, the stop's line of the log; CC-191): whether the filter then holds nothing. No second
    Backspace is sent whatever it shows, and the stop is `digit_typed` either way."""
    digit = str(number)
    screen = await terminal.digit(digit)
    box, held = None, None
    for look in range(LOOKS_MOST):
        if look:
            await asyncio.sleep(SETTLE_S)
            screen = await terminal.look()
        box, _ = box_on(screen, read)
        if box is not None and _pi_fits(terminal, box, asked):
            terminal.pointer = box.highlighted()
            if terminal.pointer == number:
                return
        held = _filter_of(screen)
        if held:
            break  # the digit went into a filter: no later look shows the pointer on the option
    if held == digit:
        await terminal.erase()
        await asyncio.sleep(SETTLE_S)
        terminal.cleared = _filter_of(await terminal.look()) == ""
    raise _Stop(_NOT_SENT, "wrong_row" if box is not None and _pi_fits(terminal, box, asked) else "digit_typed")


def _filter_of(screen: list[str] | None) -> str | None:
    """What the filter of pi-ask-user's list on `screen`, a look's lines, holds: of the box of one question, or of
    the page that a batch shows, whichever question's it is; the empty text for a filter that holds nothing. None
    where the screen shows no such list that can be read."""
    box, _ = box_on(screen, pibox.read_box)
    if box is None:
        batch, _ = box_on(screen, pibox.read_batch)
        box = None if batch is None else batch.box
    return None if box is None else box.query


def _pi_fits(terminal: Terminal, box: pibox.Box, asked: Asked) -> bool:
    """Whether `box`, a later look's, is the call's still: as `pibox.fits` says, or, with a comment's row that
    its window hides, for an answer that knows of that row: one that owes its state a look yet, or saw it
    unticked (`_noted`). A box that shows the row ticked is the call's no more, whenever it is seen."""
    unfit = pibox.fits(box, asked)
    return unfit is None or (unfit == pibox.UNSEEN and terminal.comment is not None)


async def _confirmed(ctx: Context, session: Session, destination: str | None, asked: object, wanted: int,
                     says: Callable) -> str:
    """After Enter: `answered` once the session's record holds the call's result and it names the option `wanted`
    (`says`, a way's `said`: what the record says came of the call); `uncertain` for a result that says anything
    else, and for none within CONFIRM_S, read every CONFIRM_EVERY_S, CONFIRM_READS_MOST times at the most and
    twice at the least."""
    loop = asyncio.get_running_loop()
    began = loop.time()
    for read in range(CONFIRM_READS_MOST):
        if read:
            if read > 1 and loop.time() - began >= CONFIRM_S:
                break
            await asyncio.sleep(CONFIRM_EVERY_S)
        _, lines = await read_now(ctx, session, destination)
        said = says(lines, asked, wanted)
        if said is not None:
            return _ANSWERED if said else _UNCERTAIN
    return _UNCERTAIN


# A Claude session's dialog (C8.16).

def _claude_shown(item: dict, session: Session, asked: object, number: int) -> bool:
    """Whether `asked`, a Claude session's pending call, is the question that `item` shows, one that the inbox
    answers, with an option under the number `number`."""
    if not isinstance(asked, claudenative.Asked) or claudeask.answerable(session, asked) is not None:
        return False
    only, shown = asked.questions[0], [option["label"] for option in item["options"]]
    if only.multiple:  # a question of boxes has another dialog and another answer (`nativechecks`; CC-179)
        return False
    return (len(only.options) == len(shown) and number <= len(shown) and served(only.question) == item["ask"]
            and all(served(label) == text for (label, _), text in zip(only.options, shown)))


def _claude_unfit(box: claudebox.Box, asked: claudenative.Asked, terminal: Terminal) -> str | None:
    """Why `box` is not the dialog of `asked` to send a key to, as the answer's line says it; None where it is."""
    unfit = claudebox.fits(box, asked.questions[0])
    return None if unfit is None else "typed_into" if unfit == "typed" else "other_box"


async def _walk(terminal: Terminal, asked: claudenative.Asked, wanted: int, stood: int | None) -> None:
    """Bring the pointer of Claude Code's dialog to the option `wanted` by Down and Up, one row a key, and see it
    there after each, so that the dialog is known to be live before Enter may follow: where the pointer stands
    on `wanted` already, Down is sent first and the pointer seen on the row after it, which every dialog has, the
    typed answer's at the least, and then Up. No digit is ever sent: in this dialog a digit chooses its option
    and submits at once. Or stop `not_sent` (`_step`)."""
    await walk(terminal, asked.questions[0], wanted, stood, claudebox.read_box)


async def walk(terminal: Terminal, question: claudenative.Question, wanted: int, stood: int | None, read) -> None:
    """`_walk` for the dialog of `question`, which `read` reads of a screen's lines: the dialog of one question,
    or the tab of a dialog of several (C8.18)."""
    if stood is None:
        raise _Stop(_NOT_SENT, "other_box")
    at = stood
    if at == wanted:
        at = await _step(terminal, question, "Down", at + 1, read)
    while at != wanted:
        at = await _step(terminal, question, *(("Down", at + 1) if at < wanted else ("Up", at - 1)), read)


async def _step(terminal: Terminal, question: claudenative.Question, key: str, to: int,
                read=claudebox.read_box) -> int:
    """Send the arrow `key`, and see the pointer on the row `to` of this question's dialog, within LOOKS_MOST
    looks SETTLE_S apart; or stop `not_sent`: `arrow_stuck` where the dialog is this question's still and its
    pointer is elsewhere, and `arrow_sent` where the dialog is another, is gone, or could not be looked at, so
    that where the arrow went is not known; and before the key where ARROWS_MOST were sent already."""
    if terminal.arrows >= ARROWS_MOST:
        raise _Stop(_NOT_SENT, "arrow_stuck")
    screen = await terminal.arrow(key)
    fits = False
    for look in range(LOOKS_MOST):
        if look:
            await asyncio.sleep(SETTLE_S)
            screen = await terminal.look()
        box, _ = box_on(screen, read)
        fits = box is not None and claudebox.fits(box, question) is None
        if fits:
            terminal.pointer = box.highlighted()
            if terminal.pointer == to:
                return to
    raise _Stop(_NOT_SENT, "arrow_stuck" if fits else "arrow_sent")


def _claude_said(lines: list, asked: claudenative.Asked, wanted: int) -> bool | None:
    """Whether the transcript's `lines` hold the call's result and it says that the option `wanted` answered the
    call's one question, and nothing else (`claudenative.result_of`): `toolUseResult.answers` holding that
    question alone with that option's label, and no error. None while they hold none."""
    result = claudenative.result_of(lines, asked.call_id)
    if result is None:
        return None
    only = asked.questions[0]
    return result["answers"] == {only.question: only.options[wanted - 1][0]} and not result["error"]


@dataclass(frozen=True)
class _Way:
    """How one tool's box is answered: `read_box`, its reader of a screen; `shown`, whether a pending call is the
    question that the item shows; `unfit`, why a box is not the call's; `choose`, the keys that bring the
    pointer to the option and prove the box live; `said`, what the record says came of the call; `blind`, the
    line of an answer stopped after its keys because the record no longer shows the call; `moved`, the line that
    names where a key left the pointer, and `unnamed`, where it names none, of the row that the pointer stood
    on and the one meant; `arrows`, the count of arrows that the audit keeps, None for a tool that sends
    none; and `read`, the reader's verdict of a screen for the line of a stop (`looked`)."""
    read_box: Callable
    shown: Callable
    unfit: Callable
    choose: Callable
    said: Callable
    blind: str
    moved: str
    unnamed: Callable
    arrows: Callable
    read: Callable


_PI = _Way(pibox.read_box, _pi_shown, _pi_unfit, _choose, _pi_said, "digit_typed", "moved",
           lambda stood, wanted: (None, stood, wanted), lambda terminal: terminal.arrows or None, _pi_read)
_CLAUDE = _Way(claudebox.read_box, _claude_shown, _claude_unfit, _walk, _claude_said, "arrow_sent", "arrow_moved",
               lambda stood, wanted: (None, stood), lambda terminal: terminal.arrows, _claude_read)


# What is written.

def _calling(ctx: Context, item_id: str, answer: dict) -> bool:
    """The `calling` record of an answer whose first key is about to be sent, in a transaction of its own; whether
    it was written. One that cannot be written is logged, and no key is sent."""
    try:
        append_audit(ctx.db, audit_body(AUDIT_OP, ctx.clock.now(), device_id=answer["device_id"],
                                        answer_id=answer["answer_id"], target=item_id, status=CALLING,
                                        reason=None), ctx.clock.now())
    except Exception as error:
        log_event("native.calling_unrecorded", target=item_id, error=type(error).__name__.lower())
        return False
    return True


def _unsettled(db: sqlite3.Connection, item_id: str, answer: dict) -> bool:
    """Whether the item still holds the answer in `sending`: nothing has settled it while its executor waited."""
    stored = get_item(db, item_id)
    return (stored is not None and stored["state"] == "sending"
            and holds_answer(stored, answer["device_id"], answer["answer_id"]))


def _receipt(ctx: Context, outcome: str, why: str | None, now: float, pointer: int | None = None,
             step: tuple[int, int] | None = None, done: str | None = None) -> dict:
    """C11.2's receipt of `outcome` (the module's table); `pointer` is the option that `moved`'s line names, and
    `step` the question chosen and how many the call asks, for `chosen`'s line (C8.18); `done` is the code of
    what an answer did, where its record says more than that it was taken, a goal draft's (C8.23)."""
    tz = ctx.cfg.tz
    if outcome == _ANSWERED and done in _SEEN_ONLY:  # the screen's word alone: sent, and never `recorded`
        return line_receipt("sent", done, now, tz)
    if outcome == _ANSWERED and done in _APPLIED_ONLY:  # nothing sent, as the answer itself says
        return line_receipt("applied", done, now, tz)
    if outcome == _ANSWERED:
        return line_receipt("recorded", done, now, tz)
    if outcome == _NOT_DONE:
        return new_receipt("refused", "not_done", GOAL_NOT_DONE[why], now)
    if outcome == _CHOSEN:
        return line_receipt("sent", "chosen", now, tz, n=step[0], m=step[1])
    if outcome == _MISMATCH:
        return line_receipt("refused", "draft_mismatch", now, tz)
    if outcome == _STOPPED:  # `step` is the page that the walk stopped at, and the review's pages
        return line_receipt("refused", "review_stopped", now, tz, n=step[0], m=step[1])
    if outcome == _FINISHED:
        return line_receipt("refused", "review_finished", now, tz, n=step[0], m=step[1], what=REVIEW_FINISHED[why])
    if outcome == _GONE:
        return line_receipt("refused", "changed", now, tz)
    if outcome == _NOT_SENT:
        return new_receipt("refused", "not_sent", NATIVE_NOT_SENT[why or "unbegun"].format(n=pointer), now)
    return line_receipt("uncertain", None, now, tz)


def _write(ctx: Context, item_id: str, answer: dict, outcome: str, now: float, *, why: str | None = None,
           digits: int | None = None, pointer: int | None = None, arrows: int | None = None,
           step: tuple[int, int] | None = None, shaped: Callable[[], dict] | None = None,
           progress: Progress | None = None, more: dict | None = None, done: str | None = None,
           late_proof: bool = False, was: tuple[Session, dict | None] | None = None) -> dict:
    """In one transaction: the receipt of `outcome` on the answer's row of `answers`, while that is unsettled, and
    on the item, moved as the outcome moves it (`_moved`), while the item still holds the answer in `sending`; and,
    for an answer whose `calling` record was written, the outcome's record, with `digits`, the digits that were
    sent, or -1 where that is not known, an executor cut off; None for an answer with no `calling` record;
    and with `arrows`, the arrows that were sent to a Claude session's dialog, where given. The
    receipt that the answer's row then holds is returned, the outcome's own for an answer the store has no row
    of.

    For a step of a call of several questions (C8.18): `step` is the step answered and the number of the call's
    questions, kept in the record and, for `chosen`, said by the receipt; `progress`, where the dialog was seen to
    stand, is kept in the same transaction (`formsteps.write_form`), and the item is written as `shaped` shapes
    it there, so that it never shows a step that the store does not keep. `more` is what else the outcome's
    record keeps, counts and never words: of a typed answer (C8.19), the characters typed and the Backspaces.

    Where the outcome leaves the item `open` at a review that the gateway submits by itself (`ownsubmit`; John's
    word of 2026-12-03), as the last question's `chosen` does, the item is written `sending` with the gateway's own
    answer instead, in this transaction, and that answer handed on once it is over: the review is never stored
    in its run. Not where the outcome is a refusal, an `other_step` that puts the item at the review among them:
    the answer's receipt is on the item before it is judged, and a review whose own answer came to nothing is
    left for John. And an answer of the gateway's own that was not sent is not kept for another try, which C8.21
    gives to an answer of John's: its item goes back `open` with its button, an ordinary question.

    A form answered whole (C8.30) ends here too, once: where its review was submitted and the record confirms it,
    the item is first written as `shaped` shapes it, at its review, which lists every answer, and then closed, so
    that the history shows what was answered. Its questions before that are `stepped`'s.

    And every answer that had its effect, `_ANSWERED`, whoever gave it, is told to the step that resumes a stopped goal
    after it (`goalresume.answered`; CC-247), with what its first read of the record said of the goal (`_GOAL_SEEN`),
    or `was`, of an answer that is proved late. That step's failure costs the answer nothing."""
    from agent_inbox.executors import ownsubmit  # which builds on this module
    device_id, answer_id, db = answer["device_id"], answer["answer_id"], ctx.db
    receipt = _receipt(ctx, outcome, why, now, pointer, step, done)
    own = None
    with txn(db):
        stored = get_item(db, item_id)
        if progress is not None:
            write_form(db, item_id, progress)
        if late_proof and (outcome != _ANSWERED or not stored or not stored.get("direct")
                           or stored["state"] != "uncertain" or not holds_answer(stored, device_id, answer_id)):
            raise ValueError("no matching uncertain Pi answer")
        if stored is not None and (late_proof or stored["state"] == "sending") and holds_answer(stored, device_id, answer_id):
            # Only a failed read-only remote preflight can queue a broker retry.
            # Local refusals, crash settlement and uncertain writes are final here.
            if (not broker_owned(stored) or why == "no_record") and _kept_for_another_try(outcome, why) \
                    and device_id != GATEWAY_DEVICE:
                # Nothing was entered: the answer is John's still, and is tried again (C8.21)
                receipt = redelivery.keep(ctx, stored, answer, _MISMATCH if outcome == _MISMATCH else why or "unbegun",
                                          now, n=pointer)
            else:
                from agent_inbox.engine import merge  # the engine's module, which reads this one
                reach = escapes.reach(db, ctx.catalog, stored["asker"]["session_id"])
                if shaped is not None and outcome == _ANSWERED:  # a form answered whole closes at its review
                    stored = merge(stored, shaped())
                moved = _moved(stored, outcome, answer, now, ctx.cfg.tz, reach, why)
                if shaped is not None and moved["state"] == "open":
                    moved = merge(moved, shaped())
                moved = with_receipt(moved, device_id, answer_id, receipt)
                own = ownsubmit.take(ctx, moved, now)
                stored = put_item(db, moved if own is None else own, now, ctx.tag_key)
        elif stored is not None:
            log_event("native.settled_elsewhere", target=item_id, answer=answer_id)
        record_receipt(db, device_id, answer_id, receipt, unsettled_only=not late_proof)
        if digits is not None:
            append_audit(db, audit_body(AUDIT_OP, now, device_id=device_id, answer_id=answer_id, target=item_id,
                                        status=outcome, reason=why, digits=digits, pointer=pointer,
                                        **({} if arrows is None else {"arrows": arrows}),
                                        **({} if step is None else {"step": step[0]}), **(more or {})), now)
        kept = _kept(db, device_id, answer_id)
    if own is not None:
        ownsubmit.dispatch(ctx, stored)
    was = was or (_GOAL_SEEN.get() or {}).get("was")
    if outcome == _ANSWERED and was is not None and stored is not None:
        try:
            from agent_inbox.executors import goalresume  # which builds on this module
            goalresume.answered(ctx, stored, *was, answer=answer)
        except Exception as error:
            log_event("native.resume_unkept", target=item_id, error=type(error).__name__.lower())
    ctx.bus.notify()
    return receipt if kept is None else kept


def progress(ctx: Context, item_id: str, answer: dict, code: str, **args: object) -> None:
    """Say where an answer that takes several keys is at, while it is carried: the `sending` receipt of `code`
    (C11.2), filled from `args`, on the answer's row and on the item, in one transaction, only while the item
    still holds the answer in `sending`. It moves nothing and records nothing in the audit; one that cannot be
    written is logged, and costs the answer nothing."""
    device_id, answer_id, now = answer["device_id"], answer["answer_id"], ctx.clock.now()
    receipt = line_receipt("sending", code, now, ctx.cfg.tz, **args)
    try:
        with txn(ctx.db):
            stored = get_item(ctx.db, item_id)
            if stored is None or stored["state"] != "sending" or not holds_answer(stored, device_id, answer_id):
                return
            put_item(ctx.db, with_receipt(stored, device_id, answer_id, receipt), now, ctx.tag_key)
            record_receipt(ctx.db, device_id, answer_id, receipt, unsettled_only=True)
    except Exception as error:
        log_event("native.progress_unwritten", target=item_id, error=type(error).__name__.lower())
        return
    ctx.bus.notify()


def stepped(ctx: Context, item_id: str, answer: dict, now: float, *, progress: Progress, step: tuple[int, int],
            digits: int, arrows: int | None, more: dict | None = None) -> bool:
    """One question of a form answered whole (C8.30) was entered and seen ticked, and its answer goes on to the
    question after it, or to the review. In ONE transaction: where the dialog was seen to stand (`progress`), kept
    as a step's `chosen` keeps it (`formsteps.write_form`); the outcome's record of that question, `chosen` with
    its `step` and the counts of its keys, as a step's own; and, only while the item still holds the answer in
    `sending`, the `calling` record of what the answer begins next, and on the item and the answer's row the
    receipt `sending`, `entered`, with the question entered and how many the call asks (`step`). Whether the
    item still holds the answer: where it does not, nothing more may be typed for it.

    The two records are one transaction's so that the audit never shows this answer with its last call ended
    while keys are still to come: a gateway that stops between two questions leaves a `calling` record with no
    outcome, which the settle of a cut-off answer reads as `uncertain` (`settle_cut_off`). An answer left
    `sending` with its last call's outcome written would be settled by no one. And the answer is this
    process's from now for another SENDING_BOUND_S (`_SENDING`): each question has that long, and the form no
    sum of them."""
    device_id, answer_id, db = answer["device_id"], answer["answer_id"], ctx.db
    receipt = line_receipt("sending", "entered", now, ctx.cfg.tz, n=step[0], m=step[1])
    with txn(db):
        write_form(db, item_id, progress)
        append_audit(db, audit_body(AUDIT_OP, now, device_id=device_id, answer_id=answer_id, target=item_id,
                                    status=_CHOSEN, reason=None, digits=digits, pointer=None,
                                    **({} if arrows is None else {"arrows": arrows}), step=step[0],
                                    **(more or {})), now)
        stored = get_item(db, item_id)
        going = stored is not None and stored["state"] == "sending" and holds_answer(stored, device_id, answer_id)
        if going:
            put_item(db, with_receipt(stored, device_id, answer_id, receipt), now, ctx.tag_key)
            record_receipt(db, device_id, answer_id, receipt, unsettled_only=True)
            append_audit(db, audit_body(AUDIT_OP, now, device_id=device_id, answer_id=answer_id, target=item_id,
                                        status=CALLING, reason=None), now)
    if going:
        _SENDING[(device_id, answer_id)] = ctx.clock.monotonic()
    else:
        log_event("native.settled_elsewhere", target=item_id, answer=answer_id)
    ctx.bus.notify()
    return going


def _kept_for_another_try(outcome: str, why: str | None) -> bool:
    """Whether an answer that ended `outcome`, for `why`, is kept and tried again (C8.21; `redelivery.keep`):
    nothing was entered, and the question is the one that was answered. Not a step of a call of several whose
    dialog stands at another question (`other_step`): the item is put there, and that is another question."""
    return outcome == _MISMATCH or (outcome == _NOT_SENT and why != "other_step")


def _moved(item: dict, outcome: str, answer: dict, now: float, tz: str, reach: dict, why: str | None = None) -> dict:
    """`item`, `sending`, as `outcome` leaves it, as a copy (the module's table); `why` is the class of a goal
    draft's Confirm that was refused (C8.23), whose item leaves with that class's line, or `moved_on`."""
    if outcome == _NOT_DONE:  # its call has its result: no dialog is left for the item to be answered in
        return close(item, "resolved_elsewhere", "not_done", now, tz, reach=reach,
                     reason=GOAL_NOT_DONE[why].removeprefix("Not done: "))
    if outcome == _ANSWERED and answer.get("text") is not None:  # John's own words (C8.19): C1.5's `Answered (text)`
        return close(item, "answered", "answered_text", now, tz, reach=reach)
    if outcome == _ANSWERED and answer["device_id"] == GATEWAY_DEVICE and item["form"] is None:
        # Auto-approve's answer (C8.22): the gateway's own to an item that is no form, where its submit of a
        # review is one. Its line says so, with its time, since the History is where John sees what went through.
        return close(item, "answered", "answered", now, tz, variant=2, key=answer_key(answer), reach=reach)
    if outcome == _ANSWERED:
        given = answer.get("given_at")
        secs = 0 if given is None else max(0, round(now - parse_ts(given)))
        if answers_whole(item):  # a form answered whole names no key (C8.30): its line says so in words
            return close(item, "answered", "answered", now, tz, variant=3, secs=secs, reach=reach)
        return close(item, "answered", "answered", now, tz, key=answer_key(answer), secs=secs, reach=reach)
    if outcome == _GONE and why == "moved_on":  # the session went on by itself, and nobody answered (CC-256)
        return close(item, "resolved_elsewhere", "moved_on", now, tz, reach=reach)
    if outcome in (_GONE, _FINISHED):
        return close(item, "resolved_elsewhere", "answered_in_pane", now, tz, reach=reach)
    if outcome == _STOPPED:
        # The whole review's item is the first page's alone (`readers.goaldialogs`): the page that the walk
        # stopped at is a question of its own, whose item the reader's next word makes. One row leaves, in this
        # one step, and one comes; and it comes back only with the first page (`piasks._BACK_FROM`).
        return close(item, "resolved_elsewhere", "superseded", now, tz, reach=reach)
    # Back in its run: to be answered again, or at its next step
    if outcome in (_NOT_SENT, _CHOSEN, _MISMATCH):
        return reopen(item, returned=item["marks"]["returned"])
    return close(item, "uncertain", "uncertain", now, tz, reach=reach)


def at_work(ctx: Context, answer: dict) -> bool:
    """Whether an executor of this process still sends `answer`, begun no more than SENDING_BOUND_S ago."""
    begun = _SENDING.get((answer["device_id"], answer["answer_id"]))
    return begun is not None and ctx.clock.monotonic() - begun <= SENDING_BOUND_S


def settle_cut_off(ctx: Context, item: dict, now: float) -> str | None:
    """Settle at `now` the answer that the Pi call's item `item` holds, `sending`, when no executor of this
    process holds it, its executor cut off; and return the state of the receipt that the answer then has, None
    where nothing was settled. By the audit alone (the module's docstring): no `calling` record of the answer,
    `Not sent`, nothing having been typed, the item back `open` in its run; a `calling` record with no outcome
    after it, `Uncertain: check the session`. Nothing is sent.

    A try that follows a kept answer's stop (C8.21) may be cut off before its own first key, and so before its
    own `calling` record, while the audit's newest call of the answer is an earlier try's, ended: a step that
    stopped after a key, and every stop of a form answered whole at a later question or at its review, whose
    `calling` record was written with the outcome of the question before it (`stepped`). Such an answer is one
    that this try typed nothing for: where the newest call's outcome is one that kept the answer, `not_sent` or
    `draft_mismatch`, and the answer is kept still (`redelivery.read_waits` names it for this item), it is
    settled as `Not sent`, which keeps it for another try. Without that it would stay `sending` for good, in no
    row, since the tries pass over an item that is being sent. Any other outcome under a `sending` item is
    another's write to make, and nothing is settled."""
    own = item["answer"]
    answer = None if own is None else as_write(own)
    if answer is None or item["state"] != "sending" or at_work(ctx, answer):
        return None
    call = last_call(ctx.db, AUDIT_OP, answer["device_id"], answer_id=answer["answer_id"])
    if call is not None and call.outcome is not None:
        wait = redelivery.read_waits(ctx.db).get(item["id"]) or {}
        kept = (wait.get("device_id"), wait.get("answer_id")) == (answer["device_id"], answer["answer_id"])
        if not kept or call.outcome.get("status") not in (_NOT_SENT, _MISMATCH):
            return None  # its outcome is written: the item's own write is another's to make
        call = None  # an earlier try's call, ended with nothing entered: this try sent no key
    outcome = _NOT_SENT if call is None else _UNCERTAIN
    log_event("native.cut_off", target=item["id"], answer=answer["answer_id"], outcome=outcome)
    return _write(ctx, item["id"], answer, outcome, now, why="unbegun", digits=None if call is None else -1)["state"]
