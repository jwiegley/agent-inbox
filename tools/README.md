# tools: inbox-declare

| File | What it is |
|---|---|
| `inbox-declare` | the command a session runs to declare a question's shape: Python standard library only, and nothing runs on load |
| `tests/` | the unit tests: `inbox-declare`'s record, spool and descent, and its runs against fake `tmux` and `ps`; and the fleet's question instructions, held to the contracts' text |

## inbox-declare: declaring a question

A session that is about to ask John something runs `inbox-declare` just before it asks, to declare the question's shape: the ask, its options with the one it recommends, whether other work waits, a deadline with the option it then takes, and what the answer authorizes (design §4.4; contracts C8.12). The tool writes one record of them into a spool on the host it runs on, for the gateway to read, and prints the record's id.

```sh
inbox-declare --ask "Push the ingest fix to origin/main now?" --option "A|Push now|CI starts" --option "B|Hold|nothing changes" --recommended A --blocking --deadline 2h --default B --protected
```

That run prints the id of the record it wrote, a new one each time:

```
3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a14
```

It runs from the checkout, `/Users/johnw/src/sys/agent-inbox/tools/inbox-declare`, under the `python3` of the host's `PATH`, Python 3.9 or later, until nix-config packages it onto the hosts, which is John's word. It reaches no network and no gateway.

| Flag | Meaning | In the record |
|---|---|---|
| `--ask TEXT` | required: the question, word for word as the session is about to write it | `ask` |
| `--option 'LETTER\|LABEL[\|CONSEQUENCE]'` | an option: given not at all, or 2 to 4 times with the letters from `A` in order. It is split at its first two bars: the label John sees, and what choosing it brings about | `options` |
| `--recommended LETTER` | the option the asker recommends | `recommended` |
| `--blocking` | other work waits on the answer | `blocking` |
| `--deadline N(m\|h)` | when the asker acts alone, from now: `N` minutes or hours, from 1 minute to 7 days | `deadline`, as the time it names |
| `--default LETTER` | the option it then takes; given only with `--deadline` | `default` |
| `--protected`, `--risky` | the answer authorizes a protected action, or a risky one. They can raise the item's risk and never lower it | `protected`, `risky` |
| `--time-sensitive` | the asker states that the question is time-sensitive (§4.5) | `time_sensitive` |

It checks its arguments by the record's own bounds before it writes anything. `--help` prints the flags and exits 0: it asks tmux nothing and writes nothing.

| Exit | When | What it prints |
|---|---|---|
| 0 | the record is written | on stdout, one line: the record's id |
| 2 | an argument is missing, repeated where it may not be, or out of its bounds | on stderr, one line that names the flag, and never the text it was given |
| 3 | the caller descends from no tmux pane, or tmux could not be asked | on stderr, `inbox-declare: not in a tmux pane; nothing declared` |
| 4 | the spool could not be written | on stderr, `inbox-declare: cannot write the spool; nothing declared` |
| 1 | a failure the tool did not foresee | on stderr, `inbox-declare: failed unexpectedly` |

On exits 2, 3 and 4 nothing is written, and the session asks its question all the same. The tool prints the ask nowhere, and writes nothing but its record. Exit 1 is the tool's own choice, in place of a traceback that could carry an argument's text: it is not in the contracts, and is John's to confirm. A record may stand after exit 1: when stdout cannot take the id, as a pipe that nobody reads cannot, the record is already written, and the session, which has no id, asks its question all the same.

**Whose declaration it is** (SEC-4). The identity is the caller's descent from a tmux pane's process: the tool asks tmux for every pane's process, walks its own ancestry from its parent upward, and takes the first ancestor that is a pane's process; that pane's session name is the record's `tmux_session`. No flag and no variable names a session. Three things here are the tool's own choices, where the contracts leave the choice open:

- It asks `tmux list-panes -a` and then `ps -A` (in full, `tmux list-panes -a -F '#{pane_pid} #{session_name}'` and `ps -A -o pid= -o ppid=`), each found on `PATH` and given 10 s. Outside a pane it exits 3, and so it does when either could not be asked: a tmux that could not be asked ends it before `ps` runs, and a `ps` that could not be asked is not read as an empty table.
- In a pane that two sessions share, which is a pane's process that tmux lists under two session names, as a grouped session makes it, it exits 3: the process is nobody's, and the tool reads no name to choose by.
- Under a session name out of the record's bounds, over 128 characters or with a control character in it, it exits 3.

**The spool** is `~/.local/state/agent-inbox/declarations/` in the caller's home, made with mode 0700 when it is missing. A record is the file `<id>.json`, mode 0600, written whole under the temporary name `.<id>.json.tmp` in the spool and renamed into place. `AGENT_INBOX_DECLARE_DIR`, set to an absolute directory, is then the spool; it is the development fleet's and the tests' alone, and it moves the file and names no one.

The home must be an absolute path. An account with no home to be found, or with a `HOME` that is relative, gets exit 4, with the variable set or without it: under such a home the spool would lie in the caller's working directory. An empty `HOME` is the working directory to Python 3.9, which is exit 4 as well, and `/` to later versions.

The gateway reads hera's spool only. A remote host's is read by nobody yet, so a remote session's record waits unread and changes nothing (design §16.6).

The tool checks the record's bounds and not the gateway's sanitizer (C0.4), so a declaration that it takes, with exit 0, may still be dropped there as malformed, and the session is not told.

**For the gateway's `dev-fleet declare`** (C4.6). The tool keeps its work in two functions, `build_record(argv, tmux_session, now)`, which returns the record or raises for what exit 2 reports, and `write_record(record, spool)`, and runs them only as a program. The file's name has a hyphen and no `.py`, so it is loaded with a named loader, and loading it runs nothing and asks nothing:

```python
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader

loader = SourceFileLoader("inbox_declare", str(path))   # path: <checkout>/tools/inbox-declare
module = module_from_spec(spec_from_loader("inbox_declare", loader))
loader.exec_module(module)
```

`docs/fleet-question-instructions.md` holds the text that tells the fleet to run it (F1a and F1b).

## Tests

```sh
cd /Users/johnw/src/sys/agent-inbox && /etc/profiles/per-user/johnw/bin/python3 -I -m unittest discover -s tools/tests -v
```

The declare tool's tests put fake tmux and ps on a PATH of their own, with no real tool beside them (one test adds a link to the interpreter, for the tool's first line), give every run a HOME and a spool under a temporary directory, and start no tmux server. Each test of the program and of `main` has a temporary directory as its working directory, so that none can write into the checkout.
