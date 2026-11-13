# tools: the refresh script, its LaunchAgent, and inbox-declare

The script builds the commit John approved, with the pinned Xcode, and installs it on his paired iPhone and iPad from hera. It does so again before each build's seven-day profile lapses (design §14.3; contracts C9). It runs on hera, as John, in his graphical login session.

| File | What it is |
|---|---|
| `agent_inbox_refresh.py` | the script: Python standard library only, and nothing runs on import |
| `com.newartisans.agent-inbox.refresh.plist` | the LaunchAgent: runs the script nightly at 03:30 local time, and whenever `refresh/request.json` changes |
| `inbox-declare` | the command a session runs to declare a question's shape: Python standard library only, and nothing runs on load |
| `tests/` | the unit tests: the script's rules, its runs against fake `xcodebuild`, `xcrun` and `security`, and the plist; `inbox-declare`'s record, spool and descent, and its runs against fake `tmux` and `ps`; and the fleet's question instructions, held to the contracts' text |

The script and the gateway talk through files under `~/.local/share/agent-inbox/` (mode 0700). Each result and `installs.json` are mode 0600, written to a temporary name and renamed into place. The lock, `refresh/run.lock`, is mode 0600 and opened in place. `refresh/work/` is scratch space: each pass extracts the approved commit's tree there and builds in it, and removes it when the pass ends.

| Path | Written by | What it holds |
|---|---|---|
| `builds/approved.json` | the gateway | the approved commit (C9.1) |
| `refresh/devices.json` | John, by hand | his devices, and the team id (C9.2) |
| `refresh/request.json` | the gateway | a request to refresh (C9.2); launchd watches it |
| `refresh/installs.json` | the script | what it installed on each device, and the last request it took |
| `refresh/results/<run_id>.json` | the script | one result for each pass (C9.3); the gateway moves it to `refresh/results/done/` |
| `refresh/run.lock`, `refresh/work/` | the script | the lock, and each pass's scratch directory |
| `refresh/launchd.log` | launchd | the script's own lines, and nothing else |

## John's one-time setup, at home

Do these in order, on hera, at its screen. Both devices should already be paired with hera's Xcode and with the gateway, and have had their first install from Xcode (design §14.3, steps 3 and 4; §16.0).

### 1. Make the directory (0700)

launchd opens the job's log in `refresh/` whenever it starts the job, so the directory must exist first.

```sh
mkdir -p ~/.local/share/agent-inbox/refresh
chmod 700 ~/.local/share/agent-inbox ~/.local/share/agent-inbox/refresh
```

### 2. Write `refresh/devices.json`

```sh
cat > ~/.local/share/agent-inbox/refresh/devices.json <<'EOF'
{
  "v": 1,
  "team_id": "TEAM-ID",
  "devices": [
    {"device_id": "DEVICE-ID", "name": "iPhone", "udid": "UDID"},
    {"device_id": "DEVICE-ID", "name": "iPad", "udid": "UDID"}
  ]
}
EOF
```

Replace every placeholder:

- `team_id` is the Personal Team's id: ten capital letters and digits, as Xcode > Settings > Apple Accounts shows it for that team. If that pane does not show it, read it from a terminal. The profile of the app that Xcode installed at setup names it: `security cms -D -i ~/Library/Developer/Xcode/DerivedData/AgentInbox-*/Build/Products/Debug-iphoneos/AgentInbox.app/embedded.mobileprovision | plutil -extract TeamIdentifier.0 raw -o - -` prints it. It is also the `OU` of the `Apple Development` certificate in the login keychain (`security find-certificate -c 'Apple Development' -p | openssl x509 -noout -subject`), not the id in parentheses in its common name. The script passes it to the build as `DEVELOPMENT_TEAM`, because the project commits no team.
- `device_id` is the id the gateway gave the device when it was paired: twelve lowercase hexadecimal digits (C0.5). `sqlite3 -readonly ~/.local/share/agent-inbox/inbox.sqlite3 'select device_id, name, state from devices'` lists them. A request from the app names its device by this id: with a wrong one the request finds no device, and only the nightly run refreshes it.
- `name` is the device's name as the gateway lists it. It appears in the script's lines and in notices.
- `udid` is the device's UDID, from Device Hub or from `xcrun devicectl list devices`: hexadecimal digits in dash-separated runs, such as `00008150-000A1B2C3D4E5F60`. Take the UDID itself, not the CoreDevice identifier, a UUID in five runs (8, 4, 4, 4 and 12 digits) that `devicectl` can show in its place: that one passes the script's check of the file and fails later, at the build's `-destination`.

