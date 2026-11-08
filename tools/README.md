# tools: the refresh script and its LaunchAgent

The script builds the commit John approved, with the pinned Xcode, and installs it on his paired iPhone and iPad from hera. It does so again before each build's seven-day profile lapses (design §14.3; contracts C9). It runs on hera, as John, in his graphical login session.

| File | What it is |
|---|---|
| `agent_inbox_refresh.py` | the script: Python standard library only, and nothing runs on import |
| `com.newartisans.agent-inbox.refresh.plist` | the LaunchAgent: runs the script nightly at 03:30 local time, and whenever `refresh/request.json` changes |
| `tests/` | the unit tests: the script's rules, its runs against fake `xcodebuild`, `xcrun` and `security`, and the plist |

The script and the gateway talk through files under `~/.local/share/agent-inbox/` (mode 0700). Every file the script writes is mode 0600, written to a temporary name and renamed into place.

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

- `team_id` is the Personal Team's id: ten capital letters and digits, as Xcode > Settings > Apple Accounts shows it for that team. The script passes it to the build as `DEVELOPMENT_TEAM`, because the project commits no team.
- `device_id` is the id the gateway gave the device when it was paired: twelve lowercase hexadecimal digits (C6.5). `sqlite3 -readonly ~/.local/share/agent-inbox/inbox.sqlite3 'select device_id, name, state from devices'` lists them. A request from the app names its device by this id: with a wrong one the request finds no device, and only the nightly run refreshes it.
- `name` is the device's name as the gateway lists it. It appears in the script's lines and in notices.
- `udid` is the device's UDID, from Xcode's Devices window or from `xcrun devicectl list devices`: hexadecimal digits in dash-separated runs, such as `00008150-000A1B2C3D4E5F60`.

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
agent-inbox approve-build COMMIT
```

`COMMIT` is a commit of this repository, in forty hexadecimal digits. The gateway writes `builds/approved.json`, and then `refresh/request.json` with the trigger `approval`. launchd watches that file, so the job starts by itself and builds the commit for every device. This is the first time anything is signed, so the keychain prompt comes now, on hera's screen: answer "Always Allow". Stay at the screen until `launchd.log` shows `installed` for each device. A prompt left unanswered holds the build until its 3,600-second limit.

From here the job runs by itself: nightly, and on each request.

## What the script does

One run, in this order:

1. **Refuses** to run as root or over SSH (below), before it makes anything.
2. **Makes** `refresh/`, `refresh/results/` and `refresh/work/` (0700) when they are missing, and takes the lock `refresh/run.lock`. If another run holds it, the script prints `another refresh is running` on stderr and ends with status 0. The state directory itself must exist (step 1).
3. **Reads** `refresh/devices.json`. If it is unreadable, not JSON, or without a valid `team_id`, the script ends with status 2.
4. **Makes a pass.** A run makes one pass, and up to two more, each only for a request that arrived while the pass before it ran. A pass does the following:
   1. It reads `builds/approved.json` and `refresh/request.json`. A request is pending when it is valid and is not the last one the script took, which `installs.json` records. Each request is taken once.
   2. It puts devices in scope: the request's device (every device when the request names none), and every device that is *due*. A device is due when the script has installed nothing on it yet, when the commit it holds is not the approved one, or when four days or less remain on its profile. The other devices are `skipped`, with the detail `not due`.
   3. With devices in scope, it checks the pin: the Developer directory exists, and `xcodebuild -version` prints the pinned version and build. Otherwise every device in scope fails `xcode_mismatch`.
   4. It checks that the approved commit is in the repository's objects, and extracts its tree with `git archive` into `refresh/work/<run_id>/src`. Otherwise every device in scope fails `other`.
   5. For each device in scope, in the order of `devices.json`, it does the following:
      - It asks `devicectl` for the device's details. A device that does not answer is `not_on_wifi`.
      - It builds once, for that device, with automatic provisioning and device registration allowed. The build has 3,600 seconds.
      - It checks that the build made exactly one app, and that the app carries the approved commit.
      - It reads the app's profile with `security cms -D -i` and refuses a build whose profile has under six days left (`profile_too_short`).
      - It installs the app with `devicectl`, and confirms with `devicectl` that the device lists the new build. The device is then `installed`, with the new profile's expiry.
   6. It writes the result, then `refresh/installs.json`. It prints one line for each device, `<name> <status> <cause or ->`, and the result's path, and nothing a tool printed, so `launchd.log` holds only these lines. The pass's work directory is removed when the pass ends.

The exit status is 0 after a run, whatever its devices' outcomes; 1 after an unexpected error, once a result that names it is written; and 2 when the script refuses to run.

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
| `device_unpaired` | the device must be paired again, as after an OS update | pair it again in Xcode's Devices window |
| `tunnel_failed` | `The tunnel connection failed` | pair it again, or restart its networking from its Developer settings |
| `keychain_locked` | signing could not use the login keychain (`errSecInternalComponent`) | log in at hera's screen, which fixes it; if the prompt never came, run step 4 again and answer it |
| `build_failed` | the build failed or ran out of time, made other than one app, built another commit than the approved one, or left a profile without a readable expiry | read `detail`; the build session fixes the code and John approves the fix |
| `ppq_unavailable` | Apple's PPQ service is down | nothing on hera helps; the next night tries again |
| `profile_too_short` | the new profile has under six days left, so the build was not installed | the next night tries again, and the old build stays |
| `not_on_wifi` | the device did not answer on the home Wi-Fi; `failed` when a request named it, `skipped` when it was only due | bring it home; the next night tries again |
| `xcode_mismatch` | the Developer directory is missing, or the Xcode in it is not the pinned version and build | take the Xcode update (below), or correct the plist |
| `install_failed` | `devicectl` could not install the app, or the device does not list the new build | read `detail` |
| `other` | none of the above: no approved commit, a commit that cannot be read from the repository, or an unexpected error in the script | read `detail` |

A failed device keeps its old build until the profile lapses, and a failure retries the next night (design §14.3).

## Never as root, never over SSH

Over SSH the login keychain is locked and signing fails, and signing as root is to be avoided (design §14.3). When the script runs as root, or when `SSH_CONNECTION`, `SSH_CLIENT` or `SSH_TTY` is set and not empty, it writes one line on stderr, `agent_inbox_refresh: refused (<reason>): run it from John's GUI login session, never as root or over SSH`, where the reason is `root` or `ssh`. It makes and writes nothing, and ends with status 2.

