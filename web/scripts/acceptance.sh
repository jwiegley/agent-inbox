#!/bin/sh
# The acceptance run (W7, Task 44; the plan's decision 15): every suite the
# switch-over rests on, one after another, on this machine's loopback alone,
# and one summary that is green only where each ran whole.
#
#   cd web && AGENT_INBOX_DIALOG_COMMIT=<the router copy's commit> sh scripts/acceptance.sh
#
# It is run on a clean tree and a quiet machine, with no other end-to-end run
# and no build beside it, and takes more than an hour.
#
# Everything a run leaves is in web/acceptance-out, which git ignores and
# which is removed and made anew here. It is no folder of web/test-results:
# Playwright empties that directory as each of its runs begins.
#
#   commit        the worktree's HEAD as the run began
#   dirty         `git status --short` as the run began; empty for a clean tree
#   dialog-commit the router copy's commit that the run was given
#                 (AGENT_INBOX_DIALOG_COMMIT): it decides which tests marked
#                 hera skip, and which branch a case of No, then chat takes
#   commit-after  the worktree's HEAD, and
#   dirty-after   `git status --short`, read again once every step was
#                 through: the end-to-end step builds its own bundle long
#                 after the run began, and a commit or an edit made under the
#                 run makes it a run of another tree
#   load          `uptime` before the steps and after them
#   steps         a line for each step as it ended, `<name> <status>`
#   <name>.log    what the step printed
#   report.json   Playwright's JSON report of the end-to-end step
#   run.json      a copy of the run's file, and
#   loop          `alive <pid>` or `gone <pid>`: the two files the run's
#                 teardown writes before it stops anything, where
#                 INBOX_ACCEPTANCE_OUT names a directory
#   left          a line for each process that run.json names and that is
#                 still there, and for each /tmp/aiw-* directory
#   summary.json  what scripts/acceptance-summary.mjs made of them
#
# The six steps: `vitest` (npm test), `build` (npm run build), `pytest` (the
# gateway's suite without the tests marked hera), `pytest-hera` (those tests,
# with no TMUX), `ha` (the Home Assistant package's tests) and `e2e` (the
# whole end-to-end run, four projects). Each is run whatever became of the
# one before it, so that a run that is not green says everything that was
# wrong with it. The two pytest steps are run with `-rs`: pytest exits 0
# however many of its tests skipped themselves, so each log names every test
# that skipped, with its reason, above the count that the summary reads.
#
# Where the teardown left no run.json or no loop, nothing is written in its
# place: the summary reads a file that is not there as not green. Nothing is
# asked of the gateway after the run, no process is looked for by a name or a
# pattern, and none is ended: a process is looked for by the process id that
# run.json names.
#
# The exit status is the summary's: 0 for a green run, 1 for one that is not;
# and 2 where nothing was run.
set -u

if [ -z "${AGENT_INBOX_DIALOG_COMMIT:-}" ]; then
  echo "acceptance: AGENT_INBOX_DIALOG_COMMIT names no commit of the router copy: nothing was run" >&2
  exit 2
fi
if [ -n "${INBOX_E2E_NO_WEBKIT+set}" ]; then
  echo "acceptance: INBOX_E2E_NO_WEBKIT is set, and an acceptance run has WebKit in it: nothing was run" >&2
  exit 2
fi

cd "$(dirname "$0")/.." || exit 2
web=$(pwd)
root=$(dirname "$web")
out=$web/acceptance-out

rm -rf "$out"
mkdir "$out" || exit 2

git rev-parse HEAD > "$out/commit"
git status --short > "$out/dirty"
printf '%s\n' "$AGENT_INBOX_DIALOG_COMMIT" > "$out/dialog-commit"
uptime > "$out/load"

# A step: its name, then its command. What it prints goes to its log, and its
# exit status to `steps`. It runs in a shell of its own, so that a change of
# directory is the step's alone.
step() {
  name=$1
  shift
  echo "acceptance: $name: started at $(date '+%H:%M:%S')"
  ( "$@" ) > "$out/$name.log" 2>&1 < /dev/null
  status=$?
  echo "$name $status" >> "$out/steps"
  echo "acceptance: $name: ended at $(date '+%H:%M:%S') with status $status"
}

# A command run from another directory than web/.
from() {
  cd "$1" || return 2
  shift
  "$@"
}

step vitest npm test
step build npm run build
step pytest from "$root/gateway" .venv/bin/python -m pytest -W error -q -rs -m 'not hera'
step pytest-hera from "$root/gateway" env -u TMUX .venv/bin/python -m pytest -W error -q -rs -m hera
step ha from "$root" gateway/.venv/bin/python -I -m unittest discover -s homeassistant/tests -q
step e2e env INBOX_ACCEPTANCE_OUT="$out" PLAYWRIGHT_JSON_OUTPUT_NAME="$out/report.json" npm run e2e -- --reporter=list,json

# What the run left behind. The process ids are the ones its teardown was
# about to stop; a member that is null names no process, and neither does 0,
# which is asked of nothing: signal 0 to process 0 would be sent to this
# script's own group, and say that it is there. A process is there where the
# shell can send it signal 0, which sends nothing and ends nothing, or else
# where `ps` shows it: the shell is asked first, since inside a Nix build
# /bin/ps cannot be run at all (`Operation not permitted`, status 126), and
# `ps` second, for a process of another user, which the shell may not signal.
: > "$out/left"
if [ -f "$out/run.json" ]; then
  for name in servePid loopPid pushPid haPid; do
    pid=$(sed -n 's/.*"'"$name"'": *\([0-9][0-9]*\).*/\1/p' "$out/run.json" | head -n 1)
    if [ -n "$pid" ] && [ "$pid" -gt 0 ] && { kill -0 "$pid" 2>/dev/null || /bin/ps -p "$pid" > /dev/null 2>&1; }; then echo "$name $pid" >> "$out/left"; fi
  done
fi
for directory in /tmp/aiw-*; do
  if [ -e "$directory" ]; then echo "$directory" >> "$out/left"; fi
done

# The tree again, now that every step is through.
git rev-parse HEAD > "$out/commit-after"
git status --short > "$out/dirty-after"
uptime >> "$out/load"

node scripts/acceptance-summary.mjs "$out"