The script refuses a file that still holds a placeholder, or any value of the wrong shape: it prints `agent_inbox_refresh: refused: <path> is not a readable devices file` on stderr and ends with status 2.

### 3. Install the job

```sh
mkdir -p ~/Library/LaunchAgents
cp /Users/johnw/src/sys/agent-inbox/tools/com.newartisans.agent-inbox.refresh.plist ~/Library/LaunchAgents/
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.newartisans.agent-inbox.refresh.plist
```

Loading the job does not run it (`RunAtLoad` is false). It starts at 03:30, and when `refresh/request.json` changes.

### 4. Run it once

```sh
launchctl kickstart gui/$(id -u)/com.newartisans.agent-inbox.refresh
tail -n 3 ~/.local/share/agent-inbox/refresh/launchd.log
```

Run it in a Terminal window at hera's screen, so that a keychain prompt can be answered. The job takes a few seconds, so repeat the `tail` if the log has nothing new.

No commit is approved yet, so this run stops at the commit check, before anything is signed. It ends with `iPhone failed other` and `iPad failed other`, and the path of a result file whose `detail` says `builds/approved.json names no approved commit`. No keychain prompt comes yet: it comes in step 5, with the first build. The run still shows that the job starts, that `devices.json` reads and that the pinned Xcode answers (a problem with the pin would read `xcode_mismatch` instead). If the gateway is already running, this run's failure raises a `refresh-failed` notice (C9.3).

If a commit is already approved, this run builds, and the prompt for the signing key comes now: answer "Always Allow".

### 5. Approve the first commit

```sh
/Users/johnw/src/sys/agent-inbox/gateway/bin/agent-inbox approve-build COMMIT
```

The wrapper is called by its full path: it is on no `PATH`, and a link to it would look for the venv beside the link. `COMMIT` is any name that git resolves to a commit of this repository, `HEAD` or an abbreviated id among them; `approve-build` shows the commit in full, with its committer time and subject, before John answers. The gateway writes `builds/approved.json`, and then `refresh/request.json` with the trigger `approval`. launchd watches that file, so the job starts by itself and builds the commit for every device. This is the first time anything is signed, so the keychain prompt comes now, on hera's screen: answer "Always Allow". Stay at the screen until `launchd.log` shows `installed` for each device. A prompt left unanswered holds the build until its 3,600-second limit.

Until this step's build is installed, each device runs the build Xcode installed at setup, whose commit is `dev`, so its first sync with the gateway raises the notice "Installed build matches no approved commit", naming the device and that build (`iPhone reports build dev`). It is expected; once the approved commit is installed, the device reports it and raises no other.

From here the job runs by itself: nightly, and on each request.

## What the script does

One run, in this order:

1. **Refuses** to run as root or over SSH (below), before it makes anything.
2. **Makes** `refresh/`, `refresh/results/` and `refresh/work/` (0700) when they are missing, and takes the lock `refresh/run.lock`. If another run holds it, the script prints `another refresh is running` on stderr and ends with status 0. The state directory itself must exist (step 1).
3. **Reads** `refresh/devices.json`. If it is unreadable, not JSON, or without a valid `team_id`, the script ends with status 2. Otherwise it removes whatever is left in `refresh/work/`, which only a run killed during a pass leaves there.
4. **Makes a pass.** A run makes one pass, and up to two more, each only for a request that arrived while the pass before it ran. A pass does the following:
   1. It reads `builds/approved.json` and `refresh/request.json`. A request is pending when it is valid and is not the last one the script took, which `installs.json` records. Each request is taken once.
   2. It puts devices in scope: the request's device (every device when the request names none), and every device that is *due*. A device is due when the script has installed nothing on it yet, when the commit it holds is not the approved one, or when four days or less remain on its profile. The other devices are `skipped`, with the detail `not due`.
   3. With devices in scope, it checks the pin: the Developer directory exists, and `xcodebuild -version` prints the pinned version and build. Otherwise every device in scope fails `xcode_mismatch`.
   4. It checks that the approved commit is in the repository's objects, and extracts its tree with `git archive` into `refresh/work/<run_id>/src`. Otherwise every device in scope fails `other`.
   5. For each device in scope, in the order of `devices.json`, it does the following:
      - It asks `devicectl` for the device's details. A device that does not answer, or not in time, is `not_on_wifi`. A device whose answer says that it must be paired again, or that its tunnel failed, fails `device_unpaired` or `tunnel_failed`, even when it was only due, since only John can act on it.
      - It builds once, for that device, with automatic provisioning and device registration allowed and automatic package resolution off, so that the build takes its packages at the versions the commit's `Package.resolved` names.
      - It checks that the build made exactly one app, and that the app carries the approved commit.
      - It reads the app's profile with `security cms -D -i` and refuses a build whose profile has under six days left (`profile_too_short`).
      - It installs the app with `devicectl`, and confirms with `devicectl` that the device lists the new build. The device is then `installed`, with the new profile's expiry.
   6. Every tool has a time limit: `devicectl` its own `--timeout` (30 s for the details, 600 s for the install, 120 s for the confirmation) and 60 s more; `xcodebuild -version`, `git` and `security` 120 s; the build 3,600 s. Each tool starts in a process group of its own, and one that runs past its limit is killed with every process it started, so that a hung call cannot hold the lock, and so every later run. A timed-out install or confirmation is `install_failed`, with the detail `timed out after <n> s`.
   7. It writes the result, then `refresh/installs.json`. It prints one line for each device, `<name> <status> <cause or ->`, and the result's path, and nothing a tool printed, so `launchd.log` holds only these lines. The pass's work directory is removed when the pass ends.