The plist agrees with that. It loads only in John's graphical login session (`LimitLoadToSessionType` is `Aqua`), never in an SSH one, so with nobody logged in at hera's screen the job does not run. It has no `UserName`, `GroupName`, `RootDirectory` or `KeepAlive` key. Its only environment variable is `PATH=/usr/bin:/bin:/usr/sbin:/sbin`, where `xcodebuild`, `xcrun`, `security` and `git` are. Run the job by hand with `launchctl kickstart` (step 4). The script started directly works only in a Terminal window at hera's screen.

## Only the approved commit, from git objects

The script builds the commit in `builds/approved.json` and no other. It checks that the commit is in the repository's objects, extracts that commit's tree with `git archive`, and builds from the extract, never from a working tree, staged files or edits that are not committed. `--repo` says only where the objects are read. The build embeds the commit in the app as `AIBuildCommit`, and the script refuses to install an app whose `AIBuildCommit` is another.

John approves each commit before it is installed, from his unlocked phone or with `agent-inbox approve-build` at a terminal. The script itself is not part of the commit: launchd runs the copy in the checkout's working tree.

## Taking an Xcode update

The plist pins the Xcode that the script uses (`--developer-dir`, `--xcode-version` and `--xcode-build`), and the script refuses any other. Until the pin is moved, every device in scope fails `xcode_mismatch`. An update is therefore taken on John's word, in this order:

1. Update Xcode, and open it once so that it accepts its license and installs its components.
2. Read the new pin: `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcodebuild -version` prints `Xcode <version>` and `Build version <build>`. If Xcode now lives elsewhere, `--developer-dir` changes as well.
3. Put the two values after `--xcode-version` and `--xcode-build` in `com.newartisans.agent-inbox.refresh.plist`. Put the same two values in `tests/test_launch_agent.py`, where each appears twice. Run the tests, and commit.
4. Install the new plist, and load the job again:

   ```sh
   cp /Users/johnw/src/sys/agent-inbox/tools/com.newartisans.agent-inbox.refresh.plist ~/Library/LaunchAgents/
   launchctl bootout gui/$(id -u)/com.newartisans.agent-inbox.refresh
   launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.newartisans.agent-inbox.refresh.plist
   ```

5. Run it once, as in step 4 of the setup, and read the log. That run consults Xcode only if a device is due. To test the new pin at once, move `refresh/installs.json` aside first, which makes every device due.

## Tests

```sh
cd /Users/johnw/src/sys/agent-inbox && /etc/profiles/per-user/johnw/bin/python3 -I -m unittest discover -s tools/tests -v
```

The tests put fake `xcodebuild`, `xcrun` and `security` first on `PATH`. None of them touches Xcode, a device or the keychain.