The exit status is 0 after a run, whatever its devices' outcomes; 1 after an unexpected error in a pass, once a result that names it is written; and 2 when the script refuses to run. An unexpected error outside a pass, before the first or while a result is written, ends the script with status 1, Python's traceback in `launchd.log`, and no result.

A run with nothing in scope, which is to say no pending request and no device due, makes every device `skipped` and does not consult Xcode.

## The result file

`refresh/results/<run_id>.json` has the shape of C9.3, and is written for every pass, even one in which nothing was due:

- `v`, `run_id`, `request_id` (`null` for a nightly run), `trigger` (`nightly`, or the request's own: `device`, `approval` or `manual`), `started_at`, `finished_at`, `commit` and `xcode` (`developer_dir`, `version` and `build` as found).
- `status`: `ok` when no device failed, `partial` when a device failed and another was installed, and `failed` when a device failed and none was installed.
- `devices`: one entry for each device in `devices.json`, with `device_id`, `name`, `udid`, `status` (`installed`, `skipped` or `failed`), `expires_at`, `cause` and `detail`. `expires_at` is the new profile's expiry when the device is `installed`; otherwise it is the expiry that `installs.json` holds for the device, or `null`. `detail` is the failing step's last lines (at most 40 lines and 2,000 characters), with secrets masked.

A failed device carries one of these causes:

| `cause` | When | What John does |
|---|---|---|
| `session_expired` | Xcode's Apple ID session on hera has ended (`Your session has expired. Please log in.`), or `team_id` names a team that no signed-in account has | sign in again under Xcode > Settings > Apple Accounts, with two-factor authentication; check `team_id` |
| `device_unpaired` | the device must be paired again, as after an OS update | pair it again in Device Hub |
| `tunnel_failed` | `The tunnel connection failed` | pair it again, or restart its networking from its Developer settings |
| `keychain_locked` | signing could not use the login keychain (`errSecInternalComponent`) | log in at hera's screen, which fixes it; if the prompt never came, run step 4 again and answer it |
| `build_failed` | the build failed or ran out of time, made other than one app, built another commit than the approved one, or left a profile without a readable expiry | read `detail`; the build session fixes the code and John approves the fix |
| `ppq_unavailable` | Apple's PPQ service is down | nothing on hera helps; the next night tries again |
| `profile_too_short` | the new profile has under six days left, so the build was not installed | the next night tries again, and the old build stays |
| `not_on_wifi` | the device did not answer on the home Wi-Fi, or not within 90 s; `failed` when a request named it, `skipped` when it was only due | bring it home; the next night tries again |
| `xcode_mismatch` | the Developer directory is missing, or the Xcode in it is not the pinned version and build | take the Xcode update (below), or correct the plist |
| `install_failed` | `devicectl` could not install the app, or ran past its time (`timed out after <n> s`), or the device does not list the new build | read `detail` |
| `other` | none of the above: no approved commit, a commit that cannot be read from the repository, or an unexpected error in the script | read `detail` |

`device_unpaired`, `tunnel_failed` and `ppq_unavailable` are read from `devicectl`'s output only, when it is asked for the device's details or installs the app. A build's log names the app's own `Pairing` sources, so a failed build is `session_expired`, `keychain_locked` or `build_failed`.

A failed device keeps its old build until the profile lapses, and a failure retries the next night (design §14.3).

## Never as root, never over SSH

Over SSH the login keychain is locked and signing fails, and signing as root is to be avoided (design §14.3). When the script runs as root, or when `SSH_CONNECTION`, `SSH_CLIENT` or `SSH_TTY` is set and not empty, it writes one line on stderr, `agent_inbox_refresh: refused (<reason>): run it from John's GUI login session, never as root or over SSH`, where the reason is `root` or `ssh`. It makes and writes nothing, and ends with status 2.

The plist agrees with that. It loads only in John's graphical login session (`LimitLoadToSessionType` is `Aqua`), never in an SSH one, so with nobody logged in at hera's screen the job does not run. It has no `UserName`, `GroupName`, `RootDirectory` or `KeepAlive` key. Its only environment variable is `PATH=/usr/bin:/bin:/usr/sbin:/sbin`, where `xcodebuild`, `xcrun`, `security` and `git` are. Run the job by hand with `launchctl kickstart` (step 4). The script started directly works only in a Terminal window at hera's screen.

## Only the approved commit, from git objects

The script builds the commit in `builds/approved.json` and no other. It checks that the commit is in the repository's objects, extracts that commit's tree with `git archive`, and builds from the extract, never from a working tree, staged files or edits that are not committed. `--repo` says only where the objects are read. The build embeds the commit in the app as `AIBuildCommit`, and the script refuses to install an app whose `AIBuildCommit` is another.

John approves each commit before it is installed, from his unlocked phone or with `/Users/johnw/src/sys/agent-inbox/gateway/bin/agent-inbox approve-build` at a terminal. The script itself is not part of the commit: launchd runs the copy in the checkout's working tree.

## Taking an Xcode update

The plist pins the Xcode that the script uses (`--developer-dir`, `--xcode-version` and `--xcode-build`), and the script refuses any other. Until the pin is moved, every device in scope fails `xcode_mismatch`.

An update from the App Store replaces `/Applications/Xcode.app` in place, under the pin, and every due device then fails `xcode_mismatch` each night until the pin is moved. So turn off the App Store's automatic updates on hera, or keep the pinned Xcode at a path that names its version, such as `/Applications/Xcode-27.2.app` (C9.3's example), and give that path's `Contents/Developer` to `--developer-dir`.

An update is taken on John's word, in this order:

1. Update Xcode, and open it once so that it accepts its license and installs its components.
2. Read the new pin: `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcodebuild -version` prints `Xcode <version>` and `Build version <build>`. If Xcode now lives elsewhere, `--developer-dir` changes as well.
3. Put the two values after `--xcode-version` and `--xcode-build` in `com.newartisans.agent-inbox.refresh.plist`, and the new Developer directory after `--developer-dir` if it moved. Put the same values in `tests/test_launch_agent.py`, which pins all three: each version value appears twice, and the Developer directory once. Run the tests, and commit.
4. Install the new plist, and load the job again:

   ```sh
   cp /Users/johnw/src/sys/agent-inbox/tools/com.newartisans.agent-inbox.refresh.plist ~/Library/LaunchAgents/
   launchctl bootout gui/$(id -u)/com.newartisans.agent-inbox.refresh
   launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.newartisans.agent-inbox.refresh.plist
   ```

5. Run it once, as in step 4 of the setup, and read the log. That run consults Xcode only if a device is due, so test the pin itself with step 2's command, given the Developer directory that the plist names: it must print the two values in the plist. Moving `refresh/installs.json` aside would make the run consult Xcode too, but at a cost: every device becomes due, so the run builds and installs on both devices, and the script forgets the last request it took.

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

The tests put fake `xcodebuild`, `xcrun` and `security` first on `PATH`. None of them touches Xcode, a device or the keychain. The declare tool's tests put fake tmux and ps on a PATH of their own, with no real tool beside them (one test adds a link to the interpreter, for the tool's first line), give every run a HOME and a spool under a temporary directory, and start no tmux server. Each test of the program and of `main` has a temporary directory as its working directory, so that none can write into the checkout.
